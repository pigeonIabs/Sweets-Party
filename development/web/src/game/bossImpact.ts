import { attackNames } from "./crown";
import { isCheatAction } from "./logic";
import type { GameAction, GameSnapshot } from "./types";
import { voidBattle } from "./voidBattle";
import { spellName } from "./voidMagic";

type Hit = { source: string; damage: number };

function describe(hits: Hit[], incoming: boolean) {
  if (!hits.length) return "";
  const total = hits.reduce((sum, hit) => sum + hit.damage, 0);
  const sources = hits.map(hit => hits.length === 1 ? hit.source : `${hit.source} (${hit.damage})`);
  return `${sources.join(" and ")} ${incoming ? "hit you for" : "dealt"} ${total} damage.`;
}

// Only the two snapshots on either side of a move can distinguish a newly
// resolved attack from an earlier hit still shown on the board. Record the
// strength of each hit here. Fight totals separately cap HP loss at zero.
export function bossImpact(before: GameSnapshot, game: GameSnapshot, action?: GameAction) {
  const actor = before.players[before.currentPlayerIndex];
  const placed = action && "slotId" in action ? action : undefined;
  const id = action && "tokenId" in action ? action.tokenId : before.selectedHandTokenId ?? before.selectedReserveTokenId;
  const token = [...before.market, ...actor.reserve, ...before.turnHand].find(t => t.id === id);
  if (action && isCheatAction(action)) return { token, placed, detail: "" };
  const crown = game.campaign?.crown;
  const move = crown?.move;
  const attack = !before.campaign?.crown?.move?.result && move?.result?.outcome === "hit" ? move.kind : undefined;
  const spell = game.campaign?.voidMagic?.spell;
  // Returning the chip that blocked a beam can leave a later pick exposed.
  const hit = before.campaign?.voidMagic?.spell?.result !== "hit" && spell?.result === "hit" ? spell : undefined;
  const incoming: Hit[] = [], outgoing: Hit[] = [];
  const special = attack === "launch" || (attack === "hammer" && !move?.result?.chips)
    ? attackNames[attack] : hit && spellName[hit.kind];
  const magolor = voidBattle(before)?.formName ?? "Magolor";
  let specialDamage = 0;

  game.players.forEach((player, i) => {
    const old = before.players[i];
    const sweet = player.completedRecipes[old.completedRecipes.length];
    const hits = i ? incoming : outgoing;
    const name = !crown ? magolor
      : crown.arena === "grove" ? "Whispy" : i === 1 ? "Dedede" : "Meta Knight";
    const owner = i ? name + "’s " : "Your ";
    const bonus = player.score - old.score - (sweet?.points ?? 0);
    // Boss attacks resolve on the hero's turn. Both guards score on
    // Royal Launch, and the same pick can also finish a rival's sweet.
    if (special && i && bonus > 0) {
      specialDamage += bonus;
    } else if (bonus > 0 && player.uid === actor.uid) {
      const helper = token?.kind === "helper" ? token.helper : before.helperEffect.turnBonusHelper;
      if (placed && placed.playerUid !== player.uid) {
        const seat = before.players.findIndex(p => p.uid === placed.playerUid);
        const target = before.players[seat];
        const card = target?.activeRecipes.find(c => c.instanceId === placed.recipeId);
        const finished = target && game.players[seat].completedRecipes.length > target.completedRecipes.length;
        hits.push({ source: owner + "gift" + (card && !finished ? " on " + card.name : ""), damage: bonus });
      } else if (helper === "dedede" || helper === "meta") {
        hits.push({ source: owner + (helper === "dedede" ? "Dedede" : "Meta Knight") + " bonus", damage: bonus });
      }
    }
    if (sweet) hits.push({ source: owner + (sweet.name || "sweet"), damage: sweet.points });
  });
  if (special && specialDamage) incoming.unshift({ source: special, damage: specialDamage });
  const detail = [describe(incoming, true), describe(outgoing, false)].filter(Boolean).join(" ");
  return { detail, token, placed };
}
