import { rank, rows, one } from './data.js';
import { REVIEW_PROVIDERS, REVIEW_LABELS, blankReviewConfig, parseReviewConfig, reviewConnectionState, reviewError, fetchGoogleReviews, fetchTrustpilotReviews } from './reviews-providers.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const VERSION=/^[a-f0-9]{64}$/;
const FIELDS='provider,revision,config_json,updated_at,updated_by,last_checked_at,last_success_at,last_state,last_message';
const RUN_FIELDS='id,provider,actor_id,actor_name,actor_email,actor_role,payload_hash,config_revision,status,message,error_code,started_at,completed_at,lease_until';
function active(user,admin=false){
  if(!user?.id||typeof user.id!=='string'||user.id.length>200)reviewError('Sign in to open company reviews.','UNAUTHORIZED',401);
  if(!['sales','staff','manager','admin'].includes(user.role)||user.is_active===0||user.is_active===false||admin&&rank(user)!==4)reviewError('Your current account cannot perform this reviews action.','FORBIDDEN',403);
  return {id:user.id,name:String(user.name||user.email||'Portal user').slice(0,200),email:String(user.email||'').slice(0,254),role:user.role};
}
function object(value){return value&&typeof value==='object'&&!Array.isArray(value);}
function keys(value,allowed){if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))reviewError('The reviews request contains unsupported fields.');}
function missing(error){return /no such (?:table|column)|has no column named/i.test(String(error?.message||''));}
function storageError(error){if(error?.reviews||[401,403].includes(error?.status))throw error;reviewError(missing(error)?'Review connection storage is not ready. Apply the reviewed operations migration.':'The saved review connection or request receipt could not be verified. Retry the same request after storage recovers.',missing(error)?'REVIEW_STORAGE_UNAVAILABLE':'REVIEW_STORAGE_ERROR',503);}
function database(env){if(!env?.OPS)reviewError('Operations review storage is not connected.','REVIEW_STORAGE_UNAVAILABLE',503);return env.OPS;}
function decode(value){try{return JSON.parse(value);}catch{reviewError('Saved review metadata needs a storage review.','REVIEW_STORAGE_INVALID',503);}}
function stable(value){return Array.isArray(value)?value.map(stable):object(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;}
async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(value))))),byte=>byte.toString(16).padStart(2,'0')).join('');}
function currentTime(options){return new Date(options?.now?options.now():Date.now());}
async function configVersion(provider,row){return digest({provider,revision:row?.revision||null,values:row?parseReviewConfig(provider,decode(row.config_json)):blankReviewConfig()});}
function budget(env){const value=Number(env?.REVIEW_DAILY_BUDGET??100);return Number.isInteger(value)&&value>=1?Math.min(200,value):100;}
function operation(row){return {requestId:row.id,provider:row.provider,status:row.status,message:row.message||'The provider read is still in progress.',errorCode:row.error_code||null,startedAt:row.started_at,completedAt:row.completed_at||null,leaseUntil:row.lease_until};}
async function connection(provider,row,env){
  const values=row?parseReviewConfig(provider,decode(row.config_json)):blankReviewConfig(),setup=reviewConnectionState(provider,values,env);
  return {provider,label:REVIEW_LABELS[provider],version:await configVersion(provider,row),values,state:setup.state,message:setup.message,updatedAt:row?.updated_at||null,lastCheckedAt:row?.last_checked_at||null,lastSuccessAt:row?.last_success_at||null,lastResult:row?.last_state||null,lastMessage:row?.last_message||null,
    contentPolicy:provider==='google'?'Google Maps reviews are fetched for this view only and are never saved in the operations database.':provider==='trustpilot'?'Only the latest 20 public reviews are cached, replaced as a complete page and hidden when 24 hours old.':'BBB listing links only. No automated review retrieval, rating or accreditation claim.',credentialPresent:provider==='google'?Boolean(env?.GOOGLE_PLACES_API_KEY):provider==='trustpilot'?Boolean(env?.TRUSTPILOT_API_KEY):false};
}
function validateFeed(feed){
  if(!object(feed)||feed.provider!=='trustpilot'||feed.storage!=='expires_within_24_hours'||!Array.isArray(feed.reviews)||feed.reviews.length>20||!Number.isFinite(Date.parse(feed.checkedAt))||!Number.isFinite(Date.parse(feed.expiresAt))
    ||feed.reviews.some(review=>!review||review.provider!=='trustpilot'||typeof review.text!=='string'||review.text.length>24000||typeof review.sourceUrl!=='string'||!/^https:\/\/www\.trustpilot\.com\/reviews\/[a-f0-9]{24}$/i.test(review.sourceUrl)))reviewError('The cached review sample could not be verified.','REVIEW_STORAGE_INVALID',503);
  return feed;
}
async function cachedFeed(db,row,now){
  if(!row||row.provider!=='trustpilot')return null;
  const cached=await one(db,'SELECT config_revision,payload_json,fetched_at,expires_at FROM ops_review_cache WHERE provider=? AND config_revision=? AND expires_at>?',['trustpilot',row.revision,now]);
  if(!cached)return null;const feed=validateFeed(decode(cached.payload_json));if(feed.expiresAt!==cached.expires_at||feed.checkedAt!==cached.fetched_at)reviewError('The cached review freshness metadata could not be verified.','REVIEW_STORAGE_INVALID',503);return feed;
}
async function schemaReady(db){await rows(db,'SELECT id,next_version FROM ops_review_events LIMIT 0');await rows(db,`SELECT ${RUN_FIELDS} FROM ops_review_runs LIMIT 0`);await rows(db,'SELECT provider,config_revision,expires_at FROM ops_review_cache LIMIT 0');}
export function reviewsMeta(user){const canRead=Boolean(user?.id&&['sales','staff','manager','admin'].includes(user.role)&&user.is_active!==0&&user.is_active!==false);return {canRead,canManage:canRead&&rank(user)===4,canRefresh:canRead,providers:REVIEW_PROVIDERS.map(key=>({key,label:REVIEW_LABELS[key]})),publicLinksPath:'/reviews',limits:{googleReviews:5,trustpilotReviews:20,cacheHours:24,timeoutSeconds:10}};}
export async function pruneReviewCache(env,options={}){
  try{const result=await database(env).prepare('DELETE FROM ops_review_cache WHERE expires_at<=?').bind(currentTime(options).toISOString()).run();return {storageReady:true,removed:result.meta?.changes||0};}
  catch(error){if(missing(error)||error?.code==='REVIEW_STORAGE_UNAVAILABLE')return {storageReady:false,removed:null};storageError(error);}
}
export async function getReviewsWorkspace(env,user,params={},options={}){
  active(user);const provider=params instanceof URLSearchParams?params.get('provider'):params.provider;
  if(provider&&!REVIEW_PROVIDERS.includes(provider))reviewError('Choose a supported review provider.');
  const now=currentTime(options).toISOString();let records=[],storageReady=true,feeds=[];
  try{const db=database(env);await schemaReady(db);const purged=await pruneReviewCache(env,options);if(!purged.storageReady)reviewError('Review storage is not ready.','REVIEW_STORAGE_UNAVAILABLE',503);records=await rows(db,`SELECT ${FIELDS} FROM ops_review_connections`);const cached=await cachedFeed(db,records.find(row=>row.provider==='trustpilot'),now);if(cached&&(!provider||provider==='trustpilot'))feeds.push(cached);}
  catch(error){if(missing(error)||error?.code==='REVIEW_STORAGE_UNAVAILABLE'){storageReady=false;records=[];feeds=[];}else storageError(error);}
  const connections=await Promise.all(REVIEW_PROVIDERS.filter(key=>!provider||key===provider).map(key=>connection(key,records.find(row=>row.provider===key),env)));
  return {connections,feeds,checkedAt:now,storageReady,canManage:rank(user)===4,canRefresh:storageReady,publicLinksPath:'/reviews',notice:storageReady?'Provider names and review attribution remain visible. No reviews are invented, filtered by rating or sent to an Assistant.':'Connection storage is unavailable. No saved configuration or reviews are assumed.',externalMessagesSent:false};
}
export async function getReviewConfiguration(env,user,options={}){
  active(user,true);const view=await getReviewsWorkspace(env,user,{},options);let history=[];
  if(view.storageReady)try{history=await rows(database(env),'SELECT id,provider,actor_name,actor_email,actor_role,previous_version,next_version,created_at FROM ops_review_events ORDER BY created_at DESC,id DESC LIMIT 20');}catch(error){storageError(error);}
  return {...view,history,credentialInstructions:{google:'Set GOOGLE_PLACES_API_KEY as a server secret. The key must allow Places API (New). Never paste it in this form.',trustpilot:'Set TRUSTPILOT_API_KEY as a server secret and confirm the account has API access. Never paste it in this form.',bbb:'No BBB API credential is used. Only an administrator-confirmed official listing link is supported.'},dailyRequestLimit:budget(env)};
}
export async function getPublicReviewLinks(env,options={}){
  try{const records=await rows(database(env),'SELECT provider,config_json FROM ops_review_connections');const links=[];
    for(const row of records){const values=parseReviewConfig(row.provider,decode(row.config_json));if(values.publicEnabled&&values.listingConfirmed&&(values.reviewUrl||values.listingUrl))links.push({provider:row.provider,label:REVIEW_LABELS[row.provider],listingUrl:values.listingUrl,reviewUrl:values.reviewUrl});}
    return {company:'AUAPW',links,enabled:links.length>0,checkedAt:currentTime(options).toISOString(),storageReady:true,notice:'Share your honest experience on the official review provider. No rating, positive-review requirement or incentive is imposed.'};
  }catch(error){if(missing(error)||error?.code==='REVIEW_STORAGE_UNAVAILABLE')return{company:'AUAPW',links:[],enabled:false,checkedAt:currentTime(options).toISOString(),storageReady:false,notice:'Customer review links are not available.'};storageError(error);}
}
function parseInput(raw){
  keys(raw,['intent','requestId','provider','expectedVersion','values']);
  if(!['configure','load_reviews'].includes(raw.intent)||!UUID.test(raw.requestId||'')||!REVIEW_PROVIDERS.includes(raw.provider)||!VERSION.test(raw.expectedVersion||''))reviewError('Choose a valid review action, request ID and current saved version.');
  if(raw.intent==='load_reviews'&&raw.values!==undefined)reviewError('Provider review reads cannot change connection settings.');
  return {intent:raw.intent,requestId:raw.requestId.toLowerCase(),provider:raw.provider,expectedVersion:raw.expectedVersion,...(raw.intent==='configure'?{values:parseReviewConfig(raw.provider,raw.values)}:{})};
}
async function savedConfigReceipt(row,actor,input,hash){
  if(row.actor_id!==actor.id||row.payload_hash!==hash)reviewError('This request ID belongs to a different review configuration action.','REQUEST_CONFLICT',409);
  const result=decode(row.response_json);if(result.requestId!==input.requestId||result.provider!==input.provider||result.intent!=='configure'||!VERSION.test(result.version)||!object(result.values))reviewError('The saved configuration receipt could not be verified.','REVIEW_STORAGE_INVALID',503);
  parseReviewConfig(input.provider,result.values);return {...result,duplicate:true};
}
async function configure(env,actor,input,options){
  const db=database(env),hash=await digest(input);await schemaReady(db);
  const previous=await one(db,'SELECT actor_id,payload_hash,response_json FROM ops_review_events WHERE id=?',[input.requestId]);if(previous)return savedConfigReceipt(previous,actor,input,hash);
  const old=await one(db,`SELECT ${FIELDS} FROM ops_review_connections WHERE provider=?`,[input.provider]),before=await configVersion(input.provider,old);
  if(before!==input.expectedVersion)reviewError('The review connection changed. Reload its current settings before saving.','REVIEW_CONFIG_STALE',409);
  const now=currentTime(options).toISOString(),revision=crypto.randomUUID(),next={provider:input.provider,revision,config_json:JSON.stringify(input.values),updated_at:now,updated_by:actor.id},version=await configVersion(input.provider,next);
  const result={requestId:input.requestId,intent:'configure',provider:input.provider,version,values:input.values,message:'Review connection settings saved. No provider request or customer message was sent.',updatedAt:now};
  const change=old?db.prepare('UPDATE ops_review_connections SET revision=?,config_json=?,updated_at=?,updated_by=?,last_checked_at=NULL,last_success_at=NULL,last_state=NULL,last_message=NULL WHERE provider=? AND revision=?').bind(revision,next.config_json,now,actor.id,input.provider,old.revision):db.prepare('INSERT INTO ops_review_connections(provider,revision,config_json,updated_at,updated_by) VALUES(?,?,?,?,?)').bind(input.provider,revision,next.config_json,now,actor.id);
  const audit=db.prepare(`INSERT INTO ops_review_events(id,provider,actor_id,actor_name,actor_email,actor_role,payload_hash,previous_version,next_version,response_json,created_at)
    VALUES(?,?,?,?,?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM ops_review_connections WHERE provider=? AND revision=?) THEN ? ELSE NULL END,?,?)`).bind(input.requestId,input.provider,actor.id,actor.name,actor.email,actor.role,hash,before,input.provider,revision,version,JSON.stringify(result),now);
  const purge=db.prepare('DELETE FROM ops_review_cache WHERE provider=? AND EXISTS(SELECT 1 FROM ops_review_connections WHERE provider=? AND revision=?)').bind(input.provider,input.provider,revision);
  try{const batch=await db.batch([change,audit,purge]);if(!Array.isArray(batch)||batch.length!==3||batch.some(item=>item?.success===false))throw Error('Configuration acknowledgment unavailable');return result;}
  catch(error){const recorded=await one(db,'SELECT actor_id,payload_hash,response_json FROM ops_review_events WHERE id=?',[input.requestId]);if(recorded)return savedConfigReceipt(recorded,actor,input,hash);const current=await one(db,`SELECT ${FIELDS} FROM ops_review_connections WHERE provider=?`,[input.provider]);if(await configVersion(input.provider,current)!==before)reviewError('The review connection changed while saving. Reload it before trying a new request.','REVIEW_CONFIG_STALE',409);throw error;}
}
async function loadReceipt(db,row,actor,input,hash,env,options,duplicate=true){
  if(row.actor_id!==actor.id||row.payload_hash!==hash)reviewError('This request ID belongs to another review read.','REQUEST_CONFLICT',409);
  const config=await one(db,`SELECT ${FIELDS} FROM ops_review_connections WHERE provider=?`,[row.provider]),now=currentTime(options).toISOString();
  const feed=row.status==='completed'&&row.provider==='trustpilot'&&config?.revision===row.config_revision?await cachedFeed(db,config,now):null;
  return {requestId:input.requestId,intent:'load_reviews',provider:input.provider,operation:operation(row),connection:await connection(input.provider,config,env),feed,duplicate,liveContentRetained:false,message:duplicate&&row.provider==='google'&&row.status==='completed'?'This read was already completed. Google review content is not stored; use a new explicit read if it is no longer visible.':row.message||'The provider read is still in progress.'};
}
async function loadReviews(env,actor,input,options){
  const db=database(env),hash=await digest(input);await schemaReady(db);
  let prior=await one(db,`SELECT ${RUN_FIELDS} FROM ops_review_runs WHERE id=?`,[input.requestId]);if(prior){if(prior.actor_id!==actor.id||prior.payload_hash!==hash)reviewError('This request ID belongs to another review read.','REQUEST_CONFLICT',409);const observed=currentTime(options).toISOString();if(prior.status==='running'&&prior.lease_until<=observed){await db.prepare("UPDATE ops_review_runs SET status='unknown',message='The provider read lease expired without a confirmed result. Start a new explicit read if needed.',error_code='READ_OUTCOME_UNKNOWN',completed_at=? WHERE id=? AND status='running' AND lease_until<=?").bind(observed,input.requestId,observed).run();prior=await one(db,`SELECT ${RUN_FIELDS} FROM ops_review_runs WHERE id=?`,[input.requestId]);}return loadReceipt(db,prior,actor,input,hash,env,options);}
  const config=await one(db,`SELECT ${FIELDS} FROM ops_review_connections WHERE provider=?`,[input.provider]);if(await configVersion(input.provider,config)!==input.expectedVersion)reviewError('The connection changed. Reload before reading its reviews.','REVIEW_CONFIG_STALE',409);
  const values=config?parseReviewConfig(input.provider,decode(config.config_json)):blankReviewConfig(),setup=reviewConnectionState(input.provider,values,env),now=currentTime(options),startedAt=now.toISOString(),leaseUntil=new Date(now.getTime()+60000).toISOString(),day=startedAt.slice(0,10)+'T00:00:00.000Z',ready=setup.state==='ready_to_check',initialState=ready?'running':'blocked',revision=config?.revision||'unconfigured';
  const insert=db.prepare(`INSERT INTO ops_review_runs(id,provider,actor_id,actor_name,actor_email,actor_role,payload_hash,config_revision,status,message,error_code,started_at,completed_at,lease_until)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM ops_review_runs WHERE started_at>=?)<?`).bind(input.requestId,input.provider,actor.id,actor.name,actor.email,actor.role,hash,revision,initialState,ready?'Provider read started.':setup.message,ready?null:setup.state.toUpperCase(),startedAt,ready?null:startedAt,leaseUntil,day,budget(env));
  try{const claims=await db.batch([db.prepare("UPDATE ops_review_runs SET status='unknown',message='The previous provider read did not finish within its lease. No successful result is assumed.',error_code='READ_OUTCOME_UNKNOWN',completed_at=? WHERE status='running' AND lease_until<=?").bind(startedAt,startedAt),insert]);if(claims[1]?.meta?.changes!==1)reviewError('The daily review read limit has been reached. Try again on the next UTC day.','REVIEW_DAILY_LIMIT',429);}
  catch(error){prior=await one(db,`SELECT ${RUN_FIELDS} FROM ops_review_runs WHERE id=?`,[input.requestId]);if(prior)return loadReceipt(db,prior,actor,input,hash,env,options);if(await one(db,"SELECT id FROM ops_review_runs WHERE provider=? AND status='running'",[input.provider]))reviewError('Another review read is already running for this provider. Wait for that request to finish.','REVIEW_READ_BUSY',409);throw error;}
  const run=await one(db,`SELECT ${RUN_FIELDS} FROM ops_review_runs WHERE id=?`,[input.requestId]);if(!ready)return loadReceipt(db,run,actor,input,hash,env,options,false);
  let feed=null,status='completed',message='Provider reviews were read successfully.',errorCode=null;
  try{feed=input.provider==='google'?await fetchGoogleReviews(env,values,{fetcher:options.fetcher,now}):await fetchTrustpilotReviews(env,values,{fetcher:options.fetcher,now});}
  catch(error){status='failed';errorCode=error.reviews?error.code:'PROVIDER_UNAVAILABLE';message=error.reviews?error.message:'The review provider response was unavailable. No successful connection is claimed.';}
  const finished=currentTime(options).toISOString();
  const terminal=db.prepare(`UPDATE ops_review_runs SET status=?,message=?,error_code=?,completed_at=? WHERE id=? AND status='running' AND lease_until>?
    AND EXISTS(SELECT 1 FROM ops_review_connections WHERE provider=? AND revision=?)`).bind(status,message,errorCode,finished,input.requestId,finished,input.provider,revision);
  const state=db.prepare(`UPDATE ops_review_connections SET last_checked_at=?,last_success_at=CASE WHEN ?='completed' THEN ? ELSE last_success_at END,last_state=?,last_message=? WHERE provider=? AND revision=?
    AND EXISTS(SELECT 1 FROM ops_review_runs WHERE id=? AND status=?)`).bind(finished,status,finished,status,message,input.provider,revision,input.requestId,status);
  const statements=[terminal,state];
  if(status==='completed'&&input.provider==='trustpilot')statements.push(db.prepare(`INSERT INTO ops_review_cache(provider,config_revision,payload_json,fetched_at,expires_at)
    SELECT 'trustpilot',?,?,?,? WHERE EXISTS(SELECT 1 FROM ops_review_runs WHERE id=? AND status='completed') AND EXISTS(SELECT 1 FROM ops_review_connections WHERE provider='trustpilot' AND revision=?)
    ON CONFLICT(provider) DO UPDATE SET config_revision=excluded.config_revision,payload_json=excluded.payload_json,fetched_at=excluded.fetched_at,expires_at=excluded.expires_at`).bind(revision,JSON.stringify(feed),feed.checkedAt,feed.expiresAt,input.requestId,revision));
  const result=await db.batch(statements);if(!Array.isArray(result)||result.length!==statements.length||result.some(item=>item?.success===false))throw Error('Read status acknowledgment unavailable');
  if(result[0]?.meta?.changes!==1){await db.prepare("UPDATE ops_review_runs SET status='stale',message='The connection changed or the read lease expired. No returned reviews were saved or displayed.',error_code='REVIEW_READ_STALE',completed_at=? WHERE id=? AND status='running'").bind(finished,input.requestId).run();feed=null;}
  const saved=await one(db,`SELECT ${RUN_FIELDS} FROM ops_review_runs WHERE id=?`,[input.requestId]),receipt=await loadReceipt(db,saved,actor,input,hash,env,options,false);
  const sameConfiguration=receipt.connection.version===input.expectedVersion;
  return {...receipt,feed:saved.status==='completed'&&sameConfiguration?feed:null,liveContentRetained:false,
    ...(!sameConfiguration&&saved.status==='completed'?{message:'This read completed under an earlier configuration. Its review content is not displayed; use the current saved settings for a new explicit read.'}:{})};
}
export async function mutateReviews(env,user,raw,options={}){
  active(user);const input=parseInput(raw),actor=active(user,input.intent==='configure');
  try{return input.intent==='configure'?await configure(env,actor,input,options):await loadReviews(env,actor,input,options);}catch(error){storageError(error);}
}
