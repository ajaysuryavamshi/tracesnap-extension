import { describe, expect, it } from 'vitest';
import {
  ActionEventSchema,
  ConsoleEventSchema,
  REDACTED_VALUE,
  SessionManifestSchema,
  TRACE_SCHEMA_VERSION,
  extractCorrelationHeaders,
  redactHeaders,
  redactInputValue,
  redactObject,
  redactPayloadText,
  redactStringSecrets,
  redactUrl,
} from '../index.js';

describe('redactHeaders', () => {
  it('redacts sensitive headers case-insensitively by default', () => {
    const input = {
      Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
      Cookie: 'session=abc123; theme=dark',
      'Set-Cookie': 'sid=xyz789; HttpOnly; Secure',
      'X-API-Key': 'sk_live_supersecret',
      'x-auth-token': 'tok_12345',
      'Content-Type': 'application/json',
      traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
      E2ERequestID: 'req-e2e-999',
    };

    const output = redactHeaders(input);

    expect(output.Authorization).toBe(REDACTED_VALUE);
    expect(output.Cookie).toBe(REDACTED_VALUE);
    expect(output['Set-Cookie']).toBe(REDACTED_VALUE);
    expect(output['X-API-Key']).toBe(REDACTED_VALUE);
    expect(output['x-auth-token']).toBe(REDACTED_VALUE);
    expect(output['Content-Type']).toBe('application/json');
    expect(output.traceparent).toBe(
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    );
    expect(output.E2ERequestID).toBe('req-e2e-999');
  });

  it('leaves headers intact when redaction is disabled', () => {
    const input = { Authorization: 'Bearer my-secret-token' };
    expect(redactHeaders(input, { enabled: false })).toEqual(input);
  });

  it('supports extra sensitive headers', () => {
    const output = redactHeaders(
      { 'X-Internal-Secret-Header': 'foo', 'X-Custom-Auth': 'bar' },
      { extraSensitiveHeaders: ['x-custom-auth'] },
    );
    expect(output['X-Internal-Secret-Header']).toBe(REDACTED_VALUE);
    expect(output['X-Custom-Auth']).toBe(REDACTED_VALUE);
  });
});

describe('extractCorrelationHeaders', () => {
  it('extracts E2ERequestID, traceparent, and other correlation headers', () => {
    const correlation = extractCorrelationHeaders(
      {
        'Content-Type': 'application/json',
        E2ERequestID: 'e2e-42',
        traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
      },
      {
        'x-request-id': 'srv-123',
        'x-correlation-id': 'corr-456',
        'set-cookie': 'secret=nope',
      },
    );

    expect(correlation).toEqual({
      E2ERequestID: 'e2e-42',
      traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
      'x-request-id': 'srv-123',
      'x-correlation-id': 'corr-456',
    });
  });

  it('does not duplicate headers when present in both request and response', () => {
    const correlation = extractCorrelationHeaders(
      { 'X-Request-Id': 'req-1' },
      { 'x-request-id': 'req-2' },
    );
    expect(Object.keys(correlation)).toHaveLength(1);
    expect(correlation['X-Request-Id']).toBe('req-1');
  });
});

describe('redactUrl', () => {
  it('redacts sensitive query parameters and URL passwords', () => {
    const url =
      'https://user:secretpass@example.com/api/login?access_token=abc&api_key=xyz&page=2&signature=sig123';
    const result = redactUrl(url);
    expect(result).toContain(`user:${encodeURIComponent(REDACTED_VALUE)}@`);
    expect(result).toContain('page=2');
    expect(result).not.toContain('abc');
    expect(result).not.toContain('xyz');
    expect(result).not.toContain('sig123');
  });

  it('preserves non-sensitive URLs unchanged', () => {
    const url = 'https://example.com/products?category=books&sort=asc';
    expect(redactUrl(url)).toBe(url);
  });
});

describe('redactInputValue', () => {
  it('always masks password inputs even when redaction is disabled', () => {
    expect(
      redactInputValue(
        'hunter2',
        { inputType: 'password', name: 'pw' },
        { enabled: false },
      ),
    ).toEqual({ value: REDACTED_VALUE, redacted: true });
  });

  it('masks fields matching sensitive names or autocomplete hints', () => {
    expect(
      redactInputValue('sk-123456', { inputType: 'text', name: 'api_key' }),
    ).toEqual({ value: REDACTED_VALUE, redacted: true });

    expect(
      redactInputValue('4111111111111111', {
        inputType: 'text',
        autocomplete: 'cc-number',
      }),
    ).toEqual({ value: REDACTED_VALUE, redacted: true });

    expect(
      redactInputValue('alice@example.com', {
        inputType: 'email',
        name: 'email',
      }),
    ).toEqual({ value: 'alice@example.com', redacted: false });
  });
});

describe('redactStringSecrets', () => {
  it('redacts Bearer tokens, JWTs, and inline secret pairs', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    const raw = `Auth failed with Bearer abcdef123456 and token ${jwt} and password=mySecretValue`;
    const scrubbed = redactStringSecrets(raw);

    expect(scrubbed).not.toContain('abcdef123456');
    expect(scrubbed).not.toContain(jwt);
    expect(scrubbed).not.toContain('mySecretValue');
    expect(scrubbed).toContain(`Bearer ${REDACTED_VALUE}`);
  });
});

