/* What the package's templates do in the browser beyond drawing: where the
   focus goes after a control is taken away, and when a page that the
   browser kept is read again. Only event handlers call these. */

/* The name the browser's session storage keeps the time of the last write under. */
const CHANGED_KEY = "work-tasks-changed";

/* The last write this document knows of, in milliseconds. A document knows
   of every write made before it loaded and of its own. */
let seenAt = Date.now();

let watching = false;

/* Puts the focus on the first element the selector finds, and leaves the
   window where it is. */
export function focusQuietly(selector: string): void {
  document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
}

/* Records that this page wrote a task, a project or time. A page of the
   package that the browser shows again from its history then reads its
   rows again. */
export function markChanged(): void {
  seenAt = Date.now();
  sessionStorage.setItem(CHANGED_KEY, String(seenAt));
}

/* Asks for the document again when Back or Forward shows it as it was
   kept and another page has written since, so it never shows a title or
   hours from before the write. */
export function reloadWhenStale(): void {
  if (watching) {
    return;
  }

  watching = true;

  window.addEventListener("pageshow", (event: PageTransitionEvent) => {
    if (!event.persisted) {
      return;
    }

    if (Number(sessionStorage.getItem(CHANGED_KEY) ?? "0") > seenAt) {
      location.reload();
    }
  });
}
