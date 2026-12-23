/**
 * Windows moved to their own browser window (Foundry's Detach button in a window's title bar, to put it on another
 * monitor) live in another document: page-wide listeners on the main page don't hear clicks there. onEveryDocument
 * listens on the main page and on every detached window, now and when one opens later.
 */
const SUBS = [];

/** The documents of the detached windows open now. */
function detachedDocs() {
  try { return [...(foundry.applications.detached?.windows?.values() ?? [])].map(w => w.window?.document).filter(Boolean); }
  catch { return []; }
}

/** document.addEventListener, for the main page and every detached window. */
export function onEveryDocument(type, handler, options) {
  SUBS.push([type, handler, options]);
  document.addEventListener(type, handler, options);
  for (const doc of detachedDocs()) doc.addEventListener(type, handler, options);
}

Hooks.on("openDetachedWindow", (id, win) => { for (const [t, h, o] of SUBS) win?.document?.addEventListener(t, h, o); });
