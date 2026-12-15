// Browser-local storage. Other scripts on this origin can also use the key.
const loginSlot='threadline-local'
let remembered=false
async function credentialRecord(action,record){
 const db=await new Promise((resolve,reject)=>{
  const request=indexedDB.open('ThreadlineSignIn',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('logins')
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>reject(request.error)
 })
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('logins',action==='get'?'readonly':'readwrite')
   const store=tx.objectStore('logins')
   const req=action==='put'?store.put(record,loginSlot):store[action](loginSlot)
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
  })
 }finally{db.close()}
}
async function rememberLogin(credentials){
 const secret=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const bytes=new TextEncoder().encode(JSON.stringify(credentials))
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},secret,bytes)
 await credentialRecord('put',{secret,iv,encrypted})
 remembered=true
}
async function savedLogin(){
 const record=await credentialRecord('get')
 if(!record)return
 remembered=true
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},record.secret,record.encrypted)
 return JSON.parse(new TextDecoder().decode(bytes))
}
async function forgetLogin(){
 await credentialRecord('delete')
 remembered=false
}

const $=s=>document.querySelector(s),root=$('#root'),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
let state={},prefs,profile,posts,page='Overview',mode='Scheduled',edit,parts,day,when,zone,cursor,week=false,batch=[],search='',filter='',timer,pending=false
const titles=['Overview','Post Queue','Calendar','Bulk Upload','Drafts','Published','Settings','Create Post']
const subtitles=['Your Threads publishing schedule and recent activity at a glance.','Manage your posts in chronological order.','Visualise and reschedule your upcoming Threads posts.','Import a CSV file, review and fix posts inline, and schedule them in one batch.','Unfinished Threads posts and ideas saved for later.','Archive of published posts.','Manage your connected Threads account, timezone, and workspace preferences.','Compose a Threads post or connected thread and preview it live.']
const paths=['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1','M3 5h18v16H3z M3 10h18M7 3v4M17 3v4','M12 16V3m-5 5 5-5 5 5M3 14v6h18v-6','M5 3h9l5 5v13H5z M9 12h6M9 16h5','M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M8 12l3 3 6-6','M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2l8.7 5v10L12 22l-8.7-5V7z','M12 4v16M4 12h16']
const icon=i=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>`
const btn=(label,action,cls='')=>`<button type="button" class="${cls}" data-do="${esc(action)}">${label}</button>`
const tag=(s,label=s)=>`<span class="tag ${s}">${esc(label)}</span>`
const opts=(items,v)=>items.map(x=>`<option ${x===v?'selected':''}>${esc(x)}</option>`).join('')
const logo='<h2 class="row"><b class="logo">@</b> Threadline</h2>'
const account=()=>profile?`@${esc(profile.name)} ${tag('Connected',profile.live?'Live':'Demo')}`:'Disconnected'
const zones=()=>opts([...new Set([prefs.zone,'UTC',...Intl.supportedValuesOf('timeZone')])],zone||prefs.zone)
function toast(s){let out=$('output');out.hidden=false;out.textContent=s;clearTimeout(timer);timer=setTimeout(()=>out.hidden=true,4000)}
async function api(a={}){
 const r=await fetch('/api',{method:'POST',body:JSON.stringify(a)})
 const data=await r.json()
 if(data.error)throw Error(data.error)
 state=data;({prefs,profile,posts}=data)
}
function stamp(t=Date.now(),z=prefs.zone){
 const v=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:z,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(t).map(x=>[x.type,x.value]))
 return `${v.year}-${v.month}-${v.day}T${v.hour}:${v.minute}`
}
function instant(d,t,z=prefs.zone){
 const target=d+'T'+t
 let base=Date.parse(target+'Z'),n=base
 if(!Number.isFinite(n))return NaN
 for(let i=0;i<3;i++)n+=base-Date.parse(stamp(n,z)+'Z')
 return stamp(n,z)===target?n:NaN
}
const date=(t=Date.now())=>stamp(t).slice(0,10)
const shift=(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10)
const time=t=>new Date(t).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',hour12:prefs.clock==='12',timeZone:prefs.zone})
const fmt=t=>(prefs.format==='ISO'?date(t):new Date(t).toLocaleDateString(prefs.format,{dateStyle:prefs.format==='en-US'?'medium':'short',timeZone:prefs.zone}))+' · '+time(t)
const upcoming=()=>posts.filter(p=>['Scheduled','Publishing'].includes(p.status)).sort((a,b)=>a.at-b.at)
function go(i){page=titles[i];search=filter='';zone=null;cursor=date();if(i===7)compose();else render();window.scrollTo(0,0)}
const nav=i=>btn(icon(i)+titles[i],'go '+i,i===7?'primary':titles[i]===page?'active':'')
function render(){
 document.body.className=prefs?.theme==='Dark'?'dark':''
 if(!state.email||page==='Welcome'){
 root.innerHTML=`<div class="center">${logo}<section class="stack">${state.email?`<h1>Welcome to Threadline</h1><p>Write connected threads, schedule posts and import CSV batches.</p>${connect()}${btn('Go to Dashboard','go 0')}`:`<h1>${state.registered?'Sign in to Threadline':'Create your workspace'}</h1><p>Schedule and manage your Threads posts in one calm workspace.</p><form class="stack"><label>Email<input type="email" required name="email"></label><label>Password<input type="password" required minlength="8" placeholder="At least 8 characters" name="password"></label><label class="row"><input type="checkbox" name="remember"> Keep me signed in for 90 days</label><button class="primary">${state.registered?'Sign In':'Get Started'}</button></form><small>Single-user workspace stored on this computer.</small>`}</section></div>`
 return
 }
 let i=titles.indexOf(page)
 root.innerHTML=`<aside>${logo}${nav(7)}<small>Workspace</small>${[0,1,2,3].map(nav).join('')}<small>Library</small>${nav(4)+nav(5)}<div class="push"></div>${nav(6)}<p class="entry">${account()}</p></aside><main><header><div><h1>${edit&&i===7?'Edit Post':page}</h1><p>${subtitles[i]}</p></div>${i===7?account():i===6?'':nav(7)}</header><div id="view" class="stack"></div></main>`
 ;[overview,queue,calendar,upload,queue,queue,settings,editor][i]()
}
const view=s=>$('#view').innerHTML=s
function connect(){
 if(!state.acceptsToken)return `<h3>Restart Threadline to connect</h3><p class="danger">An older server is running. Close the Threadline terminal, double-click Start Threadline.cmd, then sign in again. Refreshing the browser alone cannot update the server.</p>${btn('Use demo profile','demo')}`
 return `<h3>Connect your Threads account</h3><p>Demo posts stay on this computer. Live mode publishes to Threads.</p>${btn('Use demo profile','demo')}
