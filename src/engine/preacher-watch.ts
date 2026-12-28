import { useCloudStore } from "@/stores/cloud-store"

const EVERY = 60 * 60_000

/**
 * Look for scriptures a preacher sent ahead: once Hark Cloud knows this
 * computer, when it changes church, and each hour. Without a sign-in none of
 * the code for it loads.
 */
export function startPreacherWatch(): () => void {
  const look = () => {
    if (!useCloudStore.getState().account) return
    import("./preacher-lists")
      .then((m) => m.lookForLists())
      .catch((e: unknown) => console.error("[scriptures ahead] not looked for", e))
  }
  const stop = useCloudStore.subscribe(({ account }, { account: was }) => {
    if (account && (!was || account.church?.id !== was.church?.id)) look()
  })
  look()
  const hourly = setInterval(look, EVERY)
  return () => {
    stop()
    clearInterval(hourly)
  }
}
