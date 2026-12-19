import type {
  ActionEvent,
  ConsoleEvent,
  ScreenshotMeta,
  SessionManifest,
} from '@tracesnap/trace-schema';
import type {
  RasterizedImage,
  ScreenshotExportItem,
} from './types.js';

export function formatRelativeMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  if (safe < 1000) return `${safe}ms`;
  const totalSec = safe / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(totalSec < 10 ? 2 : 1)}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = String(Math.round(totalSec % 60)).padStart(2, '0');
  return `${mins}m ${secs}s`;
}

export function formatTimestamp(epochMs: number): string {
  const d = new Date(epochMs);
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function slugifySegment(raw: string, maxLen = 32): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/https?:\/\/[^/]+/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return 'step';
  return cleaned.slice(0, maxLen).replace(/-+$/g, '') || 'step';
}

export function sanitizeSessionIdForFile(sessionId: string): string {
  const cleaned = sessionId
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, 48) || 'session';
}

export function extensionForMime(mimeType: string): 'webp' | 'png' | 'jpg' {
  const lower = mimeType.toLowerCase();
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('png')) return 'png';
  return 'jpg';
}

export function buildScreenshotFileName(
  item: Pick<ScreenshotExportItem, 'stepIndex' | 'actionType' | 'label'>,
  mimeType: string,
): string {
  const prefix = String(item.stepIndex).padStart(3, '0');
  const typeSlug = slugifySegment(item.actionType.replace(/_/g, '-'), 18);
  let labelSlug = slugifySegment(item.label, 32);
  if (labelSlug.startsWith(`${typeSlug}-`)) {
    labelSlug = labelSlug.slice(typeSlug.length + 1);
  }
  const combined =
    labelSlug && labelSlug !== 'step' && labelSlug !== typeSlug
      ? `${prefix}-${typeSlug}-${labelSlug.slice(0, 28).replace(/-+$/g, '')}`
      : `${prefix}-${typeSlug}`;
  return `${combined}.${extensionForMime(mimeType)}`;
}

