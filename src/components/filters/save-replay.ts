/**
 * Back from sign-in after "Save as smart list" (`?do=saveview.<nonce>`): should the save form open, and next to what?
 * `consume` is `consumePendingFromUrl(parseSaveView)` (the nonce guard; it cleans the URL); `find` is `document.querySelector`.
 *
 * The form opens whenever this tab started the sign-in, whether or not the "Save as smart list" button is on screen: that button shows only
 * while the filters differ from the defaults, and once signed in the person's own defaults may equal the filters in the URL. The form
 * then hangs off the filter bar instead of the button.
 */
export function saveViewReplay(consume: () => { ours: boolean; action: unknown }, find: (selector: string) => HTMLElement | null): { handled: boolean; anchor: HTMLElement | null } {
  const { ours, action } = consume();
  if (!ours) return { handled: false, anchor: null };
  if (!action) return { handled: true, anchor: null };
  return { handled: true, anchor: find("[data-save-smart-list]") ?? find('[role="toolbar"]') };
}
