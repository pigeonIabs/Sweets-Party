pub mod data;
pub mod features;
pub mod nn;
pub mod party;
pub mod search;
pub mod state;
pub mod turn_gen;

use std::alloc::{alloc as std_alloc, dealloc as std_dealloc, Layout};
use std::sync::OnceLock;

use crate::data::NUM_RECIPES;
use crate::nn::StarNet;
use crate::party::{rank_party_choices, PartyState};
use crate::search::{search_cooking, search_opening, SearchConfig};
use crate::state::{ActiveRecipe, TurnState, MAX_PLAYERS};
use crate::turn_gen::Step;

// The deployed STR7 StarNet checkpoint is embedded in sweets_ai.wasm.
const EMBEDDED_WEIGHTS: &[u8] = include_bytes!("star_weights.bin");
static GLOBAL_NET: OnceLock<Option<StarNet>> = OnceLock::new();
static mut DYNAMIC_NET: Option<StarNet> = None;

pub fn active_net() -> Option<&'static StarNet> {
    unsafe {
        if let Some(ref net) = DYNAMIC_NET {
            return Some(net);
        }
    }
    GLOBAL_NET
        .get_or_init(|| StarNet::from_static(EMBEDDED_WEIGHTS))
        .as_ref()
}

#[no_mangle]
pub extern "C" fn alloc(size: usize, align: usize) -> *mut u8 {
    let layout = Layout::from_size_align(size.max(1), align.max(1)).unwrap();
    unsafe { std_alloc(layout) }
}

#[no_mangle]
pub extern "C" fn dealloc(ptr: *mut u8, size: usize, align: usize) {
    if ptr.is_null() {
        return;
    }
    let layout = Layout::from_size_align(size.max(1), align.max(1)).unwrap();
    unsafe { std_dealloc(ptr, layout) }
}

/// Load Int8 quantized StarNet weights from raw bytes.
/// Returns 1 on success, 0 on failure.
#[no_mangle]
pub extern "C" fn load_weights(ptr: *const u8, len: usize) -> i32 {
    if ptr.is_null() || len < 16 {
        return 0;
    }
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    match StarNet::from_bytes(bytes) {
        Some(net) => {
            unsafe {
                DYNAMIC_NET = Some(net);
            }
            1
        }
        None => 0,
    }
}

/// Check whether StarNet weights are loaded (1 = neural active, 0 = bootstrap fallback).
#[no_mangle]
pub extern "C" fn has_weights() -> i32 {
    if active_net().is_some() { 1 } else { 0 }
}

// ============================================================================
// COMPACT BINARY WIRE PROTOCOL (WASM <-> TypeScript in Browser & Node)
// ============================================================================
//
// Header (all little-endian u8/i16/u32/u64):
//   [0]  num_players (2..=8)
//   [1]  actor (0..7)
//   [2]  is_classic (0/1)
//   [3]  storage_limit
//   [4]  reserved (formerly the remaining Universal Drops)
//   [5]  recipe_deck_count
//   [6]  last_completer
//   [7]  market_helper (-1 as i8, or 0..3)
//   [8]  draws_left
//   [9]  turn_bonus_helper (0..2)
//   [10] earlier_own_picked
//   [11] earlier_rival_nonred_picked
//   [12] no_party (0/1)
//   [13] ally_mask (u8)
//   [14..16] target_score (i16 LE)
//   [16..24] unseen_mask (u64 LE)
//   [24..33] market[9]
//   [33..42] res_old[9]
//   [42..51] res_picked[9]
//   [51..60] hand_normal[9]
//   [60..69] staged_res[9]
//   [69..78] staged_hand[9]
//   [78..86] seed (u64 LE)
//   [86] worlds_override (0 = auto)
//   [87] plies_override (0 = auto)
//   [88] beam_override (0 = auto)
//   [89] reserved
//
// Followed by `num_players` player blocks, each 54 bytes:
//   [0..2]  score (i16 LE)
//   [2]     hearts
//   [3]     last_heart_out (i8)
//   [4]     completed_count
//   [5..9]  color_counts[4]
//   [9..18] reserve[9]
//   [18]    base_draws
//   [19]    extra_guest_quota
//   [20]    retired (0/1)
//   [21]    active_len (0..=2)
//   [22..38] active[0] (16 bytes: recipe_idx, points, color, heart_in, heart_out, total_slots, open_count, red_mask, used_wilds, open_by_type[8] -> 17 bytes? Make it 18 bytes!)
//
// Let's keep each recipe block 18 bytes -> player block = 22 + 36 = 58 bytes!

const COOKING_HEADER_LEN: usize = 90;
const RECIPE_BLOCK_LEN: usize = 18;
const PLAYER_BLOCK_LEN: usize = 22 + 2 * RECIPE_BLOCK_LEN; // 58

