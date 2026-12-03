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

async function freshStore(localStorage = new LocalStorageMock()) {
  globalThis.localStorage = localStorage;
  moduleNumber += 1;
  return import(`../js/store.js?bank=${moduleNumber}`);
}

async function setup() {
  const ls = new LocalStorageMock();
  const store = await freshStore(ls);
  store.resetAll();
  const a = store.addAccount({ name: 'La firme' });
  const b = store.addAccount({ name: 'Amor' });
  return { store, ls, a, b };
}

function manual(store, accountId, extra = {}) {
  return store.addTransaction({
    kind: 'expense', amount: 1500, accountId, categoryId: 'cat_e_cafe', date: '2026-11-05', time: '10:00',
    note: 'Café', tags: ['rico'], ...extra,
  });
}

test('migración: estado antiguo sin campos nuevos', async () => {
  const ls = new LocalStorageMock();
  const store = await freshStore(ls);
  store.resetAll();
  const old = JSON.parse(ls.getItem(store.STORAGE_KEY));
  delete old.merchantCategories;
  delete old.settings.bankAccounts;
  ls.setItem(store.STORAGE_KEY, JSON.stringify(old));
  const again = await freshStore(ls);
  assert.deepEqual(again.getBankAccounts(), {});
  assert.deepEqual(again.getMerchantCategories(), {});
  assert.equal(again.getTransactions().length, 0);
  assert.equal(again.load().version, 3);
});

test('bankRef y merchant sobreviven a exportar/importar copia', async () => {
  const { store, a } = await setup();
  const tx = manual(store, a.id ?? a, { bankRef: 'r1', merchant: 'Inbodi Srl', source: 'banco' });
  assert.equal(tx.bankRef, 'r1');
  const copy = store.exportJSON();
  const other = await freshStore();
  other.importJSON(copy);
  const back = other.getTransactions().find((t) => t.id === tx.id);
  assert.equal(back.bankRef, 'r1');
  assert.equal(back.merchant, 'Inbodi Srl');
  assert.equal(back.source, 'banco');
  assert.throws(() => manual(store, a.id ?? a, { bankRef: '' }));
  assert.throws(() => manual(store, a.id ?? a, { bankRef: 'x'.repeat(81) }));
  assert.throws(() => manual(store, a.id ?? a, { merchant: 'x'.repeat(121) }));
});

test('setBankAccount / getBankAccounts y limpieza al eliminar la cuenta', async () => {
  const { store, a, b } = await setup();
  const ida = a.id ?? a;
  const idb = b.id ?? b;
  store.setBankAccount('1311331994', ida);
  store.setBankAccount('1311771893', idb);
  assert.deepEqual(store.getBankAccounts(), { 1311331994: ida, 1311771893: idb });
  assert.throws(() => store.setBankAccount('1', 'no_existe'));
  store.setBankAccount('1311771893', null);
  assert.deepEqual(store.getBankAccounts(), { 1311331994: ida });
  assert.equal(store.removeAccount(ida), true);
  assert.deepEqual(store.getBankAccounts(), {});
});

test('setMerchantCategory y limpieza al eliminar la categoría', async () => {
  const { store } = await setup();
  const cat = store.addCategory({ name: 'Delivery', type: 'expense' });
  const id = cat.id ?? cat;
  store.setMerchantCategory('pedidos ya', id);
  assert.deepEqual(store.getMerchantCategories(), { 'pedidos ya': id });
  assert.throws(() => store.setMerchantCategory('x', 'no_existe'));
  store.removeCategory(id);
  assert.deepEqual(store.getMerchantCategories(), {});
  store.setMerchantCategory('a', 'cat_e_cafe');
  store.setMerchantCategory('a', null);
  assert.deepEqual(store.getMerchantCategories(), {});
});

