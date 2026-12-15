// Windows only. Restart only the matching Threadline listener on localhost.
const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const {DatabaseSync}=require('node:sqlite')
process.chdir(__dirname)
process.env.PORT='4173'
const origin='http://127.0.0.1:4173'
function listener(){
 const lines=execFileSync('netstat.exe',['-ano','-p','tcp'],{encoding:'utf8',windowsHide:true})
 return Number(lines.match(/^\s*TCP\s+127\.0\.0\.1:4173\s+0\.0\.0\.0:0\s+\S+\s+(\d+)\s*$/im)?.[1]||0)
}
async function verify(){
 for(const file of ['index.html','app.js']){
 const res=await fetch(origin+'/'+(file==='index.html'?'':file),{redirect:'error',signal:AbortSignal.timeout(3000)})
 if(!res.ok||!(Buffer.from(await res.arrayBuffer())).equals(fs.readFileSync(file)))throw Error('Port 4173 does not match this Threadline folder. Nothing stopped.')
 }
 const db=new DatabaseSync(process.env.DB_FILE||'threadline.sqlite',{readOnly:true})
 try{
 const state=JSON.parse(db.prepare('select data from workspace').get().data)
 if(state.posts.some(p=>p.status==='Publishing'||(p.status==='Scheduled'&&p.at<Date.now()+15000)))throw Error('A post is due or publishing. Wait until it finishes before restarting.')
 }finally{db.close()}
}
async function restart(){
 const pid=listener()
 if(pid){
 await verify()
 if(listener()!==pid)throw Error('Listener changed. Run node restart.js again.')
 execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
 "$ErrorActionPreference='Stop'; $proc=Get-Process -Id "+pid+"; if ($proc.ProcessName -ne 'node') {throw 'Listener is not Node.js'}; Stop-Process -InputObject $proc -ErrorAction Stop; $proc.WaitForExit(5000) | Out-Null"],{windowsHide:true})
 console.log('Stopped the previous Threadline server.')
 }
 process.argv.push('--open')
 require('./server')
}
if(require.main===module)restart().catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={verify,listener}
