import {createHmac,timingSafeEqual} from 'node:crypto';
import {billName,billPdf} from './billing.mjs';

export function whatsappNumber(value){
 const raw=value.trim();
 if(!/^[+\d ()-]+$/.test(raw))return null;
 const compact=raw.replace(/[ ()-]/g,'');
 if(/^[6-9]\d{9}$/.test(compact))return `91${compact}`;
 if(/^91[6-9]\d{9}$/.test(compact))return compact;
 if(/^\+[1-9]\d{7,14}$/.test(compact))return compact.slice(1);
 return null;
}
const ids=/^[a-f\d-]{36}$/;
const messageStates={queued:'Queued',processing:'Preparing to send',submitted:'Accepted by WhatsApp',sent:'Sent',delivered:'Delivered',read:'Read',failed:'Could not send or deliver',unconfirmed:'Send not confirmed',skipped:'Not sent: order cancelled'};
export const whatsappState=state=>Object.hasOwn(messageStates,state)?messageStates[state]:'';
const rank={submitted:1,sent:2,delivered:3,read:4};
const eq=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const providerCode=value=>/^\d{1,10}$/.test(String(value))?String(value):null;
class SendError extends Error{
 constructor(code,uncertain=false){super('WhatsApp request did not complete');this.providerCode=code;this.uncertain=uncertain;}
}

