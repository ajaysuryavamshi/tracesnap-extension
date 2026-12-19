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

  function truncate(value: string, max = MAX_CONSOLE_TEXT_LENGTH): string {
    return value.length > max ? `${value.slice(0, max)}…[truncated]` : value;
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
        stack: value.stack ? truncate(value.stack, 2000) : undefined,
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
      // Never disrupt host page execution
    }
  }

  const levels: Array<Extract<ConsoleLevel, 'log' | 'info' | 'warn' | 'error' | 'debug'>> = [
    'log',
    'info',
    'warn',
    'error',
    'debug',
  ];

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

          emit({
            level,
            timestamp: Date.now(),
            url: location.href,
            text,
            args: serializedArgs,
            stack: errArg?.stack ? truncate(errArg.stack, 3000) : undefined,
          });
        } catch {
          // Ignore serialization errors
        } finally {
          inHook = false;
        }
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
        emit({
          level: 'pageerror',
          timestamp: Date.now(),
          url: location.href,
          text: truncate(message),
          stack:
            event.error instanceof Error && event.error.stack
              ? truncate(event.error.stack, 3000)
              : undefined,
          source: {
            url: event.filename || undefined,
            line: event.lineno || undefined,
            column: event.colno || undefined,
          },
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
      emit({
        level: 'unhandledrejection',
        timestamp: Date.now(),
        url: location.href,
        text: truncate(text),
        stack:
          reason instanceof Error && reason.stack
            ? truncate(reason.stack, 3000)
            : undefined,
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
