/* Little Ledger — Ajustes (#/ajustes).
 *
 * Pantalla principal: lista de subpantallas. Cada una cabe en 390×844 y se abre
 * con #/ajustes?s=<id>: pref (Preferencias, pestañas Período | Pantalla),
 * apariencia, pin, datos, atajo (pestañas Pasos | Enlaces) y acerca.
 *
 * Exporta también pinGate(ctx) → Promise: el bloqueo con PIN al abrir la app
 * (app.js lo espera antes de pintar la primera ruta si settings.pin existe).
 * El PIN se guarda como hash ("s1:<largo>:<sha-256>" o "f1:…" sin WebCrypto):
 * es un bloqueo local, solo para disuadir.
 */

const STYLE_ID = 'l10-ajustes-style';
const VERSION = '3.0';

const SCREENS = [
  { id: 'pref', icon: 'calendario', title: 'Preferencias', hint: 'Período, cuenta por defecto y listas' },
  { id: 'apariencia', icon: 'ojo', title: 'Apariencia', hint: 'Tema oscuro, claro o del sistema' },
  { id: 'pin', icon: 'candado', title: 'PIN', hint: 'Bloqueo al abrir la app' },
  { id: 'datos', icon: 'descarga', title: 'Datos y copia', hint: 'Copia de seguridad, recalcular y borrar' },
  { id: 'atajo', icon: 'telefono', title: 'Atajo y widget', hint: 'Anotar desde la pantalla de inicio' },
  { id: 'acerca', icon: 'info', title: 'Acerca de', hint: 'Versión y privacidad' },
];

const PIN_MIN = 4;
const PIN_MAX = 6;

/* Estado que sobrevive a los repintados que provoca store.onChange. */
const memo = { prefTab: 'periodo', atajoTab: 'pasos', recalc: null };

/* ------------------------------------------------------------------ *
 * Estilos propios de la vista
 * ------------------------------------------------------------------ */

function setupStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
body:has(.l10) { height:100dvh; overflow:hidden; }
main.view:has(.l10) { height:calc(100dvh - 54px - var(--safe-top) - var(--nav-height) - var(--safe-bottom)); padding:10px var(--page-pad) 0; }
.l10 { height:100%; min-height:0; display:flex; flex-direction:column; gap:10px; }
.l10-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex:0 0 auto; }
.l10-head h1 { margin:0; font-size:1.45rem; }
.l10-body { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; gap:10px; }
.l10-scroll { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; }
.l10 .menu-list { margin:0; }
.l10 .menu-item { min-height:58px; }
.l10-field { display:flex; flex-direction:column; gap:6px; }
.l10-field > .label { color:var(--ink-soft); font-size:.84rem; }
.l10-field select { width:100%; min-height:46px; padding:8px 10px; border:1px solid var(--rule); border-radius:var(--radius); background:var(--paper); color:var(--ink); font:inherit; }
.l10-note { color:var(--ink-soft); font-size:.86rem; margin:0; }
.l10-error { color:var(--stamp); margin:0; min-height:1.3em; font-size:.9rem; }
.l10-actions { display:flex; flex-direction:column; gap:8px; }
.l10-actions .btn { width:100%; }
.l10-row { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 2px; border-bottom:1px solid var(--rule); }
.l10-row > :first-child { min-width:0; overflow-wrap:anywhere; }
.l10-themes { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.l10-theme { display:flex; flex-direction:column; align-items:center; gap:8px; padding:12px 6px; border:1.5px solid var(--rule); border-radius:var(--radius); background:none; color:var(--ink); font:inherit; cursor:pointer; }
.l10-theme.is-on { border-color:var(--stamp); }
.l10-swatch { width:56px; height:72px; border-radius:10px; border:1px solid var(--rule); display:flex; flex-direction:column; justify-content:flex-end; padding:6px; gap:4px; }
.l10-swatch i { display:block; height:5px; border-radius:3px; }
.l10-pin { display:flex; flex-direction:column; align-items:center; gap:14px; }
.l10-dots { display:flex; gap:14px; min-height:18px; }
.l10-dots span { width:14px; height:14px; border-radius:50%; border:1.5px solid var(--ink-soft); }
.l10-dots span.is-on { background:var(--ink); border-color:var(--ink); }
.l10-dots.is-wrong { animation:l10-shake .32s; }
@keyframes l10-shake { 25%{transform:translateX(-8px)} 75%{transform:translateX(8px)} }
.l10-pad { display:grid; grid-template-columns:repeat(3,72px); gap:12px; justify-content:center; }
.l10-pad button { height:60px; border:1px solid var(--rule); border-radius:50%; background:var(--paper-2); color:var(--ink); font-family:var(--font-num); font-size:1.4rem; cursor:pointer; -webkit-tap-highlight-color:transparent; }
.l10-pad button:active { background:var(--paper-3); }
.l10-pad button.is-ghost { background:none; border-color:transparent; font-family:var(--font-text); font-size:.9rem; }
.l10-gate { position:fixed; inset:0; z-index:200; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px; padding:calc(20px + var(--safe-top)) 20px calc(20px + var(--safe-bottom)); background:var(--paper); color:var(--ink); }
.l10-gate h1 { margin:0; font-size:1.3rem; font-weight:400; }
.l10-gate .l10-forgot { background:none; border:0; color:var(--ink-soft); font:inherit; font-size:.86rem; text-decoration:underline; cursor:pointer; }
.l10-steps { margin:0; padding-left:1.3em; display:flex; flex-direction:column; gap:10px; }
.l10-steps li { padding-left:4px; }
.l10-link { display:flex; align-items:center; gap:10px; padding:10px 2px; border-bottom:1px solid var(--rule); }
.l10-link-text { flex:1; min-width:0; }
.l10-link-text code { display:block; color:var(--ink-soft); font-family:var(--font-num); font-size:.72rem; overflow-wrap:anywhere; }
.l10-big { font-family:var(--font-num); font-size:1.5rem; }
`;
  document.head.append(style);
}

/* ------------------------------------------------------------------ *
 * PIN: hash y teclado
 * ------------------------------------------------------------------ */

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fnvHex(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  return h1.toString(16) + (h2 >>> 0).toString(16);
}

const hasSubtle = () => typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function';

export async function hashPin(pin) {
  const salted = `little-ledger:${pin}`;
  if (hasSubtle()) return `s1:${pin.length}:${await sha256Hex(salted)}`;
  return `f1:${pin.length}:${fnvHex(salted)}`;
}

function pinLength(stored) {
  const match = /^[a-z]\d:(\d):/.exec(String(stored || ''));
  return match ? Number(match[1]) : null;
}

export async function checkPin(pin, stored) {
  const value = String(stored || '');
  const salted = `little-ledger:${pin}`;
  if (value.startsWith('s1:')) {
    if (!hasSubtle()) return false;
    return value === `s1:${pin.length}:${await sha256Hex(salted)}`;
  }
  if (value.startsWith('f1:')) return value === `f1:${pin.length}:${fnvHex(salted)}`;
  return false;
}

/* Teclado de PIN: puntos + 3×4 teclas. onComplete(pin) → Promise<boolean|void>. */
function pinPad(ui, { length = null, onComplete, extra = null }) {
  const { el } = ui;
  let value = '';
  let busy = false;
  const dots = el('div', { class: 'l10-dots', 'aria-hidden': 'true' });
  const live = el('p', { class: 'l10-error', role: 'status' });

  function paint() {
    const count = length || Math.max(PIN_MIN, value.length);
    dots.replaceChildren(...Array.from({ length: count }, (_, i) => el('span', { class: i < value.length ? 'is-on' : '' })));
  }

  async function submit() {
    if (busy) return;
    if (value.length < PIN_MIN) {
      live.textContent = `El PIN tiene de ${PIN_MIN} a ${PIN_MAX} cifras.`;
      return;
    }
    busy = true;
    const ok = await onComplete(value);
    busy = false;
    if (ok === false) {
      value = '';
      paint();
      dots.classList.remove('is-wrong');
      void dots.offsetWidth;
      dots.classList.add('is-wrong');
    }
  }

  function press(key) {
    if (busy) return;
    live.textContent = '';
    if (key === 'del') value = value.slice(0, -1);
    else if (key === 'ok') return submit();
    else if (value.length < (length || PIN_MAX)) value += key;
    paint();
    if (length && value.length === length) submit();
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', length ? '' : 'ok', '0', 'del'];
  const pad = el(
    'div',
    { class: 'l10-pad' },
    keys.map((key) => {
      if (!key) return el('span');
      const label = key === 'del' ? 'Borrar' : key === 'ok' ? 'Listo' : key;
      return el(
        'button',
        {
          type: 'button',
          class: key === 'del' || key === 'ok' ? 'is-ghost' : '',
          'aria-label': key === 'del' ? 'Borrar cifra' : label,
          onclick: () => press(key),
        },
        label
      );
    })
  );

  const onKey = (event) => {
    if (/^\d$/.test(event.key)) press(event.key);
    else if (event.key === 'Backspace') press('del');
    else if (event.key === 'Enter' && !length) press('ok');
  };

  const root = el('div', { class: 'l10-pin' }, dots, live, pad, extra);
  root.setMessage = (text) => { live.textContent = text; };
  root.reset = () => { value = ''; paint(); };
  root.listen = () => { document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey); };
  paint();
  return root;
}

/* Bloqueo al abrir: resuelve cuando el PIN es correcto (o si se borran los datos). */
export function pinGate(ctx) {
  const { store, ui } = ctx;
  const stored = store.getSettings().pin;
  if (!stored) return Promise.resolve();
  setupStyle();

  return new Promise((resolve) => {
    let fails = 0;
    let stop = () => {};
    const finish = () => {
      stop();
      gate.remove();
      resolve();
    };

    const forgot = ui.el('button', {
      type: 'button',
      class: 'l10-forgot',
      onclick: async () => {
        const ok = await ui.confirmDialog(
          'Sin el PIN solo puedes empezar de cero: se borrarán todos los datos de este teléfono. ¿Continuar?',
          { confirmLabel: 'Borrar todo' }
        );
        if (!ok) return;
        store.resetAll();
        finish();
      },
    }, '¿Olvidaste el PIN?');

    const pad = pinPad(ui, {
      length: pinLength(stored),
      extra: forgot,
      onComplete: async (pin) => {
        if (await checkPin(pin, stored)) {
          finish();
          return true;
        }
        fails += 1;
        pad.setMessage(fails >= 3 ? 'PIN incorrecto. Espera un momento…' : 'PIN incorrecto.');
        if (fails >= 3) await new Promise((r) => setTimeout(r, 1500 * (fails - 2)));
        return false;
      },
    });

    const gate = ui.el(
      'div',
      { class: 'l10-gate', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Desbloquear Little Ledger' },
      ui.icon('candado', { size: 34 }),
      ui.el('h1', null, 'Little Ledger'),
      ui.el('p', { class: 'l10-note' }, 'Escribe tu PIN para entrar'),
      pad
    );
    document.body.append(gate);
    stop = pad.listen();
  });
}

/* ------------------------------------------------------------------ *
 * Vista
 * ------------------------------------------------------------------ */

export function render(root, ctx) {
  setupStyle();
  const { ui, query } = ctx;
  const screen = SCREENS.some((s) => s.id === query?.s) ? query.s : null;
  const page = ui.el('div', { class: 'page l10' });
  root.replaceChildren(page);

  if (!screen) return renderMenu(page, ctx);
  const builders = { pref: renderPrefs, apariencia: renderTheme, pin: renderPin, datos: renderData, atajo: renderShortcut, acerca: renderAbout };
  return builders[screen](page, ctx);
}

function header(ctx, title, withBack = true) {
  const { ui, navigate } = ctx;
  return ui.el(
    'div',
    { class: 'l10-head' },
    ui.el('h1', null, title),
    withBack ? ui.el('button', { type: 'button', class: 'btn btn-small', onclick: () => navigate('#/ajustes') }, '‹ Volver') : null
  );
}

function saveSafely(ctx, partial, message) {
  try {
    ctx.store.saveSettings(partial);
    if (message) ctx.ui.toast(message);
    return true;
  } catch (error) {
    ctx.ui.toast(error?.message || 'No se pudo guardar.');
    return false;
  }
}

function renderMenu(page, ctx) {
  const { ui } = ctx;
  const settings = ctx.store.getSettings();
  const items = SCREENS.map((s) =>
    ui.el(
      'li',
      null,
      ui.el(
        'a',
        { class: 'menu-item', href: `#/ajustes?s=${s.id}` },
        ui.el('span', { class: 'menu-item-icon' }, ui.icon(s.icon, { size: 22 })),
        ui.el(
          'span',
          { class: 'menu-item-text' },
          ui.el('span', { class: 'menu-item-title' }, s.title),
          ui.el('span', { class: 'menu-item-hint' }, s.id === 'pin' ? (settings.pin ? 'Activado' : 'Desactivado') : s.hint)
        ),
        ui.el('span', { class: 'menu-item-chev' }, ui.icon('derecha', { size: 18 }))
      )
    )
  );
  page.append(header(ctx, 'Ajustes', false), ui.el('div', { class: 'l10-scroll' }, ui.el('ul', { class: 'menu-list' }, items)));
}

