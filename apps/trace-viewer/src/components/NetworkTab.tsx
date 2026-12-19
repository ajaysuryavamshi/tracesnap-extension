import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { REDACTED_VALUE, type NetworkEvent } from '@tracesnap/trace-schema';
import {
  copyToClipboard,
  formatBytes,
  formatRelativeMs,
  prettyPrintBody,
  shortenUrl,
} from '../lib/format';

type NetFilter = 'all' | '2xx' | '4xx+' | 'error' | 'correlated';

interface NetworkTabProps {
  events: NetworkEvent[];
  onJumpToTimestamp: (timestamp: number) => void;
}

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={async () => {
        const ok = await copyToClipboard(value);
        if (ok) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        }
      }}
      title={label}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition shrink-0"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-400" />
          <span className="text-emerald-300">Copied</span>
        </>
      ) : (
        <Copy className="h-3 w-3" />
      )}
    </button>
  );
}

function HeadersTable({
  title,
  headers,
  highlight = false,
}: {
  title: string;
  headers: Record<string, string>;
  highlight?: boolean;
}) {
  const entries = Object.entries(headers);
  if (entries.length === 0) return null;

  return (
    <div
      className={`rounded-lg border overflow-hidden ${
        highlight
          ? 'border-indigo-500/40 bg-indigo-950/20'
          : 'border-slate-800 bg-slate-950/50'
      }`}
    >
      <div
        className={`px-2.5 py-1.5 border-b text-[10.5px] font-bold uppercase tracking-wide flex items-center gap-1.5 ${
          highlight
            ? 'border-indigo-500/30 text-indigo-300 bg-indigo-950/40'
            : 'border-slate-800 text-slate-400 bg-slate-900/60'
        }`}
      >
        {highlight && <Link2 className="h-3 w-3" />}
        {title}
        <span className="text-slate-500 font-normal ml-auto">
          {entries.length}
        </span>
      </div>
      <div className="divide-y divide-slate-800/60">
        {entries.map(([key, val]) => {
          const isRedacted = val === REDACTED_VALUE;
          return (
            <div
              key={key}
              className="px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]"
            >
              <div className="min-w-0 flex-1 break-all">
                <span className="font-mono font-semibold text-slate-300">
                  {key}:
                </span>{' '}
                {isRedacted ? (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-950/70 border border-emerald-500/30 px-1.5 py-px font-mono text-[10px] text-emerald-300">
                    <ShieldCheck className="h-2.5 w-2.5" />
                    {REDACTED_VALUE}
                  </span>
                ) : (
                  <span className="font-mono text-slate-400">{val}</span>
                )}
              </div>
              {!isRedacted && <CopyButton value={val} label={`Copy ${key}`} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function statusClass(ev: NetworkEvent): string {
  if (ev.error) return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  const s = ev.statusCode ?? 0;
  if (s >= 500) return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  if (s >= 400) return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  if (s >= 300) return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  if (s >= 200) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  return 'bg-slate-700/60 text-slate-300 border-slate-600/50';
}

export function NetworkTab({ events, onJumpToTimestamp }: NetworkTabProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<NetFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    events[0]?.id ?? null,
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((ev) => {
      const hasCorrelation = Object.keys(ev.correlationHeaders).length > 0;
      if (filter === '2xx' && !((ev.statusCode ?? 0) >= 200 && (ev.statusCode ?? 0) < 300)) {
        return false;
      }
      if (filter === '4xx+' && !((ev.statusCode ?? 0) >= 400 || Boolean(ev.error))) {
        return false;
      }
      if (filter === 'error' && !ev.error && (ev.statusCode ?? 0) < 500) {
        return false;
      }
      if (filter === 'correlated' && !hasCorrelation) {
        return false;
      }
      if (!q) return true;
      const corrMatch = Object.entries(ev.correlationHeaders).some(
        ([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q),
      );
      return (
        ev.url.toLowerCase().includes(q) ||
        ev.method.toLowerCase().includes(q) ||
        String(ev.statusCode ?? '').includes(q) ||
        (ev.error?.toLowerCase().includes(q) ?? false) ||
        corrMatch
      );
    });
  }, [events, filter, query]);

  const selected = useMemo(
    () =>
      filtered.find((e) => e.id === selectedId) ??
      events.find((e) => e.id === selectedId) ??
      filtered[0] ??
      null,
    [filtered, events, selectedId],
  );

  const failCount = useMemo(
    () => events.filter((e) => (e.statusCode ?? 0) >= 400 || Boolean(e.error)).length,
    [events],
  );
  const correlatedCount = useMemo(
    () => events.filter((e) => Object.keys(e.correlationHeaders).length > 0).length,
    [events],
  );

  const chips: Array<{ id: NetFilter; label: string; count?: number }> = [
    { id: 'all', label: 'All', count: events.length },
    { id: '2xx', label: '2xx' },
    { id: '4xx+', label: '4xx/Err', count: failCount },
    { id: 'correlated', label: 'Correlated', count: correlatedCount },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Filter bar */}
      <div className="p-2.5 border-b border-slate-800 flex flex-col gap-2 shrink-0">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter URL, method, status, E2ERequestID..."
            className="w-full rounded-md border border-slate-700/80 bg-slate-950 pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
        <div className="flex items-center gap-1 flex-wrap">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilter(c.id)}
              className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium border transition ${
                filter === c.id
                  ? c.id === '4xx+'
                    ? 'border-rose-500/40 bg-rose-950/70 text-rose-200'
                    : c.id === 'correlated'
                      ? 'border-indigo-500/40 bg-indigo-950/70 text-indigo-200'
                      : 'border-slate-600 bg-slate-800 text-slate-100'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {c.label}
              {c.count !== undefined ? ` (${c.count})` : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Request list */}
      <div className="max-h-[42%] min-h-[120px] overflow-y-auto divide-y divide-slate-800/60 border-b border-slate-800">
        {filtered.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-500">
            No matching network requests.
          </div>
        ) : (
          filtered.map((ev) => {
            const { path, host } = shortenUrl(ev.url);
            const isSelected = selected?.id === ev.id;
            const hasCorr = Object.keys(ev.correlationHeaders).length > 0;
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => {
                  setSelectedId(ev.id);
                  onJumpToTimestamp(ev.timestamp);
                }}
                className={`w-full text-left px-2.5 py-2 transition flex flex-col gap-1 border-l-2 ${
                  isSelected
                    ? 'bg-indigo-950/50 border-l-indigo-400'
                    : 'border-l-transparent hover:bg-slate-800/45'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`shrink-0 rounded border px-1.5 py-px font-mono text-[9.5px] font-bold ${statusClass(ev)}`}
                    >
                      {ev.error ? 'ERR' : (ev.statusCode ?? '—')}
                    </span>
                    <span className="font-mono text-[10.5px] font-semibold text-slate-300 shrink-0">
                      {ev.method}
                    </span>
                    {hasCorr && (
                      <span
                        title="Has distributed tracing / correlation headers"
                        className="inline-flex items-center text-indigo-400 shrink-0"
                      >
                        <Link2 className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                    {ev.timing.durationMs !== undefined
                      ? `${Math.round(ev.timing.durationMs)}ms`
                      : '—'}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-200 truncate">
                  {path}
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span className="truncate">{host}</span>
                  <span className="font-mono tabular-nums shrink-0 ml-2">
                    {formatRelativeMs(ev.relativeMs)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Selected request details */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
        {selected ? (
          <>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 flex flex-col gap-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-px font-mono text-[10px] font-bold ${statusClass(selected)}`}
                  >
                    {selected.error ? 'ERR' : (selected.statusCode ?? '—')}
                  </span>
                  <span className="font-mono font-bold text-slate-200">
                    {selected.method}
                  </span>
                  {selected.resourceType && (
                    <span className="text-[10px] text-slate-500">
                      {selected.resourceType}
                    </span>
                  )}
                </div>
                <CopyButton value={selected.url} label="Copy full URL" />
              </div>
              <div className="font-mono text-[11px] text-slate-300 break-all">
                {selected.url}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-slate-500 pt-1 border-t border-slate-800/70">
                <span>Start: {formatRelativeMs(selected.relativeMs)}</span>
                <span>
                  Duration:{' '}
                  {selected.timing.durationMs !== undefined
                    ? `${Math.round(selected.timing.durationMs)}ms`
                    : '—'}
                </span>
                {selected.fromCache && (
                  <span className="text-sky-400">From cache</span>
                )}
              </div>
              {selected.error && (
                <div className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded px-2 py-1 mt-1">
                  Error: {selected.error}
                </div>
              )}
            </div>

            <HeadersTable
              title="Correlation Headers"
              headers={selected.correlationHeaders}
              highlight
            />

            {selected.requestBody && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 overflow-hidden">
                <div className="px-2.5 py-1.5 border-b border-slate-800 bg-slate-900/60 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wide text-slate-400">
                  <span>Request Body</span>
                  <div className="flex items-center gap-2 font-normal normal-case">
                    {selected.requestBody.redacted && (
                      <span className="text-emerald-400">Redacted</span>
                    )}
                    {selected.requestBody.byteSize !== undefined && (
                      <span className="text-slate-500">
                        {formatBytes(selected.requestBody.byteSize)}
                      </span>
                    )}
                    <CopyButton
                      value={prettyPrintBody(
                        selected.requestBody.content,
                        selected.requestBody.mimeType,
                      )}
                    />
                  </div>
                </div>
                <pre className="p-2.5 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-52 whitespace-pre-wrap break-words">
                  {prettyPrintBody(
                    selected.requestBody.content,
                    selected.requestBody.mimeType,
                  )}
                </pre>
              </div>
            )}

            {selected.responseBody && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 overflow-hidden">
                <div className="px-2.5 py-1.5 border-b border-slate-800 bg-slate-900/60 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wide text-slate-400">
                  <span>Response Body</span>
                  <div className="flex items-center gap-2 font-normal normal-case">
                    {selected.responseBody.redacted && (
                      <span className="text-emerald-400">Redacted</span>
                    )}
                    {selected.responseBody.truncated && (
                      <span className="text-amber-400">Truncated</span>
                    )}
                    <CopyButton
                      value={prettyPrintBody(
                        selected.responseBody.content,
                        selected.responseBody.mimeType,
                      )}
                    />
                  </div>
                </div>
                <pre className="p-2.5 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-64 whitespace-pre-wrap break-words">
                  {prettyPrintBody(
                    selected.responseBody.content,
                    selected.responseBody.mimeType,
                  )}
                </pre>
              </div>
            )}

            <HeadersTable
              title="Request Headers"
              headers={selected.requestHeaders}
            />
            <HeadersTable
              title="Response Headers"
              headers={selected.responseHeaders}
            />
          </>
        ) : (
          <div className="text-center text-xs text-slate-500 py-8">
            Select a network request to inspect headers, correlation IDs, and bodies.
          </div>
        )}
      </div>
    </div>
  );
}
