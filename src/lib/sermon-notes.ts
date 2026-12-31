/**
 * The notes people get when they scan the code after a sermon: its points and
 * the scriptures that were used. Pure, so what leaves the building is easy to
 * read and to test.
 */
import { formatPassageReference } from "@/lib/reference-parser"
import type { DetectionResult, Translation, Verse } from "@/types"

/** The longest each part may be. Hark Cloud turns down anything over these. */
export const LIMITS = {
  title: 200,
  points: 40,
  point: 1000,
  scriptures: 60,
  reference: 80,
  version: 24,
  text: 6000,
}

/** A scripture that can go in the notes. */
export interface NoteRow {
  id: string
  reference: string
  /** The Bible's abbreviation, or "" when it isn't known. */
  version: string
  /** The words, when they may be passed on. */
  text: string | null
  /** The rest of a heard range, whose words are still to be read. */
  read: { translationId: number; book: number; chapter: number; from: number; to: number } | null
  /** It was on screen during the sermon, so it starts off ticked. */
  used: boolean
}

export interface NotesRequest {
  title: string
  /** YYYY-MM-DD, the day here and not in UTC. */
  preached_on: string
  points: string[]
  scriptures: { reference: string; version?: string; text?: string }[]
}

interface Passage {
  verses: Verse[]
  at: number
  used: boolean
}

const chapterOf = (v: Verse) => `${v.translation_id}:${v.book_number}:${v.chapter}`

/** Verses of one chapter that overlap or follow on, such as John 3:16 and then 3:17. */
function touches(a: Verse[], b: Verse[]): boolean {
  return a.some((x) => b.some((y) => Math.abs(x.verse - y.verse) <= 1))
}

/** Passages stepped through a verse at a time become one, where the first of them was. */
function joined(passages: Passage[]): Passage[] {
  const out: Passage[] = []
  for (const p of passages) {
    if (p.verses.length === 0) continue
    let now = p
    // A verse can close the gap between two passages, so each match is taken out and looked at again.
    for (;;) {
      const i = out.findIndex(
        (o) =>
          o.used === now.used &&
          chapterOf(o.verses[0]!) === chapterOf(now.verses[0]!) &&
          touches(o.verses, now.verses),
      )
      if (i < 0) break
      const [o] = out.splice(i, 1)
      const verses = new Map([...o!.verses, ...now.verses].map((v) => [v.verse, v]))
      now = {
        verses: [...verses.values()].sort((a, b) => a.verse - b.verse),
        at: Math.min(o!.at, now.at),
        used: now.used,
      }
    }
    out.push(now)
  }
  return out.sort((a, b) => a.at - b.at)
}

/** One verse as it is, several with their numbers. Null when it is too long to send. */
export function wordsOf(verses: Pick<Verse, "verse" | "text">[]): string | null {
  const words =
    verses.length === 1
      ? verses[0]!.text.trim()
      : verses.map((v) => `${v.verse} ${v.text.trim()}`).join(" ")
  return words && words.length <= LIMITS.text ? words : null
}

/**
 * The scriptures to choose from, oldest first: what was on screen during the
 * sermon, then what was shown before or after it, what is in the schedule and what was
 * only heard. Only the first are ticked to begin with. The words of a Bible
 * still under copyright, or one Hark doesn't know, are never in here.
 */
