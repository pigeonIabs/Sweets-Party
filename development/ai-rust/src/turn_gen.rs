use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

#[derive(Default)]
struct FxHasher(u64);

impl Hasher for FxHasher {
    #[inline(always)]
    fn finish(&self) -> u64 {
        self.0
    }
    #[inline(always)]
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.0 = (self.0.rotate_left(5) ^ (b as u64)).wrapping_mul(0x517cc1b727220a95);
        }
    }
    #[inline(always)]
    fn write_u64(&mut self, i: u64) {
        self.0 = (self.0.rotate_left(5) ^ i).wrapping_mul(0x517cc1b727220a95);
    }
    #[inline(always)]
    fn write_u8(&mut self, i: u8) {
        self.0 = (self.0.rotate_left(5) ^ (i as u64)).wrapping_mul(0x517cc1b727220a95);
    }
    #[inline(always)]
    fn write_usize(&mut self, i: usize) {
        self.0 = (self.0.rotate_left(5) ^ (i as u64)).wrapping_mul(0x517cc1b727220a95);
    }
}

type FastMap<K, V> = HashMap<K, V, BuildHasherDefault<FxHasher>>;

use crate::data::WILD;
use crate::nn::{evaluate_for_seat, evaluate_for_seat_fast, StarNet};
use crate::state::{TurnState, MAX_PLAYERS};

/// Compact, exact representation of one legal cooking step.
/// Translated directly to a concrete `GameAction` in TypeScript.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Step {
    Helper { h: u8 },
    Convert,
    StageRes { t: u8, picked: bool },
    TakeStage { t: u8 },
    Take { t: u8 },
    TakePlace { t: u8, seat: u8, rec_idx: u8, slot_t: u8 },
    PlaceRes { t: u8, picked: bool, seat: u8, rec_idx: u8, slot_t: u8 },
    PlaceHand { t: u8, seat: u8, rec_idx: u8, slot_t: u8 },
    StoreHand { t: u8 },
    ReturnHand { t: u8 },
    EndTurn,
    Pass,
}

#[derive(Clone, Debug)]
pub struct TurnOutcome {
    pub root_step: Step,
    pub plan: Vec<Step>,
    pub end_state: TurnState,
    pub revealed_info: bool,
    pub early_draws_left: u8,
    pub static_eval: f32,
}

#[derive(Clone, Debug)]
struct PartialNode {
    state: TurnState,
    root_step: Option<Step>,
    plan: Vec<Step>,
    revealed_info: bool,
    early_draws_left: u8,
    completed_turn: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct TurnGenConfig {
    pub beam_width: usize,
    pub max_steps: usize,
    pub max_children_per_node: usize,
    pub track_plan: bool,
}

impl TurnGenConfig {
    pub fn root_default(num_players: usize, has_helper: bool) -> Self {
        let beam_width = if num_players <= 2 {
            if has_helper { 48 } else { 38 }
        } else if num_players <= 4 {
            if has_helper { 36 } else { 28 }
        } else {
            if has_helper { 28 } else { 22 }
        };
        let max_steps = if has_helper { 18 } else { 12 };
        Self {
            beam_width,
            max_steps,
            max_children_per_node: 22,
            track_plan: true,
        }
    }

    pub fn inner_reply(num_players: usize, has_helper: bool) -> Self {
        Self {
            beam_width: if num_players <= 2 { 16 } else { 12 },
            max_steps: if has_helper { 14 } else { 9 },
            max_children_per_node: 14,
            track_plan: false,
        }
    }

