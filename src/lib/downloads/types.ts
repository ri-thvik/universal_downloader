/** Client-safe contracts shared by the API routes and the React app. */

export type TaskStatus =
  | 'queued'
  | 'downloading'
  | 'converting'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'paused';

export interface PublicTask {
  id: string;
  batchId: string | null;
  sourceUrl: string;
  platform: string;
  platformLabel: string | null;
  mediaType: string;
  title: string | null;
  author: string | null;
  thumbnail: string | null;
  durationSeconds: number | null;
  formatId: string | null;
  outputFormat: string;
  quality: string | null;
  status: TaskStatus;
  phase: string | null;
  progress: number;
  downloadedBytes: number;
  totalBytes: number | null;
  speedBps: number | null;
  etaSeconds: number | null;
  errorMessage: string | null;
  errorCode: string | null;
  fileName: string | null;
  attempt: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TaskEvent {
  type: 'update' | 'removed' | 'cleared';
  tasks: PublicTask[];
}

export interface AnalyzeResponseMediaFormat {
  id: string;
  kind: 'video' | 'audio' | 'image';
  label: string;
  container: string;
  height?: number;
  fps?: number;
  abr?: number;
  sizeBytes?: number;
  hasAudio?: boolean;
  needsMerge?: boolean;
  source: 'ytdlp' | 'direct';
  note?: string;
  estimatedBytes?: number;
}

export interface AnalyzeResponse {
  sourceUrl: string;
  platform: string;
  platformLabel: string;
  mediaType: 'video' | 'audio' | 'image' | 'collection';
  title: string;
  author: string | null;
  thumbnail: string | null;
  durationSeconds: number | null;
  webpage: string | null;
  extractor: string | null;
  engine: 'ytdlp' | 'direct' | 'metadata-only';
  warnings: string[];
  formats: AnalyzeResponseMediaFormat[];
  entries: {
    id: string;
    title: string;
    url: string;
    mediaType: 'video' | 'audio' | 'image';
    thumbnail: string | null;
    durationSeconds: number | null;
  }[];
  engineStatus: {
    available: boolean;
    version?: string;
    ffmpeg: boolean;
    ffmpegVersion?: string;
    detail?: string;
  };
}

export interface EngineStatusResponse {
  ok: boolean;
  engine: { available: boolean; version?: string; detail?: string };
  ffmpeg: { available: boolean; version?: string; pathConfigured: boolean };
  storage: { writable: boolean; freeBytes: number | null };
  platformCount: number;
}
