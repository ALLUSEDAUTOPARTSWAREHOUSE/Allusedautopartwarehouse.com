/* AUAPW monthly reporting and explicitly recorded order costs. */
const DASH_PERIODS=[['this_month','This month'],['last_month','Last month']];
const DASH_COST_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const DASH_COST={owner:null,turn:0,view:null,orders:new Map()};
function dashInteger(value,nonnegative=false){return Number.isSafeInteger(value)&&(!nonnegative||value>=0);}
function dashCount(value){return dashInteger(value,true)?new Intl.NumberFormat('en-US').format(value):'—';}
function dashMoney(value,signed=false){
  if(!dashInteger(value))return '—';
  const n=Math.abs(value),whole=Math.floor(n/100),fraction=String(n%100).padStart(2,'0');
  return (value<0?'−':signed&&value>0?'+':'')+'$'+new Intl.NumberFormat('en-US',{maximumFractionDigits:0}).format(whole)+'.'+fraction;
}
function dashDate(value){if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))return 'Not available';return new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',month:'short',day:'numeric',year:'numeric'}).format(new Date(value));}
function dashText(value,fallback=''){return typeof value==='string'?value:fallback;}
function dashNotice(message,error=false){return `<div class="dash-notice ${error?'is-error':''}" role="${error?'alert':'status'}">${icon('info')}<p>${esc(message)}</p></div>`;}
function dashMetric(label,value,detail,{kind='',route='',iconName='orders'}={}){
  const tag=route?'button':'article';
  return `<${tag} class="dash-kpi ${kind}" ${route?`type="button" data-route="${esc(route)}"`:''}><span class="dash-kpi-label">${esc(label)}${icon(iconName)}</span><strong>${esc(value)}</strong><span class="dash-kpi-detail">${esc(detail)}</span></${tag}>`;
}
function dashOrdersRoute(period,metrics){return 'records/orders?'+new URLSearchParams({period,scope:dashPersonal(metrics)?'mine':'all'});}
function dashIsFinancial(metrics){return metrics?.canViewFinancials===true;}
function dashPersonal(metrics){return metrics?.scope==='assigned_to_you';}
function dashSelectedMonth(metrics){return metrics?.selectedPeriod==='last_month'?metrics.previous:metrics?.current;}
function dashMonthOrders(month){return month?.source?.available===true?month.source.orders:null;}
function dashMarginAvailable(month){const margin=month?.financials?.margin;return month?.financials?.available===true&&margin?.available===true&&[margin.amountCents,margin.positiveMarginCents,margin.negativeMarginCents].every(value=>dashInteger(value))&&margin.positiveMarginCents>=0&&margin.negativeMarginCents<=0&&BigInt(margin.positiveMarginCents)+BigInt(margin.negativeMarginCents)===BigInt(margin.amountCents);}
function dashPeriodEnd(month){const end=month?.isPartial?Date.parse(month.throughAt):Date.parse(month?.endAt)-1;return Number.isFinite(end)?dashDate(new Date(end).toISOString()):'Not available';}
function dashStatusChart(month){
  const orders=dashMonthOrders(month),states=[['new','New','new'],['inProgress','In progress','progress'],['completed','Completed','complete'],['cancelled','Cancelled','cancelled'],['refunded','Refunded','refund'],['other','Other','other']];
  if(!orders||states.some(([key])=>!dashInteger(orders[key],true))||!dashInteger(orders.total,true))return dashNotice('Source order status totals are unavailable. No missing total is displayed as zero.');
  const sum=states.reduce((n,[key])=>n+orders[key],0);
  if(sum!==orders.total)return dashNotice('The source status breakdown could not be verified. Refresh this report.');
  let offset=0;
  const segments=states.map(([key,,className])=>{const share=orders.total?orders[key]/orders.total*100:0,markup=share?`<circle class="dash-ring-${className}" cx="60" cy="60" r="45" pathLength="100" stroke-dasharray="${share} ${100-share}" stroke-dashoffset="${-offset}"/>`:'';offset+=share;return markup;}).join('');
  return `<div class="dash-status-chart"><svg viewBox="0 0 120 120" role="img" aria-labelledby="dash-status-title dash-status-description"><title id="dash-status-title">Source order status breakdown</title><desc id="dash-status-description">${esc(states.map(([key,label])=>label+': '+dashCount(orders[key])).join('. '))}</desc><circle class="dash-ring-track" cx="60" cy="60" r="45"/>${segments}<text class="dash-donut-value" x="60" y="58" text-anchor="middle">${esc(dashCount(orders.total))}</text><text class="dash-donut-caption" x="60" y="72" text-anchor="middle">orders</text></svg><dl class="dash-status-legend">${states.map(([key,label,className])=>`<div><dt><span class="dash-status-dot dash-dot-${className}"></span>${label}</dt><dd>${esc(dashCount(orders[key]))}</dd></div>`).join('')}</dl></div>${!orders.total?'<p class="dash-small">No source orders were created in this reporting period.</p>':''}`;
}
function dashDailyTable(metrics){
  const financial=dashIsFinancial(metrics),month=dashSelectedMonth(metrics),daily=month?.daily||[];
  return `<details class="dash-data-table"><summary>View exact daily figures</summary><div class="table-wrap"><table><caption class="sr-only">Daily figures for ${esc(month?.label||'the selected period')}; currency USD where applicable</caption><thead><tr><th scope="col">Date</th><th scope="col">Source orders</th><th scope="col">Manual orders</th>${financial?'<th scope="col">Paid revenue</th><th scope="col">Refunds</th><th scope="col">Known-cost margin</th>':''}</tr></thead><tbody>${daily.map(day=>`<tr><th scope="row">${esc(day.date)}</th><td>${esc(dashCount(day.sourceOrders))}</td><td>${esc(dashCount(day.manualOrders))}</td>${financial?`<td>${esc(dashMoney(day.paidRevenueCents))}</td><td>${esc(dashMoney(day.refundsCents))}</td><td>${esc(dashMoney(day.knownCostMarginCents))}</td>`:''}</tr>`).join('')}</tbody></table></div></details>`;
}
function dashDailyChart(metrics,requestedMode){
  const month=dashSelectedMonth(metrics),financial=dashIsFinancial(metrics),mode=financial&&requestedMode==='revenue'?'revenue':'orders',money=mode==='revenue',daily=Array.isArray(month?.daily)?month.daily:[];
  const available=money?month?.financials?.available===true:month?.source?.available===true;
  const points=daily.map(day=>({date:day.date,value:money?day.paidRevenueCents:day.sourceOrders}));
  if(!available||!points.length||points.some(point=>!/^\d{4}-\d\d-\d\d$/.test(point.date)||!dashInteger(point.value,true)))return dashNotice(money?'The daily revenue chart is unavailable until the financial source data can be verified.':'The daily source order chart is unavailable for this period.');
  const width=760,height=235,left=80,right=18,top=20,bottom=38,plotW=width-left-right,plotH=height-top-bottom,max=Math.max(...points.map(point=>point.value),money?100:1),x=index=>left+(points.length===1?plotW/2:index/(points.length-1)*plotW),y=value=>top+plotH-value/max*plotH;
  const line=points.map((point,index)=>`${x(index).toFixed(2)},${y(point.value).toFixed(2)}`).join(' '),area=`${left},${top+plotH} ${line} ${left+plotW},${top+plotH}`;
  const ticks=Array.from({length:5},(_,index)=>{const value=money?Math.round(max*(4-index)/4):Math.round(max*(4-index)/4),at=top+plotH*index/4;return `<line class="dash-grid-line" x1="${left}" x2="${width-right}" y1="${at}" y2="${at}"/><text class="dash-axis-label" x="${left-12}" y="${at+4}" text-anchor="end">${esc(money?dashMoney(value):dashCount(value))}</text>`;}).join('');
  const labelIndexes=[...new Set([0,Math.floor((points.length-1)/4),Math.floor((points.length-1)/2),Math.floor((points.length-1)*3/4),points.length-1])];
  const labels=labelIndexes.map(index=>`<text class="dash-axis-label" x="${x(index)}" y="${height-12}" text-anchor="middle">${esc(points[index].date.slice(5))}</text>`).join('');
  return `<svg class="dash-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="dash-daily-title dash-daily-description"><title id="dash-daily-title">Daily ${money?'paid revenue in USD':'source order count'}</title><desc id="dash-daily-description">${esc(month.label||'Selected month')}. ${points.length} daily values. Exact figures are available in the table below.</desc>${ticks}<polygon class="dash-trend-area" points="${area}"/><polyline class="dash-trend-line" pathLength="1" points="${line}"/>${points.map((point,index)=>`<circle class="dash-trend-point" cx="${x(index)}" cy="${y(point.value)}" r="3"><title>${esc(point.date+': '+(money?dashMoney(point.value):dashCount(point.value)+' orders'))}</title></circle>`).join('')}${labels}</svg>`;
}
function dashDelta(value,money=false){
  if(!value||!dashInteger(value.change)||!dashInteger(value.current)||!dashInteger(value.previous))return '<span class="dash-delta">Comparison unavailable</span>';
  const sign=value.change>0?'+':value.change<0?'−':'',amount=money?dashMoney(value.change,true):sign+dashCount(Math.abs(value.change));
  const percentage=typeof value.percent==='number'&&Number.isFinite(value.percent)?' · '+(value.percent>0?'+':'')+value.percent.toFixed(1)+'%':value.previous===0?' · No prior baseline':'';
  return `<span class="dash-delta ${value.change>0?'is-positive':value.change<0?'is-negative':''}">${esc(amount+percentage)}</span>`;
}
function dashComparisonChart(value,label,money){
  if(!value||!dashInteger(value.current)||!dashInteger(value.previous))return '';
  const max=Math.max(Math.abs(value.current),Math.abs(value.previous),1),signed=value.current<0||value.previous<0,center=signed?150:0,range=signed?145:295;
  const bar=(number,y,className)=>{const length=Math.abs(number)/max*range;return `<rect class="${className}${number<0?' is-negative':''}" x="${number<0?center-length:center}" y="${y}" width="${length}" height="12" rx="3"/>`;};
  return `<svg class="dash-compare-svg" viewBox="0 0 300 42" role="img" aria-label="${esc(label+': current '+(money?dashMoney(value.current):dashCount(value.current))+', previous '+(money?dashMoney(value.previous):dashCount(value.previous)))}">${signed?'<line class="dash-zero-line" x1="150" y1="0" x2="150" y2="42"/>':''}${bar(value.current,5,'dash-compare-current')}${bar(value.previous,25,'dash-compare-previous')}</svg>`;
}
function dashComparison(metrics){
  const comparison=metrics.comparison,financial=dashIsFinancial(metrics),items=[['sourceOrders','Source orders',false],['manualOrders','Manual orders',false],...(financial?[['paidRevenueCents','Paid revenue',true],['knownCostMarginCents','Known-cost margin',true]]:[])];
  if(!comparison)return dashNotice('The month comparison is unavailable.');
  return `<section class="dash-panel dash-comparison"><div class="dash-panel-heading"><div><p class="eyebrow">PERIOD COMPARISON</p><h2>This month vs last month</h2></div><div class="dash-chart-key"><span class="dash-key-current">This month to date</span><span class="dash-key-previous">Matched last month</span></div></div><p class="dash-explanation">${esc(dashText(comparison.note,'Comparison windows could not be verified.'))}</p><div class="dash-comparison-grid">${items.map(([key,label,money])=>{const value=comparison.deltas?.[key];return `<article class="dash-compare-item"><h3>${label}</h3><div class="dash-compare-values"><strong>${esc(money?dashMoney(value?.current):dashCount(value?.current))}</strong><span>vs ${esc(money?dashMoney(value?.previous):dashCount(value?.previous))}</span></div>${dashComparisonChart(value,label,money)}${dashDelta(value,money)}</article>`;}).join('')}</div></section>`;
}
function dashMargin(metrics){
  const month=dashSelectedMonth(metrics),margin=month?.financials?.margin,available=dashMarginAvailable(month);
  const missing=dashInteger(margin?.missingCostOrders,true)?margin.missingCostOrders:null;
  const heading='<div class="dash-panel-heading"><div><p class="eyebrow">RECORDED PROFIT / LOSS</p><h2>Known-cost order margin</h2></div></div>';
  const coverage=margin?`${dashCount(margin.costedPaidOrders)} of ${dashCount(margin.totalPaidOrders)} paid orders have recorded actual costs.`:'Cost coverage is unavailable.';
  const explanation='Includes only eligible paid orders with actual costs recorded. It does not represent company net profit. Unknown costs are not treated as zero.';
  let body;
  if(!available){body=dashNotice(dashText(margin?.reason,month?.financials?.reason||'Record actual order costs to calculate a supported margin.'));}
  else{
    const positive=margin.positiveMarginCents,negative=margin.negativeMarginCents,max=Math.max(positive,Math.abs(negative),1),positiveW=positive/max*270,negativeW=Math.abs(negative)/max*270;
    body=`<div class="dash-margin-total ${margin.amountCents<0?'is-negative':'is-positive'}">${esc(dashMoney(margin.amountCents,true))}<span>Recorded margin on costed paid orders</span></div><svg class="dash-margin-svg" viewBox="0 0 620 94" role="img" aria-label="${esc('Positive margins '+dashMoney(positive)+'. Negative margins '+dashMoney(negative)+'. Net known-cost margin '+dashMoney(margin.amountCents))}"><text class="dash-axis-label" x="30" y="15">Negative margins</text><text class="dash-axis-label" x="590" y="15" text-anchor="end">Positive margins</text><line class="dash-zero-line" x1="310" y1="25" x2="310" y2="65"/><rect class="dash-margin-loss" x="${310-negativeW}" y="31" width="${negativeW}" height="26" rx="4"/><rect class="dash-margin-profit" x="310" y="31" width="${positiveW}" height="26" rx="4"/><text class="dash-axis-label" x="30" y="86">${esc(dashMoney(negative))}</text><text class="dash-axis-label" x="310" y="86" text-anchor="middle">$0</text><text class="dash-axis-label" x="590" y="86" text-anchor="end">${esc(dashMoney(positive))}</text></svg>${margin.reason?`<p class="dash-small">${esc(margin.reason)}</p>`:''}`;
  }
  const manage=metrics.costTracking?.canManage===true&&dashboardCostAllowed();
  return `<section class="dash-panel dash-margin">${heading}${body}<p class="dash-coverage">${esc(coverage)}${missing===null?'':` <strong>${esc(dashCount(missing))} missing costs.</strong>`}</p><p class="dash-explanation">${explanation}</p>${manage?`<button type="button" class="btn small" data-route="${esc(dashOrdersRoute(metrics.selectedPeriod,metrics))}">${icon('orders')}Open orders to record costs</button><p class="dash-small">Open a source order, then choose Order costs. Enter the actual purchase, outbound shipping and other direct costs.</p>`:'<p class="dash-small">An authorized manager can record missing actual order costs. Your figures reflect the orders currently assigned to you.</p>'}</section>`;
}
function dashboardMarkup(metrics){
  const selected=dashSelectedMonth(metrics);
  if(!metrics||metrics.ok!==true||!DASH_PERIODS.some(([key])=>key===metrics.selectedPeriod)||metrics.currency!=='USD'||!selected||!Array.isArray(selected.daily)||selected.daily.length>31)return dashNotice('The monthly dashboard response could not be verified.',true);
  const month=selected,financial=dashIsFinancial(metrics),personal=dashPersonal(metrics),orders=dashMonthOrders(month),manual=month.manual?.available===true?month.manual.orders:null,finance=month.financials,margin=finance?.margin,period=metrics.selectedPeriod,route=dashOrdersRoute(period,metrics);
  const manualLabel=metrics.manualScope==='all_manual_records'?'Manual orders':'Your manual orders';
  const cards=[dashMetric(personal?'Your assigned orders':'Source orders',dashCount(orders?.total),'Created in the selected period',{route}),dashMetric('In progress',dashCount(orders?.inProgress),personal?'Your currently assigned source orders':'Current source order status',{kind:'is-progress',route}),dashMetric('Completed',dashCount(orders?.completed),personal?'Your currently assigned source orders':'Current source order status',{kind:'is-complete',route}),dashMetric(manualLabel,dashCount(manual?.total),'Portal operations orders; separate from storefront sales',{route})];
  if(financial){cards.splice(3,0,dashMetric(personal?'Your paid revenue':'Paid revenue',finance?.available?dashMoney(finance.paidRevenueCents):'—',personal?'USD · currently assigned paid source orders':'USD · verified paid source orders',{kind:'is-revenue',iconName:'reports'}),dashMetric(personal?'Your known-cost margin':'Known-cost order margin',dashMarginAvailable(month)?dashMoney(margin.amountCents,true):'—',dashMarginAvailable(month)?`${dashCount(margin.costedPaidOrders)} / ${dashCount(margin.totalPaidOrders)} paid orders costed`:'Actual order costs required',{kind:dashMarginAvailable(month)&&margin.amountCents<0?'is-loss':'is-margin',iconName:'reports'}));}
  const mode=financial&&finance?.available?'revenue':'orders';
  return `<section id="dashboard-performance" class="dash-performance" aria-label="Monthly business dashboard"><header class="dash-period-header"><div><p class="eyebrow">${personal?'YOUR PERFORMANCE':'BUSINESS OVERVIEW'}</p><h2>${esc(month.label||'Monthly performance')}</h2><p>${esc(dashDate(month.startAt))} – ${esc(dashPeriodEnd(month))}${month.isPartial?' · Month to date':''} · Asia/Kolkata</p><p class="dash-scope">${esc(metrics.scopeLabel||(personal?'Your currently assigned orders':'Business-wide orders'))}</p></div><label for="dashboard-period">Reporting period<select id="dashboard-period">${DASH_PERIODS.map(([value,label])=>`<option value="${value}" ${value===period?'selected':''}>${label}</option>`).join('')}</select></label></header><div class="dash-kpis ${financial?'has-financials':''}">${cards.join('')}</div>${!month.source?.available?dashNotice('Source order totals are unavailable. Manual records and other available sections retain their own scope.'):''}${!month.manual?.available?dashNotice('Manual order totals are unavailable. This section does not imply that there are no manual orders.'):''}${financial&&finance?.available!==true?dashNotice(finance?.reason||'Financial totals are unavailable; no revenue or margin is inferred.'):''}<div class="dash-chart-grid"><section class="dash-panel dash-trend"><div class="dash-panel-heading"><div><p class="eyebrow">DAILY ACTIVITY</p><h2>Performance through the month</h2></div>${financial?`<label class="dash-chart-select">Chart<select id="dashboard-chart-mode"><option value="revenue" ${mode==='revenue'?'selected':''}>Paid revenue</option><option value="orders" ${mode==='orders'?'selected':''}>Source orders</option></select></label>`:''}</div><div id="dashboard-daily-chart">${dashDailyChart(metrics,mode)}</div>${dashDailyTable(metrics)}</section><section class="dash-panel dash-status"><div class="dash-panel-heading"><div><p class="eyebrow">ORDER PROGRESS</p><h2>Where orders stand</h2></div></div>${dashStatusChart(month)}<p class="dash-explanation">Current statuses of source orders created in this period. Portal manual orders are counted separately.</p></section></div>${dashComparison(metrics)}${financial?dashMargin(metrics):''}${Array.isArray(metrics.definitions)?`<details class="dash-data-table dash-definitions"><summary>How these figures are calculated</summary><ul>${metrics.definitions.filter(item=>typeof item==='string').map(item=>`<li>${esc(item)}</li>`).join('')}</ul></details>`:''}<p class="dash-report-note">Order counts follow the selected creation period. Checked ${esc(dashDate(metrics.asOf))}. ${financial?'Amounts are shown in USD.':'Financial totals are unavailable for this account or reporting scope.'}</p></section>`;
}
function bindDashboardControls(metrics){
  const period=$('#dashboard-period');if(period)period.onchange=event=>{const value=event.target.value;if(!DASH_PERIODS.some(([key])=>key===value))return;S.dashboardPeriod=value;renderRoute();};
  const mode=$('#dashboard-chart-mode');if(mode)mode.onchange=event=>{if(!['orders','revenue'].includes(event.target.value)||!dashIsFinancial(metrics))return;$('#dashboard-daily-chart').innerHTML=dashDailyChart(metrics,event.target.value);};
}

