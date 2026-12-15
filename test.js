const assert=require('node:assert/strict')
process.env.DB_FILE=':memory:'
process.env.PORT='14598'
delete process.env.THREADS_TOKEN
require('./server')
const origin='http://127.0.0.1:14598'
let cookie=''
async function request(data={}){
 const res=await fetch(origin+'/api',{method:'POST',headers:{origin,cookie},body:JSON.stringify(data)})
 cookie=res.headers.get('set-cookie')?.split(';')[0]||cookie
 return res.json()
}
async function test(){
 assert.equal((await request()).registered,false)
 assert.equal((await request({op:'login',email:'test@example.com',password:'test-pass',zone:'Asia/Kolkata'})).acceptsToken,true)
 const original=global.fetch
 global.fetch=(url,options)=>{
 if(url===origin+'/api')return original(url,options)
 assert.equal(url,'https://graph.threads.net/v1.0/me?fields=id,username')
 return options.headers.Authorization==='Bearer fake-secret'
 ?Response.json({id:'123',username:'test_user'})
 :Response.json({error:{message:'Invalid token'}},{status:401})
 }
 const live={op:'connect',live:true}
 assert.ok((await request(live)).error)
 assert.equal((await request({...live,token:'invalid'})).error,'Invalid token')
 const connected=await request({...live,token:'fake-secret'})
 assert.equal(connected.profile.name,'test_user')
 assert.equal(connected.profile.live,true)
 assert.ok(!JSON.stringify(connected).includes('fake-secret'))
 await request({op:'disconnect'})
 assert.ok((await request(live)).error)
 global.fetch=original
 await request({op:'connect'})
 const rows=[{parts:[{text:'one'},{text:'two'}],at:Date.now()+800}]
 const draft=await request({op:'save',draft:true,rows})
 assert.equal(draft.posts[0].status,'Draft')
 const id=draft.posts[0].id
 const schedule={op:'save',owner:'demo',rows,id}
 assert.ok((await request({...schedule,rows:[{parts:[{text:'x'.repeat(501)}]}]})).error)
 assert.equal((await request(schedule)).posts[0].status,'Scheduled')
 await request({op:'disconnect'})
 await new Promise(r=>setTimeout(r,3500))
 assert.equal((await request()).posts[0].status,'Failed')
 await request({op:'connect'})
 await request({op:'retry',id})
 await new Promise(r=>setTimeout(r,3300))
 const view=await request()
 assert.equal(view.posts[0].status,'Published')
 assert.equal(view.posts[0].parts.length,2)
 const mock={className:'',value:'',style:{},insertAdjacentHTML(){}}
 const context={document:{body:mock,querySelector:()=>mock,querySelectorAll:()=>[]},window:{scrollTo(){}},structuredClone,viewData:view,console}
 require('vm').runInNewContext(require('fs').readFileSync('app.js','utf8').split('guard(async()=>{await api();await restoreKey()')[0]+
 'state=viewData;({posts,prefs,profile}=state);for(let i=0;i<8;i++)go(i);if(stamp(instant("2027-05-01","11:00"))!=="2027-05-01T11:00")throw Error("Timezone")',context)
 assert.equal((await request({op:'delete',id})).posts.length,0)
 assert.equal((await request({op:'logout'})).registered,true)
 assert.ok((await request(schedule)).error)
 console.log('Demo lifecycle and screen rendering checks passed')
}
test().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})

