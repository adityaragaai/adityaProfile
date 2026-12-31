import { useCallback, useEffect, useRef, useState } from 'react'
import Sidebar from './components/Sidebar'
import Header from './components/Header'
import DeskIntro from './components/DeskIntro'
import ChatWidget from './components/ChatWidget'
import ChatProvider from './components/ChatProvider'
import Dashboard from './pages/Dashboard'
import Projects from './pages/Projects'
import Experience from './pages/Experience'
import Education from './pages/Education'
import LeetCode from './pages/LeetCode'
import Contact from './pages/Contact'
import { pageFromPath, PAGE_PATHS, PAGE_TITLES } from './lib/routes'
import { cn } from './lib/utils'
import { useScrollMotion } from './hooks/useScrollMotion'

const pages = {
  dashboard: Dashboard,
  projects: Projects,
  experience: Experience,
  about: Education,
  leetcode: LeetCode,
  contact: Contact,
}

// The desk intro plays when someone lands on the home page. Links straight to a
// section, and visitors who prefer reduced motion, go directly to the app.
const shouldPlayIntro = () =>
  pageFromPath(window.location.pathname) === 'dashboard' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function App() {
  const [introPlaying, setIntroPlaying] = useState(shouldPlayIntro)
  const endIntro = useCallback(() => setIntroPlaying(false), [])
  const appRef = useRef(null)
  const [activePage, setActivePage] = useState(() => pageFromPath(window.location.pathname))
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const PageComponent = pages[activePage]
  const mainRef = useRef(null)
  useScrollMotion(mainRef, activePage, !introPlaying)

  // Normalise unknown URLs to "/" and keep the browser back/forward buttons in sync.
  useEffect(() => {
    if (window.location.pathname !== PAGE_PATHS[activePage]) {
      window.history.replaceState(null, '', PAGE_PATHS[activePage])
    }
    const onPopState = () => setActivePage(pageFromPath(window.location.pathname))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
    // Only on mount: later changes go through navigate() or popstate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    document.title = PAGE_TITLES[activePage]
    // Each section has its own URL, so point search engines at that URL rather than "/".
    document.querySelector('link[rel="canonical"]')
      ?.setAttribute('href', new URL(PAGE_PATHS[activePage], window.location.origin).href)
  }, [activePage])

  function navigate(page) {
    if (!pages[page]) return
    if (page !== activePage) {
      window.history.pushState(null, '', PAGE_PATHS[page])
      setActivePage(page)
    }
    setSidebarOpen(false)
  }

  return (
    <ChatProvider>
      {/* During the intro this is the picture on the laptop's display, so it can't be used yet. */}
      <div
        ref={appRef}
        inert={introPlaying}
        className={cn(
          'bg-[var(--bg-app)] text-[var(--text-primary)] flex h-screen overflow-hidden w-screen',
          introPlaying && 'fixed left-0 top-0 z-10 origin-top-left will-change-transform',
        )}
      >
        {/* Mobile backdrop */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 bg-black/60 z-20 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        <Sidebar activePage={activePage} onNavigate={navigate} isOpen={sidebarOpen} />
        <div className="flex flex-col flex-1 overflow-hidden min-w-0">
          <Header onMenuClick={() => setSidebarOpen(o => !o)} />
          <main ref={mainRef} className="flex flex-col flex-1 overflow-auto">
            <PageComponent onNavigate={navigate} />
          </main>
        </div>
        <ChatWidget />
      </div>
      {/* After the app, so appRef is attached by the time the intro's layout effect runs. */}
      {introPlaying && <DeskIntro appRef={appRef} onDone={endIntro} />}
    </ChatProvider>
  )
}
