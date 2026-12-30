import { marketGrid } from "./marketGrid";
import { formatCount } from "./formatCount";
import { INGREDIENTS } from "./data";
import { openIngredientTypes, openPlacementTargets } from "./placements";
import { hashText, nextSeed } from "./random";
import { isVoidDuel, voidBattle } from "./voidBattle";
import type { GameSnapshot, IngredientToken, Token } from "./types";

export type SpellKind = "thorns" | "vortex" | "beam";
export type Spell = {
  kind: SpellKind;
  targets: string[];
  ingredient?: IngredientToken["type"];
  power: number;
  avoided?: string;
  picks?: string[];
  // The original row/column membership survives market compaction and saves.
  grid?: string[];
  pivot?: string;
  sealed?: Token[];
  result?: "blocked" | "hit" | "stolen";
};

export type VoidMagic = {
  round: number;
  bag: SpellKind[];
  spell?: Spell;
};

export const spellName = { thorns: "Crown thorns", vortex: "Black hole", beam: "Rift beam" };

export function spellHint(spell: Spell) {
  if (spell.grid) {
    if (spell.kind === "vortex") return spell.sealed?.length
      ? `${formatCount(spell.sealed.length, "chip")} out of reach until your turn ends`
      : "First pick closes its row and column. Bright rings stay open";
    const count = exposedPicks(spell);
    if (spell.kind === "beam") return count
      ? "Fourth pick pending if cooking continues. Return all beam chips to cancel"
      : "Avoid these chips or Magolor gets a fourth pick";
    return count ? `Magolor +${count*spell.power} so far · +${spell.power} per thorn`
      : `Each thorn you take scores ${spell.power} points for Magolor`;
  }
  if (spell.result === "hit") return `You took ${spell.power} damage`;
  if (spell.result === "stolen") return "Magolor stole " + (spell.ingredient ? INGREDIENTS[spell.ingredient].label : "the marked ingredient");
  if (spell.result) return { thorns: "Thorns dodged", vortex: "Ingredient rescued", beam: "Beam blocked" }[spell.kind];
  if (spell.kind === "vortex") return "Take the marked chip first or he steals it";
  if (spell.kind === "beam") return `Take a marked chip first to block ${spell.power} damage. He still gets four picks`;
  return `Avoid spikes for ${spell.avoided ? "1 more pick" : "2 picks"} or take ${spell.power} damage`;
}

