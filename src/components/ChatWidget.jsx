/**
 * Floating chat with AI Aditya, available on every page.
 *
 * The conversation itself lives in ChatProvider, shared with the Talk page. This is the
 * window onto it: visitors can drag it anywhere (it remembers where), type or dictate a
 * question, or switch to voice mode and just talk. They can stop an answer, copy one,
 * or start over. On phones the closed chat is a mic in the middle of the bottom edge:
 * one tap and a full-screen voice conversation starts (VoiceScreen), with no chat window
 * unless the visitor asks for it. In development each answer also shows its token use and estimated cost.
 */
import { memo, useEffect, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import {
  ArrowUp,
  AudioLines,
  Check,
  Copy,
  GripHorizontal,
  Keyboard,
  MessageCircle,
  Mic,
  Minimize2,
  RotateCcw,
  Settings2,
  Square,
  X,
} from 'lucide-react'
import { MAX_QUESTION_CHARS, estimateCost } from '@/lib/chat'
import { LinkedText, Sources } from '@/components/ChatLinks'
import { toRoman } from '@/lib/hindi'
import { profile } from '@/data/profile'
import VoiceScreen from '@/components/VoiceScreen'
import { useChat } from '@/hooks/useChat'
import { useDraggable } from '@/hooks/useDraggable'
import { useMediaQuery } from '@/hooks/useMediaQuery'

const SUGGESTIONS = ['Which of your projects use AI?', 'What do you do at FirstBriq?', 'Are you open to full-time roles?']

// On touch screens, focusing the input would pop the keyboard up over the answer.
const canFocusInput = () => window.matchMedia('(hover: hover)').matches

const focusRing = 'outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)]'
const iconButton = `grid size-9 place-items-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${focusRing}`

function TypingDots() {
  return (
    <span className="flex h-6 items-center gap-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="size-1.5 rounded-full bg-current"
          animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' }}
        />
      ))}
    </span>
  )
}

function SoundBars() {
  return (
    <span className="flex h-5 items-center gap-0.5" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <motion.span
          key={i}
          className="w-1 rounded-full bg-current"
          animate={{ height: ['30%', '100%', '30%'] }}
          transition={{ duration: 0.8, repeat: Infinity, delay: i * 0.12, ease: 'easeInOut' }}
        />
      ))}
    </span>
  )
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      // Clipboard blocked: nothing to show, the text can still be selected by hand.
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? 'Copied' : 'Copy answer'}
      title={copied ? 'Copied' : 'Copy answer'}
      className={`grid size-7 place-items-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${focusRing}`}
    >
      {copied ? <Check className="size-3.5 text-[var(--accent-emerald)]" /> : <Copy className="size-3.5" />}
    </button>
  )
}

// Memoised so dragging the panel or typing doesn't re-render every past message.
const Message = memo(function Message({ message }) {
  if (message.role === 'user') {
    return (
      <motion.p
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.2 }}
        className="ml-10 self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-[var(--invert-bg)] px-3.5 py-2 text-sm leading-5 text-[var(--invert-text)]"
      >
        {message.voice && <Mic className="mr-1.5 inline size-3 -translate-y-px opacity-60" aria-label="Asked by voice" />}
        {message.voice ? toRoman(message.content) : message.content}
      </motion.p>
    )
  }
  const finished = !message.pending && message.content && !message.error
  // Spoken Hindi answers are written in Devanagari for the voice, shown in English letters.
  const text = message.romanize ? toRoman(message.content) : message.content
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mr-6 text-sm leading-6 text-[var(--text-primary)]"
    >
      {message.content && (
        <p className="whitespace-pre-wrap break-words">
          <LinkedText text={text} />
          {message.pending && (
            <span
              aria-hidden
              className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 rounded-sm bg-[var(--text-secondary)] motion-safe:animate-pulse"
            />
          )}
        </p>
      )}
      {message.pending && !message.content && (
        <span role="status" aria-label="Looking that up" className="text-[var(--text-secondary)]">
          <TypingDots />
        </span>
      )}
      {message.links?.length > 0 && <Sources links={message.links} />}
      {message.stopped && <p className="text-xs text-[var(--text-secondary)]">Stopped.</p>}
      {message.error && <p className="text-[var(--accent-red)]">{message.error}</p>}
      {finished && (
        <div className="-ml-1.5 mt-1 flex">
          <CopyButton text={text} />
        </div>
      )}
      {import.meta.env.DEV && message.usage && (
        <p className="mt-1 font-mono text-[11px] text-[var(--text-secondary)]">
          in {message.usage.input} · cached {message.usage.cached} · out {message.usage.output} · $
          {estimateCost(message.usage).toFixed(4)} on the paid tier
          {message.sources && (
            <span className="block">
              {message.search} search: {message.sources.map((s) => s.id).join(', ')}
            </span>
          )}
        </p>
      )}
    </motion.div>
  )
})

