import { SOURCE_COLUMNS } from './schema.js';
import { recordPeriod } from './periods.js';
import { decorateRecordRows } from './record-collaboration.js';
import { MANUAL_COLUMNS, manualCapabilities, isManualRecordId, countManualRecords, sliceManualRecords, readManualRecord, manualRelatedRecords, applyManualAction } from './manual-records.js';

export const ROLE_RANK = Object.freeze({customer:0,sales:1,staff:2,manager:3,admin:4});
export const OUTCOMES = Object.freeze(['unreviewed','in_progress','confirmed','unable','follow_up','closed']);
const PRIVATE = /password|secret|token|access_hash|totp_last_step|storage_key|ip_hash|ua_hash|code_hash/i;
export const MODULES = Object.freeze([
 {key:'leads',label:'Sales leads',table:'parts_requests',min:1,team:'sales',search:['name','email','phone','part_description','vin','part_number'],statuses:['new','quoted','sourced','closed']},
 {key:'orders',label:'Orders',table:'orders',min:1,team:'orders',search:['order_number','customer_name','email','phone','tracking_number'],statuses:['new','pending','paid','processing','shipped','delivered','cancelled','refunded']},
 {key:'parts',label:'Parts & inventory',table:'products',min:2,team:'content',search:['name','sku','oem_part_number','mfr_part_number','engine_code','transmission_code'],statuses:['draft','published','archived']},
 {key:'tickets',label:'Customer support',table:'tickets',min:1,team:'support',search:['number','subject','name','email','order_number','part_name'],statuses:['open','awaiting_customer','in_progress','resolved','closed']},
 {key:'customers',label:'Customers',table:'users',min:1,team:'sales',where:"role = 'customer'",search:['name','email','phone']},
 {key:'users',label:'Team & users',table:'users',min:4,team:'sales',where:"role <> 'customer'",search:['name','email','role']},
 {key:'suppliers',label:'Buying & suppliers',table:'suppliers',min:2,team:'buying',search:['name','email','phone','notes']},
 {key:'disputes',label:'Sales disputes',table:'orders',min:2,team:'disputes',where:"(dispute_at IS NOT NULL OR dispute_result <> '')",search:['order_number','customer_name','email','dispute_result']},
 {key:'returns',label:'Returns',table:'returns',min:2,team:'support',search:['rma_number','order_id','reason_code','return_tracking'],statuses:['authorized','in_transit','received','refunded','rejected','cancelled']},
 {key:'refunds',label:'Refund history',table:'refunds',min:3,team:'disputes',search:['order_id','reason','reason_code','provider_refund_id']},
 {key:'chats',label:'Live chat records',table:'chat_conversations',min:1,team:'support',search:['code','name','email','phone','part_needed'],statuses:['open','closed']},
 {key:'contacts',label:'Contact enquiries',table:'contact_messages',min:1,team:'support',search:['name','email','subject','message','phone']},
 {key:'crm',label:'CRM sync',table:'crm_sync',min:3,team:'sales',search:['entity_id','hubspot_id','status','last_error'],statuses:['ok','error','pending']},
]);
export function fail(message,status=400){const e=new Error(message);e.status=status;throw e;}
export function rank(user){return typeof user?.role==='string'&&Object.hasOwn(ROLE_RANK,user.role)&&user.is_active!==0&&user.is_active!==false?ROLE_RANK[user.role]:0;}
export function requireRank(user,min){if(rank(user)<min)fail('Your role cannot access this workspace.',403);}
export function moduleFor(key,user){const m=MODULES.find(x=>x.key===key);if(!m)fail('Workspace not found.',404);requireRank(user,m.min);return m;}
function title(key){return key.replace(/_cents$/,' amount').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase()).replace(/\bId\b/g,'ID').replace(/\bAi\b/g,'AI').replace(/\bSku\b/g,'SKU').replace(/\bVin\b/g,'VIN');}
export function columnDefs(m,user){
 const columns=SOURCE_COLUMNS[m.table].filter(x=>!PRIVATE.test(x.key)&&!(rank(user)<3&&x.key==='cost_cents')).map(x=>({key:x.key,label:x.key==='status'?'Record status':title(x.key),type:x.key.endsWith('_cents')?'money':x.key.endsWith('_at')?'datetime':/INT|REAL/.test(x.sqlType)?'number':'text'}));
 return ['leads','orders'].includes(m.key)?[...columns,...MANUAL_COLUMNS]:columns;
}
export function metaModules(user){return MODULES.filter(m=>rank(user)>=m.min).map(m=>({key:m.key,label:m.label,team:m.team,minRole:m.min,writable:true,sourceWritable:false,...manualCapabilities(user,m.key),statuses:m.statuses||[],workflowStatuses:OUTCOMES,columns:[...columnDefs(m,user),...(['leads','orders'].includes(m.key)?[{key:'marketing_platform',label:'Marketing source'},{key:'marketing_campaign',label:'Marketing campaign'},{key:'marketing_attribution_origin',label:'Attribution evidence'}]:[]),{key:'workflow_status',label:'Workflow outcome'},{key:'workflow_assigned_name',label:'Workflow owner'},{key:'workflow_updated_at',label:'Workflow updated',type:'datetime'},{key:'activity_open_count',label:rank(user)>=3?'Recorded opens':'Your recorded opens',type:'number'},{key:'activity_last_opened_at',label:rank(user)>=3?'Last opened':'Your last open',type:'datetime'},{key:'activity_last_opened_by',label:'Last opening user'},{key:'activity_last_edited_at',label:rank(user)>=3?'Last edited':'Your last edit',type:'datetime'},{key:'activity_last_edited_by',label:'Last editing user'}]}));}
const ident=s=>'"'+s.replace(/"/g,'""')+'"';
const projection=(m,user)=>columnDefs(m,user).filter(x=>SOURCE_COLUMNS[m.table].some(c=>c.key===x.key)).map(x=>ident(x.key)).join(',');
export async function rows(db,sql,params=[]){const result=await db.prepare(sql).bind(...params).all();return result.results||[];}
export async function one(db,sql,params=[]){return db.prepare(sql).bind(...params).first();}
export async function run(db,sql,params=[]){return db.prepare(sql).bind(...params).run();}
export async function policy(env){const row=await one(env.OPS,"SELECT value FROM settings WHERE key='automation'");let p;try{p=JSON.parse(row?.value||'null');}catch{p=null;}const ready=!!p&&typeof p==='object'&&!Array.isArray(p)&&typeof p.enabled==='boolean'&&typeof p.onOpen==='boolean'&&Number.isInteger(p.maxPerRun)&&p.maxPerRun>=1&&p.maxPerRun<=5&&Number.isInteger(p.maxPerDay)&&p.maxPerDay>=1&&p.maxPerDay<=200;return {enabled:ready?p.enabled:false,onOpen:ready?p.onOpen:false,maxPerRun:ready?p.maxPerRun:1,maxPerDay:ready?p.maxPerDay:1,configurationReady:ready,intervalMinutes:15,externalActions:false};}
export function eventStatement(env,user,action,module='',recordId='',outcome='',detail='',duration=null,id=crypto.randomUUID()){
 return {id,statement:env.OPS.prepare('INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,duration_ms) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,user?.id||'system',user?.name||'System',user?.role||'system',action,module,String(recordId),outcome,String(detail).slice(0,4000),duration)};
}
export async function event(env,user,action,module='',recordId='',outcome='',detail='',duration=null){const e=eventStatement(env,user,action,module,recordId,outcome,detail,duration);await e.statement.run();return e.id;}
export async function assertManualSnapshot(env,user,module,records){
 if(rank(user)>=3)return;
 const ids=[...new Set(records.map(record=>String(record.id)).filter(isManualRecordId))];if(!ids.length)return;
 const current=await rows(env.OPS,'SELECT record_id FROM record_state WHERE module=? AND assigned_to=? AND record_id IN (SELECT value FROM json_each(?))',[module,user.id,JSON.stringify(ids)]);
 const permitted=new Set(current.map(row=>row.record_id));
 if(ids.some(id=>!permitted.has(id)))fail('A manual record was reassigned while this view loaded. Refresh your current work.',403);
}
async function withWorkflow(env,module,data,user,{insights=true}={}){
 if(!data.length)return data;
 const chunks=[];for(let offset=0;offset<data.length;offset+=99)chunks.push(data.slice(offset,offset+99));
 const states=(await Promise.all(chunks.map(chunk=>rows(env.OPS,`SELECT * FROM record_state WHERE module=? AND record_id IN (${chunk.map(()=>'?').join(',')})`,[module,...chunk.map(x=>String(x.id))])))).flat();
 const map=new Map(states.map(x=>[x.record_id,x]));
 const decorated=data.map(r=>{const s=map.get(String(r.id));return {...r,...(['leads','orders'].includes(module)?{origin:r.origin||'staging',storage:r.storage||'source',manual_reference:r.manual_reference||'',created_by_name:r.created_by_name||''}:{}),source_status:r.status??null,workflow_status:s?.status||'unreviewed',workflow_assigned_to:s?.assigned_to||'',workflow_assigned_name:s?.assigned_name||'',workflow_updated_at:s?.updated_at||null};});
 const result=insights?await decorateRecordRows(env,user,module,decorated):decorated;
 await assertManualSnapshot(env,user,module,result);return result;
}
function sourceSortExpression(m,sort){
 const column=SOURCE_COLUMNS[m.table].find(column=>column.key===sort);
 if(!column)return sort==='origin'?"'staging'":sort==='storage'?"'source'":"''";
 if(sort.endsWith('_at'))return `strftime('%Y-%m-%dT%H:%M:%fZ',${ident(sort)})`;
 return `CAST(${ident(sort)} AS ${/INT/.test(column.sqlType)?'INTEGER':/REAL/.test(column.sqlType)?'REAL':'TEXT'})`;
}
function sqliteValueCompare(a,b){
 if(a===b)return 0;if(a===null||a===undefined)return -1;if(b===null||b===undefined)return 1;
 if(typeof a==='number'&&typeof b==='number')return a<b?-1:1;
 if(typeof a==='number')return -1;if(typeof b==='number')return 1;
 // SQLite BINARY collation compares UTF-8 bytes, not JavaScript UTF-16 units.
 const left=new TextEncoder().encode(String(a)),right=new TextEncoder().encode(String(b));
 for(let index=0;index<Math.min(left.length,right.length);index++)if(left[index]!==right[index])return left[index]<right[index]?-1:1;
 return left.length===right.length?0:left.length<right.length?-1:1;
}
async function mergedRecordPage(sourceFetch,manualFetch,sourceCount,manualCount,offset,pageSize,direction){
 if(offset>=sourceCount+manualCount)return [];
 const compare=(a,b)=>sqliteValueCompare(a.__sort,b.__sort)*(direction==='ASC'?1:-1)||sqliteValueCompare(a.id,b.id);
 let sourceOffset=0,manualOffset=0;
 if(offset){
  let low=Math.max(0,offset-manualCount),high=Math.min(offset,sourceCount),found=false;
  const around=async(fetch,count,take)=>{if(!count)return {left:null,right:null};const start=Math.max(0,take-1),list=await fetch(start,Math.min(2,count-start),true);return {left:take?list[0]:null,right:take<count?list[take===0?0:1]:null};};
  for(let attempt=0;low<=high&&attempt<32;attempt++){
   const take=Math.floor((low+high)/2),other=offset-take;
   const [source,manual]=await Promise.all([around(sourceFetch,sourceCount,take),around(manualFetch,manualCount,other)]);
   if(source.left&&manual.right&&compare(source.left,manual.right)>0)high=take-1;
   else if(manual.left&&source.right&&compare(manual.left,source.right)>0)low=take+1;
   else{sourceOffset=take;manualOffset=other;found=true;break;}
  }
  if(!found)fail('The record queues changed during pagination. Refresh this page.',503);
 }
 const [source,manual]=await Promise.all([sourceOffset<sourceCount?sourceFetch(sourceOffset,pageSize,false):[],manualOffset<manualCount?manualFetch(manualOffset,pageSize,false):[]]);
 const merged=[];let left=0,right=0;
 while(merged.length<pageSize&&(left<source.length||right<manual.length)){
  const next=right>=manual.length||(left<source.length&&compare(source[left],manual[right])<=0)?source[left++]:manual[right++];
  const {__sort,...record}=next;merged.push(record);
 }
 return merged;
}
export async function listRecords(env,user,key,searchParams,{insights=true}={}){
 const m=moduleFor(key,user);const page=Math.max(1,Math.min(10000,Math.floor(Number(searchParams.get('page'))||1)));const pageSize=Math.max(1,Math.min(100,Math.floor(Number(searchParams.get('pageSize'))||25)));
 const clauses=[m.where||'1=1'],params=[];const search=(searchParams.get('search')||'').trim().slice(0,160);
 if(search){const fields=[...new Set([...m.search,'id'])];clauses.push('('+fields.map(c=>`instr(lower(CAST(${ident(c)} AS TEXT)),lower(?))>0`).join(' OR ')+')');params.push(...fields.map(()=>search));}
 const status=searchParams.get('status');if(status&&m.statuses?.includes(status)){clauses.push('status=?');params.push(status);}
 const period=recordPeriod(searchParams.get('period')||'all');
 if(period.from){clauses.push('julianday(created_at)>=julianday(?) AND julianday(created_at)<julianday(?)');params.push(period.from,period.to);}
 const scope=searchParams.get('scope')||'all';
 if(!['all','mine'].includes(scope))fail('Choose all accessible records or records assigned to you.');
 if(scope==='mine'){
  let assigned;try{assigned=await rows(env.OPS,'SELECT record_id FROM record_state WHERE module=? AND assigned_to=? ORDER BY record_id LIMIT 10001',[key,user.id]);}catch{fail('Your current assignments could not be verified. Refresh after the connection is restored.',503);}
  if(assigned.length>10000)fail('Your assignment list exceeds the supported reporting size. Ask a manager to review completed work.',503);
  clauses.push('id IN (SELECT value FROM json_each(?))');params.push(JSON.stringify(assigned.map(row=>row.record_id)));
 }
 const where=clauses.join(' AND '),cols=columnDefs(m,user).map(c=>c.key);
 const sort=cols.includes(searchParams.get('sort'))?searchParams.get('sort'):cols.includes('updated_at')?'updated_at':cols.includes('created_at')?'created_at':'id';
 const direction=searchParams.get('direction')==='asc'?'ASC':'DESC';
 if(['leads','orders'].includes(key)){
  const validStatus=m.statuses?.includes(status)?status:'',sortSql=sourceSortExpression(m,sort);
  const [sourceCount,manual]=await Promise.all([one(env.READ,`SELECT count(*) AS n FROM ${ident(m.table)} WHERE ${where}`,params),countManualRecords(env,user,key,{search,status:validStatus,from:period.from,to:period.to,onlyAssigned:scope==='mine'})]);
  const sourceTotal=Number(sourceCount?.n||0);
  const sourceFetch=(offset,limit,positionsOnly)=>rows(env.READ,`SELECT ${positionsOnly?'id':projection(m,user)},${sortSql} AS __sort FROM ${ident(m.table)} WHERE ${where} ORDER BY ${sortSql} ${direction},id ASC LIMIT ? OFFSET ?`,[...params,limit,offset]);
  const manualFetch=(offset,limit,positionsOnly)=>sliceManualRecords(env,user,key,{search,status:validStatus,sort,direction,offset,limit,positionsOnly,from:period.from,to:period.to,onlyAssigned:scope==='mine'});
  const merged=await mergedRecordPage(sourceFetch,manualFetch,sourceTotal,manual.count,(page-1)*pageSize,pageSize,direction);
  return {rows:await withWorkflow(env,key,merged,user,{insights}),total:sourceTotal+manual.count,page,pageSize,scope,period:{...period,dateField:'created_at'},columns:metaModules(user).find(x=>x.key===key).columns,source:manual.ready?'Staging and portal manual records':'Staging records; manual storage unavailable',manualStorageReady:manual.ready,totalsComplete:manual.ready,sourceCount:sourceTotal,manualCount:manual.count,manualScope:rank(user)>=3&&scope!=='mine'?'all_manual_records':'assigned_to_you',sort,direction:direction.toLowerCase(),asOf:new Date().toISOString()};
 }
 const result=await Promise.all([rows(env.READ,`SELECT ${projection(m,user)} FROM ${ident(m.table)} WHERE ${where} ORDER BY ${ident(sort)} ${direction},id ASC LIMIT ? OFFSET ?`,[...params,pageSize,(page-1)*pageSize]),one(env.READ,`SELECT count(*) AS n FROM ${ident(m.table)} WHERE ${where}`,params)]);
 return {rows:await withWorkflow(env,key,result[0],user,{insights}),total:Number(result[1]?.n||0),page,pageSize,scope,period:{...period,dateField:'created_at'},columns:metaModules(user).find(x=>x.key===key).columns,source:'Cloudflare staging',asOf:new Date().toISOString()};
}
export async function readRecord(env,user,key,id){
 if(isManualRecordId(id))return (await withWorkflow(env,key,[await readManualRecord(env,user,key,id)],user))[0];
 const m=moduleFor(key,user);const record=await one(env.READ,`SELECT ${projection(m,user)} FROM ${ident(m.table)} WHERE id=? AND (${m.where||'1=1'})`,[id]);
 if(!record)fail('Record not found.',404);
 return (await withWorkflow(env,key,[record],user))[0];
}
const relatedSpec={
 orders:[['Order items','order_items','order_id'],['Order events','order_events','order_id'],['Returns','returns','order_id'],['Refunds','refunds','order_id']],
 disputes:[['Order items','order_items','order_id'],['Order events','order_events','order_id'],['Returns','returns','order_id'],['Refunds','refunds','order_id']],
 tickets:[['Messages','ticket_messages','ticket_id']],parts:[['Fitment','product_fitments','product_id'],['Specifications','product_specs','product_id'],['Images','product_images','product_id'],['Inventory history','inventory_history','product_id']],
 chats:[['Messages','chat_messages','conversation_id']],customers:[['Saved vehicles','user_vehicles','user_id']],
};
export async function relatedRecords(env,user,key,id){if(isManualRecordId(id))return manualRelatedRecords(env,user,key,id);const specs=relatedSpec[key]||[];return Promise.all(specs.filter(s=>s[1]!=='refunds'||rank(user)>=3).map(async([label,table,fk])=>{const fields=SOURCE_COLUMNS[table].map(c=>c.key);const order=fields.includes('seq')?'seq DESC':fields.includes('created_at')?'created_at DESC,id DESC':'id ASC';const [records,count]=await Promise.all([rows(env.READ,`SELECT ${projection({table},user)} FROM ${ident(table)} WHERE ${ident(fk)}=? ORDER BY ${order} LIMIT 100`,[id]),one(env.READ,`SELECT count(*) AS n FROM ${ident(table)} WHERE ${ident(fk)}=?`,[id])]);return {label:label+(count?.n>100?' (latest 100 of '+count.n+')':''),module:table,rows:records,total:count?.n||0,hasMore:count?.n>100};}));}
const OWN_EVENT_SQL="(actor_id=? OR (action LIKE 'ai_%' AND json_valid(detail) AND json_extract(detail,'$.requestedBy')=?) OR (action='record_auto_assigned' AND json_valid(detail) AND EXISTS(SELECT 1 FROM record_state current_owner WHERE current_owner.module=events.module AND current_owner.record_id=events.record_id AND current_owner.assigned_to=? AND current_owner.assigned_to=json_extract(events.detail,'$.assignedTo'))))";
export async function recordActivity(env,user,key,id){
 moduleFor(key,user);const own=rank(user)<3?' AND '+OWN_EVENT_SQL:'';
 if(isManualRecordId(id))await readManualRecord(env,user,key,id);
 const ev=await rows(env.OPS,'SELECT * FROM events WHERE module=? AND record_id=?'+own+' ORDER BY created_at DESC LIMIT 100',[key,id,...(own?[user.id,user.id,user.id]:[])]);
 return ev;
}
export async function staffList(env){return rows(env.READ,"SELECT id,name,role,is_active FROM users WHERE role IN ('sales','staff','manager','admin') ORDER BY name");}
export async function applyAction(env,user,key,id,data){
 if(isManualRecordId(id)){const result=await applyManualAction(env,user,key,id,data);return {...result,record:await readRecord(env,user,key,id)};}
 await readRecord(env,user,key,id);
 const prior=await one(env.OPS,'SELECT * FROM record_state WHERE module=? AND record_id=?',[key,id]);
 let status=prior?.status||'unreviewed',assignedTo=prior?.assigned_to||'',assignedName=prior?.assigned_name||'';
 let action,outcome,detail;
 if(data.action==='add_note'){
  detail=String(data.note||data.content||'').trim();if(!detail||detail.length>4000)fail('Enter a note between 1 and 4,000 characters.');action='note_added';outcome='recorded';
 }else if(data.action==='set_status'){
  if(!OUTCOMES.includes(data.status))fail('Invalid workflow outcome.');if(data.status===(prior?.status||'unreviewed'))return {ok:true,unchanged:true,record:await readRecord(env,user,key,id)};status=data.status;action='workflow_status_changed';outcome=status;detail=`Workflow outcome: ${prior?.status||'unreviewed'} → ${status}. Source business status was not changed.`;
  if(data.note)detail+=' '+String(data.note).slice(0,2000);
 }else if(data.action==='assign'){
  assignedTo=String(data.assignedTo||data.assigned_to||'');
  if(rank(user)<3&&((assignedTo&&assignedTo!==user.id)||(prior?.assigned_to&&prior.assigned_to!==user.id)))fail('Only a manager can reassign another person’s record.',403);
  if(assignedTo){const target=await one(env.READ,"SELECT id,name,role,is_active FROM users WHERE id=? AND role IN ('sales','staff','manager','admin')",[assignedTo]);if(!target?.is_active)fail('Choose an active staff account.');if(rank(target)<moduleFor(key,user).min)fail('That account cannot access this workspace.');assignedName=target.name;}else assignedName='';
  action='assignment_changed';outcome=assignedTo?'assigned':'unassigned';detail=assignedTo?`Assigned to ${assignedName}.`:'Assignment removed.';
 }else fail('Unsupported workflow action.');
 const eventId=crypto.randomUUID();let statements;
 if(data.action==='add_note')statements=[eventStatement(env,user,action,key,id,outcome,detail,null,eventId).statement];
 else{
  // A source-record workflow is separate from source commerce, but its owner
  // and outcome still need an atomic compare-and-set. A stale tab must never
  // restore an old owner or overwrite another staff member's saved outcome.
  const change=prior?env.OPS.prepare("UPDATE record_state SET status=?,assigned_to=?,assigned_name=?,updated_by=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE module=? AND record_id=? AND status=? AND assigned_to=? AND updated_at=?").bind(status,assignedTo,assignedName,user.id,key,id,prior.status,prior.assigned_to,prior.updated_at):env.OPS.prepare('INSERT INTO record_state(module,record_id,status,assigned_to,assigned_name,updated_by) VALUES(?,?,?,?,?,?) ON CONFLICT(module,record_id) DO NOTHING').bind(key,id,status,assignedTo,assignedName,user.id);
  const audit=env.OPS.prepare('INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail) VALUES(?,?,?,?,?,?,CASE WHEN changes()=1 THEN ? ELSE NULL END,?,?)').bind(eventId,user.id,user.name||user.email||'Portal user',user.role,action,key,String(id),outcome,String(detail).slice(0,4000));
  statements=[change,audit];
 }
 try{await env.OPS.batch(statements);}catch(error){if(/events\.record_id/i.test(String(error?.message||'')))fail('This record changed while you were working. Reload its current assignment and outcome.',409);throw error;}
 return {ok:true,eventId,record:await readRecord(env,user,key,id)};
}
function eventWhere(user,sp){const clauses=['1=1'],params=[];const search=String(sp.get('search')||'').trim().slice(0,150);if(search){clauses.push('('+['actor_name','action','module','record_id','detail'].map(column=>`instr(lower(${column}),lower(?))>0`).join(' OR ')+')');params.push(...Array(5).fill(search));}if(rank(user)<3){clauses.push(OWN_EVENT_SQL);params.push(user.id,user.id,user.id);const allowed=['',...MODULES.filter(module=>rank(user)>=module.min).map(module=>module.key)];clauses.push(`module IN (${allowed.map(()=>'?').join(',')})`);params.push(...allowed);clauses.push("((record_id NOT LIKE 'manual-lead:%' AND record_id NOT LIKE 'manual-order:%') OR EXISTS(SELECT 1 FROM record_state scope WHERE scope.module=events.module AND scope.record_id=events.record_id AND scope.assigned_to=?))");params.push(user.id);}for(const [p,c] of [['module','module'],['action','action'],['outcome','outcome'],['actor','actor_id']]){const value=sp.get(p);if(value){clauses.push(p==='outcome'?"CASE WHEN action='deal_closed_handoff' THEN 'confirmed' ELSE outcome END=?":`${c}=?`);params.push(value.slice(0,150));}}for(const [p,op] of [['from','>='],['to','<=']]){const value=sp.get(p);if(value&&/^\d{4}-\d\d-\d\d/.test(value)){clauses.push(`created_at ${op} ?`);params.push(value.slice(0,24)+(p==='to'&&value.length===10?'T23:59:59.999Z':''));}}return {where:clauses.join(' AND '),params};}
export async function activityList(env,user,sp){const {where,params}=eventWhere(user,sp);const page=Math.max(1,Math.min(10000,Math.floor(Number(sp.get('page'))||1))),pageSize=Math.max(1,Math.min(200,Math.floor(Number(sp.get('pageSize'))||50)));const [data,count]=await Promise.all([rows(env.OPS,`SELECT * FROM events WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,[...params,pageSize,(page-1)*pageSize]),one(env.OPS,`SELECT count(*) AS n FROM events WHERE ${where}`,params)]);return {rows:data,total:count?.n||0,page,pageSize,scope:rank(user)>=3?'all portal users':'your portal activity'};}
export async function reports(env,user,sp){const {where,params}=eventWhere(user,sp);const [summary,byAgent,byOutcome,start]=await Promise.all([
 one(env.OPS,`SELECT count(*) AS total_events,sum(action='record_opened') AS record_views,sum(action IN ('workflow_status_changed','note_added','assignment_changed','manual_record_created','order_actual_costs_saved','crm_followup_created','crm_followup_updated','deal_closed_handoff','record_attribution_saved','record_message_added','department_handoff_updated')) AS updates,sum(action='ai_completed') AS ai_completed,sum(action='ai_failed') AS ai_failed,sum(COALESCE(duration_ms,0)) AS observed_duration_ms FROM events WHERE ${where}`,params),
 rows(env.OPS,`SELECT actor_id AS id,actor_name AS name,sum(action='record_opened') AS opened,sum((action='workflow_status_changed' AND outcome='confirmed') OR action='deal_closed_handoff') AS confirmed,sum(action='workflow_status_changed' AND outcome='unable') AS unable,sum(action='workflow_status_changed' AND outcome='follow_up') AS follow_up,sum(COALESCE(duration_ms,0)) AS observed_duration_ms,max(created_at) AS last_activity FROM events WHERE ${where} GROUP BY actor_id,actor_name ORDER BY opened DESC LIMIT 200`,params),
 rows(env.OPS,`SELECT CASE WHEN action='deal_closed_handoff' THEN 'confirmed' ELSE outcome END AS outcome,count(*) AS count FROM events WHERE ${where} AND action IN ('workflow_status_changed','deal_closed_handoff') GROUP BY CASE WHEN action='deal_closed_handoff' THEN 'confirmed' ELSE outcome END ORDER BY count DESC`,params),one(env.OPS,"SELECT value FROM settings WHERE key='measurementStartedAt'")]);return {summary,byAgent,byOutcome,measurementStartedAt:start?.value,scope:rank(user)>=3?'All activity in this portal':'Your activity in this portal',notes:['A record open is a view, not a confirmed lead or sale.','Workflow outcomes are explicitly selected by staff.','Observed duration measures time between drawer open and close, not attention.','Historical activity in other applications is not included.']};}
export async function overview(env,user){const modules=MODULES.filter(m=>rank(user)>=m.min);const entries=await Promise.all(modules.map(async m=>{const [source,manual]=await Promise.all([one(env.READ,`SELECT count(*) AS n FROM ${ident(m.table)} WHERE ${m.where||'1=1'}`),['leads','orders'].includes(m.key)?countManualRecords(env,user,m.key):{count:0,ready:true}]);return {key:m.key,count:Number(source?.n||0)+manual.count,manualReady:manual.ready};}));const activity=await activityList(env,user,new URLSearchParams('pageSize=10'));const report=await reports(env,user,new URLSearchParams());return {counts:Object.fromEntries(entries.map(entry=>[entry.key,entry.count])),manualStorageReady:entries.every(entry=>entry.manualReady),totalsComplete:entries.every(entry=>entry.manualReady),activity:activity.rows,report,asOf:new Date().toISOString(),source:'Staging records and permitted portal manual records'};}
