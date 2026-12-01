/* Little Ledger — Anotar (#/nuevo/<tipo>[?id=<txId>][&volver=<hash>][&meta=<goalId>]).
 *
 * Pantalla completa que cabe en el alto del teléfono, sin desplazamiento de página:
 *   fijos arriba   ‹ Volver · título, tipo (Gasto · Ingreso · Transferencia · Aporte) e importe;
 *   centro         pestañas «Categoría|Cuentas|Meta» y «Detalles». Solo la zona central se
 *                  desplaza (cuadrícula de categorías, cuentas o metas; nota, hora, etiquetas y fotos);
 *   fijos abajo    cuenta y fecha (Hoy · Ayer · Anteayer · calendario), teclado con calculadora
 *                  y los botones «Guardar y otro» / «Guardar».
 *
 * Los enlaces #/nuevo/gasto, /ingreso, /transferencia y /aporte
 * abren el tipo directamente. Con ?id= edita ese movimiento. Las fotos van a IndexedDB (photos.js).
 */

import * as photos from '../photos.js';

const STYLE_ID = 'll-nuevo-style';
const MAX_PHOTOS = 3;
const TOP_CATEGORIES = 7;

const TYPES = [
  { value: 'gasto', kind: 'expense', label: 'Gasto', title: 'Anotar gasto', saved: 'Gasto guardado', main: 'Categoría' },
  { value: 'ingreso', kind: 'income', label: 'Ingreso', title: 'Anotar ingreso', saved: 'Ingreso guardado', main: 'Categoría' },
  { value: 'transferencia', kind: 'transfer', label: 'Transferencia', title: 'Nueva transferencia', saved: 'Transferencia guardada', main: 'Cuentas' },
  { value: 'aporte', kind: 'contribution', label: 'Aporte', title: 'Aporte a una meta', saved: 'Aporte guardado', main: 'Meta' },
];
const TYPE_BY_VALUE = Object.fromEntries(TYPES.map((t) => [t.value, t]));
const TYPE_BY_KIND = Object.fromEntries(TYPES.map((t) => [t.kind, t]));

/* Tras «Guardar y otro» se conservan tipo, cuenta y fecha para la siguiente anotación.
 * Vale unos segundos: el store vuelve a dibujar la vista al guardar (onChange). */
let sticky = null;
const STICKY_MS = 4000;

