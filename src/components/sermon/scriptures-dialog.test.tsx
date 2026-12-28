// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(null)) }))
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }))
const { calls } = vi.hoisted(() => ({
  calls: {
    add: vi.fn(),
    lists: vi.fn(() => Promise.resolve([] as unknown[])),
    link: vi.fn(() => Promise.resolve("https://hark.example/p/one")),
    remove: vi.fn(() => Promise.resolve(true)),
    url: null as string | null,
  },
}))
vi.mock("@/engine/preacher-lists", () => ({
  readLists: calls.lists,
  askForLink: calls.link,
  deleteList: calls.remove,
  savedLink: () => calls.url,
  dayInWords: (d: string) => `day ${d}`,
}))
/** A line with a digit in it is a scripture here. */
vi.mock("@/engine/scripture-list", () => ({
  addRows: calls.add,
  bibleNamed: (n: string | null) => (n === "WEB" ? { id: 2 } : undefined),
  readList: (text: string, id: number) =>
    Promise.resolve(
      text
        .split("\n")
        .filter(Boolean)
        .map((l) =>
          /\d/.test(l)
            ? {
                text: l,
                found: { reference: l, version: `Bible ${id}`, verses: [{ text: "Words" }] },
                note: null,
              }
            : { text: l, found: null, note: "Hark can't tell which verses these are." },
        ),
    ),
}))

import { useBibleStore } from "@/stores/bible-store"
import { useCloudStore } from "@/stores/cloud-store"
import { usePreacherListsStore, type SentList } from "@/stores/preacher-lists-store"
import { openScriptureList, useScriptureListStore } from "@/stores/scripture-list-store"
import { ScripturesDialog } from "./scriptures-dialog"

let root: Root
let host: HTMLElement
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name,
  )
const press = (name: string) => act(async () => button(name)!.click())
const box = () => document.querySelector("textarea")!
const type = async (text: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
  await act(async () => {
    set.call(box(), text)
    box().dispatchEvent(new Event("input", { bubbles: true }))
  })
  await act(() => vi.advanceTimersByTimeAsync(400))
}
const open = async (wanted?: string) => {
  await act(async () => openScriptureList(wanted))
  await act(() => vi.advanceTimersByTimeAsync(10))
}
const sent: SentList = {
  id: "s",
  for_date: "2999-01-03",
  sent_by: "Pastor Ama",
  version: "WEB",
  scriptures: "John 3:16\nWelcome",
  sent_at: "2998-12-30T10:00:00Z",
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  calls.url = null
  useBibleStore.setState({
    translations: [
      { id: 1, abbreviation: "KJV", title: "King James Version" },
      { id: 2, abbreviation: "WEB", title: "World English Bible" },
    ] as never,
    activeTranslationId: 1,
  })
  useCloudStore.setState({ phase: "signedIn" })
  usePreacherListsStore.setState({ lists: [sent], added: [], link: null })
  useScriptureListStore.setState({
    open: false,
    wanted: null,
    draft: { text: "", bible: null, sent: null },
  })
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(<ScripturesDialog />))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

it("adds what it can read, then keeps the rest to be put right", async () => {
  await open()
  expect(button("Add to the schedule")!.disabled).toBe(true)
  await type("John 3:16\nWelcome")
  await press("Add 1 to the schedule")
  expect(calls.add).toHaveBeenCalledTimes(1)
  expect(box().value).toBe("Welcome")
  expect(useScriptureListStore.getState().open).toBe(true)
  await type("Psalm 23")
  await press("Add 1 to the schedule")
  expect(useScriptureListStore.getState().open).toBe(false)
})

it("never adds an older check than the words in the box", async () => {
  await open()
  await type("John 3:16")
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
  await act(async () => {
    set.call(box(), "John 3:17")
    box().dispatchEvent(new Event("input", { bubbles: true }))
  })
  expect(button("Add 1 to the schedule")!.disabled).toBe(true)
})

it("opens the list from the notice in its own Bible, and marks it added", async () => {
  await open("s")
  await act(() => vi.advanceTimersByTimeAsync(400))
  expect(box().value).toBe(sent.scriptures)
  expect(document.body.textContent).toContain("Bible 2")
  await press("Add 1 to the schedule")
  await act(() => vi.advanceTimersByTimeAsync(10))
  expect(usePreacherListsStore.getState().added).toEqual(["s"])
})

it("asks before a sent list replaces typed words", async () => {
  await open()
  await type("Psalm 23")
  await press("Open the list from Pastor Ama, day 2999-01-03")
  expect(box().value).toBe("Psalm 23")
  await press("Keep mine")
  expect(box().value).toBe("Psalm 23")
  await press("Open the list from Pastor Ama, day 2999-01-03")
  await press("Replace")
  expect(box().value).toBe(sent.scriptures)
})

it("works signed out, and offers the link only signed in", async () => {
  useCloudStore.setState({ phase: "signedOut" })
  await open()
  expect(button("Sign in to Hark Cloud")).toBeDefined()
  expect(calls.lists).not.toHaveBeenCalled()
  await type("Psalm 23")
  expect(button("Add 1 to the schedule")!.disabled).toBe(false)
})

it("says when the lists could not be read, and when no link came", async () => {
  calls.lists.mockRejectedValueOnce({ kind: "offline", message: "No internet." })
  await open()
  expect(document.body.textContent).toContain("The newest lists were not read. No internet.")
  await press("Try again")
  expect(document.body.textContent).not.toContain("No internet.")
  calls.link.mockRejectedValueOnce({ kind: "offline", message: "No internet." })
  await press("Get the link")
  expect(document.body.textContent).toContain("No internet.")
  expect(button("Get the link")!.disabled).toBe(false)
})

it("asks before a new link stops the old one", async () => {
  calls.url = "https://hark.example/p/one"
  await open()
  calls.link.mockClear()
  await press("New link")
  expect(calls.link).not.toHaveBeenCalled()
  await press("Make a new link")
  expect(calls.link).toHaveBeenCalledWith(true)
})
