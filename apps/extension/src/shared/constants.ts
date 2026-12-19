export const DB_NAME = 'tracesnap-db';
export const DB_VERSION = 1;

export const STORE_SESSIONS = 'sessions';
export const STORE_ACTIONS = 'actions';
export const STORE_NETWORK = 'network';
export const STORE_CONSOLE = 'console';
export const STORE_SCREENSHOTS = 'screenshots';

export const STORAGE_KEY_SESSION_STATE = 'tracesnap.sessionState';
export const STORAGE_KEY_PREFERENCES = 'tracesnap.preferences';

export const SCREENSHOT_MIN_INTERVAL_MS = 520;
export const SCREENSHOT_CLICK_SETTLE_MS = 250;
export const SCREENSHOT_MAX_WIDTH = 1440;
export const SCREENSHOT_QUALITY = 0.7;
export const SCREENSHOT_MAX_PER_SESSION = 300;
export const SCREENSHOT_QUEUE_MAX_SIZE = 40;

export const BLUR_DEBOUNCE_MS = 500;
export const SPA_NAV_DEDUPE_MS = 400;

export const MAX_NETWORK_BODY_BYTES = 128 * 1024; // 128 KB per body in Deep Mode
export const MAX_CONSOLE_TEXT_LENGTH = 4000;
export const PAGE_EVENT_MARKER = 'tracesnap:page-event:v1';
export const PAGE_ROUTE_MARKER = 'tracesnap:route-event:v1';
