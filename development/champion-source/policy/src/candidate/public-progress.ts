import type { GameSnapshot, GameAction } from "../../../../web/src/game/types.js";
import type { LegalActionCandidate } from "../../../../web/src/game/aiProtocol.js";
import type { PublicObservation } from "../../fixed/public-game.js";
import { actingSeat } from "../../fixed/public-game.js";
import type { JsonValue, PublicEvent, PublicSeat } from "../../fixed/policy-runtime.js";
type ProgressMemory={version:1;uid:string|null;keys:string[];decisions:number;exhausted:boolean};
const MAXIMUM_KEYS=128,MAXIMUM_KEY_BYTES=160000;
export function publicProgressKey(game:GameSnapshot|PublicObservation):string {
  const counts="hiddenCounts" in game?game.hiddenCounts:{recipes:game.recipeDeck.length,guests:game.guestDeck.length};
  return JSON.stringify({phase:game.phase,seat:actingSeat(game),draws:game.drawActionsTaken,
    market:game.market.map(token=>token.kind==="ingredient"?token.type:token.helper).sort(),
    hand:game.turnHand.map(token=>[token.type,token.bonusHelper]).sort(),
    conversion:game.conversionTokenIds.slice().sort(),wild:game.wildStock,
    recipes:counts.recipes,guests:counts.guests,party:game.partyCursor,
    opening:game.setupDraft?.selectedIds,helper:game.helperEffect,
    players:game.players.map(player=>({score:player.score,reserve:player.reserve.map(token=>token.type).sort(),
      active:player.activeRecipes.map(recipe=>[recipe.id,recipe.slots.map(slot=>slot.filled?.type??null)]),
      completed:player.completedRecipes.map(recipe=>recipe.id),guests:player.guests.map(guest=>guest.id)}))});
}
export function createPublicProgressMemory(identity?:PublicSeat):JsonValue {
  return {version:1,uid:identity?.uid??null,keys:[],decisions:0,exhausted:false};
}
function memoryFor(value:JsonValue,uid:string):ProgressMemory|null {
  if(!value||Array.isArray(value)||typeof value!=="object"||value.version!==1||value.uid!==uid
    ||!Array.isArray(value.keys)||!value.keys.every(key=>typeof key==="string")
    ||typeof value.decisions!=="number"||typeof value.exhausted!=="boolean")return null;
  return value as ProgressMemory;
}
export function observePublicProgressEvent(value:JsonValue,event:PublicEvent,identity?:PublicSeat):JsonValue {
  const uid=identity?.uid;if(!uid)return createPublicProgressMemory(identity);
  let memory=memoryFor(value,uid)??createPublicProgressMemory(identity) as ProgressMemory;
  const beforeOwn=event.before.phase==="making"&&event.before.players[actingSeat(event.before)]?.uid===uid;
  const afterOwn=event.after.phase==="making"&&event.after.players[actingSeat(event.after)]?.uid===uid;
  if(!afterOwn)return createPublicProgressMemory(identity);
  if(!beforeOwn)memory=createPublicProgressMemory(identity) as ProgressMemory;
  if(beforeOwn&&event.actorUid===uid)memory.decisions++;
  if(beforeOwn&&event.actorUid===uid&&(memory.keys.includes(publicProgressKey(event.after))
    ||publicProgressKey(event.before)===publicProgressKey(event.after)))memory.exhausted=true;
  for(const observation of beforeOwn?[event.before,event.after]:[event.after]){
    const key=publicProgressKey(observation);
    if(memory.keys.includes(key)||memory.exhausted)continue;
    const bytes=new TextEncoder().encode(JSON.stringify([...memory.keys,key])).byteLength;
    if(memory.keys.length>=MAXIMUM_KEYS||bytes>MAXIMUM_KEY_BYTES){memory.exhausted=true;continue;}
    memory.keys.push(key);
  }
  if(memory.decisions>=MAXIMUM_KEYS)memory.exhausted=true;
  return memory;
}
export function rememberedPublicProgress(value:JsonValue,uid:string):readonly string[]{return memoryFor(value,uid)?.keys??[];}
export function needsForcedProgress(value:JsonValue,uid:string):boolean{return memoryFor(value,uid)?.exhausted??false;}
/** At memory exhaustion commit resources, consume a draw, or finish. The only
 * retained preparation step increases the staged count toward conversion.
 * Returning a hand token still consumes its earlier draw allowance. */
export function forcePublicProgressAction(game:GameSnapshot,ordered:readonly GameAction[],legal:readonly LegalActionCandidate[]):GameAction|null{
  const selected=ordered.map(action=>legal.find(candidate=>JSON.stringify(candidate.action)===JSON.stringify(action))).filter((candidate):candidate is LegalActionCandidate=>Boolean(candidate));
  const stop=selected.find(candidate=>candidate.kind==="end"||candidate.kind==="pass");if(stop)return stop.action;
  const convert=selected.find(candidate=>candidate.kind==="convert");if(convert)return convert.action;
  const resolve=selected.find(candidate=>candidate.kind==="place"||candidate.kind==="store"||candidate.kind==="take-place"
    ||candidate.kind==="take"||candidate.kind==="take-stage"||candidate.kind==="return"&&candidate.source==="hand"
    ||candidate.kind==="unstage"&&candidate.source==="hand");
  if(resolve)return resolve.action;
  // Authoritative admission already establishes that a third staged token
  // leaves enough reserve capacity for conversion. Each step increases count.
  return selected.find(candidate=>candidate.kind==="stage")?.action??null;
}
