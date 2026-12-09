import fs from 'node:fs';
import path from 'node:path';
import { probeVideo, runCommand } from './ffmpeg';

export async function extractLastFrame(
  videoPath: string,
  outputPngPath: string
): Promise<string> {
  fs.mkdirSync(path.dirname(outputPngPath), { recursive: true });

  try {
    await runCommand('ffmpeg', [
      '-y',
      '-sseof',
      '-0.1',
      '-i',
      videoPath,
      '-update',
      '1',
      '-frames:v',
      '1',
      outputPngPath,
    ]);
  } catch {
    const info = await probeVideo(videoPath);
    const seekSec = Math.max(0, info.duration - 0.15);
    await runCommand('ffmpeg', [
      '-y',
      '-ss',
      seekSec.toFixed(3),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      outputPngPath,
    ]);
  }

  if (!fs.existsSync(outputPngPath) || fs.statSync(outputPngPath).size === 0) {
    throw new Error(`Không trích xuất được frame cuối từ "${videoPath}".`);
  }

  return outputPngPath;
}
