import { useEffect, useRef, useState } from 'react'
import { Keyboard, Flashlight, FlashlightOff } from 'lucide-react'
import Modal from './Modal'
import { barcode } from '../lib/barcode'

export default function ScanModal({
  open,
  onClose,
  onScan,
  title = 'مسح باركود',
  subtitle = 'وجّه الكاميرا نحو الباركود',
}) {
  const [manual, setManual] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)

  const inputRef = useRef(null)
  const videoHostRef = useRef(null)
  const sessionRef = useRef(null)
  const firedRef = useRef(false)

  function cleanupCamera() {
    const current = sessionRef.current
    sessionRef.current = null
    setTorchOn(false)
    setTorchSupported(false)

    if (current && typeof current.stop === 'function') {
      try {
        current.stop()
      } catch (_) {}
    }

    if (videoHostRef.current) {
      videoHostRef.current.innerHTML = ''
    }
  }

  function fire(value) {
    const code = String(value ?? '').trim()
    if (!code || firedRef.current) return
    firedRef.current = true
    cleanupCamera()
    onScan?.(code)
  }

  async function handleToggleTorch() {
    const session = sessionRef.current
    if (!session || typeof session.toggleTorch !== 'function') return
    const ok = await session.toggleTorch()
    if (ok) {
      const next =
        typeof session.isTorchEnabled === 'function'
          ? Boolean(session.isTorchEnabled())
          : !torchOn
      setTorchOn(next)
    }
  }

  useEffect(() => {
    if (!open) {
      cleanupCamera()
      return
    }

    let cancelled = false
    setManual('')
    setErrorMsg('')
    setStatusMsg('جاري فتح الكاميرا...')
    setTorchSupported(false)
    setTorchOn(false)
    firedRef.current = false

    async function start() {
      try {
        if (typeof barcode.isSupported === 'function' && !barcode.isSupported()) {
          if (!cancelled) setErrorMsg('الكاميرا غير مدعومة على هذا الجهاز.')
          return
        }

        const session = await barcode.scan({
          camera: 'back',
          onProgress: (msg) => {
            if (!cancelled && msg) setStatusMsg(msg)
          },
        })

        if (cancelled) {
          session.stop()
          return
        }

        sessionRef.current = session
        setTorchSupported(Boolean(session.torchSupported))
        setTorchOn(
          typeof session.isTorchEnabled === 'function'
            ? Boolean(session.isTorchEnabled())
            : false
        )

        if (videoHostRef.current && session.video) {
          videoHostRef.current.innerHTML = ''
          session.video.style.width = '100%'
          session.video.style.height = '100%'
          session.video.style.objectFit = 'cover'
          videoHostRef.current.appendChild(session.video)
        }

        setStatusMsg('')

        session.onResult((payload) => {
          if (cancelled || firedRef.current) return
          if (payload?.value) {
            fire(payload.value)
          }
        })
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'تعذر تشغيل الكاميرا، تأكد من السماح بالوصول للكاميرا.')
        }
      }
    }

    start()

    return () => {
      cancelled = true
      cleanupCamera()
    }
  }, [open])

  return (
    <Modal
      open={open}
      onClose={() => {
        cleanupCamera()
        onClose?.()
      }}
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
              onKeyDown={(e) => {
                if (e.key === 'Enter') fire(manual)
              }}
              dir="ltr"
            />
            <button
              type="button"
              className="btn btn-primary !px-4"
              onClick={() => fire(manual)}
              disabled={!manual.trim()}
            >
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
          <div
            style={{ height: '260px', borderRadius: '16px' }}
            className="relative overflow-hidden bg-black"
          >
            <div ref={videoHostRef} className="h-full w-full" />

            {/* إطار المسح الوسطي */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
              <div className="h-24 w-full max-w-[270px] rounded-2xl border-2 border-white/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.22)]" />
            </div>

            {/* زر الفلاش */}
            {torchSupported && (
              <button
                type="button"
                onClick={handleToggleTorch}
                className={`absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold shadow transition ${
                  torchOn
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-black/65 text-white hover:bg-black/80'
                }`}
              >
                {torchOn ? (
                  <>
                    <FlashlightOff size={14} />
                    <span>إطفاء الفلاش</span>
                  </>
                ) : (
                  <>
                    <Flashlight size={14} />
                    <span>تشغيل الفلاش</span>
                  </>
                )}
              </button>
            )}

            {/* رسالة الحالة أو الخطأ */}
            {(errorMsg || statusMsg) && (
              <div className="pointer-events-none absolute bottom-2.5 inset-x-3 text-center">
                <span className="inline-block rounded-lg bg-black/70 px-2.5 py-1 text-[11px] text-white">
                  {errorMsg || statusMsg}
                </span>
              </div>
            )}
          </div>
        ) : null}

        <p className="text-center text-[11.5px] text-primary/50">
          يعمل بالكاميرا الخلفية — لا يحتاج إنترنت بعد أول تحميل.
        </p>
      </div>
    </Modal>
  )
}
