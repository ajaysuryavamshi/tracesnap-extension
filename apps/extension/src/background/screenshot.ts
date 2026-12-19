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
  SCREENSHOT_QUEUE_MAX_SIZE,
} from '../shared/constants';
import { saveScreenshot } from '../shared/db';

export type ScreenshotSlot = 'after' | 'before';
export type CaptureEventKind = 'action' | 'console';

export interface CaptureRequest {
  sessionId: string;
  windowId: number;
  tabId?: number;
  trigger: ScreenshotTrigger;
  relativeMs: number;
  eventId?: string;
  eventKind?: CaptureEventKind;
  slot?: ScreenshotSlot;
  url?: string;
  /** Optional settle delay (e.g., 250ms after a click) before executing */
  settleMs?: number;
  /** Insert ahead of queued auto-captures (used for manual snapshots or before-click) */
  front?: boolean;
}

export interface CaptureOutcome {
  meta?: ScreenshotMeta;
  capReached?: boolean;
  error?: string;
}

interface QueuedCaptureJob {
  req: CaptureRequest;
  readyAt: number;
  retriedQuota: boolean;
}

const RESTRICTED_SCHEMES = [
  'chrome://',
  'chrome-extension://',
  'devtools://',
  'edge://',
  'about:',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
];

function isRestrictedUrl(url: string | undefined): boolean {
  if (!url) return false;
  return RESTRICTED_SCHEMES.some((scheme) => url.startsWith(scheme));
}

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

