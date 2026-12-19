import type { CaptureMode, SessionManifest } from '@tracesnap/trace-schema';
import { deleteSessionData, listSessionManifests } from '../shared/db';
import type {
  ActiveSessionState,
  BroadcastMessage,
  RuntimeMessage,
  StateResponse,
} from '../shared/messages';
import type {
  PdfScreenshotsPerPage,
  ScreenshotExportFormat,
} from '@tracesnap/screenshot-export';
import { exportScreenshotsOnly, exportSessionZip } from './exporter';

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

const elStatusBadge = $<HTMLSpanElement>('status-badge');
const elStatusText = $<HTMLSpanElement>('status-text');
const elSessionTitle = $<HTMLInputElement>('session-title');
const elElapsed = $<HTMLSpanElement>('elapsed-timer');

const btnStart = $<HTMLButtonElement>('btn-start');
const btnPause = $<HTMLButtonElement>('btn-pause');
const btnResume = $<HTMLButtonElement>('btn-resume');
const btnStop = $<HTMLButtonElement>('btn-stop');
const btnSnapshot = $<HTMLButtonElement>('btn-snapshot');
const btnExport = $<HTMLButtonElement>('btn-export');
const btnExportShots = $<HTMLButtonElement>('btn-export-shots');
const selectShotsFormat = $<HTMLSelectElement>('select-shots-format');
const chkExportOverlay = $<HTMLInputElement>('chk-export-overlay');
const elExportProgress = $<HTMLParagraphElement>('export-progress');
const btnNew = $<HTMLButtonElement>('btn-new');

const elCountTotal = $<HTMLSpanElement>('count-total');
const elCountActions = $<HTMLSpanElement>('count-actions');
const elCountNetwork = $<HTMLSpanElement>('count-network');
const elCountConsole = $<HTMLSpanElement>('count-console');
const elCountErrors = $<HTMLSpanElement>('count-errors');
const elCountScreenshots = $<HTMLSpanElement>('count-screenshots');
const elCapWarning = $<HTMLParagraphElement>('cap-warning');

const toggleRedaction = $<HTMLInputElement>('toggle-redaction');
const toggleAutoCapture = $<HTMLInputElement>('toggle-auto-capture');
const toggleBeforeAfter = $<HTMLInputElement>('toggle-before-after');
const rowBeforeAfter = $<HTMLDivElement>('row-before-after');
const elAutoShotCount = $<HTMLSpanElement>('auto-shot-count');
const btnModeStandard = $<HTMLButtonElement>('mode-standard');
const btnModeDeep = $<HTMLButtonElement>('mode-deep');
const noteStandard = $<HTMLParagraphElement>('mode-standard-note');
const noteDeep = $<HTMLParagraphElement>('mode-deep-note');

const elToast = $<HTMLDivElement>('toast');
const elHistoryList = $<HTMLDivElement>('history-list');
const btnRefreshHistory = $<HTMLButtonElement>('btn-refresh-history');

let currentState: ActiveSessionState | null = null;
let toastTimer: number | null = null;
let lastRenderedSessionId: string | null = null;
let lastShownError: string | null = null;

