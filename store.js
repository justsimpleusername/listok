'use strict'
const Store=(()=>{
 const handler=window.webkit?.messageHandlers?.listok
 const native=!!handler
 const send=(op,data={})=>handler.postMessage({op,...data})
 let conn,rev=0,tail=Promise.resolve(),errored=false,ticket=0,done=0
 let envelope=null,session=null,generation=0,requestMade=false
 let transfer=null,readyFile=null,progressHandler=null
 const progressTo=callback=>{progressHandler=callback}
 const cancelTransfer=()=>{transfer=null;readyFile=null}
 const freeSpace=async()=>{
  try{
   if(native)return await send('freeSpace')
   const info=await navigator.storage?.estimate?.()
   if(info?.quota&&Number.isFinite(info.usage))return Math.max(0,info.quota-info.usage)
  }catch{}
  return null
 }
 function requestPersistence(){
  if(requestMade||native)return
  requestMade=true
  if(navigator.standalone||matchMedia('(display-mode: standalone)').matches)
   navigator.storage?.persist?.().catch(()=>{})
 }
 function addMedia(kind,blob,extra,active,progress){
  if(envelope&&!session)throw Error('Заметки заблокированы.')
  requestPersistence()
  const at=generation
  return MediaBank.add(kind,blob,extra,!!session,()=>at===generation&&active(),progress)
 }
 function mediaBlob(meta,kind){
  if(!!meta.k!==!!session||envelope&&!session)throw Error('Вложение заблокировано.')
  const at=generation
  return MediaBank.blob(meta,kind,()=>at===generation)
 }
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
 function put(json,refs){
  return new Promise((resolve,reject)=>{
   const tx=conn.transaction('notebook','readwrite'), store=tx.objectStore('notebook')
   let conflict=false
   tx.onabort=()=>reject(Error(conflict?'Записи изменились в другом окне. Сохраните копию и откройте приложение заново.':'Нет места для записи. Сохраните копию и освободите место.'))
   tx.oncomplete=()=>{rev++;resolve(true)}
   const req=store.get('library')
   req.onsuccess=()=>{
    if((req.result?.rev||0)!==rev){conflict=true;tx.abort();return}
    try{
     MediaBank.commit(store,refs)
     store.put({rev:rev+1,json},'library')
    }catch{tx.abort()}
   }
  })
 }
 async function read(){
  if(!native&&!conn)await webOpen()
  await MediaBank.connect(conn)
  const raw=native?await send('read'):await get()
  if(raw){
   const o=JSON.parse(raw)
   if(Vault.encrypted(o)){Vault.check(o);envelope=o;return null}
   if(o.format!==undefined)throw Error('Неизвестный формат.')
   const book=Listok.validate(o)
   if(Listok.needsProtection(book))throw Error('Для документов и голоса требуется защита.')
   MediaBank.loaded(book)
   return book
  }
  const fresh=Listok.empty()
  fresh.folders=['Дом','Дела','Личное'].map((name,color)=>({id:Listok.id(),parent:'',name,color}))
  MediaBank.loaded(fresh)
  return fresh
 }
 async function write(db,next,archive){
  if(!next&&Listok.needsProtection(db))throw Error('Для документов и голосовых записей нужна защита.')
  const staged=await MediaBank.prepare(db,!!next,archive,()=>true,
   (bytes,total)=>progressHandler?.('Восстанавливаем вложения',bytes,total))
  try{
   const record=next?await Vault.pack(staged.snapshot,next):null
   const json=JSON.stringify(record||staged.snapshot)
   if(new Blob([json]).size>64*1024*1024)throw Error('Слишком много текста в одном блокноте.')
   if(native){if(!await send('write',{json}))throw Error('Не удалось записать файл.')}
   else await put(json,staged.refs)
   envelope=record
   session=next
   errored=false
  }catch(e){await staged.undo();throw e}
  staged.finish()
 }
 function save(db,immediate=false){
  const wanted=++ticket
  // Keystrokes update only the small notebook record.
  const due=Date.now()+(!immediate&&db.notes.length>500?100:0)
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
 function replace(db,next=session,archive=null){
  const p=tail.then(async()=>{
   if(envelope&&!session)throw Error('Заметки заблокированы.')
   const old=session?.bio
   try{await write(db,next,archive)}
   catch(e){
    if(next?.bio&&old!==next.bio)await Vault.remove(next.bio)
    throw e
   }
   generation++
   cancelTransfer()
   done=ticket
   updates?.postMessage('changed')
   if(old&&old!==next?.bio)await Vault.remove(old)
  })
  tail=p.catch(()=>{})
  return p
 }
 const recovery=()=>errored||done!==ticket
 async function lock(db){
  generation++
  cancelTransfer()
  await tail
  // A failed disk write must not leave the UI unlocked or silently throw away the edits.
  if(recovery()&&session)envelope=await Vault.pack(db,session)
  session=null
 }
 async function unlock(password,bio){
  const result=await Vault.unlock(envelope,password,bio)
  session=result.session
  if(!recovery())MediaBank.loaded(result.db)
  return result.db
 }
 const verify=password=>Vault.verify(session.pass,password)
 const setBio=(db,bio)=>replace(db,{...session,bio})
 async function restore(db,imported,archive){
  MediaBank.checkArchive(db,archive)
  const next=session||(imported?{pass:imported.pass,key:imported.key}:null)
  return replace(db,next,archive)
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
 const ios=()=>/iPhone|iPad/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 async function deliver(name,title,make){
  if(transfer)throw Error('Дождитесь сохранения файла.')
  const current=transfer={},active=()=>current===transfer
  try{
   progressHandler?.(title,0)
   const result=await make(active,bytes=>{if(active())progressHandler?.(title,bytes)})
   if(!active()||!result)return
   if(ios()&&navigator.share){
    readyFile={name,blob:result}
    return 'ready'
   }
   download(result,name)
  }finally{
   if(active()){transfer=null;progressHandler?.('')}
  }
 }
 async function finishShare(){
  if(!readyFile)return
  const {name,blob}=readyFile
  await file(blob,name,true)
 }
 async function previewDocument(meta,target){
  if(!session||!meta.k)return
  const at=generation,active=()=>at===generation&&target.isConnected
  const ext=meta.name.split('.').pop()
  if(['txt','csv'].includes(ext)){
   const text=await MediaBank.textPreview(meta,active)
   if(active()){target.textContent=text;target.hidden=false}
   return
  }
  if(!['jpg','jpeg','png','webp'].includes(ext))return
  const blob=await MediaBank.blob(meta,'file',active)
  if(!active())return
  const image=new Image(),url=URL.createObjectURL(blob)
  urls.add(url)
  image.alt=meta.name
  image.onload=()=>{expire(url);if(active())target.hidden=false}
  image.onerror=()=>expire(url)
  target.replaceChildren(image)
  image.src=url
 }
 function exportDocument(meta){
  if(!session||!meta.k)throw Error('Документ заблокирован.')
  return deliver(meta.name,'Готовим файл',(active,progress)=>MediaBank.documentFile(meta,active,progress))
 }
 async function backup(db){
  if(!session&&(envelope||Listok.needsProtection(db)))throw Error('Заметки заблокированы.')
  const at=generation
  await tail
  if(at!==generation)throw new DOMException('Действие отменено.','AbortError')
  const book=JSON.parse(JSON.stringify(db))
  const source=session?await Vault.pack(book,session):book
  const json=JSON.stringify(session?{...source,bio:undefined}:source)
  if(at!==generation)throw new DOMException('Действие отменено.','AbortError')
  const name='Листок-'+Listok.day()
  if(!MediaBank.ids(book).size){
   if(native)return send('export',{json})
   const data=new Blob([json],{type:'application/json'})
   if(ios()&&navigator.share){readyFile={name:name+'.json',blob:data};return 'ready'}
   return download(data,name+'.json')
  }
  return deliver(name+'.listok','Собираем копию',(active,progress)=>
   MediaBank.archiveFile(name+'.listok',json,book,active,progress))
 }
 async function share(text){
  if(native)return send('share',{text})
  if(navigator.share)return navigator.share({text})
  await navigator.clipboard.writeText(text)
  return 'copied'
 }
 return {read,save,native,send,sync,backup,share,file,replace,restore,verify,setBio,lock,unlock,protectedMode,hasBio,watch,recovery,revoke,freeSpace,addMedia,mediaBlob,exportDocument,previewDocument,
  progressTo,cancelTransfer,finishShare,requestPersistence}
})()
