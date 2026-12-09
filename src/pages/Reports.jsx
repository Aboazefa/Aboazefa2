import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FileText,
  FileSpreadsheet,
  Mail,
  Clock,
  CheckCircle2,
  Loader2,
  Send,
  AlertTriangle,
  Download,
  X,
  CalendarRange,
  CalendarDays,
} from 'lucide-react'
import Chart from '../components/Chart'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import { downloadLocalExcel } from '../lib/localExcel'
import { schedule } from '../lib/schedule'
import { email } from '../lib/email'
import { auth } from '../lib/auth'
import { createPdfBlobFromElement } from '../lib/pdfReport'
import { toast } from '../components/Toast'
import {
  MOVE_TYPES,
  fmtDate,
  fmtNum,
  fmtTime,
  monthStartStr,
  todayStr,
} from '../utils'

const PERIODS = [
  { key: 'today', label: 'اليوم' },
  { key: 'month', label: 'هذا الشهر' },
  { key: 'all', label: 'الكل' },
]

const MONTHLY_TYPE_FILTERS = [
  { key: 'all', label: 'كل الحركات' },
  { key: 'out', label: 'سحب / صادر' },
  { key: 'in', label: 'وارد' },
  { key: 'return', label: 'مرتجع' },
  { key: 'issue', label: 'صرف صيانة' },
  { key: 'count', label: 'جرد' },
]

const SETTINGS_ID = 'report-settings'

function currentMonthStr() {
  const t = todayStr()
  return t && t.length >= 7 ? t.slice(0, 7) : new Date().toISOString().slice(0, 7)
}

function monthRangeOf(ym) {
  const safe = /^\d{4}-\d{2}$/.test(String(ym || '')) ? String(ym) : currentMonthStr()
  const [yStr, mStr] = safe.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  const start = `${safe}-01`
  const lastDay = new Date(y, m, 0).getDate()
  const end = `${safe}-${String(lastDay).padStart(2, '0')}`
  return { ym: safe, start, end }
}

