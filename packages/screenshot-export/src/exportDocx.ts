import {
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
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

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_IMG_WIDTH_PX = 610;
const MAX_IMG_HEIGHT_PX = 420;

export async function buildScreenshotsDocx(
  input: ScreenshotExportInput,
  options: ScreenshotExportOptions = {},
): Promise<ExportArtifact> {
  if (input.items.length === 0) {
    throw new Error('No screenshots available to export.');
  }

  const includeOverlay = options.includeBoundingBox ?? true;
  const rasterizer = options.rasterizer ?? defaultBrowserRasterizer;
  const total = input.items.length;

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: input.manifest.title || 'TraceSnap Screenshots Report',
          bold: true,
          size: 32,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `Session: ${input.manifest.sessionId}  ·  ${total} screenshot${total === 1 ? '' : 's'}  ·  ${new Date(input.manifest.startedAt).toLocaleString()}`,
          size: 18,
          color: '64748B',
        }),
      ],
    }),
  ];

  const thinBorder = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: 'CBD5E1',
  };

  for (let i = 0; i < total; i++) {
    const item = input.items[i]!;
    options.onProgress?.({
      current: i + 1,
      total,
      phase: `Embedding screenshot ${i + 1} of ${total} into Word document...`,
    });

    const raster = await rasterizer(item, 'image/jpeg', includeOverlay);
    const aspect =
      raster.height > 0 && raster.width > 0
        ? raster.width / raster.height
        : 16 / 9;

    let width = MAX_IMG_WIDTH_PX;
    let height = Math.round(width / aspect);
    if (height > MAX_IMG_HEIGHT_PX) {
      height = MAX_IMG_HEIGHT_PX;
      width = Math.round(height * aspect);
    }

    const stepTag = `#${String(item.stepIndex).padStart(3, '0')}`;
    const captionParagraphs: Paragraph[] = [
      new Paragraph({
        spacing: { after: 20 },
        children: [
          new TextRun({
            text: `${stepTag}  ${item.actionType.toUpperCase()}`,
            bold: true,
            size: 19,
            color: '3730A3',
          }),
          new TextRun({
            text: `  —  ${item.label}`,
            bold: true,
            size: 19,
            color: '0F172A',
          }),
          new TextRun({
            text: `   (${formatRelativeMs(item.relativeMs)} · ${formatTimestamp(item.timestamp)})`,
            size: 17,
            color: '64748B',
          }),
        ],
      }),
    ];

    if (item.detail || item.url) {
      captionParagraphs.push(
        new Paragraph({
          spacing: { after: 0 },
          children: [
            new TextRun({
              text: item.detail || item.url || '',
              font: 'Courier New',
              size: 15,
              color: '475569',
            }),
          ],
        }),
      );
    }

    const card = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: thinBorder,
        bottom: thinBorder,
        left: thinBorder,
        right: thinBorder,
        insideHorizontal: thinBorder,
        insideVertical: thinBorder,
      },
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              shading: {
                type: ShadingType.CLEAR,
                fill: 'F1F5F9',
              },
              margins: { top: 80, bottom: 80, left: 140, right: 140 },
              children: captionParagraphs,
            }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              margins: { top: 100, bottom: 100, left: 100, right: 100 },
              children: [
                new Paragraph({
                  spacing: { after: 0 },
                  children: [
                    new ImageRun({
                      type: raster.mimeType === 'image/png' ? 'png' : 'jpg',
                      data: raster.bytes,
                      transformation: { width, height },
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });

    children.push(card);
    children.push(new Paragraph({ text: '', spacing: { after: 180 } }));
  }

  options.onProgress?.({ current: total, total, phase: 'Packing .docx file...' });

  const doc = new Document({
    creator: 'TraceSnap',
    title: input.manifest.title || 'TraceSnap Screenshots Report',
    description: `Screenshots-only evidence report for session ${input.manifest.sessionId}`,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const safeId = sanitizeSessionIdForFile(input.manifest.sessionId);
  const fileName = `trace-${safeId}-screenshots.docx`;

  return {
    blob,
    bytes,
    fileName,
    mimeType: DOCX_MIME,
    screenshotCount: total,
  };
}
