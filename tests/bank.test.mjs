import assert from 'node:assert/strict';
import test from 'node:test';

import { buildBankPlan, classifyRow, merchantKeyOf, parseBankCsv, reconcile } from '../js/bank.js';

// Datos 100 % sintéticos: cuentas, nombres y montos inventados.
const FIRME = '1000000001';
const AMOR = '1000000002';
const SILLA = '1000000003';
const MAP = { [FIRME]: 'a-firme', [AMOR]: 'a-amor', [SILLA]: 'a-silla' };
const HEADER = 'FECHA;HORA;OFICINA/CANAL;TRANSACCIÓN;DESCRIPCIÓN;DÉBITO;CRÉDITO;SALDO';

function statement(account, opening, closing, lines, period = ['01/11/2026', '30/11/2026']) {
  return [
    'EXTRACTO DE CUENTA',
    `NRO. DE CUENTA: ${account}`,
    '"CLIENTE: PERSONA DE PRUEBA "',
    'EXPRESADO EN BOLIVIANOS',
    `PERIODO DEL ${period[0]} AL ${period[1]}`,
    'Banco Ganadero S.A. - GanaMóvil',
    'Fecha y Hora: 3/12/2026 1:54:20 PM',
    '',
    `SALDO ANTERIOR: ${opening}`,
    '',
    HEADER,
    ...lines,
    `SALDO ACTUAL: ${closing}`,
    'CANTIDAD DÉBITOS: 1',
    'CANTIDAD CRÉDITOS: 1',
    '',
  ].join('\n');
}
const line = (date, time, channel, ref, desc, deb, cred, saldo) => `${date};${time};${channel};${ref};${desc};${deb};${cred};${saldo}`;

// ---------------------------------------------------------------- 1. parser

test('parser: dos extractos, miles, saldo negativo, comillas, BOM y CRLF', () => {
  const a = statement(FIRME, '23.44', '-77.37', [
    line('01/11/2026', '07:50:19', 'WEB/MOV/KSC', '800000001', 'TRANSF. QR ACH Nro. 1450000001 BANCO MERCANTIL 5550001 Tienda Uno', '0.00', '+1,000.00', '1,023.44'),
    line('02/11/2026', '8:05:00', 'ATM/POS', '800000002', '"POS CAFE; DEL PARQUE   Tarj: 1988 BO"', '-2,772.00', '0.00', '-1,748.56'),
    line('03/11/2026', '09:00:00', 'WEB', '800000003', 'Seguro 12-2026 421828-XXXXXX-1988', '-94.89', '0.00', '-77.37'),
  ]);
  const b = statement(AMOR, '0.00', '3,398.11', []);
  const text = `﻿${a}\n${b}`.replace(/\n/g, '\r\n');
  const { statements, warnings } = parseBankCsv(text);
  assert.equal(warnings.length, 0, warnings.join('|'));
  assert.equal(statements.length, 2);
  const [s1, s2] = statements;
  assert.equal(s1.account, FIRME);
  assert.equal(s1.periodFrom, '2026-11-01');
  assert.equal(s1.periodTo, '2026-11-30');
  assert.equal(s1.openingBalance, 2344);
  assert.equal(s1.closingBalance, -7737);
  assert.equal(s1.rows.length, 3);
  assert.deepEqual(s1.rows[0], {
    ref: '800000001', date: '2026-11-01', time: '07:50', channel: 'WEB/MOV/KSC',
    description: 'TRANSF. QR ACH Nro. 1450000001 BANCO MERCANTIL 5550001 Tienda Uno',
    debit: 0, credit: 100000, balance: 102344,
  });
  assert.equal(s1.rows[1].debit, 277200);
  assert.equal(s1.rows[1].time, '08:05');
  assert.equal(s1.rows[1].description, 'POS CAFE; DEL PARQUE Tarj: 1988 BO');
  assert.equal(s1.rows[1].balance, -174856);
  assert.equal(s1.rows[2].debit, 9489);
  assert.equal(s2.account, AMOR);
  assert.equal(s2.closingBalance, 339811);
  assert.equal(s2.rows.length, 0);
});

