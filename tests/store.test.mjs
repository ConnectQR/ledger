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
  if (localStorage === null) delete globalThis.localStorage;
  else globalThis.localStorage = localStorage;
  moduleNumber += 1;
  return import(`../js/store.js?test=${moduleNumber}`);
}

// Estado de ejemplo de la app Ahorro (v2) con datos inventados.
function ahorroV2() {
  return {
    version: 2,
    settings: { salary: 300000, fixedExpenses: 150000, split: { needs: 55, wants: 25, savings: 20 } },
    goals: [
      {
        id: 'g_a',
        name: 'Fondo',
        target: 450000,
        deadline: '2027-10',
        priority: 1,
        createdAt: '2026-10-01',
        contributions: [
          { id: 'c_1', date: '2026-10-05', amount: 20000, note: 'primero' },
          { id: 'c_2', date: '2026-11-05', amount: -5000, note: 'retiro' },
        ],
      },
      { id: 'g_b', name: 'Bici', target: 90000, deadline: '2027-03', priority: 2, createdAt: '2026-10-01', contributions: [] },
    ],
    transactions: [
      { id: 'imp_1', date: '2026-11-02', time: '09:15', type: 'expense', category: 'Alimentación', account: 'Principal', amount: 2500, currency: 'BOB', note: 'pan', tags: 'casa, semana' },
      { id: 'imp_2', date: '2026-11-03', time: '12:00', type: 'expense', category: 'Cine', account: 'Tarjeta', amount: 4000, currency: 'BOB', note: '', tags: '' },
      { id: 'imp_3', date: '2026-11-01', time: '08:00', type: 'income', category: 'Sueldo', account: 'Principal', amount: 300000, currency: 'BOB', note: '', tags: '' },
    ],
    transfers: [
      { id: 'imp_t', date: '2026-11-04', from: 'Principal', to: 'Tarjeta', amount: 10000, currency: 'BOB', note: 'pago' },
    ],
    imports: [{ at: '2026-11-05T10:00:00.000Z', fileName: 'gestor.xlsx', added: 4, skipped: 0, period: null }],
    categoryGroups: { Cine: 'needs', Transporte: 'wants' },
  };
}

test('format cumple los contratos de dinero y fechas', async () => {
  const format = await import('../js/format.js');
  assert.equal(format.money(270000), 'Bs 2.700,00');
  assert.equal(format.money(-5050), '-Bs 50,50');
  assert.equal(format.parseAmount('2.700,50'), 270050);
  assert.equal(format.addMonths('2026-11', 3), '2027-02');
});

test('estado inicial: v3, cuenta Principal, categorías y metas de ejemplo', async () => {
  const ls = new LocalStorageMock();
  const store = await freshStore(ls);
  const state = store.load();
  assert.equal(state.version, 3);
  assert.deepEqual(state.accounts.map((a) => a.name), ['Principal']);
  assert.equal(state.settings.defaultAccountId, state.accounts[0].id);
  assert.equal(state.settings.theme, 'tinta');
  assert.equal(state.settings.defaultPeriod, 'week');
  assert.deepEqual(
    store.getCategories({ type: 'expense' }).map((c) => c.name),
    ['Alimentación', 'Transporte', 'Casa', 'Salud', 'Educación', 'Café', 'Ocio', 'Regalos', 'Familia', 'Rutina', 'Préstamos', 'Otros'],
  );
  assert.deepEqual(store.getCategories({ type: 'income' }).map((c) => c.name), ['Sueldo', 'Extra', 'Regalos', 'Otros']);
  assert.equal(store.getCategories().find((c) => c.name === 'Préstamos').group, 'other');
  assert.equal(state.goals.length, 3);
  assert.ok(ls.getItem('ll_state_v3'));
  assert.equal(ls.getItem('lla_state_v1'), null, 'no crea la clave de Ahorro');

  state.accounts.length = 0;
  assert.equal(store.load().accounts.length, 1, 'load devuelve copias');
});

