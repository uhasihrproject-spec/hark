// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import type { BroadcastTheme } from "@/types/broadcast"
import type { ScriptureScheduleItem, SongScheduleItem } from "@/types/schedule"
import { BUILTIN_THEMES } from "./builtin-themes"
import { slidesForItem, themeForScreen, type SlideFit } from "./schedule-slides"
import { SCREEN_SHAPES } from "./screen-geometry"
import { SONG_LAYOUTS, songDesignOf } from "./song-style"
import { computeVerseLayoutMetrics, wrapText } from "./verse-renderer"
import { composeBlockText } from "./verse-drawing/measure"
import { wrapEven } from "./verse-drawing/words"

// Sizes come from measuring the words, so this runs where there's a canvas.
const ctx = () => document.createElement("canvas").getContext("2d")!
const WIDE = { width: 1920, height: 1080 }
const [CLASSIC, LIGHT, LOWER] = BUILTIN_THEMES as [BroadcastTheme, BroadcastTheme, BroadcastTheme]

const WEPT = "Jesus wept."
const LOVED =
  "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life."
const ESTHER =
  "Then were the king’s scribes called at that time in the third month, that is, the month Sivan, on the three and twentieth day thereof; and it was written according to all that Mordecai commanded unto the Jews, and to the lieutenants, and the deputies and rulers of the provinces which are from India unto Ethiopia, an hundred twenty and seven provinces, unto every province according to the writing thereof, and unto every people after their language, and to the Jews according to their writing, and according to their language."

const passage = (...texts: string[]): ScriptureScheduleItem => ({
  id: "p",
  kind: "scripture",
  source: "manual",
  confidence: 1,
  addedAt: 0,
  reference: "John 3:1",
  verses: texts.map((text, i) => ({
    id: i + 1,
    translation_id: 1,
    book_number: 43,
    book_name: "John",
    book_abbreviation: "Jn",
    chapter: 3,
    verse: i + 1,
    text,
  })),
})

const fit = (over: Partial<SlideFit> = {}): SlideFit => ({
  screen: WIDE,
  large: true,
  fill: true,
  ...over,
})
type Slides = ReturnType<typeof slidesForItem>
const scales = (slides: Slides) => slides.map((s) => s.render.textScale ?? 1)
const words = (slides: Slides) =>
  slides.flatMap((s) => s.render.segments.flatMap((g) => g.text.split(/\s+/))).join(" ")

describe("Fill the screen on scripture", () => {
  const size = (text: string, theme = CLASSIC, over: Partial<SlideFit> = {}) =>
    scales(slidesForItem(passage(text), theme, undefined, fit(over)))[0]! * theme.verseText.fontSize

  it("picks the size from how many words there are, up to a sixth of the screen", () => {
    expect(size(WEPT)).toBe(180)
    expect(size(LOVED)).toBeLessThan(size(WEPT))
    expect(size(LOVED)).toBeGreaterThan(CLASSIC.verseText.fontSize)
    expect(size(ESTHER)).toBeLessThan(size(LOVED))
    expect(size(ESTHER)).toBeGreaterThanOrEqual(CLASSIC.verseText.fontSize)
  })

  it("keeps the theme's size when it's off", () => {
    expect(size(WEPT, CLASSIC, { fill: false })).toBe(CLASSIC.verseText.fontSize)
  })

  it.each([
    ["Classic Dark", CLASSIC],
    ["Modern Light", LIGHT],
    ["Broadcast Overlay", LOWER],
  ])("draws %s at the chosen size, inside its text area, on every shape", (_, theme) => {
    for (const { size: screen } of SCREEN_SHAPES)
      for (const text of [WEPT, LOVED, ESTHER]) {
        const slides = slidesForItem(passage(text), theme, undefined, fit({ screen }))
        const shaped = themeForScreen(theme, screen)
        for (const s of slides) {
          const m = computeVerseLayoutMetrics(ctx(), shaped, s.render)
          expect(m.verseFontSize).toBeCloseTo(
            shaped.verseText.fontSize * (s.render.textScale ?? 1),
            5,
          )
          const [box, verse, ref] = [m.textRect, m.verseRect!, m.referenceRect!]
          expect(Math.min(verse.y, ref.y)).toBeGreaterThanOrEqual(box.y - 0.01)
          expect(Math.max(verse.y + verse.height, ref.y + ref.height)).toBeLessThanOrEqual(
            box.y + box.height + shaped.verseText.lineHeight * m.verseFontSize! * 0.5,
          )
        }
      }
  })

  it("leaves room for two lines in a lower third", () => {
    const [slide] = slidesForItem(passage(WEPT), LOWER, undefined, fit())
    const m = computeVerseLayoutMetrics(ctx(), LOWER, slide!.render)
    expect(m.verseFontSize! * LOWER.verseText.lineHeight * 2).toBeLessThanOrEqual(m.textRect.height)
  })

  it("never adds a slide or loses a word", () => {
    for (const large of [true, false]) {
      const item = passage(LOVED, WEPT, ESTHER, LOVED)
      const off = slidesForItem(item, CLASSIC, undefined, fit({ large, fill: false }))
      const on = slidesForItem(item, CLASSIC, undefined, fit({ large }))
      expect(on).toHaveLength(off.length)
      expect(words(on)).toBe(words(off))
    }
  })

  it("draws both parts of a verse cut in two at one size", () => {
    const square = { width: 1080, height: 1080 }
    const slides = slidesForItem(passage(ESTHER), CLASSIC, undefined, fit({ screen: square }))
    expect(slides.length).toBeGreaterThan(1)
    expect(new Set(scales(slides)).size).toBe(1)
  })

  it("shows the same share of the screen on a 4K output and a thumbnail", () => {
    const [slide] = slidesForItem(passage(LOVED), CLASSIC, undefined, fit())
    const at = (scale: number) =>
      computeVerseLayoutMetrics(ctx(), CLASSIC, slide!.render, { scale }).verseFontSize! / scale
    for (const scale of [2, 0.5, 160 / 1920]) expect(at(scale)).toBeCloseTo(at(1), 5)
  })
})

