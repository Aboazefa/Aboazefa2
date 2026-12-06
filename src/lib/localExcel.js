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

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], safeName, {
      type: 'text/csv',
    })
    try {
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

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الجدول'))
    reader.readAsDataURL(blob)
  })

  const a = document.createElement('a')
  a.href = dataUrl
  a.download = safeName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  return 'downloaded'
}
