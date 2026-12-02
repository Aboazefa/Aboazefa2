import { useEffect, useMemo, useState } from 'react'
import { Search, ScanLine, Trash2, Loader2, Wrench, PackagePlus } from 'lucide-react'
import Modal from './Modal'
import ScanModal from './ScanModal'
import { db } from '../lib/db'
import { toast } from './Toast'
import {
  MOVE_TYPES, findByCode, fmtNum, nextDocNo, num, parseNum, qtyOf, todayStr, unitOf,
} from '../utils'

export default function MaintenanceModal({ open, onClose, products = [], docs = [], existingDoc = null, onSaved }) {
  const isAppend = Boolean(existingDoc?.id)

  const [party, setParty] = useState('قسم الصيانة')
  const [date, setDate] = useState(todayStr())
  const [note, setNote] = useState('')
  const [lines, setLines] = useState([])
  const [search, setSearch] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setParty(existingDoc?.party || 'قسم الصيانة')
    setDate(todayStr())
    setNote('')
    setLines([])
    setSearch('')
    setScanOpen(false)
    setBusy(false)
    setError('')
  }, [open, existingDoc])

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return products.slice(0, 30)
    return products
      .filter((p) => `${p.name || ''} ${p.sku || ''} ${p.barcode || ''}`.toLowerCase().includes(q))
      .slice(0, 30)
  }, [products, search])

  function addProduct(p) {
    if (!p) return
    setError('')
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id)
      if (idx >= 0) {
        const copy = [...prev]
        copy[idx] = { ...copy[idx], qty: String(parseNum(copy[idx].qty) + 1) }
        return copy
      }
      return [...prev, { key: `${p.id}-${Date.now()}`, productId: p.id, qty: '1' }]
    })
    setSearch('')
  }

  function pickCode(value) {
    const hit = findByCode(products, value)
    setScanOpen(false)
    if (hit) addProduct(hit)
    else setError(`لا يوجد منتج مطابق لهذا الباركود: ${value}`)
  }

  function setQtyAt(index, value) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, qty: value } : l)))
  }

  function removeAt(index) {
    setLines((prev) => prev.filter((_, i) => i !== index))
  }

  const total = lines.reduce((a, l) => a + parseNum(l.qty), 0)

  async function save() {
    setError('')
    const valid = lines
      .map((l) => ({ ...l, amount: parseNum(l.qty) }))
      .filter((l) => l.amount > 0)
    if (!valid.length) {
      setError('أضف صنفاً واحداً على الأقل بكمية أكبر من صفر')
      return
    }
    for (const l of valid) {
      const p = productMap.get(l.productId)
      if (!p) {
        setError('أحد الأصناف لم يعد موجوداً في القائمة')
        return
      }
      if (l.amount > qtyOf(p)) {
        setError(`الكمية المطلوبة من «${p.name}» أكبر من الرصيد المتوفر (${fmtNum(qtyOf(p))} ${unitOf(p)})`)
        return
      }
    }

    setBusy(true)
    try {
      const at = new Date().toISOString()
      const moveDay = date || todayStr()
      const recipient = isAppend ? (existingDoc.party || 'قسم الصيانة') : (party.trim() || 'قسم الصيانة')
      const addedItems = valid.map((l) => {
        const p = productMap.get(l.productId)
        return {
          productId: l.productId,
          productName: p.name || '',
          barcode: p.barcode || '',
          unit: unitOf(p),
          qty: l.amount,
          returned: 0,
        }
      })
      const addedQty = addedItems.reduce((a, l) => a + l.qty, 0)

      let targetId = existingDoc?.id || ''
      let docNo = existingDoc?.docNo || ''

      if (isAppend) {
        targetId = existingDoc.id
        docNo = existingDoc.docNo || ''
        const prevLines = existingDoc.lines || []
        const lineMap = new Map(prevLines.map((l) => [l.productId, { ...l }]))

        for (const item of addedItems) {
          const found = lineMap.get(item.productId)
          if (found) {
            found.qty = num(found.qty) + item.qty
            found.unit = found.unit || item.unit
            found.productName = found.productName || item.productName
          } else {
            lineMap.set(item.productId, { ...item })
          }
        }

        const mergedLines = Array.from(lineMap.values())
        const totalQty = mergedLines.reduce((a, l) => a + num(l.qty), 0)
        const returnedQty = mergedLines.reduce((a, l) => a + num(l.returned), 0)

        const existingWithdrawals = Array.isArray(existingDoc.withdrawals) && existingDoc.withdrawals.length
          ? existingDoc.withdrawals
          : prevLines.length
            ? [{
                id: `wd-init-${existingDoc.id}`,
                date: existingDoc.date || moveDay,
                at: existingDoc.at || at,
                note: existingDoc.note || 'سحب أولي',
                items: prevLines.map((l) => ({
                  productId: l.productId,
                  productName: l.productName || '',
                  unit: l.unit || '',
                  qty: num(l.qty),
                })),
              }]
            : []

        const newWithdrawal = {
          id: `wd-${Date.now()}`,
          date: moveDay,
          at,
          note: note.trim(),
          items: addedItems.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            unit: item.unit,
            qty: item.qty,
          })),
        }

        const nextStatus = returnedQty > 0 ? 'partial' : 'open'

        await db.update('maintenance', targetId, {
          status: nextStatus,
          lines: mergedLines,
          totalQty,
          totalCount: mergedLines.length,
          returnedQty,
          withdrawals: [...existingWithdrawals, newWithdrawal],
          updatedAt: at,
        })
      } else {
        targetId = `doc-${Date.now()}`
        docNo = nextDocNo(docs)

        const initialWithdrawal = {
          id: `wd-${Date.now()}`,
          date: moveDay,
          at,
          note: note.trim(),
          items: addedItems.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            unit: item.unit,
            qty: item.qty,
          })),
        }

        await db.insert('maintenance', {
          id: targetId,
          docNo,
          party: recipient,
          date: moveDay,
          note: note.trim(),
          status: 'open',
          lines: addedItems,
          withdrawals: [initialWithdrawal],
          totalQty: addedQty,
          totalCount: addedItems.length,
          returnedQty: 0,
          at,
        })
      }

      const moveNote = [
        isAppend ? `إضافة سحب على الفاتورة ${docNo}` : `صرف إلى ${recipient}`,
        `فاتورة ${docNo}`,
        note.trim(),
      ].filter(Boolean).join(' · ')

      const moves = []
      for (const l of addedItems) {
        let before = qtyOf(productMap.get(l.productId))
        try {
          const fresh = await db.get('products', l.productId)
          if (fresh) before = num(fresh.qty)
        } catch (e) { /* يستخدم الرصيد المعروض */ }

        const after = before - l.qty
        await db.update('products', l.productId, { qty: after })

        moves.push({
          productId: l.productId,
          productName: l.productName,
          barcode: l.barcode,
          unit: l.unit,
          type: 'issue',
          typeLabel: MOVE_TYPES.issue.label,
          qty: l.qty,
          signed: -l.qty,
          before,
          after,
          note: moveNote,
          day: moveDay,
          at,
          docId: targetId,
          docNo,
          party: recipient,
        })
      }
      await db.insertMany('movements', moves)

      toast(
        isAppend
          ? `تمت إضافة ${fmtNum(addedQty)} قطعة إلى الفاتورة ${docNo}`
          : `تم إنشاء الفاتورة ${docNo} — ${addedItems.length} صنف`
      )
      onSaved?.(targetId)
      onClose?.()
    } catch (e) {
      setError(e?.say || e?.message || 'تعذّر حفظ الفاتورة، حاول مرة أخرى')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAppend ? `إضافة سحب للفاتورة ${existingDoc?.docNo || ''}` : 'فاتورة صرف إلى الصيانة'}
      subtitle={
        isAppend
          ? `الجهة: ${existingDoc?.party || 'قسم الصيانة'} — يُخصم السحب الجديد ويُوثّق بتاريخه`
          : 'أصناف متعددة بكميات مختلفة في فاتورة واحدة'
      }
      width="lg"
      footer={
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-primary/45">
              {isAppend ? 'قطع السحب الجديد' : 'إجمالي القطع'}
            </p>
            <p className="num font-display font-extrabold text-[16px] text-primary leading-tight">{fmtNum(total)}</p>
          </div>
          <button className="btn btn-primary flex-1" onClick={save} disabled={busy || !products.length}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Wrench size={16} />}
            {busy ? 'جارٍ الحفظ…' : isAppend ? 'تأكيد إضافة السحب' : 'حفظ الفاتورة'}
          </button>
        </div>
      }
    >
      {!products.length ? (
        <p className="text-sm text-primary/60 py-6 text-center">أضف منتجاً أولاً من صفحة المنتجات.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">الجهة المستلمة</label>
              <input
                className="field"
                placeholder="قسم الصيانة / اسم الفني"
                value={party}
                disabled={isAppend}
                onChange={(e) => setParty(e.target.value)}
              />
            </div>
            <div>
              <label className="label">{isAppend ? 'تاريخ دفعة السحب' : 'التاريخ'}</label>
              <input
                type="date"
                className="field num"
                value={date}
                onChange={(e) => setDate(e.target.value || todayStr())}
              />
            </div>
          </div>

          <div>
            <label className="label">
              {isAppend ? 'إضافة أصناف أو كميات جديدة للفاتورة' : 'إضافة صنف للفاتورة'}
            </label>
            <div className="flex gap-2 mb-2">
              <div className="relative flex-1">
                <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-primary/35" />
                <input
                  className="field !ps-9"
                  placeholder="ابحث بالاسم أو الباركود…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    const hit = findByCode(products, search) || filtered[0]
                    if (hit) addProduct(hit)
                  }}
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

            {search.trim() ? (
              <div className="max-h-44 overflow-y-auto rounded-2xl border border-primary/10 divide-y divide-primary/5 mb-2">
                {filtered.length === 0 ? (
                  <p className="p-3 text-center text-[12.5px] text-primary/45">لا يوجد منتج بهذا الاسم</p>
                ) : (
                  filtered.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => addProduct(p)}
                      className="w-full text-start px-3 py-2 hover:bg-primary/[0.04] flex items-center justify-between gap-3"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium text-primary">{p.name}</span>
                        <span className="block text-[10.5px] text-primary/40 num">{p.barcode || p.sku || ''}</span>
                      </span>
                      <span className="shrink-0 num text-[12px] font-semibold text-primary/70">
                        {fmtNum(qtyOf(p))} <span className="text-[10px] font-normal text-primary/40">{unitOf(p)}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            ) : null}

            {lines.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-primary/15 px-4 py-6 text-center">
                <PackagePlus size={20} className="mx-auto text-primary/30" />
                <p className="mt-1.5 text-[12.5px] text-primary/45">
                  {isAppend
                    ? 'اختر الأصناف أو الكميات الجديدة المراد إضافتها على هذه الفاتورة.'
                    : 'لم تُضف أصنافاً بعد — ابحث أو امسح الباركود.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {lines.map((l, i) => {
                  const p = productMap.get(l.productId)
                  const stock = qtyOf(p)
                  const over = parseNum(l.qty) > stock
                  return (
                    <div key={l.key} className="card p-2.5 flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-primary truncate">{p?.name || 'منتج'}</p>
                        <p className="text-[10.5px] text-primary/45 num">
                          الرصيد {fmtNum(stock)} {unitOf(p)}
                        </p>
                      </div>
                      <input
                        className={`field num !w-[76px] !px-2 text-center ${over ? '!border-[#b3261e]' : ''}`}
                        inputMode="decimal"
                        value={l.qty}
                        onChange={(e) => setQtyAt(i, e.target.value)}
                      />
                      <span className="text-[10.5px] text-primary/40 shrink-0 w-8">{unitOf(p)}</span>
                      <button
                        onClick={() => removeAt(i)}
                        aria-label="حذف الصنف"
                        className="w-9 h-9 grid place-items-center rounded-xl bg-[#b3261e]/8 text-[#b3261e]/70 shrink-0"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div>
            <label className="label">ملاحظة (اختياري)</label>
            <input
              className="field"
              placeholder={isAppend ? 'مثال: دفعة اليوم الثاني لتركيب الفلتر' : 'مثال: قطع لتركيب موقع العميل'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error ? (
            <p className="text-[12.5px] text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">{error}</p>
          ) : null}
        </div>
      )}

      <ScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={pickCode}
        title="امسح باركود الصنف"
        subtitle="سيُضاف إلى الفاتورة"
      />
    </Modal>
  )
}