function shortPath(rawUrl: string | undefined): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.pathname}${parsed.search}` || '/';
  } catch {
    return rawUrl;
  }
}

function describeActionEvent(ev: ActionEvent): { label: string; detail?: string } {
  switch (ev.type) {
    case 'click': {
      const target = ev.selector?.text || ev.selector?.name || ev.selector?.testId || ev.selector?.tagName || 'element';
      return {
        label: `click ${target}`,
        detail: ev.selector?.primary,
      };
    }
    case 'submit': {
      const form = ev.selector?.testId || ev.selector?.name || ev.selector?.primary || 'form';
      return {
        label: `submit ${form}`,
        detail: ev.meta?.method ? `${String(ev.meta.method)} ${ev.selector?.primary ?? ''}`.trim() : ev.selector?.primary,
      };
    }
    case 'change': {
      const name = ev.selector?.name || ev.selector?.testId || ev.selector?.ariaLabel || ev.selector?.tagName || 'field';
      return {
        label: `change ${name}`,
        detail: ev.redacted ? '[redacted]' : ev.value,
      };
    }
    case 'blur':
    case 'input': {
      const name = ev.selector?.name || ev.selector?.testId || ev.selector?.ariaLabel || ev.selector?.tagName || 'input';
      return {
        label: `${ev.type} ${name}`,
        detail: ev.redacted ? '[redacted]' : ev.value,
      };
    }
    case 'navigation':
    case 'spa_navigation': {
      const path = shortPath(ev.toUrl ?? ev.url);
      return {
        label: ev.type === 'spa_navigation' ? `route ${path}` : `nav ${path}`,
        detail: ev.toUrl ?? ev.url,
      };
    }
    default:
      return {
        label: `${ev.type}`,
        detail: ev.selector?.primary ?? ev.url,
      };
  }
}

export interface RawScreenshotAsset {
  meta: ScreenshotMeta;
  bytes: Uint8Array;
}

/**
 * Matches screenshots strictly to their corresponding action or error metadata
 * in chronological order without bundling network or console telemetry.
 */
export function buildOrderedExportItems(
  manifest: Pick<SessionManifest, 'viewport'>,
  actions: ActionEvent[],
  consoleEvents: ConsoleEvent[],
  assets: RawScreenshotAsset[],
): ScreenshotExportItem[] {
  const actionsById = new Map<string, ActionEvent>();
  const actionsByShotId = new Map<string, ActionEvent>();
  for (const act of actions) {
    actionsById.set(act.id, act);
    if (act.screenshotId) actionsByShotId.set(act.screenshotId, act);
    if (act.beforeScreenshotId) actionsByShotId.set(act.beforeScreenshotId, act);
  }

  const errorsById = new Map<string, ConsoleEvent>();
  const errorsByShotId = new Map<string, ConsoleEvent>();
  for (const con of consoleEvents) {
    if (
      con.level === 'error' ||
      con.level === 'pageerror' ||
      con.level === 'unhandledrejection'
    ) {
      errorsById.set(con.id, con);
      if (con.screenshotId) errorsByShotId.set(con.screenshotId, con);
    }
  }

  const sorted = [...assets].sort((a, b) => a.meta.timestamp - b.meta.timestamp);

  return sorted.map((asset, idx) => {
    const { meta, bytes } = asset;
    const action =
      actionsByShotId.get(meta.id) ??
      (meta.eventId ? actionsById.get(meta.eventId) : undefined);
    const errEvent =
      !action
        ? (errorsByShotId.get(meta.id) ??
          (meta.eventId ? errorsById.get(meta.eventId) : undefined))
        : undefined;

    if (action) {
      const { label, detail } = describeActionEvent(action);
      const isBefore = meta.trigger === 'click_before' || action.beforeScreenshotId === meta.id;
      return {
        stepIndex: idx + 1,
        meta,
        bytes,
        actionType: isBefore ? 'click-before' : action.type,
        label: isBefore ? `${label} (before)` : label,
        detail,
        url: action.url || meta.url,
        timestamp: meta.timestamp,
        relativeMs: meta.relativeMs,
        coordinates: action.type === 'click' ? action.coordinates : undefined,
        boundingBox: action.type === 'click' ? action.boundingBox : undefined,
        viewport: manifest.viewport,
      };
    }

    if (errEvent) {
      return {
        stepIndex: idx + 1,
        meta,
        bytes,
        actionType: errEvent.level,
        label: `${errEvent.level}: ${errEvent.text.slice(0, 64)}`,
        detail: shortPath(errEvent.source?.url ?? errEvent.url),
        url: errEvent.url || meta.url,
        timestamp: meta.timestamp,
        relativeMs: meta.relativeMs,
        viewport: manifest.viewport,
      };
    }

    const fallbackLabel =
      meta.trigger === 'session_start'
        ? 'session start'
        : meta.trigger === 'manual'
          ? 'manual snapshot'
          : `${meta.trigger.replace(/_/g, ' ')} ${shortPath(meta.url)}`.trim();

    return {
      stepIndex: idx + 1,
      meta,
      bytes,
      actionType: meta.trigger,
      label: fallbackLabel,
      detail: meta.url,
      url: meta.url,
      timestamp: meta.timestamp,
      relativeMs: meta.relativeMs,
      viewport: manifest.viewport,
    };
  });
}

function drawClickOverlay(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  item: ScreenshotExportItem,
  imgWidth: number,
  imgHeight: number,
): void {
  const refW = item.boundingBox?.viewportWidth ?? item.viewport?.width ?? 0;
  const refH = item.boundingBox?.viewportHeight ?? item.viewport?.height ?? 0;
  if (refW <= 0 || refH <= 0) return;

  const scaleX = imgWidth / refW;
  const scaleY = imgHeight / refH;

  ctx.save();

  if (item.boundingBox && item.boundingBox.width > 0 && item.boundingBox.height > 0) {
    const x = item.boundingBox.x * scaleX;
    const y = item.boundingBox.y * scaleY;
    const w = Math.max(8, item.boundingBox.width * scaleX);
    const h = Math.max(8, item.boundingBox.height * scaleY);
    const lineW = Math.max(2, Math.round(Math.min(imgWidth, imgHeight) / 360));

    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.roundRect?.(x, y, w, h, 6) ?? ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.stroke();
  }

  if (item.coordinates) {
    const cx = item.coordinates.x * scaleX;
    const cy = item.coordinates.y * scaleY;
    const r = Math.max(10, Math.round(Math.min(imgWidth, imgHeight) / 55));

    ctx.fillStyle = 'rgba(244, 63, 94, 0.24)';
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.95)';
    ctx.lineWidth = Math.max(2, Math.round(r / 5));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(244, 63, 94, 1)';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(3, r / 3.2), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

async function canvasToBytes(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  quality: number,
): Promise<Uint8Array> {
  if ('convertToBlob' in canvas) {
    const blob = await canvas.convertToBlob({ type: mimeType, quality });
    return new Uint8Array(await blob.arrayBuffer());
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Canvas encoding returned null.'))),
      mimeType,
      quality,
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Browser-native rasterizer: decodes WebP/JPEG/PNG/SVG via createImageBitmap,
 * optionally draws click boundingBox & reticle overlay, and outputs JPEG/PNG bytes
 * compatible with PDF and DOCX embedders.
 */
export async function defaultBrowserRasterizer(
  item: ScreenshotExportItem,
  targetMime: 'image/jpeg' | 'image/png' | 'original',
  includeOverlay: boolean,
): Promise<RasterizedImage> {
  const hasOverlay =
    includeOverlay &&
    (Boolean(item.boundingBox) || Boolean(item.coordinates));
  const origMime = item.meta.mimeType || 'image/webp';
  const origNormalized: 'image/jpeg' | 'image/png' | 'image/webp' =
    origMime.includes('png')
      ? 'image/png'
      : origMime.includes('jpeg') || origMime.includes('jpg')
        ? 'image/jpeg'
        : 'image/webp';

  // Fast path: keep original compressed bytes untouched when format matches and no overlay is needed
  if (
    !hasOverlay &&
    (targetMime === 'original' ||
      (targetMime === origNormalized &&
        (origNormalized === 'image/jpeg' || origNormalized === 'image/png')))
  ) {
    return {
      bytes: item.bytes,
      mimeType: origNormalized,
      width: item.meta.width || 1280,
      height: item.meta.height || 720,
    };
  }

  const outMime: 'image/jpeg' | 'image/png' | 'image/webp' =
    targetMime === 'original' ? origNormalized : targetMime;

  const blob = new Blob([item.bytes as BlobPart], { type: origMime });
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
    const width = Math.max(1, bitmap.width);
    const height = Math.max(1, bitmap.height);

    const canvas: HTMLCanvasElement | OffscreenCanvas =
      typeof document !== 'undefined'
        ? Object.assign(document.createElement('canvas'), { width, height })
        : new OffscreenCanvas(width, height);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context for screenshot export.');
    }

    if (outMime === 'image/jpeg') {
      // Fill solid background so transparent PNG/SVG screenshots don't turn black in JPEG
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    if (hasOverlay) {
      drawClickOverlay(ctx, item, width, height);
    }

    const encoded = await canvasToBytes(canvas, outMime, 0.85);
    return {
      bytes: encoded,
      mimeType: outMime,
      width,
      height,
    };
  } finally {
    bitmap?.close();
  }
}
