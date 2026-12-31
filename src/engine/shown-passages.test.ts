import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useBroadcastStore } from "@/stores/broadcast-store"
import { useScheduleStore } from "@/stores/schedule-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"
import type { Verse } from "@/types"
import { startShownPassages } from "./shown-passages"

type Item = ReturnType<typeof useScheduleStore.getState>["liveItem"]
const verses = [{ verse: 16 } as Verse]
const scripture = { id: "a", kind: "scripture", verses } as Item
const song = { id: "b", kind: "song" } as Item
const shown = () => useSermonNotesStore.getState().shown
/** What the room sees, by the item it came from. Blank and a countdown come from none. */
const room = (item: Item, at: number) => {
  vi.setSystemTime(at)
  useBroadcastStore.setState({ programSource: item && `${item.id}|1` })
}
const show = (item: Item, at: number) => {
  vi.setSystemTime(at)
  useScheduleStore.setState({ liveItem: item })
  room(item, at)
}

let stop = () => {}
beforeEach(() => {
  vi.useFakeTimers()
  useScheduleStore.setState({ liveItem: null })
  useBroadcastStore.setState({ programSource: null })
  useSermonNotesStore.setState({ shown: [] })
  stop = startShownPassages()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})

it("remembers when a scripture went up, and when something else took its place", () => {
  show(scripture, 100)
  expect(shown()).toEqual([{ verses, at: 100 }])
  show(song, 200)
  show(null, 300)
  show(scripture, 400)
  const more = [...verses, { verse: 17 } as Verse]
  show({ ...scripture, verses: more } as Item, 500)
  expect(shown()).toEqual([
    { verses, at: 100, until: 200 },
    { verses, at: 400, until: 500 },
    { verses: more, at: 500 },
  ])
})

it("counts only while the room sees it, though it stays the live item", () => {
  show(scripture, 100)
  room(null, 200)
  room(scripture, 300)
  expect(shown()).toEqual([
    { verses, at: 100, until: 200 },
    { verses, at: 300 },
  ])
})
