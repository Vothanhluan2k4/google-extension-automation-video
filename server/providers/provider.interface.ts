import type { AspectRatio, ProviderType, SceneMode } from '../types';

export type GenerationErrorKind = 'PAUSE_FOR_USER' | 'RETRYABLE' | 'FATAL';

export class GenerationError extends Error {
  readonly kind: GenerationErrorKind;
  readonly screenshotPath?: string;

  constructor(
    kind: GenerationErrorKind,
    message: string,
    screenshotPath?: string
  ) {
    super(message);
    this.name = 'GenerationError';
    this.kind = kind;
    this.screenshotPath = screenshotPath;
  }
}

export interface ImageGenRequest {
  projectId: string;
  sceneId: string;
  prompt: string;
  aspectRatio: AspectRatio;
  referenceImages: string[];
  outputPath: string;
  timeoutMs: number;
  onLog: (level: 'info' | 'warn' | 'error' | 'success', msg: string) => void;
}

export interface VideoGenRequest {
  projectId: string;
  sceneId: string;
  mode: SceneMode;
  prompt: string;
  aspectRatio: AspectRatio;
  durationSec: number;
  startFramePath?: string | null;
  endFramePath?: string | null;
  referenceImages: string[];
  outputPath: string;
  timeoutMs: number;
  onLog: (level: 'info' | 'warn' | 'error' | 'success', msg: string) => void;
}

export interface GeneratorProvider {
  readonly name: ProviderType;
  generateImage(req: ImageGenRequest): Promise<{ filePath: string }>;
  generateVideo(req: VideoGenRequest): Promise<{ filePath: string }>;
}
