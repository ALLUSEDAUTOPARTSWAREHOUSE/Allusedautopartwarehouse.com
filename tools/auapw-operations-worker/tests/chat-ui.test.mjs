import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';

const source=readFileSync(new URL('../src/chat-ui.js',import.meta.url),'utf8');
const style=readFileSync(new URL('../src/chat-ui.css',import.meta.url),'utf8');
const threadId='46acc08a-6be0-4ea3-b4d0-9e9407b05b62';
const anotherId='fc38d161-64f0-4d93-8579-4184f0646ac4';
const messageId='a641022c-0fc4-4d41-a705-af0ba856df6e';
const requestId='a9a455db-c6c6-4e89-bbcd-dcd5da9f4bb9';
const plain=value=>JSON.parse(JSON.stringify(value));
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const thread=(id=threadId,extra={})=>({id,title:'Fixture conversation',createdAt:'2026-11-28T20:00:00Z',updatedAt:'2026-11-28T20:00:00Z',turnCount:1,pendingRequestId:null,canSend:true,provider:'built_in',providerLabel:'AUAPW Assistant',context:null,...extra});
const message=(extra={})=>({id:messageId,requestId,role:'assistant',content:'A factual fixture reply.',status:'completed',mode:'chat',tone:'professional',sources:[],createdAt:'2026-11-28T20:00:00Z',...extra});
const reply=(payload,extra={})=>({ok:true,threadId:payload.threadId||threadId,requestId:payload.requestId,provider:payload.provider||'built_in',context:payload.context||null,status:'completed',message:message({requestId:payload.requestId}),...extra});

function harness(responder){
  const nodes=new Map(),calls=[],navigations=[],notices=[],copies=[];
  function node(selector){
    if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',value:'',dataset:{},scrollTop:0,scrollHeight:1000,
      focus(){this.focused=true;},contains:()=>true,querySelector:()=>null,querySelectorAll:()=>[],remove(){this.removed=true;}});
    return nodes.get(selector);
  }
  const S={user:{id:'fixture-sales',email:'sales@example.invalid',role:'sales'},request:1,meta:{identityMode:'individual account',chat:{canRead:true,canSend:true,storageReady:true,modelReady:true,defaultProvider:'built_in',contextModules:['leads','orders'],providers:[{id:'built_in',label:'AUAPW Assistant',configured:true,available:true,reason:'Ready'},{id:'openai',label:'OpenAI',configured:false,available:false,reason:'Configure authorized access.'},{id:'anthropic',label:'Claude',configured:false,available:false,reason:'Configure authorized access.'}]}}};
  const defaultReply=path=>path==='/api/chat/threads'?{threads:[],storageReady:true}:{thread:thread(),messages:[],canSend:true};
  const context=vm.createContext({S,Map,Set,Object,Array,JSON,Intl,Date,URLSearchParams,crypto:{randomUUID},console,
    $:node,$$:()=>[],esc:escape,icon:name=>'<svg data-icon="'+escape(name)+'"></svg>',companyText:String,
    pageHeader:(title,description)=>'<h1>'+escape(title)+'</h1><p>'+escape(description)+'</p>',
    api:async(path,options={})=>{const call={path,method:options.method||'GET',body:options.body?plain(options.body):undefined};calls.push(call);return responder?responder(call,calls.length):defaultReply(path);},
    navigate:route=>navigations.push(route),toast:(text,error)=>notices.push({text,error}),
    navigator:{clipboard:{writeText:async value=>copies.push(value)}},
  });
  vm.runInContext(source+'\nglobalThis.chat={CHAT,S,renderChatWorkspace,pauseChatWorkspaceView,clearChatSession,chatSend,chatCheck,chatRetrySame,chatAction,chatPage,chatEmailLink,chatEmailPreview,chatMessageHTML,chatReceipt,chatSendAllowed,chatRecordAction,chatContextRoute,chatLookup,chatLookupState};',context);
  return {...context.chat,node,calls,navigations,notices,copies,context};
}
async function open(h,id){await h.renderChatWorkspace({params:id?new URLSearchParams({thread:id}):'',requestId:h.S.request});return h.CHAT.view;}
function statusError(status,message='Fixture unavailable'){return Object.assign(new Error(message),{status});}

