import {
  ArrayBufferTarget as Mp4ArrayBufferTarget,
  Muxer as Mp4Muxer,
} from 'mp4-muxer';
import { ArrayBufferTarget, Muxer } from 'webm-muxer';
import type { AspectRatio, LogEntry, Project, Scene, StoredMedia } from './types';

interface SelectedMp4VideoCodec {
  muxerCodec: 'avc' | 'vp9' | 'av1';
  encoderConfig: VideoEncoderConfig;
  label: string;
}

interface SelectedMp4AudioCodec {
  muxerCodec: 'aac' | 'opus';
  encoderConfig: AudioEncoderConfig;
  label: string;
}

async function selectMp4VideoCodec(
  width: number,
  height: number,
  fps: number
): Promise<SelectedMp4VideoCodec> {
  const candidates: Array<{
    muxerCodec: 'avc' | 'vp9' | 'av1';
    label: string;
    config: VideoEncoderConfig;
  }> = [
    {
      muxerCodec: 'avc',
      label: 'H.264 High',
      config: {
        codec: 'avc1.640028',
        width,
        height,
        bitrate: 5_000_000,
        framerate: fps,
        avc: { format: 'avc' },
      },
    },
    {
      muxerCodec: 'avc',
      label: 'H.264 Main',
      config: {
        codec: 'avc1.4d0028',
        width,
        height,
        bitrate: 5_000_000,
        framerate: fps,
        avc: { format: 'avc' },
      },
    },
    {
      muxerCodec: 'avc',
      label: 'H.264 Baseline',
      config: {
        codec: 'avc1.420028',
        width,
        height,
        bitrate: 5_000_000,
        framerate: fps,
        avc: { format: 'avc' },
      },
    },
    {
      muxerCodec: 'avc',
      label: 'H.264 Baseline 3.1',
      config: {
        codec: 'avc1.42E01F',
        width,
        height,
        bitrate: 4_000_000,
        framerate: fps,
        avc: { format: 'avc' },
      },
    },
    {
      muxerCodec: 'vp9',
      label: 'VP9',
      config: {
        codec: 'vp09.00.10.08',
        width,
        height,
        bitrate: 4_000_000,
        framerate: fps,
      },
    },
    {
      muxerCodec: 'av1',
      label: 'AV1',
      config: {
        codec: 'av01.0.04M.08',
        width,
        height,
        bitrate: 4_000_000,
        framerate: fps,
      },
    },
  ];

  for (const item of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported(item.config);
      if (support.supported) {
        return {
          muxerCodec: item.muxerCodec,
          encoderConfig: support.config ?? item.config,
          label: item.label,
        };
      }
    } catch {
      // Try next codec candidate
    }
  }

  throw new Error('Trình duyệt không hỗ trợ WebCodecs MP4 VideoEncoder (H.264/VP9/AV1).');
}

async function selectMp4AudioCodec(sampleRate: number): Promise<SelectedMp4AudioCodec> {
  const candidates: Array<{
    muxerCodec: 'aac' | 'opus';
    label: string;
    config: AudioEncoderConfig;
  }> = [
    {
      muxerCodec: 'aac',
      label: 'AAC',
      config: {
        codec: 'mp4a.40.2',
        sampleRate,
        numberOfChannels: 2,
        bitrate: 128_000,
      },
    },
    {
      muxerCodec: 'opus',
      label: 'Opus',
      config: {
        codec: 'opus',
        sampleRate,
        numberOfChannels: 2,
        bitrate: 128_000,
      },
    },
  ];

  for (const item of candidates) {
    try {
      const support = await AudioEncoder.isConfigSupported(item.config);
      if (support.supported) {
        return {
          muxerCodec: item.muxerCodec,
          encoderConfig: support.config ?? item.config,
          label: item.label,
        };
      }
    } catch {
      // Try next audio codec
    }
  }

  throw new Error('Trình duyệt không hỗ trợ WebCodecs MP4 AudioEncoder (AAC/Opus).');
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được Blob sang DataURL'));
    reader.readAsDataURL(blob);
  });
}

