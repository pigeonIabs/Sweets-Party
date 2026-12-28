use crate::data::{score_guest, NUM_GUESTS};
use crate::state::{FastRng, MAX_PLAYERS};

/// Exact Party Guest Draft state matching `development/web/src/game/guestDraft.ts`
/// including unique-guest-per-player constraints and pack-aware deck reconstruction!
#[derive(Clone, Debug)]
pub struct PartyState {
    pub num_players: usize,
    pub scores: [i32; MAX_PLAYERS],
    pub color_counts: [[u8; 4]; MAX_PLAYERS],
    pub owned_masks: [u32; MAX_PLAYERS], // bit g = player already invited guest g
    pub open_guests: Vec<u8>,            // 0..=3 currently open visible guest IDs (0..19)
    pub queue: Vec<u8>,                  // remaining drafting seats starting at index 0
    pub top_pack: Vec<u8>,               // unseen cards in current active 20-card pack
    pub later_packs: usize,              // number of subsequent full 20-card packs
    pub ally_mask: u8,                   // optional boss team bitmask (0 = FFA)
}

#[derive(Clone, Copy, Debug)]
pub struct PartyRankedChoice {
    pub choice_idx: i32, // 0..open_guests.len()-1, or -1 for blind
    pub win_prob: f32,
    pub expected_margin: f32,
}

#[derive(Clone, Copy)]
struct MultiOutcome {
    wins: [f32; MAX_PLAYERS],
    margins: [f32; MAX_PLAYERS],
}

impl MultiOutcome {
    const ZERO: Self = Self {
        wins: [0.0; MAX_PLAYERS],
        margins: [0.0; MAX_PLAYERS],
    };
}

fn terminal_outcome(scores: &[i32; MAX_PLAYERS], n: usize, ally_mask: u8) -> MultiOutcome {
    let mut wins = [0.0_f32; MAX_PLAYERS];
    let mut margins = [0.0_f32; MAX_PLAYERS];
    let mut best = i32::MIN;
    let mut second = i32::MIN;
    let mut count = 0;
    for p in 0..n {
        let sc = scores[p];
        if sc > best {
            second = best;
            best = sc;
            count = 1;
        } else if sc == best {
            count += 1;
        } else if sc > second {
            second = sc;
        }
    }
    let share = 1.0 / (count.max(1) as f32);
    for p in 0..n {
        if scores[p] == best {
            wins[p] = share;
            margins[p] = if count > 1 { 0.0 } else { (best - second) as f32 };
        } else {
            wins[p] = 0.0;
            margins[p] = (scores[p] - best) as f32;
        }
    }
    if ally_mask != 0 {
        let mut team_win = 0.0_f32;
        let mut team_best = i32::MIN;
        let mut hero_best = i32::MIN;
        for p in 0..n {
            if (ally_mask & (1 << p)) != 0 {
                team_win += wins[p];
                team_best = team_best.max(scores[p]);
            } else {
                hero_best = hero_best.max(scores[p]);
            }
        }
        for p in 0..n {
            if (ally_mask & (1 << p)) != 0 {
                wins[p] = team_win;
                margins[p] = (team_best - hero_best) as f32;
            }
        }
    }
    MultiOutcome { wins, margins }
}

#[inline(always)]
fn is_better(a: &MultiOutcome, b: &MultiOutcome, seat: usize) -> bool {
    let dw = a.wins[seat] - b.wins[seat];
    dw > 1e-6 || (dw.abs() <= 1e-6 && a.margins[seat] > b.margins[seat] + 1e-6)
}

/// Insert `card` into sorted small array `vis[0..len]` (max 3 elements, zero heap alloc!)
#[inline(always)]
fn insert_sorted3(rem: [u8; 3], rem_len: usize, card: u8) -> ([u8; 3], usize) {
    let mut out = rem;
    let mut i = rem_len;
    while i > 0 && out[i - 1] > card {
        out[i] = out[i - 1];
        i -= 1;
    }
    out[i] = card;
    (out, rem_len + 1)
}

