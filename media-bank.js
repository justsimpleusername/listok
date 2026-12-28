'use strict'
// A notebook contains only the descriptors of the attachments. New immutable chunks
// are written first. Only the revision-checked commit makes them part of the notebook.
const MediaBank=(()=>{
 const step=1024*1024, overhead=12+16, types={photos:'photo',files:'file',voices:'voice'}
 const magic='LISTOK3\n',encoder=new TextEncoder()
 const bad=()=>Error('Вложение повреждено или не полностью сохранено.')
 const space=()=>Error('Не хватило места. Освободите память на устройстве и повторите попытку.')
 const available=()=>true
 function check(active){if(!active())throw new DOMException('Действие отменено.','AbortError')}
 let conn,committed=new Set()
 const keyFor=(id,index)=>['media',id,index]
 const markers=id=>['staged',id]
 const range=id=>IDBKeyRange.bound(keyFor(id,0),keyFor(id,Number.MAX_SAFE_INTEGER))
 function transaction(mode,make){
  return new Promise((resolve,reject)=>{
   const tx=conn.transaction('notebook',mode)
   let query
   tx.oncomplete=()=>resolve(query?.result)
   tx.onabort=()=>reject(tx.error||space())
   query=make(tx.objectStore('notebook'))
  })
 }
 function erase(store,id){
  store.delete(range(id))
  store.delete(markers(id))
 }
 async function drop(id){
  if(Store.native)return Store.send('mediaDrop',{id})
  return transaction('readwrite',s=>{erase(s,id)})
 }
 async function put(id,index,raw){
  try{
   if(Store.native){
    if(!await Store.send('mediaPut',{id,index,data:Vault.encode(raw)}))throw space()
   }else await transaction('readwrite',s=>{
    if(index===0)s.add(Date.now(),markers(id))
    s.add(raw,keyFor(id,index))
   })
  }catch(e){if(e?.name==='QuotaExceededError')throw e;throw space()}
 }
 async function read(id,index){
  const value=Store.native?Vault.decode(await Store.send('mediaGet',{id,index})):
   await transaction('readonly',s=>s.get(keyFor(id,index)))
  if(!(value instanceof Uint8Array))throw bad()
  return value
 }
 function* items(db){
  for(const note of db.notes)for(const [field,kind] of Object.entries(types)){
   const records=note[field]||[]
   for(let i=0;i<records.length;i++)yield {records,i,kind,meta:records[i]}
  }
 }
 function ids(db){
  const result=new Set()
  for(const {meta} of items(db))if(meta?.ref)result.add(meta.ref)
  return result
 }
 async function connect(connection){
  conn=connection
  if(Store.native)return
  // Interrupted imports are not attached to any notebook. Give concurrent windows
  // a grace period and reclaim only markers left over from an earlier day.
  await transaction('readwrite',s=>{
   const q=s.openCursor(IDBKeyRange.bound(markers(''),markers('\uffff')))
   q.onsuccess=()=>{
    const cursor=q.result
    if(!cursor)return
    if(cursor.value<Date.now()-86400000)erase(s,cursor.key[1])
    cursor.continue()
   }
  }).catch(()=>{})
 }
 function loaded(db){
  committed=ids(db)
  if(Store.native)Store.send('mediaSweep',{keep:[...committed]}).catch(()=>{})
 }
 function commit(store,refs){
  for(const id of committed)if(!refs.has(id))erase(store,id)
  for(const id of refs)if(!committed.has(id))store.delete(markers(id))
 }
 function finished(refs){
  const previous=committed
  committed=refs
  if(Store.native)for(const id of previous)if(!refs.has(id))drop(id).catch(()=>{})
 }
 // Each encrypted attachment has an independent random key. The only persisted
 // copy of it is inside the authenticated, encrypted notebook. Chunk order,
 // owner, type and length are authenticated as well.
 const random=n=>crypto.getRandomValues(new Uint8Array(n))
 const length=m=>m.bytes+(m.k?overhead*Math.ceil(m.bytes/step):0)
 const importKey=m=>m.k?crypto.subtle.importKey('raw',Vault.decode(m.k),'AES-GCM',false,['encrypt','decrypt']):null
 const params=(m,kind,i,iv)=>({name:'AES-GCM',iv,tagLength:128,
  additionalData:encoder.encode(['listok/media/1',kind,m.ref,m.bytes,i].join('/'))})
 async function seal(m,kind,i,key,data){
  if(!key)return data
  const iv=random(12)
  const cipher=new Uint8Array(await crypto.subtle.encrypt(params(m,kind,i,iv),key,data))
  const out=new Uint8Array(12+cipher.length)
  out.set(iv);out.set(cipher,12)
  return out
 }
 async function open(m,kind,i,key,raw){
  if(raw.length!==Math.min(step,m.bytes-step*i)+(key?overhead:0))throw bad()
  if(!key)return raw
  try{return new Uint8Array(await crypto.subtle.decrypt(params(m,kind,i,raw.subarray(0,12)),key,raw.subarray(12)))}
  catch{throw bad()}
 }
 async function storeParts(kind,bytes,extra,secure,source,active=available,progress){
  check(active)
  if(!Number.isSafeInteger(bytes)||bytes<=0)throw bad()
  if(!secure&&kind!=='photo')throw Error('Для документов и голоса включите защиту.')
  const meta={...extra,ref:Listok.id(),bytes}
  if(secure)meta.k=Vault.encode(random(32))
  const key=await importKey(meta)
  try{
   for(let pos=0,i=0;pos<bytes;pos+=step,i++){
    check(active)
    const end=Math.min(pos+step,bytes)
    const data=await source(i,pos,end)
    if(data.length!==end-pos)throw bad()
    const block=await seal(meta,kind,i,key,data)
    check(active)
    await put(meta.ref,i,block)
    progress?.(end,bytes)
   }
   check(active)
   return meta
  }catch(e){
   await drop(meta.ref).catch(()=>{})
   throw e
  }
 }
 function add(kind,blob,extra,secure,active,progress){
  return storeParts(kind,blob.size,extra,secure,async(_,a,b)=>new Uint8Array(await blob.slice(a,b).arrayBuffer()),active,progress)
 }
 const extra=(m,kind)=>kind==='file'?{name:m.name}:kind==='voice'?{mime:m.mime,seconds:m.seconds}:{}
 async function* blocks(m,kind,active,encrypted=false){
  const key=await importKey(m)
  for(let i=0;i*step<m.bytes;i++){
   check(active)
   const raw=await read(m.ref,i)
   const data=await open(m,kind,i,key,raw)
   check(active)
   yield encrypted?raw:data
  }
 }
 const mime=(meta,kind)=>kind==='voice'?meta.mime:kind==='photo'?'image/jpeg':'application/octet-stream'
 async function checkBlob(blob,meta,kind,active){
  if(kind==='photo')await Photos.checkBlob(blob)
  else if(kind==='voice')await Voice.checkBlob(blob,meta.mime)
  else await FileTypes.checkFile(blob,meta.name,active)
  check(active)
 }
 async function blob(m,kind,active){
  const parts=[]
  for await(const data of blocks(m,kind,active))parts.push(new Blob([data]))
  const result=new Blob(parts,{type:mime(m,kind)})
  await checkBlob(result,m,kind,active)
  return result
 }
 // This adapter verifies imported files in bounded slices. In particular a large
 // PDF needs only its first bytes for the file type check, not a second full copy.
 async function validateStored(m,kind,active){
  const key=await importKey(m)
  let index=-1,part
  const view={size:m.bytes,type:mime(m,kind),slice:(start,end)=>({arrayBuffer:async()=>{
   const limit=Math.min(end??m.bytes,m.bytes)
   const out=new Uint8Array(limit-start)
   for(let at=start;at<limit;){
    check(active)
    const i=Math.floor(at/step)
    if(i!==index){part=await open(m,kind,i,key,await read(m.ref,i));index=i}
    const offset=at%step,take=Math.min(limit-at,part.length-offset)
    out.set(part.subarray(offset,offset+take),at-start)
    at+=take
   }
   return out.buffer
  }})}
  if(kind==='file')return FileTypes.checkFile(view,m.name,active)
  await blob(m,kind,active)
 }
 // Old inline attachments and protection changes are migrated copy-on-write.
 // Failures leave the previously committed notebook and its keys intact.
 async function prepare(db,secure,archive,active=available,progress){
  const snapshot={...db,notes:db.notes.map(n=>({...n,photos:n.photos.slice(),files:n.files.slice(),voices:n.voices.slice()}))}
  const created=[],changes=[]
  const undo=()=>Promise.all(created.map(id=>drop(id).catch(()=>{})))
  let position=archive?.start||0
  try{
   for(const {records,i,meta:m,kind} of items(snapshot)){
    if(m.ref&&!archive&&!!m.k===secure)continue
    let updated
    if(!m.ref){
     const data=Vault.decode(kind==='photo'?m.slice(23):m.data)
     updated=await add(kind,new Blob([data]),extra(m,kind),secure,active)
    }else{
     const key=await importKey(m),offset=position
     updated=await storeParts(kind,m.bytes,extra(m,kind),secure,async(index,a,b)=>{
      let raw
      if(archive){
       const from=offset+a+(key?overhead*index:0)
       const to=from+(b-a)+(key?overhead:0)
       raw=new Uint8Array(await archive.file.slice(from,to).arrayBuffer())
       progress?.(to,archive.file.size)
      }else raw=await read(m.ref,index)
      return open(m,kind,index,key,raw)
     },active)
     position+=length(m)
    }
    created.push(updated.ref)
    if(archive)await validateStored(updated,kind,active)
    changes.push([m,updated])
    records[i]=updated
   }
   check(active)
   const refs=ids(snapshot)
   return {snapshot,refs,undo,finish(){
    finished(refs)
    if(!changes.length)return
    const map=new Map()
    for(const [old,fresh] of changes){
     if(!map.has(old))map.set(old,[])
     map.get(old).push(fresh)
    }
    for(const {records,i,meta} of items(db)){
     const list=map.get(meta)
     if(list?.length)records[i]=list.shift()
    }
   }}
  }catch(e){await undo();throw e}
 }

 // A .listok backup starts with a length-prefixed metadata record. The remainder
 // is the unchanged chunk stream in manifest order, with no public filenames.
 async function header(file){
  const prefix=await file.slice(0,12).arrayBuffer()
  if(prefix.byteLength===12&&new TextDecoder().decode(prefix.slice(0,8))===magic){
   const count=new DataView(prefix).getUint32(8),start=12+count
   if(count<2||count>64*1024*1024||start>file.size)throw bad()
   return {obj:JSON.parse(await file.slice(12,start).text()),archive:{file,start}}
  }
  if(file.size>64*1024*1024)throw Error('Для большой копии выберите файл «Листка» с расширением .listok.')
  return {obj:JSON.parse(await file.text()),archive:null}
 }
 function checkArchive(db,archive){
  let end=archive?.start||0
  for(const {meta} of items(db)){
   if(!meta?.ref)continue
   if(!archive)throw bad()
   end+=length(meta)
   if(!Number.isSafeInteger(end)||end>archive.file.size)throw bad()
  }
  if(archive&&end!==archive.file.size)throw bad()
 }
 async function* archiveParts(json,db,active){
  const header=encoder.encode(json)
  if(header.length>64*1024*1024)throw Error('Не удалось подготовить заголовок копии.')
  const prefix=new Uint8Array(12)
  prefix.set(encoder.encode(magic))
  new DataView(prefix.buffer).setUint32(8,header.length)
  yield prefix
  for(let offset=0;offset<header.length;offset+=step)yield header.subarray(offset,offset+step)
  for(const {kind,meta} of items(db))if(meta.ref)yield* blocks(meta,kind,active,true)
 }
 async function output(name,chunks,active,progress){
  const id=Listok.id(),native=Store.native,parts=[]
  let total=0
  try{
   if(native)await Store.send('shareBegin',{id,name})
   for await(const raw of chunks){
    check(active)
    if(native)await Store.send('shareAppend',{id,data:Vault.encode(raw)})
    else parts.push(new Blob([raw]))
    total+=raw.length
    progress?.(total)
   }
   check(active)
   if(native){await Store.send('shareFinish',{id});return}
   return new Blob(parts,{type:'application/octet-stream'})
  }catch(e){
   if(native)await Store.send('shareAbort',{id}).catch(()=>{})
   throw e
  }
 }
 async function textPreview(meta,active){
  // A bounded text preview must not load a multi-gigabyte document.
  for await(const data of blocks(meta,'file',active)){
   const enc=data[0]===255&&data[1]===254?'utf-16le':data[0]===254&&data[1]===255?'utf-16be':'utf-8'
   return new TextDecoder(enc).decode(data.subarray(0,4096)).slice(0,1000)
  }
  return ''
 }
 async function documentFile(meta,active,progress){
  await validateStored(meta,'file',active)
  return output(meta.name,blocks(meta,'file',active),active,progress)
 }
 const archiveFile=(name,json,db,active,progress)=>output(name,archiveParts(json,db,active),active,progress)
 return Object.freeze({connect,loaded,commit,prepare,blob,add,header,ids,checkArchive,archiveFile,documentFile,textPreview})
})()
