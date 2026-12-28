import type { RoomState } from "../../../../web/src/game/types.js";
const decks = ["bag","recipeDeck","setupReturnedRecipes","guestDeck"] as const;
function freezeValue(value:unknown):void {
  if(!value || typeof value!=="object" || Object.isFrozen(value))return;
  for(const child of Object.values(value))freezeValue(child);
  Object.freeze(value);
}
/** Only internally sampled hidden entries are shared. Mutable board state,
 * session data and each root's deck arrays retain independent ownership. */
export function freezeSampledDecks(world:RoomState):void {
  if(!world.game)return;
  for(const key of decks)for(const entry of world.game[key])freezeValue(entry);
}
export function cloneSearchWorld(world:RoomState):RoomState {
  if(!world.game)return structuredClone(world);
  const game=world.game;
  const room:RoomState=structuredClone({...world,game:{...game,bag:[],recipeDeck:[],setupReturnedRecipes:[],guestDeck:[]}});
  room.game!.bag=game.bag.slice();room.game!.recipeDeck=game.recipeDeck.slice();
  room.game!.setupReturnedRecipes=game.setupReturnedRecipes.slice();room.game!.guestDeck=game.guestDeck.slice();
  return room;
}
