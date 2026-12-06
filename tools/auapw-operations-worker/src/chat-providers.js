/** Fixed, server-configured inference transports. No tools, provider storage,
 * endpoint overrides, automatic retries, or client-supplied model credentials. */
import { AI_MODEL } from './ai.js';

const PROVIDERS=Object.freeze([{id:'built_in',label:'AUAPW Assistant'},{id:'openai',label:'OpenAI'},{id:'anthropic',label:'Claude'}]);
const MODEL=/^[a-z0-9][a-z0-9._:/-]{0,159}$/i;
const MAX_BYTES=128000;
const DEADLINE={built_in:25000,openai:12000,anthropic:12000};
function fail(code='CHAT_UNAVAILABLE',status=503){const error=new Error(code==='CHAT_TIMEOUT'?'The assistant did not finish within the response limit.':'The selected assistant could not provide a verified reply.');error.code=code;error.status=status;error.chat=true;throw error;}
function secret(value){return typeof value==='string'&&value.trim().length>=8&&value.trim().length<=2000&&!/[\s\u0000-\u001f\u007f]/.test(value.trim())?value.trim():null;}
function model(value){return typeof value==='string'&&MODEL.test(value.trim())?value.trim():null;}
function config(env,id){
 if(id==='built_in')return {ready:typeof env?.AI?.run==='function',model:AI_MODEL};
 const prefix=id==='openai'?'OPENAI':id==='anthropic'?'ANTHROPIC':null;
 if(!prefix)return null;
 const key=secret(env?.[prefix+'_API_KEY']),name=model(env?.[prefix+'_CHAT_MODEL']);return {ready:!!key&&!!name,key,model:name};
}
export function chatProviders(env){return PROVIDERS.map(provider=>{const ready=config(env,provider.id).ready;return {...provider,configured:ready,available:ready,reason:ready?(provider.id==='built_in'?'Ready':'Configured; connectivity is checked when you send.'):provider.id==='built_in'?'The built-in assistant binding is unavailable.':'An administrator must configure the provider credential and an explicit compatible model securely.'};});}
export function chatDefaultProvider(env){const available=chatProviders(env).filter(provider=>provider.available),selected=typeof env?.CHAT_DEFAULT_PROVIDER==='string'?env.CHAT_DEFAULT_PROVIDER.trim():'';return available.find(provider=>provider.id===selected)?.id||available.find(provider=>provider.id==='built_in')?.id||available[0]?.id||'built_in';}
export function chatProvider(env,id){return chatProviders(env).find(provider=>provider.id===id)||null;}
function schema(mode){return {type:'object',additionalProperties:false,properties:{reply:{type:'string'},emailDraft:{type:'object',additionalProperties:false,properties:{subject:{type:'string'},body:{type:'string'}},required:['subject','body']}},required:['reply',...(['email','follow_up'].includes(mode)?['emailDraft']:[])]};}
async function jsonResponse(response){
 if(!response?.ok){try{await response?.body?.cancel();}catch{}fail();}
 const length=Number(response.headers?.get('content-length'));if(Number.isFinite(length)&&length>MAX_BYTES){try{await response.body?.cancel();}catch{}fail('CHAT_INVALID_OUTPUT',502);}
 if(!response.body?.getReader)fail('CHAT_INVALID_OUTPUT',502);
 const reader=response.body.getReader(),decoder=new TextDecoder();let size=0,text='';
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();fail('CHAT_INVALID_OUTPUT',502);}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}
 finally{reader.releaseLock();}
 try{return JSON.parse(text);}catch{fail('CHAT_INVALID_OUTPUT',502);}
}
function parsed(value){if(typeof value==='string'){if(value.length>MAX_BYTES)fail('CHAT_INVALID_OUTPUT',502);try{return JSON.parse(value);}catch{fail('CHAT_INVALID_OUTPUT',502);}}return value;}
export async function runChatProvider(env,id,{system,context,mode},{timeoutMs,fetcher=globalThis.fetch}={}){
 const selected=config(env,id);if(!selected?.ready)fail();
 const controller=new AbortController(),timeout=Math.max(1,Math.min(DEADLINE[id],Number(timeoutMs)||DEADLINE[id]));let timer;
 const operation=async()=>{
  if(id==='built_in'){
   const response=await env.AI.run(AI_MODEL,{messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(context)}],temperature:0.2,max_tokens:2200,stream:false,response_format:{type:'json_schema',json_schema:schema(mode)}});
   return parsed(response?.response);
  }
  if(typeof fetcher!=='function')fail();
  const request=id==='openai'?{
   url:'https://api.openai.com/v1/chat/completions',headers:{Authorization:'Bearer '+selected.key,'content-type':'application/json'},
   body:{model:selected.model,messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(context)}],max_completion_tokens:2200,stream:false,store:false,response_format:{type:'json_schema',json_schema:{name:'auapw_staff_reply',strict:false,schema:schema(mode)}}},
  }:{
   url:'https://api.anthropic.com/v1/messages',headers:{'x-api-key':selected.key,'anthropic-version':'2023-06-01','content-type':'application/json'},
   body:{model:selected.model,system,messages:[{role:'user',content:JSON.stringify(context)}],max_tokens:2200,stream:false,output_config:{format:{type:'json_schema',schema:schema(mode)}}},
  };
  const response=await jsonResponse(await fetcher(request.url,{method:'POST',headers:request.headers,body:JSON.stringify(request.body),signal:controller.signal,redirect:'error'}));
  if(id==='openai'){
   const choice=response?.choices?.[0];
   if(!Array.isArray(response?.choices)||response.choices.length!==1||choice.finish_reason!=='stop'||choice.message?.role!=='assistant'||typeof choice.message.content!=='string'||choice.message.refusal||choice.message.tool_calls||choice.message.function_call)fail('CHAT_INVALID_OUTPUT',502);
   return parsed(choice.message.content);
  }
  if(response?.role!=='assistant'||response?.type!=='message'||response?.stop_reason!=='end_turn'||!Array.isArray(response.content)||!response.content.length||response.content.length>8||response.content.some(block=>!block||!['text','thinking','redacted_thinking'].includes(block.type)))fail('CHAT_INVALID_OUTPUT',502);
  const text=response.content.filter(block=>block.type==='text');if(!text.length||text.some(block=>typeof block.text!=='string'))fail('CHAT_INVALID_OUTPUT',502);
  return parsed(text.map(block=>block.text).join(''));
 };
 try{return await Promise.race([operation(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();const error=new Error('The assistant did not finish within the response limit.');error.code='CHAT_TIMEOUT';error.chat=true;error.status=504;reject(error);},timeout);})]);}
 catch(error){controller.abort();if(['CHAT_TIMEOUT','CHAT_INVALID_OUTPUT'].includes(error?.code))throw error;fail();}
 finally{if(timer)clearTimeout(timer);}
}
