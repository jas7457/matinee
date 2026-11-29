"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createListAction } from "@/app/list-actions";
import { ListForm } from "./list-form";

/**
 * The Lists section's "New list" button (the Library page's one filled button), plus the form it opens right under the section title.
 * `children` is the section body, so the form sits between the title and the lists.
 */
export function NewListSection({ autoOpen = false, children }: { autoOpen?: boolean; children?: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(autoOpen);
  return (
    <>
      <div className="mb-4 flex items-end gap-x-5">
        <h2 id="lists-title" className="text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
          Lists
        </h2>
        {/* One filled button per view: while the form is open its own "Create list" is the one. */}
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="btn btn-primary ml-auto">
            New list
          </button>
        )}
      </div>
      {open && (
        <div className="mb-8 border-b border-line pb-8">
          <ListForm
            submitLabel="Create list"
            onCancel={() => setOpen(false)}
            onSubmit={async (v) => {
              const r = await createListAction(v);
              if (!r.ok) {
                if (!r.signedIn) router.push("/sign-in?next=/library");
                return r.error;
              }
              router.push(`/l/${r.slug}${v.visibility === "invited" ? "?invite=1" : ""}`);
              return null;
            }}
          />
        </div>
      )}
      {children}
    </>
  );
}
