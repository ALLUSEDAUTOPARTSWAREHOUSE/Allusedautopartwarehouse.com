/** Native operations knowledge. All persistence is in OPS, never READ.
 * The route supplies an actively verified staging user; this module also checks
 * every read/write capability and never upgrades a generic staff department. */
import { rank, requireRank, rows, one, fail } from './data.js';
import { KNOWLEDGE_STARTERS, KNOWLEDGE_CATEGORIES, KNOWLEDGE_ROLES } from './knowledge-data.js';

const PAGE_SIZE = 20;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const VERSION = /^[a-f0-9]{64}$/;
const INTENTS = ['create_draft','save_draft','publish','unpublish'];
const PART_TYPES = ['engine','transmission','general'];
const COLLECTIONS = Object.freeze([{key:'all',label:'All guidance'},{key:'faq',label:'FAQs'},{key:'rebuttal',label:'Rebuttals'},{key:'history',label:'History playbooks'}]);
const ROLE_LABELS = {sales_agent:'Sales team',support_team:'Customer support',buying_team:'Buying team',finance_team:'Finance team',developer_team:'Developer team'};
const ARTICLE_FIELDS = 'id,status,draft_json,published_json,revision,created_at,updated_at,published_at';
const EVENT_FIELDS = 'id,article_id,actor_id,actor_email,actor_name,actor_role,intent,payload_hash,previous_version,next_version,response_json,created_at';

function issue(message,status=400,code='INVALID_KNOWLEDGE') {
  try { fail(message,status); } catch(error) { error.code=code; error.knowledge=true; throw error; }
}
function authorized(user,admin=false) {
  if (!user || typeof user.id!=='string' || !user.id || user.id.length>200) issue('Sign in to open the knowledge library.',401,'UNAUTHORIZED');
  if (!['sales','staff','manager','admin'].includes(user.role) || user.is_active===0 || user.is_active===false) issue('Your account cannot access this knowledge workspace.',403,'FORBIDDEN');
  requireRank(user,admin?4:1);
  return {id:user.id,name:String(user.name||user.email||'Portal user').slice(0,200),email:String(user.email||'').slice(0,254),role:user.role};
}
function object(value) { return value && typeof value==='object' && !Array.isArray(value); }
function exactKeys(value,allowed,label='request') {
  if (!object(value) || Object.keys(value).some(key=>!allowed.includes(key))) issue(`The knowledge ${label} contains unsupported fields.`);
}
function trimmed(value,min,max,label) {
  if (typeof value!=='string') issue(`Enter a valid ${label}.`);
  const result=value.trim();
  if (result.length<min || result.length>max || /[\u0000-\u001f]/.test(result)) issue(`Enter a valid ${label} between ${min} and ${max} characters.`);
  return result;
}
function parseValues(raw) {
  exactKeys(raw,['title','category','partType','brand','summary','content','audience','sourceLabel'],'article');
  if (!Object.hasOwn(KNOWLEDGE_CATEGORIES,raw.category) || !PART_TYPES.includes(raw.partType)) issue('Choose a supported knowledge category and part type.');
  const brand=raw.brand??null;
  if (brand!==null && (typeof brand!=='string'||brand.length>60||!/^[a-z0-9-]+$/.test(brand))) issue('Choose a valid brand slug or all brands.');
  if (typeof raw.content!=='string'||raw.content.length<1||raw.content.length>24000||raw.content.includes('\u0000')) issue('Include the complete article text, up to 24,000 text units, without null characters.');
  if (!Array.isArray(raw.audience)||!raw.audience.length||raw.audience.length>KNOWLEDGE_ROLES.length||new Set(raw.audience).size!==raw.audience.length||raw.audience.some(role=>!KNOWLEDGE_ROLES.includes(role))) issue('Choose each supported department once.');
  return {title:trimmed(raw.title,2,160,'title'),category:raw.category,partType:raw.partType,brand,summary:trimmed(raw.summary,0,500,'summary'),content:raw.content,audience:[...raw.audience],sourceLabel:trimmed(raw.sourceLabel,2,160,'source label')};
}
function decode(value) { try { return typeof value==='string'?JSON.parse(value):value; } catch { issue('A saved knowledge record needs a storage review.',503,'KNOWLEDGE_STORAGE_INVALID'); } }
function savedValues(value) {
  try { return parseValues(decode(value)); } catch { issue('A saved knowledge record needs a storage review.',503,'KNOWLEDGE_STORAGE_INVALID'); }
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  return object(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
}
async function digest(value) {
  const buffer=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(value))));
  return Array.from(new Uint8Array(buffer),value=>value.toString(16).padStart(2,'0')).join('');
}
function storageMissing(error) { return /no such (?:table|column)|has no column named/i.test(String(error?.message||'')); }
function storageFailure(error) {
  if (error?.knowledge || (error?.status===401||error?.status===403)) throw error;
  if (storageMissing(error)) issue('Knowledge storage is not ready. Apply the reviewed operations knowledge migration.',503,'KNOWLEDGE_STORAGE_UNAVAILABLE');
  issue('Knowledge storage could not be verified. Try again after the connection is restored.',503,'KNOWLEDGE_UNAVAILABLE');
}
function database(env) {
  if (!env?.OPS) issue('Operations knowledge storage is not connected.',503,'KNOWLEDGE_STORAGE_UNAVAILABLE');
  return env.OPS;
}
function mappedRole(user) { return user?.role==='sales'?'sales_agent':user?.role==='staff'?'support_team':null; }
function permitted(values,user) { return rank(user)>=3 || values.audience.includes(mappedRole(user)); }
function sourceUrl(id) { return `/admin/#/knowledge/all?id=${encodeURIComponent(id)}`; }
function collectionMatch(values,collection) {
  return collection==='all'||(collection==='faq'&&/^FAQ:/i.test(values.title))||(collection==='rebuttal'&&values.category==='sales_objections')||(collection==='history'&&['part_history','customer_history'].includes(values.category));
}
const STARTERS=Object.freeze(KNOWLEDGE_STARTERS.map((raw,index)=>{
  const {id,...input}=raw;
  if (typeof id!=='string'||!/^builtin-[a-z0-9-]{1,120}$/.test(id)||KNOWLEDGE_STARTERS.slice(0,index).some(item=>item.id===id)) throw Error('Knowledge starter IDs must be unique builtin references.');
  const values=parseValues(input); Object.freeze(values.audience);
  return Object.freeze({id,...values});
}));

