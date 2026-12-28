use std::env;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use star_engine::data::{score_guest, NUM_GUESTS, NUM_RECIPES, WILD};
use star_engine::features::{extract_features, INPUT_DIM};
use star_engine::nn::StarNet;
use star_engine::party::{rank_party_choices, PartyState};
use star_engine::search::{search_cooking, search_opening, RankedMove, SearchConfig};
use star_engine::state::{ActiveRecipe, FastRng, TurnState, MAX_PLAYERS};

struct GameSpec {
    num_players: u8,
    is_classic: bool,
    storage_limit: u8,
    deck_size_override: Option<usize>,
    base_draws: [u8; MAX_PLAYERS],
    extra_guest_quota: [u8; MAX_PLAYERS],
    start_scores: [i16; MAX_PLAYERS],
    no_party: bool,
    target_score: i16,
    ally_mask: u8,
}

impl GameSpec {
    fn standard(num_players: u8, is_classic: bool) -> Self {
        Self {
            num_players,
            is_classic,
            storage_limit: if is_classic { 3 } else { 12 },
            deck_size_override: None,
            base_draws: [3; MAX_PLAYERS],
            extra_guest_quota: [0; MAX_PLAYERS],
            start_scores: [0; MAX_PLAYERS],
            no_party: false,
            target_score: 0,
            ally_mask: 0,
        }
    }

    /// Balanced domain-randomized curriculum covering EVERY mode, table size (2..8), EX asymmetric draws,
    /// boss-party deck sizes/quotas, score handicaps, and no-party knockout battles!
    fn sample_curriculum(rng: &mut FastRng) -> Self {
        let roll = rng.next_usize(100);
        if roll < 23 {
            // Extended 2p (deepest 1v1 strategic duel)
            let mut s = Self::standard(2, false);
            if rng.next_usize(6) == 0 {
                s.storage_limit = 3;
            }
            if rng.next_usize(6) == 0 {
                s.start_scores[rng.next_usize(2)] = [6, 12, 18][rng.next_usize(3)];
            }
            s
        } else if roll < 35 {
            // Classic 2p
            let mut s = Self::standard(2, true);
            if rng.next_usize(6) == 0 {
                s.start_scores[rng.next_usize(2)] = [4, 8, 12][rng.next_usize(3)];
            }
            s
        } else if roll < 45 {
            // Classic 3p..4p
            let n = (3 + rng.next_usize(2)) as u8;
            Self::standard(n, true)
        } else if roll < 71 {
            // Extended 3p..4p (26% focus: full-length 140-turn games to deck exhaustion!)
            let n = (3 + rng.next_usize(2)) as u8;
            let mut s = Self::standard(n, false);
            if rng.next_usize(6) == 0 {
                s.start_scores[rng.next_usize(n as usize)] = [6, 12][rng.next_usize(2)];
            }
            s
        } else if roll < 85 {
            // Extended 5p..8p
            let n = (5 + rng.next_usize(4)) as u8;
            Self::standard(n, false)
        } else if roll < 92 {
            // Generalized EX / Boss-Party domain randomization:
            // asymmetric draws (2..5), custom deck sizes (8..24), bonus guest quotas, handicaps!
            let n = [2u8, 2, 2, 3, 3, 4][rng.next_usize(6)];
            let is_classic = rng.next_usize(2) == 0;
            let mut s = Self::standard(n, is_classic);
            let asym_seat = rng.next_usize(n as usize);
            s.base_draws[asym_seat] = [4u8, 4, 4, 5][rng.next_usize(4)];
            if rng.next_usize(3) == 0 {
                let other = (asym_seat + 1) % (n as usize);
                s.base_draws[other] = [2u8, 3, 4][rng.next_usize(3)];
            }
            let min_deck = (n as usize) * 3 + 2;
            let max_deck = NUM_RECIPES.min(min_deck + 16);
            s.deck_size_override = Some(min_deck + rng.next_usize((max_deck - min_deck).max(1)));
            if rng.next_usize(3) == 0 {
                s.extra_guest_quota[asym_seat] = (1 + rng.next_usize(3)) as u8;
            }
            if rng.next_usize(3) == 0 {
                s.start_scores[rng.next_usize(n as usize)] = [5, 10, 15][rng.next_usize(3)];
            }
            s
        } else {
            // No-party HP / knockout battle domain randomization (2p solo boss & 3p 2-boss team!)
            let is_team = rng.next_usize(3) == 0;
            let n = if is_team { 3 } else { 2 };
            let mut s = Self::standard(n, rng.next_usize(2) == 0);
            s.no_party = true;
            s.target_score = [24i16, 30, 36, 44, 52][rng.next_usize(5)];
            if is_team {
                s.ally_mask = 0b110;
            } else if rng.next_usize(2) == 0 {
                s.base_draws[1] = 4;
            }
            s
        }
    }
}

