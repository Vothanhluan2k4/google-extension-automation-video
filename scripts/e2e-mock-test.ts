import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { probeVideo } from '../server/media/ffmpeg';

const TEST_PORT = 4199;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function jsonFetch<T>(urlPath: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${urlPath}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${urlPath}: ${JSON.stringify(body)}`);
  }
  return body as T;
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server did not become healthy in time');
}

async function waitForRunIdle(): Promise<void> {
  for (let i = 0; i < 120; i++) {
    const status = await jsonFetch<{ phase: string; pauseReason: string | null }>(
      '/api/run/status'
    );
    if (status.phase === 'IDLE') return;
    if (status.phase === 'PAUSED_FOR_USER') {
      throw new Error(`Run unexpectedly paused: ${status.pauseReason}`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Timed out waiting for run to become IDLE');
}

async function main() {
  const serverProc = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(TEST_PORT) },
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProc.stderr.on('data', (d: Buffer) => {
    const text = d.toString('utf8').trim();
    if (text && !text.includes('ExperimentalWarning')) {
      console.error('[server stderr]', text);
    }
  });

  let createdProjectId: string | null = null;

  try {
    await waitForServer();
    console.log('1. Server health OK on port', TEST_PORT);

    const selectorsRes = await jsonFetch<{ flowUrl: string }>('/api/selectors');
    assert.ok(selectorsRes.flowUrl.includes('flow.google.com'), 'selectors.flowUrl invalid');

    const browserStatus = await jsonFetch<{ isOpen: boolean }>('/api/browser/status');
    assert.equal(typeof browserStatus.isOpen, 'boolean');
    console.log('2. /api/selectors and /api/browser/status OK');

    const project = await jsonFetch<{ id: string }>('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'E2E Mock Verification Project',
        aspectRatio: '16:9',
        fps: 24,
        stylePrompt: 'Cinematic lighting, crisp detail',
        provider: 'mock-local',
        burnSubtitles: true,
      }),
    });
    createdProjectId = project.id;
    console.log('3. Created mock project:', createdProjectId);

    const scriptJson = JSON.stringify([
      {
        title: 'Scene 1 - Sunrise',
        mode: 'image_to_video',
        transition: 'cut',
        durationSec: 8,
        imagePrompt: 'Futuristic skyline at sunrise',
        videoPrompt: 'Slow aerial push forward over skyline',
        narration: 'Cảnh 1: Bình minh trên thành phố.',
      },
      {
        title: 'Scene 2 - Chained Zoom',
        mode: 'chain_last_frame',
        transition: 'fade',
        durationSec: 8,
        imagePrompt: '',
        videoPrompt: 'Camera smoothly approaches rooftop character',
        narration: 'Cảnh 2: Máy quay tiến lại gần liền mạch.',
      },
      {
        title: 'Scene 3 - Finale',
        mode: 'image_to_video',
        transition: 'dissolve',
        durationSec: 8,
        imagePrompt: 'High speed train crossing misty bridge',
        videoPrompt: 'Tracking shot alongside train',
        narration: 'Cảnh 3: Kết thúc toàn cảnh.',
      },
    ]);

    const imported = await jsonFetch<{
      importedCount: number;
      scenes: Array<{ id: string; title: string }>;
    }>(`/api/projects/${createdProjectId}/scenes/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scriptText: scriptJson,
        defaultMode: 'image_to_video',
        defaultDurationSec: 8,
        defaultTransition: 'cut',
        replaceExisting: true,
      }),
    });
    assert.equal(imported.importedCount, 3);
    console.log('4. Imported 3 scenes OK');

    // Run images (Review Gate Step 1)
    await jsonFetch(`/api/projects/${createdProjectId}/run/images`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await waitForRunIdle();

    const afterImages = await jsonFetch<{
      scenes: Array<{
        orderIndex: number;
        status: string;
        imagePath: string | null;
      }>;
    }>(`/api/projects/${createdProjectId}`);
    assert.equal(afterImages.scenes[0].status, 'IMAGE_READY');
    assert.ok(afterImages.scenes[0].imagePath && fs.existsSync(afterImages.scenes[0].imagePath));
    assert.equal(afterImages.scenes[2].status, 'IMAGE_READY');
    assert.ok(afterImages.scenes[2].imagePath && fs.existsSync(afterImages.scenes[2].imagePath));
    console.log('5. Batch images verified (Scene 1 & 3 IMAGE_READY)');

    // Run videos (Review Gate Step 2, including chain_last_frame extraction for Scene 2)
    await jsonFetch(`/api/projects/${createdProjectId}/run/videos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await waitForRunIdle();

    const afterVideos = await jsonFetch<{
      scenes: Array<{
        orderIndex: number;
        status: string;
        imagePath: string | null;
        videoPath: string | null;
      }>;
    }>(`/api/projects/${createdProjectId}`);
    for (const s of afterVideos.scenes) {
      assert.equal(s.status, 'VIDEO_READY', `Scene ${s.orderIndex + 1} not VIDEO_READY`);
      assert.ok(s.videoPath && fs.existsSync(s.videoPath), `Scene ${s.orderIndex + 1} missing video file`);
    }
    assert.ok(
      afterVideos.scenes[1].imagePath &&
        afterVideos.scenes[1].imagePath.includes('_chained_') &&
        fs.existsSync(afterVideos.scenes[1].imagePath),
      'Scene 2 did not extract last frame from Scene 1'
    );
    console.log('6. Batch videos + chain_last_frame extraction verified');

    // Assemble final video (Step 3)
    const assembled = await jsonFetch<{ finalVideoPath: string | null }>(
      `/api/projects/${createdProjectId}/run/assemble`,
      { method: 'POST' }
    );
    assert.ok(
      assembled.finalVideoPath && fs.existsSync(assembled.finalVideoPath),
      'final_video.mp4 missing'
    );

    const probe = await probeVideo(assembled.finalVideoPath);
    console.log('7. Final video probe:', probe);
    assert.equal(probe.width, 1920);
    assert.equal(probe.height, 1080);
    assert.ok(probe.duration > 6, `Expected duration > 6s, got ${probe.duration}`);
    assert.equal(probe.hasAudio, true);

    // Clean up test project
    await jsonFetch(`/api/projects/${createdProjectId}`, { method: 'DELETE' });
    console.log('E2E MOCK TEST PASSED!');
  } finally {
    if (serverProc.pid) {
      spawn('taskkill', ['/pid', String(serverProc.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    }
  }
}

main().catch((err) => {
  console.error('E2E MOCK TEST FAILED:', err);
  process.exit(1);
});
