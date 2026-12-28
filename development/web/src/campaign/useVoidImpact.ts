import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isBossParty } from "../game/bossParty";
import { isVoidDuel } from "../game/voidBattle";
import { spellName } from "../game/voidMagic";
import { attackNames } from "../game/crown";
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
  return { frame: showing ? frame : null, detail };
}

export function bossImpactFrame(before: GameSnapshot, game: GameSnapshot, action?: GameAction) {
  const crown = game.campaign?.crown;
  const move = crown?.move;
  const attack = !before.campaign?.crown?.move?.result && move?.result?.outcome==="hit" ? move.kind : undefined;
  const spell = game.campaign?.voidMagic?.spell;
  const resolved = !before.campaign?.voidMagic?.spell?.result && spell?.result;
  const hit = resolved === "hit" ? spell!.power : 0;
  const parts: string[] = [];
  if (attack==="launch" || attack==="hammer" && !move?.result?.chips) parts.push(attackNames[attack] + " +" + (attack==="launch" ? 3 : 2));
  if (hit) parts.push(spellName[spell!.kind] + " +" + hit);
  const actor = before.players[before.currentPlayerIndex];
  const placed = action && "slotId" in action ? action : undefined;
  const id = action && "tokenId" in action ? action.tokenId : before.selectedHandTokenId ?? before.selectedReserveTokenId;
  const token = [...before.market, ...actor.reserve, ...before.turnHand].find(t => t.id === id);
  const players = game.players.map((player,i) => {
    const old = before.players[i];
    const sweet = player.completedRecipes[old.completedRecipes.length];
    const damage = i && attack==="launch" ? i : i===1 && attack==="hammer" && !move?.result?.chips ? 2 : 0;
    const bonus = player.score - old.score - (sweet?.points ?? 0) - (i ? hit : 0) - damage;
    const name = !i ? "You" : !crown ? "Magolor" : crown.arena==="grove" ? "Whispy" : i===1 ? "Dedede" : "Meta Knight";
    if (bonus > 0) {
      const gift = placed && placed.playerUid !== player.uid;
      const helper = token?.kind === "helper" ? token.helper : before.helperEffect.turnBonusHelper;
      const source = gift ? (i ? name+"’s gift" : "Your gift")
        : helper === "dedede" ? "Dedede" : helper === "meta" ? "Meta Knight" : name;
      parts.push(source + " +" + bonus);
    }
    if (!sweet) return player;
    parts.push((!i ? "Your sweet +" : crown ? name+"’s sweet +" : "His sweet +") + sweet.points);
    // Show the scored sweet with its actual final chip, including a wild.
    // The real rules have already recycled it and dealt a replacement.
    const activeRecipes = old.activeRecipes.map(card => {
      if (card.instanceId !== placed?.recipeId || token?.kind !== "ingredient") return card;
      const filled = { tokenId: token.id, type: token.type, usedWild: token.type === "wild" };
      return { ...card, slots: card.slots.map(s => s.slotId === placed.slotId ? { ...s, filled } : s) };
    });
    return { ...player, activeRecipes, completedRecipes: old.completedRecipes };
  });
  return { detail: parts.join(" · "), frame: { ...game, phase: "making" as const, players, recipeDeck: before.recipeDeck } };
}
