'use strict'
// Count content bytes once: text is UTF-8, media sizes describe the saved files.
// Items in Trash are grouped by note, so the amount reclaimed matches the action.
const Space=(()=>{
 const utf8=new TextEncoder()
 const labels={all:'Все',files:'Файлы',photos:'Фото',voices:'Голос',notes:'Текст',trash:'Корзина'}
 const glyphs={files:'document',photos:'image',voices:'wave',notes:'notes',trash:'trash'}
 const types=Object.keys(labels).slice(1)
 const textSize=n=>utf8.encode([n.title,n.body,...n.checks.map(c=>c.text)].filter(Boolean).join('\n')).length
 const state=()=>dialogState.space
 const clock=sec=>Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')
 function summary(){
  const totals={all:0,files:0,photos:0,voices:0,notes:0,trash:0},rows=[]
  function append(n,type,index,name,bytes){
   rows.push({id:n.id,type,index,name,bytes})
   totals[type]+=bytes
   totals.all+=bytes
  }
  for(const n of db.notes){
   const text=textSize(n)
   if(n.deleted){append(n,'trash',-1,title(n),text+Listok.noteSize(n));continue}
   n.files.forEach((f,i)=>append(n,'files',i,f.name,Listok.itemBytes(f)))
   n.photos.forEach((p,i)=>append(n,'photos',i,'Фото '+(i+1),Listok.itemBytes(p)))
   n.voices.forEach((v,i)=>append(n,'voices',i,'Голосовое '+(i+1)+' · '+clock(v.seconds),Listok.itemBytes(v)))
   if(text)append(n,'notes',-1,title(n),text)
  }
  rows.sort((a,b)=>b.bytes-a.bytes)
  return {rows,totals}
 }
 function card(){
  const {totals:t}=summary()
  return button('storage',
   '<span class="spaceLine"><b>Память заметок</b><strong>'+displayBytes(t.all)+'</strong>'+icon('right',18)+'</span>'+
   '<span class="capacity" role="meter" aria-label="Занято заметками" aria-valuetext="'+displayBytes(t.all)+'" aria-valuemin="0" aria-valuemax="'+Math.max(1,t.all)+'" aria-valuenow="'+t.all+'"><i></i></span>'+
   '<span class="spaceFree"></span>'+
   (t.trash?'<span class="trashBytes">В корзине · '+displayBytes(t.trash)+'</span>':'')+
   '<span class="manageLink">Управлять памятью</span>','spaceCard')
 }
 function refreshEstimate(){
  const el=$('#sheet .spaceFree')
  if(!el)return
  const meter=$('#sheet .capacity')
  Store.freeSpace().then(bytes=>{
   if(!el.isConnected)return
   if(Number.isFinite(bytes)){
    el.textContent=(native?'На устройстве свободно ≈ ':'Доступно приложению ≈ ')+displayBytes(bytes)
    if(meter){
     const used=Number(meter.getAttribute('aria-valuenow')),total=Math.max(used+bytes,1)
     meter.setAttribute('aria-valuemax',total)
     meter.setAttribute('aria-valuetext','Занято '+displayBytes(used)+', доступно примерно '+displayBytes(bytes))
     if(used)meter.firstElementChild.style.width='max(3px,'+(used/total*100)+'%)'
    }
   }else{
    el.textContent='Оценка свободного места недоступна'
    if(meter){
     meter.removeAttribute('role')
     meter.innerHTML=composition(summary().totals)
    }
   }
  })
 }
 function composition(t){
  return types.filter(type=>t[type]).map(type=>'<i class="kind-'+type+'" style="flex:'+t[type]+' 1 0"></i>').join('')
 }
 function header(back){
  sheet.querySelector('header').insertAdjacentHTML('afterbegin',iBtn(back,'back','Назад','spaceBack'))
  Photos.mount()
 }
 function legend(s){
  const t=s.totals
  return '<div class="spaceSummary"><div class="spaceLine"><b>Всего занято</b><strong>'+displayBytes(t.all)+'</strong></div>'+
   '<div class="composition" aria-hidden="true">'+composition(t)+'</div><div class="spaceFree"></div>'+
   '<div class="spaceFilters">'+Object.keys(labels).map(type=>button('storageFilter:'+type,
    '<span><i></i>'+labels[type]+'</span><b>'+displayBytes(t[type])+'</b>',
    'kind-'+type,'','aria-pressed="'+(s.filter===type)+'"')).join('')+'</div></div>'
 }
 function present(s,restore=false){
  Store.cancelTransfer()
  Object.assign(s,summary())
  s.selected=null
  dialogState={space:s}
  modal('Память заметок',legend(s)+
   '<div class="search spaceSearch">'+icon('search',20)+'<input type="search" id="storageQuery" aria-label="Поиск по вложениям и заметкам" autocomplete="off" placeholder="Файл или заметка" value="'+esc(s.query)+'"></div>'+
   '<section id="storageList"></section>'+
   msg('Учтены текст и вложения без служебных данных. Корзина занимает место до окончательного удаления.'+
    (native?'':' Оценка браузера может превышать свободное место на устройстве.')))
  header('settings')
  refreshEstimate()
  results()
  if(restore)sheet.scrollTop=s.scroll||0
 }
 function rowFor(s,index,n){
  const {name,bytes,type,index:i}=s.rows[index]
  const thumb=type==='photos'?Photos.preview({photos:[n.photos[i]]}):icon(glyphs[type],21)
  const desc=type==='trash'?'В корзине · '+when(day(new Date(n.deleted))):
    type==='notes'?'Текст · '+(folder(n.folder)?.name||when(day(new Date(n.updated)))):title(n)
  return button('storageItem:'+index,'<span class="spaceIcon">'+thumb+'</span>'+
   '<span class="spaceName"><b>'+esc(name)+'</b><small>'+esc(desc)+'</small></span>'+
   '<span class="spaceBytes">'+displayBytes(bytes)+'</span>'+icon('right',15),
   'spaceEntry kind-'+type)
 }
 function results(){
  const s=state(),area=$('#storageList')
  if(!s||!area)return
  const byId=new Map(db.notes.map(n=>[n.id,n]))
  const normalize=x=>x.toLocaleLowerCase('ru').replaceAll('ё','е')
  const query=normalize(s.query.trim())
  const found=[]
  s.rows.forEach((row,index)=>{
   const n=byId.get(row.id)
   if(!n||(s.filter!=='all'&&s.filter!==row.type))return
   if(query&&!normalize(row.name+' '+title(n)+' '+(folder(n.folder)?.name||'')).includes(query))return
   found.push(index)
  })
  if(s.ascending)found.reverse()
  area.innerHTML=found.length?
   '<div class="spaceOrder"><b>'+labels[s.filter]+' · '+found.length+'</b>'+
   button('storageOrder',icon('sort',18)+(s.ascending?'Сначала маленькие':'Сначала большие'),'link')+'</div>'+
   '<div class="spaceRows">'+found.slice(0,s.count).map(i=>rowFor(s,i,byId.get(s.rows[i].id))).join('')+'</div>'+
   (found.length>s.count?button('storageMore','Показать ещё','light wide'):''):
   '<p class="spaceBlank">'+(query?'Ничего не найдено':s.filter==='all'?'Пока нет заметок':s.filter==='trash'?'Корзина пуста':'В этом разделе пока пусто')+'</p>'
  Photos.mount()
 }
 function choose(s,index){
  const row=s.rows[index]
  if(!row)return
  const n=find(row.id)
  if(!n)return present(s)
  if(!s.selected)s.scroll=sheet.scrollTop
  s.selected=row
  const trash=row.type==='trash',note=row.type==='notes'
  let preview='<span class="spaceIcon">'+icon(glyphs[row.type],30)+'</span>'
  if(row.type==='photos')preview=Photos.preview({photos:[n.photos[row.index]]})
  modal(({trash:'В корзине',notes:'Текст заметки',photos:'Фотография',voices:'Голосовое сообщение',files:'Документ'})[row.type],
   '<div class="spaceDetail kind-'+row.type+'">'+preview+'<strong>'+esc(row.name)+'</strong><span>'+displayBytes(row.bytes)+'</span></div>'+
   (row.type==='files'?'<div id="storagePreview" hidden></div>':'')+
   (note||trash?'<p class="preview">'+esc(plain(n).slice(0,320))+'</p>':
    '<p class="spaceOwner">В заметке «'+esc(title(n))+'»</p>')+
   (n.folder?msg('Папка · '+folderPath(n.folder)):'')+
   (trash?button('storageRestore',icon('undo',20)+'Восстановить заметку','primary wide'):
    button('storageOpen',icon('notes',20)+(row.type==='photos'?'Открыть фото в заметке':'Перейти к заметке'),'primary wide'))+
   (row.type==='files'&&n.files[row.index]?.ref?
    button('storageExport',icon('export',20)+'Сохранить копию файла','light wide')+
    msg('Отдельная копия файла не защищена паролем «Листка».'):'')+
   button('storageRemove',icon('trash',19)+(note?'Заметку в корзину':trash?'Удалить навсегда':'Удалить вложение'),'quiet wide danger'))
  header('storageList')
  if(row.type==='files')Store.previewDocument(n.files[row.index],$('#storagePreview')).catch(()=>{})
 }
 function jump(row){
  const note=find(row.id)
  if(!note||note.deleted)return
  start(row.id)
  const selector={files:'[data-action="fileMenu:'+row.index+'"]',photos:'[data-photo="show"][data-index="'+row.index+'"]',voices:'[data-clip="'+row.index+'"]'}[row.type]
  if(!selector)return
  const target=main.querySelector(selector)
  if(!target)return
  target.scrollIntoView({block:'center'})
  if(row.type==='photos')return target.click()
  target.classList.add('spaceTarget')
  ;(target.querySelector('button')||target).focus({preventScroll:true})
  setTimeout(()=>target.classList.remove('spaceTarget'),3000)
 }
 function without(n,row){
  const copy={...n,updated:Date.now()}
  copy[row.type]=n[row.type].filter((_,i)=>row.index!==i)
  return filled(copy)?copy:null
 }
 function ask(s,restore=false){
  const row=s.selected,n=find(row.id)
  if(!n)return present(s)
  Store.cancelTransfer()
  s.restore=restore
  const trash=row.type==='trash',note=row.type==='notes'
  const title=restore?'Восстановить заметку?':note?'В корзину?':trash?'Удалить навсегда?':'Удалить вложение?'
  const question=restore?'Заметка «'+row.name+'» вернётся в список вместе со всеми вложениями.':
    note?'«'+row.name+'» вместе со всеми вложениями переместится в корзину. Чтобы освободить место, удалите её оттуда.':
    trash?'«'+row.name+'» и все вложения будут удалены без возможности восстановления.':
    'Вложение «'+row.name+'» ('+displayBytes(row.bytes)+') будет удалено без возможности восстановления. '+
    (without(n,row)?'Остальное содержимое заметки сохранится.':'Это единственное содержимое заметки, поэтому она тоже будет удалена.')
  modal(title,'<p>'+esc(question)+'</p>'+
   button('storageConfirm',restore?'Восстановить':note?'В корзину':'Удалить навсегда','primary wide'+(restore?'':' red'))+
   button('storageCancel','Отмена','quiet wide'))
  header('storageCancel')
 }
 async function commit(){
  const s=state(),row=s?.selected
  if(!row)return
  const n=find(row.id)
  if(!n)return present(s)
  const next={...db,notes:db.notes.slice()},index=next.notes.indexOf(n)
  let replacement
  if(row.type==='trash')replacement=s.restore?{...n,deleted:0,updated:Date.now()}:null
  else if(row.type==='notes')replacement={...n,deleted:Date.now()}
  else replacement=without(n,row)
  if(replacement)next.notes[index]=replacement
  else next.notes.splice(index,1)
  await Store.replace(next)
  db=next
  failure('')
  render(window.scrollY)
  schedule()
  present(s,true)
 }
 function search(value){
  const s=state()
  if(!s)return
  s.query=value;s.count=50
  results()
 }
 function action(a,k){
  if(a==='storage')return present({filter:'all',count:50,query:'',ascending:false})
  const s=state()
  if(!s)return
  switch(a){
   case 'storageFilter':
    if(!types.includes(k)&&k!=='all')return
    s.filter=k;s.count=50
    for(const btn of sheet.querySelectorAll('.spaceFilters button'))btn.setAttribute('aria-pressed',String(btn.dataset.action==='storageFilter:'+k))
    return results()
   case 'storageMore':s.count+=50;return results()
   case 'storageOrder':s.ascending=!s.ascending;return results()
   case 'storageList':return present(s,true)
   case 'storageItem':return choose(s,Number(k))
   case 'storageOpen':return jump(s.selected)
   case 'storageExport':return shareOutput(Store.exportDocument(find(s.selected.id).files[s.selected.index]),false)
   case 'storageRestore':return ask(s,true)
   case 'storageRemove':return ask(s)
   case 'storageCancel':return choose(s,s.rows.indexOf(s.selected))
   case 'storageConfirm':return Guard.secure('storage')
  }
 }
 return {card,refreshEstimate,action,search,commit}
})()
