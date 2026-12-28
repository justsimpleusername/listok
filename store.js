'use strict'
const Store=(()=>{
 const handler=window.webkit?.messageHandlers?.listok
 const native=!!handler
 const send=(op,data={})=>handler.postMessage({op,...data})
 let conn,rev=0,tail=Promise.resolve(),errored=false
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
  if(!native)await webOpen()
  const raw=native?await send('read'):await get()
  if(raw)return Listok.validate(JSON.parse(raw))
  const fresh=Listok.empty()
  fresh.folders=['Дом','Дела','Личное'].map((name,color)=>({id:Listok.id(),parent:'',name,color}))
  return fresh
 }
 let ticket=0
 function save(db){
  const wanted=++ticket
  const p=tail.then(async()=>{
   if(wanted!==ticket)return
   const json=JSON.stringify(db)
   if(native){if(!await send('write',{json}))throw Error('Не удалось записать файл.')}
   else await put(json)
   errored=false
  })
  tail=p.catch(()=>{errored=true})
  return p
 }
 async function sync(db){
  if(!native)return {status:'web',count:0}
  await tail
  if(errored)throw Error('Не удалось сохранить заметку.')
  const items=Listok.reminders(db)
  const status=await send('permission',{request:false})
  const count=await send('schedule',{items:status==='granted'?items:[]})
  return {status,count,total:items.length}
 }
 const download=(blob,name)=>{
  const url=URL.createObjectURL(blob),el=document.createElement('a')
  el.href=url;el.download=name
  document.body.append(el);el.click();el.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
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
  const json=JSON.stringify(db)
  if(native)return send('export',{json})
  return file(new Blob([json],{type:'application/json'}),'Листок-'+Listok.day()+'.json',/iPhone|iPad/.test(navigator.userAgent))
 }
 async function share(text){
  if(native)return send('share',{text})
  if(navigator.share)return navigator.share({text})
  await navigator.clipboard.writeText(text)
  return 'copied'
 }
 return {read,save,native,send,sync,backup,share,file}
})()
