import { useEffect, useRef, useState } from 'react'
import { forSpeech, goodVoices, pickVoice, speechLang } from '@/lib/speech'

const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis
const Utterance = typeof window === 'undefined' ? undefined : window.SpeechSynthesisUtterance
const VOICE_KEY = 'chat-voice'
const SAMPLE = "Hi, I'm Aditya. Ask me about my projects, my work at FirstBriq, or anything on this site."

function savedVoice() {
  try {
    return localStorage.getItem(VOICE_KEY) ?? ''
  } catch {
    return ''
  }
}

/**
 * Reads text aloud with the browser's own voices: free, no key, and it starts at once.
 * Call speak() once per sentence as an answer streams in; sentences queue up and play
 * in order.
 *
 * It uses the clearest voice the device has. Visitors can choose another from `voices`
 * with chooseVoice(), which plays a sample; the choice is remembered.
 *
 * `onIdle` runs when the last queued sentence has finished, but not after cancel().
 */
export function useSpeechOutput(onIdle) {
  const [speaking, setSpeaking] = useState(false)
  const [voices, setVoices] = useState(() => (synth ? goodVoices(synth.getVoices()) : []))
  const [voiceName, setVoiceName] = useState(savedVoice)
  const [caption, setCaption] = useState('') // the sentence being said, for subtitles
  // Sentences queued or playing. Holding on to them also matters: Chrome never reports
  // the end of an utterance it has garbage-collected.
  const queueRef = useRef(new Set())
  const onIdleRef = useRef(onIdle)

  useEffect(() => {
    onIdleRef.current = onIdle
  })

  // Chrome loads its voices after the page, and says when they are ready.
  useEffect(() => {
    if (!synth) return
    const update = () => setVoices(goodVoices(synth.getVoices()))
    synth.addEventListener?.('voiceschanged', update)
    return () => {
      synth.removeEventListener?.('voiceschanged', update)
      synth.cancel()
    }
  }, [])

  function finished(utterance) {
    if (!queueRef.current.delete(utterance)) return // cancelled
    if (queueRef.current.size) return
    setSpeaking(false)
    setCaption('')
    onIdleRef.current?.()
  }

  // `lang` keeps a whole answer in one voice; without it, each sentence picks its own.
  function speak(text, lang) {
    const words = forSpeech(text)
    if (!synth || !Utterance || !words) return
    const utterance = new Utterance(words)
    utterance.lang = lang ?? speechLang(words)
    const voice = pickVoice(synth.getVoices(), utterance.lang, voiceName)
    if (voice) utterance.voice = voice
    utterance.onstart = () => setCaption(words)
    utterance.onend = () => finished(utterance)
    utterance.onerror = () => finished(utterance)
    queueRef.current.add(utterance)
    setSpeaking(true)
    synth.speak(utterance)
  }

  function cancel() {
    queueRef.current.clear() // before cancel(), so the "ended" events it causes are ignored
    synth?.cancel()
    setSpeaking(false)
    setCaption('')
  }

  // Switch to another voice and let the visitor hear it.
  function chooseVoice(name) {
    setVoiceName(name)
    try {
      localStorage.setItem(VOICE_KEY, name)
    } catch {
      // Storage blocked: the choice lasts until the page closes.
    }
    cancel()
    const voice = voices.find((v) => v.name === name)
    if (!synth || !Utterance || !voice) return
    const sample = new Utterance(SAMPLE)
    sample.voice = voice
    sample.lang = voice.lang
    synth.speak(sample)
  }

  // Safari only lets a page talk after the visitor has tapped something. Saying nothing
  // during that tap unlocks it for the answers that come later.
  function unlock() {
    if (synth && Utterance) synth.speak(new Utterance(''))
  }

  return {
    supported: Boolean(synth && Utterance),
    speaking,
    caption,
    speak,
    cancel,
    unlock,
    isSpeaking: () => queueRef.current.size > 0,
    voices,
    // Whether this device can read Hindi in a Hindi voice. Without one, Hindi would be
    // read by an English voice, which garbles it.
    canSpeakHindi: voices.some((v) => /^hi\b/i.test(v.lang.replace('_', '-'))),
    // The voice English answers are read in, to show as selected.
    voiceName: pickVoice(voices, speechLang('Hello'), voiceName)?.name ?? '',
    chooseVoice,
  }
}
