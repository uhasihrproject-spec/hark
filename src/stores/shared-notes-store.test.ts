import { beforeEach, expect, it, vi } from "vitest"

const { disk } = vi.hoisted(() => ({ disk: { saved: undefined as unknown, broken: false } }))
vi.mock("@tauri-apps/api/core", () => ({ invoke: () => Promise.resolve(null) }))
vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn(() =>
    disk.broken
      ? Promise.reject(new Error("denied"))
      : Promise.resolve({
          get: () => Promise.resolve(disk.saved),
          set: (_: string, v: unknown) => Promise.resolve(void (disk.saved = v)),
          save: () => Promise.resolve(),
        }),
  ),
}))

const notes = (sermonId: string, expiresAt = "2099-01-01T00:00:00Z") => ({
  sermonId,
  title: sermonId,
  url: `https://hark.example/n/${sermonId}`,
  expiresAt,
})
/** The store as a freshly opened Hark has it. */
const open = () => {
  vi.resetModules()
  return import("./shared-notes-store")
}

beforeEach(() => {
  disk.saved = undefined
  disk.broken = false
})

it("still lists a sermon's notes the next time Hark opens", async () => {
  const first = await open()
  await first.rememberShared(notes("a"))
  await first.rememberShared(notes("b"))
  const next = await open()
  await next.hydrateSharedNotes()
  expect(next.useSharedNotesStore.getState().list.map((n) => n.sermonId)).toEqual(["b", "a"])
  await next.forgetShared("https://hark.example/n/b")
  expect(disk.saved).toEqual([notes("a")])
})

it("adds to the saved list even when notes are shared before it was read", async () => {
  disk.saved = [notes("old")]
  const store = await open()
  await store.rememberShared(notes("new"))
  expect(disk.saved).toEqual([notes("new"), notes("old")])
})

it("drops pages that have come down by themselves", async () => {
  disk.saved = [notes("gone", "2020-01-01T00:00:00Z"), notes("up")]
  const store = await open()
  await store.hydrateSharedNotes()
  expect(store.useSharedNotesStore.getState().list.map((n) => n.sermonId)).toEqual(["up"])
})

it("never writes over a list it could not read", async () => {
  disk.saved = [notes("old")]
  disk.broken = true
  const store = await open()
  await store.rememberShared(notes("new"))
  expect(disk.saved).toEqual([notes("old")])
  expect(store.useSharedNotesStore.getState().list).toEqual([notes("new")])
})
