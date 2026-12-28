// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import type { Translation, Verse } from "@/types"

const verse = (bible: number): Verse => ({
  id: bible,
  translation_id: bible,
  book_number: 43,
  book_name: "John",
  book_abbreviation: "John",
  chapter: 3,
  verse: 16,
  text: `Bible ${bible} words`,
})
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (p: string) => p,
  invoke: vi.fn((cmd: string, args?: { translationId: number }) =>
    Promise.resolve(cmd === "get_chapter" ? [verse(args!.translationId)] : null),
  ),
}))
vi.mock("@tauri-apps/api/event", () => ({
  listen: () => Promise.resolve(() => {}),
  emit: () => Promise.resolve(),
}))
vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn(() => Promise.resolve({ get: vi.fn(), set: vi.fn(), save: vi.fn() })),
}))

import { forgetChapters } from "@/lib/chapters"
import { scheduleActions, useBibleStore, useBroadcastStore, useScheduleStore } from "@/stores"
import { PreviewPanel } from "./preview-panel"
import { ProgramPanel } from "./program-panel"

const BIBLES = [
  { id: 1, abbreviation: "KJV", title: "King James Version" },
  { id: 2, abbreviation: "WEB", title: "World English Bible" },
] as Translation[]

let root: Root
let host: HTMLElement
const button = (panel: string) =>
  host.querySelector<HTMLButtonElement>(`[data-slot="${panel}"] button[title="Bible version"]`)
const rows = () => [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
const words = (side: "preview" | "program") => {
  const item = useBroadcastStore.getState()[side]
  return item?.segments.map((s) => s.text).join(" ")
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

beforeEach(async () => {
  forgetChapters()
  useBibleStore.setState({ translations: BIBLES })
  useScheduleStore.setState({ items: [], cuedItem: null, liveItem: null })
  useBroadcastStore.getState().clearProgram()
  useBroadcastStore.getState().setPreview(null)
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <>
        <PreviewPanel />
        <ProgramPanel />
      </>,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it("switches the verse on screen from the button under it, in two presses", async () => {
  await act(async () => scheduleActions.showVerse(verse(1), "John 3:16"))
  expect(button("preview-panel")).toBeNull()
  expect(button("program-panel")!.textContent).toBe("KJV")

  await act(async () => button("program-panel")!.click())
  expect(rows().map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
    ["KJVKing James Version", "true"],
    ["WEBWorld English Bible", "false"],
  ])
  await act(async () => rows()[1]!.click())
  expect(words("program")).toBe("Bible 2 words")
  expect(button("program-panel")!.textContent).toBe("WEB")
})

it("switches Preview without touching the screen", async () => {
  await act(async () => scheduleActions.showVerse(verse(1), "John 3:16"))
  await act(async () => scheduleActions.cueVerse(verse(1), "John 3:16"))
  await act(async () => button("preview-panel")!.click())
  await act(async () => rows()[1]!.click())
  expect([words("preview"), words("program")]).toEqual(["Bible 2 words", "Bible 1 words"])
})

it("is there only for a verse the side shows, and with a Bible to switch to", async () => {
  await act(async () => scheduleActions.showVerse(verse(1), "John 3:16"))
  await act(async () => useBroadcastStore.getState().toggleBlack())
  expect(button("program-panel")).toBeNull()
  await act(async () => useBroadcastStore.getState().toggleBlack())
  expect(button("program-panel")).not.toBeNull()
  await act(async () => useBibleStore.setState({ translations: BIBLES.slice(0, 1) }))
  expect(button("program-panel")).toBeNull()
})