export function knowledgeMeta(user) {
  const canRead=Boolean(user?.id&&['sales','staff','manager','admin'].includes(user.role)&&user.is_active!==0&&user.is_active!==false);
  return {canRead,canManage:canRead&&rank(user)===4,canReadAllPublished:canRead&&rank(user)>=3,sourceRole:String(user?.role||''),mappedRole:mappedRole(user),
    roleMappingNote:'Access uses your existing portal account. Sales accounts read sales guidance; general staff accounts read support guidance. Managers and administrators read all published guidance. Only administrators edit drafts, publish, and read revision history. Buying- or finance-only articles are not granted to general staff. Accounts from other dashboards are not automatically linked.',
    categories:Object.entries(KNOWLEDGE_CATEGORIES).map(([key,label])=>({key,label})),roles:KNOWLEDGE_ROLES.map(key=>({key,label:ROLE_LABELS[key]||key})),collections:COLLECTIONS.map(item=>({...item})),
    limits:{pageSize:20,maxPage:1000,maxContentUnits:24000,maxUploadBytes:1048576,uploadSectionUnits:12000,maxUploadSections:128}};
}
function queryInput(params={}) {
  const get=key=>params instanceof URLSearchParams?params.get(key):params?.[key];
  const rawPage=get('page'), page=rawPage===null||rawPage===undefined||rawPage===''?1:Number(rawPage);
  if (!Number.isSafeInteger(page)||page<1||page>1000||(typeof rawPage==='string'&&!/^\d+$/.test(rawPage))) issue('Choose a knowledge page from 1 to 1,000.');
  const q=get('q')??'',brand=get('brand')||null,category=get('category')||null,partType=get('partType')||null,collection=get('collection')||'all';
  if (typeof q!=='string'||q.trim().length>120||q.includes('\u0000')) issue('Keep the knowledge search to 120 characters.');
  if (brand&&(typeof brand!=='string'||brand.length>60||!/^[a-z0-9-]+$/.test(brand))) issue('Choose a valid brand filter.');
  if (category&&!Object.hasOwn(KNOWLEDGE_CATEGORIES,category)) issue('Choose a supported category.');
  if (partType&&!PART_TYPES.includes(partType)) issue('Choose a supported part type.');
  if (!COLLECTIONS.some(item=>item.key===collection)) issue('Choose a supported knowledge collection.');
  return {q:q.trim(),brand,category,partType,collection,page};
}
function conditions(input,column) {
  const pattern=input.q||null;
  return {sql:`(? IS NULL OR instr(lower(json_extract(${column},'$.title')),lower(?))>0 OR instr(lower(json_extract(${column},'$.summary')),lower(?))>0 OR instr(lower(json_extract(${column},'$.content')),lower(?))>0)
    AND (? IS NULL OR json_extract(${column},'$.brand') IS NULL OR json_extract(${column},'$.brand')=?)
    AND (? IS NULL OR json_extract(${column},'$.category')=?) AND (? IS NULL OR json_extract(${column},'$.partType')=?)
    AND (?='all' OR (?='faq' AND lower(json_extract(${column},'$.title')) LIKE 'faq:%') OR (?='rebuttal' AND json_extract(${column},'$.category')='sales_objections') OR (?='history' AND json_extract(${column},'$.category') IN ('part_history','customer_history')))`,
    params:[pattern,pattern,pattern,pattern,input.brand,input.brand,input.category,input.category,input.partType,input.partType,input.collection,input.collection,input.collection,input.collection]};
}
async function builtinArticle(starter) { return {...starter,audience:[...starter.audience],origin:'builtin',status:'published',version:await digest(starter),updatedAt:null,publishedAt:null,sourceUrl:sourceUrl(starter.id)}; }
async function article(row) {
  const values=savedValues(row.published_json);
  return {id:row.id,...values,origin:'managed',status:'published',version:await digest({content:values,publishedAt:row.published_at}),updatedAt:row.published_at,publishedAt:row.published_at,sourceUrl:sourceUrl(row.id)};
}
async function document(row) {
  if (!row||!UUID.test(row.id)||!['draft','published','unpublished'].includes(row.status)||typeof row.revision!=='string') issue('This knowledge document needs a storage review.',503,'KNOWLEDGE_STORAGE_INVALID');
  const draft=row.draft_json===null?null:savedValues(row.draft_json),published=row.published_json===null?null:savedValues(row.published_json);
  if (!draft&&!published) issue('This article has no saved content.',503,'KNOWLEDGE_STORAGE_INVALID');
  return {id:row.id,origin:'managed',version:await digest(row),status:row.status,values:published||draft,draft,updatedAt:row.updated_at,publishedAt:row.published_at||null};
}

