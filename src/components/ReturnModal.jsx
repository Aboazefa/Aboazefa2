import { useEffect, useMemo, useState } from 'react'
import { Loader2, RotateCcw, ListChecks } from 'lucide-react'
import Modal from './Modal'
import { db } from '../lib/db'
import { toast } from './Toast'
import { MOVE_TYPES, fmtNum, num, parseNum, qtyOf, todayStr, unitOf } from '../utils'

export default function ReturnModal({ open, onClose, doc, products = [], onDone }) {
  const [vals, setVals] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const lines = useMemo(() => (doc?.lines ? doc.lines : []), [doc])

  useEffect(() => {
    if (!open || !doc) return
    setVals((doc.lines || []).map(() => ''))
    setBusy(false)
    setError('')
  }, [open, doc])

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  function remainingOf(line) {
    return Math.max(0, num(line?.qty) - num(line?.returned || 0))
  }

  function setVal(i, value) {
    setVals((prev) => prev.map((v, idx) => (idx === i ? value : v)))
  }

  function fillAll() {
    setVals(lines.map((l) => String(remainingOf(l))))
  }

  function clearAll() {
    setVals(lines.map(() => ''))
  }

  const picks = lines
    .map((l, i) => ({ i, line: l, value: Math.min(Math.max(0, parseNum(vals[i])), remainingOf(l)) }))
    .filter((p) => p.value > 0)
  const totalReturn = picks.reduce((a, p) => a + p.value, 0)

  async function save() {
    setError('')
    if (!doc) return
    if (!picks.length) {
      setError('اكتب الكميات التي رجعت من التركيب')
      return
    }

    setBusy(true)
    try {
      const at = new Date().toISOString()
      const day = todayStr()
      const moves = []

      for (const p of picks) {
        const l = p.line
        const prod = productMap.get(l.productId)
        let before = qtyOf(prod)
        try {
          const fresh = await db.get('products', l.productId)
          if (fresh) before = num(fresh.qty)
        } catch (e) { /* يستخدم الرصيد المعروض */ }

        const after = before + p.value
        await db.update('products', l.productId, { qty: after })

        moves.push({
          productId: l.productId,
          productName: l.productName || prod?.name || '',
          barcode: l.barcode || prod?.barcode || '',
          unit: l.unit || unitOf(prod),
          type: 'return',
          typeLabel: MOVE_TYPES.return.label,
          qty: p.value,
          signed: p.value,
          before,
          after,
          note: [`إرجاع من التركيب${doc.party ? ` — ${doc.party}` : ''}`, doc.docNo ? `فاتورة ${doc.docNo}` : '']
            .filter(Boolean)
            .join(' · '),
          day,
          at,
          docId: doc.id,
          docNo: doc.docNo || '',
          party: doc.party || '',
        })
      }

      await db.insertMany('movements', moves)

      const map = new Map(picks.map((p) => [p.i, p.value]))
      const newLines = lines.map((l, i) => ({ ...l, returned: num(l.returned) + (map.get(i) || 0) }))
      const returnedQty = newLines.reduce((a, l) => a + num(l.returned), 0)
      const totalQty = newLines.reduce((a, l) => a + num(l.qty), 0)
      const status = newLines.every((l) => num(l.returned) >= num(l.qty))
        ? 'closed'
        : returnedQty > 0
          ? 'partial'
          : 'open'

      await db.update('maintenance', doc.id, { lines: newLines, returnedQty, totalQty, status })

      toast(`تم إرجاع ${fmtNum(totalReturn)} قطعة إلى المخزون`)
      onDone?.()
      onClose?.()
    } catch (e) {
      setError(e?.say || e?.message || 'تعذّر حفظ المرتجع، حاول مرة أخرى')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`إرجاع من التركيب — ${doc?.docNo || ''}`}
      subtitle={`${doc?.party || ''} · اكتب ما رجع من كل صنف`}
      width="lg"
      footer={
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-primary/45">إجمالي المرتجع</p>
            <p className="num font-display font-extrabold text-[16px] text-[#2f6f8f] leading-tight">{fmtNum(totalReturn)}</p>
          </div>
          <button
            className="btn flex-1 text-white"
            style={{ backgroundColor: '#2f6f8f' }}
            onClick={save}
            disabled={busy || !lines.length}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />}
            {busy ? 'جارٍ الحفظ…' : 'حفظ المرتجع'}
          </button>
        </div>
      }
    >
      {!lines.length ? (
        <p className="text-sm text-primary/60 py-6 text-center">لا أصناف في هذه الفاتورة.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button className="btn btn-ghost !min-h-0 !py-1.5 !px-3 !text-[12px]" onClick={fillAll}>
              <ListChecks size={14} /> رجّع الكل
            </button>
            <button className="btn btn-ghost !min-h-0 !py-1.5 !px-3 !text-[12px]" onClick={clearAll}>
              تفريغ
            </button>
          </div>

          <div className="space-y-2">
            {lines.map((l, i) => {
              const remain = remainingOf(l)
              const value = parseNum(vals[i])
              const over = value > remain
              const done = remain === 0
              return (
                <div
                  key={`${l.productId}-${i}`}
                  className={`card p-2.5 flex items-center gap-2 ${done ? 'opacity-55' : ''}`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-primary truncate">{l.productName || 'منتج'}</p>
                    <p className="text-[10.5px] text-primary/45 num">
                      مصروف {fmtNum(l.qty)} · رجع {fmtNum(l.returned || 0)} · متبقٍ {fmtNum(remain)}
                    </p>
                  </div>
                  <input
                    className={`field num !w-[76px] !px-2 text-center ${over ? '!border-[#b3261e]' : ''}`}
                    inputMode="decimal"
                    placeholder="0"
                    value={vals[i] || ''}
                    disabled={done}
                    onChange={(e) => setVal(i, e.target.value)}
                  />
                  <span className="text-[10.5px] text-primary/40 shrink-0 w-8">{l.unit || ''}</span>
                </div>
              )
            })}
          </div>

          {error ? (
            <p className="text-[12.5px] text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">{error}</p>
          ) : null}
        </div>
      )}
    </Modal>
  )
}
