/* Independent portal presence and explicit opt-in for automatic assignments. */
const AV_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const AV={owner:null,generation:0,sequence:0,view:null,state:null,pending:null,note:'',needsRefresh:false,running:false,timer:null,heartbeat:null,reading:null,visibilityHandler:null};
const TEAM_PRESENCE={view:null,sequence:0,state:null,loading:false,error:''};
function availabilityOwner(){return S.user?JSON.stringify([S.user.id||'',S.user.email||'',S.user.role||'',S.meta.identityMode||'']):null;}
function availabilityIndividual(){return !!S.user&&['sales','staff','manager','admin'].includes(S.user.role)&&S.user.email!=='break-glass@local'&&S.user.is_active!==0&&S.user.is_active!==false;}
function availabilityOwned(owner,generation){return !!owner&&AV.owner===owner&&availabilityOwner()===owner&&AV.generation===generation;}
function availabilityInteger(value){return Number.isSafeInteger(value)&&value>=0;}
function availabilityTime(value){return value===null||typeof value==='string'&&Number.isFinite(Date.parse(value));}
function availabilityState(raw){
  if(!raw||raw.ok!==true||['storageReady','enabled','eligible','canSetAvailability','canHeartbeat','available','online'].some(key=>typeof raw[key]!=='boolean')
    ||!['available','offline','unavailable','ineligible','storage_unavailable'].includes(raw.status)||!availabilityInteger(raw.revision)
    ||!(raw.lastRequestId===null||AV_UUID.test(raw.lastRequestId))||!['activatedAt','heartbeatAt','leaseExpiresAt'].every(key=>availabilityTime(raw[key]))
    ||!Number.isInteger(raw.leaseSeconds)||raw.leaseSeconds<1||raw.leaseSeconds>86400||!Number.isInteger(raw.heartbeatSeconds)||raw.heartbeatSeconds<30||raw.heartbeatSeconds>300
    ||!raw.assigned||!['leads','orders','total'].every(key=>availabilityInteger(raw.assigned[key])||!raw.storageReady&&raw.assigned[key]===null)||!(availabilityInteger(raw.recentAssignments)||!raw.storageReady&&raw.recentAssignments===null)
    ||raw.storageReady&&raw.assigned.total!==raw.assigned.leads+raw.assigned.orders||raw.online&&!raw.available
    ||!raw.presence||!(typeof raw.presence.online==='boolean'||!raw.storageReady&&raw.presence.online===null)||!availabilityTime(raw.presence.lastSeenAt)||!availabilityTime(raw.presence.leaseExpiresAt))throw new Error('Your current work availability could not be verified.');
  return {...raw,assigned:{...raw.assigned},presence:{...raw.presence}};
}
function availabilityNotice(message,error=false){return `<div class="availability-notice ${error?'is-error':''}" role="${error?'alert':'status'}">${esc(message)}</div>`;}
function availabilityNumber(value){return availabilityInteger(value)?new Intl.NumberFormat('en-US').format(value):'—';}
function availabilityOnline(state){return !!state?.online&&!!state.leaseExpiresAt&&Date.parse(state.leaseExpiresAt)>Date.now();}
function availabilityPresent(state){return state?.presence?.online===true&&!!state.presence.leaseExpiresAt&&Date.parse(state.presence.leaseExpiresAt)>Date.now();}
function availabilityContent(state,{pending=null,note='',needsRefresh=false}={}){
  if(!state)return availabilityNotice(note||'Work availability is unavailable. Refresh the dashboard to check it.',true);
  const online=availabilityOnline(state),present=availabilityPresent(state),busy=!!pending,ready=state.storageReady&&state.eligible&&state.canSetAvailability;
  const status=!state.storageReady?'Status unavailable':!state.eligible?'Not eligible for automatic assignment':!state.available?'Unavailable for new work':online?'Available and present':'Available preference · currently offline';
  const message=!state.storageReady?'Your availability and assignment counts could not be verified.':!state.eligible?'Individual Sales and Staff accounts can opt in to receiving new work.':!state.enabled?'Automatic assignment is currently inactive. Availability changes are unavailable until routing is enabled.':state.available?'While you are present in the portal, eligible new leads and orders can be assigned to you.':'Turn on availability when you are ready to receive eligible new leads and orders.';
  const pendingText=pending?pending.phase==='saving'?'Saving your availability preference…':pending.phase==='checking'?'Checking the saved availability update…':'Your availability change has not been confirmed. The last verified setting is shown.':'';
  return `<div class="availability-heading"><div><p class="eyebrow">YOUR WORK QUEUE</p><h2>Ready for new work?</h2><p>${esc(message)}</p></div><label class="availability-switch" for="work-availability-toggle"><span>Available for leads and orders</span><input id="work-availability-toggle" type="checkbox" role="switch" aria-describedby="work-availability-help" ${state.available?'checked':''} ${!ready||busy||needsRefresh?'disabled':''}><span class="availability-switch-track" aria-hidden="true"></span></label></div><div class="availability-status-row"><div class="availability-status ${online&&state.available?'is-online':''}"><span class="availability-dot"></span>${esc(status)}${!state.enabled&&state.storageReady?'<span class="availability-routing">Assignment routing inactive</span>':''}</div><div class="availability-status ${present?'is-online':''}"><span class="availability-dot"></span>Portal presence · ${!state.storageReady?'Unverified':!state.canHeartbeat?'Shared session':present?'Online':'Offline'}</div></div><div class="availability-counts">${[['leads','Assigned leads'],['orders','Assigned orders'],['recent','New assignments · 24h']].map(([key,label])=>`<div><span>${label}</span><strong>${state.storageReady?esc(availabilityNumber(key==='recent'?state.recentAssignments:state.assigned[key])):'—'}</strong></div>`).join('')}</div><p id="work-availability-help" class="availability-help">Availability is your choice. Presence is refreshed while this portal is visible, including when availability is off. Without a refresh for ${Math.round(state.leaseSeconds/60)} minutes, you are considered offline and stop receiving automatic assignments. Turning availability off does not remove work already assigned to you.</p>${pending?`<div class="availability-pending" role="status">${['saving','checking'].includes(pending.phase)?'<span class="spinner"></span>':''}<div><strong>${pendingText}</strong>${pending.message?`<p>${esc(pending.message)}</p>`:''}${!['saving','checking'].includes(pending.phase)?'<button type="button" class="btn small" id="work-availability-check">Check saved update</button>':''}${pending.canRetry?'<button type="button" class="btn small" id="work-availability-retry">Retry same request</button>':''}</div></div>`:''}${note?availabilityNotice(note,needsRefresh):''}${needsRefresh&&!pending?'<button type="button" class="btn small" id="work-availability-refresh">Refresh current status</button>':''}`;
}
function availabilityMarkup(raw){
  let state,note='';try{state=availabilityState(raw);}catch(error){note=error.message;}
  return `<section id="work-availability-card" class="availability-card" aria-label="Your work availability"><div id="work-availability-content">${availabilityContent(state,{note})}</div></section>`;
}
function availabilityViewCurrent(){return !!AV.view&&AV.view.owner===availabilityOwner()&&AV.view.owner===AV.owner&&AV.view.generation===AV.generation&&AV.view.requestId===S.request&&!!$('#work-availability-content');}
function renderAvailabilityState(){if(!availabilityViewCurrent())return;$('#work-availability-content').innerHTML=availabilityContent(AV.state,{pending:AV.pending,note:AV.note,needsRefresh:AV.needsRefresh});bindAvailabilityElements();}
function bindAvailabilityControls(raw){
  const owner=availabilityOwner();if(!owner)return;
  if(AV.owner!==owner){clearAvailabilitySession();AV.owner=owner;}
  AV.view={owner,generation:AV.generation,requestId:S.request};
  try{const state=availabilityState(raw);if(!AV.state||state.revision>=AV.state.revision)AV.state=state;}catch(error){AV.note=error.message;AV.needsRefresh=true;}
  renderAvailabilityState();scheduleAvailabilityHeartbeat();
}
function bindAvailabilityElements(){
  const toggle=$('#work-availability-toggle');if(toggle)toggle.onchange=event=>{if(availabilityViewCurrent())void setWorkAvailability(event.target.checked);};
  const check=$('#work-availability-check');if(check)check.onclick=()=>void checkWorkAvailability();
  const retry=$('#work-availability-retry');if(retry)retry.onclick=()=>void retryWorkAvailability();
  const refresh=$('#work-availability-refresh');if(refresh)refresh.onclick=()=>void refreshAvailabilitySession({renew:false});
}
function clearAvailabilityTimer(){if(AV.timer!==null){clearTimeout(AV.timer);AV.timer=null;}}
function clearAvailabilitySession(){
  clearTeamPresenceView();
  clearAvailabilityTimer();if(AV.visibilityHandler)document.removeEventListener('visibilitychange',AV.visibilityHandler);
  AV.owner=null;AV.generation++;AV.sequence++;AV.view=null;AV.state=null;AV.pending=null;AV.note='';AV.needsRefresh=false;AV.running=false;AV.heartbeat=null;AV.reading=null;AV.visibilityHandler=null;
  const host=$('#work-availability-content');if(host)host.innerHTML='';
}
function availabilityMayRenew(){return AV.running&&!!AV.owner&&availabilityOwner()===AV.owner&&availabilityIndividual()&&!document.hidden&&!AV.pending&&!AV.reading&&!AV.needsRefresh&&AV.state?.storageReady===true&&AV.state.canHeartbeat===true;}
function scheduleAvailabilityHeartbeat(){
  clearAvailabilityTimer();if(!availabilityMayRenew()||AV.heartbeat)return;
  AV.timer=setTimeout(()=>{AV.timer=null;void heartbeatAvailability();},60000);
}
function availabilityError(error){return typeof error?.message==='string'?error.message:'The current availability could not be verified.';}
function availabilityDenied(error,owner,generation){
  if(![401,403].includes(error?.status))return false;
  if(!availabilityOwned(owner,generation))return true;
  const visible=availabilityViewCurrent();clearAvailabilitySession();
  if(visible)$('#work-availability-content').innerHTML=availabilityNotice('Availability access is no longer permitted. Refresh the portal to check your account.',true);
  return true;
}
async function startAvailabilitySession(){
  const owner=availabilityOwner();if(!owner){clearAvailabilitySession();return;}
  if(AV.owner===owner&&AV.running)return;
  if(AV.owner!==owner){clearAvailabilitySession();AV.owner=owner;}
  AV.running=true;
  AV.visibilityHandler=()=>{if(availabilityOwner()!==AV.owner){clearAvailabilitySession();return;}if(document.hidden){clearAvailabilityTimer();return;}void refreshAvailabilitySession({renew:true});};
  document.addEventListener('visibilitychange',AV.visibilityHandler);
  await refreshAvailabilitySession({renew:true});
}
async function refreshAvailabilitySession({renew=false}={}){
  if(!AV.owner||availabilityOwner()!==AV.owner||AV.reading)return;
  const owner=AV.owner,generation=AV.generation,sequence=AV.sequence,token={};AV.reading=token;
  try{
    const state=availabilityState(await api('/api/work/availability'));
    if(!availabilityOwned(owner,generation)||sequence!==AV.sequence||AV.reading!==token)return;
    if(!AV.state||state.revision>=AV.state.revision){AV.state=state;AV.note='';AV.needsRefresh=false;renderAvailabilityState();}
  }catch(error){if(availabilityDenied(error,owner,generation)||!availabilityOwned(owner,generation)||sequence!==AV.sequence)return;AV.note=availabilityError(error);renderAvailabilityState();}
  finally{if(availabilityOwned(owner,generation)&&AV.reading===token){AV.reading=null;if(renew&&availabilityMayRenew())void heartbeatAvailability();else scheduleAvailabilityHeartbeat();}}
}
async function heartbeatAvailability(){
  if(!availabilityMayRenew()||AV.heartbeat)return;
  const owner=AV.owner,generation=AV.generation,sequence=AV.sequence,revision=AV.state.revision,token={};AV.heartbeat=token;clearAvailabilityTimer();
  try{
    const state=availabilityState(await api('/api/work/heartbeat',{method:'POST',body:{}}));
    if(!availabilityOwned(owner,generation)||sequence!==AV.sequence||AV.heartbeat!==token||AV.pending||state.revision<revision||state.revision<(AV.state?.revision||0))return;
    AV.state=state;AV.note='';renderAvailabilityState();
  }catch(error){
    if(availabilityDenied(error,owner,generation)||!availabilityOwned(owner,generation)||sequence!==AV.sequence)return;
    AV.note='Presence could not be refreshed. New assignments depend on your confirmed online status. '+availabilityError(error);renderAvailabilityState();
  }finally{if(availabilityOwned(owner,generation)&&AV.heartbeat===token){AV.heartbeat=null;scheduleAvailabilityHeartbeat();}}
}
function availabilityReceipt(raw,pending){
  if(!raw||raw.ok!==true||raw.requestId!==pending.payload.requestId||typeof raw.duplicate!=='boolean')throw new Error('The receipt does not match this availability request.');
  const original=availabilityState(raw.availability),current=availabilityState(raw.current);
  if(original.available!==pending.payload.available||original.revision!==pending.payload.expectedRevision+1||original.lastRequestId!==pending.payload.requestId||current.revision<original.revision)throw new Error('The saved update does not confirm the chosen availability and revision.');
  return {...raw,availability:original,current};
}
function applyAvailabilityReceipt(raw,pending,owner,generation){
  if(!availabilityOwned(owner,generation)||AV.pending!==pending)return;
  const receipt=availabilityReceipt(raw,pending);AV.pending=null;AV.sequence++;AV.state=receipt.current;AV.needsRefresh=false;
  AV.note=receipt.current.revision>receipt.availability.revision?'Your saved update was verified. A later availability change is now current and is shown above.':receipt.duplicate?'Your original availability update was verified. No second change was created.':receipt.current.available?'Your availability preference is now on. Automatic assignments require a current online presence.':'Your availability preference is now off. Existing assignments remain yours.';
  renderAvailabilityState();scheduleAvailabilityHeartbeat();
}
async function setWorkAvailability(available){
  if(!availabilityViewCurrent()||!availabilityIndividual()||!['sales','staff'].includes(S.user.role)||typeof available!=='boolean'||AV.pending||AV.needsRefresh||!AV.state?.storageReady||!AV.state?.eligible||!AV.state?.canSetAvailability||available===AV.state.available){renderAvailabilityState();return;}
  const owner=AV.owner,generation=AV.generation,payload=Object.freeze({requestId:crypto.randomUUID(),expectedRevision:AV.state.revision,available}),pending={payload,phase:'saving',message:'',canRetry:false};
  AV.pending=pending;AV.sequence++;AV.note='';clearAvailabilityTimer();renderAvailabilityState();await sendWorkAvailability(pending,owner,generation);
}
async function sendWorkAvailability(pending,owner,generation){
  try{const receipt=await api('/api/work/availability',{method:'POST',body:pending.payload});applyAvailabilityReceipt(receipt,pending,owner,generation);}
  catch(error){
    if(availabilityDenied(error,owner,generation)||!availabilityOwned(owner,generation)||AV.pending!==pending)return;
    if(error?.status===400||error?.status===409){AV.pending=null;AV.needsRefresh=true;AV.note='Availability changed or the request could not be accepted. Refresh the current status before changing it again. '+availabilityError(error);}
    else{pending.phase='uncertain';pending.message=availabilityError(error)+' Check the saved update before making another change.';}
    renderAvailabilityState();
  }
}
async function checkWorkAvailability(){
  if(!availabilityViewCurrent()||!AV.pending||['saving','checking'].includes(AV.pending.phase))return;
  const owner=AV.owner,generation=AV.generation,pending=AV.pending;pending.phase='checking';pending.message='';pending.canRetry=false;renderAvailabilityState();
  try{const receipt=await api('/api/work/availability/requests/'+encodeURIComponent(pending.payload.requestId));applyAvailabilityReceipt(receipt,pending,owner,generation);}
  catch(error){
    if(availabilityDenied(error,owner,generation)||!availabilityOwned(owner,generation)||AV.pending!==pending)return;
    pending.phase='uncertain';pending.canRetry=error?.status===404;pending.message=error?.status===404?'No receipt was found yet. Check again or explicitly retry the same availability request reference.':availabilityError(error);renderAvailabilityState();
  }
}
async function retryWorkAvailability(){
  if(!availabilityViewCurrent()||!AV.pending?.canRetry||['saving','checking'].includes(AV.pending.phase))return;
  const pending=AV.pending;pending.phase='saving';pending.canRetry=false;pending.message='';renderAvailabilityState();await sendWorkAvailability(pending,AV.owner,AV.generation);
}
function teamPresenceAllowed(){return !!S.user&&S.user.role==='admin'&&S.meta.workRouting?.canViewTeamPresence===true;}
function teamPresenceState(raw){
  if(!raw||raw.ok!==true||raw.storageReady!==true||!Array.isArray(raw.staff)||raw.staff.length>5000||!Number.isInteger(raw.leaseSeconds)||raw.leaseSeconds<1||raw.leaseSeconds>86400||!Number.isInteger(raw.heartbeatSeconds)||raw.heartbeatSeconds<30||raw.heartbeatSeconds>300)throw new Error('Team presence could not be verified. No online or offline status is being inferred.');
  const ids=new Set();
  const staff=raw.staff.map(person=>{
    if(!person||typeof person.id!=='string'||!person.id||person.id.length>200||ids.has(person.id)||typeof person.name!=='string'||person.name.length>300||typeof person.email!=='string'||person.email.length>320||!['sales','staff','manager','admin'].includes(person.role)||typeof person.online!=='boolean'||!['lastSeenAt','lastOpenedAt','lastEditedAt'].every(key=>availabilityTime(person[key]))||!availabilityInteger(person.viewCount))throw new Error('Team presence could not be verified. No online or offline status is being inferred.');
    ids.add(person.id);return {...person};
  });
  return {...raw,staff,readAt:new Date().toISOString()};
}
function teamPresenceDate(value){return value?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value)):'No recorded activity';}
function teamPresenceContent(state,{error='',loading=false}={}){
  const header=`<div class="team-presence-heading"><div><p class="eyebrow">TEAM PRESENCE</p><h2>Who is online</h2><p>Individual team accounts and their recorded portal activity.</p></div><button type="button" class="btn small" id="team-presence-refresh" ${loading?'disabled':''}>${loading?'Refreshing…':'Refresh presence'}</button></div>`;
  if(!state||error)return header+availabilityNotice(error||'Team presence is unavailable. Refresh to check the current status.',true);
  const online=state.staff.filter(person=>person.online).length,rows=[...state.staff].sort((a,b)=>Number(b.online)-Number(a.online)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  return header+`<div class="team-presence-summary"><span class="team-presence-badge is-online"><span class="availability-dot"></span>${online} online at last refresh</span><span>${state.staff.length} individual accounts</span><span>Refreshed ${esc(teamPresenceDate(state.readAt))} IST</span></div><p class="team-presence-help">Green means the portal was recently visible. Presence expires after ${Math.round(state.leaseSeconds/60)} minutes without a refresh. Work availability is a separate choice; being online does not opt a person into new assignments. Record opens cover all activity recorded by this portal.</p>${rows.length?`<div class="team-presence-table"><table><caption class="sr-only">Individual staff presence and recorded portal activity. Times are in India Standard Time.</caption><thead><tr><th>Team member</th><th>Presence</th><th>Last seen</th><th>Last record opened</th><th>Last record edit</th><th>Recorded opens</th></tr></thead><tbody>${rows.map(person=>`<tr><th scope="row"><button type="button" class="link-button" data-open-module="users" data-open-id="${esc(person.id)}">${esc(person.name||person.email)}</button><span class="team-presence-email">${esc(person.email)}</span><span class="badge">${esc(person.role)}</span></th><td><span class="team-presence-badge ${person.online?'is-online':''}"><span class="availability-dot"></span>${person.online?'Online':'Offline'}</span></td><td>${esc(teamPresenceDate(person.lastSeenAt))}</td><td>${esc(teamPresenceDate(person.lastOpenedAt))}</td><td>${esc(teamPresenceDate(person.lastEditedAt))}</td><td class="team-presence-number">${availabilityNumber(person.viewCount)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="team-presence-empty">No individual team accounts were returned.</p>'}`;
}
function teamPresenceMarkup(raw){
  if(!teamPresenceAllowed())return '';
  let state=null,error='';try{state=teamPresenceState(raw);}catch(failure){error=availabilityError(failure);}
  return `<section class="team-presence-card" id="team-presence-card" aria-label="Team online status"><div id="team-presence-content">${teamPresenceContent(state,{error})}</div></section>`;
}
function clearTeamPresenceView(){TEAM_PRESENCE.view=null;TEAM_PRESENCE.sequence++;TEAM_PRESENCE.state=null;TEAM_PRESENCE.loading=false;TEAM_PRESENCE.error='';const host=$('#team-presence-content');if(host)host.innerHTML='';}
function teamPresenceCurrent(view){return !!view&&TEAM_PRESENCE.view===view&&view.owner===availabilityOwner()&&view.requestId===S.request&&teamPresenceAllowed()&&!!$('#team-presence-content');}
function renderTeamPresence(view){if(!teamPresenceCurrent(view))return;$('#team-presence-content').innerHTML=teamPresenceContent(TEAM_PRESENCE.state,{error:TEAM_PRESENCE.error,loading:TEAM_PRESENCE.loading});const refresh=$('#team-presence-refresh');if(refresh)refresh.onclick=()=>void refreshTeamPresence(view);}
function bindTeamPresence(raw){
  if(!teamPresenceAllowed()){clearTeamPresenceView();return;}
  const view={owner:availabilityOwner(),requestId:S.request,sequence:++TEAM_PRESENCE.sequence};TEAM_PRESENCE.view=view;TEAM_PRESENCE.loading=false;
  try{TEAM_PRESENCE.state=teamPresenceState(raw);TEAM_PRESENCE.error='';}catch(failure){TEAM_PRESENCE.state=null;TEAM_PRESENCE.error=availabilityError(failure);}
  renderTeamPresence(view);
}
async function refreshTeamPresence(view=TEAM_PRESENCE.view){
  if(!teamPresenceCurrent(view)||TEAM_PRESENCE.loading)return;TEAM_PRESENCE.loading=true;renderTeamPresence(view);
  try{const raw=await api('/api/work/team-presence');if(!teamPresenceCurrent(view))return;TEAM_PRESENCE.state=teamPresenceState(raw);TEAM_PRESENCE.error='';}
  catch(error){if(!teamPresenceCurrent(view))return;TEAM_PRESENCE.state=null;TEAM_PRESENCE.error=availabilityError(error);}
  finally{if(teamPresenceCurrent(view)){TEAM_PRESENCE.loading=false;renderTeamPresence(view);}}
}
