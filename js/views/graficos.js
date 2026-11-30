/* Gráficos: resumen por período y distribución por categoría. */
export function render(root, { store, periods, stats, ui }) {
  const { el } = ui;
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const settings = store.load().settings;
  let tab = 'general', granularity = 'month', account = '', anchor = today();
  const previousStyle = root.getAttribute('style');
  Object.assign(root.style, { height: 'calc(100dvh - 52px - var(--safe-top))', paddingBottom: 'calc(var(--nav-height) + var(--safe-bottom))', display: 'flex', flexDirection: 'column' });
  const page = el('div', { class: 'page', style: { display: 'flex', flexDirection: 'column', gap: '10px', flex: '1', minHeight: '0' } });
  root.replaceChildren(page);

  function draw() {
    const periodKind = granularity === 'day' ? 'month' : 'year';
    const range = granularity === 'year'
      ? { kind: 'custom', start: (Number(anchor.slice(0, 4)) - 4) + '-01-01', end: anchor.slice(0, 4) + '-12-31', ...settings }
      : periods.range(periodKind, anchor, settings);
    const accounts = store.getAccounts({ includeArchived: true });
    const included = new Set(accounts.filter(a => !a.excluded).map(a => a.id));
    const txs = store.getTransactions().filter(tx => account ? tx.accountId === account : included.has(tx.accountId));
    const total = stats.totals(txs, range);
    const select = el('select', { 'aria-label': 'Filtrar por cuenta', onchange: e => { account = e.target.value; draw(); }, style: { width: '100%', minHeight: '40px', background: 'var(--paper-2)', color: 'var(--ink)', border: '1px solid var(--rule)', padding: '6px 10px', font: 'inherit' } },
      el('option', { value: '' }, 'Todas las cuentas incluidas'),
      accounts.map(a => el('option', { value: a.id, selected: a.id === account }, `${a.name}${a.archived ? ' (archivada)' : ''}`)));
    const move = direction => { anchor = granularity === 'year' ? (Number(anchor.slice(0, 4)) + direction * 5) + '-01-01' : periods.shift(range, direction).start; draw(); };
    const controls = el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
      el('button', { class: 'btn btn-small', type: 'button', 'aria-label': 'Período anterior', onclick: () => move(-1) }, '‹'),
      el('span', { class: 'small', style: { textAlign: 'center' } }, periods.label(range)),
      el('button', { class: 'btn btn-small', type: 'button', onclick: () => { anchor = today(); draw(); } }, 'Hoy'),
      el('button', { class: 'btn btn-small', type: 'button', 'aria-label': 'Período siguiente', onclick: () => move(1) }, '›'));
    const panel = el('div', { style: { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column', gap: '8px' } });
    if (tab === 'general') {
      const points = stats.series(txs, granularity, range).map(p => ({ ...p, label: granularity === 'year' ? p.start.slice(0, 4) : granularity === 'month' ? p.start.slice(5, 7) : p.start.slice(5).split('-').reverse().join('/') }));
      panel.append(el('div', { style: { textAlign: 'center', padding: '6px 0' } }, el('div', { class: 'label' }, total.net < 0 ? 'Pérdida del período' : 'Resultado del período'), el('strong', { class: 'num', style: { fontSize: '1.45rem' } }, ui.formatCents(total.net))),
        ui.bars(points, { height: 180 }),
        el('div', { class: 'row' }, el('span', null, 'Ingresos'), el('span', { class: 'num' }, ui.formatCents(total.income))),
        el('div', { class: 'row' }, el('span', null, 'Gastos'), el('span', { class: 'num' }, ui.formatCents(total.expense))));
    } else {
      const kind = tab === 'expense' ? 'expense' : 'income';
      const categories = new Map(store.getCategories({ includeArchived: true }).map(c => [c.id, c]));
      const rows = stats.byCategory(txs, range, kind).map(row => ({ ...row, category: categories.get(row.categoryId) }));
      panel.append(el('div', { style: { display: 'flex', justifyContent: 'center' } }, ui.donut(rows.map(row => ({ label: row.category?.name || 'Sin categoría', value: row.amount, color: row.category?.color })), { size: 160, centerLabel: kind === 'expense' ? 'Gastos' : 'Ingresos', centerValue: ui.formatCents(total[kind]) })),
        el('div', { 'aria-label': 'Categorías', style: { overflowY: 'auto', minHeight: '0', flex: '1' } }, rows.length ? rows.map(row => el('div', { class: 'row' }, el('span', null, row.category?.name || 'Sin categoría', el('small', null, ` · ${row.percent.toFixed(1).replace('.', ',')} %`)), el('span', { class: 'num' }, ui.formatCents(row.amount)))) : el('p', { class: 'muted', style: { textAlign: 'center', padding: '18px' } }, 'No hay movimientos en este período.')));
    }
    page.replaceChildren(el('h1', null, 'Gráficos'),
      ui.segmented({ label: 'Vista de gráficos', value: tab, options: [{ value: 'general', label: 'General' }, { value: 'expense', label: 'Gastos' }, { value: 'income', label: 'Ingresos' }], onChange: value => { tab = value; draw(); } }),
      select,
      ui.segmented({ label: 'Granularidad', value: granularity, options: [{ value: 'day', label: 'Día' }, { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }, { value: 'year', label: 'Año' }], onChange: value => { granularity = value; draw(); } }), controls, panel);
  }
  draw();
  const unsubscribe = store.onChange(draw);
  return () => { unsubscribe(); if (previousStyle === null) root.removeAttribute('style'); else root.setAttribute('style', previousStyle); };
}


