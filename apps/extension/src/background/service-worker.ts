import {
  TRACE_SCHEMA_VERSION,
  extractCorrelationHeaders,
  redactHeaders,
  redactObject,
  redactStringSecrets,
  redactUrl,
  type ActionEvent,
  type CaptureMode,
  type ConsoleEvent,
  type NetworkEvent,
  type ScreenshotMeta,
  type SessionManifest,
  type Viewport,
} from '@tracesnap/trace-schema';
import {
  SCREENSHOT_CLICK_SETTLE_MS,
  SPA_NAV_DEDUPE_MS,
  STORAGE_KEY_PREFERENCES,
  STORAGE_KEY_SESSION_STATE,
} from '../shared/constants';
import {
  getSessionManifest,
  getSessionNetwork,
  patchActionEvent,
  patchConsoleEvent,
  saveActionEvent,
  saveConsoleEvent,
  saveNetworkEvent,
  saveSessionManifest,
} from '../shared/db';
import {
  createIdleSessionState,
  type ActiveSessionState,
  type BroadcastMessage,
  type ContentActionPayload,
  type ContentConsolePayload,
  type ContentNavigationPayload,
  type ContentStatusResponse,
  type ExtensionPreferences,
  type RuntimeMessage,
  type StateResponse,
} from '../shared/messages';
import { DeepModeDebugger, type CapturedBodyPair } from './debugger';
import { ScreenshotCapturer } from './screenshot';

interface InFlightNetwork {
  id: string;
  requestId: string;
  method: string;
  rawUrl: string;
  resourceType?: string;
  initiator?: string;
  startTime: number;
  headersReceivedTime?: number;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  statusCode?: number;
  statusLine?: string;
  fromCache?: boolean;
  error?: string;
}

const DEFAULT_PREFS: ExtensionPreferences = {
  redactionEnabled: true,
  captureMode: 'standard',
  autoCaptureScreenshots: true,
  captureBeforeAfter: false,
};

let prefs: ExtensionPreferences = { ...DEFAULT_PREFS };
let state: ActiveSessionState = createIdleSessionState(DEFAULT_PREFS);
let lastSpaNavKey = '';
let lastSpaNavAt = 0;
let screenshotsMeta: ScreenshotMeta[] = [];
let sessionViewport: Viewport | undefined;
let sessionUserAgent: string | undefined;
let initialized = false;
let initPromise: Promise<void> | null = null;

const inFlightNetwork = new Map<string, InFlightNetwork>();
const recentNetworkByUrlMethod = new Map<string, NetworkEvent[]>();
const pendingWrites = new Set<Promise<void>>();

function trackWrite(promise: Promise<void>): void {
  const safe = promise.catch(() => undefined);
  pendingWrites.add(safe);
  safe.finally(() => {
    pendingWrites.delete(safe);
  });
}

function isHttpUrl(url: string | undefined): boolean {
  return Boolean(url && (url.startsWith('http://') || url.startsWith('https://')));
}

function headersArrayToMap(
  headers?: chrome.webRequest.HttpHeader[],
): Record<string, string> {
  const map: Record<string, string> = {};
  if (!headers) return map;
  for (const h of headers) {
    if (!h.name) continue;
    const value = h.value ?? '';
    if (map[h.name]) {
      map[h.name] = `${map[h.name]}; ${value}`;
    } else {
      map[h.name] = value;
    }
  }
  return map;
}

function getRelativeMs(timestamp: number): number {
  if (!state.startedAt) return 0;
  return Math.max(0, Math.round(timestamp - state.startedAt - state.accumulatedPauseMs));
}

function computeDurationMs(): number {
  if (!state.startedAt) return 0;
  const end =
    state.status === 'stopped' && state.endedAt
      ? state.endedAt
      : state.status === 'paused' && state.pausedAt
        ? state.pausedAt
        : Date.now();
  return Math.max(0, Math.round(end - state.startedAt - state.accumulatedPauseMs));
}

function buildManifestSnapshot(): SessionManifest | null {
  if (!state.sessionId || !state.startedAt) return null;
  const extVersion = chrome.runtime.getManifest().version;
  return {
    schemaVersion: TRACE_SCHEMA_VERSION,
    sessionId: state.sessionId,
    title: state.title || `Trace ${new Date(state.startedAt).toISOString()}`,
    status: state.status,
    captureMode: state.captureMode,
    redactionEnabled: state.redactionEnabled,
    startedAt: state.startedAt,
    endedAt: state.endedAt ?? undefined,
    durationMs: computeDurationMs(),
    initialUrl: state.redactionEnabled
      ? redactUrl(state.initialUrl)
      : state.initialUrl,
    finalUrl: state.finalUrl
      ? state.redactionEnabled
        ? redactUrl(state.finalUrl)
        : state.finalUrl
      : undefined,
    tabId: state.tabId ?? undefined,
    userAgent: sessionUserAgent,
    viewport: sessionViewport,
    extensionVersion: extVersion,
    counts: { ...state.counts },
    screenshots: [...screenshotsMeta],
    screenshotCapReached: state.screenshotCapReached || undefined,
  };
}

