import { useEffect, useMemo, useState } from 'react'
import { Search, ArrowDownLeft, ArrowUpRight, ClipboardCheck, ScanLine, RotateCcw } from 'lucide-react'
import Modal from './Modal'
import ScanModal from './ScanModal'
import { db } from '../lib/db'
import { toast } from './Toast'
import { MOVE_TYPES, QUICK_TYPES, dirOf, findByCode, fmtNum, parseNum, qtyOf, todayStr, unitOf } from '../utils'

const TYPE_ICON = { in: ArrowDownLeft, out: ArrowUpRight, count: ClipboardCheck, return: RotateCcw, issue: ArrowUpRight }

export default function MovementModal({ open, onClose, products = [], presetType = 'in', presetProduct = null }) {
  const [type, setType] = useState(presetType)
  const [productId, setProductId] = useState(presetProduct?.id || '')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [search, setSearch] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setType(presetType || 'in')
    setProductId(presetProduct?.id || '')
    setQty('')
    setNote('')
    setSearch('')
    setScanOpen(false)
    setError('')
    setSaving(false)
  }, [open, presetType, presetProduct])

  const selected = useMemo(() => products.find((p) => p.id === productId) || null, [products, productId])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return products.slice(0, 40)
    return products
      .filter((p) => `${p.name || ''} ${p.sku || ''} ${p.barcode || ''} ${p.category || ''}`.toLowerCase().includes(q))
      .slice(0, 40)
  }, [products, search])

  function pickCode(value) {
    const hit = findByCode(products, value)
    setScanOpen(false)
    if (hit) {
      setProductId(hit.id)
      setError('')
      return true
    }
    setError(`لا يوجد منتج مطابق لهذا الباركود: ${value}`)
    return false
  }

  const before = qtyOf(selected)
  const amount = parseNum(qty)
  const dir = dirOf(type)
  const after = dir === 0 ? amount : before + dir * amount
  const exceedsStock = Boolean(selected) && qty.trim() !== '' && type !== 'count' && after < 0

  async function save() {
    setError('')
    if (!selected) { setError('اختر المنتج أولاً'); return }
    if (!qty.trim()) { setError('اكتب الكمية'); return }
    if (!Number.isFinite(amount) || amount < 0) { setError('الكمية يجب أن تكون صفراً أو أكثر'); return }
    if (type !== 'count' && amount <= 0) { setError('اكتب كمية أكبر من صفر'); return }
    if (type !== 'count' && after < 0) {
      setError(`الكمية المطلوبة أكبر من الرصيد المتوفر (${fmtNum(before)} ${unitOf(selected)}) — لا يُسمح بالرصيد السالب`)
      return
    }
    if (type === 'count' && amount < 0) {
      setError('الكمية الفعلية لا يمكن أن تكون بالسالب')
      return
    }
    if (type === 'count' && amount === before) { setError('الرصيد المطابق للجرد هو نفس الرصيد الحالي'); return }

    setSaving(true)
    try {
      if (type === 'count') {
        await db.update('products', selected.id, { qty: amount })
      } else {
        const nextQty = before + dir * amount
        if (nextQty < 0) {
          setError(`الرصيد غير كافٍ (المتوفر ${fmtNum(before)} ${unitOf(selected)})`)
          return
        }
        await db.update('products', selected.id, { qty: nextQty })
      }
      const signed = dir === 0 ? amount - before : dir * amount
      await db.insert('movements', {
        productId: selected.id,
        productName: selected.name,
        barcode: selected.barcode || '',
        unit: unitOf(selected),
        type,
        typeLabel: MOVE_TYPES[type].label,
        qty: amount,
        signed,
        before,
        after,
        note: note.trim(),
        day: todayStr(),
        at: new Date().toISOString(),
      })
      toast(
        type === 'count'
          ? `تم جرد ${selected.name}: الرصيد الآن ${fmtNum(amount)}`
          : `${MOVE_TYPES[type].label} ${fmtNum(amount)} ${unitOf(selected)} — ${selected.name}`,
      )
      onClose?.()
    } catch (e) {
      setError(e?.say || e?.message || 'تعذّر حفظ الحركة، حاول مرة أخرى')
    } finally {
      setSaving(false)
    }
  }

  const ActiveIcon = TYPE_ICON[type] || ArrowDownLeft

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تسجيل حركة مخزون"
      subtitle="الكمية تتحدّث تلقائياً في المنتج"
      footer={
        <button
          className="btn btn-primary w-full"
          onClick={save}
          disabled={saving || !products.length || exceedsStock}
        >
          {saving ? 'جارٍ الحفظ…' : type === 'count' ? 'حفظ الجرد' : `تسجيل ${MOVE_TYPES[type].label}`}
        </button>
      }
    >
      {!products.length ? (
        <p className="text-sm text-primary/60 py-6 text-center">أضف منتجاً أولاً من صفحة المنتجات، ثم سجّل حركته.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {QUICK_TYPES.map((t) => {
              const Icon = TYPE_ICON[t.key]
              const active = type === t.key
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => { setType(t.key); setQty(''); setError('') }}
                  className={`flex flex-col items-center gap-1 rounded-2xl border py-2.5 text-[12.5px] font-semibold transition ${
                    active ? 'border-transparent text-white' : 'border-primary/12 text-primary/60 bg-white'
                  }`}
                  style={active ? { backgroundColor: t.color } : undefined}
                >
                  <Icon size={17} />
                  {t.label}
                </button>
              )
            })}
          </div>

          {selected ? (
            <div className="card p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-sm text-primary truncate">{selected.name}</p>
                <p className="text-[11.5px] text-primary/50">
                  الرصيد الحالي: <span className="num font-semibold">{fmtNum(before)}</span> {unitOf(selected)}
                  {selected.barcode ? ` · ${selected.barcode}` : selected.sku ? ` · ${selected.sku}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost !min-h-0 !py-1.5 !px-3 !text-[12px]"
                onClick={() => { setProductId(''); setSearch(''); setError('') }}
              >
                تغيير
              </button>
            </div>
          ) : (
            <div>
              <label className="label">المنتج</label>
              <div className="flex gap-2 mb-2">
                <div className="relative flex-1">
                  <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-primary/35" />
                  <input
                    className="field !ps-9"
                    placeholder="ابحث بالاسم أو الباركود…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') pickCode(search) }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setScanOpen(true)}
                  className="btn btn-primary !px-3.5 shrink-0"
                  aria-label="مسح باركود"
                >
                  <ScanLine size={18} />
                </button>
              </div>
              <div className="max-h-52 overflow-y-auto rounded-2xl border border-primary/10 divide-y divide-primary/5">
                {filtered.length === 0 ? (
                  <p className="p-4 text-center text-[13px] text-primary/45">لا يوجد منتج بهذا الاسم</p>
                ) : (
                  filtered.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => { setProductId(p.id); setError('') }}
                      className="w-full text-start px-3 py-2.5 hover:bg-primary/[0.04] flex items-center justify-between gap-3"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-medium text-primary">{p.name}</span>
                        {p.barcode || p.sku ? (
                          <span className="block text-[11px] text-primary/40 num">{p.barcode || p.sku}</span>
                        ) : null}
                      </span>
                      <span className="shrink-0 num text-[13px] font-semibold text-primary/70">
                        {fmtNum(qtyOf(p))} <span className="text-[10.5px] font-normal text-primary/40">{unitOf(p)}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <div>
            <label className="label">
              {type === 'count' ? 'الكمية الفعلية بعد الجرد' : 'الكمية'}
              {selected ? ` (${unitOf(selected)})` : ''}
            </label>
            <div className="flex items-center gap-2">
              <input
                className="field num !text-2xl !font-bold !py-3 text-center"
                inputMode="decimal"
                placeholder="0"
                value={qty}
                onChange={(e) => { setQty(e.target.value); setError('') }}
              />
            </div>
            {type !== 'count' && (
              <div className="mt-2 flex gap-1.5 flex-wrap">
                {[1, 5, 10, 25, 50].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => { setQty(String(parseNum(qty) + n)); setError('') }}
                    className="btn btn-ghost !min-h-0 !py-1 !px-2.5 !text-[12px]"
                  >
                    +{n}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => { setQty(''); setError('') }}
                  className="btn btn-ghost !min-h-0 !py-1 !px-2.5 !text-[12px]"
                >
                  مسح
                </button>
              </div>
            )}
          </div>

          {selected && qty.trim() !== '' && (
            <div className="rounded-2xl bg-primary/[0.05] px-3.5 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-primary/60 text-[12.5px]">
                <ActiveIcon size={15} />
                الرصيد بعد الحركة
              </div>
              <div className="num font-display font-extrabold text-lg" style={{ color: after < 0 ? '#b3261e' : '#0f4c43' }}>
                {fmtNum(after)} <span className="text-[11px] font-medium text-primary/45">{unitOf(selected)}</span>
              </div>
            </div>
          )}

          <div>
            <label className="label">ملاحظة (اختياري)</label>
            <input
              className="field"
              placeholder="مثال: استلام من المورد / صرف للقسم"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {exceedsStock ? (
            <p className="text-[12.5px] font-semibold text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">
              الرصيد المتاح {fmtNum(before)} {unitOf(selected)} فقط — لا يمكن سحب أو خصم {fmtNum(amount)} {unitOf(selected)}.
            </p>
          ) : error ? (
            <p className="text-[12.5px] text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">{error}</p>
          ) : null}
        </div>
      )}

      <ScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={pickCode}
        title="امسح باركود المنتج"
        subtitle="سيُختار المنتج تلقائياً"
      />
    </Modal>
  )
}
