import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {getReviewsWorkspace,getReviewConfiguration,getPublicReviewLinks,mutateReviews,reviewsMeta,pruneReviewCache} from '../src/reviews.js';
import {parseReviewConfig,blankReviewConfig,officialReviewUrl,fetchGoogleReviews,fetchTrustpilotReviews} from '../src/reviews-providers.js';

const admin={id:'admin-1',name:'Fixture administrator',email:'admin@example.invalid',role:'admin'},sales={id:'sales-1',name:'Fixture sales',email:'sales@example.invalid',role:'sales'};
const TIME='2026-11-28T12:00:00.000Z',PLACE='ChIJ_fixture_exact_place',UNIT='6a6515f5c4451f46c7e92bca';
const options=fetcher=>({now:()=>new Date(TIME),fetcher:fetcher||(()=>{throw Error('Unexpected external call');})});
const json=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
const googleValues=()=>({...blankReviewConfig(),listingUrl:'https://www.google.com/maps/place/AUAPW',reviewUrl:'https://search.google.com/local/writereview?placeid='+PLACE,placeId:PLACE,listingConfirmed:true,apiEnabled:true});
const trustValues=()=>({...blankReviewConfig(),listingUrl:'https://www.trustpilot.com/review/auapw.com',reviewUrl:'https://www.trustpilot.com/evaluate/auapw.com',businessUnitId:UNIT,listingConfirmed:true,apiEnabled:true});
const googleRaw=()=>({id:PLACE,displayName:{text:'Provider business name'},rating:4.2,userRatingCount:11,googleMapsUri:'https://www.google.com/maps/place/AUAPW',reviews:[{name:`places/${PLACE}/reviews/review-public-id`,rating:2,text:{text:'EXACT GOOGLE REVIEW TEXT\r\n  original spacing',languageCode:'en'},originalText:{text:'EXACT GOOGLE ORIGINAL TEXT',languageCode:'fr'},authorAttribution:{displayName:'Public reviewer',uri:'https://www.google.com/maps/contrib/123/reviews',photoUri:'https://lh3.googleusercontent.com/a-/public-avatar'},publishTime:'2026-11-20T10:00:00Z',googleMapsUri:'https://www.google.com/maps/reviews/data=!4m6',visitDate:{year:2026,month:10}}],attributions:[{provider:'Example attribution provider',providerUri:'https://attribution.example.com/terms'}]});
const trustDetails=()=>({id:UNIT,name:{identifying:'auapw.com'},displayName:'AUAPW LLC',score:{trustScore:3.4},numberOfReviews:{total:8}});
const trustRaw=()=>({reviews:[{id:'aaaaaaaaaaaaaaaaaaaaaaaa',stars:2,title:'Public source title',text:'EXACT TRUSTPILOT REVIEW TEXT\r\nComplete review',language:'en',createdAt:'2026-11-21T10:00:00Z',consumer:{id:'bbbbbbbbbbbbbbbbbbbbbbbb',displayName:'Public Trustpilot reviewer',imageUrl:'https://user-images.trustpilot.com/public.png'}}]});
function fixture({schema=true}={}){
  const sql=new DatabaseSync(':memory:');if(schema)sql.exec(readFileSync(new URL('../reviews-schema.sql',import.meta.url),'utf8'));
  const queries=[];let failAudit=false,failFinalize=false,loseCommit=false,beforeBatch=null,lock=Promise.resolve();
  function execute(query,args,kind){queries.push({query,args,kind});if(failAudit&&query.startsWith('INSERT INTO ops_review_events'))throw Error('Audit unavailable');if(failFinalize&&query.startsWith('UPDATE ops_review_runs SET status=?'))throw Error('Completion unavailable');const statement=sql.prepare(query);if(kind==='first')return statement.get(...args)||null;if(kind==='all')return{results:statement.all(...args)};const result=statement.run(...args);return{success:true,meta:{changes:result.changes}};}
  const OPS={prepare(query){function bound(args=[]){return{query,args,bind(...values){return bound(values);},async first(){return execute(query,args,'first');},async all(){return execute(query,args,'all');},async run(){return execute(query,args,'run');}};}return bound();},async batch(statements){const hook=beforeBatch;beforeBatch=null;if(hook)await hook();let unlock;const prior=lock;lock=new Promise(resolve=>{unlock=resolve;});await prior;try{sql.exec('BEGIN');let result;try{result=statements.map(item=>execute(item.query,item.args,'run'));sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}if(loseCommit){loseCommit=false;throw Error('Commit result lost');}return result;}finally{unlock();}}};
  const env={OPS,READ:{prepare(){throw Error('Source database must remain untouched');}}};
  return{sql,env,queries,close:()=>sql.close(),count:table=>sql.prepare(`SELECT count(*) n FROM ${table}`).get().n,setFailAudit(value){failAudit=value;},setFailFinalize(value){failFinalize=value;},setLoseCommit(){loseCommit=true;},setBeforeBatch(fn){beforeBatch=fn;}};
}
async function version(f,provider){return(await getReviewsWorkspace(f.env,admin,{},options())).connections.find(item=>item.provider===provider).version;}
async function configure(f,provider,values,user=admin,id=crypto.randomUUID()){return mutateReviews(f.env,user,{intent:'configure',requestId:id,provider,expectedVersion:await version(f,provider),values},options());}
async function readBody(f,provider){return{intent:'load_reviews',requestId:crypto.randomUUID(),provider,expectedVersion:await version(f,provider)};}
const trustFetcher=calls=>async(target,request)=>{calls.push({target,request});return json(target.includes('/reviews?')?trustRaw():trustDetails());};

