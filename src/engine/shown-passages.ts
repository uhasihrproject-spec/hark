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
    if (liveItem === prev.liveItem || liveItem?.kind !== "scripture") return
    const passage = { verses: liveItem.verses, at: Date.now() }
    useSermonNotesStore.setState((s) => ({ shown: [...s.shown, passage].slice(-KEEP) }))
  })
}