const VOICE_PHASES = {
  listening: {
    label: 'Listening…',
    hint: 'Ask your question, then pause.',
    action: 'Send now',
    look: 'bg-[var(--accent-red)] text-white',
  },
  thinking: {
    label: 'Thinking…',
    hint: 'Tap to interrupt and ask something else.',
    action: 'Interrupt and ask again',
    look: 'bg-[var(--invert-bg)] text-[var(--invert-text)]',
  },
  speaking: {
    label: 'Speaking…',
    hint: 'Tap to interrupt and ask something else.',
    action: 'Interrupt and ask again',
    look: 'bg-[var(--accent-emerald)] text-white',
  },
  idle: { label: 'Tap to talk', hint: 'Voice mode is on.', action: 'Talk', look: 'bg-[var(--invert-bg)] text-[var(--invert-text)]' },
}

// Voice mode's controls: one big button that listens, sends, or interrupts, and a
// choice of voice for the answers.
function VoiceBar({ voice, transcript, error }) {
  const { phase, tap: onTap, end: onEnd } = voice
  const [choosing, setChoosing] = useState(false)
  const { label, hint, action, look } = VOICE_PHASES[phase]
  const detail = phase === 'listening' && transcript ? `“${transcript}”` : phase === 'idle' && error ? error : hint
  return (
    <div className="border-t border-solid border-[var(--line-10)]">
      <AnimatePresence>
        {choosing && (
          <motion.label
            key="voices"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="flex items-center gap-2 overflow-hidden px-3 pt-3 text-xs leading-4 text-[var(--text-secondary)]"
          >
            My voice
            <select
              value={voice.voiceName}
              onChange={(e) => voice.chooseVoice(e.target.value)}
              className={`min-w-0 flex-1 rounded-lg border border-solid border-[var(--line-15)] bg-[var(--bg-app)] px-2 py-1.5 text-sm leading-5 text-[var(--text-primary)] ${focusRing}`}
            >
              {voice.voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} · {v.lang.replace('_', '-')}
                </option>
              ))}
            </select>
          </motion.label>
        )}
      </AnimatePresence>
      <div className="flex items-center gap-3 p-3">
        <motion.button
          type="button"
          onClick={onTap}
          aria-label={action}
          title={action}
          whileTap={{ scale: 0.9 }}
          className={`relative grid size-12 shrink-0 place-items-center rounded-full shadow-md transition-colors ${look} ${focusRing}`}
        >
          {phase === 'listening' && (
            <span aria-hidden className="absolute inset-0 rounded-full bg-[var(--accent-red)] opacity-40 motion-safe:animate-ping" />
          )}
          {phase === 'thinking' ? <TypingDots /> : phase === 'speaking' ? <SoundBars /> : <Mic className="relative size-5" />}
        </motion.button>
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="text-sm font-semibold leading-5">{label}</p>
          <p
            className={`line-clamp-2 text-xs leading-4 ${phase === 'idle' && error ? 'text-[var(--accent-red)]' : 'text-[var(--text-secondary)]'}`}
          >
            {detail}
          </p>
        </div>
        {voice.voices.length > 1 && (
          <button
            type="button"
            onClick={() => setChoosing((c) => !c)}
            aria-expanded={choosing}
            aria-label="Choose my voice"
            title="Choose my voice"
            className={`${iconButton} ${choosing ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]' : ''}`}
          >
            <Settings2 className="size-4" />
          </button>
        )}
        <button type="button" onClick={onEnd} aria-label="Type instead" title="Type instead" className={iconButton}>
          <Keyboard className="size-4" />
        </button>
      </div>
    </div>
  )
}

// Phones: the closed chat is a glowing mic in the middle of the bottom edge, so talking
// to AI Aditya is one tap away. Typing is the small button beside it.
// The glowing ring around the phone's mic buttons.
const GLOW =
  'absolute rounded-full bg-[conic-gradient(var(--accent-blue-soft),var(--accent-violet),var(--accent-emerald),var(--accent-blue-soft))] opacity-90 motion-safe:animate-[spin_4s_linear_infinite]'

