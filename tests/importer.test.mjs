import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readWorkbook } from '../js/xlsx.js';
import { parseGestorFile, excelSerialToDate, fingerprint } from '../js/importer.js';

// ---- generador de .xlsx sintético ----
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files) { // files: [{ name, data: string, stored? }]
  const locals = []; const central = []; let offset = 0;
  for (const f of files) {
    const raw = Buffer.from(f.data, 'utf8');
    const body = f.stored ? raw : deflateRawSync(raw);
    const method = f.stored ? 0 : 8;
    const name = Buffer.from(f.name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, body); central.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  const out = Buffer.concat([...locals, cd, end]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function build({ sheets, order }) {
  const strings = [];
  const sst = (s) => { let i = strings.indexOf(s); if (i < 0) { i = strings.length; strings.push(s); } return i; };
  const colL = (i) => String.fromCharCode(65 + i);
  const sheetXml = (rows) => '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    rows.map((cells, r) => `<row r="${r + 1}">` + cells.map((v, c) => {
      if (v === null || v === undefined) return '';
      const ref = colL(c) + (r + 1);
      if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
      if (typeof v === 'object' && v.inline) return `<c r="${ref}" t="inlineStr"><is><t>${esc(v.inline)}</t></is></c>`;
      return `<c r="${ref}" t="s"><v>${sst(v)}</v></c>`;
    }).join('') + '</row>').join('') + '</sheetData></worksheet>';

  const files = [];
  const rels = []; const wbSheets = [];
  const list = order || sheets.map((_, i) => i);
  list.forEach((si, k) => {
    const s = sheets[si];
    // el archivo no sigue el orden de las hojas: se localiza por workbook.xml.rels
    const file = `xl/worksheets/sheet${si + 1}.xml`;
    files.push({ name: file, data: sheetXml(s.rows), stored: s.stored });
    rels.push(`<Relationship Id="rId${k + 10}" Type="x" Target="worksheets/sheet${si + 1}.xml"/>`);
    wbSheets.push(`<sheet name="${esc(s.name)}" sheetId="${k + 1}" r:id="rId${k + 10}"/>`);
  });
  files.unshift({ name: 'xl/workbook.xml', data: `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheets.join('')}</sheets></workbook>` });
  files.push({ name: 'xl/_rels/workbook.xml.rels', data: `<Relationships>${rels.join('')}</Relationships>` });
  files.push({ name: 'xl/sharedStrings.xml', data: `<sst>${strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>` });
  return zip(files);
}

const TITLE = 'Lista de gastos para el período entre 23 de noviembre de 2026 y 29 de noviembre de 2026';
const H_SPEND = ['Fecha y hora', 'Categoría', 'Cuenta', 'Cantidad en la divisa predeterminada', 'Divisa predeterminada',
  'Cantidad en la divisa de la cuenta', 'Divisa de la cuenta', 'Cantidad de la transacción en la divisa de la transacción',
  'Divisa de la transacción', 'Etiquetas', 'Comentario'];
const H_SPEND_EN = ['Date and time', 'Category', 'Account', 'Amount in default currency', 'Default currency',
  'Amount in account currency', 'Account currency', 'Amount in transaction currency', 'Transaction currency', 'Tags', 'Comment'];
const H_TRF = ['Fecha y hora', 'Saliente', 'Entrante', 'Cantidad en divisa saliente', 'Divisa saliente',
  'Cantidad en divisa entrante', 'Divisa entrante', 'Comentario'];

const spend = (serial, cat, acc, amt, cur, note, tags = null) =>
  [serial, cat, acc, amt, cur, amt, cur, amt, cur, tags, note];

function sample(over = {}) {
  return build({
    sheets: [
      { name: 'Gastos', rows: [[TITLE], over.gastosHeader || H_SPEND,
        spend(46349.0, 'Alimentación', 'Principal', 19.0, over.cur || 'BOB', 'Pan & café <rico>'),
        spend(46349.5, 'Transporte', 'Principal', 5.5, over.cur || 'BOB', null, 'bus'),
        spend(46350.75, 'Ocio', 'Principal', 30, over.cur || 'BOB', 'Cine'),
        spend(46350.75, 'Ocio', 'Principal', 30, over.cur || 'BOB', 'Cine'),
        spend(46350.75, 'Ocio', 'Principal', 30, over.cur || 'BOB', 'Cine')], stored: true },
      { name: 'Ingresos', rows: [['Lista de ingresos'], over.ingresosHeader || H_SPEND,
        spend(46351.0, 'Salario', 'Principal', 2700, 'BOB', { inline: 'Pago mensual' })] },
      { name: 'Transferencias', rows: [['Lista de transferencias'], H_TRF,
        [46352.25, 'Principal', 'Ahorros', 300, 'BOB', 300, 'BOB', 'A ahorros']] },
    ],
    order: over.order,
  });
}

// ---- pruebas ----
test('excelSerialToDate', () => {
  assert.deepEqual(excelSerialToDate(46349), { date: '2026-11-23', time: '00:00' });
  assert.deepEqual(excelSerialToDate(46349.5), { date: '2026-11-23', time: '12:00' });
  assert.equal(excelSerialToDate(46349).date, '2026-11-23');
  assert.equal(excelSerialToDate(46349.99999).date, '2026-11-24'); // redondeo a medianoche
});

