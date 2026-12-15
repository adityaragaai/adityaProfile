// Hindi in Devanagari → Hindi in English letters ("Hinglish"), the way people text it:
// "मैं FirstBriq में काम कर रहा हूँ" → "Main FirstBriq mein kaam kar raha hoon".
//
// Voice answers for Hindi speakers are written in Devanagari so a Hindi voice reads them
// naturally, but many visitors read Hindi more easily in English letters, so that is what
// the screen shows. Text without Devanagari is returned unchanged.

const VOWELS = { अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o' }
const SIGNS = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o' }
const CONSONANTS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', क़: 'q', ख़: 'kh', ग़: 'gh', ज़: 'z', ड़: 'd', ढ़: 'dh', फ़: 'f', य़: 'y',
}
const NUKTA = '़'
const VIRAMA = '्'
const NASAL = { 'ं': 'n', 'ँ': 'n' }
// Common words whose usual spelling in English letters isn't what the rules give.
const WORDS = { में: 'mein', मैं: 'main', हैं: 'hain', है: 'hai', नहीं: 'nahi', यह: 'yeh', वह: 'woh', ये: 'ye', वो: 'woh', भाई: 'bhai', क्या: 'kya', मैंने: 'maine', आप: 'aap' }

const DEVANAGARI_WORD = /[ऀ-ॿ]+/g

// One word, as a list of syllables {consonants, vowel, inherent, nasal}, then spelled.
function wordToRoman(word) {
  if (WORDS[word]) return WORDS[word]
  const syllables = []
  let cluster = '' // consonants waiting for their vowel
  let joining = false // the last consonant had a virama, so the next one joins it: क्या → kya
  const flush = () => {
    if (cluster) syllables.push({ consonants: cluster, vowel: 'a', inherent: true })
    cluster = ''
  }
  const chars = [...word.normalize('NFC')]
  for (let i = 0; i < chars.length; i++) {
    let char = chars[i]
    if (chars[i + 1] === NUKTA) char += chars[++i]
    if (CONSONANTS[char] !== undefined) {
      if (!joining) flush()
      cluster += CONSONANTS[char]
      joining = false
    } else if (char === VIRAMA) {
      if (CONSONANTS[chars[i + 1]] !== undefined) joining = true
      else {
        syllables.push({ consonants: cluster, vowel: '', inherent: false })
        cluster = ''
      }
    } else if (SIGNS[char] !== undefined) {
      syllables.push({ consonants: cluster, vowel: SIGNS[char], inherent: false })
      cluster = ''
    } else if (VOWELS[char] !== undefined) {
      flush()
      syllables.push({ consonants: '', vowel: VOWELS[char], inherent: false })
    } else if (NASAL[char]) {
      flush()
      if (syllables.length) syllables.at(-1).nasal = true
    } else if (char === 'ः') {
      flush()
      syllables.push({ consonants: 'h', vowel: '', inherent: false })
    }
  }
  flush()

  // Hindi drops the inherent "a" at the end of a word (काम → kaam), and in the middle
  // between two sounded vowels (करता → karta, but समय → samay).
  const sounded = (s) => s && s.vowel !== ''
  if (syllables.length > 1 && syllables.at(-1).inherent && !syllables.at(-1).nasal) syllables.at(-1).vowel = ''
  for (let i = syllables.length - 2; i >= 1; i--) {
    const s = syllables[i]
    if (s.inherent && !s.nasal && sounded(syllables[i - 1]) && sounded(syllables[i + 1])) {
      s.vowel = ''
      i-- // never drop two in a row
    }
  }

  let roman = ''
  syllables.forEach((s, i) => {
    let vowel = s.vowel
    const last = i === syllables.length - 1
    if (last && !s.nasal) vowel = { aa: 'a', ee: 'i', oo: 'u' }[vowel] ?? vowel // मेरा → mera, मेरी → meri
    // People write a long "aa" only early in a word: काम → kaam, but बनाया → banaya, लगाओ → lagao.
    if (vowel === 'aa' && i > 0) vowel = 'a'
    roman += s.consonants + vowel
    if (s.nasal) roman += /^[pbm]/.test(syllables[i + 1]?.consonants ?? '') ? 'm' : 'n'
  })
  return roman
}

export function toRoman(text) {
  if (!DEVANAGARI_WORD.test(text)) return text
  DEVANAGARI_WORD.lastIndex = 0
  const roman = text
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/॥|।/g, '.')
    .replace(DEVANAGARI_WORD, wordToRoman)
  // Capitalise the start of each sentence.
  return roman.replace(/(^|[.!?]\s+)([a-z])/g, (_, before, letter) => before + letter.toUpperCase())
}