/// 6 diverse anti-inbreeding league opponent personas!
#[derive(Clone, Copy, PartialEq, Eq)]
enum LeaguePersona {
    Normal,
    RedFarmer,
    PartyHeartSpec,
    DenialWildSpec,
    RecipeGrinder,
}

fn pick_persona_move(
    start: &TurnState,
    ranked: &[RankedMove],
    actor_s: usize,
    persona: LeaguePersona,
) -> usize {
    if persona == LeaguePersona::Normal || ranked.len() <= 1 {
        return 0;
    }
    let n = start.num_players as usize;
    let next_s = (actor_s + 1) % n;
    let base_score = start.players[actor_s].score as f32;
    let base_hearts = start.players[actor_s].hearts as f32;
    let base_wilds = start.players[actor_s].reserve[WILD] as f32;
    let base_max_col = *start.players[actor_s].color_counts.iter().max().unwrap_or(&0) as f32;
    let base_comps: f32 = start.players[actor_s].color_counts.iter().map(|&c| c as f32).sum();

    let top_k = ranked.len().min(6);
    let mut best_i = 0usize;
    let mut best_u = f32::NEG_INFINITY;
    for i in 0..top_k {
        let es = &ranked[i].end_state;
        let bonus = match persona {
            LeaguePersona::Normal => 0.0,
            LeaguePersona::RedFarmer => {
                let ds = (es.players[actor_s].score as f32) - base_score;
                0.85 * ds
            }
            LeaguePersona::PartyHeartSpec => {
                let dh = (es.players[actor_s].hearts as f32) - base_hearts;
                let mc = *es.players[actor_s].color_counts.iter().max().unwrap_or(&0) as f32;
                let dcol = (mc - base_max_col).max(0.0);
                2.2 * dh + 1.1 * dcol
            }
            LeaguePersona::DenialWildSpec => {
                let dw = (es.players[actor_s].reserve[WILD] as f32) - base_wilds;
                let mut next_threat = 0.0_f32;
                let np = &es.players[next_s];
                for r in 0..np.active_len as usize {
                    let rec = &np.active[r];
                    let mut hit = 0u8;
                    for t in 0..8 {
                        let need = rec.open_by_type[t];
                        let from_r = need.min(np.reserve[t]);
                        hit += from_r + (need - from_r).min(es.market[t]);
                    }
                    if hit + np.reserve[WILD] >= rec.open_count {
                        next_threat = 1.0;
                    }
                }
                1.5 * dw - 1.8 * next_threat
            }
            LeaguePersona::RecipeGrinder => {
                // Disciplined own-recipe completion + heart-chain + color grinder (never feeds rival reds!)
                let comps: f32 = es.players[actor_s].color_counts.iter().map(|&c| c as f32).sum();
                let dcomp = (comps - base_comps).max(0.0);
                let dh = (es.players[actor_s].hearts as f32) - base_hearts;
                let mc = *es.players[actor_s].color_counts.iter().max().unwrap_or(&0) as f32;
                let dcol = (mc - base_max_col).max(0.0);
                let pen = (es.rival_completed_this_turn as f32) * 2.5;
                2.4 * dcomp + 2.0 * dh + 0.9 * dcol - pen
            }
        };
        let u = ranked[i].value + bonus;
        if u > best_u {
            best_u = u;
            best_i = i;
        }
    }
    best_i
}

struct RecordedSample {
    num_players: u8,
    features: Vec<f32>,
    search_probs: [f32; MAX_PLAYERS],
}

