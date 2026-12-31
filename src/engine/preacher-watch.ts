import { ownerOf, useCloudStore } from "@/stores/cloud-store"

const EVERY = 60 * 60_000

/**
 * Look for scriptures a preacher sent ahead: once Hark Cloud knows this
 * computer, when it changes church or account, and each hour. What was sent to
 * the one before is put away first. Without a sign-in none of the code loads.
 */
export function startPreacherWatch(): () => void {
  const look = (changed = false) => {
    if (!changed && !useCloudStore.getState().account) return
    import("./preacher-lists")
      .then((m) => {
        if (changed) m.forgetSent()
        if (useCloudStore.getState().account) return m.lookForLists()
      })
      .catch((e: unknown) => console.error("[scriptures ahead] not looked for", e))
  }
  const stop = useCloudStore.subscribe(({ account }, { account: was }) => {
    if (ownerOf(account)?.key !== ownerOf(was)?.key) look(was !== null)
  })
  look()
  const hourly = setInterval(() => look(), EVERY)
  return () => {
    stop()
    clearInterval(hourly)
  }
}
