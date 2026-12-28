;(function (root) {
  'use strict'

  function id() {
    if (root.crypto?.randomUUID) return root.crypto.randomUUID()
    const bytes = root.crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 15) | 64
    bytes[8] = (bytes[8] & 63) | 128
    return Array.from(bytes, (b,i) => ([4,6,8,10].includes(i) ? '-' : '') + b.toString(16).padStart(2,'0')).join('')
  }

  const pad = x => String(x).padStart(2,'0')
  function day(d = new Date()) {
    return String(d.getFullYear()).padStart(4,'0') + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate())
  }

  function empty() {
    return {version:1, folders:[], notes:[], large:false, fontSize:17}
  }

  function note(folder = '', date = '') {
    const now = Date.now()
    return {id:id(), title:'', body:'', folder, date, time:'', remind:false, pinned:false,
      created:now, updated:now, deleted:0, checks:[], photos:[], files:[], voices:[]}
  }

  function validDay(date) {
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date.startsWith('0000')) return false
    const utc = new Date(date + 'T00:00:00Z')
    return Number.isFinite(+utc) && utc.toISOString().slice(0,10) === date
  }

  const validTime = t => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)
  const validId = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x) &&
    !Object.prototype.hasOwnProperty.call(Object.prototype,x)
  const object = x => x && typeof x === 'object' && !Array.isArray(x)
  const flag = x => typeof x === 'boolean'
  const text = (x,size) => typeof x === 'string' && x.length <= size
  const stamp = x => Number.isSafeInteger(x) && x >= 0 && x <= 253402300799999
  function assert(ok,error) {
    if (!ok) throw new Error(error)
  }

  function encodedBytes(data) {
    return data.length * .75 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
  }
  function itemBytes(item) {
    if (item?.ref) return item.bytes
    return encodedBytes(typeof item === 'string' ? item.slice(23) : item.data)
  }
  const needsProtection = db => db.notes.some(n => n.files?.length || n.voices?.length)
  function noteSize(n) {
    return ['photos','files','voices'].reduce((sum,group)=>
      sum+(n[group]||[]).reduce((s,item)=>s+itemBytes(item),0),0)
  }
  const mediaSize = db => db.notes.reduce((s,n)=>s+noteSize(n),0)

  // Construct a clean document before any imported content can replace the diary.
  function validate(db, protectedData=false) {
    assert(object(db) && Array.isArray(db.folders) && Array.isArray(db.notes), 'Выбери резервную копию «Листка».')
    assert(db.version === 1, 'Эта версия резервной копии не поддерживается.')
    assert(flag(db.large), 'В копии повреждены настройки шрифта.')
    assert(db.folders.length <= 10000 && db.notes.length <= 50000, 'Слишком много папок или заметок для одной копии.')
    const ids = new Set()
    function register(key) {
      assert(validId(key) && !ids.has(key), 'В копии повторяется или повреждён номер папки или заметки.')
      ids.add(key)
    }
    const parents = new Map()
    const folders = db.folders.map(f => {
      assert(object(f) && text(f.name,200) && f.name.trim() && typeof f.parent === 'string' &&
        Number.isInteger(f.color) && f.color >= 0 && f.color < 6, 'Не удалось прочитать папку из копии.')
      register(f.id)
      parents.set(f.id,f.parent)
      return {id:f.id, name:f.name.trim(), parent:f.parent, color:f.color}
    })

    // Validate the entire graph, including disconnected cycles, without recursion.
    const rooted = new Set([''])
    for (const key of parents.keys()) {
      const seen = new Set()
      let p = key
      while (!rooted.has(p)) {
        assert(parents.has(p), 'В копии отсутствует родительская папка.')
        assert(!seen.has(p), 'В копии папка вложена сама в себя.')
        seen.add(p)
        p = parents.get(p)
      }
      for (const visited of seen) rooted.add(visited)
    }

    const fontSize = db.fontSize === undefined ? (db.large ? 20 : 17) : db.fontSize
    assert(Number.isInteger(fontSize) && fontSize >= 16 && fontSize <= 26, 'В копии повреждён размер шрифта.')
    const refs = new Set()
    function ref(item,error) {
      assert(object(item) && typeof item.ref==='string' &&
        /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(item.ref) && !refs.has(item.ref) &&
        Number.isSafeInteger(item.bytes) && item.bytes>0, error)
      refs.add(item.ref)
      const result = {ref:item.ref,bytes:item.bytes}
      if (protectedData) {
        assert(typeof item.k==='string' && /^[A-Za-z0-9+/]{43}=$/.test(item.k),error)
        result.k = item.k
      } else assert(item.k===undefined,error)
      return result
    }
    const notes = db.notes.map((n,i) => {
      const error = 'Не удалось прочитать заметку № ' + (i+1) + '.'
      assert(object(n) && text(n.title,2000) && text(n.body,1000000) &&
        flag(n.pinned) && flag(n.remind) && stamp(n.created) && stamp(n.updated) && stamp(n.deleted), error)
      register(n.id)
      assert(rooted.has(n.folder), 'Для заметки № ' + (i+1) + ' нет папки в копии.')
      assert(text(n.date,10) && text(n.time,5) && (!n.date || validDay(n.date)) &&
        (!n.time || (n.date && validTime(n.time))) && (!n.remind || n.time),
        'Проверь дату и время заметки № ' + (i+1) + '.')
      assert(Array.isArray(n.checks) && n.checks.length <= 2000, error)
      const checks = n.checks.map(item => {
        assert(object(item) && text(item.text,10000) && flag(item.done), error)
        return {text:item.text,done:item.done}
      })
      const sources = n.photos === undefined ? [] : n.photos
      assert(Array.isArray(sources), error)
      const photos = sources.map(src => {
        if (object(src)) return ref(src,error)
        assert(text(src,921600) && (src.length - 23) % 4 === 0 &&
          /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(src), error)
        return src
      })
      const documents = n.files === undefined ? [] : n.files
      const recordings = n.voices === undefined ? [] : n.voices
      assert(Array.isArray(documents) && Array.isArray(recordings), error)
      const files = documents.map(f => {
        if (!f?.ref) return FileTypes.validate(f)
        assert(protectedData && FileTypes.name(f.name)===f.name,error)
        return {...ref(f,error),name:f.name}
      })
      const voices = recordings.map(v => {
        const {mime,seconds} = Voice.validate(v)
        if (!v.ref) return {mime,seconds,data:v.data}
        assert(protectedData,error)
        return {...ref(v,error),mime,seconds}
      })
      return {id:n.id, title:n.title, body:n.body, folder:n.folder, date:n.date, time:n.time,
        remind:n.remind, pinned:n.pinned, created:n.created, updated:n.updated, deleted:n.deleted, checks, photos, files, voices}
    })
    return {version:1,folders,notes,large:fontSize>=20,fontSize}
  }

  function path(db,key) {
    const items = new Map(db.folders.map(f => [f.id,f]))
    const result = []
    while (key && items.has(key)) {
      const f = items.get(key)
      result.push(f)
      items.delete(key)
      key = f.parent
    }
    return result.reverse()
  }

  function descendants(db,key) {
    const groups = new Map()
    for (const f of db.folders) {
      if (!groups.has(f.parent)) groups.set(f.parent,[])
      groups.get(f.parent).push(f.id)
    }
    const seen = new Set([key]), queue = [key]
    for (let i=0; i<queue.length; i++) {
      for (const child of groups.get(queue[i]) || []) {
        if (seen.has(child)) continue
        queue.push(child)
        seen.add(child)
      }
    }
    return queue.slice(1)
  }

  function removeFolder(db,key) {
    const index = db.folders.findIndex(f => f.id === key)
    if (!key || index === -1) return false
    const [removed] = db.folders.splice(index,1)
    for (const f of db.folders) if (f.parent === key) f.parent = removed.parent
    for (const n of db.notes) if (n.folder === key) n.folder = removed.parent
    return true
  }

  // Evaluate the UTC offset on the requested calendar date, not the current day.
  function localInstant(n) {
    if (!n.date || !n.time || !validDay(n.date) || !validTime(n.time)) return NaN
    const d = new Date(n.date + 'T' + n.time + ':00')
    if (day(d) !== n.date || pad(d.getHours()) + ':' + pad(d.getMinutes()) !== n.time) return NaN
    return d.getTime()
  }

  const title = n => (n.title || '').trim() || 'Заметка'
  function reminders(db,now = Date.now()) {
    const result = []
    for (const n of db.notes) {
      if (!n.remind || n.deleted) continue
      const at = localInstant(n)
      if (at > now) result.push({id:n.id,title:title(n),at})
    }
    return result.sort((a,b) => a.at-b.at)
  }

  const utcTime = ms => new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
  const escape = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'')
    .replace(/[\\,;]/g,'\\$&').replace(/\r\n?|\n/g,'\\n')

  // RFC 5545 §3.1 limits content lines to 75 UTF-8 bytes including continuation space.
  function fold(line) {
    const lines = []
    let current = '', bytes = 0
    for (const ch of line) {
      const cp = ch.codePointAt(0)
      const length = cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4
      if (bytes + length > 75) {
        lines.push(current)
        current = ' '
        bytes = 1
      }
      current += ch
      bytes += length
    }
    lines.push(current)
    return lines.join('\r\n')
  }

  function ics(n) {
    const start = localInstant(n)
    assert(Number.isFinite(start), 'Укажи существующие дату и время напоминания.')
    assert(validId(n.id), 'Не удалось определить заметку.')
    const summary = escape(title(n))
    const checks = (n.checks || []).map(c => (c.done ? '☑ ' : '☐ ') + c.text).join('\n')
    const description = escape([n.body,checks].filter(Boolean).join('\n\n'))
    return [
      'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Listok//Notes 1.0//RU','CALSCALE:GREGORIAN',
      'BEGIN:VEVENT','UID:' + n.id + '@listok.local','DTSTAMP:' + utcTime(Date.now()),
      'DTSTART:' + utcTime(start),'DURATION:PT15M','TRANSP:TRANSPARENT',
      'SUMMARY:' + summary,'DESCRIPTION:' + description,
      'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:PT0S','DESCRIPTION:' + summary,'END:VALARM',
      'END:VEVENT','END:VCALENDAR',''
    ].map(fold).join('\r\n')
  }

  const api = {id,day,empty,note,validate,needsProtection,noteSize,mediaSize,itemBytes,path,descendants,removeFolder,reminders,ics}
  root.Listok = api
  if (typeof module !== 'undefined') module.exports = api
})(globalThis)