fn setup_game(
    spec: &GameSpec,
    nets: &[Option<&StarNet>],
    rng: &mut FastRng,
    explore: bool,
) -> (TurnState, Vec<u8>, usize) {
    let n = spec.num_players as usize;
    let mut all_recipes: Vec<u8> = (0..NUM_RECIPES as u8).collect();
    rng.shuffle(&mut all_recipes);

    let mut st = TurnState::empty(spec.num_players, spec.is_classic);
    st.storage_limit = spec.storage_limit;
    st.no_party = spec.no_party;
    st.target_score = spec.target_score;
    st.ally_mask = spec.ally_mask;
    for p in 0..n {
        st.players[p].score = spec.start_scores[p];
        st.players[p].base_draws = spec.base_draws[p];
        st.players[p].extra_guest_quota = spec.extra_guest_quota[p];
    }

    let mut mkt_helper_slot: i32 = -1;
    if rng.next_f64() < 0.2 {
        mkt_helper_slot = rng.next_usize(9) as i32;
    }
    for s in 0..9 {
        if s as i32 == mkt_helper_slot {
            st.market_helper = rng.next_usize(4) as i8;
        } else {
            st.market[rng.next_usize(8)] += 1;
        }
        st.market_total += 1;
    }

    let mut dealt = [[0u8; 3]; MAX_PLAYERS];
    let mut deal_idx = 0usize;
    for p in 0..n {
        for k in 0..3 {
            dealt[p][k] = all_recipes[deal_idx];
            deal_idx += 1;
        }
    }
    let remaining_after_deal = all_recipes[deal_idx..].to_vec();

    let total_cards_target = if let Some(ov) = spec.deck_size_override {
        ov.min(NUM_RECIPES)
    } else if spec.is_classic {
        n * 3
    } else {
        NUM_RECIPES
    };
    let extra_cards = total_cards_target.saturating_sub(n * 3).min(remaining_after_deal.len());
    st.recipe_deck_count = (extra_cards + n) as u8;

    let mut returned: Vec<u8> = Vec::with_capacity(n);
    const PAIRS: [(usize, usize, usize); 3] = [(0, 1, 2), (0, 2, 1), (1, 2, 0)];

    for p in 0..n {
        let mut draft_st = st;
        draft_st.actor = p as u8;
        let pair_idx = if explore && rng.next_usize(8) == 0 {
            rng.next_usize(3)
        } else {
            let ranked = search_opening(&draft_st, p, dealt[p], nets[p], 3, rng.next_u64());
            ranked[0].0
        };
        let (ia, ib, iret) = PAIRS[pair_idx];
        let ca = dealt[p][ia];
        let cb = dealt[p][ib];
        let cret = dealt[p][iret];
        st.players[p].push_recipe(ActiveRecipe::from_def(ca));
        st.players[p].push_recipe(ActiveRecipe::from_def(cb));
        st.unseen_mask &= !(1u64 << ca);
        st.unseen_mask &= !(1u64 << cb);
        returned.push(cret);
    }

    let mut main_deck: Vec<u8> = Vec::with_capacity(extra_cards + returned.len());
    main_deck.extend_from_slice(&remaining_after_deal[..extra_cards]);
    main_deck.extend_from_slice(&returned);
    rng.shuffle(&mut main_deck);

    st.unseen_mask = 0;
    for &c in &main_deck {
        st.unseen_mask |= 1u64 << c;
    }
    st.recipe_deck_count = main_deck.len() as u8;
    st.actor = 0;
    st.draws_left = st.players[0].base_draws.max(1);
    (st, main_deck, 0)
}

fn simulate_party_phase(st: &TurnState, rng: &mut FastRng, fast_mode: bool) -> [i32; MAX_PLAYERS] {
    let n = st.num_players as usize;
    let mut scores = [0i32; MAX_PLAYERS];
    let mut colors = [[0u8; 4]; MAX_PLAYERS];
    let mut quotas = [0u8; MAX_PLAYERS];
    for p in 0..n {
        scores[p] = st.players[p].score as i32;
        colors[p] = st.players[p].color_counts;
        quotas[p] = st.players[p].total_guest_quota();
    }
    if st.no_party {
        return scores;
    }

    let mut queue: Vec<u8> = Vec::new();
    let mut rem = quotas;
    let start = (st.last_completer as usize) % n;
    loop {
        let mut any = false;
        for offset in 0..n {
            let s = (start + offset) % n;
            if rem[s] > 0 {
                queue.push(s as u8);
                rem[s] -= 1;
                any = true;
            }
        }
        if !any {
            break;
        }
    }

    let total_picks = queue.len();
    let num_packs = ((total_picks + NUM_GUESTS - 1) / NUM_GUESTS).max(1) + 1;
    let mut full_deck: Vec<u8> = Vec::with_capacity(num_packs * NUM_GUESTS);
    for _ in 0..num_packs {
        let mut pack: Vec<u8> = (0..NUM_GUESTS as u8).collect();
        rng.shuffle(&mut pack);
        full_deck.extend_from_slice(&pack);
    }

    let mut owned = [0u32; MAX_PLAYERS];
    let mut open: Vec<u8> = Vec::new();
    let mut cursor = 0usize;
    let samples = if fast_mode { 64 } else { 160 };

    for step in 0..queue.len() {
        let actor = queue[step] as usize;
        while open.len() < 3 && cursor < full_deck.len() {
            open.push(full_deck[cursor]);
            cursor += 1;
        }
        let elig_open: Vec<u8> = open
            .iter()
            .copied()
            .filter(|&g| (owned[actor] & (1 << g)) == 0)
            .collect();

        let rem_in_pack_end = ((cursor / NUM_GUESTS) + 1) * NUM_GUESTS;
        let top_pack: Vec<u8> = full_deck[cursor..rem_in_pack_end.min(full_deck.len())].to_vec();
        let later_packs = full_deck.len().saturating_sub(rem_in_pack_end) / NUM_GUESTS;

        let ps = PartyState {
            num_players: n,
            scores,
            color_counts: colors,
            owned_masks: owned,
            open_guests: elig_open.clone(),
            queue: queue[step..].to_vec(),
            top_pack,
            later_packs,
            ally_mask: st.ally_mask,
        };
        let ranked = rank_party_choices(&ps, cursor < full_deck.len(), samples, rng.next_u64());
        let choice = ranked.first().map(|r| r.choice_idx).unwrap_or(-1);

        let picked_card: Option<u8> = if choice >= 0 && (choice as usize) < elig_open.len() {
            let card = elig_open[choice as usize];
            if let Some(pos) = open.iter().position(|&x| x == card) {
                open.remove(pos);
            }
            Some(card)
        } else {
            let mut found = None;
            for pos in cursor..full_deck.len() {
                let c = full_deck[pos];
                if (owned[actor] & (1 << c)) == 0 {
                    found = Some(c);
                    full_deck.swap(cursor, pos);
                    cursor += 1;
                    break;
                }
            }
            found
        };

        if let Some(card) = picked_card {
            scores[actor] += score_guest(card as usize, &colors[actor]);
            owned[actor] |= 1 << card;
        }
    }

    scores
}

