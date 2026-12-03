/* Little Ledger — estructura, router por hash y arranque.
 *
 * Barra inferior (solo texto): Inicio · Movimientos · Metas · Plan · Más.
 *
 *   #/inicio                       → views/inicio.js
 *   #/nuevo/<tipo>[?id=<txId>]     → views/nuevo.js        params.type: gasto|ingreso|transferencia|aporte
 *                                                            (pantalla completa, sin barra)
 *   #/mov                          → views/movimientos.js
 *   #/mov/<id>                     → views/mov.js          params.id
 *   #/categoria/<id>               → views/categoria.js    params.id
 *   #/metas, #/meta/<id>           → views/goals.js, views/goal.js
 *   #/plan                         → views/plan.js
 *   #/mas                          → views/mas.js
 *   #/cuentas #/graficos #/categorias #/habituales #/recordatorios #/importar #/ajustes #/clasificar
 *                                  → views/<nombre>.js (pestaña Más)
 *
 * Cada vista exporta render(root, ctx) y puede devolver una función de limpieza.
 * ctx = { store, plan, format, periods, stats, icons, ui, navigate, back, params, query, route }
 *   params: datos de la ruta (id, type); query: lo que va tras «?» en el hash.
 *   back(fallback?): vuelve a la pantalla anterior real o, sin historial, al padre
 *   (PARENT en este archivo). La cabecera muestra «‹ <pantalla anterior>» fuera de las raíces.
 *
 * Navegación (js/nav.js): pila propia + history, animación push/pop estilo iOS,
 * fundido entre pestañas y gesto de deslizar desde el borde izquierdo.
 *
 * Una vista cuyo archivo aún no existe muestra «Pantalla en preparación».
 *
 * Arranque: aplica el tema (settings.theme), genera los pagos habituales
 * vencidos con store.runRecurring(hoy) y, si hay PIN (settings.pin) y
 * views/ajustes.js exporta pinGate(ctx) → Promise, espera a que se desbloquee.
 */

import * as ui from './ui.js';
import * as icons from './icons.js';
import * as nav from './nav.js';

const TABS = [
  { id: 'inicio', label: 'Inicio', href: '#/inicio' },
  { id: 'mov', label: 'Movimientos', href: '#/mov' },
  { id: 'metas', label: 'Metas', href: '#/metas' },
  { id: 'plan', label: 'Plan', href: '#/plan' },
  { id: 'mas', label: 'Más', href: '#/mas' },
];

/* kind → archivo de la vista, pestaña marcada y título. */
const VIEWS = {
  inicio: { file: 'inicio.js', tab: 'inicio', title: 'Inicio' },
  nuevo: { file: 'nuevo.js', tab: null, title: 'Anotar', fullscreen: true },
  mov: { file: 'movimientos.js', tab: 'mov', title: 'Movimientos' },
  movDetail: { file: 'mov.js', tab: 'mov', title: 'Movimiento' },
  categoria: { file: 'categoria.js', tab: 'inicio', title: 'Categoría' },
  metas: { file: 'goals.js', tab: 'metas', title: 'Metas' },
  goal: { file: 'goal.js', tab: 'metas', title: 'Meta' },
  plan: { file: 'plan.js', tab: 'plan', title: 'Plan' },
  mas: { file: 'mas.js', tab: 'mas', title: 'Más' },
  cuentas: { file: 'cuentas.js', tab: 'mas', title: 'Cuentas' },
  graficos: { file: 'graficos.js', tab: 'mas', title: 'Gráficos' },
  categorias: { file: 'categorias.js', tab: 'mas', title: 'Categorías' },
  habituales: { file: 'habituales.js', tab: 'mas', title: 'Pagos habituales' },
  recordatorios: { file: 'recordatorios.js', tab: 'mas', title: 'Recordatorios' },
  importar: { file: 'importar.js', tab: 'mas', title: 'Importar' },
  ajustes: { file: 'ajustes.js', tab: 'mas', title: 'Ajustes' },
  clasificar: { file: 'clasificar.js', tab: 'mas', title: 'Por clasificar' },
};

