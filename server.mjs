import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID, timingSafeEqual,createHash} from 'node:crypto';
import {imagePath,maxImageBytes,maxImageUrl,productImageChange,text} from './product-image.mjs';
import {billName,billPdf,billUrl,money} from './billing.mjs';
import {createWhatsAppBills,whatsappNumber,whatsappState} from './whatsapp-bills.mjs';
const prod=process.env.NODE_ENV==='production', demo=process.argv.includes('--demo');
if(prod&&demo)throw Error('Demo mode is local only. Use npm start in production.');
const secret=demo?'local-demo-only':(process.env.ADMIN_PASSWORD||'');
const dir=process.env.DATA_DIR||'data', origin=demo?undefined:process.env.PUBLIC_ORIGIN;
if(prod&&(!origin?.startsWith('https://')||secret.length<24||!process.env.DATA_DIR)) throw Error('Set PUBLIC_ORIGIN (HTTPS), DATA_DIR and a strong ADMIN_PASSWORD (24+ characters).');
mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(join(dir,'store.sqlite'));
db.exec('BEGIN IMMEDIATE');
try{
 db.exec(`CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,unit TEXT NOT NULL,icon TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>0),stock INTEGER NOT NULL CHECK(stock>=0),image_url TEXT);
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,name TEXT,phone TEXT,address TEXT,items TEXT,total INTEGER,status TEXT,created TEXT,currency TEXT NOT NULL DEFAULT 'INR');
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS product_images(id TEXT PRIMARY KEY,media_type TEXT NOT NULL,bytes BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS whatsapp_bills(order_id TEXT PRIMARY KEY,recipient TEXT NOT NULL,state TEXT NOT NULL,message_id TEXT UNIQUE,error_code TEXT,created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS whatsapp_bills_queue ON whatsapp_bills(state,created);`);
 if(!db.prepare('PRAGMA table_info(settings)').all().some(col=>col.name==='value'))db.exec('ALTER TABLE settings ADD COLUMN value TEXT');
 if(!db.prepare('PRAGMA table_info(products)').all().some(col=>col.name==='image_url'))db.exec('ALTER TABLE products ADD COLUMN image_url TEXT');
 db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('store_name','Saravana Store')").run();
 if(!db.prepare('PRAGMA table_info(orders)').all().some(col=>col.name==='currency')){
  db.exec("ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD'");
  if(db.prepare('SELECT 1 FROM products LIMIT 1').get())db.prepare("INSERT OR IGNORE INTO settings(key) VALUES('review-inr-prices')").run();
 }
 db.exec('COMMIT');
}catch(e){db.exec('ROLLBACK');throw e;}
const seedDemoCatalog=!prod||process.env.SEED_DEMO_CATALOG==='true';
if(seedDemoCatalog&&!db.prepare("SELECT 1 FROM settings WHERE key='seeded'").get()){
 db.exec('BEGIN');
 const insert=db.prepare('INSERT INTO products(name,category,unit,icon,price,stock) VALUES(?,?,?,?,?,?)');
 for(const p of [['Avocado','Produce','each','🥑',12900,25],['Strawberries','Produce','250 g','🍓',14900,20],['Broccoli','Produce','1 head','🥦',8500,30],['Oranges','Produce','1 kg bag','🍊',11900,25],['Free-range eggs','Dairy & eggs','12 count','🥚',13900,25],['Whole milk','Dairy & eggs','1 litre','🥛',6900,20],['Sourdough loaf','Bakery','1 loaf','🍞',22900,15],['Long-grain rice','Pantry','1 kg bag','🍚',9900,30]]) insert.run(...p);
 db.exec("INSERT INTO settings(key) VALUES('seeded'); COMMIT");
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const whatsapp=createWhatsAppBills(db);
const status=['Received','Preparing','Out for delivery','Delivered','Cancelled'];
const hash=s=>createHash('sha256').update(s).digest();
const css=readFileSync(new URL('./style.css',import.meta.url));
const clientJs=readFileSync(new URL('./client.js',import.meta.url));
const err=(code,message)=>Object.assign(Error(message),{code});
const field=(f,k,max)=>{const s=text(f,k).trim();if(!s||s.length>max)throw err(400,`Check the ${k} field.`);return s;};
const number=(f,k,min,max)=>{const s=field(f,k,12),n=Number(s);if(!/^\d+$/.test(s)||n<min||n>max)throw err(400,`Check the ${k} field.`);return n;};
const button=(url,label,hidden='')=>`<form method="post" action="${url}">${hidden}<button>${label}</button></form>`;
const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
const storeFields=['store_name','store_address','store_phone','store_whatsapp','store_email'];
function storeDetails(){
 const saved=Object.fromEntries(db.prepare(`SELECT key,value FROM settings WHERE key IN (${storeFields.map(()=>'?').join(',')})`).all(...storeFields).map(row=>[row.key,row.value||'']));
 return {store_name:saved.store_name||'Saravana Store',store_address:saved.store_address||'',store_phone:saved.store_phone||'',store_whatsapp:saved.store_whatsapp||'',store_email:saved.store_email||''};
}
function phoneHref(value){
 const compact=value.replace(/[^+\d]/g,'');
 return /^\+?\d{7,15}$/.test(compact)?`tel:${compact}`:'';
}
function whatsappHref(value){
 let compact=value.replace(/\D/g,'');
 if(/^[6-9]\d{9}$/.test(compact))compact=`91${compact}`;
 return /^[1-9]\d{7,14}$/.test(compact)?`https://wa.me/${compact}`:'';
}
function storeDetailsForm(details,values={}){
 const value=key=>esc(values[key]??details[key]??'');
 return `<form class="store-details-form stack" method="post" action="/admin/store">
  <label>Store name<input name="store_name" required maxlength="100" value="${value('store_name')}" autocomplete="organization"></label>
  <label>Store address<textarea name="store_address" maxlength="500" rows="3" autocomplete="street-address" placeholder="Street, locality, city, state and PIN code">${value('store_address')}</textarea></label>
  <div class="store-contact-fields">
   <label>Phone number<input name="store_phone" type="tel" maxlength="40" value="${value('store_phone')}" autocomplete="tel" placeholder="+91 98765 43210"></label>
   <label>WhatsApp number<input name="store_whatsapp" type="tel" maxlength="40" value="${value('store_whatsapp')}" placeholder="+91 98765 43210"></label>
   <label>Email address<input name="store_email" type="email" maxlength="160" value="${value('store_email')}" autocomplete="email" placeholder="shop@example.com"></label>
  </div>
  <button>Save store details</button>
 </form>`;
}
const product=id=>db.prepare('SELECT * FROM products WHERE id=?').get(id);
const maxProductPrice=1_000_000; // paise
const maxProductStock=1_000_000;
const productFieldNames=['name','price','stock','category','unit','icon','imageUrl','removeImage'];
function priceInPaise(form){
 const parts=/^(\d{0,5})(?:\.(\d{1,2}))?$/.exec(text(form,'price').trim());
 const paise=parts?Number(parts[1])*100+Number((parts[2]||'').padEnd(2,'0')):0;
 if(paise<1||paise>maxProductPrice)throw err(400,`Enter a price from ${money(1)} to ${money(maxProductPrice)} with up to two decimal places.`);
 return paise;
}
function photo(url,alt='',className=''){
 return `<img src="${esc(url)}" alt="${esc(alt)}" class="${className}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
}
async function readForm(req, allowFiles){
 const contentType=req.headers['content-type']||'', mediaType=contentType.split(';',1)[0].trim().toLowerCase();
 const multipart=allowFiles&&mediaType==='multipart/form-data';
 if(!multipart&&mediaType!=='application/x-www-form-urlencoded')throw err(415,'Expected form data.');
 const limit=multipart?maxImageBytes+32768:16384;
 const tooBig=()=>err(413,multipart?'The upload is too large. Choose one image up to 5 MB.':'Form is too large.');
 if(Number(req.headers['content-length'])>limit){ req.resume(); throw tooBig(); }
 let chunks=[],size=0;
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length;
  if(size>limit){ req.resume(); throw tooBig(); }
  chunks.push(chunk);
 }
 const bytes=Buffer.concat(chunks);
 if(!multipart)return new URLSearchParams(bytes.toString());
 try{return await new Request('http://localhost',{method:'POST',headers:{'content-type':contentType},body:bytes}).formData();}
 catch{throw err(400,'Could not read the product form. Select the image again and retry.');}
}
function saveProduct(item, args, image){
 const previous=item?.image_url??null;
 let url=previous;
 db.exec('BEGIN IMMEDIATE');
 try{
  if(image.kind==='upload'){
   const key=randomUUID();
   db.prepare('INSERT INTO product_images(id,media_type,bytes) VALUES(?,?,?)').run(key,image.mime,image.bytes);
   url=imagePath+key;
  }else if(image.kind==='link')url=image.url;
  else if(image.kind==='remove')url=null;
  if(item)db.prepare('UPDATE products SET name=?,category=?,unit=?,icon=?,price=?,stock=?,image_url=? WHERE id=?').run(...args,url,item.id);
  else db.prepare('INSERT INTO products(name,category,unit,icon,price,stock,image_url) VALUES(?,?,?,?,?,?,?)').run(...args,url);
  if(previous!==url&&previous?.startsWith(imagePath))db.prepare('DELETE FROM product_images WHERE id=?').run(previous.slice(imagePath.length));
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function productForm(item={},values={}){
 const value=(key,fallback='')=>esc(values[key]??item[key]??fallback);
 const price=esc(values.price??(item.price==null?'':(item.price/100).toFixed(2)));
 return `<form class="product-form" method="post" action="/admin/product" enctype="multipart/form-data">
  ${hidden('id',item.id||0)}${item.id?hidden('originalStock',item.stock):''}
  <div class="product-fields">
   <label>Product name<input name="name" required maxlength="100" value="${value('name')}" placeholder="e.g. Gala apples"></label>
   <label>Price per unit (₹)<input name="price" type="number" inputmode="decimal" min="0.01" max="${maxProductPrice/100}" step="0.01" required value="${price}" placeholder="149.50"></label>
   <label>Stock quantity<input name="stock" type="number" inputmode="numeric" min="0" max="${maxProductStock}" step="1" required value="${value('stock',0)}"></label>
  </div>
  <fieldset class="product-image-fields">
   <legend>Product image (optional)</legend>
   ${item.image_url?photo(item.image_url,'Current product photo','product-photo-preview'):''}
   <p>${item.image_url?'Leave both fields blank to keep the current image. To replace it, choose one option below.':'Choose one option: upload a photo or paste a direct image URL.'}</p>
   <div class="photo-options">
    <label>Upload from your computer<input name="imageFile" type="file" accept="image/jpeg,image/png,image/webp"><span>JPG, PNG, or WebP · up to 5 MB</span></label>
    <label>Image URL<input name="imageUrl" type="url" maxlength="${maxImageUrl}" placeholder="https://example.com/product.jpg" value="${value('imageUrl')}"><span>Use the image address, not a product-page link.</span></label>
   </div>
   ${item.image_url?`<label class="remove-photo"><input type="checkbox" name="removeImage" value="1"${values.removeImage==='1'?' checked':''}> Remove current image</label>`:''}
  </fieldset>
  <details class="product-options"${item.id||['category','unit','icon'].some(k=>values[k])?' open':''}>
   <summary>Category, selling unit, and icon (optional)</summary>
   <div class="product-fields product-fields-extra">
    <label>Category<input name="category" maxlength="50" value="${value('category')}" placeholder="Groceries"></label>
    <label>Selling unit<input name="unit" maxlength="40" value="${value('unit')}" placeholder="each"></label>
    <label>Icon (emoji)<input name="icon" maxlength="12" value="${value('icon')}" placeholder="🛒"></label>
   </div>
  </details>
  <button>${item.id?'Save changes':'Add product'}</button>
 </form>`;
}
const maxCartQty=99;
const orderSorts={newest:'Newest first',oldest:'Oldest first',total_high:'Highest total',total_low:'Lowest total',status:'Status'};
const orderSortSql={newest:'created DESC',oldest:'created ASC',total_high:'total DESC,created DESC',total_low:'total ASC,created DESC',status:'status ASC,created DESC'};
const orderDate=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const cartItemUrl=id=>`/cart#cart-item-${id}`;
const statusClass=value=>String(value).toLowerCase().replace(/[^a-z]+/g,'-');
function orderFilters(action,currentStatus,currentSort,anchor=''){
 const statuses=['all',...status],selectedSort=Object.hasOwn(orderSorts,currentSort)?currentSort:'newest';
 return `<form class="order-filters" action="${action}" method="get">${anchor?hidden('view',anchor):''}<label>Status<select name="orderStatus">${statuses.map(value=>`<option value="${esc(value)}"${currentStatus===value?' selected':''}>${value==='all'?'All statuses':esc(value)}</option>`).join('')}</select></label><label>Sort by<select name="orderSort">${Object.entries(orderSorts).map(([value,label])=>`<option value="${value}"${selectedSort===value?' selected':''}>${label}</option>`).join('')}</select></label><button>Apply</button></form>`;
}
function orderCard(order,{admin=false}={}){
 const items=JSON.parse(order.items),date=new Date(order.created),formatted=Number.isNaN(+date)?'Date unavailable':orderDate.format(date),state=statusClass(order.status);
 return `<article class="order-card"><div class="order-card-head"><div><span class="order-status status-${state}">${esc(order.status)}</span><h3>Order ${esc(order.id.slice(0,8).toUpperCase())}</h3><p>${esc(formatted)} IST</p></div><strong>${money(order.total,order.currency)}</strong></div>
  <ul class="order-items">${items.map(item=>`<li><span>${esc(item.name)} × ${item.qty}</span><strong>${money(item.price*item.qty,order.currency)}</strong></li>`).join('')}</ul>
  ${admin?`<p class="order-customer"><strong>${esc(order.name)}</strong> · ${esc(order.phone)}<br>${esc(order.address)}</p>`:''}
  <div class="order-card-actions"><a href="${billUrl(order)}">Download bill</a>${admin?(order.whatsapp_state?`<span>WhatsApp: ${whatsappState(order.whatsapp_state)}${order.whatsapp_error?` (code ${esc(order.whatsapp_error)})`:''}</span>`:''):`<form method="post" action="/orders/reorder">${hidden('id',order.id)}<button>Buy again</button></form>`}</div>
  ${admin?`<div class="order-admin-actions">${order.status==='Cancelled'?button('/admin/order','Reactivate order',hidden('id',order.id)+hidden('status','Received')):['Delivered'].includes(order.status)?'':[status[status.indexOf(order.status)+1],'Cancelled'].map(next=>button('/admin/order',next==='Cancelled'?'Cancel order':`Mark ${next.toLowerCase()}`,hidden('id',order.id)+hidden('status',next))).join('')}</div>`:''}
 </article>`;
}
const cartStockUrl='/cart?notice=stock#cart-notice';
function cartItem(item){
 const {id,qty,stock,price}=item, name=esc(item.name), fieldId=`qty-${id}`;
 const canAdd=qty<stock&&qty<maxCartQty, max=Math.max(qty,Math.min(stock,maxCartQty));
 return `<article class="cart-item" id="cart-item-${id}">
  <div class="cart-item-heading"><div><h3>${name}</h3><p>${money(price)} per unit</p></div><strong class="cart-line-total">${money(price*qty)}</strong></div>
  ${qty>stock?`<p class="cart-stock-warning">${stock===0?'Currently out of stock. Remove this item to check out.':`Only ${stock} left. Lower the quantity to check out.`}</p>`:''}
  <div class="cart-item-actions">
   <form id="cart-adjust-${id}" method="post" action="/cart/adjust" hidden>${hidden('id',id)}</form>
   <form class="cart-quantity" method="post" action="/cart/set">
    ${hidden('id',id)}<label for="${fieldId}">Quantity<span class="sr"> of ${name}</span></label>
    <div class="cart-stepper">
     <button type="submit" form="cart-adjust-${id}" name="direction" value="decrease" aria-label="Decrease quantity of ${name}"${qty<=1?' disabled':''}>−</button>
     <input id="${fieldId}" type="number" name="qty" min="1" max="${max}" step="1" required inputmode="numeric" value="${qty}">
     <button type="submit" form="cart-adjust-${id}" name="direction" value="increase" aria-label="Increase quantity of ${name}"${canAdd?'':' disabled'}>+</button>
    </div>
    <button class="cart-update" type="submit" aria-label="Update quantity of ${name}">Update</button>
   </form>
   <form method="post" action="/cart/remove">${hidden('id',id)}<button class="cart-remove" type="submit" aria-label="Remove ${name} from cart">Remove</button></form>
  </div>
 </article>`;
}
const sessions=new Map(); let loginRetry=0;
setInterval(()=>{for(const [id,s] of sessions)if(s.until<Date.now())sessions.delete(id);},60000).unref();
http.createServer(async(req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' https:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");res.setHeader('X-Content-Type-Options','nosniff');
 // Keep the Origin header on same-origin form submissions so our CSRF check can validate them.
 res.setHeader('Referrer-Policy','same-origin');res.setHeader('Cache-Control','no-store');
 const {pathname:p,searchParams:q}=new URL(req.url,'http://localhost');
 if(p==='/health'){res.end('OK');return;}
 if(p==='/webhooks/whatsapp'){
  try{await whatsapp.webhook(req,res,q);}catch{if(!res.headersSent)res.writeHead(500);res.end();}
  return;
 }
 if(p==='/style.css'){res.setHeader('Content-Type','text/css; charset=utf-8');res.setHeader('Cache-Control','public, max-age=300');res.end(css);return;}
 if(p==='/client.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.setHeader('Cache-Control','public, max-age=300');res.end(clientJs);return;}
 if(p.startsWith(imagePath)){
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{Allow:'GET, HEAD'}).end();return;}
  const key=p.slice(imagePath.length),image=/^[a-f\d-]{36}$/.test(key)?db.prepare('SELECT media_type,bytes FROM product_images WHERE id=?').get(key):null;
  if(!image){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':image.media_type,'Content-Length':image.bytes.length,'Cache-Control':'public, max-age=86400, immutable'});
  res.end(req.method==='HEAD'?undefined:image.bytes);return;
 }
 const expected=origin||`http://localhost:${process.env.PORT||3000}`;
 let sid=(req.headers.cookie||'').match(/(?:^|;\s*)basket=([\w-]+)/)?.[1], s=sessions.get(sid);
 if(!s||s.until<Date.now()){if(sessions.size>=10000){res.writeHead(503).end('Please try again later.');return;}sid=randomUUID();s={cart:new Map(),until:Date.now()+3600000};sessions.set(sid,s);res.setHeader('Set-Cookie',`basket=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${prod?'; Secure':''}`);}
 const isAdmin=()=>s.admin&&sessions.get(sid)===s&&s.until>Date.now();
 const redirect=path=>res.writeHead(303,{Location:path}).end();
 const count=()=>[...s.cart.values()].reduce((a,b)=>a+b,0);
 const itemLabel=n=>`${n} ${n===1?'item':'items'}`;
 const page=(title,body,code=200)=>{
  const itemCount=count(),store=storeDetails(),telephone=phoneHref(store.store_phone),wa=whatsappHref(store.store_whatsapp);
  const contacts=[store.store_address?`<address>${esc(store.store_address)}</address>`:'',telephone?`<a href="${esc(telephone)}">${esc(store.store_phone)}</a>`:'',wa?`<a href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp: ${esc(store.store_whatsapp)}</a>`:'',store.store_email?`<a href="mailto:${esc(store.store_email)}">${esc(store.store_email)}</a>`:''].filter(Boolean).join('');
  res.writeHead(code,{'Content-Type':'text/html; charset=utf-8'});
  res.end(`<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#173e2c"><meta name="description" content="Fresh groceries from ${esc(store.store_name)}."><title>${title} · ${esc(store.store_name)}</title><link rel="stylesheet" href="/style.css"><script src="/client.js" defer></script></head><body>
   <a class="skip-link" href="#main-content">Skip to main content</a>
   <div class="utility-bar"><div><span>Fresh groceries and simple cash-on-delivery checkout</span><nav aria-label="Helpful links"><a href="/orders"${p==='/orders'?' aria-current="page"':''}>My orders${s.orders?.size?` (${s.orders.size})`:''}</a><a href="/#contact-us">Contact</a>${telephone?`<a href="${esc(telephone)}">Call ${esc(store.store_phone)}</a>`:''}</nav></div></div>
   <header class="site-header"><nav aria-label="Main navigation"><a class="brand" href="/"><span class="brand-mark" aria-hidden="true">S</span><span>${esc(store.store_name)}</span></a><div class="nav-actions"><a class="nav-shop" href="/"${p==='/'?' aria-current="page"':''}>Shop</a><a class="nav-orders" href="/orders"${p==='/orders'?' aria-current="page"':''}>Orders</a>
    <a class="cart-link" href="/cart" aria-label="Cart, ${itemLabel(itemCount)}"${p==='/cart'?' aria-current="page"':''}>
     <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2l2.4 10.1A2 2 0 0 0 9.3 16h8.4a2 2 0 0 0 1.9-1.5L21 8H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></svg>
     Cart <span class="cart-count">${itemCount}</span>
    </a></div></nav></header>
   <main id="main-content" tabindex="-1">${body}</main>
   <footer class="site-footer"><div class="footer-brand"><a class="brand footer-logo" href="/"><span class="brand-mark" aria-hidden="true">S</span><span>${esc(store.store_name)}</span></a><p>Fresh groceries and everyday essentials, made simple.</p></div><div><strong>Visit or contact us</strong>${contacts?`<div class="store-contacts">${contacts}</div>`:'<p class="store-details-pending">Address and contact details can be added in Store admin.</p>'}</div><a class="footer-admin" href="/admin">Store admin</a></footer>
   <div id="site-status" class="site-status" role="status" aria-live="polite"></div><button id="back-to-top" class="back-to-top" type="button" hidden aria-label="Back to top">↑</button></body></html>`);
 };
 const lines=()=>[...s.cart].flatMap(([id,qty])=>{
  const item=product(id);
  return item?[{id,qty,name:item.name,price:item.price,stock:item.stock}]:[];
 });
 const adminSignIn=(message='',code=200)=>page('Admin sign-in',`<h1>Store admin</h1>
  ${message?`<p class="admin-notice admin-error" role="alert">${esc(message)}</p>`:''}
  ${secret?'<form class="stack" method="post" action="/login"><label>Password<input type="password" name="password" required autocomplete="current-password"></label><button>Sign in</button></form>':'<p>Admin sign-in is disabled because no password is configured. For a local demo, stop the server and run <code>npm.cmd run demo</code>. To use your own password, set <code>ADMIN_PASSWORD</code> before starting the server.</p>'}`,code);
 const adminPage=({editing=0,values={},message='',storeValues={},storeMessage='',code=200}={})=>{
  const added=q.get('added')==='1', updated=q.get('updated');
  const inventory=db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  const orderStatus=status.includes(q.get('orderStatus'))?q.get('orderStatus'):'all',orderSort=Object.hasOwn(orderSorts,q.get('orderSort'))?q.get('orderSort'):'newest';
  const where=orderStatus==='all'?'':'WHERE o.status=?',orders=db.prepare(`SELECT o.*,w.state AS whatsapp_state,w.error_code AS whatsapp_error FROM orders o LEFT JOIN whatsapp_bills w ON o.id=w.order_id ${where} ORDER BY o.${orderSortSql[orderSort]}`).all(...(where?[orderStatus]:[]));
  const reviewPrices=db.prepare("SELECT 1 FROM settings WHERE key='review-inr-prices'").get(),details=storeDetails(),storeSaved=q.get('storeSaved')==='1';
  return page('Store admin',`<div class="heading"><h1>Store admin</h1>${button('/admin/logout','Sign out')}</div>
   <div class="filters admin-links"><a class="pill" href="#store-details">Store details</a><a class="pill" href="#add-product">Add product</a><a class="pill" href="#inventory">Inventory</a><a class="pill" href="#orders">Orders</a></div>
   ${message?`<p class="admin-notice admin-error" role="alert">${esc(message)} ${editing?`<a href="#product-${editing}">Return to product</a>`:''}</p>`:''}
   ${reviewPrices?`<div class="admin-notice currency-notice"><p><strong>Review your prices in rupees.</strong> Existing catalog price numbers have not been converted at an exchange rate. Update them if needed before accepting orders. Earlier orders still show USD.</p>${button('/admin/review-prices','Prices reviewed')}</div>`:''}
   <section class="admin-section" id="store-details">
    <h2>Store details</h2><p>These details appear in the storefront footer so customers can find and contact your store.</p>
    ${storeMessage?`<p class="admin-notice admin-error" role="alert">${esc(storeMessage)}</p>`:''}${storeSaved?'<p class="admin-notice" role="status">Store details saved.</p>':''}
    <article>${storeDetailsForm(details,storeValues)}</article>
   </section>
   <section class="admin-section" id="add-product">
    <h2>Add a product</h2>
    <p>Set the price per selling unit and how many units you have. Use 0 stock to mark an item sold out.</p>
    ${added?'<p class="admin-notice" role="status">Product added. <a href="#inventory">View inventory</a></p>':''}
    <article>${productForm({},editing?{}:values)}</article>
   </section>
   <section class="admin-section" id="inventory">
    <h2>Inventory</h2>
    <p>Open a product to change its price, stock, or details.</p>
    ${inventory.map(item=>{
      const saved=updated===String(item.id), isEditing=editing===item.id;
      return `<details class="inventory-item" id="product-${item.id}"${saved||isEditing?' open':''}>
       <summary><span class="inventory-summary">
        <span class="inventory-name"><strong>${esc(item.name)}</strong><span>${esc(item.category)} · ${esc(item.unit)}</span></span>
        <span class="inventory-price">${money(item.price)}</span><span class="inventory-stock${item.stock?'':' sold-out'}">${item.stock?`${item.stock} in stock`:'Sold out'}</span><span class="inventory-edit" aria-hidden="true">Edit</span>
       </span></summary>
       <div class="inventory-editor">${saved?'<p class="admin-notice" role="status">Product updated.</p>':''}${productForm(item,isEditing?values:{})}</div>
      </details>`;
    }).join('')||'<p>No products yet. Add your first product above.</p>'}
   </section>
   <section class="admin-section" id="orders">
    <div class="section-heading"><div><h2>Orders</h2><p>${!whatsapp.enabled?'WhatsApp billing is not configured. PDF bills are still available.':whatsapp.webhookEnabled?'WhatsApp bill status updates when delivery events arrive.':'WhatsApp is configured to send. Set up its webhook to see delivery results.'}</p></div>${orderFilters('/admin#orders',orderStatus,orderSort)}</div>
    <div class="order-list">${orders.map(order=>orderCard(order,{admin:true})).join('')||'<p class="empty-state">No orders match this filter.</p>'}</div>
   </section>`,code);
 };
 try{
 if(req.method==='POST'){
  if(req.headers.origin!==expected)throw err(403,'Open the store at its configured address and try again.');
  if(p.startsWith('/admin/')&&!isAdmin())throw err(403,'Sign in first.');
  const f=await readForm(req,p==='/admin/product');
  if(p==='/login'){
   if(!secret)return adminSignIn('',403);
   if(loginRetry>Date.now())return adminSignIn('Wait a few seconds before trying again.',429);
   if(!timingSafeEqual(hash(f.get('password')||''),hash(secret))){
    loginRetry=Date.now()+3000;
    return adminSignIn('Incorrect password. Wait a few seconds, then try again.',403);
   }
   const id=randomUUID(); sessions.delete(sid);s.admin=true;s.until=Date.now()+3600000;sessions.set(id,s);res.setHeader('Set-Cookie',`basket=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${prod?'; Secure':''}`);return redirect('/admin');
  }
  if(p==='/cart/clear'){
   s.cart.clear();
   return redirect('/cart?notice=cleared');
  }
  if(p==='/cart/remove'){
   const id=number(f,'id',1,1e9);
   s.cart.delete(id);
   return redirect('/cart');
  }
  if(p==='/cart/adjust'){
   const id=number(f,'id',1,1e9),direction=f.get('direction');
   if(direction!=='increase'&&direction!=='decrease')throw err(400,'Invalid quantity change.');
   const current=s.cart.get(id), item=product(id);
   if(!current||!item)return redirect('/cart');
   if(direction==='decrease'){
    if(current>1)s.cart.set(id,current-1);
   }else{
    if(current>=item.stock||current>=maxCartQty)return redirect(cartStockUrl);
    s.cart.set(id,current+1);
   }
   return redirect(cartItemUrl(id));
  }
  if(p==='/cart/set'){
   const id=number(f,'id',1,1e9),qty=number(f,'qty',1,maxCartQty),item=product(id),current=s.cart.get(id);
   if(!item||!current)return redirect('/cart');
   if(qty>item.stock&&qty>=current)return redirect(cartStockUrl);
   s.cart.set(id,qty);
   return redirect(cartItemUrl(id));
  }
  if(p==='/cart/add'){
   const id=number(f,'id',1,1e9),item=product(id),qty=(s.cart.get(id)||0)+1,wantsJson=(req.headers.accept||'').includes('application/json');
   if(!item||qty>item.stock||qty>maxCartQty){
    if(wantsJson){res.writeHead(409,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:false,message:'That quantity is unavailable.'}));}
    throw err(409,'That quantity is unavailable.');
   }
   s.cart.set(id,qty);
   if(wantsJson){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:true,count:count(),name:item.name}));}
   const back=f.get('back');return redirect(back?.startsWith('/?')?back:'/cart');
  }
  if(p==='/checkout'){
   const name=field(f,'name',100),phone=field(f,'phone',40),address=field(f,'address',500),id=randomUUID();
   const zones=(process.env.DELIVERY_ZIPS||'').split(',').map(x=>x.trim()).filter(Boolean),zip=field(f,'postal code',20);
   if(zones.length&&!zones.includes(zip))throw err(400,'That postal code is outside our delivery area.');
   let whatsappRecipient=null;
   if(whatsapp.enabled&&f.get('whatsappBill')==='yes'){
    whatsappRecipient=whatsappNumber(phone);
    if(!whatsappRecipient)throw err(400,'Enter a valid mobile number with its country code, or a 10-digit Indian mobile number, to get the bill on WhatsApp.');
   }
   db.exec('BEGIN IMMEDIATE');try{
    const items=lines().map(({id,qty,name,price})=>({id,qty,name,price}));if(!items.length)throw err(400,'Your cart is empty.');
    for(const i of items)if(!db.prepare('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?').run(i.qty,i.id,i.qty).changes)throw err(409,`${i.name} no longer has enough stock.`);
    db.prepare('INSERT INTO orders(id,name,phone,address,items,total,status,created,currency) VALUES(?,?,?,?,?,?,?,?,?)').run(id,name,phone,`${address} · ${zip}`,JSON.stringify(items),items.reduce((n,i)=>n+i.price*i.qty,0),status[0],new Date().toISOString(),'INR');
    if(whatsappRecipient)whatsapp.enqueue(id,whatsappRecipient);
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
   s.cart.clear();s.last=id;(s.orders??=new Set()).add(id);
   if(whatsappRecipient)whatsapp.kick();
   return redirect('/confirmation');
  }
  if(p==='/orders/reorder'){
   const id=field(f,'id',36),order=s.orders?.has(id)?db.prepare('SELECT * FROM orders WHERE id=?').get(id):null;
   if(!order)throw err(404,'Order not found in this browser session.');
   let added=0,adjusted=0;
   for(const old of JSON.parse(order.items)){
    const item=product(old.id);if(!item||item.stock<1)continue;
    const current=s.cart.get(item.id)||0,target=Math.min(maxCartQty,item.stock,current+old.qty);
    if(target>current){s.cart.set(item.id,target);added+=target-current;if(target-current<old.qty)adjusted++;}
   }
   if(!added)return redirect('/cart?notice=reorder-unavailable');
   return redirect(`/cart?notice=${adjusted?'reordered-partial':'reordered'}`);
  }
  if(p.startsWith('/admin/')){
   if(!isAdmin())throw err(403,'Sign in first.');
   if(p==='/admin/logout'){sessions.delete(sid);return redirect('/');}
   if(p==='/admin/review-prices'){
    db.prepare("DELETE FROM settings WHERE key='review-inr-prices'").run();
    return redirect('/admin');
   }
   if(p==='/admin/store'){
    const values=Object.fromEntries(storeFields.map(key=>[key,text(f,key).trim()]));
    try{
     const name=field(f,'store_name',100),address=values.store_address;
     if(address.length>500)throw err(400,'Store address must be 500 characters or fewer.');
     for(const key of ['store_phone','store_whatsapp'])if(values[key]&&!/^[+\d ()-]{7,40}$/.test(values[key]))throw err(400,`Enter a valid ${key==='store_phone'?'phone':'WhatsApp'} number.`);
     if(values.store_email&&(values.store_email.length>160||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.store_email)))throw err(400,'Enter a valid email address.');
     db.exec('BEGIN IMMEDIATE');
     try{
      const save=db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
      for(const key of storeFields)save.run(key,key==='store_name'?name:values[key]);
      db.exec('COMMIT');
     }catch(e){db.exec('ROLLBACK');throw e;}
     return redirect('/admin?storeSaved=1#store-details');
    }catch(e){
     if(e.code!==400)throw e;
     return adminPage({storeValues:values,storeMessage:e.message,code:400});
    }
   }
   if(p==='/admin/product'){
    const id=number(f,'id',0,1e9);
    const values=Object.fromEntries(productFieldNames.map(key=>[key,text(f,key)]));
    const optional=(key,max,fallback)=>values[key].trim()?field(f,key,max):fallback;
    try{
     const args=[field(f,'name',100),optional('category',50,'Groceries'),optional('unit',40,'each'),optional('icon',12,'🛒'),priceInPaise(f),number(f,'stock',0,maxProductStock)];
     const image=await productImageChange(f);
     if(!isAdmin())throw err(403,'Sign in first.');
     const item=id?product(id):null;
     if(id&&!item)throw err(404,'Product not found.');
     if(item&&text(f,'originalStock')!==String(item.stock)){
      values.stock=String(item.stock);
      throw err(409,'Stock changed since you opened this product. Review the current quantity before saving again.');
     }
     saveProduct(item,args,image);
     return redirect(id?`/admin?updated=${id}#product-${id}`:'/admin?added=1#add-product');
    }catch(e){
     if(e.code!==400&&e.code!==409)throw e;
     if(!isAdmin())throw err(403,'Sign in first.');
     const retry=f.get('imageFile') instanceof File?' Select your photo again if you still want to upload it.':'';
     return adminPage({editing:id,values,message:e.message+retry,code:e.code});
    }
   }
   if(p==='/admin/order'){
    const order=db.prepare('SELECT * FROM orders WHERE id=?').get(field(f,'id',36)),next=field(f,'status',30);
    if(!order)throw err(404,'Order not found.');
    const reactivate=order.status==='Cancelled'&&next==='Received',advance=!['Delivered','Cancelled'].includes(order.status)&&(next==='Cancelled'||next===status[status.indexOf(order.status)+1]);
    if(!reactivate&&!advance)throw err(409,'Invalid order transition.');
    db.exec('BEGIN IMMEDIATE');
    try{
     const items=JSON.parse(order.items);
     if(reactivate){
      for(const item of items)if(!db.prepare('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?').run(item.qty,item.id,item.qty).changes)throw err(409,`${item.name} does not have enough stock to reactivate this order.`);
     }else if(next==='Cancelled')for(const item of items)db.prepare('UPDATE products SET stock=stock+? WHERE id=?').run(item.qty,item.id);
     db.prepare('UPDATE orders SET status=? WHERE id=?').run(next,order.id);db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    return redirect('/admin#orders');
   }
  }
 }
 if(req.method!=='GET')throw err(404,'Page not found.');
 const bill=/^\/orders\/([a-f\d-]{36})\/bill\.pdf$/.exec(p);
 if(bill){
  const id=bill[1];
  const order=isAdmin()||s.orders?.has(id)?db.prepare('SELECT * FROM orders WHERE id=?').get(id):null;
  if(!order)throw err(404,'Bill not found. Return to the original order confirmation or sign in as store admin.');
  const pdf=await billPdf(order);
  res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${billName(order)}"`,'Content-Length':pdf.length});
  return res.end(pdf);
 }
 if(p==='/'){
  const items=db.prepare('SELECT * FROM products ORDER BY id').all(),cat=q.get('category')||'',term=q.get('q')||'',filtered=items.filter(i=>(!cat||cat===i.category)&&i.name.toLowerCase().includes(term.toLowerCase())),store=storeDetails();
  const params=c=>esc(new URLSearchParams({category:c,q:term}));
  const category=c=>`<a class="category-chip ${cat===c?'active':''}" href="/?${params(c)}#shop"${cat===c?' aria-current="true"':''}>${esc(c||'All groceries')}</a>`;
  const productCard=i=>{
   const low=i.stock>0&&i.stock<=5,stock=i.stock===0?'Sold out':low?`Only ${i.stock} left`:'In stock';
   const media=i.image_url?photo(i.image_url,i.name,'store-photo'):`<span class="product-emoji" aria-hidden="true">${esc(i.icon)}</span>`;
   return `<article class="product-card"><div class="product-media">${media}<span class="stock-badge ${i.stock?'':'sold-out'}${low?' low-stock':''}">${stock}</span></div>
    <div class="product-info"><p class="product-category">${esc(i.category)}</p><h3>${esc(i.name)}</h3><p class="product-unit">${esc(i.unit)}</p>
     <div class="product-buy"><strong>${money(i.price)}</strong>${i.stock?`<form class="js-add-form" method="post" action="/cart/add">${hidden('id',i.id)}${hidden('back','/?'+q+'#shop')}<button aria-label="Add ${esc(i.name)} to cart"><span>Add to cart</span><span aria-hidden="true">＋</span></button></form>`:'<span class="unavailable">Unavailable</span>'}</div>
    </div></article>`;
  };
  const contactPrompt=store.store_phone||store.store_whatsapp||store.store_email?`<aside class="help-card"><div><span class="eyebrow">Need help?</span><h2>We’re here for your grocery list.</h2><p>Contact ${esc(store.store_name)} for product availability or delivery questions.</p></div><a class="secondary-cta" href="#contact-us">Contact the store</a></aside>`:'';
  return page('Shop',`<section class="hero"><div class="hero-copy"><span class="eyebrow">Fresh from Saravana Store</span><h1>Everyday groceries,<br><em>picked with care.</em></h1><p>Fresh produce, trusted staples and household favourites — all in one friendly neighbourhood store.</p><div class="hero-actions"><a class="primary-cta" href="#shop">Start shopping</a><a class="hero-text-link" href="#why-us">Why shop with us? →</a></div><ul class="hero-points" aria-label="Store benefits"><li>Fresh selection</li><li>Simple checkout</li><li>Cash on delivery</li></ul></div>
   <div class="hero-visual" aria-hidden="true"><div class="produce-orbit"><span>🥬</span><span>🍅</span><span>🥕</span><span>🥑</span><div class="hero-basket">🧺<small>Fresh today</small></div></div></div></section>
   <section class="benefits" id="why-us" aria-label="Why shop with Saravana Store"><article><span aria-hidden="true">🌿</span><div><h2>Fresh choices</h2><p>Quality groceries selected for everyday meals.</p></div></article><article><span aria-hidden="true">⚡</span><div><h2>Quick and simple</h2><p>A clear cart and an easy cash-on-delivery checkout.</p></div></article><article><span aria-hidden="true">🤝</span><div><h2>Local and helpful</h2><p>Contact the store directly whenever you need support.</p></div></article></section>
   <section id="shop" class="shop-section"><div class="shop-heading"><div><span class="eyebrow">Browse the market</span><h2>Shop groceries</h2><p>${filtered.length} ${filtered.length===1?'product':'products'}${term?` matching “${esc(term)}”`:''}</p></div>
    <form class="search-form" action="/" role="search"><label for="q">Search groceries</label><div><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg><input id="q" name="q" value="${esc(term)}" placeholder="Search fruits, rice, milk…">${hidden('category',cat)}<button>Search</button></div></form></div>
    <nav class="category-list" aria-label="Product categories">${['',...new Set(items.map(i=>i.category))].map(category).join('')}</nav>
    <div class="product-grid">${filtered.map(productCard).join('')||`<article class="empty-results"><span aria-hidden="true">🔎</span><h3>No groceries found</h3><p>Try a different search or browse all products.</p><a class="secondary-cta" href="/#shop">View all groceries</a></article>`}</div>
   </section>${contactPrompt}<span id="contact-us" class="contact-anchor" aria-hidden="true"></span>`);
 }
 if(p==='/cart'){
  const items=lines(),notice=q.get('notice');
  return page('Your cart',`<div class="cart-heading"><div><h1>Your cart</h1>${items.length?`<p>${itemLabel(count())}</p>`:''}</div>
   ${items.length?`<details class="cart-clear"><summary>Clear cart</summary><div class="cart-clear-confirm"><p>Remove all items from your cart?</p>${button('/cart/clear','Remove all items')}</div></details>`:''}</div>
   ${notice==='cleared'&&!items.length?'<p class="cart-notice" role="status">Cart cleared.</p>':notice==='stock'&&items.length?'<p id="cart-notice" class="cart-notice cart-stock-warning" role="status">The requested quantity is unavailable. Your cart was not changed.</p>':notice==='reordered'?'<p class="cart-notice" role="status">Items from your previous order were added to the cart using current prices and availability.</p>':notice==='reordered-partial'?'<p class="cart-notice" role="status">Available quantities were added. Some items were limited by current stock.</p>':notice==='reorder-unavailable'?'<p class="cart-notice cart-stock-warning" role="status">None of the products from that order are currently available.</p>':''}
   ${items.length?`<div class="checkout"><section aria-label="Items in your cart">${items.map(cartItem).join('')}<h2>Total ${money(items.reduce((n,i)=>n+i.price*i.qty,0))}</h2></section>
    <article class="cart-delivery"><h2>Delivery details</h2><p>Free delivery · Pay cash on delivery</p>
     <form class="stack" method="post" action="/checkout"><label>Name<input name="name" required maxlength="100" autocomplete="name"></label><label>Phone<input name="phone" type="tel" required maxlength="40" autocomplete="tel"></label>${whatsapp.enabled?'<label class="whatsapp-opt-in"><input type="checkbox" name="whatsappBill" value="yes"><span>Send my PDF bill to this number on WhatsApp.<small>Check that this is your WhatsApp number. You can always download the bill after checkout.</small></span></label>':''}<label>Delivery address<textarea name="address" required maxlength="500" autocomplete="street-address"></textarea></label><label>Postal code<input name="postal code" required maxlength="20" autocomplete="postal-code"></label><button>Place order</button></form>
    </article></div>`:`<article class="cart-empty"><h2>Your cart is empty</h2><p>Add groceries to see them here before checking out.</p><a class="cta" href="/#shop">Continue shopping</a></article>`}`);
 }
 if(p==='/orders'){
  const ids=[...(s.orders||[])],currentStatus=status.includes(q.get('orderStatus'))?q.get('orderStatus'):'all',currentSort=Object.hasOwn(orderSorts,q.get('orderSort'))?q.get('orderSort'):'newest';
  let orders=[];
  if(ids.length){
   const filter=currentStatus==='all'?'':` AND status=?`,placeholders=ids.map(()=>'?').join(',');
   orders=db.prepare(`SELECT * FROM orders WHERE id IN (${placeholders})${filter} ORDER BY ${orderSortSql[currentSort]}`).all(...ids,...(filter?[currentStatus]:[]));
  }
  return page('My orders',`<section class="orders-page"><div class="orders-hero"><span class="eyebrow">Order history</span><h1>My orders</h1><p>Orders placed in this browser session appear here for quick tracking, bill downloads and repeat shopping.</p></div>${ids.length?`<div class="section-heading"><h2>${orders.length} ${orders.length===1?'order':'orders'}</h2>${orderFilters('/orders',currentStatus,currentSort)}</div><div class="order-list">${orders.map(order=>orderCard(order)).join('')||'<p class="empty-state">No orders match this filter.</p>'}</div>`:`<article class="empty-results orders-empty"><span aria-hidden="true">🧾</span><h2>No orders in this session</h2><p>After checkout, your order status and bill will appear here.</p><a class="primary-cta" href="/#shop">Start shopping</a></article>`}</section>`);
 }
 if(p==='/confirmation'&&s.last){
  const o=db.prepare('SELECT * FROM orders WHERE id=?').get(s.last), delivery=whatsapp.statusFor(s.last);
  return page('Order received',`<h1>Order received</h1><p>Reference: <strong>${esc(o.id)}</strong></p><p>${o.status==='Cancelled'?'Order total':o.status==='Delivered'?'Order total':'Amount due on delivery'}: <strong>${money(o.total,o.currency)}</strong></p><p>Status: ${esc(o.status)}</p>${delivery?`<p>WhatsApp bill: ${whatsappState(delivery.state)}.</p>`:''}<div class="order-actions"><a class="cta" href="${billUrl(o)}">Download bill (PDF)</a><a href="/orders">View my orders</a><a href="/">Continue shopping</a></div>`);
 }
 if(p==='/admin'){
  if(!isAdmin())return adminSignIn();
  return adminPage();
 }
 throw err(404,'Page not found.');
 }catch(e){if(!e.code||typeof e.code!=='number'){console.error(e);return page('Error','<h1>Something went wrong</h1><a href="/">Return to shop</a>',500);}page('Could not continue',`<h1>Could not continue</h1><p>${esc(e.message)}</p><a href="/cart">View cart</a> · <a href="/">Return to shop</a>`,e.code);}
}).listen(Number(process.env.PORT||3000),prod?'0.0.0.0':'127.0.0.1',()=>console.log('Basket listening on port '+(process.env.PORT||3000)));

