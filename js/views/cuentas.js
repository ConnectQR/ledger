const STYLE = 'l7-style';
function setup() {
  if (document.getElementById(STYLE)) return;
  const style = document.createElement('style'); style.id = STYLE;
  style.textContent = `
body:has(.l7) { height:100dvh; overflow:hidden; }
main.view:has(.l7) { height:calc(100dvh - 54px - var(--nav-height) - var(--safe-bottom)); padding:10px var(--page-pad) 0; }
.l7 { height:100%; min-height:0; display:flex; flex-direction:column; gap:10px; }
.l7-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.l7-head h1 { margin:0; } .l7-list { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; }
.l7-row { display:flex; width:100%; align-items:center; gap:10px; border:0; border-bottom:1px solid var(--rule); background:none; color:var(--ink); font:inherit; text-align:left; padding:12px 2px; cursor:pointer; }
.l7-row .l7-name { flex:1; min-width:0; overflow-wrap:anywhere; } .l7-row small { display:block; }
.l7-total { padding:8px 0; } .l7-total strong { display:block; font-size:1.6rem; }
.l7-form { flex:1; min-height:0; display:flex; flex-direction:column; gap:8px; }
.l7-form .field { margin-top:0; } .l7-form select { background:var(--paper); } .l7-error { color:var(--stamp); margin:0; }
.l7-form-body { flex:1; min-height:0; } .l7-appearance .icon-picker { max-height:180px; overflow-y:auto; }
.l7-actions { display:flex; gap:8px; } .l7-actions > * { flex:1; }
`;
  document.head.append(style);
}

