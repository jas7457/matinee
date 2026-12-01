/**
 * The page's toasts (TitlesProvider). They stack instead of replacing each other, because an Undo toast is the only way back from a removal / a
 * "Not interested": a second action (or an error message) must never take it away. Rules: a plain message replaces an older plain message but never an Undo
 * toast; at most `MAX_UNDO_TOASTS` Undo toasts at once, the oldest one goes when another arrives. Newest last (shown at the bottom). Pure.
 */
export const MAX_UNDO_TOASTS = 3;

export type StackEntry<T> = { key: number; toast: T };

export function addToast<T extends { undo?: unknown }>(stack: StackEntry<T>[], entry: StackEntry<T>): StackEntry<T>[] {
  let next = entry.toast.undo ? [...stack] : stack.filter((e) => e.toast.undo);
  next.push(entry);
  if (entry.toast.undo) {
    const undos = next.filter((e) => e.toast.undo);
    if (undos.length > MAX_UNDO_TOASTS) next = next.filter((e) => e !== undos[0]);
  }
  return next;
}

export const removeToast = <T,>(stack: StackEntry<T>[], key: number): StackEntry<T>[] => stack.filter((e) => e.key !== key);
