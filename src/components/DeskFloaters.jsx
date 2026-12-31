import { useEffect, useImperativeHandle, useRef } from 'react'
import { Network } from 'lucide-react'
import { shatter, shockwave } from '../lib/shatter'
import TECH_ICONS from '../lib/techIcons'
import dockerLogo from '../assets/intro/docker.webp'
import claudeLogo from '../assets/intro/claude.svg'
import gigachad from '../assets/intro/gigachad.webp'

// Thrown into the air around his head, placed in photo pixels (centre x, centre y). `size` is how near a tile is to the camera: big
// ones are close and move most with the pointer, small ones hang back, slightly out of
// focus. Phones see a narrow slice of the photo, so they get their own spots. A tile with
// `reveal` shows that picture when it breaks, instead of its name.
const SKILLS = [
  { name: 'React', size: 206, at: [762, 704], phone: [890, 735], tilt: [16, 30, -14] },
  { name: 'Next.js', size: 128, at: [815, 470], phone: [935, 540], tilt: [-14, 26, 12], light: true },
  { name: 'JavaScript', size: 104, at: [985, 372], phone: [915, 345], tilt: [20, -24, -16] },
  { name: 'TypeScript', size: 164, at: [1022, 560], phone: [1122, 484], tilt: [14, 24, 9] },
  { name: 'Node.js', size: 188, at: [1232, 452], phone: [1335, 522], tilt: [18, -22, -10] },
  { name: 'Claude', size: 140, at: [1208, 636], phone: [1160, 664], tilt: [14, 20, -8], logo: claudeLogo, reveal: gigachad },
  { name: 'MongoDB', size: 116, at: [1440, 392], phone: [1510, 425], tilt: [-16, -28, 16] },
  { name: 'Java', size: 138, at: [1402, 612], phone: [1335, 335], tilt: [12, 26, 14] },
  { name: 'Docker', size: 200, at: [1602, 640], phone: [1510, 728], tilt: [15, -30, 12], logo: dockerLogo },
  { name: 'Tailwind', size: 118, at: [945, 826], phone: null, tilt: [-12, -24, 18] },
  { name: 'System Design', size: 148, at: [1420, 838], phone: [1125, 285], tilt: [14, -26, -12], Icon: Network },
].map((skill) => ({ ...skill, depth: skill.size / 150 }))
const LAPTOP = [1906, 1256]

const clamp01 = (n) => Math.min(1, Math.max(0, n))
const photoUnits = (n) => `calc(var(--u) * ${n})`

/**
 * Skill tiles floating around Aditya in the desk intro.
 * `ref.current.draw(p, camera, pointer)` places them: as the scroll progress p grows they
 * get pulled, one by one, into the laptop. Clicking or tapping a skill breaks it like glass.
 */
export default function DeskFloaters({ ref }) {
  const elements = useRef([])
  const tiles = useRef([])

  useImperativeHandle(ref, () => ({
    draw(p, camera, pointer) {
      SKILLS.forEach((item, i) => {
        const element = elements.current[i]
        const from = camera.portrait ? item.phone : item.at
        element.style.display = from ? '' : 'none'
        if (!from) return
        const t = clamp01((p - 0.05 - i * 0.01) / 0.27)
        const pull = t * t * t
        const loose = 1 - pull
        const { cover } = camera
        // Lift a little on the way, so the paths curve instead of running dead straight.
        const x = from[0] + (LAPTOP[0] - from[0]) * pull + pointer.x * item.depth * 34 * loose
        const y = from[1] + (LAPTOP[1] - from[1]) * pull - Math.sin(t * Math.PI) * 90 + pointer.y * item.depth * 24 * loose
        const [rx, ry, rz] = item.tilt.map((deg) => deg * loose)
        element.style.transform =
          `translate(${x * cover}px, ${y * cover}px) translate(-50%, -50%) perspective(${item.size * cover * 3.5}px) ` +
          `rotateX(${rx}deg) rotateY(${ry + pointer.x * 6 * loose}deg) rotateZ(${rz + pull * 60}deg) scale(${1 - pull * 0.8})`
        element.style.opacity = 1 - clamp01((t - 0.9) / 0.1)
      })
    },
  }), [])

  // Fetched up front, so the pictures are there the moment a tile breaks.
  useEffect(() => {
    for (const { reveal } of SKILLS) if (reveal) new Image().src = reveal
  }, [])

  const smash = (e, name, reveal) => {
    const tile = e.currentTarget
    if (tile.dataset.broken) return
    const rect = tile.getBoundingClientRect()
    const percent = (n) => Math.min(80, Math.max(20, n * 100))
    shockwave(tile, tiles.current)
    shatter(tile, percent((e.clientX - rect.left) / rect.width), percent((e.clientY - rect.top) / rect.height), name, reveal)
  }

  // The side wall that shows when a block is turned, so it reads as solid.
  const tileStyle = ({ size, tilt: [rx, ry] }) => {
    const wall = (deg) => photoUnits((Math.sin((deg * Math.PI) / 180) * size * 0.2).toFixed(1))
    return { '--wall-x': wall(-ry), '--wall-y': wall(rx), '--blur': photoUnits(size < 120 ? 2.2 : 0) }
  }

  const register = (i) => (el) => { elements.current[i] = el }

  return (
    // Hidden from screen readers: the app underneath has all of this as real content.
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {SKILLS.map(({ name, size, tilt, Icon, logo, light, reveal }, i) => (
        <div
          key={name}
          ref={register(i)}
          className="absolute left-0 top-0 will-change-transform"
          style={{ width: photoUnits(size), height: photoUnits(size), fontSize: photoUnits(size * 0.135) }}
        >
          <div className="desk-float relative size-full" style={{ '--i': i }}>
            <div ref={(el) => { tiles.current[i] = el }} className="skill-tile" style={tileStyle({ size, tilt })} onClick={(e) => smash(e, name, reveal)}>
              {Icon ? (
                <>
                  <Icon strokeWidth={1.5} className="size-[44%] text-[#a9c1ff]" />
                  <span>{name}</span>
                </>
              ) : (
                <img src={logo ?? TECH_ICONS[name]} alt="" draggable={false} className={light ? 'size-[58%] rounded-full bg-white' : 'size-[58%]'} />
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
