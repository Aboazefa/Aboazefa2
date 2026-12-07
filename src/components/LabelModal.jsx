import { useEffect, useMemo, useRef, useState } from 'react'
import { Printer, Download, ScanLine, Wand2, Barcode as BarcodeIcon, Pencil } from 'lucide-react'
import Modal from './Modal'
import Barcode from './Barcode'
import ScanModal from './ScanModal'
import { db } from '../lib/db'
import { saveBlobFile } from '../lib/localExcel'
import { createPdfBlobFromElement } from '../lib/pdfReport'
import { toast } from './Toast'
import { fmtNum, generateBarcode, unitOf } from '../utils'

const COPIES = [1, 6, 12, 24, 48]

function sanitizeFilePart(value) {
  return String(value || 'ملصقات')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim() || 'ملصقات'
}

export default function LabelModal({ open, product, onClose }) {
  const sheetRef = useRef(null)
  const [code, setCode] = useState('')
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [copies, setCopies] = useState(12)
  const [scanOpen, setScanOpen] = useState(false)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (!open) return
    const initial = String(product?.barcode || product?.sku || '').trim()
    setCode(initial)
    setDraft(initial)
    setEditing(false)
    setCopies(initial ? 12 : 6)
    setBusy('')
  }, [open, product])

  const name = product?.name || 'منتج'
  const unit = product ? unitOf(product) : ''

  const labels = useMemo(() => Array.from({ length: copies }, (_, i) => i), [copies])

  async function persist(next) {
    if (!product?.id) return
    try {
      await db.update('products', product.id, { barcode: next })
    } catch (e) {
      toast(e?.say || 'تعذّر حفظ الباركود في المنتج', 'error')
    }
  }

  async function generate() {
    const next = String(generateBarcode() || '').trim()
    setCode(next)
    setDraft(next)
    setEditing(false)
    await persist(next)
    toast('تم توليد الباركود وحفظه في المنتج')
  }

  async function saveDraft() {
    const next = String(draft || '').trim()
    if (!next) { setEditing(false); return }
    setCode(next)
    setDraft(next)
    setEditing(false)
    await persist(next)
    toast('حُفظ الباركود في المنتج')
  }

  async function doPrint() {
    if (!sheetRef.current) return
    setBusy('print')
    const fileName = `طباعة-${sanitizeFilePart(name)}-${code || 'barcode'}.pdf`
    try {
      const pdfBlob = await createPdfBlobFromElement(sheetRef.current)
      const res = await saveBlobFile(pdfBlob, fileName, 'application/pdf')
      if (res === 'shared') {
        toast('اختر تطبيق الطباعة أو عارض PDF لإتمام الطباعة')
      } else if (res !== 'aborted') {
        toast('تم تجهيز ملف الطباعة PDF')
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        toast(err?.say || err?.message || 'تعذّر تجهيز الطباعة', 'error')
      }
    } finally {
      setBusy('')
    }
  }

  async function doPdf() {
    if (!sheetRef.current) return
    setBusy('pdf')
    const fileName = `ملصقات-${sanitizeFilePart(name)}-${code || 'barcode'}.pdf`
    try {
      const pdfBlob = await createPdfBlobFromElement(sheetRef.current)
      const res = await saveBlobFile(pdfBlob, fileName, 'application/pdf')
      if (res === 'shared') {
        toast('تم فتح خيارات الحفظ والمشاركة')
      } else if (res !== 'aborted') {
        toast('تم تجهيز ملف الملصقات PDF')
      }
    } catch (e) {
      if (e?.name !== 'AbortError') {
        toast(e?.say || e?.message || 'تعذّر إنشاء ملف PDF', 'error')
      }
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ملصقات الباركود"
      subtitle={name}
      width="lg"
      footer={
        code ? (
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost flex-1" onClick={doPdf} disabled={Boolean(busy)}>
              <Download size={16} /> {busy === 'pdf' ? 'جارٍ التحضير…' : 'تنزيل PDF'}
            </button>
            <button type="button" className="btn btn-primary flex-1" onClick={doPrint} disabled={Boolean(busy)}>
              <Printer size={16} /> {busy === 'print' ? 'جارٍ الطباعة…' : 'طباعة'}
            </button>
          </div>
        ) : null
      }
    >
      <div className="space-y-4">
        {!code ? (
          <div className="rounded-2xl bg-primary/[0.05] p-4">
            <div className="flex items-start gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
                <BarcodeIcon size={17} />
              </span>
              <div className="min-w-0">
                <p className="font-display font-bold text-[14px] text-primary">لا يوجد باركود لهذا المنتج بعد</p>
                <p className="mt-1 text-[12.5px] text-primary/60 leading-relaxed">
                  ولّد رقماً خاصاً به، اطبعه على ملصق، والصقه على المنتج — ثم امسحه من الكاميرا عند السحب.
                </p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" onClick={generate}>
                <Wand2 size={16} /> توليد باركود
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setScanOpen(true)}>
                <ScanLine size={16} /> مسح باركود موجود
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-primary/[0.05] px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] text-primary/50">الباركود المرتبط بالمنتج</p>
                <p className="num text-[14px] font-bold text-primary truncate" dir="ltr">{code}</p>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button
                  type="button"
                  className="btn btn-ghost !min-h-0 !py-1.5 !px-3 !text-[12px]"
                  onClick={() => { setDraft(code); setEditing(true) }}
                >
                  <Pencil size={13} /> تعديل
                </button>
                <button
                  type="button"
                  className="btn btn-ghost !min-h-0 !py-1.5 !px-3 !text-[12px]"
                  onClick={generate}
                >
                  <Wand2 size={13} /> جديد
                </button>
              </div>
            </div>

            {editing ? (
              <div className="flex items-center gap-2">
                <input
                  className="field num flex-1"
                  value={draft}
                  dir="ltr"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveDraft() }}
                  placeholder="اكتب الباركود"
                />
                <button type="button" className="btn btn-primary !px-4" onClick={saveDraft}>حفظ</button>
              </div>
            ) : null}

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="label !mb-0">عدد الملصقات</p>
                <p className="text-[11px] text-primary/45">ورقة A4 — ٣ أعمدة</p>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {COPIES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCopies(n)}
                    className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold border transition num ${
                      copies === n ? 'bg-primary text-white border-transparent' : 'bg-white text-primary/60 border-primary/12'
                    }`}
                  >
                    {fmtNum(n)}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-primary/10 bg-primary/[0.03] p-2 overflow-x-auto">
              <div
                ref={sheetRef}
                dir="rtl"
                style={{
                  width: '960px',
                  margin: '0 auto',
                  padding: '14px',
                  backgroundColor: '#ffffff',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '12px',
                  boxSizing: 'border-box',
                }}
              >
                {labels.map((i) => (
                  <div
                    key={i}
                    style={{
                      border: '1px solid #d9d3c5',
                      borderRadius: '10px',
                      padding: '10px 10px 8px',
                      backgroundColor: '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '5px',
                      overflow: 'hidden',
                      breakInside: 'avoid',
                      pageBreakInside: 'avoid',
                      boxSizing: 'border-box',
                    }}
                  >
                    <div
                      style={{
                        fontFamily: "'Cairo', 'Tajawal', 'Noto Sans Arabic', sans-serif",
                        fontSize: '15px',
                        fontWeight: 700,
                        color: '#000000',
                        textAlign: 'center',
                        lineHeight: 1.4,
                        minHeight: '32px',
                        maxWidth: '100%',
                        width: '100%',
                        wordBreak: 'break-word',
                      }}
                    >
                      {name}
                    </div>
                    <Barcode value={code} height={56} />
                    <div
                      dir="ltr"
                      style={{
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        letterSpacing: '1px',
                        color: '#000000',
                      }}
                    >
                      {code}
                    </div>
                    <div style={{ fontSize: '11px', fontWeight: 500, color: '#444444' }}>{unit}</div>
                  </div>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-primary/45 text-center">
              اطبع الورقة على ملصق لاصق أو ورق عادي، وقصّها والصقها على المنتج.
            </p>
          </>
        )}

        <ScanModal
          open={scanOpen}
          onClose={() => setScanOpen(false)}
          onScan={async (value) => {
            const cleaned = String(value || '').trim()
            if (!cleaned) return
            setScanOpen(false)
            setCode(cleaned)
            setDraft(cleaned)
            await persist(cleaned)
            toast('حُفظ الباركود الممسوح في المنتج')
          }}
          title="مسح باركود المنتج"
          subtitle="امسح الباركود المطبوع على المنتج لربطه"
        />
      </div>
    </Modal>
  )
}
