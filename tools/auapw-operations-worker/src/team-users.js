// Create-only account provisioning for the existing staging sign-in system.
// IDENTITY is an explicit alias of that system's D1 database. No existing user,
// password, role, session, setting, or business row is updated by this module.
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SETUP_URL = 'https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/security';
const SIGN_IN_URL = 'https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/login';
const RECEIPT_FIELDS = 'request_id,actor_id,actor_name,payload_hash,user_id,name,email,role,receipt_json,created_at';
const COMMON_PASSWORDS = new Set(['password','password1','password123','passw0rd','p@ssw0rd','letmein','welcome','welcome1','admin','admin123','administrator','qwertyuiop','123456789012','supersecret123','changeme123','iloveyou123','abc123456789','1qaz2wsx3edc']);
export const USER_ROLES = Object.freeze([
 {value:'sales',label:'Sales',description:'Sales and customer service workspaces.'},
 {value:'staff',label:'Staff',description:'Sales, support, inventory, suppliers and returns.'},
 {value:'manager',label:'Manager',description:'Operational management, reports, CRM and refunds.'},
 {value:'admin',label:'Administrator',description:'All portal workspaces, settings and team-account creation.'},
]);
const LIMITS = Object.freeze({nameMin:2,nameMax:120,emailMax:254,passwordMin:12,passwordMax:200});