// The attack bag and its targets belong to the save, not to a view or a timer.
// Its own random stream never changes the next ingredient, helper or recipe.
export function castVoidSpell(game: GameSnapshot, capacity: number) {
  const magic = game.campaign?.voidMagic;
  if (!magic || game.currentPlayerIndex !== 0 || game.phase !== "making") return;
  const battle = voidBattle(game);
  if (!battle || battle.result) return;
  const previous = magic.spell?.kind;
  let seed = hashText(`void/${game.initialSeed}/${++magic.round}`);
  function pick<T>(items: T[]) {
    seed = nextSeed(seed);
    return items[Math.floor(seed / 0x100000000 * items.length)];
  }
  const open = openIngredientTypes(game);
  const space = capacity - battle.hero.reserve.length;
  const legal = game.market.filter(t => space > 0 || t.kind === "helper" || t.type === "wild" || open.has(t.type));
  const ingredients = legal.filter((t): t is IngredientToken => t.kind === "ingredient");
  const useful = ingredients.filter(t => t.type === "wild" || open.has(t.type));
  const grid = marketGrid(game);
  const rows = [0, 3, 6].map(i => game.market.filter(t => grid.slice(i, i + 3).includes(t.id))).filter(row => row.some(t => legal.includes(t)));
  if (battle.party) {
    // Each three-turn bag opens with a choice of space, then rotates through
    // the other pressures. No forecast of the planner's next move is used.

    if (!magic.bag.length) {
      const pair:SpellKind[] = pick([true,false]) ? ["beam","thorns"] : ["thorns","beam"];
      magic.bag = ["vortex", ...pair];
    }
    const kind = magic.bag.shift()!;
    const targets:string[] = [];
    if (kind === "beam" && rows.length) targets.push(...pick(rows).map(t=>t.id));
    if (kind === "thorns") {
      // Leave at least two legal alternatives. One thorn guards a useful
      // ingredient or helper when available, the rest are spread at random.
      const pool = legal.slice();
      const n = Math.min(battle.awake ? 4 : 3, pool.length - 2);
      for (let i = 0; i < n; ++i) {
        const premium = pool.filter(t=>t.kind==="helper" || useful.includes(t));
        const token = pick(i === 0 && premium.length ? premium : pool);
        targets.push(token.id);
        pool.splice(pool.indexOf(token),1);
      }
    }
    magic.spell = { kind, grid, targets, power:2 };
    return;
  }
  const available: SpellKind[] = [];
  if (rows.length) available.push("beam");
  if (ingredients.length && battle.boss.reserve.length < capacity) available.push("vortex");
  // Even with a full table, leave at least two reachable safe picks.
  const enraged = battle.awake;
  const spikes = Math.min(enraged ? 3 : 2, legal.length - 2);
  const slots = openPlacementTargets(game).map(t => t.slot.type);
  // Protect a playable pair when storage is tight. Two copies of the
  // same ingredient can't both occupy the same last open slot.
  const escapes = space >= 2 ? [] : legal.flatMap((a, i) => legal.slice(i+1).flatMap(b => {
    const valid = a.kind === "helper" || b.kind === "helper" || (space === 1
      ? useful.includes(a) || useful.includes(b)
      : slots.some((s, j) => (s === a.type || a.type === "wild")
        && slots.some((t, k) => k !== j && (t === b.type || b.type === "wild"))));
    return valid ? [[a.id, b.id]] : [];
  }));
  if (spikes >= 2 && (space >= 2 || escapes.length)) available.push("thorns");
  if (!available.length) {
    delete magic.spell;
    return;
  }
  const options = available.filter(kind => kind !== previous || available.length === 1);
  if (!magic.bag.some(kind => options.includes(kind))) magic.bag = available;
  const kind = pick(magic.bag.filter(k => options.includes(k)));
  magic.bag = magic.bag.filter(k => k !== kind);
  const power = enraged ? 3 : 2;
  if (kind === "vortex") {
    const prize = pick(useful.length ? useful : ingredients);
    magic.spell = { kind, power: 0, targets: [prize.id], ingredient: prize.type };
  } else if (kind === "beam") {
    magic.spell = { kind, power, targets: pick(rows).map(t => t.id) };
  } else {
    const targets: string[] = [];
    const safe = escapes.length ? pick(escapes) : [];
    for (let i = 0; i < spikes; ++i) {
      const pool = legal.filter(t => !targets.includes(t.id) && !safe.includes(t.id));
      // Put a real choice in the player's way, even on an otherwise poor board.
      const prize = pool.filter(t => t.kind === "helper" || (t.kind === "ingredient" && useful.includes(t)));
      targets.push(pick(i === 0 && prize.length ? prize : pool).id);
    }
    magic.spell = { kind, power, targets };
  }
}

// Resolve once, after a successful pick (including direct placement/exchange).
// Hover, returning a token and saving mid-turn can never replay a hit or theft.
export function resolveVoidPick(game: GameSnapshot, id: string, capacity: number, refund = false) {
  const spell = game.campaign?.voidMagic?.spell;
  if (!spell || !isVoidDuel(game) || game.currentPlayerIndex !== 0 || game.phase !== "making"
    || spell.result === "stolen" || spell.result === "hit") return;
  const picks = spell.picks ??= [];
  if (spell.grid) {
    const index = picks.indexOf(id);
    if (refund && index < 0) return;
    // A return after a later placement must not rotate the closed cross
    // around an ingredient already spent. Undo all picks to start fresh.
    if (spell.kind === "vortex") spell.pivot ??= picks[0] ?? id;
    if (refund) picks.splice(index,1);
    else if (index < 0) picks.push(id);
    if (spell.kind === "vortex" && (refund || picks.length === 1)) {
      if (!picks.length) delete spell.pivot;
      foldMarket(game,spell);
      return picks.length ? spell : undefined;
    }
    return;
  }
  if (refund) {
    // Re-evaluate successful counters against the remaining pick order. A
    // free take/return pair can't disarm a trap or buy a bonus pick.
    const index = picks.indexOf(id);
    if (index < 0) return;
    picks.splice(index, 1);
    delete spell.result;
    delete spell.avoided;
    for (const pick of picks) {
      const resolved = checkPick(game, spell, pick, capacity);
      if (resolved) return resolved.result === "blocked" ? undefined : resolved;
    }
    return;
  }
  picks.push(id);
  if (!spell.result) return checkPick(game, spell, id, capacity);
}

