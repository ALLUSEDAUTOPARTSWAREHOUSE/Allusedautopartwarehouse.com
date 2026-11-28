import { UI_HTML } from './ui.js';
import { getSession, login, loginTotp, loginKey, logout, assertPortalOrigin } from './staging-auth.js';
import { MODULES, ROLE_RANK, rank, requireRank, moduleFor, metaModules, listRecords, readRecord, relatedRecords, recordActivity, staffList, applyAction, event, eventStatement, rows, one, run, policy, activityList, reports, overview, fail } from './data.js';
import { TEAMS, enqueueJob, processJobs, listJobs, getJob, getAIHealth, MANUAL_JOB_SCOPE_SQL } from './ai.js';
import { searchKnowledge, getKnowledgeArticle, listKnowledgeDocuments, getKnowledgeDocument, getKnowledgeHistory, mutateKnowledge, knowledgeMeta } from './knowledge.js';
import { createManualRecord, getManualRecordReceipt, isManualRecordId } from './manual-records.js';
import { reviewsMeta, getReviewsWorkspace, getReviewConfiguration, mutateReviews, getPublicReviewLinks, pruneReviewCache } from './reviews.js';
import { renderPublicReviewPage } from './review-links-page.js';
import { SOURCE_COLUMNS } from './schema.js';
import { createTeamUser, getUserCreationReceipt, userManagementMeta } from './team-users.js';

