import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,webcrypto} from 'node:crypto';
import {getReviewConfiguration} from '../src/reviews.js';

const source=readFileSync(new URL('../src/reviews-ui.js',import.meta.url),'utf8');
const TIME='2026-11-28T12:00:00.000Z',VERSION='a'.repeat(64),UNIT='6a6515f5c4451f46c7e92bca';
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const decode=value=>String(value??'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&');
const empty=()=>({listingUrl:null,reviewUrl:null,placeId:null,businessUnitId:null,listingConfirmed:false,publicEnabled:false,apiEnabled:false});
const config=(provider,changes={})=>({...empty(),...(provider==='google'?{listingUrl:'https://www.google.com/maps/place/AUAPW',placeId:'ChIJ_fixture',listingConfirmed:true,apiEnabled:true}:provider==='trustpilot'?{listingUrl:'https://www.trustpilot.com/review/auapw.com',reviewUrl:'https://www.trustpilot.com/evaluate/auapw.com',businessUnitId:UNIT,listingConfirmed:true,publicEnabled:true}:{}),...changes});
const connection=(provider,changes={})=>({provider,label:provider,version:VERSION,values:config(provider),state:provider==='google'?'ready_to_check':provider==='trustpilot'?'link_only':'unconfigured',message:'Recorded provider configuration',updatedAt:TIME,lastCheckedAt:null,lastSuccessAt:null,lastResult:null,lastMessage:null,contentPolicy:'Exact provider content and attribution.',credentialPresent:provider==='google',...changes});
const review=(provider='google',changes={})=>({id:provider==='google'?'places/ChIJ_fixture/reviews/exact-one':'a'.repeat(24),provider,author:'Recorded public author',authorUrl:provider==='google'?'https://www.google.com/maps/contrib/123/reviews':'https://www.trustpilot.com/users/'+'b'.repeat(24),avatarUrl:provider==='google'?'https://lh3.googleusercontent.com/a-/fixture':null,rating:2,title:null,text:'\uFEFF  Full exact review\r\nAll words and spaces  ',originalText:'Original French words\r\n  ',language:'en',originalLanguage:'fr',publishedAt:TIME,sourceUrl:provider==='google'?'https://www.google.com/maps/reviews/data=!1m2':'https://www.trustpilot.com/reviews/'+'a'.repeat(24),visitMonth:'2026-10',...changes});
const feed=(provider='google',changes={})=>({provider,businessName:'Recorded business name',rating:3.4,totalReviews:17,reviews:[review(provider)],checkedAt:TIME,expiresAt:provider==='google'?null:'2026-11-29T12:00:00.000Z',source:provider,sourceUrl:config(provider).listingUrl,selection:provider==='google'?'Up to five relevance-selected reviews. No rating filter.':'Latest20 newest first. No rating filter.',limit:provider==='google'?5:20,hasMore:null,storage:provider==='google'?'live_only':'expires_within_24_hours',attributions:provider==='google'?[{label:'External attribution provider',url:'https://attribution.example.com/terms'}]:[{label:'Trustpilot',url:config(provider).listingUrl}],...changes});
const event=(changes={})=>({id:randomUUID(),provider:'trustpilot',actor_name:'Existing source recovery',actor_email:'',actor_role:'system',previous_version:null,next_version:VERSION,created_at:TIME,...changes});
const workspace=(changes={})=>({connections:['google','trustpilot','bbb'].map(provider=>connection(provider)),feeds:[],checkedAt:TIME,storageReady:true,canManage:true,canRefresh:true,publicLinksPath:'/reviews',history:[],credentialInstructions:{google:'Configure the server secret.',trustpilot:'Configure the server secret.',bbb:'Link only.'},dailyRequestLimit:100,...changes});
function loadReceipt(body,changes={}){return{requestId:body.requestId,intent:'load_reviews',provider:body.provider,operation:{requestId:body.requestId,provider:body.provider,status:'completed',message:'Provider read completed.',errorCode:null,startedAt:TIME,completedAt:TIME,leaseUntil:'2026-11-28T12:01:00.000Z'},connection:connection(body.provider,{version:body.expectedVersion,lastCheckedAt:TIME,lastSuccessAt:TIME,lastResult:'completed'}),feed:feed(body.provider),duplicate:false,message:'Provider read completed.',...changes};}

