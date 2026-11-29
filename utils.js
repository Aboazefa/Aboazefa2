// أدوات مشتركة لتطبيق رفّ المخزون

export const UNITS = ['قطعة', 'كرتون', 'كجم', 'جرام', 'لتر', 'علبة', 'كيس', 'لفة', 'متر', 'صينية', 'درزن']

export const MOVE_TYPES = {
  in: { key: 'in', label: 'وارد', verb: 'تزويد', color: '#1f7a5c', bg: 'rgba(31,122,92,0.10)', dir: 1, quick: true },
  out: { key: 'out', label: 'صادر', verb: 'سحب', color: '#b4622a', bg: 'rgba(180,98,42,0.12)', dir: -1, quick: true },
  return: { key: 'return', label: 'مرتجع', verb: 'إرجاع', color: '#2f6f8f', bg: 'rgba(47,111,143,0.13)', dir: 1, quick: true },
  issue: { key: 'issue', label: 'صرف صيانة', verb: 'صرف', color: '#6b4b8a', bg: 'rgba(107,75,138,0.13)', dir: -1, quick: false },
  count: { key: 'count', label: 'جرد', verb: 'جرد', color: '#35507a', bg: 'rgba(53,80,122,0.12)', dir: 0, quick: true },
}

/** اتجاه الحركة على الرصيد: ١ زيادة، -١ نقص، ٠ ضبط (جرد). */
export function dirOf(type) {
  const d = MOVE_TYPES[type]?.dir
  return typeof d === 'number' ? d : 1
}

/** الأصناف التي تظهر في نافذة الحركة السريعة. */
export const QUICK_TYPES = Object.values(MOVE_TYPES).filter((t) => t.quick)

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩'
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

export function toLatinDigits(value) {
  return String(value)
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
}

export function parseNum(value) {
  if (value == null) return 0
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  let s = toLatinDigits(value).trim()
  if (!s) return 0
  s = s.replace(/٫/g, '.')
  const hasDot = s.includes('.')
  if (hasDot) {
    s = s.replace(/,/g, '')
  } else if (/,\d{3}(\D|$)/.test(s)) {
    s = s.replace(/,/g, '')
  } else {
    s = s.replace(/,/g, '.')
  }
  s = s.replace(/[^\d.\-]/g, '')
  const parts = s.split('.')
  if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('')
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : 0
}

export function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export function fmtNum(value) {
  const n = num(value)
  const rounded = Math.round(n * 100) / 100
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function pad(n) {
  return String(n).padStart(2, '0')
}

export function todayStr(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function daysAgoStr(days) {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return todayStr(d)
}

export function monthStartStr() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`
}

export function fmtDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
}

export function fmtTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  let h = d.getHours()
  const suffix = h >= 12 ? 'م' : 'ص'
  h = h % 12 || 12
  return `${h}:${pad(d.getMinutes())} ${suffix}`
}

export function dayLabel(day) {
  if (!day) return ''
  if (day === todayStr()) return 'اليوم'
  if (day === daysAgoStr(1)) return 'أمس'
  return fmtDate(day + 'T00:00:00')
}

export function qtyOf(product) {
  return num(product?.qty)
}

export function minOf(product) {
  return num(product?.minQty)
}

export function isLow(product) {
  const q = qtyOf(product)
  const m = minOf(product)
  return q <= (m > 0 ? m : 0)
}

export function statusOf(product) {
  const q = qtyOf(product)
  if (q <= 0) return { key: 'out', label: 'منتهي', color: '#b3261e', bg: 'rgba(179,38,30,0.10)' }
  if (isLow(product)) return { key: 'low', label: 'منخفض', color: '#b4622a', bg: 'rgba(180,98,42,0.12)' }
  return { key: 'ok', label: 'متوفر', color: '#1f7a5c', bg: 'rgba(31,122,92,0.10)' }
}

export function unitOf(product) {
  return (product?.unit || 'قطعة').trim()
}

/** رقم فاتورة صيانة جديد غير مكرر. */
export function nextDocNo(existing = []) {
  const used = new Set((existing || []).map((d) => String(d?.docNo || '')))
  let n = (existing?.length || 0) + 1
  for (let i = 0; i < 999; i += 1) {
    const candidate = `ف-${String(n).padStart(3, '0')}`
    if (!used.has(candidate)) return candidate
    n += 1
  }
  return `ف-${Date.now()}`
}

// ── الباركود ─────────────────────────────────────────────

export function normalizeCode(value) {
  return String(value ?? '').trim().toLowerCase()
}

/** يبحث عن منتج بالباركود أولاً ثم بالكود اليدوي. */
export function findByCode(products, value) {
  const v = normalizeCode(value)
  if (!v) return null
  return (
    products.find((p) => normalizeCode(p.barcode) === v) ||
    products.find((p) => normalizeCode(p.sku) === v) ||
    null
  )
}

/** يولّد رقماً جديداً من ١٢ خانة لا يتكرر مع الموجود. */
export function generateBarcode(existing = []) {
  const used = new Set(existing.map((p) => normalizeCode(p?.barcode)).filter(Boolean))
  const stamp = String(Date.now()).slice(-8)
  let candidate = ''
  for (let i = 0; i < 100; i += 1) {
    const tail = String(Math.floor(Math.random() * 100)).padStart(2, '0')
    candidate = `20${stamp}${tail}`
    if (!used.has(candidate)) break
  }
  return candidate
}

/** باركود المنتج للطباعة — الباركود أو الكود اليدوي أو فراغ. */
export function codeOf(product) {
  return String(product?.barcode || product?.sku || '').trim()
}
