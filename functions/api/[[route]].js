import {handleCommissionAdmin,isAdminUser} from "../../lib/admin-commission.mjs";
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
const enc=new TextEncoder();const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
async function hash(p,s){const k=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(s),iterations:100000,hash:'SHA-256'},k,256));}
async function digest(s){return hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));}
function eq(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
export async function onRequest({request,env}){try{
const url=new URL(request.url),path=url.pathname.replace(/^\/api\/?/,''),method=request.method,db=env.DB;
if(!db)return json({error:'Өгөгдлийн сан хараахан холбогдоогүй.'},503);
if(method==='POST'&&request.headers.get('Origin')!==url.origin)return json({error:'Origin rejected'},403);
const token=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)ellex_session=([a-f0-9]{64})(?:;|$)/)?.[1];
const session=token?await digest(token):null;
const user=session?await db.prepare("SELECT users.id,users.name,users.last_name,users.phone,users.email,users.created_at FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>? AND users.email_verified=1 AND users.status='active'").bind(session,Date.now()).first():null;
if(path==='admin/commission-policy')return handleCommissionAdmin({request,env,db,user});
if(path==='products'&&method==='GET')return json((await db.prepare('SELECT * FROM products').all()).results);
if(path==='me'&&method==='GET')return json({user:user?{...user,isAdmin:isAdminUser(user,env)}:null});
if(path==='logout'&&method==='POST'){if(session)await db.prepare('DELETE FROM sessions WHERE token=?').bind(session).run();return json({ok:true},200,{'Set-Cookie':'ellex_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});}
if(path==='auth-status'&&method==='GET')return json({registrationEnabled:!!(env.RESEND_API_KEY&&env.EMAIL_FROM&&env.PUBLIC_URL&&env.AUTH_ENABLED==='true'&&env.TURNSTILE_SITE_KEY&&env.TURNSTILE_SECRET_KEY),siteKey:env.TURNSTILE_SITE_KEY||null});
if(path==='verify'&&method==='POST'){
const b=await request.json(),t=String(b.token||'');if(!/^[a-f0-9]{64}$/.test(t))return json({error:'Баталгаажуулах холбоос буруу.'},400);
const th=await digest(t),now=Date.now();
const result=await db.batch([db.prepare("UPDATE users SET email_verified=1,status='active',updated_at=CURRENT_TIMESTAMP WHERE status='pending' AND id IN (SELECT user_id FROM email_verifications WHERE token_hash=? AND expires>? AND verified_at IS NULL)").bind(th,now),db.prepare("UPDATE email_verifications SET verified_at=CURRENT_TIMESTAMP WHERE token_hash=? AND expires>? AND verified_at IS NULL AND user_id IN (SELECT id FROM users WHERE email_verified=1 AND status='active')").bind(th,now)]);
return result[0].meta.changes?json({ok:true}):json({error:'Холбоос хүчингүй эсвэл хугацаа дууссан.'},400);
}
if(['register','login'].includes(path)&&method==='POST'){
if(env.AUTH_ENABLED!=='true')return json({error:'Бүртгэл, нэвтрэлт туршилтын тохиргоо хүлээж байна.'},503);
const b=await request.json(),password=String(b.password||'');
if(password.length<12||password.length>128)return json({error:'Нууц үг 12-128 тэмдэгттэй байна.'},400);
const ip=request.headers.get('CF-Connecting-IP')||'unknown',bucket=await digest(path+':'+ip+':'+Math.floor(Date.now()/600000));
const rate=await db.prepare('INSERT INTO auth_limits(bucket,attempts,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts').bind(bucket,Date.now()+1200000).first();
if(rate.attempts>(path==='register'?20:300))return json({error:'Олон оролдлого хийсэн. 10 минутын дараа оролдоно уу.'},429);
await db.prepare('DELETE FROM auth_limits WHERE expires<?').bind(Date.now()).run();
if(!env.TURNSTILE_SITE_KEY||!env.TURNSTILE_SECRET_KEY||!env.PUBLIC_URL)return json({error:'Хамгаалалтын тохиргоо дутуу.'},503);
const challenge=typeof b.turnstileToken==='string'?b.turnstileToken:'';
if(!challenge||challenge.length>2048)return json({error:'Аюулгүй байдлын баталгаажуулалт шаардлагатай.'},400);
let checked;try{const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:challenge,remoteip:ip})});checked=await response.json();}catch{return json({error:'Баталгаажуулах үйлчилгээ түр ажиллахгүй байна.'},503);}
if(!checked.success||checked.hostname!==new URL(env.PUBLIC_URL).hostname||checked.action!==path)return json({error:'Аюулгүй байдлын шалгалт амжилтгүй. Дахин оролдоно уу.'},400);
if(path==='register'){
if(!env.RESEND_API_KEY||!env.EMAIL_FROM||!env.PUBLIC_URL)return json({error:'И-мэйл баталгаажуулалт тохируулагдаагүй.'},503);
const email=String(b.email||'').trim().toLowerCase(),name=String(b.name||'').trim(),last=String(b.last_name||'').trim(),phone=String(b.phone||'').replace(/^\+976/,'').trim();
if(!name||!last||name.length>100||last.length>100||!/^\d{8}$/.test(phone)||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||password!==b.confirm||b.terms!==true||b.privacy!==true)return json({error:'Бүх мэдээлэл, нууц үг давталт болон зөвшөөрлийг шалгана уу.'},400);
if(await db.prepare('SELECT id FROM users WHERE email=? OR phone=?').bind(email,phone).first())return json({error:'Бүртгэл үүсгэх боломжгүй. Нэвтрэх эсвэл тусламж авна уу.'},409);
const id=crypto.randomUUID(),salt=random(),t=random();
await db.batch([db.prepare("INSERT INTO users(id,name,last_name,phone,email,salt,hash,status,email_verified) VALUES(?,?,?,?,?,?,?,'pending',0)").bind(id,name,last,phone,email,salt,await hash(password,salt)),db.prepare('INSERT INTO email_verifications(id,user_id,token_hash,expires) VALUES(?,?,?,?)').bind(crypto.randomUUID(),id,await digest(t),Date.now()+86400000),db.prepare("INSERT INTO audit_logs(actor_id,action,target_table,target_id) VALUES(?,'signup-consent-v1','users',?)").bind(id,id)]);
const link=new URL('/?verify='+t,env.PUBLIC_URL).href;
let sent=false;try{const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.EMAIL_FROM,to:[email],subject:'ELLEX — И-мэйл баталгаажуулах',text:'Бүртгэлээ баталгаажуулах: '+link})});sent=response.ok;}catch{}
if(!sent){await db.batch([db.prepare('DELETE FROM email_verifications WHERE user_id=?').bind(id),db.prepare('DELETE FROM audit_logs WHERE actor_id=?').bind(id),db.prepare("DELETE FROM users WHERE id=? AND status='pending'").bind(id)]);return json({error:'И-мэйл илгээж чадсангүй. Дахин оролдоно уу.'},503);}
return json({pending:true},201);
}
const identifier=String(b.identifier||b.email||'').trim().toLowerCase().replace(/^\+976(?=\d{8}$)/,'');
const u=await db.prepare('SELECT * FROM users WHERE email=? OR phone=?').bind(identifier,identifier).first();
const accountBucket=await digest('login-account:'+(u?'id:'+u.id:'unknown:'+identifier)+':'+Math.floor(Date.now()/600000));
const accountRate=await db.prepare('INSERT INTO auth_limits(bucket,attempts,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts').bind(accountBucket,Date.now()+1200000).first();
if(accountRate.attempts>10)return json({error:'Олон оролдлого хийсэн. Дараагийн 10 минутын интервалд дахин оролдоно уу.'},429);
const candidate=await hash(password,u?.salt||'invalid');
if(!u||!eq(candidate,u.hash))return json({error:'Утас, и-мэйл эсвэл нууц үг буруу.'},401);
await db.prepare('DELETE FROM auth_limits WHERE bucket=?').bind(accountBucket).run();
if(u.email_verified!==1||u.status!=='active')return json({error:'И-мэйлээ баталгаажуулна уу, эсвэл бүртгэлийн төлөвөө шалгана уу.'},403);
const t=random();await db.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await digest(t),u.id,Date.now()+86400000*7).run();
return json({user:{id:u.id,name:u.name,last_name:u.last_name,phone:u.phone,email:u.email,created_at:u.created_at,isAdmin:isAdminUser(u,env)}},200,{'Set-Cookie':'ellex_session='+t+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800'});
}
if(path==='orders'&&method==='GET'){if(!user)return json({error:'Нэвтэрнэ үү.'},401);return json((await db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC').bind(user.id).all()).results);}
if(path==='orders'&&method==='POST'){if(!user)return json({error:'Нэвтэрнэ үү.'},401);const b=await request.json();if(!Array.isArray(b.items)||!b.items.length||b.items.length>30)return json({error:'Сагс буруу.'},400);let items=[],total=0;const seen=new Set();for(const i of b.items){if(seen.has(i.id)||!Number.isInteger(i.qty)||i.qty<1||i.qty>99)return json({error:'Тоо ширхэг буруу.'},400);seen.add(i.id);const p=await db.prepare('SELECT * FROM products WHERE id=?').bind(i.id).first();if(!p||p.stock<i.qty)return json({error:'Бараа бэлэн биш.'},409);items.push({id:p.id,name:p.name,price:p.price,qty:i.qty});total+=p.price*i.qty;}const id=crypto.randomUUID();await db.prepare('INSERT INTO orders(id,user_id,items,total) VALUES(?,?,?,?)').bind(id,user.id,JSON.stringify(items),total).run();return json({id,total,status:'pending'},201);}
return json({error:'Not found'},404);
}catch(e){return json({error:'Системийн алдаа. Дахин оролдоно уу.'},500);}}