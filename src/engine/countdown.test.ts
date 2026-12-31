import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(null)) }))
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
  emit: vi.fn(() => Promise.resolve()),
}))

import { invoke } from "@tauri-apps/api/core"
import { useBroadcastStore } from "@/stores"
import { isCleared, isHeld } from "@/stores/broadcast-store"
import { startCountdownWatch } from "./countdown"
import { island } from "./island"
import type { CountdownState } from "@/types"

const countdown = (onZero: CountdownState["onZero"], inMs: number): CountdownState => ({
  endsAtEpochMs: Date.now() + inMs,
  message: "",
  onZero,
})

describe("countdown watch", () => {
  let stop: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    useBroadcastStore.setState({
      programCountdown: null,
      preBlackCountdown: null,
      waitingCountdown: null,
      cover: "none",
    })
    island.reset()
    stop = startCountdownWatch()
  })

  afterEach(() => {
    stop()
    vi.useRealTimers()
  })

  it("clears a black-at-zero countdown when it ends", () => {
    useBroadcastStore.setState({ programCountdown: countdown("black", 5000) })
    vi.advanceTimersByTime(4999)
    expect(useBroadcastStore.getState().programCountdown).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(useBroadcastStore.getState().programCountdown).toBeNull()
  })

  it("stops holding a black-at-zero countdown that ends while the screens are blank", () => {
    useBroadcastStore.getState().startCountdown(countdown("black", 5000))
    useBroadcastStore.getState().toggleBlack()
    expect(isHeld(useBroadcastStore.getState())).toBe(true)

    vi.advanceTimersByTime(5000)
    expect(useBroadcastStore.getState().preBlackCountdown).toBeNull()
    expect(isHeld(useBroadcastStore.getState())).toBe(false)
  })

  it("leaves no words cleared once a black-at-zero countdown ends under Clear", () => {
    useBroadcastStore.getState().startCountdown(countdown("black", 5000))
    useBroadcastStore.getState().toggleClear()
    vi.advanceTimersByTime(4999)
    expect(isCleared(useBroadcastStore.getState())).toBe(true)

    vi.advanceTimersByTime(1)
    expect(useBroadcastStore.getState()).toMatchObject({ cover: "none", programCountdown: null })
  })

  it.each(["hold", "message"] as const)("leaves a %s countdown on screen", (onZero) => {
    useBroadcastStore.setState({ programCountdown: countdown(onZero, 1000) })
    vi.advanceTimersByTime(2000)
    expect(useBroadcastStore.getState().programCountdown).not.toBeNull()
  })

  it.each(["black", "hold", "message"] as const)(
    "ends a %s countdown out of sight, says so once and leaves the room alone",
    (onZero) => {
      const store = useBroadcastStore.getState
      const verse = { reference: "John 3:16", segments: [{ text: "For God so loved" }] }
      store().startCountdown(countdown(onZero, 5000))
      store().setProgram(verse)
      const { programRev } = store()
      vi.mocked(invoke).mockClear()
      const say = vi.spyOn(island, "notify")

      vi.advanceTimersByTime(4999)
      expect(store().waitingCountdown).not.toBeNull()
      expect(say).not.toHaveBeenCalled()
      vi.advanceTimersByTime(60_000)
      expect(store().waitingCountdown).toBeNull()
      expect(say).toHaveBeenCalledOnce()
      expect(store().program).toEqual(verse)
      expect(store().programRev).toBe(programRev)
      expect(invoke).not.toHaveBeenCalled()
      say.mockRestore()
    },
  )

  it("ends on screen as set after it was brought back, and says nothing", () => {
    const store = useBroadcastStore.getState
    const say = vi.spyOn(island, "notify")
    store().startCountdown(countdown("black", 5000))
    store().setProgram({ reference: "John 3:16", segments: [{ text: "x" }] })
    vi.advanceTimersByTime(3000)
    store().resumeCountdown()
    vi.advanceTimersByTime(2000)
    expect(isHeld(store())).toBe(false)
    expect(store().programCountdown).toBeNull()
    expect(say).not.toHaveBeenCalled()
    say.mockRestore()
  })

  it("does not clear a countdown that replaced the one it armed for", () => {
    useBroadcastStore.setState({ programCountdown: countdown("black", 1000) })
    const next = countdown("hold", 1000)
    useBroadcastStore.setState({ programCountdown: next })
    vi.advanceTimersByTime(2000)
    expect(useBroadcastStore.getState().programCountdown).toBe(next)
  })
})