let persistStateTimer: ReturnType<typeof setTimeout> | null = null;

function persistLightweightState(immediate = false): void {
  const flush = () => {
    persistStateTimer = null;
    // Only tiny control state goes into chrome.storage.session — never screenshots or payloads.
    chrome.storage.session
      .set({ [STORAGE_KEY_SESSION_STATE]: state })
      .catch(() => undefined);
    const manifest = buildManifestSnapshot();
    if (manifest) {
      trackWrite(saveSessionManifest(manifest));
    }
  };

  if (immediate) {
    if (persistStateTimer !== null) {
      clearTimeout(persistStateTimer);
      persistStateTimer = null;
    }
    flush();
    return;
  }

  if (persistStateTimer === null) {
    persistStateTimer = setTimeout(flush, 150);
  }
}

function broadcastState(): void {
  const msg: BroadcastMessage = {
    type: 'STATE_UPDATED',
    state: { ...state, counts: { ...state.counts } },
  };
  chrome.runtime.sendMessage(msg).catch(() => undefined);

  if (state.tabId !== null) {
    chrome.tabs.sendMessage(state.tabId, msg).catch(() => undefined);
  }
}

function notifyStateChange(immediatePersist = false): void {
  persistLightweightState(immediatePersist);
  broadcastState();
}

const capturer = new ScreenshotCapturer({
  getCurrentCount: () => screenshotsMeta.length,
  isSessionActive: (sessionId) =>
    state.status === 'recording' && state.sessionId === sessionId,
  onCaptured: (meta, req) => {
    if (!state.sessionId) return;
    screenshotsMeta.push(meta);
    state.counts.screenshots = screenshotsMeta.length;
    if (state.lastError?.startsWith('Screenshot capture failed:')) {
      state.lastError = undefined;
    }

    // Link screenshot directly onto its originating ActionEvent or ConsoleEvent
    if (req.eventId && req.eventKind === 'action') {
      const patch =
        req.slot === 'before'
          ? { beforeScreenshotId: meta.id }
          : { screenshotId: meta.id };
      trackWrite(patchActionEvent(req.eventId, patch));
    } else if (req.eventId && req.eventKind === 'console') {
      trackWrite(patchConsoleEvent(req.eventId, { screenshotId: meta.id }));
    }

    notifyStateChange(true);
  },
  onFailed: (req, message, showToast) => {
    if (req.eventId && req.eventKind === 'action') {
      trackWrite(patchActionEvent(req.eventId, { screenshotWarning: message }));
    } else if (req.eventId && req.eventKind === 'console') {
      trackWrite(patchConsoleEvent(req.eventId, { screenshotWarning: message }));
    }
    if (showToast) {
      state.lastError = `Screenshot capture failed: ${message}`;
      notifyStateChange(true);
    }
  },
  onCapReached: () => {
    if (!state.screenshotCapReached) {
      state.screenshotCapReached = true;
      notifyStateChange(true);
    }
  },
});

async function attachBodyToNetworkEvent(
  _cdpRequestId: string,
  pair: CapturedBodyPair,
): Promise<void> {
  if (!state.sessionId) return;
  const cleanUrl = state.redactionEnabled ? redactUrl(pair.url) : pair.url;
  const key = `${pair.method.toUpperCase()} ${cleanUrl}`;
  const candidates = recentNetworkByUrlMethod.get(key);
  let target = candidates?.pop();

  if (!target) {
    // Fallback lookup in IndexedDB for late-arriving CDP bodies
    const all = await getSessionNetwork(state.sessionId);
    for (let i = all.length - 1; i >= 0; i--) {
      const ev = all[i];
      if (
        ev &&
        ev.method.toUpperCase() === pair.method.toUpperCase() &&
        ev.url === cleanUrl &&
        !ev.responseBody &&
        !ev.requestBody
      ) {
        target = ev;
        break;
      }
    }
  }

  if (!target) return;

  const updated: NetworkEvent = {
    ...target,
    requestBody: pair.requestBody ?? target.requestBody,
    responseBody: pair.responseBody ?? target.responseBody,
    redacted:
      Boolean(target.redacted) ||
      Boolean(pair.requestBody?.redacted) ||
      Boolean(pair.responseBody?.redacted),
  };

  await saveNetworkEvent(updated);
}

