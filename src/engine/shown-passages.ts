import { useBroadcastStore } from "@/stores/broadcast-store"
import { programShowsItem, useScheduleStore } from "@/stores/schedule-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"

/** More than a long service shows. The oldest go first. */
const KEEP = 200

/** The words of the scripture the room sees. The live item alone outlasts Blank and a countdown. */
function versesUp() {
  const { liveItem } = useScheduleStore.getState()
  return liveItem?.kind === "scripture" && programShowsItem(useBroadcastStore.getState(), liveItem)
    ? liveItem.verses
    : null
}

/**
 * Remember each scripture while it is on screen, for the sermon's notes. A
 * verse the operator typed and showed is in no other list. Returns the stop.
 */
export function startShownPassages(): () => void {
  const look = () => {
    const { shown } = useSermonNotesStore.getState()
    const last = shown.at(-1)
    const open = last && last.until === undefined ? last : null
    const up = versesUp()
    if (up === (open?.verses ?? null)) return
    const now = Date.now()
    const left = open ? [...shown.slice(0, -1), { ...open, until: now }] : shown
    useSermonNotesStore.setState({
      shown: up ? [...left, { verses: up, at: now }].slice(-KEEP) : left,
    })
  }
  const stops = [useScheduleStore.subscribe(look), useBroadcastStore.subscribe(look)]
  return () => stops.forEach((stop) => stop())
}
