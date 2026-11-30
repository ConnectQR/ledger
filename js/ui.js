/* Little Ledger · Ahorro — componentes de interfaz.
 *
 *   el(tag, attrs, ...children)   crea DOM sin innerHTML (apto para datos del usuario)
 *   openSheet({ title, fields, submitLabel, onSubmit })  hoja inferior con formulario
 *   confirmDialog(message)        Promise<boolean>
 *   toast(message)                aviso breve abajo
 */

import { parseAmount } from './format.js';
import { icon as drawIcon, CATEGORY_ICONS } from './icons.js';

/* ------------------------------------------------------------------ *
 * el
 * ------------------------------------------------------------------ */

export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);

  if (attrs && typeof attrs === 'object') {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;

      if (key === 'class' || key === 'className') {
        node.className = String(value);
      } else if (key === 'style' && typeof value === 'object') {
        for (const [prop, styleValue] of Object.entries(value)) {
          if (styleValue === null || styleValue === undefined || styleValue === '') continue;
          if (prop.startsWith('--')) node.style.setProperty(prop, String(styleValue));
          else node.style[prop] = styleValue;
        }
      } else if (key === 'dataset' && typeof value === 'object') {
        Object.assign(node.dataset, value);
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }

  appendChildren(node, children);
  return node;
}

function appendChildren(node, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) {
      appendChildren(node, child);
    } else if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
}

/* ------------------------------------------------------------------ *
 * Estado compartido de capas (scroll y Escape)
 * ------------------------------------------------------------------ */

const layers = [];
let scrollLocked = false;

function pushLayer(close) {
  layers.push(close);
  if (!scrollLocked) {
    document.body.classList.add('is-locked');
    scrollLocked = true;
  }
  if (layers.length === 1) document.addEventListener('keydown', onLayerKeydown);
}

function popLayer(close) {
  const index = layers.indexOf(close);
  if (index !== -1) layers.splice(index, 1);
  if (layers.length === 0) {
    document.removeEventListener('keydown', onLayerKeydown);
    document.body.classList.remove('is-locked');
    scrollLocked = false;
  }
}

function onLayerKeydown(event) {
  if (event.key !== 'Escape' || layers.length === 0) return;
  event.preventDefault();
  const close = layers[layers.length - 1];
  close();
}

/* ------------------------------------------------------------------ *
 * openSheet
 * ------------------------------------------------------------------ */

let sheetCount = 0;

export function openSheet({ title, fields = [], submitLabel = 'Guardar', onSubmit } = {}) {
  const uid = `sheet-${++sheetCount}`;
  const controls = new Map();
  let closed = false;
  let returnFocus = document.activeElement;

  const errorText = el('p', { class: 'sheet-error', role: 'alert' });

  const form = el(
    'form',
    { class: 'sheet-form', novalidate: true },
    fields.map((field, index) => buildField(uid, index, field, controls)),
    errorText,
    el(
      'div',
      { class: 'sheet-actions' },
      el('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancelar'),
      el('button', { class: 'btn btn-stamp', type: 'submit' }, submitLabel)
    )
  );

  const sheet = el(
    'section',
    {
      class: 'sheet',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': `${uid}-title`,
    },
    el('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 'sheet-head' },
      el('h2', { id: `${uid}-title` }, title || ''),
      el(
        'button',
        {
          class: 'sheet-close',
          type: 'button',
          'aria-label': 'Cerrar',
          onclick: () => close(),
        },
        '×'
      )
    ),
    form
  );

  const backdrop = el(
    'div',
    {
      class: 'sheet-backdrop',
      onclick: (event) => {
        if (event.target === backdrop) close();
      },
    },
    sheet
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (closed) return;

    errorText.textContent = '';

    let values;
    try {
      values = readValues(fields, controls);
    } catch (error) {
      errorText.textContent = error.message;
      error.focus?.focus();
      return;
    }

    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    const originalLabel = submitButton.textContent;
    submitButton.textContent = 'Guardando…';

    try {
      const result = await onSubmit?.(values);
      if (result === null || result === undefined || result === true) {
        close();
        return;
      }
      errorText.textContent = String(result);
    } catch (error) {
      errorText.textContent = error?.message ? String(error.message) : 'No se pudo guardar.';
    } finally {
      if (!closed) {
        submitButton.disabled = false;
        submitButton.textContent = originalLabel;
      }
    }
  });

  document.body.appendChild(backdrop);
  pushLayer(close);

  const firstControl = form.querySelector('input, select, textarea');
  if (firstControl) {
    requestAnimationFrame(() => {
      if (!closed) firstControl.focus({ preventScroll: true });
    });
  }

  function close() {
    if (closed) return;
    closed = true;
    popLayer(close);

    backdrop.classList.add('is-closing');
    const remove = () => backdrop.remove();
    if (prefersReducedMotion()) remove();
    else setTimeout(remove, 190);

    if (returnFocus && typeof returnFocus.focus === 'function' && returnFocus.isConnected) {
      returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
  }

  return { close };
}

