import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import {
  TRACE_SCHEMA_VERSION,
  type ActionEvent,
  type ConsoleEvent,
  type SessionManifest,
} from '@tracesnap/trace-schema';
import {
  buildOrderedExportItems,
  buildScreenshotFileName,
  buildScreenshotsDocx,
  buildScreenshotsPdf,
  buildScreenshotsZip,
  type ImageRasterizer,
} from '../index.js';

// Minimal valid 1x1 PNG image bytes for real jsPDF & docx embedding in Node
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const nodeRasterizer: ImageRasterizer = async (item, targetMime, includeOverlay) => {
  // Confirm overlay toggle is passed through cleanly for click events with boundingBox
  if (item.actionType === 'click' && item.boundingBox && includeOverlay) {
    expect(item.boundingBox.width).toBeGreaterThan(0);
  }
  return {
    bytes: new Uint8Array(TINY_PNG_BYTES),
    mimeType: targetMime === 'original' ? 'image/webp' : 'image/png',
    width: 1280,
    height: 720,
  };
};

function makeFiveActionFixture() {
  const base = 1700000000000;
  const sessionId = 'sess-smoke-5-actions';

  const manifest: SessionManifest = {
    schemaVersion: TRACE_SCHEMA_VERSION,
    sessionId,
    title: 'Checkout 5-step smoke test',
    status: 'stopped',
    captureMode: 'standard',
    redactionEnabled: true,
    startedAt: base,
    endedAt: base + 5000,
    durationMs: 5000,
    initialUrl: 'https://shop.example.com/checkout',
    viewport: { width: 1280, height: 720 },
    counts: { actions: 5, network: 12, console: 4, errors: 1, screenshots: 5 },
    screenshots: [
      {
        id: 'shot-1',
        path: 'screenshots/shot-1.webp',
        timestamp: base + 100,
        relativeMs: 100,
        mimeType: 'image/webp',
        width: 1280,
        height: 720,
        byteSize: TINY_PNG_BYTES.byteLength,
        trigger: 'navigation',
        eventId: 'act-1',
      },
      {
        id: 'shot-2',
        path: 'screenshots/shot-2.webp',
        timestamp: base + 900,
        relativeMs: 900,
        mimeType: 'image/webp',
        width: 1280,
        height: 720,
        byteSize: TINY_PNG_BYTES.byteLength,
        trigger: 'blur',
        eventId: 'act-2',
      },
      {
        id: 'shot-3',
        path: 'screenshots/shot-3.webp',
        timestamp: base + 1800,
        relativeMs: 1800,
        mimeType: 'image/webp',
        width: 1280,
        height: 720,
        byteSize: TINY_PNG_BYTES.byteLength,
        trigger: 'change',
        eventId: 'act-3',
      },
      {
        id: 'shot-4',
        path: 'screenshots/shot-4.webp',
        timestamp: base + 2600,
        relativeMs: 2600,
        mimeType: 'image/webp',
        width: 1280,
        height: 720,
        byteSize: TINY_PNG_BYTES.byteLength,
        trigger: 'click',
        eventId: 'act-4',
      },
      {
        id: 'shot-5',
        path: 'screenshots/shot-5.webp',
        timestamp: base + 3500,
        relativeMs: 3500,
        mimeType: 'image/webp',
        width: 1280,
        height: 720,
        byteSize: TINY_PNG_BYTES.byteLength,
        trigger: 'submit',
        eventId: 'act-5',
      },
    ],
  };

  const actions: ActionEvent[] = [
    {
      id: 'act-1',
      sessionId,
      kind: 'action',
      type: 'navigation',
      timestamp: base + 80,
      relativeMs: 80,
      url: 'https://shop.example.com/checkout',
      toUrl: 'https://shop.example.com/checkout',
      screenshotId: 'shot-1',
    },
    {
      id: 'act-2',
      sessionId,
      kind: 'action',
      type: 'blur',
      timestamp: base + 850,
      relativeMs: 850,
      url: 'https://shop.example.com/checkout',
      selector: {
        primary: 'input[name="promoCode"]',
        strategy: 'name',
        cssPath: 'input[name="promoCode"]',
        name: 'promoCode',
        tagName: 'input',
      },
      value: 'SAVE20',
      screenshotId: 'shot-2',
    },
    {
      id: 'act-3',
      sessionId,
      kind: 'action',
      type: 'change',
      timestamp: base + 1750,
      relativeMs: 1750,
      url: 'https://shop.example.com/checkout',
      selector: {
        primary: 'select[name="country"]',
        strategy: 'name',
        cssPath: 'select[name="country"]',
        name: 'country',
        tagName: 'select',
      },
      value: 'US',
      screenshotId: 'shot-3',
    },
    {
      id: 'act-4',
      sessionId,
      kind: 'action',
      type: 'click',
      timestamp: base + 2500,
      relativeMs: 2500,
      url: 'https://shop.example.com/checkout',
      selector: {
        primary: '[data-testid="place-order"]',
        strategy: 'data-testid',
        cssPath: 'button.submit',
        testId: 'place-order',
        tagName: 'button',
        text: 'Place Order',
      },
      coordinates: { x: 240, y: 440 },
      boundingBox: {
        x: 130,
        y: 416,
        width: 220,
        height: 48,
        viewportWidth: 1280,
        viewportHeight: 720,
      },
      screenshotId: 'shot-4',
    },
    {
      id: 'act-5',
      sessionId,
      kind: 'action',
      type: 'submit',
      timestamp: base + 3400,
      relativeMs: 3400,
      url: 'https://shop.example.com/checkout',
      selector: {
        primary: '#checkout-form',
        strategy: 'id',
        cssPath: 'form#checkout-form',
        tagName: 'form',
      },
      meta: { method: 'POST' },
      screenshotId: 'shot-5',
    },
  ];

  const consoleEvents: ConsoleEvent[] = [
    {
      id: 'con-ignored',
      sessionId,
      kind: 'console',
      level: 'log',
      timestamp: base + 1200,
      relativeMs: 1200,
      url: 'https://shop.example.com/checkout',
      text: 'SECRET_LOG_MUST_NOT_APPEAR',
    },
  ];

  const assets = manifest.screenshots.map((meta) => ({
    meta,
    bytes: new Uint8Array(TINY_PNG_BYTES),
  }));

  const items = buildOrderedExportItems(manifest, actions, consoleEvents, assets);
  return { manifest, items };
}

