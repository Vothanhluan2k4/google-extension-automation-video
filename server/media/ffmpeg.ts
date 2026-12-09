import { spawn } from 'node:child_process';

export interface CommandResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface VideoProbe {
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export function runCommand(
  bin: string,
  args: string[],
  cwd?: string
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    proc.on('error', (err) => {
      reject(new Error(`Không thể chạy lệnh "${bin}": ${err.message}`));
    });

    proc.on('close', (code) => {
      const exitCode = code ?? -1;
      if (exitCode !== 0) {
        const tail = stderr.trim().split('\n').slice(-10).join('\n');
        reject(
          new Error(
            `Lệnh "${bin}" thoát với mã ${exitCode}:\n${tail || stdout.trim()}`
          )
        );
        return;
      }
      resolve({ stdout, stderr, code: exitCode });
    });
  });
}

function parseFps(rateStr: string | undefined): number {
  if (!rateStr) return 24;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const parsed = Number(rateStr);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24;
}

export async function probeVideo(filePath: string): Promise<VideoProbe> {
  const { stdout } = await runCommand('ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream) {
    throw new Error(`Tệp "${filePath}" không có luồng video hợp lệ.`);
  }

  const duration =
    Number(parsed.format?.duration ?? videoStream.duration ?? 0) || 0;

  return {
    duration,
    width: Number(videoStream.width ?? 0),
    height: Number(videoStream.height ?? 0),
    fps: parseFps(videoStream.avg_frame_rate || videoStream.r_frame_rate),
    hasAudio: Boolean(audioStream),
  };
}
