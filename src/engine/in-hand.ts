import { useBroadcastStore } from "@/stores/broadcast-store"
import { hasPreview, liveSteps, useScheduleStore } from "@/stores/schedule-store"
import { useSettingsStore } from "@/stores/settings-store"
import type { ScheduleItem, Verse } from "@/types"

/** Where a verse is, in any Bible. */
export type Place = Pick<Verse, "book_number" | "chapter" | "verse">

/** A passage that left the screen this lately is still the operator's. As long as Not now lasts. */
const JUST_SHOWN_MS = 60_000

/** The passage on screen, and those that left it lately, with when. */
let up: Verse[] | null = null
let left: { verses: Verse[]; at: number }[] = []

const versesOf = (item: ScheduleItem | null) => (item?.kind === "scripture" ? item.verses : null)

/** The passage on screen, or the one Blank holds to bring back. */
const versesUp = () => (liveSteps() ? versesOf(useScheduleStore.getState().liveItem) : null)

/** Notes each passage that leaves the screen. Returns the stop. */
export function startInHand(): () => void {
  up = versesUp()
  left = []
  return useBroadcastStore.subscribe(() => {
    const now = versesUp()
    if (now === up) return
    const at = Date.now()
    left = left.filter((l) => at - l.at < JUST_SHOWN_MS)
    if (up) left.push({ verses: up, at })
    up = now
  })
}

/**
 * The operator already has all of what was heard, so listing it or opening a
 * card would only be in their way: it is on screen, behind Blank, in Preview,
 * or left the screen in the last minute. The Bible doesn't matter. A chapter
 * alone counts when any verse of it is there. Hands-off mode changes the
 * screen without the operator, so there what left it is not in hand.
 */
export function inHand(places: Place[], chapterOnly: boolean): boolean {
  const held = [versesUp()]
  if (hasPreview(useBroadcastStore.getState()))
    held.push(versesOf(useScheduleStore.getState().cuedItem))
  if (!useSettingsStore.getState().autoTake)
    for (const l of left) if (Date.now() - l.at < JUST_SHOWN_MS) held.push(l.verses)
  return held.some((verses) =>
    places.every((p) =>
      verses?.some(
        (v) =>
          v.book_number === p.book_number &&
          v.chapter === p.chapter &&
          (chapterOnly || v.verse === p.verse),
      ),
    ),
  )
}
