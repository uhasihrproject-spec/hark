import { useBroadcastStore } from "@/stores"
import { countdownGone } from "@/stores/broadcast-store"
import type { CountdownState } from "@/types"
import { notify } from "./notify"

type Slot = "programCountdown" | "preBlackCountdown" | "waitingCountdown"

/**
 * A countdown set to go black at zero ends at its deadline, whether it is on
 * air or held behind a blank screen. On air it clears the program. Held, it
 * stops being held, so unblanking doesn't bring back a finished countdown.
 * One running out of sight always ends there, whatever it was set to do: the
 * room's screen stays as it is, and only the operator is told.
 * This lives here so it fires whether or not the Program monitor is mounted.
 */
export function startCountdownWatch(): () => void {
  const stops = (["programCountdown", "preBlackCountdown", "waitingCountdown"] as const).map(watch)
  return () => {
    for (const stop of stops) stop()
  }
}

function watch(slot: Slot): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let watching: CountdownState | null = null

  const arm = (countdown: CountdownState | null) => {
    if (countdown === watching) return
    watching = countdown
    clearTimeout(timer)
    if (!countdown || (slot !== "waitingCountdown" && countdown.onZero !== "black")) return
    timer = setTimeout(
      () => {
        const store = useBroadcastStore.getState()
        if (store[slot] !== countdown) return
        if (slot === "programCountdown") store.stopCountdown()
        else if (slot === "preBlackCountdown") useBroadcastStore.setState(countdownGone(store))
        else {
          useBroadcastStore.setState({ waitingCountdown: null })
          notify.info("The countdown has finished", {
            id: "countdown-finished",
            detail: "It ran out of sight, so nothing changed on the room's screen.",
            wait: true,
          })
        }
      },
      Math.max(0, countdown.endsAtEpochMs - Date.now()),
    )
  }

  arm(useBroadcastStore.getState()[slot])
  const unsubscribe = useBroadcastStore.subscribe((s) => arm(s[slot]))
  return () => {
    unsubscribe()
    clearTimeout(timer)
  }
}
