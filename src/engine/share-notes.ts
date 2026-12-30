/**
 * Share a sermon's notes on a Hark Cloud page and put the code for it in
 * Preview. Only the notes dialog loads this, so opening Hark doesn't.
 */
import { invoke } from "@tauri-apps/api/core"
import { versesBetween } from "@/lib/bible-reference"
import { fetchChapter } from "@/lib/chapters"
import { notesDeck, type QrSquares } from "@/lib/notes-slide"
import { stageResolution } from "@/lib/screen-geometry"
import { noteRows, notesRequest, wordsOf, type NoteRow } from "@/lib/sermon-notes"
import { pickSummaryTheme } from "@/lib/summary-theme"
import { useBibleStore } from "@/stores/bible-store"
import { previewTicket, useBroadcastStore } from "@/stores/broadcast-store"
import { currentOwner } from "@/stores/cloud-store"
import { useDetectionStore } from "@/stores/detection-store"
import { useOutputStore } from "@/stores/output-store"
import { usePresentationStore } from "@/stores/presentation-store"
import { scheduleActions, useScheduleStore } from "@/stores/schedule-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"
import { useSermonSummaryStore } from "@/stores/sermon-summary-store"
import { useSettingsStore } from "@/stores/settings-store"
import { forgetShared, rememberShared, type SharedNotes } from "@/stores/shared-notes-store"
import { asCloudError, markSignedOut } from "./cloud"
import { notify } from "./notify"
import { sermonState } from "./sermon/state"

const NOTICE = "sermon-notes"

type Ticked<T> = T & { on: boolean }

/** What the dialog starts with. */
export interface NotesDraft {
  sermonId: string
  startedAt: number
  title: string
  points: Ticked<{ text: string }>[]
  scriptures: Ticked<NoteRow>[]
}

/**
 * What was left out and put in the last time a sermon was shared, so opening
 * it again to fix a word doesn't put back what the operator had taken out.
 */
let last: { sermonId: string; title: string; out: Set<string>; in: Set<string> } | null = null

export function notesDraft(): NotesDraft {
  const { sermonId, startedAt, title, paragraphs, generation } = useSermonSummaryStore.getState()
  const { detections, heardAt } = useDetectionStore.getState()
  const before = last?.sermonId === sermonId ? last : null
  const rows = noteRows({
    shown: useSermonNotesStore.getState().shown,
    planned: useScheduleStore
      .getState()
      .items.flatMap((i) => (i.kind === "scripture" ? [i.verses] : [])),
    heard: detections,
    heardAt,
    startedAt,
    endedAt: sermonState.ended.get(generation)?.stoppedAt ?? null,
    translations: useBibleStore.getState().translations,
  })
  const on = (key: string, first: boolean) =>
    before?.in.has(key) || (first && !before?.out.has(key))
  return {
    sermonId,
    startedAt: startedAt ?? Date.now(),
    title: before?.title ?? title,
    points: paragraphs.map((text) => ({ text, on: on(text, true) })),
    scriptures: rows.map((r) => ({ ...r, on: on(r.id, r.used) })),
  }
}

/** The words of a heard range. Without them, its reference still goes in the notes. */
async function withWords(row: NoteRow): Promise<NoteRow> {
  if (!row.read) return row
  const { translationId, book, chapter, from, to } = row.read
  try {
    const verses = versesBetween(await fetchChapter(translationId, book, chapter), from, to)
    return { ...row, text: verses.length > 0 ? wordsOf(verses) : null }
  } catch (e) {
    console.error("[notes] a passage was not read", e)
    return row
  }
}

/** One code for each page, so taking a page down never takes another's code with it. */
const deckId = (url: string) => `notes-${url.split("/").at(-1)}`

const rowOf = (presentationId: string) =>
  useScheduleStore
    .getState()
    .items.find((i) => i.kind === "presentation" && i.presentationId === presentationId)

/**
 * Put the code's slide in the schedule, and in Preview unless something else
 * went there while Hark was busy. The room sees it only on Show. False when it
 * is only in the schedule.
 */
