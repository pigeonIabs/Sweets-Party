import { forcePublicProgressAction } from "../champion-source/policy/src/candidate/public-progress";
import { legacyOwnedObservation } from "../champion-source/policy/fixed/public-game";
import { generateLegalActionCandidates } from "../web/src/game/legalActions";
import type { AiDifficulty, GameAction } from "../web/src/game/types";
import {
  DEFAULT_REGIME_WEIGHTS,
  type EvalWeights,
  type GameRegime,
  type RegimeWeightTable,
} from "./eval-model";
import {
  createTurnPlanCache,
  solveCookingAction,
  type CookingSearchOptions,
  type TurnPlanCache,
} from "./fast-turn-solver";
import { chooseOpeningDraftAction, type OpeningSearchOptions } from "./opening-solver";
import { choosePartyGuestAction, type PartySearchOptions } from "./party-solver";
import { choosePlannerAction, type PlannerRequest } from "./policy";

// Distinct, authentic strategic personas for every difficulty tier!
// Instead of injecting artificial blunders into the Grandmaster engine, each tier embodies a
// coherent player archetype with its own genuine strategic priorities, planning horizon, and Party style:
//   1. Sweet Breeze (Carefree)     : 1-step cozy casual, grabs immediate matches, skips conversions/sabotage
//   2. Mild Stroll (Finisher)      : Tunnel-visions on completing its own sweets first, avoids rival gifts
//   3. Zesty Expedition (Focused)  : Clean 2-step route-builder, avoids gifting rival finishes, matches colors
//   4. Spicy Adventure (Opportunist): Point-hungry red-slot hunter, chases immediate cooking points & helpers
//   5. Sizzling Threat (Baker)     : Heart-chain & mono-color sweet craftsman, builds big Party engines
//   6. Fiery Showdown (Planner)    : Methodical full-turn combinatorial planner with light opponent awareness
//   7. Infernal Crisis (Saboteur)  : Ruthless anti-leader tactician, denies center, assassinates heart chains
//   8. Soul Melter (Champion)      : Full Grandmaster (multi-turn bad-draw CVaR lookahead + 5-Head NNUE + Exact Party)
//   EX. Soul Melter EX (Cheating)  : Full Grandmaster + engine's +1 market pick per cooking turn

interface TierSpec {
  cooking: CookingSearchOptions;
  opening: OpeningSearchOptions;
  party: PartySearchOptions;
  regimeTable: RegimeWeightTable;
}

function scaleTable(override: Partial<EvalWeights> | ((regime: GameRegime, base: EvalWeights) => Partial<EvalWeights>)): RegimeWeightTable {
  const out = {} as RegimeWeightTable;
  for (const regime of Object.keys(DEFAULT_REGIME_WEIGHTS) as GameRegime[]) {
    const base = DEFAULT_REGIME_WEIGHTS[regime];
    const patch = typeof override === "function" ? override(regime, base) : override;
    out[regime] = { ...base, ...patch };
  }
  return out;
}

