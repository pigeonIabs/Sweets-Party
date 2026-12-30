import type { CrownMove } from "../game/crown";
import type { GameSnapshot } from "../game/types";
import type { Point } from "./crownArt";
import { stagePoints } from "./crownActors";

export type Spot=Point & {size:number};
export type Targets={
  board:Spot;
  hero:Spot;
  table:Spot;
  kingTable:Spot;
  actorScale:number;
  letter:Point;
  courier:Spot;
  kingScore:Spot;
  knightScore:Spot;
  health:Spot;
  mouth:Point;
  king:Point;
  knight:Point;
  launch:Point;
  hammer:Point;
  recipe?:Spot;
  apple:Spot & {side:number};
  loot?:Spot;
  market:Record<string,Spot>;
  tray:Record<string,Spot>;
  emptyTray?:Spot;
  slots:Record<string,Spot>;
};
const {min}=Math;
const center=(r:DOMRect):Spot=>({x:r.x+r.width/2,y:r.y+r.height/2,size:min(r.width,r.height)});
function rect(el:Element|null|undefined) {
  const box=el?.getBoundingClientRect();
  if (box && box.width>0 && box.height>0)return box;
}
function spots(nodes:NodeListOf<HTMLElement>,key:string) {
  const map:Record<string,Spot>={};
  nodes.forEach(el=>{
    const id=el.dataset[key],box=rect(el);
    if(id && box)map[id]=center(box);
  });
  return map;
}

// Keep the outgoing layout until the resolving action has been painted.
// A market pick compacts the remaining eight targets synchronously, and
// placing the last ingredient replaces the recipe element in the same commit.
export function locate(game:GameSnapshot,move:CrownMove,prior?:Targets):Targets|undefined {
  const field=document.querySelector(".cottage-app[data-crown]");
  const board=rect(field?.querySelector(".adaptive-table .ct .c1c"));
  const hero=rect(field?.querySelector(".adaptive-table .cu .ch"));
  const actors=field?.querySelector<HTMLCanvasElement>(".crown-actors");
  const canvas=rect(actors);
  const bar=move.party ? rect(field?.querySelector(".cu .player-board-score")) ?? hero
    : rect(field?.querySelector(".crown-health[data-seat='0'] .crown-meter"));
  if(!field||!board||!hero||!canvas||!actors||!bar)return;
  const z=canvas.height/actors.height;
  const bounds=new DOMRect(canvas.x,canvas.bottom-174*z,canvas.width,174*z);
  const points=stagePoints(actors.width,174);
  const scale=({x,y}:Point)=>({x:bounds.x+x*bounds.width/actors.width,y:bounds.y+y*z});
  const self=game.players[0];
  const market=spots(field.querySelectorAll(".ct [data-learning-token-id]"),"learningTokenId");
  const tray=spots(field.querySelectorAll(".cu .classic-table-slot[data-learning-token-id]"),"learningTokenId");
  const empty=rect(field.querySelector(".cu .classic-table-slot.is-empty"));
  const slots:Record<string,Spot>={};
  const table=rect(field.querySelector(".cu .c5"))??hero;
  const kingTable=rect(field.querySelector(".adaptive-opponent-0 .c5"))??board;
  const kingScore=rect(field.querySelector(".adaptive-opponent-0 .player-board-score"))??kingTable;
  const knightScore=rect(field.querySelector(".adaptive-opponent-1 .player-board-score"))??kingTable;
  const courier=rect(field.querySelector('.boss-invites [data-invite-seat="1"]>span'))??kingScore;
  let recipe:Spot|undefined;
  for(const el of field.querySelectorAll<HTMLElement>(".cu .recipe-sheet")) {
    const card=self.activeRecipes.find(r=>r.instanceId===el.dataset.recipeInstanceId);
    const r=rect(el);
    if(!r||!card)continue;
    if(move.recipe===card.instanceId)recipe=center(r);
    for(const button of el.querySelectorAll<HTMLElement>(".c3[data-crown-type]")) {
      const p=rect(button);
      if(!p)continue;
      for(const slot of card.slots)if(slot.type===button.dataset.crownType)slots[slot.slotId]=center(p);
    }
  }
  // Classic stores the actual chips in two rows above the card. Follow
  // that hole, including its swap transform, instead of the printed icon.
  const raid=move.kind==="raid";
  const marker=field.querySelector<HTMLElement>(raid?".cu [data-raid-target]":".cu [data-apple-target]");
  const hole=marker && move.slot && (raid ? marker.dataset.raidTarget : marker.dataset.appleTarget)===move.slot
    ? rect(marker) : undefined;
  const target=hole && center(hole);
  if(target && move.slot) slots[move.slot]=target;
  const loot=move.recipe ? (move.slot?slots[move.slot]:undefined) : move.type?tray[move.marks[0]]:market[move.marks[0]];
  const size=target ? target.size/40 : 0;
  const apple=!raid && target ? {
    x:target.x,y:target.y-target.size*(marker?.dataset.appleStacked ? 1.54 : .5)-38*size,
    size,side:target.x<bounds.x+bounds.width/2 ? -1 : 1,
  } : prior?.apple ?? {x:0,y:0,size:0,side:1};
  return {
    board:center(board),hero:center(hero),table:center(table),kingTable:center(kingTable),health:center(bar),
    actorScale:z*points.z,letter:scale(points.letter),
    courier:center(courier),kingScore:center(kingScore),knightScore:center(knightScore),
    mouth:scale(points.mouth),king:scale(points.king),knight:scale(points.knight),launch:scale(points.launch),hammer:scale(points.hammer),
    recipe,apple,market,tray,slots,loot,emptyTray:empty && center(empty),
  };
}
