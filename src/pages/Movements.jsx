import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ClipboardCheck,
  Plus,
  History,
  RotateCcw,
  Undo2,
  Wrench,
  X,
  FileText,
  StickyNote,
  Clock,
  Layers,
  Download,
  Loader2,
} from 'lucide-react'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import { createPdfBlobFromElement } from '../lib/pdfReport'
import MovementModal from '../components/MovementModal'
import Confirm from '../components/Confirm'
import { toast } from '../components/Toast'
import { MOVE_TYPES, dayLabel, daysAgoStr, dirOf, fmtDate, fmtNum, fmtTime, num, todayStr } from '../utils'

const BANNER_SRC = '/clean-water-banner.jpg'

const ICONS = { in: ArrowDownLeft, out: ArrowUpRight, count: ClipboardCheck, return: RotateCcw, issue: Wrench }

/** سطر توضيحي أسفل كل حركة: الوقت + الجهة/الملاحظة + رقم الفاتورة */
function moveLine(m, doc) {
  const parts = [fmtTime(m.at || m.createdAt)]
  const note = String(m.note || '').trim()
  const party = String(m.party || doc?.party || '').trim()
  const docNo = String(m.docNo || doc?.docNo || '').trim()

  if (party) parts.push(`الجهة: ${party}`)
  if (note) {
    parts.push(note)
  } else if (!party && (m.type === 'issue' || (m.docId && dirOf(m.type) === -1))) {
    parts.push('صرف إلى قسم الصيانة')
  } else if (!party && m.type === 'return') {
    parts.push('إرجاع من التركيب')
  }
  if (docNo && !parts.join(' ').includes(docNo)) parts.push(`فاتورة ${docNo}`)
  return parts.join(' · ')
}

