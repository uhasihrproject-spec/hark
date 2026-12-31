import { PHONE_MIC } from "@/lib/phone-mic"
import { useAudioStore } from "@/stores/audio-store"
import { useRemoteStore } from "@/stores/remote-store"
import { useSettingsStore } from "@/stores/settings-store"
import type { DeviceInfo } from "@/types"

/** The mic id that means the system default. */
export const DEFAULT = "__default__"

/** The name of the computer's default mic, unless it is only called "default". */
export function systemDefault(devices: DeviceInfo[]): string | undefined {
  const name = devices.find((d) => d.is_default)?.name
  return name && name.toLowerCase() !== "default" ? name : undefined
}

/**
 * The mic choice: the listed mics, the system default's name, a saved mic
 * that is no longer plugged in, and the preacher's phone. The select here and
 * the first launch cards both read it.
 */
export function useMicChoices() {
  const devices = useAudioStore((s) => s.devices)
  const lost = useAudioStore((s) => s.sourceLost)
  const listed = useAudioStore((s) => s.listed)
  const deviceId = useSettingsStore((s) => s.audioDeviceId)
  const setDeviceId = useSettingsStore((s) => s.setAudioDeviceId)
  const phoneReady = useRemoteStore((s) => s.micReady)
  const missing =
    deviceId !== null &&
    deviceId !== PHONE_MIC &&
    (devices.length > 0 || listed || lost) &&
    !devices.some((d) => d.id === deviceId)
  return {
    devices,
    lost,
    fallback: systemDefault(devices),
    /** The saved mic's id when it is not plugged in, else null. */
    missing: missing ? deviceId : null,
    /** The phone's page is open on it and offers it as the mic. */
    phoneReady,
    value: deviceId ?? DEFAULT,
    choose: (v: string) => setDeviceId(v === DEFAULT ? null : v),
  }
}
