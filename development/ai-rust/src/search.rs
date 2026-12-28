use std::collections::HashSet;
use std::hash::{BuildHasherDefault, Hasher};

#[derive(Default)]
struct IdHasher(u64);
impl Hasher for IdHasher {
    #[inline(always)] fn finish(&self) -> u64 { self.0 }
    #[inline(always)] fn write(&mut self, bytes: &[u8]) {
        for &b in bytes { self.0 = (self.0.rotate_left(5) ^ (b as u64)).wrapping_mul(0x517cc1b727220a95); }
    }
    #[inline(always)] fn write_u64(&mut self, i: u64) { self.0 = i; }
    #[inline(always)] fn write_usize(&mut self, i: usize) { self.0 = i as u64; }
}
type FastSet<K> = HashSet<K, BuildHasherDefault<IdHasher>>;

use crate::data::NUM_RECIPES;
use crate::nn::{evaluate_for_seat, StarNet};
use crate::state::{sample_unseen_deck, ActiveRecipe, FastRng, TurnState};
use crate::turn_gen::{
    best_turn_reply, generate_turn_outcomes, top_turn_replies, Step, TurnGenConfig, TurnOutcome,
};

#[derive(Clone, Copy, Debug)]
pub struct SearchConfig {
    pub worlds: usize,
    pub plies: usize,
    pub max_contenders: usize,
    pub beam_width_override: Option<usize>,
    pub seed: u64,
}

impl SearchConfig {
    /// Production browser/WASM search budget using Dual-Net Gumbel Sequential Halving!
    pub fn production(s: &TurnState, seed: u64) -> Self {
        let n = s.num_players as usize;
        let is_endgame = s.recipe_deck_count == 0;
        let is_late = s.recipe_deck_count <= 6;
        if n <= 2 {
            if is_endgame || (s.is_classic && s.recipe_deck_count <= 4) {
                Self { worlds: 36, plies: 5, max_contenders: 16, beam_width_override: None, seed }
            } else if s.is_classic || is_late {
                Self { worlds: 32, plies: 3, max_contenders: 16, beam_width_override: None, seed }
            } else {
                Self { worlds: 30, plies: 3, max_contenders: 16, beam_width_override: None, seed }
            }
        } else if n <= 4 {
            if is_endgame {
                Self { worlds: 28, plies: 3, max_contenders: 12, beam_width_override: None, seed }
            } else {
                // Full-round 3-ply lookahead across ALL stages in 3-4p (accelerated by FastNet)!
                Self { worlds: 24, plies: 3, max_contenders: 12, beam_width_override: None, seed }
            }
        } else {
            if is_endgame {
                Self { worlds: 20, plies: 2, max_contenders: 10, beam_width_override: None, seed }
            } else {
                Self { worlds: 18, plies: 2, max_contenders: 10, beam_width_override: None, seed }
            }
        }
    }

    /// Deep clean multi-turn search budget for STR7 Dual-Net AlphaZero + League self-play!
    pub fn self_play(s: &TurnState, seed: u64) -> Self {
        let n = s.num_players as usize;
        let is_endgame = s.recipe_deck_count == 0;
        if n <= 2 {
            Self {
                worlds: if is_endgame { 8 } else { 6 },
                plies: 3,
                max_contenders: 10,
                beam_width_override: Some(18),
                seed,
            }
        } else if n <= 4 {
            Self {
                worlds: 4,
                plies: 3,
                max_contenders: 8,
                beam_width_override: Some(12),
                seed,
            }
        } else {
            Self {
                worlds: 4,
                plies: 2,
                max_contenders: 6,
                beam_width_override: Some(12),
                seed,
            }
        }
    }

    /// Fast 1-ply / shallow profile for lower difficulty tiers.
    pub fn scaled(s: &TurnState, worlds: usize, plies: usize, beam: usize, seed: u64) -> Self {
        Self {
            worlds,
            plies,
            max_contenders: if s.num_players <= 2 { 6 } else { 4 },
            beam_width_override: Some(beam),
            seed,
        }
    }
}

#[derive(Clone, Debug)]
pub struct RankedMove {
    pub root_step: Step,
    pub plan: Vec<Step>,
    pub value: f32,
    pub static_eval: f32,
    pub end_state: TurnState,
}

