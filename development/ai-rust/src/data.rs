// Exact static tables for Kirby's Sweets Party (36 recipes, 20 guests).
// Verified against data/game-data.json and development/web/src/game/data.ts.
//
// Ingredient indices:
//   0 = sugar, 1 = herb, 2 = berry, 3 = fruit,
//   4 = milk, 5 = egg, 6 = butter, 7 = chocolate, 8 = wild
// SweetColor indices:
//   0 = pink, 1 = blue, 2 = yellow, 3 = brown
// HeartColor indices:
//   0 = bronto (g), 1 = waddle (o), 2 = cappy (pu), 3 = bouncy (pi)
// Helper indices:
//   0 = kirby, 1 = dedede, 2 = meta, 3 = bandana

pub const NUM_RECIPES: usize = 36;
pub const NUM_GUESTS: usize = 20;
pub const NUM_ING: usize = 8;
pub const WILD: usize = 8;

pub const PINK: u8 = 0;
pub const BLUE: u8 = 1;
pub const YELLOW: u8 = 2;
pub const BROWN: u8 = 3;

pub const BRONTO: u8 = 0;
pub const WADDLE: u8 = 1;
pub const CAPPY: u8 = 2;
pub const BOUNCY: u8 = 3;

#[derive(Clone, Copy, Debug)]
pub struct RecipeDef {
    pub id: u8,          // 1..=36
    pub color: u8,       // 0..=3
    pub points: u8,
    pub heart_in: u8,    // 0..=3
    pub heart_out: u8,   // 0..=3
    pub total_slots: u8,
    pub req: [u8; 8],
    pub red_mask: u8,
}

const fn r(
    id: u8,
    color: u8,
    points: u8,
    heart_in: u8,
    heart_out: u8,
    req: [u8; 8],
    red_mask: u8,
) -> RecipeDef {
    let total_slots = req[0] + req[1] + req[2] + req[3] + req[4] + req[5] + req[6] + req[7];
    RecipeDef {
        id,
        color,
        points,
        heart_in,
        heart_out,
        total_slots,
        req,
        red_mask,
    }
}

const SUGAR_B: u8 = 1 << 0;
const HERB_B: u8 = 1 << 1;
const BERRY_B: u8 = 1 << 2;
const FRUIT_B: u8 = 1 << 3;
const MILK_B: u8 = 1 << 4;
const EGG_B: u8 = 1 << 5;
const BUTTER_B: u8 = 1 << 6;
const CHOC_B: u8 = 1 << 7;

