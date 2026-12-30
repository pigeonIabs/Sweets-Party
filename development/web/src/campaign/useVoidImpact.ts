import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isBossParty } from "../game/bossParty";
import { isVoidDuel } from "../game/voidBattle";
import { bossImpact } from "../game/bossImpact";
import type { GameAction, GameSnapshot } from "../game/types";

// The rules commit the outcome immediately. Hold only the presentation,
// long enough for an attack or a final placement to reach its mark.
// Opening a finished save has no preceding turn and skips this beat.
export function useBossImpact(game: GameSnapshot | null, action?: GameAction) {
  const last = useRef<GameSnapshot | null>(null);
  const [settled, setSettled] = useState(false);
  const crown = game?.campaign?.crown;
  const boss = !isBossParty(game) && (!!crown || isVoidDuel(game));
  const finished = game?.phase === "finished" && boss;
  const before = last.current;
  const lastHit = finished && before?.initialSeed === game.initialSeed;
  const showing = lastHit && !settled && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useLayoutEffect(() => {
    if (finished) return;
    last.current = game?.phase === "making" && boss ? game : null;
    setSettled(false);
  }, [finished,game,boss]);
  useEffect(() => {
    if (!showing) return;
    const id = window.setTimeout(() => setSettled(true), crown ? 1370 : 820);
    return () => window.clearTimeout(id);
  }, [showing,!!crown]);

  if (!lastHit || !before) return { frame: null };
  const { frame, detail } = bossImpactFrame(before, game, action);
  return { frame: showing ? frame : null, detail: detail || undefined };
}

export function bossImpactFrame(before: GameSnapshot, game: GameSnapshot, action?: GameAction) {
  const { detail, token, placed } = bossImpact(before, game, action);
  const players = game.players.map((player,i) => {
    const old = before.players[i];
    const sweet = player.completedRecipes[old.completedRecipes.length];
    if (!sweet) return player;
    // Show the scored sweet with its actual final chip, including a wild.
    // The real rules have already recycled it and dealt a replacement.
    const activeRecipes = old.activeRecipes.map(card => {
      if (card.instanceId !== placed?.recipeId || token?.kind !== "ingredient") return card;
      const filled = { tokenId: token.id, type: token.type, usedWild: token.type === "wild" };
      return { ...card, slots: card.slots.map(s => s.slotId === placed.slotId ? { ...s, filled } : s) };
    });
    return { ...player, activeRecipes, completedRecipes: old.completedRecipes };
  });
  return { detail, frame: { ...game, phase: "making" as const, players, recipeDeck: before.recipeDeck } };
}
