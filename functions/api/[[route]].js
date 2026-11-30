const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
const enc=new TextEncoder();const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
async function hash(p,s){const k=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(s),iterations:600000,hash:'SHA-256'},k,256));}
async function digest(s){return hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));}
function eq(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
export async function onRequest({request,env}){try{
const url=new URL(request.url),path=url.pathname.replace(/^\/api\/?/,''),method=request.method,db=env.DB;
if(!db)return json({error:'Өгөгдлийн сан хараахан холбогдоогүй.'},503);
if(method==='POST'&&request.headers.get('Origin')!==url.origin)return json({error:'Origin rejected'},403);
const token=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)ellex_session=([a-f0-9]{64})(?:;|$)/)?.[1];
const session=token?await digest(token):null;
const user=session?await db.prepare('SELECT users.id,users.name,users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?').bind(session,Date.now()).first():null;
if(path==='products'&&method==='GET')return json((await db.prepare('SELECT * FROM products').all()).results);
if(path==='me'&&method==='GET')return json({user});
if(path==='logout'&&method==='POST'){if(session)await db.prepare('DELETE FROM sessions WHERE token=?').bind(session).run();return json({ok:true},200,{'Set-Cookie':'ellex_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});}
if(['register','login'].includes(path)&&method==='POST'){
const b=await request.json(),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||''),name=String(b.name||'').trim();
if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<12||password.length>128)return json({error:'И-мэйл болон 12-128 тэмдэгттэй нууц үг оруулна уу.'},400);
let u=await db.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
if(path==='register'){const rd=String(b.registrationNumber||'').trim().toUpperCase();if(!/^[А-ЯЁӨҮ]{2}[0-9]{8}$/.test(rd))return json({error:'Регистрийн дугаар 2 кирилл үсэг, 8 цифртэй байна.'},400);if(!env.RD_SECRET||env.RD_SECRET.length<32)return json({error:'Бүртгэлийн хамгаалалт тохируулагдаагүй.'},503);const rk=await crypto.subtle.importKey('raw',enc.encode(env.RD_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);const fingerprint=hex(await crypto.subtle.sign('HMAC',rk,enc.encode(rd)));if(await db.prepare('SELECT user_id FROM registration_ids WHERE fingerprint=?').bind(fingerprint).first())return json({error:'Бүртгэл үүсгэх боломжгүй.'},409);if(!name||name.length>100)return json({error:'Нэр оруулна уу.'},400);if(u)return json({error:'Бүртгэл үүсгэх боломжгүй.'},409);const salt=random();u={id:crypto.randomUUID(),name,email};await db.batch([db.prepare('INSERT INTO users(id,name,email,salt,hash) VALUES(?,?,?,?,?)').bind(u.id,name,email,salt,await hash(password,salt)),db.prepare('INSERT INTO registration_ids(user_id,fingerprint) VALUES(?,?)').bind(u.id,fingerprint)]);}
else{const candidate=await hash(password,u?.salt||'invalid');if(!u||!eq(candidate,u.hash))return json({error:'И-мэйл эсвэл нууц үг буруу.'},401);}
const t=random();await db.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await digest(t),u.id,Date.now()+86400000*7).run();
return json({user:{id:u.id,name:u.name,email:u.email}},200,{'Set-Cookie':'ellex_session='+t+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800'});}
if(path==='orders'&&method==='GET'){if(!user)return json({error:'Нэвтэрнэ үү.'},401);return json((await db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC').bind(user.id).all()).results);}
if(path==='orders'&&method==='POST'){if(!user)return json({error:'Нэвтэрнэ үү.'},401);const b=await request.json();if(!Array.isArray(b.items)||!b.items.length||b.items.length>30)return json({error:'Сагс буруу.'},400);let items=[],total=0;const seen=new Set();for(const i of b.items){if(seen.has(i.id)||!Number.isInteger(i.qty)||i.qty<1||i.qty>99)return json({error:'Тоо ширхэг буруу.'},400);seen.add(i.id);const p=await db.prepare('SELECT * FROM products WHERE id=?').bind(i.id).first();if(!p||p.stock<i.qty)return json({error:'Бараа бэлэн биш.'},409);items.push({id:p.id,name:p.name,price:p.price,qty:i.qty});total+=p.price*i.qty;}const id=crypto.randomUUID();await db.prepare('INSERT INTO orders(id,user_id,items,total) VALUES(?,?,?,?)').bind(id,user.id,JSON.stringify(items),total).run();return json({id,total,status:'pending'},201);}
return json({error:'Not found'},404);
}catch(e){return json({error:'Системийн алдаа. Дахин оролдоно уу.'},500);}}