export async function searchKnowledge(env,user,params={}) {
  authorized(user);
  const input=queryInput(params),offset=(input.page-1)*PAGE_SIZE,search=input.q.toLowerCase();
  const matching=STARTERS.filter(item=>permitted(item,user)&&(!input.brand||!item.brand||item.brand===input.brand)&&(!input.category||item.category===input.category)&&(!input.partType||item.partType===input.partType)&&collectionMatch(item,input.collection)&&(!search||`${item.title} ${item.summary} ${item.content}`.toLowerCase().includes(search)));
  const builtin=await Promise.all(matching.slice(offset,offset+21).map(builtinArticle)),room=21-builtin.length;
  let managed=[],storageReady=true;
  try {
    const db=database(env),filter=conditions(input,'a.published_json');
    const records=await rows(db,`SELECT id,published_json,published_at FROM ops_knowledge_articles a
      WHERE a.status='published' AND a.published_json IS NOT NULL AND (?=1 OR EXISTS(SELECT 1 FROM json_each(a.published_json,'$.audience') WHERE value=?))
      AND ${filter.sql} ORDER BY a.published_at DESC,a.id LIMIT ? OFFSET ?`,[rank(user)>=3?1:0,mappedRole(user),...filter.params,Math.max(0,room),Math.max(0,offset-matching.length)]);
    managed=await Promise.all(records.map(article));
  } catch(error) {
    if (storageMissing(error)||error?.code==='KNOWLEDGE_STORAGE_UNAVAILABLE') storageReady=false;
    else storageFailure(error);
  }
  const combined=[...builtin,...managed];
  return {articles:combined.slice(0,PAGE_SIZE),page:input.page,pageSize:PAGE_SIZE,hasMore:combined.length>PAGE_SIZE,scope:rank(user)>=3?'published_all':'published_for_role',checkedAt:new Date().toISOString(),storageReady};
}
export async function getKnowledgeArticle(env,user,id) {
  authorized(user);
  if (typeof id!=='string'||(!UUID.test(id)&&!/^builtin-[a-z0-9-]{1,120}$/.test(id))) issue('Choose a valid knowledge article.');
  const builtin=STARTERS.find(item=>item.id===id);
  if (builtin) return permitted(builtin,user)?builtinArticle(builtin):null;
  if (id.startsWith('builtin-')) return null;
  try {
    const row=await one(database(env),`SELECT id,published_json,published_at FROM ops_knowledge_articles a WHERE a.id=? AND a.status='published' AND a.published_json IS NOT NULL
      AND (?=1 OR EXISTS(SELECT 1 FROM json_each(a.published_json,'$.audience') WHERE value=?))`,[id,rank(user)>=3?1:0,mappedRole(user)]);
    return row?article(row):null;
  } catch(error) { storageFailure(error); }
}

