// @vitest-environment jsdom
/** Copying a style, sharing a design, and taking what was heard, all without leaving a slide. */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "decks_open") return (await import("@/test/deck-commands")).opened(null)
    if (cmd === "decks_write") return { failed: [], indexError: null }
    return cmd === "list_system_fonts" ? [] : undefined
  }),
  convertFileSrc: (p: string) => p,
}))
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
  emit: vi.fn(() => Promise.resolve()),
}))
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), open: vi.fn(), save: vi.fn() }))
vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn(() => Promise.resolve({ get: vi.fn(), set: vi.fn(), save: vi.fn() })),
}))

import { TooltipProvider } from "@/components/ui/tooltip"
import { HEARD_MS, SETTLE_MS, island, type Heard } from "@/engine/island"
import { useBroadcastStore } from "@/stores/broadcast-store"
import { useOutputStore } from "@/stores/output-store"
import { hydratePresentations, usePresentationStore } from "@/stores/presentation-store"
import { useSettingsStore } from "@/stores/settings-store"
import type { TextElement } from "@/types/presentation"
import { SlidesStudio } from "./slides-studio"
import { studioUi } from "./studio-ui"
import { ELEMENTS } from "./templates"

const ps = () => usePresentationStore.getState()
const els = () => ps().draft!.slides.find((x) => x.id === ps().activeSlideId)!.elements
const texts = () => els().filter((e): e is TextElement => e.type === "text")
const addSquare = () =>
  ps().addElements([
    ELEMENTS.find((e) => e.id === "square")!.make(ps().draft!.master.shapeDefaults),
  ])

let root: Root
let host: HTMLElement