function dashboardCostOwner(){return S.user?JSON.stringify([S.user.id||'',S.user.email||'',S.user.role||'',S.meta.identityMode||'']):null;}
function dashboardCostAllowed(){return !!S.user&&['manager','admin'].includes(S.user.role)&&S.user.is_active!==0&&S.user.is_active!==false;}
function dashboardOrderId(id){return typeof id==='string'&&id.length>0&&id.length<=200&&!/[\u0000-\u001f\u007f]/.test(id)&&!/^manual-(lead|order):/.test(id);}
function clearDashboardCostSession(){DASH_COST.owner=null;DASH_COST.turn++;DASH_COST.view=null;DASH_COST.orders.clear();const host=$('#order-cost-workspace');if(host)host.innerHTML='';}
function pauseDashboardCostView(){DASH_COST.turn++;DASH_COST.view=null;}
function dashboardCostCurrent(view){return !!view&&DASH_COST.view===view&&view.turn===DASH_COST.turn&&view.owner===DASH_COST.owner&&view.owner===dashboardCostOwner()&&dashboardCostAllowed();}
function dashboardCostOwned(state){return state?.owner===DASH_COST.owner&&state.owner===dashboardCostOwner()&&DASH_COST.orders.get(state.orderId)===state&&dashboardCostAllowed();}
function orderCostButton(module,row){return module==='orders'&&row&&row.origin!=='manual'&&dashboardOrderId(row.id)&&dashboardCostAllowed()?`<button type="button" class="btn" data-action="order-costs" data-order-id="${esc(row.id)}">${icon('reports')}Order costs</button>`:'';}
function dashboardParseCost(value){
  if(typeof value!=='string')throw new Error('Enter every actual cost in USD, using up to two decimal places.');
  const text=value.trim();if(!/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/.test(text))throw new Error('Enter every cost as a non-negative USD amount such as 125.50. Enter 0 only when that actual cost is zero.');
  const [whole,fraction='']=text.split('.'),cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  if(cents>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('This amount is too large to record exactly.');
  return Number(cents);
}
function dashboardCostInput(cents){return dashInteger(cents,true)?Math.floor(cents/100)+'.'+String(cents%100).padStart(2,'0'):'';}
function dashboardCostValue(raw,orderId){
  if(!raw||raw.orderId!==orderId||raw.currency!=='USD'||!['purchaseCents','shippingCents','otherCents','totalCents','revision'].every(key=>dashInteger(raw[key],true))||raw.revision<1||typeof raw.note!=='string'||raw.note.length>2000||typeof raw.updatedAt!=='string'||!Number.isFinite(Date.parse(raw.updatedAt)))throw new Error('The recorded order costs could not be verified.');
  if(BigInt(raw.purchaseCents)+BigInt(raw.shippingCents)+BigInt(raw.otherCents)!==BigInt(raw.totalCents))throw new Error('The recorded total does not match its actual costs.');
  return {...raw};
}
function dashboardSetCost(state,cost,revision){
  state.cost=cost;state.revision=revision;state.values={purchase:cost?dashboardCostInput(cost.purchaseCents):'',shipping:cost?dashboardCostInput(cost.shippingCents):'',other:cost?dashboardCostInput(cost.otherCents):'',note:cost?.note||''};
}
function dashboardCostState(raw,orderId){
  if(!raw||raw.ok!==true||raw.orderId!==orderId||raw.currency!=='USD'||typeof raw.storageReady!=='boolean'||!dashInteger(raw.revision,true))throw new Error('The order cost state could not be verified.');
  const cost=raw.cost===null?null:dashboardCostValue(raw.cost,orderId);
  if((cost&&cost.revision!==raw.revision)||(!cost&&raw.revision!==0))throw new Error('The order cost revision could not be verified.');
  return {...raw,cost};
}
function dashboardCostSummary(state){
  const pending=state.pending,payload=pending?.payload;
  return payload?`<dl class="dash-cost-summary"><div><dt>Purchase cost</dt><dd>${esc(dashMoney(payload.purchaseCents))}</dd></div><div><dt>Outbound shipping</dt><dd>${esc(dashMoney(payload.shippingCents))}</dd></div><div><dt>Other direct costs</dt><dd>${esc(dashMoney(payload.otherCents))}</dd></div><div><dt>Total actual cost</dt><dd>${esc(dashMoney(payload.purchaseCents+payload.shippingCents+payload.otherCents))}</dd></div></dl><p class="dash-small">Request reference: <span class="mono">${esc(payload.requestId)}</span></p>`:'';
}
function renderDashboardCostModal(view){
  if(!dashboardCostCurrent(view))return;
  const state=view.state,pending=state.pending;
  let body,footer;
  if(pending){
    const busy=['saving','checking'].includes(pending.phase);
    body=`<div id="order-cost-workspace"><p class="dash-cost-intro">${busy?pending.phase==='saving'?'Saving your actual order costs…':'Checking the saved cost receipt…':'The cost update has not been confirmed.'}</p>${dashboardCostSummary(state)}${pending.message?dashNotice(pending.message,true):''}<p class="dash-small">Closing this dialog does not cancel a request already sent. Its exact request reference is kept for this signed-in session.</p></div>`;
    footer='<button type="button" class="btn" data-action="close-modal">Close</button>'+(busy?'<button type="button" class="btn primary" disabled><span class="spinner"></span>Checking costs</button>':'<button type="button" class="btn primary" id="order-cost-check">Check saved result</button>'+(pending.canRetry?'<button type="button" class="btn" id="order-cost-retry-same">Retry same request</button>':''));
  }else{
    const fields=[['purchase','Actual purchase cost'],['shipping','Outbound shipping cost'],['other','Other direct costs']];
    body=`<div id="order-cost-workspace"><p class="dash-cost-intro">Record the actual direct costs for this source order. These amounts support the dashboard margin calculation.</p><p class="dash-small">Order ID: <span class="mono">${esc(state.orderId)}</span> · ${state.revision?'Recorded revision '+state.revision:'No costs recorded'}</p>${state.message?dashNotice(state.message,state.error):''}<form id="order-cost-form" class="stack" autocomplete="off"><div class="form-grid">${fields.map(([key,label])=>`<label class="${key==='other'?'full':''}" for="order-cost-${key}">${label} (USD)<input id="order-cost-${key}" name="${key}" type="text" inputmode="decimal" required maxlength="18" placeholder="Enter actual amount" value="${esc(state.values[key])}" ${state.storageReady?'':'disabled'}></label>`).join('')}<label class="full" for="order-cost-note">Cost notes<textarea id="order-cost-note" maxlength="2000" rows="3" placeholder="Invoice reference, what the costs include, or the reason for a correction" ${state.storageReady?'':'disabled'}>${esc(state.values.note)}</textarea></label></div><div class="dash-cost-live-total" id="order-cost-live-total" aria-live="polite">${state.cost?'Current recorded total: '+esc(dashMoney(state.cost.totalCents)):'Enter all three amounts to calculate the total.'}</div><p class="dash-small">Every cost field is required. Enter 0 only when you have confirmed that actual cost is zero. A blank amount is never treated as zero.</p><div id="order-cost-error" role="alert"></div></form></div>`;
    footer='<button type="button" class="btn" data-action="close-modal">Close</button><button type="submit" form="order-cost-form" class="btn primary" '+(!state.storageReady?'disabled':'')+'>'+icon('check')+(state.revision?'Save revised costs':'Record actual costs')+'</button>';
  }
  showModal('Order costs · USD',body,footer);
  if(pending){if(!['saving','checking'].includes(pending.phase)){$('#order-cost-check').onclick=()=>void checkDashboardCostReceipt(view);if(pending.canRetry)$('#order-cost-retry-same').onclick=()=>void retryDashboardCostSave(view);}return;}
  const form=$('#order-cost-form');form.onsubmit=event=>{event.preventDefault();if(dashboardCostCurrent(view))void saveDashboardCosts(view);};
  form.oninput=()=>{if(!dashboardCostCurrent(view))return;for(const key of ['purchase','shipping','other'])state.values[key]=$('#order-cost-'+key).value;state.values.note=$('#order-cost-note').value;try{const values=['purchase','shipping','other'].map(key=>dashboardParseCost(state.values[key])),sum=values.reduce((total,n)=>total+BigInt(n),0n);$('#order-cost-live-total').textContent=sum<=BigInt(Number.MAX_SAFE_INTEGER)?'Total actual cost: '+dashMoney(Number(sum)):'The combined cost is too large to record exactly.';}catch{$('#order-cost-live-total').textContent='Enter all three valid actual costs to calculate the total.';}};
}
function dashboardCostError(error){return typeof error?.message==='string'?error.message:'The recorded result could not be verified.';}
function dashboardCostDenied(error,view){
  if(![401,403].includes(error?.status))return false;
  if(view.owner!==dashboardCostOwner())return true;
  const visible=dashboardCostCurrent(view);clearDashboardCostSession();
  if(visible)showModal('Order cost access unavailable',dashNotice('Your account cannot record these order costs. Private cost drafts have been cleared.',true),'<button type="button" class="btn" data-action="close-modal">Close</button>');
  return true;
}
async function openOrderCosts(orderId){
  if(!dashboardCostAllowed()||!dashboardOrderId(orderId)){toast('Actual source-order costs require an authorized manager or administrator.',true);return;}
  const owner=dashboardCostOwner();if(DASH_COST.owner!==owner){clearDashboardCostSession();DASH_COST.owner=owner;}
  let state=DASH_COST.orders.get(orderId);if(!state){state={owner,orderId,cost:null,revision:0,values:{purchase:'',shipping:'',other:'',note:''},pending:null,storageReady:false,message:'',error:false};DASH_COST.orders.set(orderId,state);}
  const view={owner,orderId,state,turn:++DASH_COST.turn};DASH_COST.view=view;
  if(state.pending){renderDashboardCostModal(view);return;}
  showModal('Order costs · USD','<div id="order-cost-workspace" class="loading"><span class="spinner"></span>Loading the current recorded costs…</div>','<button type="button" class="btn" data-action="close-modal">Close</button>');
  try{
    const raw=await api('/api/dashboard/order-costs/'+encodeURIComponent(orderId));if(!dashboardCostCurrent(view))return;
    const result=dashboardCostState(raw,orderId);dashboardSetCost(state,result.cost,result.revision);state.storageReady=result.storageReady;state.error=!result.storageReady;state.message=result.storageReady?'':'Cost storage is unavailable. No costs can be recorded until it is restored.';renderDashboardCostModal(view);
  }catch(error){
    if(dashboardCostDenied(error,view)||!dashboardCostCurrent(view))return;
    showModal('Order costs unavailable','<div id="order-cost-workspace">'+dashNotice(dashboardCostError(error),true)+'</div>','<button type="button" class="btn" data-action="close-modal">Close</button><button type="button" class="btn primary" id="order-cost-read-retry">Retry this read</button>');$('#order-cost-read-retry').onclick=()=>void openOrderCosts(orderId);
  }
}
function dashboardCostReceipt(raw,pending,state){
  const payload=pending.payload;
  if(!raw||raw.ok!==true||raw.requestId!==payload.requestId||typeof raw.duplicate!=='boolean')throw new Error('The saved receipt does not match this exact cost request.');
  const cost=dashboardCostValue(raw.cost,state.orderId),currentCost=dashboardCostValue(raw.currentCost,state.orderId);
  if(cost.revision!==payload.expectedRevision+1||cost.purchaseCents!==payload.purchaseCents||cost.shippingCents!==payload.shippingCents||cost.otherCents!==payload.otherCents||cost.note!==payload.note||currentCost.revision<cost.revision)throw new Error('The saved receipt does not confirm the submitted costs and revision.');
  return {...raw,cost,currentCost};
}
function applyDashboardCostReceipt(raw,pending,state){
  if(!dashboardCostOwned(state)||state.pending!==pending)return;
  const receipt=dashboardCostReceipt(raw,pending,state);state.pending=null;dashboardSetCost(state,receipt.currentCost,receipt.currentCost.revision);state.storageReady=true;state.error=false;
  state.message=receipt.currentCost.revision>receipt.cost.revision?`This request saved revision ${receipt.cost.revision}. A later revision ${receipt.currentCost.revision} is now current and is shown below.`:receipt.duplicate?'The original saved cost request has been verified. No second cost update was created.':'Actual order costs saved and verified. Refresh the dashboard to update its margin figures.';
  const view=DASH_COST.view;if(view?.state===state&&dashboardCostCurrent(view))renderDashboardCostModal(view);
}
async function saveDashboardCosts(view){
  if(!dashboardCostCurrent(view)||view.state.pending||!view.state.storageReady)return;
  const state=view.state;
  try{
    for(const key of ['purchase','shipping','other'])state.values[key]=$('#order-cost-'+key).value;state.values.note=$('#order-cost-note').value;
    const purchaseCents=dashboardParseCost(state.values.purchase),shippingCents=dashboardParseCost(state.values.shipping),otherCents=dashboardParseCost(state.values.other),note=state.values.note.trim();
    if(BigInt(purchaseCents)+BigInt(shippingCents)+BigInt(otherCents)>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('The combined cost is too large to record exactly.');
    if(note.length>2000||note.includes('\u0000'))throw new Error('Keep cost notes within 2,000 characters.');
    const payload=Object.freeze({requestId:crypto.randomUUID(),expectedRevision:state.revision,purchaseCents,shippingCents,otherCents,note}),pending={payload,phase:'saving',message:'',canRetry:false};state.pending=pending;renderDashboardCostModal(view);
    await submitDashboardCostRequest(view,pending);
  }catch(error){if(dashboardCostCurrent(view)&&!state.pending)$('#order-cost-error').textContent=dashboardCostError(error);}
}
async function submitDashboardCostRequest(view,pending){
  const state=view.state;
  try{const receipt=await api('/api/dashboard/order-costs/'+encodeURIComponent(state.orderId),{method:'POST',body:pending.payload});applyDashboardCostReceipt(receipt,pending,state);}
  catch(error){
    if(dashboardCostDenied(error,view)||!dashboardCostOwned(state)||state.pending!==pending)return;
    if(error?.status===409&&error.data?.code==='COST_REVISION_CONFLICT'){
      state.pending=null;state.storageReady=false;state.error=true;state.message='Another update changed these costs. Your entered amounts are retained. Close and reopen Order costs to read the current revision before making a deliberate correction.';
    }else if(error?.status===400){state.pending=null;state.error=true;state.message=dashboardCostError(error);}
    else{pending.phase='uncertain';pending.message=dashboardCostError(error)+' Check the saved result before starting another cost update.';}
    const active=DASH_COST.view;if(active?.state===state&&dashboardCostCurrent(active))renderDashboardCostModal(active);
  }
}
async function checkDashboardCostReceipt(view){
  if(!dashboardCostCurrent(view))return;
  const state=view.state,pending=state.pending;if(!pending||['saving','checking'].includes(pending.phase))return;
  pending.phase='checking';pending.message='';pending.canRetry=false;renderDashboardCostModal(view);
  try{const receipt=await api('/api/dashboard/cost-requests/'+encodeURIComponent(pending.payload.requestId));applyDashboardCostReceipt(receipt,pending,state);}
  catch(error){
    if(dashboardCostDenied(error,view)||!dashboardCostOwned(state)||state.pending!==pending)return;
    pending.phase='uncertain';pending.canRetry=error?.status===404;pending.message=error?.status===404?'No receipt was found yet. The original amounts, revision and request reference are retained. Check again or explicitly retry that same request.':dashboardCostError(error);
    const active=DASH_COST.view;if(active?.state===state&&dashboardCostCurrent(active))renderDashboardCostModal(active);
  }
}
async function retryDashboardCostSave(view){
  if(!dashboardCostCurrent(view))return;
  const pending=view.state.pending;if(!pending?.canRetry||['saving','checking'].includes(pending.phase))return;
  pending.phase='saving';pending.message='';pending.canRetry=false;renderDashboardCostModal(view);await submitDashboardCostRequest(view,pending);
}