function showToast(
  message: string,
  kind: 'ok' | 'error' | 'warn' = 'ok',
  timeoutMs = 4500,
): void {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  elToast.textContent = message;
  elToast.className = `toast toast-${kind}`;
  elToast.hidden = false;
  if (timeoutMs > 0) {
    toastTimer = window.setTimeout(() => {
      elToast.hidden = true;
      toastTimer = null;
    }, timeoutMs);
  }
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0
    ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
    : `${pad(mins)}:${pad(secs)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function sendMessage(message: RuntimeMessage): Promise<StateResponse> {
  return (await chrome.runtime.sendMessage(message)) as StateResponse;
}

function updateTimer(): void {
  if (!currentState || !currentState.startedAt) {
    elElapsed.textContent = '00:00';
    return;
  }
  const end =
    currentState.status === 'stopped' && currentState.endedAt
      ? currentState.endedAt
      : currentState.status === 'paused' && currentState.pausedAt
        ? currentState.pausedAt
        : Date.now();
  elElapsed.textContent = formatDuration(
    end - currentState.startedAt - currentState.accumulatedPauseMs,
  );
}

function renderState(state: ActiveSessionState): void {
  currentState = state;

  const statusLabels: Record<ActiveSessionState['status'], string> = {
    idle: 'Idle',
    recording: 'Recording',
    paused: 'Paused',
    stopped: 'Stopped',
  };
  elStatusBadge.className = `status-badge status-${state.status}`;
  elStatusText.textContent = statusLabels[state.status];

  const isIdle = state.status === 'idle';
  const isRecording = state.status === 'recording';
  const isPaused = state.status === 'paused';
  const isStopped = state.status === 'stopped';

  btnStart.hidden = !isIdle;
  btnPause.hidden = !isRecording;
  btnResume.hidden = !isPaused;
  btnStop.hidden = !(isRecording || isPaused);
  btnNew.hidden = !isStopped;

  btnSnapshot.disabled = !isRecording;
  btnExport.disabled = !state.sessionId;
  btnExportShots.disabled = !state.sessionId || state.counts.screenshots === 0;
  elSessionTitle.disabled = isRecording || isPaused;

  if (state.sessionId !== lastRenderedSessionId) {
    lastRenderedSessionId = state.sessionId;
    if (state.title) {
      elSessionTitle.value = state.title;
    } else if (isIdle) {
      elSessionTitle.value = '';
    }
  }

  const { actions, network, console: con, errors, screenshots } = state.counts;
  elCountActions.textContent = String(actions);
  elCountNetwork.textContent = String(network);
  elCountConsole.textContent = String(con);
  elCountErrors.textContent = String(errors);
  elCountScreenshots.textContent = String(screenshots);
  elAutoShotCount.textContent = `${screenshots} ${screenshots === 1 ? 'shot' : 'shots'}`;
  elCountTotal.textContent = `${actions + network + con + screenshots} total`;
  elCapWarning.hidden = !state.screenshotCapReached;

  toggleAutoCapture.checked = state.autoCaptureScreenshots;
  toggleBeforeAfter.checked = state.captureBeforeAfter;
  toggleBeforeAfter.disabled = !state.autoCaptureScreenshots;
  rowBeforeAfter.classList.toggle('disabled', !state.autoCaptureScreenshots);

  toggleRedaction.checked = state.redactionEnabled;
  const isDeep = state.captureMode === 'deep';
  btnModeStandard.classList.toggle('active', !isDeep);
  btnModeDeep.classList.toggle('active', isDeep);
  noteStandard.hidden = isDeep;
  noteDeep.hidden = !isDeep;

  if (state.lastError) {
    if (state.lastError !== lastShownError) {
      lastShownError = state.lastError;
      showToast(state.lastError, 'warn', 7000);
    }
  } else {
    lastShownError = null;
  }

  updateTimer();
}

function renderHistory(manifests: SessionManifest[]): void {
  elHistoryList.replaceChildren();

  if (manifests.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No recorded sessions yet.';
    elHistoryList.appendChild(empty);
    return;
  }

  for (const m of manifests.slice(0, 12)) {
    const item = document.createElement('div');
    item.className = 'history-item';

    const top = document.createElement('div');
    top.className = 'history-top';

    const title = document.createElement('span');
    title.className = 'history-title';
    title.textContent = m.title;
    title.title = m.title;

    const badge = document.createElement('span');
    badge.className = 'history-meta';
    badge.textContent = new Date(m.startedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    top.append(title, badge);

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    meta.textContent = `${m.counts.actions} act · ${m.counts.network} net · ${m.counts.console} log · ${m.counts.screenshots} shots · ${formatDuration(m.durationMs)}`;

    const actions = document.createElement('div');
    actions.className = 'history-actions';

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'btn btn-accent btn-xs';
    exportBtn.textContent = 'Export ZIP';
    exportBtn.addEventListener('click', () => {
      void runExport(m.sessionId, exportBtn);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-xs';
    delBtn.textContent = 'Delete';
    const isActive =
      currentState?.sessionId === m.sessionId &&
      (currentState.status === 'recording' || currentState.status === 'paused');
    delBtn.disabled = isActive;
    delBtn.addEventListener('click', async () => {
      try {
        await deleteSessionData(m.sessionId);
        if (currentState?.sessionId === m.sessionId) {
          const resp = await sendMessage({ type: 'RESET_SESSION' });
          renderState(resp.state);
        }
        await refreshHistory();
        showToast('Session removed from IndexedDB.', 'ok', 2500);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Failed to delete session.',
          'error',
        );
      }
    });

    actions.append(exportBtn, delBtn);
    item.append(top, meta, actions);
    elHistoryList.appendChild(item);
  }
}

async function refreshHistory(): Promise<void> {
  try {
    const manifests = await listSessionManifests();
    renderHistory(manifests);
  } catch {
    // IndexedDB unavailable
  }
}

async function runExport(
  sessionId: string,
  button: HTMLButtonElement,
): Promise<void> {
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Exporting...';
  try {
    // Flush any pending writes/screenshots in background service worker first
    await sendMessage({ type: 'FLUSH_SESSION' });
    const result = await exportSessionZip(sessionId);
    showToast(
      `Exported ${result.fileName} (${formatBytes(result.byteSize)})`,
      'ok',
      5000,
    );
  } catch (err) {
    showToast(
      err instanceof Error ? err.message : 'Export failed.',
      'error',
      6000,
    );
  } finally {
    button.textContent = originalText;
    button.disabled = false;
  }
}

async function handleModeSelect(mode: CaptureMode): Promise<void> {
  const safeMode: CaptureMode = mode === 'deep' ? 'deep' : 'standard';
  const resp = await sendMessage({ type: 'SET_CAPTURE_MODE', mode: safeMode });
  renderState(resp.state);
}

// Wire controls
btnStart.addEventListener('click', async () => {
  const resp = await sendMessage({
    type: 'START_SESSION',
    title: elSessionTitle.value,
  });
  renderState(resp.state);
  if (!resp.ok && resp.error) {
    showToast(resp.error, 'error');
  } else {
    void refreshHistory();
  }
});

btnPause.addEventListener('click', async () => {
  const resp = await sendMessage({ type: 'PAUSE_SESSION' });
  renderState(resp.state);
});

btnResume.addEventListener('click', async () => {
  const resp = await sendMessage({ type: 'RESUME_SESSION' });
  renderState(resp.state);
});

btnStop.addEventListener('click', async () => {
  const resp = await sendMessage({ type: 'STOP_SESSION' });
  renderState(resp.state);
  await refreshHistory();
  showToast('Recording stopped. Ready to export ZIP.', 'ok', 3500);
});

btnNew.addEventListener('click', async () => {
  const resp = await sendMessage({ type: 'RESET_SESSION' });
  renderState(resp.state);
});

btnSnapshot.addEventListener('click', async () => {
  btnSnapshot.disabled = true;
  try {
    const resp = await sendMessage({ type: 'CAPTURE_MANUAL_SCREENSHOT' });
    renderState(resp.state);
    if (resp.ok) {
      showToast('Screenshot captured.', 'ok', 2000);
    } else if (resp.error) {
      showToast(resp.error, 'error');
    }
  } finally {
    btnSnapshot.disabled = currentState?.status !== 'recording';
  }
});

btnExport.addEventListener('click', () => {
  if (!currentState?.sessionId) return;
  void runExport(currentState.sessionId, btnExport);
});

btnExportShots.addEventListener('click', async () => {
  if (!currentState?.sessionId) return;
  const sessionId = currentState.sessionId;
  const rawChoice = selectShotsFormat.value;
  let format: ScreenshotExportFormat = 'zip';
  let pdfPerPage: PdfScreenshotsPerPage = 2;
  if (rawChoice === 'pdf-1') {
    format = 'pdf';
    pdfPerPage = 1;
  } else if (rawChoice === 'pdf-2') {
    format = 'pdf';
    pdfPerPage = 2;
  } else if (rawChoice === 'docx') {
    format = 'docx';
  }

  const originalText = btnExportShots.textContent;
  btnExportShots.disabled = true;
  btnExportShots.textContent = 'Exporting...';
  elExportProgress.hidden = false;
  elExportProgress.textContent = 'Preparing screenshots...';

  try {
    await sendMessage({ type: 'FLUSH_SESSION' });
    const result = await exportScreenshotsOnly(sessionId, format, {
      includeBoundingBox: chkExportOverlay.checked,
      pdfPerPage,
      onProgress: (p) => {
        elExportProgress.textContent = p.phase;
      },
    });
    showToast(
      `Exported ${result.fileName} (${result.screenshotCount} shots · ${formatBytes(result.byteSize)})`,
      'ok',
      5000,
    );
  } catch (err) {
    showToast(
      err instanceof Error ? err.message : 'Screenshots export failed.',
      'error',
      6000,
    );
  } finally {
    elExportProgress.hidden = true;
    btnExportShots.textContent = originalText;
    btnExportShots.disabled =
      !currentState?.sessionId || currentState.counts.screenshots === 0;
  }
});

toggleRedaction.addEventListener('change', async () => {
  const resp = await sendMessage({
    type: 'SET_REDACTION',
    enabled: toggleRedaction.checked,
  });
  renderState(resp.state);
});

toggleAutoCapture.addEventListener('change', async () => {
  const resp = await sendMessage({
    type: 'SET_AUTO_CAPTURE',
    enabled: toggleAutoCapture.checked,
  });
  renderState(resp.state);
});

toggleBeforeAfter.addEventListener('change', async () => {
  const resp = await sendMessage({
    type: 'SET_BEFORE_AFTER',
    enabled: toggleBeforeAfter.checked,
  });
  renderState(resp.state);
});

btnModeStandard.addEventListener('click', () => {
  void handleModeSelect('standard');
});

btnModeDeep.addEventListener('click', () => {
  void handleModeSelect('deep');
});

btnRefreshHistory.addEventListener('click', () => {
  void refreshHistory();
});

// Live updates pushed from background service worker
chrome.runtime.onMessage.addListener((message: BroadcastMessage) => {
  if (message?.type === 'STATE_UPDATED' && message.state) {
    renderState(message.state);
  }
});

// Initial boot
async function init(): Promise<void> {
  const resp = await sendMessage({ type: 'GET_STATE' });
  renderState(resp.state);
  await refreshHistory();
  window.setInterval(updateTimer, 500);
}

void init();