// Order: [sugar, herb, berry, fruit, milk, egg, butter, chocolate]
pub const RECIPES: [RecipeDef; NUM_RECIPES] = [
    // 1..9 Pink
    r(1,  PINK,   1, BRONTO, WADDLE, [1,1,0,0,0,0,0,0], HERB_B),
    r(2,  PINK,   2, CAPPY,  WADDLE, [0,1,1,0,0,0,0,0], BERRY_B),
    r(3,  PINK,   3, BRONTO, BRONTO, [1,0,1,2,0,0,0,0], FRUIT_B),
    r(4,  PINK,   3, BOUNCY, CAPPY,  [2,0,1,0,1,0,0,0], SUGAR_B),
    r(5,  PINK,   3, BRONTO, BRONTO, [1,0,1,1,0,0,0,0], FRUIT_B),
    r(6,  PINK,   4, WADDLE, BOUNCY, [1,0,1,0,1,0,0,0], BERRY_B),
    r(7,  PINK,   5, CAPPY,  CAPPY,  [1,0,0,0,1,0,1,0], MILK_B | BUTTER_B),
    r(8,  PINK,   7, BRONTO, CAPPY,  [0,0,2,0,0,1,1,0], BERRY_B | EGG_B),
    r(9,  PINK,   7, CAPPY,  BOUNCY, [0,1,0,0,0,2,0,2], HERB_B),
    // 10..18 Yellow
    r(10, YELLOW, 5, WADDLE, BRONTO, [1,2,1,0,0,0,0,0], HERB_B),
    r(11, YELLOW, 3, BOUNCY, CAPPY,  [0,0,0,0,0,0,1,2], BUTTER_B),
    r(12, YELLOW, 7, BRONTO, BOUNCY, [0,0,0,0,2,2,1,0], BUTTER_B),
    r(13, YELLOW, 6, CAPPY,  BOUNCY, [1,1,2,0,0,0,0,0], BERRY_B),
    r(14, YELLOW, 5, BOUNCY, WADDLE, [0,0,0,0,1,0,0,2], CHOC_B),
    r(15, YELLOW, 4, BRONTO, CAPPY,  [0,0,1,1,0,1,0,0], EGG_B),
    r(16, YELLOW, 5, BOUNCY, BRONTO, [0,2,0,1,0,0,0,1], HERB_B),
    r(17, YELLOW, 3, CAPPY,  BRONTO, [0,0,1,1,0,0,0,1], FRUIT_B),
    r(18, YELLOW, 4, CAPPY,  BRONTO, [0,0,0,0,0,1,1,1], BUTTER_B),
    // 19..27 Blue
    r(19, BLUE,   3, CAPPY,  WADDLE, [1,0,0,0,0,2,0,0], SUGAR_B),
    r(20, BLUE,   7, CAPPY,  CAPPY,  [2,1,0,0,2,0,0,0], MILK_B),
    r(21, BLUE,   4, WADDLE, CAPPY,  [0,0,0,1,1,1,0,0], EGG_B),
    r(22, BLUE,   5, WADDLE, BRONTO, [1,0,0,0,1,0,0,1], SUGAR_B | CHOC_B),
    r(23, BLUE,   3, BOUNCY, BOUNCY, [1,0,0,0,0,0,1,1], SUGAR_B),
    r(24, BLUE,   4, WADDLE, CAPPY,  [0,0,1,2,1,0,0,0], BERRY_B),
    r(25, BLUE,   4, WADDLE, WADDLE, [1,0,0,0,0,1,1,0], EGG_B),
    r(26, BLUE,   1, WADDLE, BRONTO, [0,1,1,0,0,0,0,0], BERRY_B),
    r(27, BLUE,   5, BRONTO, WADDLE, [0,0,2,0,1,1,0,0], EGG_B),
    // 28..36 Brown
    r(28, BROWN,  4, BOUNCY, WADDLE, [0,1,0,0,1,0,0,2], MILK_B),
    r(29, BROWN,  7, WADDLE, WADDLE, [0,0,0,2,0,0,2,1], CHOC_B | BUTTER_B),
    r(30, BROWN,  8, BOUNCY, BOUNCY, [1,2,0,0,2,0,0,0], SUGAR_B | MILK_B),
    r(31, BROWN,  4, BOUNCY, BOUNCY, [0,0,1,1,0,0,0,1], BERRY_B),
    r(32, BROWN,  5, BOUNCY, WADDLE, [0,1,0,0,1,0,1,0], HERB_B | MILK_B),
    r(33, BROWN,  3, BRONTO, CAPPY,  [0,1,0,0,0,0,1,1], CHOC_B),
    r(34, BROWN,  6, WADDLE, CAPPY,  [0,2,1,1,0,0,0,0], HERB_B),
    r(35, BROWN,  5, CAPPY,  BOUNCY, [0,0,1,0,0,1,2,0], EGG_B),
    r(36, BROWN,  4, BRONTO, BOUNCY, [0,0,0,1,0,2,1,0], FRUIT_B),
];

#[derive(Clone, Copy, Debug)]
pub struct GuestDef {
    pub kind: u8,   // 0 = color, 1 = pair (min(c0,c1)), 2 = mixed (c0+c1)
    pub c0: u8,
    pub c1: u8,
    pub points: u8,
}

