export const REDACTED_VALUE = '[REDACTED]' as const;

export const DEFAULT_SENSITIVE_HEADERS = [
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'apikey',
  'x-auth-token',
  'x-access-token',
  'x-refresh-token',
  'x-csrf-token',
  'x-xsrf-token',
  'x-session-token',
  'x-session-id',
  'x-secret-key',
] as const;

export const CORRELATION_HEADER_KEYS = [
  'e2erequestid',
  'x-e2e-request-id',
  'traceparent',
  'tracestate',
  'x-correlation-id',
  'correlation-id',
  'x-request-id',
  'request-id',
  'b3',
  'x-b3-traceid',
  'x-b3-spanid',
] as const;

const CORRELATION_HEADER_SET = new Set<string>(CORRELATION_HEADER_KEYS);
const SENSITIVE_HEADER_SET = new Set<string>(DEFAULT_SENSITIVE_HEADERS);

const SENSITIVE_HEADER_PATTERN =
  /(?:^|[-_])(authorization|cookie|secret|api[-_]?key|passwd|password|credential|private[-_]?key|bearer|csrf|xsrf)(?:$|[-_])/i;

const SENSITIVE_FIELD_PATTERN =
  /(?:^|[-_.\s])(password|passwd|pwd|passcode|pin|secret|client[-_]?secret|api[-_]?key|apikey|access[-_]?token|refresh[-_]?token|id[-_]?token|auth[-_]?token|bearer|authorization|session[-_]?id|csrf|xsrf|credit[-_]?card|card[-_]?number|cc[-_]?number|cvv|cvc|ssn|social[-_]?security|private[-_]?key)(?:$|[-_.\s])/i;

const SENSITIVE_EXACT_FIELDS = new Set([
  'token',
  'key',
  'auth',
  'password',
  'passwd',
  'pwd',
  'secret',
  'apikey',
  'api_key',
  'api-key',
  'access_token',
  'refresh_token',
  'id_token',
  'authorization',
  'cookie',
  'set-cookie',
  'cc',
  'cvv',
  'cvc',
  'ssn',
  'sig',
  'signature',
  'code',
]);

const SENSITIVE_QUERY_PARAMS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'auth',
  'auth_token',
  'api_key',
  'apikey',
  'key',
  'secret',
  'client_secret',
  'password',
  'passwd',
  'pwd',
  'sig',
  'signature',
  'code',
  'session',
  'sessionid',
  'session_id',
  'jwt',
  'x-amz-signature',
  'x-amz-security-token',
]);

const BEARER_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const INLINE_SECRET_KV_PATTERN =
  /\b(password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)\s*([:=])\s*["']?([^"'\s,&;}]{3,})["']?/gi;

export interface RedactionOptions {
  enabled?: boolean;
  extraSensitiveHeaders?: string[];
  extraSensitiveFields?: string[];
}

export function isCorrelationHeader(name: string): boolean {
  return CORRELATION_HEADER_SET.has(name.trim().toLowerCase());
}

export function isSensitiveHeader(
  name: string,
  extraSensitiveHeaders?: string[],
): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  if (CORRELATION_HEADER_SET.has(normalized)) {
    return false;
  }
  if (SENSITIVE_HEADER_SET.has(normalized)) {
    return true;
  }
  if (
    extraSensitiveHeaders?.some((h) => h.trim().toLowerCase() === normalized)
  ) {
    return true;
  }
  return SENSITIVE_HEADER_PATTERN.test(normalized);
}

export function isSensitiveFieldName(
  fieldName: string,
  inputType?: string,
  extraSensitiveFields?: string[],
): boolean {
  if (inputType?.toLowerCase() === 'password') {
    return true;
  }
  const normalized = fieldName.trim().toLowerCase();
  if (!normalized) return false;
  if (SENSITIVE_EXACT_FIELDS.has(normalized)) {
    return true;
  }
  if (
    extraSensitiveFields?.some((f) => f.trim().toLowerCase() === normalized)
  ) {
    return true;
  }
  return SENSITIVE_FIELD_PATTERN.test(normalized);
}

export function redactStringSecrets(
  input: string,
  options?: RedactionOptions,
): string {
  if (options?.enabled === false) {
    return input;
  }
  if (!input) return input;

  let result = input.replace(BEARER_PATTERN, `$1 ${REDACTED_VALUE}`);
  result = result.replace(JWT_PATTERN, REDACTED_VALUE);
  result = result.replace(
    INLINE_SECRET_KV_PATTERN,
    (_match, key: string, sep: string) => `${key}${sep}${REDACTED_VALUE}`,
  );
  return result;
}

export function redactHeaders(
  headers: Record<string, string>,
  options?: RedactionOptions,
): Record<string, string> {
  if (options?.enabled === false) {
    return { ...headers };
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (isSensitiveHeader(key, options?.extraSensitiveHeaders)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactStringSecrets(value, options);
    }
  }
  return out;
}

