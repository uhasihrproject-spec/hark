import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Translation, Verse } from "@/types"

const { rust, disk } = vi.hoisted(() => ({
  rust: {
    calls: [] as { cmd: string; args: Record<string, unknown> }[],
    share: null as unknown,
    remove: null as unknown,
  },
  disk: new Map<string, unknown>(),
}))
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: Record<string, unknown>) => {
    rust.calls.push({ cmd, args })
    if (cmd === "cloud_share_notes")
      return rust.share
        ? Promise.reject(rust.share)
        : Promise.resolve({ url: "https://hark.example/n/abc", expires_at: "2099-01-01T00:00:00Z" })
    if (cmd === "cloud_remove_notes")
      return rust.remove ? Promise.reject(rust.remove) : Promise.resolve(null)
    if (cmd === "qr_squares") return Promise.resolve({ size: 21, runs: [[0, 0, 7]] })
    if (cmd === "get_chapter")
      return Promise.resolve([1, 2, 3, 4].map((n) => ({ verse: n, text: `Line ${n}.` })))
    return Promise.resolve(null)
  }),
}))
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }))
vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn(() =>
    Promise.resolve({
      get: (k: string) => Promise.resolve(disk.get(k)),
      set: (k: string, v: unknown) => Promise.resolve(void disk.set(k, v)),
      save: () => Promise.resolve(),
    }),
  ),
}))

import { useBibleStore } from "@/stores/bible-store"
import { useBroadcastStore } from "@/stores/broadcast-store"
import { useCloudStore, type CloudAccount } from "@/stores/cloud-store"
import { useDetectionStore } from "@/stores/detection-store"
import { usePresentationStore } from "@/stores/presentation-store"
import { scheduleActions, useScheduleStore } from "@/stores/schedule-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"
import { useSermonSummaryStore } from "@/stores/sermon-summary-store"
import { useSharedNotesStore } from "@/stores/shared-notes-store"
import { island } from "./island"
import { notesDraft, shareNotes, takeDownNotes } from "./share-notes"
import { startShownPassages } from "./shown-passages"

const john = {
  id: 1,
  translation_id: 1,
  book_number: 43,
  book_name: "John",
  book_abbreviation: "John",
  chapter: 3,
  verse: 16,
  text: "For God so loved the world.",
} as Verse
const sched = () => useScheduleStore.getState()
const sermon = () => useSermonSummaryStore.getState()
const sent = () =>
  rust.calls.find((c) => c.cmd === "cloud_share_notes")!.args.notes as {
    points: string[]
    scriptures: { reference: string; text?: string }[]
  }
const codeRows = () => sched().items.filter((i) => i.kind === "presentation")

beforeEach(() => {
  rust.calls = []
  rust.share = rust.remove = null
  island.reset()
  useScheduleStore.setState({
    items: [],
    cuedItem: null,
    liveItem: null,
    activeItemId: null,
    liveGap: null,
  })
  usePresentationStore.setState({ items: [] })
  useBroadcastStore.getState().clearProgram()
  scheduleActions.clearCue()
  useSermonNotesStore.setState({ open: false, shown: [] })
  useSharedNotesStore.setState({ list: [] })
  useDetectionStore.setState({ detections: [], heardAt: {} })
  useCloudStore.setState({ phase: "signedIn", account: null })
  useBibleStore.setState({
    translations: [{ id: 1, abbreviation: "KJV", is_copyrighted: false } as Translation],
  })
  sermon().reset()
  const points = ["Grace comes first.", "Prayer keeps us close."]
  sermon().applyResult(points.join("\n\n"), points, 200, Date.now(), "Grace")
  useSermonNotesStore.setState({ shown: [{ verses: [john], at: Date.now() + 1000 }] })
})

