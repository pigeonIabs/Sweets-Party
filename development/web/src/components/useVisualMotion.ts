import { useEffect, useState } from "react";

export function useVisualMotion() {
  const read = () => ({
    enabled: !document.hidden && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    theme: document.documentElement.dataset.theme === "night" ? "dark" as const : "light" as const,
  });
  const [settings, setSettings] = useState(read);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setSettings((previous) => {
      const next = read();
      return previous.enabled === next.enabled && previous.theme === next.theme ? previous : next;
    });
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    query.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      observer.disconnect();
      query.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return settings;
}
