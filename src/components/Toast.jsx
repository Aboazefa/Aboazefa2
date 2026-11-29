import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, AlertTriangle } from 'lucide-react'

const listeners = new Set()

export function toast(message, kind = 'ok') {
  listeners.forEach((fn) => fn({ message, kind, id: Date.now() + Math.random() }))
}

export function ToastHost() {
  const [item, setItem] = useState(null)

  useEffect(() => {
    const fn = (next) => {
      setItem(next)
      window.setTimeout(() => {
        setItem((cur) => (cur && cur.id === next.id ? null : cur))
      }, 2600)
    }
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, [])

  if (!item) return null
  const host = (typeof document !== 'undefined' && (document.getElementById('app-shell') || document.body)) || null
  if (!host) return null

  const isError = item.kind === 'error'

  return createPortal(
    <div
      className="fixed inset-x-0 z-50 flex justify-center px-4 pointer-events-none"
      style={{ bottom: 'calc(6.4rem + env(safe-area-inset-bottom, 0px))' }}
    >
      <div
        className="flex items-center gap-2 rounded-2xl text-white px-4 py-2.5 text-[13px] font-medium max-w-md border border-white/10 rise"
        style={{
          backgroundImage: isError
            ? 'linear-gradient(135deg, #7a2119 0%, #45100c 100%)'
            : 'linear-gradient(135deg, #12795e 0%, #0a453a 100%)',
          boxShadow: '0 18px 34px -18px rgba(8,32,27,0.85)',
        }}
      >
        {isError ? (
          <AlertTriangle size={16} className="text-[#F6C79A] shrink-0" />
        ) : (
          <CheckCircle2 size={16} className="text-[#8FE3C4] shrink-0" />
        )}
        <span>{item.message}</span>
      </div>
    </div>,
    host,
  )
}
