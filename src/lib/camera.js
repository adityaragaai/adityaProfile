// Projective maths for the desk intro. Everything is measured in pixels of the
// original photo, then projected into the viewport.

export const PHOTO = { width: 2576, height: 1932 }

// Corners of the laptop's display in the photo: top-left, top-right, bottom-right, bottom-left.
const SCREEN = [[1761, 1104], [2130, 1127], [2041, 1457], [1691, 1333]]
const SCREEN_ASPECT = 1.55
const SKILLS_TOP = 300 // where the highest floating skill starts

const lerp = (a, b, t) => a + (b - a) * t
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// Homography taking a width × height rectangle onto a quad, as a row-major 3 × 3 matrix.
function rectToQuad(width, height, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const sx = x0 - x1 + x2 - x3
  const sy = y0 - y1 + y2 - y3
  const dx1 = x1 - x2
  const dx2 = x3 - x2
  const dy1 = y1 - y2
  const dy2 = y3 - y2
  const det = dx1 * dy2 - dx2 * dy1
  const g = (sx * dy2 - dx2 * sy) / det
  const h = (dx1 * sy - sx * dy1) / det
  return [
    (x1 - x0 + g * x1) / width, (x3 - x0 + h * x3) / height, x0,
    (y1 - y0 + g * y1) / width, (y3 - y0 + h * y3) / height, y0,
    g / width, h / height, 1,
  ]
}

const project = ([a, b, c, d, e, f, g, h, i], [x, y]) => {
  const w = g * x + h * y + i
  return [(a * x + b * y + c) / w, (d * x + e * y + f) / w]
}

const toCss = ([a, b, c, d, e, f, g, h, i]) =>
  `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].map((n) => n.toFixed(9)).join(',')})`

// Homography that sends quad `from` to quad `to`, going through the unit square.
function quadToQuad(from, to) {
  const [a, b, c, d, e, f, g, h] = rectToQuad(1, 1, from)
  // Inverse of the unit-square → from matrix (adjugate; scale cancels out).
  const inv = [
    e - f * h, c * h - b, b * f - c * e,
    f * g - d, a - c * g, c * d - a * f,
    d * h - e * g, b * g - a * h, a * e - b * d,
  ]
  const m = rectToQuad(1, 1, to)
  const out = []
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 3; col++) {
      out.push(m[r * 3] * inv[col] + m[r * 3 + 1] * inv[col + 3] + m[r * 3 + 2] * inv[col + 6])
    }
  }
  // Browsers only paint where w > 0, so scale by w at the quad itself. Dividing by the
  // last entry would flip the sign once the photo's far corner passes behind the camera.
  const w = out[6] * from[0][0] + out[7] * from[0][1] + out[8]
  return out.map((n) => n / w)
}

/**
 * Camera for one viewport size. `frame(p)` gives the CSS transforms at progress p:
 * at 0 the photo fills the viewport, at 1 the laptop's display does, so the app
 * layer (which is pinned to that display) ends up exactly at its normal place.
 */
export function createCamera(vw, vh) {
  const cover = Math.max(vw / PHOTO.width, vh / PHOTO.height)
  const portrait = vw / vh < 1

  // A tall phone viewport would look squashed across the whole display, so there
  // the app takes a centred column of it instead.
  const column = portrait ? vw / vh / SCREEN_ASPECT : 1
  const screenMap = rectToQuad(1, 1, SCREEN)
  const quad = [[0.5 - column / 2, 0], [0.5 + column / 2, 0], [0.5 + column / 2, 1], [0.5 - column / 2, 1]]
    .map((pt) => project(screenMap, pt))

  const viewport = [[0, 0], [vw, 0], [vw, vh], [0, vh]]
  const zoom0 = 1.04
  const height = (quad[3][1] - quad[0][1] + quad[2][1] - quad[1][1]) / 2
  const zoom1 = vh / (height * cover)

  // Opening shot, kept inside the photo's edges.
  const halfW = vw / 2 / (cover * zoom0)
  const halfH = vh / 2 / (cover * zoom0)
  const clamp = (v, half, size) => Math.min(size - half, Math.max(half, v))
  // Very wide viewports crop the height: tilt up there so the skills on top stay in view.
  const startY = portrait ? 966 : Math.min(990, SKILLS_TOP + halfH)
  const start = [clamp(portrait ? 1190 : 1288, halfW, PHOTO.width), clamp(startY, halfH, PHOTO.height)]
  const end = [0, 1].map((i) => quad.reduce((sum, pt) => sum + pt[i], 0) / 4)

  return {
    cover,
    portrait,
    frame(p) {
      const zoom = zoom0 * (zoom1 / zoom0) ** p
      // Panning in step with 1/zoom keeps one point still, so the photo's edges never show.
      const pan = (1 - zoom0 / zoom) / (1 - zoom0 / zoom1)
      // Phones start on a narrow slice of the photo: turn to the laptop sooner there.
      const x = lerp(start[0], end[0], portrait ? 1 - (1 - pan) ** 2.5 : pan)
      const y = lerp(start[1], end[1], pan)
      const scale = cover * zoom
      // Late in the move the camera also swings round to face the display squarely.
      const face = smoothstep(0.45, 1, p)
      const corners = quad.map(([qx, qy], i) => [
        lerp((qx - x) * scale + vw / 2, viewport[i][0], face),
        lerp((qy - y) * scale + vh / 2, viewport[i][1], face),
      ])
      const source = quad.map(([qx, qy]) => [qx * cover, qy * cover])
      return {
        photo: toCss(quadToQuad(source, corners)),
        app: toCss(rectToQuad(vw, vh, corners)),
      }
    },
  }
}
