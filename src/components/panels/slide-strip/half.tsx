/** One half of the Slides piece: its header, keys and list. */
import type { ActionId } from "@/lib/hotkeys"
import { scheduleActions } from "@/stores"
import { useBindings } from "@/lib/hotkeys-live"
import { cn, SKIP_OUT_OF_VIEW } from "@/lib/utils"
import { afterAim, onKeys } from "@/lib/aim"
import { afterPresses, doublePress } from "@/lib/double-click"
import { fadedBelow, fadeEdges } from "@/lib/fade-edges"
import { formatBinding } from "@/lib/hotkeys"
import type { ReactNode, KeyboardEvent } from "react"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  LayoutGridIcon,
  ListIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { PieceMore } from "@/components/ui/panel-header"
import { RoomOffTag } from "@/components/ui/monitor"
import { Reference } from "@/components/ui/reference"
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { useRef, useLayoutEffect, memo } from "react"
import { keepFocus, focusHoldsKeys } from "@/engine/key-focus"
import { ScaledSlideView } from "@/components/presentation/slide-view"
import { useReachesRoom } from "@/stores/reaches-room"
import type { Side, SideView, Part, Layout, View } from "./side"
import { StagedMedia } from "./staged-media"
import { oneLine } from "./parts"
import { PIECE_TITLE } from "./side"

/** The step actions and keys of each side. */
const STEPS: Record<Side, { back: ActionId; on: ActionId; move: (d: number) => void }> = {
  preview: { back: "prevSlide", on: "nextSlide", move: scheduleActions.previewAdvance },
  screen: { back: "livePrev", on: "liveNext", move: scheduleActions.liveAdvance },
}

/**
 * "Romans 8" is short and says which passage is up, so the words beside it are
 * cut first. A song's long title shares the room with them.
 */
const beside = (title: string) => (/ \d+$/.test(title) ? "shrink-[9999]" : "")

/** One half of the bar: its header, then its list or its media bar. */
export function Half({
  side,
  view,
  layout,
  alone,
  status,
  enter,
}: {
  side: Side
  view: SideView
  layout: Layout
  alone: boolean
  /** What the other side says, when this one fills the bar. */
  status: string | null
  /** Just came in beside the other side. */
  enter: boolean
}) {
  const bindings = useBindings()
  const roomOff = !useReachesRoom() && side === "screen"
  const steps = STEPS[side]
  const name = side === "preview" ? "In Preview" : "On screen"
  const place = alone ? [name, view.place].filter(Boolean).join(" · ") : view.place
  // ⋯ sits at the right end of the bar: on the screen side, or on a side alone.
  const more = alone || side === "screen"
  return (
    <section
      data-slot="slide-half"
      data-side={side}
      aria-label={name}
      className={cn(
        // With room for one row only, the list sits beside the name.
        "@container/half flex min-h-0 min-w-0 flex-1 flex-col gap-2 piece-row:flex-row piece-row:items-center piece-row:gap-4",
        enter && "split-animate-in motion-reduce:animate-none",
        side === "preview" && !alone && "piece-mini:hidden",
      )}
    >
      {/* In one row the name comes first. A strip two side columns wide or
          less, or a half under 256px, gives it all the room the list leaves. */}
      <div
        data-slot="slide-half-header"
        className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap piece-row:max-w-[60%] piece-row:@max-[256px]/half:max-w-none piece-row:@max-[256px]/half:min-w-0 piece-row:@max-[256px]/half:flex-1 [@container_piece_(max-height:176px)_and_(max-width:240px)]:max-w-none [@container_piece_(max-height:176px)_and_(max-width:240px)]:min-w-0 [@container_piece_(max-height:176px)_and_(max-width:240px)]:flex-1"
      >
        <span
          aria-hidden
          data-dot={view.heard ? "heard" : side}
          // Contrast Themes keep the red of a dot over words on screen.
          data-slot={
            side === "screen" && !roomOff && !view.cleared && view.kind === "list"
              ? "live-dot"
              : undefined
          }
          className={cn(
            "size-2 shrink-0 rounded-full",
            view.heard
              ? "bg-hear"
              : side === "preview"
                ? "bg-chalk"
                : roomOff
                  ? "bg-warning"
                  : view.cleared
                    ? "bg-off"
                    : "bg-live",
          )}
        />
        <h3 className="min-w-0 shrink font-display text-xl leading-tight font-medium text-text">
          <Reference name={view.title} />
        </h3>
        <span
          data-slot="slide-place"
          className={cn(
            "min-w-0 truncate text-sm leading-[1.3] text-text-3 tabular-nums @max-[352px]/half:hidden piece-row:@max-[640px]/half:hidden",
            beside(view.title),
          )}
        >
          {place}
        </span>
        {roomOff && (
          <RoomOffTag className="@max-[352px]/half:hidden piece-row:@max-[640px]/half:hidden" />
        )}
        <span className="flex-1" />
        {status && (
          <span
            data-slot="slide-status"
            className={cn(
              "min-w-0 truncate text-sm leading-[1.3] text-text-3 @max-[544px]/half:hidden",
              beside(view.title),
            )}
          >
            {status}
          </span>
        )}
        {view.kind === "list" && (
          <span
            data-slot="slide-keys"
            className="flex shrink-0 items-center gap-1 @max-[256px]/half:hidden piece-row:@max-[448px]/half:hidden"
          >
            <KeyChip side={side} label={formatBinding(bindings[steps.back])} back />
            <KeyChip side={side} label={formatBinding(bindings[steps.on])} />
          </span>
        )}
        {more && layout.pick && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={OTHER[layout.view].name}
            title={OTHER[layout.view].name}
            onClick={() => layout.pick?.(OTHER[layout.view].view)}
            className="border-ghost @max-[256px]/half:hidden piece-row:@max-[448px]/half:hidden"
          >
            {layout.view === "grid" ? <ListIcon /> : <LayoutGridIcon />}
          </Button>
        )}
        {more && <SlidesMore layout={layout} />}
      </div>
      {view.kind === "media" ? (
        <StagedMedia stage={side === "preview" ? "preview" : "program"} />
      ) : (
        <PartList side={side} view={view} grid={layout.view === "grid"} roomOff={roomOff} />
      )}
    </section>
  )
}

