import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import Lenis from 'lenis'

gsap.registerPlugin(ScrollTrigger, SplitText)

// Pages scroll inside the app shell, not the window: some page roots scroll
// themselves (overflow-auto), others leave it to <main>. Decide from CSS, not
// from current height: a page still fetching data may not overflow yet.
function findScroller(main) {
  const page = main.firstElementChild
  if (page && /(auto|scroll)/.test(getComputedStyle(page).overflowY)) return page
  return main
}

// Panel cards, but not panels nested inside other panels.
function topLevelPanels(scroller) {
  const panels = [...scroller.querySelectorAll('[class*="bg-[var(--bg-panel)]"], [data-reveal]')]
  return panels.filter((el) => !panels.some((other) => other !== el && other.contains(el)))
}

/**
 * Scroll motion for the current page, in the spirit of editorial scroll sites:
 * - Lenis smooth scrolling on the page's scroll container, driving ScrollTrigger
 * - panels rise and fade in as they enter the viewport
 * - [data-parallax] images drift and settle while they cross the viewport
 * - [data-reveal-text] text rises line by line behind a mask
 * Nothing runs when the visitor prefers reduced motion. Re-runs per page because
 * each page mounts its own DOM (and sometimes its own scroll container).
 *
 * Pass enabled = false while the desk intro shows the page. What was already on
 * screen when it ends stays put instead of disappearing to animate in again.
 */
export function useScrollMotion(mainRef, pageKey, enabled = true) {
  const alreadySeen = useRef(null) // page that was on show while disabled

  useEffect(() => {
    const main = mainRef.current
    if (!main) return
    if (!enabled) {
      alreadySeen.current = pageKey
      return
    }
    const isSeen = (el) =>
      alreadySeen.current === pageKey && el.getBoundingClientRect().top < window.innerHeight

    let lenis
    let resizeObserver
    let rafId
    let tick
    const mm = gsap.matchMedia()

    rafId = requestAnimationFrame(() => {
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const scroller = findScroller(main)
        scroller.scrollTop = 0

        lenis = new Lenis({ wrapper: scroller, content: scroller, lerp: 0.1, smoothWheel: true })
        lenis.on('scroll', ScrollTrigger.update)
        tick = (time) => lenis.raf(time * 1000)
        gsap.ticker.add(tick)
        gsap.ticker.lagSmoothing(0)

        // Content grows after mount (images, fetched stats): re-measure both.
        resizeObserver = new ResizeObserver(() => {
          lenis.resize()
          ScrollTrigger.refresh()
        })
        ;[...scroller.children].forEach((child) => resizeObserver.observe(child))

        const panels = topLevelPanels(scroller).filter((el) => !isSeen(el))
        gsap.set(panels, { opacity: 0, y: 40 })
        ScrollTrigger.batch(panels, {
          scroller,
          start: 'top 92%',
          once: true,
          onEnter: (batch) =>
            gsap.to(batch, {
              opacity: 1,
              y: 0,
              duration: 0.9,
              ease: 'power3.out',
              stagger: 0.08,
              clearProps: 'transform', // hand hover transforms back to CSS
            }),
        })

        gsap.utils.toArray('[data-parallax]', scroller).forEach((img) => {
          gsap.fromTo(
            img,
            { scale: 1.14, yPercent: -5 },
            {
              scale: 1,
              yPercent: 5,
              ease: 'none',
              scrollTrigger: { trigger: img.parentElement, scroller, start: 'top bottom', end: 'bottom top', scrub: true },
            },
          )
        })

        gsap.utils.toArray('[data-reveal-text]', scroller).forEach((el) => {
          if (isSeen(el)) return
          SplitText.create(el, {
            type: 'lines',
            mask: 'lines',
            autoSplit: true,
            onSplit: (split) =>
              gsap.from(split.lines, {
                yPercent: 110,
                duration: 0.9,
                ease: 'power4.out',
                stagger: 0.08,
                scrollTrigger: { trigger: el, scroller, start: 'top 90%', once: true },
              }),
          })
        })

        ScrollTrigger.refresh()
      })
    })

    return () => {
      alreadySeen.current = null
      cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      if (tick) gsap.ticker.remove(tick)
      lenis?.destroy()
      mm.revert() // reverts tweens, ScrollTriggers and SplitText, restoring the DOM
    }
  }, [mainRef, pageKey, enabled])
}
