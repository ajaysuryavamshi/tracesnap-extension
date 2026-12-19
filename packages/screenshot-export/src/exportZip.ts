import { Zip, ZipPassThrough } from 'fflate';
import {
  buildScreenshotFileName,
  defaultBrowserRasterizer,
  sanitizeSessionIdForFile,
} from './prepare.js';
import type {
  ExportArtifact,
  ScreenshotExportInput,
  ScreenshotExportOptions,
} from './types.js';

export async function buildScreenshotsZip(
  input: ScreenshotExportInput,
  options: ScreenshotExportOptions = {},
): Promise<ExportArtifact> {
  if (input.items.length === 0) {
    throw new Error('No screenshots available to export.');
  }

  const includeOverlay = Boolean(options.includeBoundingBox);
  const rasterizer = options.rasterizer ?? defaultBrowserRasterizer;
  const total = input.items.length;

  const chunks: Uint8Array[] = [];
  let resolveDone!: () => void;
  let rejectDone!: (err: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const zip = new Zip((err, data, final) => {
    if (err) {
      rejectDone(err);
      return;
    }
    if (data && data.byteLength > 0) {
      chunks.push(data);
    }
    if (final) {
      resolveDone();
    }
  });

  for (let i = 0; i < total; i++) {
    const item = input.items[i]!;
    options.onProgress?.({
      current: i + 1,
      total,
      phase: `Adding screenshot ${i + 1} of ${total}...`,
    });

    const rendered = await rasterizer(item, 'original', includeOverlay);
    const fileName = buildScreenshotFileName(item, rendered.mimeType);
    const entry = new ZipPassThrough(fileName);
    zip.add(entry);
    entry.push(rendered.bytes, true);
  }

  zip.end();
  await done;

  const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const safeId = sanitizeSessionIdForFile(input.manifest.sessionId);
  const fileName = `trace-${safeId}-screenshots.zip`;

  return {
    blob: new Blob([bytes], { type: 'application/zip' }),
    bytes,
    fileName,
    mimeType: 'application/zip',
    screenshotCount: total,
  };
}
