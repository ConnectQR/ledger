/* Little Ledger — decoración de temas de temporada (por ahora, «navidad»).
 *
 * mount(ctx) se llama una vez desde app.js. Mientras <html data-theme> sea un tema
 * de DECORATED_THEMES pinta, sin ocupar espacio ni capturar toques:
 *   - guirnalda de luces bajo la cabecera y adornos en sus esquinas
 *     (el gorrito de la marca va solo en css/navidad.css);
 *   - nieve ligera (≤ 30 copos, CSS), pausada con la pestaña oculta y
 *     desactivada con prefers-reduced-motion;
 *   - el mapache ladronzuelo (personaje original): asoma desde el borde derecho, en
 *     Inicio y Metas, de vez en cuando, en el hueco libre más bajo sobre la barra
 *     inferior (freeSpot: nunca encima de un control o lista; si no hay hueco, no sale); al tocarlo muestra un globo con lo que
 *     falta reponer en las metas (suma de debesReponer) o un mensaje genérico.
 * Todo lo que se añade lleva la clase ll-xmas* y se quita al cambiar de tema.
 */

import { DECORATED_THEMES } from './theme.js';

const FLAKES = 24;
const PEEK_ROUTES = /^#\/(inicio|metas)?\/?(\?.*)?$/;
const FIRST_PEEK = 2500;
const PEEK_UP = 3600;
const BUBBLE_MS = 5500;

const RACCOON_SVG = `
<svg viewBox="0 0 84 72" width="84" height="72" aria-hidden="true" focusable="false">
  <g class="ll-xmas-sack">
    <path d="M58 71c-8 0-10-11-4-19l5-6 3 1 5 5c7 8 6 19-2 19z" fill="#8B5E34"/>
    <path d="M57 47l5 1" stroke="#5C3B1E" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="57" cy="42" r="5" fill="#E9C46A" stroke="#A9822F" stroke-width="1.4"/>
    <circle cx="65" cy="40" r="4" fill="#F2D27E" stroke="#A9822F" stroke-width="1.3"/>
    <path d="M60 60l4 0M61 64l3 0" stroke="#E9C46A" stroke-width="1.6" stroke-linecap="round"/>
  </g>
  <g class="ll-xmas-head">
    <circle cx="16" cy="31" r="7" fill="#6E6A64"/><circle cx="16" cy="31" r="3.4" fill="#3A3633"/>
    <circle cx="44" cy="31" r="7" fill="#6E6A64"/><circle cx="44" cy="31" r="3.4" fill="#3A3633"/>
    <ellipse cx="30" cy="46" rx="20" ry="17" fill="#8F8A82"/>
    <ellipse cx="30" cy="55" rx="11" ry="8" fill="#F1EBDF"/>
    <path d="M11 42q8-7 19-1q11-6 19 1q-2 8-10 6q-9-3-18 0q-8 2-10-6z" fill="#26221F"/>
    <g class="ll-xmas-eyes">
      <circle cx="22" cy="43" r="3.2" fill="#FFFFFF"/><circle cx="38" cy="43" r="3.2" fill="#FFFFFF"/>
      <g class="ll-xmas-pupils"><circle cx="22.6" cy="43.2" r="1.7" fill="#111111"/><circle cx="38.6" cy="43.2" r="1.7" fill="#111111"/></g>
    </g>
    <ellipse cx="30" cy="52" rx="3.2" ry="2.2" fill="#1D1A18"/>
    <path d="M26 57q4 3 9-1" fill="none" stroke="#1D1A18" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M12 32c5-14 19-23 37-19c-6 6-4 12-2 19z" fill="#C62828"/>
    <rect x="10" y="29" width="40" height="7" rx="3.5" fill="#FFFFFF"/>
    <circle cx="50" cy="13" r="5" fill="#FFFFFF"/>
  </g>
  <ellipse cx="53" cy="61" rx="5" ry="4" fill="#6E6A64"/>
</svg>`;

const state = {
  ctx: null,
  active: false,
  nodes: [],
  peek: null,
  bubble: null,
  timers: new Set(),
  reduce: null,
};

export function mount(ctx) {
  if (state.ctx) return;
  state.ctx = ctx;
  state.reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)') || null;
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.addEventListener('hashchange', onRoute);
  document.addEventListener('visibilitychange', onVisibility);
  state.reduce?.addEventListener?.('change', () => { if (state.active) { teardown(); sync(); } });
  sync();
}

function sync() {
  const on = DECORATED_THEMES.includes(document.documentElement.dataset.theme);
  if (on && !state.active) build();
  else if (!on && state.active) teardown();
}

