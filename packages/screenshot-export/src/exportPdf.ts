import { jsPDF } from 'jspdf';
import {
  defaultBrowserRasterizer,
  formatRelativeMs,
  formatTimestamp,
  sanitizeSessionIdForFile,
} from './prepare.js';
import type {
  ExportArtifact,
  ScreenshotExportInput,
  ScreenshotExportOptions,
} from './types.js';

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function buildScreenshotsPdf(
  input: ScreenshotExportInput,
  options: ScreenshotExportOptions = {},
): Promise<ExportArtifact> {
  if (input.items.length === 0) {
    throw new Error('No screenshots available to export.');
  }

  const perPage = options.pdfPerPage === 1 ? 1 : 2;
  const includeOverlay = options.includeBoundingBox ?? true;
  const rasterizer = options.rasterizer ?? defaultBrowserRasterizer;
  const total = input.items.length;

  const doc = new jsPDF({
    orientation: perPage === 1 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const headerH = 16;
  const footerH = 8;
  const gapY = perPage === 2 ? 7 : 0;
  const contentW = pageW - marginX * 2;
  const contentH = pageH - headerH - footerH - 4;
  const slotH = (contentH - gapY * (perPage - 1)) / perPage;
  const captionH = 13;

  const totalPages = Math.ceil(total / perPage);

  const drawPageChrome = (pageNum: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 12, 'F');
    doc.setTextColor(248, 250, 252);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const titleText =
      input.manifest.title.length > 72
        ? `${input.manifest.title.slice(0, 69)}...`
        : input.manifest.title;
    doc.text(`TraceSnap · ${titleText}`, marginX, 7.6);

    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `Screenshots Only (${total}) · ${new Date(input.manifest.startedAt).toLocaleDateString()}`,
      pageW - marginX,
      7.6,
      { align: 'right' },
    );

    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.5);
    doc.text(
      `Session: ${input.manifest.sessionId}  ·  Page ${pageNum} of ${totalPages}`,
      pageW / 2,
      pageH - 4,
      { align: 'center' },
    );
  };

  for (let i = 0; i < total; i++) {
    const item = input.items[i]!;
    options.onProgress?.({
      current: i + 1,
      total,
      phase: `Embedding screenshot ${i + 1} of ${total} into PDF...`,
    });

    const pageIndex = Math.floor(i / perPage);
    const slotIndex = i % perPage;
    if (i > 0 && slotIndex === 0) {
      doc.addPage();
    }
    if (slotIndex === 0) {
      drawPageChrome(pageIndex + 1);
    }

    const slotY = headerH + slotIndex * (slotH + gapY);

    // Card outline
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, slotY, contentW, slotH, 2, 2, 'FD');

    // Caption bar
    const stepTag = `#${String(item.stepIndex).padStart(3, '0')}`;
    const timeMeta = `${formatRelativeMs(item.relativeMs)} · ${formatTimestamp(item.timestamp)}`;
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    const maxLabelLen = perPage === 1 ? 105 : 68;
    const rawCaption = `${stepTag}  ${item.actionType.toUpperCase()} — ${item.label}`;
    const caption =
      rawCaption.length > maxLabelLen
        ? `${rawCaption.slice(0, maxLabelLen - 3)}...`
        : rawCaption;
    doc.text(caption, marginX + 3, slotY + 5);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(timeMeta, marginX + contentW - 3, slotY + 5, { align: 'right' });

    if (item.url || item.detail) {
      const subText = item.detail || item.url || '';
      const maxSub = perPage === 1 ? 130 : 88;
      doc.setTextColor(71, 85, 105);
      doc.setFontSize(6.8);
      doc.text(
        subText.length > maxSub ? `${subText.slice(0, maxSub - 3)}...` : subText,
        marginX + 3,
        slotY + 9.4,
      );
    }

    // Image fit inside remaining slot area
    const imgBoxX = marginX + 2.5;
    const imgBoxY = slotY + captionH;
    const imgBoxW = contentW - 5;
    const imgBoxH = slotH - captionH - 2.5;

    const raster = await rasterizer(item, 'image/jpeg', includeOverlay);
    const aspect =
      raster.height > 0 && raster.width > 0
        ? raster.width / raster.height
        : 16 / 9;

    let drawW = imgBoxW;
    let drawH = drawW / aspect;
    if (drawH > imgBoxH) {
      drawH = imgBoxH;
      drawW = drawH * aspect;
    }
    const drawX = imgBoxX + (imgBoxW - drawW) / 2;
    const drawY = imgBoxY + (imgBoxH - drawH) / 2;

    const format = raster.mimeType === 'image/png' ? 'PNG' : 'JPEG';
    const dataUrl = `data:${raster.mimeType};base64,${uint8ToBase64(raster.bytes)}`;
    doc.addImage(dataUrl, format, drawX, drawY, drawW, drawH, undefined, 'FAST');

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.rect(drawX, drawY, drawW, drawH);
  }

  options.onProgress?.({ current: total, total, phase: 'Finalizing PDF...' });
  const arrayBuffer = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuffer);
  const safeId = sanitizeSessionIdForFile(input.manifest.sessionId);
  const fileName = `trace-${safeId}-screenshots.pdf`;

  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    bytes,
    fileName,
    mimeType: 'application/pdf',
    screenshotCount: total,
  };
}
