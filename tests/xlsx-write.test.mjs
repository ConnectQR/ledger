import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeWorkbook, columnName, zipStored } from '../js/xlsx-write.js';
import { readWorkbook } from '../js/xlsx.js';
import { movementRows, groupByDay, sortMovements } from '../js/views/movimientos.js';

test('columnName cubre una y dos letras', () => {
  assert.equal(columnName(0), 'A');
  assert.equal(columnName(25), 'Z');
  assert.equal(columnName(26), 'AA');
  assert.equal(columnName(701), 'ZZ');
  assert.equal(columnName(702), 'AAA');
});

test('el .xlsx escrito lo relee xlsx.js con textos, números y celdas vacías', async () => {
  const rows = [
    ['Fecha', 'Tipo', 'Importe', 'Nota'],
    ['2026-11-29', 'Gasto', -25.5, 'Pan & café <mañana> "ñ"'],
    ['2026-11-28', 'Ingreso', 2700, null],
    ['2026-11-27', 'Transferencia', 100, '  con espacios  '],
  ];
  const bytes = writeWorkbook({ sheets: [{ name: 'Movimientos', rows, header: true, widths: [12, 14, 12, 30], money: [2] }] });
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);

  const book = await readWorkbook(bytes);
  assert.equal(book.sheets.length, 1);
  assert.equal(book.sheets[0].name, 'Movimientos');
  assert.deepEqual(book.sheets[0].rows, rows);
});

test('varias hojas con nombres inválidos o repetidos', async () => {
  const bytes = writeWorkbook({
    sheets: [
      { name: 'a/b', rows: [['x']] },
      { name: 'A/B', rows: [[1]] },
      { name: '', rows: [] },
    ],
  });
  const book = await readWorkbook(bytes.buffer);
  assert.deepEqual(book.sheets.map((s) => s.name), ['a b', 'A B 2', 'Hoja3']);
  assert.deepEqual(book.sheets[1].rows, [[1]]);
  assert.deepEqual(book.sheets[2].rows, []);
});

test('zip STORED con CRC correcto (comparado con un valor conocido)', () => {
  const zip = zipStored([{ name: 'a.txt', data: 'hola' }]);
  const view = new DataView(zip.buffer);
  // CRC-32 de "hola" = 0x4C2B67CD... calculado de forma independiente:
  let crc = 0xffffffff;
  for (const byte of new TextEncoder().encode('hola')) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  assert.equal(view.getUint32(14, true), (crc ^ 0xffffffff) >>> 0);
  assert.equal(view.getUint32(18, true), 4);
});

const LOOKUP = {
  category: (id) => ({ c1: { name: 'Café' }, c2: { name: 'Sueldo' } })[id] || null,
  account: (id) => ({ a1: { name: 'Principal' }, a2: { name: 'Banco' } })[id] || null,
  goal: (id) => ({ g1: { name: 'Viaje' } })[id] || null,
};

const TXS = [
  { id: '1', kind: 'expense', amount: 1250, accountId: 'a1', categoryId: 'c1', date: '2026-11-29', time: '08:10', note: 'Latte', tags: ['trabajo'] },
  { id: '2', kind: 'income', amount: 270000, accountId: 'a2', categoryId: 'c2', date: '2026-11-28', time: '09:00', note: '', tags: [] },
  { id: '3', kind: 'transfer', amount: 5000, accountId: 'a2', toAccountId: 'a1', date: '2026-11-29', time: '12:00', note: '', tags: [] },
  { id: '4', kind: 'contribution', amount: 10000, accountId: 'a1', goalId: 'g1', date: '2026-11-28', time: '10:00', note: '', tags: [] },
  { id: '5', kind: 'adjustment', amount: -300, accountId: 'a1', date: '2026-11-27', time: '10:00', note: '', tags: [] },
];

test('movementRows exporta los movimientos y el libro se relee igual', async () => {
  const rows = movementRows(TXS, LOOKUP);
  assert.deepEqual(rows[0], ['Fecha', 'Hora', 'Tipo', 'Categoría o meta', 'Cuenta', 'Cuenta destino', 'Importe (Bs)', 'Nota', 'Etiquetas']);
  assert.deepEqual(rows[1], ['2026-11-29', '08:10', 'Gasto', 'Café', 'Principal', '', -12.5, 'Latte', 'trabajo']);
  assert.equal(rows[2][6], 2700);
  assert.deepEqual(rows[3].slice(2, 7), ['Transferencia', '', 'Banco', 'Principal', 50]);
  assert.deepEqual(rows[4].slice(2, 7), ['Aporte a meta', 'Viaje', 'Principal', '', -100]);
  assert.equal(rows[5][6], -3);

  const book = await readWorkbook(writeWorkbook({ sheets: [{ name: 'Movimientos', rows, header: true, money: [6] }] }));
  const back = book.sheets[0].rows.map((r) => r.map((v) => (v === null ? '' : v)));
  assert.deepEqual(back, rows);
});

test('groupByDay suma ingresos − gastos por día', () => {
  const groups = groupByDay(TXS);
  assert.deepEqual(groups.map((g) => g.date), ['2026-11-29', '2026-11-28', '2026-11-27']);
  assert.equal(groups[0].net, -1250);
  assert.equal(groups[1].net, 270000);
  assert.equal(groups[2].net, 0);
});

test('sortMovements por importe y por fecha', () => {
  assert.deepEqual(sortMovements(TXS, 'amount-desc').map((t) => t.id), ['2', '4', '3', '1', '5']);
  assert.deepEqual(sortMovements(TXS, 'date-asc').map((t) => t.id), ['5', '2', '4', '1', '3']);
});