fn compute_win_shares(scores: &[i32; MAX_PLAYERS], n: usize, ally_mask: u8) -> [f32; MAX_PLAYERS] {
    let mut shares = [0.0_f32; MAX_PLAYERS];
    if ally_mask != 0 {
        let mut team_best = i32::MIN;
        let mut enemy_best = i32::MIN;
        let mut team_cnt = 0;
        for p in 0..n {
            if (ally_mask & (1 << p)) != 0 {
                team_best = team_best.max(scores[p]);
                team_cnt += 1;
            } else {
                enemy_best = enemy_best.max(scores[p]);
            }
        }
        if team_best > enemy_best {
            for p in 0..n {
                if (ally_mask & (1 << p)) != 0 {
                    shares[p] = 1.0 / (team_cnt.max(1) as f32);
                }
            }
        } else if enemy_best > team_best {
            for p in 0..n {
                if (ally_mask & (1 << p)) == 0 {
                    shares[p] = 1.0;
                }
            }
        } else {
            for p in 0..n {
                shares[p] = 1.0 / (n as f32);
            }
        }
        return shares;
    }

    let mut best = i32::MIN;
    let mut cnt = 0;
    for p in 0..n {
        if scores[p] > best {
            best = scores[p];
            cnt = 1;
        } else if scores[p] == best {
            cnt += 1;
        }
    }
    let sh = 1.0 / (cnt.max(1) as f32);
    for p in 0..n {
        if scores[p] == best {
            shares[p] = sh;
        }
    }
    shares
}

struct ContrastiveGroup {
    num_players: u8,
    actor: u8,
    k: u8,
    q_vals: [f32; 6],
    base_vals: [f32; 6],
    features: Vec<f32>,
}

struct ValueRecord {
    num_players: u8,
    wp: [f32; MAX_PLAYERS],
    margin_pts: [f32; MAX_PLAYERS],
    aux_hearts: [f32; MAX_PLAYERS],
    aux_comps: [f32; MAX_PLAYERS],
    aux_party: [f32; MAX_PLAYERS],
    aux_cook: [f32; MAX_PLAYERS],
    features: Vec<f32>,
}