test('authentication and live role gates protect configuration; public review reads are scoped nonsecret data',async t=>{
  const f=fixture();t.after(f.close);assert.equal(reviewsMeta(sales).canRead,true);assert.equal(reviewsMeta(sales).canManage,false);assert.equal(reviewsMeta(admin).canManage,true);
  await assert.rejects(getReviewConfiguration(f.env,sales),error=>error.status===403);await assert.rejects(mutateReviews(f.env,null,{}),error=>error.status===401);
  await assert.rejects(configure(f,'google',googleValues(),sales),error=>error.status===403);assert.equal(f.count('ops_review_connections'),0);
  await assert.rejects(getReviewsWorkspace(f.env,{...sales,is_active:0}),error=>error.status===403);
});

test('missing storage is explicit and never claims zero reviews or a connected provider',async()=>{
  const f=fixture({schema:false});try{const report=await getReviewsWorkspace(f.env,admin);assert.equal(report.storageReady,false);assert.deepEqual(report.feeds,[]);assert.ok(report.connections.every(item=>item.lastSuccessAt===null));const publicLinks=await getPublicReviewLinks(f.env);assert.equal(publicLinks.storageReady,false);assert.equal(publicLinks.enabled,false);}finally{f.close();}
});

test('connection validation rejects secret fields, SSRF targets, redirects and mixed provider identities',()=>{
  for(const url of ['http://www.google.com/maps','https://localhost/maps','https://127.0.0.1/maps','https://www.google.com.evil.example/maps','https://www.google.com/url?q=https://evil.example','https://www.google.com/maps?redirect=https://evil.example','https://user:pass@www.google.com/maps'])assert.throws(()=>officialReviewUrl('google',url));
  assert.throws(()=>parseReviewConfig('google',{...googleValues(),apiKey:'NEVER ACCEPT A BROWSER SECRET'}));assert.throws(()=>parseReviewConfig('google',{...googleValues(),placeId:'../../metadata'}));
  assert.throws(()=>parseReviewConfig('google',{...googleValues(),reviewUrl:'https://search.google.com/local/writereview?placeid=OTHER_PLACE'}),/different Place ID/);
  assert.throws(()=>parseReviewConfig('google',{...googleValues(),listingUrl:'https://www.google.com/maps/search/?api=1&query_place_id=OTHER_PLACE'}),/different Place ID/);
  assert.throws(()=>parseReviewConfig('trustpilot',{...trustValues(),reviewUrl:'https://www.trustpilot.com/evaluate/other.example'}));
  assert.throws(()=>parseReviewConfig('trustpilot',{...trustValues(),listingUrl:null,reviewUrl:null}),/official Trustpilot listing/);
  assert.throws(()=>parseReviewConfig('bbb',{...blankReviewConfig(),listingUrl:'https://www.bbb.org/us/tx/irving/profile/used-auto-parts/company-123',listingConfirmed:true,apiEnabled:true}));
  assert.equal(parseReviewConfig('bbb',{...blankReviewConfig(),listingUrl:'https://www.bbb.org/us/tx/irving/profile/used-auto-parts/all-used-auto-parts-warehouse-0875-91356312'}).apiEnabled,false);
});

