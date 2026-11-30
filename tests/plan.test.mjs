import test from 'node:test';
import assert from 'node:assert/strict';
import * as plan from '../js/plan.js';

const TODAY = '2026-11-23';
const mk = (o) => ({ id: 'g', name: 'Meta', target: 100000, deadline: '2027-02', priority: 1,
  createdAt: '2026-11-01', contributions: [], ...o });
const c = (amount) => ({ id: 'c' + amount, date: TODAY, amount, note: '' });
const settings = { salary: 270000, fixedExpenses: 160000, split: { needs: 50, wants: 30, savings: 20 } };

test('saved, remaining, progress', () => {
  const g = mk({ contributions: [c(30000), c(20000), c(-10000)] });
  assert.equal(plan.saved(g), 40000);
  assert.equal(plan.remaining(g), 60000);
  assert.equal(plan.progress(g), 0.4);
  const done = mk({ contributions: [c(150000)] });
  assert.equal(plan.remaining(done), 0);
  assert.equal(plan.progress(done), 1);
  assert.equal(plan.progress(mk()), 0);
});

test('monthsLeft incluye el mes actual y no baja de 0', () => {
  assert.equal(plan.monthsLeft(mk({ deadline: '2026-11' }), TODAY), 1);
  assert.equal(plan.monthsLeft(mk({ deadline: '2027-02' }), TODAY), 4);
  assert.equal(plan.monthsLeft(mk({ deadline: '2026-09' }), TODAY), 0);
});

test('requiredMonthly', () => {
  assert.equal(plan.requiredMonthly(mk(), TODAY), 25000);
  assert.equal(plan.requiredMonthly(mk({ target: 100001 }), TODAY), 25001);
  assert.equal(plan.requiredMonthly(mk({ deadline: '2026-09' }), TODAY), 100000);
  assert.equal(plan.requiredMonthly(mk({ contributions: [c(100000)] }), TODAY), 0);
});

test('status: completada, vencida, atrasada, en camino', () => {
  assert.equal(plan.status(mk({ contributions: [c(100000)] }), TODAY), 'completada');
  assert.equal(plan.status(mk({ deadline: '2026-10' }), TODAY), 'vencida');
  // creada en ago 2026, plazo feb 2027: 7 meses, han pasado 3 → esperado 42857
  const base = { createdAt: '2026-08-10' };
  assert.equal(plan.status(mk({ ...base, contributions: [c(10000)] }), TODAY), 'atrasada');
  assert.equal(plan.status(mk({ ...base, contributions: [c(50000)] }), TODAY), 'en camino');
  assert.equal(plan.status(mk(), TODAY), 'en camino'); // recién creada
});

test('capacity', () => {
  assert.deepEqual(plan.capacity(settings),
    { needs: 135000, wants: 81000, savings: 54000, freeAfterFixed: 110000 });
});

test('projection', () => {
  const g = mk();
  assert.equal(plan.projection(g, 0, TODAY), null);
  assert.equal(plan.projection(g, -5, TODAY), null);
  assert.equal(plan.projection(g, 25000, TODAY), '2027-02');
  assert.equal(plan.projection(g, 30000, TODAY), '2027-02');
  assert.equal(plan.projection(g, 100000, TODAY), '2026-11');
  assert.equal(plan.projection(g, 10000, TODAY), '2027-08');
});

const emergency = mk({ id: 'e', name: 'Fondo de emergencia', target: 480000, deadline: '2027-11', priority: 1 });
const phone = mk({ id: 'p', name: 'Celular nuevo', target: 180000, deadline: '2027-02', priority: 2 });
const trip = mk({ id: 't', name: 'Viaje a Uyuni', target: 150000, deadline: '2027-07', priority: 3 });

test('strategy que no alcanza: gap > 0 y sugiere mover la de menor prioridad a un mes concreto', () => {
  const bigTrip = mk({ id: 't', name: 'Viaje a Uyuni', target: 600000, deadline: '2027-07', priority: 3 });
  const r = plan.strategy(settings, [emergency, bigTrip], TODAY);
  // emergencia 480000/13=36924, viaje 600000/9=66667
  assert.equal(r.capacity, 54000);
  assert.equal(r.totalRequired, 36924 + 66667);
  assert.equal(r.gap, 103591 - 54000);
  assert.deepEqual(r.allocations.map((a) => a.goalId), ['e', 't']);
  assert.equal(r.allocations[0].suggested, 36924);
  assert.equal(r.allocations[1].suggested, 17076);
  const msg = r.suggestions.find((s) => s.startsWith('No alcanza'));
  // al viaje le quedan 66667 - 49591 = 17076/mes → 600000/17076 = 36 meses → oct 2029
  assert.equal(msg, 'No alcanza: faltan Bs 495,91/mes; mueve «Viaje a Uyuni» a octubre 2029 o súbele el ahorro al 39 %.');
});

