'use strict'
// Only the public binding is stored. The WebAuthn PRF output is a transient wrapping key.
const Passkey=(()=>{
 const unsupported='Для входа нужен ключ доступа с поддержкой шифрования. Используйте пароль заметок.'
 const invalid='Не удалось подтвердить ключ доступа. Войдите по паролю заметок.'
 const random=()=>crypto.getRandomValues(new Uint8Array(32))
 const encode=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')
 const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
 const sha=async data=>new Uint8Array(await crypto.subtle.digest('SHA-256',data))
 const rp=()=>location.hostname
 function field(value,min,max){
  if(typeof value!=='string'||value.length>Math.ceil(max*4/3)||!/^[a-zA-Z0-9_-]+$/.test(value))return false
  const bytes=decode(value)
  return bytes.length>=min&&bytes.length<=max&&encode(bytes)===value
 }
 function valid(binding){
  try{
   return !!binding&&typeof binding==='object'&&Object.keys(binding).length===4&&
    !!rp()&&binding.rpId===rp()&&field(binding.id,1,1023)&&field(binding.salt,32,32)&&field(binding.spki,91,91)
  }catch{return false}
 }
 function supported(){
  if(!globalThis.isSecureContext||globalThis.top!==globalThis||!globalThis.PublicKeyCredential||
   !globalThis.crypto?.subtle||!navigator.credentials?.create||!navigator.credentials?.get||!rp())return false
  const response=globalThis.AuthenticatorAttestationResponse?.prototype
  if(response&&(!response.getPublicKey||!response.getAuthenticatorData||!response.getPublicKeyAlgorithm))return false
  // Older Safari can register passkeys, but cannot provide the PRF required here.
  const agent=navigator.userAgent||''
  const safari=agent.match(/Version\/(\d+).*Safari\//)
  return !(safari&&+safari[1]<18&&/AppleWebKit/.test(agent))
 }
 let ready=false
 async function available(){
  ready=false
  if(!supported())return false
  const api=PublicKeyCredential
  try{
   const capabilities=await api.getClientCapabilities?.()
   if(capabilities?.['extension:prf']===false||capabilities?.userVerifyingPlatformAuthenticator===false)return false
  }catch{/* Unknown on some versions of Safari. */}
  try{
   if(await api.isUserVerifyingPlatformAuthenticatorAvailable?.()===false)return false
  }catch{/* A successful, verified ceremony is still required. */}
  ready=true
  return true
 }
 function check(ok){if(!ok)throw Error(invalid)}
 async function request(action,options){
  try{
   const credential=await navigator.credentials[action]({publicKey:{...options,timeout:60000}})
   check(credential?.type==='public-key'&&(!credential.authenticatorAttachment||credential.authenticatorAttachment==='platform'))
   check(credential.id===encode(new Uint8Array(credential.rawId)))
   return credential
  }catch(err){
   if(['NotAllowedError','AbortError'].includes(err.name))throw Error('Подтверждение отменено или время истекло. Повторите попытку или введите пароль заметок.')
   if(err.name==='NotSupportedError')throw Error(unsupported)
   if(err.name==='SecurityError')throw Error('Откройте «Листок» в отдельном окне Safari или с экрана «Домой».')
   throw Error(invalid)
  }
 }
 async function verifyContext(response,challenge,action){
  const client=JSON.parse(new TextDecoder().decode(response.clientDataJSON))
  check(client.type==='webauthn.'+action&&client.origin===location.origin&&!client.crossOrigin&&client.challenge===encode(challenge))
  const auth=new Uint8Array(action==='create'?response.getAuthenticatorData():response.authenticatorData)
  const hash=await sha(new TextEncoder().encode(rp()))
  // Both user presence and verification flags must be set.
  check(auth.length>=37&&hash.every((byte,i)=>auth[i]===byte)&&(auth[32]&5)===5)
  return auth
 }
 const publicKey=spki=>crypto.subtle.importKey('spki',decode(spki),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
 // ES256 WebAuthn signatures are DER, while Web Crypto expects fixed-width r || s.
 function signature(buffer){
  const bytes=new Uint8Array(buffer),out=new Uint8Array(64)
  check(bytes[0]===0x30&&bytes[1]===bytes.length-2)
  let pos=2
  for(const end of [32,64]){
   check(bytes[pos++]===2)
   let len=bytes[pos++]
   check(len>0&&len<=33&&pos+len<=bytes.length&&bytes[pos]<128)
   if(bytes[pos]===0){check(len>1&&bytes[pos+1]>=128);pos++;len--}
   check(len<=32)
   out.set(bytes.subarray(pos,pos+len),end-len)
   pos+=len
  }
  check(pos===bytes.length)
  return out
 }
 function result(prf){
  if(prf?.enabled===false||!prf?.results?.first)throw Error(unsupported)
  const secret=new Uint8Array(prf.results.first)
  check(secret.length===32)
  return secret
 }
 async function unlock(binding){
  check(valid(binding))
  if(!supported())throw Error(unsupported)
  const challenge=random()
  const credential=await request('get',{
   challenge,rpId:rp(),userVerification:'required',
   allowCredentials:[{type:'public-key',id:decode(binding.id),transports:['internal']}],
   extensions:{prf:{eval:{first:decode(binding.salt)}}}
  })
  check(credential.id===binding.id)
  const response=credential.response
  const auth=await verifyContext(response,challenge,'get')
  const signed=new Uint8Array(auth.length+32)
  signed.set(auth)
  signed.set(await sha(response.clientDataJSON),auth.length)
  check(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await publicKey(binding.spki),signature(response.signature),signed))
  return result(credential.getClientExtensionResults().prf)
 }
 async function enroll(){
  if(!supported()||(!ready&&!await available()))throw Error(unsupported)
  const challenge=random(),salt=random(),userId=random()
  const credential=await request('create',{
   challenge,rp:{id:rp(),name:'Листок'},
   user:{id:userId,name:'Листок '+encode(userId).slice(0,6),displayName:'Листок · Заметки'},
   pubKeyCredParams:[{type:'public-key',alg:-7}],attestation:'none',
   authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',requireResidentKey:true,userVerification:'required'},
   extensions:{prf:{eval:{first:salt}}}
  })
  const response=credential.response
  const auth=await verifyContext(response,challenge,'create')
  check((auth[32]&64)!==0&&auth.length>=55&&response.getPublicKeyAlgorithm()===-7)
  const size=auth[53]*256+auth[54]
  check(size<=1023&&auth.length>=55+size&&encode(auth.subarray(55,55+size))===credential.id)
  const binding={rpId:rp(),id:credential.id,salt:encode(salt),spki:encode(new Uint8Array(response.getPublicKey()))}
  check(valid(binding))
  await publicKey(binding.spki)
  const prf=credential.getClientExtensionResults().prf
  // Some authenticators announce PRF support on creation and only evaluate on assertion.
  const secret=prf?.enabled===true&&!prf.results?.first?await unlock(binding):result(prf)
  return {binding,secret}
 }
 return Object.freeze({available,enroll,unlock,valid})
})()
