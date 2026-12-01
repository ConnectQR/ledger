import assert from 'node:assert/strict';
import test from 'node:test';

import * as plan from '../js/plan.js';

class LocalStorageMock {
  #items = new Map();
  getItem(key) {
    return this.#items.has(key) ? this.#items.get(key) : null;
  }
  setItem(key, value) {
    this.#items.set(key, String(value));
  }
  removeItem(key) {
    this.#items.delete(key);
  }
  clear() {
    this.#items.clear();
  }
}

let moduleNumber = 0;

async function freshStore(localStorage = new LocalStorageMock()) {
  globalThis.localStorage = localStorage;
  moduleNumber += 1;
  return import(`../js/store.js?goals=${moduleNumber}`);
}

const TODAY = '2026-12-10';

// Caso del dueño: sueldo 2700, ahorro 20 %, 3 metas en partes iguales.
async function ownerCase() {
  const store = await freshStore();
  store.resetAll();
  store.saveSettings({ salary: 270000, split: { needs: 50, wants: 30, savings: 20 } });
  const a = store.addGoal({ name: 'Moto', target: 180000, createAccount: true, startDate: '2026-12-01' });
  const b = store.addGoal({ name: 'Viaje', target: 90000, createAccount: true, startDate: '2026-12-01' });
  const c = store.addGoal({ name: 'Fondo', target: 360000, createAccount: true, startDate: '2026-12-01' });
  return { store, a, b, c, main: store.getSettings().defaultAccountId };
}

const statsOf = (store, id) => store.getGoalStats(id, TODAY).stats;

test('caso del dueño: 3 metas en partes iguales → Bs 180 cada una', async () => {
  const { store, a, b, c } = await ownerCase();
  const goals = store.getGoals();
  assert.equal(goals.length, 3);
  assert.ok(plan.sharesOk(goals), 'los repartos suman 100 %');
  for (const id of [a.id, b.id, c.id]) assert.equal(statsOf(store, id).aporteMensual, 18000);
  // Cada meta vive en su cuenta «Ahorro · <meta>».
  const account = store.getAccount(store.getGoal(a.id).accountId);
  assert.equal(account.name, 'Ahorro · Moto');
  assert.equal(account.initialBalance, 0);
});

test('aporte, salida y reposición: debesReponer 180 → 80', async () => {
  const { store, a, main } = await ownerCase();
  const acc = store.getGoal(a.id).accountId;
  store.addTransaction({ kind: 'transfer', amount: 18000, accountId: main, toAccountId: acc, purpose: 'aporte', date: '2026-12-02' });
  let s = statsOf(store, a.id);
  assert.equal(s.saldo, 18000);
  assert.equal(s.aportado, 18000);
  assert.equal(s.aporteDelMesHecho, true);
  assert.equal(s.debesReponer, 0);

  store.addTransaction({ kind: 'transfer', amount: 18000, accountId: acc, toAccountId: main, date: '2026-12-05' });
  s = statsOf(store, a.id);
  assert.equal(s.saldo, 0);
  assert.equal(s.sacado, 18000);
  assert.equal(s.debesReponer, 18000);

  store.addTransaction({ kind: 'transfer', amount: 10000, accountId: main, toAccountId: acc, purpose: 'reposicion', date: '2026-12-06' });
  s = statsOf(store, a.id);
  assert.equal(s.repuesto, 10000);
  assert.equal(s.aportado, 18000, 'la reposición no cuenta como aporte');
  assert.equal(s.debesReponer, 8000);
  assert.equal(store.totalDebesReponer(TODAY), 8000);

  // Un gasto pagado desde la cuenta de la meta también es una salida.
  const food = store.getCategories().find((cat) => cat.type === 'expense').id;
  store.addTransaction({ kind: 'expense', amount: 2000, accountId: acc, categoryId: food, date: '2026-12-07' });
  assert.equal(statsOf(store, a.id).debesReponer, 10000);
});

test('la marca purpose solo vale en transferencias e ingresos', async () => {
  const { store, a, main } = await ownerCase();
  const acc = store.getGoal(a.id).accountId;
  const food = store.getCategories().find((cat) => cat.type === 'expense').id;
  const expense = store.addTransaction({ kind: 'expense', amount: 100, accountId: acc, categoryId: food, purpose: 'aporte' });
  assert.equal(expense.purpose, undefined, 'un gasto no guarda la marca');
  assert.throws(() => store.addTransaction({ kind: 'transfer', amount: 100, accountId: main, toAccountId: acc, purpose: 'otra' }), Error);
  const tr = store.addTransaction({ kind: 'transfer', amount: 100, accountId: main, toAccountId: acc, purpose: 'aporte' });
  // Editar sin tocar la marca la conserva; null la quita.
  assert.equal(store.updateTransaction(tr.id, { amount: 200 }).purpose, 'aporte');
  assert.equal(store.updateTransaction(tr.id, { purpose: null }).purpose, undefined);
});

test('subir el sueldo a 3000 actualiza el aporte a Bs 200 cada una', async () => {
  const { store, a, b, c } = await ownerCase();
  store.saveSettings({ salary: 300000 });
  for (const id of [a.id, b.id, c.id]) assert.equal(statsOf(store, id).aporteMensual, 20000);
});