test('strategy que no alcanza y mover no basta: solo sugiere subir el ahorro', () => {
  const r = plan.strategy(settings, [emergency, phone, trip], TODAY);
  // 36924 + 45000 + 16667 = 98591; la meta de menor prioridad (16667) no cubre el gap de 44591
  assert.equal(r.totalRequired, 98591);
  assert.equal(r.gap, 44591);
  assert.deepEqual(r.allocations.map((a) => a.suggested), [36924, 17076, 0]);
  assert.equal(r.allocations[2].projectedDate, null);
  const msg = r.suggestions.find((s) => s.startsWith('No alcanza'));
  assert.equal(msg, 'No alcanza: faltan Bs 445,91/mes; súbele el ahorro al 37 %.');
});

test('strategy que sobra', () => {
  const g = mk({ id: 'x', name: 'Bici', target: 100000, deadline: '2027-06', priority: 1 });
  const r = plan.strategy({ ...settings, fixedExpenses: 100000 }, [g, emergency], TODAY);
  // g: 100000/8=12500, emergency: 36924 → total 49424, capacity 54000
  assert.equal(r.gap, 49424 - 54000);
  const msg = r.suggestions.find((s) => s.startsWith('Sobra'));
  assert.ok(msg.includes('Sobra Bs 45,76/mes'), msg);
  assert.match(msg, /puedes adelantar «Bici» a (\w+) 2027\./);
  assert.ok(r.allocations.every((a) => a.suggested === a.required));
});

test('strategy sin fondo de emergencia', () => {
  const r = plan.strategy(settings, [phone], TODAY);
  assert.ok(r.suggestions.some((s) => s.includes('No tienes fondo de emergencia') && s.includes('Bs 4.800,00')));
  const r2 = plan.strategy(settings, [emergency], TODAY);
  assert.ok(!r2.suggestions.some((s) => s.includes('fondo de emergencia')));
});

test('strategy con necesidades insuficientes', () => {
  const r = plan.strategy({ ...settings, fixedExpenses: 200000 }, [emergency], TODAY);
  assert.ok(r.suggestions.some((s) => s.includes('superan el 50 % para necesidades')));
  const ok = plan.strategy({ ...settings, fixedExpenses: 100000 }, [emergency], TODAY);
  assert.ok(!ok.suggestions.some((s) => s.includes('superan')));
});

test('strategy con meta vencida y completada', () => {
  const old = mk({ id: 'o', name: 'Laptop', deadline: '2026-09' });
  const done = mk({ id: 'd', name: 'Listo', contributions: [c(100000)] });
  const r = plan.strategy(settings, [old, done, emergency], TODAY);
  assert.ok(r.suggestions.includes('La meta «Laptop» venció.'));
  assert.ok(!r.allocations.some((a) => a.goalId === 'd'));
  assert.equal(r.allocations.find((a) => a.goalId === 'o').required, 100000);
});

test('strategy: máximo 5 sugerencias y sin metas no falla', () => {
  const many = [1, 2, 3, 4, 5, 6].map((i) => mk({ id: 'v' + i, name: 'V' + i, deadline: '2026-01' }));
  const r = plan.strategy({ ...settings, fixedExpenses: 200000 }, many, TODAY);
  assert.ok(r.suggestions.length <= 5);
  const empty = plan.strategy(settings, [], TODAY);
  assert.equal(empty.totalRequired, 0);
  assert.deepEqual(empty.allocations, []);
});

