/* Little Ledger — vista Metas (#/metas).
 *
 * Pantalla fija: cabecera con el ahorro mensual y el reparto, lista de metas que
 * se desplaza dentro de su zona y «+ Nueva meta» abajo. Cada meta vive en una
 * cuenta (enlazada) y recibe una parte del ahorro mensual del Plan; las metas
 * antiguas sin cuenta invitan a enlazarse. Aquí no hay sugerencias automáticas.
 *
 * Exporta también los ayudantes que usan goal.js y plan.js:
 *   bs(cents)            importe sin «,00» cuando es entero («Bs 180»)
 *   openNewGoal(ctx)     hoja «Nueva meta»
 *   goalFormFields(...)  campos de aporte y fecha límite (nueva meta y editar)
 *   readGoalForm(...)    valida esos campos y devuelve { mode, share, monthlyFixed, deadline }
 */

import { ensureScreenStyles, fitScreen } from './plan.js';

const STYLE_ID = 'll-goals-view-style';

export function bs(format, cents) {
  return format.money(cents).replace(/,00$/, '');
}

export function render(root, ctx) {
  ensureScreenStyles();
  ensureStyles();

  const { store, plan, format, ui } = ctx;
  const { el } = ui;
  const today = format.today();
  const settings = store.getSettings();
  const goals = store.getGoalsStats(today);
  const capacity = plan.savingsCapacity(settings);
  const total = plan.sharesTotal(goals);
  const hasShare = goals.some((g) => g.mode !== 'fixed');
  const ok = !hasShare || plan.sharesOk(goals);
  const monthName = format.monthLabel(today.slice(0, 7)).split(' ')[0];

  const head = el(
    'header',
    { class: 'll-screen-head goals-head' },
    el(
      'div',
      { class: 'll-head-row' },
      el('h1', null, 'Metas'),
      goals.length ? el('span', { class: 'label' }, `${goals.length} ${goals.length === 1 ? 'meta' : 'metas'}`) : null
    ),
    el(
      'p',
      { class: 'goals-summary' },
      'Ahorras ',
      el('strong', { class: 'num' }, `${bs(format, capacity)}/mes`),
      el('span', { class: 'small' }, ` (${settings.split.savings} % de ${bs(format, settings.salary)})`)
    ),
    goals.length
      ? el(
          'div',
          { class: 'goals-split' },
          el(
            'span',
            { class: `small${ok ? '' : ' stamp'}`, 'data-ok': String(ok) },
            hasShare ? `Repartido: ${pct(total)}${ok ? '' : ' · debe sumar 100 %'}` : 'Todas con monto fijo'
          ),
          el('button', { class: 'btn goals-equal', type: 'button', onclick: splitEqually }, 'Repartir igual')
        )
      : null
  );

  const body = goals.length
    ? el(
        'div',
        { class: 'll-scroll goals-scroll' },
        el('ul', { class: 'goals-list', 'aria-label': 'Tus metas de ahorro' }, goals.map((g) => el('li', null, goalCard(g))))
      )
    : el(
        'div',
        { class: 'll-scroll' },
        ui.emptyState({
          icon: 'meta',
          title: 'Todavía no tienes metas',
          text: 'Crea la primera: en qué quieres ahorrar y cuánto necesitas. Cada mes le toca una parte de tu ahorro.',
        })
      );

  const foot = el(
    'div',
    { class: 'll-foot' },
    el('button', { class: 'btn btn-stamp ll-wide', type: 'button', onclick: () => openNewGoal(ctx) }, '+ Nueva meta')
  );

  const page = el('div', { class: 'page ll-screen goals-screen' }, head, body, foot);
  root.replaceChildren(page);
  return fitScreen(page);

  function splitEqually() {
    store.splitGoalsEqually();
    ui.toast('Ahorro repartido en partes iguales.');
  }

  function goalCard(goal) {
    const s = goal.stats;
    const percent = Math.round(s.progreso * 100);
    const late = s.aTiempo === false;
    return el(
      'a',
      { class: 'goal-card', href: `#/meta/${encodeURIComponent(goal.id)}`, 'aria-label': `Ver detalle de ${goal.name}`, dataset: { id: goal.id } },
      el(
        'div',
        { class: 'goal-card-head' },
        el('span', { class: 'goal-name' }, goal.name),
        s.completada ? el('span', { class: 'stamp-box' }, 'Completada') : el('strong', { class: 'num goal-monthly' }, `${bs(format, s.aporteMensual)}/mes`)
      ),
      el(
        'div',
        { class: 'goal-progress' },
        el('span', {
          class: `bar${late ? ' is-late' : ''}`,
          style: `--p:${percent}%`,
          role: 'progressbar',
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(percent),
          'aria-label': `Progreso de ${goal.name}`,
        }),
        el('span', { class: 'goal-pct num' }, `${percent} %`)
      ),
      el(
        'div',
        { class: 'goal-facts small' },
        el('span', { class: 'num' }, `${bs(format, s.saldo)} de ${bs(format, goal.target)}`),
        el('span', null, arrival(s))
      ),
      badges(goal)
    );
  }

  function arrival(s) {
    if (s.completada) return '¡Meta cumplida!';
    if (!s.fechaEstimada) return 'Sin aporte mensual';
    const n = s.mesesRestantes;
    return el('span', null, 'Llegas en ', el('strong', null, format.monthLabel(s.fechaEstimada)), ` (${n} ${n === 1 ? 'mes' : 'meses'})`);
  }

  function badges(goal) {
    const s = goal.stats;
    const items = [];
    if (s.debesReponer > 0) items.push(el('span', { class: 'stamp-box goal-owe' }, `Debes reponer ${bs(format, s.debesReponer)}`));
    if (!s.completada && !s.aporteDelMesHecho && s.aporteMensual > 0) {
      items.push(el('span', { class: 'chip goal-chip' }, `Aporte de ${monthName} pendiente`));
    }
    if (!s.linked) items.push(el('span', { class: 'chip goal-chip' }, 'Enlazar con una cuenta'));
    if (s.aTiempo === false) items.push(el('span', { class: 'goal-late small stamp' }, `No llega a ${format.monthLabel(goal.deadline)}`));
    return items.length ? el('div', { class: 'goal-badges' }, items) : null;
  }
}