test('parser: línea corrupta → warning, sin lanzar error', () => {
  const text = statement(FIRME, '0.00', '10.00', [
    line('01/11/2026', '07:50:19', 'WEB', '1', 'Intereses Ganados 1000000001', '0.00', '+10.00', '10.00'),
    '05/11/2026;07:50:19;WEB;2;falta todo',
    line('31/02/2026', '07:50:19', 'WEB', '3', 'Fecha imposible', '0.00', '+1.00', '11.00'),
    line('06/11/2026', '07:50:19', 'WEB', '4', 'Monto raro', 'abc', '0.00', '11.00'),
  ]);
  const { statements, warnings } = parseBankCsv(text);
  assert.equal(statements[0].rows.length, 1);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.every((w) => /^Línea \d+:/.test(w)));
});

test('parser: sin extractos válidos → statements vacío y un warning', () => {
  for (const text of ['', 'hola mundo\nesto no es un extracto', null]) {
    const r = parseBankCsv(text);
    assert.deepEqual(r.statements, []);
    assert.equal(r.warnings.length, 1);
  }
});

// -------------------------------------------------------- 2. classifyRow

test('classifyRow: tipos, nombre limpio y merchantKey estable', () => {
  const nums = [FIRME, AMOR];
  const c = (description) => classifyRow({ description }, nums);

  const own = c(`Transferencia a ${AMOR}.   PERSONA DE PRUEBA    Sin referencia`);
  assert.equal(own.type, 'own');
  assert.equal(own.ownAccount, AMOR);
  assert.equal(own.counterparty, 'Persona De Prueba');

  const ownFrom = c(`Transferencia de ${FIRME}. PERSONA DE PRUEBA Sin detalle`);
  assert.equal(ownFrom.type, 'own');
  assert.equal(ownFrom.ownAccount, FIRME);

  const other = c('Transferencia a 9990000007.   JUANA PEREZ ROJAS    Sin referencia');
  assert.equal(other.type, 'transfer');
  assert.equal(other.counterparty, 'Juana Perez Rojas');
  assert.equal(other.ownAccount, null);

  const qr = c('TRANSF.  QR ACH Nro. 1450000099 BANCO DE CREDITO 2060001 INBODI SRL Caja 1');
  assert.equal(qr.type, 'qr');
  assert.equal(qr.counterparty, 'Inbodi Srl');
  assert.equal(qr.merchantKey, 'inbodi srl');

  const qr2 = c('TRANSF.  QR ACH Nro. 1450000100 BANCO MERCANTIL SANTA CRUZ S.A. 5550002 PEDIDOS YA BOLIVIA END USER');
  assert.equal(qr2.counterparty, 'Pedidos Ya Bolivia End User');

  const ach = c('TRANSF.  ACH Nro. 1450000101 BANCO UNION 3330001 BOLIVIAN FOODS SA SC   Sin definir');
  assert.equal(ach.type, 'transfer');
  assert.equal(ach.counterparty, 'Bolivian Foods Sa Sc');

  const pos = c('POS FARMACIA EL SOL   Tarj: 1988 BO');
  assert.equal(pos.type, 'pos');
  assert.equal(pos.counterparty, 'Farmacia El Sol');

  const seg = c('Seguro 12-2026 421828-XXXXXX-1988');
  assert.equal(seg.type, 'insurance');
  assert.equal(seg.counterparty, 'Seguro tarjeta');

  assert.equal(c(`Intereses Ganados ${FIRME}`).type, 'interest');
  assert.equal(c('Retencion de Impuestos IVA').type, 'iva');
  assert.equal(c('Comisión rara').type, 'other');

  // Clave estable: tildes, mayúsculas, signos y espacios no la cambian.
  assert.equal(merchantKeyOf('  Café   “Ñandú” S.R.L. '), 'cafe nandu s r l');
  assert.equal(classifyRow({ description: 'POS CAFÉ  DEL   SOL Tarj: 1988 BO' }).merchantKey,
    classifyRow({ description: 'POS Cafe del Sol Tarj: 1988 BO' }).merchantKey);
});