test('workspace has accessible conversation, composer, saved history and quick prompts without any automatic message',async()=>{
  const h=harness();await open(h);
  const html=h.node('#page').innerHTML;
  for(const text of ['AUAPW Assistant','Your conversations','New conversation','Customer reply','Parts fitment checklist','Handle an objection','Email follow-up','role="log"','maxlength="4000"','Send message'])assert.ok(html.includes(text),text);
  assert.deepEqual(h.calls.map(call=>call.method),['GET']);
  assert.match(html,/Email drafts are sent only when you choose Send in your email app/);
  assert.match(html,/OpenAI · Not connected/);assert.match(html,/Claude · Not connected/);assert.doesNotMatch(html,/type="password"|API key/);
  assert.match(style,/@media\(max-width:900px\)/);assert.match(style,/@media\(max-width:480px\)/);
  assert.doesNotMatch(source,/localStorage|sessionStorage|innerHTML\s*=\s*message\.content|on(?:click|input)=['"]/);
});

test('explicit send freezes one bounded request and renders a verified response',async()=>{
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread()],storageReady:true}:call.method==='POST'?reply(call.body):{thread:thread(),messages:[],canSend:true});
  const view=await open(h,threadId);view.work.draft='Please check this confirmed information.';view.work.mode='rewrite';view.work.tone='concise';
  await h.chatSend(view);
  const sent=h.calls.filter(call=>call.method==='POST');assert.equal(sent.length,1);
  assert.equal(sent[0].path,'/api/chat/messages');assert.equal(sent[0].body.threadId,threadId);assert.equal(sent[0].body.mode,'rewrite');assert.equal(sent[0].body.tone,'concise');
  assert.match(sent[0].body.requestId,/^[a-f0-9-]{36}$/);assert.equal(view.work.draft,'');assert.equal(view.work.messages.length,2);assert.equal(view.work.pending,null);
  assert.match(h.node('#page').innerHTML,/A factual fixture reply/);
});

test('in-flight send cannot be duplicated and uncertain recovery performs GET only',async()=>{
  let resolvePost,saved;
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[thread()],storageReady:true};
    if(call.path.includes('/api/chat/threads/'))return {thread:thread(),messages:[],canSend:true};
    if(call.method==='POST'){saved=reply(call.body);return new Promise((resolve,reject)=>{resolvePost=()=>reject(new Error('Connection interrupted'));});}
    return saved;
  });
  const view=await open(h,threadId);view.work.draft='Keep this exact question.';
  const running=h.chatSend(view);await h.chatSend(view);
  const pending=view.work.pending;assert.equal(Object.isFrozen(pending.payload),true);
  assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
  resolvePost();await running;assert.equal(pending.phase,'uncertain');assert.equal(view.work.draft,'Keep this exact question.');
  await h.chatCheck(view);
  assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
  assert.equal(h.calls.filter(call=>call.path==='/api/chat/requests/'+pending.requestId).length,1);assert.equal(h.calls.at(-1).path,'/api/chat/threads/'+threadId);assert.equal(view.work.pending,null);
});

test('a missing receipt enables only an explicit retry with the immutable original request',async()=>{
  let posts=0;
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[thread()],storageReady:true};
    if(call.path.includes('/api/chat/threads/'))return {thread:thread(),messages:[],canSend:true};
    if(call.method==='POST'){if(++posts===1)throw new Error('Interrupted');return reply(call.body);}
    throw statusError(404,'No receipt');
  });
  const view=await open(h,threadId);view.work.draft='Do not duplicate this.';await h.chatSend(view);
  const payload=view.work.pending.payload;await h.chatCheck(view);assert.equal(posts,1);assert.equal(view.work.pending.canRetry,true);
  await h.chatRetrySame(view);assert.equal(posts,2);
  assert.deepEqual(h.calls.filter(call=>call.method==='POST').map(call=>call.body),[plain(payload),plain(payload)]);
});