export async function blobToRawBase64(
  blob: Blob
): Promise<{ mimeType: string; base64: string }> {
  const dataUrl = await blobToDataUrl(blob);
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return {
    mimeType: blob.type || 'application/octet-stream',
    base64,
  };
}

export async function resizeImageBlobForGemini(
  blob: Blob,
  maxSide = 1024,
  quality = 0.84
): Promise<{ mimeType: string; base64: string }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được ảnh tham chiếu để phân tích'));
      el.src = url;
    });
    const srcW = img.naturalWidth || img.width || 512;
    const srcH = img.naturalHeight || img.height || 512;
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d')!;
    // Fill light neutral background so transparent PNG product cutouts stay crisp for Vision
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(img, 0, 0, dstW, dstH);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return { mimeType: 'image/jpeg', base64 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractReferenceVideoFrames(
  videoBlob: Blob,
  maxFrames = 8,
  maxSide = 512
): Promise<{
  durationSec: number;
  width: number;
  height: number;
  frames: Array<{ timeSec: number; mimeType: string; base64: string }>;
}> {
  const url = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  const unmount = mountOffscreen(video);

  try {
    const durationSec = await loadVideoElement(
      video,
      'Không đọc được video mẫu TikTok để trích khung hình'
    );
    const srcW = video.videoWidth || 720;
    const srcH = video.videoHeight || 1280;
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const count = Math.min(maxFrames, Math.max(3, Math.ceil(durationSec / 3)));
    const startT = Math.min(0.25, durationSec * 0.05);
    const endT = Math.max(startT, durationSec - 0.15);

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d')!;

    const frames: Array<{ timeSec: number; mimeType: string; base64: string }> = [];
    for (let i = 0; i < count; i++) {
      const ratio = count === 1 ? 0 : i / (count - 1);
      const t = startT + (endT - startT) * ratio;
      await seekVideo(video, t);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, dstW, dstH);
      ctx.drawImage(video, 0, 0, dstW, dstH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      frames.push({
        timeSec: Number(t.toFixed(1)),
        mimeType: 'image/jpeg',
        base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
      });
    }

    return {
      durationSec: Number(durationSec.toFixed(1)),
      width: srcW,
      height: srcH,
      frames,
    };
  } finally {
    unmount();
    URL.revokeObjectURL(url);
  }
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function mountOffscreen(el: HTMLElement): () => void {
  el.style.position = 'fixed';
  el.style.bottom = '0';
  el.style.right = '0';
  el.style.width = '2px';
  el.style.height = '2px';
  el.style.opacity = '0.01';
  el.style.pointerEvents = 'none';
  el.style.zIndex = '-1';
  document.body.appendChild(el);
  return () => {
    el.remove();
  };
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): void {
  if (!srcW || !srcH) return;
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  const x = (dstW - w) / 2;
  const y = (dstH - h) / 2;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, dstW, dstH);
  ctx.drawImage(source, x, y, w, h);
}

function drawSubtitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  height: number
): void {
  const trimmed = text.trim();
  if (!trimmed) return;

  const isVertical = height > width;
  const fontSize = isVertical
    ? Math.max(24, Math.round(width * 0.044))
    : Math.max(20, Math.round(height * 0.036));
  ctx.save();
  ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Keep TikTok right action icons clear on 9:16 vertical videos
  const maxLineWidth = width * (isVertical ? 0.78 : 0.84);
  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxLineWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const lineHeight = fontSize * 1.32;
  const boxH = lines.length * lineHeight + 18;
  const boxW = Math.min(
    maxLineWidth + 32,
    Math.max(...lines.map((l) => ctx.measureText(l).width)) + 38
  );
  const boxX = (width - boxW) / 2;
  // TikTok Safe-Zone: lift subtitles ~22% above bottom edge on 9:16 so captions/cart don't cover them
  const bottomMargin = Math.round(height * (isVertical ? 0.22 : 0.05));
  const boxY = height - boxH - bottomMargin;

  ctx.fillStyle = isVertical ? 'rgba(8, 10, 16, 0.78)' : 'rgba(8, 10, 16, 0.72)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 12);
  ctx.fill();
  if (isVertical) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.fillStyle = '#FFFFFF';
  lines.forEach((l, i) => {
    const ty = boxY + 9 + lineHeight * (i + 0.5);
    ctx.fillText(l, width / 2, ty);
  });
  ctx.restore();
}

