import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileArchive } from 'lucide-react';
import { DropZone } from './components/DropZone';
import { InspectorPane } from './components/InspectorPane';
import { ScreenshotPane } from './components/ScreenshotPane';
import { TimelinePane } from './components/TimelinePane';
import { TopBar } from './components/TopBar';
import { createDemoTrace } from './lib/demoTrace';
import { loadTraceFromFile } from './lib/loadTraceZip';
import {
  buildTimelineSteps,
  findScreenshotForStep,
  findScreenshotForTimestamp,
} from './lib/timeline';
import type {
  InspectorTab,
  LoadedScreenshot,
  LoadedTrace,
  TimelineStep,
} from './lib/types';

export function App() {
  const [trace, setTrace] = useState<LoadedTrace | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [manualScreenshot, setManualScreenshot] =
    useState<LoadedScreenshot | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('network');
  const [windowDragging, setWindowDragging] = useState(false);

  const traceRef = useRef<LoadedTrace | null>(null);
  traceRef.current = trace;

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      traceRef.current?.dispose();
    };
  }, []);

  const timelineSteps = useMemo(() => {
    if (!trace) return [];
    return buildTimelineSteps(trace.actions, trace.console);
  }, [trace]);

  const selectedStep = useMemo(() => {
    if (timelineSteps.length === 0) return null;
    return (
      timelineSteps.find((s) => s.id === selectedStepId) ??
      timelineSteps[0] ??
      null
    );
  }, [timelineSteps, selectedStepId]);

  const activeMatch = useMemo(() => {
    if (!trace) return null;
    return findScreenshotForStep(selectedStep, trace.screenshots);
  }, [trace, selectedStep]);

  const replaceTrace = useCallback((next: LoadedTrace | null) => {
    setTrace((prev) => {
      prev?.dispose();
      return next;
    });
    setManualScreenshot(null);
    setError(null);
    if (next) {
      const steps = buildTimelineSteps(next.actions, next.console);
      setSelectedStepId(steps[0]?.id ?? null);
    } else {
      setSelectedStepId(null);
    }
  }, []);

  const handleOpenFile = useCallback(
    async (file: File) => {
      setLoading(true);
      setError(null);
      try {
        const loaded = await loadTraceFromFile(file);
        replaceTrace(loaded);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to parse trace ZIP.',
        );
      } finally {
        setLoading(false);
      }
    },
    [replaceTrace],
  );

  const handleLoadDemo = useCallback(() => {
    replaceTrace(createDemoTrace());
  }, [replaceTrace]);

  const handleSelectStep = useCallback((step: TimelineStep) => {
    setSelectedStepId(step.id);
    setManualScreenshot(null);
  }, []);

  const handleJumpToTimestamp = useCallback(
    (timestamp: number) => {
      if (!trace) return;
      const shot = findScreenshotForTimestamp(timestamp, trace.screenshots);
      if (shot) {
        setManualScreenshot(shot);
      }
    },
    [trace],
  );

  // Keyboard navigation for timeline steps & inspector tabs
  useEffect(() => {
    if (!trace) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (timelineSteps.length === 0) return;
        e.preventDefault();
        const currentIdx = timelineSteps.findIndex(
          (s) => s.id === (selectedStep?.id ?? null),
        );
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = Math.max(
          0,
          Math.min(timelineSteps.length - 1, currentIdx + delta),
        );
        const nextStep = timelineSteps[nextIdx];
        if (nextStep) {
          handleSelectStep(nextStep);
        }
      } else if (e.key === '1') {
        setActiveTab('network');
      } else if (e.key === '2') {
        setActiveTab('console');
      } else if (e.key === '3') {
        setActiveTab('metadata');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trace, timelineSteps, selectedStep, handleSelectStep]);

  if (!trace) {
    return (
      <DropZone
        onFileSelected={(file) => void handleOpenFile(file)}
        onLoadDemo={handleLoadDemo}
        loading={loading}
        error={error}
      />
    );
  }

  return (
    <div
      className="h-screen w-screen flex flex-col bg-slate-950 overflow-hidden relative"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setWindowDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setWindowDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setWindowDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleOpenFile(file);
      }}
    >
      <TopBar
        trace={trace}
        onOpenFile={(file) => void handleOpenFile(file)}
        onClose={() => replaceTrace(null)}
      />

      {error && (
        <div className="shrink-0 bg-rose-950/70 border-b border-rose-500/40 px-4 py-1.5 text-xs text-rose-200 flex items-center justify-between">
          <span>
            <strong className="font-semibold">Error:</strong> {error}
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-300 hover:text-white underline text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 3-pane Playwright Trace Viewer Layout */}
      <main className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[270px_minmax(0,1fr)_390px] xl:grid-cols-[300px_minmax(0,1fr)_440px]">
        <TimelinePane
          steps={timelineSteps}
          screenshots={trace.screenshots}
          selectedStepId={selectedStep?.id ?? null}
          onSelectStep={handleSelectStep}
        />

        <ScreenshotPane
          screenshots={trace.screenshots}
          activeMatch={activeMatch}
          manualScreenshot={manualScreenshot}
          selectedStep={selectedStep}
          viewport={trace.manifest.viewport}
          onSelectScreenshot={(shot) => setManualScreenshot(shot)}
        />

        <InspectorPane
          trace={trace}
          activeTab={activeTab}
          selectedStep={selectedStep}
          onChangeTab={setActiveTab}
          onJumpToTimestamp={handleJumpToTimestamp}
        />
      </main>

      {windowDragging && (
        <div className="absolute inset-0 z-50 bg-indigo-950/80 backdrop-blur-sm flex items-center justify-center border-4 border-dashed border-indigo-400">
          <div className="flex flex-col items-center gap-2 text-indigo-100">
            <FileArchive className="h-12 w-12" />
            <p className="text-lg font-semibold">Drop trace ZIP to open</p>
          </div>
        </div>
      )}
    </div>
  );
}