/* Rutas simples (sin parámetro): #/<head> → kind. */
const SIMPLE = {
  inicio: 'inicio', mov: 'mov', metas: 'metas', plan: 'plan', mas: 'mas',
  cuentas: 'cuentas', graficos: 'graficos', categorias: 'categorias',
  habituales: 'habituales', recordatorios: 'recordatorios', importar: 'importar',
  ajustes: 'ajustes', clasificar: 'clasificar',
};

/* Rutas con un parámetro: #/<head>/<valor> → kind y nombre del parámetro. */
const WITH_PARAM = {
  nuevo: { kind: 'nuevo', param: 'type' },
  mov: { kind: 'movDetail', param: 'id' },
  categoria: { kind: 'categoria', param: 'id' },
  meta: { kind: 'goal', param: 'id' },
};

const NEW_TYPES = ['gasto', 'ingreso', 'transferencia', 'aporte'];

/* Pantallas raíz (pestañas de la barra inferior): sin botón atrás. */
const ROOTS = new Set(['inicio', 'mov', 'metas', 'plan', 'mas']);

/* Padre de cada pantalla, para «volver» cuando se entra directo sin historial. */
export function parentOf(route) {
  const query = route.query || {};
  switch (route.kind) {
    case 'categoria': return '#/inicio';
    case 'movDetail': return '#/mov';
    case 'goal': return '#/metas';
    case 'nuevo': {
      const volver = typeof query.volver === 'string' ? query.volver.trim() : '';
      if (/^#\/[\w\-/%?=&.]*$/.test(volver) && !volver.startsWith('#/nuevo')) return volver;
      if (query.id) return `#/mov/${encodeURIComponent(query.id)}`;
      return '#/inicio';
    }
    case 'ajustes': return query.s ? '#/ajustes' : '#/mas';
    case 'importar': return query.paso ? '#/importar' : '#/mas';
    case 'cuentas': case 'graficos': case 'categorias': case 'habituales': case 'recordatorios': case 'clasificar':
      return '#/mas';
    default: return ROOTS.has(route.kind) ? null : '#/inicio';
  }
}

export const isRoot = (route) => ROOTS.has(route.kind);

/* Rutas antiguas de la app Ahorro. */
const LEGACY = { real: '#/mov' };

const DEFAULT_HASH = '#/inicio';

const state = {
  core: null,
  current: null,
  cleanup: null,
  token: 0,
  pending: false,
  theme: null,
};

let shell = null;
let routing = false;

/* ------------------------------------------------------------------ *
 * Arranque
 * ------------------------------------------------------------------ */

boot();

async function boot() {
  shell = mountShell();
  nav.setParser(parseRoute);
  nav.initNav({ view: shell.view, isRoot, parentOf, titleOf: (route) => route.title || 'Inicio' });
  installServiceWorker();

  if (!location.hash || location.hash === '#' || location.hash === '#/') {
    history.replaceState(null, '', DEFAULT_HASH);
  }

  try {
    const [format, store, plan] = await Promise.all([
      import('./format.js'),
      import('./store.js'),
      import('./plan.js'),
    ]);
    const [periods, stats] = await Promise.all([
      import('./periods.js').catch(() => null),
      import('./stats.js').catch(() => null),
    ]);
    state.core = { format, store, plan, periods, stats };
  } catch (error) {
    console.error('[ledger] No se pudieron cargar los módulos base.', error);
    state.core = null;
  }

  if (state.core) {
    syncTheme();
    import('./decor.js').then((decor) => decor.mount(makeCtx({}, {}, null))).catch((e) => console.warn('[ledger] Sin decoración de temporada.', e));
    runRecurring();
    await pinGate();

    if (typeof state.core.store.onChange === 'function') {
      state.core.store.onChange(() => {
        syncTheme();
        if (state.current) route();
      });
    }
  } else {
    ui.applyTheme('dark');
  }

  window.addEventListener('hashchange', () => {
    nav.markHashChange();
    route();
  });
  await route();
}

function settings() {
  try {
    return state.core?.store?.getSettings?.() || {};
  } catch {
    return {};
  }
}

function syncTheme() {
  const theme = settings().theme || 'dark';
  if (theme === state.theme) return;
  state.theme = theme;
  ui.applyTheme(theme);
}

if (typeof window.matchMedia === 'function') {
  window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => {
    if (state.theme === 'system') ui.applyTheme('system');
  });
}

