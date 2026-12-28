import { armPartyMove, partyTell, resolvePartyChallenge, type Castle } from "./partyMoves";
import { INGREDIENTS } from "./data";
import { bossPartyResult, isBossParty } from "./bossParty";
import { entryHp, groveHealth, RUSH_HP, summitHealth } from "./battleHealth";
export { groveHealth, summitHealth } from "./battleHealth";
import { openIngredientTypes } from "./placements";
import { hashText, nextSeed } from "./random";
import type { GameAction, GameSnapshot, IngredientToken, IngredientType, RecipeCard, Token } from "./types";

// Boss health, target and windups travel in the authoritative snapshot. No wall
// clock influences a pick. A suspended game can be restored halfway through a tell.
export type CrownArena = "grove" | "summit";
export type CrownSeat = 1 | 2;
export type CrownAttack = "apple" | "roots" | "gust" | "raid" | "hammer" | "slash" | "tornado" | "launch";
export type CrownHit = {
  outcome: "hit" | "safe" | "cancel";
  message: string;
  chips?: { id: string; type: IngredientType; slot?: string }[];
};
export type CrownMove = {
  castle?: Castle;
  kind: CrownAttack;
  caster: CrownSeat;
  due: number;
  // A recipe instance survives manual rearrangement, but never a fresh deal.
  recipe?: string;
  slot?: string;
  type?: IngredientType;
  marks: string[];
  startScore: number;
  startKnight: number;
  party?: {
    completed: number;
    hearts: number;
    red: boolean;
    parried?: boolean;
    extraPicks?: number;
  };
  result?: CrownHit;
};
export type CrownFight = {
  arena: CrownArena;
  round: number;
  focus: CrownSeat;
  // Damage to the king and knight is kept separately. The hero takes the
  // sum of their actual points. Retiring a seat never deletes its score.
  damage: [number,number,number];
  move?: CrownMove;
  buried?: Token[];
  invitations?: number;
  charge?: number;
};

export function maxLife(arena: CrownArena) {
  return arena === "grove" ? groveHealth : summitHealth;
}
export function startCrownFight(arena: CrownArena): CrownFight {
  return { arena, round: 0, focus: 1, damage: [0,0,0] };
}
export function freed(fight: CrownFight, seat: number) {
  return seat > 0 && fight.damage[seat] >= maxLife(fight.arena)[seat];
}
export function crownBattle(game: GameSnapshot | undefined | null) {
  const fight = game?.campaign?.crown;
  if (!fight || !game) return null;
  const base = maxLife(fight.arena);
  const rush = game.campaign?.rush;
  const max = rush ? [RUSH_HP, base[1], base[2]] as const : base;
  const start = rush ? entryHp(rush) : max[0];
  const taken = game.players.slice(1).reduce((total, p) => total+p.score, 0);
  const hp = [Math.max(0,start-taken), Math.max(0,max[1]-fight.damage[1]), Math.max(0,max[2]-fight.damage[2])];
  const left = hp[1] + hp[2];
  const total = max[1]+max[2];
  const party = isBossParty(game);
  const result = party ? bossPartyResult(game) : hp[0] && left ? null : !left ? (hp[0] ? "win" : "draw") : "loss";
  const linksAtStart=game.campaign?.brokenLinks ?? (fight.arena==="grove"?0:1);
  const linksOnWin=linksAtStart | (fight.arena==="grove"?1:2);
  return { fight, max, hp, total, dealt: total-left, taken, result, players: game.players, linksAtStart, linksOnWin, rush, party,
    defending: game.phase==="making" && game.currentPlayerIndex===0, picks: game.drawActionsTaken } as const;
}
export type CrownBattle = NonNullable<ReturnType<typeof crownBattle>>;