function pct(value) {
  const rounded = Math.round(value * 10) / 10;
  return `${String(rounded).replace('.', ',')} %`;
}

/* ---------- Formulario de meta (compartido con goal.js) ---------- */

const MODES = [
  { value: 'equal', label: 'Parte igual del ahorro' },
  { value: 'share', label: '% del ahorro' },
  { value: 'fixed', label: 'Monto fijo al mes' },
];

export function goalFormFields(ctx, goal = null) {
  const { format } = ctx;
  const cur = format.currentMonth();
  const months = [{ value: '', label: 'Sin fecha límite' }];
  for (let i = 1; i <= 60; i += 1) {
    const m = format.addMonths(cur, i);
    months.push({ value: m, label: format.monthLabel(m) });
  }
  if (goal?.deadline && !months.some((m) => m.value === goal.deadline)) {
    months.splice(1, 0, { value: goal.deadline, label: format.monthLabel(goal.deadline) });
  }
  const mode = !goal ? 'equal' : goal.mode === 'fixed' ? 'fixed' : 'share';
  let amount = '';
  if (goal?.mode === 'fixed') amount = (goal.monthlyFixed / 100).toFixed(2).replace('.', ',');
  else if (goal) amount = String(Math.round(goal.share * 100) / 100).replace('.', ',');
  return [
    { name: 'mode', label: 'Aporte mensual', type: 'select', value: mode, options: MODES },
    { name: 'amount', label: '% o Bs al mes (si no es parte igual)', type: 'text', value: amount },
    { name: 'deadline', label: 'Fecha límite (opcional)', type: 'select', value: goal?.deadline ?? '', options: months },
  ];
}

