/* Little Ledger — historial propio, animaciones de pantalla y gesto de volver.
 *
 * Pila en memoria sincronizada con `history` (cada entrada lleva { llIdx } en
 * history.state). app.js llama a:
 *   initNav({ view, isRoot, parentOf, titleOf })
 *   markHashChange()          desde el evento hashchange
 *   resolve(route)            al empezar cada render → 'push' | 'pop' | 'tab' | 'none'
 *   transition(dir, update)   envuelve el render con la animación
 *   back(fallback)            ctx.back(): pantalla anterior real o, sin historial, el padre
 *   backInfo()                { label, hash } para el botón «‹ …» de la cabecera
 *
 * Animación: View Transitions API si existe; si no, dos capas (una copia inerte
 * de la pantalla saliente sobre/bajo la vista real) con animaciones CSS
 * (css/motion.css). La cabecera y la barra inferior no se mueven.
 */

const DURATION = 380;
const FADE = 150;
const EDGE = 24;

const nav = {
  view: null,
  isRoot: () => false,
  parentOf: () => '#/inicio',
  titleOf: () => '',
  stack: [], // [{ key, hash, title, idx, snap }]
  idx: 0,
  hashChanged: false,
  expectReplace: false,
  gesture: null, // { underlay } cuando el gesto ya animó el «volver»
  busy: false,
  current: null,
};

export function initNav({ view, isRoot, parentOf, titleOf }) {
  Object.assign(nav, { view, isRoot, parentOf, titleOf });
  installGesture();
}

export function markHashChange() {
  nav.hashChanged = true;
}

function entryFor(route) {
  return { key: route.key, hash: location.hash || '#/inicio', title: nav.titleOf(route), route, idx: nav.idx, snap: null };
}

function stamp(idx) {
  try {
    const state = history.state && typeof history.state === 'object' ? history.state : {};
    history.replaceState({ ...state, llIdx: idx }, '', location.href);
  } catch {
    /* sin history disponible */
  }
}

/* Decide la dirección del movimiento y actualiza la pila. */
export function resolve(route) {
  const changed = nav.hashChanged;
  nav.hashChanged = false;
  const raw = history.state && typeof history.state.llIdx === 'number' ? history.state.llIdx : null;
  const previous = nav.current;
  nav.current = route;

  // Primer render, recarga por cambios de datos o navigate() al mismo hash.
  if (!previous || !changed || previous.key === route.key) {
    if (raw === null) stamp(nav.idx);
    else nav.idx = raw;
    const entry = entryFor(route);
    if (!nav.stack.length) nav.stack = [entry];
    else nav.stack[nav.stack.length - 1] = { ...nav.stack[nav.stack.length - 1], key: entry.key, hash: entry.hash, title: entry.title, route };
    return 'none';
  }

  // «Volver» sin historial: location.replace al padre.
  if (nav.expectReplace) {
    nav.expectReplace = false;
    stamp(nav.idx);
    nav.stack = [entryFor(route)];
    return 'pop';
  }

  // Recorrido del historial (atrás/adelante del navegador o de ctx.back()).
  if (raw !== null) {
    const dir = raw < nav.idx ? 'pop' : 'push';
    nav.idx = raw;
    const at = nav.stack.findIndex((e) => e.idx === raw);
    if (at >= 0) {
      nav.stack = nav.stack.slice(0, at + 1);
      nav.stack[at] = { ...nav.stack[at], key: route.key, hash: location.hash, title: nav.titleOf(route), route };
    } else if (dir === 'pop') {
      nav.stack = [entryFor(route)];
    } else {
      nav.stack.push(entryFor(route));
    }
    return dir;
  }

  // Entrada nueva (enlace, pestaña o navigate()).
  nav.idx += 1;
  stamp(nav.idx);
  const entry = entryFor(route);
  if (nav.isRoot(route)) {
    const sameRoot = nav.stack.length > 1 && nav.stack[0].key === route.key;
    nav.stack = [entry];
    return sameRoot ? 'pop' : 'tab';
  }
  nav.stack.push(entry);
  return 'push';
}

export function backInfo() {
  const route = nav.current;
  if (!route || nav.isRoot(route)) return null;
  if (nav.stack.length > 1) {
    const prev = nav.stack[nav.stack.length - 2];
    return { label: prev.title, hash: prev.hash };
  }
  const hash = nav.parentOf(route);
  return { label: nav.titleOf(hashRoute(hash)), hash };
}

let parseHash = null;
export function setParser(fn) {
  parseHash = fn;
}
function hashRoute(hash) {
  return parseHash ? parseHash(hash) : { kind: 'inicio', title: 'Inicio' };
}

export function canGoBack() {
  return Boolean(nav.current && !nav.isRoot(nav.current));
}

/* ctx.back(fallback): la pantalla anterior real si existe; si no, el padre. */
export function back(fallback) {
  if (typeof fallback !== 'string') fallback = '';
  const stack = nav.stack;
  if (stack.length > 1 && stack[stack.length - 2].idx === nav.idx - 1) {
    history.back();
    return;
  }
  if (stack.length > 1) {
    go(stack[stack.length - 2].hash);
    return;
  }
  const route = nav.current;
  const target = fallback || (route ? nav.parentOf(route) : '#/inicio') || '#/inicio';
  go(target);
}

