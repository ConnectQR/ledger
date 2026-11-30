import test from 'node:test';
import assert from 'node:assert/strict';
import { totals, byCategory, series, topTags } from '../js/stats.js';

const r = { start: '2026-11-01', end: '2026-11-30' };
const txs = [
  { kind: 'income', amount: 1000, date: '2026-11-01', categoryId: 'salary', tags: ['trabajo'] },
  { kind: 'expense', amount: 300, date: '2026-11-02', categoryId: 'food', tags: ['casa', 'casa'] },
  { kind: 'expense', amount: 100, date: '2026-11-30', categoryId: 'fun', tags: ['casa'] },
  ...['contribution', 'transfer', 'adjustment'].map(kind => ({ kind, amount: 5000, date: '2026-11-02', categoryId: 'food', tags: ['casa'] })),
  { kind: 'expense', amount: 9000, date: '2026-12-01', categoryId: 'food', tags: ['casa'] },
];

test('totales y categorías excluyen otros tipos y fechas', () => {
  assert.deepEqual(totals(txs, r), { income: 1000, expense: 400, net: 600 });
  assert.deepEqual(byCategory(txs, r), [
    { categoryId: 'food', amount: 300, percent: 75 }, { categoryId: 'fun', amount: 100, percent: 25 },
  ]);
  assert.deepEqual(byCategory(txs, r, 'income'), [{ categoryId: 'salary', amount: 1000, percent: 100 }]);
  assert.deepEqual(byCategory([], r), []);
  assert.deepEqual(topTags(txs, r), [{ tag: 'trabajo', amount: 1000 }, { tag: 'casa', amount: 400 }]);
});

test('series por día, semana, mes y año incluyen intervalos vacíos y recortan límites', () => {
  const small = { start: '2026-11-01', end: '2026-11-03', weekStart: 0 };
  const days = series(txs, 'day', small);
  assert.deepEqual(days.map(x => x.net), [1000, -300, 0]);
  assert.deepEqual(series(txs, 'week', small), [{ start: small.start, end: small.end, income: 1000, expense: 300, net: 700 }]);
  assert.deepEqual(series(txs, 'month', r), [{ start: r.start, end: r.end, income: 1000, expense: 400, net: 600 }]);
  assert.deepEqual(series(txs, 'year', r), [{ start: r.start, end: r.end, income: 1000, expense: 400, net: 600 }]);
  assert.deepEqual(series([], 'month', { start: '2024-02-24', end: '2024-03-26', monthStartDay: 25 }).map(x => [x.start, x.end]), [
    ['2024-02-24', '2024-02-24'], ['2024-02-25', '2024-03-24'], ['2024-03-25', '2024-03-26'],
  ]);
});