fn play_self_play_game(
    net: Option<&StarNet>,
    opponent_net: Option<&StarNet>,
    league_prob: usize,
    rng: &mut FastRng,
    out_samples: &mut Vec<ValueRecord>,
    out_groups: &mut Vec<ContrastiveGroup>,
) {
    let spec = GameSpec::sample_curriculum(rng);
    let n = spec.num_players as usize;
    let mut nets: Vec<Option<&StarNet>> = vec![net; n];
    let mut personas: Vec<LeaguePersona> = vec![LeaguePersona::Normal; n];

    // 6-Archetype Anti-Inbreeding League!
    if rng.next_usize(100) < league_prob {
        let archetype = rng.next_usize(6);
        let (opp_model, opp_persona) = match archetype {
            0 => (opponent_net, LeaguePersona::Normal),
            1 => (None, LeaguePersona::Normal),
            2 => (opponent_net.or(net), LeaguePersona::RedFarmer),
            3 => (opponent_net.or(net), LeaguePersona::PartyHeartSpec),
            4 => (opponent_net.or(net), LeaguePersona::DenialWildSpec),
            _ => (opponent_net.or(net), LeaguePersona::RecipeGrinder),
        };
        let champ_seat = rng.next_usize(n);
        for p in 0..n {
            if p != champ_seat && (n == 2 || rng.next_usize(3) < 2) {
                nets[p] = opp_model;
                personas[p] = opp_persona;
            }
        }
    }

    let (mut st, deck, mut deck_cursor) = setup_game(&spec, &nets, rng, true);

    let mut recorded: Vec<RecordedSample> = Vec::with_capacity(96);
    let max_turns = if spec.is_classic { 60 } else { 140 };

    for turn_idx in 0..max_turns {
        if st.is_cooking_terminal() {
            break;
        }
        let actor_s = st.actor as usize;
        let actor_net = nets[actor_s];
        let cfg = SearchConfig::self_play(&st, rng.next_u64());
        let ranked = search_cooking(&st, actor_net, &cfg);
        if ranked.is_empty() {
            break;
        }

        if personas[actor_s] == LeaguePersona::Normal
            && ranked.len() >= 2
            && !st.is_cooking_terminal()
        {
            let mut picked_indices: Vec<usize> = Vec::with_capacity(6);
            let mut seen_h: Vec<u64> = Vec::with_capacity(6);
            for (idx, r) in ranked.iter().enumerate() {
                let h = r.end_state.state_hash();
                if !seen_h.contains(&h) {
                    seen_h.push(h);
                    picked_indices.push(idx);
                    if picked_indices.len() >= 5 {
                        break;
                    }
                }
            }
            if picked_indices.len() < 6 && ranked.len() > 6 {
                for idx in (ranked.len() / 2)..ranked.len() {
                    let h = ranked[idx].end_state.state_hash();
                    if !seen_h.contains(&h) {
                        seen_h.push(h);
                        picked_indices.push(idx);
                        break;
                    }
                }
            }
            if picked_indices.len() >= 2 {
                let k = picked_indices.len();
                let mut q_vals = [0.0_f32; 6];
                let mut base_vals = [0.0_f32; 6];
                let mut grp_feats = Vec::with_capacity(k * n * INPUT_DIM);
                for (ci, &r_idx) in picked_indices.iter().enumerate() {
                    let cand = &ranked[r_idx];
                    q_vals[ci] = cand.value;
                    base_vals[ci] = star_engine::nn::evaluate_for_seat(&cand.end_state, actor_s, None);
                    let f = extract_features(&cand.end_state);
                    for p in 0..n {
                        grp_feats.extend_from_slice(&f.inputs[p]);
                    }
                }
                out_groups.push(ContrastiveGroup {
                    num_players: spec.num_players,
                    actor: actor_s as u8,
                    k: k as u8,
                    q_vals,
                    base_vals,
                    features: grp_feats,
                });
            }
        }

        let mut is_random_explore = false;
        let chosen_idx = if personas[actor_s] != LeaguePersona::Normal {
            pick_persona_move(&st, &ranked, actor_s, personas[actor_s])
        } else if ranked.len() > 1 && rng.next_usize(100) < 7 {
            is_random_explore = true;
            rng.next_usize(ranked.len().min(12))
        } else if ranked.len() > 1 && turn_idx < 12 && rng.next_usize(100) < 28 {
            let temp = if turn_idx < 5 { 1.5_f32 } else { 0.75_f32 };
            let top_k = ranked.len().min(5);
            let max_v = ranked[0].value;
            let mut weights = [0.0_f32; 5];
            let mut sum_w = 0.0_f32;
            for i in 0..top_k {
                let w = ((ranked[i].value - max_v) / temp).exp();
                weights[i] = w;
                sum_w += w;
            }
            let r = (rng.next_f64() as f32) * sum_w;
            let mut acc = 0.0_f32;
            let mut sel = 0usize;
            for i in 0..top_k {
                acc += weights[i];
                if acc >= r {
                    sel = i;
                    break;
                }
            }
            sel
        } else {
            0
        };

        let chosen = &ranked[chosen_idx];
        let pre_mat_st = chosen.end_state;
        let has_pending_rep = (0..n).any(|p| pre_mat_st.players[p].drawn_replacements > 0);
        let mut next_st = pre_mat_st;

        for offset in 0..n {
            let seat = (st.actor as usize + offset) % n;
            while next_st.players[seat].drawn_replacements > 0 && deck_cursor < deck.len() {
                let card_idx = deck[deck_cursor];
                deck_cursor += 1;
                next_st.unseen_mask &= !(1u64 << card_idx);
                next_st.players[seat].drawn_replacements -= 1;
                next_st.players[seat].push_recipe(ActiveRecipe::from_def(card_idx));
            }
        }

        let eval_out = match actor_net {
            Some(m) => m.evaluate(&next_st),
            None => star_engine::nn::eval_bootstrap(&next_st),
        };
        let mut search_probs = eval_out.win_probs;
        if !is_random_explore && personas[actor_s] == LeaguePersona::Normal {
            let wp_scale = 5.5 + (next_st.recipe_deck_count.min(28) as f32) * 0.22;
            let search_wp = (1.0 / (1.0 + (-chosen.value / wp_scale).exp())).clamp(0.01, 0.99);
            if n == 2 {
                search_probs[actor_s] = 0.55 * search_wp + 0.45 * search_probs[actor_s];
                search_probs[1 - actor_s] = 1.0 - search_probs[actor_s];
            } else {
                let blended = 0.40 * search_wp + 0.60 * search_probs[actor_s];
                let other_sum: f32 = (0..n).filter(|&p| p != actor_s).map(|p| search_probs[p]).sum();
                search_probs[actor_s] = blended;
                let rem = (1.0 - blended).max(0.0);
                if other_sum > 1e-6 {
                    let scale = rem / other_sum;
                    for p in 0..n {
                        if p != actor_s {
                            search_probs[p] *= scale;
                        }
                    }
                }
            }
        }

        if has_pending_rep {
            let pre_feats = extract_features(&pre_mat_st);
            let mut pre_flat = Vec::with_capacity(n * INPUT_DIM);
            for p in 0..n {
                pre_flat.extend_from_slice(&pre_feats.inputs[p]);
            }
            recorded.push(RecordedSample {
                num_players: spec.num_players,
                features: pre_flat,
                search_probs,
            });
        }

        let feats = extract_features(&next_st);
        let mut flat = Vec::with_capacity(n * INPUT_DIM);
        for p in 0..n {
            flat.extend_from_slice(&feats.inputs[p]);
        }
        recorded.push(RecordedSample {
            num_players: spec.num_players,
            features: flat,
            search_probs,
        });

        st = next_st;
        if st.is_cooking_terminal() {
            break;
        }
        st.advance_next_player(rng, &deck, &mut deck_cursor);
    }

    let final_scores = simulate_party_phase(&st, rng, true);
    let win_shares = compute_win_shares(&final_scores, n, st.ally_mask);
    let mut mean_final = 0.0_f32;
    for p in 0..n {
        mean_final += final_scores[p] as f32;
    }
    mean_final /= n as f32;

    let mut margin_pts = [0.0_f32; MAX_PLAYERS];
    let mut aux_hearts = [0.0_f32; MAX_PLAYERS];
    let mut aux_comps = [0.0_f32; MAX_PLAYERS];
    let mut aux_party = [0.0_f32; MAX_PLAYERS];
    let mut aux_cook = [0.0_f32; MAX_PLAYERS];
    for p in 0..n {
        let cook_sc = st.players[p].score as f32;
        let fin_sc = final_scores[p] as f32;
        margin_pts[p] = fin_sc - mean_final;
        aux_hearts[p] = (st.players[p].hearts as f32) / 10.0;
        let comps: u16 = st.players[p].color_counts.iter().map(|&c| c as u16).sum();
        aux_comps[p] = (comps as f32) / 16.0;
        aux_party[p] = (fin_sc - cook_sc) / 80.0;
        aux_cook[p] = cook_sc / 100.0;
    }

    for rec in recorded {
        let mut blended_wp = [0.0_f32; MAX_PLAYERS];
        let mut sum_w = 0.0_f32;
        for p in 0..n {
            let v = 0.72 * win_shares[p] + 0.28 * rec.search_probs[p];
            blended_wp[p] = v;
            sum_w += v;
        }
        if sum_w > 0.0 {
            for p in 0..n {
                blended_wp[p] /= sum_w;
            }
        }
        out_samples.push(ValueRecord {
            num_players: rec.num_players,
            wp: blended_wp,
            margin_pts,
            aux_hearts,
            aux_comps,
            aux_party,
            aux_cook,
            features: rec.features,
        });
    }
}

