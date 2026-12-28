'use strict'
// Documents are kept opaque inside the encrypted notebook. Only explicit export creates a file.
const Attachments=(()=>{
 let job=null
 const hint='Подойдут PDF, фотографии, документы Office и OpenDocument, TXT, RTF и CSV.'
 function size(bytes){
  if(bytes<1024)return bytes+' Б'
  if(bytes<1048576)return Math.ceil(bytes/1024)+' КБ'
  const scale=bytes>=1024**4?4:bytes>=1024**3?3:2
  return (bytes/1024**scale).toFixed(1).replace('.',',')+' '+['Б','КБ','МБ','ГБ','ТБ'][scale]
 }
 const fileSize=file=>size(file.ref?file.bytes:FileTypes.size(file.data))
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
   '<i>'+icon('document',23)+'</i><span>'+esc(file.name)+'<small>'+fileSize(file)+'</small></span>'+icon('more',20),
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
 function reset(){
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
    const position=(i+1)+' из '+files.length
    status.textContent='Проверяем файл '+position+'…'
    try{
     const file=files[i]
     const name=FileTypes.name(file.name)
     await FileTypes.checkFile(file,name,active)
     if(!active())return
     let shown=-1
     const progress=(current,total)=>{
      if(!active()||!total)return
      const percent=Math.floor(current/total*100)
      if(shown===percent)return
      shown=percent
      status.textContent='Сохраняем файл '+position+' · '+percent+' % ('+size(total)+')'
     }
     progress(0,file.size)
     const meta=await Store.addMedia('file',file,{name},active,progress)
     if(!active())return
     note.files.push(meta)
     saveDraft()
     added++
    }catch(e){
     if(e?.name==='QuotaExceededError'){
      reason='Недостаточно места на устройстве для вложения.'
      break
     }
     reason=e?.message||'Не удалось добавить файл.'
    }
   }
  }finally{
   if(active()){
    add.disabled=false
    status.hidden=true
    if(added)$('.fileList').innerHTML=listing(note)
    if(reason)modal('Прикреплено файлов — '+added+' из '+files.length,'<p>'+esc(reason)+'</p>'+msg(hint)+button('close','Понятно','primary wide'))
   }
   if(job===work)job=null
  }
 }
 function menu(k){
  const file=draft.files[k]
  if(!file||!ensure())return
  modal('Файл в заметке','<div class="fileInfo">'+icon('document',28)+'<strong>'+esc(file.name)+'</strong></div>'+
   msg(fileSize(file)+' · Оригинал внутри заметки зашифрован.')+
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
  mediaChanged()
 }
 async function exportFile(k){
  if(!ensure()||!draft.files[k])return
  const attachment=draft.files[k]
  const action=$('[data-action="fileExport:'+k+'"]')
  action.disabled=true
  try{
   if(attachment.ref)return await Store.exportDocument(attachment)
   const {name,data}=FileTypes.validate(attachment)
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
 return {bind,editor,preview,ensure,pick,menu,ask,remove,exportFile,reset,busy:()=>!!job}
})()