export default function Reports() {
  const [period, setPeriod] = useState('today')
  const [kpi, setKpi] = useState({ inQty: 0, outQty: 0, retQty: 0, issueQty: 0, count: 0 })
  const [top, setTop] = useState([])
  const [stockMode, setStockMode] = useState('daily') // 'daily' | 'monthly'
  const [pdfDay, setPdfDay] = useState(todayStr())
  const [pdfMonth, setPdfMonth] = useState(currentMonthStr())
  const [monthlyType, setMonthlyType] = useState('all')
  const [busy, setBusy] = useState('')
  const [savingPdf, setSavingPdf] = useState(false)
  const [reportModal, setReportModal] = useState(null)
  const reportRef = useRef(null)

  const [settings, setSettings] = useState(null)
  const [addr, setAddr] = useState('')
  const [time, setTime] = useState('21:00')
  const isOwner = auth.isAppOwner()

  const filters = useMemo(() => {
    if (period === 'today') return { day: todayStr() }
    if (period === 'month') return { day: { gte: monthStartStr() } }
    return {}
  }, [period])

  const { data: live } = useLive('movements', { filters, limit: 200 })

  useEffect(() => {
    let alive = true
    Promise.all([
      db.sum('movements', 'qty', { ...filters, type: 'in' }),
      db.sum('movements', 'qty', { ...filters, type: 'out' }),
      db.sum('movements', 'qty', { ...filters, type: 'return' }),
      db.sum('movements', 'qty', { ...filters, type: 'issue' }),
      db.count('movements', filters),
      db.groupBy('movements', 'productName', {
        agg: 'sum',
        field: 'qty',
        filters: { ...filters, type: 'out' },
        order: '-value',
        limit: 8,
      }),
    ])
      .then(([i, o, r, s, c, g]) => {
        if (!alive) return
        setKpi({ inQty: i || 0, outQty: o || 0, retQty: r || 0, issueQty: s || 0, count: c || 0 })
        setTop(Array.isArray(g) ? g : [])
      })
      .catch(() => {})
    return () => { alive = false }
  }, [filters, live.length])

  useEffect(() => {
    let alive = true
    db.get('settings', SETTINGS_ID)
      .then((row) => {
        if (!alive || !row) return
        setSettings(row)
        if (row.email) setAddr(row.email)
        if (row.time) setTime(row.time)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  function summarizeRows(rows, prods, meta) {
    const ins = rows.filter((r) => r.type === 'in')
    const outs = rows.filter((r) => r.type === 'out')
    const rets = rows.filter((r) => r.type === 'return')
    const issues = rows.filter((r) => r.type === 'issue')
    const counts = rows.filter((r) => r.type === 'count')

    const sumIn = ins.reduce((a, r) => a + (Number(r.qty) || 0), 0)
    const sumOut = outs.reduce((a, r) => a + (Number(r.qty) || 0), 0)
    const sumRet = rets.reduce((a, r) => a + (Number(r.qty) || 0), 0)
    const sumIssue = issues.reduce((a, r) => a + (Number(r.qty) || 0), 0)
    const net = sumIn + sumRet - sumOut - sumIssue

    return {
      ...meta,
      rows,
      prods,
      ins,
      outs,
      rets,
      issues,
      counts,
      sumIn,
      sumOut,
      sumRet,
      sumIssue,
      net,
    }
  }

  async function onDailyPdf() {
    setBusy('pdf')
    try {
      const [rows, prods] = await Promise.all([
        db.selectAll('movements', { day: pdfDay }),
        db.selectAll('products', {}, { max: 5000 }),
      ])

      setReportModal(
        summarizeRows(rows, prods, {
          mode: 'daily',
          day: pdfDay,
          fileBaseName: `جرد-${pdfDay}`,
          heading: `تقرير الجرد اليومي — ${fmtDate(pdfDay + 'T00:00:00')}`,
          subLabel: `التاريخ: ${fmtDate(pdfDay + 'T00:00:00')} (${pdfDay})`,
        })
      )
    } catch (err) {
      toast(err?.message || 'تعذّر تجهيز التقرير', 'error')
    } finally {
      setBusy('')
    }
  }

  async function onMonthlyPdf() {
    setBusy('mpdf')
    try {
      const { ym, start, end } = monthRangeOf(pdfMonth)
      const [allMoves, prods] = await Promise.all([
        db.selectAll('movements', {}, { max: 10000 }),
        db.selectAll('products', {}, { max: 5000 }),
      ])

      const monthRows = (allMoves || []).filter((r) => {
        const d = String(r.day || (r.at || r.createdAt || '').slice(0, 10) || '')
        return d >= start && d <= end
      })

      const rows =
        monthlyType === 'all'
          ? monthRows
          : monthRows.filter((r) => r.type === monthlyType)

      const typeObj = MONTHLY_TYPE_FILTERS.find((f) => f.key === monthlyType)
      const typeLabel = typeObj && monthlyType !== 'all' ? typeObj.label : ''
      const fileSuffix = monthlyType !== 'all' ? `-${monthlyType}` : ''

      setReportModal(
        summarizeRows(rows, prods, {
          mode: 'monthly',
          day: ym,
          fileBaseName: `جرد-شهري-${ym}${fileSuffix}`,
          heading: typeLabel
            ? `تقرير الجرد الشهري (${typeLabel}) — شهر ${ym}`
            : `تقرير الجرد الشهري — شهر ${ym}`,
          subLabel: `الفترة الشهرية: ${start} إلى ${end}${typeLabel ? ` · النوع: ${typeLabel}` : ''}`,
        })
      )
    } catch (err) {
      toast(err?.message || 'تعذّر تجهيز الجرد الشهري', 'error')
    } finally {
      setBusy('')
    }
  }

  async function handleDownloadPdf() {
    if (!reportRef.current || !reportModal || savingPdf) return
    setSavingPdf(true)
    const fileName = `${reportModal.fileBaseName || `جرد-${reportModal.day}`}.pdf`
    try {
      const pdfBlob = await createPdfBlobFromElement(reportRef.current)

      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('تعذّر قراءة ملف PDF'))
        reader.readAsDataURL(pdfBlob)
      })

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' })
        try {
          if (!navigator.canShare || navigator.canShare({ files: [pdfFile] })) {
            await navigator.share({
              files: [pdfFile],
              title: fileName,
              text: fileName,
            })
            toast('تم فتح خيارات الحفظ والمشاركة')
            return
          }
        } catch (shareErr) {
          if (shareErr?.name === 'AbortError') return
        }
      }

      const a = document.createElement('a')
      a.href = dataUrl
      a.download = fileName
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()

      toast('تم إرسال أمر التنزيل')
    } catch (err) {
      if (err?.name !== 'AbortError') {
        toast(err?.message || String(err) || 'تعذّر إنشاء ملف PDF', 'error')
      }
    } finally {
      setSavingPdf(false)
    }
  }

  async function onExcel() {
    setBusy('xlsx')
    try {
      const [prods, rows] = await Promise.all([
        db.selectAll('products', {}, { max: 5000 }),
        db.selectAll('movements', filters),
      ])
      const res = await downloadLocalExcel(
        [
          {
            name: 'المنتجات',
            columns: [
              { header: 'المنتج', key: 'name' },
              { header: 'الكود', key: 'sku' },
              { header: 'التصنيف', key: 'category' },
              { header: 'الرصيد', key: 'qty', align: 'right' },
              { header: 'الوحدة', key: 'unit' },
              { header: 'حد التنبيه', key: 'minQty', align: 'right' },
            ],
            rows: prods.map((p) => ({
              name: p.name || '',
              sku: p.sku || '',
              category: p.category || '',
              qty: Number(p.qty) || 0,
              unit: p.unit || '',
              minQty: Number(p.minQty) || 0,
            })),
          },
          {
            name: 'الحركات',
            columns: [
              { header: 'التاريخ', key: 'date' },
              { header: 'الوقت', key: 'time' },
              { header: 'المنتج', key: 'product' },
              { header: 'النوع', key: 'type' },
              { header: 'الكمية', key: 'qty', align: 'right' },
              { header: 'الوحدة', key: 'unit' },
              { header: 'الرصيد بعدها', key: 'after', align: 'right' },
              { header: 'ملاحظة', key: 'note' },
            ],
            rows: rows.map((r) => ({
              date: fmtDate(r.at || r.createdAt),
              time: fmtTime(r.at || r.createdAt),
              product: r.productName || '',
              type: MOVE_TYPES[r.type]?.label || r.type || '',
              qty: Number(r.qty) || 0,
              unit: r.unit || '',
              after: Number(r.after) || 0,
              note: r.note || '',
            })),
          },
        ],
        `مخزون-${todayStr()}.xls`,
      )
      if (res !== 'aborted') {
        toast('ملف الإكسل جاهز')
      }
    } catch (e) {
      toast([e?.code, e?.message || e?.say].filter(Boolean).join(' — ') || 'تعذّر إنشاء التقرير', 'error')
    } finally {
      setBusy('')
    }
  }

  async function enableDaily() {
    if (!addr.trim() || !addr.includes('@')) {
      toast('اكتب بريداً صحيحاً أولاً', 'error')
      return
    }
    setBusy('mail')
    try {
      const job = await schedule.create({
        daily: time,
        action: 'email',
        to: [addr.trim()],
        source: {
          collection: 'movements',
          window: { dateField: 'at', days: 0, from: -1 },
          sort: { field: 'at', dir: 'asc' },
        },
        subject: 'جرد رفّ المخزون — ملخص حركة اليوم',
        body: [
          'ملخص حركة المخزون في آخر ٢٤ ساعة: {{count}} حركة.',
          '',
          '{{#rows}}• {{typeLabel}}: {{productName}} — {{qty}} {{unit}} (الرصيد بعدها {{after}})',
          '{{/rows}}',
          'صافي الحركة: {{sum.signed}}',
          '',
          'لتحميل الجرد اليومي بصيغة PDF: افتح التطبيق ← التقارير ← تقرير اليوم PDF.',
        ].join('\n'),
      })
      const next = { email: addr.trim(), time, jobId: job?.id || '', enabled: true }
      await db.upsert('settings', next, SETTINGS_ID)
      setSettings(next)
      toast('تم تفعيل التقرير اليومي على بريدك')
    } catch (e) {
      toast(e?.say || e?.message || 'تعذّر تفعيل التقرير اليومي', 'error')
    } finally {
      setBusy('')
    }
  }

  async function disableDaily() {
    setBusy('mail')
    try {
      if (settings?.jobId) await schedule.cancel(settings.jobId).catch(() => {})
      const next = {
        ...(settings || {}),
        email: addr.trim() || settings?.email || '',
        time,
        jobId: '',
        enabled: false,
      }
      await db.upsert('settings', next, SETTINGS_ID)
      setSettings(next)
      toast('أُوقف التقرير اليومي')
    } catch (e) {
      toast(e?.say || 'تعذّر الإيقاف', 'error')
    } finally {
      setBusy('')
    }
  }

  async function sendTest() {
    const targetEmail = addr.trim()
    if (!targetEmail || !targetEmail.includes('@')) {
      toast('اكتب بريداً صحيحاً أولاً', 'error')
      return
    }
    setBusy('test')
    try {
      const rows = await db.selectAll('movements', { day: todayStr() })
      const sumIn = rows.filter((r) => r.type === 'in').reduce((a, r) => a + (Number(r.qty) || 0), 0)
      const sumOut = rows.filter((r) => r.type === 'out').reduce((a, r) => a + (Number(r.qty) || 0), 0)
      const lines = rows.length
        ? rows.map((r) => `• ${MOVE_TYPES[r.type]?.label || ''}: ${r.productName} — ${fmtNum(r.qty)} ${r.unit || ''}`).join('\n')
        : 'لا حركات مسجّلة اليوم.'

      const subject = `جرد اليوم — ${fmtDate(todayStr() + 'T00:00:00')}`
      const body = [
        `حركات اليوم: ${rows.length}`,
        `إجمالي الوارد: ${fmtNum(sumIn)}`,
        `إجمالي الصادر: ${fmtNum(sumOut)}`,
        '',
        lines,
        '',
        'هذه رسالة تجربة من تطبيق رفّ المخزون.',
      ].join('\n')

      try {
        await email.send({
          to: targetEmail,
          subject,
          body,
        })
        toast('أُرسلت رسالة التجربة، تحقّق من بريدك')
        return
      } catch (e) {
        const code = e?.code
        if (code === 'QUOTA_EXCEEDED') {
          toast('تجاوزت حد الرسائل اليومي، جرّب غداً', 'error')
          return
        }
        if (code === 'RATE_LIMITED') {
          toast('أُرسلت رسائل كثيرة الآن، انتظر قليلاً', 'error')
          return
        }

        try {
          if (navigator?.clipboard?.writeText) {
            await navigator.clipboard.writeText(`${subject}\n\n${body}`)
          }
        } catch {
          // تجاهل أخطاء الحافظة
        }

        const mailtoUrl = `mailto:${encodeURIComponent(targetEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
        window.location.href = mailtoUrl
        toast('تم تجهيز التقرير التجريبي وفتح البريد (كما نُسخ النص للحافظة)')
      }
    } catch {
      toast('تعذّر تجهيز رسالة التجربة', 'error')
    } finally {
      setBusy('')
    }
  }

  const inVal = Number(kpi.inQty) || 0
  const outVal = Number(kpi.outQty) || 0
  const ioTotal = inVal + outVal
  const inPct = ioTotal > 0 ? Math.round((inVal / ioTotal) * 100) : 0
  const outPct = ioTotal > 0 ? Math.max(0, 100 - inPct) : 0
  const maxTopVal = Math.max(1, ...top.map((t) => Number(t.value) || 0))

  const donut = useMemo(
    () => ({
      kind: 'donut',
      labels: ['وارد', 'صادر'],
      series: [{ name: 'الكمية', data: [inVal, outVal], color: '#0f4c43' }],
      options: { title: 'الوارد مقابل الصادر' },
    }),
    [inVal, outVal],
  )

  const bar = useMemo(
    () => ({
      kind: 'hbar',
      labels: top.map((t) => t.key || '—'),
      series: [{ name: 'صادر', data: top.map((t) => Number(t.value) || 0), color: '#b4622a' }],
      options: { title: 'أكثر المنتجات سحباً' },
    }),
    [top],
  )

  return (
    <div className="max-w-5xl mx-auto w-full px-4 md:px-8 py-4 md:py-6 space-y-4">
      <div className="hero-panel px-4 py-4 md:px-5 md:py-5 rise">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-[11px] text-white/55">صافي الحركة — {PERIODS.find((p) => p.key === period)?.label}</p>
            <p className="num font-display text-[32px] md:text-[36px] font-extrabold text-white leading-none mt-1">
              {fmtNum(
                (Number(kpi.inQty) || 0) + (Number(kpi.retQty) || 0) -
                ((Number(kpi.outQty) || 0) + (Number(kpi.issueQty) || 0)),
              )}
            </p>
            <p className="text-[11.5px] text-white/55 mt-1.5 num">{fmtNum(kpi.count)} حركة مسجّلة</p>
          </div>
          <div className="seg !bg-white/12 !border-white/15">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={`seg-btn ${period === p.key ? 'bg-white !text-primary' : '!text-white/70 hover:!text-white'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {[
          { label: 'وارد', value: kpi.inQty, tone: '#1f7a5c' },
          { label: 'صادر', value: kpi.outQty, tone: '#b4622a' },
          { label: 'مرتجع', value: kpi.retQty, tone: '#2f6f8f' },
          { label: 'صرف صيانة', value: kpi.issueQty, tone: '#6b4b8a' },
          { label: 'حركات', value: kpi.count, tone: '#35507a' },
        ].map((c) => (
          <div
            key={c.label}
            className="stat-tile"
            style={{ '--tone': c.tone, '--tone-soft': `${c.tone}14`, '--tone-line': `${c.tone}26` }}
          >
            <p className="text-[11px] text-primary/50">{c.label}</p>
            <p className="num font-display text-[21px] font-extrabold mt-0.5 leading-tight" style={{ color: c.tone }}>
              {fmtNum(c.value)}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="card p-3.5 space-y-3">
          <Chart spec={donut} />
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-primary/10 text-xs">
            <div className="rounded-xl bg-[#1f7a5c]/10 border border-[#1f7a5c]/20 p-2.5">
              <p className="text-[#1f7a5c] font-bold">الوارد ({fmtNum(inPct)}%)</p>
              <p className="num font-display font-extrabold text-base text-primary mt-0.5">{fmtNum(inVal)}</p>
            </div>
            <div className="rounded-xl bg-[#b4622a]/10 border border-[#b4622a]/20 p-2.5">
              <p className="text-[#b4622a] font-bold">الصادر ({fmtNum(outPct)}%)</p>
              <p className="num font-display font-extrabold text-base text-primary mt-0.5">{fmtNum(outVal)}</p>
            </div>
          </div>
        </div>

        <div className="card p-3.5 space-y-3">
          {top.length ? (
            <>
              <Chart spec={bar} />
              <div className="space-y-2 pt-2 border-t border-primary/10">
                <p className="text-xs font-bold text-primary/75">تفاصيل أكثر المنتجات سحباً</p>
                {top.map((item, idx) => {
                  const val = Number(item.value) || 0
                  const pct = Math.max(6, Math.round((val / maxTopVal) * 100))
                  return (
                    <div key={`${item.key || 'item'}-${idx}`} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-primary break-words">
                          {idx + 1}. {item.key || '—'}
                        </span>
                        <span className="num font-bold text-[#b4622a] shrink-0">{fmtNum(val)}</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-primary/8 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: '#b4622a' }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          ) : (
            <p className="py-12 text-center text-[12.5px] text-primary/40">لا سحب في هذه الفترة</p>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="seg">
            <button
              type="button"
              onClick={() => setStockMode('monthly')}
              className={`seg-btn flex items-center gap-1.5 ${stockMode === 'monthly' ? 'seg-btn-on' : ''}`}
            >
              <CalendarRange size={14} />
              <span>جرد شهري</span>
            </button>
            <button
              type="button"
              onClick={() => setStockMode('daily')}
              className={`seg-btn flex items-center gap-1.5 ${stockMode === 'daily' ? 'seg-btn-on' : ''}`}
            >
              <CalendarDays size={14} />
              <span>الجرد اليومي</span>
            </button>
          </div>
        </div>

        <div className="card p-4">
          {stockMode === 'monthly' ? (
            <>
              <div className="flex items-center gap-2">
                <CalendarRange size={16} className="text-primary/60" />
                <h3 className="font-display font-bold text-primary text-[15px]">الجرد الشهري PDF</h3>
              </div>
              <p className="mt-1 text-[12.5px] text-primary/55 leading-relaxed">
                ملف PDF كامل لشهر محدد مع إمكانية التصفية حسب نوع الحركة وأرصدة المنتجات.
              </p>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {MONTHLY_TYPE_FILTERS.map((f) => {
                  const active = monthlyType === f.key
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setMonthlyType(f.key)}
                      className={`rounded-xl px-2.5 py-1 text-xs font-semibold border transition ${
                        active
                          ? 'bg-primary text-white border-transparent'
                          : 'bg-white/75 text-primary/70 border-primary/12 hover:bg-primary/6'
                      }`}
                    >
                      {f.label}
                    </button>
                  )
                })}
              </div>

              <div className="mt-3 flex flex-col sm:flex-row gap-2">
                <input
                  type="month"
                  className="field num sm:max-w-[190px]"
                  value={pdfMonth}
                  onChange={(e) => setPdfMonth(e.target.value || currentMonthStr())}
                />
                <button type="button" className="btn btn-primary flex-1" onClick={onMonthlyPdf} disabled={busy === 'mpdf'}>
                  {busy === 'mpdf' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                  تجهيز جرد شهر {pdfMonth}
                </button>
                <button type="button" className="btn btn-ghost flex-1" onClick={onExcel} disabled={busy === 'xlsx'}>
                  {busy === 'xlsx' ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />}
                  تصدير إكسل
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-primary/60" />
                <h3 className="font-display font-bold text-primary text-[15px]">الجرد اليومي PDF</h3>
              </div>
              <p className="mt-1 text-[12.5px] text-primary/55 leading-relaxed">
                ملف PDF كامل ليوم واحد: الوارد والصادر والجرد وكل الأرصدة.
              </p>
              <div className="mt-3 flex flex-col sm:flex-row gap-2">
                <input
                  type="date"
                  className="field num sm:max-w-[190px]"
                  value={pdfDay}
                  onChange={(e) => setPdfDay(e.target.value || todayStr())}
                />
                <button type="button" className="btn btn-primary flex-1" onClick={onDailyPdf} disabled={busy === 'pdf'}>
                  {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                  تجهيز تقرير {pdfDay === todayStr() ? 'اليوم' : fmtDate(pdfDay + 'T00:00:00')}
                </button>
                <button type="button" className="btn btn-ghost flex-1" onClick={onExcel} disabled={busy === 'xlsx'}>
                  {busy === 'xlsx' ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />}
                  تصدير إكسل
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="card p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail size={16} className="text-primary/60" />
            <h3 className="font-display font-bold text-primary text-[15px]">تقرير يومي على بريدك</h3>
          </div>
          {settings?.enabled ? (
            <span className="flex items-center gap-1 rounded-full bg-[#1f7a5c]/10 text-[#1f7a5c] px-2.5 py-1 text-[11px] font-bold">
              <CheckCircle2 size={12} /> مُفعّل
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-[12.5px] text-primary/55 leading-relaxed">
          يصل بريدك كل يوم بملخص حركة الـ٢٤ ساعة الماضية: كل منتج، كميته ونوع الحركة. يبقى PDF الجرد اليومي بضغطة واحدة من التطبيق.
        </p>

        {!isOwner ? (
          <p className="mt-3 rounded-xl bg-primary/6 px-3 py-2 text-[12px] text-primary/55">
            هذا الخيار متاح لحساب صاحب التطبيق فقط.
          </p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
              <input
                className="field"
                type="email"
                inputMode="email"
                placeholder="بريدك الإلكتروني"
                value={addr}
                onChange={(e) => setAddr(e.target.value)}
              />
              <div className="relative">
                <Clock size={15} className="absolute top-1/2 -translate-y-1/2 start-3 text-primary/35" />
                <input
                  className="field num !ps-9 sm:w-[140px]"
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value || '21:00')}
                />
              </div>
            </div>
            <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
              <button type="button" className="btn btn-primary flex-1" onClick={enableDaily} disabled={busy === 'mail'}>
                {busy === 'mail' ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
                {settings?.enabled ? 'تحديث التقرير اليومي' : 'تفعيل التقرير اليومي'}
              </button>
              {settings?.enabled ? (
                <button type="button" className="btn btn-ghost" onClick={disableDaily} disabled={busy === 'mail'}>
                  <AlertTriangle size={15} />
                  إيقاف
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={sendTest} disabled={busy === 'test'}>
                {busy === 'test' ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                إرسال تجربة
              </button>
            </div>
          </>
        )}
      </div>

      {reportModal ? (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs grid place-items-center p-3 sm:p-5 overflow-y-auto"
          onClick={() => !savingPdf && setReportModal(null)}
        >
          <div
            className="card w-full max-w-2xl p-4 sm:p-5 text-primary rise my-auto space-y-4 max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-primary/10 shrink-0">
              <div>
                <h3 className="font-display font-bold text-[16px]">
                  معاينة {reportModal.mode === 'monthly' ? `الجرد الشهري (${reportModal.day})` : `الجرد اليومي — ${fmtDate(reportModal.day + 'T00:00:00')}`}
                </h3>
                <p className="text-[11.5px] text-primary/50">
                  {fmtNum(reportModal.rows.length)} حركة · {fmtNum(reportModal.prods.length)} صنف
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => !savingPdf && setReportModal(null)}
                className="w-8 h-8 rounded-lg grid place-items-center text-primary/60 hover:bg-primary/8"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 rounded-xl border border-primary/10 bg-white p-3 sm:p-4">
              <div ref={reportRef} dir="rtl" className="bg-white text-[#111111] space-y-4 p-2">
                <div className="border-b border-gray-200 pb-2.5 flex items-center justify-between gap-2">
                  <div>
                    <h4 className="font-display font-extrabold text-[17px] text-[#0f4c43]">
                      {reportModal.heading || 'تقرير الجرد — رفّ المخزون'}
                    </h4>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {reportModal.subLabel || ''}
                    </p>
                  </div>
                  <div className="text-left text-xs text-gray-600 num">
                    صافي الحركة: <strong className="text-[#0f4c43]">{fmtNum(reportModal.net)}</strong>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center text-xs">
                  <div className="rounded-lg border border-gray-200 p-2">
                    <p className="text-gray-500 text-[10.5px]">وارد</p>
                    <p className="num font-bold text-[#1f7a5c] text-sm mt-0.5">{fmtNum(reportModal.sumIn)}</p>
                  </div>
                  <div className="rounded-lg border border-gray-200 p-2">
                    <p className="text-gray-500 text-[10.5px]">صادر</p>
                    <p className="num font-bold text-[#b4622a] text-sm mt-0.5">{fmtNum(reportModal.sumOut)}</p>
                  </div>
                  <div className="rounded-lg border border-gray-200 p-2">
                    <p className="text-gray-500 text-[10.5px]">مرتجع</p>
                    <p className="num font-bold text-[#2f6f8f] text-sm mt-0.5">{fmtNum(reportModal.sumRet)}</p>
                  </div>
                  <div className="rounded-lg border border-gray-200 p-2">
                    <p className="text-gray-500 text-[10.5px]">صرف صيانة</p>
                    <p className="num font-bold text-[#6b4b8a] text-sm mt-0.5">{fmtNum(reportModal.sumIssue)}</p>
                  </div>
                </div>

                <div>
                  <h5 className="font-bold text-xs text-[#0f4c43] mb-1.5">
                    حركات الفترة ({fmtNum(reportModal.rows.length)})
                  </h5>
                  {reportModal.rows.length === 0 ? (
                    <p className="text-xs text-gray-400 py-2">لا توجد حركات مسجّلة في هذه الفترة.</p>
                  ) : (
                    <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden text-xs">
                      {reportModal.rows.map((r, idx) => (
                        <div key={r.id || idx} className="px-2.5 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 truncate">
                              {r.productName || 'منتج'} ·{' '}
                              <span className="text-[#0f4c43]">{MOVE_TYPES[r.type]?.label || r.type || 'حركة'}</span>
                            </p>
                            <p className="text-[10.5px] text-gray-500 truncate">
                              {r.day ? `${r.day} · ` : ''}{fmtTime(r.at || r.createdAt)}
                              {r.note ? ` · ${r.note}` : ''}
                            </p>
                          </div>
                          <div className="text-left shrink-0 num">
                            <p className="font-bold text-gray-900">
                              {fmtNum(r.qty)} {r.unit || ''}
                            </p>
                            <p className="text-[10px] text-gray-400">الرصيد {fmtNum(r.after)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h5 className="font-bold text-xs text-[#0f4c43] mb-1.5">
                    أرصدة الأصناف ({fmtNum(reportModal.prods.length)})
                  </h5>
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden text-xs">
                    {reportModal.prods.map((p, idx) => (
                      <div key={p.id || idx} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="font-medium text-gray-800 truncate">{p.name}</span>
                        <span className="num font-bold text-gray-900 shrink-0">
                          {fmtNum(p.qty)} {p.unit || ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-primary/10 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => !savingPdf && setReportModal(null)}
                disabled={savingPdf}
              >
                إغلاق
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleDownloadPdf}
                disabled={savingPdf}
              >
                {savingPdf ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                {savingPdf ? 'جارٍ إنشاء PDF…' : 'تنزيل ملف PDF'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