export function extractCorrelationHeaders(
  requestHeaders: Record<string, string>,
  responseHeaders: Record<string, string> = {},
): Record<string, string> {
  const result: Record<string, string> = {};
  const collect = (headers: Record<string, string>) => {
    for (const [key, value] of Object.entries(headers)) {
      if (isCorrelationHeader(key) && value !== '') {
        // Preserve canonical casing from the first seen header; prefer response if absent
        const lower = key.toLowerCase();
        const existingKey = Object.keys(result).find(
          (k) => k.toLowerCase() === lower,
        );
        if (!existingKey) {
          result[key] = value;
        }
      }
    }
  };
  collect(requestHeaders);
  collect(responseHeaders);
  return result;
}

export function redactUrl(rawUrl: string, options?: RedactionOptions): string {
  if (options?.enabled === false) {
    return rawUrl;
  }
  if (!rawUrl) return rawUrl;

  try {
    const parsed = new URL(rawUrl);
    let mutated = false;

    if (parsed.password) {
      parsed.password = REDACTED_VALUE;
      mutated = true;
    }

    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (
        SENSITIVE_QUERY_PARAMS.has(lower) ||
        SENSITIVE_FIELD_PATTERN.test(lower)
      ) {
        parsed.searchParams.set(key, REDACTED_VALUE);
        mutated = true;
      } else {
        const val = parsed.searchParams.get(key) ?? '';
        const scrubbed = redactStringSecrets(val, options);
        if (scrubbed !== val) {
          parsed.searchParams.set(key, scrubbed);
          mutated = true;
        }
      }
    }

    return mutated ? parsed.toString() : rawUrl;
  } catch {
    return redactStringSecrets(rawUrl, options);
  }
}

export function redactInputValue(
  value: string,
  meta: {
    inputType?: string;
    name?: string;
    id?: string;
    ariaLabel?: string;
    placeholder?: string;
    autocomplete?: string;
  },
  options?: RedactionOptions,
): { value: string; redacted: boolean } {
  // Always mask password inputs regardless of redaction toggle
  if (meta.inputType?.toLowerCase() === 'password') {
    return { value: REDACTED_VALUE, redacted: true };
  }

  if (options?.enabled === false) {
    return { value, redacted: false };
  }

  const autocomplete = meta.autocomplete?.toLowerCase() ?? '';
  if (
    autocomplete.includes('password') ||
    autocomplete.includes('cc-') ||
    autocomplete.includes('one-time-code')
  ) {
    return { value: REDACTED_VALUE, redacted: true };
  }

  const candidates = [meta.name, meta.id, meta.ariaLabel, meta.placeholder];
  for (const candidate of candidates) {
    if (
      candidate &&
      isSensitiveFieldName(
        candidate,
        meta.inputType,
        options?.extraSensitiveFields,
      )
    ) {
      return { value: REDACTED_VALUE, redacted: true };
    }
  }

  const scrubbed = redactStringSecrets(value, options);
  return {
    value: scrubbed,
    redacted: scrubbed !== value,
  };
}

export function redactObject(
  input: unknown,
  options?: RedactionOptions,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (options?.enabled === false) {
    return input;
  }
  if (depth > 8) {
    return '[MAX_DEPTH]';
  }
  if (typeof input === 'string') {
    return redactStringSecrets(input, options);
  }
  if (
    input === null ||
    input === undefined ||
    typeof input === 'number' ||
    typeof input === 'boolean'
  ) {
    return input;
  }
  if (typeof input !== 'object') {
    return String(input);
  }
  if (seen.has(input)) {
    return '[CIRCULAR]';
  }
  seen.add(input);

  if (Array.isArray(input)) {
    return input.map((item) => redactObject(item, options, depth + 1, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (isSensitiveFieldName(key, undefined, options?.extraSensitiveFields)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactObject(value, options, depth + 1, seen);
    }
  }
  return out;
}

export function redactPayloadText(
  rawBody: string,
  mimeType?: string,
  options?: RedactionOptions,
): { content: string; redacted: boolean } {
  if (options?.enabled === false) {
    return { content: rawBody, redacted: false };
  }
  if (!rawBody) {
    return { content: rawBody, redacted: false };
  }

  const trimmed = rawBody.trim();
  const looksLikeJson =
    (mimeType && mimeType.toLowerCase().includes('json')) ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (looksLikeJson) {
    try {
      const parsed = JSON.parse(rawBody) as unknown;
      const scrubbed = redactObject(parsed, options);
      const serialized = JSON.stringify(scrubbed);
      return {
        content: serialized,
        redacted: serialized !== JSON.stringify(parsed),
      };
    } catch {
      // Fall through to string-level redaction
    }
  }

  const looksLikeForm =
    mimeType?.toLowerCase().includes('application/x-www-form-urlencoded') ??
    false;
  if (looksLikeForm) {
    try {
      const params = new URLSearchParams(rawBody);
      let mutated = false;
      for (const key of Array.from(params.keys())) {
        if (
          isSensitiveFieldName(key, undefined, options?.extraSensitiveFields)
        ) {
          params.set(key, REDACTED_VALUE);
          mutated = true;
        }
      }
      if (mutated) {
        return { content: params.toString(), redacted: true };
      }
    } catch {
      // Fall through to string-level redaction
    }
  }

  const scrubbed = redactStringSecrets(rawBody, options);
  return { content: scrubbed, redacted: scrubbed !== rawBody };
}
