let deskAudio = null, deskTimer = null, deskHeard = new Set();
function stopDeskBell() {
  clearInterval(deskTimer);
  deskTimer = null;
  deskHeard.clear();
  if (deskAudio) deskAudio.close().catch(()=>{});
  deskAudio = null;
}
async function enableDeskBell() {
  if (deskTimer) { stopDeskBell(); return; }
  deskAudio = new AudioContext();
  await deskAudio.resume();
  const identity = sessionIdentity();
  let checking = false;
  async function check() {
    if (checking || !S.user || identity !== sessionIdentity()) return;
    checking = true;
    try {
      const {items} = await api('/api/desk/alerts',{quiet:true});
      if (!deskAudio || identity !== sessionIdentity()) return;
      const current = new Set(items.map(i=>i.module+'/'+i.id));
      const fresh = items.filter(i=>!deskHeard.has(i.module+'/'+i.id));
      deskHeard = current;
      if (!fresh.length) return;
      toast(fresh[0].title+(fresh.length>1?' · '+fresh.length+' reminders':''));
      for (const delay of [0,.25,.75,1]) {
        const t=deskAudio.currentTime+delay, oscillator=deskAudio.createOscillator(),gain=deskAudio.createGain();
        oscillator.frequency.value=880; gain.gain.setValueAtTime(.24,t);gain.gain.exponentialRampToValueAtTime(.001,t+.21);
        oscillator.connect(gain);gain.connect(deskAudio.destination);oscillator.start(t);oscillator.stop(t+.22);
      }
    } catch {} finally { checking=false; }
  }
  deskTimer=setInterval(check,30000);
  await check();
}
async function renderDesk(request){
  const d=await api('/api/desk');
  if(request!==S.request)return;
  const modeFor=team=>d.modes.find(m=>m.team===team)?.mode||'manual';
  const modes=['sales','support','orders'].map(team=>'<label>'+esc(human(team))+'<select data-desk-mode="'+team+'">'+['manual','assisted','auto'].map(m=>'<option '+(m===modeFor(team)?'selected':'')+'>'+m+'</option>').join('')+'</select></label>').join('');
  const cards=d.jobs.map((w,i)=>{
    const route='records/'+w.module+'?recordId='+encodeURIComponent(w.record_id);
    const assist='assistant/chat?mode=email&module='+encodeURIComponent(w.module)+'&recordId='+encodeURIComponent(w.record_id);
    return '<article class="card"><div class="card-body stack"><div class="row space"><strong>'+esc(w.subject)+'</strong><span class="badge">'+esc(w.state)+'</span></div><div class="row wrap"><a href="'+esc(routeHref(route))+'">Open record</a><a href="'+esc(routeHref(assist))+'">Ask department assistant</a></div>'+(w.agent_summary?'<p><strong>Agent handoff</strong><br>'+esc(w.agent_summary)+'</p>':'')+(w.incoming?'<p><strong>Customer message</strong><br>'+esc(w.incoming)+'</p>':'')+(w.state==='pending'?'<label>Customer reply<textarea data-desk-text="'+i+'">'+esc(modeFor(w.team)==='manual'?'':(w.suggested_body||w.body))+'</textarea></label><div class="row"><button class="btn" data-desk-suggest="'+i+'">Summarize and draft</button><span data-desk-summary="'+i+'"></span><button class="btn primary" data-desk-send="'+i+'">Send email</button><button class="btn" data-desk-dismiss="'+i+'">Dismiss</button></div>':'<p>'+esc(w.body)+'</p>')+'</div></article>';
  }).join('');
  $('#page').innerHTML=pageHeader('Operations desk','Review customer replies, handoffs and due work.')+'<div class="stack"><div class="row wrap"><button id="desk-bell" class="btn">'+(deskTimer?'Mute reminders':'Enable reminder bell')+'</button><button class="btn" id="desk-refresh">Refresh</button></div>'+
    (d.admin?'<section class="card"><div class="card-body stack"><h2>Department modes</h2><p>Manual opens a blank reply. Assisted prepares a reply for review. Auto sends eligible updates when the assigned agent is unavailable.</p><div class="row wrap">'+modes+'</div><small>'+esc(d.enabled?'Scheduler enabled':'Scheduler disabled')+' · '+esc(d.mailReady?'Email configured':'Email configuration needed')+'</small></div></section>':'')+
    '<section class="stack"><h2>Customer work</h2>'+(cards||'<p>No customer work in your queue.</p>')+'</section>'+
    (d.admin?'<section class="card"><div class="card-body stack"><h2>Owner reports and financial health</h2><details><summary>Import bank statement entries</summary><label>One row per entry: reference, YYYY-MM-DD, currency (USD/CAD/INR), signed amount in minor units, bank flag (true/false)<textarea id="desk-bank" placeholder="txn-001,2026-11-30,USD,-12500,false"></textarea></label><button class="btn" id="desk-import">Import entries</button></details><button class="btn" id="desk-brief">Ask ChatGPT for a briefing</button><div id="desk-summary"></div>'+d.reports.map(r=>'<details><summary>'+esc(new Date(r.ends_at).toLocaleString())+'</summary><pre style="white-space:pre-wrap">'+esc(r.body)+'</pre></details>').join('')+'</div></section>':'')+'</div>';
  const call=(body)=>api('/api/desk',{method:'POST',body});
  async function apply(control,fn){
    control.disabled=true;
    try{await fn();}catch(e){toast(e.message);}finally{control.disabled=false;}
  }
  $('#desk-refresh').onclick=()=>navigate('desk');
  $('#desk-bell').onclick=e=>apply(e.currentTarget,async()=>{await enableDeskBell();if(request===S.request)$('#desk-bell').textContent=deskTimer?'Mute reminders':'Enable reminder bell';});
  for(const select of $$('[data-desk-mode]')) select.onchange=()=>apply(select,async()=>{try{await call({action:'mode',team:select.dataset.deskMode,mode:select.value});}finally{if(request===S.request)navigate('desk');}});
  for(const button of $$('[data-desk-suggest]'))button.onclick=()=>apply(button,async()=>{
    const i=button.dataset.deskSuggest;
    const result=await call({action:'suggest',id:d.jobs[i].id});
    if(request===S.request){$('[data-desk-text="'+i+'"]').value=result.body;$('[data-desk-summary="'+i+'"]').textContent=result.summary;}
  });
  for(const button of $$('[data-desk-send],[data-desk-dismiss]'))button.onclick=()=>apply(button,async()=>{
    const send=button.hasAttribute('data-desk-send'),i=button.dataset.deskSend??button.dataset.deskDismiss;
    const result=await call({action:send?'send':'dismiss',id:d.jobs[i].id,body:$('[data-desk-text="'+i+'"]').value});
    toast(result.state?human(result.state):'Dismissed');if(request===S.request)navigate('desk');
  });
  if(d.admin)$('#desk-import').onclick=e=>apply(e.currentTarget,async()=>{
    const entries=$('#desk-bank').value.trim().split(/\r?\n/).map(line=>{
      const cols=line.split(',').map(x=>x.trim());
      if(cols.length!==5||!/^[-+]?\d+$/.test(cols[3])||!['true','false'].includes(cols[4]))throw new Error('Check each statement row before importing.');
      return {reference:cols[0],date:cols[1],currency:cols[2],amountMinor:Number(cols[3]),flagged:cols[4]==='true'};
    });
    await call({action:'bank-import',entries});if(request===S.request){$('#desk-bank').value='';toast('Entries recorded for the next report.');}
  });
  if(d.admin)$('#desk-brief').onclick=e=>apply(e.currentTarget,async()=>{const r=await call({action:'brief'});if(request===S.request)$('#desk-summary').textContent=r.reply;});
}

