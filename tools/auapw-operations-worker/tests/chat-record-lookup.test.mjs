import test from 'node:test';
import assert from 'node:assert/strict';
import {searchChatRecords} from '../src/chat.js';
const sales={id:'sales-1',role:'sales',email:'sales@example.invalid',is_active:1};
const order={id:'o-1',order_number:'ORDER-100',status:'shipped',payment_status:'paid',workflow_status:'confirmed',customer_name:'PRIVATE_NAME',email:'private@example.invalid',phone:'1234567890'};
function fixture(user=sales){
 const calls=[];const deps={verifySession:async()=>user,list:async(env,actor,module,params,options)=>{calls.push({actor,module,params:Object.fromEntries(params),options});return {rows:[{id:'o-1'},{id:'denied'}],total:6,totalsComplete:true};},read:async(env,actor,module,id)=>{if(id==='denied')throw Object.assign(new Error('Forbidden'),{status:403});return order;},check:async()=>{}};
 return {calls,deps};
}
test('lookup scopes sales to assigned records, bounds results and excludes customer fields',async()=>{
 const f=fixture();const result=await searchChatRecords({},sales,{module:'orders',query:'ORDER-100'},f.deps);
 assert.equal(f.calls[0].params.scope,'mine');assert.equal(f.calls[0].params.pageSize,'5');assert.equal(f.calls[0].options.insights,false);
 assert.equal(result.records.length,1);assert.equal(result.records[0].status,'shipped');assert.equal(result.records[0].paymentStatus,'paid');assert.equal(result.hasMore,true);
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE_NAME|private@example|1234567890|denied/);
});
test('manager and admin can search all accessible records; scope cannot be supplied by the caller',async()=>{
 for(const role of ['manager','admin']){const user={...sales,role},f=fixture(user);await searchChatRecords({},user,{module:'orders',query:'ORDER-100'},f.deps);assert.equal(f.calls[0].params.scope,'all');}
 const f=fixture();for(const input of [{module:'orders',query:'x'},{module:'users',query:'valid'},{module:'orders',query:'valid',scope:'all'}])await assert.rejects(searchChatRecords({},sales,input,f.deps),error=>error.status===400);assert.equal(f.calls.length,0);
});
test('staff can look up an exact department handoff ID with existing collaboration permission',async()=>{
 const user={...sales,role:'staff'},f=fixture(user);f.deps.list=async()=>({rows:[],total:0,totalsComplete:true});const result=await searchChatRecords({},user,{module:'orders',query:'o-1'},f.deps);assert.equal(result.records[0].id,'o-1');
});
test('changed sessions or revoked assignments fail closed',async()=>{
 const f=fixture();let checks=0;f.deps.verifySession=async()=>++checks===1?sales:{...sales,role:'admin'};
 await assert.rejects(searchChatRecords({},sales,{module:'orders',query:'ORDER-100'},f.deps),error=>error.code==='CHAT_SESSION_CHANGED');
 const g=fixture();g.deps.check=async()=>{throw Object.assign(new Error('Assignment changed'),{status:403});};
 await assert.rejects(searchChatRecords({},sales,{module:'orders',query:'ORDER-100'},g.deps),error=>error.status===403);
});
test('missing manual storage is reported rather than silently treated as complete',async()=>{
 const f=fixture();f.deps.list=async()=>({rows:[],total:0,totalsComplete:false});const result=await searchChatRecords({},sales,{module:'orders',query:'ORDER-100'},f.deps);assert.equal(result.totalsComplete,false);assert.deepEqual(result.records,[]);
});
