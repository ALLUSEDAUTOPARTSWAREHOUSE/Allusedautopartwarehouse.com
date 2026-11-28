/** Internal handoffs, record conversations, activity and declared attribution.
 * Source commerce and external communication providers are never mutated here.
 */
import { rank, moduleFor, columnDefs } from './data.js';
import { SOURCE_COLUMNS } from './schema.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const DEPARTMENTS=['buying','support'];
export const MARKETING_PLATFORMS=Object.freeze({unknown:'Unknown / not captured',google_ads:'Google Ads',google_organic:'Google search',facebook:'Facebook',instagram:'Instagram',tiktok:'TikTok',bing:'Bing',email:'Email',justcall:'JustCall / phone',referral:'Referral',website:'Website',other:'Other'});
const EDITS="'workflow_status_changed','note_added','assignment_changed','manual_record_created','order_actual_costs_saved','crm_followup_created','crm_followup_updated','deal_closed_handoff','record_attribution_saved','record_message_added','department_handoff_updated'";
function issue(message,status=400,code='COLLABORATION_INVALID_REQUEST'){const error=new Error(message);error.status=status;error.code=code;error.collaboration=true;throw error;}
function actor(user){if(!user||typeof user.id!=='string'||!user.id||user.id.length>200)issue('Sign in to use record collaboration.',401,'COLLABORATION_UNAUTHORIZED');if(rank(user)<1)issue('Your account cannot use record collaboration.',403,'COLLABORATION_FORBIDDEN');}
function recordKey(module,id){if(!['leads','orders'].includes(module)||typeof id!=='string'||!id.trim()||id.length>200||/[\u0000-\u001f]/.test(id))issue('Choose a valid lead or order.');if(/^manual-/.test(id)&&!id.startsWith(module==='leads'?'manual-lead:':'manual-order:'))issue('The manual record does not belong to this workspace.');}
function object(value){return value&&typeof value==='object'&&!Array.isArray(value);}
function fields(value,allowed){if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))issue('This request contains unsupported fields.');}
function text(value,max,label,min=0){if(typeof value!=='string'||value.trim().length<min||value.trim().length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))issue(`Enter a valid ${label} of ${min}–${max} characters.`);return value.trim();}
function identifier(value){if(typeof value!=='string'||!UUID.test(value))issue('A valid request reference is required.');return value.toLowerCase();}
function revision(value){if(!Number.isSafeInteger(value)||value<0||value>=2147483647)issue('Reload the current revision before saving.');return value;}
async function one(db,sql,params=[]){try{if(!db)throw 0;return await db.prepare(sql).bind(...params).first();}catch(error){if(error?.collaboration)throw error;issue('Record collaboration storage is unavailable.',503,'COLLABORATION_STORAGE_UNAVAILABLE');}}
async function rows(db,sql,params=[]){try{if(!db)throw 0;return (await db.prepare(sql).bind(...params).all()).results||[];}catch(error){if(error?.collaboration)throw error;issue('Record collaboration storage is unavailable.',503,'COLLABORATION_STORAGE_UNAVAILABLE');}}
async function verify(user,verifySession){if(typeof verifySession!=='function')issue('Your current sign-in must be verified before saving.',401,'COLLABORATION_SESSION_CHANGED');const current=await verifySession();actor(current);if(current.id!==user.id||current.role!==user.role)issue('Your account or role changed. Reload before saving.',403,'COLLABORATION_SESSION_CHANGED');}
const quote=value=>'"'+value.replace(/"/g,'""')+'"';

/** SQL guard can also protect an atomic assistant reply commit in OPS. */
export function collaborationAccessGuard(user,module,recordId){
 actor(user);recordKey(module,recordId);
 if(rank(user)>=3)return {sql:'1=1',params:[]};
 const own='EXISTS(SELECT 1 FROM record_state collab_owner WHERE collab_owner.module=? AND collab_owner.record_id=? AND collab_owner.assigned_to=?)';
 const params=[module,recordId,user.id];
 if(user.role!=='staff')return {sql:own,params};
 const team="EXISTS(SELECT 1 FROM ops_deal_handoffs collab_handoff JOIN ops_department_members collab_member ON collab_member.department=collab_handoff.department AND collab_member.user_id=? WHERE collab_handoff.module=? AND collab_handoff.record_id=? AND collab_handoff.assigned_to IN ('',?))";
 return {sql:'('+own+' OR '+team+')',params:[...params,user.id,module,recordId,user.id]};
}
async function access(env,user,module,id){const guard=collaborationAccessGuard(user,module,id);if(!(await one(env.OPS,'SELECT '+guard.sql+' AS allowed',guard.params))?.allowed)issue('This record is not assigned to you or an available task in your department.',403,'COLLABORATION_RECORD_FORBIDDEN');return guard;}
export async function assertCollaborationAccess(env,user,module,id){await access(env,user,module,id);}
export async function readCollaborativeRecord(env,user,module,id){
 actor(user);recordKey(module,id);const spec=moduleFor(module,user);await access(env,user,module,id);
 let record;
 if(/^manual-/.test(id)){const row=await one(env.OPS,'SELECT record_json FROM ops_manual_records WHERE module=? AND id=?',[module,id]);if(row){try{record=JSON.parse(row.record_json);}catch{issue('The manual record could not be verified.',503,'COLLABORATION_RECORD_UNAVAILABLE');}}}
 else {const fields=columnDefs(spec,user).filter(col=>SOURCE_COLUMNS[spec.table].some(source=>source.key===col.key)).map(col=>quote(col.key));record=await one(env.READ,`SELECT ${fields.join(',')} FROM ${quote(spec.table)} WHERE id=?`,[id]);}
 if(!record)issue('The lead or order was not found.',404,'COLLABORATION_RECORD_NOT_FOUND');
 const allowed=new Set(columnDefs(spec,user).map(col=>col.key));record=Object.fromEntries(Object.entries(record).filter(([key])=>allowed.has(key)));
 const state=await one(env.OPS,'SELECT status,assigned_to,assigned_name,updated_at FROM record_state WHERE module=? AND record_id=?',[module,id]);
 await access(env,user,module,id);
 return {...record,id,origin:/^manual-/.test(id)?'manual':'staging',workflow_status:state?.status||'unreviewed',workflow_assigned_to:state?.assigned_to||'',workflow_assigned_name:state?.assigned_name||'',workflow_updated_at:state?.updated_at||null};
}
function handoff(row,user,departments=[]){return {id:row.id,module:row.module,recordId:row.record_id,department:row.department,status:row.status,assignedTo:row.assigned_to,assignedName:row.assigned_name,revision:row.revision,createdAt:row.created_at,updatedAt:row.updated_at,canUpdate:row.status!=='completed'&&(rank(user)>=3||user?.role==='staff'&&departments.includes(row.department)&&['',user.id].includes(row.assigned_to))};}
async function memberDepartments(env,user){return user.role==='staff'?(await rows(env.OPS,'SELECT department FROM ops_department_members WHERE user_id=? ORDER BY department',[user.id])).map(row=>row.department):[];}
function attribution(record,saved){
 if(saved)return {platform:saved.platform,label:MARKETING_PLATFORMS[saved.platform]||MARKETING_PLATFORMS.unknown,campaign:saved.campaign,medium:saved.medium,origin:'staff_recorded',revision:saved.revision,updatedAt:saved.updated_at};
 const raw=String(record?.marketing_source||record?.source||'').toLowerCase().trim();
 const known=Object.hasOwn(MARKETING_PLATFORMS,raw)?raw:['page','popup'].includes(raw)?'website':'unknown';
 return {platform:known,label:raw==='page'?'Website form':raw==='popup'?'Website popup':MARKETING_PLATFORMS[known],campaign:record?.marketing_campaign||'',medium:'',origin:known==='unknown'?'not_captured':record.origin==='manual'?'manual_entry':'source_record',revision:0,updatedAt:null};
}
export async function recordActivityInsights(env,user,module,id){
 const own=rank(user)<3?' AND actor_id=?':'',params=[module,id,...(rank(user)<3?[user.id]:[])];
 const [totals,opened,edited]=await Promise.all([
  one(env.OPS,`SELECT sum(action='record_opened') AS total FROM events WHERE module=? AND record_id=?${own}`,params),
  one(env.OPS,`SELECT actor_name,created_at FROM events WHERE module=? AND record_id=?${own} AND action='record_opened' ORDER BY created_at DESC,id DESC LIMIT 1`,params),
  one(env.OPS,`SELECT actor_name,created_at FROM events WHERE module=? AND record_id=?${own} AND action IN (${EDITS}) ORDER BY created_at DESC,id DESC LIMIT 1`,params),
 ]);
 const byUser=rank(user)>=3?await rows(env.OPS,`SELECT actor_id AS id,actor_name AS name,sum(action='record_opened') AS openCount,max(CASE WHEN action='record_opened' THEN created_at END) AS lastOpenedAt,max(CASE WHEN action IN (${EDITS}) THEN created_at END) AS lastEditedAt FROM events WHERE module=? AND record_id=? AND (action='record_opened' OR action IN (${EDITS})) GROUP BY actor_id,actor_name ORDER BY openCount DESC LIMIT 200`,[module,id]):[];
 return {scope:rank(user)>=3?'all_recorded':'your_activity',totalOpens:Number(totals?.total||0),lastOpenedAt:opened?.created_at||null,lastOpenedBy:opened?.actor_name||null,lastEditedAt:edited?.created_at||null,lastEditedBy:edited?.actor_name||null,byUser};
}
export async function getRecordCollaboration(env,user,module,id){
 const record=await readCollaborativeRecord(env,user,module,id);
 const [saved,handoffs,messages,activity,departments]=await Promise.all([
  one(env.OPS,'SELECT * FROM ops_record_attribution WHERE module=? AND record_id=?',[module,id]),
  rows(env.OPS,'SELECT * FROM ops_deal_handoffs WHERE module=? AND record_id=? ORDER BY department',[module,id]),
  rows(env.OPS,'SELECT id,actor_id,actor_name,actor_role,body,created_at FROM ops_record_messages WHERE module=? AND record_id=? ORDER BY created_at DESC,id DESC LIMIT 50',[module,id]),
  recordActivityInsights(env,user,module,id),
  memberDepartments(env,user),
 ]);await access(env,user,module,id);
 const owns=rank(user)>=3||record.workflow_assigned_to===user.id;
 return {ok:true,module,recordId:id,record,activity,attribution:attribution(record,saved),handoffs:handoffs.map(row=>handoff(row,user,departments)),messages:messages.reverse().map(row=>({id:row.id,actorId:row.actor_id,actorName:row.actor_name,actorRole:row.actor_role,body:row.body,createdAt:row.created_at})),canCloseDeal:owns&&!handoffs.length,canEditAttribution:owns,canSendMessage:true,workflowUpdatedAt:record.workflow_updated_at};
}

async function digest(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function requestRow(env,id){return one(env.OPS,'SELECT * FROM ops_collaboration_requests WHERE request_id=?',[id]);}
async function receipt(env,user,row,duplicate=true){
 if(!row||row.actor_id!==user.id)issue('No saved collaboration request was found for this account.',404,'COLLABORATION_REQUEST_NOT_FOUND');
 let result;try{result=JSON.parse(row.response_json);}catch{issue('The saved request could not be verified.',503,'COLLABORATION_STORAGE_INVALID');}
 if(result.requestId!==row.request_id||result.kind!==row.kind)issue('The saved request could not be verified.',503,'COLLABORATION_STORAGE_INVALID');
 const current=row.kind==='departments'?await getDepartmentSettings(env,user):await getRecordCollaboration(env,user,row.module,row.record_id);
 return {...result,duplicate,current};
}
export async function getCollaborationReceipt(env,user,id){actor(user);return receipt(env,user,await requestRow(env,identifier(id)));}
function checkPrior(prior,user,hash,kind){if(prior&&(prior.actor_id!==user.id||prior.payload_hash!==hash||prior.kind!==kind))issue('This request reference belongs to a different submission.',409,'COLLABORATION_REQUEST_CONFLICT');}
function audit(env,user,action,module,id,detail,time,eventId,guard,params,outcome='recorded'){return env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at) SELECT ?,?,?,?,?,? ,?,?,?,? WHERE ${guard}`).bind(eventId,user.id,String(user.name||'Staff member').slice(0,200),user.role,action,module,id,outcome,detail,time,...params);}
async function commit(env,user,input,hash,statements){
 let writeError,results;try{results=await env.OPS.batch(statements);}catch(error){writeError=error;}
 const saved=await requestRow(env,input.requestId);checkPrior(saved,user,hash,input.action);
 if(saved)return receipt(env,user,saved,!!writeError||results?.[0]?.meta?.changes===0);
 if(writeError)issue('The save could not be confirmed. Check this request before submitting again.',503,'COLLABORATION_SAVE_UNCERTAIN');
 issue('The record, assignment or revision changed. Reload before saving.',409,'COLLABORATION_REVISION_CONFLICT');
}

export async function getDepartmentSettings(env,user){
 actor(user);if(rank(user)<4)issue('Only administrators can configure department members.',403,'COLLABORATION_FORBIDDEN');
 const [config,members,staff]=await Promise.all([one(env.OPS,'SELECT revision FROM ops_department_config WHERE id=1'),rows(env.OPS,'SELECT user_id,department FROM ops_department_members ORDER BY department,user_id'),rows(env.READ,"SELECT id,name,email,role FROM users WHERE role='staff' AND is_active=1 ORDER BY name,id")]);
 if(!config)issue('Department routing storage is unavailable.',503,'COLLABORATION_STORAGE_UNAVAILABLE');
 return {ok:true,revision:config.revision,members:Object.fromEntries(DEPARTMENTS.map(department=>[department,members.filter(row=>row.department===department).map(row=>row.user_id)])),staff,canManage:true};
}

export async function saveDepartmentSettings(env,user,input,{verifySession}={}){
 actor(user);if(rank(user)<4)issue('Only administrators can configure department members.',403,'COLLABORATION_FORBIDDEN');
 fields(input,['requestId','expectedRevision','members']);identifier(input.requestId);revision(input.expectedRevision);fields(input.members,DEPARTMENTS);
 if(DEPARTMENTS.some(key=>!Array.isArray(input.members[key])||input.members[key].length>100||new Set(input.members[key]).size!==input.members[key].length||input.members[key].some(id=>typeof id!=='string'||!id||id.length>200)))issue('Choose up to 100 current staff accounts per department.');
 const value={action:'departments',requestId:input.requestId.toLowerCase(),expectedRevision:input.expectedRevision,members:Object.fromEntries(DEPARTMENTS.map(key=>[key,[...input.members[key]].sort()]))};
 const hash=await digest(value),prior=await requestRow(env,value.requestId);checkPrior(prior,user,hash,value.action);if(prior)return receipt(env,user,prior);
 const settings=await getDepartmentSettings(env,user);if(settings.revision!==value.expectedRevision)issue('Department membership changed. Reload before saving.',409,'COLLABORATION_REVISION_CONFLICT');
 const eligible=new Set(settings.staff.map(person=>person.id));if(Object.values(value.members).flat().some(id=>!eligible.has(id)))issue('Choose active accounts with the Staff role for Buying and Support.');
 await verify(user,verifySession);
 const time=new Date().toISOString(),version=value.expectedRevision+1,result={ok:true,requestId:value.requestId,kind:'departments',result:{revision:version,members:value.members}};
 const guard='EXISTS(SELECT 1 FROM ops_department_config WHERE id=1 AND revision=? AND last_request_id=?)',params=[version,value.requestId];
 const statements=[env.OPS.prepare('UPDATE ops_department_config SET revision=?,last_request_id=?,updated_by=?,updated_at=? WHERE id=1 AND revision=?').bind(version,value.requestId,user.id,time,value.expectedRevision),env.OPS.prepare('DELETE FROM ops_department_members WHERE '+guard).bind(...params)];
 for(const department of DEPARTMENTS)statements.push(env.OPS.prepare(`INSERT INTO ops_department_members(user_id,department,updated_by,updated_at) SELECT value,?,?,? FROM json_each(?) WHERE ${guard}`).bind(department,user.id,time,JSON.stringify(value.members[department]),...params));
 statements.push(env.OPS.prepare(`UPDATE ops_deal_handoffs SET assigned_to='',assigned_name='',status='queued',revision=revision+1,last_request_id=?,updated_at=? WHERE status<>'completed' AND assigned_to<>'' AND NOT EXISTS(SELECT 1 FROM ops_department_members m WHERE m.department=ops_deal_handoffs.department AND m.user_id=ops_deal_handoffs.assigned_to) AND ${guard}`).bind(value.requestId,time,...params));
 statements.push(env.OPS.prepare(`INSERT INTO ops_collaboration_requests(request_id,actor_id,kind,payload_hash,response_json,created_at) SELECT ?,?,'departments',?,?,? WHERE ${guard}`).bind(value.requestId,user.id,hash,JSON.stringify(result),time,...params),audit(env,user,'department_members_changed','','','Buying and Support routing membership updated.',time,'collaboration:'+value.requestId,guard,params));
 return commit(env,user,value,hash,statements);
}

function normalizeAction(input){
 const allowed={close_deal:['expectedUpdatedAt','note'],attribution:['expectedRevision','platform','campaign','medium'],message:['body'],handoff:['id','expectedRevision','status']};
 if(!object(input)||!Object.hasOwn(allowed,input.action))issue('Choose a supported collaboration action.');
 fields(input,['action','requestId','module','recordId',...allowed[input.action]]);recordKey(input.module,input.recordId);
 const value={action:input.action,requestId:identifier(input.requestId),module:input.module,recordId:input.recordId};
 if(input.action==='close_deal'){if(input.expectedUpdatedAt!==null&&(typeof input.expectedUpdatedAt!=='string'||!Number.isFinite(Date.parse(input.expectedUpdatedAt))))issue('Reload the current workflow before closing the deal.');value.expectedUpdatedAt=input.expectedUpdatedAt;value.note=text(input.note??'',1000,'handoff note');}
 if(input.action==='attribution'){value.expectedRevision=revision(input.expectedRevision);if(!Object.hasOwn(MARKETING_PLATFORMS,input.platform))issue('Choose a supported marketing source.');value.platform=input.platform;value.campaign=text(input.campaign??'',120,'campaign');value.medium=text(input.medium??'',80,'medium');}
 if(input.action==='message')value.body=text(input.body,2000,'internal message',1);
 if(input.action==='handoff'){value.id=identifier(input.id);value.expectedRevision=revision(input.expectedRevision);if(!['in_progress','completed'].includes(input.status))issue('Choose In progress or Completed.');value.status=input.status;}
 return value;
}
export async function mutateRecordCollaboration(env,user,input,{verifySession}={}){
 actor(user);const value=normalizeAction(input),hash=await digest(value),prior=await requestRow(env,value.requestId);checkPrior(prior,user,hash,value.action);if(prior)return receipt(env,user,prior);
 const record=await readCollaborativeRecord(env,user,value.module,value.recordId),own=rank(user)>=3||record.workflow_assigned_to===user.id;
 if(['close_deal','attribution'].includes(value.action)&&!own)issue('The current sales owner or a manager must save this change.',403,'COLLABORATION_RECORD_FORBIDDEN');
 const time=new Date().toISOString(),guard=collaborationAccessGuard(user,value.module,value.recordId);let result,statements=[],savedGuard,savedParams,action;
 if(value.action==='attribution'){
  const before=await one(env.OPS,'SELECT revision FROM ops_record_attribution WHERE module=? AND record_id=?',[value.module,value.recordId]);if((before?.revision||0)!==value.expectedRevision)issue('The recorded marketing source changed. Reload before saving.',409,'COLLABORATION_REVISION_CONFLICT');
  const version=value.expectedRevision+1;result={platform:value.platform,label:MARKETING_PLATFORMS[value.platform],campaign:value.campaign,medium:value.medium,origin:'staff_recorded',revision:version,updatedAt:time};
  const owner=rank(user)>=3?{sql:'1=1',params:[]}:{sql:'EXISTS(SELECT 1 FROM record_state s WHERE s.module=? AND s.record_id=? AND s.assigned_to=?)',params:[value.module,value.recordId,user.id]};
  statements.push(env.OPS.prepare(`INSERT INTO ops_record_attribution(module,record_id,platform,campaign,medium,revision,last_request_id,updated_by,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${owner.sql} AND (?=0 OR EXISTS(SELECT 1 FROM ops_record_attribution WHERE module=? AND record_id=? AND revision=?)) ON CONFLICT(module,record_id) DO UPDATE SET platform=excluded.platform,campaign=excluded.campaign,medium=excluded.medium,revision=excluded.revision,last_request_id=excluded.last_request_id,updated_by=excluded.updated_by,updated_at=excluded.updated_at WHERE ops_record_attribution.revision=?`).bind(value.module,value.recordId,value.platform,value.campaign,value.medium,version,value.requestId,user.id,time,...owner.params,value.expectedRevision,value.module,value.recordId,value.expectedRevision,value.expectedRevision));
  savedGuard='EXISTS(SELECT 1 FROM ops_record_attribution WHERE module=? AND record_id=? AND revision=? AND last_request_id=?)';savedParams=[value.module,value.recordId,version,value.requestId];action='record_attribution_saved';
 }else if(value.action==='message'){
  result={id:crypto.randomUUID(),actorId:user.id,actorName:String(user.name||'Staff member').slice(0,200),actorRole:user.role,body:value.body,createdAt:time};
  statements.push(env.OPS.prepare(`INSERT INTO ops_record_messages(id,module,record_id,actor_id,actor_name,actor_role,body,request_id,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard.sql}`).bind(result.id,value.module,value.recordId,user.id,result.actorName,user.role,value.body,value.requestId,time,...guard.params));
  savedGuard='EXISTS(SELECT 1 FROM ops_record_messages WHERE id=? AND request_id=?)';savedParams=[result.id,value.requestId];action='record_message_added';
 }else if(value.action==='handoff'){
  const before=await one(env.OPS,'SELECT * FROM ops_deal_handoffs WHERE id=? AND module=? AND record_id=?',[value.id,value.module,value.recordId]);if(!before)issue('Department task not found.',404,'COLLABORATION_HANDOFF_NOT_FOUND');
  const departments=await memberDepartments(env,user);if(!handoff(before,user,departments).canUpdate)issue('This department task is no longer available to your account.',403,'COLLABORATION_RECORD_FORBIDDEN');
  if(before.revision!==value.expectedRevision)issue('This department task changed. Reload before updating it.',409,'COLLABORATION_REVISION_CONFLICT');
  if(!(before.status==='queued'&&value.status==='in_progress'||before.status==='in_progress'&&value.status==='completed'))issue('Start a queued task before marking it completed.',409,'COLLABORATION_INVALID_TRANSITION');
  const assignedTo=before.assigned_to||user.id,assignedName=before.assigned_name||String(user.name||'Staff member').slice(0,200),version=before.revision+1;
  result=handoff({...before,status:value.status,assigned_to:assignedTo,assigned_name:assignedName,revision:version,updated_at:time},user,departments);
  const memberGuard=rank(user)>=3?'1=1':"EXISTS(SELECT 1 FROM ops_department_members WHERE user_id=? AND department=ops_deal_handoffs.department) AND assigned_to IN ('',?)";
  statements.push(env.OPS.prepare(`UPDATE ops_deal_handoffs SET status=?,assigned_to=?,assigned_name=?,revision=?,last_request_id=?,updated_at=? WHERE id=? AND revision=? AND status=? AND ${memberGuard}`).bind(value.status,assignedTo,assignedName,version,value.requestId,time,value.id,value.expectedRevision,before.status,...(rank(user)>=3?[]:[user.id,user.id])));
  savedGuard='EXISTS(SELECT 1 FROM ops_deal_handoffs WHERE id=? AND revision=? AND last_request_id=?)';savedParams=[value.id,version,value.requestId];action='department_handoff_updated';
 }else{
  if(record.workflow_updated_at!==value.expectedUpdatedAt)issue('The workflow changed. Reload before closing the deal.',409,'COLLABORATION_REVISION_CONFLICT');
  if(await one(env.OPS,'SELECT id FROM ops_deal_handoffs WHERE module=? AND record_id=? LIMIT 1',[value.module,value.recordId]))issue('This deal already has Buying and Support handoffs. Open its current tasks.',409,'COLLABORATION_ALREADY_HANDED_OFF');
  const created=DEPARTMENTS.map(department=>({id:crypto.randomUUID(),module:value.module,record_id:value.recordId,department,status:'queued',assigned_to:'',assigned_name:'',revision:1,created_at:time,updated_at:time}));
  result={handoffs:created.map(row=>handoff(row,user,[])),workflowStatus:'confirmed'};
  const uncreated='NOT EXISTS(SELECT 1 FROM ops_deal_handoffs WHERE module=? AND record_id=?)';
  const ownGuard=rank(user)>=3?'1=1':'assigned_to=?';
  if(record.workflow_updated_at)statements.push(env.OPS.prepare(`UPDATE record_state SET status='confirmed',updated_by=?,updated_at=? WHERE module=? AND record_id=? AND updated_at=? AND ${ownGuard} AND ${uncreated}`).bind(user.id,time,value.module,value.recordId,value.expectedUpdatedAt,...(rank(user)>=3?[]:[user.id]),value.module,value.recordId));
  else statements.push(env.OPS.prepare(`INSERT INTO record_state(module,record_id,status,updated_by,updated_at) SELECT ?,?,'confirmed',?,? WHERE ${uncreated} ON CONFLICT(module,record_id) DO NOTHING`).bind(value.module,value.recordId,user.id,time,value.module,value.recordId));
  for(let index=0;index<created.length;index++){
   const row=created[index],condition=index===0?'changes()=1':'EXISTS(SELECT 1 FROM ops_deal_handoffs WHERE id=? AND last_request_id=?)';
   statements.push(env.OPS.prepare(`INSERT INTO ops_deal_handoffs(id,module,record_id,department,status,revision,last_request_id,created_by,created_at,updated_at) SELECT ?,?,?,?,'queued',1,?,?,?,? WHERE ${condition}`).bind(row.id,value.module,value.recordId,row.department,value.requestId,user.id,time,time,...(index===0?[]:[created[0].id,value.requestId])));
  }
  savedGuard='(SELECT count(*) FROM ops_deal_handoffs WHERE module=? AND record_id=? AND last_request_id=?)=2';savedParams=[value.module,value.recordId,value.requestId];action='deal_closed_handoff';
  if(value.note)statements.push(env.OPS.prepare(`INSERT INTO ops_record_messages(id,module,record_id,actor_id,actor_name,actor_role,body,request_id,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${savedGuard}`).bind(crypto.randomUUID(),value.module,value.recordId,user.id,String(user.name||'Staff member').slice(0,200),user.role,'Deal handoff note: '+value.note,value.requestId,time,...savedParams));
 }
 const envelope={ok:true,requestId:value.requestId,kind:value.action,result};
 statements.push(env.OPS.prepare(`INSERT INTO ops_collaboration_requests(request_id,actor_id,kind,module,record_id,payload_hash,response_json,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${savedGuard}`).bind(value.requestId,user.id,value.action,value.module,value.recordId,hash,JSON.stringify(envelope),time,...savedParams),audit(env,user,action,value.module,value.recordId,value.action==='close_deal'?'Deal marked confirmed and queued for Buying and Support. Source order, payment and inventory were not changed.':value.action==='message'?'Internal record message saved.':value.action==='attribution'?'Marketing source recorded from staff-supplied attribution.':'Department task updated.',time,'collaboration:'+value.requestId,savedGuard,savedParams,value.action==='close_deal'?'confirmed':'recorded'));
 await verify(user,verifySession);return commit(env,user,value,hash,statements);
}

export async function listHandoffs(env,user,{department='all',status='queued',page=1}={}){
 actor(user);if(!['all',...DEPARTMENTS].includes(department)||!['all','queued','in_progress','completed'].includes(status)||!Number.isSafeInteger(page)||page<1||page>10000)issue('Choose a valid department task filter.');
 const departments=rank(user)>=3?DEPARTMENTS:await memberDepartments(env,user),clauses=[],params=[];
 if(rank(user)<3){clauses.push("EXISTS(SELECT 1 FROM ops_department_members m WHERE m.department=h.department AND m.user_id=?) AND h.assigned_to IN ('',?)");params.push(user.id,user.id);if(user.role!=='staff')clauses.push('0=1');}
 if(department!=='all'){clauses.push('h.department=?');params.push(department);}if(status!=='all'){clauses.push('h.status=?');params.push(status);}
 const where=clauses.length?clauses.join(' AND '):'1=1',pageSize=25;
 const [list,count]=await Promise.all([rows(env.OPS,`SELECT h.* FROM ops_deal_handoffs h WHERE ${where} ORDER BY h.created_at,h.id LIMIT ? OFFSET ?`,[...params,pageSize,(page-1)*pageSize]),one(env.OPS,`SELECT count(*) AS n FROM ops_deal_handoffs h WHERE ${where}`,params)]);
 if(rank(user)<3){
  if(JSON.stringify(departments)!==JSON.stringify(await memberDepartments(env,user)))issue('Your department membership changed. Refresh the queue.',409,'COLLABORATION_SCOPE_CHANGED');
  if(list.length){
   const current=await rows(env.OPS,`SELECT h.id,h.revision,h.assigned_to FROM ops_deal_handoffs h WHERE h.id IN (SELECT value FROM json_each(?)) AND ${where}`,[JSON.stringify(list.map(row=>row.id)),...params]);
   const snapshot=new Map(current.map(row=>[row.id,row]));
   if(list.some(row=>!snapshot.has(row.id)||snapshot.get(row.id).revision!==row.revision||snapshot.get(row.id).assigned_to!==row.assigned_to))issue('A department task changed or was reassigned. Refresh the queue.',409,'COLLABORATION_SCOPE_CHANGED');
  }
 }
 return {ok:true,rows:list.map(row=>handoff(row,user,departments)),total:Number(count?.n||0),page,pageSize,departments};
}

export async function assignAvailableHandoffs(env,{limit=2}={}){
 limit=Math.max(1,Math.min(2,Math.floor(Number(limit))||2));let assigned=0;
 for(let index=0;index<limit;index++){
  const time=new Date().toISOString();
  const candidate=await one(env.OPS,"SELECT h.*,m.user_id AS target_id,m.last_assigned_sequence,c.last_sequence,a.revision AS availability_revision,a.lease_expires_at FROM ops_deal_handoffs h JOIN ops_department_members m ON m.department=h.department JOIN ops_work_availability a ON a.user_id=m.user_id AND a.user_role='staff' AND a.available=1 AND a.lease_expires_at>? JOIN ops_staff_presence p ON p.user_id=m.user_id AND p.user_role='staff' AND p.lease_expires_at>? JOIN ops_department_config c ON c.id=1 WHERE h.status='queued' AND h.assigned_to='' ORDER BY h.created_at,h.id,m.last_assigned_sequence,m.user_id LIMIT 1",[time,time]);
  if(!candidate)break;
  const person=await one(env.READ,"SELECT id,name,role,is_active,must_change_password FROM users WHERE id=?",[candidate.target_id]);
  if(!person||person.role!=='staff'||Number(person.is_active)!==1||Number(person.must_change_password||0)===1){await env.OPS.prepare('UPDATE ops_work_availability SET lease_expires_at=NULL WHERE user_id=? AND revision=? AND lease_expires_at=?').bind(candidate.target_id,candidate.availability_revision,candidate.lease_expires_at).run();continue;}
  const claimTime=new Date().toISOString(),request=crypto.randomUUID(),sequence=candidate.last_sequence+1,version=candidate.revision+1;
  const guard="EXISTS(SELECT 1 FROM ops_department_members m WHERE m.user_id=? AND m.department=ops_deal_handoffs.department AND m.last_assigned_sequence=?) AND EXISTS(SELECT 1 FROM ops_work_availability a JOIN ops_staff_presence p ON p.user_id=a.user_id WHERE a.user_id=? AND a.user_role='staff' AND a.available=1 AND a.revision=? AND a.lease_expires_at>? AND p.user_role='staff' AND p.lease_expires_at>?) AND EXISTS(SELECT 1 FROM ops_department_config WHERE id=1 AND last_sequence=?)";
  const saved='EXISTS(SELECT 1 FROM ops_deal_handoffs WHERE id=? AND revision=? AND last_request_id=?)',matches=[candidate.id,version,request];
  const changes=await env.OPS.batch([
   env.OPS.prepare(`UPDATE ops_deal_handoffs SET assigned_to=?,assigned_name=?,revision=?,last_request_id=?,updated_at=? WHERE id=? AND revision=? AND status='queued' AND assigned_to='' AND ${guard}`).bind(person.id,String(person.name||'Staff member').slice(0,200),version,request,claimTime,candidate.id,candidate.revision,person.id,candidate.last_assigned_sequence,person.id,candidate.availability_revision,claimTime,claimTime,candidate.last_sequence),
   env.OPS.prepare(`UPDATE ops_department_members SET last_assigned_sequence=? WHERE user_id=? AND department=? AND ${saved}`).bind(sequence,person.id,candidate.department,...matches),
   env.OPS.prepare(`UPDATE ops_department_config SET last_sequence=? WHERE id=1 AND last_sequence=? AND ${saved}`).bind(sequence,candidate.last_sequence,...matches),
   env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at) SELECT ?,'department-routing','Department routing','system','department_task_assigned',?,?,'assigned',?,? WHERE ${saved}`).bind('department:'+request,candidate.module,candidate.record_id,JSON.stringify({assignedTo:person.id,assignedName:person.name,department:candidate.department}),claimTime,...matches),
  ]);assigned+=Number(changes?.[0]?.meta?.changes||0);
 }
 return {ok:true,assigned};
}

