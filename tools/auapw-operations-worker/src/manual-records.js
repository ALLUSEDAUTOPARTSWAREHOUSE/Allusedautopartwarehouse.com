/** Staff-entered leads/orders. Durable OPS records, with no source-commerce,
 * customer-identity, payment, inventory or external-message side effects. */
import { SOURCE_COLUMNS } from './schema.js';
import { rank, moduleFor, columnDefs, rows, one, eventStatement, OUTCOMES } from './data.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const RECORD_ID=/^manual-(lead|order):([a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i;
const STAFF_ROLES=['sales','staff','manager','admin'];
const MAX_CENTS=BigInt('9999999999');
const RECORD_FIELDS='r.id,r.module,r.request_id,r.actor_id,r.actor_name,r.actor_role,r.payload_hash,r.record_json,r.items_json,r.receipt_json,r.created_at,r.updated_at';
const FROM="ops_manual_records r LEFT JOIN record_state s ON s.module=r.module AND s.record_id=r.id";
export const MANUAL_COLUMNS=Object.freeze([
 {key:'origin',label:'Record origin',type:'text'},
 {key:'storage',label:'Record storage',type:'text'},
 {key:'manual_reference',label:'Manual reference',type:'text'},
 {key:'created_by_name',label:'Entered by',type:'text'},
]);