function BatchMovementPdfModal({ batch, onClose }) {
  const printRef = useRef(null)
  const [downloading, setDownloading] = useState(false)
  const [bannerOk, setBannerOk] = useState(true)

  if (!batch || !Array.isArray(batch.items) || batch.items.length === 0) return null

  const isCount = batch.type === 'count'
  const t = MOVE_TYPES[batch.type] || MOVE_TYPES.out
  const rawDate = batch.at || new Date().toISOString()

  async function handleDownloadBatchPdf() {
    if (!printRef.current || downloading) return
    setDownloading(true)
    try {
      const pdfBlob = await createPdfBlobFromElement(printRef.current)
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('تعذّر قراءة ملف PDF'))
        reader.readAsDataURL(pdfBlob)
      })

      const safeDay = String(batch.day || todayStr()).replace(/[^\d-]+/g, '')
      const fileName = `عملية-${batch.typeLabel || 'مخزون'}_${batch.items.length}-أصناف_${safeDay}.pdf`
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = fileName
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()

      toast('تم تنزيل ملف PDF الموحّد للعملية')
    } catch (e) {
      toast(e?.message || e?.say || 'تعذّر إنشاء ملف PDF', 'error')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs grid place-items-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-2xl p-5 text-primary rise my-auto space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-primary/10">
          <div>
            <h2 className="font-display font-bold text-[16px]">
              تقرير عملية {batch.typeLabel || 'مخزون'} ({fmtNum(batch.items.length)} أصناف)
            </h2>
            <p className="text-xs text-primary/55 mt-0.5">
              ملف PDF موحّد لجميع الأصناف المسجّلة في هذه العملية
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="w-8 h-8 rounded-lg grid place-items-center text-primary/60 hover:bg-primary/8 shrink-0"
          >
            <X size={17} />
          </button>
        </div>

        <div ref={printRef} className="bg-white rounded-2xl p-4 border border-primary/10 space-y-3.5">
          {bannerOk ? (
            <div className="w-full overflow-hidden rounded-xl border border-primary/10">
              <img
                src={BANNER_SRC}
                alt="Clean Water"
                className="w-full h-14 object-cover block"
                onError={() => setBannerOk(false)}
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/10 pb-2.5">
            <div>
              <p className="font-display font-extrabold text-[15px] text-primary">
                بيان عملية {batch.typeLabel || 'مخزون'} متعددة الأصناف
              </p>
              <p className="text-xs font-semibold mt-0.5" style={{ color: t.color }}>
                عدد الأصناف: {fmtNum(batch.items.length)}
              </p>
            </div>
            <div className="text-xs text-primary/65 num">
              {`${fmtDate(rawDate)} · ${fmtTime(rawDate)}`}
            </div>
          </div>

          {(batch.party || batch.note) ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {batch.party ? (
                <div className="rounded-xl border border-primary/10 px-3 py-2 bg-white">
                  <span className="text-primary/55">الجهة / المستلم: </span>
                  <strong className="text-primary">{batch.party}</strong>
                </div>
              ) : null}
              {batch.note ? (
                <div className="rounded-xl border border-primary/10 px-3 py-2 bg-white">
                  <span className="text-primary/55">ملاحظات: </span>
                  <strong className="text-primary">{batch.note}</strong>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-xl border border-primary/12">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-primary/6 text-primary border-b border-primary/12">
                  <th className="py-2 px-2.5 font-bold">#</th>
                  <th className="py-2 px-2.5 font-bold">الصنف</th>
                  <th className="py-2 px-2.5 font-bold">الكمية</th>
                  <th className="py-2 px-2.5 font-bold">الرصيد قبل</th>
                  <th className="py-2 px-2.5 font-bold">{isCount ? 'الفارق' : 'الرصيد بعد'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/8">
                {batch.items.map((item, idx) => {
                  const beforeVal = num(item.before)
                  const afterVal = num(item.after)
                  const diffVal = item.diff !== undefined ? num(item.diff) : afterVal - beforeVal
                  return (
                    <tr key={item.id || `${item.productId}-${idx}`} className="bg-white">
                      <td className="py-2 px-2.5 num text-primary/60">{idx + 1}</td>
                      <td className="py-2 px-2.5 font-semibold text-primary">{item.productName || 'منتج'}</td>
                      <td className="py-2 px-2.5 num font-bold" style={{ color: t.color }}>
                        {fmtNum(item.qty)} <span className="text-[10.5px] font-normal text-primary/50">{item.unit || ''}</span>
                      </td>
                      <td className="py-2 px-2.5 num text-primary/75">{fmtNum(beforeVal)}</td>
                      <td className="py-2 px-2.5 num font-bold text-primary">
                        {isCount ? (
                          <span style={{ color: diffVal > 0 ? '#1f7a5c' : diffVal < 0 ? '#b3261e' : '#0f4c43' }}>
                            {diffVal > 0 ? `+${fmtNum(diffVal)}` : fmtNum(diffVal)}
                          </span>
                        ) : (
                          fmtNum(afterVal)
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="pt-2 border-t border-primary/10 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleDownloadBatchPdf}
            disabled={downloading}
            className="btn text-xs text-white"
            style={{ backgroundColor: '#1f7a5c' }}
          >
            {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>تنزيل PDF موحّد</span>
          </button>
          <button type="button" onClick={onClose} className="btn btn-primary text-xs" disabled={downloading}>
            إغلاق
          </button>
        </div>
      </div>
    </div>
  )
}

function MovementDetailsModal({ movement, doc, batchMoves = [], onClose, onRequestUndo, onOpenBatch }) {
  const printRef = useRef(null)
  const [downloading, setDownloading] = useState(false)
  const [bannerOk, setBannerOk] = useState(true)

  if (!movement) return null

  const t = MOVE_TYPES[movement.type] || MOVE_TYPES.in
  const Icon = ICONS[movement.type] || ArrowDownLeft
  const sign = dirOf(movement.type) === 1 ? '+' : dirOf(movement.type) === -1 ? '−' : '='
  const rawDate = movement.at || movement.createdAt || ''
  const party = String(movement.party || doc?.party || '').trim()
  const docNo = String(movement.docNo || doc?.docNo || '').trim()
  const note = String(movement.note || '').trim()
  const hasSiblingBatch = movement.batchId && batchMoves.length > 1

  async function handleDownloadPdf() {
    if (!printRef.current || downloading) return
    setDownloading(true)
    try {
      const pdfBlob = await createPdfBlobFromElement(printRef.current)
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('تعذّر قراءة ملف PDF'))
        reader.readAsDataURL(pdfBlob)
      })

      const safeName = String(movement.productName || 'حركة').replace(/[^\w\u0600-\u06FF-]+/g, '_')
      const safeDay = String(movement.day || todayStr()).replace(/[^\d-]+/g, '')
      const fileName = `تفاصيل-حركة_${safeName}_${safeDay}.pdf`
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = fileName
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()

      toast('تم إرسال أمر تنزيل تفاصيل الحركة PDF')
    } catch (e) {
      toast(e?.message || e?.say || 'تعذّر إنشاء ملف PDF', 'error')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs grid place-items-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-md p-5 text-primary rise my-auto space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-primary/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-10 h-10 rounded-xl grid place-items-center shrink-0"
              style={{ backgroundColor: t.bg, color: t.color }}
            >
              <Icon size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-[16px] leading-snug break-words">
                {movement.productName || 'منتج'}
              </h2>
              <p className="text-xs font-semibold mt-0.5" style={{ color: t.color }}>
                {t.label || movement.type}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="w-8 h-8 rounded-lg grid place-items-center text-primary/60 hover:bg-primary/8 shrink-0"
          >
            <X size={17} />
          </button>
        </div>

        <div ref={printRef} className="bg-white rounded-2xl p-3.5 border border-primary/10 space-y-3.5">
          {bannerOk ? (
            <div className="w-full overflow-hidden rounded-xl border border-primary/10">
              <img
                src={BANNER_SRC}
                alt="Clean Water"
                className="w-full h-12 object-cover block"
                onError={() => setBannerOk(false)}
              />
            </div>
          ) : null}

          <div className="border-b border-primary/10 pb-2">
            <p className="font-display font-extrabold text-[15px] text-primary">
              {movement.productName || 'منتج'}
            </p>
            <p className="text-xs font-semibold mt-0.5" style={{ color: t.color }}>
              {t.label || movement.type}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-primary/5 border border-primary/10 p-2.5 text-center">
              <p className="text-[10.5px] text-primary/50">الكمية</p>
              <p className="num font-display font-extrabold text-[16px] mt-0.5" style={{ color: t.color }}>
                {sign}{fmtNum(movement.qty)}
              </p>
              <p className="text-[10.5px] text-primary/45">{movement.unit || ''}</p>
            </div>
            <div className="rounded-xl bg-primary/5 border border-primary/10 p-2.5 text-center">
              <p className="text-[10.5px] text-primary/50">الرصيد قبل</p>
              <p className="num font-display font-bold text-[16px] text-primary/80 mt-0.5">
                {fmtNum(movement.before)}
              </p>
              <p className="text-[10.5px] text-primary/45">{movement.unit || ''}</p>
            </div>
            <div className="rounded-xl bg-primary/5 border border-primary/10 p-2.5 text-center">
              <p className="text-[10.5px] text-primary/50">الرصيد بعد</p>
              <p className="num font-display font-extrabold text-[16px] text-primary mt-0.5">
                {fmtNum(movement.after)}
              </p>
              <p className="text-[10.5px] text-primary/45">{movement.unit || ''}</p>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/10 px-3 py-2 bg-white">
              <span className="flex items-center gap-1.5 text-primary/60">
                <Clock size={14} /> التاريخ والوقت
              </span>
              <span className="num font-semibold text-primary">
                {rawDate ? `${fmtDate(rawDate)} · ${fmtTime(rawDate)}` : '—'}
              </span>
            </div>

            {party ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/10 px-3 py-2 bg-white">
                <span className="flex items-center gap-1.5 text-primary/60">
                  <Layers size={14} /> الجهة / المستفيد
                </span>
                <span className="font-semibold text-primary">{party}</span>
              </div>
            ) : null}

            {docNo ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/10 px-3 py-2 bg-white">
                <span className="flex items-center gap-1.5 text-primary/60">
                  <FileText size={14} /> رقم الفاتورة
                </span>
                <span className="num font-semibold text-primary">{docNo}</span>
              </div>
            ) : null}

            <div className="rounded-xl border border-primary/10 px-3 py-2.5 bg-white">
              <p className="flex items-center gap-1.5 text-primary/60 mb-1">
                <StickyNote size={14} /> الملاحظات
              </p>
              <p className="text-[12.5px] text-primary leading-relaxed whitespace-pre-wrap break-words">
                {note || 'لا توجد ملاحظات مسجّلة على هذه الحركة.'}
              </p>
            </div>
          </div>
        </div>

        {hasSiblingBatch ? (
          <button
            type="button"
            onClick={() => {
              const b = {
                batchId: movement.batchId,
                type: movement.type,
                typeLabel: movement.typeLabel || t.label || movement.type,
                party,
                note,
                day: movement.day || todayStr(),
                at: rawDate,
                items: batchMoves,
              }
              onClose()
              onOpenBatch?.(b)
            }}
            className="btn btn-ghost w-full text-xs border-primary/20"
          >
            <Layers size={14} />
            <span>عرض وتصدير PDF الموحّد للعملية ({fmtNum(batchMoves.length)} أصناف)</span>
          </button>
        ) : null}

        <div className="pt-2 border-t border-primary/10 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose()
              onRequestUndo(movement)
            }}
            className="btn btn-ghost text-xs text-[#b4622a]"
            disabled={downloading}
          >
            <RotateCcw size={14} /> تراجع عن الحركة
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="btn text-xs text-white"
              style={{ backgroundColor: '#1f7a5c' }}
            >
              {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>تنزيل PDF</span>
            </button>
            <button type="button" onClick={onClose} className="btn btn-primary text-xs" disabled={downloading}>
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

const RANGES = [
  { key: 'today', label: 'اليوم' },
  { key: 'week', label: '٧ أيام' },
  { key: 'all', label: 'الكل' },
]

export default function Movements() {
  const [range, setRange] = useState('today')
  const [modal, setModal] = useState({ open: false, type: 'in' })
  const [selectedMove, setSelectedMove] = useState(null)
  const [activeBatch, setActiveBatch] = useState(null)
  const [undoTarget, setUndoTarget] = useState(null)
  const [undoing, setUndoing] = useState(false)
  const [sum, setSum] = useState({ inQty: 0, outQty: 0, count: 0 })

  const { data: products } = useLive('products', { order: 'name' })

  const filters = useMemo(() => {
    if (range === 'today') return { day: todayStr() }
    if (range === 'week') return { day: { gte: daysAgoStr(6) } }
    return {}
  }, [range])

  const { data: moves, loading } = useLive('movements', { filters, order: '-createdAt', limit: 400 })
  const { data: docs } = useLive('maintenance', { order: '-docNo' })

  // فواتير الصيانة: لربط الحركات القديمة التي لم يُحفظ لها وصف
  const docMap = useMemo(() => {
    const map = new Map()
    for (const d of docs || []) {
      if (d?.id) map.set(d.id, d)
      if (d?.docNo) map.set(String(d.docNo), d)
    }
    return map
  }, [docs])

  const batchGroupsMap = useMemo(() => {
    const map = new Map()
    for (const m of moves || []) {
      if (!m?.batchId) continue
      if (!map.has(m.batchId)) map.set(m.batchId, [])
      map.get(m.batchId).push(m)
    }
    return map
  }, [moves])

  useEffect(() => {
    let alive = true
    Promise.all([
      db.sum('movements', 'qty', { ...filters, type: 'in' }),
      db.sum('movements', 'qty', { ...filters, type: 'return' }),
      db.sum('movements', 'qty', { ...filters, type: 'out' }),
      db.sum('movements', 'qty', { ...filters, type: 'issue' }),
      db.count('movements', filters),
    ])
      .then(([i, r, o, s, c]) => {
        if (alive) setSum({ inQty: i || 0, outQty: o || 0, retQty: r || 0, issueQty: s || 0, count: c || 0 })
      })
      .catch(() => {})
    return () => { alive = false }
  }, [filters, moves.length])

  const groups = useMemo(() => {
    const map = new Map()
    for (const m of moves) {
      const key = m.day || (m.at || m.createdAt || '').slice(0, 10)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(m)
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1))
  }, [moves])

  async function doUndo() {
    const m = undoTarget
    if (!m) return
    setUndoing(true)
    try {
      if (m.productId) {
        const currentProduct = await db.get('products', m.productId)
        const currentQty = num(currentProduct?.qty)
        const d = dirOf(m.type)
        const targetQty = d === 0 ? num(m.before) : currentQty - d * num(m.qty)
        if (targetQty < 0) {
          toast('لا يمكن التراجع لأن الرصيد الحالي لا يكفي ولن يُسمح بالرصيد السالب', 'error')
          return
        }
        await db.update('products', m.productId, { qty: targetQty })
      }
      await db.delete('movements', m.id)
      toast('تم التراجع عن الحركة وإرجاع الرصيد')
      setUndoTarget(null)
    } catch (e) {
      toast(e?.say || 'تعذّر التراجع', 'error')
    } finally {
      setUndoing(false)
    }
  }

  return (
    <div className="max-w-4xl mx-auto w-full px-4 md:px-8 py-4 md:py-6">
      <div className="hero-panel px-4 py-4 md:px-5 md:py-5 rise">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-white/55">حركات {RANGES.find((r) => r.key === range)?.label}</p>
            <p className="num font-display text-[30px] md:text-[34px] font-extrabold text-white leading-none mt-1">
              {fmtNum(sum.count)}
            </p>
          </div>
          <button
            onClick={() => setModal({ open: true, type: 'out' })}
            className="btn shrink-0 !min-h-0 !py-2 !px-3.5 !text-[12.5px] text-primary bg-white/95 hover:bg-white"
            style={{ boxShadow: '0 10px 20px -14px rgba(0,0,0,0.5)' }}
          >
            <Plus size={15} /> حركة جديدة
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-4 gap-1.5">
          {[
            { label: 'وارد', value: sum.inQty, tone: '#8FE3C4' },
            { label: 'صادر', value: sum.outQty, tone: '#F6C79A' },
            { label: 'مرتجع', value: sum.retQty || 0, tone: '#A9D6EC' },
            { label: 'صرف صيانة', value: sum.issueQty || 0, tone: '#D4BEEB' },
          ].map((t) => (
            <div key={t.label} className="hero-pill px-2 py-2 text-center">
              <p className="text-[10px] text-white/55 truncate">{t.label}</p>
              <p className="num font-display text-[15px] md:text-[17px] font-bold leading-tight mt-0.5" style={{ color: t.tone }}>
                {fmtNum(t.value)}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="seg">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              className={`seg-btn ${range === r.key ? 'seg-btn-on' : ''}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-primary/40 num">{fmtNum(moves.length)} حركة ظاهرة</p>
      </div>

      {loading ? (
        <p className="py-14 text-center text-sm text-primary/40">جارٍ التحميل…</p>
      ) : moves.length === 0 ? (
        <div className="card mt-4 p-8 text-center rise-2">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/8 grid place-items-center text-primary/50">
            <History size={22} />
          </div>
          <h3 className="mt-3 font-display font-bold text-primary">لا حركات في هذه الفترة</h3>
          <p className="mt-1 text-[13px] text-primary/55">سجّل وارداً أو سحباً، وسيظهر هنا بالترتيب مع الرصيد بعد كل حركة.</p>
          <div className="mt-4 flex justify-center gap-2">
            <button className="btn btn-ghost" onClick={() => setModal({ open: true, type: 'in' })}>
              <ArrowDownLeft size={15} /> تسجيل وارد
            </button>
            <button className="btn btn-primary" onClick={() => setModal({ open: true, type: 'out' })}>
              <ArrowUpRight size={15} /> تسجيل سحب
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          {groups.map(([day, items]) => (
            <div key={day}>
              <div className="flex items-center gap-2 mb-2 px-1">
                <p className="text-[12px] font-bold text-primary/70">{dayLabel(day)}</p>
                <span className="h-px flex-1 bg-primary/10" />
                <p className="text-[11px] text-primary/40 num">{fmtNum(items.length)} حركة</p>
              </div>
              <div className="space-y-2">
                {items.map((m) => {
                  const t = MOVE_TYPES[m.type] || MOVE_TYPES.in
                  const Icon = ICONS[m.type] || ArrowDownLeft
                  const sign = dirOf(m.type) === 1 ? '+' : dirOf(m.type) === -1 ? '−' : '='
                  const linkedDoc = docMap.get(m.docId) || docMap.get(String(m.docNo || ''))
                  const siblingCount = m.batchId ? (batchGroupsMap.get(m.batchId)?.length || 0) : 0
                  return (
                    <div
                      key={m.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedMove(m)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedMove(m)
                        }
                      }}
                      className="card card-hover p-3 flex items-center gap-3 cursor-pointer"
                    >
                      <span
                        className="w-9 h-9 rounded-xl grid place-items-center shrink-0"
                        style={{ backgroundColor: t.bg, color: t.color }}
                      >
                        <Icon size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-[13.5px] font-semibold text-primary truncate">{m.productName || 'منتج'}</p>
                          {siblingCount > 1 ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-primary/8 text-primary/70 shrink-0 num">
                              {fmtNum(siblingCount)} أصناف
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-primary/50 leading-snug break-words">
                          {moveLine(m, linkedDoc)}
                        </p>
                      </div>
                      <div className="text-left shrink-0">
                        <p className="num font-display font-bold text-[15px] leading-tight" style={{ color: t.color }}>
                          {sign}{fmtNum(m.qty)}
                          <span className="text-[10px] font-normal text-primary/40 ms-1">{m.unit || ''}</span>
                        </p>
                        <p className="num text-[10px] text-primary/40">الرصيد {fmtNum(m.after)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setUndoTarget(m)
                        }}
                        aria-label="تراجع"
                        className="w-9 h-9 grid place-items-center rounded-xl bg-primary/6 text-primary/50 shrink-0"
                      >
                        <Undo2 size={15} />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          {range === 'all' && moves.length >= 400 ? (
            <p className="text-center text-[11.5px] text-primary/40">يظهر الأحدث فقط. استخدم التقارير لتصدير كل الحركات.</p>
          ) : null}
        </div>
      )}

      <MovementDetailsModal
        movement={selectedMove}
        doc={selectedMove ? (docMap.get(selectedMove.docId) || docMap.get(String(selectedMove.docNo || ''))) : null}
        batchMoves={selectedMove?.batchId ? (batchGroupsMap.get(selectedMove.batchId) || []) : []}
        onClose={() => setSelectedMove(null)}
        onRequestUndo={(m) => setUndoTarget(m)}
        onOpenBatch={(b) => setActiveBatch(b)}
      />

      <BatchMovementPdfModal
        batch={activeBatch}
        onClose={() => setActiveBatch(null)}
      />

      <MovementModal
        open={modal.open}
        products={products}
        presetType={modal.type}
        onClose={() => setModal({ open: false, type: modal.type })}
        onBatchSaved={(batchSummary) => setActiveBatch(batchSummary)}
      />

      <Confirm
        open={Boolean(undoTarget)}
        busy={undoing}
        danger
        title="التراجع عن الحركة"
        message={
          undoTarget
            ? `سيتم التراجع عن حركة (${MOVE_TYPES[undoTarget.type]?.label || undoTarget.type}) للصنف "${undoTarget.productName || 'منتج'}" بكمية ${fmtNum(undoTarget.qty)} ${undoTarget.unit || ''} وإعادة الرصيد كما كان.`
            : ''
        }
        onCancel={() => setUndoTarget(null)}
        onConfirm={doUndo}
      />
    </div>
  )
}