/** Bounded list decorations. No customer data is sent to another service. */
export async function decorateRecordRows(env,user,module,records){
 if(!records.length)return records;
 const ids=JSON.stringify(records.map(record=>String(record.id))),limited=rank(user)<3;
 const metrics=await rows(env.OPS,`WITH visible AS (SELECT id,record_id,actor_name,action,created_at FROM events WHERE module=? AND record_id IN (SELECT value FROM json_each(?)) ${limited?'AND actor_id=?':''})
  SELECT v.record_id,sum(v.action='record_opened') AS open_count,
   max(CASE WHEN v.action='record_opened' THEN v.created_at END) AS last_opened_at,
   max(CASE WHEN v.action IN (${EDITS}) THEN v.created_at END) AS last_edited_at,
   (SELECT x.actor_name FROM visible x WHERE x.record_id=v.record_id AND x.action='record_opened' ORDER BY julianday(x.created_at) DESC,x.id DESC LIMIT 1) AS last_opened_by,
   (SELECT x.actor_name FROM visible x WHERE x.record_id=v.record_id AND x.action IN (${EDITS}) ORDER BY julianday(x.created_at) DESC,x.id DESC LIMIT 1) AS last_edited_by
  FROM visible v GROUP BY v.record_id`,[module,ids,...(limited?[user.id]:[])]);
 const activity=new Map(metrics.map(row=>[row.record_id,row]));let attributions=[],attributionReady=true;
 if(['leads','orders'].includes(module)){try{attributions=(await env.OPS.prepare('SELECT * FROM ops_record_attribution WHERE module=? AND record_id IN (SELECT value FROM json_each(?))').bind(module,ids).all()).results||[];}catch{attributionReady=false;}}
 const marketing=new Map(attributions.map(row=>[row.record_id,row]));
 return records.map(record=>{
  const item=activity.get(String(record.id));const output={...record,activity_open_count:Number(item?.open_count||0),activity_last_opened_at:item?.last_opened_at||null,activity_last_opened_by:item?.last_opened_by||'',activity_last_edited_at:item?.last_edited_at||null,activity_last_edited_by:item?.last_edited_by||''};
  if(['leads','orders'].includes(module)){const source=attribution(record,marketing.get(String(record.id)));output.marketing_platform=attributionReady?source.label:'Attribution storage unavailable';output.marketing_campaign=attributionReady?source.campaign:'';output.marketing_attribution_origin=attributionReady?source.origin:'unavailable';}
  return output;
 });
}
