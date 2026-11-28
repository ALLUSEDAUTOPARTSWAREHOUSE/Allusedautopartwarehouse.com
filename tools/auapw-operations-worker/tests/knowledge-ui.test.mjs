import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID, createHash, webcrypto } from 'node:crypto';
import { searchKnowledge, knowledgeMeta } from '../src/knowledge.js';

const source = readFileSync(new URL('../src/knowledge-ui.js',import.meta.url),'utf8');
const TIME='2026-11-28T18:00:00.000Z';
const UUID='ce71a630-dca2-4d8f-a8f2-f3fe7a3ec212';
const VERSION='a'.repeat(64);
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const decode=value=>String(value??'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&');
const values=(changes={})=>({title:'FAQ: complete reference',category:'customer_support',partType:'general',brand:null,summary:'Recorded source guidance',content:'  Every original word\r\nSecond line 🚗\r\n  ',audience:['sales_agent','support_team'],sourceLabel:'AUAPW reviewed reference',...changes});
const doc=(changes={})=>({id:UUID,origin:'managed',version:VERSION,status:'draft',values:values(),draft:values(),updatedAt:TIME,publishedAt:null,...changes});
const article=(changes={})=>({...values(),id:'starter-faq',origin:'builtin',version:VERSION,status:'published',updatedAt:null,publishedAt:null,sourceUrl:'https://untrusted.example/do-not-navigate',...changes});
function receipt(body,changes={}){
  const document=doc({id:body.articleId||randomUUID(),version:'b'.repeat(64),values:structuredClone(body.values||values()),draft:body.intent==='publish'?null:structuredClone(body.values||values()),status:body.intent==='publish'?'published':body.intent==='unpublish'?'unpublished':'draft',publishedAt:body.intent==='publish'?TIME:null,...changes});
  return {requestId:body.requestId,intent:body.intent,message:'Saved exact requested content',document};
}
function event(document=doc()){return {id:randomUUID(),articleId:document.id,actor:{id:'actor-1',name:'Recorded Administrator',email:'admin@example.invalid',role:'admin'},intent:'save_draft',previousVersion:VERSION,nextVersion:document.version,createdAt:TIME,document};}

/** Small DOM adapter: handlers are the production handlers, requests use the production
 * API wrapper boundary. Textarea line-ending normalization matches browser behavior. */
