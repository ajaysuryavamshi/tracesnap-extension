import { buildScreenshotsDocx } from './exportDocx.js';
import { buildScreenshotsPdf } from './exportPdf.js';
import { buildScreenshotsZip } from './exportZip.js';
import type {
  ExportArtifact,
  ScreenshotExportFormat,
  ScreenshotExportInput,
  ScreenshotExportOptions,
} from './types.js';

export async function buildScreenshotsExport(
  format: ScreenshotExportFormat,
  input: ScreenshotExportInput,
  options: ScreenshotExportOptions = {},
): Promise<ExportArtifact> {
  switch (format) {
    case 'zip':
      return buildScreenshotsZip(input, options);
    case 'pdf':
      return buildScreenshotsPdf(input, options);
    case 'docx':
      return buildScreenshotsDocx(input, options);
  }
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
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
}

export async function exportAndDownloadScreenshots(
  format: ScreenshotExportFormat,
  input: ScreenshotExportInput,
  options: ScreenshotExportOptions = {},
): Promise<ExportArtifact> {
  const artifact = await buildScreenshotsExport(format, input, options);
  triggerBlobDownload(artifact.blob, artifact.fileName);
  return artifact;
}
