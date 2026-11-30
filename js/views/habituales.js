export function render(root, { store, ui, format }) {
  const { el } = ui;
  let tab = 'activos';
  root.style.cssText = 'height:calc(100dvh - 55px);padding-bottom:calc(var(--nav-height) + var(--safe-bottom) + 12px);display:flex;flex-direction:column;min-height:0';
  const page = el('div', { class: 'page', style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0', gap: '10px' } });
  root.replaceChildren(page);
  const button = (label, fn, extra = '') => el('button', { type: 'button', class: `btn ${extra}`, onclick: fn }, label);
  const scroll = () => el('div', { style: { overflowY: 'auto', minHeight: '0', flex: '1' } });
  const categoryName = (id) => store.getCategory(id)?.name || 'Categoría';
  function list() {
    const area = scroll();
    const entries = tab === 'activos' ? store.getRecurring() : store.upcomingRecurring();
    if (!entries.length) area.append(el('p', { class: 'muted' }, tab === 'activos' ? 'Aún no hay pagos habituales.' : 'No hay próximos vencimientos.'));
    entries.forEach((r) => {
      const item = tab === 'activos' ? r : store.getRecurringItem(r.recurringId);
      area.append(el('div', { class: 'row', style: { alignItems: 'center' } },
        el('span', null, el('strong', null, r.template.note || categoryName(r.template.categoryId)), el('br'), el('small', null, `${tab === 'activos' ? r.nextDate : r.date} · ${format.money(r.template.amount)}${r.auto ? '' : ' · Manual'}`)),
        button('Editar', () => edit(item), 'btn-small')));
    });
    page.replaceChildren(el('h1', null, 'Pagos habituales'), ui.segmented({ label: 'Pagos', value: tab, options: [{ value: 'activos', label: 'Activos' }, { value: 'proximos', label: 'Próximos' }], onChange: (v) => { tab = v; list(); } }), button('+ Nuevo pago', () => edit(null), 'btn-stamp'), area);
  }
  function edit(item) {
    const t = item?.template || {};
    const select = (values, value) => el('select', null, values.map(([v, label]) => el('option', { value: v, selected: v === value }, label)));
    const field = (label, input) => el('div', { class: 'field' }, el('label', null, label, input));
    const kind = select([['expense', 'Gasto'], ['income', 'Ingreso']], t.kind || 'expense');
    const amount = el('input', { type: 'text', inputmode: 'decimal', value: t.amount ? (t.amount / 100).toFixed(2) : '', placeholder: '0,00' });
    const accounts = store.getAccounts({ includeArchived: true });
    const account = select(accounts.map((a) => [a.id, a.name]), t.accountId || store.load().settings.defaultAccountId || accounts[0]?.id);
    const category = el('select');
    function categories() {
      const cats = store.getCategories({ type: kind.value, includeArchived: true }).filter((c) => !c.archived || c.id === t.categoryId);
      category.replaceChildren(...cats.map((c) => el('option', { value: c.id, selected: c.id === t.categoryId }, c.name)));
    }
    kind.addEventListener('change', categories); categories();
    const note = el('input', { value: t.note || '', maxlength: 200 });
    const freq = select([['daily', 'Días'], ['weekly', 'Semanas'], ['monthly', 'Meses'], ['yearly', 'Años']], item?.freq || 'monthly');
    const interval = el('input', { type: 'number', min: 1, max: 365, value: item?.interval || 1 });
    const today = new Date(); const localDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const next = el('input', { type: 'date', value: item?.nextDate || localDate });
    const end = el('input', { type: 'date', value: item?.endDate || '' });
    let auto = item?.auto ?? true;
    const automatic = ui.toggle({ label: 'Generar automáticamente', checked: auto, onChange: (v) => { auto = v; } });
    const area = scroll(); let section = 'pago';
    function draw() { area.replaceChildren(...(section === 'pago' ? [field('Tipo', kind), field('Importe en Bs', amount), field('Cuenta', account), field('Categoría', category), field('Nota', note)] : [field('Cada', interval), field('Frecuencia', freq), field('Próximo vencimiento', next), field('Fecha final opcional', end), automatic])); }
    const save = () => {
      try {
        const data = { template: { kind: kind.value, amount: format.parseAmount(amount.value), accountId: account.value, categoryId: category.value, note: note.value, tags: t.tags || [] }, freq: freq.value, interval: Number(interval.value), nextDate: next.value, endDate: end.value || null, auto };
        item ? store.updateRecurring(item.id, data) : store.addRecurring(data); list();
      } catch (error) { ui.toast(error.message); }
    };
    const remove = async () => { if (await ui.confirmDialog('¿Eliminar este pago habitual? Los movimientos generados se conservan.')) { store.removeRecurring(item.id); list(); } };
    page.replaceChildren(button('‹ Pagos habituales', list, 'btn-small'), el('h1', null, item ? 'Editar pago' : 'Nuevo pago'), ui.segmented({ label: 'Edición', value: section, options: [{ value: 'pago', label: 'Pago' }, { value: 'fecha', label: 'Frecuencia' }], onChange: (v) => { section = v; draw(); } }), area, el('div', { style: { display: 'flex', gap: '8px' } }, button('Guardar', save, 'btn-stamp'), item && button('Eliminar', remove)));
    draw();
  }
  list();
  return () => { root.style.cssText = ''; };
}
