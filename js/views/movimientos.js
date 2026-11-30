/* Little Ledger — Movimientos (#/mov).
 *
 * Pantalla fija a la altura del teléfono: arriba el período (Día · Semana ·
 * Mes · Año · Rango) y la fila de búsqueda, filtros y exportar; debajo el
 * resumen del período y la lista agrupada por día, que es lo único que se
 * desplaza (dentro de su zona).
 *
 * Filtros (tipo, cuenta, categoría, etiqueta), orden y vista compacta van en
 * una hoja con pestañas «Filtros | Orden y vista». Exportar ofrece Excel
 * (.xlsx con js/xlsx-write.js) o PDF (impresión con css/print.css).
 *
 * El estado de la pantalla (período, búsqueda, filtros, orden y posición de
 * la lista) vive en el módulo: el repintado que hace app.js cuando cambia el
 * store lo conserva.
 *
 * Funciones puras exportadas (probadas en tests/xlsx-write.test.mjs):
 *   movementRows(txs, lookup) · groupByDay(txs) · sortMovements(txs, order)
 * Ayudas compartidas con views/mov.js: ensureStyle · fitScreen · openPanel · KIND_LABEL
 */

const STYLE_ID = 'll-mov-style';
const PRINT_ID = 'll-print-css';

export const KIND_LABEL = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  contribution: 'Aporte a meta',
  adjustment: 'Ajuste de saldo',
};

const KIND_FILTERS = [
  { value: 'expense', label: 'Gastos' },
  { value: 'income', label: 'Ingresos' },
  { value: 'transfer', label: 'Transferencias' },
  { value: 'contribution', label: 'Aportes' },
  { value: 'adjustment', label: 'Ajustes' },
];

const SORTS = [
  { value: 'date-desc', label: 'Más recientes' },
  { value: 'date-asc', label: 'Más antiguos' },
  { value: 'amount-desc', label: 'Mayor importe' },
  { value: 'amount-asc', label: 'Menor importe' },
];

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/* Estado de la pantalla: sobrevive a los repintados del router. */
const view = {
  ready: false,
  kind: 'month',
  anchor: null,
  custom: null,
  search: '',
  kinds: [],
  accountId: '',
  categoryId: '',
  tag: '',
  sort: 'date-desc',
  listTop: 0,
};

/* ------------------------------------------------------------------ *
 * Funciones puras
 * ------------------------------------------------------------------ */

/* Importe con signo según su efecto en el dinero: gasto −, ingreso +,
 * aporte − (retiro +), ajuste con su signo, transferencia en positivo. */
function signedCents(tx) {
  const amount = Math.round(Number(tx?.amount) || 0);
  switch (tx?.kind) {
    case 'expense': return -Math.abs(amount);
    case 'income': return Math.abs(amount);
    case 'contribution': return -amount;
    case 'adjustment': return amount;
    case 'transfer': return Math.abs(amount);
    default: return amount;
  }
}

/* Filas para el Excel: cabecera + un movimiento por fila. Importes en Bs. */
export function movementRows(txs, lookup = {}) {
  const name = (fn, id) => (id && typeof fn === 'function' ? fn(id)?.name || '' : '');
  const rows = [['Fecha', 'Hora', 'Tipo', 'Categoría o meta', 'Cuenta', 'Cuenta destino', 'Importe (Bs)', 'Nota', 'Etiquetas']];
  for (const tx of txs || []) {
    let detail = '';
    if (tx.kind === 'expense' || tx.kind === 'income') detail = name(lookup.category, tx.categoryId);
    else if (tx.kind === 'contribution') detail = name(lookup.goal, tx.goalId);
    rows.push([
      tx.date || '',
      tx.time || '',
      tx.kind === 'contribution' && Number(tx.amount) < 0 ? 'Retiro de meta' : KIND_LABEL[tx.kind] || 'Movimiento',
      detail,
      name(lookup.account, tx.accountId),
      tx.kind === 'transfer' ? name(lookup.account, tx.toAccountId) : '',
      signedCents(tx) / 100,
      tx.note || '',
      Array.isArray(tx.tags) ? tx.tags.join(', ') : '',
    ]);
  }
  return rows;
}