function go(hash) {
  if (hash === location.hash) {
    abortGesture();
    return;
  }
  nav.expectReplace = true;
  location.replace(hash);
}

/* ------------------------------------------------------------------ *
 * Animaciones
 * ------------------------------------------------------------------ */

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const html = () => document.documentElement;
let fallbackOnly = false;
export function forceFallback(on = true) {
  fallbackOnly = on;
}

function cleanState() {
  const root = html();
  root.classList.remove('ll-navigating');
  delete root.dataset.nav;
}

/* Copia inerte de la vista, con el desplazamiento interno conservado. */
function snapshot(view) {
  const clone = view.cloneNode(true);
  clone.removeAttribute('id');
  clone.removeAttribute('aria-live');
  clone.setAttribute('aria-hidden', 'true');
  clone.inert = true;
  clone.classList.add('ll-layer');
  const scrolled = [];
  if (view.querySelectorAll) {
    const a = view.querySelectorAll('*');
    const b = clone.querySelectorAll('*');
    for (let i = 0; i < a.length; i += 1) if (a[i].scrollTop || a[i].scrollLeft) scrolled.push([b[i], a[i].scrollTop, a[i].scrollLeft]);
  }
  for (const node of clone.querySelectorAll('[id]')) node.removeAttribute('id');
  return { node: clone, scrolled };
}

function place(layer, rect) {
  const s = layer.node.style;
  s.position = 'fixed';
  s.top = `${rect.top}px`;
  s.left = `${rect.left}px`;
  s.width = `${rect.width}px`;
  s.height = `${rect.height}px`;
  s.margin = '0';
  s.overflow = 'hidden';
  document.body.appendChild(layer.node);
  for (const [node, top, left] of layer.scrolled) {
    node.scrollTop = top;
    node.scrollLeft = left;
  }
}

function waitAnimation(node, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    node.addEventListener('animationend', finish, { once: true });
    setTimeout(finish, ms + 120);
  });
}

/* Ejecuta update() (el render) con la animación de la dirección dada. */
export async function transition(dir, update) {
  const view = nav.view;

  // El gesto ya llevó la pantalla fuera: solo renderizar y retirar la capa.
  if (nav.gesture) {
    const { underlay } = nav.gesture;
    nav.gesture = null;
    try {
      await update();
    } finally {
      view.style.transform = '';
      view.style.transition = '';
      view.style.boxShadow = '';
      view.classList.remove('ll-live');
      underlay?.remove();
      cleanState();
    }
    return;
  }

  // Guardar la pantalla saliente para el gesto de volver (vista previa debajo).
  const leaving = dir === 'push' && nav.stack.length > 1 ? nav.stack[nav.stack.length - 2] : null;
  if (dir === 'none' || !view || !document.body.contains(view)) {
    await update();
    return;
  }

  const mode = reduced() ? 'fade' : dir === 'tab' ? 'tab' : dir;
  const ms = mode === 'push' || mode === 'pop' ? DURATION : FADE;

  if (leaving) leaving.snap = snapshot(view);

  if (typeof document.startViewTransition === 'function' && !fallbackOnly) {
    const root = html();
    root.dataset.nav = mode;
    root.classList.add('ll-navigating');
    let vt;
    try {
      vt = document.startViewTransition(() => update());
    } catch {
      cleanState();
      await update();
      return;
    }
    try {
      await vt.updateCallbackDone;
    } finally {
      vt.finished.catch(() => {}).finally(() => {
        if (root.dataset.nav === mode) cleanState();
      });
    }
    return;
  }

  // Respaldo: dos capas con animaciones CSS.
  const rect = view.getBoundingClientRect();
  const ghost = snapshot(view);
  const root = html();
  root.dataset.nav = mode;
  root.classList.add('ll-navigating');
  ghost.node.classList.add('ll-ghost');
  place(ghost, rect);
  try {
    await update();
  } catch (error) {
    ghost.node.remove();
    cleanState();
    throw error;
  }
  view.classList.add('ll-live');
  // forzar el estilo inicial antes de animar
  void view.offsetWidth;
  view.classList.add('ll-run');
  ghost.node.classList.add('ll-run');
  waitAnimation(ghost.node, ms).then(() => {
    ghost.node.remove();
    view.classList.remove('ll-live', 'll-run');
    if (root.dataset.nav === mode) cleanState();
  });
}

/* ------------------------------------------------------------------ *
 * Gesto: deslizar desde el borde izquierdo para volver
 * ------------------------------------------------------------------ */

const blocking = '.sheet-backdrop, .dialog-backdrop, .md-viewer, .l10-gate, dialog[open]';

