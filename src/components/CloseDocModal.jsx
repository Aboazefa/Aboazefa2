import { useEffect, useState } from 'react'
import { CheckCircle2, Loader2 } from 'lucide-react'
import Modal from './Modal'
import { db } from '../lib/db'
import { toast } from './Toast'
import { fmtNum, num } from '../utils'

export default function CloseDocModal({ open, onClose, doc, onDone }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setNote('')
    setBusy(false)
    setError('')
  }, [open, doc?.id])

  if (!open || !doc) return null

  const lines = doc.lines || []
  const totalQty = lines.reduce((a, l) => a + num(l.qty), 0)
  const returnedQty = lines.reduce((a, l) => a + num(l.returned), 0)
  const remaining = Math.max(0, totalQty - returnedQty)

  async function confirm() {
    setError('')
    setBusy(true)
    try {
      await db.update('maintenance', doc.id, {
        lines,
        returnedQty,
        totalQty,
        status: 'closed',
        closedAt: new Date().toISOString(),
        closeNote: note.trim(),
      })
      toast('تم إغلاق الفاتورة')
      onDone?.()
      onClose?.()
    } catch (e) {
      setError(e?.say || 'تعذّر إغلاق الفاتورة، حاول مرة أخرى')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`إغلاق الفاتورة ${doc.docNo || ''}`}
      subtitle={doc.party || 'قسم الصيانة'}
      width="sm"
      footer={
        <div className="flex gap-2">
          <button className="btn btn-ghost flex-1" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
          <button className="btn btn-primary flex-1" onClick={confirm} disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
            {busy ? 'جارٍ الإغلاق…' : 'إغلاق الفاتورة'}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'مصروف', value: totalQty, color: '#6b4b8a' },
            { label: 'رجع للمخزن', value: returnedQty, color: '#2f6f8f' },
            { label: 'متبقٍ', value: remaining, color: remaining > 0 ? '#b4622a' : '#1f7a5c' },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl bg-primary/[0.04] px-2 py-2 text-center">
              <p className="text-[10.5px] text-primary/45">{c.label}</p>
              <p className="num font-display font-extrabold text-[16px]" style={{ color: c.color }}>
                {fmtNum(c.value)}
              </p>
            </div>
          ))}
        </div>

        <p className="text-[12.5px] text-primary/65 leading-relaxed">
          {remaining > 0
            ? `يتبقى ${fmtNum(remaining)} قطعة لم تُرجع من التركيب. عند الإغلاق تُعتبر مستهلكة في التركيب، وتنتقل الفاتورة إلى «مكتملة». الأرصدة لن تتغير لأن القطع خُصمت وقت الصرف.`
            : 'كل القطع رجعت إلى المخزون. عند الإغلاق تنتقل الفاتورة إلى «مكتملة».'}
        </p>

        <div>
          <label className="block text-[12px] font-semibold text-primary/70 mb-1.5">
            ملاحظة الإغلاق <span className="font-normal text-primary/40">(اختياري)</span>
          </label>
          <textarea
            className="field min-h-[70px]"
            placeholder="مثال: تم تركيب القطع المتبقية، أو تلف قطعتان"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        {error ? (
          <p className="text-[12.5px] text-[#b3261e] bg-[#b3261e]/8 rounded-xl px-3 py-2">{error}</p>
        ) : null}
      </div>
    </Modal>
  )
}
