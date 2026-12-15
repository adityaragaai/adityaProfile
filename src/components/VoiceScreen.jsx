/**
 * Full-screen voice conversation for phones, in the spirit of ChatGPT's voice mode: no
 * chat window, just a glowing orb that breathes while it waits, pulses while it listens,
 * swirls while it thinks and moves while it talks. What it says shows as a subtitle, and
 * the links it mentions ("the link is on screen") sit underneath. The full chat is one
 * tap away and holds the same conversation.
 */
import { useEffect, useRef } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { MessageSquareText, X } from 'lucide-react'
import { Sources } from '@/components/ChatLinks'
import { toRoman } from '@/lib/hindi'

const focusRing = 'outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)]'

const PHASES = {
  listening: { label: 'Listening', action: 'Send now' },
  thinking: { label: 'Thinking', action: 'Interrupt and ask again' },
  speaking: { label: 'Speaking', action: 'Interrupt and ask again' },
  idle: { label: 'Tap the circle to talk', action: 'Talk' },
}

// How the orb moves in each phase.
const ORB = {
  idle: { scale: [1, 1.03, 1], transition: { duration: 4, repeat: Infinity, ease: 'easeInOut' } },
  listening: { scale: [1, 1.08, 1], transition: { duration: 1.1, repeat: Infinity, ease: 'easeInOut' } },
  thinking: { scale: [0.9, 0.94, 0.9], transition: { duration: 1.4, repeat: Infinity, ease: 'easeInOut' } },
  speaking: { scale: [1, 1.1, 0.98, 1.06, 1], transition: { duration: 1.3, repeat: Infinity, ease: 'easeInOut' } },
}
const SPIN_SECONDS = { idle: 14, listening: 6, thinking: 1.6, speaking: 4 }

function Orb({ phase, heard, onTap, label }) {
  return (
    <motion.button
      type="button"
      onClick={onTap}
      aria-label={label}
      whileTap={{ scale: 0.94 }}
      className={`relative grid size-[min(64vw,16rem)] place-items-center rounded-full ${focusRing}`}
    >
      {/* Soft glow behind the orb. */}
      <motion.span
        aria-hidden
        className="absolute inset-0 rounded-full bg-[conic-gradient(var(--accent-blue-soft),var(--accent-violet),var(--accent-emerald),var(--accent-blue-soft))] opacity-60 blur-2xl"
        animate={{ rotate: 360 }}
        transition={{ duration: SPIN_SECONDS[phase], repeat: Infinity, ease: 'linear' }}
      />
      <motion.span aria-hidden className="relative size-full" animate={ORB[phase]}>
        {/* The colours swirl; how fast says what it's doing. */}
        <motion.span
          className="absolute inset-0 rounded-full bg-[conic-gradient(from_90deg,var(--accent-blue-soft),var(--accent-violet),var(--accent-emerald),var(--accent-blue-soft))]"
          animate={{ rotate: 360 }}
          transition={{ duration: SPIN_SECONDS[phase], repeat: Infinity, ease: 'linear' }}
        />
        <span className="absolute inset-[6%] rounded-full bg-[radial-gradient(circle_at_35%_30%,rgba(255,255,255,0.55),transparent_55%)] mix-blend-overlay" />
        {/* A ripple each time it hears another word. */}
        {phase === 'listening' && (
          <motion.span
            key={heard}
            className="absolute inset-0 rounded-full border-2 border-solid border-white/60"
            initial={{ scale: 1, opacity: 0.8 }}
            animate={{ scale: 1.25, opacity: 0 }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
          />
        )}
      </motion.span>
    </motion.button>
  )
}

export default function VoiceScreen({ voice, transcript, error, answer, onShowChat, onClose }) {
  const closeRef = useRef(null)
  const { phase } = voice
  const { label, action } = PHASES[phase]

  // Focus stays inside while it is open, and the page behind doesn't scroll.
  useEffect(() => {
    closeRef.current?.focus()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [])

  // The line under the orb: what it heard, what it is saying, or what went wrong.
  const caption =
    phase === 'listening'
      ? transcript
      : phase === 'speaking'
        ? toRoman(voice.caption) // Hindi is spoken from Devanagari but shown in English letters
        : phase === 'idle'
          ? error || answer?.error || ''
          : ''
  // The last answer's links stay until the next question, so there is time to tap them.
  const links = answer?.pending ? [] : (answer?.links ?? [])

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Talking with AI Aditya"
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex flex-col items-center bg-[var(--bg-app)] px-6 text-[var(--text-primary)]"
        style={{ paddingTop: 'calc(1.5rem + env(safe-area-inset-top))', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
      >
        <header className="text-center">
          <p className="text-base font-semibold leading-6">AI Aditya</p>
          <p className="text-xs leading-4 text-[var(--text-secondary)]">An AI version of me · answers from my portfolio</p>
        </header>

        <div className="flex w-full flex-1 flex-col items-center justify-center gap-8">
          <Orb phase={phase} heard={transcript.length} onTap={voice.on ? voice.tap : voice.start} label={action} />
          <div className="flex min-h-28 w-full max-w-sm flex-col items-center gap-3 text-center" aria-live="polite">
            <p className="text-sm font-medium uppercase leading-5 tracking-widest text-[var(--text-secondary)]">
              {label}
              {phase !== 'idle' && <span className="motion-safe:animate-pulse">…</span>}
            </p>
            <AnimatePresence mode="wait">
              {caption && (
                <motion.p
                  key={caption}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  className={`line-clamp-4 text-lg leading-7 ${phase === 'idle' && (error || answer?.error) ? 'text-[var(--accent-red)]' : ''}`}
                >
                  {caption}
                </motion.p>
              )}
            </AnimatePresence>
            {links.length > 0 && <Sources links={links} />}
          </div>
        </div>

        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={onShowChat}
            className={`flex h-12 items-center gap-2 rounded-full border border-solid border-[var(--line-15)] bg-[var(--bg-panel)] px-5 text-sm font-medium ${focusRing}`}
          >
            <MessageSquareText className="size-4" aria-hidden />
            Show chat
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="End the conversation"
            className={`grid size-12 place-items-center rounded-full bg-[var(--accent-red)] text-white shadow-lg ${focusRing}`}
          >
            <X className="size-5" />
          </button>
        </div>
      </motion.div>
    </MotionConfig>
  )
}
