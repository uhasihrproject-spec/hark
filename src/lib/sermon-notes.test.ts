import { describe, expect, it } from "vitest"
import type { DetectionResult, Translation, Verse } from "@/types"
import { dayOf, LIMITS, noteRows, notesRequest, wordsOf } from "./sermon-notes"

const KJV = { id: 1, abbreviation: "KJV", is_copyrighted: false } as Translation
const NEW = { id: 2, abbreviation: "NEW", is_copyrighted: true } as Translation

const verse = (n: number, o: Partial<Verse> = {}): Verse => ({
  id: n,
  translation_id: 1,
  book_number: 43,
  book_name: "John",
  book_abbreviation: "John",
  chapter: 3,
  verse: n,
  text: `Words of ${n}.`,
  ...o,
})
const heard = (o: Partial<DetectionResult>): DetectionResult => ({
  verse_ref: "Psalms 23:1",
  verse_text: "The LORD is my shepherd.",
  book_name: "Psalms",
  book_number: 19,
  chapter: 23,
  verse: 1,
  confidence: 1,
  source: "direct",
  auto_queued: false,
  transcript_snippet: "",
  is_chapter_only: false,
  translation_id: 1,
  ...o,
})
const rows = (o: Partial<Parameters<typeof noteRows>[0]>) =>
  noteRows({
    shown: [],
    planned: [],
    heard: [],
    heardAt: {},
    startedAt: 100,
    endedAt: null,
    translations: [KJV, NEW],
    ...o,
  })

describe("the scriptures to choose from", () => {
  it("ticks what was on screen during the sermon, and lists the rest after it", () => {
    const list = rows({
      shown: [
        { verses: [verse(1, { chapter: 1 })], at: 50, until: 90 },
        { verses: [verse(16)], at: 150 },
      ],
      planned: [[verse(5, { chapter: 5 })]],
      heard: [heard({})],
      heardAt: { "Psalms 23:1": 160 },
    })
    expect(list.map((r) => [r.reference, r.used])).toEqual([
      ["John 3:16", true],
      ["John 1:1", false],
      ["John 5:5", false],
      ["Psalms 23:1", false],
    ])
    expect(list[0]).toMatchObject({ version: "KJV", text: "Words of 16." })
  })

  it("leaves what went up after the sermon unticked", () => {
    const list = rows({
      endedAt: 200,
      shown: [
        { verses: [verse(16)], at: 150, until: 250 },
        { verses: [verse(1, { chapter: 1 })], at: 210 },
      ],
    })
    expect(list.map((r) => [r.reference, r.used])).toEqual([
      ["John 3:16", true],
      ["John 1:1", false],
    ])
  })

  it("ticks a verse shown before the sermon that was still up when it began", () => {
    const list = rows({
      shown: [
        { verses: [verse(1, { chapter: 1 })], at: 50, until: 90 },
        { verses: [verse(16)], at: 90, until: 150 },
      ],
    })
    expect(list.map((r) => [r.reference, r.used])).toEqual([
      ["John 3:16", true],
      ["John 1:1", false],
    ])
  })

  it("joins verses stepped through one at a time, even when the middle one comes last", () => {
    const list = rows({
      shown: [
        { verses: [verse(16)], at: 110 },
        { verses: [verse(18)], at: 120 },
        { verses: [verse(17)], at: 130 },
      ],
    })
    expect(list).toHaveLength(1)
    expect(list[0]!.text).toBe("16 Words of 16. 17 Words of 17. 18 Words of 18.")
  })

  it("keeps two Bibles apart", () => {
    const list = rows({
      shown: [
        { verses: [verse(16)], at: 110 },
        { verses: [verse(16, { translation_id: 2 })], at: 120 },
      ],
    })
    expect(list.map((r) => r.version)).toEqual(["KJV", "NEW"])
  })

  it("never holds the words of a Bible under copyright, or of one Hark doesn't know", () => {
    const list = rows({
      shown: [
        { verses: [verse(16, { translation_id: 2 })], at: 110 },
        { verses: [verse(16, { translation_id: 9, chapter: 4 })], at: 120 },
      ],
      heard: [
        heard({ translation_id: 2 }),
        heard({ verse_ref: "Psalms 24:1-3", chapter: 24, verse_end: 3, translation_id: 2 }),
      ],
      heardAt: { "Psalms 23:1": 130, "Psalms 24:1-3": 140 },
    })
    expect(list).toHaveLength(4)
    expect(list.every((r) => r.text === null && r.read === null)).toBe(true)
  })

  it("leaves out a heard verse that is listed already, or was heard before the sermon", () => {
    const list = rows({
      shown: [{ verses: [verse(16), verse(17)], at: 110 }],
      heard: [
        heard({
          verse_ref: "John 3:17",
          book_name: "John",
          book_number: 43,
          chapter: 3,
          verse: 17,
        }),
        heard({}),
      ],
      heardAt: { "John 3:17": 120, "Psalms 23:1": 20 },
    })
    expect(list).toHaveLength(1)
  })

  it("asks for the words of a heard range, and names a chapter on its own", () => {
    const list = rows({
      heard: [
        heard({ verse_ref: "Psalms 23:1-3", verse_end: 3 }),
        heard({ verse_ref: "Psalms 24", chapter: 24, is_chapter_only: true }),
      ],
      heardAt: { "Psalms 23:1-3": 110, "Psalms 24": 120 },
    })
    expect(list[0]).toMatchObject({
      reference: "Psalms 23:1–3",
      text: null,
      read: { translationId: 1, book: 19, chapter: 23, from: 1, to: 3 },
    })
    expect(list[1]).toMatchObject({ reference: "Psalms 24", text: null, read: null })
  })
})

describe("what is sent", () => {
  it("fits the limits and drops control characters, but keeps line breaks", () => {
    const sent = notesRequest({
      title: ` ${"a".repeat(300)}`,
      startedAt: 0,
      points: ["One\u0000\ttwo\nthree\u0085", "  ", "😀".repeat(LIMITS.point + 5)],
      scriptures: Array.from({ length: 70 }, () => ({
        reference: "John 3:16",
        version: "",
        text: null,
      })),
    })
    expect([...sent.title]).toHaveLength(LIMITS.title)
    expect(sent.points[0]).toBe("One  two\nthree")
    expect(sent.points).toHaveLength(2)
    expect([...sent.points[1]!]).toHaveLength(LIMITS.point)
    expect(sent.scriptures).toHaveLength(LIMITS.scriptures)
    expect(sent.scriptures[0]).toEqual({ reference: "John 3:16" })
  })

  it("names notes without a title", () => {
    const sent = notesRequest({ title: " ", startedAt: 0, points: ["One"], scriptures: [] })
    expect(sent.title).toBe("Sermon notes")
  })

  it("uses the day here", () => {
    expect(dayOf(new Date(2026, 0, 4, 0, 5).getTime())).toBe("2026-01-04")
    expect(dayOf(new Date(2026, 11, 27, 23, 55).getTime())).toBe("2026-12-27")
  })

  it("sends a passage too long for the page as its reference", () => {
    expect(wordsOf([verse(1, { text: "a".repeat(LIMITS.text + 1) })])).toBeNull()
  })
})