function fixture(handler){
  let elements=[],html='';const byId=new Map(),calls=[],routes=[],toasts=[],downloads=[],blobs=[],listeners=new Map();
  class Element{
    constructor(tag,attrs={}){this.tagName=tag;this.attrs=attrs;this.dataset={};for(const [key,value]of Object.entries(attrs))if(key.startsWith('data-'))this.dataset[key.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=value;this.disabled='disabled'in attrs;this.checked='checked'in attrs;this.files=[];this._value=attrs.value||'';this.textContent='';this.isConnected=true;}
    set value(value){this._value=this.tagName==='textarea'?String(value).replace(/\r\n?/g,'\n'):String(value);}
    get value(){return this._value;}
    set innerHTML(value){this._html=value;}
    get innerHTML(){return this._html||'';}
    scrollIntoView(){} focus(){} remove(){this.isConnected=false;} click(){downloads.push({href:this.href,download:this.download});}
  }
  function parse(value){
    html=value;elements=[];byId.clear();byId.set('page',root);
    for(const match of value.matchAll(/<(input|button|textarea|form|pre|section|span|div|select|fieldset|a)\b([^>]*)>/g)){
      const attrs={};for(const attr of match[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g))attrs[attr[1]]=decode(attr[2]??'');
      const element=new Element(match[1],attrs);const after=value.slice(match.index+match[0].length);const end=after.indexOf('</'+match[1]+'>');
      if(end>=0){element.textContent=decode(after.slice(0,end).replace(/<[^>]+>/g,''));if(match[1]==='textarea')element.value=decode(after.slice(0,end));}
      if(match[1]==='select'){const options=[...after.slice(0,end).matchAll(/<option value="([^"]*)"([^>]*)>/g)];element.value=decode((options.find(option=>/\bselected\b/.test(option[2]))||options[0])?.[1]||'');}
      elements.push(element);if(attrs.id)byId.set(attrs.id,element);
    }
  }
  const root=new Element('div',{id:'page'});Object.defineProperty(root,'innerHTML',{get:()=>html,set:parse});byId.set('page',root);
  const queryAll=selector=>{
    const attr=selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\](:checked)?$/);if(!attr)return[];
    return elements.filter(element=>attr[1]in element.attrs&&(attr[2]===undefined||element.attrs[attr[1]]===attr[2])&&(!attr[3]||element.checked));
  };
  const document={querySelector:selector=>selector.startsWith('#')?byId.get(selector.slice(1))||null:null,querySelectorAll:queryAll,createElement:tag=>new Element(tag),body:{append(){}}};
  const S={user:{id:'admin-1',email:'admin@example.invalid',role:'admin'},request:0,meta:{knowledge:{canRead:true,canManage:true,canReadAllPublished:true,roleMappingNote:'Server-derived department scope',categories:['customer_support','sales_objections','general','part_history'].map(key=>({key,label:key.replaceAll('_',' ')})),roles:['sales_agent','support_team','developer_team','buying_team','finance_team'].map(key=>({key,label:key.replaceAll('_',' ')})),collections:[{key:'all',label:'All guidance'},{key:'faq',label:'FAQs'},{key:'rebuttal',label:'Rebuttals'},{key:'history',label:'History playbooks'}]}}};
  const api=async(path,options={})=>{
    const call={path,method:options.method||'GET',body:options.body&&structuredClone(options.body)};calls.push(call);
    if(handler){const result=handler(call,calls);if(result!==undefined)return result;}
    const params=new URL(path,'https://portal.example').searchParams,page=Number(params.get('page')||1);
    if(call.body)return receipt(call.body);
    if(params.get('view')==='history')return{events:[],articleId:params.get('id')||null,page,pageSize:20,hasMore:false,checkedAt:TIME};
    if(path.startsWith('/api/admin/knowledge'))return params.has('id')?{document:doc({id:params.get('id')})}:{articles:[],page,pageSize:20,hasMore:false,checkedAt:TIME,storageReady:true};
    return params.has('id')?{article:article({id:params.get('id')})}:{articles:[article()],page,pageSize:20,hasMore:false,scope:'published_all',checkedAt:TIME,storageReady:true};
  };
  class BrowserURL extends URL{}BrowserURL.createObjectURL=blob=>{blobs.push(blob);return'blob:fixture-'+blobs.length;};BrowserURL.revokeObjectURL=()=>{};
  const globals={S,api,esc,$:document.querySelector,toast:(message,error)=>toasts.push({message,error}),pageHeader:(title,description)=>`<header><h1>${esc(title)}</h1><p>${esc(description)}</p></header>`,navigate:route=>routes.push(route),icon:()=>'<svg></svg>',datetime:value=>value,document,window:{addEventListener:(name,fn)=>listeners.set(name,fn)},crypto:webcrypto,navigator:{clipboard:{async writeText(text){downloads.push({clipboard:text});}}},URL:BrowserURL,setTimeout:fn=>{fn();return 1;}};
  const exposed=new Function(...Object.keys(globals),source+'\nreturn {KW,KW_LIMITS,kwValues,kwReceipt,kwHistory,kwSplitText,kwHash,kwPrepareFile,kwPrepareUpload,kwSaveUpload,kwBeginReview,kwExecuteEditor,kwPaintEditor,kwPaintUpload,kwPaintHistory,kwRevisionDetail,renderKnowledgeWorkspace,clearKnowledgeWorkspaceSession};')(...Object.values(globals));
  return{...exposed,S,calls,routes,toasts,downloads,blobs,listeners,root,element:id=>byId.get(id),all:queryAll,get html(){return html;},
    async render(view='all',params={}){S.request++;await exposed.renderKnowledgeWorkspace({view,params:new URLSearchParams(params),requestId:S.request});},
    change(id,value){const element=byId.get(id);assert.ok(element,id);element.value=value;element.oninput?.({target:element});},
    click(id){const element=byId.get(id);assert.ok(element,id);return element.onclick?.({target:element});},
    async prepare(text,name='whole.md'){await this.render('upload');this.change('kw-upload-title','Complete source document');const file=new File([new TextEncoder().encode(text)],name);const input=byId.get('kw-upload-file');input.files=[file];input.onchange();await exposed.kwPrepareUpload(exposed.KW.request);return exposed.KW.upload;},
    async save(){await exposed.kwSaveUpload(exposed.KW.request);},
  };
}
const writes=ui=>ui.calls.filter(call=>call.body);