const deepDebugger = new DeepModeDebugger(
  () => state.redactionEnabled,
  (cdpRequestId, pair) => {
    trackWrite(attachBodyToNetworkEvent(cdpRequestId, pair));
  },
  (reason) => {
    state.debuggerAttached = false;
    if (reason === 'canceled_by_user' && state.captureMode === 'deep') {
      state.lastError =
        'Deep Mode debugger bar was dismissed. Continuing in Standard Mode.';
    }
    notifyStateChange(true);
  },
);

async function ensureInitialized(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const storedPrefs = await chrome.storage.local.get(STORAGE_KEY_PREFERENCES);
      const rawPrefs = storedPrefs[STORAGE_KEY_PREFERENCES] as
        | Partial<ExtensionPreferences>
        | undefined;
      prefs = {
        redactionEnabled:
          typeof rawPrefs?.redactionEnabled === 'boolean'
            ? rawPrefs.redactionEnabled
            : true,
        captureMode: rawPrefs?.captureMode === 'deep' ? 'deep' : 'standard',
        autoCaptureScreenshots:
          typeof rawPrefs?.autoCaptureScreenshots === 'boolean'
            ? rawPrefs.autoCaptureScreenshots
            : true,
        captureBeforeAfter: Boolean(rawPrefs?.captureBeforeAfter),
      };

      const storedState = await chrome.storage.session.get(
        STORAGE_KEY_SESSION_STATE,
      );
      const saved = storedState[STORAGE_KEY_SESSION_STATE] as
        | ActiveSessionState
        | undefined;
      if (saved && saved.sessionId) {
        state = saved;
        const manifest = await getSessionManifest(saved.sessionId);
        if (manifest) {
          screenshotsMeta = [...manifest.screenshots];
          sessionViewport = manifest.viewport;
          sessionUserAgent = manifest.userAgent;
        }
      } else {
        state = createIdleSessionState(prefs);
      }
    } catch {
      state = createIdleSessionState(prefs);
    } finally {
      initialized = true;
    }
  })();

  return initPromise;
}

async function ensureContentScriptsInjected(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['page-hook.js'],
      world: 'MAIN',
    });
  } catch {
    // Restricted page or already injected
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  } catch {
    // Restricted page or already injected
  }
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const focused = await chrome.tabs.query({
    active: true,
    windowType: 'normal',
    lastFocusedWindow: true,
  });
  if (focused[0]) return focused[0];
  const anyNormal = await chrome.tabs.query({
    active: true,
    windowType: 'normal',
  });
  return anyNormal[0];
}

function finalizeNetworkEntry(entry: InFlightNetwork): void {
  if (!state.sessionId || state.status !== 'recording') return;

  const endTime = Date.now();
  const redactOpts = { enabled: state.redactionEnabled };
  const cleanUrl = redactUrl(entry.rawUrl, redactOpts);
  const redactedReqHeaders = redactHeaders(entry.requestHeaders, redactOpts);
  const redactedResHeaders = redactHeaders(entry.responseHeaders, redactOpts);
  const correlationHeaders = extractCorrelationHeaders(
    entry.requestHeaders,
    entry.responseHeaders,
  );

  const event: NetworkEvent = {
    id: entry.id,
    sessionId: state.sessionId,
    kind: 'network',
    requestId: entry.requestId,
    timestamp: entry.startTime,
    relativeMs: getRelativeMs(entry.startTime),
    method: entry.method,
    url: cleanUrl,
    resourceType: entry.resourceType,
    statusCode: entry.statusCode,
    statusLine: entry.statusLine,
    fromCache: entry.fromCache,
    error: entry.error,
    initiator: entry.initiator
      ? redactUrl(entry.initiator, redactOpts)
      : undefined,
    requestHeaders: redactedReqHeaders,
    responseHeaders: redactedResHeaders,
    correlationHeaders,
    timing: {
      startTime: entry.startTime,
      headersReceivedTime: entry.headersReceivedTime,
      endTime,
      durationMs: Math.max(0, Math.round(endTime - entry.startTime)),
    },
    redacted: state.redactionEnabled,
  };

  state.counts.network += 1;
  if (entry.error || (entry.statusCode !== undefined && entry.statusCode >= 400)) {
    // Track network errors in console? Keep errors counter focused on console/page errors
    // while Inspector filters failed network requests by status >= 400.
  }

  const cacheKey = `${event.method.toUpperCase()} ${event.url}`;
  const bucket = recentNetworkByUrlMethod.get(cacheKey) ?? [];
  bucket.push(event);
  if (bucket.length > 5) bucket.shift();
  recentNetworkByUrlMethod.set(cacheKey, bucket);

  trackWrite(saveNetworkEvent(event));
  notifyStateChange();
}

