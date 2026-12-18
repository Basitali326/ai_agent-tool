"use client";
import { useInView } from "./useInView";

/** A video's first frame as a still, loaded only when it scrolls near the screen. */
export default function LazyVideoFrame({ src, className = "h-full w-full object-cover" }: { src: string; className?: string }) {
  const { ref, seen } = useInView<HTMLDivElement>();
  return (
    <div ref={ref} className="h-full w-full bg-slate-100">
      {seen && <video src={`${src}#t=0.1`} muted playsInline preload="metadata" className={className} />}
    </div>
  );
}
