const BANNER_SRC = '/clean-water-banner.jpg'

function escHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, ' ')
    .trim()
}

function calcColWidths(cols, rows) {
  return cols.map((col, idx) => {
    const headerLen = String(col.header || '').length
    let maxDataLen = 0
    for (const r of rows) {
      const raw = Array.isArray(r) ? r[idx] : r?.[col.key]
      const len = String(raw ?? '').length
      if (len > maxDataLen) maxDataLen = len
    }
    const longest = Math.max(headerLen, maxDataLen, 8)
    // تقدير عرض مناسب بالبكسل للعربية والإنجليزية
    return Math.min(Math.max(longest * 11 + 24, 95), 360)
  })
}

function buildSheetHtml(sheet, colCount) {
  const title = String(sheet?.name || 'تقرير').trim()
  const cols = Array.isArray(sheet?.columns) ? sheet.columns : []
  const rows = Array.isArray(sheet?.rows) ? sheet.rows : []
  const effectiveCols = cols.length ? cols : [{ key: 'value', header: 'البيان' }]
  const span = Math.max(effectiveCols.length, colCount, 1)
  const widths = calcColWidths(effectiveCols, rows)

  const colGroupHtml = `<colgroup>${widths
    .map((w) => `<col style="width:${w}px;" />`)
    .join('')}</colgroup>`

  // السطر 1: عنوان التقرير/القسم ممتد على كامل الأعمدة
  const row1Html = `
    <tr style="height:30px;">
      <td colspan="${span}" style="background-color:#0f3d5e;color:#ffffff;font-weight:700;font-size:14px;text-align:right;padding:6px 12px;border:1px solid #0f3d5e;">
        ${escHtml(title)}
      </td>
    </tr>`

  // السطر 2: صف العناوين الملوّن والواضح
  const row2Html = `
    <tr style="height:28px;">
      ${effectiveCols
        .map(
          (c) =>
            `<th style="background-color:#1c6ea4;color:#ffffff;font-weight:700;font-size:12.5px;text-align:center;padding:6px 10px;border:1px solid #155682;white-space:nowrap;">${escHtml(
              c.header || ''
            )}</th>`
        )
        .join('')}
    </tr>`

  // أسطر البيانات بدءاً من السطر 3
  const dataRowsHtml = rows
    .map((r, rIdx) => {
      const bg = rIdx % 2 === 1 ? '#f4f9fc' : '#ffffff'
      const cellsHtml = effectiveCols
        .map((c, idx) => {
          const raw = Array.isArray(r) ? r[idx] : r?.[c.key]
          const valStr = String(raw ?? '')
          const isNum = valStr !== '' && !Number.isNaN(Number(valStr.replace(/,/g, '')))
          return `<td style="background-color:${bg};color:#102a43;font-size:12px;text-align:${
            isNum ? 'center' : 'right'
          };padding:5px 10px;border:1px solid #d9e6f2;mso-number-format:'\\@';">${escHtml(valStr)}</td>`
        })
        .join('')
      return `<tr style="height:24px;">${cellsHtml}</tr>`
    })
    .join('')

  return `
    <table dir="rtl" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;margin-bottom:20px;font-family:'Segoe UI',Tahoma,Arial,sans-serif;">
      ${colGroupHtml}
      ${row1Html}
      ${row2Html}
      ${dataRowsHtml}
    </table>`
}

function buildWorkbookHtml(sheets) {
  const list = Array.isArray(sheets) && sheets.length
    ? sheets
    : [{ name: 'تقرير', columns: [{ key: 'item', header: 'البيان' }], rows: [] }]

  const maxCols = Math.max(
    1,
    ...list.map((s) => (Array.isArray(s?.columns) ? s.columns.length : 1))
  )

  let bannerBase64 = ''
  if (typeof window !== 'undefined' && window.location?.origin) {
    bannerBase64 = `${window.location.origin}${BANNER_SRC}`
  }

  const bannerBlock = bannerBase64
    ? `
      <table dir="rtl" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;margin-bottom:10px;">
        <tr style="height:56px;">
          <td colspan="${maxCols}" style="text-align:center;padding:4px;border:1px solid #cbd5e1;background-color:#ffffff;">
            <img src="${escHtml(bannerBase64)}" alt="Clean Water" style="max-height:48px;width:auto;display:inline-block;" />
          </td>
        </tr>
      </table>`
    : ''

  const sheetsHtml = list.map((s) => buildSheetHtml(s, maxCols)).join('')

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40"
      dir="rtl" lang="ar">
<head>
  <meta http-equiv="content-type" content="application/vnd.ms-excel; charset=utf-8" />
  <meta charset="utf-8" />
  <!--[if gte mso 9]>
  <xml>
    <x:ExcelWorkbook>
      <x:ExcelWorksheets>
        <x:ExcelWorksheet>
          <x:Name>Clean Water Report</x:Name>
          <x:WorksheetOptions>
            <x:DisplayRightToLeft/>
          </x:WorksheetOptions>
        </x:ExcelWorksheet>
      </x:ExcelWorksheets>
    </x:ExcelWorkbook>
  </xml>
  <![endif]-->
  <style>
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; background: #ffffff; margin: 8px; }
    table { border-collapse: collapse; }
  </style>
</head>
<body dir="rtl">
  ${bannerBlock}
  ${sheetsHtml}
</body>
</html>`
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

export async function downloadLocalExcel(sheets, fileName = 'report.xls') {
  const baseName = String(fileName || 'report')
    .replace(/\.(xlsx|xls|csv)$/i, '')
    .trim() || 'report'
  const safeName = `${baseName}.xls`

  const htmlContent = buildWorkbookHtml(sheets)
  const blob = new Blob(['\uFEFF', htmlContent], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  })

  return saveBlobFile(blob, safeName, 'application/vnd.ms-excel;charset=utf-8;')
}