fn decode_cooking_state(buf: &[u8]) -> Option<(TurnState, u64, usize, usize, usize)> {
    if buf.len() < COOKING_HEADER_LEN {
        return None;
    }
    let num_players = buf[0].clamp(2, MAX_PLAYERS as u8);
    if buf.len() < COOKING_HEADER_LEN + (num_players as usize) * PLAYER_BLOCK_LEN {
        return None;
    }
    let mut st = TurnState::empty(num_players, buf[2] != 0);
    st.actor = buf[1].min(num_players - 1);
    st.storage_limit = buf[3].max(1);
    st.recipe_deck_count = buf[5];
    st.last_completer = buf[6].min(num_players - 1);
    st.market_helper = buf[7] as i8;
    st.draws_left = buf[8];
    st.turn_bonus_helper = buf[9];
    st.earlier_own_picked = buf[10];
    st.earlier_rival_nonred_picked = buf[11];
    st.no_party = buf[12] != 0;
    st.ally_mask = buf[13];
    st.target_score = i16::from_le_bytes([buf[14], buf[15]]);
    st.unseen_mask = u64::from_le_bytes(buf[16..24].try_into().ok()?);

    st.market.copy_from_slice(&buf[24..33]);
    let mut mkt_tot: u8 = if st.market_helper >= 0 { 1 } else { 0 };
    for t in 0..9 {
        mkt_tot = mkt_tot.saturating_add(st.market[t]);
    }
    st.market_total = mkt_tot;

    st.res_old.copy_from_slice(&buf[33..42]);
    st.res_picked.copy_from_slice(&buf[42..51]);
    st.hand_normal.copy_from_slice(&buf[51..60]);
    st.staged_res.copy_from_slice(&buf[60..69]);
    st.staged_hand.copy_from_slice(&buf[69..78]);

    let mut res_tot = 0u8;
    let mut hand_tot = 0u8;
    let mut sr_tot = 0u8;
    let mut sh_tot = 0u8;
    for t in 0..9 {
        res_tot += st.res_old[t] + st.res_picked[t] + st.staged_res[t];
        hand_tot += st.hand_normal[t] + st.staged_hand[t];
        sr_tot += st.staged_res[t];
        sh_tot += st.staged_hand[t];
    }
    st.res_total = res_tot;
    st.hand_total = hand_tot;
    st.staged_res_count = sr_tot;
    st.staged_hand_count = sh_tot;

    let seed = u64::from_le_bytes(buf[78..86].try_into().ok()?);
    let worlds_ov = buf[86] as usize;
    let plies_ov = buf[87] as usize;
    let beam_ov = buf[88] as usize;

    let mut off = COOKING_HEADER_LEN;
    for p in 0..num_players as usize {
        let pb = &buf[off..off + PLAYER_BLOCK_LEN];
        off += PLAYER_BLOCK_LEN;
        let pl = &mut st.players[p];
        pl.score = i16::from_le_bytes([pb[0], pb[1]]);
        pl.hearts = pb[2];
        pl.last_heart_out = pb[3] as i8;
        pl.completed_count = pb[4];
        pl.color_counts.copy_from_slice(&pb[5..9]);
        pl.reserve.copy_from_slice(&pb[9..18]);
        let mut r_tot = 0u8;
        for t in 0..9 {
            r_tot += pl.reserve[t];
        }
        pl.reserve_total = r_tot;
        pl.base_draws = pb[18].max(1);
        pl.extra_guest_quota = pb[19];
        pl.retired = pb[20] != 0;
        pl.active_len = pb[21].min(2);
        for r in 0..pl.active_len as usize {
            let rb = &pb[22 + r * RECIPE_BLOCK_LEN..22 + (r + 1) * RECIPE_BLOCK_LEN];
            let mut open_by = [0u8; 8];
            open_by.copy_from_slice(&rb[9..17]);
            pl.active[r] = ActiveRecipe {
                recipe_idx: rb[0],
                points: rb[1],
                color: rb[2],
                heart_in: rb[3],
                heart_out: rb[4],
                total_slots: rb[5],
                open_count: rb[6],
                red_mask: rb[7],
                used_wilds: rb[8],
                open_by_type: open_by,
            };
        }
    }
    st.sync_actor_reserve();
    Some((st, seed, worlds_ov, plies_ov, beam_ov))
}

