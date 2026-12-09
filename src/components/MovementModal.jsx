import { useEffect, useMemo, useState } from 'react'
import {
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  ClipboardCheck,
  ScanLine,
  RotateCcw,
  AlertTriangle,
  Plus,
  Trash2,
  Layers,
} from 'lucide-react'
import Modal from './Modal'
import ScanModal from './ScanModal'
import { db } from '../lib/db'
import { toast } from './Toast'
import { MOVE_TYPES, QUICK_TYPES, dirOf, findByCode, fmtNum, num, parseNum, qtyOf, todayStr, unitOf } from '../utils'

const TYPE_ICON = { in: ArrowDownLeft, out: ArrowUpRight, count: ClipboardCheck, return: RotateCcw, issue: ArrowUpRight }

function minThresholdOf(product) {
  if (!product || typeof product !== 'object') return 0
  const raw =
    product.minQty ??
    product.minStock ??
    product.alertQty ??
    product.threshold ??
    product.min ??
    0
  const val = num(raw)
  return Number.isFinite(val) && val > 0 ? val : 0
}

function computeNextQty(type, before, amount) {
  const dir = dirOf(type)
  return dir === 0 ? amount : before + dir * amount
}

export default function MovementModal({
  open,
  onClose,
  products = [],
  presetType = 'in',
  presetProduct = null,
  onBatchSaved,
}) {
  const [type, setType] = useState(presetType)
  const [productId, setProductId] = useState(presetProduct?.id || '')
  const [qty, setQty] = useState('')
  const [party, setParty] = useState('')
  const [note, setNote] = useState('')
  const [search, setSearch] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [draftItems, setDraftItems] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setType(presetType || 'in')
    setProductId(presetProduct?.id || '')
    setQty('')
    setParty('')
    setNote('')
    setSearch('')
    setScanOpen(false)
    setDraftItems([])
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

  function validateSingleEntry(targetProduct, rawQty, currentType) {
    if (!targetProduct) return 'اختر المنتج أولاً'
    if (!String(rawQty ?? '').trim()) return 'اكتب الكمية'
    const amount = parseNum(rawQty)
    if (!Number.isFinite(amount) || amount < 0) return 'الكمية يجب أن تكون صفراً أو أكثر'
    if (currentType !== 'count' && amount <= 0) return 'اكتب كمية أكبر من صفر'

    const before = qtyOf(targetProduct)
    const after = computeNextQty(currentType, before, amount)

    if (currentType !== 'count' && after < 0) {
      return `الكمية المطلوبة أكبر من الرصيد المتوفر (${fmtNum(before)} ${unitOf(targetProduct)}) — لا يُسمح بالرصيد السالب`
    }
    if (currentType === 'count' && amount === before) {
      return 'الرصيد المطابق للجرد هو نفس الرصيد الحالي'
    }
    return ''
  }

  function handleAddItemToBatch() {
    setError('')
    const msg = validateSingleEntry(selected, qty, type)
    if (msg) {
      setError(msg)
      return
    }

    const amount = parseNum(qty)
    const before = qtyOf(selected)
    const after = computeNextQty(type, before, amount)
    const diff = after - before

    const newRow = {
      productId: selected.id,
      productName: selected.name,
      barcode: selected.barcode || '',
      unit: unitOf(selected),
      qty: amount,
      before,
      after,
      diff,
    }

    setDraftItems((prev) => {
      const idx = prev.findIndex((item) => item.productId === selected.id)
      if (idx === -1) return [...prev, newRow]
      const updated = [...prev]
      updated[idx] = newRow
      return updated
    })

    setProductId('')
    setQty('')
    setSearch('')
  }

  function handleRemoveDraftItem(targetProductId) {
    setDraftItems((prev) => prev.filter((item) => item.productId !== targetProductId))
    setError('')
  }

  function handleTypeChange(nextType) {
    setType(nextType)
    setQty('')
    setDraftItems([])
    setError('')
  }

  const before = qtyOf(selected)
  const amount = parseNum(qty)
  const dir = dirOf(type)
  const hasAmount = Boolean(selected) && qty.trim() !== '' && Number.isFinite(amount)
  const after = computeNextQty(type, before, amount)
  const exceedsStock = hasAmount && type !== 'count' && after < 0
  const minThreshold = minThresholdOf(selected)
  const isOutgoing = type === 'out' || type === 'issue' || dir < 0
  const lowStockWarning =
    hasAmount &&
    !exceedsStock &&
    isOutgoing &&
    minThreshold > 0 &&
    after <= minThreshold

  const itemsToSave = useMemo(() => {
    if (draftItems.length > 0) return draftItems
    if (selected && qty.trim() !== '' && !validateSingleEntry(selected, qty, type)) {
      const amt = parseNum(qty)
      const b = qtyOf(selected)
      const a = computeNextQty(type, b, amt)
      return [
        {
          productId: selected.id,
          productName: selected.name,
          barcode: selected.barcode || '',
          unit: unitOf(selected),
          qty: amt,
          before: b,
          after: a,
          diff: a - b,
        },
      ]
    }
    return []
  }, [draftItems, selected, qty, type])

  async function save() {
    setError('')

    if (itemsToSave.length === 0) {
      const msg = validateSingleEntry(selected, qty, type)
      setError(msg || 'أضف صنفاً واحداً على الأقل إلى العملية')
      return
    }

    // تحقق نهائي من أرصدة كل الأصناف قبل التنفيذ
    for (const item of itemsToSave) {
      const freshProd = products.find((p) => p.id === item.productId)
      const currentBefore = freshProd ? qtyOf(freshProd) : item.before
      const nextVal = computeNextQty(type, currentBefore, item.qty)
      if (type !== 'count' && nextVal < 0) {
        setError(`الرصيد غير كافٍ للصنف "${item.productName}" (المتوفر ${fmtNum(currentBefore)} ${item.unit})`)
        return
      }
      if (type === 'count' && nextVal === currentBefore) {
        setError(`الرصيد المطابق للجرد للصنف "${item.productName}" هو نفس الرصيد الحالي`)
        return
      }
    }

    setSaving(true)
    const nowIso = new Date().toISOString()
    const dayStr = todayStr()
    const batchId = `BATCH-${Date.now()}`
    const cleanParty = party.trim()
    const cleanNote = note.trim()
    const typeLabel = MOVE_TYPES[type]?.label || type

    try {
      const savedRows = []

      for (const item of itemsToSave) {
        const freshProd = products.find((p) => p.id === item.productId)
        const actualBefore = freshProd ? qtyOf(freshProd) : item.before
        const actualAfter = computeNextQty(type, actualBefore, item.qty)
        const signed = dir === 0 ? actualAfter - actualBefore : dir * item.qty
        const diff = actualAfter - actualBefore

        await db.update('products', item.productId, { qty: actualAfter })

        const record = {
          batchId,
          productId: item.productId,
          productName: item.productName,
          barcode: item.barcode || '',
          unit: item.unit,
          type,
          typeLabel,
          qty: item.qty,
          signed,
          diff,
          before: actualBefore,
          after: actualAfter,
          party: cleanParty,
          note: cleanNote,
          day: dayStr,
          at: nowIso,
        }

        const inserted = await db.insert('movements', record)
        savedRows.push({
          ...record,
          id: inserted?.id || `${batchId}-${item.productId}`,
        })
      }

      if (savedRows.length === 1 && type === 'count') {
        toast(`تم جرد ${savedRows[0].productName}: الرصيد الآن ${fmtNum(savedRows[0].after)}`)
      } else if (savedRows.length === 1) {
        toast(`${typeLabel} ${fmtNum(savedRows[0].qty)} ${savedRows[0].unit} — ${savedRows[0].productName}`)
      } else {
        toast(`تم حفظ عملية ${typeLabel} وتضم ${fmtNum(savedRows.length)} أصناف`)
      }

      const batchSummary = {
        batchId,
        type,
        typeLabel,
        party: cleanParty,
        note: cleanNote,
        day: dayStr,
        at: nowIso,
        items: savedRows,
      }

      onClose?.()
      if (savedRows.length > 1 && typeof onBatchSaved === 'function') {
        onBatchSaved(batchSummary)
      }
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
      subtitle="يمكن إضافة أكثر من صنف في نفس العملية"
      footer={
        <button
          className="btn btn-primary w-full"
          onClick={save}
          disabled={saving || !products.length || (draftItems.length === 0 && exceedsStock)}
        >
          {saving
            ? 'جارٍ الحفظ…'
            : itemsToSave.length > 1
              ? `اعتماد وحفظ (${fmtNum(itemsToSave.length)} أصناف)`
              : type === 'count'
                ? 'حفظ الجرد'
                : `تسجيل ${MOVE_TYPES[type].label}`}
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
                  onClick={() => handleTypeChange(t.key)}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="label">الجهة / المستلم (اختياري)</label>
              <input
                className="field"
                placeholder="مثال: ورشة التركيب / عميل"
                value={party}
                onChange={(e) => setParty(e.target.value)}
              />
            </div>
            <div>
              <label className="label">ملاحظة العملية (اختياري)</label>
              <input
                className="field"
                placeholder="مثال: سحب لمحطة / جرد رف"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>

          {selected ? (
            <div className="card p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-sm text-primary truncate">{selected.name}</p>
                <p className="text-[11.5px] text-primary/50">
                  الرصيد الحالي: <span className="num font-semibold">{fmtNum(before)}</span> {unitOf(selected)}
                  {minThreshold > 0 ? (
                    <> · حد التنبيه: <span className="num font-semibold">{fmtNum(minThreshold)}</span> {unitOf(selected)}</>
                  ) : null}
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
              <div className="max-h-48 overflow-y-auto rounded-2xl border border-primary/10 divide-y divide-primary/5">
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
              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex gap-1.5 flex-wrap">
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
              </div>
            )}

            <button
              type="button"
              onClick={handleAddItemToBatch}
              className="btn btn-ghost w-full mt-2.5 !min-h-0 !py-2 !text-[12.5px] border-dashed border-primary/25"
            >
              <Plus size={15} />
              <span>إضافة هذا الصنف إلى قائمة العملية</span>
            </button>
          </div>

          {selected && qty.trim() !== '' && (
            <div className="rounded-2xl bg-primary/[0.05] px-3.5 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-primary/60 text-[12.5px]">
                <ActiveIcon size={15} />
                {type === 'count' ? 'الفارق بعد الجرد' : 'الرصيد بعد الحركة'}
              </div>
              <div
                className="num font-display font-extrabold text-lg"
                style={{ color: after < 0 ? '#b3261e' : lowStockWarning ? '#b4622a' : '#0f4c43' }}
              >
                {type === 'count' ? (
                  <>
                    {after - before > 0 ? '+' : ''}
                    {fmtNum(after - before)} <span className="text-[11px] font-medium text-primary/45">{unitOf(selected)}</span>
                  </>
                ) : (
                  <>
                    {fmtNum(after)} <span className="text-[11px] font-medium text-primary/45">{unitOf(selected)}</span>
                  </>
                )}
              </div>
            </div>
          )}

          {lowStockWarning ? (
            <div className="rounded-2xl border border-[#b4622a]/30 bg-[#b4622a]/10 px-3.5 py-2.5 text-[#8f491a] flex items-start gap-2.5">
              <AlertTriangle size={17} className="shrink-0 mt-0.5 text-[#b4622a]" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold">تنبيه انخفاض الرصيد</p>
                <p className="mt-0.5 num">
                  الرصيد المتبقي بعد السحب سيكون <strong>{fmtNum(after)}</strong> {unitOf(selected)}، وهو أقل من أو يساوي حد التنبيه (<strong>{fmtNum(minThreshold)}</strong> {unitOf(selected)}).
                </p>
              </div>
            </div>
          ) : null}

          {draftItems.length > 0 ? (
            <div className="rounded-2xl border border-primary/12 bg-white/80 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-primary">
                <span className="flex items-center gap-1.5">
                  <Layers size={14} /> الأصناف المضافة للعملية ({fmtNum(draftItems.length)})
                </span>
                <button
                  type="button"
                  onClick={() => setDraftItems([])}
                  className="text-[11px] text-[#b3261e] hover:underline"
                >
                  تفريغ القائمة
                </button>
              </div>
              <div className="divide-y divide-primary/8 max-h-44 overflow-y-auto">
                {draftItems.map((row) => (
                  <div key={row.productId} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-primary truncate">{row.productName}</p>
                      <p className="text-[11px] text-primary/50 num">
                        الكمية: <strong>{fmtNum(row.qty)}</strong> {row.unit} ·{' '}
                        {type === 'count' ? (
                          <>
                            الفارق: <strong>{row.diff > 0 ? `+${fmtNum(row.diff)}` : fmtNum(row.diff)}</strong>
                          </>
                        ) : (
                          <>
                            الرصيد بعد: <strong>{fmtNum(row.after)}</strong>
                          </>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveDraftItem(row.productId)}
                      aria-label="حذف الصنف"
                      className="w-7 h-7 rounded-lg grid place-items-center text-[#b3261e] hover:bg-[#b3261e]/10 shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {exceedsStock && draftItems.length === 0 ? (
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
