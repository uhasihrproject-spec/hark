import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useScheduleStore } from "@/stores/schedule-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"
import type { Verse } from "@/types"
import { startShownPassages } from "./shown-passages"

type Item = ReturnType<typeof useScheduleStore.getState>["liveItem"]
const verses = [{ verse: 16 } as Verse]
const scripture = { kind: "scripture", verses } as Item
const song = { kind: "song" } as Item
const show = (liveItem: Item, at: number) => {
  vi.setSystemTime(at)
  useScheduleStore.setState({ liveItem })
}

let stop = () => {}
beforeEach(() => {
  vi.useFakeTimers()
  useScheduleStore.setState({ liveItem: null })
  useSermonNotesStore.setState({ shown: [] })
  stop = startShownPassages()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})

it("remembers when a scripture went up, and when something else took its place", () => {
  show(scripture, 100)
  expect(useSermonNotesStore.getState().shown).toEqual([{ verses, at: 100 }])
  show(song, 200)
  show(null, 300)
  show({ ...scripture } as Item, 400)
  show({ ...scripture } as Item, 500)
  expect(useSermonNotesStore.getState().shown).toEqual([
    { verses, at: 100, until: 200 },
    { verses, at: 400, until: 500 },
    { verses, at: 500 },
  ])
})
