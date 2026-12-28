import Link from "next/link";
import { useId, type ComponentProps, type ReactNode } from "react";

const base = "inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const tone = {
  primary: "bg-ink text-white hover:bg-black/80",
  soft: "bg-black/[0.05] text-ink hover:bg-black/[0.09]",
};

export function ButtonLink({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & { variant?: keyof typeof tone }) {
  return <Link className={`${base} ${tone[variant]} ${className}`} {...props} />;
}

export function Heading({ line1, line2, as: As = "h2", className = "" }: { line1: string; line2?: string; as?: "h1" | "h2" | "h3"; className?: string }) {
  return (
    <As className={`text-balance font-semibold tracking-tight text-ink ${className}`}>
      {line1}{" "}
      {line2 && <span className="block text-muted">{line2}</span>}
    </As>
  );
}

export function Breadcrumb({ page }: { page: { path: string; name: string } }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex justify-center gap-2 text-[13px] text-muted">
        <li><Link href="/" className="underline-offset-4 hover:underline">Home</Link></li>
        <li aria-hidden>/</li>
        <li><Link href={page.path} aria-current="page">{page.name}</Link></li>
      </ol>
    </nav>
  );
}

// Same drawing as the app's CompanionFace: lavender body, capsule eyes that blink, capsule mouth.
export function Companion({ size = 28 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="shrink-0 overflow-visible">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#aca4d7" />
          <stop offset="0.5" stopColor="#8c80c7" />
          <stop offset="1" stopColor="#786eab" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="98" height="98" rx="20" fill={`url(#${id})`} stroke="#fff" strokeOpacity="0.35" strokeWidth="2" />
      <rect className="boo-eye" x="27" y="35" width="12" height="14" rx="6" fill="#000" fillOpacity="0.75" />
      <rect className="boo-eye" x="61" y="35" width="12" height="14" rx="6" fill="#000" fillOpacity="0.75" />
      <rect x="36" y="57" width="28" height="8" rx="4" fill="#000" fillOpacity="0.55" />
    </svg>
  );
}
