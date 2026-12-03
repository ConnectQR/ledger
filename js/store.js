// Little Ledger · estado v3 (localStorage['ll_state_v3']).
//
// Todo importe va en centavos (enteros). Las fechas son 'YYYY-MM-DD' y las horas 'HH:MM'.
// Cada función pública devuelve copias: mutar lo devuelto no cambia el estado.
//
// Decisiones documentadas:
// - La primera vez se migra la app Ahorro leyendo localStorage['lla_state_v1'] (v1 o v2).
//   Esa clave NUNCA se modifica ni se borra: Ahorro y Ledger comparten origen.
// - removeAccount / removeCategory con movimientos lanzan error salvo que se pase
//   { reassignTo }. Al reasignar una cuenta, su saldo inicial se suma a la cuenta destino
//   y las transferencias entre ambas (que quedarían de la cuenta a sí misma) se eliminan:
//   así el total no cambia. Para conservar todo sin fusionar, archivar la cuenta.
// - removeGoal elimina también sus aportes (el dinero vuelve a las cuentas).
// - Los pagos habituales mensuales y anuales recuerdan el día de su fecha de inicio
//   (startDate): un 31 cae el 28/29 en febrero y vuelve al 31 en marzo.
// - runRecurring(today) es idempotente: avanza nextDate y usa ids deterministas
//   (rec_<id>_<fecha>), así que nunca duplica.

import { addMonths, currentMonth, today as localToday } from './format.js';
import { goalProgress } from './plan.js';

export const STORAGE_KEY = 'll_state_v3';
export const AHORRO_KEY = 'lla_state_v1';
const CORRUPT_KEY = 'll_state_v3_corrupt';
const MAX_IMPORTS = 20;
const MAX_PHOTOS = 3;
const MAX_RECURRING_RUN = 1000;

export const KINDS = Object.freeze(['expense', 'income', 'transfer', 'contribution', 'adjustment']);
export const GROUPS = Object.freeze(['needs', 'wants', 'other']);
export const PERIODS = Object.freeze(['day', 'week', 'month', 'year']);
export const FREQS = Object.freeze(['daily', 'weekly', 'monthly', 'yearly']);
export const THEMES = Object.freeze(['system', 'tinta', 'papel', 'nieve', 'medianoche', 'bosque', 'lavanda', 'arena', 'contraste', 'navidad']);
const SOURCES = Object.freeze(['manual', 'gestor', 'recurring', 'ahorro', 'banco']);
export const PENDING_CATEGORY_NAME = 'Por clasificar';
const RECURRING_KINDS = Object.freeze(['expense', 'income', 'transfer', 'contribution']);
export const PURPOSES = Object.freeze(['aporte', 'reposicion']);
export const GOAL_MODES = Object.freeze(['share', 'fixed']);

const DEFAULT_SETTINGS = Object.freeze({
  salary: 270000,
  fixedExpenses: 160000,
  split: Object.freeze({ needs: 50, wants: 30, savings: 20 }),
  defaultPeriod: 'week',
  monthStartDay: 1,
  weekStart: 1,
  defaultAccountId: null,
  hideBalance: false,
  compactList: false,
  focusIncome: false,
  noRounding: false,
  showAdjustments: true,
  theme: 'tinta',
  font: 'clasica',
  textSize: 'm',
  pin: null,
  bankAccounts: Object.freeze({}),
});

const BOOLEAN_SETTINGS = ['hideBalance', 'compactList', 'focusIncome', 'noRounding', 'showAdjustments'];

// Claves de ícono propuestas al set propio de js/icons.js.
const PALETTE = ['#e0542e', '#d9a441', '#6f9e6a', '#4f8fb0', '#a070b8', '#c46a8a', '#8a8f6a', '#b07a4f', '#5fa3a0', '#9a9a9a'];

const INITIAL_EXPENSE = [
  ['alimentacion', 'Alimentación', 'food', 'needs'],
  ['transporte', 'Transporte', 'bus', 'needs'],
  ['casa', 'Casa', 'home', 'needs'],
  ['salud', 'Salud', 'heart', 'needs'],
  ['educacion', 'Educación', 'cap', 'needs'],
  ['cafe', 'Café', 'coffee', 'wants'],
  ['ocio', 'Ocio', 'ticket', 'wants'],
  ['regalos', 'Regalos', 'gift', 'wants'],
  ['familia', 'Familia', 'family', 'needs'],
  ['rutina', 'Rutina', 'dumbbell', 'wants'],
  ['prestamos', 'Préstamos', 'handshake', 'other'],
  ['otros', 'Otros', 'dots', 'wants'],
];
const INITIAL_INCOME = [
  ['sueldo', 'Sueldo', 'banknote', 'other'],
  ['extra', 'Extra', 'spark', 'other'],
  ['regalos', 'Regalos', 'gift', 'other'],
  ['otros', 'Otros', 'dots', 'other'],
];

// Categorías que por defecto se consideran necesidad (migración de Ahorro e importación).
const NEEDS_NAMES = new Set(
  [
    'Alimentación', 'Comida', 'Supermercado', 'Transporte', 'Casa', 'Hogar', 'Vivienda',
    'Alquiler', 'Salud', 'Servicios', 'Facturas', 'Comunicación', 'Teléfono', 'Internet',
    'Educación', 'Familia', 'Mascotas',
  ].map(norm),
);
const OTHER_NAMES = new Set(['Préstamos', 'Préstamo', 'Prestamos', 'Deudas'].map(norm));

let memoryValue = null;
let cache = null; // { raw, state }
const listeners = new Set();

// ───────────────────────── utilidades ─────────────────────────