fn encode_step(step: Step, out: &mut [u8; 8]) {
    *out = [0; 8];
    match step {
        Step::Helper { h } => {
            out[0] = 1;
            out[1] = h;
        }
        Step::Convert => {
            out[0] = 2;
        }
        Step::StageRes { t, picked } => {
            out[0] = 3;
            out[1] = t;
            out[2] = picked as u8;
        }
        Step::TakeStage { t } => {
            out[0] = 4;
            out[1] = t;
        }
        Step::Take { t } => {
            out[0] = 5;
            out[1] = t;
        }
        Step::TakePlace { t, seat, rec_idx, slot_t } => {
            out[0] = 6;
            out[1] = t;
            out[2] = seat;
            out[3] = rec_idx;
            out[4] = slot_t;
        }
        Step::PlaceRes { t, picked, seat, rec_idx, slot_t } => {
            out[0] = 7;
            out[1] = t;
            out[2] = picked as u8;
            out[3] = seat;
            out[4] = rec_idx;
            out[5] = slot_t;
        }
        Step::PlaceHand { t, seat, rec_idx, slot_t } => {
            out[0] = 8;
            out[1] = t;
            out[2] = seat;
            out[3] = rec_idx;
            out[4] = slot_t;
        }
        Step::StoreHand { t } => {
            out[0] = 9;
            out[1] = t;
        }
        Step::ReturnHand { t } => {
            out[0] = 10;
            out[1] = t;
        }
        Step::EndTurn => {
            out[0] = 11;
        }
        Step::Pass => {
            out[0] = 12;
        }
    }
}

/// Solve cooking position and write ranked options + best plan into `out_ptr`.
/// Output layout:
///   [0..4]  num_ranked (u32 LE)
///   [4..8]  best_plan_len (u32 LE)
///   Then `best_plan_len` * 8 bytes (encoded Steps of best move's deterministic plan)
///   Then `num_ranked` * 12 bytes: [step: 8 bytes][value: f32 LE]
/// Returns total bytes written, or 0 on error.
#[no_mangle]
pub extern "C" fn solve_cooking_wasm(
    in_ptr: *const u8,
    in_len: usize,
    out_ptr: *mut u8,
    out_cap: usize,
) -> usize {
    if in_ptr.is_null() || out_ptr.is_null() || out_cap < 16 {
        return 0;
    }
    let in_buf = unsafe { std::slice::from_raw_parts(in_ptr, in_len) };
    let (st, seed, worlds_ov, plies_ov, beam_ov) = match decode_cooking_state(in_buf) {
        Some(v) => v,
        None => return 0,
    };

    let mut cfg = SearchConfig::production(&st, seed);
    if worlds_ov > 0 {
        cfg.worlds = worlds_ov;
    }
    if plies_ov > 0 {
        cfg.plies = plies_ov;
    }
    if beam_ov > 0 {
        cfg.beam_width_override = Some(beam_ov);
    }

    let ranked = search_cooking(&st, active_net(), &cfg);
    if ranked.is_empty() {
        return 0;
    }

    let plan = &ranked[0].plan;
    let plan_len = plan.len().min(32);
    let max_ranked = ranked.len().min((out_cap.saturating_sub(8 + plan_len * 8)) / 12);
    let total_bytes = 8 + plan_len * 8 + max_ranked * 12;
    if total_bytes > out_cap {
        return 0;
    }

    let out = unsafe { std::slice::from_raw_parts_mut(out_ptr, total_bytes) };
    out[0..4].copy_from_slice(&(max_ranked as u32).to_le_bytes());
    out[4..8].copy_from_slice(&(plan_len as u32).to_le_bytes());

    let mut off = 8usize;
    for i in 0..plan_len {
        let mut enc = [0u8; 8];
        encode_step(plan[i], &mut enc);
        out[off..off + 8].copy_from_slice(&enc);
        off += 8;
    }
    for i in 0..max_ranked {
        let mut enc = [0u8; 8];
        encode_step(ranked[i].root_step, &mut enc);
        out[off..off + 8].copy_from_slice(&enc);
        out[off + 8..off + 12].copy_from_slice(&ranked[i].value.to_le_bytes());
        off += 12;
    }
    total_bytes
}

/// Solve opening draft (3 dealt recipes -> ranked pairs `(0,1)=0, (0,2)=1, (1,2)=2`).
/// Input: cooking state buffer + 3 extra trailing bytes `[choice0, choice1, choice2]` (0..35).
/// Output: 3 * 8 bytes: `[pair_idx: u32 LE][value: f32 LE]`.
#[no_mangle]
pub extern "C" fn solve_opening_wasm(
    in_ptr: *const u8,
    in_len: usize,
    out_ptr: *mut u8,
    out_cap: usize,
) -> usize {
    if in_ptr.is_null() || out_ptr.is_null() || in_len < COOKING_HEADER_LEN + 3 || out_cap < 24 {
        return 0;
    }
    let in_buf = unsafe { std::slice::from_raw_parts(in_ptr, in_len) };
    let (st, seed, worlds_ov, _, _) = match decode_cooking_state(&in_buf[..in_len - 3]) {
        Some(v) => v,
        None => return 0,
    };
    let choices = [in_buf[in_len - 3], in_buf[in_len - 2], in_buf[in_len - 1]];
    if choices.iter().any(|&c| (c as usize) >= NUM_RECIPES) {
        return 0;
    }
    let worlds = if worlds_ov > 0 { worlds_ov } else { 20 };
    let ranked = search_opening(&st, st.actor as usize, choices, active_net(), worlds, seed);

    let out = unsafe { std::slice::from_raw_parts_mut(out_ptr, 24) };
    for i in 0..3 {
        out[i * 8..i * 8 + 4].copy_from_slice(&(ranked[i].0 as u32).to_le_bytes());
        out[i * 8 + 4..i * 8 + 8].copy_from_slice(&ranked[i].1.to_le_bytes());
    }
    24
}