/** A chat reply can inherit several published dependencies. Return their exact
 * canonical values in one bounded read so atomic publication guards do not
 * require one D1 request per article. Publication and audience checks are the
 * same as the single-article read above. */
export async function getKnowledgeArticleBatch(env,user,ids) {
  authorized(user);
  if (!Array.isArray(ids)||ids.length>16||ids.some(id=>typeof id!=='string'||!UUID.test(id))) issue('Choose a bounded list of knowledge articles.');
  const unique=[...new Set(ids)];if(!unique.length)return [];
  try {
    const records=await rows(database(env),`SELECT id,published_json,published_at FROM ops_knowledge_articles a WHERE a.id IN (${unique.map(()=>'?').join(',')}) AND a.status='published' AND a.published_json IS NOT NULL
      AND (?=1 OR EXISTS(SELECT 1 FROM json_each(a.published_json,'$.audience') WHERE value=?))`,[...unique,rank(user)>=3?1:0,mappedRole(user)]);
    return Promise.all(records.map(article));
  } catch(error) { storageFailure(error); }
}

const ASSISTANT_CATEGORIES=Object.freeze({sales:['fitment','sales_objections','payments_quotes'],support:['customer_support','customer_history','returns_disputes'],buying:['sourcing','fitment','part_history'],orders:['shipping_orders','payments_quotes','policies'],disputes:['returns_disputes','policies','customer_history'],reputation:['customer_support','customer_history','marketing_content'],content:['marketing_content','parts_catalog','policies']});
const SEARCH_STOP=new Set('a an the and or but for from with into that this these those what which when where how why who please help show tell give make model year customer customers record records request requested need needs want wants company auapw'.split(' '));
function assistantTerms(context){
 const record=context.record||{};
 const seed=[context.instruction,record.part_description,record.part_needed,record.name,record.title,record.subject,record.description,record.reason,record.reason_code,record.make,record.model].filter(value=>typeof value==='string').join(' ').normalize('NFKC').toLowerCase();
 return [...new Set(seed.split(/[^\p{L}\p{N}_-]+/u).filter(term=>term.length>=3&&term.length<=40&&!SEARCH_STOP.has(term)))].slice(0,10);
}
function assistantScore(values,terms,categories){return terms.reduce((sum,term)=>sum+(values.title.toLowerCase().includes(term)?6:0)+(values.summary.toLowerCase().includes(term)?3:0)+(values.content.toLowerCase().includes(term)?1:0),categories.includes(values.category)?3:0);}
function assistantExcerpt(content,terms){
 if(content.length<=1500)return {content,partial:false};
 const lower=content.toLowerCase(),positions=terms.map(term=>lower.indexOf(term)).filter(index=>index>=0);let start=positions.length?Math.max(0,Math.min(...positions)-250):0;
 if(start){const boundary=content.indexOf('\n',start);if(boundary>=start&&boundary<start+200)start=boundary+1;}
 let end=Math.min(content.length,start+1500);if(end<content.length&&/[\uD800-\uDBFF]/.test(content[end-1]))end--;
 return {content:content.slice(start,end),partial:start>0||end<content.length};
}

