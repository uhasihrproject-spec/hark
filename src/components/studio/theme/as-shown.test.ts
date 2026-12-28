// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { BUILTIN_THEMES } from "@/lib/builtin-themes"
import { computeVerseLayoutMetrics } from "@/lib/verse-renderer"
import { slidesForItem } from "@/lib/schedule-slides"
import { useSettingsStore } from "@/stores/settings-store"
import type { ScriptureScheduleItem } from "@/types/schedule"
import type { VerseRenderData } from "@/types/broadcast"
import { asShown, fitShown } from "./as-shown"
import { SAMPLES } from "./samples"
import { themeUi } from "./studio-ui"

const theme = BUILTIN_THEMES[0]!
const [john, , wept] = SAMPLES.map((s) => s.verse) as [VerseRenderData, unknown, VerseRenderData]
const metrics = (verse: VerseRenderData) =>
  computeVerseLayoutMetrics(document.createElement("canvas").getContext("2d")!, theme, verse)

afterEach(() => useSettingsStore.setState({ fillScreen: true }))

describe("asShown", () => {
  it("gives a verse the size the room gets", () => {
    const item: ScriptureScheduleItem = {
      id: "j",
      kind: "scripture",
      source: "manual",
      confidence: 1,
      addedAt: 0,
      reference: "John 3:16",
      verses: [
        {
          id: 1,
          translation_id: 1,
          book_number: 43,
          book_name: "John",
          book_abbreviation: "Jn",
          chapter: 3,
          verse: 16,
          text: john.segments[0]!.text,
        },
      ],
    }
    const [slide] = slidesForItem(item, theme, undefined, {
      screen: theme.resolution,
      large: true,
      fill: true,
    })
    expect(asShown(theme, john).textScale).toBe(slide!.render.textScale)
    expect(asShown(theme, wept).textScale).toBeGreaterThan(asShown(theme, john).textScale!)
  })

  it("leaves a verse alone with Fill the screen off", () => {
    useSettingsStore.setState({ fillScreen: false })
    expect(asShown(theme, john)).toBe(john)
  })

  it("gives every slide of the hymn one size and its title slide none", () => {
    const slide = (kind: "title" | "verse", text: string): VerseRenderData => ({
      reference: "HYMN 1",
      segments: [{ text }],
      song: { title: "Praise", number: 1, kind } as VerseRenderData["song"],
    })
    const [title, one, two] = [
      slide("title", ""),
      slide("verse", "Praise Him"),
      slide("verse", "Praise to the Lord, the Almighty, the King of creation!"),
    ]
    const before = themeUi.get().samples
    themeUi.set({
      samples: [title, one, two].map((verse, i) => ({ id: `${i}`, name: "", chip: "", verse })),
    })
    expect(asShown(theme, title)).toBe(title)
    expect(asShown(theme, one).textScale).toBe(asShown(theme, two).textScale)
    themeUi.set({ samples: before })
  })
})

describe("fitShown", () => {
  it("says the theme's size and the size on the screen", () => {
    const big = asShown(theme, wept)
    expect(fitShown(theme, big, metrics(big))).toEqual({ layout: 72, size: 180, overflow: false })
    expect(fitShown(theme, wept, metrics(wept))).toBeNull()
  })
})