function reduced() {
  return Boolean(state.reduce?.matches);
}

function el(tag, cls, attrs = {}) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function build() {
  state.active = true;
  const header = document.querySelector('.masthead');
  if (header) {
    const lights = el('div', 'll-xmas ll-xmas-lights', { 'aria-hidden': 'true' });
    for (let i = 0; i < 13; i++) {
      const bulb = el('span', `ll-xmas-bulb c${i % 4}`);
      bulb.style.animationDelay = `${(i * 0.37) % 2.4}s`;
      lights.append(bulb);
    }
    const left = el('span', 'll-xmas ll-xmas-orn ll-xmas-orn-l', { 'aria-hidden': 'true' });
    const right = el('span', 'll-xmas ll-xmas-orn ll-xmas-orn-r', { 'aria-hidden': 'true' });
    header.append(lights, left, right);
    state.nodes.push(lights, left, right);
  }

  if (!reduced()) {
    const snow = el('div', 'll-xmas ll-xmas-snow', { 'aria-hidden': 'true' });
    for (let i = 0; i < FLAKES; i++) {
      const flake = el('span');
      const size = 2 + Math.random() * 3.5;
      const duration = 9 + Math.random() * 8;
      flake.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;`
        + `opacity:${(0.45 + Math.random() * 0.45).toFixed(2)};animation-duration:${duration.toFixed(1)}s;`
        + `animation-delay:${(-Math.random() * duration).toFixed(1)}s;--drift:${(Math.random() * 40 - 20).toFixed(0)}px`;
      snow.append(flake);
    }
    document.body.append(snow);
    state.nodes.push(snow);
  }

  const peek = el('div', 'll-xmas ll-xmas-peek');
  const raccoon = el('button', 'll-xmas-raccoon', { type: 'button', 'aria-label': 'Mapache ladronzuelo' });
  raccoon.innerHTML = RACCOON_SVG;
  raccoon.addEventListener('click', onRaccoon);
  peek.append(raccoon);
  document.body.append(peek);
  state.peek = peek;
  state.nodes.push(peek);

  onVisibility();
  onRoute();
}

function teardown() {
  state.active = false;
  clearTimers();
  hideBubble();
  for (const node of state.nodes) node.remove();
  state.nodes = [];
  state.peek = null;
  document.documentElement.classList.remove('ll-xmas-paused');
}

function later(fn, ms) {
  const id = setTimeout(() => { state.timers.delete(id); fn(); }, ms);
  state.timers.add(id);
  return id;
}

function clearTimers() {
  for (const id of state.timers) clearTimeout(id);
  state.timers.clear();
}

function onPeekRoute() {
  return PEEK_ROUTES.test(location.hash || '#/inicio');
}

function onRoute() {
  if (!state.active) return;
  clearTimers();
  hideBubble();
  setUp(false);
  if (onPeekRoute()) later(peekOnce, FIRST_PEEK);
}

function onVisibility() {
  if (!state.active) return;
  const hidden = document.visibilityState === 'hidden';
  document.documentElement.classList.toggle('ll-xmas-paused', hidden);
  if (hidden) { clearTimers(); setUp(false); hideBubble(); }
  else onRoute();
}

function setUp(up) {
  state.peek?.classList.toggle('is-up', up);
}

/* Busca, en el borde derecho entre la cabecera y la barra inferior, un hueco de
 * PEEK_W×PEEK_H que no se superponga a ningún control ni lista visible. Empieza
 * justo encima de la barra y sube. Primero evita también títulos y textos; si no hay
 * hueco así, solo controles y listas. Devuelve el «top» en px o null si no hay hueco. */
const PEEK_W = 72;
const PEEK_H = 66;
const OBSTACLES = 'button, a[href], input, select, textarea, label, summary, [role="button"], [role="radio"], [role="tab"], [role="link"], [role="checkbox"], [role="switch"], [tabindex]:not([tabindex="-1"]), .l5-list, [role="list"], ul, ol';

const TEXT = 'h1, h2, h3, p, .label, .num, strong';

export function freeSpot(doc = document, win = window) {
  return findSpot(`${OBSTACLES}, ${TEXT}`, doc, win) ?? findSpot(OBSTACLES, doc, win);
}

function findSpot(selector, doc, win) {
  const nav = doc.querySelector('.nav');
  const head = doc.querySelector('.masthead');
  const bottom = nav ? nav.getBoundingClientRect().top : win.innerHeight;
  const top = head ? head.getBoundingClientRect().bottom + 10 : 0;
  const left = win.innerWidth - PEEK_W;
  const boxes = [];
  for (const node of doc.querySelectorAll(selector)) {
    if (node.closest('.ll-xmas, .ll-xmas-peek, .nav, .masthead')) continue;
    if (node.checkVisibility && !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = node.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= left || r.bottom <= top || r.top >= bottom) continue;
    boxes.push(r);
  }
  for (let y = Math.floor(bottom - PEEK_H - 2); y >= top; y -= 6) {
    const hit = boxes.some((r) => r.left < win.innerWidth && r.right > left && r.top < y + PEEK_H && r.bottom > y);
    if (!hit) return y;
  }
  return null;
}

function peekOnce() {
  if (!state.active || !onPeekRoute()) return;
  const y = freeSpot();
  if (y === null) { later(peekOnce, 8000); return; } // sin hueco libre: no tapa nada, prueba luego
  state.peek.style.top = `${y}px`;
  setUp(true);
  later(() => {
    if (state.bubble) return; // se queda mientras se lee el globo
    setUp(false);
    later(peekOnce, 14000 + Math.random() * 12000);
  }, PEEK_UP);
}

function onRaccoon(event) {
  event.stopPropagation();
  clearTimers();
  setUp(true);
  showBubble(message(), state.peek.getBoundingClientRect());
  later(() => {
    hideBubble();
    setUp(false);
    if (onPeekRoute()) later(peekOnce, 14000 + Math.random() * 12000);
  }, BUBBLE_MS);
}

function message() {
  const owed = pendingRefill(state.ctx);
  if (owed > 0) {
    const text = formatMoney(owed);
    return [['¡Me llevé ', false], [text, true], [' de tus metas! 🎄 Repónlos antes de Navidad', false]];
  }
  return [['Hoy no pude llevarme nada… 😤', false]];
}

function formatMoney(cents) {
  try {
    const text = state.ctx?.ui?.formatCents?.(cents) ?? state.ctx?.format?.money?.(cents);
    if (text) return String(text);
  } catch { /* formato propio abajo */ }
  return `Bs ${(cents / 100).toFixed(2).replace('.', ',')}`;
}

function showBubble(parts, anchor) {
  hideBubble();
  const bubble = el('div', 'll-xmas ll-xmas-bubble', { role: 'status', 'aria-live': 'polite' });
  if (anchor) {
    if (anchor.top > 150) bubble.style.bottom = `${Math.round(window.innerHeight - anchor.top + 10)}px`;
    else { bubble.classList.add('is-below'); bubble.style.top = `${Math.round(anchor.bottom + 10)}px`; bubble.style.bottom = 'auto'; }
  }
  for (const [text, strong] of parts) {
    if (strong) { const b = el('strong'); b.textContent = text; bubble.append(b); }
    else bubble.append(document.createTextNode(text));
  }
  bubble.addEventListener('click', hideBubble);
  document.body.append(bubble);
  state.bubble = bubble;
}

function hideBubble() {
  state.bubble?.remove();
  state.bubble = null;
}

/* Suma de debesReponer (centavos) de las metas, leída de la API de metas
 * enlazadas (N1) si existe. null si no hay forma de saberlo. */
export function pendingRefill(ctx) {
  const store = ctx?.store;
  const plan = ctx?.plan;
  if (!store) return null;
  if (typeof store.totalDebesReponer === 'function') {
    try {
      const sum = store.totalDebesReponer();
      if (Number.isFinite(sum) && sum >= 0) return Math.round(sum);
    } catch { /* cae a la lectura meta por meta */ }
  }
  let goals = [];
  try { goals = store.getGoals?.() || []; } catch { return null; }
  let total = 0;
  let known = false;
  for (const goal of goals) {
    const value = debtOf(store, plan, goal);
    if (value === null) continue;
    known = true;
    total += value;
  }
  return known ? total : null;
}

function debtOf(store, plan, goal) {
  const pick = (result) => {
    if (!result || typeof result !== 'object') return null;
    const value = result.debesReponer ?? result.toRefill;
    return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  };
  const direct = pick(goal);
  if (direct !== null) return direct;
  const data = () => ({
    transactions: store.getTransactions?.() || [],
    accounts: store.getAccounts?.() || [],
    settings: store.getSettings?.() || {},
    balances: store.balances?.(),
  });
  const attempts = [
    () => store.goalProgress?.(goal.id),
    () => store.goalStats?.(goal.id),
    () => plan?.goalProgress?.(goal, data()),
    () => { const d = data(); return plan?.goalProgress?.(goal, d.transactions, d.settings, d.accounts); },
  ];
  for (const attempt of attempts) {
    try {
      const value = pick(attempt());
      if (value !== null) return value;
    } catch { /* probar la siguiente forma */ }
  }
  return null;
}