// ------------------------------------------------------------- 3. el plan

const manual = (id, kind, amount, accountId, date, time, extra = {}) => ({ id, kind, amount, accountId, date, time, note: 'a mano', source: 'manual', ...extra });

function parse1(account, rows, closing = '0.00') {
  return parseBankCsv(statement(account, '0.00', closing, rows)).statements;
}

test('plan: mismo día y monto → matched; ±1 día también; sin tocar lo demás', () => {
  const st = parse1(FIRME, [
    line('05/11/2026', '12:00:00', 'ATM/POS', '10', 'POS CAFE UNO   Tarj: 1988 BO', '-50.00', '0.00', '0.00'),
    line('09/11/2026', '23:50:00', 'ATM/POS', '11', 'POS CAFE DOS   Tarj: 1988 BO', '-30.00', '0.00', '0.00'),
    line('12/11/2026', '10:00:00', 'ATM/POS', '12', 'POS CAFE TRES   Tarj: 1988 BO', '-20.00', '0.00', '0.00'),
  ]);
  const transactions = [
    manual('m1', 'expense', 5000, 'a-firme', '2026-11-05', '18:00'),
    manual('m2', 'expense', 3000, 'a-firme', '2026-11-10', '00:10'), // +1 día
    manual('m3', 'expense', 2000, 'a-firme', '2026-11-14', '10:00'), // 2 días: no empareja
    manual('m4', 'expense', 5000, 'a-amor', '2026-11-05', '12:00'), // otra cuenta
    manual('m5', 'income', 3000, 'a-firme', '2026-11-09', '12:00'), // otro flujo
  ];
  const plan = buildBankPlan(st, { accountMap: MAP, transactions, merchantCategories: {} });
  assert.deepEqual(plan.matched.map((m) => [m.txId, m.bankRef, m.merchant]), [
    ['m1', `${FIRME}:10`, 'Cafe Uno'],
    ['m2', `${FIRME}:11`, 'Cafe Dos'],
  ]);
  assert.equal(plan.created.length, 1);
  assert.equal(plan.created[0].tx.amount, 2000);
  assert.equal(plan.ambiguous.length, 0);
  assert.equal(plan.summary.matched, 2);
  assert.equal(plan.summary.created, 1);
});

test('plan: dos manuales idénticos → ambiguous; con hora distinta se resuelve', () => {
  const st = parse1(FIRME, [
    line('05/11/2026', '12:00:00', 'ATM/POS', '10', 'POS CAFE UNO   Tarj: 1988 BO', '-50.00', '0.00', '0.00'),
  ]);
  const idem = [
    manual('m1', 'expense', 5000, 'a-firme', '2026-11-05', '12:00'),
    manual('m2', 'expense', 5000, 'a-firme', '2026-11-05', '12:00'),
  ];
  const plan = buildBankPlan(st, { accountMap: MAP, transactions: idem });
  assert.equal(plan.matched.length, 0);
  assert.equal(plan.created.length, 0);
  assert.equal(plan.ambiguous.length, 1);
  assert.deepEqual(plan.ambiguous[0].candidates.sort(), ['m1', 'm2']);

  const dist = [idem[0], { ...idem[1], time: '12:40' }];
  const plan2 = buildBankPlan(st, { accountMap: MAP, transactions: dist });
  assert.deepEqual(plan2.matched.map((m) => m.txId), ['m1']);
  assert.equal(plan2.ambiguous.length, 0);
});

test('plan: un manual para dos filas iguales no se reutiliza', () => {
  const st = parse1(FIRME, [
    line('05/11/2026', '12:00:00', 'ATM/POS', '10', 'POS CAFE UNO   Tarj: 1988 BO', '-50.00', '0.00', '0.00'),
    line('05/11/2026', '12:05:00', 'ATM/POS', '11', 'POS CAFE UNO   Tarj: 1988 BO', '-50.00', '0.00', '0.00'),
  ]);
  const plan = buildBankPlan(st, { accountMap: MAP, transactions: [manual('m1', 'expense', 5000, 'a-firme', '2026-11-05', '12:01')] });
  assert.equal(plan.matched.length, 1);
  assert.equal(plan.matched[0].txId, 'm1');
  assert.equal(plan.matched[0].bankRef, `${FIRME}:10`);
  assert.equal(plan.created.length + plan.ambiguous.length, 1);
  assert.equal(plan.created[0].tx.bankRef, `${FIRME}:11`);
});