test('collection rows expose every field as a same-portal exact article action and preserve server scope',async()=>{
  const ui=fixture();await ui.render('faq',{q:'full text',brand:'ford'});
  assert.match(ui.calls[0].path,/collection=faq/);assert.match(ui.calls[0].path,/q=full\+text/);assert.match(ui.calls[0].path,/brand=ford/);
  const cells=ui.html.match(/<td><button[^>]+data-route="knowledge\/faq\?[^"<>]+id=starter-faq/g)||[];
  assert.equal(cells.length,7);assert.match(ui.html,/All published departments/);assert.doesNotMatch(ui.html,/href="https:|target="_blank"/);
  assert.equal(writes(ui).length,0);
});

test('exact published article reads escape markup without altering original text or user-supplied brand words',async()=>{
  const content='\uFEFF  <img src=x onerror=alert(1)>\r\nChatGPT Claude Llama are quoted in the source.  ';
  const ui=fixture(call=>call.path.includes('id=')?{article:article({content})}:undefined);await ui.render('all',{id:'starter-faq'});
  assert.equal(ui.element('kw-article-text').textContent,content);assert.match(ui.html,/&lt;img src=x/);assert.doesNotMatch(ui.html,/<img src=x|https:\/\/untrusted/);
  await ui.click('kw-copy-guidance');assert.equal(ui.downloads[0].clipboard,content);
  const wrong=fixture(()=>({article:article({id:'other'})}));await wrong.render('all',{id:'requested'});assert.match(wrong.html,/exact published article could not be verified/);assert.doesNotMatch(wrong.html,/kw-article-text/);
});

test('limited accounts cannot fetch private editors, uploads or revision history through the UI',async()=>{
  for(const view of ['manage','upload','revisions']){const ui=fixture();ui.S.user.role='sales';ui.S.meta.knowledge.canManage=false;await ui.render(view,{edit:UUID});assert.equal(ui.calls.length,0);assert.match(ui.html,/Administrator access required/);assert.doesNotMatch(ui.html,/New private draft|kw-upload-file|kw-history-filter/);}
});

test('the real native reference catalog and metadata pass the UI contract across all collections',async()=>{
  const user={id:'admin-1',role:'admin',email:'admin@example.invalid'};
  const ui=fixture(async call=>{
    assert.equal(call.method,'GET');return searchKnowledge({},user,new URL(call.path,'https://portal.example').searchParams);
  });ui.S.meta.knowledge=knowledgeMeta(user);
  for(const view of ['all','faq','rebuttal','history']){await ui.render(view);assert.doesNotMatch(ui.html,/could not be verified|Knowledge view unavailable/);assert.match(ui.html,/guidance storage is unavailable/);assert.ok(ui.html.includes('data-route="knowledge/'+view+'?id=builtin-'));}
  assert.equal(writes(ui).length,0);
});

test('private draft prefills the editor and metadata-only edits preserve original CRLF content',async()=>{
  const draft=values({content:'\uFEFF  Private draft\r\n exact tail  ',title:'Private draft title'}),published=values({content:'Older published words'});
  const ui=fixture(call=>call.method==='GET'&&call.path.includes('id=')?{document:doc({status:'published',publishedAt:TIME,values:published,draft})}:undefined);
  await ui.render('manage',{edit:UUID});assert.equal(ui.KW.editor.values.content,draft.content);assert.equal(ui.element('kw-edit-content').value,draft.content.replaceAll('\r\n','\n'));
  ui.change('kw-edit-title','Updated title');assert.equal(writes(ui).length,0);
  await ui.kwExecuteEditor(ui.KW.request,'save_draft');assert.equal(writes(ui)[0].body.values.content,draft.content);assert.equal(writes(ui)[0].body.expectedVersion,VERSION);assert.equal(writes(ui)[0].body.values.title,'Updated title');
});

test('cancel discards local edits with no save and copied references require an explicit private-draft create',async()=>{
  const ui=fixture();await ui.render('manage',{edit:UUID});ui.change('kw-edit-title','Unsaved change');ui.click('kw-editor-cancel');assert.equal(ui.KW.editor,null);assert.equal(writes(ui).length,0);assert.equal(ui.routes.at(-1),'knowledge/manage');
  await ui.render('manage',{copy:'starter-faq'});assert.equal(writes(ui).length,0);assert.equal(ui.KW.editor.document,null);
  await ui.kwExecuteEditor(ui.KW.request,'create_draft');assert.equal(writes(ui).length,1);assert.equal(writes(ui)[0].body.intent,'create_draft');assert.equal('articleId'in writes(ui)[0].body,false);assert.equal('expectedVersion'in writes(ui)[0].body,false);
});

