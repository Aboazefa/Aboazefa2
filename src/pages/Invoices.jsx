import { useMemo, useRef, useState } from 'react'
import {
  FileText,
  Plus,
  Trash2,
  Eye,
  Download,
  Loader2,
  X,
  CheckCircle2,
  Search,
  Pencil,
  ScanLine,
} from 'lucide-react'
import { useLive } from '../lib/useLive'
import { db } from '../lib/db'
import { createPdfBlobFromElement } from '../lib/pdfReport'
import ScanModal from '../components/ScanModal'
import { toast } from '../components/Toast'
import { findByCode, fmtDate, fmtNum, num, qtyOf, todayStr as utilTodayStr, unitOf } from '../utils'

const BANNER_SRC = '/clean-water-banner.jpg'

function nextInvoiceTitle(existing = []) {
  const nums = existing
    .map((d) => {
      const m = String(d.invoiceTitle || '').match(/(\d+)/)
      return m ? parseInt(m[1], 10) : 0
    })
    .filter((n) => !Number.isNaN(n))
  const next = (nums.length ? Math.max(...nums) : 0) + 1
  return `فاتورة ${String(next).padStart(3, '0')}`
}

function todayStr() {
  return typeof utilTodayStr === 'function'
    ? utilTodayStr()
    : new Date().toISOString().slice(0, 10)
}