test('mismatched receipts never display an unverified answer',async()=>{
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread()],storageReady:true}:call.method==='POST'?reply(call.body,{threadId:anotherId}):{thread:thread(),messages:[],canSend:true});
  const view=await open(h,threadId);view.work.draft='A private question';await h.chatSend(view);
  assert.equal(view.work.pending.phase,'uncertain');assert.equal(view.work.messages.length,0);assert.doesNotMatch(h.node('#page').innerHTML,/A factual fixture reply/);
});

test('new conversations use the exact saved thread URL after success',async()=>{
  const h=harness(call=>call.method==='POST'?reply(call.body):{threads:[],storageReady:true});
  const view=await open(h);view.work.draft='Start a conversation.';await h.chatSend(view);
  assert.deepEqual(h.navigations,['assistant/chat?thread='+threadId]);assert.equal(h.CHAT.work.get(threadId),view.work);assert.equal(h.CHAT.work.has('new'),false);
});

test('pending conversations can be recovered after opening history without reposting the message',async()=>{
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread(threadId,{pendingRequestId:requestId,canSend:false})],storageReady:true}:call.path.includes('/api/chat/requests/')?reply({requestId,threadId}):{thread:thread(threadId,{pendingRequestId:requestId,canSend:false}),messages:[],canSend:false});
  const view=await open(h,threadId);assert.equal(view.work.pending.payload,null);assert.equal(view.work.pending.requestId,requestId);
  await h.chatCheck(view);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);assert.equal(view.work.pending,null);assert.equal(view.work.messages.length,1);
});

test('failed inference and usage limits preserve the prompt and never fabricate a reply',async()=>{
  for(const failure of ['failed',429,503]){
    const h=harness(call=>{
      if(call.path==='/api/chat/threads')return {threads:[thread()],storageReady:true};
      if(call.method==='POST'){if(failure==='failed')return reply(call.body,{status:'failed',message:undefined,error:'The assistant could not complete the response.'});throw statusError(failure);}
      return {thread:thread(),messages:[],canSend:true};
    });
    const view=await open(h,threadId);view.work.draft='Preserve this text.';await h.chatSend(view);
    assert.equal(view.work.draft,'Preserve this text.');assert.equal(view.work.messages.length,0);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
    if(failure===503)assert.equal(view.work.pending.phase,'uncertain');else assert.equal(view.work.pending,null);
  }
});

test('route cancellation prevents late responses from replacing another workspace or navigating',async()=>{
  let resolvePost,captured;
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[],storageReady:true}:call.method==='POST'?new Promise(resolve=>{captured=call.body;resolvePost=resolve;}):{thread:thread(),messages:[message({requestId:captured.requestId})],canSend:true});
  const view=await open(h);view.work.draft='A question in another view.';const waiting=h.chatSend(view);
  h.pauseChatWorkspaceView();h.S.request++;h.node('#page').innerHTML='<h1>Orders</h1>';
  resolvePost(reply(captured));await waiting;
  assert.equal(h.node('#page').innerHTML,'<h1>Orders</h1>');assert.equal(h.navigations.length,0);
});

test('the twentieth completed turn adopts server canSend=false without posting a twenty-first turn',async()=>{
  let sent;
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[thread(threadId,{turnCount:19})],storageReady:true};
    if(call.method==='POST'){sent=call.body;return reply(sent);}
    return {thread:thread(threadId,{turnCount:sent?20:19,canSend:!sent}),messages:sent?[{id:sent.requestId+':user',requestId:sent.requestId,role:'user',content:sent.message,status:'completed'},message({requestId:sent.requestId})]:[],canSend:!sent};
  });
  const view=await open(h,threadId);view.work.draft='The twentieth message.';await h.chatSend(view);
  assert.equal(view.work.thread.turnCount,20);assert.equal(view.work.canSend,false);assert.equal(h.chatSendAllowed(view.work),false);
  assert.match(h.node('#page').innerHTML,/id="chat-send"[^>]*disabled/);
  view.work.draft='This must not become a twenty-first POST.';await h.chatSend(view);
  assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
});

