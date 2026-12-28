import { hashText } from "./random";
import type {
  AiDecisionRequest,
  LegalActionCandidate,
  PublicAiGuest,
  PublicAiObservation,
  PublicAiRecipe,
  PublicAiToken,
} from "./aiProtocol";

export const AI_MAX_ENTITIES = 512;
export const AI_MAX_HISTORY = 40;
export const AI_MAX_ACTIONS = 768;
export const AI_ENTITY_FEATURES = 96;
export const AI_HISTORY_FEATURES = 32;
export const AI_ACTION_FEATURES = 48;

const INGREDIENTS = ["sugar", "herb", "berry", "fruit", "milk", "egg", "butter", "chocolate", "wild"] as const;
const HELPERS = ["kirby", "dedede", "meta", "bandana"] as const;
const COLORS = ["pink", "blue", "yellow", "brown"] as const;
const ACTION_KINDS: LegalActionCandidate["kind"][] = [
  "opening", "take", "take-place", "take-stage", "place", "store",
  "return", "stage", "unstage", "convert", "end", "pass", "guest",
];
const ACTION_SOURCES = ["market", "hand", "reserve", "open-guest", "guest-deck"] as const;

export type AiFeatureBatch = {
  entityFeatures: Float32Array;
  entityMask: Float32Array;
  historyFeatures: Float32Array;
  historyMask: Float32Array;
  actionFeatures: Float32Array;
  actionMask: Float32Array;
  actionSource: BigInt64Array;
  actionTarget: BigInt64Array;
  actionAux: BigInt64Array;
  adapterIndex: BigInt64Array;
  entityCount: number;
  historyCount: number;
  actionCount: number;
};

export function featurizeAiRequest(request: AiDecisionRequest): AiFeatureBatch {
  if (request.candidates.length > AI_MAX_ACTIONS) {
    throw new Error(`The legal action list exceeded the ${AI_MAX_ACTIONS} action model limit.`);
  }

  const encoded = encodeEntities(request.observation);
  if (encoded.features.length > AI_MAX_ENTITIES) {
    throw new Error(`The public entity list exceeded the ${AI_MAX_ENTITIES} entity model limit.`);
  }

  const entityCount = encoded.features.length;
  const entityFeatures = new Float32Array(entityCount * AI_ENTITY_FEATURES);
  const entityMask = new Float32Array(entityCount);
  encoded.features.forEach((features, index) => {
    entityFeatures.set(features, index * AI_ENTITY_FEATURES);
    entityMask[index] = 1;
  });

  const history = request.observation.publicHistory.slice(-AI_MAX_HISTORY);
  const historyCount = history.length;
  const historyFeatures = new Float32Array(historyCount * AI_HISTORY_FEATURES);
  const historyMask = new Float32Array(historyCount);
  history.forEach((event, index, events) => {
    const offset = index * AI_HISTORY_FEATURES;
    oneHot(historyFeatures, offset, hashBucket(event.title, 8), 1);
    oneHot(historyFeatures, offset, 8 + hashBucket(event.body, 16), 1);
    historyFeatures[offset + 24] = events.length <= 1 ? 1 : index / (events.length - 1);
    historyFeatures[offset + 25] = clampUnit(event.title.length / 32);
    historyFeatures[offset + 26] = clampUnit(event.body.length / 160);
    oneHot(historyFeatures, offset, 27 + hashBucket(event.id ?? `${index}`, 5), 1);
    historyMask[index] = 1;
  });

  const actionCount = request.candidates.length;
  const actionFeatures = new Float32Array(actionCount * AI_ACTION_FEATURES);
  const actionMask = new Float32Array(actionCount);
  const actionSource = new BigInt64Array(actionCount).fill(-1n);
  const actionTarget = new BigInt64Array(actionCount).fill(-1n);
  const actionAux = new BigInt64Array(actionCount).fill(-1n);
  request.candidates.forEach((candidate, index) => {
    actionFeatures.set(encodeAction(candidate, request.observation.playerCount), index * AI_ACTION_FEATURES);
    actionMask[index] = 1;
    const pointers = encodeActionPointers(candidate, request.observation, encoded.index);
    actionSource[index] = BigInt(pointers[0]);
    actionTarget[index] = BigInt(pointers[1]);
    actionAux[index] = BigInt(pointers[2]);
  });

  return {
    entityFeatures,
    entityMask,
    historyFeatures,
    historyMask,
    actionFeatures,
    actionMask,
    actionSource,
    actionTarget,
    actionAux,
    adapterIndex: new BigInt64Array([BigInt(request.adapterIndex)]),
    entityCount,
    historyCount,
    actionCount,
  };
}

