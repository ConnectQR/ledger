/* Little Ledger — detalle de un movimiento (#/mov/<id>).
 *
 * Pantalla fija: «‹ Movimientos» arriba, el importe grande, pestañas
 * «Datos | Fotos (n)» y abajo las acciones Editar · Duplicar · Eliminar.
 *   Editar    → #/nuevo/<tipo>?id=<id> (vista Anotar; los ajustes de saldo
 *               se corrigen desde Cuentas → «Ajustar saldo»).
 *   Duplicar  → store.duplicateTransaction (fecha de hoy, sin fotos) y abre la copia.
 *   Eliminar  → confirma, borra el movimiento y sus fotos (photos.js) y vuelve a la lista.
 * Las fotos se leen con js/photos.js (getPhotoURL); si aún no existe, la
 * pestaña lo indica sin romper la pantalla.
 */

import { ensureStyle as ensureListStyle, fitScreen, KIND_LABEL } from './movimientos.js';

const STYLE_ID = 'll-movd-style';
const NEW_TYPE = { expense: 'gasto', income: 'ingreso', transfer: 'transferencia', contribution: 'aporte' };
const SOURCE_LABEL = { manual: 'Anotado a mano', gestor: 'Importado de Gestor de gastos', recurring: 'Pago habitual', ahorro: 'Traído de Ahorro' };
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function ensureStyle() {
  ensureListStyle();
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.md-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.md-back { display: inline-flex; align-items: center; gap: 2px; min-height: 44px; padding: 0 8px 0 0; color: var(--ink-soft); text-decoration: none; font-size: .95rem; }
.md-kind { color: var(--stamp); font: 700 .7rem var(--font-num); letter-spacing: .14em; text-transform: uppercase; }
.md-hero { display: flex; align-items: center; gap: 14px; padding: 6px 0 14px; border-bottom: 2px solid var(--ink); }
.md-hero .tx-icon { width: 52px; height: 52px; flex: 0 0 auto; }
.md-hero-text { display: flex; flex-direction: column; min-width: 0; }
.md-title { margin: 0; overflow: hidden; font-size: 1.3rem; font-weight: 400; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }
.md-amount { font-family: var(--font-num); font-size: 2rem; line-height: 1.15; white-space: nowrap; }
.md-amount.is-neg { color: var(--stamp); }
.md-pane { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.md-rows { margin: 0; padding: 0; }
.md-row { display: grid; grid-template-columns: 7.2em minmax(0, 1fr); gap: 10px; padding: 11px 2px; border-bottom: 1px solid var(--rule); }
.md-row dt { color: var(--ink-soft); font: 700 .7rem/1.9 var(--font-num); letter-spacing: .1em; text-transform: uppercase; }
.md-row dd { margin: 0; overflow-wrap: anywhere; }
.md-row a { color: var(--ink); }
.md-tags { display: flex; flex-wrap: wrap; gap: 4px 10px; font-family: var(--font-num); font-size: .9rem; }
.md-photos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding-top: 4px; }
.md-photo { aspect-ratio: 1; padding: 0; overflow: hidden; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper-2); cursor: zoom-in; }
.md-photo img { display: block; width: 100%; height: 100%; object-fit: cover; }
.md-photo.is-missing { display: grid; place-items: center; color: var(--ink-faint); cursor: default; }
.md-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding-top: 10px; border-top: 1px solid var(--rule); }
.md-action { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 58px; padding: 6px 4px;
  border: 1px solid var(--rule); border-radius: 12px; background: var(--paper-2); color: var(--ink); font: inherit; font-size: .88rem; text-decoration: none; cursor: pointer; }
