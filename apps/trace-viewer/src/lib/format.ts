import type { ConsoleLevel } from '@tracesnap/trace-schema';

export function formatRelativeMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  if (safe < 1000) return `${safe}ms`;
  const totalSec = safe / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(totalSec < 10 ? 2 : 1)}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(0).padStart(2, '0');
  return `${mins}m ${secs}s`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function shortenUrl(rawUrl: string): { path: string; host: string } {
  try {
    const parsed = new URL(rawUrl);
    const path = `${parsed.pathname}${parsed.search}`;
    return {
      host: parsed.host,
      path: path || '/',
    };
  } catch {
    return { host: '', path: rawUrl };
  }
}

export function isErrorConsoleLevel(level: ConsoleLevel): boolean {
  return (
    level === 'error' ||
    level === 'pageerror' ||
    level === 'unhandledrejection'
  );
}

export function prettyPrintBody(content: string, mimeType?: string): string {
  const looksJson =
    Boolean(mimeType && mimeType.toLowerCase().includes('json')) ||
    content.trimStart().startsWith('{') ||
    content.trimStart().startsWith('[');
  if (looksJson) {
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }
  return content;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}