fn run_generate(args: &[String]) {
    let mut num_games: usize = 2400;
    let mut threads: usize = 18;
    let mut seed: u64 = 12345;
    let mut out_path = String::from("shard.bin");
    let mut weights_path: Option<String> = None;
    let mut opp_path: Option<String> = None;
    let mut league_prob: usize = 45;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--games" => { i += 1; num_games = args[i].parse().unwrap(); }
            "--threads" => { i += 1; threads = args[i].parse().unwrap(); }
            "--seed" => { i += 1; seed = args[i].parse().unwrap(); }
            "--out" => { i += 1; out_path = args[i].clone(); }
            "--weights" => { i += 1; weights_path = Some(args[i].clone()); }
            "--opponent" => { i += 1; opp_path = Some(args[i].clone()); }
            "--league-prob" => { i += 1; league_prob = args[i].parse().unwrap(); }
            _ => {}
        }
        i += 1;
    }

    let net_owned: Option<StarNet> = weights_path.as_ref().map(|p| {
        let bytes = fs::read(p).expect("Failed to read weights file");
        StarNet::from_bytes(&bytes).expect("Invalid STR7 StarNet weights")
    });
    let opp_owned: Option<StarNet> = opp_path.as_ref().map(|p| {
        let bytes = fs::read(p).expect("Failed to read opponent weights file");
        StarNet::from_bytes(&bytes).expect("Invalid opponent STR7 StarNet weights")
    });
    let net_ref = net_owned.as_ref();
    let opp_ref = opp_owned.as_ref();

    let t0 = Instant::now();
    let done = AtomicUsize::new(0);
    let games_per_thread = (num_games + threads - 1) / threads;

    let all_chunks: Vec<(Vec<ValueRecord>, Vec<ContrastiveGroup>)> =
        std::thread::scope(|scope| {
            let mut handles = Vec::with_capacity(threads);
            for tid in 0..threads {
                let done_ref = &done;
                handles.push(scope.spawn(move || {
                    let mut rng = FastRng::new(seed ^ ((tid as u64 + 1).wrapping_mul(0x9e3779b97f4a7c15)));
                    let mut local_val = Vec::with_capacity(games_per_thread * 32);
                    let mut local_grp = Vec::with_capacity(games_per_thread * 20);
                    let start_g = tid * games_per_thread;
                    let end_g = (start_g + games_per_thread).min(num_games);
                    for _ in start_g..end_g {
                        play_self_play_game(net_ref, opp_ref, league_prob, &mut rng, &mut local_val, &mut local_grp);
                        done_ref.fetch_add(1, Ordering::Relaxed);
                    }
                    (local_val, local_grp)
                }));
            }
            handles.into_iter().map(|h| h.join().unwrap()).collect()
        });

    let total_samples: usize = all_chunks.iter().map(|(v, _)| v.len()).sum();
    let total_groups: usize = all_chunks.iter().map(|(_, g)| g.len()).sum();
    let f = File::create(&out_path).expect("Failed to create shard file");
    let mut w = BufWriter::with_capacity(1 << 21, f);
    // SHD4 header: magic "SHD4" + num_val u32 + num_groups u32 + INPUT_DIM u32
    w.write_all(b"SHD4").unwrap();
    w.write_all(&(total_samples as u32).to_le_bytes()).unwrap();
    w.write_all(&(total_groups as u32).to_le_bytes()).unwrap();
    w.write_all(&(INPUT_DIM as u32).to_le_bytes()).unwrap();
    for (vals, _) in &all_chunks {
        for v in vals {
            let np = v.num_players as usize;
            w.write_all(&[v.num_players]).unwrap();
            for p in 0..np {
                w.write_all(&v.wp[p].to_le_bytes()).unwrap();
            }
            for p in 0..np {
                w.write_all(&v.margin_pts[p].to_le_bytes()).unwrap();
            }
            for p in 0..np {
                w.write_all(&v.aux_hearts[p].to_le_bytes()).unwrap();
            }
            for p in 0..np {
                w.write_all(&v.aux_comps[p].to_le_bytes()).unwrap();
            }
            for p in 0..np {
                w.write_all(&v.aux_party[p].to_le_bytes()).unwrap();
            }
            for p in 0..np {
                w.write_all(&v.aux_cook[p].to_le_bytes()).unwrap();
            }
            for &fv in &v.features {
                w.write_all(&fv.to_le_bytes()).unwrap();
            }
        }
    }
    for (_, grps) in &all_chunks {
        for g in grps {
            w.write_all(&[g.num_players, g.actor, g.k]).unwrap();
            for ci in 0..(g.k as usize) {
                w.write_all(&g.q_vals[ci].to_le_bytes()).unwrap();
            }
            for ci in 0..(g.k as usize) {
                w.write_all(&g.base_vals[ci].to_le_bytes()).unwrap();
            }
            for &fv in &g.features {
                w.write_all(&fv.to_le_bytes()).unwrap();
            }
        }
    }
    w.flush().unwrap();

    let secs = t0.elapsed().as_secs_f64();
    println!(
        "Generated {} games ({} val pos, {} contrastive groups) in {:.2}s ({:.1} games/s) -> {}",
        num_games,
        total_samples,
        total_groups,
        secs,
        (num_games as f64) / secs.max(1e-6),
        out_path
    );
}

