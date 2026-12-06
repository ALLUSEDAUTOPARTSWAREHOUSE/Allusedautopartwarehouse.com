/** Explicit availability, short verified presence leases and bounded assignment.
 * All writes are in OPS. Source identities and commerce records are read-only. */
const STAFF = ['sales','staff','manager','admin'];
const ELIGIBLE = ['sales','staff'];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const LEASE_SECONDS = 300, HEARTBEAT_SECONDS = 60, MAX_ASSIGNMENTS = 5, STREAM_LIMIT = 10;
const STREAMS = ['source_leads','source_orders','manual_leads','manual_orders'];
const AVAIL_FIELDS = 'user_id,user_role,available,revision,last_request_id,heartbeat_at,lease_expires_at,last_assigned_sequence,updated_at';
const SOURCE_USER = "u.id AS user_id,u.name AS user_name,u.role AS user_role,u.is_active,u.must_change_password,u.totp_enabled,(SELECT value FROM settings WHERE key='require_2fa_sales') AS require_2fa_sales";
const RECORD_EDITS = "'workflow_status_changed','note_added','assignment_changed','manual_record_created','order_actual_costs_saved','crm_followup_created','crm_followup_updated','record_attribution_saved','record_message_added','department_handoff_updated','deal_closed_handoff'";

