/* Little Ledger — set propio de íconos de línea (24×24, trazo 1,75, puntas redondas).
 *
 *   icon(name, { size = 24, color = 'currentColor', title, strokeWidth }) → SVGElement
 *   has(name)              → boolean (acepta alias y tildes: 'corazón' = 'corazon')
 *   ICON_NAMES             → todos los nombres
 *   CATEGORY_ICONS         → los pensados para categorías y cuentas (para iconPicker)
 *
 * Los íconos se construyen con createElementNS: sin innerHTML. Un nombre
 * desconocido dibuja 'dots', así una categoría con un ícono viejo nunca rompe.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/* Cada ícono es una lista de formas: [etiqueta, atributos]. */
const P = (d) => ['path', { d }];
const C = (cx, cy, r) => ['circle', { cx, cy, r }];
const R = (x, y, width, height, rx = 0) => ['rect', { x, y, width, height, rx }];
const E = (cx, cy, rx, ry) => ['ellipse', { cx, cy, rx, ry }];

const ICONS = {
  /* ---------- Categorías: gasto ---------- */
  comida: [P('M6 3v7'), P('M4 3v5a2 2 0 0 0 4 0V3'), P('M6 10v11'), P('M17 21V3c-2 1.5-3 4-3 7.5h3')],
  cafe: [P('M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z'), P('M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16'), P('M8 3.5v2.5M12 3.5v2.5')],
  pan: [P('M5 11a4 4 0 0 1 3-6.5h8A4 4 0 0 1 19 11v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z'), P('M9 9v2M15 9v2')],
  carrito: [P('M3 4h2l2.4 10.5h10.6L20 7H6.2'), C(9, 19, 1.5), C(17, 19, 1.5)],
  bus: [R(5, 3, 14, 14, 2), P('M5 10h14'), C(8.5, 13.5, 0.9), C(15.5, 13.5, 0.9), P('M7.5 17v3M16.5 17v3')],
  auto: [P('M3 16v-3l2.2-5.2A1.5 1.5 0 0 1 6.6 7h10.8a1.5 1.5 0 0 1 1.4.8L21 13v3h-2'), P('M3 16h2M9 16h6'), P('M3.5 12.5h17'), C(7, 16.5, 2), C(17, 16.5, 2)],
  gasolina: [P('M4 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15'), P('M3 20h12'), P('M7 8h4'), P('M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8.5L18 5.5')],
  avion: [P('M3 13.5l7-2.5V5a2 2 0 0 1 4 0v6l7 2.5v2l-7-1.5v4l2 1.5v1.5l-4-1-4 1V19.5l2-1.5v-4L3 15.5z')],
  viaje: [R(4, 7, 16, 13, 2), P('M9 7V4.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5V7'), P('M8.5 11v5M15.5 11v5')],
  casa: [P('M4 11l8-7 8 7'), P('M6 9.5V20h12V9.5'), P('M10 20v-5h4v5')],
  luz: [P('M9 18h6M10 21h4'), P('M12 3a6 6 0 0 0-3.5 10.9c.4.3.5.7.5 1.1V16h6v-1c0-.4.2-.8.5-1.1A6 6 0 0 0 12 3z')],
  agua: [P('M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z'), P('M9 14.5a3 3 0 0 0 3 3')],
  wifi: [P('M2.5 9a14 14 0 0 1 19 0'), P('M5.5 12.5a9.5 9.5 0 0 1 13 0'), P('M8.5 16a5 5 0 0 1 7 0'), P('M12 19.5h.01')],
  telefono: [R(7, 3, 10, 18, 2), P('M11 18h2')],
  corazon: [P('M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z')],
  cruz: [P('M9 4h6v5h5v6h-5v5H9v-5H4V9h5z')],
  pastilla: [P('M10.5 3.5a4.95 4.95 0 0 1 7 7l-7 7a4.95 4.95 0 0 1-7-7z'), P('M8.5 8.5l7 7')],
  birrete: [P('M2 9l10-5 10 5-10 5z'), P('M6 11v5c3 2 9 2 12 0v-5'), P('M22 9v6')],
  libro: [P('M4 19.5V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14'), P('M8 7h8')],
  regalo: [R(4, 9, 16, 4, 1), P('M5 13v7h14v-7'), P('M12 9v11'), P('M12 9c-1.5-3-5-3.2-5-1.2S10 9 12 9c2 0 5 .8 5-1.2S13.5 6 12 9z')],
  familia: [C(8, 7.5, 2.5), C(16, 7.5, 2.5), P('M3.5 19a4.5 4.5 0 0 1 9 0'), P('M11.5 19a4.5 4.5 0 0 1 9 0')],
  persona: [C(12, 8, 3.5), P('M5 20a7 7 0 0 1 14 0')],
  bebe: [P('M10 3.5h4l1 3.5H9z'), P('M9 7l-1 3v9a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-9l-1-3'), P('M8 13h3M8 16h3')],
  mascota: [C(6.8, 10, 1.6), C(10, 6, 1.6), C(14, 6, 1.6), C(17.2, 10, 1.6), P('M12 11.5c-2.8 0-5.2 3.6-4.8 5.6s2.6 1.8 4.8 1 4.4 1 4.8-1-2-5.6-4.8-5.6z')],
  pesa: [P('M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12')],
  balon: [C(12, 12, 9), P('M3 12h18M12 3v18'), P('M5.6 5.6c3.5 3.5 3.5 9.3 0 12.8'), P('M18.4 5.6c-3.5 3.5-3.5 9.3 0 12.8')],
  mando: [P('M7 8h10a4 4 0 0 1 4 4v2.5a2.5 2.5 0 0 1-4.5 1.5L15 14H9l-1.5 2A2.5 2.5 0 0 1 3 14.5V12a4 4 0 0 1 4-4z'), P('M8 10.5v3M6.5 12h3'), P('M16 11h.01M17.5 13h.01')],
  musica: [P('M9 18V5l11-2v13'), C(6.5, 18, 2.5), C(17.5, 16, 2.5)],
  entrada: [P('M3 7h18v3.5a1.5 1.5 0 0 0 0 3V17H3v-3.5a1.5 1.5 0 0 0 0-3z'), P('M15 8v1.5M15 11.25v1.5M15 14.5V16')],
  ropa: [P('M8 4l-5 3 2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z')],
  tijera: [C(6, 7, 2.5), C(6, 17, 2.5), P('M8 8.5L20 18M8 15.5L20 6')],
  herramienta: [P('M15 4a5 5 0 0 0-4.6 6.9L4 17.3V20h2.7l6.4-6.4A5 5 0 0 0 20 9l-3 3-3-3 3-3a5 5 0 0 0-2-2z')],
  planta: [P('M5 19c0-8 5-14 14-14 0 9-6 14-14 14z'), P('M5 19l8-8')],
  rutina: [C(12, 12, 9), P('M12 7v5l3 2')],
  mano: [C(15, 6, 3), P('M3 13.5V20'), P('M3 14h3l3-1.5h3.5a1.5 1.5 0 0 1 0 3H10'), P('M3 19.5h4l2-1h5.5l5-4a1.5 1.5 0 0 0-2-2.2L14 15')],
  puntos: [C(6, 12, 1.3), C(12, 12, 1.3), C(18, 12, 1.3)],

  /* ---------- Categorías: ingreso y dinero ---------- */
  billete: [R(2.5, 6, 19, 12, 1.5), C(12, 12, 2.5), P('M5.5 9.5h1M17.5 14.5h1')],
  monedas: [E(12, 6, 7, 2.5), P('M5 6v4c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6'), P('M5 10v4c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-4'), P('M5 14v4c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-4')],
  cerdito: [P('M5 11.5a6.5 5.5 0 0 1 11.6-3.4H19l-.6 2.6 1.6 1.8v2.5h-1.8L16.5 17v3h-2.8v-1.5h-3.4V20H7.5v-3A5.5 5.5 0 0 1 5 11.5z'), P('M10 6.5h3'), P('M15.5 11h.01')],
  cartera: [R(3, 7, 18, 13, 2), P('M5 7l10-3.5L16.5 7'), P('M16 13.5h2')],
  tarjeta: [R(3, 5.5, 18, 13, 2), P('M3 10h18'), P('M6.5 15h3')],
  banco: [P('M3 9l9-5 9 5'), P('M4 9h16'), P('M6 9v8M10 9v8M14 9v8M18 9v8'), P('M3 20h18')],
  maletin: [R(3, 7, 18, 13, 2), P('M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2'), P('M3 12.5h18')],
  grafico: [P('M4 4v16h16'), P('M8 15v-3M12 15V8M16 15v-6')],
  estrella: [P('M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z')],
  meta: [C(12, 12, 9), C(12, 12, 5), C(12, 12, 1.5)],

  /* ---------- Interfaz ---------- */
  mas: [P('M12 5v14M5 12h14')],
  menos: [P('M5 12h14')],
  transferir: [P('M4 8.5h15l-3.5-3.5'), P('M20 15.5H5l3.5 3.5')],
  ajuste: [P('M4 7h10M18 7h2M4 17h4M12 17h8'), C(16, 7, 2), C(10, 17, 2)],
  calendario: [R(3.5, 5, 17, 15.5, 2), P('M3.5 10h17M8 3v4M16 3v4')],
  etiqueta: [P('M3.5 3.5h8l9 9-8 8-9-9z'), C(8, 8, 1.5)],
  camara: [P('M4 8h3l2-3h6l2 3h3v11H4z'), C(12, 13, 3.5)],
  foto: [R(3, 4.5, 18, 15, 2), C(9, 10, 1.8), P('M21 16l-5-5-9 8.5')],
  buscar: [C(11, 11, 6.5), P('M16 16l4.5 4.5')],
  cerrar: [P('M6 6l12 12M18 6L6 18')],
  check: [P('M5 12.5l4.5 4.5L19 7')],
  izquierda: [P('M15 5l-7 7 7 7')],
  derecha: [P('M9 5l7 7-7 7')],
  abajo: [P('M5 9l7 7 7-7')],
  ojo: [P('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z'), C(12, 12, 3)],
  'ojo-no': [P('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z'), C(12, 12, 3), P('M4 4l16 16')],
  lapiz: [P('M4 20l1-5L16 4l4 4L9 19z'), P('M13.5 6.5l4 4')],
  basura: [P('M4 7h16'), P('M9 7V4h6v3'), P('M6 7l1 13h10l1-13'), P('M10 11v6M14 11v6')],
  copiar: [R(8, 8, 12, 12, 1.5), P('M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3')],
  candado: [R(5, 11, 14, 10, 2), P('M8 11V8a4 4 0 0 1 8 0v3')],
  campana: [P('M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z'), P('M10 20.5a2 2 0 0 0 4 0')],
  filtro: [P('M4 5h16l-6 7.5V19l-4 1.5v-8z')],
  orden: [P('M7 4v16M4 17l3 3 3-3'), P('M17 20V4M14 7l3-3 3 3')],
  descarga: [P('M12 4v11M7 10.5l5 5 5-5M4 20h16')],
  subir: [P('M12 16V5M7 9.5l5-5 5 5M4 20h16')],
  repetir: [P('M4 11a7 7 0 0 1 12.5-4.3L19 9'), P('M19 4v5h-5'), P('M20 13a7 7 0 0 1-12.5 4.3L5 15'), P('M5 20v-5h5')],
  menu: [P('M4 7h16M4 12h16M4 17h16')],
  info: [C(12, 12, 9), P('M12 11v6M12 7.5v.01')],
  inicio: [P('M4 20V10l8-6 8 6v10h-5v-6H9v6z')],
  lista: [P('M9 6h11M9 12h11M9 18h11'), P('M4.5 6h.01M4.5 12h.01M4.5 18h.01')],
  hoja: [P('M6 3h9l4 4v14H6z'), P('M14.5 3v4.5H19'), P('M9 12h7M9 16h7')],
};

