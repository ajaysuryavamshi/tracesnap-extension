import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Info,
  Search,
  Terminal,
} from 'lucide-react';
import type { ConsoleEvent } from '@tracesnap/trace-schema';
import { formatRelativeMs, isErrorConsoleLevel, shortenUrl } from '../lib/format';

type LevelFilter = 'all' | 'errors' | 'warn' | 'info' | 'log';

interface ConsoleTabProps {
  events: ConsoleEvent[];
  onJumpToTimestamp: (timestamp: number) => void;
}

function levelStyles(ev: ConsoleEvent): {
  row: string;
  badge: string;
  icon: JSX.Element;
} {
  if (isErrorConsoleLevel(ev.level)) {
    return {
      row: 'bg-rose-950/20 border-l-rose-500/70',
      badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
      icon: <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />,
    };
  }
  if (ev.level === 'warn') {
    return {
      row: 'bg-amber-950/15 border-l-amber-500/70',
      badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      icon: <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />,
    };
  }
  if (ev.level === 'info') {
    return {
      row: 'border-l-sky-500/50',
      badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      icon: <Info className="h-3.5 w-3.5 text-sky-400 shrink-0" />,
    };
  }
  return {
    row: 'border-l-slate-700',
    badge: 'bg-slate-800 text-slate-300 border-slate-700',
    icon: <Terminal className="h-3.5 w-3.5 text-slate-400 shrink-0" />,
  };
}

export function ConsoleTab({ events, onJumpToTimestamp }: ConsoleTabProps) {
  const [filter, setFilter] = useState<LevelFilter>('all');
  const [hideThirdParty, setHideThirdParty] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const thirdPartyCount = useMemo(
    () => events.filter((e) => Boolean(e.isThirdPartyOrigin)).length,
    [events],
  );

  const visibleBase = useMemo(
    () => (hideThirdParty ? events.filter((e) => !e.isThirdPartyOrigin) : events),
    [events, hideThirdParty],
  );

  const counts = useMemo(
    () => ({
      all: visibleBase.length,
      errors: visibleBase.filter((e) => isErrorConsoleLevel(e.level)).length,
      warn: visibleBase.filter((e) => e.level === 'warn').length,
      info: visibleBase.filter((e) => e.level === 'info').length,
      log: visibleBase.filter((e) => e.level === 'log' || e.level === 'debug')
        .length,
    }),
    [visibleBase],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleBase.filter((ev) => {
      if (filter === 'errors' && !isErrorConsoleLevel(ev.level)) return false;
      if (filter === 'warn' && ev.level !== 'warn') return false;
      if (filter === 'info' && ev.level !== 'info') return false;
      if (filter === 'log' && ev.level !== 'log' && ev.level !== 'debug') {
        return false;
      }
      if (!q) return true;
      return (
        ev.text.toLowerCase().includes(q) ||
        ev.level.toLowerCase().includes(q) ||
        (ev.sourceHost?.toLowerCase().includes(q) ?? false) ||
        (ev.stack?.toLowerCase().includes(q) ?? false) ||
        (ev.source?.url?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [visibleBase, filter, query]);

  const chips: Array<{ id: LevelFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'errors', label: 'Errors', count: counts.errors },
    { id: 'warn', label: 'Warn', count: counts.warn },
    { id: 'info', label: 'Info', count: counts.info },
    { id: 'log', label: 'Log', count: counts.log },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-2.5 border-b border-slate-800 flex flex-col gap-2 shrink-0">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs, stack traces..."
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
                  ? c.id === 'errors'
                    ? 'border-rose-500/40 bg-rose-950/70 text-rose-200'
                    : c.id === 'warn'
                      ? 'border-amber-500/40 bg-amber-950/70 text-amber-200'
                      : 'border-indigo-500/40 bg-indigo-950/70 text-indigo-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {c.label} ({c.count})
            </button>
          ))}
          {thirdPartyCount > 0 && (
            <button
              type="button"
              onClick={() => setHideThirdParty((v) => !v)}
              title="Toggle embedded third-party script logs & warnings"
              className={`ml-auto rounded-md px-2 py-0.5 text-[10.5px] font-medium border transition ${
                hideThirdParty
                  ? 'border-sky-500/40 bg-sky-950/70 text-sky-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {hideThirdParty ? 'Showing 1st-party' : `Hide 3rd-party (${thirdPartyCount})`}
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-800/60">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No matching console events.
          </div>
        ) : (
          filtered.map((ev) => {
            const st = levelStyles(ev);
            const hasDetails = Boolean(ev.stack) || (ev.args && ev.args.length > 0);
            const expanded = expandedIds.has(ev.id);

            return (
              <div
                key={ev.id}
                className={`border-l-2 px-2.5 py-2 flex flex-col gap-1.5 ${st.row}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {hasDetails && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(ev.id)}
                        className="text-slate-500 hover:text-slate-200 shrink-0"
                        aria-label={expanded ? 'Collapse details' : 'Expand details'}
                      >
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                    {st.icon}
                    <span
                      className={`rounded border px-1.5 py-px text-[9.5px] font-bold uppercase ${st.badge}`}
                    >
                      {ev.level}
                    </span>
                    {ev.isThirdPartyOrigin && (
                      <span
                        title={
                          ev.sourceHost
                            ? `Third-party origin: ${ev.sourceHost}`
                            : 'Third-party origin script'
                        }
                        className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-px text-[9.5px] font-medium text-slate-400 truncate max-w-[140px]"
                      >
                        3rd-party{ev.sourceHost ? `: ${ev.sourceHost}` : ''}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onJumpToTimestamp(ev.timestamp)}
                    title="Jump screenshot preview to this timestamp"
                    className="font-mono text-[10px] text-slate-500 hover:text-indigo-300 underline decoration-dotted shrink-0"
                  >
                    {formatRelativeMs(ev.relativeMs)}
                  </button>
                </div>

                <div className="font-mono text-[11.5px] text-slate-200 break-words whitespace-pre-wrap">
                  {ev.text}
                </div>

                {ev.source?.url && (
                  <div className="font-mono text-[10px] text-slate-500 truncate">
                    {shortenUrl(ev.source.url).path}
                    {ev.source.line ? `:${ev.source.line}` : ''}
                    {ev.source.column ? `:${ev.source.column}` : ''}
                  </div>
                )}

                {expanded && (
                  <div className="mt-1 flex flex-col gap-1.5">
                    {ev.stack && (
                      <pre className="rounded-md border border-rose-500/25 bg-slate-950/90 p-2 text-[10.5px] font-mono text-rose-200/90 overflow-x-auto whitespace-pre-wrap">
                        {ev.stack}
                      </pre>
                    )}
                    {ev.args && ev.args.length > 0 && (
                      <pre className="rounded-md border border-slate-800 bg-slate-950/80 p-2 text-[10.5px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap">
                        {JSON.stringify(ev.args, null, 2)}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
