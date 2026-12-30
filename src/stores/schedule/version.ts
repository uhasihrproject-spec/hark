/** Shows a verse that is already chosen in another Bible. */
import type { ScheduleItem, ScheduleSlide, ScriptureScheduleItem, Verse } from "@/types"
import { notify } from "@/engine/notify"
import { fetchChapter } from "@/lib/chapters"
import { formatPassageReference } from "@/lib/reference-parser"
import { knownTranslationAbbrev } from "@/lib/verse-item"
import { previewTicket, screenTicket, useBroadcastStore } from "@/stores/broadcast-store"
import { cueItem, liveGoto } from "./cue"
import { hasPreview, programShowsItem } from "./on-screen"
import { clamp, itemSlides } from "./slides"
import { useScheduleStore } from "./store"

/** Preview, or what the room sees. */
export type VersionSide = "preview" | "screen"

/**
 * The verses on each slide, in order. A long verse is numbered only where it
 * starts, so words without a number belong to the verse before them.
 */
function versesOnSlides(slides: readonly ScheduleSlide[]): (number | undefined)[][] {
  let last: number | undefined
  return slides.map((s) => s.render.segments.map((x) => (last = x.verseNumber ?? last)))
}

/**
 * Where a cursor at `index` goes when the passage is split again in another
 * Bible: a slide with the verse it opened on, as many pages into that verse.
 */
function samePlace(
  before: readonly ScheduleSlide[],
  index: number,
  after: readonly ScheduleSlide[],
): number {
  const old = versesOnSlides(before)
  const verse = old[index]?.[0]
  const pagesOf = (slides: (number | undefined)[][]) =>
    slides.flatMap((verses, i) => (verses.includes(verse) ? [i] : []))
  const pages = pagesOf(versesOnSlides(after))
  if (pages.length === 0) return clamp(index, 0, after.length - 1)
  return pages[clamp(pagesOf(old).indexOf(index), 0, pages.length - 1)]!
}

/** `item` with the words of `verses`, the same verses in another Bible. */
function inWordsOf(item: ScriptureScheduleItem, verses: Verse[]): ScriptureScheduleItem {
  const first = verses[0]!
  return {
    ...item,
    verses,
    // A Bible in another language names its books its own way.
    reference:
      first.book_name === item.verses[0]?.book_name
        ? item.reference
        : formatPassageReference(verses),
    translation: knownTranslationAbbrev(first.translation_id),
  }
}

/** The passage a side shows, or null when it shows none. */
export function passageOn(side: VersionSide): ScriptureScheduleItem | null {
  const { cuedItem, liveItem } = useScheduleStore.getState()
  const bs = useBroadcastStore.getState()
  const item = side === "screen" ? liveItem : cuedItem
  if (item?.kind !== "scripture" || item.verses.length === 0) return null
  return (side === "screen" ? programShowsItem(bs, item) : hasPreview(bs)) ? item : null
}

/** The last Bible picked for each side. An older pick still being read is dropped. */
const picks: Record<VersionSide, number> = { preview: 0, screen: 0 }

/**
 * Show the passage in Preview, or the one on screen, in another Bible. It
 * stays at the same verse, and its schedule row changes with it. A blank
 * screen stays blank, a Bible without every verse of it changes nothing, and
 * anything done to that side while the words are read wins. Picking the Bible
 * it is in already keeps it there.
 */
export async function switchVersion(side: VersionSide, translationId: number): Promise<void> {
  const pick = ++picks[side]
  const item = passageOn(side)
  if (!item || item.verses.every((v) => v.translation_id === translationId)) return
  const ticket = side === "screen" ? screenTicket() : previewTicket()
  const still = () => pick === picks[side] && ticket() && passageOn(side) === item
  const name = knownTranslationAbbrev(translationId) ?? "that Bible"
  const kept = `${side === "screen" ? "The screen" : "Preview"} didn't change.`
  const { book_number, chapter } = item.verses[0]!

  let words: Verse[]
  try {
    words = await fetchChapter(translationId, book_number, chapter)
  } catch {
    if (still()) {
      notify.warn(`Couldn't read ${item.reference} in ${name}`, {
        id: "switch-version",
        detail: `${kept} Try again.`,
      })
    }
    return
  }
  if (!still()) return
  const verses = item.verses.flatMap((v) => words.find((w) => w.verse === v.verse) ?? [])
  if (verses.length < item.verses.length) {
    notify.warn(`${name} doesn't have all of ${item.reference}`, {
      id: "switch-version",
      detail: `${kept} Pick another Bible.`,
    })
    return
  }

  const next = inWordsOf(item, verses)
  const { cuedIndex, liveSlideIndex } = useScheduleStore.getState()
  const from = side === "screen" ? liveSlideIndex : cuedIndex
  const index = samePlace(itemSlides(item), from, itemSlides(next))
  const renew = (row: ScheduleItem) => (row.id === item.id ? inRow(row, next) : row)
  useScheduleStore.setState((s) => ({ items: s.items.map(renew) }))
  if (side === "screen") liveGoto(next, index)
  else cueItem(next, index)
}

/** A row takes the new words only while it still holds the same verses. */
function inRow(row: ScheduleItem, next: ScriptureScheduleItem): ScheduleItem {
  if (row.kind !== "scripture" || row.verses.length !== next.verses.length) return row
  const same = row.verses.every((v, i) => {
    const to = next.verses[i]!
    return v.book_number === to.book_number && v.chapter === to.chapter && v.verse === to.verse
  })
  if (!same) return row
  const { verses, reference, translation } = next
  return { ...row, verses, reference, translation }
}