test('migra lla_state_v1 (Ahorro v2) sin modificarlo: metas, ajustes, movimientos y aportes', async () => {
  const ls = new LocalStorageMock();
  const legacyRaw = JSON.stringify(ahorroV2());
  ls.setItem('lla_state_v1', legacyRaw);
  const store = await freshStore(ls);
  const state = store.load();

  assert.equal(ls.getItem('lla_state_v1'), legacyRaw, 'la clave de Ahorro queda intacta');
  assert.equal(state.version, 3);
  assert.equal(state.settings.salary, 300000);
  assert.deepEqual(state.settings.split, { needs: 55, wants: 25, savings: 20 });
  assert.deepEqual(state.goals.map((g) => g.name), ['Fondo', 'Bici'], 'sin metas de ejemplo');
  assert.equal(state.goals[0].contributions, undefined, 'los aportes ya no viven en la meta');

  const contributions = state.transactions.filter((t) => t.kind === 'contribution');
  assert.deepEqual(contributions.map((t) => [t.id, t.amount, t.goalId, t.accountId]), [
    ['c_1', 20000, 'g_a', 'acc_principal'],
    ['c_2', -5000, 'g_a', 'acc_principal'],
  ]);
  assert.equal(store.getGoal('g_a').saved, 15000);
  assert.deepEqual(store.getGoal('g_a').contributions.map((c) => c.amount), [20000, -5000]);

  const accounts = store.getAccounts().map((a) => a.name);
  assert.deepEqual(accounts, ['Principal', 'Tarjeta']);
  const pan = store.getTransaction('imp_1');
  assert.equal(pan.kind, 'expense');
  assert.equal(pan.categoryId, 'cat_e_alimentacion');
  assert.deepEqual(pan.tags, ['casa', 'semana']);
  assert.equal(pan.time, '09:15');
  const cine = store.getCategory(store.getTransaction('imp_2').categoryId);
  assert.equal(cine.name, 'Cine');
  assert.equal(cine.group, 'needs', 'respeta categoryGroups de Ahorro');
  assert.equal(store.getCategoryGroup('cat_e_transporte'), 'wants');
  assert.equal(store.getTransaction('imp_3').categoryId, 'cat_i_sueldo');
  const tr = store.getTransaction('imp_t');
  assert.equal(tr.kind, 'transfer');
  assert.equal(store.getAccount(tr.toAccountId).name, 'Tarjeta');
  assert.equal(state.imports.length, 1);
  assert.deepEqual(store.getTags(), ['casa', 'semana']);

  // Principal: +300000 −2500 −10000 −20000 +5000 ; Tarjeta: −4000 +10000
  const b = store.balances();
  assert.equal(b.byId.acc_principal.balance, 272500);
  assert.equal(b.byId[tr.toAccountId].balance, 6000);
  assert.equal(b.total, 278500);

  // Una segunda carga no vuelve a migrar.
  store.addAccount({ name: 'Ahorros' });
  const again = await freshStore(ls);
  assert.equal(again.getAccounts().length, 3);
  assert.equal(ls.getItem('lla_state_v1'), legacyRaw);
});

test('migra Ahorro v1 (solo metas) y acepta la copia de Ahorro importada', async () => {
  const legacy = ahorroV2();
  const v1 = { version: 1, settings: legacy.settings, goals: legacy.goals };
  const ls = new LocalStorageMock();
  ls.setItem('lla_state_v1', JSON.stringify(v1));
  const store = await freshStore(ls);
  assert.deepEqual(store.getGoals().map((g) => g.id), ['g_a', 'g_b']);
  assert.equal(store.getTransactions().length, 2);

  const other = await freshStore();
  other.importJSON(JSON.stringify(legacy));
  assert.equal(other.load().version, 3);
  assert.equal(other.getTransactions().length, 6);
  assert.deepEqual(other.getGoals().map((g) => g.name), ['Fondo', 'Bici']);
});

