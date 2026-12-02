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

function kpiRow(label, value) {
  return { k: label, v: value }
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
      sections.push({ type: 'heading', text: '