<label for="threads-token">Threads user access token</label>
<div class="row"><input style="flex:1 1 190px" type="password" id="threads-token" aria-describedby="token-status" autocomplete="off" spellcheck="false" placeholder="${state.configured?'Use configured token or paste a replacement':'Paste your token from Meta'}">${btn('Paste from clipboard','pasteToken')}</div>
<small id="token-status" role="status">${state.configured?'Using the server token unless you enter a replacement.':'Copy the token from Meta, then click Paste from clipboard or press Ctrl+V in the field.'}</small>
<label class="row"><input type="checkbox" id="save-key"> Remember my login and Threads key on this browser</label>
<small>Use only on a private device. Anyone using this browser profile can access your workspace. Sign out to clear both.</small>
${btn('Connect live Threads account','live','primary')}`}
function settings(){
 view(`<div class="stack narrow"><section class="stack"><h2>Connected Account</h2>${state.waiting?`<p class="danger">Live queue paused. Reconnect your original Threads account to resume overdue posts.</p>`:""}${profile?`<div class="between"><div>${account()}</div>${btn('Disconnect','disconnect')}</div>`:connect()}</section>
 <section class="stack"><h2>Preferences</h2><label>Default timezone<select id="zone">${zones()}</select></label><div class="grid">${[['format',['en-US','en-GB','ISO'],'Date format'],['clock',['12','24'],'Time format (hours)'],['theme',['Light','Dark'],'Appearance']].map(([k,v,l])=>`<label>${l}<select id="${k}">${opts(v,prefs[k])}</select></label>`).join('')}</div><h3>Publishing time slots</h3><div id="slots" class="row">${prefs.slots.map(slot).join('')}</div>${btn('+ Add Slot','slot')}${btn('Save Preferences','prefs','primary')}</section><section class="stack"><h2>This browser</h2><p>${state.remembering?"Login remembered for up to 90 days.":"Login saved for this session only."}</p>${state.remembering?"":btn("Keep me signed in","remember")}<p>${remembered?"Threads key saved in this browser.":profile?.live?"To remember your Threads key, disconnect and reconnect with Remember enabled.":"No Threads key saved in this browser."}</p>${remembered?btn("Forget saved key","forget"):""}<small>Sign out clears the saved login and key. Disconnect stops the current Threads connection.</small></section><section class="between">${esc(state.email)}${btn('Sign out','logout')}</section></div>`)
}
const slot=t=>`<div><input type="time" value="${esc(t)}">${btn('×','unslot')}</div>`
const statuses=['Scheduled','Published','Draft','Failed']
function overview(){
 view(`${!profile?`<section>${btn('Connect your Threads account','go 6')}</section>`:''}<div class="stats">${statuses.map((s,i)=>btn(`<div class="between">${s==='Draft'?'Drafts':s}${icon([2,5,4,1][i])}</div><b>${posts.filter(p=>p.status===s).length}</b><small>${[upcoming().length?'Next '+fmt(upcoming()[0].at):'No upcoming posts','All time','Ready for review','Needs retry'][i]}</small>`,'tab '+s,'card')).join('')}</div>
 <div class="grid">${[7,3].map((i,j)=>btn(`<div class="row"><div class="tile">${icon(i)}</div><div><h3>${j?'Bulk upload from CSV':'Create a new Threads post'}</h3><p>${j?'Import, validate, and schedule in three steps':'Compose a post or thread with live preview'}</p></div></div>`,'go '+i,'card')).join('')}</div><section class="stack"><div class="between"><div><h2>Upcoming posts</h2><p>${esc(prefs.zone)}</p></div>${btn('View All Posts →','tab Scheduled')}</div>${entries(upcoming().slice(0,5))}</section>`)
}
const content=t=>`<div class="text">${esc(t.text)}</div>${t.image?`<img alt="Attached image" referrerpolicy="no-referrer" src="${esc(t.image)}">`:''}`
function entries(arr){
 return arr.map(p=>`<div class="entry"><div class="row"><strong>${fmt(p.status==='Draft'?p.updated:p.at)}</strong>${tag(p.status)}<small>${p.name?'@'+esc(p.name):''} ${p.owner==='demo'?'· Demo':''} ${p.parts.length>1?'· '+p.parts.length+' parts':''}</small></div>${content(p.parts[0])}${p.parts.length>1?`<details><summary>Show replies</summary>${p.parts.slice(1).map(content).join('')}</details>`:''}<p class="danger">${esc(p.error)}</p><div class="row">${(p.status==='Publishing'?[]:[...(['Scheduled','Draft'].includes(p.status)?['Edit']:[]),...(p.status==='Scheduled'?['Reschedule']:[]),...(p.status==='Failed'?['Retry']:[]),'Duplicate','Delete']).map(x=>btn(x,x+' '+p.id,x==='Delete'?'danger':'')).join('')}</div></div>`).join('')||'<p class="empty">No posts here yet.</p>'
}
function queue(){
 if(page==='Drafts')mode='Draft'
 if(page==='Published')mode='Published'
 const choices=mode==='Draft'?['Newest','Oldest']:mode==='Published'?['All dates','Last 7 days','Last 30 days']:['All dates','Today','Tomorrow']
 view(`<section class="stack">${page==='Post Queue'?`<div class="row">${['Scheduled','Draft','Published','Failed'].map(s=>btn(s==='Scheduled'?'Upcoming':s==='Draft'?'Drafts':s,'tab '+s,s===mode?'primary':'')).join('')}</div>`:''}<div class="between"><input id="search" type="search" placeholder="Search posts…" value="${esc(search)}"><select id="filter">${opts(choices,filter)}</select></div><div id="results"></div></section>`)
 $('#search').oninput=e=>{search=e.target.value;results()}
 $('#filter').onchange=e=>{filter=e.target.value;results()}
 results()
}
function results(){
 let arr=mode==='Scheduled'?upcoming():posts.filter(p=>p.status===mode).sort((a,b)=>mode==='Draft'?(b.updated-a.updated)*(filter==='Oldest'?-1:1):b.at-a.at)
 $('#results').innerHTML=entries(arr.filter(p=>p.parts.some(t=>t.text.toLowerCase().includes(search.toLowerCase()))&&(!filter.startsWith('Last')||p.at>Date.now()-Number(filter.split(' ')[1])*86400000)&&(!['Today','Tomorrow'].includes(filter)||date(p.at)===shift(date(),filter==='Today'?0:1))))
}
function calendar(){
 cursor||=date()
 const start=week?cursor:cursor.slice(0,8)+'01',first=shift(start,-new Date(start).getUTCDay())
 view(`<section><div class="between"><div class="row">${btn('‹','prev')}<h2>${new Date(cursor).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})}</h2>${btn('›','next')}${btn('Today','today')}</div><div class="row">${btn('Month','month',week?'':'active')}${btn('Week','week',week?'active':'')}</div></div><div class="scroll"><div class="days">${'Sun Mon Tue Wed Thu Fri Sat'.split(' ').map(x=>`<small>${x}</small>`).join('')}${Array.from({length:week?7:42},(_,i)=>{
 const d=shift(first,i)
 return `<div class="${d===date()?'active':''}">${btn(d.slice(8),'day '+d,d===date()?'primary':'')}${upcoming().filter(p=>date(p.at)===d).map(p=>btn(time(p.at)+' '+esc(p.parts[0].text),'Edit '+p.id,'Scheduled')).join('')}</div>`
 }).join('')}</div></div><p>Select a day to compose or a post to reschedule · ${esc(prefs.zone)}</p></section>`)
}
function compose(p,d){
 page='Create Post';edit=p?.id;parts=structuredClone(p?.parts||[{text:''}]);zone=prefs.zone
 day=d||date(p?.at||Date.now())
 when=p?.at?stamp(p.at).slice(11,16):prefs.slots.find(x=>instant(day,x)>Date.now())||prefs.slots[0]||'09:00'
 if(!p?.at&&!d&&instant(day,when)<=Date.now())day=shift(day,1)
 render()
}
function editor(){
 view(`<div class="split"><section class="stack"><div class="between"><h2>Threads</h2><small>500 characters per post</small></div>${parts.map((t,i)=>`<div class="stack entry"><textarea data-index="${i}" placeholder="What's new?">${esc(t.text)}</textarea><div class="between"><div class="row">${btn('Image URL','image '+i)}${btn('☺','emoji '+i)}${i?btn('↑','up '+i):''}${i<parts.length-1?btn('↓','down '+i):''}${parts.length>1?btn('Remove','remove '+i):''}</div><small id="count${i}"></small></div></div>`).join('')}${btn('+ Add another post','add')}<div class="grid"><label>Publish date<input type="date" id="day" value="${day}"></label><label>Publish time<input type="time" id="when" value="${when}"></label></div><div class="row">${prefs.slots.map(x=>btn(esc(x),'time '+x)).join('')}</div><label>Timezone<select id="zone">${zones()}</select></label><div class="row">${btn('Save Draft','draft')}${btn('Publish Now','publish')}${btn('Schedule Post','schedule','primary')}</div></section><section><h2>Live Preview</h2><p>Threads interface</p><br><div id="preview"></div></section></div>`)
 document.querySelectorAll('textarea').forEach(el=>el.oninput=()=>{parts[el.dataset.index].text=el.value;preview()})
 $('#day').oninput=e=>day=e.target.value
 $('#when').oninput=e=>when=e.target.value
 $('#zone').onchange=e=>zone=e.target.value
 preview()
}
function preview(){
 $('#preview').innerHTML=parts.map((t,i)=>{
 const n=[...t.text].length,el=$('#count'+i)
 el.textContent=n+' / 500';el.className=n>500?'danger':''
 return `<div class="entry"><div class="row"><b class="tile">@</b><strong>${esc(profile?.name||'Your profile')}</strong><small>now</small></div>${content(t.text?t:{...t,text:'Your post will appear here…'})}<p>♡　◯　⇄　↗</p></div>`
 }).join('')
}
function upload(){
 view(`<section class="stack"><p>1　Upload CSV　　 2　Review & Fix　　 3　Schedule</p><div class="drop"><h2>Drag and drop your CSV file here</h2><p>UTF-8 · Up to 5 MB and 100 posts</p><br><input type="file" accept=".csv"><br><br><a download="threadline.csv" href="data:text/csv;charset=utf-8,content,date,time%0AHello%20Threads,${shift(date(),1)},09:00">Download CSV Template</a></div><h3>Required CSV columns</h3><p>content (1–500 characters), date (YYYY-MM-DD), time (HH:MM) · ${esc(prefs.zone)}</p></section>`)
 $('.drop').ondragover=e=>e.preventDefault()
 $('.drop').ondrop=e=>{e.preventDefault();read(e.dataTransfer.files[0])}
 $('input').onchange=e=>read(e.target.files[0])
}
async function read(file){
 try{
 if(!file||file.size>5242880)throw Error('Choose a CSV up to 5 MB')
 const s=(await file.text()).replace(/\r\n?/g,'\n')+'\n',rows=[]
 let row=[],field='',quoted=false
 for(let i=0;i<s.length;i++){
 const c=s[i]
 if(c==='"'){if(quoted&&s[i+1]==='"'){field+='"';i++}else quoted=!quoted}
 else if(!quoted&&(c===','||c==='\n')){
 row.push(field);field=''
 if(c==='\n'){if(row.some(Boolean))rows.push(row);row=[]}
 }else field+=c
 }
 const head=rows.shift()?.map(x=>x.trim().toLowerCase())||[]
 if(quoted||!rows.length||rows.length>100||!['content','date','time'].every(x=>head.includes(x))||rows.some(r=>r.length!==head.length))throw Error('Check CSV columns, quotes and row count against the template')
 batch=rows.map(r=>({text:r[head.indexOf('content')],day:r[head.indexOf('date')],when:r[head.indexOf('time')],selected:true}))
 review()
 }catch(e){toast(e.message)}
}
const valid=r=>r.text.trim()&&[...r.text].length<=500&&instant(r.day,r.when)>Date.now()
const selected=()=>batch.filter(r=>r.selected&&valid(r))
function review(){
 view(`<section class="stack"><h2>2 · Review & Fix</h2><p>Only selected, valid rows will be scheduled in ${esc(prefs.zone)}.</p>${batch.map((r,i)=>`<div class="entry" data-row="${i}"><textarea data-k="text">${esc(r.text)}</textarea><div class="row"><input type="checkbox" data-k="selected" ${r.selected?'checked':''}><input type="date" data-k="day" value="${esc(r.day)}"><input type="time" data-k="when" value="${esc(r.when)}"><small id="status${i}"></small>${btn('Remove','drop '+i)}</div></div>`).join('')}<div class="between">${btn('Back','go 3')}<strong id="summary"></strong>${btn('Continue to Schedule','review','primary')}</div></section>`)
 const update=()=>{batch.forEach((r,i)=>$('#status'+i).textContent=[...r.text].length+' chars · '+(valid(r)?'Valid':'Invalid'));$('#summary').textContent=selected().length+' ready of '+batch.length}
 document.querySelectorAll('[data-k]').forEach(el=>el.oninput=()=>{batch[el.closest('[data-row]').dataset.row][el.dataset.k]=el.type==='checkbox'?el.checked:el.value;update()})
 update()
}
async function submit(rows,draft=false,now=false,id){
 if(!draft&&!profile)throw Error('Connect a profile in Settings')
 if(!draft&&(now||profile.live)&&!confirm(`${now?'Publish now':'Schedule'} ${rows.length} post(s) for @${profile.name} (${profile.live?'LIVE':'demo'})?`))return
 await api({op:'save',rows,draft,now,id,owner:profile?.id})
 mode='Scheduled';go(draft?4:1);toast(draft?'Draft saved':now?'Queued for immediate publishing':'Scheduled')
}
async function run(e){
 const button=e.target.closest('[data-do]')
 if(!button)return
 const [act,x]=button.dataset.do.split(' '),i=Number(x),p=posts?.find(a=>a.id===x)
 switch(act){
 case 'go':if(i===1)mode='Scheduled';return go(i)
 case 'tab':mode=x;return go(1)
 case 'pasteToken':{
 const field=$('#threads-token')
 field.focus()
 try{
 const value=(await navigator.clipboard.readText()).trim()
 if(!value)return tokenStatus('No text found. Copy the token again using the Copy button in Meta.',true)
 field.value=value
 field.dispatchEvent(new Event('input',{bubbles:true}))
 }catch{tokenStatus('Clipboard access unavailable. Click the field and press Ctrl+V or right-click and choose Paste.',true)}
 return
 }
 case 'demo':case 'live':{
 const live=act==='live',field=$('#threads-token')||{}
 const token=live?field.value.trim():''
 if(live&&!token&&!state.configured){field.focus();return tokenStatus('The field is empty. Copy the token from Meta, then click Paste from clipboard.',true)}
 if(live&&!validTokenText(token)){field.select();return tokenStatus('Copy only the access token, without quotes, spaces or a Bearer prefix.',true)}
 if(live)tokenStatus('Verifying your Threads profile…')
 field.readOnly=true
 button.disabled=true
 const label=button.textContent
 button.textContent=live?'Verifying account…':'Connecting…'
 try{
 const remember=live&&$('#save-key').checked
 await api({op:'connect',live,token,remember})
 let message='Connected @'+profile.name
 try{
 if(remember&&token&&state.binding){await rememberLogin({token,binding:state.binding});message+=' · Login and key saved'}
 else if(remembered)await forgetLogin()
 if(remember&&token&&!state.binding)message='Restart the updated server to enable saved keys.'
 }catch{message='Connected, but browser storage is unavailable. Check site permissions.'}
 go(0);toast(message)
 }catch(error){
 if(!live)throw error
 tokenStatus(error.message.split(token||'\u0000').join('[hidden]'),true)
 }finally{field.readOnly=false;button.disabled=false;button.textContent=label}
 return
 }
 case 'remember':await api({op:act});render();return toast('Login remembered')
 case 'forget':await forgetLogin();render();return toast('Saved key removed')
 case 'logout':case 'disconnect':
 await api({op:act})
 try{await forgetLogin()}catch{toast('Clear site data to remove any saved browser key.')}
 page='Overview';parts=undefined;batch=[];return render()
 case 'slot':return $('#slots').insertAdjacentHTML('beforeend',slot('12:00'))
 case 'unslot':return button.parentElement.remove()
 case 'prefs':await api({op:'prefs',zone:$('#zone').value,format:$('#format').value,theme:$('#theme').value,clock:$('#clock').value,slots:[...new Set(Array.from(document.querySelectorAll('#slots input'),el=>el.value).filter(Boolean))].sort()});render();return toast('Preferences saved')
 case 'Edit':case 'Reschedule':return compose(p)
 case 'Duplicate':return submit([{parts:p.parts}],true)
 case 'Delete':case 'Retry':
 if(!confirm(act==='Delete'?'Remove this post from Threadline? This leaves live posts on Threads.':'Check Threads for partial publication first. Retry now?'))return
 await api({op:act.toLowerCase(),id:x});return render()
 case 'day':return compose(null,x)
 case 'prev':case 'next':{
 const n=act==='prev'?-1:1
 if(week)cursor=shift(cursor,7*n)
 else{let d=new Date(cursor.slice(0,8)+'01');d.setUTCMonth(d.getUTCMonth()+n);cursor=d.toISOString().slice(0,10)}
 return calendar()}
 case 'today':cursor=date();return calendar()
 case 'week':case 'month':week=act==='week';return calendar()
 case 'add':parts.push({text:''});break
 case 'remove':parts.splice(i,1);break
 case 'up':case 'down':parts.splice(i+(act==='up'?-1:1),0,parts.splice(i,1)[0]);break
 case 'image':{
 const url=prompt('Public HTTPS image URL. Clear to remove.',parts[i].image||'')
 if(url===null)return
 if(url&&new URL(url).protocol!=='https:')throw Error('Use HTTPS')
 parts[i].image=url;break}
 case 'emoji':parts[i].text+=prompt('Enter an emoji','✨')||'';break
 case 'time':when=x;break
 case 'draft':case 'publish':case 'schedule':return submit([{parts,at:instant(day,when,zone)}],act==='draft',act==='publish',edit)
 case 'drop':batch.splice(i,1);return review()
 case 'review':if(!selected().length)throw Error('Select a valid row')
 return view(`<section class="stack"><h2>3 · Schedule batch</h2><p>${selected().length} of ${batch.length} posts ready · ${account()}</p>${btn('Back','back')}${btn('Schedule selected posts','batch','primary')}</section>`)
 case 'back':return review()
 case 'batch':if(!selected().length)throw Error('Check dates again')
 return submit(selected().map(r=>({parts:[{text:r.text}],at:instant(r.day,r.when)})))
 default:return
 }
 editor()
}
async function guard(fn){
 if(pending)return
 pending=true
 try{await fn()}catch(e){toast(e.message)}finally{pending=false}
}
function tokenStatus(message,failed=false){
 const status=$('#token-status')
 status.textContent=message
 status.className=failed?'danger':''
}
const validTokenText=value=>/^[!-~]*$/.test(value)&&!/[<>"']/.test(value)
root.oninput=e=>{
 if(e.target.id!=='threads-token')return
 const value=e.target.value.trim()
 if(!validTokenText(value))return tokenStatus('Copy only the token, without quotes, spaces or a Bearer prefix.',true)
 tokenStatus(value?value.length+' characters entered. Click Connect live Threads account to verify.':state.configured?'Using the server token.':'No token entered.')
}
root.onclick=e=>{if(e.target.closest('[data-do]'))guard(()=>run(e))}
root.onsubmit=e=>{
 e.preventDefault()
 guard(async()=>{
 await api({op:'login',...Object.fromEntries(new FormData(e.target)),zone:Intl.DateTimeFormat().resolvedOptions().timeZone})
 await restoreKey();page=profile?'Overview':'Welcome';render()
 })
}
async function restoreKey(){
 if(!state.email)return
 let item
 try{item=await savedLogin()}catch{toast('Browser storage unavailable. Reconnect in Settings.');return}
 if(!item)return
 if(!state.binding||item.binding!==state.binding){await forgetLogin();return}
 if(!state.waiting)return
 try{await api({op:'connect',live:true,token:item.token,restore:item.binding})}
 catch{toast('Automatic reconnect failed. Check your token in Settings.')}
}
guard(async()=>{await api();await restoreKey();if(state.waiting)page='Settings';render()})
setInterval(async()=>{
 if(pending||!state.email||!['Overview','Calendar','Drafts','Published','Post Queue'].includes(page))return
 try{
 const old=JSON.stringify(posts),before=page
 const next=await (await fetch('/api',{method:'POST',body:'{}'})).json()
 if(!pending&&before===page&&old!==JSON.stringify(next.posts)){
 state=next;({prefs,profile,posts}=state)
 if($('#results')&&posts)results();else render()
 }
 }catch{}
},4000)


