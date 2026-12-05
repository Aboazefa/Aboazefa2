import { useEffect, useMemo, useState } from 'react'
import { Search, Plus, Minus, Pencil, FileUp, PackagePlus, AlertTriangle, Boxes, ScanLine, Barcode } from 'lucide-react'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import ProductModal from '../components/ProductModal'
import MovementModal from '../components/MovementModal'
import ImportModal from '../components/ImportModal'
import LabelModal from '../components/LabelModal'
import ScanModal from '../components/ScanModal'
import Confirm from '../components/Confirm'
import { toast } from '../components/Toast'
import { findByCode, fmtNum, isLow, minOf, qtyOf, statusOf, unitOf } from '../utils'

const FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'available', label: 'متوفر' },
  { key: 'low', label: 'منخفض' },
  { key: 'out', label: 'منتهي' },
]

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

export default function Products() {
  const { data: products, loading } = useLive('products', { order: '-updatedAt' })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [presetBarcode, setPresetBarcode] = useState('')
  const [move, setMove] = useState({ open: false, type: 'in', product: null })
  const [importOpen, setImportOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [labelProduct, setLabelProduct] = useState(null)
  const [toDelete, setToDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)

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
      .filter((p) => (q ? `${p.name || ''} ${p.sku || ''} ${p.barcode || ''} ${p.category || ''}`.toLowerCase().includes(q) : true))
      .filter((p) => {
        if (filter === 'available') return qtyOf(p) > 0 && !isLow(p)
        if (filter === 'low') return qtyOf(p) > 0 && isLow(p)
        if (filter === 'out') return qtyOf(p) <= 0
        return true
      })
  }, [products, search, filter])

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
        <div className="flex gap-2">
          <button className="btn btn-ghost flex-1 md:flex-none" onClick={() => setScanOpen(true)}>
            <ScanLine size={16} /> مسح
          </button>
          <button className="btn btn-ghost flex-1 md:flex-none" onClick={() => setImportOpen(true)}>
            <FileUp size={16} /> إكسل
          </button>
          <button className="btn btn-primary flex-1 md:flex-none" onClick={openNew}>
            <PackagePlus size={16} /> منتج جديد
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold border transition ${
              filter === f.key
                ? 'bg-primary text-white border-transparent shadow-md shadow-primary/25'
                : 'bg-white/80 text-primary/60 border-primary/10 hover:border-primary/25 hover:text-primary'
            }`}
          >
            {f.label} <span className="num opacity-70">{fmtNum(counts[f.key])}</span>
          </button>
        ))}
        {counts.low + counts.out > 0 ? (
          <span className="shrink-0 flex items-center gap-1 text-[11.5px] text-[#b4622a] bg-[#b4622a]/10 rounded-full px-2.5 py-1.5">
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
            const q = qtyOf(p)
            const m = minOf(p)
            const cSize = cartonSizeOf(p)
            const pct = m > 0 ? Math.min(100, Math.round((q / (m * 2)) * 100)) : 100
            return (
              <div key={p.id} className="card card-hover p-4 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-[15px] text-primary leading-snug break-words">{p.name}</h3>
                    <p className="mt-1 text-[11px] text-primary/45 truncate num">
                      {p.barcode ? `باركود ${p.barcode}` : p.sku ? `كود ${p.sku}` : 'بدون باركود'}
                      {p.category ? ` · ${p.category}` : ''}
                    </p>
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
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      aria-label="تزويد"
                      onClick={() => setMove({ open: true, type: 'in', product: p })}
                      className="w-10 h-10 grid place-items-center rounded-xl bg-[#1f7a5c]/10 text-[#1f7a5c] active:scale-95 transition"
                    >
                      <Plus size={17} />
                    </button>
                    <button
                      aria-label="سحب"
                      onClick={() => setMove({ open: true, type: 'out', product: p })}
                      className="w-10 h-10 grid place-items-center rounded-xl bg-[#b4622a]/12 text-[#b4622a] active:scale-95 transition"
                    >
                      <Minus size={17} />
                    </button>
                    <button
                      aria-label="باركود وملصقات"
                      onClick={() => setLabelProduct(p)}
                      className="w-10 h-10 grid place-items-center rounded-xl bg-primary/7 text-primary/70 active:scale-95 transition"
                    >
                      <Barcode size={16} />
                    </button>
                    <button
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

      <ImportModal open={importOpen} products={products} onClose={() => setImportOpen(false)} />

      <Confirm
        open={Boolean(toDelete)}
        danger
        busy={deleting}
        title="حذف المنتج"
        message={`سيُحذف «${toDelete?.name || ''}» من الرف. سجل الحركات السابقة يبقى كما هو.`}
        confirmLabel="حذف"
        onCancel={() => setToDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  )
}
