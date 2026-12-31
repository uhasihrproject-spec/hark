import { useBibleStore, useBroadcastStore, useScheduleStore } from "@/stores"
import { passageOn, type VersionSide } from "@/stores/schedule-store"
import type { ScriptureScheduleItem } from "@/types"

/**
 * The passage of `side` that can change version: null with no verse there, or
 * with one Bible on this computer.
 */
export function useSwitchable(side: VersionSide): ScriptureScheduleItem | null {
  useScheduleStore((s) => (side === "screen" ? s.liveItem : s.cuedItem))
  const item = useBroadcastStore(() => passageOn(side))
  const several = useBibleStore((s) => s.translations.length > 1)
  return several ? item : null
}
