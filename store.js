'use strict'
const Store=(()=>{
 const handler=window.webkit?.messageHandlers?.listok
 const native=!!handler
 const send=(op,data={})=>handler.postMessage({op,...data})
 let conn,rev=0,tail=Promise.resolve(),errored=false,ticket=0,done=0
 let envelope=null,session=null
 const protectedMode=()=>!!envelope
 const hasBio=()=>!!envelope&&Vault.validBio(envelope.bio)
 const updates=!native&&typeof BroadcastChannel==='function'?new BroadcastChannel('listok-protection-v1'):null
 function watch(fn){if(updates)updates.onmessage=fn}
 const webOpen=()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open('listok-local',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('notebook')
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>{conn=req.result;resolve()}
 })
 function get(){
  return new Promise((resolve,reject)=>{
   const q=conn.transaction('notebook').objectStore('notebook').get('library')
   q.onerror=()=>reject(q.error)
   q.onsuccess=()=>{rev=q.result?.rev||0;resolve(q.result?.json||'')}
  })
 }
 function put(json){
  return new Promise((resolve,reject)=>{
   const tx=conn.transaction('notebook','readwrite'), store=tx.objectStore('notebook')
   let conflict=false
   tx.onabort=()=>reject(Error(conflict?'Записи изменились в другом окне. Сохраните копию и откройте приложение заново.':'Нет места для записи. Сохраните копию и освободите место.'))
   tx.oncomplete=()=>{rev++;resolve(true)}
   const req=store.get('library')
   req.onsuccess=()=>{
    if((req.result?.rev||0)!==rev){conflict=true;tx.abort();return}
    store.put({rev:rev+1,json},'library')
   }
  })
 }
 async function read(){
  if(!native&&!conn)await webOpen()
  const raw=native?await send('read'):await get()
  if(raw){
   const o=JSON.parse(raw)
   if(Vault.encrypted(o)){Vault.check(o);envelope=o;return null}
   if(o.format!==undefined)throw Error('Неизвестный формат.')
   return Listok.validate(o)
  }
  const fresh=Listok.empty()
  fresh.folders=['Дом','Дела','Личное'].map((name,color)=>({id:Listok.id(),parent:'',name,color}))
  return fresh
 }
 async function write(db,next){
  if(!next&&Listok.needsProtection(db))throw Error('Для документов и голосовых записей нужна защита.')
  const record=next?await Vault.pack(db,next):null
  const json=JSON.stringify(record||db)
  if(new Blob([json]).size>64*1024*1024)throw Error('Не хватает места для записи. Уменьшите объём заметок.')
  if(native){if(!await send('write',{json}))throw Error('Не удалось записать файл.')}
  else await put(json)
  envelope=record
  session=next
  errored=false
 }
 function save(db,immediate=false){
  const wanted=++ticket
  // Combine rapid keystrokes, especially in notebooks that contain large files.
  const due=Date.now()+(!immediate&&Listok.mediaSize(db)>1024*1024?250:0)
  const p=tail.then(async()=>{
   if(wanted!==ticket)return
   if(Date.now()<due)await new Promise(r=>setTimeout(r,due-Date.now()))
   if(wanted!==ticket)return
   if(envelope&&!session)throw Error('Заметки заблокированы.')
   await write(db,session)
   done=wanted
  })
  tail=p.catch(()=>{errored=true})
  return p
 }
 // Do not change the active key or remove an old biometric binding until the commit succeeds.
 function replace(db,next=session){
  const p=tail.then(async()=>{
   if(envelope&&!session)throw Error('Заметки заблокированы.')
   const old=session?.bio
   try{await write(db,next)}
   catch(e){
    if(next?.bio&&old!==next.bio)await Vault.remove(next.bio)
    throw e
   }
   done=ticket
   updates?.postMessage('changed')
   if(old&&old!==next?.bio)await Vault.remove(old)
  })
  tail=p.catch(()=>{})
  return p
 }
 const recovery=()=>errored||done!==ticket
 async function lock(db){
  await tail
  // A failed disk write must not leave the UI unlocked or silently throw away the edits.
  if(recovery()&&session)envelope=await Vault.pack(db,session)
  session=null
 }
 async function unlock(password,bio){
  const result=await Vault.unlock(envelope,password,bio)
  session=result.session
  return result.db
 }
 const verify=password=>Vault.verify(session.pass,password)
 const setBio=(db,bio)=>replace(db,{...session,bio})
 async function restore(db,imported){
  if(session)return replace(db)
  return replace(db,imported?{pass:imported.pass,key:imported.key}:null)
 }
 async function sync(db){
  if(!native)return {status:'web',count:0}
  await tail
  if(errored)throw Error('Не удалось сохранить заметку.')
  const status=await send('permission',{request:false})
  const items=Listok.reminders(db)
  if(protectedMode())for(const item of items)item.title='Листок'
  const count=await send('schedule',{items:status==='granted'?items:[]})
  return {status,count,total:items.length}
 }
 const urls=new Set()
 const expire=url=>{if(urls.delete(url))URL.revokeObjectURL(url)}
 const revoke=()=>urls.forEach(expire)
 const download=(blob,name)=>{
  const url=URL.createObjectURL(blob),el=document.createElement('a')
  urls.add(url)
  el.href=url;el.download=name;el.rel='noopener'
  document.body.append(el);el.click();el.remove()
  setTimeout(()=>expire(url),60000)
 }
 async function file(blob,name,share=false){
  if(share&&typeof File!=='undefined'){
   const f=new File([blob],name,{type:blob.type})
   if(navigator.canShare?.({files:[f]})){
    try{return await navigator.share({files:[f]})}
    catch(e){if(e.name==='AbortError')return}
   }
  }
  download(blob,name)
 }
 async function backup(db){
  if(!session&&(envelope||Listok.needsProtection(db)))throw Error('Заметки заблокированы.')
  // Use the last committed ciphertext for immediate iOS sharing, never include the local binding.
  const source=session?(errored||done!==ticket?await Vault.pack(db,session):envelope):db
  const json=JSON.stringify(session?{...source,bio:undefined}:source)
  if(native)return send('export',{json})
  return file(new Blob([json],{type:'application/json'}),'Листок-'+Listok.day()+'.json',/iPhone|iPad/.test(navigator.userAgent))
 }
 async function share(text){
  if(native)return send('share',{text})
  if(navigator.share)return navigator.share({text})
  await navigator.clipboard.writeText(text)
  return 'copied'
 }
 return {read,save,native,send,sync,backup,share,file,replace,restore,verify,setBio,lock,unlock,protectedMode,hasBio,watch,recovery,revoke}
})()