/** The arrows Hark draws for the default keys. Another key shows as text. */
const ARROWS: Record<string, ReactNode> = {
  "←": <ArrowLeftIcon className="size-3.5" />,
  "→": <ArrowRightIcon className="size-3.5" />,
  "↑": <ArrowUpIcon className="size-3.5" />,
  "↓": <ArrowDownIcon className="size-3.5" />,
}

/** A key that steps this side, as the keyboard sheet draws it. */
function KeyChip({ side, label, back }: { side: Side; label: string; back?: boolean }) {
  const what = side === "preview" ? "in Preview" : "on screen"
  return (
    <kbd
      title={`${back ? "Previous" : "Next"} part ${what} (${label})`}
      className="flex h-7 min-w-7 items-center justify-center rounded-sm border border-ghost px-1.5 font-sans text-sm leading-none font-medium text-text"
    >
      {ARROWS[label] ?? label}
      {ARROWS[label] && <span className="sr-only">{label}</span>}
    </kbd>
  )
}

/** What the button and the menu change each view to, and what they say. */
const OTHER: Record<View, { view: View; name: string }> = {
  list: { view: "grid", name: "Show as a grid" },
  grid: { view: "list", name: "Show as a list" },
}

/** ⋯: step Preview and step the screen, as the arrow keys do, and change the view. */
export function SlidesMore({ layout }: { layout?: Layout }) {
  const bindings = useBindings()
  const key = (id: ActionId) => formatBinding(bindings[id])
  const items: [ActionId, string, () => void][] = [
    ["prevSlide", "Previous part in Preview", () => scheduleActions.previewAdvance(-1)],
    ["nextSlide", "Next part in Preview", () => scheduleActions.previewAdvance(1)],
    ["livePrev", "Previous part on screen", () => scheduleActions.liveAdvance(-1)],
    ["liveNext", "Next part on screen", () => scheduleActions.liveAdvance(1)],
  ]
  return (
    <PieceMore title={PIECE_TITLE}>
      {layout?.pick && (
        <>
          <DropdownMenuItem onSelect={() => layout.pick?.(OTHER[layout.view].view)}>
            {OTHER[layout.view].name}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      {items.map(([id, label, run]) => (
        <DropdownMenuItem key={id} onSelect={run}>
          {label}
          <span className="ml-auto text-text-3">{key(id)}</span>
        </DropdownMenuItem>
      ))}
    </PieceMore>
  )
}

/**
 * Keep the outlined part in view, with the row above it to read from when both
 * fit. Rows are as tall as their words, and a grid has several cards to a row.
 * A verse taller than the list goes by the words of the page that is up, unless
 * the verse starts with them: then its number stays in view too.
 */
function keepInView(list: HTMLElement, at: number) {
  const row = list.children[at] as HTMLElement | undefined
  if (!row) return
  // The outline never sits under the fade, which would dim the red one.
  const room = list.clientHeight - fadedBelow(list)
  const page = row.querySelector<HTMLElement>('[data-slot="slide-page"]')
  const part = page?.previousSibling?.textContent && row.offsetHeight > room ? page : row
  const top = part.offsetTop - list.offsetTop
  const end = top + part.offsetHeight
  let before = row.previousElementSibling as HTMLElement | null
  while (before && before.offsetTop === row.offsetTop) {
    before = before.previousElementSibling as HTMLElement | null
  }
  const first = part === page ? row : before
  const above = first ? first.offsetTop - list.offsetTop : 0
  const from = end - above <= room ? above : top
  if (from < list.scrollTop || end > list.scrollTop + room) list.scrollTop = from
}

/** The parts of one side, as rows or cards. Only the outlined one is a Tab stop. */
function PartList({
  side,
  view,
  grid,
  roomOff,
}: {
  side: Side
  view: SideView
  grid: boolean
  roomOff: boolean
}) {
  const listRef = useRef<HTMLUListElement>(null)
  const { at, parts, pageWords } = view
  // The part last outlined. The screen side drops its outline while the frame
  // on air holds other words, and the place in the list stays.
  const lastAt = useRef(at)
  useLayoutEffect(() => fadeEdges(listRef.current), [])
  // The words wrap anew at another width, which moves every row.
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || typeof ResizeObserver === "undefined") return
    let width = list.clientWidth
    const size = new ResizeObserver(() => {
      if (list.clientWidth === width) return
      width = list.clientWidth
      keepInView(list, lastAt.current)
    })
    size.observe(list)
    return () => size.disconnect()
  }, [])
  // The list scrolls at once for a key. After a press, or a step from
  // elsewhere, it waits while the pointer may be on its way to a row. When a
  // row of this list has focus, focus follows the outline, so Enter shows the
  // part the arrows stepped to. A row reached with Tab passes its hold on
  // Space and Enter along, so Enter presses the new row and never Takes.
  useLayoutEffect(() => {
    const list = listRef.current
    const row = list?.children[at] as HTMLElement | undefined
    if (!list || !row) return
    lastAt.current = at
    const button = row.firstElementChild as HTMLElement | null
    if (list.contains(document.activeElement) && document.activeElement !== button) {
      if (button) keepFocus(button, focusHoldsKeys(), { preventScroll: true })
    }
    let callOff = () => {}
    const wait = afterPresses(list, () => {
      if (onKeys()) keepInView(list, at)
      else callOff = afterAim(list, () => keepInView(list, at))
    })
    return () => {
      wait()
      callOff()
    }
  }, [at, parts, pageWords, grid])
  const where =
    side === "preview"
      ? "in Preview"
      : roomOff
        ? "on screen, room screen off"
        : view.cleared
          ? "cleared from the screen"
          : "on screen"
  // The dim column is as wide as its longest label, so the words line up
  // when verse 9 is followed by verse 10.
  const labelWidth = Math.max(0, ...parts.map((part) => part.label.length))
  return (
    // A strip two side columns wide or less, or a half under 256px in a
    // one-row strip, keeps the name and drops the list.
    <div className="flex min-h-0 flex-1 flex-col piece-row:min-w-0 piece-row:justify-center piece-row:self-stretch piece-row:@max-[256px]/half:hidden piece-tiny:hidden [@container_piece_(max-height:176px)_and_(max-width:240px)]:hidden">
      <ul
        ref={listRef}
        role="list"
        data-slot="slide-list"
        data-side={side}
        aria-label={side === "preview" ? "Parts in Preview" : "Parts on screen"}
        data-view={grid ? "grid" : "list"}
        // The margin and padding leave room for the ring around a focused row. In
        // one row they stay off the top and bottom, where the next row would show.
        className={cn(
          "-m-1 min-h-0 shrink fade-edges overflow-y-auto p-1 [--fade-top:0px] piece-row:my-0 piece-row:py-0",
          grid
            ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))] content-start gap-2 piece-strip:grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))]"
            : "flex flex-col",
        )}
      >
        {parts.map((part, i) => (
          <PartRow
            key={part.key}
            part={part}
            side={side}
            grid={grid}
            state={i === at ? (side === "preview" ? "in-preview" : "on-screen") : "default"}
            past={at >= 0 && i < at}
            tabStop={i === Math.max(at, 0)}
            roomOff={roomOff && i === at}
            cleared={!!view.cleared && i === at}
            builds={i === at ? view.builds : null}
            pageWords={i === at ? pageWords : undefined}
            pageStart={i === at ? view.pageStart : undefined}
            pageLabel={i === at ? view.pageLabel : undefined}
            where={where}
            labelWidth={labelWidth}
          />
        ))}
      </ul>
      {view.ending && (
        <p
          data-slot="slide-ending"
          className="px-3 pt-1 text-sm leading-[1.3] text-text-3 piece-row:hidden"
        >
          {view.ending}
        </p>
      )}
    </div>
  )
}

