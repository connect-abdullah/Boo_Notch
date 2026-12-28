import Image from "next/image";
import { LazyVideo } from "./LazyVideo";

type Props = { src: string; poster: string; alt: string; sizes: string; priority?: boolean; className?: string };

// A still image with its looping, muted clip on top, both rendered with Remotion from the app's own UI.
export function Demo({ src, poster, alt, sizes, priority, className = "" }: Props) {
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-[#0b0910] ${className}`}>
      <Image src={poster} alt={alt} width={1344} height={756} sizes={sizes} preload={priority} fetchPriority={priority ? "high" : undefined} className="size-full object-cover" />
      <LazyVideo src={src} />
    </div>
  );
}