const TIER_SPECS: Record<Exclude<AiDifficulty, "soul-melter" | "soul-melter-ex">, TierSpec> = {
  // 1. Carefree: cozy 1-step casual player — grabs obvious visible matches, ignores hearts/conversions/denial
  "sweet-breeze": {
    cooking: {
      beamWidth: 1,
      maxSteps: 1,
      replyPlies: 0,
      useNnue: false,
      allowConvert: false,
      allowHeartBreak: false,
      cvarRisk: false,
    },
    opening: {
      useTurn1Sim: false,
      heartWeight: 0.05,
      colorWeight: 0.15,
      redMagnetWeight: 0.0,
      preferShort: 0.45,
      preferHighPoints: 0.80,
    },
    party: {
      greedyOnly: true,
      denialWeight: 0.0,
      blindRiskAversion: 2.0, // Cozy player prefers inviting a visible guest over risky blind draws
    },
    regimeTable: scaleTable({
      guestScale: 0.15,
      heartScale: 0.05,
      futureHeartScale: 0.0,
      heartPreserveScale: 0.0,
      readinessLinear: 0.55,
      readinessExp: 1.35,
      reserveReadiness: 0.25,
      wildOptionValue: 0.40,
      wildFlexBonus: 0.0,
      spareConvertValue: 0.0,
      replacementRecipeEquity: 0.10,
      tempoCompletionBonus: 0.0,
      colorConcentrationWeight: 0.0,
      rivalProgressScale: 0.10,
      rivalCompletePenalty: 0.20,
      ownProgressScale: 0.65,
      freeRedHelpPerExtraPlayer: 0.0,
      freeNormalHelpPerExtraPlayer: 0.0,
    }),
  },

  // 2. Finisher: tunnel-visions on completing its own two sweets cleanly, ignores hearts & conversions
  "mild-stroll": {
    cooking: {
      beamWidth: 4,
      maxSteps: 4,
      replyPlies: 0,
      useNnue: false,
      allowConvert: false,
      allowHeartBreak: false,
      cvarRisk: false,
    },
    opening: {
      useTurn1Sim: false,
      heartWeight: 0.15,
      colorWeight: 0.35,
      redMagnetWeight: 0.0,
      preferShort: 1.55, // Loves fast 2-3 ingredient sweets!
      preferHighPoints: 0.80,
    },
    party: {
      greedyOnly: true,
      denialWeight: 0.0,
      blindRiskAversion: 0.85,
    },
    regimeTable: scaleTable({
      guestScale: 0.48,
      heartScale: 0.20,
      futureHeartScale: 0.05,
      heartPreserveScale: 0.0,
      readinessLinear: 0.55,
      readinessExp: 1.75,
      reserveReadiness: 0.52,
      wildOptionValue: 1.1,
      wildFlexBonus: 0.0,
      spareConvertValue: 0.0,
      replacementRecipeEquity: 0.55,
      tempoCompletionBonus: 0.25,
      colorConcentrationWeight: 0.05,
      ownProgressScale: 1.45,
      rivalProgressScale: 0.88,
      rivalCompletePenalty: 2.6,
      freeRedHelpPerExtraPlayer: 0.0,
      freeNormalHelpPerExtraPlayer: 0.0,
    }),
  },

  // 3. Focused: clean route-builder across both recipes, notices rival completions, uses basic Party EV
  "zesty-expedition": {
    cooking: {
      beamWidth: 5,
      maxSteps: 5,
      replyPlies: 0,
      useNnue: false,
      allowConvert: false,
      allowHeartBreak: false,
      cvarRisk: false,
    },
    opening: {
      useTurn1Sim: false,
      heartWeight: 0.55,
      colorWeight: 0.72,
      redMagnetWeight: 0.25,
      preferShort: 1.15,
      preferHighPoints: 1.0,
    },
    party: {
      greedyOnly: true,
      denialWeight: 0.15,
      blindRiskAversion: 0.20,
    },
    regimeTable: scaleTable({
      guestScale: 0.75,
      heartScale: 0.62,
      futureHeartScale: 0.22,
      heartPreserveScale: 0.08,
      readinessLinear: 0.48,
      readinessExp: 2.05,
      reserveReadiness: 0.64,
      wildOptionValue: 1.65,
      wildFlexBonus: 0.15,
      spareConvertValue: 0.08,
      replacementRecipeEquity: 1.0,
      tempoCompletionBonus: 0.45,
      colorConcentrationWeight: 0.18,
      ownProgressScale: 1.12,
      rivalProgressScale: 0.90,
      rivalCompletePenalty: 2.9,
      convertBonusBias: -1.4,
      freeRedHelpPerExtraPlayer: 0.10,
      freeNormalHelpPerExtraPlayer: 0.03,
    }),
  },

  // 4. Opportunist: aggressive point-hungry hunter! Loves +3 red slots, big 6-8pt sweets, and instant cooking points
  "spicy-adventure": {
    cooking: {
      beamWidth: 7,
      maxSteps: 6,
      replyPlies: 0,
      useNnue: false,
      allowConvert: true,
      allowHeartBreak: false,
      cvarRisk: false,
    },
    opening: {
      useTurn1Sim: false,
      heartWeight: 0.35,
      colorWeight: 0.50,
      redMagnetWeight: 1.15,
      preferShort: 0.65,
      preferHighPoints: 1.55, // Hunts big 6-8pt recipes!
    },
    party: {
      greedyOnly: true,
      denialWeight: 0.24,
      blindRiskAversion: 0.05,
    },
    regimeTable: scaleTable((regime) => {
      const is2p = regime === "extended-2p" || regime === "classic-2p";
      return {
        guestScale: 0.62,
        heartScale: 0.52,
        futureHeartScale: 0.15,
        heartPreserveScale: 0.08,
        readinessLinear: 0.38,
        readinessExp: 2.35,
        reserveReadiness: 0.64,
        wildOptionValue: 1.55,
        wildFlexBonus: 0.12,
        spareConvertValue: 0.08,
        replacementRecipeEquity: 0.75,
        tempoCompletionBonus: 0.40,
        colorConcentrationWeight: 0.10,
        ownProgressScale: is2p ? 0.96 : 0.72,
        rivalProgressScale: is2p ? 0.78 : 0.52, // Loves grabbing +3 red points on rivals!
        rivalCompletePenalty: is2p ? 2.4 : 1.1,
        opponentThreatScale: 0.42,
        convertBonusBias: is2p ? -1.4 : -2.6,
        freeRedHelpPerExtraPlayer: is2p ? 0 : 0.34,
        freeNormalHelpPerExtraPlayer: is2p ? 0 : 0.10,
      };
    }),
  },

  // 5. Baker: dedicated sweet craftsman & heart-chain builder! Loves chaining hearts, stacking colors & crafting wilds
  "sizzling-threat": {
    cooking: {
      beamWidth: 8,
      maxSteps: 7,
      replyPlies: 0,
      useNnue: false,
      allowConvert: true,
      allowHeartBreak: false,
      cvarRisk: false,
    },
    opening: {
      useTurn1Sim: false,
      heartWeight: 1.25, // Loves linked opening heart pairs!
      colorWeight: 1.25, // Loves mono/duo-color sets!
      redMagnetWeight: 0.45,
      preferShort: 1.10,
      preferHighPoints: 0.95,
    },
    party: {
      samples: 24,
      exactMaxPlies: 1,
      denialWeight: 0.10, // Focuses on own color fit rather than sabotage
    },
    regimeTable: scaleTable((regime, base) => ({
      ...base,
      guestScale: base.guestScale * 0.96,
      heartScale: regime === "extended-2p" ? 1.05 : base.heartScale * 1.05,
      futureHeartScale: base.futureHeartScale * 0.75,
      heartPreserveScale: Math.min(0.18, base.heartPreserveScale),
      colorConcentrationWeight: Math.max(0.28, base.colorConcentrationWeight * 1.15),
      ownProgressScale: Math.max(0.95, base.ownProgressScale * 1.06),
      rivalProgressScale: base.rivalProgressScale * 0.95,
      tempoCompletionBonus: base.tempoCompletionBonus * 0.65,
      convertBonusBias: regime === "extended-2p" ? -0.35 : -1.20,
      wildFlexBonus: base.wildFlexBonus * 0.75,
    })),
  },

  // 6. Planner: methodical full-turn combinatorial planner with balanced table adaptation & light opponent lookahead
  "fiery-showdown": {
    cooking: {
      beamWidth: 14,
      maxSteps: 10,
      replyPlies: 1,
      replySamples: 1,
      replyWeight: 0.30,
      useNnue: false,
      allowConvert: true,
      allowHeartBreak: false,
      cvarRisk: false,
    },
    opening: {
      useTurn1Sim: true,
      heartWeight: 1.0,
      colorWeight: 1.0,
      redMagnetWeight: 1.0,
      preferShort: 1.0,
      preferHighPoints: 1.0,
    },
    party: {
      samples: 64,
      exactMaxPlies: 2,
      denialWeight: 0.35,
    },
    regimeTable: scaleTable((regime, base) => ({
      ...base,
      heartScale: regime === "extended-2p" ? 1.32 : base.heartScale,
      tempoCompletionBonus: base.tempoCompletionBonus * 0.88,
    })),
  },

  // 7. Saboteur: ruthless anti-leader tactician! Denies center, assassinates rival heart chains, blocks Party leader
  "infernal-crisis": {
    cooking: {
      beamWidth: 16,
      maxSteps: 11,
      replyPlies: 1,
      replySamples: 2,
      replyWeight: 0.46,
      useNnue: false,
      allowConvert: true,
      allowHeartBreak: true, // Actively executes heart-chain assassinations!
      cvarRisk: false,
    },
    opening: {
      useTurn1Sim: true,
      heartWeight: 0.95,
      colorWeight: 1.0,
      redMagnetWeight: 1.20,
      preferShort: 1.05,
      preferHighPoints: 1.0,
    },
    party: {
      samples: 96,
      exactMaxPlies: 2,
      denialWeight: 0.68, // Ruthless Party denial against the next threatening rival!
    },
    regimeTable: scaleTable((regime, base) => ({
      ...base,
      opponentThreatScale: regime === "extended-2p" || regime === "classic-2p" ? 0.95 : 0.24,
      rivalProgressScale: base.rivalProgressScale * 1.18,
      rivalCompletePenalty: regime === "extended-2p" || regime === "classic-2p" ? base.rivalCompletePenalty * 1.18 : 1.45,
      heartScale: base.heartScale * 0.96,
    })),
  },
};

