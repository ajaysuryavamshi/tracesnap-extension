import type {
  BoundingBox,
  Coordinates,
  ScreenshotMeta,
  SessionManifest,
  Viewport,
} from '@tracesnap/trace-schema';

export type ScreenshotExportFormat = 'zip' | 'pdf' | 'docx';

export type PdfScreenshotsPerPage = 1 | 2;

export interface ScreenshotExportItem {
  /** 1-based step index for display & ordered filenames */
  stepIndex: number;
  meta: ScreenshotMeta;
  /** Raw screenshot bytes (WebP/JPEG/PNG/SVG) */
  bytes: Uint8Array;
  /** Concise action type label, e.g. "click", "submit", "change", "blur", "navigation", "error" */
  actionType: string;
  /** Human-readable step caption, e.g. Click "Place Order" */
  label: string;
  /** Secondary hint (selector or short URL) */
  detail?: string;
  /** URL at the time of capture */
  url?: string;
  /** Timestamp (epoch ms) */
  timestamp: number;
  /** Elapsed offset from session start (ms) */
  relativeMs: number;
  /** Optional click coordinates & boundingBox from linked ActionEvent */
  coordinates?: Coordinates;
  boundingBox?: BoundingBox;
  /** Session viewport fallback for boundingBox overlay scaling */
  viewport?: Viewport;
}

export interface ScreenshotExportInput {
  manifest: Pick<
    SessionManifest,
    'sessionId' | 'title' | 'startedAt' | 'durationMs' | 'initialUrl' | 'viewport'
  >;
  items: ScreenshotExportItem[];
}

export interface ExportProgress {
  current: number;
  total: number;
  phase: string;
}

export interface RasterizedImage {
  bytes: Uint8Array;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
}

export type ImageRasterizer = (
  item: ScreenshotExportItem,
  targetMime: 'image/jpeg' | 'image/png' | 'original',
  includeOverlay: boolean,
) => Promise<RasterizedImage>;

export interface ScreenshotExportOptions {
  /** Render subtle boundingBox + click reticle overlay onto exported click screenshots (default: true) */
  includeBoundingBox?: boolean;
  /** PDF layout density: 1 or 2 screenshots per page (default: 2) */
  pdfPerPage?: PdfScreenshotsPerPage;
  /** Optional progress callback */
  onProgress?: (progress: ExportProgress) => void;
  /** Optional rasterizer override (used by Node tests where canvas/createImageBitmap are unavailable) */
  rasterizer?: ImageRasterizer;
}

export interface ExportArtifact {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  screenshotCount: number;
}