export function render(root, ctx) {
  ensureStyles();
  const { store, ui, format, navigate, params = {}, query = {} } = ctx;

  const editId = query.id ? String(query.id) : null;
  const editing = editId ? store.getTransaction(editId) : null;
  const back = backTarget(query.volver, editId && editing ? `#/mov/${encodeURIComponent(editId)}` : '#/inicio');

  if (editId && !editing) {
    root.replaceChildren(notice(ui, 'No se encontró el movimiento', 'Puede que se haya eliminado.', back));
    return undefined;
  }
  if (editing && !TYPE_BY_KIND[editing.kind]) {
    root.replaceChildren(notice(ui, 'Este movimiento es un ajuste de saldo', 'Los ajustes se corrigen desde Cuentas con «Ajustar saldo».', '#/cuentas'));
    return undefined;
  }

  /* ---------------- Estado ---------------- */

  const today = format.today();
  const accounts = store.getAccounts({ includeArchived: Boolean(editing) })
    .filter((a) => !a.archived || (editing && (a.id === editing.accountId || a.id === editing.toAccountId)));
  const settings = store.getSettings();
  const defaultAccountId = accounts.some((a) => a.id === settings.defaultAccountId)
    ? settings.defaultAccountId
    : accounts[0]?.id ?? null;

  const routeType = TYPE_BY_VALUE[params.type] ? params.type : 'gasto';
  const keep = !editing && sticky && Date.now() - sticky.at < STICKY_MS && sticky.type === routeType ? sticky : null;

  const s = {
    type: editing ? TYPE_BY_KIND[editing.kind].value : routeType,
    withdraw: Boolean(editing && editing.kind === 'contribution' && editing.amount < 0),
    category: { expense: null, income: null },
    accountId: editing?.accountId ?? keep?.accountId ?? (accounts.some((a) => a.id === query.cuenta) ? query.cuenta : defaultAccountId),
    toAccountId: editing?.toAccountId ?? keep?.toAccountId ?? null,
    goalId: editing?.goalId ?? keep?.goalId ?? (query.meta ? String(query.meta) : null),
    date: editing?.date ?? keep?.date ?? today,
    time: editing?.time ?? currentTime(),
    timeTouched: false,
    note: editing?.note ?? '',
    tags: editing ? [...editing.tags] : [],
    photoIds: editing ? [...(editing.photoIds || [])] : [],
    removedPhotoIds: [],
    newPhotos: [],          // { file, url }
    tab: 'main',
    showAll: false,
    search: '',
    busy: false,
  };
  if (editing && (editing.kind === 'expense' || editing.kind === 'income')) s.category[editing.kind] = editing.categoryId;
  if (!s.toAccountId || s.toAccountId === s.accountId) s.toAccountId = accounts.find((a) => a.id !== s.accountId)?.id ?? null;

  const urls = new Set();
  const trackURL = (url) => { if (url) urls.add(url); return url; };

  const type = () => TYPE_BY_VALUE[s.type];
  const kind = () => type().kind;
  const accountById = (id) => accounts.find((a) => a.id === id) || null;

  /* ---------------- Estructura ---------------- */

  const titleEl = ui.el('h1', { class: 'nv-title' });
  const head = ui.el(
    'header',
    { class: 'nv-head' },
    ui.el('a', { class: 'icon-btn nv-back', href: back, 'aria-label': 'Volver', onclick: (event) => { if (!ctx.back) return; event.preventDefault(); ctx.back(back); } }, ui.icon('izquierda', { size: 22 })),
    titleEl
  );

  const typeSeg = ui.segmented({
    options: TYPES.map((t) => ({ value: t.value, label: t.label })),
    value: s.type,
    label: 'Tipo de movimiento',
    onChange: (value) => {
      s.type = value;
      s.showAll = false;
      s.search = '';
      if (!editing) history.replaceState(null, '', `#/nuevo/${value}${hashQuery(query)}`);
      paintAll();
    },
  });
  typeSeg.classList.add('nv-types');

  const pad = ui.keypad({ value: editing ? Math.abs(editing.amount) : 0 });
  const amountBox = ui.el(
    'div',
    { class: 'nv-amount' },
    ui.el('button', {
      type: 'button',
      class: 'icon-btn nv-clear',
      'aria-label': 'Borrar importe',
      onclick: () => pad.press('clear'),
    }, 'C'),
    pad.displayEl
  );

  const tabsSlot = ui.el('div', { class: 'nv-tabs' });
  const zone = ui.el('div', { class: 'nv-zone' });
  const meta = ui.el('div', { class: 'nv-meta' });

  const saveBtn = ui.el('button', { type: 'button', class: 'btn btn-stamp nv-save', onclick: () => save(false) }, editing ? 'Guardar cambios' : 'Guardar');
  const anotherBtn = editing
    ? null
    : ui.el('button', { type: 'button', class: 'btn nv-another', onclick: () => save(true) }, 'Guardar y otro');
  const actions = ui.el('div', { class: 'nv-actions' }, anotherBtn, saveBtn);

  const page = ui.el('div', { class: 'nv' }, head, typeSeg, amountBox, tabsSlot, zone, meta, pad, actions);
  root.replaceChildren(page);

  /* ---------------- Pintado ---------------- */

  function paintAll() {
    titleEl.textContent = editing ? 'Editar movimiento' : type().title;
    page.dataset.kind = kind();
    paintTabs();
    paintZone();
    paintMeta();
    pad.hidden = s.tab !== 'main';
  }

  function detailsCount() {
    return (s.note.trim() ? 1 : 0) + s.tags.length + s.photoIds.length + s.newPhotos.length;
  }

  function paintTabs() {
    const count = detailsCount();
    const tabs = ui.segmented({
      options: [
        { value: 'main', label: type().main },
        { value: 'details', label: count ? `Detalles · ${count}` : 'Detalles' },
      ],
      value: s.tab,
      label: 'Secciones',
      onChange: (value) => {
        s.tab = value;
        pad.hidden = value !== 'main';
        paintZone();
      },
    });
    tabsSlot.replaceChildren(tabs);
  }

  function paintZone() {
    zone.scrollTop = 0;
    if (s.tab === 'details') zone.replaceChildren(detailsPanel());
    else if (kind() === 'transfer') zone.replaceChildren(transferPanel());
    else if (kind() === 'contribution') zone.replaceChildren(goalPanel());
    else zone.replaceChildren(categoryPanel());
  }

  /* ---- Categorías ---- */

  function categoryPanel() {
    const k = kind();
    const all = store.getCategoriesByUse(k);
    if (!all.length) {
      return ui.emptyState({
        icon: 'etiqueta',
        title: 'No hay categorías',
        text: 'Crea una categoría para poder anotar.',
        action: ui.el('a', { class: 'btn btn-small', href: '#/categorias' }, 'Ir a Categorías'),
      });
    }

    const wrap = ui.el('div', { class: 'nv-cats' });
    let list;
    if (s.showAll) {
      const finder = ui.search({
        placeholder: 'Buscar categoría',
        value: s.search,
        delay: 0,
        onInput: (text) => { s.search = text; fillGrid(); },
      });
      const less = ui.el('button', {
        type: 'button',
        class: 'btn btn-link nv-less',
        onclick: () => { s.showAll = false; s.search = ''; paintZone(); },
      }, 'Más usadas');
      wrap.append(ui.el('div', { class: 'nv-find' }, finder, less));
    }
    const grid = ui.el('div', { class: 'nv-grid', role: 'radiogroup', 'aria-label': 'Categoría' });
    wrap.append(grid);

    function fillGrid() {
      const selected = s.category[k];
      if (s.showAll) {
        const q = fold(s.search);
        list = q ? all.filter((c) => fold(c.name).includes(q)) : all;
      } else if (all.length > TOP_CATEGORIES + 1) {
        list = all.slice(0, TOP_CATEGORIES);
        const chosen = all.find((c) => c.id === selected);
        if (chosen && !list.includes(chosen)) list = [...list.slice(0, TOP_CATEGORIES - 1), chosen];
      } else {
        list = all;
      }

      const tiles = list.map((cat) => ui.el(
        'button',
        {
          type: 'button',
          role: 'radio',
          class: `nv-cat${cat.id === selected ? ' is-on' : ''}`,
          'aria-checked': cat.id === selected ? 'true' : 'false',
          dataset: { id: cat.id },
          style: { '--cat': cat.color || null },
          onclick: () => {
            s.category[k] = cat.id;
            for (const tile of grid.querySelectorAll('.nv-cat[data-id]')) {
              const on = tile.dataset.id === cat.id;
              tile.classList.toggle('is-on', on);
              tile.setAttribute('aria-checked', on ? 'true' : 'false');
            }
          },
        },
        ui.el('span', { class: 'nv-cat-icon' }, ui.icon(cat.icon, { size: 22 })),
        ui.el('span', { class: 'nv-cat-name' }, cat.name)
      ));

      if (!s.showAll && list.length < all.length) {
        tiles.push(ui.el(
          'button',
          {
            type: 'button',
            class: 'nv-cat nv-cat-all',
            onclick: () => { s.showAll = true; paintZone(); },
          },
          ui.el('span', { class: 'nv-cat-icon' }, ui.icon('puntos', { size: 22 })),
          ui.el('span', { class: 'nv-cat-name' }, 'Todas')
        ));
      }
      if (!tiles.length) tiles.push(ui.el('p', { class: 'nv-hint' }, 'Ninguna categoría coincide.'));
      grid.replaceChildren(...tiles);
    }

    fillGrid();
    return wrap;
  }

  /* ---- Transferencia ---- */

  function transferPanel() {
    if (accounts.length < 2) {
      return ui.emptyState({
        icon: 'transferir',
        title: 'Hace falta otra cuenta',
        text: 'Para transferir necesitas al menos dos cuentas.',
        action: ui.el('a', { class: 'btn btn-small', href: '#/cuentas' }, 'Ir a Cuentas'),
      });
    }
    const options = accounts.map((a) => ({ value: a.id, label: a.name, icon: a.icon || 'cartera', color: a.color }));
    const from = ui.chips({
      options, value: s.accountId, scroll: true, label: 'Desde',
      onChange: (value) => {
        s.accountId = value;
        if (s.toAccountId === value) {
          s.toAccountId = accounts.find((a) => a.id !== value)?.id ?? null;
          to.setValue(s.toAccountId);
        }
      },
    });
    const to = ui.chips({
      options, value: s.toAccountId, scroll: true, label: 'Hacia',
      onChange: (value) => {
        s.toAccountId = value;
        if (s.accountId === value) {
          s.accountId = accounts.find((a) => a.id !== value)?.id ?? null;
          from.setValue(s.accountId);
        }
      },
    });
    return ui.el(
      'div',
      { class: 'nv-transfer' },
      ui.el('p', { class: 'nv-label' }, 'Desde'), from,
      ui.el('p', { class: 'nv-label' }, 'Hacia'), to
    );
  }

  /* ---- Aporte a meta ---- */

  function goalPanel() {
    const goals = store.getGoals();
    if (!goals.length) {
      return ui.emptyState({
        icon: 'meta',
        title: 'Aún no hay metas',
        text: 'Crea una meta para registrar aportes.',
        action: ui.el('a', { class: 'btn btn-small', href: '#/metas' }, 'Ir a Metas'),
      });
    }
    if (!goals.some((g) => g.id === s.goalId)) s.goalId = goals.length === 1 ? goals[0].id : null;

    const mode = ui.segmented({
      options: [{ value: 'in', label: 'Aporte' }, { value: 'out', label: 'Retiro' }],
      value: s.withdraw ? 'out' : 'in',
      label: 'Aporte o retiro',
      onChange: (value) => { s.withdraw = value === 'out'; },
    });
    mode.classList.add('nv-mode');

    const list = ui.el('div', { class: 'nv-goals', role: 'radiogroup', 'aria-label': 'Meta' });
    const rows = goals.map((goal) => {
      const saved = Number(goal.saved) || 0;
      const pct = goal.target > 0 ? Math.max(0, Math.min(100, Math.round((saved / goal.target) * 100))) : 0;
      return ui.el(
        'button',
        {
          type: 'button',
          role: 'radio',
          class: `nv-goal${goal.id === s.goalId ? ' is-on' : ''}`,
          'aria-checked': goal.id === s.goalId ? 'true' : 'false',
          dataset: { id: goal.id },
          onclick: () => {
            s.goalId = goal.id;
            for (const row of rows) {
              const on = row.dataset.id === goal.id;
              row.classList.toggle('is-on', on);
              row.setAttribute('aria-checked', on ? 'true' : 'false');
            }
          },
        },
        ui.el('span', { class: 'nv-goal-icon' }, ui.icon('cerdito', { size: 20 })),
        ui.el(
          'span',
          { class: 'nv-goal-body' },
          ui.el('span', { class: 'nv-goal-name' }, goal.name),
          ui.el('span', { class: 'nv-goal-sub num' }, `${format.money(saved)} de ${format.money(goal.target)}`),
          ui.el('span', { class: 'nv-goal-bar', 'aria-hidden': 'true' }, ui.el('span', { style: { width: `${pct}%` } }))
        )
      );
    });
    list.append(...rows);
    return ui.el('div', { class: 'nv-goalpanel' }, mode, list);
  }

  /* ---- Detalles: nota, hora, etiquetas y fotos ---- */

  function detailsPanel() {
    const noteId = uid('nv-note');
    const timeId = uid('nv-time');
    const tagId = uid('nv-tag');

    const note = ui.el('input', {
      id: noteId, type: 'text', maxlength: '200', autocomplete: 'off',
      placeholder: 'Por ejemplo: almuerzo con el equipo', value: s.note,
    });
    note.addEventListener('input', () => { s.note = note.value; });
    note.addEventListener('change', () => paintTabs());

    const time = ui.el('input', { id: timeId, type: 'time', value: s.time });
    time.addEventListener('change', () => {
      if (/^\d{2}:\d{2}$/.test(time.value)) { s.time = time.value; s.timeTouched = true; }
    });

    /* Etiquetas */
    const known = uniqueTags([...store.getTags(), ...s.tags]);
    const tagChips = known.length
      ? ui.chips({
        options: known.map((t) => ({ value: t, label: `#${t}` })),
        value: s.tags,
        multiple: true,
        scroll: true,
        label: 'Etiquetas',
        onChange: (value) => { s.tags = value; paintTabs(); },
      })
      : ui.el('p', { class: 'nv-hint' }, 'Aún no tienes etiquetas.');

    const tagInput = ui.el('input', {
      id: tagId, type: 'text', maxlength: '40', autocomplete: 'off',
      placeholder: 'Nueva etiqueta', enterkeyhint: 'done',
    });
    const addTag = () => {
      const clean = tagInput.value.replace(/[#,;]/g, ' ').trim().replace(/\s+/g, ' ');
      if (!clean) return;
      const existing = known.find((t) => fold(t) === fold(clean));
      const value = existing || clean;
      if (!s.tags.some((t) => fold(t) === fold(value))) s.tags.push(value);
      paintTabs();
      zone.replaceChildren(detailsPanel());
    };
    tagInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); addTag(); }
    });

    return ui.el(
      'div',
      { class: 'nv-details' },
      ui.el('div', { class: 'field nv-field' }, ui.el('label', { for: noteId }, 'Nota'), note),
      ui.el('div', { class: 'field nv-field nv-time' }, ui.el('label', { for: timeId }, 'Hora'), time),
      ui.el(
        'div',
        { class: 'nv-block' },
        ui.el('p', { class: 'nv-label' }, 'Etiquetas'),
        tagChips,
        ui.el(
          'div',
          { class: 'nv-addtag' },
          ui.el('label', { for: tagId, class: 'nv-sr' }, 'Nueva etiqueta'),
          tagInput,
          ui.el('button', { type: 'button', class: 'btn btn-small', onclick: addTag }, 'Añadir')
        )
      ),
      photoBlock()
    );
  }

  function photoBlock() {
    const total = s.photoIds.length + s.newPhotos.length;
    const thumbs = [];

    for (const id of s.photoIds) {
      const img = ui.el('img', { alt: 'Foto del movimiento' });
      photos.getPhotoURL(id).then((url) => { if (url) img.src = trackURL(url); }).catch(() => {});
      thumbs.push(thumb(img, () => {
        s.photoIds = s.photoIds.filter((p) => p !== id);
        s.removedPhotoIds.push(id);
        refreshDetails();
      }));
    }
    for (const item of s.newPhotos) {
      thumbs.push(thumb(ui.el('img', { alt: 'Foto nueva', src: item.url }), () => {
        s.newPhotos = s.newPhotos.filter((p) => p !== item);
        URL.revokeObjectURL(item.url);
        urls.delete(item.url);
        refreshDetails();
      }));
    }

    const camera = fileInput(true);
    const gallery = fileInput(false);
    const room = total < MAX_PHOTOS;
    const buttons = room
      ? ui.el(
        'div',
        { class: 'nv-photo-add' },
        ui.el('button', { type: 'button', class: 'btn btn-small', onclick: () => camera.click() }, ui.icon('camara', { size: 18 }), 'Cámara'),
        ui.el('button', { type: 'button', class: 'btn btn-small', onclick: () => gallery.click() }, ui.icon('foto', { size: 18 }), 'Galería'),
        camera,
        gallery
      )
      : null;

    return ui.el(
      'div',
      { class: 'nv-block' },
      ui.el('p', { class: 'nv-label' }, `Fotos (${total} de ${MAX_PHOTOS})`),
      thumbs.length ? ui.el('div', { class: 'nv-photos' }, thumbs) : null,
      buttons
    );
  }

  function thumb(img, onRemove) {
    return ui.el(
      'div',
      { class: 'nv-photo' },
      img,
      ui.el('button', { type: 'button', class: 'nv-photo-x', 'aria-label': 'Quitar foto', onclick: onRemove }, ui.icon('cerrar', { size: 16 }))
    );
  }

  function fileInput(capture) {
    const input = ui.el('input', {
      type: 'file',
      accept: 'image/*',
      capture: capture ? 'environment' : null,
      multiple: capture ? null : true,
      hidden: true,
      class: capture ? 'nv-file-camera' : 'nv-file-gallery',
    });
    input.addEventListener('change', () => {
      const files = [...(input.files || [])].filter((f) => !f.type || f.type.startsWith('image/'));
      const room = MAX_PHOTOS - s.photoIds.length - s.newPhotos.length;
      if (files.length > room) ui.toast(`Solo caben ${MAX_PHOTOS} fotos por movimiento.`);
      for (const file of files.slice(0, Math.max(0, room))) {
        s.newPhotos.push({ file, url: trackURL(URL.createObjectURL(file)) });
      }
      input.value = '';
      refreshDetails();
    });
    return input;
  }

  function refreshDetails() {
    paintTabs();
    if (s.tab === 'details') {
      const top = zone.scrollTop;
      zone.replaceChildren(detailsPanel());
      zone.scrollTop = top;
    }
  }

  /* ---- Cuenta y fecha (fijos) ---- */

  function paintMeta() {
    const items = [];
    if (kind() !== 'transfer') {
      const account = accountById(s.accountId);
      items.push(ui.el(
        'button',
        {
          type: 'button',
          class: 'chip nv-account',
          'aria-label': `Cuenta: ${account?.name || 'ninguna'}. Cambiar`,
          style: { '--cat': account?.color || null },
          onclick: chooseAccount,
        },
        ui.icon(account?.icon || 'cartera', { size: 18 }),
        ui.el('span', null, account?.name || 'Elegir cuenta'),
        ui.icon('abajo', { size: 14 })
      ));
    }

    const yesterday = shiftYmd(today, -1);
    const before = shiftYmd(today, -2);
    const quick = [today, yesterday, before];
    const dateChips = ui.chips({
      options: [
        { value: today, label: 'Hoy' },
        { value: yesterday, label: 'Ayer' },
        { value: before, label: 'Anteayer' },
      ],
      value: quick.includes(s.date) ? s.date : null,
      label: 'Fecha',
      onChange: (value) => { s.date = value; paintMeta(); },
    });
    dateChips.classList.add('nv-dates');

    const other = !quick.includes(s.date);
    const dateInput = ui.el('input', {
      type: 'date',
      class: 'nv-date-input',
      value: s.date,
      max: '9999-12-31',
      'aria-label': 'Elegir otra fecha',
    });
    dateInput.addEventListener('click', () => {
      try { dateInput.showPicker?.(); } catch { /* el navegador abre su selector */ }
    });
    dateInput.addEventListener('change', () => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) { s.date = dateInput.value; paintMeta(); }
    });
    const calendar = ui.el(
      'span',
      { class: `chip nv-calendar${other ? ' is-on' : ''}`, title: 'Otra fecha' },
      ui.icon('calendario', { size: 18 }),
      ui.el('span', null, other ? shortDate(s.date) : ''),
      dateInput
    );

    items.push(dateChips, calendar);
    meta.replaceChildren(...items);
  }

  function chooseAccount() {
    if (!accounts.length) {
      navigate('#/cuentas');
      return;
    }
    ui.openSheet({
      title: 'Cuenta',
      submitLabel: 'Elegir',
      fields: [{
        name: 'account',
        label: kind() === 'income' ? 'Entra en' : 'Sale de',
        type: 'select',
        value: s.accountId,
        options: accounts.map((a) => ({ value: a.id, label: a.name })),
      }],
      onSubmit: (values) => {
        s.accountId = values.account;
        paintMeta();
      },
    });
  }

  /* ---------------- Validar y guardar ---------------- */

  function validate() {
    const amount = pad.getValue();
    if (!(amount > 0)) return { message: 'Escribe un importe mayor que cero.', target: amountBox };
    const k = kind();
    const payload = {
      kind: k,
      amount,
      date: s.date,
      note: s.note.trim(),
      tags: [...s.tags],
    };
    if (editing || s.timeTouched) payload.time = s.time;

    if (k === 'expense' || k === 'income') {
      const id = s.category[k];
      const category = id ? store.getCategory(id) : null;
      if (!category || category.type !== k) return { message: 'Elige una categoría.', target: zone, tab: 'main' };
      if (!accountById(s.accountId)) return { message: 'Elige una cuenta.', target: meta };
      payload.categoryId = id;
      payload.accountId = s.accountId;
    } else if (k === 'transfer') {
      if (accounts.length < 2) return { message: 'Para transferir necesitas dos cuentas.', target: zone, tab: 'main' };
      if (!accountById(s.accountId) || !accountById(s.toAccountId)) return { message: 'Elige las dos cuentas.', target: zone, tab: 'main' };
      if (s.accountId === s.toAccountId) return { message: 'Las cuentas de origen y destino deben ser distintas.', target: zone, tab: 'main' };
      payload.accountId = s.accountId;
      payload.toAccountId = s.toAccountId;
    } else if (k === 'contribution') {
      const goal = s.goalId ? store.getGoal(s.goalId) : null;
      if (!goal) return { message: 'Elige una meta.', target: zone, tab: 'main' };
      if (s.withdraw) {
        const own = editing && editing.kind === 'contribution' && editing.goalId === goal.id ? editing.amount : 0;
        const available = (Number(goal.saved) || 0) - own;
        if (amount > available) return { message: `Solo puedes retirar hasta ${format.money(Math.max(0, available))}.`, target: amountBox };
      }
      if (!accountById(s.accountId)) return { message: 'Elige una cuenta.', target: meta };
      payload.goalId = s.goalId;
      payload.accountId = s.accountId;
      payload.amount = s.withdraw ? -amount : amount;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) return { message: 'Elige una fecha válida.', target: meta };
    return { payload };
  }

  async function save(another) {
    if (s.busy) return;
    const result = validate();
    if (!result.payload) {
      if (result.tab && s.tab !== result.tab) {
        s.tab = result.tab;
        paintAll();
      }
      flag(result.target);
      ui.toast(result.message);
      return;
    }

    s.busy = true;
    setBusy(true);

    const created = [];
    for (const item of s.newPhotos) {
      try {
        created.push(await photos.savePhoto(item.file));
      } catch (error) {
        console.warn('[ledger] No se pudo guardar una foto.', error);
        ui.toast('No se pudo guardar una de las fotos.');
      }
    }
    const payload = { ...result.payload, photoIds: [...s.photoIds, ...created].slice(0, MAX_PHOTOS) };
    const label = type().saved;
    const target = `#/nuevo/${s.type}`;

    try {
      if (editing) store.updateTransaction(editing.id, payload);
      else store.addTransaction(payload);
    } catch (error) {
      for (const id of created) photos.deletePhoto(id).catch(() => {});
      s.busy = false;
      setBusy(false);
      ui.toast(error?.message ? String(error.message) : 'No se pudo guardar.');
      return;
    }

    for (const id of s.removedPhotoIds) photos.deletePhoto(id).catch(() => {});
    ui.toast(s.withdraw && kind() === 'contribution' ? 'Retiro guardado' : label);

    if (another) {
      sticky = { at: Date.now(), type: s.type, date: s.date, accountId: s.accountId, toAccountId: s.toAccountId, goalId: s.goalId };
      /* store.onChange ya vuelve a dibujar #/nuevo/<tipo> con el formulario limpio. */
      if (location.hash !== target) navigate(target);
    } else {
      sticky = null;
      if (ctx.back) ctx.back(back);
      else navigate(back);
    }
  }

  function setBusy(on) {
    saveBtn.disabled = on;
    if (anotherBtn) anotherBtn.disabled = on;
    saveBtn.textContent = on ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar';
  }

  function flag(node) {
    if (!node) return;
    node.classList.remove('nv-flag');
    void node.offsetWidth;
    node.classList.add('nv-flag');
    setTimeout(() => node.classList.remove('nv-flag'), 1400);
  }

  paintAll();

  return () => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
  };
}

