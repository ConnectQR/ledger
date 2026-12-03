// Little Ledger · lector del extracto del banco (CSV de Banco Ganadero / GanaMóvil).
// Lógica pura: sin DOM ni store. Todo en centavos enteros, fechas YYYY-MM-DD, horas HH:MM.

const PENDING_CATEGORY = 'Por clasificar';
const INTEREST_CATEGORY = 'Intereses';

// ---------------------------------------------------------------- utilidades

// "+1,000.00" → 100000 · "-94.89" → -9489 · "" → 0 · ilegible → null
function parseMoney(text) {
  const s = String(text ?? '').trim().replace(/,/g, '');
  if (s === '') return 0;
  const m = /^([+-])?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0);
  return m[1] === '-' ? -cents : cents;
}

// "01/11/2026" → "2026-11-01" (null si no es una fecha real)
function parseDmy(text) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// "7:50:19" → "07:50"
function parseTime(text) {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(text ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function dayNumber(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

function minutesOf(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

function tidy(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function titleCase(text) {
  return tidy(text)
    .toLowerCase()
    .replace(/(^|[\s(\-/.])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
}

function shorten(text, max = 60) {
  const s = tidy(text);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

// Divide una línea por ';' respetando comillas.
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i += 1; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ';') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

// ------------------------------------------------------------------- parser

const ROW_START = /^\s*"?\d{1,2}\/\d{1,2}\/\d{4}\s*"?\s*;/;

export function parseBankCsv(text) {
  const statements = [];
  const warnings = [];
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r\n|\r|\n/);
  let current = null;

  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/﻿/g, '').trim();
    if (!line) return;

    const account = /NRO\.?\s*DE\s*CUENTA\s*:\s*"?\s*(\d{4,})/i.exec(line);
    if (account) {
      current = { account: account[1], periodFrom: null, periodTo: null, openingBalance: null, closingBalance: null, rows: [] };
      statements.push(current);
      return;
    }
    if (/^"?\s*EXTRACTO\s+DE\s+CUENTA/i.test(line)) return;

    if (ROW_START.test(line)) {
      if (!current) {
        warnings.push(`Línea ${lineNo}: movimiento sin cabecera de cuenta, se ignoró (${shorten(line)}).`);
        return;
      }
      const row = parseRow(line);
      if (typeof row === 'string') warnings.push(`Línea ${lineNo}: ${row} (${shorten(line)}).`);
      else current.rows.push(row);
      return;
    }

    if (!current) return;
    const period = /PERIODO\s+DEL\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+AL\s+(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(line);
    if (period) {
      current.periodFrom = parseDmy(period[1]);
      current.periodTo = parseDmy(period[2]);
      return;
    }
    const opening = /SALDO\s+ANTERIOR\s*:\s*(\S+)/i.exec(line);
    if (opening) {
      const v = parseMoney(opening[1]);
      if (v === null) warnings.push(`Línea ${lineNo}: saldo anterior ilegible (${shorten(line)}).`);
      else current.openingBalance = v;
      return;
    }
    const closing = /SALDO\s+ACTUAL\s*:\s*(\S+)/i.exec(line);
    if (closing) {
      const v = parseMoney(closing[1]);
      if (v === null) warnings.push(`Línea ${lineNo}: saldo actual ilegible (${shorten(line)}).`);
      else current.closingBalance = v;
    }
  });

  for (const st of statements) {
    if (st.closingBalance === null && st.rows.length) st.closingBalance = st.rows[st.rows.length - 1].balance;
    if (st.closingBalance === null) warnings.push(`La cuenta ${st.account} no trae saldo actual.`);
  }
  if (!statements.length) warnings.push('No se encontró ningún extracto válido en el texto (falta "NRO. DE CUENTA").');
  return { statements, warnings };
}

// Devuelve la fila o un texto con el motivo del fallo.
function parseRow(line) {
  const fields = splitCsvLine(line);
  if (fields.length < 8) return 'faltan columnas';
  // Si la descripción trae ';' sin comillas, sobran campos: se reúnen en el medio.
  const head = fields.slice(0, 4);
  const tail = fields.slice(-3);
  const description = fields.slice(4, fields.length - 3).join(';');
  const date = parseDmy(head[0].replace(/"/g, ''));
  if (!date) return 'fecha inválida';
  const debit = parseMoney(tail[0]);
  const credit = parseMoney(tail[1]);
  const balance = parseMoney(tail[2]);
  if (debit === null || credit === null || balance === null) return 'monto o saldo ilegible';
  return {
    ref: tidy(head[3]),
    date,
    time: parseTime(head[1]) ?? '00:00',
    channel: tidy(head[2]),
    description: tidy(description),
    debit: Math.abs(debit),
    credit: Math.abs(credit),
    balance,
  };
}

// ------------------------------------------------------------- clasificación

const GENERIC_TAIL = [/\s+sin\s+referencia$/i, /\s+sin\s+detalle$/i, /\s+sin\s+definir$/i, /\s+caja\s*\d+$/i];

function cleanName(text) {
  const segments = String(text ?? '').trim().split(/\s{2,}/).filter(Boolean);
  let name = segments[0] ?? '';
  if (GENERIC_RE.test(name) && segments[1]) name = segments[1];
  let before;
  do {
    before = name;
    for (const re of GENERIC_TAIL) name = name.replace(re, '');
    name = name.replace(/[.\s]+$/, '');
  } while (name !== before);
  name = tidy(name);
  return GENERIC_RE.test(name) ? '' : titleCase(name);
}
const GENERIC_RE = /^(sin\s+referencia|sin\s+detalle|sin\s+definir)$/i;

// Quita "BANCO ... <cuenta>" del principio de una transferencia ACH/QR.
function afterBank(rest) {
  const withAccount = /^([^\d]{0,80}?)\b\d{6,}\b[.\s]*(.*)$/s.exec(rest);
  if (withAccount && /banco|bco|coop|mutual|fondo/i.test(withAccount[1])) return withAccount[2];
  const bankOnly = /^BANCO\s+(?:DE\s+|DEL\s+)?\S+(?:\s+S\.?\s?A\.?)?\s+/i.exec(rest);
  return bankOnly ? rest.slice(bankOnly[0].length) : rest;
}

export function merchantKeyOf(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function classifyRow(row, accountNumbers = []) {
  const desc = tidy(row?.description);
  const own = new Set((Array.isArray(accountNumbers) ? accountNumbers : Object.keys(accountNumbers ?? {})).map(String));
  const result = (type, counterparty, ownAccount = null) => {
    const name = counterparty || (type === 'other' ? '' : '');
    return { type, counterparty: name, merchantKey: merchantKeyOf(name), ownAccount };
  };

  const transfer = /^Transferencia\s+(?:a|de)\s+(\d+)\.?\s*(.*)$/is.exec(String(row?.description ?? '').trim());
  if (transfer) {
    const name = cleanName(transfer[2]);
    return own.has(transfer[1]) ? result('own', name, transfer[1]) : result('transfer', name);
  }
  if (/^Intereses\s+Ganados/i.test(desc)) return result('interest', 'Intereses ganados');
  if (/Retenci[oó]n\s+de\s+Impuestos\s+IVA/i.test(desc)) return result('iva', 'Retención IVA');
  if (/^Seguro\b/i.test(desc)) return result('insurance', 'Seguro tarjeta');
  if (/^POS\b/i.test(desc)) {
    const body = desc.replace(/^POS\s+/i, '').replace(/\s*Tarj:?.*$/i, '');
    return result('pos', cleanName(body));
  }
  const ach = /^TRANSF\.?\s+(QR\s+)?ACH\b\s*(?:Nro\.?\s*\d+)?\s*(.*)$/is.exec(String(row?.description ?? '').trim());
  if (ach) return result(ach[1] ? 'qr' : 'transfer', cleanName(afterBank(ach[2])));
  return result('other', cleanName(String(row?.description ?? '')));
}

// ------------------------------------------------------------------- plan

function monthOf(ymd) {
  return ymd.slice(0, 7);
}

function matchScore(item, manual) {
  const days = Math.abs(dayNumber(item.date) - dayNumber(manual.date));
  if (days > 1) return null;
  return days * 100000 + Math.abs(minutesOf(item.time) - minutesOf(manual.time));
}

export function buildBankPlan(statements, ctx = {}) {
  const accountMap = ctx.accountMap ?? {};
  const merchantCategories = ctx.merchantCategories ?? {};
  const transactions = Array.isArray(ctx.transactions) ? ctx.transactions : [];
  const numbers = Object.keys(accountMap);
  const existingRefs = new Set(transactions.filter((t) => t.bankRef).map((t) => t.bankRef));
  const manuals = transactions.filter((t) => !t.bankRef && t.source !== 'banco');

  const unmapped = [];
  const items = [];
  const seenSides = new Set(); // lados ya vistos en este archivo (evita contar dos veces)
  const ownByRef = new Map();
  const interestGroups = new Map();
  let duplicates = 0;

  const categoryFor = (key) => merchantCategories[key] ?? null;
  const expenseOrIncome = (kind, accountId, row, cls) => {
    const tx = {
      kind,
      amount: kind === 'expense' ? row.debit : row.credit,
      accountId,
      date: row.date,
      time: row.time,
      note: cls.counterparty || 'Movimiento bancario',
      bankRef: `${row.account}:${row.ref || `${row.date}${row.time}${row.balance}`}`,
      source: 'banco',
    };
    if (cls.counterparty) tx.merchant = cls.counterparty;
    const categoryId = cls.merchantKey ? categoryFor(cls.merchantKey) : null;
    if (categoryId) tx.categoryId = categoryId;
    else tx.categoryName = PENDING_CATEGORY;
    return tx;
  };

  for (const st of statements ?? []) {
    const accountId = accountMap[st.account];
    if (!accountId) {
      if (!unmapped.includes(st.account)) unmapped.push(st.account);
      continue;
    }
    for (const base of st.rows) {
      const row = { ...base, account: st.account };
      const cls = classifyRow(row, numbers);
      if (cls.type === 'interest' || cls.type === 'iva') {
        const rowKey = `${st.account}:${row.ref}:${cls.type}:${row.date}${row.time}`;
        if (row.ref && seenSides.has(rowKey)) { duplicates += 1; continue; } // mismo archivo repetido
        seenSides.add(rowKey);
        const key = `${st.account}|${monthOf(row.date)}`;
        const group = interestGroups.get(key) ?? { account: st.account, accountId, month: monthOf(row.date), interest: 0, iva: 0, rows: 0, last: null };
        group.rows += 1;
        if (cls.type === 'interest') {
          group.interest += row.credit;
          if (!group.last || `${row.date}${row.time}` >= `${group.last.date}${group.last.time}`) group.last = row;
        } else group.iva += row.debit;
        interestGroups.set(key, group);
        continue;
      }
      const flow = row.debit > 0 ? 'expense' : row.credit > 0 ? 'income' : null;
      if (!flow) continue;

      if (cls.type === 'own' && accountMap[cls.ownAccount] && cls.ownAccount !== st.account) {
        const ref = row.ref || `${row.date}${row.time}${row.debit || row.credit}`;
        const bankRef = String(ref);
        const side = flow === 'expense' ? 'out' : 'in';
        if (existingRefs.has(bankRef) || seenSides.has(`${bankRef}|${side}`)) { duplicates += 1; continue; }
        seenSides.add(`${bankRef}|${side}`);
        if (ownByRef.has(bankRef)) continue; // el otro lado ya generó la transferencia
        const other = accountMap[cls.ownAccount];
        const out = flow === 'expense';
        const item = {
          row,
          kind: 'transfer',
          amount: out ? row.debit : row.credit,
          accountId: out ? accountId : other,
          toAccountId: out ? other : accountId,
          date: row.date,
          time: row.time,
          bankRef,
          tx: null,
        };
        item.tx = {
          kind: 'transfer',
          amount: item.amount,
          accountId: item.accountId,
          toAccountId: item.toAccountId,
          date: row.date,
          time: row.time,
          note: 'Transferencia entre mis cuentas',
          bankRef,
          source: 'banco',
        };
        ownByRef.set(bankRef, item);
        items.push(item);
        continue;
      }

      const tx = expenseOrIncome(flow, accountId, row, cls);
      if (existingRefs.has(tx.bankRef) || seenSides.has(tx.bankRef)) { duplicates += 1; continue; }
      seenSides.add(tx.bankRef);
      items.push({ row, kind: flow, amount: tx.amount, accountId, date: row.date, time: row.time, bankRef: tx.bankRef, merchant: tx.merchant, tx });
    }
  }

  // Intereses menos IVA: un solo ingreso por cuenta y mes.
  const interestItems = [];
  for (const g of interestGroups.values()) {
    const bankRef = `int:${g.account}:${g.month}`;
    if (existingRefs.has(bankRef) || seenSides.has(bankRef)) { duplicates += g.rows; continue; }
    const net = g.interest - g.iva;
    if (net <= 0 || !g.last) continue;
    seenSides.add(bankRef);
    interestItems.push({
      row: g.last,
      tx: {
        kind: 'income',
        amount: net,
        accountId: g.accountId,
        categoryName: INTEREST_CATEGORY,
        date: g.last.date,
        time: g.last.time,
        note: 'Intereses netos',
        bankRef,
        source: 'banco',
      },
    });
  }

  // Emparejamiento con lo anotado a mano: uno a uno, voraz, el mejor puntaje primero.
  const candidates = items.map((item) =>
    manuals
      .filter((m) => m.kind === item.kind && m.amount === item.amount && m.accountId === item.accountId
        && (item.kind !== 'transfer' || m.toAccountId === item.toAccountId))
      .map((m) => ({ m, score: matchScore(item, m) }))
      .filter((c) => c.score !== null));
  const usedManuals = new Set();
  const pending = new Set(items.keys());
  const matched = [];
  const ambiguous = [];
  const created = [];
  const decided = new Map();

  while (pending.size) {
    let pick = null;
    for (const i of pending) {
      const free = candidates[i].filter((c) => !usedManuals.has(c.m.id));
      if (!free.length) { decided.set(i, { type: 'created' }); pending.delete(i); continue; }
      const best = Math.min(...free.map((c) => c.score));
      if (!pick || best < pick.best) pick = { i, best, tied: free.filter((c) => c.score === best) };
    }
    if (!pick) break;
    pending.delete(pick.i);
    if (pick.tied.length === 1) {
      usedManuals.add(pick.tied[0].m.id);
      decided.set(pick.i, { type: 'matched', txId: pick.tied[0].m.id });
    } else {
      decided.set(pick.i, { type: 'ambiguous', candidates: pick.tied.map((c) => c.m.id) });
    }
  }

  items.forEach((item, i) => {
    const d = decided.get(i) ?? { type: 'created' };
    if (d.type === 'matched') {
      const entry = { row: item.row, txId: d.txId, bankRef: item.bankRef };
      if (item.merchant) entry.merchant = item.merchant;
      matched.push(entry);
    } else if (d.type === 'ambiguous') ambiguous.push({ row: item.row, candidates: d.candidates });
    else created.push({ tx: item.tx, row: item.row });
  });
  for (const it of interestItems) created.push(it);
  created.sort((a, b) => `${a.tx.date}${a.tx.time}`.localeCompare(`${b.tx.date}${b.tx.time}`));

  // Saldo de cierre por cuenta (el extracto más reciente de cada una).
  const latest = new Map();
  for (const st of statements ?? []) {
    if (!accountMap[st.account] || st.closingBalance == null) continue;
    const prev = latest.get(st.account);
    if (!prev || (st.periodTo ?? '') >= (prev.periodTo ?? '')) latest.set(st.account, st);
  }
  const summary = {
    matched: matched.length,
    created: created.length,
    ambiguous: ambiguous.length,
    duplicates,
    unmapped: unmapped.length,
    accounts: [...latest.values()].map((st) => ({ account: st.account, closingBalance: st.closingBalance })),
  };
  return { matched, created, ambiguous, duplicates, unmapped, summary };
}

// ----------------------------------------------------------------- cuadre

// diff = saldo de la app − saldo del banco (0 = cuadra). balancesByAccountId: { id: centavos },
// o el arreglo/objeto que devuelve store.balances().
export function reconcile(summary, balancesByAccountId, accountMap = {}) {
  let balances = balancesByAccountId ?? {};
  if (Array.isArray(balances.accounts)) balances = balances.accounts;
  if (Array.isArray(balances)) balances = Object.fromEntries(balances.map((a) => [a.id, a.balance]));
  return (summary?.accounts ?? []).map(({ account, closingBalance }) => {
    const accountId = accountMap[account] ?? null;
    const app = accountId != null && Number.isFinite(balances[accountId]) ? balances[accountId] : 0;
    return { account, accountId, bank: closingBalance, app, diff: app - closingBalance };
  });
}
