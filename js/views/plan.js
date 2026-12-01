/* Little Ledger — vista Plan (#/plan).
 *
 * Pestañas: Resumen | Estrategia | Plan vs. real | Reparto.
 * La pantalla cabe en el alto del teléfono: cabecera y pestañas fijas; solo se
 * desplazan las listas (sugerencias, reparto) dentro de su zona.
 *
 * Exporta también los ayudantes de pantalla fija que usan goals.js y goal.js:
 *   ensureScreenStyles()  estilos .ll-screen / .ll-scroll / .ll-foot (una vez)
 *   fitScreen(page)       ajusta el alto de la pantalla al hueco visible; devuelve la limpieza
 */

const SCREEN_STYLE_ID = 'll-screen-style';
const STYLE_ID = 'll-plan-style';

const TABS = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'estrategia', label: 'Estrategia' },
  { value: 'real', label: 'Plan vs. real' },
  { value: 'reparto', label: 'Reparto' },
];

/* Recuerda la pestaña y el mes al volver a dibujar (cada cambio del store re-renderiza). */
const memory = { tab: 'resumen', month: null };

/* ------------------------------------------------------------------ *
 * Ayudantes de pantalla fija (compartidos con Metas)
 * ------------------------------------------------------------------ */

export function ensureScreenStyles() {
  if (document.getElementById(SCREEN_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = SCREEN_STYLE_ID;
  style.textContent = `
.ll-screen { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.ll-screen-head { flex: 0 0 auto; }
.ll-screen-head h1 { margin: 0; }
.ll-head-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.ll-tabs { flex: 0 0 auto; margin: 10px 0 12px; }
.ll-tabs .segmented-item { padding: 4px 3px; font-size: .82rem; }
.ll-panel { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; }
.ll-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.ll-scroll > ul { margin: 0; padding: 0; list-style: none; }
.ll-foot { display: grid; flex: 0 0 auto; grid-template-columns: 1fr 1fr; gap: 10px; padding-top: 12px; }
.ll-foot .btn { width: 100%; }
.ll-foot .ll-wide { grid-column: 1 / -1; }
.ll-screen .row { padding: 7px 0; }
.ll-screen .empty-state { margin: auto 0; }
`;
  document.head.appendChild(style);
}

export function fitScreen(page) {
  const fit = () => {
    if (!page.isConnected) return;
    const view = page.closest('main') || page.parentElement;
    const top = page.getBoundingClientRect().top + window.scrollY;
    const padBottom = view ? parseFloat(getComputedStyle(view).paddingBottom) || 0 : 0;
    const height = Math.max(300, Math.floor(window.innerHeight - top - padBottom));
    page.style.height = `${height}px`;
  };
  fit();
  window.addEventListener('resize', fit);
  return () => window.removeEventListener('resize', fit);
}

/* ------------------------------------------------------------------ *
 * Vista
 * ------------------------------------------------------------------ */

export function render(root, ctx) {
  ensureScreenStyles();
  ensureStyle();

  const { store, plan, format, ui, query } = ctx;
  const { el } = ui;
  const { money, monthLabel } = format;

  if (query && TABS.some((t) => t.value === query.tab)) memory.tab = query.tab;

  const todayYmd = format.today();
  const settings = store.getSettings();
  const contributionTxs = store.getTransactions({ kind: 'contribution' });
  const goals = plan.withContributions(store.getGoals(), contributionTxs);
  const cap = plan.capacity(settings);
  const strat = plan.strategy(settings, goals, todayYmd);
  const groupOf = (id) => store.getCategoryGroup(id);
  const nameOf = (id) => store.getCategory(id)?.name || id || 'Sin categoría';

  const line = (label, value, cls = '') =>
    el('div', { class: 'row' }, el('span', { class: 'label' }, label), el('span', { class: `num ${cls}`.trim() }, value));

  const panel = el('div', { class: 'll-panel' });
  const tabs = ui.segmented({
    options: TABS,
    value: memory.tab,
    label: 'Secciones del plan',
    onChange: (value) => {
      memory.tab = value;
      showTab();
    },
  });
  tabs.classList.add('ll-tabs');

  const page = el(
    'div',
    { class: 'page ll-screen plan-screen' },
    el('header', { class: 'll-screen-head' }, el('h1', null, 'Plan')),
    tabs,
    panel
  );

  root.replaceChildren(page);
  showTab();
  return fitScreen(page);

  function showTab() {
    const build = { resumen: resumen, estrategia: estrategia, real: real, reparto: reparto }[memory.tab] || resumen;
    panel.replaceChildren(...build());
    panel.dataset.tab = memory.tab;
  }

  /* ---------- Resumen ---------- */

  function resumen() {
    const pct = (p) => `${p} %`;
    return [
      el(
        'div',
        { class: 'll-scroll' },
        el(
          'section',
          { class: 'plan-hero' },
          el('span', { class: 'label' }, 'Puedes ahorrar'),
          el('span', { class: 'num plan-big' }, money(cap.savings)),
          el('span', { class: 'small' }, `al mes · ${pct(settings.split.savings)} del sueldo`)
        ),
        line('Sueldo', money(settings.salary)),
        line(`Necesidades (${pct(settings.split.needs)})`, money(cap.needs)),
        line(`Gustos (${pct(settings.split.wants)})`, money(cap.wants)),
        line('Gastos fijos', money(settings.fixedExpenses)),
        line('Libre tras gastos fijos', money(cap.freeAfterFixed), cap.freeAfterFixed < 0 ? 'stamp' : '')
      ),
      el(
        'div',
        { class: 'll-foot' },
        el('button', { class: 'btn ll-wide', type: 'button', onclick: openEditPlan }, 'Editar sueldo y reparto')
      ),
    ];
  }

  function openEditPlan() {
    ui.openSheet({
      title: 'Sueldo y reparto',
      submitLabel: 'Guardar',
      fields: [
        { name: 'salary', label: 'Sueldo mensual (Bs)', type: 'money', value: settings.salary },
        { name: 'fixedExpenses', label: 'Gastos fijos al mes (Bs)', type: 'money', value: settings.fixedExpenses },
        { name: 'needs', label: 'Necesidades (%)', type: 'text', value: settings.split.needs },
        { name: 'wants', label: 'Gustos (%)', type: 'text', value: settings.split.wants },
        { name: 'savings', label: 'Ahorro (%)', type: 'text', value: settings.split.savings },
      ],
      onSubmit(v) {
        if (v.salary < 0 || v.fixedExpenses < 0) return 'Los montos no pueden ser negativos.';
        const split = {};
        for (const key of ['needs', 'wants', 'savings']) {
          const n = Number(String(v[key]).replace(',', '.'));
          if (!Number.isInteger(n) || n < 0 || n > 100) return 'Los porcentajes deben ser números enteros de 0 a 100.';
          split[key] = n;
        }
        if (split.needs + split.wants + split.savings !== 100) return 'Los tres porcentajes deben sumar 100.';
        try {
          store.saveSettings({ salary: v.salary, fixedExpenses: v.fixedExpenses, split });
        } catch (error) {
          return error?.message || 'No se pudo guardar.';
        }
        ui.toast('Plan actualizado.');
        return null;
      },
    });
  }

  /* ---------- Estrategia ---------- */

  function estrategia() {
    const short = strat.gap > 0;
    const status = short
      ? el('span', { class: 'stamp-box' }, `Faltan ${money(strat.gap)} al mes`)
      : el('span', { class: 'plan-ok' }, strat.totalRequired ? 'Alcanza' : 'Sin metas activas');
    const tips = [
      ...(strat.suggestions || []),
      ...(plan.insights(settings, goals, store.getTransactions(), todayYmd, groupOf, nameOf) || []),
    ];
    return [
      el(
        'div',
        { class: 'plan-fixed' },
        line('Total requerido por las metas', `${money(strat.totalRequired)}/mes`),
        line('Capacidad de ahorro', `${money(strat.capacity)}/mes`),
        el('div', { class: 'plan-status' }, status)
      ),
      el('h2', { class: 'plan-sub' }, 'Sugerencias'),
      el(
        'div',
        { class: 'll-scroll' },
        tips.length
          ? el('ul', { class: 'plan-tips' }, tips.map((s) => el('li', null, s)))
          : el('p', { class: 'muted' }, 'Todo en orden: no hay sugerencias por ahora.')
      ),
    ];
  }

  /* ---------- Plan vs. real ---------- */

  function real() {
    const cur = format.currentMonth();
    const months = [...new Set([cur, ...(store.getMonths() || [])])].filter((m) => m <= cur).sort();
    if (!memory.month || !months.includes(memory.month)) memory.month = cur;
    const index = months.indexOf(memory.month);
    const act = plan.actuals(store.getTransactions({ ym: memory.month }), memory.month, groupOf);
    const cmp = plan.comparePlan(settings, act);

    const stepper = el(
      'div',
      { class: 'plan-month' },
      el(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': 'Mes anterior',
          disabled: index <= 0,
          onclick: () => { memory.month = months[index - 1]; showTab(); },
        },
        ui.icon('izquierda', { size: 20 })
      ),
      el('span', { class: 'plan-month-label', 'aria-live': 'polite' }, monthLabel(memory.month)),
      el(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': 'Mes siguiente',
          disabled: index >= months.length - 1,
          onclick: () => { memory.month = months[index + 1]; showTab(); },
        },
        ui.icon('derecha', { size: 20 })
      )
    );

    const cmpRow = (label, r, spend) => {
      const bad = spend ? r.diff > 0 : r.diff < 0;
      return el(
        'tr',
        null,
        el('td', null, label),
        el('td', { class: 'num' }, money(r.plan)),
        el('td', { class: 'num' }, money(r.real)),
        el('td', { class: bad ? 'num plan-bad' : 'num' }, money(r.diff))
      );
    };

    const body = act.days === 0 && act.contributed === 0
      ? ui.emptyState({
          icon: 'grafico',
          title: 'Sin movimientos este mes',
          text: 'Anota tus gastos e ingresos y aquí verás cómo vas frente al plan.',
        })
      : el(
          'div',
          null,
          el(
            'table',
            { class: 'plan-cmp' },
            el('thead', null, el('tr', null, el('th', null, ''), el('th', null, 'Plan'), el('th', null, 'Real'), el('th', null, 'Dif.'))),
            el(
              'tbody',
              null,
              cmpRow('Ingresos', cmp.incomeVsSalary, false),
              cmpRow('Necesidades', cmp.needsVsPlan, true),
              cmpRow('Gustos', cmp.wantsVsPlan, true),
              cmpRow('Ahorro', cmp.savedVsPlan, false)
            )
          ),
          line('Aportado a metas', money(act.contributed)),
          line('Préstamos y otros (fuera del plan)', money(act.other)),
          el('p', { class: 'small plan-note' }, 'Ahorro real = ingresos − necesidades − gustos. Las transferencias, los aportes y los ajustes no cuentan como gasto.')
        );

    return [stepper, el('div', { class: 'll-scroll' }, body)];
  }

  /* ---------- Reparto ---------- */

  /* Tabla meta · % · Bs/mes, editable. Debe sumar 100 %. Las metas con monto fijo
   * se muestran aparte (no entran en el porcentaje). */
  function reparto() {
    const capacity = plan.savingsCapacity(settings);
    const shareGoals = goals.filter((g) => g.mode !== 'fixed');
    const fixedGoals = goals.filter((g) => g.mode === 'fixed');
    const draft = new Map(shareGoals.map((g) => [g.id, Math.round(g.share * 100) / 100]));
    const shown = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
    const totalEl = el('span', { class: 'num' });
    const warnEl = el('span', { class: 'small stamp' });
    const amounts = new Map();

    const refresh = () => {
      const total = [...draft.values()].reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0);
      const ok = Math.abs(total - 100) < 0.01 || !shareGoals.length;
      totalEl.textContent = `${shown(total)} %`;
      totalEl.classList.toggle('stamp', !ok);
      warnEl.textContent = ok ? '' : 'Debe sumar 100 %';
      for (const [id, cell] of amounts) {
        const n = draft.get(id);
        cell.textContent = `${bsShort(Math.round((capacity * (Number.isFinite(n) ? n : 0)) / 100))}`;
      }
      return ok;
    };

    const rows = shareGoals.map((g) => {
      const input = el('input', {
        class: 'plan-share-input num',
        type: 'text',
        inputmode: 'decimal',
        value: shown(draft.get(g.id)),
        'aria-label': `Porcentaje de ${g.name}`,
        oninput: (event) => {
          const n = Number(String(event.target.value).replace('%', '').replace(',', '.').trim());
          draft.set(g.id, Number.isFinite(n) && n >= 0 && n <= 100 ? n : NaN);
          refresh();
        },
      });
      const amount = el('td', { class: 'num' });
      amounts.set(g.id, amount);
      return el(
        'tr',
        { dataset: { id: g.id } },
        el('td', null, el('a', { class: 'plan-alloc-name', href: `#/meta/${encodeURIComponent(g.id)}` }, g.name)),
        el('td', null, el('span', { class: 'plan-share' }, input, ' %')),
        amount
      );
    });
    const fixedRows = fixedGoals.map((g) =>
      el(
        'tr',
        { class: 'plan-fixed-row' },
        el('td', null, el('a', { class: 'plan-alloc-name', href: `#/meta/${encodeURIComponent(g.id)}` }, g.name)),
        el('td', { class: 'small' }, 'fijo'),
        el('td', { class: 'num' }, bsShort(g.monthlyFixed))
      )
    );

    const body = goals.length
      ? el(
          'div',
          null,
          el(
            'table',
            { class: 'plan-cmp plan-share-table' },
            el('thead', null, el('tr', null, el('th', null, 'Meta'), el('th', null, '%'), el('th', null, 'Bs/mes'))),
            el('tbody', null, rows, fixedRows),
            shareGoals.length
              ? el('tfoot', null, el('tr', null, el('td', null, 'Total'), el('td', null, totalEl), el('td', { class: 'num' }, bsShort(capacity))))
              : null
          ),
          el('p', { class: 'small plan-note' }, `Tu ahorro es ${bsShort(capacity)}/mes (${settings.split.savings} % del sueldo). Si cambia el sueldo, cada parte se actualiza sola.`)
        )
      : ui.emptyState({ icon: 'meta', title: 'Aún no hay metas', text: 'Crea la primera en Metas para repartir tu ahorro.' });

    refresh();
    return [
      el('div', { class: 'plan-share-head' }, warnEl),
      el('div', { class: 'll-scroll' }, body),
      shareGoals.length
        ? el(
            'div',
            { class: 'll-foot' },
            el('button', { class: 'btn', type: 'button', onclick: () => { store.splitGoalsEqually(); ui.toast('Ahorro repartido en partes iguales.'); } }, 'Repartir igual'),
            el(
              'button',
              {
                class: 'btn btn-stamp',
                type: 'button',
                onclick: () => {
                  if (!refresh()) { ui.toast('El reparto debe sumar 100 %.'); return; }
                  if ([...draft.values()].some((n) => !Number.isFinite(n))) { ui.toast('Cada porcentaje va de 0 a 100.'); return; }
                  try {
                    store.setGoalShares(Object.fromEntries(draft));
                  } catch (error) {
                    ui.toast(error?.message || 'No se pudo guardar.');
                    return;
                  }
                  ui.toast('Reparto guardado.');
                },
              },
              'Guardar reparto'
            )
          )
        : null,
    ];
  }

  function bsShort(cents) {
    return money(cents).replace(/,00$/, '');
  }

}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.plan-hero { display: flex; flex-direction: column; padding: 4px 0 10px; }
.plan-hero .num.plan-big { font-size: 2.7rem; line-height: 1.1; font-weight: 700; margin: 4px 0 2px; }
.plan-status { margin: 12px 0 4px; }
.plan-ok { font-family: var(--font-num); font-weight: 700; letter-spacing: .1em; text-transform: uppercase; font-size: .85rem; }
.plan-screen h2.plan-sub { flex: 0 0 auto; margin: 14px 0 6px; }
.plan-tips { margin: 0; padding-left: 1.1em !important; list-style: disc !important; }
.plan-tips li { margin-bottom: .6em; }
.plan-month { display: flex; flex: 0 0 auto; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.plan-month .icon-btn[disabled] { opacity: .3; cursor: default; }
.plan-month-label { font-size: 1.05rem; text-transform: capitalize; }
.plan-cmp { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
.plan-cmp th, .plan-cmp td { padding: 9px 0; border-bottom: 1px solid var(--rule); }
.plan-cmp th { color: var(--ink-soft); font-family: var(--font-num); font-size: .7rem; letter-spacing: .1em; text-transform: uppercase; }
.plan-cmp td:first-child { white-space: nowrap; padding-right: 6px; }
.plan-cmp td:not(:first-child), .plan-cmp th:not(:first-child) { text-align: right; font-size: .74rem; white-space: nowrap; padding-left: 4px; letter-spacing: -.02em; }
.plan-bad { color: var(--stamp); font-weight: 700; }
.plan-note { margin-top: 10px !important; }
.plan-alloc-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 60px; padding: 8px 2px; border-bottom: 1px solid var(--rule); color: var(--ink); text-decoration: none; -webkit-tap-highlight-color: transparent; }
.plan-alloc-item:active { background: var(--paper-2); }
.plan-alloc-main, .plan-alloc-amt { display: flex; flex-direction: column; min-width: 0; }
.plan-alloc-amt { flex: 0 0 auto; align-items: flex-end; text-align: right; }
.plan-alloc-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 1.02rem; }
.plan-share-head { flex: 0 0 auto; min-height: 1.2em; text-align: right; }
.plan-share-table td:first-child { max-width: 0; width: 46%; overflow: hidden; text-overflow: ellipsis; }
.plan-share-table .plan-alloc-name { display: block; color: var(--ink); }
.plan-share-table td:not(:first-child), .plan-share-table th:not(:first-child) { font-size: .9rem; }
.plan-share-table tfoot td { font-weight: 700; border-bottom: 0; }
.plan-share { display: inline-flex; align-items: center; gap: 2px; }
.plan-share-input { width: 4.2em; min-height: 36px; padding: 4px 6px; border: 1px solid var(--rule); border-radius: 8px; background: var(--paper-2); color: var(--ink); font: inherit; text-align: right; }
`;
  document.head.appendChild(style);
}