export const attackPick = { apple:3, roots:1, gust:2, raid:2, hammer:2, slash:2, tornado:1, launch:3 } as const;
export const attackNames: Record<CrownAttack,string> = {
  apple: "Apple drop", roots: "Root snare", gust: "Air puff", raid: "Waddle Dee raid",
  hammer: "Hammer slam", slash: "Crescent shot", tornado: "Mach tornado", launch: "Royal launch",
};
export function moveName(move: CrownMove) {
  if(move.castle && move.kind==="hammer") return "Hammer feast";
  return move.party && move.kind === "raid" ? "Waddle Dee courier" : attackNames[move.kind];
}

// The guide and the live tell use the same deadlines. A gift is recorded
// at placement (including a stored chip), never when a chip is highlighted.
export function partyWarning(move:CrownMove) {
  if (move.result) return move.result.message;
  const tell=partyTell(move);
  if(tell) return tell;
  if (move.party?.parried) return move.kind === "hammer" ? "Hammer disarmed" : "Crescent parried";
  switch (move.kind) {
    case "apple":
    case "roots":
    case "gust": return warning(move);
    case "raid": return "Finish a sweet or the Dees invite another guest for Dedede";
    case "hammer": return (move.party?.red ? "Fill a red slot for Dedede" : "Give Dedede an ingredient") + " or he forges a Universal Drop";
    case "slash": return "Give Meta Knight an ingredient by pick two or lose a pick";
    case "tornado": return "Meta Knight copies the first sweet you finish, up to 4 points";
    case "launch": return "Form a heart or both rivals get an extra pick";
  }
}

export function noteBossGift(game:GameSnapshot, seat:number, red:boolean) {
  const move = game.campaign?.crown?.move;
  if (game.currentPlayerIndex || !move?.party || move.castle || move.result) return;
  if ((move.kind === "slash" && seat === 2) ||
      (move.kind === "hammer" && seat === 1 && (!move.party.red || red))) move.party.parried = true;
}
export function warning(move: CrownMove) {
  if (move.result) return move.result.message;
  switch (move.kind) {
    case "apple": return "The apple knocks off the ingredient in the marked spot";
    case "roots": return "Grab a marked chip before the roots pull them under";
    case "gust": return "Empty your tray or a chip blows away";
    case "raid": return move.recipe ? "Finish the marked sweet before a Dee steals a chip"
      : move.type ? "Use the marked " + INGREDIENTS[move.type].label + " before a Dee steals it"
      : "Take the marked chip before a Dee steals it";
    case "hammer": return "Take a marked chip or Dedede forges a wild";
    case "slash": return "Hit Meta Knight or lose your next pick";
    case "tornado": return "Place your first pick or lose the chips on your tray";
    case "launch": return "Deal 3 damage this turn or take 3";
  }
}

function nextAttack(fight: CrownFight): CrownAttack {
  const n = fight.round-1;
  if (fight.arena === "grove") return (["apple","gust","roots"] as const)[n%3];
  if (freed(fight,1)) return fight.move?.kind === "slash" ? "tornado" : "slash";
  if (freed(fight,2)) return fight.move?.kind === "raid" ? "hammer" : "raid";
  // Give each rival a solo windup before the first team move.
  return (["raid","slash","launch","hammer","tornado","launch"] as const)[n%6];
}
const occupied = (card: RecipeCard) => card.slots.filter(s => s.filled);
const ingredient = (t: Token): t is IngredientToken => t.kind==="ingredient";

// Both the board highlight and the impact rule track the original chips
// by ID. One missing chip protects the whole pair, including before pick 2.
export function hammerDeflected(game:GameSnapshot, move:CrownMove) {
  if (move.party) return move.kind === "hammer" && !!move.party.parried;
  return move.kind==="hammer" && (!move.marks.length ||
    move.marks.some(id=>!game.market.some(chip=>chip.id===id)));
}
export function marketThreat(game:GameSnapshot) {
  const move=game.campaign?.crown?.move;
  if (game.currentPlayerIndex || !move || move.result || move.recipe || (move.type && !move.castle) ||
      !move.marks.length || hammerDeflected(game,move)) return;
  return move;
}