describe("Fill the screen on hymns", () => {
  const section = (position: number, kind: string, text: string) => ({
    position,
    label: `Part ${position}`,
    kind,
    text,
  })
  const hymn = (...sections: ReturnType<typeof section>[]) =>
    ({
      id: `h${sections.length}`,
      kind: "song",
      source: "manual",
      confidence: 1,
      addedAt: 0,
      songId: 1,
      hymnalSlug: "sda",
      number: 1,
      title: "Praise to the Lord",
      sections,
    }) as unknown as SongScheduleItem
  const SHORT = "Praise Him,\nPraise Him"
  const LONG =
    "Praise to the Lord, the Almighty, the King of creation!\nO my soul, praise Him, for He is thy health and salvation!\nAll ye who hear, now to His temple draw near;\nJoin ye in glad adoration!"
  const themed = (over: Partial<ReturnType<typeof songDesignOf>> = {}): BroadcastTheme => ({
    ...CLASSIC,
    song: { ...songDesignOf(CLASSIC), linesPerSlide: null, titleSlide: true, ...over },
  })
  const sung = (item: SongScheduleItem, theme: BroadcastTheme, over: Partial<SlideFit> = {}) =>
    slidesForItem(item, undefined, theme, fit(over))
  const drawn = (theme: BroadcastTheme, slides: Slides) =>
    slides
      .filter((s) => s.render.song?.kind !== "title")
      .map((s) => computeVerseLayoutMetrics(ctx(), theme, s.render).song!.fit!)

  it("uses one size for the whole hymn, set by its longest part", () => {
    const theme = themed()
    const mixed = drawn(
      theme,
      sung(hymn(section(1, "verse", SHORT), section(2, "verse", LONG)), theme),
    )
    const alone = drawn(theme, sung(hymn(section(1, "verse", LONG)), theme))
    const short = drawn(theme, sung(hymn(section(1, "verse", SHORT)), theme))
    expect(new Set(mixed.map((f) => f.size)).size).toBe(1)
    expect(mixed[0]!.size).toBe(alone[0]!.size)
    expect(short[0]!.size).toBeGreaterThan(mixed[0]!.size)
    expect(short[0]!.size).toBeGreaterThan(CLASSIC.verseText.fontSize)
  })

  it("leaves the title slide and the split as they were", () => {
    const theme = themed()
    const item = hymn(section(1, "verse", SHORT), section(2, "chorus", LONG))
    const on = sung(item, theme)
    const off = sung({ ...item }, theme, { fill: false })
    expect(on.map((s) => s.label)).toEqual(off.map((s) => s.label))
    expect(on[0]!.render).toEqual(off[0]!.render)
  })

  it("keeps the theme's size when the theme's own fitting is off", () => {
    const theme = themed({ autoFit: false })
    const slides = sung(hymn(section(1, "verse", SHORT)), theme)
    expect(scales(slides)).toEqual(slides.map(() => 1))
  })

  it("fits every layout and two languages, with nothing running over", () => {
    const twi = "Yi Awurade ayɛ, Ɔno na Ɔyɛ Otumfoɔ, abɔdeɛ nyinaa Hene!\nMe kra, yi N'ayɛ!"
    const sections = [section(1, "verse", SHORT), section(2, "chorus", LONG)]
    const one = hymn(...sections)
    const both = {
      ...one,
      displayMode: "both",
      pairedSections: sections.map((s) => ({ ...s, text: twi })),
      pairedLabel: "Twi Hymnal",
    } as SongScheduleItem
    for (const { id } of SONG_LAYOUTS)
      for (const { size: screen } of SCREEN_SHAPES)
        for (const item of [{ ...one }, { ...both }]) {
          const theme = themed({ layout: id, chorusLayout: null })
          const fits = drawn(themeForScreen(theme, screen), sung(item, theme, { screen }))
          for (const f of fits) expect(f.overflow, id).toBe(false)
          expect(new Set(fits.map((f) => f.size)).size, id).toBe(1)
        }
  })
})

describe("wrapEven", () => {
  // A letter is one wide.
  const flat = { measureText: (t: string) => ({ width: t.length }) } as CanvasRenderingContext2D

  it("shares the words out over no more lines than they need", () => {
    const text = "the quick brown fox jumps over the lazy dog and runs"
    const full = wrapText(flat, text, 40)
    const even = wrapEven(flat, text, 40)
    expect(even.join(" ")).toBe(text)
    expect(even).toHaveLength(full.length)
    const spread = (lines: string[]) =>
      Math.max(...lines.map((l) => l.length)) - Math.min(...lines.map((l) => l.length))
    expect(spread(even)).toBeLessThan(spread(full))
  })

  it("never leaves a verse number at the end of a line", () => {
    const text = composeBlockText(
      Array.from({ length: 12 }, (_, i) => ({ verseNumber: i + 1, text: "He is good" })),
      CLASSIC,
    )
    for (let width = 12; width < 60; width++)
      for (const line of wrapEven(flat, text, width)) expect(line).not.toMatch(/\b\d+\s*$/)
  })
})