/** Executes production event handlers against a small deterministic DOM/API boundary. */
function fixture(handler){
  let html='',elements=[],state=workspace(),now=TIME,timerId=0;const byId=new Map(),calls=[],routes=[],toasts=[],clipboard=[],listeners=new Map(),timers=new Map();
  class Element{constructor(tag,attrs={}){this.tagName=tag;this.attrs=attrs;this.dataset={};for(const [key,value]of Object.entries(attrs))if(key.startsWith('data-'))this.dataset[key.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=value;this.disabled='disabled'in attrs;this.checked='checked'in attrs;this.value=attrs.value||'';this.textContent='';}focus(){this.focused=true;}scrollIntoView(){}}
  function parse(value){html=value;elements=[];byId.clear();byId.set('page',root);for(const match of value.matchAll(/<(input|button|form|pre|section|span|div|fieldset|a)\b([^>]*)>/g)){const attrs={};for(const attr of match[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g))attrs[attr[1]]=decode(attr[2]??'');const element=new Element(match[1],attrs),after=value.slice(match.index+match[0].length),end=after.indexOf('</'+match[1]+'>');if(end>=0)element.textContent=decode(after.slice(0,end).replace(/<[^>]+>/g,''));elements.push(element);if(attrs.id)byId.set(attrs.id,element);}}
  const root=new Element('div',{id:'page'});Object.defineProperty(root,'innerHTML',{get:()=>html,set:parse});byId.set('page',root);
  const all=selector=>{const attr=selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return attr?elements.filter(element=>attr[1]in element.attrs&&(attr[2]===undefined||element.attrs[attr[1]]===attr[2])):[];};
  const document={querySelector:selector=>selector.startsWith('#')?byId.get(selector.slice(1))||null:null,querySelectorAll:all,visibilityState:'visible',addEventListener:(name,handler)=>listeners.set(name,handler)};
  const S={user:{id:'admin-1',email:'admin@example.invalid',role:'admin'},request:0,meta:{reviews:{canRead:true,canManage:true,canRefresh:true}}};
  const api=async(path,options={})=>{const call={path,method:options.method||'GET',body:options.body&&structuredClone(options.body)};calls.push(call);if(handler){const result=handler(call,calls);if(result!==undefined)return result;}if(call.body?.intent==='configure'){const body=call.body,result={requestId:body.requestId,intent:'configure',provider:body.provider,version:'b'.repeat(64),values:body.values,updatedAt:TIME,message:'Exact configuration saved.'};state={...state,connections:state.connections.map(item=>item.provider===body.provider?connection(body.provider,{values:body.values,version:result.version}):item)};return result;}if(call.body)return loadReceipt(call.body);return structuredClone(state);};
  class TestDate extends Date{constructor(value){super(value===undefined?now:value);}static now(){return Date.parse(now);}}
  const globals={S,api,esc,$:document.querySelector,toast:(message,error)=>toasts.push({message,error}),pageHeader:(title,description,actions)=>`<header><h1>${esc(title)}</h1><p>${esc(description)}</p>${actions||''}</header>`,navigate:route=>routes.push(route),datetime:value=>value,document,window:{addEventListener:(name,handler)=>listeners.set(name,handler)},crypto:webcrypto,navigator:{clipboard:{async writeText(value){clipboard.push(value);}}},Date:TestDate,setTimeout:(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id)};
  const exposed=new Function(...Object.keys(globals),source+'\nreturn{RV,rvConfig,rvFeed,rvWorkspace,rvVerifiedConfigReceipt,rvLoadReceipt,rvSave,rvLoad,rvPaint,renderReviewsWorkspace,clearReviewsWorkspaceSession,pauseReviewsWorkspaceView};')(...Object.values(globals));
  return{...exposed,S,calls,routes,toasts,clipboard,listeners,timers,all,element:id=>byId.get(id),get html(){return html;},setNow(value){now=value;},setState(value){state=value;},async render(view='all',params={}){S.request++;await exposed.renderReviewsWorkspace({view,params:new URLSearchParams(params),requestId:S.request});},change(provider,key,value){const element=all('[data-rv-field]').find(item=>item.dataset.rvProvider===provider&&item.dataset.rvField===key);assert.ok(element,key);if(typeof value==='boolean')element.checked=value;else element.value=value;element.oninput({target:element});},click(id){const element=byId.get(id);assert.ok(element,id);return element.onclick?.({target:element});}};
}
const writes=ui=>ui.calls.filter(call=>call.body);

test('all five workspaces load only saved metadata until an explicit provider action; public review links stay available',async()=>{
  const ui=fixture();for(const view of ['all','google','trustpilot','bbb','settings']){await ui.render(view);assert.match(ui.html,/href="\/reviews"/);assert.doesNotMatch(ui.html,/workspace response could not|configuration could not/);}assert.equal(writes(ui).length,0);assert.ok(ui.calls.every(call=>['/api/reviews','/api/admin/reviews'].includes(call.path)));assert.match(ui.html,/<style nonce="__CSP_NONCE__">/);
});

test('the real schema and recovered Trustpilot seed pass the complete backend-to-UI settings contract',async t=>{
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec(readFileSync(new URL('../reviews-schema.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../reviews-seed.sql',import.meta.url),'utf8'));
  const OPS={prepare(query){
    function bound(args=[]){return{
      bind(...values){return bound(values);},
      async all(){return{results:sql.prepare(query).all(...args)};},
      async first(){return sql.prepare(query).get(...args)||null;},
      async run(){return{meta:{changes:sql.prepare(query).run(...args).changes}};}
    };}
    return bound();
  }};
  const settings=await getReviewConfiguration({OPS},{id:'admin-1',role:'admin',email:'admin@example.invalid'},{now:()=>new Date(TIME)});assert.equal(settings.history[0].previous_version,null);
  const ui=fixture(()=>settings);await ui.render('settings');assert.match(ui.html,/www.trustpilot.com\/evaluate\/auapw.com/);assert.match(ui.html,/Existing source recovery/);assert.doesNotMatch(ui.html,/Reviews unavailable/);assert.equal(writes(ui).length,0);ui.all('[data-rv-history]')[0].onclick();assert.match(ui.html,/Exact saved receipt · read only/);assert.match(ui.html,/system/);
});

test('limited accounts cannot open administrator settings or save configuration through a direct handler',async()=>{
  const ui=fixture();ui.S.user.role='sales';ui.S.meta.reviews.canManage=false;await ui.render('settings');assert.equal(ui.calls.length,0);assert.match(ui.html,/Administrator access required/);assert.doesNotMatch(ui.html,/rv-config-google/);await ui.rvSave(ui.RV.request,'google');assert.equal(writes(ui).length,0);
});

test('missing credentials and unavailable storage never enable provider reads or invent ratings',async()=>{
  for(const state of [workspace({connections:[connection('google',{state:'needs_credentials',credentialPresent:false})]}),workspace({storageReady:false,canRefresh:false})]){const ui=fixture(()=>state);await ui.render('google');assert.equal(ui.all('[data-rv-load]')[0].disabled,true);await ui.rvLoad(ui.RV.request,'google');assert.equal(writes(ui).length,0);assert.doesNotMatch(ui.html,/Provider total reviews<\/dt><dd>0|Provider rating<\/dt><dd>0/);}
});

test('every displayed review cell opens its exact full text, original language and official author/source attribution',async()=>{
  const exact='\uFEFF  <img src=x onerror=alert(1)>\r\nChatGPT Claude quoted exactly.  ',data=feed('google',{reviews:[review('google',{text:exact}),review('google',{id:'places/ChIJ_fixture/reviews/exact-two',text:'SECOND EXACT REVIEW',sourceUrl:'https://www.google.com/maps/reviews/data=!2m2'})]});
  const ui=fixture(call=>call.body?loadReceipt(call.body,{feed:data}):undefined);await ui.render('google');await ui.rvLoad(ui.RV.request,'google');assert.equal(ui.all('[data-rv-review]').length,10);
  ui.all('[data-rv-review]')[0].onclick();assert.equal(ui.element('rv-review-text').textContent,exact);assert.equal(ui.element('rv-original-text').textContent,review().originalText);assert.match(ui.html,/Google Maps<\/span>/);assert.match(ui.html,/https:\/\/attribution.example.com\/terms/);assert.match(ui.html,/https:\/\/www.google.com\/maps\/contrib\/123\/reviews/);assert.doesNotMatch(ui.html,/<img src=x/);await ui.click('rv-copy-review');assert.equal(ui.clipboard[0],exact);
  ui.all('[data-rv-review]')[5].onclick();assert.equal(ui.element('rv-review-text').textContent,'SECOND EXACT REVIEW');assert.match(ui.html,/Read only/);assert.equal(writes(ui).length,1);
});

test('a verified zero-review provider response shows zero only for its observed count and keeps the rating unknown',async()=>{
  const zero=feed('trustpilot',{reviews:[],rating:null,totalReviews:0});const ui=fixture(()=>workspace({feeds:[zero]}));await ui.render('trustpilot');assert.match(ui.html,/verified total of zero reviews/);assert.match(ui.html,/Provider TrustScore<\/dt><dd>Not reported/);assert.match(ui.html,/Provider total reviews<\/dt><dd>0/);assert.equal(writes(ui).length,0);
});

test('expired Trustpilot samples are hidden, and Google memory is discarded after a changed configuration version',async()=>{
  const ui=fixture();ui.setState(workspace({feeds:[feed('trustpilot',{expiresAt:TIME,checkedAt:'2026-11-27T12:00:00.000Z'})]}));await ui.render('trustpilot');assert.doesNotMatch(ui.html,/Recorded public author/);assert.equal(ui.RV.feeds.trustpilot,undefined);
  ui.setState(workspace());await ui.render('google');await ui.rvLoad(ui.RV.request,'google');assert.ok(ui.RV.feeds.google);ui.setState(workspace({connections:[connection('google',{version:'c'.repeat(64)})]}));await ui.render('google');assert.equal(ui.RV.feeds.google,undefined);assert.doesNotMatch(ui.html,/Recorded public author/);
});

test('an untouched open Trustpilot page removes its sample and exact detail at expiry without any API call',async()=>{
  const ui=fixture(()=>workspace({feeds:[feed('trustpilot')]}));await ui.render('trustpilot');ui.all('[data-rv-review]')[0].onclick();assert.ok(ui.element('rv-review-text'));assert.equal(ui.timers.size,1);const [id,timer]=[...ui.timers][0];assert.equal(timer.delay,86400001);const requests=ui.calls.length;ui.setNow('2026-11-29T12:00:00.001Z');ui.timers.delete(id);timer.fn();assert.equal(ui.RV.feeds.trustpilot,undefined);assert.equal(ui.RV.selection,null);assert.equal(ui.element('rv-review-text'),undefined);assert.doesNotMatch(ui.html,/Recorded public author/);assert.equal(ui.calls.length,requests);assert.equal(ui.timers.size,0);
});

test('page visibility rechecks retention and navigation/session reset cancels the local expiry timer',async()=>{
  const ui=fixture(()=>workspace({feeds:[feed('trustpilot')]}));await ui.render('trustpilot');assert.equal(ui.timers.size,1);ui.pauseReviewsWorkspaceView();assert.equal(ui.timers.size,0);await ui.render('trustpilot');assert.equal(ui.timers.size,1);ui.setNow('2026-11-29T12:00:01.000Z');ui.listeners.get('visibilitychange')();assert.equal(ui.RV.feeds.trustpilot,undefined);assert.equal(ui.timers.size,0);assert.equal(writes(ui).length,0);
  ui.setNow(TIME);await ui.render('trustpilot');assert.equal(ui.timers.size,1);ui.clearReviewsWorkspaceSession();assert.equal(ui.timers.size,0);
});

test('unknown provider reads retry the identical UUID and saved version without starting another request',async()=>{
  let fail=true;const ui=fixture(call=>{if(!call.body)return;if(fail){fail=false;throw Error('Connection lost after provider read');}return loadReceipt(call.body,{duplicate:true,feed:null,message:'This read was already completed. Google review content is not stored; use a new explicit read if it is no longer visible.'});});
  await ui.render('google');await ui.rvLoad(ui.RV.request,'google');const first=writes(ui)[0].body;assert.ok(ui.RV.reads.google.pending);await ui.rvLoad(ui.RV.request,'google');assert.deepEqual(writes(ui)[1].body,first);assert.equal(ui.RV.reads.google.pending,null);assert.equal(ui.RV.feeds.google,undefined);assert.match(ui.html,/Google review content is not stored/);assert.doesNotMatch(ui.html,/Recorded public author/);
});

test('parallel provider button clicks cannot start duplicate reads and running receipts remain bound to the original request',async()=>{
  let resolve;const held=new Promise(done=>{resolve=done;});const ui=fixture(call=>call.body?held:undefined);await ui.render('google');const first=ui.rvLoad(ui.RV.request,'google');await ui.rvLoad(ui.RV.request,'google');assert.equal(writes(ui).length,1);const body=writes(ui)[0].body;resolve(loadReceipt(body,{operation:{...loadReceipt(body).operation,status:'running',completedAt:null},feed:null,message:'This provider read is still running.'}));await first;assert.deepEqual(ui.RV.reads.google.pending,body);assert.match(ui.html,/Check this request again/);
});

test('wrong read receipts remain uncertain and cannot expose a mismatched sample',async()=>{
  for(const alter of [result=>({...result,requestId:randomUUID()}),result=>({...result,connection:{...result.connection,version:'b'.repeat(64)}}),result=>({...result,feed:{...result.feed,reviews:[{...result.feed.reviews[0],sourceUrl:'https://evil.example/review'}]}})]){const ui=fixture(call=>call.body?alter(loadReceipt(call.body)):undefined);await ui.render('google');await ui.rvLoad(ui.RV.request,'google');assert.ok(ui.RV.reads.google.pending);assert.equal(ui.RV.feeds.google,undefined);assert.match(ui.html,/uncertain/);assert.doesNotMatch(ui.html,/Recorded public author/);}
});

test('late completed provider responses cannot overwrite a newer saved connection or its fresh sample',async()=>{
  let resolve;const held=new Promise(done=>{resolve=done;});const ui=fixture(call=>call.body?held:undefined);await ui.render('google');const pending=ui.rvLoad(ui.RV.request,'google'),body=writes(ui)[0].body;
  ui.setState(workspace({connections:[connection('google',{version:'b'.repeat(64),values:config('google',{apiEnabled:false}),state:'link_only'})]}));await ui.render('google');resolve(loadReceipt(body));await pending;
  assert.equal(ui.RV.workspace.connections[0].version,'b'.repeat(64));assert.equal(ui.RV.workspace.connections[0].values.apiEnabled,false);assert.equal(ui.RV.feeds.google,undefined);assert.equal(ui.RV.reads.google.operation.status,'completed');assert.match(ui.html,/earlier sample was discarded/);assert.doesNotMatch(ui.html,/Recorded public author/);
});

test('provider failures are rendered as failures without a success timestamp or a fabricated review sample',async()=>{
  const ui=fixture(call=>call.body?loadReceipt(call.body,{operation:{...loadReceipt(call.body).operation,status:'failed',errorCode:'PROVIDER_ACCESS_DENIED'},connection:connection('google',{lastCheckedAt:TIME,lastResult:'failed'}),feed:null,message:'Provider credentials were rejected.'}):undefined);await ui.render('google');await ui.rvLoad(ui.RV.request,'google');assert.equal(ui.RV.reads.google.pending,null);assert.equal(ui.RV.feeds.google,undefined);assert.match(ui.html,/Provider credentials were rejected/);assert.match(ui.html,/Last successful check<\/dt><dd>Not recorded/);
});

test('configuration edits never autosave, preserve pending values across tabs, and cancel truly discards them',async()=>{
  const ui=fixture();await ui.render('settings',{provider:'google'});ui.change('google','placeId','ChIJ_local_change');assert.equal(writes(ui).length,0);await ui.render('all');await ui.render('settings',{provider:'google'});assert.equal(ui.element('rv-google-placeId').value,'ChIJ_local_change');await ui.all('[data-rv-cancel]')[0].onclick();assert.equal(ui.element('rv-google-placeId').value,'ChIJ_fixture');assert.equal(ui.RV.forms.google.dirty,false);assert.equal(writes(ui).length,0);
});

test('configuration validation blocks unconfirmed public links, browser secrets, wrong domains and attribution-free Trustpilot reads',async()=>{
  const ui=fixture();assert.throws(()=>ui.rvConfig({...config('google'),apiKey:'browser-secret'},'google'));assert.throws(()=>ui.rvConfig({...config('google'),listingConfirmed:false,publicEnabled:true},'google'));assert.throws(()=>ui.rvConfig({...config('trustpilot'),reviewUrl:'https://www.trustpilot.com/evaluate/other.example'},'trustpilot'));assert.throws(()=>ui.rvConfig({...config('trustpilot'),listingUrl:null,reviewUrl:null,publicEnabled:false,apiEnabled:true},'trustpilot'));assert.throws(()=>ui.rvConfig({...config('google'),listingUrl:'https://www.google.com.evil.example/maps'},'google'));
  await ui.render('settings',{provider:'trustpilot'});ui.change('trustpilot','listingConfirmed',false);await ui.rvSave(ui.RV.request,'trustpilot');assert.equal(writes(ui).length,0);assert.match(ui.html,/Confirm the exact AUAPW/);
});

test('configuration success uses the exact version and receipt, refreshes local metadata and never invokes load_reviews',async()=>{
  const ui=fixture();await ui.render('settings',{provider:'google'});ui.change('google','publicEnabled',true);await ui.rvSave(ui.RV.request,'google');assert.equal(writes(ui).length,1);assert.equal(writes(ui)[0].body.expectedVersion,VERSION);assert.equal(writes(ui)[0].body.intent,'configure');assert.equal(ui.RV.forms.google.version,'b'.repeat(64));assert.equal(ui.RV.forms.google.pending,null);assert.equal(ui.RV.forms.google.dirty,false);assert.match(ui.html,/Exact configuration saved/);assert.ok(ui.calls.at(-1).method==='GET');
});

test('unknown saves freeze editing and retry exactly, while stale rejection preserves local values until explicit discard',async()=>{
  let failed=false;const ui=fixture(call=>{if(call.body&&!failed){failed=true;throw Error('Save acknowledgment lost');}});await ui.render('settings',{provider:'google'});ui.change('google','placeId','ChIJ_exact_retry');await ui.rvSave(ui.RV.request,'google');const first=writes(ui)[0].body;assert.ok(ui.RV.forms.google.pending);assert.equal(ui.all('[data-rv-cancel]')[0].disabled,true);ui.change('google','placeId','ChIJ_must_not_overwrite');await ui.rvSave(ui.RV.request,'google');assert.deepEqual(writes(ui)[1].body,first);assert.equal(ui.RV.forms.google.pending,null);
  const stale=fixture(call=>{if(call.body)throw Object.assign(Error('Saved version changed'),{status:409});});await stale.render('settings',{provider:'google'});stale.change('google','placeId','ChIJ_keep_local');await stale.rvSave(stale.RV.request,'google');assert.equal(stale.RV.forms.google.rejected,true);assert.equal(stale.RV.forms.google.values.placeId,'ChIJ_keep_local');await stale.rvSave(stale.RV.request,'google');assert.equal(writes(stale).length,1);
});

test('malformed save acknowledgments never replace the last verified saved version',async()=>{
  const ui=fixture(call=>call.body?{requestId:randomUUID(),intent:'configure',provider:'google',version:'b'.repeat(64),values:call.body.values,updatedAt:TIME,message:'Wrong receipt'}:undefined);await ui.render('settings',{provider:'google'});await ui.rvSave(ui.RV.request,'google');assert.equal(ui.RV.forms.google.version,VERSION);assert.ok(ui.RV.forms.google.pending);assert.match(ui.html,/remains unconfirmed/);
});

test('403 clears all retained review/configuration/history state and ignores late responses from a signed-out identity',async()=>{
  let deny=false;const ui=fixture(call=>{if(deny&&call.body)throw Object.assign(Error('Account access was revoked'),{status:403});});await ui.render('google');await ui.rvLoad(ui.RV.request,'google');await ui.render('settings',{provider:'google'});ui.change('google','placeId','ChIJ_local_private');deny=true;await ui.rvSave(ui.RV.request,'google');assert.deepEqual(ui.RV.forms,{});assert.deepEqual(ui.RV.feeds,{});assert.equal(ui.RV.workspace,null);assert.match(ui.html,/Review access denied/);assert.doesNotMatch(ui.html,/ChIJ_local_private|Recorded public author/);
  let resolve;const held=new Promise(done=>{resolve=done;});const late=fixture(call=>call.body?held:undefined);await late.render('google');const pending=late.rvLoad(late.RV.request,'google');const body=writes(late)[0].body;late.S.user=null;late.clearReviewsWorkspaceSession();resolve(loadReceipt(body));await pending;assert.deepEqual(late.RV.feeds,{});assert.equal(late.html,'');
});

test('stale workspace reads and authority changes cannot reveal configuration after navigation',async()=>{
  let resolve;const held=new Promise(done=>{resolve=done;});let hold=true;const ui=fixture(call=>call.path==='/api/admin/reviews'&&hold?held:undefined);const first=ui.render('settings');hold=false;await ui.render('google');const current=ui.html;resolve(workspace({history:[event()]}));await first;assert.equal(ui.html,current);assert.doesNotMatch(ui.html,/Existing source recovery/);
  let release;const authority=fixture(()=>new Promise(done=>{release=done;}));const read=authority.render('settings');authority.S.meta.reviews.canManage=false;release(workspace());await read;assert.equal(authority.RV.workspace,null);assert.doesNotMatch(authority.html,/rv-config-google/);
});

test('official customer-link copy requires a user action and never invokes a send endpoint',async()=>{
  const ui=fixture();await ui.render('trustpilot');assert.equal(ui.clipboard.length,0);await ui.all('[data-rv-copy-link]')[0].onclick();assert.equal(ui.clipboard[0],'https://www.trustpilot.com/evaluate/auapw.com');assert.equal(writes(ui).length,0);assert.ok(ui.calls.every(call=>!call.path.includes('send')));
});

test('unfinished edits and unknown reads warn on leave, and session reset removes the warning',async()=>{
  const ui=fixture();await ui.render('settings',{provider:'google'});let prevented=0;const leave=()=>ui.listeners.get('beforeunload')({preventDefault(){prevented++;}});leave();assert.equal(prevented,0);ui.change('google','placeId','ChIJ_unsaved');leave();assert.equal(prevented,1);ui.S.user=null;ui.clearReviewsWorkspaceSession();leave();assert.equal(prevented,1);
});
