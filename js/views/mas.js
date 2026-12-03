/* Little Ledger — menú «Más» (#/mas): lista de secciones secundarias. */

const SECTIONS = [
  { href: '#/cuentas', icon: 'wallet', title: 'Cuentas', hint: 'Saldos, transferencias y ajustes' },
  { href: '#/graficos', icon: 'grafico', title: 'Gráficos', hint: 'Ingresos, gastos y resultado' },
  { href: '#/categorias', icon: 'tag', title: 'Categorías', hint: 'Íconos, colores y grupos' },
  { href: '#/habituales', icon: 'repetir', title: 'Pagos habituales', hint: 'Se anotan solos en su fecha' },
  { href: '#/recordatorios', icon: 'campana', title: 'Recordatorios', hint: 'Avisos para anotar', soon: true },
  { href: '#/clasificar', icon: 'tag', title: 'Por clasificar', hint: 'Movimientos del banco sin categoría' },
  { href: '#/importar', icon: 'subir', title: 'Importar', hint: 'Excel de Gestor de gastos o una copia' },
  { href: '#/ajustes', icon: 'ajuste', title: 'Ajustes', hint: 'Tema, preferencias, PIN y datos' },
];

export function render(root, ctx) {
  const { ui } = ctx;

  const items = SECTIONS.map((section) =>
    ui.el(
      'li',
      null,
      ui.el(
        'a',
        { class: `menu-item${section.soon ? ' is-soon' : ''}`, href: section.href },
        ui.el('span', { class: 'menu-item-icon' }, ui.icon(section.icon, { size: 22 })),
        ui.el(
          'span',
          { class: 'menu-item-text' },
          ui.el(
            'span',
            { class: 'menu-item-title' },
            section.title,
            section.soon ? ui.el('span', { class: 'soon-badge' }, 'Próximamente') : null
          ),
          ui.el('span', { class: 'menu-item-hint' }, section.hint)
        ),
        ui.el('span', { class: 'menu-item-chev' }, ui.icon('derecha', { size: 18 }))
      )
    )
  );

  root.replaceChildren(
    ui.el(
      'div',
      { class: 'page' },
      ui.el('h1', null, 'Más'),
      ui.el('ul', { class: 'menu-list' }, items)
    )
  );
}
