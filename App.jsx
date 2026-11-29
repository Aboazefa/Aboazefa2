import { useEffect, useRef, useState } from 'react'
import { HashRouter, Routes, Route, NavLink, useLocation } from 'react-router-dom'
import {
  Boxes, ArrowLeftRight, FileBarChart, LogIn, UserRound, ArrowDownLeft,
  ClipboardCheck, Wrench, Sparkles,
} from 'lucide-react'
import { auth } from './lib/auth'
import Products from './pages/Products'
import Movements from './pages/Movements'
import Maintenance from './pages/Maintenance'
import Reports from './pages/Reports'
import { ToastHost } from './components/Toast'

const NAV = [
  { to: '/', label: 'المنتجات', icon: Boxes, hint: 'كل ما على الرف وأرصدته' },
  { to: '/movements', label: 'الحركات', icon: ArrowLeftRight, hint: 'وارد وصادر ومرتجع وجرد' },
  { to: '/maintenance', label: 'الصيانة', icon: Wrench, hint: 'فواتير صرف ومرتجع' },
  { to: '/reports', label: 'التقارير', icon: FileBarChart, hint: 'جرد يومي وملفات' },
]

function Welcome() {
  const [busy, setBusy] = useState(false)
  async function enter() {
    setBusy(true)
    try { await auth.signIn() } finally { setBusy(false) }
  }
  return (
    <div dir="rtl" className="h-full overflow-y-auto app-bg">
      <div className="min-h-full flex items-center justify-center px-4 py-10 pt-[calc(env(safe-area-inset-top,0px)+2rem)]">
        <div className="w-full max-w-md">
          <div className="hero-panel px-5 py-6 rise">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 grid place-items-center text-white">
                <Boxes size={24} />
              </div>
              <div>
                <p className="font-display text-[19px] font-extrabold text-white leading-none">رفّ المخزون</p>
                <p className="text-[11px] text-white/60 mt-1 flex items-center gap-1">
                  <Sparkles size={11} className="text-[#E8C88B]" /> إدارة مستودع بهدوء ودقّة
                </p>
              </div>
            </div>
            <p className="mt-4 text-[12.5px] text-white/70 leading-relaxed">
              كل منتج في مستودعك، كميته الحقيقية، وكل حركة سحبتها أو استلمتها — تُحدَّث الأرصدة لحظة التسجيل.
            </p>
          </div>

          <div className="mt-3 space-y-2.5">
            {[
              { icon: ArrowDownLeft, title: 'وارد وصادر', body: 'تسجيل السحب أو الاستلام ينقص/يزيد الرصيد فوراً.', tone: '#1f7a5c' },
              { icon: ClipboardCheck, title: 'جرد', body: 'اكتب الكمية الفعلية والرصيد يُضبط عليها.', tone: '#35507a' },
              { icon: Wrench, title: 'الصيانة والمرتجع', body: 'فاتورة صرف بعدة أصناف، ثم مرتجع لما يعود من التركيب.', tone: '#6b4b8a' },
              { icon: FileBarChart, title: 'جرد يومي', body: 'ملف PDF لكل يوم، وملخص يومي على بريدك.', tone: '#b4622a' },
            ].map((f, i) => (
              <div key={f.title} className={`card card-hover p-3.5 flex items-start gap-3 rise-${Math.min(4, i + 1)}`}>
                <span
                  className="w-9 h-9 rounded-xl grid place-items-center shrink-0"
                  style={{ backgroundColor: `${f.tone}18`, color: f.tone }}
                >
                  <f.icon size={17} />
                </span>
                <div className="min-w-0">
                  <p className="font-display font-bold text-[13.5px] text-primary">{f.title}</p>
                  <p className="text-[11.5px] text-primary/55 leading-relaxed">{f.body}</p>
                </div>
              </div>
            ))}
          </div>

          <button className="btn btn-primary w-full mt-5" onClick={enter} disabled={busy}>
            <LogIn size={16} /> {busy ? 'جارٍ الفتح…' : 'الدخول إلى حسابي'}
          </button>
          <p className="mt-2.5 text-center text-[11px] text-primary/40 leading-relaxed">
            مخزونك يُحفظ في حسابك، فيظهر على هاتفك وحاسبك معاً.
          </p>
        </div>
      </div>
    </div>
  )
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

function Shell({ user }) {
  const scrollRef = useRef(null)
  const { pathname } = useLocation()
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
              <p className="text-[10px] text-white/60 mt-1">إدارة المستودع</p>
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
                    <span className={`block text-[10.5px] mt-0.5 ${isActive ? 'text-white/60' : 'text-primary/40'}`}>
                      {item.hint}
                    </span>
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="p-3">
          <div className="gold-line mb-3" />
          <button
            onClick={() => auth.signIn()}
            className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-primary/70 hover:bg-primary/6 transition"
          >
            <span
              className="w-8 h-8 rounded-full text-white grid place-items-center text-[12px] font-bold shrink-0"
              style={{ backgroundImage: 'linear-gradient(145deg, #c98a3d 0%, #a86f26 100%)' }}
            >
              {name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 text-start">
              <span className="block text-[12.5px] font-semibold truncate text-primary">{name}</span>
              <span className="block text-[10.5px] text-primary/40">الحساب والخروج</span>
            </span>
          </button>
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
                <p className="text-[11px] text-primary/45 mt-1 truncate">{current.hint}</p>
              </div>
            </div>
            <button
              onClick={() => auth.signIn()}
              aria-label="الحساب"
              className="md:hidden w-10 h-10 rounded-full grid place-items-center shrink-0 text-[12.5px] font-bold text-white"
              style={{
                backgroundImage: user
                  ? 'linear-gradient(145deg, #c98a3d 0%, #a86f26 100%)'
                  : 'linear-gradient(145deg, #12795e 0%, #0a453a 100%)',
                boxShadow: '0 8px 16px -10px rgba(10,69,58,0.9)',
              }}
            >
              {user ? name.slice(0, 1).toUpperCase() : <UserRound size={17} />}
            </button>
          </div>
          <div className="gold-line" />
        </header>

        <main
          ref={scrollRef}
          className="flex-1 min-h-0 overflow-y-auto pb-[calc(6.1rem+env(safe-area-inset-bottom,0px))] md:pb-8"
        >
          <Routes>
            <Route path="/" element={<Products />} />
            <Route path="/movements" element={<Movements />} />
            <Route path="/maintenance" element={<Maintenance />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="*" element={<Products />} />
          </Routes>
        </main>

        <div className="md:hidden dock-wrap">
          <nav className="dock">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `dock-item ${isActive ? 'dock-item-on' : ''}`}
              >
                <span className="dock-icon">
                  <item.icon size={17} />
                </span>
                <span className="text-[10px] font-semibold">{item.label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(() => auth.getCurrentUser())

  useEffect(() => {
    document.documentElement.lang = 'ar'
    document.documentElement.dir = 'rtl'
    const un = auth.onAuthChange((u) => setUser(u))
    return () => { try { if (typeof un === 'function') un() } catch (e) { /* ignore */ } }
  }, [])

  if (!user) return <Welcome />

  return (
    <HashRouter>
      <Shell user={user} />
      <ToastHost />
    </HashRouter>
  )
}
