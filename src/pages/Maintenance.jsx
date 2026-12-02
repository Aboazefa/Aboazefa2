import { useMemo, useState } from 'react'
import { Wrench, Plus, ClipboardList, RotateCcw, ChevronLeft, CheckCircle2 } from 'lucide-react'
import { useLive } from '../lib/useLive'
import MaintenanceModal from '../components/MaintenanceModal'
import MaintenanceDocModal from '../components/MaintenanceDocModal'
import ReturnModal from '../components/ReturnModal'
import CloseDocModal from '../components/CloseDocModal'
import { fmtDate, fmtNum, num } from '../utils'

const TABS = [
  { key: 'open', label: 'قيد التركيب' },
  { key: 'closed', label: 'مكتملة' },
  { key: 'all', label: 'الكل' },
]

function remainingOfDoc(doc) {
  const lines = doc?.lines || []
  const total = lines.reduce((a, l) => a + num(l.qty), 0)
  const back = lines.reduce((a, l) => a + num(l.returned), 0)
  return Math.max(0, total - back)
}

export default function Maintenance() {
  const { data: docs, loading } = useLive('maintenance', { order: '-createdAt', limit: 200 })
  const { data: products } = useLive('products', { order: 'name' })

  const [createOpen, setCreateOpen] = useState(false)
  const [detailId, setDetailId] = useState('')
  const [appendId, setAppendId] = useState('')
  const [returnId, setReturnId] = useState('')
  const [closeId, setCloseId] = useState('')
  const [tab, setTab] = useState('open')

  const detail = docs.find((d) => d.id === detailId) || null
  const appendDoc = docs.find((d) => d.id === appendId) || null
  const returnDoc = docs.find((d) => d.id === returnId) || null
  const closeDoc = docs.find((d) => d.id === closeId) || null

  const stats = useMemo(() => {
    const open = docs.filter((d) => d.status !== 'closed').length
    const issued = docs.reduce((a, d) => a + (d.lines || []).reduce((b, l) => b + num(l.qty), 0), 0)
    const back = docs.reduce((a, d) => a + (d.lines || []).reduce((b, l) => b + num(l.returned), 0), 0)
    return { open, issued, back, remaining: Math.max(0, issued - back) }
  }, [docs])

  const list = useMemo(() => {
    if (tab === 'open') return docs.filter((d) => d.status !== 'closed')
    if (tab === 'closed') return docs.filter((d) => d.status === 'closed')
    return docs
  }, [docs, tab])

  return (
    <div className="max-w-5xl mx-auto w-full px-4 md:px-8 py-4 md:py-6 space-y-4">
      <div className="hero-panel px-4 py-4 md:px-5 md:py-5 rise">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-white/55">فواتير صرف الصيانة</p>
            <p className="font-display text-[19px] md:text-[22px] font-extrabold text-white leading-tight mt-1">
              صرف · إرجاع · إغلاق
            </p>
            <p className="text-[11.5px] text-white/60 mt-1">عدة أصناف بفاتورة واحدة، ومرتجع لما يعود من التركيب</p>
          </div>
          <button
            onClick={() => setCreateOpen(true)}
            className="btn shrink-0 !min-h-0 !py-2 !px-3.5 !text-[12.5px] text-primary bg-white/95 hover:bg-white"
            style={{ boxShadow: '0 10px 20px -14px rgba(0,0,0,0.5)' }}
          >
            <Plus size={15} /> فاتورة صرف
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-2 md:grid-cols-4 gap-1.5">
          {[
            { label: 'فواتير مفتوحة', value: stats.open, tone: '#D4BEEB' },
            { label: 'قطع مصروفة', value: stats.issued, tone: '#8FE3C4' },
            { label: 'قطع مرتجعة', value: stats.back, tone: '#A9D6EC' },
            { label: 'متبقية في التركيب', value: stats.remaining, tone: '#F6C79A' },
          ].map((c) => (
            <div key={c.label} className="hero-pill px-2.5 py-2">
              <p className="text-[10px] text-white/55 truncate">{c.label}</p>
              <p className="num font-display text-[16px] md:text-[18px] font-bold leading-tight mt-0.5" style={{ color: c.tone }}>
                {fmtNum(c.value)}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="seg w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`seg-btn ${tab === t.key ? 'seg-btn-on' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="py-14 text-center text-sm text-primary/40">جارٍ التحميل…</p>
      ) : list.length === 0 ? (
        <div className="card p-8 text-center rise-2">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/8 grid place-items-center text-primary/50">
            <ClipboardList size={22} />
          </div>
          <h3 className="mt-3 font-display font-bold text-primary">لا فواتير هنا بعد</h3>
          <p className="mt-1 text-[13px] text-primary/55 leading-relaxed">
            أنشئ فاتورة صرف لأصناف متعددة بكميات مختلفة، وسيُخصم كل صنف من رصيده. وعندما تعود القطع من التركيب سجّلها بالمرتجع.
          </p>
          <button className="btn btn-primary mt-4" onClick={() => setCreateOpen(true)}>
            <Wrench size={15} /> فاتورة صرف جديدة
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {list.map((d) => {
            const remain = remainingOfDoc(d)
            const totalQty = (d.lines || []).reduce((a, l) => a + num(l.qty), 0)
            const backQty = (d.lines || []).reduce((a, l) => a + num(l.returned), 0)
            const status = d.status === 'closed' ? 'closed' : backQty > 0 ? 'partial' : 'open'
            const chip =
              status === 'closed'
                ? { label: 'مكتمل', color: '#1f7a5c', bg: 'rgba(31,122,92,0.12)' }
                : status === 'partial'
                  ? { label: 'مرتجع جزئياً', color: '#b4622a', bg: 'rgba(180,98,42,0.13)' }
                  : { label: 'قيد التركيب', color: '#6b4b8a', bg: 'rgba(107,75,138,0.12)' }

            return (
              <div key={d.id} className="card p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="num rounded-lg bg-[#6b4b8a]/12 text-[#6b4b8a] px-2 py-0.5 text-[11px] font-bold">
                        {d.docNo || '—'}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                        style={{ color: chip.color, backgroundColor: chip.bg }}
                      >
                        {chip.label}
                      </span>
                    </div>
                    <p className="mt-1.5 font-display font-bold text-primary text-[14.5px] truncate">
                      {d.party || 'قسم الصيانة'}
                    </p>
                    <p className="text-[11.5px] text-primary/45 num">
                      {fmtDate((d.date || '') + 'T00:00:00')} · {(d.lines || []).length} صنف · {fmtNum(totalQty)} قطعة
                    </p>
                  </div>
                  <div className="text-left shrink-0">
                    <p className="text-[10.5px] text-primary/40">متبقٍ</p>
                    <p
                      className="num font-display font-extrabold text-[17px] leading-tight"
                      style={{ color: remain > 0 ? '#b4622a' : '#1f7a5c' }}
                    >
                      {fmtNum(remain)}
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex gap-2">
                  <button
                    className="btn btn-ghost flex-1 !min-h-0 !py-2 !text-[12.5px]"
                    onClick={() => setDetailId(d.id)}
                  >
                    تفاصيل الفاتورة <ChevronLeft size={14} />
                  </button>
                  {remain > 0 ? (
                    <button
                      className="btn flex-1 !min-h-0 !py-2 !text-[12.5px] text-white"
                      style={{ backgroundColor: '#6b4b8a' }}
                      onClick={() => setReturnId(d.id)}
                    >
                      <RotateCcw size={14} /> إرجاع
                    </button>
                  ) : null}
                  {d.status !== 'closed' ? (
                    <button
                      className="btn btn-ghost !min-h-0 !py-2 !px-3"
                      title="إنهاء الفاتورة وإغلاقها"
                      aria-label="إغلاق الفاتورة"
                      onClick={() => setCloseId(d.id)}
                    >
                      <CheckCircle2 size={16} />
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <MaintenanceModal
        open={createOpen || Boolean(appendDoc)}
        onClose={() => { setCreateOpen(false); setAppendId('') }}
        products={products}
        docs={docs}
        existingDoc={appendDoc}
        onSaved={(id) => { setAppendId(''); setDetailId(id) }}
      />

      <MaintenanceDocModal
        open={Boolean(detail)}
        doc={detail}
        onClose={() => setDetailId('')}
        onDone={() => setDetailId('')}
        onAddItems={(d) => { setDetailId(''); setAppendId(d.id) }}
        onReturn={(d) => { setDetailId(''); setReturnId(d.id) }}
      />

      <CloseDocModal
        open={Boolean(closeDoc)}
        doc={closeDoc}
        onClose={() => setCloseId('')}
        onDone={() => setCloseId('')}
      />

      <ReturnModal
        open={Boolean(returnDoc)}
        doc={returnDoc}
        products={products}
        onClose={() => setReturnId('')}
      />
    </div>
  )
}
