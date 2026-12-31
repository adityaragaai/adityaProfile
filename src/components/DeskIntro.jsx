import { useLayoutEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { ArrowDown, SquareTerminal } from 'lucide-react'
import ScrambleText from '@/components/ui/scramble-text'
import { createCamera, PHOTO } from '@/lib/camera'
import { FallbackComponent, LinkedinIcon } from '../CustomComponents'
import { WORK } from '../data/experience'
import { profile } from '../data/profile'
import DeskFloaters from './DeskFloaters'
import desk from '../assets/intro/desk.webp'
import deskSmall from '../assets/intro/desk-sm.webp'
import head from '../assets/intro/head.webp'

const SCROLL_LENGTH = '420vh'
const HEAD = { x: 950, y: 690, width: 400, height: 440 } // where head.webp sits in the photo

const ICON_LINK =
  'relative flex h-8 items-center px-4 transition-colors after:absolute after:inset-x-0 after:-inset-y-2 max-[359px]:px-3 first:pl-0 last:pr-0 hover:text-[#8fb0ff] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white md:px-6'

const photoUnits = (n) => `calc(var(--u) * ${n})`
const fade = (p, from, to) => Math.min(1, Math.max(0, (p - from) / (to - from)))

// Trackpads keep sending wheel events after the fingers lift. Drop the tail of the
// intro's scroll so it doesn't carry straight on into the dashboard.
function swallowMomentum() {
  let timer
  const stop = () => {
    clearTimeout(timer)
    clearTimeout(limit)
    window.removeEventListener('wheel', onWheel, { capture: true })
  }
  const onWheel = (e) => {
    e.preventDefault()
    e.stopPropagation()
    clearTimeout(timer)
    timer = setTimeout(stop, 120)
  }
  const limit = setTimeout(stop, 1200)
  timer = setTimeout(stop, 200)
  window.addEventListener('wheel', onWheel, { capture: true, passive: false })
}

/**
 * Opening scene: Aditya at his desk. Scrolling flies the camera into the laptop, whose
 * display is the real app (`appRef`) held in perspective, until it fills the viewport.
 * The parent then unmounts this and the app carries on as normal.
 */
export default function DeskIntro({ appRef, onDone }) {
  const trackRef = useRef(null)
  const photoRef = useRef(null)
  const floatersRef = useRef(null)
  const introRef = useRef(null)
  const captionRef = useRef(null)
  const shadeRef = useRef(null)
  const skipRef = useRef(null)
  const [ready, setReady] = useState(false)

  useLayoutEffect(() => {
    const app = appRef.current
    const root = document.documentElement
    const previousRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    root.classList.add('desk-intro')
    window.scrollTo(0, 0)

    let camera
    let current = 0
    let drawn = -1
    let finished = false
    const pointer = { x: 0, y: 0 } // eased, -1 to 1 from the centre of the viewport
    const pointerTarget = { x: 0, y: 0 }
    const onPointerMove = (e) => {
      if (e.pointerType !== 'mouse') return
      pointerTarget.x = (e.clientX / window.innerWidth) * 2 - 1
      pointerTarget.y = (e.clientY / window.innerHeight) * 2 - 1
    }

    const measure = () => {
      camera = createCamera(app.offsetWidth, app.offsetHeight)
      photoRef.current.style.setProperty('--u', `${camera.cover}px`)
      drawn = -1
    }

    const draw = (p) => {
      const frame = camera.frame(p)
      photoRef.current.style.transform = frame.photo
      app.style.transform = frame.app
      floatersRef.current.draw(p, camera, pointer)
      introRef.current.style.opacity = 1 - fade(p, 0.04, 0.2)
      introRef.current.style.visibility = p > 0.2 ? 'hidden' : 'visible' // no invisible links
      introRef.current.style.transform = `translateY(${-p * 160}px)`
      // On phones the laptop's display reaches this corner sooner.
      const [show, hide] = camera.portrait ? [0.19, 0.38] : [0.28, 0.58]
      captionRef.current.style.opacity = Math.min(fade(p, show, show + 0.07), 1 - fade(p, hide, hide + 0.07))
      shadeRef.current.style.opacity = 1 - fade(p, 0.5, 0.85)
      // Clear of the app's own header buttons before they arrive underneath.
      skipRef.current.style.opacity = 1 - fade(p, 0.6, 0.7)
      skipRef.current.style.visibility = p > 0.7 ? 'hidden' : 'visible'
    }

    const tick = (_time, deltaMs) => {
      if (finished) return
      const distance = trackRef.current.offsetHeight - window.innerHeight
      const target = Math.min(1, Math.max(0, window.scrollY / distance))
      const seconds = Math.min(deltaMs, 64) / 1000
      current += (target - current) * (1 - Math.exp(-seconds * 7))
      const dx = (pointerTarget.x - pointer.x) * (1 - Math.exp(-seconds * 4))
      const dy = (pointerTarget.y - pointer.y) * (1 - Math.exp(-seconds * 4))
      pointer.x += dx
      pointer.y += dy
      if (target > 0.998 && current > 0.998) {
        finished = true
        draw(1)
        swallowMomentum()
        onDone()
        return
      }
      if (Math.abs(current - drawn) < 0.00002 && Math.abs(dx) + Math.abs(dy) < 0.0002) return
      drawn = current
      draw(current)
    }

    measure()
    draw(0)
    window.addEventListener('resize', measure)
    window.addEventListener('pointermove', onPointerMove)
    gsap.ticker.add(tick)

    return () => {
      gsap.ticker.remove(tick)
      window.removeEventListener('resize', measure)
      window.removeEventListener('pointermove', onPointerMove)
      window.history.scrollRestoration = previousRestoration
      root.classList.remove('desk-intro')
      app.style.transform = ''
    }
  }, [appRef, onDone])

  const enter = () => window.scrollTo(0, trackRef.current.offsetHeight)

  return (
    <>
      <div ref={trackRef} style={{ height: SCROLL_LENGTH }} aria-hidden="true" />

      <div className="fixed inset-0 z-0 overflow-hidden bg-[#07080b]">
        <div
          ref={photoRef}
          className="absolute left-0 top-0 origin-top-left will-change-transform transition-opacity duration-700"
          style={{ width: photoUnits(PHOTO.width), height: photoUnits(PHOTO.height), opacity: ready ? 1 : 0 }}
        >
          <img
            src={desk}
            srcSet={`${deskSmall} 1600w, ${desk} 2576w`}
            sizes="(max-aspect-ratio: 4/3) 133vh, 100vw"
            alt="Aditya Gupta at his desk, next to his laptop"
            fetchPriority="high"
            onLoad={() => setReady(true)}
            onError={onDone}
            className="absolute inset-0 size-full max-w-none"
          />
          {/* Between the room and his head, so the nearest skills tuck in behind his hair. */}
          <DeskFloaters ref={floatersRef} />
          <img
            src={head}
            alt=""
            className="pointer-events-none absolute max-w-none"
            style={{
              left: photoUnits(HEAD.x),
              top: photoUnits(HEAD.y),
              width: photoUnits(HEAD.width),
              height: photoUnits(HEAD.height),
            }}
          />
        </div>
        <div
          ref={shadeRef}
          className="pointer-events-none absolute inset-0"
          style={{ background: 'linear-gradient(to top, rgb(5 7 14 / .92), rgb(5 7 14 / .5) 22%, transparent 48%)' }}
        />
      </div>

      {/* Above the app layer (z-10) */}
      <div className="fixed inset-0 z-20 pointer-events-none text-white">
        <div ref={introRef} className="absolute inset-x-0 bottom-0 flex flex-col gap-8 p-6 md:flex-row md:items-center md:justify-between md:px-10 md:pb-9">
          <div className="flex items-stretch gap-4 md:gap-5">
            <span aria-hidden="true" className="my-0.5 w-1 shrink-0 -skew-x-[18deg] bg-[#4d8dff] md:w-[5px]" />
            <div>
              <h2 className="text-2xl font-normal leading-tight tracking-[0.16em] md:text-[2rem]">
                <ScrambleText text="Aditya Gupta" delay={500} glyphClassName="text-[#8fb0ff]" />
              </h2>
              <p className="mt-1 text-base italic tracking-[0.04em] text-white/85 md:text-lg">
                Full-Stack &amp; AI Engineer
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between md:contents">
            <div className="whitespace-nowrap text-sm max-[359px]:text-xs md:absolute md:left-1/2 md:-translate-x-1/2 md:text-center">
              <p className="flex items-center gap-2 font-medium">
                <ArrowDown className="size-4 motion-safe:animate-bounce" />
                Scroll to step inside
              </p>
              <p className="mt-1 text-white/75">or tap a skill to smash it</p>
            </div>
            <div className="pointer-events-auto flex items-center divide-x divide-white/60">
              <a href={profile.github} target="_blank" rel="noreferrer" aria-label="GitHub" className={ICON_LINK}>
                <FallbackComponent className="size-6 md:size-7" />
              </a>
              <a href={profile.linkedin} target="_blank" rel="noreferrer" aria-label="LinkedIn" className={ICON_LINK}>
                <LinkedinIcon className="size-6 md:size-7" />
              </a>
              <button type="button" onClick={enter} aria-label="Open the portfolio" className={ICON_LINK}>
                <SquareTerminal strokeWidth={1.5} className="size-7 md:size-8" />
              </button>
            </div>
          </div>
        </div>
        <div ref={captionRef} className="absolute bottom-6 left-6 right-6 opacity-0 md:bottom-12 md:left-10 md:right-auto short:bottom-5">
          <h3 className="text-xl font-semibold tracking-tight md:text-3xl short:text-lg">Where I&apos;ve worked</h3>
          <ul className="mt-3 flex flex-col gap-3 md:mt-5 md:gap-4 short:mt-2.5 short:gap-2.5">
            {WORK.map((job) => (
              <li key={job.id} className="flex items-center gap-3 md:gap-4">
                <span className="flex h-10 w-20 max-[359px]:h-8 max-[359px]:w-16 max-[359px]:px-2 md:h-11 md:w-24 shrink-0 items-center justify-center rounded-lg bg-white px-2.5">
                  <img src={job.logo} alt={job.company.split(' · ')[0]} className="max-h-6 w-full object-contain" />
                </span>
                <div className="leading-snug">
                  <p className="text-sm font-medium max-[359px]:text-xs md:text-base short:text-sm">{job.title}</p>
                  <p className="text-sm text-white/75 max-[359px]:text-xs">{job.period}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <button
          ref={skipRef}
          type="button"
          onClick={enter}
          className="pointer-events-auto absolute right-4 top-4 rounded-full bg-black/55 px-4 py-2.5 text-sm font-medium backdrop-blur-md transition-colors hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:right-8 md:top-8"
        >
          Skip intro
        </button>
      </div>
    </>
  )
}
