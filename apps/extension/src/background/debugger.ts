import { redactPayloadText, type NetworkBody } from '@tracesnap/trace-schema';
import { MAX_NETWORK_BODY_BYTES } from '../shared/constants';

export interface CapturedBodyPair {
  url: string;
  method: string;
  requestBody?: NetworkBody;
  responseBody?: NetworkBody;
}

const TEXT_MIME_PATTERN =
  /json|text|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|csv/i;

function truncateBody(
  raw: string,
  mimeType: string | undefined,
  redactionEnabled: boolean,
  encoding: 'utf8' | 'base64' = 'utf8',
): NetworkBody {
  const byteSize = raw.length;
  const truncated = byteSize > MAX_NETWORK_BODY_BYTES;
  const slice = truncated ? raw.slice(0, MAX_NETWORK_BODY_BYTES) : raw;

  if (encoding === 'base64') {
    return {
      content: slice,
      mimeType,
      truncated,
      encoding: 'base64',
      byteSize,
      redacted: false,
    };
  }

  const scrubbed = redactPayloadText(slice, mimeType, {
    enabled: redactionEnabled,
  });
  return {
    content: scrubbed.content,
    mimeType,
    truncated,
    encoding: 'utf8',
    byteSize,
    redacted: scrubbed.redacted,
  };
}

interface CdpRequestMeta {
  url: string;
  method: string;
  mimeType?: string;
  requestBody?: NetworkBody;
}

export class DeepModeDebugger {
  private attachedTabId: number | null = null;
  private requests = new Map<string, CdpRequestMeta>();
  private listenersBound = false;

  constructor(
    private readonly getRedactionEnabled: () => boolean,
    private readonly onBodyCaptured: (
      cdpRequestId: string,
      pair: CapturedBodyPair,
    ) => void,
    private readonly onUnexpectedDetach: (reason: string) => void,
  ) {}

  get isAttached(): boolean {
    return this.attachedTabId !== null;
  }

  async hasPermission(): Promise<boolean> {
    if (!chrome.permissions?.contains) return false;
    try {
      return await chrome.permissions.contains({ permissions: ['debugger'] });
    } catch {
      return false;
    }
  }

  async attach(tabId: number): Promise<boolean> {
    if (this.attachedTabId === tabId) return true;
    await this.detach();

    const allowed = await this.hasPermission();
    if (!allowed || !chrome.debugger) {
      return false;
    }

    this.bindListeners();

    try {
      await chrome.debugger.attach({ tabId }, '1.3');
      await chrome.debugger.sendCommand({ tabId }, 'Network.enable', {
        maxResourceBufferSize: MAX_NETWORK_BODY_BYTES * 4,
        maxTotalBufferSize: MAX_NETWORK_BODY_BYTES * 32,
      });
      this.attachedTabId = tabId;
      this.requests.clear();
      return true;
    } catch {
      this.attachedTabId = null;
      return false;
    }
  }

  async detach(): Promise<void> {
    const tabId = this.attachedTabId;
    this.attachedTabId = null;
    this.requests.clear();
    if (tabId === null || !chrome.debugger) return;
    try {
      await chrome.debugger.detach({ tabId });
    } catch {
      // Tab may already be closed or detached by user
    }
  }

  private bindListeners(): void {
    if (this.listenersBound || !chrome.debugger) return;
    this.listenersBound = true;

    chrome.debugger.onDetach.addListener((source, reason) => {
      if (source.tabId !== undefined && source.tabId === this.attachedTabId) {
        this.attachedTabId = null;
        this.requests.clear();
        this.onUnexpectedDetach(reason);
      }
    });

    chrome.debugger.onEvent.addListener((source, method, params) => {
      if (source.tabId !== this.attachedTabId || !params) return;
      const p = params as Record<string, unknown>;

      if (method === 'Network.requestWillBeSent') {
        const reqId = String(p.requestId ?? '');
        const req = p.request as Record<string, unknown> | undefined;
        if (!reqId || !req) return;

        const url = String(req.url ?? '');
        const httpMethod = String(req.method ?? 'GET');
        const headers = (req.headers as Record<string, string>) ?? {};
        const mimeType =
          headers['Content-Type'] ?? headers['content-type'] ?? undefined;
        const postData =
          typeof req.postData === 'string' ? req.postData : undefined;

        const entry: CdpRequestMeta = {
          url,
          method: httpMethod,
          requestBody: postData
            ? truncateBody(postData, mimeType, this.getRedactionEnabled())
            : undefined,
        };
        this.requests.set(reqId, entry);
        return;
      }

      if (method === 'Network.responseReceived') {
        const reqId = String(p.requestId ?? '');
        const resp = p.response as Record<string, unknown> | undefined;
        const entry = this.requests.get(reqId);
        if (entry && resp && typeof resp.mimeType === 'string') {
          entry.mimeType = resp.mimeType;
        }
        return;
      }

      if (method === 'Network.loadingFinished') {
        const reqId = String(p.requestId ?? '');
        const entry = this.requests.get(reqId);
        if (!entry || this.attachedTabId === null) return;
        this.requests.delete(reqId);

        const mimeType = entry.mimeType;
        if (mimeType && !TEXT_MIME_PATTERN.test(mimeType)) {
          if (entry.requestBody) {
            this.onBodyCaptured(reqId, {
              url: entry.url,
              method: entry.method,
              requestBody: entry.requestBody,
            });
          }
          return;
        }

        const tabId = this.attachedTabId;
        chrome.debugger.sendCommand(
          { tabId },
          'Network.getResponseBody',
          { requestId: reqId },
          (result) => {
            if (chrome.runtime.lastError || !result) {
              if (entry.requestBody) {
                this.onBodyCaptured(reqId, {
                  url: entry.url,
                  method: entry.method,
                  requestBody: entry.requestBody,
                });
              }
              return;
            }
            const res = result as { body?: string; base64Encoded?: boolean };
            const responseBody =
              typeof res.body === 'string'
                ? truncateBody(
                    res.body,
                    mimeType,
                    this.getRedactionEnabled(),
                    res.base64Encoded ? 'base64' : 'utf8',
                  )
                : undefined;

            this.onBodyCaptured(reqId, {
              url: entry.url,
              method: entry.method,
              requestBody: entry.requestBody,
              responseBody,
            });
          },
        );
        return;
      }

      if (method === 'Network.loadingFailed') {
        const reqId = String(p.requestId ?? '');
        const entry = this.requests.get(reqId);
        if (entry) {
          this.requests.delete(reqId);
          if (entry.requestBody) {
            this.onBodyCaptured(reqId, {
              url: entry.url,
              method: entry.method,
              requestBody: entry.requestBody,
            });
          }
        }
      }
    });
  }
}