test('failed receipt recovery replaces a reloaded pending placeholder with the canonical failure',async()=>{
  let finished=false;
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[thread(threadId,{pendingRequestId:requestId,canSend:false})],storageReady:true};
    if(call.path.includes('/api/chat/requests/')){finished=true;return {ok:true,threadId,requestId,provider:'built_in',context:null,status:'failed',error:'The assistant request timed out.'};}
    return {thread:thread(threadId,{pendingRequestId:finished?null:requestId,canSend:finished}),messages:[message({id:requestId+':assistant',status:finished?'failed':'pending',content:finished?'The assistant request timed out.':'Preparing your reply…'})],canSend:finished};
  });
  const view=await open(h,threadId);assert.match(h.node('#page').innerHTML,/Preparing your reply/);
  await h.chatCheck(view);
  assert.equal(view.work.pending,null);assert.equal(view.work.messages[0].status,'failed');assert.equal(view.work.canSend,true);
  assert.doesNotMatch(h.node('#page').innerHTML,/Preparing your reply|still being prepared/);assert.match(h.node('#page').innerHTML,/No response saved/);
  assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
});

test('terminal reconciliation applies knowledge withdrawal before rendering the saved email',async()=>{
  let sent;
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[thread()],storageReady:true};
    if(call.method==='POST'){sent=call.body;return reply(sent,{message:message({requestId:sent.requestId,emailDraft:{subject:'WITHDRAWN_SUBJECT',body:'WITHDRAWN_BODY'}})});}
    return {thread:thread(),messages:sent?[message({requestId:sent.requestId,status:'unavailable',content:'This published guidance was withdrawn.'})]:[],canSend:true};
  });
  const view=await open(h,threadId);view.work.draft='Use current published guidance.';await h.chatSend(view);
  assert.equal(view.work.messages[0].status,'unavailable');assert.equal(view.work.emailEdits.size,0);assert.doesNotMatch(h.node('#page').innerHTML,/WITHDRAWN_SUBJECT|WITHDRAWN_BODY/);
});

test('an unavailable canonical read keeps sending disabled and does not restart inference',async()=>{
  let sent;
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[thread()],storageReady:true};
    if(call.method==='POST'){sent=call.body;return reply(sent);}
    if(sent)throw statusError(503,'Saved conversation could not be refreshed.');
    return {thread:thread(),messages:[],canSend:true};
  });
  const view=await open(h,threadId);view.work.draft='One request only.';await h.chatSend(view);
  assert.equal(view.work.pending,null);assert.equal(view.work.canSend,false);assert.match(view.work.notice,/Reopen this conversation/);
  assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.match(h.node('#page').innerHTML,/A factual fixture reply/);
});

test('a terminal thread refresh cannot restore private text after the account changes',async()=>{
  let sent,release,started;const refreshing=new Promise(resolve=>{started=resolve;});
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[],storageReady:true};
    if(call.method==='POST'){sent=call.body;return reply(sent);}
    if(sent){started();return new Promise(resolve=>{release=resolve;});}
    return {thread:thread(),messages:[],canSend:true};
  });
  const first=await open(h,threadId);first.work.draft='PRIVATE_PREVIOUS_ACCOUNT';const waiting=h.chatSend(first);await refreshing;
  h.S.user={id:'new-owner',email:'new@example.invalid',role:'sales'};h.S.request++;const current=await open(h);current.work.draft='New owner draft';
  release({thread:thread(),messages:[message({requestId:sent.requestId,content:'PRIVATE_PREVIOUS_REPLY'})],canSend:true});await waiting;
  assert.equal(h.CHAT.view,current);assert.equal(current.work.draft,'New owner draft');assert.equal(current.work.messages.length,0);assert.doesNotMatch(h.node('#page').innerHTML,/PRIVATE_PREVIOUS/);assert.equal(h.navigations.length,0);
});

