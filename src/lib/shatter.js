import gsap from 'gsap'

// Cuts a square into shards around the point that was hit, as clip-path polygons (in %).
// Points run round the edge, corners included, so together the shards cover the square.
function cutShards(hitX, hitY) {
  const jitter = () => (Math.random() - 0.5) * 16
  const edge = []
  const sides = [(t) => [t, 0], (t) => [100, t], (t) => [100 - t, 100], (t) => [0, 100 - t]]
  for (const side of sides) edge.push(side(0), side(50 + jitter() * 1.5))
  const middle = edge.map(([x, y]) => {
    const t = 0.38 + Math.random() * 0.22
    return [hitX + (x - hitX) * t, hitY + (y - hitY) * t]
  })
  return edge.flatMap((point, i) => {
    const next = (i + 1) % edge.length
    return [
      [[hitX, hitY], middle[i], middle[next]],
      [middle[i], point, edge[next], middle[next]],
    ]
  })
}

/**
 * Breaks `tile` like glass at the hit point (0 to 100 across and down), lets the pieces
 * fall, then flies them back together. Shows `label` in the gap meanwhile, or the picture
 * at `image`, which stays a little longer.
 */
export function shatter(tile, hitX, hitY, label, image) {
  if (tile.dataset.broken) return
  tile.dataset.broken = 'true'

  const size = tile.offsetWidth
  const hold = image ? 1.1 : 0
  const layer = document.createElement('div')
  layer.className = 'shatter-layer'
  const name = document.createElement(image ? 'img' : 'span')
  name.className = image ? 'shatter-image' : 'shatter-name'
  if (image) name.src = image
  else name.textContent = label
  const ring = document.createElement('i')
  ring.className = 'shatter-ring'
  ring.style.left = `${hitX}%`
  ring.style.top = `${hitY}%`
  layer.append(ring, name)

  const shards = cutShards(hitX, hitY).map((points) => {
    const shard = tile.cloneNode(true)
    shard.style.clipPath = `polygon(${points.map(([x, y]) => `${x}% ${y}%`).join(',')})`
    const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length
    const cy = points.reduce((sum, [, y]) => sum + y, 0) / points.length
    shard.style.transformOrigin = `${cx}% ${cy}%`
    layer.append(shard)
    const angle = Math.atan2(cy - hitY, cx - hitX) + (Math.random() - 0.5) * 0.5
    const reach = size * (0.55 + Math.random() * 0.85)
    return { shard, x: Math.cos(angle) * reach, y: Math.sin(angle) * reach }
  })
  tile.parentElement.append(layer)
  tile.style.visibility = 'hidden'

  const timeline = gsap.timeline({
    onComplete() {
      layer.remove()
      tile.style.visibility = ''
      delete tile.dataset.broken
      gsap.fromTo(tile, { scale: 1.12 }, { scale: 1, duration: 0.5, ease: 'back.out(3)', clearProps: 'scale' })
    },
  })
  timeline
    .fromTo(ring, { scale: 0, opacity: 1 }, { scale: 1, opacity: 0, duration: 0.55, ease: 'power2.out' }, 0)
    .fromTo(name, { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.3, ease: 'back.out(2)' }, 0.12)
    .to(name, { opacity: 0, duration: 0.2 }, 1.5 + hold)
  for (const { shard, x, y } of shards) {
    const spin = (most) => (Math.random() - 0.5) * 2 * most
    timeline
      .to(shard, { x, rotation: spin(150), rotationX: spin(50), rotationY: spin(50), duration: 1.1, ease: 'power3.out' }, 0)
      .to(shard, { y: y - size * 0.15, duration: 0.45, ease: 'power3.out' }, 0)
      .to(shard, { y: y + size * 0.45, duration: 0.75 + hold, ease: 'power1.in' }, 0.45)
      .to(shard, { x: 0, y: 0, rotation: 0, rotationX: 0, rotationY: 0, duration: 0.6, ease: 'power3.inOut' }, 1.35 + hold + Math.random() * 0.15)
  }
}

/** Knocks the tiles around a break away from it; they swing back into place. */
export function shockwave(source, tiles) {
  const from = source.getBoundingClientRect()
  for (const tile of tiles) {
    if (tile === source || tile.dataset.broken) continue
    const rect = tile.getBoundingClientRect()
    if (!rect.width) continue
    const dx = rect.left + rect.width / 2 - from.left - from.width / 2
    const dy = rect.top + rect.height / 2 - from.top - from.height / 2
    const distance = Math.hypot(dx, dy) || 1
    const push = Math.max(0, 1 - distance / (from.width * 4)) * from.width * 0.35
    if (push < 1) continue
    gsap.timeline({ defaults: { overwrite: 'auto' } })
      .to(tile, { x: (dx / distance) * push, y: (dy / distance) * push, duration: 0.18, ease: 'power2.out' })
      .to(tile, { x: 0, y: 0, duration: 1, ease: 'elastic.out(1, 0.4)' })
  }
}
