import PDFDocument from 'pdfkit';
import {readFileSync} from 'node:fs';

const formatINR=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const formatUSD=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
export const money=(n,currency='INR')=>(currency==='USD'?formatUSD:formatINR).format(n/100);
export const billName=order=>`saravana-store-bill-${order.id}.pdf`;
export const billUrl=order=>`/orders/${encodeURIComponent(order.id)}/bill.pdf`;
const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const font=(pkg,file)=>readFileSync(new URL(import.meta.resolve(`@fontsource/${pkg}/files/${file}.woff`)));
const regular=font('noto-sans','noto-sans-latin-400-normal');
const bold=font('noto-sans','noto-sans-latin-700-normal');
const rupee=font('noto-sans','noto-sans-latin-ext-400-normal');
const rupeeBold=font('noto-sans','noto-sans-latin-ext-700-normal');
const hindi=font('noto-sans-devanagari','noto-sans-devanagari-devanagari-400-normal');
const segmenter=new Intl.Segmenter('en-IN',{granularity:'grapheme'});
const devanagari=/\p{Script=Devanagari}/u;
const clean=value=>String(value??'').replace(/[\p{Cc}\p{Cf}\s]+/gu,' ').trim();
const graphemes=value=>Array.from(segmenter.segment(value),part=>part.segment);
const ink='#18382b', accent='#25553b', muted='#4d6254', line='#dfe7dc', background='#edf4e9';

function nameRuns(value){
 const runs=[];
 for(const part of graphemes(value)){
  const face=devanagari.test(part)?'Hindi':part==='₹'?'Rupee':'Regular', last=runs.at(-1);
  if(last?.face===face)last.text+=part;
  else runs.push({text:part,face});
 }
 return runs;
}
function wrapName(doc,value,width){
 const raw=clean(value)||'Product', lines=[];
 const size=str=>nameRuns(str).reduce((n,run)=>n+doc.font(run.face).fontSize(10).widthOfString(run.text),0);
 let current='';
 for(const word of raw.split(' ')){
  const next=current?`${current} ${word}`:word;
  if(size(next)<=width){current=next;continue;}
  if(current)lines.push(current);
  current='';
  for(const part of graphemes(word)){
   if(current&&size(current+part)>width){lines.push(current);current='';}
   current+=part;
  }
 }
 if(current)lines.push(current);
 return lines;
}