beforeAll(async () => {
  await hydratePresentations()
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver = class {
    private cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb
    }
    observe(target: Element) {
      const size = { target, contentRect: { width: 1280, height: 720 } }
      this.cb([size as unknown as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.hasPointerCapture ??= () => false
  document.queryCommandState ??= () => false
  document.execCommand ??= () => false
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
})

/** Three slides. The first has a header, a line of text and a square over them. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 })
  island.reset()
  studioUi.reset()
  usePresentationStore.setState({ items: [] })
  ps().openNew()
  ps().insertSlide(null)
  ps().insertSlide(null)
  ps().setActiveSlide(ps().draft!.slides[0].id)
  ps().addText()
  ps().updateElement(ps().selectedIds[0], { fontSize: 130, color: "#ffcc00", rotation: 5 })
  ps().addText()
  addSquare()
  usePresentationStore.setState({ selectedIds: [], past: [], future: [] })
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() =>
    root.render(
      <TooltipProvider>
        <SlidesStudio />
      </TooltipProvider>,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  usePresentationStore.setState({ isEditorOpen: false, draft: null })
  useSettingsStore.setState({ hotkeys: {} })
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const button = (name: string) => {
  const hit = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name,
  )
  if (!hit) throw new Error(`No button named ${name}`)
  return hit
}
const click = (el: Element) =>
  act(() => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })))
const canvas = () => document.querySelector<HTMLElement>("[data-studio-canvas]")!
const press = (el: Element, key: string, mods: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods })
  act(() => void el.dispatchEvent(e))
  return e
}
const clickItem = (id: string) =>
  act(() => {
    const el = document.querySelector(`[data-eid="${id}"]`)!
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }))
  })
const pick = (...ids: string[]) => act(() => ps().setSelection(ids))

describe("copying a style", () => {
  it("gives the header's style to everything clicked, on this slide and others, until Stop", () => {
    const [header, line] = texts()
    pick(header.id)
    click(button("Copy style"))
    clickItem(line.id)
    expect(texts()[1]).toMatchObject({ fontSize: 130, color: "#ffcc00", rotation: 5 })
    expect(texts()[1].text).toBe(line.text)
    expect(ps().past).toHaveLength(1)

    act(() => {
      ps().setActiveSlide(ps().draft!.slides[1].id)
      ps().addText()
      ps().setSelection([])
    })
    clickItem(texts()[0].id)
    expect(texts()[0]).toMatchObject({ fontSize: 130, color: "#ffcc00" })

    click(button("Stop"))
    expect(studioUi.get().painting).toBe(false)
    expect(document.activeElement).toBe(canvas())
  })

  it("says which items it fits and changes nothing when the click is on another kind", () => {
    pick(texts()[0].id)
    click(button("Copy style"))
    const before = ps().draft
    clickItem(els().find((e) => e.type === "shape")!.id)
    expect(ps().draft).toBe(before)
    expect(island.get().notice?.title).toBe("That style only fits text")
  })

  it("says a locked item is locked", () => {
    const [header, line] = texts()
    act(() => ps().updateElement(line.id, { locked: true }))
    pick(header.id)
    click(button("Copy style"))
    clickItem(line.id)
    expect(texts()[1].fontSize).toBe(line.fontSize)
    expect(island.get().notice?.title).toBe("That item is locked")
  })

  it("works from the keyboard, and Esc stops the painter before anything else", () => {
    const [header, line] = texts()
    pick(header.id)
    click(button("Copy style"))
    pick(line.id)
    press(canvas(), "Enter")
    expect(texts()[1].fontSize).toBe(130)
    expect(studioUi.get().editingTextId).toBeNull()
    press(canvas(), "Escape")
    expect(studioUi.get().painting).toBe(false)
    expect(ps().selectedIds).toEqual([line.id])
    expect(ps().isEditorOpen).toBe(true)
  })

  it("copies and pastes with the keys", () => {
    const [header, line] = texts()
    pick(header.id)
    press(canvas(), "C", { ctrlKey: true, shiftKey: true })
    pick(line.id)
    press(canvas(), "V", { ctrlKey: true, shiftKey: true })
    expect(texts()[1].fontSize).toBe(130)
    expect(els()).toHaveLength(3)
  })
})

describe("a design on every slide", () => {
  const openMenu = (name: string) => {
    const trigger = button(name)
    act(() => {
      trigger.focus()
      trigger.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }),
      )
    })
  }

  it("takes the background, shapes and pictures from the slide bar, and leaves the words", () => {
    act(() => ps().setSlideBackground({ type: "solid", color: "#123456" }))
    const words = texts()
    openMenu("Use on every slide")
    click(button("Background, shapes and pictures"))
    const { slides, master } = ps().draft!
    expect(slides.every((x) => x.background.color === "#123456")).toBe(true)
    expect(master.elements.map((e) => e.type)).toEqual(["shape"])
    expect(slides[0].elements).toEqual(words)
    expect(island.get().notice).toMatchObject({
      title: "On every slide, behind the words",
      detail: "Press Master below the slide to change it.",
    })
  })

  it("takes the background alone", () => {
    act(() => ps().setSlideBackground({ type: "solid", color: "#123456" }))
    openMenu("Use on every slide")
    click(button("Background only"))
    expect(ps().draft!.slides.every((x) => x.background.color === "#123456")).toBe(true)
    expect(ps().draft!.master.elements).toEqual([])
    expect(els()).toHaveLength(3)
  })
})

describe("what was heard while a slide is edited", () => {
  const bar = () => document.querySelector<HTMLElement>('[data-slot="studio-heard"]')
  const heard = (extra?: Partial<Heard>): Heard => ({
    key: "John 3:16",
    seq: 1,
    kind: "verse",
    title: "John 3:16",
    text: "For God so loved the world",
    preview: vi.fn(() => true),
    show: vi.fn(() => {
      useBroadcastStore.setState((s) => ({ programRev: s.programRev + 1 }))
      return true
    }),
    ...extra,
  })
  /** A text field somewhere in the Studio. */
  const studioBox = () =>
    document.querySelector('[role="dialog"]')!.appendChild(document.createElement("input"))
  const hear = (item: Heard) => {
    act(() => island.hear(item))
    // Presses in the first moments after it arrives were meant for something else.
    vi.setSystemTime(Date.now() + SETTLE_MS)
  }

  const show = () => [...bar()!.querySelectorAll("button")].at(-1)!
  const preview = () => [...bar()!.querySelectorAll("button")].at(-2)!

  it.each([
    [true, "John 3:16 is on screen", "success"],
    [false, "John 3:16 is up, but the room screen is off", "warn"],
  ])("shows it and stays on the slide, with Main on: %s", (outputOpen, title, tone) => {
    useOutputStore.setState({ outputOpen })
    const item = heard()
    hear(item)
    expect(bar()!.textContent).toContain("For God so loved the world")
    click(show())
    expect(item.show).toHaveBeenCalledOnce()
    expect(ps().isEditorOpen).toBe(true)
    expect(bar()).toBeNull()
    expect(island.get().notice).toMatchObject({ title, tone })
  })

  it("says nothing about the screen when nothing went up", () => {
    const item = heard({ show: vi.fn(() => false) })
    hear(item)
    click(show())
    expect(island.get().notice).toBeNull()
  })

  it("takes the Show key on the canvas, and leaves it to the words in a text box", () => {
    const item = heard()
    hear(item)
    const box = studioBox()
    expect(press(box, "Enter", { shiftKey: true }).defaultPrevented).toBe(false)
    expect(item.show).not.toHaveBeenCalled()
    box.remove()
    expect(press(canvas(), "Enter", { shiftKey: true }).defaultPrevented).toBe(true)
    expect(item.show).toHaveBeenCalledOnce()
  })

  it.each([
    ["the Show key", "Enter", { shiftKey: true }],
    ["a key the church picked", "j", { code: "KeyJ" }],
  ])("shows nothing on %s while the slides play over the bar", (_, key, mods) => {
    if (key === "j") useSettingsStore.setState({ hotkeys: { showHeard: "KeyJ" } })
    const item = heard()
    hear(item)
    act(() => useBroadcastStore.getState().toggleBlack())
    click(button("Preview"))
    const player = document.activeElement!
    expect(player.closest('[role="dialog"]')).not.toBeNull()
    press(player, key, mods)
    press(canvas(), key, mods)
    expect(item.show).not.toHaveBeenCalled()
    expect(useBroadcastStore.getState().program).toBeNull()
    press(player, "Escape")
    press(canvas(), key, mods)
    expect(item.show).toHaveBeenCalledOnce()
  })

  it("shows nothing on the Show key while another dialog covers it", () => {
    const item = heard()
    hear(item)
    const over = document.body.appendChild(document.createElement("div"))
    over.setAttribute("role", "alertdialog")
    over.dataset.state = "open"
    press(canvas(), "Enter", { shiftKey: true })
    expect(item.show).not.toHaveBeenCalled()
    over.remove()
    press(canvas(), "Enter", { shiftKey: true })
    expect(item.show).toHaveBeenCalledOnce()
  })

  it("goes back to the service with it in Preview", async () => {
    const item = heard()
    hear(item)
    click(preview())
    expect(item.preview).toHaveBeenCalledOnce()
    // It saves the deck first.
    await act(() => vi.waitFor(() => expect(ps().isEditorOpen).toBe(false)))
  })

  it("keeps its time running, so an old verse doesn't sit there", () => {
    hear(heard())
    expect(document.querySelector('[role="dialog"]')!.hasAttribute("data-shows-heard")).toBe(true)
    expect(island.get().hidesAt).toBe(Date.now() - SETTLE_MS + HEARD_MS)
  })
})