function roll(game: GameSnapshot, label: string) {
  return nextSeed(hashText([game.initialSeed, game.campaign!.crown!.round, label].join("/"))) / 4294967296;
}
function choose<T>(game: GameSnapshot, values: T[], label: string) {
  return values[Math.floor(roll(game, label)*values.length)];
}
// Aim at the top of a stack, or the first hole in an empty column.
// Save that exact slot now so adding a chip cannot redirect the fall.
function targetApple(game:GameSnapshot,move:CrownMove) {
  const cards=game.players[0].activeRecipes;
  const started=cards.filter(card=>occupied(card).length);
  const card=cards.find(c=>c.instanceId===move.recipe) ?? choose(game,started.length ? started : cards,"bough");
  if(!card)return;
  const filled=occupied(card);
  const targets=filled.length
    ? filled.filter((s,i)=>!filled.slice(i+1).some(t=>t.type===s.type))
    : card.slots.filter((s,i,all)=>all.findIndex(t=>t.type===s.type)===i);
  move.recipe=card.instanceId;
  move.slot=choose(game,targets,"apple")?.slotId;
}

// Upgrade a pending market apple or a pre-slot Rush save without starting
// another round, replaying a resolved attack or changing the dealt chips.
export function restoreApple(game:GameSnapshot) {
  const fight=game.campaign?.crown;
  const move=fight?.move;
  if(fight?.arena!=="grove" || !move || move.result || move.slot || game.phase!=="making" || game.currentPlayerIndex)return;
  if(move.kind!=="apple" && !("orchard" in move))return;
  if(move.recipe && !game.players[0].activeRecipes.some(c=>c.instanceId===move.recipe))return;
  if("orchard" in move)delete move.orchard;
  move.kind="apple";
  move.due=attackPick.apple;
  targetApple(game,move);
}
export function armCrownMove(game: GameSnapshot, capacity = 3) {
  const fight = game.campaign?.crown;
  if (!fight || game.currentPlayerIndex !== 0 || game.phase !== "making") return;
  const hero = game.players[0];
  fight.round++;
  if (isBossParty(game) && fight.arena==="summit") {
    armPartyMove(game,fight);
    return;
  }
  const sweets = hero.activeRecipes.filter(r => occupied(r).length > 0);
  const kind = nextAttack(fight);
  const caster = kind === "tornado" || kind === "slash" ? 2 : 1;
  const due = attackPick[kind];
  const move: CrownMove = { kind, caster, due, marks: [], startScore: hero.score, startKnight: fight.damage[2] };
  const market = game.market.filter(ingredient);
  const open = openIngredientTypes(game);
  const reachable = market.filter(t=>hero.reserve.length<capacity || t.type==="wild" || open.has(t.type));
  const wants = new Set(hero.activeRecipes.flatMap(r => r.slots.filter(s => !s.filled).map(s => s.type)));
  const desirable = market.filter(t => t.type === "wild" || wants.has(t.type));
  if (isBossParty(game)) move.party={completed:hero.completedRecipes.length,hearts:hero.hearts,red:false};
  if (kind === "apple") targetApple(game,move);
  if (kind === "raid") {
    // The marching Dee follows the chip itself. Spending it or finishing
    // the sweet before the deadline is a legitimate escape.
    if (hero.reserve.length) {
      const spendable = hero.reserve.filter(t=>t.type==="wild" || open.has(t.type));
      const chip = choose(game, spendable.length ? spendable : hero.reserve, "pantry");
      move.marks.push(chip.id);
      move.type = chip.type;
    } else if (sweets.length) {
      const sweet = choose(game, sweets, "dessert");
      const slot = choose(game, occupied(sweet), "filling");
      move.recipe = sweet.instanceId;
      move.slot = slot.slotId;
      move.marks.push(slot.filled!.tokenId);
    } else if (market.length) {
      move.marks.push(choose(game, desirable.length ? desirable : market, "prize").id);
    }
  }
  if (kind === "roots" || kind === "hammer") {
    const pool = [...market];
    const n = Math.min(market.length, kind === "roots" ? 3 : 2);
    while (move.marks.length<n) {
      const first = desirable.length ? desirable : reachable;
      const priority = first.filter(chip=>pool.includes(chip));
      const picked = choose(game,!move.marks.length && priority.length ? priority : pool,"mark"+move.marks.length);
      move.marks.push(picked.id);
      pool.splice(pool.indexOf(picked),1);
    }
  }
  fight.move = move;
}