type EncodedEntities = {
  features: Float32Array[];
  index: Map<string, number>;
};

function encodeEntities(observation: PublicAiObservation): EncodedEntities {
  const features: Float32Array[] = [];
  const index = new Map<string, number>();
  const append = (item: Float32Array, ...keys: string[]) => {
    const entityIndex = features.length;
    features.push(item);
    keys.forEach((key) => index.set(key, entityIndex));
  };

  const global = entity(0);
  global[12 + phaseIndex(observation.phase)] = 1;
  global[18 + (observation.gameMode === "extended" ? 1 : 0)] = 1;
  global[20] = observation.playerCount / 8;
  global[21] = clampUnit(observation.bagCount / 64);
  global[22] = clampUnit(observation.wildStock / 16);
  global[23] = clampUnit(observation.recipeDeckCount / 36);
  global[24] = clampUnit(observation.guestDeckCount / 64);
  global[25] = clampUnit(observation.drawAllowance / 8);
  global[26] = clampUnit(observation.drawActionsTaken / Math.max(1, observation.drawAllowance));
  global[27] = clampUnit(observation.partyCursor / Math.max(1, observation.partyQueueLength));
  global[28] = clampUnit(observation.conversionTokenIds.length / 3);
  global[29] = clampUnit(observation.usedHelpers.length / 8);
  append(global, entityKey("global"));

  for (const player of [...observation.players].sort((left, right) => left.relativeSeat - right.relativeSeat)) {
    const playerEntity = entity(1);
    playerEntity[20] = player.relativeSeat / Math.max(1, observation.playerCount - 1);
    playerEntity[21] = clampSigned(player.score / 100);
    playerEntity[22] = clampUnit(player.reserve.length / 6);
    playerEntity[23] = clampUnit(player.activeRecipes.length / 4);
    playerEntity[24] = clampUnit(player.completedRecipes.length / 36);
    playerEntity[25] = clampUnit(player.guests.length / Math.max(1, player.guestQuota));
    playerEntity[26] = clampUnit(player.guestQuota / 20);
    playerEntity[27] = clampUnit(player.hearts / 20);
    playerEntity[28] = clampSigned(player.guestScore / 100);
    append(playerEntity, entityKey("player-seat", String(player.relativeSeat)));

    player.reserve.forEach((token, tokenIndex) => {
      append(
        tokenEntity(2, token, player.relativeSeat, tokenIndex),
        entityKey("token", "reserve", token.id),
        entityKey("token", "any", token.id),
      );
    });
    player.activeRecipes.forEach((recipe, recipeIndex) => {
      append(
        recipeEntity(3, recipe, player.relativeSeat, recipeIndex),
        entityKey("recipe", recipe.instanceId),
      );
      recipe.slots.forEach((slot, slotIndex) => {
        const slotEntity = entity(4);
        encodeIngredient(slotEntity, slot.type);
        slotEntity[20] = player.relativeSeat / Math.max(1, observation.playerCount - 1);
        slotEntity[21] = recipeIndex / 4;
        slotEntity[22] = slotIndex / 4;
        slotEntity[23] = slot.primary ? 1 : 0;
        slotEntity[24] = slot.filled ? 1 : 0;
        slotEntity[25] = slot.filled?.usedWild ? 1 : 0;
        if (slot.filled) encodeIngredient(slotEntity, slot.filled.type, 38);
        append(slotEntity, entityKey("slot", recipe.instanceId, slot.slotId));
      });
    });
    player.completedRecipes.forEach((recipe, recipeIndex) => {
      const completed = entity(5);
      encodeColor(completed, recipe.color);
      completed[20] = player.relativeSeat / Math.max(1, observation.playerCount - 1);
      completed[21] = clampUnit(recipe.points / 10);
      completed[22] = clampUnit(recipeIndex / 36);
      hashed(completed, 64, recipe.id, 32);
      append(completed);
    });
    player.guests.forEach((guest, guestIndex) => {
      append(
        guestEntity(6, guest, player.relativeSeat, guestIndex),
        entityKey("guest", guest.instanceId),
      );
    });
  }

  observation.market.forEach((token, tokenIndex) => {
    append(
      tokenEntity(7, token, 0, tokenIndex),
      entityKey("token", "market", token.id),
      entityKey("token", "any", token.id),
    );
  });
  observation.turnHand.forEach((token, tokenIndex) => {
    const item = tokenEntity(8, token, 0, tokenIndex);
    item[30] = observation.pickedThisTurnTokenIds.includes(token.id) ? 1 : 0;
    item[31] = observation.conversionTokenIds.includes(token.id) ? 1 : 0;
    append(
      item,
      entityKey("token", "hand", token.id),
      entityKey("token", "any", token.id),
    );
  });
  observation.openGuests.forEach((guest, guestIndex) => {
    append(
      guestEntity(9, guest, 0, guestIndex),
      entityKey("guest", guest.instanceId),
    );
  });
  observation.openingChoices.forEach((recipe, recipeIndex) => {
    append(
      recipeEntity(10, recipe, 0, recipeIndex),
      entityKey("recipe", recipe.instanceId),
    );
  });
  observation.usedHelpers.forEach((helper, helperIndex) => {
    const item = entity(11);
    encodeHelper(item, helper);
    item[21] = helperIndex / 8;
    append(item);
  });
  return { features, index };
}

