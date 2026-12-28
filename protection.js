'use strict'
function applyFont(){
 const size=db.fontSize
 const root=document.documentElement
 root.classList.toggle('large',size>=19)
 root.style.fontSize=Math.min(size,20)+'px'
 root.style.setProperty('--reading-size',size+'px')
}
function fontControls(){
 return '<section class="fontBox"><div class="fontHeading">'+icon('type')+'Размер шрифта<output for="fontSize">'+db.fontSize+'</output></div>'+
 '<p class="sample">Так выглядит текст заметки</p><div class="fontSlider">'+
 button('smaller','А','round','Уменьшить шрифт')+
 '<input type="range" min="16" max="26" step="1" value="'+db.fontSize+'" id="fontSize" aria-label="Размер шрифта">'+
 button('larger','А','round','Увеличить шрифт')+'</div></section>'
}
function changeFont(value){
 const size=Math.max(16,Math.min(26,value))
 if(size===db.fontSize)return
 db.fontSize=size
 db.large=size>=20
 $('#fontSize').value=size
 $('.fontBox output').textContent=size
 applyFont()
 document.querySelectorAll('.editor textarea').forEach(resize)
 persist()
}
const Guard=(()=>{
 let pending=false,setupKey=null,hiddenSince=0,lastUse=Date.now(),timer,biometry='',lockRequested=false
 const bioName=()=>biometry==='touch'?'Touch ID':native?'Face ID':'Face ID / ключ доступа'
 const password=(label,name='password',fresh=false)=>'<label>'+label+
  '<input type="password" maxlength="256" id="'+name+'" autocomplete="'+(fresh?'new-password':'current-password')+
  '" autocapitalize="off" spellcheck="false" required></label>'
 const warning='Запомните пароль или сохраните его в надёжном месте. Без него восстановить зашифрованную копию невозможно.'
 function clear(){
  setupKey?.fill(0)
  setupKey=null
  dialogState={}
  sheet.querySelectorAll('input[type=password]').forEach(n=>n.value='')
 }
 function status(){
  const on=Store.protectedMode()
  return row('protect',on?'shield':'lock','Защита заметок','<small class="'+(on?'positive':'')+'">'+
   (on?'Вкл.':'Выкл.')+'</small>'+icon('right',17))
 }
 async function detect(){
  try{biometry=native?await Store.send('biometry'):await Passkey.available()?'web':'none'}
  catch{biometry='none'}
 }
 function protect(){
  clear()
  if(!Store.protectedMode()){
   return modal('Защита заметок',
    '<div class="safeInfo">'+icon('lock',26)+'<b>Пароль для «Листка»</b></div>'+
    (draft?msg('Для документов и голосовых сообщений сначала включите защиту.'):'')+
    msg('Пароль зашифрует все заметки, фото, документы, аудио, папки, корзину и новые резервные копии. Старые копии останутся без изменений.')+
    (Vault.available()?password('Придумайте пароль','newPassword',true)+
    password('Повторите пароль','repeatPassword',true)+
    msg('Минимум 10 символов. Подойдёт фраза из нескольких слов. '+warning)+
    button('secure:enable','Включить защиту','primary wide')+
    msg('После этого можно настроить быстрый вход по Face ID на совместимом iPhone.'):
    msg('Для шифрования откройте приложение по защищённой ссылке в Safari.')))
  }
  const enabled=Store.hasBio()
  modal('Защита заметок','<div class="safeInfo">'+icon('shield',26)+'<b>Заметки зашифрованы</b></div>'+
   msg('Через 30 секунд после сворачивания или 5 минут без действий «Листок» заблокируется. Закрыть его сразу можно кнопкой с замком.')+
   box(row('lock','lock','Заблокировать сейчас'))+sec('Быстрый вход')+
   box(row('bioSetup','face',bioName(),'<i aria-hidden="true" class="toggle '+(enabled?'yes':'')+'"></i>'))+
   '<div id="bioInfo">'+msg(native?'Подтвердите вход на этом iPhone. Пароль останется доступен.':
    'Для быстрого входа нужен совместимый ключ доступа. iPhone предложит Face ID, Touch ID или код устройства. Ключ может храниться в iCloud.')+'</div>'+
   box(row('newPass','lock','Сменить пароль')+row('unprotect','shield','Отключить защиту','','danger'))+
   msg('Старые копии открываются паролем, который действовал при сохранении.'))
  const btn=$('[data-action="bioSetup"]'),hint=$('#bioInfo')
  btn.setAttribute('role','switch')
  btn.setAttribute('aria-checked',String(enabled))
  if(!enabled)btn.disabled=true
  detect().then(()=>{
   if(!btn.isConnected)return
   btn.querySelector('span').textContent=bioName()
   btn.disabled=!enabled&&biometry==='none'
   if(btn.disabled)hint.innerHTML=msg(native?'Настройте биометрию в параметрах iPhone. Сейчас можно войти по паролю.':
    'На этом устройстве быстрый вход сейчас недоступен. Используйте пароль «Листка». Для Face ID нужен iPhone с поддержкой ключей доступа для шифрования.')
  })
 }
 function request(kind){
  if(kind==='unprotect'&&Listok.needsProtection(db))return modal('Защита вложений',
   '<p>Документы и голосовые сообщения хранятся только в зашифрованном виде.</p>'+
   msg('Чтобы отключить защиту, сначала сохраните резервную копию. Затем уберите документы и аудио из заметок, в том числе из корзины.')+
   button('protect','Понятно','primary wide'))
  const [name,info,confirm]={
   newPass:['Сменить пароль','После смены пароля быстрый вход нужно настроить заново. '+warning,'Сменить пароль'],
   unprotect:['Отключить защиту?','Все записи и фотографии на этом устройстве будут доступны без пароля. Новые копии будут сохраняться без шифрования.','Отключить защиту'],
   bioSetup:Store.hasBio()?['Отключить быстрый вход?','Войти можно будет только с паролем. Сохранённый ключ доступа можно удалить в настройках устройства.','Отключить быстрый вход']:
    [bioName(),'Введите пароль «Листка». Затем подтвердите вход на устройстве. Пароль по-прежнему понадобится для восстановления из копии.','Продолжить']
  }[kind]
  modal(name,msg(info)+password('Текущий пароль')+
   (kind==='newPass'?password('Новый пароль, от 10 символов','newPassword',true)+password('Повторите новый пароль','repeatPassword',true):'')+
   button('secure:'+kind,confirm,'primary wide'+(kind==='unprotect'?' red':''))+
   button('protect','Назад','quiet wide'))
 }
 function busy(value){
  pending=value
  if(sheet.open){
   sheet.inert=value
   sheet.setAttribute('aria-busy',String(value))
  }
 }
 async function secure(kind){
  if(pending)return
  const current=$('#password')?.value,fresh=$('#newPassword')?.value
  if(fresh!==undefined){
   if(Array.from(fresh.trim()).length<10)return complain('Придумайте пароль не короче 10 символов.')
   if(fresh!==$('#repeatPassword').value)return complain('Пароли не совпадают. Введите их ещё раз.')
  }
  if(!['enable','newPass','unprotect','bioSetup','enroll','backup','replace','storage'].includes(kind))return
  if(['newPass','unprotect','bioSetup','backup'].includes(kind)&&!current)return complain('Введите пароль «Листка».')
  if(['enable','newPass'].includes(kind)&&!fresh)return
  if(kind==='enable'&&Store.protectedMode())return
  busy(true)
  let raw
  try{
   if(kind==='storage')return await Space.commit()
   if(kind==='backup'){
    const restored=await Vault.unlock(dialogState.backup,current)
    return confirmImport(restored.db,restored.session,dialogState.archive)
   }
   if(kind==='replace'){
    const {restored,imported}=dialogState
    if(!restored)return
    await Store.restore(restored,imported,dialogState.archive)
    db=restored
    unsaved=false;failure('')
    go('home')
    schedule();touch()
    return toast('Заметки восстановлены')
   }
   if(kind==='enroll'){
    if(!setupKey)return protect()
    const secret=setupKey
    setupKey=null
    try{await Store.setBio(db,await Vault.enroll(secret))}
    catch(e){
     protect()
     throw e
    }
   }else{
    if(current)raw=await Store.verify(current)
    if(kind==='bioSetup'&&!Store.hasBio()){
     setupKey=raw
     raw=null
     return modal(bioName(),msg(native?'Разрешите «Листку» быстрый вход на этом iPhone.':
      'Создайте ключ доступа для «Листка». Устройство может попросить подтверждение дважды.')+
      button('secure:enroll',icon('face')+(native?'Подтвердить':'Создать ключ доступа'),'primary wide')+
      button('protect','Отмена','quiet wide'))
    }
    if(kind==='bioSetup')await Store.setBio(db,undefined)
    else await Store.replace(db,kind==='unprotect'?null:await Vault.create(fresh))
   }
   unsaved=false;failure('')
   render(window.scrollY)
   schedule();touch()
   if(kind==='enable'&&draft)dismiss()
   else if(Store.protectedMode())protect()
   else settings()
   toast(({enable:'Защита включена',unprotect:'Защита отключена',newPass:'Пароль изменён',bioSetup:'Быстрый вход отключён',enroll:'Быстрый вход включён'})[kind])
  }catch(e){
   if($('#password'))$('#password').value=''
   complain(e instanceof Error&&/^[А-ЯЁ]/.test(e.message)?e.message:'Действие не выполнено. Данные не изменены.')
  }finally{
   raw?.fill(0)
   showTransfer('')
   sheet.inert=false
   sheet.removeAttribute('aria-busy')
   busy(false)
   if(lockRequested||document.hidden)lock()
  }
 }
 function screen(){
  const bio=Store.hasBio()
  main.innerHTML='<section class="gate"><div class="gateHead"><img src="icon-180.png" alt=""><h1>Листок</h1></div>'+
   '<div class="gateCard"><h2>'+icon('lock',22)+'Заметки закрыты</h2>'+
   (bio?button('bioUnlock',icon('face',24)+bioName(),'primary wide'):'')+
   password('Пароль «Листка»','unlockPassword')+
   button('unlock','Открыть заметки',(bio?'light':'primary')+' wide')+
   '<p role="alert" class="error" hidden></p></div></section>'
  window.scrollTo(0,0)
  if(native&&bio)detect().then(()=>{
   const btn=$('[data-action="bioUnlock"]')
   if(btn)btn.innerHTML=icon('face',24)+bioName()
  })
 }
 async function enter(bio){
  if(pending||ready)return
  const input=$('#unlockPassword')
  if(!input)return
  const value=input.value
  if(!bio&&!value)return input.focus()
  input.value=''
  const card=$('.gateCard')
  card.inert=true
  card.setAttribute('aria-busy','true')
  busy(true)
  try{
   db=await Store.unlock(value,bio)
   finishBoot()
  }catch{
   const hint=card.querySelector('.error')
   hint.hidden=false
   hint.textContent=bio?'Быстрый вход не выполнен. Введите пароль «Листка».':'Проверьте пароль и раскладку клавиатуры. Если пароль верный, проверьте резервную копию.'
  }finally{
   card.inert=false
   card.removeAttribute('aria-busy')
   busy(false)
   if(ready&&(lockRequested||document.hidden))lock()
   if(!ready){lockRequested=false;hiddenSince=0;clearTimeout(timer);cover(false)}
  }
 }
 function cover(value){document.body.classList.toggle('covered',value)}
 function erase(){
  ready=false
  clearTimeout(timer);clearTimeout(scheduleTimer);clearTimeout(toastTimer)
  clear()
  Voice.reset()
  Attachments.reset()
  Store.revoke()
  Photos.reset()
  dismiss()
  sheet.replaceChildren()
  db=draft=original=null
  tab='home';current=query='';picked=day();wasAt=0
  nav.hidden=true;nav.replaceChildren();main.replaceChildren()
  document.body.classList.remove('editing')
  $('#restore').value=''
  $('#status').hidden=true;$('#status').textContent=''
  failure('')
 }
 async function lock(){
  if(pending){lockRequested=true;cover(true);return}
  lockRequested=false
  if(!ready||!Store.protectedMode()){
   hiddenSince=0
   if(ready&&sheet.open&&(dialogState.imported||$('#sheet input[type=password]')))dismiss()
   cover(false);return
  }
  cover(true)
  busy(true)
  try{
   await Voice.stop()
   if(unsaved)await persist()
   await Store.lock(db)
   erase()
   screen()
  }catch{
   toast('Не удалось заблокировать записи. Сохраните копию и освободите место.')
  }finally{
   hiddenSince=0
   busy(false)
   sheet.inert=false
   cover(false)
  }
 }
 function touch(){
  if(!ready||hiddenSince)return
  lastUse=Date.now()
  clearTimeout(timer)
  if(Store.protectedMode())timer=setTimeout(()=>Voice.busy()&&!document.hidden?touch():lock(),300000)
 }
 function visibility(hidden){
  if(!ready&&!pending){
   if(hidden&&$('#unlockPassword'))$('#unlockPassword').value=''
   return
  }
  if(hidden){
   if(ready)Voice.stop()
   if(ready&&unsaved&&!pending)persist()
   if(Store.protectedMode()||pending||dialogState.imported||$('#sheet input[type=password]')){
    cover(true)
    if(!hiddenSince)hiddenSince=Date.now()
    clearTimeout(timer)
    timer=setTimeout(lock,Math.max(0,30000-(Date.now()-hiddenSince)))
   }
   return
  }
  if((hiddenSince&&Date.now()-hiddenSince>=30000)||(Store.protectedMode()&&Date.now()-lastUse>=300000))return lock()
  hiddenSince=0
  if(lockRequested)return
  cover(false)
  if(!ready)return
  touch()
  if(!pending){
   schedule()
   if(!draft&&!sheet.open&&!query)render(window.scrollY)
  }
 }
 function bind(){
  for(const name of ['pointerdown','keydown','input','touchstart','scroll']){
   document.addEventListener(name,()=>{if(!document.hidden&&!hiddenSince)touch()},{passive:true,capture:true})
  }
  document.addEventListener('visibilitychange',()=>visibility(document.hidden))
  window.listokVisibility=visibility
  window.addEventListener('pagehide',()=>{if(Store.protectedMode()||dialogState.imported||$('#sheet input[type=password]'))lock()})
  window.addEventListener('pageshow',e=>{if(e.persisted)visibility(false)})
  Store.watch(()=>{
   if(pending||unsaved||Voice.busy()||Attachments.busy())return
   cover(true)
   erase()
   location.reload()
  })
 }
 return {protect,status,request,secure,lock,screen,enter,clear,touch,bind,busy:()=>pending}
})()