function issue(message,status=400,code='ROUTING_INVALID_REQUEST'){const error=new Error(message);error.status=status;error.code=code;error.routing=true;throw error;}
function now(){return new Date().toISOString();}
function actor(user){if(!user||typeof user.id!=='string'||!user.id||user.id.length>200)issue('Sign in to check your availability.',401,'ROUTING_UNAUTHORIZED');if(!STAFF.includes(user.role)||user.is_active===0||user.is_active===false)issue('Your account cannot access work routing.',403,'ROUTING_FORBIDDEN');return user;}
function individual(user){return STAFF.includes(user?.role)&&user.email!=='break-glass@local'&&user.id!=='system'&&user.is_active!==0&&user.is_active!==false;}
function eligible(user){return individual(user)&&ELIGIBLE.includes(user.role);}
function canSet(user){actor(user);if(!eligible(user))issue('Only individual Sales and staff accounts can opt in to work assignment.',403,'ROUTING_INELIGIBLE');}
function canHeartbeat(user){actor(user);if(!individual(user))issue('Only individual staff accounts can refresh personal presence.',403,'ROUTING_INELIGIBLE');}
function db(env){if(typeof env?.OPS?.prepare!=='function')issue('Work-routing storage is not connected.',503,'ROUTING_STORAGE_UNAVAILABLE');return env.OPS;}
function storageFailure(error){if(error?.routing)throw error;issue('Work-routing storage could not be verified. Check the saved state before retrying a change.',503,/no such (?:table|column)|has no column named/i.test(String(error?.message||''))?'ROUTING_STORAGE_UNAVAILABLE':'ROUTING_STORAGE_ERROR');}
function requestId(value){if(typeof value!=='string'||!UUID.test(value))issue('A valid availability request reference is required.');return value.toLowerCase();}
function identityReady(user,role){return user&&user.user_role===role&&STAFF.includes(role)&&Number(user.is_active)===1&&Number(user.must_change_password||0)!==1&&!(role==='sales'&&user.require_2fa_sales==='1'&&Number(user.totp_enabled||0)!==1);}
function sourceReady(user,role){return ELIGIBLE.includes(role)&&identityReady(user,role);}
async function verify(user,verifySession,{presence=false}={}){
 if(typeof verifySession!=='function')issue('Your current sign-in must be verified before changing availability.',401,'ROUTING_SESSION_CHANGED');
 let current;try{current=await verifySession();(presence?canHeartbeat:canSet)(current);}catch{issue('Your sign-in or account permissions changed. Sign in again.',401,'ROUTING_SESSION_CHANGED');}
 if(current.id!==user.id||current.role!==user.role||String(current.email||'')!==String(user.email||''))issue('Your sign-in or account permissions changed. Sign in again.',403,'ROUTING_SESSION_CHANGED');
 return current;
}
async function envIdentity(env,user,{presence=false}={}){
 if(typeof env?.READ?.prepare!=='function')issue('The current staff identity could not be verified.',503,'ROUTING_IDENTITY_UNAVAILABLE');
 let identity;try{identity=await env.READ.prepare('SELECT '+SOURCE_USER+' FROM users u WHERE u.id=?').bind(user.id).first();}catch{issue('The current staff identity could not be verified.',503,'ROUTING_IDENTITY_UNAVAILABLE');}
 if(!(presence?identityReady:sourceReady)(identity,user.role))issue('This account is inactive or must complete its current security setup.',403,'ROUTING_SESSION_CHANGED');return identity;
}
async function config(env){const value=await db(env).prepare('SELECT enabled,activated_at,last_sequence FROM ops_work_routing_config WHERE id=1').first();if(!value||!Number.isFinite(Date.parse(value.activated_at)))issue('Work routing has not been activated.',503,'ROUTING_STORAGE_UNAVAILABLE');return value;}
async function ready(env){
 const connection=db(env);
 // One compile-only probe covers every routing table without consuming four
 // separate D1 statements on each authenticated presence refresh.
 await connection.prepare('SELECT '+AVAIL_FIELDS.split(',').map(field=>'a.'+field).join(',')+',r.request_id,r.actor_id,r.actor_role,r.payload_hash,r.receipt_json,s.id,s.module,s.record_id,s.origin,s.assigned_to,s.assigned_role,s.sequence,s.created_at,c.stream,c.after_jd,c.after_id,c.revision,c.cycle_until,p.user_id,p.user_role,p.heartbeat_at,p.lease_expires_at,d.user_id,d.department FROM ops_work_availability a CROSS JOIN ops_work_availability_requests r CROSS JOIN ops_work_assignments s CROSS JOIN ops_work_routing_cursors c CROSS JOIN ops_staff_presence p CROSS JOIN ops_department_members d LIMIT 0').all();
 return config(env);
}
export async function workRoutingMeta(env,user){
 const result={canRead:false,eligible:false,canSetAvailability:false,canHeartbeat:false,canViewTeamPresence:false,storageReady:false,enabled:false,activatedAt:null,leaseSeconds:LEASE_SECONDS,heartbeatSeconds:HEARTBEAT_SECONDS,defaultAvailable:false};
 try{actor(user);}catch{return result;}
 result.canRead=true;result.eligible=eligible(user);result.canViewTeamPresence=user.role==='admin';
 try{const value=await ready(env);return {...result,storageReady:true,enabled:value.enabled===1,activatedAt:value.activated_at,canSetAvailability:result.eligible&&value.enabled===1,canHeartbeat:individual(user)};}catch{return result;}
}
async function counts(env,user){
 const own=await db(env).prepare("SELECT sum(CASE WHEN module='leads' THEN 1 ELSE 0 END) AS leads,sum(CASE WHEN module='orders' THEN 1 ELSE 0 END) AS orders,(SELECT count(*) FROM ops_work_assignments WHERE assigned_to=? AND julianday(created_at)>=julianday(?,'-24 hours')) AS recent FROM record_state WHERE assigned_to=? AND module IN ('leads','orders')").bind(user.id,now(),user.id).first();
 const leads=Number(own?.leads||0),orders=Number(own?.orders||0);return {assigned:{leads,orders,total:leads+orders},recentAssignments:Number(own?.recent||0)};
}
function state(meta,row,own){
 const validRole=row?.user_role===meta.role,available=meta.eligible&&validRole&&row.available===1;
 const online=available&&meta.enabled&&row.lease_expires_at>now();
 const presenceRole=meta.canHeartbeat&&row?.presence_role===meta.role,presence={online:meta.storageReady?!!presenceRole&&row.presence_lease_expires_at>now():null,lastSeenAt:presenceRole?row.presence_heartbeat_at:null,leaseExpiresAt:presenceRole?row.presence_lease_expires_at:null};
 const result={ok:true,storageReady:meta.storageReady,enabled:meta.enabled,activatedAt:meta.activatedAt,eligible:meta.eligible,canSetAvailability:meta.canSetAvailability,canHeartbeat:meta.canHeartbeat,canViewTeamPresence:meta.canViewTeamPresence,presence,available,online,status:!meta.storageReady?'storage_unavailable':!meta.eligible?'ineligible':online?'available':available?'offline':'unavailable',revision:row?.revision||0,lastRequestId:row?.last_request_id||null,heartbeatAt:validRole?row.heartbeat_at:null,leaseExpiresAt:validRole?row.lease_expires_at:null,leaseSeconds:LEASE_SECONDS,heartbeatSeconds:HEARTBEAT_SECONDS,...own};
 return result;
}
export async function getWorkAvailability(env,user){
 actor(user);const meta={...await workRoutingMeta(env,user),role:user.role};
 if(!meta.storageReady)return state(meta,null,{assigned:{leads:null,orders:null,total:null},recentAssignments:null});
 try{return state(meta,await db(env).prepare('SELECT '+AVAIL_FIELDS.split(',').map(field=>'a.'+field).join(',')+',p.user_role AS presence_role,p.heartbeat_at AS presence_heartbeat_at,p.lease_expires_at AS presence_lease_expires_at FROM (SELECT ? AS user_id) own LEFT JOIN ops_work_availability a ON a.user_id=own.user_id LEFT JOIN ops_staff_presence p ON p.user_id=own.user_id').bind(user.id).first(),await counts(env,user));}catch(error){storageFailure(error);}
}
function presenceStatement(env,user,time,lease){return db(env).prepare('INSERT INTO ops_staff_presence(user_id,user_role,heartbeat_at,lease_expires_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET user_role=excluded.user_role,heartbeat_at=excluded.heartbeat_at,lease_expires_at=excluded.lease_expires_at WHERE ops_staff_presence.heartbeat_at<=excluded.heartbeat_at').bind(user.id,user.role,time,lease);}
export async function getTeamPresence(env,user){
 actor(user);if(user.role!=='admin')issue('Only administrators can view staff presence and activity summaries.',403,'ROUTING_FORBIDDEN');
 try{
  await ready(env);
  if(typeof env?.READ?.prepare!=='function')issue('Current staff identities could not be verified.',503,'ROUTING_IDENTITY_UNAVAILABLE');
  const people=(await env.READ.prepare('SELECT '+SOURCE_USER+",u.email FROM users u WHERE u.is_active=1 AND u.role IN ('sales','staff','manager','admin') AND u.id<>'system' AND lower(trim(COALESCE(u.email,'')))<>'break-glass@local' ORDER BY u.name,u.id LIMIT 2001").all()).results||[];
  if(people.length>2000)issue('The staff presence list exceeds the supported response size.',503,'ROUTING_TEAM_LIMIT');
  const activity=(await db(env).prepare(`SELECT person.value AS user_id,p.user_role,p.heartbeat_at,p.lease_expires_at,sum(CASE WHEN e.action='record_opened' THEN 1 ELSE 0 END) AS view_count,max(CASE WHEN e.action='record_opened' THEN strftime('%Y-%m-%dT%H:%M:%fZ',e.created_at) END) AS last_opened_at,max(CASE WHEN e.action IN (${RECORD_EDITS}) THEN strftime('%Y-%m-%dT%H:%M:%fZ',e.created_at) END) AS last_edited_at FROM json_each(?) person LEFT JOIN ops_staff_presence p ON p.user_id=person.value LEFT JOIN events e ON e.actor_id=person.value AND e.action IN ('record_opened',${RECORD_EDITS}) GROUP BY person.value,p.user_role,p.heartbeat_at,p.lease_expires_at`).bind(JSON.stringify(people.map(person=>person.user_id))).all()).results||[];
  const byId=new Map(activity.map(row=>[row.user_id,row])),time=now();
  return {ok:true,storageReady:true,activityWindow:'all_recorded',leaseSeconds:LEASE_SECONDS,heartbeatSeconds:HEARTBEAT_SECONDS,staff:people.map(person=>{
   const entry=byId.get(person.user_id),sameRole=entry?.user_role===person.user_role;
   return {id:person.user_id,name:String(person.user_name||'Staff member').slice(0,200),email:String(person.email||'').slice(0,320),role:person.user_role,online:!!sameRole&&identityReady(person,person.user_role)&&entry.lease_expires_at>time,lastSeenAt:sameRole?entry.heartbeat_at:null,lastOpenedAt:entry?.last_opened_at||null,lastEditedAt:entry?.last_edited_at||null,viewCount:Number(entry?.view_count||0)};
  })};
 }catch(error){storageFailure(error);}
}
async function requestRow(env,id){return db(env).prepare('SELECT actor_id,actor_role,payload_hash,receipt_json FROM ops_work_availability_requests WHERE request_id=?').bind(id).first();}
async function receipt(env,user,id,row,duplicate=true){
 if(!row||row.actor_id!==user.id||row.actor_role!==user.role)issue('No saved availability request was found for this account.',404,'ROUTING_REQUEST_NOT_FOUND');
 let saved;try{saved=JSON.parse(row.receipt_json);}catch{issue('The saved availability receipt could not be verified.',503,'ROUTING_STORAGE_ERROR');}
 if(saved?.requestId!==id||saved.availability?.lastRequestId!==id)issue('The saved availability receipt could not be verified.',503,'ROUTING_STORAGE_ERROR');
 return {...saved,duplicate,current:await getWorkAvailability(env,user)};
}
export async function getAvailabilityRequest(env,user,id){actor(user);id=requestId(id);try{return await receipt(env,user,id,await requestRow(env,id));}catch(error){storageFailure(error);}}
async function hash(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');}
export async function setWorkAvailability(env,user,input,{verifySession}={}){
 canSet(user);
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['requestId','expectedRevision','available'].includes(key))||typeof input.available!=='boolean'||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=2147483647)issue('Use the verified availability control and its current revision.');
 const id=requestId(input.requestId),payloadHash=await hash({available:input.available,expectedRevision:input.expectedRevision});
 await verify(user,verifySession);await envIdentity(env,user);
 try{
  const existing=await requestRow(env,id);
  if(existing){if(existing.actor_id!==user.id||existing.actor_role!==user.role||existing.payload_hash!==payloadHash)issue('This request reference belongs to different availability details.',409,'ROUTING_REQUEST_CONFLICT');return receipt(env,user,id,existing);}
  const before=await getWorkAvailability(env,user);if(!before.storageReady)issue('Work-routing storage is unavailable.',503,'ROUTING_STORAGE_UNAVAILABLE');if(!before.enabled)issue('Automatic assignment is not enabled.',409,'ROUTING_DISABLED');
  if(before.revision!==input.expectedRevision)issue('Your availability changed. Reload its current state before changing it.',409,'ROUTING_REVISION_CONFLICT');
  const time=now(),revision=input.expectedRevision+1,lease=input.available?new Date(Date.now()+LEASE_SECONDS*1000).toISOString():null;
  const availability={...before,available:input.available,online:input.available,status:input.available?'available':'unavailable',revision,lastRequestId:id,heartbeatAt:input.available?time:null,leaseExpiresAt:lease};
  const saved={ok:true,requestId:id,availability},connection=db(env);
  await verify(user,verifySession);await envIdentity(env,user);
  let result,writeError;
  try{result=await connection.batch([
   connection.prepare(`INSERT INTO ops_work_availability(user_id,user_role,available,revision,last_request_id,heartbeat_at,lease_expires_at,updated_at)
    SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM ops_work_availability_requests WHERE request_id=?) AND EXISTS(SELECT 1 FROM ops_work_routing_config WHERE id=1 AND enabled=1) AND (?=0 OR EXISTS(SELECT 1 FROM ops_work_availability WHERE user_id=? AND revision=?))
    ON CONFLICT(user_id) DO UPDATE SET user_role=excluded.user_role,available=excluded.available,revision=excluded.revision,last_request_id=excluded.last_request_id,heartbeat_at=excluded.heartbeat_at,lease_expires_at=excluded.lease_expires_at,updated_at=excluded.updated_at
    WHERE ops_work_availability.revision=?`).bind(user.id,user.role,input.available?1:0,revision,id,input.available?time:null,lease,time,id,input.expectedRevision,user.id,input.expectedRevision,input.expectedRevision),
   connection.prepare('INSERT INTO ops_work_availability_requests(request_id,actor_id,actor_role,payload_hash,receipt_json,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(id,user.id,user.role,payloadHash,JSON.stringify(saved),time),
   connection.prepare("INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at) SELECT ?,?,?,?,'availability_changed','',?,?,?,? WHERE EXISTS(SELECT 1 FROM ops_work_availability_requests WHERE request_id=? AND actor_id=? AND payload_hash=?)").bind('availability:'+id,user.id,String(user.name||'Staff member').slice(0,200),user.role,user.id,input.available?'available':'unavailable','Staff availability changed explicitly.',time,id,user.id,payloadHash),
  ]);}catch(error){writeError=error;}
  const confirmed=await requestRow(env,id);
  if(confirmed){if(confirmed.actor_id!==user.id||confirmed.actor_role!==user.role||confirmed.payload_hash!==payloadHash)issue('This request reference belongs to different availability details.',409,'ROUTING_REQUEST_CONFLICT');return receipt(env,user,id,confirmed,!!writeError||Number(result?.[0]?.meta?.changes||0)!==1);}
  if(writeError)storageFailure(writeError);
  issue('Your availability changed. Reload its current state before changing it.',409,'ROUTING_REVISION_CONFLICT');
 }catch(error){storageFailure(error);}
}
export async function heartbeatWorkAvailability(env,user,{verifySession}={}){
 canHeartbeat(user);await verify(user,verifySession,{presence:true});await envIdentity(env,user,{presence:true});
 try{
  const row=await db(env).prepare('SELECT '+AVAIL_FIELDS+' FROM ops_work_availability WHERE user_id=?').bind(user.id).first();
  const time=now(),lease=new Date(Date.now()+LEASE_SECONDS*1000).toISOString(),statements=[presenceStatement(env,user,time,lease)];
  if(row?.available===1&&row.user_role===user.role)statements.push(db(env).prepare('UPDATE ops_work_availability SET heartbeat_at=?,lease_expires_at=? WHERE user_id=? AND user_role=? AND available=1 AND revision=? AND EXISTS(SELECT 1 FROM ops_work_routing_config WHERE id=1 AND enabled=1)').bind(time,lease,user.id,user.role,row.revision));
  await db(env).batch(statements);
  return getWorkAvailability(env,user);
 }catch(error){storageFailure(error);}
}

