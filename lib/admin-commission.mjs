import { defaults, currentMonth, nextMonth, validateEffectiveMonth, validatePolicy } from "../admin/policy.mjs";

// Accounts are verified by the existing session query. IDs are provisioned
// by the operator in an environment variable; sign-up cannot confer this role.
export function isAdminUser(user, env) {
  if (!user || env.AUTH_ENABLED !== "true" || typeof env.ELLEX_ADMIN_USER_IDS !== "string") return false;
  return env.ELLEX_ADMIN_USER_IDS.split(",").map(s=>s.trim()).filter(Boolean).includes(user.id);
}
const response = (data,status=200) => new Response(JSON.stringify(data),{
  status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}
});
const policyRow = row => row ? {
  version:row.version,
  effectiveMonth:row.effective_month,
  policy:validatePolicy(JSON.parse(row.policy_json)),
  createdAt:row.created_at
} : null;

async function readStatus(db, now) {
  const month=currentMonth(now);
  const active=await db.prepare("SELECT * FROM commission_policy_versions WHERE effective_month<=? ORDER BY effective_month DESC,version DESC LIMIT 1").bind(month).first();
  const latest=await db.prepare("SELECT * FROM commission_policy_versions ORDER BY version DESC LIMIT 1").first();
  const {results}=await db.prepare("SELECT version,effective_month,created_at FROM commission_policy_versions ORDER BY version DESC LIMIT 50").all();
  return {
    active:policyRow(active),latest:policyRow(latest),
    history:results.map(row=>({version:row.version,effectiveMonth:row.effective_month,createdAt:row.created_at})),
    minimumEffectiveMonth:nextMonth(now), defaults:defaults()
  };
}

export async function handleCommissionAdmin({request,env,db,user,now=new Date()}) {
  if (!user) return response({error:"Эхлээд нэвтэрнэ үү."},401);
  if (!isAdminUser(user,env)) return response({error:"Энэ хэсэгт Admin эрх шаардлагатай."},403);
  if (request.method === "GET") {
    try {return response(await readStatus(db,now));}
    catch {return response({error:"Шимтгэлийн өгөгдлийн сан хараахан бэлэн биш байна."},503);}
  }
  if (request.method !== "POST") return response({error:"Method not allowed"},405);
  if (request.headers.get("Origin")!==new URL(request.url).origin) return response({error:"Origin rejected"},403);
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) return response({error:"JSON өгөгдөл шаардлагатай."},415);
  let body,policy,month;
  try {
    const payload=await request.text();
    if (payload.length>28000) return response({error:"Тохиргооны хэмжээ хэтэрсэн."},413);
    body=JSON.parse(payload);
    if (!body || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion<0) throw new Error("Тохиргооны хувилбар буруу байна. Дахин ачаална уу.");
    policy=validatePolicy(body.policy);
    month=validateEffectiveMonth(body.effectiveMonth,now);
  } catch(e) {return response({error:e.message||"Тохиргоо буруу байна."},400);}
  try {
    // Atomic optimistic lock: a concurrent save cannot silently replace a draft.
    const row=await db.prepare(`INSERT INTO commission_policy_versions(effective_month,policy_json,created_by)
      SELECT ?,?,? WHERE COALESCE((SELECT MAX(version) FROM commission_policy_versions),0)=?
      RETURNING version`).bind(month,JSON.stringify(policy),user.id,body.expectedVersion).first();
    if (!row) return response({error:"Өөр Admin тохиргоог шинэчилсэн байна. Дахин ачаалаад шалгана уу."},409);
    return response({version:row.version,effectiveMonth:month},201);
  } catch {return response({error:"Шимтгэлийн тохиргоог хадгалж чадсангүй. Өгөгдлийн санг шалгана уу."},503);}
}