function InvoicePreviewModal({ invoice, onClose, onEditInvoice, onApproveDeduct, approving }) {
  const printRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [bannerOk, setBannerOk] = useState(true)

  if (!invoice) return null

  const items = Array.isArray(invoice.items) ? invoice.items : []
  const totalQty = items.reduce((sum, it) => sum + num(it.qty), 0)
  const titleText = String(invoice.invoiceTitle || '').trim() || 'فاتورة زبون'
  const isDeducted = Boolean(invoice.deductedStock)

  async function handleDownloadPdf() {
    if (!printRef.current || busy) return
    setBusy(true)
    try {
      const pdfBlob = await createPdfBlobFromElement(printRef.current)
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('تعذّر قراءة ملف PDF'))
        reader.readAsDataURL(pdfBlob)
      })

      const safeTitle = titleText.replace(/[^\w\u0600-\u06FF-]+/g, '_')
      const safeCustomer = String(invoice.customerName || 'زبون').replace(/[^\w\u0600-\u06FF-]+/g, '_')
      const safeDate = String(invoice.date || todayStr()).replace(/[^\d-]+/g, '')
      const fileName = `${safeTitle}_${safeCustomer}_${safeDate}.pdf`
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = fileName
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()

      toast('تم إرسال أمر تنزيل الفاتورة PDF')
    } catch (e) {
      toast(e?.message || e?.say || 'تعذّر إنشاء ملف PDF', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs grid place-items-center p-3 md:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-2xl p-4 md:p-5 text-primary rise my-auto space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-primary/10">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display font-extrabold text-[17px]">{titleText}</h2>
              {isDeducted ? (
                <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#1f7a5c]/12 text-[#1f7a5c]">
                  مخصوم من المخزون
                </span>
              ) : (
                <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#b4622a]/12 text-[#b4622a]">
                  بانتظار الاعتماد
                </span>
              )}
            </div>
            <p className="text-xs text-primary/50 mt-0.5">{invoice.customerName || 'زبون'}</p>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="w-8 h-8 rounded-lg grid place-items-center text-primary/60 hover:bg-primary/8"
          >
            <X size={17} />
          </button>
        </div>

        <div ref={printRef} className="bg-white rounded-2xl p-4 space-y-4 border border-primary/10">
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

          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-primary/10 pb-3">
            <div>
              <p className="font-display font-extrabold text-[18px] text-primary">
                {titleText}
              </p>
              <p className="text-[13.5px] text-primary/75 mt-0.5">
                الزبون / الجهة: <span className="font-bold text-primary">{invoice.customerName || 'زبون'}</span>
              </p>
            </div>
            <div className="text-start sm:text-end text-xs text-primary/60 space-y-0.5">
              <p className="num">التاريخ: {invoice.date ? fmtDate(`${invoice.date}T00:00:00`) : '—'}</p>
              <p>
                عدد الأصناف: <span className="font-bold text-primary num">{items.length}</span> · إجمالي الكمية:{' '}
                <span className="font-bold text-primary num">{fmtNum(totalQty)}</span>
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-[13px]">
              <thead>
                <tr className="bg-primary/[0.05] text-primary/80 border-b border-primary/12">
                  <th className="py-2 px-2.5 font-bold">#</th>
                  <th className="py-2 px-2.5 font-bold">الصنف</th>
                  <th className="py-2 px-2.5 font-bold">الوحدة</th>
                  <th className="py-2 px-2.5 font-bold">الكمية</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => (
                  <tr key={`${it.productId || 'item'}-${idx}`} className="border-b border-primary/8">
                    <td className="py-2 px-2.5 num text-primary/50">{idx + 1}</td>
                    <td className="py-2 px-2.5 font-semibold text-primary">{it.productName || 'منتج'}</td>
                    <td className="py-2 px-2.5 text-primary/70">{it.unit || '—'}</td>
                    <td className="py-2 px-2.5 num font-bold text-primary">{fmtNum(num(it.qty))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl bg-primary/[0.04] px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="font-bold text-primary/75">إجمالي القطع في الفاتورة</span>
            <span className="font-display font-extrabold text-[15px] text-primary num">{fmtNum(totalQty)}</span>
          </div>

          {invoice.note ? (
            <p className="rounded-xl bg-primary/[0.04] px-3.5 py-2 text-xs text-primary/70">
              ملاحظة: {invoice.note}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-primary/10">
          <button
            type="button"
            onClick={() => onEditInvoice?.(invoice)}
            className="btn btn-ghost text-xs"
          >
            <Plus size={14} />
            <span>إضافة منتج / تعديل</span>
          </button>

          {!isDeducted ? (
            <button
              type="button"
              disabled={approving}
              onClick={() => onApproveDeduct?.(invoice)}
              className="btn text-xs text-white"
              style={{ backgroundColor: '#b4622a' }}
            >
              {approving ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
              <span>{approving ? 'جارٍ الاعتماد…' : 'اعتماد وخصم من المخزون'}</span>
            </button>
          ) : null}

          <button type="button" onClick={onClose} className="btn btn-ghost text-xs">
            إغلاق
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleDownloadPdf}
            className="btn btn-primary text-xs"
            style={{ backgroundColor: '#1f7a5c' }}
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
            <span>تنزيل الفاتورة PDF</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Invoices() {
  const { data: invoices, loading } = useLive('invoices', { order: '-createdAt', limit: 200 })
  const { data: products } = useLive('products', { order: 'name' })

  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [editingInvoice, setEditingInvoice] = useState(null)
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('')
  const [saving, setSaving] = useState(false)
  const [approvingId, setApprovingId] = useState('')
  const [scanRowIndex, setScanRowIndex] = useState(null)

  const [invoiceTitle, setInvoiceTitle] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [date, setDate] = useState(todayStr())
  const [note, setNote] = useState('')
  const [deductStock, setDeductStock] = useState(true)
  const [draftItems, setDraftItems] = useState([
    { productId: '', qty: '', query: '' },
  ])

  const selectedInvoice = useMemo(
    () => (invoices || []).find((inv) => inv.id === selectedInvoiceId) || null,
    [invoices, selectedInvoiceId],
  )

  const productMap = useMemo(() => {
    const map = new Map()
    for (const p of products || []) map.set(p.id, p)
    return map
  }, [products])

  function openNewInvoice() {
    setEditingInvoice(null)
    setInvoiceTitle(nextInvoiceTitle(invoices))
    setCustomerName('')
    setDate(todayStr())
    setNote('')
    setDeductStock(true)
    setScanRowIndex(null)
    setDraftItems([{ productId: '', qty: '', query: '' }])
    setCreateOpen(true)
  }

  function openEditInvoice(inv) {
    if (!inv) return
    setSelectedInvoiceId('')
    setEditingInvoice(inv)
    setInvoiceTitle(String(inv.invoiceTitle || nextInvoiceTitle(invoices)))
    setCustomerName(String(inv.customerName || ''))
    setDate(String(inv.date || todayStr()))
    setNote(String(inv.note || ''))
    setDeductStock(Boolean(inv.deductedStock))
    setScanRowIndex(null)
    const rows = Array.isArray(inv.items) && inv.items.length
      ? inv.items.map((it) => {
          const prod = productMap.get(it.productId)
          return {
            productId: it.productId || '',
            qty: String(num(it.qty)),
            query: prod?.name || it.productName || '',
          }
        })
      : [{ productId: '', qty: '', query: '' }]
    setDraftItems(rows)
    setCreateOpen(true)
  }

  function addRow() {
    setDraftItems((prev) => [...prev, { productId: '', qty: '', query: '' }])
  }

  function removeRow(index) {
    setDraftItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)))
  }

  function updateRow(index, field, value) {
    setDraftItems((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    )
  }

  function selectProductForRow(index, product) {
    if (!product) return
    setDraftItems((prev) =>
      prev.map((row, i) =>
        i === index
          ? {
              ...row,
              productId: product.id,
              query: product.name || '',
            }
          : row
      )
    )
  }

  function handleCodeMatch(rowIndex, rawValue) {
    const hit = findByCode(products || [], rawValue)
    if (hit) {
      selectProductForRow(rowIndex, hit)
      toast(`تم اختيار الصنف: ${hit.name}`)
      return true
    }
    toast(`لا يوجد منتج مطابق للباركود: ${rawValue}`, 'error')
    return false
  }

  function getFilteredProductsForRow(row) {
    const q = String(row?.query || '').trim().toLowerCase()
    if (!q) return (products || []).slice(0, 40)
    return (products || [])
      .filter((p) =>
        `${p.name || ''} ${p.sku || ''} ${p.barcode || ''} ${p.category || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 40)
  }

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return invoices || []
    return (invoices || []).filter((inv) => {
      const title = String(inv.invoiceTitle || '').toLowerCase()
      const cust = String(inv.customerName || '').toLowerCase()
      const invNote = String(inv.note || '').toLowerCase()
      const inItems = (inv.items || []).some((it) =>
        String(it.productName || '').toLowerCase().includes(q)
      )
      return title.includes(q) || cust.includes(q) || invNote.includes(q) || inItems
    })
  }, [invoices, search])

  const stats = useMemo(() => {
    const list = invoices || []
    const count = list.length
    const totalPieces = list.reduce(
      (sum, inv) => sum + (inv.items || []).reduce((s, it) => s + num(it.qty), 0),
      0
    )
    return { count, totalPieces }
  }, [invoices])

  const hasStockConflict = useMemo(() => {
    if (!deductStock) return false
    const prevDeducted = Boolean(editingInvoice?.deductedStock)
    const prevMap = new Map()
    if (prevDeducted) {
      for (const it of editingInvoice?.items || []) {
        if (!it.productId) continue
        prevMap.set(it.productId, (prevMap.get(it.productId) || 0) + num(it.qty))
      }
    }
    return draftItems.some((row) => {
      const prod = productMap.get(row.productId)
      const qtyVal = num(row.qty)
      if (!prod || qtyVal <= 0) return false
      const prevQty = prevMap.get(row.productId) || 0
      const deltaNeeded = qtyVal - prevQty
      if (deltaNeeded <= 0) return false
      return deltaNeeded > qtyOf(prod)
    })
  }, [deductStock, draftItems, editingInvoice, productMap])

  async function applyStockDeduction(targetInv, rowsToDeduct, invTitle, custName, invDate, invNote) {
    for (const item of rowsToDeduct) {
      const freshProd = await db.get('products', item.productId)
      const prod = freshProd || productMap.get(item.productId)
      const available = prod ? qtyOf(prod) : 0
      if (item.qty > available) {
        throw new Error(
          `الرصيد غير كافٍ للصنف «${item.productName}» — المتاح ${fmtNum(available)} ${item.unit} والمطلوب ${fmtNum(item.qty)}`,
        )
      }
    }

    for (const item of rowsToDeduct) {
      const freshProd = await db.get('products', item.productId)
      const prod = freshProd || productMap.get(item.productId)
      const currentStock = prod ? qtyOf(prod) : 0
      const nextStock = currentStock - item.qty
      if (nextStock < 0) {
        throw new Error(`الرصيد غير كافٍ للصنف «${item.productName}»`)
      }
      if (prod) {
        await db.update('products', prod.id, { qty: nextStock })
      }
      await db.insert('movements', {
        type: 'out',
        productId: item.productId,
        productName: item.productName,
        unit: item.unit,
        qty: item.qty,
        signed: -item.qty,
        before: currentStock,
        after: nextStock,
        day: invDate,
        date: invDate,
        at: new Date().toISOString(),
        note: `${invTitle} — ${custName}${invNote ? ` (${invNote})` : ''}`,
        createdAt: Date.now(),
      })
    }

    if (targetInv?.id) {
      await db.update('invoices', targetInv.id, { deductedStock: true })
    }
  }

  async function handleApproveInvoice(inv) {
    if (!inv || approvingId) return
    const items = Array.isArray(inv.items) ? inv.items : []
    if (!items.length) {
      toast('الفاتورة لا تحتوي على أصناف للخصم', 'error')
      return
    }
    setApprovingId(inv.id)
    try {
      const titleText = String(inv.invoiceTitle || '').trim() || 'فاتورة زبون'
      const custText = String(inv.customerName || 'زبون').trim()
      const invDate = String(inv.date || todayStr())
      const invNote = String(inv.note || '').trim()
      const normalized = items.map((it) => {
        const prod = productMap.get(it.productId)
        return {
          productId: it.productId,
          productName: it.productName || prod?.name || 'منتج',
          unit: it.unit || unitOf(prod),
          qty: num(it.qty),
        }
      })
      await applyStockDeduction(inv, normalized, titleText, custText, invDate, invNote)
      toast(`تم اعتماد «${titleText}» وخصم الكميات من المخزون`)
    } catch (err) {
      toast(err?.message || err?.say || 'تعذّر اعتماد الفاتورة', 'error')
    } finally {
      setApprovingId('')
    }
  }

  async function handleSaveInvoice(e) {
    e.preventDefault()
    if (saving) return

    const validRows = draftItems
      .map((row) => {
        const prod = productMap.get(row.productId)
        const qtyVal = num(row.qty)
        if (!prod || qtyVal <= 0) return null
        return {
          productId: prod.id,
          productName: prod.name || 'منتج',
          unit: unitOf(prod),
          qty: qtyVal,
        }
      })
      .filter(Boolean)

    if (!customerName.trim()) {
      toast('يرجى إدخال اسم الزبون أو الجهة', 'error')
      return
    }
    if (validRows.length === 0) {
      toast('يرجى إضافة صنف واحد على الأقل بكمية أكبر من صفر', 'error')
      return
    }

    setSaving(true)
    try {
      const finalTitle = invoiceTitle.trim() || nextInvoiceTitle(invoices)
      const invDate = date || todayStr()
      const custText = customerName.trim()
      const noteText = note.trim()

      const wasDeducted = Boolean(editingInvoice?.deductedStock)
      const prevMap = new Map()
      if (wasDeducted) {
        for (const it of editingInvoice?.items || []) {
          if (!it.productId) continue
          prevMap.set(it.productId, (prevMap.get(it.productId) || 0) + num(it.qty))
        }
      }

      const nextMap = new Map()
      for (const it of validRows) {
        nextMap.set(it.productId, (nextMap.get(it.productId) || 0) + num(it.qty))
      }

      const allProductIds = new Set([
        ...(wasDeducted ? prevMap.keys() : []),
        ...(deductStock ? nextMap.keys() : []),
      ])

      const adjustments = []
      for (const pid of allProductIds) {
        const prevQty = wasDeducted ? (prevMap.get(pid) || 0) : 0
        const nextQty = deductStock ? (nextMap.get(pid) || 0) : 0
        const diff = nextQty - prevQty
        if (diff === 0) continue

        const freshProd = await db.get('products', pid)
        const prod = freshProd || productMap.get(pid)
        const currentStock = prod ? qtyOf(prod) : 0
        const newStock = currentStock - diff

        if (newStock < 0) {
          throw new Error(
            `الرصيد غير كافٍ للصنف «${prod?.name || 'منتج'}» — المتاح ${fmtNum(currentStock)} ${unitOf(prod)}`,
          )
        }

        adjustments.push({
          pid,
          prod,
          currentStock,
          newStock,
          diff,
          unit: unitOf(prod),
          productName: prod?.name || 'منتج',
        })
      }

      for (const adj of adjustments) {
        if (adj.prod) {
          await db.update('products', adj.pid, { qty: adj.newStock })
        }
        if (adj.diff > 0) {
          await db.insert('movements', {
            type: 'out',
            productId: adj.pid,
            productName: adj.productName,
            unit: adj.unit,
            qty: adj.diff,
            signed: -adj.diff,
            before: adj.currentStock,
            after: adj.newStock,
            day: invDate,
            date: invDate,
            at: new Date().toISOString(),
            note: `${finalTitle} — ${custText}${noteText ? ` (${noteText})` : ''}`,
            createdAt: Date.now(),
          })
        } else if (adj.diff < 0) {
          const restored = Math.abs(adj.diff)
          await db.insert('movements', {
            type: 'return',
            productId: adj.pid,
            productName: adj.productName,
            unit: adj.unit,
            qty: restored,
            signed: restored,
            before: adj.currentStock,
            after: adj.newStock,
            day: invDate,
            date: invDate,
            at: new Date().toISOString(),
            note: `تعديل ${finalTitle} — ${custText}${noteText ? ` (${noteText})` : ''}`,
            createdAt: Date.now(),
          })
        }
      }

      const payload = {
        invoiceTitle: finalTitle,
        customerName: custText,
        date: invDate,
        note: noteText,
        deductedStock: Boolean(deductStock),
        items: validRows,
      }

      let savedRecord = null
      if (editingInvoice?.id) {
        await db.update('invoices', editingInvoice.id, payload)
        savedRecord = { ...editingInvoice, ...payload }
        toast('تم تحديث الفاتورة بنجاح')
      } else {
        savedRecord = await db.insert('invoices', { ...payload, createdAt: Date.now() })
        toast('تم حفظ الفاتورة بنجاح')
      }

      setCreateOpen(false)
      setEditingInvoice(null)
      if (savedRecord?.id) setSelectedInvoiceId(savedRecord.id)
    } catch (err) {
      toast(err?.message || err?.say || 'تعذّر حفظ الفاتورة', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-5xl mx-auto w-full px-4 md:px-8 py-4 md:py-6 space-y-4">
      <div className="hero-panel px-4 py-4 md:px-5 md:py-5 rise">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-white/55">فواتير الزبائن والمبيعات</p>
            <p className="font-display text-[19px] md:text-[22px] font-extrabold text-white leading-tight mt-1">
              إصدار وطباعة الفواتير
            </p>
            <p className="text-[11.5px] text-white/60 mt-1">إدارة فواتير الزبائن، خصم المخزون، وتصدير PDF</p>
          </div>
          <button
            type="button"
            onClick={openNewInvoice}
            className="btn shrink-0 !min-h-0 !py-2 !px-3.5 !text-[12.5px] text-primary bg-white/95 hover:bg-white"
            style={{ boxShadow: '0 10px 20px -14px rgba(0,0,0,0.5)' }}
          >
            <Plus size={15} /> فاتورة جديدة
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-1.5">
          <div className="hero-pill px-2.5 py-2">
            <p className="text-[10px] text-white/55 truncate">عدد الفواتير</p>
            <p className="num font-display text-[16px] md:text-[18px] font-bold leading-tight mt-0.5 text-[#8FE3C4]">
              {fmtNum(stats.count)}
            </p>
          </div>
          <div className="hero-pill px-2.5 py-2">
            <p className="text-[10px] text-white/55 truncate">إجمالي القطع المصروفة</p>
            <p className="num font-display text-[16px] md:text-[18px] font-bold leading-tight mt-0.5 text-[#A9D6EC]">
              {fmtNum(stats.totalPieces)}
            </p>
          </div>
        </div>
      </div>

      <div className="relative">
        <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-primary/40 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ابحث برقم الفاتورة، اسم الزبون، ملاحظة، أو صنف…"
          className="input w-full pr-10 text-sm"
        />
      </div>

      {loading ? (
        <p className="py-14 text-center text-sm text-primary/40">جارٍ التحميل…</p>
      ) : filteredInvoices.length === 0 ? (
        <div className="card p-8 text-center rise-2">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/8 grid place-items-center text-primary/50">
            <FileText size={22} />
          </div>
          <h3 className="mt-3 font-display font-bold text-primary">لا توجد فواتير مطابقة</h3>
          <p className="mt-1 text-[13px] text-primary/55 leading-relaxed">
            أنشئ فاتورة جديدة لأصناف متعددة، ومعاينتها أو تنزيلها بصيغة PDF مع شعار Clean Water.
          </p>
          <button type="button" className="btn btn-primary mt-4" onClick={openNewInvoice}>
            <Plus size={15} /> إنشاء فاتورة جديدة
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {filteredInvoices.map((inv) => {
            const items = Array.isArray(inv.items) ? inv.items : []
            const totalQty = items.reduce((s, it) => s + num(it.qty), 0)
            const isDeducted = Boolean(inv.deductedStock)

            return (
              <div key={inv.id} className="card p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="num rounded-lg bg-primary/10 text-primary px-2 py-0.5 text-[11px] font-bold">
                        {inv.invoiceTitle || 'فاتورة زبون'}
                      </span>
                      {isDeducted ? (
                        <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#1f7a5c]/12 text-[#1f7a5c]">
                          مخصوم من المخزون
                        </span>
                      ) : (
                        <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#b4622a]/12 text-[#b4622a]">
                          بانتظار الاعتماد
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 font-display font-bold text-primary text-[14.5px] truncate">
                      {inv.customerName || 'زبون'}
                    </p>
                    <p className="text-[11.5px] text-primary/45 num">
                      {inv.date ? fmtDate(`${inv.date}T00:00:00`) : '—'} · {items.length} صنف
                    </p>
                  </div>
                  <div className="text-left shrink-0">
                    <p className="text-[10.5px] text-primary/40">الكمية</p>
                    <p className="num font-display font-extrabold text-[17px] leading-tight text-primary">
                      {fmtNum(totalQty)}
                    </p>
                  </div>
                </div>

                {inv.note ? (
                  <p className="text-xs text-primary/60 truncate bg-primary/[0.03] rounded-lg px-2.5 py-1.5">
                    {inv.note}
                  </p>
                ) : null}

                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedInvoiceId(inv.id)}
                    className="btn btn-ghost flex-1 !min-h-0 !py-2 !text-[12.5px]"
                  >
                    <Eye size={14} /> معاينة و PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditInvoice(inv)}
                    className="btn btn-ghost !min-h-0 !py-2 !px-3 !text-[12.5px]"
                    title="تعديل الفاتورة"
                  >
                    <Pencil size={14} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {createOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs grid place-items-center p-3 md:p-5 overflow-y-auto"
          onClick={() => { setCreateOpen(false); setEditingInvoice(null); setScanRowIndex(null) }}
        >
          <form
            onSubmit={handleSaveInvoice}
            className="card w-full max-w-2xl p-4 md:p-5 text-primary rise my-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-primary/10">
              <h2 className="font-display font-extrabold text-[17px]">
                {editingInvoice ? 'تعديل فاتورة' : 'إنشاء فاتورة جديدة'}
              </h2>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => { setCreateOpen(false); setEditingInvoice(null); setScanRowIndex(null) }}
                className="w-8 h-8 rounded-lg grid place-items-center text-primary/60 hover:bg-primary/8"
              >
                <X size={17} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-primary/70 mb-1">عنوان / رقم الفاتورة</label>
                <input
                  type="text"
                  value={invoiceTitle}
                  onChange={(e) => setInvoiceTitle(e.target.value)}
                  className="input w-full text-sm"
                  placeholder="فاتورة 001"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-primary/70 mb-1">اسم الزبون / الجهة *</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="input w-full text-sm"
                  placeholder="أدخل اسم الزبون"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-primary/70 mb-1">التاريخ</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="input w-full text-sm num"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-primary/75">أصناف الفاتورة</span>
                <button
                  type="button"
                  onClick={addRow}
                  className="btn btn-ghost !min-h-0 !py-1.5 !px-2.5 text-xs"
                >
                  <Plus size={13} /> إضافة صنف
                </button>
              </div>

              <div className="space-y-2.5 max-h-72 overflow-y-auto pe-0.5">
                {draftItems.map((row, idx) => {
                  const prod = productMap.get(row.productId)
                  const rowOptions = getFilteredProductsForRow(row)
                  const showDropdown = !prod || (row.query && row.query.trim() !== (prod.name || '').trim())

                  return (
                    <div key={idx} className="rounded-xl border border-primary/12 bg-white/75 p-2.5 space-y-2">
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-primary/40 pointer-events-none" />
                          <input
                            type="text"
                            value={row.query || ''}
                            onChange={(e) => {
                              const val = e.target.value
                              setDraftItems((prev) =>
                                prev.map((r, i) => {
                                  if (i !== idx) return r
                                  const currentProd = productMap.get(r.productId)
                                  const keepId = currentProd && currentProd.name === val ? r.productId : ''
                                  return { ...r, query: val, productId: keepId }
                                })
                              )
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && row.query?.trim()) {
                                e.preventDefault()
                                handleCodeMatch(idx, row.query.trim())
                              }
                            }}
                            placeholder="ابحث بالاسم أو الباركود أو الرمز…"
                            className="input w-full pr-9 text-xs sm:text-sm"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => setScanRowIndex(idx)}
                          className="btn btn-primary !min-h-0 !py-2 !px-3 shrink-0"
                          title="مسح باركود الصنف"
                          aria-label="مسح باركود الصنف"
                        >
                          <ScanLine size={16} />
                        </button>

                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={row.qty}
                          onChange={(e) => updateRow(idx, 'qty', e.target.value)}
                          placeholder="الكمية"
                          className="input w-24 sm:w-28 text-xs sm:text-sm num shrink-0"
                        />

                        {draftItems.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => removeRow(idx)}
                            aria-label="حذف السطر"
                            className="w-9 h-9 rounded-xl grid place-items-center text-red-600 hover:bg-red-50 shrink-0"
                          >
                            <Trash2 size={15} />
                          </button>
                        ) : null}
                      </div>

                      {prod ? (
                        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-primary/65">
                          <span className="truncate font-semibold text-primary">
                            المختار: {prod.name}
                          </span>
                          <span className="num shrink-0">
                            متاح: <strong>{fmtNum(qtyOf(prod))}</strong> {unitOf(prod)}
                            {prod.barcode ? ` · ${prod.barcode}` : ''}
                          </span>
                        </div>
                      ) : null}

                      {showDropdown ? (
                        <div className="max-h-36 overflow-y-auto rounded-lg border border-primary/10 bg-white divide-y divide-primary/5">
                          {rowOptions.length === 0 ? (
                            <p className="px-3 py-2 text-xs text-primary/45 text-center">
                              لا يوجد صنف مطابق للبحث
                            </p>
                          ) : (
                            rowOptions.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => selectProductForRow(idx, p)}
                                className="w-full text-right px-3 py-2 hover:bg-primary/[0.04] flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="min-w-0 truncate font-medium text-primary">
                                  {p.name}
                                  {p.barcode || p.sku ? (
                                    <span className="text-[10.5px] text-primary/45 num mr-1.5">
                                      ({p.barcode || p.sku})
                                    </span>
                                  ) : null}
                                </span>
                                <span className="shrink-0 num font-semibold text-primary/70">
                                  {fmtNum(qtyOf(p))} {unitOf(p)}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>

              {draftItems.some((r) => productMap.get(r.productId)) ? (
                <p className="text-[11px] text-primary/50">
                  تأكد من توفر الكميات المطلوبة في المخزون عند تفعيل الخصم.
                </p>
              ) : null}
            </div>

            <div>
              <label className="block text-xs font-bold text-primary/70 mb-1">ملاحظات</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="input w-full text-sm"
                placeholder="ملاحظة إضافية (اختياري)"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-primary/80 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={deductStock}
                onChange={(e) => setDeductStock(e.target.checked)}
                className="rounded border-primary/30"
              />
              <span>خصم الكميات مباشرة من رصيد المخزون وتسجيل حركة صادر</span>
            </label>

            {hasStockConflict ? (
              <p className="text-xs text-[#b4622a] font-semibold bg-[#b4622a]/10 rounded-xl px-3 py-2">
                تنبيه: إحدى الكميات المطلوبة قد تتجاوز الرصيد المتاح حالياً في المخزون.
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-primary/10">
              <button
                type="button"
                onClick={() => { setCreateOpen(false); setEditingInvoice(null); setScanRowIndex(null) }}
                className="btn btn-ghost text-xs"
                disabled={saving}
              >
                إلغاء
              </button>
              <button type="submit" className="btn btn-primary text-xs" disabled={saving}>
                {saving ? <Loader2 size={15} className="animate-spin" /> : null}
                <span>{saving ? 'جارٍ الحفظ…' : 'حفظ الفاتورة'}</span>
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <ScanModal
        open={scanRowIndex !== null}
        onClose={() => setScanRowIndex(null)}
        onScan={(val) => {
          const idx = scanRowIndex
          setScanRowIndex(null)
          if (idx === null || idx === undefined) return false
          return handleCodeMatch(idx, val)
        }}
        title="امسح باركود الصنف"
        subtitle="سيُختار الصنف في سطر الفاتورة تلقائياً"
      />

      <InvoicePreviewModal
        invoice={selectedInvoice}
        onClose={() => setSelectedInvoiceId('')}
        onEditInvoice={openEditInvoice}
        onApproveDeduct={handleApproveInvoice}
        approving={approvingId === selectedInvoice?.id}
      />
    </div>
  )
            }
