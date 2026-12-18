// Validate and price a request from current server-side product rows.
// Inventory and payment remain unchanged: preorder requests are not paid orders.
export async function buildCatalogOrder(body,findProduct){
 const bad=(error,httpStatus=400)=>({error,httpStatus});
 if(!body||!Array.isArray(body.items)||body.items.length<1||body.items.length>30)return bad('Сагс буруу.');
 const items=[],seen=new Set();let total=0,preorder=false;
 for(const i of body.items){
  if(!i||typeof i.id!=='string'||i.id.length<1||i.id.length>100||seen.has(i.id)||!Number.isInteger(i.qty)||i.qty<1||i.qty>99)return bad('Тоо ширхэг буруу.');
  seen.add(i.id);
  const p=await findProduct(i.id);
  if(!p||!Number.isSafeInteger(p.price)||p.price<=0)return bad('Бараа олдсонгүй эсвэл үнэ баталгаажаагүй.',409);
  const backorder=!Number.isSafeInteger(p.stock)||p.stock<i.qty;
  preorder=preorder||backorder;
  items.push({id:p.id,name:p.name,price:p.price,qty:i.qty,preorder:backorder});
  total+=p.price*i.qty;
  if(!Number.isSafeInteger(total))return bad('Захиалгын дүн буруу.');
 }
 if(preorder&&body.preorderAccepted!==true)return bad('Нөөц хүрэлцэхгүй тул урьдчилсан захиалгыг зөвшөөрнө үү.',409);
 return {items,total,status:preorder?'preorder':'pending'};
}
