/** What Hark just heard, inside a Studio, so a verse can go up without leaving the work. */
import { useCallback } from "react"
import { ArrowUpRightIcon, ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ARIA_OFF, onPressClick, onPressKey, onPressPointer } from "@/components/shell/island/press"
import { island, useIsland } from "@/engine/island"
import { notify } from "@/engine/notify"
import { pressed, useKeyLabel } from "@/lib/hotkeys-live"
import { topDialog } from "@/lib/top-dialog"
import { cn } from "@/lib/utils"
import { currentProgramRevision } from "@/stores/broadcast-store"
import { reachesRoom } from "@/stores/reaches-room"
import { isTextField } from "../focus"
import { Tip } from "./tip"

/**
 * Show what was heard and stay in the Studio. On screen is hidden behind it,
 * so a notice says where the words went.
 */
function showHeard() {
  const { heard, page } = island.get()
  const title = heard[page]?.title
  const before = currentProgramRevision()
  if (!island.showHeard() || currentProgramRevision() === before) return
  if (reachesRoom()) return notify.success(`${title} is on screen`, { id: "studio-heard" })
  notify.warn(`${title} is up, but the room screen is off`, {
    id: "studio-heard",
    detail: "Turn Main on in Set up screens.",
  })
}

/**
 * The heard card's key works here too. It is read before the canvas and the
 * lists get it. In a text box it stays a new line. While the slides play or a
 * dialog covers the bar it does nothing: a verse nobody sees must not go up.
 */
function takeShowKey(bar: HTMLElement | null) {
  const studio = bar?.closest('[role="dialog"]')
  if (!studio) return
  const onKeyDown = (e: KeyboardEvent) => {
    if (!studio.contains(e.target as Node) || isTextField(e.target)) return
    if (topDialog() !== studio || !studio.hasAttribute("data-shows-heard")) return
    if (!pressed("showHeard", e)) return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) showHeard()
  }
  window.addEventListener("keydown", onKeyDown, true)
  return () => window.removeEventListener("keydown", onKeyDown, true)
}

/**
 * The heard card as one slim bar over a Studio's key hints. The island is
 * behind the Studio, so without this a verse named while a slide is being
 * edited goes unseen. The Studio around it carries `data-shows-heard`, which
 * keeps the item's time running (see pauseUnderDialogs).
 */
export function HeardBar({
  onLeave,
  refocus,
  typing = false,
  className,
}: {
  /** Close the Studio, asking first if it must. Preview goes back to the service. */
  onLeave: () => void
  /** Give the keys a place when the bar goes while it has them. */
  refocus: () => void
  /** The keys are in a text box, where the Show key is a new line. */
  typing?: boolean
  className?: string
}) {
  const heard = useIsland((s) => s.heard)
  const page = useIsland((s) => s.page)
  const showKey = useKeyLabel("showHeard")
  const bar = useCallback(
    (el: HTMLElement | null) => {
      const stop = takeShowKey(el)
      return () => {
        stop?.()
        refocus()
      }
    },
    [refocus],
  )
  const item = heard[page]
  if (!item) return null
  const word = item.maybe ? "Maybe" : "Heard"

  return (
    <div
      ref={bar}
      role="group"
      aria-label={`${word} ${item.title}`}
      data-slot="studio-heard"
      // A text edit goes on while the bar is used, and keeps its place.
      data-studio-keep-text
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={onPressKey}
      onPointerDown={onPressPointer}
      onClickCapture={onPressClick}
      className={cn(
        "@container absolute z-20 flex h-14 items-center gap-2 rounded-2xl border border-hear bg-raised pr-3 pl-4 text-text shadow-lifted",
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 text-sm font-semibold whitespace-nowrap">
          <span className="truncate">{item.title}</span>
          {item.tag && <span className="text-xs text-text-2 @max-[600px]:hidden">{item.tag}</span>}
        </p>
        <p className="truncate text-compact text-text-2">
          <span className="mr-2 font-semibold text-hear">
            {word}
            {heard.length > 1 && ` ${page + 1} of ${heard.length}`}
          </span>
          {item.text}
        </p>
      </div>
      {heard.length > 1 && (
        <>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Newer"
            aria-disabled={page === 0}
            className={ARIA_OFF}
            onClick={() => island.turn(-1)}
          >
            <ChevronLeftIcon />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Older"
            aria-disabled={page === heard.length - 1}
            className={ARIA_OFF}
            onClick={() => island.turn(1)}
          >
            <ChevronRightIcon />
          </Button>
        </>
      )}
      <Button
        variant="secondary"
        size="sm"
        aria-label="Not now"
        className="@max-[600px]:w-8 @max-[600px]:px-0!"
        onClick={island.dismissHeard}
      >
        <XIcon className="@min-[600px]:hidden" />
        <span className="@max-[600px]:hidden">Not now</span>
      </Button>
      <Tip label="Goes back to the service with this in Preview">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            if (island.previewHeard()) onLeave()
          }}
        >
          Preview
        </Button>
      </Tip>
      <Tip label="Goes on screen now. You stay here">
        <Button size="sm" onClick={showHeard}>
          <ArrowUpRightIcon />
          Show
          {!typing && (
            <kbd className="font-sans text-xs font-semibold @max-[600px]:hidden">{showKey}</kbd>
          )}
        </Button>
      </Tip>
    </div>
  )
}
