/** A pointer that moved this lately is taken to be on its way to something. */
const AIM_MS = 2000

/** What the pointer was over when it last moved or pressed, inside out, and when. */
let aim = { over: [] as EventTarget[], at: -AIM_MS }
/** Whether a key has been pressed since. */
let keyed = false

if (typeof window !== "undefined") {
  let spot = ""
  const note = (e: PointerEvent) => {
    // A webview also says so when the page moves under a pointer at rest.
    const now = `${e.screenX},${e.screenY}`
    if (e.type === "pointermove" && now === spot) return
    spot = now
    aim = { over: e.composedPath(), at: performance.now() }
    keyed = false
  }
  window.addEventListener("pointermove", note, { capture: true, passive: true })
  window.addEventListener("pointerdown", note, { capture: true, passive: true })
  window.addEventListener("keydown", () => void (keyed = true), { capture: true, passive: true })
}

/** Whether a key came after the pointer last moved, so nobody is reaching for a row. */
export const onKeys = () => keyed

/**
 * Do something nobody pressed for that moves the rows of `box`, such as a
 * scroll to a verse just heard, once the pointer is no longer on its way to
 * one of them: at once, when it leaves, or when it has rested a while. Without
 * this the press lands on whichever row slid under it. `offButton` is how long
 * it has to rest off the buttons of `box`, when only those act on one press.
 * Returns how to call it off.
 */
export function afterAim(box: Element, move: () => void, offButton = AIM_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const callOff = () => {
    clearTimeout(timer)
    box.removeEventListener("pointerleave", go)
  }
  const go = () => {
    callOff()
    move()
  }
  const check = () => {
    // Still in `box`: Show goes from under the pointer when its row goes on air.
    const onButton = aim.over.some((el) => el instanceof HTMLButtonElement && box.contains(el))
    const rest = onButton ? AIM_MS : offButton
    const wait = aim.over.includes(box) ? aim.at + rest - performance.now() : 0
    if (wait > 0) timer = setTimeout(check, wait)
    else go()
  }
  box.addEventListener("pointerleave", go)
  check()
  return callOff
}
