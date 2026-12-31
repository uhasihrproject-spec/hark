import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

const { invoke, notify, disk } = vi.hoisted(() => ({
  invoke: vi.fn(),
  notify: { info: vi.fn(), error: vi.fn(), success: vi.fn(), clear: vi.fn() },
  disk: new Map<string, unknown>(),
}))
vi.mock("@tauri-apps/api/core", () => ({ invoke }))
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
vi.mock("./notify", () => ({ notify }))

import { useBibleStore } from "@/stores/bible-store"
import { useCloudStore } from "@/stores/cloud-store"
import {
  hydratePreacherLists,
  usePreacherListsStore,
  type SentList,
} from "@/stores/preacher-lists-store"
import { useScriptureListStore } from "@/stores/scripture-list-store"
import {
  askForLink,
  deleteList,
  lookForLists,
  newestLists,
  savedLink,
  today,
} from "./preacher-lists"
import { startPreacherWatch } from "./preacher-watch"

const list = (id: string, more: Partial<SentList> = {}): SentList => ({
  id,
  for_date: "2999-01-03",
  sent_by: "Pastor Ama",
  version: "KJV",
  scriptures: "John 3:16",
  sent_at: "2998-12-30T10:00:00Z",
  ...more,
})
const church = (id: string) =>
  useCloudStore.setState({ phase: "signedIn", account: { church: { id } } as never })
const person = (email: string) =>
  useCloudStore.setState({ phase: "signedIn", account: { email, church: null } as never })
const answer = (replies: Record<string, unknown>) =>
  invoke.mockImplementation((cmd: string) =>
    cmd in replies ? Promise.resolve(replies[cmd]) : Promise.reject(new Error(cmd)),
  )

let stop = () => {}

// The saved file is read once, so it is read here and never counted in a test.
beforeAll(() => {
  invoke.mockResolvedValue(undefined)
  return hydratePreacherLists()
})
afterEach(() => stop())
beforeEach(() => {
  vi.clearAllMocks()
  usePreacherListsStore.setState({ lists: [], added: [], link: null })
  useScriptureListStore.setState({
    open: false,
    wanted: null,
    draft: { text: "", bible: null, sent: null },
  })
  useCloudStore.setState({ phase: "signedOut", account: null })
})

it("writes today by the clock here, not in UTC", () => {
  expect(today(new Date(2027, 0, 3, 0, 5))).toBe("2027-01-03")
  expect(today(new Date(2027, 0, 3, 23, 55))).toBe("2027-01-03")
})

it("keeps a preacher's newest list for a day, soonest day first", () => {
  const lists = newestLists([
    list("later", { for_date: "2999-01-10" }),
    list("first try"),
    list("second try", { sent_at: "2998-12-31T10:00:00Z", sent_by: "pastor ama " }),
    list("somebody else", { sent_by: "Elder Kofi" }),
  ])
  expect(lists.map((l) => l.id)).toEqual(["second try", "somebody else", "later"])
})

it("says once that a list arrived, and opens it", async () => {
  answer({ cloud_plans: [list("told once")] })
  await lookForLists()
  await lookForLists()
  expect(notify.info).toHaveBeenCalledTimes(1)
  const [title, options] = notify.info.mock.calls[0]!
  expect(title).toBe("Scriptures for Thursday 3 January")
  options.action.run()
  expect(useScriptureListStore.getState()).toMatchObject({ open: true, wanted: "told once" })
})

it("says nothing about lists already added, services that have passed, or no answer", async () => {
  usePreacherListsStore.setState({ added: ["added"] })
  answer({ cloud_plans: [list("added"), list("old", { for_date: "2020-01-05" })] })
  await lookForLists()
  answer({})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  await lookForLists()
  expect(notify.info).not.toHaveBeenCalled()
  expect(notify.error).not.toHaveBeenCalled()
})

it("drops an answer that comes after a change of account", async () => {
  person("ama@example.com")
  let reply: (lists: SentList[]) => void = () => {}
  invoke.mockReturnValueOnce(new Promise((done) => (reply = done)))
  const looked = lookForLists()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalled())
  person("kofi@example.com")
  reply([list("hers")])
  await looked
  expect(usePreacherListsStore.getState().lists).toEqual([])
  expect(notify.info).not.toHaveBeenCalled()
})

it("puts away what was sent to the account before, and keeps words typed here", async () => {
  answer({ cloud_plans: [] })
  person("ama@example.com")
  stop = startPreacherWatch()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1))
  const sent = list("hers")
  const open = (text: string) => {
    usePreacherListsStore.setState({ lists: [sent] })
    useScriptureListStore.setState({ wanted: "hers", draft: { text, bible: 1, sent } })
  }
  open(sent.scriptures)
  person("kofi@example.com")
  await vi.waitFor(() => expect(notify.clear).toHaveBeenCalledWith("preacher-lists"))
  expect(usePreacherListsStore.getState().lists).toEqual([])
  expect(useScriptureListStore.getState()).toMatchObject({
    wanted: null,
    draft: { text: "", sent: null },
  })
  open("John 3:16\nPsalm 23")
  useCloudStore.setState({ phase: "signedOut", account: null })
  await vi.waitFor(() => expect(usePreacherListsStore.getState().lists).toEqual([]))
  expect(useScriptureListStore.getState().draft).toEqual({
    text: "John 3:16\nPsalm 23",
    bible: 1,
    sent: null,
  })
})

it("asks for the link with the Bibles here, and keeps it for that owner only", async () => {
  useBibleStore.setState({
    translations: [
      { id: 1, abbreviation: "KJV" },
      { id: 2, abbreviation: "WEB" },
    ] as never,
    activeTranslationId: 2,
  })
  church("a")
  answer({ cloud_plan_link: { url: "https://hark.example/p/one" } })
  await askForLink()
  expect(invoke).toHaveBeenCalledWith("cloud_plan_link", {
    request: { versions: ["WEB", "KJV"], version: "WEB", renew: false },
  })
  await vi.waitFor(() => expect(savedLink()).toBe("https://hark.example/p/one"))
  church("b")
  expect(savedLink()).toBeNull()
  person("ama@example.com")
  await askForLink()
  await vi.waitFor(() => expect(savedLink()).toBe("https://hark.example/p/one"))
  person("kofi@example.com")
  expect(savedLink()).toBeNull()
  useCloudStore.setState({ account: null })
  expect(savedLink()).toBeNull()
})

it("keeps a list that was not deleted, and says so", async () => {
  usePreacherListsStore.setState({ lists: [list("x")] })
  answer({})
  expect(await deleteList(list("x"))).toBe(false)
  expect(usePreacherListsStore.getState().lists).toHaveLength(1)
  expect(notify.error).toHaveBeenCalledTimes(1)
  answer({ cloud_remove_plan: null })
  expect(await deleteList(list("x"))).toBe(true)
  expect(usePreacherListsStore.getState().lists).toHaveLength(0)
})

it("looks when somebody signs in or changes church, and never signed out", async () => {
  answer({ cloud_plans: [] })
  stop = startPreacherWatch()
  await new Promise((r) => setTimeout(r, 20))
  expect(invoke).not.toHaveBeenCalled()
  church("a")
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1))
  // The same church read again is not news.
  church("a")
  church("b")
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
  stop()
  church("c")
  await new Promise((r) => setTimeout(r, 20))
  expect(invoke).toHaveBeenCalledTimes(2)
})
