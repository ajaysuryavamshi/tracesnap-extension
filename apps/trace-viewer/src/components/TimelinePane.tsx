import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Globe,
  Keyboard,
  MousePointerClick,
  Search,
  Send,
} from 'lucide-react';
import { formatRelativeMs, shortenUrl } from '../lib/format';
import type { LoadedScreenshot, TimelineStep } from '../lib/types';

type StepFilter = 'all' | 'interactions' | 'navigations' | 'errors';

interface TimelinePaneProps {
  steps: TimelineStep[];
  screenshots: LoadedScreenshot[];
  selectedStepId: string | null;
  onSelectStep: (step: TimelineStep) => void;
}

function getStepLabel(step: TimelineStep): {
  badge: string;
  primary: string;
  secondary?: string;
  colorClass: string;
} {
  if (step.kind === 'error') {
    return {
      badge: step.event.level === 'unhandledrejection' ? 'REJECT' : step.event.level === 'pageerror' ? 'PAGEERR' : 'ERROR',
      primary: step.event.text,
      secondary: step.event.source?.url
        ? `${shortenUrl(step.event.source.url).path}:${step.event.source.line ?? 0}`
        : shortenUrl(step.event.url).path,
      colorClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    };
  }

  const ev = step.event;
  switch (ev.type) {
    case 'navigation':
    case 'spa_navigation': {
      const { path, host } = shortenUrl(ev.toUrl ?? ev.url);
      return {
        badge: ev.type === 'spa_navigation' ? 'SPA' : 'NAV',
        primary: path,
        secondary: host || undefined,
        colorClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      };
    }
    case 'click':
      return {
        badge: 'CLICK',
        primary: ev.selector?.text
          ? `"${ev.selector.text}"`
          : (ev.selector?.primary ?? ev.selector?.tagName ?? 'element'),
        secondary: ev.selector?.primary,
        colorClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
      };
    case 'input':
    case 'change':
    case 'blur':
      return {
        badge: ev.type.toUpperCase(),
        primary: ev.selector?.primary ?? 'input',
        secondary: ev.redacted
          ? '[redacted]'
          : ev.value !== undefined
            ? `= ${ev.value}`
            : undefined,
        colorClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
      };
    case 'submit':
      return {
        badge: 'SUBMIT',
        primary: ev.selector?.primary ?? 'form',
        secondary: ev.meta?.method ? `${String(ev.meta.method)} form` : undefined,
        colorClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    default:
      return {
        badge: ev.type.toUpperCase(),
        primary: ev.selector?.primary ?? ev.url,
        colorClass: 'bg-slate-700/60 text-slate-300 border-slate-600/50',
      };
  }
}

function StepIcon({ step }: { step: TimelineStep }) {
  if (step.kind === 'error') {
    return <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />;
  }
  switch (step.event.type) {
    case 'navigation':
    case 'spa_navigation':
      return <Globe className="h-3.5 w-3.5 text-sky-400 shrink-0" />;
    case 'click':
      return <MousePointerClick className="h-3.5 w-3.5 text-indigo-400 shrink-0" />;
    case 'input':
    case 'change':
    case 'blur':
    case 'key_press':
      return <Keyboard className="h-3.5 w-3.5 text-violet-400 shrink-0" />;
    case 'submit':
      return <Send className="h-3.5 w-3.5 text-amber-400 shrink-0" />;
  }
}

export function TimelinePane({
  steps,
  screenshots,
  selectedStepId,
  onSelectStep,
}: TimelinePaneProps) {
  const [filter, setFilter] = useState<StepFilter>('all');
  const [query, setQuery] = useState('');

  const screenshotEventIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of screenshots) {
      if (s.meta.eventId) ids.add(s.meta.eventId);
    }
    return ids;
  }, [screenshots]);

  const errorCount = useMemo(
    () => steps.filter((s) => s.kind === 'error').length,
    [steps],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return steps.filter((step) => {
      if (filter === 'errors' && step.kind !== 'error') return false;
      if (
        filter === 'navigations' &&
        !(
          step.kind === 'action' &&
          (step.event.type === 'navigation' ||
            step.event.type === 'spa_navigation')
        )
      ) {
        return false;
      }
      if (
        filter === 'interactions' &&
        !(
          step.kind === 'action' &&
          step.event.type !== 'navigation' &&
          step.event.type !== 'spa_navigation'
        )
      ) {
        return false;
      }
      if (!q) return true;
      const label = getStepLabel(step);
      return (
        label.badge.toLowerCase().includes(q) ||
        label.primary.toLowerCase().includes(q) ||
        (label.secondary?.toLowerCase().includes(q) ?? false) ||
        step.event.url.toLowerCase().includes(q)
      );
    });
  }, [steps, filter, query]);

  const chips: Array<{ id: StepFilter; label: string; count?: number }> = [
    { id: 'all', label: 'All', count: steps.length },
    { id: 'interactions', label: 'UI' },
    { id: 'navigations', label: 'Nav' },
    { id: 'errors', label: 'Errors', count: errorCount },
  ];

  return (
    <aside className="flex flex-col h-full min-h-0 border-r border-slate-800 bg-slate-900/50">
      <div className="p-2.5 border-b border-slate-800 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Timeline
          </span>
          <span className="text-[10px] text-slate-500">↑ / ↓ to step</span>
        </div>

        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter steps, selectors..."
            className="w-full rounded-md border border-slate-700/80 bg-slate-950 pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium border transition ${
                filter === chip.id
                  ? chip.id === 'errors'
                    ? 'border-rose-500/40 bg-rose-950/70 text-rose-200'
                    : 'border-indigo-500/40 bg-indigo-950/70 text-indigo-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {chip.label}
              {chip.count !== undefined ? ` (${chip.count})` : ''}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No matching timeline steps.
          </div>
        ) : (
          filtered.map((step) => {
            const selected = step.id === selectedStepId;
            const label = getStepLabel(step);
            const hasShot =
              Boolean(step.event.screenshotId) ||
              screenshotEventIds.has(step.event.id);

            return (
              <button
                key={step.id}
                type="button"
                onClick={() => onSelectStep(step)}
                className={`w-full text-left px-2.5 py-2 transition flex flex-col gap-1 border-l-2 ${
                  selected
                    ? 'bg-indigo-950/50 border-l-indigo-400'
                    : step.kind === 'error'
                      ? 'bg-rose-950/15 border-l-rose-500/60 hover:bg-rose-950/30'
                      : 'border-l-transparent hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <StepIcon step={step} />
                    <span
                      className={`shrink-0 rounded border px-1.5 py-px text-[9.5px] font-bold tracking-wide ${label.colorClass}`}
                    >
                      {label.badge}
                    </span>
                    {hasShot && (
                      <span title="Has linked screenshot">
                        <Camera className="h-3 w-3 text-sky-400/80 shrink-0" />
                      </span>
                    )}
                    {step.event.screenshotWarning && (
                      <span title={`Screenshot warning: ${step.event.screenshotWarning}`}>
                        <AlertTriangle className="h-3 w-3 text-amber-400 shrink-0" />
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                    {formatRelativeMs(step.relativeMs)}
                  </span>
                </div>

                <div className="text-xs text-slate-200 truncate font-medium">
                  {label.primary}
                </div>
                {label.secondary && (
                  <div className="text-[10.5px] text-slate-500 truncate font-mono">
                    {label.secondary}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
