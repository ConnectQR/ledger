import test from 'node:test';
import assert from 'node:assert/strict';
import { range, shift, label, contains } from '../js/periods.js';

test('semana empieza lunes o domingo y cruza año', () => {
  const monday = range('week', '2026-01-01');
  assert.deepEqual([monday.start, monday.end], ['2025-12-29', '2026-01-04']);
  const sunday = range('week', '2026-01-01', { weekStart: 0 });
  assert.deepEqual([sunday.start, sunday.end], ['2025-12-28', '2026-01-03']);
  assert.equal(shift(sunday, 1).start, '2026-01-04');
});

test('mes de inicio 25, año bisiesto y desplazamientos', () => {
  const feb = range('month', '2024-02-24', { monthStartDay: 25 });
  assert.deepEqual([feb.start, feb.end], ['2024-01-25', '2024-02-24']);
  const next = shift(feb, 1);
  assert.deepEqual([next.start, next.end], ['2024-02-25', '2024-03-24']);
  assert.equal(shift(next, -1).start, feb.start);
  assert.equal(range('month', '2024-02-25', { monthStartDay: 25 }).start, next.start);
  assert.equal(range('month', '2024-02-10').end, '2024-02-29');
});

test('día, año, rango personalizado y límites inclusivos', () => {
  assert.equal(shift(range('day', '2026-12-31'), 1).start, '2027-01-01');
  assert.equal(shift(range('year', '2024-02-29'), 1).end, '2025-12-31');
  const custom = range('custom', { start: '2026-11-23', end: '2026-11-29' });
  assert.ok(contains(custom, '2026-11-23') && contains(custom, '2026-11-29'));
  assert.ok(!contains(custom, '2026-11-30'));
  assert.equal(label(custom), '23 nov – 29 nov 2026');
  assert.deepEqual([shift(custom, -1).start, shift(custom, -1).end], ['2026-11-16', '2026-11-22']);
});