// A refundable market pick is a provisional rescue. If the player puts
// the prize back before the turn ends, the same threat becomes live again.
// Never replay an actual theft, damage, forged drop or cleared tray.
export function refundCrownPick(game: GameSnapshot, id: string) {
  const move = game.campaign?.crown?.move;
  if (game.currentPlayerIndex) return;
  if (move?.party) {
    const fight = game.campaign!.crown!;
    if (move.kind === "slash" && move.result?.outcome==="hit" && game.drawActionsTaken<move.due) {
      game.drawAllowance++;
      if(move.castle) fight.charge=move.castle.charge;
      delete move.result;
    }
    if (move.kind === "roots") {
      if (!game.drawActionsTaken) {
        game.market.push(...(fight.buried ?? []));
        delete fight.buried;
        delete move.result;
      } else if (move.marks.includes(id)) {
        // Once another pick is committed the returned chip has no immunity.
        const index = game.market.findIndex(t=>t.id===id);
        if (index>=0) {
          const buried = fight.buried ??= [];
          buried.push(...game.market.splice(index,1));
          move.result = rootResult(buried);
        }
      }
      if (game.usedHelpers.some(t=>t.helper==="kirby")) game.drawAllowance = game.drawActionsTaken + game.market.length;
    }
    return;
  }
  if (move?.result?.outcome !== "safe" || !move.marks.includes(id)) return;
  if (move.kind==="hammer" || (move.kind==="raid" && !move.recipe && !move.type)) {
    delete move.result;
  }
}

function deal(fight:CrownFight,seat:number,amount:number) {
  const other = seat===1 ? 2 : 1;
  const hp = Math.max(0,maxLife(fight.arena)[seat]-fight.damage[seat]);
  const spill = fight.arena==="summit" && !freed(fight,other) ? Math.max(0,amount-hp) : 0;
  fight.damage[seat] += amount-spill;
  fight.damage[other] += spill;
  if (freed(fight,seat) && !freed(fight,other)) fight.focus = other;
}

// Accrue after the placement, so an ingredient that completes the other
// side's sweet delivers both hits together. Gifts always hit the recipient.
export function allocateDamage(game: GameSnapshot, action: GameAction) {
  const fight = game.campaign?.crown;
  if (!fight || game.phase !== "making") return;
  let delta = game.players[0].score - fight.damage[1] - fight.damage[2];
  // Trainer edits may decrease the hero's score. Absorb the correction
  // on the selected enemy without reviving a previously freed seat.
  if (delta < 0) {
    fight.damage[fight.focus] = Math.max(0, fight.damage[fight.focus]+delta);
    game.players[0].score = fight.damage[1]+fight.damage[2];
    return;
  }
  if (!delta) return;
  // The Meta Knight helper retroactively tops up each non-red gift
  // by one. Changing aim after that gift must not redirect the bonus.
  if (game.currentPlayerIndex===0 && action.type==="takeMarketToken" &&
      game.usedHelpers.some(t=>t.id===action.tokenId && t.helper==="meta")) {
    for (const placed of game.turnPlacements) {
      if (placed.redRequirement) continue;
      const seat = game.players.findIndex(p=>p.uid===placed.targetPlayerUid);
      if (seat<1) continue;
      deal(fight,seat,1);
      if (!--delta) return;
    }
  }
  const gift = game.currentPlayerIndex===0 && "slotId" in action
    ? game.players.findIndex(p => p.uid===action.playerUid) : 0;
  // Excess damage breaks through the link. It never erases points on a
  // lethal gift, and only the selected seat can be hit before its HP runs out.
  deal(fight, gift > 0 ? gift : fight.focus, delta);
}