test('configuration and audit save atomically, require the current version, and replay only the exact owner-bound request',async t=>{
  const f=fixture();t.after(f.close);const body={intent:'configure',requestId:crypto.randomUUID(),provider:'google',expectedVersion:await version(f,'google'),values:googleValues()};
  f.setFailAudit(true);await assert.rejects(mutateReviews(f.env,admin,body,options()),error=>error.status===503);assert.equal(f.count('ops_review_connections'),0);assert.equal(f.count('ops_review_events'),0);f.setFailAudit(false);
  const saved=await mutateReviews(f.env,admin,body,options()),again=await mutateReviews(f.env,admin,body,options());assert.equal(again.duplicate,true);assert.equal(saved.version,again.version);assert.equal(f.count('ops_review_events'),1);
  await assert.rejects(mutateReviews(f.env,{...admin,id:'other'},body,options()),error=>error.status===409);await assert.rejects(mutateReviews(f.env,admin,{...body,values:{...body.values,publicEnabled:true}},options()),error=>error.status===409);
  await assert.rejects(mutateReviews(f.env,admin,{...body,requestId:crypto.randomUUID()},options()),error=>error.code==='REVIEW_CONFIG_STALE');
});

test('lost configuration commit acknowledgment recovers the exact persisted receipt',async t=>{
  const f=fixture();t.after(f.close);f.setLoseCommit();const result=await configure(f,'google',googleValues());assert.equal(result.duplicate,true);assert.equal(f.count('ops_review_connections'),1);assert.equal(f.count('ops_review_events'),1);
});

test('verified source recovery seed is idempotent, public-link-only and never overwrites administrator changes',async t=>{
  const f=fixture();t.after(f.close);const seed=readFileSync(new URL('../reviews-seed.sql',import.meta.url),'utf8');f.sql.exec(seed);f.sql.exec(seed);assert.equal(f.count('ops_review_connections'),1);assert.equal(f.count('ops_review_events'),1);
  const settings=await getReviewConfiguration(f.env,admin,options()),tp=settings.connections.find(item=>item.provider==='trustpilot');assert.equal(tp.values.businessUnitId,UNIT);assert.equal(tp.values.apiEnabled,false);assert.equal(tp.lastSuccessAt,null);assert.equal(settings.history[0].actor_role,'system');assert.equal(settings.history[0].actor_name,'Existing source recovery');
  const links=await getPublicReviewLinks(f.env);assert.equal(links.links[0].reviewUrl,'https://www.trustpilot.com/evaluate/auapw.com');assert.equal(links.links.length,1);assert.equal('rating'in links.links[0],false);
  await configure(f,'trustpilot',{...tp.values,publicEnabled:false});f.sql.exec(seed);assert.equal((await getPublicReviewLinks(f.env)).links.length,0);
});

test('public links require explicit confirmation/enabling and never include credentials or trigger provider reads',async t=>{
  const f=fixture();t.after(f.close);f.env.GOOGLE_PLACES_API_KEY='PRIVATE_SERVER_KEY';await configure(f,'google',googleValues());assert.equal((await getPublicReviewLinks(f.env)).links.length,0);
  await configure(f,'google',{...googleValues(),listingUrl:null,publicEnabled:true});const result=await getPublicReviewLinks(f.env);assert.equal(result.links.length,1);assert.equal(result.links[0].listingUrl,null);assert.ok(result.links[0].reviewUrl);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_SERVER_KEY|placeId|businessUnitId/);assert.equal(f.count('ops_review_runs'),0);
});

test('missing credentials create an honest blocked receipt without any external request',async t=>{
  const f=fixture();t.after(f.close);await configure(f,'google',googleValues());let calls=0;const body=await readBody(f,'google'),result=await mutateReviews(f.env,sales,body,options(()=>{calls++;throw Error('Not allowed');}));assert.equal(result.operation.status,'blocked');assert.equal(result.connection.state,'needs_credentials');assert.equal(result.feed,null);assert.equal(calls,0);assert.equal((await mutateReviews(f.env,sales,body,options())).duplicate,true);assert.equal(f.count('ops_review_runs'),1);
});

