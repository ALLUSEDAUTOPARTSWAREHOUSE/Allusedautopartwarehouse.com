/* AUAPW conversation workspace, embedded in the authenticated shell. */
const CHAT_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CHAT_MODES = [['chat','Ask a question'],['email','Draft an email'],['rewrite','Rewrite text'],['follow_up','Write a follow-up']];
const CHAT_TONES = [['professional','Professional'],['friendly','Friendly'],['concise','Concise']];
const CHAT_PROVIDERS=[['built_in','AUAPW Assistant'],['openai','OpenAI'],['anthropic','Claude']];
const CHAT_STARTERS = [
  ['Customer reply','chat','Help me reply to this customer. Ask for any missing facts before drafting a response:\n'],
  ['Parts fitment checklist','chat','Build a parts fitment checklist for this vehicle and requested part. Identify the information we must verify:\n'],
  ['Handle an objection','chat','Help me respond to this sales objection with a respectful, factual answer:\n'],
  ['Email follow-up','follow_up','Draft a helpful follow-up email using these confirmed details. Leave missing information as clearly marked placeholders:\n']
];
const CHAT = {owner:null,epoch:0,view:null,threads:[],work:new Map()};

function chatOwner(){return S.user?JSON.stringify([S.user.id||'',S.user.email||'',S.user.role||'',S.meta.identityMode||'']):null;}
function chatCanRead(){return !!S.user&&S.meta.chat?.canRead===true;}
function clearChatSession(){
  if($('#chat-workspace'))$('#page').innerHTML='';
  CHAT.owner=null;CHAT.epoch++;CHAT.view=null;CHAT.threads=[];CHAT.work.clear();
}
function pauseChatWorkspaceView(){CHAT.epoch++;CHAT.view=null;}
function chatClaimOwner(){const owner=chatOwner();if(CHAT.owner!==owner){clearChatSession();CHAT.owner=owner;}return owner;}
function chatCurrent(view){return !!view&&CHAT.view===view&&view.owner===chatOwner()&&view.owner===CHAT.owner&&view.epoch===CHAT.epoch&&view.requestId===S.request;}
function chatOwned(work){return !!work&&!!CHAT.owner&&work.owner===CHAT.owner&&work.owner===chatOwner()&&[...CHAT.work.values()].includes(work);}
function chatActiveView(work){return CHAT.view?.work===work&&chatCurrent(CHAT.view)?CHAT.view:null;}
function chatGuard(view){
  if(view?.owner!==chatOwner()&&CHAT.owner===view?.owner){clearChatSession();return false;}
  return chatCurrent(view)&&chatCanRead();
}
function chatWork(key,context=null){
  if(!CHAT.work.has(key))CHAT.work.set(key,{owner:CHAT.owner,key,threadId:key==='new'||key.startsWith('new:')?null:key,thread:null,provider:chatDefaultProvider(),context:context?Object.freeze({...context}):null,messages:[],draft:'',mode:'chat',tone:'professional',pending:null,notice:'',emailEdits:new Map(),loaded:false,canSend:true,revision:0});
  return CHAT.work.get(key);
}
function chatText(value,max=30000){return typeof value==='string'&&value.length<=max&&!value.includes('\u0000');}
function chatId(value,max=180){return chatText(value,max)&&value.length>0&&!/[\u0000-\u001f\u007f]/.test(value);}
function chatDate(value){if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))return '';return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(value));}
function chatSafeError(error){return chatText(error?.message,600)?companyText(error.message):'The response could not be verified. Your message has been kept.';}
function chatProviders(){return CHAT_PROVIDERS.map(([id,label])=>{const item=Array.isArray(S.meta.chat?.providers)?S.meta.chat.providers.find(provider=>provider?.id===id):null;return {id,label,configured:item?.configured===true,available:item?.configured===true&&item.available===true,reason:chatText(item?.reason,600)?item.reason:'Connection status is unavailable.'};});}
function chatDefaultProvider(){const providers=chatProviders(),preferred=S.meta.chat?.defaultProvider;return providers.find(provider=>provider.id===preferred&&provider.available)?.id||providers.find(provider=>provider.available)?.id||'built_in';}
function chatProvider(work){return chatProviders().find(provider=>provider.id===work.provider)||{id:work.provider,label:'Unavailable assistant',configured:false,available:false,reason:'This conversation uses an unavailable service.'};}
function chatContext(raw){if(raw==null)return null;if(!raw||!['leads','orders'].includes(raw.module)||!chatId(raw.recordId,200))throw new Error('The conversation record context could not be verified.');return {module:raw.module,recordId:raw.recordId};}
function chatContextEqual(a,b){return a==null&&b==null||!!a&&!!b&&a.module===b.module&&a.recordId===b.recordId;}
function chatNewKey(context){return context?'new:'+JSON.stringify([context.module,context.recordId]):'new';}
function chatContextRoute(context){return 'assistant/chat'+(context?'?'+new URLSearchParams({module:context.module,recordId:context.recordId}):'');}
function chatRecordAction(module,row){const id=String(row?.id??'');if(!chatCanRead()||!['leads','orders'].includes(module)||!S.meta.chat?.contextModules?.includes(module)||!chatId(id,200))return '';return `<button type="button" class="btn small" data-route="${esc(chatContextRoute({module,recordId:id}))}">${icon('ai')}Ask about this ${module==='leads'?'lead':'order'}</button>`;}
function chatThread(value){
  if(!value||!CHAT_UUID.test(value.id)||!chatText(value.title,200)||typeof value.canSend!=='boolean'||(value.pendingRequestId!=null&&!CHAT_UUID.test(value.pendingRequestId))||!CHAT_PROVIDERS.some(([id])=>id===value.provider))throw new Error('The saved conversation could not be verified.');
  return {...value,title:value.title||'Untitled conversation',context:chatContext(value.context)};
}
function chatSources(value){
  if(value==null)return [];
  if(!Array.isArray(value)||value.length>20)throw new Error('The response sources could not be verified.');
  return value.map(source=>{
    if(!source||!chatId(source.id)||!chatText(source.title,200)||!chatText(source.sourceLabel||'',200))throw new Error('A response source could not be verified.');
    return {id:source.id,title:source.title,sourceLabel:source.sourceLabel||''};
  });
}
function chatMessage(value,receipt=false){
  if(!value||!chatId(value.id)||!['user','assistant'].includes(value.role)||!chatText(value.content)||(!receipt&&!['completed','pending','failed','unavailable'].includes(value.status))
    ||(value.requestId!=null&&!CHAT_UUID.test(value.requestId))||(receipt&&value.role!=='assistant'))throw new Error('The saved response could not be verified.');
  const result={...value,status:value.status||'completed',sources:chatSources(value.sources)};
  if(value.emailDraft!=null){
    if(value.role!=='assistant'||result.status!=='completed'||!chatText(value.emailDraft.subject,300)||!chatText(value.emailDraft.body,24000))throw new Error('The email draft could not be verified.');
    result.emailDraft={subject:value.emailDraft.subject,body:value.emailDraft.body};
  }
  return result;
}
function chatOptions(items,current){return items.map(([value,label])=>`<option value="${value}" ${current===value?'selected':''}>${label}</option>`).join('');}
function chatRoute(threadId){return 'assistant/chat'+(threadId?'?'+new URLSearchParams({thread:threadId}):'');}
function chatNotice(message,error=false){return `<div class="chat-notice ${error?'is-error':''}" role="${error?'alert':'status'}">${esc(message)}</div>`;}
function chatSourceHTML(sources){return sources?.length?`<div class="chat-sources"><span>Company references</span>${sources.map((source,index)=>`<button type="button" class="chat-source" data-route="${esc('knowledge/all?'+new URLSearchParams({id:source.id}))}" title="${esc(source.sourceLabel)}">${index+1}. ${esc(companyText(source.title||'Open guidance'))}</button>`).join('')}</div>`:'';}
function chatEmailValues(work,message){
  if(!work.emailEdits.has(message.id))work.emailEdits.set(message.id,{recipient:'',subject:message.emailDraft.subject,body:message.emailDraft.body,preview:false,error:''});
  return work.emailEdits.get(message.id);
}
function chatEmailHTML(work,message){
  const draft=chatEmailValues(work,message),id=esc(message.id);
  return `<section class="chat-email" data-chat-email="${id}" aria-label="Editable email draft"><div class="chat-email-heading"><strong>Email draft</strong><span class="badge">Review before sending</span></div><label>Recipient<input type="email" data-chat-email-field="recipient" maxlength="254" autocomplete="off" value="${esc(draft.recipient)}" placeholder="name@example.com"><span class="label-help">Used only in this browser to open your email app.</span></label><label>Subject<input data-chat-email-field="subject" maxlength="300" value="${esc(draft.subject)}"></label><label>Message<textarea data-chat-email-field="body" maxlength="24000" rows="8">${esc(draft.body)}</textarea></label><div class="chat-email-actions"><button type="button" class="btn small" data-chat-action="copy-subject" data-message="${id}">${icon('copy')}Copy subject</button><button type="button" class="btn small" data-chat-action="copy-email" data-message="${id}">${icon('copy')}Copy message</button><button type="button" class="btn small" data-chat-action="preview-email" data-message="${id}">Preview email</button></div>${draft.error?chatNotice(draft.error,true):''}${draft.preview?chatEmailPreview(draft):''}</section>`;
}
function chatEmailLink(draft){
  const recipient=draft.recipient.trim();
  if(recipient.length>254||!/^[^\s@,;<>\r\n]+@[^\s@,;<>\r\n]+\.[^\s@,;<>\r\n]+$/.test(recipient)||/[\r\n]/.test(draft.subject))throw new Error('Enter one valid recipient and a single-line subject before opening your email app.');
  if(!draft.body.trim())throw new Error('Add the email message before opening your email app.');
  const link='mailto:'+encodeURIComponent(recipient)+'?subject='+encodeURIComponent(draft.subject)+'&body='+encodeURIComponent(draft.body);
  if(link.length>1800)throw new Error('This draft is too long for a reliable email-app link. Copy the subject and message into your email app.');
  return link;
}
function chatEmailPreview(draft){
  let link;try{link=chatEmailLink(draft);}catch(error){return chatNotice(error.message,true);}
  return `<div class="chat-email-preview"><h3>Review your email</h3><dl><dt>To</dt><dd>${esc(draft.recipient.trim())}</dd><dt>Subject</dt><dd>${esc(draft.subject)}</dd></dl><div class="chat-preserve">${esc(draft.body)}</div><p>Your email app will open a draft. Review it there and choose Send yourself.</p><a class="btn primary" href="${esc(link)}">Open email app ${icon('arrow')}</a></div>`;
}
function chatMessageHTML(work,message){
  const user=message.role==='user',unavailable=message.status==='unavailable';
  return `<article class="chat-message ${user?'is-user':'is-assistant'}" data-chat-message="${esc(message.id)}"><div class="chat-message-byline"><span class="chat-message-avatar">${user?'You':icon('ai')}</span><strong>${user?'You':'AUAPW Assistant'}</strong>${message.status==='failed'?'<span class="badge warn">No response saved</span>':''}${unavailable?'<span class="badge warn">Unavailable</span>':''}</div><div class="chat-bubble"><div class="chat-preserve">${esc(companyText(message.content))}</div>${!user&&!unavailable?chatSourceHTML(message.sources):''}${!user&&!unavailable&&message.emailDraft?chatEmailHTML(work,message):''}</div>${!user&&!unavailable&&message.status==='completed'?`<button type="button" class="chat-copy" data-chat-action="copy-reply" data-message="${esc(message.id)}">${icon('copy')}Copy response</button>`:''}</article>`;
}
function chatPendingHTML(work){
  const pending=work.pending;if(!pending)return '';
  const original=pending.payload?.message;
  const question=original&&!work.messages.some(message=>message.role==='user'&&message.requestId===pending.requestId)?chatMessageHTML(work,{id:'pending-'+pending.requestId,role:'user',content:original,status:'pending'}):'';
  const busy=['sending','checking'].includes(pending.phase);
  const label=pending.phase==='sending'?'Working on your response…':pending.phase==='checking'?'Checking the saved response…':pending.phase==='pending'?'Your response is still being prepared.':'The response has not been confirmed.';
  return question+`<div class="chat-pending" role="status">${busy?'<span class="spinner"></span>':icon('info')}<div><strong>${label}</strong><p>${esc(pending.note||'Your original message is retained. Check its saved status before sending it again.')}</p>${!busy?'<button type="button" class="btn small" data-chat-action="check">Check response</button>':''}${!busy&&pending.canRetry&&pending.payload?'<button type="button" class="btn small" data-chat-action="retry-same">Retry same request</button>':''}</div></div>`;
}
function chatSidebar(view){
  const selected=view.work.threadId;
  return `<details class="chat-history" open><summary>${icon('activity')}Your conversations<span>${CHAT.threads.length}</span></summary><div class="chat-history-body"><button type="button" class="btn primary chat-new" data-chat-action="new">${icon('plus')}New conversation</button>${view.historyError?chatNotice(view.historyError):''}<nav aria-label="Saved conversations">${CHAT.threads.map(thread=>`<button type="button" class="chat-thread ${thread.id===selected?'active':''}" data-chat-action="thread" data-thread="${thread.id}" ${thread.id===selected?'aria-current="page"':''}><span>${esc(companyText(thread.title))}</span><small>${esc(chatDate(thread.updatedAt))}${thread.pendingRequestId?' · Response pending':''}</small></button>`).join('')||'<p class="chat-history-empty">Your saved conversations will appear here.</p>'}</nav><p class="chat-history-note">Private to your AUAPW account.</p></div></details>`;
}
function chatSendAllowed(work){return chatCanRead()&&S.meta.chat?.canSend===true&&S.meta.chat?.storageReady===true&&S.meta.chat?.modelReady===true&&chatProvider(work).available===true&&work.canSend!==false&&!work.pending;}
function chatAvailability(work){
  if(S.meta.chat?.storageReady!==true)return 'Conversation storage is unavailable. Your typed message stays in this browser until you leave or sign out.';
  if(S.meta.chat?.modelReady!==true)return 'The assistant is temporarily unavailable. Your typed message has been kept.';
  const provider=chatProvider(work);if(!provider.available)return provider.label+(provider.configured?' is temporarily unavailable. ':' is not connected. ')+provider.reason+' Your typed message has been kept.';
  if(work.canSend===false&&!work.pending)return 'This conversation cannot accept another message. Start a new conversation to continue.';
  if(S.meta.chat?.canSend!==true)return 'Sending is not currently available to your account.';
  return '';
}
function chatConfigurationHTML(work){
  const providers=chatProviders(),locked=!!work.threadId||!!work.pending;
  return `<div class="chat-configuration"><div class="chat-provider-control"><label for="chat-provider">AI service</label><select id="chat-provider" ${locked?'disabled':''}>${providers.map(provider=>`<option value="${provider.id}" ${provider.id===work.provider?'selected':''} ${!provider.available?'disabled':''}>${esc(provider.label)}${provider.available?'':provider.configured?' · Unavailable':' · Not connected'}</option>`).join('')}</select><span class="chat-provider-hint">${locked?'This conversation keeps its original service. Start a new conversation to choose another.':'Choose the service for this conversation. Available services can use accessible company guidance.'}</span></div><div class="chat-provider-readiness" aria-label="AI connection status">${providers.map(provider=>`<span class="chat-provider-status ${provider.available?'is-ready':''}" title="${esc(provider.reason)}"><span class="chat-provider-dot" aria-hidden="true"></span>${esc(provider.label)} · ${provider.available?(provider.id==='built_in'?'Ready':'Configured'):provider.configured?'Unavailable':'Not connected'}</span>`).join('')}</div><p class="chat-provider-reason">${esc(chatProvider(work).reason)}</p><div class="chat-context">${work.context?`<div><strong>Record context</strong>${S.meta.collaboration?.canRead===true?`<button type="button" class="link-button" data-collaboration-record="true" data-collaboration-module="${work.context.module}" data-collaboration-id="${esc(work.context.recordId)}">${work.context.module==='leads'?'Lead':'Order'} · ${esc(work.context.recordId)}</button>`:`<span class="chat-context-ref">${work.context.module==='leads'?'Lead':'Order'} · ${esc(work.context.recordId)}</span>`}<p>The assistant can use this record only while your account has access. This conversation does not change it.</p></div>`:'<div><strong>General conversation</strong><p>To use a specific lead or order, open its record and choose “Ask about this record”.</p></div>'}${work.context&&!locked?'<button type="button" class="btn small" data-chat-action="general">Open general chat</button>':''}</div></div>`;
}
function chatLookupState(view){
  return view.lookup||(view.lookup={module:'orders',query:'',records:[],busy:false,notice:'',error:false,searched:false,hasMore:false});
}
function chatLookupHTML(view){
  const lookup=chatLookupState(view),modules=['orders','leads'].filter(module=>S.meta.chat?.contextModules?.includes(module));
  if(!modules.length)return '';
  if(!modules.includes(lookup.module))lookup.module=modules[0];
  const knowledge=[['all','All guidance'],['faq','FAQs'],['rebuttal','Rebuttals'],['history','History playbooks'],...(S.user?.role==='admin'?[['manage','Manage drafts'],['upload','Upload complete text'],['revisions','Saved revisions']]:[])];
  return `<section class="chat-lookup" aria-label="Find a record and company guidance"><details ${lookup.searched||lookup.busy||lookup.query?'open':''}><summary>${icon('search')} Find a lead or order</summary><p>Search a reference, part or customer. Results come from your permitted records, not an AI prediction. Sales and staff search their assignments; staff can also enter an exact department handoff record ID.</p><form id="chat-lookup-form" class="chat-lookup-form"><label>Workspace<select id="chat-lookup-module" ${lookup.busy?'disabled':''}>${modules.map(module=>`<option value="${module}" ${lookup.module===module?'selected':''}>${module==='orders'?'Orders':'Sales leads'}</option>`).join('')}</select></label><label>Search<input id="chat-lookup-query" value="${esc(lookup.query)}" maxlength="160" minlength="2" required autocomplete="off" ${lookup.busy?'disabled':''} placeholder="Reference, part or customer"></label><button class="btn small" type="submit" ${lookup.busy?'disabled':''}>${lookup.busy?'Searching…':'Find records'}</button></form><div aria-live="polite">${lookup.notice?chatNotice(lookup.notice,lookup.error):''}${lookup.records.map(row=>`<div class="chat-lookup-result"><div><strong>${esc(row.reference||row.id)}</strong><small>Record: ${esc(row.status||'Not recorded')} · Workflow: ${esc(row.workflowStatus||'Not recorded')}${row.paymentStatus?' · Payment: '+esc(row.paymentStatus):''}${row.vehicle?' · '+esc(row.vehicle):''}</small></div><button class="btn small" type="button" data-chat-action="lookup-open" data-record-id="${esc(row.id)}">Ask about this record</button></div>`).join('')}${lookup.hasMore?'<p>More records match. Refine your search to find the correct record.</p>':''}</div></details><nav class="chat-guidance-links" aria-label="Company knowledge shortcuts">${knowledge.map(([key,label])=>`<button type="button" class="chat-source" data-route="knowledge/${key}">${label}</button>`).join('')}</nav></section>`;
}
async function chatLookup(view){
  if(!chatGuard(view))return;
  const lookup=chatLookupState(view),query=lookup.query.trim(),module=lookup.module;
  if(lookup.busy)return;
  if(!S.meta.chat?.contextModules?.includes(module)||query.length<2||query.length>160){lookup.notice='Enter 2–160 characters to search a permitted workspace.';lookup.error=true;chatPage(view);return;}
  lookup.busy=true;lookup.searched=true;lookup.records=[];lookup.hasMore=false;lookup.notice='';lookup.error=false;chatPage(view);
  try{
    const result=await api('/api/chat/record-lookup',{method:'POST',body:{module,query}});
    if(!chatGuard(view))return;
    if(!result||result.module!==module||!['mine','all'].includes(result.scope)||!Array.isArray(result.records)||result.records.length>5||typeof result.hasMore!=='boolean'||typeof result.totalsComplete!=='boolean'||result.records.some(row=>!row||!chatId(row.id,200)||!['reference','status','paymentStatus','workflowStatus','vehicle','updatedAt'].every(key=>chatText(row[key],600))))throw new Error('The record search response could not be verified.');
    lookup.records=result.records;lookup.hasMore=result.hasMore;
    lookup.notice=(!result.totalsComplete?'Manual-record storage is unavailable; results may be incomplete. ':'')+(!result.records.length?'No accessible matching records found.':'Select the matching record to start a record-specific conversation.');
  }catch(error){if(!chatGuard(view))return;if(error?.status===401){chatHandleDenied(error,view,view.work);return;}lookup.notice=chatSafeError(error);lookup.error=true;}
  finally{lookup.busy=false;if(chatGuard(view))chatPage(view);}
}

