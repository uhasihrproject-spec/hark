/**
 * The slide that holds the code for a sermon's notes. The code is one shape,
 * drawn on whole pixels, so it stays sharp on any screen and in the NDI feed.
 */
import { deckMaster, roleElement } from "@/lib/summary-theme"
import type { Presentation, ShapeElement, SlideMaster, TextElement } from "@/types"

/** A QR code from Rust: how many squares a side, and each row's dark runs. */
export interface QrSquares {
  size: number
  runs: [x: number, y: number, len: number][]
}

/** Phones need this much white around a code, in squares. */
const QUIET = 4
const HEADING = "Scan for today's notes"
/** Average glyph width as a share of the font size, generous so wide text still fits. */
const GLYPH_W = 0.6

const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`

/**
 * The code's dark squares as path data. Where a run has dark under it, a small
 * bridge crosses the join, or a screen that scales the slide shows a thin
 * white line there.
 */
export function codePath({ runs }: QrSquares, square: number): string {
  const s = square
  return runs
    .flatMap(([x, y, len]) => [
      box(x * s, y * s, len * s, s),
      ...runs.flatMap(([x2, y2, len2]) => {
        const from = Math.max(x, x2)
        const to = Math.min(x + len, x2 + len2)
        return y2 === y + 1 && to > from
          ? [box(from * s, y2 * s - s / 4, (to - from) * s, s / 2)]
          : []
      }),
    ])
    .join("")
}

/** One slide: the heading, the code on white, and the address for a phone that can't scan. */
export function notesDeck(o: {
  id: string
  title: string
  url: string
  qr: QrSquares
  master: SlideMaster
  size: { w: number; h: number }
  now: number
}): Presentation {
  const { w, h } = o.size
  const look: Partial<TextElement> = roleElement(o.master, "summaryPoint") ?? o.master.textDefaults
  const address = o.url.replace(/^https?:\/\//, "")

  const squares = o.qr.size + QUIET * 2
  const square = Math.max(1, Math.floor(Math.min(0.58 * h, 0.8 * w) / squares))
  const side = square * squares
  const heading = Math.round(Math.min(0.075 * h, (0.9 * w) / (HEADING.length * GLYPH_W)))
  const small = Math.round(Math.min(0.042 * h, (0.9 * w) / (address.length * GLYPH_W)))
  const gap = Math.round(0.045 * h)
  const headingH = Math.round(heading * 1.3)
  const smallH = Math.round(small * 1.4)
  const top = Math.round((h - headingH - side - smallH - gap * 2) / 2)
  const left = Math.round((w - side) / 2)
  const codeTop = top + headingH + gap

  const text = (id: string, y: number, boxH: number, fontSize: number, words: string) =>
    ({
      id: `${o.id}-${id}`,
      type: "text",
      x: Math.round(0.05 * w),
      y,
      w: Math.round(0.9 * w),
      h: boxH,
      rotation: 0,
      opacity: 1,
      zIndex: 3,
      text: words,
      fontFamily: look.fontFamily ?? "Inter, sans-serif",
      fontSize,
      fontWeight: 600,
      color: look.color ?? "#ffffff",
      italic: false,
      underline: false,
      align: "center",
      vAlign: "middle",
      lineHeight: 1.2,
      letterSpacing: 0,
      list: "none",
      shadow: null,
      outline: null,
    }) satisfies TextElement
  const shape = (
    id: string,
    at: Pick<ShapeElement, "shape" | "x" | "y" | "w" | "h" | "zIndex">,
  ) => ({
    id: `${o.id}-${id}`,
    type: "shape" as const,
    rotation: 0,
    opacity: 1,
    stroke: "#000000",
    strokeWidth: 0,
    radius: 0,
    ...at,
  })
  const inner = o.qr.size * square

  return {
    id: o.id,
    title: `Notes code · ${o.title}`,
    size: o.size,
    // The theme's own decorations stay off, so nothing can sit on the code.
    master: { ...structuredClone(deckMaster(o.master)), elements: [] },
    slides: [
      {
        id: `${o.id}-code`,
        background: structuredClone(o.master.background),
        elements: [
          text("heading", top, headingH, heading, HEADING),
          {
            ...shape("card", { shape: "rect", x: left, y: codeTop, w: side, h: side, zIndex: 1 }),
            fill: "#ffffff",
            radius: square * 2,
          },
          {
            ...shape("squares", {
              shape: "path",
              x: left + QUIET * square,
              y: codeTop + QUIET * square,
              w: inner,
              h: inner,
              zIndex: 2,
            }),
            fill: "#000000",
            path: codePath(o.qr, square),
            alt: `A code that opens ${address}`,
          },
          text("address", codeTop + side + gap, smallH, small, address),
        ],
      },
    ],
    createdAt: o.now,
    updatedAt: o.now,
  }
}
