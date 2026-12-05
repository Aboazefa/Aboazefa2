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
} from 'lucide-react'
import Chart from '../components/Chart'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import { docs } from '../lib/docs'
import { download } from '../lib/download'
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

const SETTINGS_ID = 'report-settings'

export default function Reports() {
  const [period, setPeriod] = useState('today')
  const [kpi, setKpi] = useState({ inQty: 0, outQty: 0, retQty: 0, issueQty: 0, count: 0 })
  const [top, setTop] = useState([])
  const [pdfDay, setPdfDay] = useState(todayStr())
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
        limit: 6,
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

  async function onDailyPdf() {
    setBusy('pdf')
    try {
      const [rows, prods] = await Promise.all([
        db.selectAll('movements', { day: pdfDay }),
        db.selectAll('products', {}, { max: 5000 }),
      ])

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

      setReportModal({
        day: pdfDay,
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
      })
    } catch (err) {
      toast(err?.message || 'تعذّر تجهيز التقرير', 'error')
    } finally {
      setBusy('')
    }
  }

  async function handleDownloadPdf() {
    if (!reportRef.current || !reportModal || savingPdf) return
    setSavingPdf(true)
    const fileName = `جرد-${reportModal.day}.pdf`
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
      const file = await docs.xlsx({
        sheets: [
          {
            name: 'المنتجات',
            headerColor: '#0f4c43',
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
            headerColor: '#0f4c43',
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
      })
      await download.saveFile(file, `مخزون-${todayStr()}.xlsx`)
      toast('ملف الإكسل جاهز')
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

  const donut = useMemo(
    () => ({
      kind: 'donut',
      labels: ['وارد', 'صادر'],
      series: [{ name: 'الكمية', data: [Number(kpi.inQty) || 0, Number(kpi.outQty) || 0], color: '#0f4c43' }],
      options: { title: 'الوارد مقابل الصادر' },
    }),
    [kpi],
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
        <div className="card p-3">
          <Chart spec={donut} />
        </div>
        <div className="card p-3">
          {top.length ? <Chart spec={bar} /> : <p className="py-12 text-center text-[12.5px] text-primary/40">لا سحب في هذه الفترة</p>}
        </div>
      </div>

      <div className="card p-4">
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
                  معاينة الجرد اليومي — {fmtDate(reportModal.day + 'T00:00:00')}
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
                      تقرير الجرد اليومي — رفّ المخزون
                    </h4>
                    <p className="text-xs text-gray-500 mt-0.5">
                      التاريخ: {fmtDate(reportModal.day + 'T00:00:00')} ({reportModal.day})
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
                    حركات اليوم ({fmtNum(reportModal.rows.length)})
                  </h5>
                  {reportModal.rows.length === 0 ? (
                    <p className="text-xs text-gray-400 py-2">لا توجد حركات مسجّلة في هذا اليوم.</p>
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
                              {fmtTime(r.at || r.createdAt)}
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