.md-action:active { background: var(--paper-3); }
.md-action:disabled { opacity: .45; cursor: default; }
.md-action.is-danger { color: var(--stamp); }
.md-viewer { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; background: rgba(0, 0, 0, .94); }
.md-viewer-top { display: flex; justify-content: space-between; align-items: center; padding: calc(8px + var(--safe-top)) 10px 8px; color: #f3ebd5; font-family: var(--font-num); }
.md-viewer-img { flex: 1 1 auto; min-height: 0; display: grid; place-items: center; padding: 8px; }
.md-viewer-img img { max-width: 100%; max-height: 100%; object-fit: contain; }
.md-viewer-nav { display: flex; justify-content: center; gap: 24px; padding: 8px 0 calc(14px + var(--safe-bottom)); }
.md-viewer .icon-btn { color: #f3ebd5; }
`;
  document.head.appendChild(style);
}

function longDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
  if (!m) return String(ymd || '');
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${WEEKDAYS[date.getUTCDay()]} ${Number(m[3])} de ${MONTHS[Number(m[2]) - 1]} de ${m[1]}`;
}

async function loadPhotos() {
  try {
    return await import('../photos.js');
  } catch {
    return null;
  }
}

export function render(root, ctx) {
  ensureStyle();
  const { store, format, ui, navigate } = ctx;
  const { el } = ui;
  const id = ctx.params?.id || '';
  const tx = store.getTransaction(id);

  const back = el(
    'a',
    { class: 'md-back', href: '#/mov' },
    ui.icon('izquierda', { size: 20 }),
    'Movimientos'
  );

  if (!tx) {
    root.replaceChildren(
      el(
        'div',
        { class: 'page' },
        el('div', { class: 'md-top' }, back),
        el('h1', { class: 'mv-sr' }, 'Movimiento no encontrado'),
        ui.emptyState({
          icon: 'buscar',
          title: 'Este movimiento ya no existe',
          text: 'Puede que se haya eliminado.',
          action: el('a', { class: 'btn', href: '#/mov' }, 'Ver movimientos'),
        })
      )
    );
    return undefined;
  }

  const category = tx.categoryId ? store.getCategory(tx.categoryId) : null;
  const account = tx.accountId ? store.getAccount(tx.accountId) : null;
  const toAccount = tx.toAccountId ? store.getAccount(tx.toAccountId) : null;
  const goal = tx.goalId ? store.getGoal(tx.goalId) : null;

  /* ---------- Cabecera ---------- */

  const isWithdrawal = tx.kind === 'contribution' && tx.amount < 0;
  const kindText = isWithdrawal ? 'Retiro de meta' : KIND_LABEL[tx.kind] || 'Movimiento';
  let title = kindText;
  if ((tx.kind === 'expense' || tx.kind === 'income') && category) title = category.name;
  else if (tx.kind === 'transfer') title = `${account?.name || '¿?'} → ${toAccount?.name || '¿?'}`;
  else if (tx.kind === 'contribution') title = goal?.name || 'Meta eliminada';
  else if (tx.kind === 'adjustment') title = account?.name || 'Cuenta';

  const signed = ui.signedAmount(tx);
  const amountText = tx.kind === 'transfer' ? format.money(Math.abs(tx.amount)) : `${signed > 0 ? '+' : signed < 0 ? '−' : ''}${format.money(Math.abs(signed))}`;

  // Reutiliza la insignia de txRow para el ícono con su color.
  const badge = ui.txRow(tx, { category, account, toAccount, goal }).querySelector('.tx-icon');

  const hero = el(
    'div',
    { class: 'md-hero mv-fixed' },
    badge,
    el(
      'div',
      { class: 'md-hero-text' },
      el('h1', { class: 'md-title' }, title),
      el('span', { class: `md-amount${signed < 0 ? ' is-neg' : ''}` }, amountText)
    )
  );

  /* ---------- Pestaña Datos ---------- */

  const row = (label, value) => (value ? el('div', { class: 'md-row' }, el('dt', null, label), el('dd', null, value)) : null);
  const accountLink = (a) =>
    a ? el('a', { href: `#/mov?cuenta=${encodeURIComponent(a.id)}` }, a.name + (a.archived ? ' (archivada)' : '')) : 'Cuenta eliminada';

  const data = el(
    'dl',
    { class: 'md-rows' },
    row('Tipo', kindText),
    tx.kind === 'expense' || tx.kind === 'income'
      ? row('Categoría', category ? el('a', { href: `#/categoria/${encodeURIComponent(category.id)}` }, category.name) : 'Sin categoría')
      : null,
    tx.kind === 'contribution' ? row('Meta', goal ? el('a', { href: `#/meta/${encodeURIComponent(goal.id)}` }, goal.name) : 'Meta eliminada') : null,
    row(tx.kind === 'transfer' ? 'Desde' : 'Cuenta', accountLink(account)),
    tx.kind === 'transfer' ? row('Hacia', accountLink(toAccount)) : null,
    row('Fecha', `${longDate(tx.date)}${tx.time ? ` · ${tx.time}` : ''}`),
    row('Nota', tx.note || null),
    Array.isArray(tx.tags) && tx.tags.length
      ? row('Etiquetas', el('span', { class: 'md-tags' }, tx.tags.map((t) => el('a', { href: `#/mov?etiqueta=${encodeURIComponent(t)}` }, `#${t}`))))
      : null,
    row('Origen', SOURCE_LABEL[tx.source] || null)
  );

  /* ---------- Pestaña Fotos ---------- */

  const photoIds = Array.isArray(tx.photoIds) ? tx.photoIds : [];
  const urls = [];
  let disposed = false;
  const photosPane = el('div', { class: 'md-photos-wrap' });

  async function drawPhotos() {
    if (!photoIds.length) {
      photosPane.replaceChildren(
        ui.emptyState({
          icon: 'foto',
          title: 'Sin fotos',
          text: tx.kind === 'adjustment' ? 'Este movimiento no tiene fotos.' : 'Puedes añadir hasta 3 fotos al editar el movimiento.',
        })
      );
      return;
    }
    const photos = await loadPhotos();
    if (disposed) return;
    if (!photos || typeof photos.getPhotoURL !== 'function') {
      photosPane.replaceChildren(ui.emptyState({ icon: 'foto', title: 'No se pueden mostrar las fotos', text: 'Falta el módulo de fotos en esta versión.' }));
      return;
    }
    const loaded = await Promise.all(
      photoIds.map(async (photoId) => {
        try {
          return await photos.getPhotoURL(photoId);
        } catch {
          return null;
        }
      })
    );
    if (disposed) {
      loaded.forEach((u) => { if (u && u.startsWith('blob:')) URL.revokeObjectURL(u); });
      return;
    }
    urls.push(...loaded.filter(Boolean));
    const shown = loaded.filter(Boolean);
    photosPane.replaceChildren(
      el(
        'div',
        { class: 'md-photos' },
        loaded.map((url, index) =>
          url
            ? el(
                'button',
                { type: 'button', class: 'md-photo', 'aria-label': `Ver foto ${index + 1}`, onclick: () => openViewer(shown, shown.indexOf(url)) },
                el('img', { src: url, alt: `Foto ${index + 1} del movimiento` })
              )
            : el('span', { class: 'md-photo is-missing', title: 'Foto no disponible' }, ui.icon('foto', { size: 26 }))
        )
      )
    );
  }

  function openViewer(list, start) {
    if (!list.length) return;
    let index = Math.max(0, start);
    const counter = el('span');
    const img = el('img', { alt: '' });
    const prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Foto anterior', onclick: () => show(index - 1) }, ui.icon('izquierda', { size: 26 }));
    const next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Foto siguiente', onclick: () => show(index + 1) }, ui.icon('derecha', { size: 26 }));
    const closeBtn = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: () => close() }, ui.icon('cerrar', { size: 24 }));
    const viewer = el(
      'div',
      { class: 'md-viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Fotos del movimiento' },
      el('div', { class: 'md-viewer-top' }, counter, closeBtn),
      el('div', { class: 'md-viewer-img', onclick: (e) => { if (e.target === e.currentTarget) close(); } }, img),
      list.length > 1 ? el('div', { class: 'md-viewer-nav' }, prev, next) : null
    );
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') show(index - 1);
      else if (e.key === 'ArrowRight') show(index + 1);
    };
    function show(i) {
      index = (i + list.length) % list.length;
      img.src = list[index];
      img.alt = `Foto ${index + 1} de ${list.length}`;
      counter.textContent = `${index + 1} / ${list.length}`;
    }
    function close() {
      document.removeEventListener('keydown', onKey, true);
      viewer.remove();
    }
    show(index);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(viewer);
    closeBtn.focus({ preventScroll: true });
    closeViewer = close;
  }
  let closeViewer = null;

  /* ---------- Pestañas ---------- */

  const pane = el('div', { class: 'md-pane' }, data);
  let photosDrawn = false;
  const tabs = ui.segmented({
    options: [
      { value: 'datos', label: 'Datos' },
      { value: 'fotos', label: photoIds.length ? `Fotos (${photoIds.length})` : 'Fotos' },
    ],
    value: 'datos',
    label: 'Secciones del movimiento',
    onChange: (tab) => {
      if (tab === 'fotos') {
        pane.replaceChildren(photosPane);
        if (!photosDrawn) {
          photosDrawn = true;
          drawPhotos();
        }
      } else {
        pane.replaceChildren(data);
      }
      pane.scrollTop = 0;
    },
  });

  /* ---------- Acciones ---------- */

  const action = (iconName, label, attrs) =>
    el(attrs.href ? 'a' : 'button', { class: `md-action${attrs.danger ? ' is-danger' : ''}`, type: attrs.href ? null : 'button', ...attrs, danger: null }, ui.icon(iconName, { size: 22 }), el('span', null, label));

  const newType = NEW_TYPE[tx.kind];
  const editBtn = newType
    ? action('lapiz', 'Editar', { href: `#/nuevo/${newType}?id=${encodeURIComponent(tx.id)}` })
    : action('lapiz', 'Editar', {
        onclick: () => ui.toast('Los ajustes de saldo se corrigen en Cuentas → Ajustar saldo.'),
        'aria-describedby': null,
      });

  const duplicateBtn = action('copiar', 'Duplicar', {
    onclick: () => {
      try {
        const copy = store.duplicateTransaction(tx.id);
        if (!copy) throw new Error('No se encontró el movimiento.');
        ui.toast('Duplicado con fecha de hoy');
        navigate(`#/mov/${encodeURIComponent(copy.id)}`);
      } catch (error) {
        ui.toast(error?.message || 'No se pudo duplicar.');
      }
    },
  });

  const deleteBtn = action('basura', 'Eliminar', {
    danger: true,
    onclick: async () => {
      const ok = await ui.confirmDialog(`¿Eliminar este movimiento de ${amountText}${photoIds.length ? ' y sus fotos' : ''}? No se puede deshacer.`, {
        confirmLabel: 'Eliminar',
      });
      if (!ok) return;
      let removed;
      try {
        removed = store.removeTransaction(tx.id);
      } catch (error) {
        ui.toast(error?.message || 'No se pudo eliminar.');
        return;
      }
      const ids = removed?.photoIds || [];
      if (ids.length) {
        const photos = await loadPhotos();
        if (photos && typeof photos.deletePhoto === 'function') {
          await Promise.all(ids.map((p) => Promise.resolve().then(() => photos.deletePhoto(p)).catch(() => {})));
        }
      }
      ui.toast('Movimiento eliminado');
      navigate('#/mov');
    },
  });

  const screen = el(
    'div',
    { class: 'page mv-screen' },
    el('div', { class: 'md-top mv-fixed' }, back, el('span', { class: 'md-kind' }, kindText)),
    hero,
    el('div', { class: 'mv-fixed' }, tabs),
    pane,
    el('div', { class: 'md-actions mv-fixed' }, editBtn, duplicateBtn, deleteBtn)
  );

  root.replaceChildren(screen);
  const unfit = fitScreen(screen);

  return () => {
    disposed = true;
    unfit();
    closeViewer?.();
    for (const url of urls) if (typeof url === 'string' && url.startsWith('blob:')) URL.revokeObjectURL(url);
  };
}
