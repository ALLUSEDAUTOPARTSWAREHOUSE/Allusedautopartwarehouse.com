import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';

const source=readFileSync(new URL('../src/dashboard-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/dashboard-ui.css',import.meta.url),'utf8');
const orderId='f1b98932-68cc-4d7b-b9e5-fc4052157463';
const anotherId='31bbad1a-3061-45a5-8ab0-67c6ef1a7ac8';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain=value=>JSON.parse(JSON.stringify(value));
const delta=(current,previous)=>({current,previous,change:current-previous,percent:previous===0?null:(current-previous)/Math.abs(previous)*100});
function month(extra={}){
  return {key:'2026-11',label:'November 2026',startAt:'2026-10-31T18:30:00.000Z',endAt:'2026-11-30T18:30:00.000Z',throughAt:'2026-11-28T20:00:00.000Z',isPartial:true,
    source:{available:true,orders:{total:6,new:2,inProgress:1,completed:2,cancelled:0,refunded:1,other:0}},manual:{available:true,orders:{total:2,unpaid:2},workflow:{unreviewed:1,inProgress:1,confirmed:0,unable:0,followUp:0,closed:0,other:0}},
    daily:[{date:'2026-11-01',sourceOrders:2,manualOrders:1,paidRevenueCents:20000,refundsCents:0,knownCostMarginCents:6000},{date:'2026-11-02',sourceOrders:4,manualOrders:1,paidRevenueCents:30000,refundsCents:10000,knownCostMarginCents:4000}],
    financials:{available:true,grossReceiptsCents:55000,paidRevenueCents:50000,refundsCents:10000,netReceiptsCents:45000,margin:{available:true,amountCents:10000,positiveMarginCents:12000,negativeMarginCents:-2000,costedPaidOrders:3,totalPaidOrders:4,missingCostOrders:1,reason:'Three of four paid orders have known costs; the remaining order is excluded.'}},...extra};
}
function metrics(extra={}){
  return {ok:true,asOf:'2026-11-28T20:00:00.000Z',timezone:'Asia/Kolkata',currency:'USD',selectedPeriod:'this_month',canViewFinancials:true,scope:'business',scopeLabel:'Business-wide orders',costTracking:{canManage:true,storageReady:true},manualScope:'all_manual_records',current:month(),previous:month({key:'2026-10',label:'October 2026',startAt:'2026-09-30T18:30:00.000Z',endAt:'2026-10-31T18:30:00.000Z',throughAt:'2026-10-31T18:30:00.000Z',isPartial:false,source:{available:true,orders:{total:99,new:90,inProgress:1,completed:7,cancelled:0,refunded:1,other:0}},daily:[{date:'2026-10-01',sourceOrders:99,manualOrders:5,paidRevenueCents:88000,refundsCents:0,knownCostMarginCents:20000}] }),
    comparison:{basis:'month_to_date_same_elapsed_date_time',note:'This month to date compared with the same elapsed local date and time last month.',deltas:{sourceOrders:delta(6,4),manualOrders:delta(2,1),paidRevenueCents:delta(50000,40000),knownCostMarginCents:delta(10000,-5000)}},definitions:['Order status is current, not a historical snapshot.','Unknown costs do not count as zero.'],...extra};
}
function cost(extra={}){return {orderId,currency:'USD',purchaseCents:10000,shippingCents:1250,otherCents:0,totalCents:11250,note:'Invoice 42',revision:1,updatedAt:'2026-11-28T20:01:00.000Z',...extra};}
function receipt(payload,extra={}){const saved=cost({...payload,orderId,revision:payload.expectedRevision+1,totalCents:payload.purchaseCents+payload.shippingCents+payload.otherCents});return {ok:true,requestId:payload.requestId,duplicate:false,cost:saved,currentCost:saved,message:'Saved',...extra};}
function error(status,code,message=code){return Object.assign(new Error(message),{status,data:{code}});}
function harness(responder){
  const nodes=new Map(),calls=[],notices=[];let renders=0;
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',value:'',dataset:{},focus(){}});return nodes.get(selector);};
  const S={user:{id:'fixture-manager',email:'manager@example.invalid',role:'manager'},meta:{identityMode:'individual account'},dashboardPeriod:'this_month'};
  const context=vm.createContext({S,Map,Set,Object,Array,JSON,Intl,Date,BigInt,Number,URLSearchParams,crypto:{randomUUID},console,$:node,esc:escape,icon:key=>'<svg data-icon="'+escape(key)+'"></svg>',
    renderRoute:()=>{renders++;},toast:(message,isError)=>notices.push({message,isError}),
    showModal:(title,body,footer)=>{node('#modal-host').innerHTML='<h2>'+escape(title)+'</h2>'+body+(footer||'');},
    api:async(path,options={})=>{const call={path,method:options.method||'GET',body:options.body?plain(options.body):undefined};calls.push(call);return responder?responder(call,calls.length):{ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null};},
  });
  vm.runInContext(source+'\nglobalThis.dash={S,DASH_COST,dashboardMarkup,bindDashboardControls,dashMoney,dashDailyChart,dashComparison,dashPeriodEnd,dashboardParseCost,orderCostButton,openOrderCosts,clearDashboardCostSession,pauseDashboardCostView,saveDashboardCosts,checkDashboardCostReceipt,retryDashboardCostSave,dashboardCostReceipt};',context);
  return {...context.dash,node,calls,notices,get renders(){return renders;}};
}
function enter(h,values={purchase:'100',shipping:'12.50',other:'0',note:'Invoice 42'}){for(const [key,value] of Object.entries(values))h.node('#order-cost-'+key).value=value;}

