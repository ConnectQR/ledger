import { contains, range as periodRange, shift } from './periods.js';

// Todos los importes son centavos. El rango es inclusivo.
export function totals(txs, range) {
  const result = { income: 0, expense: 0, net: 0 };
  for (const tx of txs) {
    if (range && !contains(range, tx.date)) continue;
    if (tx.kind === 'income' || tx.kind === 'expense') result[tx.kind] += tx.amount;
  }
  result.net = result.income - result.expense;
  return result;
}

// kind selecciona gasto o ingreso; cada fila conserva el ID de categoría.
export function byCategory(txs, range, kind = 'expense') {
  if (kind !== 'expense' && kind !== 'income') return [];
  const sums = new Map();
  for (const tx of txs) {
    if (tx.kind !== kind || (range && !contains(range, tx.date))) continue;
    sums.set(tx.categoryId, (sums.get(tx.categoryId) || 0) + tx.amount);
  }
  const total = [...sums.values()].reduce((a, b) => a + b, 0);
  return [...sums].map(([categoryId, amount]) => ({ categoryId, amount, percent: total ? amount * 100 / total : 0 }))
    .sort((a, b) => b.amount - a.amount || String(a.categoryId).localeCompare(String(b.categoryId)));
}

// Devuelve todos los intervalos que solapan el rango, incluidos los vacíos.
export function series(txs, granularity, range) {
  const result = [];
  let bucket = periodRange(granularity, range.start, range);
  while (bucket.start <= range.end) {
    const bounds = { start: bucket.start < range.start ? range.start : bucket.start, end: bucket.end > range.end ? range.end : bucket.end };
    result.push({ start: bounds.start, end: bounds.end, ...totals(txs, bounds) });
    bucket = shift(bucket, 1);
  }
  return result;
}

// Solo movimientos de ingreso y gasto participan en el ranking.
export function topTags(txs, range) {
  const sums = new Map();
  for (const tx of txs) {
    if ((tx.kind !== 'expense' && tx.kind !== 'income') || (range && !contains(range, tx.date))) continue;
    for (const tag of new Set(tx.tags || [])) sums.set(tag, (sums.get(tag) || 0) + tx.amount);
  }
  return [...sums].map(([tag, amount]) => ({ tag, amount }))
    .sort((a, b) => b.amount - a.amount || a.tag.localeCompare(b.tag));
}


