"use client";

import { useEffect, useRef, useState } from "react";

// Sits over the still image and downloads nothing until it is near the screen. Hidden, so never downloaded, when the visitor prefers less motion.
export function LazyVideo({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "200px" });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, []);
  return <video ref={ref} className="absolute inset-0 size-full object-cover motion-reduce:hidden" src={near ? src : undefined} autoPlay muted loop playsInline aria-hidden />;
}