function buildField(uid, index, field, controls) {
  const id = `${uid}-f${index}`;
  const name = field?.name || `campo-${index}`;
  const label = el('label', { for: id }, field?.label || name);

  let control;

  switch (field?.type) {
    case 'money':
      control = el('input', {
        id,
        name,
        type: 'text',
        inputmode: 'decimal',
        autocomplete: 'off',
        placeholder: '0,00',
        value: moneyInputValue(field.value),
      });
      break;
    case 'month':
      control = el('input', {
        id,
        name,
        type: 'month',
        placeholder: 'AAAA-MM',
        value: typeof field.value === 'string' ? field.value : '',
      });
      break;
    case 'date':
      control = el('input', {
        id,
        name,
        type: 'date',
        value: typeof field.value === 'string' ? field.value : '',
      });
      break;
    case 'select':
      control = buildSelect(id, name, field);
      break;
    default:
      control = el('input', {
        id,
        name,
        type: 'text',
        autocomplete: 'off',
        value: typeof field?.value === 'string' || typeof field?.value === 'number'
          ? String(field.value)
          : '',
      });
      break;
  }

  controls.set(name, { field, control });
  return el('div', { class: 'field' }, label, control);
}

function buildSelect(id, name, field) {
  const options = Array.isArray(field.options) ? field.options : [];
  const select = el('select', { id, name });
  const values = [];

  for (const option of options) {
    const value = option && typeof option === 'object' ? option.value : option;
    const text = option && typeof option === 'object' ? option.label ?? value : option;
    values.push(String(value));
    select.appendChild(el('option', { value: String(value) }, String(text)));
  }

  const wanted = field.value !== undefined && field.value !== null ? String(field.value) : '';
  if (wanted && values.includes(wanted)) select.value = wanted;
  else if (values.length > 0) select.value = values[0];

  return select;
}

function readValues(fields, controls) {
  const values = {};

  for (const field of fields) {
    const entry = controls.get(field.name);
    if (!entry) continue;

    const { control } = entry;
    const raw = String(control.value ?? '').trim();

    if (field.type === 'money') {
      if (raw === '') throw fieldError('Escribe un monto.', control);
      const cents = parseAmount(raw);
      if (!Number.isFinite(cents)) {
        throw fieldError('Escribe un monto válido, por ejemplo 1.800,00.', control);
      }
      values[field.name] = cents;
    } else if (field.type === 'month') {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) {
        throw fieldError('Elige un mes válido (AAAA-MM).', control);
      }
      values[field.name] = raw;
    } else if (field.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        throw fieldError('Elige una fecha válida.', control);
      }
      values[field.name] = raw;
    } else {
      values[field.name] = raw;
    }
  }

  return values;
}

function fieldError(message, control) {
  const error = new Error(message);
  error.focus = control;
  return error;
}

function moneyInputValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return (value / 100).toFixed(2).replace('.', ',');
  }
  return typeof value === 'string' ? value : '';
}

/* ------------------------------------------------------------------ *
 * confirmDialog
 * ------------------------------------------------------------------ */

export function confirmDialog(message, options = {}) {
  const confirmLabel = options.confirmLabel || 'Aceptar';
  const cancelLabel = options.cancelLabel || 'Cancelar';

  return new Promise((resolve) => {
    const returnFocus = document.activeElement;
    let settled = false;

    const cancelButton = el('button', { class: 'btn', type: 'button' }, cancelLabel);
    const confirmButton = el(
      'button',
      { class: 'btn btn-stamp', type: 'button' },
      confirmLabel
    );

    const backdrop = el(
      'div',
      {
        class: 'dialog-backdrop',
        onclick: (event) => {
          if (event.target === backdrop) settle(false);
        },
      },
      el(
        'section',
        {
          class: 'dialog',
          role: 'alertdialog',
          'aria-modal': 'true',
          'aria-describedby': 'll-dialog-msg',
        },
        el('p', { class: 'dialog-msg', id: 'll-dialog-msg' }, message),
        el('div', { class: 'dialog-actions' }, cancelButton, confirmButton)
      )
    );

    cancelButton.addEventListener('click', () => settle(false));
    confirmButton.addEventListener('click', () => settle(true));

    document.body.appendChild(backdrop);
    pushLayer(close);
    requestAnimationFrame(() => {
      if (!settled) cancelButton.focus({ preventScroll: true });
    });

    function settle(answer) {
      if (settled) return;
      settled = true;
      close();
      resolve(answer);
    }

    function close() {
      popLayer(close);
      backdrop.classList.add('is-closing');
      const remove = () => backdrop.remove();
      if (prefersReducedMotion()) remove();
      else setTimeout(remove, 160);

      if (returnFocus && typeof returnFocus.focus === 'function' && returnFocus.isConnected) {
        returnFocus.focus({ preventScroll: true });
      }
    }
  });
}

/* ------------------------------------------------------------------ *
 * toast
 * ------------------------------------------------------------------ */

const TOAST_MS = 2600;
const TOAST_FADE_MS = 220;

export function toast(message) {
  const region = ensureToastRegion();
  const node = el('div', { class: 'toast', role: 'status' }, message);
  region.appendChild(node);

  requestAnimationFrame(() => node.classList.add('is-visible'));

  setTimeout(() => {
    node.classList.remove('is-visible');
    const remove = () => node.remove();
    if (prefersReducedMotion()) remove();
    else setTimeout(remove, TOAST_FADE_MS);
  }, TOAST_MS);
}

function ensureToastRegion() {
  let region = document.getElementById('ll-toasts');
  if (!region) {
    region = el('div', {
      id: 'll-toasts',
      class: 'toast-region',
      'aria-live': 'polite',
      'aria-atomic': 'false',
    });
    document.body.appendChild(region);
  }
  return region;
}