function recordNavigationAction(
  type: 'navigation' | 'spa_navigation',
  url: string,
  navigationType?: string,
  timestamp = Date.now(),
): void {
  if (!state.sessionId || state.status !== 'recording') return;

  const fromUrl = state.finalUrl || state.initialUrl;
  const cleanUrl = redactUrl(url, { enabled: state.redactionEnabled });
  const cleanFrom = fromUrl
    ? redactUrl(fromUrl, { enabled: state.redactionEnabled })
    : undefined;

  if (type === 'spa_navigation') {
    const now = Date.now();
    if (lastSpaNavKey === cleanUrl && now - lastSpaNavAt < SPA_NAV_DEDUPE_MS) {
      return;
    }
    lastSpaNavKey = cleanUrl;
    lastSpaNavAt = now;
  }

  state.finalUrl = url;

  const actionId = `act-${crypto.randomUUID().slice(0, 12)}`;
  const event: ActionEvent = {
    id: actionId,
    sessionId: state.sessionId,
    kind: 'action',
    type,
    timestamp,
    relativeMs: getRelativeMs(timestamp),
    url: cleanUrl,
    fromUrl: cleanFrom,
    toUrl: cleanUrl,
    navigationType,
    redacted: state.redactionEnabled,
  };

  state.counts.actions += 1;
  trackWrite(saveActionEvent(event));
  notifyStateChange();

  if (state.autoCaptureScreenshots && state.windowId !== null) {
    capturer.enqueue({
      sessionId: state.sessionId,
      windowId: state.windowId,
      tabId: state.tabId ?? undefined,
      trigger: 'navigation',
      relativeMs: event.relativeMs,
      eventId: actionId,
      eventKind: 'action',
      slot: 'after',
      url: cleanUrl,
      settleMs: 120,
    });
  }
}

async function handleStartSession(title?: string): Promise<StateResponse> {
  await ensureInitialized();

  const tab = await getActiveTab();
  if (!tab || tab.id === undefined || tab.windowId === undefined) {
    return {
      ok: false,
      state,
      error: 'No active browser tab found to record.',
    };
  }

  if (deepDebugger.isAttached) {
    await deepDebugger.detach();
  }
  capturer.reset();
  inFlightNetwork.clear();
  recentNetworkByUrlMethod.clear();
  screenshotsMeta = [];
  sessionViewport = undefined;
  sessionUserAgent = undefined;

  const now = Date.now();
  const sessionId = `trace-${new Date(now)
    .toISOString()
    .replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 6)}`;
  const url = tab.url ?? '';

  lastSpaNavKey = '';
  lastSpaNavAt = 0;

  state = {
    status: 'recording',
    sessionId,
    title:
      title?.trim() ||
      tab.title?.trim() ||
      `Session ${new Date(now).toLocaleTimeString()}`,
    tabId: tab.id,
    windowId: tab.windowId,
    startedAt: now,
    endedAt: null,
    pausedAt: null,
    accumulatedPauseMs: 0,
    initialUrl: url,
    finalUrl: url,
    captureMode: prefs.captureMode,
    redactionEnabled: prefs.redactionEnabled,
    autoCaptureScreenshots: prefs.autoCaptureScreenshots,
    captureBeforeAfter: prefs.captureBeforeAfter,
    debuggerAttached: false,
    screenshotCapReached: false,
    counts: {
      actions: 0,
      network: 0,
      console: 0,
      errors: 0,
      screenshots: 0,
    },
    lastError: undefined,
  };

  if (isHttpUrl(url)) {
    await ensureContentScriptsInjected(tab.id);
  }

  if (state.captureMode === 'deep') {
    const attached = await deepDebugger.attach(tab.id);
    state.debuggerAttached = attached;
    if (!attached) {
      state.lastError =
        'Unable to attach debugger for Deep Mode (tab may be restricted or another debugger is attached). Recording in Standard Mode.';
    }
  }

  notifyStateChange(true);

  if (state.autoCaptureScreenshots && isHttpUrl(url)) {
    capturer.enqueue({
      sessionId,
      windowId: tab.windowId,
      tabId: tab.id,
      trigger: 'session_start',
      relativeMs: 0,
      url: redactUrl(url, { enabled: state.redactionEnabled }),
      settleMs: 0,
    });
  }

  return { ok: true, state };
}

