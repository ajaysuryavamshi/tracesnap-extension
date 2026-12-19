import type {
  ActionEvent,
  ConsoleEvent,
  NetworkEvent,
  ScreenshotMeta,
  SessionManifest,
} from '@tracesnap/trace-schema';

export type InspectorTab = 'network' | 'console' | 'metadata';

export interface LoadedScreenshot {
  meta: ScreenshotMeta;
  url: string;
  /** Raw extracted image bytes (for zero-copy Screenshots Only export) */
  bytes?: Uint8Array;
}

export interface LoadedTrace {
  fileName: string;
  fileSizeBytes: number;
  manifest: SessionManifest;
  actions: ActionEvent[];
  network: NetworkEvent[];
  console: ConsoleEvent[];
  screenshots: LoadedScreenshot[];
  /** Call when replacing/unmounting a loaded trace to release Blob object URLs */
  dispose: () => void;
}

export interface ParsedTraceArchive {
  fileName: string;
  fileSizeBytes: number;
  manifest: SessionManifest;
  actions: ActionEvent[];
  network: NetworkEvent[];
  console: ConsoleEvent[];
  screenshotEntries: Array<{
    meta: ScreenshotMeta;
    bytes: Uint8Array;
  }>;
}

export type TimelineStep =
  | {
      id: string;
      kind: 'action';
      relativeMs: number;
      timestamp: number;
      event: ActionEvent;
    }
  | {
      id: string;
      kind: 'error';
      relativeMs: number;
      timestamp: number;
      event: ConsoleEvent;
    };

export interface ScreenshotMatch {
  screenshot: LoadedScreenshot;
  beforeScreenshot?: LoadedScreenshot;
  exact: boolean;
}
