import { useEffect, useRef, useState } from 'react'
import { HashRouter, Routes, Route, NavLink, useLocation } from 'react-router-dom'
import {
  Boxes, ArrowLeftRight, FileBarChart, FileText, Wrench, Settings, Sun, Moon, Monitor, RotateCcw, X, Mail, Download, Copy, Check, Upload,
} from 'lucide-react'
import Products from './pages/Products'
import Movements from './pages/Movements'
import Maintenance from './pages/Maintenance'
import Invoices from './pages/Invoices'
import Reports from './pages/Reports'
import { ToastHost, toast } from './components/Toast'
import { saveBlobFile } from './lib/localExcel'
import { db } from './lib/db'

const NAV = [
  { to: '/', label: 'المنتجات', icon: Boxes, hint: 'كل ما على الرف وأرصدته' },
  { to: '/movements', label: 'الحركات', icon: ArrowLeftRight, hint: 'وارد وصادر ومرتجع وجرد' },
  { to: '/maintenance', label: 'الصيانة', icon: Wrench, hint: 'فواتير صرف ومرتجع' },
  { to: '/invoices', label: 'الفواتير', icon: FileText, hint: 'فواتير الزبائن وتصدير PDF' },
  { to: '/reports', label: 'التقارير', icon: FileBarChart, hint: 'جرد يومي وملفات' },
]

const LOCAL_USER_KEY = 'raf_local_user_v1'
const DEFAULT_LOCAL_USER = {
  id: 'local-admin',
  displayName: 'أبو حذيفة',
  email: 'local@device.app',
  mode: 'offline-local',
}

const UI_SETTINGS_KEY = 'raf_ui_settings_v1'
const BACKUP_EMAIL_KEY = 'raf_backup_email_v1'
const DEFAULT_UI_SETTINGS = {
  theme: 'light', // 'light' | 'dark' | 'system'
  fontScale: 'normal', // 'normal' | 'large'
  showHints: true,
}

const BACKUP_COLLECTIONS = ['products', 'movements', 'maintenance', 'maintenance_items', 'invoices', 'reports', 'settings']
const IDB_NAME = 'raf_inventory_local_db_v1'
const IDB_STORE = 'records'
const LS_FALLBACK_PREFIX = 'raf_ls_v1_'

function notifySuccess(msg) {
  if (typeof toast === 'function') toast(msg, 'success')
  else if (toast?.success) toast.success(msg)
}

function notifyError(msg) {
  if (typeof toast === 'function') toast(msg, 'error')
  else if (toast?.error) toast.error(msg)
}