export function noteRows(from: {
  /** What went on screen, when, and until when, oldest first. */
  shown: { verses: Verse[]; at: number; until?: number }[]
  planned: Verse[][]
  heard: DetectionResult[]
  heardAt: Record<string, number>
  startedAt: number | null
  /** When the sermon ended, or null while it goes on. */
  endedAt: number | null
  translations: Translation[]
}): NoteRow[] {
  const start = from.startedAt ?? 0
  const end = from.endedAt ?? Infinity
  const bible = (id: number) => from.translations.find((t) => t.id === id)
  const free = (id: number) => bible(id)?.is_copyrighted === false
  const version = (id: number) => bible(id)?.abbreviation ?? ""

  const shown = joined(
    // One shown before the sermon and left up as it began was on screen during it.
    from.shown.map((s) => ({ ...s, used: (s.until ?? Infinity) > start && s.at < end })),
  )
  const during = shown.filter((p) => p.used)
  const has = (list: Passage[], book: number, chapter: number, first: number, last: number) =>
    list.some(
      ({ verses }) =>
        verses[0]!.book_number === book &&
        verses[0]!.chapter === chapter &&
        [first, last].every((n) => verses.some((v) => v.verse === n)),
    )
  const inside = (list: Passage[], verses: Verse[]) =>
    has(
      list,
      verses[0]!.book_number,
      verses[0]!.chapter,
      Math.min(...verses.map((v) => v.verse)),
      Math.max(...verses.map((v) => v.verse)),
    )

  const listed = [...during]
  const add = (p: Passage) => {
    if (p.verses.length > 0 && !inside(listed, p.verses)) listed.push(p)
  }
  shown.filter((p) => !p.used).forEach(add)
  from.planned.forEach((verses) => add({ verses, at: 0, used: false }))

  const rows: NoteRow[] = listed.map(({ verses, used }) => {
    const id = verses[0]!.translation_id
    const reference = formatPassageReference(verses)
    return {
      id: `${id}:${reference}`,
      reference,
      version: version(id),
      text: free(id) ? wordsOf(verses) : null,
      read: null,
      used,
    }
  })

  const heard = from.heard
    .filter((d) => (from.heardAt[d.verse_ref] ?? 0) >= start)
    .sort((a, b) => from.heardAt[a.verse_ref]! - from.heardAt[b.verse_ref]!)
  for (const d of heard) {
    const last = d.verse_end ?? d.verse
    if (has(listed, d.book_number, d.chapter, d.verse, last)) continue
    const chapter = `${d.book_name} ${d.chapter}`
    const id = d.translation_id
    const words = !d.is_chapter_only && free(id)
    rows.push({
      id: `heard:${d.verse_ref}`,
      reference: d.is_chapter_only
        ? chapter
        : `${chapter}:${last === d.verse ? d.verse : `${d.verse}–${last}`}`,
      version: version(id),
      text: words && last === d.verse ? wordsOf([{ verse: d.verse, text: d.verse_text }]) : null,
      read:
        words && last !== d.verse
          ? { translationId: id, book: d.book_number, chapter: d.chapter, from: d.verse, to: last }
          : null,
      used: false,
    })
  }
  return rows.filter((r, i) => rows.findIndex((x) => x.id === r.id) === i)
}

/** Without the control characters Hark Cloud turns down, and no longer than it takes. */
function clean(text: string, max: number): string {
  const plain = text.replace(/[^\P{Cc}\n]/gu, " ").trim()
  if ([...plain].length <= max) return plain
  return `${[...plain]
    .slice(0, max - 1)
    .join("")
    .trimEnd()}…`
}

/** The day at `ms` on this computer's calendar, as YYYY-MM-DD. */
export function dayOf(ms: number): string {
  const d = new Date(ms)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** What goes to Hark Cloud, inside its limits. */
export function notesRequest(notes: {
  title: string
  startedAt: number
  points: string[]
  scriptures: Pick<NoteRow, "reference" | "version" | "text">[]
}): NotesRequest {
  return {
    title: clean(notes.title, LIMITS.title) || "Sermon notes",
    preached_on: dayOf(notes.startedAt),
    points: notes.points
      .map((p) => clean(p, LIMITS.point))
      .filter(Boolean)
      .slice(0, LIMITS.points),
    scriptures: notes.scriptures.slice(0, LIMITS.scriptures).map((s) => ({
      reference: clean(s.reference, LIMITS.reference),
      ...(s.version && { version: clean(s.version, LIMITS.version) }),
      ...(s.text && { text: clean(s.text, LIMITS.text) }),
    })),
  }
}