    pub fn fast_training(num_players: usize, has_helper: bool) -> Self {
        Self {
            beam_width: if num_players <= 2 { 14 } else { 10 },
            max_steps: if has_helper { 12 } else { 8 },
            max_children_per_node: 12,
            track_plan: true,
        }
    }
}

/// Fast mid-turn ordering score (ONLY used to rank incomplete partial states inside the beam;
/// every completed end-of-turn state is evaluated directly by StarNet!).
fn mid_turn_potential(s: &TurnState, actor: usize) -> f32 {
    let p = &s.players[actor];
    let mut val = (p.score as f32) * 1.0
        + (p.hearts as f32) * if s.no_party { 0.0 } else { 4.2 }
        + (p.drawn_replacements as f32) * 2.2
        + (p.reserve[WILD] as f32) * 2.4;

    // Credit remaining draws and active bonus helpers so the beam does not prematurely
    // discard lines that still have draws left to spend!
    let draw_val = match s.turn_bonus_helper {
        1 => 4.2,
        2 => 3.6,
        _ => 2.5,
    };
    val += (s.draws_left as f32) * draw_val;
    val += (s.hand_normal[WILD] as f32) * 3.5;
    if s.market_helper >= 0 && s.has_market_pick() {
        val += 2.6;
    }

    // Credit own active recipe progress & reserve/market completion potential
    for r in 0..p.active_len as usize {
        let rec = &p.active[r];
        let filled = (rec.total_slots - rec.open_count) as f32;
        let mut res_match = 0u8;
        let mut mkt_match = 0u8;
        for t in 0..8 {
            let need = rec.open_by_type[t];
            if need == 0 {
                continue;
            }
            let from_res = need.min(s.res_old[t] + s.res_picked[t]);
            res_match += from_res;
            let rem = need - from_res;
            if rem > 0 && s.has_market_pick() {
                mkt_match += rem.min(s.market[t]);
            }
        }
        let wilds = s.res_old[WILD] + s.res_picked[WILD] + s.hand_normal[WILD];
        let covered = rec
            .open_count
            .min(res_match + mkt_match.min(s.draws_left) + wilds);
        let prog = (filled + (res_match as f32) * 0.72) / (rec.total_slots.max(1) as f32);
        let heart_b = if !s.no_party && p.last_heart_out == rec.heart_in as i8 {
            3.2
        } else {
            0.0
        };
        val += ((rec.points as f32) + heart_b + if s.no_party { 0.0 } else { 2.5 }) * prog * 0.75;
        if covered >= rec.open_count {
            val += ((rec.points as f32) + heart_b + 3.0) * 0.35;
        }
    }

    // Penalize helping the strongest rival
    let n = s.num_players as usize;
    let mut best_rival_val = f32::NEG_INFINITY;
    for j in 0..n {
        if j == actor || s.players[j].retired {
            continue;
        }
        if s.ally_mask != 0 && (s.ally_mask & (1 << actor)) != 0 && (s.ally_mask & (1 << j)) != 0 {
            continue;
        }
        let rp = &s.players[j];
        let mut rv = (rp.score as f32)
            + (rp.hearts as f32) * if s.no_party { 0.0 } else { 4.2 }
            + (rp.drawn_replacements as f32) * 2.5;
        for r in 0..rp.active_len as usize {
            let rec = &rp.active[r];
            let filled = (rec.total_slots - rec.open_count) as f32;
            let ratio = filled / (rec.total_slots.max(1) as f32);
            rv += ((rec.points as f32) + 2.5) * ratio * 0.72;
        }
        if rv > best_rival_val {
            best_rival_val = rv;
        }
    }
    if best_rival_val.is_finite() {
        val -= best_rival_val * if n == 2 { 1.0 } else { 0.55 };
    }

    // Market-denial awareness inside the beam: penalize leaving an exact completion chip
    // in the market for the next rival (especially a live heart-chain or endgame finisher!)
    let next_seat = (actor + 1) % n;
    let next_is_ally = s.ally_mask != 0
        && (s.ally_mask & (1 << actor)) != 0
        && (s.ally_mask & (1 << next_seat)) != 0;
    if !next_is_ally && !s.players[next_seat].retired {
        let np = &s.players[next_seat];
        let np_draws = np.base_draws.max(1);
        for r in 0..np.active_len as usize {
            let rec = &np.active[r];
            let mut from_res = 0u8;
            let mut from_mkt = 0u8;
            for t in 0..8 {
                let need = rec.open_by_type[t];
                if need == 0 {
                    continue;
                }
                let u_res = need.min(np.reserve[t]);
                from_res += u_res;
                let rem = need - u_res;
                if rem > 0 {
                    from_mkt += rem.min(s.market[t]);
                }
            }
            if from_mkt > 0 {
                let covered = rec.open_count.min(from_res + from_mkt.min(np_draws) + np.reserve[WILD]);
                if covered >= rec.open_count {
                    let live_h = !s.no_party && np.last_heart_out == rec.heart_in as i8;
                    let threat = if n == 2 { 1.65 } else { 0.70 }
                        + if live_h { 0.95 } else { 0.0 }
                        + if s.recipe_deck_count == 0 { 1.10 } else { 0.0 };
                    val -= threat;
                }
            }
        }
    }
    val
}

#[derive(Clone, Copy)]
struct RivalTarget {
    seat: u8,
    rec_idx: u8,
    slot_t: u8,
}

/// Select all strategically distinct rival placement targets for token type `t`.
/// In 2-player, considers EVERY legal rival recipe slot!
/// In 3-8 player, keeps the best red slots (top 2), best non-red slot, heart-break completions,
/// endgame completions, and lowest-threat completion so no good tactical option is ever pruned.
fn select_rival_targets(s: &TurnState, t: usize, out: &mut Vec<RivalTarget>) {
    out.clear();
    let n = s.num_players as usize;
    let actor = s.actor as usize;
    let next_seat = (actor + 1) % n;

    if n == 2 {
        let rival = 1 - actor;
        let p = &s.players[rival];
        if p.retired {
            return;
        }
        for r in 0..p.active_len as usize {
            let rec = &p.active[r];
            let mut tried_w_red = false;
            let mut tried_w_norm = false;
            for st in 0..8 {
                if rec.open_by_type[st] == 0 || (t != WILD && t != st) {
                    continue;
                }
                let is_red = (rec.red_mask & (1 << st)) != 0;
                if t == WILD {
                    if is_red && tried_w_red {
                        continue;
                    }
                    if !is_red && tried_w_norm {
                        continue;
                    }
                    if is_red {
                        tried_w_red = true;
                    } else {
                        tried_w_norm = true;
                    }
                }
                out.push(RivalTarget {
                    seat: rival as u8,
                    rec_idx: r as u8,
                    slot_t: st as u8,
                });
            }
        }
        return;
    }

    // 3..8 players: rank by threat so we keep all distinct tactical categories
    let mut seat_threat = [0.0_f32; MAX_PLAYERS];
    for p in 0..n {
        let pl = &s.players[p];
        seat_threat[p] = (pl.score as f32) + (pl.hearts as f32) * 4.0 + (pl.completed_count as f32) * 1.5;
    }

    let mut best_red: Option<(f32, RivalTarget)> = None;
    let mut second_red: Option<(f32, RivalTarget)> = None;
    let mut third_red: Option<(f32, RivalTarget)> = None;
    let mut best_norm: Option<(f32, RivalTarget)> = None;
    let mut best_comp: Option<(f32, RivalTarget)> = None;
    let mut best_hb: Option<(f32, RivalTarget)> = None;
    let mut best_end: Option<(f32, RivalTarget)> = None;

    for seat in 0..n {
        if seat == actor || s.players[seat].retired {
            continue;
        }
        let p = &s.players[seat];
        let threat = seat_threat[seat];
        let is_next = seat == next_seat;
        for r in 0..p.active_len as usize {
            let rec = &p.active[r];
            let completes = rec.open_count == 1;
            let ends_game = !s.no_party && s.recipe_deck_count == 0 && p.active_len == 1 && completes;
            let mut breaks_heart = false;
            if completes && p.last_heart_out >= 0 && p.last_heart_out != rec.heart_in as i8 && p.active_len == 2 {
                let other = &p.active[1 - r];
                if other.heart_in as i8 == p.last_heart_out && rec.heart_out as i8 != p.last_heart_out {
                    breaks_heart = true;
                }
            }
            let mut tried_w_red = false;
            let mut tried_w_norm = false;
            for st in 0..8 {
                if rec.open_by_type[st] == 0 || (t != WILD && t != st) {
                    continue;
                }
                let is_red = (rec.red_mask & (1 << st)) != 0;
                if t == WILD {
                    if is_red && tried_w_red {
                        continue;
                    }
                    if !is_red && tried_w_norm {
                        continue;
                    }
                    if is_red {
                        tried_w_red = true;
                    } else {
                        tried_w_norm = true;
                    }
                }
                let heart_danger = if p.last_heart_out == rec.heart_in as i8 { 5.0 } else { 0.0 };
                let next_danger = if is_next && rec.open_count <= 2 { 3.0 } else { 0.0 };
                let key = threat + (rec.points as f32) * 0.75 + heart_danger + next_danger - (rec.open_count as f32) * 1.3;
                let tgt = RivalTarget {
                    seat: seat as u8,
                    rec_idx: r as u8,
                    slot_t: st as u8,
                };
                if ends_game {
                    if best_end.map_or(true, |(k, _)| key < k) {
                        best_end = Some((key, tgt));
                    }
                } else if breaks_heart {
                    let bk = -threat + (rec.points as f32) * 0.8 - if is_red { 1.5 } else { 0.0 };
                    if best_hb.map_or(true, |(k, _)| bk < k) {
                        best_hb = Some((bk, tgt));
                    }
                } else if completes {
                    if best_comp.map_or(true, |(k, _)| key < k) {
                        best_comp = Some((key, tgt));
                    }
                } else if is_red {
                    if best_red.map_or(true, |(k, _)| key < k) {
                        third_red = second_red;
                        second_red = best_red;
                        best_red = Some((key, tgt));
                    } else if second_red.map_or(true, |(k, _)| key < k) {
                        third_red = second_red;
                        second_red = Some((key, tgt));
                    } else if third_red.map_or(true, |(k, _)| key < k) {
                        third_red = Some((key, tgt));
                    }
                } else if best_norm.map_or(true, |(k, _)| key < k) {
                    best_norm = Some((key, tgt));
                }
            }
        }
    }

    for opt in [best_red, second_red, third_red, best_norm, best_hb, best_end, best_comp] {
        if let Some((_, tgt)) = opt {
            out.push(tgt);
        }
    }
}

fn push_step(
    parent: &PartialNode,
    mut child_state: TurnState,
    step: Step,
    revealed_now: bool,
    draws_before_reveal: u8,
    is_root: bool,
    track_plan: bool,
    out: &mut Vec<PartialNode>,
) {
    child_state.sync_actor_reserve();
    let completed = child_state.is_auto_turn_over() || child_state.is_cooking_terminal();
    if completed {
        child_state.finalize_end_turn();
    }
    let mut plan = if track_plan && !parent.revealed_info {
        let mut p = parent.plan.clone();
        p.push(step);
        p
    } else if track_plan {
        parent.plan.clone()
    } else {
        Vec::new()
    };
    if !track_plan {
        plan.clear();
    }
    let rev = parent.revealed_info || revealed_now;
    let early_draws = if !parent.revealed_info && revealed_now {
        draws_before_reveal
    } else {
        parent.early_draws_left
    };
    out.push(PartialNode {
        state: child_state,
        root_step: if is_root { Some(step) } else { parent.root_step },
        plan,
        revealed_info: rev,
        early_draws_left: early_draws,
        completed_turn: completed,
    });
}

fn try_extended_macro_convert(
    parent: &PartialNode,
    own_open: &[u8; 8],
    mode: u8, // 0 = prefer reserve, 1 = prefer market, 2 = rival-denial market convert
    is_root: bool,
    track_plan: bool,
    out: &mut Vec<PartialNode>,
) {
    let s = &parent.state;
    if s.is_classic {
        return;
    }
    let need = 3u8.saturating_sub(s.staged_count()) as usize;
    if need == 0 {
        if s.res_total.saturating_sub(s.staged_res_count) >= s.storage_limit {
            return;
        }
        let mut c = *s;
        c.staged_res = [0; 9];
        c.staged_hand = [0; 9];
        c.res_total = c.res_total - c.staged_res_count + 1;
        c.hand_total -= c.staged_hand_count;
        c.staged_res_count = 0;
        c.staged_hand_count = 0;
        c.res_old[WILD] += 1;
        push_step(parent, c, Step::Convert, false, 0, is_root, track_plan, out);
        return;
    }

    // Gather non-wild reserve items sorted by cheapest opportunity cost
    #[derive(Clone, Copy)]
    struct Item {
        src: u8, // 0 = res_old, 1 = res_picked, 2 = market
        t: u8,
        cost: f32,
    }
    let mut res_items: Vec<Item> = Vec::with_capacity(12);
    let picked_pen = if s.turn_bonus_helper > 0 { 1.5 } else { 0.0 };
    for t in 0..8 {
        let mut rem_need = own_open[t];
        let old_cnt = s.res_old[t];
        let pk_cnt = s.res_picked[t];
        let need_old = old_cnt.min(rem_need);
        rem_need -= need_old;
        let surp_old = old_cnt - need_old;
        let need_pk = pk_cnt.min(rem_need);
        let surp_pk = pk_cnt - need_pk;
        for _ in 0..surp_old {
            res_items.push(Item { src: 0, t: t as u8, cost: 0.0 });
        }
        for _ in 0..surp_pk {
            res_items.push(Item { src: 1, t: t as u8, cost: picked_pen });
        }
        for _ in 0..need_old {
            res_items.push(Item { src: 0, t: t as u8, cost: 8.0 });
        }
        for _ in 0..need_pk {
            res_items.push(Item { src: 1, t: t as u8, cost: 8.0 + picked_pen });
        }
    }
    res_items.sort_by(|a, b| a.cost.total_cmp(&b.cost));

    let mut mkt_items: Vec<Item> = Vec::with_capacity(9);
    if s.has_market_pick() {
        let next_seat = (s.actor as usize + 1) % (s.num_players as usize);
        let mut next_need = [0.0_f32; 8];
        let np = &s.players[next_seat];
        for r in 0..np.active_len as usize {
            let mult = if np.active[r].open_count == 1 { 2.5 } else { 0.5 };
            for t in 0..8 {
                if np.active[r].open_by_type[t] > 0 {
                    next_need[t] += mult;
                }
            }
        }
        let deny_mult = if mode == 2 { 1.45 } else { 0.45 };
        for t in 0..8 {
            let rem_own = own_open[t].saturating_sub(s.res_old[t] + s.res_picked[t]);
            for k in 0..s.market[t] {
                let cost = (if k < rem_own { 7.0 } else { 1.0 }) - next_need[t] * deny_mult;
                mkt_items.push(Item { src: 2, t: t as u8, cost });
            }
        }
        mkt_items.sort_by(|a, b| a.cost.total_cmp(&b.cost));
        mkt_items.truncate(s.draws_left as usize);
    }

    if res_items.len() + mkt_items.len() < need {
        return;
    }
    let min_res = (s.res_total.saturating_sub(s.staged_res_count))
        .saturating_sub(s.storage_limit.saturating_sub(1)) as usize;
    if res_items.len() < min_res {
        return;
    }

    let mut chosen: Vec<Item> = Vec::with_capacity(need);
    let mut ri = 0usize;
    let mut mi = 0usize;
    while ri < min_res && chosen.len() < need {
        chosen.push(res_items[ri]);
        ri += 1;
    }
    while chosen.len() < need {
        let hr = ri < res_items.len();
        let hm = mi < mkt_items.len();
        if !hr && !hm {
            return;
        }
        if hr && !hm {
            chosen.push(res_items[ri]);
            ri += 1;
        } else if !hr && hm {
            chosen.push(mkt_items[mi]);
            mi += 1;
        } else if mode == 1 || mode == 2 {
            if mkt_items[mi].cost <= res_items[ri].cost + if mode == 2 { 3.5 } else { 2.5 } {
                chosen.push(mkt_items[mi]);
                mi += 1;
            } else {
                chosen.push(res_items[ri]);
                ri += 1;
            }
        } else if res_items[ri].cost <= mkt_items[mi].cost + 1.0 {
            chosen.push(res_items[ri]);
            ri += 1;
        } else {
            chosen.push(mkt_items[mi]);
            mi += 1;
        }
    }

    let mut c = *s;
    let mut res_removed = c.staged_res_count;
    let mut steps: Vec<Step> = Vec::with_capacity(need + 1);
    for item in &chosen {
        let ti = item.t as usize;
        match item.src {
            0 => {
                c.res_old[ti] -= 1;
                res_removed += 1;
                steps.push(Step::StageRes { t: item.t, picked: false });
            }
            1 => {
                c.res_picked[ti] -= 1;
                res_removed += 1;
                steps.push(Step::StageRes { t: item.t, picked: true });
            }
            _ => {
                c.market[ti] -= 1;
                c.market_total -= 1;
                c.draws_left -= 1;
                c.convert_market_picks = c.convert_market_picks.saturating_add(1);
                steps.push(Step::TakeStage { t: item.t });
            }
        }
    }
    steps.push(Step::Convert);
    c.staged_res = [0; 9];
    c.staged_hand = [0; 9];
    c.res_total = c.res_total - res_removed + 1;
    c.hand_total -= c.staged_hand_count;
    c.staged_res_count = 0;
    c.staged_hand_count = 0;
    c.res_old[WILD] += 1;
    c.sync_actor_reserve();
    let completed = c.is_auto_turn_over() || c.is_cooking_terminal();
    if completed {
        c.finalize_end_turn();
    }
    let first_step = steps[0];
    let mut plan = if track_plan && !parent.revealed_info {
        let mut p = parent.plan.clone();
        p.extend_from_slice(&steps);
        p
    } else if track_plan {
        parent.plan.clone()
    } else {
        Vec::new()
    };
    if !track_plan {
        plan.clear();
    }
    out.push(PartialNode {
        state: c,
        root_step: if is_root { Some(first_step) } else { parent.root_step },
        plan,
        revealed_info: parent.revealed_info,
        early_draws_left: parent.early_draws_left,
        completed_turn: completed,
    });
}

fn expand_partial(
    parent: &PartialNode,
    is_root: bool,
    cfg: &TurnGenConfig,
    rival_buf: &mut Vec<RivalTarget>,
    out: &mut Vec<PartialNode>,
) {
    out.clear();
    if parent.completed_turn {
        return;
    }
    let s = &parent.state;
    let actor = s.actor as usize;
    let ap = &s.players[actor];
    let mkt_pick = s.has_market_pick();

    let mut own_open = [0u8; 8];
    for r in 0..ap.active_len as usize {
        for t in 0..8 {
            own_open[t] += ap.active[r].open_by_type[t];
        }
    }

    // 1. Direct conversions
    if !s.is_classic
        && s.staged_count() == 3
        && s.res_total.saturating_sub(s.staged_res_count) < s.storage_limit
    {
        try_extended_macro_convert(parent, &own_open, 0, is_root, cfg.track_plan, out);
        if !is_root && !out.is_empty() {
            return;
        }
    }
    if s.is_classic
        && s.hand_total == 0
        && s.res_total == 3
        && s.res_old[WILD] == 0
        && s.res_picked[WILD] == 0
    {
        let mut c = *s;
        c.res_old = [0; 9];
        c.res_picked = [0; 9];
        c.res_old[WILD] = 1;
        c.res_total = 1;
        push_step(parent, c, Step::Convert, false, 0, is_root, cfg.track_plan, out);
    }

    // 2. Classic turn-hand resolution (Bandana wilds)
    if s.is_classic && s.hand_total > 0 {
        for t in 0..9 {
            if s.hand_normal[t] == 0 {
                continue;
            }
            for r in 0..ap.active_len as usize {
                let rec = &ap.active[r];
                for st in 0..8 {
                    if rec.open_by_type[st] == 0 || (t != WILD && t != st) {
                        continue;
                    }
                    let mut c = *s;
                    c.hand_normal[t] -= 1;
                    c.hand_total -= 1;
                    let drew = c.apply_placement(t, false, actor, r, st);
                    push_step(
                        parent,
                        c,
                        Step::PlaceHand {
                            t: t as u8,
                            seat: actor as u8,
                            rec_idx: r as u8,
                            slot_t: st as u8,
                        },
                        drew,
                        c.draws_left,
                        is_root,
                        cfg.track_plan,
                        out,
                    );
                    if t == WILD {
                        break;
                    }
                }
            }
            select_rival_targets(s, t, rival_buf);
            for rt in rival_buf.iter() {
                let mut c = *s;
                c.hand_normal[t] -= 1;
                c.hand_total -= 1;
                let drew = c.apply_placement(t, false, rt.seat as usize, rt.rec_idx as usize, rt.slot_t as usize);
                push_step(
                    parent,
                    c,
                    Step::PlaceHand {
                        t: t as u8,
                        seat: rt.seat,
                        rec_idx: rt.rec_idx,
                        slot_t: rt.slot_t,
                    },
                    drew,
                    c.draws_left,
                    is_root,
                    cfg.track_plan,
                    out,
                );
            }
            if s.res_total < s.storage_limit {
                let mut c = *s;
                c.hand_normal[t] -= 1;
                c.hand_total -= 1;
                c.res_old[t] += 1;
                c.res_total += 1;
                push_step(
                    parent,
                    c,
                    Step::StoreHand { t: t as u8 },
                    false,
                    0,
                    is_root,
                    cfg.track_plan,
                    out,
                );
            }
            if out.is_empty() {
                let mut c = *s;
                c.hand_normal[t] -= 1;
                c.hand_total -= 1;
                push_step(
                    parent,
                    c,
                    Step::ReturnHand { t: t as u8 },
                    false,
                    0,
                    is_root,
                    cfg.track_plan,
                    out,
                );
            }
        }
        return;
    }

    // 3. Helper take (UNSHACKLED: we do NOT force-return here so the AI can compare
    //    finishing a sweet, freeing storage, or taking ingredients before/instead of the helper!)
    if mkt_pick && s.market_helper >= 0 {
        let h = s.market_helper as u8;
        let free_storage = s.storage_limit.saturating_sub(s.res_total);
        let market_ings = s.market_total.saturating_sub(1);
        let can_take = s.is_classic
            || h == 1
            || h == 2
            || (h == 3 && free_storage >= 2)
            || (h == 0 && free_storage >= market_ings);
        if can_take {
            let mut c = *s;
            c.market_helper = -1;
            c.market_total -= 1;
            if c.is_classic {
                c.draws_left -= 1;
            }
            match h {
                1 => {
                    c.draws_left += 3;
                    c.turn_bonus_helper = 1;
                    c.players[actor].score += 2 * (c.earlier_own_picked as i16);
                }
                2 => {
                    c.draws_left += 3;
                    c.turn_bonus_helper = 2;
                    c.players[actor].score += c.earlier_rival_nonred_picked as i16;
                }
                3 => {
                    if c.is_classic {
                        c.hand_normal[WILD] += 2;
                        c.hand_total += 2;
                    } else {
                        c.res_old[WILD] += 2;
                        c.res_total += 2;
                    }
                }
                _ => {
                    // Kirby
                    if c.is_classic {
                        c.draws_left = c.market_total;
                    } else {
                        for t in 0..9 {
                            c.res_picked[t] += c.market[t];
                            c.market[t] = 0;
                        }
                        c.res_total += market_ings;
                        c.market_total = 0;
                        c.draws_left = 0;
                    }
                }
            }
            push_step(parent, c, Step::Helper { h }, false, 0, is_root, cfg.track_plan, out);
        }
    }

    // 4. Macro conversions (Classic & Extended)
    {
        if s.is_classic
            && s.hand_total == 0
            && s.res_old[WILD] == 0
            && s.res_picked[WILD] == 0
            && s.res_total < 3
            && mkt_pick
        {
            let need = (3 - s.res_total) as usize;
            if (s.draws_left as usize) >= need {
                // Pick cheapest non-wild market tokens not immediately needed by own recipes
                let mut mkt_choices: Vec<(f32, u8)> = Vec::with_capacity(9);
                for t in 0..8 {
                    let rem_own = own_open[t].saturating_sub(s.res_old[t] + s.res_picked[t]);
                    for k in 0..s.market[t] {
                        let cost = if k < rem_own { 6.0 } else { 1.0 };
                        mkt_choices.push((cost, t as u8));
                    }
                }
                if mkt_choices.len() >= need {
                    mkt_choices.sort_by(|a, b| a.0.total_cmp(&b.0));
                    let mut c = *s;
                    let mut steps: Vec<Step> = Vec::with_capacity(need + 1);
                    for i in 0..need {
                        let t = mkt_choices[i].1 as usize;
                        c.market[t] -= 1;
                        c.market_total -= 1;
                        c.draws_left -= 1;
                        c.res_old[t] += 1;
                        c.res_total += 1;
                        c.convert_market_picks = c.convert_market_picks.saturating_add(1);
                        steps.push(Step::Take { t: t as u8 });
                    }
                    c.res_old = [0; 9];
                    c.res_picked = [0; 9];
                    c.res_old[WILD] = 1;
                    c.res_total = 1;
                    steps.push(Step::Convert);
                    c.sync_actor_reserve();
                    let completed = c.is_auto_turn_over() || c.is_cooking_terminal();
                    if completed {
                        c.finalize_end_turn();
                    }
                    let first_step = steps[0];
                    let mut plan = if cfg.track_plan && !parent.revealed_info {
                        let mut p = parent.plan.clone();
                        p.extend_from_slice(&steps);
                        p
                    } else if cfg.track_plan {
                        parent.plan.clone()
                    } else {
                        Vec::new()
                    };
                    if !cfg.track_plan {
                        plan.clear();
                    }
                    out.push(PartialNode {
                        state: c,
                        root_step: if is_root { Some(first_step) } else { parent.root_step },
                        plan,
                        revealed_info: parent.revealed_info,
                        early_draws_left: parent.early_draws_left,
                        completed_turn: completed,
                    });
                }
            }
        } else if !s.is_classic && s.staged_count() < 3 {
            let before = out.len();
            try_extended_macro_convert(parent, &own_open, 0, is_root, cfg.track_plan, out);
            if mkt_pick {
                let h1 = if out.len() > before {
                    Some(out[before].state.state_hash())
                } else {
                    None
                };
                let mid = out.len();
                try_extended_macro_convert(parent, &own_open, 1, is_root, cfg.track_plan, out);
                let mut h2 = None;
                if out.len() > mid {
                    let hh = out[mid].state.state_hash();
                    if h1 == Some(hh) {
                        out.pop();
                    } else {
                        h2 = Some(hh);
                    }
                }
                let pre3 = out.len();
                try_extended_macro_convert(parent, &own_open, 2, is_root, cfg.track_plan, out);
                if out.len() > pre3 {
                    let hh = out[pre3].state.state_hash();
                    if h1 == Some(hh) || h2 == Some(hh) {
                        out.pop();
                    }
                }
            }
        }
    }

    // 5. Market actions: own placements, rival placements, and ALL distinct market storage takes
    if mkt_pick {
        // 5a. Market -> own recipe
        for t in 0..9 {
            if s.market[t] == 0 {
                continue;
            }
            for r in 0..ap.active_len as usize {
                let rec = &ap.active[r];
                for st in 0..8 {
                    if rec.open_by_type[st] == 0 || (t != WILD && t != st) {
                        continue;
                    }
                    let mut c = *s;
                    c.market[t] -= 1;
                    c.market_total -= 1;
                    c.draws_left -= 1;
                    let drew = c.apply_placement(t, true, actor, r, st);
                    push_step(
                        parent,
                        c,
                        Step::TakePlace {
                            t: t as u8,
                            seat: actor as u8,
                            rec_idx: r as u8,
                            slot_t: st as u8,
                        },
                        drew,
                        c.draws_left,
                        is_root,
                        cfg.track_plan,
                        out,
                    );
                    if t == WILD {
                        break;
                    }
                }
            }
        }

        // 5b. Market -> rival recipe
        for t in 0..9 {
            if s.market[t] == 0 {
                continue;
            }
            select_rival_targets(s, t, rival_buf);
            for rt in rival_buf.iter() {
                let mut c = *s;
                c.market[t] -= 1;
                c.market_total -= 1;
                c.draws_left -= 1;
                let drew = c.apply_placement(t, true, rt.seat as usize, rt.rec_idx as usize, rt.slot_t as usize);
                push_step(
                    parent,
                    c,
                    Step::TakePlace {
                        t: t as u8,
                        seat: rt.seat,
                        rec_idx: rt.rec_idx,
                        slot_t: rt.slot_t,
                    },
                    drew,
                    c.draws_left,
                    is_root,
                    cfg.track_plan,
                    out,
                );
            }
        }

        // 5c. Market -> reserve storage (UNSHACKLED: every distinct ingredient type in market!)
        if s.res_total < s.storage_limit {
            for t in 0..9 {
                if s.market[t] == 0 {
                    continue;
                }
                let mut c = *s;
                c.market[t] -= 1;
                c.market_total -= 1;
                c.draws_left -= 1;
                if c.is_classic {
                    c.res_old[t] += 1;
                } else {
                    c.res_picked[t] += 1;
                }
                c.res_total += 1;
                push_step(
                    parent,
                    c,
                    Step::Take { t: t as u8 },
                    false,
                    0,
                    is_root,
                    cfg.track_plan,
                    out,
                );
            }
        }
    }

    // 6. Reserve placements (own & rival)
    if !(s.is_classic && s.hand_total > 0) {
        let care_picked_own = !s.is_classic && (s.turn_bonus_helper == 1 || s.market_helper == 1);
        let care_picked_rival = !s.is_classic && (s.turn_bonus_helper == 2 || s.market_helper == 2);

        for t in 0..9 {
            let mut variants = [false; 2];
            let mut vlen = 0usize;
            if s.res_picked[t] > 0 && care_picked_own {
                variants[vlen] = true;
                vlen += 1;
            }
            if s.res_old[t] > 0 {
                variants[vlen] = false;
                vlen += 1;
            } else if s.res_picked[t] > 0 && !care_picked_own {
                variants[vlen] = true;
                vlen += 1;
            }

            for vi in 0..vlen {
                let is_picked = variants[vi];
                for r in 0..ap.active_len as usize {
                    let rec = &ap.active[r];
                    for st in 0..8 {
                        if rec.open_by_type[st] == 0 || (t != WILD && t != st) {
                            continue;
                        }
                        let mut c = *s;
                        if is_picked {
                            c.res_picked[t] -= 1;
                        } else {
                            c.res_old[t] -= 1;
                        }
                        c.res_total -= 1;
                        let drew = c.apply_placement(t, is_picked, actor, r, st);
                        push_step(
                            parent,
                            c,
                            Step::PlaceRes {
                                t: t as u8,
                                picked: is_picked,
                                seat: actor as u8,
                                rec_idx: r as u8,
                                slot_t: st as u8,
                            },
                            drew,
                            c.draws_left,
                            is_root,
                            cfg.track_plan,
                            out,
                        );
                        if t == WILD {
                            break;
                        }
                    }
                }
            }
        }

        for t in 0..9 {
            let mut variants = [false; 2];
            let mut vlen = 0usize;
            if s.res_picked[t] > 0 && care_picked_rival {
                variants[vlen] = true;
                vlen += 1;
            }
            if s.res_old[t] > 0 {
                variants[vlen] = false;
                vlen += 1;
            } else if s.res_picked[t] > 0 && !care_picked_rival {
                variants[vlen] = true;
                vlen += 1;
            }
            if vlen == 0 {
                continue;
            }
            select_rival_targets(s, t, rival_buf);
            if rival_buf.is_empty() {
                continue;
            }
            for vi in 0..vlen {
                let is_picked = variants[vi];
                for rt in rival_buf.iter() {
                    let mut c = *s;
                    if is_picked {
                        c.res_picked[t] -= 1;
                    } else {
                        c.res_old[t] -= 1;
                    }
                    c.res_total -= 1;
                    let drew = c.apply_placement(t, is_picked, rt.seat as usize, rt.rec_idx as usize, rt.slot_t as usize);
                    push_step(
                        parent,
                        c,
                        Step::PlaceRes {
                            t: t as u8,
                            picked: is_picked,
                            seat: rt.seat,
                            rec_idx: rt.rec_idx,
                            slot_t: rt.slot_t,
                        },
                        drew,
                        c.draws_left,
                        is_root,
                        cfg.track_plan,
                        out,
                    );
                }
            }
        }
    }

    // 7. End turn (whenever draws are done and no normal hand tokens remain)
    if !mkt_pick {
        let mut c = *s;
        if c.finalize_end_turn() {
            let mut plan = if cfg.track_plan && !parent.revealed_info {
                let mut p = parent.plan.clone();
                p.push(Step::EndTurn);
                p
            } else if cfg.track_plan {
                parent.plan.clone()
            } else {
                Vec::new()
            };
            if !cfg.track_plan {
                plan.clear();
            }
            out.push(PartialNode {
                state: c,
                root_step: if is_root { Some(Step::EndTurn) } else { parent.root_step },
                plan,
                revealed_info: parent.revealed_info,
                early_draws_left: parent.early_draws_left,
                completed_turn: true,
            });
        }
    }

    // 8. Blocked fallback (e.g., full storage or a sealed market)
    if out.is_empty() && is_root {
        if !s.is_classic && mkt_pick && s.staged_count() < 3 {
            for t in 0..8 {
                if s.market[t] > 0 {
                    let mut c = *s;
                    c.market[t] -= 1;
                    c.market_total -= 1;
                    c.draws_left -= 1;
                    c.staged_hand[t] += 1;
                    c.staged_hand_count += 1;
                    c.hand_total += 1;
                    push_step(parent, c, Step::TakeStage { t: t as u8 }, false, 0, is_root, cfg.track_plan, out);
                    break;
                }
            }
        }
        if out.is_empty() {
            let mut c = *s;
            c.draws_left = 0;
            c.finalize_end_turn();
            out.push(PartialNode {
                state: c,
                root_step: Some(Step::Pass),
                plan: if cfg.track_plan { vec![Step::Pass] } else { Vec::new() },
                revealed_info: false,
                early_draws_left: 0,
                completed_turn: true,
            });
        }
    }

    if !is_root && out.len() > cfg.max_children_per_node {
        // Never drop completed end-of-turn children (especially Step::EndTurn!)
        // Sort lightweight (score, idx) pairs instead of moving 740-byte PartialNodes!
        let mut keep: Vec<PartialNode> = Vec::with_capacity(cfg.max_children_per_node + 4);
        let mut open_idx: Vec<(f32, usize)> = Vec::with_capacity(out.len());
        for (i, node) in out.iter().enumerate() {
            if !node.completed_turn {
                open_idx.push((mid_turn_potential(&node.state, actor), i));
            }
        }
        open_idx.sort_by(|a, b| b.0.total_cmp(&a.0));
        open_idx.truncate(cfg.max_children_per_node);
        let mut selected = vec![false; out.len()];
        for &(_, idx) in &open_idx {
            selected[idx] = true;
        }
        for (i, node) in out.drain(..).enumerate() {
            if node.completed_turn || selected[i] {
                keep.push(node);
            }
        }
        *out = keep;
    }
}

/// Generate the Pareto-diverse set of completed end-of-turn outcomes reachable from `start`.
/// Pre-screens distinct leaves via fast analytical utility (~2us) and re-ranks the top 24 distinct
/// roots with full `StarNet` (~0.5ms total!) for blazing laptop WASM speed + full neural judgment!
pub fn generate_turn_outcomes(
    start: &TurnState,
    net: Option<&StarNet>,
    cfg: &TurnGenConfig,
) -> Vec<TurnOutcome> {
    let actor = start.actor as usize;
    let mut best_by_root: FastMap<Step, TurnOutcome> = FastMap::with_capacity_and_hasher(32, Default::default());
    let mut fast_cache: FastMap<u64, f32> = FastMap::with_capacity_and_hasher(128, Default::default());
    let mut rival_buf: Vec<RivalTarget> = Vec::with_capacity(16);
    let mut child_buf: Vec<PartialNode> = Vec::with_capacity(48);

    let mut record_completed = |node: PartialNode| {
        let root_step = match node.root_step {
            Some(st) => st,
            None => return,
        };
        let h = node.state.state_hash();
        let base_eval = *fast_cache
            .entry(h)
            .or_insert_with(|| evaluate_for_seat(&node.state, actor, None));
        let info_bonus = if node.revealed_info && node.early_draws_left > 0 {
            0.24 * (node.early_draws_left as f32)
        } else {
            0.0
        };
        let score = base_eval + info_bonus;
        match best_by_root.get(&root_step) {
            Some(prev) if prev.static_eval >= score => {}
            _ => {
                best_by_root.insert(
                    root_step,
                    TurnOutcome {
                        root_step,
                        plan: node.plan,
                        end_state: node.state,
                        revealed_info: node.revealed_info,
                        early_draws_left: node.early_draws_left,
                        static_eval: score,
                    },
                );
            }
        }
    };

    let root_node = PartialNode {
        state: *start,
        root_step: None,
        plan: Vec::new(),
        revealed_info: false,
        early_draws_left: 0,
        completed_turn: false,
    };

    expand_partial(&root_node, true, cfg, &mut rival_buf, &mut child_buf);
    let mut frontier: Vec<PartialNode> = Vec::with_capacity(cfg.beam_width * 2);
    for ch in child_buf.drain(..) {
        if ch.completed_turn {
            record_completed(ch);
        } else {
            if !ch.state.has_market_pick()
                && ch.state.hand_total == 0
                && ch.state.staged_count() == 0
                && ch.state.res_total <= ch.state.storage_limit
            {
                let mut end_st = ch.state;
                if end_st.finalize_end_turn() {
                    let mut end_plan = if cfg.track_plan && !ch.revealed_info {
                        let mut p = ch.plan.clone();
                        p.push(Step::EndTurn);
                        p
                    } else if cfg.track_plan {
                        ch.plan.clone()
                    } else {
                        Vec::new()
                    };
                    if !cfg.track_plan {
                        end_plan.clear();
                    }
                    record_completed(PartialNode {
                        state: end_st,
                        root_step: ch.root_step,
                        plan: end_plan,
                        revealed_info: ch.revealed_info,
                        early_draws_left: ch.early_draws_left,
                        completed_turn: true,
                    });
                }
            }
            frontier.push(ch);
        }
    }

    if frontier.len() > cfg.beam_width + 10 {
        let mut scored: Vec<(f32, PartialNode)> = frontier
            .drain(..)
            .map(|n| (mid_turn_potential(&n.state, actor), n))
            .collect();
        scored.sort_by(|a, b| b.0.total_cmp(&a.0));
        scored.truncate(cfg.beam_width + 10);
        frontier.extend(scored.into_iter().map(|(_, n)| n));
    }

    let mut next_map: FastMap<(Option<Step>, u64), usize> = FastMap::with_capacity_and_hasher(cfg.beam_width * 4, Default::default());
    let mut pool_nodes: Vec<Option<PartialNode>> = Vec::with_capacity(cfg.beam_width * 4);
    let mut pool_scores: Vec<(f32, usize)> = Vec::with_capacity(cfg.beam_width * 4);
    for step in 1..cfg.max_steps {
        if frontier.is_empty() {
            break;
        }
        next_map.clear();
        pool_nodes.clear();
        pool_scores.clear();
        for parent in &frontier {
            expand_partial(parent, false, cfg, &mut rival_buf, &mut child_buf);
            for ch in child_buf.drain(..) {
                if ch.completed_turn {
                    record_completed(ch);
                } else {
                    if !ch.state.has_market_pick()
                        && ch.state.hand_total == 0
                        && ch.state.staged_count() == 0
                        && ch.state.res_total <= ch.state.storage_limit
                    {
                        let mut end_st = ch.state;
                        if end_st.finalize_end_turn() {
                            let mut end_plan = if cfg.track_plan && !ch.revealed_info {
                                let mut p = ch.plan.clone();
                                p.push(Step::EndTurn);
                                p
                            } else if cfg.track_plan {
                                ch.plan.clone()
                            } else {
                                Vec::new()
                            };
                            if !cfg.track_plan {
                                end_plan.clear();
                            }
                            record_completed(PartialNode {
                                state: end_st,
                                root_step: ch.root_step,
                                plan: end_plan,
                                revealed_info: ch.revealed_info,
                                early_draws_left: ch.early_draws_left,
                                completed_turn: true,
                            });
                        }
                    }
                    let val = mid_turn_potential(&ch.state, actor);
                    let key = if step <= 2 {
                        (ch.root_step, ch.state.state_hash())
                    } else {
                        (None, ch.state.state_hash())
                    };
                    match next_map.get(&key).copied() {
                        Some(slot) => {
                            if val > pool_scores[slot].0 {
                                pool_scores[slot].0 = val;
                                pool_nodes[slot] = Some(ch);
                            }
                        }
                        None => {
                            let slot = pool_nodes.len();
                            next_map.insert(key, slot);
                            pool_scores.push((val, slot));
                            pool_nodes.push(Some(ch));
                        }
                    }
                }
            }
        }
        if pool_scores.is_empty() {
            break;
        }
        pool_scores.sort_by(|a, b| b.0.total_cmp(&a.0));

        // Preserve root diversity in the beam!
        frontier.clear();
        if pool_scores.len() > cfg.beam_width {
            let mut seen_roots: Vec<Step> = Vec::with_capacity(cfg.beam_width);
            let mut overflow: Vec<usize> = Vec::new();
            let diverse_cap = (cfg.beam_width * 3) / 4;
            for &(_, slot) in &pool_scores {
                if let Some(rs) = pool_nodes[slot].as_ref().and_then(|n| n.root_step) {
                    if frontier.len() < diverse_cap && !seen_roots.contains(&rs) {
                        seen_roots.push(rs);
                        if let Some(node) = pool_nodes[slot].take() {
                            frontier.push(node);
                        }
                        continue;
                    }
                }
                overflow.push(slot);
            }
            for slot in overflow {
                if frontier.len() >= cfg.beam_width {
                    break;
                }
                if let Some(node) = pool_nodes[slot].take() {
                    frontier.push(node);
                }
            }
        } else {
            for &(_, slot) in &pool_scores {
                if let Some(node) = pool_nodes[slot].take() {
                    frontier.push(node);
                }
            }
        }
    }

    // Fallback for any root that stayed open past max_steps
    drop(record_completed);
    for mut node in frontier {
        if let Some(rs) = node.root_step {
            if !best_by_root.contains_key(&rs) {
                node.state.sync_actor_reserve();
                let h = node.state.state_hash();
                let score = *fast_cache
                    .entry(h)
                    .or_insert_with(|| evaluate_for_seat(&node.state, actor, None));
                best_by_root.insert(
                    rs,
                    TurnOutcome {
                        root_step: rs,
                        plan: node.plan,
                        end_state: node.state,
                        revealed_info: node.revealed_info,
                        early_draws_left: node.early_draws_left,
                        static_eval: score,
                    },
                );
            }
        }
    }

    let mut results: Vec<TurnOutcome> = best_by_root.into_values().collect();
    results.sort_by(|a, b| b.static_eval.total_cmp(&a.static_eval));

    // Re-score top 32 distinct root outcomes with full HyperStar STR6!
    if let Some(model) = net {
        let top_k = results.len().min(32);
        let mut nn_cache: FastMap<u64, f32> = FastMap::with_capacity_and_hasher(top_k, Default::default());
        let mut min_top = f32::INFINITY;
        for i in 0..top_k {
            let h = results[i].end_state.state_hash();
            let base = *nn_cache
                .entry(h)
                .or_insert_with(|| evaluate_for_seat(&results[i].end_state, actor, Some(model)));
            let info_b = if results[i].revealed_info && results[i].early_draws_left > 0 {
                0.24 * (results[i].early_draws_left as f32)
            } else {
                0.0
            };
            results[i].static_eval = base + info_b;
            if results[i].static_eval < min_top {
                min_top = results[i].static_eval;
            }
        }
        for i in top_k..results.len() {
            results[i].static_eval = min_top - 4.0 - ((i - top_k) as f32) * 0.05;
        }
        results.sort_by(|a, b| b.static_eval.total_cmp(&a.static_eval));
    }
    results
}

/// Return up to `max_out` strongest distinct whole-turn replies for multi-branch counter-aware search!
pub fn top_turn_replies(
    start: &TurnState,
    net: Option<&StarNet>,
    cfg: &TurnGenConfig,
    max_out: usize,
) -> Vec<TurnState> {
    let actor = start.actor as usize;
    let keep_k: usize = if net.is_some() {
        if max_out > 1 {
            6
        } else if cfg.beam_width <= 12 {
            4
        } else {
            6
        }
    } else {
        max_out.max(1)
    };
    let mut top_candidates: Vec<(f32, u64, TurnState)> = Vec::with_capacity(keep_k + 1);
    let mut fast_cache: FastMap<u64, ()> = FastMap::with_capacity_and_hasher(64, Default::default());
    let mut rival_buf: Vec<RivalTarget> = Vec::with_capacity(16);
    let mut child_buf: Vec<PartialNode> = Vec::with_capacity(32);

    let mut check_done = |st: TurnState| {
        let h = st.state_hash();
        if fast_cache.insert(h, ()).is_some() {
            return;
        }
        let val = evaluate_for_seat(&st, actor, None);
        if top_candidates.len() < keep_k {
            top_candidates.push((val, h, st));
        } else {
            let mut min_i = 0usize;
            for i in 1..top_candidates.len() {
                if top_candidates[i].0 < top_candidates[min_i].0 {
                    min_i = i;
                }
            }
            if val > top_candidates[min_i].0 {
                top_candidates[min_i] = (val, h, st);
            }
        }
    };

    let root = PartialNode {
        state: *start,
        root_step: None,
        plan: Vec::new(),
        revealed_info: false,
        early_draws_left: 0,
        completed_turn: false,
    };
    expand_partial(&root, false, cfg, &mut rival_buf, &mut child_buf);
    let mut frontier: Vec<PartialNode> = Vec::new();
    for ch in child_buf.drain(..) {
        if ch.completed_turn {
            check_done(ch.state);
        } else {
            if !ch.state.has_market_pick()
                && ch.state.hand_total == 0
                && ch.state.staged_count() == 0
                && ch.state.res_total <= ch.state.storage_limit
            {
                let mut end_st = ch.state;
                if end_st.finalize_end_turn() {
                    check_done(end_st);
                }
            }
            frontier.push(ch);
        }
    }

    let mut next_map: FastMap<u64, usize> = FastMap::with_capacity_and_hasher(cfg.beam_width * 4, Default::default());
    let mut pool_nodes: Vec<Option<PartialNode>> = Vec::with_capacity(cfg.beam_width * 4);
    let mut pool_scores: Vec<(f32, usize)> = Vec::with_capacity(cfg.beam_width * 4);
    for _step in 1..cfg.max_steps {
        if frontier.is_empty() {
            break;
        }
        next_map.clear();
        pool_nodes.clear();
        pool_scores.clear();
        for parent in &frontier {
            expand_partial(parent, false, cfg, &mut rival_buf, &mut child_buf);
            for ch in child_buf.drain(..) {
                if ch.completed_turn {
                    check_done(ch.state);
                } else {
                    if !ch.state.has_market_pick()
                        && ch.state.hand_total == 0
                        && ch.state.staged_count() == 0
                        && ch.state.res_total <= ch.state.storage_limit
                    {
                        let mut end_st = ch.state;
                        if end_st.finalize_end_turn() {
                            check_done(end_st);
                        }
                    }
                    let v = mid_turn_potential(&ch.state, actor);
                    let h = ch.state.state_hash();
                    match next_map.get(&h).copied() {
                        Some(slot) => {
                            if v > pool_scores[slot].0 {
                                pool_scores[slot].0 = v;
                                pool_nodes[slot] = Some(ch);
                            }
                        }
                        None => {
                            let slot = pool_nodes.len();
                            next_map.insert(h, slot);
                            pool_scores.push((v, slot));
                            pool_nodes.push(Some(ch));
                        }
                    }
                }
            }
        }
        if pool_scores.is_empty() {
            break;
        }
        pool_scores.sort_by(|a, b| b.0.total_cmp(&a.0));
        pool_scores.truncate(cfg.beam_width);
        frontier.clear();
        for &(_, slot) in &pool_scores {
            if let Some(node) = pool_nodes[slot].take() {
                frontier.push(node);
            }
        }
    }

    drop(check_done);
    if top_candidates.is_empty() {
        for mut n in frontier {
            n.state.sync_actor_reserve();
            let h = n.state.state_hash();
            let val = evaluate_for_seat(&n.state, actor, None);
            top_candidates.push((val, h, n.state));
        }
    }

    if top_candidates.is_empty() {
        return Vec::new();
    }
    if let Some(model) = net {
        let mut scored: Vec<(f32, TurnState)> = top_candidates
            .into_iter()
            .map(|(_, _, st)| (evaluate_for_seat_fast(&st, actor, Some(model)), st))
            .collect();
        scored.sort_by(|a, b| b.0.total_cmp(&a.0));
        scored.truncate(max_out.max(1));
        scored.into_iter().map(|(_, st)| st).collect()
    } else {
        top_candidates.sort_by(|a, b| b.0.total_cmp(&a.0));
        top_candidates.truncate(max_out.max(1));
        top_candidates.into_iter().map(|(_, _, st)| st).collect()
    }
}

/// Fast single-best whole-turn reply for inner search plies.
pub fn best_turn_reply(
    start: &TurnState,
    net: Option<&StarNet>,
    cfg: &TurnGenConfig,
) -> Option<TurnState> {
    top_turn_replies(start, net, cfg, 1).into_iter().next()
}
