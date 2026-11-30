const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const MONTHS_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

function pad2(value) {
  return String(value).padStart(2, '0');
}

function parseMonth(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

function parseDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

export function money(cents) {
  const numeric = Number(cents);
  if (!Number.isFinite(numeric)) return 'Bs 0,00';

  const rounded = Math.round(numeric);
  const sign = rounded < 0 ? '-' : '';
  const absolute = Math.abs(rounded);
  const units = Math.floor(absolute / 100);
  const decimals = absolute % 100;
  const grouped = String(units).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Bs ${grouped},${pad2(decimals)}`;
}

export function parseAmount(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return Number.NaN;

  let input = String(value).trim();
  if (!input) return Number.NaN;

  let sign = 1;
  if (input[0] === '+' || input[0] === '-') {
    sign = input[0] === '-' ? -1 : 1;
    input = input.slice(1);
  }
  if (!input || !/^\d[\d.,]*$/.test(input)) return Number.NaN;

  const commaCount = (input.match(/,/g) || []).length;
  const dotCount = (input.match(/\./g) || []).length;
  let integerPart = input;
  let decimalPart = '';

  if (commaCount && dotCount) {
    const decimalSeparator = input.lastIndexOf(',') > input.lastIndexOf('.') ? ',' : '.';
    const splitAt = input.lastIndexOf(decimalSeparator);
    integerPart = input.slice(0, splitAt);
    decimalPart = input.slice(splitAt + 1);
    const groupingSeparator = decimalSeparator === ',' ? '.' : ',';
    if (
      !/^\d{1,3}(?:[.,]\d{3})*$/.test(integerPart) ||
      integerPart.includes(decimalSeparator) ||
      !integerPart.includes(groupingSeparator)
    ) {
      return Number.NaN;
    }
  } else if (commaCount === 1 || dotCount === 1) {
    const separator = commaCount === 1 ? ',' : '.';
    const [before, after] = input.split(separator);
    if (!before || !after) return Number.NaN;

    if (after.length === 3 && before.length <= 3) {
      integerPart = `${before}${after}`;
    } else {
      integerPart = before;
      decimalPart = after;
    }
  } else if (commaCount > 1 || dotCount > 1) {
    const separator = commaCount > 1 ? ',' : '.';
    const groupedPattern = new RegExp(`^\\d{1,3}(?:\\${separator}\\d{3})+$`);
    if (!groupedPattern.test(input)) return Number.NaN;
    integerPart = input.split(separator).join('');
  }

  integerPart = integerPart.replace(/[.,]/g, '');
  if (!/^\d+$/.test(integerPart) || !/^\d{0,2}$/.test(decimalPart)) return Number.NaN;

  const cents = Number(integerPart) * 100 + Number(decimalPart.padEnd(2, '0') || 0);
  return Number.isSafeInteger(cents) ? sign * cents : Number.NaN;
}

export function today() {
  const date = new Date();
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function currentMonth() {
  return today().slice(0, 7);
}

export function monthLabel(ym) {
  const parsed = parseMonth(ym);
  return parsed ? `${MONTHS[parsed.month - 1]} ${parsed.year}` : '';
}

export function dateLabel(ymd) {
  const parsed = parseDate(ymd);
  return parsed ? `${pad2(parsed.day)} ${MONTHS_SHORT[parsed.month - 1]} ${parsed.year}` : '';
}

export function addMonths(ym, amount) {
  const parsed = parseMonth(ym);
  if (!parsed || !Number.isInteger(amount)) return '';

  const absoluteMonth = parsed.year * 12 + (parsed.month - 1) + amount;
  const year = Math.floor(absoluteMonth / 12);
  const month = ((absoluteMonth % 12) + 12) % 12;
  return `${String(year).padStart(4, '0')}-${pad2(month + 1)}`;
}

export function monthsBetween(a, b) {
  const start = parseMonth(a);
  const end = parseMonth(b);
  if (!start || !end) return Number.NaN;
  return (end.year - start.year) * 12 + end.month - start.month;
}
