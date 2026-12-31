import { create } from "zustand"
import type { SentList } from "./preacher-lists-store"

/** The list as it stands in the dialog. */
export interface ListDraft {
  text: string
  /** The Bible for lines that don't name one. Null follows the church's own. */
  bible: number | null
  /** The sent list it came from. */
  sent: SentList | null
}

interface ScriptureListState {
  open: boolean
  /** The id of the sent list to open it with. */
  wanted: string | null
  /** Kept while the dialog is closed, so a half typed list survives a look at the schedule. */
  draft: ListDraft
}

/** The list of scriptures from the preacher, on its way to the schedule. */
export const useScriptureListStore = create<ScriptureListState>(() => ({
  open: false,
  wanted: null,
  draft: { text: "", bible: null, sent: null },
}))

export const openScriptureList = (wanted: string | null = null) =>
  useScriptureListStore.setState({ open: true, wanted })
