export type ProviderType = 'flow-web' | 'mock-local';

export type SceneMode =
  | 'image_to_video'
  | 'chain_last_frame'
  | 'first_last_frame'
  | 'text_to_video';

export type TransitionType = 'cut' | 'fade' | 'dissolve';

export type SceneStatus =
  | 'PENDING'
  | 'IMAGE_GENERATING'
  | 'IMAGE_READY'
  | 'VIDEO_GENERATING'
  | 'VIDEO_READY'
  | 'FAILED';

export type AspectRatio = '16:9' | '9:16';

export interface Project {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  fps: 24 | 30;
  stylePrompt: string;
  provider: ProviderType;
  bgmPath: string | null;
  bgmVolume: number;
  burnSubtitles: boolean;
  referenceImages: string[];
  finalVideoPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Scene {
  id: string;
  projectId: string;
  orderIndex: number;
  title: string;
  durationSec: number;
  mode: SceneMode;
  transition: TransitionType;
  transitionDurationSec: number;
  imagePrompt: string;
  endImagePrompt: string;
  videoPrompt: string;
  narration: string;
  status: SceneStatus;
  imagePath: string | null;
  endImagePath: string | null;
  videoPath: string | null;
  errorMessage: string | null;
  retryCount: number;
  updatedAt: string;
}

export interface AppSettings {
  chromeExecutablePath: string;
  imageTimeoutMs: number;
  videoTimeoutMs: number;
  maxRetries: number;
}

export type RunPhase = 'IDLE' | 'RUNNING_IMAGES' | 'RUNNING_VIDEOS' | 'ASSEMBLING' | 'PAUSED_FOR_USER';

export interface RunStatusSnapshot {
  phase: RunPhase;
  activeProjectId: string | null;
  activeSceneId: string | null;
  resumePhase: 'images' | 'videos' | null;
  pauseReason: string | null;
  pauseScreenshotUrl: string | null;
  startedAt: string | null;
  progress: {
    completed: number;
    total: number;
    currentLabel: string;
  } | null;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  projectId?: string;
  sceneId?: string;
}

export interface SelectorConfig {
  flowUrl: string;
  newProjectButton: string[];
  imageModeTab: string[];
  videoModeTab: string[];
  framesToVideoTab: string[];
  ingredientsTab: string[];
  promptTextarea: string[];
  fileUploadInput: string[];
  aspectRatioButton: string[];
  aspect16x9Option: string[];
  aspect9x16Option: string[];
  generateButton: string[];
  generatingIndicator: string[];
  latestResultMedia: string[];
  downloadButton: string[];
  errorToast: string[];
}

export interface BrowserStatus {
  isOpen: boolean;
  currentUrl: string | null;
  needsLogin: boolean;
  pageTitle: string | null;
  chromePath: string | null;
}