/// Solve Party Guest Draft position in Rust WASM.
/// Input wire layout:
///   [0] num_players (2..=8)
///   [1] allow_blind (0/1)
///   [2] ally_mask (u8)
///   [3] open_len (0..=3)
///   [4..7] open_guests[3] (0..19)
///   [7] later_packs (u8)
///   [8..10] samples (u16 LE, 0 = default 256)
///   [10..18] seed (u64 LE)
///   [18..20] queue_len (u16 LE)
///   [20..22] top_pack_len (u16 LE)
///   Then `num_players` * 12 bytes: [score: i32 LE][colors: 4 bytes][owned_mask: u32 LE]
///   Then `queue_len` bytes (seat indices)
///   Then `top_pack_len` bytes (guest IDs 0..19)
/// Output layout:
///   [0..4] num_ranked (u32 LE)
///   Then `num_ranked` * 12 bytes: [choice_idx: i32 LE][win_prob: f32 LE][expected_margin: f32 LE]
#[no_mangle]
pub extern "C" fn solve_party_wasm(
    in_ptr: *const u8,
    in_len: usize,
    out_ptr: *mut u8,
    out_cap: usize,
) -> usize {
    if in_ptr.is_null() || out_ptr.is_null() || in_len < 22 || out_cap < 16 {
        return 0;
    }
    let buf = unsafe { std::slice::from_raw_parts(in_ptr, in_len) };
    let n = (buf[0] as usize).clamp(2, MAX_PLAYERS);
    let allow_blind = buf[1] != 0;
    let ally_mask = buf[2];
    let open_len = (buf[3] as usize).min(3);
    let mut open_guests = Vec::with_capacity(open_len);
    for i in 0..open_len {
        open_guests.push(buf[4 + i]);
    }
    let later_packs = buf[7] as usize;
    let samples_raw = u16::from_le_bytes([buf[8], buf[9]]) as usize;
    let samples = if samples_raw == 0 { 256 } else { samples_raw };
    let seed = u64::from_le_bytes(buf[10..18].try_into().unwrap());
    let queue_len = u16::from_le_bytes([buf[18], buf[19]]) as usize;
    let top_len = u16::from_le_bytes([buf[20], buf[21]]) as usize;

    let need = 22 + n * 12 + queue_len + top_len;
    if buf.len() < need {
        return 0;
    }

    let mut scores = [0i32; MAX_PLAYERS];
    let mut color_counts = [[0u8; 4]; MAX_PLAYERS];
    let mut owned_masks = [0u32; MAX_PLAYERS];
    let mut off = 22usize;
    for p in 0..n {
        scores[p] = i32::from_le_bytes(buf[off..off + 4].try_into().unwrap());
        color_counts[p].copy_from_slice(&buf[off + 4..off + 8]);
        owned_masks[p] = u32::from_le_bytes(buf[off + 8..off + 12].try_into().unwrap());
        off += 12;
    }
    let queue = buf[off..off + queue_len].to_vec();
    off += queue_len;
    let top_pack = buf[off..off + top_len].to_vec();

    let st = PartyState {
        num_players: n,
        scores,
        color_counts,
        owned_masks,
        open_guests,
        queue,
        top_pack,
        later_packs,
        ally_mask,
    };

    let ranked = rank_party_choices(&st, allow_blind, samples, seed);
    let count = ranked.len().min((out_cap - 4) / 12);
    let total = 4 + count * 12;
    let out = unsafe { std::slice::from_raw_parts_mut(out_ptr, total) };
    out[0..4].copy_from_slice(&(count as u32).to_le_bytes());
    let mut o = 4usize;
    for i in 0..count {
        out[o..o + 4].copy_from_slice(&ranked[i].choice_idx.to_le_bytes());
        out[o + 4..o + 8].copy_from_slice(&ranked[i].win_prob.to_le_bytes());
        out[o + 8..o + 12].copy_from_slice(&ranked[i].expected_margin.to_le_bytes());
        o += 12;
    }
    total
}