fn play_match_pair(
    spec: &GameSpec,
    challenger: Option<&StarNet>,
    incumbent: Option<&StarNet>,
    seed: u64,
    worlds: usize,
    plies: usize,
) -> (f64, f64) {
    let n = spec.num_players as usize;
    let mut c_score = 0.0_f64;
    let mut i_score = 0.0_f64;

    for swap in 0..2 {
        let mut rng = FastRng::new(seed);
        let c_seat = swap % n;
        let mut nets: Vec<Option<&StarNet>> = vec![incumbent; n];
        nets[c_seat] = challenger;

        let (mut st, deck, mut deck_cursor) = setup_game(spec, &nets, &mut rng, false);
        let max_turns = if spec.is_classic { 45 } else { 140 };
        for _ in 0..max_turns {
            if st.is_cooking_terminal() {
                break;
            }
            let actor = st.actor as usize;
            let cfg = SearchConfig {
                worlds,
                plies,
                max_contenders: if n <= 2 { 10 } else if n <= 4 { 8 } else { 6 },
                beam_width_override: None,
                seed: rng.next_u64(),
            };
            let ranked = search_cooking(&st, nets[actor], &cfg);
            if ranked.is_empty() {
                break;
            }
            let mut next_st = ranked[0].end_state;
            for offset in 0..n {
                let seat = (actor + offset) % n;
                while next_st.players[seat].drawn_replacements > 0 && deck_cursor < deck.len() {
                    let card_idx = deck[deck_cursor];
                    deck_cursor += 1;
                    next_st.unseen_mask &= !(1u64 << card_idx);
                    next_st.players[seat].drawn_replacements -= 1;
                    next_st.players[seat].push_recipe(ActiveRecipe::from_def(card_idx));
                }
            }
            st = next_st;
            if st.is_cooking_terminal() {
                break;
            }
            st.advance_next_player(&mut rng, &deck, &mut deck_cursor);
        }

        let final_scores = simulate_party_phase(&st, &mut rng, false);
        let shares = compute_win_shares(&final_scores, n, st.ally_mask);
        c_score += shares[c_seat] as f64;
        let ref_seat = (c_seat + 1) % n;
        i_score += shares[ref_seat] as f64;
    }
    (c_score, i_score)
}