test('applyBankPlan: añade, empareja sin tocar categoría ni etiquetas, y no duplica', async () => {
  const { store, a, b } = await setup();
  const ida = a.id ?? a;
  const idb = b.id ?? b;
  const m = manual(store, ida);
  const plan = {
    fileName: 'extracto-sintetico.csv',
    period: { from: '2026-11-01', to: '2026-11-30' },
    matched: [{ txId: m.id, bankRef: `${ida}:100`, merchant: 'Cafetería Demo' }],
    created: [
      { tx: { kind: 'expense', amount: 2500, accountId: ida, date: '2026-11-06', time: '09:00', note: 'Comercio A', merchant: 'Comercio A', bankRef: `${ida}:101`, source: 'banco' } },
      { tx: { kind: 'expense', amount: 700, accountId: ida, date: '2026-11-07', time: '09:00', note: 'Comercio B', merchant: 'Comercio B', bankRef: `${ida}:102`, source: 'banco', categoryName: 'Por clasificar' } },
      { tx: { kind: 'income', amount: 120, accountId: idb, date: '2026-11-30', time: '23:00', note: 'Intereses netos', bankRef: 'int:x:2026-11', source: 'banco', categoryName: 'Intereses' } },
      { tx: { kind: 'transfer', amount: 5000, accountId: ida, toAccountId: idb, date: '2026-11-08', time: '08:00', note: 'Propia', bankRef: '999041358', source: 'banco' } },
    ],
  };
  const res = store.applyBankPlan(plan);
  assert.deepEqual(res, { matched: 1, added: 4, skipped: 0 });
  const after = store.getTransaction(m.id);
  assert.equal(after.bankRef, `${ida}:100`);
  assert.equal(after.merchant, 'Cafetería Demo');
  assert.equal(after.categoryId, 'cat_e_cafe');
  assert.deepEqual(after.tags, ['rico']);
  assert.equal(after.amount, 1500);
  assert.equal(store.getImports()[0].fileName, 'extracto-sintetico.csv');
  assert.equal(store.getImports()[0].added, 4);
  const names = store.getCategories().map((c) => `${c.type}:${c.name}`);
  assert.equal(names.filter((n) => n === 'expense:Por clasificar').length, 1);
  assert.equal(names.filter((n) => n === 'income:Intereses').length, 1);
  assert.equal(store.getCategories().find((c) => c.name === 'Por clasificar').group, 'other');
  // repetir no duplica
  const total = store.getTransactions().length;
  const again = store.applyBankPlan(plan);
  assert.deepEqual(again, { matched: 0, added: 0, skipped: 5 });
  assert.equal(store.getTransactions().length, total);
  assert.equal(store.getCategories().filter((c) => c.name === 'Por clasificar').length, 1);
});

test('applyBankPlan es atómica: un movimiento inválido no cambia nada', async () => {
  const { store, ls, a } = await setup();
  const ida = a.id ?? a;
  const m = manual(store, ida);
  const before = ls.getItem(store.STORAGE_KEY);
  assert.throws(() =>
    store.applyBankPlan({
      fileName: 'x.csv',
      matched: [{ txId: m.id, bankRef: 'ok1' }],
      created: [
        { tx: { kind: 'expense', amount: 100, accountId: ida, date: '2026-11-06', time: '09:00', note: 'a', bankRef: 'ok2' } },
        { tx: { kind: 'expense', amount: -5, accountId: ida, date: '2026-11-06', time: '09:00', note: 'malo', bankRef: 'ok3' } },
      ],
    }),
  );
  assert.equal(ls.getItem(store.STORAGE_KEY), before);
  assert.equal(store.getTransaction(m.id).bankRef, undefined);
  assert.equal(store.getCategories().some((c) => c.name === 'Por clasificar'), false);
  assert.equal(store.getImports().length, 0);
  assert.throws(() => store.applyBankPlan({ matched: [{ txId: 'no_existe', bankRef: 'z' }], created: [] }));
});

test('getPendingClassification: solo del banco en "Por clasificar", recientes primero', async () => {
  const { store, a } = await setup();
  const ida = a.id ?? a;
  manual(store, ida); // manual: no cuenta
  store.applyBankPlan({
    fileName: 'p.csv',
    matched: [],
    created: [
      { tx: { kind: 'expense', amount: 100, accountId: ida, date: '2026-11-02', time: '09:00', note: 'a', merchant: 'A', bankRef: 'p1' } },
      { tx: { kind: 'income', amount: 300, accountId: ida, date: '2026-11-09', time: '09:00', note: 'b', merchant: 'B', bankRef: 'p2' } },
      { tx: { kind: 'expense', amount: 200, accountId: ida, date: '2026-11-05', time: '09:00', note: 'c', bankRef: 'p3', categoryId: 'cat_e_cafe' } },
    ],
  });
  const pending = store.getPendingClassification();
  assert.deepEqual(pending.map((t) => t.bankRef), ['p2', 'p1']);
  assert.equal(store.PENDING_CATEGORY_NAME, 'Por clasificar');
});