test('management dashboard renders scoped KPIs, source statuses, chart alternatives and disclosed margin coverage',()=>{
  const h=harness(),html=h.dashboardMarkup(metrics());
  for(const text of ['November 2026','In progress','Completed','Paid revenue','Known-cost order margin','View exact daily figures','Source order status breakdown','Recorded margin on costed paid orders','3 of 4 paid orders','1 missing costs','Unknown costs are not treated as zero','not represent company net profit','same elapsed local date and time'])assert.ok(html.includes(text),text);
  assert.equal((html.match(/class="dash-kpi /g)||[]).length,6);assert.match(html,/<svg[^>]+role="img"/);assert.match(html,/<caption class="sr-only">/);
  assert.match(html,/\+\$100\.00/);assert.match(html,/−\$20\.00/);assert.match(html,/How these figures are calculated/);
  assert.match(html,/records\/orders\?period=this_month&amp;scope=all/);
  assert.match(css,/@media\(max-width:540px\)/);assert.doesNotMatch(source,/localStorage|sessionStorage|style="|on(?:click|change|submit)=['"]/);
});

test('last-month selection uses the previous full calendar month and exclusive endpoint correctly',()=>{
  const h=harness(),data=metrics({selectedPeriod:'last_month'}),html=h.dashboardMarkup(data);
  assert.match(html,/<h2>October 2026<\/h2>/);assert.match(html,/Oct 1, 2026 – Oct 31, 2026/);assert.doesNotMatch(html,/Oct 1, 2026 – Nov 1, 2026/);
  assert.match(html,/<strong>99<\/strong>/);assert.match(html,/2026-10-01/);assert.doesNotMatch(html,/<th scope="row">2026-11-01/);
  assert.match(html,/This month vs last month/);assert.match(html,/Matched last month/);assert.match(html,/\+2 · \+50\.0%/);
});

test('Sales dashboard never renders financial values even if they accidentally arrive in the payload',()=>{
  const h=harness(),html=h.dashboardMarkup(metrics({canViewFinancials:false,manualScope:'assigned_to_you'}));
  assert.equal((html.match(/class="dash-kpi /g)||[]).length,4);assert.match(html,/Your manual orders/);
  assert.doesNotMatch(html,/Paid revenue|Known-cost order margin|\$500|\$100|order-costs|dashboard-chart-mode/);
  assert.match(html,/Daily source order count/);assert.match(html,/Financial totals are unavailable for this account or reporting scope/);
});

test('authorized personal sales financials are labeled as assigned scope and do not expose cost editing',()=>{
  const h=harness();h.S.user.role='sales';
  const html=h.dashboardMarkup(metrics({scope:'assigned_to_you',scopeLabel:'Your currently assigned orders',manualScope:'assigned_to_you',costTracking:{canManage:false,storageReady:true}}));
  for(const text of ['YOUR PERFORMANCE','Your currently assigned orders','Your assigned orders','Your paid revenue','Your known-cost margin','Your manual orders','$500.00'])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/Open orders to record costs|data-action="order-costs"/);assert.match(html,/authorized manager can record missing/);
  assert.match(html,/records\/orders\?period=this_month&amp;scope=mine/);
});

test('chart entry animations respect reduced motion and the existing pause control',()=>{
  const h=harness(),html=h.dashboardMarkup(metrics());assert.match(html,/pathLength="1"/);
  for(const pattern of [/animation:dash-trace/,/@keyframes dash-grow/,/@media\(prefers-reduced-motion:reduce\)/,/\[data-motion="paused"\]/,/stroke-dashoffset:0/])assert.match(css,pattern);
  assert.doesNotMatch(source,/requestAnimationFrame|setInterval/);
});

test('unavailable cost and finance sections display no invented zero margin',()=>{
  const h=harness(),data=metrics();data.current.financials.margin={available:false,amountCents:null,positiveMarginCents:null,negativeMarginCents:null,costedPaidOrders:0,totalPaidOrders:4,missingCostOrders:4,reason:'Actual purchase costs have not been recorded.'};
  let html=h.dashboardMarkup(data);assert.match(html,/Actual purchase costs have not been recorded/);assert.match(html,/4 missing costs/);assert.doesNotMatch(html,/dash-margin-total/);
  data.current.financials.available=false;data.current.financials.reason='Source money values are unavailable.';html=h.dashboardMarkup(data);assert.match(html,/Source money values are unavailable/);
  assert.doesNotMatch(html,/class="dash-margin-svg"/);
});

test('negative recorded margin is explicitly signed and not shown as company profit',()=>{
  const h=harness(),data=metrics();Object.assign(data.current.financials.margin,{amountCents:-4000,positiveMarginCents:2000,negativeMarginCents:-6000});
  const html=h.dashboardMarkup(data);assert.match(html,/class="dash-kpi is-loss"/);assert.match(html,/−\$40\.00/);assert.match(html,/Negative margins/);assert.match(html,/not represent company net profit/);
});

test('USD cents are displayed and parsed exactly without floating point rounding or silent zeros',()=>{
  const h=harness();assert.equal(h.dashMoney(Number.MAX_SAFE_INTEGER),'$90,071,992,547,409.91');assert.equal(h.dashMoney(-1),'−$0.01');assert.equal(h.dashMoney(10001),'$100.01');assert.equal(h.dashMoney(null),'—');
  assert.equal(h.dashboardParseCost('90071992547409.91'),Number.MAX_SAFE_INTEGER);assert.equal(h.dashboardParseCost('0.01'),1);assert.equal(h.dashboardParseCost('12.5'),1250);assert.equal(h.dashboardParseCost(' 0 '),0);
  for(const value of ['', ' ', '-1','+1','.50','00','1,000','$12','1e3','NaN','Infinity','1.001','90071992547409.92'])assert.throws(()=>h.dashboardParseCost(value),undefined,value);
});

test('month selector refreshes only with supported periods and chart switch remains a local read',()=>{
  const h=harness(),data=metrics();h.bindDashboardControls(data);
  h.node('#dashboard-period').onchange({target:{value:'last_month'}});assert.equal(h.S.dashboardPeriod,'last_month');assert.equal(h.renders,1);
  h.node('#dashboard-period').onchange({target:{value:'unbounded'}});assert.equal(h.renders,1);
  h.node('#dashboard-chart-mode').onchange({target:{value:'orders'}});assert.match(h.node('#dashboard-daily-chart').innerHTML,/Daily source order count/);assert.equal(h.calls.length,0);
});

test('charts and comparison escape arbitrary source labels and avoid full-month comparison calculations',()=>{
  const h=harness(),data=metrics();data.current.label='<img src=x onerror=alert(1)>';data.comparison.note='</p><script>alert(1)</script>';data.definitions=['<svg onload=alert(1)>'];
  const html=h.dashboardMarkup(data);assert.doesNotMatch(html,/<img|<script>|<svg onload/);assert.match(html,/&lt;img/);assert.match(html,/&lt;script&gt;/);
  assert.match(h.dashComparison(data),/\+2 · \+50\.0%/);assert.doesNotMatch(h.dashComparison(data),/>99</);
});

test('cost entry is limited to authorized source orders and all new cost fields start blank',async()=>{
  const h=harness();assert.match(h.orderCostButton('orders',{id:orderId,origin:'staging'}),/data-action="order-costs"/);assert.equal(h.orderCostButton('orders',{id:'manual-order:'+orderId,origin:'manual'}),'');assert.equal(h.orderCostButton('leads',{id:orderId}),'');
  await h.openOrderCosts(orderId);const html=h.node('#modal-host').innerHTML;
  for(const key of ['purchase','shipping','other'])assert.match(html,new RegExp('id="order-cost-'+key+'"[^>]*required[^>]*value=""'));
  assert.match(html,/Enter 0 only when you have confirmed/);assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'GET');
  h.S.user.role='sales';assert.equal(h.orderCostButton('orders',{id:orderId}),'');await h.openOrderCosts(orderId);assert.equal(h.calls.length,1);
});

test('explicit cost submission sends exact cents, original revision and one UUID then confirms the matching receipt',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body):{ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null});
  await h.openOrderCosts(orderId);enter(h);const view=h.DASH_COST.view;await h.saveDashboardCosts(view);
  const post=h.calls.find(call=>call.method==='POST');assert.deepEqual({...post.body,requestId:'uuid'},{requestId:'uuid',expectedRevision:0,purchaseCents:10000,shippingCents:1250,otherCents:0,note:'Invoice 42'});
  assert.match(post.body.requestId,/^[a-f0-9-]{36}$/);assert.equal(view.state.pending,null);assert.equal(view.state.revision,1);assert.match(h.node('#modal-host').innerHTML,/Actual order costs saved and verified/);
});