#[inline(always)]
fn remove_at3(vis: [u8; 3], len: usize, idx: usize) -> ([u8; 3], usize) {
    let mut out = [0u8; 3];
    let mut o = 0usize;
    for i in 0..len {
        if i != idx {
            out[o] = vis[i];
            o += 1;
        }
    }
    (out, o)
}

const PARTY_TT_BITS: usize = 16;
const PARTY_TT_SIZE: usize = 1 << PARTY_TT_BITS; // 65,536 entries (zero-init BSS, O(1) gen-clear!)
const PARTY_TT_MASK: usize = PARTY_TT_SIZE - 1;

#[inline(always)]
fn acc_outcome(acc_w: &mut [f32; MAX_PLAYERS], acc_m: &mut [f32; MAX_PLAYERS], sub: &MultiOutcome, prob: f32, n: usize) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let pv = f32x4_splat(prob);
        let aw = acc_w.as_mut_ptr();
        let am = acc_m.as_mut_ptr();
        let sw = sub.wins.as_ptr();
        let sm = sub.margins.as_ptr();
        v128_store(aw as *mut v128, f32x4_add(v128_load(aw as *const v128), f32x4_mul(v128_load(sw as *const v128), pv)));
        v128_store(am as *mut v128, f32x4_add(v128_load(am as *const v128), f32x4_mul(v128_load(sm as *const v128), pv)));
        if n > 4 {
            v128_store(aw.add(4) as *mut v128, f32x4_add(v128_load(aw.add(4) as *const v128), f32x4_mul(v128_load(sw.add(4) as *const v128), pv)));
            v128_store(am.add(4) as *mut v128, f32x4_add(v128_load(am.add(4) as *const v128), f32x4_mul(v128_load(sm.add(4) as *const v128), pv)));
        }
        return;
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for p in 0..n {
        acc_w[p] += sub.wins[p] * prob;
        acc_m[p] += sub.margins[p] * prob;
    }
}

#[cfg(target_arch = "wasm32")]
static mut PARTY_TT_KEYS: [u64; PARTY_TT_SIZE] = [0u64; PARTY_TT_SIZE];
#[cfg(target_arch = "wasm32")]
static mut PARTY_TT_GEN: [u32; PARTY_TT_SIZE] = [0u32; PARTY_TT_SIZE];
#[cfg(target_arch = "wasm32")]
static mut PARTY_TT_VALS: [MultiOutcome; PARTY_TT_SIZE] = [MultiOutcome::ZERO; PARTY_TT_SIZE];
#[cfg(target_arch = "wasm32")]
static mut PARTY_TT_CUR_GEN: u32 = 0;

