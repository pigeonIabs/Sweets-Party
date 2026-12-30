import { canonicalHeartColors } from "./data";
import type { GameSnapshot, IngredientType, RecipeCard } from "./types";

// Castle deals are Classic. Plan against the chips already visible when
// the warning is armed. A refill never gets to change the counter mid-turn.
function canServe(game:GameSnapshot, cards:RecipeCard[], deadline?:number) {
  const needs=cards.flatMap(r=>r.slots.filter(s=>!s.filled).map(s=>s.type));
  const hero=game.players[0];
  const helper=game.market.find(t=>t.kind==="helper")?.helper;
  const picks=deadline ?? game.drawAllowance;
  const market=game.market.flatMap(t=>t.kind==="ingredient"?[t.type]:[]);

  function cover(budget:number,drops:number) {
    const remaining=needs.slice();
    let spare=0;
    // A stored chip costs no pick. Use matching ingredients before drops.
    function use(type:IngredientType,stored=false) {
      if(type==="wild"){drops++;return;}
      const i=remaining.indexOf(type);
      if(i>=0) remaining.splice(i,1);
      else if(stored)spare++;
    }
    for(const t of hero.reserve)use(t.type,true);
    const available=Math.min(budget,market.length);
    const before=remaining.length;
    for(const type of market)if(type!=="wild" && before-remaining.length<available)use(type);
    const left=available-(before-remaining.length);
    const wild=Math.min(left,market.filter(t=>t==="wild").length);
    // An exchange consumes three regular ingredients. On a raid the
    // second pick resolves immediately, before a subsequent tray action.
    const exchanges=deadline ? 0 : Math.floor((spare+left-wild)/3);
    return remaining.length<=drops+wild+exchanges;
  }
  if(cover(picks,0))return true;
  if(!helper || picks<1)return false;
  if(helper==="bandana")return (!deadline || picks>1) && cover(picks-1,2);
  if(deadline)return false;
  return cover(helper==="kirby"?market.length:picks+2,0);
}

// A raid on a placed chip is considered only when the tray is empty.
export function canSaveRaidSweet(game:GameSnapshot,card:RecipeCard,due:number) {
  return canServe(game,[card],due);
}

export type LaunchCounter="heart"|"finish"|"locked";
export function launchCounter(game:GameSnapshot):LaunchCounter {
  const {activeRecipes,completedRecipes}=game.players[0];
  const last=completedRecipes.at(-1);
  const right=last && canonicalHeartColors(last)[1];
  let canFinish=false;
  for(const card of activeRecipes) {
    if(!canServe(game,[card]))continue;
    canFinish=true;
    const [first,second]=canonicalHeartColors(card);
    if(first===right)return "heart";
    if(activeRecipes.some(other=>other!==card && canonicalHeartColors(other)[0]===second
      && canServe(game,[card,other])))return "heart";
  }
  // Do not require a match with a face that has not been dealt yet.
  return canFinish?"finish":"locked";
}