test('blank, excessive precision and combined overflow do not submit costs',async()=>{
  const h=harness();await h.openOrderCosts(orderId);const view=h.DASH_COST.view;
  for(const values of [{purchase:'',shipping:'12',other:'0',note:''},{purchase:'1.001',shipping:'0',other:'0',note:''},{purchase:'90071992547409.91',shipping:'0.01',other:'0',note:''}]){enter(h,values);await h.saveDashboardCosts(view);}
  assert.equal(h.calls.filter(call=>call.method==='POST').length,0);assert.match(h.node('#order-cost-error').textContent,/combined cost is too large/);
});

test('interrupted saves retain immutable payload and recover with GET without an automatic duplicate write',async()=>{
  let saved;
  const h=harness(call=>{if(call.method==='POST'){saved=receipt(call.body);throw new Error('Network interrupted');}if(call.path.includes('/cost-requests/'))return {...saved,duplicate:true};return {ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null};});
  await h.openOrderCosts(orderId);enter(h);const view=h.DASH_COST.view;await h.saveDashboardCosts(view);const pending=view.state.pending;
  assert.equal(pending.phase,'uncertain');assert.equal(Object.isFrozen(pending.payload),true);assert.match(h.node('#modal-host').innerHTML,/Check saved result/);
  await h.checkDashboardCostReceipt(view);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.equal(h.calls.at(-1).path,'/api/dashboard/cost-requests/'+pending.payload.requestId);assert.equal(view.state.pending,null);assert.match(h.node('#modal-host').innerHTML,/No second cost update was created/);
});