test('publication requires exact review, explicit confirmation and an unchanged reviewed payload',async()=>{
  const ui=fixture();await ui.render('manage',{edit:UUID});await ui.kwExecuteEditor(ui.KW.request,'publish');assert.equal(writes(ui).length,0);assert.match(ui.html,/Review and confirm/);
  ui.kwBeginReview(ui.KW.request,'publish');assert.equal(ui.element('kw-review-text').textContent,values().content);await ui.kwExecuteEditor(ui.KW.request,'publish');assert.equal(writes(ui).length,0);
  ui.KW.editor.confirmed=true;ui.KW.editor.values.content='Changed after review';await ui.kwExecuteEditor(ui.KW.request,'publish');assert.equal(writes(ui).length,0);assert.match(ui.html,/draft changed after review/);
  ui.kwBeginReview(ui.KW.request,'publish');ui.KW.editor.confirmed=true;await ui.kwExecuteEditor(ui.KW.request,'publish');assert.equal(writes(ui).length,1);assert.equal(writes(ui)[0].body.intent,'publish');assert.equal(writes(ui)[0].body.values.content,'Changed after review');assert.equal(ui.KW.editor.document.status,'published');
});

test('a lost editor response freezes the exact request and retries that UUID without duplicating the draft',async()=>{
  let saved,unknown=true;const ui=fixture(call=>{if(!call.body)return;if(!saved)saved=receipt(call.body);if(unknown){unknown=false;throw Error('Response lost after save');}return{...saved,duplicate:true};});
  await ui.render('manage',{copy:'starter-faq'});await ui.kwExecuteEditor(ui.KW.request,'create_draft');assert.ok(ui.KW.editor.pending);assert.equal(ui.element('kw-editor-cancel').disabled,true);assert.equal(ui.KW.editor.document,null);
  const original=structuredClone(writes(ui)[0].body);await ui.kwExecuteEditor(ui.KW.request,'create_draft');assert.equal(writes(ui).length,2);assert.deepEqual(writes(ui)[1].body,original);assert.equal(ui.KW.editor.pending,null);assert.equal(ui.KW.editor.document.id,saved.document.id);
});

test('a stale rejection retains local text and cannot claim success or send another payload until explicit reload',async()=>{
  const ui=fixture(call=>{if(call.body)throw Object.assign(Error('Saved version changed; reload first'),{status:409});});await ui.render('manage',{edit:UUID});ui.change('kw-edit-content','Keep my complete local change');await ui.kwExecuteEditor(ui.KW.request,'save_draft');
  assert.equal(ui.KW.editor.rejected,true);assert.equal(ui.KW.editor.values.content,'Keep my complete local change');assert.match(ui.html,/server rejected this request/);await ui.kwExecuteEditor(ui.KW.request,'publish');assert.equal(writes(ui).length,1);assert.equal(ui.element('kw-editor-retry').disabled,true);
});

test('mismatched save acknowledgments stay uncertain rather than replacing the local document',async()=>{
  const ui=fixture(call=>call.body?{...receipt(call.body),requestId:randomUUID()}:undefined);await ui.render('manage',{edit:UUID});await ui.kwExecuteEditor(ui.KW.request,'save_draft');assert.ok(ui.KW.editor.pending);assert.equal(ui.KW.editor.document.version,VERSION);assert.match(ui.html,/outcome remains unconfirmed/);
});

test('UTF-8 importer preserves BOM, CRLF, spaces, literal CSV and non-BMP characters with a matching SHA-256',async()=>{
  const ui=fixture(),text='\uFEFF  Question,answer\r\n'+ '"part 🚗","two  spaces\r\nsecond line"\r\n'.repeat(500)+'  end  \r\n';
  const plan=await ui.kwPrepareFile(new File([new TextEncoder().encode(text)],'whole.csv'),values({title:'Whole original'}));assert.equal(plan.text,text);assert.equal(plan.sections.map(section=>section.values.content).join(''),text);assert.equal(plan.sha256,createHash('sha256').update(new TextEncoder().encode(text)).digest('hex'));assert.ok(plan.sections.every(section=>section.values.content.length<=12000));
  for(const text of ['x'.repeat(11999)+'\r\nending','x'.repeat(11999)+'🚗ending']){const chunks=ui.kwSplitText(text);assert.equal(chunks.join(''),text);assert.ok(chunks.every(part=>part.length<=12000));assert.ok(!chunks[0].endsWith('\r'));assert.ok(!/[\ud800-\udbff]$/.test(chunks[0]));}
});

