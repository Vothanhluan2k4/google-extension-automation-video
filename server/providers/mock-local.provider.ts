import fs from 'node:fs';
import path from 'node:path';
import { runCommand } from '../media/ffmpeg';
import type {
  GeneratorProvider,
  ImageGenRequest,
  VideoGenRequest,
} from './provider.interface';

const PALETTE = [
  '0x1e293b',
  '0x312e81',
  '0x1e3a5f',
  '0x3b0764',
  '0x064e3b',
  '0x4c1d95',
];

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export class MockLocalProvider implements GeneratorProvider {
  readonly name = 'mock-local' as const;

  async generateImage(req: ImageGenRequest): Promise<{ filePath: string }> {
    fs.mkdirSync(path.dirname(req.outputPath), { recursive: true });
    const width = req.aspectRatio === '9:16' ? 720 : 1280;
    const height = req.aspectRatio === '9:16' ? 1280 : 720;
    const h = hashString(req.prompt + req.sceneId);
    const bgColor = PALETTE[h % PALETTE.length];
    const boxX = 80 + (h % Math.max(100, width - 360));
    const boxY = 80 + (h % Math.max(100, height - 300));

    req.onLog('info', `[Mock] Đang tạo ảnh giả lập (${width}x${height})...`);

    await runCommand('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=${bgColor}:s=${width}x${height}:d=1`,
      '-vf',
      `drawbox=x=${boxX}:y=${boxY}:w=220:h=140:color=0x6366f1@0.85:t=fill,drawbox=x=32:y=32:w=${width - 64}:h=${height - 64}:color=0x94a3b8@0.5:t=3`,
      '-frames:v',
      '1',
      req.outputPath,
    ]);

    return { filePath: req.outputPath };
  }

  async generateVideo(req: VideoGenRequest): Promise<{ filePath: string }> {
    fs.mkdirSync(path.dirname(req.outputPath), { recursive: true });
    const width = req.aspectRatio === '9:16' ? 720 : 1280;
    const height = req.aspectRatio === '9:16' ? 1280 : 720;
    const clipDur = 3; // Fast deterministic mock duration in seconds
    const h = hashString(req.prompt + req.sceneId);
    const freq = 330 + (h % 220);

    req.onLog(
      'info',
      `[Mock] Đang tạo clip video giả lập (${width}x${height}, ${clipDur}s, mode=${req.mode})...`
    );

    if (req.startFramePath && fs.existsSync(req.startFramePath)) {
      await runCommand('ffmpeg', [
        '-y',
        '-loop',
        '1',
        '-t',
        String(clipDur),
        '-i',
        req.startFramePath,
        '-f',
        'lavfi',
        '-i',
        `color=c=0x10b981@0.85:s=140x70:d=${clipDur}:r=24`,
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${freq}:duration=${clipDur}`,
        '-filter_complex',
        `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=24,format=yuv420p[bg];[bg][1:v]overlay=x='40+t*180':y=${Math.round(height * 0.72)}:shortest=1[v];[2:a]volume=0.06[a]`,
        '-map',
        '[v]',
        '-map',
        '[a]',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-c:a',
        'aac',
        '-shortest',
        req.outputPath,
      ]);
    } else {
      await runCommand('ffmpeg', [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `testsrc2=size=${width}x${height}:rate=24:duration=${clipDur}`,
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${freq}:duration=${clipDur}`,
        '-filter_complex',
        '[1:a]volume=0.06[a]',
        '-map',
        '0:v',
        '-map',
        '[a]',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-shortest',
        req.outputPath,
      ]);
    }

    return { filePath: req.outputPath };
  }
}
