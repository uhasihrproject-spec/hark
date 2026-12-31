import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Translation, Verse } from "@/types"

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }))
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }))
vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn().mockResolvedValue({ get: vi.fn(), set: vi.fn(), save: vi.fn() }),
}))

import { island } from "@/engine/island"
import { forgetChapters } from "@/lib/chapters"
import { useBibleStore } from "@/stores/bible-store"
import { useBroadcastStore } from "@/stores/broadcast-store"
import { scheduleActions, useScheduleStore } from "@/stores/schedule-store"
import { programShows } from "./on-screen"
import { oneLineScriptureTheme } from "@/test/scripture-theme"

const KJV = 1
const WEB = 2
const TWI = 3
const BIBLES = [
  [KJV, "KJV"],
  [WEB, "WEB"],
  [TWI, "TWI"],
].map(
  ([id, abbreviation]) =>
    ({ id, abbreviation, title: `${abbreviation} Bible`, language: "en" }) as Translation,
)

const verse = (n: number, bible = KJV, text = `${bible} verse ${n}`): Verse => ({
  id: bible * 100 + n,
  translation_id: bible,
  book_number: 43,
  book_name: bible === TWI ? "Yohane" : "John",
  book_abbreviation: "John",
  chapter: 5,
  verse: n,
  text,
})

/** Each Bible's John 5. The WEB leaves verse 4 out, as it does. */
let chapters: Record<number, Verse[]>

const st = () => useScheduleStore.getState()
const bs = () => useBroadcastStore.getState()
const words = (side: "preview" | "program") => {
  const item = bs()[side]
  return item?.segments.map((s) => s.text).join(" ")
}
const said = () => island.get().notice?.title

beforeEach(() => {
  island.reset()
  forgetChapters()
  chapters = {
    [KJV]: [1, 2, 3, 4, 5].map((n) => verse(n)),
    [WEB]: [1, 2, 3, 5].map((n) => verse(n, WEB)),
    [TWI]: [1, 2, 3, 4, 5].map((n) => verse(n, TWI)),
  }
  invokeMock.mockReset()
  invokeMock.mockImplementation((cmd: string, args?: { translationId: number }) =>
    Promise.resolve(cmd === "get_chapter" ? chapters[args!.translationId] : undefined),
  )
  useBibleStore.setState({ translations: BIBLES, activeTranslationId: KJV })
  useScheduleStore.setState({ items: [], activeItemId: null, cuedItem: null, liveItem: null })
  bs().clearProgram()
  bs().setPreview(null)
})

describe("switching the version on screen", () => {
  it("shows the same verse in the other Bible, and leaves Preview and Hark's Bible alone", async () => {
    scheduleActions.cueVerse(verse(1), "John 5:1")
    scheduleActions.showVerse(verse(3), "John 5:3")
    await scheduleActions.switchVersion("screen", WEB)
    expect(words("program")).toBe("2 verse 3")
    expect(bs().program?.reference).toBe("John 5:3 (WEB)")
    expect(words("preview")).toBe("1 verse 1")
    expect(useBibleStore.getState().activeTranslationId).toBe(KJV)
  })

  it("goes on in the new Bible with Next", async () => {
    scheduleActions.showVerse(verse(2), "John 5:2")
    await scheduleActions.switchVersion("screen", WEB)
    scheduleActions.nextSlide()
    expect(words("program")).toBe("2 verse 3")
  })

  it("names the book as the other Bible does", async () => {
    scheduleActions.showPassage([verse(1), verse(2)], "John 5:1-2")
    await scheduleActions.switchVersion("screen", TWI)
    expect(bs().program?.reference).toBe("Yohane 5:1–2 (TWI)")
  })

  it("changes nothing when the other Bible leaves a verse out, and says so", async () => {
    scheduleActions.showPassage([verse(3), verse(4)], "John 5:3-4")
    await scheduleActions.switchVersion("screen", WEB)
    expect(words("program")).toBe("1 verse 3 1 verse 4")
    expect(said()).toBe("WEB doesn't have all of John 5:3-4")
  })

  it("changes nothing when the other Bible can't be read, and says so", async () => {
    scheduleActions.showVerse(verse(3), "John 5:3")
    invokeMock.mockRejectedValue(new Error("no file"))
    await scheduleActions.switchVersion("screen", WEB)
    expect(words("program")).toBe("1 verse 3")
    expect(said()).toBe("Couldn't read John 5:3 in WEB")
  })

  it("never lifts Blank, or undoes what was done while the words were read", async () => {
    scheduleActions.showVerse(verse(3), "John 5:3")
    const reply = scheduleActions.switchVersion("screen", WEB)
    bs().toggleBlack()
    await reply
    expect(bs().program).toBeNull()
    await scheduleActions.switchVersion("screen", WEB)
    expect(bs().program).toBeNull()

    bs().toggleBlack()
    expect(words("program")).toBe("1 verse 3")
    const late = scheduleActions.switchVersion("screen", WEB)
    scheduleActions.showVerse(verse(5), "John 5:5")
    await late
    expect(words("program")).toBe("1 verse 5")
  })

  it("leaves a countdown up", async () => {
    scheduleActions.showVerse(verse(3), "John 5:3")
    bs().startCountdown({ endsAtEpochMs: Date.now() + 60_000, message: "", onZero: "hold" })
    await scheduleActions.switchVersion("screen", WEB)
    expect(bs().programCountdown).not.toBeNull()
  })

  it("takes the last Bible picked when two are picked at once", async () => {
    scheduleActions.showVerse(verse(3), "John 5:3")
    const web: ((v: Verse[]) => void)[] = []
    invokeMock.mockImplementation((_: string, args: { translationId: number }) =>
      args.translationId === WEB
        ? new Promise((done) => web.push(done))
        : Promise.resolve(chapters[args.translationId]),
    )
    const first = scheduleActions.switchVersion("screen", WEB)
    await scheduleActions.switchVersion("screen", TWI)
    web[0]!(chapters[WEB]!)
    await first
    expect(words("program")).toBe("3 verse 3")
  })

  it("changes the schedule row it came from too", async () => {
    st().addScripture([verse(1), verse(2)], "John 5:1–2")
    st().addScripture([verse(5)], "John 5:5")
    scheduleActions.takeItem(st().items[0]!.id)
    await scheduleActions.switchVersion("screen", WEB)
    const [row, other] = st().items
    expect(row).toMatchObject({ translation: "WEB", verses: [{ text: "2 verse 1" }, {}] })
    expect(other).toMatchObject({ verses: [{ text: "1 verse 5" }] })
  })

  describe("with a passage over several slides", () => {
    // One line of the screen holds about five of these words.
    const long = (n: number, bible: number, lines: number) =>
      verse(
        n,
        bible,
        Array.from({ length: lines }, (_, i) => `b${bible}v${n}line${i}`.padEnd(38, "x")).join(" "),
      )
    beforeEach(() => {
      const theme = oneLineScriptureTheme("one-line", 40)
      useBroadcastStore.setState({ themes: [theme], scriptureThemeId: theme.id })
      chapters = {
        [KJV]: [long(1, KJV, 2), long(2, KJV, 3)],
        [WEB]: [long(1, WEB, 4), long(2, WEB, 2)],
      }
      scheduleActions.showPassage(chapters[KJV]!, "John 5:1-2")
    })

    it.each([
      [0, "b2v1line0"],
      [1, "b2v1line1"],
      [2, "b2v2line0"],
      [3, "b2v2line1"],
      [4, "b2v2line1"],
    ])("keeps the verse from slide %i", async (from, to) => {
      scheduleActions.selectSlide(from)
      expect(st().liveSlideIndex).toBe(from)
      await scheduleActions.switchVersion("screen", WEB)
      expect(words("program")).toContain(to)
      expect(words("program")!.split(" ")[0]).toContain(to)
    })
  })
})