/* Agrupa por fecha (en el orden recibido). net = ingresos − gastos del día. */
export function groupByDay(txs) {
  const groups = [];
  const byDate = new Map();
  for (const tx of txs || []) {
    let group = byDate.get(tx.date);
    if (!group) {
      group = { date: tx.date, items: [], income: 0, expense: 0, net: 0 };
      byDate.set(tx.date, group);
      groups.push(group);
    }
    group.items.push(tx);
    const amount = Math.abs(Math.round(Number(tx.amount) || 0));
    if (tx.kind === 'income') group.income += amount;
    if (tx.kind === 'expense') group.expense += amount;
    group.net = group.income - group.expense;
  }
  return groups;
}

export function sortMovements(txs, order = 'date-desc') {
  const list = [...(txs || [])];
  const byDate = (a, b) =>
    String(a.date).localeCompare(String(b.date)) ||
    String(a.time || '').localeCompare(String(b.time || '')) ||
    String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
    String(a.id).localeCompare(String(b.id));
  const size = (tx) => Math.abs(Number(tx.amount) || 0);
  switch (order) {
    case 'date-asc': return list.sort(byDate);
    case 'amount-desc': return list.sort((a, b) => size(b) - size(a) || byDate(b, a));
    case 'amount-asc': return list.sort((a, b) => size(a) - size(b) || byDate(b, a));
    default: return list.sort((a, b) => byDate(b, a));
  }
}