test('Google adapter calls only fixed official endpoint with secret header, exact author/source attribution and relevance sample',async()=>{
  const calls=[],raw=googleRaw(),feed=await fetchGoogleReviews({GOOGLE_PLACES_API_KEY:'PRIVATE_GOOGLE_KEY'},googleValues(),{now:new Date(TIME),fetcher:async(target,request)=>{calls.push({target,request});return json(raw);}});
  assert.equal(calls[0].target,'https://places.googleapis.com/v1/places/'+PLACE);assert.equal(calls[0].request.headers['X-Goog-Api-Key'],'PRIVATE_GOOGLE_KEY');assert.equal(calls[0].request.redirect,'error');assert.equal(calls[0].request.method,'GET');assert.doesNotMatch(calls[0].target,/PRIVATE_GOOGLE_KEY/);
  assert.equal(feed.reviews[0].text,raw.reviews[0].text.text);assert.equal(feed.reviews[0].authorUrl,raw.reviews[0].authorAttribution.uri);assert.equal(feed.reviews[0].visitMonth,'2026-10');assert.equal(feed.attributions[0].url,'https://attribution.example.com/terms');assert.equal(feed.storage,'live_only');assert.match(feed.selection,/relevance/);assert.equal(feed.limit,5);
});

test('Google reviews, author details, provider name, ratings and counts are never stored in OPS or replay receipts',async t=>{
  const f=fixture();t.after(f.close);f.env.GOOGLE_PLACES_API_KEY='PRIVATE_GOOGLE_KEY';await configure(f,'google',googleValues());let calls=0;const body=await readBody(f,'google'),opts=options(async()=>{calls++;return json(googleRaw());});
  const result=await mutateReviews(f.env,sales,body,opts);assert.equal(result.operation.status,'completed');assert.equal(result.feed.reviews[0].rating,2);assert.equal(result.connection.lastSuccessAt,TIME);assert.equal(f.count('ops_review_cache'),0);
  const dump=['ops_review_connections','ops_review_events','ops_review_runs'].map(table=>f.sql.prepare(`SELECT * FROM ${table}`).all());assert.doesNotMatch(JSON.stringify(dump),/EXACT GOOGLE|Public reviewer|Provider business name|PRIVATE_GOOGLE_KEY|rating|userRatingCount/);
  const replay=await mutateReviews(f.env,sales,body,opts);assert.equal(replay.duplicate,true);assert.equal(replay.feed,null);assert.equal(calls,1);assert.match(replay.message,/not stored/);
});

test('provider errors and unsafe/incomplete responses never expose secrets or claim success',async t=>{
  const f=fixture();t.after(f.close);f.env.GOOGLE_PLACES_API_KEY='PRIVATE_GOOGLE_KEY';await configure(f,'google',googleValues());
  const result=await mutateReviews(f.env,admin,await readBody(f,'google'),options(async()=>new Response('PRIVATE_GOOGLE_KEY upstream debug',{status:403})));assert.equal(result.operation.status,'failed');assert.equal(result.operation.errorCode,'PROVIDER_ACCESS_DENIED');assert.equal(result.feed,null);assert.equal(result.connection.lastSuccessAt,null);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_GOOGLE_KEY|upstream debug/);
  for(const alter of [raw=>({...raw,id:'different'}),raw=>({...raw,reviews:Array(6).fill(raw.reviews[0])}),raw=>({...raw,reviews:[{...raw.reviews[0],googleMapsUri:'https://evil.example/review'}]}),raw=>({...raw,attributions:[{provider:'unsafe',providerUri:'http://localhost/private'}]})])await assert.rejects(fetchGoogleReviews(f.env,googleValues(),{fetcher:async()=>json(alter(googleRaw()))}),error=>error.code==='PROVIDER_RESPONSE_INVALID');
});

