/* Staff CRM: current assignments, internal follow-ups and explicit app handoffs. */
const CRM_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CRM_LINKS=Object.freeze({justcallDialer:'https://app.justcall.io/dialer',gmailInbox:'https://mail.google.com/mail/u/0/#inbox',outlookInbox:'https://outlook.office.com/mail/'});
const CRM_PREF_DEFAULTS=Object.freeze({emailClient:'system',displayName:'',signature:'',justcallEmail:'',justcallLine:''});
const CRM={owner:null,epoch:0,view:null,modalTurn:0,modal:null,settings:null,settingsDraft:null,settingsNotice:'',pending:new Map(),rejected:new Map()};
function crmOwner(){return S.user?JSON.stringify([S.user.id||'',S.user.email||'',S.user.role||'',S.meta.identityMode||'']):null;}
function crmAllowed(){return !!S.user&&['sales','staff','manager','admin'].includes(S.user.role)&&S.user.is_active!==0&&S.user.is_active!==false;}
function crmLimited(){return ['sales','staff'].includes(S.user?.role);}
function clearCrmSession(){CRM.owner=null;CRM.epoch++;CRM.view=null;CRM.modalTurn++;CRM.modal=null;CRM.settings=null;CRM.settingsDraft=null;CRM.settingsNotice='';CRM.pending.clear();CRM.rejected.clear();if($('#crm-workspace'))$('#page').innerHTML='';if($('#crm-modal-workspace'))$('#crm-modal-workspace').innerHTML='';}
function pauseCrmView(){CRM.epoch++;CRM.view=null;pauseCrmModal();}
function pauseCrmModal(){CRM.modalTurn++;CRM.modal=null;}
function crmClaim(){const owner=crmOwner();if(CRM.owner!==owner){clearCrmSession();CRM.owner=owner;}return owner;}
function crmCurrent(view){return !!view&&CRM.view===view&&view.owner===CRM.owner&&view.owner===crmOwner()&&view.epoch===CRM.epoch&&view.requestId===S.request&&crmAllowed();}
function crmModalCurrent(modal){return !!modal&&CRM.modal===modal&&modal.turn===CRM.modalTurn&&modal.owner===CRM.owner&&modal.owner===crmOwner()&&crmAllowed();}
function crmOwned(pending){return !!pending&&pending.owner===CRM.owner&&pending.owner===crmOwner()&&CRM.pending.get(pending.key)===pending&&crmAllowed();}
function crmText(value,max,min=0){return typeof value==='string'&&value.length>=min&&value.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);}
function crmRecordId(value){return crmText(value,200,1)&&!/[\u0000-\u001f\u007f]/.test(value);}
function crmMessage(error){return typeof error?.message==='string'?companyText(error.message):'The requested CRM result could not be verified.';}
function crmAlert(message,error=false){return `<div class="crm-notice ${error?'is-error':''}" role="${error?'alert':'status'}">${esc(message)}</div>`;}
function crmDate(value){if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))return 'Date unavailable';return new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value))+' IST';}
function crmDueInput(value){const time=Date.parse(value);return Number.isFinite(time)?new Date(time+330*60000).toISOString().slice(0,16):'';}
function crmDueUtc(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))throw new Error('Choose a follow-up date and time in India time (UTC+05:30).');
  const [year,month,day,hour,minute]=value.match(/\d+/g).map(Number),leap=year%4===0&&(year%100!==0||year%400===0),days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  if(year<1||month<1||month>12||day<1||day>days[month-1]||hour>23||minute>59)throw new Error('Choose a real calendar date and time.');
  const date=new Date(value+':00+05:30');if(!Number.isFinite(date.getTime()))throw new Error('Choose a valid follow-up date and time.');return date.toISOString();
}
function crmPreferences(raw){
  if(!raw||!['system','gmail','outlook'].includes(raw.emailClient)||!crmText(raw.displayName,120)||!crmText(raw.signature,2000)||!crmText(raw.justcallEmail,254)||!crmText(raw.justcallLine,80))throw new Error('Your communication preferences could not be verified.');
  const out={emailClient:raw.emailClient,displayName:raw.displayName.trim(),signature:raw.signature.trim(),justcallEmail:raw.justcallEmail.trim().toLowerCase(),justcallLine:raw.justcallLine.trim()};
  if(out.justcallEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.justcallEmail))throw new Error('Enter a valid JustCall account email or leave it blank.');
  return out;
}
function crmSettings(raw){
  if(!raw||raw.ok!==true||typeof raw.storageReady!=='boolean'||!Number.isSafeInteger(raw.revision)||raw.revision<0)throw new Error('The saved communication settings could not be verified.');
  const preferences=crmPreferences(raw.preferences);return {...raw,preferences};
}
function crmFollowup(raw){
  if(!raw||!CRM_UUID.test(raw.id)||!['leads','orders'].includes(raw.module)||!crmRecordId(raw.recordId)||!['call','email','task'].includes(raw.kind)||!['open','completed','cancelled'].includes(raw.status)||!crmText(raw.title,160,1)||!crmText(raw.note,2000)||!Number.isSafeInteger(raw.revision)||raw.revision<1||typeof raw.overdue!=='boolean'||!['dueAt','createdAt','updatedAt'].every(key=>typeof raw[key]==='string'&&Number.isFinite(Date.parse(raw[key]))))throw new Error('A follow-up could not be verified.');
  return {...raw};
}
function crmRoute(view,values={}){const params=values instanceof URLSearchParams?values:new URLSearchParams(Object.entries(values).filter(([,value])=>value!==null&&value!==undefined&&value!==''));return 'crm/'+view+(params.size?'?'+params:'');}
function crmNavigation(view){return `<nav class="crm-tabs" aria-label="CRM workspaces"><button type="button" class="btn ${view==='home'?'primary':''}" data-route="crm/home">${icon('leads')}My CRM</button><button type="button" class="btn ${view==='settings'?'primary':''}" data-route="crm/settings">${icon('settings')}Calls &amp; email</button><button type="button" class="btn" data-route="assistant/chat?mode=email">${icon('ai')}Draft with AUAPW Assistant</button></nav>`;}
function crmPage(view,title,description,content){if(!crmCurrent(view))return;$('#page').innerHTML=pageHeader(title,description,'','AUAPW · CUSTOMER WORK')+crmNavigation(view.name)+`<div id="crm-workspace" class="crm-workspace">${content}</div>`;}
function crmRecordName(row,module){return String(row?.customer_name||row?.name||row?.email||row?.order_number||(module==='leads'?'Lead':'Order')).slice(0,220);}
function crmRecordActions(module,row){
  if(!crmAllowed()||!['leads','orders'].includes(module)||!crmRecordId(row?.id))return '';
  return `<div class="crm-record-actions">${[['call','Call'],['log','Log call'],['email','Email'],['followup','Follow-up'],['activity','Tags & history']].map(([action,label])=>`<button type="button" class="btn small" data-crm-action="${action}" data-crm-module="${module}" data-crm-id="${esc(row.id)}">${label}</button>`).join('')}</div>`;
}
function crmRecordCard(module,row){
  const title=crmRecordName(row,module),detail=module==='leads'?[row.year,row.make,row.model,row.part_description].filter(Boolean).join(' · '):row.order_number||'Source order details';
  return `<article class="crm-record-card"><div class="crm-record-heading"><button type="button" class="link-button" data-open-module="${module}" data-open-id="${esc(row.id)}">${esc(title)}</button><span class="badge">${row.origin==='manual'?'Manual':'Source'}</span></div><p class="crm-record-description">${esc(String(detail).slice(0,320))}</p><div class="crm-record-contact"><span>${esc(row.phone||'Phone not recorded')}</span><span>${esc(row.email||'Email not recorded')}</span></div><div class="crm-record-badges">${row.status?`<span class="badge">${esc(row.status)}</span>`:''}${row.workflow_status?`<span class="badge">${esc(row.workflow_status.replaceAll('_',' '))}</span>`:''}</div>${crmRecordActions(module,row)}</article>`;
}
function crmRecords(raw){if(!raw||!Array.isArray(raw.rows)||raw.rows.length>25||!Number.isSafeInteger(raw.total)||raw.total<0||raw.rows.some(row=>!row||!crmRecordId(row.id)))throw new Error('Your assigned records could not be verified.');return raw;}
function crmFollowupRow(row){
  return `<article class="crm-followup ${row.overdue?'is-overdue':''}"><div class="crm-followup-type">${icon(row.kind==='call'?'support':row.kind==='email'?'note':'activity')}</div><div class="crm-followup-main"><div class="crm-followup-title"><strong>${esc(row.title)}</strong><span class="badge ${row.overdue?'warn':''}">${row.overdue?'Overdue':esc(row.status)}</span></div><p>${esc(crmDate(row.dueAt))} · ${esc(row.kind)} · ${row.module==='leads'?'Lead':'Order'}</p>${row.note?`<p class="crm-followup-note">${esc(row.note)}</p>`:''}<button type="button" class="link-button" data-open-module="${row.module}" data-open-id="${esc(row.recordId)}">Open linked ${row.module==='leads'?'lead':'order'} ${icon('arrow')}</button></div><div class="crm-followup-actions"><button type="button" class="btn small" data-crm-action="activity" data-crm-module="${row.module}" data-crm-id="${esc(row.recordId)}">Snooze &amp; history</button><button type="button" class="btn small" data-crm-task-action="edit" data-crm-followup="${row.id}">Edit</button>${row.status==='open'?`<button type="button" class="btn small" data-crm-task-action="completed" data-crm-followup="${row.id}">Complete</button><button type="button" class="btn small" data-crm-task-action="cancelled" data-crm-followup="${row.id}">Cancel</button>`:''}</div></article>`;
}
function crmHomeMarkup(view){
  const {data,leads,orders}=view,followups=data.followups,overdue=followups.rows.filter(row=>row.overdue).length;
  const counts=[['Assigned leads',leads?leads.total:'—'],['Assigned orders',orders?orders.total:'—'],['Follow-ups in view',followups.total],['Overdue on this page',overdue]];
  const records=(module,label,result)=>`<section class="crm-panel"><div class="crm-panel-heading"><div><p class="eyebrow">CURRENTLY ASSIGNED TO YOU</p><h2>${label}</h2></div><button type="button" class="link-button" data-route="${esc('records/'+module+'?'+new URLSearchParams({scope:'mine',period:view.period}))}">Open full list ${icon('arrow')}</button></div>${result?result.rows.length?`<div class="crm-record-grid">${result.rows.slice(0,6).map(row=>crmRecordCard(module,row)).join('')}</div><p class="crm-small">Showing ${Math.min(6,result.rows.length)} of ${result.total} assigned records. Open the full list to search or browse more.</p>`:empty('No assigned '+label.toLowerCase(),'Your currently assigned records appear here.','leads'):crmAlert('Your assigned '+label.toLowerCase()+' could not be loaded. Open the full list to check its current state.',true)}</section>`;
  return `<div class="crm-stats">${counts.map(([label,value])=>`<article><span>${label}</span><strong>${esc(typeof value==='number'?new Intl.NumberFormat('en-US').format(value):value)}</strong></article>`).join('')}</div><section class="crm-panel"><div class="crm-panel-heading"><div><p class="eyebrow">FOLLOW THROUGH</p><h2>${data.scope==='business'?'Team follow-ups':'Your follow-ups'}</h2></div><span class="crm-small">Due dates shown in India time</span></div><form id="crm-filter-form" class="crm-filters"><label>Status<select id="crm-filter-status">${[['open','Open'],['completed','Completed'],['cancelled','Cancelled'],['all','All statuses']].map(([key,label])=>`<option value="${key}" ${view.status===key?'selected':''}>${label}</option>`).join('')}</select></label>${view.tags?`<label>Tag<select id="crm-filter-tag"><option value="">All tags</option>${view.tags.map(tag=>`<option value="${tag.id}" ${view.tag===tag.id?'selected':''}>${esc(tag.label)} (${tag.records})</option>`).join('')}</select></label>`:''}<label>Period<select id="crm-filter-period">${[['all','All dates'],['this_month','This month'],['last_month','Last month']].map(([key,label])=>`<option value="${key}" ${view.period===key?'selected':''}>${label}</option>`).join('')}</select></label><button type="submit" class="btn">Apply filters</button></form><p class="crm-small">Follow-ups are filtered by their due date, including upcoming dates. Lead and order lists use the record creation period. Add a follow-up from a record card or its details.</p><div class="crm-followups">${followups.rows.length?followups.rows.map(crmFollowupRow).join(''):empty('No follow-ups in this view','Choose another filter or add a follow-up to an assigned lead or order.','activity')}</div><div class="crm-pagination"><span>Page ${followups.page} · ${followups.total} follow-ups</span><div><button type="button" class="btn small" data-route="${esc(crmRoute('home',{status:view.status,period:view.period,tag:view.tag,page:view.page-1}))}" ${view.page<=1?'disabled':''}>Previous</button><button type="button" class="btn small" data-route="${esc(crmRoute('home',{status:view.status,period:view.period,tag:view.tag,page:view.page+1}))}" ${view.page*25>=followups.total?'disabled':''}>Next</button></div></div></section>${records('leads','Leads',leads)}${records('orders','Orders',orders)}<p class="crm-small">Calls and emails open your chosen provider app for review. This CRM does not automatically call or send messages.</p>`;
}
function crmBindHome(view){
  $('#crm-filter-form').onsubmit=event=>{event.preventDefault();if(crmCurrent(view))navigate(crmRoute('home',{status:$('#crm-filter-status').value,period:$('#crm-filter-period').value,tag:$('#crm-filter-tag')?.value||'',page:1}));};
  $('#crm-workspace').onclick=event=>{const button=event.target.closest?.('[data-crm-task-action]');if(!button||!crmCurrent(view))return;const row=view.data.followups.rows.find(item=>item.id===button.dataset.crmFollowup);if(!row)return;event.preventDefault();if(button.dataset.crmTaskAction==='edit')openCrmFollowup(row.module,row.recordId,row);else if(['completed','cancelled'].includes(button.dataset.crmTaskAction))void crmQuickStatus(row,button.dataset.crmTaskAction);};
}
function crmSettingsMarkup(view){
  const settings=CRM.settings,prefs=CRM.settingsDraft||settings.preferences,pending=CRM.pending.get('settings');
  if(pending)return `<section class="crm-panel"><h2>Communication preferences</h2>${crmPendingMarkup(pending)}<p class="crm-small">The exact submitted preferences and revision are retained until this update is verified.</p></section>`;
  return `${CRM.settingsNotice?crmAlert(CRM.settingsNotice):''}<div class="crm-provider-grid"><section class="crm-panel"><div class="crm-panel-heading"><h2>JustCall</h2><span class="badge">App handoff</span></div><p class="crm-small">Open the official dialer from a lead or order after checking the phone number. The portal never starts calls. ${settings.connections?.justcall?.apiConnected?'Call history can be synced from a record\'s Tags &amp; history.':'Call-history sync needs the JustCall API secrets on this Worker.'}</p><a class="btn" href="${CRM_LINKS.justcallDialer}" target="_blank" rel="noopener noreferrer">Open JustCall ${icon('arrow')}</a><p class="crm-connection-note">${settings.connections?.justcall?.apiConnected?'Call-history API connected':'API connection not configured'}</p></section><section class="crm-panel"><div class="crm-panel-heading"><h2>Email</h2><span class="badge">Draft &amp; review</span></div><p class="crm-small">Create a draft with your saved signature. Use your email app, or copy it into Gmail or Outlook. Inbox synchronization is not connected.</p><div class="crm-provider-links"><a class="btn" href="${CRM_LINKS.gmailInbox}" target="_blank" rel="noopener noreferrer">Open Gmail</a><a class="btn" href="${CRM_LINKS.outlookInbox}" target="_blank" rel="noopener noreferrer">Open Outlook</a></div></section></div><section class="crm-panel"><div class="crm-panel-heading"><div><p class="eyebrow">YOUR COMMUNICATION PREFERENCES</p><h2>Calls &amp; email settings</h2></div><span class="badge">Revision ${settings.revision}</span></div>${JSON.stringify(prefs)!==JSON.stringify(settings.preferences)?crmSavedPreferences(settings):''}<form id="crm-settings-form" class="stack" autocomplete="off"><div class="form-grid"><label>Email app<select id="crm-email-client">${[['system','My device email app'],['gmail','Gmail inbox + copy draft'],['outlook','Outlook inbox + copy draft']].map(([key,label])=>`<option value="${key}" ${prefs.emailClient===key?'selected':''}>${label}</option>`).join('')}</select></label><label>Your display name<input id="crm-display-name" maxlength="120" value="${esc(prefs.displayName)}"></label><label class="full">Email signature<textarea id="crm-signature" maxlength="2000" rows="5" placeholder="Your name, role and contact details">${esc(prefs.signature)}</textarea><span class="label-help">Added to new drafts. You can edit it before opening your email app.</span></label><label>JustCall account email<input id="crm-justcall-email" type="email" maxlength="254" value="${esc(prefs.justcallEmail)}" placeholder="Optional account reference"></label><label>Preferred JustCall line<input id="crm-justcall-line" maxlength="80" value="${esc(prefs.justcallLine)}" placeholder="Optional line name or reference"></label></div><div class="crm-notice">These are personal app preferences. They do not connect an inbox, store provider passwords, or change the active line in JustCall.</div><div id="crm-settings-error" role="alert"></div><div class="crm-settings-footer"><p class="crm-small">Saved for your AUAPW account only.</p><button type="submit" class="btn primary" ${!settings.storageReady?'disabled':''}>Save preferences</button></div></form></section>`;
}
function crmSavedPreferences(settings){return `<details class="crm-saved-preferences"><summary>Compare the current saved preferences · revision ${settings.revision}</summary><dl>${[['emailClient','Email app'],['displayName','Display name'],['signature','Signature'],['justcallEmail','JustCall email'],['justcallLine','JustCall line']].map(([key,label])=>`<div><dt>${label}</dt><dd class="crm-preserve">${esc(settings.preferences[key]||'Not set')}</dd></div>`).join('')}</dl></details>`;}
function crmRenderSettings(view){
  if(!crmCurrent(view)||view.name!=='settings'||!CRM.settings)return;
  crmPage(view,'Calls & email','Set your personal preferences and open official communication apps with a reviewed draft.',crmSettingsMarkup(view));
  const pending=CRM.pending.get('settings');if(pending){crmBindPending(pending);return;}
  const form=$('#crm-settings-form');form.oninput=()=>{if(crmCurrent(view))CRM.settingsDraft=crmReadPreferenceInputs();};
  form.onsubmit=event=>{event.preventDefault();if(crmCurrent(view))void crmSaveSettings(view);};
}
function crmReadPreferenceInputs(){return {emailClient:$('#crm-email-client').value,displayName:$('#crm-display-name').value,signature:$('#crm-signature').value,justcallEmail:$('#crm-justcall-email').value,justcallLine:$('#crm-justcall-line').value};}
function crmPendingMarkup(pending){const busy=['saving','checking'].includes(pending.phase);return `<div class="crm-pending" role="status">${busy?'<span class="spinner"></span>':''}<div><strong>${pending.phase==='saving'?'Saving your CRM update…':pending.phase==='checking'?'Reading the saved state…':pending.rejected?'This update was not accepted.':'This update has not been confirmed.'}</strong>${pending.message?`<p>${esc(pending.message)}</p>`:''}<p class="crm-small">Request reference: <span class="mono">${esc(pending.payload.requestId)}</span></p>${!busy&&!pending.rejected?'<button type="button" class="btn small" id="crm-check-request">Check saved result</button>':''}${pending.canRetry?'<button type="button" class="btn small" id="crm-retry-request">Retry same request</button>':''}${!busy&&pending.rejected?`<button type="button" class="btn small" id="crm-review-rejected">${pending.kind==='settings'?'Review latest preferences':pending.payload.action==='create'?'Review the follow-up form':'Reload current follow-ups'}</button>`:''}</div></div>`;}
function crmBindPending(pending){if(!['saving','checking'].includes(pending.phase)){if(pending.rejected)$('#crm-review-rejected').onclick=()=>void crmReviewRejected(pending);else $('#crm-check-request').onclick=()=>void crmCheckRequest(pending);}if(pending.canRetry)$('#crm-retry-request').onclick=()=>void crmRetryRequest(pending);}
function crmPendingModal(pending){
  const modal=CRM.modal;if(!modal||modal.pendingKey!==pending.key||!crmModalCurrent(modal))return;
  showModal('Saving follow-up','<div id="crm-modal-workspace">'+crmPendingMarkup(pending)+'</div>','<button type="button" class="btn" data-action="close-modal">Close</button>');crmBindPending(pending);
}
function crmRenderPending(pending){if(pending.key==='settings'){if(CRM.view?.name==='settings')crmRenderSettings(CRM.view);}else crmPendingModal(pending);}
function crmDeny(error,owner){
  if(![401,403].includes(error?.status))return false;
  if(owner!==crmOwner())return true;
  const page=crmCurrent(CRM.view),modal=crmModalCurrent(CRM.modal);clearCrmSession();
  if(page)$('#page').innerHTML=pageHeader('CRM access changed','Refresh the portal to check your current assignments.')+crmAlert('Private CRM drafts and record details have been cleared.',true);
  if(modal)showModal('Record access changed',crmAlert('This record or action is no longer available to your account. No message was sent.',true),'<button type="button" class="btn" data-action="close-modal">Close</button>');
  return true;
}
async function renderCrmWorkspace(input={}){
  const owner=crmClaim(),name=input.view==='settings'?'settings':'home',params=new URLSearchParams(input.params||''),status=params.get('status')||'open',period=params.get('period')||'all',page=Number(params.get('page')||1),tag=params.get('tag')||'';
  const view={owner,name,params,status,period,page,tag,tags:null,requestId:input.requestId??S.request,epoch:++CRM.epoch,data:null,leads:null,orders:null};CRM.view=view;
  if(!owner||!crmAllowed())return;
  if(!['open','completed','cancelled','all'].includes(status)||!['all','this_month','last_month'].includes(period)||!Number.isSafeInteger(page)||page<1||page>10000||(tag&&!CRM_UUID.test(tag))){crmPage(view,'My CRM','Choose a valid work queue filter.',crmAlert('The requested CRM filters are not valid.',true));return;}
  crmPage(view,name==='settings'?'Calls & email':'My CRM','Loading your current work…','<div class="loading"><span class="spinner"></span>Opening your CRM workspace</div>');
  try{
    if(name==='settings'){
      const settings=crmSettings(await api('/api/crm/settings'));if(!crmCurrent(view))return;CRM.settings=settings;if(!CRM.settingsDraft||!CRM.pending.has('settings'))CRM.settingsDraft={...settings.preferences};crmRenderSettings(view);return;
    }
    const query=new URLSearchParams({status,period,page,...(tag?{tag}:{})}),recordsQuery=new URLSearchParams({scope:'mine',period,page:1,pageSize:25});
    const results=await Promise.allSettled([api('/api/crm?'+query),api('/api/records/leads?'+recordsQuery),api('/api/records/orders?'+recordsQuery),api('/api/crm/tags')]);
    if(!crmCurrent(view))return;if(results[0].status==='rejected')throw results[0].reason;
    const data=results[0].value;
    if(!data||data.ok!==true||typeof data.storageReady!=='boolean'||!['assigned_to_you','business'].includes(data.scope)||!data.followups||!Array.isArray(data.followups.rows)||data.followups.rows.length>25||!Number.isSafeInteger(data.followups.total)||data.followups.total<0||data.followups.page!==page||data.followups.pageSize!==25)throw new Error('Your follow-up list could not be verified.');
    view.data={...data,followups:{...data.followups,rows:data.followups.rows.map(crmFollowup)}};CRM.settings=crmSettings(data.settings);
    if(results[3].status==='fulfilled'&&Array.isArray(results[3].value?.tags)&&results[3].value.tags.length<=200&&results[3].value.tags.every(item=>CRM_UUID.test(item?.id)&&crmText(item?.label,40,1)&&Number.isSafeInteger(item?.records)))view.tags=results[3].value.tags;
    for(const [index,key] of [[1,'leads'],[2,'orders']]){if(results[index].status==='fulfilled'){try{view[key]=crmRecords(results[index].value);}catch{view[key]=null;}}else if([401,403].includes(results[index].reason?.status))throw results[index].reason;}
    crmPage(view,'My CRM','Your assigned leads and orders, with internal follow-ups that stay linked to the record.',crmHomeMarkup(view));crmBindHome(view);
  }catch(error){if(crmDeny(error,owner)||!crmCurrent(view))return;crmPage(view,name==='settings'?'Calls & email unavailable':'CRM unavailable','No work change or customer communication is claimed.',crmAlert(crmMessage(error),true)+'<button type="button" class="btn" id="crm-read-retry">Retry this read</button>');$('#crm-read-retry').onclick=()=>void renderCrmWorkspace({...input,requestId:S.request});}
}
function crmFollowupValues(modal){
  const title=$('#crm-followup-title').value.trim(),note=$('#crm-followup-note').value.trim(),kind=$('#crm-followup-kind').value,status=modal.followup?$('#crm-followup-status').value:'open',dueAt=crmDueUtc($('#crm-followup-due').value);
  if(!crmText(title,160,1)||!crmText(note,2000)||!['call','email','task'].includes(kind)||!['open','completed','cancelled'].includes(status))throw new Error('Enter a title (1–160 characters), note up to 2,000 characters, and a valid follow-up type and status.');
  return {title,note,kind,status,dueAt};
}
function openCrmFollowup(module,recordId,followup=null){
  const owner=crmClaim();if(!owner||!crmAllowed()||!['leads','orders'].includes(module)||!crmRecordId(recordId))return;
  const key=followup?'followup:'+followup.id:'create:'+module+':'+recordId,modal={owner,turn:++CRM.modalTurn,type:'followup',module,recordId,followup,pendingKey:key};CRM.modal=modal;
  if(CRM.pending.has(key)){crmPendingModal(CRM.pending.get(key));return;}
  const proposed=CRM.rejected.get(key),row={...(followup||{kind:'call',title:'',note:'',dueAt:'',status:'open'}),...Object.fromEntries(Object.entries(proposed||{}).filter(([field])=>['kind','title','note','dueAt','status'].includes(field)))};
  showModal(followup?'Edit follow-up':'Create follow-up',`<div id="crm-modal-workspace"><p class="crm-small">Linked ${module==='leads'?'lead':'order'}: <span class="mono">${esc(recordId)}</span>. This saves an internal task; it does not contact the customer.</p><form id="crm-followup-form" class="stack"><div class="form-grid"><label class="full">Title<input id="crm-followup-title" required maxlength="160" value="${esc(row.title)}" placeholder="What needs to happen next?"></label><label>Follow-up type<select id="crm-followup-kind">${[['call','Call'],['email','Email'],['task','Internal task']].map(([key,label])=>`<option value="${key}" ${row.kind===key?'selected':''}>${label}</option>`).join('')}</select></label><label>Due · India time (UTC+05:30)<input id="crm-followup-due" type="datetime-local" required value="${esc(crmDueInput(row.dueAt))}"><span class="label-help">This field always uses India time, regardless of your device timezone.</span></label>${followup?`<label class="full">Status<select id="crm-followup-status">${[['open','Open'],['completed','Completed'],['cancelled','Cancelled']].map(([key,label])=>`<option value="${key}" ${row.status===key?'selected':''}>${label}</option>`).join('')}</select></label>`:''}<label class="full">Notes<textarea id="crm-followup-note" maxlength="2000" rows="4">${esc(row.note)}</textarea></label></div><div id="crm-followup-error" role="alert"></div></form></div>`,'<button type="button" class="btn" data-action="close-modal">Close</button><button type="submit" form="crm-followup-form" class="btn primary">Save follow-up</button>');
  $('#crm-followup-form').onsubmit=event=>{event.preventDefault();if(crmModalCurrent(modal))void crmSaveFollowup(modal);};
  if(proposed)$('#crm-followup-error').textContent=followup?'Your previous inputs are retained. The current saved revision is '+followup.revision+'; current title: '+followup.title+'; due: '+crmDate(followup.dueAt)+'; status: '+followup.status+'. Review before saving a new revision.':'Your previous inputs are retained. Review and correct them before submitting a new request.';
}
async function crmSaveFollowup(modal){
  if(!crmModalCurrent(modal)||CRM.pending.has(modal.pendingKey))return;
  try{const values=crmFollowupValues(modal),payload=Object.freeze(modal.followup?{action:'update',requestId:crypto.randomUUID(),id:modal.followup.id,expectedRevision:modal.followup.revision,...values}:{action:'create',requestId:crypto.randomUUID(),module:modal.module,recordId:modal.recordId,kind:values.kind,title:values.title,note:values.note,dueAt:values.dueAt,expectedRevision:0});const pending={key:modal.pendingKey,owner:modal.owner,kind:'followup',payload,phase:'saving',message:'',canRetry:false,module:modal.module,recordId:modal.recordId};CRM.pending.set(pending.key,pending);crmRenderPending(pending);await crmSendRequest(pending);}
  catch(error){if(crmModalCurrent(modal)&&!CRM.pending.has(modal.pendingKey))$('#crm-followup-error').textContent=crmMessage(error);}
}
async function crmQuickStatus(row,status){
  const owner=crmClaim(),key='followup:'+row.id;if(CRM.pending.has(key)){openCrmFollowup(row.module,row.recordId,row);return;}
  const modal={owner,turn:++CRM.modalTurn,type:'followup',module:row.module,recordId:row.recordId,followup:row,pendingKey:key};CRM.modal=modal;
  const payload=Object.freeze({action:'update',requestId:crypto.randomUUID(),id:row.id,expectedRevision:row.revision,status}),pending={key,owner,kind:'followup',payload,phase:'saving',message:'',canRetry:false,module:row.module,recordId:row.recordId};CRM.pending.set(key,pending);crmRenderPending(pending);await crmSendRequest(pending);
}
async function crmSaveSettings(view){
  if(!crmCurrent(view)||CRM.pending.has('settings')||!CRM.settings?.storageReady)return;
  try{const preferences=crmPreferences(crmReadPreferenceInputs());CRM.settingsDraft={...preferences};const payload=Object.freeze({requestId:crypto.randomUUID(),expectedRevision:CRM.settings.revision,preferences:Object.freeze(preferences)}),pending={key:'settings',owner:CRM.owner,kind:'settings',payload,phase:'saving',message:'',canRetry:false};CRM.pending.set('settings',pending);crmRenderPending(pending);await crmSendRequest(pending);}
  catch(error){if(crmCurrent(view)&&!CRM.pending.has('settings'))$('#crm-settings-error').textContent=crmMessage(error);}
}
function crmReceipt(raw,pending){
  if(!raw||raw.ok!==true||raw.requestId!==pending.payload.requestId||typeof raw.duplicate!=='boolean')throw new Error('The saved receipt does not match this exact CRM request.');
  if(pending.kind==='settings'){
    const saved=crmSettings(raw.settings),current=crmSettings(raw.currentSettings);
    if(saved.revision!==pending.payload.expectedRevision+1||current.revision<saved.revision||JSON.stringify(saved.preferences)!==JSON.stringify(pending.payload.preferences))throw new Error('The receipt does not confirm the submitted preferences and revision.');
    return {...raw,settings:saved,currentSettings:current};
  }
  const saved=crmFollowup(raw.followup),current=crmFollowup(raw.currentFollowup),payload=pending.payload;
  if(saved.module!==pending.module||saved.recordId!==pending.recordId||current.id!==saved.id||current.module!==saved.module||current.recordId!==saved.recordId||saved.revision!==payload.expectedRevision+1||current.revision<saved.revision||(payload.id&&saved.id!==payload.id)||['kind','title','note','dueAt','status'].some(key=>Object.hasOwn(payload,key)&&saved[key]!==payload[key])||(payload.action==='create'&&saved.status!=='open'))throw new Error('The receipt does not confirm this follow-up, its fields and revision.');
  return {...raw,followup:saved,currentFollowup:current};
}
function crmApplyReceipt(raw,pending){
  if(!crmOwned(pending))return;
  const receipt=crmReceipt(raw,pending);CRM.pending.delete(pending.key);CRM.rejected.delete(pending.key);
  if(pending.kind==='settings'){
    CRM.settings=receipt.currentSettings;CRM.settingsDraft={...CRM.settings.preferences};CRM.settingsNotice=receipt.currentSettings.revision>receipt.settings.revision?'Your original preferences update was verified. A later saved revision is now current and is shown here.':receipt.duplicate?'Your original saved preferences were verified. No second update was created.':'Your personal communication preferences were saved and verified.';
    if(CRM.view?.name==='settings')crmRenderSettings(CRM.view);return;
  }
  const modal=CRM.modal;
  if(modal?.pendingKey===pending.key&&crmModalCurrent(modal)){
    const current=receipt.currentFollowup,notice=current.revision>receipt.followup.revision?'Your saved update was verified. A later revision is now current.':receipt.duplicate?'The original saved follow-up was verified. No duplicate task was created.':'Follow-up saved and verified.';
    showModal('Follow-up saved',`<div id="crm-modal-workspace">${crmAlert(notice)}<h3 class="crm-saved-title">${esc(current.title)}</h3><p class="crm-small">${esc(crmDate(current.dueAt))} · ${esc(current.kind)} · ${esc(current.status)} · Revision ${current.revision}</p>${current.note?`<p class="crm-preserve">${esc(current.note)}</p>`:''}<p class="crm-small">This is an internal follow-up. No customer call or email was sent.</p></div>`,'<button type="button" class="btn primary" data-action="close-modal">Done</button>');
  }
  const view=CRM.view;if(view?.name==='home'&&crmCurrent(view))void renderCrmWorkspace({view:'home',params:view.params,requestId:view.requestId});
}
async function crmSendRequest(pending){
  try{const receipt=await api(pending.kind==='settings'?'/api/crm/settings':'/api/crm/followups',{method:'POST',body:pending.payload});crmApplyReceipt(receipt,pending);}
  catch(error){
    if(crmDeny(error,pending.owner)||!crmOwned(pending))return;
    pending.phase='uncertain';pending.canRetry=false;pending.rejected=[400,404,409].includes(error?.status);pending.message=crmMessage(error)+(pending.rejected?' Your entered values are retained. Review the latest state before submitting a corrected request.':' Check the saved result before sending another request.');crmRenderPending(pending);
  }
}
async function crmCheckRequest(pending){
  if(!crmOwned(pending)||['saving','checking'].includes(pending.phase))return;
  pending.phase='checking';pending.message='';pending.canRetry=false;crmRenderPending(pending);
  try{const receipt=await api('/api/crm/requests/'+encodeURIComponent(pending.payload.requestId));crmApplyReceipt(receipt,pending);}
  catch(error){if(crmDeny(error,pending.owner)||!crmOwned(pending))return;pending.phase='uncertain';pending.canRetry=error?.status===404;pending.message=error?.status===404?'No saved receipt was found. The exact fields and request reference are retained. Check again or explicitly retry the same request.':crmMessage(error);crmRenderPending(pending);}
}
async function crmRetryRequest(pending){if(!crmOwned(pending)||!pending.canRetry||['saving','checking'].includes(pending.phase))return;pending.phase='saving';pending.message='';pending.canRetry=false;crmRenderPending(pending);await crmSendRequest(pending);}
async function crmReviewRejected(pending){
  if(!crmOwned(pending)||!pending.rejected||['saving','checking'].includes(pending.phase))return;
  if(pending.kind==='settings'){
    pending.phase='checking';crmRenderPending(pending);
    try{const current=crmSettings(await api('/api/crm/settings'));if(!crmOwned(pending))return;CRM.pending.delete(pending.key);CRM.settings=current;CRM.settingsDraft={...pending.payload.preferences};CRM.settingsNotice='The latest saved revision '+current.revision+' has been loaded. Your previous inputs are retained below. Compare and review them before choosing Save preferences.';if(CRM.view?.name==='settings')crmRenderSettings(CRM.view);}
    catch(error){if(crmDeny(error,pending.owner)||!crmOwned(pending))return;pending.phase='uncertain';pending.message=crmMessage(error);crmRenderPending(pending);}return;
  }
  CRM.rejected.set(pending.key,{...pending.payload});CRM.pending.delete(pending.key);
  if(pending.payload.action==='create'){await handleCrmRecordAction('followup',pending.module,pending.recordId);return;}
  closeModal();navigate(crmRoute('home',{status:'all',period:'all',page:1}));toast('Open the current follow-up to review its latest revision. Your previous inputs are retained for that task.');
}

