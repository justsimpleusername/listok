'use strict'
const $=q=>document.querySelector(q), main=$('#main'), nav=$('#nav'), sheet=$('#sheet')
const {day,id}=Listok, {native}=Store, webapp=window.navigator.standalone||matchMedia('(display-mode: standalone)').matches
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const button=(act,html,cls='',label='',attrs='')=>`<button type="button" class="${cls}" data-action="${act}"${label?' aria-label="'+esc(label)+'"':''} ${attrs}>${html}</button>`
const iBtn=(action,name,label,cls='')=>button(action,icon(name,23),'round '+cls,label)
const row=(act,name,title,end=icon('right',17),cls='')=>button(act,icon(name)+'<span>'+esc(title)+'</span>'+end,'row '+cls)
const box=s=>'<div class="box">'+s+'</div>'
const sec=t=>'<h2>'+esc(t)+'</h2>'
const msg=t=>'<p class="hint">'+esc(t)+'</p>'
const dateOf=d=>new Date(d+'T12:00:00')
const offset=(d,n)=>{const a=dateOf(d);a.setDate(a.getDate()+n);return day(a)}
const nice=(d,opts)=>dateOf(d).toLocaleDateString('ru-RU',opts||{day:'numeric',month:'long',...(d.slice(0,4)!==day().slice(0,4)?{year:'numeric'}:{})})
const cap=x=>x.charAt(0).toUpperCase()+x.slice(1)
const when=d=>d===day()?'Сегодня':d===offset(day(),1)?'Завтра':d===offset(day(),-1)?'Вчера':nice(d)
const amount=n=>n+' '+(n%100>=11&&n%100<=14?'заметок':n%10===1?'заметка':[2,3,4].includes(n%10)?'заметки':'заметок')
const active=()=>db.notes.filter(n=>!n.deleted)
const folder=k=>db.folders.find(f=>f.id===k), find=k=>db.notes.find(n=>n.id===k)
const folderPath=k=>Listok.path(db,k).map(f=>f.name).join(' / ')
const title=n=>n.title.trim()||n.body.trim().split('\n')[0].slice(0,80)||n.checks.find(c=>c.text.trim())?.text.trim()||n.files[0]?.name||(n.voices.length?'Голосовая заметка':n.photos.length?'Фотография':'Без названия')
const plain=n=>[n.title,n.body,...n.checks.map(c=>(c.done?'✓ ':'○ ')+c.text)].filter(Boolean).join('\n')
const tints=['#27715c','#a06022','#515fa0','#974b52','#416e8b','#825a91']
const palette=['Зелёный','Охра','Синий','Розовый','Голубой','Сиреневый']
const colors=c=>'--tone:'+tints[c]+';--wash:'+['#e1efe4','#fff0d6','#eaeafa','#fbe5e3','#e3eff7','#f2e7fa'][c]
let db,tab='home',current='',picked=day(),draft=null,query='',sort='updated',toastTimer,scheduleTimer,activity=0,dialogState={},wasAt=0
let permission='',unsaved=false,ready=false,arrived='',original=null
function toast(message){
 const el=$('#status')
 el.textContent=message;el.hidden=false
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,3200)
}
function failure(message){
 const el=$('#failure')
 el.hidden=!message
 el.innerHTML=message?esc(message)+' '+button('export','Сохранить копию'):''
}
function modal(name,body,focus){
 sheet.innerHTML='<header><h2 id="modalName">'+esc(name)+'</h2>'+iBtn('close','x','Закрыть')+'</header><div class="modalBody">'+body+'<p class="error" role="alert" hidden></p></div>'
 if(!sheet.open)sheet.showModal()
 document.body.classList.add('overlay')
 sheet.scrollTop=0
 if(focus)$(focus)?.focus()
}
function complain(text){
 if(!sheet.open)return toast(text)
 const el=$('#sheet .error');el.hidden=false;el.textContent=text;el.scrollIntoView({block:'nearest'})
}
function dismiss(){Guard.clear();Store.cancelTransfer();sheet.close();sheet.replaceChildren();Photos.mount();document.body.classList.remove('overlay')}
sheet.addEventListener('cancel',e=>{if(Guard.busy())e.preventDefault()})
sheet.addEventListener('close',()=>{if(!sheet.open){Guard.clear();Store.cancelTransfer();sheet.replaceChildren();Photos.mount();document.body.classList.remove('overlay')}})
function notice(){
 if(!native||!draft?.remind||!$('#warning'))return
 $('#warning').textContent=permission==='denied'?'Уведомления отключены в настройках iPhone.':''
}
async function schedule(){
 if(!native||!ready)return
 try{
  const result=await Store.sync(db)
  if(!ready)return
  permission=result.status
  notice()
  if(result.total&&permission!=='granted')toast('Разрешите уведомления «Листка» в настройках iPhone.')
  else if(result.count<result.total)toast('Запланировано ближайших напоминаний — '+result.count+'.')
 }catch{toast('Проверьте разрешение на уведомления. Напоминания могли не обновиться.')}
}
async function persist(sync=false){
 const v=++activity
 unsaved=true
 try{
  await Store.save(db,sync||document.hidden||Guard.busy())
  if(v===activity){
   unsaved=false;failure('')
   if($('#saved'))$('#saved').textContent='Сохранено'
  }
  if(native&&sync){clearTimeout(scheduleTimer);schedule()}
  return true
 }catch(e){
  failure((e.message?.includes('другом окне')?e.message:'Сохранить запись не удалось. Не закрывайте приложение.'))
  return false
 }
}
function hero(name,subtitle){
 return `<header class="hero"><div class="brand"><img src="icon-180.png" alt="">Листок</div>
 ${Store.protectedMode()?iBtn('lock','lock','Заблокировать','gear lockNow'):''}
 ${iBtn('settings','settings','Настройки','gear')}
 <h1>${esc(name)}</h1><p>${esc(subtitle)}</p></header>`
}
function tabs(){
 nav.hidden=!!draft||tab==='trash'
 if(nav.hidden)return
 nav.innerHTML='<div class="dock">'+[['home','notes','Заметки'],['folders','folders','Папки'],['dates','calendar','Календарь']].map(([t,i,n])=>button('tab:'+t,icon(i,23)+'<span>'+n+'</span>',tab===t?'active':'','',tab===t?'aria-current="page"':'')).join('')+'</div>'+button('new',icon('plus',31),'fab','Новая заметка')
}
function search(){
 return '<div class="search">'+icon('search')+'<input id="query" type="search" autocorrect="off" autocomplete="off" aria-label="Поиск по заметкам" placeholder="Поиск по заметкам" value="'+esc(query)+'">'+iBtn('sort','sort','Порядок заметок')+'</div>'
}
function order(list){
 const base={updated:(a,b)=>b.updated-a.updated,title:(a,b)=>title(a).localeCompare(title(b),'ru'),date:(a,b)=>((a.date||'z')+a.time).localeCompare((b.date||'z')+b.time)}
 return list.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||base[sort](a,b)||b.created-a.created)
}
function filter(list){
 const low=s=>s.toLowerCase().replaceAll('ё','е')
 const tokens=low(query.trim()).split(/\s+/)
 return list.filter(n=>{const str=low(plain(n)+' '+n.files.map(f=>f.name).join(' ')+' '+folderPath(n.folder)+' '+n.date);return tokens.every(t=>str.includes(t))})
}
function noteCard(n){
 const f=folder(n.folder),txt=n.title.trim()?n.body:n.body.trim().split('\n').slice(1).join(' ')
 const to=n.deleted?'restoreNote':'edit'
 const list=n.checks.filter(c=>c.text.trim())
 const checks=list.length?'<div class="previewChecks">'+list.slice(0,2).map(c=>'<div class="'+(c.done?'struck':'')+'"><i>'+(c.done?icon('check',12):'')+'</i><span>'+esc(c.text)+'</span></div>').join('')+'</div>':''
 return button(to+':'+n.id,`<div class="noteTitle"><b>${esc(title(n))}</b>${n.pinned?icon('pin',19,true):''}</div>
 ${txt.trim()?'<p>'+esc(txt.trim())+'</p>':''}${checks}${Photos.preview(n)}${Attachments.preview(n)}${Voice.preview(n)}
 <div class="meta">${f?'<span class="tag" style="'+colors(f.color)+'">'+icon('folder',15)+'<em>'+esc(f.name)+'</em></span>':''}
 ${n.date?'<span class="dated">'+icon(native&&n.remind?'bell':'calendar',16)+esc(when(n.date)+(n.time?' · '+n.time:''))+'</span>':'<time>'+esc(when(day(new Date(n.deleted||n.updated))))+'</time>'}
 ${list.length?'<span>'+icon('list',15)+list.filter(c=>c.done).length+'/'+list.length+'</span>':''}</div>`,'noteCard')
}
const cards=notes=>'<div class="cards">'+notes.map(noteCard).join('')+'</div>'
const blank=(ic,what,action='',label='')=>'<div class="empty">'+icon(ic,30)+'<p>'+esc(what)+'</p>'+(action?button(action,label,'light'):'')+'</div>'
function quick(){
 return `<div class="quick">
 ${button('body','<strong>Быстрая запись</strong><span>Напишите что-нибудь…</span><i class="pencil"><i></i></i>','paper')}
 <div class="quickTools">${button('newList',icon('list',20)+'Список')}${button('newDate',icon('calendar',19)+'Дата')}${button('newFolderNote',icon('folder',19)+'Папка')}</div>
 </div>`
}
function foldersRow(){
 return '<div class="sectionLine">'+sec('Мои папки')+button('addFolder',icon('folderPlus',22),'round','Новая папка')+'</div><div class="tiles">'+db.folders.filter(f=>!f.parent).slice(0,3).map(f=>button('folder:'+f.id,'<span class="folderArt"></span><b>'+esc(f.name)+'</b><small>'+amount(total(f.id))+'</small>','tile','','style="'+colors(f.color)+'"')).join('')+(!db.folders.length?button('addFolder',icon('plus')+'Создать','tile'):'')+'</div>'
}
function results(){
 const all=active(),matched=order(filter(all))
 if(query.trim())return matched.length?sec('Найдено · '+matched.length)+cards(matched):blank('search','Совпадений нет','clear','Сбросить поиск')
 if(!all.length)return quick()+foldersRow()+(!Store.protectedMode()?button('protect',icon('lock',18)+'Защитить заметки паролем','install'):'')
 const pins=matched.filter(n=>n.pinned),other=matched.filter(n=>!n.pinned)
 const section=(name,items)=>items.length?sec(name)+cards(items):''
 return section('Закреплённые',pins)+section(sort==='title'?'По алфавиту':sort==='date'?'По дате':pins.length?'Остальные':'Недавние',other)
}
function home(){
 return hero('Заметки',cap(nice(day(),{weekday:'long',day:'numeric',month:'long'})))+
 '<div class="page up">'+search()+'<section id="results">'+results()+'</section>'+(!native&&!webapp&&/iPhone|iPad/.test(navigator.userAgent)?button('install',icon('phone',19)+'Установить на iPhone','install'):'')+'</div>'
}
function total(k){
 const path=new Set([k,...Listok.descendants(db,k)])
 return active().filter(n=>path.has(n.folder)).length
}
function folderRow(f){
 return button('folder:'+f.id,'<i class="folderArt"></i><span>'+esc(f.name)+'</span><small>'+total(f.id)+'</small>'+icon('right',17),'row','','style="'+colors(f.color)+'"')
}
function folders(){
 const f=folder(current)
 const children=db.folders.filter(x=>x.parent===current)
 const heading=f?`<header class="smallHead">${iBtn('up','back','Назад')}<b>${esc(f.name)}</b>${iBtn('folderMenu','more','Действия с папкой')}</header>`:
 hero('Папки','Всего · '+db.folders.length)
 const direct=order(active().filter(n=>n.folder===current))
 return heading+'<div class="page '+(f?'':'up')+'">'+
 (f?'<p class="trail">'+esc('Папки / '+folderPath(current))+'</p>':'')+
 box(children.map(folderRow).join('')+row('addFolder','folderPlus',f?'Новая подпапка':'Новая папка','','accent'))+
 (!f?box(row('tab:home','notes','Все заметки','<small>'+active().length+'</small>'+icon('right',17))+row('trash','trash','Корзина','<small>'+db.notes.filter(n=>n.deleted).length+'</small>'+icon('right',17))):'')+
 (direct.length?sec(f?'В этой папке':'Без папки')+cards(direct):f?blank('note','В этой папке пока нет записей','new','Создать заметку'):'')+'</div>'
}
function calendar(){
 const d=dateOf(picked),y=d.getFullYear(),m=d.getMonth()
 const first=new Date(y,m,1,12),start=offset(day(first),-((first.getDay()+6)%7)),length=new Date(y,m+1,0).getDate()
 const cells=7*Math.ceil((length+(first.getDay()+6)%7)/7)
 const dates=new Set(active().map(n=>n.date))
 const notes=active().filter(n=>n.date===picked).sort((a,b)=>a.time.localeCompare(b.time))
 const month=cap(d.toLocaleDateString('ru-RU',{year:'numeric',month:'long'}).replace(/ г\.$/,''))
 let grid=''
 for(let i=0;i<cells;i++){
  const key=offset(start,i)
  grid+=button('pick:'+key,'<span>'+dateOf(key).getDate()+'</span>',[dates.has(key)?'mark':'',key===day()?'today':'',picked===key?'selected':'',key.slice(0,7)!==picked.slice(0,7)?'outside':''].join(' '),nice(key)+(dates.has(key)?', есть заметки':''),'aria-pressed="'+(picked===key)+'"')
 }
 return hero('Календарь',amount(active().filter(n=>n.date.startsWith(picked.slice(0,7))).length)+' за месяц')+
 `<div class="page up"><div class="month"><div class="sectionLine">${iBtn('prev','back','Предыдущий месяц')}<b>${esc(month)}</b>${iBtn('next','right','Следующий месяц')}</div>
 <div class="grid">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>'<small>'+x+'</small>').join('')}${grid}</div></div>
 <div class="sectionLine">${sec(nice(picked))}${picked!==day()?button('today','Сегодня','link'):''}</div>
 ${notes.length?cards(notes):msg('На этот день записей нет.')}
 ${button('new',icon('plus',20)+'Заметка на '+nice(picked),'light wide')}</div>`
}
function render(y=0){
 if(!ready)return
 Voice.reset()
 Photos.reset()
 Attachments.reset()
 applyFont()
 document.body.classList.toggle('editing',!!draft)
 tabs()
 if(draft)editor()
 else if(tab==='home')main.innerHTML=home()
 else if(tab==='dates')main.innerHTML=calendar()
 else if(tab==='folders')main.innerHTML=folders()
 else{
  const trashed=db.notes.filter(n=>n.deleted).sort((a,b)=>b.deleted-a.deleted)
  main.innerHTML='<header class="smallHead">'+iBtn('up','back','К папкам')+'<b>Корзина</b><i></i></header><div class="page">'+(trashed.length?msg('Нажмите на заметку, чтобы восстановить её или удалить навсегда.')+cards(trashed):blank('trash','Корзина пуста'))+'</div>'
 }
 Photos.mount()
 window.scrollTo(0,y)
}
function go(t,k=''){
 dismiss();tab=t;current=k;draft=null;query='';render()
}

