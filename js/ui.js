/**
 * DOM toolkit: element creation, icons, toasts, dialogs, focus management.
 *
 * Security posture — this module is the *only* place allowed to build DOM,
 * and it never parses HTML strings. Text always goes through `textContent`,
 * attributes through `setAttribute`. There is no innerHTML anywhere in the
 * application, so imported or stored data cannot introduce markup or script.
 */

import { t } from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/* ============================================================
   Element creation
   ============================================================ */

/**
 * @param {string} tag
 * @param {object} [props]  className, text, attrs, dataset, on, plus direct properties
 * @param {Array<Node|string|null|undefined>} [children]
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;

    if (key === 'className') {
      node.className = value;
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'html') {
      throw new Error('el(): raw HTML is not supported — use text or child nodes');
    } else if (key === 'dataset') {
      for (const [dataKey, dataValue] of Object.entries(value)) {
        if (dataValue !== undefined && dataValue !== null) node.dataset[dataKey] = String(dataValue);
      }
    } else if (key === 'attrs') {
      for (const [attr, attrValue] of Object.entries(value)) {
        if (attrValue === undefined || attrValue === null || attrValue === false) continue;
        node.setAttribute(attr, attrValue === true ? '' : String(attrValue));
      }
    } else if (key === 'on') {
      for (const [type, handler] of Object.entries(value)) {
        if (typeof handler === 'function') node.addEventListener(type, handler);
      }
    } else if (key === 'style') {
      for (const [prop, styleValue] of Object.entries(value)) {
        if (prop.startsWith('--')) node.style.setProperty(prop, styleValue);
        else node.style[prop] = styleValue;
      }
    } else {
      node[key] = value;
    }
  }

  append(node, children);
  return node;
}

export function append(parent, children) {
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function frag(children) {
  return append(document.createDocumentFragment(), children);
}

/** Convenience for the common `<span class="x">text</span>`. */
export function span(className, text) {
  return el('span', { className, text });
}

/* ============================================================
   Icons
   ============================================================ */

/**
 * Stroke icons on a 24x24 grid. Entries are arrays of path `d` strings,
 * or `{circle: [cx, cy, r]}` for dots.
 */
