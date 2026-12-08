import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Search,
  Plus,
  Minus,
  Pencil,
  FileUp,
  PackagePlus,
  AlertTriangle,
  Boxes,
  ScanLine,
  Barcode,
  X,
  Layers,
  StickyNote,
  Tag,
  FileText,
  FileSpreadsheet,
  ClipboardList,
  Loader2,
} from 'lucide-react'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import { downloadLocalExcel, saveBlobFile } from '../lib/localExcel'
import { createPdfBlobFromElement } from '../lib/pdfReport'
import ProductModal from '../components/ProductModal'
import MovementModal from '../components/MovementModal'
import ImportModal from '../components/ImportModal'
import LabelModal from '../components/LabelModal'
import ScanModal from '../components/ScanModal'
import Confirm from '../components/Confirm'
import { toast } from '../components/Toast'
import { findByCode, fmtDate, fmtNum, isLow, minOf, qtyOf, statusOf, todayStr, unitOf } from '../utils'

const FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'available', label: 'متوفر' },
  { key: 'low', label: 'منخفض' },
  { key: 'out', label: 'منتهي' },
]

const SECTION_FILTERS = [
  { key: 'all', label: 'كل الأقسام' },
  { key: 'pvc', label: 'PVC' },
  { key: 'pumps', label: 'مضخات' },
  { key: 'others', label: 'باقي الأصناف' },
]

function detectSection(product) {
  const code = String(product?.barcode || product?.sku || '').trim().toUpperCase()
  const cat = String(product?.category || '').trim().toLowerCase()
  const name = String(product?.name || '').trim().toLowerCase()

  if (
    code.startsWith('PVC-') ||
    code.startsWith('PVC_') ||
    cat.includes('pvc') ||
    cat.includes('بي في سي') ||
    cat.includes('بي فى سي') ||
    name.includes('pvc')
  ) {
    return 'pvc'
  }

  if (
    code.startsWith('PMP-') ||
    code.startsWith('PUMP-') ||
    code.startsWith('PMP_') ||
    code.startsWith('PUMP_') ||
    cat.includes('مضخ') ||
    cat.includes('pump') ||
    name.includes('مضخ') ||
    name.includes('pump')
  ) {
    return 'pumps'
  }

  return 'others'
}

function sectionMeta(sectionKey) {
  if (sectionKey === 'pvc') {
    return {
      key: 'pvc',
      label: 'PVC',
      fileSlug: 'PVC',
      badgeClass: 'bg-[#1b6ca8]/10 text-[#1b6ca8] border-[#1b6ca8]/20',
    }
  }
  if (sectionKey === 'pumps') {
    return {
      key: 'pumps',
      label: 'مضخات',
      fileSlug: 'مضخات',
      badgeClass: 'bg-[#0f766e]/10 text-[#0f766e] border-[#0f766e]/20',
    }
  }
  if (sectionKey === 'others') {
    return {
      key: 'others',
      label: 'باقي الأصناف',
      fileSlug: 'باقي-الأصناف',
      badgeClass: 'bg-primary/7 text-primary/70 border-primary/12',
    }
  }
  return {
    key: 'all',
    label: 'كامل المستودع',
    fileSlug: 'كامل-المستودع',
    badgeClass: 'bg-primary/7 text-primary/70 border-primary/12',
  }
}

