"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createListAction } from "@/app/list-actions";
import { ListForm } from "./list-form";

/** The title row of /lists with its one filled button, "New list", which opens the form right under the title. */
export function ListsHeader({ autoOpen = false }: { autoOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(autoOpen);
  return (
    <>
      <div className="mb-6 mt-4 flex items-center gap-x-5 min-[701px]:mt-6">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[30px]">Lists</h1>
        {/* One filled button per view: while the form is open its own "Create list" is the one. */}
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="btn btn-primary ml-auto">
            New list
          </button>
        )}
      </div>
      {open && (
        <div className="mb-9 border-b border-line pb-9">
          <ListForm
            submitLabel="Create list"
            onCancel={() => setOpen(false)}
            onSubmit={async (v) => {
              const r = await createListAction(v);
              if (!r.ok) {
                if (!r.signedIn) router.push("/sign-in?next=/lists");
                return r.error;
              }
              router.push(`/l/${r.slug}`);
              return null;
            }}
          />
        </div>
      )}
    </>
  );
}