/* ---------- Preferencias ---------- */

function renderPrefs(page, ctx) {
  const { ui, store } = ctx;
  const { el } = ui;

  const tabs = ui.segmented({
    label: 'Preferencias',
    value: memo.prefTab,
    options: [{ value: 'periodo', label: 'Período' }, { value: 'pantalla', label: 'Pantalla' }],
    onChange: (v) => { memo.prefTab = v; paint(); },
  });
  const body = el('div', { class: 'l10-body' });

  function field(label, control) {
    return el('div', { class: 'l10-field' }, el('span', { class: 'label' }, label), control);
  }

  function paint() {
    const now = store.getSettings();
    if (memo.prefTab === 'periodo') {
      const period = ui.segmented({
        label: 'Período por defecto',
        value: now.defaultPeriod,
        options: [{ value: 'day', label: 'Día' }, { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }, { value: 'year', label: 'Año' }],
        onChange: (v) => saveSafely(ctx, { defaultPeriod: v }, 'Período guardado'),
      });
      const monthDay = el(
        'select',
        { 'aria-label': 'Día de inicio del mes', onchange: (e) => saveSafely(ctx, { monthStartDay: Number(e.target.value) }, 'Inicio del mes guardado') },
        Array.from({ length: 28 }, (_, i) => el('option', { value: String(i + 1), selected: now.monthStartDay === i + 1 }, `Día ${i + 1}`))
      );
      const week = ui.segmented({
        label: 'Primer día de la semana',
        value: String(now.weekStart),
        options: [{ value: '1', label: 'Lunes' }, { value: '0', label: 'Domingo' }],
        onChange: (v) => saveSafely(ctx, { weekStart: Number(v) }, 'Semana guardada'),
      });
      const accounts = store.getAccounts();
      const account = el(
        'select',
        { 'aria-label': 'Cuenta por defecto', onchange: (e) => saveSafely(ctx, { defaultAccountId: e.target.value || null }, 'Cuenta por defecto guardada') },
        el('option', { value: '', selected: !now.defaultAccountId }, 'La primera de la lista'),
        accounts.map((a) => el('option', { value: a.id, selected: a.id === now.defaultAccountId }, a.name))
      );
      body.replaceChildren(
        field('Período por defecto', period),
        field('El mes empieza el', monthDay),
        field('La semana empieza el', week),
        field('Cuenta por defecto al anotar', account)
      );
    } else {
      const toggles = [
        ['hideBalance', 'Ocultar saldo', 'El saldo de Inicio aparece como •••'],
        ['compactList', 'Vista compacta', 'Movimientos en filas más bajas'],
        ['focusIncome', 'Abrir en Ingresos', 'Inicio muestra primero los ingresos'],
        ['noRounding', 'Sin redondear', 'Muestra siempre los centavos'],
        ['showAdjustments', 'Mostrar ajustes', 'Los ajustes de saldo aparecen en Movimientos'],
      ];
      body.replaceChildren(
        ...toggles.map(([key, label, hint]) =>
          ui.toggle({ label, hint, checked: Boolean(now[key]), onChange: (v) => saveSafely(ctx, { [key]: v }) })
        )
      );
    }
  }

  paint();
  page.append(header(ctx, 'Preferencias'), tabs, body);

}

