// Helpers for reading answers aloud with the browser's own voices.

// A sentence ends at . ! ? । or … followed by a space, or at a line break. A dot inside
// "3.5", "B.Tech" or "gmail.com" is not followed by a space, so it doesn't count.
const SENTENCE_END = /[.!?।…](?=\s)|\n/g
const SENTENCE_SPLIT = /(?<=[.!?।…])\s+|\n+/

/**
 * Splits the complete sentences off the front of streamed text, so each can be spoken
 * as soon as it has arrived. Returns [sentences, the unfinished rest].
 */
export function takeSentences(text) {
  let end = 0
  for (const match of text.matchAll(SENTENCE_END)) end = match.index + match[0].length
  const sentences = text
    .slice(0, end)
    .split(SENTENCE_SPLIT)
    .map((s) => s.trim())
    .filter(Boolean)
  return [sentences, text.slice(end)]
}

// A web address without https://, like donateforgood.vercel.app, but not the part of
// an email address after the @.
const BARE_DOMAIN = /(?<![@\w.-])[\w-]+(?:\.[\w-]+)*\.(?:app|com|in|io|dev|org|net|me|ai|co)\b(?:\/\S*)?/gi

export const DEVANAGARI = /[\u0900-\u097F]/

// What to say for a line of the answer: web addresses are on screen, not read out.
export function forSpeech(text) {
  const onScreen = DEVANAGARI.test(text) ? 'स्क्रीन पर दिया लिंक' : 'the link on screen'
  return text
    .replace(/https?:\/\/\S+/g, onScreen)
    .replace(BARE_DOMAIN, onScreen)
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Hindi in Devanagari gets a Hindi voice. Anything else gets an English one, Indian
// English when the visitor's browser says they are in India or speak Hindi: it says
// Hinglish and Indian names far better than a US voice.
export function speechLang(text) {
  if (DEVANAGARI.test(text)) return 'hi-IN'
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language]
  if (languages.some((l) => /^hi\b|-IN$/i.test(l))) return 'en-IN'
  const english = languages.find((l) => /^en\b/i.test(l))
  return english ?? 'en-US'
}

// Visitors in India, by time zone or browser language.
function inIndia() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language]
  return zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta' || languages.some((l) => /^hi\b|-IN$/i.test(l))
}

/**
 * The language the mic listens for. Speech recognition has to be told one language
 * before it starts, and the English one hears nothing in a sentence of Hindi. Hindi
 * recognition also follows the English that Indians mix in, so visitors in India get it
 * and can switch language mid-conversation without touching anything. It is used only
 * when the device has a Hindi voice to answer with. Everyone else gets English.
 */
export const listenLang = (canSpeakHindi) => (canSpeakHindi && inIndia() ? 'hi-IN' : speechLang(''))

// Voice names differ by browser and system, so this goes by what names usually mean.
// Novelty and old robotic voices that macOS lists alongside the good ones: never pick them.
const ROBOTIC =
  /^(albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|fred|good news|jester|junior|kathy|organ|superstar|ralph|trinoids|whisper|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i
// Clearest first: Edge's neural voices, Chrome's Google voices, Apple's downloaded ones.
const NEURAL = /natural|neural/i
const GOOGLE = /^google/i
const PREMIUM = /premium|enhanced|siri/i
const MALE =
  /\bmale\b|prabhat|madhur|ravi|hemant|rishi|aman|kunal|daniel|guy|andrew|brian|christopher|eric|roger|davis|tony|jason|ryan|thomas|alex\b|aaron|arthur/i

const sameLanguage = (voice, lang) => voice.lang.replace('_', '-').split('-')[0].toLowerCase() === lang.split('-')[0].toLowerCase()

function score(voice, lang) {
  const voiceLang = voice.lang.replace('_', '-').toLowerCase()
  let points = voiceLang === lang.toLowerCase() ? 4 : sameLanguage(voice, lang) ? 2 : 0
  if (!points) return 0
  if (NEURAL.test(voice.name)) points += 6
  else if (GOOGLE.test(voice.name) || PREMIUM.test(voice.name)) points += 5
  if (MALE.test(voice.name)) points += 3
  return points
}

/** Voices worth offering for English and Hindi, clearest first. */
export function goodVoices(voices) {
  return voices
    .filter((v) => !ROBOTIC.test(v.name) && /^(en|hi)/i.test(v.lang))
    .sort((a, b) => score(b, 'en-US') + score(b, 'hi-IN') - (score(a, 'en-US') + score(a, 'hi-IN')))
}

/**
 * The voice to read `lang` with: the visitor's own choice when it speaks that language,
 * otherwise the clearest the device has, a male one when it's as clear.
 */
export function pickVoice(voices, lang, chosenName) {
  const usable = voices.filter((v) => !ROBOTIC.test(v.name))
  const chosen = usable.find((v) => v.name === chosenName)
  if (chosen && sameLanguage(chosen, lang)) return chosen
  let best
  let bestScore = 0
  for (const voice of usable) {
    const points = score(voice, lang)
    if (points > bestScore) [best, bestScore] = [voice, points]
  }
  return best
}
