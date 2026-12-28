use crate::data::{NUM_GUESTS, NUM_RECIPES, RECIPES, WILD};

pub const MAX_PLAYERS: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ActiveRecipe {
    pub recipe_idx: u8,     // 0..35, or 255 for unknown/custom
    pub points: u8,
    pub color: u8,          // 0..3
    pub heart_in: u8,       // 0..3
    pub heart_out: u8,      // 0..3
    pub total_slots: u8,
    pub open_count: u8,
    pub open_by_type: [u8; 8],
    pub red_mask: u8,
    pub used_wilds: u8,
}

impl ActiveRecipe {
    pub const EMPTY: Self = Self {
        recipe_idx: 255,
        points: 0,
        color: 0,
        heart_in: 0,
        heart_out: 0,
        total_slots: 0,
        open_count: 0,
        open_by_type: [0; 8],
        red_mask: 0,
        used_wilds: 0,
    };

    pub fn from_def(recipe_idx: u8) -> Self {
        let def = &RECIPES[recipe_idx as usize];
        Self {
            recipe_idx,
            points: def.points,
            color: def.color,
            heart_in: def.heart_in,
            heart_out: def.heart_out,
            total_slots: def.total_slots,
            open_count: def.total_slots,
            open_by_type: def.req,
            red_mask: def.red_mask,
            used_wilds: 0,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct PlayerState {
    pub score: i16,
    pub hearts: u8,
    pub last_heart_out: i8,      // -1 if none, else 0..3
    pub completed_count: u8,
    pub color_counts: [u8; 4],
    pub reserve: [u8; 9],        // 0..7 ing, 8 wild
    pub reserve_total: u8,
    pub active_len: u8,          // 0..=2
    pub active: [ActiveRecipe; 2],
    pub base_draws: u8,          // 3 normally, 4 for Soul Melter EX / Magolor Soul
    pub extra_guest_quota: u8,   // 0 normally, >0 for bosses with bonus invitations
    pub drawn_replacements: u8,  // pending unknown replacements during search
    pub retired: bool,           // freed boss seat in team fights
}

impl PlayerState {
    pub const EMPTY: Self = Self {
        score: 0,
        hearts: 0,
        last_heart_out: -1,
        completed_count: 0,
        color_counts: [0; 4],
        reserve: [0; 9],
        reserve_total: 0,
        active_len: 0,
        active: [ActiveRecipe::EMPTY; 2],
        base_draws: 3,
        extra_guest_quota: 0,
        drawn_replacements: 0,
        retired: false,
    };

    #[inline]
    pub fn total_guest_quota(&self) -> u8 {
        (3u8.saturating_add(self.hearts).saturating_add(self.extra_guest_quota)).min(NUM_GUESTS as u8)
    }

    #[inline]
    pub fn push_recipe(&mut self, rec: ActiveRecipe) {
        if (self.active_len as usize) < 2 {
            self.active[self.active_len as usize] = rec;
            self.active_len += 1;
        }
    }

    #[inline]
    pub fn remove_recipe(&mut self, idx: usize) {
        if idx == 0 && self.active_len == 2 {
            self.active[0] = self.active[1];
            self.active[1] = ActiveRecipe::EMPTY;
            self.active_len = 1;
        } else if idx < self.active_len as usize {
            self.active[idx] = ActiveRecipe::EMPTY;
            self.active_len -= 1;
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct TurnState {
    pub num_players: u8,
    pub actor: u8,
    pub is_classic: bool,
    pub storage_limit: u8,
    pub recipe_deck_count: u8,
    pub last_completer: u8,
    pub unseen_mask: u64,        // bits 0..35 for unseen recipes in deck
    pub market: [u8; 9],
    pub market_helper: i8,       // -1 none, 0=kirby, 1=dedede, 2=meta, 3=bandana
    pub market_total: u8,

    // Actor within-turn buckets
    pub res_old: [u8; 9],
    pub res_picked: [u8; 9],
    pub hand_normal: [u8; 9],
    pub staged_res: [u8; 9],
    pub staged_hand: [u8; 9],
    pub res_total: u8,
    pub hand_total: u8,
    pub staged_res_count: u8,
    pub staged_hand_count: u8,
    pub draws_left: u8,
    pub turn_bonus_helper: u8,   // 0 none, 1 dedede, 2 meta
    pub earlier_own_picked: u8,
    pub earlier_rival_nonred_picked: u8,
    pub rival_completed_this_turn: u8,
    pub convert_market_picks: u8,

    // Generalized boss/objective modifiers (zero in standard games)
    pub no_party: bool,
    pub target_score: i16,       // >0 means knockout win at this score
    pub ally_mask: u8,           // bitmask of seats sharing team objective (0 = FFA)

    pub players: [PlayerState; MAX_PLAYERS],
}

impl TurnState {
    pub fn empty(num_players: u8, is_classic: bool) -> Self {
        Self {
            num_players,
            actor: 0,
            is_classic,
            storage_limit: if is_classic { 3 } else { 12 },
            recipe_deck_count: 0,
            last_completer: 0,
            unseen_mask: (1u64 << NUM_RECIPES) - 1,
            market: [0; 9],
            market_helper: -1,
            market_total: 0,
            res_old: [0; 9],
            res_picked: [0; 9],
            hand_normal: [0; 9],
            staged_res: [0; 9],
            staged_hand: [0; 9],
            res_total: 0,
            hand_total: 0,
            staged_res_count: 0,
            staged_hand_count: 0,
            draws_left: 3,
            turn_bonus_helper: 0,
            earlier_own_picked: 0,
            earlier_rival_nonred_picked: 0,
            rival_completed_this_turn: 0,
            convert_market_picks: 0,
            no_party: false,
            target_score: 0,
            ally_mask: 0,
            players: [PlayerState::EMPTY; MAX_PLAYERS],
        }
    }

    #[inline(always)]
    pub fn staged_count(&self) -> u8 {
        self.staged_res_count + self.staged_hand_count
    }

    #[inline(always)]
    pub fn has_market_pick(&self) -> bool {
        self.market_total > 0 && self.draws_left > 0 && !(self.is_classic && self.hand_total > 0)
    }

    #[inline(always)]
    pub fn sync_actor_reserve(&mut self) {
        let a = self.actor as usize;
        for t in 0..9 {
            self.players[a].reserve[t] = self.res_old[t] + self.res_picked[t] + self.staged_res[t];
        }
        self.players[a].reserve_total = self.res_total;
    }

    #[inline]
    pub fn has_any_open_slot_for(&self, t: usize) -> bool {
        let n = self.num_players as usize;
        for p in 0..n {
            let pl = &self.players[p];
            for r in 0..pl.active_len as usize {
                let rec = &pl.active[r];
                if t == WILD {
                    if rec.open_count > 0 {
                        return true;
                    }
                } else if rec.open_by_type[t] > 0 {
                    return true;
                }
            }
        }
        false
    }

    #[inline]
    pub fn has_playable_reserve_placement(&self) -> bool {
        for t in 0..9 {
            if (self.res_old[t] > 0 || self.res_picked[t] > 0) && self.has_any_open_slot_for(t) {
                return true;
            }
        }
        false
    }

    #[inline]
    pub fn can_convert_reserve(&self) -> bool {
        if self.is_classic {
            self.hand_total == 0
                && self.res_total == 3
                && self.res_old[WILD] == 0
                && self.res_picked[WILD] == 0
        } else {
            let mut non_wild: u8 = 0;
            for t in 0..8 {
                non_wild += self.res_old[t] + self.res_picked[t] + self.staged_res[t] + self.staged_hand[t];
            }
            non_wild >= 3
                && self.res_total.saturating_sub(self.staged_res_count) < self.storage_limit
        }
    }

    #[inline]
    pub fn is_auto_turn_over(&self) -> bool {
        !self.has_market_pick()
            && self.hand_total == 0
            && self.staged_count() == 0
            && self.res_total <= self.storage_limit
            && !self.has_playable_reserve_placement()
            && !self.can_convert_reserve()
    }

    #[inline]
    pub fn is_cooking_terminal(&self) -> bool {
        let n = self.num_players as usize;
        if self.target_score > 0 && self.no_party {
            for p in 0..n {
                if self.players[p].score >= self.target_score {
                    return true;
                }
            }
            if self.ally_mask != 0 {
                let mut team_score: i16 = 0;
                for p in 0..n {
                    if (self.ally_mask & (1 << p)) != 0 {
                        team_score = team_score.saturating_add(self.players[p].score);
                    }
                }
                if team_score >= self.target_score {
                    return true;
                }
            }
        }
        if !self.no_party && self.recipe_deck_count == 0 {
            for p in 0..n {
                if !self.players[p].retired && self.players[p].active_len == 0 {
                    return true;
                }
            }
        }
        false
    }

    #[inline]
    pub fn estimated_guest_copies(&self) -> u8 {
        let n = self.num_players as usize;
        let mut total_q: u32 = 0;
        let bonus = if self.recipe_deck_count > 0 { 1 } else { 0 };
        for p in 0..n {
            total_q += self.players[p].total_guest_quota() as u32 + bonus;
        }
        ((total_q + (NUM_GUESTS as u32) - 1) / (NUM_GUESTS as u32)).max(1).min(4) as u8
    }

    /// Apply a placement onto `target_seat`'s `rec_idx` at `slot_type` (`0..8`), using `token_type` (`0..=8`).
    /// Returns `true` if a recipe was completed AND drew an unknown replacement from the deck.
    pub fn apply_placement(
        &mut self,
        token_type: usize,
        picked_this_turn: bool,
        target_seat: usize,
        rec_idx: usize,
        slot_type: usize,
    ) -> bool {
        let actor_seat = self.actor as usize;
        let is_own = target_seat == actor_seat;
        let is_red = (self.players[target_seat].active[rec_idx].red_mask & (1 << slot_type)) != 0;
        let teammates = self.no_party
            && self.ally_mask != 0
            && (self.ally_mask & (1 << actor_seat)) != 0
            && (self.ally_mask & (1 << target_seat)) != 0;

        if picked_this_turn {
            if is_own {
                self.earlier_own_picked = self.earlier_own_picked.saturating_add(1);
                if self.turn_bonus_helper == 1 {
                    self.players[actor_seat].score += 2;
                }
            } else if !is_red && !teammates {
                self.earlier_rival_nonred_picked = self.earlier_rival_nonred_picked.saturating_add(1);
            }
        }
        if !is_own && !teammates {
            let pts: i16 = if (picked_this_turn && self.turn_bonus_helper == 2) || is_red {
                3
            } else {
                2
            };
            self.players[actor_seat].score += pts;
        }

        let rec = &mut self.players[target_seat].active[rec_idx];
        rec.open_by_type[slot_type] -= 1;
        rec.open_count -= 1;
        if token_type == WILD {
            rec.used_wilds += 1;
        }

        if rec.open_count == 0 {
            let pts = rec.points as i16;
            let h_in = rec.heart_in as i8;
            let h_out = rec.heart_out as i8;
            let col = rec.color as usize;

            // Detect whether completing this rival recipe broke their live heart chain
            let mut broke_rival_live_heart = false;
            if !is_own && !teammates {
                let tp = &self.players[target_seat];
                if tp.last_heart_out >= 0 && tp.last_heart_out != h_in && tp.active_len == 2 {
                    let other = &tp.active[1 - rec_idx];
                    if other.heart_in as i8 == tp.last_heart_out && h_out != tp.last_heart_out {
                        broke_rival_live_heart = true;
                    }
                }
            }

            let target = &mut self.players[target_seat];
            target.score += pts;
            if target.last_heart_out == h_in {
                target.hearts = target.hearts.saturating_add(1);
            }
            target.last_heart_out = h_out;
            target.completed_count = target.completed_count.saturating_add(1);
            target.color_counts[col] = target.color_counts[col].saturating_add(1);
            target.remove_recipe(rec_idx);

            self.last_completer = target_seat as u8;

            if self.recipe_deck_count > 0 {
                self.recipe_deck_count -= 1;
                self.players[target_seat].drawn_replacements += 1;
                if !is_own && !teammates && !broke_rival_live_heart {
                    self.rival_completed_this_turn = self.rival_completed_this_turn.saturating_add(1);
                }
                return true;
            } else if !is_own && !teammates && !broke_rival_live_heart && self.players[target_seat].active_len > 0 {
                self.rival_completed_this_turn = self.rival_completed_this_turn.saturating_add(1);
            }
        }
        false
    }

    /// Apply a placement when simulating with an explicit deterministic deck slice.
    pub fn apply_placement_with_deck(
        &mut self,
        token_type: usize,
        picked_this_turn: bool,
        target_seat: usize,
        rec_idx: usize,
        slot_type: usize,
        deck: &[u8],
        deck_cursor: &mut usize,
    ) {
        let drew = self.apply_placement(token_type, picked_this_turn, target_seat, rec_idx, slot_type);
        if drew && *deck_cursor < deck.len() {
            let card_idx = deck[*deck_cursor];
            *deck_cursor += 1;
            self.unseen_mask &= !(1u64 << card_idx);
            self.players[target_seat].drawn_replacements -= 1;
            self.players[target_seat].push_recipe(ActiveRecipe::from_def(card_idx));
        }
    }

    /// Finalize end of making turn (merges staged hand tokens to reserve if legal).
    pub fn finalize_end_turn(&mut self) -> bool {
        if self.has_market_pick() {
            return false;
        }
        for t in 0..9 {
            if self.hand_normal[t] > 0 {
                return false;
            }
        }
        if self.res_total + self.staged_hand_count > self.storage_limit {
            return false;
        }
        for t in 0..9 {
            self.res_old[t] += self.staged_hand[t] + self.staged_res[t] + self.res_picked[t];
            self.staged_hand[t] = 0;
            self.staged_res[t] = 0;
            self.res_picked[t] = 0;
        }
        self.res_total += self.staged_hand_count;
        self.hand_total = 0;
        self.staged_res_count = 0;
        self.staged_hand_count = 0;
        self.turn_bonus_helper = 0;
        self.earlier_own_picked = 0;
        self.earlier_rival_nonred_picked = 0;
        self.sync_actor_reserve();
        true
    }

    /// Advance from a completed turn to the next non-retired player, refilling the market
    /// and materializing any pending replacement recipes from `deck`.
    pub fn advance_next_player(
        &mut self,
        rng: &mut FastRng,
        deck: &[u8],
        deck_cursor: &mut usize,
    ) {
        // Materialize pending replacement recipes for ALL players in turn order
        let n = self.num_players as usize;
        for offset in 0..n {
            let seat = (self.actor as usize + offset) % n;
            while self.players[seat].drawn_replacements > 0 && *deck_cursor < deck.len() {
                let card_idx = deck[*deck_cursor];
                *deck_cursor += 1;
                self.unseen_mask &= !(1u64 << card_idx);
                self.players[seat].drawn_replacements -= 1;
                self.players[seat].push_recipe(ActiveRecipe::from_def(card_idx));
            }
        }

        // Refill market to 9 tokens with exact logic.ts probabilities
        let spaces = 9u8.saturating_sub(self.market_total) as usize;
        if spaces > 0 {
            let mut helper_slot: i32 = -1;
            if self.market_helper < 0 {
                // Exact formula from logic.ts: 1 - 0.8^(spaces / 9)
                let helper_chance = 1.0 - 0.8_f64.powf(spaces as f64 / 9.0);
                if rng.next_f64() < helper_chance {
                    helper_slot = rng.next_usize(spaces) as i32;
                }
            }
            for s in 0..spaces {
                if s as i32 == helper_slot {
                    self.market_helper = rng.next_usize(4) as i8;
                } else {
                    let ing = rng.next_usize(8);
                    self.market[ing] += 1;
                }
                self.market_total += 1;
            }
        }

        // Advance seat, skipping retired boss seats
        let mut next_seat = (self.actor as usize + 1) % n;
        for _ in 0..n {
            if !self.players[next_seat].retired {
                break;
            }
            next_seat = (next_seat + 1) % n;
        }
        self.actor = next_seat as u8;
        let next_p = &self.players[next_seat];
        self.res_old = next_p.reserve;
        self.res_picked = [0; 9];
        self.hand_normal = [0; 9];
        self.staged_res = [0; 9];
        self.staged_hand = [0; 9];
        self.res_total = next_p.reserve_total;
        self.hand_total = 0;
        self.staged_res_count = 0;
        self.staged_hand_count = 0;
        self.draws_left = next_p.base_draws.max(1);
        self.turn_bonus_helper = 0;
        self.earlier_own_picked = 0;
        self.earlier_rival_nonred_picked = 0;
        self.rival_completed_this_turn = 0;
        self.convert_market_picks = 0;
    }

    /// Fast 64-bit state hash for within-turn deduplication.
    pub fn state_hash(&self) -> u64 {
        let mut h: u64 = 0xcbf29ce484222325;
        let mix = |h: &mut u64, v: u64| {
            *h ^= v;
            *h = h.wrapping_mul(0x100000001b3);
        };
        mix(
            &mut h,
            (self.draws_left as u64)
                | ((self.turn_bonus_helper as u64) << 5)
                | (((self.market_helper + 1) as u64) << 8)
                | ((self.staged_count() as u64) << 12)
                | ((self.recipe_deck_count as u64) << 22)
                | ((self.last_completer as u64) << 28),
        );
        for t in 0..9 {
            mix(
                &mut h,
                (self.market[t] as u64)
                    | ((self.res_old[t] as u64) << 8)
                    | ((self.res_picked[t] as u64) << 16)
                    | ((self.hand_normal[t] as u64) << 24)
                    | (((self.staged_res[t] + self.staged_hand[t]) as u64) << 32),
            );
        }
        for p in 0..self.num_players as usize {
            let pl = &self.players[p];
            mix(
                &mut h,
                (pl.score as u16 as u64)
                    | ((pl.hearts as u64) << 16)
                    | (((pl.last_heart_out + 1) as u64) << 24)
                    | ((pl.drawn_replacements as u64) << 28)
                    | ((pl.completed_count as u64) << 32),
            );
            for r in 0..pl.active_len as usize {
                let rec = &pl.active[r];
                let mut m: u64 = (rec.recipe_idx as u64)
                    | ((rec.open_count as u64) << 8)
                    | ((rec.used_wilds as u64) << 12);
                for t in 0..8 {
                    m |= (rec.open_by_type[t] as u64) << (16 + t * 3);
                }
                mix(&mut h, m);
            }
        }
        h
    }
}

/// Fast deterministic xoshiro/splitmix RNG (zero deps, ultra-fast).
#[derive(Clone, Copy, Debug)]
pub struct FastRng {
    state: u64,
}

impl FastRng {
    pub fn new(seed: u64) -> Self {
        let s = if seed == 0 { 0x9e3779b97f4a7c15 } else { seed };
        Self { state: s }
    }

    #[inline(always)]
    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }

    #[inline(always)]
    pub fn next_usize(&mut self, bound: usize) -> usize {
        if bound <= 1 {
            return 0;
        }
        (self.next_u64() % (bound as u64)) as usize
    }

    #[inline(always)]
    pub fn next_f64(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
    }

    pub fn shuffle<T>(&mut self, slice: &mut [T]) {
        for i in (1..slice.len()).rev() {
            let j = self.next_usize(i + 1);
            slice.swap(i, j);
        }
    }
}

/// Helper to sample a random ordering of unseen recipes from `unseen_mask`.
pub fn sample_unseen_deck(unseen_mask: u64, max_needed: usize, rng: &mut FastRng, out: &mut [u8; NUM_RECIPES]) -> usize {
    let mut len = 0usize;
    for idx in 0..NUM_RECIPES {
        if (unseen_mask & (1u64 << idx)) != 0 {
            out[len] = idx as u8;
            len += 1;
        }
    }
    let take = len.min(max_needed);
    for i in 0..take {
        let j = i + rng.next_usize(len - i);
        out.swap(i, j);
    }
    take
}
