// Turns the site's data files into text an LLM can read.
//
// Each project, job and degree becomes its own small document. For now every document
// goes into the prompt; with RAG, these same documents become the chunks that get
// embedded and searched.
import { projects } from '../../src/data/projects.js'
import { jobs } from '../../src/data/jobs.js'
import { timeline, certifications, honors } from '../../src/data/education.js'
import { profile, availability } from '../../src/data/profile.js'

// Joins the lines that have a value, so a missing link never shows up as "undefined".
const lines = (...items) => items.filter(Boolean).join('\n')
const field = (label, value) => value && `${label}: ${value}`

// What a source link under an answer shows: a name to look for in the answer, and where
// it leads, either a URL or one of the site's own pages.
const shortName = (name) => name.split(/ [—·] /)[0]

const STATUS = { PRODUCTION: 'shipped', BETA: 'beta, still in development' }

function profileDocuments() {
  return [
    {
      id: 'profile',
      title: `About ${profile.name}`,
      text: lines(
        field('Role', profile.role),
        field('In their own words', profile.intro),
        field('AI skills', profile.skills.ai.join(', ')),
        field('Frontend skills', profile.skills.frontend.join(', ')),
        field('Backend and database skills', profile.skills.backend.join(', ')),
        field('DevOps and system design skills', profile.skills.devops.join(', ')),
        field('Design and other skills', profile.skills.design.join(', ')),
        field('AI tools used daily', profile.skills.aiTools.join(', ')),
        field('More skills on the resume', profile.moreSkills.join(', ')),
        field('Achievements', profile.achievements.join('; ')),
        field('Other activities', honors.join('; ')),
      ),
    },
    {
      id: 'contact',
      title: 'Contact and availability',
      text: lines(
        field('Email', profile.email),
        field('LinkedIn', profile.linkedin),
        field('GitHub', profile.github),
        field('YouTube', profile.youtube),
        field('Resume (latest, PDF download)', `${profile.site}${profile.resumePdf}`),
        field('Contact page', `${profile.site}/contact`),
        field('Location', profile.location),
        field('Reply time', profile.responseTime),
        field('Can start', profile.availableFrom),
        field('Open to', availability.map((a) => `${a.label} (${a.status})`).join(', ')),
      ),
    },
  ]
}

function jobDocuments() {
  return jobs.map((job) => ({
    id: `job-${job.id}`,
    title: `Work experience: ${job.title}, ${job.company}`,
    source: { label: job.id === 'freelance' ? job.title : shortName(job.company), page: 'experience' },
    text: lines(
      field('Period', job.period),
      field('Kind', job.kind),
      // Spelled out so a search for "where does Aditya work now?" finds current jobs.
      job.current ? 'Aditya currently works here (current job).' : 'A past role; Aditya no longer works here.',
      field('Details', job.desc),
      field('Highlights', job.highlights?.join(' ')),
      field('Skills used', job.tags.join(', ')),
      job.report && field(job.report.title, `${profile.site}${job.report.href}`),
    ),
  }))
}

function projectDocuments() {
  return projects.map((project) => ({
    id: `project-${project.id}`,
    title: `Project: ${project.name}`,
    source: {
      label: project.id === 'foodsaver-android' ? 'FoodSaver Android' : shortName(project.name),
      match: shortName(project.name).replace(/ System$/, ''), // answers say "LMS", not "LMS System"
      url: project.live ?? project.repo,
    },
    text: lines(
      field('Status', STATUS[project.status]),
      field('Kind', project.type === 'assignment' ? 'assignment or challenge' : 'own project'),
      field('Details', project.desc),
      field('Tech stack', project.tags.join(', ')),
      project.live !== project.repo && field('Live site', project.live),
      field(project.repoBack ? 'Frontend code' : 'Code', project.repo),
      field('Backend code', project.repoBack),
      field('Video', project.youtube),
    ),
  }))
}

