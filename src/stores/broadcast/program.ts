/** What is on the live output window, and the actions that change it. */
import { nextBuildStep } from "@/lib/element-builds"
import { DEFAULT_TRANSITION } from "@/types/transition"
import { programFrame, programTheme, pushToOutput } from "./output"
import { NO_BLACK_SNAPSHOT, stillRunning } from "./on-air"
import type { BroadcastState, Part, ProgramState } from "./state"

/**
 * Numbers every seek and restart of the live clip. It never goes back down,
 * so a fresh copy of a clip never reuses a token the output has applied: the
 * output would take the new seek for one it already made and skip it.
 */
let playbackToken = 0
export const nextPlaybackToken = () => ++playbackToken

/** New content takes the place of what Blank held. A held countdown carries on out of sight. */
function replaceHeld(s: BroadcastState) {
  const waitingCountdown = stillRunning(s.programCountdown, s.preBlackCountdown, s.waitingCountdown)
  return { ...NO_BLACK_SNAPSHOT, waitingCountdown }
}

export const program: Part<ProgramState> = (set, get) => ({
  program: null,
  programMedia: null,
  programSlide: null,
  programCountdown: null,
  waitingCountdown: null,
  programKind: null,
  programRev: 0,
  programSource: null,
  programBackgroundKey: "__black__",
  programForegroundKey: null,
  programTransition: DEFAULT_TRANSITION,
  programBuildStep: 0,
  take: () => {
    set((s) => ({
      program: s.preview,
      programMedia: s.previewMedia,
      programSlide: s.previewSlide,
      programKind: s.previewKind,
      programSource: null,
      programCountdown: null,
      waitingCountdown: stillRunning(s.programCountdown, s.waitingCountdown),
      programBuildStep: 0,
      programRev: s.programRev + 1,
      ...(s.preview || s.previewMedia || s.previewSlide ? replaceHeld(s) : {}),
    }))
    void get().syncProgramToOutput()
  },
  setProgram: (program, media = null, slide = null, kind = null, source = null, builds = 0) => {
    const s = get()
    set({
      program,
      programMedia: media,
      programSlide: slide,
      programKind: kind,
      programSource: source,
      programCountdown: null,
      waitingCountdown: stillRunning(s.programCountdown, s.waitingCountdown),
      programBuildStep: builds,
      programRev: s.programRev + 1,
      ...(program || media || slide ? replaceHeld(s) : {}),
    })
    void get().syncProgramToOutput()
  },
  setProgramMedia: (patch) => {
    const current = get().programMedia
    if (!current) return
    const next = { ...current, ...patch }
    if (patch.seekToken !== undefined) next.seekToken = nextPlaybackToken()
    if (patch.restartToken !== undefined) next.restartToken = nextPlaybackToken()
    const moves = patch.seekToken !== undefined || patch.restartToken !== undefined
    // Blank paused it on its last frame. These set it going again.
    if (current.ended && (moves || patch.loop)) {
      next.ended = undefined
      next.paused = patch.paused
    }
    set({ programMedia: next })
    void get().syncProgramToOutput()
  },
  clearProgram: () => {
    set({
      program: null,
      programMedia: null,
      programSlide: null,
      programKind: null,
      programSource: null,
      programCountdown: null,
      programBuildStep: 0,
      programRev: get().programRev + 1,
      ...replaceHeld(get()),
    })
    void get().syncProgramToOutput()
  },
  startCountdown: (countdown) => {
    // One that is already over would only take down what the room sees.
    if (countdown.endsAtEpochMs <= Date.now()) return
    set({
      program: null,
      programMedia: null,
      programSlide: null,
      programKind: null,
      programSource: null,
      programCountdown: countdown,
      waitingCountdown: null,
      programBuildStep: 0,
      programRev: get().programRev + 1,
      ...NO_BLACK_SNAPSHOT,
    })
    void get().syncProgramToOutput()
  },
  resumeCountdown: () => {
    const { waitingCountdown: countdown } = get()
    if (!countdown) return
    // In its last second it would only swap what the room sees for a flash and then black.
    if (countdown.onZero === "black" && countdown.endsAtEpochMs - Date.now() < 1000) return
    get().startCountdown(countdown)
  },
  // Stops a held countdown too. The screens stay blank.
  stopCountdown: () => {
    // Out of sight the screen doesn't change, so nothing is sent to it.
    if (get().waitingCountdown) return set({ waitingCountdown: null })
    set((s) => ({ programCountdown: null, preBlackCountdown: null, programRev: s.programRev + 1 }))
    void get().syncProgramToOutput()
  },
  syncProgramToOutput: (cut) => {
    const s = get()
    const theme = programTheme(s)
    if (!theme) return Promise.resolve(false)
    const frame = programFrame(s, theme)
    set({
      programBackgroundKey: frame.backgroundKey,
      programForegroundKey: frame.foregroundKey,
      programTransition: frame.transition,
    })
    return pushToOutput(frame, cut)
  },
  stepProgramBuild: (delta) => {
    const s = get()
    if (!s.programSlide) return false
    const next = nextBuildStep(s.programSlide, s.programBuildStep, delta)
    if (next === null) return false
    set({ programBuildStep: next, programRev: s.programRev + 1 })
    void get().syncProgramToOutput()
    return true
  },
})