type RowState = "default" | "in-preview" | "on-screen"

/**
 * A part with all its words: a row with the dim column beside them, or a card
 * with it above them. A deck's card has the slide's picture on top. In a strip
 * there is no height for that, so a card has them side by side. The ring is
 * drawn inside, so the outline never moves a row: chalk for the part Preview
 * holds, red for the part the room sees, amber for the part it would see if a
 * screen were on, grey for the part whose words are cleared. Past rows are
 * dimmer than the ones to come, and so is the rest of a verse while one page of
 * it is up. On the Preview side Enter shows the row, and is kept from the
 * global keys so it never Takes twice.
 *
 * Its state is `data-part`, not `data-state`: `:has()` rules watch `data-state`
 * for dialogs and switches, so a change there restyles the whole window on every step.
 */
const PartRow = memo(function PartRow({
  part,
  side,
  grid,
  state,
  past,
  tabStop,
  roomOff,
  cleared,
  builds,
  pageWords,
  pageStart = 0,
  pageLabel,
  where,
  labelWidth,
}: {
  part: Part
  side: Side
  grid: boolean
  state: RowState
  past: boolean
  tabStop: boolean
  roomOff: boolean
  cleared: boolean
  builds: string | null
  pageWords?: string
  pageStart?: number
  pageLabel?: string
  where: string
  /** The longest label of the list, in characters. */
  labelWidth: number
}) {
  const current = state !== "default"
  const { words } = part
  const paged = !!pageWords && words.startsWith(pageWords, pageStart)
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!part.show || e.key !== "Enter" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    if (!e.repeat) part.show()
  }
  return (
    <li className="shrink-0">
      <button
        type="button"
        tabIndex={tabStop ? 0 : -1}
        data-part={state}
        data-cursor={current || undefined}
        data-live={(state === "on-screen" && !roomOff && !cleared) || undefined}
        aria-current={current ? "true" : undefined}
        aria-label={`${part.label}, ${oneLine(pageWords ?? words)}${pageLabel ? `, ${pageLabel}` : ""}${current ? `, ${where}` : ""}`}
        onClick={part.go}
        onDoubleClick={side === "preview" && part.show ? doublePress(part.show) : undefined}
        onKeyDown={onKeyDown}
        className={cn(
          "flex w-full min-w-0 flex-wrap content-start rounded-sm px-3 text-left text-sm leading-5 outline-none focus-visible:shadow-focus",
          grid
            ? "h-full gap-x-2 gap-y-1 py-2.5 piece-strip:gap-x-3 piece-strip:gap-y-0 piece-strip:py-[5px]"
            : cn("min-h-7.5 gap-x-3 py-[5px]", part.thumb && "items-center"),
          grid && !current && "inset-ring-1 inset-ring-hairline",
          state === "on-screen"
            ? cn(
                "inset-ring-2",
                roomOff ? "inset-ring-warning" : cleared ? "inset-ring-off" : "inset-ring-live",
              )
            : state === "in-preview"
              ? "inset-ring-2 inset-ring-chalk"
              : "hover:bg-control",
        )}
      >
        {part.thumb && (
          <span
            aria-hidden
            className={cn(
              "relative aspect-video shrink-0 overflow-hidden rounded-xs bg-[#050508] inset-ring-1 inset-ring-hairline",
              SKIP_OUT_OF_VIEW,
              grid ? "w-full piece-strip:w-20" : "w-12",
            )}
          >
            <ScaledSlideView slide={part.thumb} videos="still" />
          </span>
        )}
        {/* As wide as a bold number, so the words never wrap anew when it turns bold. */}
        <span
          data-slot="slide-label"
          style={{ minWidth: grid ? undefined : `${labelWidth}ch` }}
          className={cn(
            "shrink-0 font-semibold tabular-nums",
            grid && !part.thumb && "w-full piece-strip:w-auto",
          )}
        >
          <span className={current ? "text-text" : "font-normal text-text-dim"}>{part.label}</span>
        </span>
        {/* With no room for a few words beside the number, they go under it. */}
        <span
          data-slot="slide-words"
          className={cn(
            "min-w-0 flex-1 basis-[96px] break-words whitespace-pre-line",
            current && !paged ? "text-text" : past ? "text-text-3" : "text-text-2",
          )}
        >
          {paged ? (
            <>
              {words.slice(0, pageStart)}
              <span data-slot="slide-page" className="text-text">
                {pageWords}
              </span>
              {words.slice(pageStart + pageWords.length)}
            </>
          ) : (
            words
          )}
        </span>
        {builds && <span className="shrink-0 text-text-2 tabular-nums">{builds}</span>}
      </button>
    </li>
  )
})
