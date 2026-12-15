/**
 * Floating "Ask about Aditya" chat, available on every page.
 *
 * The conversation lives in this component's state, so it survives moving between
 * pages but not a reload. Answers come from api/chat.js and are shown as they stream.
 * In development each answer also shows its token use and estimated cost.
 */
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, ArrowUpRight, MessageCircle, X } from 'lucide-react'
import { estimateCost, streamChat } from '@/lib/chat'
import { profile } from '@/data/profile'
import { PAGE_PATHS } from '@/lib/routes'

const MAX_QUESTION_CHARS = 500 // same limit as api/chat.js
const SUGGESTIONS = [
  'Which projects use AI?',
  'What does Aditya do at FirstBriq?',
  'Is Aditya open to full-time roles?',
]
const CONNECTION_ERROR = 'Could not reach the assistant. Check your connection and try again.'

// On touch screens, focusing the input would pop the keyboard up over the answer.
const canFocusInput = () => window.matchMedia('(hover: hover)').matches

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

const chipClass =
  'inline-flex items-center gap-1 rounded-full border border-solid border-[var(--line-15)] px-2.5 py-1 text-xs leading-4 text-[var(--text-secondary)] outline-none transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)]'

// What the answer was based on: projects open their live site, jobs and degrees open
// the matching page here.
function Sources({ links }) {
  return (
    <ul aria-label="Sources" className="mt-2 flex flex-wrap gap-1.5">
      {links.map((link) => (
        <li key={link.label}>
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
        </li>
      ))}
    </ul>
  )
}

function Message({ message }) {
  if (message.role === 'user') {
    return (
      <p className="ml-10 self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-[var(--invert-bg)] px-3.5 py-2 text-sm leading-5 text-[var(--invert-text)]">
        {message.content}
      </p>
    )
  }
  return (
    <div className="mr-6 text-sm leading-6 text-[var(--text-primary)]">
      {message.content && (
        <p className="whitespace-pre-wrap break-words">
          <LinkedText text={message.content} />
        </p>
      )}
      {message.pending && !message.content && <p className="animate-pulse text-[var(--text-secondary)]">Looking that up…</p>}
      {message.links?.length > 0 && <Sources links={message.links} />}
      {message.error && <p className="text-[var(--accent-red)]">{message.error}</p>}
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
    </div>
  )
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef(null)
  const launcherRef = useRef(null)
  const logRef = useRef(null)
  const requestRef = useRef(null)

  useEffect(() => () => requestRef.current?.abort(), [])

  useEffect(() => {
    if (open && canFocusInput()) inputRef.current?.focus()
  }, [open])

  // Follow the answer as it grows.
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [messages, open])

  function close() {
    setOpen(false)
    // The launcher is only focusable again once the panel is gone.
    requestAnimationFrame(() => launcherRef.current?.focus())
  }

  async function ask(question) {
    const content = question.trim()
    if (!content || busy) return

    // Failed exchanges stay on screen but are not part of the conversation the model sees.
    const history = messages.filter((m, i) => {
      const answer = m.role === 'user' ? messages[i + 1] : m
      return answer?.content && !answer.error
    })
    const request = [...history, { role: 'user', content }].map((m) => ({ role: m.role, content: m.content }))

    setMessages([...messages, { role: 'user', content }, { role: 'assistant', content: '', pending: true }])
    setDraft('')
    setBusy(true)
    const updateAnswer = (change) => setMessages((all) => [...all.slice(0, -1), { ...all.at(-1), ...change(all.at(-1)) }])

    requestRef.current = new AbortController()
    let finished = false
    try {
      for await (const event of streamChat(request, requestRef.current.signal)) {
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
      if (!finished) updateAnswer(() => ({ error: CONNECTION_ERROR }))
    } catch {
      updateAnswer(() => ({ error: CONNECTION_ERROR }))
    } finally {
      updateAnswer(() => ({ pending: false }))
      setBusy(false)
      if (canFocusInput()) inputRef.current?.focus()
    }
  }

  if (!open) {
    return (
      <button
        ref={launcherRef}
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-10 flex items-center gap-2 rounded-full border border-solid border-[var(--line-15)] bg-[var(--invert-bg)] px-4 py-3 text-sm font-semibold text-[var(--invert-text)] shadow-lg outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-app)] md:bottom-6 md:right-6"
      >
        <MessageCircle className="size-4" />
        Ask about Aditya
      </button>
    )
  }

  return (
    <section
      role="dialog"
      aria-label="Ask about Aditya"
      onKeyDown={(e) => e.key === 'Escape' && close()}
      className="fixed inset-x-3 bottom-3 z-40 flex h-[min(34rem,calc(100dvh-1.5rem))] flex-col overflow-hidden rounded-2xl border border-solid border-[var(--line-15)] bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[24rem]"
    >
      <header className="flex items-center justify-between gap-3 border-b border-solid border-[var(--line-10)] py-2.5 pl-4 pr-2">
        <h2 className="text-sm font-semibold leading-5">Ask about Aditya</h2>
        <button
          type="button"
          onClick={close}
          aria-label="Close chat"
          className="grid size-9 place-items-center rounded-lg text-[var(--text-secondary)] outline-none transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)]"
        >
          <X className="size-4" />
        </button>
      </header>

      <div ref={logRef} role="log" aria-busy={busy} className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
        {messages.length === 0 ? (
          <>
            <p className="text-sm leading-6 text-[var(--text-secondary)]">
              An AI assistant that answers from this portfolio: projects, experience, skills and availability. It can make
              mistakes, so check anything important with Aditya.
            </p>
            <div className="flex flex-col items-start gap-2">
              {SUGGESTIONS.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => ask(question)}
                  className="rounded-xl border border-solid border-[var(--line-15)] px-3 py-2 text-left text-sm leading-5 outline-none transition-colors hover:bg-[var(--bg-elevated)] focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)]"
                >
                  {question}
                </button>
              ))}
            </div>
          </>
        ) : (
          messages.map((message, i) => <Message key={i} message={message} />)
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          ask(draft)
        }}
        className="flex items-end gap-2 border-t border-solid border-[var(--line-10)] p-3"
      >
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
          placeholder="Ask about a project or skill"
          className="field-sizing-content max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-solid border-[var(--line-15)] bg-[var(--bg-app)] px-3 py-2 text-base leading-6 text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)] focus-visible:border-[var(--accent-blue-soft)] sm:text-sm"
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          aria-label="Send question"
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--invert-bg)] text-[var(--invert-text)] outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)] disabled:opacity-40"
        >
          <ArrowUp className="size-4" />
        </button>
      </form>
    </section>
  )
}
