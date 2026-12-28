import type { CharacterTokenId, HelperType, RoomState } from "./types";

const AI_NPC_PROFILES: ReadonlyArray<{ character: CharacterTokenId; helper?: HelperType; name: string }> = [
  { character: "kirby", helper: "kirby", name: "Kirby" },
  { character: "dedede", helper: "dedede", name: "King Dedede" },
  { character: "meta", helper: "meta", name: "Meta Knight" },
  { character: "bandana", helper: "bandana", name: "Bandana Waddle Dee" },
  { character: "magolor", name: "Magolor" },
  { character: "susie", name: "Susie" },
  { character: "waddle-doo", name: "Waddle Doo" },
];

export function aiNpcProfile(
  roomCode: string,
  index: number,
  existingAi: RoomState["members"] = [],
): { character: CharacterTokenId; helper?: HelperType; name: string } {
  const rotation = [...roomCode].reduce((total, character) => total + character.charCodeAt(0), 0) % AI_NPC_PROFILES.length;
  const takenCharacters = new Set(existingAi.map((member) => member.avatarCharacter ?? member.avatarHelper));
  const takenNames = new Set(existingAi.map((member) => member.displayName.trim().toLocaleLowerCase()));
  for (let offset = 0; offset < AI_NPC_PROFILES.length; offset += 1) {
    const profile = AI_NPC_PROFILES[(rotation + index + offset) % AI_NPC_PROFILES.length];
    if (!takenCharacters.has(profile.character) && !takenNames.has(profile.name.toLocaleLowerCase())) {
      return profile;
    }
  }
  return AI_NPC_PROFILES[(rotation + index) % AI_NPC_PROFILES.length];
}
