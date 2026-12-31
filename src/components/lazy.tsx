import { useState, type ComponentProps, type ComponentType, type ReactNode } from "react"
import { loadLater } from "@/components/load-later"
import { Overlay } from "@/components/overlay"
import { saveBeforeLeaving } from "@/components/studio/save-on-close"
import { Loader } from "@/components/ui/loader"
import { useBroadcastStore } from "@/stores/broadcast-store"
import { usePresentationStore } from "@/stores/presentation-store"
import { useScriptureListStore } from "@/stores/scripture-list-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"
import { useUiStore } from "@/stores/ui-store"

/**
 * Mount a heavy component the first time `open` turns true, then keep it
 * mounted so closing still animates and reopening is instant. Until then the
 * browser never downloads or parses its code: the Studio, the theme designer,
 * the Logo window, the sermon notes and the preacher's scriptures.
 */
function onFirstOpen<P extends { onCloseAutoFocus?: (e: Event) => void } = object>(
  overlay: Omit<ComponentProps<typeof Overlay>, "children">,
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = (
    <div className="fixed inset-0 z-50 grid place-items-center bg-canvas text-on-canvas">
      <Loader size={32} label="Opening the editor" />
    </div>
  ),
) {
  const { useOpen } = overlay
  const Component = loadLater(load)
  return function Gate(props: P) {
    const open = useOpen()
    const [wanted, setWanted] = useState(open)
    if (open && !wanted) setWanted(true)
    if (!wanted) return null
    return (
      <Overlay {...overlay} onCloseAutoFocus={props.onCloseAutoFocus}>
        <Component {...props} fallback={fallback} />
      </Overlay>
    )
  }
}

export const SlidesStudio = onFirstOpen(
  {
    name: "Studio",
    useOpen: () => usePresentationStore((s) => s.isEditorOpen),
    // As its own Done does: the deck reaches the disk first.
    close: async () => {
      if (await saveBeforeLeaving("studio")) usePresentationStore.getState().closeEditor()
    },
  },
  () => import("@/components/studio/slides/slides-studio").then((m) => m.SlidesStudio),
)

export const ThemeDesigner = onFirstOpen(
  {
    name: "Theme designer",
    useOpen: () => useBroadcastStore((s) => s.isDesignerOpen),
    close: () => {
      useBroadcastStore.getState().setDesignerOpen(false)
      usePresentationStore.getState().closeThemeDesigner()
    },
    note: "Closing this drops theme changes you haven't saved.",
  },
  () => import("@/components/broadcast/theme-designer").then((m) => m.ThemeDesigner),
)

export const LogoWindow = onFirstOpen(
  {
    name: "Logo",
    useOpen: () => useUiStore((s) => s.logoOpen),
    close: () => useUiStore.getState().closeLogo(),
  },
  () => import("@/components/logo/logo-window").then((m) => m.LogoWindow),
  null,
)

export const SermonNotes = onFirstOpen(
  {
    name: "Sermon notes",
    useOpen: () => useSermonNotesStore((s) => s.open),
    close: () => useSermonNotesStore.setState({ open: false }),
  },
  () => import("@/components/sermon/notes-dialog").then((m) => m.NotesDialog),
  null,
)

export const PreacherScriptures = onFirstOpen(
  {
    name: "Scriptures from the preacher",
    useOpen: () => useScriptureListStore((s) => s.open),
    close: () => useScriptureListStore.setState({ open: false }),
  },
  () => import("@/components/sermon/scriptures-dialog").then((m) => m.ScripturesDialog),
  null,
)
