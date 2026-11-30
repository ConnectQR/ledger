// Fechas civiles en UTC para evitar cambios por zona horaria o horario de verano.
const date = (ymd) => new Date(`${ymd}T00:00:00Z`);
const ymd = (d) => d.toISOString().slice(0, 10);
const addDays = (value, n) => { const d = date(value); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const monthAt = (value, n, day) => {
  const d = date(value);
  return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, day)));
};

// start y end son inclusivos; custom recibe {start, end} como anchorYmd.
export function range(kind, anchorYmd, { monthStartDay = 1, weekStart = 1 } = {}) {
  if (kind === 'custom') {
    if (!anchorYmd || anchorYmd.start > anchorYmd.end) throw new RangeError('Rango inválido');
    return { kind, start: anchorYmd.start, end: anchorYmd.end };
  }
  const d = date(anchorYmd);
  if (!Number.isFinite(d.getTime())) throw new RangeError('Fecha inválida');
  let start, end;
  if (kind === 'day') start = end = anchorYmd;
  else if (kind === 'week') {
    start = addDays(anchorYmd, -((d.getUTCDay() - weekStart + 7) % 7));
    end = addDays(start, 6);
  } else if (kind === 'month') {
    if (!Number.isInteger(monthStartDay) || monthStartDay < 1 || monthStartDay > 28) throw new RangeError('Inicio de mes inválido');
    start = monthAt(anchorYmd, d.getUTCDate() < monthStartDay ? -1 : 0, monthStartDay);
    end = addDays(monthAt(start, 1, monthStartDay), -1);
  } else if (kind === 'year') {
    start = `${anchorYmd.slice(0, 4)}-01-01`;
    end = `${anchorYmd.slice(0, 4)}-12-31`;
  } else throw new RangeError('Período desconocido');
  return { kind, start, end, monthStartDay, weekStart };
}

export function shift(period, amount) {
  if (!Number.isInteger(amount)) throw new RangeError('Desplazamiento inválido');
  if (period.kind === 'custom') {
    const days = Math.round((date(period.end) - date(period.start)) / 86400000) + 1;
    return { ...period, start: addDays(period.start, days * amount), end: addDays(period.end, days * amount) };
  }
  let anchor;
  if (period.kind === 'day' || period.kind === 'week') anchor = addDays(period.start, amount * (period.kind === 'week' ? 7 : 1));
  else if (period.kind === 'month') anchor = monthAt(period.start, amount, period.monthStartDay || 1);
  else if (period.kind === 'year') anchor = monthAt(period.start, amount * 12, 1);
  else throw new RangeError('Período desconocido');
  return range(period.kind, anchor, period);
}

export function contains(period, value) { return value >= period.start && value <= period.end; }

const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function shortDate(value, year) {
  const [y, m, d] = value.split('-').map(Number);
  return `${d} ${months[m - 1]}${year ? ` ${y}` : ''}`;
}
export function label(period) {
  if (period.start === period.end) return shortDate(period.start, true);
  const crossYear = period.start.slice(0, 4) !== period.end.slice(0, 4);
  return `${shortDate(period.start, crossYear)} – ${shortDate(period.end, true)}`;
}
