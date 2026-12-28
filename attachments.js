'use strict'
// Documents are kept opaque inside the encrypted notebook. Only explicit export creates a file.
const Attachments=(()=>{
 let job=null
 const hint='До 16 МБ на файл. Подойдут PDF, фотографии, документы Office и OpenDocument, TXT, RTF и CSV.'
 function size(bytes){
  if(bytes<1024)return bytes+' Б'
  if(bytes<1048576)return Math.ceil(bytes/1024)+' КБ'
  return (bytes/1048576).toFixed(1).replace('.',',')+' МБ'
 }
 function fits(length){
  if(!db||!draft)return false
  const used=Listok.mediaSize(db)+(db.notes.includes(draft)?0:Listok.noteSize(draft))
  return used+length<=Listok.mediaLimit
 }
 function ensure(){
  if(!ready||!draft||Guard.busy())return false
  if(Store.protectedMode())return true
  Guard.protect()
  return false
 }
 function preview(n){
  return n.files.length?'<span class="fileCount">'+icon('attachment',16)+'Файлов · '+n.files.length+'</span>':''
 }
 function listing(n){
  return n.files.map((file,i)=>button('fileMenu:'+i,
   '<i>'+icon('document',23)+'</i><span>'+esc(file.name)+'<small>'+size(FileTypes.size(file.data))+'</small></span>'+icon('more',20),
   'fileEntry','Действия с файлом '+file.name)).join('')
 }
 function editor(n){
  return Photos.editor(n)+'<div class="fileList">'+listing(n)+'</div>'+Voice.editor(n)+
   '<input id="documents" type="file" multiple hidden accept="'+FileTypes.accept+'">'+
   '<div class="mediaTools">'+Photos.button()+button('fileAdd',icon('attachment',21)+'Файл','link','Прикрепить файл')+Voice.button()+'</div>'+
   '<p class="attachmentStatus" role="status" hidden></p>'+
   (Store.protectedMode()?'':button('protect',icon('lock',16)+'Зашифровать заметки и вложения','needLock'))
 }
 function pick(){
  if(ensure()&&!job)$('#documents').click()
 }
 function read(file,work){
  return new Promise((resolve,reject)=>{
   const reader=work.reader=new FileReader()
   reader.onload=()=>resolve(reader.result.slice(reader.result.indexOf(',')+1))
   reader.onabort=reader.onerror=()=>reject(Error('Не удалось прочитать файл.'))
   reader.readAsDataURL(file)
  })
 }
 function reset(){
  job?.reader?.abort()
  job=null
  const input=$('#documents')
  if(input)input.value=''
 }
 async function attach(input){
  const files=Array.from(input.files)
  input.value=''
  if(!files.length||job||!ensure())return
  const note=draft,work=job={}
  const status=$('.attachmentStatus')
  const active=()=>work===job&&ready&&draft===note&&!Guard.busy()&&Store.protectedMode()
  status.hidden=false
  const add=$('[data-action="fileAdd"]')
  add.disabled=true
  let added=0,reason=''
  try{
   for(let i=0;i<files.length;i++){
    if(!active())return
    if(note.files.length>=64){reason='В одной заметке можно хранить до 64 файлов.';break}
    status.textContent='Прикрепляем файл '+(i+1)+' из '+files.length+'…'
    try{
     const file=files[i]
     if(!file.size||file.size>FileTypes.maxBytes)throw Error('Файл пустой или больше 16 МБ.')
     if(!fits(Math.ceil(file.size/3)*4))throw Error('Места для вложений недостаточно. Лимит 30 МБ на все заметки, включая корзину.')
     const name=FileTypes.name(file.name)
     const data=await read(file,work)
     if(!active())return
     if(!fits(data.length))throw Error('Не хватает места для этого файла.')
     note.files.push(FileTypes.validate({name,data}))
     added++
    }catch(e){reason=e.message||'Не удалось добавить файл.'}
   }
  }finally{
   if(active()){
    add.disabled=false
    status.hidden=true
    if(added){
     $('.fileList').innerHTML=listing(note)
     saveDraft()
    }
    if(reason)modal('Прикреплено файлов — '+added+' из '+files.length,'<p>'+esc(reason)+'</p>'+msg(hint)+button('close','Понятно','primary wide'))
   }
   if(job===work)job=null
  }
 }
 function menu(k){
  const file=draft.files[k]
  if(!file||!ensure())return
  modal('Файл в заметке','<div class="fileInfo">'+icon('document',28)+'<strong>'+esc(file.name)+'</strong></div>'+
   msg(size(FileTypes.size(file.data))+' · Оригинал внутри заметки зашифрован.')+
   '<p>Если сохранить файл отдельно или отправить его, на эту копию защита «Листка» действовать не будет.</p>'+
   button('fileExport:'+k,icon('export',20)+'Сохранить копию файла','primary wide')+
   button('fileAsk:'+k,'Убрать из заметки','quiet danger wide'))
 }
 function ask(k){
  const file=draft.files[k]
  if(file)confirmBox('Убрать файл?', 'Файл «'+file.name+'» будет удалён из этой заметки. Если он вам нужен, сначала сохраните отдельную копию.','fileRemove:'+k,'Убрать файл')
 }
 function remove(k){
  if(!draft.files[k])return
  draft.files.splice(k,1)
  dismiss()
  $('.fileList').innerHTML=listing(draft)
  saveDraft()
 }
 async function exportFile(k){
  if(!ensure()||!draft.files[k])return
  const {name,data}=FileTypes.validate(draft.files[k])
  const action=$('[data-action="fileExport:'+k+'"]')
  action.disabled=true
  try{
   if(Store.native)return await Store.send('exportDocument',{name,data})
   const blocks=[]
   for(let start=0;start<data.length;start+=65536){
    const raw=atob(data.slice(start,start+65536)),bytes=new Uint8Array(raw.length)
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
    blocks.push(bytes)
   }
   const file=new Blob(blocks,{type:'application/octet-stream'})
   // Never navigate to an attachment, embed it in an iframe or hand it to a remote viewer.
   await Store.file(file,name,/iPhone|iPad/.test(navigator.userAgent))
  }finally{if(action.isConnected)action.disabled=false}
 }
 function bind(){
  document.addEventListener('change',e=>{if(e.target.id==='documents')attach(e.target)})
 }
 return {bind,editor,preview,fits,ensure,pick,menu,ask,remove,exportFile,reset,busy:()=>!!job}
})()