test('readWorkbook lee hojas (STORED y DEFLATE) y filas densas', async () => {
  const wb = await readWorkbook(sample());
  assert.deepEqual(wb.sheets.map((s) => s.name), ['Gastos', 'Ingresos', 'Transferencias']);
  const g = wb.sheets[0].rows;
  assert.equal(g[0][0], TITLE);
  assert.equal(g[1][1], 'Categoría');
  assert.equal(g[2][0], 46349);
  assert.equal(g[2][10], 'Pan & café <rico>'); // entidades decodificadas
  assert.equal(g[3][10], null);                            // hueco → null
  assert.equal(g[3][9], 'bus');
  assert.equal(wb.sheets[1].rows[2][10], 'Pago mensual');  // inlineStr
});

test('readWorkbook localiza hojas por rels, no por número de archivo', async () => {
  const wb = await readWorkbook(sample({ order: [2, 0, 1] }));
  assert.deepEqual(wb.sheets.map((s) => s.name), ['Transferencias', 'Gastos', 'Ingresos']);
  assert.equal(wb.sheets[0].rows[2][1], 'Principal');
  assert.equal(wb.sheets[1].rows[2][1], 'Alimentación');
});

test('parseGestorFile: gastos, ingresos y transferencias aparte', async () => {
  const r = await parseGestorFile(sample());
  assert.equal(r.transactions.length, 6);
  assert.equal(r.transactions.filter((t) => t.type === 'expense').length, 5);
  const inc = r.transactions.find((t) => t.type === 'income');
  assert.equal(inc.amount, 270000);
  assert.equal(inc.category, 'Salario');
  assert.equal(inc.note, 'Pago mensual');
  const first = r.transactions[0];
  assert.match(first.id, /^imp_[0-9a-z]+_0$/);
  assert.equal(first.date, '2026-11-23');
  assert.equal(first.time, '00:00');
  assert.equal(first.amount, 1900);
  assert.equal(first.currency, 'BOB');
  assert.equal(first.note, 'Pan & café <rico>');
  assert.equal(first.tags, '');
  assert.equal(r.transactions[1].time, '12:00');
  assert.equal(r.transactions[1].amount, 550);
  assert.equal(r.transactions[1].tags, 'bus');
  assert.equal(r.transfers.length, 1);
  assert.deepEqual({ ...r.transfers[0], id: undefined }, {
    id: undefined, date: '2026-11-26', from: 'Principal', to: 'Ahorros', amount: 30000, currency: 'BOB', note: 'A ahorros' });
  assert.deepEqual(r.warnings, []);
});

test('ids estables y n de aparición para duplicados idénticos', async () => {
  const a = await parseGestorFile(sample());
  const b = await parseGestorFile(sample());
  assert.deepEqual(a.transactions.map((t) => t.id), b.transactions.map((t) => t.id));
  const cine = a.transactions.filter((t) => t.note === 'Cine');
  assert.equal(cine.length, 3);
  assert.deepEqual(cine.map((t) => t.id.split('_')[2]), ['0', '1', '2']);
  assert.equal(new Set(cine.map((t) => t.id.split('_')[1])).size, 1);
  assert.equal(new Set(a.transactions.map((t) => t.id)).size, a.transactions.length);
  assert.equal(fingerprint(cine[0]), '2026-11-24|18:00|expense|Ocio|Principal|3000|Cine');
});

test('período leído del título', async () => {
  assert.deepEqual((await parseGestorFile(sample())).period, { from: '2026-11-23', to: '2026-11-29' });
});

test('encabezados en inglés y por posición', async () => {
  const en = await parseGestorFile(sample({ gastosHeader: H_SPEND_EN }));
  assert.equal(en.transactions.filter((t) => t.type === 'expense').length, 5);
  assert.equal(en.transactions[0].category, 'Alimentación');
  const raro = await parseGestorFile(sample({ gastosHeader: H_SPEND.map((_, i) => 'X' + i) }));
  assert.equal(raro.transactions[0].amount, 1900);
  assert.equal(raro.transactions[0].note, 'Pan & café <rico>');
});

test('aviso si la divisa no es BOB', async () => {
  const r = await parseGestorFile(sample({ cur: 'USD' }));
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /USD/);
  assert.equal(r.transactions[0].currency, 'USD');
});

test('errores en español', async () => {
  const garbage = new TextEncoder().encode('esto no es un excel, es un PDF %PDF-1.4').buffer;
  await assert.rejects(parseGestorFile(garbage), /Excel \(\.xlsx\)/);
  await assert.rejects(parseGestorFile(new ArrayBuffer(0)), /Excel/);
  const sinHojas = build({ sheets: [{ name: 'Otra', rows: [['x']] }] });
  await assert.rejects(parseGestorFile(sinHojas), /hojas/);
  const parcial = build({ sheets: [{ name: 'Gastos', rows: [[TITLE], H_SPEND] }] });
  await assert.rejects(parseGestorFile(parcial), /faltan hojas.*Ingresos.*Transferencias/);
});
