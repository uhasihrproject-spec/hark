/** Reads a list of scriptures as a preacher types it: one on each line, a Bible after any of them. */
import type { Book } from "@/types"
import { readReference } from "@/lib/bible-reference"

/** One scripture of the list, or a piece of it that names no place in the Bible. */
export interface ListEntry {
  /** The words it was read from. */
  text: string
  passage: ListPassage | null
}

export interface ListPassage {
  book: Book
  chapter: number
  /** The verses, as first and last of each run. None means the whole chapter. */
  runs: [from: number, to: number][]
  /** The Bible named after it, as typed. */
  version: string | null
}

const VERSES = String.raw`\d+(?:\s*-\s*\d+)?`
const ONLY_VERSES = new RegExp(`^${VERSES}$`)
/** "18", "20-22" or "18 NIV": more verses of the reference before the comma. "1 John 4" is a new one. */
const MORE_VERSES = new RegExp(
  String.raw`^${VERSES}(?:\s+[(\[]?\p{L}(?:[\p{L}\d.-]*|[\p{L} .-]*)[)\]]?)?$`,
  "u",
)
/** A reference, then the name of a Bible, with or without brackets. */
const WITH_VERSION = /^(.*\d)\s*-?\s*[([]?(\p{L}[\p{L}\d .-]*?)[)\]]?$/u

/** Lines without their bullets. Numbers go only when they count the lines, as "1. John 3:16" may be 1 John. */
function plainLines(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•·–—]\s+|\d+\)\s*)/, "").trim())
    .filter(Boolean)
  const counted = lines.map((l) => /^(\d+)\.\s+(.*)$/.exec(l))
  return lines.length > 1 && counted.every((m, i) => m && Number(m[1]) === i + 1)
    ? counted.map((m) => m![2]!)
    : lines
}

/** The scriptures in one line: "John 3:16, 18; Romans 8:1" holds two. */
function pieces(line: string): string[] {
  const out: string[] = []
  for (const part of line.split(";")) {
    const before = out.length
    for (const raw of part.replace(/(\d)\s+(?:and|&)\s+/gi, "$1, ").split(",")) {
      const piece = raw.trim()
      if (!piece) continue
      const last = out.length > before ? out.length - 1 : -1
      if (last >= 0 && MORE_VERSES.test(piece)) out[last] += `, ${piece}`
      // "John 3:16, NIV" names the Bible after a comma.
      else if (last >= 0 && !/\d/.test(piece)) out[last] += ` ${piece}`
      else out.push(piece)
    }
  }
  return out
}

/** Read with the first set of book names that knows it: the chosen Bible's, then the others'. */
function readIn(typed: string, books: readonly Book[][]) {
  for (const names of books) {
    const ref = readReference(typed, names)
    if (ref) return ref
  }
  return null
}

/** The places in "John 3:16, 18-20", or none when any of it can't be read. */
function placesIn(typed: string, books: readonly Book[][]): Omit<ListPassage, "version">[] {
  const [first = "", ...more] = typed.split(",").map((p) => p.trim())
  const ref = readIn(first, books)
  if (!ref || !more.every((p) => ONLY_VERSES.test(p))) return []
  const { book, chapter } = ref
  if (ref.startVerse == null) {
    // "Psalm 23, 24" is two chapters.
    const chapters = [chapter, ...more.map(Number)]
    return chapters.every((n) => n >= 1)
      ? chapters.map((n) => ({ book, chapter: n, runs: [] }))
      : []
  }
  const runs = [
    [ref.startVerse, ref.endVerse ?? ref.startVerse],
    ...more.map((p) => p.split("-").map(Number)),
  ].map(([a, b = a]) => [Math.min(a!, b!), Math.max(a!, b!)] as [number, number])
  return runs.every(([from]) => from >= 1) ? [{ book, chapter, runs }] : []
}

/** Read as a reference first, so "John 3 verse 16" isn't taken for a Bible called "verse 16". */
function readPassages(typed: string, books: readonly Book[][]): ListPassage[] {
  const plain = placesIn(typed, books)
  if (plain.length > 0) return plain.map((p) => ({ ...p, version: null }))
  const named = WITH_VERSION.exec(typed)
  if (!named) return []
  const version = named[2]!.trim()
  return placesIn(named[1]!, books).map((p) => ({ ...p, version }))
}

/**
 * Every scripture in `text`, in order. `books` holds the book names of each
 * Bible to read with, the chosen one's first, so a list in English still reads
 * while the church's Bible is in Twi.
 */
export function readScriptureList(text: string, books: readonly Book[][]): ListEntry[] {
  return plainLines(text).flatMap((line) =>
    pieces(line).flatMap((piece): ListEntry[] => {
      const typed = piece
        .replace(/[–—]/g, "-")
        // "16b" is half a verse. The whole of it goes up.
        .replace(/(\d)[ab](?![\p{L}\d])/giu, "$1")
        .replace(/[.:]+$/, "")
      const found = readPassages(typed, books)
      // "Main text: John 3:16" has a label.
      const label = /^[\p{L}\s]+:\s*(?=.*\p{L}.*\d)/u.exec(typed)
      const read =
        found.length || !label ? found : readPassages(typed.slice(label[0].length), books)
      return read.length > 0
        ? read.map((passage) => ({ text: piece, passage }))
        : [{ text: piece, passage: null }]
    }),
  )
}
