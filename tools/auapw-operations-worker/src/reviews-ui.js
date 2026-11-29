/* Embedded in the AUAPW shell. Provider reads require an explicit user action. */
const RV_PROVIDERS = ['google','trustpilot','bbb'];
const RV_LABELS = {google:'Google Maps',trustpilot:'Trustpilot',bbb:'BBB'};
const RV_VERSION = /^[a-f0-9]{64}$/;
const RV_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const RV = {owner:null,epoch:0,request:null,workspace:null,forms:{},feeds:{},reads:{},selection:null,historySelection:null,expiryTimer:null};
function rvOwner(){return S.user?JSON.stringify([S.user.id,S.user.email,S.user.role,S.meta.reviews?.canRead===true,S.meta.reviews?.canManage===true]):null;}
function pauseReviewsWorkspaceView(){if(RV.expiryTimer!==null)clearTimeout(RV.expiryTimer);RV.expiryTimer=null;}
function clearReviewsWorkspaceSession(){pauseReviewsWorkspaceView();if($('#rv-workspace'))$('#page').innerHTML='';RV.owner=null;RV.epoch++;RV.request=null;RV.workspace=null;RV.forms={};RV.feeds={};RV.reads={};RV.selection=null;RV.historySelection=null;}
function rvCanManage(){return !!S.user&&S.meta.reviews?.canManage===true;}
function rvOwns(request){return !!request&&!!S.user&&request.owner===rvOwner()&&request.epoch===RV.epoch&&S.meta.reviews?.canRead===true;}
function rvCurrent(request){return rvOwns(request)&&request.requestId===S.request&&(request.denied||request.view!=='settings'||rvCanManage());}
function rvMessage(error){return error instanceof Error?error.message:'The exact server result could not be verified.';}
function rvDenied(error,request){
  if(![401,403].includes(error?.status))return false;
  const owner=rvOwner();if(owner&&request.owner!==owner)return true;
  const display=owner&&request.requestId===S.request&&request.epoch===RV.epoch;
  clearReviewsWorkspaceSession();RV.owner=owner;
  if(display){const denied={...request,owner,epoch:RV.epoch,denied:true};RV.request=denied;rvPage(denied,'Review access denied',rvAlert(rvMessage(error),true));}
  return true;
}
function rvText(value,max=24000){return typeof value==='string'&&value.length<=max&&!value.includes('\u0000');}
function rvTime(value,nullable=false){return nullable&&value===null||typeof value==='string'&&Number.isFinite(Date.parse(value));}
function rvDate(value){return value?datetime(value):'Not recorded';}
function rvClone(value){return JSON.parse(JSON.stringify(value));}
function rvSafeHttps(value){try{const url=new URL(value);return rvText(value,2048)&&!/[\u0000-\u001f\u007f]/.test(value)&&url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&url.hostname.includes('.')&&!url.hostname.endsWith('.local')&&!url.hostname.endsWith('.localhost')&&!/^[0-9.]+$/.test(url.hostname)&&!url.hostname.includes(':')?url:null;}catch{return null;}}
function rvOfficial(provider,value,kind='listing'){
  if(value===null||value==='')return null;
  const url=rvSafeHttps(value);if(!url)throw new Error('Use a complete HTTPS link on the official provider website.');
  let safe=false;
  if(provider==='google')safe=kind==='listing'?(['maps.app.goo.gl','g.page'].includes(url.hostname)&&/^\/[A-Za-z0-9_/-]+$/.test(url.pathname)||['www.google.com','google.com','maps.google.com'].includes(url.hostname)&&url.pathname.startsWith('/maps')||url.hostname==='search.google.com'&&url.pathname==='/local/writereview'):['www.google.com','google.com','maps.google.com'].includes(url.hostname)&&url.pathname.startsWith('/maps');
  if(provider==='trustpilot')safe=['www.trustpilot.com','trustpilot.com'].includes(url.hostname)&&(kind==='listing'?/^\/(review|evaluate)\/[a-z0-9.-]+\/?$/i.test(url.pathname):kind==='author'?/^\/users\/[a-f0-9]{24}$/i.test(url.pathname):/^\/reviews\/[a-f0-9]{24}$/i.test(url.pathname));
  if(provider==='bbb')safe=url.hostname==='www.bbb.org'&&/^\/(us|ca)\/[a-z0-9_/-]+\/profile\/[a-z0-9_/-]+$/i.test(url.pathname);
  if(!safe||['url','redirect','redirect_uri','continue','next','return'].some(key=>url.searchParams.has(key)))throw new Error('The provider link could not be verified safely.');
  return url.href;
}
function rvConfig(raw,provider,normalize=false){
  const keys=['listingUrl','reviewUrl','placeId','businessUnitId','listingConfirmed','publicEnabled','apiEnabled'];
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(key=>!keys.includes(key)))throw new Error('The complete review configuration could not be verified.');
  const out={};for(const key of keys){out[key]=raw[key];if(normalize&&typeof out[key]==='string')out[key]=out[key].trim()||null;}
  if(!RV_PROVIDERS.includes(provider)||['listingConfirmed','publicEnabled','apiEnabled'].some(key=>typeof out[key]!=='boolean'))throw new Error('The provider settings are not valid.');
  out.listingUrl=rvOfficial(provider,out.listingUrl);out.reviewUrl=rvOfficial(provider,out.reviewUrl);
  if(out.placeId!==null&&(provider!=='google'||!rvText(out.placeId,255)||!/^[A-Za-z0-9_-]{3,255}$/.test(out.placeId)))throw new Error('Enter the exact Google Place ID.');
  if(provider==='google'&&out.placeId)for(const link of [out.listingUrl,out.reviewUrl].filter(Boolean))for(const key of ['placeid','query_place_id'])if(new URL(link).searchParams.getAll(key).some(id=>id!==out.placeId))throw new Error('The Google customer link must match the saved Place ID.');
  if(out.businessUnitId!==null&&(provider!=='trustpilot'||!rvText(out.businessUnitId,24)||!/^[a-f0-9]{24}$/i.test(out.businessUnitId)))throw new Error('Enter the exact 24-character Trustpilot business ID.');
  if(out.businessUnitId)out.businessUnitId=out.businessUnitId.toLowerCase();
  if(provider==='trustpilot'&&out.listingUrl&&out.reviewUrl&&new URL(out.listingUrl).pathname.split('/')[2]!==new URL(out.reviewUrl).pathname.split('/')[2])throw new Error('The Trustpilot listing and review link must identify the same business.');
  if((out.publicEnabled||out.apiEnabled)&&!out.listingConfirmed)throw new Error('Confirm the exact AUAPW business listing before enabling it.');
  if(out.publicEnabled&&!out.listingUrl&&!out.reviewUrl)throw new Error('Add an official customer link before enabling the public page.');
  if(out.apiEnabled&&(provider==='bbb'||provider==='google'&&!out.placeId||provider==='trustpilot'&&!out.businessUnitId))throw new Error('The provider identifier is missing, or this provider only supports links.');
  if(out.apiEnabled&&provider==='trustpilot'&&!out.listingUrl&&!out.reviewUrl)throw new Error('Add the official Trustpilot business link to verify its domain and display its attribution.');
  return out;
}
function rvConnection(value){
  if(!value||!RV_PROVIDERS.includes(value.provider)||!RV_VERSION.test(value.version)||!['unconfigured','needs_confirmation','link_only','needs_credentials','ready_to_check'].includes(value.state)||!rvText(value.message,2000)||typeof value.credentialPresent!=='boolean'||!rvTime(value.updatedAt,true)||!rvTime(value.lastCheckedAt,true)||!rvTime(value.lastSuccessAt,true))throw new Error('The saved provider connection could not be verified.');
  return {...value,values:rvConfig(value.values,value.provider)};
}
function rvFeed(value){
  if(!value||!['google','trustpilot'].includes(value.provider)||!rvText(value.businessName,300)||!value.businessName||!(value.rating===null||typeof value.rating==='number'&&value.rating>=1&&value.rating<=5)||!(value.totalReviews===null||Number.isSafeInteger(value.totalReviews)&&value.totalReviews>=0)||!rvTime(value.checkedAt)||!rvTime(value.expiresAt,true)||!Array.isArray(value.reviews)||value.reviews.length>(value.provider==='google'?5:20)||value.limit!==(value.provider==='google'?5:20)||!rvText(value.selection,1000)||!Array.isArray(value.attributions)||value.attributions.length>100)throw new Error('The exact provider review sample could not be verified.');
  if(value.provider==='google'&&(value.storage!=='live_only'||value.expiresAt!==null)||value.provider==='trustpilot'&&(value.storage!=='expires_within_24_hours'||!value.expiresAt||Date.parse(value.expiresAt)-Date.parse(value.checkedAt)>86400000||Date.parse(value.expiresAt)<=Date.parse(value.checkedAt)))throw new Error('The provider retention policy could not be verified.');
  if(value.sourceUrl!==null)rvOfficial(value.provider,value.sourceUrl);
  for(const item of value.reviews){
    if(!item||item.provider!==value.provider||!rvText(item.id,800)||!item.id||!rvText(item.author,200)||!item.author||typeof item.rating!=='number'||item.rating<1||item.rating>5||!rvText(item.text)||!(item.title===null||rvText(item.title,500))||!(item.originalText===null||rvText(item.originalText))||!rvTime(item.publishedAt)||!rvText(item.sourceUrl,2048))throw new Error('An exact review record could not be verified.');
    rvOfficial(item.provider,item.sourceUrl,'review');if(item.authorUrl!==null)rvOfficial(item.provider,item.authorUrl,'author');
    if(item.avatarUrl!==null){const photo=rvSafeHttps(item.avatarUrl);if(!photo||!(item.provider==='google'?/^(?:[a-z0-9-]+\.)?googleusercontent\.com$/.test(photo.hostname):['user-images.trustpilot.com','user-images.trustpilot.net'].includes(photo.hostname)))throw new Error('The review author image could not be verified.');}
  }
  if(new Set(value.reviews.map(item=>item.id)).size!==value.reviews.length)throw new Error('The provider repeated a review identity.');
  for(const attribution of value.attributions)if(!rvText(attribution.label,200)||!attribution.label||!rvSafeHttps(attribution.url))throw new Error('Required provider attribution could not be verified.');
  return value;
}
function rvWorkspace(value,settings=false){
  if(!value||!Array.isArray(value.connections)||value.connections.length>3||!value.connections.length||!Array.isArray(value.feeds)||value.feeds.length>2||!rvTime(value.checkedAt)||typeof value.storageReady!=='boolean'||typeof value.canManage!=='boolean'||typeof value.canRefresh!=='boolean'||value.publicLinksPath!=='/reviews')throw new Error('The reviews workspace response could not be verified.');
  const connections=value.connections.map(rvConnection);if(new Set(connections.map(item=>item.provider)).size!==connections.length)throw new Error('The connection list repeated a provider.');
  for(const feed of value.feeds){rvFeed(feed);if(!connections.some(item=>item.provider===feed.provider))throw new Error('The review sample does not belong to this page.');}
  if(settings){if(!value.canManage||!Array.isArray(value.history)||value.history.length>20||!value.credentialInstructions)throw new Error('Administrator review configuration could not be verified.');for(const event of value.history)if(!RV_UUID.test(event.id)||!RV_PROVIDERS.includes(event.provider)||!(event.previous_version===null||RV_VERSION.test(event.previous_version))||!RV_VERSION.test(event.next_version)||!rvTime(event.created_at)||!rvText(event.actor_name,200)||!rvText(event.actor_email,254)||!rvText(event.actor_role,100))throw new Error('The saved configuration history could not be verified.');}
  return {...value,connections};
}
function rvAcceptWorkspace(value){
  RV.workspace=value;delete RV.feeds.trustpilot;
  for(const provider of Object.keys(RV.feeds)){const connection=value.connections.find(item=>item.provider===provider);if(!connection||connection.version!==RV.feeds[provider].version)delete RV.feeds[provider];}
  for(const feed of value.feeds){const connection=value.connections.find(item=>item.provider===feed.provider);if(feed.expiresAt&&Date.parse(feed.expiresAt)<=Date.now())continue;RV.feeds[feed.provider]={version:connection.version,feed};}
  for(const connection of value.connections){const old=RV.forms[connection.provider];if(!old||!old.dirty&&!old.pending&&!old.busy)RV.forms[connection.provider]={version:connection.version,values:rvClone(connection.values),dirty:false,pending:null,busy:false,rejected:false,message:'',error:''};}
  RV.historySelection=null;
}
const RV_STYLES='<style nonce="__CSP_NONCE__">.rv-space{display:grid;gap:18px}.rv-tabs,.rv-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.rv-tabs{margin-bottom:20px}.rv-tabs .active{background:var(--teal);color:var(--canvas)}.rv-panel{border:1px solid var(--line);background:var(--paper);padding:20px;border-radius:12px}.rv-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}.rv-heading h2,.rv-heading h3{margin:0}.rv-note{font-size:12px;color:var(--muted);line-height:1.65}.rv-meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:14px;margin:18px 0}.rv-meta dt{color:var(--muted);font-size:11px;margin-bottom:5px}.rv-meta dd{margin:0;font-size:13px;overflow-wrap:anywhere}.rv-cell{display:block;background:transparent;color:inherit;text-align:left;width:100%;padding:4px;min-width:65px;line-height:1.5}.rv-cell:hover{color:var(--teal);text-decoration:underline}.rv-pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--soft);border-radius:9px;padding:18px;font:inherit;line-height:1.7;max-height:65vh;overflow:auto;tab-size:4}.rv-check{display:flex;align-items:flex-start;gap:9px;font-size:13px;line-height:1.55}.rv-fields{border:0;margin:0;padding:0;min-width:0}.rv-fields:disabled{opacity:.65}.rv-config{display:grid;gap:15px}.rv-config input[type=url],.rv-config input[type=text]{width:100%}.rv-state{border:1px solid var(--line);border-radius:6px;padding:5px 9px;font-size:11px}.rv-google-attribution{font:500 16px Arial,sans-serif;letter-spacing:0;white-space:nowrap}.rv-attribution{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:16px 0}.rv-author{display:flex;align-items:center;gap:10px}.rv-avatar{width:36px;height:36px;border-radius:50%}.rv-detail{border:2px solid var(--teal)}.rv-history{overflow-wrap:anywhere}.rv-table-wrap{overflow-x:auto}.rv-no-wrap{white-space:nowrap}@media(max-width:650px){.rv-panel{padding:14px}.rv-meta{grid-template-columns:1fr}.rv-config .form-grid{grid-template-columns:1fr}}</style>';
function rvAlert(message,error=false){return `<div class="alert ${error?'error':'warning'}" role="${error?'alert':'status'}"><p>${esc(message)}</p></div>`;}
function rvLink(url,label,extra=''){return url?`<a href="${esc(url)}" rel="noopener noreferrer" referrerpolicy="no-referrer" ${extra}>${esc(label)}</a>`:'';}
function rvTabs(view){return `<nav class="rv-tabs" aria-label="Reviews workspaces">${[['all','All reviews'],['google','Google Maps'],['trustpilot','Trustpilot'],['bbb','BBB'],...(rvCanManage()?[['settings','Connections & links']]:[])].map(([key,label])=>`<button type="button" class="btn ${key===view?'active':''}" data-route="reviews/${key}" ${key===view?'aria-current="page"':''}>${esc(label)}</button>`).join('')}</nav>`;}
function rvPage(request,title,content){if(!rvCurrent(request))return false;pauseReviewsWorkspaceView();$('#page').innerHTML=RV_STYLES+pageHeader(title,'Verified provider reviews, honest connection status and official customer review links.','<a class="btn" href="/reviews">Public review links</a>','AUAPW REVIEWS')+rvTabs(request.view)+`<div id="rv-workspace" class="rv-space">${content}</div>`;return true;}
function rvStateLabel(state){return {unconfigured:'Not configured',needs_confirmation:'Listing confirmation needed',link_only:'Links configured · API off',needs_credentials:'Credentials required',ready_to_check:'Ready for an explicit check'}[state]||state;}
function rvProviderLinks(connection){const value=connection.values;return `<div class="rv-actions">${rvLink(value.listingUrl,'Official '+RV_LABELS[connection.provider]+' listing','class="btn"')}${rvLink(value.reviewUrl,'Customer review link','class="btn"')}${value.reviewUrl||value.listingUrl?`<button class="btn" type="button" data-rv-copy-link="${connection.provider}">Copy customer link</button>`:''}</div>`;}
function rvVisibleFeed(provider){const saved=RV.feeds[provider];if(!saved||saved.feed.expiresAt&&Date.parse(saved.feed.expiresAt)<=Date.now())return null;return saved.feed;}
function rvExpireLocalSample(){const feed=RV.feeds.trustpilot?.feed;if(feed?.expiresAt&&Date.parse(feed.expiresAt)<=Date.now()){delete RV.feeds.trustpilot;if(RV.selection?.provider==='trustpilot')RV.selection=null;}}
function rvScheduleExpiry(request){
  pauseReviewsWorkspaceView();if(!rvCurrent(request)||!['all','trustpilot'].includes(request.view))return;
  const feed=rvVisibleFeed('trustpilot');if(!feed?.expiresAt)return;
  RV.expiryTimer=setTimeout(()=>{RV.expiryTimer=null;if(!rvCurrent(request))return;rvExpireLocalSample();rvPaint(request);},Math.min(2147483647,Math.max(1,Date.parse(feed.expiresAt)-Date.now()+1)));
}
function rvReadStatus(provider){const read=RV.reads[provider];return read?`${read.error?rvAlert(read.error,true):''}${read.message?rvAlert(read.message,read.operation&&['failed','stale','unknown'].includes(read.operation.status)):''}${read.pending?'<p class="rv-note">This request is retained with its original ID and exact settings version. Retry only this request to check its outcome.</p>':''}`:'';}
function rvProviderPanel(connection){
  const provider=connection.provider,read=RV.reads[provider],feed=rvVisibleFeed(provider),canLoad=S.meta.reviews?.canRefresh&&RV.workspace.canRefresh&&(connection.state==='ready_to_check'||read?.pending);
  return `<section class="rv-panel"><div class="rv-heading"><h2>${esc(RV_LABELS[provider])}</h2><span class="rv-state">${esc(rvStateLabel(connection.state))}</span></div><p>${esc(connection.message)}</p><p class="rv-note">${esc(connection.contentPolicy||'')}</p>${rvProviderLinks(connection)}<dl class="rv-meta"><div><dt>Customer link visibility</dt><dd>${connection.values.publicEnabled?'Enabled on /reviews':'Not enabled publicly'}</dd></div><div><dt>Last explicit check</dt><dd>${esc(rvDate(connection.lastCheckedAt))}</dd></div><div><dt>Last successful check</dt><dd>${esc(rvDate(connection.lastSuccessAt))}</dd></div><div><dt>Last recorded outcome</dt><dd>${esc(connection.lastResult||'No provider read recorded')}</dd></div></dl>${connection.lastMessage?`<p class="rv-note">${esc(connection.lastMessage)}</p>`:''}<div class="rv-actions">${provider!=='bbb'?`<button type="button" class="btn primary" data-rv-load="${provider}" ${!canLoad||read?.busy?'disabled':''}>${read?.busy?'Checking…':read?.pending?'Check this request again':'Load current reviews'}</button>`:''}${rvCanManage()?`<button class="btn" type="button" data-route="reviews/settings?provider=${provider}">Configure connection</button>`:''}</div>${rvReadStatus(provider)}${feed?rvFeedPanel(feed):`<p class="rv-note">${provider==='bbb'?'Use the official BBB listing to read available customer feedback. No rating or accreditation is inferred.':provider==='google'?'No live Google Maps sample is visible in this session. Opening or refreshing this page does not call Google.':'No unexpired Trustpilot sample is currently available. No review count or rating is assumed.'}</p>`}</section>`;
}
function rvAttribution(feed){return `<div class="rv-attribution">${feed.provider==='google'?'<span class="rv-google-attribution" translate="no">Google Maps</span>':'<strong translate="no">Trustpilot</strong>'}${feed.attributions.map(item=>rvLink(item.url,item.label)).join('')}${feed.sourceUrl?rvLink(feed.sourceUrl,'View complete provider listing'):''}</div>`;}
function rvFeedPanel(feed){
  const cells=item=>[item.author,`${item.rating} / 5`,item.title||item.text.slice(0,100)||'Rating only',rvDate(item.publishedAt),'Open exact review'];
  return `<section aria-label="${esc(RV_LABELS[feed.provider])} review sample"><div class="rv-heading"><h3>${esc(feed.businessName)}</h3></div>${rvAttribution(feed)}<dl class="rv-meta"><div><dt>${feed.provider==='trustpilot'?'Provider TrustScore':'Provider rating'}</dt><dd>${feed.rating===null?'Not reported':esc(feed.rating)+' / 5'}</dd></div><div><dt>Provider total reviews</dt><dd>${feed.totalReviews===null?'Not reported':esc(feed.totalReviews)}</dd></div><div><dt>Sample read at</dt><dd>${esc(rvDate(feed.checkedAt))}</dd></div><div><dt>Sample retention</dt><dd>${feed.expiresAt?'Hidden after '+esc(rvDate(feed.expiresAt)):'Current browser session only'}</dd></div></dl><p class="rv-note">${esc(feed.selection)} Showing ${feed.reviews.length} of the provider response limit ${feed.limit}.</p>${feed.reviews.length?`<div class="rv-table-wrap"><table><thead><tr><th>Author</th><th>Rating</th><th>Review</th><th>Published</th><th>Evidence</th></tr></thead><tbody>${feed.reviews.map(item=>`<tr>${cells(item).map(value=>`<td><button type="button" class="rv-cell" data-rv-review="${esc(item.id)}" data-rv-provider="${feed.provider}">${esc(value)}</button></td>`).join('')}</tr>`).join('')}</tbody></table></div>`:`<p>${feed.totalReviews===0?'The provider returned a verified total of zero reviews.':'No reviews were included in this provider response.'}</p>`}</section>`;
}
function rvDetail(){
  if(!RV.selection)return'';const feed=rvVisibleFeed(RV.selection.provider),item=feed?.reviews.find(row=>row.id===RV.selection.id);if(!item)return rvAlert('This exact review is no longer in the current verified sample. Reload the provider explicitly if needed.');
  return `<section class="rv-panel rv-detail" id="rv-detail" tabindex="-1"><div class="rv-heading"><h2>Exact review · ${esc(RV_LABELS[item.provider])}</h2><button id="rv-close-detail" class="btn" type="button">Close review</button></div><p class="rv-note">Read only. The provider owns this review, its rating, author and publication time. Changes must be made on the provider website.</p>${rvAttribution(feed)}<div class="rv-author">${item.avatarUrl?`<img class="rv-avatar" src="${esc(item.avatarUrl)}" alt="" referrerpolicy="no-referrer">`:''}<strong>${esc(item.author)}</strong>${item.authorUrl?rvLink(item.authorUrl,'Author profile'):''}</div><dl class="rv-meta"><div><dt>Rating</dt><dd>${esc(item.rating)} / 5</dd></div><div><dt>Published by provider</dt><dd>${esc(rvDate(item.publishedAt))}</dd></div><div><dt>Language</dt><dd>${esc(item.language||'Not reported')}</dd></div><div><dt>Visit month</dt><dd>${esc(item.visitMonth||'Not reported')}</dd></div><div><dt>Provider review ID</dt><dd>${esc(item.id)}</dd></div></dl>${item.title?`<h3>${esc(item.title)}</h3>`:''}<pre class="rv-pre" id="rv-review-text">${esc(item.text)}</pre>${item.originalText!==null&&item.originalText!==item.text?`<h3>Original provider text ${item.originalLanguage?'('+esc(item.originalLanguage)+')':''}</h3><pre class="rv-pre" id="rv-original-text">${esc(item.originalText)}</pre>`:''}<div class="rv-actions">${rvLink(item.sourceUrl,'Open this exact review on '+RV_LABELS[item.provider],'class="btn"')}<button type="button" id="rv-copy-review" class="btn">Copy exact displayed text</button></div></section>`;
}
function rvBindCommon(request){
  for(const button of document.querySelectorAll('[data-rv-load]'))button.onclick=()=>rvLoad(request,button.dataset.rvLoad);
  for(const button of document.querySelectorAll('[data-rv-review]'))button.onclick=()=>{RV.selection={provider:button.dataset.rvProvider,id:button.dataset.rvReview};rvPaint(request);$('#rv-detail')?.focus();};
  for(const button of document.querySelectorAll('[data-rv-copy-link]'))button.onclick=async()=>{const connection=RV.workspace?.connections.find(item=>item.provider===button.dataset.rvCopyLink);if(!rvCurrent(request)||!connection)return;try{await navigator.clipboard.writeText(connection.values.reviewUrl||connection.values.listingUrl);toast('Official customer link copied.');}catch{toast('The browser could not copy the link. Use the official link shown here.',true);}};
  if($('#rv-close-detail'))$('#rv-close-detail').onclick=()=>{RV.selection=null;rvPaint(request);};
  const feed=RV.selection&&rvVisibleFeed(RV.selection.provider),item=feed?.reviews.find(row=>row.id===RV.selection.id);
  if(item){if($('#rv-review-text'))$('#rv-review-text').textContent=item.text;if($('#rv-original-text'))$('#rv-original-text').textContent=item.originalText;if($('#rv-copy-review'))$('#rv-copy-review').onclick=async()=>{if(!rvCurrent(request))return;try{await navigator.clipboard.writeText(item.text);toast('Exact displayed review text copied.');}catch{toast('The browser could not copy this text.',true);}};}
}
function rvPaint(request=RV.request){
  if(!rvCurrent(request)||!RV.workspace)return;
  rvExpireLocalSample();
  if(request.view==='settings'){rvPaintSettings(request);return;}
  const connections=RV.workspace.connections.filter(item=>request.view==='all'||item.provider===request.view);
  rvPage(request,'Customer reviews',`${!RV.workspace.storageReady?rvAlert('Review connection storage is not ready. Saved settings and reviews cannot be assumed.',true):''}<p class="rv-note">Workspace checked ${esc(rvDate(RV.workspace.checkedAt))}. Page refresh reads saved status only. A provider read requires the “Load current reviews” button. No customer messages or review requests are sent.</p>${rvDetail()}${connections.map(rvProviderPanel).join('')}`);
  rvBindCommon(request);
  rvScheduleExpiry(request);
}
function rvConfigForm(connection){
  const provider=connection.provider,form=RV.forms[provider],value=form.values,locked=form.busy||!!form.pending||form.rejected||!RV.workspace.storageReady;
  const text=(key,label,type='text',max=2048)=>`<label>${esc(label)}<input id="rv-${provider}-${key}" type="${type}" maxlength="${max}" data-rv-field="${key}" data-rv-provider="${provider}" value="${esc(value[key]||'')}"></label>`;
  const checkbox=(key,label)=>`<label class="rv-check"><input type="checkbox" data-rv-field="${key}" data-rv-provider="${provider}" ${value[key]?'checked':''}>${esc(label)}</label>`;
  return `<form class="rv-panel rv-config" id="rv-config-${provider}" data-rv-config="${provider}"><div class="rv-heading"><h2>${esc(RV_LABELS[provider])}</h2><span class="rv-state">${esc(rvStateLabel(connection.state))}</span></div><p class="rv-note">${esc(connection.message)}</p><fieldset class="rv-fields" ${locked?'disabled':''}><div class="form-grid">${text('listingUrl','Official business listing URL','url')}${text('reviewUrl','Official customer review URL','url')}${provider==='google'?text('placeId','Google Place ID','text',255):provider==='trustpilot'?text('businessUnitId','Trustpilot business unit ID','text',24):''}</div><div class="rv-space" style="margin-top:16px">${checkbox('listingConfirmed','I verified this is the exact AUAPW company listing.')}${checkbox('publicEnabled','Show this official customer link on the public /reviews page.')}${provider==='bbb'?'<p class="rv-note">BBB supports an official listing link only. Automated review retrieval is unavailable.</p>':checkbox('apiEnabled','Enable explicit provider review reads using the configured server credential.')}</div></fieldset><p class="rv-note">${esc(RV.workspace.credentialInstructions[provider]||'')} Credentials are never accepted in this form.</p><p class="rv-note">Saved version: ${esc(form.version)}${form.version!==connection.version?' · The server has a newer version; reload before saving.':''}</p>${form.error?rvAlert(form.error,true):''}${form.message?rvAlert(form.message):''}${form.pending?rvAlert('The outcome is not yet confirmed. The original request ID, values and version are retained; retry only this exact request.'):''}${form.rejected?rvAlert('The server rejected this save. Your local entries are preserved. Reload and discard them before preparing a new request.',true):''}<div class="rv-actions"><button class="btn primary" type="submit" ${form.busy||form.rejected||!RV.workspace.storageReady?'disabled':''}>${form.busy?'Saving…':form.pending?'Retry this exact save':'Save connection & links'}</button><button class="btn" type="button" data-rv-cancel="${provider}" ${form.busy||form.pending?'disabled':''}>${form.rejected?'Reload & discard local changes':'Cancel & discard changes'}</button></div></form>`;
}
function rvHistory(){
  const events=RV.workspace?.history||[],selected=events.find(event=>event.id===RV.historySelection);
  return `<section class="rv-panel"><h2>Saved connection history</h2><p class="rv-note">Latest 20 immutable configuration receipts. Provider checks and customer reviews do not alter these recorded configuration versions.</p>${events.length?`<div class="rv-table-wrap"><table><thead><tr><th>Provider</th><th>Actor</th><th>Time</th><th>Receipt</th></tr></thead><tbody>${events.map(event=>`<tr>${[RV_LABELS[event.provider],event.actor_name,rvDate(event.created_at),event.id].map(text=>`<td><button type="button" class="rv-cell" data-rv-history="${event.id}">${esc(text)}</button></td>`).join('')}</tr>`).join('')}</tbody></table></div>`:'<p>No configuration receipt was returned.</p>'}${selected?`<div class="rv-history"><h3>Exact saved receipt · read only</h3><dl class="rv-meta">${[['Provider',RV_LABELS[selected.provider]],['Actor',selected.actor_name],['Actor email',selected.actor_email],['Actor role',selected.actor_role],['Receipt ID',selected.id],['Saved at',rvDate(selected.created_at)],['Previous version',selected.previous_version],['Saved version',selected.next_version]].map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></div>`:''}</section>`;
}
function rvPaintSettings(request){
  if(!rvCanManage()||!rvCurrent(request))return;
  const provider=request.params.get('provider');if(provider&&!RV_PROVIDERS.includes(provider))throw new Error('Choose a supported review provider.');
  rvPage(request,'Review connections & customer links',`${!RV.workspace.storageReady?rvAlert('Configuration storage is unavailable. Saving is disabled.',true):''}<p class="rv-note">Save only public provider identifiers and official URLs. Confirm the exact company before enabling public links. Saving never fetches provider data or sends a customer message.</p>${RV.workspace.connections.filter(item=>!provider||item.provider===provider).map(rvConfigForm).join('')}${rvHistory()}`);
  for(const element of document.querySelectorAll('[data-rv-field]')){
    const change=()=>{if(!rvCurrent(request))return;const form=RV.forms[element.dataset.rvProvider];if(!form||form.busy||form.pending||form.rejected)return;form.values[element.dataset.rvField]=['listingConfirmed','publicEnabled','apiEnabled'].includes(element.dataset.rvField)?element.checked:element.value;form.dirty=true;form.error='';form.message='';};element.oninput=change;element.onchange=change;
  }
  for(const form of document.querySelectorAll('[data-rv-config]'))form.onsubmit=event=>{event.preventDefault();return rvSave(request,form.dataset.rvConfig);};
  for(const button of document.querySelectorAll('[data-rv-cancel]'))button.onclick=async()=>{if(!rvCurrent(request))return;const form=RV.forms[button.dataset.rvCancel];if(!form||form.busy||form.pending)return;delete RV.forms[button.dataset.rvCancel];await renderReviewsWorkspace(request);};
  for(const button of document.querySelectorAll('[data-rv-history]'))button.onclick=()=>{if(!rvCurrent(request))return;RV.historySelection=button.dataset.rvHistory;rvPaintSettings(request);};
}
function rvPaintCurrent(){if(rvCurrent(RV.request))rvPaint(RV.request);}
function rvVerifiedConfigReceipt(result,body){
  if(!result||result.requestId!==body.requestId||result.intent!=='configure'||result.provider!==body.provider||!RV_VERSION.test(result.version)||!rvTime(result.updatedAt)||!rvText(result.message,2000))return false;
  try{return JSON.stringify(rvConfig(result.values,body.provider))===JSON.stringify(rvConfig(body.values,body.provider));}catch{return false;}
}
async function rvSave(request,provider){
  if(!rvCurrent(request)||!rvCanManage()||!RV.workspace?.storageReady)return;
  const form=RV.forms[provider];if(!form||form.busy||form.rejected)return;
  try{if(!form.pending)form.pending={intent:'configure',requestId:crypto.randomUUID(),provider,expectedVersion:form.version,values:rvConfig(form.values,provider,true)};}catch(error){form.error=rvMessage(error);rvPaintCurrent();return;}
  const body=rvClone(form.pending);form.busy=true;form.error='';form.message='';rvPaintCurrent();
  try{
    const result=await api('/api/admin/reviews',{method:'POST',body});if(!rvOwns(request)||!rvCanManage()||RV.forms[provider]!==form)return;
    if(!rvVerifiedConfigReceipt(result,body))throw new Error('The save outcome remains unconfirmed because its exact receipt could not be verified.');
    form.version=result.version;form.values=rvClone(result.values);form.pending=null;form.dirty=false;form.rejected=false;form.message=result.message;delete RV.feeds[provider];delete RV.reads[provider];RV.selection=null;
    const connection=RV.workspace?.connections.find(item=>item.provider===provider);if(connection){connection.version=result.version;connection.values=rvClone(result.values);connection.state='needs_confirmation';connection.message='Settings were saved. Refresh the workspace to read the current connection state.';connection.updatedAt=result.updatedAt;connection.lastCheckedAt=null;connection.lastSuccessAt=null;connection.lastResult=null;connection.lastMessage=null;}
    // The fresh status read is local database work; it cannot call a review provider.
    try{const fresh=rvWorkspace(await api('/api/admin/reviews'),true);if(rvOwns(request)&&rvCanManage()){rvAcceptWorkspace(fresh);RV.forms[provider].message=result.message;}}catch(error){if(rvDenied(error,request))return;if(rvOwns(request))form.message=result.message+' The follow-up status read failed; refresh the workspace to verify its current state.';}
  }catch(error){if(rvDenied(error,request))return;if(!rvOwns(request)||RV.forms[provider]!==form)return;form.error=rvMessage(error);if(error.status&&error.status<500){form.pending=null;form.rejected=true;}else form.error+=' Retry the same request to recover its saved receipt.';}
  finally{if(rvOwns(request)){form.busy=false;rvPaintCurrent();}}
}
function rvLoadReceipt(result,body){
  const op=result?.operation;if(!result||result.requestId!==body.requestId||result.intent!=='load_reviews'||result.provider!==body.provider||!op||op.requestId!==body.requestId||op.provider!==body.provider||!['running','completed','failed','blocked','stale','unknown'].includes(op.status)||!rvTime(op.startedAt)||!rvTime(op.completedAt,true)||!rvTime(op.leaseUntil)||!rvText(result.message,2000))throw new Error('The exact provider-read receipt could not be verified.');
  rvConnection(result.connection);if(result.connection.provider!==body.provider)throw new Error('The returned provider connection did not match this request.');
  if(result.feed){rvFeed(result.feed);if(op.status!=='completed'||result.feed.provider!==body.provider||result.connection.version!==body.expectedVersion)throw new Error('The review sample did not match this completed request and saved version.');}
  return result;
}
async function rvLoad(request,provider){
  if(!rvCurrent(request)||!S.meta.reviews?.canRefresh||!RV.workspace?.canRefresh||!RV_PROVIDERS.includes(provider)||provider==='bbb')return;
  const connection=RV.workspace.connections.find(item=>item.provider===provider);if(!connection)return;
  let read=RV.reads[provider];if(read?.busy)return;if(!read?.pending&&connection.state!=='ready_to_check')return;
  if(!read?.pending){read={pending:{intent:'load_reviews',requestId:crypto.randomUUID(),provider,expectedVersion:connection.version},busy:false,error:'',message:'',operation:null};RV.reads[provider]=read;delete RV.feeds[provider];if(RV.selection?.provider===provider)RV.selection=null;}
  const body=rvClone(read.pending);read.busy=true;read.error='';read.message='';rvPaintCurrent();
  try{const result=rvLoadReceipt(await api('/api/admin/reviews',{method:'POST',body}),body);if(!rvOwns(request)||RV.reads[provider]!==read)return;read.operation=result.operation;read.message=result.message;if(result.operation.status!=='running')read.pending=null;
    const index=RV.workspace?.connections.findIndex(item=>item.provider===provider);
    if(index===undefined||index<0||RV.workspace.connections[index].version!==body.expectedVersion){read.message+=' The saved connection changed after this request began. Its earlier sample was discarded.';if(RV.feeds[provider]?.version===body.expectedVersion)delete RV.feeds[provider];return;}
    RV.workspace.connections[index]=result.connection;
    if(result.feed&&(!result.feed.expiresAt||Date.parse(result.feed.expiresAt)>Date.now()))RV.feeds[provider]={version:result.connection.version,feed:result.feed};
    else if(result.operation.status==='stale'||result.operation.status==='completed'&&provider==='google')delete RV.feeds[provider];
  }catch(error){if(rvDenied(error,request))return;if(!rvOwns(request)||RV.reads[provider]!==read)return;read.error=rvMessage(error);if(error.status&&error.status<500)read.pending=null;else read.error+=' The outcome is uncertain. Check this same request before starting another read.';}
  finally{if(rvOwns(request)){read.busy=false;rvPaintCurrent();}}
}
async function renderReviewsWorkspace(input){
  pauseReviewsWorkspaceView();
  const owner=rvOwner();if(owner!==RV.owner){clearReviewsWorkspaceSession();RV.owner=owner;}
  const view=input.view||'all',request={...input,view,params:new URLSearchParams(input.params||''),owner,epoch:RV.epoch};RV.request=request;RV.historySelection=null;
  if(!S.user||S.meta.reviews?.canRead!==true)return;
  if(!['all',...RV_PROVIDERS,'settings'].includes(view)){rvPage({...request,view:'all'},'Review workspace unavailable',rvAlert('Choose a supported reviews workspace.',true));return;}
  if(view==='settings'&&!rvCanManage()){rvPage({...request,denied:true},'Administrator access required',rvAlert('Only an administrator can change public links, provider identifiers or review connection settings.',true));return;}
  try{const result=rvWorkspace(await api(view==='settings'?'/api/admin/reviews':'/api/reviews'),view==='settings');if(!rvCurrent(request))return;rvAcceptWorkspace(result);rvPaint(request);}
  catch(error){if(rvDenied(error,request))return;if(!rvCurrent(request))return;RV.workspace=null;RV.feeds={};RV.selection=null;RV.historySelection=null;rvPage(request,'Reviews unavailable',rvAlert(rvMessage(error),true));}
}
window.addEventListener('beforeunload',event=>{if(rvOwner()!==RV.owner)return;if(Object.values(RV.forms).some(form=>form.dirty||form.pending||form.busy)||Object.values(RV.reads).some(read=>read.pending||read.busy)){event.preventDefault();event.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&rvCurrent(RV.request))rvPaint(RV.request);});
