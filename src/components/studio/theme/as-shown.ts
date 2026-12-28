/** Fill the screen in the studio: a sample's words at the size the room would see. */
import type { BroadcastTheme, VerseRenderData } from "@/types/broadcast"
import type { SongFit } from "@/lib/song-style"
import type { VerseLayoutMetrics } from "@/lib/verse-renderer"
import { fillPages, songShare } from "@/lib/fill-screen"
import { fontGeneration } from "@/lib/measure-canvas"
import { useSettingsStore } from "@/stores/settings-store"
import { themeUi } from "./studio-ui"
import type { Sample } from "./samples"

/** The stage and every thumb ask for the same theme's hymn, so its size is found once. */
const hymnShares = new WeakMap<
  BroadcastTheme,
  { samples: Sample[]; fonts: number; share: number }
>()

function hymnShare(theme: BroadcastTheme): number {
  const { samples } = themeUi.get()
  const fonts = fontGeneration()
  const hit = hymnShares.get(theme)
  if (hit?.samples === samples && hit.fonts === fonts) return hit.share
  const slides = samples.map((s) => s.verse)
  const share = songShare(theme, slides, 1)
  hymnShares.set(theme, { samples, fonts, share })
  return share
}

/** `verse` as the room would see it in `theme`, already shaped for the screen. */
export function asShown(theme: BroadcastTheme, verse: VerseRenderData): VerseRenderData {
  // A title slide keeps its own size.
  if (!useSettingsStore.getState().fillScreen || verse.song?.kind === "title") return verse
  const textScale = verse.song
    ? hymnShare(theme)
    : fillPages(theme, [{ segments: verse.segments, startVerse: 0, endVerse: 0 }])[0]!.textScale
  return textScale === undefined || textScale === 1 ? verse : { ...verse, textScale }
}

/** The size the slide's words are set at and the size they show at, for the studio to say. */
export function fitShown(
  theme: BroadcastTheme,
  verse: VerseRenderData | null,
  metrics: VerseLayoutMetrics | null,
): SongFit | null {
  const scale = verse?.textScale ?? 1
  const fit = metrics?.song?.fit
  if (fit) return scale === 1 ? fit : { ...fit, layout: Math.round(fit.layout / scale) }
  if (scale === 1 || !verse || verse.song) return null
  const layout = theme.verseText.fontSize
  return { layout, size: Math.round(layout * scale), overflow: false }
}