function norm(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

function slug(value) {
  return norm(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
}

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function newId(prefix) {
  const random = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

function fail(message) {
  throw new Error(message);
}

function isDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

function isMonth(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  return Boolean(match && Number(match[2]) >= 1 && Number(match[2]) <= 12);
}

function isTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isMoney(value, allowZero = true) {
  return Number.isSafeInteger(value) && (allowZero ? value >= 0 : value > 0);
}

function isNonZero(value) {
  return Number.isSafeInteger(value) && value !== 0;
}

function isColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

function isName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 60;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function ymd(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function parts(date) {
  return date.split('-').map(Number);
}

export function addDays(date, amount) {
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + amount));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// Suma meses fijando el día ancla (se recorta al último día del mes si no existe).
export function addMonthsClamped(date, amount, anchorDay) {
  const [y, m, d] = parts(date);
  const total = y * 12 + (m - 1) + amount;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return ymd(year, month, Math.min(anchorDay ?? d, daysInMonth(year, month)));
}

function nowTime() {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function todayYmd() {
  return localToday();
}

function cleanTags(tags) {
  if (tags === undefined || tags === null) return [];
  const list = typeof tags === 'string' ? tags.split(/[,;#]/) : tags;
  if (!Array.isArray(list)) fail('Las etiquetas no son válidas.');
  const out = [];
  const seen = new Set();
  for (const tag of list) {
    if (typeof tag !== 'string') fail('Las etiquetas no son válidas.');
    const clean = tag.trim().replace(/\s+/g, ' ');
    if (!clean || seen.has(norm(clean))) continue;
    seen.add(norm(clean));
    out.push(clean.slice(0, 40));
  }
  return out;
}

// ───────────────────────── almacenamiento ─────────────────────────

function storage() {
  try {
    const candidate = globalThis.localStorage;
    if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
      return candidate;
    }
  } catch {
    // localStorage puede lanzar en contextos privados o restringidos.
  }
  return null;
}

function readKey(key) {
  const target = storage();
  if (!target) return null;
  try {
    return target.getItem(key);
  } catch {
    return null;
  }
}

function readRaw() {
  const value = readKey(STORAGE_KEY);
  if (value !== null) memoryValue = value;
  return value ?? memoryValue;
}

function writeKey(key, value) {
  const target = storage();
  if (!target) return;
  try {
    target.setItem(key, value);
  } catch {
    // El espejo en memoria sigue siendo la fuente para esta sesión.
  }
}

function writeRaw(value) {
  memoryValue = value;
  writeKey(STORAGE_KEY, value);
}

function clearRaw() {
  memoryValue = null;
  cache = null;
  const target = storage();
  if (!target) return;
  try {
    target.removeItem(STORAGE_KEY);
  } catch {
    // Ya se limpió el espejo en memoria.
  }
}

// ───────────────────────── estado inicial ─────────────────────────

function initialCategories() {
  const list = [];
  INITIAL_EXPENSE.forEach(([key, name, icon, group], index) => {
    list.push({ id: `cat_e_${key}`, name, type: 'expense', icon, color: PALETTE[index % PALETTE.length], group, order: index, archived: false });
  });
  INITIAL_INCOME.forEach(([key, name, icon, group], index) => {
    list.push({ id: `cat_i_${key}`, name, type: 'income', icon, color: PALETTE[(index + 3) % PALETTE.length], group, order: index, archived: false });
  });
  return list;
}

function mainAccount() {
  return { id: 'acc_principal', name: 'Principal', icon: 'wallet', color: '#e0542e', initialBalance: 0, excluded: false, archived: false, order: 0 };
}

function emptyState() {
  return {
    version: 3,
    settings: { ...clone(DEFAULT_SETTINGS), defaultAccountId: 'acc_principal' },
    accounts: [mainAccount()],
    categories: initialCategories(),
    tags: [],
    transactions: [],
    recurring: [],
    goals: [],
    imports: [],
    merchantCategories: {},
  };
}

function exampleGoals() {
  const createdAt = todayYmd();
  const month = currentMonth();
  return withGoalDefaults([
    { id: newId('g'), name: 'Fondo de emergencia', target: DEFAULT_SETTINGS.fixedExpenses * 3, deadline: addMonths(month, 12), priority: 1, createdAt },
    { id: newId('g'), name: 'Celular nuevo', target: 180000, deadline: addMonths(month, 4), priority: 2, createdAt },
    { id: newId('g'), name: 'Viaje', target: 150000, deadline: addMonths(month, 8), priority: 3, createdAt },
  ]);
}

function buildSeed() {
  const state = emptyState();
  state.goals = exampleGoals();
  return state;
}

// ───────────────────────── migración desde Ahorro (v1/v2) ─────────────────────────

function validLegacySettings(s) {
  return (
    isPlainObject(s) && isMoney(s.salary) && isMoney(s.fixedExpenses) && isPlainObject(s.split) &&
    ['needs', 'wants', 'savings'].every((k) => Number.isFinite(s.split[k]) && s.split[k] >= 0) &&
    s.split.needs + s.split.wants + s.split.savings === 100
  );
}

function isLegacyState(value) {
  return (
    isPlainObject(value) && (value.version === 1 || value.version === 2) &&
    validLegacySettings(value.settings) && Array.isArray(value.goals)
  );
}

function defaultGroupFor(name, type) {
  if (type === 'income') return 'other';
  if (OTHER_NAMES.has(norm(name))) return 'other';
  return NEEDS_NAMES.has(norm(name)) ? 'needs' : 'wants';
}

function findAccountByName(state, name) {
  const key = norm(name);
  return state.accounts.find((a) => norm(a.name) === key) ?? null;
}

function findCategoryByName(state, name, type) {
  const key = norm(name);
  return state.categories.find((c) => c.type === type && norm(c.name) === key) ?? null;
}

function ensureAccountIn(state, name) {
  const clean = String(name ?? '').trim() || 'Principal';
  const found = findAccountByName(state, clean);
  if (found) return found.id;
  const account = {
    id: uniqueId(state.accounts, `acc_${slug(clean)}`),
    name: clean.slice(0, 60),
    icon: 'wallet',
    color: PALETTE[state.accounts.length % PALETTE.length],
    initialBalance: 0,
    excluded: false,
    archived: false,
    order: nextOrder(state.accounts),
  };
  state.accounts.push(account);
  return account.id;
}

function ensureCategoryIn(state, name, type, group) {
  const clean = String(name ?? '').trim() || 'Otros';
  const found = findCategoryByName(state, clean, type);
  if (found) return found.id;
  const siblings = state.categories.filter((c) => c.type === type);
  const category = {
    id: uniqueId(state.categories, `cat_${type === 'income' ? 'i' : 'e'}_${slug(clean)}`),
    name: clean.slice(0, 60),
    type,
    icon: 'tag',
    color: PALETTE[state.categories.length % PALETTE.length],
    group: GROUPS.includes(group) ? group : defaultGroupFor(clean, type),
    order: nextOrder(siblings),
    archived: false,
  };
  state.categories.push(category);
  return category.id;
}

function uniqueId(list, base) {
  const ids = new Set(list.map((item) => item.id));
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

function nextOrder(list) {
  return list.reduce((max, item) => Math.max(max, Number.isFinite(item.order) ? item.order + 1 : 0), 0);
}

function legacyGroupLookup(categoryGroups) {
  const map = new Map();
  if (isPlainObject(categoryGroups)) {
    for (const [name, group] of Object.entries(categoryGroups)) {
      if (group === 'needs' || group === 'wants') map.set(norm(name), group);
    }
  }
  return map;
}

// Convierte un movimiento con el formato de Ahorro v2 / importer.js
// ({ id, date, time, type, category, account, amount, note, tags:'' }) al formato v3.
function legacyTransactionToV3(state, tx, groups, source) {
  if (!isPlainObject(tx) || !isDate(tx.date) || !['expense', 'income'].includes(tx.type) || !isMoney(tx.amount, false)) {
    return null;
  }
  const accountId = ensureAccountIn(state, tx.account);
  const categoryName = String(tx.category ?? '').trim() || 'Otros';
  const categoryId = ensureCategoryIn(state, categoryName, tx.type, groups?.get(norm(categoryName)));
  return {
    id: typeof tx.id === 'string' && tx.id ? tx.id : newId('t'),
    kind: tx.type,
    amount: tx.amount,
    accountId,
    categoryId,
    date: tx.date,
    time: isTime(tx.time) ? tx.time : '00:00',
    note: typeof tx.note === 'string' ? tx.note.trim() : '',
    tags: cleanTags(typeof tx.tags === 'string' || Array.isArray(tx.tags) ? tx.tags : []),
    photoIds: [],
    source,
    createdAt: new Date().toISOString(),
  };
}

function legacyTransferToV3(state, tr, source) {
  if (!isPlainObject(tr) || !isDate(tr.date) || !isMoney(tr.amount, false)) return null;
  const accountId = ensureAccountIn(state, tr.from);
  const toAccountId = ensureAccountIn(state, tr.to);
  if (accountId === toAccountId) return null;
  return {
    id: typeof tr.id === 'string' && tr.id ? tr.id : newId('t'),
    kind: 'transfer',
    amount: tr.amount,
    accountId,
    toAccountId,
    date: tr.date,
    time: isTime(tr.time) ? tr.time : '00:00',
    note: typeof tr.note === 'string' ? tr.note.trim() : '',
    tags: [],
    photoIds: [],
    source,
    createdAt: new Date().toISOString(),
  };
}

// Migra un estado de Ahorro (v1 o v2). No toca el objeto recibido.
export function migrateFromAhorro(legacy) {
  if (!isLegacyState(legacy)) return null;
  const source = clone(legacy);
  const state = emptyState();
  state.settings.salary = source.settings.salary;
  state.settings.fixedExpenses = source.settings.fixedExpenses;
  state.settings.split = {
    needs: source.settings.split.needs,
    wants: source.settings.split.wants,
    savings: source.settings.split.savings,
  };

  const groups = legacyGroupLookup(source.categoryGroups);
  // Los grupos elegidos en Ahorro se aplican también a las categorías iniciales.
  for (const category of state.categories) {
    if (category.type === 'expense' && groups.has(norm(category.name))) category.group = groups.get(norm(category.name));
  }

  const ids = new Set();
  const push = (tx) => {
    if (!tx || ids.has(tx.id)) return;
    ids.add(tx.id);
    state.transactions.push(tx);
  };

  for (const goal of source.goals) {
    if (!isPlainObject(goal) || !isName(goal.name)) continue;
    const migrated = {
      id: typeof goal.id === 'string' && goal.id ? goal.id : newId('g'),
      name: goal.name.trim(),
      target: isMoney(goal.target, false) ? goal.target : 100,
      deadline: isMonth(goal.deadline) ? goal.deadline : addMonths(currentMonth(), 12),
      priority: [1, 2, 3].includes(goal.priority) ? goal.priority : 2,
      createdAt: isDate(goal.createdAt) ? goal.createdAt : todayYmd(),
    };
    state.goals.push(migrated);
    for (const c of Array.isArray(goal.contributions) ? goal.contributions : []) {
      if (!isPlainObject(c) || !isDate(c.date) || !isNonZero(c.amount)) continue;
      push({
        id: typeof c.id === 'string' && c.id ? c.id : newId('c'),
        kind: 'contribution',
        amount: c.amount,
        accountId: 'acc_principal',
        goalId: migrated.id,
        date: c.date,
        time: '00:00',
        note: typeof c.note === 'string' ? c.note.trim() : '',
        tags: [],
        photoIds: [],
        source: 'ahorro',
        createdAt: new Date().toISOString(),
      });
    }
  }

  for (const tx of Array.isArray(source.transactions) ? source.transactions : []) {
    push(legacyTransactionToV3(state, tx, groups, 'gestor'));
  }
  for (const tr of Array.isArray(source.transfers) ? source.transfers : []) {
    push(legacyTransferToV3(state, tr, 'gestor'));
  }
  state.imports = (Array.isArray(source.imports) ? source.imports : []).filter(validImportEntry).slice(0, MAX_IMPORTS);
  state.tags = collectTags(state.transactions, []);
  state.goals = withGoalDefaults(state.goals);
  return state;
}

// ───────────────────────── validación v3 ─────────────────────────

function validSplit(split) {
  return (
    isPlainObject(split) &&
    ['needs', 'wants', 'savings'].every((k) => Number.isFinite(split[k]) && split[k] >= 0 && split[k] <= 100) &&
    split.needs + split.wants + split.savings === 100
  );
}

function validSettings(s, accounts) {
  return (
    isPlainObject(s) &&
    isMoney(s.salary) &&
    isMoney(s.fixedExpenses) &&
    validSplit(s.split) &&
    PERIODS.includes(s.defaultPeriod) &&
    Number.isInteger(s.monthStartDay) && s.monthStartDay >= 1 && s.monthStartDay <= 28 &&
    (s.weekStart === 0 || s.weekStart === 1) &&
    (s.defaultAccountId === null || accounts.some((a) => a.id === s.defaultAccountId)) &&
    BOOLEAN_SETTINGS.every((k) => typeof s[k] === 'boolean') &&
    THEMES.includes(s.theme) &&
    ['clasica', 'moderna', 'redondeada', 'maquina'].includes(s.font) &&
    ['s', 'm', 'l'].includes(s.textSize) &&
    (s.pin === null || (typeof s.pin === 'string' && s.pin.length > 0)) &&
    isPlainObject(s.bankAccounts) &&
    Object.entries(s.bankAccounts).every(([n, id]) => n.length > 0 && accounts.some((a) => a.id === id))
  );
}

function validAccount(a) {
  return (
    isPlainObject(a) && typeof a.id === 'string' && a.id.length > 0 && isName(a.name) &&
    typeof a.icon === 'string' && isColor(a.color) && Number.isSafeInteger(a.initialBalance) &&
    typeof a.excluded === 'boolean' && typeof a.archived === 'boolean' && Number.isFinite(a.order)
  );
}

function validCategory(c) {
  return (
    isPlainObject(c) && typeof c.id === 'string' && c.id.length > 0 && isName(c.name) &&
    (c.type === 'expense' || c.type === 'income') && typeof c.icon === 'string' && isColor(c.color) &&
    GROUPS.includes(c.group) && Number.isFinite(c.order) && typeof c.archived === 'boolean'
  );
}

function validGoal(g) {
  return (
    isPlainObject(g) && typeof g.id === 'string' && g.id.length > 0 && isName(g.name) &&
    isMoney(g.target, false) && (g.deadline === null || isMonth(g.deadline)) && [1, 2, 3].includes(g.priority) &&
    isDate(g.createdAt) && (g.accountId === null || (typeof g.accountId === 'string' && g.accountId.length > 0)) &&
    GOAL_MODES.includes(g.mode) && validShare(g.share) && isMoney(g.monthlyFixed) && isDate(g.startDate)
  );
}

function validShare(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

// Metas (fase 3): completa los campos nuevos sin tocar los que ya existen.
// Reparto por defecto: partes iguales entre las metas (100 / n, sin redondear,
// para que 3 metas den exactamente un tercio del ahorro cada una).
function withGoalDefaults(goals) {
  if (!Array.isArray(goals)) return goals;
  const equal = goals.length ? 100 / goals.length : 100;
  return goals.map((g) => {
    if (!isPlainObject(g)) return g;
    const createdAt = isDate(g.createdAt) ? g.createdAt : todayYmd();
    return {
      accountId: null,
      mode: 'share',
      share: equal,
      monthlyFixed: 0,
      startDate: createdAt,
      ...g,
      deadline: g.deadline === undefined ? null : g.deadline,
    };
  });
}

function validImportEntry(entry) {
  return (
    isPlainObject(entry) && typeof entry.at === 'string' && !Number.isNaN(Date.parse(entry.at)) &&
    typeof entry.fileName === 'string' && Number.isSafeInteger(entry.added) && entry.added >= 0 &&
    Number.isSafeInteger(entry.skipped) && entry.skipped >= 0 &&
    (entry.period == null || (isPlainObject(entry.period) && isDate(entry.period.from) && isDate(entry.period.to)))
  );
}

// Devuelve el mensaje de error o null si el movimiento es coherente con el estado.
function transactionProblem(tx, state) {
  if (!isPlainObject(tx) || typeof tx.id !== 'string' || !tx.id) return 'El movimiento no es válido.';
  if (!KINDS.includes(tx.kind)) return 'El tipo de movimiento no es válido.';
  if (!isDate(tx.date)) return 'La fecha no es válida.';
  if (!isTime(tx.time)) return 'La hora no es válida.';
  const account = state.accounts.find((a) => a.id === tx.accountId);
  if (!account) return 'La cuenta no existe.';
  if (tx.kind === 'contribution' || tx.kind === 'adjustment') {
    if (!isNonZero(tx.amount)) return 'El importe no es válido.';
  } else if (!isMoney(tx.amount, false)) {
    return 'El importe debe ser mayor que cero.';
  }
  if (tx.kind === 'expense' || tx.kind === 'income') {
    const category = state.categories.find((c) => c.id === tx.categoryId);
    if (!category) return 'Elige una categoría.';
    if (category.type !== tx.kind) return 'La categoría no corresponde al tipo de movimiento.';
  }
  if (tx.kind === 'transfer') {
    if (!state.accounts.some((a) => a.id === tx.toAccountId)) return 'La cuenta de destino no existe.';
    if (tx.toAccountId === tx.accountId) return 'Las cuentas de origen y destino deben ser distintas.';
  }
  if (tx.kind === 'contribution' && !state.goals.some((g) => g.id === tx.goalId)) return 'La meta no existe.';
  if (tx.purpose !== undefined && (!PURPOSES.includes(tx.purpose) || (tx.kind !== 'transfer' && tx.kind !== 'income'))) {
    return 'La marca del movimiento no es válida.';
  }
  if (typeof tx.note !== 'string') return 'La nota no es válida.';
  if (!Array.isArray(tx.tags) || !tx.tags.every((t) => typeof t === 'string')) return 'Las etiquetas no son válidas.';
  if (!Array.isArray(tx.photoIds) || tx.photoIds.length > MAX_PHOTOS || !tx.photoIds.every((p) => typeof p === 'string')) {
    return `Se admiten hasta ${MAX_PHOTOS} fotos.`;
  }
  if (!SOURCES.includes(tx.source)) return 'El origen del movimiento no es válido.';
  if (tx.bankRef !== undefined && (typeof tx.bankRef !== 'string' || tx.bankRef.length < 1 || tx.bankRef.length > 80)) return 'La referencia del banco no es válida.';
  if (tx.merchant !== undefined && (typeof tx.merchant !== 'string' || tx.merchant.length > 120)) return 'El comercio no es válido.';
  return null;
}

function recurringProblem(r, state) {
  if (!isPlainObject(r) || typeof r.id !== 'string' || !r.id) return 'El pago habitual no es válido.';
  if (!FREQS.includes(r.freq)) return 'La frecuencia no es válida.';
  if (!Number.isInteger(r.interval) || r.interval < 1 || r.interval > 365) return 'El intervalo no es válido.';
  if (!isDate(r.nextDate) || !isDate(r.startDate)) return 'La fecha no es válida.';
  if (r.endDate !== null && !isDate(r.endDate)) return 'La fecha de fin no es válida.';
  if (typeof r.auto !== 'boolean') return 'El pago habitual no es válido.';
  const t = r.template;
  if (!isPlainObject(t) || !RECURRING_KINDS.includes(t.kind)) return 'El tipo de pago habitual no es válido.';
  const probe = { ...t, id: 'probe', date: r.nextDate, time: '00:00', photoIds: [], source: 'recurring', note: t.note ?? '', tags: t.tags ?? [] };
  return transactionProblem(probe, state);
}

function validStateV3(state) {
  if (!isPlainObject(state) || state.version !== 3) return false;
  const lists = ['accounts', 'categories', 'tags', 'transactions', 'recurring', 'goals', 'imports'];
  if (!lists.every((key) => Array.isArray(state[key]))) return false;
  if (!state.accounts.length || !state.accounts.every(validAccount) || !uniq(state.accounts)) return false;
  if (!state.categories.every(validCategory) || !uniq(state.categories)) return false;
  if (!state.goals.every(validGoal) || !uniq(state.goals)) return false;
  if (!state.tags.every((t) => typeof t === 'string')) return false;
  if (!state.imports.every(validImportEntry)) return false;
  if (!validSettings(state.settings, state.accounts)) return false;
  if (!isPlainObject(state.merchantCategories) || !Object.entries(state.merchantCategories).every(([k, v]) => k.length > 0 && typeof v === 'string')) return false;
  if (!uniq(state.transactions) || state.transactions.some((tx) => transactionProblem(tx, state))) return false;
  if (!uniq(state.recurring) || state.recurring.some((r) => recurringProblem(r, state))) return false;
  return true;
}

function uniq(items) {
  return new Set(items.map((item) => item.id)).size === items.length;
}

// Completa campos que pueden faltar en una copia v3 (ajustes nuevos, etc.).
function completeV3(input) {
  if (!isPlainObject(input) || input.version !== 3) return input;
  const state = clone(input);
  state.settings = { ...clone(DEFAULT_SETTINGS), ...(isPlainObject(state.settings) ? state.settings : {}) };
  if (state.settings.theme === 'dark') state.settings.theme = 'tinta';
  if (state.settings.theme === 'light') state.settings.theme = 'papel';
  if (!isPlainObject(state.merchantCategories)) state.merchantCategories = {};
  if (isPlainObject(state.settings.bankAccounts) && Array.isArray(state.accounts)) {
    state.settings.bankAccounts = Object.fromEntries(
      Object.entries(state.settings.bankAccounts).filter(([, id]) => state.accounts.some((a) => isPlainObject(a) && a.id === id)),
    );
  }
  for (const key of ['tags', 'recurring', 'imports', 'goals', 'transactions']) {
    if (state[key] === undefined) state[key] = [];
  }
  state.goals = withGoalDefaults(state.goals);
  if (Array.isArray(state.goals) && Array.isArray(state.accounts)) {
    // Una meta enlazada a una cuenta que ya no existe queda sin enlazar.
    for (const g of state.goals) {
      if (isPlainObject(g) && g.accountId !== null && !state.accounts.some((a) => isPlainObject(a) && a.id === g.accountId)) g.accountId = null;
    }
  }
  if (Array.isArray(state.transactions)) {
    state.transactions = state.transactions.map((tx) =>
      isPlainObject(tx) ? { note: '', tags: [], photoIds: [], source: 'manual', time: '00:00', ...tx } : tx,
    );
  }
  if (Array.isArray(state.recurring)) {
    state.recurring = state.recurring.map((r) =>
      isPlainObject(r) ? { interval: 1, endDate: null, auto: true, startDate: r.nextDate, ...r } : r,
    );
  }
  return state;
}

// Acepta una copia v3 de Ledger o una copia v1/v2 de Ahorro. Devuelve un estado v3 o null.
function acceptAny(parsed) {
  if (isPlainObject(parsed) && parsed.version === 3) {
    const state = completeV3(parsed);
    if (!validStateV3(state)) return null;
    if (state.imports.length > MAX_IMPORTS) state.imports = state.imports.slice(0, MAX_IMPORTS);
    return state;
  }
  return migrateFromAhorro(parsed);
}

function readState() {
  const raw = readRaw();
  if (cache && cache.raw === raw && raw !== null) return clone(cache.state);
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      const state = acceptAny(parsed);
      if (state && parsed.version === 3) {
        const serialized = JSON.stringify(state);
        if (serialized !== raw) writeRaw(serialized);
        cache = { raw: serialized, state };
        return clone(state);
      }
    } catch {
      // Se trata como dañado más abajo.
    }
    // Estado dañado: se guarda aparte para no perderlo y se empieza de nuevo.
    writeKey(CORRUPT_KEY, raw);
  }

  let state = null;
  const legacyRaw = readKey(AHORRO_KEY);
  if (legacyRaw !== null) {
    try {
      state = migrateFromAhorro(JSON.parse(legacyRaw));
    } catch {
      state = null;
    }
  }
  if (!state) state = buildSeed();
  const serialized = JSON.stringify(state);
  writeRaw(serialized);
  cache = { raw: serialized, state };
  return clone(state);
}

function notify(state) {
  const snapshot = clone(state);
  for (const listener of [...listeners]) {
    try {
      listener(clone(snapshot));
    } catch {
      // Un suscriptor no debe impedir a los demás.
    }
  }
}

function persist(state) {
  state.tags = collectTags(state.transactions, state.tags);
  const serialized = JSON.stringify(state);
  writeRaw(serialized);
  cache = { raw: serialized, state: clone(state) };
  notify(state);
}

function collectTags(transactions, existing) {
  const out = [...existing];
  const seen = new Set(out.map(norm));
  for (const tx of transactions) {
    for (const tag of tx.tags ?? []) {
      if (!seen.has(norm(tag))) {
        seen.add(norm(tag));
        out.push(tag);
      }
    }
  }
  return out;
}

function needObject(input, message) {
  if (!isPlainObject(input)) fail(message);
  return input;
}

function pick(input, keys) {
  const out = {};
  for (const key of keys) if (Object.hasOwn(input, key)) out[key] = input[key];
  return out;
}

// ───────────────────────── estado general ─────────────────────────

export function load() {
  return readState();
}

export function getSettings() {
  return readState().settings;
}

export function saveSettings(partial) {
  needObject(partial, 'Los ajustes no son válidos.');
  if (Object.hasOwn(partial, 'split') && !isPlainObject(partial.split)) fail('Los ajustes no son válidos.');
  const state = readState();
  const allowed = pick(partial, Object.keys(DEFAULT_SETTINGS));
  const next = {
    ...state.settings,
    ...allowed,
    split: Object.hasOwn(allowed, 'split') ? { ...state.settings.split, ...allowed.split } : { ...state.settings.split },
  };
  if (!validSettings(next, state.accounts)) fail('Los ajustes no son válidos.');
  state.settings = next;
  persist(state);
  return clone(next);
}

// ───────────────────────── cuentas ─────────────────────────

const ACCOUNT_FIELDS = ['name', 'icon', 'color', 'initialBalance', 'excluded', 'archived', 'order'];

export function getAccounts(options = {}) {
  const includeArchived = Boolean(options?.includeArchived);
  return readState()
    .accounts.filter((a) => includeArchived || !a.archived)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es'));
}

export function getAccount(accountId) {
  return readState().accounts.find((a) => a.id === accountId) ?? null;
}

export function addAccount(input) {
  needObject(input, 'Los datos de la cuenta no son válidos.');
  const state = readState();
  const account = {
    id: newId('acc'),
    name: '',
    icon: 'wallet',
    color: PALETTE[state.accounts.length % PALETTE.length],
    initialBalance: 0,
    excluded: false,
    archived: false,
    order: nextOrder(state.accounts),
    ...pick(input, ACCOUNT_FIELDS),
  };
  account.name = typeof account.name === 'string' ? account.name.trim() : account.name;
  if (!validAccount(account)) fail('Los datos de la cuenta no son válidos.');
  if (findAccountByName(state, account.name)) fail('Ya existe una cuenta con ese nombre.');
  state.accounts.push(account);
  persist(state);
  return clone(account);
}

export function updateAccount(accountId, partial) {
  needObject(partial, 'Los datos de la cuenta no son válidos.');
  const state = readState();
  const index = state.accounts.findIndex((a) => a.id === accountId);
  if (index < 0) return null;
  const updated = { ...state.accounts[index], ...pick(partial, ACCOUNT_FIELDS) };
  if (typeof updated.name === 'string') updated.name = updated.name.trim();
  if (!validAccount(updated)) fail('Los datos de la cuenta no son válidos.');
  const dup = findAccountByName(state, updated.name);
  if (dup && dup.id !== accountId) fail('Ya existe una cuenta con ese nombre.');
  if (updated.archived && state.accounts.filter((a) => !a.archived && a.id !== accountId).length === 0) {
    fail('Debe quedar al menos una cuenta activa.');
  }
  state.accounts[index] = updated;
  if (updated.archived && state.settings.defaultAccountId === accountId) {
    state.settings.defaultAccountId = state.accounts.find((a) => !a.archived)?.id ?? null;
  }
  persist(state);
  return clone(updated);
}

export function reorderAccounts(ids) {
  return reorder('accounts', ids, () => true);
}

function accountInUse(state, accountId) {
  return (
    state.transactions.some((tx) => tx.accountId === accountId || tx.toAccountId === accountId) ||
    state.recurring.some((r) => r.template.accountId === accountId || r.template.toAccountId === accountId)
  );
}

// Qué hay en una cuenta antes de eliminarla: movimientos (count y suma de importes),
// pagos habituales, fotos de esos movimientos y metas enlazadas (goal.accountId).
export function accountUsage(accountId) {
  const state = readState();
  const uses = (t) => t.accountId === accountId || t.toAccountId === accountId;
  const txs = state.transactions.filter(uses);
  return {
    movements: txs.length,
    amount: txs.reduce((sum, tx) => sum + Math.abs(tx.amount), 0),
    recurring: state.recurring.filter((r) => uses(r.template)).length,
    photoIds: txs.flatMap((tx) => tx.photoIds ?? []),
    goals: state.goals.filter((g) => g.accountId === accountId).map((g) => ({ id: g.id, name: g.name })),
  };
}

// Sin movimientos: se elimina. Con movimientos: lanza error, salvo { reassignTo } (fusión:
// las transferencias que quedan de la cuenta a sí misma se eliminan) o { deleteMovements: true }
// (se borran sus movimientos y pagos habituales, incluidas las transferencias en que participa).
// Las metas enlazadas se desenlazan (accountId = null). Si era la cuenta por defecto, pasa a
// la primera que quede. Las fotos de los movimientos borrados las limpia quien llama
// (accountUsage(id).photoIds antes de eliminar).
export function removeAccount(accountId, options = {}) {
  const state = readState();
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) return false;
  if (state.accounts.length === 1) fail('Debe quedar al menos una cuenta.');
  const reassignTo = options?.reassignTo ?? null;
  const deleteMovements = options?.deleteMovements === true;
  if (accountInUse(state, accountId)) {
    if (deleteMovements) {
      const uses = (t) => t.accountId === accountId || t.toAccountId === accountId;
      state.transactions = state.transactions.filter((tx) => !uses(tx));
      state.recurring = state.recurring.filter((r) => !uses(r.template));
    } else {
      if (!reassignTo) fail('La cuenta tiene movimientos: elige otra cuenta para moverlos o elimínalos.');
      const target = state.accounts.find((a) => a.id === reassignTo);
      if (!target || target.id === accountId) fail('La cuenta de destino no es válida.');
      target.initialBalance += account.initialBalance;
      const swap = (value) => (value === accountId ? reassignTo : value);
      state.transactions = state.transactions
        .map((tx) => ({ ...tx, accountId: swap(tx.accountId), ...(tx.kind === 'transfer' ? { toAccountId: swap(tx.toAccountId) } : {}) }))
        .filter((tx) => !(tx.kind === 'transfer' && tx.accountId === tx.toAccountId));
      state.recurring = state.recurring
        .map((r) => ({
          ...r,
          template: {
            ...r.template,
            accountId: swap(r.template.accountId),
            ...(r.template.kind === 'transfer' ? { toAccountId: swap(r.template.toAccountId) } : {}),
          },
        }))
        .filter((r) => !(r.template.kind === 'transfer' && r.template.accountId === r.template.toAccountId));
    }
  }
  for (const goal of state.goals) if (goal.accountId === accountId) goal.accountId = null;
  for (const [number, id] of Object.entries(state.settings.bankAccounts)) if (id === accountId) delete state.settings.bankAccounts[number];
  state.accounts = state.accounts.filter((a) => a.id !== accountId);
  if (!state.accounts.some((a) => !a.archived)) state.accounts[0].archived = false;
  if (state.settings.defaultAccountId === accountId) {
    const first = state.accounts.filter((a) => !a.archived).sort((a, b) => a.order - b.order)[0];
    state.settings.defaultAccountId = first?.id ?? null;
  }
  persist(state);
  return true;
}

// Crea un ajuste para que el saldo de la cuenta pase a ser targetBalance. Devuelve el ajuste o null.
export function adjustBalance(accountId, targetBalance, options = {}) {
  if (!Number.isSafeInteger(targetBalance)) fail('El saldo no es válido.');
  const current = balances().byId[accountId];
  if (current === undefined) fail('La cuenta no existe.');
  const diff = targetBalance - current.balance;
  if (diff === 0) return null;
  return addTransaction({
    kind: 'adjustment',
    amount: diff,
    accountId,
    date: options.date ?? todayYmd(),
    time: options.time,
    note: options.note ?? 'Ajuste de saldo',
  });
}

// ───────────────────────── categorías ─────────────────────────

const CATEGORY_FIELDS = ['name', 'type', 'icon', 'color', 'group', 'order', 'archived'];

export function getCategories(options = {}) {
  const type = options?.type;
  const includeArchived = Boolean(options?.includeArchived);
  return readState()
    .categories.filter((c) => (!type || c.type === type) && (includeArchived || !c.archived))
    .sort((a, b) => (a.type === b.type ? 0 : a.type === 'expense' ? -1 : 1) || a.order - b.order || a.name.localeCompare(b.name, 'es'));
}

export function getCategory(categoryId) {
  return readState().categories.find((c) => c.id === categoryId) ?? null;
}

// Categorías de un tipo ordenadas por uso (más usadas primero), sin las archivadas.
export function getCategoriesByUse(type) {
  const state = readState();
  const counts = new Map();
  for (const tx of state.transactions) if (tx.categoryId) counts.set(tx.categoryId, (counts.get(tx.categoryId) ?? 0) + 1);
  return state.categories
    .filter((c) => c.type === type && !c.archived)
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.order - b.order);
}

export function addCategory(input) {
  needObject(input, 'Los datos de la categoría no son válidos.');
  const state = readState();
  const type = input.type;
  const category = {
    id: newId('cat'),
    name: '',
    type,
    icon: 'tag',
    color: PALETTE[state.categories.length % PALETTE.length],
    group: type === 'income' ? 'other' : 'wants',
    order: nextOrder(state.categories.filter((c) => c.type === type)),
    archived: false,
    ...pick(input, CATEGORY_FIELDS),
  };
  if (typeof category.name === 'string') category.name = category.name.trim();
  if (!validCategory(category)) fail('Los datos de la categoría no son válidos.');
  if (findCategoryByName(state, category.name, category.type)) fail('Ya existe una categoría con ese nombre.');
  state.categories.push(category);
  persist(state);
  return clone(category);
}

export function updateCategory(categoryId, partial) {
  needObject(partial, 'Los datos de la categoría no son válidos.');
  const state = readState();
  const index = state.categories.findIndex((c) => c.id === categoryId);
  if (index < 0) return null;
  const current = state.categories[index];
  const updated = { ...current, ...pick(partial, CATEGORY_FIELDS) };
  if (typeof updated.name === 'string') updated.name = updated.name.trim();
  if (!validCategory(updated)) fail('Los datos de la categoría no son válidos.');
  if (updated.type !== current.type && state.transactions.some((tx) => tx.categoryId === categoryId)) {
    fail('No se puede cambiar el tipo de una categoría con movimientos.');
  }
  const dup = findCategoryByName(state, updated.name, updated.type);
  if (dup && dup.id !== categoryId) fail('Ya existe una categoría con ese nombre.');
  state.categories[index] = updated;
  persist(state);
  return clone(updated);
}

export function reorderCategories(ids) {
  return reorder('categories', ids, () => true);
}

function reorder(key, ids, filter) {
  if (!Array.isArray(ids)) fail('El orden no es válido.');
  const state = readState();
  ids.forEach((itemId, index) => {
    const item = state[key].find((x) => x.id === itemId);
    if (item && filter(item)) item.order = index;
  });
  persist(state);
  return clone(state[key]);
}

// Sin movimientos: se elimina. Con movimientos: lanza error, salvo { reassignTo } del mismo tipo.
export function removeCategory(categoryId, options = {}) {
  const state = readState();
  const category = state.categories.find((c) => c.id === categoryId);
  if (!category) return false;
  const used =
    state.transactions.some((tx) => tx.categoryId === categoryId) ||
    state.recurring.some((r) => r.template.categoryId === categoryId);
  if (used) {
    const reassignTo = options?.reassignTo ?? null;
    if (!reassignTo) fail('La categoría tiene movimientos: elige otra para moverlos o archívala.');
    const target = state.categories.find((c) => c.id === reassignTo);
    if (!target || target.id === categoryId || target.type !== category.type) fail('La categoría de destino no es válida.');
    for (const tx of state.transactions) if (tx.categoryId === categoryId) tx.categoryId = reassignTo;
    for (const r of state.recurring) if (r.template.categoryId === categoryId) r.template.categoryId = reassignTo;
  }
  state.categories = state.categories.filter((c) => c.id !== categoryId);
  for (const [key, id] of Object.entries(state.merchantCategories)) if (id === categoryId) delete state.merchantCategories[key];
  persist(state);
  return true;
}

// Grupo de una categoría (por id o por nombre de gasto). Por defecto 'wants'.
export function getCategoryGroup(idOrName) {
  if (typeof idOrName !== 'string') return 'wants';
  const state = readState();
  const category =
    state.categories.find((c) => c.id === idOrName) ?? findCategoryByName(state, idOrName, 'expense');
  if (category) return category.group;
  return defaultGroupFor(idOrName, 'expense');
}

// Busca por nombre (sin tildes ni mayúsculas) o crea la cuenta. Devuelve su id.
export function ensureAccount(name) {
  const state = readState();
  const before = state.accounts.length;
  const accountId = ensureAccountIn(state, name);
  if (state.accounts.length !== before) persist(state);
  return accountId;
}

// Busca por nombre y tipo o crea la categoría. Devuelve su id.
export function ensureCategory(name, type = 'expense', group) {
  if (type !== 'expense' && type !== 'income') fail('El tipo de categoría no es válido.');
  const state = readState();
  const before = state.categories.length;
  const categoryId = ensureCategoryIn(state, name, type, group);
  if (state.categories.length !== before) persist(state);
  return categoryId;
}

// ───────────────────────── etiquetas ─────────────────────────

export function getTags() {
  return readState().tags;
}

export function addTag(tag) {
  const [clean] = cleanTags([String(tag ?? '')]);
  if (!clean) fail('La etiqueta no es válida.');
  const state = readState();
  if (!state.tags.some((t) => norm(t) === norm(clean))) state.tags.push(clean);
  persist(state);
  return clean;
}

export function renameTag(oldTag, newTag) {
  const [clean] = cleanTags([String(newTag ?? '')]);
  if (!clean) fail('La etiqueta no es válida.');
  const state = readState();
  const key = norm(oldTag);
  state.tags = state.tags.map((t) => (norm(t) === key ? clean : t));
  for (const tx of state.transactions) tx.tags = cleanTags(tx.tags.map((t) => (norm(t) === key ? clean : t)));
  for (const r of state.recurring) r.template.tags = cleanTags((r.template.tags ?? []).map((t) => (norm(t) === key ? clean : t)));
  state.tags = cleanTags(state.tags);
  persist(state);
  return clean;
}

// Quita la etiqueta de la lista y de todos los movimientos.
export function removeTag(tag) {
  const state = readState();
  const key = norm(tag);
  state.tags = state.tags.filter((t) => norm(t) !== key);
  for (const tx of state.transactions) tx.tags = tx.tags.filter((t) => norm(t) !== key);
  for (const r of state.recurring) r.template.tags = (r.template.tags ?? []).filter((t) => norm(t) !== key);
  persist(state);
  return true;
}

// ───────────────────────── movimientos ─────────────────────────

const TX_FIELDS = ['kind', 'amount', 'accountId', 'toAccountId', 'categoryId', 'goalId', 'purpose', 'date', 'time', 'note', 'tags', 'photoIds', 'source', 'bankRef', 'merchant'];

function shapeTransaction(raw, state) {
  const tx = {
    id: raw.id,
    kind: raw.kind,
    amount: raw.amount,
    accountId: raw.accountId ?? state.settings.defaultAccountId ?? state.accounts.find((a) => !a.archived)?.id,
    date: raw.date ?? todayYmd(),
    time: raw.time ?? nowTime(),
    note: typeof raw.note === 'string' ? raw.note.trim() : raw.note ?? '',
    tags: cleanTags(raw.tags),
    photoIds: raw.photoIds ?? [],
    source: raw.source ?? 'manual',
    createdAt: raw.createdAt ?? new Date().toISOString(),
  };
  if (raw.recurringId) tx.recurringId = raw.recurringId;
  if (raw.bankRef != null) tx.bankRef = raw.bankRef;
  if (raw.merchant != null) tx.merchant = raw.merchant;
  if (tx.kind === 'expense' || tx.kind === 'income') tx.categoryId = raw.categoryId;
  if (tx.kind === 'transfer') tx.toAccountId = raw.toAccountId;
  if (tx.kind === 'contribution') tx.goalId = raw.goalId;
  // Marca de metas (fase 3): solo transferencias o ingresos; null la quita.
  if ((tx.kind === 'transfer' || tx.kind === 'income') && raw.purpose != null) tx.purpose = raw.purpose;
  return tx;
}

function compareDesc(a, b) {
  return b.date.localeCompare(a.date) || b.time.localeCompare(a.time) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || a.id.localeCompare(b.id);
}

// Filtros: { from, to, ym, kind | kinds, accountId, categoryId, goalId, tag, search }.
export function getTransactions(filters = {}) {
  const f = isPlainObject(filters) ? filters : {};
  if (f.ym != null && !isMonth(f.ym)) fail('El mes no es válido.');
  const state = readState();
  const kinds = f.kinds ?? (f.kind ? [f.kind] : null);
  const search = f.search ? norm(f.search) : '';
  const catNames = new Map(state.categories.map((c) => [c.id, norm(c.name)]));
  return state.transactions
    .filter((tx) => {
      if (f.from && tx.date < f.from) return false;
      if (f.to && tx.date > f.to) return false;
      if (f.ym && tx.date.slice(0, 7) !== f.ym) return false;
      if (kinds && !kinds.includes(tx.kind)) return false;
      if (f.accountId && tx.accountId !== f.accountId && tx.toAccountId !== f.accountId) return false;
      if (f.categoryId && tx.categoryId !== f.categoryId) return false;
      if (f.goalId && tx.goalId !== f.goalId) return false;
      if (f.tag && !tx.tags.some((t) => norm(t) === norm(f.tag))) return false;
      if (search) {
        const haystack = [tx.note, ...tx.tags, catNames.get(tx.categoryId) ?? ''].map(norm).join(' ');
        if (!haystack.includes(search)) return false;
      }
      return true;
    })
    .sort(compareDesc);
}

export function getTransaction(txId) {
  return readState().transactions.find((tx) => tx.id === txId) ?? null;
}

export function addTransaction(input) {
  needObject(input, 'El movimiento no es válido.');
  const state = readState();
  const tx = shapeTransaction({ ...pick(input, TX_FIELDS), recurringId: input.recurringId, id: newId('t') }, state);
  const problem = transactionProblem(tx, state);
  if (problem) fail(problem);
  state.transactions.push(tx);
  persist(state);
  return clone(tx);
}

export function updateTransaction(txId, partial) {
  needObject(partial, 'El movimiento no es válido.');
  const state = readState();
  const index = state.transactions.findIndex((tx) => tx.id === txId);
  if (index < 0) return null;
  const current = state.transactions[index];
  const merged = { ...current, ...pick(partial, TX_FIELDS), id: current.id, createdAt: current.createdAt };
  const tx = shapeTransaction(merged, state);
  const problem = transactionProblem(tx, state);
  if (problem) fail(problem);
  state.transactions[index] = tx;
  persist(state);
  return clone(tx);
}

// Devuelve el movimiento eliminado (para que la vista borre sus fotos) o null.
export function removeTransaction(txId) {
  const state = readState();
  const index = state.transactions.findIndex((tx) => tx.id === txId);
  if (index < 0) return null;
  const [removed] = state.transactions.splice(index, 1);
  persist(state);
  return clone(removed);
}

// Copia un movimiento (sin fotos) con fecha de hoy salvo que se indique otra.
export function duplicateTransaction(txId, overrides = {}) {
  const source = getTransaction(txId);
  if (!source) return null;
  const { id: _id, createdAt: _c, recurringId: _r, ...rest } = source;
  return addTransaction({ ...rest, photoIds: [], source: 'manual', date: todayYmd(), time: nowTime(), ...overrides });
}

// Importación de movimientos. Acepta el formato v3 (kind, accountId, …) y el de
// importer.js / Ahorro v2 (type, category, account), creando cuentas y categorías
// que falten por nombre. Deduplica por id.
export function importTransactions(input) {
  needObject(input, 'Los movimientos importados no son válidos.');
  const transactions = input.transactions ?? [];
  const transfers = input.transfers ?? [];
  const fileName = input.fileName ?? '';
  const period = input.period ?? null;
  const source = SOURCES.includes(input.source) ? input.source : 'gestor';
  if (!Array.isArray(transactions) || !Array.isArray(transfers) || typeof fileName !== 'string') {
    fail('Los movimientos importados no son válidos.');
  }
  if (period !== null && !(isPlainObject(period) && isDate(period.from) && isDate(period.to))) {
    fail('Los movimientos importados no son válidos.');
  }
  const state = readState();
  const ids = new Set(state.transactions.map((tx) => tx.id));
  const fresh = [];
  let skipped = 0;
  const groups = new Map();
  const take = (tx) => {
    if (ids.has(tx.id)) {
      skipped += 1;
      return;
    }
    const problem = transactionProblem(tx, state);
    if (problem) fail(`Los movimientos importados no son válidos: ${problem}`);
    ids.add(tx.id);
    fresh.push(tx);
  };
  for (const item of transactions) {
    if (isPlainObject(item) && typeof item.id === 'string' && ids.has(item.id)) {
      skipped += 1;
      continue;
    }
    let tx;
    if (isPlainObject(item) && KINDS.includes(item.kind)) {
      tx = shapeTransaction({ ...item, source: item.source ?? source }, state);
      if (typeof item.id !== 'string' || !item.id) tx.id = newId('t');
    } else {
      tx = legacyTransactionToV3(state, item, groups, source);
    }
    if (!tx) fail('Los movimientos importados no son válidos.');
    take(tx);
  }
  for (const item of transfers) {
    if (isPlainObject(item) && typeof item.id === 'string' && ids.has(item.id)) {
      skipped += 1;
      continue;
    }
    const tx = legacyTransferToV3(state, item, source);
    if (!tx) fail('Los movimientos importados no son válidos.');
    take(tx);
  }
  state.transactions.push(...fresh);
  state.imports.unshift({
    at: new Date().toISOString(),
    fileName,
    added: fresh.length,
    skipped,
    period: period ? { from: period.from, to: period.to } : null,
  });
  if (state.imports.length > MAX_IMPORTS) state.imports.length = MAX_IMPORTS;
  persist(state);
  return { added: fresh.length, skipped };
}

// ───────────────────────── extracto del banco ─────────────────────────

export function getBankAccounts() {
  return clone(readState().settings.bankAccounts);
}

// Enlaza un número de cuenta del banco con una cuenta de la app (null lo quita).
export function setBankAccount(number, accountId) {
  const key = String(number ?? '').trim();
  if (!key || key.length > 40) fail('El número de cuenta no es válido.');
  const state = readState();
  if (accountId === null || accountId === undefined) {
    delete state.settings.bankAccounts[key];
  } else {
    if (!state.accounts.some((a) => a.id === accountId)) fail('La cuenta no existe.');
    state.settings.bankAccounts[key] = accountId;
  }
  persist(state);
  return clone(state.settings.bankAccounts);
}

export function getMerchantCategories() {
  return clone(readState().merchantCategories);
}

// Recuerda comercio → categoría (null la olvida).
export function setMerchantCategory(key, categoryId) {
  const merchantKey = String(key ?? '').trim();
  if (!merchantKey || merchantKey.length > 120) fail('El comercio no es válido.');
  const state = readState();
  if (categoryId === null || categoryId === undefined) {
    delete state.merchantCategories[merchantKey];
  } else {
    if (!state.categories.some((c) => c.id === categoryId)) fail('La categoría no existe.');
    state.merchantCategories[merchantKey] = categoryId;
  }
  persist(state);
  return clone(state.merchantCategories);
}

// Movimientos del banco aún en "Por clasificar", más recientes primero.
export function getPendingClassification() {
  const state = readState();
  const pending = new Set(state.categories.filter((c) => norm(c.name) === norm(PENDING_CATEGORY_NAME)).map((c) => c.id));
  return state.transactions.filter((tx) => tx.source === 'banco' && pending.has(tx.categoryId)).sort(compareDesc);
}

// Aplica un plan de importación del banco de forma atómica (una sola escritura).
export function applyBankPlan(input) {
  needObject(input, 'El plan del banco no es válido.');
  const matched = input.matched ?? [];
  const created = input.created ?? [];
  const fileName = input.fileName ?? '';
  const period = input.period ?? null;
  if (!Array.isArray(matched) || !Array.isArray(created) || typeof fileName !== 'string') fail('El plan del banco no es válido.');
  if (period !== null && !(isPlainObject(period) && isDate(period.from) && isDate(period.to))) fail('El plan del banco no es válido.');
  const state = readState();
  const refs = new Set(state.transactions.map((tx) => tx.bankRef).filter(Boolean));
  let skipped = 0;
  let matchedCount = 0;
  const usedTx = new Set();
  for (const m of matched) {
    const tx = isPlainObject(m) ? state.transactions.find((t) => t.id === m.txId) : null;
    if (!tx || typeof m.bankRef !== 'string') fail('El plan del banco no es válido: movimiento no encontrado.');
    if (usedTx.has(tx.id)) fail('El plan del banco no es válido: movimiento repetido.');
    usedTx.add(tx.id);
    if (refs.has(m.bankRef)) {
      skipped += 1;
      continue;
    }
    tx.bankRef = m.bankRef;
    if (m.merchant != null) tx.merchant = m.merchant;
    const problem = transactionProblem(tx, state);
    if (problem) fail(`El plan del banco no es válido: ${problem}`);
    refs.add(m.bankRef);
    matchedCount += 1;
  }
  const fresh = [];
  for (const item of created) {
    const raw = isPlainObject(item) ? (isPlainObject(item.tx) ? item.tx : item) : null;
    if (!raw || !KINDS.includes(raw.kind)) fail('El plan del banco no es válido.');
    if (typeof raw.bankRef === 'string' && refs.has(raw.bankRef)) {
      skipped += 1;
      continue;
    }
    const draft = { ...raw, source: 'banco' };
    if ((raw.kind === 'expense' || raw.kind === 'income') && !raw.categoryId) {
      const name = String(raw.categoryName ?? '').trim() || PENDING_CATEGORY_NAME;
      draft.categoryId = ensureCategoryIn(state, name, raw.kind, 'other');
    }
    const tx = shapeTransaction({ ...draft, id: newId('t') }, state);
    const problem = transactionProblem(tx, state);
    if (problem) fail(`El plan del banco no es válido: ${problem}`);
    if (tx.bankRef) refs.add(tx.bankRef);
    fresh.push(tx);
  }
  state.transactions.push(...fresh);
  state.imports.unshift({
    at: new Date().toISOString(),
    fileName,
    added: fresh.length,
    skipped,
    period: period ? { from: period.from, to: period.to } : null,
  });
  if (state.imports.length > MAX_IMPORTS) state.imports.length = MAX_IMPORTS;
  persist(state);
  return { matched: matchedCount, added: fresh.length, skipped };
}

export function getImports() {
  return readState().imports;
}

export function getMonths() {
  const months = new Set(readState().transactions.map((tx) => tx.date.slice(0, 7)));
  return [...months].sort((a, b) => b.localeCompare(a));
}

// Borra todos los movimientos y el historial de importaciones (conserva cuentas,
// categorías, metas y ajustes). Los pagos habituales se conservan.
export function clearTransactions() {
  const state = readState();
  state.transactions = [];
  state.imports = [];
  persist(state);
}

// ───────────────────────── saldos ─────────────────────────

// Efecto de un movimiento sobre el saldo de una cuenta.
export function effectOn(tx, accountId) {
  let delta = 0;
  if (tx.accountId === accountId) {
    if (tx.kind === 'income' || tx.kind === 'adjustment') delta += tx.amount;
    else delta -= tx.amount; // expense, transfer (sale), contribution (retiro: amount < 0 → suma)
  }
  if (tx.kind === 'transfer' && tx.toAccountId === accountId) delta += tx.amount;
  return delta;
}

// Saldos al final del rango (range.to, inclusive) y variación dentro del rango.
// Sin rango: saldo actual con todos los movimientos. Devuelve
// { total, accounts:[{...cuenta, balance, change}], byId:{ id: {balance, change} } }.
// total suma las cuentas no excluidas (incluidas las archivadas, que siguen teniendo saldo).
export function balances(range = null) {
  const state = readState();
  const from = range?.from ?? null;
  const to = range?.to ?? null;
  const byId = {};
  for (const account of state.accounts) byId[account.id] = { balance: account.initialBalance, change: 0 };
  for (const tx of state.transactions) {
    if (to && tx.date > to) continue;
    const inRange = !from || tx.date >= from;
    for (const accountId of [tx.accountId, tx.toAccountId]) {
      if (!accountId || !byId[accountId]) continue;
      const delta = effectOn(tx, accountId);
      byId[accountId].balance += delta;
      if (inRange) byId[accountId].change += delta;
    }
  }
  const accounts = state.accounts
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((a) => ({ ...a, ...byId[a.id] }));
  const total = accounts.filter((a) => !a.excluded).reduce((sum, a) => sum + a.balance, 0);
  const totalChange = accounts.filter((a) => !a.excluded).reduce((sum, a) => sum + a.change, 0);
  return { total, totalChange, accounts, byId };
}

// ───────────────────────── metas ─────────────────────────

function goalWithSaved(goal, transactions) {
  const contributions = transactions
    .filter((tx) => tx.kind === 'contribution' && tx.goalId === goal.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    .map((tx) => ({ id: tx.id, date: tx.date, amount: tx.amount, note: tx.note, accountId: tx.accountId }));
  return { ...goal, saved: contributions.reduce((s, c) => s + c.amount, 0), contributions };
}

// Las metas incluyen `saved` y `contributions` (derivados de las transacciones
// kind 'contribution'), compatibles con js/plan.js.
function byGoalOrder(a, b) {
  return a.priority - b.priority || (a.deadline ?? '9999-99').localeCompare(b.deadline ?? '9999-99');
}

export function getGoals() {
  const state = readState();
  return state.goals
    .map((g) => goalWithSaved(g, state.transactions))
    .sort(byGoalOrder);
}

export function getGoal(goalId) {
  const state = readState();
  const goal = state.goals.find((g) => g.id === goalId);
  return goal ? goalWithSaved(goal, state.transactions) : null;
}

const GOAL_FIELDS = ['name', 'target', 'deadline', 'priority', 'accountId', 'mode', 'share', 'monthlyFixed', 'startDate'];

function goalFields(input, state, base = {}) {
  const goal = { ...base, ...pick(input, GOAL_FIELDS) };
  if (goal.deadline === undefined || goal.deadline === '') goal.deadline = null;
  if (goal.accountId === undefined || goal.accountId === '') goal.accountId = null;
  if (goal.share !== undefined && goal.share !== null) goal.share = Number(goal.share);
  if (
    !isName(goal.name) || !isMoney(goal.target, false) || !(goal.deadline === null || isMonth(goal.deadline)) ||
    ![1, 2, 3].includes(goal.priority) || !GOAL_MODES.includes(goal.mode) || !validShare(goal.share) ||
    !isMoney(goal.monthlyFixed) || !isDate(goal.startDate)
  ) {
    fail('Los datos de la meta no son válidos.');
  }
  if (goal.accountId !== null && !state.accounts.some((a) => a.id === goal.accountId)) fail('La cuenta de la meta no existe.');
  goal.name = goal.name.trim();
  return goal;
}

// Crea la cuenta «Ahorro · <meta>» (nombre único) dentro del estado dado.
function createGoalAccount(state, goalName, initialBalance) {
  const base = `Ahorro · ${goalName}`.slice(0, 60);
  let name = base;
  for (let n = 2; findAccountByName(state, name); n += 1) name = `${base.slice(0, 56)} ${n}`;
  const account = {
    id: newId('acc'),
    name,
    icon: 'piggy',
    color: PALETTE[state.accounts.length % PALETTE.length],
    initialBalance,
    excluded: false,
    archived: false,
    order: nextOrder(state.accounts),
  };
  state.accounts.push(account);
  return account;
}

// Lo ahorrado ahora en una meta, para saber cuáles siguen activas (no completadas).
function savedNow(state, goal) {
  if (goal.accountId) {
    const account = state.accounts.find((a) => a.id === goal.accountId);
    if (!account) return 0;
    return state.transactions.reduce((sum, tx) => sum + effectOn(tx, account.id), account.initialBalance);
  }
  return state.transactions.filter((tx) => tx.kind === 'contribution' && tx.goalId === goal.id).reduce((s, tx) => s + tx.amount, 0);
}

// Partes iguales entre las metas activas en modo 'share' (las completadas quedan en 0).
function splitEqually(state) {
  const share = state.goals.filter((g) => g.mode === 'share');
  const active = share.filter((g) => savedNow(state, g) < g.target);
  const pool = active.length ? active : share;
  for (const g of share) g.share = pool.includes(g) ? 100 / pool.length : 0;
}

// input: { name, target, deadline?: 'YYYY-MM'|null, priority?, accountId?, createAccount?,
//          initialBalance?, mode?: 'share'|'fixed', share?, monthlyFixed?, startDate? }.
// Sin `share` en modo 'share' se reparte el ahorro en partes iguales entre las metas.
export function addGoal(input) {
  needObject(input, 'Los datos de la meta no son válidos.');
  const state = readState();
  const equal = (input.mode ?? 'share') === 'share' && (input.share === undefined || input.share === null);
  const fields = goalFields(
    { priority: 2, mode: 'share', monthlyFixed: 0, startDate: todayYmd(), ...input, share: equal ? 0 : input.share, accountId: input.createAccount ? null : input.accountId },
    state,
  );
  const goal = { id: newId('g'), ...fields, createdAt: todayYmd() };
  if (input.createAccount) {
    const initial = Number.isSafeInteger(input.initialBalance) && input.initialBalance >= 0 ? input.initialBalance : 0;
    goal.accountId = createGoalAccount(state, goal.name, initial).id;
  }
  state.goals.push(goal);
  if (equal) splitEqually(state);
  persist(state);
  return goalWithSaved(state.goals.find((g) => g.id === goal.id), state.transactions);
}

export function updateGoal(goalId, partial) {
  needObject(partial, 'Los datos de la meta no son válidos.');
  const state = readState();
  const index = state.goals.findIndex((g) => g.id === goalId);
  if (index < 0) return null;
  const updated = goalFields(partial, state, state.goals[index]);
  state.goals[index] = updated;
  persist(state);
  return goalWithSaved(updated, state.transactions);
}

// Reparte el ahorro en partes iguales entre las metas activas en modo 'share'.
export function splitGoalsEqually() {
  const state = readState();
  splitEqually(state);
  persist(state);
  return getGoals();
}

// shares: { [goalId]: porcentaje 0–100 }. Las metas indicadas pasan a modo 'share'.
export function setGoalShares(shares) {
  needObject(shares, 'El reparto no es válido.');
  const state = readState();
  for (const [goalId, value] of Object.entries(shares)) {
    const goal = state.goals.find((g) => g.id === goalId);
    if (!goal) fail('La meta no existe.');
    const share = Number(value);
    if (!validShare(share)) fail('Cada porcentaje debe estar entre 0 y 100.');
    goal.share = share;
    goal.mode = 'share';
  }
  persist(state);
  return getGoals();
}

// Enlaza una meta con una cuenta: { accountId } o { createAccount: true } (crea
// «Ahorro · <meta>» con saldo inicial = lo ahorrado hasta ahora en la meta).
export function linkGoalAccount(goalId, options = {}) {
  needObject(options, 'Los datos no son válidos.');
  const state = readState();
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) fail('La meta no existe.');
  if (options.createAccount) {
    const saved = Math.max(0, savedNow(state, { ...goal, accountId: null }));
    goal.accountId = createGoalAccount(state, goal.name, saved).id;
  } else {
    if (!state.accounts.some((a) => a.id === options.accountId)) fail('La cuenta no existe.');
    goal.accountId = options.accountId;
  }
  persist(state);
  return goalWithSaved(goal, state.transactions);
}

// Metas con sus cálculos (plan.goalProgress) en `stats`: saldo, aportado, sacado,
// repuesto, debesReponer, aporteMensual, mesesRestantes, fechaEstimada, aTiempo…
export function getGoalsStats(today = todayYmd()) {
  const state = readState();
  const byId = balances().byId;
  return state.goals
    .map((g) => goalWithSaved(g, state.transactions))
    .sort(byGoalOrder)
    .map((goal) => {
      const account = goal.accountId ? state.accounts.find((a) => a.id === goal.accountId) ?? null : null;
      const stats = goalProgress(goal, {
        settings: state.settings,
        transactions: state.transactions,
        account,
        balance: account ? byId[account.id]?.balance ?? 0 : 0,
        today,
      });
      return { ...goal, account: account ? clone(account) : null, stats };
    });
}

export function getGoalStats(goalId, today = todayYmd()) {
  return getGoalsStats(today).find((g) => g.id === goalId) ?? null;
}

// Suma de lo que hay que reponer en todas las metas (centavos).
export function totalDebesReponer(today = todayYmd()) {
  return getGoalsStats(today).reduce((sum, g) => sum + g.stats.debesReponer, 0);
}

// Elimina la meta y sus aportes (el dinero vuelve a las cuentas).
export function removeGoal(goalId) {
  const state = readState();
  const index = state.goals.findIndex((g) => g.id === goalId);
  if (index < 0) return false;
  state.goals.splice(index, 1);
  state.transactions = state.transactions.filter((tx) => tx.goalId !== goalId);
  state.recurring = state.recurring.filter((r) => r.template.goalId !== goalId);
  persist(state);
  return true;
}

// Aporte (amount > 0) o retiro (amount < 0): crea una transacción 'contribution'.
export function addContribution(goalId, input) {
  needObject(input, 'El aporte no es válido.');
  const state = readState();
  if (!state.goals.some((g) => g.id === goalId)) fail('La meta no existe.');
  if (!isDate(input.date) || !isNonZero(input.amount)) fail('El aporte no es válido.');
  const tx = addTransaction({
    kind: 'contribution',
    goalId,
    amount: input.amount,
    accountId: input.accountId,
    date: input.date,
    time: input.time,
    note: input.note ?? '',
    tags: input.tags,
  });
  return { id: tx.id, date: tx.date, amount: tx.amount, note: tx.note, accountId: tx.accountId };
}

export function removeContribution(goalId, txId) {
  const tx = getTransaction(txId);
  if (!tx || tx.kind !== 'contribution' || tx.goalId !== goalId) return false;
  return removeTransaction(txId) !== null;
}

// ───────────────────────── pagos habituales ─────────────────────────

const TEMPLATE_FIELDS = ['kind', 'amount', 'accountId', 'toAccountId', 'categoryId', 'goalId', 'note', 'tags'];

function anchorDay(r) {
  return parts(r.startDate)[2];
}

// Fecha siguiente a `date` para un pago habitual.
export function nextOccurrence(r, date) {
  const interval = r.interval ?? 1;
  switch (r.freq) {
    case 'daily':
      return addDays(date, interval);
    case 'weekly':
      return addDays(date, 7 * interval);
    case 'monthly':
      return addMonthsClamped(date, interval, anchorDay(r));
    case 'yearly':
      return addMonthsClamped(date, 12 * interval, anchorDay(r));
    default:
      fail('La frecuencia no es válida.');
  }
  return date;
}

function shapeRecurring(raw, state) {
  const t = isPlainObject(raw.template) ? raw.template : {};
  const template = {
    kind: t.kind,
    amount: t.amount,
    accountId: t.accountId ?? state.settings.defaultAccountId ?? state.accounts[0]?.id,
    note: typeof t.note === 'string' ? t.note.trim() : '',
    tags: cleanTags(t.tags),
  };
  if (t.kind === 'expense' || t.kind === 'income') template.categoryId = t.categoryId;
  if (t.kind === 'transfer') template.toAccountId = t.toAccountId;
  if (t.kind === 'contribution') template.goalId = t.goalId;
  const nextDate = raw.nextDate ?? todayYmd();
  return {
    id: raw.id,
    template,
    freq: raw.freq ?? 'monthly',
    interval: raw.interval ?? 1,
    startDate: raw.startDate ?? nextDate,
    nextDate,
    endDate: raw.endDate ?? null,
    auto: raw.auto ?? true,
  };
}

export function getRecurring() {
  return readState().recurring.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}

export function getRecurringItem(recurringId) {
  return readState().recurring.find((r) => r.id === recurringId) ?? null;
}

export function addRecurring(input) {
  needObject(input, 'El pago habitual no es válido.');
  const state = readState();
  const r = shapeRecurring({ ...pick(input, ['template', 'freq', 'interval', 'nextDate', 'endDate', 'auto']), id: newId('r') }, state);
  r.startDate = r.nextDate;
  const problem = recurringProblem(r, state);
  if (problem) fail(problem);
  state.recurring.push(r);
  persist(state);
  return clone(r);
}

export function updateRecurring(recurringId, partial) {
  needObject(partial, 'El pago habitual no es válido.');
  const state = readState();
  const index = state.recurring.findIndex((r) => r.id === recurringId);
  if (index < 0) return null;
  const current = state.recurring[index];
  const template = isPlainObject(partial.template) ? { ...current.template, ...pick(partial.template, TEMPLATE_FIELDS) } : current.template;
  const merged = { ...current, ...pick(partial, ['freq', 'interval', 'nextDate', 'endDate', 'auto']), template };
  // Si cambia la fecha o la frecuencia, el día ancla pasa a ser el de la nueva fecha.
  if (Object.hasOwn(partial, 'nextDate') || Object.hasOwn(partial, 'freq')) merged.startDate = merged.nextDate;
  const r = shapeRecurring(merged, state);
  const problem = recurringProblem(r, state);
  if (problem) fail(problem);
  state.recurring[index] = r;
  persist(state);
  return clone(r);
}

// Elimina la plantilla; los movimientos ya generados se conservan.
export function removeRecurring(recurringId) {
  const state = readState();
  const before = state.recurring.length;
  state.recurring = state.recurring.filter((r) => r.id !== recurringId);
  if (state.recurring.length === before) return false;
  persist(state);
  return true;
}

// Próximos vencimientos: [{ recurringId, date, template }] ordenados por fecha.
export function upcomingRecurring(fromDate = todayYmd(), limit = 10) {
  const out = [];
  for (const r of readState().recurring) {
    let date = r.nextDate;
    let guard = 0;
    while (date < fromDate && guard++ < MAX_RECURRING_RUN) date = nextOccurrence(r, date);
    for (let i = 0; i < limit && (!r.endDate || date <= r.endDate); i += 1) {
      out.push({ recurringId: r.id, date, template: clone(r.template), auto: r.auto });
      date = nextOccurrence(r, date);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, limit);
}

// Genera los movimientos vencidos (nextDate <= today) de los pagos habituales automáticos.
// Idempotente: avanza nextDate y no repite ids ya existentes. Devuelve los creados.
export function runRecurring(today = todayYmd()) {
  if (!isDate(today)) fail('La fecha no es válida.');
  const state = readState();
  const ids = new Set(state.transactions.map((tx) => tx.id));
  const created = [];
  let changed = false;
  for (const r of state.recurring) {
    if (!r.auto) continue;
    let guard = 0;
    while (r.nextDate <= today && (!r.endDate || r.nextDate <= r.endDate) && guard++ < MAX_RECURRING_RUN) {
      const txId = `rec_${r.id}_${r.nextDate}`;
      if (!ids.has(txId)) {
        const tx = shapeTransaction(
          { ...clone(r.template), id: txId, date: r.nextDate, time: '00:00', source: 'recurring', recurringId: r.id, photoIds: [] },
          state,
        );
        // Si la plantilla apunta a algo que ya no existe, se salta esa fecha sin romper.
        if (!transactionProblem(tx, state)) {
          state.transactions.push(tx);
          created.push(tx);
        }
        ids.add(txId);
      }
      r.nextDate = nextOccurrence(r, r.nextDate);
      changed = true;
    }
  }
  if (changed) persist(state);
  return clone(created);
}

// ───────────────────────── copia de seguridad ─────────────────────────

export function exportJSON() {
  return JSON.stringify(readState(), null, 2);
}

// Acepta una copia de Ledger (v3) o de Ahorro (v1/v2) y REEMPLAZA el estado.
export function importJSON(value) {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      fail('La copia no es válida.');
    }
  }
  const state = acceptAny(parsed);
  if (!state) fail('La copia no es válida.');
  persist(state);
  return load();
}

// Lee la copia de Ahorro guardada en este mismo origen (sin modificarla) y la migra.
// Devuelve el estado migrado (sin guardarlo) o null si no hay.
export function readAhorroState() {
  const raw = readKey(AHORRO_KEY);
  if (raw === null) return null;
  try {
    return migrateFromAhorro(JSON.parse(raw));
  } catch {
    return null;
  }
}

// Borra todo y vuelve al estado inicial (sin migrar de nuevo desde Ahorro).
export function resetAll() {
  clearRaw();
  const state = emptyState();
  persist(state);
  return clone(state);
}

export function onChange(listener) {
  if (typeof listener !== 'function') fail('El suscriptor no es válido.');
  listeners.add(listener);
  return () => listeners.delete(listener);
}
