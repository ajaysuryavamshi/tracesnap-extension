import {
  REDACTED_VALUE,
  TRACE_SCHEMA_VERSION,
  type ActionEvent,
  type ConsoleEvent,
  type NetworkEvent,
  type ScreenshotMeta,
} from '@tracesnap/trace-schema';
import type { LoadedScreenshot, LoadedTrace } from './types';

function svgDataUrl(opts: {
  url: string;
  title: string;
  subtitle: string;
  accent: string;
  highlightBox?: { x: number; y: number; w: number; h: number; label: string };
  errorBanner?: string;
}): string {
  const { url, title, subtitle, accent, highlightBox, errorBanner } = opts;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#1e293b"/>
      </linearGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#bg)"/>
    <rect x="0" y="0" width="1280" height="48" fill="#0b1220"/>
    <circle cx="26" cy="24" r="6" fill="#ef4444"/>
    <circle cx="48" cy="24" r="6" fill="#f59e0b"/>
    <circle cx="70" cy="24" r="6" fill="#10b981"/>
    <rect x="104" y="10" width="680" height="28" rx="6" fill="#1e293b"/>
    <text x="120" y="29" fill="#94a3b8" font-family="ui-monospace, Menlo, monospace" font-size="13">${url}</text>

    <rect x="80" y="96" width="1120" height="540" rx="16" fill="#111827" stroke="#334155" stroke-width="2"/>
    <rect x="80" y="96" width="1120" height="6" rx="3" fill="${accent}"/>
    <text x="130" y="170" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="34" font-weight="700">${title}</text>
    <text x="130" y="208" fill="#94a3b8" font-family="system-ui, -apple-system, sans-serif" font-size="18">${subtitle}</text>

    <rect x="130" y="256" width="460" height="54" rx="10" fill="#1e293b" stroke="#334155"/>
    <text x="150" y="289" fill="#e2e8f0" font-family="system-ui, sans-serif" font-size="16">tester@acme.example</text>

    <rect x="130" y="330" width="460" height="54" rx="10" fill="#1e293b" stroke="#334155"/>
    <text x="150" y="363" fill="#64748b" font-family="ui-monospace, Menlo, monospace" font-size="16">PROMO: SAVE20</text>

    <rect x="130" y="416" width="240" height="56" rx="10" fill="${accent}"/>
    <text x="250" y="451" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="17" font-weight="600">Place Order</text>

    <rect x="650" y="256" width="490" height="290" rx="12" fill="#0f172a" stroke="#334155"/>
    <text x="682" y="302" fill="#cbd5e1" font-family="system-ui, sans-serif" font-size="18" font-weight="600">Order Summary</text>
    <line x1="682" y1="322" x2="1108" y2="322" stroke="#1e293b" stroke-width="2"/>
    <text x="682" y="360" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="16">Pro Plan (Annual)</text>
    <text x="1108" y="360" text-anchor="end" fill="#e2e8f0" font-family="ui-monospace, monospace" font-size="16">$240.00</text>
    <text x="682" y="398" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="16">Discount (SAVE20)</text>
    <text x="1108" y="398" text-anchor="end" fill="#34d399" font-family="ui-monospace, monospace" font-size="16">-$48.00</text>
    <line x1="682" y1="430" x2="1108" y2="430" stroke="#334155" stroke-width="1"/>
    <text x="682" y="472" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="20" font-weight="700">Total</text>
    <text x="1108" y="472" text-anchor="end" fill="#f8fafc" font-family="ui-monospace, monospace" font-size="22" font-weight="700">$192.00</text>

    ${
      highlightBox
        ? `<rect x="${highlightBox.x}" y="${highlightBox.y}" width="${highlightBox.w}" height="${highlightBox.h}" rx="10" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="8 6"/>
           <text x="${highlightBox.x}" y="${highlightBox.y - 10}" fill="#38bdf8" font-family="ui-monospace, monospace" font-size="13">${highlightBox.label}</text>`
        : ''
    }
    ${
      errorBanner
        ? `<rect x="130" y="505" width="460" height="62" rx="10" fill="#4c0519" stroke="#e11d48" stroke-width="2"/>
           <text x="152" y="542" fill="#fecdd3" font-family="system-ui, sans-serif" font-size="16" font-weight="600">${errorBanner}</text>`
        : ''
    }
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createDemoTrace(): LoadedTrace {
  const base = Date.now() - 12_000;
  const sessionId = 'demo-checkout-coupon-001';

  const screenshots: LoadedScreenshot[] = [
    {
      meta: {
        id: 'shot-0001-demo',
        path: 'screenshots/shot-0001-demo.webp',
        timestamp: base + 120,
        relativeMs: 120,
        mimeType: 'image/svg+xml',
        width: 1280,
        height: 720,
        byteSize: 18420,
        trigger: 'session_start',
        url: 'https://shop.acme.example/checkout',
      },
      url: svgDataUrl({
        url: 'https://shop.acme.example/checkout',
        title: 'Checkout — Step 2 of 2',
        subtitle: 'Session started on Checkout page (Demo Trace)',
        accent: '#6366f1',
      }),
    },
    {
      meta: {
        id: 'shot-0002-demo',
        path: 'screenshots/shot-0002-demo.webp',
        timestamp: base + 2400,
        relativeMs: 2400,
        mimeType: 'image/svg+xml',
        width: 1280,
        height: 720,
        byteSize: 21340,
        trigger: 'click',
        eventId: 'act-click-submit',
        url: 'https://shop.acme.example/checkout',
      },
      url: svgDataUrl({
        url: 'https://shop.acme.example/checkout',
        title: 'Submitting Coupon & Order',
        subtitle: 'Clicked [data-testid="place-order-btn"]',
        accent: '#0ea5e9',
        highlightBox: {
          x: 126,
          y: 412,
          w: 248,
          h: 64,
          label: 'click [data-testid="place-order-btn"]',
        },
      }),
    },
    {
      meta: {
        id: 'shot-0003-demo',
        path: 'screenshots/shot-0003-demo.webp',
        timestamp: base + 3950,
        relativeMs: 3950,
        mimeType: 'image/svg+xml',
        width: 1280,
        height: 720,
        byteSize: 24810,
        trigger: 'error',
        eventId: 'con-err-500',
        url: 'https://shop.acme.example/checkout',
      },
      url: svgDataUrl({
        url: 'https://shop.acme.example/checkout',
        title: 'Payment API Returned 500',
        subtitle: 'Uncaught error captured with correlation ID',
        accent: '#e11d48',
        errorBanner: 'Payment failed (E2ERequestID: e2e-7a91f4c2)',
      }),
    },
  ];

  const actions: ActionEvent[] = [
    {
      id: 'act-nav-start',
      sessionId,
      kind: 'action',
      type: 'navigation',
      timestamp: base + 100,
      relativeMs: 100,
      url: 'https://shop.acme.example/checkout',
      fromUrl: 'https://shop.acme.example/cart',
      toUrl: 'https://shop.acme.example/checkout',
      navigationType: 'link',
      screenshotId: 'shot-0001-demo',
      redacted: true,
    },
    {
      id: 'act-input-promo',
      sessionId,
      kind: 'action',
      type: 'input',
      timestamp: base + 1150,
      relativeMs: 1150,
      url: 'https://shop.acme.example/checkout',
      pageTitle: 'Checkout | Acme Store',
      value: 'SAVE20',
      redacted: false,
      selector: {
        primary: '[data-testid="promo-code-input"]',
        strategy: 'data-testid',
        cssPath: 'form#checkout > div > input[name="promoCode"]',
        testId: 'promo-code-input',
        name: 'promoCode',
        tagName: 'input',
        inputType: 'text',
      },
    },
    {
      id: 'act-input-cvv',
      sessionId,
      kind: 'action',
      type: 'input',
      timestamp: base + 1750,
      relativeMs: 1750,
      url: 'https://shop.acme.example/checkout',
      pageTitle: 'Checkout | Acme Store',
      value: REDACTED_VALUE,
      redacted: true,
      selector: {
        primary: 'input[name="cardCvv"]',
        strategy: 'name',
        cssPath: 'form#checkout > div:nth-of-type(2) > input[name="cardCvv"]',
        name: 'cardCvv',
        tagName: 'input',
        inputType: 'password',
      },
    },
    {
      id: 'act-click-submit',
      sessionId,
      kind: 'action',
      type: 'click',
      timestamp: base + 2350,
      relativeMs: 2350,
      url: 'https://shop.acme.example/checkout',
      pageTitle: 'Checkout | Acme Store',
      coordinates: { x: 250, y: 444, pageX: 250, pageY: 444 },
      boundingBox: {
        x: 130,
        y: 416,
        width: 240,
        height: 56,
        viewportWidth: 1280,
        viewportHeight: 720,
      },
      screenshotId: 'shot-0002-demo',
      selector: {
        primary: '[data-testid="place-order-btn"]',
        strategy: 'data-testid',
        cssPath: 'form#checkout > button.btn-primary',
        testId: 'place-order-btn',
        role: 'button',
        tagName: 'button',
        text: 'Place Order',
      },
    },
    {
      id: 'act-submit-form',
      sessionId,
      kind: 'action',
      type: 'submit',
      timestamp: base + 2420,
      relativeMs: 2420,
      url: 'https://shop.acme.example/checkout',
      pageTitle: 'Checkout | Acme Store',
      selector: {
        primary: '#checkout',
        strategy: 'id',
        cssPath: 'main > #checkout',
        tagName: 'form',
      },
      meta: {
        method: 'POST',
        action: 'https://shop.acme.example/api/v1/orders',
      },
    },
  ];

  const network: NetworkEvent[] = [
    {
      id: 'net-1',
      sessionId,
      kind: 'network',
      requestId: '101',
      timestamp: base + 1280,
      relativeMs: 1280,
      method: 'POST',
      url: 'https://shop.acme.example/api/v1/coupons/validate',
      resourceType: 'fetch',
      statusCode: 200,
      statusLine: 'HTTP/1.1 200 OK',
      requestHeaders: {
        'Content-Type': 'application/json',
        Authorization: REDACTED_VALUE,
        Cookie: REDACTED_VALUE,
        E2ERequestID: 'e2e-3b19c0a1',
        traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
      },
      responseHeaders: {
        'Content-Type': 'application/json',
        'X-Request-Id': 'req-coupons-8812',
      },
      correlationHeaders: {
        E2ERequestID: 'e2e-3b19c0a1',
        traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
        'X-Request-Id': 'req-coupons-8812',
      },
      requestBody: {
        content: JSON.stringify({ code: 'SAVE20', cartId: 'cart_984' }),
        mimeType: 'application/json',
        encoding: 'utf8',
        redacted: false,
      },
      responseBody: {
        content: JSON.stringify({ valid: true, discountPercent: 20 }),
        mimeType: 'application/json',
        encoding: 'utf8',
        redacted: false,
      },
      timing: {
        startTime: base + 1280,
        headersReceivedTime: base + 1410,
        endTime: base + 1455,
        durationMs: 175,
      },
      redacted: true,
    },
    {
      id: 'net-2',
      sessionId,
      kind: 'network',
      requestId: '102',
      timestamp: base + 2500,
      relativeMs: 2500,
      method: 'POST',
      url: 'https://shop.acme.example/api/v1/orders?api_key=%5BREDACTED%5D',
      resourceType: 'fetch',
      statusCode: 500,
      statusLine: 'HTTP/1.1 500 Internal Server Error',
      requestHeaders: {
        'Content-Type': 'application/json',
        Authorization: REDACTED_VALUE,
        'X-API-Key': REDACTED_VALUE,
        E2ERequestID: 'e2e-7a91f4c2',
        traceparent: '00-9c2d1f44e7a1b002c88d51a0f3b19e04-2d8f01a4c6e7b991-01',
      },
      responseHeaders: {
        'Content-Type': 'application/json',
        'X-Correlation-ID': 'corr-pay-55210',
        'Set-Cookie': REDACTED_VALUE,
      },
      correlationHeaders: {
        E2ERequestID: 'e2e-7a91f4c2',
        traceparent: '00-9c2d1f44e7a1b002c88d51a0f3b19e04-2d8f01a4c6e7b991-01',
        'X-Correlation-ID': 'corr-pay-55210',
      },
      requestBody: {
        content: JSON.stringify({
          cartId: 'cart_984',
          coupon: 'SAVE20',
          token: REDACTED_VALUE,
          totalCents: 19200,
        }),
        mimeType: 'application/json',
        encoding: 'utf8',
        redacted: true,
      },
      responseBody: {
        content: JSON.stringify({
          error: 'PAYMENT_GATEWAY_TIMEOUT',
          message: 'Upstream processor did not respond in time.',
          correlationId: 'corr-pay-55210',
        }),
        mimeType: 'application/json',
        encoding: 'utf8',
        redacted: false,
      },
      timing: {
        startTime: base + 2500,
        headersReceivedTime: base + 3780,
        endTime: base + 3820,
        durationMs: 1320,
      },
      redacted: true,
    },
    {
      id: 'net-3',
      sessionId,
      kind: 'network',
      requestId: '103',
      timestamp: base + 4050,
      relativeMs: 4050,
      method: 'POST',
      url: 'https://shop.acme.example/api/v1/telemetry/event',
      resourceType: 'ping',
      statusCode: 204,
      statusLine: 'HTTP/1.1 204 No Content',
      requestHeaders: {
        'Content-Type': 'application/json',
      },
      responseHeaders: {},
      correlationHeaders: {},
      timing: {
        startTime: base + 4050,
        endTime: base + 4110,
        durationMs: 60,
      },
      redacted: true,
    },
  ];

  const consoleEvents: ConsoleEvent[] = [
    {
      id: 'con-info-1',
      sessionId,
      kind: 'console',
      level: 'info',
      timestamp: base + 1460,
      relativeMs: 1460,
      url: 'https://shop.acme.example/checkout',
      text: 'Coupon SAVE20 applied — new total $192.00',
      args: ['Coupon SAVE20 applied — new total $192.00'],
      redacted: true,
    },
    {
      id: 'con-warn-1',
      sessionId,
      kind: 'console',
      level: 'warn',
      timestamp: base + 3200,
      relativeMs: 3200,
      url: 'https://shop.acme.example/checkout',
      text: 'Payment gateway response slower than 700ms SLO',
      args: ['Payment gateway response slower than 700ms SLO'],
      redacted: true,
    },
    {
      id: 'con-3p-widget',
      sessionId,
      kind: 'console',
      level: 'warn',
      timestamp: base + 3400,
      relativeMs: 3400,
      url: 'https://shop.acme.example/checkout',
      text: '[Typeform] Embed initialized in sandboxed iframe mode',
      source: {
        url: 'https://embed.typeform.com/next/embed.js',
        line: 14,
        column: 210,
      },
      sourceHost: 'embed.typeform.com',
      isThirdPartyOrigin: true,
      redacted: true,
    },
    {
      id: 'con-err-500',
      sessionId,
      kind: 'console',
      level: 'error',
      timestamp: base + 3900,
      relativeMs: 3900,
      url: 'https://shop.acme.example/checkout',
      text: 'Order submission failed: HTTP 500 (E2ERequestID: e2e-7a91f4c2)',
      args: [
        'Order submission failed',
        { status: 500, code: 'PAYMENT_GATEWAY_TIMEOUT', token: REDACTED_VALUE },
      ],
      stack: `Error: Order submission failed: HTTP 500\n    at submitOrder (https://shop.acme.example/assets/checkout.js:142:15)\n    at async HTMLFormElement.onSubmit (https://shop.acme.example/assets/checkout.js:88:7)`,
      source: {
        url: 'https://shop.acme.example/assets/checkout.js',
        line: 142,
        column: 15,
      },
      screenshotId: 'shot-0003-demo',
      redacted: true,
    },
  ];

  const manifestScreenshots: ScreenshotMeta[] = screenshots.map((s) => s.meta);

  return {
    fileName: 'demo-checkout-coupon.zip',
    fileSizeBytes: 64_570,
    manifest: {
      schemaVersion: TRACE_SCHEMA_VERSION,
      sessionId,
      title: 'Demo: Checkout Coupon Flow (500 Error)',
      status: 'stopped',
      captureMode: 'deep',
      redactionEnabled: true,
      startedAt: base,
      endedAt: base + 4600,
      durationMs: 4600,
      initialUrl: 'https://shop.acme.example/checkout',
      finalUrl: 'https://shop.acme.example/checkout',
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 720, devicePixelRatio: 2 },
      extensionVersion: '0.1.0',
      counts: {
        actions: actions.length,
        network: network.length,
        console: consoleEvents.length,
        errors: 1,
        screenshots: manifestScreenshots.length,
      },
      screenshots: manifestScreenshots,
    },
    actions,
    network,
    console: consoleEvents,
    screenshots,
    dispose: () => {},
  };
}
