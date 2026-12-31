/** Fonts, text case, underlines and wrapping. */
import type { BroadcastTheme } from "@/types/broadcast"
import { phraseRows } from "../song-breaks"
import { titleCase } from "../song-style"

/** The canvas font for a text role at a given size. */
export function fontOf(
  style: { fontWeight: number; fontFamily: string; fontStyle?: string },
  size: number,
  fallback: "serif" | "sans-serif",
): string {
  const italic = style.fontStyle === "italic" ? "italic " : ""
  return `${italic}${style.fontWeight} ${size}px "${style.fontFamily}", ${fallback}`
}

/** How wide a run of text draws in the font set on the canvas. */
export type TextWidth = (text: string) => number

export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  width: TextWidth = (t) => ctx.measureText(t).width,
): string[] {
  // Honor explicit line breaks (`\n`) as hard breaks, then word-wrap each
  // segment to fit. Bible verses contain no newlines, so their wrapping is
  // unchanged; hymn stanzas use `\n` to preserve their original line layout.
  const lines: string[] = []

  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(" ")
    const first = lines.length
    let currentLine = ""

    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word

      if (width(testLine) > maxWidth && currentLine) {
        lines.push(currentLine)
        currentLine = word
      } else {
        currentLine = testLine
      }
    }

    // One word alone on the last line reads as a mistake from the pews. The
    // word before it comes down too. The number of lines stays the same.
    if (lines.length > first && !currentLine.includes(" ")) {
      const above = lines[lines.length - 1]!
      const cut = above.lastIndexOf(" ")
      const pair = `${above.slice(cut + 1)} ${currentLine}`
      if (above.slice(0, cut).includes(" ") && width(pair) <= maxWidth) {
        lines[lines.length - 1] = above.slice(0, cut)
        currentLine = pair
      }
    }

    lines.push(currentLine)
  }

  return lines
}

/**
 * {@link wrapText} for a hymn. A line too long for the screen takes the same
 * number of rows, broken where a singer would pause.
 */
export function wrapSong(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const width = (t: string) => ctx.measureText(t).width
  return text.split("\n").flatMap((line) => {
    const rows = wrapText(ctx, line, maxWidth)
    return rows.length > 1 ? phraseRows(line, rows, maxWidth, width) : rows
  })
}

export function resolveTextTransform(
  value:
    | BroadcastTheme["verseText"]["textTransform"]
    | BroadcastTheme["reference"]["textTransform"]
    | undefined,
): "none" | "uppercase" | "lowercase" | "capitalize" {
  return value ?? "none"
}

export function resolveTextDecoration(
  value:
    | BroadcastTheme["verseText"]["textDecoration"]
    | BroadcastTheme["reference"]["textDecoration"]
    | undefined,
): "none" | "underline" | "line-through" {
  return value ?? "none"
}

export function applyTextTransform(
  text: string,
  transform: "none" | "uppercase" | "lowercase" | "capitalize",
): string {
  switch (transform) {
    case "uppercase":
      return text.toUpperCase()
    case "lowercase":
      return text.toLowerCase()
    case "capitalize":
      return titleCase(text)
    case "none":
    default:
      return text
  }
}

export function drawTextDecorationLine(
  ctx: CanvasRenderingContext2D,
  decoration: "none" | "underline" | "line-through",
  color: string,
  align: "left" | "center" | "right" | "justify",
  x: number,
  y: number,
  width: number,
  fontSize: number,
  fallbackLeftX?: number,
): void {
  if (decoration === "none" || width <= 0) return
  const startX =
    align === "left"
      ? x
      : align === "center"
        ? x - width / 2
        : align === "right"
          ? x - width
          : (fallbackLeftX ?? x)
  const lineY = decoration === "underline" ? y + fontSize * 0.92 : y + fontSize * 0.52
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1, fontSize * 0.06)
  ctx.beginPath()
  ctx.moveTo(startX, lineY)
  ctx.lineTo(startX + width, lineY)
  ctx.stroke()
  ctx.restore()
}

/** How wide each word draws in the font set on the canvas. A word that comes back is measured once. */
export function wordWidths(ctx: CanvasRenderingContext2D, words: string[]): number[] {
  const seen = new Map<string, number>()
  return words.map((word) => {
    let w = seen.get(word)
    if (w === undefined) seen.set(word, (w = ctx.measureText(word).width))
    return w
  })
}

/**
 * How many lines words this wide take, breaking where {@link wrapText} does.
 * It only adds, so many widths can be tried for the cost of measuring once.
 */
export function rowCount(widths: number[], space: number, maxWidth: number): number {
  let rows = 1
  let line = -space
  for (const w of widths) {
    if (line + space + w > maxWidth && line > 0) {
      rows++
      line = w
    } else line += space + w
  }
  return rows
}

/**
 * {@link wrapText} with its lines made about as long as each other, for
 * centred words. The lines are no more in number, so nothing gets taller.
 */
export const wrapEven: typeof wrapText = (ctx, text, maxWidth) => {
  const full = wrapText(ctx, text, maxWidth)
  if (full.length < 2 || text.includes("\n")) return full
  const words = text.split(" ")
  const widths = wordWidths(ctx, words)
  const space = ctx.measureText(" ").width
  let low = Math.floor(widths.reduce((sum, w) => sum + w + space, -space) / full.length)
  let high = Math.floor(maxWidth)
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (rowCount(widths, space, mid) <= full.length) high = mid
    else low = mid + 1
  }
  const width = new Map(words.map((word, i) => [word, widths[i]!]))
  const even = wrapText(ctx, text, high, (line) =>
    line.split(" ").reduce((sum, word) => sum + width.get(word)! + space, -space),
  )
  const fits = (line: string) => ctx.measureText(line).width <= maxWidth
  return even.length <= full.length && even.every(fits) ? even : full
}
