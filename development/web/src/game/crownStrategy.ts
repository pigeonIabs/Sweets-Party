import { crownBattle } from "./crown";
import { isRedRequirement } from "./data";
import { generateLegalActionCandidates } from "./legalActions";
import type { GameAction, GameSnapshot } from "./types";

// Keep the difficulty ladder's openings and ordinary decisions. A marked
// sweet and a teammate change the value of a few visible placements.
export function crownTactic(game: GameSnapshot, planned: GameAction | null) {
  if (!game.campaign?.crown || game.phase!=="making" || !game.currentPlayerIndex) return planned;
  const battle = crownBattle(game)!;
  if (battle.party) return planned;
  const hero = game.players[0], actor = game.players[game.currentPlayerIndex];
  const choices = generateLegalActionCandidates(game).flatMap(c => {
    const a = c.action;
    if (a.type!=="takeAndPlaceMarketToken" && a.type!=="placeToken") return [];
    const player = game.players.find(p=>p.uid===a.playerUid)!;
    const own = actor===player;
    const gift = player===hero;
    const card = player.activeRecipes.find(r=>r.instanceId===a.recipeId)!;
    const closes = card.slots.filter(s=>!s.filled).length===1;
    const red = isRedRequirement(card,c.slotType!);
    const helper = (a.type==="takeAndPlaceMarketToken" || game.pickedThisTurnTokenIds.includes(a.tokenId))
      ? game.helperEffect.turnBonusHelper : null;
    const points = gift ? (red || helper==="meta" ? 3 : 2)
      : (own && helper==="dedede" ? 2 : 0)+(closes ? card.points : 0);
    const danger = gift && closes ? card.points : 0;
    return [{ a, own, gift, closes, points, red, danger }];
  });
  const best = choices.sort((a,b)=>b.points-b.danger-a.points+a.danger);
  const lethal = best.find(p=>p.points>=battle.hp[0] && p.danger<battle.total-battle.dealt);
  if (lethal) return lethal.a;
  if (planned?.type!=="takeAndPlaceMarketToken" && planned?.type!=="placeToken") return planned;
  const selected = choices.find(p=>p.a.slotId===planned.slotId && p.a.tokenId===planned.tokenId);
  if (!selected) return planned;
  // Whispy can bank a red gift before the next apple, but should never
  // feed the player a completed dessert in order to do it.
  if (battle.fight.arena==="grove" && battle.fight.round%3===0 && !selected.closes) {
    const red = best.find(p=>p.gift && p.red && !p.closes);
    if (red) return red.a;
  }
  if ((!selected.own && !selected.gift && !selected.closes) || selected.danger>=battle.total-battle.dealt) {
    const alt = best.find(p=>!p.danger && (p.own || p.gift || p.closes));
    if (alt) return alt.a;
  }
  return planned;
}