/// Multi-turn Paired Determinized Expectimax / Max-N search guided by StarNet.
/// Returns all distinct root cooking moves ranked from strongest to weakest.
pub fn search_cooking(
    start: &TurnState,
    net: Option<&StarNet>,
    cfg: &SearchConfig,
) -> Vec<RankedMove> {
    let n = start.num_players as usize;
    let my_seat = start.actor as usize;
    let has_helper = start.market_helper >= 0 || start.turn_bonus_helper > 0 || start.draws_left >= 4;

    let mut gen_cfg = TurnGenConfig::root_default(n, has_helper);
    if let Some(bw) = cfg.beam_width_override {
        gen_cfg.beam_width = bw;
    }

    let outcomes = generate_turn_outcomes(start, net, &gen_cfg);
    if outcomes.is_empty() {
        return Vec::new();
    }
    if outcomes.len() == 1 || cfg.worlds == 0 || cfg.plies == 0 {
        return outcomes
            .into_iter()
            .map(|o| RankedMove {
                root_step: o.root_step,
                plan: o.plan,
                value: o.static_eval,
                static_eval: o.static_eval,
                end_state: o.end_state,
            })
            .collect();
    }

    // Deduplicate contenders by end-of-turn state hash so we explore genuinely different lines
    let mut contenders: Vec<usize> = Vec::with_capacity(cfg.max_contenders);
    let mut seen_hashes: FastSet<u64> = FastSet::with_capacity_and_hasher(cfg.max_contenders * 2, Default::default());
    let best_static = outcomes[0].static_eval;
    let window = if start.recipe_deck_count == 0 {
        6.5
    } else if n <= 2 {
        4.8
    } else {
        3.8
    };
    for (idx, o) in outcomes.iter().enumerate() {
        if idx > 0 && o.static_eval < best_static - window && contenders.len() >= 4 {
            break;
        }
        let h = o.end_state.state_hash();
        if seen_hashes.insert(h) {
            contenders.push(idx);
            if contenders.len() >= cfg.max_contenders {
                break;
            }
        }
    }

    if contenders.len() <= 1 {
        return outcomes
            .into_iter()
            .map(|o| RankedMove {
                root_step: o.root_step,
                plan: o.plan,
                value: o.static_eval,
                static_eval: o.static_eval,
                end_state: o.end_state,
            })
            .collect();
    }

    // Pre-sample paired determinized worlds (Common Random Numbers across all contenders!)
    let mut master_rng = FastRng::new(cfg.seed ^ 0x51f15e1d9e3779b9);
    struct PairedWorld {
        ply_seeds: Vec<u64>,
        deck: [u8; NUM_RECIPES],
        deck_len: usize,
    }
    let mut worlds: Vec<PairedWorld> = Vec::with_capacity(cfg.worlds);
    for _ in 0..cfg.worlds {
        let mut deck = [0u8; NUM_RECIPES];
        let deck_len = sample_unseen_deck(start.unseen_mask, 12, &mut master_rng, &mut deck);
        let mut ply_seeds = Vec::with_capacity(cfg.plies);
        for _ in 0..cfg.plies {
            ply_seeds.push(master_rng.next_u64());
        }
        worlds.push(PairedWorld {
            ply_seeds,
            deck,
            deck_len,
        });
    }

    let reply_weight = if start.recipe_deck_count == 0 {
        0.80
    } else if n <= 2 && start.is_classic {
        0.78
    } else if n <= 2 {
        0.66
    } else if n <= 4 {
        0.54
    } else {
        0.40
    };

    let mut scores_by_idx: Vec<f32> = outcomes.iter().map(|o| o.static_eval).collect();
    let mut evaluated_mask = vec![false; outcomes.len()];

    // Helper: evaluate one contender on one paired world slice [w_start..w_end]
    struct ContenderAcc {
        c_idx: usize,
        reply_sum: f32,
        worlds_done: usize,
        worst_sample: f32,
        best_sample: f32,
        combined: f32,
    }
    let mut accs: Vec<ContenderAcc> = contenders
        .iter()
        .map(|&c_idx| {
            evaluated_mask[c_idx] = true;
            ContenderAcc {
                c_idx,
                reply_sum: 0.0,
                worlds_done: 0,
                worst_sample: f32::INFINITY,
                best_sample: f32::NEG_INFINITY,
                combined: outcomes[c_idx].static_eval,
            }
        })
        .collect();

    // Paired Sequential Halving schedule (Gumbel AlphaZero style!):
    // Broad screening on early worlds -> laser-deep world counts on the top finalists!
    let stages: Vec<(usize, usize)> = if worlds.len() >= 12 && accs.len() > 4 {
        let w1 = (worlds.len() / 4).max(5);
        let w2 = (worlds.len() / 2).max(w1 + 3).min(worlds.len());
        vec![(0, w1), (w1, w2), (w2, worlds.len())]
    } else {
        vec![(0, worlds.len())]
    };

    let mut active_indices: Vec<usize> = (0..accs.len()).collect();
    for (stage_i, &(w_start, w_end)) in stages.iter().enumerate() {
        if w_start >= w_end || active_indices.is_empty() {
            continue;
        }
        for &ai in &active_indices {
            let acc = &mut accs[ai];
            let o: &TurnOutcome = &outcomes[acc.c_idx];
            if o.end_state.is_cooking_terminal() {
                acc.combined = o.static_eval;
                acc.worlds_done = w_end;
                continue;
            }

            // Symmetric full-round lookahead across ALL stages in 2p and 3-4p (FastNet makes 3-ply ultra-fast!)
            // In 5-8p, use fast 1-ply screening on Stage 0 and full 2-ply on Stages 1-2.
            let stage_plies = if n >= 5 && stages.len() > 1 && stage_i == 0 {
                1
            } else {
                cfg.plies
            };
            // Unbiased paired multi-ply expectimax (zero winner's-curse min bias across noisy single worlds)
            let use_counter_minimax = false;

            for world in &worlds[w_start..w_end] {
                let mut cur = o.end_state;
                let mut cursor = 0usize;
                let mut ply_val_sum = 0.0_f32;
                let mut ply_w_sum = 0.0_f32;

                if use_counter_minimax {
                    let mut p0_rng = FastRng::new(world.ply_seeds[0]);
                    cur.advance_next_player(&mut p0_rng, &world.deck[..world.deck_len], &mut cursor);
                    let opp_cfg = TurnGenConfig::inner_reply(n, cur.market_helper >= 0 || cur.draws_left >= 4);
                    let opp_replies = top_turn_replies(&cur, net, &opp_cfg, 2);
                    if !opp_replies.is_empty() {
                        let mut worst_for_me = f32::INFINITY;
                        for rep in opp_replies {
                            let mut branch = rep;
                            let mut b_cursor = cursor;
                            let mut b_val_sum = 0.0_f32;
                            let mut b_w_sum = 0.0_f32;
                            if branch.is_cooking_terminal() {
                                let v = evaluate_for_seat(&branch, my_seat, net);
                                b_val_sum += v * 2.4;
                                b_w_sum += 2.4;
                            } else {
                                let v0 = evaluate_for_seat(&branch, my_seat, net);
                                b_val_sum += v0 * 0.65;
                                b_w_sum += 0.65;
                                for ply in 1..stage_plies {
                                    let mut prng = FastRng::new(world.ply_seeds[ply]);
                                    branch.advance_next_player(&mut prng, &world.deck[..world.deck_len], &mut b_cursor);
                                    let icfg = TurnGenConfig::inner_reply(n, branch.market_helper >= 0 || branch.draws_left >= 4);
                                    if let Some(ne) = best_turn_reply(&branch, net, &icfg) {
                                        branch = ne;
                                    } else {
                                        break;
                                    }
                                    let is_term = branch.is_cooking_terminal();
                                    let is_last = ply + 1 == stage_plies;
                                    let is_sym = (ply + 1) % n == n - 1;
                                    if is_term || is_last || is_sym {
                                        let v = evaluate_for_seat(&branch, my_seat, net);
                                        if is_term || is_last {
                                            let wt = if is_term { 2.4 } else { 1.6 };
                                            b_val_sum += v * wt;
                                            b_w_sum += wt;
                                            break;
                                        } else {
                                            b_val_sum += v * 0.65;
                                            b_w_sum += 0.65;
                                        }
                                    }
                                }
                            }
                            let bv = if b_w_sum > 0.0 { b_val_sum / b_w_sum } else { o.static_eval };
                            if bv < worst_for_me {
                                worst_for_me = bv;
                            }
                        }
                        if worst_for_me.is_finite() {
                            ply_val_sum = worst_for_me;
                            ply_w_sum = 1.0;
                        }
                    }
                } else {
                    for ply in 0..stage_plies {
                        let mut p_rng = FastRng::new(world.ply_seeds[ply]);
                        cur.advance_next_player(&mut p_rng, &world.deck[..world.deck_len], &mut cursor);

                        let next_has_helper = cur.market_helper >= 0 || cur.draws_left >= 4;
                        let inner_cfg = TurnGenConfig::inner_reply(n, next_has_helper);
                        if let Some(next_end) = best_turn_reply(&cur, net, &inner_cfg) {
                            cur = next_end;
                        } else {
                            break;
                        }

                        let is_term = cur.is_cooking_terminal();
                        let is_last = ply + 1 == stage_plies;
                        let is_sym_round = (ply + 1) % n == n - 1;
                        if is_term || is_last || is_sym_round {
                            let v = evaluate_for_seat(&cur, my_seat, net);
                            if is_term || is_last {
                                let wt = if is_term { 2.4 } else { 1.6 };
                                ply_val_sum += v * wt;
                                ply_w_sum += wt;
                                break;
                            } else {
                                ply_val_sum += v * 0.65;
                                ply_w_sum += 0.65;
                            }
                        }
                    }
                }

                let sample_val = if ply_w_sum > 0.0 {
                    ply_val_sum / ply_w_sum
                } else {
                    o.static_eval
                };
                acc.reply_sum += sample_val;
                acc.worlds_done += 1;
                if sample_val < acc.worst_sample {
                    acc.worst_sample = sample_val;
                }
                if sample_val > acc.best_sample {
                    acc.best_sample = sample_val;
                }
            }

            let mean_reply = acc.reply_sum / (acc.worlds_done.max(1) as f32);
            let robust_reply = if acc.worlds_done >= 3 {
                if best_static < -2.5 {
                    0.88 * mean_reply + 0.12 * acc.best_sample
                } else {
                    0.86 * mean_reply + 0.14 * acc.worst_sample
                }
            } else {
                mean_reply
            };
            let info_bonus = if o.revealed_info && o.early_draws_left > 0 {
                0.24 * (o.early_draws_left as f32)
            } else {
                0.0
            };
            acc.combined = (1.0 - reply_weight) * o.static_eval + reply_weight * robust_reply + info_bonus;
        }

        // Halve active contenders between stages (keeping eliminated moves cleanly ranked below finalists)
        if stage_i + 1 < stages.len() {
            active_indices.sort_by(|&a, &b| accs[b].combined.total_cmp(&accs[a].combined));
            let keep = if stage_i == 0 {
                (active_indices.len() / 2).max(6)
            } else {
                4
            };
            active_indices.truncate(keep);
        }
    }

    let mut shift_sum = 0.0_f32;
    let mut best_contender_val = f32::NEG_INFINITY;
    let mut min_finalist_val = f32::INFINITY;
    for &ai in &active_indices {
        if accs[ai].combined < min_finalist_val {
            min_finalist_val = accs[ai].combined;
        }
    }
    let mut is_finalist = [false; 32];
    for &ai in &active_indices {
        if ai < is_finalist.len() {
            is_finalist[ai] = true;
        }
    }
    for (ai, acc) in accs.iter().enumerate() {
        let in_final = ai < is_finalist.len() && is_finalist[ai];
        let val = if stages.len() > 1 && !in_final {
            acc.combined.min(min_finalist_val - 0.15)
        } else {
            acc.combined
        };
        scores_by_idx[acc.c_idx] = val;
        shift_sum += val - outcomes[acc.c_idx].static_eval;
        if val > best_contender_val {
            best_contender_val = val;
        }
    }

    // Keep un-evaluated tail moves strictly below the best evaluated contender on the same scale
    let avg_shift = shift_sum / (contenders.len() as f32);
    for idx in 0..outcomes.len() {
        if !evaluated_mask[idx] {
            scores_by_idx[idx] = (outcomes[idx].static_eval + avg_shift).min(best_contender_val - 0.5);
        }
    }

    let mut ranked: Vec<RankedMove> = outcomes
        .into_iter()
        .enumerate()
        .map(|(idx, o)| RankedMove {
            root_step: o.root_step,
            plan: o.plan,
            value: scores_by_idx[idx],
            static_eval: o.static_eval,
            end_state: o.end_state,
        })
        .collect();
    ranked.sort_by(|a, b| b.value.total_cmp(&a.value));
    ranked
}

