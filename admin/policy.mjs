// Shared, deterministic MNT commission-policy validation and preview.
export const MAX_SALES = 1_000_000_000_000;
export const CAP_BPS = 1000;
export const BONUS_POOL_BPS = 1000;
export const MAX_TIERS = 40;
const tier = (minSales, rateBps) => ({ minSales, rateBps });

export function defaults() {
  return {
    personalTiers: [tier(0,100),tier(500000,300),tier(1000000,500),tier(3000000,700),tier(5000000,1000)],
    directTiers: [tier(0,0),tier(1000000,300),tier(3000000,500),tier(10000000,700),tier(30000000,1000)],
    requirePersonalMinimum: true,
    personalMinimum: 500000,
    calculationMode: "flat"
  };
}

function isMoney(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_SALES;
}
function validateTiers(tiers, label) {
  if (!Array.isArray(tiers) || tiers.length < 1 || tiers.length > MAX_TIERS) throw new Error(label + ": 1–" + MAX_TIERS + " шатлал байна.");
  let prev = -1;
  return tiers.map((t,i) => {
    if (!t || !isMoney(t.minSales) || (i === 0 && t.minSales !== 0) || t.minSales <= prev)
      throw new Error(label + ": доод дүн 0-өөс эхэлж, давхцахгүй өсөх ёстой.");
    if (!Number.isInteger(t.rateBps) || t.rateBps < 0 || t.rateBps > CAP_BPS)
      throw new Error(label + ": шимтгэл 0–10% байна (0.01%-ийн нарийвчлалтай).");
    prev = t.minSales;
    return tier(t.minSales,t.rateBps);
  });
}
export function validatePolicy(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Тохиргоо буруу байна.");
  if (typeof input.requirePersonalMinimum !== "boolean" || !isMoney(input.personalMinimum))
    throw new Error("Өөрийн борлуулалтын доод болзлыг шалгана уу.");
  if (!["flat","marginal"].includes(input.calculationMode)) throw new Error("Тооцооллын аргаа сонгоно уу.");
  return {
    personalTiers: validateTiers(input.personalTiers,"Өөрийн борлуулалт"),
    directTiers: validateTiers(input.directTiers,"Шууд урьсан борлуулагч"),
    requirePersonalMinimum: input.requirePersonalMinimum,
    personalMinimum: input.personalMinimum,
    calculationMode: input.calculationMode
  };
}
export function currentMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Ulaanbaatar",year:"numeric",month:"2-digit"}).formatToParts(now);
  return parts.find(x=>x.type==="year").value + "-" + parts.find(x=>x.type==="month").value;
}
export function nextMonth(now = new Date()) {
  const [y,m] = currentMonth(now).split("-").map(Number);
  return String(y + (m===12?1:0)).padStart(4,"0") + "-" + String(m===12?1:m+1).padStart(2,"0");
}
export function validateEffectiveMonth(month, now = new Date()) {
  if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month) || month < nextMonth(now))
    throw new Error("Шинэ нөхцөл дараагийн сарын 1-нээс эсвэл түүнээс хойш хэрэгжинэ.");
  return month;
}
function calculateValidated(amount, tiers, mode) {
  const reached = [...tiers].reverse().find(t => amount >= t.minSales);
  let weighted = 0;
  if (mode === "flat") weighted = amount * reached.rateBps;
  else for (let i=0;i<tiers.length;i++) {
    const min=tiers[i].minSales;
    const max=i+1<tiers.length?tiers[i+1].minSales:amount;
    const slice=Math.max(0,Math.min(amount,max)-min);
    weighted += slice*tiers[i].rateBps;
  }
  return { amount: Math.floor(weighted / 10000), reachedRateBps: reached.rateBps };
}
// Preview only: both inputs represent distinct confirmed retail sales, net of returns.
// No personal consumption or recruitment payments enter these inputs.
export function previewCommission(rawPolicy, personalSales, directSales) {
  const policy=validatePolicy(rawPolicy);
  if (!isMoney(personalSales) || !isMoney(directSales)) throw new Error("Борлуулалтын дүн бүхэл төгрөгөөр, 0–1 их наядын хооронд байна.");
  const personal=calculateValidated(personalSales,policy.personalTiers,policy.calculationMode);
  const eligible=!policy.requirePersonalMinimum||personalSales>=policy.personalMinimum;
  const direct=eligible?calculateValidated(directSales,policy.directTiers,policy.calculationMode):{amount:0,reachedRateBps:0};
  return {personal,direct,eligible,total:personal.amount+direct.amount};
}
