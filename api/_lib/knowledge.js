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
        field('Design and other skills', profile.skills.design.join(', ')),
        field('AI tools used daily', profile.skills.aiTools.join(', ')),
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
      // Spelled out so a search for "where does Aditya work now?" finds current jobs.
      job.current ? 'Aditya currently works here (current job).' : 'A past role; Aditya no longer works here.',
      field('Details', job.desc),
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
