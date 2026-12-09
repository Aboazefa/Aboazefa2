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
    const longest = Math.max(headerLen, maxDataLen, 9)
    return Math.min(Math.max(longest * 12 + 28, 100), 380)
  })
}

async function resolveBannerDataUrl() {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return ''
  const candidates = [
    BANNER_SRC,
    './clean-water-banner.jpg',
    'clean-water-banner.jpg',
    window.location?.origin ? `${window.location.origin}${BANNER_SRC}` : '',
  ].filter(Boolean)

  for (const url of candidates) {
    try {
      const res = await fetch(url)
      if (!res.ok) continue
      const blob = await res.blob()
      if (!blob || !blob.size) continue
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('read error'))
        reader.readAsDataURL(blob)
      })
      if (dataUrl.startsWith('data:image/')) return dataUrl
    } catch (_) {
      // جرّب المسار التالي
    }
  }
  return ''
}

function getSectionPalette(title, index) {
  const isMovements = title.includes('حرك') || index === 1
  if (isMovements) {
    return {
      bannerBg: '#0f3d5e',
      bannerBorder: '#09273d',
      headerBg: '#1d6fa5',
      headerBorder: '#14527a',
      zebraBg: '#eef6fc',
      cellBorder: '#cfe2f3',
      totalBg: '#dcebf7',
    }
  }
  return {
    bannerBg: '#0a453a',
    bannerBorder: '#062c25',
    headerBg: '#16866a',
    headerBorder: '#0f634e',
    zebraBg: '#eff8f5',
    cellBorder: '#cde7df',
    totalBg: '#dcf0ea',
  }
}

function buildSheetHtml(sheet, sheetIndex, colCount) {
  const title = String(sheet?.name || 'تقرير').trim()
  const cols = Array.isArray(sheet?.columns) ? sheet.columns : []
  const rows = Array.isArray(sheet?.rows) ? sheet.rows : []
  const effectiveCols = cols.length ? cols : [{ key: 'value', header: 'البيان' }]
  const span = Math.max(effectiveCols.length, colCount, 1)
  const widths = calcColWidths(effectiveCols, rows)
  const palette = getSectionPalette(title, sheetIndex)

  const colGroupHtml = `<colgroup>${widths
    .map((w) => `<col width="${w}" style="width:${w}px;" />`)
    .join('')}</colgroup>`

  // سطر فاصل علوي عند وجود أكثر من جدول
  const spacerRow =
    sheetIndex > 0
      ? `<tr height="14" style="height:14px;"><td colspan="${span}" bgcolor="#ffffff" style="background-color:#ffffff;border:none;"></td></tr>`
      : ''

  // سطر عنوان القسم (المنتجات / الحركات) بلون مميز وبارز
  const sectionTitleRow = `
    <tr height="34" style="height:34px;">
      <td colspan="${span}" bgcolor="${palette.bannerBg}" align="right" style="background-color:${palette.bannerBg};color:#ffffff;font-weight:bold;font-size:14pt;text-align:right;vertical-align:middle;padding:8px 14px;border:1px solid ${palette.bannerBorder};">
        <font color="#ffffff"><b>${escHtml(title)} (${rows.length})</b></font>
      </td>
    </tr>`

  // سطر عناوين الأعمدة (سطر 3 و سطر 24) بلون متناسق وجميل
  const headerCells = effectiveCols
    .map(
      (c) =>
        `<th bgcolor="${palette.headerBg}" align="center" style="background-color:${palette.headerBg};color:#ffffff;font-weight:bold;font-size:11.5pt;text-align:center;vertical-align:middle;padding:7px 10px;border:1px solid ${palette.headerBorder};white-space:nowrap;"><font color="#ffffff"><b>${escHtml(
          c.header || ''
        )}</b></font></th>`
    )
    .join('')

  const emptyColsPad =
    span > effectiveCols.length
      ? `<th colspan="${span - effectiveCols.length}" bgcolor="${palette.headerBg}" style="background-color:${palette.headerBg};border:1px solid ${palette.headerBorder};"></th>`
      : ''

  const colHeadersRow = `<tr height="30" style="height:30px;">${headerCells}${emptyColsPad}</tr>`

  // أسطر البيانات
  const dataRowsHtml = rows
    .map((r, rIdx) => {
      const bg = rIdx % 2 === 1 ? palette.zebraBg : '#ffffff'
      const cellsHtml = effectiveCols
        .map((c, idx) => {
          const raw = Array.isArray(r) ? r[idx] : r?.[c.key]
          const valStr = String(raw ?? '')
          const isNum = valStr !== '' && !Number.isNaN(Number(valStr.replace(/,/g, '')))
          const alignVal = c.align === 'right' || isNum ? 'center' : 'right'
          return `<td bgcolor="${bg}" align="${alignVal}" style="background-color:${bg};color:#102a43;font-size:11pt;text-align:${alignVal};vertical-align:middle;padding:6px 10px;border:1px solid ${palette.cellBorder};mso-number-format:'\\@';"><font color="#102a43">${escHtml(
            valStr
          )}</font></td>`
        })
        .join('')

      const rowPad =
        span > effectiveCols.length
          ? `<td colspan="${span - effectiveCols.length}" bgcolor="${bg}" style="background-color:${bg};border:1px solid ${palette.cellBorder};"></td>`
          : ''

      return `<tr height="25" style="height:25px;">${cellsHtml}${rowPad}</tr>`
    })
    .join('')

  return `
    ${spacerRow}
    ${colGroupHtml}
    ${sectionTitleRow}
    ${colHeadersRow}
    ${dataRowsHtml}`
}