// ---------- Real vs. plan (B3) ----------
const tx = (date, type, category, amount) => ({ id: `${date}${category}${amount}`, date, time: '00:00', type, category, account: 'Principal', amount, currency: 'BOB', note: '', tags: '' });
const groupOf = (cat) => (cat === 'Alimentación' || cat === 'Transporte' ? 'needs' : 'wants');
const TXS = [
  tx('2026-11-01', 'income', 'Salario', 270000),
  tx('2026-11-02', 'expense', 'Alimentación', 40000),
  tx('2026-11-02', 'expense', 'Ocio', 25000),
  tx('2026-11-10', 'expense', 'Alimentación', 20000),
  tx('2026-11-15', 'expense', 'Transporte', 10000),
  tx('2026-07-05', 'expense', 'Ocio', 99999), // otro mes (fuera de los 3 previos): se ignora
];

test('actuals: totales, needs/wants, byCategory ordenado, ignora otros meses', () => {
  const a = plan.actuals(TXS, '2026-11', groupOf);
  assert.equal(a.income, 270000); // Bs 2.700,00
  assert.equal(a.expense, 95000); // Bs 950,00
  assert.equal(a.net, 175000); // Bs 1.750,00
  assert.equal(a.needs, 70000); // Bs 700,00
  assert.equal(a.wants, 25000); // Bs 250,00
  assert.equal(a.days, 4);
  assert.equal(a.ym, '2026-11');
  assert.deepEqual(a.byCategory, [
    { category: 'Alimentación', group: 'needs', amount: 60000, count: 2 },
    { category: 'Ocio', group: 'wants', amount: 25000, count: 1 },
    { category: 'Transporte', group: 'needs', amount: 10000, count: 1 },
  ]);
  const empty = plan.actuals(TXS, '2026-09', groupOf);
  assert.equal(empty.expense, 0);
  assert.deepEqual(empty.byCategory, []);
  assert.equal(empty.days, 0);
});

test('comparePlan: plan, real y diferencia (real − plan)', () => {
  const r = plan.comparePlan(settings, plan.actuals(TXS, '2026-11', groupOf));
  assert.deepEqual(r.incomeVsSalary, { plan: 270000, real: 270000, diff: 0 }); // Bs 2.700,00
  assert.deepEqual(r.needsVsPlan, { plan: 135000, real: 70000, diff: -65000 }); // Bs 1.350,00 vs Bs 700,00
  assert.deepEqual(r.wantsVsPlan, { plan: 81000, real: 25000, diff: -56000 }); // Bs 810,00 vs Bs 250,00
  assert.deepEqual(r.savedVsPlan, { plan: 54000, real: 175000, diff: 121000 }); // Bs 540,00 vs Bs 1.750,00
});

test('insights sin movimientos este mes', () => {
  const msg = ['No hay gastos ni ingresos este mes: anota tus movimientos o importa tu historial.'];
  assert.deepEqual(plan.insights(settings, [], [], TODAY, groupOf), msg);
  assert.deepEqual(plan.insights(settings, [], [tx('2026-07-05', 'expense', 'Ocio', 5000)], TODAY, groupOf), msg);
});

test('insights con movimientos: gustos, mayor gasto y proyección lineal del mes', () => {
  const out = plan.insights(settings, [], TXS, TODAY, groupOf);
  assert.equal(out[0], 'Este mes llevas Bs 250,00 en gustos, 31 % de lo planificado.');
  assert.equal(out[1], 'Tu mayor gasto del mes es Alimentación: Bs 600,00 (63 % del total).');
  // Bs 950,00 en 23 de 30 días → 95000*30/23 = 123913 → Bs 1.239,13; quedan 270000−123913 = 146087
  assert.equal(out[2], 'Al ritmo de este mes terminarías gastando Bs 1.239,13; te quedarían Bs 1.460,87 para ahorrar (plan: Bs 540,00).');
  assert.equal(out.length, 3); // sin meses previos con datos no hay ahorro promedio
});

test('insights: ahorro promedio proyecta una meta a un mes concreto', () => {
  const hist = [
    tx('2026-10-01', 'income', 'Salario', 270000),
    tx('2026-10-05', 'expense', 'Alimentación', 170000), // neto Bs 1.000,00
    tx('2026-09-01', 'income', 'Salario', 270000),
    tx('2026-09-05', 'expense', 'Alimentación', 150000), // neto Bs 1.200,00
  ];
  // promedio Bs 1.100,00 = 110000; meta Bs 5.000,00 → ceil(500000/110000)=5 meses → marzo 2027
  const goal = mk({ target: 500000, deadline: '2027-12' });
  const out = plan.insights(settings, [goal], [...TXS, ...hist], TODAY, groupOf);
  assert.equal(out[3], 'Tu ahorro real promedio (últimos 2 meses) es Bs 1.100,00/mes; a ese ritmo «Meta» llegaría en marzo 2027.');
  const sin = plan.insights(settings, [], [...TXS, ...hist], TODAY, groupOf);
  assert.equal(sin[3], 'Tu ahorro real promedio (últimos 2 meses) es Bs 1.100,00/mes.');
});

