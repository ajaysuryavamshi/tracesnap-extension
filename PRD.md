# TraceSnap — Product Requirements Document (PRD)

**Version:** 0.1.0 (Slices 1 & 2)  
**Status:** Active Implementation  
**Target Platform:** Google Chrome (Manifest V3, Chrome 116+ recommended)

---

## 1. Overview & Problem Statement

Functional testers and QA engineers frequently spend more time reproducing and documenting bugs than identifying them. When an issue occurs in a web application, reproducing exact steps, capturing the corresponding API calls with distributed-tracing correlation IDs, collecting console errors, and taking screenshots across pages is error-prone and slow.

**TraceSnap** is a Playwright Trace Viewer–style evidence recorder built as a Manifest V3 Chrome Extension paired with a standalone, zero-backend local React Trace Viewer. A tester clicks **Start**, interacts naturally with the application under test, clicks **Stop**, and exports a single self-contained `trace-<timestamp>.zip` artifact containing everything needed to triage and file an actionable bug report.

---

## 2. Goals & Non-Goals

### Goals
- One-click **Start / Pause / Resume / Stop / Export ZIP** workflow inside Chrome's Side Panel.
- Capture timestamped user actions (`click`, `input`, `submit`, SPA/URL `navigation`) with resilient CSS/text/test-id selectors.
- Capture throttled WebP screenshots on key actions, page errors, and navigations without causing memory spikes.
- Capture network call metadata (method, URL, status, timing, request/response headers) and automatically extract distributed-tracing correlation headers (`E2ERequestID`, `traceparent`, `tracestate`, `X-Correlation-ID`, `X-Request-ID`, B3 headers).
- Capture console output (`log`, `info`, `warn`, `error`, `debug`), uncaught page errors, and unhandled promise rejections.
- Redact sensitive headers, tokens, secrets, and password fields **by default before persisting to IndexedDB**.
- Offer an **optional Deep Mode** backed by `chrome.debugger` (strictly opt-in via optional permission) to capture request/response bodies.
- Export to a single downloadable `trace-<timestamp>.zip` bundle using `fflate`, conforming to a shared Zod-validated schema ready for the local React Trace Viewer.

### Non-Goals (v0.1)
- Cloud upload, team sync, or hosted backend storage.
- Automated test code generation (Playwright/Cypress script export) — possible future slice.
- Multi-browser (Firefox/Safari) support.
- Full `apps/trace-viewer` UI implementation (scaffolded in Slice 1/2; built in Slice 3).

---

## 3. Architecture & Monorepo Layout

```text
tracesnap-extension/
├── PRD.md
├── package.json                  # npm workspaces root
├── tsconfig.base.json
├── packages/
│   └── trace-schema/             # Shared Zod schemas, TS types, redaction utilities, tests
├── apps/
│   ├── extension/                # Vite + TypeScript MV3 Chrome Extension
│   │   ├── public/manifest.json
│   │   ├── public/icons/
│   │   └── src/
│   │       ├── background/       # Service worker, state machine, IndexedDB, webRequest, webNavigation, debugger
│   │       ├── content/          # Isolated-world action/bridge script + MAIN-world console/error hook
│   │       ├── sidepanel/        # Side Panel UI + streaming ZIP exporter
│   │       └── shared/           # Messaging contracts & constants
│   └── trace-viewer/             # Scaffold only (UI implemented in Slice 3)
```

---

## 4. Permissions & Security Model

Minimal MV3 permissions in `manifest.json`:

| Permission | Justification |
| :--- | :--- |
| `sidePanel` | Host the persistent recorder UI alongside the tab under test. |
| `activeTab` | Capture current tab metadata and interact with the active page when recording starts. |
| `tabs` | Track tab updates, active URL/title, and tab lifecycle during a recording session. |
| `scripting` | Ensure content scripts are attached if recording starts on an already-open tab. |
| `storage` | Store lightweight session metadata (`chrome.storage.session`) and user preferences (`chrome.storage.local`). Never used for screenshots or large payloads. |
| `webNavigation` | Authoritative navigation and SPA history state (`historyStateUpdated`) events. |
| `webRequest` | Read-only capture of network metadata, timings, status codes, headers, and correlation IDs. |
| `debugger` | Declared in `permissions` (Chrome MV3 does not allow `debugger` in `optional_permissions`), but attached **only** when the user explicitly enables Deep Mode to capture request/response bodies. |

`host_permissions` uses `["<all_urls>"]` because Chrome Manifest V3 requires `<all_urls>` (rather than `http://*/*` + `https://*/*`) for `chrome.tabs.captureVisibleTab` when invoked from a Side Panel extension where `activeTab` is not granted, and so `webRequest` can observe API traffic across applications under test.