test('receipt recovery displays a newer current revision without misrepresenting the original saved update',async()=>{
  let saved;
  const h=harness(call=>{if(call.method==='POST'){saved=receipt(call.body);throw new Error('Interrupted');}if(call.path.includes('/cost-requests/'))return {...saved,duplicate:true,currentCost:cost({revision:2,purchaseCents:20000,totalCents:21250})};return {ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null};});
  await h.openOrderCosts(orderId);enter(h);const view=h.DASH_COST.view;await h.saveDashboardCosts(view);await h.checkDashboardCostReceipt(view);
  assert.equal(view.state.revision,2);assert.equal(view.state.values.purchase,'200.00');assert.match(h.node('#modal-host').innerHTML,/This request saved revision 1\. A later revision 2 is now current/);
});

test('missing receipts allow a separate explicit retry with identical request and expected revision',async()=>{
  let posts=0;
  const h=harness(call=>{if(call.method==='POST'){if(++posts===1)throw new Error('Interrupted');return receipt(call.body);}if(call.path.includes('/cost-requests/'))throw error(404,'COST_REQUEST_NOT_FOUND');return {ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null};});
  await h.openOrderCosts(orderId);enter(h);const view=h.DASH_COST.view;await h.saveDashboardCosts(view);const original=plain(view.state.pending.payload);await h.checkDashboardCostReceipt(view);
  assert.equal(posts,1);assert.equal(view.state.pending.canRetry,true);await h.retryDashboardCostSave(view);
  assert.deepEqual(h.calls.filter(call=>call.method==='POST').map(call=>call.body),[original,original]);assert.equal(posts,2);
});

