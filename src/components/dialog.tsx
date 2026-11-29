"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Close } from "./icons";
import { Sheet, useScrollLock, usePhone } from "./sheet";

const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

/**
 * A modal that is the site's bottom `Sheet` on a phone and a centered dialog on a desktop: collaborators, the friend picker, confirmations.
 * Title row (title left, Close right), a scrolling body, an optional footer pinned under it (the dialog's one filled button goes there).
 * Escape and a tap on the dimmed backdrop close it; focus moves in and goes back to what opened it; the page behind is locked.
 */
export function Dialog({ label, title, onClose, children, footer, width = 440 }: { label: string; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  const phone = usePhone();
  if (phone)
    return (
      <Sheet label={label} title={title} onClose={onClose} bodyClassName="px-[18px]" footer={footer}>
        {children}
      </Sheet>
    );
  return (
    <Centered label={label} title={title} onClose={onClose} footer={footer} width={width}>
      {children}
    </Centered>
  );
}

function Centered({ label, title, onClose, children, footer, width }: { label: string; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width: number }) {
  const isClient = useIsClient();
  const panel = useRef<HTMLDivElement>(null);
  useScrollLock();
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!isClient) return;
    const opener = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", key);
    const el = panel.current;
    if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>("[autofocus]") ?? el).focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", key);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [isClient]);
  if (!isClient) return null;
  return createPortal(
    <>
      <div onClick={onClose} aria-hidden className="sheet-backdrop fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)]" />
      <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center p-4">
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          style={{ width }}
          className="pointer-events-auto flex max-h-[min(640px,calc(100dvh-32px))] max-w-full flex-col overflow-hidden rounded-2xl border border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)] outline-none"
        >
          <div className="flex flex-none items-center gap-3 px-5 pb-1 pt-4">
            <b className="min-w-0 flex-1 truncate text-[17px] font-semibold">{title}</b>
            <button type="button" aria-label="Close" onClick={onClose} className="btn btn-circle -mr-2 size-9 text-fg-2">
              <Close className="size-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-1">{children}</div>
          {footer && <div className="flex-none border-t border-line px-5 py-3.5">{footer}</div>}
        </div>
      </div>
    </>,
    document.body,
  );
}

export const CONFIRM_FAILED = "Something went wrong. Please try again.";

/** Runs a confirm action: its error message, or null when done. A throw (network down, server error) becomes a generic message, so the dialog never stays stuck on "Please wait…". */
export async function settle(onConfirm: () => Promise<string | null>): Promise<string | null> {
  try {
    return await onConfirm();
  } catch {
    return CONFIRM_FAILED;
  }
}

/**
 * "Are you sure?": what will happen in plain words, a Cancel text button and the one confirm button. `destructive` colors the confirm
 * label red (the button stays the site's single filled capsule shape). `onConfirm` returns an error message to show, or null when it is done (a throw shows a generic error and re-enables the buttons).
 */
export function ConfirmDialog({ title, body, confirmLabel, destructive = false, onConfirm, onClose }: { title: string; body: ReactNode; confirmLabel: string; destructive?: boolean; onConfirm: () => Promise<string | null>; onClose: () => void }) {
  const [state, set] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  return (
    <Dialog
      label={title}
      title={title}
      onClose={() => !state.busy && onClose()}
      footer={
        <div className="flex items-center justify-end gap-3 max-[700px]:flex-col-reverse max-[700px]:items-stretch">
          <button type="button" onClick={onClose} disabled={state.busy} className="inline-flex h-11 items-center justify-center rounded-full px-5 text-[15px] font-medium text-fg-2 hover:text-fg max-[700px]:h-12">
            Cancel
          </button>
          <button
            type="button"
            disabled={state.busy}
            onClick={async () => {
              set({ busy: true, error: null });
              const err = await settle(onConfirm);
              if (err) set({ busy: false, error: err });
            }}
            className={`btn max-[700px]:h-12 max-[700px]:w-full ${destructive ? "bg-[#ff6b6b] text-[#1a0606] hover:bg-[#ff8a8a] active:bg-[#ff8a8a]" : "btn-primary"} disabled:opacity-60`}
          >
            {state.busy ? "Please wait…" : confirmLabel}
          </button>
        </div>
      }
    >
      <div className="pb-2 text-[15px] leading-[1.5] text-fg-2">{body}</div>
      {state.error && (
        <p role="alert" className="pb-2 text-sm text-[#ff8a8a]">
          {state.error}
        </p>
      )}
    </Dialog>
  );
}