/* ------------------------------------------------------------------ *
 * Utilidades
 * ------------------------------------------------------------------ */

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/* ================================================================== *
 * Kit de Little Ledger (L3)
 *
 *   COLORS                                 paleta propia para categorías y cuentas
 *   applyTheme('dark'|'light'|'system')    fija data-theme en <html>
 *   evaluateExpression('12,5+3×2')         → centavos (entero) o null
 *   keypad({ value, onChange, onDone, doneLabel, display })
 *   chips({ options, value, multiple, scroll, onChange, label })
 *   segmented({ options, value, onChange, label })
 *   periodPicker({ kind, label, kinds, from, to, onKind, onShift, onToday, onRange })
 *   donut(data, { size, thickness, centerLabel, centerValue, onSelect })
 *   bars(series, { height, showNet, formatValue, onSelect })
 *   txRow(tx, { category, account, toAccount, goal, href, onClick, compact, showDate, hidden })
 *   iconPicker({ value, color, names, onChange })
 *   colorPicker({ value, colors, onChange })
 *   toggle({ checked, label, hint, onChange })
 *   search({ placeholder, value, delay, onInput })
 *   emptyState({ icon, title, text, action })
 *   icon(name, opts)  (reexporta icons.js)   formatCents(cents, { sign })
 *
 * Los componentes devuelven un HTMLElement. Los que guardan estado exponen
 * en el propio elemento getValue() / setValue() (o update() en periodPicker).
 * Todo el texto entra por textContent: aptos para datos del usuario.
 * ================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

export const COLORS = Object.freeze([
  '#E0684C', '#D99A3E', '#C9B458', '#8FAE6E', '#4FA08F', '#5E9CC0',
  '#7B86CF', '#A77BC2', '#C9719A', '#B4876A', '#8C9A9E', '#D7C9A7',
]);

function svgEl(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function centsText(cents, { sign = false } = {}) {
  const value = Math.round(Number(cents) || 0);
  const abs = Math.abs(value);
  const units = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const text = `Bs ${units},${String(abs % 100).padStart(2, '0')}`;
  if (value < 0) return `− ${text}`;
  return sign && value > 0 ? `+ ${text}` : text;
}

function compactNumber(cents) {
  const value = Math.abs(Number(cents) || 0) / 100;
  const sign = cents < 0 ? '−' : '';
  if (value >= 1e6) return `${sign}${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1).replace('.', ',')} M`;
  if (value >= 1e3) return `${sign}${(value / 1e3).toFixed(value >= 1e4 ? 0 : 1).replace('.', ',')} mil`;
  return `${sign}${Math.round(value)}`;
}

let uidCount = 0;
const uid = (prefix) => `${prefix}-${++uidCount}`;

/* ------------------------------------------------------------------ *
 * Tema
 * ------------------------------------------------------------------ */

const THEME_COLORS = { dark: '#141210', light: '#F4EEDF' };

export function applyTheme(theme) {
  const value = theme === 'light' || theme === 'system' ? theme : 'dark';
  const root = document.documentElement;
  root.dataset.theme = value;

  let resolved = value;
  if (value === 'system') {
    const light = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: light)').matches;
    resolved = light ? 'light' : 'dark';
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[resolved]);
  return resolved;
}

/* ------------------------------------------------------------------ *
 * Calculadora del teclado
 * ------------------------------------------------------------------ */

const OPS = { '+': '+', '-': '−', '−': '−', '*': '×', 'x': '×', '×': '×', '/': '÷', '÷': '÷' };

/* Convierte "12,5+3×2" en centavos (enteros), respetando × ÷ antes que + −.
 * Acepta coma o punto decimal. Un operador al final se ignora.
 * Devuelve null si la expresión está vacía, es inválida o divide por cero. */
export function evaluateExpression(expression) {
  const source = String(expression ?? '').replace(/\s+/g, '');
  if (!source) return null;

  const tokens = [];
  let number = '';
  for (const char of source) {
    if (/[0-9]/.test(char) || char === ',' || char === '.') {
      number += char === '.' ? ',' : char;
      continue;
    }
    const op = OPS[char];
    if (!op) return null;
    if (number === '') {
      if (tokens.length === 0 && op === '−') { number = '-'; continue; }
      return null;
    }
    tokens.push(number, op);
    number = '';
  }
  if (number !== '' && number !== '-') tokens.push(number);
  else if (tokens.length) tokens.pop();
  if (!tokens.length) return null;

  const values = [];
  const ops = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (i % 2 === 1) { ops.push(tokens[i]); continue; }
    const text = tokens[i];
    if (!/^-?\d*(,\d*)?$/.test(text) || /^-?,?$/.test(text)) return null;
    const value = Number(text.replace(',', '.'));
    if (!Number.isFinite(value)) return null;
    values.push(value);
  }

  const sumValues = [values[0]];
  const sumOps = [];
  for (let i = 0; i < ops.length; i += 1) {
    const next = values[i + 1];
    if (ops[i] === '×') sumValues[sumValues.length - 1] *= next;
    else if (ops[i] === '÷') {
      if (next === 0) return null;
      sumValues[sumValues.length - 1] /= next;
    } else {
      sumOps.push(ops[i]);
      sumValues.push(next);
    }
  }
  let total = sumValues[0];
  for (let i = 0; i < sumOps.length; i += 1) {
    total = sumOps[i] === '+' ? total + sumValues[i + 1] : total - sumValues[i + 1];
  }

  const cents = Math.round(total * 100 + (total >= 0 ? 1e-9 : -1e-9));
  return Number.isSafeInteger(cents) ? cents : null;
}