function encodeActionPointers(
  candidate: LegalActionCandidate,
  observation: PublicAiObservation,
  entityIndex: ReadonlyMap<string, number>,
): [number, number, number] {
  let source = -1;
  let target = -1;
  let auxiliary = -1;

  if (candidate.kind === "opening") {
    const pointers = (candidate.openingRecipeIds ?? []).map((recipeId) =>
      entityIndex.get(entityKey("recipe", recipeId)) ?? -1
    );
    source = pointers[0] ?? -1;
    target = pointers[1] ?? -1;
    auxiliary = pointers[2] ?? -1;
    return [source, target, auxiliary];
  }

  if (candidate.kind === "guest") {
    const prefix = "guest:open:";
    if (candidate.id.startsWith(prefix)) {
      target = entityIndex.get(entityKey("guest", candidate.id.slice(prefix.length))) ?? -1;
    }
    return [source, target, auxiliary];
  }

  if (candidate.kind === "convert") {
    let tokenIds = [...observation.conversionTokenIds];
    if (observation.gameMode === "classic" && tokenIds.length === 0) {
      tokenIds = observation.players.find((player) => player.relativeSeat === 0)?.reserve.map((token) => token.id) ?? [];
    }
    const pointers = tokenIds.slice(0, 3).map((tokenId) =>
      entityIndex.get(entityKey("token", "any", tokenId)) ?? -1
    );
    source = pointers[0] ?? -1;
    target = pointers[1] ?? -1;
    auxiliary = pointers[2] ?? -1;
    return [source, target, auxiliary];
  }

  const parts = candidate.id.split(":");
  const tokenId = parts.length > 2 ? parts[2] : undefined;
  if (tokenId) {
    const sourceKind = candidate.source ?? parts[1] ?? "any";
    source = entityIndex.get(entityKey("token", sourceKind, tokenId))
      ?? entityIndex.get(entityKey("token", "any", tokenId))
      ?? -1;
  }
  if ((candidate.kind === "place" || candidate.kind === "take-place") && parts.length >= 6) {
    const recipeInstance = parts[4];
    const slotId = parts[5];
    target = entityIndex.get(entityKey("slot", recipeInstance, slotId)) ?? -1;
    auxiliary = entityIndex.get(entityKey("recipe", recipeInstance)) ?? -1;
  }
  return [source, target, auxiliary];
}

