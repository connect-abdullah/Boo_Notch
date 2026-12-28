import type { Metadata } from "next";
import { ButtonLink, Heading } from "@/components/ui";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Page not found", description: "This page does not exist on the Boo Notch website." };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-24 text-center">
      <Heading as="h1" line1="Nothing here." line2="Boo looked everywhere." className="text-5xl leading-[1.05] md:text-7xl" />
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink href="/">Back to home</ButtonLink>
        <ButtonLink href={SITE.compare} variant="soft">Compare notch apps</ButtonLink>
        <ButtonLink href={SITE.changelog} variant="soft">Changelog</ButtonLink>
      </div>
    </div>
  );
}
