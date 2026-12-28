import { entryHp, RUSH_HP, RUSH_MAGOLOR_HP, VOID_HP, type RushState } from "./battleHealth";
import { crownBattle } from "./crown";
import { characterTokenLabel, firstAvailableBoardColor } from "./customization";
import {
  createLobbyRoom, isCheatAction, restoreSavedRoom, SOLO_ROOM_SETTINGS,
  startGameInRoom, submitSoloAction, type PlayerProfileUpdate,
} from "./logic";
import { parseSnapshot } from "./snapshotJson";
import { stageById, type StageId } from "./stages";
import type { GameAction, GameSnapshot, RoomState } from "./types";
import { voidBattle } from "./voidBattle";

export const RUSH_KEY = "ksp-boss-rush-v1";
export const RUSH_ROUTE = ["keep", "peak", "dark"] as const satisfies readonly StageId[];
export interface RushSlot {
  room: RoomState;
  best: number;
  newBest?: boolean;
}

// Every stop is a real campaign deal. The same score ledger drives the AI,
// the health bars, KOs and the HP carried through the next door.
export function rushStatus(game: GameSnapshot) {
  const rush = game.campaign?.rush;
  if (!rush) throw new Error("This table isn't a Boss Rush.");
  const index = rush.clears.length;
  const crown = crownBattle(game);
  const duel = voidBattle(game);
  if (!crown && !duel) throw new Error("Missing boss encounter.");
  const hp = crown ? crown.hp[0] : duel!.heroHp;
  const rivals = crown ? crown.hp.slice(1, game.players.length) : [duel!.bossHp];
  const outcome = crown ? crown.result : duel!.result;
  const finished = game.phase === "finished";
  const won = finished && outcome === "win";
  const cleared = index + Number(won);
  const complete = cleared === RUSH_ROUTE.length;
  const between = won && !complete;
  return { rush, index, hp, rivals, outcome, cleared, complete, between, soulForm:duel?.soulForm ?? false,
    canResume: !finished || between, lost: entryHp(rush) - hp };
}

function deal(profile: PlayerProfileUpdate, rush: RushState, seed: number, now: number) {
  const stage = stageById(RUSH_ROUTE[rush.clears.length])!;
  const lobby = createLobbyRoom("RUSH-" + stage.id + "-" + seed, "rush-hero",
    profile.displayName?.trim() || "Player", now, SOLO_ROOM_SETTINGS, stage.gameMode, profile);
  stage.rivals.forEach((character, i) => {
    lobby.members.push({
      uid: "rush-" + character, controller: "ai", aiDifficulty: stage.difficulty,
      displayName: characterTokenLabel(character), avatarCharacter: character,
      boardColor: firstAvailableBoardColor(i + 1, lobby.members.map(member => member.boardColor!)),
      isHost: false, joinedAt: now + i + 1, presence: "active",
    });
  });
  // The ordered doors break exactly 0, 1, then 3 links, independent of story progress.
  return startGameInRoom(lobby, lobby.hostUid, seed, now, stage.gameMode, stage.id, undefined, rush);
}

export function startRush(profile: PlayerProfileUpdate, seed: number, now: number, best = 0): RushSlot {
  return { room: deal(profile, { clears: [] }, seed, now), best };
}

export function advanceRush(slot: RushSlot, seed: number, now: number): RushSlot {
  const { rush, hp, between } = rushStatus(slot.room.game!);
  if (!between) throw new Error("Win this fight before moving on.");
  const hero = slot.room.members[0];
  const room = deal({
    displayName: hero.displayName, character: hero.avatarCharacter, avatarImage: hero.avatarImage,
    profileFlame: hero.profileFlame, profilePin: hero.profilePin, preferredBoard: hero.boardColor,
  }, { clears: [...rush.clears, hp], assisted: rush.assisted }, seed, now);
  return { room, best: slot.best };
}

export function playRush(slot: RushSlot, action: GameAction, now: number): RushSlot {
  if (slot.room.game?.phase === "finished") return slot;
  const room = submitSoloAction(slot.room, slot.room.hostUid, action, now);
  if (room === slot.room) return slot;
  const game = room.game!;
  if (isCheatAction(action)) game.campaign!.rush!.assisted = true;
  if (game.phase === "finished") {
    const { complete, rush, hp } = rushStatus(game);
    if (complete && !rush.assisted && hp > slot.best) return { room, best: hp, newBest: true };
  }
  return { room, best: slot.best };
}

export function restoreRush(text: string): RushSlot {
  const slot = parseSnapshot<RushSlot>(text);
  const game = slot.room?.game;
  const campaign = game?.campaign;
  const clears = campaign?.rush?.clears;
  const stage = stageById(campaign?.id);
  if (!game || !campaign || !stage || !Array.isArray(clears) || clears.length >= RUSH_ROUTE.length
    || clears.some((n, i) => !Number.isInteger(n) || n < 1 || n > (clears[i-1] ?? RUSH_HP))
    || !Number.isInteger(slot.best) || slot.best < 0 || slot.best > RUSH_HP
    || stage.id !== RUSH_ROUTE[clears.length] || campaign.partyBoss
    || campaign.crown?.arena !== stage.arena
    || (stage.id === "dark" && (!campaign.voidMagic ||
        (campaign.voidHp !== RUSH_MAGOLOR_HP && campaign.voidHp !== VOID_HP)))
    || (campaign.crown && (campaign.crown.damage.length !== 3 ||
        campaign.crown.damage.some(n => !Number.isInteger(n) || n < 0)))
    || game.players.length !== stage.totalPlayers || slot.room.members.length !== stage.totalPlayers
    || game.players.some((p, i) => !Number.isInteger(p.score) || p.score < 0 || p.uid !== slot.room.members[i].uid
        || (i ? p.controller !== "ai" || p.avatarCharacter !== stage.rivals[i-1] : p.controller !== "human"))
    || game.phase === "party" || (game.phase === "openingDraft" && !game.setupDraft)
    || game.players[0].uid !== slot.room.hostUid || slot.room.settings.mode !== "solo") {
    throw new Error("Invalid Boss Rush save.");
  }
  // Upgrade an unfinished single-bar save without reopening an old result.
  if (stage.id==="dark" && campaign.voidHp===VOID_HP && game.phase!=="finished") {
    if (voidBattle(game)?.result) throw new Error("Inconsistent Boss Rush result.");
    campaign.voidHp = RUSH_MAGOLOR_HP;
  }
  const room = restoreSavedRoom(slot.room);
  const { outcome } = rushStatus(room.game!);
  if (!!outcome !== (room.game!.phase === "finished")) throw new Error("Inconsistent Boss Rush result.");
  return { ...slot, room };
}
