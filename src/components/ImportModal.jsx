import { useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, Upload, AlertTriangle } from 'lucide-react'
import Modal from './Modal'
import { readSpreadsheet } from '../lib/spreadsheet'
import { db } from '../lib/db'
import { toast } from './Toast'
import { fmtNum, parseNum } from '../utils'

const FIELDS = [
  { key: 'name', label: 'اسم المنتج', required: true, patterns: ['اسم المنتج', 'المنتج', 'الصنف', 'الاسم', 'البيان', 'name', 'product', 'item', 'description'] },
  { key: 'qty', label: 'الكمية', patterns: ['الكمية', 'كمية', 'الرصيد', 'المخزون', 'العدد', 'qty', 'quantity', 'stock', 'balance', 'count'] },
  { key: 'barcode', label: 'الباركود', patterns: ['الباركود', 'باركود', 'barcode', 'ean', 'upc', 'الرقم الدولي'] },
  { key: 'sku', label: 'الكود', patterns: ['الكود', 'كود', 'الرمز', 'sku', 'code', 'item code'] },
  { key: 'unit', label: 'الوحدة', patterns: ['الوحدة', 'وحدة', 'القياس', 'unit', 'uom'] },
  { key: 'minQty', label: 'حد التنبيه', patterns: ['الحد الادنى', 'الحد', 'حد التنبيه', 'min', 'reorder'] },
  { key: 'category', label: 'التصنيف', patterns: ['التصنيف', 'الفئة', 'القسم', 'category', 'group', 'type'] },
]

function normalize(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
}

function detect(headers, patterns) {
  const norm = headers.map((h) => ({ h, n: normalize(h) }))
  for (const p of patterns) {
    const pn = normalize(p)
    const hit = norm.find((x) => x.n === pn)
    if (hit) return hit.h
  }
  for (const p of patterns) {
    const pn = normalize(p)
    const hit = norm.find((x) => x.n.includes(pn))
    if (hit) return hit.h
  }
  return ''
}