describe("switching the version in Preview", () => {
  it("changes Preview only", async () => {
    scheduleActions.showVerse(verse(3), "John 5:3")
    scheduleActions.cueVerse(verse(3), "John 5:3")
    await scheduleActions.switchVersion("preview", WEB)
    expect(words("preview")).toBe("2 verse 3")
    expect(words("program")).toBe("1 verse 3")
    scheduleActions.commitLive()
    expect(words("program")).toBe("2 verse 3")
  })

  it("does nothing once Preview is cleared", async () => {
    scheduleActions.cueVerse(verse(3), "John 5:3")
    const late = scheduleActions.switchVersion("preview", WEB)
    scheduleActions.clearCue()
    await late
    expect(bs().preview).toBeNull()
  })
})

/** Answers the WEB when the test says so, and any other Bible at once. */
function slowWeb(): () => void {
  let answer: ((v: Verse[]) => void) | undefined
  invokeMock.mockImplementation((_: string, args: { translationId: number }) =>
    args.translationId === WEB
      ? new Promise((done) => (answer = done))
      : Promise.resolve(chapters[args.translationId]),
  )
  return () => answer!(chapters[WEB]!)
}

describe("picking the Bible that is up already", () => {
  beforeEach(() => {
    scheduleActions.showVerse(verse(3), "John 5:3")
    scheduleActions.cueVerse(verse(3), "John 5:3")
  })

  it.each([
    ["screen", "program"],
    ["preview", "preview"],
  ] as const)("keeps it on the %s when another one is still being read", async (side, frame) => {
    const answer = slowWeb()
    const web = scheduleActions.switchVersion(side, WEB)
    await scheduleActions.switchVersion(side, KJV)
    answer()
    await web
    expect(words(frame)).toBe("1 verse 3")
  })

  it("leaves the other side's pick alone", async () => {
    const answer = slowWeb()
    const web = scheduleActions.switchVersion("screen", WEB)
    await scheduleActions.switchVersion("preview", KJV)
    answer()
    await web
    expect(words("program")).toBe("2 verse 3")
    expect(words("preview")).toBe("1 verse 3")
  })
})

describe("a schedule row whose passage is on screen", () => {
  const onAir = () => programShows(bs(), st().items[0]!, st().liveSlideIndex)

  beforeEach(() => {
    st().addScripture([verse(1)], "John 5:1")
    scheduleActions.takeItem(st().items[0]!.id)
  })

  it("stays on air when the screen changes to another Bible", async () => {
    await scheduleActions.switchVersion("screen", WEB)
    expect(onAir()).toBe(true)
  })

  it("isn't on air once Preview has it in a Bible the room isn't seeing", async () => {
    scheduleActions.selectItem(st().items[0]!.id)
    expect(onAir()).toBe(true)
    await scheduleActions.switchVersion("preview", WEB)
    expect(words("preview")).toBe("2 verse 1")
    expect(words("program")).toBe("1 verse 1")
    expect(onAir()).toBe(false)
  })
})
