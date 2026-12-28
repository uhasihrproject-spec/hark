/**
 * Fill the screen: the size a passage's or hymn's words draw at, chosen from
 * how many there are. It only ever makes words bigger than the size they were
 * split at, so it never adds a slide, and it travels with the slide as
 * `textScale`, so every output draws the same words at the same share.
 */
import type { BroadcastTheme, VerseRenderData, VerseSegment } from "@/types/broadcast"
import { measuringCtx, verseBox } from "./measure-canvas"
import type { VersePage } from "./passage-reflow"
import {
  blockWidths,
  fillLimit,
  rowCount,
  songFillShare,
  verseLines,
  widestWord,
} from "./verse-renderer"

/** The biggest share of the theme's size, from `from` up to `most`, a page's words fit at. */
function pageShare(
  ctx: CanvasRenderingContext2D,
  theme: BroadcastTheme,
  segments: VerseSegment[],
  from: number,
  most: number,
): number {
  const { fontSize: full, lineHeight } = theme.verseText
  const box = verseBox(theme)
  const start = full * from
  // A hair of room, so a size that comes back from a share never lands over.
  const tall = (rows: number, size: number) => rows * lineHeight * size < box.height
  // The words are measured once, at the size the page starts at. Another size
  // is tried by wrapping to a narrower box, so a long verse costs little more
  // than a short one.
  const { widths, space } = blockWidths(ctx, theme, segments, start)
  const widest = Math.max(...widths)
  const likely = (size: number) => {
    const width = (box.width * start) / size
    return widest <= width && tall(rowCount(widths, space, width), size)
  }
  const drawn = (size: number) =>
    tall(verseLines(ctx, theme, segments, box.width, size).length, size) &&
    widestWord(ctx, theme, segments, size) <= box.width
  let low = start
  let high = Math.floor(Math.min(full * most, fillLimit(theme, full, box.height)))
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (likely(mid)) low = mid
    else high = mid - 1
  }
  // The size is a close guess, so the words are measured as they will draw.
  while (low > start && !drawn(low)) low = Math.max(start, low - 1)
  return low / full
}

/**
 * A passage's pages with each one's words as big as fit. The parts of a long
 * verse share one size, so it doesn't jump in the middle of a sentence.
 */
export function fillPages(theme: BroadcastTheme, pages: VersePage[]): VersePage[] {
  const ctx = measuringCtx()
  if (!ctx) return pages
  const out: VersePage[] = []
  for (let i = 0; i < pages.length; ) {
    // Only the first part of a cut verse has its number.
    let end = i + 1
    while (end < pages.length && pages[end]!.segments[0]?.verseNumber === undefined) end++
    const parts = pages.slice(i, end)
    const share = parts.reduce(
      (most, page) => pageShare(ctx, theme, page.segments, page.textScale ?? 1, most),
      Infinity,
    )
    out.push(...parts.map((page) => (share === 1 ? page : { ...page, textScale: share })))
    i = end
  }
  return out
}

/** The one size, as a share of the theme's, that all of a hymn's slides draw at. */
export function songShare(theme: BroadcastTheme, slides: VerseRenderData[], size: number): number {
  const ctx = measuringCtx()
  if (!ctx) return size
  const letters = (render: VerseRenderData) =>
    [...render.segments, ...(render.secondary?.segments ?? [])].reduce(
      (n, s) => n + s.text.length,
      0,
    )
  // The longest first. It nearly always sets the size, and the rest then only
  // need checking at it.
  const longest = [...slides].sort((a, b) => letters(b) - letters(a))
  const share = longest.reduce(
    (most, render) => songFillShare(ctx, theme, { ...render, textScale: size }, most),
    Infinity,
  )
  return Number.isFinite(share) ? share : size
}
