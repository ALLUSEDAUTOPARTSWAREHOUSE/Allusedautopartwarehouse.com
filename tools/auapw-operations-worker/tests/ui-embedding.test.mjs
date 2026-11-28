import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {UI_HTML} from '../src/ui.js';

const assets=['knowledge-ui.js','reviews-ui.js','users-ui.js','chat-ui.js','chat-ui.css','dashboard-ui.js','dashboard-ui.css','availability-ui.js','availability-ui.css','crm-ui.js','crm-ui.css','collaboration-ui.js','collaboration-ui.css'];
const script=UI_HTML.match(/<script nonce="__CSP_NONCE__">([\s\S]*?)<\/script>/)?.[1];
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

test('built portal embeds every workspace asset byte-for-byte, including JavaScript replacement metacharacters',()=>{
  assert.ok(script,'The built portal must contain its nonce-bearing executable script.');
  for(const name of assets){const original=read(name);assert.ok(UI_HTML.includes(original),name+' must be embedded without string-replacement expansion.');assert.equal(UI_HTML.indexOf(original),UI_HTML.lastIndexOf(original),name+' must be embedded once.');}
  const dashboard=read('dashboard-ui.js');assert.ok(dashboard.includes("'$'"),'Real currency code exercises the $\' replacement metacharacter.');
  const integer=script.match(/function dashInteger\([^\n]+/)[0],money=script.match(/function dashMoney\(value,signed=false\)\{[\s\S]*?\n\}/)[0];
  const format=new Function(integer+'\n'+money+'\nreturn dashMoney;')();
  assert.equal(format(10001),'$100.01');assert.equal(format(Number.MAX_SAFE_INTEGER),'$90,071,992,547,409.91');
  assert.doesNotMatch(UI_HTML,/__(?:KNOWLEDGE|REVIEWS|USERS|CHAT|DASHBOARD|AVAILABILITY|CRM|COLLABORATION)_UI_(?:CODE|STYLES)__/);
  assert.doesNotThrow(()=>new Function(script));
});

test('release manifest includes the actual source inputs used by the embedded workspaces',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../dist/manifest.json',import.meta.url),'utf8'));
  const names=new Set(manifest.sourceInputs.map(item=>item.file));
  for(const name of assets)assert.ok(names.has('src/'+name),'Missing release source input: '+name);
});

function shell(){
  const nodes=new Map(),listeners=new Map(),delegations=[];
  const node=key=>{if(!nodes.has(key))nodes.set(key,{innerHTML:'',textContent:'',value:'',children:[],dataset:{},style:{},isConnected:true,
    classList:{add(){},remove(){},toggle(){}},setAttribute(){},removeAttribute(){},addEventListener(){},removeEventListener(){},focus(){},closest:()=>null,contains:()=>true,querySelector:()=>null,querySelectorAll:()=>[]});return nodes.get(key);};
  const context=vm.createContext({console,URL,URLSearchParams,Intl,Date,Map,Set,crypto:{randomUUID},setTimeout,clearTimeout,setInterval,clearInterval,
    document:{querySelector:node,querySelectorAll:()=>[],body:{style:{}},documentElement:{dataset:{}},activeElement:null,hidden:false,
      addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);},removeEventListener(){}},
    window:{addEventListener(){},removeEventListener(){}},location:{hash:'#/admin/dashboard'},history:{pushState(){}},navigator:{clipboard:{writeText:async()=>{}}},
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},CSS:{escape:String},
    fetch:async()=>({ok:false,status:401,json:async()=>({error:'Fixture requires sign-in.'})}),
  });
  const end=script.lastIndexOf('\napplyMotionPreference();');assert.ok(end>0,'The fixture must stop before application bootstrap, not before workspace definitions.');
  vm.runInContext(script.slice(0,end)+'\nglobalThis.shell={S,CRM,AV,DASH_COST,CHAT,COLLAB,TEAM_PRESENCE,normalizeRoute,routeHref,buildNav,closeModal,showAuth,navigate,renderRecords,renderRecordDrawer,'
    +'setApi(fn){api=fn;},setCrmHandler(fn){handleCrmRecordAction=fn;},setCostHandler(fn){openOrderCosts=fn;},setCollaborationHandler(fn){handleCollaborationRecordAction=fn;}};})();',context);
  const ui=context.shell;ui.S.user={id:'fixture-staff',email:'fixture@example.invalid',role:'staff',name:'Fixture Staff'};ui.S.meta={modules:[{key:'leads',label:'Leads',columns:[]},{key:'orders',label:'Orders',columns:[]}],teams:[],crm:{canRead:true},chat:{canRead:true,contextModules:['leads','orders']},collaboration:{canRead:true,canManageDepartments:false},workRouting:{canViewTeamPresence:false},knowledge:{},reviews:{},identityMode:'individual account'};
  ui.setCrmHandler(async(...values)=>delegations.push(['crm',...values]));ui.setCostHandler(async(...values)=>delegations.push(['cost',...values]));
  return {ui,node,listeners,delegations};
}

