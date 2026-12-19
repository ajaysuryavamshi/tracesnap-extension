import { useRef } from 'react';
import {
  Camera,
  Clock,
  FileArchive,
  FolderOpen,
  Globe,
  ShieldCheck,
  ShieldOff,
  Terminal,
  X,
} from 'lucide-react';
import { formatBytes, formatDuration } from '../lib/format';
import type { LoadedTrace } from '../lib/types';

interface TopBarProps {
  trace: LoadedTrace;
  onOpenFile: (file: File) => void;
  onClose: () => void;
}

export function TopBar({ trace, onOpenFile, onClose }: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { manifest } = trace;

  return (
    <header className="h-13 shrink-0 border-b border-slate-800 bg-slate-900/95 px-3 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="relative w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-950 to-indigo-600 flex items-center justify-center shrink-0">
          <span className="w-4 h-4 rounded-full border-2 border-slate-100" />
          <span className="absolute w-1.5 h-1.5 rounded-full bg-rose-500" />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold text-slate-100 truncate max-w-[280px] sm:max-w-[380px]">
              {manifest.title}
            </h1>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide border ${
                manifest.captureMode === 'deep'
                  ? 'border-sky-500/40 bg-sky-950/60 text-sky-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              {manifest.captureMode === 'deep' ? 'Deep Mode' : 'Standard'}
            </span>
            <span
              title={
                manifest.redactionEnabled
                  ? 'Sensitive headers and fields were redacted during capture'
                  : 'Redaction was disabled during capture'
              }
              className={`hidden md:inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium border ${
                manifest.redactionEnabled
                  ? 'border-emerald-500/35 bg-emerald-950/50 text-emerald-300'
                  : 'border-amber-500/35 bg-amber-950/50 text-amber-300'
              }`}
            >
              {manifest.redactionEnabled ? (
                <>
                  <ShieldCheck className="h-3 w-3" />
                  Redacted
                </>
              ) : (
                <>
                  <ShieldOff className="h-3 w-3" />
                  Unredacted
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
              <FileArchive className="h-3 w-3 shrink-0" />
              {trace.fileName} ({formatBytes(trace.fileSizeBytes)})
            </span>
            <span className="hidden sm:inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {formatDuration(manifest.durationMs)}
            </span>
            <span className="hidden lg:inline-flex items-center gap-1">
              <Globe className="h-3 w-3" />
              {manifest.counts.network} req
            </span>
            <span className="hidden lg:inline-flex items-center gap-1">
              <Terminal className="h-3 w-3" />
              {manifest.counts.console} logs
              {manifest.counts.errors > 0 && (
                <span className="text-rose-400 font-semibold">
                  ({manifest.counts.errors} err)
                </span>
              )}
            </span>
            <span className="hidden lg:inline-flex items-center gap-1">
              <Camera className="h-3 w-3" />
              {trace.screenshots.length} shots
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onOpenFile(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Open ZIP
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close current trace"
          className="inline-flex items-center justify-center rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