/* ---------- Apariencia ---------- */

function renderTheme(page, ctx) {
  const { ui, store } = ctx;
  const { el } = ui;
  const current = store.getSettings().theme;
  const swatch = (bg, ink, accent) =>
    el('span', { class: 'l10-swatch', style: { background: bg } },
      el('i', { style: { background: ink, width: '70%' } }),
      el('i', { style: { background: accent, width: '45%' } }),
      el('i', { style: { background: ink, width: '85%' } }));
  const options = [
    { value: 'dark', label: 'Oscuro', art: swatch('#141210', '#e9e1cf', '#e0542e') },
    { value: 'light', label: 'Claro', art: swatch('#f4efe4', '#26221c', '#c2401f') },
    {
      value: 'system',
      label: 'Sistema',
      art: el('span', { class: 'l10-swatch', style: { background: 'linear-gradient(135deg,#141210 50%,#f4efe4 50%)' } }),
    },
  ];
  const grid = el(
    'div',
    { class: 'l10-themes', role: 'radiogroup', 'aria-label': 'Tema' },
    options.map((o) =>
      el('button', {
        type: 'button',
        role: 'radio',
        'aria-checked': o.value === current ? 'true' : 'false',
        class: `l10-theme${o.value === current ? ' is-on' : ''}`,
        onclick: () => saveSafely(ctx, { theme: o.value }, `Tema: ${o.label.toLowerCase()}`),
      }, o.art, o.label)
    )
  );
  page.append(
    header(ctx, 'Apariencia'),
    el('div', { class: 'l10-body' },
      grid,
      el('p', { class: 'l10-note' }, '«Sistema» sigue el modo claro u oscuro del teléfono.'))
  );
}