test('line-aware valid one-MiB input preserves all123 sections and the last line',async()=>{
  const ui=fixture(),text=('x'.repeat(8500)+'\n').repeat(123),file=new File([text],'complete.txt');assert.equal(file.size,1045623);
  const plan=await ui.kwPrepareFile(file,values({title:'Complete long source'}));assert.equal(plan.sections.length,123);assert.equal(plan.sections.map(section=>section.values.content).join(''),text);assert.match(plan.sections.at(-1).values.sourceLabel,/section 123\/123/);assert.equal(new Set(plan.sections.map(section=>section.requestId)).size,123);
});

test('oversized and unsupported files are rejected before byte reads; invalid UTF-8 and binary content never become sections',async()=>{
  const ui=fixture();let reads=0;
  for(const file of [{name:'huge.txt',size:1048577},{name:'whole.pdf',size:10},{name:'empty.txt',size:0}])await assert.rejects(ui.kwPrepareFile({...file,arrayBuffer(){reads++;throw Error('Must not allocate');}},values()));
  assert.equal(reads,0);
  for(const bytes of [new Uint8Array([0xc3,0x28]),new Uint8Array([65,0,66])])await assert.rejects(ui.kwPrepareFile(new File([bytes],'invalid.txt'),values()),/UTF-8|null character/);
  assert.equal(writes(ui).length,0);
});

test('full original review and confirmation precede ordered private uploads and every section has an exact open action',async()=>{
  const ui=fixture(),text='  Full original line\r\n'.repeat(1600);await ui.prepare(text);assert.equal(ui.element('kw-upload-original').textContent,text);assert.equal(writes(ui).length,0);
  await ui.save();assert.equal(writes(ui).length,0);ui.KW.upload.confirmed=true;await ui.save();const posted=writes(ui);assert.equal(posted.length,ui.KW.upload.plan.sections.length);assert.equal(posted.map(call=>call.body.values.content).join(''),text);assert.ok(posted.every(call=>call.body.intent==='create_draft'));assert.equal(ui.KW.upload.verified,true);
  assert.match(ui.html,/Complete text and SHA-256 verified/);assert.ok(ui.all('[data-kw-section]').length>=posted.length*5);assert.equal(ui.html.includes('target="_blank"'),false);
});

test('unknown second-section response stops before the third and retries the same UUID/body with no skipped or repeated acknowledgment',async()=>{
  const saved=new Map();let lose=true;const ui=fixture(call=>{if(!call.body)return;if(saved.has(call.body.requestId))return{...saved.get(call.body.requestId),duplicate:true};const result=receipt(call.body);saved.set(call.body.requestId,result);if(saved.size===2&&lose){lose=false;throw Error('Response lost after commit');}return result;});
  const text='Original words\r\n'.repeat(2000);await ui.prepare(text);assert.equal(ui.KW.upload.plan.sections.length,3);ui.KW.upload.confirmed=true;await ui.save();assert.equal(writes(ui).length,2);assert.equal(ui.KW.upload.receipts.length,1);assert.equal(ui.KW.upload.verified,false);
  await ui.save();assert.equal(writes(ui).length,4);assert.deepEqual(writes(ui)[1].body,writes(ui)[2].body);assert.equal(saved.size,3);assert.equal(ui.KW.upload.verified,true);assert.equal(ui.KW.upload.receipts.map(result=>result.document.draft.content).join(''),text);
});

test('parallel upload clicks cannot send duplicate requests while the first response is pending',async()=>{
  let resolve;const pending=new Promise(done=>{resolve=done;});const ui=fixture(call=>call.body?pending:undefined);await ui.prepare('One complete source section');ui.KW.upload.confirmed=true;
  const first=ui.save();await ui.save();assert.equal(writes(ui).length,1);resolve(receipt(writes(ui)[0].body));await first;assert.equal(ui.KW.upload.verified,true);
});

