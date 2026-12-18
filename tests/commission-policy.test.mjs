import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {defaults,validatePolicy,previewCommission,currentMonth,nextMonth,validateEffectiveMonth,MAX_SALES} from "../admin/policy.mjs";
import {onRequest} from "../functions/api/[[route]].js";
import {handleCommissionAdmin} from "../lib/admin-commission.mjs";

test("tier boundaries, preview and eligibility",()=>{
  const p=defaults();
  assert.equal(previewCommission(p,499999,30000000).direct.amount,0);
  assert.equal(previewCommission(p,500000,30000000).direct.amount,3000000);
  assert.equal(previewCommission(p,500000,0).personal.amount,15000);
  assert.equal(previewCommission(p,5000000,0).personal.amount,500000);
  assert.equal(previewCommission(p,3200000,12000000).total,1064000);
  assert.equal(previewCommission({...p,requirePersonalMinimum:false},0,1000000).direct.amount,30000);
});
test("marginal method does not jump at thresholds",()=>{
  const p={...defaults(),calculationMode:"marginal"};
  assert.equal(previewCommission(p,1000000,0).personal.amount,20000);
  assert.equal(previewCommission(p,1000001,0).personal.amount,20000);
  assert.equal(previewCommission(p,3000000,0).personal.amount,120000);
  assert.ok(previewCommission(p,MAX_SALES,MAX_SALES).total<=MAX_SALES*.2);
});
test("reject invalid money, rate, duplicate and unordered thresholds",()=>{
  const p=defaults();
  for(const value of [1001,-1,0.5,"300",null])assert.throws(()=>validatePolicy({...p,personalTiers:[{minSales:0,rateBps:value}]}));
  assert.throws(()=>validatePolicy({...p,personalTiers:[{minSales:1,rateBps:100}]}));
  assert.throws(()=>validatePolicy({...p,personalTiers:[{minSales:0,rateBps:100},{minSales:0,rateBps:1000}]}));
  assert.throws(()=>validatePolicy({...p,directTiers:[{minSales:0,rateBps:1000},{minSales:-5,rateBps:1000}]}));
  assert.throws(()=>previewCommission(p,-1,100));
  assert.throws(()=>previewCommission(p,MAX_SALES+1,100));
});
test("effective month uses Ulaanbaatar timezone; no current or past months",()=>{
  const now=new Date("2026-12-31T16:01:00Z");
  assert.equal(currentMonth(now),"2027-01");
  assert.equal(nextMonth(now),"2027-02");
  assert.throws(()=>validateEffectiveMonth("2027-01",now));
  assert.throws(()=>validateEffectiveMonth("2027-13",now));
  assert.equal(validateEffectiveMonth("2027-02",now),"2027-02");
});

function d1(sqlite) {
  return {prepare(sql){const statement=sqlite.prepare(sql);const bound=(params)=>({
    async first(){return statement.get(...params)||null;},
    async all(){return {results:statement.all(...params)};},
    async run(){return {meta:{changes:Number(statement.run(...params).changes)}};}
  });return {...bound([]),bind:(...params)=>bound(params)};}};
}
function fixture() {
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,last_name TEXT,phone TEXT,email TEXT,created_at TEXT,email_verified INTEGER,status TEXT);
    CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT,expires INTEGER);
    INSERT INTO users VALUES('admin','Admin','','','admin@example.test','2026-12-01',1,'active'),('guest','Guest','','','guest@example.test','2026-12-01',1,'active');`);
  sqlite.exec(readFileSync(new URL("../db/migrations/003_commission_policies.sql",import.meta.url),"utf8"));
  return {sqlite,env:{DB:d1(sqlite),AUTH_ENABLED:"true",ELLEX_ADMIN_USER_IDS:"admin"}};
}
const now=new Date("2026-12-17T12:00:00Z");
const url="https://ellex.example.test/api/admin/commission-policy";
const req=(data,origin="https://ellex.example.test")=>new Request(url,data===undefined?{}:{method:"POST",headers:{"Origin":origin,"Content-Type":"application/json"},body:JSON.stringify(data)});
test("admin API enforces access, origin, cap, next month and optimistic locking",async()=>{
  const {sqlite,env}=fixture();
  const call=(data,user={id:"admin"},context=env,origin)=>handleCommissionAdmin({request:req(data,origin),env:context,db:env.DB,user,now});
  try{
    assert.equal((await call(undefined,null)).status,401);
    assert.equal((await call(undefined,{id:"guest"})).status,403);
    assert.equal((await call(undefined,{id:"admin"},{...env,ELLEX_ADMIN_USER_IDS:""})).status,403);
    assert.equal((await call(undefined,{id:"admin"},{...env,AUTH_ENABLED:"false"})).status,403);
    const initial=await (await call()).json();assert.equal(initial.active,null);assert.equal(initial.latest,null);assert.equal(initial.minimumEffectiveMonth,"2027-01");
    const body={policy:defaults(),effectiveMonth:"2027-01",expectedVersion:0};
    assert.equal((await call(body,{id:"admin"},env,"https://other.test")).status,403);
    assert.equal((await call({...body,effectiveMonth:"2026-12"})).status,400);
    assert.equal((await call({...body,policy:{...defaults(),personalTiers:[{minSales:0,rateBps:1001}]}})).status,400);
    assert.equal((await call(body)).status,201);
    assert.equal((await call(body)).status,409);
    assert.equal((await call({...body,expectedVersion:1,policy:{...defaults(),personalMinimum:1000000}})).status,201);
    const state=await (await call()).json();assert.equal(state.active,null);assert.equal(state.latest.version,2);assert.equal(state.history.length,2);
    const later=await (await handleCommissionAdmin({request:req(),env,db:env.DB,user:{id:"admin"},now:new Date("2027-01-02T00:00:00Z")})).json();
    assert.equal(later.active.version,2);
    assert.equal(later.active.policy.personalMinimum,1000000);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM commission_policy_versions").get().n,2);
  }finally{sqlite.close();}
});
test("existing API route uses verified session and exposes Admin flag only for allowlisted account",async()=>{
  const {sqlite,env}=fixture();
  try{
    const token="a".repeat(64);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
    sqlite.prepare("INSERT INTO sessions VALUES(?,?,?)").run(digest,"admin",Date.now()+100000);
    const call=(path,cookie)=>onRequest({request:new Request("https://ellex.example.test/api/"+path,{headers:cookie?{Cookie:"ellex_session="+cookie}:{}}),env});
    assert.equal((await call("admin/commission-policy")).status,401);
    const me=await (await call("me",token)).json();assert.equal(me.user.isAdmin,true);
    assert.equal((await call("admin/commission-policy",token)).status,200);
    sqlite.prepare("UPDATE sessions SET user_id='guest' WHERE token=?").run(digest);
    assert.equal((await (await call("me",token)).json()).user.isAdmin,false);
    assert.equal((await call("admin/commission-policy",token)).status,403);
    sqlite.prepare("UPDATE users SET email_verified=0 WHERE id='guest'").run();
    assert.equal((await call("admin/commission-policy",token)).status,401);
  }finally{sqlite.close();}
});