export function dayLabel(ymd, todayYmd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
  if (!m) return String(ymd);
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const base = `${WEEKDAYS[date.getUTCDay()]} ${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
  const sameYear = todayYmd && todayYmd.slice(0, 4) === m[1];
  const text = sameYear || !todayYmd ? base : `${base} ${m[1]}`;
  if (todayYmd && ymd === todayYmd) return `Hoy · ${text}`;
  if (todayYmd) {
    const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayYmd);
    const yesterday = new Date(Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]) - 1)).toISOString().slice(0, 10);
    if (ymd === yesterday) return `Ayer · ${text}`;
  }
  return text;
}

/* ------------------------------------------------------------------ *
 * Ayudas de pantalla (compartidas con mov.js)
 * ------------------------------------------------------------------ */

export function ensureStyle() {
  if (!document.getElementById(PRINT_ID)) {
    const link = document.createElement('link');
    link.id = PRINT_ID;
    link.rel = 'stylesheet';
    link.href = new URL('../../css/print.css', import.meta.url).href;
    document.head.appendChild(link);
  }
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.mv-screen { display: flex; flex-direction: column; gap: 10px; min-height: 0; overflow: hidden; }
.mv-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.mv-fixed { flex: 0 0 auto; }
.mv-tools { display: flex; gap: 8px; align-items: center; }
.mv-tools .search { flex: 1 1 auto; min-width: 0; }
.mv-tool { position: relative; flex: 0 0 auto; display: inline-grid; place-items: center; width: 46px; height: 46px; padding: 0;
  border: 1px solid var(--rule); border-radius: 10px; background: var(--paper-2); color: var(--ink); cursor: pointer; }
.mv-tool:active { background: var(--paper-3); }
.mv-tool.is-on { border-color: var(--stamp); color: var(--stamp); }
.mv-badge { position: absolute; top: -6px; right: -6px; min-width: 19px; height: 19px; padding: 0 5px; border-radius: 10px;
  background: var(--stamp-fill); color: var(--on-stamp); font: 700 .7rem/19px var(--font-num); text-align: center; }
.mv-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 8px 0;
  border-top: 1px solid var(--rule); border-bottom: 2px solid var(--ink); }
.mv-sum { display: flex; flex-direction: column; min-width: 0; }
.mv-sum-k { color: var(--ink-soft); font: 700 .66rem var(--font-num); letter-spacing: .12em; text-transform: uppercase; }
.mv-sum-v { overflow: hidden; font-family: var(--font-num); font-size: .92rem; white-space: nowrap; text-overflow: ellipsis; }
.mv-sum-v.is-neg { color: var(--stamp); }
.mv-sum:last-child { text-align: right; }
.mv-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.mv-day { margin: 0; padding: 0; list-style: none; }
.mv-day-head { position: sticky; top: 0; z-index: 1; display: flex; justify-content: space-between; gap: 10px; padding: 10px 2px 5px;
  border-bottom: 1px solid var(--rule); background: var(--paper); color: var(--ink-soft);
  font: 700 .72rem var(--font-num); letter-spacing: .1em; text-transform: uppercase; }
.mv-day-net { white-space: nowrap; }
.mv-day-net.is-neg { color: var(--stamp); }
.mv-list .tx-row { width: 100%; }
.mv-count { padding: 14px 2px 6px; color: var(--ink-faint); font-size: .8rem; text-align: center; }
.mv-list .empty-state { margin-top: 18px; }
.mv-panel-body { display: grid; gap: 14px; }
.mv-panel-body .segmented { margin-bottom: 2px; }
.mv-field { display: grid; gap: 4px; }
.mv-field > span { color: var(--ink-soft); font: 700 .7rem var(--font-num); letter-spacing: .12em; text-transform: uppercase; }
.mv-field select { width: 100%; min-height: 46px; padding: 8px 10px; border: 1px solid var(--rule); border-radius: 10px;
  background: var(--paper-2); color: var(--ink); font: inherit; }
.mv-panel-actions { display: grid; grid-template-columns: 1fr 1.4fr; gap: 10px; margin-top: 16px; }
.mv-panel-actions.is-single { grid-template-columns: 1fr; }
.mv-export { display: grid; gap: 10px; }
.mv-export-btn { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 64px; padding: 10px 14px; text-align: left;
  border: 1px solid var(--rule); border-radius: 12px; background: var(--paper-2); color: var(--ink); font: inherit; cursor: pointer; }
.mv-export-btn:active { background: var(--paper-3); }
.mv-export-btn .icon { color: var(--stamp); }
.mv-export-text { display: flex; flex-direction: column; min-width: 0; }
.mv-export-hint { color: var(--ink-soft); font-size: .84rem; }
`;
  document.head.appendChild(style);
}

/* Ajusta el alto de la pantalla para que la página no se desplace:
 * desde su borde superior hasta el inicio del relleno inferior de <main>. */
export function fitScreen(screen) {
  const fit = () => {
    if (!screen.isConnected) return;
    const main = screen.closest('main') || document.body;
    const padBottom = parseFloat(getComputedStyle(main).paddingBottom) || 0;
    const top = screen.getBoundingClientRect().top + window.scrollY;
    const height = Math.max(260, Math.floor(window.innerHeight - top - padBottom));
    screen.style.height = `${height}px`;
  };
  fit();
  window.addEventListener('resize', fit);
  window.visualViewport?.addEventListener?.('resize', fit);
  return () => {
    window.removeEventListener('resize', fit);
    window.visualViewport?.removeEventListener?.('resize', fit);
  };
}

/* Hoja inferior con contenido libre (ui.openSheet solo admite formularios). */
export function openPanel(ui, { title, body, actions = null, label }) {
  const { el } = ui;
  const returnFocus = document.activeElement;
  let closed = false;
  const titleId = `mv-panel-${Math.random().toString(36).slice(2, 8)}`;

  const sheet = el(
    'section',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, 'aria-label': label || null },
    el('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 'sheet-head' },
      el('h2', { id: titleId }, title),
      el('button', { class: 'sheet-close', type: 'button', 'aria-label': 'Cerrar', onclick: () => close() }, '×')
    ),
    body,
    actions
  );
  const backdrop = el('div', { class: 'sheet-backdrop', onclick: (e) => { if (e.target === backdrop) close(); } }, sheet);
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };

  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(backdrop);
  requestAnimationFrame(() => {
    if (!closed) sheet.querySelector('button, select, input')?.focus({ preventScroll: true });
  });

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    backdrop.classList.add('is-closing');
    setTimeout(() => backdrop.remove(), 180);
    if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
  }
  return { close, sheet };
}

