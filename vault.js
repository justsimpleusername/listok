'use strict'
// Format v1. The notebook and each way to unlock its random key have independent AES-GCM nonces.
const Vault=(()=>{
 const tag='listok-encrypted',encoder=new TextEncoder()
 const bytes=n=>crypto.getRandomValues(new Uint8Array(n))
 const enc=raw=>{
  if(raw.toBase64)return raw.toBase64()
  let out=''
  for(let i=0;i<raw.length;i+=24576)out+=btoa(String.fromCharCode(...raw.subarray(i,i+24576)))
  return out
 }
 function dec(str){
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(str)
  const raw=atob(str),result=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)result[i]=raw.charCodeAt(i)
  return result
 }
 const available=()=>!!globalThis.crypto?.subtle
 const encrypted=o=>o?.format===tag
 const fixed=(s,len)=>typeof s==='string'&&s.length===len&&/^[A-Za-z0-9+/]+$/.test(s)
 const wrap=o=>fixed(o?.iv,16)&&fixed(o?.data,64)
 function check(o){
  if(!encrypted(o)||o.version!==1||!wrap(o.pass)||typeof o.pass.salt!=='string'||
   !/^[A-Za-z0-9+/]{22}==$/.test(o.pass.salt)||!fixed(o.payload?.iv,16)||
   typeof o.payload?.data!=='string'||o.payload.data.length<24||o.payload.data.length>64*1024*1024||
   o.payload.data.length%4!==0)throw Error('Формат зашифрованной копии не поддерживается.')
  if(!available())throw Error('Шифрование недоступно. Откройте «Листок» через HTTPS в Safari.')
 }
 function validBio(b){
  return wrap(b)&&(Store.native?b.kind==='native'&&typeof b.id==='string'&&/^[a-f0-9-]{36}$/.test(b.id):
   b.kind==='web'&&Passkey.valid(b.binding))
 }
 const aes=raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
 async function passwordKey(password,salt){
  const key=await crypto.subtle.importKey('raw',encoder.encode(password.normalize('NFC')),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:dec(salt),iterations:600000},
   key,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 }
 const params=(purpose,iv)=>({name:'AES-GCM',iv,additionalData:encoder.encode('listok/1/'+purpose),tagLength:128})
 async function seal(key,raw,purpose){
  const iv=bytes(12)
  const encrypted=await crypto.subtle.encrypt(params(purpose,iv),key,raw)
  return {iv:enc(iv),data:enc(new Uint8Array(encrypted))}
 }
 async function open(key,o,purpose){
  return new Uint8Array(await crypto.subtle.decrypt(params(purpose,dec(o.iv)),key,dec(o.data)))
 }
 async function create(password){
  if(!available())throw Error('Для защиты нужен современный браузер и адрес с HTTPS.')
  const salt=enc(bytes(16)),raw=bytes(32)
  try{
   const pass={salt,...await seal(await passwordKey(password,salt),raw,'password')}
   return {pass,key:await aes(raw)}
  }finally{raw.fill(0)}
 }
 async function pack(db,session){
  const {pass,bio,key}=session
  const clear=encoder.encode(JSON.stringify(db))
  try{
   if(clear.length>48*1024*1024-16)throw Error('Текст и сведения о записях превышают 48 МБ без учёта самих вложений.')
   return {format:tag,version:1,pass,bio,payload:await seal(key,clear,'notebook')}
  }
  finally{clear.fill(0)}
 }
 async function verify(pass,password){
  try{return await open(await passwordKey(password,pass.salt),pass,'password')}
  catch{throw Error('Пароль не подошёл или данные повреждены. Проверьте раскладку и попробуйте ещё раз.')}
 }
 async function fromBio(bio){
  if(!validBio(bio))throw Error('Для входа нужен пароль «Листка».')
  const secret=Store.native?dec(await Store.send('bioGet',{id:bio.id})):await Passkey.unlock(bio.binding)
  try{return await open(await aes(secret),bio,'biometry')}
  finally{secret.fill(0)}
 }
 async function unlock(o,password,withBio=false){
  check(o)
  const raw=await (withBio?fromBio(o.bio):verify(o.pass,password))
  try{
   const key=await aes(raw)
   const clear=await open(key,o.payload,'notebook')
   try{
    const db=Listok.validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear)),true)
    const {salt,iv,data}=o.pass
    return {db,session:{key,pass:{salt,iv,data},bio:validBio(o.bio)?o.bio:undefined}}
   }finally{clear.fill(0)}
  }catch{throw Error('Не удалось открыть записи. Проверьте резервную копию.')}
  finally{raw.fill(0)}
 }
 async function remove(bio){
  if(Store.native&&bio?.kind==='native')await Store.send('bioRemove',{id:bio.id}).catch(()=>{})
 }
 async function enroll(raw){
  let secret,bio
  try{
   if(Store.native){
    const id=Listok.id()
    secret=bytes(32)
    if(!await Store.send('bioSet',{id,secret:enc(secret)}))throw Error('Подтверждение не пройдено.')
    bio={kind:'native',id}
   }else{
    const result=await Passkey.enroll()
    secret=result.secret
    bio={kind:'web',binding:result.binding}
   }
   Object.assign(bio,await seal(await aes(secret),raw,'biometry'))
   if(!validBio(bio))throw Error('Используйте вход по паролю.')
   return bio
  }catch(e){await remove(bio);throw e}
  finally{secret?.fill(0);raw.fill(0)}
 }
 return Object.freeze({available,encrypted,check,validBio,create,pack,verify,unlock,enroll,remove,encode:enc,decode:dec})
})()