function centsToExpression(cents) {
  const value = Math.round(Number(cents));
  if (!Number.isFinite(value) || value === 0) return '';
  const abs = Math.abs(value);
  const units = Math.floor(abs / 100);
  const decimals = abs % 100;
  const text = decimals ? `${units},${String(decimals).padStart(2, '0').replace(/0$/, '')}` : String(units);
  return value < 0 ? `-${text}` : text;
}

function prettyExpression(expression) {
  return expression.replace(/-/g, '−').replace(/\d+/g, (digits, offset, whole) => {
    if (whole[offset - 1] === ',') return digits;
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  });
}

const KEYPAD_LAYOUT = [
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '−'],
  [',', '0', 'back', '+'],
];

export function keypad({ value = 0, onChange, onDone, doneLabel = 'Listo', display = true } = {}) {
  let expression = centsToExpression(value);

  const exprLine = el('div', { class: 'keypad-expr', 'aria-hidden': 'true' });
  const amountLine = el('output', { class: 'keypad-amount num', 'aria-live': 'polite' });
  const displayEl = el('div', { class: 'keypad-display' }, exprLine, amountLine);

  const lastNumber = () => expression.split(/[+−×÷]/).pop();
  const endsWithOp = () => /[+−×÷]$/.test(expression);
  const hasOps = () => /[+−×÷]/.test(expression.replace(/^-/, ''));

  function press(key) {
    if (/^\d$/.test(key)) {
      const current = lastNumber();
      const [intPart, decPart] = current.replace('-', '').split(',');
      if (decPart !== undefined && decPart.length >= 2) return;
      if (decPart === undefined && intPart.length >= 9) return;
      if (current === '0' || current === '-0') expression = expression.slice(0, -1);
      expression += key;
    } else if (key === ',') {
      const current = lastNumber();
      if (current.includes(',')) return;
      expression += current === '' || current === '-' ? '0,' : ',';
    } else if (key in OPS) {
      const op = OPS[key];
      if (expression === '' || expression === '-') return;
      if (endsWithOp()) expression = expression.slice(0, -1);
      if (expression.endsWith(',')) expression = expression.slice(0, -1);
      expression += op;
    } else if (key === 'back') {
      expression = expression.slice(0, -1);
    } else if (key === 'clear') {
      expression = '';
    } else if (key === '=') {
      const cents = evaluateExpression(expression);
      expression = cents === null ? '' : centsToExpression(cents);
    } else if (key === 'done') {
      const cents = evaluateExpression(expression);
      if (hasOps()) expression = cents === null ? '' : centsToExpression(cents);
      paint();
      onDone?.(cents ?? 0);
      return;
    } else {
      return;
    }
    paint();
    onChange?.(evaluateExpression(expression) ?? 0, expression);
  }

  function paint() {
    const cents = evaluateExpression(expression) ?? 0;
    exprLine.textContent = hasOps() ? prettyExpression(expression) : '';
    amountLine.textContent = centsText(cents);
    amountLine.classList.toggle('is-empty', expression === '');
    equals.disabled = !hasOps();
  }

  const keyLabel = { back: '⌫' };
  const ariaLabel = { back: 'Borrar', '÷': 'Dividir', '×': 'Multiplicar', '−': 'Restar', '+': 'Sumar', ',': 'Coma decimal' };

  const grid = el(
    'div',
    { class: 'keypad-keys' },
    KEYPAD_LAYOUT.flat().map((key) =>
      el(
        'button',
        {
          type: 'button',
          class: `keypad-key${key in OPS ? ' is-op' : ''}${key === 'back' ? ' is-back' : ''}`,
          'aria-label': ariaLabel[key] || key,
          dataset: { key },
          onclick: () => press(key),
        },
        keyLabel[key] || key
      )
    )
  );

  const equals = el('button', { type: 'button', class: 'keypad-key is-eq', 'aria-label': 'Calcular', onclick: () => press('=') }, '=');
  const clear = el('button', { type: 'button', class: 'keypad-key is-clear', onclick: () => press('clear') }, 'C');
  const done = onDone
    ? el('button', { type: 'button', class: 'btn btn-stamp keypad-done', onclick: () => press('done') }, doneLabel)
    : null;

  const root = el(
    'div',
    {
      class: 'keypad',
      tabindex: '0',
      role: 'group',
      'aria-label': 'Teclado de importe',
      onkeydown: (event) => {
        if (event.target !== event.currentTarget && event.target.tagName !== 'BUTTON') return;
        const map = { Backspace: 'back', Delete: 'clear', Escape: 'clear', Enter: onDone ? 'done' : '=', '=': '=', '.': ',' };
        const key = map[event.key] || (/^[\d,+\-*/x×÷]$/.test(event.key) ? event.key : null);
        if (!key) return;
        event.preventDefault();
        press(key);
      },
    },
    display ? displayEl : null,
    grid,
    el('div', { class: `keypad-foot${done ? ' has-done' : ''}` }, clear, equals, done)
  );

  root.displayEl = displayEl;
  root.getValue = () => evaluateExpression(expression) ?? 0;
  root.getExpression = () => expression;
  root.setValue = (cents) => { expression = centsToExpression(cents); paint(); };
  root.press = press;
  paint();
  return root;
}

