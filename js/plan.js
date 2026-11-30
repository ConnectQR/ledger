// Lógica financiera pura de Little Ledger. Sin DOM, sin store.
// Los formatos (money, monthLabel) son locales y privados para no depender de format.js.
//
// Movimientos (estado v3): { kind, amount, categoryId, goalId, date, … }.
// - Lo ahorrado en una meta sale de las transacciones kind 'contribution' (retiro = amount < 0):
//   contributionsOf / savedFrom / withContributions. saved(goal) usa goal.contributions
//   (o goal.saved si no hay lista), que el store ya deriva de esas transacciones.
// - Plan vs. real (actuals): solo cuentan gastos e ingresos. Transferencias, aportes y
//   ajustes no son gasto ni ingreso. El grupo 'other' (préstamos) queda fuera de
//   necesidades, gustos y ahorro; se informa aparte en `other`.
// - También acepta el formato antiguo de Ahorro ({ type, category }) por compatibilidad.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function money(cents) {
  const neg = cents < 0;
  const abs = Math.round(Math.abs(cents));
  const int = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}Bs ${int},${dec}`;
}

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MESES[m - 1]} ${y}`;
}

function monthIndex(ym) {
  const [y, m] = ym.split('-').map(Number);
  return y * 12 + (m - 1);
}

function addMonths(ym, n) {
  const i = monthIndex(ym) + n;
  const y = Math.floor(i / 12);
  return `${y}-${String((i % 12) + 1).padStart(2, '0')}`;
}

function monthsBetween(a, b) {
  return monthIndex(b) - monthIndex(a);
}

const ym = (ymd) => String(ymd).slice(0, 7);