test('saldos con los 5 tipos, transferencias, aporte y retiro, préstamo', async () => {
  const store = await freshStore();
  const main = 'acc_principal';
  store.updateAccount(main, { initialBalance: 100000 });
  const bank = store.addAccount({ name: 'Banco', initialBalance: 50000 }).id;
  const goal = store.addGoal({ name: 'Viaje', target: 100000, deadline: '2027-06', priority: 1 }).id;
  const loan = store.getCategories().find((c) => c.name === 'Préstamos');

  store.addTransaction({ kind: 'income', amount: 200000, accountId: main, categoryId: 'cat_i_sueldo', date: '2026-11-01' });
  store.addTransaction({ kind: 'expense', amount: 3000, accountId: main, categoryId: 'cat_e_cafe', date: '2026-11-02' });
  store.addTransaction({ kind: 'expense', amount: 20000, accountId: main, categoryId: loan.id, date: '2026-11-03' });
  store.addTransaction({ kind: 'transfer', amount: 40000, accountId: main, toAccountId: bank, date: '2026-11-04' });
  store.addContribution(goal, { date: '2026-11-05', amount: 30000, accountId: bank });
  store.addContribution(goal, { date: '2026-11-06', amount: -10000, accountId: bank });
  store.addTransaction({ kind: 'adjustment', amount: -500, accountId: main, date: '2026-11-07' });

  const b = store.balances();
  assert.equal(b.byId[main].balance, 100000 + 200000 - 3000 - 20000 - 40000 - 500);
  assert.equal(b.byId[bank].balance, 50000 + 40000 - 30000 + 10000);
  assert.equal(b.total, 236500 + 70000);
  assert.equal(store.getGoal(goal).saved, 20000);
  assert.equal(loan.group, 'other');
  assert.equal(store.getCategoryGroup(loan.id), 'other');

  // Saldo al final de un rango y variación dentro de él.
  const r = store.balances({ from: '2026-11-03', to: '2026-11-04' });
  assert.equal(r.byId[main].balance, 100000 + 200000 - 3000 - 20000 - 40000);
  assert.equal(r.byId[main].change, -60000);
  assert.equal(r.byId[bank].change, 40000);

  // Ajustar saldo crea un ajuste por la diferencia.
  const adj = store.adjustBalance(bank, 75000, { date: '2026-11-08' });
  assert.equal(adj.kind, 'adjustment');
  assert.equal(adj.amount, 5000);
  assert.equal(store.balances().byId[bank].balance, 75000);
  assert.equal(store.adjustBalance(bank, 75000), null);
});

test('las cuentas excluidas no suman al total', async () => {
  const store = await freshStore();
  store.updateAccount('acc_principal', { initialBalance: 1000 });
  const hidden = store.addAccount({ name: 'Dólares', initialBalance: 5000, excluded: true });
  const b = store.balances();
  assert.equal(b.total, 1000);
  assert.equal(b.byId[hidden.id].balance, 5000);
  store.updateAccount(hidden.id, { excluded: false });
  assert.equal(store.balances().total, 6000);
});

test('validaciones de movimientos', async () => {
  const store = await freshStore();
  const bad = [
    { kind: 'expense', amount: 0, categoryId: 'cat_e_cafe' },
    { kind: 'expense', amount: 100 },
    { kind: 'expense', amount: 100, categoryId: 'cat_i_sueldo' },
    { kind: 'transfer', amount: 100, toAccountId: 'acc_principal' },
    { kind: 'contribution', amount: 100, goalId: 'nada' },
    { kind: 'adjustment', amount: 0 },
    { kind: 'expense', amount: 100, categoryId: 'cat_e_cafe', date: '2026-02-30' },
    { kind: 'expense', amount: 100, categoryId: 'cat_e_cafe', photoIds: ['a', 'b', 'c', 'd'] },
    { kind: 'otro', amount: 100 },
  ];
  for (const input of bad) assert.throws(() => store.addTransaction(input), Error, JSON.stringify(input));
  assert.equal(store.getTransactions().length, 0);
});

