import { useEffect, useRef, useState } from 'react'

// Chrome, Edge and Safari have it (Chrome and Safari under the webkit prefix); Firefox doesn't.
const SpeechRecognition =
  typeof window === 'undefined' ? undefined : (window.SpeechRecognition ?? window.webkitSpeechRecognition)

const BLOCKED = "Microphone access is blocked. Allow it in your browser's site settings to ask by voice."
const ERRORS = {
  'not-allowed': BLOCKED,
  'service-not-allowed': BLOCKED,
  'audio-capture': 'No microphone was found.',
  'no-speech': "Didn't hear anything. Tap to try again.",
  network: 'Voice input needs an internet connection.',
  'language-not-supported': "Your browser can't recognise speech in this language.",
}
const FALLBACK_ERROR = 'Voice input stopped. Try again, or type your question.'

/**
 * Speech to text with the browser's own speech recognition: no key, no server of ours.
 * In Chrome the audio is sent to Google to be transcribed.
 *
 * Listens for one question, in `lang` (such as "hi-IN"), and stops by itself after a pause. `onTranscript` gets
 * everything heard so far each time the transcript grows, so it can be shown live.
 * `onFinish` gets the whole transcript once listening ends by itself or through stop()
 * (empty if nothing was heard), but not after cancel().
 */
export function useSpeechInput(onTranscript, onFinish) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const recognitionRef = useRef(null)
  const onTranscriptRef = useRef(onTranscript)
  const onFinishRef = useRef(onFinish)

  useEffect(() => {
    onTranscriptRef.current = onTranscript
    onFinishRef.current = onFinish
  })

  useEffect(() => () => recognitionRef.current?.abort(), [])

  function start(lang) {
    if (!SpeechRecognition || recognitionRef.current) return
    const recognition = new SpeechRecognition()
    recognition.lang = lang || navigator.language || 'en-US'
    recognition.interimResults = true
    recognition.continuous = false
    let transcript = ''
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return // cancelled; ignore late results
      transcript = Array.from(event.results, (result) => result[0].transcript).join('')
      onTranscriptRef.current(transcript)
    }
    recognition.onerror = (event) => {
      if (event.error !== 'aborted') setError(ERRORS[event.error] ?? FALLBACK_ERROR)
    }
    recognition.onend = () => {
      setListening(false)
      if (recognitionRef.current !== recognition) return // cancelled
      recognitionRef.current = null
      onFinishRef.current?.(transcript)
    }

    recognitionRef.current = recognition
    setError('')
    try {
      recognition.start()
      setListening(true)
    } catch {
      recognitionRef.current = null
      setError(FALLBACK_ERROR)
    }
  }

  // Stop listening but keep what was heard.
  const stop = () => recognitionRef.current?.stop()

  // Stop listening and drop anything still on its way.
  function cancel() {
    const recognition = recognitionRef.current
    recognitionRef.current = null
    recognition?.abort()
  }

  return { supported: Boolean(SpeechRecognition), listening, error, start, stop, cancel }
}