// Devuelve { ok, error?, data: { mode, share?, monthlyFixed?, deadline } }.
export function readGoalForm(ctx, v) {
  const { format } = ctx;
  const deadline = v.deadline ? v.deadline : null;
  if (v.mode === 'equal') return { ok: true, equal: true, data: { mode: 'share', deadline } };
  const text = String(v.amount || '').trim();
  if (v.mode === 'fixed') {
    const cents = format.parseAmount(text);
    if (!Number.isFinite(cents) || cents <= 0) return { ok: false, error: 'Escribe el monto fijo al mes, por ejemplo 180.' };
    return { ok: true, data: { mode: 'fixed', monthlyFixed: cents, deadline } };
  }
  const share = Number(text.replace('%', '').replace(',', '.'));
  if (!text || !Number.isFinite(share) || share < 0 || share > 100) return { ok: false, error: 'Escribe un porcentaje de 0 a 100.' };
  return { ok: true, data: { mode: 'share', share, deadline } };
}

/* Hoja «Nueva meta»: nombre, objetivo, cuenta (por defecto crear una nueva), aporte y fecha límite. */
export function openNewGoal(ctx) {
  const { store, ui } = ctx;
  const accounts = store.getAccounts();
  ui.openSheet({
    title: 'Nueva meta',
    submitLabel: 'Crear meta',
    fields: [
      { name: 'name', label: 'Nombre', type: 'text', value: '' },
      { name: 'target', label: 'Objetivo (Bs)', type: 'money' },
      {
        name: 'account',
        label: 'Dónde guardas el dinero',
        type: 'select',
        value: '__new',
        options: [{ value: '__new', label: 'Crear cuenta nueva «Ahorro · …»' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))],
      },
      ...goalFormFields(ctx),
    ],
    onSubmit(v) {
      const name = String(v.name || '').trim();
      if (!name) return 'Escribe un nombre para la meta.';
      if (!(v.target > 0)) return 'El objetivo debe ser mayor que cero.';
      const form = readGoalForm(ctx, v);
      if (!form.ok) return form.error;
      try {
        store.addGoal({
          name,
          target: v.target,
          ...form.data,
          ...(v.account === '__new' ? { createAccount: true } : { accountId: v.account }),
        });
      } catch (error) {
        return error?.message || 'No se pudo crear la meta.';
      }
      ui.toast(`Meta «${name}» creada.`);
      return null;
    },
  });
}

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.goals-summary { margin: 4px 0 2px !important; }
.goals-summary strong { font-size: 1.15rem; }
.goals-summary .small { color: var(--ink-soft); }
.goals-split { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 2px 0 10px; }
.goals-split .stamp { font-weight: 700; }
.goals-equal { min-height: 36px; padding: 4px 12px; font-size: .85rem; }
.goals-list { border-top: 1px solid var(--rule); }
.goal-card { display: block; padding: 12px 10px 10px 2px;border-bottom: 1px solid var(--rule); color: var(--ink); text-decoration: none; -webkit-tap-highlight-color: transparent; }
.goal-card:active { background: var(--paper-2); }
.goal-card-head { display: flex; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
.goal-name { min-width: 0; overflow: hidden; font-size: 1.05rem; font-weight: 600; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.goal-monthly { flex: 0 0 auto; font-size: .95rem; }
.goal-progress { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px; margin-top: 2px; }
.goal-progress .bar { margin: 0; }
.goal-pct { color: var(--ink-soft); font-size: .82rem; }
.goal-facts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; margin-top: 4px; }
.goal-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
.goal-badges .stamp-box { margin: 0; font-size: .7rem; }
.goal-chip { min-height: 0; padding: 3px 9px; font-size: .74rem; pointer-events: none; }
.goal-late { font-weight: 700; }
`;
  document.head.appendChild(style);
}