function editingBar(){
 const f=folder(draft.folder)
 return button('chooseFolder',icon('folder',18)+'<span>'+esc(f?.name||'Папка')+'</span>','chip','','style="'+colors(f?.color??0)+'"')+
 button('setDate',icon(native&&draft.remind?'bell':'calendar',18)+'<span>'+esc(draft.date?when(draft.date)+(draft.time?' · '+draft.time:''):'Дата и время')+'</span>','chip')
}
function checklist(){
 return draft.checks.map((c,i)=>`<div class="item ${c.done?'struck':''}">${button('toggle:'+i,c.done?icon('check',16):'','tick',c.done?'Снять отметку':'Выполнено','aria-pressed="'+c.done+'"')}<textarea class="itemText" aria-label="Пункт ${i+1}" maxlength="10000" placeholder="Пункт списка" data-item="${i}" rows="1" enterkeyhint="next">${esc(c.text)}</textarea>${iBtn('removeItem:'+i,'x','Убрать пункт')}</div>`).join('')
}
function resize(node){
 if(!node)return
 node.style.height='auto'
 node.style.height=(node.scrollHeight+2)+'px'
}
function editor(){
 main.innerHTML=`<header class="smallHead editingHead">
 ${iBtn('done','back','К заметкам')}<small id="saved">${unsaved?'Сохраняем…':find(draft.id)?'Сохранено':'Автосохранение'}</small>
 ${button('pin',icon('pin',23,draft.pinned),'round'+(draft.pinned?' pinOn':''),draft.pinned?'Открепить':'Закрепить','aria-pressed="'+draft.pinned+'"')}
 ${iBtn('actions','more','Действия с заметкой')}${button('done','Готово','done')}</header>
 <article class="editor">
 <textarea rows="1" id="title" placeholder="Заголовок" aria-label="Заголовок" maxlength="2000">${esc(draft.title)}</textarea>
 <div id="chips">${editingBar()}</div>
 <div id="warning"></div>
 <textarea rows="2" id="body" placeholder="Текст заметки…" aria-label="Текст заметки" maxlength="1000000">${esc(draft.body)}</textarea>
 <div id="items">${checklist()}</div>
 ${Attachments.editor(draft)}
 <div class="entryTools">${button('addItem',icon('list',21)+(draft.checks.length?'Ещё пункт':'Добавить список'),'link')}${button('alarm',icon('bell',20)+'Напомнить','link')}</div>
 ${!native&&draft.date&&draft.time?button('toCalendar',icon('calendar',19)+'Добавить в календарь','light wide'):''}
 </article>`
 document.querySelectorAll('textarea').forEach(resize)
 notice()
}
function start(noteId='',mode=''){
 dismiss()
 wasAt=window.scrollY
 const n=noteId?find(noteId):null
 if(noteId&&(!n||n.deleted))return toast('Этой заметки больше нет.')
 original=n?{...n,checks:n.checks.map(c=>({...c})),photos:n.photos.slice(),files:n.files.slice(),voices:n.voices.slice()}:null
 draft=n||Listok.note(tab==='folders'?current:'',tab==='dates'?picked:'')
 if(mode==='newList')draft.checks.push({text:'',done:false})
 render()
 if(mode==='newDate')return dateSheet(false)
 if(mode==='newFolderNote')return chooseFolder()
 if(!noteId)$(mode==='body'?'#body':mode==='newList'?'.itemText':'#title').focus()
}
const filled=n=>!!(n.title.trim()||n.body.trim()||n.checks.some(c=>c.text.trim())||n.photos.length||n.files.length||n.voices.length)
function saveDraft(sync=false){
 if(!draft)return
 const existing=find(draft.id)
 if(!filled(draft))return
 draft.updated=Date.now()
 if(!existing)db.notes.unshift(draft)
 if($('#saved'))$('#saved').textContent='Сохраняем…'
 persist(sync)
 if(native&&!sync&&draft.remind){
  clearTimeout(scheduleTimer)
  scheduleTimer=setTimeout(schedule,600)
 }
}
function done(){
 if(Photos.busy()||Attachments.busy())return toast('Подождите, пока добавятся вложения.')
 if(Voice.busy()){
  const before=draft
  return Voice.stop().then(()=>{if(ready&&!Guard.busy()&&draft===before&&!Voice.busy())done()})
 }
 dismiss()
 const n=draft
 if(!n)return
 n.checks=n.checks.filter(c=>c.text.trim())
 if(find(n.id)){
  if(!filled(n)){
   // Do not resurrect references to attachments the user already removed.
   if(original&&(original.title.trim()||original.body.trim()||original.checks.some(c=>c.text.trim()))){
    Object.assign(n,original,{photos:[],voices:[],files:[],deleted:Date.now()})
    toast('Пустая запись удалена. Исходная заметка в корзине.')
   }else db.notes=db.notes.filter(old=>old.id!==n.id)
  }
  persist(true)
 }
 if(tab==='folders'&&filled(n)&&n.folder!==current){current=n.folder;wasAt=0}
 if(tab==='dates'&&filled(n)){if(n.date)picked=n.date;else tab='home'}
 draft=null;original=null
 render(wasAt)
}
function updateChecks(focus=-1){
 $('#items').innerHTML=checklist()
 document.querySelectorAll('.itemText').forEach(resize)
 if(focus>=0)$(`[data-item="${focus}"]`)?.focus()
 saveDraft()
}
function addCheck(at=draft.checks.length){
 if(draft.checks.length>=2000)return toast('В списке уже 2000 пунктов.')
 draft.checks.splice(at,0,{text:'',done:false});updateChecks(at)
}
function options(value='',skip=''){
 const excluded=new Set(skip?[skip,...Listok.descendants(db,skip)]:[])
 const groups=db.folders.filter(f=>!excluded.has(f.id)).map(f=>[f.id,folderPath(f.id)])
 groups.sort((a,b)=>a[1].localeCompare(b[1],'ru'))
 groups.unshift(['',skip||!draft?'Верхний уровень':'Без папки'])
 return groups.map(([k,t])=>'<option value="'+k+'" '+(k===value?'selected':'')+'>'+esc(t)+'</option>').join('')
}
function chooseFolder(){
 modal('Папка заметки','<label>Сохранить в папке<select id="choose">'+options(draft.folder)+'</select></label>'+button('useFolder','Выбрать','primary wide')+row('addFolder','folderPlus','Создать папку','','accent'))
}
function folderSheet(edit=false){
 const f=edit?folder(current):{name:'',parent:draft?.folder??current,color:db.folders.length%6}
 dialogState={folder:edit?current:'',color:f.color}
 modal(edit?'Изменить папку':f.parent?'Новая подпапка':'Новая папка',
 '<label>Название<input id="name" maxlength="200" value="'+esc(f.name)+'" placeholder="Например, Сад" enterkeyhint="done"></label>'+
 '<label>Расположение<select id="parent">'+options(f.parent,dialogState.folder).replace('>Без папки<','>Верхний уровень<')+'</select></label>'+
 '<div class="colorLabel">Цвет папки</div><div class="swatches">'+palette.map((p,i)=>button('color:'+i,icon('check',19),'swatch',p,'style="'+colors(i)+'" aria-pressed="'+(i===f.color)+'"')).join('')+'</div>'+
 button('saveFolder',edit?'Сохранить':'Создать папку','primary wide'),'#name')
}
function saveFolder(){
 const name=$('#name').value.trim(),parent=$('#parent').value
 if(!name)return complain('Введите название папки.')
 if(db.folders.some(f=>f.id!==dialogState.folder&&f.parent===parent&&f.name.toLowerCase()===name.toLowerCase()))return complain('Здесь уже есть папка с таким названием.')
 const f=folder(dialogState.folder)||{id:id()}
 Object.assign(f,{name,parent,color:dialogState.color})
 if(!dialogState.folder)db.folders.push(f)
 dismiss()
 if(draft){draft.folder=f.id;saveDraft()}
 else if(tab==='folders'){current=f.id}
 else if(!dialogState.folder){tab='folders';current=f.id}
 persist();render()
}
function dateSheet(alarm){
 const soon=new Date(Date.now()+3600000)
 const date=draft.date||(alarm?day(soon):day())
 const time=draft.time||(alarm?(date===day(soon)?soon.toTimeString().slice(0,5):'09:00'):'')
 const checked=alarm||draft.remind
 modal('Дата и время',
 '<div class="dayTools">'+button('day:0','Сегодня','chip')+button('day:1','Завтра','chip')+'</div>'+
 '<label>День<input type="date" id="theDate" value="'+date+'" required min="0001-01-01" max="9999-12-31"></label>'+
 '<label>Время <span>по желанию</span><input type="time" id="theTime" value="'+time+'"></label>'+
 button('noTime','Оставить только дату','link')+
 '<label class="switch">'+icon('bell',21)+'<b>Напомнить</b><input type="checkbox" role="switch" id="alarm" '+(checked?'checked':'')+'></label>'+
 msg(native?'Уведомление придёт в выбранное время, даже если «Листок» закрыт.':'Для уведомления на iPhone нужно подтвердить событие в «Календаре» или «Напоминаниях».')+
 button('applyDate','Сохранить','primary wide')+(draft.date?button('unsetDate','Убрать дату и время','quiet wide'):''))
}
async function applyDate(){
 const date=$('#theDate').value,time=$('#theTime').value,alarm=$('#alarm').checked
 if(!date||!$('#theDate').validity.valid||date.length!==10)return complain('Выберите день.')
 if(alarm&&!time)return complain('Укажите время напоминания.')
 if(time){
  const instant=new Date(date+'T'+time+':00')
  if(day(instant)!==date||instant.toTimeString().slice(0,5)!==time)return complain('Это местное время недоступно. Выберите другое время.')
  if(alarm&&instant.getTime()<=Date.now())return complain('Для напоминания укажите время в будущем.')
 }
 if(alarm&&!filled(draft)&&!$('#alarmName')?.value.trim()){
  if(!$('#alarmName'))$('#theDate').parentElement.insertAdjacentHTML('beforebegin','<label>Название заметки<input id="alarmName" placeholder="О чём напомнить?" maxlength="2000"></label>')
  $('#alarmName').focus()
  return complain('Добавьте название напоминания.')
 }
 if($('#alarmName')?.value.trim())draft.title=$('#alarmName').value.trim()
 if(alarm&&native){
  const before=draft
  try{permission=await Store.send('permission',{request:true})}catch{permission='denied'}
  if(!ready||draft!==before)return
  if(permission!=='granted')return complain('Разрешите «Листку» уведомления в настройках iPhone или отключите «Напомнить», чтобы сохранить только дату.')
 }
 Object.assign(draft,{date,time,remind:native&&alarm})
 saveDraft(true);dismiss();render()
 if(!native&&alarm)externalCalendar()
}
function externalCalendar(){
 if(!draft.time||!draft.date)return dateSheet(true)
 modal('Напоминание на iPhone',
 (Store.protectedMode()?msg('Для конфиденциальности в календарь или напоминание попадут только дата, время и слово «Листок».'):'')+
 '<p class="appointment">'+esc(title(draft))+'<br><b>'+esc(nice(draft.date))+' · '+esc(draft.time)+'</b></p>'+
 msg('Дата сохранена в «Листке». Чтобы получить уведомление, выберите «Напоминания» в меню «Поделиться», задайте дату и время и нажмите «Добавить».')+
 (navigator.share?button('reminderShare',icon('share',20)+'В «Напоминания»','primary wide'):'')+
 msg('Или откройте файл события в календаре, проверьте время оповещения и подтвердите добавление. Изменения в «Листке» туда не переносятся.')+
 button('ics',icon('calendar',20)+'Сохранить событие .ics','light wide')+button('close','Закрыть','quiet wide'))
}
function displayBytes(count){
 const units=['Б','КБ','МБ','ГБ','ТБ','ПБ']
 let i=0
 while(count>=1024&&i<units.length-1){count/=1024;i++}
 return count.toLocaleString('ru-RU',{maximumFractionDigits:i===0?0:1})+' '+units[i]
}
function settings(){
 Store.cancelTransfer();dialogState={}
 const trash=db.notes.filter(n=>n.deleted).length
 modal('Настройки',fontControls()+box(Guard.status()+row('trash','trash','Корзина','<small>'+trash+'</small>'+icon('right',17)))+
 Space.card()+
 sec('Резервная копия')+box(row('export','export','Сохранить копию')+row('import','undo','Восстановить из файла'))+
 msg((Store.protectedMode()?'Копия с вложениями зашифрована. Для восстановления нужен пароль. ':'В копии будут все записи и фото без шифрования. ')+'Сохраните её в «Файлы» перед удалением приложения или сменой телефона.')+
 (!native?box(row('install','phone','Как установить на iPhone'))+msg('Для уведомлений подтвердите событие в календаре или создайте напоминание через меню «Поделиться».'):msg('iPhone хранит 64 ближайших уведомления. Открывайте «Листок», чтобы обновлять очередь.'))+
 '<p class="about">Листок · 3.0</p>')
 Space.refreshEstimate()
}
function showTransfer(title,bytes,total){
 if(!sheet.open)return
 let el=$('#transfer')
 if(!title){el?.remove();return}
 if(!el){
  el=document.createElement('p');el.id='transfer';el.setAttribute('role','status')
  sheet.querySelector('.modalBody').prepend(el)
  el.scrollIntoView({block:'nearest'})
 }
 el.textContent=title+' · '+(total?Math.floor(bytes/total*100)+' %':displayBytes(bytes))
}
async function shareOutput(operation,backup){
 const result=await operation
 if(result==='ready'&&ready&&sheet.open)modal(backup?'Копия готова':'Файл готов',
  msg(backup?'Выберите «Сохранить в Файлы» в меню iPhone.':'Отдельная копия файла не защищена паролем «Листка».')+
  button('shareReady',icon('share',21)+'Сохранить в «Файлы»','primary wide'))
}
function install(){
 modal('На экран «Домой»','<ol><li>Откройте ссылку в Safari на iPhone.</li><li>Нажмите «Поделиться» '+icon('share',18)+', затем «На экран Домой».</li><li>Включите «Открыть как веб-приложение», если есть такой пункт, и нажмите «Добавить».</li></ol>'+msg('Начните записывать с новой иконки. Данные вкладки Safari и приложения могут храниться отдельно. Уже сделали записи? Перенесите их через резервную копию в настройках.')+button('close','Понятно','primary wide'))
}
const confirmBox=(name,question,action,ok)=>modal(name,'<p>'+esc(question)+'</p>'+button(action,ok,'primary red wide')+button('close','Отмена','quiet wide'))
function trashAction(k){
 const n=find(k)
 if(!n?.deleted)return
 modal('Удалённая заметка','<p class="preview">'+esc(plain(n).slice(0,1000))+'</p>'+Photos.preview(n)+Attachments.preview(n)+Voice.preview(n)+button('undelete:'+k,'Восстановить','primary wide')+button('purge:'+k,'Удалить навсегда','quiet danger wide'))
 Photos.mount()
}
function confirmImport(restored,imported,archive=null){
 MediaBank.checkArchive(restored,archive)
 if(!imported&&Listok.needsProtection(restored))return complain('Копия с документами и голосовыми записями должна быть зашифрована.')
 dialogState={restored,imported,archive}
 const info=Store.protectedMode()?'Останется текущий пароль «Листка».':imported?'Для входа понадобится пароль копии.':''
 confirmBox('Восстановить копию?','В файле '+amount(restored.notes.filter(n=>!n.deleted).length)+'. Нынешние папки, заметки и корзина будут заменены. Сначала сохраните их копию. '+info,'replace','Заменить текущие записи')
}
async function importing(file){
 const before=db
 $('#restore').value=''
 if(!file||!ready)return
 try{
  const {obj,archive}=await MediaBank.header(file)
  if(!ready||Guard.busy()||db!==before||!sheet.open||!$('[data-action="import"]'))return
  if(Vault.encrypted(obj)){
   Vault.check(obj)
   dialogState={backup:obj,archive}
   return modal('Копия зашифрована',msg('Введите пароль «Листка», который действовал при сохранении копии.')+
    '<label>Пароль копии<input id="password" type="password" maxlength="256" autocomplete="off"></label>'+
    button('secure:backup','Открыть копию','primary wide'))
  }
  if(obj?.format!==undefined)throw Error('Неизвестный формат копии.')
  confirmImport(Listok.validate(obj),null,archive)
 }catch(e){if(ready)complain(e instanceof SyntaxError?'Не удалось прочитать файл JSON.':e.message||'Не удалось открыть файл.')}
}

