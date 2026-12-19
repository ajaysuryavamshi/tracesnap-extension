import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import {
  ARCHIVE_PATHS,
  TRACE_SCHEMA_VERSION,
  type ActionEvent,
  type ConsoleEvent,
  type NetworkEvent,
  type SessionManifest,
} from '@tracesnap/trace-schema';
import { parseTraceZipBytes } from '../lib/loadTraceZip';
import { buildTimelineSteps, findScreenshotForStep } from '../lib/timeline';

function makeValidZip(opts?: { wrappedFolder?: string }): Uint8Array {
  const prefix = opts?.wrappedFolder ? `${opts.wrappedFolder}/` : '';
  const fakeShotBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);

  const manifest: SessionManifest = {
    schemaVersion: TRACE_SCHEMA_VERSION,
    sessionId: 'sess-roundtrip-1',
    title: 'Login test',
    status: 'stopped',
    captureMode: 'deep',
    redactionEnabled: true,
    startedAt: 1700000000000,
    endedAt: 1700000003000,
    durationMs: 3000,
    initialUrl: 'https://example.com/login',
    counts: {
      actions: 1,
      network: 1,
      console: 1,
      errors: 1,
      screenshots: 1,
    },
    screenshots: [
      {
        id: 'shot-0001',
        path: 'screenshots/shot-0001.webp',
        timestamp: 1700000000500,
        relativeMs: 500,
        mimeType: 'image/webp',
        byteSize: fakeShotBytes.byteLength,
        trigger: 'click',
        eventId: 'act-1',
      },
    ],
  };

  const actions: ActionEvent[] = [
    {
      id: 'act-1',
      sessionId: 'sess-roundtrip-1',
      kind: 'action',
      type: 'click',
      timestamp: 1700000000450,
      relativeMs: 450,
      url: 'https://example.com/login',
    },
  ];

  const network: NetworkEvent[] = [
    {
      id: 'net-1',
      sessionId: 'sess-roundtrip-1',
      kind: 'network',
      requestId: 'r-1',
      timestamp: 1700000000600,
      relativeMs: 600,
      method: 'POST',
      url: 'https://example.com/api/login',
      statusCode: 500,
      requestHeaders: { Authorization: '[REDACTED]' },
      responseHeaders: { 'Content-Type': 'application/json' },
      correlationHeaders: {
        E2ERequestID: 'e2e-abc',
        traceparent: '00-0123-4567-01',
      },
      timing: {
        startTime: 1700000000600,
        endTime: 1700000000900,
        durationMs: 300,
      },
      redacted: true,
    },
  ];

  const consoleEvents: ConsoleEvent[] = [
    {
      id: 'con-1',
      sessionId: 'sess-roundtrip-1',
      kind: 'console',
      level: 'error',
      timestamp: 1700000001000,
      relativeMs: 1000,
      url: 'https://example.com/login',
      text: 'Login failed with 500',
    },
  ];

  return zipSync({
    [`${prefix}${ARCHIVE_PATHS.manifest}`]: strToU8(JSON.stringify(manifest)),
    [`${prefix}${ARCHIVE_PATHS.actions}`]: strToU8(JSON.stringify(actions)),
    [`${prefix}${ARCHIVE_PATHS.network}`]: strToU8(JSON.stringify(network)),
    [`${prefix}${ARCHIVE_PATHS.console}`]: strToU8(JSON.stringify(consoleEvents)),
    [`${prefix}screenshots/shot-0001.webp`]: fakeShotBytes,
  });
}

