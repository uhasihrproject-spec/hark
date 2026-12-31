import { slideWords } from "@/lib/stage-text"
import type { SlideElement } from "@/types/presentation"

/** Kit text boxes that together make one series title, read as one caption. */
const LOCKUP_NAMES = new Set(["Series title", "Series title connector"])

/**
 * The caption for a slide in the strip and grid: its first line of text, cut
 * past `most` letters.
 */
export function slideTitle(elements: SlideElement[], most = 24): string {
  const cut = (s: string) => (s.length > most ? `${s.slice(0, most - 1)}…` : s)
  const texts = slideWords(elements).sort((a, b) => a.el.y - b.el.y || b.fontSize - a.fontSize)
  const lockup = texts.filter((w) => w.el.name && LOCKUP_NAMES.has(w.el.name))
  if (lockup.length > 1) {
    const ordered = [...lockup].sort(({ el: a }, { el: b }) =>
      Math.abs(a.y - b.y) < 30 ? a.x - b.x : a.y - b.y,
    )
    const raw = ordered.map((w) => w.text.trim()).join(" ")
    return cut(raw.replace(/^[a-z]/, (c) => c.toUpperCase()))
  }
  // The biggest text near the top usually names the slide.
  const best = [...texts].sort((a, b) => b.fontSize - a.fontSize)[0] ?? texts[0]
  if (!best) return "Untitled"
  return cut(best.text.trim().split("\n")[0]!)
}
