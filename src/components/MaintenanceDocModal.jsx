import { useRef, useState } from 'react'
import { Calendar, CheckCircle2, Download, Loader2, PlusCircle, RotateCcw, Unlock, Wrench } from 'lucide-react'
import Modal from './Modal'
import CloseDocModal from './CloseDocModal'
import { db } from '../lib/db'
import { createPdfBlobFromElement } from '../lib/pdfReport'
import { toast } from './Toast'
import { fmtDate, fmtNum, num } from '../utils'

const BANNER_SRC = '/clean-water-banner.jpg'

const STATUS = {
  open: { label: 'قيد التركيب', color: '#6b4b8a', bg: 'rgba(107,75,138,0.12)' },
  partial: { label: 'مرتجع جزئياً', color: '#b4622a', bg: 'rgba(180,98,42,0.13)' },
  closed: { label: 'مكتمل', color: '#1f7a5c', bg: 'rgba(31,122,92,0.12)' },
}

export default function MaintenanceDocModal({ open, onClose, doc, onReturn, onAddItems, onDone }) {
  const [busy, setBusy] = useState(false)
  const [closeOpen, setCloseOpen] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [bannerOk, setBannerOk] = useState(true)
  const printRef = useRef(null)

  if (!open || !doc) return null
  const lines = doc.lines || []
  const totalQty = lines.reduce((a, l) => a + num(l.qty), 0)
  const returnedQty = lines.reduce((a, l) => a + num(l.returned), 0)
  const remaining = Math.max(0, totalQty - returnedQty)
  const isCompleted = doc.status === 'closed' || (returnedQty > 0 && remaining === 0)
  const canAddMore = doc.status !== 'closed'
  const st = STATUS[doc.status] || STATUS.open

  const withdrawals = Array.isArray(doc.withdrawals) && doc.withdrawals.length
    ? doc.withdrawals
    : lines.length
      ? [{
          id: `wd-init-${doc.id}`,
          date: doc.date || '',
          at: doc.at || '',
          note: doc.note || '',
          items: lines.map((l) => ({
            productId: l.productId,
            productName: l.productName || 'منتج',
            unit: l.unit || '',
            qty: num(l.qty),
          })),
        }]
      : []

  async function makePdf() {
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

      const fileName = `فاتورة-${doc.docNo || 'صيانة'}.pdf`
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = fileName
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()

      toast('تم إرسال أمر تنزيل الفاتورة PDF')
    } catch (e) {
      toast(e?.message || e?.say || 'تعذّر إنشاء الملف', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function reopen() {
    setReopening(true)
    try {
      const status = returnedQty > 0 ? 'partial' : 'open'
      await db.update('maintenance', doc.id, { status, closedAt: '', closeNote: '' })
      toast('أعيد فتح الفاتورة')
      onDone?.()
    } catch (e) {
      toast(e?.say || 'تعذر إعادة الفتح', 'error')
    } finally {
      setReopening(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={`فاتورة ${doc.docNo || ''}`}
        subtitle={doc.party || 'قسم الصيانة'}
        width="lg"
        footer={
          <div className="space-y-2">
            {canAddMore ? (
              <button
                className="btn btn-ghost w-full border border-primary/15"
                onClick={() => onAddItems?.(doc)}
                disabled={busy}
              >
                <PlusCircle size={16} /> إضافة أصناف / سحب جديد
              </button>
            ) : null}

            <div className="flex gap-2">
              {isCompleted ? (
                <button
                  className="btn flex-1 text-white"
                  style={{ backgroundColor: '#1f7a5c' }}
                  onClick={makePdf}
                  disabled={busy}
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                  تنزيل الفاتورة PDF
                </button>
              ) : null}
              {remaining > 0 ? (
                <button
                  className="btn flex-1 text-white"
                  style={{ backgroundColor: '#6b4b8a' }}
                  onClick={() => onReturn?.(doc)}
                >
                  <RotateCcw size={16} /> إرجاع من التركيب
                </button>
              ) : null}
            </div>
            {doc.status !== 'closed' ? (
              <button className="btn btn-primary w-full" onClick={() => setCloseOpen(true)} disabled={busy}>
                <CheckCircle2 size={16} /> إنهاء الفاتورة وإغلاقها
              </button>
            ) : (
              <button className="btn btn-ghost w-full" onClick={reopen} disabled={reopening}>
                {reopening ? <Loader2 size={16} className="animate-spin" /> : <Unlock size={16} />}
                إعادة فتح الفاتورة
              </button>
            )}
          </div>
        }
      >
        <div ref={printRef} className="space-y-3 bg-white p-1">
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

          <div className="border-b border-primary/10 pb-2">
            <p className="font-display font-extrabold text-[16px] text-primary">
              فاتورة {doc.docNo || ''} — {doc.party || 'قسم الصيانة'}
            </p>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <span
                className="rounded-full px-2.5 py-1 text-[11px] font-bold"
                style={{ color: st.color, backgroundColor: st.bg }}
              >
                {st.label}
              </span>
              <span className="text-[11.5px] text-primary/50 num">{fmtDate((doc.date || '') + 'T00:00:00')}</span>
              <span className="text-[11.5px] text-primary/50">
                {lines.length} صنف · {fmtNum(totalQty)} قطعة
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'مصروف', value: totalQty, color: '#6b4b8a' },
              { label: 'مرتجع', value: returnedQty, color: '#2f6f8f' },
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

          <div className="space-y-1.5">
            {lines.map((l, i) => {
              const remain = Math.max(0, num(l.qty) - num(l.returned))
              return (
                <div key={`${l.productId}-${i}`} className="card p-2.5 flex items-center gap-2">
                  <Wrench size={14} className="text-primary/30 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-primary truncate">{l.productName || 'منتج'}</p>
                    <p className="text-[10.5px] text-primary/45 num">
                      رجع {fmtNum(l.returned || 0)} من {fmtNum(l.qty)} {l.unit || ''}
                    </p>
                  </div>
                  <span
                    className="num text-[12.5px] font-bold shrink-0"
                    style={{ color: remain > 0 ? '#b4622a' : '#1f7a5c' }}
                  >
                    {fmtNum(remain)}
                    <span className="text-[10px] font-normal text-primary/40 ms-1">متبقٍ</span>
                  </span>
                </div>
              )
            })}
          </div>

          {withdrawals.length ? (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11.5px] font-bold text-primary/70 flex items-center gap-1.5">
                <Calendar size={13} className="text-[#6b4b8a]" />
                سجل السحوبات بالتواريخ ({withdrawals.length} دفعة)
              </p>
              <div className="space-y-1.5">
                {withdrawals.map((w, idx) => (
                  <div key={w.id || idx} className="rounded-xl bg-primary/[0.035] border border-primary/8 px-3 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#6b4b8a] num">
                        دفعة {idx + 1} · {w.date ? fmtDate(`${w.date}T00:00:00`) : '—'}
                      </span>
                      {w.note ? <span className="text-primary/50 truncate">{w.note}</span> : null}
                    </div>
                    <div className="space-y-0.5">
                      {(w.items || []).map((it, j) => (
                        <div key={j} className="flex items-center justify-between text-[12px] text-primary/80">
                          <span className="truncate">{it.productName || 'منتج'}</span>
                          <span className="num font-semibold shrink-0">
                            {fmtNum(num(it.qty))} {it.unit || ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {doc.note ? (
            <p className="rounded-xl bg-primary/[0.05] px-3 py-2 text-[12px] text-primary/60">ملاحظة: {doc.note}</p>
          ) : null}

          {doc.status === 'closed' ? (
            <div className="rounded-xl bg-[#1f7a5c]/8 px-3 py-2 text-[12px] leading-relaxed text-[#1f7a5c]">
              الفاتورة مكتملة — استهلك في التركيب {fmtNum(remaining)} قطعة، ورجع للمخزن {fmtNum(returnedQty)} قطعة.
              {doc.closeNote ? ` (${doc.closeNote})` : ''}
            </div>
          ) : null}
        </div>
      </Modal>

      <CloseDocModal
        open={closeOpen}
        doc={doc}
        onClose={() => setCloseOpen(false)}
        onDone={() => { setCloseOpen(false); onDone?.(); onClose?.() }}
      />
    </>
  )
}