function installGesture() {
  let g = null;

  const reset = () => {
    g = null;
  };

  document.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length !== 1 || g || nav.gesture) return;
      const t = event.touches[0];
      if (t.clientX > EDGE || !canGoBack() || html().classList.contains('ll-navigating')) return;
      if (document.querySelector(blocking)) return;
      g = { x0: t.clientX, y0: t.clientY, dx: 0, active: false, samples: [{ x: t.clientX, t: event.timeStamp }] };
    },
    { passive: true }
  );

  document.addEventListener(
    'touchmove',
    (event) => {
      if (!g) return;
      const t = event.touches[0];
      const dx = t.clientX - g.x0;
      const dy = t.clientY - g.y0;
      if (!g.active) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          reset();
          return;
        }
        if (dx > 10 && dx > Math.abs(dy) * 1.2) start(g);
        else return;
      }
      if (event.cancelable) event.preventDefault();
      g.dx = Math.max(0, dx);
      g.samples.push({ x: t.clientX, t: event.timeStamp });
      if (g.samples.length > 6) g.samples.shift();
      follow(g);
    },
    { passive: false }
  );

  const end = () => {
    if (!g) return;
    const current = g;
    reset();
    if (!current.active) return;
    // velocidad de los últimos ~100 ms
    const last = current.samples[current.samples.length - 1];
    const first = current.samples.find((p) => last.t - p.t <= 100) || current.samples[0];
    const dt = Math.max(1, last.t - first.t);
    const velocity = first === last ? 0 : (last.x - first.x) / dt; // px/ms
    const width = current.width;
    const commit = current.dx > width * 0.35 || (velocity > 0.5 && current.dx > 20);
    settle(current, commit);
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => {
    if (!g) return;
    const current = g;
    reset();
    if (current.active) settle(current, false);
  }, { passive: true });
}

function start(g) {
  const view = nav.view;
  const rect = view.getBoundingClientRect();
  g.active = true;
  g.width = window.innerWidth || rect.width;
  const prev = nav.stack.length > 1 ? nav.stack[nav.stack.length - 2] : null;
  const layer = prev && prev.snap ? { node: prev.snap.node.cloneNode(true), scrolled: [] } : { node: document.createElement('div'), scrolled: [] };
  layer.node.classList.add('ll-layer', 'll-underlay');
  layer.node.setAttribute('aria-hidden', 'true');
  layer.node.inert = true;
  place(layer, rect);
  if (prev && prev.snap) {
    const nodes = layer.node.querySelectorAll('*');
    const src = prev.snap.node.querySelectorAll('*');
    // copiar desplazamiento interno guardado
    const map = new Map(prev.snap.scrolled.map(([n, top, left]) => [n, [top, left]]));
    for (let i = 0; i < src.length; i += 1) {
      const pos = map.get(src[i]);
      if (pos && nodes[i]) {
        nodes[i].scrollTop = pos[0];
        nodes[i].scrollLeft = pos[1];
      }
    }
  }
  g.underlay = layer.node;
  html().classList.add('ll-swiping');
  view.classList.add('ll-live');
  view.style.transition = 'none';
  layer.node.style.transition = 'none';
  follow(g);
}

function follow(g) {
  const p = Math.min(1, g.dx / g.width);
  nav.view.style.transform = `translate3d(${g.dx}px,0,0)`;
  nav.view.style.boxShadow = '-6px 0 18px rgba(0,0,0,.18)';
  g.underlay.style.transform = `translate3d(${-30 * (1 - p)}%,0,0)`;
  g.underlay.style.filter = `brightness(${0.85 + 0.15 * p})`;
}

function abortGesture() {
  if (!nav.gesture) return;
  const { underlay } = nav.gesture;
  nav.gesture = null;
  nav.view.style.transform = '';
  nav.view.style.transition = '';
  nav.view.style.boxShadow = '';
  nav.view.classList.remove('ll-live');
  underlay?.remove();
}

function settle(g, commit) {
  const view = nav.view;
  const under = g.underlay;
  const ease = 'cubic-bezier(.32,.72,0,1)';
  const remaining = commit ? 1 - g.dx / g.width : g.dx / g.width;
  const ms = Math.round(Math.max(160, Math.min(DURATION, DURATION * remaining + 80)));
  view.style.transition = `transform ${ms}ms ${ease}`;
  under.style.transition = `transform ${ms}ms ${ease}, filter ${ms}ms ${ease}`;
  void view.offsetWidth;
  if (commit) {
    view.style.transform = `translate3d(${g.width}px,0,0)`;
    under.style.transform = 'translate3d(0,0,0)';
    under.style.filter = 'brightness(1)';
  } else {
    view.style.transform = 'translate3d(0,0,0)';
    under.style.transform = 'translate3d(-30%,0,0)';
    under.style.filter = 'brightness(.85)';
  }
  setTimeout(() => {
    html().classList.remove('ll-swiping');
    if (commit) {
      nav.gesture = { underlay: under };
      back();
    } else {
      view.style.transform = '';
      view.style.transition = '';
      view.style.boxShadow = '';
      view.classList.remove('ll-live');
      under.remove();
    }
  }, ms + 20);
}