// ---------- Estado v3: aportes desde transacciones y plan vs. real con movimientos propios ----------
const v3 = (id, date, kind, amount, extra = {}) => ({ id, date, time: '10:00', kind, amount, accountId: 'acc', note: '', tags: [], ...extra });
const CATS = { cat_food: 'needs', cat_fun: 'wants', cat_loan: 'other' };
const groupV3 = (id) => CATS[id] || 'wants';
const V3 = [
  v3('i1', '2026-11-01', 'income', 270000, { categoryId: 'cat_sal' }),
  v3('e1', '2026-11-02', 'expense', 40000, { categoryId: 'cat_food' }),
  v3('e2', '2026-11-03', 'expense', 15000, { categoryId: 'cat_fun' }),
  v3('e3', '2026-11-04', 'expense', 50000, { categoryId: 'cat_loan' }), // préstamo: fuera del plan
  v3('t1', '2026-11-05', 'transfer', 99999, { toAccountId: 'acc2' }),
  v3('a1', '2026-11-06', 'adjustment', -7777),
  v3('c1', '2026-11-07', 'contribution', 30000, { goalId: 'g1' }),
  v3('c2', '2026-11-20', 'contribution', -5000, { goalId: 'g1', note: 'retiro' }),
  v3('c3', '2026-10-20', 'contribution', 12000, { goalId: 'g1' }),
  v3('c4', '2026-11-08', 'contribution', 1000, { goalId: 'g2' }),
];

test('v3: aportes de una meta salen de las transacciones contribution (retiro resta)', () => {
  const list = plan.contributionsOf(V3, 'g1');
  assert.deepEqual(list.map((c) => c.id), ['c3', 'c1', 'c2']);
  assert.equal(plan.savedFrom(V3, 'g1'), 37000);
  assert.equal(plan.savedFrom(V3, 'g2'), 1000);
  assert.equal(plan.savedFrom(V3, 'nada'), 0);
  const [g] = plan.withContributions([mk({ id: 'g1', target: 100000 })], V3);
  assert.equal(plan.saved(g), 37000);
  assert.equal(plan.remaining(g), 63000);
  assert.equal(plan.progress(g), 0.37);
  // sin lista de aportes usa goal.saved
  assert.equal(plan.saved({ target: 10, saved: 4 }), 4);
});

test('v3: actuals usa kind/categoryId, ignora transferencias y ajustes y excluye el grupo other', () => {
  const a = plan.actuals(V3, '2026-11', groupV3);
  assert.equal(a.income, 270000);
  assert.equal(a.needs, 40000);
  assert.equal(a.wants, 15000);
  assert.equal(a.expense, 55000);
  assert.equal(a.other, 50000);
  assert.equal(a.net, 215000);
  assert.equal(a.contributed, 26000); // 30000 − 5000 (g1) + 1000 (g2)
  assert.equal(a.days, 4);
  assert.deepEqual(a.byCategory.map((c) => c.category), ['cat_food', 'cat_fun']);
  const r = plan.comparePlan(settings, a);
  assert.deepEqual(r.needsVsPlan, { plan: 135000, real: 40000, diff: -95000 });
  assert.deepEqual(r.savedVsPlan, { plan: 54000, real: 215000, diff: 161000 });
});

test('v3: insights traduce el id de la categoría con nameOf', () => {
  const out = plan.insights(settings, [], V3, TODAY, groupV3, (id) => (id === 'cat_food' ? 'Alimentación' : id));
  assert.ok(out.some((s) => s.startsWith('Tu mayor gasto del mes es Alimentación: Bs 400,00')), out.join(' | '));
  const none = plan.insights(settings, [], [V3[4], V3[6]], TODAY, groupV3);
  assert.deepEqual(none, ['No hay gastos ni ingresos este mes: anota tus movimientos o importa tu historial.']);
});