/* ---------- PIN ---------- */

function renderPin(page, ctx) {
  const { ui, store } = ctx;
  const { el } = ui;
  const body = el('div', { class: 'l10-body' });
  let stop = () => {};
  page.append(header(ctx, 'PIN'), body);

  function showStatus() {
    stop();
    stop = () => {};
    if (!store.getSettings().pin) {
      body.replaceChildren(
        el('div', { class: 'l10-row' }, el('span', null, 'Bloqueo con PIN'), el('strong', null, 'Desactivado')),
        el('p', { class: 'l10-note' }, `Pide un PIN de ${PIN_MIN} a ${PIN_MAX} cifras cada vez que abres la app. Es un bloqueo local para disuadir: no cifra tus datos.`),
        el('div', { class: 'l10-actions' }, el('button', { type: 'button', class: 'btn btn-stamp', onclick: () => askNew() }, 'Activar PIN'))
      );
    } else {
      body.replaceChildren(
        el('div', { class: 'l10-row' }, el('span', null, 'Bloqueo con PIN'), el('strong', null, 'Activado')),
        el('p', { class: 'l10-note' }, 'La app pide el PIN al abrirse. Si lo olvidas, solo podrás entrar borrando los datos.'),
        el('div', { class: 'l10-actions' },
          el('button', { type: 'button', class: 'btn', onclick: () => askCurrent(() => askNew()) }, 'Cambiar PIN'),
          el('button', { type: 'button', class: 'btn', onclick: () => askCurrent(() => saveSafely(ctx, { pin: null }, 'PIN desactivado')) }, 'Quitar PIN'))
      );
    }
  }

  function step(title, opts) {
    stop();
    const pad = pinPad(ui, opts);
    body.replaceChildren(
      el('p', { class: 'l10-note', style: { textAlign: 'center' } }, title),
      pad,
      el('div', { class: 'l10-actions' }, el('button', { type: 'button', class: 'btn btn-small', onclick: () => showStatus() }, 'Cancelar'))
    );
    stop = pad.listen();
    return pad;
  }

  function askCurrent(next) {
    const pin = store.getSettings().pin;
    const pad = step('Escribe tu PIN actual', {
      length: pinLength(pin),
      onComplete: async (value) => {
        if (await checkPin(value, pin)) { next(); return true; }
        pad.setMessage('PIN incorrecto.');
        return false;
      },
    });
  }

  function askNew() {
    step(`Elige un PIN de ${PIN_MIN} a ${PIN_MAX} cifras y toca «Listo»`, {
      onComplete: async (first) => {
        const pad = step('Repite el PIN', {
          length: first.length,
          onComplete: async (second) => {
            if (second !== first) {
              pad.setMessage('No coincide. Vuelve a intentarlo.');
              return false;
            }
            stop();
            saveSafely(ctx, { pin: await hashPin(first) }, 'PIN activado');
            return true;
          },
        });
        return true;
      },
    });
  }


  showStatus();
  return () => stop();
}

