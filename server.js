const {DatabaseSync}=require('node:sqlite'),crypto=require('node:crypto'),fs=require('fs')
const port=Number(process.env.PORT||4173),host='127.0.0.1:'+port
let token=process.env.THREADS_TOKEN
let db,state
function initialize(){
db=new DatabaseSync(process.env.DB_FILE||'threadline.sqlite')
db.exec('create table if not exists workspace(id integer primary key,data text)')
state=JSON.parse(db.prepare('select data from workspace').get()?.data||'null')||{posts:[],prefs:{slots:['09:00','14:30','18:00'],theme:'Light',clock:'12',format:'en-US'}}
}
const save=()=>db.prepare('insert or replace into workspace values(1,?)').run(JSON.stringify(state))
const check=(v,m='Invalid request')=>{if(!v)throw Error(m)}
let sid,busy=false
const digest=value=>crypto.createHash('sha256').update(value).digest('hex')
function session(res,remember){
 sid=crypto.randomUUID()
 state.device=remember?{hash:digest(sid),until:Date.now()+90*86400000}:null
 res.setHeader('Set-Cookie','tl='+sid+'; HttpOnly; SameSite=Strict; Path=/'+(remember?'; Max-Age=7776000':''))
 save()
}
function startScheduler(){
initialize()
if(state.profile?.live&&!token){state.waiting=state.profile.id;state.profile=null}
for(const p of state.posts)if(p.status==='Publishing'){p.status='Failed';p.error='Interrupted. Check Threads before retrying.'}
save()
setInterval(tick,3000);tick()
}
async function graph(path,data,credential=token){
 check(credential,'Enter your Threads access token in Settings.')
 const r=await fetch('https://graph.threads.net/v1.0/'+path,{headers:{Authorization:'Bearer '+credential},redirect:'error',signal:AbortSignal.timeout(30000),...(data?{method:'POST',body:new URLSearchParams(data)}:{})})
 const j=await r.json()
 check(r.ok&&j.id,String(j.error?.message||'Threads request failed').replaceAll(credential,'[hidden]'))
 return j
}
async function tick(){
 if(busy||state.waiting)return
 const p=state.posts.filter(x=>x.status==='Scheduled'&&x.at<=Date.now()).sort((a,b)=>a.at-b.at)[0]
 if(!p)return
 busy=true;p.status='Publishing';save()
 try{
 const verify=()=>check(state.profile&&p.owner===state.profile.id,'Reconnect the original profile and retry')
 verify()
 if(state.profile.live){
 check((await graph('me?fields=id')).id===p.owner,'Profile mismatch')
 for(let i=p.ids.length;i<p.parts.length;i++){
 verify()
 const {text,image}=p.parts[i]
 const c=await graph('me/threads',{media_type:image?'IMAGE':'TEXT',text,...(image?{image_url:image}:{}),...(i?{reply_to_id:p.ids[i-1]}:{})})
 if(image)for(let j=0;j<20;j++){
 await new Promise(r=>setTimeout(r,3000))
 const {status}=await graph(c.id+'?fields=id,status')
 if(status==='FINISHED')break
 check(status==='IN_PROGRESS'&&j<19,'Image processing failed')
 }
 verify()
 p.ids.push((await graph('me/threads_publish',{creation_id:c.id})).id);save()
 }
 }
 p.status='Published';p.at=Date.now()
 }catch(e){p.status='Failed';p.error=e.message}
 busy=false;save()
}
async function action(a){
 if(a.op==='logout'){sid=null;state.device=null;state.binding=null}
 if(a.op==='connect'){
 const candidate=a.token?.trim()||process.env.THREADS_TOKEN
 if(a.live){
 check(candidate,'Paste your Threads user access token first.')
 check(/^[!-~]+$/.test(candidate),'Paste only the token, without spaces or quotes.')
 }
 const u=a.live?await graph('me?fields=id,username',null,candidate):{id:'demo',username:state.email.split('@')[0]}
 check(u.username,'Could not verify the Threads username.')
 if(a.restore)check(state.binding&&a.restore===state.binding&&state.waiting===u.id,'Please reconnect in Settings.')
 else state.binding=a.live&&a.remember&&a.token?crypto.randomUUID():null
 state.waiting=null
 token=a.live?candidate:process.env.THREADS_TOKEN
 state.profile={id:u.id,name:u.username,live:!!a.live}
 }
 if(a.op==='disconnect'){state.binding=null;state.waiting=null;state.profile=null;token=process.env.THREADS_TOKEN}
 if(a.op==='prefs'){
 new Intl.DateTimeFormat('en',{timeZone:a.zone})
 state.prefs={zone:a.zone,slots:a.slots,theme:a.theme,format:a.format,clock:a.clock}
 }
 const p=state.posts.find(x=>x.id===a.id)
 if(a.op==='delete'||a.op==='retry'){
 check(p&&p.status!=='Publishing','Post unavailable')
 if(a.op==='delete')state.posts=state.posts.filter(x=>x!==p)
 else{check(p.status==='Failed'&&state.profile&&state.profile.id===p.owner,'Reconnect original account');p.status='Scheduled';p.at=Date.now();delete p.error}
 }
 if(a.op==='save'){
 check(a.rows.length&&a.rows.length<=100,'Use 1–100 posts')
 check(!a.id||p&&['Scheduled','Draft'].includes(p.status)&&a.rows.length===1,'Post unavailable')
 const rows=a.rows.map(r=>{
 check(r.parts.length&&r.parts.every(t=>typeof t.text==='string'&&t.text.trim()&&[...t.text].length<=500&&(!t.image||new URL(t.image).protocol==='https:')),'Each part needs 1–500 characters and an optional HTTPS image URL')
 if(!a.draft){
 check(state.profile&&a.owner===state.profile.id,'Confirm your profile in Settings')
 check(a.now||Number.isFinite(r.at)&&r.at>Date.now(),'Choose a future date and time')
 }
 return {id:a.id||crypto.randomUUID(),owner:state.profile?.id,name:state.profile?.name,parts:r.parts,ids:[],at:a.now?Date.now():r.at,status:a.draft?'Draft':'Scheduled',updated:Date.now()}
 })
 state.posts=state.posts.filter(x=>x!==p).concat(rows)
 }
 if(a.op)save()
}
require('http').createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src https: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
 try{
 check(req.headers.host===host)
 if(['/','/app.js','/style.css'].includes(req.url)){
 res.setHeader('Content-Type',({'/':'text/html','/app.js':'text/javascript','/style.css':'text/css'})[req.url]+'; charset=utf-8')
 return res.end(fs.readFileSync(req.url==='/'?'index.html':req.url.slice(1)))
 }
 check(req.url==='/api'&&req.method==='POST'&&req.headers.origin==='http://'+host)
 let body='';req.setEncoding('utf8');for await(const c of req){body+=c;check(body.length<6000000,'Too large')}
 const a=JSON.parse(body)
 const cookie=req.headers.cookie?.split('; ').find(x=>x.startsWith('tl='))?.slice(3)
 let auth=!!cookie&&(state.device?state.device.until>Date.now()&&digest(cookie)===state.device.hash:cookie===sid)
 if(a.op==='login'){
 check(a.password.length>=8&&a.email.includes('@'),'Use an email and at least eight password characters')
 const salt=state.salt||crypto.randomUUID(),hash=crypto.scryptSync(a.password,salt,64).toString('hex')
 if(!state.email){Object.assign(state,{salt,hash,email:a.email});state.prefs.zone=a.zone;save()}
 check(state.email===a.email&&state.hash===hash,'Incorrect email or password')
 session(res,!!a.remember);auth=true
 }else if(auth){
 await action(a)
 if(a.op==='remember'||(a.op==='connect'&&a.remember&&!a.restore))session(res,true)
 if(a.op==='logout'){auth=false;res.setHeader('Set-Cookie','tl=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')}
 }
 else check(!a.op,'Sign in again')
 const {hash,salt,device,...view}=state
 res.end(JSON.stringify(auth?{...view,remembering:!!device,acceptsToken:true,configured:!!process.env.THREADS_TOKEN}:{registered:!!state.email}))
 }catch(e){res.end(JSON.stringify({error:e.message}))}
}).on('error',e=>{
 if(e.code!=='EADDRINUSE')throw e
 console.error('Port '+port+' is already in use. To restart Threadline, run: node restart.js')
 process.exitCode=1
}).listen(port,'127.0.0.1',()=>{
 startScheduler()
 console.log('Threadline at http://'+host)
 if(process.argv.includes('--open'))require('node:child_process').spawn('explorer.exe',['http://'+host],{windowsHide:true}).on('error',()=>console.log('Open the address above in your browser.'))
})
