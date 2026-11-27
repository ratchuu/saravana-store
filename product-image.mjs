export const imagePath='/product-images/';
export const maxImageBytes=5*1024*1024;
export const maxImageUrl=2048;
export const text=(form,key)=>{
 const value=form.get(key);
 return typeof value==='string'?value:'';
};
const invalid=message=>Object.assign(new Error(message),{code:400});
const allowedImage='Choose a JPG, PNG, or WebP image up to 5 MB.';
const pngSignature=Buffer.from('89504e470d0a1a0a','hex');
function imageType(bytes){
 if(bytes.length>=24&&bytes.subarray(0,8).equals(pngSignature)&&bytes.toString('ascii',12,16)==='IHDR')return 'image/png';
 if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.length>=16&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16)))return 'image/webp';
 return null;
}
function remoteImageUrl(value){
 let url;
 try{url=new URL(value);}catch{throw invalid('Enter a direct HTTPS image URL.');}
 if(value.length>maxImageUrl||url.href.length>maxImageUrl||url.protocol!=='https:'||url.username||url.password)throw invalid('Enter a direct HTTPS image URL without a username or password.');
 url.hash='';
 return url.href;
}
export async function productImageChange(form){
 const file=form.get('imageFile');
 if(typeof file==='string'&&file.trim())throw invalid(allowedImage);
 const hasFile=file instanceof File&&!!(file.name||file.size);
 const link=text(form,'imageUrl').trim(), remove=text(form,'removeImage')==='1';
 if(Number(hasFile)+Number(!!link)+Number(remove)>1)throw invalid('Choose only one image action: upload, use a URL, or remove the current image.');
 if(remove)return {kind:'remove'};
 if(link)return {kind:'link',url:remoteImageUrl(link)};
 if(!hasFile)return {kind:'keep'};
 if(!file.size||file.size>maxImageBytes)throw invalid(allowedImage);
 const bytes=Buffer.from(await file.arrayBuffer()), mime=imageType(bytes);
 if(!mime)throw invalid(allowedImage);
 return {kind:'upload',bytes,mime};
}