function binaryCompare(a,b){
 if(a===b)return 0;
 // Cursor predicates and ORDER BY use SQLite BINARY (UTF-8 byte) collation.
 const left=new TextEncoder().encode(a),right=new TextEncoder().encode(b);
 for(let index=0;index<Math.min(left.length,right.length);index++)if(left[index]!==right[index])return left[index]<right[index]?-1:1;
 return left.length<right.length?-1:1;
}
async function candidates(env,settings){
 const rows=(await db(env).prepare('SELECT stream,after_jd,after_id,revision,cycle_until FROM ops_work_routing_cursors').all()).results||[],cursors=new Map(rows.map(row=>[row.stream,row]));
 const time=now(),streams=new Map();
 const lists=await Promise.all(STREAMS.map(async stream=>{
  const [origin,module]=stream.split('_'),cursor=cursors.get(stream)||{after_jd:0,after_id:'',revision:0,cycle_until:null};let sql,params;
  // Keep a fixed upper boundary until this cycle finishes. Continuous new
  // arrivals cannot prevent a bounded scan from returning to late older rows.
  const throughAt=cursor.cycle_until||time;
  if(origin==='source'){
   const table=module==='leads'?'parts_requests':'orders',owner=module==='orders'?"AND COALESCE(trim(assigned_to),'')=''":'',status=module==='leads'?"lower(trim(status))='new'":"lower(trim(status)) IN ('new','pending')";
   sql=`SELECT id,created_at,updated_at,status,julianday(created_at) AS created_jd FROM ${table} WHERE ${status} ${owner} AND julianday(created_at)>=julianday(?) AND julianday(created_at)<=julianday(?) AND (julianday(created_at)>? OR (julianday(created_at)=? AND id>?)) ORDER BY julianday(created_at),id LIMIT ${STREAM_LIMIT}`;
   params=[settings.activated_at,throughAt,cursor.after_jd,cursor.after_jd,cursor.after_id];
  }else{
   sql=`SELECT id,module,created_at,updated_at,julianday(created_at) AS created_jd FROM ops_manual_records WHERE module=? AND json_extract(record_json,'$.status')='new' AND (?<>'orders' OR json_extract(record_json,'$.payment_status')='unpaid') AND julianday(created_at)>=julianday(?) AND julianday(created_at)<=julianday(?) AND (julianday(created_at)>? OR (julianday(created_at)=? AND id>?)) ORDER BY julianday(created_at),id LIMIT ${STREAM_LIMIT}`;
   params=[module,module,settings.activated_at,throughAt,cursor.after_jd,cursor.after_jd,cursor.after_id];
  }
  const result=await (origin==='source'?env.READ:db(env)).prepare(sql).bind(...params).all(),records=(result.results||[]).map(row=>({...row,origin,module,stream}));
  streams.set(stream,{cursor,throughAt,records});return records;
 }));
 return {work:lists.flat().sort((a,b)=>a.created_jd-b.created_jd||binaryCompare(a.stream,b.stream)||binaryCompare(a.id,b.id)),streams};
}
async function target(env){
 for(let page=0;page<2;page++){
  const time=now(),available=(await db(env).prepare(`SELECT a.*,c.activated_at,c.last_sequence FROM ops_work_availability a JOIN ops_work_routing_config c ON c.id=1 WHERE c.enabled=1 AND a.available=1 AND a.lease_expires_at>? AND (a.user_role='sales' OR NOT EXISTS(SELECT 1 FROM ops_department_members d WHERE d.user_id=a.user_id)) ORDER BY a.last_assigned_sequence,a.user_id LIMIT 100`).bind(time).all()).results||[];
  if(!available.length)return null;
  const users=(await env.READ.prepare('SELECT '+SOURCE_USER+' FROM users u WHERE u.id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(available.map(row=>row.user_id))).all()).results||[],map=new Map(users.map(user=>[user.user_id,user]));
  const invalid=available.filter(row=>!sourceReady(map.get(row.user_id),row.user_role));
  // Reconcile obsolete presence without changing explicit opt-in. Captured
  // role/revision/lease guards preserve a newer verified heartbeat or toggle.
  if(invalid.length)await db(env).prepare("UPDATE ops_work_availability SET lease_expires_at=? WHERE available=1 AND EXISTS(SELECT 1 FROM json_each(?) stale WHERE user_id=json_extract(stale.value,'$.id') AND user_role=json_extract(stale.value,'$.role') AND revision=json_extract(stale.value,'$.revision') AND lease_expires_at=json_extract(stale.value,'$.lease'))").bind(time,JSON.stringify(invalid.map(row=>({id:row.user_id,role:row.user_role,revision:row.revision,lease:row.lease_expires_at})))).run();
  const found=available.find(row=>sourceReady(map.get(row.user_id),row.user_role));if(found)return {...found,user:map.get(found.user_id)};
 }
 return null;
}
async function sourceCurrent(env,candidate,person){
 if(candidate.origin==='manual'){try{await envIdentity(env,{id:person.user_id,role:person.user_role});return true;}catch(error){if(error?.code==='ROUTING_SESSION_CHANGED')return false;throw error;}}
 const table=candidate.module==='leads'?'parts_requests':'orders',owner=candidate.module==='orders'?'o.assigned_to':"'' AS assigned_to";
 const row=await env.READ.prepare(`SELECT o.id,o.status,o.created_at,o.updated_at,${owner},${SOURCE_USER} FROM ${table} o JOIN users u ON u.id=? WHERE o.id=?`).bind(person.user_id,candidate.id).first();
 return !!row&&sourceReady(row,person.user_role)&&!String(row.assigned_to||'').trim()&&(candidate.module==='leads'?String(row.status||'').toLowerCase().trim()==='new':['new','pending'].includes(String(row.status||'').toLowerCase().trim()))&&row.created_at===candidate.created_at&&row.updated_at===candidate.updated_at;
}
async function claim(env,candidate,person,prior){
 if(!await sourceCurrent(env,candidate,person))return false;
 const connection=db(env),time=now(),id=crypto.randomUUID(),sequence=person.last_sequence+1;
 const guards=["EXISTS(SELECT 1 FROM ops_work_routing_config WHERE id=1 AND enabled=1 AND activated_at=? AND last_sequence=?)","EXISTS(SELECT 1 FROM ops_work_availability WHERE user_id=? AND user_role=? AND available=1 AND revision=? AND lease_expires_at>? AND last_assigned_sequence=?)","(?='sales' OR NOT EXISTS(SELECT 1 FROM ops_department_members WHERE user_id=?))","NOT EXISTS(SELECT 1 FROM ops_work_assignments WHERE module=? AND record_id=?)"];
 const params=[person.activated_at,person.last_sequence,person.user_id,person.user_role,person.revision,time,person.last_assigned_sequence,person.user_role,person.user_id,candidate.module,candidate.id];
 if(candidate.origin==='manual'){
  guards.push("EXISTS(SELECT 1 FROM ops_manual_records WHERE id=? AND module=? AND created_at=? AND updated_at=? AND julianday(created_at)>=julianday(?) AND json_extract(record_json,'$.status')='new' AND (?<>'orders' OR json_extract(record_json,'$.payment_status')='unpaid'))");
  params.push(candidate.id,candidate.module,candidate.created_at,candidate.updated_at,person.activated_at,candidate.module);
 }
 const guard=guards.join(' AND '),name=String(person.user.user_name||'Staff member').slice(0,200);
 const write=prior?connection.prepare(`UPDATE record_state SET assigned_to=?,assigned_name=?,updated_by='availability-routing',updated_at=? WHERE module=? AND record_id=? AND assigned_to='' AND status='unreviewed' AND updated_at=? AND ${guard}`).bind(person.user_id,name,time,candidate.module,candidate.id,prior.updated_at,...params)
  :connection.prepare(`INSERT INTO record_state(module,record_id,status,assigned_to,assigned_name,updated_by,updated_at) SELECT ?,?,'unreviewed',?,?,'availability-routing',? WHERE ${guard} ON CONFLICT(module,record_id) DO NOTHING`).bind(candidate.module,candidate.id,person.user_id,name,time,...params);
 const result=await connection.batch([
  write,
  connection.prepare('INSERT INTO ops_work_assignments(id,module,record_id,origin,assigned_to,assigned_role,sequence,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()=1').bind(id,candidate.module,candidate.id,candidate.origin,person.user_id,person.user_role,sequence,time),
  connection.prepare('UPDATE ops_work_availability SET last_assigned_sequence=? WHERE user_id=? AND EXISTS(SELECT 1 FROM ops_work_assignments WHERE id=?)').bind(sequence,person.user_id,id),
  connection.prepare('UPDATE ops_work_routing_config SET last_sequence=? WHERE id=1 AND last_sequence=? AND EXISTS(SELECT 1 FROM ops_work_assignments WHERE id=?)').bind(sequence,person.last_sequence,id),
  connection.prepare("INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at) SELECT ?,'availability-routing','Availability routing','system','record_auto_assigned',?,?,'assigned',?,? WHERE EXISTS(SELECT 1 FROM ops_work_assignments WHERE id=?)").bind('auto-assignment:'+id,candidate.module,candidate.id,JSON.stringify({assignedTo:person.user_id,assignedName:name,origin:candidate.origin,sequence,reason:'Opted in with a current verified presence lease.'}),time,id),
 ]);
 return Number(result?.[0]?.meta?.changes||0)===1;
}
export async function assignAvailableWork(env,{limit=MAX_ASSIGNMENTS}={}){
 limit=Math.max(1,Math.min(MAX_ASSIGNMENTS,Number.isFinite(Number(limit))?Math.floor(Number(limit)):MAX_ASSIGNMENTS));
 const summary={ok:true,enabled:false,storageReady:false,assigned:0,scanned:0,reason:'',maxAssignments:MAX_ASSIGNMENTS};
 try{
  const settings=await ready(env);summary.storageReady=true;summary.enabled=settings.enabled===1;
  if(!summary.enabled)return {...summary,reason:'disabled'};
  if(!await target(env))return {...summary,reason:'no_available_staff'};
  const {work,streams}=await candidates(env,settings),rows=(await db(env).prepare(`SELECT json_extract(w.value,'$.module') AS module,json_extract(w.value,'$.id') AS record_id,s.status,s.assigned_to,s.updated_at,a.id AS assignment_id FROM json_each(?) w LEFT JOIN record_state s ON s.module=json_extract(w.value,'$.module') AND s.record_id=json_extract(w.value,'$.id') LEFT JOIN ops_work_assignments a ON a.module=json_extract(w.value,'$.module') AND a.record_id=json_extract(w.value,'$.id')`).bind(JSON.stringify(work.map(item=>({module:item.module,id:item.id})))).all()).results||[];
  const states=new Map(rows.map(row=>[row.module+'\n'+row.record_id,row])),cursors=new Map();
  for(const candidate of work){
   if(summary.assigned>=limit)break;
   const prior=states.get(candidate.module+'\n'+candidate.id);summary.scanned++;
   if(prior?.assignment_id||prior?.assigned_to||prior?.status&&prior.status!=='unreviewed'){cursors.set(candidate.stream,candidate);continue;}
   let resolved=false;
   for(let attempt=0;attempt<2;attempt++){
    const person=await target(env);if(!person)break;
    if(await claim(env,candidate,person,prior?.status?prior:null)){summary.assigned++;resolved=true;break;}
    const current=await db(env).prepare('SELECT status,assigned_to,updated_at FROM record_state WHERE module=? AND record_id=?').bind(candidate.module,candidate.id).first();
    if(current?.assigned_to||current?.status&&current.status!=='unreviewed'){resolved=true;break;}
   }
   if(!resolved){summary.reason='availability_or_record_changed';break;}
   cursors.set(candidate.stream,candidate);
  }
  const updates=[];
  for(const [stream,{cursor,throughAt,records}] of streams){
   const last=cursors.get(stream),tail=records.at(-1),finished=records.length<STREAM_LIMIT&&(!tail||last?.id===tail.id);
   if(!last&&!finished)continue;
   const afterJd=finished?0:last.created_jd,afterId=finished?'':last.id,cycleUntil=finished?null:throughAt;
   if(afterJd===cursor.after_jd&&afterId===cursor.after_id&&cycleUntil===cursor.cycle_until)continue;
   // Returning to the activation boundary also finds post-activation records
   // inserted later with an older timestamp. Revision CAS prevents an older
   // concurrent scan from moving a newer cycle backwards or skipping it.
   updates.push(db(env).prepare('INSERT INTO ops_work_routing_cursors(stream,after_jd,after_id,revision,cycle_until) SELECT ?,?,?,?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM ops_work_routing_cursors WHERE stream=? AND revision=?) ON CONFLICT(stream) DO UPDATE SET after_jd=excluded.after_jd,after_id=excluded.after_id,revision=excluded.revision,cycle_until=excluded.cycle_until WHERE ops_work_routing_cursors.revision=?').bind(stream,afterJd,afterId,cursor.revision+1,cycleUntil,cursor.revision,stream,cursor.revision,cursor.revision));
  }
  if(updates.length)await db(env).batch(updates);
  if(!summary.reason)summary.reason=summary.assigned?'assigned':'no_new_unassigned_work';return summary;
 }catch(error){storageFailure(error);}
}
