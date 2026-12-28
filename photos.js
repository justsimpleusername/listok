'use strict'

const Photos = (() => {
  const maxPhoto = 900 * 1024, maxTotal = 18 * 1024 * 1024, maxCount = 64
  const jpeg = src => typeof src === 'string' && src.length <= maxPhoto &&
    (src.length - 23) % 4 === 0 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(src)
  const list = note => note?.photos || []
  const size = note => list(note).reduce((sum, src) => sum + src.length, 0)
  const imageIcon = '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3.5 18 5-5 3 3 5-6 4.5 5"/></svg>'
  let app, picker, pickerTimeout, job, viewer, index = 0

  function thumbnail(src) {
    return jpeg(src) ? '<img loading="lazy" decoding="async" alt="" src="' + src + '">' : imageIcon
  }

  function preview(note) {
    const photos = list(note)
    if (!photos.length) return ''
    return '<span class="photoStrip" role="img" aria-label="Фото в заметке — ' + photos.length + '">' +
      photos.slice(0, 3).map(src => '<span>' + thumbnail(src) + '</span>').join('') +
      (photos.length > 3 ? '<span>+' + (photos.length - 3) + '</span>' : '') + '</span>'
  }

  function editor(note) {
    const photos = list(note)
    return '<section class="photoEditor" aria-label="Фотографии">' +
      (photos.length ? '<div class="photoGrid">' + photos.map((src,i) =>
        '<button type="button" data-photo="show" data-index="' + i + '" aria-label="Открыть фото ' +
        (i + 1) + ' из ' + photos.length + '">' + thumbnail(src) + '</button>').join('') + '</div>' : '') +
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
    }
  }

  // Decode one file at a time. Only the new JPEG, without the original metadata, is saved.
  async function convert(file, signal) {
    if (!/^image\/(jpeg|png|gif|webp|heic|heif|avif|bmp|tiff)$/i.test(file.type) ||
        file.size > 40 * 1024 * 1024) return null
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
      for (let edge = Math.min(1600, longest); edge >= 1; edge = Math.floor(edge * .75)) {
        canvas.width = Math.max(1, Math.round(image.naturalWidth * edge / longest))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * edge / longest))
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
        for (const quality of [.86, .7]) {
          const src = canvas.toDataURL('image/jpeg', quality)
          if (jpeg(src)) return src
        }
        if (edge < 500) break
      }
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', release)
      release()
      canvas.width = canvas.height = 0
    }
    return null
  }

  function finishPicking() {
    clearTimeout(pickerTimeout)
    picker = null
  }

  async function attach(input) {
    const files = Array.from(input.files)
    input.value = ''
    finishPicking()
    const id = app.getDraft()?.id
    if (!id || !files.length || job) return
    const work = job = new AbortController()
    let message = '', added = 0
    refresh()
    try {
      for (const file of files) {
        if (list(app.getDraft()).length >= maxCount) {
          message = 'В одной заметке можно сохранить до 64 фото.'
          break
        }
        const src = await convert(file, work.signal).catch(() => null)
        if (work.signal.aborted || app.getDraft()?.id !== id) return
        if (!src) {
          message = 'Не все фото удалось открыть. Попробуйте JPEG или PNG до 40 МБ.'
          continue
        }
        const note = app.getDraft()
        const used = app.getDB().notes.reduce((sum,n) => n.id === id ? sum : sum + size(n), size(note))
        if (used + src.length > maxTotal) {
          message = 'Лимит фото во всех заметках — 18 МБ. Удалите лишние фото или очистите корзину.'
          break
        }
        if (app.fits && !app.fits(src.length)) {
          message = 'Лимит вложений — 30 МБ на все заметки, включая корзину.'
          break
        }
        note.photos ||= []
        note.photos.push(src)
        added++
      }
    } finally {
      if (job === work) {
        job = null
        refresh()
        if (added && app.getDraft()?.id === id) app.changed()
        if (message) app.toast(message)
      }
    }
  }

  function close() {
    if (!viewer) return
    viewer.close()
    viewer.remove()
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
      '<div class="photoStage">' + (jpeg(photos[i]) ? '<img alt="Фото ' + (i + 1) +
        '" src="' + photos[i] + '">' : 'Фото повреждено') + '</div>' +
      (confirm ? '<div class="photoConfirm"><p>Удалить фото из заметки?</p>' + button('cancel', 'Отмена') +
        button('remove', 'Удалить') + '</div>' :
        '<div class="photoBar">' + (photos.length > 1 ? button('prev', 'Предыдущее фото', 'back') : '') +
        button('zoom', 'Увеличить') + (photos.length > 1 ? button('next', 'Следующее фото', 'right') : '') + '</div>')
    if (!viewer.open) viewer.showModal()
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
    document.querySelectorAll('.photoEditor, .photoStrip').forEach(el => el.remove())
  }

  return {editor, preview, bind, reset, button:addButton, busy: () => !!(picker || job)}
})()
