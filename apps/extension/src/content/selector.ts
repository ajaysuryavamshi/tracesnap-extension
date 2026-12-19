import type { SelectorInfo } from '@tracesnap/trace-schema';

const TEST_ID_ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-cy'];
const DYNAMIC_ID_PATTERN =
  /^[0-9a-f]{8,}|:[rR][0-9a-z]+:|^\d+$|[-_]\d{4,}$|__[0-9a-z]{6,}$/i;

function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
}

function getShortText(el: Element): string | undefined {
  let raw = '';
  if (
    el instanceof HTMLInputElement &&
    (el.type === 'button' || el.type === 'submit' || el.type === 'reset')
  ) {
    raw = el.value;
  } else {
    raw = el.textContent ?? '';
  }
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return undefined;
  return normalized.length > 80 ? `${normalized.slice(0, 77)}...` : normalized;
}

function getRole(el: Element): string | undefined {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;
  const tag = el.tagName.toLowerCase();
  if (tag === 'button') return 'button';
  if (tag === 'a' && el.hasAttribute('href')) return 'link';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select') return 'combobox';
  if (tag === 'input') {
    const type = (el as HTMLInputElement).type.toLowerCase();
    if (type === 'button' || type === 'submit' || type === 'reset') {
      return 'button';
    }
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'search') return 'searchbox';
    return 'textbox';
  }
  return undefined;
}

function buildCssPath(el: Element): string {
  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;

  while (current && current.nodeType === Node.ELEMENT_NODE && depth < 6) {
    const tag = current.tagName.toLowerCase();
    if (tag === 'html' || tag === 'body') {
      parts.unshift(tag);
      break;
    }

    if (current.id && !DYNAMIC_ID_PATTERN.test(current.id)) {
      parts.unshift(`#${cssEscape(current.id)}`);
      break;
    }

    const testId = TEST_ID_ATTRS.map((attr) =>
      current?.getAttribute(attr)
        ? `[${attr}="${cssEscape(current.getAttribute(attr) ?? '')}"]`
        : null,
    ).find(Boolean);
    if (testId) {
      parts.unshift(`${tag}${testId}`);
      break;
    }

    let segment = tag;
    const parent: Element | null = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        (child) => child.tagName === current?.tagName,
      );
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        segment = `${tag}:nth-of-type(${index})`;
      }
    }

    parts.unshift(segment);
    current = parent;
    depth += 1;
  }

  return parts.join(' > ');
}

export function buildSelectorInfo(el: Element): SelectorInfo {
  const tagName = el.tagName.toLowerCase();
  const cssPath = buildCssPath(el);
  const ariaLabel = el.getAttribute('aria-label') ?? undefined;
  const name = el.getAttribute('name') ?? undefined;
  const placeholder = el.getAttribute('placeholder') ?? undefined;
  const role = getRole(el);
  const inputType =
    el instanceof HTMLInputElement ? el.type.toLowerCase() : undefined;
  const text =
    inputType === 'password' ? undefined : getShortText(el);

  let testId: string | undefined;
  let testIdSelector: string | undefined;
  for (const attr of TEST_ID_ATTRS) {
    const val = el.getAttribute(attr);
    if (val) {
      testId = val;
      testIdSelector = `[${attr}="${cssEscape(val)}"]`;
      break;
    }
  }

  let primary = cssPath;
  let strategy: SelectorInfo['strategy'] = 'css-path';

  if (testIdSelector) {
    primary = testIdSelector;
    strategy = 'data-testid';
  } else if (el.id && !DYNAMIC_ID_PATTERN.test(el.id)) {
    primary = `#${cssEscape(el.id)}`;
    strategy = 'id';
  } else if (ariaLabel) {
    primary = `${tagName}[aria-label="${cssEscape(ariaLabel)}"]`;
    strategy = 'aria-label';
  } else if (name) {
    primary = `${tagName}[name="${cssEscape(name)}"]`;
    strategy = 'name';
  } else if (role && text && text.length <= 40) {
    primary = `role=${role}[name="${text}"]`;
    strategy = 'role-text';
  } else if (text && text.length <= 36) {
    primary = `text="${text}"`;
    strategy = 'text';
  }

  return {
    primary,
    strategy,
    cssPath,
    testId,
    ariaLabel,
    role,
    name,
    placeholder,
    tagName,
    inputType,
    text,
  };
}
