/* Little Ledger · Ahorro — importa el .xlsx exportado por "Gestor de gastos". */
import { readWorkbook } from './xlsx.js';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();
const pad = (n) => String(n).padStart(2, '0');

/** 46349.5 → { date: '2026-11-23', time: '12:00' } */
export function excelSerialToDate(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n)) return null;
  let day = Math.floor(n);
  let minutes = Math.round((n - day) * 1440);
  if (minutes >= 1440) { day += 1; minutes -= 1440; }
  const d = new Date(Date.UTC(1899, 11, 30) + day * 86400000);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`,
  };
}

export function fingerprint(tx) {
  return [tx.date, tx.time, tx.type, tx.category, tx.account, tx.amount, tx.note].join('|');
}

function hash(str) { // FNV-1a 32 bits, doble pasada para menos colisiones
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  return h1.toString(36) + (h2 >>> 0).toString(36);
}

const SHEET_NAMES = {
  expenses: ['gastos', 'expenses'],
  income: ['ingresos', 'income', 'incomes'],
  transfers: ['transferencias', 'transfers'],
};

const SPEND_COLS = {
  date: { names: ['fecha y hora', 'date and time'], pos: 0 },
  category: { names: ['categoria', 'category'], pos: 1 },
  account: { names: ['cuenta', 'account'], pos: 2 },
  amount: { names: ['cantidad en la divisa predeterminada', 'amount in default currency'], pos: 3 },
  currency: { names: ['divisa predeterminada', 'default currency'], pos: 4 },
  tags: { names: ['etiquetas', 'tags'], pos: 9 },
  note: { names: ['comentario', 'comment'], pos: 10 },
};
const TRANSFER_COLS = {
  date: { names: ['fecha y hora', 'date and time'], pos: 0 },
  from: { names: ['saliente', 'outgoing', 'from'], pos: 1 },
  to: { names: ['entrante', 'incoming', 'to'], pos: 2 },
  amount: { names: ['cantidad en divisa saliente', 'amount in outgoing currency'], pos: 3 },
  currency: { names: ['divisa saliente', 'outgoing currency'], pos: 4 },
  note: { names: ['comentario', 'comment'], pos: 7 },
};

function mapColumns(spec, headerRow) {
  const heads = (headerRow || []).map(norm);
  const map = {};
  for (const [key, { names, pos }] of Object.entries(spec)) {
    const i = heads.findIndex((h) => names.includes(h));
    map[key] = i >= 0 ? i : pos;
  }
  return map;
}

function findSheet(sheets, key) {
  return sheets.find((s) => SHEET_NAMES[key].includes(norm(s.name)));
}

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());

function toCents(v) {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) : 0;
}

function parsePeriod(title) {
  const s = norm(title);
  const dates = [];
  const re = new RegExp('(\\d{1,2}) de (' + MONTHS.join('|') + ') de (\\d{4})', 'g');
  let m;
  while ((m = re.exec(s))) dates.push(`${m[3]}-${pad(MONTHS.indexOf(m[2]) + 1)}-${pad(m[1])}`);
  if (dates.length < 2) {
    dates.length = 0;
    for (const x of s.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)) dates.push(x[0]);
  }
  return dates.length >= 2 ? { from: dates[0], to: dates[1] } : null;
}

export async function parseGestorFile(arrayBuffer) {
  let wb;
  try {
    wb = await readWorkbook(arrayBuffer);
  } catch (err) {
    throw new Error(err && /[áéíóúñ]|Excel/.test(err.message) ? err.message
      : 'El archivo no es un Excel (.xlsx) válido. Exporta en Excel desde Gestor de gastos.');
  }
  const expSheet = findSheet(wb.sheets, 'expenses');
  const incSheet = findSheet(wb.sheets, 'income');
  const trfSheet = findSheet(wb.sheets, 'transfers');
  const missing = [];
  if (!expSheet) missing.push('Gastos');
  if (!incSheet) missing.push('Ingresos');
  if (!trfSheet) missing.push('Transferencias');
  if (missing.length === 3) {
    throw new Error('El Excel no tiene las hojas de Gestor de gastos (Gastos, Ingresos, Transferencias). Exporta en Excel desde esa app.');
  }
  if (missing.length) {
    throw new Error(`Al Excel le faltan hojas de Gestor de gastos: ${missing.join(', ')}.`);
  }

  const warnings = [];
  const seen = new Map();
  const nextId = (fp) => {
    const n = seen.get(fp) ?? 0;
    seen.set(fp, n + 1);
    return `imp_${hash(fp)}_${n}`;
  };
  const badCurrencies = new Set();

  const transactions = [];
  for (const [sheet, type] of [[expSheet, 'expense'], [incSheet, 'income']]) {
    const cols = mapColumns(SPEND_COLS, sheet.rows[1]);
    for (const row of sheet.rows.slice(2)) {
      if (!row || row[cols.date] === null || row[cols.date] === undefined || row[cols.date] === '') continue;
      const dt = excelSerialToDate(row[cols.date]);
      if (!dt) continue;
      const currency = (text(row[cols.currency]) || 'BOB').toUpperCase();
      if (currency !== 'BOB') badCurrencies.add(currency);
      const tx = {
        date: dt.date, time: dt.time, type,
        category: text(row[cols.category]) || 'Sin categoría',
        account: text(row[cols.account]),
        amount: toCents(row[cols.amount]),
        currency, note: text(row[cols.note]), tags: text(row[cols.tags]),
      };
      transactions.push({ id: nextId(fingerprint(tx)), ...tx });
    }
  }

  const transfers = [];
  {
    const cols = mapColumns(TRANSFER_COLS, trfSheet.rows[1]);
    for (const row of trfSheet.rows.slice(2)) {
      if (!row || row[cols.date] === null || row[cols.date] === undefined || row[cols.date] === '') continue;
      const dt = excelSerialToDate(row[cols.date]);
      if (!dt) continue;
      const currency = (text(row[cols.currency]) || 'BOB').toUpperCase();
      if (currency !== 'BOB') badCurrencies.add(currency);
      const t = {
        date: dt.date, from: text(row[cols.from]), to: text(row[cols.to]),
        amount: toCents(row[cols.amount]), currency, note: text(row[cols.note]),
      };
      const fp = ['transfer', dt.date, dt.time, t.from, t.to, t.amount, t.note].join('|');
      transfers.push({ id: nextId(fp), ...t });
    }
  }

  if (badCurrencies.size) {
    warnings.push(`La divisa predeterminada no es BOB (${[...badCurrencies].join(', ')}): los importes se importaron tal cual, sin convertir.`);
  }

  const title = text((expSheet.rows[0] || []).find((c) => text(c)))
    || text((incSheet.rows[0] || []).find((c) => text(c)));
  return { transactions, transfers, period: parsePeriod(title), warnings };
}