describe('redactObject & redactPayloadText', () => {
  it('deeply redacts nested JSON objects and handles circular refs', () => {
    const circular: Record<string, unknown> = {
      user: 'alice',
      credentials: {
        password: 'supersecretpassword',
        refresh_token: 'rt_999',
      },
      items: [{ apiKey: 'ak_123', label: 'ok' }],
    };
    circular.self = circular;

    const scrubbed = redactObject(circular) as Record<string, unknown>;
    expect(scrubbed.user).toBe('alice');
    expect(scrubbed.credentials).toEqual({
      password: REDACTED_VALUE,
      refresh_token: REDACTED_VALUE,
    });
    expect(scrubbed.items).toEqual([
      { apiKey: REDACTED_VALUE, label: 'ok' },
    ]);
    expect(scrubbed.self).toBe('[CIRCULAR]');
  });

  it('redacts JSON and form-urlencoded payload bodies', () => {
    const jsonResult = redactPayloadText(
      JSON.stringify({ email: 'a@b.com', password: 'secret', token: 't123' }),
      'application/json',
    );
    expect(jsonResult.redacted).toBe(true);
    expect(JSON.parse(jsonResult.content)).toEqual({
      email: 'a@b.com',
      password: REDACTED_VALUE,
      token: REDACTED_VALUE,
    });

    const formResult = redactPayloadText(
      'username=alice&password=secretvalue&remember=true',
      'application/x-www-form-urlencoded',
    );
    expect(formResult.redacted).toBe(true);
    expect(formResult.content).toContain('username=alice');
    expect(formResult.content).toContain('remember=true');
    expect(formResult.content).not.toContain('secretvalue');
  });
});

describe('SessionManifestSchema', () => {
  it('validates a well-formed manifest', () => {
    const manifest = SessionManifestSchema.parse({
      schemaVersion: TRACE_SCHEMA_VERSION,
      sessionId: 'sess-1',
      title: 'Checkout smoke test',
      status: 'stopped',
      captureMode: 'standard',
      redactionEnabled: true,
      startedAt: 1700000000000,
      endedAt: 1700000005000,
      durationMs: 5000,
      initialUrl: 'https://example.com',
      counts: {
        actions: 4,
        network: 6,
        console: 2,
        errors: 0,
        screenshots: 3,
      },
      screenshots: [],
    });
    expect(manifest.sessionId).toBe('sess-1');
  });
});

describe('ActionEventSchema backward compatibility', () => {
  it('accepts legacy actions without boundingBox or screenshotId', () => {
    const legacy = ActionEventSchema.parse({
      id: 'act-old',
      sessionId: 'sess-old',
      kind: 'action',
      type: 'click',
      timestamp: 1700000001000,
      relativeMs: 100,
      url: 'https://example.com',
    });
    expect(legacy.boundingBox).toBeUndefined();
    expect(legacy.screenshotId).toBeUndefined();
    expect(legacy.beforeScreenshotId).toBeUndefined();
  });

  it('validates blur actions and click boundingBox / screenshotWarning metadata', () => {
    const click = ActionEventSchema.parse({
      id: 'act-click',
      sessionId: 'sess-new',
      kind: 'action',
      type: 'click',
      timestamp: 1700000002000,
      relativeMs: 200,
      url: 'https://example.com/checkout',
      boundingBox: {
        x: 100,
        y: 220,
        width: 180,
        height: 44,
        viewportWidth: 1280,
        viewportHeight: 720,
      },
      beforeScreenshotId: 'shot-before',
      screenshotId: 'shot-after',
      screenshotWarning: undefined,
    });
    expect(click.boundingBox?.width).toBe(180);

    const blur = ActionEventSchema.parse({
      id: 'act-blur',
      sessionId: 'sess-new',
      kind: 'action',
      type: 'blur',
      timestamp: 1700000003000,
      relativeMs: 300,
      url: 'https://example.com/checkout',
      screenshotWarning: 'Tab was not active.',
    });
    expect(blur.type).toBe('blur');
    expect(blur.screenshotWarning).toBe('Tab was not active.');
  });
});

describe('ConsoleEventSchema third-party origin metadata', () => {
  it('accepts legacy console events and optional sourceHost / isThirdPartyOrigin', () => {
    const legacy = ConsoleEventSchema.parse({
      id: 'con-old',
      sessionId: 'sess-1',
      kind: 'console',
      level: 'warn',
      timestamp: 1700000001000,
      relativeMs: 100,
      url: 'https://app.example.com',
      text: 'Legacy warning',
    });
    expect(legacy.sourceHost).toBeUndefined();
    expect(legacy.isThirdPartyOrigin).toBeUndefined();

    const thirdParty = ConsoleEventSchema.parse({
      id: 'con-3p',
      sessionId: 'sess-1',
      kind: 'console',
      level: 'error',
      timestamp: 1700000002000,
      relativeMs: 200,
      url: 'https://app.example.com/contact',
      text: 'Typeform embed warning',
      source: {
        url: 'https://embed.typeform.com/next/embed.js',
        line: 42,
        column: 8,
      },
      sourceHost: 'embed.typeform.com',
      isThirdPartyOrigin: true,
    });
    expect(thirdParty.sourceHost).toBe('embed.typeform.com');
    expect(thirdParty.isThirdPartyOrigin).toBe(true);
  });
});