async function action(str){
 const [a,k]=str.split(':')
 if(a.startsWith('storage'))return Space.action(a,k)
 if(draft&&(Voice.busy()||Attachments.busy()||Photos.busy())&&!['done','lock','addItem','toggle','removeItem','pin'].includes(a)){
  return toast(Voice.busy()?'Сначала завершите запись.':'Подождите, пока загрузятся вложения.')
 }
 switch(a){
  case 'fileAdd':return Attachments.pick()
  case 'fileMenu':return Attachments.menu(k)
  case 'fileAsk':return Attachments.ask(k)
  case 'fileRemove':return Attachments.remove(k)
  case 'fileExport':return shareOutput(Attachments.exportFile(k),false)
  case 'shareReady':return Store.finishShare()
  case 'tab':return go(k)
  case 'sort':return modal('Порядок заметок',box([['updated','Сначала недавние'],['title','По алфавиту'],['date','По назначенной дате']].map(([key,label])=>row('order:'+key,key==='date'?'calendar':key==='updated'?'clock':'type',label,sort===key?icon('check'):'')).join('')))
  case 'order':sort=k;dismiss();render();return
  case 'clear':query='';return render()
  case 'settings':return settings()
  case 'install':return install()
  case 'smaller':case 'larger':return changeFont(db.fontSize+(a==='larger'?1:-1))
  case 'font':return modal('Размер текста',fontControls()+button('close','Готово','primary wide'))
  case 'protect':return Guard.protect()
  case 'newPass':case 'unprotect':case 'bioSetup':return Guard.request(a)
  case 'secure':return Guard.secure(k)
  case 'lock':return Guard.lock()
  case 'close':return dismiss()
  case 'import':$('#restore').value='';$('#restore').click();return
  case 'export':return shareOutput(Store.backup(db),true)
  case 'replace':return Guard.secure('replace')
  case 'folder':return go('folders',k)
  case 'up':return go('folders',folder(current)?.parent||'')
  case 'folderMenu':return modal('Действия с папкой',box(row('addFolder','folderPlus','Новая подпапка')+row('editFolder','note','Изменить или переместить')+row('deleteFolder','trash','Удалить папку','','danger')))
  case 'addFolder':return folderSheet()
  case 'editFolder':return folderSheet(true)
  case 'color':dialogState.color=Number(k);sheet.querySelectorAll('.swatch').forEach((el,i)=>el.setAttribute('aria-pressed',String(i===+k)));return
  case 'saveFolder':return saveFolder()
  case 'deleteFolder':return confirmBox('Удалить папку?','Все заметки и подпапки переместятся на уровень выше.','dropFolder','Удалить папку')
  case 'dropFolder':{
   const up=folder(current)?.parent||''
   Listok.removeFolder(db,current);persist();return go('folders',up)
  }
  case 'chooseFolder':return chooseFolder()
  case 'useFolder':draft.folder=$('#choose').value;saveDraft();dismiss();return render()
  case 'prev':case 'next':{
   const d=dateOf(picked);d.setDate(1);d.setMonth(d.getMonth()+(a==='prev'?-1:1))
   if(d.getFullYear()<1||d.getFullYear()>9999)return
   picked=day(d);return render(window.scrollY)
  }
  case 'pick':case 'today':picked=k||day();return render(window.scrollY)
  case 'new':case 'body':case 'newList':case 'newDate':case 'newFolderNote':return start('',a)
  case 'edit':return start(k)
  case 'done':return done()
  case 'actions':return modal('Действия с заметкой',box(row('chooseFolder','folder','Переместить в папку')+row('setDate','calendar','Дата и время')+row('font','type','Размер шрифта')+(plain(draft).trim()?row('share','share',navigator.share||native?'Поделиться текстом':'Скопировать текст'):'')+(Store.protectedMode()?row('lock','lock','Заблокировать'):'')+row('delete','trash','В корзину','','danger')))
  case 'pin':{
   draft.pinned=!draft.pinned;saveDraft()
   const pin=$('[data-action="pin"]')
   pin.classList.toggle('pinOn',draft.pinned);pin.innerHTML=icon('pin',23,draft.pinned)
   pin.setAttribute('aria-pressed',String(draft.pinned));pin.setAttribute('aria-label',draft.pinned?'Открепить':'Закрепить')
   return toast(draft.pinned?'Заметка закреплена':'Заметка откреплена')
  }
  case 'toggle':draft.checks[k].done=!draft.checks[k].done;return updateChecks()
  case 'addItem':return addCheck()
  case 'removeItem':draft.checks.splice(+k,1);return updateChecks()
  case 'setDate':case 'alarm':return dateSheet(a==='alarm')
  case 'day':$('#theDate').value=offset(day(),+k);return
  case 'noTime':$('#theTime').value='';$('#alarm').checked=false;return
  case 'applyDate':return applyDate()
  case 'unsetDate':Object.assign(draft,{date:'',time:'',remind:false});saveDraft(true);dismiss();return render()
  case 'toCalendar':return externalCalendar()
  case 'ics':{
   if(!filled(draft))return complain('Добавьте текст заметки перед экспортом.')
   const event=Listok.ics(Store.protectedMode()?{...draft,title:'Листок',body:'',checks:[]}:{...draft,title:title(draft)})
   return Store.file(new Blob([event],{type:'text/calendar'}),'Листок-'+draft.date+'.ics')
  }
  case 'share':case 'reminderShare':{
   if(!filled(draft))return complain('Впишите текст заметки.')
   const text=a==='share'?plain(draft):(Store.protectedMode()?'Листок':title(draft))+' · '+nice(draft.date,{day:'numeric',month:'long',year:'numeric'})+' в '+draft.time
   const before=draft,result=await Store.share(text);if(!ready||draft!==before)return;dismiss();if(result==='copied')toast('Текст скопирован');return
  }
  case 'delete':
   if(!find(draft.id))return done()
   draft.deleted=Date.now();persist(true);draft=null;dismiss();render();toast('Заметка в корзине');return
  case 'trash':return go('trash')
  case 'restoreNote':return trashAction(k)
  case 'undelete':find(k).deleted=0;find(k).updated=Date.now();persist(true);dismiss();render();toast('Заметка восстановлена');return
  case 'purge':return confirmBox('Удалить навсегда?','Эту заметку будет невозможно восстановить из корзины.','destroy:'+k,'Удалить навсегда')
  case 'destroy':db.notes=db.notes.filter(n=>n.id!==k||!n.deleted);persist();dismiss();render();return
 }
}
document.addEventListener('click',e=>{
 const target=e.target.closest('button[data-action]')
 if(!target||target.disabled||Guard.busy())return
 if(!ready){
  if(['unlock','bioUnlock'].includes(target.dataset.action))Guard.enter(target.dataset.action==='bioUnlock')
  return
 }
 action(target.dataset.action).catch(err=>{
  if(ready&&err.name!=='AbortError')complain(/^[А-ЯЁ]/.test(err.message)?err.message:'Не удалось выполнить действие. Проверьте свободное место и повторите попытку.')
 })
})
document.addEventListener('input',e=>{
 if(!ready||Guard.busy())return
 const node=e.target
 if(node.id==='storageQuery')return Space.search(node.value)
 if(node.id==='fontSize')return changeFont(+node.value)
 if(node.id==='query'){
  query=node.value;$('#results').innerHTML=results();Photos.mount();return
 }
 if(!draft||node.tagName!=='TEXTAREA')return
 if(node.hasAttribute('data-item'))draft.checks[+node.dataset.item].text=node.value
 else draft[node.id]=node.value
 resize(node);saveDraft()
})
document.addEventListener('keydown',e=>{
 if(e.isComposing||Guard.busy())return
 if(e.key==='Enter'&&e.target.type==='password'){
  e.preventDefault()
  if(!ready)return Guard.enter(false)
  const fields=[...sheet.querySelectorAll('input[type=password]')]
  const next=fields[fields.indexOf(e.target)+1]
  return next?next.focus():sheet.querySelector('[data-action^="secure:"]')?.click()
 }
 if(!ready)return
 if(e.key==='Escape'&&!sheet.open&&draft&&!$('#photoViewer[open]')){e.preventDefault();done()}
 if(e.key!=='Enter'||e.shiftKey)return
 const node=e.target
 if(node.id==='name'){e.preventDefault();saveFolder()}
 if(node.id==='title'){e.preventDefault();$('#body').focus()}
 if(node.hasAttribute('data-item')){e.preventDefault();addCheck(+node.dataset.item+1)}
})
$('#restore').addEventListener('change',e=>importing(e.target.files[0]))
sheet.addEventListener('click',e=>{if(!Guard.busy()&&e.target===sheet){const r=sheet.getBoundingClientRect();if(e.clientY<r.top||e.clientX<r.left||e.clientX>r.right)dismiss()}})
sheet.addEventListener('change',e=>{
 if(e.target.id==='alarm'&&e.target.checked&&!$('#theTime').value){
  const soon=new Date(Date.now()+3600000)
  if($('#theDate').value===day()){$('#theDate').value=day(soon);$('#theTime').value=soon.toTimeString().slice(0,5)}
  else $('#theTime').value='09:00'
 }
})
function mediaChanged(){
 if(!draft||!ready)return
 // Removing the final attachment of an otherwise empty note must also be
 // durable if the user locks the app without tapping Done.
 if(!filled(draft)&&find(draft.id)){
  db.notes=db.notes.filter(n=>n!==draft)
  original=null
  persist(true)
  return
 }
 saveDraft()
}
const mediaHooks={getDraft:()=>draft,getDB:()=>db,changed:mediaChanged,toast,ensure:Attachments.ensure}
Photos.bind({...mediaHooks,toolbar:true,canAdd:()=>!Voice.busy()&&!Attachments.busy()&&!Guard.busy()})
Voice.bind({...mediaHooks,canRecord:()=>ready&&!!draft&&!Guard.busy()&&!Photos.busy()&&!Attachments.busy()&&!document.hidden})
Attachments.bind()
Store.progressTo(showTransfer)
Guard.bind()
window.openListokNote=key=>{
 if(!key)return
 if(!ready||Guard.busy()||Photos.busy()||Attachments.busy()||Voice.busy()){arrived=key;return}
 if(draft)done()
 const n=find(key);if(!n||n.deleted)return
 go('home');start(key)
}
function finishBoot(){
 ready=true
 render()
 Guard.touch()
 if(Store.recovery())failure('Часть записей пока не сохранена. Сохраните копию перед выходом.')
 schedule()
 if(arrived)setTimeout(()=>{if(ready&&!Guard.busy()){const key=arrived;arrived='';window.openListokNote(key)}},0)
}
async function boot(){
 if(!native&&'serviceWorker' in navigator&&location.protocol!=='file:'){
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{})
 }
 try{
  db=await Store.read()
  if(!db)Guard.screen()
  else finishBoot()
 }catch{
  main.innerHTML='<div class="page"><h2>Записи не открылись</h2><p>Проверьте доступ к памяти и перезапустите приложение. Данные не перезаписаны.</p></div>'
  return
 }
 if(native){
  try{const key=await Store.send('ready');window.openListokNote(key)}catch{}
 }
}
boot()