async function handlePauseSession(): Promise<StateResponse> {
  await ensureInitialized();
  if (state.status !== 'recording') {
    return { ok: true, state };
  }
  state.status = 'paused';
  state.pausedAt = Date.now();
  await deepDebugger.detach();
  state.debuggerAttached = false;
  await capturer.flush();
  notifyStateChange(true);
  return { ok: true, state };
}

async function handleResumeSession(): Promise<StateResponse> {
  await ensureInitialized();
  if (state.status !== 'paused' || !state.sessionId) {
    return { ok: true, state };
  }
  if (state.pausedAt) {
    state.accumulatedPauseMs += Date.now() - state.pausedAt;
  }
  state.pausedAt = null;
  state.status = 'recording';
  state.lastError = undefined;

  if (state.captureMode === 'deep' && state.tabId !== null) {
    state.debuggerAttached = await deepDebugger.attach(state.tabId);
  }

  notifyStateChange(true);
  return { ok: true, state };
}

async function handleStopSession(): Promise<StateResponse> {
  await ensureInitialized();
  if (state.status !== 'recording' && state.status !== 'paused') {
    return { ok: true, state };
  }
  if (state.status === 'paused' && state.pausedAt) {
    state.accumulatedPauseMs += Date.now() - state.pausedAt;
    state.pausedAt = null;
  }
  state.status = 'stopped';
  state.endedAt = Date.now();
  await deepDebugger.detach();
  state.debuggerAttached = false;
  await capturer.flush();
  await Promise.allSettled(Array.from(pendingWrites));
  inFlightNetwork.clear();
  notifyStateChange(true);
  return { ok: true, state };
}

async function handleResetSession(): Promise<StateResponse> {
  await ensureInitialized();
  await deepDebugger.detach();
  await capturer.flush();
  inFlightNetwork.clear();
  recentNetworkByUrlMethod.clear();
  screenshotsMeta = [];
  sessionViewport = undefined;
  sessionUserAgent = undefined;
  state = createIdleSessionState(prefs);
  notifyStateChange(true);
  return { ok: true, state };
}

async function handleSetRedaction(enabled: boolean): Promise<StateResponse> {
  await ensureInitialized();
  prefs.redactionEnabled = enabled;
  state.redactionEnabled = enabled;
  await chrome.storage.local.set({ [STORAGE_KEY_PREFERENCES]: prefs });
  notifyStateChange(true);
  return { ok: true, state };
}

async function handleSetCaptureMode(mode: CaptureMode): Promise<StateResponse> {
  await ensureInitialized();
  prefs.captureMode = mode;
  state.captureMode = mode;
  state.lastError = undefined;
  await chrome.storage.local.set({ [STORAGE_KEY_PREFERENCES]: prefs });

  if (mode === 'deep' && state.status === 'recording' && state.tabId !== null) {
    const attached = await deepDebugger.attach(state.tabId);
    state.debuggerAttached = attached;
    if (!attached) {
      state.lastError =
        'Unable to attach debugger (tab may be restricted or another debugger is already attached).';
    }
  } else if (mode === 'standard' && deepDebugger.isAttached) {
    await deepDebugger.detach();
    state.debuggerAttached = false;
  }

  notifyStateChange(true);
  return { ok: true, state };
}

async function handleSetAutoCapture(enabled: boolean): Promise<StateResponse> {
  await ensureInitialized();
  prefs.autoCaptureScreenshots = enabled;
  state.autoCaptureScreenshots = enabled;
  await chrome.storage.local.set({ [STORAGE_KEY_PREFERENCES]: prefs });
  notifyStateChange(true);
  return { ok: true, state };
}

async function handleSetBeforeAfter(enabled: boolean): Promise<StateResponse> {
  await ensureInitialized();
  prefs.captureBeforeAfter = enabled;
  state.captureBeforeAfter = enabled;
  await chrome.storage.local.set({ [STORAGE_KEY_PREFERENCES]: prefs });
  notifyStateChange(true);
  return { ok: true, state };
}

function handleContentNavigation(
  payload: ContentNavigationPayload,
  sender: chrome.runtime.MessageSender,
): void {
  if (
    state.status !== 'recording' ||
    !state.sessionId ||
    sender.tab?.id !== state.tabId
  ) {
    return;
  }
  recordNavigationAction(
    'spa_navigation',
    payload.toUrl,
    payload.navigationType,
    payload.timestamp,
  );
}