/* ------------------------------------------------------------------ *
 * Utilidades
 * ------------------------------------------------------------------ */

let uidCount = 0;
const uid = (prefix) => `${prefix}-${++uidCount}`;

function notice(ui, title, text, href) {
  return ui.el(
    'div',
    { class: 'page nv-notice' },
    ui.emptyState({
      icon: 'info',
      title,
      text,
      action: ui.el('a', { class: 'btn', href }, 'Volver'),
    })
  );
}

/* Solo se acepta volver a una ruta interna (#/...). */
function backTarget(value, fallback) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (/^#\/[\w\-/%?=&.]*$/.test(text) && !text.startsWith('#/nuevo')) return text;
  return fallback;
}

function hashQuery(query) {
  const keep = {};
  for (const key of ['volver', 'meta']) if (query[key]) keep[key] = query[key];
  const text = new URLSearchParams(keep).toString();
  return text ? `?${text}` : '';
}

function fold(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

function uniqueTags(list) {
  const seen = new Set();
  const out = [];
  for (const tag of list) {
    const key = fold(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function currentTime() {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function shiftYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function shortDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
  if (!m) return String(ymd);
  const sameYear = Number(m[1]) === new Date().getFullYear();
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}${sameYear ? '' : ` ${m[1]}`}`;
}

/* ------------------------------------------------------------------ *
 * Estilos de la vista (pantalla completa sin desplazamiento de página)
 * ------------------------------------------------------------------ */

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.nv {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: var(--page-max);
  margin: 0 auto;
  height: calc(100vh - 30px - var(--safe-top) - var(--safe-bottom));
  height: calc(100dvh - 30px - var(--safe-top) - var(--safe-bottom));
  overflow: hidden;
}
.nv > * { flex: 0 0 auto; }
.nv-head { display: flex; align-items: center; gap: 6px; min-height: 40px; }
.nv-back { width: 40px; height: 40px; margin-left: -8px; color: var(--ink); }
.nv-title {
  margin: 0; font-size: 1.15rem; font-weight: 400; letter-spacing: .01em;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.nv-types .segmented-item { font-size: .8rem; padding: 4px 2px; }
.nv-amount { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid var(--rule); }
.nv-amount .keypad-display { flex: 1 1 auto; min-width: 0; min-height: 0; padding: 0 2px 4px; }
.nv-amount .keypad-expr { min-height: 1.1em; font-size: .9rem; }
.nv-amount .keypad-amount { font-size: clamp(2rem, 10vw, 2.8rem); }
.nv[data-kind="expense"] .keypad-amount:not(.is-empty) { color: var(--stamp); }
.nv-clear {
  width: 40px; height: 40px; border: 1px solid var(--rule); border-radius: 999px;
  color: var(--ink-soft); font-family: var(--font-num); font-size: 1rem;
}
.nv-zone {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  border-radius: 10px;
}
.nv-flag { animation: nv-flag 1.3s ease; }
@keyframes nv-flag {
  0%, 60% { box-shadow: inset 0 0 0 2px var(--stamp); }
  100% { box-shadow: inset 0 0 0 2px transparent; }
}
.nv-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; padding: 2px; }
.nv-cat {
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  min-width: 0; padding: 8px 2px 6px; border: 1px solid transparent; border-radius: 12px;
  background: transparent; color: var(--ink); font-family: var(--font-text); cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.nv-cat-icon {
  display: grid; place-items: center; width: 42px; height: 42px; border-radius: 999px;
  border: 1px solid var(--rule); color: var(--cat, var(--ink-soft)); background: var(--paper-2);
}
.nv-cat-name { max-width: 100%; font-size: .78rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nv-cat.is-on { border-color: var(--ink); background: var(--paper-2); }
.nv-cat.is-on .nv-cat-icon { background: var(--cat, var(--ink)); border-color: var(--cat, var(--ink)); color: var(--paper); }
.nv-cat-all .nv-cat-icon { border-style: dashed; color: var(--ink-soft); }
.nv-find {
  position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px;
  padding: 2px 2px 6px; background: var(--paper);
}
.nv-find .search { flex: 1 1 auto; min-width: 0; }
.nv-less { flex: 0 0 auto; }
.nv-hint { margin: 6px 2px; color: var(--ink-soft); font-size: .88rem; grid-column: 1 / -1; }
.nv-label {
  margin: 8px 0 4px; color: var(--ink-soft); font-size: .7rem; letter-spacing: .12em; text-transform: uppercase;
}
.nv-transfer .chips.is-scroll, .nv-details .chips.is-scroll { margin: 0; padding: 2px 0 6px; }
.nv-goalpanel { display: flex; flex-direction: column; gap: 8px; padding: 2px; }
.nv-mode { flex: 0 0 auto; }
.nv-goals { display: flex; flex-direction: column; gap: 6px; }
.nv-goal {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px;
  border: 1px solid var(--rule); border-radius: 12px; background: transparent;
  color: var(--ink); font-family: var(--font-text); text-align: left; cursor: pointer;
}
.nv-goal.is-on { border-color: var(--ink); background: var(--paper-2); }
.nv-goal-icon { color: var(--ink-soft); }
.nv-goal.is-on .nv-goal-icon { color: var(--stamp); }
.nv-goal-body { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.nv-goal-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nv-goal-sub { color: var(--ink-soft); font-size: .8rem; }
.nv-goal-bar { display: block; height: 4px; border-radius: 2px; background: var(--paper-3); overflow: hidden; }
.nv-goal-bar > span { display: block; height: 100%; background: var(--stamp); }
.nv-details { display: flex; flex-direction: column; gap: 2px; padding: 0 2px 8px; }
.nv-field { margin-top: 6px; }
.nv-time input { max-width: 9rem; }
.nv-block { margin-top: 6px; }
.nv-addtag { display: flex; align-items: center; gap: 8px; }
.nv-addtag input {
  flex: 1 1 auto; min-width: 0; min-height: 40px; padding: 6px 0; border: 0;
  border-bottom: 1px solid var(--rule); background: transparent; color: var(--ink);
  font-family: var(--font-text); font-size: 16px;
}
.nv-addtag input:focus { outline: none; border-bottom-color: var(--stamp); }
.nv-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.nv-photos { display: flex; gap: 8px; margin-bottom: 8px; }
.nv-photo { position: relative; width: 84px; height: 84px; border-radius: 10px; overflow: hidden; background: var(--paper-3); }
.nv-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.nv-photo-x {
  position: absolute; top: 4px; right: 4px; display: grid; place-items: center;
  width: 28px; height: 28px; border: 0; border-radius: 999px;
  background: rgba(0, 0, 0, .6); color: #fff; cursor: pointer;
}
.nv-photo-add { display: flex; gap: 8px; }
.nv-meta {
  display: flex; align-items: center; gap: 6px; overflow-x: auto; scrollbar-width: none;
  margin: 0 calc(-1 * var(--page-pad)); padding: 0 var(--page-pad);
}
.nv-meta::-webkit-scrollbar { display: none; }
.nv-meta .chips { flex: 0 0 auto; flex-wrap: nowrap; gap: 6px; }
.nv-meta .chip { min-height: 36px; padding: 4px 10px; gap: 4px; font-size: .85rem; }
.nv-account { max-width: 128px; }
.nv-calendar:not(.is-on) > span { display: none; }
.nv-account > span { overflow: hidden; text-overflow: ellipsis; }
.nv-account .icon:first-child { color: var(--cat, var(--ink-soft)); }
.nv-calendar { position: relative; }
.nv-date-input {
  position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0;
  border: 0; padding: 0; cursor: pointer; font-size: 16px;
}
.nv .keypad-keys { gap: 6px; }
.nv .keypad-key { min-height: 46px; }
.nv .keypad-foot { display: none; }
.nv-actions { display: flex; gap: 8px; }
.nv-actions .btn { flex: 1 1 0; min-height: 50px; border-radius: 10px; }
.nv-actions .nv-save { flex-grow: 1.3; }
@media (max-height: 700px) {
  .nv { gap: 6px; }
  .nv .keypad-key { min-height: 40px; }
  .nv-amount .keypad-amount { font-size: 2rem; }
  .nv-actions .btn { min-height: 44px; }
}
.nv-notice { padding-top: 24px; }
`;
  document.head.appendChild(style);
}