/** Bounded, deterministic published-only retrieval. Queued jobs retain only the
 * resulting IDs/versions; current content is loaded again at execution time. */
export async function retrieveAssistantKnowledge(env,user,context={}){
 authorized(user);const categories=ASSISTANT_CATEGORIES[context.team]||['general'],terms=assistantTerms(context);
 const builtin=STARTERS.filter(values=>permitted(values,user)).map(values=>({values,score:assistantScore(values,terms,categories),origin:'builtin'})).filter(item=>item.score>0);
 let managed=[],storageReady=true;
 try{
  const clauses=terms.map(()=>"(CASE WHEN instr(lower(json_extract(a.published_json,'$.title')),?)>0 THEN 6 ELSE 0 END+CASE WHEN instr(lower(json_extract(a.published_json,'$.summary')),?)>0 THEN 3 ELSE 0 END+CASE WHEN instr(lower(json_extract(a.published_json,'$.content')),?)>0 THEN 1 ELSE 0 END)");
  clauses.push(`CASE WHEN json_extract(a.published_json,'$.category') IN (${categories.map(()=>'?').join(',')}) THEN 3 ELSE 0 END`);
  const records=await rows(database(env),`SELECT id,published_json,published_at,relevance FROM (SELECT a.id,a.published_json,a.published_at,${clauses.join('+')} AS relevance FROM ops_knowledge_articles a WHERE a.status='published' AND a.published_json IS NOT NULL AND (?=1 OR EXISTS(SELECT 1 FROM json_each(a.published_json,'$.audience') WHERE value=?))) WHERE relevance>0 ORDER BY relevance DESC,published_at DESC,id ASC LIMIT 32`,[...terms.flatMap(term=>[term,term,term]),...categories,rank(user)>=3?1:0,mappedRole(user)]);
  managed=records.map(row=>({values:{id:row.id,...savedValues(row.published_json)},row,score:Number(row.relevance),origin:'managed'}));
 }catch(error){if(storageMissing(error)||error?.code==='KNOWLEDGE_STORAGE_UNAVAILABLE')storageReady=false;else storageFailure(error);}
 const selected=[...builtin,...managed].sort((left,right)=>right.score-left.score||(left.origin===right.origin?0:left.origin==='managed'?-1:1)||String(right.row?.published_at||'').localeCompare(String(left.row?.published_at||''))||left.values.id.localeCompare(right.values.id)).slice(0,4);
 const articles=await Promise.all(selected.map(async item=>{const current=item.origin==='builtin'?await builtinArticle(item.values):await article(item.row);const excerpt=assistantExcerpt(current.content,terms);return {id:current.id,title:current.title,sourceLabel:current.sourceLabel,sourceUrl:current.sourceUrl,version:current.version,publishedAt:current.publishedAt,collection:/^FAQ:/i.test(current.title)?'faq':current.category==='sales_objections'?'rebuttal':['part_history','customer_history'].includes(current.category)?'history':'all',...excerpt,...(item.row?{publicationGuard:{id:item.row.id,publishedAt:item.row.published_at,publishedJson:item.row.published_json}}:{})};}));
 return {articles,storageReady,checkedAt:new Date().toISOString(),notice:storageReady?'Only current published guidance permitted for this account is supplied.': 'Managed knowledge storage is unavailable; only permitted built-in published guidance is supplied.'};
}

export async function assistantKnowledgeCurrent(env,user,sources,cache=new Map()){
 authorized(user);if(!Array.isArray(sources)||sources.length>4)return false;
 for(const source of sources){
  if(!object(source)||typeof source.id!=='string'||!VERSION.test(source.version||''))return false;
  if(!cache.has(source.id))cache.set(source.id,getKnowledgeArticle(env,user,source.id).then(value=>value?{id:value.id,version:value.version}:null));
  const current=await cache.get(source.id);if(!current||current.version!==source.version)return false;
 }
 return true;
}

