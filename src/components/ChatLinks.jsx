/**
 * Links in AI Aditya's answers, shared by the chat window and the voice screen.
 */
import { motion } from 'framer-motion'
import { ArrowRight, ArrowUpRight, Download } from 'lucide-react'
import { PAGE_PATHS } from '@/lib/routes'
import { profile } from '@/data/profile'

const focusRing = 'outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-blue-soft)]'

// Links to this site's own files open from wherever it is running (a preview, localhost),
// not always from the live site.
const ownPath = (url) => (url.startsWith(profile.site + '/') ? url.slice(profile.site.length) : url)

// Plain text with clickable URLs and email addresses. PDFs, like the resume, download.
export function LinkedText({ text }) {
  return text.split(/(https?:\/\/[^\s<>]*[^\s<>.,;:!?)]|[\w.+-]+@[\w-]+\.[\w.-]*\w)/g).map((part, i) => {
    if (i % 2 === 0) return part
    const isUrl = part.startsWith('http')
    if (isUrl && /\.pdf$/i.test(part)) {
      const href = ownPath(part)
      return (
        <a
          key={i}
          href={href}
          download={href.startsWith('/') ? href.split('/').at(-1) : undefined}
          target="_blank"
          rel="noreferrer"
          className={`my-1 inline-flex items-center gap-1.5 rounded-lg border border-solid border-[var(--line-15)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium leading-4 text-[var(--text-primary)] no-underline transition-colors hover:border-[var(--accent-blue-soft)] ${focusRing}`}
        >
          <Download className="size-3.5" aria-hidden />
          {part.split('/').at(-1)}
        </a>
      )
    }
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
// the matching page here, and the resume downloads.
export function Sources({ links }) {
  return (
    <ul aria-label="Sources" className="mt-2 flex flex-wrap gap-1.5">
      {links.map((link, i) => (
        <motion.li
          key={link.label}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: i * 0.06 }}
        >
          {link.download ? (
            <a href={ownPath(link.url)} download target="_blank" rel="noreferrer" className={chipClass}>
              <Download className="size-3" aria-hidden />
              {link.label}
            </a>
          ) : link.url ? (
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