/* ------------------------------------------------------------------ *
 * Chips y control segmentado
 * ------------------------------------------------------------------ */

function normalizeOptions(options) {
  return (options || []).map((option) =>
    option && typeof option === 'object'
      ? { ...option, value: String(option.value), label: option.label ?? String(option.value) }
      : { value: String(option), label: String(option) }
  );
}

function toSet(value) {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return new Set(list.map(String));
}

export function chips({ options = [], value, multiple = false, scroll = false, onChange, label } = {}) {
  const items = normalizeOptions(options);
  let selected = toSet(value);

  const root = el('div', {
    class: `chips${scroll ? ' is-scroll' : ''}`,
    role: multiple ? 'group' : 'radiogroup',
    'aria-label': label || null,
  });

  const buttons = items.map((item) =>
    el(
      'button',
      {
        type: 'button',
        class: 'chip',
        role: multiple ? 'checkbox' : 'radio',
        dataset: { value: item.value },
        style: item.color ? { '--cat': item.color } : null,
        onclick: () => {
          if (multiple) {
            if (selected.has(item.value)) selected.delete(item.value);
            else selected.add(item.value);
          } else {
            selected = new Set([item.value]);
          }
          paint();
          onChange?.(root.getValue(), item);
        },
      },
      item.icon ? drawIcon(item.icon, { size: 18 }) : null,
      el('span', null, item.label)
    )
  );
  root.append(...buttons);

  function paint() {
    for (const button of buttons) {
      const on = selected.has(button.dataset.value);
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }

  root.getValue = () => (multiple ? [...selected] : [...selected][0] ?? null);
  root.setValue = (next) => { selected = toSet(next); paint(); };
  paint();
  return root;
}

export function segmented({ options = [], value, onChange, label } = {}) {
  const items = normalizeOptions(options);
  let current = value !== undefined && value !== null ? String(value) : items[0]?.value;

  const root = el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label || null });
  const select = (item, focus) => {
    if (current === item.value) return;
    current = item.value;
    paint();
    if (focus) buttons.find((b) => b.dataset.value === current)?.focus();
    onChange?.(current, item);
  };
  const buttons = items.map((item) =>
    el(
      'button',
      {
        type: 'button',
        role: 'radio',
        class: 'segmented-item',
        dataset: { value: item.value },
        onclick: () => select(item, false),
        onkeydown: (event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          const index = items.findIndex((it) => it.value === current);
          const step = event.key === 'ArrowRight' ? 1 : -1;
          select(items[(index + step + items.length) % items.length], true);
        },
      },
      item.label
    )
  );
  root.append(...buttons);

  function paint() {
    for (const button of buttons) {
      const on = button.dataset.value === current;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-checked', on ? 'true' : 'false');
      button.tabIndex = on ? 0 : -1;
    }
  }

  root.getValue = () => current;
  root.setValue = (next) => { current = String(next); paint(); };
  paint();
  return root;
}

/* ------------------------------------------------------------------ *
 * Selector de período. Solo dibuja: la vista calcula los rangos con
 * periods.js y le pasa la etiqueta con update({ label }).
 * ------------------------------------------------------------------ */

