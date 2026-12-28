'use strict'

// Local attachment policy. Signatures detect mismatches, they do not certify a
// document as harmless. Never render attachments as active content in the app.
const FileTypes = (() => {
  const extensions = 'pdf docx xlsx pptx odt ods odp txt rtf csv jpg jpeg png webp heic heif tif tiff'.split(' ')
  const accept = extensions.map(ext => '.' + ext).join(',')
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

  function name(filename) {
    if (typeof filename !== 'string' || filename.length > 4096) throw new Error('Проверьте имя файла.')
    const leaf = filename.normalize('NFKC').split(/[\\/]/).pop().trim()
    const dot = leaf.lastIndexOf('.')
    const ext = leaf.slice(dot + 1).toLowerCase()
    if (dot < 0 || !extensions.includes(ext)) throw new Error('Этот формат файла не поддерживается.')
    const suffix = '.' + ext
    const base = leaf.slice(0, dot)
      .replace(/(\d)\.(?=\d)/g, '$1-')
      .replace(/[\u034f\ufe00-\ufe0f\u{e0100}-\u{e01ef}]|[^\p{L}\p{M}\p{N} _(),+!@#«»–—-]/gu, ' ')
      .replace(/ +/g, ' ').replace(/^[ -]+/, '').trimEnd()
    // Bound both the displayed name and the UTF-8 filename saved on disk.
    let stem = '', bytes = suffix.length
    for (const char of base) {
      const cp = char.codePointAt(0)
      bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4
      if (bytes > 255 || stem.length + char.length + suffix.length > 120) break
      stem += char
    }
    stem = stem.trimEnd()
    if (!stem) throw new Error('Укажите имя файла перед расширением.')
    if (/^(?:con|nul|aux|prn|com\d|lpt\d)$/i.test(stem)) stem = '_' + stem
    return stem + suffix
  }

  // Constant-time byte count for validated base64 stored in the notebook.
  function size(data) {
    return data.length / 4 * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
  }

  function checkBase64(data) {
    if (typeof data !== 'string' || !data) throw new Error('Нет данных файла.')
    const pad = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
    if (data.length % 4 || /[^A-Za-z0-9+/=]/.test(data) ||
        data.indexOf('=') !== (pad ? data.length - pad : -1) ||
        (pad && (alphabet.indexOf(data[data.length - pad - 1]) & (pad === 2 ? 15 : 3)))) {
      throw new Error('Не удалось прочитать данные файла.')
    }
  }

  // Decode just the requested byte range of a legacy base64 attachment.
  function read(data, offset, length) {
    const start = Math.floor(offset / 3) * 4
    const end = Math.ceil((offset + length) / 3) * 4
    return atob(data.slice(start, end)).slice(offset % 3, offset % 3 + length)
  }

  const u16 = (s,i) => s.charCodeAt(i) + s.charCodeAt(i + 1) * 256
  const u32 = (s,i) => u16(s,i) + u16(s,i + 2) * 65536
  const u64 = (s,i) => u32(s,i) + u32(s,i + 4) * 4294967296
  const office = {docx:'word/document.xml', xlsx:'xl/workbook.xml', pptx:'ppt/presentation.xml'}
  const odf = {odt:'text', ods:'spreadsheet', odp:'presentation'}

  // Only inspect ZIP metadata. Do not inflate or extract any archive members.
  function* officePackage(length, ext, head) {
    if (!head.startsWith('PK\x03\x04') || head.length < 30) return false
    const mime = odf[ext] ? 'application/vnd.oasis.opendocument.' + odf[ext] : ''
    if (mime && (u16(head, 8) !== 0 || u16(head, 26) !== 8 || head.slice(30, 38) !== 'mimetype' ||
        !head.startsWith(mime, 38 + u16(head, 28)))) return false
    const start = Math.max(0, length - 65577) // ZIP64 locator, end record and optional ZIP comment
    const tail = yield [start, length - start]
    const end = tail.lastIndexOf('PK\x05\x06')
    if (end < 0 || end + 22 + u16(tail, end + 20) !== tail.length || u32(tail,end + 4) !== 0) return false
    let pos = u32(tail, end + 16)
    let limit = start + end
    let directorySize = u32(tail, end + 12), count = u16(tail, end + 10)
    if (end >= 20 && tail.startsWith('PK\x06\x07', end - 20)) {
      if (u32(tail, end - 16) !== 0 || u32(tail, end - 4) !== 1) return false
      limit = u64(tail, end - 12)
      if (!Number.isSafeInteger(limit) || limit > start + end - 76) return false
      const record = yield [limit, 56]
      if (!record.startsWith('PK\x06\x06') || u64(record, 4) !== start + end - 32 - limit ||
          u32(record, 16) !== 0 || u32(record, 20) !== 0) return false
      count = u64(record, 32)
      if (count !== u64(record, 24)) return false
      directorySize = u64(record, 40)
      pos = u64(record, 48)
    }
    if (directorySize !== limit - pos || count > directorySize / 46) return false
    let manifest = false, document = false, block = '', origin = 0
    for (let i = 0; i < count; ++i) {
      if (pos + 46 > limit) return false
      if (pos - origin + 128 > block.length) {
        origin = pos
        block = yield [pos, Math.min(65536, limit - pos)]
      }
      const p = pos - origin
      if (!block.startsWith('PK\x01\x02', p)) return false
      const len = u16(block, p + 28)
      if (len <= 80) {
        const path = block.slice(p + 46, p + 46 + len)
        if (mime) {
          if (path === 'mimetype' && u32(block, p + 24) === mime.length) manifest = true
          if (path === 'content.xml') document = true
        } else {
          if (path === '[Content_Types].xml') manifest = true
          if (path === office[ext]) document = true
        }
        if (/(?:^|\/)vbaProject\.bin$/i.test(path)) return false
      }
      pos += 46 + len + u16(block, p + 30) + u16(block, p + 32)
    }
    return pos === limit && manifest && document
  }

  function* plainText(length, head) {
    if (/^(?:\xff\xd8\xff|\x89PNG|RIFF....WEBP)/.test(head)) return false
    const utf16 = head.startsWith('\xff\xfe') || head.startsWith('\xfe\xff')
    const decoder = utf16 ? new TextDecoder(head[0] === '\xff' ? 'utf-16le' : 'utf-16be', {fatal:true}) : null
    let prefix = '', first = true
    for (let off = 0; off < length; off += 49152) {
      const chunk = yield [off, Math.min(49152, length - off)]
      let text = chunk
      if (decoder) {
        const bytes = new Uint8Array(chunk.length)
        for (let i = 0; i < chunk.length; i++) bytes[i] = chunk.charCodeAt(i)
        try { text = decoder.decode(bytes, {stream:off + 49152 < length}) }
        catch { return false }
      } else if (off === 0 && text.startsWith('\xef\xbb\xbf')) text = text.slice(3)
      if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text)) return false
      const part = prefix + text
      if (first) {
        const visible = part.trimStart()
        if (/^(?:MZ|#!|%PDF-|GIF8[79]a|\{\\rtf|<[!?/a-z])/i.test(visible)) return false
        if (visible.length > 8) first = false
      }
      if (/<(?:!doctype|\/?(?:html|head|body|script|iframe|svg|object|embed|meta|img|style|link))\b/i.test(part)) return false
      prefix = part.slice(-32)
    }
    return true
  }

  // One validator for both representations. Yield [offset, byte count] so
  // callers can read only the required slices from a Blob or an old backup.
  function* matches(ext, length) {
    const head = yield [0, Math.min(512, length)]
    switch (ext) {
      case 'pdf': return /^%PDF-[12]\.\d/.test(head)
      case 'jpg': case 'jpeg': return head.startsWith('\xff\xd8\xff')
      case 'png': return head.startsWith('\x89PNG\r\n\x1a\n')
      case 'webp': return head.startsWith('RIFF') && head.slice(8,12) === 'WEBP'
      case 'heic': case 'heif':
        return head.slice(4,8) === 'ftyp' && /^(?:hei[cfmsx]|hev[cmsx]|mif1|msf1)$/.test(head.slice(8,12))
      case 'tif': case 'tiff':
        return /^(?:II(?:\*\0|\+\0\x08\0)|MM(?:\0\*|\0\+\0\x08))/.test(head)
      case 'rtf': return /^\{\\rtf\d/.test(head)
      case 'txt': case 'csv': return yield* plainText(length, head)
      default: return yield* officePackage(length, ext, head)
    }
  }

  function extension(filename) {
    if (name(filename) !== filename) throw new Error('Небезопасное имя вложения.')
    return filename.split('.')[1]
  }

  function checked(ok) {
    if (!ok) throw new Error('Содержимое файла не соответствует его расширению.')
    return true
  }

  function validate(file) {
    if (!file || typeof file !== 'object' || Array.isArray(file)) throw new Error('Неверные данные вложения.')
    const {name: filename, data} = file
    const ext = extension(filename)
    checkBase64(data)
    const check = matches(ext, size(data))
    let step = check.next()
    while (!step.done) step = check.next(read(data, ...step.value))
    checked(step.value)
    return {name: filename, data}
  }

  async function checkFile(file, filename = name(file?.name), active = () => true) {
    if (!Number.isSafeInteger(file?.size) || file.size < 1 || typeof file.slice !== 'function') {
      throw new Error('Пустой или недоступный файл.')
    }
    const check = matches(extension(filename), file.size)
    let step = check.next()
    while (!step.done) {
      if (!active()) throw new Error('Проверка файла отменена.')
      const [offset, length] = step.value
      let bytes
      try {
        bytes = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
      } catch {
        throw new Error('Не удалось прочитать файл.')
      }
      if (bytes.length !== length) throw new Error('Файл прочитан не полностью.')
      if (!active()) throw new Error('Проверка файла отменена.')
      let raw = ''
      for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
      step = check.next(raw)
    }
    return checked(step.value)
  }

  return Object.freeze({name, validate, checkFile, accept, size})
})()

if (typeof module !== 'undefined') module.exports = FileTypes