function detach(game: GameSnapshot, chip: IngredientToken) {
  const player = game.players[0];
  player.reserve = player.reserve.filter(t => t.id!==chip.id);
  game.pickedThisTurnTokenIds = game.pickedThisTurnTokenIds.filter(id => id!==chip.id);
  if (game.selectedReserveTokenId===chip.id) game.selectedReserveTokenId = null;
}
function takeFromCard(card: RecipeCard, slotId: string) {
  const slot = card.slots.find(s => s.slotId===slotId);
  const chip = slot?.filled;
  if (!slot || !chip) return;
  // Never adjust a player's score here. Gifts and their red bonuses
  // were banked at placement, even when this exact slot is knocked out.
  slot.filled = null;
  return { id: chip.tokenId, type: chip.type, slot: slot.slotId };
}
function rootResult(caught:Token[]):CrownHit {
  return {outcome:"hit", message:caught.length + (caught.length===1 ? " chip underground" : " chips underground"), chips:caught.filter(ingredient)};
}
export function resolveCrownMove(game: GameSnapshot, capacity: number, closing = false) {
  const fight = game.campaign?.crown;
  const move = fight?.move;
  if (!fight || !move || move.result || game.currentPlayerIndex!==0 || game.phase!=="making") return;
  if(move.castle) return resolvePartyChallenge(game,fight,move,closing);
  // Existing saves can still have a previous campaign tell in flight.
  if (move.party && fight.arena==="summit") return resolvePartyMove(game,fight,move,capacity,closing);
  if (!move.party && (freed(fight,move.caster) || (move.kind==="launch" && freed(fight,2)))) {
    return move.result = { outcome:"cancel", message:"Soul link broken" };
  }
  if (!closing && game.drawActionsTaken<move.due) return;
  const [hero,king,knight] = game.players;
  const marked = (chip: Token) => move.marks.includes(chip.id);
  const safe = (message: string) => move.result = { outcome:"safe", message };
  const hit = (message: string, chips?: CrownHit["chips"]) => move.result = { outcome:"hit", message, chips };
  const card = hero.activeRecipes.find(r => r.instanceId===move.recipe);
  switch (move.kind) {
    case "apple": {
      if (!card) return safe("Sweet finished · The new card is safe");
      const lost = move.slot && takeFromCard(card,move.slot);
      if (!lost) return safe("The apple landed on an empty spot");
      return hit("Apple knocked off " + INGREDIENTS[lost.type].label,[lost]);
    }
    case "roots": {
      const caught = game.market.filter(marked);
      if (!caught.length || closing) return safe("The roots missed");
      fight.buried = caught;
      game.market = game.market.filter(t => !marked(t));
      if (game.usedHelpers.some(t => t.helper==="kirby")) game.drawAllowance = game.drawActionsTaken + game.market.length;
      return move.result = rootResult(caught);
    }
    case "gust": {
      if (!hero.reserve.length) return safe("Empty tray · The wind missed");
      const chip = choose(game,hero.reserve,"gust");
      detach(game,chip);
      return hit("The wind took " + INGREDIENTS[chip.type].label,[chip]);
    }
    case "raid": {
      const saved = hero.reserve.find(marked);
      if (move.type && !saved) return safe("Chip spent · The Dee missed");
      const prize = move.recipe ? (card && move.slot ? takeFromCard(card,move.slot) : undefined)
        : move.type ? saved : game.market.filter(ingredient).find(marked);
      if (!prize) return safe("Rescued before the raid");
      if (move.type) detach(game,saved!);
      if (!move.type && !move.recipe) {
        game.market = game.market.filter(t=>!marked(t));
        if (game.usedHelpers.some(t=>t.helper==="kirby")) game.drawAllowance=game.drawActionsTaken+game.market.length;
      }
      if (king.reserve.length<capacity) king.reserve.push({ kind:"ingredient", type:prize.type, id:prize.id });
      else {
        // Exchange for a less desirable chip, even if the king is full.
        king.reserve.shift();
        king.reserve.push({ kind:"ingredient", type:prize.type, id:prize.id });
      }
      return hit("A Dee stole " + INGREDIENTS[prize.type].label,[prize]);
    }
    case "hammer": {
      if (hammerDeflected(game,move)) return safe("Hammer deflected");
      if (king.reserve.length>=capacity) {
        king.score+=2;
        return hit("Shockwave · 2 damage");
      }
      const chip: IngredientToken = { id:"token-"+game.nextId++, kind:"ingredient", type:"wild" };
      king.reserve.push(chip);
      return hit("Dedede forged a Universal Drop",[chip]);
    }
    case "slash": {
      if (fight.damage[2]>move.startKnight) return safe("Sword deflected");
      if (game.drawAllowance<=game.drawActionsTaken || closing) return safe("No pick left to cut");
      game.drawAllowance--;
      return hit("Meta Knight cut away one pick");
    }
    case "tornado": {
      if (!hero.reserve.some(t=>game.pickedThisTurnTokenIds.includes(t.id))) return safe("The tornado passed over");
      const chips = [...hero.reserve];
      for (const chip of chips) detach(game,chip);
      return hit("The tornado swept your tray clean",chips);
    }
    case "launch": {
      if (hero.score-move.startScore>=3) return safe("Team attack parried");
      king.score+=1;
      knight.score+=2;
      return hit("Royal launch · 3 damage");
    }
  }
}