describe("sharing", () => {
  it("sends what is ticked and puts the code in Preview, never on screen", async () => {
    const draft = notesDraft()
    draft.points[1]!.on = false
    expect(await shareNotes(draft)).toBe(true)
    expect(sent()).toMatchObject({
      title: "Grace",
      points: ["Grace comes first."],
      scriptures: [{ reference: "John 3:16", version: "KJV", text: "For God so loved the world." }],
    })
    expect(codeRows()).toHaveLength(1)
    expect(sched().cuedItem).toMatchObject({ presentationId: "notes-abc" })
    expect(useBroadcastStore.getState().previewSlide?.elements).toHaveLength(4)
    const card = useBroadcastStore.getState().previewSlide?.elements[1]
    expect(card).toMatchObject({ w: 609, h: 609 })
    expect(useBroadcastStore.getState().programSlide).toBeNull()
    expect(island.get().notice?.title).toBe("The notes code is in Preview")
    await vi.waitFor(() =>
      expect(useSharedNotesStore.getState().list).toMatchObject([
        { title: "Grace", url: "https://hark.example/n/abc" },
      ]),
    )
  })

  it("leaves Preview alone when something else went there meanwhile", async () => {
    const done = shareNotes(notesDraft())
    scheduleActions.cueVerse(john, "John 3:16")
    const { previewSlide, preview } = useBroadcastStore.getState()
    expect(await done).toBe(true)
    expect(codeRows()).toHaveLength(1)
    expect(sched().cuedItem).toMatchObject({ kind: "scripture" })
    expect(useBroadcastStore.getState()).toMatchObject({ previewSlide, preview })
    expect(island.get().notice?.title).toBe("The notes code is in the schedule")
  })

  it("remembers who shared them", async () => {
    const church = { id: "7", name: "Hope" }
    useCloudStore.setState({ account: { email: "ama@example.com", church } as CloudAccount })
    const done = shareNotes(notesDraft())
    useCloudStore.setState({ account: { email: "kofi@example.com", church: null } as CloudAccount })
    await done
    await vi.waitFor(() =>
      expect(useSharedNotesStore.getState().list).toMatchObject([
        { owner: { key: "church:7", name: "Hope" } },
      ]),
    )
  })

  it("keeps one row and the same choices when the sermon is shared again", async () => {
    const draft = notesDraft()
    draft.points[1]!.on = false
    draft.scriptures[0]!.on = false
    draft.title = "Living water"
    await shareNotes(draft)
    const again = notesDraft()
    expect(again.title).toBe("Living water")
    expect(again.points.map((p) => p.on)).toEqual([true, false])
    expect(again.scriptures[0]!.on).toBe(false)
    await shareNotes(again)
    expect(codeRows()).toHaveLength(1)
    expect(useSharedNotesStore.getState().list).toHaveLength(1)
  })

  it("reads the words of a heard range before sending it", async () => {
    const draft = notesDraft()
    draft.scriptures = [
      {
        id: "heard",
        reference: "Psalms 23:2–3",
        version: "KJV",
        text: null,
        read: { translationId: 1, book: 19, chapter: 23, from: 2, to: 3 },
        used: false,
        on: true,
      },
    ]
    await shareNotes(draft)
    expect(sent().scriptures[0]!.text).toBe("2 Line 2. 3 Line 3.")
  })

  it("changes nothing when Hark Cloud can't be reached, and says so", async () => {
    rust.share = { kind: "offline", message: "Hark Cloud can't be reached.", resets_at: null }
    expect(await shareNotes(notesDraft())).toBe(false)
    expect(codeRows()).toHaveLength(0)
    expect(useSharedNotesStore.getState().list).toHaveLength(0)
    expect(island.get().errors[0]).toMatchObject({
      title: "The notes were not shared",
      detail: "Hark Cloud can't be reached.",
    })
  })

  it("signs out when Hark Cloud no longer takes the sign-in", async () => {
    rust.share = { kind: "unauthorized", message: "Sign in again.", resets_at: null }
    await shareNotes(notesDraft())
    expect(useCloudStore.getState().phase).toBe("signedOut")
  })
})

describe("taking notes down", () => {
  const shareIt = async () => {
    await shareNotes(notesDraft())
    return vi.waitUntil(() => useSharedNotesStore.getState().list[0])
  }

  it("takes the code out of the schedule, Preview and the library", async () => {
    const notes = await shareIt()
    expect(await takeDownNotes(notes)).toBe(true)
    expect(codeRows()).toHaveLength(0)
    expect(sched().cuedItem).toBeNull()
    expect(usePresentationStore.getState().items).toHaveLength(0)
    expect(useSharedNotesStore.getState().list).toHaveLength(0)
    expect(island.get().notice?.title).toBe("The notes are down")
  })

  it("leaves the room alone and says when the code is still up", async () => {
    const notes = await shareIt()
    scheduleActions.commitLive()
    const before = useBroadcastStore.getState().programSlide
    expect(before).not.toBeNull()
    await takeDownNotes(notes)
    expect(useBroadcastStore.getState().programSlide).toBe(before)
    expect(island.get().notice?.title).toMatch(/still on screen/)
  })

  it("keeps everything when the page is still up", async () => {
    const notes = await shareIt()
    rust.remove = { kind: "not_found", message: "Another church shared these.", resets_at: null }
    expect(await takeDownNotes(notes)).toBe(false)
    expect(codeRows()).toHaveLength(1)
    expect(useSharedNotesStore.getState().list).toHaveLength(1)
    expect(island.get().errors[0]?.title).toBe("The notes are still up")
  })
})

describe("what went on screen", () => {
  it("is kept once shown, not while it is only in Preview", () => {
    useSermonNotesStore.setState({ shown: [] })
    const stop = startShownPassages()
    const item = {
      kind: "scripture",
      id: "a",
      verses: [john],
      reference: "John 3:16",
    } as never
    useScheduleStore.setState({ cuedItem: item })
    expect(useSermonNotesStore.getState().shown).toHaveLength(0)
    useScheduleStore.setState({ liveItem: item })
    expect(useSermonNotesStore.getState().shown).toHaveLength(0)
    useBroadcastStore.setState({ programSource: "a|1" })
    expect(useSermonNotesStore.getState().shown).toMatchObject([{ verses: [john] }])
    stop()
  })
})
