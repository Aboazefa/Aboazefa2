import { useEffect, useMemo, useRef, useState } from 'react'
import { Printer, Download, ScanLine, Wand2, Barcode as BarcodeIcon, Pencil } from 'lucide-react'
import Modal from './Modal'
import Barcode from './Barcode'
import ScanModal from './ScanModal'
import { db } from '../lib/db'
import { print } from '../lib/print'
import { docs } from '../lib/docs'
import { download } from '../lib/download'
import { toast } from './Toast'
import { fmtNum, generateBarcode, unitOf } from '../utils'

const COPIES = [1, 6, 12, 24, 48]

function openPrintPopupFallback(element, title) {
  if (!element || typeof window === 'undefined') return false
  const win = window.open('', '_blank', 'width=820,height=980')
  if (!win) return false

  const safeTitle = String(title || 'ملصقات الباركود').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  win.document.open()
  win.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    @page { size: A4; margin: 6mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 8px;
      background: #ffffff;
      font-family: 'Tajawal', 'IBM Plex Sans Arabic', sans-serif;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  ${element.outerHTML}
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () {
        window.focus();
        window.print();
      }, 250);
    });
  </script>
</body>
</html>`)
  win.document.close()
  return true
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
    const next = generateBarcode()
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
    setEditing(false)
    await persist(next)
    toast('حُفظ الباركود في المنتج')
  }

  async function doPrint() {
    if (!sheetRef.current) return
    setBusy('print')
    try {
      if (typeof print?.printElement === 'function') {
        await print.printElement(sheetRef.current, { title: `ملصقات ${name}`, size: 'A4', margin: '6mm' })
        return
      }
      const opened = openPrintPopupFallback(sheetRef.current, `ملصقات ${name}`)
      if (opened) {
        toast('تم فتح نافذة الطباعة')
      } else {
        window.print?.()
        toast('تم إرسال أمر الطباعة')
      }
    } catch {
      const opened = openPrintPopupFallback(sheetRef.current, `ملصقات ${name}`)
      if (opened) {
        toast('تم فتح نافذة الطباعة')
      } else {
        try {
          window.print?.()
          toast('تم إرسال أمر الطباعة')
        } catch (err) {
          toast(err?.say || err?.message || 'تعذّرت الطباعة', 'error')
        }
      }
    } finally {
      setBusy('')
    }
  }

  async function doPdf() {
    if (!sheetRef.current) return
    setBusy('pdf')
    const fileName = `ملصقات-${name}.pdf`
    try {
      if (typeof docs?.pdfFromElement === 'function') {
        const file = await docs.pdfFromElement(sheetRef.current, {
          filename: fileName,
          title: `ملصقات ${name}`,
          size: 'A4',
          margin: '6mm',
        })
        if (typeof download?.saveFile === 'function') {
          await download.saveFile(file, fileName)
        }
        toast('ملف الملصقات جاهز')
        return
      }
      openPrintPopupFallback(sheetRef.current, `ملصقات ${name}`)
      toast('يمكنك حفظ الملصقات كـ PDF من نافذة الطباعة')
    } catch (e) {
      toast(e?.say || e?.message || 'تعذّر إنشاء الملف', 'error')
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
                  width: '720px',
                  margin: '0 auto',
                  padding: '10px',
                  backgroundColor: '#ffffff',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '8px',
                  boxSizing: 'border-box',
                }}
              >
                {labels.map((i) => (
                  <div
                    key={i}
                    style={{
                      border: '1px solid #d9d3c5',
                      borderRadius: '8px',
                      padding: '7px 8px 6px',
                      backgroundColor: '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '3px',
                      breakInside: 'avoid',
                      pageBreakInside: 'avoid',
                      boxSizing: 'border-box',
                    }}
                  >
                    <div
                      style={{
                        fontFamily: "'Tajawal', 'IBM Plex Sans Arabic', sans-serif",
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: '#111111',
                        textAlign: 'center',
                        lineHeight: 1.2,
                        maxHeight: '28px',
                        overflow: 'hidden',
                        width: '100%',
                      }}
                    >
                      {name}
                    </div>
                    <Barcode value={code} height={40} />
                    <div
                      dir="ltr"
                      style={{
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: '10px',
                        letterSpacing: '1px',
                        color: '#111111',
                      }}
                    >
                      {code}
                    </div>
                    <div style={{ fontSize: '8.5px', color: '#666666' }}>{unit}</div>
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
            setScanOpen(false)
            setCode(value)
            setDraft(value)
            await persist(value)
            toast('حُفظ الباركود الممسوح في المنتج')
          }}
          title="مسح باركود المنتج"
          subtitle="امسح الباركود المطبوع على المنتج لربطه"
        />
      </div>
    </Modal>
  )
}