test('returning to a pending thread receives its result without a stale loading state',async()=>{
  let resolvePost,captured;
  const h=harness(call=>{
    if(call.path==='/api/chat/threads')return {threads:[thread()],storageReady:true};
    if(call.method==='POST')return new Promise(resolve=>{captured=call.body;resolvePost=resolve;});
    return {thread:thread(threadId,{pendingRequestId:captured?.requestId||null,canSend:!captured}),messages:[],canSend:!captured};
  });
  const first=await open(h,threadId);first.work.draft='Keep following this reply.';const waiting=h.chatSend(first);
  h.pauseChatWorkspaceView();h.S.request++;const current=await open(h,threadId);
  resolvePost(reply(captured));await waiting;
  assert.equal(h.CHAT.view,current);assert.equal(current.work.pending,null);assert.match(h.node('#page').innerHTML,/A factual fixture reply/);assert.doesNotMatch(h.node('#page').innerHTML,/Working on your response/);
});

test('identity and role changes clear drafts and ignore old responses without erasing a new owner',async()=>{
  let resolvePost,captured;
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[],storageReady:true}:new Promise(resolve=>{captured=call.body;resolvePost=resolve;}));
  const first=await open(h);first.work.draft='Private original account text';const waiting=h.chatSend(first);
  h.S.user={id:'another-user',email:'another@example.invalid',role:'staff'};h.S.request++;
  const second=await open(h);second.work.draft='A different account draft';
  resolvePost(reply(captured));await waiting;
  assert.equal(h.CHAT.view,second);assert.equal(second.work.draft,'A different account draft');assert.equal(second.work.messages.length,0);assert.equal(h.navigations.length,0);
  h.S.user.role='manager';h.S.request++;const third=await open(h);assert.equal(third.work.draft,'');assert.equal(third.work.emailEdits.size,0);
  h.clearChatSession();assert.equal(h.CHAT.work.size,0);assert.equal(h.CHAT.owner,null);
});

test('drafts and editable email recipients stay isolated between threads',async()=>{
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread(),thread(anotherId)],storageReady:true}:{thread:thread(call.path.split('/').at(-1)),messages:[message({emailDraft:{subject:'Draft subject',body:'Draft message'}})],canSend:true});
  const a=await open(h,threadId);a.work.draft='First draft';a.work.emailEdits.get(messageId).recipient='first@example.invalid';
  h.pauseChatWorkspaceView();h.S.request++;const b=await open(h,anotherId);
  assert.equal(b.work.draft,'');assert.equal(b.work.emailEdits.get(messageId).recipient,'');
  b.work.draft='Second draft';h.pauseChatWorkspaceView();h.S.request++;const again=await open(h,threadId);
  assert.equal(again.work.draft,'First draft');assert.equal(again.work.emailEdits.get(messageId).recipient,'first@example.invalid');
  assert.equal(h.calls.some(call=>JSON.stringify(call.body||'').includes('first@example.invalid')),false);
});

