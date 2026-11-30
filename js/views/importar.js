/* Little Ledger — Importar (#/importar).
 *
 * Pantalla con 3 opciones; cada una abre su paso con #/importar?paso=<id>:
 *   gestor  Excel (.xlsx) de Gestor de gastos: vista previa (movimientos nuevos,
 *           repetidos, cuentas y categorías que se crearán) y luego importa.
 *           Pestañas Importar | Historial. Añade sin duplicar: los ids son
 *           deterministas y las cuentas/categorías se buscan por nombre.
 *   ahorro  Copia de la app Ahorro: desde este mismo teléfono o un archivo .json.
 *   ledger  Copia de Little Ledger (.json).
 * Las copias REEMPLAZAN los datos actuales (con confirmación y opción de
 * descargar antes una copia).
 */

import { downloadBackup } from './ajustes.js';

const STYLE_ID = 'l10-importar-style';

const OPTIONS = [
  { id: 'gestor', icon: 'grafico', title: 'Excel de Gestor de gastos', hint: 'Añade tu historial sin duplicar' },
  { id: 'ahorro', icon: 'cerdito', title: 'Copia de la app Ahorro', hint: 'Metas, plan y movimientos importados' },
  { id: 'ledger', icon: 'descarga', title: 'Copia de Little Ledger', hint: 'Restaura una copia de seguridad' },
];

/* Sobrevive a los repintados de store.onChange. */
const memo = { gestorTab: 'importar', gestor: null, copy: { ahorro: null, ledger: null } };

function setupStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
body:has(.l10i) { height:100dvh; overflow:hidden; }
main.view:has(.l10i) { height:calc(100dvh - 54px - var(--safe-top) - var(--nav-height) - var(--safe-bottom)); padding:10px var(--page-pad) 0; }
.l10i { height:100%; min-height:0; display:flex; flex-direction:column; gap:10px; }
.l10i-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex:0 0 auto; }
.l10i-head h1 { margin:0; font-size:1.45rem; }
.l10i-body { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; gap:10px; }
.l10i-scroll { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; }
.l10i .menu-list { margin:0; }
.l10i-note { color:var(--ink-soft); font-size:.86rem; margin:0; }
.l10i-error { color:var(--stamp); margin:0; font-size:.9rem; }
.l10i-error:empty { display:none; }
.l10i-actions { display:flex; flex-direction:column; gap:8px; }
.l10i-actions .btn { width:100%; }
.l10i-file { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
.l10i-row { display:flex; align-items:baseline; justify-content:space-between; gap:10px; padding:8px 2px; border-bottom:1px solid var(--rule); }
.l10i-row > :first-child { min-width:0; overflow-wrap:anywhere; }
.l10i-row .num { white-space:nowrap; }
.l10i-chips { display:flex; flex-wrap:wrap; gap:6px; padding:6px 0 2px; }
.l10i-chips span { padding:2px 9px; border:1px solid var(--rule); border-radius:999px; font-size:.8rem; color:var(--ink-soft); }
.l10i-done { display:flex; flex-direction:column; align-items:center; gap:8px; text-align:center; padding:18px 0; }
.l10i-done strong { font-family:var(--font-num); font-size:1.6rem; }
`;
  document.head.append(style);
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/* Qué hará la importación del Excel con el estado actual (sin tocarlo). */
export function previewGestor(parsed, state) {
  const ids = new Set(state.transactions.map((tx) => tx.id));
  const accountNames = new Set(state.accounts.map((a) => norm(a.name)));
  const categoryNames = new Set(state.categories.map((c) => `${c.type}|${norm(c.name)}`));
  const newAccounts = new Map();
  const newCategories = new Map();
  const addAccount = (name) => {
    const clean = String(name ?? '').trim() || 'Principal';
    if (!accountNames.has(norm(clean)) && !newAccounts.has(norm(clean))) newAccounts.set(norm(clean), clean);
  };
  let fresh = 0;
  let repeated = 0;
  let expense = 0;
  let income = 0;
  for (const tx of parsed.transactions) {
    if (ids.has(tx.id)) { repeated += 1; continue; }
    fresh += 1;
    if (tx.type === 'income') income += tx.amount; else expense += tx.amount;
    addAccount(tx.account);
    const name = String(tx.category ?? '').trim() || 'Otros';
    const key = `${tx.type}|${norm(name)}`;
    if (!categoryNames.has(key) && !newCategories.has(key)) newCategories.set(key, name);
  }
  let transfers = 0;
  for (const tr of parsed.transfers) {
    if (ids.has(tr.id)) { repeated += 1; continue; }
    transfers += 1;
    addAccount(tr.from);
    addAccount(tr.to);
  }
  return {
    fresh,
    transfers,
    repeated,
    expense,
    income,
    newAccounts: [...newAccounts.values()],
    newCategories: [...newCategories.values()],
  };
}

/* Clasifica un JSON de copia: 'ledger' (v3), 'ahorro' (v1/v2) o null. */
export function copyKind(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  if (parsed.version === 3 && Array.isArray(parsed.transactions) && Array.isArray(parsed.accounts)) return 'ledger';
  if ((parsed.version === 1 || parsed.version === 2) && parsed.settings && Array.isArray(parsed.goals)) return 'ahorro';
  return null;
}

export function render(root, ctx) {
  setupStyle();
  const { ui, query } = ctx;
  const step = OPTIONS.some((o) => o.id === query?.paso) ? query.paso : null;
  const page = ui.el('div', { class: 'page l10i' });
  root.replaceChildren(page);
  if (!step) return renderMenu(page, ctx);
  if (step === 'gestor') return renderGestor(page, ctx);
  return renderCopy(page, ctx, step);
}

function header(ctx, title, back = '#/importar') {
  const { ui, navigate } = ctx;
  return ui.el(
    'div',
    { class: 'l10i-head' },
    ui.el('h1', null, title),
    back ? ui.el('button', { type: 'button', class: 'btn btn-small', onclick: () => navigate(back) }, '‹ Volver') : null
  );
}

function filePicker(ui, accept, onFile) {
  const input = ui.el('input', { class: 'l10i-file', type: 'file', accept, tabindex: '-1', 'aria-hidden': 'true' });
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (file) onFile(file);
  });
  return input;
}

function renderMenu(page, ctx) {
  const { ui, store, format } = ctx;
  const last = store.getImports()[0];
  const items = OPTIONS.map((o) =>
    ui.el('li', null,
      ui.el('a', { class: 'menu-item', href: `#/importar?paso=${o.id}` },
        ui.el('span', { class: 'menu-item-icon' }, ui.icon(o.icon, { size: 22 })),
        ui.el('span', { class: 'menu-item-text' },
          ui.el('span', { class: 'menu-item-title' }, o.title),
          ui.el('span', { class: 'menu-item-hint' }, o.hint)),
        ui.el('span', { class: 'menu-item-chev' }, ui.icon('derecha', { size: 18 }))))
  );
  page.append(
    header(ctx, 'Importar', null),
    ui.el('div', { class: 'l10i-body' },
      ui.el('ul', { class: 'menu-list' }, items),
      last
        ? ui.el('p', { class: 'l10i-note' }, `Última importación: ${format.dateLabel(last.at.slice(0, 10))} · ${last.added} nuevos, ${last.skipped} repetidos.`)
        : ui.el('p', { class: 'l10i-note' }, 'El Excel se añade a lo que ya tienes. Las copias reemplazan todos los datos.'))
  );
}

/* ---------- Excel de Gestor ---------- */

