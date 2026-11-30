/* Little Ledger — vista Metas (#/metas).
 *
 * Pantalla fija: cabecera con el total ahorrado, lista de metas que se desplaza
 * dentro de su zona y botón «Nueva meta» abajo. Lo ahorrado de cada meta sale
 * de las transacciones kind 'contribution'. Tocar una meta abre #/meta/<id>.
 */

import { ensureScreenStyles, fitScreen, openNewGoal } from './plan.js';

const STYLE_ID = 'll-goals-view-style';

const STATUS_TEXT = {
  completada: 'Completada',
  atrasada: 'Atrasada',
  vencida: 'Vencida',
  'en camino': 'En camino',
};

export function render(root, ctx) {
  ensureScreenStyles();
  ensureStyles();

  const { store, plan, format, ui } = ctx;
  const { el } = ui;
  const today = format.today();
  const goals = plan.withContributions(store.getGoals(), store.getTransactions({ kind: 'contribution' }));

  const savedTotal = goals.reduce((sum, goal) => sum + plan.saved(goal), 0);
  const targetTotal = goals.reduce((sum, goal) => sum + goal.target, 0);

  const head = el(
    'header',
    { class: 'll-screen-head goals-head' },
    el(
      'div',
      { class: 'll-head-row' },
      el('h1', null, 'Metas'),
      goals.length ? el('span', { class: 'label' }, `${goals.length} ${goals.length === 1 ? 'meta' : 'metas'}`) : null
    ),
    goals.length
      ? el(
          'p',
          { class: 'goals-summary small' },
          'Ahorrado ',
          el('span', { class: 'num' }, format.money(savedTotal)),
          ' de ',
          el('span', { class: 'num' }, format.money(targetTotal))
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
          text: 'Crea la primera: en qué quieres ahorrar, cuánto necesitas y para cuándo.',
        })
      );

  const foot = el(
    'div',
    { class: 'll-foot' },
    el('button', { class: 'btn btn-stamp ll-wide', type: 'button', onclick: () => openNewGoal(ctx) }, 'Nueva meta')
  );

  const page = el('div', { class: 'page ll-screen goals-screen' }, head, body, foot);
  root.replaceChildren(page);
  return fitScreen(page);

  function goalCard(goal) {
    const state = plan.status(goal, today);
    const percent = Math.round(plan.progress(goal) * 100);
    const monthly = plan.requiredMonthly(goal, today);
    return el(
      'a',
      { class: 'goal-card', href: `#/meta/${encodeURIComponent(goal.id)}`, 'aria-label': `Ver detalle de ${goal.name}` },
      el('div', { class: 'goal-card-head' }, el('span', { class: 'goal-name' }, goal.name), statusBadge(state)),
      el(
        'div',
        { class: 'goal-progress' },
        el('span', {
          class: 'bar',
          style: `--p:${percent}%`,
          'data-status': state,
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
        el('span', { class: 'num' }, `${format.money(plan.saved(goal))} / ${format.money(goal.target)}`),
        el(
          'span',
          null,
          state === 'completada' ? format.monthLabel(goal.deadline) : `${format.money(monthly)}/mes · ${format.monthLabel(goal.deadline)}`
        )
      )
    );
  }

  function statusBadge(state) {
    const text = STATUS_TEXT[state] || STATUS_TEXT['en camino'];
    if (state === 'completada') return el('span', { class: 'stamp-box' }, text);
    const late = state === 'atrasada' || state === 'vencida';
    return el('span', { class: `goal-status${late ? ' stamp' : ' is-muted'}` }, text);
  }
}

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.goals-summary { margin: 4px 0 10px !important; color: var(--ink-soft); }
.goals-list { border-top: 1px solid var(--rule); }
.goal-card { display: block; padding: 12px 2px 10px; border-bottom: 1px solid var(--rule); color: var(--ink); text-decoration: none; -webkit-tap-highlight-color: transparent; }
.goal-card:active { background: var(--paper-2); }
.goal-card-head { display: flex; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
.goal-name { min-width: 0; overflow: hidden; font-size: 1.05rem; font-weight: 600; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.goal-status { flex: 0 0 auto; font-family: var(--font-num); font-size: .66rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
.goal-status.is-muted { color: var(--ink-soft); font-weight: 400; }
.goal-progress { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px; margin-top: 2px; }
.goal-progress .bar { margin: 0; }
.goal-pct { color: var(--ink-soft); font-size: .82rem; }
.goal-facts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; margin-top: 4px; }
`;
  document.head.appendChild(style);
}
