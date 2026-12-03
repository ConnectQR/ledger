/* Little Ledger — Por clasificar (#/clasificar).
 *
 * Movimientos importados del banco que siguen en la categoría «Por clasificar».
 * Arriba el contador; debajo la lista (lo único que se desplaza). Al tocar uno
 * se abre una hoja con las categorías (chips) y las etiquetas. Al guardar se
 * recuerda comercio → categoría y, si hay más pendientes del mismo comercio,
 * se ofrece aplicarles la misma categoría con un toque.
 */

import { ensureStyle, fitScreen, openPanel } from './movimientos.js';

const STYLE_ID = 'll-cls-style';
let panel = null; // hoja abierta (a nivel de módulo para sobrevivir a los repintados)

function ensureClsStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.cls-head { flex: 0 0 auto; display: flex; flex-direction: column; gap: 4px; }
.cls-head h1 { margin: 0; }
.cls-count { margin: 0; color: var(--ink-2, inherit); }
.cls-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.cls-done { flex: 1 1 auto; display: grid; place-items: center; text-align: center; }
.cls-panel { display: flex; flex-direction: column; gap: 10px; padding: 4px 2px 8px; }
.cls-cats { max-height: 34vh; overflow-y: auto; }
.cls-cats .chips { flex-wrap: wrap; }
.cls-tags .chips { flex-wrap: nowrap; }
.cls-label { margin: 0; font-weight: 600; }
.cls-actions { display: flex; gap: 8px; }
.cls-actions .btn { flex: 1 1 0; }
`;
  document.head.appendChild(style);
}

/* Clave estable de comercio (misma regla que js/bank.js). */
export function merchantKeyOf(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const merchantOf = (tx) => String(tx.merchant || '').trim();

export function render(root, ctx) {
  ensureStyle();
  ensureClsStyle();
  const { store, ui, format } = ctx;
  const { el } = ui;

  const screen = el('div', { class: 'page mv-screen' });
  root.replaceChildren(screen);
  const unfit = fitScreen(screen);
  const accountName = (id) => store.getAccounts({ includeArchived: true }).find((a) => a.id === id)?.name || '';

  function paint() {
    const pending = store.getPendingClassification();
    const head = el(
      'div',
      { class: 'cls-head' },
      el('h1', null, 'Por clasificar'),
      el('p', { class: 'cls-count', 'aria-live': 'polite' },
        pending.length === 0
          ? 'Todo clasificado'
          : `${pending.length} ${pending.length === 1 ? 'pendiente' : 'pendientes'}`)
    );

    if (!pending.length) {
      screen.replaceChildren(
        head,
        el('div', { class: 'cls-done' }, ui.emptyState({
          icon: 'hoja',
          title: '¡Listo!',
          text: 'No quedan movimientos del banco por clasificar.',
          action: el('a', { class: 'btn', href: '#/mov' }, 'Ver movimientos'),
        }))
      );
      return;
    }

    const categories = new Map(store.getCategories({ includeArchived: true }).map((c) => [c.id, c]));
    const list = el('div', { class: 'cls-list', role: 'list' });
    for (const tx of pending) {
      const row = ui.txRow(tx, {
        category: categories.get(tx.categoryId),
        account: { name: accountName(tx.accountId) },
        showDate: true,
        compact: true,
        onClick: () => openClassify(tx),
      });
      row.setAttribute('role', 'listitem');
      row.dataset.txid = tx.id;
      list.append(row);
    }
    screen.replaceChildren(head, list);
  }

  function openClassify(tx) {
    panel?.close();
    const cats = store.getCategories({ type: tx.kind === 'income' ? 'income' : 'expense' })
      .filter((c) => c.name !== store.PENDING_CATEGORY_NAME);
    const state = { categoryId: null, tags: [...(tx.tags || [])] };
    const merchant = merchantOf(tx);
    const key = merchantKeyOf(merchant);
    const body = el('div', { class: 'cls-panel' });
    const title = merchant || tx.note || 'Movimiento';

    const catChips = ui.chips({
      options: cats.map((c) => ({ value: c.id, label: c.name, icon: c.icon, color: c.color })),
      value: null,
      label: 'Categoría',
      onChange: (value) => { state.categoryId = value; save.disabled = !value; },
    });

    const knownTags = [...new Set([...store.getTags(), ...state.tags])];
    const tagChips = knownTags.length
      ? ui.chips({
        options: knownTags.map((t) => ({ value: t, label: `#${t}` })),
        value: state.tags,
        multiple: true,
        scroll: true,
        label: 'Etiquetas',
        onChange: (value) => { state.tags = value; },
      })
      : null;

    const save = el('button', { class: 'btn btn-stamp', type: 'button', disabled: true, onclick: () => commit() }, 'Guardar');
    const cancel = el('button', { class: 'btn', type: 'button', onclick: () => panel?.close() }, 'Cancelar');

    body.append(
      el('p', { class: 'muted' }, `${format.dateLabel(tx.date)}${tx.note && tx.note !== merchant ? ` · ${tx.note}` : ''}`),
      el('p', { class: 'cls-label' }, 'Categoría'),
      el('div', { class: 'cls-cats' }, cats.length ? catChips : el('p', { class: 'muted' }, 'No hay categorías de este tipo.')),
      tagChips ? el('p', { class: 'cls-label' }, 'Etiquetas') : null,
      tagChips ? el('div', { class: 'cls-tags' }, tagChips) : null,
      el('div', { class: 'cls-actions' }, cancel, save)
    );

    panel = openPanel(ui, { title, body, label: 'Clasificar movimiento' });

    function commit() {
      const categoryId = state.categoryId;
      if (!categoryId) return;
      try {
        store.updateTransaction(tx.id, { categoryId, tags: state.tags });
        if (key) store.setMerchantCategory(key, categoryId);
      } catch (error) {
        ui.toast(error?.message || 'No se pudo guardar.');
        return;
      }
      const sameKind = tx.kind;
      const others = key
        ? store.getPendingClassification().filter((o) => o.id !== tx.id && o.kind === sameKind && merchantKeyOf(merchantOf(o)) === key)
        : [];
      if (!others.length) { panel?.close(); return; }
      offerAll(others, categoryId, merchant);
    }

    function offerAll(others, categoryId, name) {
      const apply = el('button', {
        class: 'btn btn-stamp', type: 'button',
        onclick: () => {
          try {
            for (const o of others) store.updateTransaction(o.id, { categoryId });
          } catch (error) {
            ui.toast(error?.message || 'No se pudo aplicar.');
            return;
          }
          panel?.close();
        },
      }, `Aplicar a ${others.length} más de ${name}`);
      body.replaceChildren(
        el('p', null, 'Guardado. ', `Quedan ${others.length} ${others.length === 1 ? 'movimiento' : 'movimientos'} de ${name} por clasificar.`),
        el('div', { class: 'cls-actions' }, el('button', { class: 'btn', type: 'button', onclick: () => panel?.close() }, 'Ahora no'), apply)
      );
      apply.focus({ preventScroll: true });
    }
  }

  paint();
  /* app.js repinta al cambiar el store: la hoja abierta sobrevive a ese repintado
   * y solo se cierra si la ruta cambia de verdad. */
  return () => {
    unfit();
    if (location.hash.split('?')[0] !== '#/clasificar') { panel?.close(); panel = null; }
  };
}