async function buildWorkbookHtml(sheets) {
  const list =
    Array.isArray(sheets) && sheets.length
      ? sheets
      : [{ name: 'تقرير', columns: [{ key: 'item', header: 'البيان' }], rows: [] }]

  const maxCols = Math.max(
    1,
    ...list.map((s) => (Array.isArray(s?.columns) ? s.columns.length : 1))
  )

  const bannerDataUrl = await resolveBannerDataUrl()
  const nowStr = new Date().toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

  const bannerRowHtml = bannerDataUrl
    ? `
      <tr height="68" style="height:68px;">
        <td colspan="${maxCols}" bgcolor="#ffffff" align="center" style="background-color:#ffffff;text-align:center;vertical-align:middle;padding:6px;border:1px solid #cbd5e1;">
          <img src="${bannerDataUrl}" alt="Clean Water" height="54" style="height:54px;width:auto;display:inline-block;" />
        </td>
      </tr>`
    : `
      <tr height="42" style="height:42px;">
        <td colspan="${maxCols}" bgcolor="#0a453a" align="center" style="background-color:#0a453a;color:#ffffff;font-weight:bold;font-size:15pt;text-align:center;vertical-align:middle;padding:8px;border:1px solid #062c25;">
          <font color="#ffffff"><b>Clean Water — تقرير جرد وحركات المخزون (${escHtml(nowStr)})</b></font>
        </td>
      </tr>`

  const sectionsHtml = list.map((s, idx) => buildSheetHtml(s, idx, maxCols)).join('')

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
            <x:Print>
              <x:ValidPrinterInfo/>
              <x:PaperSizeIndex>9</x:PaperSizeIndex>
              <x:HorizontalResolution>600</x:HorizontalResolution>
              <x:VerticalResolution>600</x:VerticalResolution>
            </x:Print>
          </x:WorksheetOptions>
        </x:ExcelWorksheet>
      </x:ExcelWorksheets>
    </x:ExcelWorkbook>
  </xml>
  <![endif]-->
  <style>
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; background: #ffffff; margin: 10px; }
    table { border-collapse: collapse; width: 100%; }
  </style>
</head>
<body dir="rtl">
  <table dir="rtl" cellspacing="0" cellpadding="0" border="1" style="border-collapse:collapse;width:100%;font-family:'Segoe UI',Tahoma,Arial,sans-serif;">
    ${bannerRowHtml}
    ${sectionsHtml}
  </table>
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
  const baseName =
    String(fileName || 'report')
      .replace(/\.(xlsx|xls|csv)$/i, '')
      .trim() || 'report'
  const safeName = `${baseName}.xls`

  const htmlContent = await buildWorkbookHtml(sheets)
  const blob = new Blob(['\uFEFF', htmlContent], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  })

  return saveBlobFile(blob, safeName, 'application/vnd.ms-excel;charset=utf-8;')
}