// Phones: a big mic in the middle at first. Shrinking it leaves a small "AI Aditya"
// pill in the bottom-left corner that covers less of the page and does the same thing.
function PhoneDock({ canTalk, onTalk, onType, small, onShrink, focusPill }) {
  const pillRef = useRef(null)

  // Focus follows the visitor's tap on "Make this smaller", not a page load.
  useEffect(() => {
    if (small && focusPill) pillRef.current?.focus()
  }, [small, focusPill])

  const bottom = { bottom: 'calc(1rem + env(safe-area-inset-bottom))' }
  const label = canTalk ? 'Talk to AI Aditya' : 'Chat with AI Aditya'

  if (small) {
    return (
      <motion.button
        ref={pillRef}
        type="button"
        onClick={canTalk ? onTalk : onType}
        aria-label={label}
        initial={{ opacity: 0, x: -24, scale: 0.8 }}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        exit={{ opacity: 0, x: -24, scale: 0.8 }}
        whileTap={{ scale: 0.94 }}
        style={bottom}
        className={`fixed left-4 z-40 flex h-11 items-center gap-2 rounded-full border border-solid border-[var(--line-15)] bg-[var(--invert-bg)] py-1 pl-1 pr-4 text-sm font-semibold text-[var(--invert-text)] shadow-lg ${focusRing}`}
      >
        <span className="relative grid size-9 place-items-center">
          <span aria-hidden className={`-inset-0.5 blur-[3px] ${GLOW}`} />
          <span className="relative grid size-full place-items-center rounded-full bg-[var(--invert-bg)]">
            {canTalk ? <Mic className="size-4" /> : <MessageCircle className="size-4" />}
          </span>
        </span>
        AI Aditya
      </motion.button>
    )
  }

  const sideButton = `pointer-events-auto grid size-10 place-items-center rounded-full border border-solid border-[var(--line-15)] bg-[var(--bg-panel)] text-[var(--text-secondary)] shadow-lg ${focusRing}`
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24 }}
      className="pointer-events-none fixed inset-x-0 z-40 flex flex-col items-center gap-2"
      style={bottom}
    >
      <p className="rounded-full border border-solid border-[var(--line-15)] bg-[var(--bg-panel)] px-3 py-1 text-xs font-medium leading-4 text-[var(--text-primary)] shadow-lg">
        {canTalk ? 'Tap to talk to AI Aditya' : 'Chat with AI Aditya'}
      </p>
      {/* Equal columns either side keep the mic exactly in the middle. */}
      <div className="grid grid-cols-[2.5rem_auto_2.5rem] items-center gap-4">
        <button
          type="button"
          onClick={onShrink}
          aria-label="Make this smaller"
          title="Make this smaller"
          className={sideButton}
        >
          <Minimize2 className="size-4" />
        </button>
        <motion.button
          type="button"
          onClick={canTalk ? onTalk : onType}
          aria-label={label}
          whileTap={{ scale: 0.92 }}
          className={`pointer-events-auto relative grid size-16 place-items-center rounded-full ${focusRing}`}
        >
          <span aria-hidden className={`-inset-1 blur-[4px] ${GLOW}`} />
          <span className="relative grid size-full place-items-center rounded-full bg-[var(--invert-bg)] text-[var(--invert-text)] shadow-xl">
            {canTalk ? <Mic className="size-7" /> : <MessageCircle className="size-7" />}
          </span>
        </motion.button>
        {canTalk ? (
          <button type="button" onClick={onType} aria-label="Chat by typing" className={sideButton}>
            <Keyboard className="size-4" />
          </button>
        ) : (
          <span />
        )}
      </div>
    </motion.div>
  )
}

// Whether the phone dock was shrunk, remembered until the tab closes: each new visit
// starts with the big mic in the middle again.
const DOCK_KEY = 'chat-dock-small'
const dockWasShrunk = () => {
  try {
    return sessionStorage.getItem(DOCK_KEY) === '1'
  } catch {
    return false
  }
}

