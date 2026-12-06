import { useEffect, useState } from 'react'
import { ScanLine, Wand2 } from 'lucide-react'
import Modal from './Modal'
import ScanModal from './ScanModal'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import { toast } from './Toast'
import { UNITS, fmtNum, generateBarcode, parseNum, todayStr } from '../utils'

const SECTION_PRESETS = [
  { key: 'pvc', label: 'PVC', prefix: 'PVC', category: 'PVC' },
  { key: 'pumps', label: 'مضخات', prefix: 'PMP', category: 'مضخات' },
  { key: 'others', label: 'باقي الأصناف', prefix: 'GEN', category: 'باقي الأصناف' },
]

function nextSequentialCode(products = [], prefix = 'PVC') {
  const cleanPrefix = String(prefix || 'GEN').trim().toUpperCase()
  let maxNum = 1000
  const regex = new RegExp(`^${cleanPrefix}[-_]?(\\d+)$`, 'i')

  for (const p of products || []) {
    for (const candidate of [p?.barcode, p?.sku]) {
      const s = String(candidate || '').trim()
      const match = s.match(regex)
      if (match) {
        const n = Number(match[1])
        if (Number.isFinite(n) && n > maxNum) maxNum = n
      }
    }
  }

  return `${cleanPrefix}-${maxNum + 1}`
}

