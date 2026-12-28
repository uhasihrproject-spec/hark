/**
 * Scriptures preachers sent ahead. The lists come from Hark Cloud each time.
 * Which ones were added, and the preacher's link, are kept in preacher-lists.json.
 */
import type { Store } from "@tauri-apps/plugin-store"
import { create } from "zustand"
import { openStore, saveOrReport } from "@/lib/saved-store"

/** One list, as Hark Cloud sends it. */
export interface SentList {
  id: string
  /** The day of the service, `YYYY-MM-DD`. */
  for_date: string
  sent_by: string | null
  /** The Bible for every line that doesn't name one. */
  version: string | null
  /** As typed, one scripture on each line. */
  scriptures: string
  sent_at: string
}

export interface PreacherLink {
  url: string
  /** The church it sends to, or null for an account without one. */
  church: string | null
}

interface PreacherListsState {
  lists: SentList[]
  /** The ids of lists already dealt with, newest first. */
  added: string[]
  link: PreacherLink | null
}

export const usePreacherListsStore = create<PreacherListsState>(() => ({
  lists: [],
  added: [],
  link: null,
}))

const FILE = "preacher-lists.json"
/** The server deletes a list a week after its service, so older ids never come back. */
const KEEP = 100
let hydration: Promise<void> | null = null
let file: Store | null = null

const isLink = (x: unknown): x is PreacherLink => {
  const link = x as PreacherLink | null
  return typeof link?.url === "string" && (link.church === null || typeof link.church === "string")
}

/** Read the file once. Without it, a list that was added is offered once more, which harms nothing. */
export function hydratePreacherLists(): Promise<void> {
  hydration ??= (async () => {
    try {
      const store = await openStore(FILE)
      const [added, link] = [await store.get("added"), await store.get("link")]
      usePreacherListsStore.setState({
        added: Array.isArray(added) ? added.filter((x) => typeof x === "string") : [],
        link: isLink(link) ? link : null,
      })
      file = store
    } catch (e) {
      console.error("[scriptures ahead] what was added before did not load", e)
    }
  })()
  return hydration
}

async function save(): Promise<void> {
  const { added, link } = usePreacherListsStore.getState()
  await saveOrReport(FILE, "list of added scriptures", async () => {
    await file?.set("added", added)
    await file?.set("link", link)
    await file?.save()
  })
}

export async function markAdded(id: string): Promise<void> {
  await hydratePreacherLists()
  usePreacherListsStore.setState((s) => ({
    added: [id, ...s.added.filter((x) => x !== id)].slice(0, KEEP),
  }))
  await save()
}

export async function keepLink(link: PreacherLink): Promise<void> {
  await hydratePreacherLists()
  usePreacherListsStore.setState({ link })
  await save()
}
