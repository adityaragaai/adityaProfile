// Work history shown on the Experience page and the dashboard's Experience card:
// the text in jobs.js plus each company's logo.
import { jobs as jobData } from './jobs'
import ragaaiLogo from '../assets/ragaai-logo.svg'
import firstbriqLogo from '../assets/firstbriq-logo.svg'
import microsoftLogo from '../assets/microsoft-logo.png'
import pwskillsLogo from '../assets/pwskills-logo.png'

const LOGOS = {
  firstbriq: firstbriqLogo,
  ragaai: ragaaiLogo,
  techsaksham: microsoftLogo,
  'pw-skills': pwskillsLogo,
}

export const jobs = jobData.map((job) => (LOGOS[job.id] ? { ...job, logo: LOGOS[job.id], logoBg: 'bg-white' } : job))

// The engineering jobs, for the desk intro.
export const WORK = jobs.filter((job) => job.kind === 'job')
