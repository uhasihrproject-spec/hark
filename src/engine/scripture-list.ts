/** Turns a typed list of scriptures into schedule rows. Only its dialog loads this. */
import type { ScheduleItem, Translation, Verse } from "@/types"
import { versesBetween } from "@/lib/bible-reference"
import { fold, formatPassageReference } from "@/lib/reference-parser"
import { readScriptureList, type ListPassage } from "@/lib/scripture-list"
import { booksOf } from "@/search/data"
import { fetchChapter } from "@/lib/chapters"
import { useBibleStore } from "@/stores/bible-store"
import { useScheduleStore } from "@/stores/schedule-store"
import { notify } from "./notify"

/** One line of the list, looked up. */
export interface ListRow {
  /** What it was read from. */
  text: string
  /** Null when nothing can be added for it. */
  found: { reference: string; version: string; verses: Verse[] } | null
  /** What the operator should know: why it can't be added, or that another Bible is used. */
  note: string | null
}

/** The Bible on this computer that a preacher means by "NIV" or "King James". */
export function bibleNamed(name: string | null | undefined): Translation | undefined {
  if (!name) return undefined
  const wanted = fold(name.trim())
  const { translations } = useBibleStore.getState()
  return (
    translations.find((t) => fold(t.abbreviation) === wanted) ??
    translations.find((t) => fold(t.title) === wanted) ??
    // Two letters could start half the Bibles there are.
    (wanted.length > 4 ? translations.find((t) => fold(t.title).startsWith(wanted)) : undefined)
  )
}

const label = ({ book, chapter, runs }: ListPassage) =>
  `${book.name} ${chapter}${
    runs.length ? `:${runs.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(", ")}` : ""
  }`

async function lookUp(text: string, passage: ListPassage | null, chosen: Translation) {
  const row = (note: string, found: ListRow["found"] = null): ListRow => ({ text, found, note })
  if (!passage) return row("Hark can't tell which verses these are.")
  const named = bibleNamed(passage.version)
  const bible = named ?? chosen
  const instead = `${passage.version} isn't on this computer, so this is ${bible.abbreviation}.`
  let chapter: Verse[]
  try {
    chapter = await fetchChapter(bible.id, passage.book.book_number, passage.chapter)
  } catch (e) {
    console.error("[scriptures ahead] a chapter was not read", e)
    return row(`Couldn't read ${bible.abbreviation} just now. Change the line to try again.`)
  }
  const runs = passage.runs.map(([from, to]) => versesBetween(chapter, from, to))
  const verses = passage.runs.length
    ? [...new Set(runs.flat())].sort((a, b) => a.verse - b.verse)
    : chapter
  if (verses.length === 0 || runs.some((r) => r.length === 0))
    return row(`${bible.abbreviation} has no ${label(passage)}.`)
  const found = {
    reference: formatPassageReference(verses),
    version: bible.abbreviation,
    verses,
  }
  return passage.version && !named ? row(instead, found) : { text, found, note: null }
}

/** Look up every scripture in `text`. A line that names no Bible is read in `translationId`. */
export async function readList(text: string, translationId: number): Promise<ListRow[]> {
  const { translations, activeTranslationId } = useBibleStore.getState()
  const chosen = translations.find((t) => t.id === translationId) ?? translations[0]
  if (!chosen) return []
  const english = translations.find((t) => t.language === "en")?.id
  const ids = [...new Set([chosen.id, activeTranslationId, english ?? chosen.id])]
  const books = await Promise.all(ids.map((id) => booksOf(id)))
  return Promise.all(readScriptureList(text, books).map((e) => lookUp(e.text, e.passage, chosen)))
}

const holds = (items: ScheduleItem[], verses: Verse[]) =>
  items.some(
    (i) =>
      i.kind === "scripture" &&
      i.verses.length === verses.length &&
      i.verses.every((v, n) => {
        const w = verses[n]!
        return (
          v.translation_id === w.translation_id &&
          v.book_number === w.book_number &&
          v.chapter === w.chapter &&
          v.verse === w.verse
        )
      }),
  )

const scriptures = (n: number) => (n === 1 ? "1 scripture" : `${n} scriptures`)

/**
 * Put the rows at the end of the schedule, in their order. The same passage in
 * another Bible is a row of its own, as the preacher asked for both.
 */
export function addRows(rows: readonly ListRow[]): void {
  let added = 0
  let had = 0
  for (const { found } of rows) {
    if (!found) continue
    const { items, addScripture } = useScheduleStore.getState()
    if (holds(items, found.verses)) {
      had++
      continue
    }
    addScripture(found.verses, found.reference, { source: "manual", confidence: 1, again: true })
    added++
  }
  const already = had > 0 ? `${scriptures(had)} ${had === 1 ? "was" : "were"} there already.` : ""
  if (added > 0)
    notify.success(`${scriptures(added)} added to the schedule`, {
      id: "scripture-list",
      detail: already || undefined,
    })
  else notify.info("Already in the schedule", { id: "scripture-list", detail: already })
}