let teamRefresh=null;
function closeTeamPanel(){
  clearInterval(teamRefresh);teamRefresh=null;
  const panel=document.querySelector('#team-panel');
  if(panel?.open)panel.close();
}
async function openTeamPanel(){
  const panel=$('#team-panel'),who=sessionIdentity();
  $('#team-text').value='';$('#team-peer').innerHTML='<option value="">All staff</option>';
  $('#team-feed').textContent='Loading messages…';
  panel.showModal();
  let serial=0,pending=null;
  async function load(){
    const seq=++serial,peer=$('#team-peer').value;
    try{
      const d=await api('/api/staff-messages?peer='+encodeURIComponent(peer),{quiet:true});
      if(!panel.open||who!==sessionIdentity()||seq!==serial)return;
      $('#team-peer').innerHTML='<option value="">All staff</option>'+d.people.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
      $('#team-peer').value=peer;
      $('#team-feed').innerHTML=d.messages.map(m=>'<article><strong>'+esc(m.sender_name)+'</strong><time>'+esc(new Date(m.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))+'</time><p>'+esc(m.body)+'</p></article>').join('')||'<p class="muted">No messages yet.</p>';
    }catch(e){if(panel.open&&seq===serial&&who===sessionIdentity())$('#team-feed').textContent=e.message;}
  }
  $('#team-peer').onchange=()=>{pending=null;$('#team-text').value='';load();};
  $('#team-form').onsubmit=async e=>{
    e.preventDefault();const peer=$('#team-peer').value,message=$('#team-text').value.trim();if(!message)return;
    if(!pending||pending.peer!==peer||pending.message!==message)pending={peer,message,requestId:crypto.randomUUID()};
    const sent=pending;$('#team-send').disabled=true;
    try{await api('/api/staff-messages?peer='+encodeURIComponent(peer),{method:'POST',body:sent});
      if(who===sessionIdentity()&&panel.open&&sent===pending){if($('#team-text').value.trim()===message)$('#team-text').value='';pending=null;await load();}
    }catch(e){if(who===sessionIdentity())toast(e.message);}finally{$('#team-send').disabled=false;}
  };
  panel.onclose=()=>{clearInterval(teamRefresh);teamRefresh=null;$('#team-feed').textContent='';$('#team-text').value='';};
  $('#team-close').onclick=()=>panel.close();teamRefresh=setInterval(load,8000);await load();
}