test('compiled shell exposes the new public routes and role-approved navigation',()=>{
  const {ui,node}=shell();
  assert.equal(ui.normalizeRoute('#/admin/my-crm?status=open'),'crm/home?status=open');assert.equal(ui.normalizeRoute('#/admin/communications'),'crm/settings');assert.equal(ui.routeHref('crm/home'),'#/admin/my-crm');assert.equal(ui.routeHref('crm/settings'),'#/admin/communications');assert.equal(ui.routeHref('assistant/chat?mode=email'),'#/admin/assistant?mode=email');
  assert.equal(ui.normalizeRoute('#/admin/handoffs?department=buying'),'collaboration/queues?department=buying');assert.equal(ui.normalizeRoute('#/admin/departments/settings'),'collaboration/settings');assert.equal(ui.normalizeRoute('#/admin/departments'),'departments');assert.equal(ui.normalizeRoute('#/admin/departments/sales'),'ai/sales');assert.equal(ui.routeHref('collaboration/queues'),'#/admin/handoffs');assert.equal(ui.routeHref('collaboration/settings'),'#/admin/departments/settings');
  ui.buildNav();assert.match(node('#primary-nav').innerHTML,/My CRM/);assert.match(node('#primary-nav').innerHTML,/AUAPW Assistant/);assert.match(node('#primary-nav').innerHTML,/Buying &amp; Support/);assert.match(node('#admin-nav').innerHTML,/Calls &amp; email/);assert.doesNotMatch(node('#admin-nav').innerHTML,/Department routing/);
  ui.S.user.role='admin';ui.S.meta.collaboration.canManageDepartments=true;ui.buildNav();assert.match(node('#admin-nav').innerHTML,/Department routing/);
});

test('compiled document delegation invokes each collaboration, CRM or order-cost action exactly once',async()=>{
  const {ui,listeners,delegations}=shell();ui.setCollaborationHandler(async(...values)=>delegations.push(['collaboration',...values]));
  const crm={dataset:{crmAction:'email',crmModule:'orders',crmId:'fixture-order'}},cost={dataset:{orderId:'fixture-order'}},collaboration={dataset:{collaborationModule:'orders',collaborationId:'fixture-order'}};
  for(const target of [{closest:selector=>selector==='[data-collaboration-record]'?collaboration:null},{closest:selector=>selector==='[data-crm-action]'?crm:null},{closest:selector=>selector==='[data-action="order-costs"]'?cost:null}])for(const listener of listeners.get('click')||[])await listener({target,preventDefault(){}});
  assert.deepEqual(delegations,[['collaboration','orders','fixture-order'],['crm','email','orders','fixture-order'],['cost','fixture-order']]);
});

test('compiled modal close cancels private modal callbacks while keeping the CRM page usable; sign-out clears every workspace',()=>{
  const {ui,node}=shell(),page={fixture:true};ui.CRM.view=page;ui.CRM.modal={fixture:true};ui.COLLAB.view=page;ui.COLLAB.modal={fixture:true};ui.DASH_COST.view={fixture:true};
  ui.closeModal();assert.equal(ui.CRM.view,page);assert.equal(ui.CRM.modal,null);assert.equal(ui.COLLAB.view,page);assert.equal(ui.COLLAB.modal,null);assert.equal(ui.DASH_COST.view,null);assert.equal(node('#modal-host').innerHTML,'');
  ui.CRM.settingsDraft={signature:'Private signature'};ui.CRM.pending.set('fixture',{private:true});ui.AV.state={available:true};ui.TEAM_PRESENCE.state={private:true};ui.CHAT.work.set('fixture',{draft:'Private chat'});ui.COLLAB.pending.set('fixture',{body:'Private comment'});ui.COLLAB.drafts.set('fixture',{note:'Private handoff'});ui.DASH_COST.orders.set('fixture',{private:true});
  ui.showAuth();assert.equal(ui.S.user,null);assert.equal(ui.CRM.settingsDraft,null);assert.equal(ui.CRM.pending.size,0);assert.equal(ui.AV.state,null);assert.equal(ui.TEAM_PRESENCE.state,null);assert.equal(ui.CHAT.work.size,0);assert.equal(ui.COLLAB.pending.size,0);assert.equal(ui.COLLAB.drafts.size,0);assert.equal(ui.DASH_COST.orders.size,0);assert.equal(node('#page').innerHTML,'');
});