export default function ProductModal({ open, onClose, product = null, presetBarcode = '', onRequestDelete = null }) {
  const { data: allProducts } = useLive('products')
  const editing = Boolean(product?.id)
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [barcode, setBarcode] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [category, setCategory] = useState('')
  const [activeSection, setActiveSection] = useState('')
  const [unit, setUnit] = useState('قطعة')
  const [unitsPerCarton, setUnitsPerCarton] = useState('')
  const [qty, setQty] = useState('')
  const [minQty, setMinQty] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setName(product?.name || '')
    setSku(product?.sku || '')
    setBarcode(product?.barcode || presetBarcode || '')
    setScanOpen(false)
    setCategory(product?.category || '')
    setActiveSection('')
    setUnit(product?.unit || 'قطعة')
    const existingCarton =
      product?.unitsPerCarton ??
      product?.perCarton ??
      product?.cartonQty ??
      product?.itemsPerCarton ??
      ''
    setUnitsPerCarton(existingCarton !== '' && Number(existingCarton) > 0 ? String(existingCarton) : '')
    setQty(editing ? String(product?.qty ?? '') : '')
    setMinQty(product?.minQty != null ? String(product.minQty) : '')
    setNote(product?.note || '')
    setError('')
    setSaving(false)
  }, [open, product, editing, presetBarcode])

  function chooseSection(preset) {
    setActiveSection(preset.key)
    setCategory(preset.category)

    const currentCode = String(barcode || '').trim()
    const isGeneratedPrefix = /^(PVC|PMP|PUMP|GEN)[-_]?\d+$/i.test(currentCode)
    if (!currentCode || isGeneratedPrefix) {
      const nextCode = nextSequentialCode(allProducts, preset.prefix)
      setBarcode(nextCode)
      if (!String(sku || '').trim() || isGeneratedPrefix) {
        setSku(nextCode)
      }
    }
  }

  async function save() {
    setError('')
    if (!name.trim()) { setError('اكتب اسم المنتج'); return }
    setSaving(true)
    try {
      const parsedCarton = Math.max(0, parseNum(unitsPerCarton))
      const payload = {
        name: name.trim(),
        sku: sku.trim(),
        barcode: String(barcode || '').trim(),
        category: category.trim(),
        unit: (unit || 'قطعة').trim(),
        unitsPerCarton: parsedCarton,
        minQty: parseNum(minQty),
        note: note.trim(),
      }
      if (editing) {
        await db.update('products', product.id, payload)
        toast('تم تحديث المنتج')
      } else {
        const opening = parseNum(qty)
        const saved = await db.insert('products', { ...payload, qty: opening })
        if (opening > 0) {
          await db.insert('movements', {
            productId: saved?.id || '',
            productName: payload.name,
            unit: payload.unit,
            type: 'in',
            typeLabel: 'وارد',
            qty: opening,
            signed: opening,
            before: 0,
            after: opening,
            note: 'رصيد افتتاحي',
            day: todayStr(),
            at: new Date().toISOString(),
          })
        }
        toast(`أُضيف ${payload.name}`)
      }
      onClose?.()
    } catch (e) {
      setError(e?.say || e?.message || 'تعذّر الحفظ، حاول مرة أخرى')
    } finally {
      setSaving(false)
    }
  }

  const cartonNum = Math.max(0, parseNum(unitsPerCarton))
  const qtyNum = Math.max(0, parseNum(qty))

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'تعديل منتج' : 'منتج جديد'}
      subtitle={editing ? product?.name : 'اسم المنتج والوحدة يكفيان للبدء'}
      footer={
        <button type="button" className="btn btn-primary w-full" onClick={save} disabled={saving}>
          {saving ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديلات' : 'إضافة المنتج'}
        </button>
      }
    >
      <div className="space-y-3.5">
        <div>
          <label className="label">اسم المنتج *</label>
          <input className="field" placeholder="مثال: كوع ٣٢ مم" value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <div>
          <label className="label">اختيار سريع للقسم والكود التسلسلي (تجريبي)</label>
          <div className="flex gap-1.5 flex-wrap">
            {SECTION_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => chooseSection(preset)}
                className={`rounded-full px-3 py-1.5 text-[12px] font-semibold border transition ${
                  activeSection === preset.key
                    ? 'bg-primary text-white border-transparent'
                    : 'bg-white text-primary/70 border-primary/15 hover:border-primary/30'
                }`}
              >
                {preset.label} ({preset.prefix}-…)
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">الكود الداخلي</label>
            <input className="field num" placeholder="اختياري" value={sku} onChange={(e) => setSku(e.target.value)} />
          </div>
          <div>
            <label className="label">التصنيف</label>
            <input className="field" placeholder="PVC / مضخات / باقي…" value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="label">الباركود (للمسح والملصقات)</label>
          <div className="flex gap-2">
            <input
              className="field num flex-1"
              dir="ltr"
              placeholder="مثال: PVC-1001 أو امسح/ولّد"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
            />
            <button type="button" onClick={() => setScanOpen(true)} aria-label="مسح باركود" className="btn btn-ghost !px-3">
              <ScanLine size={16} />
            </button>
            <button
              type="button"
              onClick={() => setBarcode(generateBarcode())}
              aria-label="توليد باركود"
              className="btn btn-ghost !px-3"
            >
              <Wand2 size={16} />
            </button>
          </div>
          <p className="text-[11px] text-primary/40 mt-1">اختيار القسم يولّد كوداً متسلسلاً تلقائياً، ويمكنك تعديله أو توليد باركود عشوائي.</p>
        </div>

        <div>
          <label className="label">وحدة القياس</label>
          <input className="field" placeholder="قطعة" value={unit} onChange={(e) => setUnit(e.target.value)} />
          <div className="mt-2 flex gap-1.5 flex-wrap">
            {UNITS.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnit(u)}
                className={`rounded-full px-3 py-1 text-[12px] font-medium border transition ${
                  unit === u ? 'bg-primary text-white border-transparent' : 'bg-white text-primary/60 border-primary/12'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label">عدد القطع في الكرتون (اختياري)</label>
          <input
            className="field num"
            inputMode="numeric"
            placeholder="مثال: 24"
            value={unitsPerCarton}
            onChange={(e) => setUnitsPerCarton(e.target.value)}
          />
          <p className="text-[11px] text-primary/40 mt-1">
            {cartonNum > 0 && qtyNum > 0
              ? `يعادل تقريباً ${fmtNum((qtyNum / cartonNum).toFixed(1))} كرتون بسعة ${fmtNum(cartonNum)} لكل كرتون.`
              : 'اتركه فارغاً إذا لم يكن للصنف سعة كرتون محددة.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{editing ? 'الرصيد الحالي' : 'الكمية الابتدائية'}</label>
            <input
              className="field num"
              inputMode="decimal"
              placeholder="0"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              disabled={editing}
            />
            {editing ? (
              <p className="text-[11px] text-primary/40 mt-1">الرصيد يتغيّر من الحركات والجرد</p>
            ) : null}
          </div>
          <div>
            <label className="label">حد التنبيه</label>
            <input
              className="field num"
              inputMode="decimal"
              placeholder="0"
              value={minQty}
              onChange={(e) => setMinQty(e.target.value)}
            />
            <p className="text-[11px] text-primary/40 mt-1">ينبّهك عند وصول الرصيد لهذا الحد</p>
          </div>
        </div>

        <div>
          <label className="label">ملاحظة</label>
          <input className="field" placeholder="موقع الرف، المورد…" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        {error ? <p className="text-[12.5px] text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">{error}</p> : null}
        {editing && onRequestDelete ? (
          <button
            type="button"
            onClick={() => onRequestDelete(product)}
            className="w-full py-2 text-[12.5px] font-semibold text-[#b3261e]/80 hover:text-[#b3261e]"
          >
            حذف هذا المنتج
          </button>
        ) : null}
        {!editing && parseNum(minQty) > 0 ? (
          <p className="text-[11.5px] text-primary/45">سيظهر المنتج في التنبيهات عندما ينزل رصيده إلى {fmtNum(parseNum(minQty))} أو أقل.</p>
        ) : null}
      </div>

      <ScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={(value) => { setScanOpen(false); setBarcode(value) }}
        title="مسح باركود المنتج"
        subtitle="امسح الباركود ليُربط بهذا المنتج"
      />
    </Modal>
  )
}