export const PERIOD_KINDS = Object.freeze([
  { value: 'day', label: 'Día' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mes' },
  { value: 'year', label: 'Año' },
  { value: 'custom', label: 'Rango' },
]);

export function periodPicker({
  kind = 'month', label = '', kinds, from = '', to = '',
  onKind, onShift, onToday, onRange,
} = {}) {
  const allowed = kinds ? PERIOD_KINDS.filter((k) => kinds.includes(k.value)) : PERIOD_KINDS;
  const state = { kind, label };

  const seg = segmented({
    options: allowed,
    value: kind,
    label: 'Período',
    onChange: (next) => { state.kind = next; paint(); onKind?.(next); },
  });

  const labelEl = el('span', { class: 'period-label', 'aria-live': 'polite' });
  const prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Período anterior', onclick: () => onShift?.(-1) }, drawIcon('izquierda', { size: 20 }));
  const next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Período siguiente', onclick: () => onShift?.(1) }, drawIcon('derecha', { size: 20 }));
  const todayBtn = el('button', { type: 'button', class: 'btn btn-small period-today', onclick: () => onToday?.() }, 'Hoy');

  const fromId = uid('period-from');
  const toId = uid('period-to');
  const fromInput = el('input', { id: fromId, type: 'date', value: from });
  const toInput = el('input', { id: toId, type: 'date', value: to });
  const emitRange = () => {
    const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (ok(fromInput.value) && ok(toInput.value)) {
      const [a, b] = [fromInput.value, toInput.value].sort();
      onRange?.(a, b);
    }
  };
  fromInput.addEventListener('change', emitRange);
  toInput.addEventListener('change', emitRange);

  const stepRow = el('div', { class: 'period-step' }, prev, labelEl, next, todayBtn);
  const rangeRow = el(
    'div',
    { class: 'period-range' },
    el('span', { class: 'period-field' }, el('label', { for: fromId }, 'Desde'), fromInput),
    el('span', { class: 'period-field' }, el('label', { for: toId }, 'Hasta'), toInput)
  );

  const root = el('div', { class: 'period-picker' }, seg, stepRow, rangeRow);

  function paint() {
    labelEl.textContent = state.label;
    const custom = state.kind === 'custom';
    rangeRow.hidden = !custom;
    prev.hidden = custom;
    next.hidden = custom;
  }

  root.update = (patch = {}) => {
    if (patch.kind !== undefined) { state.kind = patch.kind; seg.setValue(patch.kind); }
    if (patch.label !== undefined) state.label = patch.label;
    if (patch.from !== undefined) fromInput.value = patch.from;
    if (patch.to !== undefined) toInput.value = patch.to;
    paint();
  };
  root.getValue = () => ({ kind: state.kind, from: fromInput.value, to: toInput.value });
  paint();
  return root;
}

/* ------------------------------------------------------------------ *
 * Dona (SVG). data: [{ label, value, color }] con value > 0.
 * ------------------------------------------------------------------ */

export function donut(data = [], {
  size = 200, thickness = 24, centerLabel = '', centerValue = '', onSelect, label = 'Gráfico por categoría',
} = {}) {
  const items = (data || []).filter((d) => Number(d?.value) > 0);
  const total = items.reduce((sum, d) => sum + Number(d.value), 0);
  const stroke = (thickness / size) * 100;      // grosor en unidades del viewBox 100×100
  const radius = 50 - stroke / 2 - 1;
  const circumference = 2 * Math.PI * radius;
  const gap = items.length > 1 ? 0.9 : 0;

  const svg = svgEl('svg', {
    viewBox: '0 0 100 100',
    width: size,
    height: size,
    class: 'donut-svg',
    role: 'img',
    'aria-label': label,
  });
  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: radius, class: 'donut-track', 'stroke-width': stroke, fill: 'none' }));

  let offset = 0;
  items.forEach((item, index) => {
    const length = (Number(item.value) / total) * circumference;
    const visible = Math.max(length - gap, 0.4);
    const segment = svgEl('circle', {
      cx: 50, cy: 50, r: radius,
      fill: 'none',
      stroke: item.color || COLORS[index % COLORS.length],
      'stroke-width': stroke,
      'stroke-dasharray': `${visible.toFixed(3)} ${(circumference - visible).toFixed(3)}`,
      'stroke-dashoffset': (-offset).toFixed(3),
      transform: 'rotate(-90 50 50)',
      class: `donut-seg${onSelect ? ' is-link' : ''}`,
      onclick: onSelect ? () => onSelect(item, index) : null,
    });
    const pct = Math.round((Number(item.value) / total) * 1000) / 10;
    segment.appendChild(svgEl('title', null, `${item.label ?? ''}: ${String(pct).replace('.', ',')} %`));
    svg.appendChild(segment);
    offset += length;
  });

  const center = el(
    'div',
    { class: 'donut-center' },
    centerLabel ? el('span', { class: 'donut-center-label' }, centerLabel) : null,
    centerValue !== '' && centerValue !== null ? el('span', { class: 'donut-center-value num' }, centerValue) : null
  );

  return el(
    'figure',
    { class: `donut${total ? '' : ' is-empty'}`, style: { '--donut-size': `${size}px` } },
    svg,
    center
  );
}

/* ------------------------------------------------------------------ *
 * Barras (SVG). series: [{ label, income, expense, net }] en centavos.
 * ------------------------------------------------------------------ */

export function bars(series = [], {
  height = 190, showNet = true, formatValue = compactNumber, onSelect, label = 'Ingresos y gastos',
} = {}) {
  const points = (series || []).map((p) => {
    const income = Math.max(0, Number(p?.income) || 0);
    const expense = Math.max(0, Number(p?.expense) || 0);
    const net = Number.isFinite(Number(p?.net)) ? Number(p.net) : income - expense;
    return { label: String(p?.label ?? ''), income, expense, net };
  });

  const W = 340;
  const H = height;
  const left = 40;
  const right = 6;
  const top = 10;
  const bottom = 22;
  const plotW = W - left - right;
  const plotH = H - top - bottom;

  let max = Math.max(0, ...points.map((p) => Math.max(p.income, p.expense, showNet ? p.net : 0)));
  const min = showNet ? Math.min(0, ...points.map((p) => p.net)) : 0;
  if (max === min) max = min + 100;
  const span = max - min;
  const y = (v) => top + plotH - ((v - min) / span) * plotH;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'bars-svg',
    role: 'img',
    'aria-label': label,
  });

  const guides = [max, (max + min) / 2, 0];
  if (min < 0) guides.push(min);
  for (const value of guides) {
    const yy = y(value);
    svg.appendChild(svgEl('line', { x1: left, x2: W - right, y1: yy, y2: yy, class: value === 0 ? 'bars-zero' : 'bars-grid' }));
    svg.appendChild(svgEl('text', { x: left - 5, y: yy + 3, class: 'bars-axis', 'text-anchor': 'end' }, value === 0 ? '0' : formatValue(value)));
  }

  const n = Math.max(points.length, 1);
  const slot = plotW / n;
  const barW = Math.max(1.5, Math.min(14, slot * 0.36));
  const labelEvery = Math.ceil(n / 8);
  const cxOf = (i) => left + slot * i + slot / 2;

  points.forEach((p, i) => {
    const cx = cxOf(i);
    const group = svgEl('g', {
      class: `bars-slot${onSelect ? ' is-link' : ''}`,
      onclick: onSelect ? () => onSelect(p, i) : null,
    });
    group.appendChild(svgEl('rect', { x: left + slot * i, y: top, width: slot, height: plotH, class: 'bars-hit' }));
    if (p.income > 0) {
      group.appendChild(svgEl('rect', { x: cx - barW - 0.5, y: y(p.income), width: barW, height: Math.max(0.5, y(0) - y(p.income)), rx: 1, class: 'bars-income' }));
    }
    if (p.expense > 0) {
      group.appendChild(svgEl('rect', { x: cx + 0.5, y: y(p.expense), width: barW, height: Math.max(0.5, y(0) - y(p.expense)), rx: 1, class: 'bars-expense' }));
    }
    group.appendChild(svgEl('title', null,
      `${p.label} · Ingresos ${centsText(p.income)} · Gastos ${centsText(p.expense)} · Resultado ${centsText(p.net)}`));
    svg.appendChild(group);

    if (i % labelEvery === 0) {
      svg.appendChild(svgEl('text', { x: cx, y: H - 6, class: 'bars-axis', 'text-anchor': 'middle' }, p.label));
    }
  });

  if (showNet && points.length) {
    if (points.length > 1) {
      const coords = points.map((p, i) => `${cxOf(i).toFixed(1)},${y(p.net).toFixed(1)}`).join(' ');
      svg.appendChild(svgEl('polyline', { points: coords, class: 'bars-net', fill: 'none' }));
    }
    points.forEach((p, i) => {
      svg.appendChild(svgEl('circle', { cx: cxOf(i), cy: y(p.net), r: 2.4, class: `bars-net-dot${p.net < 0 ? ' is-neg' : ''}` }));
    });
  }

  const legend = el(
    'figcaption',
    { class: 'bars-legend' },
    el('span', { class: 'bars-key is-income' }, 'Ingresos'),
    el('span', { class: 'bars-key is-expense' }, 'Gastos'),
    showNet ? el('span', { class: 'bars-key is-net' }, 'Resultado') : null
  );

  return el('figure', { class: `bars${points.length ? '' : ' is-empty'}` }, svg, legend);
}

