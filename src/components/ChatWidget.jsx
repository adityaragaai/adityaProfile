/**
 * Floating "Ask about Aditya" chat, available on every page.
 *
 * The conversation lives in this component's state, so it survives moving between
 * pages but not a reload. Answers come from api/chat.js and are shown as they stream.
 * Visitors can drag the chat anywhere (it remembers where), stop an answer, copy one,
 * start over, and ask by voice where the browser can turn speech into text.
 * In development each answer also shows its token use and estimated cost.
 */
import { memo, useEffect, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  GripHorizontal,
  MessageCircle,
  Mic,
  RotateCcw,
  Square,
  X,
} from 'lucide-react'
import { estimateCost, streamChat } from '@/lib/chat'
import { profile } from '@/data/profile'
import { PAGE_PATHS } from '@/lib/routes'
import { useDraggable } from '@/hooks/useDraggable'
import { useSpeechInput } from '@/hooks/useSpeechInput'

const MAX_QUESTION_CHARS = 500 // same limit as api/chat.js
const SUGGESTIONS = [
  'Which projects use AI?',
  'What does Aditya do at FirstBriq?',
  'Is Aditya open to full-time roles?',
]
const CONNECTION_ERROR = 'Could not reach the assistant. Check your connection and try again.'

// On touch screens, focusing the input would pop the keyboard up over the answer.
const canFocusInput = () => window.matchMedia('(hover: hover)').matches

// What was typed before the mic was pressed, followed by what was said.
const withSpoken = (typed, spoken) =>
  (typed.trim() ? `${typed.trimEnd()} ${spoken.trimStart()}` : spoken).slice(0, MAX_QUESTION_CHARS)

let lastId = 0
const nextId = () => ++lastId

const focusRing = 'outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)]'
const iconButton = `grid size-9 place-items-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${focusRing}`

// Plain text with clickable URLs and email addresses.
function LinkedText({ text }) {
  return text.split(/(https?:\/\/[^\s<>]*[^\s<>.,;:!?)]|[\w.+-]+@[\w-]+\.[\w.-]*\w)/g).map((part, i) => {
    if (i % 2 === 0) return part
    const isUrl = part.startsWith('http')
    return (
      <a
        key={i}
        href={isUrl ? part : `mailto:${part}`}
        {...(isUrl && { target: '_blank', rel: 'noreferrer' })}
        className="text-[var(--accent-blue-soft)] underline underline-offset-2"
      >
        {part}
      </a>
    )
  })
}

// Opens one of the site's own pages the way the sidebar does, so the chat stays open.
function openPage(page) {
  if (window.location.pathname === PAGE_PATHS[page]) return
  window.history.pushState(null, '', PAGE_PATHS[page])
  window.dispatchEvent(new PopStateEvent('popstate')) // App listens for this to switch pages
}

const chipClass = `inline-flex items-center gap-1 rounded-full border border-solid border-[var(--line-15)] px-2.5 py-1 text-xs leading-4 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${focusRing}`

// What the answer was based on: projects open their live site, jobs and degrees open
// the matching page here.
function Sources({ links }) {
  return (
    <ul aria-label="Sources" className="mt-2 flex flex-wrap gap-1.5">
      {links.map((link, i) => (
        <motion.li
          key={link.label}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: i * 0.06 }}
        >
          {link.url ? (
            <a href={link.url} target="_blank" rel="noreferrer" className={chipClass}>
              {link.label}
              <ArrowUpRight className="size-3" aria-hidden />
            </a>
          ) : (
            <button type="button" onClick={() => openPage(link.page)} className={chipClass}>
              {link.label}
              <ArrowRight className="size-3" aria-hidden />
            </button>
          )}
        </motion.li>
      ))}
    </ul>
  )
}

