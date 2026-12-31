import { cn } from "@/lib/utils"

/** A checkbox square. On the white cursor row it takes the dark selection colors. */
export function Tick({ state, onSel = false }: { state: "on" | "off" | "some"; onSel?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-[22px] shrink-0 place-items-center rounded border-2",
        state === "off"
          ? onSel
            ? "border-sel-text/50"
            : "border-text-2"
          : onSel
            ? "border-sel-text bg-sel-text text-sel"
            : "border-text bg-text text-ink",
      )}
    >
      {state === "on" && (
        <svg viewBox="0 0 12 12" className="size-3">
          <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      )}
      {state === "some" && <span className="h-0.5 w-2.5 rounded-full bg-current" />}
    </span>
  )
}