pub const GUESTS: [GuestDef; NUM_GUESTS] = [
    GuestDef { kind: 0, c0: PINK,   c1: 0,     points: 1 }, // Chip
    GuestDef { kind: 0, c0: PINK,   c1: 0,     points: 2 }, // ChuChu
    GuestDef { kind: 0, c0: PINK,   c1: 0,     points: 2 }, // Kine
    GuestDef { kind: 0, c0: PINK,   c1: 0,     points: 2 }, // Susie
    GuestDef { kind: 0, c0: BLUE,   c1: 0,     points: 2 }, // Chilly
    GuestDef { kind: 0, c0: BLUE,   c1: 0,     points: 2 }, // Coo
    GuestDef { kind: 0, c0: BLUE,   c1: 0,     points: 2 }, // Magolor
    GuestDef { kind: 0, c0: BLUE,   c1: 0,     points: 1 }, // Squishy
    GuestDef { kind: 0, c0: YELLOW, c1: 0,     points: 1 }, // Broom Hatter
    GuestDef { kind: 0, c0: YELLOW, c1: 0,     points: 1 }, // Grizzo
    GuestDef { kind: 0, c0: YELLOW, c1: 0,     points: 2 }, // Hot Head
    GuestDef { kind: 0, c0: YELLOW, c1: 0,     points: 2 }, // Sir Kibble
    GuestDef { kind: 0, c0: YELLOW, c1: 0,     points: 2 }, // Waddle Doo
    GuestDef { kind: 0, c0: BROWN,  c1: 0,     points: 2 }, // Blade Knight
    GuestDef { kind: 0, c0: BROWN,  c1: 0,     points: 2 }, // Grand Dee
    GuestDef { kind: 0, c0: BROWN,  c1: 0,     points: 1 }, // Kabu
    GuestDef { kind: 0, c0: BROWN,  c1: 0,     points: 2 }, // Rick
    GuestDef { kind: 0, c0: BROWN,  c1: 0,     points: 1 }, // Scarfy
    GuestDef { kind: 1, c0: PINK,   c1: BLUE,  points: 5 }, // Lololo & Lalala
    GuestDef { kind: 2, c0: YELLOW, c1: BROWN, points: 1 }, // Key Dee
];

#[inline(always)]
pub fn score_guest(g_idx: usize, colors: &[u8; 4]) -> i32 {
    let g = &GUESTS[g_idx];
    let a = colors[g.c0 as usize] as i32;
    match g.kind {
        0 => a * g.points as i32,
        1 => a.min(colors[g.c1 as usize] as i32) * g.points as i32,
        _ => (a + colors[g.c1 as usize] as i32) * g.points as i32,
    }
}

#[cfg(not(target_arch = "wasm32"))]
use std::cell::RefCell;

const PARTY_CACHE_SIZE: usize = 16384;

#[cfg(not(target_arch = "wasm32"))]
thread_local! {
    static PARTY_CACHE: RefCell<Vec<(u32, f32)>> = RefCell::new(vec![(0, 0.0); PARTY_CACHE_SIZE]);
}

// Single-threaded WASM linear memory: zero-init BSS (0 bytes in .wasm, zero TLS/RefCell overhead!)
#[cfg(target_arch = "wasm32")]
static mut PARTY_CACHE_WASM: [(u32, f32); PARTY_CACHE_SIZE] = [(0, 0.0); PARTY_CACHE_SIZE];

#[inline(always)]
fn party_cache_get(slot: usize, tag: u32) -> Option<f32> {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        let entry = *(&raw const PARTY_CACHE_WASM as *const (u32, f32)).add(slot);
        if entry.0 == tag { Some(entry.1) } else { None }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        PARTY_CACHE.with(|cell| {
            let entry = cell.borrow()[slot];
            if entry.0 == tag { Some(entry.1) } else { None }
        })
    }
}

#[inline(always)]
fn party_cache_set(slot: usize, tag: u32, val: f32) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        *(&raw mut PARTY_CACHE_WASM as *mut (u32, f32)).add(slot) = (tag, val);
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        PARTY_CACHE.with(|cell| {
            cell.borrow_mut()[slot] = (tag, val);
        });
    }
}