/* Claves que usa store.js (L1) en categorías y cuentas iniciales: son nombres
 * propios del set (no alias), así icon('food') devuelve data-icon="food". */
const STORE_KEYS = {
  food: 'comida', bus: 'bus', home: 'casa', heart: 'corazon', cap: 'birrete',
  coffee: 'cafe', ticket: 'entrada', gift: 'regalo', family: 'familia',
  dumbbell: 'pesa', handshake: 'mano', dots: 'puntos', banknote: 'billete',
  wallet: 'cartera', tag: 'etiqueta',
};
for (const [key, source] of Object.entries(STORE_KEYS)) ICONS[key] = ICONS[source];
ICONS.spark = [P('M11 4c.8 4.4 2.6 6.2 7 7-4.4.8-6.2 2.6-7 7-.8-4.4-2.6-6.2-7-7 4.4-.8 6.2-2.6 7-7z'), P('M19 3v3M17.5 4.5h3')];

/* Alias tolerantes: nombres en inglés o variantes que puedan venir de datos viejos. */
const ALIASES = {
  food: 'comida', comer: 'comida', alimentacion: 'comida', restaurante: 'comida',
  coffee: 'cafe', cafeteria: 'cafe',
  supermercado: 'carrito', compras: 'carrito', mercado: 'carrito', cart: 'carrito',
  transporte: 'bus', micro: 'bus', car: 'auto', coche: 'auto', taxi: 'auto',
  combustible: 'gasolina', fuel: 'gasolina', vuelo: 'avion', maleta: 'viaje',
  home: 'casa', hogar: 'casa', alquiler: 'casa', house: 'casa',
  heart: 'corazon', salud: 'corazon', health: 'corazon', medicina: 'pastilla', farmacia: 'pastilla',
  educacion: 'birrete', school: 'birrete', estudio: 'birrete', libros: 'libro',
  gift: 'regalo', regalos: 'regalo', family: 'familia', hijos: 'bebe',
  gym: 'pesa', gimnasio: 'pesa', deporte: 'balon', sport: 'balon',
  ocio: 'entrada', cine: 'entrada', juego: 'mando', juegos: 'mando', game: 'mando',
  peluqueria: 'tijera', belleza: 'tijera', reparacion: 'herramienta', herramientas: 'herramienta',
  plant: 'planta', jardin: 'planta', reloj: 'rutina', clock: 'rutina',
  prestamo: 'mano', prestamos: 'mano', loan: 'mano', deuda: 'mano',
  otros: 'puntos', otro: 'puntos', other: 'puntos', more: 'puntos',
  sueldo: 'billete', salario: 'billete', salary: 'billete', money: 'billete', efectivo: 'billete',
  extra: 'estrella', ahorro: 'cerdito', piggy: 'cerdito', alcancia: 'cerdito',
  wallet: 'cartera', billetera: 'cartera', card: 'tarjeta', bank: 'banco',
  trabajo: 'maletin', work: 'maletin', inversion: 'grafico', coins: 'monedas',
  goal: 'meta', objetivo: 'meta', servicios: 'luz', electricidad: 'luz', internet: 'wifi',
  celular: 'telefono', movil: 'telefono', phone: 'telefono', vestido: 'ropa',
  transfer: 'transferir', transferencia: 'transferir', adjustment: 'ajuste', settings: 'ajuste',
};

