import { Capacitor, registerPlugin } from '@capacitor/core';

export type SermonRecorderState = 'idle' | 'recording' | 'paused' | 'interrupted';

export interface SermonRecorderSnapshot {
  state: SermonRecorderState;
  elapsedMs: number;
  interrupted: boolean;
  startedAt: string;
  fileName?: string;
}

export interface FinishedSermonRecording {
  fileName: string;
  durationMs: number;
  startedAt: string;
  interrupted: boolean;
}

export interface SermonPlaybackSnapshot {
  loaded: boolean;
  playing: boolean;
  positionMs: number;
  durationMs: number;
}

export interface SermonRecorderPlugin {
  start(options: { fileName: string }): Promise<SermonRecorderSnapshot>;
  pause(options: { fileName: string }): Promise<SermonRecorderSnapshot>;
  resume(options: { fileName: string }): Promise<SermonRecorderSnapshot>;
  finish(options: { fileName: string }): Promise<FinishedSermonRecording>;
  discard(options: { fileName: string }): Promise<void>;
  status(): Promise<SermonRecorderSnapshot>;
  inspectInterruptedRecording(options: { fileName: string }): Promise<
    { state: 'readable'; durationMs: number } | { state: 'active' | 'missing' | 'unreadable' }
  >;
  playRecording(options: { fileName: string }): Promise<SermonPlaybackSnapshot>;
  togglePlayback(): Promise<SermonPlaybackSnapshot>;
  seekPlayback(options: { positionMs: number }): Promise<SermonPlaybackSnapshot>;
  stopPlayback(): Promise<void>;
  playbackStatus(): Promise<SermonPlaybackSnapshot>;
  deleteRecording(options: { fileName: string }): Promise<void>;
  prepareOriginalAudioExport(options: { fileName: string; token: string }): Promise<{ uri: string; sizeBytes: number }>;
  cleanupOriginalAudioExport(options: { token: string }): Promise<void>;
  cleanupAbandonedOriginalAudioExports(): Promise<void>;
  prepareTranscriptionParts(options: { fileName: string; token?: string }): Promise<PreparedTranscriptionParts>;
  cleanupTranscriptionParts(options: { token: string }): Promise<void>;
  uploadTranscriptionPart(options: TranscriptionPartUploadOptions): Promise<TranscriptionPartUploadResult>;
  cancelTranscriptionUploads(options: { jobId: string }): Promise<{ settled: boolean }>;
}

export interface TranscriptionAudioPart {
  partIndex: number;
  startMs: number;
  endMs: number;
  sizeBytes: number;
}

export interface TranscriptionPartUploadOptions {
  jobId: string;
  token: string;
  partIndex: number;
  uploadUrl: string;
  accessToken: string;
  apiKey: string;
}

export interface TranscriptionPartUploadResult {
  success: boolean;
  httpStatus: number;
  uploadedBytes: number;
}

export interface PreparedTranscriptionParts {
  token: string;
  parts: TranscriptionAudioPart[];
}

export const sermonRecorderNative = registerPlugin<SermonRecorderPlugin>('SermonRecorder');


export function isSermonRecorderAvailable(): boolean {
  return Capacitor.getPlatform() === 'ios';
}