export default function ChatWidget() {
  const chat = useChat()
  const { messages, draft, setDraft, busy, ask, voice, dictation } = chat
  const [open, setOpen] = useState(false)
  const [voiceScreen, setVoiceScreen] = useState(false) // phones: the full-screen voice view
  const [dockSmall, setDockSmall] = useState(dockWasShrunk) // phones: mic shrunk to a corner pill
  const [justShrunk, setJustShrunk] = useState(false)
  const inputRef = useRef(null)
  const launcherRef = useRef(null)
  const logRef = useRef(null)
  const panelRef = useRef(null)
  const drag = useDraggable()
  const isPhone = useMediaQuery('(max-width: 639px)')
  const { available } = chat // false while the Gemini quota is used up

  const focusInput = () => canFocusInput() && inputRef.current?.focus()

  useEffect(() => {
    if (open) focusInput()
  }, [open])

  // Follow the answer as it grows.
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, open])

  // When an answer ends or the mic stops, put the cursor back in the box so Enter sends.
  useEffect(() => {
    if (!busy && !chat.listening) focusInput()
  }, [busy, chat.listening])

  // Start talking. On a phone that means the full-screen voice view instead of the chat
  // window; on a laptop, voice mode inside the chat window.
  function talk() {
    voice.start()
    if (isPhone) {
      setOpen(false)
      setVoiceScreen(true)
    } else setOpen(true)
  }

  function shrinkDock() {
    setDockSmall(true)
    setJustShrunk(true)
    try {
      sessionStorage.setItem(DOCK_KEY, '1')
    } catch {
      // private mode: it stays small until the page closes
    }
  }

  // From the voice view to the chat window: same conversation, and it keeps talking.
  function showChat() {
    setVoiceScreen(false)
    setOpen(true)
  }

  function endVoiceScreen() {
    voice.end()
    setVoiceScreen(false)
  }

  // Leaving voice mode removes the button that was pressed: keep focus in the chat so
  // Escape and Tab still work.
  function typeInstead() {
    voice.end()
    requestAnimationFrame(() => (canFocusInput() ? inputRef : panelRef).current?.focus())
  }

  function close() {
    voice.end()
    setOpen(false)
    setVoiceScreen(false) // the chat may be showing because the voice view had to close
    // The launcher is only focusable again once the panel is gone.
    requestAnimationFrame(() => launcherRef.current?.focus())
  }

  // Quota used up: stop listening, but let it finish saying so.
  useEffect(() => {
    if (!available && voice.on && !busy && voice.phase !== 'speaking') voice.end()
  }, [available, voice, busy])
  // Then a visitor on the full-screen voice view sees the chat window, where the notice
  // explains it.
  const showVoiceScreen = voiceScreen && (available || voice.on)
  const panelOpen = open || (voiceScreen && !showVoiceScreen)

  function onPanelKeyDown(event) {
    if (event.key === 'Escape' && !chat.hush()) close()
  }

  const left = chat.remaining
  const status = chat.listening
    ? 'Listening… ask your question'
    : chat.speechError || (left > 0 && left <= 3 ? `${left} question${left === 1 ? '' : 's'} left for now` : '')
  const backAt = chat.backAt
    ? new Date(chat.backAt).toLocaleString([], {
        hour: 'numeric',
        minute: '2-digit',
        ...(new Date(chat.backAt).toDateString() !== new Date().toDateString() && { weekday: 'short' }),
      })
    : ''

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence initial={false}>
        {showVoiceScreen ? (
          <VoiceScreen
            key="voice"
            voice={voice}
            transcript={draft}
            error={chat.speechError}
            answer={messages.findLast((m) => m.role === 'assistant')}
            onShowChat={showChat}
            onClose={endVoiceScreen}
          />
        ) : !panelOpen && !available ? null : !panelOpen && isPhone ? (
          <PhoneDock
            key={dockSmall ? 'pill' : 'dock'}
            small={dockSmall}
            canTalk={voice.supported}
            onTalk={talk}
            onType={() => setOpen(true)}
            onShrink={shrinkDock}
            focusPill={justShrunk}
          />
        ) : !panelOpen ? (
          <motion.button
            key="launcher"
            ref={launcherRef}
            type="button"
            data-draggable
            {...drag.handleProps}
            onKeyDown={drag.onKeyDown}
            onClick={() => !drag.wasJustDragged() && setOpen(true)}
            onDoubleClick={drag.reset}
            title="Drag to move · arrow keys move it too"
            style={drag.placement}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            whileTap={{ scale: 0.95 }}
            className={`group fixed z-40 flex w-max touch-none select-none items-center gap-2 whitespace-nowrap rounded-full border border-solid border-[var(--line-15)] bg-[var(--invert-bg)] px-4 py-3 text-sm font-semibold text-[var(--invert-text)] shadow-lg transition-shadow hover:shadow-xl focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-app)] ${focusRing} ${drag.dragging ? 'cursor-grabbing' : 'cursor-pointer'}`}
          >
            <span className="relative grid place-items-center">
              <MessageCircle className="size-4 transition-transform group-hover:-rotate-12" />
              <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[var(--accent-emerald)] ring-2 ring-[var(--invert-bg)]" />
            </span>
            Ask AI Aditya
          </motion.button>
        ) : (
          <motion.section
            key="panel"
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-label="Chat with AI Aditya"
            data-draggable
            onKeyDown={onPanelKeyDown}
            style={drag.placement}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className={`fixed z-40 flex h-[min(34rem,calc(100%-2rem))] outline-none w-[min(24rem,calc(100%-2rem))] flex-col overflow-hidden rounded-2xl border border-solid border-[var(--line-15)] bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-2xl ${drag.dragging ? 'ring-2 ring-[var(--accent-blue-soft)]/40' : ''}`}
          >
            <header
              {...drag.handleProps}
              onDoubleClick={(event) => !event.target.closest('[data-no-drag]') && drag.reset()}
              className={`flex touch-none select-none items-center gap-1 border-b border-solid border-[var(--line-10)] py-2 pl-1.5 pr-2 ${drag.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
            >
              <button
                type="button"
                onKeyDown={drag.onKeyDown}
                aria-label="Move chat. Use the arrow keys, or drag."
                title="Drag to move · double-click to put it back"
                className={`grid size-8 place-items-center rounded-lg text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)] ${focusRing}`}
              >
                <GripHorizontal className="size-4" />
              </button>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold leading-5">AI Aditya</h2>
                <p className="flex items-center gap-1.5 text-xs leading-4 text-[var(--text-secondary)]">
                  <span
                    className={`size-1.5 rounded-full ${available ? 'bg-[var(--accent-emerald)]' : 'bg-[var(--accent-amber)]'}`}
                    aria-hidden
                  />
                  {available ? 'AI version · answers from my portfolio' : 'Taking a break · back by itself'}
                </p>
              </div>
              {voice.supported && available && (
                <button
                  type="button"
                  data-no-drag
                  onClick={voice.on ? voice.end : talk}
                  aria-pressed={voice.on}
                  aria-label="Voice mode"
                  title={voice.on ? 'Turn voice mode off' : 'Voice mode: talk instead of typing'}
                  className={`${iconButton} ${voice.on ? 'bg-[var(--bg-elevated)] text-[var(--accent-emerald)]' : ''}`}
                >
                  <AudioLines className="size-4" />
                </button>
              )}
              <AnimatePresence>
                {messages.length > 0 && (
                  <motion.button
                    key="start-over"
                    type="button"
                    data-no-drag
                    onClick={() => {
                      chat.startOver()
                      focusInput()
                    }}
                    aria-label="Start a new chat"
                    title="Start a new chat"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className={iconButton}
                  >
                    <RotateCcw className="size-4" />
                  </motion.button>
                )}
              </AnimatePresence>
              <button type="button" data-no-drag onClick={close} aria-label="Close chat" className={iconButton}>
                <X className="size-4" />
              </button>
            </header>

            <div
              ref={logRef}
              role="log"
              aria-busy={busy}
              data-lenis-prevent
              className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4"
            >
              {messages.length === 0 ? (
                <>
                  <motion.p
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-sm leading-6 text-[var(--text-secondary)]"
                  >
                    Hi, I&apos;m an AI version of Aditya. Ask me about my projects, experience, skills or availability. I
                    can make mistakes, so check anything important with me by email.
                  </motion.p>
                  <div className="flex flex-col items-start gap-2">
                    {SUGGESTIONS.map((question, i) => (
                      <motion.button
                        key={question}
                        type="button"
                        onClick={() => ask(question)}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.08 + i * 0.07 }}
                        whileHover={{ x: 4 }}
                        whileTap={{ scale: 0.97 }}
                        className={`rounded-xl border border-solid border-[var(--line-15)] px-3 py-2 text-left text-sm leading-5 transition-colors hover:bg-[var(--bg-elevated)] ${focusRing}`}
                      >
                        {question}
                      </motion.button>
                    ))}
                    {voice.supported && !voice.on && (
                      <motion.button
                        type="button"
                        onClick={talk}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.08 + SUGGESTIONS.length * 0.07 }}
                        whileHover={{ x: 4 }}
                        whileTap={{ scale: 0.97 }}
                        className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium leading-5 text-[var(--accent-emerald)] transition-colors hover:bg-[var(--bg-elevated)] ${focusRing}`}
                      >
                        <AudioLines className="size-4" aria-hidden />
                        Or just talk to me
                      </motion.button>
                    )}
                  </div>
                </>
              ) : (
                messages.map((message) => <Message key={message.id} message={message} />)
              )}
            </div>

            {voice.on ? (
              <VoiceBar voice={{ ...voice, end: typeInstead }} transcript={draft} error={chat.speechError} />
            ) : !available ? (
              <p role="status" className="border-t border-solid border-[var(--line-10)] p-3 text-xs leading-5 text-[var(--text-secondary)]">
                I'm taking a break: my free AI limit is used up for now. I'll be back by myself
                {backAt ? ` around ${backAt}` : ' soon'}. Meanwhile, email me at{' '}
                <a href={`mailto:${profile.email}`} className="font-medium text-[var(--text-primary)] underline underline-offset-2">
                  {profile.email}
                </a>
                .
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  ask(draft)
                }}
                className="border-t border-solid border-[var(--line-10)] p-3"
              >
                <AnimatePresence>
                  {status && (
                    <motion.p
                      key="status"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className={`flex items-center gap-2 overflow-hidden pb-2 text-xs leading-4 ${chat.speechError && !chat.listening ? 'text-[var(--accent-red)]' : 'text-[var(--text-secondary)]'}`}
                    >
                      {chat.listening && (
                        <span className="relative flex size-2">
                          <span className="absolute inline-flex size-full rounded-full bg-[var(--accent-red)] opacity-75 motion-safe:animate-ping" />
                          <span className="relative inline-flex size-2 rounded-full bg-[var(--accent-red)]" />
                        </span>
                      )}
                      {status}
                    </motion.p>
                  )}
                </AnimatePresence>
                {/* Kept outside the animated line above so screen readers always find it. */}
                <span className="sr-only" aria-live="polite">
                  {status}
                </span>

                <div className="flex items-end gap-2">
                  <textarea
                    ref={inputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      // isComposing: Enter is confirming a word in an input method, not sending.
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        ask(draft)
                      }
                    }}
                    rows={1}
                    maxLength={MAX_QUESTION_CHARS}
                    aria-label="Your question"
                    placeholder={chat.listening ? 'Listening…' : 'Ask me about a project or skill'}
                    className="field-sizing-content max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-solid border-[var(--line-15)] bg-[var(--bg-app)] px-3 py-2 text-base leading-6 text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-secondary)] focus-visible:border-[var(--accent-blue-soft)] sm:text-sm"
                  />
                  {dictation.supported && (
                    <motion.button
                      type="button"
                      onClick={dictation.toggle}
                      aria-pressed={chat.listening}
                      aria-label={chat.listening ? 'Stop listening' : 'Ask by voice'}
                      title={chat.listening ? 'Stop listening' : 'Ask by voice'}
                      whileTap={{ scale: 0.9 }}
                      className={`relative grid size-10 shrink-0 place-items-center rounded-xl border border-solid transition-colors ${focusRing} ${
                        chat.listening
                          ? 'border-transparent bg-[var(--accent-red)] text-white'
                          : 'border-[var(--line-15)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {chat.listening && (
                        <span
                          aria-hidden
                          className="absolute inset-0 rounded-xl bg-[var(--accent-red)] opacity-40 motion-safe:animate-ping"
                        />
                      )}
                      <Mic className="relative size-4" />
                    </motion.button>
                  )}
                  {busy ? (
                    <motion.button
                      key="stop"
                      type="button"
                      onClick={chat.stop}
                      aria-label="Stop the answer"
                      title="Stop the answer"
                      initial={{ scale: 0.8 }}
                      animate={{ scale: 1 }}
                      whileTap={{ scale: 0.9 }}
                      className={`grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--invert-bg)] text-[var(--invert-text)] ${focusRing}`}
                    >
                      <Square className="size-3.5 fill-current" />
                    </motion.button>
                  ) : (
                    <motion.button
                      key="send"
                      type="submit"
                      disabled={!draft.trim()}
                      aria-label="Send question"
                      initial={{ scale: 0.8 }}
                      animate={{ scale: 1 }}
                      whileTap={{ scale: 0.9 }}
                      className={`grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--invert-bg)] text-[var(--invert-text)] transition-opacity disabled:opacity-40 ${focusRing}`}
                    >
                      <ArrowUp className="size-4" />
                    </motion.button>
                  )}
                </div>
              </form>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
