const STYLE = 'l5-style';
export function setup() {
  if (document.getElementById(STYLE)) return;
  const style = document.createElement('style');
  style.id = STYLE;
  style.textContent = `
body:has(.l5) { height:100dvh; overflow:hidden; }
main.view:has(.l5) { height:calc(100dvh - 54px - var(--nav-height) - var(--safe-bottom)); padding:10px var(--page-pad) 0; }
.l5 { height:100%; display:flex; flex-direction:column; gap:8px; min-height:0; }
.l5-head,.l5-actions,.l5-row { display:flex; align-items:center; gap:8px; }
.l5-head { justify-content:space-between; }
.l5-head select { max-width:55%; font:inherit; color:var(--ink); background:var(--paper); border:1px solid var(--rule); border-radius:8px; padding:6px; }
.l5-balance { font-size:1.35rem; white-space:nowrap; }
.l5-actions > * { flex:1; text-align:center; }
.l5 .period-picker { flex:none; }
.l5-content { flex:1; min-height:0; display:flex; flex-direction:column; gap:4px; }
.l5-chart { display:flex; justify-content:center; flex:none; }
.l5-chart .donut { margin:0; }
.l5-list { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; }
.l5-row { width:100%; min-height:52px; border:0; border-bottom:1px solid var(--rule); background:none; color:var(--ink); text-align:left; font:inherit; padding:7px 2px; cursor:pointer; }
.l5-row .l5-name { flex:1; min-width:0; overflow-wrap:anywhere; }
.l5-row .num { white-space:nowrap; }
.l5-title { margin:0; font-size:1.35rem; }
.l5-total { font-size:1.5rem; }
.l5-back { color:var(--ink-soft); }
@media (max-height:700px) { .l5-chart .donut { transform:scale(.8); margin:-14px 0; } }
`;
  document.head.append(style);
}
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function render(root, ctx) {
  setup();
  const {store, periods, stats, ui, navigate} = ctx;
  const {el} = ui;
  const settings = store.getSettings();
  let account = '';
  let kind = settings.focusIncome ? 'income' : 'expense';
  let period = periods.range(settings.defaultPeriod, today(), settings);
  const page = el('div', {class:'page l5'});
  const header = el('div', {class:'l5-head'});
  const content = el('div', {class:'l5-content'});
  const picker = ui.periodPicker({kind:period.kind, label:periods.label(period), from:period.start, to:period.end,
    onKind: value => { period = value === 'custom' ? periods.range('custom', {start:period.start,end:period.end}) : periods.range(value,today(),settings); draw(); },
    onShift: n => { period = periods.shift(period,n); draw(); },
    onToday: () => { period = period.kind === 'custom' ? periods.range('custom',{start:today(),end:today()}) : periods.range(period.kind,today(),settings); draw(); },
    onRange: (start,end) => { period = periods.range('custom',{start,end}); draw(); }
  });
  const tabs = ui.segmented({label:'Tipo de movimiento', options:[{value:'expense',label:'Gastos'},{value:'income',label:'Ingresos'}], value:kind, onChange:value => {kind=value; draw();}});
  page.append(header, el('div',{class:'l5-actions'}, el('a',{class:'btn btn-stamp',href:'#/nuevo/gasto'},'− Gasto'),el('a',{class:'btn',href:'#/nuevo/ingreso'},'+ Ingreso')), tabs, picker, content);
  root.replaceChildren(page);
  function draw() {
    const balances = store.balances();
    const accounts = store.getAccounts();
    if (account && !accounts.some(a => a.id === account)) account = '';
    const select = el('select',{'aria-label':'Cuenta',onchange:e => {account=e.target.value; draw();}},el('option',{value:'',selected:!account},'Total'),accounts.map(a => el('option',{value:a.id,selected:a.id===account},a.name)));
    const amount = account ? balances.byId[account]?.balance ?? 0 : balances.total;
    header.replaceChildren(select,el('span',{class:'num l5-balance'},settings.hideBalance ? 'Bs •••' : ui.formatCents(amount)),el('button',{type:'button',class:'icon-btn','aria-label':settings.hideBalance ? 'Mostrar saldo' : 'Ocultar saldo',onclick:()=>store.saveSettings({hideBalance:!settings.hideBalance})},ui.icon(settings.hideBalance ? 'ojo-no' : 'ojo', {size:20})));
    picker.update({kind:period.kind,label:periods.label(period),from:period.start,to:period.end});
    const txs = store.getTransactions({from:period.start,to:period.end,accountId:account || undefined});
    const rows = stats.byCategory(txs,period,kind).map(item => ({...item, category:store.getCategory(item.categoryId)}));
    const total = rows.reduce((sum,item)=>sum+item.amount,0);
    const open = id => { const q = new URLSearchParams({from:period.start,to:period.end,kind:period.kind,account}); navigate(`#/categoria/${encodeURIComponent(id)}?${q}`); };
    const chart = ui.donut(rows.map(r=>({label:r.category?.name || 'Categoría',value:r.amount,color:r.category?.color,id:r.categoryId})),{size:140,thickness:19,centerLabel:kind==='expense'?'Gastos':'Ingresos',centerValue:ui.formatCents(total),onSelect:item=>open(item.id)});
    const list = el('div',{class:'l5-list','aria-label':'Categorías'},rows.length ? rows.map(r=>el('button',{type:'button',class:'l5-row',onclick:()=>open(r.categoryId)},ui.icon(r.category?.icon || 'otros',{size:24,color:r.category?.color}),el('span',{class:'l5-name'},r.category?.name || 'Categoría'),el('span',{class:'small'},`${Math.round(r.percent)} %`),el('span',{class:'num'},ui.formatCents(r.amount)))) : el('p',{class:'muted'},'Aún no hay movimientos en este período.'));
    content.replaceChildren(el('div',{class:'l5-chart'},chart),list);
  }
  draw();
}

