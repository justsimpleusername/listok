'use strict'

// Local attachment policy. Signatures detect mismatches, they do not certify a
// document as harmless. Never render attachments as active content in the app.
const FileTypes = (() => {
  const maxBytes = 16 * 1024 * 1024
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
    if (size(data) > maxBytes) throw new Error('Размер файла не должен превышать 16 МБ.')
    const pad = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
    if (data.length % 4 || /[^A-Za-z0-9+/=]/.test(data) ||
        data.indexOf('=') !== (pad ? data.length - pad : -1) ||
        (pad && (alphabet.indexOf(data[data.length - pad - 1]) & (pad === 2 ? 15 : 3)))) {
      throw new Error('Не удалось прочитать данные файла.')
    }
  }

  // Decode just the requested byte range, even for a 16 MiB file.
  function read(data, offset, length) {
    const start = Math.floor(offset / 3) * 4
    const end = Math.ceil((offset + length) / 3) * 4
    return atob(data.slice(start, end)).slice(offset % 3, offset % 3 + length)
  }

  const u16 = (s,i) => s.charCodeAt(i) + s.charCodeAt(i + 1) * 256
  const u32 = (s,i) => u16(s,i) + u16(s,i + 2) * 65536
  const office = {docx:'word/document.xml', xlsx:'xl/workbook.xml', pptx:'ppt/presentation.xml'}
  const odf = {odt:'text', ods:'spreadsheet', odp:'presentation'}

  // Only inspect ZIP metadata. Do not inflate or extract any archive members.
  function officePackage(data, ext, head) {
    if (!head.startsWith('PK\x03\x04') || head.length < 30) return false
    const mime = odf[ext] ? 'application/vnd.oasis.opendocument.' + odf[ext] : ''
    if (mime && (u16(head, 8) !== 0 || u16(head, 26) !== 8 || head.slice(30, 38) !== 'mimetype' ||
        !head.startsWith(mime, 38 + u16(head, 28)))) return false
    const length = size(data)
    const start = Math.max(0, length - 65557) // 22-byte end record and optional ZIP comment
    const tail = read(data, start, length - start)
    const end = tail.lastIndexOf('PK\x05\x06')
    if (end < 0 || end + 22 + u16(tail, end + 20) !== tail.length || u32(tail,end + 4) !== 0) return false
    let pos = u32(tail, end + 16)
    const limit = start + end
    if (pos + u32(tail, end + 12) !== limit) return false
    const count = u16(tail, end + 10)
    let manifest = false, document = false, block = '', origin = 0
    for (let i = 0; i < count; ++i) {
      if (pos + 46 > limit) return false
      if (pos - origin + 128 > block.length) {
        origin = pos
        block = read(data, pos, Math.min(65536, limit - pos))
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

  function plainText(data, head) {
    if (/^(?:\xff\xd8\xff|\x89PNG|RIFF....WEBP)/.test(head)) return false
    const utf16 = head.startsWith('\xff\xfe') || head.startsWith('\xfe\xff')
    const decoder = utf16 ? new TextDecoder(head[0] === '\xff' ? 'utf-16le' : 'utf-16be', {fatal:true}) : null
    let prefix = '', first = true
    for (let off = 0; off < data.length; off += 65536) {
      const chunk = atob(data.slice(off, off + 65536))
      let text = chunk
      if (decoder) {
        const bytes = new Uint8Array(chunk.length)
        for (let i = 0; i < chunk.length; i++) bytes[i] = chunk.charCodeAt(i)
        try { text = decoder.decode(bytes, {stream:off + 65536 < data.length}) }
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

  function matches(ext, data) {
    const head = read(data, 0, 512)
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
      case 'txt': case 'csv': return plainText(data, head)
      default: return officePackage(data, ext, head)
    }
  }

  function validate(file) {
    if (!file || typeof file !== 'object' || Array.isArray(file)) throw new Error('Неверные данные вложения.')
    const {name: filename, data} = file
    if (name(filename) !== filename) throw new Error('Небезопасное имя вложения.')
    checkBase64(data)
    if (!matches(filename.split('.')[1], data)) throw new Error('Содержимое файла не соответствует его расширению.')
    return {name: filename, data}
  }

  return Object.freeze({name, validate, accept, size, maxBytes})
})()

if (typeof module !== 'undefined') module.exports = FileTypes
