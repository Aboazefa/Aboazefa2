import { useEffect, useMemo, useState } from 'react'
import {
  FileText, FileSpreadsheet, Mail, Clock, CheckCircle2, Loader2, Send, AlertTriangle,
} from 'lucide-react'
import Chart from '../components/Chart'
import { db } from '../lib/db'
import { useLive } from '../lib/useLive'
import { docs } from '../lib/docs'
import { download } from '../lib/download'
import { storage } from '../lib/storage'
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

function buildArabicReportHtml(day, rows, prods) {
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

  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')

  const moveRowsHtml = (list) =>
    list
      .map(
        (r) => `
        <tr>
          <td>${esc(r.productName || '')}</td>
          <td>${esc(fmtNum(r.qty))}</td>
          <td>${esc(r.unit || '')}</td>
          <td>${esc(fmtNum(r.after))}</td>
          <td>${esc(fmtTime(r.at || r.createdAt))}</td>
          <td>${esc(r.note || '')}</td>
        </tr>`,
      )
      .join('')

  const prodRowsHtml = prods
    .map(
      (p) => `
      <tr>
        <td>${esc(p.name || '')}</td>
        <td>${esc(p.sku || '')}</td>
        <td>${esc(fmtNum(p.qty))}</td>
        <td>${esc(p.unit || '')}</td>
        <td>${esc(fmtNum(p.minQty))}</td>
      </tr>`,
    )
    .join('')

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>الجرد اليومي ${esc(day)}</title>
  <style>
    body { font-family: Tahoma, Arial, sans-serif; margin: 18px; color: #111; background: #fff; }
    .top-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
    .print-btn { background: #0f4c43; color: #fff; border: 0; padding: 8px 14px; border-radius: 8px; font-size: 13px; cursor: pointer; }
    h1 { font-size: 19px; margin: 0 0 8px; color: #0f4c43; }
    h2 { font-size: 14px; margin: 16px 0 6px; color: #0f4c43; }
    .summary { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-bottom: 12px; font-size: 12.5px; }
    .box { border: 1px solid #d5dcd9; border-radius: 8px; padding: 8px 10px; background: #f8faf9; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 12px; }
    th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: right; }
    th { background: #eef3f1; }
    @media print { .print-btn { display: none; } }
  </style>
</head>
<body>
  <div class="top-bar">
    <h1>الجرد اليومي — ${esc(fmtDate(day + 'T00:00:00'))}</h1>
    <button class="print-btn" onclick="window.print()">حفظ / طباعة PDF</button>
  </div>

  <div class="summary">
    <div class="box">إجمالي الوارد: <b>${esc(fmtNum(sumIn))}</b> (${esc(fmtNum(ins.length))} حركة)</div>
    <div class="box">إجمالي الصادر: <b>${esc(fmtNum(sumOut))}</b> (${esc(fmtNum(outs.length))} حركة)</div>
    <div class="box">إجمالي المرتجع: <b>${esc(fmtNum(sumRet))}</b> (${esc(fmtNum(rets.length))} حركة)</div>
    <div class="box">صرف الصيانة: <b>${esc(fmtNum(sumIssue))}</b> (${esc(fmtNum(issues.length))} فاتورة)</div>
    <div class="box">صافي الحركة: <b>${esc(fmtNum(net))}</b></div>
    <div class="box">إجمالي الحركات / الجرد: <b>${esc(fmtNum(rows.length))}</b> / <b>${esc(fmtNum(counts.length))}</b></div>
  </div>

  ${ins.length ? `<h2>الوارد</h2><table><thead><tr><th>المنتج</th><th>الكمية</th><th>الوحدة</th><th>الرصيد بعدها</th><th>الوقت</th><th>ملاحظة</th></tr></thead><tbody>${moveRowsHtml(ins)}</tbody></table>` : ''}
  ${outs.length ? `<h2>الصادر</h2><table><thead><tr><th>المنتج</th><th>الكمية</th><th>الوحدة</th><th>الرصيد بعدها</th><th>الوقت</th><th>ملاحظة</th></tr></thead><tbody>${moveRowsHtml(outs)}</tbody></table>` : ''}
  ${rets.length ? `<h2>المرتجع</h2><table><thead><tr><th>المنتج</th><th>الكمية</th><th>الوحدة</th><th>الرصيد بعدها</th><th>الوقت</th><th>ملاحظة</th></tr></thead><tbody>${moveRowsHtml(rets)}</tbody></table>` : ''}
  ${issues.length ? `<h2>صرف الصيانة</h2><table><thead><tr><th>المنتج</th><th>الكمية</th><th>الوحدة</th><th>الرصيد بعدها</th><th>الوقت</th><th>ملاحظة</th></tr></thead><tbody>${moveRowsHtml(issues)}</tbody></table>` : ''}

  <h2>أرصدة المنتجات الحالية (${esc(fmtNum(prods.length))})</h2>
  <table><thead><tr><th>المنتج</th><th>الكود</th><th>الرصيد</th><th>الوحدة</th><th>حد التنبيه</th></tr></thead><tbody>${prodRowsHtml}</tbody></table>
</body>
</html>`
}

async function uploadAndSaveReport(day, rows, prods) {
  const html = buildArabicReportHtml(day, rows, prods)
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const fileName = `inventory-${day}.html`
  const uploaded = await withTimeout(
    storage.upload(blob, fileName),
    SERVER_PDF_TIMEOUT_MS,
    'Upload timeout',
  )
  if (!uploaded?.url) {
    throw new Error('لم يتم إرجاع رابط الملف من التخزين')
  }
  await withTimeout(
    download.saveFile(uploaded.url, fileName),
    SERVER_PDF_TIMEOUT_MS,
    'Download timeout',
  )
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
        await uploadAndSaveReport(pdfDay, rows, prods)
        toast('تم إرسال التقرير إلى التنزيل / المتصفح')
      } catch (err) {
        toast([err?.code, err?.message || err?.say].filter(Boolean).join(' — ') || 'تعذّر إنشاء التقرير', 'error')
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
