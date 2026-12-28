/** Draws a slide of scripture or a hymn on a canvas. The parts live in `verse-drawing/`. */
export type { VerseLayoutRect, VerseLayoutMetrics, SongMetrics } from "./verse-drawing/layout"
export { isLayerHidden } from "./verse-drawing/layout"
export type { TextWidth } from "./verse-drawing/words"
export { rowCount, wrapText } from "./verse-drawing/words"
export { labelRect } from "./verse-drawing/reference"
export {
  blockWidths,
  widestWord,
  verseLines,
  combineColumnHeights,
  fillLimit,
} from "./verse-drawing/measure"
export { computeVerseLayoutMetrics } from "./verse-drawing/verse"
export { songFillShare, songWordsReach } from "./verse-drawing/song-layout"
export { renderVerse } from "./verse-drawing/render"
