import { BUILTIN_THEMES } from "@/lib/builtin-themes"

/** Classic Dark with wide margins, so a few verses are enough to need another slide. */
export const roomyMarginTheme = {
  ...BUILTIN_THEMES[0],
  layout: {
    ...BUILTIN_THEMES[0].layout,
    textAreaWidth: 80,
    textAreaHeight: 80,
    padding: { top: 60, right: 80, bottom: 60, left: 80 },
  },
}

export function oneLineScriptureTheme(id: string, chars: number) {
  const base = BUILTIN_THEMES[0]
  return {
    ...base,
    id,
    builtin: false,
    resolution: { width: chars * 10, height: 38 },
    layout: {
      ...base.layout,
      backgroundWidth: 100,
      backgroundHeight: 100,
      textAreaWidth: 100,
      textAreaHeight: 100,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      referenceGap: 0,
    },
    reference: { ...base.reference, fontSize: 12 },
    verseNumbers: { ...base.verseNumbers, visible: false },
    verseText: { ...base.verseText, fontSize: 20, lineHeight: 1 },
  }
}
