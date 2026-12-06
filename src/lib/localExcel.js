function escCsv(val) {
  const str = String(val ?? '')
  const cleaned = str.replace(/\r?\n/g, ' ').trim()
  if (/[",\n\r]/.test(cleaned)) {
    return `"${cleaned.replace(/"/g, '""')}"`
  }
  return cleaned
}

function buildSheetCsv(sheet) {
  const title = sheet?.name ? `# ${String(sheet.name).trim()}` : ''
  const cols = Array.isArray(sheet?.columns) ? sheet.columns : []
  const rows = Array.isArray(sheet?.rows) ? sheet.rows : []

  const lines = []
  if (title) lines.push(escCsv(title))
  if (cols.length) {
    lines.push(cols.map((c) => escCsv(c.header || '')).join(','))
  }

  for (const r of rows) {
    const cells = cols.map((c, idx) => {
      const raw = Array.isArray(r) ? r[idx] : r?.[c.key]
      return escCsv(raw ?? '')
    })
    lines.push(cells.join(','))
  }

  return lines.join('\n')
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = String(reader.result || '')
      const commaIdx = result.indexOf(',')
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
    }
    reader.onerror = () => reject(reader.error || new Error('فشل تحويل الملف'))
    reader.readAsDataURL(blob)
  })
}

async function tryCapacitorNativeSave(blob, safeName) {
  if (typeof window === 'undefined') return null
  const cap = window.Capacitor
  if (!cap || (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform())) {
    return null
  }

  const Filesystem = cap.Plugins?.Filesystem
  const Share = cap.Plugins?.Share
  if (!Filesystem || typeof Filesystem.writeFile !== 'function') {
    return null
  }

  const base64Data = await blobToBase64(blob)
  const targetPath = `exports/${Date.now()}-${safeName}`

  const written = await Filesystem.writeFile({
    path: targetPath,
    data: base64Data,
    directory: 'CACHE',
    recursive: true,
  })

  try {
    await Filesystem.writeFile({
      path: safeName,
      data: base64Data,
      directory: 'DOCUMENTS',
      recursive: true,
    })
  } catch (_) {}

  if (Share && typeof Share.share === 'function' && written?.uri) {
    try {
      await Share.share({
        title: safeName,
        text: safeName,
        url: written.uri,
        dialogTitle: safeName,
      })
      return 'shared'
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase()
      if (msg.includes('cancel') || msg.includes('abort')) return 'aborted'
      return 'downloaded'
    }
  }

  return 'downloaded'
}

export async function saveBlobFile(blob, fileName, mimeType = 'application/octet-stream') {
  const safeName = String(fileName || 'download.bin').trim() || 'download.bin'
  const effectiveMime = mimeType || blob?.type || 'application/octet-stream'

  try {
    const nativeRes = await tryCapacitorNativeSave(blob, safeName)
    if (nativeRes) return nativeRes
  } catch (err) {
    if (String(err?.message || '').toLowerCase().includes('cancel')) return 'aborted'
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
    try {
      const file = new File([blob], safeName, { type: effectiveMime })
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: safeName,
          text: safeName,
        })
        return 'shared'
      }
    } catch (err) {
      if (err?.name === 'AbortError') return 'aborted'
    }
  }

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
    const url = URL.createObjectURL(blob)
    try {
      const a = document.createElement('a')
      a.href = url
      a.download = safeName
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url)
        } catch (_) {}
      }, 4000)
      return 'downloaded'
    } catch (_) {
      try {
        URL.revokeObjectURL(url)
      } catch (_) {}
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const base64 = await blobToBase64(blob)
      const dataUrl = `data:${effectiveMime};base64,${base64}`
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = safeName
      document.body.appendChild(a)
      a.click()
      a.remove()
      return 'downloaded'
    } catch (_) {}
  }

  throw new Error('تعذّر حفظ الملف داخل التطبيق')
}

export async function downloadLocalExcel(sheets, fileName = 'report.csv') {
  const baseName = String(fileName || 'report')
    .replace(/\.(xlsx|xls|csv)$/i, '')
    .trim() || 'report'
  const safeName = `${baseName}.csv`

  const sections = (Array.isArray(sheets) ? sheets : [])
    .map(buildSheetCsv)
    .filter(Boolean)

  const csvContent = sections.join('\n\n')
  const blob = new Blob(['\uFEFF', csvContent], {
    type: 'text/csv;charset=utf-8;',
  })

  return saveBlobFile(blob, safeName, 'text/csv;charset=utf-8;')
}
