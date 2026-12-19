import {
  ARCHIVE_PATHS,
  type ScreenshotMeta,
  type ScreenshotTrigger,
} from '@tracesnap/trace-schema';
import {
  SCREENSHOT_MAX_PER_SESSION,
  SCREENSHOT_MAX_WIDTH,
  SCREENSHOT_MIN_INTERVAL_MS,
  SCREENSHOT_QUALITY,
} from '../shared/constants';
import { saveScreenshot } from '../shared/db';

export interface CaptureRequest {
  sessionId: string;
  windowId: number;
  trigger: ScreenshotTrigger;
  relativeMs: number;
  eventId?: string;
  url?: string;
  currentCount: number;
  priority?: 'normal' | 'high';
}

export interface CaptureOutcome {
  meta?: ScreenshotMeta;
  capReached?: boolean;
}

const HIGH_PRIORITY_TRIGGERS = new Set<ScreenshotTrigger>([
  'session_start',
  'navigation',
  'error',
  'submit',
  'manual',
]);

async function dataUrlToWebpBlob(
  dataUrl: string,
): Promise<{ blob: Blob; mimeType: string; width: number; height: number }> {
  const response = await fetch(dataUrl);
  const sourceBlob = await response.blob();

  if (
    typeof createImageBitmap !== 'function' ||
    typeof OffscreenCanvas !== 'function'
  ) {
    return {
      blob: sourceBlob,
      mimeType: sourceBlob.type || 'image/jpeg',
      width: 0,
      height: 0,
    };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(sourceBlob);
    const scale =
      bitmap.width > SCREENSHOT_MAX_WIDTH
        ? SCREENSHOT_MAX_WIDTH / bitmap.width
        : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: sourceBlob,
        mimeType: sourceBlob.type || 'image/jpeg',
        width: bitmap.width,
        height: bitmap.height,
      };
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    try {
      const webpBlob = await canvas.convertToBlob({
        type: 'image/webp',
        quality: SCREENSHOT_QUALITY,
      });
      return { blob: webpBlob, mimeType: 'image/webp', width, height };
    } catch {
      const jpegBlob = await canvas.convertToBlob({
        type: 'image/jpeg',
        quality: SCREENSHOT_QUALITY,
      });
      return { blob: jpegBlob, mimeType: 'image/jpeg', width, height };
    }
  } finally {
    bitmap?.close();
  }
}

export class ScreenshotCapturer {
  private lastCaptureAt = 0;
  private inFlight = false;
  private trailingTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingRequest: CaptureRequest | null = null;
  private pendingWrites: Set<Promise<void>> = new Set();

  constructor(
    private readonly onCaptured: (meta: ScreenshotMeta) => void,
    private readonly onCapReached: () => void,
    private readonly isSessionActive: (sessionId: string) => boolean,
  ) {}

  reset(): void {
    this.lastCaptureAt = 0;
    this.pendingRequest = null;
    if (this.trailingTimer !== null) {
      clearTimeout(this.trailingTimer);
      this.trailingTimer = null;
    }
  }

  async flush(): Promise<void> {
    if (this.trailingTimer !== null) {
      clearTimeout(this.trailingTimer);
      this.trailingTimer = null;
    }
    this.pendingRequest = null;
    if (this.pendingWrites.size > 0) {
      await Promise.allSettled(Array.from(this.pendingWrites));
    }
  }

  schedule(req: CaptureRequest): void {
    if (req.currentCount >= SCREENSHOT_MAX_PER_SESSION) {
      this.onCapReached();
      return;
    }

    const isHigh =
      req.priority === 'high' || HIGH_PRIORITY_TRIGGERS.has(req.trigger);
    const now = Date.now();
    const elapsed = now - this.lastCaptureAt;

    if (!this.inFlight && elapsed >= SCREENSHOT_MIN_INTERVAL_MS) {
      void this.executeCapture(req);
      return;
    }

    // Replace queued capture if empty or incoming request is higher priority
    if (!this.pendingRequest || isHigh) {
      this.pendingRequest = req;
    }

    if (this.trailingTimer === null) {
      const waitMs = Math.max(80, SCREENSHOT_MIN_INTERVAL_MS - elapsed);
      this.trailingTimer = setTimeout(() => {
        this.trailingTimer = null;
        const next = this.pendingRequest;
        this.pendingRequest = null;
        if (next && !this.inFlight && this.isSessionActive(next.sessionId)) {
          void this.executeCapture(next);
        }
      }, waitMs);
    }
  }

  async captureNow(req: CaptureRequest): Promise<CaptureOutcome> {
    if (req.currentCount >= SCREENSHOT_MAX_PER_SESSION) {
      this.onCapReached();
      return { capReached: true };
    }
    if (this.inFlight) {
      return {};
    }
    const meta = await this.executeCapture(req);
    return { meta };
  }

  private async executeCapture(
    req: CaptureRequest,
  ): Promise<ScreenshotMeta | undefined> {
    if (!this.isSessionActive(req.sessionId)) return undefined;

    this.inFlight = true;
    this.lastCaptureAt = Date.now();

    const task = (async (): Promise<ScreenshotMeta | undefined> => {
      try {
        // Capture JPEG first (smaller intermediate IPC payload than PNG), then transcode to WebP
        const dataUrl = await chrome.tabs.captureVisibleTab(req.windowId, {
          format: 'jpeg',
          quality: 80,
        });
        if (!dataUrl || !this.isSessionActive(req.sessionId)) {
          return undefined;
        }

        const { blob, mimeType, width, height } =
          await dataUrlToWebpBlob(dataUrl);
        if (!this.isSessionActive(req.sessionId)) {
          return undefined;
        }

        const ext = mimeType === 'image/webp' ? 'webp' : 'jpg';
        const seq = String(req.currentCount + 1).padStart(4, '0');
        const id = `shot-${seq}-${crypto.randomUUID().slice(0, 8)}`;
        const path = `${ARCHIVE_PATHS.screenshotsDir}/${id}.${ext}`;

        const meta: ScreenshotMeta = {
          id,
          path,
          timestamp: Date.now(),
          relativeMs: Math.max(0, Math.round(req.relativeMs)),
          mimeType,
          width: width || undefined,
          height: height || undefined,
          byteSize: blob.size,
          trigger: req.trigger,
          eventId: req.eventId,
          url: req.url,
        };

        await saveScreenshot({
          id,
          sessionId: req.sessionId,
          meta,
          blob,
        });

        this.onCaptured(meta);
        return meta;
      } catch {
        // Expected on restricted pages (chrome://, Chrome Web Store, minimized window)
        return undefined;
      } finally {
        this.inFlight = false;
      }
    })();

    const tracked = task.then(() => undefined);
    this.pendingWrites.add(tracked);
    tracked.finally(() => {
      this.pendingWrites.delete(tracked);
    });

    return task;
  }
}