function educationDocuments() {
  return [
    ...timeline.map((entry) => ({
      id: `education-${entry.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      title: `Education: ${entry.title}`,
      source: { label: entry.institution, page: 'about' },
      text: lines(
        field('Institution', entry.institution),
        field('Period', entry.period),
        field('Grade', entry.grade),
        field('Details', entry.desc),
      ),
    })),
    {
      id: 'certifications',
      title: 'Certifications',
      source: { label: 'Certifications', match: 'certification', page: 'about' },
      text: certifications.map((cert) => `${cert.label} (${cert.issued})`).join('\n'),
    },
  ]
}

// How long each role lasted, worked out in code. A model asked "how many years of
// experience?" doesn't know today's date and is poor at date maths, so it gets the
// answer ready-made. Depends on today's date, so it is built for every question and
// sent with all of them instead of being searched for.
const MONTH_MS = 30.44 * 24 * 60 * 60 * 1000
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "2026-02" is February 2026; "2022" is a year whose month isn't known.
const parseMonth = (value) => {
  const [year, month] = value.split('-').map(Number)
  return { year, month } // month is undefined for a bare year
}
const showMonth = ({ year, month }) => (month ? `${MONTH_NAMES[month - 1]} ${year}` : String(year))

// Months from the start of the first month to the end of the last, or to today for a
// role that is still going. Null when a bare year makes the length unknown.
export function roleMonths(job, today) {
  const start = parseMonth(job.start)
  const end = job.end && parseMonth(job.end)
  if (!start.month || (end && !end.month)) return null
  const until = end ? Date.UTC(end.year, end.month, 1) : today.getTime()
  return Math.max(0, (until - Date.UTC(start.year, start.month - 1, 1)) / MONTH_MS)
}

export function formatMonths(months) {
  const whole = Math.max(1, Math.round(months))
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (whole < 12) return plural(whole, 'month')
  const years = Math.floor(whole / 12)
  return [plural(years, 'year'), whole % 12 && plural(whole % 12, 'month')].filter(Boolean).join(' ')
}

const roleName = (job) => (job.kind === 'freelance' ? job.title : `${job.title} at ${shortName(job.company)}`)

export function experienceSummary(today = new Date()) {
  const date = today.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  const roles = jobs.map((job) => {
    const months = roleMonths(job, today)
    const from = showMonth(parseMonth(job.start))
    const to = job.end ? showMonth(parseMonth(job.end)) : 'now'
    const span = from === to ? from : `${from} to ${to}`
    const length = months == null ? job.period.split(' · ')[1] : formatMonths(months) + (job.end ? '' : ' so far')
    return `- ${roleName(job)}: ${span}${length ? `, ${length}` : ''} (${job.kind}${job.current ? ', current' : ''})`
  })

  const industryJobs = jobs.filter((job) => job.kind === 'job')
  const industry = formatMonths(industryJobs.reduce((sum, job) => sum + roleMonths(job, today), 0))
  const freelance = jobs.find((job) => job.kind === 'freelance')
  const freelanceSpan = `${showMonth(parseMonth(freelance.start))} to ${showMonth(parseMonth(freelance.end))}`

  // The year each skill was first used in paid work (jobs and freelance, not training).
  const firstUsed = new Map()
  for (const job of jobs.filter((j) => j.kind === 'job' || j.kind === 'freelance')) {
    for (const tag of job.tags) {
      const earlier = firstUsed.get(tag)
      // "2022" < "2026-02" < "2026-10", so start strings compare in date order.
      if (!earlier || job.start < earlier.start) firstUsed.set(tag, { start: job.start, where: job.kind === 'freelance' ? 'freelance work' : shortName(job.company) })
    }
  }
  const skills = [...firstUsed.entries()]
    .sort((a, b) => a[1].start.localeCompare(b[1].start))
    .map(([tag, { start, where }]) => `${tag} since ${parseMonth(start).year} (${where})`)

  return {
    id: 'experience-summary',
    title: 'Experience summary (worked out from the dates)',
    text: lines(
      `Today's date: ${date}.`,
      'Roles, newest first, with how long each lasted:',
      ...roles,
      `Industry experience as a software engineer (${industryJobs.map((job) => shortName(job.company)).join(' and ')}): about ${industry} in total.`,
      `Freelance web development: ${freelanceSpan}, alongside studies.`,
      `So when asked how much experience Aditya has: about ${industry} of industry experience as a software engineer, plus freelance web development from ${freelanceSpan}.`,
      'The training program and the learning internship were for learning; count them as experience only if asked about them.',
      `Skills used in paid work, by the year first used: ${skills.join(', ')}.`,
    ),
  }
}

export function buildDocuments() {
  return [...profileDocuments(), ...jobDocuments(), ...projectDocuments(), ...educationDocuments()]
}

const MAX_SOURCES = 4
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The documents an answer talks about, in the order it mentions them, as links to show
// under it. Only documents the bot was given count, so a link never points somewhere
// the answer couldn't have come from.
export function citedSources(answer, documents) {
  const found = []
  for (const { source } of documents) {
    if (!source || found.some((s) => s.label === source.label)) continue
    const position = answer.search(new RegExp(`\\b${escapeRegExp(source.match ?? source.label)}`, 'i'))
    if (position >= 0) found.push({ position, label: source.label, url: source.url, page: source.page })
  }
  // The resume isn't a document of its own, but an answer that talks about it should
  // always come with the download, even a spoken one that leaves the link out.
  const resume = answer.search(/\b(resume|résumé|cv)\b/i)
  if (resume >= 0) found.push({ position: resume, label: 'Resume (PDF)', url: `${profile.site}${profile.resumePdf}`, download: true })
  return found
    .sort((a, b) => a.position - b.position)
    .slice(0, MAX_SOURCES)
    .map(({ position, ...link }) => link) // eslint-disable-line no-unused-vars
}

export function formatDocuments(documents) {
  return documents.map((doc) => `<document title="${doc.title}">\n${doc.text}\n</document>`).join('\n\n')
}
