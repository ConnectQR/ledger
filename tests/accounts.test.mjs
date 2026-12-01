import assert from 'node:assert/strict';
import test from 'node:test';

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
async function freshStore() {
  globalThis.localStorage = new LocalStorageMock();
  moduleNumber += 1;
  return import(`../js/store.js?accounts=${moduleNumber}`);
}

// Total de cuentas consistente: suma de los saldos por cuenta (no excluidas) = total.
function assertConsistent(store) {
  const b = store.balances();
  const sum = b.accounts.filter((a) => !a.excluded).reduce((s, a) => s + a.balance, 0);
  assert.equal(b.total, sum, 'total = suma de saldos');
  assert.equal(b.accounts.length, store.getAccounts({ includeArchived: true }).length);
  const ids = new Set(b.accounts.map((a) => a.id));
  for (const tx of store.getTransactions()) {
    assert.ok(ids.has(tx.accountId), 'ningún movimiento apunta a una cuenta borrada');
    if (tx.toAccountId) assert.ok(ids.has(tx.toAccountId));
  }
  assert.ok(ids.has(store.getSettings().defaultAccountId), 'la cuenta por defecto existe');
}

// Enlaza una meta a una cuenta escribiendo el estado (N1 añade el campo en la API).
function linkGoal(store, goalId, accountId) {
  const state = JSON.parse(localStorage.getItem(store.STORAGE_KEY));
  state.goals.find((g) => g.id === goalId).accountId = accountId;
  localStorage.setItem(store.STORAGE_KEY, JSON.stringify(state));
}

function setup(store) {
  const bank = store.addAccount({ name: 'Banco', initialBalance: 100000 }).id;
  const cash = store.addAccount({ name: 'Efectivo', initialBalance: 5000 }).id;
  store.addTransaction({ kind: 'expense', amount: 3000, accountId: bank, categoryId: 'cat_e_cafe', date: '2026-11-01' });
  store.addTransaction({ kind: 'income', amount: 20000, accountId: bank, categoryId: 'cat_i_extra', date: '2026-11-03' });
  store.addTransaction({ kind: 'transfer', amount: 10000, accountId: 'acc_principal', toAccountId: bank, date: '2026-11-02' });
  store.addTransaction({ kind: 'transfer', amount: 2000, accountId: bank, toAccountId: cash, date: '2026-11-04' });
  store.addTransaction({ kind: 'expense', amount: 700, accountId: cash, categoryId: 'cat_e_cafe', date: '2026-11-05' });
  return { bank, cash };
}

test('cuenta vacía: se elimina sin opciones', async () => {
  const store = await freshStore();
  const empty = store.addAccount({ name: 'Vacía', initialBalance: 1234 }).id;
  const before = store.getAccounts().length;
  assert.deepEqual(store.accountUsage(empty), { movements: 0, amount: 0, recurring: 0, photoIds: [], goals: [] });
  assert.equal(store.removeAccount(empty), true);
  assert.equal(store.getAccount(empty), null);
  assert.equal(store.getAccounts().length, before - 1);
  assert.equal(store.removeAccount(empty), false, 'ya no existe');
  assertConsistent(store);
});

test('con movimientos y sin opción: lanza error y no cambia nada', async () => {
  const store = await freshStore();
  const { bank } = setup(store);
  const usage = store.accountUsage(bank);
  assert.equal(usage.movements, 4);
  assert.equal(usage.amount, 3000 + 20000 + 10000 + 2000);
  assert.throws(() => store.removeAccount(bank), /movimientos/);
  assert.ok(store.getAccount(bank));
  assert.equal(store.getTransactions().length, 5);
});

test('reasignar: los movimientos pasan a otra cuenta y la transferencia consigo misma se elimina', async () => {
  const store = await freshStore();
  const { bank, cash } = setup(store);
  const totalBefore = store.balances().total;
  assert.equal(store.removeAccount(bank, { reassignTo: cash }), true);
  assert.equal(store.getAccount(bank), null);
  const txs = store.getTransactions();
  assert.equal(txs.length, 4, 'la transferencia Banco → Efectivo desaparece');
  assert.ok(txs.every((tx) => tx.accountId !== bank && tx.toAccountId !== bank));
  assert.equal(txs.filter((tx) => tx.kind === 'transfer').length, 1);
  assert.equal(store.balances().total, totalBefore, 'el total no cambia');
  assertConsistent(store);
});

test('eliminar con movimientos: se borran todos, también las transferencias en que participa', async () => {
  const store = await freshStore();
  const { bank, cash } = setup(store);
  store.addRecurring({ template: { kind: 'expense', amount: 500, accountId: bank, categoryId: 'cat_e_cafe' }, freq: 'monthly', nextDate: '2027-01-01' });
  store.addRecurring({ template: { kind: 'expense', amount: 500, accountId: cash, categoryId: 'cat_e_cafe' }, freq: 'monthly', nextDate: '2027-01-01' });
  assert.equal(store.accountUsage(bank).recurring, 1);
  const principalBefore = store.balances().byId.acc_principal.balance;
  assert.equal(store.removeAccount(bank, { deleteMovements: true }), true);
  const txs = store.getTransactions();
  assert.equal(txs.length, 1, 'solo queda el gasto de Efectivo');
  assert.equal(txs[0].accountId, cash);
  assert.equal(store.getRecurring().length, 1);
  const b = store.balances();
  assert.equal(b.byId.acc_principal.balance, principalBefore + 10000, 'la transferencia saliente de Principal se borró');
  assert.equal(b.byId[cash].balance, 5000 - 700);
  assertConsistent(store);
});

test('metas enlazadas: se desenlazan', async () => {
  const store = await freshStore();
  const { bank, cash } = setup(store);
  const g1 = store.addGoal({ name: 'Viaje', target: 100000, deadline: '2027-12', priority: 1 }).id;
  const g2 = store.addGoal({ name: 'Moto', target: 100000, deadline: '2027-12', priority: 2 }).id;
  linkGoal(store, g1, bank);
  linkGoal(store, g2, cash);
  assert.deepEqual(store.accountUsage(bank).goals, [{ id: g1, name: 'Viaje' }]);
  store.removeAccount(bank, { reassignTo: cash });
  const goals = JSON.parse(localStorage.getItem(store.STORAGE_KEY)).goals;
  assert.equal(goals.find((g) => g.id === g1).accountId, null);
  assert.equal(goals.find((g) => g.id === g2).accountId, cash, 'las demás no cambian');
  assertConsistent(store);
});

test('cuenta por defecto: pasa a la primera que quede', async () => {
  const store = await freshStore();
  const { bank, cash } = setup(store);
  store.reorderAccounts([cash, 'acc_principal', bank]);
  store.saveSettings({ defaultAccountId: bank });
  store.removeAccount(bank, { deleteMovements: true });
  assert.equal(store.getSettings().defaultAccountId, cash);
  assertConsistent(store);
});

test('no se puede eliminar la última cuenta', async () => {
  const store = await freshStore();
  const { bank, cash } = setup(store);
  store.removeAccount(bank, { deleteMovements: true });
  store.removeAccount(cash, { deleteMovements: true });
  assert.equal(store.getAccounts({ includeArchived: true }).length, 1);
  assert.throws(() => store.removeAccount('acc_principal'), /al menos una cuenta/);
  assert.throws(() => store.removeAccount('acc_principal', { deleteMovements: true }), /al menos una cuenta/);
  assertConsistent(store);
});