test('plan: transferencia propia en ambos extractos → una sola transferencia', () => {
  const out = line('20/11/2026', '09:00:00', 'WEB', '999000001', `Transferencia a ${AMOR}.   PERSONA DE PRUEBA    Sin referencia`, '-300.00', '0.00', '0.00');
  const inn = line('20/11/2026', '09:00:00', 'WEB', '999000001', `Transferencia de ${FIRME}.   PERSONA DE PRUEBA    Sin referencia`, '0.00', '+300.00', '0.00');
  const statements = [...parse1(FIRME, [out]), ...parse1(AMOR, [inn])];
  const plan = buildBankPlan(statements, { accountMap: MAP, transactions: [] });
  assert.equal(plan.created.length, 1);
  const { tx } = plan.created[0];
  assert.deepEqual(
    { kind: tx.kind, amount: tx.amount, from: tx.accountId, to: tx.toAccountId, ref: tx.bankRef, source: tx.source },
    { kind: 'transfer', amount: 30000, from: 'a-firme', to: 'a-amor', ref: '999000001', source: 'banco' },
  );
  assert.equal(tx.categoryName, undefined);
  assert.equal(plan.duplicates, 0);

  // Solo un lado en los archivos, el otro número mapeado: se crea igual completa.
  const soloEntrada = buildBankPlan(parse1(AMOR, [inn]), { accountMap: MAP, transactions: [] });
  assert.equal(soloEntrada.created.length, 1);
  assert.equal(soloEntrada.created[0].tx.accountId, 'a-firme');
  assert.equal(soloEntrada.created[0].tx.toAccountId, 'a-amor');

  // Si el otro número NO está mapeado, es un gasto normal.
  const sinOtro = buildBankPlan(parse1(FIRME, [out]), { accountMap: { [FIRME]: 'a-firme' }, transactions: [] });
  assert.equal(sinOtro.created[0].tx.kind, 'expense');
  assert.equal(sinOtro.created[0].tx.bankRef, `${FIRME}:999000001`);

  // Empareja con una transferencia manual de las mismas cuentas, ±1 día.
  const man = { id: 'tm', kind: 'transfer', amount: 30000, accountId: 'a-firme', toAccountId: 'a-amor', date: '2026-11-21', time: '08:00', source: 'manual' };
  const conManual = buildBankPlan(statements, { accountMap: MAP, transactions: [man] });
  assert.equal(conManual.created.length, 0);
  assert.deepEqual(conManual.matched.map((m) => [m.txId, m.bankRef]), [['tm', '999000001']]);
});

test('plan: el 24/11 entre cuentas propias produce solo transferencias', () => {
  const pairs = [
    ['24/11/2026', '10:00:00', '999100001', FIRME, AMOR, '2,772.00'],
    ['24/11/2026', '10:00:01', '999100002', FIRME, SILLA, '383.89'],
    ['24/11/2026', '10:00:02', '999100003', AMOR, SILLA, '2,388.00'],
    ['24/11/2026', '10:01:00', '999100004', FIRME, AMOR, '180.00'],
    ['24/11/2026', '10:01:01', '999100005', FIRME, AMOR, '180.00'],
    ['24/11/2026', '10:01:02', '999100006', FIRME, AMOR, '180.00'],
  ];
  const rowsBy = { [FIRME]: [], [AMOR]: [], [SILLA]: [] };
  for (const [d, t, ref, from, to, amount] of pairs) {
    rowsBy[from].push(line(d, t, 'WEB', ref, `Transferencia a ${to}.   PERSONA DE PRUEBA    Sin referencia`, `-${amount}`, '0.00', '0.00'));
    rowsBy[to].push(line(d, t, 'WEB', ref, `Transferencia de ${from}.   PERSONA DE PRUEBA    Sin referencia`, '0.00', `+${amount}`, '0.00'));
  }
  const statements = [FIRME, AMOR, SILLA].flatMap((n) => parse1(n, rowsBy[n]));
  const plan = buildBankPlan(statements, { accountMap: MAP, transactions: [] });
  assert.equal(plan.created.length, 6);
  assert.ok(plan.created.every((c) => c.tx.kind === 'transfer'));
  assert.deepEqual(plan.created.map((c) => c.tx.amount).sort((a, b) => a - b), [18000, 18000, 18000, 38389, 238800, 277200]);
  assert.equal(new Set(plan.created.map((c) => c.tx.bankRef)).size, 6);
});