const tierCaches = new Map<AiDifficulty, TurnPlanCache>();

function cacheForDifficulty(difficulty: AiDifficulty): TurnPlanCache {
  let cache = tierCaches.get(difficulty);
  if (!cache) {
    cache = createTurnPlanCache();
    tierCaches.set(difficulty, cache);
  }
  return cache;
}

export function chooseDifficultyAction(
  request: PlannerRequest,
  difficulty: AiDifficulty = "soul-melter",
): GameAction | null {
  if (difficulty === "soul-melter" || difficulty === "soul-melter-ex") {
    return choosePlannerAction(request);
  }

  const spec = TIER_SPECS[difficulty];
  if (!spec) return choosePlannerAction(request);

  const cache = cacheForDifficulty(difficulty);
  const { observation, forceProgress } = request;

  if (observation.phase === "openingDraft") {
    cache.contextKey = "";
    cache.queue = [];
    return chooseOpeningDraftAction(observation, spec.regimeTable, spec.opening);
  }
  if (observation.phase !== "making" && observation.phase !== "party") return null;

  const game = legacyOwnedObservation(observation);
  if (observation.phase === "party") {
    cache.contextKey = "";
    cache.queue = [];
    const legal = generateLegalActionCandidates(game);
    return choosePartyGuestAction(observation, legal.map(c => c.action), spec.party);
  }

  if (forceProgress) {
    cache.contextKey = "";
    cache.queue = [];
    const legal = generateLegalActionCandidates(game);
    return forcePublicProgressAction(game, legal.map(c => c.action), legal) ?? legal[0]?.action ?? null;
  }

  return solveCookingAction(observation, game, spec.regimeTable, cache, spec.cooking);
}