function handleContentAction(
  payload: ContentActionPayload,
  sender: chrome.runtime.MessageSender,
): void {
  if (
    state.status !== 'recording' ||
    !state.sessionId ||
    sender.tab?.id !== state.tabId
  ) {
    return;
  }

  const redactOpts = { enabled: state.redactionEnabled };
  const cleanUrl = redactUrl(payload.url, redactOpts);
  const actionId = `act-${crypto.randomUUID().slice(0, 12)}`;
  const relativeMs = getRelativeMs(payload.timestamp);

  const event: ActionEvent = {
    id: actionId,
    sessionId: state.sessionId,
    kind: 'action',
    type: payload.type,
    timestamp: payload.timestamp,
    relativeMs,
    url: cleanUrl,
    pageTitle: payload.pageTitle,
    selector: payload.selector,
    value:
      payload.value !== undefined && !payload.redacted && state.redactionEnabled
        ? redactStringSecrets(payload.value, redactOpts)
        : payload.value,
    redacted: payload.redacted ?? false,
    coordinates: payload.coordinates,
    boundingBox: payload.boundingBox,
    meta: payload.meta,
  };

  state.finalUrl = payload.url;
  state.counts.actions += 1;
  trackWrite(saveActionEvent(event));
  notifyStateChange();

  if (state.autoCaptureScreenshots && state.windowId !== null) {
    if (payload.type === 'click') {
      if (state.captureBeforeAfter) {
        capturer.enqueue({
          sessionId: state.sessionId,
          windowId: state.windowId,
          tabId: state.tabId ?? undefined,
          trigger: 'click_before',
          relativeMs,
          eventId: actionId,
          eventKind: 'action',
          slot: 'before',
          url: cleanUrl,
          settleMs: 0,
          front: true,
        });
      }
      capturer.enqueue({
        sessionId: state.sessionId,
        windowId: state.windowId,
        tabId: state.tabId ?? undefined,
        trigger: 'click',
        relativeMs,
        eventId: actionId,
        eventKind: 'action',
        slot: 'after',
        url: cleanUrl,
        settleMs: SCREENSHOT_CLICK_SETTLE_MS,
      });
    } else if (
      payload.type === 'submit' ||
      payload.type === 'change' ||
      payload.type === 'blur' ||
      payload.type === 'input'
    ) {
      capturer.enqueue({
        sessionId: state.sessionId,
        windowId: state.windowId,
        tabId: state.tabId ?? undefined,
        trigger: payload.type,
        relativeMs,
        eventId: actionId,
        eventKind: 'action',
        slot: 'after',
        url: cleanUrl,
        settleMs: 120,
      });
    }
  }
}

function handleContentConsole(
  payload: ContentConsolePayload,
  sender: chrome.runtime.MessageSender,
): void {
  try {
    if (
      state.status !== 'recording' ||
      !state.sessionId ||
      sender.tab?.id !== state.tabId
    ) {
      return;
    }

    const redactOpts = { enabled: state.redactionEnabled };
    const cleanUrl = redactUrl(payload.url, redactOpts);
    const cleanText = redactStringSecrets(payload.text, redactOpts);
    const cleanStack = payload.stack
      ? redactStringSecrets(payload.stack, redactOpts)
      : undefined;
    const cleanArgs = payload.args
      ? (redactObject(payload.args, redactOpts) as unknown[])
      : undefined;

    // Defensively derive sourceHost / isThirdPartyOrigin if content script omitted them
    let sourceHost = payload.sourceHost;
    let isThirdPartyOrigin = payload.isThirdPartyOrigin;
    if (!sourceHost && payload.source?.url) {
      try {
        const srcHost = new URL(payload.source.url).host;
        const pageHost = new URL(payload.url).host;
        if (srcHost) {
          sourceHost = srcHost;
          if (isThirdPartyOrigin === undefined && pageHost) {
            isThirdPartyOrigin =
              srcHost.toLowerCase() !== pageHost.toLowerCase();
          }
        }
      } catch {
        // Leave undefined when URL cannot be parsed
      }
    }

    const isError =
      payload.level === 'error' ||
      payload.level === 'pageerror' ||
      payload.level === 'unhandledrejection';

    const eventId = `con-${crypto.randomUUID().slice(0, 12)}`;
    const relativeMs = getRelativeMs(payload.timestamp);

    const event: ConsoleEvent = {
      id: eventId,
      sessionId: state.sessionId,
      kind: 'console',
      level: payload.level,
      timestamp: payload.timestamp,
      relativeMs,
      url: cleanUrl,
      text: cleanText,
      args: cleanArgs,
      stack: cleanStack,
      source: payload.source,
      sourceHost,
      isThirdPartyOrigin,
      redacted: state.redactionEnabled,
    };

    state.counts.console += 1;
    if (isError) {
      state.counts.errors += 1;
    }

    trackWrite(saveConsoleEvent(event));
    notifyStateChange();

    if (isError && state.autoCaptureScreenshots && state.windowId !== null) {
      capturer.enqueue({
        sessionId: state.sessionId,
        windowId: state.windowId,
        tabId: state.tabId ?? undefined,
        trigger: 'error',
        relativeMs,
        eventId,
        eventKind: 'console',
        slot: 'after',
        url: cleanUrl,
        settleMs: 0,
      });
    }
  } catch {
    // Strictly isolate forwarded page logs — never surface via chrome.runtime error paths
  }
}

