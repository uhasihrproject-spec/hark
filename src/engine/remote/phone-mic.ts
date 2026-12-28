import { PHONE_MIC } from "@/lib/phone-mic"
import { useRemoteStore } from "@/stores/remote-store"
import { useSettingsStore } from "@/stores/settings-store"
import { notify } from "../notify"

const NOTICE = "phone-mic"

/**
 * The preacher's phone as the mic. A phone only offers itself: the operator
 * says yes here or in Settings, and nothing is heard from it before that.
 */
export function watchPhoneMic(): () => void {
  // A phone whose link drops and comes back must not ask again after a no.
  let refused = false
  const chosen = () => useSettingsStore.getState().audioDeviceId === PHONE_MIC
  const stops = [
    useRemoteStore.subscribe((s, prev) => {
      if (!s.servers.running && prev.servers.running) refused = false
      if (s.micReady === prev.micReady) return
      if (!s.micReady || refused || chosen()) return notify.clear(NOTICE)
      notify.info("A phone is ready to be the microphone", {
        id: NOTICE,
        detail: "Hark will listen to it in place of the computer's mic.",
        action: {
          label: "Use the phone",
          run: () => useSettingsStore.getState().setAudioDeviceId(PHONE_MIC),
        },
        onDismiss: () => (refused = true),
        requeue: false,
        wait: true,
      })
    }),
    useSettingsStore.subscribe((s, prev) => {
      if (s.audioDeviceId !== prev.audioDeviceId) notify.clear(NOTICE)
    }),
  ]
  return () => stops.forEach((stop) => stop())
}