### Storage Constraint
- **Never** write screenshots, network bodies, or unbounded event arrays to `chrome.storage`.
- All captured events and binary WebP screenshots are stored in **IndexedDB** (`tracesnap-db`) during recording.
- Lightweight session control state (status, sessionId, tabId, counters, toggles) lives in `chrome.storage.session` so the MV3 service worker survives suspension/restart cleanly.

---

## 5. Privacy & Default Redaction

Redaction is **enabled by default** and runs **before** records are written to IndexedDB:

- **Headers redacted:** `authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`, `x-auth-token`, `x-access-token`, `x-csrf-token`, `x-xsrf-token`, `api-key`, `apikey`, and any header matching common secret/token/session/credential patterns (unless safe correlation headers like `traceparent`, `tracestate`, `e2erequestid`, `x-request-id`).
- **Input fields:** Password inputs (`type="password"`) are masked directly inside the content script before leaving the page, even if redaction is toggled off. Common sensitive field names (`password`, `passwd`, `pwd`, `secret`, `token`, `apikey`, `api_key`, `access_token`, `refresh_token`, `authorization`, `cc-number`, `cardnumber`, `cvv`, `cvc`, `ssn`) are redacted when redaction is enabled.
- **Query parameters & URLs:** Sensitive query parameters (`token`, `access_token`, `id_token`, `api_key`, `apikey`, `key`, `secret`, `password`, `sig`, `signature`, `code`) are redacted when redaction is enabled.
- **JSON / Body payloads & Console args:** Key-value redaction traverses objects/arrays and masks Bearer tokens, JWTs, Basic auth strings, and known secret key patterns.

---

## 6. Capture Modes

| Mode | APIs Used | Captured Data | UX Note |
| :--- | :--- | :--- | :--- |
| **Standard** *(default)* | `webRequest`, `webNavigation`, `captureVisibleTab`, content script | Actions, selectors, SPA/URL navigations, WebP screenshots, network metadata + headers + correlation IDs, console logs & errors | Silent, zero Chrome warning banners |
| **Deep** *(opt-in)* | Standard + optional `chrome.debugger` (`1.3`) | Everything in Standard plus request postData and response body text (size-capped and redacted) | Prompts for optional `debugger` permission and displays Chrome's debugging banner notice |

---

## 7. Trace Bundle Format (`trace-<timestamp>.zip`)

The exported archive is designed to be opened directly in `apps/trace-viewer` with no backend:

```text
trace-<timestamp>.zip
├── manifest.json            # SessionManifest (schemaVersion, session info, viewport, counts, redaction, mode)
├── actions.json             # ActionEvent[] (chronological)
├── network.json             # NetworkEvent[] (chronological)
├── console.json             # ConsoleEvent[] (chronological)
└── screenshots/
    ├── <screenshotId>.webp  # Throttled WebP captures referenced by manifest/events
    └── ...
```

### Correlation Headers Extracted Automatically
- `e2erequestid` / `x-e2e-request-id`
- `traceparent`
- `tracestate`
- `x-correlation-id` / `correlation-id`
- `x-request-id` / `request-id`
- `b3` / `x-b3-traceid` / `x-b3-spanid`

---

## 8. Screenshot Capture & Throttling Strategy

- Format: `image/webp` (quality `0.72`), downscaled to max width `1440px` using `OffscreenCanvas` in the service worker (falls back to `image/jpeg` if WebP encoding is unavailable).
- Triggers: session start, click, form submit, navigation completed, console error / uncaught error (debounced).
- Throttling: minimum `600ms` interval between captures, max `1` in-flight capture at a time, trailing capture queued if a high-priority event (e.g., error or navigation) fires during cooldown.
- Guardrails: maximum screenshot cap per session (default `300`) with graceful warning counter in manifest if reached.

---

## 9. Implementation Slices

- **Slice 1 (Current):** Monorepo setup, `PRD.md`, `packages/trace-schema` with Zod schemas, redaction utilities, and unit tests.
- **Slice 2 (Current):** Working MV3 extension in `apps/extension` (Side Panel, Start/Pause/Resume/Stop, actions, `captureVisibleTab`, console logs, `webRequest` metadata + correlation headers, IndexedDB storage, optional Deep Mode `chrome.debugger`, `fflate` ZIP export). Scaffold `apps/trace-viewer` folder only.
- **Slice 3 (Next):** Full local React + TypeScript + Tailwind Trace Viewer in `apps/trace-viewer` (step timeline, screenshot preview, filterable Network/Console/Metadata inspector).