function chatPage(view){
  if(!chatGuard(view))return;
  const previousScroll=$('#chat-messages')?.scrollTop||0;
  const work=view.work,allowed=chatSendAllowed(work),availability=chatAvailability(work),pending=!!work.pending;
  const welcome=`<div class="chat-welcome"><span class="chat-welcome-mark">${icon('ai')}</span><p class="eyebrow">YOUR AUAPW ASSISTANT</p><h2>What would you like to work on?</h2><p>Ask a question, improve a reply, or prepare an email using your confirmed details and available company guidance.</p><div class="chat-starters">${CHAT_STARTERS.map(([label,,prompt],index)=>`<button type="button" data-chat-action="starter" data-starter="${index}" aria-label="Start: ${esc(label)}">${icon(index===1?'parts':'arrow')}<span>${esc(label)}</span><small>${esc(prompt.split('.')[0])}</small></button>`).join('')}</div></div>`;
  $('#page').innerHTML=pageHeader('AUAPW Assistant','A conversation space for questions, useful drafts and your next steps.','','AUAPW WORKSPACE')+`<div id="chat-workspace" class="chat-layout">${chatSidebar(view)}<section class="chat-main" aria-label="AUAPW conversation"><div class="chat-conversation-heading"><div><strong>${esc(companyText(work.thread?.title||'New conversation'))}</strong><span>${work.messages.length?'Saved to your account':'Start with a question or a quick prompt'}</span></div><span class="chat-draft-badge">${icon('shield')}You stay in control</span></div>${chatConfigurationHTML(work)}${chatLookupHTML(view)}<div id="chat-messages" class="chat-messages" role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions">${view.loadError?chatNotice(view.loadError,true):''}${work.messages.length?work.messages.map(message=>chatMessageHTML(work,message)).join(''):!pending&&!view.loadError?welcome:''}${chatPendingHTML(work)}</div><div class="chat-composer-wrap">${work.notice?chatNotice(work.notice,true):''}${availability?chatNotice(availability):''}<form id="chat-compose" class="chat-composer"><div class="chat-composer-controls"><label>Task<select id="chat-mode" ${pending?'disabled':''}>${chatOptions(CHAT_MODES,work.mode)}</select></label><label>Tone<select id="chat-tone" ${pending?'disabled':''}>${chatOptions(CHAT_TONES,work.tone)}</select></label></div><label class="sr-only" for="chat-message-input">Your message to AUAPW Assistant</label><textarea id="chat-message-input" maxlength="4000" rows="4" placeholder="Tell me what you need. Include the details I should use…" ${pending?'readonly':''}>${esc(work.draft)}</textarea><div class="chat-composer-footer"><span id="chat-message-count">${work.draft.length} / 4,000</span><button class="btn primary" id="chat-send" type="submit" ${!allowed?'disabled':''}>${icon('arrow')}Send message</button></div></form><p class="chat-composer-note">Review generated answers and verify part fitment, prices and policies before using them. Email drafts are sent only when you choose Send in your email app.</p></div></section></div>`;
  chatBind(view);
  $('#chat-messages').scrollTop=previousScroll;
}
function chatBind(view){
  const root=$('#chat-workspace'),work=view.work;
  root.onclick=event=>{const target=event.target.closest?.('[data-chat-action]');if(!target||!root.contains(target))return;event.preventDefault();if(chatGuard(view))void chatAction(view,target.dataset);};
  root.oninput=event=>{
    if(!chatGuard(view))return;
    const target=event.target;
    if(target.id==='chat-lookup-query'&&!chatLookupState(view).busy)chatLookupState(view).query=target.value.slice(0,160);
    if(target.id==='chat-message-input'&&!work.pending){work.draft=target.value.slice(0,4000);$('#chat-message-count').textContent=work.draft.length+' / 4,000';}
    if(target.dataset?.chatEmailField){const holder=target.closest('[data-chat-email]'),draft=work.emailEdits.get(holder?.dataset.chatEmail);if(!draft)return;const key=target.dataset.chatEmailField;if(!['recipient','subject','body'].includes(key))return;draft[key]=target.value;draft.preview=false;draft.error='';const preview=holder.querySelector('.chat-email-preview');if(preview)preview.remove();}
  };
  $('#chat-mode').onchange=event=>{if(chatGuard(view)&&!work.pending&&CHAT_MODES.some(([key])=>key===event.target.value))work.mode=event.target.value;};
  $('#chat-tone').onchange=event=>{if(chatGuard(view)&&!work.pending&&CHAT_TONES.some(([key])=>key===event.target.value))work.tone=event.target.value;};
  $('#chat-provider').onchange=event=>{if(chatGuard(view)&&!work.threadId&&!work.pending&&chatProviders().some(provider=>provider.id===event.target.value&&provider.available)){work.provider=event.target.value;work.notice='';chatPage(view);}};
  const lookupForm=$('#chat-lookup-form'),lookupModule=$('#chat-lookup-module');
  if(lookupForm&&lookupModule){
    lookupModule.onchange=event=>{if(chatGuard(view)&&!chatLookupState(view).busy&&S.meta.chat?.contextModules?.includes(event.target.value)){const lookup=chatLookupState(view);lookup.module=event.target.value;lookup.records=[];lookup.notice='';lookup.hasMore=false;lookup.searched=false;chatPage(view);}};
    lookupForm.onsubmit=event=>{event.preventDefault();if(chatGuard(view))void chatLookup(view);};
  }
  $('#chat-compose').onsubmit=event=>{event.preventDefault();if(chatGuard(view))void chatSend(view);};
}
function chatScroll(view){if(!chatCurrent(view))return;const log=$('#chat-messages');if(log)log.scrollTop=log.scrollHeight;}
async function chatCopy(view,value,label){
  if(!chatGuard(view))return;
  try{await navigator.clipboard.writeText(value);if(chatGuard(view))toast(label+' copied.');}catch{if(chatGuard(view))toast('Copy is unavailable in this browser. Select and copy the text directly.',true);}
}
async function chatAction(view,data){
  if(!chatGuard(view))return;
  const work=view.work,action=data.chatAction;
  if(action==='new'){
    const unsaved=[...CHAT.work.values()].find(item=>!item.threadId&&item.pending);
    if(unsaved){toast('Check the pending new conversation before starting another.',true);navigate(chatContextRoute(unsaved.context));return;}
    CHAT.work.delete('new');navigate(chatRoute());return;
  }
  if(action==='lookup-open'){const lookup=chatLookupState(view);if(!lookup.busy&&lookup.records.some(row=>row.id===data.recordId))navigate(chatContextRoute({module:lookup.module,recordId:data.recordId}));return;}
  if(action==='general'){if(!work.pending&&!work.threadId)navigate(chatRoute());return;}
  if(action==='thread'){if(CHAT_UUID.test(data.thread))navigate(chatRoute(data.thread));return;}
  if(action==='starter'){
    if(work.pending)return;
    const starter=CHAT_STARTERS[Number(data.starter)];if(!starter)return;
    if(work.draft.trim()){toast('Your current message has been kept. Clear it before choosing a quick prompt.');return;}
    work.mode=starter[1];work.draft=starter[2];work.notice='';chatPage(view);$('#chat-message-input').focus();return;
  }
  if(action==='check'){await chatCheck(view);return;}
  if(action==='retry-same'){await chatRetrySame(view);return;}
  const message=work.messages.find(item=>item.id===data.message&&item.role==='assistant'&&item.status==='completed');
  if(!message)return;
  if(action==='copy-reply'){await chatCopy(view,message.content,'Response');return;}
  if(!message.emailDraft)return;
  const draft=chatEmailValues(work,message);
  if(action==='copy-subject'){await chatCopy(view,draft.subject,'Subject');return;}
  if(action==='copy-email'){await chatCopy(view,draft.body,'Message');return;}
  if(action==='preview-email'){try{chatEmailLink(draft);draft.preview=true;draft.error='';}catch(error){draft.error=error.message;draft.preview=false;}chatPage(view);}
}
function chatReceipt(raw,pending){
  if(!raw||raw.ok!==true||raw.requestId!==pending.requestId||!CHAT_UUID.test(raw.threadId)||(pending.threadId&&raw.threadId!==pending.threadId)||!['completed','pending','failed'].includes(raw.status))throw new Error('The response does not match this conversation and message. Check its saved status.');
  if(!CHAT_PROVIDERS.some(([id])=>id===raw.provider)||raw.provider!==pending.provider||!chatContextEqual(chatContext(raw.context),pending.context))throw new Error('The response does not match the chosen AI service and record context. Check its saved status.');
  if(raw.status==='completed'){
    const message=chatMessage(raw.message,true);
    if(message.requestId!=null&&message.requestId!==pending.requestId)throw new Error('The saved answer belongs to a different message.');
    return {...raw,message:{...message,requestId:pending.requestId,status:'completed'}};
  }
  if(raw.status==='failed'&&!chatText(raw.error,600))throw new Error('The saved response status could not be verified.');
  return raw;
}
function chatConversation(raw,id){
  const thread=chatThread(raw?.thread);
  if(thread.id!==id||typeof raw.canSend!=='boolean'||!Array.isArray(raw.messages)||raw.messages.length>100)throw new Error('The requested conversation could not be verified.');
  return {thread,messages:raw.messages.map(message=>chatMessage(message)),canSend:raw.canSend};
}
function chatAcceptConversation(work,result){
  work.thread=result.thread;work.provider=result.thread.provider;work.context=result.thread.context?Object.freeze({...result.thread.context}):null;work.messages=result.messages;work.canSend=result.canSend;work.loaded=true;
  const emailIds=new Set(result.messages.filter(message=>message.status==='completed'&&message.emailDraft).map(message=>message.id));
  for(const key of work.emailEdits.keys())if(!emailIds.has(key))work.emailEdits.delete(key);
  if(result.thread.pendingRequestId&&!work.pending)work.pending={owner:CHAT.owner,requestId:result.thread.pendingRequestId,threadId:work.threadId,provider:work.provider,context:work.context,payload:null,phase:'pending',note:'This conversation has a response in progress. Check the saved result.'};
}
async function chatRefreshTerminal(work,pending,view,revision){
  try{
    const raw=await api('/api/chat/threads/'+encodeURIComponent(work.threadId));
    if(!chatOwned(work)||work.revision!==revision||work.pending)return;
    const result=chatConversation(raw,work.threadId);
    if(result.thread.provider!==pending.provider||!chatContextEqual(result.thread.context,pending.context))throw new Error('The saved conversation configuration could not be verified.');
    if(!result.messages.some(message=>message.role==='assistant'&&message.requestId===pending.requestId&&['completed','failed','unavailable'].includes(message.status)))throw new Error('The saved conversation has not confirmed this finished response yet.');
    chatAcceptConversation(work,result);
  }catch(error){
    if(chatHandleDenied(error,view,work)||!chatOwned(work)||work.revision!==revision||work.pending)return;
    work.canSend=false;
    if(error?.status===404){work.messages=[];work.emailEdits.clear();}
    work.notice=(work.notice?work.notice+' ':'')+chatSafeError(error)+' Reopen this conversation before sending another message.';
  }
}
async function chatApplyReceipt(work,pending,raw,view){
  if(!chatOwned(work)||work.pending!==pending)return;
  const receipt=chatReceipt(raw,pending),wasNew=!work.threadId;
  work.revision++;
  work.threadId=receipt.threadId;
  if(wasNew){CHAT.work.delete(work.key);work.key=receipt.threadId;CHAT.work.set(work.key,work);}
  pending.threadId=receipt.threadId;
  if(receipt.status==='pending'){pending.phase='pending';pending.note='The server accepted your message. Check again for the saved answer.';}
  else if(receipt.status==='failed'){
    work.pending=null;work.notice=companyText(receipt.error||'The assistant could not complete this response. Your message has been kept.');work.canSend=false;
    if(pending.payload)work.draft=pending.payload.message;
  }else{
    if(pending.payload&&!work.messages.some(message=>message.role==='user'&&message.requestId===pending.requestId))work.messages.push({id:'user-'+pending.requestId,requestId:pending.requestId,role:'user',content:pending.payload.message,status:'completed',mode:pending.payload.mode,tone:pending.payload.tone});
    work.messages=work.messages.filter(message=>!(message.role==='assistant'&&message.requestId===pending.requestId));work.messages.push(receipt.message);work.pending=null;work.draft='';work.notice='';work.canSend=false;
  }
  if(receipt.status!=='pending')await chatRefreshTerminal(work,pending,view,work.revision);
  const active=chatActiveView(work);
  if(active){
    if(wasNew){navigate(chatRoute(receipt.threadId));return;}
    chatPage(active);chatScroll(active);
  }
}
function chatHandleDenied(error,view,work){
  if(![401,403].includes(error?.status))return false;
  if(!chatOwned(work))return true;
  const display=!!CHAT.view&&chatCurrent(CHAT.view);
  work.pending=null;work.messages=[];work.draft='';work.emailEdits.clear();work.notice='Conversation access is no longer available. Refresh the portal to check your account.';work.canSend=false;
  clearChatSession();
  if(display)$('#page').innerHTML=pageHeader('Conversation access unavailable','Refresh the portal to check your current account access.')+chatNotice('Private conversation text and email drafts have been cleared from this browser session.',true);
  return true;
}
async function chatSend(view){
  if(!chatGuard(view)||!chatSendAllowed(view.work))return;
  const work=view.work,message=work.draft.trim();
  if(!message||message.length>4000){work.notice='Enter a message containing 1–4,000 characters.';chatPage(view);return;}
  const payload=Object.freeze({...(work.threadId?{threadId:work.threadId}:{provider:work.provider,...(work.context?{context:Object.freeze({...work.context})}:{})}),requestId:crypto.randomUUID(),message,mode:work.mode,tone:work.tone});
  const pending={owner:CHAT.owner,requestId:payload.requestId,threadId:work.threadId,provider:work.provider,context:work.context,payload,phase:'sending',note:''};
  work.pending=pending;work.notice='';chatPage(view);chatScroll(view);
  try{const receipt=await api('/api/chat/messages',{method:'POST',body:payload});await chatApplyReceipt(work,pending,receipt,view);}
  catch(error){
    if(chatHandleDenied(error,view,work)||!chatOwned(work)||work.pending!==pending)return;
    if([400,404,409,429].includes(error?.status)){
      work.pending=null;work.notice=error.status===429?'The assistant usage limit has been reached. Your message is kept; try again when the limit resets.':chatSafeError(error);
    }else{pending.phase='uncertain';pending.note=error.status===503?'The assistant is unavailable or the response could not be confirmed. Your message is kept. Check its saved status before sending again.':chatSafeError(error);}
    const active=chatActiveView(work);if(active)chatPage(active);
  }
}
async function chatCheck(view){
  if(!chatGuard(view))return;
  const work=view.work,pending=work.pending;if(!pending||['sending','checking'].includes(pending.phase))return;
  pending.phase='checking';pending.note='';pending.canRetry=false;chatPage(view);
  try{const receipt=await api('/api/chat/requests/'+encodeURIComponent(pending.requestId));await chatApplyReceipt(work,pending,receipt,view);}
  catch(error){
    if(chatHandleDenied(error,view,work)||!chatOwned(work)||work.pending!==pending)return;
    pending.phase='uncertain';pending.canRetry=error.status===404&&!!pending.payload;pending.note=error.status===404?'No saved response was found yet. Your original message is retained. You can check again or explicitly retry the same request reference.':chatSafeError(error);
    const active=chatActiveView(work);if(active)chatPage(active);
  }
}
async function chatRetrySame(view){
  if(!chatGuard(view))return;
  const work=view.work,pending=work.pending;
  if(!pending?.canRetry||!pending.payload||['sending','checking'].includes(pending.phase))return;
  pending.phase='sending';pending.canRetry=false;pending.note='';chatPage(view);
  try{const receipt=await api('/api/chat/messages',{method:'POST',body:pending.payload});await chatApplyReceipt(work,pending,receipt,view);}
  catch(error){
    if(chatHandleDenied(error,view,work)||!chatOwned(work)||work.pending!==pending)return;
    pending.phase='uncertain';pending.note=chatSafeError(error);const active=chatActiveView(work);if(active)chatPage(active);
  }
}
async function renderChatWorkspace(input={}){
  const owner=chatClaimOwner(),params=new URLSearchParams(input.params||''),id=params.get('thread');
  const view={owner,epoch:++CHAT.epoch,requestId:input.requestId??S.request,work:null,historyError:'',loadError:''};CHAT.view=view;
  if(!owner)return;
  if(!chatCanRead()){$('#page').innerHTML=pageHeader('AUAPW Assistant','Conversation access is not available to this account.')+chatNotice('Sign in with an eligible AUAPW team account.',true);return;}
  if(id&&!CHAT_UUID.test(id)){$('#page').innerHTML=pageHeader('Conversation unavailable','Choose a saved conversation or start a new one.')+chatNotice('This conversation link is not valid.',true);return;}
  let context=null;
  try{if(!id&&(params.has('module')||params.has('recordId'))){context=chatContext({module:params.get('module'),recordId:params.get('recordId')});if(!S.meta.chat?.contextModules?.includes(context.module))throw new Error('Record conversations are not available for this workspace.');}}
  catch(error){$('#page').innerHTML=pageHeader('Record conversation unavailable','Open an accessible lead or order and choose its assistant action.')+chatNotice(error.message,true);return;}
  const work=chatWork(id||chatNewKey(context),context);if(!id&&!work.pending&&CHAT_MODES.some(([key])=>key===params.get('mode')))work.mode=params.get('mode');view.work=work;const readRevision=work.revision;
  $('#page').innerHTML=pageHeader('AUAPW Assistant','Opening your conversation workspace…')+'<div id="chat-workspace" class="loading"><span class="spinner"></span>Loading your conversations</div>';
  const results=await Promise.allSettled([api('/api/chat/threads'),...(id?[api('/api/chat/threads/'+encodeURIComponent(id))]:[])]);
  if(!chatGuard(view))return;
  try{
    if(results[0].status==='fulfilled'){
      const list=results[0].value;
      if(!list||typeof list.storageReady!=='boolean'||!Array.isArray(list.threads)||list.threads.length>100)throw new Error('The conversation list could not be verified.');
      CHAT.threads=list.threads.map(chatThread);S.meta.chat.storageReady=list.storageReady;
    }else{view.historyError='Saved conversations could not be loaded. '+chatSafeError(results[0].reason);if([401,403].includes(results[0].reason?.status)){chatHandleDenied(results[0].reason,view,work);return;}}
    if(id&&work.revision===readRevision){
      if(results[1].status==='rejected')throw results[1].reason;
      const result=chatConversation(results[1].value,id),{thread,messages}=result;
      chatAcceptConversation(work,result);
      if(work.pending&&!thread.pendingRequestId&&messages.some(message=>message.role==='assistant'&&message.requestId===work.pending.requestId&&['completed','failed','unavailable'].includes(message.status))){work.pending=null;work.draft='';}
    }
    chatPage(view);if(work.messages.length)chatScroll(view);
  }catch(error){
    if(chatHandleDenied(error,view,work)||!chatGuard(view))return;
    view.loadError=chatSafeError(error);work.canSend=false;work.messages=[];work.emailEdits.clear();chatPage(view);
  }
}
