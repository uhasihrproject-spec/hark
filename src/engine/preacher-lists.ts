/**
 * The scriptures a preacher sends ahead of a service through Hark Cloud, and
 * the link they send them from. They only ever go in the schedule, and only
 * when the operator adds them.
 */
import { invoke } from "@tauri-apps/api/core"
import { useBibleStore } from "@/stores/bible-store"
import { currentOwner } from "@/stores/cloud-store"
import {
  hydratePreacherLists,
  keepLink,
  markAdded,
  usePreacherListsStore,
  type SentList,
} from "@/stores/preacher-lists-store"
import { openScriptureList, useScriptureListStore } from "@/stores/scripture-list-store"
import { asCloudError, markSignedOut, refreshAccount } from "./cloud"
import { notify } from "./notify"

const NOTICE = "preacher-lists"
/** What the server takes for one link. */
const MAX_VERSIONS = 60

/** "Sunday 3 January". */
export function dayInWords(forDate: string): string {
  const day = new Date(`${forDate}T12:00:00`)
  return Number.isNaN(day.getTime())
    ? forDate
    : day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })
}

/** Today here, as the server writes days. */
export const today = (now = new Date()) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-")

/**
 * The lists to show, soonest first. A preacher who changes their mind sends
 * the whole list again, so only their newest one for a day counts.
 */
export function newestLists(lists: readonly SentList[]): SentList[] {
  const seen = new Set<string>()
  return [...lists]
    .sort((a, b) => a.for_date.localeCompare(b.for_date) || b.sent_at.localeCompare(a.sent_at))
    .filter((l) => {
      const key = `${l.for_date} ${l.sent_by?.trim().toLowerCase() ?? ""}`
      return !seen.has(key) && seen.add(key)
    })
}

/**
 * Read the lists. Rejects with a CloudError when they could not be read. An
 * answer that comes after somebody else signed in, or after a change of
 * church, is not theirs and is left out.
 */
export async function readLists(): Promise<SentList[]> {
  await hydratePreacherLists()
  const owner = currentOwner()?.key
  const late = () => currentOwner()?.key !== owner
  try {
    const lists = newestLists(await invoke<SentList[]>("cloud_plans"))
    if (late()) return []
    usePreacherListsStore.setState({ lists })
    return lists
  } catch (e) {
    if (late()) return []
    const err = asCloudError(e)
    if (err.kind === "unauthorized") markSignedOut()
    throw err
  }
}

/** Lists the operator was told about since Hark opened. */
const told = new Set<string>()

/** Say so when a preacher has sent scriptures nobody has added yet. No answer says nothing. */
export async function lookForLists(): Promise<void> {
  const lists = await readLists().catch((e: unknown) => {
    console.warn("[scriptures ahead] the lists were not read", e)
    return []
  })
  const { added } = usePreacherListsStore.getState()
  const list = lists.find((l) => l.for_date >= today() && !added.includes(l.id) && !told.has(l.id))
  if (!list) return
  told.add(list.id)
  notify.info(`Scriptures for ${dayInWords(list.for_date)}`, {
    id: NOTICE,
    detail: `${list.sent_by ?? "The preacher"} sent them for the schedule.`,
    action: { label: "Open", run: () => openScriptureList(list.id) },
    ms: 30_000,
    wait: true,
  })
}

/** Put away what was sent to the church or account this computer no longer acts for. */
export function forgetSent(): void {
  usePreacherListsStore.setState({ lists: [] })
  told.clear()
  notify.clear(NOTICE)
  const { draft } = useScriptureListStore.getState()
  // Words changed here are the operator's own, so those stay.
  const theirs = draft.sent !== null && draft.text === draft.sent.scriptures
  useScriptureListStore.setState({
    wanted: null,
    draft: theirs ? { text: "", bible: null, sent: null } : { ...draft, sent: null },
  })
}

/** This church's or account's link, kept from the last time it was asked for. */
export function savedLink(): string | null {
  const { link } = usePreacherListsStore.getState()
  return link && link.owner === currentOwner()?.key ? link.url : null
}

/**
 * Ask for the link a preacher sends from, with the Bibles on this computer.
 * It stays the same until `renew`. Rejects with a CloudError.
 */
export async function askForLink(renew = false): Promise<string> {
  const { translations, activeTranslationId } = useBibleStore.getState()
  const active = translations.find((t) => t.id === activeTranslationId)?.abbreviation
  // The church's own Bible stays on the list when there are too many.
  const versions = [...new Set([active, ...translations.map((t) => t.abbreviation)])]
    .filter((v): v is string => !!v)
    .slice(0, MAX_VERSIONS)
  const owner = currentOwner()?.key
  if (!owner) {
    void refreshAccount()
    throw asCloudError(new Error("Hark is still checking your account. Try again in a moment."))
  }
  try {
    const { url } = await invoke<{ url: string }>("cloud_plan_link", {
      request: { versions, version: active ?? null, renew },
    })
    void keepLink({ url, owner })
    return url
  } catch (e) {
    const err = asCloudError(e)
    if (err.kind === "unauthorized") markSignedOut()
    throw err
  }
}

/** Delete a list for good. False, and said, when it is still there. */
export async function deleteList(list: SentList): Promise<boolean> {
  try {
    await invoke("cloud_remove_plan", { id: list.id })
  } catch (e) {
    const err = asCloudError(e)
    if (err.kind === "unauthorized") markSignedOut()
    notify.error("The list was not deleted", { id: NOTICE, detail: err.message })
    return false
  }
  usePreacherListsStore.setState((s) => ({ lists: s.lists.filter((l) => l.id !== list.id) }))
  void markAdded(list.id)
  return true
}
