import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Clock,
  Download,
  FileArchive,
  FileImage,
  FileText,
  FolderOpen,
  Globe,
  Loader2,
  ShieldCheck,
  ShieldOff,
  Terminal,
  X,
} from 'lucide-react';
import {
  buildOrderedExportItems,
  exportAndDownloadScreenshots,
  type ExportProgress,
  type PdfScreenshotsPerPage,
  type ScreenshotExportFormat,
} from '@tracesnap/screenshot-export';
import { formatBytes, formatDuration } from '../lib/format';
import type { LoadedTrace } from '../lib/types';

interface TopBarProps {
  trace: LoadedTrace;
  onOpenFile: (file: File) => void;
  onClose: () => void;
}

async function resolveScreenshotBytes(
  shot: LoadedTrace['screenshots'][number],
): Promise<Uint8Array> {
  if (shot.bytes && shot.bytes.byteLength > 0) {
    return shot.bytes;
  }
  // Fallback for Demo Trace SVG data URLs
  const res = await fetch(shot.url);
  return new Uint8Array(await res.arrayBuffer());
}

export function TopBar({ trace, onOpenFile, onClose }: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [includeOverlay, setIncludeOverlay] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exportStatus, setExportStatus] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const { manifest } = trace;

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  const handleExportScreenshots = async (
    format: ScreenshotExportFormat,
    pdfPerPage: PdfScreenshotsPerPage = 2,
  ) => {
    if (exporting || trace.screenshots.length === 0) return;
    setMenuOpen(false);
    setExporting(true);
    setExportStatus(null);
    setProgress({
      current: 0,
      total: trace.screenshots.length,
      phase: 'Preparing screenshots...',
    });

    try {
      const assets = await Promise.all(
        trace.screenshots.map(async (shot) => ({
          meta: shot.meta,
          bytes: await resolveScreenshotBytes(shot),
        })),
      );
      const items = buildOrderedExportItems(
        manifest,
        trace.actions,
        trace.console,
        assets,
      );
      const artifact = await exportAndDownloadScreenshots(
        format,
        { manifest, items },
        {
          includeBoundingBox: includeOverlay,
          pdfPerPage,
          onProgress: setProgress,
        },
      );
      setExportStatus({
        kind: 'ok',
        text: `Exported ${artifact.fileName} (${formatBytes(artifact.bytes.byteLength)})`,
      });
      window.setTimeout(() => setExportStatus(null), 5000);
    } catch (err) {
      setExportStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
      window.setTimeout(() => setExportStatus(null), 6000);
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  return (
    <header className="h-13 shrink-0 border-b border-slate-800 bg-slate-900/95 px-3 flex items-center justify-between gap-3 relative z-30">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="relative w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-950 to-indigo-600 flex items-center justify-center shrink-0">
          <span className="w-4 h-4 rounded-full border-2 border-slate-100" />
          <span className="absolute w-1.5 h-1.5 rounded-full bg-rose-500" />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold text-slate-100 truncate max-w-[260px] sm:max-w-[340px]">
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
        {progress && (
          <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-sky-300 bg-sky-950/60 border border-sky-500/30 rounded-md px-2.5 py-1">
            <Loader2 className="h-3 w-3 animate-spin" />
            {progress.phase}
          </span>
        )}
        {!progress && exportStatus && (
          <span
            className={`hidden xl:inline-flex items-center text-[11px] rounded-md px-2.5 py-1 border ${
              exportStatus.kind === 'ok'
                ? 'text-emerald-300 bg-emerald-950/60 border-emerald-500/30'
                : 'text-rose-300 bg-rose-950/60 border-rose-500/30'
            }`}
          >
            {exportStatus.text}
          </span>
        )}

        {/* Screenshots Only Export Dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            disabled={exporting || trace.screenshots.length === 0}
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/60 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-900/70 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Screenshots</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-64 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/70 overflow-hidden z-50">
              <div className="px-3 py-2 border-b border-slate-800 bg-slate-950/70">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Screenshots Only Export
                </div>
                <p className="text-[10.5px] text-slate-500 mt-0.5">
                  Excludes network &amp; console logs ({trace.screenshots.length}{' '}
                  frames).
                </p>
              </div>

              <label className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-300 cursor-pointer hover:bg-slate-800/50">
                <span>Include click highlights</span>
                <input
                  type="checkbox"
                  checked={includeOverlay}
                  onChange={(e) => setIncludeOverlay(e.target.checked)}
                  className="accent-indigo-500"
                />
              </label>

              <div className="p-1.5 flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => void handleExportScreenshots('zip')}
                  className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <FileImage className="h-4 w-4 text-sky-400 shrink-0" />
                  <div>
                    <div className="font-medium">ZIP (Images only)</div>
                    <div className="text-[10.5px] text-slate-500">
                      001-click-submit.webp …
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleExportScreenshots('pdf', 2)}
                  className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <FileText className="h-4 w-4 text-rose-400 shrink-0" />
                  <div>
                    <div className="font-medium">PDF (2 per page)</div>
                    <div className="text-[10.5px] text-slate-500">
                      Compact portrait report
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleExportScreenshots('pdf', 1)}
                  className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <FileText className="h-4 w-4 text-amber-400 shrink-0" />
                  <div>
                    <div className="font-medium">PDF (1 per page)</div>
                    <div className="text-[10.5px] text-slate-500">
                      Large landscape view
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleExportScreenshots('docx')}
                  className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <FileText className="h-4 w-4 text-indigo-400 shrink-0" />
                  <div>
                    <div className="font-medium">Word (.docx)</div>
                    <div className="text-[10.5px] text-slate-500">
                      Stacked step cards + captions
                    </div>
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>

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
