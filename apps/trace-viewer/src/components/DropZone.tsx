import { useRef, useState } from 'react';
import {
  FileArchive,
  Lock,
  Play,
  ShieldCheck,
  Upload,
} from 'lucide-react';

interface DropZoneProps {
  onFileSelected: (file: File) => void;
  onLoadDemo: () => void;
  loading: boolean;
  error: string | null;
}

export function DropZone({
  onFileSelected,
  onLoadDemo,
  loading,
  error,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 px-6 py-12">
      <div className="w-full max-w-xl flex flex-col items-center text-center gap-6">
        <div className="flex items-center gap-3">
          <div className="relative w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-950 to-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-950/60">
            <span className="w-6 h-6 rounded-full border-2 border-slate-100" />
            <span className="absolute w-2.5 h-2.5 rounded-full bg-rose-500" />
          </div>
          <div className="text-left">
            <h1 className="text-2xl font-bold tracking-tight text-slate-50">
              TraceSnap Viewer
            </h1>
            <p className="text-xs text-slate-400">
              Playwright-style evidence inspector for TraceSnap ZIP bundles
            </p>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`w-full rounded-2xl border-2 border-dashed p-10 transition cursor-pointer ${
            dragging
              ? 'border-indigo-400 bg-indigo-950/30 scale-[1.01]'
              : 'border-slate-700 bg-slate-900/70 hover:border-slate-500 hover:bg-slate-900'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800 text-indigo-400 border border-slate-700">
            {loading ? (
              <div className="h-6 w-6 rounded-full border-2 border-indigo-400 border-t-transparent animate-spin" />
            ) : dragging ? (
              <FileArchive className="h-7 w-7" />
            ) : (
              <Upload className="h-7 w-7" />
            )}
          </div>

          <p className="text-base font-semibold text-slate-100">
            {loading
              ? 'Parsing trace archive...'
              : 'Drop a trace-*.zip file here'}
          </p>
          <p className="mt-1.5 text-sm text-slate-400">
            or click to browse from your computer
          </p>

          <div className="mt-6 flex items-center justify-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500">
              <FileArchive className="h-3.5 w-3.5" />
              Open Trace ZIP
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onLoadDemo();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <Play className="h-3.5 w-3.5" />
              Load Demo Trace
            </button>
          </div>
        </div>

        {error && (
          <div className="w-full rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-left text-xs text-rose-200">
            <strong className="font-semibold text-rose-300">
              Failed to load trace:
            </strong>{' '}
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-emerald-400" />
            100% local — never uploaded
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
            Zod-validated schema v1.0.0
          </span>
        </div>
      </div>
    </div>
  );
}