test('all reply, citation and editable email content is escaped and links only open knowledge routes',async()=>{
  const hostile='<img src=x onerror=alert(1)>',quoted='\"><svg onload=alert(1)>',h=harness();const view=await open(h);
  const html=h.chatMessageHTML(view.work,message({content:hostile,emailDraft:{subject:quoted,body:'</textarea>'+hostile},sources:[{id:quoted,title:hostile,sourceLabel:quoted,sourceUrl:'javascript:alert(1)'}]}));
  assert.doesNotMatch(html,/<img|<svg onload|javascript:/);assert.match(html,/&lt;img/);assert.match(html,/&lt;\/textarea&gt;/);assert.match(html,/data-route="knowledge\/all\?/);
});

test('withdrawn source responses remove their old email draft and recipient state',async()=>{
  let withdrawn=false;
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread()],storageReady:true}:{thread:thread(),messages:[withdrawn?message({status:'unavailable',content:'This saved answer is unavailable.'}):message({emailDraft:{subject:'Private subject',body:'Private email body'}})],canSend:true});
  const initial=await open(h,threadId);initial.work.emailEdits.get(messageId).recipient='private@example.invalid';
  withdrawn=true;h.pauseChatWorkspaceView();h.S.request++;const updated=await open(h,threadId);
  assert.equal(updated.work.emailEdits.size,0);assert.doesNotMatch(h.node('#page').innerHTML,/Private subject|Private email body|private@example.invalid|Copy response/);
});

test('email preview uses explicit validation, safe encoding, and copy fallback for long drafts',async()=>{
  const h=harness();await open(h);
  const draft={recipient:'person@example.invalid',subject:'Part #42 & shipping',body:'Hello,\nPlease verify the details.'};
  assert.equal(h.chatEmailLink(draft),'mailto:person%40example.invalid?subject=Part%20%2342%20%26%20shipping&body=Hello%2C%0APlease%20verify%20the%20details.');
  assert.match(h.chatEmailPreview(draft),/Open email app/);assert.match(h.chatEmailPreview(draft),/choose Send yourself/);
  for(const recipient of ['', 'one@example.invalid,two@example.invalid','person@example.invalid\r\nBcc:other@example.invalid','<person@example.invalid>'])assert.throws(()=>h.chatEmailLink({...draft,recipient}));
  assert.throws(()=>h.chatEmailLink({...draft,subject:'Subject\r\nBcc: other'}));
  assert.throws(()=>h.chatEmailLink({...draft,body:'A'.repeat(2500)}),/Copy the subject and message/);
});

test('email copy reflects deliberate edits without sending or calling the assistant',async()=>{
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread()],storageReady:true}:{thread:thread(),messages:[message({emailDraft:{subject:'Original subject',body:'Original body'}})],canSend:true});
  const view=await open(h,threadId),draft=view.work.emailEdits.get(messageId);draft.subject='Edited subject';draft.body='Edited body';draft.recipient='recipient@example.invalid';
  const before=h.calls.length;await h.chatAction(view,{chatAction:'copy-subject',message:messageId});await h.chatAction(view,{chatAction:'copy-email',message:messageId});await h.chatAction(view,{chatAction:'preview-email',message:messageId});
  assert.deepEqual(h.copies,['Edited subject','Edited body']);assert.equal(h.calls.length,before);assert.match(h.node('#page').innerHTML,/mailto:recipient%40example.invalid/);
});

test('unavailable storage or model prevents a send while retaining typed text',async()=>{
  const h=harness();const view=await open(h);view.work.draft='Kept while unavailable.';
  h.S.meta.chat.modelReady=false;h.chatPage(view);await h.chatSend(view);assert.equal(view.work.draft,'Kept while unavailable.');assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
  assert.match(h.node('#page').innerHTML,/assistant is temporarily unavailable/);
  h.S.meta.chat.modelReady=true;h.S.meta.chat.storageReady=false;await h.chatSend(view);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
});

test('access denial clears private conversation text and email edits',async()=>{
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread()],storageReady:true}:call.method==='POST'?Promise.reject(statusError(403)):{thread:thread(),messages:[message({emailDraft:{subject:'Sensitive',body:'Sensitive body'}})],canSend:true});
  const view=await open(h,threadId);view.work.draft='Sensitive request';await h.chatSend(view);
  assert.equal(view.work.messages.length,0);assert.equal(view.work.emailEdits.size,0);assert.equal(view.work.draft,'');assert.equal(view.work.pending,null);assert.equal(view.work.canSend,false);
});