// Configure Side Panel to open when user clicks the extension icon
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => undefined);
}

// Message Router
chrome.runtime.onMessage.addListener(
  (message: RuntimeMessage, sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }

    switch (message.type) {
      case 'GET_STATE': {
        ensureInitialized().then(() => {
          sendResponse({ ok: true, state } satisfies StateResponse);
        });
        return true;
      }
      case 'START_SESSION': {
        handleStartSession(message.title).then(sendResponse);
        return true;
      }
      case 'PAUSE_SESSION': {
        handlePauseSession().then(sendResponse);
        return true;
      }
      case 'RESUME_SESSION': {
        handleResumeSession().then(sendResponse);
        return true;
      }
      case 'STOP_SESSION': {
        handleStopSession().then(sendResponse);
        return true;
      }
      case 'RESET_SESSION': {
        handleResetSession().then(sendResponse);
        return true;
      }
      case 'FLUSH_SESSION': {
        (async () => {
          await ensureInitialized();
          await capturer.flush();
          await Promise.allSettled(Array.from(pendingWrites));
          persistLightweightState(true);
          await Promise.allSettled(Array.from(pendingWrites));
          sendResponse({ ok: true, state } satisfies StateResponse);
        })();
        return true;
      }
      case 'SET_REDACTION': {
        handleSetRedaction(message.enabled).then(sendResponse);
        return true;
      }
      case 'SET_CAPTURE_MODE': {
        handleSetCaptureMode(message.mode).then(sendResponse);
        return true;
      }
      case 'SET_AUTO_CAPTURE': {
        handleSetAutoCapture(message.enabled).then(sendResponse);
        return true;
      }
      case 'SET_BEFORE_AFTER': {
        handleSetBeforeAfter(message.enabled).then(sendResponse);
        return true;
      }
      case 'CAPTURE_MANUAL_SCREENSHOT': {
        (async () => {
          await ensureInitialized();
          if (
            state.status !== 'recording' ||
            !state.sessionId ||
            state.windowId === null
          ) {
            sendResponse({ ok: false, state, error: 'Not currently recording.' });
            return;
          }
          const outcome = await capturer.captureNow({
            sessionId: state.sessionId,
            windowId: state.windowId,
            tabId: state.tabId ?? undefined,
            trigger: 'manual',
            relativeMs: getRelativeMs(Date.now()),
            url: redactUrl(state.finalUrl || state.initialUrl, {
              enabled: state.redactionEnabled,
            }),
            front: true,
          });
          if (!outcome.meta) {
            sendResponse({
              ok: false,
              state,
              error: outcome.error ?? 'Failed to capture screenshot.',
            } satisfies StateResponse);
            return;
          }
          sendResponse({ ok: true, state } satisfies StateResponse);
        })();
        return true;
      }
      case 'CONTENT_GET_STATUS': {
        ensureInitialized().then(() => {
          const isTargetTab =
            sender.tab?.id !== undefined && sender.tab.id === state.tabId;
          sendResponse({
            recording: state.status === 'recording' && isTargetTab,
            redactionEnabled: state.redactionEnabled,
            sessionId: isTargetTab ? state.sessionId : null,
          } satisfies ContentStatusResponse);
        });
        return true;
      }
      case 'CONTENT_ACTION': {
        ensureInitialized().then(() => handleContentAction(message.payload, sender));
        return false;
      }
      case 'CONTENT_NAVIGATION': {
        ensureInitialized().then(() =>
          handleContentNavigation(message.payload, sender),
        );
        return false;
      }
      case 'CONTENT_CONSOLE': {
        ensureInitialized().then(() => handleContentConsole(message.payload, sender));
        return false;
      }
      case 'CONTENT_VIEWPORT': {
        ensureInitialized().then(() => {
          if (sender.tab?.id === state.tabId) {
            sessionViewport = message.viewport;
            sessionUserAgent = message.userAgent;
            persistLightweightState();
          }
        });
        return false;
      }
      default:
        return false;
    }
  },
);

