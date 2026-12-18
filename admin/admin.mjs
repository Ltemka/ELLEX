import { MAX_SALES,MAX_TIERS,defaults,validatePolicy,previewCommission } from "./policy.mjs";

const $=id=>document.getElementById(id);
const money=value=>Number(value).toLocaleString("mn-MN")+" ₮";
const copy=value=>JSON.parse(JSON.stringify(value));
let model=defaults(),snapshot=null,busy=false,loaded=false;
const endpoint="/api/admin/commission-policy";

async function api(data) {
  const response=await fetch(endpoint,data===undefined?{cache:"no-store"}:{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok) {const err=new Error(result.error||"Системийн алдаа. Дахин оролдоно уу.");err.status=response.status;throw err;}
  return result;
}
function msg(message,error=false) {
  $("formStatus").textContent=message;
  $("formStatus").dataset.error=String(error);
}
function access(message,title="Admin хэсэг",login=false) {
  $("workspace").hidden=true;$("access").hidden=false;
  $("accessTitle").textContent=title;$("accessText").textContent=message;
  $("loginLink").hidden=!login;$("retry").hidden=false;
}
function readMoney(input) {
  if(input.value.trim()==="")return NaN;
  return Number(input.value);
}
function fieldInput(value,min,max,step,label,disabled=false) {
  const input=document.createElement("input");
  input.type="number";input.min=String(min);input.max=String(max);input.step=String(step);input.value=Number.isFinite(value)?String(value):"";
  input.setAttribute("aria-label", label);input.disabled=disabled;
  return input;
}
function updateUpperCells(key,body) {
  [...body.rows].forEach((row,i)=>{
    const next=model[key][i+1]?.minSales;
    row.cells[1].textContent=next===undefined?"Хязгааргүй":Number.isFinite(next)?money(next):"—";
  });
}
function renderRows(key,target) {
  const body=$(target);body.replaceChildren();
  model[key].forEach((tier,i)=>{
    const row=body.insertRow();
    const min=fieldInput(tier.minSales,0,MAX_SALES,1,`${i+1}-р шатлалын доод борлуулалт`,i===0);
    const rate=fieldInput(tier.rateBps/100,0,10,.01,`${i+1}-р шатлалын шимтгэлийн хувь`);
    row.insertCell().append(min);row.insertCell().className="upper";row.insertCell().append(rate);
    const remove=document.createElement("button");remove.type="button";remove.className="remove";remove.textContent="Устгах";remove.disabled=i===0;remove.setAttribute("aria-label",`${i+1}-р шатлалыг устгах`);row.insertCell().append(remove);
    min.addEventListener("input",()=>{tier.minSales=readMoney(min);updateUpperCells(key,body);changed();});
    rate.addEventListener("input",()=>{const value=readMoney(rate);tier.rateBps=Number.isFinite(value)&&Math.abs(value*100-Math.round(value*100))<1e-7?Math.round(value*100):NaN;changed();});
    remove.addEventListener("click",()=>{model[key].splice(i,1);renderRows(key,target);changed();});
  });
  updateUpperCells(key,body);
}
function appendTier(key,target) {
  if(model[key].length>=MAX_TIERS)return msg("Хамгийн ихдээ "+MAX_TIERS+" шатлалтай.",true);
  const last=model[key][model[key].length-1];
  if(!Number.isSafeInteger(last.minSales)||last.minSales>=MAX_SALES)return msg("Сүүлийн шатлалын доод дүнг шалгана уу.",true);
  model[key].push({minSales:Math.min(MAX_SALES,last.minSales+500000),rateBps:Number.isInteger(last.rateBps)?last.rateBps:0});
  renderRows(key,target);changed();
}
function renderAll() {
  renderRows("personalTiers","personalRows");renderRows("directTiers","directRows");
  $("requiresMinimum").checked=model.requirePersonalMinimum;
  $("personalMinimum").value=Number.isFinite(model.personalMinimum)?model.personalMinimum:"";
  $("personalMinimum").disabled=!model.requirePersonalMinimum;
  $("calculationMode").value=model.calculationMode;
  $("effectiveMonth").min=snapshot.minimumEffectiveMonth;
  $("effectiveMonth").value=snapshot.latest&&snapshot.latest.effectiveMonth>=snapshot.minimumEffectiveMonth?snapshot.latest.effectiveMonth:snapshot.minimumEffectiveMonth;
  renderPreview();
}
function renderPreview() {
  try{
    const result=previewCommission(model,readMoney($("previewPersonal")),readMoney($("previewDirect")));
    $("previewError").hidden=true;$("previewResults").hidden=false;
    $("personalRate").textContent="Өөрийн шимтгэл · хүрсэн "+result.personal.reachedRateBps/100+"%";
    $("directRate").textContent="Урилгын шимтгэл · хүрсэн "+result.direct.reachedRateBps/100+"%";
    $("personalPay").textContent=money(result.personal.amount);
    $("directPay").textContent=money(result.direct.amount);
    $("totalPay").textContent=money(result.total);
    $("eligibilityNote").textContent=result.eligible?"Дам шимтгэлийн доод болзол хангагдсан.":"Өөрийн борлуулалтын доод болзол хангагдаагүй. Дам шимтгэл 0 ₮.";
  }catch(e){
    $("previewError").textContent=e.message;$("previewError").hidden=false;$("previewResults").hidden=true;$("eligibilityNote").textContent="";
  }
}
function changed() {msg("Хадгалаагүй өөрчлөлт байна.");renderPreview();}
function renderHistory(){
  const body=$("historyRows");body.replaceChildren();
  if(!snapshot.history.length){const td=body.insertRow().insertCell();td.colSpan=4;td.className="empty";td.textContent="Хадгалсан хувилбар байхгүй.";return;}
  const latestByMonth=new Map();
  for(const row of snapshot.history)if(!latestByMonth.has(row.effectiveMonth))latestByMonth.set(row.effectiveMonth,row.version);
  for(const item of snapshot.history){
    const tr=body.insertRow();
    const status=item.version===snapshot.active?.version?"Идэвхтэй":
      item.effectiveMonth>=snapshot.minimumEffectiveMonth&&latestByMonth.get(item.effectiveMonth)===item.version?"Төлөвлөсөн":"Түүх";
    [String(item.version),item.effectiveMonth,item.createdAt,status].forEach(value=>tr.insertCell().textContent=value);
  }
}
async function load(){
  try{
    snapshot=await api();loaded=true;model=copy(snapshot.latest?.policy||snapshot.defaults);
    $("workspace").hidden=false;$("access").hidden=true;
    const badge=$("activeBadge");badge.hidden=false;badge.classList.toggle("live",!!snapshot.active);
    badge.textContent=snapshot.active?`Хувилбар ${snapshot.active.version} · Идэвхтэй`:"Идэвхтэй нөхцөл байхгүй";
    renderAll();renderHistory();
    msg(snapshot.latest?`Сүүлд хадгалсан хувилбар: ${snapshot.latest.version}`:"Жишиг шатлал. Хадгалж байж хувилбар үүснэ.");
    return true;
  }catch(e){loaded=false;access(e.message,e.status===401?"Нэвтрэх шаардлагатай":e.status===403?"Admin эрх шаардлагатай":"Тохиргоо ачаалагдсангүй",e.status===401||e.status===403);return false;}
}
$("addPersonal").onclick=()=>appendTier("personalTiers","personalRows");
$("addDirect").onclick=()=>appendTier("directTiers","directRows");
$("requiresMinimum").onchange=()=>{model.requirePersonalMinimum=$("requiresMinimum").checked;$("personalMinimum").disabled=!model.requirePersonalMinimum;changed();};
$("personalMinimum").oninput=()=>{model.personalMinimum=readMoney($("personalMinimum"));changed();};
$("calculationMode").onchange=()=>{model.calculationMode=$("calculationMode").value;changed();};
$("effectiveMonth").onchange=changed;
$("previewPersonal").oninput=renderPreview;$("previewDirect").oninput=renderPreview;
$("reset").onclick=()=>{if(!snapshot||busy)return;model=copy(snapshot.latest?.policy||snapshot.defaults);renderAll();msg("Хадгалсан тохиргоонд буцаалаа.");};
$("retry").onclick=load;
$("policyForm").onsubmit=async event=>{
  event.preventDefault();if(!loaded||busy)return;
  let policy;
  try{policy=validatePolicy(model);if(!$("effectiveMonth").value||$("effectiveMonth").value<snapshot.minimumEffectiveMonth)throw new Error("Дараагийн сар эсвэл түүнээс хойших хугацаа сонгоно уу.");}
  catch(e){msg(e.message,true);return;}
  busy=true;$("save").disabled=true;$("reset").disabled=true;msg("Хадгалж байна...");
  try{
    const result=await api({policy,effectiveMonth:$("effectiveMonth").value,expectedVersion:snapshot.latest?.version||0});
    if(await load())msg("Хувилбар "+result.version+" хадгалагдлаа. Хэрэгжих сар: "+result.effectiveMonth+".");
  }catch(e){msg(e.message,true);}
  finally{busy=false;$("save").disabled=false;$("reset").disabled=false;}
};
load();