test('wrong UUID, trimmed text, published receipts and duplicate articleIDs stop the upload honestly',async()=>{
  for(const alter of [result=>({...result,requestId:randomUUID()}),result=>({...result,document:{...result.document,draft:{...result.document.draft,content:result.document.draft.content.trim()}}}),result=>({...result,document:{...result.document,status:'published',publishedAt:TIME}})]){
    const ui=fixture(call=>call.body?alter(receipt(call.body)):undefined);await ui.prepare('  original words\r\n'.repeat(1500));ui.KW.upload.confirmed=true;await ui.save();assert.equal(writes(ui).length,1);assert.equal(ui.KW.upload.receipts.length,0);assert.equal(ui.KW.upload.verified,false);assert.match(ui.html,/exact saved-text acknowledgment/);
  }
  const ui=fixture(call=>call.body?receipt(call.body,{id:UUID}):undefined);await ui.prepare('Complete original line\r\n'.repeat(1500));ui.KW.upload.confirmed=true;await ui.save();assert.equal(writes(ui).length,2);assert.equal(ui.KW.upload.receipts.length,1);assert.match(ui.html,/same article ID/);assert.equal(ui.KW.upload.verified,false);
});

test('original download preserves bytes and storage-not-ready blocks all upload saves',async()=>{
  const ui=fixture(),text='\uFEFF  exact original\r\ntrailing spaces  ';await ui.prepare(text,'source.csv');ui.click('kw-upload-download');assert.equal(ui.downloads[0].download,'source.csv');assert.deepEqual(new Uint8Array(await ui.blobs[0].arrayBuffer()),new TextEncoder().encode(text));
  const blocked=fixture(()=>({articles:[],page:1,pageSize:20,hasMore:false,checkedAt:TIME,storageReady:false}));await blocked.render('upload');assert.equal(blocked.element('kw-upload-prepare').disabled,true);assert.match(blocked.html,/storage is not ready/);assert.equal(writes(blocked).length,0);
});

test('saved history renders every field as full immutable revision access and keeps exact article scope across pages',async()=>{
  const saved=event(doc({status:'published',publishedAt:TIME,values:values({content:'Published words\r\n'}),draft:values({title:'New private title',content:'  All private draft words\r\n  '})}));
  const ui=fixture(call=>call.path.includes('view=history')?{events:[saved],articleId:UUID,page:2,pageSize:20,hasMore:true,checkedAt:TIME}:undefined);await ui.render('revisions',{id:UUID,page:2});
  assert.equal(ui.all('[data-kw-revision]').length,7);assert.match(ui.html,new RegExp('knowledge/revisions\\?id='+UUID+'&amp;page=3'));ui.all('[data-kw-revision]')[0].onclick();assert.equal(ui.element('kw-revision-values').textContent,saved.document.values.content);assert.equal(ui.element('kw-revision-draft').textContent,saved.document.draft.content);assert.match(ui.html,/Read only|Read-only/);assert.doesNotMatch(ui.html,/textarea|Restore revision|Publish this exact/);assert.equal(writes(ui).length,0);
});

test('history rejects wrong IDs/versions/pages and drops previous private details on read failure or authorization loss',async()=>{
  const saved=event(),base={events:[saved],articleId:UUID,page:1,pageSize:20,hasMore:false,checkedAt:TIME};let response=base;
  const ui=fixture(call=>{if(call.path.includes('view=history')){if(response instanceof Error)throw response;return response;}});await ui.render('revisions',{id:UUID});ui.all('[data-kw-revision]')[0].onclick();assert.ok(ui.element('kw-revision-draft'));
  for(const changed of [{...base,articleId:randomUUID()},{...base,page:2},{...base,events:[{...saved,nextVersion:'f'.repeat(64)}]}])assert.throws(()=>ui.kwHistory(changed,UUID,1),/exact saved revision/);
  response=Object.assign(Error('Access revoked'),{status:403});await ui.render('revisions',{id:UUID});assert.equal(ui.KW.history,null);assert.equal(ui.element('kw-revision-draft'),undefined);assert.doesNotMatch(ui.html,/Every original word/);
  ui.S.meta.knowledge.canManage=false;await ui.render('revisions',{id:UUID});assert.equal(ui.KW.history,null);assert.equal(ui.element('kw-revision-draft'),undefined);
});

