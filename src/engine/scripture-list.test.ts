import { beforeEach, expect, it, vi } from "vitest"

const { notify, bible } = vi.hoisted(() => ({
  notify: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
  bible: { fails: false },
}))
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(null)) }))
vi.mock("./notify", () => ({ notify }))
vi.mock("@/search/data", () => ({
  booksOf: (id: number) =>
    Promise.resolve([
      { id: 1, translation_id: id, book_number: 43, name: "John", abbreviation: "John" },
      { id: 2, translation_id: id, book_number: 19, name: "Psalms", abbreviation: "Ps" },
    ]),
}))
vi.mock("@/lib/chapters", () => ({
  fetchChapter: (translation_id: number, book_number: number, chapter: number) =>
    bible.fails
      ? Promise.reject(new Error("locked"))
      : Promise.resolve(
          Array.from({ length: 20 }, (_, i) => ({
            id: i,
            translation_id,
            book_number,
            book_name: book_number === 43 ? "John" : "Psalms",
            chapter,
            verse: i + 1,
            text: `Words ${i + 1}`,
          })),
        ),
}))

import { useBibleStore } from "@/stores/bible-store"
import { useScheduleStore } from "@/stores/schedule-store"
import { addRows, bibleNamed, readList } from "./scripture-list"

beforeEach(() => {
  vi.clearAllMocks()
  bible.fails = false
  useScheduleStore.setState({ items: [] })
  useBibleStore.setState({
    translations: [
      { id: 1, abbreviation: "KJV", title: "King James Version", language: "en" },
      { id: 2, abbreviation: "WEB", title: "World English Bible", language: "en" },
    ] as never,
    activeTranslationId: 1,
  })
})

const inSchedule = () =>
  useScheduleStore
    .getState()
    .items.map((i) => i.kind === "scripture" && [i.reference, i.verses[0]!.translation_id])

it("knows a Bible by its letters or its name", () => {
  expect(bibleNamed("web")?.id).toBe(2)
  expect(bibleNamed("King James")?.id).toBe(1)
  expect(bibleNamed("NIV")).toBeUndefined()
  expect(bibleNamed(null)).toBeUndefined()
})

it("reads each line in the Bible it names, or the chosen one", async () => {
  const rows = await readList("John 3:16-18 KJV\nPsalm 23", 2)
  expect(rows.map((r) => [r.found?.version, r.found?.verses.length, r.note])).toEqual([
    ["KJV", 3, null],
    ["WEB", 20, null],
  ])
})

it("says when another Bible stands in for one that isn't here", async () => {
  const [row] = await readList("John 3:16 NIV", 1)
  expect(row!.found?.version).toBe("KJV")
  expect(row!.note).toBe("NIV isn't on this computer, so this is KJV.")
})

it("adds nothing for verses that don't exist, words it can't read, or a Bible that won't open", async () => {
  const rows = await readList("John 3:99\nWelcome and prayer\nJohn 3:16, 99", 1)
  expect(rows.map((r) => r.found)).toEqual([null, null, null])
  expect(rows[0]!.note).toBe("KJV has no John 3:99.")
  bible.fails = true
  vi.spyOn(console, "error").mockImplementation(() => {})
  const [row] = await readList("John 3:16", 1)
  expect(row!.found).toBeNull()
  expect(row!.note).toContain("Couldn't read KJV")
})

it("adds in order, the same passage again only in another Bible", async () => {
  addRows(await readList("John 3:16\nPsalm 23:1", 1))
  addRows(await readList("John 3:16\nJohn 3:16 WEB\nnonsense", 1))
  expect(inSchedule()).toEqual([
    ["John 3:16", 1],
    ["Psalms 23:1", 1],
    ["John 3:16", 2],
  ])
  expect(notify.success).toHaveBeenLastCalledWith(
    "1 scripture added to the schedule",
    expect.objectContaining({ detail: "1 scripture was there already." }),
  )
})
