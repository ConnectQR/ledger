import { setup, today } from './inicio.js';

export function render(root, ctx) {
  setup();
  const {store, periods, ui, params, query} = ctx;
  const {el} = ui;
  const category = store.getCategory(params.id);
  const settings = store.getSettings();
  let period = query.from && query.to && query.from <= query.to ? (['day','week','month','year'].includes(query.kind) ? periods.range(query.kind,query.from,settings) : periods.range('custom',{start:query.from,end:query.to})) : periods.range(settings.defaultPeriod,today(),settings);
  const account = query.account || '';
  const content = el('div',{class:'l5-list','aria-label':'Movimientos de la categoría'});
  const total = el('div',{class:'num l5-total'});
  const picker = ui.periodPicker({kind:period.kind,label:periods.label(period),from:period.start,to:period.end,
    onKind:value=>{period=value==='custom'?periods.range('custom',{start:period.start,end:period.end}):periods.range(value,today(),settings);draw();},
    onShift:n=>{period=periods.shift(period,n);draw();},
    onToday:()=>{period=period.kind==='custom'?periods.range('custom',{start:today(),end:today()}):periods.range(period.kind,today(),settings);draw();},
    onRange:(start,end)=>{period=periods.range('custom',{start,end});draw();}
  });
  root.replaceChildren(el('div',{class:'page l5'},el('a',{class:'l5-back',href:'#/inicio'},'‹ Inicio'),el('h1',{class:'l5-title'},category?.name || 'Categoría no encontrada'),total,picker,content));
  function draw() {
    picker.update({kind:period.kind,label:periods.label(period),from:period.start,to:period.end});
    const txs = category ? store.getTransactions({categoryId:category.id,from:period.start,to:period.end,accountId:account || undefined}) : [];
    total.textContent = ui.formatCents(txs.reduce((sum,tx)=>sum+tx.amount,0));
    content.replaceChildren(...(txs.length ? txs.map(tx=>ui.txRow(tx,{category,account:store.getAccount(tx.accountId),href:`#/mov/${encodeURIComponent(tx.id)}`,showDate:true})) : [el('p',{class:'muted'},'No hay movimientos en este período.')]));
  }
  draw();
}