/** A 100-job page can reference 400 articles. Recheck publication/audience in
 * batches of 90 IDs rather than issuing hundreds of D1 reads. */
export async function preloadAssistantKnowledge(env,user,sources,cache=new Map()){
 authorized(user);if(!Array.isArray(sources)||sources.length>400)issue('The assistant reference list is too large.');
 const ids=[...new Set(sources.filter(source=>object(source)&&typeof source.id==='string').map(source=>source.id))],managed=[];
 for(const id of ids){
  if(cache.has(id))continue;
  if(UUID.test(id)){managed.push(id);continue;}
  const builtin=STARTERS.find(item=>item.id===id);
  cache.set(id,builtin&&permitted(builtin,user)?builtinArticle(builtin).then(value=>({id:value.id,version:value.version})):null);
 }
 for(let offset=0;offset<managed.length;offset+=90){
  const batch=managed.slice(offset,offset+90);for(const id of batch)cache.set(id,null);
  try{
   const records=await rows(database(env),`SELECT id,published_json,published_at FROM ops_knowledge_articles a WHERE a.id IN (${batch.map(()=>'?').join(',')}) AND a.status='published' AND a.published_json IS NOT NULL AND (?=1 OR EXISTS(SELECT 1 FROM json_each(a.published_json,'$.audience') WHERE value=?))`,[...batch,rank(user)>=3?1:0,mappedRole(user)]);
   for(const row of records){const current=await article(row);cache.set(current.id,{id:current.id,version:current.version});}
  }catch(error){if(!storageMissing(error)&&error?.code!=='KNOWLEDGE_STORAGE_UNAVAILABLE')storageFailure(error);}
 }
 return cache;
}
export async function listKnowledgeDocuments(env,user,params={}) {
  authorized(user,true);
  const input=queryInput(params);
  try {
    const db=database(env),filter=conditions(input,'coalesce(draft_json,published_json)');
    await rows(db,`SELECT ${EVENT_FIELDS} FROM ops_knowledge_events LIMIT 0`);
    const records=await rows(db,`SELECT ${ARTICLE_FIELDS} FROM ops_knowledge_articles WHERE ${filter.sql} ORDER BY updated_at DESC,id LIMIT 21 OFFSET ?`,[...filter.params,(input.page-1)*PAGE_SIZE]);
    const documents=await Promise.all(records.slice(0,PAGE_SIZE).map(document));
    return {articles:documents.map(doc=>{const values=doc.draft||doc.values;return {id:doc.id,version:doc.version,status:doc.status,hasDraft:Boolean(doc.draft),title:values.title,summary:values.summary,category:values.category,partType:values.partType,brand:values.brand,sourceLabel:values.sourceLabel,updatedAt:doc.updatedAt,publishedAt:doc.publishedAt};}),page:input.page,pageSize:PAGE_SIZE,hasMore:records.length>PAGE_SIZE,checkedAt:new Date().toISOString(),storageReady:true};
  } catch(error) {
    if (storageMissing(error)||error?.code==='KNOWLEDGE_STORAGE_UNAVAILABLE') return {articles:[],page:input.page,pageSize:PAGE_SIZE,hasMore:false,checkedAt:new Date().toISOString(),storageReady:false};
    storageFailure(error);
  }
}
export async function getKnowledgeDocument(env,user,id) {
  authorized(user,true);
  if (typeof id!=='string'||!UUID.test(id)) issue('Choose a managed article. Built-in guidance must be copied to a new draft before editing.');
  try { const row=await one(database(env),`SELECT ${ARTICLE_FIELDS} FROM ops_knowledge_articles WHERE id=?`,[id]);return row?document(row):null; }
  catch(error) { storageFailure(error); }
}
function mutationInput(input) {
  exactKeys(input,['intent','requestId','articleId','expectedVersion','values']);
  if (!INTENTS.includes(input.intent)||typeof input.requestId!=='string'||!UUID.test(input.requestId)) issue('Choose a valid knowledge action and request reference.');
  if (input.intent==='create_draft') { if (input.articleId!==undefined||input.expectedVersion!==undefined) issue('A new draft cannot replace an existing article.'); }
  else if (typeof input.articleId!=='string'||!UUID.test(input.articleId)||typeof input.expectedVersion!=='string'||!VERSION.test(input.expectedVersion)) issue('Open the exact article and include its current saved version.');
  const values=input.values===undefined?undefined:parseValues(input.values);
  if (input.intent!=='unpublish'&&!values) issue('Include the complete reviewed article content.');
  return {intent:input.intent,requestId:input.requestId,...(input.articleId!==undefined?{articleId:input.articleId,expectedVersion:input.expectedVersion}:{}),...(values?{values}:{})};
}
function validateSnapshot(value,articleId,nextVersion) {
  if (!object(value)||value.id!==articleId||!UUID.test(value.id)||value.version!==nextVersion||!VERSION.test(value.version)||value.origin!=='managed'||!['draft','published','unpublished'].includes(value.status)||typeof value.updatedAt!=='string'||(value.publishedAt!==null&&typeof value.publishedAt!=='string')) issue('A saved knowledge history snapshot needs a storage review.',503,'KNOWLEDGE_HISTORY_INVALID');
  savedValues(value.values);
  if (value.draft!==null) savedValues(value.draft);
  return value;
}
function receipt(row,user,input,payloadHash) {
  if (row.actor_id!==user.id||row.payload_hash!==payloadHash) issue('This request reference belongs to a different knowledge action.',409,'REQUEST_CONFLICT');
  const result=decode(row.response_json);
  if (!object(result)||result.requestId!==input.requestId||result.intent!==input.intent||row.intent!==input.intent||typeof result.message!=='string') issue('The saved knowledge receipt needs a storage review.',503,'KNOWLEDGE_HISTORY_INVALID');
  validateSnapshot(result.document,row.article_id,row.next_version);
  return {...result,duplicate:true};
}
export async function mutateKnowledge(env,user,raw) {
  const person=authorized(user,true),input=mutationInput(raw),payloadHash=await digest(input);
  let db;
  try {
    db=database(env);
    const previous=await one(db,`SELECT ${EVENT_FIELDS} FROM ops_knowledge_events WHERE id=?`,[input.requestId]);
    if (previous) return receipt(previous,person,input,payloadHash);
    const id=input.articleId||crypto.randomUUID(),current=input.articleId?await one(db,`SELECT ${ARTICLE_FIELDS} FROM ops_knowledge_articles WHERE id=?`,[id]):null;
    if (input.intent!=='create_draft'&&!current) issue('This article no longer exists.',404,'KNOWLEDGE_NOT_FOUND');
    const before=current?await document(current):null;
    if (before&&before.version!==input.expectedVersion) issue('This article changed after it was opened. Reload and review the current version.',409,'KNOWLEDGE_STALE');
    if (input.intent==='unpublish'&&before.status!=='published') issue('This article is already private.',409,'KNOWLEDGE_ALREADY_PRIVATE');
    const time=new Date().toISOString(),revision=crypto.randomUUID(),serialized=input.values?JSON.stringify(input.values):null;
    const next={id,status:current?.status||'draft',draft_json:current?.draft_json??null,published_json:current?.published_json??null,revision,created_at:current?.created_at||time,updated_at:time,published_at:current?.published_at??null};
    if (input.intent==='create_draft'||input.intent==='save_draft') next.draft_json=serialized;
    else if (input.intent==='publish') { next.published_json=serialized;next.draft_json=null;next.status='published';next.published_at=time; }
    else next.status='unpublished';
    const nextDocument=await document(next),message=input.intent==='publish'?'Published for the selected departments.':input.intent==='unpublish'?'Unpublished. Staff search can no longer retrieve this article.':'Private draft saved. Published guidance is unchanged.';
    const result={document:nextDocument,message,requestId:input.requestId,intent:input.intent};
    const change=current?db.prepare(`UPDATE ops_knowledge_articles SET status=?,draft_json=?,published_json=?,revision=?,updated_at=?,published_at=?
      WHERE id=? AND revision=? AND updated_at=? AND status=? AND draft_json IS ? AND published_json IS ?`).bind(next.status,next.draft_json,next.published_json,next.revision,next.updated_at,next.published_at,id,current.revision,current.updated_at,current.status,current.draft_json,current.published_json)
      :db.prepare(`INSERT INTO ops_knowledge_articles(${ARTICLE_FIELDS}) VALUES(?,?,?,?,?,?,?,?)`).bind(next.id,next.status,next.draft_json,next.published_json,next.revision,next.created_at,next.updated_at,next.published_at);
    // D1 batch is atomic. If the compare-and-swap matched zero rows, the guard
    // deliberately violates next_version NOT NULL and rolls the entire batch
    // back. A duplicate request UUID likewise rolls back its article write.
    const audit=db.prepare(`INSERT INTO ops_knowledge_events(id,article_id,actor_id,actor_email,actor_name,actor_role,intent,payload_hash,previous_version,next_version,response_json,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM ops_knowledge_articles WHERE id=? AND revision=?) THEN ? ELSE NULL END,?,?)`)
      .bind(input.requestId,id,person.id,person.email,person.name,person.role,input.intent,payloadHash,before?.version||null,id,revision,nextDocument.version,JSON.stringify(result),time);
    try {
      const outcome=await db.batch([change,audit]);
      if (!Array.isArray(outcome)||outcome.length!==2||outcome.some(item=>item?.success===false)) throw Error('Knowledge batch acknowledgment unavailable');
      return result;
    } catch(error) {
      // Recover a concurrent identical request or a lost commit acknowledgment
      // using the durable actor/payload-bound receipt, never an optimistic toast.
      let recovered;
      try { recovered=await one(db,`SELECT ${EVENT_FIELDS} FROM ops_knowledge_events WHERE id=?`,[input.requestId]); }
      catch { issue('The save acknowledgment could not be verified. Retry the exact saved request reference.',503,'KNOWLEDGE_SAVE_UNCERTAIN'); }
      if (recovered) return receipt(recovered,person,input,payloadHash);
      if (storageMissing(error)) storageFailure(error);
      if (/ops_knowledge_events\.next_version|UNIQUE constraint failed: ops_knowledge_articles\.id/i.test(String(error?.message||''))) issue('This article changed during the save. Reload and review the current version.',409,'KNOWLEDGE_STALE');
      issue('The knowledge save was not confirmed. Keep the exact request reference and retry after storage is available.',503,'KNOWLEDGE_SAVE_UNCERTAIN');
    }
  } catch(error) { storageFailure(error); }
}
export async function getKnowledgeHistory(env,user,params={}) {
  authorized(user,true);
  const get=key=>params instanceof URLSearchParams?params.get(key):params?.[key],articleId=get('articleId')||get('id')||null;
  if (articleId&&(typeof articleId!=='string'||!UUID.test(articleId))) issue('Choose a valid managed article history.');
  const {page}=queryInput({page:get('page')});
  try {
    const db=database(env);
    if (articleId&&!await one(db,'SELECT id FROM ops_knowledge_articles WHERE id=?',[articleId])) issue('Managed article not found.',404,'KNOWLEDGE_NOT_FOUND');
    const records=await rows(db,`SELECT ${EVENT_FIELDS} FROM ops_knowledge_events${articleId?' WHERE article_id=?':''} ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ?`,[...(articleId?[articleId]:[]),(page-1)*PAGE_SIZE]);
    const events=records.slice(0,PAGE_SIZE).map(row=>{
      const stored=decode(row.response_json);
      if (!object(stored)||!INTENTS.includes(row.intent)||stored.intent!==row.intent||stored.requestId!==row.id) issue('A saved knowledge history snapshot needs a storage review.',503,'KNOWLEDGE_HISTORY_INVALID');
      const doc=validateSnapshot(stored.document,row.article_id,row.next_version);
      return {id:row.id,articleId:row.article_id,actor:{id:row.actor_id,name:row.actor_name,email:row.actor_email,role:row.actor_role},intent:row.intent,previousVersion:row.previous_version,nextVersion:row.next_version,createdAt:row.created_at,document:doc};
    });
    return {events,articleId,page,pageSize:PAGE_SIZE,hasMore:records.length>PAGE_SIZE,checkedAt:new Date().toISOString()};
  } catch(error) { storageFailure(error); }
}