export const ICON_NAMES = Object.freeze(Object.keys(ICONS));

export const CATEGORY_ICONS = Object.freeze([
  'food', 'coffee', 'pan', 'carrito', 'bus', 'auto', 'gasolina', 'avion', 'viaje',
  'home', 'luz', 'agua', 'wifi', 'telefono', 'heart', 'cruz', 'pastilla', 'cap',
  'libro', 'gift', 'family', 'persona', 'bebe', 'mascota', 'dumbbell', 'balon', 'mando',
  'musica', 'ticket', 'ropa', 'tijera', 'herramienta', 'planta', 'rutina', 'handshake',
  'banknote', 'monedas', 'cerdito', 'wallet', 'tarjeta', 'banco', 'maletin', 'grafico',
  'spark', 'estrella', 'meta', 'tag', 'dots',
]);

function normalize(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export function resolveName(name) {
  const key = normalize(name);
  if (Object.prototype.hasOwnProperty.call(ICONS, key)) return key;
  if (Object.prototype.hasOwnProperty.call(ALIASES, key)) return ALIASES[key];
  return null;
}

export function has(name) {
  return resolveName(name) !== null;
}

export function icon(name, options = {}) {
  const { size = 24, color = 'currentColor', title = '', strokeWidth = 1.75 } = options;
  const key = resolveName(name) || 'dots';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', color);
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'icon');
  svg.dataset.icon = key;

  if (title) {
    svg.setAttribute('role', 'img');
    const titleNode = document.createElementNS(SVG_NS, 'title');
    titleNode.textContent = title;
    svg.appendChild(titleNode);
  } else {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  }

  for (const [tag, attrs] of ICONS[key]) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [attr, value] of Object.entries(attrs)) shape.setAttribute(attr, String(value));
    svg.appendChild(shape);
  }

  return svg;
}
