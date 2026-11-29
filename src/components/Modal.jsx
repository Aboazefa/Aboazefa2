import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export default function Modal({ open, onClose, title, subtitle, children, footer, width = 'md' }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const host = (typeof document !== 'undefined' && (document.getElementById('app-shell') || document.body)) || null
  if (!host) return null

  const maxW = width === 'lg' ? 'md:max-w-2xl' : width === 'sm' ? 'md:max-w-sm' : 'md:max-w-lg'

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex items-end md:items-center justify-center"
      style={{ height: 'var(--visual-height, 100dvh)' }}
    >
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(120% 80% at 50% 0%, rgba(10,69,58,0.42), rgba(8,32,27,0.62))' }}
        onClick={() => onClose?.()}
      />
      <div
        className={`relative w-full ${maxW} rounded-t-[1.9rem] md:rounded-[1.6rem] border border-white/60 shadow-2xl flex flex-col overflow-hidden rise`}
        style={{
          maxHeight: 'calc(var(--visual-height, 100dvh) - 1.25rem)',
          background: 'linear-gradient(180deg, #ffffff 0%, #fffdf8 100%)',
          boxShadow: '0 -20px 60px -24px rgba(8,32,27,0.6)',
        }}
      >
        <div
          className="h-1 shrink-0"
          style={{ backgroundImage: 'linear-gradient(90deg, #0a453a 0%, #12795e 55%, #c98a3d 100%)' }}
        />
        <div className="flex items-start justify-between gap-3 px-5 pt-3.5 pb-3 border-b border-primary/8 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-primary leading-tight">{title}</h2>
            {subtitle ? <p className="text-[11.5px] text-primary/50 mt-0.5">{subtitle}</p> : null}
          </div>
          <button
            onClick={() => onClose?.()}
            aria-label="إغلاق"
            className="shrink-0 w-9 h-9 grid place-items-center rounded-full text-primary/50 bg-primary/6 hover:bg-primary/12 transition"
          >
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
        {footer ? (
          <div className="shrink-0 px-5 py-3 border-t border-primary/8 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:pb-3"
               style={{ background: 'linear-gradient(180deg, #fffdf8, #fbf7ee)' }}>
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    host,
  )
}
