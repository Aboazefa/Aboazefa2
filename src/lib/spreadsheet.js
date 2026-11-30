import * as XLSX from 'xlsx'

const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10 MB

export const spreadsheet = { read: readSpreadsheet }

export async function readSpreadsheet(file, options = {}) {
  if (!file) throw new Error('لم يتم اختيار أي ملف.')
  if (typeof file.size === 'number' && file.size === 0) {
    throw new Error('الملف فارغ.')
  }
  if (typeof file.size === 'number' && file.size > MAX_FILE_SIZE) {
    throw new Error('حجم الملف كبير جداً (الحد الأقصى 10 ميغابايت).')
  }

  const buffer = await file.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array', codepage: 65001 })

  const sheetNames = workbook.SheetNames || []
  if (!sheetNames.length) {
    throw new Error('الملف لا يحتوي على أي أوراق عمل.')
  }

  let targetSheetName = sheetNames[0]
  if (options.sheet != null && options.sheet !== '') {
    if (typeof options.sheet === 'number') {
      targetSheetName = sheetNames[options.sheet] || sheetNames[0]
    } else if (sheetNames.includes(String(options.sheet))) {
      targetSheetName = String(options.sheet)
    }
  } else {
    for (const name of sheetNames) {
      const ws = workbook.Sheets[name]
      const check = XLSX.utils.sheet_to_json(ws, { defval: '' })
      if (check.length > 0) {
        targetSheetName = name
        break
      }
    }
  }

  const worksheet = workbook.Sheets[targetSheetName]
  const rawRows = XLSX.utils.sheet_to_json(worksheet, {
    header: options.header === false ? 1 : undefined,
    defval: '',
    raw: false,
  })

  const rows = rawRows.filter((r) => {
    const vals = Array.isArray(r) ? r : Object.values(r)
    return vals.some((v) => String(v ?? '').trim() !== '')
  })

  const columns =
    options.header === false
      ? []
      : rows.length > 0
      ? Object.keys(rows[0])
      : []

  return {
    columns,
    rows,
    rowCount: rows.length,
    sheetNames,
    sheet: targetSheetName,
  }
}
