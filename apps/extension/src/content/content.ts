import {
  redactInputValue,
  type BoundingBox,
} from '@tracesnap/trace-schema';
import {
  BLUR_DEBOUNCE_MS,
  PAGE_EVENT_MARKER,
  PAGE_ROUTE_MARKER,
} from '../shared/constants';
import type {
  BroadcastMessage,
  ContentActionPayload,
  ContentConsolePayload,
  ContentNavigationPayload,
  ContentStatusResponse,
  RuntimeMessage,
} from '../shared/messages';
import { buildSelectorInfo } from './selector';

declare global {
  interface Window {
    __TRACESNAP_CONTENT_INSTALLED__?: boolean;
  }
}

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'number',
  'password',
]);

(() => {
  if (window.__TRACESNAP_CONTENT_INSTALLED__) return;
  window.__TRACESNAP_CONTENT_INSTALLED__ = true;

  let recording = false;
  let redactionEnabled = true;

  const blurTimers = new WeakMap<Element, number>();
  const lastBlurValues = new WeakMap<Element, string>();

  function safeSendMessage(message: RuntimeMessage): void {
    try {
      if (!chrome?.runtime?.id) return;
      const p = chrome.runtime.sendMessage(message);
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Service worker may be restarting or extension reloaded — never surface as error
        });
      }
    } catch {
      // Extension context invalidated — never re-throw
    }
  }

  function getBoundingBox(el: Element): BoundingBox | undefined {
    try {
      const rect = el.getBoundingClientRect();
      if (
        !Number.isFinite(rect.x) ||
        !Number.isFinite(rect.y) ||
        !Number.isFinite(rect.width) ||
        !Number.isFinite(rect.height)
      ) {
        return undefined;
      }
      return {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.max(0, Math.round(rect.width)),
        height: Math.max(0, Math.round(rect.height)),
        viewportWidth: window.innerWidth || undefined,
        viewportHeight: window.innerHeight || undefined,
      };
    } catch {
      return undefined;
    }
  }

  function reportViewport(): void {
    safeSendMessage({
      type: 'CONTENT_VIEWPORT',
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || 1,
      },
      userAgent: navigator.userAgent,
    });
  }

  function syncStatus(): void {
    try {
      chrome.runtime.sendMessage(
        { type: 'CONTENT_GET_STATUS' } satisfies RuntimeMessage,
        (response?: ContentStatusResponse) => {
          if (chrome.runtime.lastError || !response) return;
          recording = response.recording;
          redactionEnabled = response.redactionEnabled;
          if (recording) {
            reportViewport();
          }
        },
      );
    } catch {
      // Extension context invalidated
    }
  }

  chrome.runtime.onMessage.addListener((message: BroadcastMessage) => {
    if (message?.type === 'STATE_UPDATED' && message.state) {
      const nextRecording = message.state.status === 'recording';
      redactionEnabled = message.state.redactionEnabled;
      if (nextRecording && !recording) {
        reportViewport();
      }
      recording = nextRecording;
    }
  });

  function sendAction(payload: ContentActionPayload): void {
    if (!recording) return;
    safeSendMessage({ type: 'CONTENT_ACTION', payload });
  }

  function findInteractiveTarget(target: EventTarget | null): Element | null {
    if (!(target instanceof Element)) return null;
    const interactive = target.closest(
      'button, a, input, select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="tab"], [data-testid], label',
    );
    return interactive ?? target;
  }

  function isTextLikeInput(
    el: Element,
  ): el is HTMLInputElement | HTMLTextAreaElement {
    if (el instanceof HTMLTextAreaElement) return true;
    if (el instanceof HTMLInputElement) {
      return TEXT_INPUT_TYPES.has((el.type || 'text').toLowerCase());
    }
    return false;
  }

  function extractRedactedValue(
    el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  ): { value: string; redacted: boolean } {
    if (
      el instanceof HTMLInputElement &&
      (el.type === 'checkbox' || el.type === 'radio')
    ) {
      return { value: el.checked ? 'checked' : 'unchecked', redacted: false };
    }
    const rawValue = el.value ?? '';
    const inputType =
      el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase();
    return redactInputValue(
      rawValue,
      {
        inputType,
        name: el.getAttribute('name') ?? undefined,
        id: el.id || undefined,
        ariaLabel: el.getAttribute('aria-label') ?? undefined,
        placeholder: el.getAttribute('placeholder') ?? undefined,
        autocomplete: el.getAttribute('autocomplete') ?? undefined,
      },
      { enabled: redactionEnabled },
    );
  }

  function handleClick(event: MouseEvent): void {
    if (!recording) return;
    const target = findInteractiveTarget(event.target);
    if (!target) return;

    sendAction({
      type: 'click',
      timestamp: Date.now(),
      url: location.href,
      pageTitle: document.title || undefined,
      selector: buildSelectorInfo(target),
      coordinates: {
        x: Math.round(event.clientX),
        y: Math.round(event.clientY),
        pageX: Math.round(event.pageX),
        pageY: Math.round(event.pageY),
      },
      boundingBox: getBoundingBox(target),
      meta: {
        button: event.button,
      },
    });
  }

  function handleChange(event: Event): void {
    if (!recording) return;
    const target = event.target;
    if (
      !(
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      )
    ) {
      return;
    }

    // For dropdowns, checkboxes, and radio buttons emit immediately with boundingBox.
    // Text/search inputs are handled by debounced blur below (and still emit change if non-empty select).
    const isDiscreteControl =
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLInputElement &&
        (target.type === 'checkbox' ||
          target.type === 'radio' ||
          target.type === 'date' ||
          target.type === 'file'));

    if (!isDiscreteControl) {
      return;
    }

    const { value, redacted } = extractRedactedValue(target);
    sendAction({
      type: 'change',
      timestamp: Date.now(),
      url: location.href,
      pageTitle: document.title || undefined,
      selector: buildSelectorInfo(target),
      boundingBox: getBoundingBox(target),
      value: redacted
        ? undefined
        : value.length > 500
          ? `${value.slice(0, 500)}…`
          : value,
      redacted,
    });
  }

  function handleBlur(event: FocusEvent): void {
    if (!recording) return;
    const target = event.target;
    if (!(target instanceof Element) || !isTextLikeInput(target)) {
      return;
    }

    const existingTimer = blurTimers.get(target);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }

    const capturedAt = Date.now();
    const timerId = window.setTimeout(() => {
      blurTimers.delete(target);
      if (!recording) return;

      const { value, redacted } = extractRedactedValue(target);
      if (!redacted && !value.trim()) {
        return;
      }
      const cacheKey = redacted ? 'REDACTED' : value;
      if (lastBlurValues.get(target) === cacheKey) {
        return;
      }
      lastBlurValues.set(target, cacheKey);

      sendAction({
        type: 'blur',
        timestamp: capturedAt,
        url: location.href,
        pageTitle: document.title || undefined,
        selector: buildSelectorInfo(target),
        boundingBox: getBoundingBox(target),
        // Skip values entirely for password or sensitive fields
        value: redacted
          ? undefined
          : value.length > 500
            ? `${value.slice(0, 500)}…`
            : value,
        redacted,
      });
    }, BLUR_DEBOUNCE_MS);

    blurTimers.set(target, timerId);
  }

  function handleSubmit(event: SubmitEvent): void {
    if (!recording) return;
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    sendAction({
      type: 'submit',
      timestamp: Date.now(),
      url: location.href,
      pageTitle: document.title || undefined,
      selector: buildSelectorInfo(form),
      boundingBox: getBoundingBox(form),
      meta: {
        method: (form.method || 'GET').toUpperCase(),
        action: form.action || location.href,
      },
    });
  }

  function handleWindowMessage(event: MessageEvent): void {
    if (event.source !== window) return;
    if (!event.data || typeof event.data !== 'object') return;
    const data = event.data as {
      __tracesnap?: string;
      payload?: ContentConsolePayload | ContentNavigationPayload;
    };
    if (!data.payload || !recording) return;

    if (data.__tracesnap === PAGE_EVENT_MARKER) {
      safeSendMessage({
        type: 'CONTENT_CONSOLE',
        payload: data.payload as ContentConsolePayload,
      });
      return;
    }

    if (data.__tracesnap === PAGE_ROUTE_MARKER) {
      safeSendMessage({
        type: 'CONTENT_NAVIGATION',
        payload: data.payload as ContentNavigationPayload,
      });
    }
  }

  document.addEventListener('click', handleClick, true);
  document.addEventListener('change', handleChange, true);
  document.addEventListener('blur', handleBlur, true);
  document.addEventListener('submit', handleSubmit, true);
  window.addEventListener('message', handleWindowMessage);

  syncStatus();
})();
