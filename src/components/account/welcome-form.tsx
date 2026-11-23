"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveWelcomeAction } from "@/app/account-actions";
import { LIMITS } from "@/lib/limits";
import { HANDLE_RE } from "@/lib/validation";
import { Avatar } from "./account-menu";
import { HandleField, type HandleState } from "./handle-field";

/** /welcome: display name + @username (live availability check), then on to where the user was going. */
export function WelcomeForm({ name: initialName, handle: initialHandle, image, next }: { name: string; handle: string; image: string | null; next: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [handle, setHandle] = useState(initialHandle);
  const [hs, setHs] = useState<HandleState>({ kind: "idle" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  // "idle" with a well-formed handle = the live check couldn't run (offline): let Save try, the server checks again.
  const canSave = name.trim().length > 0 && (hs.kind === "ok" || (hs.kind === "idle" && HANDLE_RE.test(handle.replace(/^@/, "")))) && !pending;

  return (
    <form
      className="mt-8 grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        start(async () => {
          try {
            const r = await saveWelcomeAction({ name, handle });
            if (r.ok) {
              router.replace(next);
              router.refresh();
            } else setErrors("errors" in r ? r.errors : { form: r.error });
          } catch {
            setErrors({ form: "Couldn’t save. Please try again." });
          }
        });
      }}
    >
      <div className="flex items-center gap-3.5 border-b border-line pb-5">
        <Avatar name={name || initialName} image={image} className="size-12 text-lg" />
        <div className="min-w-0">
          <div className="truncate text-[16px] font-semibold">{name.trim() || initialName}</div>
          <div className="truncate text-[14px] text-fg-3">@{handle.replace(/^@/, "") || "username"}</div>
        </div>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-[13px] text-fg-3">Name</span>
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setErrors(({ name: _drop, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
          }}
          maxLength={LIMITS.displayName}
          required
          autoComplete="name"
          aria-invalid={!!errors.name}
          className="h-11 w-full rounded-xl border border-line-2 bg-bg px-3.5 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
        />
        {errors.name && <span role="alert" className="mt-1.5 block text-[13px] text-[#ff8a8a]">{errors.name}</span>}
      </label>
      <HandleField
        value={handle}
        current={initialHandle}
        onChange={(v) => {
          setHandle(v);
          setErrors(({ handle: _drop, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
        }}
        onState={setHs}
        serverError={errors.handle}
        autoFocus
      />
      {errors.form && <p role="alert" className="text-[13px] text-[#ff8a8a]">{errors.form}</p>}
      <button type="submit" disabled={!canSave} className="btn btn-primary mt-1 h-11 w-full justify-center disabled:opacity-50">
        {pending ? "Saving…" : "Continue"}
      </button>
    </form>
  );
}