test('mesesRestantes, fechaEstimada y llegada a tiempo', async () => {
  const { store, a, main } = await ownerCase();
  const acc = store.getGoal(a.id).accountId;
  store.addTransaction({ kind: 'transfer', amount: 36000, accountId: main, toAccountId: acc, purpose: 'aporte', date: '2026-12-02' });
  let s = statsOf(store, a.id); // objetivo 1800, saldo 360, 180/mes → 8 meses
  assert.equal(s.mesesRestantes, 8);
  assert.equal(s.fechaEstimada, '2027-08');
  assert.equal(s.aTiempo, null, 'sin fecha límite no se evalúa');

  store.updateGoal(a.id, { deadline: '2027-04' });
  s = statsOf(store, a.id);
  assert.equal(s.aTiempo, false);
  assert.equal(s.necesarioAlMes, 36000, '1440 en 4 meses');
  store.updateGoal(a.id, { deadline: '2027-10' });
  assert.equal(statsOf(store, a.id).aTiempo, true);

  // Aporte 0 → nunca llega.
  store.saveSettings({ salary: 0 });
  s = statsOf(store, a.id);
  assert.equal(s.mesesRestantes, Infinity);
  assert.equal(s.fechaEstimada, null);
});

test('modo fijo: el aporte no depende del sueldo', async () => {
  const { store, a } = await ownerCase();
  store.updateGoal(a.id, { mode: 'fixed', monthlyFixed: 25000 });
  assert.equal(statsOf(store, a.id).aporteMensual, 25000);
  store.saveSettings({ salary: 500000 });
  assert.equal(statsOf(store, a.id).aporteMensual, 25000);
  // Repartir igual reparte entre las que siguen en modo 'share'.
  store.splitGoalsEqually();
  const shares = store.getGoals().filter((g) => g.mode === 'share').map((g) => g.share);
  assert.deepEqual(shares.map((x) => Math.round(x)), [50, 50]);
  assert.ok(plan.sharesOk(store.getGoals()));
});

test('reparto editable: setGoalShares y aviso si no suma 100 %', async () => {
  const { store, a, b, c } = await ownerCase();
  store.setGoalShares({ [a.id]: 50, [b.id]: 30, [c.id]: 10 });
  assert.equal(plan.sharesTotal(store.getGoals()), 90);
  assert.equal(plan.sharesOk(store.getGoals()), false);
  assert.equal(statsOf(store, a.id).aporteMensual, 27000);
  assert.throws(() => store.setGoalShares({ [a.id]: 120 }), Error);
  store.splitGoalsEqually();
  assert.equal(plan.sharesOk(store.getGoals()), true);
});

test('migración: una meta antigua conserva lo ahorrado y se puede enlazar', async () => {
  const storage = new LocalStorageMock();
  const old = {
    version: 3,
    settings: { salary: 270000, fixedExpenses: 160000, split: { needs: 50, wants: 30, savings: 20 } },
    accounts: [{ id: 'acc_principal', name: 'Principal', icon: 'wallet', color: '#e0542e', initialBalance: 100000, excluded: false, archived: false, order: 0 }],
    categories: [],
    tags: [],
    transactions: [
      { id: 'c1', kind: 'contribution', amount: 30000, accountId: 'acc_principal', goalId: 'g_old', date: '2026-10-01', time: '00:00', note: '', tags: [], photoIds: [], source: 'manual' },
      { id: 'c2', kind: 'contribution', amount: -5000, accountId: 'acc_principal', goalId: 'g_old', date: '2026-11-01', time: '00:00', note: '', tags: [], photoIds: [], source: 'manual' },
    ],
    recurring: [],
    goals: [
      { id: 'g_old', name: 'Bici', target: 120000, deadline: '2027-06', priority: 2, createdAt: '2026-09-15' },
      { id: 'g_two', name: 'Libros', target: 20000, deadline: '2027-01', priority: 3, createdAt: '2026-09-20' },
    ],
    imports: [],
  };
  storage.setItem('ll_state_v3', JSON.stringify(old));
  const store = await freshStore(storage);
  const goal = store.getGoal('g_old');
  assert.equal(goal.saved, 25000, 'conserva lo ahorrado');
  assert.equal(goal.accountId, null);
  assert.equal(goal.mode, 'share');
  assert.equal(goal.share, 50, 'partes iguales entre las metas');
  assert.equal(goal.startDate, '2026-09-15');
  assert.equal(goal.deadline, '2027-06');
  let s = statsOf(store, 'g_old');
  assert.equal(s.linked, false);
  assert.equal(s.saldo, 25000);
  assert.equal(s.debesReponer, 0);
  assert.equal(s.aporteMensual, 27000);

  const totalBefore = store.balances().total;
  store.linkGoalAccount('g_old', { createAccount: true });
  const linked = store.getGoal('g_old');
  const account = store.getAccount(linked.accountId);
  assert.equal(account.name, 'Ahorro · Bici');
  assert.equal(account.initialBalance, 25000, 'saldo inicial = lo ahorrado');
  s = statsOf(store, 'g_old');
  assert.equal(s.linked, true);
  assert.equal(s.saldo, 25000);
  assert.equal(s.aportado, 25000);
  assert.equal(store.balances().total, totalBefore + 25000, 'el dinero ahorrado pasa a estar en una cuenta');

  // Una meta enlazada a una cuenta que ya no existe vuelve a quedar sin cuenta al leer.
  const raw = JSON.parse(storage.getItem('ll_state_v3'));
  raw.goals[0].accountId = 'acc_borrada';
  storage.setItem('ll_state_v3', JSON.stringify(raw));
  const again = await freshStore(storage);
  assert.equal(again.getGoal('g_old').accountId, null);
});

test('metas sin fecha límite: ordenan al final y la estrategia no falla', async () => {
  const { store } = await ownerCase();
  store.addGoal({ name: 'Con plazo', target: 50000, deadline: '2027-03', createAccount: true });
  const goals = store.getGoals();
  assert.equal(goals[0].name, 'Con plazo');
  const r = plan.strategy(store.getSettings(), goals, TODAY);
  assert.ok(Array.isArray(r.allocations));
  assert.equal(plan.requiredMonthly(goals[1], TODAY), 0);
  assert.equal(plan.status(goals[1], TODAY), 'en camino');
});