/* ------------------------------------------------------------------ *
 * Fila de movimiento
 * ------------------------------------------------------------------ */

const KIND_TEXT = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  contribution: 'Aporte a meta',
  adjustment: 'Ajuste de saldo',
};

const KIND_ICON = { transfer: 'transferir', contribution: 'cerdito', adjustment: 'ajuste' };

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function shortDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
  return m ? `${Number(m[3])} ${SHORT_MONTHS[Number(m[2]) - 1]}` : String(ymd);
}

/* Importe con signo según el efecto en el saldo: gasto −, ingreso +,
 * aporte − (retiro +), ajuste con su signo, transferencia sin signo. */
export function signedAmount(tx) {
  const amount = Math.round(Number(tx?.amount) || 0);
  switch (tx?.kind) {
    case 'expense': return -Math.abs(amount);
    case 'income': return Math.abs(amount);
    case 'contribution': return -amount;
    case 'adjustment': return amount;
    default: return 0;
  }
}

export function txRow(tx, {
  category, account, toAccount, goal, href, onClick, compact = false, showDate = false, hidden = false,
} = {}) {
  const kind = tx?.kind || 'expense';
  const amount = Math.round(Number(tx?.amount) || 0);

  let title = KIND_TEXT[kind] || 'Movimiento';
  let iconName = KIND_ICON[kind] || 'puntos';
  let color = null;
  if ((kind === 'expense' || kind === 'income') && category) {
    title = category.name || title;
    iconName = category.icon || iconName;
    color = category.color || null;
  } else if (kind === 'transfer') {
    title = `${account?.name || '¿?'} → ${toAccount?.name || '¿?'}`;
  } else if (kind === 'contribution') {
    title = amount < 0 ? `Retiro de ${goal?.name || 'meta'}` : `Aporte a ${goal?.name || 'meta'}`;
  }

  const subParts = [];
  if (showDate && tx?.date) subParts.push(shortDate(tx.date));
  if (tx?.time && !compact) subParts.push(tx.time);
  if (kind !== 'transfer' && account?.name) subParts.push(account.name);
  if (tx?.note) subParts.push(tx.note);

  const signed = signedAmount(tx);
  const amountText = hidden
    ? 'Bs •••'
    : kind === 'transfer' ? centsText(Math.abs(amount)) : centsText(signed, { sign: true });

  const badge = el(
    'span',
    { class: 'tx-icon', style: color ? { '--cat': color } : null },
    drawIcon(iconName, { size: compact ? 18 : 22 })
  );

  const body = el(
    'span',
    { class: 'tx-body' },
    el('span', { class: 'tx-title' }, title),
    subParts.length ? el('span', { class: 'tx-sub' }, subParts.join(' · ')) : null,
    !compact && Array.isArray(tx?.tags) && tx.tags.length
      ? el('span', { class: 'tx-tags' }, tx.tags.map((t) => el('span', { class: 'tx-tag' }, `#${t}`)))
      : null
  );

  const amountEl = el(
    'span',
    { class: `tx-amount num is-${kind}${signed > 0 ? ' is-pos' : ''}` },
    Array.isArray(tx?.photoIds) && tx.photoIds.length
      ? el('span', { class: 'tx-photo', title: 'Tiene fotos' }, drawIcon('foto', { size: 14 }))
      : null,
    amountText
  );

  const cls = `tx-row${compact ? ' is-compact' : ''}`;
  const data = { id: tx?.id ?? '' };
  if (href) return el('a', { class: cls, href, dataset: data }, badge, body, amountEl);
  if (onClick) return el('button', { type: 'button', class: cls, dataset: data, onclick: () => onClick(tx) }, badge, body, amountEl);
  return el('div', { class: cls, dataset: data }, badge, body, amountEl);
}

