import { describe, expect, it } from "vitest";
import { addToast, MAX_UNDO_TOASTS, removeToast, type StackEntry } from "./toast-stack";

type T = { text: string; undo?: () => void };
const undo = () => {};
const plain = (key: number, text = `m${key}`): StackEntry<T> => ({ key, toast: { text } });
const withUndo = (key: number): StackEntry<T> => ({ key, toast: { text: `u${key}`, undo } });
const keys = (s: StackEntry<T>[]) => s.map((e) => e.key);

describe("the toast stack", () => {
  it("toasts stack, newest last", () => {
    expect(keys([withUndo(1), withUndo(2)].reduce<StackEntry<T>[]>((s, e) => addToast(s, e), []))).toEqual([1, 2]);
  });

  it("an error / info message never replaces an Undo toast (Removed … · Undo, then a failed save elsewhere)", () => {
    let s = addToast([], withUndo(1));
    s = addToast(s, plain(2));
    expect(keys(s)).toEqual([1, 2]);
    expect(s[0].toast.undo).toBe(undo);
  });

  it("a plain message replaces an older plain one, not more", () => {
    let s = addToast([], plain(1));
    s = addToast(s, withUndo(2));
    s = addToast(s, plain(3));
    expect(keys(s)).toEqual([2, 3]);
  });

  it("a second removal keeps the first one's Undo", () => {
    let s = addToast([], withUndo(1));
    s = addToast(s, withUndo(2));
    expect(keys(s)).toEqual([1, 2]);
  });

  it(`at most ${MAX_UNDO_TOASTS} Undo toasts: the oldest goes when another arrives (a message stays)`, () => {
    let s: StackEntry<T>[] = [];
    for (let k = 1; k <= MAX_UNDO_TOASTS; k++) s = addToast(s, withUndo(k));
    s = addToast(s, plain(10));
    s = addToast(s, withUndo(11));
    expect(keys(s)).toEqual([2, 3, 10, 11]);
  });

  it("closing one toast leaves the others", () => {
    const s = [withUndo(1), plain(2), withUndo(3)];
    expect(keys(removeToast(s, 2))).toEqual([1, 3]);
    expect(keys(removeToast(s, 99))).toEqual([1, 2, 3]);
  });
});
