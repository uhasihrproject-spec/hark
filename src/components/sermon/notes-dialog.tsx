/** Choose what goes in a sermon's notes, share them, and take them down again. */
import { useEffect, useState } from "react"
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
import { Tick } from "@/components/ui/tick"
import { signIn } from "@/engine/cloud"
import { notesDraft, shareNotes, showCode, takeDownNotes } from "@/engine/share-notes"
import { LIMITS } from "@/lib/sermon-notes"
import { ownerOf, useCloudStore } from "@/stores/cloud-store"
import { useSermonNotesStore } from "@/stores/sermon-notes-store"
import {
  hydrateSharedNotes,
  useSharedNotesStore,
  type SharedNotes,
} from "@/stores/shared-notes-store"

/** Why this account can't take the notes down, or null when it can try. */
function notYours({ owner }: SharedNotes, mine: string | undefined): string | null {
  if (!owner || !mine || owner.key === mine) return null
  return owner.key.startsWith("church:")
    ? `Shared by ${owner.name ?? "another church"}. Switch to it in Settings > Hark Cloud to take it down.`
    : `Shared from ${owner.name ?? "another account"}. Sign in with it to take it down.`
}

const close = () => useSermonNotesStore.setState({ open: false })

export function NotesDialog({ onCloseAutoFocus }: { onCloseAutoFocus?: (e: Event) => void }) {
  const open = useSermonNotesStore((s) => s.open)
  return (
    <Dialog open={open} onOpenChange={(on) => !on && close()}>
      <DialogContent
        flush
        className="flex max-h-[calc(100%-2rem)] flex-col sm:max-w-xl"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <NotesForm />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted with each opening, so it starts from the sermon as it is then. */
function NotesForm() {
  const [draft, setDraft] = useState(notesDraft)
  const [busy, setBusy] = useState<"share" | "down" | null>(null)
  const [asked, setAsked] = useState<SharedNotes | null>(null)
  const phase = useCloudStore((s) => s.phase)
  const mine = ownerOf(useCloudStore((s) => s.account))?.key
  const shared = useSharedNotesStore((s) => s.list)
  useEffect(() => void hydrateSharedNotes(), [])

  const { points, scriptures } = draft
  const chosen = {
    points: points.filter((p) => p.on).length,
    scriptures: scriptures.filter((s) => s.on).length,
  }
  const empty = points.length + scriptures.length === 0
  const now = shared.find((n) => n.sermonId === draft.sermonId && !notYours(n, mine))
  const earlier = shared.filter((n) => n !== now)
  const problem =
    chosen.points + chosen.scriptures === 0
      ? "Tick something to share."
      : chosen.points > LIMITS.points
        ? `Notes hold up to ${LIMITS.points} points. Untick ${chosen.points - LIMITS.points}.`
        : chosen.scriptures > LIMITS.scriptures
          ? `Notes hold up to ${LIMITS.scriptures} scriptures. Untick ${chosen.scriptures - LIMITS.scriptures}.`
          : null

  const flip = (list: "points" | "scriptures", at: number) =>
    setDraft((d) => ({
      ...d,
      [list]: d[list].map((x, i) => (i === at ? { ...x, on: !x.on } : x)),
    }))

  const share = async () => {
    setBusy("share")
    const done = await shareNotes(draft)
    setBusy(null)
    if (done) close()
  }
  const takeDown = async (notes: SharedNotes) => {
    setAsked(null)
    setBusy("down")
    await takeDownNotes(notes)
    setBusy(null)
  }
  const cue = (notes: SharedNotes) => {
    void showCode(notes)
    close()
  }

  return (
    <>
      <DialogHeader className="shrink-0 border-b border-hairline py-5 pr-14 pl-6">
        <DialogTitle>Sermon notes</DialogTitle>
        <DialogDescription>
          Members scan a code to read these on their phones. Anyone with the link can open them, and
          they come down by themselves after 12 months.
        </DialogDescription>
      </DialogHeader>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        {empty ? (
          <p className="text-sm text-text-2">
            Nothing to share yet. Turn on Sermon while you listen and its points come here, with the
            scriptures you show.
          </p>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-text-3">Title</span>
            <Input
              value={draft.title}
              maxLength={LIMITS.title}
              placeholder="Sermon notes"
              onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            />
          </label>
        )}

        {points.length > 0 && (
          <section role="group" aria-label="Points">
            <h3 className="mb-1 text-xs text-text-3">Points</h3>
            {points.map((p, i) => (
              <Row key={i} on={p.on} onFlip={() => flip("points", i)}>
                {p.text}
              </Row>
            ))}
          </section>
        )}

        {scriptures.length > 0 && (
          <section role="group" aria-label="Scriptures">
            <h3 className="mb-1 text-xs text-text-3">
              Scriptures. The ones shown during the sermon are ticked.
            </h3>
            {scriptures.map((s, i) => (
              <Row key={s.id} on={s.on} onFlip={() => flip("scriptures", i)}>
                <span className="font-semibold">{s.reference}</span>{" "}
                <span className="text-text-3">
                  {s.version}
                  {!s.text && !s.read && " · reference only"}
                </span>
              </Row>
            ))}
          </section>
        )}

        {earlier.length > 0 && (
          <section aria-label="Shared before">
            <h3 className="mb-1 text-xs text-text-3">Shared before</h3>
            {earlier.map((n) => {
              const why = phase === "signedIn" ? notYours(n, mine) : null
              return (
                <div key={n.url} className="flex min-h-10 items-center gap-2 py-1">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm" title={n.title}>
                      {n.title}
                    </p>
                    {why && <p className="text-xs wrap-anywhere text-text-3">{why}</p>}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Preview the code for ${n.title}`}
                    onClick={() => cue(n)}
                  >
                    Preview code
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null || phase !== "signedIn" || why !== null}
                    aria-label={`Take down ${n.title}`}
                    onClick={() => setAsked(n)}
                  >
                    Take down
                  </Button>
                </div>
              )
            })}
          </section>
        )}
      </div>

      <DialogFooter className="shrink-0 items-center border-t border-hairline px-6 py-4">
        <p className="min-w-0 flex-1 text-xs wrap-anywhere text-text-3">
          {phase === "signingIn"
            ? "Finish signing in in your browser."
            : phase !== "signedIn"
              ? "Notes go on a Hark Cloud page, so sign in first."
              : (!empty && problem) || (now && `Up now at ${now.url.replace(/^https?:\/\//, "")}`)}
        </p>
        {now && phase === "signedIn" && (
          <Button variant="outline" disabled={busy !== null} onClick={() => setAsked(now)}>
            {busy === "down" ? "Taking down…" : "Take down"}
          </Button>
        )}
        {phase === "signedIn" ? (
          <Button
            disabled={empty || problem !== null || busy !== null}
            onClick={() => void share()}
          >
            {busy === "share" ? "Sharing…" : now ? "Update notes" : "Share and preview code"}
          </Button>
        ) : (
          <Button disabled={phase === "signingIn"} onClick={() => void signIn()}>
            Sign in
          </Button>
        )}
      </DialogFooter>

      <StudioConfirm
        open={asked !== null}
        title="Take these notes down?"
        body={`Nobody can open “${asked?.title ?? ""}” any more, and its code leaves the schedule.`}
        onCancel={() => setAsked(null)}
      >
        <Button variant="outline" data-autofocus onClick={() => setAsked(null)}>
          Keep them up
        </Button>
        <Button onClick={() => asked && void takeDown(asked)}>Take down</Button>
      </StudioConfirm>
    </>
  )
}

function Row({
  on,
  onFlip,
  children,
}: {
  on: boolean
  onFlip: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onFlip}
      className="-mx-2 flex min-h-10 w-[calc(100%+1rem)] items-start gap-3 rounded-lg px-2 py-2 text-left text-sm outline-none hover:bg-control focus-visible:shadow-focus"
    >
      <Tick state={on ? "on" : "off"} />
      <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
    </button>
  )
}