test('provider payloads are bounded and unsupported redirects do not become SSRF requests',async()=>{
  await assert.rejects(fetchGoogleReviews({GOOGLE_PLACES_API_KEY:'PRIVATE'},googleValues(),{fetcher:async()=>new Response('x',{headers:{'content-length':'1048577'}})}),error=>error.code==='PROVIDER_RESPONSE_TOO_LARGE');
  await assert.rejects(fetchGoogleReviews({GOOGLE_PLACES_API_KEY:'PRIVATE'},googleValues(),{fetcher:async(_target,request)=>{assert.equal(request.redirect,'error');return new Response(null,{status:302,headers:{location:'http://127.0.0.1'}});}}),error=>error.code==='PROVIDER_UNAVAILABLE');
});

test('required Google author attribution is never silently dropped when an unsupported URL is supplied',async()=>{
  for(const changed of [{uri:'https://outside.example/author'},{photoUri:'https://outside.example/avatar.png'}]){const raw=googleRaw();raw.reviews[0].authorAttribution={...raw.reviews[0].authorAttribution,...changed};await assert.rejects(fetchGoogleReviews({GOOGLE_PLACES_API_KEY:'PRIVATE'},googleValues(),{fetcher:async()=>json(raw)}),error=>error.code==='PROVIDER_RESPONSE_INVALID');}
});

test('Trustpilot adapter uses public fixed endpoints without star filters and validates the configured business domain',async()=>{
  const calls=[],feed=await fetchTrustpilotReviews({TRUSTPILOT_API_KEY:'PRIVATE_TRUSTPILOT'},trustValues(),{now:new Date(TIME),fetcher:trustFetcher(calls)});assert.equal(calls.length,2);assert.equal(calls[0].target,'https://api.trustpilot.com/v1/business-units/'+UNIT);assert.match(calls[1].target,/perPage=20&page=1&orderBy=createdat.desc$/);assert.doesNotMatch(calls[1].target,/stars=|PRIVATE_TRUSTPILOT/);assert.equal(calls[1].request.headers.apikey,'PRIVATE_TRUSTPILOT');assert.equal(feed.reviews[0].text,trustRaw().reviews[0].text);assert.equal(feed.expiresAt,'2026-11-29T12:00:00.000Z');
  await assert.rejects(fetchTrustpilotReviews({TRUSTPILOT_API_KEY:'PRIVATE'},trustValues(),{fetcher:async target=>json(target.includes('/reviews?')?trustRaw():{...trustDetails(),name:{identifying:'other-company.example'}})}),error=>error.code==='PROVIDER_IDENTITY_MISMATCH');
});

test('a verified Trustpilot business with zero reviews is connected with a genuine zero count and unknown rating',async()=>{
  const feed=await fetchTrustpilotReviews({TRUSTPILOT_API_KEY:'PRIVATE'},trustValues(),{now:new Date(TIME),fetcher:async target=>json(target.includes('/reviews?')?{reviews:[]}:{...trustDetails(),score:{trustScore:0},numberOfReviews:{total:0}})});
  assert.equal(feed.rating,null);assert.equal(feed.totalReviews,0);assert.deepEqual(feed.reviews,[]);
});

test('Trustpilot cache is replaced whole, expires within24hours and is purged instead of exposing stale reviews',async t=>{
  const f=fixture();t.after(f.close);f.env.TRUSTPILOT_API_KEY='PRIVATE';await configure(f,'trustpilot',trustValues());const result=await mutateReviews(f.env,sales,await readBody(f,'trustpilot'),options(trustFetcher([])));assert.equal(result.operation.status,'completed');assert.equal(f.count('ops_review_cache'),1);assert.equal((await getReviewsWorkspace(f.env,sales,{},options())).feeds[0].reviews[0].id,trustRaw().reviews[0].id);
  const fresh=await mutateReviews(f.env,admin,await readBody(f,'trustpilot'),options(async target=>json(target.includes('/reviews?')?{reviews:[]}:{...trustDetails(),score:{trustScore:0},numberOfReviews:{total:0}})));assert.equal(fresh.feed.reviews.length,0);assert.doesNotMatch(f.sql.prepare('SELECT payload_json FROM ops_review_cache').get().payload_json,/EXACT TRUSTPILOT REVIEW/);
  const later={now:()=>new Date('2026-11-29T12:00:00.000Z')};assert.deepEqual((await getReviewsWorkspace(f.env,sales,{},later)).feeds,[]);assert.equal(f.count('ops_review_cache'),0);assert.equal((await pruneReviewCache(f.env,later)).removed,0);
});

