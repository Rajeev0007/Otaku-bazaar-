"use client";

import { useEffect, useRef, useState } from "react";
import { MOTION_KEY } from "@/lib/themes";

export type LiveBackgroundConfig = {
  enabled: boolean;
  url: string;
  kind: "video" | "image";
  posterUrl: string;
  dim: number;
  blur: number;
  themes: string[];
  mobile: "video" | "poster" | "off";
};

const EVENT = "ob-theme-change";

function currentTheme() {
  const d = document.documentElement;
  return d.dataset.anime ?? (d.dataset.theme === "light" ? "light" : "classic");
}

/**
 * The owner's "live wallpaper": a muted looping video (or GIF/image) fixed behind the storefront, with a
 * dark overlay so text stays readable. Falls back to the still image on phones (if chosen), when the
 * visitor turned animations off, uses data saver, or prefers reduced motion. Paused in hidden tabs.
 */
export function LiveBackground({ config }: { config: LiveBackgroundConfig }) {
  const [theme, setTheme] = useState<string | null>(null);
  const [mode, setMode] = useState<"video" | "poster" | "off">("off");
  const [ready, setReady] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const decide = () => {
      setTheme(currentTheme());
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
      let motionOff = false;
      try {
        motionOff = localStorage.getItem(MOTION_KEY) === "off";
      } catch {}
      const phone = window.matchMedia("(max-width: 767px)").matches;
      const stillOnly = reduce || saveData || motionOff || (phone && config.mobile === "poster");
      if (phone && config.mobile === "off") return setMode("off");
      if (!stillOnly) return setMode("video");
      // Still image wanted: the poster if there is one; a plain image background can show as-is.
      setMode(config.posterUrl ? "poster" : config.kind === "image" ? "video" : "off");
    };
    decide();
    const onChange = () => setTimeout(decide, 0);
    window.addEventListener(EVENT, onChange);
    window.addEventListener("resize", onChange);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("resize", onChange);
    };
  }, [config.kind, config.mobile, config.posterUrl]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const onVis = () => (document.hidden ? v.pause() : void v.play().catch(() => undefined));
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [mode]);

  if (!config.enabled || !config.url || theme === null || mode === "off") return null;
  if (config.themes.length && !config.themes.includes(theme)) return null;

  const filter = config.blur ? `blur(${config.blur}px)` : undefined;
  // "video" mode with an image source shows the image itself (GIFs animate on their own).
  const showVideo = mode === "video" && config.kind === "video";
  const still = mode === "poster" ? config.posterUrl : config.url;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-20 overflow-hidden bg-bg" data-live-background>
      {showVideo ? (
        <video
          ref={video}
          src={config.url}
          poster={config.posterUrl || undefined}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          onCanPlay={() => setReady(true)}
          className="absolute inset-0 h-full w-full scale-105 object-cover transition-opacity duration-700"
          style={{ filter, opacity: ready || config.posterUrl ? 1 : 0 }}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- full-screen decorative background (GIF must not be re-encoded)
        <img src={still} alt="" decoding="async" className="absolute inset-0 h-full w-full scale-105 object-cover" style={{ filter }} />
      )}
      <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, rgb(0 0 0 / ${Math.min(0.95, config.dim / 100 + 0.1)}), rgb(0 0 0 / ${config.dim / 100}) 35%, rgb(0 0 0 / ${Math.min(0.95, config.dim / 100 + 0.15)}))` }} />
    </div>
  );
}
