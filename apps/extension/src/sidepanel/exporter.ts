import {
  buildOrderedExportItems,
  exportAndDownloadScreenshots,
  type ExportProgress,
  type PdfScreenshotsPerPage,
  type ScreenshotExportFormat,
} from '@tracesnap/screenshot-export';
import {
  ARCHIVE_PATHS,
  SessionManifestSchema,
  type SessionManifest,
} from '@tracesnap/trace-schema';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import {
  getSessionActions,
  getSessionConsole,
  getSessionManifest,
  getSessionNetwork,
  getSessionScreenshots,
} from '../shared/db';

const encoder = new TextEncoder();

export interface ExportResult {
  fileName: string;
  byteSize: number;
  manifest: SessionManifest;
}

function formatExportTimestamp(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export async function buildTraceZipBlob(
  sessionId: string,
): Promise<{ blob: Blob; fileName: string; manifest: SessionManifest }> {
  const [rawManifest, actions, network, consoleEvents, screenshots] =
    await Promise.all([
      getSessionManifest(sessionId),
      getSessionActions(sessionId),
      getSessionNetwork(sessionId),
      getSessionConsole(sessionId),
      getSessionScreenshots(sessionId),
    ]);

  if (!rawManifest) {
    throw new Error('No session manifest found in IndexedDB for this trace.');
  }

  // Reconcile final counts from persisted IndexedDB records
  const reconciledManifest = SessionManifestSchema.parse({
    ...rawManifest,
    counts: {
      actions: actions.length,
      network: network.length,
      console: consoleEvents.length,
      errors: consoleEvents.filter(
        (ev) =>
          ev.level === 'error' ||
          ev.level === 'pageerror' ||
          ev.level === 'unhandledrejection',
      ).length,
      screenshots: screenshots.length,
    },
    screenshots: screenshots.map((s) => s.meta),
  });

  const chunks: Uint8Array[] = [];
  let finishResolve!: () => void;
  let finishReject!: (err: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    finishResolve = resolve;
    finishReject = reject;
  });

  const zip = new Zip((err, data, final) => {
    if (err) {
      finishReject(err);
      return;
    }
    if (data && data.byteLength > 0) {
      chunks.push(data);
    }
    if (final) {
      finishResolve();
    }
  });

  const addJsonFile = (path: string, value: unknown) => {
    const file = new ZipDeflate(path, { level: 6 });
    zip.add(file);
    file.push(encoder.encode(JSON.stringify(value, null, 2)), true);
  };

  addJsonFile(ARCHIVE_PATHS.manifest, reconciledManifest);
  addJsonFile(ARCHIVE_PATHS.actions, actions);
  addJsonFile(ARCHIVE_PATHS.network, network);
  addJsonFile(ARCHIVE_PATHS.console, consoleEvents);

  // Store already-compressed WebP/JPEG screenshots without re-deflating
  for (const shot of screenshots) {
    const buffer = shot.data ?? (shot.blob ? await shot.blob.arrayBuffer() : undefined);
    if (!buffer || buffer.byteLength === 0) continue;
    const bytes = new Uint8Array(buffer);
    const entry = new ZipPassThrough(shot.meta.path);
    zip.add(entry);
    entry.push(bytes, true);
  }

  zip.end();
  await done;

  const blob = new Blob(chunks as BlobPart[], { type: 'application/zip' });
  const fileName = `trace-${formatExportTimestamp(reconciledManifest.startedAt)}.zip`;

  return { blob, fileName, manifest: reconciledManifest };
}

export async function exportSessionZip(
  sessionId: string,
): Promise<ExportResult> {
  const { blob, fileName, manifest } = await buildTraceZipBlob(sessionId);

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  }

  return { fileName, byteSize: blob.size, manifest };
}

export async function exportScreenshotsOnly(
  sessionId: string,
  format: ScreenshotExportFormat,
  options?: {
    includeBoundingBox?: boolean;
    pdfPerPage?: PdfScreenshotsPerPage;
    onProgress?: (progress: ExportProgress) => void;
  },
): Promise<{ fileName: string; byteSize: number; screenshotCount: number }> {
  // Intentionally skips reading network telemetry — only loads actions & error captions for step labels
  const [manifest, actions, consoleEvents, screenshots] = await Promise.all([
    getSessionManifest(sessionId),
    getSessionActions(sessionId),
    getSessionConsole(sessionId),
    getSessionScreenshots(sessionId),
  ]);

  if (!manifest) {
    throw new Error('No session manifest found in IndexedDB for this trace.');
  }
  if (screenshots.length === 0) {
    throw new Error('This session has no screenshots to export.');
  }

  const assets = await Promise.all(
    screenshots.map(async (shot) => {
      const buffer =
        shot.data ?? (shot.blob ? await shot.blob.arrayBuffer() : new ArrayBuffer(0));
      return {
        meta: shot.meta,
        bytes: new Uint8Array(buffer),
      };
    }),
  );

  const items = buildOrderedExportItems(
    manifest,
    actions,
    consoleEvents,
    assets.filter((a) => a.bytes.byteLength > 0),
  );

  const artifact = await exportAndDownloadScreenshots(
    format,
    { manifest, items },
    {
      includeBoundingBox: options?.includeBoundingBox ?? true,
      pdfPerPage: options?.pdfPerPage ?? 2,
      onProgress: options?.onProgress,
    },
  );

  return {
    fileName: artifact.fileName,
    byteSize: artifact.bytes.byteLength,
    screenshotCount: artifact.screenshotCount,
  };
}
