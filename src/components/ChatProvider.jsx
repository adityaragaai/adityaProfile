/**
 * Holds the conversation with AI Aditya for the whole site, so the chat widget and the
 * Talk page show the same one, and it survives moving between pages (not a reload).
 *
 * Two ways to talk:
 * - Typing, with an optional mic that turns speech into text in the box.
 * - Voice mode, hands free: it listens, sends when the visitor pauses, reads the answer
 *   aloud sentence by sentence as it streams in, then listens again. Tapping while it
 *   thinks or talks interrupts it. The answer comes from the same /api/chat as typed
 *   questions, asked to be short and without links, and still appears on screen.
 */
import { useEffect, useRef, useState } from 'react'
import { ChatContext } from '@/hooks/useChat'
import { useSpeechInput } from '@/hooks/useSpeechInput'
import { useSpeechOutput } from '@/hooks/useSpeechOutput'
import { MAX_QUESTION_CHARS, fetchStatus, streamChat } from '@/lib/chat'
import { DEVANAGARI, listenLang, takeSentences } from '@/lib/speech'
import { toRoman } from '@/lib/hindi'
import { profile } from '@/data/profile'

const CONNECTION_ERROR = "I couldn't reach the server. Check your connection and try again."
const DECLINED = `I can't help with that one. For anything else, email me at ${profile.email}.`

// What was typed before the mic was pressed, followed by what was said.
const withSpoken = (typed, spoken) =>
  (typed.trim() ? `${typed.trimEnd()} ${spoken.trimStart()}` : spoken).slice(0, MAX_QUESTION_CHARS)

const STATUS_EVERY_MS = 5 * 60_000

let lastId = 0
const nextId = () => ++lastId

