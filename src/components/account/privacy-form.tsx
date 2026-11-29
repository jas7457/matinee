"use client";

import { useState } from "react";
import { Segmented } from "../filters/popover-parts";
import { Section } from "./settings-section";
import { SettingsHead, useSettingsSave } from "./settings-save";

type Vis = "private" | "friends" | "public";
export type PrivacyValues = { shelvesVisibility: Vis; friendsVisibility: Vis; defaultReviewVisibility: Vis };

const VIS: Vis[] = ["private", "friends", "public"];
const VIS_OPTIONS = [
  { value: 0, label: "Only me" },
  { value: 1, label: "Friends" },
  { value: 2, label: "Everyone" },
];

/** Settings → Privacy & safety → Privacy: who sees my shelves, friends list and new reviews. Saves only these three fields. */
export function PrivacyForm({ title, initial }: { title: string; initial: PrivacyValues }) {
  const [v, setV] = useState(initial);
  const save = useSettingsSave(v);
  const change = (patch: Partial<PrivacyValues>) => {
    setV((cur) => ({ ...cur, ...patch }));
  };
  return (
    <>
    <SettingsHead title={title} formId="settings-privacy" save={save} />
    <form id="settings-privacy" onSubmit={save.onSubmit}>
      <Section title="Privacy" hint="Friends are people who accepted your request. “Everyone” means any signed-in Matinee user, never the public web. Private items are only ever visible to you.">
        <div className="grid max-w-[560px] gap-5">
          <div className="grid gap-1.5">
            <span className="text-[13px] text-fg-2">Who can see my shelves and ratings</span>
            <Segmented label="Who can see my shelves and ratings" value={VIS.indexOf(v.shelvesVisibility)} onChange={(n) => change({ shelvesVisibility: VIS[n] })} options={VIS_OPTIONS} />
          </div>
          <div className="grid gap-1.5">
            <span className="text-[13px] text-fg-2">Who can see my friends list</span>
            <Segmented label="Who can see my friends list" value={VIS.indexOf(v.friendsVisibility)} onChange={(n) => change({ friendsVisibility: VIS[n] })} options={VIS_OPTIONS} />
          </div>
          <div className="grid gap-1.5">
            <span className="text-[13px] text-fg-2">Who can read my new reviews (you can change it on each review)</span>
            <Segmented label="Default review visibility" value={VIS.indexOf(v.defaultReviewVisibility)} onChange={(n) => change({ defaultReviewVisibility: VIS[n] })} options={VIS_OPTIONS} />
          </div>
        </div>
      </Section>
    </form>
    </>
  );
}
