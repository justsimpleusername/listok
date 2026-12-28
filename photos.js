'use strict'

const Photos = (() => {
  const jpeg = src => typeof src === 'string' &&
    (src.length - 23) % 4 === 0 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(src)
  const list = note => note?.photos || []
  const reference = meta => typeof meta?.ref === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(meta.ref) &&
    Number.isSafeInteger(meta.bytes) && meta.bytes >= 5
  const imageIcon = '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3.5 18 5-5 3 3 5-6 4.5 5"/></svg>'
  let app, picker, pickerTimeout, job, viewer, index = 0

  const targets = new Map(), queue = new Set()
  let observer, reads = 0

  async function checkBlob(blob) {
    if (blob instanceof Blob && blob.type === 'image/jpeg' && blob.size >= 5) {
      const header = new Uint8Array(await blob.slice(0,3).arrayBuffer())
      const tail = new Uint8Array(await blob.slice(-2).arrayBuffer())
      if (header[0] === 255 && header[1] === 216 && header[2] === 255 && tail[0] === 255 && tail[1] === 217) return blob
    }
    throw Error('Фотография повреждена или её формат не поддерживается.')
  }

  function picture(src, alt = '') {
    if (reference(src)) return '<img decoding="async" alt="' + alt + '" data-picture="' + src.ref + '">'
    if (jpeg(src)) return '<img loading="lazy" decoding="async" alt="' + alt + '" src="' + src + '">'
    return imageIcon
  }
  function releaseImage(img, item) {
    queue.delete(img)
    item.pending = null
    img.onerror = null
    if (item.url) {
      img.removeAttribute('src')
      URL.revokeObjectURL(item.url)
      item.url = null
    }
  }
  async function load(img,item) {
    const task = item.pending = {}
    const active = () => item.pending === task && img.isConnected && targets.get(img) === item
    function fail() {
      if (!active()) return
      releaseImage(img,item)
      img.alt = 'Не удалось открыть фото'
    }
    try {
      const blob = await Store.mediaBlob(item.meta,'photo')
      if (!active()) return
      if (blob.size !== item.meta.bytes) return fail()
      await checkBlob(blob)
      if (!active()) return
      img.onerror = fail
      img.src = item.url = URL.createObjectURL(blob)
    } catch { fail() }
  }
  function drain() {
    while (reads < 3 && queue.size) {
      const img = queue.values().next().value
      queue.delete(img)
      const item = targets.get(img)
      if (!item || item.pending || !img.isConnected) continue
      reads++
      load(img,item).finally(() => { reads--; drain() })
    }
  }
  function prune() {
    for (const [img,item] of targets) if (!img.isConnected) {
      observer?.unobserve(img)
      releaseImage(img,item)
      targets.delete(img)
    }
  }
  function mount() {
    prune()
    const images = Array.from(document.querySelectorAll('img[data-picture]')).filter(img=>!targets.has(img))
    if (!app || !images.length) return
    if (!observer && globalThis.IntersectionObserver) {
      observer = new IntersectionObserver(entries => {
        for (const {target,isIntersecting} of entries) {
          const item = targets.get(target)
          if (!item) continue
          if (isIntersecting) queue.add(target)
          else releaseImage(target,item)
        }
        drain()
      },{rootMargin:'250px 0px'})
    }
    // Only the random attachment ref goes into the DOM. Keep its key in the notebook.
    const byId = new Map()
    for (const note of [...(app.getDB()?.notes || []),app.getDraft()]) {
      for (const photo of list(note)) if (reference(photo)) byId.set(photo.ref,photo)
    }
    for (const img of images) {
      const meta = byId.get(img.dataset.picture)
      if (!meta) continue
      targets.set(img,{meta})
      if (observer) observer.observe(img)
      else queue.add(img)
    }
    drain()
  }

  function preview(note) {
    const photos = list(note)
    if (!photos.length) return ''
    return '<span class="photoStrip" role="img" aria-label="Фото в заметке — ' + photos.length + '">' +
      photos.slice(0, 3).map(src => '<span>' + picture(src) + '</span>').join('') +
      (photos.length > 3 ? '<span>+' + (photos.length - 3) + '</span>' : '') + '</span>'
  }

  function editor(note) {
    const photos = list(note)
    return '<section class="photoEditor" aria-label="Фотографии">' +
      (photos.length ? '<div class="photoGrid">' + photos.map((src,i) =>
        '<button type="button" data-photo="show" data-index="' + i + '" aria-label="Открыть фото ' +
        (i + 1) + ' из ' + photos.length + '">' + picture(src) + '</button>').join('') + '</div>' : '') +
      '<input id="photoFiles" hidden type="file" accept="image/*" multiple>' +
      (app?.toolbar ? '' : addButton()) + '</section>'
  }

  function addButton() {
    return '<button aria-label="Добавить фото" class="link photoAdd" type="button" data-photo="add"' +
      (job ? ' disabled' : '') + '>' + imageIcon +
      '<span role="status">' + (job ? 'Ждите…' : 'Фото') + '</span></button>'
  }

  function refresh() {
    const note = app.getDraft()
    if (note) {
      const area = document.querySelector('.photoEditor')
      if (area) area.outerHTML = editor(note)
      const action = document.querySelector('.mediaTools .photoAdd')
      if (action) action.outerHTML = addButton()
      mount()
    }
  }

  // Decode one file at a time. Only the new JPEG, without the original metadata, is saved.
  async function convert(file, signal) {
    if (!/^image\/(jpeg|png|gif|webp|heic|heif|avif|bmp|tiff)$/i.test(file.type)) return null
    const image = new Image(), canvas = document.createElement('canvas')
    const url = URL.createObjectURL(file)
    let timer
    const release = () => {
      image.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
    signal.addEventListener('abort', release, {once:true})
    try {
      image.src = url
      await Promise.race([image.decode(), new Promise((_,reject) => {timer = setTimeout(reject, 15000)})])
      if (signal.aborted) return null
      const longest = Math.max(image.naturalWidth, image.naturalHeight)
      if (!longest) return null
      const ctx = canvas.getContext('2d')
      const scale = Math.min(1,1600 / longest)
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',.86))
      return await checkBlob(blob)
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', release)
      release()
      canvas.width = canvas.height = 0
    }
  }

  function finishPicking() {
    clearTimeout(pickerTimeout)
    picker = null
  }

  async function attach(input) {
    const files = Array.from(input.files)
    input.value = ''
    finishPicking()
    const note = app.getDraft()
    if (!note || !files.length || job || (app.canAdd && !app.canAdd())) return
    const work = job = new AbortController()
    const active = () => job === work && !work.signal.aborted && app.getDraft() === note
    let message = ''
    refresh()
    try {
      for (const file of files) {
        const blob = await convert(file, work.signal).catch(() => null)
        if (!active()) return
        if (!blob) {
          message = 'Не все фото удалось открыть. Попробуйте JPEG или PNG.'
          continue
        }
        const photo = await Store.addMedia('photo',blob,{},active)
        if (!active()) return
        if (!reference(photo) || photo.bytes !== blob.size) throw Error('Не удалось сохранить фото.')
        note.photos ||= []
        note.photos.push(photo)
        app.changed()
      }
    } catch (e) {
      message = e.name === 'Error' && e.message ? e.message : 'Не удалось сохранить фото. Проверьте свободное место.'
    } finally {
      if (job === work) {
        job = null
        refresh()
        if (message) app.toast(message)
      }
    }
  }

  function close() {
    if (!viewer) return
    viewer.close()
    viewer.remove()
    prune()
    viewer = null
    document.body.classList.remove('photoOpen')
  }

  function button(action, label, glyph = '') {
    return '<button type="button" data-photo="' + action + '" aria-label="' + label + '">' +
      (glyph ? icon(glyph, 24) : label) + '</button>'
  }

  function show(i, confirm = false) {
    const photos = list(app.getDraft())
    if (!photos[i]) return close()
    if (!viewer) {
      viewer = document.createElement('dialog')
      viewer.id = 'photoViewer'
      viewer.setAttribute('aria-label', 'Просмотр фотографий')
      viewer.addEventListener('cancel', e => { e.preventDefault(); close() })
      viewer.addEventListener('keydown', e => {
        if (e.key === 'Escape') e.stopPropagation()
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          const action = e.key === 'ArrowLeft' ? 'prev' : 'next'
          viewer.querySelector('[data-photo="' + action + '"]')?.click()
        }
      })
      document.body.append(viewer)
      document.body.classList.add('photoOpen')
    }
    index = i
    viewer.innerHTML = '<div class="photoBar">' + button('close', 'Закрыть', 'x') +
      '<span role="status">' + (i + 1) + ' из ' + photos.length + '</span>' +
      button('ask', 'Удалить фото', 'trash') + '</div>' +
      '<div class="photoStage">' + picture(photos[i],'Фото ' + (i + 1)) + '</div>' +
      (confirm ? '<div class="photoConfirm"><p>Удалить фото из заметки?</p>' + button('cancel', 'Отмена') +
        button('remove', 'Удалить') + '</div>' :
        '<div class="photoBar">' + (photos.length > 1 ? button('prev', 'Предыдущее фото', 'back') : '') +
        button('zoom', 'Увеличить') + (photos.length > 1 ? button('next', 'Следующее фото', 'right') : '') + '</div>')
    if (!viewer.open) viewer.showModal()
    mount()
    viewer.querySelector(confirm ? '[data-photo="cancel"]' : '[data-photo="close"]').focus()
  }

  function click(e) {
    const target = e.target.closest('button[data-photo]')
    if (!target || !app.getDraft()) return
    const photos = list(app.getDraft())
    switch (target.dataset.photo) {
      case 'add':
        if (job || (app.canAdd && !app.canAdd())) return
        finishPicking()
        picker = document.getElementById('photoFiles')
        pickerTimeout = setTimeout(finishPicking, 60000)
        picker.click()
        break
      case 'show': show(Number(target.dataset.index)); break
      case 'close': close(); break
      case 'prev': show((index + photos.length - 1) % photos.length); break
      case 'next': show((index + 1) % photos.length); break
      case 'ask': show(index, true); break
      case 'cancel': show(index); break
      case 'remove':
        photos.splice(index, 1)
        close()
        refresh()
        app.changed()
        document.querySelector('.photoAdd')?.focus()
        break
      case 'zoom': {
        const stage = viewer.querySelector('.photoStage')
        const enlarged = stage.classList.toggle('enlarged')
        target.textContent = enlarged ? 'Уменьшить' : 'Увеличить'
        target.setAttribute('aria-label', target.textContent)
        stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2
        stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2
      }
    }
  }

  function bind(options) {
    if (app) return
    app = options
    document.addEventListener('click', click)
    document.addEventListener('change', e => {
      if (e.target.id === 'photoFiles') attach(e.target)
    })
    document.addEventListener('cancel', e => { if (picker === e.target) finishPicking() }, true)
    // Older WebKit versions don't always deliver a file input cancel event.
    function resumed() {
      const pending = picker
      if (pending && !document.hidden) {
        setTimeout(() => { if (picker === pending) finishPicking() }, 1000)
      }
    }
    window.addEventListener('focus', resumed)
    document.addEventListener('visibilitychange', resumed)
    document.addEventListener('pointerdown', finishPicking, true)
  }

  function reset() {
    job?.abort()
    job = null
    if (picker) picker.value = ''
    finishPicking()
    close()
    observer?.disconnect()
    observer = null
    for (const [img,item] of targets) releaseImage(img,item)
    targets.clear()
    queue.clear()
    document.querySelectorAll('.photoEditor, .photoStrip').forEach(el => el.remove())
  }

  return {editor, preview, bind, reset, mount, checkBlob, button:addButton, busy: () => !!(picker || job)}
})()