// WebNavigation Listeners (authoritative navigations + SPA history state updates)
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) return;
  ensureInitialized().then(() => {
    if (state.status !== 'recording' || details.tabId !== state.tabId) return;
    recordNavigationAction(
      'navigation',
      details.url,
      details.transitionType,
      Math.round(details.timeStamp),
    );
  });
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId !== 0) return;
  ensureInitialized().then(() => {
    if (state.status !== 'recording' || details.tabId !== state.tabId) return;
    recordNavigationAction(
      'spa_navigation',
      details.url,
      'history_state',
      Math.round(details.timeStamp),
    );
  });
});

chrome.webNavigation.onCompleted.addListener((details) => {
  if (details.frameId !== 0) return;
  ensureInitialized().then(() => {
    if (
      state.status !== 'recording' ||
      !state.sessionId ||
      details.tabId !== state.tabId ||
      state.windowId === null
    ) {
      return;
    }
    if (!state.autoCaptureScreenshots) return;
    capturer.enqueue({
      sessionId: state.sessionId,
      windowId: state.windowId,
      tabId: state.tabId ?? undefined,
      trigger: 'navigation',
      relativeMs: getRelativeMs(Date.now()),
      url: redactUrl(details.url, { enabled: state.redactionEnabled }),
      settleMs: 120,
    });
  });
});

// WebRequest Listeners (read-only metadata + correlation headers)
const WEB_REQUEST_FILTER: chrome.webRequest.RequestFilter = {
  urls: ['http://*/*', 'https://*/*'],
};

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (state.status !== 'recording' || details.tabId !== state.tabId) return;
    inFlightNetwork.set(details.requestId, {
      id: `net-${crypto.randomUUID().slice(0, 12)}`,
      requestId: details.requestId,
      method: details.method,
      rawUrl: details.url,
      resourceType: details.type,
      initiator: details.initiator,
      startTime: Math.round(details.timeStamp),
      requestHeaders: {},
      responseHeaders: {},
    });
  },
  WEB_REQUEST_FILTER,
);

chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    const entry = inFlightNetwork.get(details.requestId);
    if (!entry) return;
    entry.requestHeaders = headersArrayToMap(details.requestHeaders);
  },
  WEB_REQUEST_FILTER,
  ['requestHeaders', 'extraHeaders'],
);

chrome.webRequest.onResponseStarted.addListener(
  (details) => {
    const entry = inFlightNetwork.get(details.requestId);
    if (!entry) return;
    entry.headersReceivedTime = Math.round(details.timeStamp);
    entry.statusCode = details.statusCode;
    entry.statusLine = details.statusLine;
    entry.responseHeaders = headersArrayToMap(details.responseHeaders);
    entry.fromCache = details.fromCache;
  },
  WEB_REQUEST_FILTER,
  ['responseHeaders', 'extraHeaders'],
);

chrome.webRequest.onCompleted.addListener(
  (details) => {
    const entry = inFlightNetwork.get(details.requestId);
    if (!entry) return;
    inFlightNetwork.delete(details.requestId);
    entry.statusCode = details.statusCode;
    entry.statusLine = details.statusLine;
    entry.fromCache = details.fromCache;
    if (details.responseHeaders) {
      entry.responseHeaders = headersArrayToMap(details.responseHeaders);
    }
    finalizeNetworkEntry(entry);
  },
  WEB_REQUEST_FILTER,
  ['responseHeaders', 'extraHeaders'],
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    const entry = inFlightNetwork.get(details.requestId);
    if (!entry) return;
    inFlightNetwork.delete(details.requestId);
    entry.error = details.error;
    finalizeNetworkEntry(entry);
  },
  WEB_REQUEST_FILTER,
);

// Stop cleanly if the recorded tab closes
chrome.tabs.onRemoved.addListener((tabId) => {
  ensureInitialized().then(() => {
    if (tabId === state.tabId && (state.status === 'recording' || state.status === 'paused')) {
      void handleStopSession();
    }
  });
});

void ensureInitialized();
