import { CONTACT_EMAIL } from "@/lib/site";

/** "Contact" section of /terms and /privacy. Renders nothing while CONTACT_EMAIL (src/lib/site.ts) is empty. */
export function ContactSection({ email = CONTACT_EMAIL }: { email?: string }) {
  if (!email) return null;
  return (
    <section>
      <h2>Contact</h2>
      <p>
        Questions, or a request about your data? Email{" "}
        <a href={`mailto:${email}`} className="text-fg underline underline-offset-[3px]">
          {email}
        </a>
        .
      </p>
    </section>
  );
}
