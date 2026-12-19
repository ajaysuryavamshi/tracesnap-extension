import { z } from 'zod';

export const TRACE_SCHEMA_VERSION = '1.0.0' as const;

export const ARCHIVE_PATHS = {
  manifest: 'manifest.json',
  actions: 'actions.json',
  network: 'network.json',
  console: 'console.json',
  screenshotsDir: 'screenshots',
} as const;

export const CaptureModeSchema = z.enum(['standard', 'deep']);
export type CaptureMode = z.infer<typeof CaptureModeSchema>;

export const SessionStatusSchema = z.enum([
  'idle',
  'recording',
  'paused',
  'stopped',
]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const ViewportSchema = z.object({
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  devicePixelRatio: z.number().positive().optional(),
});
export type Viewport = z.infer<typeof ViewportSchema>;

export const ScreenshotTriggerSchema = z.enum([
  'session_start',
  'click',
  'click_before',
  'submit',
  'change',
  'blur',
  'input',
  'navigation',
  'error',
  'manual',
]);
export type ScreenshotTrigger = z.infer<typeof ScreenshotTriggerSchema>;

export const ScreenshotMetaSchema = z.object({
  id: z.string().min(1),
  /** Relative archive path, e.g. "screenshots/shot-001.webp" */
  path: z.string().min(1),
  timestamp: z.number().finite(),
  relativeMs: z.number().finite().nonnegative(),
  mimeType: z.string().min(1),
  width: z.number().int().nonnegative().optional(),
  height: z.number().int().nonnegative().optional(),
  byteSize: z.number().int().nonnegative(),
  trigger: ScreenshotTriggerSchema,
  eventId: z.string().optional(),
  url: z.string().optional(),
});
export type ScreenshotMeta = z.infer<typeof ScreenshotMetaSchema>;

export const EventCountsSchema = z.object({
  actions: z.number().int().nonnegative(),
  network: z.number().int().nonnegative(),
  console: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
  screenshots: z.number().int().nonnegative(),
});
export type EventCounts = z.infer<typeof EventCountsSchema>;

export const SessionManifestSchema = z.object({
  schemaVersion: z.string().min(1),
  sessionId: z.string().min(1),
  title: z.string().min(1),
  status: SessionStatusSchema,
  captureMode: CaptureModeSchema,
  redactionEnabled: z.boolean(),
  startedAt: z.number().finite(),
  endedAt: z.number().finite().optional(),
  durationMs: z.number().finite().nonnegative(),
  initialUrl: z.string(),
  finalUrl: z.string().optional(),
  tabId: z.number().int().optional(),
  userAgent: z.string().optional(),
  viewport: ViewportSchema.optional(),
  extensionVersion: z.string().optional(),
  counts: EventCountsSchema,
  screenshots: z.array(ScreenshotMetaSchema),
  screenshotCapReached: z.boolean().optional(),
  notes: z.string().optional(),
});
export type SessionManifest = z.infer<typeof SessionManifestSchema>;

export const SelectorInfoSchema = z.object({
  /** Best single resilient selector for playback/triage */
  primary: z.string(),
  /** Strategy used to compute primary selector */
  strategy: z.enum([
    'data-testid',
    'id',
    'aria-label',
    'name',
    'role-text',
    'css-path',
    'text',
  ]),
  cssPath: z.string(),
  testId: z.string().optional(),
  ariaLabel: z.string().optional(),
  role: z.string().optional(),
  name: z.string().optional(),
  placeholder: z.string().optional(),
  tagName: z.string(),
  inputType: z.string().optional(),
  text: z.string().optional(),
});
export type SelectorInfo = z.infer<typeof SelectorInfoSchema>;

export const ActionTypeSchema = z.enum([
  'click',
  'input',
  'change',
  'blur',
  'submit',
  'navigation',
  'spa_navigation',
  'key_press',
]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

export const BoundingBoxSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
  viewportWidth: z.number().finite().positive().optional(),
  viewportHeight: z.number().finite().positive().optional(),
});
export type BoundingBox = z.infer<typeof BoundingBoxSchema>;

export const CoordinatesSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  pageX: z.number().finite().optional(),
  pageY: z.number().finite().optional(),
});
export type Coordinates = z.infer<typeof CoordinatesSchema>;

