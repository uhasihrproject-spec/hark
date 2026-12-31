import { afterEach, describe, it, expect, vi } from "vitest"
import { formatRemaining, showTimeLeft } from "@/lib/countdown"

describe("formatRemaining", () => {
  it("formats sub-hour durations as m:ss", () => {
    expect(formatRemaining(5 * 60_000)).toBe("5:00")
    expect(formatRemaining(90_000)).toBe("1:30")
    expect(formatRemaining(9_000)).toBe("0:09")
  })

  it("rounds up partial seconds so a fresh 5:00 reads 5:00, not 4:59", () => {
    expect(formatRemaining(5 * 60_000 - 1)).toBe("5:00")
    expect(formatRemaining(500)).toBe("0:01")
  })

  it("clamps negatives to 0:00", () => {
    expect(formatRemaining(0)).toBe("0:00")
    expect(formatRemaining(-5000)).toBe("0:00")
  })

  it("formats durations of an hour or more as h:mm:ss", () => {
    expect(formatRemaining(3_600_000)).toBe("1:00:00")
    expect(formatRemaining(3_661_000)).toBe("1:01:01")
  })
})

describe("showTimeLeft", () => {
  afterEach(() => vi.useRealTimers())

  it("writes each second down to zero, then says so once and rests", () => {
    vi.useFakeTimers()
    const el = { textContent: "" } as HTMLElement
    const ended = vi.fn()
    showTimeLeft(el, Date.now() + 2_500, ended)
    expect(el.textContent).toBe("0:03")
    vi.advanceTimersByTime(600)
    expect(el.textContent).toBe("0:02")
    vi.advanceTimersByTime(2_000)
    expect(el.textContent).toBe("0:00")
    expect(ended).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("stops when told to", () => {
    vi.useFakeTimers()
    const stop = showTimeLeft({ textContent: "" } as HTMLElement, Date.now() + 5_000)
    stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
