import { useEffect, useState, type ReactNode } from "react";
import { BorderBeam } from "border-beam";

type PendingBorderProps = {
  busy: boolean;
  children: ReactNode;
};

export function PendingBorder({ busy, children }: PendingBorderProps) {
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(() => document.documentElement.dataset.theme === "night" ? "dark" : "light");
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    setReady(false);
    if (!busy) return;
    const timer = window.setTimeout(() => setReady(true), 3000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    const root = document.documentElement;
    const syncTheme = () => setTheme(root.dataset.theme === "night" ? "dark" : "light");
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    syncTheme();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setReducedMotion(media.matches);
    media.addEventListener("change", syncMotion);
    syncMotion();
    return () => media.removeEventListener("change", syncMotion);
  }, []);

  return (
    <BorderBeam
      className="room-connection-border"
      size="line"
      colorVariant="sunset"
      theme={theme}
      strength={0.7}
      active={busy && ready && !reducedMotion}
      style={{ display: "flex", borderRadius: 0, overflow: "visible" }}
    >
      {children}
    </BorderBeam>
  );
}
