import { useState } from 'react';
import { Check, Copy, ShieldCheck } from 'lucide-react';
import type { SessionManifest } from '@tracesnap/trace-schema';
import {
  copyToClipboard,
  formatBytes,
  formatDuration,
  formatRelativeMs,
} from '../lib/format';
import type { TimelineStep } from '../lib/types';

interface MetadataTabProps {
  manifest: SessionManifest;
  fileName: string;
  fileSizeBytes: number;
  selectedStep: TimelineStep | null;
}

function Row({
  label,
  value,
  mono = false,
  copyValue,
}: {
  label: string;
  value: string;
  mono?: boolean;
  copyValue?: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]">
      <span className="text-slate-500 shrink-0 w-28">{label}</span>
      <span
        className={`flex-1 min-w-0 break-all text-slate-200 ${mono ? 'font-mono' : ''}`}
      >
        {value}
      </span>
      {copyValue && (
        <button
          type="button"
          onClick={async () => {
            const ok = await copyToClipboard(copyValue);
            if (ok) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1400);
            }
          }}
          title="Copy"
          className="text-slate-500 hover:text-slate-200 shrink-0"
        >
          {copied ? (
            <Check className="h-3 w-3 text-emerald-400" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </button>
      )}
    </div>
  );
}

export function MetadataTab({
  manifest,
  fileName,
  fileSizeBytes,
  selectedStep,
}: MetadataTabProps) {
  return (
    <div className="h-full overflow-y-auto p-3 flex flex-col gap-3">
      {/* Selected Step Details */}
      {selectedStep && (
        <div className="rounded-lg border border-indigo-500/35 bg-slate-950/60 overflow-hidden">
          <div className="px-2.5 py-1.5 border-b border-indigo-500/25 bg-indigo-950/35 text-[10.5px] font-bold uppercase tracking-wide text-indigo-300">
            Selected Step
          </div>
          <div className="divide-y divide-slate-800/60">
            <Row
              label="Event ID"
              value={selectedStep.event.id}
              mono
              copyValue={selectedStep.event.id}
            />
            <Row
              label="Offset"
              value={formatRelativeMs(selectedStep.relativeMs)}
              mono
            />
            <Row
              label="URL"
              value={selectedStep.event.url}
              mono
              copyValue={selectedStep.event.url}
            />
            {selectedStep.kind === 'action' ? (
              <>
                <Row label="Type" value={selectedStep.event.type} mono />
                {selectedStep.event.selector && (
                  <>
                    <Row
                      label="Primary Selector"
                      value={selectedStep.event.selector.primary}
                      mono
                      copyValue={selectedStep.event.selector.primary}
                    />
                    <Row
                      label="Strategy"
                      value={selectedStep.event.selector.strategy}
                      mono
                    />
                    <Row
                      label="CSS Path"
                      value={selectedStep.event.selector.cssPath}
                      mono
                      copyValue={selectedStep.event.selector.cssPath}
                    />
                    {selectedStep.event.selector.text && (
                      <Row
                        label="Text"
                        value={selectedStep.event.selector.text}
                      />
                    )}
                  </>
                )}
                {selectedStep.event.value !== undefined && (
                  <div className="px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]">
                    <span className="text-slate-500 shrink-0 w-28">Value</span>
                    <span className="flex-1 min-w-0 break-all font-mono text-slate-200 flex items-center gap-1.5 flex-wrap">
                      {selectedStep.event.value}
                      {selectedStep.event.redacted && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-950/70 border border-emerald-500/30 px-1.5 py-px text-[10px] text-emerald-300">
                          <ShieldCheck className="h-2.5 w-2.5" />
                          masked
                        </span>
                      )}
                    </span>
                  </div>
                )}
                {selectedStep.event.coordinates && (
                  <Row
                    label="Coordinates"
                    value={`(${selectedStep.event.coordinates.x}, ${selectedStep.event.coordinates.y})`}
                    mono
                  />
                )}
                {selectedStep.event.boundingBox && (
                  <Row
                    label="Bounding Box"
                    value={`x:${selectedStep.event.boundingBox.x}, y:${selectedStep.event.boundingBox.y}, ${selectedStep.event.boundingBox.width}×${selectedStep.event.boundingBox.height}`}
                    mono
                  />
                )}
                {selectedStep.event.screenshotWarning && (
                  <Row
                    label="Shot Warning"
                    value={selectedStep.event.screenshotWarning}
                  />
                )}
              </>
            ) : (
              <>
                <Row label="Level" value={selectedStep.event.level} mono />
                <Row label="Message" value={selectedStep.event.text} mono />
                {selectedStep.event.stack && (
                  <div className="p-2.5">
                    <pre className="rounded border border-rose-500/25 bg-slate-950 p-2 text-[10.5px] font-mono text-rose-200/90 overflow-x-auto whitespace-pre-wrap">
                      {selectedStep.event.stack}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Session Manifest */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 overflow-hidden">
        <div className="px-2.5 py-1.5 border-b border-slate-800 bg-slate-900/60 text-[10.5px] font-bold uppercase tracking-wide text-slate-400">
          Session Manifest
        </div>
        <div className="divide-y divide-slate-800/60">
          <Row label="Title" value={manifest.title} />
          <Row
            label="Session ID"
            value={manifest.sessionId}
            mono
            copyValue={manifest.sessionId}
          />
          <Row label="Archive" value={`${fileName} (${formatBytes(fileSizeBytes)})`} mono />
          <Row label="Schema" value={`v${manifest.schemaVersion}`} mono />
          <Row
            label="Extension"
            value={manifest.extensionVersion ? `v${manifest.extensionVersion}` : '—'}
            mono
          />
          <Row label="Capture Mode" value={manifest.captureMode} mono />
          <Row
            label="Redaction"
            value={manifest.redactionEnabled ? 'Enabled (default)' : 'Disabled'}
          />
          <Row
            label="Started At"
            value={new Date(manifest.startedAt).toLocaleString()}
          />
          <Row
            label="Duration"
            value={formatDuration(manifest.durationMs)}
            mono
          />
          <Row
            label="Initial URL"
            value={manifest.initialUrl}
            mono
            copyValue={manifest.initialUrl}
          />
          {manifest.finalUrl && (
            <Row
              label="Final URL"
              value={manifest.finalUrl}
              mono
              copyValue={manifest.finalUrl}
            />
          )}
          {manifest.viewport && (
            <Row
              label="Viewport"
              value={`${manifest.viewport.width}×${manifest.viewport.height}${
                manifest.viewport.devicePixelRatio
                  ? ` @${manifest.viewport.devicePixelRatio}x`
                  : ''
              }`}
              mono
            />
          )}
          {manifest.userAgent && (
            <Row label="User Agent" value={manifest.userAgent} mono />
          )}
          {manifest.screenshotCapReached && (
            <Row
              label="Screenshot Cap"
              value="Reached (300 screenshots max)"
            />
          )}
        </div>
      </div>

      {/* Counts Summary */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 overflow-hidden">
        <div className="px-2.5 py-1.5 border-b border-slate-800 bg-slate-900/60 text-[10.5px] font-bold uppercase tracking-wide text-slate-400">
          Recorded Counts
        </div>
        <div className="grid grid-cols-5 divide-x divide-slate-800 text-center py-2.5">
          <div>
            <div className="text-sm font-bold text-slate-100 tabular-nums">
              {manifest.counts.actions}
            </div>
            <div className="text-[10px] text-slate-500">Actions</div>
          </div>
          <div>
            <div className="text-sm font-bold text-slate-100 tabular-nums">
              {manifest.counts.network}
            </div>
            <div className="text-[10px] text-slate-500">Network</div>
          </div>
          <div>
            <div className="text-sm font-bold text-slate-100 tabular-nums">
              {manifest.counts.console}
            </div>
            <div className="text-[10px] text-slate-500">Console</div>
          </div>
          <div>
            <div className="text-sm font-bold text-rose-400 tabular-nums">
              {manifest.counts.errors}
            </div>
            <div className="text-[10px] text-slate-500">Errors</div>
          </div>
          <div>
            <div className="text-sm font-bold text-sky-400 tabular-nums">
              {manifest.counts.screenshots}
            </div>
            <div className="text-[10px] text-slate-500">Shots</div>
          </div>
        </div>
      </div>
    </div>
  );
}