function crmPhone(value){const phone=String(value||'').trim().replace(/[\s().-]/g,'');if(!/^\+[1-9]\d{7,14}$/.test(phone))throw new Error('Enter a full international phone number with + and country code, such as +15551234567.');return phone;}
function crmDialerLink(value){return CRM_LINKS.justcallDialer+'?numbers='+encodeURIComponent(crmPhone(value));}
function crmEmailAddress(value){const email=String(value||'').trim();if(email.length>254||!/^[^\s@,;<>\r\n]+@[^\s@,;<>\r\n]+\.[^\s@,;<>\r\n]+$/.test(email))throw new Error('Enter one valid recipient email address.');return email;}
function crmEmailValues(raw){const to=crmEmailAddress(raw.to),subject=String(raw.subject||'').trim(),body=String(raw.body||'');if(!subject||subject.length>200||/[\r\n]/.test(subject))throw new Error('Enter a single-line subject containing 1–200 characters.');if(!crmText(body,12000,1)||!body.trim())throw new Error('Enter an email message containing up to 12,000 characters.');return {to,subject,body};}
function crmMailto(raw){const draft=crmEmailValues(raw),url='mailto:'+encodeURIComponent(draft.to)+'?subject='+encodeURIComponent(draft.subject)+'&body='+encodeURIComponent(draft.body);if(url.length>1800)throw new Error('This email is too long for a reliable email-app link. Copy the subject and message into your email app.');return url;}
async function crmCopy(modal,text,label){if(!crmModalCurrent(modal))return;try{await navigator.clipboard.writeText(text);if(crmModalCurrent(modal))toast(label+' copied.');}catch{if(crmModalCurrent(modal))toast('Copy is unavailable. Select and copy the visible text directly.',true);}}
async function handleCrmRecordAction(action,module,recordId){
  if(!['call','email','followup','log','activity'].includes(action)||!['leads','orders'].includes(module)||!crmRecordId(recordId)||!crmAllowed())return;
  if(action==='log'||action==='activity'){await openCrmActivity(module,recordId,action==='log'?'call':'tags');return;}
  const owner=crmClaim(),modal={owner,turn:++CRM.modalTurn,type:'loading',module,recordId};CRM.modal=modal;
  showModal('Open customer action','<div id="crm-modal-workspace" class="loading"><span class="spinner"></span>Checking the current record and your preferences…</div>','<button type="button" class="btn" data-action="close-modal">Close</button>');
  const results=await Promise.allSettled([api('/api/records/'+module+'/'+encodeURIComponent(recordId)),api('/api/crm/settings')]);
  if(!crmModalCurrent(modal))return;
  try{
    if(results[0].status==='rejected')throw results[0].reason;
    const row=results[0].value?.record;if(!row||row.id!==recordId)throw new Error('This exact customer record could not be verified.');
    if(crmLimited()&&row.workflow_assigned_to!==S.user.id)throw Object.assign(new Error('This record is no longer assigned to your account.'),{status:403});
    let preferences={...CRM_PREF_DEFAULTS},settingsNotice='';
    if(results[1].status==='fulfilled'){const settings=crmSettings(results[1].value);CRM.settings=settings;preferences=settings.preferences;}
    else{if([401,403].includes(results[1].reason?.status))throw results[1].reason;settingsNotice='Saved preferences could not be loaded. This local draft uses the device email app and no saved signature.';}
    if(action==='followup'){openCrmFollowup(module,recordId);return;}
    modal.type=action;modal.record={id:row.id,module,name:crmRecordName(row,module),phone:String(row.phone||''),email:String(row.email||'')};modal.preferences=preferences;modal.notice=settingsNotice;
    if(action==='call'){modal.phone=modal.record.phone;modal.preview=false;modal.error='';crmRenderCall(modal);}
    else{modal.draft={to:modal.record.email,subject:module==='orders'?'Your AUAPW order':'Your AUAPW parts request',body:preferences.signature?'\n\n'+preferences.signature:''};modal.preview=false;modal.error='';crmRenderEmail(modal);}
  }catch(error){if(crmDeny(error,owner)||!crmModalCurrent(modal))return;showModal('Customer action unavailable','<div id="crm-modal-workspace">'+crmAlert(crmMessage(error),true)+'</div>','<button type="button" class="btn" data-action="close-modal">Close</button>');}
}
function crmRenderCall(modal){
  if(!crmModalCurrent(modal))return;
  let preview='';if(modal.preview){try{const link=crmDialerLink(modal.phone);preview=`<div class="crm-communication-preview"><h3>Check the number</h3><strong class="crm-phone-preview">${esc(crmPhone(modal.phone))}</strong><p class="crm-small">This opens the official JustCall dialer. Review the number and choose Call there. No call is started by this portal.</p><a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open JustCall dialer ${icon('arrow')}</a></div>`;}catch(error){modal.error=error.message;}}
  showModal('Call · '+modal.record.name,`<div id="crm-modal-workspace">${modal.notice?crmAlert(modal.notice):''}<p class="crm-small">Use the full international phone number. The saved record itself is not changed by this local entry.</p><label>Phone number<input id="crm-call-phone" type="tel" maxlength="30" value="${esc(modal.phone)}" placeholder="+15551234567" autocomplete="off"></label>${modal.preferences.justcallEmail?`<p class="crm-small">Saved JustCall account reference: ${esc(modal.preferences.justcallEmail)}</p>`:''}${modal.preferences.justcallLine?`<p class="crm-small">Preferred line reference: ${esc(modal.preferences.justcallLine)}</p>`:''}${modal.error?crmAlert(modal.error,true):''}${preview}</div>`,'<button type="button" class="btn" data-action="close-modal">Close</button><button type="button" class="btn" id="crm-copy-phone">Copy number</button><button type="button" class="btn primary" id="crm-preview-call">Review call number</button>');
  $('#crm-call-phone').oninput=event=>{if(crmModalCurrent(modal)){modal.phone=event.target.value;modal.preview=false;const panel=$('#crm-modal-workspace .crm-communication-preview');if(panel)panel.remove();}};
  $('#crm-preview-call').onclick=()=>{if(!crmModalCurrent(modal))return;modal.phone=$('#crm-call-phone').value;try{crmPhone(modal.phone);modal.error='';modal.preview=true;}catch(error){modal.error=error.message;modal.preview=false;}crmRenderCall(modal);};
  $('#crm-copy-phone').onclick=()=>{if(!crmModalCurrent(modal))return;try{void crmCopy(modal,crmPhone($('#crm-call-phone').value),'Phone number');}catch(error){modal.error=error.message;crmRenderCall(modal);}};
}
function crmEmailPreview(modal){
  const draft=crmEmailValues(modal.draft),client=modal.preferences.emailClient;
  let action,notice='';
  if(client==='system'){try{action=`<a class="btn primary" href="${esc(crmMailto(draft))}">Open email app ${icon('arrow')}</a>`;}catch(error){notice=crmAlert(error.message);action='';}}
  else action=`<a class="btn primary" href="${client==='gmail'?CRM_LINKS.gmailInbox:CRM_LINKS.outlookInbox}" target="_blank" rel="noopener noreferrer">Open ${client==='gmail'?'Gmail':'Outlook'} inbox ${icon('arrow')}</a>`;
  return `<section class="crm-communication-preview"><h3>Review your email</h3><dl><dt>To</dt><dd>${esc(draft.to)}</dd><dt>Subject</dt><dd>${esc(draft.subject)}</dd></dl><div class="crm-email-text crm-preserve">${esc(draft.body)}</div>${notice}<p class="crm-small">${client==='system'?'Your email app opens a draft. Review it there and choose Send yourself.':'Copy the subject and message, open your inbox, and paste them into a new email. Choose Send yourself.'} No email has been sent by this portal.</p>${action}</section>`;
}
function crmRenderEmail(modal){
  if(!crmModalCurrent(modal))return;
  let preview='';if(modal.preview){try{preview=crmEmailPreview(modal);}catch(error){modal.error=error.message;modal.preview=false;}}
  const draft=modal.draft;
  showModal('Email · '+modal.record.name,`<div id="crm-modal-workspace">${modal.notice?crmAlert(modal.notice):''}<p class="crm-small">Review and edit this local draft. Your saved signature is included when available. This draft is not posted to a customer or a provider.</p><div class="stack"><label>Recipient<input id="crm-draft-to" type="email" maxlength="254" autocomplete="off" value="${esc(draft.to)}"></label><label>Subject<input id="crm-draft-subject" maxlength="200" value="${esc(draft.subject)}"></label><label>Message<textarea id="crm-draft-body" maxlength="12000" rows="9">${esc(draft.body)}</textarea></label></div><div class="crm-draft-actions"><button type="button" class="btn small" id="crm-copy-subject">${icon('copy')}Copy subject</button><button type="button" class="btn small" id="crm-copy-body">${icon('copy')}Copy message</button><button type="button" class="btn small" id="crm-email-assistant">${icon('ai')}Open email assistant</button></div>${modal.error?crmAlert(modal.error,true):''}${preview}</div>`,'<button type="button" class="btn" data-action="close-modal">Close</button><button type="button" class="btn primary" id="crm-preview-email">Review email</button>');
  const capture=()=>{if(!crmModalCurrent(modal))return false;modal.draft={to:$('#crm-draft-to').value,subject:$('#crm-draft-subject').value,body:$('#crm-draft-body').value};return true;};
  for(const id of ['to','subject','body'])$('#crm-draft-'+id).oninput=()=>{if(capture()){modal.preview=false;const panel=$('#crm-modal-workspace .crm-communication-preview');if(panel)panel.remove();}};
  $('#crm-preview-email').onclick=()=>{if(!capture())return;try{crmEmailValues(modal.draft);modal.error='';modal.preview=true;}catch(error){modal.error=error.message;modal.preview=false;}crmRenderEmail(modal);};
  $('#crm-copy-subject').onclick=()=>{if(capture())void crmCopy(modal,modal.draft.subject,'Subject');};$('#crm-copy-body').onclick=()=>{if(capture())void crmCopy(modal,modal.draft.body,'Message');};
  $('#crm-email-assistant').onclick=()=>{if(!crmModalCurrent(modal))return;closeModal();navigate('assistant/chat?mode=email');};
}

