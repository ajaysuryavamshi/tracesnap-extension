import { Globe, Info, Terminal } from 'lucide-react';
import type { InspectorTab, LoadedTrace, TimelineStep } from '../lib/types';
import { ConsoleTab } from './ConsoleTab';
import { MetadataTab } from './MetadataTab';
import { NetworkTab } from './NetworkTab';

interface InspectorPaneProps {
  trace: LoadedTrace;
  activeTab: InspectorTab;
  selectedStep: TimelineStep | null;
  onChangeTab: (tab: InspectorTab) => void;
  onJumpToTimestamp: (timestamp: number) => void;
}

export function InspectorPane({
  trace,
  activeTab,
  selectedStep,
  onChangeTab,
  onJumpToTimestamp,
}: InspectorPaneProps) {
  const errCount = trace.manifest.counts.errors;
  const failNetCount = trace.network.filter(
    (n) => (n.statusCode ?? 0) >= 400 || Boolean(n.error),
  ).length;

  const tabs: Array<{
    id: InspectorTab;
    label: string;
    icon: JSX.Element;
    badge?: string;
    badgeTone?: 'rose' | 'neutral';
  }> = [
    {
      id: 'network',
      label: 'Network',
      icon: <Globe className="h-3.5 w-3.5" />,
      badge:
        failNetCount > 0
          ? `${trace.network.length} · ${failNetCount}!`
          : String(trace.network.length),
      badgeTone: failNetCount > 0 ? 'rose' : 'neutral',
    },
    {
      id: 'console',
      label: 'Console',
      icon: <Terminal className="h-3.5 w-3.5" />,
      badge:
        errCount > 0
          ? `${trace.console.length} · ${errCount}!`
          : String(trace.console.length),
      badgeTone: errCount > 0 ? 'rose' : 'neutral',
    },
    {
      id: 'metadata',
      label: 'Metadata',
      icon: <Info className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <section className="flex flex-col h-full min-h-0 border-l border-slate-800 bg-slate-900/50">
      <div className="h-10 shrink-0 border-b border-slate-800 px-1.5 flex items-center gap-1 bg-slate-900/80">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                active
                  ? 'bg-slate-800 text-slate-100 shadow-inner'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`rounded-full px-1.5 py-px text-[9.5px] font-semibold tabular-nums ${
                    tab.badgeTone === 'rose'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-slate-700/70 text-slate-300'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0">
        {activeTab === 'network' && (
          <NetworkTab
            events={trace.network}
            onJumpToTimestamp={onJumpToTimestamp}
          />
        )}
        {activeTab === 'console' && (
          <ConsoleTab
            events={trace.console}
            onJumpToTimestamp={onJumpToTimestamp}
          />
        )}
        {activeTab === 'metadata' && (
          <MetadataTab
            manifest={trace.manifest}
            fileName={trace.fileName}
            fileSizeBytes={trace.fileSizeBytes}
            selectedStep={selectedStep}
          />
        )}
      </div>
    </section>
  );
}