function exposedPicks(spell:Spell) {
  return spell.picks?.filter(id=>spell.targets.includes(id)).length ?? 0;
}

export function pendingThorns(game: GameSnapshot) {
  const spell = game.campaign?.voidMagic?.spell;
  return game.phase === "making" && game.currentPlayerIndex === 0 && spell?.grid && spell.kind === "thorns"
    ? exposedPicks(spell) * spell.power : 0;
}

function unfoldMarket(game:GameSnapshot, spell:Spell) {
  const grid = spell.grid!;
  if (spell.sealed) game.market.push(...spell.sealed);
  delete spell.sealed;
  game.market.sort((a,b)=>grid.indexOf(a.id)-grid.indexOf(b.id));
}

// The preview and the committed fold use the very same original grid.
export function inBlackHole(grid:string[],pivot:string,id:string) {
  const center=grid.indexOf(pivot), i=grid.indexOf(id);
  return center>=0 && i>=0 && id!==pivot && (Math.floor(i/3)===Math.floor(center/3) || i%3===center%3);
}

function foldMarket(game:GameSnapshot, spell:Spell) {
  const grid = spell.grid!;
  unfoldMarket(game,spell);
  const pivot=spell.pivot;
  if (pivot) {
    // If a player returns the pivot after spending another pick, the
    // original pivot also stays out of reach until the turn unwinds.
    spell.sealed = game.market.filter(t=>t.id===pivot || inBlackHole(grid,pivot,t.id));
    game.market = game.market.filter(t=>!spell.sealed!.includes(t));
  }
  if (game.usedHelpers.some(t=>t.helper==="kirby")) game.drawAllowance = game.drawActionsTaken + game.market.length;
}

// Only committed picks count. A return, even out of order, can neither
// duplicate a sealed chip nor bank the points from a provisional pick.
export function finishVoidSpell(game:GameSnapshot) {
  const spell = game.campaign?.voidMagic?.spell;
  if (game.currentPlayerIndex || !spell?.grid) return;
  if (spell.kind === "vortex") unfoldMarket(game,spell);
  const n = exposedPicks(spell);
  if (spell.kind === "thorns" && n) {
    game.players[1].score += n * spell.power;
    return `Magolor scored ${n*spell.power} points from thorns.`;
  }
  if (spell.kind === "beam" && n) return "Magolor earned a fourth cooking pick from Rift Beam.";
}

export function beamPicks(game:GameSnapshot) {
  const spell = game.campaign?.voidMagic?.spell;
  return game.currentPlayerIndex && spell?.grid && spell.kind==="beam" ? Math.min(1,exposedPicks(spell)) : 0;
}

function checkPick(game: GameSnapshot, spell: Spell, id: string, capacity: number) {
  const marked = spell.targets.includes(id);
  if (spell.kind === "vortex" && !marked) {
    const index = game.market.findIndex(t => t.id === spell.targets[0]);
    const ingredient = game.market[index];
    if (ingredient?.kind === "ingredient" && game.players[1].reserve.length < capacity) {
      game.market.splice(index, 1);
      game.players[1].reserve.push(ingredient);
      if (game.usedHelpers.some(t => t.helper === "kirby")) {
        game.drawAllowance = game.drawActionsTaken + game.market.length;
      }
      spell.result = "stolen";
    }
  } else if (spell.kind === "thorns" && !marked) {
    if (spell.avoided === id) return;
    if (!spell.avoided && !game.usedHelpers.some(t => t.id === id && t.helper === "kirby")) {
      spell.avoided = id;
      return;
    }
  } else if (spell.kind === "thorns" ? marked : !marked) {
    game.players[1].score += spell.power;
    spell.result = "hit";
  }
  spell.result ??= "blocked";
  return spell;
}