export function render(root, ctx) {
  setup();
  const {store, ui, format, navigate} = ctx, {el} = ui;
  let tab = 'accounts';
  const page = el('div', {class:'page l7'}); root.replaceChildren(page);
  const button = (text, fn, cls='btn') => el('button', {type:'button', class:cls, onclick:fn}, text);
  const back = (fn, label = 'Cuentas') => button(`‹ ${label}`, fn, 'btn btn-small');
  const field = (label, input) => el('div',{class:'field'},el('label',null,label,input));
  const number = (value='') => el('input',{type:'text',inputmode:'decimal',value,required:true,placeholder:'0,00'});
  const value = cents => (cents / 100).toFixed(2).replace('.', ',');
  const select = (accounts, selected) => el('select', {required:true}, accounts.map(a => el('option',{value:a.id,selected:a.id===selected},a.name)));
  const fail = (error, target) => { target.textContent = error.message || String(error); };
  function showList() {
    const balances = store.balances();
    const accounts = store.getAccounts({includeArchived:true});
    const header = el('div',{class:'l7-head'},el('h1',null,'Cuentas'), button('+ Nueva',()=>edit(), 'btn btn-small'));
    const tabs = ui.segmented({label:'Sección',value:tab,options:[{value:'accounts',label:'Cuentas'},{value:'transfers',label:'Transferencias'}],onChange:v=>{tab=v;showList();}});
    if (tab === 'accounts') {
      const rows = accounts.map(a => el('button',{type:'button',class:'l7-row',onclick:()=>edit(a)},ui.icon(a.icon,{size:25,color:a.color}),el('span',{class:'l7-name'},a.name,el('small',{class:'muted'},[a.archived?'Archivada':'',a.excluded?'Excluida del total':''].filter(Boolean).join(' · '))),el('span',{class:'num'},ui.formatCents(balances.byId[a.id]?.balance || 0)),el('span',null,'›')));
      page.replaceChildren(header,tabs,el('div',{class:'l7-total'},el('span',{class:'label'},'Total de cuentas'),el('strong',{class:'num'},ui.formatCents(balances.total))),el('div',{class:'l7-list','aria-label':'Lista de cuentas'},rows));
    } else {
      const txs = store.getTransactions({kind:'transfer'});
      const rows = txs.map(tx => ui.txRow(tx,{account:store.getAccount(tx.accountId),toAccount:store.getAccount(tx.toAccountId),showDate:true,onClick:()=>navigate(`#/mov/${encodeURIComponent(tx.id)}`)}));
      page.replaceChildren(header,tabs,button('+ Nueva transferencia',transfer,'btn btn-stamp'),el('div',{class:'l7-list','aria-label':'Historial de transferencias'},rows.length?rows:el('p',{class:'muted'},'Todavía no hay transferencias.')));
    }
  }
  function edit(account) {
    const draft = {name:account?.name || '',initialBalance:account?.initialBalance || 0,icon:account?.icon || 'wallet',color:account?.color || ui.COLORS[0],excluded:account?.excluded || false,archived:account?.archived || false};
    let section='details';
    const error=el('p',{class:'l7-error',role:'alert'});
    function draw() {
      const body=el('div',{class:'l7-form-body'});
      if(section==='details') {
        const name=el('input',{type:'text',value:draft.name,required:true,maxlength:80,oninput:e=>draft.name=e.target.value});
        const initial=number(value(draft.initialBalance)); initial.addEventListener('input',()=>{draft.initialBalance=format.parseAmount(initial.value);});
        body.append(field('Nombre',name),field('Saldo inicial · Bs',initial),ui.toggle({label:'Excluir del total',checked:draft.excluded,onChange:v=>draft.excluded=v}));
        if(account) body.append(ui.toggle({label:'Cuenta archivada',checked:draft.archived,onChange:v=>draft.archived=v}));
      } else {
        const icons=ui.iconPicker({value:draft.icon,color:draft.color,names:['wallet','banco','tarjeta','billete','monedas','cerdito','maletin','casa','otros'],onChange:v=>draft.icon=v});
        body.classList.add('l7-appearance'); body.append(el('p',{class:'label'},'Ícono'),icons,el('p',{class:'label'},'Color'),ui.colorPicker({value:draft.color,onChange:v=>{draft.color=v;icons.setColor(v);}}));
      }
      const tabs=ui.segmented({label:'Editar cuenta',value:section,options:[{value:'details',label:'Datos'},{value:'appearance',label:'Apariencia'}],onChange:v=>{section=v;draw();}});
      const actions=el('div',{class:'l7-actions'},button('Guardar',()=>{try { if(account) store.updateAccount(account.id,draft); else store.addAccount(draft); ui.toast('Cuenta guardada'); } catch(e){fail(e,error);}},'btn btn-stamp'));
      if(account) actions.prepend(button('Ajustar saldo',()=>adjust(account),'btn'));
      page.replaceChildren(el('div',{class:'l7-head'},el('h1',null,account?'Editar cuenta':'Nueva cuenta'),back(showList)),tabs,el('div',{class:'l7-form'},body,error,actions));
    }
    draw();
  }
  function adjust(account) {
    const current=store.balances().byId[account.id].balance, amount=number(value(current)), error=el('p',{class:'l7-error',role:'alert'});
    const save=()=>{try {const n=format.parseAmount(amount.value); if(!Number.isSafeInteger(n)) throw new Error('Introduce un saldo válido.'); store.adjustBalance(account.id,n); ui.toast('Saldo ajustado'); showList();}catch(e){fail(e,error);}};
    page.replaceChildren(el('div',{class:'l7-head'},el('h1',null,'Ajustar saldo'),back(()=>edit(account),'Cuenta')),el('div',{class:'l7-form'},el('div',{class:'l7-form-body'},el('p',null,account.name,' · saldo actual ',ui.formatCents(current)),field('Saldo real · Bs',amount)),error,button('Guardar ajuste',save,'btn btn-stamp')));
  }
  function transfer() {
    const accounts=store.getAccounts();
    if(accounts.length<2){ui.toast('Necesitas al menos dos cuentas activas.');return;}
    const from=select(accounts,accounts[0].id), to=select(accounts,accounts[1].id), amount=number(), date=el('input',{type:'date',value:format.today(),required:true}), error=el('p',{class:'l7-error',role:'alert'});
    const save=()=>{try {const n=format.parseAmount(amount.value); if(!Number.isSafeInteger(n)||n<=0) throw new Error('Introduce un importe mayor que cero.'); if(from.value===to.value) throw new Error('Elige dos cuentas distintas.'); store.addTransaction({kind:'transfer',amount:n,accountId:from.value,toAccountId:to.value,date:date.value}); ui.toast('Transferencia guardada');}catch(e){fail(e,error);}};
    page.replaceChildren(el('div',{class:'l7-head'},el('h1',null,'Transferencia'),back(showList)),el('div',{class:'l7-form'},el('div',{class:'l7-form-body'},field('Desde',from),field('Hasta',to),field('Importe · Bs',amount),field('Fecha',date)),error,button('Guardar transferencia',save,'btn btn-stamp')));
  }
  showList();
}