const ICONS = {
  grid:     ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  ledger:   ['M3 7h18v10H3z', 'M6 10v4', 'M18 10v4', { circle: [12, 12, 2.4] }],
  wallet:   ['M3 8a2 2 0 0 1 2-2h13v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M16 12h2.5'],
  repeat:   ['M4 10a5 5 0 0 1 5-5h8', 'M14 2.5L17 5l-3 2.5', 'M20 14a5 5 0 0 1-5 5H7', 'M10 21.5L7 19l3-2.5'],
  target:   [{ circle: [12, 12, 8] }, { circle: [12, 12, 3.2] }],
  chart:    ['M4 4v16h16', 'M8 15l3.5-4.5L15 13l4.5-6'],
  settings: ['M4 7h9', 'M17 7h3', 'M4 12h4', 'M12 12h8', 'M4 17h11', 'M19 17h1',
             { circle: [15, 7, 2] }, { circle: [10, 12, 2] }, { circle: [17, 17, 2] }],
  plus:     ['M12 5v14', 'M5 12h14'],
  minus:    ['M5 12h14'],
  search:   [{ circle: [11, 11, 6.5] }, 'M16 16l4.5 4.5'],
  close:    ['M6 6l12 12', 'M18 6L6 18'],
  edit:     ['M4 20h4L19.2 8.8a2.1 2.1 0 0 0-3-3L5 17z'],
  trash:    ['M4 7h16', 'M9.5 7V4.5h5V7', 'M6.5 7l1 13h9l1-13', 'M10.5 11v5.5', 'M13.5 11v5.5'],
  left:     ['M15 5l-7 7 7 7'],
  right:    ['M9 5l7 7-7 7'],
  down:     ['M6 9.5l6 6 6-6'],
  check:    ['M5 12.5l4.5 4.5L19 7'],
  alert:    ['M12 4.5L21 20H3z', 'M12 10.5v4', 'M12 17.2v.4'],
  info:     [{ circle: [12, 12, 8.5] }, 'M12 11.5v5.5', 'M12 7.6v.4'],
  filter:   ['M4 6h16', 'M7 12h10', 'M10 18h4'],
  download: ['M12 4v11', 'M7.5 10.5L12 15l4.5-4.5', 'M4.5 19.5h15'],
  upload:   ['M12 15V4', 'M7.5 8.5L12 4l4.5 4.5', 'M4.5 19.5h15'],
  pause:    ['M9.5 5v14', 'M14.5 5v14'],
  play:     ['M8 5.5l10 6.5-10 6.5z'],
  calendar: ['M4 7h16v13H4z', 'M4 11.5h16', 'M8.5 4v4', 'M15.5 4v4'],
  arrowUp:  ['M12 19V5.5', 'M6.5 11L12 5.5 17.5 11'],
  arrowDown:['M12 5v13.5', 'M6.5 13L12 18.5 17.5 13'],
  trendUp:  ['M4 16.5l5-5 3.5 3L20 7', 'M14.5 7H20v5.5'],
  trendDown:['M4 7.5l5 5 3.5-3L20 17', 'M14.5 17H20v-5.5'],
  more:     [{ circle: [12, 5.5, 1.4] }, { circle: [12, 12, 1.4] }, { circle: [12, 18.5, 1.4] }],
  dots:     [{ circle: [6, 12, 1.4] }, { circle: [12, 12, 1.4] }, { circle: [18, 12, 1.4] }],
  home:     ['M4 11l8-6.5 8 6.5v9H4z', 'M10 20v-5h4v5'],
  basket:   ['M5 9h14l-1.6 10.5H6.6z', 'M9 9V6.2a3 3 0 0 1 6 0V9'],
  car:      ['M4.5 15.5h15', 'M6.5 15.5L8 10h8l1.5 5.5', 'M5 15.5v3h2.5v-3', 'M16.5 15.5v3H19v-3'],
  cutlery:  ['M7 4v6.5a2 2 0 0 0 4 0V4', 'M9 10.5V20', 'M17.5 4c-1.4 1.2-2 3-2 5s.6 3 2 3.2V20'],
  bolt:     ['M13.5 3L5.5 14H11l-.5 7 8-11H13z'],
  wifi:     ['M3.5 9a13 13 0 0 1 17 0', 'M6.8 12.4a8.4 8.4 0 0 1 10.4 0', 'M10 15.9a3.6 3.6 0 0 1 4 0', 'M12 19.3v.4'],
  bag:      ['M5 8h14l-1.2 12H6.2z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  heart:    ['M12 20s-7.2-4.6-7.2-9.4A4 4 0 0 1 12 8.2a4 4 0 0 1 7.2 2.4C19.2 15.4 12 20 12 20z'],
  briefcase:['M3 8h18v11.5H3z', 'M8.5 8V5.5h7V8', 'M3 13h18'],
  pen:      ['M4 20h4L19.2 8.8a2.1 2.1 0 0 0-3-3L5 17z', 'M14.5 7.5l3 3'],
  file:     ['M6 3.5h8l4 4V20.5H6z', 'M14 3.5v4h4', 'M9 13h6', 'M9 16.5h6'],
  flag:     ['M6 4v16.5', 'M6 5h11l-2 3.5L17 12H6'],
  bank:     ['M3.5 9.5L12 4.5l8.5 5', 'M5.5 10.5v7', 'M10 10.5v7', 'M14 10.5v7', 'M18.5 10.5v7', 'M3.5 19.5h17'],
  inbox:    ['M4 5h16v14H4z', 'M4 13h4l1.5 2.5h5L16 13h4']
};

/**
 * @param {keyof ICONS} name
 * @param {{size?: number, className?: string, strokeWidth?: number}} [options]
 */
export function icon(name, { size = 18, className = '', strokeWidth = 1.7 } = {}) {
  const shapes = ICONS[name] || ICONS.dots;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);

  for (const shape of shapes) {
    if (typeof shape === 'string') {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', shape);
      svg.appendChild(path);
    } else if (shape.circle) {
      const [cx, cy, r] = shape.circle;
      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', String(cx));
      circle.setAttribute('cy', String(cy));
      circle.setAttribute('r', String(r));
      if (r <= 1.5) circle.setAttribute('fill', 'currentColor');
      svg.appendChild(circle);
    }
  }
  return svg;
}