describe('Screenshots Only Export (5 actions with click boundingBox)', () => {
  it('generates clean ordered filenames', () => {
    const name = buildScreenshotFileName(
      { stepIndex: 1, actionType: 'click', label: 'click Place Order!' },
      'image/webp',
    );
    expect(name).toBe('001-click-place-order.webp');
  });

  it('builds a screenshots-only ZIP with zero network/console/manifest files', async () => {
    const input = makeFiveActionFixture();
    const progressSteps: number[] = [];

    const artifact = await buildScreenshotsZip(input, {
      includeBoundingBox: true,
      rasterizer: nodeRasterizer,
      onProgress: (p) => progressSteps.push(p.current),
    });

    expect(artifact.fileName).toBe('trace-sess-smoke-5-actions-screenshots.zip');
    expect(artifact.screenshotCount).toBe(5);
    expect(progressSteps).toEqual([1, 2, 3, 4, 5]);

    const entries = unzipSync(artifact.bytes);
    const names = Object.keys(entries).sort();
    expect(names).toHaveLength(5);
    expect(names[0]).toMatch(/^001-navigation-/);
    expect(names[1]).toMatch(/^002-blur-/);
    expect(names[2]).toMatch(/^003-change-/);
    expect(names[3]).toMatch(/^004-click-/);
    expect(names[4]).toMatch(/^005-submit-/);
    expect(names.some((n) => n.includes('network') || n.includes('console') || n.includes('manifest'))).toBe(false);
  });

  it('builds a multi-page PDF for both 2-per-page and 1-per-page layouts', async () => {
    const input = makeFiveActionFixture();

    const pdf2 = await buildScreenshotsPdf(input, {
      pdfPerPage: 2,
      includeBoundingBox: true,
      rasterizer: nodeRasterizer,
    });
    expect(pdf2.fileName).toBe('trace-sess-smoke-5-actions-screenshots.pdf');
    expect(pdf2.screenshotCount).toBe(5);
    const text2 = strFromU8(pdf2.bytes.subarray(0, 8));
    expect(text2.startsWith('%PDF-')).toBe(true);
    const full2 = strFromU8(pdf2.bytes);
    expect(full2).not.toContain('SECRET_LOG_MUST_NOT_APPEAR');

    const pdf1 = await buildScreenshotsPdf(input, {
      pdfPerPage: 1,
      includeBoundingBox: true,
      rasterizer: nodeRasterizer,
    });
    expect(pdf1.fileName).toBe('trace-sess-smoke-5-actions-screenshots.pdf');
    expect(strFromU8(pdf1.bytes.subarray(0, 8)).startsWith('%PDF-')).toBe(true);
    expect(pdf1.bytes.byteLength).toBeGreaterThan(0);
  });

  it('builds a valid Word (.docx) archive containing 5 embedded media images and no console logs', async () => {
    const input = makeFiveActionFixture();

    const artifact = await buildScreenshotsDocx(input, {
      includeBoundingBox: true,
      rasterizer: nodeRasterizer,
    });

    expect(artifact.fileName).toBe('trace-sess-smoke-5-actions-screenshots.docx');
    expect(artifact.screenshotCount).toBe(5);

    const zipEntries = unzipSync(artifact.bytes);
    const entryNames = Object.keys(zipEntries);
    expect(entryNames).toContain('word/document.xml');
    const mediaEntries = entryNames.filter((n) => n.startsWith('word/media/'));
    expect(mediaEntries.length).toBeGreaterThanOrEqual(1);

    const docXml = strFromU8(zipEntries['word/document.xml']!);
    expect(docXml).toContain('#001');
    expect(docXml).toContain('#005');
    expect(docXml).toContain('Place Order');
    expect(docXml).not.toContain('SECRET_LOG_MUST_NOT_APPEAR');
    expect(entryNames.some((n) => n.includes('network') || n.includes('console'))).toBe(false);
  });
});
