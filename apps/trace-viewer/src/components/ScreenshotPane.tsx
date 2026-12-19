import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Crosshair,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type { Viewport } from '@tracesnap/trace-schema';
import { formatBytes, formatRelativeMs } from '../lib/format';
import type { LoadedScreenshot, ScreenshotMatch, TimelineStep } from '../lib/types';

interface ScreenshotPaneProps {
  screenshots: LoadedScreenshot[];
  activeMatch: ScreenshotMatch | null;
  manualScreenshot: LoadedScreenshot | null;
  selectedStep: TimelineStep | null;
  viewport?: Viewport;
  onSelectScreenshot: (shot: LoadedScreenshot) => void;
}

export function ScreenshotPane({
  screenshots,
  activeMatch,
  manualScreenshot,
  selectedStep,
  viewport,
  onSelectScreenshot,
}: ScreenshotPaneProps) {
  const [zoomed, setZoomed] = useState(false);
  const [showReticle, setShowReticle] = useState(true);
  const [viewMode, setViewMode] = useState<'after' | 'before'>('after');

  const hasBefore = !manualScreenshot && Boolean(activeMatch?.beforeScreenshot);

  // Reset to "after" frame when switching steps
  useEffect(() => {
    setViewMode('after');
  }, [selectedStep?.id]);

  const displayed =
    manualScreenshot ??
    (viewMode === 'before' && activeMatch?.beforeScreenshot
      ? activeMatch.beforeScreenshot
      : activeMatch?.screenshot) ??
    null;

  const isManualOverride = Boolean(manualScreenshot);
  const isExact = !isManualOverride && Boolean(activeMatch?.exact);
  const screenshotWarning = !isManualOverride
    ? selectedStep?.event.screenshotWarning
    : undefined;

  const clickAction =
    !isManualOverride &&
    selectedStep?.kind === 'action' &&
    selectedStep.event.type === 'click'
      ? selectedStep.event
      : null;

  const refViewportW =
    clickAction?.boundingBox?.viewportWidth ?? viewport?.width ?? 0;
  const refViewportH =
    clickAction?.boundingBox?.viewportHeight ?? viewport?.height ?? 0;

  const boundingBoxOverlay =
    clickAction?.boundingBox && refViewportW > 0 && refViewportH > 0
      ? {
          leftPct: Math.min(
            100,
            Math.max(0, (clickAction.boundingBox.x / refViewportW) * 100),
          ),
          topPct: Math.min(
            100,
            Math.max(0, (clickAction.boundingBox.y / refViewportH) * 100),
          ),
          widthPct: Math.min(
            100,
            Math.max(1, (clickAction.boundingBox.width / refViewportW) * 100),
          ),
          heightPct: Math.min(
            100,
            Math.max(1, (clickAction.boundingBox.height / refViewportH) * 100),
          ),
          label: `${clickAction.boundingBox.width}×${clickAction.boundingBox.height}`,
        }
      : null;

  const clickCoords =
    clickAction?.coordinates && refViewportW > 0 && refViewportH > 0
      ? {
          leftPct: Math.min(
            100,
            Math.max(0, (clickAction.coordinates.x / refViewportW) * 100),
          ),
          topPct: Math.min(
            100,
            Math.max(0, (clickAction.coordinates.y / refViewportH) * 100),
          ),
          x: clickAction.coordinates.x,
          y: clickAction.coordinates.y,
        }
      : null;

  const hasOverlay = Boolean(boundingBoxOverlay || clickCoords);

  return (
    <section className="flex flex-col h-full min-h-0 bg-slate-950">
      {/* Toolbar */}
      <div className="h-10 shrink-0 border-b border-slate-800 px-3 flex items-center justify-between gap-2 bg-slate-900/40">
        <div className="flex items-center gap-2 min-w-0">
          <Camera className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          {displayed ? (
            <>
              <span className="text-xs font-medium text-slate-200 truncate">
                {displayed.meta.trigger.replace('_', ' ')} ·{' '}
                {formatRelativeMs(displayed.meta.relativeMs)}
              </span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium border ${
                  isExact
                    ? 'border-emerald-500/35 bg-emerald-950/60 text-emerald-300'
                    : isManualOverride
                      ? 'border-sky-500/35 bg-sky-950/60 text-sky-300'
                      : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {isExact
                  ? viewMode === 'before'
                    ? 'Before click'
                    : 'Exact frame'
                  : isManualOverride
                    ? 'Filmstrip'
                    : 'Nearest frame'}
              </span>
            </>
          ) : (
            <span className="text-xs text-slate-500">No screenshot captured</span>
          )}

          {screenshotWarning && (
            <span
              title={screenshotWarning}
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-[10px] font-medium text-amber-200 shrink-0 max-w-[200px] truncate"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              Capture warning
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasBefore && (
            <div className="inline-flex rounded-md border border-slate-700 bg-slate-950 p-0.5 mr-1">
              <button
                type="button"
                onClick={() => setViewMode('before')}
                className={`rounded px-2 py-0.5 text-[10px] font-semibold transition ${
                  viewMode === 'before'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Before
              </button>
              <button
                type="button"
                onClick={() => setViewMode('after')}
                className={`rounded px-2 py-0.5 text-[10px] font-semibold transition ${
                  viewMode === 'after'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                After
              </button>
            </div>
          )}

          {displayed && (
            <span className="hidden xl:inline text-[10.5px] text-slate-500 font-mono mr-1">
              {displayed.meta.width && displayed.meta.height
                ? `${displayed.meta.width}×${displayed.meta.height} · `
                : ''}
              {formatBytes(displayed.meta.byteSize)}
            </span>
          )}
          {hasOverlay && (
            <button
              type="button"
              onClick={() => setShowReticle((v) => !v)}
              title="Toggle click bounding box & coordinate overlay"
              className={`rounded-md p-1.5 border text-xs transition ${
                showReticle
                  ? 'border-sky-500/40 bg-sky-950/60 text-sky-300'
                  : 'border-slate-800 text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={!displayed}
            onClick={() => setZoomed((z) => !z)}
            title={zoomed ? 'Fit to pane' : 'Inspect actual size'}
            className="rounded-md p-1.5 border border-slate-800 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-40"
          >
            {zoomed ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Main Preview Stage */}
      <div
        className={`flex-1 min-h-0 flex items-center justify-center p-4 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:18px_18px] ${
          zoomed ? 'overflow-auto items-start justify-start' : 'overflow-hidden'
        }`}
      >
        {displayed ? (
          <div
            className={`relative rounded-lg border border-slate-700/80 shadow-2xl shadow-black/60 bg-slate-900 overflow-hidden ${
              zoomed ? 'shrink-0' : 'max-w-full max-h-full'
            }`}
          >
            <img
              src={displayed.url}
              alt={`Screenshot at ${formatRelativeMs(displayed.meta.relativeMs)}`}
              className={
                zoomed
                  ? 'block max-w-none'
                  : 'block max-w-full max-h-[calc(100vh-14rem)] object-contain'
              }
            />

            {showReticle && boundingBoxOverlay && (
              <div
                style={{
                  left: `${boundingBoxOverlay.leftPct}%`,
                  top: `${boundingBoxOverlay.topPct}%`,
                  width: `${boundingBoxOverlay.widthPct}%`,
                  height: `${boundingBoxOverlay.heightPct}%`,
                }}
                title={`Target element (${boundingBoxOverlay.label})`}
                className="pointer-events-none absolute rounded-md border-2 border-sky-400/90 bg-sky-400/10 shadow-[0_0_0_2px_rgba(56,189,248,0.2)]"
              />
            )}

            {showReticle && clickCoords && (
              <div
                style={{
                  left: `${clickCoords.leftPct}%`,
                  top: `${clickCoords.topPct}%`,
                }}
                title={`Click at (${clickCoords.x}, ${clickCoords.y})`}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              >
                <span className="block h-7 w-7 rounded-full border-2 border-rose-400 bg-rose-500/20 shadow-[0_0_0_4px_rgba(244,63,94,0.22)]" />
                <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-400" />
              </div>
            )}
          </div>
        ) : (
          <div className="text-center text-slate-500">
            <Camera className="h-10 w-10 mx-auto mb-2 opacity-40" />
            <p className="text-sm font-medium text-slate-400">
              No screenshots in this trace
            </p>
            <p className="text-xs mt-1">
              Use the Timeline and Inspector panes to review actions, network calls, and logs.
            </p>
          </div>
        )}
      </div>

      {/* Filmstrip */}
      {screenshots.length > 0 && (
        <div className="shrink-0 border-t border-slate-800 bg-slate-900/70 px-3 py-2 flex items-center gap-2 overflow-x-auto">
          {screenshots.map((shot) => {
            const active = displayed?.meta.id === shot.meta.id;
            return (
              <button
                key={shot.meta.id}
                type="button"
                onClick={() => onSelectScreenshot(shot)}
                className={`group shrink-0 flex flex-col items-center gap-1 rounded-md p-1 border transition ${
                  active
                    ? 'border-indigo-400 bg-indigo-950/50'
                    : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                }`}
              >
                <img
                  src={shot.url}
                  alt={shot.meta.trigger}
                  className="h-11 w-20 object-cover rounded-sm bg-slate-900"
                />
                <span
                  className={`font-mono text-[9.5px] tabular-nums ${
                    active ? 'text-indigo-200 font-semibold' : 'text-slate-500'
                  }`}
                >
                  {formatRelativeMs(shot.meta.relativeMs)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