export function hasIcon(name) {
  return Object.prototype.hasOwnProperty.call(ICONS, name);
}

/** Icon-only button, always with an accessible name. */
export function iconButton(name, label, onClick, { danger = false, size = 17 } = {}) {
  return el('button', {
    type: 'button',
    className: `btn-icon${danger ? ' btn-icon--danger' : ''}`,
    attrs: { 'aria-label': label, title: label },
    on: { click: onClick }
  }, [icon(name, { size })]);
}

export function button(label, { variant = 'secondary', iconName = null, onClick, small = false, type = 'button', attrs = {} } = {}) {
  return el('button', {
    type,
    className: `btn btn--${variant}${small ? ' btn--sm' : ''}`,
    attrs,
    on: onClick ? { click: onClick } : {}
  }, [
    iconName ? icon(iconName, { size: small ? 15 : 17 }) : null,
    el('span', { text: t(label) })
  ]);
}

/* ============================================================
   Live region
   ============================================================ */

let announceTimer = null;

/** Announces a message to screen readers without moving focus. */
export function announce(message) {
  const region = document.getElementById('live-region');
  if (!region) return;
  // Clearing first makes repeated identical messages announce again.
  region.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { region.textContent = message; }, 60);
}

/* ============================================================
   Toasts
   ============================================================ */

const TOAST_MS = 5200;

/**
 * @param {string} message
 * @param {{variant?: 'default'|'error', action?: {label: string, onClick: Function}, duration?: number}} [options]
 */
export function toast(message, { variant = 'default', action = null, duration = TOAST_MS } = {}) {
  const host = document.getElementById('toaster');
  if (!host) return () => {};

  let timer = null;
  const node = el('div', {
    className: `toast${variant === 'error' ? ' toast--error' : ''}`,
    attrs: { role: variant === 'error' ? 'alert' : 'status' }
  }, [
    el('span', { className: 'toast__bar', attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'toast__text', text: message }),
    action
      ? el('button', {
          type: 'button',
          className: 'toast__action',
          text: action.label,
          on: {
            click: () => {
              dismiss();
              action.onClick();
            }
          }
        })
      : null
  ]);

  function dismiss() {
    clearTimeout(timer);
    node.remove();
  }

  host.appendChild(node);
  announce(message);
  timer = setTimeout(dismiss, duration);
  return dismiss;
}

/* ============================================================
   Dialogs
   ============================================================ */

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])'
].join(',');

/** Stack of open dialogs so nested dialogs behave sensibly. */
const dialogStack = [];

function focusableIn(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((node) => {
    return node.offsetWidth > 0 || node.offsetHeight > 0 || node === document.activeElement;
  });
}

let idSeed = 0;
function nextId(prefix) {
  idSeed += 1;
  return `${prefix}-${idSeed}`;
}

/**
 * Opens a modal dialog.
 *
 * @param {{
 *   title: string,
 *   description?: string,
 *   body: Node|Node[],
 *   footer?: Node|Node[],
 *   wide?: boolean,
 *   dismissible?: boolean,
 *   initialFocus?: string,
 *   onClose?: Function
 * }} options
 * @returns {{close: Function, root: HTMLElement, body: HTMLElement}}
 */