export function crownPicks(game: GameSnapshot) {
  const fight = game.campaign?.crown;
  if (isBossParty(game)) {
    const charge=fight?.move?.castle?.charge;
    const seat=game.currentPlayerIndex;
    return 3 + (seat && (charge===undefined || (charge & seat)) ? fight?.move?.party?.extraPicks ?? 0 : 0);
  }
  if (fight?.arena!=="summit" || !game.currentPlayerIndex) return 3;
  return freed(fight,1) || freed(fight,2) ? 3 : 2;
}

function resolvePartyMove(game:GameSnapshot, fight:CrownFight, move:CrownMove, capacity:number, closing:boolean) {
  const start = move.party!;
  const [hero, king, knight] = game.players;
  const served = hero.completedRecipes[start.completed];
  const safe = (message:string) => move.result = {outcome:"safe",message};
  const hit = (message:string, chips?:CrownHit["chips"]) => move.result = {outcome:"hit",message,chips};
  switch (move.kind) {
    case "raid":
      if (served) return safe("The Dees missed the post");
      if (!closing) return;
      fight.invitations = (fight.invitations ?? 0) + 1;
      return hit("Dedede earned another invitation");
    case "hammer": {
      if (start.parried) return safe("Hammer disarmed");
      if (!closing) return;
      if (king.reserve.length >= capacity) {
        king.score += 2;
        return hit("Forge full · Dedede +2 points");
      }
      const drop:IngredientToken = {kind:"ingredient",type:"wild",id:"token-"+game.nextId++};
      king.reserve.push(drop);
      return hit("Dedede forged a Universal Drop",[drop]);
    }
    case "slash":
      if (start.parried) return safe("Crescent parried");
      if (!closing && game.drawActionsTaken < move.due) return;
      if (closing || game.drawAllowance <= game.drawActionsTaken) return safe("No pick left to cut");
      game.drawAllowance--;
      return hit("Meta Knight cut one pick");
    case "tornado":
      if (!served) return closing ? safe("Nothing to copy") : undefined;
      knight.score += Math.min(4,served.points);
      return hit("Meta Knight copied " + Math.min(4,served.points) + " points");
    case "launch":
      if (hero.hearts > start.hearts) return safe("Heart formed · Launch stopped");
      if (!closing) return;
      start.extraPicks = 1;
      return hit("Both rivals get an extra pick");
  }
}