function issue(message,status=400,code='INVALID_MANUAL_RECORD') { const error=new Error(message);error.status=status;error.code=code;error.manualRecord=true;throw error; }
function actor(user,key) {
 if(!user||typeof user.id!=='string'||!user.id||user.id.length>200)issue('Sign in to create or open a manual record.',401,'UNAUTHORIZED');
 if(!STAFF_ROLES.includes(user.role)||user.is_active===0||user.is_active===false)issue('Your account cannot access manual records.',403,'FORBIDDEN');
 if(!['leads','orders'].includes(key))issue('Manual entry is available for leads and orders.',404,'MANUAL_MODULE_NOT_FOUND');
 moduleFor(key,user);
 return {id:user.id,name:String(user.name||user.email||'Portal user').slice(0,200),role:user.role};
}
export function manualCapabilities(user,key) {
 const canCreate=['leads','orders'].includes(key)&&Boolean(user?.id)&&STAFF_ROLES.includes(user?.role)&&user.is_active!==0&&user.is_active!==false;
 return {canCreate,createMode:canCreate?'manual':null,canAssignOthers:canCreate&&rank(user)>=3,manualScope:rank(user)>=3?'all_manual_records':'assigned_to_you'};
}
export function isManualRecordId(id) {return typeof id==='string'&&RECORD_ID.test(id);}
function moduleMatches(id,key) {const match=typeof id==='string'?RECORD_ID.exec(id):null;return match&&(match[1]==='lead'?'leads':'orders')===key;}
function object(value){return value&&typeof value==='object'&&!Array.isArray(value);}
function keys(value,allowed){if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))issue('The manual-entry request contains unsupported fields.');}
function text(value,max,label,min=0){if(value===undefined)value='';if(typeof value!=='string')issue(`Enter a valid ${label}.`);const result=value.trim();if(result.length<min||result.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(result))issue(`Enter a ${label} between ${min} and ${max} characters.`);return result;}
function contact(values){
 const email=text(values.email,254,'email').toLowerCase(),phone=text(values.phone,40,'phone number');
 if(email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))issue('Enter a valid email address.');
 if(phone&&(!/^[+()\d .-]+$/.test(phone)||phone.replace(/\D/g,'').length<7||phone.replace(/\D/g,'').length>15))issue('Enter a phone number with 7 to 15 digits.');
 if(!email&&!phone)issue('Include a customer email address or phone number.');
 return {email,phone};
}
function amount(value,label,{positive=false}={}){
 if(typeof value!=='string'||!/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/.test(value))issue(`Enter ${label} as a USD decimal amount with at most two decimal places.`);
 const [whole,fraction='']=value.split('.'),cents=BigInt(whole)*BigInt(100)+BigInt(fraction.padEnd(2,'0'));
 if(cents>MAX_CENTS||(positive&&cents===BigInt(0)))issue(`${label} must be ${positive?'greater than zero and ':''}at most 99,999,999.99 USD.`);
 return {cents,decimal:`${cents/BigInt(100)}.${String(cents%BigInt(100)).padStart(2,'0')}`};
}
function valuesFor(user,key,raw){
 const shared=['email','phone','note','assignedTo'];
 const lead=['name','partDescription','make','model','year','vin','partNumber','zip'];
 const order=['customerName','items','shippingAmount','taxAmount','shipName','shipLine1','shipLine2','shipCity','shipRegion','shipPostal','shipCountry','vehicleNote'];
 keys(raw,[...shared,...(key==='leads'?lead:order)]);
 const assignedTo=raw.assignedTo===undefined?user.id:text(raw.assignedTo,200,'staff assignment');
 if(rank(user)<3&&assignedTo!==user.id)issue('Manual records must be assigned to your own account. A manager can reassign them.',403,'MANUAL_ASSIGNMENT_FORBIDDEN');
 const common={...contact(raw),note:text(raw.note,2000,'internal note'),assignedTo};
 if(key==='leads'){
  const year=text(raw.year,4,'vehicle year'),vin=text(raw.vin,17,'VIN').toUpperCase();
  if(year&&(!/^\d{4}$/.test(year)||Number(year)<1900||Number(year)>2100))issue('Enter a four-digit vehicle year from 1900 to 2100, or leave it blank.');
  if(vin&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))issue('Enter the complete 17-character VIN, or leave it blank.');
  return {...common,name:text(raw.name,160,'customer name',2),partDescription:text(raw.partDescription,2000,'part description',2),make:text(raw.make,80,'vehicle make'),model:text(raw.model,80,'vehicle model'),year,vin,partNumber:text(raw.partNumber,120,'part number'),zip:text(raw.zip,20,'postal code')};
 }
 if(!Array.isArray(raw.items)||raw.items.length<1||raw.items.length>20)issue('Include between 1 and 20 order lines.');
 const items=raw.items.map(item=>{
  keys(item,['name','sku','quantity','unitPrice']);
  if(!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>99)issue('Each quantity must be a whole number from 1 to 99.');
  return {name:text(item.name,200,'part name',2),sku:text(item.sku,80,'SKU'),quantity:item.quantity,unitPrice:amount(item.unitPrice,'unit price',{positive:true}).decimal};
 });
 const shippingAmount=amount(raw.shippingAmount??'0.00','shipping amount').decimal,taxAmount=amount(raw.taxAmount??'0.00','tax amount').decimal;
 const total=items.reduce((sum,item)=>sum+amount(item.unitPrice,'unit price').cents*BigInt(item.quantity),BigInt(0))+amount(shippingAmount,'shipping amount').cents+amount(taxAmount,'tax amount').cents;
 if(total>MAX_CENTS)issue('The calculated order total exceeds 99,999,999.99 USD.');
 const shipCountry=text(raw.shipCountry,2,'shipping country').toUpperCase();if(shipCountry&&!/^[A-Z]{2}$/.test(shipCountry))issue('Use a two-letter shipping country code or leave it blank.');
 return {...common,customerName:text(raw.customerName,160,'customer name',2),items,shippingAmount,taxAmount,shipName:text(raw.shipName,160,'shipping recipient'),shipLine1:text(raw.shipLine1,200,'shipping address'),shipLine2:text(raw.shipLine2,200,'shipping address line 2'),shipCity:text(raw.shipCity,100,'shipping city'),shipRegion:text(raw.shipRegion,100,'shipping state or region'),shipPostal:text(raw.shipPostal,20,'shipping postal code'),shipCountry,vehicleNote:text(raw.vehicleNote,240,'vehicle note')};
}
function stable(value){if(Array.isArray(value))return value.map(stable);return object(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;}
async function digest(value){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(value))));return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');}
function decode(value){try{return JSON.parse(value);}catch{issue('A manual record needs a storage review.',503,'MANUAL_STORAGE_INVALID');}}
function missing(error){return /no such (?:table|column)|has no column named/i.test(String(error?.message||''));}
function storage(error){if(error?.manualRecord)throw error;issue(missing(error)?'Manual-entry storage is not ready. Apply the reviewed operations migration.':'Manual-entry storage could not be verified. Please retry after the connection is restored.',503,missing(error)?'MANUAL_STORAGE_UNAVAILABLE':'MANUAL_STORAGE_UNAVAILABLE');}
function database(env){if(!env?.OPS)issue('Manual-entry storage is not connected.',503,'MANUAL_STORAGE_UNAVAILABLE');return env.OPS;}
function scope(user){return rank(user)>=3?{sql:'1=1',params:[]}:{sql:'s.assigned_to=?',params:[user.id]};}
function query(user,key,{search='',status='',from=null,to=null,onlyAssigned=false}={}){
 actor(user,key);const own=scope(user),m=moduleFor(key,user),clauses=['r.module=?',own.sql],params=[key,...own.params];
 if(onlyAssigned&&rank(user)>=3){clauses.push('s.assigned_to=?');params.push(user.id);}
 if(search){const fields=[...m.search,'manual_reference','id'];clauses.push('('+fields.map(field=>`instr(lower(CAST(json_extract(r.record_json,'$.${field}') AS TEXT)),lower(?))>0`).join(' OR ')+')');params.push(...fields.map(()=>search));}
 if(status){clauses.push("json_extract(r.record_json,'$.status')=?");params.push(status);}
 if(from&&to){clauses.push('julianday(r.created_at)>=julianday(?) AND julianday(r.created_at)<julianday(?)');params.push(from,to);}
 return {sql:clauses.join(' AND '),params};
}
function savedRecord(row,user){
 const record=decode(row.record_json);
 if(!object(record)||record.id!==row.id||!moduleMatches(row.id,row.module)||record.origin!=='manual'||record.status!=='new'||(row.module==='orders'&&record.payment_status!=='unpaid'))issue('A manual record needs a storage review.',503,'MANUAL_STORAGE_INVALID');
 const permitted=columnDefs(moduleFor(row.module,user),user).map(column=>column.key);
 return Object.fromEntries(permitted.map(key=>[key,record[key]??null]));
}
async function rawRecord(env,user,key,id){
 actor(user,key);if(!moduleMatches(id,key))return null;const own=scope(user);
 return one(database(env),`SELECT ${RECORD_FIELDS} FROM ${FROM} WHERE r.id=? AND r.module=? AND ${own.sql}`,[id,key,...own.params]);
}
export async function readManualRecord(env,user,key,id){
 try{const row=await rawRecord(env,user,key,id);if(!row)issue('Manual record not found or no longer assigned to your account.',404,'MANUAL_NOT_FOUND');return savedRecord(row,user);}catch(error){storage(error);}
}
export async function countManualRecords(env,user,key,filters={}){
 const filter=query(user,key,filters);
 try{const result=await one(database(env),`SELECT count(*) AS n FROM ${FROM} WHERE ${filter.sql}`,filter.params);return {count:Number(result?.n||0),ready:true};}
 catch(error){if(missing(error)||error?.code==='MANUAL_STORAGE_UNAVAILABLE')return {count:0,ready:false};storage(error);}
}
export function manualSortExpression(key,sort){
 const fields=[...SOURCE_COLUMNS[key==='leads'?'parts_requests':'orders'].map(column=>column.key),...MANUAL_COLUMNS.map(column=>column.key)];
 if(!fields.includes(sort))issue('Choose a supported record sort.');
 const expression=`json_extract(r.record_json,'$.${sort}')`,type=SOURCE_COLUMNS[key==='leads'?'parts_requests':'orders'].find(column=>column.key===sort)?.sqlType||'TEXT';
 if(sort.endsWith('_at'))return `strftime('%Y-%m-%dT%H:%M:%fZ',${expression})`;
 return `CAST(${expression} AS ${/INT/.test(type)?'INTEGER':/REAL/.test(type)?'REAL':'TEXT'})`;
}
export async function sliceManualRecords(env,user,key,{search='',status='',sort='updated_at',direction='DESC',offset=0,limit=25,positionsOnly=false,from=null,to=null,onlyAssigned=false}={}){
 const filter=query(user,key,{search,status,from,to,onlyAssigned});
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100||!['ASC','DESC'].includes(direction))issue('Invalid manual-record page bounds.');
 const sortSql=manualSortExpression(key,sort);
 try{
  const result=await rows(database(env),`SELECT ${positionsOnly?'r.id':RECORD_FIELDS},${sortSql} AS __sort FROM ${FROM} WHERE ${filter.sql} ORDER BY ${sortSql} ${direction},r.id ASC LIMIT ? OFFSET ?`,[...filter.params,limit,offset]);
  return positionsOnly?result:result.map(row=>({...savedRecord(row,user),__sort:row.__sort}));
 }catch(error){storage(error);}
}
export async function manualRelatedRecords(env,user,key,id){
 try{
  const row=await rawRecord(env,user,key,id);if(!row)issue('Manual record not found.',404,'MANUAL_NOT_FOUND');
  if(key!=='orders')return [];
  const items=decode(row.items_json);
  if(!Array.isArray(items)||items.length<1||items.length>20||items.some(item=>!object(item)||item.order_id!==id||!Number.isSafeInteger(item.unit_cents)||!Number.isSafeInteger(item.qty)||!Number.isSafeInteger(item.line_cents)))issue('Manual order lines need a storage review.',503,'MANUAL_STORAGE_INVALID');
  return [{label:'Manually entered order items',module:'order_items',rows:items.map(item=>Object.fromEntries(columnDefs({table:'order_items'},user).map(column=>[column.key,item[column.key]??null]))),total:items.length,hasMore:false}];
 }catch(error){storage(error);}
}
function verifyReceipt(row){
 const receipt=decode(row.receipt_json);
 if(!object(receipt)||receipt.ok!==true||receipt.requestId!==row.request_id||receipt.module!==row.module||receipt.recordId!==row.id||receipt.origin!=='manual'||receipt.storage!=='operations'||receipt.createdBy?.id!==row.actor_id||receipt.record?.id!==row.id||receipt.record?.origin!=='manual'||!object(receipt.values))issue('The saved manual-record receipt needs a storage review.',503,'MANUAL_STORAGE_INVALID');
 return receipt;
}
async function replay(env,user,row,hash){
 if(row.actor_id!==user.id||row.payload_hash!==hash)issue('This request reference belongs to a different manual-entry action.',409,'MANUAL_REQUEST_CONFLICT');
 if(!await rawRecord(env,user,row.module,row.id))issue('This record is no longer assigned to your account. A manager can review it.',403,'MANUAL_ACCESS_CHANGED');
 return {...verifyReceipt(row),duplicate:true};
}
export async function getManualRecordReceipt(env,user,requestId){
 actor(user,'leads');if(typeof requestId!=='string'||!UUID.test(requestId))issue('Choose a valid manual-entry request reference.');
 requestId=requestId.toLowerCase();
 try{
  const row=await one(database(env),'SELECT r.* FROM ops_manual_records r WHERE r.request_id=? AND r.actor_id=?',[requestId,user.id]);
  if(!row)return null;
  return replay(env,user,row,row.payload_hash);
 }catch(error){storage(error);}
}
export async function createManualRecord(env,user,key,input){
 const person=actor(user,key);keys(input,['requestId','values']);if(typeof input.requestId!=='string'||!UUID.test(input.requestId))issue('Include a valid request UUID.');
 input={...input,requestId:input.requestId.toLowerCase()};
 const values=valuesFor(user,key,input.values),payloadHash=await digest({module:key,values});
 try{
  const db=database(env),prior=await one(db,'SELECT r.* FROM ops_manual_records r WHERE r.request_id=?',[input.requestId]);
  if(prior)return replay(env,user,prior,payloadHash);
  let assignedName='';
  if(values.assignedTo){
   const target=await one(env.READ,"SELECT id,name,role,is_active FROM users WHERE id=? AND role IN ('sales','staff','manager','admin')",[values.assignedTo]);
   if(!target||!target.is_active||!STAFF_ROLES.includes(target.role))issue('Choose an active staff account for this record.');
   assignedName=String(target.name||'').slice(0,200);
  }
  const uuid=crypto.randomUUID(),id=`manual-${key==='leads'?'lead':'order'}:${uuid}`,createdAt=new Date().toISOString(),reference=`${key==='leads'?'ML':'MO'}-${uuid.toUpperCase()}`;
  const common={id,origin:'manual',storage:'operations',manual_reference:reference,created_by_name:person.name,status:'new',created_at:createdAt,updated_at:createdAt,email:values.email,phone:values.phone};
  let record,items=[];
  if(key==='leads')record={...common,name:values.name,make:values.make,model:values.model,year:values.year,vin:values.vin,part_description:values.partDescription,part_number:values.partNumber,zip:values.zip,admin_note:values.note,source:'manual',form_version:'portal-manual-v1',user_id:null,ticket_id:null};
  else{
   items=values.items.map(item=>{const unit=Number(amount(item.unitPrice,'unit price').cents);return {id:crypto.randomUUID(),order_id:id,product_id:null,name:item.name,sku:item.sku,image_url:'',unit_cents:unit,qty:item.quantity,line_cents:unit*item.quantity,returned_qty:0,restocked_qty:0};});
   const subtotal=items.reduce((sum,item)=>sum+item.line_cents,0),shipping=Number(amount(values.shippingAmount,'shipping amount').cents),tax=Number(amount(values.taxAmount,'tax amount').cents);
   record={...common,order_number:reference,customer_name:values.customerName,user_id:null,payment_status:'unpaid',payment_method:'not_collected',payment_reference:'',subtotal_cents:subtotal,shipping_cents:shipping,tax_cents:tax,total_cents:subtotal+shipping+tax,currency:'USD',ship_name:values.shipName,ship_line1:values.shipLine1,ship_line2:values.shipLine2,ship_city:values.shipCity,ship_region:values.shipRegion,ship_postal:values.shipPostal,ship_country:values.shipCountry,vehicle_note:values.vehicleNote,internal_note:values.note,paid_at:null,shipped_at:null,delivered_at:null,tracking_carrier:'',tracking_number:'',refunded_cents:0};
  }
  const snapshot={...savedRecord({id,module:key,record_json:JSON.stringify(record)},user),source_status:'new',workflow_status:'unreviewed',workflow_assigned_to:values.assignedTo,workflow_assigned_name:assignedName,workflow_updated_at:createdAt};
  const message=key==='orders'?'New unpaid order recorded in portal operations. No payment, customer message, stock reservation, or source-commerce synchronization was performed.':'New lead recorded in portal operations. No customer message or source-commerce synchronization was performed.';
  const receipt={ok:true,requestId:input.requestId,module:key,recordId:id,origin:'manual',storage:'operations',record:snapshot,values,createdAt,createdBy:person,message};
  // Recheck the active source account after preparing the save. The route also
  // authenticates through STAGING; this detects revocation while the request is
  // prepared without inventing an identity or mutating the source database.
  const currentActor=await one(env.READ,"SELECT id,role,is_active FROM users WHERE id=?",[person.id]);
  if(!currentActor?.is_active||currentActor.role!==person.role)issue('Your account access changed. Sign in again before creating records.',403,'MANUAL_ACCESS_CHANGED');
  const creationEvent=eventStatement(env,person,'manual_record_created',key,id,'recorded',JSON.stringify({origin:'manual',storage:'operations',requestId:input.requestId,reference,assignedTo:values.assignedTo}));
  const statements=[db.prepare('INSERT INTO ops_manual_records(id,module,request_id,actor_id,actor_name,actor_role,payload_hash,record_json,items_json,receipt_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,key,input.requestId,person.id,person.name,person.role,payloadHash,JSON.stringify(record),JSON.stringify(items),JSON.stringify(receipt),createdAt,createdAt),
   db.prepare('INSERT INTO record_state(module,record_id,status,assigned_to,assigned_name,updated_by,updated_at) VALUES(?,?,?,?,?,?,?)').bind(key,id,'unreviewed',values.assignedTo,assignedName,person.id,createdAt),creationEvent.statement];
  try{
   const result=await db.batch(statements);if(!Array.isArray(result)||result.length!==3||result.some(item=>item?.success===false))throw Error('Manual save acknowledgment unavailable');
   return receipt;
  }catch(error){
   let recovered;try{recovered=await one(db,'SELECT r.* FROM ops_manual_records r WHERE r.request_id=?',[input.requestId]);}catch{issue('The save acknowledgment could not be verified. Keep this exact request and check or retry it.',503,'MANUAL_SAVE_UNCERTAIN');}
   if(recovered)return replay(env,user,recovered,payloadHash);
   issue('The manual record save was not confirmed. Check or retry the same request UUID and exact fields.',503,'MANUAL_SAVE_UNCERTAIN');
  }
 }catch(error){storage(error);}
}

/** Manual workflow changes additionally recheck current assignment in their
 * atomic write, so a concurrent manager reassignment cannot be overwritten. */
export async function applyManualAction(env,user,key,id,input){
 const person=actor(user,key);
 try{
  const db=database(env),record=await rawRecord(env,user,key,id);if(!record)issue('Manual record not found or no longer assigned to you.',404,'MANUAL_NOT_FOUND');
  const prior=await one(db,'SELECT * FROM record_state WHERE module=? AND record_id=?',[key,id]);if(!prior)issue('Manual assignment storage needs a review.',503,'MANUAL_STORAGE_INVALID');
  let status=prior.status,assignedTo=prior.assigned_to,assignedName=prior.assigned_name,action,outcome,detail;
  if(input.action==='add_note'){detail=text(input.note??input.content,4000,'note',1);action='note_added';outcome='recorded';}
  else if(input.action==='set_status'){
   if(!OUTCOMES.includes(input.status))issue('Choose a valid workflow outcome.');if(input.status===prior.status)return {ok:true,unchanged:true};
   status=input.status;action='workflow_status_changed';outcome=status;detail=`Workflow outcome: ${prior.status} → ${status}. Manual business status remains new; no payment or source commerce action was performed.`;
   if(input.note)detail+=' '+text(input.note,2000,'note');
  }else if(input.action==='assign'){
   assignedTo=text(input.assignedTo??input.assigned_to,200,'staff assignment');
   if(rank(user)<3&&assignedTo!==user.id)issue('Only a manager can reassign or unassign this manual record.',403,'MANUAL_ASSIGNMENT_FORBIDDEN');
   if(assignedTo){const target=await one(env.READ,"SELECT id,name,role,is_active FROM users WHERE id=? AND role IN ('sales','staff','manager','admin')",[assignedTo]);if(!target?.is_active||!STAFF_ROLES.includes(target.role))issue('Choose an active staff account.');assignedName=target.name;}else assignedName='';
   action='assignment_changed';outcome=assignedTo?'assigned':'unassigned';detail=assignedTo?`Manual record assigned to ${assignedName}.`:'Manual record assignment removed.';
  }else issue('Unsupported manual-record workflow action.');
  const eventId=crypto.randomUUID(),time=new Date().toISOString();let guard,guardParams,change;
  if(input.action==='add_note'){
   guard="EXISTS(SELECT 1 FROM record_state WHERE module=? AND record_id=? AND (?=1 OR assigned_to=?))";guardParams=[key,id,rank(user)>=3?1:0,user.id];
  }else{
   change=db.prepare('UPDATE record_state SET status=?,assigned_to=?,assigned_name=?,updated_by=?,updated_at=? WHERE module=? AND record_id=? AND status=? AND assigned_to=? AND updated_at=? AND (?=1 OR assigned_to=?)').bind(status,assignedTo,assignedName,person.id,time,key,id,prior.status,prior.assigned_to,prior.updated_at,rank(user)>=3?1:0,user.id);
   guard='changes()=1';guardParams=[];
  }
  const audit=db.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail) VALUES(?,?,?,?,?,?,CASE WHEN ${guard} THEN ? ELSE NULL END,?,?)`).bind(eventId,person.id,person.name,person.role,action,key,...guardParams,id,outcome,detail);
  try{await db.batch([...(change?[change]:[]),audit]);}
  catch(error){if(/events\.record_id/i.test(String(error?.message||'')))issue('This manual record changed while you were working. Reload its current assignment and outcome.',409,'MANUAL_STALE');throw error;}
  return {ok:true,eventId};
 }catch(error){storage(error);}
}