function runRecurring() {
  const { store, format } = state.core;
  if (typeof store.runRecurring !== 'function') return;
  try {
    store.runRecurring(format.today());
  } catch (error) {
    console.warn('[ledger] No se pudieron generar los pagos habituales.', error);
  }
}

async function pinGate() {
  if (!settings().pin) return;
  try {
    const module = await import(`./views/${VIEWS.ajustes.file}`);
    if (typeof module.pinGate === 'function') await module.pinGate(makeCtx({}, {}, null));
  } catch (error) {
    console.warn('[ledger] No se pudo mostrar el bloqueo con PIN.', error);
  }
}

function mountShell() {
  const view = ui.el('main', {
    id: 'view',
    class: 'view',
    tabindex: '-1',
    'aria-live': 'polite',
  });

  const links = new Map();
  const navBar = ui.el(
    'nav',
    { class: 'nav', 'aria-label': 'Navegación principal' },
    ui.el(
      'ul',
      { class: 'nav-list' },
      TABS.map((tab) => {
        const link = ui.el('a', { class: 'nav-tab', href: tab.href }, tab.label);
        links.set(tab.id, link);
        return ui.el('li', null, link);
      })
    )
  );

  const section = ui.el('span', { class: 'masthead-sub' });
  const brand = ui.el('a', { class: 'masthead-brand', href: DEFAULT_HASH }, 'Little Ledger');
  const backLabel = ui.el('span', { class: 'masthead-back-label' });
  const back = ui.el(
    'button',
    { type: 'button', class: 'masthead-back', hidden: true, onclick: () => nav.back() },
    ui.el('span', { class: 'masthead-chev', 'aria-hidden': 'true' }, '‹'),
    backLabel
  );
  const header = ui.el('header', { class: 'masthead' }, brand, back, section);

  const app = document.getElementById('app');
  app.replaceChildren(header, view, navBar);

  return { app, view, links, section, brand, back, backLabel };
}

function installServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return; // en desarrollo, sin caché

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
      /* Sin service worker la app sigue funcionando. */
    });
  });

  // Actualizaciones: el service worker sirve primero la red, así que basta con recargar
  // para tomar lo último publicado en GitHub. En iPhone la app instalada puede quedar
  // "dormida" en segundo plano; al volver tras un rato se recarga sola (salvo si se
  // está anotando algo, para no perder lo escrito).
  const busy = () => /^#\/nuevo\//.test(location.hash) || document.querySelector('dialog[open], .sheet.is-open');
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    navigator.serviceWorker.getRegistration().then((reg) => reg && reg.update()).catch(() => {});
    if (hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000 && navigator.onLine && !busy()) location.reload();
  });
  let reloaded = false;
  const hadController = !!navigator.serviceWorker.controller; // la 1.ª instalación no recarga
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded || busy()) return;
    reloaded = true;
    location.reload();
  });
}

/* ------------------------------------------------------------------ *
 * Router
 * ------------------------------------------------------------------ */