export const BUILD = '2026.11.29-cloudflare.2';
const SECURITY = {
 'cache-control':'no-store', 'x-content-type-options':'nosniff',
 'x-frame-options':'DENY','referrer-policy':'no-referrer',
 'permissions-policy':'camera=(),microphone=(),geolocation=()',
 'strict-transport-security':'max-age=31536000; includeSubDomains',
 'x-robots-tag':'noindex, nofollow, noarchive',
};
const CSRF_COOKIE='__Host-auapw_ops_csrf';
function cookies(request){const result={};for(const s of (request.headers.get('cookie')||'').split(';')){const i=s.indexOf('=');if(i>0)result[s.slice(0,i).trim()]=s.slice(i+1).trim();}return result;}
function token(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');}
function safeEqual(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==64||b.length!==64)return false;let d=0;for(let i=0;i<64;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function csrf(request,headers){let value=cookies(request)[CSRF_COOKIE];if(!/^[a-f0-9]{64}$/.test(value||'')){value=token();headers.append('set-cookie',`${CSRF_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`);}return value;}
function checkMutation(request){assertPortalOrigin(request);if(!safeEqual(request.headers.get('x-csrf-token'),cookies(request)[CSRF_COOKIE]))fail('Refresh the page and try again. The security token is missing or expired.',403);}
function mergeHeaders(target,source){for(const [k,v] of source||[]){if(k==='set-cookie')continue;target.set(k,v);}for(const v of source?.getSetCookie?.()||[]){target.append('set-cookie',v);}if(source&&!source.getSetCookie&&source.get('set-cookie'))target.append('set-cookie',source.get('set-cookie'));}
function json(value,status=200,headers=new Headers()){const h=new Headers(SECURITY);mergeHeaders(h,headers);h.set('content-type','application/json; charset=utf-8');return new Response(JSON.stringify(value),{status,headers:h});}
async function body(request,maxBytes=20000){if(Number(request.headers.get('content-length'))>maxBytes)fail('Request is too large.',413);let text='',size=0;const reader=request.body?.getReader();if(!reader)return {};const decoder=new TextDecoder();for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();fail('Request is too large.',413);}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();try{const parsed=JSON.parse(text||'{}');if(!parsed||Array.isArray(parsed)||typeof parsed!=='object')throw 0;return parsed;}catch{fail('Enter valid request data.');}}
function teamFor(key,user){const t=TEAMS.find(x=>x.key===key);if(!t)fail('Assistant team not found.',404);const min=typeof t.minRole==='number'?t.minRole:(ROLE_RANK[t.minRole]||1);requireRank(user,min);return t;}
function visibleJob(job,user){if(!job)return false;const m=MODULES.find(x=>x.key===job.module);if(!m||rank(user)<m.min)return false;return rank(user)>=3||job.owner_id===user.id||job.ownerId===user.id;}
async function dispatchJob(env,id){if(env.AI_QUEUE){await env.AI_QUEUE.send({jobId:id},{contentType:'json'});return true;}return false;}
async function visibleCurrentJob(env,job,user){
 if(!visibleJob(job,user))return false;
 const id=job.record_id||job.recordId;
 if(!isManualRecordId(id))return true;
 try{await readRecord(env,user,job.module,id);return true;}catch(error){if([403,404].includes(error.status))return false;throw error;}
}
function jobFilters(user){return {ownerId:rank(user)<3?user.id:undefined,manualScopeUserId:rank(user)<3?user.id:undefined,allowedModules:MODULES.filter(m=>rank(user)>=m.min).map(m=>m.key),viewer:user};}
async function authUser(env,request,headers){const session=await getSession(env,request);mergeHeaders(headers,session.headers);const s=session.data||{};if(!s.user||rank(s.user)<1)return {user:null,session:s};if(s.mustChangePassword||s.mustEnrolTotp)return {user:null,session:s,setupRequired:true};return {user:s.user,session:s};}
function liveSessionVerifier(env,request){return async()=>{const current=await authUser(env,request,new Headers());return current.user;};}
async function queueForRecord(env,user,key,id,record,activity,instruction='',teamKey,automatic=true){
 const m=moduleFor(key,user),team=teamFor(teamKey||m.team,user);const p=await policy(env);
 if(!p.enabled)fail('Assistant automation is paused. An administrator can enable it in Settings.',409);
 return enqueueJob(env,{team:team.key,module:key,recordId:id,user,record,activity,instruction,automatic});
}
async function probeSchema(db,tables){
 if(typeof db?.prepare!=='function')return {ready:false,state:'missing_binding'};
 const checks=await Promise.allSettled(Object.entries(tables).map(([table,fields])=>rows(db,`SELECT ${fields.map(field=>'"'+table+'"."'+field+'"').join(',')} FROM "${table}" LIMIT 0`)));
 return {ready:checks.every(check=>check.status==='fulfilled'),state:checks.every(check=>check.status==='fulfilled')?'ready':'storage_unavailable'};
}
async function settingsView(env,user){
 const checkedAt=new Date().toISOString();
 const sourceTables=Object.fromEntries(MODULES.map(module=>[module.table,SOURCE_COLUMNS[module.table].map(column=>column.key)]));
 const [history,automationRead,health,source,core,manual,knowledge,reviews]=await Promise.allSettled([
  rows(env.OPS,'SELECT id,status,details,created_at FROM deploy_checks ORDER BY created_at DESC LIMIT 10'),policy(env),getAIHealth(env),probeSchema(env.READ,sourceTables),
  probeSchema(env.OPS,{events:['id','actor_id','module','record_id','detail'],record_state:['module','record_id','status','assigned_to','updated_at'],settings:['key','value'],ai_jobs:['id','status','lease_token','lease_expires_at'],ai_daily_usage:['day','attempts']}),
  probeSchema(env.OPS,{ops_manual_records:['id','module','request_id','payload_hash','record_json','items_json','receipt_json']}),
  probeSchema(env.OPS,{ops_knowledge_articles:['id','draft_json','published_json','revision'],ops_knowledge_events:['id','article_id','response_json','next_version']}),
  probeSchema(env.OPS,{ops_review_connections:['provider','revision','config_json'],ops_review_events:['id','next_version','response_json'],ops_review_runs:['id','status','config_revision'],ops_review_cache:['provider','config_revision','expires_at']})
 ]);
 const ready=result=>result.status==='fulfilled'&&result.value.ready===true;
 const automation=automationRead.status==='fulfilled'?automationRead.value:{enabled:false,onOpen:false,maxPerRun:1,maxPerDay:1,configurationReady:false,intervalMinutes:15,externalActions:false};
 const binding=typeof env.AI?.run==='function',ai=health.status==='fulfilled'?health.value:{binding,available:false,inferenceVerified:false,database:false,externalActions:false};
 const notice=!ready(core)?'Operations storage could not be verified. Controls are read-only until the connection and required schema are restored.':!automation.configurationReady?'Automation settings are missing or invalid. Processing is paused. An administrator can review and save controls to restore the configuration.':undefined;
 const integration=(name,available,detail,missing)=>({name,status:available?'connected':'not connected',detail:available?detail:missing,lastChecked:checkedAt});
 return {readOnly:rank(user)<4||!ready(core),automation,policies:automation,ai:rank(user)>=3?ai:{binding:ai.binding,inferenceVerified:ai.inferenceVerified},notice,checkedAt,
  integrations:[
   integration('Staging records',ready(source),'The current source tables and indexed fields are reachable. No customer records were read for this check.','The source binding or required source schema is unavailable. Record lists may not load.'),
   integration('Existing sign-in',true,'Your current session was verified by the existing authentication service.',''),
   {name:'AUAPW Assistant service',status:!binding?'not connected':!ready(core)?'storage unavailable':ai.inferenceVerified?'verified':'configured',detail:!binding?'The assistant binding is missing. No live model request was made.':ai.inferenceVerified?`A successful analysis is recorded${ai.lastSuccessfulRun?' at '+ai.lastSuccessfulRun:''}. No model request was made by this check.`:'The assistant binding is present; a successful analysis has not been verified. No model request was made by this check.',lastChecked:checkedAt},
   integration('Activity & job storage',ready(core),'Required workflow, audit, policy and assistant-job tables are reachable.','The operations binding or required workflow/job schema is unavailable.'),
   integration('Assistant queue',typeof env.AI_QUEUE?.send==='function','The durable queue binding is present. Delivery was not triggered by this check.','The durable queue binding is missing. Queue delivery has not been verified.'),
   integration('Manual entry storage',ready(core)&&ready(manual),'Manual lead/order storage and receipt fields are reachable.','Manual entry storage or its workflow dependencies are unavailable.'),
   integration('Knowledge storage',ready(knowledge),'Managed draft, published-content and revision fields are reachable.','Managed knowledge storage is unavailable. Apply or repair its reviewed operations schema.'),
   {name:'Customer messaging',status:'not connected',detail:'No automatic external messages are sent.'},
   {name:'Public reviews',status:ready(reviews)?'setup available':'storage unavailable',detail:ready(reviews)?'Review configuration, history and cache tables are reachable. Open Reviews to check provider credentials and saved listing status.':'Review connection storage is unavailable. Apply or repair its reviewed operations schema.',lastChecked:checkedAt}
  ],checks:rank(user)>=3&&history.status==='fulfilled'?history.value:[],configuration:{sourceReady:ready(source),operationsReady:ready(core),manualReady:ready(core)&&ready(manual),knowledgeReady:ready(knowledge),reviewsReady:ready(reviews),automationReady:automation.configurationReady,queueBinding:typeof env.AI_QUEUE?.send==='function'},sourceMutations:false,externalActions:false,identityMode:user.email==='break-glass@local'?'shared admin key':'individual account'};
}
async function handleApi(request,env,ctx,url){
 const path=url.pathname,headers=new Headers();
 if(path==='/api/review-links'&&request.method==='GET')return json(await getPublicReviewLinks(env),200,headers);
 if(path==='/api/session'&&request.method==='GET'){
  const auth=await authUser(env,request,headers);const c=csrf(request,headers);
  if(auth.setupRequired)return json({error:'Complete your required password or two-factor setup in the original admin.',setupRequired:true,setupUrl:'https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/security'},403,headers);
  if(!auth.user)return json({error:'Sign in to open the admin portal.',authMode:auth.session.authMode||'password',csrf:c},401,headers);
  return json({user:auth.user,csrf:c,build:BUILD,identityMode:auth.user.email==='break-glass@local'?'shared admin key':'individual account'},200,headers);
 }
 if(path==='/api/login'&&request.method==='POST'){
  assertPortalOrigin(request);const input=await body(request);let response;
  if(input.key!==undefined){if(typeof input.key!=='string'||input.key.length<1||input.key.length>500)fail('Enter your existing admin access key.');response=await loginKey(env,request,{key:input.key});}
  else if(input.challenge){if(typeof input.challenge!=='string'||typeof input.code!=='string')fail('Enter the authenticator or recovery code.');response=await loginTotp(env,request,{challenge:input.challenge,code:input.code});}
  else {if(typeof input.email!=='string'||typeof input.password!=='string'||input.email.length>254||input.password.length>200)fail('Enter your staff email and password.');response=await login(env,request,{email:input.email.trim(),password:input.password});}
  mergeHeaders(headers,response.headers);const result=response.data||{};csrf(request,headers);
  return json(result,result.ok||result.needTotp?200:401,headers);
 }
 const auth=await authUser(env,request,headers);if(!auth.user)return json({error:auth.setupRequired?'Required security setup is incomplete.':'Your session has expired. Please sign in.',setupRequired:!!auth.setupRequired,setupUrl:auth.setupRequired?'https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/security':undefined},auth.setupRequired?403:401,headers);
 const user=auth.user;if(!['GET','HEAD'].includes(request.method))checkMutation(request);
 if(path==='/api/admin/users'){
  requireRank(user,4);
  if(request.method!=='POST')return json({error:'Use the manual user form to create an account.'},405,headers);
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))fail('Send a JSON user request.',415);
  const created=await createTeamUser(env,user,await body(request,8192),{verifySession:liveSessionVerifier(env,request)});
  let activityRecorded=false;
  try{
   const activityId='user-created:'+created.requestId;
   await run(env.OPS,"INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail) SELECT ?,?,?,?,'user_created','users',?,'created',? WHERE NOT EXISTS (SELECT 1 FROM events WHERE id=?)",[activityId,user.id,user.name||user.email||'Administrator','admin',created.user.id,JSON.stringify({name:created.user.name,email:created.user.email,role:created.user.role,requestId:created.requestId,sourceAudit:true}),activityId]);
   activityRecorded=true;
  }catch{console.error(JSON.stringify({event:'user_activity_mirror_unavailable',requestId:created.requestId}));}
  return json({...created,activityRecorded},created.duplicate?200:201,headers);
 }
 const userReceipt=path.match(/^\/api\/admin\/users\/requests\/([a-f0-9-]+)$/i);
 if(userReceipt){
  requireRank(user,4);
  if(request.method!=='GET')return json({error:'Use the status check to recover an account receipt.'},405,headers);
  const receipt=await getUserCreationReceipt(env,user,userReceipt[1]);
  return json(receipt||{error:'No completed account creation was found for this request.',code:'USER_REQUEST_NOT_FOUND'},receipt?200:404,headers);
 }
 if(path==='/api/reviews'&&request.method==='GET')return json(await getReviewsWorkspace(env,user,url.searchParams),200,headers);
 if(path==='/api/admin/reviews'){
  if(request.method==='GET'){requireRank(user,4);return json(await getReviewConfiguration(env,user),200,headers);}
  if(request.method==='POST'){
   if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))fail('Send a JSON review request.',415);
   return json(await mutateReviews(env,user,await body(request)),200,headers);
  }
  return json({error:'Unsupported review action.'},405,headers);
 }
 const manualCreate=path.match(/^\/api\/records\/(leads|orders)\/create$/);
 if(manualCreate){
  if(request.method!=='POST')return json({error:'Use the manual entry form to create a record.'},405,headers);
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))fail('Send a JSON manual record request.',415);
  return json(await createManualRecord(env,user,manualCreate[1],await body(request,65536)),200,headers);
 }
 const manualReceipt=path.match(/^\/api\/manual-records\/requests\/([^/]+)$/);
 if(manualReceipt&&request.method==='GET'){
  const receipt=await getManualRecordReceipt(env,user,decodeURIComponent(manualReceipt[1]));
  return json(receipt||{error:'Manual entry receipt not found.'},receipt?200:404,headers);
 }
 if(path==='/api/knowledge'&&request.method==='GET'){
  const id=url.searchParams.get('id');
  if(id){const article=await getKnowledgeArticle(env,user,id);return json(article?{article}:{error:'Published article not found.'},article?200:404,headers);}
  return json(await searchKnowledge(env,user,url.searchParams),200,headers);
 }
 if(path==='/api/admin/knowledge'){
  requireRank(user,4);
  if(request.method==='GET'){
   const id=url.searchParams.get('id');
   if(url.searchParams.get('view')==='history')return json(await getKnowledgeHistory(env,user,url.searchParams),200,headers);
   if(id){const document=await getKnowledgeDocument(env,user,id);return json(document?{document}:{error:'Managed article not found.'},document?200:404,headers);}
   return json(await listKnowledgeDocuments(env,user,url.searchParams),200,headers);
  }
  if(request.method==='POST'){
   if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))fail('Send a JSON knowledge request.',415);
   return json(await mutateKnowledge(env,user,await body(request,98304)),200,headers);
  }
  return json({error:'Unsupported knowledge action.'},405,headers);
 }

 if(path==='/api/logout'&&request.method==='POST'){const result=await logout(env,request);mergeHeaders(headers,result.headers);headers.append('set-cookie',`${CSRF_COOKIE}=; Max-Age=0; Secure; HttpOnly; Path=/; SameSite=Strict`);await event(env,user,'signed_out','','','completed','Signed out of this portal.');return json({ok:true},200,headers);}
 if(path==='/api/meta'&&request.method==='GET')return json({build:BUILD,modules:metaModules(user),knowledge:knowledgeMeta(user),reviews:reviewsMeta(user),userManagement:await userManagementMeta(env,user),environment:'AUAPW staging',teams:TEAMS.filter(t=>rank(user)>=(typeof t.minRole==='number'?t.minRole:ROLE_RANK[t.minRole]||1)),capabilities:{liveData:true,source:'AUAPW staging',sourceMutations:false,manualLeadCreation:true,manualOrderCreation:true,manualUserCreation:true,reviewConnections:true,workflowActions:true,aiConfigured:!!env.AI,assistantKnowledge:true,externalActions:false,activityReports:true},identityMode:user.email==='break-glass@local'?'shared admin key':'individual account',measurementStartedAt:(await one(env.OPS,"SELECT value FROM settings WHERE key='measurementStartedAt'"))?.value},200,headers);
 if(path==='/api/team'&&request.method==='GET')return json({rows:await staffList(env)},200,headers);
 if(path==='/api/overview'&&request.method==='GET'){
  const result=await overview(env,user);const allowed=MODULES.filter(m=>rank(user)>=m.min).map(m=>m.key);const counts=await rows(env.OPS,`SELECT status,count(*) AS n FROM ai_jobs WHERE module IN (${allowed.map(()=>'?').join(',')})${rank(user)<3?' AND owner_id=? AND '+MANUAL_JOB_SCOPE_SQL:''} GROUP BY status`,[...allowed,...(rank(user)<3?[user.id,user.id]:[])]);result.ai={queued:0,running:0,completed:0,failed:0,...Object.fromEntries(counts.map(x=>[x.status,Number(x.n)]))};result.teams=TEAMS;return json(result,200,headers);
 }
 const recordMatch=path.match(/^\/api\/records\/([a-z]+)(?:\/([^/]+))?(?:\/(action))?$/);
 if(recordMatch){const [,key,rawId,actionPath]=recordMatch;moduleFor(key,user);const id=rawId?decodeURIComponent(rawId):'';
  if(!id&&request.method==='GET'){const result=await listRecords(env,user,key,url.searchParams);await event(env,user,'workspace_viewed',key,'','opened',`Viewed page ${result.page}; ${result.rows.length} records returned; ${result.total} matching records.`);return json(result,200,headers);}
  if(id&&!actionPath&&request.method==='GET'){
   const record=await readRecord(env,user,key,id);let viewId=null,openedAt=null;
   if(url.searchParams.get('track')!=='0'){openedAt=new Date().toISOString();viewId=await event(env,user,'record_opened',key,id,'opened','Opened record details.');}
   const [activity,related]=await Promise.all([recordActivity(env,user,key,id),relatedRecords(env,user,key,id)]);
   const p=await policy(env);let automaticJob=null;
   // Leave time for lease cleanup inside the HTTP waitUntil 30-second window.
   if(viewId&&p.enabled&&p.onOpen){try{const q=await queueForRecord(env,user,key,id,{...record,related_records:related},activity);automaticJob=q.job;if(q.job.requiresLiveSession){if(typeof ctx?.waitUntil==='function'&&(q.created||(q.job.status==='queued'&&q.job.error_code==='AI_SESSION_REQUIRED')))ctx.waitUntil(processJobs(env,{limit:1,jobId:q.job.id,verifySession:liveSessionVerifier(env,request),inferenceTimeoutMs:20000}).catch(()=>console.error(JSON.stringify({event:'auto_session_processing_failed',module:key}))));}else if(q.created)await dispatchJob(env,q.job.id);}catch(e){console.error(JSON.stringify({event:'auto_queue_failed',module:key,code:e.status||'queue_error'}));}}
   const jobs=await listJobs(env,{...jobFilters(user),module:key,recordId:id,pageSize:100});const aiJobs=(jobs.rows||jobs||[]).filter(j=>j.module===key&&(j.record_id===id||j.recordId===id)&&visibleJob(j,user));
   return json({record,activity,related,aiJobs,automaticJob,viewId,openedAt,tracked:!!viewId,source:record.origin==='manual'?'AUAPW manual entry':'AUAPW staging'},200,headers);
  }
  if(id&&actionPath&&request.method==='POST'){const result=await applyAction(env,user,key,id,await body(request));result.activity=await recordActivity(env,user,key,id);return json(result,200,headers);}
 }
 if(path==='/api/activity'&&request.method==='GET')return json(await activityList(env,user,url.searchParams),200,headers);
 if(path==='/api/reports'&&request.method==='GET')return json(await reports(env,user,url.searchParams),200,headers);
 if(path==='/api/activity'&&request.method==='POST'){
  const input=await body(request);if(input.action!=='close')fail('Only record-close events can be submitted by the browser.');moduleFor(input.module,user);
  const opened=await one(env.OPS,"SELECT id,created_at FROM events WHERE id=? AND actor_id=? AND module=? AND record_id=? AND action='record_opened'",[String(input.viewId||''),user.id,input.module,String(input.recordId)]);
  if(!opened)fail('The record-open event was not found.',404);
  const prior=await one(env.OPS,"SELECT id FROM events WHERE action='record_closed' AND detail=?",['view:'+opened.id]);if(prior)return json({ok:true,duplicate:true},200,headers);
  const duration=Math.max(0,Math.min(86400000,Date.now()-Date.parse(opened.created_at)));const closeId='close:'+opened.id;const result=await run(env.OPS,'INSERT OR IGNORE INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,duration_ms) VALUES(?,?,?,?,?,?,?,?,?,?)',[closeId,user.id,user.name,user.role,'record_closed',input.module,String(input.recordId),'closed','view:'+opened.id,duration]);return json({ok:true,duplicate:!result.meta?.changes,observedDurationMs:duration},200,headers);
 }
 if(path==='/api/ai/jobs'&&request.method==='GET'){
  const result=await listJobs(env,{...jobFilters(user),team:url.searchParams.get('team')||undefined,status:url.searchParams.get('status')||undefined,page:Math.max(1,Math.floor(Number(url.searchParams.get('page'))||1)),pageSize:100});let data=(result.rows||result||[]).filter(j=>visibleJob(j,user));if(url.searchParams.get('team'))data=data.filter(j=>j.team===url.searchParams.get('team'));if(url.searchParams.get('status'))data=data.filter(j=>j.status===url.searchParams.get('status'));return json({rows:data,total:result.total,page:result.page,pageSize:result.pageSize},200,headers);
 }
 if(path==='/api/ai/jobs'&&request.method==='POST'){
  const input=await body(request),key=String(input.module||''),id=String(input.recordId||'');if(!id)fail('Choose a record for the assistant.');const record=await readRecord(env,user,key,id);record.related_records=await relatedRecords(env,user,key,id);const activity=await recordActivity(env,user,key,id);const instruction=String(input.instruction||'').slice(0,1000);teamFor(input.team,user);
  const result=await queueForRecord(env,user,key,id,record,activity,instruction,input.team,false);if(result.job.requiresLiveSession){await processJobs(env,{limit:1,jobId:result.job.id,verifySession:liveSessionVerifier(env,request)});result.job=await getJob(env,result.job.id,user);}else if(result.created)await dispatchJob(env,result.job.id);return json({...result,ok:true},result.created?202:200,headers);
 }
 const jobMatch=path.match(/^\/api\/ai\/jobs\/([^/]+)$/);if(jobMatch&&request.method==='GET'){const job=await getJob(env,decodeURIComponent(jobMatch[1]),user);if(!await visibleCurrentJob(env,job,user))fail('Assistant job not found.',404);return json(job,200,headers);}
 if(path==='/api/ai/run'&&request.method==='POST'){
  const input=await body(request);if(!(await policy(env)).enabled)fail('Assistant automation is paused.',409);
  if(input.jobId){const job=await getJob(env,input.jobId);if(!await visibleCurrentJob(env,job,user))fail('Assistant job not found.',404);if(job.requiresLiveSession){if(user.email!=='break-glass@local'||user.id!==job.owner_id)fail('Run this analysis using its initiating shared admin sign-in.',403);const result=await processJobs(env,{limit:1,jobId:job.id,verifySession:liveSessionVerifier(env,request)});return json({ok:true,result,job:await getJob(env,job.id,user)},200,headers);}if(await dispatchJob(env,job.id))return json({ok:true,status:'queued',jobId:job.id},202,headers);const result=await processJobs(env,{limit:1,jobId:job.id});return json({ok:true,result,job:await getJob(env,job.id,user)},200,headers);}
  requireRank(user,3);const pending=await listJobs(env,{status:'queued',backgroundOnly:true,pageSize:5});if(env.AI_QUEUE){for(const job of pending.rows)await dispatchJob(env,job.id);return json({ok:true,status:'queued',count:pending.rows.length},202,headers);}return json(await processJobs(env,{limit:1}),200,headers);
 }
 if(path==='/api/settings'&&request.method==='GET'){
  return json(await settingsView(env,user),200,headers);
 }
 if(path==='/api/settings'&&request.method==='PATCH'){
  requireRank(user,4);const input=await body(request),p=input.automation||input.policies||input;if(!p||typeof p!=='object'||Array.isArray(p))fail('Enter valid automation settings.');const old=await policy(env),next={...old,configurationReady:true};for(const k of ['enabled','onOpen'])if(p[k]!==undefined){if(typeof p[k]!=='boolean')fail('Choose a valid automation setting.');next[k]=p[k];}for(const [k,max] of [['maxPerDay',200],['maxPerRun',5]])if(p[k]!==undefined){if(!Number.isInteger(p[k])||p[k]<1||p[k]>max)fail(`Enter ${k} as a whole number from 1 to ${max}.`);next[k]=p[k];}
  const e=eventStatement(env,user,'automation_settings_changed','','','saved',JSON.stringify(next));await env.OPS.batch([env.OPS.prepare("INSERT INTO settings(key,value,updated_by) VALUES('automation',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(JSON.stringify(next),user.id),e.statement]);return json({ok:true,automation:next,policies:next},200,headers);
 }
 return json({error:'Endpoint not found.'},404,headers);
}

async function verifyRuntime(env){
 const previous=await one(env.OPS,"SELECT status FROM deploy_checks WHERE id='data-runtime'");if(previous?.status==='passed')return;
 const checks=[];for(const module of MODULES){try{const result=await listRecords(env,{id:'system',name:'Runtime verification',role:'admin'},module.key,new URLSearchParams('pageSize=1'));checks.push({module:module.key,ok:true,total:result.total});}catch(e){checks.push({module:module.key,ok:false});}}
 await run(env.OPS,"INSERT INTO deploy_checks(id,status,details) VALUES('data-runtime',?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,details=excluded.details,created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",[checks.every(c=>c.ok)?'passed':'failed',JSON.stringify({build:BUILD,modules:checks})]);
}

export async function scheduledRun(env){
 await pruneReviewCache(env);
 await verifyRuntime(env);
 const p=await policy(env);if(!p.enabled)return {paused:true};
 const system={id:'system',name:'Scheduled AI',role:'admin'};
 // Bounded scans only consider eligible records. Cursor is initialized to deployment
 // time so an existing backlog is not silently bulk-processed.
 for(const team of TEAMS){
  const m=MODULES.find(x=>x.key===team.module);if(!m)continue;
  const cursor=await one(env.OPS,'SELECT cursor FROM scans WHERE team=?',[team.key]);if(!cursor){await run(env.OPS,'INSERT OR IGNORE INTO scans(team,cursor) VALUES(?,?)',[team.key,JSON.stringify({time:new Date().toISOString().replace('T',' ').slice(0,19),id:''})]);continue;}
  const fields=(await import('./schema.js')).SOURCE_COLUMNS[m.table].map(x=>x.key),time=fields.includes('updated_at')?'updated_at':fields.includes('created_at')?'created_at':null;if(!time)continue;
  let checkpoint;try{checkpoint=JSON.parse(cursor.cursor);}catch{checkpoint={time:cursor.cursor,id:''};}
  const eligible=await rows(env.READ,`SELECT id,${time} AS changed_at FROM "${m.table}" WHERE (${m.where||'1=1'}) AND (${time}>? OR (${time}=? AND id>?)) ORDER BY ${time} ASC,id ASC LIMIT 3`,[checkpoint.time,checkpoint.time,checkpoint.id]);
  for(const row of eligible){
   const record=await readRecord(env,system,m.key,row.id);if(team.key==='reputation'&&!['resolved','closed'].includes(record.status))continue;
   let owner=system;const assigned=record.workflow_assigned_to||record.assigned_to;if(assigned){const staff=await one(env.READ,"SELECT id,name,role,is_active FROM users WHERE id=?",[assigned]);if(staff?.is_active&&rank(staff)>=Math.max(m.min,team.minRole))owner=staff;}const snapshot=owner===system?record:await readRecord(env,owner,m.key,row.id);snapshot.related_records=await relatedRecords(env,owner,m.key,row.id);
   const q=await enqueueJob(env,{team:team.key,module:m.key,recordId:row.id,user:owner,record:snapshot,activity:[],automatic:true});if(q.created)await dispatchJob(env,q.job.id);
  }
  if(eligible.length)await run(env.OPS,'UPDATE scans SET cursor=? WHERE team=?',[JSON.stringify({time:eligible[eligible.length-1].changed_at,id:eligible[eligible.length-1].id}),team.key]);
 }
 const result=await processJobs(env,{limit:p.maxPerRun});
 await run(env.OPS,"INSERT INTO deploy_checks(id,status,details) VALUES('scheduler','passed',?) ON CONFLICT(id) DO UPDATE SET status='passed',details=excluded.details,created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",[JSON.stringify({lastRun:new Date().toISOString(),result})]);
 return result;
}
const worker = {
 async fetch(request,env,ctx){
  const url=new URL(request.url);
  try{
   if(url.pathname==='/health'&&['GET','HEAD'].includes(request.method))return json({ok:true,app:'AUAPW Operations',build:BUILD,authenticationRequired:true,aiConfigured:!!env.AI,unifiedWorkspace:true,knowledgeArticles:127,assistantKnowledge:true,manualLeadCreation:true,manualOrderCreation:true,manualUserCreation:true,reviewConnections:true});
   if(url.pathname==='/reviews'&&['GET','HEAD'].includes(request.method)){
    const nonce=token(),headers=new Headers(SECURITY),links=await getPublicReviewLinks(env);
    headers.set('content-type','text/html; charset=utf-8');headers.set('content-security-policy',`default-src 'none'; style-src 'nonce-${nonce}'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`);
    const logo=UI_HTML.match(/href="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)"/)?.[1]||'';
    return new Response(request.method==='HEAD'?null:renderPublicReviewPage(links,logo,nonce),{headers});
   }
   if(url.pathname.startsWith('/api/'))return await handleApi(request,env,ctx,url);
   if(url.pathname==='/'||url.pathname==='/admin'||url.pathname.startsWith('/admin/')){
    const nonce=token(),headers=new Headers(SECURITY);headers.set('content-type','text/html; charset=utf-8');headers.set('content-security-policy',`default-src 'self'; script-src 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);return new Response(UI_HTML.replaceAll('__CSP_NONCE__',nonce),{headers});
   }
   return json({error:'Not found.'},404);
  }catch(e){const status=Number(e.status)||500;const incident=crypto.randomUUID();console.error(JSON.stringify({event:'request_failed',incident,path:url.pathname.slice(0,150),status}));const safeKnowledge=e.knowledge===true&&['KNOWLEDGE_STORAGE_INVALID','KNOWLEDGE_STORAGE_UNAVAILABLE','KNOWLEDGE_UNAVAILABLE'].includes(e.code);const safeReviews=e.reviews===true&&['REVIEW_STORAGE_INVALID','REVIEW_STORAGE_UNAVAILABLE','REVIEW_STORAGE_ERROR'].includes(e.code);const safeManual=e.manualRecord===true&&['MANUAL_SAVE_UNCERTAIN','MANUAL_STORAGE_UNAVAILABLE','MANUAL_STORAGE_INVALID'].includes(e.code);const safeUser=e.userCreation===true&&['USER_SAVE_UNCERTAIN','USER_STORAGE_UNAVAILABLE','USER_STORAGE_INVALID'].includes(e.code);return json({error:status<500||safeKnowledge||safeReviews||safeManual||safeUser?e.message:'The request could not be completed. Please try again.',...((e.knowledge===true||e.reviews===true||e.manualRecord===true||e.userCreation===true)&&typeof e.code==='string'?{code:e.code}:{}),incident},status);}
 },
 async scheduled(controller,env,ctx){await scheduledRun(env);},
 async queue(batch,env,ctx){
  if(!(await policy(env)).enabled){for(const message of batch.messages)message.ack();return;}
  for(const message of batch.messages){
   const id=message.body?.jobId;if(typeof id!=='string'||id.length>200){message.ack();continue;}
   try{if((await getJob(env,id))?.requiresLiveSession){message.ack();continue;}await processJobs(env,{limit:1,jobId:id});const job=await getJob(env,id);
    if(job?.module==='__verification__'&&['completed','failed'].includes(job.status)){await run(env.OPS,"INSERT INTO deploy_checks(id,status,details) VALUES('ai-runtime',?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,details=excluded.details,created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",[job.status==='completed'?'passed':'failed',JSON.stringify({model:job.model,jobId:job.id,finishedAt:job.finishedAt,error:job.error||null,synthetic:true})]);await verifyRuntime(env);}
    if(job&&['queued','running'].includes(job.status)){const due=job.nextAttemptAt?Date.parse(job.nextAttemptAt):Date.now()+60000;message.retry({delaySeconds:Math.max(60,Math.min(43200,Math.ceil((due-Date.now())/1000)))});}else message.ack();
   }catch(e){console.error(JSON.stringify({event:'queue_retry',jobId:id}));message.retry({delaySeconds:60});}
  }
 },
};
export default worker;