async function cueCode(
  { title, url }: SharedNotes,
  previewIsFree: () => boolean,
): Promise<boolean> {
  const qr = await invoke<QrSquares>("qr_squares", { text: url })
  const { themes, upsert } = usePresentationStore.getState()
  const theme = pickSummaryTheme(themes, null, useSettingsStore.getState().summaryThemeId)
  if (!theme) throw new Error("Hark has no look to draw the code with.")
  const { width: w, height: h } = stageResolution(useOutputStore.getState().monitor?.size)
  const deck = notesDeck({
    id: deckId(url),
    title,
    url,
    qr,
    master: theme.master,
    size: { w, h },
    now: Date.now(),
  })
  const free = previewIsFree()
  upsert(deck)
  const { updatePresentationItem, addPresentation } = useScheduleStore.getState()
  if (!updatePresentationItem(deck.id, deck.slides, deck.title, deck.size)) addPresentation(deck)
  const row = rowOf(deck.id)
  if (!row) throw new Error("The schedule didn't take the slide.")
  if (!free) return false
  if (!scheduleActions.selectItem(row.id, 0)) throw new Error("Preview didn't take the slide.")
  return true
}

const IN_PREVIEW = "The notes code is in Preview"
const PRESS_SHOW = "Press Show when you want the room to scan it."

function failed(title: string, e: unknown): void {
  const err = asCloudError(e)
  if (err.kind === "unauthorized") markSignedOut()
  notify.error(title, { id: NOTICE, detail: err.message })
}

/** Put the notes on their page, then their code in Preview. False when the page didn't change. */
export async function shareNotes(draft: NotesDraft): Promise<boolean> {
  // Sharing can take a while on a slow line. A verse cued meanwhile stays in Preview.
  const previewIsFree = previewTicket()
  const owner = currentOwner() ?? undefined
  const title = draft.title.trim() || "Sermon notes"
  let shared: SharedNotes
  try {
    const scriptures = await Promise.all(draft.scriptures.filter((r) => r.on).map(withWords))
    const reply = await invoke<{ url: string; expires_at: string }>("cloud_share_notes", {
      sermonId: draft.sermonId,
      notes: notesRequest({
        title,
        startedAt: draft.startedAt,
        points: draft.points.filter((p) => p.on).map((p) => p.text),
        scriptures,
      }),
    })
    shared = {
      sermonId: draft.sermonId,
      title,
      url: reply.url,
      expiresAt: reply.expires_at,
      owner,
    }
  } catch (e) {
    failed("The notes were not shared", e)
    return false
  }
  const keys = [
    ...draft.points.map((p) => ({ key: p.text, on: p.on })),
    ...draft.scriptures.map((r) => ({ key: r.id, on: r.on })),
  ]
  last = {
    sermonId: draft.sermonId,
    title: draft.title,
    out: new Set(keys.filter((k) => !k.on).map((k) => k.key)),
    in: new Set(keys.filter((k) => k.on).map((k) => k.key)),
  }
  void rememberShared(shared)
  await showCode(shared, previewIsFree)
  return true
}

/** Put the code of notes that are already up in Preview. */
export async function showCode(
  shared: SharedNotes,
  previewIsFree: () => boolean = previewTicket(),
): Promise<void> {
  try {
    if (await cueCode(shared, previewIsFree))
      notify.success(IN_PREVIEW, { id: NOTICE, detail: PRESS_SHOW })
    else
      notify.success("The notes code is in the schedule", {
        id: NOTICE,
        detail: "You put something else in Preview meanwhile, so it was left there.",
      })
  } catch (e) {
    console.error("[notes] the code was not made", e)
    notify.error("The notes are up, but their code wasn't made", {
      id: NOTICE,
      detail: `They are at ${shared.url.replace(/^https?:\/\//, "")}. Share them again to try the code once more.`,
    })
  }
}

/** Take a page down, and its code out of the schedule. False when the page is still up. */
export async function takeDownNotes({ sermonId, url }: SharedNotes): Promise<boolean> {
  try {
    await invoke("cloud_remove_notes", { sermonId })
  } catch (e) {
    failed("The notes are still up", e)
    return false
  }
  void forgetShared(url)
  const id = deckId(url)
  const row = rowOf(id)
  if (row) useScheduleStore.getState().removeItem(row.id)
  usePresentationStore.getState().removeItem(id)
  const { liveItem } = useScheduleStore.getState()
  const onAir =
    liveItem?.kind === "presentation" &&
    liveItem.presentationId === id &&
    useBroadcastStore.getState().programSlide !== null
  if (onAir)
    notify.warn("The notes are down, but their code is still on screen", {
      id: NOTICE,
      detail: "It opens nothing now. Show something else or press Blank.",
    })
  else notify.success("The notes are down", { id: NOTICE, detail: "Their code opens nothing now." })
  return true
}
