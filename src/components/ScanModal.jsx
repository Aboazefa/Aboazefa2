import { useEffect, useRef, useState } from 'react'
import { Keyboard } from 'lucide-react'
import Modal from './Modal'
import BarcodeScanner from './BarcodeScanner'

export default function ScanModal({ open, onClose, onScan, title = 'مسح باركود', subtitle = 'وجّه الكاميرا نحو الباركود' }) {
  const [manual, setManual] = useState('')
  const inputRef = useRef(null)
  const firedRef = useRef(false)

  useEffect(() => {
    if (!open) return
    setManual('')
    firedRef.current = false
  }, [open])

  function fire(value) {
    const code = String(value ?? '').trim()
    if (!code || firedRef.current) return
    firedRef.current = true
    onScan?.(code)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              className="field num flex-1"
              inputMode="numeric"
              placeholder="أو اكتب رقم الباركود"
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') fire(manual) }}
              dir="ltr"
            />
            <button className="btn btn-primary !px-4" onClick={() => fire(manual)} disabled={!manual.trim()}>
              بحث
            </button>
          </div>
          <p className="text-[11px] text-primary/45 leading-relaxed flex items-start gap-1.5">
            <Keyboard size={13} className="mt-0.5 shrink-0" />
            قارئ الباركود اليدوي (USB/بلوتوث) يعمل أيضاً: اضغط على الحقل ثم امسح — يُسجَّل الرقم تلقائياً.
          </p>
        </div>
      }
    >
      <div className="space-y-3">
        {open ? (
          <BarcodeScanner
            onScan={(scan) => fire(scan.value)}
            style={{ height: '260px', borderRadius: '16px' }}
          />
        ) : null}
        <p className="text-center text-[11.5px] text-primary/50">
          يعمل بالكاميرا الخلفية — لا يحتاج إنترنت بعد أول تحميل.
        </p>
      </div>
    </Modal>
  )
}