async function encodePcmToAudioEncoder(
  audioEncoder: AudioEncoder,
  leftChannel: Float32Array,
  rightChannel: Float32Array,
  sampleRate: number
): Promise<void> {
  const totalSamples = Math.min(leftChannel.length, rightChannel.length);
  const chunkFrames = 4800; // 100ms at 48kHz

  for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
    const frames = Math.min(chunkFrames, totalSamples - offset);
    const planar = new Float32Array(frames * 2);
    planar.set(leftChannel.subarray(offset, offset + frames), 0);
    planar.set(rightChannel.subarray(offset, offset + frames), frames);

    const timestamp = Math.round((offset / sampleRate) * 1_000_000);
    const ad = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: frames,
      numberOfChannels: 2,
      timestamp,
      data: planar,
    });
    audioEncoder.encode(ad);
    ad.close();

    if (audioEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 8));
    }
  }
}

async function loadVideoElement(
  video: HTMLVideoElement,
  errorMsg: string
): Promise<number> {
  video.load();
  await new Promise<void>((resolve, reject) => {
    if (video.readyState >= 2) {
      resolve();
      return;
    }
    const done = () => resolve();
    const timer = setTimeout(done, 3000);
    video.onloadeddata = () => {
      clearTimeout(timer);
      done();
    };
    video.onloadedmetadata = () => {
      if (video.readyState >= 2) {
        clearTimeout(timer);
        done();
      }
    };
    video.onerror = () => {
      clearTimeout(timer);
      reject(new Error(errorMsg));
    };
  });

  if (!Number.isFinite(video.duration)) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const t = setTimeout(done, 1000);
      video.onseeked = () => {
        clearTimeout(t);
        done();
      };
      video.currentTime = 1e9;
    });
  }

  return Number.isFinite(video.duration) && video.duration > 0
    ? video.duration
    : 2.0;
}

async function seekVideo(video: HTMLVideoElement, targetTime: number): Promise<void> {
  if (Math.abs(video.currentTime - targetTime) <= 0.005) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const t = setTimeout(done, 500);
    video.onseeked = () => {
      clearTimeout(t);
      done();
    };
    video.currentTime = targetTime;
  });
}

export async function extractLastFrameBlob(videoBlob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  const unmount = mountOffscreen(video);

  try {
    const dur = await loadVideoElement(video, 'Không đọc được metadata video');
    const targetTime = dur > 0.12 ? Math.max(0, dur - 0.08) : 0;
    await seekVideo(video, targetTime);

    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0, w, h);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('toBlob PNG thất bại'))),
        'image/png'
      );
    });
  } finally {
    unmount();
    URL.revokeObjectURL(url);
  }
}