export function contributionsOf(transactions, goalId) {
  return (transactions || [])
    .filter((t) => t && t.kind === 'contribution' && t.goalId === goalId)
    .map((t) => ({ id: t.id, date: t.date, amount: t.amount, note: t.note || '', accountId: t.accountId }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function savedFrom(transactions, goalId) {
  return contributionsOf(transactions, goalId).reduce((s, c) => s + c.amount, 0);
}

// Metas con `contributions` y `saved` calculados desde las transacciones.
export function withContributions(goals, transactions) {
  return (goals || []).map((g) => {
    const contributions = contributionsOf(transactions, g.id);
    return { ...g, contributions, saved: contributions.reduce((s, c) => s + c.amount, 0) };
  });
}

export function saved(goal) {
  if (Array.isArray(goal.contributions)) return goal.contributions.reduce((s, c) => s + c.amount, 0);
  return Number.isFinite(goal.saved) ? goal.saved : 0;
}

export function remaining(goal) {
  return Math.max(0, goal.target - saved(goal));
}

export function progress(goal) {
  if (!(goal.target > 0)) return 0;
  return Math.min(1, Math.max(0, saved(goal) / goal.target));
}

export function monthsLeft(goal, todayYmd) {
  return Math.max(0, monthsBetween(ym(todayYmd), goal.deadline) + 1);
}

export function requiredMonthly(goal, todayYmd) {
  const rem = remaining(goal);
  const ml = monthsLeft(goal, todayYmd);
  if (rem === 0) return 0;
  return ml === 0 ? rem : Math.ceil(rem / ml);
}

export function status(goal, todayYmd) {
  const s = saved(goal);
  if (s >= goal.target) return 'completada';
  if (monthsLeft(goal, todayYmd) === 0) return 'vencida';
  const start = ym(goal.createdAt || todayYmd);
  const total = Math.max(1, monthsBetween(start, goal.deadline) + 1);
  const elapsed = Math.min(total, Math.max(0, monthsBetween(start, ym(todayYmd))));
  const expected = Math.floor((goal.target * elapsed) / total);
  return s < expected ? 'atrasada' : 'en camino';
}

export function capacity(settings) {
  const { salary, fixedExpenses, split } = settings;
  const part = (p) => Math.round((salary * p) / 100);
  return {
    needs: part(split.needs),
    wants: part(split.wants),
    savings: part(split.savings),
    freeAfterFixed: salary - fixedExpenses,
  };
}

export function projection(goal, monthly, todayYmd) {
  if (!(monthly > 0)) return null;
  const rem = remaining(goal);
  if (rem === 0) return ym(todayYmd);
  return addMonths(ym(todayYmd), Math.ceil(rem / monthly) - 1);
}

function byPriority(a, b) {
  return a.priority - b.priority || (a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0);
}

export function strategy(settings, goals, todayYmd) {
  const cur = ym(todayYmd);
  const cap = Math.round((settings.salary * settings.split.savings) / 100);
  const active = goals.filter((g) => status(g, todayYmd) !== 'completada').sort(byPriority);
  const totalRequired = active.reduce((s, g) => s + requiredMonthly(g, todayYmd), 0);
  const gap = totalRequired - cap;

  let left = cap;
  const allocations = active.map((g) => {
    const required = requiredMonthly(g, todayYmd);
    const suggested = Math.min(required, Math.max(0, left));
    left -= suggested;
    return { goalId: g.id, required, suggested, projectedDate: projection(g, suggested, todayYmd) };
  });

  const out = [];

  for (const g of active) {
    if (status(g, todayYmd) === 'vencida') out.push(`La meta «${g.name}» venció.`);
  }

  if (gap > 0) {
    const pct = settings.salary > 0 ? Math.ceil((totalRequired * 100) / settings.salary) : null;
    const live = active.filter((g) => status(g, todayYmd) !== 'vencida');
    const pool = live.length ? live : active;
    const low = pool.reduce((b, g) => (b === null || byPriority(g, b) > 0 ? g : b), null);
    const req = requiredMonthly(low, todayYmd);
    const alt = pct !== null ? `súbele el ahorro al ${pct} %` : 'sube tu ahorro';
    let msg = `No alcanza: faltan ${money(gap)}/mes`;
    if (req - gap > 0) {
      const n = Math.ceil(remaining(low) / (req - gap));
      const newYm = addMonths(cur, n - 1);
      if (newYm > low.deadline) {
        msg += `; mueve «${low.name}» a ${monthLabel(newYm)} o ${alt}.`;
      } else {
        msg += `; ${alt}.`;
      }
    } else {
      msg += `; ${alt}.`;
    }
    out.push(msg);
  } else if (gap < 0 && active.length) {
    const extra = -gap;
    for (const g of active) {
      if (status(g, todayYmd) === 'vencida' || monthsLeft(g, todayYmd) <= 1) continue;
      const budget = requiredMonthly(g, todayYmd) + extra;
      const newYm = addMonths(cur, Math.ceil(remaining(g) / budget) - 1);
      if (newYm < g.deadline) {
        out.push(`Sobra ${money(extra)}/mes: puedes adelantar «${g.name}» a ${monthLabel(newYm)}.`);
        break;
      }
    }
  }

  if (!goals.some((g) => /emergencia/i.test(g.name)) && settings.fixedExpenses > 0) {
    out.push(`No tienes fondo de emergencia: crea uno de 3 meses de gastos fijos (${money(settings.fixedExpenses * 3)}).`);
  }

  const needs = Math.round((settings.salary * settings.split.needs) / 100);
  if (settings.fixedExpenses > needs) {
    out.push(`Tus gastos fijos (${money(settings.fixedExpenses)}) superan el ${settings.split.needs} % para necesidades (${money(needs)}).`);
  }

  return { capacity: cap, totalRequired, gap, allocations, suggestions: out.slice(0, 5) };
}

// ---------- Real vs. plan (fase 2) ----------

const txKind = (t) => t.kind || t.type;
const txCategory = (t) => (t.categoryId !== undefined ? t.categoryId : t.category);

export function actuals(transactions, month, groupOf) {
  const out = { ym: month, income: 0, expense: 0, net: 0, needs: 0, wants: 0, other: 0, contributed: 0, byCategory: [], days: 0 };
  const cats = new Map();
  const days = new Set();
  for (const t of transactions || []) {
    if (!t || ym(t.date) !== month) continue;
    const kind = txKind(t);
    if (kind === 'contribution') { out.contributed += t.amount; continue; }
    if (kind !== 'income' && kind !== 'expense') continue; // transferencias y ajustes
    days.add(t.date);
    if (kind === 'income') { out.income += t.amount; continue; }
    const category = txCategory(t);
    const g = groupOf ? groupOf(category) : 'wants';
    if (g === 'other') { out.other += t.amount; continue; }
    const group = g === 'wants' ? 'wants' : 'needs';
    out.expense += t.amount;
    out[group] += t.amount;
    const e = cats.get(category) || { category, group, amount: 0, count: 0 };
    e.amount += t.amount;
    e.count += 1;
    cats.set(category, e);
  }
  out.net = out.income - out.expense;
  out.byCategory = [...cats.values()].sort((a, b) => b.amount - a.amount || (a.category < b.category ? -1 : 1));
  out.days = days.size;
  return out;
}

export function comparePlan(settings, act) {
  const cap = capacity(settings);
  const row = (plan, real) => ({ plan, real, diff: real - plan });
  return {
    incomeVsSalary: row(settings.salary, act.income),
    needsVsPlan: row(cap.needs, act.needs),
    wantsVsPlan: row(cap.wants, act.wants),
    savedVsPlan: row(cap.savings, act.net),
  };
}

function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function insights(settings, goals, transactions, todayYmd, groupOf, nameOf) {
  const cur = ym(todayYmd);
  const act = actuals(transactions, cur, groupOf);
  const out = [];
  if (act.days === 0) {
    out.push('No hay gastos ni ingresos este mes: anota tus movimientos o importa tu historial.');
    return out;
  }
  const cap = capacity(settings);
  if (cap.wants > 0 && act.wants > 0) {
    out.push(`Este mes llevas ${money(act.wants)} en gustos, ${Math.round((act.wants * 100) / cap.wants)} % de lo planificado.`);
  }
  if (act.byCategory.length && act.expense > 0) {
    const top = act.byCategory[0];
    const topName = nameOf ? nameOf(top.category) : top.category;
    out.push(`Tu mayor gasto del mes es ${topName}: ${money(top.amount)} (${Math.round((top.amount * 100) / act.expense)} % del total).`);
  }
  const day = Math.max(1, Number(todayYmd.slice(8, 10)));
  const dim = daysInMonth(cur);
  if (act.expense > 0) {
    const projected = Math.round((act.expense * dim) / day);
    const left = settings.salary - projected;
    out.push(`Al ritmo de este mes terminarías gastando ${money(projected)}; te quedarían ${money(left)} para ahorrar (plan: ${money(cap.savings)}).`);
  }
  const past = [];
  for (let i = 1; i <= 3; i++) {
    const a = actuals(transactions, addMonths(cur, -i), groupOf);
    if (a.days > 0) past.push(a);
  }
  if (past.length) {
    const avg = Math.round(past.reduce((s, a) => s + a.net, 0) / past.length);
    const label = `últimos ${past.length} ${past.length === 1 ? 'mes' : 'meses'}`;
    const goal = (goals || []).filter((g) => remaining(g) > 0).sort(byPriority)[0];
    if (goal && avg > 0) {
      const when = projection(goal, avg, todayYmd);
      out.push(`Tu ahorro real promedio (${label}) es ${money(avg)}/mes; a ese ritmo «${goal.name}» llegaría en ${monthLabel(when)}.`);
    } else {
      out.push(`Tu ahorro real promedio (${label}) es ${money(avg)}/mes.`);
    }
  }
  return out.slice(0, 5);
}