function TypingDots() {
  return (
    <span role="status" aria-label="Looking that up" className="flex h-6 items-center gap-1">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="size-1.5 rounded-full bg-[var(--text-secondary)]"
          animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' }}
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
        {message.content}
      </motion.p>
    )
  }
  const finished = !message.pending && message.content && !message.error
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mr-6 text-sm leading-6 text-[var(--text-primary)]"
    >
      {message.content && (
        <p className="whitespace-pre-wrap break-words">
          <LinkedText text={message.content} />
          {message.pending && (
            <span
              aria-hidden
              className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 rounded-sm bg-[var(--text-secondary)] motion-safe:animate-pulse"
            />
          )}
        </p>
      )}
      {message.pending && !message.content && <TypingDots />}
      {message.links?.length > 0 && <Sources links={message.links} />}
      {message.stopped && <p className="text-xs text-[var(--text-secondary)]">Stopped.</p>}
      {message.error && <p className="text-[var(--accent-red)]">{message.error}</p>}
      {finished && (
        <div className="-ml-1.5 mt-1 flex">
          <CopyButton text={message.content} />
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

export default function ChatWidget() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef(null)
  const launcherRef = useRef(null)
  const logRef = useRef(null)
  const requestRef = useRef(null)
  const typedRef = useRef('') // the draft when the mic was pressed

  const drag = useDraggable()
  const speech = useSpeechInput((spoken) => setDraft(withSpoken(typedRef.current, spoken)))

  useEffect(() => () => requestRef.current?.abort(), [])

  useEffect(() => {
    if (open && canFocusInput()) inputRef.current?.focus()
  }, [open])

  // Follow the answer as it grows.
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, open])

  // When the mic stops on its own, put the cursor back in the box so Enter sends.
  const wasListening = useRef(false)
  useEffect(() => {
    if (wasListening.current && !speech.listening && canFocusInput()) inputRef.current?.focus()
    wasListening.current = speech.listening
  }, [speech.listening])

  function close() {
    speech.cancel()
    setOpen(false)
    // The launcher is only focusable again once the panel is gone.
    requestAnimationFrame(() => launcherRef.current?.focus())
  }

  function toggleListening() {
    if (speech.listening) return speech.stop()
    typedRef.current = draft
    speech.start()
  }

  function startOver() {
    requestRef.current?.abort()
    speech.cancel()
    setMessages([])
    setDraft('')
    if (canFocusInput()) inputRef.current?.focus()
  }

  async function ask(question) {
    const content = question.trim()
    if (!content || busy) return
    speech.cancel()

    // Failed or stopped exchanges stay on screen but are not part of the conversation
    // the model sees.
    const history = messages.filter((m, i) => {
      const answer = m.role === 'user' ? messages[i + 1] : m
      return answer?.content && !answer.error && !answer.stopped
    })
    const request = [...history, { role: 'user', content }].map((m) => ({ role: m.role, content: m.content }))

    const answerId = nextId()
    setMessages([
      ...messages,
      { id: nextId(), role: 'user', content },
      { id: answerId, role: 'assistant', content: '', pending: true },
    ])
    setDraft('')
    setBusy(true)
    // By id, not "the last message": after Start over, this answer is gone and nothing changes.
    const updateAnswer = (change) =>
      setMessages((all) => all.map((m) => (m.id === answerId ? { ...m, ...change(m) } : m)))

    const controller = new AbortController()
    requestRef.current = controller
    let finished = false
    try {
      for await (const event of streamChat(request, controller.signal)) {
        if (event.type === 'text') updateAnswer((m) => ({ content: m.content + event.text }))
        if (event.type === 'error') updateAnswer(() => ({ error: event.message }))
        if (event.type === 'done') {
          updateAnswer(() => ({
            usage: event.usage,
            links: event.links,
            sources: event.sources,
            search: event.search,
            ...(event.declined && { error: `I can't help with that one. For anything else, email ${profile.email}.` }),
          }))
        }
        finished = event.type !== 'text'
      }
      if (!finished) updateAnswer(() => (controller.signal.aborted ? { stopped: true } : { error: CONNECTION_ERROR }))
    } catch {
      updateAnswer(() => (controller.signal.aborted ? { stopped: true } : { error: CONNECTION_ERROR }))
    } finally {
      updateAnswer(() => ({ pending: false }))
      if (requestRef.current === controller) {
        setBusy(false)
        if (canFocusInput()) inputRef.current?.focus()
      }
    }
  }

  function onPanelKeyDown(event) {
    if (event.key !== 'Escape') return
    if (speech.listening) speech.cancel()
    else close()
  }

  const status = speech.listening ? 'Listening… ask your question' : speech.error

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence initial={false}>
        {!open ? (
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
            className={`group fixed z-40 flex w-max touch-none whitespace-nowrap select-none items-center gap-2 rounded-full border border-solid border-[var(--line-15)] bg-[var(--invert-bg)] px-4 py-3 text-sm font-semibold text-[var(--invert-text)] shadow-lg transition-shadow hover:shadow-xl focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-app)] ${focusRing} ${drag.dragging ? 'cursor-grabbing' : 'cursor-pointer'}`}
          >
            <span className="relative grid place-items-center">
              <MessageCircle className="size-4 transition-transform group-hover:-rotate-12" />
              <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[var(--accent-emerald)] ring-2 ring-[var(--invert-bg)]" />
            </span>
            Ask about Aditya
          </motion.button>
        ) : (
          <motion.section
            key="panel"
            role="dialog"
            aria-label="Ask about Aditya"
            data-draggable
            onKeyDown={onPanelKeyDown}
            style={drag.placement}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className={`fixed z-40 flex h-[min(34rem,calc(100%-2rem))] w-[min(24rem,calc(100%-2rem))] flex-col overflow-hidden rounded-2xl border border-solid border-[var(--line-15)] bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-2xl ${drag.dragging ? 'ring-2 ring-[var(--accent-blue-soft)]/40' : ''}`}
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
                <h2 className="text-sm font-semibold leading-5">Ask about Aditya</h2>
                <p className="flex items-center gap-1.5 text-xs leading-4 text-[var(--text-secondary)]">
                  <span className="size-1.5 rounded-full bg-[var(--accent-emerald)]" aria-hidden />
                  Answers from this portfolio
                </p>
              </div>
              <AnimatePresence>
                {messages.length > 0 && (
                  <motion.button
                    key="start-over"
                    type="button"
                    data-no-drag
                    onClick={startOver}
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
                    An AI assistant that answers from this portfolio: projects, experience, skills and availability. It
                    can make mistakes, so check anything important with Aditya.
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
                  </div>
                </>
              ) : (
                messages.map((message) => <Message key={message.id} message={message} />)
              )}
            </div>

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
                    className={`flex items-center gap-2 overflow-hidden pb-2 text-xs leading-4 ${speech.listening ? 'text-[var(--text-secondary)]' : 'text-[var(--accent-red)]'}`}
                  >
                    {speech.listening && (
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
                  placeholder={speech.listening ? 'Listening…' : 'Ask about a project or skill'}
                  className="field-sizing-content max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-solid border-[var(--line-15)] bg-[var(--bg-app)] px-3 py-2 text-base leading-6 text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-secondary)] focus-visible:border-[var(--accent-blue-soft)] sm:text-sm"
                />
                {speech.supported && (
                  <motion.button
                    type="button"
                    onClick={toggleListening}
                    aria-pressed={speech.listening}
                    aria-label={speech.listening ? 'Stop listening' : 'Ask by voice'}
                    title={speech.listening ? 'Stop listening' : 'Ask by voice'}
                    whileTap={{ scale: 0.9 }}
                    className={`relative grid size-10 shrink-0 place-items-center rounded-xl border border-solid transition-colors ${focusRing} ${
                      speech.listening
                        ? 'border-transparent bg-[var(--accent-red)] text-white'
                        : 'border-[var(--line-15)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {speech.listening && (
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
                    onClick={() => requestRef.current?.abort()}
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
          </motion.section>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