/* ---------- Datos y copia ---------- */

export function backupFileName(format) {
  return `little-ledger-${format.today()}.json`;
}

export function downloadBackup(ctx) {
  const { store, format, ui } = ctx;
  const json = store.exportJSON();
  const name = backupFileName(format);
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = ui.el('a', { href: url, download: name, style: { display: 'none' } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  ui.toast('Copia descargada');
}

async function shareBackup(ctx) {
  const { store, format, ui } = ctx;
  const file = new File([store.exportJSON()], backupFileName(format), { type: 'application/json' });
  try {
    await navigator.share({ files: [file], title: 'Copia de Little Ledger' });
  } catch (error) {
    if (error?.name !== 'AbortError') ui.toast('No se pudo compartir. Usa «Descargar».');
  }
}

function renderData(page, ctx) {
  const { ui, store, format, navigate } = ctx;
  const { el } = ui;
  const btn = (text, onclick, cls = 'btn') => el('button', { type: 'button', class: cls, onclick }, text);
  const data = store.load();
  const canShare = typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] });

  const recalc = () => {
    try {
      store.runRecurring(format.today());
      const result = store.balances();
      memo.recalc = { at: new Date().toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }), total: result.total, count: result.accounts.length };
      ui.toast('Saldos recalculados');
      paintRecalc();
    } catch (error) {
      ui.toast(error?.message || 'No se pudo recalcular.');
    }
  };

  const recalcOut = el('p', { class: 'l10-note', role: 'status' });
  const paintRecalc = () => {
    recalcOut.textContent = memo.recalc
      ? `Total ${format.money(memo.recalc.total)} en ${memo.recalc.count} cuentas · ${memo.recalc.at}`
      : 'Vuelve a sumar todos los movimientos de cada cuenta y genera los pagos habituales vencidos.';
  };
  paintRecalc();

  const eraseMovements = async () => {
    if (!(await ui.confirmDialog('Se borrarán todos los movimientos y el historial de importaciones. Cuentas, categorías, metas y ajustes se conservan.', { confirmLabel: 'Borrar movimientos' }))) return;
    store.clearTransactions();
    ui.toast('Movimientos borrados');
  };

  const eraseAll = async () => {
    if (!(await ui.confirmDialog('Se borrarán TODOS los datos de Little Ledger en este teléfono. ¿Descargaste una copia?', { confirmLabel: 'Continuar' }))) return;
    if (!(await ui.confirmDialog('Última confirmación: esto no se puede deshacer.', { confirmLabel: 'Eliminar todo' }))) return;
    store.resetAll();
    memo.recalc = null;
    ui.toast('Datos eliminados');
    navigate('#/inicio');
  };

  page.append(
    header(ctx, 'Datos y copia'),
    el('div', { class: 'l10-body' },
      el('div', { class: 'l10-row' },
        el('span', null, 'Guardado en este teléfono'),
        el('span', { class: 'num' }, `${data.transactions.length} mov. · ${data.accounts.length} cuentas`)),
      el('div', { class: 'l10-actions' },
        btn('Descargar copia de seguridad', () => downloadBackup(ctx), 'btn btn-stamp'),
        canShare ? btn('Compartir copia', () => shareBackup(ctx)) : null,
        btn('Restaurar una copia…', () => navigate('#/importar?paso=ledger'))),
      el('div', { class: 'l10-actions' }, btn('Recalcular saldos', recalc), recalcOut),
      el('div', { class: 'l10-actions' },
        btn('Borrar solo los movimientos', eraseMovements),
        btn('Eliminar todo', eraseAll)))
  );
}

