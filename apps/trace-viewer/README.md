# TraceSnap Trace Viewer (`apps/trace-viewer`)

Standalone, zero-backend **React + TypeScript + Tailwind** viewer for inspecting exported `trace-<timestamp>.zip` bundles locally in the browser.

## Features

- **100% Local Processing:** Parses ZIP archives client-side using `fflate` and validates all JSON files against `@tracesnap/trace-schema` (Zod). No data is ever uploaded.
- **Demo Trace:** Click **Load Demo Trace** on the landing screen to explore a sample checkout flow with correlation headers, redacted secrets, a 500 response body, and a console error.
- **Left Pane — Step Timeline:** Chronological actions, navigations, SPA navigations, and errors with filter chips (`All`, `UI`, `Nav`, `Errors`), text search, screenshot indicators, and `↑` / `↓` keyboard navigation.
- **Center Pane — Screenshot Preview:** Synced exact or nearest frame display, optional click-coordinate reticle overlay, fit/actual-size zoom toggle, and clickable filmstrip.
- **Right Pane — Inspector Tabs** (shortcuts `1` / `2` / `3`):
  - **Network:** Status/method/correlation filters, prominently highlighted **Correlation Headers** (`E2ERequestID`, `traceparent`, `X-Correlation-ID`, `X-Request-ID`, etc.) with one-click copy, redacted badges, timing breakdown, and pretty-printed Deep Mode request/response bodies.
  - **Console:** Level filter chips (`All`, `Errors`, `Warn`, `Info`, `Log`), text search, expandable stack traces & serialized args, and clickable timestamps to jump to the corresponding screenshot.
  - **Metadata:** Selected step details (primary selector, strategy, CSS path, coordinates, masked values) plus full `SessionManifest` summary and event counts.

## Commands

From the monorepo root:

```bash
npm run dev:viewer     # Start local dev server
npm run build:viewer   # Production static build -> apps/trace-viewer/dist
npm run test           # Run parser & schema unit tests
npm run typecheck      # Typecheck all workspaces
```
