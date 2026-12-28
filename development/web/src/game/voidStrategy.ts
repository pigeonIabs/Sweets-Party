import { isRedRequirement } from "./data";
import { generateLegalActionCandidates } from "./legalActions";
import { voidBattle } from "./voidBattle";
import type { GameAction, GameSnapshot } from "./types";

type Placement = Extract<GameAction, { type: "placeToken" | "takeAndPlaceMarketToken" }>;

// EX still plays the table. Its normal objective includes guests, though,
// so check for a forced finish with just the chips and sweets in plain sight.
// Only the first move is returned. Re-evaluate after each public draw.
export function chooseVoidFinish(game: GameSnapshot, planned: GameAction | null) {
  if (game.phase !== "making" || game.currentPlayerIndex !== 1 || !game.campaign?.voidMagic) return planned;
  const battle = voidBattle(game);
  if (!battle || battle.party || battle.result || (battle.heroHp > 18 && battle.bossHp > 8)) return planned;

  const { hero, boss, heroHp, bossHp } = battle;
  const candidates = generateLegalActionCandidates(game);
  for (const { action, helper } of candidates) {
    if (helper !== "dedede" && helper !== "meta") continue;
    const bonus = game.turnPlacements.reduce((n, p) => n + (helper === "dedede"
      ? (p.targetPlayerUid === boss.uid ? 2 : 0)
      : (p.targetPlayerUid === hero.uid && !p.redRequirement ? 1 : 0)), 0);
    if (bonus >= heroHp) return action;
  }

  const recipes = [...boss.activeRecipes, ...hero.activeRecipes];
  const remaining = recipes.map(r => r.slots.filter(s => !s.filled).length);
  const moves = candidates.flatMap(({ action, slotType }) => {
    if (action.type !== "placeToken" && action.type !== "takeAndPlaceMarketToken") return [];
    const index = recipes.findIndex(r => r.instanceId === action.recipeId);
    const recipe = recipes[index];
    const own = action.playerUid === boss.uid;
    const pick = action.type === "takeAndPlaceMarketToken";
    const helper = (pick || game.pickedThisTurnTokenIds.includes(action.tokenId)) && game.helperEffect.turnBonusHelper;
    const hit = own ? (helper === "dedede" ? 2 : 0) : (helper === "meta" || isRedRequirement(recipe, slotType!) ? 3 : 2);
    const value = hit + (remaining[index] === 1 ? recipe.points * (own ? 1 : -1) : 0);
    return [{ action, index, own, pick, hit, value, points: recipe.points, slot: index + "/" + action.slotId }];
  }).sort((a, b) => b.value - a.value);

  // Independent placements commute on the current cards. Search combinations
  // only, without looking at the replacement deck or the refill RNG.
  const used = new Set<string>();
  let budget = 1800;
  function finish(start: number, hp: number, ownHp: number, picks: number, depth: number): Placement | null {
    for (let i = start; i < moves.length; ++i) {
      const m = moves[i];
      if ((m.pick && !picks) || used.has(m.action.tokenId) || used.has(m.slot)) continue;
      if (--budget < 0) return null;
      const complete = remaining[m.index] === 1;
      const health = ownHp - (!m.own && complete ? m.points : 0);
      if (health <= 0) continue;
      const left = hp - m.hit - (m.own && complete ? m.points : 0);
      if (left <= 0) return m.action;
      if (depth === 1 || left > 10 * (depth - 1)) continue;
      remaining[m.index]--;
      used.add(m.action.tokenId).add(m.slot);
      const win = finish(i + 1, left, health, picks - Number(m.pick), depth - 1);
      used.delete(m.slot);
      used.delete(m.action.tokenId);
      remaining[m.index]++;
      if (win) return m.action;
    }
    return null;
  }
  const picks = Math.max(0, game.drawAllowance - game.drawActionsTaken);
  for (let depth = 1; depth <= 4 && budget > 0; ++depth) {
    const win = finish(0, heroHp, bossHp, picks, depth);
    if (win) return win;
  }
  // A sweet completed for the other player pays them immediately, even
  // when the gift earns points too. Don't hand over the knockout.
  if ((planned?.type === "placeToken" || planned?.type === "takeAndPlaceMarketToken") && planned.playerUid === hero.uid) {
    const index = recipes.findIndex(r => r.instanceId === planned.recipeId);
    if (remaining[index] === 1 && recipes[index].points >= bossHp) {
      const safe = moves.find(m => m.own || remaining[m.index] > 1 || m.points < bossHp);
      return safe?.action ?? candidates.find(c => ["take", "store", "convert", "end", "pass"].includes(c.kind))?.action ?? planned;
    }
  }
  return planned;
}
