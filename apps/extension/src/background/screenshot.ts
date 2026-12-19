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
  tabId?: number;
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
  error?: string;
}

const HIGH_PRIORITY_TRIGGERS = new Set<ScreenshotTrigger>([
  'session_start',
  'navigation',
  'error',
  'submit',
  'manual',
]);

function decodeDataUrl(dataUrl: string): {
  data: ArrayBuffer;
  mimeType: string;
} {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Malformed data URL returned by captureVisibleTab.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  const mimeType = mimeMatch?.[1]?.toLowerCase() || 'image/jpeg';

  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return { data: out.buffer, mimeType };
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('png')) return 'png';
  return 'jpg';
}

async function dataUrlToImageBytes(
  dataUrl: string,
): Promise<{ data: ArrayBuffer; mimeType: string; width: number; height: number }> {
  // Decode directly from base64 (avoids fetch(data:) quirks inside MV3 service workers)
  const decoded = decodeDataUrl(dataUrl);

  if (
    typeof createImageBitmap !== 'function' ||
    typeof OffscreenCanvas !== 'function'
  ) {
    return {
      data: decoded.data,
      mimeType: decoded.mimeType,
      width: 0,
      height: 0,
    };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    const sourceBlob = new Blob([decoded.data], { type: decoded.mimeType });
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
        data: decoded.data,
        mimeType: decoded.mimeType,
        width: bitmap.width,
        height: bitmap.height,
      };
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    try {
      const converted = await canvas.convertToBlob({
        type: 'image/webp',
        quality: SCREENSHOT_QUALITY,
      });
      const actualMime = converted.type || 'image/webp';
      const data = await converted.arrayBuffer();
      if (data.byteLength > 0) {
        return { data, mimeType: actualMime, width, height };
      }
    } catch {
      try {
        const jpegBlob = await canvas.convertToBlob({
          type: 'image/jpeg',
          quality: SCREENSHOT_QUALITY,
        });
        const actualMime = jpegBlob.type || 'image/jpeg';
        const data = await jpegBlob.arrayBuffer();
        if (data.byteLength > 0) {
          return { data, mimeType: actualMime, width, height };
        }
      } catch {
        // Fall back to original decoded JPEG bytes
      }
    }

    return {
      data: decoded.data,
      mimeType: decoded.mimeType,
      width: bitmap.width,
      height: bitmap.height,
    };
  } catch (err) {
    console.warn('[TraceSnap] WebP transcode failed, storing raw JPEG:', err);
    return {
      data: decoded.data,
      mimeType: decoded.mimeType,
      width: 0,
      height: 0,
    };
  } finally {
    bitmap?.close();
  }
}

async function resolveWindowId(req: CaptureRequest): Promise<number> {
  if (req.tabId !== undefined) {
    try {
      const tab = await chrome.tabs.get(req.tabId);
      if (tab.windowId !== undefined) {
        return tab.windowId;
      }
    } catch {
      // Fallback to recorded windowId
    }
  }
  return req.windowId;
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
    private readonly onError?: (message: string) => void,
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

  schedule(req: CaptureRequest, delayOverrideMs?: number): void {
    if (req.currentCount >= SCREENSHOT_MAX_PER_SESSION) {
      this.onCapReached();
      return;
    }

    const isHigh =
      req.priority === 'high' || HIGH_PRIORITY_TRIGGERS.has(req.trigger);
    const now = Date.now();
    const elapsed = now - this.lastCaptureAt;

    if (
      delayOverrideMs === undefined &&
      !this.inFlight &&
      elapsed >= SCREENSHOT_MIN_INTERVAL_MS
    ) {
      void this.executeCapture(req, false);
      return;
    }

    // Replace queued capture if empty or incoming request is higher priority
    if (!this.pendingRequest || isHigh) {
      this.pendingRequest = req;
    }

    if (this.trailingTimer === null) {
      const waitMs =
        delayOverrideMs ?? Math.max(80, SCREENSHOT_MIN_INTERVAL_MS - elapsed);
      this.trailingTimer = setTimeout(() => {
        this.trailingTimer = null;
        const next = this.pendingRequest;
        this.pendingRequest = null;
        if (next && !this.inFlight && this.isSessionActive(next.sessionId)) {
          void this.executeCapture(next, false);
        }
      }, waitMs);
    }
  }

  async captureNow(req: CaptureRequest): Promise<CaptureOutcome> {
    if (req.currentCount >= SCREENSHOT_MAX_PER_SESSION) {
      this.onCapReached();
      return { capReached: true, error: 'Screenshot cap (300) reached.' };
    }
    if (this.inFlight) {
      return { error: 'Another screenshot capture is already in progress.' };
    }
    return this.executeCapture(req, true);
  }

  private async executeCapture(
    req: CaptureRequest,
    isManual: boolean,
  ): Promise<CaptureOutcome> {
    if (!this.isSessionActive(req.sessionId)) {
      return { error: 'Recording session is no longer active.' };
    }

    this.inFlight = true;
    this.lastCaptureAt = Date.now();

    const task = (async (): Promise<CaptureOutcome> => {
      try {
        const windowId = await resolveWindowId(req);
        // Capture JPEG first (smaller intermediate IPC payload than PNG), then transcode to WebP
        const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
          format: 'jpeg',
          quality: 80,
        });
        if (!dataUrl) {
          const msg = 'captureVisibleTab returned an empty image.';
          console.warn('[TraceSnap]', msg);
          this.onError?.(msg);
          return { error: msg };
        }
        if (!this.isSessionActive(req.sessionId)) {
          return {};
        }

        const { data, mimeType, width, height } =
          await dataUrlToImageBytes(dataUrl);
        if (!this.isSessionActive(req.sessionId)) {
          return {};
        }

        const ext = extensionForMime(mimeType);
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
          byteSize: data.byteLength,
          trigger: req.trigger,
          eventId: req.eventId,
          url: req.url,
        };

        await saveScreenshot({
          id,
          sessionId: req.sessionId,
          meta,
          data,
        });

        this.onCaptured(meta);
        return { meta };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn('[TraceSnap] Screenshot capture failed:', message);

        // Retry once automatically if Chrome's sliding-window rate limit hit
        if (
          !isManual &&
          message.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND') &&
          this.isSessionActive(req.sessionId)
        ) {
          this.schedule(req, 1100);
          return { error: message };
        }

        this.onError?.(`Screenshot capture failed: ${message}`);
        return { error: message };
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