export default function ChatProvider({ children }) {
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [voiceOn, setVoiceOn] = useState(false)
  const [remaining, setRemaining] = useState(Infinity) // questions left before the rate limit
  // While the Gemini quota is used up: when it should be back (ms). 0 means available.
  const [pausedUntil, setPausedUntil] = useState(0)
  const requestRef = useRef(null)
  // Event handlers read these, so they must not wait for a re-render.
  const busyRef = useRef(false)
  const voiceOnRef = useRef(false)
  const typedRef = useRef('') // the draft when the mic was pressed

  const tts = useSpeechOutput(() => nextTurn())
  const speech = useSpeechInput(
    // Hindi speech is shown in English letters, like the answers.
    (spoken) => setDraft(withSpoken(typedRef.current, toRoman(spoken))),
    (heard) => {
      if (voiceOnRef.current && heard.trim()) ask(heard)
    },
  )

  // Asks the server whether the assistant is available: on load, every few minutes while
  // the tab is visible, and when the visitor comes back to the tab.
  useEffect(() => {
    let cancelled = false
    const check = () =>
      fetchStatus().then((status) => !cancelled && setPausedUntil(status.available ? 0 : status.until))
    check()
    const timer = setInterval(() => document.visibilityState === 'visible' && check(), STATUS_EVERY_MS)
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // While paused, ask again just after it should be back, so the chat returns by itself.
  useEffect(() => {
    if (!pausedUntil) return
    const timer = setTimeout(
      () => fetchStatus().then((status) => setPausedUntil(status.available ? 0 : status.until)),
      Math.min(Math.max(pausedUntil - Date.now() + 2000, 1000), 2 ** 31 - 1),
    )
    return () => clearTimeout(timer)
  }, [pausedUntil])

  function updateBusy(value) {
    busyRef.current = value
    setBusy(value)
  }

  function updateVoiceOn(value) {
    voiceOnRef.current = value
    setVoiceOn(value)
  }

  // Voice mode: listen for the next question.
  function listen() {
    typedRef.current = ''
    setDraft('')
    speech.start(listenLang(tts.canSpeakHindi))
  }

  // Voice mode: once the answer is in and has been read out, it's the visitor's turn.
  function nextTurn() {
    if (voiceOnRef.current && !busyRef.current && !tts.isSpeaking()) listen()
  }

  async function ask(question) {
    const content = question.trim()
    if (!content || busyRef.current) return
    const voice = voiceOnRef.current
    speech.cancel()
    tts.cancel()

    // Failed or stopped exchanges stay on screen but are not part of the conversation
    // the model sees.
    const history = messages.filter((m, i) => {
      const answer = m.role === 'user' ? messages[i + 1] : m
      return answer?.content && !answer.error && !answer.stopped
    })
    const request = [...history, { role: 'user', content }].map((m) => ({ role: m.role, content: m.content }))

    // With a Hindi voice, Hindi answers come in Devanagari so that voice reads them well;
    // the chat shows them in English letters (romanize), which most visitors read faster.
    const hindi = voice && tts.canSpeakHindi
    const answerId = nextId()
    setMessages([
      ...messages,
      { id: nextId(), role: 'user', content, voice },
      { id: answerId, role: 'assistant', content: '', pending: true, romanize: hindi },
    ])
    setDraft('')
    updateBusy(true)
    // By id, not "the last message": after Start over, this answer is gone and nothing changes.
    const updateAnswer = (change) =>
      setMessages((all) => all.map((m) => (m.id === answerId ? { ...m, ...change(m) } : m)))

    // Read each sentence out as soon as it is complete, unless voice mode was turned off.
    // Once the answer turns to Hindi, the rest of it stays in the Hindi voice.
    let unspoken = ''
    let answerLang
    const say = (text) => {
      if (!voice || !voiceOnRef.current) return
      if (DEVANAGARI.test(text)) answerLang = 'hi-IN'
      tts.speak(text, answerLang)
    }

    const controller = new AbortController()
    requestRef.current = controller
    let finished = false
    let limited = false
    try {
      for await (const event of streamChat(request, controller.signal, { voice, hindi })) {
        if (event.type === 'text') {
          updateAnswer((m) => ({ content: m.content + event.text }))
          const [sentences, rest] = takeSentences(unspoken + event.text)
          sentences.forEach(say)
          unspoken = rest
        }
        if (event.type === 'error') {
          updateAnswer(() => ({ error: event.message }))
          say(event.message)
          if (event.limited) {
            limited = true
            setRemaining(0)
          }
          if (event.paused) {
            limited = true // finish saying so, then stop listening
            setPausedUntil(Date.parse(event.until) || Date.now() + 60_000)
          }
        }
        if (event.type === 'done') {
          updateAnswer(() => ({
            usage: event.usage,
            links: event.links,
            sources: event.sources,
            search: event.search,
            ...(event.declined && { error: DECLINED }),
          }))
          setRemaining(event.remaining ?? Infinity)
          say(event.declined ? DECLINED : unspoken)
        }
        finished = event.type !== 'text'
      }
      if (!finished && !controller.signal.aborted) {
        updateAnswer(() => ({ error: CONNECTION_ERROR }))
        say(CONNECTION_ERROR)
      }
      if (controller.signal.aborted) updateAnswer(() => ({ stopped: true }))
    } catch {
      if (controller.signal.aborted) updateAnswer(() => ({ stopped: true }))
      else {
        updateAnswer(() => ({ error: CONNECTION_ERROR }))
        say(CONNECTION_ERROR)
      }
    } finally {
      updateAnswer(() => ({ pending: false }))
      if (requestRef.current === controller) updateBusy(false)
      // Out of questions: finish saying so, but don't listen for more.
      if (limited) {
        voiceOnRef.current = false
        setVoiceOn(false)
      }
      // When interrupted, whoever interrupted decides what happens next.
      if (!controller.signal.aborted) nextTurn()
    }
  }

  function stop() {
    requestRef.current?.abort()
    tts.cancel()
  }

  function startOver() {
    requestRef.current?.abort()
    speech.cancel()
    tts.cancel()
    setMessages([])
    setDraft('')
  }

  // The mic next to the text box: speech becomes text in the box, sent by the visitor.
  function toggleDictation() {
    if (speech.listening) return speech.stop()
    typedRef.current = draft
    speech.start(listenLang(tts.canSpeakHindi))
  }

  function startVoice() {
    tts.unlock() // this runs during a tap, which Safari needs before it will talk
    speech.cancel()
    updateVoiceOn(true)
    if (!busyRef.current) listen()
  }

  function endVoice() {
    updateVoiceOn(false)
    speech.cancel()
    tts.cancel()
  }

  // The one big button in voice mode: send now, interrupt, or start listening again.
  function voiceTap() {
    if (speech.listening) return speech.stop()
    if (busyRef.current || tts.isSpeaking()) stop()
    listen()
  }

  // Escape: stop whatever is happening. Returns false when there was nothing to stop.
  function hush() {
    if (speech.listening) speech.cancel()
    else if (tts.speaking) tts.cancel()
    else return false
    return true
  }

  const phase = speech.listening ? 'listening' : tts.speaking ? 'speaking' : busy ? 'thinking' : 'idle'

  const chat = {
    messages,
    draft,
    setDraft,
    busy,
    remaining,
    available: !pausedUntil,
    backAt: pausedUntil,
    ask,
    stop,
    startOver,
    hush,
    listening: speech.listening,
    speechError: speech.error,
    dictation: { supported: speech.supported, toggle: toggleDictation },
    voice: {
      supported: speech.supported && tts.supported,
      on: voiceOn,
      phase,
      start: startVoice,
      end: endVoice,
      tap: voiceTap,
      caption: tts.caption,
      voices: tts.voices,
      voiceName: tts.voiceName,
      chooseVoice: tts.chooseVoice,
    },
  }
  return <ChatContext.Provider value={chat}>{children}</ChatContext.Provider>
}
