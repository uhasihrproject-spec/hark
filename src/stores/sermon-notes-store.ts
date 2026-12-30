import { create } from "zustand"
import type { Verse } from "@/types"

/** A passage that went on screen, and when. */
export interface ShownPassage {
  verses: Verse[]
  at: number
  /** When something else took its place. Not set while it is still on screen. */
  until?: number
}

interface SermonNotesState {
  /** Whether the notes dialog is open. The island, the summary and the top bar all open it. */
  open: boolean
  /** The scriptures shown since Hark opened, oldest first. */
  shown: ShownPassage[]
}

export const useSermonNotesStore = create<SermonNotesState>(() => ({ open: false, shown: [] }))

export const openSermonNotes = () => useSermonNotesStore.setState({ open: true })