test('CRUD de movimientos, filtros, duplicar y etiquetas', async () => {
  const store = await freshStore();
  const a = store.addTransaction({ kind: 'expense', amount: 1500, categoryId: 'cat_e_cafe', date: '2026-11-20', time: '08:00', note: ' latte ', tags: ['Mañana', 'mañana', ' oficina '] });
  assert.equal(a.accountId, 'acc_principal', 'usa la cuenta por defecto');
  assert.equal(a.note, 'latte');
  assert.deepEqual(a.tags, ['Mañana', 'oficina']);
  assert.equal(a.source, 'manual');
  store.addTransaction({ kind: 'income', amount: 9000, categoryId: 'cat_i_extra', date: '2026-11-21', time: '10:00' });
  store.addTransaction({ kind: 'expense', amount: 700, categoryId: 'cat_e_transporte', date: '2026-10-30', time: '07:00' });

  assert.deepEqual(store.getTransactions().map((t) => t.date), ['2026-11-21', '2026-11-20', '2026-10-30']);
  assert.equal(store.getTransactions({ from: '2026-11-01', to: '2026-11-30' }).length, 2);
  assert.equal(store.getTransactions({ kind: 'expense' }).length, 2);
  assert.equal(store.getTransactions({ categoryId: 'cat_e_cafe' }).length, 1);
  assert.equal(store.getTransactions({ tag: 'MAÑANA' }).length, 1);
  assert.equal(store.getTransactions({ search: 'cafe' }).length, 1, 'busca por nombre de categoría sin tildes');
  assert.deepEqual(store.getMonths(), ['2026-11', '2026-10']);
  assert.deepEqual(store.getTags(), ['Mañana', 'oficina']);

  const updated = store.updateTransaction(a.id, { amount: 1800, photoIds: ['p1'] });
  assert.equal(updated.amount, 1800);
  assert.equal(updated.createdAt, a.createdAt);
  assert.throws(() => store.updateTransaction(a.id, { categoryId: 'cat_i_extra' }), Error);

  const copy = store.duplicateTransaction(a.id, { date: '2026-11-22' });
  assert.notEqual(copy.id, a.id);
  assert.deepEqual(copy.photoIds, []);
  assert.equal(copy.amount, 1800);

  store.renameTag('oficina', 'Trabajo');
  assert.deepEqual(store.getTransaction(a.id).tags, ['Mañana', 'Trabajo']);
  store.removeTag('mañana');
  assert.deepEqual(store.getTransaction(a.id).tags, ['Trabajo']);
  assert.ok(!store.getTags().includes('Mañana'));
  store.addTag('viaje');
  assert.ok(store.getTags().includes('viaje'));

  const removed = store.removeTransaction(a.id);
  assert.deepEqual(removed.photoIds, ['p1'], 'devuelve las fotos para borrarlas');
  assert.equal(store.removeTransaction(a.id), null);
});

test('eliminar cuenta con movimientos: se impide o se reasigna (fusión)', async () => {
  const store = await freshStore();
  const bank = store.addAccount({ name: 'Banco', initialBalance: 1000 }).id;
  const empty = store.addAccount({ name: 'Vacía' }).id;
  store.addTransaction({ kind: 'expense', amount: 300, accountId: bank, categoryId: 'cat_e_cafe', date: '2026-11-01' });
  store.addTransaction({ kind: 'transfer', amount: 200, accountId: 'acc_principal', toAccountId: bank, date: '2026-11-02' });
  const totalBefore = store.balances().total;

  assert.equal(store.removeAccount(empty), true, 'sin movimientos se elimina');
  assert.throws(() => store.removeAccount(bank), /movimientos/);
  assert.equal(store.getAccounts().length, 2);
  assert.throws(() => store.removeAccount(bank, { reassignTo: bank }), Error);

  store.saveSettings({ defaultAccountId: bank });
  assert.equal(store.removeAccount(bank, { reassignTo: 'acc_principal' }), true);
  assert.equal(store.getAccount(bank), null);
  assert.equal(store.getTransactions().length, 1, 'la transferencia interna desaparece');
  assert.equal(store.getTransactions()[0].accountId, 'acc_principal');
  assert.equal(store.balances().total, totalBefore, 'el total no cambia');
  assert.equal(store.getSettings().defaultAccountId, 'acc_principal');
  assert.throws(() => store.removeAccount('acc_principal'), Error, 'no se borra la última');
});