test('stale reads cannot overwrite a new route and sign-out prevents further sections or private state disclosure',async()=>{
  let resolveRead;const pending=new Promise(done=>{resolveRead=done;});const ui=fixture(call=>call.path.includes('id=slow')?pending:undefined);const first=ui.render('all',{id:'slow'});await ui.render('faq');const current=ui.html;resolveRead({article:article({id:'slow',content:'Private stale response'})});await first;assert.equal(ui.html,current);
  let resolveWrite;const send=new Promise(done=>{resolveWrite=done;});const signed=fixture(call=>call.body?send:undefined);await signed.prepare('Multiple source sections\r\n'.repeat(1200));signed.KW.upload.confirmed=true;const upload=signed.save();assert.equal(writes(signed).length,1);signed.S.user=null;signed.clearKnowledgeWorkspaceSession();resolveWrite(receipt(writes(signed)[0].body));await upload;assert.equal(writes(signed).length,1);assert.equal(signed.KW.upload,null);assert.equal(signed.KW.editor,null);
  assert.equal(signed.html,'','The signed-out DOM no longer contains private text');
});

test('an in-flight private read is discarded when management access changes even before a route change',async()=>{
  let resolve;const pending=new Promise(done=>{resolve=done;});const ui=fixture(call=>call.path.includes('id=')?pending:undefined);
  const read=ui.render('manage',{edit:UUID});ui.S.meta.knowledge.canManage=false;resolve({document:doc({draft:values({content:'Private text after revoked scope'})})});await read;
  assert.equal(ui.KW.editor,null);assert.doesNotMatch(ui.html,/Private text after revoked scope/);await ui.render('manage',{edit:UUID});assert.match(ui.html,/Administrator access required/);
});

test('403 on an editor save clears all retained private work and displays the denial without saved-text leakage',async()=>{
  const ui=fixture(call=>{if(call.body)throw Object.assign(Error('Administrator access has been revoked'),{status:403});});
  await ui.prepare('Private retained upload text');await ui.render('manage',{edit:UUID});ui.KW.history={events:[event()]};ui.change('kw-edit-content','Private unsaved editor text');
  await ui.kwExecuteEditor(ui.KW.request,'save_draft');assert.equal(ui.KW.editor,null);assert.equal(ui.KW.upload,null);assert.equal(ui.KW.history,null);assert.match(ui.html,/Knowledge access denied/);assert.doesNotMatch(ui.html,/Private retained upload text|Private unsaved editor text|kw-edit-content|kw-upload-original/);
});

test('403 during a multi-section upload clears receipts and stops later sections even when the shell still has an account',async()=>{
  const ui=fixture(call=>{if(call.body)throw Object.assign(Error('Complete required account security before continuing'),{status:403});});
  await ui.prepare('Sensitive upload words\r\n'.repeat(1400));ui.KW.upload.confirmed=true;await ui.save();assert.equal(writes(ui).length,1);assert.equal(ui.KW.upload,null);assert.equal(ui.KW.editor,null);assert.match(ui.html,/Knowledge access denied/);assert.doesNotMatch(ui.html,/Sensitive upload words/);
});

test('403 on a subsequent knowledge read also clears retained private editors from an earlier route',async()=>{
  let deny=false;const ui=fixture(call=>{if(deny&&!call.body)throw Object.assign(Error('Access changed'),{status:403});});
  await ui.render('manage',{edit:UUID});ui.change('kw-edit-content','Retained private draft');deny=true;await ui.render('all');assert.equal(ui.KW.editor,null);assert.equal(ui.KW.upload,null);assert.match(ui.html,/Knowledge access denied/);assert.doesNotMatch(ui.html,/Retained private draft/);
});

test('unfinished local work warns on page leave, while verified upload completion and sign-out remove the warning',async()=>{
  const ui=fixture();await ui.prepare('Complete local source');let prevented=0;const leave=()=>ui.listeners.get('beforeunload')({preventDefault(){prevented++;}});leave();assert.equal(prevented,0);ui.KW.upload.started=true;leave();assert.equal(prevented,1);ui.KW.upload.verified=true;leave();assert.equal(prevented,1);
  await ui.render('manage',{edit:UUID});ui.change('kw-edit-title','Unsaved local title');leave();assert.equal(prevented,2);ui.S.user=null;ui.clearKnowledgeWorkspaceSession();leave();assert.equal(prevented,2);
});
