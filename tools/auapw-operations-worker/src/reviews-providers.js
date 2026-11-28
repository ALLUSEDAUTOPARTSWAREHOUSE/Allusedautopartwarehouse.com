/** Fixed-host, read-only public review adapters. Google content is never cached. */
export const REVIEW_PROVIDERS = Object.freeze(['google','trustpilot','bbb']);
export const REVIEW_LABELS = Object.freeze({google:'Google Maps',trustpilot:'Trustpilot',bbb:'BBB'});
const GOOGLE_HOSTS = new Set(['www.google.com','google.com','maps.google.com','maps.app.goo.gl','g.page','search.google.com']);
const TRUSTPILOT_HOSTS = new Set(['www.trustpilot.com','trustpilot.com']);
const CONTROL = /[\u0000-\u001f\u007f]/;
export function reviewError(message,code='INVALID_REVIEW_REQUEST',status=400){const error=new Error(message);error.code=code;error.status=status;error.reviews=true;throw error;}
function plain(value){return value&&typeof value==='object'&&!Array.isArray(value);}
function url(value){if(typeof value!=='string'||value.length>2048||CONTROL.test(value))return null;try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u:null;}catch{return null;}}
export function officialReviewUrl(provider,value){
  if(value===null||value===undefined||value==='')return null;
  const u=url(value);if(!u)reviewError('Use a complete HTTPS link on the official review provider website.');
  let safe=false;
  if(provider==='google'&&GOOGLE_HOSTS.has(u.hostname))safe=['maps.app.goo.gl','g.page'].includes(u.hostname)?/^\/[A-Za-z0-9_/-]+$/.test(u.pathname):u.hostname==='search.google.com'?u.pathname==='/local/writereview':u.pathname.startsWith('/maps');
  if(provider==='trustpilot'&&TRUSTPILOT_HOSTS.has(u.hostname))safe=/^\/(review|evaluate)\/[a-z0-9.-]+\/?$/i.test(u.pathname);
  if(provider==='bbb'&&u.hostname==='www.bbb.org')safe=/^\/(us|ca)\/[a-z0-9_/-]+\/profile\/[a-z0-9_/-]+$/i.test(u.pathname);
  if(!safe||['url','redirect','redirect_uri','continue','next','return'].some(key=>u.searchParams.has(key)))reviewError('Choose the exact official business listing or review link, without redirect parameters.');
  return u.href;
}
export function reviewConfigValues(raw){
  const keys=['listingUrl','reviewUrl','placeId','businessUnitId','listingConfirmed','publicEnabled','apiEnabled'];
  if(!plain(raw)||Object.keys(raw).some(key=>!keys.includes(key)))reviewError('Review connection values contain unsupported fields.');
  return raw;
}
export function parseReviewConfig(provider,raw){
  if(!REVIEW_PROVIDERS.includes(provider))reviewError('Choose Google Maps, Trustpilot or BBB.');reviewConfigValues(raw);
  for(const key of ['listingConfirmed','publicEnabled','apiEnabled'])if(typeof raw[key]!=='boolean')reviewError('Specify the connection, listing confirmation and public-link settings.');
  const listingUrl=officialReviewUrl(provider,raw.listingUrl),reviewUrl=officialReviewUrl(provider,raw.reviewUrl),placeId=raw.placeId||null,businessUnitId=raw.businessUnitId||null;
  if(placeId!==null&&(provider!=='google'||typeof placeId!=='string'||!/^[A-Za-z0-9_-]{3,255}$/.test(placeId)))reviewError('Enter a valid Google Place ID without URL characters.');
  if(provider==='google'&&placeId)for(const link of [listingUrl,reviewUrl].filter(Boolean))for(const key of ['placeid','query_place_id'])if(new URL(link).searchParams.getAll(key).some(id=>id!==placeId))reviewError('The Google customer link names a different Place ID from the configured business.');
  if(businessUnitId!==null&&(provider!=='trustpilot'||typeof businessUnitId!=='string'||!/^[a-f0-9]{24}$/i.test(businessUnitId)))reviewError('Enter the exact 24-character Trustpilot business unit ID.');
  if(provider==='trustpilot'&&listingUrl&&reviewUrl&&new URL(listingUrl).pathname.split('/')[2]!==new URL(reviewUrl).pathname.split('/')[2])reviewError('The Trustpilot listing and customer review link must name the same business domain.');
  if((raw.publicEnabled||raw.apiEnabled)&&!raw.listingConfirmed)reviewError('Confirm this is the exact AUAPW business listing before enabling its links or review connection.');
  if(raw.publicEnabled&&!listingUrl&&!reviewUrl)reviewError('Save an official customer link before enabling it publicly.');
  if(raw.apiEnabled&&((provider==='google'&&!placeId)||(provider==='trustpilot'&&!businessUnitId)))reviewError('Save the exact provider business identifier before enabling review retrieval.');
  if(raw.apiEnabled&&provider==='trustpilot'&&!listingUrl&&!reviewUrl)reviewError('Save the official Trustpilot listing or customer review URL so its business domain and attribution can be verified.');
  if(raw.apiEnabled&&provider==='bbb')reviewError('BBB automated review retrieval is not supported by this integration. Save its official listing link instead.');
  return {listingUrl,reviewUrl,placeId,businessUnitId:businessUnitId?.toLowerCase()||null,listingConfirmed:raw.listingConfirmed,publicEnabled:raw.publicEnabled,apiEnabled:raw.apiEnabled};
}
export const blankReviewConfig=()=>({listingUrl:null,reviewUrl:null,placeId:null,businessUnitId:null,listingConfirmed:false,publicEnabled:false,apiEnabled:false});
export function reviewConnectionState(provider,values,env){
  if(!values.listingUrl&&!values.reviewUrl&&!values.placeId&&!values.businessUnitId)return {state:'unconfigured',message:'No verified business listing or provider identifier has been saved.'};
  if(!values.listingConfirmed)return {state:'needs_confirmation',message:'An administrator must confirm the exact AUAPW listing.'};
  if(provider==='bbb')return {state:'link_only',message:'The official BBB customer link is available. Automated BBB review retrieval is not implemented; no BBB rating or accreditation is inferred.'};
  if(!values.apiEnabled)return {state:'link_only',message:'Customer links are configured. Review retrieval remains disabled.'};
  if(provider==='google'&&!env?.GOOGLE_PLACES_API_KEY||provider==='trustpilot'&&!env?.TRUSTPILOT_API_KEY)return {state:'needs_credentials',message:provider==='google'?'A server-side Google Places API key with Places API enabled is required.':'A server-side Trustpilot API key and an eligible API subscription are required.'};
  return {state:'ready_to_check',message:'Configuration is present. A successful provider response is still required to verify this connection.'};
}
function attributionUrl(value){const u=url(value);if(!u||!u.hostname.includes('.')||u.hostname.endsWith('.local')||u.hostname.endsWith('.localhost')||/^[0-9.]+$/.test(u.hostname)||u.hostname.includes(':'))reviewError('A required provider attribution link is not supported safely.','PROVIDER_RESPONSE_INVALID',502);return u.href;}
function googleUri(value){const u=url(value);return u&&['www.google.com','google.com','maps.google.com'].includes(u.hostname)&&u.pathname.startsWith('/maps')?u.href:null;}
function photoUri(value,provider){const u=url(value);if(!u)return null;return provider==='google'&&/^(?:[a-z0-9-]+\.)?googleusercontent\.com$/.test(u.hostname)?u.href:provider==='trustpilot'&&(u.hostname==='user-images.trustpilot.com'||u.hostname==='user-images.trustpilot.net')?u.href:null;}
function text(value,max=24000,empty=true){if(typeof value!=='string'||value.length>max||value.includes('\u0000')||!empty&&!value.trim())reviewError('The provider returned an incomplete review response.','PROVIDER_RESPONSE_INVALID',502);return value;}
function nullableText(value,max=24000){return value===null||value===undefined?null:text(value,max);}
function stamp(value){if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))reviewError('The provider review timestamp could not be verified.','PROVIDER_RESPONSE_INVALID',502);return value;}
function stars(value){if(typeof value!=='number'||!Number.isFinite(value)||value<1||value>5)reviewError('The provider rating could not be verified.','PROVIDER_RESPONSE_INVALID',502);return value;}
function total(value){if(value===undefined||value===null)return null;if(!Number.isSafeInteger(value)||value<0)reviewError('The provider review count could not be verified.','PROVIDER_RESPONSE_INVALID',502);return value;}
async function fetchJson(fetcher,target,headers){
  let response;try{response=await fetcher(target,{method:'GET',headers:{Accept:'application/json',...headers},redirect:'error',signal:AbortSignal.timeout(10000),cache:'no-store'});}catch{reviewError('The review provider did not return a response in time. No successful connection is claimed.','PROVIDER_UNAVAILABLE',502);}
  if(!response.ok){const status=response.status;try{await response.body?.cancel();}catch{}if([401,403].includes(status))reviewError('The provider rejected the credentials or API access. Check the server key, enabled API and subscription permissions.','PROVIDER_ACCESS_DENIED',502);if(status===429)reviewError('The provider rate limit was reached. Try a new review check later.','PROVIDER_RATE_LIMIT',429);reviewError('The review provider returned an unsuccessful response. No review data was imported.','PROVIDER_UNAVAILABLE',502);}
  const length=Number(response.headers.get('content-length')||0);if(length>1048576){await response.body?.cancel();reviewError('The provider response exceeded the supported size.','PROVIDER_RESPONSE_TOO_LARGE',502);}
  const reader=response.body?.getReader();if(!reader)reviewError('The provider response was empty.','PROVIDER_RESPONSE_INVALID',502);
  const chunks=[];let size=0;
  try{for(;;){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>1048576){await reader.cancel();reviewError('The provider response exceeded the supported size.','PROVIDER_RESPONSE_TOO_LARGE',502);}chunks.push(item.value);}}
  catch(error){if(error.reviews)throw error;reviewError('The provider response could not be read completely.','PROVIDER_UNAVAILABLE',502);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{reviewError('The provider response was not valid complete JSON.','PROVIDER_RESPONSE_INVALID',502);}
}
export async function fetchGoogleReviews(env,config,{fetcher=fetch,now=new Date()}={}){
  if(!env?.GOOGLE_PLACES_API_KEY)reviewError('Google Places credentials are not configured.','NEEDS_CREDENTIALS',409);
  if(!/^[A-Za-z0-9_-]{3,255}$/.test(config.placeId||''))reviewError('Configure the exact Google Place ID.');
  const target='https://places.googleapis.com/v1/places/'+encodeURIComponent(config.placeId);
  const raw=await fetchJson(fetcher,target,{'X-Goog-Api-Key':env.GOOGLE_PLACES_API_KEY,'X-Goog-FieldMask':'id,displayName,rating,userRatingCount,reviews,googleMapsUri,attributions'});
  if(!plain(raw)||raw.id!==config.placeId||!Array.isArray(raw.reviews??[])||(raw.reviews?.length||0)>5)reviewError('The provider returned a different place or an unsupported review sample.','PROVIDER_RESPONSE_INVALID',502);
  const reviews=(raw.reviews||[]).map(item=>{
    if(!plain(item)||typeof item.name!=='string'||!item.name.startsWith(`places/${config.placeId}/reviews/`)||item.name.length>800||!plain(item.authorAttribution))reviewError('A Google review reference or author could not be verified.','PROVIDER_RESPONSE_INVALID',502);
    const sourceUrl=googleUri(item.googleMapsUri),authorUrl=googleUri(item.authorAttribution.uri);if(!sourceUrl)reviewError('The review did not include its required official source link.','PROVIDER_RESPONSE_INVALID',502);
    if(item.authorAttribution.uri!=null&&!authorUrl)reviewError('The provided Google author attribution link could not be displayed safely.','PROVIDER_RESPONSE_INVALID',502);
    const avatarUrl=photoUri(item.authorAttribution.photoUri,'google');if(item.authorAttribution.photoUri!=null&&!avatarUrl)reviewError('The provided Google author attribution image could not be displayed safely.','PROVIDER_RESPONSE_INVALID',502);
    const originalText=nullableText(item.originalText?.text),displayText=nullableText(item.text?.text),visit=item.visitDate;
    if(visit&&(!Number.isInteger(visit.year)||visit.year<1||visit.year>9999||!Number.isInteger(visit.month)||visit.month<1||visit.month>12))reviewError('The review visit date could not be verified.','PROVIDER_RESPONSE_INVALID',502);
    return {id:item.name,provider:'google',author:text(item.authorAttribution.displayName,200,false),authorUrl,avatarUrl,rating:stars(item.rating),title:null,text:displayText||originalText||'',originalText,language:nullableText(item.text?.languageCode,30),originalLanguage:nullableText(item.originalText?.languageCode,30),publishedAt:stamp(item.publishTime),sourceUrl,visitMonth:visit?`${visit.year}-${String(visit.month).padStart(2,'0')}`:null};
  });
  if(new Set(reviews.map(review=>review.id)).size!==reviews.length)reviewError('The provider repeated a review identifier.','PROVIDER_RESPONSE_INVALID',502);
  if(!Array.isArray(raw.attributions??[]))reviewError('The provider attribution list could not be verified.','PROVIDER_RESPONSE_INVALID',502);
  const attributions=(raw.attributions||[]).map(item=>({label:text(item.provider,200,false),url:attributionUrl(item.providerUri)}));
  return {provider:'google',businessName:text(raw.displayName?.text,300,false),rating:raw.rating===undefined?null:stars(raw.rating),totalReviews:total(raw.userRatingCount),reviews,checkedAt:now.toISOString(),expiresAt:null,source:'Google Maps Places API',sourceUrl:googleUri(raw.googleMapsUri)||config.listingUrl,selection:'Up to five reviews selected and ordered by Google Maps relevance. No rating filter is applied.',limit:5,hasMore:null,storage:'live_only',attributions};
}
export async function fetchTrustpilotReviews(env,config,{fetcher=fetch,now=new Date()}={}){
  if(!env?.TRUSTPILOT_API_KEY)reviewError('Trustpilot credentials are not configured.','NEEDS_CREDENTIALS',409);
  if(!/^[a-f0-9]{24}$/.test(config.businessUnitId||''))reviewError('Configure the exact Trustpilot business unit ID.');
  const root='https://api.trustpilot.com/v1/business-units/'+config.businessUnitId,headers={apikey:env.TRUSTPILOT_API_KEY};
  const details=await fetchJson(fetcher,root,headers),raw=await fetchJson(fetcher,root+'/reviews?perPage=20&page=1&orderBy=createdat.desc',headers);
  if(!plain(details)||details.id!==config.businessUnitId||!plain(raw)||!Array.isArray(raw.reviews)||raw.reviews.length>20)reviewError('The Trustpilot business identity or review page could not be verified.','PROVIDER_RESPONSE_INVALID',502);
  const listing=config.listingUrl||config.reviewUrl,domain=listing?new URL(listing).pathname.split('/')[2].toLowerCase().replace(/^www\./,''):null;
  if(domain&&(typeof details.name?.identifying!=='string'||details.name.identifying.toLowerCase().replace(/^www\./,'')!==domain))reviewError('The Trustpilot business ID does not match the configured listing domain.','PROVIDER_IDENTITY_MISMATCH',502);
  const reviews=raw.reviews.map(item=>{
    if(!plain(item)||!/^[a-f0-9]{24}$/i.test(item.id||'')||!plain(item.consumer)||typeof item.consumer.displayName!=='string')reviewError('The Trustpilot review identity or author could not be verified.','PROVIDER_RESPONSE_INVALID',502);
    return {id:item.id,provider:'trustpilot',author:text(item.consumer.displayName,200,false),authorUrl:/^[a-f0-9]{24}$/i.test(item.consumer.id||'')?'https://www.trustpilot.com/users/'+item.consumer.id:null,avatarUrl:photoUri(item.consumer.imageUrl,'trustpilot'),rating:stars(item.stars),title:nullableText(item.title,500),text:item.text===null?'':text(item.text),originalText:null,language:nullableText(item.language,30),originalLanguage:null,publishedAt:stamp(item.createdAt),sourceUrl:'https://www.trustpilot.com/reviews/'+item.id,visitMonth:null};
  });
  if(new Set(reviews.map(review=>review.id)).size!==reviews.length)reviewError('The provider repeated a review identifier.','PROVIDER_RESPONSE_INVALID',502);
  const count=total(details.numberOfReviews?.total),rating=details.score?.trustScore==null||details.score.trustScore===0&&count===0?null:stars(details.score.trustScore);
  if(count===0&&reviews.length)reviewError('The provider returned conflicting review counts.','PROVIDER_RESPONSE_INVALID',502);
  return {provider:'trustpilot',businessName:text(details.displayName,300,false),rating,totalReviews:count,reviews,checkedAt:now.toISOString(),expiresAt:new Date(now.getTime()+24*60*60*1000).toISOString(),source:'Trustpilot Business Units API',sourceUrl:config.listingUrl||config.reviewUrl,selection:'Latest 20 reviews ordered by provider creation time, newest first. No rating or language filter is applied.',limit:20,hasMore:reviews.length===20?true:false,storage:'expires_within_24_hours',attributions:[{label:'Trustpilot',url:config.listingUrl||config.reviewUrl}]};
}