test('unconfigured external services are visibly not connected and cannot be selected or submitted',async()=>{
  const h=harness();const view=await open(h);view.work.draft='Preserve my question.';
  assert.match(h.node('#page').innerHTML,/<option value="openai"[^>]*disabled>OpenAI · Not connected/);
  h.node('#chat-provider').onchange({target:{value:'openai'}});assert.equal(view.work.provider,'built_in');
  view.work.provider='openai';h.chatPage(view);await h.chatSend(view);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);assert.equal(view.work.draft,'Preserve my question.');assert.match(h.node('#page').innerHTML,/OpenAI is not connected/);
});

test('new record conversations freeze their chosen configured service and exact record context',async()=>{
  let saved;
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[],storageReady:true}:call.method==='POST'?(saved=call.body,reply(saved)):{thread:thread(threadId,{provider:saved.provider,context:saved.context}),messages:[{id:'user-message',role:'user',requestId:saved.requestId,content:saved.message,status:'completed'},message({requestId:saved.requestId})],canSend:true});
  h.S.meta.chat.providers[1]={id:'openai',label:'OpenAI',configured:true,available:true,reason:'Ready'};
  await h.renderChatWorkspace({params:new URLSearchParams({module:'orders',recordId:'order/one?x=1&y=2'}),requestId:1});const view=h.CHAT.view;
  h.node('#chat-provider').onchange({target:{value:'openai'}});view.work.draft='Summarize the confirmed order details.';await h.chatSend(view);
  assert.equal(saved.provider,'openai');assert.deepEqual(saved.context,{module:'orders',recordId:'order/one?x=1&y=2'});assert.equal(view.work.context.recordId,saved.context.recordId);assert.equal(view.work.provider,'openai');assert.equal(h.navigations.at(-1),'assistant/chat?thread='+threadId);
});

test('saved provider and context are immutable in the composer and inherited on continuation',async()=>{
  const context={module:'leads',recordId:'lead-123'};let post;
  const h=harness(call=>call.path==='/api/chat/threads'?{threads:[thread(threadId,{provider:'anthropic',context})],storageReady:true}:call.method==='POST'?(post=call.body,reply(post,{provider:'anthropic',context})):{thread:thread(threadId,{provider:'anthropic',context}),messages:post?[message({requestId:post.requestId})]:[],canSend:true});
  h.S.meta.chat.providers[2]={id:'anthropic',label:'Claude',configured:true,available:true,reason:'Ready'};
  const view=await open(h,threadId);assert.equal(view.work.provider,'anthropic');assert.match(h.node('#page').innerHTML,/id="chat-provider" disabled/);
  h.node('#chat-provider').onchange({target:{value:'built_in'}});assert.equal(view.work.provider,'anthropic');view.work.draft='Help with the next step.';await h.chatSend(view);
  assert.equal(post.threadId,threadId);assert.equal(Object.hasOwn(post,'provider'),false);assert.equal(Object.hasOwn(post,'context'),false);assert.equal(view.work.provider,'anthropic');
});

test('new record drafts remain separate from other records and general chat',async()=>{
  const h=harness();const show=async id=>{await h.renderChatWorkspace({params:id?new URLSearchParams({module:'leads',recordId:id}):'',requestId:h.S.request});return h.CHAT.view;};
  const first=await show('lead-one');first.work.draft='Private first-lead question';const second=await show('lead-two');assert.equal(second.work.draft,'');second.work.draft='Second-lead question';const general=await show();assert.equal(general.work.draft,'');assert.equal(general.work.context,null);
  const again=await show('lead-one');assert.equal(again.work.draft,'Private first-lead question');assert.equal(again.work.context.recordId,'lead-one');
  const button=h.chatRecordAction('orders',{id:'order?<script>&"'});assert.doesNotMatch(button,/<script>/);assert.match(button,/module=orders&amp;recordId=/);assert.equal(h.chatRecordAction('users',{id:'x'}),'');
});