/* ------------------------------------------------------------------ *
 * Selectores de ícono y color
 * ------------------------------------------------------------------ */

export function iconPicker({ value, color, names = CATEGORY_ICONS, onChange, label = 'Ícono' } = {}) {
  let current = value ? String(value) : names[0];
  let tint = color || null;

  const root = el('div', { class: 'icon-picker', role: 'radiogroup', 'aria-label': label });
  const buttons = names.map((name) =>
    el(
      'button',
      {
        type: 'button',
        role: 'radio',
        class: 'icon-pick',
        'aria-label': name,
        dataset: { value: name },
        onclick: () => { current = name; paint(); onChange?.(name); },
      },
      drawIcon(name, { size: 22 })
    )
  );
  root.append(...buttons);

  function paint() {
    for (const button of buttons) {
      const on = button.dataset.value === current;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-checked', on ? 'true' : 'false');
      if (on && tint) button.style.setProperty('--cat', tint);
      else button.style.removeProperty('--cat');
    }
  }

  root.getValue = () => current;
  root.setValue = (next) => { current = String(next); paint(); };
  root.setColor = (next) => { tint = next || null; paint(); };
  paint();
  return root;
}

export function colorPicker({ value, colors = COLORS, onChange, label = 'Color' } = {}) {
  let current = value ? String(value).toUpperCase() : colors[0].toUpperCase();

  const root = el('div', { class: 'color-picker', role: 'radiogroup', 'aria-label': label });
  const buttons = colors.map((color, index) =>
    el('button', {
      type: 'button',
      role: 'radio',
      class: 'color-pick',
      'aria-label': `Color ${index + 1}`,
      style: { '--swatch': color },
      dataset: { value: color.toUpperCase() },
      onclick: () => { current = color.toUpperCase(); paint(); onChange?.(color); },
    })
  );
  root.append(...buttons);

  function paint() {
    for (const button of buttons) {
      const on = button.dataset.value === current;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }

  root.getValue = () => colors.find((c) => c.toUpperCase() === current) || current;
  root.setValue = (next) => { current = String(next).toUpperCase(); paint(); };
  paint();
  return root;
}

/* ------------------------------------------------------------------ *
 * Interruptor, buscador y estado vacío
 * ------------------------------------------------------------------ */

export function toggle({ checked = false, label = '', hint = '', onChange, disabled = false } = {}) {
  const labelId = uid('toggle');
  let on = Boolean(checked);

  const sw = el('button', {
    type: 'button',
    role: 'switch',
    class: 'switch',
    'aria-labelledby': labelId,
    disabled,
    onclick: () => { on = !on; paint(); onChange?.(on); },
  }, el('span', { class: 'switch-knob', 'aria-hidden': 'true' }));

  const root = el(
    'div',
    { class: 'toggle-row' },
    el(
      'span',
      { class: 'toggle-text' },
      el('span', { id: labelId, class: 'toggle-label', onclick: () => sw.click() }, label),
      hint ? el('span', { class: 'toggle-hint' }, hint) : null
    ),
    sw
  );

  function paint() {
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    sw.classList.toggle('is-on', on);
  }

  root.getValue = () => on;
  root.setValue = (next) => { on = Boolean(next); paint(); };
  paint();
  return root;
}

export function search({ placeholder = 'Buscar', value = '', delay = 150, onInput, label = 'Buscar' } = {}) {
  let timer = null;
  const input = el('input', {
    type: 'search',
    class: 'search-input',
    placeholder,
    value,
    autocomplete: 'off',
    enterkeyhint: 'search',
    'aria-label': label,
  });
  const clear = el(
    'button',
    { type: 'button', class: 'icon-btn search-clear', 'aria-label': 'Limpiar búsqueda' },
    drawIcon('cerrar', { size: 18 })
  );

  const emit = (now) => {
    clearTimeout(timer);
    clear.hidden = input.value === '';
    if (now || !delay) onInput?.(input.value.trim());
    else timer = setTimeout(() => onInput?.(input.value.trim()), delay);
  };

  input.addEventListener('input', () => emit(false));
  clear.addEventListener('click', () => { input.value = ''; emit(true); input.focus(); });

  const root = el('div', { class: 'search', role: 'search' }, drawIcon('buscar', { size: 18 }), input, clear);
  clear.hidden = input.value === '';
  root.input = input;
  root.getValue = () => input.value.trim();
  root.setValue = (next) => { input.value = String(next ?? ''); clear.hidden = input.value === ''; };
  return root;
}

export function emptyState({ icon: iconName = 'hoja', title = '', text = '', action = null } = {}) {
  return el(
    'div',
    { class: 'empty-state' },
    el('span', { class: 'empty-icon' }, drawIcon(iconName, { size: 32 })),
    title ? el('p', { class: 'empty-title' }, title) : null,
    text ? el('p', { class: 'empty-text' }, text) : null,
    action
  );
}

export { drawIcon as icon, centsText as formatCents };
