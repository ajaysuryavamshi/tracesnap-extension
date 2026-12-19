import {
  MAX_CONSOLE_TEXT_LENGTH,
  PAGE_EVENT_MARKER,
  PAGE_ROUTE_MARKER,
} from '../shared/constants';
import type { ConsoleLevel, ConsoleSource } from '@tracesnap/trace-schema';

declare global {
  interface Window {
    __TRACESNAP_PAGE_HOOK_INSTALLED__?: boolean;
  }
}

(() => {
  if (window.__TRACESNAP_PAGE_HOOK_INSTALLED__) return;
  window.__TRACESNAP_PAGE_HOOK_INSTALLED__ = true;

  const nativeSetTimeout = window.setTimeout.bind(window);
  const EXTENSION_FRAME_PATTERN =
    /chrome-extension:\/\/|moz-extension:\/\/|page-hook\.js/i;
  const URL_FRAME_PATTERN = /(https?:\/\/[^\s)'"]+)(?::(\d+))?(?::(\d+))?/;

  function truncate(value: string, max = MAX_CONSOLE_TEXT_LENGTH): string {
    return value.length > max ? `${value.slice(0, max)}…[truncated]` : value;
  }

  function cleanStack(rawStack: string | undefined): string | undefined {
    if (!rawStack) return undefined;
    const lines = rawStack
      .split('\n')
      .filter((line) => !EXTENSION_FRAME_PATTERN.test(line));
    const joined = lines.join('\n').trim();
    return joined ? truncate(joined, 3000) : undefined;
  }

  function extractOriginInfo(
    pageHost: string,
    explicitUrl?: string,
    rawStack?: string,
  ): {
    sourceUrl?: string;
    line?: number;
    column?: number;
    sourceHost?: string;
    isThirdPartyOrigin?: boolean;
  } {
    let sourceUrl =
      explicitUrl && !EXTENSION_FRAME_PATTERN.test(explicitUrl)
        ? explicitUrl
        : undefined;
    let line: number | undefined;
    let column: number | undefined;

    if (!sourceUrl && rawStack) {
      const frames = rawStack.split('\n');
      for (const frame of frames) {
        if (EXTENSION_FRAME_PATTERN.test(frame)) continue;
        const match = URL_FRAME_PATTERN.exec(frame);
        if (match && match[1]) {
          sourceUrl = match[1];
          line = match[2] ? Number.parseInt(match[2], 10) : undefined;
          column = match[3] ? Number.parseInt(match[3], 10) : undefined;
          break;
        }
      }
    }

    if (!sourceUrl) {
      return {};
    }

    try {
      const parsedHost = new URL(sourceUrl).host;
      if (!parsedHost) return { sourceUrl, line, column };
      const isThirdPartyOrigin = pageHost
        ? parsedHost.toLowerCase() !== pageHost.toLowerCase()
        : undefined;
      return {
        sourceUrl,
        line,
        column,
        sourceHost: parsedHost,
        isThirdPartyOrigin,
      };
    } catch {
      return { sourceUrl, line, column };
    }
  }

  function safeSerialize(
    value: unknown,
    depth = 0,
    seen = new WeakSet<object>(),
  ): unknown {
    if (value === null || value === undefined) return value;
    const t = typeof value;
    if (t === 'string') return truncate(value as string, 1000);
    if (t === 'number' || t === 'boolean') return value;
    if (t === 'bigint') return `${String(value)}n`;
    if (t === 'symbol') return String(value);
    if (t === 'function') {
      return `[Function: ${(value as { name?: string }).name || 'anonymous'}]`;
    }
    if (depth >= 4) return '[MaxDepth]';

    if (value instanceof Error) {
      return {
        name: value.name,
        message: truncate(value.message, 1000),
        stack: cleanStack(value.stack),
      };
    }

    if (typeof Element !== 'undefined' && value instanceof Element) {
      const id = value.id ? `#${value.id}` : '';
      const cls =
        typeof value.className === 'string' && value.className.trim()
          ? `.${value.className.trim().split(/\s+/).slice(0, 3).join('.')}`
          : '';
      return `<${value.tagName.toLowerCase()}${id}${cls}>`;
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    if (typeof value === 'object') {
      const obj = value as object;
      if (seen.has(obj)) return '[Circular]';
      seen.add(obj);

      if (Array.isArray(obj)) {
        return obj
          .slice(0, 20)
          .map((item) => safeSerialize(item, depth + 1, seen));
      }

      const out: Record<string, unknown> = {};
      const entries = Object.entries(obj as Record<string, unknown>).slice(
        0,
        25,
      );
      for (const [k, v] of entries) {
        out[k] = safeSerialize(v, depth + 1, seen);
      }
      return out;
    }

    return String(value);
  }

  function formatArgText(arg: unknown): string {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
    if (
      arg === null ||
      arg === undefined ||
      typeof arg === 'number' ||
      typeof arg === 'boolean' ||
      typeof arg === 'bigint'
    ) {
      return String(arg);
    }
    try {
      return JSON.stringify(safeSerialize(arg));
    } catch {
      return String(arg);
    }
  }

  function emit(payload: {
    level: ConsoleLevel;
    timestamp: number;
    url: string;
    text: string;
    args?: unknown[];
    stack?: string;
    source?: ConsoleSource;
    sourceHost?: string;
    isThirdPartyOrigin?: boolean;
  }): void {
    try {
      window.postMessage(
        {
          __tracesnap: PAGE_EVENT_MARKER,
          payload,
        },
        '*',
      );
    } catch {
      // Never disrupt host page execution or surface extension errors
    }
  }

  const levels: Array<
    Extract<ConsoleLevel, 'log' | 'info' | 'warn' | 'error' | 'debug'>
  > = ['log', 'info', 'warn', 'error', 'debug'];

  let inHook = false;

  for (const level of levels) {
    const original = console[level];
    if (typeof original !== 'function') continue;

    console[level] = function (...args: unknown[]) {
      if (!inHook) {
        inHook = true;
        try {
          const text = truncate(args.map(formatArgText).join(' '));
          const serializedArgs = args
            .slice(0, 10)
            .map((arg) => safeSerialize(arg));
          const errArg = args.find((arg) => arg instanceof Error) as
            | Error
            | undefined;

          // Capture caller stack synchronously to attribute first- vs third-party origin
          const rawStack =
            errArg?.stack ??
            (level === 'error' || level === 'warn'
              ? new Error().stack
              : undefined);
          const origin = extractOriginInfo(location.host, undefined, rawStack);

          emit({
            level,
            timestamp: Date.now(),
            url: location.href,
            text,
            args: serializedArgs,
            stack: errArg?.stack ? cleanStack(errArg.stack) : undefined,
            source: origin.sourceUrl
              ? {
                  url: origin.sourceUrl,
                  line: origin.line,
                  column: origin.column,
                }
              : undefined,
            sourceHost: origin.sourceHost,
            isThirdPartyOrigin: origin.isThirdPartyOrigin,
          });
        } catch {
          // Never re-throw or log extension-origin errors
        } finally {
          inHook = false;
        }
      }

      // IMPORTANT: Deferring native console.error via setTimeout(original.bind(...), 0)
      // invokes Blink's native console.error with ZERO chrome-extension:// frames on the
      // JS call stack, preventing Chrome from attributing page/third-party console errors
      // to TraceSnap in chrome://extensions -> Errors.
      if (level === 'error') {
        try {
          nativeSetTimeout(original.bind(this, ...args), 0);
        } catch {
          // Never surface an extension-attributed error
        }
        return undefined;
      }

      return original.apply(this, args);
    };
  }

  window.addEventListener(
    'error',
    (event: ErrorEvent) => {
      try {
        const message =
          event.message ||
          (event.error instanceof Error
            ? event.error.message
            : 'Uncaught page error');
        const rawStack =
          event.error instanceof Error ? event.error.stack : undefined;
        const origin = extractOriginInfo(
          location.host,
          event.filename || undefined,
          rawStack,
        );

        emit({
          level: 'pageerror',
          timestamp: Date.now(),
          url: location.href,
          text: truncate(message),
          stack: cleanStack(rawStack),
          source: {
            url: origin.sourceUrl ?? (event.filename || undefined),
            line: event.lineno || origin.line || undefined,
            column: event.colno || origin.column || undefined,
          },
          sourceHost: origin.sourceHost,
          isThirdPartyOrigin: origin.isThirdPartyOrigin,
        });
      } catch {
        // Never disrupt page error handling
      }
    },
    true,
  );

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    try {
      const reason = event.reason;
      const text =
        reason instanceof Error
          ? `${reason.name}: ${reason.message}`
          : `Unhandled promise rejection: ${formatArgText(reason)}`;
      const rawStack = reason instanceof Error ? reason.stack : undefined;
      const origin = extractOriginInfo(location.host, undefined, rawStack);

      emit({
        level: 'unhandledrejection',
        timestamp: Date.now(),
        url: location.href,
        text: truncate(text),
        stack: cleanStack(rawStack),
        source: origin.sourceUrl
          ? {
              url: origin.sourceUrl,
              line: origin.line,
              column: origin.column,
            }
          : undefined,
        sourceHost: origin.sourceHost,
        isThirdPartyOrigin: origin.isThirdPartyOrigin,
      });
    } catch {
      // Never disrupt page rejection handling
    }
  });

  // SPA route change hooks (pushState, replaceState, popstate, hashchange)
  let lastRouteUrl = location.href;
  function emitRouteChange(navigationType: string): void {
    try {
      const nextUrl = location.href;
      if (nextUrl === lastRouteUrl) return;
      const fromUrl = lastRouteUrl;
      lastRouteUrl = nextUrl;
      window.postMessage(
        {
          __tracesnap: PAGE_ROUTE_MARKER,
          payload: {
            fromUrl,
            toUrl: nextUrl,
            navigationType,
            timestamp: Date.now(),
          },
        },
        '*',
      );
    } catch {
      // Never disrupt host page routing
    }
  }

  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method];
    if (typeof original !== 'function') continue;
    history[method] = function (
      ...args: Parameters<History['pushState']>
    ) {
      const result = original.apply(this, args);
      emitRouteChange(method);
      return result;
    };
  }

  window.addEventListener('popstate', () => emitRouteChange('popstate'));
  window.addEventListener('hashchange', () => emitRouteChange('hashchange'));
})();
