import { useEffect, useMemo, useState } from 'react'
import {
  FileText, FileSpreadsheet, Mail, Clock, CheckCircle2, Loader2, Send, AlertTriangle,
} from 'lucide-react'
import Chart from '../components/Chart'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import { docs } from '../lib/docs'
import { download } from '../lib/download'
import { schedule } from '../lib/schedule'
import { email } from '../lib/email'
import { auth } from '../lib/auth'
import { toast } from '../components/Toast'
import {
  MOVE_TYPES, fmtDate, fmtNum, fmtTime, monthStartStr, todayStr,
} from '../utils'

const PERIODS = [
  { key: 'today', label: 'اليوم' },
  { key: 'month', label: 'هذا الشهر' },
  { key: 'all', label: 'الكل' },
]

const SETTINGS_ID = 'report-settings'
const SERVER_PDF_TIMEOUT_MS = 12000

function kpiRow(label, value) {
  return { k: label, v: value }
}

function withTimeout(promise, ms, label = 'Timeout') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error(label), { code: 'TIMEOUT' }))
    }, ms)
    promise.then(
      (val) => {
        clearTimeout(timer)
        resolve(val)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

// بناء ملف PDF حقيقي صالح للفتح على أجهزة الأندرويد بدون انتظار الخادم
function createLocalPdfBlob(day, rows, prods) {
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

  const asciiSafe = (v) =>
    String(v ?? '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/\s+/g, ' ')
      .trim()

  const textLines = [
    `Daily Inventory Report - ${asciiSafe(day)}`,
    `In: ${asciiSafe(fmtNum(sumIn))} | Out: ${asciiSafe(fmtNum(sumOut))} | Return: ${asciiSafe(fmtNum(sumRet))} | Issue: ${asciiSafe(fmtNum(sumIssue))}`,
    `Net: ${asciiSafe(fmtNum(net))} | Movements: ${asciiSafe(fmtNum(rows.length))} | Counts: ${asciiSafe(fmtNum(counts.length))} | Products: ${asciiSafe(fmtNum(prods.length))}`,
    '----------------------------------------------------------------',
    'Recent Movements:',
    ...rows.slice(0, 32).map(
      (r, idx) =>
        `${idx + 1}. [${asciiSafe(r.type || '-')}] ${asciiSafe(r.productName || '-')} | Qty: ${asciiSafe(fmtNum(r.qty))} ${asciiSafe(r.unit || '')} | After: ${asciiSafe(fmtNum(r.after))}`,
    ),
    '----------------------------------------------------------------',
    'Current Stock (Top 25):',
    ...prods.slice(0, 25).map(
      (p, idx) =>
        `${idx + 1}. ${asciiSafe(p.name || '-')} (${asciiSafe(p.sku || '-')}) | Qty: ${asciiSafe(fmtNum(p.qty))} ${asciiSafe(p.unit || '')} | Min: ${asciiSafe(fmtNum(p.minQty))}`,
    ),
  ]

  // تقسيم الصفحة إلى عدة صفحات إذا زادت الأسطر حتى لا يقتطع أي سطر
  const linesPerPage = 46
  const pages = []
  for (let i = 0; i < textLines.length; i += linesPerPage) {
    pages.push(textLines.slice(i, i + linesPerPage))
  }
  if (!pages.length) pages.push(['Daily Inventory Report'])

  // بناء كائنات PDF مع جدول XREF صحيح
  const objects = []
  const addObj = (content) => {
    objects.push(content)
    return objects.length
  }

  const catalogId = addObj('') // 1
  const pagesId = addObj('') // 2
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>') // 3

  const pageIds = []
  for (const pageLines of pages) {
    let stream = 'BT\n/F1 10 Tf\n36 790 Td\n15 TL\n'
    for (const line of pageLines) {
      stream += `(${asciiSafe(line).slice(0, 96)}) Tj\nT*\n`
    }
    stream += 'ET\n'
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`)
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
    pageIds.push(pageId)
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`
  }

  const xrefPos = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`
  return new Blob([pdf], { type: 'application/pdf' })
}

async function saveLocalBlobToDevice(blob, fileName) {
  const file = new File([blob], fileName, { type: 'application/pdf' })

  // محاولة المشاركة/الحفظ عبر واجهة الجهاز إن توفرت
  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName })
        return 'share'
      }
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled'
    }
  }

  // تنزيل مباشر عبر رابط Blob
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    return 'download'
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
}

export default function Reports() {
  const [period, setPeriod] = useState('today')
  const [kpi, setKpi] = useState({ inQty: 0, outQty: 0, retQty: 0, issueQty: 0, count: 0 })
  const [top, setTop] = useState([])
  const [pdfDay, setPdfDay] = useState(todayStr())
  const [busy, setBusy] = useState('')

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
      db.groupBy('movements', 'productName', { agg: 'sum', field: 'qty', filters: { ...filters, type: 'out' }, order: '-value', limit: 6 }),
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

  async function buildDayPdf(day, { save = true } = {}) {
    const [rows, prods] = await Promise.all([
      db.selectAll('movements', { day }),
      db.selectAll('products', {}, { max: 5000 }),
    ])
    const ins = rows.filter((r) => r.type === 'in')
    const outs = rows.filter((r) => r.type === 'out')
    const counts = rows.filter((r) => r.type === 'count')
    const rets = rows.filter((r) => r.type === 'return')
    const issues = rows.filter((r) => r.type === 'issue')
    const sumIn = ins.reduce((a, r) => a + (Number(r.qty) || 0), 0)
    const sumOut = outs.reduce((a, r) => a + (Number(r.qty) || 0), 0)
    const sumRet = rets.reduce((a, r) => a + (Number(r.qty) || 0), 0)
    const sumIssue = issues.reduce((a, r) => a + (Number(r.qty) || 0), 0)

    const moveColumns = [
      { header: 'المنتج', key: 'product' },
      { header: 'الكمية', key: 'qty', align: 'right' },
      { header: 'الوحدة', key: 'unit' },
      { header: 'الرصيد بعدها', key: 'after', align: 'right' },
      { header: 'الوقت', key: 'time' },
      { header: 'ملاحظة', key: 'note' },
    ]
    const toRow = (r) => ({
      product: r.productName || '',
      qty: Number(r.qty) || 0,
      unit: r.unit || '',
      after: Number(r.after) || 0,
      time: fmtTime(r.at || r.createdAt),
      note: r.note || '',
    })

    const sections = [
      {
        type: 'cover',
        title: 'الجرد اليومي',
        subtitle: `رفّ المخزون — ${fmtDate(day + 'T00:00:00')}`,
        meta: [
          { label: 'عدد الحركات', value: String(rows.length) },
          { label: 'إجمالي الوارد', value: fmtNum(sumIn) },
          { label: 'إجمالي الصادر', value: fmtNum(sumOut) },
        ],
      },
      { type: 'heading', text: 'ملخص اليوم' },
      {
        type: 'table',
        columns: [{ header: 'البند', key: 'k' }, { header: 'القيمة', key: 'v', align: 'left' }],
        rows: [
          kpiRow('إجمالي الوارد', fmtNum(sumIn)),
          kpiRow('إجمالي الصادر', fmtNum(sumOut)),
          kpiRow('إجمالي المرتجع', fmtNum(sumRet)),
          kpiRow('إجمالي صرف الصيانة', fmtNum(sumIssue)),
          kpiRow('صافي الحركة', fmtNum(sumIn + sumRet - sumOut - sumIssue)),
          kpiRow('عدد حركات الوارد', fmtNum(ins.length)),
          kpiRow('عدد حركات الصادر', fmtNum(outs.length)),
          kpiRow('عدد حركات المرتجع', fmtNum(rets.length)),
          kpiRow('عدد فواتير الصرف', fmtNum(issues.length)),
          kpiRow('عدد عمليات الجرد', fmtNum(counts.length)),
        ],
      },
    ]

    if (ins.length) {
      sections.push({ type: 'heading', text: 'الوارد' })
      sections.push({ type: 'table', columns: moveColumns, rows: ins.map(toRow) })
    }
    if (outs.length) {
      sections.push({ type: 'heading', text: 'الصادر' })
      sections.push({ type: 'table', columns: moveColumns, rows: outs.map(toRow) })
    }
    const issueColumns = [
      { header: 'الصنف', key: 'product' },
      { header: 'الكمية', key: 'qty', align: 'right' },
      { header: 'الوحدة', key: 'unit' },
      { header: 'الجهة', key: 'party' },
      { header: 'الفاتورة', key: 'docNo' },
      { header: 'الرصيد بعدها', key: 'after', align: 'right' },
    ]
    if (rets.length) {
      sections.push({ type: 'heading', text: 'المرتجع' })
      sections.push({ type: 'table', columns: moveColumns, rows: rets.map(toRow) })
    }
    if (issues.length) {
      sections.push({ type: 'heading', text: 'صرف الصيانة' })
      sections.push({
        type: 'table',
        columns: issueColumns,
        rows: issues.map((r) => ({
          product: r.productName || '',
          qty: Number(r.qty) || 0,
          unit: r.unit || '',
          party: r.party || '',
          docNo: r.docNo || '',
          after: Number(r.after) || 0,
        })),
      })
    }

    if (counts.length) {
      sections.push({ type: 'heading', text: 'الجرد' })
      sections.push({
        type: 'table',
        columns: [
          { header: 'المنتج', key: 'product' },
          { header: 'الجرد الفعلي', key: 'qty', align: 'right' },
          { header: 'الرصيد قبل الجرد', key: 'before', align: 'right' },
          { header: 'الوقت', key: 'time' },
        ],
        rows: counts.map((r) => ({
          product: r.productName || '',
          qty: Number(r.qty) || 0,
          before: Number(r.before) || 0,
          time: fmtTime(r.at || r.createdAt),
        })),
      })
    }

    sections.push({ type: 'heading', text: 'الرصيد الحالي لكل منتج' })
    sections.push({
      type: 'table',
      columns: [
        { header: 'المنتج', key: 'name' },
        { header: 'الكود', key: 'sku' },
        { header: 'الرصيد', key: 'qty', align: 'right' },
        { header: 'الوحدة', key: 'unit' },
        { header: 'حد التنبيه', key: 'minQty', align: 'right' },
      ],
      rows: prods.map((p) => ({
        name: p.name || '',
        sku: p.sku || '',
        qty: Number(p.qty) || 0,
        unit: p.unit || '',
        minQty: Number(p.minQty) || 0,
      })),
    })

    const file = await withTimeout(
      docs.pdf({ dir: 'rtl', title: `الجرد اليومي ${day}`, pages: [{ sections }] }),
      SERVER_PDF_TIMEOUT_MS,
      'PDF server timeout',
    )
    if (save) {
      await withTimeout(download.saveFile(file, `جرد-${day}.pdf`), SERVER_PDF_TIMEOUT_MS, 'Download timeout')
    }
    return file
  }

  async function onDailyPdf() {
    setBusy('pdf')
    try {
      await buildDayPdf(pdfDay)
      toast('تم تنزيل تقرير PDF بنجاح')
    } catch {
      try {
        const [rows, prods] = await Promise.all([
          db.selectAll('movements', { day: pdfDay }),
          db.selectAll('products', {}, { max: 5000 }),
        ])
        const blob = createLocalPdfBlob(pdfDay, rows, prods)
        const fileName = `جرد-${pdfDay}.pdf`
        const mode = await saveLocalBlobToDevice(blob, fileName)
        if (mode !== 'cancelled') {
          toast('تم إنشاء وحفظ ملف PDF على الجهاز')
        }
      } catch (err) {
        toast(err?.message || 'تعذّر إنشاء ملف PDF', 'error')
      }
    } finally {
      setBusy('')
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
      const next = { ...(settings || {}), email: addr.trim() || settings?.email || '', time, jobId: '', enabled: false }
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
    if (!addr.trim() || !addr.includes('@')) {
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
      await email.send({
        to: addr.trim(),
        subject: `جرد اليوم — ${fmtDate(todayStr() + 'T00:00:00')}`,
        body: [
          `حركات اليوم: ${rows.length}`,
          `إجمالي الوارد: ${fmtNum(sumIn)}`,
          `إجمالي الصادر: ${fmtNum(sumOut)}`,
          '',
          lines,
          '',
          'هذه رسالة تجربة من تطبيق رفّ المخزون.',
        ].join('\n'),
      })
      toast('أُرسلت رسالة التجربة، تحقّق من بريدك')
    } catch (e) {
      const code = e?.code
      if (code === 'QUOTA_EXCEEDED') toast('تجاوزت حد الرسائل اليومي، جرّب غداً', 'error')
      else if (code === 'RATE_LIMITED') toast('أُرسلت رسائل كثيرة الآن، انتظر قليلاً', 'error')
      else toast(e?.say || 'تعذّر الإرسال', 'error')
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
          <button className="btn btn-primary flex-1" onClick={onDailyPdf} disabled={busy === 'pdf'}>
            {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
            تنزيل تقرير {pdfDay === todayStr() ? 'اليوم' : fmtDate(pdfDay + 'T00:00:00')}
          </button>
          <button className="btn btn-ghost flex-1" onClick={onExcel} disabled={busy === 'xlsx'}>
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
              <button className="btn btn-primary flex-1" onClick={enableDaily} disabled={busy === 'mail'}>
                {busy === 'mail' ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
                {settings?.enabled ? 'تحديث التقرير اليومي' : 'تفعيل التقرير اليومي'}
              </button>
              {settings?.enabled ? (
                <button className="btn btn-ghost" onClick={disableDaily} disabled={busy === 'mail'}>
                  <AlertTriangle size={15} />
                  إيقاف
                </button>
              ) : null}
              <button className="btn btn-ghost" onClick={sendTest} disabled={busy === 'test'}>
                {busy === 'test' ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                إرسال تجربة
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
