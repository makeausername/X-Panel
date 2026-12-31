import assert from "node:assert/strict"
import {readFileSync,writeFileSync} from "node:fs"
import {createHmac,randomUUID} from "node:crypto"
import {setTimeout as wait} from "node:timers/promises"
const base='http://127.0.0.1:4285',dir='.local/verify/'
function otp(secret){
 const bits=Array.from(secret,x=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(x).toString(2).padStart(5,'0')).join('')
 const k=Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2)))
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)))
 const mac=createHmac('sha1',k).update(counter).digest()
 return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0')
}
export function client(area){
 let cookie=''
 return async(action='',body={},status=200)=>{
 const r=await fetch(base+'/api/'+area+'/'+(action?'action/'+action:'state'),{method:action?'POST':'GET',headers:{Cookie:cookie,'X-Panel':'local','Content-Type':'application/json'},body:action?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)})
 const v=await r.json()
 assert.equal(r.status,status,action+' '+(v.error||'')+' '+(v.trace||''))
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
 return v
 }}
const admin=client("admin"),user=client("user"),other=client("user")
const key=readFileSync(dir+'setup.txt','utf8')
const owner={email:"owner@example.invalid",password:createHmac("sha256",key).update("test-owner").digest("hex"),key}
const secret=(await admin()).setup?(await admin("prepare",owner)).secret:readFileSync(dir+'factor','utf8')
if((await admin()).setup){
 writeFileSync(dir+'factor',secret,{mode:0o600});await admin("setup",{...owner,code:otp(secret)})
}else{
 try{await admin("login",{...owner,code:otp(secret)})}catch{await wait(31000);await admin("login",{...owner,code:otp(secret)})}
}
await admin('prepare',owner,409)
const suffix=randomUUID().slice(0,8)
async function register(c,seed){
 const email=seed+suffix+'@example.invalid',password=randomUUID()
 await c("code",{email,purpose:'register'})
 await c('register',{email,password,code:readFileSync(dir+'inbox.txt','utf8').trim().split(' ').at(-1)})
 return {email,password}
}
const login=await register(user,'a')
await register(other,'b')
await user('settings',{},403)
const {id}=await admin('plan',{name:'漫游 '+suffix,en:'Roam '+suffix,price:2500,quota:20480,months:1,devices:3,speed:100,group:'default',currency:'CNY'})
const plan={id,revision:1,key:randomUUID()}
const o=await user('order',plan)
assert.equal((await user('order',plan)).id,o.id)
await other('pay',o,403)
await Promise.all([user('pay',o),user('pay',o)])
let s=await user()
assert.equal(s.periods.length,1);assert.equal(s.ledger.length,1)
const uid=s.me[0].id
const oid=await user('order',{...plan,key:randomUUID()})
await user("pay",{...oid,kind:"delay"})
assert.equal((await user()).periods.length,1)
await admin("fulfill",oid)
s=await user()
assert.equal(s.periods.length,2)
assert.equal(s.periods[0].starts,s.periods[1].ends)
console.log("PASS setup, MFA, user isolation, quote, duplicate payment, delayed fulfillment, renewal")
await admin("sample",{id:1,uid,amount:256})
for(let i=0;i<12;i++){s=await user();if(s.services[0].used===256)break;await wait(1000)}
assert.equal(s.services[0].used,256)
assert.ok((await admin()).nodes[0].reachable)
await admin("refund",{...oid,note:"test",password:owner.password})
await admin("refund",{...oid,note:"replay",password:owner.password})
s=await user()
assert.equal(s.services[0].used,256)
assert.equal(s.ledger.filter(x=>x.kind==='refund').length,1)
await user("device",{name:"Phone"})
const ticket=await user("ticket",{name:"Test",text:"Hi"})
await admin("reply",{...ticket,internal:true,text:"Private"})
await other("reply",{...ticket,text:"Denied"},403)
assert.equal((await user()).tickets[0].replies.length,1)
await admin("coupon",{code:suffix,amount:20,remaining:1})
await Promise.all([user,other].map(async c=>{try{await c("order",{...plan,coupon:suffix,key:randomUUID()})}catch(e){if(e.actual!==409||!e.message.includes('coupon'))throw e}}))
assert.equal((await admin()).coupons.find(x=>x.code===suffix.toUpperCase()).remaining,0)
await admin("credit",{id:uid,currency:"CNY",amount:3000,note:"test",password:owner.password})
const bal=await user('order',{...plan,key:randomUUID()})
await user("balance",bal)
assert.equal((await user()).wallet[0].balance,500)
console.log("PASS probe, node usage, refund replay, device, ticket privacy, coupon concurrency, wallet")
writeFileSync(dir+"browser.json",JSON.stringify({owner,secret,login}),{mode:0o600})
