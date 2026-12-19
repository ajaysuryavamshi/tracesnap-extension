import { redactInputValue } from '@tracesnap/trace-schema';
import { PAGE_EVENT_MARKER } from '../shared/constants';
import type {
  BroadcastMessage,
  ContentActionPayload,
  ContentConsolePayload,
  ContentStatusResponse,
  RuntimeMessage,
} from '../shared/messages';
import { buildSelectorInfo } from './selector';

declare global {
  interface Window {
    __TRACESNAP_CONTENT_INSTALLED__?: boolean;
  }
}

(() => {
  if (window.__TRACESNAP_CONTENT_INSTALLED__) return;
  window.__TRACESNAP_CONTENT_INSTALLED__ = true;

  let recording = false;
  let redactionEnabled = true;

  const inputTimers = new WeakMap<Element, number>();
  const lastInputValues = new WeakMap<Element, string>();

  function safeSendMessage(message: RuntimeMessage): void {
    try {
      const p = chrome.runtime.sendMessage(message);
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Service worker may be restarting or extension reloaded
        });
      }
    } catch {
      // Extension context invalidated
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

  function extractRedactedValue(
    el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  ): { value: string; redacted: boolean } {
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
      return { value: el.checked ? 'checked' : 'unchecked', redacted: false };
    }
    const rawValue = el.value ?? '';
    const inputType = el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase();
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

    const selector = buildSelectorInfo(target);
    sendAction({
      type: 'click',
      timestamp: Date.now(),
      url: location.href,
      pageTitle: document.title || undefined,
      selector,
      coordinates: {
        x: Math.round(event.clientX),
        y: Math.round(event.clientY),
        pageX: Math.round(event.pageX),
        pageY: Math.round(event.pageY),
      },
      meta: {
        button: event.button,
      },
    });
  }

  function emitInputChange(
    el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
    type: 'input' | 'change',
  ): void {
    if (!recording) return;
    const { value, redacted } = extractRedactedValue(el);
    const cacheKey = `${redacted ? 'R' : 'P'}:${value}`;
    if (type === 'input' && lastInputValues.get(el) === cacheKey) {
      return;
    }
    lastInputValues.set(el, cacheKey);

    sendAction({
      type,
      timestamp: Date.now(),
      url: location.href,
      pageTitle: document.title || undefined,
      selector: buildSelectorInfo(el),
      value: value.length > 500 ? `${value.slice(0, 500)}…` : value,
      redacted,
    });
  }

  function handleInput(event: Event): void {
    if (!recording) return;
    const target = event.target;
    if (
      !(
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement
      )
    ) {
      return;
    }

    // Immediate capture for password (masked) isn't urgent; debounce normal typing
    const existingTimer = inputTimers.get(target);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }

    const timerId = window.setTimeout(() => {
      inputTimers.delete(target);
      emitInputChange(target, 'input');
    }, 300);

    inputTimers.set(target, timerId);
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

    const pending = inputTimers.get(target);
    if (pending !== undefined) {
      window.clearTimeout(pending);
      inputTimers.delete(target);
    }

    emitInputChange(target, 'change');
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
      payload?: ContentConsolePayload;
    };
    if (data.__tracesnap !== PAGE_EVENT_MARKER || !data.payload) return;
    if (!recording) return;

    safeSendMessage({
      type: 'CONTENT_CONSOLE',
      payload: data.payload,
    });
  }

  document.addEventListener('click', handleClick, true);
  document.addEventListener('input', handleInput, true);
  document.addEventListener('change', handleChange, true);
  document.addEventListener('submit', handleSubmit, true);
  window.addEventListener('message', handleWindowMessage);

  syncStatus();
})();
