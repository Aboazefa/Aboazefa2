import ExcelJS from 'exceljs'

const BANNER_SRC = '/clean-water-banner.jpg'

function calcColWidths(cols, rows) {
  return cols.map((col, idx) => {
    const headerLen = String(col.header || '').length
    let maxDataLen = 0
    for (const r of rows) {
      const raw = Array.isArray(r) ? r[idx] : r?.[col.key]
      const len = String(raw ?? '').length
      if (len > maxDataLen) maxDataLen = len
    }
    const longest = Math.max(headerLen, maxDataLen, 10)
    return Math.min(Math.max(longest + 6, 14), 45)
  })
}

async function fetchBannerBytes() {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null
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
      const ab = await res.arrayBuffer()
      if (ab && ab.byteLength > 0) {
        return new Uint8Array(ab)
      }
    } catch (_) {
      // جرّب المسار التالي
    }
  }
  return null
}

function getSectionPalette(title, index) {
  const isMovements = String(title || '').includes('حرك') || index === 1
  if (isMovements) {
    return {
      sectionFill: 'FF0F3D5E',
      headerFill: 'FF1D6FA5',
      zebraFill: 'FFEEF6FC',
      borderColor: 'FFCFE2F3',
      headerBorderColor: 'FF14527A',
    }
  }
  return {
    sectionFill: 'FF0A453A',
    headerFill: 'FF16866A',
    zebraFill: 'FFEFF8F5',
    borderColor: 'FFCDE7DF',
    headerBorderColor: 'FF0F634E',
  }
}

async function buildXlsxBuffer(sheets) {
  const list =
    Array.isArray(sheets) && sheets.length
      ? sheets
      : [{ name: 'تقرير', columns: [{ key: 'item', header: 'البيان' }], rows: [] }]

  const maxCols = Math.max(
    1,
    ...list.map((s) => (Array.isArray(s?.columns) ? s.columns.length : 1))
  )

  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Clean Water'
  workbook.created = new Date()

  const worksheet = workbook.addWorksheet('تقرير المخزون', {
    views: [{ rightToLeft: true }],
  })

  const colWidthTracker = Array.from({ length: maxCols }, () => 16)
  for (const s of list) {
    const cols = Array.isArray(s?.columns) ? s.columns : []
    const rows = Array.isArray(s?.rows) ? s.rows : []
    const widths = calcColWidths(cols, rows)
    widths.forEach((w, idx) => {
      if (idx < maxCols && w > colWidthTracker[idx]) {
        colWidthTracker[idx] = w
      }
    })
  }
  worksheet.columns = colWidthTracker.map((w) => ({ width: w }))

  let currentRow = 1
  const bannerBytes = await fetchBannerBytes()
  if (bannerBytes) {
    try {
      const imageId = workbook.addImage({
        buffer: bannerBytes,
        extension: 'jpeg',
      })

      worksheet.mergeCells(1, 1, 3, maxCols)
      for (let r = 1; r <= 3; r++) {
        worksheet.getRow(r).height = 24
      }

      const estimatedTotalWidthPx = colWidthTracker.reduce((acc, w) => acc + w * 7.5, 0)
      const imgWidth = Math.min(Math.max(estimatedTotalWidthPx * 0.7, 260), 620)
      const imgHeight = 64

      worksheet.addImage(imageId, {
        tl: { col: 0.2, row: 0.15 },
        ext: { width: imgWidth, height: imgHeight },
      })

      currentRow = 5
    } catch (_) {
      currentRow = 1
    }
  }

  for (let sIdx = 0; sIdx < list.length; sIdx++) {
    const sheet = list[sIdx]
    const title = String(sheet?.name || 'تقرير').trim()
    const cols =
      Array.isArray(sheet?.columns) && sheet.columns.length
        ? sheet.columns
        : [{ key: 'value', header: 'البيان' }]
    const rows = Array.isArray(sheet?.rows) ? sheet.rows : []
    const palette = getSectionPalette(title, sIdx)

    if (sIdx > 0) {
      worksheet.getRow(currentRow).height = 14
      currentRow += 1
    }

    worksheet.mergeCells(currentRow, 1, currentRow, maxCols)
    const sectionRow = worksheet.getRow(currentRow)
    sectionRow.height = 28
    const secCell = sectionRow.getCell(1)
    secCell.value = `${title} (${rows.length})`
    secCell.font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: 'FFFFFFFF' } }
    secCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: palette.sectionFill },
    }
    secCell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 }
    for (let c = 1; c <= maxCols; c++) {
      sectionRow.getCell(c).border = {
        top: { style: 'thin', color: { argb: palette.headerBorderColor } },
        bottom: { style: 'thin', color: { argb: palette.headerBorderColor } },
        left: { style: 'thin', color: { argb: palette.headerBorderColor } },
        right: { style: 'thin', color: { argb: palette.headerBorderColor } },
      }
    }
    currentRow += 1

    const headerRow = worksheet.getRow(currentRow)
    headerRow.height = 25
    for (let c = 1; c <= maxCols; c++) {
      const colDef = cols[c - 1]
      const cell = headerRow.getCell(c)
      cell.value = colDef ? String(colDef.header || '') : ''
      cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: palette.headerFill },
      }
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
      cell.border = {
        top: { style: 'thin', color: { argb: palette.headerBorderColor } },
        bottom: { style: 'thin', color: { argb: palette.headerBorderColor } },
        left: { style: 'thin', color: { argb: palette.headerBorderColor } },
        right: { style: 'thin', color: { argb: palette.headerBorderColor } },
      }
    }
    currentRow += 1

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const r = rows[rIdx]
      const dataRow = worksheet.getRow(currentRow)
      dataRow.height = 22
      const isZebra = rIdx % 2 === 1

      for (let c = 1; c <= maxCols; c++) {
        const colDef = cols[c - 1]
        const cell = dataRow.getCell(c)
        const raw = colDef
          ? Array.isArray(r)
            ? r[c - 1]
            : r?.[colDef.key]
          : ''

        const numCandidate =
          typeof raw === 'number'
            ? raw
            : raw !== '' &&
                raw !== null &&
                raw !== undefined &&
                !Number.isNaN(Number(String(raw).replace(/,/g, '')))
              ? Number(String(raw).replace(/,/g, ''))
              : null

        cell.value = numCandidate !== null && String(raw).trim() !== '' ? numCandidate : String(raw ?? '')
        cell.font = { name: 'Segoe UI', size: 10.5, color: { argb: 'FF102A43' } }

        if (isZebra) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: palette.zebraFill },
          }
        }

        const alignHoriz = numCandidate !== null || colDef?.align === 'right' ? 'center' : 'right'
        cell.alignment = { vertical: 'middle', horizontal: alignHoriz, wrapText: true }
        cell.border = {
          top: { style: 'thin', color: { argb: palette.borderColor } },
          bottom: { style: 'thin', color: { argb: palette.borderColor } },
          left: { style: 'thin', color: { argb: palette.borderColor } },
          right: { style: 'thin', color: { argb: palette.borderColor } },
        }
      }
      currentRow += 1
    }
  }

  return workbook.xlsx.writeBuffer()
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

export async function downloadLocalExcel(sheets, fileName = 'report.xlsx') {
  const baseName =
    String(fileName || 'report')
      .replace(/\.(xlsx|xls|csv)$/i, '')
      .trim() || 'report'
  const safeName = `${baseName}.xlsx`

  const xlsxMime =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const buffer = await buildXlsxBuffer(sheets)
  const blob = new Blob([buffer], { type: xlsxMime })

  return saveBlobFile(blob, safeName, xlsxMime)
}
