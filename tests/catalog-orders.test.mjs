import test from 'node:test';import assert from 'node:assert/strict';
import {buildCatalogOrder} from '../lib/catalog-orders.mjs';
import {normalizeOrders,statusInfo,summarize,filterOrders} from '../account/data.mjs';
const lookup=async id=>({a:{id:'a',name:'A',price:149900,stock:0},b:{id:'b',name:'B',price:29900,stock:3}})[id];
test('zero stock gives a preorder only with explicit acknowledgement',async()=>{const items=[{id:'a',qty:2,price:1}];assert.equal((await buildCatalogOrder({items},lookup)).httpStatus,409);const result=await buildCatalogOrder({items,preorderAccepted:true},lookup);assert.equal(result.status,'preorder');assert.equal(result.total,299800);assert.equal(result.items[0].preorder,true)});
test('in stock retains regular pending status',async()=>{const result=await buildCatalogOrder({items:[{id:'b',qty:3}]},lookup);assert.equal(result.status,'pending');assert.equal(result.total,89700)});
test('mixed and insufficent stock require preorder approval',async()=>{const items=[{id:'a',qty:1},{id:'b',qty:4}];const result=await buildCatalogOrder({items,preorderAccepted:true},lookup);assert.equal(result.status,'preorder');assert.equal(result.total,269500);assert.equal(result.items[1].preorder,true)});
test('invalid IDs, duplicate, excessive quantity and tampered request rejected',async()=>{for(const items of [[{id:'z',qty:2}],[{id:'b',qty:0}],[{id:'b',qty:100}],[{id:'b',qty:1},{id:'b',qty:1}],[null]])assert.ok((await buildCatalogOrder({items,preorderAccepted:true},lookup)).error)});
test('preorder appears in account pending filter',()=>{const orders=normalizeOrders([{id:'pre',items:[],total:123,status:'preorder'}]);assert.equal(statusInfo('preorder')[0],'Урьдчилсан захиалга');assert.equal(summarize(orders).pending,1);assert.equal(filterOrders(orders,{status:'pending'}).length,1)});

import {onRequest} from '../functions/api/[[route]].js';
import {DatabaseSync} from 'node:sqlite';
test('POST preorder writes only a validated order and leaves stock unchanged',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
 sql.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,last_name TEXT,phone TEXT,email TEXT,created_at TEXT,email_verified INTEGER,status TEXT);
 CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT,expires INTEGER);
 CREATE TABLE products(id TEXT PRIMARY KEY,name TEXT,category TEXT,price INTEGER,stock INTEGER);
 CREATE TABLE orders(id TEXT PRIMARY KEY,user_id TEXT,items TEXT,total INTEGER,status TEXT DEFAULT 'pending',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 INSERT INTO users VALUES('person','Person','','','','',1,'active');
 INSERT INTO products VALUES('p','Sample','HOME',19900,0);`);
 const db={prepare(q){const s=sql.prepare(q);return {bind(...p){return {async first(){return s.get(...p)||null},async run(){return {meta:{changes:Number(s.run(...p).changes)}}}}}}}};
 const token='a'.repeat(64),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 sql.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest,'person',Date.now()+100000);
 const request=async (body,{cookie=true,origin='https://ellex.test'}={})=>onRequest({request:new Request('https://ellex.test/api/orders',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:'ellex_session='+token}:{})},body:JSON.stringify(body)}),env:{DB:db}});
 const items=[{id:'p',qty:3,price:1}];
 assert.equal((await request({items,preorderAccepted:true},{cookie:false})).status,401);
 assert.equal((await request({items,preorderAccepted:true},{origin:'https://other.test'})).status,403);
 assert.equal((await request({items})).status,409);
 const response=await request({items,preorderAccepted:true});
 assert.equal(response.status,201);
 const order=await response.json();
 assert.equal(order.total,59700);assert.equal(order.status,'preorder');
 const saved=sql.prepare('SELECT * FROM orders').get();
 assert.equal(saved.status,'preorder');assert.equal(saved.user_id,'person');assert.equal(JSON.parse(saved.items)[0].qty,3);
 assert.equal(sql.prepare('SELECT stock FROM products').get().stock,0);
 }finally{sql.close()}
});