test('invalid or unsupported record context links cannot initiate a conversation or read',async()=>{
  for(const params of [{module:'users',recordId:'secret'},{module:'leads'},{recordId:'order-1'}]){const h=harness();await h.renderChatWorkspace({params:new URLSearchParams(params),requestId:1});assert.equal(h.calls.length,0);assert.match(h.node('#page').innerHTML,/Record conversation unavailable/);}
});

test('linked record inspection uses the permission-checked collaboration view for department access',async()=>{
  const h=harness();h.S.user.role='staff';h.S.meta.collaboration={canRead:true};await h.renderChatWorkspace({params:new URLSearchParams({module:'orders',recordId:'department-order'}),requestId:1});
  const html=h.node('#page').innerHTML;assert.match(html,/data-collaboration-record="true" data-collaboration-module="orders" data-collaboration-id="department-order"/);assert.doesNotMatch(html,/data-open-module="orders"/);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
});

test('receipts with a different AI service or record context never expose unverified output',async()=>{
  for(const override of [{provider:'openai'},{context:{module:'orders',recordId:'other-order'}}]){
    const h=harness(call=>call.method==='POST'?reply(call.body,override):{threads:[],storageReady:true});const view=await open(h);view.work.draft='Keep this prompt.';await h.chatSend(view);
    assert.equal(view.work.pending.phase,'uncertain');assert.equal(view.work.messages.length,0);assert.doesNotMatch(h.node('#page').innerHTML,/A factual fixture reply/);assert.equal(view.work.draft,'Keep this prompt.');
  }
});

test('record lookup uses a private POST, preserves drafts and opens only returned records',async()=>{
 const record={id:'fixture-order',reference:'ORDER-100',status:'shipped',paymentStatus:'paid',workflowStatus:'confirmed',vehicle:'',updatedAt:'2026-11-28'};
 const h=harness(call=>call.path==='/api/chat/threads'?{threads:[],storageReady:true}:{module:'orders',scope:'mine',records:[record],hasMore:false,totalsComplete:true});
 const view=await open(h);view.work.draft='Keep my question.';h.chatLookupState(view).query='ORDER-100';
 await h.chatLookup(view);
 assert.deepEqual(h.calls.at(-1),{path:'/api/chat/record-lookup',method:'POST',body:{module:'orders',query:'ORDER-100'}});
 assert.match(h.node('#page').innerHTML,/ORDER-100/);assert.match(h.node('#page').innerHTML,/shipped/);assert.match(h.node('#page').innerHTML,/FAQs/);
 assert.doesNotMatch(h.node('#page').innerHTML,/Manage drafts/);
 assert.equal(view.work.draft,'Keep my question.');
 await h.chatAction(view,{chatAction:'lookup-open',recordId:'unreturned'});assert.equal(h.navigations.length,0);
 await h.chatAction(view,{chatAction:'lookup-open',recordId:'fixture-order'});assert.equal(h.navigations.at(-1),'assistant/chat?module=orders&recordId=fixture-order');
 assert.equal(h.calls.filter(call=>call.path==='/api/chat/messages').length,0);
});
test('late lookup results cannot populate a signed-out or changed workspace',async()=>{
 let release;const h=harness(call=>call.path==='/api/chat/threads'?{threads:[],storageReady:true}:new Promise(resolve=>{release=resolve;}));
 const view=await open(h);h.chatLookupState(view).query='ORDER-100';const running=h.chatLookup(view);
 h.S.user=null;h.clearChatSession();release({module:'orders',scope:'mine',records:[{id:'private',reference:'PRIVATE_LOOKUP',status:'paid',paymentStatus:'paid',workflowStatus:'',vehicle:'',updatedAt:''}],hasMore:false,totalsComplete:true});
 await running;assert.doesNotMatch(h.node('#page').innerHTML,/PRIVATE_LOOKUP/);
});