test('plan: intereses + IVA de 3 cuentas → un ingreso neto por cuenta', () => {
  const mk = (n, interest, iva) => parse1(n, [
    line('30/11/2026', '23:59:59', 'SANTA CRUZ (SC)', '700000001', `Intereses Ganados ${n}`, '0.00', `+${interest}`, '0.00'),
    line('30/11/2026', '23:59:59', 'SANTA CRUZ (SC)', '700000002', 'Retencion de Impuestos IVA', `-${iva}`, '0.00', '0.00'),
  ]);
  const statements = [...mk(FIRME, '10.00', '1.30'), ...mk(AMOR, '4.00', '0.52'), ...mk(SILLA, '0.10', '0.20')];
  const plan = buildBankPlan(statements, { accountMap: MAP, transactions: [] });
  assert.equal(plan.created.length, 2, 'la de neto ≤ 0 no se crea');
  const byAccount = Object.fromEntries(plan.created.map((c) => [c.tx.accountId, c.tx]));
  assert.equal(byAccount['a-firme'].amount, 870);
  assert.equal(byAccount['a-firme'].kind, 'income');
  assert.equal(byAccount['a-firme'].categoryName, 'Intereses');
  assert.equal(byAccount['a-firme'].bankRef, `int:${FIRME}:2026-11`);
  assert.equal(byAccount['a-firme'].date, '2026-11-30');
  assert.equal(byAccount['a-amor'].amount, 348);
});

test('plan: segunda corrida con los bankRef ya presentes → todo duplicado', () => {
  const rows = (n) => [
    line('05/11/2026', '12:00:00', 'ATM/POS', '10', 'POS CAFE UNO   Tarj: 1988 BO', '-50.00', '0.00', '0.00'),
    line('06/11/2026', '12:00:00', 'WEB', '11', 'TRANSF. QR ACH Nro. 1450000001 BANCO MERCANTIL 5550001 Tienda Uno', '0.00', '+20.00', '0.00'),
    line('20/11/2026', '09:00:00', 'WEB', '999000001', `Transferencia a ${AMOR}.   X    Sin referencia`, '-300.00', '0.00', '0.00'),
    line('30/11/2026', '23:59:59', 'SANTA CRUZ (SC)', '700000001', `Intereses Ganados ${n}`, '0.00', '+10.00', '0.00'),
    line('30/11/2026', '23:59:59', 'SANTA CRUZ (SC)', '700000002', 'Retencion de Impuestos IVA', '-1.30', '0.00', '0.00'),
  ];
  const statements = parse1(FIRME, rows(FIRME));
  const first = buildBankPlan(statements, { accountMap: MAP, transactions: [manual('m1', 'expense', 5000, 'a-firme', '2026-11-05', '12:30')] });
  assert.equal(first.matched.length, 1);
  assert.equal(first.created.length, 3);

  // Aplica el plan a mano: lo emparejado recibe bankRef; lo creado entra como movimiento.
  const stored = [{ ...manual('m1', 'expense', 5000, 'a-firme', '2026-11-05', '12:30'), bankRef: first.matched[0].bankRef },
    ...first.created.map((c, i) => ({ id: `n${i}`, ...c.tx }))];
  const second = buildBankPlan(statements, { accountMap: MAP, transactions: stored });
  assert.equal(second.created.length, 0);
  assert.equal(second.matched.length, 0);
  assert.equal(second.ambiguous.length, 0);
  assert.equal(second.duplicates, 5); // POS + QR + transferencia + intereses + IVA
  // Y subir el mismo archivo dos veces seguidas no duplica.
  const doble = buildBankPlan([...statements, ...statements], { accountMap: MAP, transactions: [] });
  assert.equal(doble.created.length, first.created.length + 1);
  assert.equal(doble.duplicates, 5);
});