/* ------------------------------------------------------------------ *
 * Vista
 * ------------------------------------------------------------------ */

export function render(root, ctx) {
  ensureStyle();
  const { store, format, periods, ui } = ctx;
  const { el } = ui;
  const settings = store.getSettings();
  const today = format.today();

  if (!view.ready) {
    view.ready = true;
    view.kind = ['day', 'week', 'month', 'year'].includes(settings.defaultPeriod) ? settings.defaultPeriod : 'month';
    view.anchor = today;
  }
  // Atajos por la ruta: #/mov?cuenta=<id>, ?categoria=<id>, ?etiqueta=<t>
  if (ctx.query?.cuenta) view.accountId = ctx.query.cuenta;
  if (ctx.query?.categoria) view.categoryId = ctx.query.categoria;
  if (ctx.query?.etiqueta) view.tag = ctx.query.etiqueta;

  const accounts = store.getAccounts({ includeArchived: true });
  const categories = store.getCategories({ includeArchived: true });
  const goals = store.getGoals();
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const lookup = {
    account: (id) => accountById.get(id) || null,
    category: (id) => categoryById.get(id) || null,
    goal: (id) => goalById.get(id) || null,
  };
  const periodOpts = { monthStartDay: settings.monthStartDay || 1, weekStart: settings.weekStart ?? 1 };

  const currentRange = () => {
    if (view.kind === 'custom' && view.custom) return periods.range('custom', view.custom);
    const kind = view.kind === 'custom' ? 'month' : view.kind;
    return periods.range(kind, view.anchor || today, periodOpts);
  };

  const activeFilters = () =>
    (view.kinds.length ? 1 : 0) + (view.accountId ? 1 : 0) + (view.categoryId ? 1 : 0) + (view.tag ? 1 : 0);

  const query = () => {
    const range = currentRange();
    let kinds = view.kinds.length ? [...view.kinds] : KIND_FILTERS.map((k) => k.value);
    if (!view.kinds.length && settings.showAdjustments === false) kinds = kinds.filter((k) => k !== 'adjustment');
    const list = store.getTransactions({
      from: range.start,
      to: range.end,
      kinds,
      accountId: view.accountId || undefined,
      categoryId: view.categoryId || undefined,
      tag: view.tag || undefined,
      search: view.search || undefined,
    });
    return { range, list: sortMovements(list, view.sort) };
  };

  /* ---------- Cabecera fija ---------- */

  const picker = ui.periodPicker({
    kind: view.kind,
    label: '',
    from: view.custom?.start || '',
    to: view.custom?.end || '',
    onKind: (kind) => {
      if (kind === 'custom' && !view.custom) {
        const r = currentRange();
        view.custom = { start: r.start, end: r.end };
      }
      view.kind = kind;
      resetScroll();
      draw();
    },
    onShift: (step) => {
      const next = periods.shift(currentRange(), step);
      if (view.kind === 'custom') view.custom = { start: next.start, end: next.end };
      else view.anchor = next.start;
      resetScroll();
      draw();
    },
    onToday: () => {
      if (view.kind === 'custom') view.kind = 'month';
      view.anchor = today;
      resetScroll();
      draw();
    },
    onRange: (start, end) => {
      view.custom = { start, end };
      view.kind = 'custom';
      resetScroll();
      draw();
    },
  });

  const searchBox = ui.search({
    placeholder: 'Buscar nota, etiqueta o categoría',
    label: 'Buscar movimientos',
    value: view.search,
    onInput: (text) => {
      view.search = text;
      resetScroll();
      draw();
    },
  });

  const filterBadge = el('span', { class: 'mv-badge', 'aria-hidden': 'true' });
  const filterBtn = el(
    'button',
    { type: 'button', class: 'mv-tool', 'aria-label': 'Filtros, orden y vista', onclick: () => openFilters() },
    ui.icon('filtro', { size: 22 }),
    filterBadge
  );
  const exportBtn = el(
    'button',
    { type: 'button', class: 'mv-tool', 'aria-label': 'Exportar', onclick: () => openExport() },
    ui.icon('descarga', { size: 22 })
  );

  const sumIncome = el('span', { class: 'mv-sum-v' });
  const sumExpense = el('span', { class: 'mv-sum-v' });
  const sumNet = el('span', { class: 'mv-sum-v' });
  const summary = el(
    'div',
    { class: 'mv-summary mv-fixed', 'aria-live': 'polite' },
    el('span', { class: 'mv-sum' }, el('span', { class: 'mv-sum-k' }, 'Ingresos'), sumIncome),
    el('span', { class: 'mv-sum' }, el('span', { class: 'mv-sum-k' }, 'Gastos'), sumExpense),
    el('span', { class: 'mv-sum' }, el('span', { class: 'mv-sum-k' }, 'Resultado'), sumNet)
  );

  const list = el('div', { class: 'mv-list', tabindex: '-1', 'aria-label': 'Lista de movimientos' });
  list.addEventListener('scroll', () => { view.listTop = list.scrollTop; }, { passive: true });

  const screen = el(
    'div',
    { class: 'page mv-screen' },
    el('h1', { class: 'mv-sr' }, 'Movimientos'),
    el('div', { class: 'mv-fixed' }, picker),
    el('div', { class: 'mv-tools mv-fixed' }, searchBox, filterBtn, exportBtn),
    summary,
    list
  );

  function resetScroll() {
    view.listTop = 0;
  }

  /* ---------- Lista ---------- */

  function draw() {
    const { range, list: txs } = query();
    picker.update({ kind: view.kind, label: periods.label(range), from: range.start, to: range.end });

    const count = activeFilters();
    filterBadge.textContent = count ? String(count) : '';
    filterBadge.hidden = !count;
    filterBtn.classList.toggle('is-on', count > 0 || view.sort !== 'date-desc');

    let income = 0;
    let expense = 0;
    for (const tx of txs) {
      if (tx.kind === 'income') income += Math.abs(tx.amount);
      if (tx.kind === 'expense') expense += Math.abs(tx.amount);
    }
    sumIncome.textContent = format.money(income);
    sumExpense.textContent = format.money(expense);
    sumNet.textContent = `${income - expense > 0 ? '+' : ''}${format.money(income - expense)}`;
    sumNet.classList.toggle('is-neg', income - expense < 0);

    const compact = Boolean(store.getSettings().compactList);
    const row = (tx, showDate) =>
      ui.txRow(tx, {
        category: lookup.category(tx.categoryId),
        account: lookup.account(tx.accountId),
        toAccount: lookup.account(tx.toAccountId),
        goal: lookup.goal(tx.goalId),
        href: `#/mov/${encodeURIComponent(tx.id)}`,
        compact,
        showDate,
      });

    if (!txs.length) {
      const filtered = count > 0 || view.search;
      list.replaceChildren(
        ui.emptyState({
          icon: filtered ? 'buscar' : 'hoja',
          title: filtered ? 'Nada coincide' : 'Sin movimientos en este período',
          text: filtered
            ? 'Prueba con otra búsqueda o quita los filtros.'
            : 'Anota un gasto o un ingreso, o cambia de período.',
          action: filtered
            ? el('button', { type: 'button', class: 'btn', onclick: () => clearAll() }, 'Quitar filtros')
            : el('a', { class: 'btn btn-stamp', href: '#/nuevo/gasto' }, 'Anotar gasto'),
        })
      );
      return;
    }

    const byDate = view.sort === 'date-desc' || view.sort === 'date-asc';
    const content = [];
    if (byDate) {
      for (const group of groupByDay(txs)) {
        const net = group.net;
        content.push(
          el(
            'section',
            { class: 'mv-day', 'aria-label': dayLabel(group.date, today) },
            el(
              'div',
              { class: 'mv-day-head' },
              el('span', null, dayLabel(group.date, today)),
              group.income || group.expense
                ? el('span', { class: `mv-day-net num${net < 0 ? ' is-neg' : ''}` }, `${net > 0 ? '+' : ''}${format.money(net)}`)
                : null
            ),
            group.items.map((tx) => row(tx, false))
          )
        );
      }
    } else {
      content.push(txs.map((tx) => row(tx, true)));
    }
    content.push(el('p', { class: 'mv-count' }, txs.length === 1 ? '1 movimiento' : `${txs.length} movimientos`));
    list.replaceChildren(...content.flat());
  }

  function clearAll() {
    view.kinds = [];
    view.accountId = '';
    view.categoryId = '';
    view.tag = '';
    view.search = '';
    searchBox.setValue('');
    resetScroll();
    draw();
  }

  /* ---------- Filtros, orden y vista ---------- */

  function selectField(labelText, value, options) {
    const select = el(
      'select',
      { 'aria-label': labelText },
      options.map((opt) =>
        opt.group
          ? el('optgroup', { label: opt.group }, opt.items.map((o) => el('option', { value: o.value }, o.label)))
          : el('option', { value: opt.value }, opt.label)
      )
    );
    select.value = value || '';
    if (select.value !== (value || '')) select.value = '';
    return { node: el('label', { class: 'mv-field' }, el('span', null, labelText), select), select };
  }

  function openFilters() {
    const showAdj = settings.showAdjustments !== false || view.kinds.includes('adjustment');
    const kindChips = ui.chips({
      options: KIND_FILTERS.filter((k) => showAdj || k.value !== 'adjustment'),
      value: view.kinds,
      multiple: true,
      label: 'Tipo de movimiento',
    });
    const accountSel = selectField('Cuenta', view.accountId, [
      { value: '', label: 'Todas las cuentas' },
      ...accounts.map((a) => ({ value: a.id, label: a.archived ? `${a.name} (archivada)` : a.name })),
    ]);
    const catOptions = (type) =>
      categories.filter((c) => c.type === type).map((c) => ({ value: c.id, label: c.archived ? `${c.name} (archivada)` : c.name }));
    const categorySel = selectField('Categoría', view.categoryId, [
      { value: '', label: 'Todas las categorías' },
      { group: 'Gastos', items: catOptions('expense') },
      { group: 'Ingresos', items: catOptions('income') },
    ]);
    const tags = [...new Set([...(store.getTags() || []), ...(view.tag ? [view.tag] : [])])].sort((a, b) => a.localeCompare(b, 'es'));
    const tagSel = selectField('Etiqueta', view.tag, [
      { value: '', label: tags.length ? 'Todas las etiquetas' : 'Aún no hay etiquetas' },
      ...tags.map((t) => ({ value: t, label: `#${t}` })),
    ]);

    const sortChips = ui.chips({ options: SORTS, value: view.sort, label: 'Orden' });
    const compactToggle = ui.toggle({
      checked: Boolean(store.getSettings().compactList),
      label: 'Vista compacta',
      hint: 'Filas más bajas, sin hora ni etiquetas',
    });

    const filtersPane = el(
      'div',
      { class: 'mv-panel-body' },
      el('div', { class: 'mv-field' }, el('span', null, 'Tipo'), kindChips),
      accountSel.node,
      categorySel.node,
      tagSel.node
    );
    const orderPane = el(
      'div',
      { class: 'mv-panel-body' },
      el('div', { class: 'mv-field' }, el('span', null, 'Ordenar por'), sortChips),
      compactToggle
    );
    orderPane.hidden = true;

    const tabs = ui.segmented({
      options: [{ value: 'filtros', label: 'Filtros' }, { value: 'orden', label: 'Orden y vista' }],
      value: 'filtros',
      label: 'Secciones',
      onChange: (tab) => {
        filtersPane.hidden = tab !== 'filtros';
        orderPane.hidden = tab !== 'orden';
      },
    });

    const clearBtn = el('button', { type: 'button', class: 'btn' }, 'Limpiar');
    const applyBtn = el('button', { type: 'button', class: 'btn btn-stamp' }, 'Aplicar');
    const panel = openPanel(ui, {
      title: 'Filtros y orden',
      body: el('div', { class: 'mv-panel-body' }, tabs, filtersPane, orderPane),
      actions: el('div', { class: 'mv-panel-actions' }, clearBtn, applyBtn),
    });

    clearBtn.addEventListener('click', () => {
      kindChips.setValue([]);
      accountSel.select.value = '';
      categorySel.select.value = '';
      tagSel.select.value = '';
      sortChips.setValue('date-desc');
    });
    applyBtn.addEventListener('click', () => {
      view.kinds = kindChips.getValue();
      view.accountId = accountSel.select.value;
      view.categoryId = categorySel.select.value;
      view.tag = tagSel.select.value;
      view.sort = sortChips.getValue() || 'date-desc';
      resetScroll();
      panel.close();
      const compact = compactToggle.getValue();
      if (compact !== Boolean(store.getSettings().compactList)) {
        store.saveSettings({ compactList: compact }); // el router repinta con el estado del módulo
      } else {
        draw();
      }
    });
  }

  /* ---------- Exportar ---------- */

  function exportName(range, ext) {
    return `little-ledger-movimientos_${range.start}_a_${range.end}.${ext}`;
  }

  function filterSummary() {
    const parts = [];
    if (view.kinds.length) parts.push(view.kinds.map((k) => KIND_FILTERS.find((f) => f.value === k)?.label).join(', '));
    if (view.accountId) parts.push(`Cuenta: ${lookup.account(view.accountId)?.name || '—'}`);
    if (view.categoryId) parts.push(`Categoría: ${lookup.category(view.categoryId)?.name || '—'}`);
    if (view.tag) parts.push(`Etiqueta: #${view.tag}`);
    if (view.search) parts.push(`Búsqueda: «${view.search}»`);
    return parts.join(' · ');
  }

  async function exportExcel() {
    const { range, list: txs } = query();
    try {
      const { writeWorkbook, XLSX_MIME } = await import('../xlsx-write.js');
      const rows = movementRows(txs, lookup);
      const bytes = writeWorkbook({
        sheets: [{ name: 'Movimientos', rows, header: true, money: [6], widths: [11, 7, 15, 18, 14, 14, 13, 30, 18] }],
      });
      const name = exportName(range, 'xlsx');
      const blob = new Blob([bytes], { type: XLSX_MIME });
      const url = URL.createObjectURL(blob);
      const link = el('a', { href: url, download: name, hidden: true });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      ui.toast(`Excel listo: ${txs.length} movimientos`);
    } catch (error) {
      console.error('[ledger] No se pudo exportar a Excel.', error);
      ui.toast('No se pudo crear el Excel.');
    }
  }

  function exportPdf() {
    const { range, list: txs } = query();
    document.querySelectorAll('.print-sheet').forEach((n) => n.remove());

    let income = 0;
    let expense = 0;
    const body = txs.map((tx) => {
      if (tx.kind === 'income') income += Math.abs(tx.amount);
      if (tx.kind === 'expense') expense += Math.abs(tx.amount);
      const [, , kind, detail, account, toAccount, , note, tags] = movementRows([tx], lookup)[1];
      const signed = signedCents(tx);
      return el(
        'tr',
        null,
        el('td', { class: 'pr-date' }, tx.date, tx.time ? el('span', { class: 'pr-time' }, ` ${tx.time}`) : null),
        el('td', null, kind),
        el('td', null, detail || '—'),
        el('td', null, toAccount ? `${account} → ${toAccount}` : account),
        el('td', null, [note, tags ? `#${tags.split(', ').join(' #')}` : ''].filter(Boolean).join(' · ')),
        el('td', { class: `pr-num${signed < 0 ? ' is-neg' : ''}` }, tx.kind === 'transfer' ? format.money(signed) : `${signed > 0 ? '+' : ''}${format.money(signed)}`)
      );
    });

    const extra = filterSummary();
    const sheet = el(
      'section',
      { class: 'print-sheet', 'aria-hidden': 'true' },
      el(
        'header',
        { class: 'pr-head' },
        el('p', { class: 'pr-brand' }, 'Little Ledger'),
        el('h1', null, 'Movimientos'),
        el('p', { class: 'pr-meta' }, `${periods.label(range)} · ${txs.length} movimientos`),
        extra ? el('p', { class: 'pr-meta' }, extra) : null
      ),
      el(
        'table',
        { class: 'pr-table' },
        el(
          'thead',
          null,
          el('tr', null, ['Fecha', 'Tipo', 'Categoría o meta', 'Cuenta', 'Nota', 'Importe'].map((h, i) => el('th', { class: i === 5 ? 'pr-num' : null }, h)))
        ),
        el('tbody', null, body.length ? body : el('tr', null, el('td', { colspan: '6' }, 'Sin movimientos.'))),
        el(
          'tfoot',
          null,
          el('tr', null, el('td', { colspan: '5' }, 'Ingresos'), el('td', { class: 'pr-num' }, format.money(income))),
          el('tr', null, el('td', { colspan: '5' }, 'Gastos'), el('td', { class: 'pr-num' }, format.money(-expense))),
          el('tr', { class: 'pr-total' }, el('td', { colspan: '5' }, 'Resultado'), el('td', { class: 'pr-num' }, format.money(income - expense)))
        )
      ),
      el('p', { class: 'pr-foot' }, `Generado el ${format.dateLabel(today)}. Importes en Bs.`)
    );
    document.body.appendChild(sheet);
    document.body.classList.add('is-printing');

    const done = () => {
      window.removeEventListener('afterprint', done);
      document.body.classList.remove('is-printing');
      sheet.remove();
    };
    window.addEventListener('afterprint', done);
    setTimeout(() => {
      try {
        window.print();
      } catch {
        ui.toast('Este navegador no permite imprimir.');
      }
      // Si el navegador no dispara afterprint, se limpia igual al volver.
      setTimeout(() => { if (!document.hidden) done(); }, 1500);
    }, 50);
  }

  function openExport() {
    const { range, list: txs } = query();
    const button = (iconName, title, hint, action) =>
      el(
        'button',
        { type: 'button', class: 'mv-export-btn', onclick: () => { panel.close(); action(); } },
        ui.icon(iconName, { size: 26 }),
        el('span', { class: 'mv-export-text' }, el('span', null, title), el('span', { class: 'mv-export-hint' }, hint))
      );
    const panel = openPanel(ui, {
      title: 'Exportar',
      body: el(
        'div',
        { class: 'mv-panel-body' },
        el('p', { class: 'small' }, `${periods.label(range)} · ${txs.length === 1 ? '1 movimiento' : `${txs.length} movimientos`}${activeFilters() || view.search ? ' (con los filtros actuales)' : ''}`),
        el(
          'div',
          { class: 'mv-export' },
          button('hoja', 'Excel (.xlsx)', 'Una fila por movimiento, para abrir en Excel o Numbers', exportExcel),
          button('lista', 'PDF', 'Abre la impresión; en el iPhone elige «Guardar en Archivos»', exportPdf)
        )
      ),
    });
  }

  /* ---------- Montaje ---------- */

  root.replaceChildren(screen);
  const unfit = fitScreen(screen);
  draw();
  list.scrollTop = view.listTop;

  return () => {
    unfit();
  };
}
