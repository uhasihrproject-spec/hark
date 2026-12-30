/**
 * The sermon notes this computer has shared, kept in shared-notes.json, so a
 * page can be taken down long after its sermon has left the summary.
 */
import type { Store } from "@tauri-apps/plugin-store"
import { create } from "zustand"
import { notify } from "@/engine/notify"
import { openStore, saveOrReport, soundItems } from "@/lib/saved-store"
import type { CloudOwner } from "@/stores/cloud-store"

export interface SharedNotes {
  sermonId: string
  title: string
  url: string
  /** When the page comes down by itself (ISO 8601). */
  expiresAt: string
  /** Who shared it. Only they can take it down. Missing when Hark couldn't tell. */
  owner?: CloudOwner
}

/** Newest first. */
export const useSharedNotesStore = create<{ list: SharedNotes[] }>(() => ({ list: [] }))

const FILE = "shared-notes.json"
let hydration: Promise<void> | null = null
let file: Store | null = null
let saving: Promise<void> = Promise.resolve()

const isShared = (x: unknown): boolean =>
  typeof x === "object" &&
  x !== null &&
  ["sermonId", "title", "url", "expiresAt"].every(
    (k) => typeof (x as Record<string, unknown>)[k] === "string",
  )

/** Read the list once. One that can't be read is left alone on disk. */
export function hydrateSharedNotes(): Promise<void> {
  hydration ??= (async () => {
    try {
      const store = await openStore(FILE)
      const saved = await store.get("notes")
      if (saved !== undefined) {
        const { sound } = await soundItems<SharedNotes>(FILE, "shared notes", saved, isShared)
        const now = Date.now()
        useSharedNotesStore.setState({
          list: sound.filter((n) => !(Date.parse(n.expiresAt) < now)),
        })
      }
      file = store
    } catch (e) {
      console.error("[notes] the list of shared notes was not loaded", e)
      notify.error("The list of shared notes did not load", {
        detail: "Their pages are still up. Notes you share now are not added to the saved list.",
      })
    }
  })()
  return hydration
}

async function change(next: (list: SharedNotes[]) => SharedNotes[]): Promise<void> {
  await hydrateSharedNotes()
  useSharedNotesStore.setState((s) => ({ list: next(s.list) }))
  saving = saving.then(() =>
    saveOrReport(FILE, "list of shared notes", async () => {
      await file?.set("notes", useSharedNotesStore.getState().list)
      await file?.save()
    }),
  )
  return saving
}

/** Two churches can each share one sermon, on a page of their own. Sharing again keeps the address. */
export const rememberShared = (notes: SharedNotes) =>
  change((list) => [notes, ...list.filter((n) => n.url !== notes.url)])

export const forgetShared = (url: string) => change((list) => list.filter((n) => n.url !== url))
