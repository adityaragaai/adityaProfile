// Who Aditya is and how to reach them, as plain data shared by the site and the
// chatbot backend (api/). Anything here can be repeated by the chatbot: keep it public.
export const profile = {
  name: 'Aditya Gupta',
  role: 'Full-Stack & AI Engineer',
  intro: 'AI-native Full-Stack Developer who ships fast and thinks in systems. I build clean, scalable web apps with AI built in: LLM features, RAG and workflow automation, and I\'ve shipped AI features to production at RagaAI and FirstBriq. Obsessed with great UI, sharp logic, and turning ideas into live products.',
  site: 'https://aditya-profile-26.vercel.app',
  resume: 'https://drive.google.com/file/d/1sh3-Yon1xe2VeMs70xyIlbAGo6lLIYQM/view?usp=drive_link',
  resumePdf: '/Aditya_Gupta_Resume.pdf', // the latest resume, served from public/; the chatbot hands this one out
  email: 'aditya.gupta.sde26@gmail.com',
  github: 'https://github.com/Adityaguptawebdev',
  linkedin: 'https://www.linkedin.com/in/adityagupta-swe/',
  youtube: 'https://youtu.be/E3hUmiRxPxg?si=9Dv9-4nkeKjc9W4s',
  location: 'India · Open to Remote',
  responseTime: 'Usually within 24 hrs',
  availableFrom: 'Immediately',
  skills: {
    ai: ['LLM APIs', 'RAG', 'Gemini', 'OpenAI', 'Workflow Automation'],
    frontend: ['React.js', 'TypeScript', 'JavaScript', 'HTML', 'CSS'],
    backend: ['Node.js', 'MongoDB', 'Java', 'SQL', 'Git'],
    devops: ['Docker', 'CI/CD', 'System Design'],
    design: ['Figma', 'UI/UX', 'C++'],
    aiTools: ['Claude', 'Cursor', 'ChatGPT', 'Antigravity'],
  },
  // From the latest resume. Only the chatbot uses these for now.
  moreSkills: ['Bootstrap', 'Express.js', 'Spring Boot', 'Tailwind CSS', 'MySQL', 'AWS', 'GitHub', 'Postman'],
  achievements: [
    'Solved 500+ LeetCode and GeeksforGeeks problems',
    'Ranked #1 among 60+ students in the Diploma in Electrical Engineering',
    'Gold medalist in table tennis (singles and team); led 10+ players in regional events',
  ],
}

export const availability = [
  { label: 'Full-Time Roles', status: 'Available', color: 'oklch(0.696 0.17 162.48)' },
  { label: 'Internships', status: 'Available', color: 'oklch(0.696 0.17 162.48)' },
  { label: 'Freelance', status: 'Available', color: 'oklch(0.696 0.17 162.48)' },
  { label: 'Collaborations', status: 'Open', color: 'oklch(0.769 0.188 70.08)' },
]