function decodePart(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseQuery(text) {
  const query = {};
  if (!text) return query;
  for (const [key, value] of new URLSearchParams(text)) query[key] = value;
  return query;
}

export function parseRoute(rawHash) {
  const withoutHash = String(rawHash || '').replace(/^#\/?/, '');
  const questionAt = withoutHash.indexOf('?');
  const path = (questionAt === -1 ? withoutHash : withoutHash.slice(0, questionAt)).replace(/\/+$/, '');
  const query = parseQuery(questionAt === -1 ? '' : withoutHash.slice(questionAt + 1));

  const make = (kind, params = {}) => {
    const value = params.id || params.type || '';
    return { kind, params, query, key: `${kind}:${value}:${JSON.stringify(query)}`, ...VIEWS[kind] };
  };

  if (!path) return make('inicio');

  const slash = path.indexOf('/');
  const head = slash === -1 ? path : path.slice(0, slash);
  const rest = slash === -1 ? '' : path.slice(slash + 1);

  if (!rest && SIMPLE[head]) return make(SIMPLE[head]);
  if (!rest && LEGACY[head]) return { kind: 'redirect', to: LEGACY[head], key: `redirect:${head}` };

  const spec = WITH_PARAM[head];
  if (spec && rest && !rest.includes('/')) {
    const value = decodePart(rest);
    if (spec.kind === 'nuevo' && !NEW_TYPES.includes(value)) return unknown(path);
    return make(spec.kind, { [spec.param]: value });
  }

  return unknown(path);
}

function unknown(path) {
  return { kind: 'unknown', tab: null, params: {}, query: {}, title: 'Página no encontrada', key: `unknown:${path}` };
}

export function navigate(hash) {
  let target = String(hash || '').trim();
  if (!target.startsWith('#')) target = `#${target.startsWith('/') ? '' : '/'}${target}`;
  if (!target.startsWith('#/')) target = `#/${target.slice(1)}`;

  if (target === location.hash) {
    route();
    return;
  }
  location.hash = target;
}

async function route() {
  if (!shell) return;
  if (routing) {
    state.pending = true;
    return;
  }

  routing = true;
  try {
    await renderRoute();
  } finally {
    routing = false;
    if (state.pending) {
      state.pending = false;
      await route();
    }
  }
}

function makeCtx(params, query, current) {
  const { store, plan, format, periods, stats } = state.core;
  return { store, plan, format, periods, stats, icons, ui, navigate, back: nav.back, params, query, route: current };
}

async function renderRoute() {
  const current = parseRoute(location.hash);

  if (current.kind === 'redirect') {
    history.replaceState(null, '', current.to);
    await renderRoute();
    return;
  }

  const previous = state.current;
  const sameRoute = Boolean(previous && previous.key === current.key);
  const keepScroll = sameRoute ? window.scrollY : 0;
  const dir = nav.resolve(current);
  await nav.transition(dir, () => paintRoute(current, sameRoute, keepScroll));
}

async function paintRoute(current, sameRoute, keepScroll) {
  const token = ++state.token;

  updateChrome(current);
  runCleanup();
  state.current = current;

  const root = shell.view;
  root.replaceChildren();
  root.setAttribute('aria-busy', 'true');
  document.title = `${current.title} · Little Ledger`;

  const finish = () => {
    root.removeAttribute('aria-busy');
    settleScroll(root, sameRoute, keepScroll);
  };

  if (!state.core) {
    showCoreError(root);
    finish();
    return;
  }

  if (current.kind === 'unknown') {
    showNotFound(root, location.hash);
    finish();
    return;
  }

  let module;
  try {
    module = await import(`./views/${current.file}`);
  } catch (error) {
    if (token !== state.token) return;
    if (await viewIsMissing(current.file)) showPending(root, current);
    else {
      console.error(`[ledger] No se pudo cargar la vista «${current.kind}».`, error);
      showViewError(root, error, current);
    }
    finish();
    return;
  }
  if (token !== state.token) return;

  try {
    if (typeof module.render !== 'function') {
      throw new Error(`La vista «${current.file}» no exporta render().`);
    }
    let result = module.render(root, makeCtx(current.params, current.query, current));
    if (result && typeof result.then === 'function') result = await result;
    if (token !== state.token) {
      if (typeof result === 'function') result();
      return;
    }
    if (typeof result === 'function') state.cleanup = result;
  } catch (error) {
    if (token !== state.token) return;
    console.error(`[ledger] Falló la vista «${current.kind}».`, error);
    showViewError(root, error, current);
  } finally {
    if (token === state.token) finish();
  }
}

/* Distingue «el archivo aún no existe» (pantalla en preparación) de un error real. */
async function viewIsMissing(file) {
  try {
    const response = await fetch(new URL(`./views/${file}`, import.meta.url), { method: 'HEAD', cache: 'no-store' });
    return response.status === 404;
  } catch {
    return false;
  }
}

function settleScroll(root, keepPosition, top) {
  window.scrollTo({ top: keepPosition ? top : 0, left: 0, behavior: 'auto' });
  if (!keepPosition) root.focus({ preventScroll: true });
}

function updateChrome(current) {
  for (const [id, link] of shell.links) {
    const active = current.tab === id;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const back = nav.backInfo();
  shell.brand.hidden = Boolean(back);
  shell.back.hidden = !back;
  shell.backLabel.textContent = back ? back.label : '';
  shell.back.setAttribute('aria-label', back ? `Volver a ${back.label}` : 'Volver');
  shell.section.textContent = back || (current.tab && current.title !== 'Inicio') ? current.title : '';
  document.body.classList.toggle('is-fullscreen', Boolean(current.fullscreen));
}

function runCleanup() {
  const cleanup = state.cleanup;
  state.cleanup = null;
  if (typeof cleanup !== 'function') return;
  try {
    cleanup();
  } catch (error) {
    console.error('[ledger] Falló la limpieza de la vista anterior.', error);
  }
}

/* ------------------------------------------------------------------ *
 * Avisos en la página (nunca dejar el hueco en blanco)
 * ------------------------------------------------------------------ */

function noticePage(children) {
  return ui.el('div', { class: 'page' }, ui.el('div', { class: 'notice', role: 'alert' }, children));
}

function showCoreError(root) {
  root.replaceChildren(
    noticePage([
      ui.el('p', null, 'No se pudieron cargar los datos de la app.'),
      ui.el('p', { class: 'notice-detail' }, 'Puede que falte algún archivo o que el navegador esté sin conexión.'),
      ui.el('p', null, ui.el('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Recargar')),
    ])
  );
}

function showViewError(root, error, current) {
  root.replaceChildren(
    noticePage([
      ui.el('p', null, 'No se pudo mostrar esta pantalla.'),
      ui.el('p', { class: 'notice-detail' }, 'Puede que falte un archivo o que el navegador esté sin conexión.'),
      error?.message ? ui.el('p', { class: 'notice-detail' }, String(error.message)) : null,
      ui.el('p', null, ui.el('button', { class: 'btn', type: 'button', onclick: () => route() }, 'Reintentar')),
      ui.el('p', { class: 'small' }, 'Pantalla: ', current.title || current.kind),
    ])
  );
}

function showPending(root, current) {
  const back = current.fullscreen
    ? ui.el('a', { class: 'btn', href: DEFAULT_HASH }, 'Volver al inicio')
    : null;
  root.replaceChildren(
    ui.el(
      'div',
      { class: 'page pending-view' },
      ui.el('h1', null, current.title),
      ui.emptyState({
        icon: 'herramienta',
        title: 'Pantalla en preparación',
        text: 'Esta sección llegará en una próxima versión de Little Ledger.',
        action: back,
      })
    )
  );
}

function showNotFound(root, hash) {
  root.replaceChildren(
    ui.el(
      'div',
      { class: 'page' },
      ui.el('h1', null, 'Página no encontrada'),
      ui.el('p', { class: 'muted' }, 'No existe la ruta ', ui.el('span', { class: 'num' }, hash || '#'), '.'),
      ui.el('p', null, ui.el('a', { class: 'btn', href: DEFAULT_HASH }, 'Ir al inicio'))
    )
  );
}
