// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(null)) }))
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }))
vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn(() =>
    Promise.resolve({
      get: () => Promise.resolve(undefined),
      set: () => Promise.resolve(),
      save: () => Promise.resolve(),
    }),
  ),
}))
const { calls } = vi.hoisted(() => ({
  calls: { share: vi.fn(() => Promise.resolve(true)), down: vi.fn(() => Promise.resolve(true)) },
}))
vi.mock("@/engine/share-notes", async (original) => ({
  ...(await original<typeof import("@/engine/share-notes")>()),
  shareNotes: calls.share,
  takeDownNotes: calls.down,
}))

import type { NotesDraft } from "@/engine/share-notes"
import { useCloudStore, type CloudAccount } from "@/stores/cloud-store"
import { openSermonNotes, useSermonNotesStore } from "@/stores/sermon-notes-store"
import { useSermonSummaryStore } from "@/stores/sermon-summary-store"
import { useSharedNotesStore } from "@/stores/shared-notes-store"
import { NotesDialog } from "./notes-dialog"

let root: Root
let host: HTMLElement
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name,
  )
const ticks = () => [...document.querySelectorAll<HTMLElement>('[role="checkbox"]')]
const press = (el: HTMLElement | undefined) => act(async () => el!.click())
const show = () => act(async () => openSermonNotes())

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  vi.clearAllMocks()
  const s = useSermonSummaryStore.getState()
  s.reset()
  s.applyResult("One\n\nTwo", ["One", "Two"], 10, Date.now(), "Grace")
  useCloudStore.setState({ phase: "signedIn", account: null })
  useSharedNotesStore.setState({ list: [] })
  useSermonNotesStore.setState({ open: false, shown: [] })
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(<NotesDialog />))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it("shares only what stays ticked, then closes", async () => {
  await show()
  expect(ticks().map((t) => t.getAttribute("aria-checked"))).toEqual(["true", "true"])
  await press(ticks()[1])
  await press(button("Share and preview code"))
  const [draft] = calls.share.mock.calls[0] as unknown as [NotesDraft]
  expect(draft.points.map((p) => p.on)).toEqual([true, false])
  expect(useSermonNotesStore.getState().open).toBe(false)
})

it("stays open when sharing failed", async () => {
  calls.share.mockResolvedValueOnce(false)
  await show()
  await press(button("Share and preview code"))
  expect(useSermonNotesStore.getState().open).toBe(true)
  expect(button("Share and preview code")).toBeTruthy()
})

it("says why it can't share when nothing is ticked", async () => {
  await show()
  for (const tick of ticks()) await press(tick)
  expect(button("Share and preview code")!.disabled).toBe(true)
  expect(document.body.textContent).toContain("Tick something to share.")
})

it("offers Sign in when signed out", async () => {
  useCloudStore.setState({ phase: "signedOut" })
  await show()
  expect(button("Share and preview code")).toBeUndefined()
  expect(button("Sign in")).toBeTruthy()
})

it("asks before it takes notes down", async () => {
  const { sermonId } = useSermonSummaryStore.getState()
  const notes = { sermonId, title: "Grace", url: "https://h.example/n/a", expiresAt: "2099-01-01" }
  const old = { ...notes, sermonId: "old", title: "Mercy" }
  useSharedNotesStore.setState({ list: [notes, old] })
  await show()
  expect(button("Update notes")).toBeTruthy()
  expect(document.body.textContent).toContain("Up now at h.example/n/a")
  await press(button("Take down Mercy"))
  await press(button("Keep them up"))
  expect(calls.down).not.toHaveBeenCalled()
  await press(button("Take down Mercy"))
  const answers = document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')
  await press(answers[1])
  expect(calls.down).toHaveBeenCalledWith(old)
})

it("keeps another church's page of the same sermon apart", async () => {
  const { sermonId } = useSermonSummaryStore.getState()
  const page = { sermonId, title: "Grace", expiresAt: "2099-01-01" }
  const theirs = { ...page, url: "https://h.example/n/a", owner: { key: "church:1", name: "Hope" } }
  const own = { ...page, url: "https://h.example/n/b", owner: { key: "church:2", name: "Zion" } }
  useCloudStore.setState({
    account: { email: "ama@example.com", church: { id: "2", name: "Zion" } } as CloudAccount,
  })
  useSharedNotesStore.setState({ list: [theirs] })
  await show()
  expect(button("Share and preview code")).toBeTruthy()
  expect(button("Take down Grace")!.disabled).toBe(true)
  expect(document.body.textContent).toContain("Shared by Hope. Switch to it")
  await act(async () => useSharedNotesStore.setState({ list: [own, theirs] }))
  expect(button("Update notes")).toBeTruthy()
  expect(document.body.textContent).toContain("Up now at h.example/n/b")
})

it("starts again from the sermon each time it opens", async () => {
  await show()
  await press(ticks()[0])
  await act(async () => useSermonNotesStore.setState({ open: false }))
  await show()
  expect(ticks()[0]!.getAttribute("aria-checked")).toBe("true")
})
