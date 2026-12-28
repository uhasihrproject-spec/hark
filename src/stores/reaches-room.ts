import { feedCarries, useBroadcastStore } from "./broadcast-store"
import { useNdiFeeds } from "./ndi-store"
import { useOutputStore } from "./output-store"

/** The same as `useReachesRoom`, read once. */
export function reachesRoom(): boolean {
  if (useOutputStore.getState().outputOpen) return true
  const { audience } = useNdiFeeds.getState()
  return (audience.on || audience.unknown) && feedCarries(useBroadcastStore.getState())
}

/**
 * Whether what is on screen reaches the room, on Main or on its NDI feed. With
 * both off it reaches nobody, so its marks go amber: red says the room sees it.
 */
export function useReachesRoom(): boolean {
  const mainOn = useOutputStore((s) => s.outputOpen)
  const feedRuns = useNdiFeeds((s) => s.audience.on || s.audience.unknown)
  const carries = useBroadcastStore(feedCarries)
  return mainOn || (feedRuns && carries)
}
