"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setCountryAction } from "@/app/country-actions";
import type { CountryCode } from "@/lib/countries";

/** The footer's small "Streaming in: Canada" choice: for everybody, signed in (saved on the account) or not (a cookie). */
export function CountrySwitch({ value, countries }: { value: CountryCode; countries: { code: CountryCode; name: string }[] }) {
  const router = useRouter();
  const [current, setCurrent] = useState(value);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="footer-country" className="text-fg-3">
        Streaming in
      </label>
      <select
        id="footer-country"
        value={current}
        disabled={pending}
        onChange={(e) => {
          const code = e.target.value as CountryCode;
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
        }}
        className="hit h-9 rounded-full border border-line-2 bg-bg px-3 text-[13px] text-fg-2 transition-colors hover:text-fg focus:border-line-3 focus:outline-none disabled:opacity-60"
      >
        {countries.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </select>
      <span role="status" aria-live="polite" className="text-[12px] text-[#ff8a8a]">
        {error}
      </span>
    </div>
  );
}