test('configuration change during a read discards returned data and cannot repopulate an old connection cache',async t=>{
  const f=fixture();t.after(f.close);f.env.TRUSTPILOT_API_KEY='PRIVATE';await configure(f,'trustpilot',trustValues());let changed=false;
  const result=await mutateReviews(f.env,admin,await readBody(f,'trustpilot'),options(async target=>{if(!changed){changed=true;await configure(f,'trustpilot',{...trustValues(),apiEnabled:false});}return json(target.includes('/reviews?')?trustRaw():trustDetails());}));assert.equal(result.operation.status,'stale');assert.equal(result.feed,null);assert.equal(f.count('ops_review_cache'),0);assert.equal(result.connection.lastSuccessAt,null);
});

test('configuration change after read completion but before receipt serialization cannot return the old live feed',async t=>{
  for(const provider of ['google','trustpilot']){const f=fixture();t.after(f.close);f.env.GOOGLE_PLACES_API_KEY='PRIVATE';f.env.TRUSTPILOT_API_KEY='PRIVATE';const values=provider==='google'?googleValues():trustValues();await configure(f,provider,values);const body=await readBody(f,provider),batch=f.env.OPS.batch;let changed=false;
    f.env.OPS.batch=async statements=>{const result=await batch(statements);if(!changed&&statements[0].query.startsWith('UPDATE ops_review_runs SET status=?')){changed=true;await configure(f,provider,{...values,apiEnabled:false});}return result;};
    const result=await mutateReviews(f.env,admin,body,options(provider==='google'?async()=>json(googleRaw()):trustFetcher([])));assert.equal(result.operation.status,'completed');assert.equal(result.feed,null);assert.equal(result.connection.values.apiEnabled,false);assert.notEqual(result.connection.version,body.expectedVersion);assert.match(result.message,/earlier configuration/);assert.equal(f.count('ops_review_cache'),0);
  }
});

test('exclusive provider lease and UUID replay prevent concurrent duplicate paid reads',async t=>{
  const f=fixture();t.after(f.close);f.env.GOOGLE_PLACES_API_KEY='PRIVATE';await configure(f,'google',googleValues());let release,started;const held=new Promise(resolve=>{release=resolve;}),called=new Promise(resolve=>{started=resolve;}),body=await readBody(f,'google');let calls=0;
  const first=mutateReviews(f.env,sales,body,options(async()=>{calls++;started();return held;}));await called;assert.equal(calls,1);
  const replay=await mutateReviews(f.env,sales,body,options());assert.equal(replay.operation.status,'running');await assert.rejects(mutateReviews(f.env,admin,await readBody(f,'google'),options()),error=>error.code==='REVIEW_READ_BUSY');release(json(googleRaw()));assert.equal((await first).operation.status,'completed');assert.equal(calls,1);
});

test('expired uncertain reads become honest unknown receipts and never call the provider again for the sameUUID',async t=>{
  const f=fixture();t.after(f.close);f.env.GOOGLE_PLACES_API_KEY='PRIVATE';await configure(f,'google',googleValues());const body=await readBody(f,'google');f.setFailFinalize(true);let calls=0;await assert.rejects(mutateReviews(f.env,admin,body,options(async()=>{calls++;return json(googleRaw());})),error=>error.status===503);assert.equal(f.sql.prepare('SELECT status FROM ops_review_runs').get().status,'running');f.setFailFinalize(false);
  const replay=await mutateReviews(f.env,admin,body,{now:()=>new Date('2026-11-28T12:02:00.000Z'),fetcher:()=>{calls++;throw Error('No repeat');}});assert.equal(replay.operation.status,'unknown');assert.equal(replay.feed,null);assert.equal(calls,1);assert.equal((await getReviewsWorkspace(f.env,admin)).connections.find(item=>item.provider==='google').lastSuccessAt,null);
});

test('daily read budget is enforced atomically and blocked reads cannot overrun it',async t=>{
  const f=fixture();t.after(f.close);f.env.REVIEW_DAILY_BUDGET=1;await configure(f,'google',googleValues());await mutateReviews(f.env,admin,await readBody(f,'google'),options());await assert.rejects(mutateReviews(f.env,admin,await readBody(f,'google'),options()),error=>error.code==='REVIEW_DAILY_LIMIT');assert.equal(f.count('ops_review_runs'),1);
});
