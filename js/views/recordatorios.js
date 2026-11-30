/* Little Ledger — Recordatorios (#/recordatorios): todavía no disponible.
 * Una PWA sin servidor no puede enviar notificaciones fiables al iPhone. */

export function render(root, ctx) {
  const { ui } = ctx;

  root.replaceChildren(
    ui.el(
      'div',
      { class: 'page' },
      ui.el('h1', null, 'Recordatorios'),
      ui.emptyState({
        icon: 'campana',
        title: 'Próximamente',
        text: 'Pronto podrás pedir que la app te recuerde anotar tus gastos. Mientras tanto, los pagos habituales se anotan solos.',
        action: ui.el(
          'span',
          { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' } },
          ui.el('a', { class: 'btn', href: '#/habituales' }, 'Pagos habituales'),
          ui.el('button', { class: 'btn', type: 'button', onclick: () => (ctx.back ? ctx.back() : ctx.navigate('#/mas')) }, '‹ Más')
        ),
      })
    )
  );
}