export function createWhatsAppBills(db,env=process.env,sendRequest=fetch){
 const {WHATSAPP_ACCESS_TOKEN:token,WHATSAPP_PHONE_NUMBER_ID:phoneId,WHATSAPP_GRAPH_VERSION:version,WHATSAPP_TEMPLATE_NAME:template,WHATSAPP_TEMPLATE_LANGUAGE:language='en',WHATSAPP_APP_SECRET:appSecret,WHATSAPP_WEBHOOK_VERIFY_TOKEN:verifyToken}=env;
 const enabled=Boolean(token&&/^\d{5,25}$/.test(phoneId||'')&&/^v\d{1,3}\.\d{1,2}$/.test(version||'')&&/^[a-z0-9_]{1,512}$/.test(template||'')&&/^[a-z]{2,3}(?:_[A-Za-z]{2,4})?$/.test(language));
 const webhookEnabled=Boolean(enabled&&appSecret&&verifyToken);
 const url=`https://graph.facebook.com/${version}/${phoneId}`;
 let running=false;
 async function api(endpoint,body,submitting=false){
  let response,data;
  try{
   response=await sendRequest(`${url}/${endpoint}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,...(typeof body==='string'?{'Content-Type':'application/json'}:{})},body,redirect:'error',signal:AbortSignal.timeout(15000)});
   data=await response.json();
  }catch{
   throw new SendError(null,submitting&&(!response||response.ok||response.status>=500));
  }
  if(!response.ok)throw new SendError(providerCode(data?.error?.code),submitting&&response.status>=500);
  return data;
 }
 async function send(order,recipient){
  const pdf=await billPdf(order), filename=billName(order);
  const form=new FormData();
  form.set('messaging_product','whatsapp');
  form.set('type','application/pdf');
  form.set('file',new Blob([pdf],{type:'application/pdf'}),filename);
  const uploaded=await api('media',form);
  if(typeof uploaded?.id!=='string'||!uploaded.id)throw new SendError(null);
  const result=await api('messages',JSON.stringify({
   messaging_product:'whatsapp',recipient_type:'individual',to:recipient,type:'template',biz_opaque_callback_data:order.id,
   template:{name:template,language:{code:language},components:[{type:'header',parameters:[{type:'document',document:{id:uploaded.id,filename}}]}]}
  }),true);
  const id=result?.messages?.[0]?.id;
  if(typeof id!=='string'||!id||id.length>256)throw new SendError(null,true);
  return id;
 }
 function finish(id,state,code=null){
  db.prepare("UPDATE whatsapp_bills SET state=?,error_code=?,updated=CURRENT_TIMESTAMP WHERE order_id=? AND state='processing'").run(state,code,id);
 }
 async function flush(){
  if(!enabled||running)return;
  running=true;
  try{
   const job=db.prepare("UPDATE whatsapp_bills SET state='processing',updated=CURRENT_TIMESTAMP WHERE order_id=(SELECT order_id FROM whatsapp_bills WHERE state='queued' ORDER BY created,rowid LIMIT 1) RETURNING *").get();
   if(!job)return;
   const order=db.prepare('SELECT * FROM orders WHERE id=?').get(job.order_id);
   if(!order||order.status==='Cancelled'){finish(job.order_id,'skipped');return;}
   try{
    const messageId=await send(order,job.recipient);
    db.prepare("UPDATE whatsapp_bills SET message_id=COALESCE(message_id,?),state=CASE WHEN state='processing' THEN 'submitted' ELSE state END,updated=CURRENT_TIMESTAMP WHERE order_id=?").run(messageId,job.order_id);
   }catch(error){
    if(!(error instanceof SendError))console.error('WhatsApp bill worker failed to prepare a bill.');
    finish(job.order_id,error.uncertain?'unconfirmed':'failed',error.providerCode??null);
   }
  }catch{console.error('WhatsApp bill queue could not be processed.');}
  finally{running=false;}
 }
 if(enabled){
  // If a restart interrupted the API call, don't risk sending the same bill twice.
  db.exec("UPDATE whatsapp_bills SET state='unconfirmed',updated=CURRENT_TIMESTAMP WHERE state='processing'");
  setInterval(()=>{void flush();},2000).unref();
 }
 function enqueue(id,recipient){
  db.prepare("INSERT INTO whatsapp_bills(order_id,recipient,state) VALUES(?,?,'queued')").run(id,recipient);
 }
 function statusFor(id){
  return db.prepare('SELECT state,error_code FROM whatsapp_bills WHERE order_id=?').get(id);
 }
 function applyStatus(event){
  const {id,status,biz_opaque_callback_data:orderId}=event||{};
  if(typeof id!=='string'||!id||id.length>256||!['sent','delivered','read','failed'].includes(status))return;
  let row=db.prepare('SELECT * FROM whatsapp_bills WHERE message_id=?').get(id);
  if(!row&&typeof orderId==='string'&&ids.test(orderId)){
   row=db.prepare("SELECT * FROM whatsapp_bills WHERE order_id=? AND message_id IS NULL AND state IN ('processing','unconfirmed')").get(orderId);
  }
  if(!row)return;
  if(status==='failed'&&['delivered','read'].includes(row.state))return;
  if(status==='sent'&&row.state==='failed')return;
  if(status!=='failed'&&(rank[row.state]||0)>=rank[status])return;
  const code=status==='failed'?providerCode(event.errors?.[0]?.code):null;
  db.prepare('UPDATE whatsapp_bills SET message_id=COALESCE(message_id,?),state=?,error_code=?,updated=CURRENT_TIMESTAMP WHERE order_id=?').run(id,status,code,row.order_id);
 }
 async function webhook(req,res,query){
  const reply=(code,body='')=>res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'}).end(body);
  if(!webhookEnabled)return reply(404);
  if(req.method==='GET'){
   const supplied=query.get('hub.verify_token')||'', challenge=query.get('hub.challenge')||'';
   if(query.get('hub.mode')==='subscribe'&&/^\d{1,100}$/.test(challenge)&&eq(Buffer.from(supplied),Buffer.from(verifyToken)))return reply(200,challenge);
   return reply(403);
  }
  if(req.method!=='POST')return reply(405);
  const signature=req.headers['x-hub-signature-256'];
  if(typeof signature!=='string'||!/^sha256=[0-9a-f]{64}$/i.test(signature))return reply(403);
  const chunks=[];let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
   size+=chunk.length;
   if(size>512*1024){req.resume();return reply(413);}
   chunks.push(chunk);
  }
  const body=Buffer.concat(chunks), digest=createHmac('sha256',appSecret).update(body).digest();
  if(!eq(Buffer.from(signature.slice(7),'hex'),digest))return reply(403);
  let payload;
  try{payload=JSON.parse(body.toString());}catch{return reply(400);}
  if(payload?.object==='whatsapp_business_account'&&Array.isArray(payload.entry)){
   for(const entry of payload.entry)for(const change of (Array.isArray(entry?.changes)?entry.changes:[])){
    const value=change?.value;
    if(change?.field!=='messages'||String(value?.metadata?.phone_number_id)!==phoneId||!Array.isArray(value.statuses))continue;
    for(const event of value.statuses)applyStatus(event);
   }
  }
  return reply(200);
 }
 return {enabled,webhookEnabled,enqueue,statusFor,webhook,kick:()=>{if(enabled)setImmediate(()=>{void flush();});}};
}
