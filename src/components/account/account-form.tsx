"use client";

import { useState } from "react";
import { Avatar } from "./account-menu";
import { HandleField } from "./handle-field";
import { Section } from "./settings-section";
import { FIELD_CLS, SettingsHead, useSettingsSave } from "./settings-save";
import { DeleteAccount } from "./delete-account";
import { LIMITS } from "@/lib/limits";

export type AccountValues = { name: string; handle: string };

/** Settings → Account: the profile (name, username, photo) with its own Save, and Delete account at the bottom. Saves only name and username. */
export function AccountForm({ title, initial, email, image }: { title: string; initial: AccountValues; email: string; image: string | null }) {
  const [v, setV] = useState(initial);
  // The server trims the name and lowercases the handle (dropping a typed "@"), so compare and send it the same way.
  const save = useSettingsSave({ name: v.name.trim(), handle: v.handle.trim().toLowerCase().replace(/^@/, "") });
  const change = (patch: Partial<AccountValues>) => {
    setV((cur) => ({ ...cur, ...patch }));
  };
  const { errors } = save;
  return (
    <>
      <SettingsHead title={title} formId="settings-account" save={save} />
      <form id="settings-account" onSubmit={save.onSubmit}>
        <Section title="Profile" hint={`Signed in as ${email}.`}>
          <div className="mb-5 flex items-center gap-4">
            <Avatar name={v.name || initial.name} image={image} className="size-16 text-xl" />
            <p className="text-[13px] leading-snug text-fg-3">Your photo comes from the account you signed in with.</p>
          </div>
          <div className="grid max-w-[560px] gap-4">
            <label className="block">
              <span className="mb-1.5 block text-[13px] text-fg-3">Display name</span>
              <input
                value={v.name}
                onChange={(e) => change({ name: e.target.value })}
                maxLength={LIMITS.displayName}
                required
                autoComplete="name"
                aria-invalid={!!errors.name}
                className={FIELD_CLS}
              />
              {errors.name && <span role="alert" className="mt-1.5 block text-[13px] text-[#ff8a8a]">{errors.name}</span>}
            </label>
            <HandleField
              label="Username (friends find you by it)"
              value={v.handle}
              current={initial.handle}
              onChange={(handle) => {
                change({ handle });
                save.setErrors(({ handle: _drop, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
              }}
              serverError={errors.handle}
            />
          </div>
        </Section>
      </form>
      <DeleteAccount />
    </>
  );
}