/// Neural-guided Opening Draft Solver!
/// Simulates Turn 1 on the visible starting market + opponent response across paired worlds
/// for all 3 candidate pairs `(0,1), (0,2), (1,2)` and picks the highest StarNet win probability.
pub fn search_opening(
    template: &TurnState,
    seat: usize,
    choices: [u8; 3],
    net: Option<&StarNet>,
    worlds: usize,
    seed: u64,
) -> [(usize, f32); 3] {
    const PAIRS: [(usize, usize, usize); 3] = [(0, 1, 2), (0, 2, 1), (1, 2, 0)];
    let n = template.num_players as usize;
    let mut results = [(0usize, 0.0_f32), (1, 0.0), (2, 0.0)];

    // Pre-sample unseen cards for opponents who have not drafted yet & Turn-2 refills
    let mut master_rng = FastRng::new(seed ^ 0x243f6a8885a308d3);
    let mut world_seeds = Vec::with_capacity(worlds.max(1));
    let mut decks: Vec<([u8; NUM_RECIPES], usize)> = Vec::with_capacity(worlds.max(1));
    let mut base_unseen = template.unseen_mask;
    for &c in &choices {
        if (c as usize) < NUM_RECIPES {
            base_unseen &= !(1u64 << c);
        }
    }
    for _ in 0..worlds.max(1) {
        let mut d = [0u8; NUM_RECIPES];
        let dl = sample_unseen_deck(base_unseen, 20, &mut master_rng, &mut d);
        decks.push((d, dl));
        world_seeds.push(master_rng.next_u64());
    }

    for (pi, &(ia, ib, iret)) in PAIRS.iter().enumerate() {
        let ca = choices[ia];
        let cb = choices[ib];
        let cret = choices[iret];

        let mut pair_val_sum = 0.0_f32;
        for w_idx in 0..worlds.max(1) {
            let mut st = *template;
            let (deck, deck_len) = &decks[w_idx];
            let mut cursor = 0usize;

            st.players[seat].active_len = 0;
            st.players[seat].push_recipe(ActiveRecipe::from_def(ca));
            st.players[seat].push_recipe(ActiveRecipe::from_def(cb));
            // Returned card goes back into the deck (matters especially in Classic!)
            if (cret as usize) < NUM_RECIPES {
                st.unseen_mask |= 1u64 << cret;
            }
            if (ca as usize) < NUM_RECIPES {
                st.unseen_mask &= !(1u64 << ca);
            }
            if (cb as usize) < NUM_RECIPES {
                st.unseen_mask &= !(1u64 << cb);
            }

            // Fill any rival seat that has not drafted yet with 2 sampled recipes
            for p in 0..n {
                if p == seat {
                    continue;
                }
                while st.players[p].active_len < 2 && cursor < *deck_len {
                    let card = deck[cursor];
                    cursor += 1;
                    st.unseen_mask &= !(1u64 << card);
                    st.players[p].push_recipe(ActiveRecipe::from_def(card));
                }
            }

            // Simulate 3 full symmetric rounds in Classic 2p (nearly entire game!),
            // 2 full symmetric rounds in Extended 2p, and 1 full symmetric round in 3..8p
            st.actor = 0;
            st.draws_left = st.players[0].base_draws.max(1);
            let mut rng = FastRng::new(world_seeds[w_idx]);

            let turns_to_sim = if n <= 2 {
                if st.is_classic { 6 } else { 4 }
            } else {
                n
            };
            for t_idx in 0..turns_to_sim {
                let inner_cfg = TurnGenConfig::inner_reply(n, st.market_helper >= 0 || st.draws_left >= 4);
                if let Some(end_st) = best_turn_reply(&st, net, &inner_cfg) {
                    st = end_st;
                }
                if st.is_cooking_terminal() || t_idx + 1 == turns_to_sim {
                    break;
                }
                st.advance_next_player(&mut rng, &deck[..*deck_len], &mut cursor);
            }

            pair_val_sum += evaluate_for_seat(&st, seat, net);
        }

        results[pi] = (pi, pair_val_sum / (worlds.max(1) as f32));
    }

    results.sort_by(|a, b| b.1.total_cmp(&a.1));
    results
}