test('cuentas: nombres únicos, archivar y reordenar', async () => {
  const store = await freshStore();
  const b = store.addAccount({ name: 'Banco' });
  assert.throws(() => store.addAccount({ name: 'banco' }), Error);
  assert.throws(() => store.addAccount({ name: '' }), Error);
  store.updateAccount(b.id, { archived: true });
  assert.deepEqual(store.getAccounts().map((a) => a.name), ['Principal']);
  assert.equal(store.getAccounts({ includeArchived: true }).length, 2);
  assert.throws(() => store.updateAccount('acc_principal', { archived: true }), Error, 'debe quedar una activa');
  store.updateAccount(b.id, { archived: false });
  store.reorderAccounts([b.id, 'acc_principal']);
  assert.deepEqual(store.getAccounts().map((a) => a.name), ['Banco', 'Principal']);
});

test('categorías: CRUD, reasignar, archivar, orden por uso y ensure*', async () => {
  const store = await freshStore();
  const pets = store.addCategory({ name: 'Mascotas', type: 'expense', group: 'needs', icon: 'paw', color: '#123456' });
  assert.throws(() => store.addCategory({ name: 'mascotas', type: 'expense' }), Error);
  assert.throws(() => store.addCategory({ name: 'X', type: 'expense', group: 'raro' }), Error);
  store.addTransaction({ kind: 'expense', amount: 100, categoryId: pets.id });
  store.addTransaction({ kind: 'expense', amount: 100, categoryId: pets.id });
  store.addTransaction({ kind: 'expense', amount: 100, categoryId: 'cat_e_cafe' });
  assert.deepEqual(store.getCategoriesByUse('expense').slice(0, 2).map((c) => c.name), ['Mascotas', 'Café']);

  assert.throws(() => store.removeCategory(pets.id), /movimientos/);
  assert.throws(() => store.removeCategory(pets.id, { reassignTo: 'cat_i_extra' }), Error);
  assert.throws(() => store.updateCategory(pets.id, { type: 'income' }), Error);
  store.removeCategory(pets.id, { reassignTo: 'cat_e_otros' });
  assert.equal(store.getTransactions({ categoryId: 'cat_e_otros' }).length, 2);

  store.updateCategory('cat_e_ocio', { archived: true, group: 'needs' });
  assert.ok(!store.getCategories({ type: 'expense' }).some((c) => c.id === 'cat_e_ocio'));
  assert.equal(store.getCategoryGroup('Ocio'), 'needs');

  const ids = store.getCategories({ type: 'income' }).map((c) => c.id).reverse();
  store.reorderCategories(ids);
  assert.deepEqual(store.getCategories({ type: 'income' }).map((c) => c.id), ids);

  assert.equal(store.ensureCategory('CAFE', 'expense'), 'cat_e_cafe');
  const gym = store.ensureCategory('Gimnasio', 'expense');
  assert.equal(store.ensureCategory('gimnasio', 'expense'), gym);
  assert.equal(store.ensureAccount('principal'), 'acc_principal');
  const cash = store.ensureAccount('Efectivo');
  assert.equal(store.ensureAccount('EFECTIVO'), cash);
});

test('importTransactions acepta el formato del importador, crea cuentas/categorías y deduplica', async () => {
  const store = await freshStore();
  const input = {
    transactions: ahorroV2().transactions,
    transfers: ahorroV2().transfers,
    fileName: 'gestor.xlsx',
    period: { from: '2026-11-01', to: '2026-11-30' },
  };
  assert.deepEqual(store.importTransactions(input), { added: 4, skipped: 0 });
  assert.deepEqual(store.importTransactions(input), { added: 0, skipped: 4 });
  assert.equal(store.getTransactions().length, 4);
  assert.ok(store.getAccounts().some((a) => a.name === 'Tarjeta'));
  assert.equal(store.getTransaction('imp_1').source, 'gestor');
  assert.equal(store.getImports().length, 2);
  assert.throws(() => store.importTransactions({ transactions: [{ id: 'x' }] }), Error);

  for (let i = 0; i < 25; i += 1) store.importTransactions({ transactions: [], fileName: `f${i}` });
  assert.equal(store.getImports().length, 20);
});

