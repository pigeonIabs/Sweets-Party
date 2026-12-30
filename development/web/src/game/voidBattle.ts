import type { GameSnapshot } from "./types";
import { bossPartyResult, isBossParty } from "./bossParty";
import { shouldEndSweetsMaking } from "./serving";
import { entryHp, RUSH_HP, RUSH_MAGOLOR_HP, VOID_HP } from "./battleHealth";
export { VOID_HP } from "./battleHealth";

export const CROWN_WOUND = 4;
export const INTACT_HP = RUSH_MAGOLOR_HP + 3*CROWN_WOUND;
export function magolorHP(brokenLinks: number) {
  return INTACT_HP - CROWN_WOUND * brokenLinks;
}
export const VOID_BOSS_NAME = "Magolor Soul";

// Keep cumulative damage for knockouts, saves and counters. Only the
// visible bar resets when the first form falls.
function magolorForm(bossHp: number) {
  const soulForm = bossHp <= VOID_HP;
  return { soulForm, formHp: soulForm ? bossHp : bossHp-VOID_HP,
    formName: soulForm ? VOID_BOSS_NAME : "Magolor" };
}

// The final door selects the encounter. A saved target can pin the balance
// for a specific run, but its absence must never send a new deal to the café.
export function isVoidDuel(game: GameSnapshot | null | undefined) {
  if (game?.campaign?.id !== "dark" || game.players[1]?.avatarCharacter === "shadow-kirby") return false;
  // Preserve historical results and guest rounds already in progress.
  return isBossParty(game) || game.phase === "openingDraft" || game.phase === "making" || !!game.campaign.voidHp;
}

export function voidBattle(game: GameSnapshot | null | undefined) {
  if (!game || !isVoidDuel(game)) return null;
  const max = game.campaign?.voidHp ?? VOID_HP;
  const [hero, boss] = game.players;
  // Score is the damage ledger, including helpers, gifts and trainer edits.
  // A gift that completes a sweet resolves both hits in the same action.
  const rush = game.campaign?.rush;
  const heroMax = rush ? RUSH_HP : game.campaign?.brokenLinks===undefined ? max : VOID_HP;
  const heroHp = Math.max(0, (rush ? entryHp(rush) : heroMax) - boss.score);
  const bossHp = Math.max(0, max - hero.score);
  const party = isBossParty(game);
  const result = party ? bossPartyResult(game) : heroHp && bossHp ? null : heroHp ? "win" : bossHp ? "loss" : "draw";
  const magic = game.campaign?.voidMagic;
  const defending = game.phase === "making" && game.currentPlayerIndex === 0;
  // A helper or a tray trade can leave several plays after the last
  // sweet. Only Beam loses its effect before the turn actually ends.
  const partyNext = party && game.phase === "making" && shouldEndSweetsMaking(game);
  const beamExpired = partyNext && defending && magic?.spell?.kind === "beam";
  const twoForms = !!rush && max===RUSH_MAGOLOR_HP;
  const form = twoForms ? magolorForm(bossHp) : { soulForm:false, formHp:bossHp, formName:VOID_BOSS_NAME };
  const awake = party ? game.recipeDeck.length <= 4 && game.phase !== "openingDraft"
    : twoForms ? form.soulForm : bossHp <= max/2;
  return { max, heroMax, hero, boss, heroHp, bossHp, result, magic, defending, rush, party, awake,
    ...form, formMax:twoForms ? VOID_HP : max, twoForms, deckEmpty:game.recipeDeck.length === 0,
    partyNext, beamExpired, picks:game.drawActionsTaken } as const;
}

export type VoidBattle = NonNullable<ReturnType<typeof voidBattle>>;