/// Zero-allocation exact Expectimax solver with O(1)-cleared BSS transposition table and bitmask CTZ loops!
fn solve_exact_party(
    st: &PartyState,
    card_pts: &[[i32; NUM_GUESTS]; MAX_PLAYERS],
    choices: &[i32],
) -> Vec<(f32, f32)> {
    let n = st.num_players;
    let root_seat = st.queue[0] as usize;
    let mut scores = st.scores;
    let mut owned = st.owned_masks;

    #[cfg(not(target_arch = "wasm32"))]
    let mut tt_keys_vec = vec![0u64; PARTY_TT_SIZE];
    #[cfg(not(target_arch = "wasm32"))]
    let mut tt_gen_vec = vec![0u32; PARTY_TT_SIZE];
    #[cfg(not(target_arch = "wasm32"))]
    let mut tt_vals_vec = vec![MultiOutcome::ZERO; PARTY_TT_SIZE];

    #[cfg(target_arch = "wasm32")]
    let (tt_keys, tt_gen, tt_vals, cur_gen): (&mut [u64], &mut [u32], &mut [MultiOutcome], u32) = unsafe {
        PARTY_TT_CUR_GEN = PARTY_TT_CUR_GEN.wrapping_add(1);
        if PARTY_TT_CUR_GEN == 0 {
            core::ptr::write_bytes(&raw mut PARTY_TT_GEN as *mut u32, 0, PARTY_TT_SIZE);
            PARTY_TT_CUR_GEN = 1;
        }
        (
            core::slice::from_raw_parts_mut(&raw mut PARTY_TT_KEYS as *mut u64, PARTY_TT_SIZE),
            core::slice::from_raw_parts_mut(&raw mut PARTY_TT_GEN as *mut u32, PARTY_TT_SIZE),
            core::slice::from_raw_parts_mut(&raw mut PARTY_TT_VALS as *mut MultiOutcome, PARTY_TT_SIZE),
            PARTY_TT_CUR_GEN,
        )
    };
    #[cfg(not(target_arch = "wasm32"))]
    let (tt_keys, tt_gen, tt_vals, cur_gen): (&mut [u64], &mut [u32], &mut [MultiOutcome], u32) =
        (&mut tt_keys_vec, &mut tt_gen_vec, &mut tt_vals_vec, 1);

    #[inline(always)]
    fn hash_node(
        step: usize,
        vis: &[u8; 3],
        vis_len: usize,
        counts: &[u8; NUM_GUESTS],
        pool_mask: u32,
        pool_len: usize,
        scores: &[i32; MAX_PLAYERS],
        owned: &[u32; MAX_PLAYERS],
        n: usize,
    ) -> u64 {
        let mut h: u64 = 0xcbf29ce484222325 ^ (step as u64);
        let mut vm: u64 = 0;
        for i in 0..vis_len {
            vm = (vm << 5) | (vis[i] as u64 + 1);
        }
        h = (h ^ vm).wrapping_mul(0x100000001b3);
        if pool_mask.count_ones() as usize == pool_len {
            h = (h ^ (pool_mask as u64)).wrapping_mul(0x100000001b3);
        } else {
            let mut m = pool_mask;
            while m != 0 {
                let g = m.trailing_zeros() as usize;
                m &= m - 1;
                h = (h ^ (((g as u64) << 4) | (counts[g] as u64))).wrapping_mul(0x100000001b3);
            }
        }
        for p in 0..n {
            h = (h ^ (((scores[p] as u32 as u64) << 24) | (owned[p] as u64))).wrapping_mul(0x100000001b3);
        }
        h
    }

    #[allow(clippy::too_many_arguments)]
    fn expectimax(
        step: usize,
        vis: [u8; 3],
        vis_len: usize,
        counts: &mut [u8; NUM_GUESTS],
        pool_mask: u32,
        pool_len: usize,
        later: usize,
        queue: &[u8],
        scores: &mut [i32; MAX_PLAYERS],
        owned: &mut [u32; MAX_PLAYERS],
        card_pts: &[[i32; NUM_GUESTS]; MAX_PLAYERS],
        n: usize,
        ally_mask: u8,
        tt_keys: &mut [u64],
        tt_gen: &mut [u32],
        tt_vals: &mut [MultiOutcome],
        cur_gen: u32,
    ) -> MultiOutcome {
        let actor = queue[step] as usize;
        let is_last = step + 1 == queue.len();

        let mut fresh_counts = [1u8; NUM_GUESTS];
        let (cur_counts, cur_mask, cur_len, next_later): (&mut [u8; NUM_GUESTS], u32, usize, usize) = if pool_len > 0 {
            (counts, pool_mask, pool_len, later)
        } else if later > 0 {
            (&mut fresh_counts, (1u32 << NUM_GUESTS) - 1, NUM_GUESTS, later - 1)
        } else {
            (counts, 0, 0, 0)
        };

        let key = hash_node(step, &vis, vis_len, cur_counts, cur_mask, cur_len, scores, owned, n);
        let slot = ((key ^ (key >> 17)) as usize) & PARTY_TT_MASK;
        if tt_gen[slot] == cur_gen && tt_keys[slot] == key {
            return tt_vals[slot];
        }

        let mut best: Option<MultiOutcome> = None;
        let actor_owned = owned[actor];

        // 1. Open visible choices
        for vi in 0..vis_len {
            let card = vis[vi];
            if (actor_owned & (1 << card)) != 0 {
                continue;
            }
            let pts = card_pts[actor][card as usize];
            scores[actor] += pts;
            owned[actor] |= 1 << card;
            let out = if is_last {
                terminal_outcome(scores, n, ally_mask)
            } else {
                let (rem_vis, rem_len) = remove_at3(vis, vis_len, vi);
                if cur_len == 0 {
                    expectimax(
                        step + 1, rem_vis, rem_len, cur_counts, 0, 0, 0,
                        queue, scores, owned, card_pts, n, ally_mask, tt_keys, tt_gen, tt_vals, cur_gen,
                    )
                } else {
                    let mut acc_w = [0.0_f32; MAX_PLAYERS];
                    let mut acc_m = [0.0_f32; MAX_PLAYERS];
                    let inv_len = 1.0_f32 / (cur_len as f32);
                    let mut m = cur_mask;
                    while m != 0 {
                        let g = m.trailing_zeros() as usize;
                        m &= m - 1;
                        let cnt = cur_counts[g];
                        let prob = (cnt as f32) * inv_len;
                        let (next_vis, next_vlen) = insert_sorted3(rem_vis, rem_len, g as u8);
                        cur_counts[g] = cnt - 1;
                        let next_mask = if cnt == 1 { cur_mask & !(1u32 << g) } else { cur_mask };
                        let sub = expectimax(
                            step + 1, next_vis, next_vlen, cur_counts, next_mask, cur_len - 1, next_later,
                            queue, scores, owned, card_pts, n, ally_mask, tt_keys, tt_gen, tt_vals, cur_gen,
                        );
                        cur_counts[g] = cnt;
                        acc_outcome(&mut acc_w, &mut acc_m, &sub, prob, n);
                    }
                    MultiOutcome { wins: acc_w, margins: acc_m }
                }
            };
            scores[actor] -= pts;
            owned[actor] = actor_owned;
            if best.as_ref().map_or(true, |b| is_better(&out, b, actor)) {
                best = Some(out);
            }
        }

        // 2. Blind draw from eligible pool
        let elig_mask = cur_mask & !actor_owned;
        if elig_mask != 0 {
            let mut eligible_len = 0usize;
            if cur_mask.count_ones() as usize == cur_len {
                eligible_len = elig_mask.count_ones() as usize;
            } else {
                let mut m = elig_mask;
                while m != 0 {
                    let g = m.trailing_zeros() as usize;
                    m &= m - 1;
                    eligible_len += cur_counts[g] as usize;
                }
            }
            let mut acc_w = [0.0_f32; MAX_PLAYERS];
            let mut acc_m = [0.0_f32; MAX_PLAYERS];
            let inv_elig = 1.0_f32 / (eligible_len as f32);
            let mut m = elig_mask;
            while m != 0 {
                let g = m.trailing_zeros() as usize;
                m &= m - 1;
                let cnt = cur_counts[g];
                let prob = (cnt as f32) * inv_elig;
                let pts = card_pts[actor][g];
                scores[actor] += pts;
                owned[actor] = actor_owned | (1 << g);
                let sub = if is_last {
                    terminal_outcome(scores, n, ally_mask)
                } else {
                    cur_counts[g] = cnt - 1;
                    let next_mask = if cnt == 1 { cur_mask & !(1u32 << g) } else { cur_mask };
                    let s = expectimax(
                        step + 1, vis, vis_len, cur_counts, next_mask, cur_len - 1, next_later,
                        queue, scores, owned, card_pts, n, ally_mask, tt_keys, tt_gen, tt_vals, cur_gen,
                    );
                    cur_counts[g] = cnt;
                    s
                };
                scores[actor] -= pts;
                owned[actor] = actor_owned;
                acc_outcome(&mut acc_w, &mut acc_m, &sub, prob, n);
            }
            let blind_out = MultiOutcome { wins: acc_w, margins: acc_m };
            if best.as_ref().map_or(true, |b| is_better(&blind_out, b, actor)) {
                best = Some(blind_out);
            }
        }

        let res = best.unwrap_or_else(|| terminal_outcome(scores, n, ally_mask));
        tt_gen[slot] = cur_gen;
        tt_keys[slot] = key;
        tt_vals[slot] = res;
        res
    }

    let mut init_vis = [0u8; 3];
    let init_vlen = st.open_guests.len().min(3);
    for i in 0..init_vlen {
        init_vis[i] = st.open_guests[i];
    }

    let (mut counts, init_mask, all_len, next_later): ([u8; NUM_GUESTS], u32, usize, usize) = if !st.top_pack.is_empty() {
        let mut c = [0u8; NUM_GUESTS];
        let mut m = 0u32;
        for &g in &st.top_pack {
            c[g as usize] += 1;
            m |= 1u32 << g;
        }
        (c, m, st.top_pack.len(), st.later_packs)
    } else if st.later_packs > 0 {
        ([1u8; NUM_GUESTS], (1u32 << NUM_GUESTS) - 1, NUM_GUESTS, st.later_packs - 1)
    } else {
        ([0u8; NUM_GUESTS], 0, 0, 0)
    };

    let root_owned = owned[root_seat];
    let elig_mask = init_mask & !root_owned;
    let mut elig_len = 0usize;
    {
        let mut m = elig_mask;
        while m != 0 {
            let g = m.trailing_zeros() as usize;
            m &= m - 1;
            elig_len += counts[g] as usize;
        }
    }
    let is_last = st.queue.len() == 1;

    let mut results = Vec::with_capacity(choices.len());
    for &choice in choices {
        let out = if choice < 0 {
            if elig_len == 0 {
                terminal_outcome(&scores, n, st.ally_mask)
            } else {
                let mut acc_w = [0.0_f32; MAX_PLAYERS];
                let mut acc_m = [0.0_f32; MAX_PLAYERS];
                let inv_elig = 1.0_f32 / (elig_len as f32);
                let mut m = elig_mask;
                while m != 0 {
                    let g = m.trailing_zeros() as usize;
                    m &= m - 1;
                    let cnt = counts[g];
                    let prob = (cnt as f32) * inv_elig;
                    let pts = card_pts[root_seat][g];
                    scores[root_seat] += pts;
                    owned[root_seat] = root_owned | (1 << g);
                    let sub = if is_last {
                        terminal_outcome(&scores, n, st.ally_mask)
                    } else {
                        counts[g] = cnt - 1;
                        let next_mask = if cnt == 1 { init_mask & !(1u32 << g) } else { init_mask };
                        let s = expectimax(
                            1, init_vis, init_vlen, &mut counts, next_mask, all_len - 1, next_later,
                            &st.queue, &mut scores, &mut owned, card_pts, n, st.ally_mask,
                            tt_keys, tt_gen, tt_vals, cur_gen,
                        );
                        counts[g] = cnt;
                        s
                    };
                    scores[root_seat] -= pts;
                    owned[root_seat] = root_owned;
                    acc_outcome(&mut acc_w, &mut acc_m, &sub, prob, n);
                }
                MultiOutcome { wins: acc_w, margins: acc_m }
            }
        } else {
            let vi = choice as usize;
            let card = init_vis[vi];
            let pts = card_pts[root_seat][card as usize];
            scores[root_seat] += pts;
            owned[root_seat] = root_owned | (1 << card);
            let out = if is_last {
                terminal_outcome(&scores, n, st.ally_mask)
            } else {
                let (rem_vis, rem_len) = remove_at3(init_vis, init_vlen, vi);
                if all_len == 0 {
                    expectimax(
                        1, rem_vis, rem_len, &mut counts, 0, 0, 0,
                        &st.queue, &mut scores, &mut owned, card_pts, n, st.ally_mask,
                        tt_keys, tt_gen, tt_vals, cur_gen,
                    )
                } else {
                    let mut acc_w = [0.0_f32; MAX_PLAYERS];
                    let mut acc_m = [0.0_f32; MAX_PLAYERS];
                    let inv_all = 1.0_f32 / (all_len as f32);
                    let mut m = init_mask;
                    while m != 0 {
                        let g = m.trailing_zeros() as usize;
                        m &= m - 1;
                        let cnt = counts[g];
                        let prob = (cnt as f32) * inv_all;
                        let (next_vis, next_vlen) = insert_sorted3(rem_vis, rem_len, g as u8);
                        counts[g] = cnt - 1;
                        let next_mask = if cnt == 1 { init_mask & !(1u32 << g) } else { init_mask };
                        let sub = expectimax(
                            1, next_vis, next_vlen, &mut counts, next_mask, all_len - 1, next_later,
                            &st.queue, &mut scores, &mut owned, card_pts, n, st.ally_mask,
                            tt_keys, tt_gen, tt_vals, cur_gen,
                        );
                        counts[g] = cnt;
                        acc_outcome(&mut acc_w, &mut acc_m, &sub, prob, n);
                    }
                    MultiOutcome { wins: acc_w, margins: acc_m }
                }
            };
            scores[root_seat] -= pts;
            owned[root_seat] = root_owned;
            out
        };
        results.push((out.wins[root_seat], out.margins[root_seat]));
    }
    results
}