fn run_bench(args: &[String]) {
    let mut pairs_per_cell: usize = 30;
    let mut threads: usize = 18;
    let mut seed: u64 = 77777;
    let mut chall_path: Option<String> = None;
    let mut inc_path: Option<String> = None;
    let mut worlds: usize = 4;
    let mut plies: usize = 3;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--pairs" => { i += 1; pairs_per_cell = args[i].parse().unwrap(); }
            "--threads" => { i += 1; threads = args[i].parse().unwrap(); }
            "--seed" => { i += 1; seed = args[i].parse().unwrap(); }
            "--challenger" => { i += 1; chall_path = Some(args[i].clone()); }
            "--incumbent" => { i += 1; inc_path = Some(args[i].clone()); }
            "--worlds" => { i += 1; worlds = args[i].parse().unwrap(); }
            "--plies" => { i += 1; plies = args[i].parse().unwrap(); }
            _ => {}
        }
        i += 1;
    }

    let c_net = chall_path.as_ref().map(|p| {
        StarNet::from_bytes(&fs::read(p).expect("read challenger")).expect("valid STR7 challenger")
    });
    let i_net = inc_path.as_ref().map(|p| {
        StarNet::from_bytes(&fs::read(p).expect("read incumbent")).expect("valid STR7 incumbent")
    });

    let cells: &[(&str, u8, bool)] = &[
        ("classic-2p", 2, true),
        ("extended-2p", 2, false),
        ("classic-4p", 4, true),
        ("extended-4p", 4, false),
        ("extended-6p", 6, false),
        ("extended-8p", 8, false),
    ];

    let t0 = Instant::now();
    let mut total_c = 0.0_f64;
    let mut total_i = 0.0_f64;
    for &(label, np, is_c) in cells {
        let cell_plies = if np <= 4 { plies } else { plies.min(2) };
        let res: Vec<(f64, f64)> = std::thread::scope(|scope| {
            let chunk = (pairs_per_cell + threads - 1) / threads;
            let mut handles = Vec::new();
            for tid in 0..threads {
                let c_ref = c_net.as_ref();
                let i_ref = i_net.as_ref();
                handles.push(scope.spawn(move || {
                    let s0 = tid * chunk;
                    let s1 = (s0 + chunk).min(pairs_per_cell);
                    let spec = GameSpec::standard(np, is_c);
                    let mut lc = 0.0;
                    let mut li = 0.0;
                    for k in s0..s1 {
                        let gseed = seed ^ ((np as u64) << 40) ^ ((is_c as u64) << 36) ^ (k as u64 + 1).wrapping_mul(0x517cc1b727220a95);
                        let (a, b) = play_match_pair(&spec, c_ref, i_ref, gseed, worlds, cell_plies);
                        lc += a;
                        li += b;
                    }
                    (lc, li)
                }));
            }
            handles.into_iter().map(|h| h.join().unwrap()).collect()
        });
        let cc: f64 = res.iter().map(|x| x.0).sum();
        let ii: f64 = res.iter().map(|x| x.1).sum();
        let games = (pairs_per_cell * 2) as f64;
        let pct_c = 100.0 * cc / games;
        let pct_i = 100.0 * ii / games;
        let wr = cc / (cc + ii).max(1e-9);
        let elo = if wr <= 0.001 { -400.0 } else if wr >= 0.999 { 400.0 } else { 400.0 * (wr / (1.0 - wr)).log10() };
        println!(
            "{:13} | games {:3} | chall {:5.1}% vs inc {:5.1}% | paired Elo {:+6.1}",
            label, pairs_per_cell * 2, pct_c, pct_i, elo
        );
        total_c += cc;
        total_i += ii;
    }
    let wr = total_c / (total_c + total_i).max(1e-9);
    let elo = 400.0 * (wr / (1.0 - wr)).log10();
    println!(
        "OVERALL       | paired share {:5.1}% | Elo {:+6.1} | elapsed {:.1}s",
        100.0 * wr,
        elo,
        t0.elapsed().as_secs_f64()
    );
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: star_train <generate|bench> [options]");
        std::process::exit(1);
    }
    match args[1].as_str() {
        "generate" => run_generate(&args[2..]),
        "bench" => run_bench(&args[2..]),
        other => {
            eprintln!("Unknown command: {}", other);
            std::process::exit(1);
        }
    }
}
