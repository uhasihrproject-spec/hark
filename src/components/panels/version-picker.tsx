/** Shows the passage in Preview, or the one on screen, in another Bible. */
import { useState, type KeyboardEvent } from "react"
import { CheckIcon, ChevronDownIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { useSwitchable } from "@/hooks/use-switchable"
import { scheduleActions, useBibleStore } from "@/stores"
import type { VersionSide } from "@/stores/schedule-store"

const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

/** Arrow keys move along the list. Enter, Space or a click picks, since a pick closes it. */
function moveAlong(e: KeyboardEvent<HTMLElement>) {
  const d = STEP[e.key]
  if (!d) return
  e.preventDefault()
  e.stopPropagation()
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')]
  const at = rows.indexOf(e.target as HTMLElement)
  rows[(at + d + rows.length) % rows.length]?.focus({ focusVisible: true })
}

function VersionList({
  side,
  value,
  onDone,
}: {
  side: VersionSide
  value: number | undefined
  onDone: () => void
}) {
  const translations = useBibleStore((s) => s.translations)
  const [stop, setStop] = useState(value)
  const tabTo = translations.some((t) => t.id === stop) ? stop : translations[0]?.id
  return (
    <div
      role="radiogroup"
      aria-label="Bible version"
      onKeyDown={moveAlong}
      className="-m-1 flex max-h-[min(20rem,60vh)] flex-col gap-0.5 overflow-y-auto p-1"
    >
      {translations.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={t.id === value}
          tabIndex={t.id === tabTo ? 0 : -1}
          onFocus={() => setStop(t.id)}
          onClick={() => {
            onDone()
            void scheduleActions.switchVersion(side, t.id)
          }}
          className="flex min-h-9 min-w-0 shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-compact text-text outline-none hover:bg-control-hover focus-visible:shadow-focus"
        >
          <CheckIcon
            aria-hidden
            className={cn("size-4 shrink-0", t.id === value ? "opacity-100" : "opacity-0")}
          />
          <span className="shrink-0 font-semibold">{t.abbreviation}</span>
          <span className="min-w-0 flex-1 truncate text-text-2">{t.title}</span>
        </button>
      ))}
    </div>
  )
}

/** The button under a monitor. It names the Bible the words are in. */
export function VersionButton({ side, className }: { side: VersionSide; className?: string }) {
  const item = useSwitchable(side)
  const value = item?.verses[0]?.translation_id
  const name = useBibleStore((s) => s.translations.find((t) => t.id === value)?.abbreviation)
  const [open, setOpen] = useState(false)
  if (!item) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          title="Bible version"
          aria-label={`Bible version, ${name ?? item.translation ?? "not on this computer"}`}
          className={cn("max-w-[7.5rem] min-w-0 px-3", className)}
        >
          <span className="min-w-0 truncate">{name ?? item.translation ?? "Version"}</span>
          <ChevronDownIcon aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)] p-1.5">
        <VersionList side={side} value={value} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

/** The same list as a question over the page, for a piece too narrow for the button. */
export function VersionDialog({
  side,
  open,
  onOpenChange,
}: {
  side: VersionSide
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const item = useSwitchable(side)
  return (
    <Dialog open={open && item !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Bible version</DialogTitle>
          <DialogDescription>
            {side === "screen"
              ? `${item?.reference} changes on screen as soon as you pick.`
              : `${item?.reference} changes in Preview. The screen stays as it is.`}
          </DialogDescription>
        </DialogHeader>
        <VersionList
          side={side}
          value={item?.verses[0]?.translation_id}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