function readFromLocalStorageCollection(collection) {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(`${LS_FALLBACK_PREFIX}local:${collection}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function writeToLocalStorageCollection(collection, rows) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(`${LS_FALLBACK_PREFIX}local:${collection}`, JSON.stringify(Array.isArray(rows) ? rows : []))
  } catch {
    // تجاهل أخطاء التخزين
  }
}

function readAllFromIndexedDb() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve({})
      const req = indexedDB.open(IDB_NAME)
      req.onsuccess = () => {
        const dbConn = req.result
        if (!dbConn.objectStoreNames.contains(IDB_STORE)) {
          dbConn.close()
          return resolve({})
        }
        const tx = dbConn.transaction(IDB_STORE, 'readonly')
        const store = tx.objectStore(IDB_STORE)
        const getAllReq = store.getAll()
        getAllReq.onsuccess = () => {
          const map = {}
          const list = Array.isArray(getAllReq.result) ? getAllReq.result : []
          for (const item of list) {
            if (item && typeof item.storageKey === 'string' && Array.isArray(item.rows)) {
              const colName = item.storageKey.startsWith('local:')
                ? item.storageKey.slice('local:'.length)
                : item.storageKey
              map[colName] = item.rows
            }
          }
          dbConn.close()
          resolve(map)
        }
        getAllReq.onerror = () => {
          dbConn.close()
          resolve({})
        }
      }
      req.onerror = () => resolve({})
    } catch {
      resolve({})
    }
  })
}

function writeCollectionsToIndexedDb(collectionsMap) {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(false)
      const req = indexedDB.open(IDB_NAME)
      req.onupgradeneeded = () => {
        const dbConn = req.result
        if (!dbConn.objectStoreNames.contains(IDB_STORE)) {
          dbConn.createObjectStore(IDB_STORE, { keyPath: 'storageKey' })
        }
      }
      req.onsuccess = () => {
        const dbConn = req.result
        if (!dbConn.objectStoreNames.contains(IDB_STORE)) {
          dbConn.close()
          return resolve(false)
        }
        const tx = dbConn.transaction(IDB_STORE, 'readwrite')
        const store = tx.objectStore(IDB_STORE)
        const entries = Object.entries(collectionsMap || {})
        for (const [col, rows] of entries) {
          const safeRows = Array.isArray(rows) ? rows : []
          store.put({
            storageKey: `local:${col}`,
            rows: safeRows,
            updatedAt: new Date().toISOString(),
          })
          writeToLocalStorageCollection(col, safeRows)
        }
        tx.oncomplete = () => {
          dbConn.close()
          resolve(true)
        }
        tx.onerror = () => {
          dbConn.close()
          resolve(false)
        }
      }
      req.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

async function exportLocalBackupPayload() {
  const idbMap = await readAllFromIndexedDb()
  const collections = {}
  const keys = Array.from(new Set([...BACKUP_COLLECTIONS, ...Object.keys(idbMap)]))

  for (const col of keys) {
    if (Array.isArray(idbMap[col])) {
      collections[col] = idbMap[col]
    } else {
      const lsRows = readFromLocalStorageCollection(col)
      collections[col] = Array.isArray(lsRows) ? lsRows : []
    }
  }

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    collections,
  }
}

async function saveBackupViaCapacitorIfAvailable(jsonText, fileName) {
  try {
    const cap = window?.Capacitor
    const Filesystem = cap?.Plugins?.Filesystem
    if (!cap || !cap.isNativePlatform?.() || !Filesystem?.writeFile) return false

    const base64Data = btoa(unescape(encodeURIComponent(jsonText)))
    await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: 'DOCUMENTS',
    })
    return true
  } catch {
    return false
  }
}

function getOrCreateLocalUser() {
  try {
    const raw = localStorage.getItem(LOCAL_USER_KEY)
    if (raw) return JSON.parse(raw)
    localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(DEFAULT_LOCAL_USER))
    return DEFAULT_LOCAL_USER
  } catch {
    return DEFAULT_LOCAL_USER
  }
}

function getInitialUiSettings() {
  try {
    const raw = localStorage.getItem(UI_SETTINGS_KEY)
    if (!raw) return DEFAULT_UI_SETTINGS
    return { ...DEFAULT_UI_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return DEFAULT_UI_SETTINGS
  }
}

function getSavedBackupEmail() {
  try {
    return localStorage.getItem(BACKUP_EMAIL_KEY) || ''
  } catch {
    return ''
  }
}

function applyUiSettingsToDocument(ui) {
  const root = document.documentElement
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
  const resolvedTheme = ui.theme === 'system' ? (prefersDark ? 'dark' : 'light') : ui.theme

  root.dataset.theme = resolvedTheme
  root.dataset.themeMode = ui.theme
  root.classList.toggle('dark', resolvedTheme === 'dark')
  root.style.fontSize = ui.fontScale === 'large' ? '18px' : '16px'
}

function BrandMark({ size = 'md' }) {
  const dim = size === 'sm' ? 'w-9 h-9 rounded-xl' : 'w-11 h-11 rounded-2xl'
  const icon = size === 'sm' ? 17 : 21
  return (
    <div
      className={`${dim} grid place-items-center text-white shrink-0`}
      style={{
        backgroundImage: 'linear-gradient(145deg, #16866a 0%, #0a453a 100%)',
        boxShadow: '0 10px 20px -12px rgba(10,69,58,0.9), inset 0 1px 0 rgba(255,255,255,0.22)',
      }}
    >
      <Boxes size={icon} />
    </div>
  )
}

function readFileAsTextSafe(file) {
  return new Promise((resolve, reject) => {
    if (typeof file?.text === 'function') {
      file.text().then(resolve).catch(() => fallbackFileReader())
      return
    }
    fallbackFileReader()

    function fallbackFileReader() {
      try {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('تعذّر قراءة الملف'))
        reader.readAsText(file, 'utf-8')
      } catch (err) {
        reject(err)
      }
    }
  })
}

function UiSettingsModal({ open, onClose, ui, onChange, onReset }) {
  const [backupEmail, setBackupEmail] = useState(() => getSavedBackupEmail())
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteJsonText, setPasteJsonText] = useState('')
  const restoreInputRef = useRef(null)

  if (!open) return null

  function handleEmailChange(val) {
    setBackupEmail(val)
    try {
      localStorage.setItem(BACKUP_EMAIL_KEY, val.trim())
    } catch {
      // تجاهل أخطاء التخزين
    }
  }

  async function buildBackupPayload() {
    const payload = await exportLocalBackupPayload()
    const jsonText = JSON.stringify(payload, null, 2)
    const dateStr = new Date().toISOString().slice(0, 10)
    const fileName = `abo-hudhaifa-backup-${dateStr}.json`
    const cols = payload.collections || {}
    const summaryLines = Object.entries(cols).map(
      ([col, rows]) => `- ${col}: ${Array.isArray(rows) ? rows.length : 0} سجل`
    )
    return { payload, jsonText, fileName, summaryText: summaryLines.join('\n') }
  }

  async function downloadJsonFile(jsonText, fileName) {
    const savedNative = await saveBackupViaCapacitorIfAvailable(jsonText, fileName)
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' })
    const res = await saveBlobFile(blob, fileName, 'application/json;charset=utf-8')
    if (savedNative && res === 'aborted') return 'saved'
    return res
  }

  async function handleDownloadJson() {
    setBusy(true)
    try {
      const { jsonText, fileName } = await buildBackupPayload()
      const res = await downloadJsonFile(jsonText, fileName)
      if (res !== 'aborted') {
        notifySuccess(`تم إنشاء وتصدير النسخة الاحتياطية: ${fileName}`)
      }
    } catch (err) {
      notifyError(err?.message || 'تعذّر تصدير النسخة الاحتياطية')
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyJson() {
    setBusy(true)
    try {
      const { jsonText } = await buildBackupPayload()
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(jsonText)
      } else {
        const ta = document.createElement('textarea')
        ta.value = jsonText
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
      }
      setCopied(true)
      notifySuccess('تم نسخ بيانات النسخة الاحتياطية')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      notifyError('تعذّر نسخ النسخة الاحتياطية')
    } finally {
      setBusy(false)
    }
  }

  async function handleSendEmailBackup() {
    setBusy(true)
    try {
      const { jsonText, fileName, summaryText, payload } = await buildBackupPayload()
      await downloadJsonFile(jsonText, fileName)

      const subject = encodeURIComponent(`نسخة احتياطية JSON - رفّ المخزون (${payload.exportedAt.slice(0, 10)})`)
      const bodyRaw = [
        'مرحباً،',
        'هذه نسخة احتياطية من بيانات تطبيق رفّ المخزون بصيغة JSON.',
        `تاريخ التصدير: ${payload.exportedAt}`,
        'ملخص السجلات:',
        summaryText,
        '',
        `ملاحظة: تم تنزيل الملف (${fileName}) على الجهاز؛ يُرجى إرفاقه إذا لم يُرفق تلقائياً، أو لصق محتوى JSON المنسوخ.`,
      ].join('\n')

      const toParam = encodeURIComponent((backupEmail || '').trim())
      const mailtoUrl = `mailto:${toParam}?subject=${subject}&body=${encodeURIComponent(bodyRaw)}`
      window.location.href = mailtoUrl
      notifySuccess(`تم تجهيز النسخة (${fileName}) وفتح البريد`)
    } catch (err) {
      notifyError(err?.message || 'تعذّر تجهيز النسخة الاحتياطية للبريد')
    } finally {
      setBusy(false)
    }
  }

  async function applyJsonRestoreText(rawText) {
    const trimmed = String(rawText || '').trim()
    if (!trimmed) {
      notifyError('البيانات فارغة، اختر ملفاً أو الصق نص JSON أولاً')
      return
    }
    const parsed = JSON.parse(trimmed)
    const collectionsMap = parsed?.collections && typeof parsed.collections === 'object'
      ? parsed.collections
      : parsed

    if (!collectionsMap || typeof collectionsMap !== 'object' || Array.isArray(collectionsMap)) {
      notifyError('ملف أو نص النسخة الاحتياطية غير صالح')
      return
    }

    if (typeof db?.restoreBackup === 'function') {
      await db.restoreBackup(parsed)
    }
    const ok = await writeCollectionsToIndexedDb(collectionsMap)
    if (!ok) {
      notifyError('تعذّر كتابة البيانات المستعادة في قاعدة البيانات المحلية')
      return
    }

    notifySuccess('تمت استعادة النسخة الاحتياطية بنجاح، جاري تحديث التطبيق...')
    setTimeout(() => {
      window.location.reload()
    }, 600)
  }

  async function handleRestoreFileChange(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setBusy(true)
    try {
      const text = await readFileAsTextSafe(file)
      await applyJsonRestoreText(text)
    } catch {
      notifyError('تعذّر قراءة ملف النسخة الاحتياطية (تأكد من أنه ملف JSON صحيح)')
    } finally {
      setBusy(false)
    }
  }

  async function handleRestoreFromPastedText() {
    setBusy(true)
    try {
      await applyJsonRestoreText(pasteJsonText)
    } catch {
      notifyError('نص JSON غير صحيح، تأكد من لصقه كاملاً دون نقص')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs grid place-items-center p-4 overflow-y-auto" onClick={onClose}>
      <div
        className="card w-full max-w-md p-5 text-primary rise my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-primary/10">
          <div className="flex items-center gap-2">
            <Settings size={18} className="text-primary" />
            <h2 className="font-display font-bold text-[16px]">إعدادات المظهر والنسخ الاحتياطي</h2>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="w-8 h-8 rounded-lg grid place-items-center text-primary/60 hover:bg-primary/8"
          >
            <X size={17} />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <p className="text-xs font-semibold text-primary/70 mb-2">مظهر التطبيق</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'light', label: 'فاتح', icon: Sun },
                { key: 'dark', label: 'داكن', icon: Moon },
                { key: 'system', label: 'تلقائي', icon: Monitor },
              ].map((opt) => {
                const Icon = opt.icon
                const active = ui.theme === opt.key
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChange({ ...ui, theme: opt.key })}
                    className={`rounded-xl py-2.5 px-2 text-xs font-semibold border flex flex-col items-center gap-1 transition ${
                      active
                        ? 'bg-primary text-white border-transparent shadow-sm'
                        : 'bg-white/70 text-primary/75 border-primary/12 hover:bg-primary/6'
                    }`}
                  >
                    <Icon size={15} />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-primary/70 mb-2">حجم الخط على الشاشة</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { key: 'normal', label: 'عادي' },
                { key: 'large', label: 'كبير ومريح' },
              ].map((opt) => {
                const active = ui.fontScale === opt.key
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChange({ ...ui, fontScale: opt.key })}
                    className={`rounded-xl py-2 px-3 text-xs font-semibold border transition ${
                      active
                        ? 'bg-primary text-white border-transparent shadow-sm'
                        : 'bg-white/70 text-primary/75 border-primary/12 hover:bg-primary/6'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-primary/10 px-3.5 py-2.5 cursor-pointer bg-white/50">
            <div>
              <p className="text-xs font-semibold text-primary">إظهار التلميحات الوصفية</p>
              <p className="text-[11px] text-primary/50">عرض شرح مختصر أسفل عنوان الصفحة</p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(ui.showHints)}
              onChange={(e) => onChange({ ...ui, showHints: e.target.checked })}
              className="w-4 h-4 accent-[#0a453a]"
            />
          </label>

          <div className="pt-3 border-t border-primary/10 space-y-2.5">
            <p className="text-xs font-semibold text-primary/80">النسخ الاحتياطي واستعادة البيانات (JSON)</p>
            <div>
              <label className="label">البريد الإلكتروني المستلم للنسخة</label>
              <input
                type="email"
                dir="ltr"
                value={backupEmail}
                onChange={(e) => handleEmailChange(e.target.value)}
                placeholder="name@example.com"
                className="field text-xs"
              />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadJson}
              className="btn btn-primary w-full text-xs"
            >
              <Download size={15} />
              <span>{busy ? 'جاري التجهيز...' : 'حفظ / تنزيل نسخة احتياطية JSON'}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleSendEmailBackup}
              className="btn btn-ghost w-full text-xs"
            >
              <Mail size={15} />
              <span>إرسال نسخة JSON عبر البريد</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleCopyJson}
                className="btn btn-ghost text-xs"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? 'تم النسخ' : 'نسخ JSON'}</span>
              </button>

              <label
                className={`btn btn-ghost text-xs cursor-pointer justify-center ${
                  busy ? 'opacity-50 pointer-events-none' : ''
                }`}
              >
                <Upload size={14} />
                <span>استعادة من ملف</span>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="*/*"
                  onClick={(e) => {
                    e.currentTarget.value = ''
                  }}
                  onChange={handleRestoreFileChange}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setPasteOpen((v) => !v)}
                className="text-[11.5px] font-semibold text-primary/70 underline cursor-pointer"
              >
                {pasteOpen ? 'إخفاء لصق نص JSON' : 'استعادة بلصق نص JSON'}
              </button>
            </div>

            {pasteOpen ? (
              <div className="space-y-2 rounded-xl border border-primary/12 bg-white/75 p-2.5">
                <textarea
                  rows={4}
                  dir="ltr"
                  value={pasteJsonText}
                  onChange={(e) => setPasteJsonText(e.target.value)}
                  placeholder='{"version":1,"collections":{...}}'
                  className="field text-[11px] num"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRestoreFromPastedText}
                  className="btn btn-primary w-full text-xs"
                >
                  استعادة البيانات من النص الملصوق
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-5 pt-3 border-t border-primary/10 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onReset}
            className="btn btn-ghost text-xs flex items-center gap-1.5"
          >
            <RotateCcw size={14} /> استعادة الافتراضي
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-primary text-xs"
          >
            تم
          </button>
        </div>
      </div>
    </div>
  )
}