export default function ImportModal({ open, onClose, products = [] }) {
  const fileRef = useRef(null)
  const [rows, setRows] = useState(null)
  const [headers, setHeaders] = useState([])
  const [map, setMap] = useState({})
  const [fileName, setFileName] = useState('')
  const [parsing, setParsing] = useState(false)
  const [skipExisting, setSkipExisting] = useState(true)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  const existingNames = useMemo(() => new Set(products.map((p) => normalize(p.name))), [products])

  function reset() {
    setRows(null); setHeaders([]); setMap({}); setFileName(''); setError(''); setImporting(false); setParsing(false)
  }

  async function onPick(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setParsing(true)
    setError('')
    try {
      const result = await readSpreadsheet(file)
      const list = (result?.rows || []).filter((r) => r && Object.values(r).some((v) => String(v ?? '').trim() !== ''))
      if (!list.length) {
        setError('لم أجد بيانات في الملف. تأكد أنه يحتوي صف عنوان وصفوف منتجات.')
        setParsing(false)
        return
      }
      const heads = Object.keys(list[0] || {})
      const nextMap = {}
      for (const f of FIELDS) nextMap[f.key] = detect(heads, f.patterns)
      setRows(list)
      setHeaders(heads)
      setMap(nextMap)
      setFileName(file.name)
    } catch (e) {
      setError('تعذّر قراءة الملف. جرّب ملف Excel (xlsx) أو CSV.')
    } finally {
      setParsing(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const prepared = useMemo(() => {
    if (!rows) return { ready: [], duplicates: [], skipped: 0, invalid: 0 }
    const seen = new Set()
    const ready = []
    const duplicates = []
    let skipped = 0
    let invalid = 0
    for (const r of rows) {
      const name = String(map.name ? r[map.name] ?? '' : '').trim()
      if (!name) { invalid += 1; continue }
      const key = normalize(name)
      if (seen.has(key)) { duplicates.push(name); continue }
      seen.add(key)
      if (skipExisting && existingNames.has(key)) { skipped += 1; continue }
      ready.push({
        name,
        sku: String(map.sku ? r[map.sku] ?? '' : '').trim(),
        barcode: String(map.barcode ? r[map.barcode] ?? '' : '').trim(),
        category: String(map.category ? r[map.category] ?? '' : '').trim(),
        unit: String(map.unit ? r[map.unit] ?? '' : '').trim() || 'قطعة',
        qty: parseNum(map.qty ? r[map.qty] : 0),
        minQty: parseNum(map.minQty ? r[map.minQty] : 0),
      })
    }
    return { ready, duplicates, skipped, invalid }
  }, [rows, map, skipExisting, existingNames])

  async function doImport() {
    if (!prepared.ready.length) { setError('لا توجد صفوف جاهزة للاستيراد'); return }
    setImporting(true)
    setError('')
    let done = 0
    try {
      for (let i = 0; i < prepared.ready.length; i += 400) {
        const chunk = prepared.ready.slice(i, i + 400)
        await db.insertMany('products', chunk)
        done += chunk.length
      }
      toast(`تم استيراد ${fmtNum(done)} منتج`)
      reset()
      onClose?.()
    } catch (e) {
      setError(
        done > 0
          ? `تم استيراد ${fmtNum(done)} منتج من ${fmtNum(prepared.ready.length)}، وتوقف الباقي. جرّب لاحقاً.`
          : (e?.say || e?.message || 'تعذّر الاستيراد، حاول مرة أخرى'),
      )
    } finally {
      setImporting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => { reset(); onClose?.() }}
      title="استيراد من ملف إكسل"
      subtitle="ارفع ملفك وسيطابق التطبيق الأعمدة تلقائياً"
      width="lg"
      footer={
        rows ? (
          <div className="flex gap-2">
            <button className="btn btn-ghost flex-1" onClick={reset} disabled={importing}>ملف آخر</button>
            <button className="btn btn-primary flex-[1.4]" onClick={doImport} disabled={importing || !prepared.ready.length}>
              {importing ? 'جارٍ الاستيراد…' : `استيراد ${fmtNum(prepared.ready.length)} منتج`}
            </button>
          </div>
        ) : null
      }
    >
      {!rows ? (
        <div className="space-y-3">
          <button
            onClick={() => fileRef.current?.click()}
            className="w-full rounded-2xl border-2 border-dashed border-primary/20 bg-white px-4 py-10 flex flex-col items-center gap-2 text-primary/70"
          >
            <Upload size={26} className="text-primary/50" />
            <span className="font-semibold text-sm">{parsing ? 'جارٍ قراءة الملف…' : 'اختر ملف إكسل أو CSV'}</span>
            <span className="text-[11.5px] text-primary/40">xlsx · csv — أول صف يجب أن يحتوي أسماء الأعمدة</span>
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={onPick} className="hidden" />
          <div className="rounded-2xl bg-primary/[0.05] p-3.5 text-[12.5px] text-primary/60 leading-relaxed">
            <p className="font-semibold text-primary/75 mb-1 flex items-center gap-1.5"><FileSpreadsheet size={14} /> أعمدة يتعرّف عليها التطبيق</p>
            <p>اسم المنتج · الكمية · الكود · الباركود · الوحدة · حد التنبيه · التصنيف. أي عمود آخر يُهمل.</p>
            <p className="mt-1.5">الكميات المستوردة تُسجَّل كرصيد افتتاحي للمنتجات.</p>
          </div>
          {error ? <p className="text-[12.5px] text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">{error}</p> : null}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-primary/[0.05] px-3.5 py-2.5">
            <p className="text-[12.5px] font-semibold text-primary/75 truncate">{fileName}</p>
            <p className="text-[11.5px] text-primary/50 shrink-0">{fmtNum(rows.length)} صف</p>
          </div>

          <div>
            <p className="label">مطابقة الأعمدة</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {FIELDS.map((f) => (
                <div key={f.key}>
                  <p className="text-[11.5px] text-primary/55 mb-1">
                    {f.label}{f.required ? <span className="text-[#b3261e]"> *</span> : null}
                  </p>
                  <select
                    className="field !py-2 !min-h-0 !text-[13px]"
                    value={map[f.key] || ''}
                    onChange={(e) => setMap((m) => ({ ...m, [f.key]: e.target.value }))}
                  >
                    <option value="">— بدون —</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-[12.5px] text-primary/70">
            <input type="checkbox" checked={skipExisting} onChange={(e) => setSkipExisting(e.target.checked)} className="w-4 h-4 accent-[#0f4c43]" />
            تجاهل المنتجات الموجودة مسبقاً بنفس الاسم
          </label>

          {prepared.ready.length > 0 ? (
            <div className="rounded-2xl border border-primary/10 overflow-hidden">
              <div className="px-3 py-2 bg-primary/[0.04] text-[11.5px] font-semibold text-primary/60">معاينة أول صفوف</div>
              <div className="divide-y divide-primary/5">
                {prepared.ready.slice(0, 4).map((p, i) => (
                  <div key={i} className="px-3 py-2 flex items-center justify-between gap-3 text-[12.5px]">
                    <span className="truncate text-primary/80">{p.name}</span>
                    <span className="num shrink-0 text-primary/60">{fmtNum(p.qty)} {p.unit}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-primary/50">
            <span>جاهز: <b className="text-primary/75 num">{fmtNum(prepared.ready.length)}</b></span>
            {prepared.skipped > 0 ? <span>موجود مسبقاً: <b className="num">{fmtNum(prepared.skipped)}</b></span> : null}
            {prepared.duplicates.length > 0 ? <span>مكرر في الملف: <b className="num">{fmtNum(prepared.duplicates.length)}</b></span> : null}
            {prepared.invalid > 0 ? <span>بدون اسم: <b className="num">{fmtNum(prepared.invalid)}</b></span> : null}
          </div>

          {!map.name ? (
            <p className="flex items-center gap-2 text-[12.5px] text-[#b4622a] bg-[#b4622a]/10 rounded-xl px-3 py-2">
              <AlertTriangle size={15} /> اختر عمود اسم المنتج لإكمال الاستيراد.
            </p>
          ) : null}
          {error ? <p className="text-[12.5px] text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">{error}</p> : null}
        </div>
      )}
    </Modal>
  )
}
