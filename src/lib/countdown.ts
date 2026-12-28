/** Format remaining milliseconds as `m:ss` (or `h:mm:ss` past an hour). */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = s.toString().padStart(2, "0")
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${ss}`
  return `${m}:${ss}`
}

/**
 * Keep the time left written in `el`, waking once a second. It goes straight
 * into the node, so nothing renders for it. Returns what stops it.
 */
export function showTimeLeft(
  el: HTMLElement,
  endsAtEpochMs: number,
  onEnd?: () => void,
): () => void {
  let timer: ReturnType<typeof setTimeout>
  const tick = () => {
    const remaining = endsAtEpochMs - Date.now()
    el.textContent = formatRemaining(remaining)
    if (remaining <= 0) return onEnd?.()
    // Wake just after the next whole second flips, matching formatRemaining's ceil.
    timer = setTimeout(tick, (remaining % 1000 || 1000) + 5)
  }
  tick()
  return () => clearTimeout(timer)
}
