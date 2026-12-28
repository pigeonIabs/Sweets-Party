import { useSyncExternalStore } from "react";

export const groveScenes = {
  clearing: "Clearing (default)",
  picnic: "Outer left",
  innerLeft: "Inner left",
  innerRight: "Inner right",
  outerRight: "Outer right",
};
export type GroveScene = keyof typeof groveScenes;
// Start with the chosen composition even if a previous preview was selected.
const key = "ksp-grove-layout";
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// A local visual preference. The guide and the battle share it without
// changing the saved match, the opponent's view or the turn clock.
function read(): GroveScene {
  try {
    const value = localStorage.getItem(key);
    if (value && Object.hasOwn(groveScenes, value)) return value as GroveScene;
  } catch { /* Storage may be unavailable in private browsing. */ }
  return "clearing";
}
let current = read();
export function useGroveScene() {
  return useSyncExternalStore(subscribe, () => current);
}
export function chooseGroveScene(value: string) {
  if (value === current || !Object.hasOwn(groveScenes, value)) return;
  current = value as GroveScene;
  try { localStorage.setItem(key, current); } catch { /* Keep the session choice. */ }
  for (const notify of listeners) notify();
}