export function openDialog({
  title,
  description = '',
  body,
  footer = null,
  wide = false,
  dismissible = true,
  initialFocus = null,
  onClose = null
}) {
  const host = document.getElementById('dialog-root');
  const previouslyFocused = document.activeElement;
  const titleId = nextId('dlg-title');
  const descId = description ? nextId('dlg-desc') : null;

  const bodyNode = el('div', { className: 'dialog__body' }, Array.isArray(body) ? body : [body]);

  const closeButton = iconButton('close', 'Close dialog', () => close());

  const dialogNode = el('div', {
    className: `dialog${wide ? ' dialog--wide' : ''}`,
    attrs: {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      ...(descId ? { 'aria-describedby': descId } : {})
    }
  }, [
    el('div', { className: 'dialog__head' }, [
      el('div', { className: 'dialog__titles' }, [
        el('h2', { className: 'dialog__title', id: titleId, text: title }),
        description ? el('p', { className: 'dialog__desc', id: descId, text: description }) : null
      ]),
      dismissible ? closeButton : null
    ]),
    bodyNode,
    footer ? el('div', { className: 'dialog__foot' }, Array.isArray(footer) ? footer : [footer]) : null
  ]);

  const backdrop = el('div', {
    className: 'dialog-backdrop',
    on: {
      mousedown: (event) => {
        if (dismissible && event.target === backdrop) close();
      }
    }
  }, [dialogNode]);

  function onKeyDown(event) {
    // Only the topmost dialog reacts.
    if (dialogStack[dialogStack.length - 1] !== entry) return;

    if (event.key === 'Escape' && dismissible) {
      event.preventDefault();
      close();
      return;
    }

    if (event.key !== 'Tab') return;

    const focusables = focusableIn(dialogNode);
    if (!focusables.length) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && (active === first || !dialogNode.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  let closed = false;
  function close(result) {
    if (closed) return;
    closed = true;

    document.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();

    const index = dialogStack.indexOf(entry);
    if (index > -1) dialogStack.splice(index, 1);
    if (!dialogStack.length) document.body.style.removeProperty('overflow');

    // Return focus to whatever opened the dialog.
    if (previouslyFocused instanceof HTMLElement && document.contains(previouslyFocused)) {
      previouslyFocused.focus();
    }
    if (onClose) onClose(result);
  }

  const entry = { close, root: dialogNode, body: bodyNode };
  dialogStack.push(entry);

  host.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKeyDown, true);

  // Focus the requested control, else the first focusable, else the dialog.
  // Done synchronously: the node is already in the document, and deferring to
  // requestAnimationFrame would silently skip it whenever the tab is not
  // rendering — leaving keyboard users stranded outside the dialog.
  const target = initialFocus ? dialogNode.querySelector(initialFocus) : null;
  const fallback = focusableIn(dialogNode)[0];
  const toFocus = target || fallback || dialogNode;
  if (toFocus === dialogNode) dialogNode.setAttribute('tabindex', '-1');
  toFocus.focus();

  return entry;
}

/**
 * Destructive-action confirmation. Resolves true when confirmed.
 * @param {{title: string, message: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean, detail?: Node}} options
 */
export function confirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  detail = null
}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const dialog = openDialog({
      title,
      body: [el('p', { className: 'text-sm text-2', text: message }), detail],
      footer: [
        button(cancelLabel, { variant: 'ghost', onClick: () => dialog.close() }),
        button(confirmLabel, {
          variant: danger ? 'danger' : 'primary',
          onClick: () => { finish(true); dialog.close(); }
        })
      ],
      onClose: () => finish(false)
    });
  });
}

/* ============================================================
   Misc DOM helpers
   ============================================================ */

/** Renders `nodes` into `host`, replacing whatever was there. */
export function render(host, nodes) {
  clear(host);
  append(host, Array.isArray(nodes) ? nodes : [nodes]);
  return host;
}

