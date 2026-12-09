import fs from 'node:fs';
import path from 'node:path';
import { getProjectDirs } from '../paths';
import type { Project, Scene } from '../types';
import { probeVideo, runCommand } from './ffmpeg';

function formatSrtTime(seconds: number): string {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(msTotal / 3_600_000);
  const mins = Math.floor((msTotal % 3_600_000) / 60_000);
  const secs = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export async function assembleProjectVideo(
  project: Project,
  scenes: Scene[],
  onLog: (level: 'info' | 'warn' | 'error' | 'success', msg: string) => void
): Promise<string> {
  const ordered = [...scenes].sort((a, b) => a.orderIndex - b.orderIndex);
  if (ordered.length === 0) {
    throw new Error('Dự án chưa có scene nào để ghép video.');
  }

  for (const s of ordered) {
    if (!s.videoPath || !fs.existsSync(s.videoPath)) {
      throw new Error(`Scene "${s.title}" chưa có file video hợp lệ.`);
    }
  }

  const dirs = getProjectDirs(project.id);
  const workDir = dirs.work;
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  const targetW = project.aspectRatio === '9:16' ? 1080 : 1920;
  const targetH = project.aspectRatio === '9:16' ? 1920 : 1080;
  const targetFps = project.fps;

  onLog(
    'info',
    `Bắt đầu chuẩn hóa ${ordered.length} clip về ${targetW}x${targetH} @ ${targetFps}fps...`
  );

  const normalizedClips: Array<{
    filename: string;
    absPath: string;
    duration: number;
    scene: Scene;
  }> = [];

  // Pass 1: Normalize each clip
  for (let i = 0; i < ordered.length; i++) {
    const scene = ordered[i];
    const srcPath = scene.videoPath!;
    const probe = await probeVideo(srcPath);
    const normFilename = `norm_${String(i + 1).padStart(3, '0')}.mp4`;
    const normPath = path.join(workDir, normFilename);

    const args: string[] = ['-y'];
    if (scene.mode === 'chain_last_frame' && i > 0 && probe.duration > 0.5) {
      args.push('-ss', '0.08');
    }
    args.push('-i', srcPath);

    if (!probe.hasAudio) {
      args.push(
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=48000'
      );
    }

    const vf = [
      `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease`,
      `pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black`,
      'setsar=1',
      `fps=${targetFps}`,
      'format=yuv420p',
    ].join(',');

    args.push('-vf', vf);
    if (!probe.hasAudio) {
      args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
    } else {
      args.push('-map', '0:v:0', '-map', '0:a:0');
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      normFilename
    );

    await runCommand('ffmpeg', args, workDir);
    const normProbe = await probeVideo(normPath);
    normalizedClips.push({
      filename: normFilename,
      absPath: normPath,
      duration: normProbe.duration,
      scene,
    });
    onLog(
      'info',
      `Đã chuẩn hóa [${i + 1}/${ordered.length}] ${scene.title} (${normProbe.duration.toFixed(2)}s)`
    );
  }

  // Pass 2: Stitch clips
  const stitchedFilename = 'stitched.mp4';
  const stitchedPath = path.join(workDir, stitchedFilename);

  const hasTransitions = normalizedClips
    .slice(1)
    .some((c) => c.scene.transition !== 'cut');

  const segmentStarts: number[] = [];
  const segmentEnds: number[] = [];

  if (normalizedClips.length === 1) {
    fs.copyFileSync(normalizedClips[0].absPath, stitchedPath);
    segmentStarts.push(0);
    segmentEnds.push(normalizedClips[0].duration);
  } else if (!hasTransitions) {
    const concatList = normalizedClips
      .map((c) => `file '${c.filename}'`)
      .join('\n');
    fs.writeFileSync(path.join(workDir, 'concat.txt'), concatList, 'utf8');
    await runCommand(
      'ffmpeg',
      ['-y', '-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', stitchedFilename],
      workDir
    );
    let cursor = 0;
    for (const c of normalizedClips) {
      segmentStarts.push(cursor);
      cursor += c.duration;
      segmentEnds.push(cursor);
    }
  } else {
    onLog('info', 'Đang ghép chuyển cảnh mượt (xfade + acrossfade)...');
    const args: string[] = ['-y'];
    for (const c of normalizedClips) {
      args.push('-i', c.filename);
    }

    const filters: string[] = [];
    let currentV = '[0:v]';
    let currentA = '[0:a]';
    let timelineDuration = normalizedClips[0].duration;
    segmentStarts.push(0);

    for (let i = 1; i < normalizedClips.length; i++) {
      const curr = normalizedClips[i];
      const prev = normalizedClips[i - 1];
      const requestedDur =
        curr.scene.transition === 'cut'
          ? 0.04
          : Math.max(0.1, curr.scene.transitionDurationSec || 0.5);
      const maxAllowed = Math.min(timelineDuration, curr.duration, prev.duration) * 0.45;
      const transDur = Math.max(0.04, Math.min(requestedDur, maxAllowed));
      const offset = Math.max(0, timelineDuration - transDur);

      const xfadeType = curr.scene.transition === 'dissolve' ? 'dissolve' : 'fade';
      const outV = i === normalizedClips.length - 1 ? '[vout]' : `[v${i}]`;
      const outA = i === normalizedClips.length - 1 ? '[aout]' : `[a${i}]`;

      filters.push(
        `${currentV}[${i}:v]xfade=transition=${xfadeType}:duration=${transDur.toFixed(3)}:offset=${offset.toFixed(3)}${outV}`
      );
      filters.push(
        `${currentA}[${i}:a]acrossfade=d=${transDur.toFixed(3)}:c1=tri:c2=tri${outA}`
      );

      segmentEnds.push(timelineDuration);
      segmentStarts.push(offset);
      timelineDuration = offset + curr.duration;
      currentV = outV;
      currentA = outA;
    }
    segmentEnds.push(timelineDuration);

    args.push(
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      stitchedFilename
    );

    await runCommand('ffmpeg', args, workDir);
  }

  // Pass 3: Optional BGM mixing & Subtitle burn-in
  const finalPath = path.join(dirs.output, 'final_video.mp4');
  const hasBgm = Boolean(project.bgmPath && fs.existsSync(project.bgmPath));
  const subtitleEntries = ordered
    .map((scene, idx) => ({
      text: scene.narration.trim(),
      start: segmentStarts[idx] ?? 0,
      end: segmentEnds[idx] ?? (segmentStarts[idx] ?? 0) + 4,
    }))
    .filter((entry) => entry.text.length > 0);

  const hasSubtitles = project.burnSubtitles && subtitleEntries.length > 0;

  if (hasSubtitles) {
    const srtContent = subtitleEntries
      .map(
        (entry, i) =>
          `${i + 1}\n${formatSrtTime(entry.start)} --> ${formatSrtTime(entry.end)}\n${entry.text}\n`
      )
      .join('\n');
    fs.writeFileSync(path.join(workDir, 'captions.srt'), srtContent, 'utf8');
    onLog('info', `Đã tạo phụ đề (${subtitleEntries.length} dòng).`);
  }

  if (!hasBgm && !hasSubtitles) {
    await runCommand(
      'ffmpeg',
      ['-y', '-i', stitchedFilename, '-c', 'copy', '-movflags', '+faststart', finalPath],
      workDir
    );
  } else {
    const args: string[] = ['-y', '-i', stitchedFilename];
    if (hasBgm) {
      args.push('-stream_loop', '-1', '-i', project.bgmPath!);
    }

    const filterParts: string[] = [];
    let mapVideo = '0:v';
    let mapAudio = '0:a';

    if (hasSubtitles) {
      // Relative filename only (cwd = workDir) to avoid Windows drive-letter escaping bugs in FFmpeg filter syntax
      filterParts.push(
        `[0:v]subtitles=captions.srt:force_style='Fontsize=22,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=1,MarginV=28'[vsub]`
      );
      mapVideo = '[vsub]';
    }

    if (hasBgm) {
      const vol = Math.max(0.02, Math.min(1, project.bgmVolume || 0.22));
      filterParts.push(
        `[1:a]volume=${vol.toFixed(2)}[bgm];[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-16:TP=-1.5:LRA=11[amix]`
      );
      mapAudio = '[amix]';
    }

    if (filterParts.length > 0) {
      args.push('-filter_complex', filterParts.join(';'));
    }

    args.push('-map', mapVideo, '-map', mapAudio);
    if (hasSubtitles) {
      args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '18');
    } else {
      args.push('-c:v', 'copy');
    }
    args.push(
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-shortest',
      '-movflags',
      '+faststart',
      finalPath
    );

    await runCommand('ffmpeg', args, workDir);
  }

  onLog('success', `Xuất video hoàn chỉnh thành công: ${finalPath}`);
  return finalPath;
}