export function billPdf(order){
 return new Promise((resolve,reject)=>{
  const doc=new PDFDocument({size:'A4',margin:46,bufferPages:true,info:{Title:'Saravana Store order bill',Author:'Saravana Store'}});
  const chunks=[];
  doc.on('data',chunk=>chunks.push(chunk));
  doc.once('end',()=>resolve(Buffer.concat(chunks)));
  doc.once('error',reject);
  try{
   doc.registerFont('Regular',regular).registerFont('Bold',bold).registerFont('Hindi',hindi).registerFont('Rupee',rupee).registerFont('RupeeBold',rupeeBold);
   const left=46, right=doc.page.width-46, width=right-left;
   const nameX=left+12, nameWidth=240, qtyX=304, qtyWidth=30, unitX=342, unitWidth=85, totalX=435, totalWidth=right-447;
   const currency=order.currency==='USD'?'USD':'INR';
   const amount=n=>money(n,currency), items=JSON.parse(order.items);
   const placed=new Date(order.created), date=Number.isNaN(+placed)?'Date not recorded':`${dateFormat.format(placed)} IST`;
   const paymentNote=order.status==='Cancelled'?'Order cancelled. Do not collect payment.':'Cash on delivery. This bill is not proof of payment.';
   const text=(value,x,y,{size=10,face='Regular',color=ink,...options}={})=>{
    doc.font(face).fontSize(size).fillColor(color).text(value,x,y,{lineBreak:false,...options});
   };
   const rightText=(value,x,y,w,opts={})=>{
    const face=opts.face||'Regular';
    let size=opts.size||10;
    const parts=value.startsWith('₹')?[{value:'₹',face:face==='Bold'?'RupeeBold':'Rupee'},{value:value.slice(1),face}]:[{value,face}];
    const measure=()=>parts.map(part=>doc.font(part.face).fontSize(size).widthOfString(part.value));
    let widths=measure(), combined=widths.reduce((sum,n)=>sum+n,0);
    if(combined>w){size*=w/combined;widths=measure();combined=widths.reduce((sum,n)=>sum+n,0);}
    let next=x+w-combined;
    for(const [i,part] of parts.entries()){
     text(part.value,next,y,{...opts,size,face:part.face});
     next+=widths[i];
    }
   };
   const rule=y=>doc.moveTo(left,y).lineTo(right,y).lineWidth(0.7).strokeColor(line).stroke();
   let y;
   function pageHeader(first){
    text('SARAVANA STORE',left,45,{size:10,face:'Bold',color:accent,characterSpacing:1.25});
    text(first?'Order bill':'Order bill - continued',left,64,{size:first?30:21,face:'Bold'});
    if(first){
     text('ORDER REFERENCE',left,111,{size:8,face:'Bold',color:muted,characterSpacing:0.7});
     text(order.id,left,126,{size:10});
     text('PLACED',left+286,111,{size:8,face:'Bold',color:muted,characterSpacing:0.7});
     text(date,left+286,126,{size:10});
     text(paymentNote,left,150,{size:9,color:muted});
     y=175;
    }else{
     text(order.id,left,95,{size:9,color:muted});
     y=122;
    }
    doc.roundedRect(left,y,width,26,5).fill(background);
    const heading={size:8.5,face:'Bold',color:accent};
    text('ITEM',nameX,y+7,heading);
    rightText('QTY',qtyX,y+7,qtyWidth,heading);
    rightText('UNIT PRICE',unitX,y+7,unitWidth,heading);
    rightText('AMOUNT',totalX,y+7,totalWidth,heading);
    y+=28;
   }
   const bottom=doc.page.height-102;
   pageHeader(true);
   const rows=items.map(item=>{
    const names=wrapName(doc,item.name,nameWidth);
    return {item,names,height:Math.max(27,names.length*15+12)};
   });
   for(const [index,{item,names,height}] of rows.entries()){
    const reserve=rows.length-index<=2?90+(rows[index+1]?.height||0):0;
    if(y+height+reserve>bottom){doc.addPage();pageHeader(false);}
    for(const [i,value] of names.entries()){
     let x=nameX;
     for(const run of nameRuns(value)){
      text(run.text,x,y+6+i*15,{face:run.face});
      x+=doc.widthOfString(run.text);
     }
    }
    rightText(String(item.qty),qtyX,y+6,qtyWidth);
    rightText(amount(item.price),unitX,y+6,unitWidth);
    rightText(amount(item.price*item.qty),totalX,y+6,totalWidth,{face:'Bold'});
    y+=height;
    rule(y);
   }

   const totalsLeft=right-232;
   text('Delivery',totalsLeft,y+16,{color:muted});
   rightText('Free',totalX,y+16,totalWidth,{color:muted});
   doc.roundedRect(totalsLeft-12,y+38,right-totalsLeft+12,37,7).fill(background);
   text(`Order total (${currency})`,totalsLeft,y+49,{size:11,face:'Bold'});
   rightText(amount(order.total),totalX-16,y+46,totalWidth+16,{size:15,face:'Bold',color:accent});
   const count=doc.bufferedPageRange().count;
   for(let i=0;i<count;i++){
    doc.switchToPage(i);
    const footer=doc.page.height-61;
    rule(footer-9);
    text('Saravana Store  /  Order bill',left,footer,{size:8,color:muted});
    rightText(`${i+1} / ${count}`,right-70,footer,70,{size:8,color:muted});
   }
   doc.end();
  }catch(error){doc.destroy();reject(error);}
 });
}