describe('parseTraceZipBytes', () => {
  it('parses and Zod-validates a complete TraceSnap ZIP bundle', async () => {
    const zipBytes = makeValidZip();
    const parsed = await parseTraceZipBytes(zipBytes, 'trace-test.zip');

    expect(parsed.fileName).toBe('trace-test.zip');
    expect(parsed.manifest.sessionId).toBe('sess-roundtrip-1');
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.network).toHaveLength(1);
    expect(parsed.network[0]?.correlationHeaders.E2ERequestID).toBe('e2e-abc');
    expect(parsed.console).toHaveLength(1);
    expect(parsed.screenshotEntries).toHaveLength(1);
    expect(parsed.screenshotEntries[0]?.bytes.byteLength).toBe(8);
  });

  it('handles ZIP bundles wrapped in a top-level folder', async () => {
    const zipBytes = makeValidZip({ wrappedFolder: 'trace-export' });
    const parsed = await parseTraceZipBytes(zipBytes, 'wrapped.zip');
    expect(parsed.manifest.sessionId).toBe('sess-roundtrip-1');
    expect(parsed.screenshotEntries).toHaveLength(1);
  });

  it('rejects archives missing manifest.json', async () => {
    const zipBytes = zipSync({ 'actions.json': strToU8('[]') });
    await expect(parseTraceZipBytes(zipBytes)).rejects.toThrow(
      /missing required file "manifest\.json"/i,
    );
  });

  it('rejects archives with invalid JSON or failing schema', async () => {
    const badJson = zipSync({ 'manifest.json': strToU8('{not-json') });
    await expect(parseTraceZipBytes(badJson)).rejects.toThrow(/not valid JSON/i);

    const badSchema = zipSync({
      'manifest.json': strToU8(JSON.stringify({ sessionId: 123 })),
    });
    await expect(parseTraceZipBytes(badSchema)).rejects.toThrow(
      /Schema validation failed/i,
    );
  });
});

describe('timeline & screenshot matching', () => {
  it('merges actions and console errors chronologically and matches exact screenshots', async () => {
    const parsed = await parseTraceZipBytes(makeValidZip());
    const steps = buildTimelineSteps(parsed.actions, parsed.console);

    expect(steps).toHaveLength(2);
    expect(steps[0]?.kind).toBe('action');
    expect(steps[1]?.kind).toBe('error');

    const loadedShots = parsed.screenshotEntries.map((s) => ({
      meta: s.meta,
      url: `blob:${s.meta.id}`,
    }));

    const exact = findScreenshotForStep(steps[0]!, loadedShots);
    expect(exact?.exact).toBe(true);
    expect(exact?.screenshot.meta.id).toBe('shot-0001');

    const nearest = findScreenshotForStep(steps[1]!, loadedShots);
    expect(nearest?.exact).toBe(false);
    expect(nearest?.screenshot.meta.id).toBe('shot-0001');
  });

  it('resolves beforeScreenshotId alongside after screenshot for click steps', () => {
    const shots = [
      {
        meta: {
          id: 'shot-before',
          path: 'screenshots/shot-before.webp',
          timestamp: 1000,
          relativeMs: 100,
          mimeType: 'image/webp',
          byteSize: 100,
          trigger: 'click_before' as const,
          eventId: 'act-click',
        },
        url: 'blob:before',
      },
      {
        meta: {
          id: 'shot-after',
          path: 'screenshots/shot-after.webp',
          timestamp: 1250,
          relativeMs: 350,
          mimeType: 'image/webp',
          byteSize: 120,
          trigger: 'click' as const,
          eventId: 'act-click',
        },
        url: 'blob:after',
      },
    ];
    const steps = buildTimelineSteps(
      [
        {
          id: 'act-click',
          sessionId: 'sess',
          kind: 'action',
          type: 'click',
          timestamp: 1000,
          relativeMs: 100,
          url: 'https://example.com',
          beforeScreenshotId: 'shot-before',
          screenshotId: 'shot-after',
          boundingBox: {
            x: 100,
            y: 200,
            width: 140,
            height: 44,
            viewportWidth: 1280,
            viewportHeight: 720,
          },
        },
      ],
      [],
    );

    const match = findScreenshotForStep(steps[0]!, shots);
    expect(match?.exact).toBe(true);
    expect(match?.screenshot.meta.id).toBe('shot-after');
    expect(match?.beforeScreenshot?.meta.id).toBe('shot-before');
  });
});
