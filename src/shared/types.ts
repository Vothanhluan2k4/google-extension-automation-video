export type ProviderType = 'flow-tab' | 'mock-local';

export type SceneMode =
  | 'image_to_video'
  | 'chain_last_frame'
  | 'first_last_frame'
  | 'text_to_video'
  | 'ingredients_to_video';

export type ProjectMode = 'general' | 'tiktok-ad';

export type TikTokAdFormat =
  | 'ugc-review'
  | 'problem-solution'
  | 'unboxing-demo'
  | 'before-after';

export type SceneSubjectFocus = 'both' | 'character' | 'product';

export type SceneAdBeat = 'hook' | 'problem' | 'demo' | 'benefit' | 'cta';

export type ReferenceImageRole = 'character' | 'product';

export interface TikTokAdBrief {
  productName: string;
  productHighlights: string;
  ctaText: string;
  adFormat: TikTokAdFormat;
  useOriginalProductForBroll?: boolean;
}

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
  projectMode: ProjectMode;
  bgmMediaId: string | null;
  bgmVolume: number;
  burnSubtitles: boolean;
  referenceMediaIds: string[];
  characterMediaIds: string[];
  productMediaIds: string[];
  referenceVideoMediaId: string | null;
  adBrief: TikTokAdBrief;
  finalVideoMediaId: string | null;
  finalVideoExt: 'mp4' | 'webm' | null;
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
  subjectFocus: SceneSubjectFocus;
  adBeat: SceneAdBeat | null;
  imagePrompt: string;
  endImagePrompt: string;
  videoPrompt: string;
  narration: string;
  status: SceneStatus;
  imageMediaId: string | null;
  endImageMediaId: string | null;
  videoMediaId: string | null;
  errorMessage: string | null;
  retryCount: number;
  updatedAt: string;
}

export interface StoredMedia {
  id: string;
  blob: Blob;
  mimeType: string;
  filename: string;
  createdAt: string;
}

export interface AppSettings {
  imageTimeoutMs: number;
  videoTimeoutMs: number;
  maxRetries: number;
  geminiApiKey: string;
  geminiModel: string;
}

export interface SelectorConfig {
  flowUrl: string;
  newProjectButton: string[];
  imageModeTab: string[];
  videoModeTab: string[];
  framesToVideoTab: string[];
  ingredientsTab: string[];
  promptTextarea: string[];
  attachButton?: string[];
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

export type RunPhase =
  | 'IDLE'
  | 'RUNNING_IMAGES'
  | 'RUNNING_VIDEOS'
  | 'ASSEMBLING'
  | 'PAUSED_FOR_USER';

export interface RunStatusSnapshot {
  phase: RunPhase;
  activeProjectId: string | null;
  activeSceneId: string | null;
  resumePhase: 'images' | 'videos' | 'full-auto' | null;
  pauseReason: string | null;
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
}

export interface DomElementSnapshot {
  tag: string;
  role: string | null;
  ariaLabel: string | null;
  text: string;
  placeholder: string | null;
  type: string | null;
  dataTestId: string | null;
  suggestedSelector: string;
}

export interface FlowTabInfo {
  found: boolean;
  tabId: number | null;
  url: string | null;
  title: string | null;
  needsLogin: boolean;
}

export interface InspectDomResponse {
  ok: boolean;
  url: string;
  title: string;
  needsLogin: boolean;
  elements: DomElementSnapshot[];
  error?: string;
}

export interface TestAttachmentResponse {
  ok: boolean;
  strategy?: string;
  beforeCount: number;
  afterCount: number;
  addedCount: number;
  expectedCount: number;
  message: string;
  logs: string[];
}

export interface ReferenceMediaPayload {
  dataUrl: string;
  filename: string;
  role?: ReferenceImageRole;
}

export interface PortImageRequest {
  type: 'RUN_IMAGE';
  requestId: string;
  prompt: string;
  aspectRatio: AspectRatio;
  subjectFocus?: SceneSubjectFocus;
  referenceDataUrls: ReferenceMediaPayload[];
  selectors: SelectorConfig;
  timeoutMs: number;
}

export interface PortVideoRequest {
  type: 'RUN_VIDEO';
  requestId: string;
  mode: SceneMode;
  prompt: string;
  aspectRatio: AspectRatio;
  subjectFocus?: SceneSubjectFocus;
  startFrameDataUrl?: { dataUrl: string; filename: string } | null;
  endFrameDataUrl?: { dataUrl: string; filename: string } | null;
  referenceDataUrls: ReferenceMediaPayload[];
  selectors: SelectorConfig;
  timeoutMs: number;
}

export type PortRequest = PortImageRequest | PortVideoRequest;

export type PortEvent =
  | { type: 'LOG'; level: LogEntry['level']; message: string }
  | { type: 'DONE'; requestId: string; dataUrl?: string; mediaUrl?: string; mimeType: string }
  | { type: 'PAUSE_FOR_USER'; requestId: string; reason: string }
  | { type: 'ERROR'; requestId: string; message: string; retryable?: boolean };