export function emptyState({ iconName = 'inbox', title, text, action = null }) {
  return el('div', { className: 'empty' }, [
    el('div', { className: 'empty__icon' }, [icon(iconName, { size: 20 })]),
    el('p', { className: 'empty__title', text: title }),
    text ? el('p', { className: 'empty__text', text }) : null,
    action
  ]);
}

export function notice(message, { variant = 'info', title = '', iconName = 'info', action = null } = {}) {
  return el('div', { className: `notice notice--${variant}` }, [
    icon(iconName, { size: 17 }),
    el('div', {}, [
      title ? el('strong', { className: 'notice__title', text: title }) : null,
      el('span', { text: message })
    ]),
    action
  ]);
}

/** A `<div class="card">` with an optional header and actions. */
export function card({ title, actions = null, body, flush = false, headingLevel = 'h2', footer = null }) {
  return el('section', { className: 'card' }, [
    title
      ? el('div', { className: 'card__head' }, [
          el(headingLevel, { className: 'card__title', text: t(title) }),
          actions
        ])
      : null,
    el('div', { className: `card__body${flush ? ' card__body--flush' : ''}` }, Array.isArray(body) ? body : [body]),
    footer ? el('div', { className: 'card__foot' }, footer) : null
  ]);
}

/** Labelled form field. Returns `{ field, input, setError }`. */
export function field({ label, input, hint = '', id }) {
  input.id = id;
  const errorId = `${id}-error`;
  const errorNode = el('p', { className: 'field__error', id: errorId, hidden: true });
  const hintNode = hint ? el('p', { className: 'field__hint', text: hint }) : null;

  const wrapper = el('div', { className: 'field' }, [
    el('label', { className: 'field__label', text: t(label), attrs: { for: id } }),
    input,
    hintNode,
    errorNode
  ]);

  function setError(message) {
    if (message) {
      errorNode.hidden = false;
      clear(errorNode);
      append(errorNode, [icon('alert', { size: 13 }), el('span', { text: message })]);
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', errorId);
    } else {
      errorNode.hidden = true;
      clear(errorNode);
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }

  return { field: wrapper, input, setError };
}

export function select(options, { value = '', className = 'select' } = {}) {
  const node = el('select', { className });
  for (const option of options) {
    node.appendChild(el('option', {
      value: option.value,
      text: option.label,
      attrs: option.disabled ? { disabled: true } : {}
    }));
  }
  node.value = value;
  return node;
}

/** Segmented control. `onChange` receives the chosen option id. */
export function segmented(options, activeId, onChange, { label = '' } = {}) {
  const group = el('div', { className: 'segmented', attrs: { role: 'group', ...(label ? { 'aria-label': label } : {}) } });
  for (const option of options) {
    group.appendChild(el('button', {
      type: 'button',
      className: 'segmented__opt',
      text: option.label,
      attrs: { 'aria-pressed': String(option.id === activeId) },
      on: { click: () => onChange(option.id) }
    }));
  }
  return group;
}

/**
 * Progress bar that communicates its state through text as well as colour.
 * `state` is 'normal' | 'warn' | 'over'.
 */
export function progressBar(ratio, state = 'normal', { label = '' } = {}) {
  const pct = Math.max(0, Math.min(ratio, 1)) * 100;
  return el('div', {
    className: `progress${state === 'normal' ? '' : ` progress--${state}`}`,
    attrs: {
      role: 'progressbar',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(Math.round(Math.max(0, ratio) * 100)),
      ...(label ? { 'aria-label': label } : { 'aria-hidden': 'true' })
    }
  }, [
    el('div', { className: 'progress__fill', style: { width: `${pct}%` } })
  ]);
}

/** Media query as a subscribable value. */
export function watchMedia(query, onChange) {
  const mql = window.matchMedia(query);
  const handler = (event) => onChange(event.matches);
  mql.addEventListener('change', handler);
  return { matches: () => mql.matches, stop: () => mql.removeEventListener('change', handler) };
}