export async function generateMockImageBlob(
  prompt: string,
  sceneId: string,
  aspectRatio: AspectRatio,
  refPreviews?: Array<{ blob: Blob; label: string }>
): Promise<Blob> {
  const width = aspectRatio === '9:16' ? 720 : 1280;
  const height = aspectRatio === '9:16' ? 1280 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const h = hashString(prompt + sceneId);
  const hue1 = h % 360;
  const hue2 = (hue1 + 52) % 360;

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, `hsl(${hue1}, 55%, 18%)`);
  grad.addColorStop(1, `hsl(${hue2}, 65%, 28%)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(width * 0.72, height * 0.34, Math.min(width, height) * 0.22, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, width - 56, height - 56);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 28px Inter, system-ui, sans-serif';
  ctx.fillText('FlowStudio Keyframe (Mock)', 56, 86);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 20px Inter, system-ui, sans-serif';
  ctx.fillText(prompt.slice(0, 56) || 'Scene keyframe', 56, 128);

  if (refPreviews && refPreviews.length > 0) {
    const items = refPreviews.slice(0, 3);
    const cardW = Math.min(220, Math.floor((width - 112 - (items.length - 1) * 16) / items.length));
    const cardH = Math.round(cardW * 1.15);
    const startX = Math.round((width - (items.length * cardW + (items.length - 1) * 16)) / 2);
    const startY = Math.round(height * 0.36);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const u = URL.createObjectURL(item.blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('mock ref load error'));
          el.src = u;
        });
        const cx = startX + i * (cardW + 16);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(cx, startY, cardW, cardH, 14);
        ctx.clip();
        ctx.drawImage(img, cx, startY, cardW, cardH);
        ctx.restore();

        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(cx, startY, cardW, cardH, 14);
        ctx.stroke();

        ctx.fillStyle = 'rgba(11, 13, 18, 0.8)';
        ctx.beginPath();
        ctx.roundRect(cx + 8, startY + 8, Math.min(cardW - 16, 120), 28, 6);
        ctx.fill();
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '600 15px Inter, system-ui, sans-serif';
        ctx.fillText(item.label, cx + 16, startY + 27);
      } catch {
        // Ignore broken ref preview in mock mode
      } finally {
        URL.revokeObjectURL(u);
      }
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Tạo ảnh mock thất bại'))),
      'image/png'
    );
  });
}

export async function generateMockVideoBlob(options: {
  prompt: string;
  sceneId: string;
  aspectRatio: AspectRatio;
  startFrameBlob?: Blob | null;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
  const width = options.aspectRatio === '9:16' ? 720 : 1280;
  const height = options.aspectRatio === '9:16' ? 1280 : 720;
  const fps = 24;
  const totalFrames = 48; // 2.0s @ 24fps
  const frameDurUs = Math.round(1_000_000 / fps);
  const sampleRate = 48_000;

  let startImg: HTMLImageElement | null = null;
  let startImgUrl: string | null = null;
  if (options.startFrameBlob) {
    startImgUrl = URL.createObjectURL(options.startFrameBlob);
    startImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Không đọc được ảnh startFrame'));
      img.src = startImgUrl!;
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'V_VP8', width, height, frameRate: fps },
    audio: { codec: 'A_OPUS', numberOfChannels: 2, sampleRate },
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure({
    codec: 'vp8',
    width,
    height,
    bitrate: 2_000_000,
    framerate: fps,
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  audioEncoder.configure({
    codec: 'opus',
    sampleRate,
    numberOfChannels: 2,
    bitrate: 128_000,
  });

  try {
    const h = hashString(options.prompt + options.sceneId);
    const accentHue = h % 360;

    for (let i = 0; i < totalFrames; i++) {
      if (encoderError) throw encoderError;
      const progress = i / (totalFrames - 1);

      if (startImg) {
        drawCover(ctx, startImg, startImg.naturalWidth, startImg.naturalHeight, width, height);
      } else {
        ctx.fillStyle = `hsl(${accentHue}, 45%, 18%)`;
        ctx.fillRect(0, 0, width, height);
      }

      const barW = Math.round(width * 0.18);
      const barX = 48 + progress * (width - barW - 96);
      ctx.fillStyle = `hsla(${(accentHue + 120) % 360}, 85%, 60%, 0.9)`;
      ctx.beginPath();
      ctx.roundRect(barX, height - 110, barW, 28, 14);
      ctx.fill();

      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(48, 36, 360, 44);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 20px monospace';
      ctx.fillText(`MOCK CLIP ${(progress * 100).toFixed(0)}%`, 64, 65);

      const vf = new VideoFrame(canvas, {
        timestamp: i * frameDurUs,
        duration: frameDurUs,
      });
      videoEncoder.encode(vf, { keyFrame: i % fps === 0 });
      vf.close();

      if (videoEncoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 8));
      }
    }

    // 2.0s gentle stereo sine audio
    const totalSamples = sampleRate * 2;
    const freq = 260 + (h % 200);
    const left = new Float32Array(totalSamples);
    const right = new Float32Array(totalSamples);
    for (let s = 0; s < totalSamples; s++) {
      const sample = Math.sin((2 * Math.PI * freq * s) / sampleRate) * 0.04;
      left[s] = sample;
      right[s] = sample;
    }
    await encodePcmToAudioEncoder(audioEncoder, left, right, sampleRate);

    await videoEncoder.flush();
    await audioEncoder.flush();
    if (encoderError) throw encoderError;

    muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/webm' });
    return { blob, ext: 'webm' };
  } finally {
    if (videoEncoder.state !== 'closed') videoEncoder.close();
    if (audioEncoder.state !== 'closed') audioEncoder.close();
    if (startImgUrl) URL.revokeObjectURL(startImgUrl);
  }
}

export async function assembleVideoBlob(
  project: Project,
  scenes: Scene[],
  getMedia: (id: string | null) => Promise<StoredMedia | null>,
  onLog: (level: LogEntry['level'], msg: string) => void
): Promise<{ blob: Blob; mimeType: string; ext: 'mp4' | 'webm'; durationSec: number }> {
  const ordered = [...scenes].sort((a, b) => a.orderIndex - b.orderIndex);
  if (ordered.length === 0) {
    throw new Error('Dự án chưa có scene nào để ghép video.');
  }

  const loadedClips: Array<{ scene: Scene; blob: Blob }> = [];
  for (const s of ordered) {
    const media = await getMedia(s.videoMediaId);
    if (!media) {
      throw new Error(`Scene "${s.title}" chưa có clip video.`);
    }
    loadedClips.push({ scene: s, blob: media.blob });
  }

  const width = project.aspectRatio === '9:16' ? 720 : 1280;
  const height = project.aspectRatio === '9:16' ? 1280 : 720;
  const fps = project.fps;
  const frameDurUs = Math.round(1_000_000 / fps);
  const sampleRate = 48_000;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const prevSnapshotCanvas = document.createElement('canvas');
  prevSnapshotCanvas.width = width;
  prevSnapshotCanvas.height = height;
  const prevCtx = prevSnapshotCanvas.getContext('2d')!;

  const selectedVideo = await selectMp4VideoCodec(width, height, fps);
  const selectedAudio = await selectMp4AudioCodec(sampleRate);

  const target = new Mp4ArrayBufferTarget();
  const muxer = new Mp4Muxer({
    target,
    video: {
      codec: selectedVideo.muxerCodec,
      width,
      height,
      frameRate: fps,
    },
    audio: {
      codec: selectedAudio.muxerCodec,
      numberOfChannels: 2,
      sampleRate,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(selectedVideo.encoderConfig);

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  audioEncoder.configure(selectedAudio.encoderConfig);

  onLog(
    'info',
    `Đang render ghép ${loadedClips.length} clip (${width}x${height} @ ${fps}fps, MP4 ${selectedVideo.label}/${selectedAudio.label})...`
  );

  const timelineAudioEntries: Array<{
    blob: Blob;
    startOffset: number;
    playDur: number;
    timelineStartSec: number;
  }> = [];

  let globalFrame = 0;

  try {
    // Pass 1: Deterministic frame-by-frame video encoding
    for (let i = 0; i < loadedClips.length; i++) {
      const { scene, blob } = loadedClips[i];
      const clipUrl = URL.createObjectURL(blob);
      const vid = document.createElement('video');
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      vid.src = clipUrl;
      const unmountVid = mountOffscreen(vid);

      try {
        const clipDur = await loadVideoElement(vid, `Lỗi tải clip "${scene.title}"`);
        const startOffset =
          scene.mode === 'chain_last_frame' && i > 0 && clipDur > 0.5 ? 0.08 : 0;
        const playDur = Math.max(0.2, clipDur - startOffset);
        const numFrames = Math.max(1, Math.round(playDur * fps));
        const transDurSec = Math.max(0.15, scene.transitionDurationSec || 0.5);

        timelineAudioEntries.push({
          blob,
          startOffset,
          playDur,
          timelineStartSec: globalFrame / fps,
        });

        onLog('info', `Đang ghép [${i + 1}/${loadedClips.length}] ${scene.title} (${numFrames} frames)...`);

        for (let f = 0; f < numFrames; f++) {
          if (encoderError) throw encoderError;
          const seekTime = Math.min(Math.max(0, clipDur - 0.02), startOffset + f / fps);
          await seekVideo(vid, seekTime);

          const elapsedSec = f / fps;
          const tProgress = Math.min(1, elapsedSec / transDurSec);

          if (i > 0 && scene.transition === 'dissolve' && tProgress < 1) {
            ctx.drawImage(prevSnapshotCanvas, 0, 0);
            ctx.save();
            ctx.globalAlpha = tProgress;
            drawCover(ctx, vid, vid.videoWidth, vid.videoHeight, width, height);
            ctx.restore();
          } else {
            drawCover(ctx, vid, vid.videoWidth, vid.videoHeight, width, height);
            if (i > 0 && scene.transition === 'fade' && tProgress < 1) {
              ctx.fillStyle = `rgba(0, 0, 0, ${1 - tProgress})`;
              ctx.fillRect(0, 0, width, height);
            }
          }

          if (project.burnSubtitles && scene.narration.trim()) {
            drawSubtitle(ctx, scene.narration, width, height);
          }

          const vf = new VideoFrame(canvas, {
            timestamp: globalFrame * frameDurUs,
            duration: frameDurUs,
          });
          videoEncoder.encode(vf, { keyFrame: globalFrame % fps === 0 });
          vf.close();

          if (videoEncoder.encodeQueueSize > 8) {
            await new Promise((r) => setTimeout(r, 8));
          }
          globalFrame++;
        }

        prevCtx.drawImage(canvas, 0, 0);
      } finally {
        unmountVid();
        URL.revokeObjectURL(clipUrl);
      }
    }

    // Pass 2: OfflineAudioContext mixing (clip audio + optional BGM)
    const totalDurSec = globalFrame / fps;
    const totalSamples = Math.max(4800, Math.round(totalDurSec * sampleRate));
    const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);

    for (const entry of timelineAudioEntries) {
      try {
        const arr = await entry.blob.arrayBuffer();
        const decoded = await offlineCtx.decodeAudioData(arr);
        const src = offlineCtx.createBufferSource();
        src.buffer = decoded;
        src.connect(offlineCtx.destination);
        src.start(entry.timelineStartSec, entry.startOffset, entry.playDur);
      } catch {
        // Clip may not contain decodable audio
      }
    }

    if (project.bgmMediaId) {
      const bgmMedia = await getMedia(project.bgmMediaId);
      if (bgmMedia) {
        try {
          const arr = await bgmMedia.blob.arrayBuffer();
          const decoded = await offlineCtx.decodeAudioData(arr);
          const bgmSrc = offlineCtx.createBufferSource();
          bgmSrc.buffer = decoded;
          bgmSrc.loop = true;
          const bgmGain = offlineCtx.createGain();
          bgmGain.gain.value = Math.max(0.02, Math.min(1, project.bgmVolume || 0.22));
          bgmSrc.connect(bgmGain);
          bgmGain.connect(offlineCtx.destination);
          bgmSrc.start(0, 0, totalDurSec);
          onLog('info', 'Đã trộn nhạc nền BGM vào luồng xuất video.');
        } catch {
          onLog('warn', 'Không giải mã được file nhạc nền BGM, bỏ qua BGM.');
        }
      }
    }

    const renderedAudio = await offlineCtx.startRendering();
    const left = renderedAudio.getChannelData(0);
    const right =
      renderedAudio.numberOfChannels > 1
        ? renderedAudio.getChannelData(1)
        : left;
    await encodePcmToAudioEncoder(audioEncoder, left, right, sampleRate);

    await videoEncoder.flush();
    await audioEncoder.flush();
    if (encoderError) throw encoderError;

    muxer.finalize();
    const finalBlob = new Blob([target.buffer], { type: 'video/mp4' });

    onLog(
      'success',
      `Đã ghép hoàn chỉnh video MP4 (${totalDurSec.toFixed(1)}s, ${(finalBlob.size / 1024 / 1024).toFixed(2)} MB).`
    );

    return {
      blob: finalBlob,
      mimeType: 'video/mp4',
      ext: 'mp4',
      durationSec: totalDurSec,
    };
  } finally {
    if (videoEncoder.state !== 'closed') videoEncoder.close();
    if (audioEncoder.state !== 'closed') audioEncoder.close();
  }
}
