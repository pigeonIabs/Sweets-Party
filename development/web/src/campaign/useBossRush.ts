import { useCallback, useRef, useState } from "react";
import {
  advanceRush, playRush, practiceRush, restoreRush, RUSH_KEY, rushStatus, startRush, type RushSlot,
} from "../game/bossRush";
import { stringifySnapshot } from "../game/snapshotJson";
import type { PlayerProfileUpdate } from "../game/logic";
import type { GameAction } from "../game/types";

type View = {
  active: boolean;
  slot: RushSlot | null;
  raw: string | null;
  invalid?: boolean;
  notice?: string;
};

function readRush(): View {
  let raw = null;
  try {
    raw = localStorage.getItem(RUSH_KEY);
    return { active: false, raw, slot: raw === null ? null : restoreRush(raw) };
  } catch {
    return { active: false, raw, slot: null, invalid: true,
      notice: "Can’t read the saved run. Starting again will replace it." };
  }
}

// A rush has its own local save even on a hosted copy. It never acquires
// a room subscription, touches the last solo code or finalizes a story stage.
export function useBossRush(linked: boolean, seed: () => number, report: (message: string | null) => void) {
  const [view, setView] = useState<View | null>(() => linked ? readRush() : null);
  const latest = useRef(view);
  const show = useCallback((next: View | null) => {
    latest.current = next;
    setView(next);
    report(null);
  }, [report]);
  const open = useCallback(() => show(readRush()), [show]);
  const close = useCallback(() => show(null), [show]);

  // Guard the door and AI callbacks by snapshot identity. A timer, a click
  // and a delayed response must never apply to the next board.
  const commit = useCallback((change: (slot: RushSlot | null) => RushSlot) => {
    if (!view || latest.current !== view) return;
    let slot: RushSlot;
    try {
      slot = change(view.slot);
    } catch (error) {
      report(error instanceof Error ? error.message : "Couldn’t update the run.");
      return;
    }
    // Keep the original raw save for both leaving practice and checking
    // whether a different tab started a new run while we were practising.
    if (slot.room.game?.campaign?.rush?.practice) {
      show({ active: true, raw: view.raw, slot });
      return;
    }
    try {
      if (localStorage.getItem(RUSH_KEY) !== view.raw) {
        show({ ...readRush(), notice: "Another tab updated this run. The latest save is ready." });
        return;
      }
      const raw = stringifySnapshot(slot);
      if (raw !== view.raw) localStorage.setItem(RUSH_KEY, raw);
      show({ active: true, raw, slot });
    } catch {
      // A failed Retry can leave an unranked practice board in view. The
      // last saved knockout is still available even if storage can't be read.
      const saved = view.slot?.room.game?.campaign?.rush?.practice && view.raw !== null
        ? restoreRush(view.raw) : view.slot;
      show({ ...view, slot: saved, active: false, notice: "Couldn’t save this move. Free some browser storage and try again." });
    }
  }, [view, show, report]);
  const start = useCallback((profile: PlayerProfileUpdate) => {
    commit(slot => startRush(profile, seed(), Date.now(), slot?.best));
  }, [commit, seed]);
  const resume = useCallback(() => {
    if (!view?.slot) return;
    const status = rushStatus(view.slot.room.game!);
    if (status.canResume) commit(slot => status.between ? advanceRush(slot!, seed(), Date.now()) : slot!);
  }, [commit, seed, view]);
  const practice = useCallback(() => {
    commit(slot => practiceRush(slot!, Date.now()));
  }, [commit]);
  const act = useCallback((action: GameAction) => {
    commit(slot => playRush(slot!, action, Date.now()));
  }, [commit]);
  const finishEntrance = useCallback(() => {
    commit(slot => {
      const room = structuredClone(slot!.room);
      room.game!.campaign!.rush!.entranceSeen = true;
      return { ...slot!, room };
    });
  }, [commit]);

  return { view, room: view?.active ? view.slot!.room : null, open, close, start, resume, practice, act, finishEntrance };
}