function Shell({ user, ui, onChangeUi, onResetUi }) {
  const scrollRef = useRef(null)
  const { pathname } = useLocation()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const current = NAV.find((n) => n.to === pathname) || NAV[0]
  const name = user?.displayName || (user?.email ? user.email.split('@')[0] : 'حسابي')

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [pathname])

  return (
    <div dir="rtl" className="h-full flex app-bg">
      {/* الشريط الجانبي — سطح المكتب */}
      <aside className="hidden md:flex md:w-[16rem] shrink-0 flex-col bg-[#fffdf8]/70 backdrop-blur-xl border-l border-primary/8">
        <div className="p-3">
          <div className="hero-panel rounded-2xl px-3.5 py-3 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 grid place-items-center text-white shrink-0">
              <Boxes size={17} />
            </div>
            <div className="min-w-0">
              <p className="font-display font-extrabold text-white text-[13.5px] leading-none">رفّ المخزون</p>
              <p className="text-[10px] text-white/60 mt-1">إدارة المستودع — محلي</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 space-y-1">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `group flex items-start gap-3 rounded-xl px-3 py-2.5 transition ${
                  isActive
                    ? 'text-white shadow-lg shadow-primary/20'
                    : 'text-primary/65 hover:bg-primary/6 hover:text-primary'
                }`
              }
              style={({ isActive }) =>
                isActive
                  ? { backgroundImage: 'linear-gradient(135deg, #0a453a 0%, #12795e 100%)' }
                  : undefined
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`mt-0.5 grid place-items-center w-7 h-7 rounded-lg shrink-0 transition ${
                      isActive ? 'bg-white/15 text-white' : 'bg-primary/6 text-primary/60 group-hover:bg-primary/10'
                    }`}
                  >
                    <item.icon size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold leading-tight">{item.label}</span>
                    {ui.showHints ? (
                      <span className={`block text-[10.5px] mt-0.5 ${isActive ? 'text-white/60' : 'text-primary/40'}`}>
                        {item.hint}
                      </span>
                    ) : null}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="p-3 space-y-2">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-primary/80 hover:bg-primary/6 transition"
          >
            <Settings size={15} />
            <span>المظهر والنسخ الاحتياطي</span>
          </button>
          <div className="gold-line" />
          <div className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-primary/70">
            <span
              className="w-8 h-8 rounded-full text-white grid place-items-center text-[12px] font-bold shrink-0"
              style={{ backgroundImage: 'linear-gradient(145deg, #c98a3d 0%, #a86f26 100%)' }}
            >
              {name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 text-start">
              <span className="block text-[12.5px] font-semibold truncate text-primary">{name}</span>
              <span className="block text-[10.5px] text-primary/40">تخزين محلي نشط</span>
            </span>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <header className="shrink-0 pt-[env(safe-area-inset-top,0px)] bg-[#fffdf8]/82 backdrop-blur-xl">
          <div className="max-w-6xl mx-auto w-full px-4 md:px-8 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="md:hidden shrink-0">
                <BrandMark />
              </div>
              <div className="min-w-0">
                <h1 className="font-display font-extrabold text-primary text-[18px] leading-none truncate">
                  {pathname === '/' ? 'رفّ المخزون' : current.label}
                </h1>
                {ui.showHints ? (
                  <p className="text-[11px] text-primary/45 mt-1 truncate">{current.hint}</p>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="إعدادات المظهر والنسخ الاحتياطي"
                onClick={() => setSettingsOpen(true)}
                className="w-9 h-9 rounded-xl border border-primary/12 bg-white/75 text-primary/80 grid place-items-center hover:bg-primary/6 transition"
              >
                <Settings size={17} />
              </button>
            </div>
          </div>
        </header>

        <main ref={scrollRef} className="flex-1 overflow-y-auto px-4 md:px-8 py-4">
          <div className="max-w-6xl mx-auto w-full pb-20 md:pb-6">
            <Routes>
              <Route path="/" element={<Products />} />
              <Route path="/movements" element={<Movements />} />
              <Route path="/maintenance" element={<Maintenance />} />
              <Route path="/invoices" element={<Invoices />} />
              <Route path="/reports" element={<Reports />} />
            </Routes>
          </div>
        </main>

        {/* شريط التنقل السفلي — الجوال */}
        <nav className="md:hidden shrink-0 bg-[#fffdf8]/90 backdrop-blur-xl border-t border-primary/8 pb-[env(safe-area-inset-bottom,0px)]">
          <div className="grid grid-cols-5 px-1 py-1.5">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center py-1 rounded-xl text-[10.5px] font-semibold transition ${
                    isActive ? 'text-primary font-bold' : 'text-primary/45'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`w-8 h-7 rounded-lg grid place-items-center mb-0.5 transition ${
                        isActive ? 'text-white shadow-sm' : ''
                      }`}
                      style={
                        isActive
                          ? { backgroundImage: 'linear-gradient(135deg, #0a453a 0%, #12795e 100%)' }
                          : undefined
                      }
                    >
                      <item.icon size={15} />
                    </span>
                    <span className="truncate max-w-full">{item.label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>

      <UiSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        ui={ui}
        onChange={onChangeUi}
        onReset={onResetUi}
      />
    </div>
  )
}

export default function App() {
  const [user] = useState(() => getOrCreateLocalUser())
  const [ui, setUi] = useState(() => getInitialUiSettings())

  useEffect(() => {
    applyUiSettingsToDocument(ui)
    try {
      localStorage.setItem(UI_SETTINGS_KEY, JSON.stringify(ui))
    } catch {
      // تجاهل أخطاء التخزين
    }
  }, [ui])

  useEffect(() => {
    if (ui.theme !== 'system' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const listener = () => applyUiSettingsToDocument(ui)
    mq.addEventListener?.('change', listener)
    return () => mq.removeEventListener?.('change', listener)
  }, [ui])

  function handleResetUi() {
    setUi(DEFAULT_UI_SETTINGS)
    notifySuccess('تمت استعادة إعدادات المظهر الافتراضية')
  }

  return (
    <HashRouter>
      <ToastHost />
      <Shell
        user={user}
        ui={ui}
        onChangeUi={setUi}
        onResetUi={handleResetUi}
      />
    </HashRouter>
  )
}