test('mismatched receipt values stay unconfirmed instead of overwriting the editable current state',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body,{cost:cost({purchaseCents:1,totalCents:1251})}):{ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null});
  await h.openOrderCosts(orderId);enter(h);const view=h.DASH_COST.view;await h.saveDashboardCosts(view);
  assert.equal(view.state.pending.phase,'uncertain');assert.equal(view.state.revision,0);assert.doesNotMatch(h.node('#modal-host').innerHTML,/saved and verified/);
});

test('revision conflict never retries or silently overwrites another manager update',async()=>{
  const h=harness(call=>call.method==='POST'?Promise.reject(error(409,'COST_REVISION_CONFLICT')):{ok:true,orderId,currency:'USD',storageReady:true,revision:1,cost:cost()});
  await h.openOrderCosts(orderId);enter(h,{purchase:'111',shipping:'12.50',other:'0',note:'Correction'});const view=h.DASH_COST.view;await h.saveDashboardCosts(view);
  assert.equal(view.state.pending,null);assert.equal(view.state.storageReady,false);assert.equal(view.state.values.purchase,'111');assert.match(h.node('#modal-host').innerHTML,/Another update changed these costs/);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
});

test('closing a pending dialog prevents a late response reopening or replacing another dialog',async()=>{
  let resolvePost,payload;
  const h=harness(call=>call.method==='POST'?new Promise(resolve=>{resolvePost=resolve;payload=call.body;}):{ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null});
  await h.openOrderCosts(orderId);enter(h);const waiting=h.saveDashboardCosts(h.DASH_COST.view);h.pauseDashboardCostView();h.node('#modal-host').innerHTML='<p>Different dialog</p>';
  resolvePost(receipt(payload));await waiting;assert.equal(h.node('#modal-host').innerHTML,'<p>Different dialog</p>');assert.equal(h.DASH_COST.orders.get(orderId).revision,1);
});

test('late save responses cannot leak costs or drafts into a different signed-in account',async()=>{
  let resolvePost,payload;
  const h=harness(call=>call.method==='POST'?new Promise(resolve=>{resolvePost=resolve;payload=call.body;}):{ok:true,orderId:call.path.split('/').at(-1),currency:'USD',storageReady:true,revision:0,cost:null});
  await h.openOrderCosts(orderId);enter(h);const waiting=h.saveDashboardCosts(h.DASH_COST.view);
  h.S.user={id:'new-manager',email:'new@example.invalid',role:'manager'};await h.openOrderCosts(anotherId);const view=h.DASH_COST.view;
  resolvePost(receipt(payload));await waiting;assert.equal(h.DASH_COST.view,view);assert.equal(view.state.cost,null);assert.equal(view.state.values.purchase,'');assert.equal(h.DASH_COST.orders.has(orderId),false);
  h.clearDashboardCostSession();assert.equal(h.DASH_COST.orders.size,0);assert.equal(h.DASH_COST.owner,null);
});

test('server access denial clears retained costs and avoids a false success indication',async()=>{
  const h=harness(call=>call.method==='POST'?Promise.reject(error(403,'FORBIDDEN')):{ok:true,orderId,currency:'USD',storageReady:true,revision:0,cost:null});
  await h.openOrderCosts(orderId);enter(h);await h.saveDashboardCosts(h.DASH_COST.view);assert.equal(h.DASH_COST.orders.size,0);assert.match(h.node('#modal-host').innerHTML,/cost drafts have been cleared/);assert.doesNotMatch(h.node('#modal-host').innerHTML,/saved and verified/);
});