function issue(message,status=400,code='INVALID_USER_REQUEST') {
 const error = new Error(message); error.status=status; error.code=code; error.userCreation=true; throw error;
}
function requireAdmin(actor) {
 if(!actor||typeof actor.id!=='string'||!actor.id||actor.id.length>200)issue('Sign in as an administrator to manage team accounts.',401,'UNAUTHORIZED');
 if(actor.role!=='admin'||actor.is_active===false||actor.is_active===0)issue('Only administrators can create team accounts.',403,'FORBIDDEN');
 return actor;
}
function database(env) {
 if(typeof env?.IDENTITY?.prepare!=='function'||typeof env.IDENTITY.batch!=='function')issue('Team account storage is not connected. Ask an administrator to check Settings.',503,'USER_STORAGE_UNAVAILABLE');
 return env.IDENTITY;
}
function safeStorageError(error) {
 if(error?.userCreation)throw error;
 issue('Team account storage could not be verified. No account creation is confirmed.',503,'USER_STORAGE_UNAVAILABLE');
}
function requestId(value) {
 if(typeof value!=='string'||!UUID.test(value))issue('Use a valid account creation request ID.');
 return value.toLowerCase();
}
function publicInput(input) {
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['requestId','name','email','role','password'].includes(key)))issue('The user form contains unsupported fields.');
 const id=requestId(input.requestId);
 if(typeof input.name!=='string'||typeof input.email!=='string')issue('Enter a name and a valid work email.');
 const name=input.name.trim(),email=input.email.trim().toLowerCase();
 if(name.length<2||name.length>120||/[\u0000-\u001f\u007f]/.test(name))issue('Enter a name between 2 and 120 characters.');
 if(email.length>254||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||/[\u0000-\u001f\u007f]/.test(email)||email==='break-glass@local')issue('Enter a valid work email address.');
 if(!USER_ROLES.some(role=>role.value===input.role))issue('Choose Sales, Staff, Manager or Administrator.');
 return {requestId:id,name,email,role:input.role};
}
export function validateTemporaryPassword(password,email) {
 if(typeof password!=='string'||password.length<12||password.length>200)issue('Use a temporary password between 12 and 200 characters.',400,'USER_PASSWORD_INVALID');
 const lower=password.toLowerCase(),local=String(email).split('@')[0].toLowerCase();
 if(COMMON_PASSWORDS.has(lower)||/(.)\1{3,}/.test(password)||(local.length>=3&&lower.includes(local))||['auapw','password','admin','qwerty','letmein'].some(word=>lower.includes(word)))issue('Choose a stronger temporary password without company names, common phrases, your email name or four repeated characters.',400,'USER_PASSWORD_INVALID');
 const classes=[/[a-z]/,/[A-Z]/,/[0-9]/,/[^A-Za-z0-9]/].filter(pattern=>pattern.test(password)).length;
 if(classes<2)issue('Use at least two character types in the temporary password: uppercase, lowercase, numbers or symbols.',400,'USER_PASSWORD_INVALID');
}
const hex = bytes => Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
export async function hashTemporaryPassword(password) {
 // Matches the deployed authentication service's current KDF setting. The
 // verifier reads the iteration count embedded in this versioned hash.
 const rounds=20000,salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const derived=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:rounds},key,256));
 return `pbkdf2v2$${rounds}$${hex(salt)}$${hex(derived)}`;
}
async function publicHash(values) {
 return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({name:values.name,email:values.email,role:values.role})))));
}
async function rowFor(db,id) {
 return db.prepare(`SELECT ${RECEIPT_FIELDS} FROM portal_user_creation_requests WHERE request_id=?`).bind(id).first();
}
function receiptFrom(row,actor,expectedHash) {
 if(!row)return null;
 if(row.actor_id!==actor.id)issue('Account creation request not found.',404,'USER_REQUEST_NOT_FOUND');
 if(expectedHash&&row.payload_hash!==expectedHash)issue('This request ID was already used for different account details. Start a new form.',409,'USER_REQUEST_CONFLICT');
 let receipt;try{receipt=JSON.parse(row.receipt_json);}catch{issue('The saved account receipt needs an administrator review.',503,'USER_STORAGE_INVALID');}
 if(receipt?.ok!==true||receipt.requestId!==row.request_id||receipt.user?.id!==row.user_id||receipt.user.name!==row.name||receipt.user.email!==row.email||receipt.user.role!==row.role||!USER_ROLES.some(role=>role.value===receipt.user.role)||receipt.security?.mustChangePassword!==true)issue('The saved account receipt needs an administrator review.',503,'USER_STORAGE_INVALID');
 // Build a safe response from allowlisted fields even if stored JSON is damaged.
 return {ok:true,requestId:row.request_id,user:{id:row.user_id,name:row.name,email:row.email,role:row.role,is_active:1},createdAt:row.created_at,
  security:{mustChangePassword:true,mustEnrolTotp:receipt.security.mustEnrolTotp===true,setupUrl:SETUP_URL,signInUrl:SIGN_IN_URL},
  duplicate:true,credentialsChanged:false,message:'This user was already created. The password from the original submission is unchanged. Complete the required first sign-in setup before using the operations portal.'};
}
export async function getUserCreationReceipt(env,actor,id) {
 requireAdmin(actor);id=requestId(id);
 try{return receiptFrom(await rowFor(database(env),id),actor);}catch(error){safeStorageError(error);}
}
export async function userManagementMeta(env,actor) {
 const permitted=actor?.role==='admin'&&Boolean(actor.id)&&actor.is_active!==false&&actor.is_active!==0;
 const result={canCreate:false,storageReady:false,roles:USER_ROLES,limits:LIMITS,security:{mustChangePassword:true,authenticatorPolicy:'existing_sign_in_policy',setupUrl:SETUP_URL,signInUrl:SIGN_IN_URL}};
 if(!permitted)return result;
 try{
  const db=database(env);
  const queries=[
   'SELECT id,email,name,role,is_active,password_hash,must_change_password,password_changed_at,totp_enabled,phone,phone_verified_at FROM users LIMIT 0',
   'SELECT id,user_id,user_name,action,entity,entity_id,detail FROM audit_log LIMIT 0',
   'SELECT key,value FROM settings LIMIT 0',
   `SELECT ${RECEIPT_FIELDS} FROM portal_user_creation_requests LIMIT 0`,
  ];
  await Promise.all(queries.map(sql=>db.prepare(sql).all()));
  return {...result,canCreate:true,storageReady:true};
 }catch{return {...result,notice:'Manual user creation is unavailable until its identity connection and receipt schema are ready.'};}
}
async function revalidate(actor,verifySession) {
 if(typeof verifySession!=='function')issue('The current administrator could not be revalidated. Sign in again.',401,'UNAUTHORIZED');
 let current;try{current=await verifySession();}catch{issue('Your administrator session could not be verified. Sign in again.',401,'UNAUTHORIZED');}
 requireAdmin(current);
 if(current.id!==actor.id||current.email!==actor.email)issue('The signed-in administrator changed. Start a new user form.',403,'USER_ACTOR_CHANGED');
 return current;
}
function actorGuard(actor) {
 // Shared-key sessions are revalidated by the existing authentication service;
 // their synthetic account is intentionally absent from the users table.
 return actor.email==='break-glass@local'?{sql:'1=1',params:[]}:{
  sql:"EXISTS (SELECT 1 FROM users AS actor WHERE actor.id=? AND actor.role='admin' AND actor.is_active=1 AND COALESCE(actor.must_change_password,0)=0)",params:[actor.id],
 };
}
export async function createTeamUser(env,actor,input,{verifySession}={}) {
 requireAdmin(actor);const values=publicInput(input),payloadHash=await publicHash(values),db=database(env);
 let existing;
 try{existing=await rowFor(db,values.requestId);}catch(error){safeStorageError(error);}
 if(existing){await revalidate(actor,verifySession);return receiptFrom(existing,actor,payloadHash);}
 validateTemporaryPassword(input.password,values.email);
 // Avoid expensive credential work for an already registered email. The same
 // normalized check is repeated inside the transaction for race safety.
 try{
  const collision=await db.prepare('SELECT id FROM users WHERE lower(trim(email))=? LIMIT 1').bind(values.email).first();
  if(collision)issue('An account already uses this email. Open Team & users to review it; no existing account or password was changed.',409,'USER_EMAIL_EXISTS');
 }catch(error){safeStorageError(error);}
 const passwordHash=await hashTemporaryPassword(input.password);
 const current=await revalidate(actor,verifySession),guard=actorGuard(current);
 let needsTotp=false;
 try{needsTotp=values.role==='sales'&&(await db.prepare("SELECT value FROM settings WHERE key='require_2fa_sales'").first())?.value==='1';}catch(error){safeStorageError(error);}
 const id=crypto.randomUUID(),createdAt=new Date().toISOString(),sourceTime=createdAt.replace('T',' ').slice(0,19),auditId=crypto.randomUUID();
 const receipt={ok:true,requestId:values.requestId,user:{id,name:values.name,email:values.email,role:values.role,is_active:1},createdAt,
  security:{mustChangePassword:true,mustEnrolTotp:needsTotp,setupUrl:SETUP_URL,signInUrl:SIGN_IN_URL},duplicate:false,credentialsChanged:false,
  message:'User created. Share the temporary password securely. The user must sign in to change it and complete any required authenticator setup. No invitation email was sent.'};
 const statements=[
  db.prepare(`INSERT INTO users (id,email,password_hash,name,phone,role,password_changed_at,phone_verified_at,is_active,must_change_password,totp_enabled)
   SELECT ?,?,?,?,?,?,?,NULL,1,1,0
   WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(trim(email))=?)
    AND NOT EXISTS (SELECT 1 FROM portal_user_creation_requests WHERE request_id=?) AND ${guard.sql}`)
   .bind(id,values.email,passwordHash,values.name,'',values.role,sourceTime,values.email,values.requestId,...guard.params),
  db.prepare("INSERT INTO audit_log (id,user_id,user_name,action,entity,entity_id,detail) SELECT ?,?,?,'create','user',?,? FROM users WHERE id=? AND changes()=1")
   .bind(auditId,current.id,String(current.name||current.email||'Administrator').slice(0,200),id,`${values.email} ${values.role}`,id),
  db.prepare('INSERT INTO portal_user_creation_requests (request_id,actor_id,actor_name,payload_hash,user_id,name,email,role,receipt_json,created_at) SELECT ?,?,?,?,?,?,?,?,?,? FROM users WHERE id=? AND changes()=1')
   .bind(values.requestId,current.id,String(current.name||current.email||'Administrator').slice(0,200),payloadHash,id,values.name,values.email,values.role,JSON.stringify(receipt),createdAt,id),
 ];
 let result;
 try{result=await db.batch(statements);}catch(error){
  // A transport failure can follow a committed transaction. Recover its exact
  // actor-bound receipt; never repeat a credential write to guess the outcome.
  try{const saved=await rowFor(db,values.requestId);if(saved)return receiptFrom(saved,current,payloadHash);}catch(recovery){if(recovery?.userCreation)throw recovery;}
  if(/no such (?:table|column)|has no column named/i.test(String(error?.message||'')))safeStorageError(error);
  issue('The account creation response was interrupted. Check creation status before trying again; no password update will be repeated.',503,'USER_SAVE_UNCERTAIN');
 }
 if(!Array.isArray(result)||result.length!==3||result.some(row=>row?.success===false))issue('The account creation result could not be confirmed. Check creation status.',503,'USER_SAVE_UNCERTAIN');
 if(result.every(row=>Number(row.meta?.changes)===1))return receipt;
 try{
  const saved=await rowFor(db,values.requestId);if(saved)return receiptFrom(saved,current,payloadHash);
  const collision=await db.prepare('SELECT id FROM users WHERE lower(trim(email))=? LIMIT 1').bind(values.email).first();
  if(collision)issue('An account already uses this email. No existing account or password was changed.',409,'USER_EMAIL_EXISTS');
 }catch(error){safeStorageError(error);}
 issue('Your administrator access changed before the user could be created. Sign in again.',403,'USER_AUTH_CHANGED');
}
