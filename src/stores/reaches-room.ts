import { feedCarries, isCleared, useBroadcastStore } from "./broadcast-store"
import { useNdiFeeds, useNdiStore } from "./ndi-store"
import { useOutputStore } from "./output-store"

/** A see-through feed has no background to leave under Clear. */
const seeThrough = (s: ReturnType<typeof useNdiStore.getState>) =>
  s.audience.alphaMode !== "noneOpaque"

/** Whether the NDI feed has anything of what is on screen. */
export function useFeedCarries(): boolean {
  const clearsAll = useNdiStore(seeThrough)
  return useBroadcastStore((s) => feedCarries(s) && !(isCleared(s) && clearsAll))
}

/** The same as `useReachesRoom`, read once. */
export function reachesRoom(): boolean {
  if (useOutputStore.getState().outputOpen) return true
  const { audience } = useNdiFeeds.getState()
  const s = useBroadcastStore.getState()
  const carries = feedCarries(s) && !(isCleared(s) && seeThrough(useNdiStore.getState()))
  return (audience.on || audience.unknown) && carries
}

/**
 * Whether what is on screen reaches the room, on Main or on its NDI feed. With
 * both off it reaches nobody, so its marks go amber: red says the room sees it.
 */
export function useReachesRoom(): boolean {
  const mainOn = useOutputStore((s) => s.outputOpen)
  const feedRuns = useNdiFeeds((s) => s.audience.on || s.audience.unknown)
  const carries = useFeedCarries()
  return mainOn || (feedRuns && carries)
}