/* Record activity: tags, call outcomes, callbacks, snooze/reschedule and their history.
 * Every save is an internal record with an idempotent request reference; nothing contacts the customer. */
const CRM_DISPOSITIONS=Object.freeze([['answered','Answered'],['voicemail','Left voicemail'],['no_answer','No answer'],['callback','Callback requested'],['interested','Interested'],['quote','Quote'],['not_interested','Not interested'],['wrong_number','Wrong number'],['closed','Closed']]);
const CRM_PRESETS=Object.freeze([['m15','In 15 minutes'],['m30','In 30 minutes'],['m60','In 1 hour'],['m120','In 2 hours'],['tomorrow','Tomorrow 10:00'],['custom','Custom date & time']]);
const CRM_HISTORY_LABELS=Object.freeze({created:'Created',updated:'Edited',snoozed:'Snoozed',rescheduled:'Rescheduled',completed:'Completed',cancelled:'Cancelled',reopened:'Reopened'});
function crmZones(){let device='';try{device=Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch{}return [...new Set(['Asia/Kolkata',device,'America/New_York','America/Chicago','America/Denver','America/Los_Angeles','UTC'].filter(zone=>typeof zone==='string'&&/^(?:UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(zone)))];}
function crmZoneDate(value,zone){if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))return 'Date unavailable';try{return new Intl.DateTimeFormat('en-US',{timeZone:zone,month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(value));}catch{return crmDate(value);}}
function crmDueLabel(value,zone){return zone&&zone!=='Asia/Kolkata'?crmZoneDate(value,zone)+' · '+crmDate(value):crmDate(value);}
function crmScheduleMarkup(prefix,draft,{optional=false,allowCustom=true}={}){
  const presets=CRM_PRESETS.filter(([key])=>allowCustom||key!=='custom'),zone=draft.timezone||'Asia/Kolkata';
  return `<div class="crm-schedule" data-crm-schedule="${prefix}"><label>${optional?'Callback':'When'}<select id="${prefix}-preset">${optional?`<option value="" ${!draft.preset?'selected':''}>No callback</option>`:''}${presets.map(([key,label])=>`<option value="${key}" ${draft.preset===key?'selected':''}>${label}</option>`).join('')}</select></label><label>Timezone<select id="${prefix}-zone">${crmZones().map(value=>`<option value="${esc(value)}" ${zone===value?'selected':''}>${esc(value.replaceAll('_',' '))}</option>`).join('')}</select></label>${allowCustom?`<label>Custom local time<input id="${prefix}-local" type="datetime-local" value="${esc(draft.localDateTime||'')}"><span class="label-help">Used only with “Custom date &amp; time”, in the timezone selected here.</span></label>`:''}</div>`;
}
function crmReadSchedule(prefix,{allowCustom=true}={}){
  const preset=$('#'+prefix+'-preset')?.value||'',timezone=$('#'+prefix+'-zone')?.value||'',localDateTime=allowCustom?($('#'+prefix+'-local')?.value||''):'';
  if(!preset)return null;
  if(!CRM_PRESETS.some(([key])=>key===preset)||(!allowCustom&&preset==='custom'))throw new Error('Choose a supported time.');
  if(!crmZones().includes(timezone))throw new Error('Choose a timezone.');
  if(preset!=='custom')return {preset,timezone};
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(localDateTime))throw new Error('Choose the custom local date and time.');
  return {preset,timezone,localDateTime};
}
function crmActivityData(raw,module,recordId){
  const list=(value,max)=>Array.isArray(value)&&value.length<=max;
  if(!raw||raw.ok!==true||raw.module!==module||raw.recordId!==recordId||!list(raw.tags,200)||!list(raw.catalog,200)||!list(raw.calls,50)||!list(raw.followups,50)||!list(raw.followupHistory,100)||!list(raw.tagHistory,50))throw new Error('The record activity could not be verified.');
  const tag=row=>{if(!row||!CRM_UUID.test(row.id)||!crmText(row.label,40,1))throw new Error('A tag could not be verified.');return {id:row.id,label:row.label};};
  const dated=row=>typeof row?.createdAt==='string'&&Number.isFinite(Date.parse(row.createdAt));
  if(raw.calls.some(row=>!dated(row)||!CRM_DISPOSITIONS.some(([key])=>key===row.disposition)||!crmText(row.note,4000))||raw.followupHistory.some(row=>!dated(row)||!Object.hasOwn(CRM_HISTORY_LABELS,row.action)||!Number.isFinite(Date.parse(row.toDueAt)))||raw.tagHistory.some(row=>!dated(row)||!['added','removed'].includes(row.action)||!crmText(row.label,40,1)))throw new Error('The record history could not be verified.');
  return {...raw,tags:raw.tags.map(tag),catalog:raw.catalog.map(tag),followups:raw.followups.map(crmFollowup),justcall:crmJustcallData(raw.justcall)};
}
function crmJustcallData(raw){
  if(raw===undefined)return {configured:false,available:false,calls:[],lastSyncedAt:null};
  const dated=value=>value===null||typeof value==='string'&&Number.isFinite(Date.parse(value)),optional=(value,max)=>value===null||crmText(value,max);
  if(!raw||typeof raw.configured!=='boolean'||typeof raw.available!=='boolean'||!Array.isArray(raw.calls)||raw.calls.length>50||!dated(raw.lastSyncedAt)||raw.calls.some(row=>!row||!/^[1-9][0-9]{0,19}$/.test(String(row.id))||!/^[1-9][0-9]{10,14}$/.test(String(row.contactNumber))||!dated(row.calledAt)||!(row.durationSeconds===null||Number.isSafeInteger(row.durationSeconds)&&row.durationSeconds>=0)||!optional(row.direction,20)||!optional(row.callType,80)||!optional(row.disposition,200)||!optional(row.agentName,120)))throw new Error('The JustCall call history could not be verified.');
  return {configured:raw.configured,available:raw.available,lastSyncedAt:raw.lastSyncedAt,calls:raw.calls.map(row=>({id:String(row.id),contactNumber:String(row.contactNumber),calledAt:row.calledAt,durationSeconds:row.durationSeconds,direction:row.direction,callType:row.callType,disposition:row.disposition,agentName:row.agentName}))};
}
function crmJustcallDuration(seconds){if(!Number.isSafeInteger(seconds))return '';const minutes=Math.floor(seconds/60);return minutes?`${minutes} min ${seconds%60} s`:`${seconds} s`;}
function crmJustcallMarkup(modal){
  const data=modal.data.justcall,busy=!!modal.pending||!!modal.syncing,label=modal.module==='leads'?'lead':'order';
  const state=!data.configured?'<p class="crm-small">JustCall is not connected. An administrator adds the JUSTCALL_API_KEY and JUSTCALL_API_SECRET secrets to this Worker to sync call history.</p>':!data.available?'<p class="crm-small">JustCall call storage is not set up yet. Apply crm-justcall-schema.sql to the OPS database.</p>':'';
  const list=data.calls.length?`<ul class="crm-justcall-calls" aria-label="JustCall calls">${data.calls.map(row=>`<li><strong>${esc([row.direction?row.direction[0].toUpperCase()+row.direction.slice(1):'Call',row.callType||row.disposition].filter(Boolean).join(' · '))}</strong><span class="crm-small">${esc([row.calledAt?crmDate(row.calledAt):'Time not given',crmJustcallDuration(row.durationSeconds),row.agentName||''].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>`:data.available&&data.configured?`<p class="crm-small">No JustCall calls saved for this ${label}. Sync to look up calls to and from its phone number.</p>`:'';
  return `<section class="crm-panel"><div class="crm-panel-heading"><h3>JustCall calls</h3>${data.lastSyncedAt?`<span class="crm-small">Last synced ${esc(crmDate(data.lastSyncedAt))}</span>`:''}</div><p class="crm-small">Sync reads this ${label}'s calls from JustCall (it keeps about three months). Nothing is dialled and no notes or recordings are copied.</p>${state}${list}<button type="button" class="btn" id="crm-justcall-sync" ${busy||!data.configured||!data.available?'disabled':''}>${modal.syncing?'Syncing…':'Sync JustCall calls'}</button></section>`;
}
async function crmJustcallSync(modal){
  if(!crmModalCurrent(modal)||modal.pending||modal.syncing)return;
  crmCaptureActivity(modal);modal.syncing=true;modal.error='';modal.notice='';crmRenderActivity(modal);
  const label=modal.module==='leads'?'lead':'order';
  try{
    const raw=await api('/api/crm/justcall',{method:'POST',body:{module:modal.module,recordId:modal.recordId}});
    if(!raw||raw.ok!==true||raw.module!==modal.module||raw.recordId!==modal.recordId||!Number.isSafeInteger(raw.saved)||!Number.isSafeInteger(raw.added)||typeof raw.complete!=='boolean')throw new Error('The JustCall sync result could not be verified.');
    const justcall=crmJustcallData(raw.justcall);
    if(!crmModalCurrent(modal))return;
    modal.data={...modal.data,justcall};
    modal.notice=`${raw.saved} JustCall call${raw.saved===1?'':'s'} matched this ${label} (${raw.added} new).${raw.complete?'':' Only the newest 200 calls for this number were checked.'} Nothing was dialled.`;
  }catch(error){
    if(crmDeny(error,modal.owner)||!crmModalCurrent(modal))return;
    modal.error=crmMessage(error);
  }finally{modal.syncing=false;}
  if(crmModalCurrent(modal))crmRenderActivity(modal);
}
async function openCrmActivity(module,recordId,focus='tags'){
  const owner=crmClaim();if(!owner||!crmAllowed()||!['leads','orders'].includes(module)||!crmRecordId(recordId))return;
  const modal={owner,turn:++CRM.modalTurn,type:'activity',module,recordId,focus,data:null,pending:null,notice:'',error:'',draft:{tag:'',disposition:'answered',note:'',callback:{preset:'',timezone:'Asia/Kolkata',localDateTime:''},reschedule:{}}};CRM.modal=modal;
  showModal('Record activity','<div id="crm-modal-workspace" class="loading"><span class="spinner"></span>Loading tags, calls and follow-ups…</div>','<button type="button" class="btn" data-action="close-modal">Close</button>');
  await crmLoadActivity(modal);
}
async function crmLoadActivity(modal){
  try{const data=crmActivityData(await api('/api/crm/records/'+modal.module+'/'+encodeURIComponent(modal.recordId)),modal.module,modal.recordId);if(!crmModalCurrent(modal))return;modal.data=data;crmRenderActivity(modal);}
  catch(error){if(crmDeny(error,modal.owner)||!crmModalCurrent(modal))return;showModal('Record activity unavailable','<div id="crm-modal-workspace">'+crmAlert(crmMessage(error),true)+'</div>','<button type="button" class="btn" data-action="close-modal">Close</button><button type="button" class="btn primary" id="crm-activity-retry">Retry</button>');$('#crm-activity-retry').onclick=()=>{if(crmModalCurrent(modal))void crmLoadActivity(modal);};}
}
function crmActivityTimeline(data){
  const items=[...data.calls.map(row=>({at:row.createdAt,text:`Call · ${(CRM_DISPOSITIONS.find(([key])=>key===row.disposition)||[,row.disposition])[1]}`,detail:row.note,who:row.actorName})),
    ...data.followupHistory.map(row=>({at:row.createdAt,text:`Follow-up ${CRM_HISTORY_LABELS[row.action].toLowerCase()} · due ${crmDueLabel(row.toDueAt,row.timezone)}`,detail:row.fromDueAt&&row.fromDueAt!==row.toDueAt?'Previously due '+crmDate(row.fromDueAt):'',who:row.actorName})),
    ...data.tagHistory.map(row=>({at:row.createdAt,text:`Tag ${row.action} · ${row.label}`,detail:'',who:row.actorName})),
    ...(data.justcall?.calls||[]).filter(row=>row.calledAt).map(row=>({at:row.calledAt,text:`JustCall call · ${[row.direction,row.callType||row.disposition].filter(Boolean).join(' · ')||'call'}`,detail:crmJustcallDuration(row.durationSeconds),who:row.agentName||'JustCall'}))].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,60);
  return items.length?`<ol class="crm-timeline">${items.map(item=>`<li><span class="crm-small">${esc(crmDate(item.at))} · ${esc(String(item.who||'Staff member'))}</span><strong>${esc(item.text)}</strong>${item.detail?`<p class="crm-preserve">${esc(item.detail)}</p>`:''}</li>`).join('')}</ol>`:'<p class="crm-small">No calls, tag changes or follow-up changes recorded yet.</p>';
}
function crmActivityFollowup(row,modal){
  const draft=modal.draft.reschedule[row.id]||{preset:'m15',timezone:'Asia/Kolkata',localDateTime:''},busy=!!modal.pending;
  const controls=row.status==='open'?`<div class="crm-activity-move">${crmScheduleMarkup('crm-move-'+row.id,draft)}<div class="crm-draft-actions"><button type="button" class="btn small" data-crm-move="snooze" data-crm-followup="${row.id}" ${busy?'disabled':''}>Snooze</button><button type="button" class="btn small" data-crm-move="reschedule" data-crm-followup="${row.id}" ${busy?'disabled':''}>Reschedule</button><button type="button" class="btn small" data-crm-status="completed" data-crm-followup="${row.id}" ${busy?'disabled':''}>Complete</button><button type="button" class="btn small" data-crm-status="cancelled" data-crm-followup="${row.id}" ${busy?'disabled':''}>Cancel</button></div><p class="crm-small">Snooze uses the minute presets or tomorrow. Reschedule also accepts a custom local time.</p></div>`:`<button type="button" class="btn small" data-crm-status="open" data-crm-followup="${row.id}" ${busy?'disabled':''}>Reopen</button>`;
  return `<article class="crm-followup ${row.overdue?'is-overdue':''}"><div class="crm-followup-main"><div class="crm-followup-title"><strong>${esc(row.title)}</strong><span class="badge ${row.overdue?'warn':''}">${row.overdue?'Overdue':esc(row.status)}</span></div><p>Due ${esc(crmDate(row.dueAt))} · ${esc(row.kind)} · Revision ${row.revision}</p>${row.note?`<p class="crm-followup-note">${esc(row.note)}</p>`:''}${controls}</div></article>`;
}
function crmRenderActivity(modal){
  if(!crmModalCurrent(modal)||!modal.data)return;
  const data=modal.data,draft=modal.draft,busy=!!modal.pending,label=modal.module==='leads'?'lead':'order',available=data.catalog.filter(tag=>!data.tags.some(applied=>applied.id===tag.id));
  const pending=modal.pending?.phase==='uncertain'?`<div class="crm-notice is-error" role="alert">${esc(modal.pending.message)}<div class="crm-draft-actions"><button type="button" class="btn small" id="crm-activity-check">Check saved result</button>${modal.pending.canRetry?'<button type="button" class="btn small" id="crm-activity-resend">Send the same request again</button>':''}<button type="button" class="btn small" id="crm-activity-discard">Discard and reload</button></div></div>`:modal.pending?'<div class="loading"><span class="spinner"></span>Saving and verifying…</div>':'';
  const body=`<div id="crm-modal-workspace" class="crm-activity"><p class="crm-small">Linked ${label}: <span class="mono">${esc(modal.recordId)}</span>. Everything here is internal. No call, text or email is sent to the customer.</p>${modal.notice?crmAlert(modal.notice):''}${modal.error?crmAlert(modal.error,true):''}${pending}
  <section class="crm-panel"><h3>Tags</h3><div class="crm-tags">${data.tags.length?data.tags.map(tag=>`<span class="crm-tag">${esc(tag.label)}<button type="button" class="icon-btn" aria-label="Remove tag ${esc(tag.label)}" data-crm-tag-remove="${tag.id}" ${busy?'disabled':''}>×</button></span>`).join(''):'<span class="crm-small">No tags yet.</span>'}</div><form id="crm-tag-form" class="crm-filters"><label>Add a tag<input id="crm-tag-input" list="crm-tag-options" maxlength="40" value="${esc(draft.tag)}" placeholder="Choose or type a new tag"></label><datalist id="crm-tag-options">${available.map(tag=>`<option value="${esc(tag.label)}"></option>`).join('')}</datalist><button type="submit" class="btn" ${busy?'disabled':''}>Add tag</button></form></section>
  ${crmJustcallMarkup(modal)}
  <section class="crm-panel"><h3>Log a call</h3><form id="crm-call-form" class="stack"><div class="form-grid"><label>Outcome<select id="crm-call-disposition">${CRM_DISPOSITIONS.map(([key,text])=>`<option value="${key}" ${draft.disposition===key?'selected':''}>${text}</option>`).join('')}</select></label><label class="full">Conversation notes<textarea id="crm-call-note" maxlength="4000" rows="3">${esc(draft.note)}</textarea></label></div>${crmScheduleMarkup('crm-call-callback',draft.callback,{optional:true})}<p class="crm-small">“Callback requested” needs a callback time. Any other outcome can also schedule one. Times are saved in UTC and shown in India time.</p><button type="submit" class="btn primary" ${busy?'disabled':''}>Save call outcome</button></form></section>
  <section class="crm-panel"><h3>Follow-ups and callbacks</h3>${data.followups.length?`<div class="crm-followups">${data.followups.map(row=>crmActivityFollowup(row,modal)).join('')}</div>`:'<p class="crm-small">No follow-ups on this record.</p>'}</section>
  <section class="crm-panel"><h3>History</h3>${crmActivityTimeline(data)}</section></div>`;
  showModal('Record activity',body,'<button type="button" class="btn" data-action="close-modal">Close</button>');
  crmBindActivity(modal);
  const focus={call:'#crm-call-disposition',tags:'#crm-tag-input'}[modal.focus];modal.focus=null;if(focus)$(focus)?.focus?.();
}
function crmCaptureActivity(modal){
  if(!crmModalCurrent(modal)||!modal.data)return;
  const draft=modal.draft;draft.tag=$('#crm-tag-input')?.value??draft.tag;draft.disposition=$('#crm-call-disposition')?.value||draft.disposition;draft.note=$('#crm-call-note')?.value??draft.note;
  draft.callback={preset:$('#crm-call-callback-preset')?.value??draft.callback.preset,timezone:$('#crm-call-callback-zone')?.value||draft.callback.timezone,localDateTime:$('#crm-call-callback-local')?.value??draft.callback.localDateTime};
  for(const row of modal.data.followups)if(row.status==='open'&&$('#crm-move-'+row.id+'-preset'))draft.reschedule[row.id]={preset:$('#crm-move-'+row.id+'-preset').value,timezone:$('#crm-move-'+row.id+'-zone').value,localDateTime:$('#crm-move-'+row.id+'-local')?.value||''};
}
function crmBindActivity(modal){
  const workspace=$('#crm-modal-workspace');if(!workspace)return;
  workspace.oninput=()=>crmCaptureActivity(modal);
  if($('#crm-justcall-sync'))$('#crm-justcall-sync').onclick=()=>void crmJustcallSync(modal);
  $('#crm-tag-form').onsubmit=event=>{event.preventDefault();crmCaptureActivity(modal);const label=modal.draft.tag.trim().replace(/\s+/g,' ');if(!crmText(label,40,1)){crmActivityError(modal,'Enter a tag name of 1–40 characters.');return;}void crmActivitySend(modal,{action:'tag_add',module:modal.module,recordId:modal.recordId,label},()=>{modal.draft.tag='';return 'Tag added.';});};
  $('#crm-call-form').onsubmit=event=>{event.preventDefault();crmCaptureActivity(modal);try{const callback=crmReadSchedule('crm-call-callback'),draft=modal.draft;if(draft.disposition==='callback'&&!callback)throw new Error('Choose when to call back.');if(!crmText(draft.note.trim(),4000))throw new Error('Conversation notes can be up to 4,000 characters.');void crmActivitySend(modal,{action:'call_log',module:modal.module,recordId:modal.recordId,disposition:draft.disposition,note:draft.note.trim(),...(callback?{callback}:{})},receipt=>{modal.draft.note='';modal.draft.callback={...modal.draft.callback,preset:'',localDateTime:''};return receipt.callback?'Call outcome saved. Callback scheduled for '+crmDueLabel(receipt.callback.dueAt,receipt.schedule?.timezone)+'.':'Call outcome saved.';});}catch(error){crmActivityError(modal,crmMessage(error));}};
  workspace.onclick=event=>{
    if(!crmModalCurrent(modal)||modal.pending&&modal.pending.phase!=='uncertain')return;
    const remove=event.target.closest?.('[data-crm-tag-remove]');
    if(remove){crmCaptureActivity(modal);const tag=modal.data.tags.find(item=>item.id===remove.dataset.crmTagRemove);if(tag)void crmActivitySend(modal,{action:'tag_remove',module:modal.module,recordId:modal.recordId,tagId:tag.id},()=>'Tag removed: '+tag.label+'.');return;}
    const move=event.target.closest?.('[data-crm-move]'),status=event.target.closest?.('[data-crm-status]'),button=move||status;if(!button)return;
    const row=modal.data.followups.find(item=>item.id===button.dataset.crmFollowup);if(!row)return;crmCaptureActivity(modal);
    if(status){void crmActivitySend(modal,{action:'update',id:row.id,expectedRevision:row.revision,status:status.dataset.crmStatus},()=>'Follow-up '+(status.dataset.crmStatus==='open'?'reopened':status.dataset.crmStatus)+'.','/api/crm/followups');return;}
    try{const snooze=move.dataset.crmMove==='snooze',schedule=crmReadSchedule('crm-move-'+row.id);if(!schedule)throw new Error('Choose when the follow-up is due.');if(snooze&&schedule.preset==='custom')throw new Error('Snooze uses the minute presets or tomorrow. Use Reschedule for a custom time.');void crmActivitySend(modal,{action:snooze?'followup_snooze':'followup_reschedule',id:row.id,expectedRevision:row.revision,schedule},receipt=>'Follow-up '+(snooze?'snoozed':'rescheduled')+' to '+crmDueLabel(receipt.followup.dueAt,receipt.schedule?.timezone)+'.');}catch(error){crmActivityError(modal,crmMessage(error));}
  };
  const pending=modal.pending;if(pending?.phase!=='uncertain')return;
  $('#crm-activity-check').onclick=()=>void crmActivityCheck(modal);
  if($('#crm-activity-resend'))$('#crm-activity-resend').onclick=()=>{if(crmModalCurrent(modal)&&modal.pending===pending&&pending.canRetry)void crmActivityDeliver(modal,pending);};
  $('#crm-activity-discard').onclick=()=>{if(!crmModalCurrent(modal)||modal.pending!==pending)return;modal.pending=null;modal.error='';void crmLoadActivity(modal);};
}
function crmActivityError(modal,message){if(!crmModalCurrent(modal))return;modal.error=message;modal.notice='';crmRenderActivity(modal);}
function crmActivityReceipt(raw,pending){
  const payload=pending.payload;
  if(!raw||raw.ok!==true||raw.requestId!==payload.requestId||typeof raw.duplicate!=='boolean')throw new Error('The saved receipt does not match this exact request.');
  if(pending.endpoint==='/api/crm/followups'){const saved=crmFollowup(raw.followup);if(saved.id!==payload.id||saved.revision!==payload.expectedRevision+1||saved.status!==payload.status)throw new Error('The receipt does not confirm this follow-up status.');return raw;}
  if(raw.action!==payload.action||(payload.module&&(raw.module!==payload.module||raw.recordId!==payload.recordId)))throw new Error('The receipt does not confirm this record activity.');
  if(payload.action==='call_log'&&(raw.call?.disposition!==payload.disposition||!!raw.callback!==!!payload.callback||(raw.callback&&crmFollowup(raw.callback).id!==raw.call.callbackId)))throw new Error('The receipt does not confirm this call outcome.');
  if(payload.action.startsWith('followup_')){const saved=crmFollowup(raw.followup);if(saved.id!==payload.id||saved.revision!==payload.expectedRevision+1)throw new Error('The receipt does not confirm this follow-up change.');}
  return raw;
}
async function crmActivitySend(modal,body,describe,endpoint='/api/crm/activity'){
  if(!crmModalCurrent(modal)||modal.pending)return;
  const pending={payload:Object.freeze({...body,requestId:crypto.randomUUID()}),endpoint,describe,phase:'saving',message:'',canRetry:false};
  modal.pending=pending;modal.error='';modal.notice='';crmRenderActivity(modal);await crmActivityDeliver(modal,pending);
}
async function crmActivityApplied(modal,pending,raw){
  const receipt=crmActivityReceipt(raw,pending);if(!crmModalCurrent(modal)||modal.pending!==pending)return;
  modal.pending=null;modal.error='';modal.notice=(receipt.duplicate?'The original saved request was verified; nothing was saved twice. ':'')+pending.describe(receipt);
  await crmLoadActivity(modal);
  const view=CRM.view;if(view?.name==='home'&&crmCurrent(view))void renderCrmWorkspace({view:'home',params:view.params,requestId:view.requestId});
}
async function crmActivityDeliver(modal,pending){
  pending.phase='saving';pending.canRetry=false;
  try{await crmActivityApplied(modal,pending,await api(pending.endpoint,{method:'POST',body:pending.payload}));}
  catch(error){
    if(crmDeny(error,modal.owner)||!crmModalCurrent(modal)||modal.pending!==pending)return;
    if([400,404,409].includes(error?.status)){modal.pending=null;modal.error=crmMessage(error)+' Nothing was saved. Your entries are kept; review the current record before trying again.';if(error.status===409){await crmLoadActivity(modal);return;}crmRenderActivity(modal);return;}
    pending.phase='uncertain';pending.message=crmMessage(error)+' Check the saved result before sending anything again.';crmRenderActivity(modal);
  }
}
async function crmActivityCheck(modal){
  const pending=modal.pending;if(!crmModalCurrent(modal)||!pending||pending.phase!=='uncertain')return;
  pending.phase='checking';crmRenderActivity(modal);
  try{await crmActivityApplied(modal,pending,await api((pending.endpoint==='/api/crm/followups'?'/api/crm/requests/':'/api/crm/activity/requests/')+encodeURIComponent(pending.payload.requestId)));}
  catch(error){if(crmDeny(error,modal.owner)||!crmModalCurrent(modal)||modal.pending!==pending)return;pending.phase='uncertain';pending.canRetry=error?.status===404;pending.message=error?.status===404?'No saved result was found for this request. You can send the same request again; it cannot be saved twice.':crmMessage(error);crmRenderActivity(modal);}
}