test('recurrentes mensuales en meses de 28–31 días, sin duplicar', async () => {
  const store = await freshStore();
  const r = store.addRecurring({
    template: { kind: 'expense', amount: 5000, categoryId: 'cat_e_casa', note: 'Alquiler' },
    freq: 'monthly',
    nextDate: '2026-01-31',
  });
  const created = store.runRecurring('2026-05-15');
  assert.deepEqual(created.map((t) => t.date), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.ok(created.every((t) => t.source === 'recurring' && t.recurringId === r.id));
  assert.equal(store.getRecurringItem(r.id).nextDate, '2026-05-31');

  assert.deepEqual(store.runRecurring('2026-05-15'), [], 'idempotente');
  assert.equal(store.getTransactions().length, 4);

  // Bisiesto y anual.
  const y = store.addRecurring({ template: { kind: 'income', amount: 100, categoryId: 'cat_i_extra' }, freq: 'yearly', nextDate: '2028-02-29' });
  store.runRecurring('2030-03-01');
  assert.deepEqual(store.getTransactions({ kind: 'income' }).map((t) => t.date).sort(), ['2028-02-29', '2029-02-28', '2030-02-28']);
  assert.equal(store.getRecurringItem(y.id).nextDate, '2031-02-28');

  // Semanal con intervalo, fin y manual (auto:false no genera).
  const w = store.addRecurring({ template: { kind: 'expense', amount: 100, categoryId: 'cat_e_cafe' }, freq: 'weekly', interval: 2, nextDate: '2026-11-02', endDate: '2026-11-20' });
  store.addRecurring({ template: { kind: 'expense', amount: 100, categoryId: 'cat_e_salud' }, freq: 'daily', nextDate: '2026-11-01', auto: false });
  store.runRecurring('2026-12-31');
  assert.deepEqual(store.getTransactions({ categoryId: 'cat_e_cafe' }).map((t) => t.date), ['2026-11-16', '2026-11-02']);
  assert.equal(store.getTransactions({ categoryId: 'cat_e_salud' }).length, 0);
  assert.equal(store.getRecurringItem(w.id).nextDate, '2026-11-30');

  const upcoming = store.upcomingRecurring('2026-06-01', 3);
  assert.equal(upcoming.length, 3);
  assert.ok(upcoming.every((u, i, list) => i === 0 || list[i - 1].date <= u.date));

  assert.throws(() => store.addRecurring({ template: { kind: 'expense', amount: 0, categoryId: 'cat_e_casa' }, freq: 'monthly' }), Error);
  assert.throws(() => store.addRecurring({ template: { kind: 'expense', amount: 10, categoryId: 'cat_e_casa' }, freq: 'hourly' }), Error);
  const generated = store.getTransactions({ categoryId: 'cat_e_casa' }).length;
  assert.equal(generated, 50, 'ene 2026 – feb 2030, un movimiento por mes');
  assert.equal(store.removeRecurring(r.id), true);
  assert.equal(store.getTransactions({ categoryId: 'cat_e_casa' }).length, generated, 'conserva lo generado');
});

test('metas: CRUD, aportes como transacciones y eliminar meta', async () => {
  const store = await freshStore();
  const g = store.addGoal({ name: '  Laptop ', target: 500000, deadline: '2027-08', priority: 2 });
  assert.equal(g.name, 'Laptop');
  assert.equal(g.saved, 0);
  const c = store.addContribution(g.id, { date: '2026-11-30', amount: 15000, note: ' nov ' });
  assert.equal(c.note, 'nov');
  assert.equal(store.getTransaction(c.id).kind, 'contribution');
  assert.equal(store.balances().byId.acc_principal.balance, -15000);
  assert.throws(() => store.addContribution(g.id, { date: '2026-11-30', amount: 0 }), Error);
  assert.throws(() => store.addContribution('nada', { date: '2026-11-30', amount: 10 }), Error);
  assert.equal(store.updateGoal(g.id, { target: 600000 }).target, 600000);
  assert.throws(() => store.updateGoal(g.id, { priority: 4 }), Error);
  assert.equal(store.updateGoal('nada', { name: 'x' }), null);
  assert.equal(store.removeContribution('otra', c.id), false);
  assert.equal(store.removeContribution(g.id, c.id), true);
  store.addContribution(g.id, { date: '2026-11-30', amount: 1000 });
  assert.equal(store.removeGoal(g.id), true);
  assert.equal(store.getTransactions({ kind: 'contribution' }).length, 0);
  assert.equal(store.removeGoal(g.id), false);
});

test('ajustes: nuevos campos y validación', async () => {
  const store = await freshStore();
  const s = store.saveSettings({ theme: 'papel', monthStartDay: 25, weekStart: 0, hideBalance: true, split: { needs: 60, wants: 20, savings: 20 } });
  assert.equal(s.theme, 'papel');
  assert.equal(s.monthStartDay, 25);
  assert.equal(s.split.needs, 60);
  for (const bad of [{ monthStartDay: 29 }, { theme: 'azul' }, { defaultPeriod: 'hora' }, { defaultAccountId: 'nada' }, { salary: -1 }, { split: { needs: 90 } }, { hideBalance: 'si' }]) {
    assert.throws(() => store.saveSettings(bad), Error, JSON.stringify(bad));
  }
});

test('backup: exportar/importar v3 recupera el estado; rechaza copias inválidas sin tocar nada', async () => {
  const store = await freshStore();
  store.addAccount({ name: 'Banco' });
  store.addTransaction({ kind: 'expense', amount: 100, categoryId: 'cat_e_cafe', tags: ['x'] });
  store.addRecurring({ template: { kind: 'expense', amount: 100, categoryId: 'cat_e_casa' }, freq: 'monthly', nextDate: '2027-01-15' });
  const expected = store.load();
  const backup = store.exportJSON();

  store.clearTransactions();
  assert.notDeepEqual(store.load(), expected);
  store.importJSON(backup);
  assert.deepEqual(store.load(), expected);

  const before = store.load();
  assert.throws(() => store.importJSON('{ roto'), Error);
  assert.throws(() => store.importJSON('{}'), Error);
  const invalid = JSON.parse(backup);
  invalid.transactions[0].categoryId = 'inexistente';
  assert.throws(() => store.importJSON(JSON.stringify(invalid)), Error);
  assert.deepEqual(store.load(), before);
});

test('onChange notifica copias y se puede cancelar', async () => {
  const store = await freshStore();
  const seen = [];
  const off = store.onChange((s) => seen.push(s));
  store.saveSettings({ compactList: true });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].settings.compactList, true);
  seen[0].settings.compactList = false;
  assert.equal(store.getSettings().compactList, true);
  off();
  store.saveSettings({ compactList: false });
  assert.equal(seen.length, 1);
});

test('funciona en memoria sin localStorage; resetAll vuelve al inicio sin migrar', async () => {
  const store = await freshStore(null);
  store.addAccount({ name: 'Memoria' });
  assert.equal(store.getAccounts().length, 2);
  const reset = store.resetAll();
  assert.equal(reset.accounts.length, 1);
  assert.equal(reset.goals.length, 0);
  assert.equal(reset.transactions.length, 0);

  const ls = new LocalStorageMock();
  const raw = JSON.stringify(ahorroV2());
  ls.setItem('lla_state_v1', raw);
  const s2 = await freshStore(ls);
  s2.load();
  s2.resetAll();
  assert.equal(s2.getTransactions().length, 0);
  assert.equal(ls.getItem('lla_state_v1'), raw);
  assert.equal(s2.readAhorroState().goals.length, 2);
});

test('un estado v3 dañado se guarda aparte y se reconstruye', async () => {
  const ls = new LocalStorageMock();
  ls.setItem('ll_state_v3', '{ roto');
  const store = await freshStore(ls);
  assert.equal(store.load().version, 3);
  assert.equal(ls.getItem('ll_state_v3_corrupt'), '{ roto');
});