test('compiled navigation closes the visible modal and independently cancels page and modal state',async()=>{
  const {ui,node}=shell(),calls=[];ui.setApi(async path=>{calls.push(path);return {ok:true,rows:[],total:0,page:1,pageSize:25,departments:['buying','support']};});
  ui.CRM.view={fixture:true};ui.CRM.modal={fixture:true};ui.COLLAB.view={fixture:true};ui.COLLAB.modal={fixture:true};ui.TEAM_PRESENCE.state={private:true};node('#modal-host').innerHTML='<div>Open modal</div>';
  await ui.navigate('admin/handoffs?department=buying');assert.equal(node('#modal-host').innerHTML,'');assert.equal(ui.CRM.view,null);assert.equal(ui.CRM.modal,null);assert.equal(ui.COLLAB.modal,null);assert.equal(ui.TEAM_PRESENCE.state,null);assert.equal(ui.COLLAB.view.name,'queues');assert.equal(ui.COLLAB.view.department,'buying');assert.match(node('#page').innerHTML,/Buying &amp; Support/);assert.deepEqual(calls,['/api/collaboration/queues?department=buying&status=queued&page=1']);
});

test('compiled users list loads administrator presence concurrently and keeps unavailable presence distinct from an empty directory',async()=>{
  const {ui,node}=shell(),calls=[];ui.S.user.role='admin';ui.S.meta.modules.push({key:'users',label:'Team & users',columns:[{key:'id',label:'User ID'},{key:'name',label:'Name'}]});ui.S.meta.workRouting.canViewTeamPresence=true;
  const staff={id:'fixture-staff',name:'Fixture Staff',email:'fixture@example.invalid',role:'staff',online:true,lastSeenAt:'2026-11-28T22:00:00Z',lastOpenedAt:null,lastEditedAt:null,viewCount:2};
  ui.setApi(async path=>{calls.push(path);return path==='/api/work/team-presence'?{ok:true,storageReady:true,leaseSeconds:300,heartbeatSeconds:60,staff:[staff]}:{rows:[staff],total:1};});await ui.renderRecords('users',ui.S.request);assert.ok(calls.includes('/api/work/team-presence'));assert.match(node('#page').innerHTML,/Who is online/);assert.match(node('#team-presence-content').innerHTML,/1 online at last refresh/);assert.match(node('#page').innerHTML,/data-open-module="users"/);
  ui.setApi(async path=>{if(path==='/api/work/team-presence')throw new Error('Presence unavailable');return {rows:[staff],total:1};});await ui.renderRecords('users',ui.S.request);assert.match(node('#team-presence-content').innerHTML,/could not be verified/);assert.doesNotMatch(node('#team-presence-content').innerHTML,/1 online|Offline/);assert.match(node('#page').innerHTML,/Fixture Staff/);
  calls.length=0;ui.S.meta.workRouting.canViewTeamPresence=false;ui.setApi(async path=>{calls.push(path);return {rows:[staff],total:1};});await ui.renderRecords('users',ui.S.request);assert.equal(calls.length,1);assert.doesNotMatch(node('#page').innerHTML,/Who is online/);
});

test('compiled record drawer exposes exact contextual assistant and collaboration actions',()=>{
  const {ui,node}=shell();ui.S.drawer={type:'record',module:'orders',id:'order/fixture&one',tab:'overview',data:{record:{id:'order/fixture&one',customer_name:'Fixture Customer',workflow_assigned_to:ui.S.user.id},activity:[],aiJobs:[]}};
  ui.renderRecordDrawer();const html=node('#drawer-host').innerHTML;assert.match(html,/data-collaboration-record="true" data-collaboration-module="orders" data-collaboration-id="order\/fixture&amp;one"/);assert.match(html,/assistant\/chat\?module=orders&amp;recordId=order%2Ffixture%26one/);assert.match(html,/Ask about this order/);
});