/// Rank all legal Party Guest Draft choices (visible open cards + blind draw).
pub fn rank_party_choices(
    st: &PartyState,
    allow_blind: bool,
    samples: usize,
    seed: u64,
) -> Vec<PartyRankedChoice> {
    if st.queue.is_empty() {
        return Vec::new();
    }
    let n = st.num_players;
    let root_seat = st.queue[0] as usize;

    let mut card_pts = [[0i32; NUM_GUESTS]; MAX_PLAYERS];
    for p in 0..n {
        for g in 0..NUM_GUESTS {
            card_pts[p][g] = score_guest(g, &st.color_counts[p]);
        }
    }

    let mut choices: Vec<i32> = Vec::with_capacity(4);
    for vi in 0..st.open_guests.len() {
        let g = st.open_guests[vi];
        if (st.owned_masks[root_seat] & (1 << g)) == 0 {
            choices.push(vi as i32);
        }
    }
    if allow_blind && (!st.top_pack.is_empty() || st.later_packs > 0) {
        choices.push(-1);
    }
    if choices.len() <= 1 {
        return choices
            .into_iter()
            .map(|c| PartyRankedChoice {
                choice_idx: c,
                win_prob: 0.5,
                expected_margin: 0.0,
            })
            .collect();
    }

    let pool_len = st.top_pack.len() + st.later_packs * NUM_GUESTS;
    let q_len = st.queue.len();
    if q_len <= 3
        || (q_len == 4 && pool_len <= 20)
        || (q_len == 5 && pool_len <= 13)
        || (q_len == 6 && pool_len <= 8)
    {
        let exact = solve_exact_party(st, &card_pts, &choices);
        let mut ranked: Vec<PartyRankedChoice> = choices
            .iter()
            .enumerate()
            .map(|(i, &c)| PartyRankedChoice {
                choice_idx: c,
                win_prob: exact[i].0,
                expected_margin: exact[i].1,
            })
            .collect();
        ranked.sort_by(|a, b| {
            let dw = b.win_prob - a.win_prob;
            if dw.abs() > 1e-6 {
                dw.total_cmp(&0.0)
            } else {
                b.expected_margin.total_cmp(&a.expected_margin)
            }
        });
        return ranked;
    }

    let mut rng = FastRng::new(seed ^ 0x9e3779b185ebca87);
    let mut wins = [0.0_f32; 4];
    let mut margins = [0.0_f32; 4];

    let total_deck_len = st.top_pack.len() + st.later_packs * NUM_GUESTS;
    let mut deck: Vec<u8> = vec![0; total_deck_len];
    let mut init_picks = [0u8; MAX_PLAYERS];
    for &s in &st.queue {
        init_picks[s as usize] += 1;
    }
    let mut init_vis = [0u8; 3];
    let init_vlen = st.open_guests.len().min(3);
    for i in 0..init_vlen {
        init_vis[i] = st.open_guests[i];
    }

    for sample in 0..samples {
        let mut off = 0usize;
        for &c in &st.top_pack {
            deck[off] = c;
            off += 1;
        }
        rng.shuffle(&mut deck[0..st.top_pack.len()]);
        for _ in 0..st.later_packs {
            let start = off;
            for g in 0..NUM_GUESTS as u8 {
                deck[off] = g;
                off += 1;
            }
            rng.shuffle(&mut deck[start..off]);
        }

        for (ri, &root_choice) in choices.iter().enumerate() {
            let mut scores = st.scores;
            let mut owned = st.owned_masks;
            let mut rem_picks = init_picks;
            let mut vis = init_vis;
            let mut vlen = init_vlen;
            let mut drawn = 0usize;

            for step in 0..st.queue.len() {
                let actor = st.queue[step] as usize;

                let sel: i32 = if step == 0 {
                    root_choice
                } else {
                    let mut blind_sum = 0.0_f32;
                    let mut blind_cnt = 0usize;
                    let a_own = owned[actor];
                    for &c in &deck[drawn..] {
                        if (a_own & (1 << c)) == 0 {
                            blind_sum += card_pts[actor][c as usize] as f32;
                            blind_cnt += 1;
                        }
                    }
                    let blind_mean = if blind_cnt > 0 {
                        blind_sum / (blind_cnt as f32)
                    } else {
                        -1e9
                    };

                    let mut next_rival: Option<usize> = None;
                    for k in (step + 1)..st.queue.len().min(step + 4) {
                        let s = st.queue[k] as usize;
                        if s != actor {
                            next_rival = Some(s);
                            break;
                        }
                    }
                    let mut best_rival_proj = f32::NEG_INFINITY;
                    let mut best_rival = 0usize;
                    let actor_proj = (scores[actor] as f32) + (rem_picks[actor] as f32) * blind_mean.max(0.0);
                    for p in 0..n {
                        if p == actor {
                            continue;
                        }
                        let mut p_sum = 0.0_f32;
                        let mut p_cnt = 0usize;
                        let p_own = owned[p];
                        for g in 0..NUM_GUESTS {
                            if (p_own & (1 << g)) == 0 {
                                p_sum += card_pts[p][g] as f32;
                                p_cnt += 1;
                            }
                        }
                        let p_ev = if p_cnt > 0 { p_sum / (p_cnt as f32) * 1.18 } else { 0.0 };
                        let proj = (scores[p] as f32) + (rem_picks[p] as f32) * p_ev;
                        if proj > best_rival_proj {
                            best_rival_proj = proj;
                            best_rival = p;
                        }
                    }

                    let is_last_pick = rem_picks[actor] == 1;
                    let mut max_fin = i32::MIN;
                    for p in 0..n {
                        if p != actor && rem_picks[p] == 0 && scores[p] > max_fin {
                            max_fin = scores[p];
                        }
                    }

                    let mut best_val = if is_last_pick && actor_proj < best_rival_proj - 1.0 && blind_cnt > 0 {
                        blind_mean + 0.55
                    } else {
                        blind_mean
                    };
                    let mut best_sel: i32 = -1;
                    let deny_w = if actor == root_seat {
                        0.55
                    } else if sample % 3 == 0 {
                        0.20
                    } else {
                        0.50
                    };

                    let nr_blind_mean = if let Some(nr) = next_rival {
                        let mut ns = 0.0_f32;
                        let mut nc = 0usize;
                        let nr_own = owned[nr];
                        for &c in &deck[drawn..] {
                            if (nr_own & (1 << c)) == 0 {
                                ns += card_pts[nr][c as usize] as f32;
                                nc += 1;
                            }
                        }
                        if nc > 0 { ns / (nc as f32) } else { 0.0 }
                    } else {
                        0.0
                    };

                    for vi in 0..vlen {
                        let card = vis[vi];
                        if (a_own & (1 << card)) != 0 {
                            continue;
                        }
                        if is_last_pick && blind_cnt > 0 && scores[actor] + card_pts[actor][card as usize] < max_fin {
                            continue;
                        }
                        let mut v = card_pts[actor][card as usize] as f32;
                        if let Some(nr) = next_rival {
                            let nr_own = owned[nr];
                            if (nr_own & (1 << card)) == 0 {
                                let nr_pts = card_pts[nr][card as usize] as f32;
                                let mut nr_alt = nr_blind_mean;
                                for oj in 0..vlen {
                                    if oj != vi && (nr_own & (1 << vis[oj])) == 0 {
                                        nr_alt = nr_alt.max(card_pts[nr][vis[oj] as usize] as f32);
                                    }
                                }
                                let nr_gain = (nr_pts - nr_alt).max(0.0);
                                let mult = if nr == best_rival { 1.3 } else { 0.7 };
                                v += deny_w * mult * nr_gain;
                            }
                        }
                        if v > best_val + 1e-6 {
                            best_val = v;
                            best_sel = vi as i32;
                        }
                    }
                    if best_sel < 0 && blind_cnt == 0 {
                        for vi in 0..vlen {
                            if (a_own & (1 << vis[vi])) == 0 {
                                best_sel = vi as i32;
                                break;
                            }
                        }
                    }
                    best_sel
                };

                let picked_opt: Option<u8> = if sel < 0 {
                    let mut found = None;
                    for pos in drawn..total_deck_len {
                        let c = deck[pos];
                        if (owned[actor] & (1 << c)) == 0 {
                            found = Some(c);
                            deck.swap(drawn, pos);
                            drawn += 1;
                            break;
                        }
                    }
                    found
                } else {
                    let vi = sel as usize;
                    let c = vis[vi];
                    for k in vi..(vlen - 1) {
                        vis[k] = vis[k + 1];
                    }
                    vlen -= 1;
                    while vlen < 3 && drawn < total_deck_len {
                        vis[vlen] = deck[drawn];
                        vlen += 1;
                        drawn += 1;
                    }
                    Some(c)
                };

                if let Some(card) = picked_opt {
                    scores[actor] += card_pts[actor][card as usize];
                    owned[actor] |= 1 << card;
                }
                rem_picks[actor] = rem_picks[actor].saturating_sub(1);
            }

            let out = terminal_outcome(&scores, n, st.ally_mask);
            wins[ri] += out.wins[root_seat];
            margins[ri] += out.margins[root_seat];
        }
    }

    let inv = 1.0 / (samples.max(1) as f32);
    let mut ranked: Vec<PartyRankedChoice> = choices
        .iter()
        .enumerate()
        .map(|(i, &c)| PartyRankedChoice {
            choice_idx: c,
            win_prob: wins[i] * inv,
            expected_margin: margins[i] * inv,
        })
        .collect();
    ranked.sort_by(|a, b| {
        let dw = b.win_prob - a.win_prob;
        if dw.abs() > 0.002 {
            dw.total_cmp(&0.0)
        } else {
            b.expected_margin.total_cmp(&a.expected_margin)
        }
    });
    ranked
}
