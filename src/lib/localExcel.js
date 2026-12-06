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

export async function saveBlobFile(blob, fileName, mimeType = 'application/octet-stream') {
  const safeName = String(fileName || 'download.bin').trim() || 'download.bin'
  const effectiveMime = mimeType || blob?.type || 'application/octet-stream'

  // 1) مشاركة الملف عبر النظام (مناسب جداً لأندرويد و WebView)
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

  // 2) تنزيل عبر Blob URL مؤقت (أكثر استقراراً من data: URL)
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

  throw new Error('تعذّر حفظ الرابط المباشر داخل التطبيق')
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
