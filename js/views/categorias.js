export function render(root, { store, ui }) {
  const { el } = ui;
  let type = 'expense';
  root.style.cssText = 'height:calc(100dvh - 55px);padding-bottom:calc(var(--nav-height) + var(--safe-bottom) + 12px);display:flex;flex-direction:column;min-height:0';
  const page = el('div', { class: 'page', style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0', gap: '10px' } });
  root.replaceChildren(page);
  const button = (label, fn, extra = '') => el('button', { type: 'button', class: `btn ${extra}`, onclick: fn }, label);
  const scroll = () => el('div', { style: { overflowY: 'auto', minHeight: '0', flex: '1' } });
  function list() {
    const items = store.getCategories({ type, includeArchived: true });
    const area = scroll();
    items.forEach((item, index) => {
      const move = (step) => {
        const ids = items.map((c) => c.id); const other = index + step;
        if (other < 0 || other >= ids.length) return;
        [ids[index], ids[other]] = [ids[other], ids[index]];
        store.reorderCategories(ids); list();
      };
      area.append(el('div', { class: 'row', style: { alignItems: 'center', flexWrap: 'nowrap' } },
        el('span', { style: { color: item.color } }, ui.icon(item.icon, { size: 24 })),
        el('span', { style: { flex: '1', minWidth: '0' } }, item.name, item.archived ? ' · Archivada' : ''),
        button('↑', () => move(-1), 'btn-small'), button('↓', () => move(1), 'btn-small'),
        button('Editar', () => edit(item), 'btn-small')));
    });
    page.replaceChildren(el('h1', null, 'Categorías'), ui.segmented({ label: 'Tipo', value: type, options: [{ value: 'expense', label: 'Gasto' }, { value: 'income', label: 'Ingreso' }], onChange: (v) => { type = v; list(); } }),
      button('+ Nueva categoría', () => edit(null), 'btn-stamp'), area);
  }
  function edit(item) {
    const name = el('input', { value: item?.name || '', maxlength: 80, required: true });
    const group = el('select', null, [['needs', 'Necesidad'], ['wants', 'Gusto'], ['other', 'Otro']].map(([v, label]) => el('option', { value: v, selected: (item?.group || (type === 'income' ? 'other' : 'wants')) === v }, label)));
    const icons = ui.iconPicker({ value: item?.icon || 'tag', color: item?.color });
    const colors = ui.colorPicker({ value: item?.color, onChange: (v) => icons.setColor(v) });
    const area = scroll(); let tab = 'datos';
    const draw = () => {
      area.replaceChildren(...(tab === 'datos' ? [el('div', { class: 'field' }, el('label', null, 'Nombre', name)), el('div', { class: 'field' }, el('label', null, 'Grupo', group)), el('p', { class: 'muted' }, 'Color'), colors] : [icons]));
    };
    const save = () => { try { const data = { name: name.value, type, group: group.value, icon: icons.getValue(), color: colors.getValue() }; item ? store.updateCategory(item.id, data) : store.addCategory(data); list(); } catch (error) { ui.toast(error.message); } };
    const archive = () => { store.updateCategory(item.id, { archived: !item.archived }); list(); };
    const remove = async () => { if (!await ui.confirmDialog('¿Eliminar esta categoría?')) return; try { store.removeCategory(item.id); list(); } catch (error) { ui.toast(error.message); } };
    page.replaceChildren(button('‹ Categorías', list, 'btn-small'), el('h1', null, item ? 'Editar categoría' : 'Nueva categoría'), ui.segmented({ label: 'Edición', value: tab, options: [{ value: 'datos', label: 'Datos' }, { value: 'icono', label: 'Ícono' }], onChange: (v) => { tab = v; draw(); } }), area,
      el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, button('Guardar', save, 'btn-stamp'), item && button(item.archived ? 'Restaurar' : 'Archivar', archive), item && button('Eliminar', remove)));
    draw();
  }
  list();
  return () => { root.style.cssText = ''; };
}