export const ActionEventSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  kind: z.literal('action'),
  type: ActionTypeSchema,
  timestamp: z.number().finite(),
  relativeMs: z.number().finite().nonnegative(),
  url: z.string(),
  pageTitle: z.string().optional(),
  fromUrl: z.string().optional(),
  toUrl: z.string().optional(),
  navigationType: z.string().optional(),
  selector: SelectorInfoSchema.optional(),
  value: z.string().optional(),
  redacted: z.boolean().optional(),
  coordinates: CoordinatesSchema.optional(),
  boundingBox: BoundingBoxSchema.optional(),
  screenshotId: z.string().optional(),
  beforeScreenshotId: z.string().optional(),
  screenshotWarning: z.string().optional(),
  meta: z.record(z.unknown()).optional(),
});
export type ActionEvent = z.infer<typeof ActionEventSchema>;

export const HeaderMapSchema = z.record(z.string());
export type HeaderMap = z.infer<typeof HeaderMapSchema>;

export const CorrelationHeadersSchema = z.record(z.string());
export type CorrelationHeaders = z.infer<typeof CorrelationHeadersSchema>;

export const NetworkTimingSchema = z.object({
  startTime: z.number().finite(),
  headersReceivedTime: z.number().finite().optional(),
  endTime: z.number().finite().optional(),
  durationMs: z.number().finite().nonnegative().optional(),
});
export type NetworkTiming = z.infer<typeof NetworkTimingSchema>;

export const NetworkBodySchema = z.object({
  content: z.string(),
  mimeType: z.string().optional(),
  truncated: z.boolean().optional(),
  encoding: z.enum(['utf8', 'base64']).optional(),
  byteSize: z.number().int().nonnegative().optional(),
  redacted: z.boolean().optional(),
});
export type NetworkBody = z.infer<typeof NetworkBodySchema>;

export const NetworkEventSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  kind: z.literal('network'),
  requestId: z.string().min(1),
  timestamp: z.number().finite(),
  relativeMs: z.number().finite().nonnegative(),
  method: z.string().min(1),
  url: z.string().min(1),
  resourceType: z.string().optional(),
  statusCode: z.number().int().optional(),
  statusLine: z.string().optional(),
  fromCache: z.boolean().optional(),
  error: z.string().optional(),
  initiator: z.string().optional(),
  requestHeaders: HeaderMapSchema,
  responseHeaders: HeaderMapSchema,
  correlationHeaders: CorrelationHeadersSchema,
  requestBody: NetworkBodySchema.optional(),
  responseBody: NetworkBodySchema.optional(),
  timing: NetworkTimingSchema,
  redacted: z.boolean().optional(),
});
export type NetworkEvent = z.infer<typeof NetworkEventSchema>;

export const ConsoleLevelSchema = z.enum([
  'log',
  'info',
  'warn',
  'error',
  'debug',
  'pageerror',
  'unhandledrejection',
]);
export type ConsoleLevel = z.infer<typeof ConsoleLevelSchema>;

export const ConsoleSourceSchema = z.object({
  url: z.string().optional(),
  line: z.number().int().nonnegative().optional(),
  column: z.number().int().nonnegative().optional(),
});
export type ConsoleSource = z.infer<typeof ConsoleSourceSchema>;

export const ConsoleEventSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  kind: z.literal('console'),
  level: ConsoleLevelSchema,
  timestamp: z.number().finite(),
  relativeMs: z.number().finite().nonnegative(),
  url: z.string(),
  text: z.string(),
  args: z.array(z.unknown()).optional(),
  stack: z.string().optional(),
  source: ConsoleSourceSchema.optional(),
  sourceHost: z.string().optional(),
  isThirdPartyOrigin: z.boolean().optional(),
  screenshotId: z.string().optional(),
  screenshotWarning: z.string().optional(),
  redacted: z.boolean().optional(),
});
export type ConsoleEvent = z.infer<typeof ConsoleEventSchema>;

export const TraceEventSchema = z.discriminatedUnion('kind', [
  ActionEventSchema,
  NetworkEventSchema,
  ConsoleEventSchema,
]);
export type TraceEvent = z.infer<typeof TraceEventSchema>;

export const TraceBundleSchema = z.object({
  manifest: SessionManifestSchema,
  actions: z.array(ActionEventSchema),
  network: z.array(NetworkEventSchema),
  console: z.array(ConsoleEventSchema),
  /** Map of screenshotId (or archive path) to binary bytes or object URL in viewer */
  screenshots: z.record(z.string(), z.unknown()).optional(),
});
export type TraceBundle = z.infer<typeof TraceBundleSchema>;
