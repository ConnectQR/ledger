/* Little Ledger — detalle de una meta (#/meta/<id>).
 *
 * Pestañas Resumen | Movimientos en una pantalla fija.
 * - Meta enlazada a una cuenta: «Aportar» y «Reponer» crean una transferencia
 *   hacia la cuenta de la meta marcada con purpose 'aporte' o 'reposicion';
 *   «Gasté de esta meta» abre Anotar gasto con esa cuenta. Movimientos muestra
 *   los de la cuenta, marcados como aporte, reposición o salida.
 * - Meta antigua sin cuenta: invita a «Enlazar con una cuenta» y sigue
 *   admitiendo aportes kind 'contribution' (como hasta ahora).
 */

import { ensureScreenStyles, fitScreen } from './plan.js';
import { bs, goalFormFields, readGoalForm } from './goals.js';

const STYLE_ID = 'll-goal-view-style';

const TABS = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'movimientos', label: 'Movimientos' },
];

/* Pestaña elegida por meta: sobrevive al re-render que sigue a cada cambio del store. */
const tabByGoal = new Map();

const KIND_TEXT = { aporte: 'Aporte', reposicion: 'Reposición', entrada: 'Entrada', salida: 'Salida' };

export function render(root, ctx) {
  ensureScreenStyles();
  ensureStyles();

  const { store, plan, format, ui, navigate, params, query } = ctx;
  const { el } = ui;
  const today = format.today();
  const goal = store.getGoalStats(params.id, today);

  if (!goal) {
    root.replaceChildren(
      el(
        'div',
        { class: 'page' },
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

  if (query && TABS.some((t) => t.value === query.tab)) tabByGoal.set(goal.id, query.tab);
  if (query?.tab === 'aportes') tabByGoal.set(goal.id, 'movimientos');
  let tab = tabByGoal.get(goal.id) || 'resumen';

  const s = goal.stats;
  const settings = store.getSettings();
  const percent = Math.round(s.progreso * 100);
  const late = s.aTiempo === false;
  const account = goal.account;

  const head = el(
    'header',
    { class: 'll-screen-head' },
    el(
      'div',
      { class: 'll-head-row' },
      el('h1', { class: 'goal-title' }, goal.name),
      s.completada
        ? el('span', { class: 'stamp-box' }, 'Completada')
        : el('span', { class: 'goal-account small' }, account ? account.name : 'Sin cuenta')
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
    panel.replaceChildren(...(tab === 'movimientos' ? movimientos() : resumen()));
    panel.dataset.tab = tab;
  }

  function line(label, value, cls = '') {
    return el('div', { class: 'row' }, el('span', { class: 'label' }, label), el('strong', { class: `num ${cls}`.trim() }, value));
  }

  /* ---------- Resumen ---------- */

  function origin() {
    if (goal.mode === 'fixed') return 'monto fijo';
    const share = Math.round(goal.share);
    return `${share} % de tu ahorro de ${bs(format, plan.savingsCapacity(settings))}`;
  }

  function arrival() {
    if (s.completada) return '¡Meta cumplida!';
    if (!s.fechaEstimada) return 'Sin aporte mensual: no hay fecha estimada.';
    const n = s.mesesRestantes;
    return `Llegas en ${format.monthLabel(s.fechaEstimada)} (${n} ${n === 1 ? 'mes' : 'meses'}).`;
  }

  function onTime() {
    if (!goal.deadline || s.completada) return null;
    const label = format.monthLabel(goal.deadline);
    if (s.aTiempo) return el('p', { class: 'small goal-ontime' }, `Llegas a tiempo para ${label}.`);
    return el(
      'p',
      { class: 'small goal-ontime stamp' },
      `No llegas a ${label}: harían falta ${bs(format, s.necesarioAlMes)}/mes.`
    );
  }

  function resumen() {
    const facts = el(
      'div',
      { class: 'll-scroll' },
      el(
        'div',
        { class: 'goal-hero' },
        el('span', { class: 'num goal-pct-big' }, `${percent} %`),
        el('span', { class: 'small' }, `${bs(format, s.saldo)} de ${bs(format, goal.target)}`)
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
      el('div', { class: 'row' }, el('span', { class: 'label' }, 'Aporte mensual'), el('span', { class: 'goal-monthly' }, el('strong', { class: 'num' }, `${bs(format, s.aporteMensual)}/mes`), el('span', { class: 'small' }, origin()))),
      line('Aportado', bs(format, s.aportado)),
      line('Sacado', bs(format, s.sacado)),
      s.linked ? line('Repuesto', bs(format, s.repuesto)) : null,
      s.debesReponer > 0
        ? el('div', { class: 'row goal-owe-row' }, el('span', { class: 'label' }, 'Debes reponer'), el('span', { class: 'stamp-box' }, bs(format, s.debesReponer)))
        : null,
      el('p', { class: 'goal-arrival' }, arrival()),
      onTime(),
      !s.linked
        ? el('p', { class: 'small goal-link-hint' }, 'Enlaza la meta con una cuenta para ver cuánto sacaste y cuánto debes reponer.')
        : null
    );

    const buttons = [];
    if (s.linked) {
      buttons.push(el('button', { class: `btn btn-stamp${s.debesReponer > 0 ? '' : ' ll-wide'}`, type: 'button', 'data-action': 'aportar', onclick: () => openTransfer('aporte') }, `Aportar ${bs(format, s.aporteMensual || 0)}`));
      if (s.debesReponer > 0) {
        buttons.push(el('button', { class: 'btn btn-stamp', type: 'button', 'data-action': 'reponer', onclick: () => openTransfer('reposicion') }, `Reponer ${bs(format, s.debesReponer)}`));
      }
      buttons.push(el('button', { class: 'btn ll-wide', type: 'button', 'data-action': 'gaste', onclick: spent }, 'Gasté de esta meta'));
    } else {
      buttons.push(el('button', { class: 'btn btn-stamp', type: 'button', 'data-action': 'enlazar', onclick: openLink }, 'Enlazar con una cuenta'));
      buttons.push(el('button', { class: 'btn', type: 'button', 'data-action': 'aportar', onclick: openContribution }, 'Registrar aporte'));
    }
    buttons.push(el('button', { class: 'btn', type: 'button', 'data-action': 'editar', onclick: openEdit }, 'Editar'));
    buttons.push(el('button', { class: 'btn goal-delete', type: 'button', 'data-action': 'eliminar', onclick: removeGoal }, 'Eliminar'));

    return [facts, el('div', { class: 'll-foot goal-foot' }, buttons)];
  }

  /* ---------- Movimientos ---------- */

  function movimientos() {
    const accounts = new Map(store.getAccounts({ includeArchived: true }).map((a) => [a.id, a]));
    let rows;
    if (account) {
      rows = store
        .getTransactions({ accountId: account.id })
        .map((tx) => ({ tx, kind: plan.goalMovementKind(tx, account.id) }))
        .filter((r) => r.kind);
    } else {
      rows = store
        .getTransactions({ kind: 'contribution', goalId: goal.id })
        .map((tx) => ({ tx, kind: tx.amount < 0 ? 'salida' : 'aporte' }));
    }

    const summary = el(
      'div',
      { class: 'goal-totals small' },
      el('span', null, 'Aportado ', el('strong', { class: 'num' }, bs(format, s.aportado))),
      el('span', null, 'Sacado ', el('strong', { class: 'num' }, bs(format, s.sacado))),
      s.linked ? el('span', null, 'Repuesto ', el('strong', { class: 'num' }, bs(format, s.repuesto))) : null
    );

    const list = rows.length
      ? el('ul', { class: 'goal-history', 'aria-label': 'Movimientos de la meta' }, rows.map((r) => el('li', null, movementRow(r, accounts))))
      : ui.emptyState({
          icon: 'cerdito',
          title: 'Todavía no hay movimientos',
          text: account ? `Lo que entra y sale de «${account.name}» aparece aquí.` : 'Cada aporte sale de una de tus cuentas y suma a esta meta.',
        });

    return [summary, el('div', { class: 'll-scroll' }, list)];
  }

  function movementRow({ tx, kind }, accounts) {
    const out = kind === 'salida';
    const other =
      tx.kind === 'transfer'
        ? accounts.get(out ? tx.toAccountId : tx.accountId)?.name
        : tx.kind === 'expense'
          ? store.getCategory(tx.categoryId)?.name
          : tx.kind === 'contribution' && !account
            ? accounts.get(tx.accountId)?.name
            : null;
    const sub = [format.dateLabel(tx.date), other, tx.note].filter(Boolean).join(' · ');
    const icon = out ? 'menos' : kind === 'reposicion' ? 'mas' : 'cerdito';
    return el(
      'a',
      { class: 'tx-row', href: `#/mov/${encodeURIComponent(tx.id)}`, dataset: { id: tx.id, kind } },
      el('span', { class: 'tx-icon' }, ui.icon(icon, { size: 22 })),
      el('span', { class: 'tx-body' }, el('span', { class: 'tx-title' }, KIND_TEXT[kind]), el('span', { class: 'tx-sub' }, sub)),
      el('span', { class: `tx-amount num${out ? ' stamp' : ' is-pos'}` }, `${out ? '−' : '+'}${bs(format, Math.abs(tx.amount))}`)
    );
  }

  /* ---------- Acciones ---------- */

  function sourceAccounts() {
    return store.getAccounts().filter((a) => a.id !== account?.id);
  }

  function openTransfer(purpose) {
    const sources = sourceAccounts();
    if (!sources.length) {
      ui.toast('Necesitas otra cuenta desde la que mover el dinero.');
      return;
    }
    const reposicion = purpose === 'reposicion';
    const preferred = sources.some((a) => a.id === settings.defaultAccountId) ? settings.defaultAccountId : sources[0].id;
    ui.openSheet({
      title: reposicion ? `Reponer en «${goal.name}»` : `Aportar a «${goal.name}»`,
      submitLabel: reposicion ? 'Reponer' : 'Aportar',
      fields: [
        { name: 'amount', label: 'Monto (Bs)', type: 'money', value: reposicion ? s.debesReponer : s.aporteMensual || undefined },
        { name: 'from', label: 'Sale de la cuenta', type: 'select', value: preferred, options: sources.map((a) => ({ value: a.id, label: a.name })) },
        { name: 'date', label: 'Fecha', type: 'date', value: today },
      ],
      onSubmit(v) {
        if (!(v.amount > 0)) return 'El monto debe ser mayor que cero.';
        try {
          store.addTransaction({ kind: 'transfer', amount: v.amount, accountId: v.from, toAccountId: account.id, date: v.date, purpose, note: reposicion ? `Reposición · ${goal.name}` : `Aporte · ${goal.name}` });
        } catch (error) {
          return error?.message || 'No se pudo guardar.';
        }
        ui.toast(reposicion ? 'Reposición registrada.' : 'Aporte registrado.');
        return null;
      },
    });
  }

  function spent() {
    const back = `#/meta/${encodeURIComponent(goal.id)}`;
    navigate(`#/nuevo/gasto?cuenta=${encodeURIComponent(account.id)}&volver=${encodeURIComponent(back)}`);
  }

  function openLink() {
    const accounts = store.getAccounts();
    ui.openSheet({
      title: 'Enlazar con una cuenta',
      submitLabel: 'Enlazar',
      fields: [
        {
          name: 'account',
          label: 'Cuenta de la meta',
          type: 'select',
          value: '__new',
          options: [
            { value: '__new', label: `Crear «Ahorro · ${goal.name}» con ${bs(format, Math.max(0, s.saldo))}` },
            ...accounts.map((a) => ({ value: a.id, label: a.name })),
          ],
        },
      ],
      onSubmit(v) {
        try {
          store.linkGoalAccount(goal.id, v.account === '__new' ? { createAccount: true } : { accountId: v.account });
        } catch (error) {
          return error?.message || 'No se pudo enlazar.';
        }
        ui.toast('Meta enlazada.');
        return null;
      },
    });
  }

  function openContribution() {
    const accounts = store.getAccounts();
    ui.openSheet({
      title: 'Registrar aporte',
      submitLabel: 'Guardar aporte',
      fields: [
        { name: 'amount', label: 'Monto (Bs)', type: 'money', value: s.aporteMensual || undefined },
        { name: 'accountId', label: 'Sale de la cuenta', type: 'select', value: settings.defaultAccountId, options: accounts.map((a) => ({ value: a.id, label: a.name })) },
        { name: 'date', label: 'Fecha', type: 'date', value: today },
      ],
      onSubmit(v) {
        if (!(v.amount > 0)) return 'El monto debe ser mayor que cero.';
        try {
          store.addContribution(goal.id, { date: v.date, amount: v.amount, accountId: v.accountId || undefined });
        } catch (error) {
          return error?.message || 'No se pudo guardar.';
        }
        ui.toast('Aporte registrado.');
        return null;
      },
    });
  }

  function openEdit() {
    const accounts = store.getAccounts({ includeArchived: true }).filter((a) => !a.archived || a.id === goal.accountId);
    ui.openSheet({
      title: 'Editar meta',
      submitLabel: 'Guardar cambios',
      fields: [
        { name: 'name', label: 'Nombre', type: 'text', value: goal.name },
        { name: 'target', label: 'Objetivo (Bs)', type: 'money', value: goal.target },
        {
          name: 'account',
          label: 'Cuenta de la meta',
          type: 'select',
          value: goal.accountId ?? '',
          options: [{ value: '', label: 'Sin cuenta' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))],
        },
        ...goalFormFields(ctx, goal),
      ],
      onSubmit(v) {
        const name = String(v.name || '').trim();
        if (!name) return 'Escribe un nombre para la meta.';
        if (!(v.target > 0)) return 'El objetivo debe ser mayor que cero.';
        const form = readGoalForm(ctx, v);
        if (!form.ok) return form.error;
        try {
          store.updateGoal(goal.id, { name, target: v.target, accountId: v.account || null, ...form.data });
          if (form.equal) store.splitGoalsEqually();
        } catch (error) {
          return error?.message || 'No se pudo guardar.';
        }
        ui.toast('Meta actualizada.');
        return null;
      },
    });
  }

  async function removeGoal() {
    const contributions = store.getTransactions({ kind: 'contribution', goalId: goal.id }).length;
    let text = `¿Eliminar la meta «${goal.name}»?`;
    if (contributions) text += ` Sus ${contributions} aportes antiguos se borran y el dinero vuelve a tus cuentas.`;
    if (account) text += ` La cuenta «${account.name}» y sus movimientos se conservan.`;
    if (!(await ui.confirmDialog(text))) return;
    tabByGoal.delete(goal.id);
    store.removeGoal(goal.id);
    ui.toast('Meta eliminada.');
    navigate('#/metas');
  }
}

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.goal-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goal-account { flex: 0 1 auto; min-width: 0; overflow: hidden; color: var(--ink-soft); text-overflow: ellipsis; white-space: nowrap; }
.goal-hero { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.goal-pct-big { font-size: 2.3rem; font-weight: 700; line-height: 1.1; }
.goal-monthly { display: flex; flex-direction: column; align-items: flex-end; text-align: right; }
.goal-monthly .small { color: var(--ink-soft); }
.goal-owe-row .stamp-box { margin: 0; }
.goal-arrival { margin: 10px 0 0 !important; font-weight: 600; }
.goal-ontime { margin: 4px 0 0 !important; }
.goal-ontime.stamp { font-weight: 700; }
.goal-link-hint { margin: 8px 0 0 !important; color: var(--ink-soft); }
.goal-foot .btn { min-height: 46px; }
.goal-delete { color: var(--stamp); border-color: var(--stamp); }
.goal-totals { display: flex; flex: 0 0 auto; justify-content: space-between; gap: 12px; padding-bottom: 8px; color: var(--ink-soft); }
.goal-totals strong { color: var(--ink); }
`;
  document.head.appendChild(style);
}