function renderGestor(page, ctx) {
  const { ui, store, format } = ctx;
  const { el } = ui;
  const tabs = ui.segmented({
    label: 'Excel de Gestor',
    value: memo.gestorTab,
    options: [{ value: 'importar', label: 'Importar' }, { value: 'historial', label: 'Historial' }],
    onChange: (v) => { memo.gestorTab = v; paint(); },
  });
  const body = el('div', { class: 'l10i-body' });
  const error = el('p', { class: 'l10i-error', role: 'alert' });
  const picker = filePicker(ui, '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', async (file) => {
    error.textContent = '';
    memo.gestor = { status: 'reading', fileName: file.name };
    paint();
    try {
      const { parseGestorFile } = await import('../importer.js');
      const parsed = await parseGestorFile(await file.arrayBuffer());
      if (!parsed.transactions.length && !parsed.transfers.length) throw new Error('El Excel no tiene movimientos.');
      memo.gestor = { status: 'preview', fileName: file.name, parsed };
    } catch (e) {
      memo.gestor = null;
      error.textContent = e?.message || 'No se pudo leer el archivo.';
    }
    paint();
  });

  const row = (label, value) => el('div', { class: 'l10i-row' }, el('span', null, label), el('span', { class: 'num' }, value));

  function paint() {
    if (memo.gestorTab === 'historial') {
      const imports = store.getImports();
      body.replaceChildren(
        imports.length
          ? el('div', { class: 'l10i-scroll' }, imports.map((imp) =>
            row(`${format.dateLabel(imp.at.slice(0, 10))} · ${imp.fileName || 'Sin nombre'}`, `+${imp.added} · ${imp.skipped} rep.`)))
          : ui.emptyState({ icon: 'subir', title: 'Sin importaciones', text: 'Aquí verás cada Excel que importes.' })
      );
      return;
    }
    const g = memo.gestor;
    const choose = el('button', { type: 'button', class: g ? 'btn' : 'btn btn-stamp', onclick: () => picker.click() }, g ? 'Elegir otro archivo' : 'Elegir archivo .xlsx');
    if (!g) {
      body.replaceChildren(
        el('p', { class: 'l10i-note' }, 'En Gestor de gastos: Ajustes › Exportar › Excel, con todas las fechas. Luego elige aquí el archivo.'),
        el('p', { class: 'l10i-note' }, 'Se crean las cuentas y categorías que falten (por nombre, sin duplicar) y se saltan los movimientos ya importados.'),
        error,
        el('div', { class: 'l10i-actions' }, choose),
        picker
      );
    } else if (g.status === 'reading') {
      body.replaceChildren(el('p', { class: 'l10i-note', role: 'status' }, `Leyendo ${g.fileName}…`));
    } else if (g.status === 'preview') {
      const p = previewGestor(g.parsed, store.load());
      const period = g.parsed.period ? `${format.dateLabel(g.parsed.period.from)} – ${format.dateLabel(g.parsed.period.to)}` : 'Sin período';
      const nothing = p.fresh + p.transfers === 0;
      body.replaceChildren(
        el('div', { class: 'l10i-scroll' },
          row('Archivo', g.fileName),
          row('Período', period),
          row('Gastos e ingresos nuevos', String(p.fresh)),
          row('Transferencias nuevas', String(p.transfers)),
          row('Ya importados (se saltan)', String(p.repeated)),
          row('Total de gastos nuevos', format.money(p.expense)),
          row('Total de ingresos nuevos', format.money(p.income)),
          row('Cuentas que se crearán', String(p.newAccounts.length)),
          p.newAccounts.length ? el('div', { class: 'l10i-chips' }, p.newAccounts.map((n) => el('span', null, n))) : null,
          row('Categorías que se crearán', String(p.newCategories.length)),
          p.newCategories.length ? el('div', { class: 'l10i-chips' }, p.newCategories.map((n) => el('span', null, n))) : null,
          (g.parsed.warnings || []).map((w) => el('p', { class: 'l10i-note', style: { marginTop: '8px' } }, w))),
        error,
        el('div', { class: 'l10i-actions' },
          el('button', {
            type: 'button',
            class: 'btn btn-stamp',
            disabled: nothing,
            onclick: () => doImport(g),
          }, nothing ? 'Nada nuevo que importar' : `Importar ${p.fresh + p.transfers} movimientos`),
          choose),
        picker
      );
    } else if (g.status === 'done') {
      body.replaceChildren(
        el('div', { class: 'l10i-done', role: 'status' },
          ui.icon('check', { size: 36 }),
          el('strong', null, `+${g.result.added}`),
          el('span', null, `movimientos importados de ${g.fileName}`),
          g.result.skipped ? el('span', { class: 'l10i-note' }, `${g.result.skipped} ya estaban y se saltaron.`) : null),
        el('div', { class: 'l10i-actions' },
          el('button', { type: 'button', class: 'btn btn-stamp', onclick: () => { memo.gestor = null; ctx.navigate('#/mov'); } }, 'Ver movimientos'),
          el('button', { type: 'button', class: 'btn', onclick: () => { memo.gestor = null; paint(); } }, 'Importar otro archivo'))
      );
    }
  }

  function doImport(g) {
    error.textContent = '';
    try {
      const result = store.importTransactions({
        transactions: g.parsed.transactions,
        transfers: g.parsed.transfers,
        fileName: g.fileName,
        period: g.parsed.period,
        source: 'gestor',
      });
      memo.gestor = { status: 'done', fileName: g.fileName, result };
      ui.toast(`${result.added} movimientos importados`);
    } catch (e) {
      error.textContent = e?.message || 'No se pudo importar.';
    }
    paint();
  }

  paint();
  page.append(header(ctx, 'Excel de Gestor'), tabs, body);
}

/* ---------- Copias (Ahorro y Ledger) ---------- */

