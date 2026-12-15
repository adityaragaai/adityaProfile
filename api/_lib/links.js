// A guardrail for links. Small models sometimes misspell an email or URL they copy
// ("aditya.agupta.sde26@…"), which sends a recruiter nowhere. Every link in an answer is
// checked against the documents, and a near miss is replaced with the real one.
export const LINK_PATTERN = /https?:\/\/[^\s<>]*[^\s<>.,;:!?)]|[\w.+-]+@[\w-]+\.[\w.-]*\w/g

// The number of single-letter edits that turn one string into the other.
function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]
}

// Returns a function that corrects the links in a piece of text. An email is always
// replaced with the nearest known email: the bot has no other address to give, so any
// other one is a misspelled copy. A URL counts as a misspelling of a known one when it
// is at most 15% different and closest to that one; other URLs are left alone.
export function linkFixer(knownText) {
  const known = [...new Set(knownText.match(LINK_PATTERN))]
  const fix = (link) => {
    if (known.includes(link)) return link
    const isEmail = link.includes('@') && !link.startsWith('http')
    const allowed = isEmail ? Infinity : Math.max(2, Math.floor(link.length * 0.15))
    const nearest = known
      .filter((candidate) => candidate.includes('@') === link.includes('@'))
      .map((candidate) => ({ candidate, distance: editDistance(link, candidate) }))
      .sort((x, y) => x.distance - y.distance)
    if (nearest[0]?.distance > allowed || nearest[0]?.distance === nearest[1]?.distance) return link
    console.warn(`links: corrected ${link} to ${nearest[0].candidate}`)
    return nearest[0].candidate
  }
  return (text) => text.replace(LINK_PATTERN, fix)
}