/// Fast analytical expected party score for a single player with color counts and guest quota.
/// Accounts for unique-guest-per-player drafting (each of the 20 distinct guests can be drafted at most once).
pub fn expected_party_score(colors: &[u8; 4], quota: u8, copies: u8) -> f32 {
    if quota == 0 || (colors[0] + colors[1] + colors[2] + colors[3]) == 0 {
        return 0.0;
    }
    let q = (quota as usize).min(NUM_GUESTS);
    let cp_u = copies.clamp(1, 4);
    let c0 = colors[0].min(15) as u32;
    let c1 = colors[1].min(15) as u32;
    let c2 = colors[2].min(15) as u32;
    let c3 = colors[3].min(15) as u32;
    // Set bit 31 so valid tags are always non-zero (matches zero-init BSS empty sentinel!)
    let key = 0x8000_0000
        | (c0)
        | (c1 << 4)
        | (c2 << 8)
        | (c3 << 12)
        | ((q as u32) << 16)
        | ((cp_u as u32) << 21);
    let slot = ((key.wrapping_mul(0x9e3779b1)) >> 18) as usize;

    if let Some(val) = party_cache_get(slot, key) {
        return val;
    }

    let cp = cp_u as f32;

    let mut vals = [0.0_f32; NUM_GUESTS];
    for i in 0..NUM_GUESTS {
        vals[i] = score_guest(i, colors) as f32;
    }
    // Insertion sort ascending (20 elements is tiny and super fast)
    for i in 1..NUM_GUESTS {
        let key_v = vals[i];
        let mut j = i;
        while j > 0 && vals[j - 1] > key_v {
            vals[j] = vals[j - 1];
            j -= 1;
        }
        vals[j] = key_v;
    }

    let mut weights = [cp; NUM_GUESTS];
    let mut rem_total = (NUM_GUESTS as f32) * cp;
    let mut total_expected = 0.0_f32;

    for _pick in 0..q {
        if rem_total <= 0.5 {
            break;
        }
        let mut rem_sum = 0.0_f32;
        for i in 0..NUM_GUESTS {
            rem_sum += weights[i] * vals[i];
        }
        let rem_mean = rem_sum / rem_total;

        let mut pick_val = 0.0_f32;
        let mut prev_cdf = 0.0_f32;
        let mut cum_w = 0.0_f32;
        for i in 0..NUM_GUESTS {
            let wi = weights[i];
            if wi <= 1e-6 {
                continue;
            }
            cum_w += wi;
            let cdf = (cum_w / rem_total).min(1.0);
            let cdf3 = cdf * cdf * cdf;
            let prob_max = (cdf3 - prev_cdf).max(0.0);
            prev_cdf = cdf3;
            let v = vals[i];
            let eff = if v > rem_mean { v } else { rem_mean };
            pick_val += prob_max * eff;
            if v > rem_mean {
                // Once drafted, player cannot draft the same unique guest again.
                let remove_w = (prob_max * cp).min(weights[i]);
                weights[i] -= remove_w;
                rem_total -= remove_w;
            }
        }
        total_expected += 0.88 * pick_val + 0.12 * rem_mean;
    }
    party_cache_set(slot, key, total_expected);
    total_expected
}

pub fn expected_party_score_float(colors: &[u8; 4], quota: f32, copies: u8) -> f32 {
    if quota <= 0.0 {
        return 0.0;
    }
    let lo = (quota.floor() as u8).min(NUM_GUESTS as u8);
    let frac = quota - (lo as f32);
    let v_lo = if lo > 0 { expected_party_score(colors, lo, copies) } else { 0.0 };
    if frac <= 1e-5 || lo >= NUM_GUESTS as u8 {
        return v_lo;
    }
    let v_hi = expected_party_score(colors, lo + 1, copies);
    v_lo + frac * (v_hi - v_lo)
}

pub fn marginal_heart_value(colors: &[u8; 4], quota: f32, copies: u8) -> f32 {
    expected_party_score_float(colors, quota + 1.0, copies)
        - expected_party_score_float(colors, quota, copies)
}
