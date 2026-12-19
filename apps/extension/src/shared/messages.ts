import type {
  ActionType,
  CaptureMode,
  ConsoleLevel,
  ConsoleSource,
  Coordinates,
  EventCounts,
  SelectorInfo,
  SessionStatus,
  Viewport,
} from '@tracesnap/trace-schema';

export interface ExtensionPreferences {
  redactionEnabled: boolean;
  captureMode: CaptureMode;
}

export interface ActiveSessionState {
  status: SessionStatus;
  sessionId: string | null;
  title: string;
  tabId: number | null;
  windowId: number | null;
  startedAt: number | null;
  endedAt: number | null;
  pausedAt: number | null;
  accumulatedPauseMs: number;
  initialUrl: string;
  finalUrl: string;
  captureMode: CaptureMode;
  redactionEnabled: boolean;
  debuggerAttached: boolean;
  screenshotCapReached: boolean;
  counts: EventCounts;
  lastError?: string;
}

export interface ContentActionPayload {
  type: Extract<ActionType, 'click' | 'input' | 'change' | 'submit'>;
  timestamp: number;
  url: string;
  pageTitle?: string;
  selector?: SelectorInfo;
  value?: string;
  redacted?: boolean;
  coordinates?: Coordinates;
  meta?: Record<string, unknown>;
}

export interface ContentConsolePayload {
  level: ConsoleLevel;
  timestamp: number;
  url: string;
  text: string;
  args?: unknown[];
  stack?: string;
  source?: ConsoleSource;
}

export type RuntimeMessage =
  | { type: 'GET_STATE' }
  | { type: 'START_SESSION'; title?: string }
  | { type: 'PAUSE_SESSION' }
  | { type: 'RESUME_SESSION' }
  | { type: 'STOP_SESSION' }
  | { type: 'RESET_SESSION' }
  | { type: 'FLUSH_SESSION' }
  | { type: 'SET_REDACTION'; enabled: boolean }
  | { type: 'SET_CAPTURE_MODE'; mode: CaptureMode }
  | { type: 'CAPTURE_MANUAL_SCREENSHOT' }
  | { type: 'CONTENT_GET_STATUS' }
  | { type: 'CONTENT_ACTION'; payload: ContentActionPayload }
  | { type: 'CONTENT_CONSOLE'; payload: ContentConsolePayload }
  | { type: 'CONTENT_VIEWPORT'; viewport: Viewport; userAgent: string };

export type BroadcastMessage = {
  type: 'STATE_UPDATED';
  state: ActiveSessionState;
};

export interface StateResponse {
  ok: boolean;
  state: ActiveSessionState;
  error?: string;
}

export interface ContentStatusResponse {
  recording: boolean;
  redactionEnabled: boolean;
  sessionId: string | null;
}

export function createEmptyCounts(): EventCounts {
  return {
    actions: 0,
    network: 0,
    console: 0,
    errors: 0,
    screenshots: 0,
  };
}

export function createIdleSessionState(
  prefs: ExtensionPreferences,
): ActiveSessionState {
  return {
    status: 'idle',
    sessionId: null,
    title: '',
    tabId: null,
    windowId: null,
    startedAt: null,
    endedAt: null,
    pausedAt: null,
    accumulatedPauseMs: 0,
    initialUrl: '',
    finalUrl: '',
    captureMode: prefs.captureMode,
    redactionEnabled: prefs.redactionEnabled,
    debuggerAttached: false,
    screenshotCapReached: false,
    counts: createEmptyCounts(),
  };
}