function renderCopy(page, ctx, kind) {
  const { ui, store, format, navigate } = ctx;
  const { el } = ui;
  const title = kind === 'ahorro' ? 'Copia de Ahorro' : 'Copia de Little Ledger';
  const body = el('div', { class: 'l10i-body' });
  const error = el('p', { class: 'l10i-error', role: 'alert' });

  const picker = filePicker(ui, '.json,application/json', async (file) => {
    error.textContent = '';
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      error.textContent = 'El archivo no es una copia válida (.json).';
      return;
    }
    const found = copyKind(parsed);
    if (!found) {
      error.textContent = 'El archivo no parece una copia de Ahorro ni de Little Ledger.';
      return;
    }
    if (found !== kind) {
      error.textContent = found === 'ledger'
        ? 'Esta es una copia de Little Ledger: ábrela desde «Copia de Little Ledger».'
        : 'Esta es una copia de la app Ahorro: ábrela desde «Copia de la app Ahorro».';
      return;
    }
    memo.copy[kind] = { fileName: file.name, data: parsed, summary: summarize(parsed, kind) };
    paint();
  });

  function summarize(data, which) {
    if (which === 'ledger') {
      return { movements: data.transactions.length, accounts: data.accounts.length, goals: (data.goals || []).length };
    }
    const contributions = data.goals.reduce((n, g) => n + (Array.isArray(g.contributions) ? g.contributions.length : 0), 0);
    return {
      movements: (data.transactions || []).length + (data.transfers || []).length + contributions,
      accounts: null,
      goals: data.goals.length,
    };
  }

  const row = (label, value) => el('div', { class: 'l10i-row' }, el('span', null, label), el('span', { class: 'num' }, value));

  async function restore(pending) {
    error.textContent = '';
    const ok = await ui.confirmDialog(
      `Se reemplazarán TODOS los datos actuales de Little Ledger por los de «${pending.fileName}». ¿Continuar?`,
      { confirmLabel: 'Reemplazar' }
    );
    if (!ok) return;
    try {
      store.importJSON(pending.data);
      memo.copy[kind] = null;
      ui.toast('Copia restaurada');
      navigate('#/inicio');
    } catch (e) {
      error.textContent = e?.message || 'La copia no es válida.';
    }
  }

  function paint() {
    const pending = memo.copy[kind];
    const current = store.load();
    const local = kind === 'ahorro' && !pending ? store.readAhorroState() : null;
    const choose = el('button', { type: 'button', class: pending || local ? 'btn' : 'btn btn-stamp', onclick: () => picker.click() },
      pending ? 'Elegir otro archivo' : 'Elegir archivo .json');

    const parts = [
      el('p', { class: 'l10i-note' }, kind === 'ahorro'
        ? 'Trae las metas, el plan y los movimientos importados de la app Ahorro. Los aportes de cada meta pasan a ser movimientos de aporte.'
        : 'Restaura una copia de seguridad descargada desde Ajustes › Datos y copia.'),
      row('Datos actuales', `${current.transactions.length} mov. · ${current.goals.length} metas`),
    ];

    if (pending) {
      parts.push(
        row('Archivo', pending.fileName),
        row('Movimientos en la copia', String(pending.summary.movements)),
        row('Metas en la copia', String(pending.summary.goals)),
        pending.summary.accounts !== null ? row('Cuentas en la copia', String(pending.summary.accounts)) : null
      );
    } else if (local) {
      parts.push(row('Ahorro en este teléfono', `${local.transactions.length} mov. · ${local.goals.length} metas`));
    }

    parts.push(
      el('p', { class: 'l10i-note' }, 'Atención: la copia reemplaza todos los datos actuales. Descarga antes una copia si quieres conservarlos.'),
      error,
      el('div', { class: 'l10i-actions' },
        pending ? el('button', { type: 'button', class: 'btn btn-stamp', onclick: () => restore(pending) }, 'Reemplazar con esta copia') : null,
        local ? el('button', {
          type: 'button',
          class: 'btn btn-stamp',
          onclick: () => restore({ fileName: 'Ahorro de este teléfono', data: local }),
        }, 'Traer Ahorro de este teléfono') : null,
        choose,
        el('button', { type: 'button', class: 'btn', onclick: () => downloadBackup({ store, format, ui }) }, 'Descargar copia actual')),
      picker
    );
    body.replaceChildren(...parts.filter(Boolean));
  }

  paint();
  page.append(header(ctx, title), body);
}
