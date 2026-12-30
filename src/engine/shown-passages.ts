import { useScheduleStore } from "@/stores/schedule-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"

/** More than a long service shows. The oldest go first. */
const KEEP = 200

/**
 * Remember each scripture that goes on screen, for the sermon's notes. A verse
 * the operator typed and showed is in no other list. Returns the stop.
 */
export function startShownPassages(): () => void {
  return useScheduleStore.subscribe(({ liveItem }, prev) => {
    if (liveItem === prev.liveItem) return
    const now = Date.now()
    const { shown } = useSermonNotesStore.getState()
    const last = shown.at(-1)
    const left = last && !last.until ? [...shown.slice(0, -1), { ...last, until: now }] : shown
    const next =
      liveItem?.kind === "scripture"
        ? [...left, { verses: liveItem.verses, at: now }].slice(-KEEP)
        : left
    if (next !== shown) useSermonNotesStore.setState({ shown: next })
  })
}
