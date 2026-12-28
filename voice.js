'use strict'

const Voice = (() => {
  const maxSeconds = 600
  const list = note => note?.voices || []
  const failed = 'Не удалось сохранить голосовое сообщение. Попробуйте ещё раз.'
  const formats = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus']
  let app, job, player, confirming = -1

  const invalid = () => { throw Error('Голосовое сообщение повреждено или его формат не поддерживается.') }
  function canonical(type) {
    if (typeof type !== 'string' || type.length > 80) invalid()
    const mime = type.trim().toLowerCase().replace(/;\s*codecs="([^"]+)"$/, ';codecs=$1').replace(/;\s+codecs=/, ';codecs=')
    if (![...formats,'audio/webm','audio/ogg'].includes(mime)) invalid()
    return mime
  }
  function checkHeader(header,mime) {
    const ok = mime.startsWith('audio/mp4') ? header.slice(4,8) === 'ftyp' :
      mime.startsWith('audio/webm') ? header.startsWith('\x1a\x45\xdf\xa3') && header.includes('webm') :
      header.startsWith('OggS') && header.includes('OpusHead')
    if (!ok) invalid()
  }
  async function checkBlob(blob,mime) {
    if (!(blob instanceof Blob) || blob.size < 16 || canonical(blob.type).split(';')[0] !== canonical(mime).split(';')[0]) invalid()
    checkHeader(String.fromCharCode(...new Uint8Array(await blob.slice(0,384).arrayBuffer())),canonical(mime))
    return blob
  }
  function validate(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
    const {seconds, data, ref, bytes} = value
    const mime = canonical(value.mime)
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > maxSeconds) invalid()
    if (ref !== undefined) {
      if (data !== undefined || typeof ref !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ref) ||
          !Number.isSafeInteger(bytes) || bytes < 16) invalid()
      const clean = {ref,bytes,mime,seconds}
      if (value.k !== undefined) {
        if (typeof value.k !== 'string' || !/^[a-zA-Z0-9+/]{43}=$/.test(value.k)) invalid()
        clean.k = value.k
      }
      return clean
    }
    if (typeof data !== 'string' || data.length < 24 || data.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) invalid()
    checkHeader(atob(data.slice(0,512)),mime)
    return {mime,data,seconds}
  }

  const clock = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
  const svg = (path, fill = false) => '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="' +
    (fill ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>'
  const mic = svg('M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3')
  const play = svg('M7 4L20 12 7 20Z', true), pause = svg('M6 4h3v16H6zM15 4h3v16h-3z', true)
  const wave = svg('M2 10v4m4-8v12m4-15v18m4-13v8m4-11v14m4-9v4')
  const disabled = () => job ? ' disabled' : ''
  function button() {
    return '<button type="button" class="link voiceAdd" data-voice="record" aria-label="Записать голосовое сообщение"' +
      disabled() + '>' + mic + 'Голос</button>'
  }
  function preview(note) {
    const messages = list(note)
    return messages.length ? '<span class="voicePreview">' + wave + (messages.length === 1 ? 'Голосовое' : 'Голосовых — ' + messages.length) +
      ' · ' + clock(messages.reduce((total,v) => total + v.seconds, 0)) + '</span>' : ''
  }
  function control(action, text, label = '') {
    return '<button type="button" data-voice="' + action + '"' + (label ? ' aria-label="' + label + '"' : '') + '>' + text + '</button>'
  }
  function recorder() {
    if (!job) return ''
    if (job.phase === 'saving') return '<div class="voiceRecording" role="status">Обрабатываем запись…</div>'
    const active = job.phase === 'recording'
    return '<div class="voiceRecording"><span role="status">' + (active ?
      '<b>Запись</b> <span class="voiceTimer">' + clock(elapsed(job)) + '</span> / 10:00' : 'Доступ к микрофону…') +
      '</span><div>' + (active ? control('save', svg('M6 6h12v12H6z', true) + 'Готово', 'Остановить и сохранить запись') : '') +
      control('cancel', 'Отмена') + '</div></div>'
  }
  function track(voice, i) {
    const row = '<div class="voiceTrack" data-clip="' + i + '">'
    if (confirming === i) return row + '<div class="voiceQuestion"><p>Удалить голосовое сообщение № ' + (i + 1) +
      '?</p>' + control('keep', 'Отмена') + control('delete', 'Удалить') + '</div></div>'
    const playing = player?.voice === voice && !player.audio.paused
    const current = player?.voice === voice ? player.audio.currentTime : 0
    return row + '<button type="button" data-voice="play" aria-label="' + (playing ? 'Пауза' : 'Воспроизвести сообщение') +
      ' № ' + (i + 1) + '"' + disabled() + '>' + (playing ? pause : play) + '</button>' +
      '<div class="voiceSeek"><input type="range" min="0" max="' + voice.seconds + '" step="0.1" value="' + current +
      '" aria-label="Перемотка сообщения № ' + (i + 1) + '"' + disabled() + '><small>' + clock(current) + ' / ' + clock(voice.seconds) + '</small></div>' +
      '<button type="button" data-voice="ask" aria-label="Удалить сообщение № ' + (i + 1) + '"' + disabled() + '>' + icon('trash',19) + '</button></div>'
  }
  function editor(note) {
    return '<section class="voiceEditor" aria-label="Голосовые сообщения">' + recorder() + list(note).map(track).join('') + '</section>'
  }
  function refresh() {
    const note = app.getDraft(), area = document.querySelector('.voiceEditor'), add = document.querySelector('.voiceAdd')
    if (note && area) area.outerHTML = editor(note)
    if (add) add.disabled = !!job
  }

  // The recorder's final dataavailable arrives asynchronously before its stop event.
  const elapsed = work => Math.min(maxSeconds, (performance.now() - work.started) / 1000)
  function release(stream) {
    stream?.getTracks().forEach(track => { track.onended = null; track.stop() })
  }
  function end(work, message = '', redraw = true) {
    if (work !== job) return
    job = null
    clearTimeout(work.deadline)
    clearInterval(work.timer)
    if (work.rec) {
      work.rec.onstop = work.rec.ondataavailable = work.rec.onerror = null
      if (work.rec.state !== 'inactive') try { work.rec.stop() } catch {}
    }
    release(work.stream)
    work.parts.length = 0
    work.resolve()
    if (redraw) refresh()
    if (message) app.toast(message)
  }
  function decode(data) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data)
    // Keep peak memory low on older iPhones when playing long recordings.
    const bytes = new Uint8Array(data.length * .75 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0))
    for (let i=0, offset=0; i<data.length; i+=32768) {
      const part = atob(data.slice(i,i+32768))
      for (let j=0; j<part.length; j++) bytes[offset++] = part.charCodeAt(j)
    }
    return bytes
  }
  async function finish(work) {
    if (work !== job) return
    work.seconds ||= Math.max(1, Math.round(elapsed(work)))
    work.phase = 'saving'
    release(work.stream)
    clearInterval(work.timer)
    clearTimeout(work.deadline)
    refresh()
    try {
      const active = () => work === job && app.getDraft() === work.note
      const mime = canonical(work.mime)
      const blob = await checkBlob(new Blob(work.parts,{type:mime}),mime)
      if (!active()) return
      const clip = await Store.addMedia('voice',blob,{mime,seconds:work.seconds},active)
      if (!active()) return
      work.note.voices ||= []
      work.note.voices.push(validate(clip))
      app.changed()
    } catch (e) { return end(work, e.name === 'Error' ? e.message || failed : failed) }
    finally { end(work) }
  }
  function stop() {
    closePlayer()
    const work = job
    if (!work) return Promise.resolve()
    if (work.phase === 'request') end(work)
    else if (work.phase === 'recording') {
      work.phase = 'saving'
      work.seconds = Math.max(1, Math.round(elapsed(work)))
      clearInterval(work.timer)
      clearTimeout(work.deadline)
      work.deadline = setTimeout(() => end(work, failed), 10000)
      try {
        if (work.rec.state !== 'inactive') work.rec.stop()
        release(work.stream)
        refresh()
      } catch { end(work, failed) }
    }
    return work.done
  }
  function format() {
    if (!globalThis.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return
    if (!MediaRecorder.isTypeSupported) return 'audio/mp4'
    const order = /Apple/.test(navigator.vendor) ? formats : [formats[2], formats[3], ...formats.slice(0,2)]
    return order.find(type => MediaRecorder.isTypeSupported(type))
  }
  async function start() {
    const note = app.getDraft()
    if (!note || job || document.hidden || !app.canRecord() || !app.ensure()) return
    const mimeType = format()
    if (!mimeType) return app.toast('Запись недоступна. Откройте «Листок» через HTTPS в Safari или Chrome.')
    closePlayer()
    confirming = -1
    const work = job = {note, phase:'request', parts:[], mime:mimeType}
    work.done = new Promise(resolve => { work.resolve = resolve })
    refresh()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true, video:false})
      // An OS prompt can resolve after the app has locked, or even after a new recording began.
      if (work !== job || document.hidden || app.getDraft() !== note || !app.canRecord()) {
        release(stream)
        return end(work)
      }
      work.stream = stream
      const rec = work.rec = new MediaRecorder(stream, {mimeType,audioBitsPerSecond:64000})
      rec.ondataavailable = e => {
        if (work !== job || !e.data.size) return
        if (!work.parts.length) work.mime = e.data.type || rec.mimeType || mimeType
        work.parts.push(e.data)
      }
      rec.onerror = () => end(work, 'Запись прервалась. Проверьте доступ к микрофону.')
      rec.onstop = () => finish(work)
      for (const track of stream.getAudioTracks()) track.onended = () => { if (job === work) stop() }
      rec.start(1000)
      work.phase = 'recording'
      work.started = performance.now()
      work.deadline = setTimeout(stop, maxSeconds * 1000)
      work.timer = setInterval(() => {
        const timer = document.querySelector('.voiceTimer')
        if (timer) timer.textContent = clock(elapsed(work))
      }, 250)
      refresh()
      document.querySelector('.voiceRecording')?.scrollIntoView({block:'nearest'})
    } catch (e) {
      end(work, e.name === 'NotAllowedError' ? 'Разрешите «Листку» доступ к микрофону в настройках устройства или сайта.' :
        'Микрофон недоступен. Проверьте, не занят ли он другим приложением.')
    }
  }

  function update(p) {
    if (player !== p) return
    const row = document.querySelector('.voiceTrack[data-clip="' + p.index + '"]')
    if (!row) return
    const btn = row.querySelector('button'), slider = row.querySelector('input')
    const duration = Number.isFinite(p.audio.duration) && p.audio.duration > 0 ? p.audio.duration : p.voice.seconds
    const time = p.seek ?? p.audio.currentTime
    slider.max = duration
    slider.value = time
    slider.setAttribute('aria-valuetext', clock(time) + ' из ' + clock(Math.ceil(duration)))
    row.querySelector('small').textContent = clock(time) + ' / ' + clock(Math.ceil(duration))
    btn.setAttribute('aria-busy',String(!p.ready))
    if (btn.dataset.paused !== String(p.audio.paused)) {
      btn.dataset.paused = String(p.audio.paused)
      btn.innerHTML = p.audio.paused ? play : pause
      btn.setAttribute('aria-label', (p.audio.paused ? 'Воспроизвести сообщение' : 'Пауза') + ' № ' + (p.index + 1))
    }
  }
  function closePlayer(redraw = true) {
    if (!player) return
    const p = player
    player = null
    p.audio.pause()
    p.audio.removeAttribute('src')
    p.audio.load()
    if (p.url) URL.revokeObjectURL(p.url)
    if (redraw) refresh()
  }
  function mediaError(p) {
    if (p !== player) return
    closePlayer()
    app.toast('Не удалось воспроизвести голосовое сообщение на этом устройстве.')
  }
  function playNow(p) {
    p.audio.play().catch(err => {
      if (player !== p || err.name === 'AbortError') return
      // Safari may require a new tap once asynchronous decryption has finished.
      if (err.name === 'NotAllowedError') app.toast('Запись готова. Нажмите на воспроизведение ещё раз.')
      else mediaError(p)
    })
  }
  async function prepare(p) {
    try {
      const voice = validate(p.voice)
      let blob
      if (voice.ref) {
        blob = await Store.mediaBlob(p.voice,'voice')
        if (p !== player) return
        if (blob.size !== voice.bytes) invalid()
        await checkBlob(blob,voice.mime)
      } else {
        const bytes = decode(voice.data)
        blob = new Blob([bytes],{type:voice.mime})
        bytes.fill(0)
      }
      if (p !== player) return
      p.audio.src = p.url = URL.createObjectURL(blob)
      p.ready = true
      if (p.intent) playNow(p)
      update(p)
    } catch { mediaError(p) }
  }
  function load(index) {
    const voice = list(app.getDraft())[index]
    if (player?.voice === voice) return player
    closePlayer()
    const audio = new Audio()
    const p = player = {voice,index,audio}
    audio.ontimeupdate = audio.onpause = audio.onplay = audio.ondurationchange = () => update(p)
    audio.onloadedmetadata = () => {
      if (p !== player) return
      if (p.seek != null) { audio.currentTime = p.seek; p.seek = null }
      update(p)
    }
    audio.onended = () => { if (p === player) closePlayer() }
    audio.onerror = () => mediaError(p)
    audio.preload = 'metadata'
    prepare(p)
    return p
  }
  function click(e) {
    const target = e.target.closest('button[data-voice]')
    if (!target || !app.getDraft()) return
    const action = target.dataset.voice
    if (action === 'record') return start()
    if (action === 'save') return stop()
    if (action === 'cancel' && job) return end(job)
    if (job) return
    const i = Number(target.closest('[data-clip]')?.dataset.clip)
    if (!list(app.getDraft())[i]) return
    if (action === 'play') {
      if (confirming >= 0) { confirming = -1; refresh() }
      const p = load(i)
      if (!p.ready) p.intent = !p.intent
      else if (p.audio.paused) playNow(p)
      else p.audio.pause()
      update(p)
      return
    }
    closePlayer(false)
    if (action === 'delete' && confirming === i) {
      app.getDraft().voices.splice(i,1)
      app.changed()
    }
    confirming = action === 'ask' ? i : -1
    refresh()
    if (confirming >= 0) document.querySelector('[data-voice="keep"]')?.focus()
  }
  function bind(options) {
    if (app) return
    app = options
    document.addEventListener('click', click)
    document.addEventListener('input', e => {
      if (job || !app.getDraft() || !e.target.matches('.voiceSeek input')) return
      const index = Number(e.target.closest('[data-clip]').dataset.clip)
      const p = load(index)
      if (p.audio.readyState) p.audio.currentTime = Number(e.target.value)
      else p.seek = Number(e.target.value)
      update(p)
    })
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
    window.addEventListener('pagehide', stop)
  }
  function reset() {
    if (job) end(job,'',false)
    closePlayer(false)
    confirming = -1
  }
  return Object.freeze({button,editor,preview,bind,validate,checkBlob,stop,reset,busy:() => !!job})
})()
