import { describe, expect, it } from "vitest"
import { ALL_BUILTIN_THEMES } from "@/lib/builtin-presentation-themes"
import { isSummaryTheme } from "@/lib/summary-theme"
import { codePath, notesDeck, type QrSquares } from "./notes-slide"

/** As big as the code for a page's address: version 3, 29 squares a side. */
const qr: QrSquares = {
  size: 29,
  runs: [
    [0, 0, 7],
    [0, 1, 1],
    [6, 1, 1],
    [28, 28, 1],
  ],
}
const url = "https://hark.example.org/n/k3v9x2m8q4ab"
const master = ALL_BUILTIN_THEMES.find(isSummaryTheme)!.master
const deck = (w: number, h: number) =>
  notesDeck({ id: "notes-1", title: "Living water", url, qr, master, size: { w, h }, now: 1 })

describe("codePath", () => {
  it("draws each run, with a bridge where dark meets dark below", () => {
    const path = codePath(qr, 8)
    expect(path.match(/M/g)).toHaveLength(6)
    expect(path).toContain("M0 0h56v8h-56z")
    expect(path).toContain("M48 6h8v4h-8z")
  })
})

describe("the code's slide", () => {
  it.each([
    [1920, 1080],
    [1366, 768],
    [1024, 768],
    [1024, 1024],
    [1080, 1920],
    [3840, 1080],
  ])("fits %i by %i, with whole-pixel squares and white all round", (w, h) => {
    const slide = deck(w, h).slides[0]!
    const at = (id: string) => slide.elements.find((e) => e.id === `notes-1-${id}`)!
    const [heading, card, code, address] = ["heading", "card", "squares", "address"].map(at)
    for (const e of slide.elements) {
      expect(e.x).toBeGreaterThanOrEqual(0)
      expect(e.y).toBeGreaterThanOrEqual(0)
      expect(e.x + e.w).toBeLessThanOrEqual(w)
      expect(e.y + e.h).toBeLessThanOrEqual(h)
    }
    const square = code!.w / qr.size
    expect(Number.isInteger(square)).toBe(true)
    expect(code!.x - card!.x).toBe(square * 4)
    expect(card!.w - code!.w).toBe(square * 8)
    expect(heading!.y + heading!.h).toBeLessThanOrEqual(card!.y)
    expect(card!.y + card!.h).toBeLessThanOrEqual(address!.y)
    // Large enough to scan from the back: over half of the height, or most of a narrow screen.
    expect(card!.w).toBeGreaterThan(Math.min(0.5 * h, 0.7 * w))
  })

  it("is black on white in every look, with nothing of the look's own over it", () => {
    const made = deck(1920, 1080)
    expect(made.master?.elements).toEqual([])
    const fills = made.slides[0]!.elements.flatMap((e) => (e.type === "shape" ? [e.fill] : []))
    expect(fills).toEqual(["#ffffff", "#000000"])
  })

  it("shows the address for a phone that can't scan", () => {
    const words = deck(1920, 1080).slides[0]!.elements.flatMap((e) =>
      e.type === "text" ? [e.text] : [],
    )
    expect(words).toEqual(["Scan for today's notes", "hark.example.org/n/k3v9x2m8q4ab"])
  })
})