async function dataUrlToWebpBytes(
  dataUrl: string,
): Promise<{ data: ArrayBuffer; mimeType: string; width: number; height: number }> {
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
      const webpBlob = await canvas.convertToBlob({
        type: 'image/webp',
        quality: SCREENSHOT_QUALITY,
      });
      const actualMime = webpBlob.type || 'image/webp';
      const data = await webpBlob.arrayBuffer();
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
        // Fall through to raw decoded bytes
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

export interface ScreenshotCapturerCallbacks {
  getCurrentCount: () => number;
  isSessionActive: (sessionId: string) => boolean;
  onCaptured: (meta: ScreenshotMeta, req: CaptureRequest) => void;
  onFailed: (req: CaptureRequest, message: string, showToast: boolean) => void;
  onCapReached: () => void;
}

export class ScreenshotCapturer {
  private lastCaptureAt = 0;
  private inFlight = false;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: QueuedCaptureJob[] = [];
  private pendingWrites: Set<Promise<void>> = new Set();

  constructor(private readonly callbacks: ScreenshotCapturerCallbacks) {}

  get queuedCount(): number {
    return this.queue.length;
  }

  reset(): void {
    this.lastCaptureAt = 0;
    this.queue = [];
    if (this.drainTimer !== null) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
  }

  async flush(): Promise<void> {
    if (this.drainTimer !== null) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    this.queue = [];
    if (this.pendingWrites.size > 0) {
      await Promise.allSettled(Array.from(this.pendingWrites));
    }
  }

  enqueue(req: CaptureRequest): void {
    if (!this.callbacks.isSessionActive(req.sessionId)) {
      return;
    }

    if (
      this.callbacks.getCurrentCount() + this.queue.length >=
      SCREENSHOT_MAX_PER_SESSION
    ) {
      if (this.callbacks.getCurrentCount() >= SCREENSHOT_MAX_PER_SESSION) {
        this.callbacks.onCapReached();
        this.callbacks.onFailed(
          req,
          `Screenshot cap reached (${SCREENSHOT_MAX_PER_SESSION}).`,
          false,
        );
        return;
      }
    }

    // Bound FIFO queue size to protect memory during rapid automated clicks
    if (this.queue.length >= SCREENSHOT_QUEUE_MAX_SIZE) {
      const dropIndex = this.queue.findIndex(
        (j) => j.req.trigger !== 'error' && j.req.trigger !== 'manual',
      );
      const removed = this.queue.splice(dropIndex >= 0 ? dropIndex : 0, 1)[0];
      if (removed) {
        this.callbacks.onFailed(
          removed.req,
          'Screenshot queue overflow; capture skipped.',
          false,
        );
      }
    }

    const job: QueuedCaptureJob = {
      req,
      readyAt: Date.now() + Math.max(0, req.settleMs ?? 0),
      retriedQuota: false,
    };

    if (req.front) {
      this.queue.unshift(job);
    } else {
      this.queue.push(job);
    }

    this.pump();
  }

  async captureNow(req: CaptureRequest): Promise<CaptureOutcome> {
    if (this.callbacks.getCurrentCount() >= SCREENSHOT_MAX_PER_SESSION) {
      this.callbacks.onCapReached();
      const msg = `Screenshot cap (${SCREENSHOT_MAX_PER_SESSION}) reached.`;
      this.callbacks.onFailed(req, msg, true);
      return { capReached: true, error: msg };
    }
    if (this.inFlight) {
      return { error: 'Another screenshot capture is already in progress.' };
    }
    return this.executeCapture({ req, readyAt: Date.now(), retriedQuota: false }, true);
  }

  private pump(): void {
    if (this.inFlight || this.queue.length === 0) return;
    if (this.drainTimer !== null) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }

    const next = this.queue[0];
    if (!next) return;

    const now = Date.now();
    const rateLimitAt =
      this.lastCaptureAt > 0
        ? this.lastCaptureAt + SCREENSHOT_MIN_INTERVAL_MS
        : now;
    const waitMs = Math.max(0, next.readyAt - now, rateLimitAt - now);

    if (waitMs > 0) {
      this.drainTimer = setTimeout(() => {
        this.drainTimer = null;
        this.pump();
      }, waitMs);
      return;
    }

    this.queue.shift();
    void this.executeCapture(next, false);
  }

  private async executeCapture(
    job: QueuedCaptureJob,
    isManual: boolean,
  ): Promise<CaptureOutcome> {
    const { req } = job;
    if (!this.callbacks.isSessionActive(req.sessionId)) {
      return { error: 'Recording session is no longer active.' };
    }

    if (this.callbacks.getCurrentCount() >= SCREENSHOT_MAX_PER_SESSION) {
      this.callbacks.onCapReached();
      const msg = `Screenshot cap (${SCREENSHOT_MAX_PER_SESSION}) reached.`;
      this.callbacks.onFailed(req, msg, isManual);
      return { capReached: true, error: msg };
    }

    this.inFlight = true;
    this.lastCaptureAt = Date.now();

    const task = (async (): Promise<CaptureOutcome> => {
      try {
        let targetWindowId = req.windowId;
        if (req.tabId !== undefined) {
          try {
            const tab = await chrome.tabs.get(req.tabId);
            if (!tab.active) {
              const msg = 'Recorded tab was not active during screenshot capture.';
              console.warn('[TraceSnap]', msg);
              this.callbacks.onFailed(req, msg, isManual);
              return { error: msg };
            }
            if (isRestrictedUrl(tab.url)) {
              const msg = 'Cannot capture screenshots on restricted browser pages.';
              console.warn('[TraceSnap]', msg);
              this.callbacks.onFailed(req, msg, isManual);
              return { error: msg };
            }
            if (tab.windowId !== undefined) {
              targetWindowId = tab.windowId;
            }
          } catch {
            // Fall back to recorded windowId if tab lookup fails transiently
          }
        }

        const dataUrl = await chrome.tabs.captureVisibleTab(targetWindowId, {
          format: 'jpeg',
          quality: 80,
        });
        if (!dataUrl) {
          const msg = 'captureVisibleTab returned an empty image.';
          console.warn('[TraceSnap]', msg);
          this.callbacks.onFailed(req, msg, isManual);
          return { error: msg };
        }
        if (!this.callbacks.isSessionActive(req.sessionId)) {
          return {};
        }

        const { data, mimeType, width, height } =
          await dataUrlToWebpBytes(dataUrl);
        if (!this.callbacks.isSessionActive(req.sessionId)) {
          return {};
        }

        const ext = extensionForMime(mimeType);
        const seq = String(this.callbacks.getCurrentCount() + 1).padStart(4, '0');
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

        this.callbacks.onCaptured(meta, req);
        return { meta };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn('[TraceSnap] Screenshot capture failed:', message);

        // Retry once automatically if Chrome's sliding-window quota fired
        if (
          !isManual &&
          !job.retriedQuota &&
          message.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND') &&
          this.callbacks.isSessionActive(req.sessionId)
        ) {
          this.queue.unshift({
            req,
            readyAt: Date.now() + 650,
            retriedQuota: true,
          });
          return { error: message };
        }

        this.callbacks.onFailed(req, message, true);
        return { error: message };
      } finally {
        this.inFlight = false;
        this.pump();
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
