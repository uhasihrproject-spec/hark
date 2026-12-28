import { expect, it } from "vitest"
import type { Book } from "@/types"
import { readScriptureList } from "./scripture-list"

const book = (book_number: number, name: string, abbreviation: string, chapters = 50): Book => ({
  id: book_number,
  translation_id: 1,
  book_number,
  name,
  abbreviation,
  testament: book_number < 40 ? "OT" : "NT",
  chapters,
})
const ENGLISH = [
  book(1, "Genesis", "Gen"),
  book(19, "Psalms", "Ps", 150),
  book(40, "Matthew", "Matt"),
  book(43, "John", "John"),
  book(45, "Romans", "Rom"),
  book(62, "1 John", "1John"),
  book(65, "Jude", "Jude", 1),
]
const TWI = [book(43, "Yohane", "Yoh"), book(1, "Gyenesis", "Gye")]

/** "John 3 16-18,20 NIV", or "? words" for a piece that wasn't read. */
const read = (text: string, books: Book[][] = [ENGLISH]) =>
  readScriptureList(text, books).map(({ text, passage: p }) =>
    p
      ? [
          p.book.name,
          p.chapter,
          p.runs.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(),
          p.version,
        ]
          .filter(Boolean)
          .join(" ")
      : `? ${text}`,
  )

it("reads one scripture on each line, with a Bible after any of them", () => {
  expect(
    read("John 3:16-18 NIV\n\nRomans 8:28 (KJV)\nPsalm 23\nMatt 5:3, 5 and 9 New King James"),
  ).toEqual(["John 3 16-18 NIV", "Romans 8 28 KJV", "Psalms 23", "Matthew 5 3,5,9 New King James"])
})

it("reads several on one line", () => {
  expect(read("John 3:16; Romans 8:1, 28 NIV; 1 John 4:8")).toEqual([
    "John 3 16",
    "Romans 8 1,28 NIV",
    "1 John 4 8",
  ])
  expect(read("John 3:16, Romans 8:1 and 1 John 4:8, NIV")).toEqual([
    "John 3 16",
    "Romans 8 1",
    "1 John 4 8 NIV",
  ])
  expect(read("Psalm 23, 24")).toEqual(["Psalms 23", "Psalms 24"])
})

it("takes the ways people type one", () => {
  expect(
    read("- jn 3 verse 16\n• John chapter 3 vs 16 – 18\nRom 8.28\nJude 3-5\nJohn 3:16b"),
  ).toEqual(["John 3 16", "John 3 16-18", "Romans 8 28", "Jude 1 3-5", "John 3 16"])
  expect(read("Main text: John 3:16")).toEqual(["John 3 16"])
})

it("drops numbers that count the lines, and keeps the ones that name a book", () => {
  expect(read("1. John 3:16\n2. Romans 8:1")).toEqual(["John 3 16", "Romans 8 1"])
  expect(read("1) John 3:16")).toEqual(["John 3 16"])
  expect(read("Romans 8:1\n1 John 4:8")).toEqual(["Romans 8 1", "1 John 4 8"])
})

it("gives back what it can't read, as it was typed", () => {
  expect(read("Opening prayer\nJohn 3:16\nHezekiah 4:2\nJohn 0:3\nJohn 3:16-4:2")).toEqual([
    "? Opening prayer",
    "John 3 16",
    "? Hezekiah 4:2",
    "? John 0:3",
    "? John 3:16-4:2",
  ])
  expect(read(" \n;\n")).toEqual([])
})

it("reads a list in English while the church's Bible has other names", () => {
  expect(read("Yohane 3:16\nRomans 8:1", [TWI, ENGLISH])).toEqual(["Yohane 3 16", "Romans 8 1"])
})
