import { INGREDIENTS } from "./data";
import { launchCounter, type LaunchCounter } from "./crownCounters";
import { hashText, nextSeed } from "./random";
import type { CrownFight, CrownMove, CrownAttack } from "./crown";
import type { GameSnapshot, IngredientType, PlayerState, RecipeCard } from "./types";

// Everything needed to replay a pick, a return or a save lives on the tell.
export type Castle = {
  charge:number;
  firstSeat?:number;
  recipes:string[];
  openParry?:boolean;
  blocked?:boolean;
  counter?:LaunchCounter;
};

function roll(game:GameSnapshot, fight:CrownFight, key:string) {
  return nextSeed(hashText([game.initialSeed,fight.round,key].join("/")))/4294967296;
}
function needs(p:PlayerState,type:IngredientType) {
  return p.activeRecipes.some(c=>c.slots.some(s=>!s.filled && (type==="wild" || type===s.type)));
}

export function armPartyMove(game:GameSnapshot, fight:CrownFight) {
  const [hero,,knight]=game.players;
  const round=fight.round-1;
  const party={completed:hero.completedRecipes.length,hearts:hero.hearts,red:false};
  const base={startScore:hero.score,startKnight:0,marks:[] as string[],party};
  // Dedede opens with Hammer Feast, then sends a courier on turn 4
  // and every ninth turn after that. Each pair still powers one launch.
  const cycle:CrownAttack[]=["hammer","slash","launch","hammer","tornado","launch"];
  const kind=round%9===3 ? "raid" : cycle[round%cycle.length];
  const knightMove=kind==="slash" || kind==="tornado";
  // Seat 1 (king) and seat 2 (knight) double as individual bits.
  const charge=round%3===0 ? 0 : fight.charge ?? 0;
  fight.charge=charge;
  const castle:Castle={charge,recipes:[]};
  if(kind==="launch" && charge)castle.counter=launchCounter(game);
  const move:CrownMove={...base,kind,caster:knightMove?2:1,due:kind==="slash"?2:3,castle};
  const pantry=[...hero.reserve,...game.market];
  if(kind==="slash") castle.openParry=!pantry.some(t=>t.kind==="ingredient" && needs(knight,t.type));
  if(kind==="hammer") {
    const target=game.market.filter(t=>t.kind==="ingredient" && (needs(hero,t.type)||needs(knight,t.type)));
    const prize=target[Math.floor(roll(game,fight,"feast")*target.length)];
    if(prize?.kind==="ingredient") {
      move.type=prize.type;
      move.marks=game.market.filter(t=>t.kind==="ingredient" && t.type===move.type).map(t=>t.id);
    } else castle.openParry=true;
  }
  fight.move=move;
}

export function noteCastlePlacement(game:GameSnapshot, seat:number, card:RecipeCard, type:IngredientType) {
  const m=game.campaign?.crown?.move, c=m?.castle;
  if(!m || !c || game.currentPlayerIndex || m.result) return;
  switch(m.kind) {
    case "raid":
      if(!seat) {
        if(c.recipes.includes(card.instanceId) || card.slots.every(s=>s.filled)) c.blocked=true;
        c.recipes.push(card.instanceId);
      }
      break;
    case "slash":
      if(c.openParry || seat===2) c.blocked=true;
      break;
    case "hammer":
      if(c.openParry || (seat!==1 && type===m.type)) c.blocked=true;
      break;
    case "tornado":
      c.firstSeat??=seat;
      if(seat!==c.firstSeat) c.blocked=true;
      break;
  }
}

export function partyTell(m:CrownMove) {
  const c=m.castle;
  if(!c) return;
  switch(m.kind) {
    case "raid": return "Catch the letter from the right, finish your sweet or fill two slots on one of yours. Miss and Dedede gets +1 invitation.";
    case "slash": return (c.openParry?"Place any ingredient":"Place on Meta Knight’s sweet")+" by pick 2 or lose a market pick";
    case "hammer": return c.openParry ? "Place any ingredient or Dedede scores 2"
      : "Deny Dedede 2 points. Use "+INGREDIENTS[m.type!].label+" on your board or Meta Knight’s";
    case "tornado": return c.firstSeat===undefined ? "Place on two different boards this turn or Meta Knight scores 2"
      : "Switch from "+["your board","Dedede","Meta Knight"][c.firstSeat]+" to another board to block +2";
    case "launch": {
      if(!c.charge)return "Both attacks blocked · Launch cancelled";
      const bonus=c.charge===3?"Both rivals get":c.charge===1?"Dedede gets":"Meta Knight gets";
      const action=c.counter==="locked"?"No sweet can be finished"
        : c.counter==="finish"?"Finish one sweet to cancel. No heart required this turn"
        : "Form a heart this turn to cancel";
      return bonus+" an extra pick. "+action+".";
    }
  }
}

export function launchForecast(fight:CrownFight) {
  const m=fight.move;
  if(!m?.castle || m.kind==="launch")return;
  const charge=fight.charge??0;
  const bonus=["No bonus","Dedede +1","Meta Knight +1","Both +1"][charge];
  if(fight.round%3!==2)return "Next launch · "+bonus;
  if(charge)return "Heart needed next turn · "+bonus;
  return m.result ? "Next launch · No bonus" : "Miss this and you’ll need a heart next turn";
}

export function resolvePartyChallenge(game:GameSnapshot,fight:CrownFight,m:CrownMove,closing:boolean) {
  const [hero,king,knight]=game.players;
  const safe=(message:string)=>m.result={outcome:"safe" as const,message};
  const hit=(message:string)=>m.result={outcome:"hit" as const,message};
  const c=m.castle!;
  if(m.kind==="launch") {
    if(!c.charge) return safe("Both attacks blocked · Launch cancelled");
    if(hero.hearts>m.party!.hearts) return safe("Heart formed · Launch cancelled");
    if(c.counter==="finish" && hero.completedRecipes.length>m.party!.completed)
      return safe("Sweet finished · Launch cancelled");
    if(!closing) return;
    if(!game.recipeDeck.length && game.players.some(p=>!p.activeRecipes.length))
      return safe("Party starting · No extra picks");
    m.party!.extraPicks=1;
    return hit(c.charge===3?"Both rivals get one extra pick":(c.charge===1?"Dedede":"Meta Knight")+" gets one extra pick");
  }
  if(c.blocked) {
    const name=m.kind==="raid" ? "Courier stopped · No extra invitation" : m.kind==="hammer" ? "Feast spoiled"
      : m.kind==="slash" ? "Crescent parried" : "Tornado dodged";
    return safe(name);
  }
  if(m.kind==="slash") {
    if(!closing && game.drawActionsTaken<m.due) return;
    if(closing || game.drawAllowance<=game.drawActionsTaken) return safe("No pick left to cut");
    game.drawAllowance--;
  } else if(!closing) return;
  fight.charge=c.charge | m.caster;
  switch(m.kind) {
    case "raid":
      fight.invitations=(fight.invitations??0)+1;
      return hit("Courier escaped · Dedede +1 invitation");
    case "hammer":
      king.score+=2;
      return hit("Dedede’s feast · +2");
    case "slash": return hit("Meta Knight cut 1 market pick");
    case "tornado":
      knight.score+=2;
      return hit("Mach Tornado · Meta Knight +2");
  }
}