test('plan: merchantCategories aplicada; si no, "Por clasificar"', () => {
  const st = parse1(FIRME, [
    line('05/11/2026', '12:00:00', 'WEB', '10', 'TRANSF. QR ACH Nro. 1450000001 BANCO DE CREDITO 2060001 INBODI SRL Caja 1', '-35.00', '0.00', '0.00'),
    line('06/11/2026', '12:00:00', 'ATM/POS', '11', 'POS TIENDA NUEVA   Tarj: 1988 BO', '-12.00', '0.00', '0.00'),
    line('07/11/2026', '12:00:00', 'WEB', '12', 'Seguro 12-2026 421828-XXXXXX-1988', '-94.89', '0.00', '0.00'),
  ]);
  const plan = buildBankPlan(st, { accountMap: MAP, transactions: [], merchantCategories: { 'inbodi srl': 'cat-comida' } });
  const [qr, pos, seg] = plan.created.map((c) => c.tx);
  assert.equal(qr.categoryId, 'cat-comida');
  assert.equal(qr.categoryName, undefined);
  assert.equal(qr.note, 'Inbodi Srl');
  assert.equal(qr.merchant, 'Inbodi Srl');
  assert.equal(pos.categoryName, 'Por clasificar');
  assert.equal(pos.categoryId, undefined);
  assert.equal(seg.note, 'Seguro tarjeta');
  assert.ok(plan.created.every((c) => c.tx.source === 'banco' && c.tx.kind === 'expense'));
});

test('plan: cuenta sin mapear → unmapped y no se planifica', () => {
  const extra = '1000000999';
  const statements = [
    ...parse1(FIRME, [line('05/11/2026', '12:00:00', 'ATM/POS', '10', 'POS CAFE UNO   Tarj: 1988 BO', '-50.00', '0.00', '0.00')]),
    ...parse1(extra, [line('05/11/2026', '12:00:00', 'ATM/POS', '20', 'POS CAFE DOS   Tarj: 1988 BO', '-70.00', '0.00', '0.00')]),
  ];
  const plan = buildBankPlan(statements, { accountMap: MAP, transactions: [] });
  assert.deepEqual(plan.unmapped, [extra]);
  assert.equal(plan.created.length, 1);
  assert.equal(plan.created[0].tx.amount, 5000);
  assert.deepEqual(plan.summary.accounts.map((a) => a.account), [FIRME]);
});

// ---------------------------------------------------------------- 4. cuadre

test('reconcile: diferencia 0 y distinta de 0', () => {
  const statements = [
    ...parseBankCsv(statement(FIRME, '0.00', '289.87', [])).statements,
    ...parseBankCsv(statement(AMOR, '0.00', '-77.37', [])).statements,
  ];
  const plan = buildBankPlan(statements, { accountMap: MAP, transactions: [] });
  const r = reconcile(plan.summary, { 'a-firme': 28987, 'a-amor': -5000 }, MAP);
  assert.deepEqual(r, [
    { account: FIRME, accountId: 'a-firme', bank: 28987, app: 28987, diff: 0 },
    { account: AMOR, accountId: 'a-amor', bank: -7737, app: -5000, diff: 2737 },
  ]);
  // También acepta el resultado de store.balances().
  const viaStore = reconcile(plan.summary, { accounts: [{ id: 'a-firme', balance: 28987 }, { id: 'a-amor', balance: -7737 }], total: 0 }, MAP);
  assert.ok(viaStore.every((x) => x.diff === 0));
});