function cartonSizeOf(product) {
  const raw =
    product?.unitsPerCarton ??
    product?.perCarton ??
    product?.cartonQty ??
    product?.itemsPerCarton ??
    0
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function formatCartonsEquivalent(qty, cartonSize) {
  if (!cartonSize || cartonSize <= 0) return ''
  const exact = Number(qty || 0) / cartonSize
  const rounded =
    Math.abs(exact - Math.round(exact)) < 0.001
      ? String(Math.round(exact))
      : exact.toFixed(2).replace(/\.?0+$/, '')
  return `${fmtNum(rounded)} كرتونة`
}

function SectionInventoryPdfSheet({ sheetRef, sectionKey, items, dayStr }) {
  const sec = sectionMeta(sectionKey)

  const summary = useMemo(() => {
    let totalQty = 0
    let totalCartonsExact = 0
    let lowCount = 0
    let outCount = 0

    for (const p of items || []) {
      const q = qtyOf(p)
      const cSize = cartonSizeOf(p)
      totalQty += q
      if (cSize > 0) totalCartonsExact += q / cSize
      if (q <= 0) outCount += 1
      else if (isLow(p)) lowCount += 1
    }

    const totalCartonsDisplay =
      totalCartonsExact > 0
        ? Math.abs(totalCartonsExact - Math.round(totalCartonsExact)) < 0.001
          ? fmtNum(Math.round(totalCartonsExact))
          : fmtNum(Number(totalCartonsExact.toFixed(2)))
        : '—'

    return {
      itemsCount: (items || []).length,
      totalQty,
      totalCartonsDisplay,
      lowCount,
      outCount,
      availableCount: Math.max(0, (items || []).length - lowCount - outCount),
    }
  }, [items])

  return (
    <div
      style={{
        position: 'fixed',
        left: '-99999px',
        top: '0',
        width: '960px',
        pointerEvents: 'none',
        opacity: 0,
      }}
      aria-hidden="true"
    >
      <div ref={sheetRef} dir="rtl" className="bg-white text-[#111111] p-4 space-y-3">
        <div className="border-b-2 border-[#0f4c43] pb-2.5 flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display font-extrabold text-[18px] text-[#0f4c43]">
              كشف جرد قسم {sec.label}
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              تاريخ الجرد: {fmtDate(dayStr + 'T00:00:00')} ({dayStr})
            </p>
          </div>
          <div className="text-left text-[11px] text-gray-600 num space-y-0.5">
            <p>
              عدد الأصناف: <strong className="text-[#0f4c43]">{fmtNum(summary.itemsCount)}</strong>
            </p>
            <p>
              إجمالي العدد: <strong className="text-[#0f4c43]">{fmtNum(summary.totalQty)}</strong>
            </p>
            <p>
              إجمالي الكراتين: <strong className="text-[#0f4c43]">{summary.totalCartonsDisplay}</strong>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
          <div className="rounded-lg border border-gray-200 py-1.5 px-2">
            <span className="text-gray-500">متوفر: </span>
            <strong className="num text-[#1f7a5c]">{fmtNum(summary.availableCount)}</strong>
          </div>
          <div className="rounded-lg border border-gray-200 py-1.5 px-2">
            <span className="text-gray-500">منخفض: </span>
            <strong className="num text-[#b4622a]">{fmtNum(summary.lowCount)}</strong>
          </div>
          <div className="rounded-lg border border-gray-200 py-1.5 px-2">
            <span className="text-gray-500">منتهي: </span>
            <strong className="num text-[#b42318]">{fmtNum(summary.outCount)}</strong>
          </div>
        </div>

        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '11px',
          }}
        >
          <thead style={{ display: 'table-header-group' }}>
            <tr style={{ backgroundColor: '#0f4c43', color: '#ffffff' }}>
              <th style={{ padding: '6px 5px', border: '1px solid #0f4c43', width: '32px', textAlign: 'center' }}>#</th>
              <th style={{ padding: '6px 7px', border: '1px solid #0f4c43', textAlign: 'right' }}>الصنف</th>
              <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'right' }}>الكود</th>
              <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'right' }}>العدد والوحدة</th>
              <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'right' }}>سعة الكرتون</th>
              <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'right' }}>الكراتين</th>
              <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'center' }}>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {(items || []).map((p, idx) => {
              const q = qtyOf(p)
              const st = statusOf(p)
              const cSize = cartonSizeOf(p)
              const cartonsText = formatCartonsEquivalent(q, cSize)
              return (
                <tr
                  key={p.id || idx}
                  style={{
                    breakInside: 'avoid',
                    pageBreakInside: 'avoid',
                    backgroundColor: idx % 2 === 1 ? '#f9faf9' : '#ffffff',
                  }}
                >
                  <td style={{ padding: '5px', border: '1px solid #e2e5e3', textAlign: 'center' }} className="num">
                    {idx + 1}
                  </td>
                  <td style={{ padding: '5px 7px', border: '1px solid #e2e5e3', fontWeight: 700 }}>
                    {p.name}
                    {p.category ? (
                      <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 400, color: '#6b7280' }}>
                        {p.category}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: '5px 6px', border: '1px solid #e2e5e3', color: '#4b5563' }} className="num">
                    {p.barcode || p.sku || '—'}
                  </td>
                  <td style={{ padding: '5px 6px', border: '1px solid #e2e5e3', fontWeight: 700 }} className="num">
                    {fmtNum(q)}{' '}
                    <span style={{ fontWeight: 400, fontSize: '10px', color: '#6b7280' }}>{unitOf(p)}</span>
                  </td>
                  <td style={{ padding: '5px 6px', border: '1px solid #e2e5e3', color: '#374151' }} className="num">
                    {cSize > 0 ? `${fmtNum(cSize)} ${unitOf(p)}` : '—'}
                  </td>
                  <td style={{ padding: '5px 6px', border: '1px solid #e2e5e3', fontWeight: 600, color: '#0f4c43' }} className="num">
                    {cartonsText || '—'}
                  </td>
                  <td
                    style={{
                      padding: '5px 6px',
                      border: '1px solid #e2e5e3',
                      textAlign: 'center',
                      fontWeight: 700,
                      color: st.color,
                    }}
                  >
                    {st.label}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function InventoryExportModal({ open, products, initialSection = 'all', onClose }) {
  const [scope, setScope] = useState('all')
  const [sectionScope, setSectionScope] = useState(initialSection || 'all')
  const [includeCartons, setIncludeCartons] = useState(true)
  const [busy, setBusy] = useState('')
  const sheetRef = useRef(null)

  useEffect(() => {
    if (open) {
      setSectionScope(initialSection || 'all')
      setScope('all')
    }
  }, [open, initialSection])

  const list = useMemo(() => {
    const filteredBySection =
      sectionScope === 'all'
        ? [...(products || [])]
        : (products || []).filter((p) => detectSection(p) === sectionScope)

    const sorted = filteredBySection.sort((a, b) =>
      String(a?.name || '').localeCompare(String(b?.name || ''), 'ar'),
    )
    if (scope === 'shortage') {
      return sorted.filter((p) => qtyOf(p) <= 0 || isLow(p))
    }
    return sorted
  }, [products, sectionScope, scope])

  const summary = useMemo(() => {
    let totalPieces = 0
    let lowCount = 0
    let outCount = 0
    for (const p of list) {
      const q = qtyOf(p)
      totalPieces += q
      if (q <= 0) outCount += 1
      else if (isLow(p)) lowCount += 1
    }
    return {
      itemsCount: list.length,
      totalPieces,
      lowCount,
      outCount,
      availableCount: Math.max(0, list.length - lowCount - outCount),
    }
  }, [list])

  if (!open) return null

  const dayStr = todayStr()
  const secInfo = sectionMeta(sectionScope)
  const scopeLabel =
    scope === 'shortage'
      ? `${secInfo.label} — المنخفض والمنتهي`
      : secInfo.label

  async function exportExcel() {
    if (!list.length) {
      toast('لا توجد أصناف مطابقة للتصدير', 'error')
      return
    }
    setBusy('xlsx')
    try {
      const columns = [
        { header: '#', key: 'idx', align: 'center' },
        { header: 'اسم الصنف', key: 'name' },
        { header: 'الكود / الباركود', key: 'code' },
        { header: 'القسم', key: 'section' },
        { header: 'التصنيف', key: 'category' },
        { header: 'الرصيد الحالي', key: 'qty', align: 'right' },
        { header: 'الوحدة', key: 'unit' },
      ]
      if (includeCartons) {
        columns.push(
          { header: 'سعة الكرتون', key: 'cartonSize', align: 'right' },
          { header: 'المعادل بالكراتين', key: 'cartons' },
        )
      }
      columns.push(
        { header: 'حد التنبيه', key: 'minQty', align: 'right' },
        { header: 'الحالة', key: 'status' },
      )

      const rows = list.map((p, i) => {
        const q = qtyOf(p)
        const cSize = cartonSizeOf(p)
        const st = statusOf(p)
        const sec = sectionMeta(detectSection(p))
        const row = {
          idx: i + 1,
          name: p.name || '',
          code: p.barcode || p.sku || '',
          section: sec.label,
          category: p.category || '',
          qty: q,
          unit: unitOf(p),
          minQty: minOf(p),
          status: st.label,
        }
        if (includeCartons) {
          row.cartonSize = cSize > 0 ? cSize : ''
          row.cartons = cSize > 0 ? formatCartonsEquivalent(q, cSize) : ''
        }
        return row
      })

      const res = await downloadLocalExcel(
        [
          {
            name: 'جرد المستودع',
            columns,
            rows,
          },
          {
            name: 'ملخص الجرد',
            columns: [
              { header: 'البيان', key: 'label' },
              { header: 'القيمة', key: 'value', align: 'right' },
            ],
            rows: [
              { label: 'تاريخ الجرد', value: dayStr },
              { label: 'نطاق الجرد', value: scopeLabel },
              { label: 'عدد الأصناف', value: summary.itemsCount },
              { label: 'إجمالي الكميات', value: summary.totalPieces },
              { label: 'متوفر', value: summary.availableCount },
              { label: 'منخفض', value: summary.lowCount },
              { label: 'منتهي', value: summary.outCount },
            ],
          },
        ],
        `جرد-${secInfo.fileSlug}-${dayStr}.csv`,
      )

      if (res !== 'aborted') {
        toast('تم تجهيز ملف الإكسل بنجاح')
      }
    } catch (e) {
      toast(e?.say || e?.message || 'تعذّر إنشاء ملف الإكسل', 'error')
    } finally {
      setBusy('')
    }
  }

  async function exportPdf() {
    if (!list.length || !sheetRef.current) {
      toast('لا توجد أصناف مطابقة للتصدير', 'error')
      return
    }
    setBusy('pdf')
    const fileName = `جرد-${secInfo.fileSlug}-${dayStr}.pdf`
    try {
      const pdfBlob = await createPdfBlobFromElement(sheetRef.current)
      const res = await saveBlobFile(pdfBlob, fileName, 'application/pdf')
      if (res === 'shared') {
        toast('تم فتح خيارات الحفظ والمشاركة')
      } else if (res !== 'aborted') {
        toast('تم إرسال أمر تنزيل ملف PDF')
      }
    } catch (e) {
      if (e?.name !== 'AbortError') {
        toast(e?.message || 'تعذّر إنشاء ملف PDF', 'error')
      }
    } finally {
      setBusy('')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs grid place-items-center p-3 sm:p-5 overflow-y-auto"
      onClick={() => !busy && onClose()}
    >
      <div
        className="card w-full max-w-3xl p-4 sm:p-5 text-primary rise my-auto space-y-4 max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-primary/10 shrink-0">
          <div>
            <h2 className="font-display font-bold text-[17px]">تصدير جرد المستودع</h2>
            <p className="text-[11.5px] text-primary/55 mt-0.5">
              جاهز للطباعة أو الإرسال إلى إدارة الشركة ({fmtNum(summary.itemsCount)} صنف)
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={() => !busy && onClose()}
            className="w-8 h-8 rounded-lg grid place-items-center text-primary/60 hover:bg-primary/8"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {SECTION_FILTERS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSectionScope(s.key)}
              className={`rounded-full px-3 py-1 text-xs font-semibold border transition ${
                sectionScope === s.key
                  ? 'bg-primary text-white border-transparent'
                  : 'bg-white/80 text-primary/70 border-primary/15 hover:border-primary/30'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="seg">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`seg-btn ${scope === 'all' ? 'seg-btn-on' : ''}`}
            >
              كل أصناف القسم
            </button>
            <button
              type="button"
              onClick={() => setScope('shortage')}
              className={`seg-btn ${scope === 'shortage' ? 'seg-btn-on' : ''}`}
            >
              المنخفض والمنتهي فقط
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-primary/75 cursor-pointer select-none px-1">
            <input
              type="checkbox"
              checked={includeCartons}
              onChange={(e) => setIncludeCartons(e.target.checked)}
              className="rounded border-primary/30 text-primary focus:ring-primary"
            />
            إظهار معادل الكراتين في الجدول
          </label>
        </div>

        <div className="overflow-y-auto flex-1 rounded-xl border border-primary/12 bg-white p-2 sm:p-4">
          <div ref={sheetRef} dir="rtl" className="bg-white text-[#111111] p-2 space-y-3">
            <div className="border-b-2 border-[#0f4c43] pb-2.5 flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-[17px] text-[#0f4c43]">
                  كشف جرد — {scopeLabel}
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  تاريخ الإصدار: {fmtDate(dayStr + 'T00:00:00')} ({dayStr})
                </p>
              </div>
              <div className="text-left text-[11px] text-gray-600 num space-y-0.5">
                <p>
                  عدد الأصناف: <strong className="text-[#0f4c43]">{fmtNum(summary.itemsCount)}</strong>
                </p>
                <p>
                  إجمالي الكميات: <strong className="text-[#0f4c43]">{fmtNum(summary.totalPieces)}</strong>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="rounded-lg border border-gray-200 py-1.5 px-2">
                <span className="text-gray-500">متوفر: </span>
                <strong className="num text-[#1f7a5c]">{fmtNum(summary.availableCount)}</strong>
              </div>
              <div className="rounded-lg border border-gray-200 py-1.5 px-2">
                <span className="text-gray-500">منخفض: </span>
                <strong className="num text-[#b4622a]">{fmtNum(summary.lowCount)}</strong>
              </div>
              <div className="rounded-lg border border-gray-200 py-1.5 px-2">
                <span className="text-gray-500">منتهي: </span>
                <strong className="num text-[#b42318]">{fmtNum(summary.outCount)}</strong>
              </div>
            </div>

            {list.length === 0 ? (
              <p className="py-8 text-center text-xs text-gray-400">
                لا توجد أصناف مطابقة لهذا النطاق.
              </p>
            ) : (
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: '11px',
                }}
              >
                <thead style={{ display: 'table-header-group' }}>
                  <tr style={{ backgroundColor: '#0f4c43', color: '#ffffff' }}>
                    <th style={{ padding: '6px 5px', border: '1px solid #0f4c43', width: '32px', textAlign: 'center' }}>#</th>
                    <th style={{ padding: '6px 7px', border: '1px solid #0f4c43', textAlign: 'right' }}>الصنف</th>
                    <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'right' }}>الكود</th>
                    <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'right' }}>الرصيد</th>
                    {includeCartons ? (
                      <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'right' }}>الكراتين</th>
                    ) : null}
                    <th style={{ padding: '6px 6px', border: '1px solid #0f4c43', textAlign: 'center' }}>الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((p, idx) => {
                    const q = qtyOf(p)
                    const st = statusOf(p)
                    const cSize = cartonSizeOf(p)
                    const cartonsText = formatCartonsEquivalent(q, cSize)
                    const sec = sectionMeta(detectSection(p))
                    return (
                      <tr
                        key={p.id || idx}
                        style={{
                          breakInside: 'avoid',
                          pageBreakInside: 'avoid',
                          backgroundColor: idx % 2 === 1 ? '#f9faf9' : '#ffffff',
                        }}
                      >
                        <td style={{ padding: '5px', border: '1px solid #e2e5e3', textAlign: 'center' }} className="num">
                          {idx + 1}
                        </td>
                        <td style={{ padding: '5px 7px', border: '1px solid #e2e5e3', fontWeight: 700 }}>
                          {p.name}
                          <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 400, color: '#6b7280' }}>
                            {sec.label}{p.category ? ` · ${p.category}` : ''}
                          </span>
                        </td>
                        <td style={{ padding: '5px 6px', border: '1px solid #e2e5e3', color: '#4b5563' }} className="num">
                          {p.barcode || p.sku || '—'}
                        </td>
                        <td style={{ padding: '5px 6px', border: '1px solid #e2e5e3', fontWeight: 700 }} className="num">
                          {fmtNum(q)} <span style={{ fontWeight: 400, fontSize: '10px', color: '#6b7280' }}>{unitOf(p)}</span>
                        </td>
                        {includeCartons ? (
                          <td style={{ padding: '5px 6px', border: '1px solid #e2e5e3', color: '#374151' }} className="num">
                            {cartonsText || '—'}
                          </td>
                        ) : null}
                        <td
                          style={{
                            padding: '5px 6px',
                            border: '1px solid #e2e5e3',
                            textAlign: 'center',
                            fontWeight: 700,
                            color: st.color,
                          }}
                        >
                          {st.label}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="pt-2 border-t border-primary/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => !busy && onClose()}
            disabled={Boolean(busy)}
          >
            إغلاق
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={exportExcel}
            disabled={Boolean(busy) || list.length === 0}
          >
            {busy === 'xlsx' ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />}
            تصدير Excel ({fmtNum(list.length)})
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={exportPdf}
            disabled={Boolean(busy) || list.length === 0}
          >
            {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
            {busy === 'pdf' ? 'جارٍ إنشاء PDF…' : `تنزيل PDF (${fmtNum(list.length)})`}
          </button>
        </div>
      </div>
    </div>
  )
}

function ProductDetailsModal({ product, onClose, onMove, onLabel, onEdit }) {
  if (!product) return null

  const st = statusOf(product)
  const sec = sectionMeta(detectSection(product))
  const q = qtyOf(product)
  const m = minOf(product)
  const cSize = cartonSizeOf(product)
  const cartonsText = formatCartonsEquivalent(q, cSize)
  const noteText = String(product?.note || '').trim()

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
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display font-bold text-[17px] leading-snug break-words">
                {product.name}
              </h2>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                style={{ color: st.color, backgroundColor: st.bg }}
              >
                {st.label}
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${sec.badgeClass}`}>
                {sec.label}
              </span>
            </div>
            <p className="mt-1 text-xs text-primary/50 num">
              {product.barcode ? `باركود ${product.barcode}` : product.sku ? `كود ${product.sku}` : 'بدون باركود'}
              {product.sku && product.barcode ? ` · كود ${product.sku}` : ''}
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

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-primary/5 border border-primary/10 p-3">
            <p className="text-[11px] text-primary/55">الرصيد الحالي</p>
            <p className="num font-display font-extrabold text-2xl text-primary mt-0.5">
              {fmtNum(q)}
            </p>
            <p className="text-[11px] text-primary/50 mt-0.5">{unitOf(product)}</p>
          </div>

          <div className="rounded-xl bg-primary/5 border border-primary/10 p-3">
            <p className="text-[11px] text-primary/55">الكرتون والمعادل</p>
            {cSize > 0 ? (
              <>
                <p className="num font-display font-extrabold text-lg text-primary mt-0.5">
                  يعادل {cartonsText}
                </p>
                <p className="num text-[11px] text-primary/50 mt-0.5">
                  سعة الكرتون: {fmtNum(cSize)} {unitOf(product)}
                </p>
              </>
            ) : (
              <p className="text-xs text-primary/45 mt-1.5">غير محدد</p>
            )}
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/10 px-3 py-2 bg-white/60">
            <span className="flex items-center gap-1.5 text-primary/60">
              <Tag size={14} /> القسم والتصنيف
            </span>
            <span className="font-semibold text-primary">
              {sec.label}{product.category ? ` · ${product.category}` : ''}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/10 px-3 py-2 bg-white/60">
            <span className="flex items-center gap-1.5 text-primary/60">
              <Layers size={14} /> حد التنبيه
            </span>
            <span className="num font-semibold text-primary">
              {m > 0 ? `${fmtNum(m)} ${unitOf(product)}` : 'غير محدد'}
            </span>
          </div>

          <div className="rounded-xl border border-primary/10 px-3 py-2.5 bg-white/60">
            <p className="flex items-center gap-1.5 text-primary/60 mb-1">
              <StickyNote size={14} /> الملاحظات
            </p>
            <p className="text-[12.5px] text-primary leading-relaxed whitespace-pre-wrap break-words">
              {noteText || 'لا توجد ملاحظات مسجّلة لهذا الصنف.'}
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-primary/10 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose()
              onMove('in', product)
            }}
            className="btn btn-ghost text-xs text-[#1f7a5c]"
          >
            <Plus size={14} /> تزويد
          </button>
          <button
            type="button"
            onClick={() => {
              onClose()
              onMove('out', product)
            }}
            className="btn btn-ghost text-xs text-[#b4622a]"
          >
            <Minus size={14} /> سحب
          </button>
          <button
            type="button"
            onClick={() => {
              onClose()
              onLabel(product)
            }}
            className="btn btn-ghost text-xs"
          >
            <Barcode size={14} /> باركود
          </button>
          <button
            type="button"
            onClick={() => {
              onClose()
              onEdit(product)
            }}
            className="btn btn-primary text-xs"
          >
            <Pencil size={14} /> تعديل
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Products() {
  const { data: products, loading } = useLive('products', { order: '-updatedAt' })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [section, setSection] = useState('all')
  const [editing, setEditing] = useState(null)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [presetBarcode, setPresetBarcode] = useState('')
  const [move, setMove] = useState({ open: false, type: 'in', product: null })
  const [importOpen, setImportOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [labelProduct, setLabelProduct] = useState(null)
  const [toDelete, setToDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [exportingSectionPdf, setExportingSectionPdf] = useState(false)
  const sectionSheetRef = useRef(null)

  const sectionCounts = useMemo(() => {
    let pvc = 0
    let pumps = 0
    let others = 0
    for (const p of products) {
      const s = detectSection(p)
      if (s === 'pvc') pvc += 1
      else if (s === 'pumps') pumps += 1
      else others += 1
    }
    return { all: products.length, pvc, pumps, others }
  }, [products])

  const sectionItemsForPdf = useMemo(() => {
    const base =
      section === 'all'
        ? [...(products || [])]
        : (products || []).filter((p) => detectSection(p) === section)
    return base.sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || ''), 'ar'))
  }, [products, section])

  const counts = useMemo(() => {
    const low = products.filter((p) => qtyOf(p) > 0 && isLow(p)).length
    const out = products.filter((p) => qtyOf(p) <= 0).length
    const available = Math.max(0, products.length - low - out)
    const totalQty = products.reduce((a, p) => a + qtyOf(p), 0)
    return { all: products.length, available, low, out, totalQty }
  }, [products])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products
      .filter((p) => (section === 'all' ? true : detectSection(p) === section))
      .filter((p) => (q ? `${p.name || ''} ${p.sku || ''} ${p.barcode || ''} ${p.category || ''}`.toLowerCase().includes(q) : true))
      .filter((p) => {
        if (filter === 'available') return qtyOf(p) > 0 && !isLow(p)
        if (filter === 'low') return qtyOf(p) > 0 && isLow(p)
        if (filter === 'out') return qtyOf(p) <= 0
        return true
      })
  }, [products, search, filter, section])

  useEffect(() => {
    if (formOpen || move.open || importOpen) return
    setEditing(null)
  }, [formOpen, move.open, importOpen])

  function openNew() {
    setEditing(null)
    setPresetBarcode('')
    setFormOpen(true)
  }

  function openEdit(product) {
    setEditing(product)
    setPresetBarcode('')
    setFormOpen(true)
  }

  function onScanned(value) {
    setScanOpen(false)
    const hit = findByCode(products, value)
    if (hit) {
      setMove({ open: true, type: 'out', product: hit })
      toast(`تم العثور على «${hit.name}» — سجّل الكمية المسحوبة`)
      return
    }
    setEditing(null)
    setPresetBarcode(value)
    setFormOpen(true)
    toast('باركود جديد — أضف بيانات المنتج وسيُربط بهذا الباركود')
  }

  async function confirmDelete() {
    if (!toDelete) return
    setDeleting(true)
    try {
      await db.delete('products', toDelete.id)
      toast('حُذف المنتج')
      setToDelete(null)
      setFormOpen(false)
    } catch (e) {
      toast(e?.say || 'تعذّر الحذف', 'error')
    } finally {
      setDeleting(false)
    }
  }

  async function handleQuickSectionPdf() {
    if (exportingSectionPdf) return
    if (!sectionItemsForPdf.length || !sectionSheetRef.current) {
      toast('لا توجد أصناف في هذا القسم لتصديرها', 'error')
      return
    }

    setExportingSectionPdf(true)
    const dayStr = todayStr()
    const secInfo = sectionMeta(section)
    const fileName = `جرد-${secInfo.fileSlug}-${dayStr}.pdf`

    try {
      const pdfBlob = await createPdfBlobFromElement(sectionSheetRef.current)
      const res = await saveBlobFile(pdfBlob, fileName, 'application/pdf')
      if (res === 'shared') {
        toast(`تم فتح خيارات مشاركة وحفظ جرد ${secInfo.label}`)
      } else if (res !== 'aborted') {
        toast(`تم تنزيل ملف PDF لجرد قسم ${secInfo.label}`)
      }
    } catch (e) {
      if (e?.name !== 'AbortError') {
        toast(e?.message || 'تعذّر إنشاء ملف PDF للقسم', 'error')
      }
    } finally {
      setExportingSectionPdf(false)
    }
  }

  const activeSectionMeta = sectionMeta(section)

  return (
    <div className="max-w-6xl mx-auto w-full px-4 md:px-8 py-4 md:py-6">
      <div className="hero-panel px-5 py-4 md:py-5 rise">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-[11px] text-white/55">أصناف على الرف</p>
            <p className="num font-display text-[32px] md:text-[36px] font-extrabold text-white leading-none mt-1">
              {fmtNum(counts.all)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="chip bg-white/12 text-white/85 border border-white/15">
                إجمالي القطع {fmtNum(counts.totalQty)}
              </span>
              {counts.low + counts.out > 0 ? (
                <span className="chip bg-[#E8C88B]/20 text-[#F6E3BE] border border-[#E8C88B]/30">
                  <AlertTriangle size={11} /> {fmtNum(counts.low + counts.out)} تحتاج تزويد
                </span>
              ) : (
                <span className="chip bg-white/12 text-white/85 border border-white/15">كل الأرصدة بخير</span>
              )}
            </div>
          </div>
          <div className="flex gap-2">
            <div className="hero-pill px-3.5 py-2 text-center">
              <p className="text-[10px] text-white/55">متوفر</p>
              <p className="num font-display text-[17px] font-bold text-white leading-tight">
                {fmtNum(counts.available)}
              </p>
            </div>
            <div className="hero-pill px-3.5 py-2 text-center">
              <p className="text-[10px] text-white/55">منخفض</p>
              <p className="num font-display text-[17px] font-bold text-[#F6E3BE] leading-tight">{fmtNum(counts.low)}</p>
            </div>
            <div className="hero-pill px-3.5 py-2 text-center">
              <p className="text-[10px] text-white/55">منتهي</p>
              <p className="num font-display text-[17px] font-bold text-[#FFB4A8] leading-tight">{fmtNum(counts.out)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1 md:max-w-sm">
          <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-primary/35" />
          <input
            className="field !ps-9"
            placeholder="ابحث بالاسم أو الكود أو الباركود…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="btn btn-ghost flex-1 md:flex-none" onClick={() => setScanOpen(true)}>
            <ScanLine size={16} /> مسح
          </button>
          <button
            className="btn btn-ghost flex-1 md:flex-none"
            onClick={() => setExportOpen(true)}
            disabled={products.length === 0}
          >
            <ClipboardList size={16} /> جرد المستودع
          </button>
          <button className="btn btn-ghost flex-1 md:flex-none" onClick={() => setImportOpen(true)}>
            <FileUp size={16} /> إكسل
          </button>
          <button className="btn btn-primary flex-1 md:flex-none" onClick={openNew}>
            <PackagePlus size={16} /> منتج جديد
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SECTION_FILTERS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold border transition ${
                section === s.key
                  ? 'bg-primary text-white border-transparent shadow-md shadow-primary/25'
                  : 'bg-white/85 text-primary/65 border-primary/12 hover:border-primary/25 hover:text-primary'
              }`}
            >
              {s.label} <span className="num opacity-75">{fmtNum(sectionCounts[s.key])}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleQuickSectionPdf}
          disabled={exportingSectionPdf || sectionItemsForPdf.length === 0}
          className="btn btn-primary text-xs py-1.5 px-3.5 shrink-0"
        >
          {exportingSectionPdf ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <FileText size={14} />
          )}
          {exportingSectionPdf
            ? 'جارٍ تنزيل PDF…'
            : `تنزيل PDF ${activeSectionMeta.label} (${fmtNum(sectionItemsForPdf.length)})`}
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold border transition ${
              filter === f.key
                ? 'bg-primary/12 text-primary border-primary/25'
                : 'bg-white/65 text-primary/55 border-primary/10 hover:border-primary/20 hover:text-primary'
            }`}
          >
            {f.label} <span className="num opacity-70">{fmtNum(counts[f.key])}</span>
          </button>
        ))}
        {counts.low + counts.out > 0 ? (
          <span className="shrink-0 flex items-center gap-1 text-[11.5px] text-[#b4622a] bg-[#b4622a]/10 rounded-full px-2.5 py-1">
            <AlertTriangle size={12} /> {fmtNum(counts.low + counts.out)} تحتاج تزويد
          </span>
        ) : null}
      </div>

      {loading ? (
        <p className="py-16 text-center text-sm text-primary/40">جارٍ تحميل المنتجات…</p>
      ) : products.length === 0 ? (
        <div className="card mt-6 p-8 text-center rise-2">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/8 grid place-items-center text-primary/50">
            <Boxes size={22} />
          </div>
          <h3 className="mt-3 font-display font-bold text-primary">رفّك فاضي</h3>
          <p className="mt-1 text-[13px] text-primary/55 leading-relaxed">
            أضف أول منتج، أو ارفع ملف الإكسل الذي لديك وسيُقرأ ويُضاف تلقائياً.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button className="btn btn-ghost" onClick={() => setImportOpen(true)}><FileUp size={15} /> استيراد ملف</button>
            <button className="btn btn-primary" onClick={openNew}><PackagePlus size={15} /> إضافة منتج</button>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <p className="py-14 text-center text-sm text-primary/45">لا منتجات مطابقة لهذا البحث أو التصنيف.</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {shown.map((p) => {
            const st = statusOf(p)
            const sec = sectionMeta(detectSection(p))
            const q = qtyOf(p)
            const m = minOf(p)
            const cSize = cartonSizeOf(p)
            const cartonsText = formatCartonsEquivalent(q, cSize)
            const pct = m > 0 ? Math.min(100, Math.round((q / (m * 2)) * 100)) : 100
            return (
              <div key={p.id} className="card card-hover p-4 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedProduct(p)}
                      className="text-start font-display font-bold text-[15px] text-primary leading-snug break-words hover:underline cursor-pointer"
                    >
                      {p.name}
                    </button>
                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${sec.badgeClass}`}>
                        {sec.label}
                      </span>
                      <span className="text-[11px] text-primary/45 truncate num">
                        {p.barcode ? `باركود ${p.barcode}` : p.sku ? `كود ${p.sku}` : 'بدون باركود'}
                        {p.category ? ` · ${p.category}` : ''}
                      </span>
                    </div>
                  </div>
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                    style={{ color: st.color, backgroundColor: st.bg }}
                  >
                    {st.label}
                  </span>
                </div>

                <div className="mt-3 flex items-end justify-between gap-2">
                  <div>
                    <p className="num font-display text-3xl font-extrabold text-primary leading-none">{fmtNum(q)}</p>
                    <p className="text-[11px] text-primary/40 mt-1">
                      {unitOf(p)}
                      {cSize > 0 ? ` · الكرتون = ${fmtNum(cSize)}` : ''}
                    </p>
                    {cartonsText ? (
                      <p className="num text-[11px] font-semibold text-primary/65 mt-0.5">
                        يعادل {cartonsText}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      aria-label="تزويد"
                      onClick={() => setMove({ open: true, type: 'in', product: p })}
                      className="w-10 h-10 grid place-items-center rounded-xl bg-[#1f7a5c]/10 text-[#1f7a5c] active:scale-95 transition"
                    >
                      <Plus size={17} />
                    </button>
                    <button
                      type="button"
                      aria-label="سحب"
                      onClick={() => setMove({ open: true, type: 'out', product: p })}
                      className="w-10 h-10 grid place-items-center rounded-xl bg-[#b4622a]/12 text-[#b4622a] active:scale-95 transition"
                    >
                      <Minus size={17} />
                    </button>
                    <button
                      type="button"
                      aria-label="باركود وملصقات"
                      onClick={() => setLabelProduct(p)}
                      className="w-10 h-10 grid place-items-center rounded-xl bg-primary/7 text-primary/70 active:scale-95 transition"
                    >
                      <Barcode size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label="تعديل"
                      onClick={() => openEdit(p)}
                      className="w-10 h-10 grid place-items-center rounded-xl bg-primary/7 text-primary/70 active:scale-95 transition"
                    >
                      <Pencil size={15} />
                    </button>
                  </div>
                </div>

                {m > 0 ? (
                  <div className="mt-3">
                    <div className="h-1.5 rounded-full bg-primary/8 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: st.color }} />
                    </div>
                    <p className="mt-1 text-[10.5px] text-primary/40">حد التنبيه {fmtNum(m)}</p>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      <SectionInventoryPdfSheet
        sheetRef={sectionSheetRef}
        sectionKey={section}
        items={sectionItemsForPdf}
        dayStr={todayStr()}
      />

      <InventoryExportModal
        open={exportOpen}
        products={products}
        initialSection={section}
        onClose={() => setExportOpen(false)}
      />

      <ProductDetailsModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onMove={(type, product) => setMove({ open: true, type, product })}
        onLabel={(product) => setLabelProduct(product)}
        onEdit={(product) => openEdit(product)}
      />

      <ProductModal
        open={formOpen}
        product={editing}
        presetBarcode={presetBarcode}
        onClose={() => { setFormOpen(false); setEditing(null); setPresetBarcode('') }}
        onRequestDelete={(p) => setToDelete(p)}
      />

      <MovementModal
        open={move.open}
        products={products}
        presetType={move.type}
        presetProduct={move.product}
        onClose={() => setMove({ open: false, type: 'in', product: null })}
      />

      <LabelModal
        open={Boolean(labelProduct)}
        product={labelProduct}
        onClose={() => setLabelProduct(null)}
      />

      <ScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={onScanned}
        title="مسح باركود"
        subtitle="امسح المنتج لتسجيل سحبه فوراً"
      />

      <ImportModal
        open={importOpen}
        products={products}
        onClose={() => setImportOpen(false)}
      />

      <Confirm
        open={Boolean(toDelete)}
        danger
        busy={deleting}
        title="حذف المنتج"
        message={`حذف «${toDelete?.name || ''}» من الرف. سجل الحركات السابقة يبقى كما هو.`}
        confirmLabel="حذف"
        onCancel={() => setToDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  )
}