/* ---------- Atajo y widget ---------- */

function appBase() {
  return `${location.origin}${location.pathname}`;
}

async function copyText(ui, text) {
  try {
    await navigator.clipboard.writeText(text);
    ui.toast('Enlace copiado');
  } catch {
    ui.toast('No se pudo copiar; mantén pulsado el enlace.');
  }
}

function renderShortcut(page, ctx) {
  const { ui } = ctx;
  const { el } = ui;
  const tabs = ui.segmented({
    label: 'Atajo',
    value: memo.atajoTab,
    options: [{ value: 'pasos', label: 'Pasos' }, { value: 'enlaces', label: 'Enlaces' }],
    onChange: (v) => { memo.atajoTab = v; paint(); },
  });
  const body = el('div', { class: 'l10-scroll' });

  function paint() {
    if (memo.atajoTab === 'pasos') {
      const steps = [
        'Primero añade Little Ledger a la pantalla de inicio: en Safari, Compartir › «Añadir a pantalla de inicio».',
        'Abre la app Atajos y toca «+» para crear un atajo nuevo.',
        'Añade la acción «Abrir URL» y pega uno de los enlaces de la pestaña Enlaces (por ejemplo, Anotar gasto).',
        'Ponle nombre («Anotar gasto») y un ícono. Guarda.',
        'Para el widget: mantén pulsada la pantalla de inicio › «+» › Atajos, y elige el atajo.',
        'También puedes lanzarlo tocando dos veces la parte trasera del iPhone: Ajustes › Accesibilidad › Tocar › Toque atrás.',
      ];
      body.replaceChildren(
        el('ol', { class: 'l10-steps' }, steps.map((t) => el('li', null, t))),
        el('p', { class: 'l10-note', style: { marginTop: '12px' } },
          'Nota: en iPhone, «Abrir URL» abre Safari, que guarda sus datos aparte de la app instalada. Anota siempre desde el mismo lugar o pasa tus datos con una copia.')
      );
    } else {
      const links = [
        ['Anotar gasto', 'nuevo/gasto'],
        ['Anotar ingreso', 'nuevo/ingreso'],
        ['Nueva transferencia', 'nuevo/transferencia'],
        ['Aporte a una meta', 'nuevo/aporte'],
        ['Inicio', 'inicio'],
      ];
      body.replaceChildren(
        ...links.map(([label, path]) => {
          const url = `${appBase()}#/${path}`;
          return el('div', { class: 'l10-link' },
            el('span', { class: 'l10-link-text' }, label, el('code', null, url)),
            el('button', { type: 'button', class: 'btn btn-small', 'aria-label': `Copiar enlace: ${label}`, onclick: () => copyText(ui, url) }, 'Copiar'));
        })
      );
    }
  }

  paint();
  page.append(header(ctx, 'Atajo y widget'), tabs, body);
}

/* ---------- Acerca de ---------- */

function renderAbout(page, ctx) {
  const { ui } = ctx;
  const { el } = ui;
  page.append(
    header(ctx, 'Acerca de'),
    el('div', { class: 'l10-body' },
      el('div', { class: 'l10-row' }, el('span', null, 'Little Ledger'), el('span', { class: 'num' }, `versión ${VERSION}`)),
      el('p', null, 'Tu libreta diaria de gastos, ingresos y ahorro, en bolivianos.'),
      el('p', { class: 'l10-note' }, 'Tus datos se quedan en este teléfono: no hay cuentas, servidores ni publicidad. Descarga una copia de seguridad de vez en cuando desde «Datos y copia».'),
      el('p', { class: 'l10-note' }, 'Funciona sin conexión una vez instalada.'))
  );
}
