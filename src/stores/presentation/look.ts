/** The open deck's master, backgrounds and transitions. Each change takes one undo step. */
import { sameValue } from "@/lib/same-value"
import { useSettingsStore } from "@/stores/settings-store"
import type { SlideElement } from "@/types"
import type { LookState, Part } from "./state"

const byLayer = (a: SlideElement, b: SlideElement) => a.zIndex - b.zIndex

export const lookEdits: Part<LookState> = (set, get) => ({
  updateMasterTextDefaults: (patch, history = true) => {
    const { draft } = get()
    if (!draft) return
    if (history) get().snapshot()
    set({
      draft: {
        ...draft,
        master: { ...draft.master, textDefaults: { ...draft.master.textDefaults, ...patch } },
      },
    })
  },
  updateMasterShapeDefaults: (patch, history = true) => {
    const { draft } = get()
    if (!draft) return
    if (history) get().snapshot()
    set({
      draft: {
        ...draft,
        master: { ...draft.master, shapeDefaults: { ...draft.master.shapeDefaults, ...patch } },
      },
    })
  },
  replaceMaster: (change) => {
    const { draft } = get()
    if (!draft) return
    get().snapshot()
    set({ draft: { ...draft, master: change(draft.master) } })
  },
  updateMasterTransition: (patch, history) => {
    const { draft } = get()
    if (!draft) return
    if (history) get().snapshot()
    const base = draft.master.transition ?? useSettingsStore.getState().defaultTransition
    set({
      draft: { ...draft, master: { ...draft.master, transition: { ...base, ...patch } } },
    })
  },
  setSlidesTransition: (ids, spec, history = true) => {
    const { draft } = get()
    if (!draft) return
    if (history) get().snapshot()
    const want = ids ? new Set(ids) : null
    set({
      draft: {
        ...draft,
        slides: draft.slides.map((x) =>
          !want || want.has(x.id) ? { ...x, transition: { ...spec } } : x,
        ),
      },
    })
  },
  setSlideBackground: (bg, history = true, place) => {
    const { draft } = get()
    if (!draft) return
    const { masterMode, slideId } = place ?? {
      masterMode: get().masterMode,
      slideId: get().activeSlideId,
    }
    if (history) get().snapshot()
    if (masterMode) {
      // Slides still on the old master background follow it. Slides with their own keep it.
      // A drag writes without history after its first step, so it asks the deck as
      // the drag found it, or a slide it passes on the way would start to follow.
      const base = (!history && get().past.at(-1)) || draft
      const old = base.master.background
      const own = new Set(base.slides.filter((x) => !sameValue(x.background, old)).map((x) => x.id))
      set({
        draft: {
          ...draft,
          master: { ...draft.master, background: structuredClone(bg) },
          slides: draft.slides.map((x) =>
            own.has(x.id) ? x : { ...x, background: structuredClone(bg) },
          ),
        },
      })
      return
    }
    set({
      draft: {
        ...draft,
        slides: draft.slides.map((x) =>
          x.id === slideId ? { ...x, background: structuredClone(bg) } : x,
        ),
      },
    })
  },
  putOnEverySlide: (ids, background) => {
    const { draft, masterMode, activeSlideId } = get()
    const from = draft?.slides.find((x) => x.id === activeSlideId)
    if (!draft || !from || masterMode) return
    const want = new Set(ids)
    // A design that built in on one slide would build in again on every slide.
    const moved = from.elements
      .filter((e) => want.has(e.id))
      .sort(byLayer)
      .map((e) => ({ ...e, animation: undefined }))
    if (moved.length === 0 && !background) return
    get().snapshot()
    const { master } = draft
    const slides = draft.slides.map((x) => ({
      ...x,
      ...(x === from ? { elements: x.elements.filter((e) => !want.has(e.id)) } : {}),
      ...(background ? { background: structuredClone(from.background) } : {}),
    }))
    // The moved items go over whatever the master already keeps behind every
    // slide, and under everything the slides hold.
    const lowest = Math.min(Infinity, ...slides.flatMap((x) => x.elements.map((e) => e.zIndex)))
    const isBack = (e: SlideElement) => e.zIndex <= lowest
    const back = [...master.elements.filter(isBack).sort(byLayer), ...moved]
    const start = Math.min(0, lowest) - back.length
    set({
      draft: {
        ...draft,
        master: {
          ...master,
          ...(background ? { background: structuredClone(from.background) } : {}),
          elements: [
            ...back.map((e, i) => ({ ...e, zIndex: start + i })),
            ...master.elements.filter((e) => !isBack(e)),
          ],
        },
        slides,
      },
      selectedIds: [],
    })
  },
})