function encodeAction(candidate: LegalActionCandidate, playerCount: number): Float32Array {
  const features = new Float32Array(AI_ACTION_FEATURES);
  const kindIndex = ACTION_KINDS.indexOf(candidate.kind);
  if (kindIndex >= 0) features[kindIndex] = 1;
  const sourceIndex = candidate.source ? ACTION_SOURCES.indexOf(candidate.source) : -1;
  if (sourceIndex >= 0) features[13 + sourceIndex] = 1;
  if (candidate.tokenType) encodeIngredient(features, candidate.tokenType, 18);
  if (candidate.helper) encodeHelper(features, candidate.helper, 27);
  if (candidate.slotType) encodeIngredient(features, candidate.slotType, 31);
  features[40] = candidate.targetRelativeSeat === undefined
    ? 0
    : candidate.targetRelativeSeat / Math.max(1, playerCount - 1);
  features[41] = candidate.targetRelativeSeat === 0 ? 1 : 0;
  features[42] = clampUnit((candidate.openingRecipeIds?.length ?? 0) / 3);
  return features;
}

function tokenEntity(kind: number, token: PublicAiToken, relativeSeat: number, index: number) {
  const result = entity(kind);
  if (token.type) encodeIngredient(result, token.type);
  if (token.helper) encodeHelper(result, token.helper);
  result[20] = relativeSeat / 7;
  result[21] = index / 16;
  result[22] = token.bonusHelper === "dedede" ? 1 : 0;
  result[23] = token.bonusHelper === "meta" ? 1 : 0;
  return result;
}

function recipeEntity(kind: number, recipe: PublicAiRecipe, relativeSeat: number, index: number) {
  const result = entity(kind);
  encodeIngredient(result, recipe.primary);
  encodeColor(result, recipe.color);
  result[20] = relativeSeat / 7;
  result[21] = index / 8;
  result[22] = clampUnit(recipe.points / 10);
  result[23] = clampUnit(recipe.slots.length / 4);
  result[24] = clampUnit(recipe.slots.filter((slot) => slot.filled).length / Math.max(1, recipe.slots.length));
  hashed(result, 64, recipe.id, 32);
  return result;
}

function guestEntity(kind: number, guest: PublicAiGuest, relativeSeat: number, index: number) {
  const result = entity(kind);
  result[12 + (guest.type === "color" ? 0 : guest.type === "pair" ? 1 : 2)] = 1;
  if (guest.color) encodeColor(result, guest.color);
  guest.colors?.forEach((color, colorIndex) => encodeColor(result, color, 38 + colorIndex * 4));
  result[20] = relativeSeat / 7;
  result[21] = index / 32;
  result[22] = clampUnit(guest.points / 10);
  hashed(result, 64, guest.id, 32);
  return result;
}

function entity(kind: number) {
  const result = new Float32Array(AI_ENTITY_FEATURES);
  result[Math.max(0, Math.min(11, kind))] = 1;
  return result;
}

function encodeIngredient(target: Float32Array, ingredient: string, offset = 29) {
  const index = INGREDIENTS.indexOf(ingredient as (typeof INGREDIENTS)[number]);
  if (index >= 0 && offset + index < target.length) target[offset + index] = 1;
}

function encodeHelper(target: Float32Array, helper: string, offset = 47) {
  const index = HELPERS.indexOf(helper as (typeof HELPERS)[number]);
  if (index >= 0 && offset + index < target.length) target[offset + index] = 1;
}

function encodeColor(target: Float32Array, color: string, offset = 51) {
  const index = COLORS.indexOf(color as (typeof COLORS)[number]);
  if (index >= 0 && offset + index < target.length) target[offset + index] = 1;
}

function phaseIndex(phase: PublicAiObservation["phase"]) {
  return phase === "openingDraft" ? 0 : phase === "making" ? 1 : phase === "party" ? 2 : 3;
}

function hashed(target: Float32Array, offset: number, value: string, buckets: number) {
  oneHot(target, 0, offset + hashBucket(value, buckets), 1);
}

function hashBucket(value: string, buckets: number) {
  return hashText(value) % buckets;
}

function oneHot(target: Float32Array, base: number, index: number, value: number) {
  if (base + index >= 0 && base + index < target.length) target[base + index] = value;
}

function entityKey(...parts: string[]) {
  return parts.join("\u0000");
}

function clampUnit(value: number) {
  return Math.max(0, Math.min(1, value));
}

function clampSigned(value: number) {
  return Math.max(-1, Math.min(1, value));
}
