/** Put a preacher's scriptures in the schedule: typed or pasted here, or sent ahead from their phone. */
import { useCallback, useEffect, useRef, useState } from "react"
import { TriangleAlertIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { StudioConfirm } from "@/components/ui/confirm"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { asCloudError, signIn } from "@/engine/cloud"
import { isKeyboardHome } from "@/engine/key-focus"
import { askForLink, dayInWords, deleteList, readLists, savedLink } from "@/engine/preacher-lists"
import { addRows, bibleNamed, readList, type ListRow } from "@/engine/scripture-list"
import { useBibleStore } from "@/stores/bible-store"
import { ownerOf, useCloudStore } from "@/stores/cloud-store"
import { markAdded, usePreacherListsStore, type SentList } from "@/stores/preacher-lists-store"
import { useScriptureListStore, type ListDraft } from "@/stores/scripture-list-store"

/** What one link takes, so a list typed here could be sent from there too. */
const MAX_LENGTH = 4000
/** Long enough that a line is checked once typed, not at each letter. */
const CHECK_AFTER_MS = 300

const close = () => useScriptureListStore.setState({ open: false, wanted: null })
const change = (draft: ListDraft) => useScriptureListStore.setState({ draft })
const linesIn = (text: string) => text.split("\n").filter((l) => l.trim()).length
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

/** Focus goes back to the Schedule menu when the keys were there, and otherwise stays on the page. */
function backToSchedule(e: Event) {
  e.preventDefault()
  const menu = document.querySelector<HTMLElement>(
    '[data-slot="schedule-panel"] [aria-haspopup="menu"]',
  )
  if (menu && isKeyboardHome(menu)) menu.focus()
}

export function ScripturesDialog() {
  const open = useScriptureListStore((s) => s.open)
  return (
    <Dialog open={open} onOpenChange={(on) => !on && close()}>
      <DialogContent
        flush
        className="flex max-h-[calc(100%-2rem)] flex-col sm:max-w-3xl"
        onCloseAutoFocus={backToSchedule}
      >
        <ScripturesForm />
      </DialogContent>
    </Dialog>
  )
}

const draftOf = (sent: SentList): ListDraft => ({
  text: sent.scriptures,
  bible: bibleNamed(sent.version)?.id ?? null,
  sent,
})

function ScripturesForm() {
  const translations = useBibleStore((s) => s.translations)
  const active = useBibleStore((s) => s.activeTranslationId)
  const draft = useScriptureListStore((s) => s.draft)
  const [asked, setAsked] = useState<SentList | null>(null)
  const [checked, setChecked] = useState<{ text: string; bible: number; rows: ListRow[] } | null>(
    null,
  )
  const bible = draft.bible ?? active

  // Words typed here and not added yet are not thrown away for a sent list.
  const typed = draft.text.trim() !== "" && draft.text !== draft.sent?.scriptures
  const load = (list: SentList) => (typed ? setAsked(list) : change(draftOf(list)))

  // The notice opens the dialog with a list, once.
  const wanted = useScriptureListStore((s) => s.wanted)
  const lists = usePreacherListsStore((s) => s.lists)
  const arrived = wanted ? lists.find((l) => l.id === wanted) : undefined
  useEffect(() => {
    if (!arrived) return
    useScriptureListStore.setState({ wanted: null })
    load(arrived)
    // Only a new arrival loads a list, never a keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load is new on every render
  }, [arrived])

  useEffect(() => {
    let current = true
    const { text } = draft
    const timer = setTimeout(
      () => {
        readList(text, bible)
          .then((rows) => current && setChecked({ text, bible, rows }))
          .catch((e: unknown) => {
            console.error("[scriptures ahead] the list was not checked", e)
            const note = "Couldn't read the Bible just now. Change the line to try again."
            if (current) setChecked({ text, bible, rows: [{ text, found: null, note }] })
          })
      },
      checked ? CHECK_AFTER_MS : 0,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `checked` only sets how long to wait
  }, [draft.text, bible])

  const ready = checked?.text === draft.text && checked.bible === bible
  const rows = draft.text.trim() ? (checked?.rows ?? []) : []
  const good = rows.filter((r) => r.found)
  const bad = rows.filter((r) => !r.found)
  const chosen = translations.find((t) => t.id === bible)
  const missing = draft.sent?.version && !bibleNamed(draft.sent.version) && draft.bible === null

  const add = () => {
    addRows(rows)
    if (draft.sent) void markAdded(draft.sent.id)
    // What could not be read stays, to be put right.
    change({ bible: draft.bible, sent: null, text: bad.map((r) => r.text).join("\n") })
    if (bad.length === 0) close()
  }

  return (
    <>
      <DialogHeader className="shrink-0 border-b border-hairline py-5 pr-14 pl-6">
        <DialogTitle>Scriptures from the preacher</DialogTitle>
        <DialogDescription>
          Type or paste them, or open a list the preacher sent. They go in the schedule in this
          order. Nothing goes on screen.
        </DialogDescription>
      </DialogHeader>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        <SentLists onOpen={load} opened={draft.sent?.id} />

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="scripture-list" className="text-xs text-text-3">
                One scripture on each line, with a Bible after it if you like.
              </label>
              <Textarea
                id="scripture-list"
                value={draft.text}
                maxLength={MAX_LENGTH}
                spellCheck={false}
                placeholder={"Psalm 23\nJohn 3:16-18\nRomans 8:28 KJV"}
                className="max-h-60 min-h-28"
                onChange={(e) => change({ ...draft, text: e.target.value })}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="scripture-list-bible" className="text-xs text-text-3">
                Bible for lines that don't name one
              </label>
              <Select
                value={String(bible)}
                onValueChange={(v) => change({ ...draft, bible: Number(v) })}
              >
                <SelectTrigger id="scripture-list-bible" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {translations.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>
                      {t.abbreviation} · {t.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {missing && (
                <Warning>
                  They chose {draft.sent!.version}, which isn't on this computer. These are in{" "}
                  {chosen?.abbreviation}.
                </Warning>
              )}
            </div>
          </div>
          <section aria-label="What goes in the schedule" className="min-w-0">
            <h3 className="mb-1 text-xs text-text-3">What goes in the schedule</h3>
            {rows.length === 0 ? (
              <p className="text-sm text-text-2">Each scripture shows here as you type it.</p>
            ) : (
              <ul className="flex flex-col">
                {rows.map((r, i) => (
                  <li key={i} className="border-t border-hairline py-2 text-sm first:border-t-0">
                    {r.found ? (
                      <>
                        <p className="font-semibold wrap-anywhere">
                          {r.found.reference}{" "}
                          <span className="font-normal text-text-3">{r.found.version}</span>
                        </p>
                        <p className="truncate text-xs text-text-3">{r.found.verses[0]!.text}</p>
                      </>
                    ) : (
                      <p className="font-semibold wrap-anywhere">{r.text}</p>
                    )}
                    {r.note && <Warning>{r.note}</Warning>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <SendingLink />
      </div>

      <DialogFooter className="shrink-0 items-center border-t border-hairline px-6 py-4">
        <p role="status" className="min-w-0 flex-1 text-xs text-text-3">
          {ready && bad.length > 0 && `${count(bad.length, "line")} can't be added yet.`}
        </p>
        <Button disabled={!ready || good.length === 0} onClick={add}>
          {good.length > 0 ? `Add ${good.length} to the schedule` : "Add to the schedule"}
        </Button>
      </DialogFooter>

      <StudioConfirm
        open={asked !== null}
        title="Replace what you typed?"
        body="The scriptures in the box aren't in the schedule yet."
        onCancel={() => setAsked(null)}
      >
        <Button variant="outline" data-autofocus onClick={() => setAsked(null)}>
          Keep mine
        </Button>
        <Button
          onClick={() => {
            if (asked) change(draftOf(asked))
            setAsked(null)
          }}
        >
          Replace
        </Button>
      </StudioConfirm>
    </>
  )
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-0.5 flex items-start gap-1.5 text-xs wrap-anywhere text-text-2">
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

/** The lists preachers sent, read again with each opening. */
function SentLists({ onOpen, opened }: { onOpen: (l: SentList) => void; opened?: string }) {
  const signedIn = useCloudStore((s) => s.phase === "signedIn")
  const owner = ownerOf(useCloudStore((s) => s.account))?.key
  const { lists, added } = usePreacherListsStore()
  const [problem, setProblem] = useState<string | null>(null)
  const [asked, setAsked] = useState<SentList | null>(null)
  const [deleting, setDeleting] = useState(false)

  const read = useCallback(() => {
    readLists().then(
      () => setProblem(null),
      (e: unknown) => setProblem(asCloudError(e).message),
    )
  }, [])
  useEffect(() => {
    if (signedIn) read()
  }, [signedIn, owner, read])

  if (!signedIn || (lists.length === 0 && !problem)) return null
  const remove = async (list: SentList) => {
    setAsked(null)
    setDeleting(true)
    await deleteList(list)
    setDeleting(false)
  }

  return (
    <section aria-label="Sent by preachers">
      <h3 className="mb-1 text-xs text-text-3">Sent by preachers</h3>
      {problem && (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Warning>The newest lists were not read. {problem}</Warning>
          </div>
          <Button variant="outline" size="sm" onClick={read}>
            Try again
          </Button>
        </div>
      )}
      {lists.map((l) => {
        const name = `${l.sent_by ?? "No name"}, ${dayInWords(l.for_date)}`
        return (
          <div key={l.id} className="flex min-h-10 items-center gap-2 py-1">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{dayInWords(l.for_date)}</p>
              <p className="truncate text-xs text-text-3">
                {l.sent_by ?? "No name"} · {count(linesIn(l.scriptures), "line")}
                {added.includes(l.id) && " · Added"}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={opened === l.id}
              aria-label={`Open the list from ${name}`}
              onClick={() => onOpen(l)}
            >
              Open
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleting}
              aria-label={`Delete the list from ${name}`}
              onClick={() => setAsked(l)}
            >
              Delete
            </Button>
          </div>
        )
      })}
      <StudioConfirm
        open={asked !== null}
        title="Delete this list?"
        body="What you already added stays in the schedule."
        onCancel={() => setAsked(null)}
      >
        <Button variant="outline" data-autofocus onClick={() => setAsked(null)}>
          Keep it
        </Button>
        <Button onClick={() => asked && void remove(asked)}>Delete</Button>
      </StudioConfirm>
    </section>
  )
}

/** The page a preacher sends their list from. */
function SendingLink() {
  const phase = useCloudStore((s) => s.phase)
  // Another church or account, or a link just made, changes which one is shown.
  useCloudStore((s) => ownerOf(s.account)?.key)
  usePreacherListsStore((s) => s.link)
  const url = savedLink()
  const field = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const ask = async (renew = false) => {
    setAsking(false)
    setBusy(true)
    setSaid(null)
    try {
      await askForLink(renew)
      if (renew) setSaid("New link made. The old one no longer works.")
    } catch (e) {
      setSaid(asCloudError(e).message)
    }
    setBusy(false)
  }
  // The page offers the Bibles this computer had when the link was last asked
  // for, so each opening tells it again. It still works when that fails.
  const known = url !== null
  useEffect(() => {
    if (known && phase === "signedIn") void askForLink().catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each opening
  }, [phase])

  const copy = () => {
    field.current?.select()
    const done = document.execCommand("copy")
    setSaid(done ? "Copied. Send it to the preacher." : "Press Ctrl+C to copy it.")
  }

  return (
    <section aria-label="Let the preacher send them" className="border-t border-hairline pt-4">
      <h3 className="text-sm font-semibold">Let the preacher send them</h3>
      <p className="mt-0.5 mb-3 text-xs text-text-3">
        They open a link on their phone, pick the day and type their scriptures. No account needed.
        The list waits here until you add it.
      </p>
      {phase !== "signedIn" ? (
        <Button variant="outline" disabled={phase === "signingIn"} onClick={() => void signIn()}>
          {phase === "signingIn" ? "Finish in your browser" : "Sign in to Hark Cloud"}
        </Button>
      ) : url ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={field}
            readOnly
            aria-label="The preacher's link"
            value={url}
            className="min-w-48 flex-1"
            onFocus={(e) => e.target.select()}
          />
          <Button variant="outline" onClick={copy}>
            Copy
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setAsking(true)}>
            New link
          </Button>
        </div>
      ) : (
        <Button variant="outline" disabled={busy} onClick={() => void ask()}>
          {busy ? "Getting the link…" : "Get the link"}
        </Button>
      )}
      <p role="status" className="mt-2 text-xs text-text-2 empty:hidden">
        {said}
      </p>
      <StudioConfirm
        open={asking}
        title="Make a new link?"
        body="The old one stops working, so send the new one to everybody who preaches. Lists already sent stay here."
        onCancel={() => setAsking(false)}
      >
        <Button variant="outline" data-autofocus onClick={() => setAsking(false)}>
          Keep the old one
        </Button>
        <Button onClick={() => void ask(true)}>Make a new link</Button>
      </StudioConfirm>
    </section>
  )
}
