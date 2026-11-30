"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setCountryAction } from "@/app/country-actions";
import type { CountryCode } from "@/lib/countries";
import { Segmented } from "../filters/popover-parts";
import { Section } from "./settings-section";

export type CountryOption = { code: CountryCode; name: string };

/**
 * Settings → Browsing → Country: whose streaming services and release dates Matinee shows. Saves the moment it changes (it is not part of the
 * form's Save button) and refreshes the page, because the services below depend on it. Renders nothing while only one country can be chosen.
 */
export function CountryField({ value, countries }: { value: CountryCode; countries: CountryOption[] }) {
  const router = useRouter();
  const [current, setCurrent] = useState(value);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (countries.length < 2) return null;

  const pick = (code: CountryCode) => {
    if (code === current) return;
    const before = current;
    setCurrent(code);
    setError("");
    start(async () => {
      const r = await setCountryAction(code);
      if (!r.ok) {
        setCurrent(before);
        setError(r.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <Section id="country" title="Country" hint="Where you watch. Streaming services, prices and release dates are the ones in this country; a service that isn’t there simply shows nothing.">
      <div className="max-w-[420px]">
        <Segmented label="Country" value={current} onChange={pick} options={countries.map((c) => ({ value: c.code, label: c.name }))} />
        <p role="status" aria-live="polite" className={`mt-2 min-h-5 text-[13px] ${error ? "text-[#ff8a8a]" : "text-fg-3"}`}>
          {error || (pending ? "Saving…" : "")}
        </p>
      </div>
    </Section>
  );
}
