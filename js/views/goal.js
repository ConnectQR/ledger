/* Little Ledger — detalle de una meta (#/meta/<id>).
 *
 * Pestañas Resumen | Aportes en una pantalla fija. Registrar un aporte o un
 * retiro crea una transacción kind 'contribution' (retiro = amount < 0) desde
 * una cuenta; eliminarlo borra esa transacción.
 */

import { ensureScreenStyles, fitScreen } from './plan.js';

const STYLE_ID = 'll-goal-view-style';

const TABS = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'aportes', label: 'Aportes' },
];

/* Pestaña elegida por meta: sobrevive al re-render que sigue a cada cambio del store. */
const tabByGoal = new Map();

const STATUS_TEXT = {
  completada: 'Completada',
  atrasada: 'Atrasada',
  vencida: 'Vencida',
  'en camino': 'En camino',
};

export function render(root, ctx) {
  ensureScreenStyles();
  ensureStyles();

  const { store, plan, format, ui, navigate, params, query } = ctx;
  const { el } = ui;
  const raw = store.getGoal(params.id);

  if (!raw) {
    root.replaceChildren(
      el(
        'div',
        { class: 'page' },
        el('a', { class: 'goal-back', href: '#/metas' }, '‹ Volver'),
        ui.emptyState({
          icon: 'meta',
          title: 'Meta no encontrada',
          text: 'Esta meta ya no existe o el enlace no es válido.',
          action: el('a', { class: 'btn', href: '#/metas' }, 'Ir a Metas'),
        })
      )
    );
    return undefined;
  }

  const contributionTxs = store.getTransactions({ kind: 'contribution', goalId: raw.id });
  const [goal] = plan.withContributions([raw], contributionTxs);
  if (query && TABS.some((t) => t.value === query.tab)) tabByGoal.set(goal.id, query.tab);
  let tab = tabByGoal.get(goal.id) || 'resumen';

  const today = format.today();
  const saved = plan.saved(goal);
  const status = plan.status(goal, today);
  const percent = Math.round(plan.progress(goal) * 100);
  const late = status === 'atrasada' || status === 'vencida';

  const head = el(
    'header',
    { class: 'll-screen-head' },
    el('a', { class: 'goal-back', href: '#/metas' }, '‹ Volver'),
    el(
      'div',
      { class: 'll-head-row' },
      el('h1', { class: 'goal-title' }, goal.name),
      status === 'completada'
        ? el('span', { class: 'stamp-box' }, STATUS_TEXT[status])
        : el('span', { class: `goal-status${late ? ' stamp' : ' is-muted'}` }, STATUS_TEXT[status] || status)
    )
  );

  const tabs = ui.segmented({
    options: TABS,
    value: tab,
    label: 'Secciones de la meta',
    onChange: (value) => {
      tab = value;
      tabByGoal.set(goal.id, value);
      showTab();
    },
  });
  tabs.classList.add('ll-tabs');

  const panel = el('div', { class: 'll-panel' });
  const page = el('div', { class: 'page ll-screen goal-screen' }, head, tabs, panel);
  root.replaceChildren(page);
  showTab();
  return fitScreen(page);

  function showTab() {
    panel.replaceChildren(...(tab === 'aportes' ? aportes() : resumen()));
    panel.dataset.tab = tab;
  }

  function line(label, value, cls = '') {
    return el('div', { class: 'row' }, el('span', { class: 'label' }, label), el('strong', { class: `num ${cls}`.trim() }, value));
  }

  /* ---------- Resumen ---------- */

  function resumen() {
    const monthsLeft = plan.monthsLeft(goal, today);
    const required = plan.requiredMonthly(goal, today);
    const strategy = plan.strategy(store.getSettings(), store.getGoals(), today);
    const allocation = strategy.allocations.find((a) => a.goalId === goal.id);
    const suggested = allocation?.suggested ?? 0;
    const projected = allocation?.projectedDate ?? plan.projection(goal, suggested, today);

    let projection;
    if (status === 'completada') projection = '¡Meta cumplida!';
    else if (projected) projection = `Con ${format.money(suggested)}/mes llegas en ${format.monthLabel(projected)}`;
    else projection = 'Sin capacidad de ahorro asignada en el plan';

    return [
      el(
        'div',
        { class: 'll-scroll' },
        el(
          'div',
          { class: 'goal-hero' },
          el('span', { class: 'num goal-pct-big' }, `${percent} %`),
          el('span', { class: 'small' }, `${format.money(saved)} de ${format.money(goal.target)}`)
        ),
        el('span', {
          class: `bar${late ? ' is-late' : ''}`,
          style: `--p:${percent}%`,
          role: 'progressbar',
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(percent),
          'aria-label': `Progreso ${percent} %`,
        }),
        line('Falta', format.money(plan.remaining(goal))),
        line('Mes objetivo', `${format.monthLabel(goal.deadline)} (${monthsLeft} ${monthsLeft === 1 ? 'mes' : 'meses'})`),
        line('Aporte necesario', `${format.money(required)}/mes`),
        line('Sugerido por el plan', `${format.money(suggested)}/mes`),
        el('p', { class: 'small goal-projection' }, projection)
      ),
      el(
        'div',
        { class: 'll-foot' },
        el('button', { class: 'btn btn-stamp', type: 'button', onclick: () => openContribution(false) }, 'Registrar aporte'),
        el('button', { class: 'btn', type: 'button', onclick: () => openContribution(true) }, 'Retirar'),
        el('button', { class: 'btn', type: 'button', onclick: openEdit }, 'Editar meta'),
        el('button', { class: 'btn goal-delete', type: 'button', onclick: removeGoal }, 'Eliminar')
      ),
    ];
  }

  /* ---------- Aportes ---------- */

  function aportes() {
    const items = [...contributionTxs];
    const added = items.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const taken = items.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
    const accounts = new Map(store.getAccounts({ includeArchived: true }).map((a) => [a.id, a]));

    const summary = el(
      'div',
      { class: 'goal-totals small' },
      el('span', null, 'Aportado ', el('strong', { class: 'num' }, format.money(added))),
      el('span', null, 'Retirado ', el('strong', { class: 'num' }, format.money(taken)))
    );

    const list = items.length
      ? el(
          'ul',
          { class: 'goal-history', 'aria-label': 'Aportes y retiros' },
          items.map((tx) =>
            el(
              'li',
              { class: 'goal-history-item' },
              contributionRow(tx, accounts.get(tx.accountId)),
              el(
                'button',
                {
                  class: 'icon-btn goal-remove',
                  type: 'button',
                  'aria-label': `Eliminar movimiento del ${format.dateLabel(tx.date)}`,
                  onclick: () => removeContribution(tx),
                },
                ui.icon('basura', { size: 18 })
              )
            )
          )
        )
      : ui.emptyState({
          icon: 'cerdito',
          title: 'Todavía no hay aportes',
          text: 'Cada aporte sale de una de tus cuentas y suma a esta meta.',
        });

    return [
      summary,
      el('div', { class: 'll-scroll' }, list),
      el(
        'div',
        { class: 'll-foot' },
        el('button', { class: 'btn btn-stamp', type: 'button', onclick: () => openContribution(false) }, '+ Aporte'),
        el('button', { class: 'btn', type: 'button', onclick: () => openContribution(true) }, '− Retiro')
      ),
    ];
  }

  /* Fila vista desde la meta: el aporte suma (+) y el retiro resta (−). Abre el detalle del movimiento. */
  function contributionRow(tx, account) {
    const withdrawal = tx.amount < 0;
    const sub = [format.dateLabel(tx.date), account?.name, tx.note].filter(Boolean).join(' · ');
    return el(
      'a',
      { class: 'tx-row', href: `#/mov/${encodeURIComponent(tx.id)}`, dataset: { id: tx.id } },
      el('span', { class: 'tx-icon' }, ui.icon(withdrawal ? 'menos' : 'cerdito', { size: 22 })),
      el(
        'span',
        { class: 'tx-body' },
        el('span', { class: 'tx-title' }, withdrawal ? 'Retiro' : 'Aporte'),
        el('span', { class: 'tx-sub' }, sub)
      ),
      el(
        'span',
        { class: `tx-amount num${withdrawal ? ' stamp' : ' is-pos'}` },
        `${withdrawal ? '−' : '+'}${format.money(Math.abs(tx.amount))}`
      )
    );
  }

  /* ---------- Acciones ---------- */

  function openContribution(withdrawal) {
    const accounts = store.getAccounts();
    const settings = store.getSettings();
    const fields = [
      { name: 'amount', label: 'Monto (Bs)', type: 'money' },
      { name: 'date', label: 'Fecha', type: 'date', value: today },
    ];
    if (accounts.length) {
      fields.push({
        name: 'accountId',
        label: withdrawal ? 'Vuelve a la cuenta' : 'Sale de la cuenta',
        type: 'select',
        value: settings.defaultAccountId || accounts[0].id,
        options: accounts.map((a) => ({ value: a.id, label: a.name })),
      });
    }
    fields.push({ name: 'note', label: 'Nota (opcional)', type: 'text' });

    ui.openSheet({
      title: withdrawal ? 'Retirar de la meta' : 'Registrar aporte',
      submitLabel: withdrawal ? 'Retirar' : 'Guardar aporte',
      fields,
      onSubmit(values) {
        if (!(values.amount > 0)) return 'El monto debe ser mayor que cero.';
        if (withdrawal && values.amount > saved) {
          return `No puedes retirar más de lo ahorrado (${format.money(saved)}).`;
        }
        try {
          store.addContribution(goal.id, {
            date: values.date,
            amount: withdrawal ? -values.amount : values.amount,
            accountId: values.accountId || undefined,
            note: values.note,
          });
        } catch (error) {
          return error?.message || 'No se pudo guardar.';
        }
        tabByGoal.set(goal.id, 'aportes');
        ui.toast(withdrawal ? 'Retiro registrado.' : 'Aporte registrado.');
        return null;
      },
    });
  }

  function openEdit() {
    ui.openSheet({
      title: 'Editar meta',
      submitLabel: 'Guardar cambios',
      fields: [
        { name: 'name', label: 'Nombre', type: 'text', value: goal.name },
        { name: 'target', label: 'Objetivo (Bs)', type: 'money', value: goal.target },
        { name: 'deadline', label: 'Mes objetivo', type: 'month', value: goal.deadline },
        {
          name: 'priority',
          label: 'Prioridad',
          type: 'select',
          value: goal.priority,
          options: [
            { value: 1, label: 'Alta' },
            { value: 2, label: 'Media' },
            { value: 3, label: 'Baja' },
          ],
        },
      ],
      onSubmit(values) {
        const name = String(values.name || '').trim();
        if (!name) return 'Escribe un nombre para la meta.';
        if (!(values.target > 0)) return 'El objetivo debe ser mayor que cero.';
        try {
          store.updateGoal(goal.id, { name, target: values.target, deadline: values.deadline, priority: Number(values.priority) });
        } catch (error) {
          return error?.message || 'No se pudo guardar.';
        }
        ui.toast('Meta actualizada.');
        return null;
      },
    });
  }

  async function removeGoal() {
    const text = contributionTxs.length
      ? `¿Eliminar la meta «${goal.name}»? Sus ${contributionTxs.length} aportes se borran y el dinero vuelve a tus cuentas.`
      : `¿Eliminar la meta «${goal.name}»?`;
    if (!(await ui.confirmDialog(text))) return;
    tabByGoal.delete(goal.id);
    store.removeGoal(goal.id);
    ui.toast('Meta eliminada.');
    navigate('#/metas');
  }

  async function removeContribution(tx) {
    const what = tx.amount < 0 ? 'el retiro' : 'el aporte';
    const ok = await ui.confirmDialog(`¿Eliminar ${what} de ${format.money(Math.abs(tx.amount))} del ${format.dateLabel(tx.date)}?`);
    if (!ok) return;
    store.removeContribution(goal.id, tx.id);
    ui.toast('Movimiento eliminado.');
  }
}

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.goal-back { display: inline-block; margin-bottom: 6px; font-size: .92rem; }
.goal-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goal-screen .goal-status { flex: 0 0 auto; font-family: var(--font-num); font-size: .66rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
.goal-screen .goal-status.is-muted { color: var(--ink-soft); font-weight: 400; }
.goal-hero { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.goal-pct-big { font-size: 2.3rem; font-weight: 700; line-height: 1.1; }
.goal-projection { margin: 10px 0 0 !important; }
.goal-delete { color: var(--stamp); border-color: var(--stamp); }
.goal-totals { display: flex; flex: 0 0 auto; justify-content: space-between; gap: 12px; padding-bottom: 8px; color: var(--ink-soft); }
.goal-totals strong { color: var(--ink); }
.goal-history-item { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--rule); }
.goal-history-item .tx-row { flex: 1 1 auto; min-width: 0; border-bottom: 0; }
.goal-remove { color: var(--ink-soft); }
`;
  document.head.appendChild(style);
}
