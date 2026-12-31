/** Open dialogs, in the order they sit on the body. The last one is on top. */
const OPEN_DIALOGS = 'body > [role$="dialog"][data-state="open"]'

/** The open dialog nothing covers, if there is one. */
export const topDialog = () => [...document.querySelectorAll(OPEN_DIALOGS)].at(-1)
