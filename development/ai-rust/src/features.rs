use crate::data::{
    expected_party_score_float, marginal_heart_value, score_guest, NUM_GUESTS, NUM_RECIPES, RECIPES,
    WILD,
};
use crate::state::{ActiveRecipe, PlayerState, TurnState, MAX_PLAYERS};

pub const PLAYER_FEAT_DIM: usize = 176;
pub const GLOBAL_FEAT_DIM: usize = 32;
pub const INPUT_DIM: usize = PLAYER_FEAT_DIM + GLOBAL_FEAT_DIM; // 208

pub struct ExtractedFeatures {
    pub num_players: usize,
    pub inputs: [[f32; INPUT_DIM]; MAX_PLAYERS],
    pub analytic_scores: [f32; MAX_PLAYERS],
}

#[derive(Clone, Copy, Default)]
pub struct AnalyticSummary {
    pub projected: [f32; MAX_PLAYERS],
    pub recipe_pot: [f32; MAX_PLAYERS],
    pub party_now: [f32; MAX_PLAYERS],
    pub party_proj: [f32; MAX_PLAYERS],
    pub heart_now: [f32; MAX_PLAYERS],
    pub clash: [f32; MAX_PLAYERS],
    pub live_heart_lvl: [f32; MAX_PLAYERS],
    pub unseen_h_in: [f32; 4],
    pub unseen_col: [f32; 4],
    pub unseen_pts: f32,
    pub unseen_slots: f32,
}

fn estimate_turns_to_end(p: &PlayerState) -> u8 {
    if p.active_len == 0 {
        return 0;
    }
    let mut rem = p.reserve;
    let mut total_open = 0u8;
    let mut total_matched = 0u8;
    for r in 0..p.active_len as usize {
        let rec = &p.active[r];
        total_open += rec.open_count;
        let mut ord = 0u8;
        for t in 0..8 {
            let u = rec.open_by_type[t].min(rem[t]);
            ord += u;
            rem[t] -= u;
        }
        let miss = rec.open_count - ord;
        let wu = miss.min(rem[WILD]);
        rem[WILD] -= wu;
        total_matched += ord + wu;
    }
    let mut spare_nw = 0u8;
    for t in 0..8 {
        spare_nw += rem[t];
    }
    let conv_w = spare_nw / 3;
    let need = total_open.saturating_sub(total_matched).saturating_sub(conv_w);
    if need <= 1 {
        0
    } else if need <= 3 {
        1
    } else {
        2
    }
}

/// Fast, completely generalized analytical board summary (ZERO regime-specific hardcoded tables!).
/// Computes exact sequential 2-recipe reserve matching, exact Party EV, live heart-chain protection,
/// duplicate-slot friction, red-slot table magnetism, shared-color clash, and endgame deadlines.
/// Works seamlessly across 2..8p, Classic, Extended, Soul Melter EX, Boss Party, and Boss Knockout!
pub fn compute_analytic_summary(s: &TurnState) -> AnalyticSummary {
    let n = (s.num_players as usize).clamp(2, MAX_PLAYERS);
    let mut out = AnalyticSummary::default();

    // Unseen recipe distribution
    let mut uc = 0u32;
    let mut uh = [0.0_f32; 4];
    let mut ucol = [0.0_f32; 4];
    let mut upts = 0.0_f32;
    let mut uslots = 0.0_f32;
    for idx in 0..NUM_RECIPES {
        if (s.unseen_mask & (1u64 << idx)) != 0 {
            let def = &RECIPES[idx];
            uc += 1;
            uh[def.heart_in as usize] += 1.0;
            ucol[def.color as usize] += 1.0;
            upts += def.points as f32;
            uslots += def.total_slots as f32;
        }
    }
    if uc > 0 {
        let inv = 1.0 / (uc as f32);
        for k in 0..4 {
            out.unseen_h_in[k] = uh[k] * inv;
            out.unseen_col[k] = ucol[k] * inv;
        }
        out.unseen_pts = upts * inv;
        out.unseen_slots = uslots * inv;
    } else {
        out.unseen_h_in = [0.25; 4];
        out.unseen_col = [0.25; 4];
        out.unseen_pts = 4.5;
        out.unseen_slots = 3.4;
    }

    let copies = s.estimated_guest_copies();
    let deck_empty = s.recipe_deck_count == 0;
    let eff_factions = if s.ally_mask != 0 {
        let mut allies = 0usize;
        for p in 0..n {
            if (s.ally_mask & (1 << p)) != 0 {
                allies += 1;
            }
        }
        (n - allies + usize::from(allies > 0)).max(2)
    } else {
        n
    };
    let is_multi = eff_factions >= 3;
    let extra_players = eff_factions.saturating_sub(2) as f32;
    let turns_per_player = (s.recipe_deck_count as f32) / (n as f32);
    let long_game = ((turns_per_player - 2.0) / 10.0).clamp(0.0, 1.0);
    let deck_frac = if !deck_empty {
        ((s.recipe_deck_count as f32) / 20.0).min(1.0)
    } else {
        0.0
    };
    let turns_scale = if !deck_empty {
        (turns_per_player / 4.2).min(1.0)
    } else {
        0.0
    };

    let mut tte = [5u8; MAX_PLAYERS];
    if deck_empty {
        for i in 0..n {
            tte[i] = estimate_turns_to_end(&s.players[i]);
        }
    }

    let mut p_tot_col = [0.0_f32; MAX_PLAYERS];
    for i in 0..n {
        let cc = &s.players[i].color_counts;
        p_tot_col[i] = (cc[0] + cc[1] + cc[2] + cc[3]) as f32;
    }

    for i in 0..n {
        let p = &s.players[i];
        let cc = p.color_counts;
        let cur_q = p.total_guest_quota() as f32;
        let est_fut = if !deck_empty {
            turns_per_player + (p.active_len as f32) * 0.55
        } else {
            (p.active_len as f32) * 0.45
        };
        let proj_q = (cur_q
            + if !deck_empty {
                (est_fut * if n == 2 && !s.is_classic { 0.36 } else { 0.28 }).min(5.0)
            } else {
                0.0
            })
        .min(20.0);

        let future_frac = if !deck_empty {
            let cap = if n == 2 && !s.is_classic {
                0.62
            } else if n == 2 {
                0.35
            } else {
                0.16
            };
            ((s.recipe_deck_count as f32) / 26.0).min(cap)
        } else {
            0.0
        };

        let (p_now, p_proj, h_now, eff_heart) = if s.no_party {
            (0.0, 0.0, 0.0, 0.0)
        } else {
            let pn = expected_party_score_float(&cc, cur_q, copies);
            let pp = expected_party_score_float(&cc, proj_q, copies);
            let hn = marginal_heart_value(&cc, cur_q, copies);
            // Project future color growth continuously from remaining deck turns per player!
            // In 2p Extended (turns_per_player ~ 16), completing a sweet or earning a heart
            // compounds with future same-color sweets; in Classic or 8p, grow_total is tiny.
            let grow = turns_per_player.min(12.0);
            let mut dom0 = 0usize;
            for k in 1..4 {
                if cc[k] > cc[dom0] {
                    dom0 = k;
                }
            }
            let partner = match dom0 { 0 => 1, 1 => 0, 2 => 3, _ => 2 };
            let mut gc = [0u8; 4];
            for k in 0..4 {
                let share = if k == dom0 { 0.36 } else if k == partner { 0.28 } else { 0.18 };
                gc[k] = ((cc[k] as f32) + grow * share).round().min(12.0) as u8;
            }
            let hp = marginal_heart_value(&gc, proj_q, copies).max(3.2);
            let h_scale = 1.08 + 0.36 * (turns_per_player / 14.0).min(1.0) * if n == 2 { 1.0 } else { 0.35 };
            let eh = ((1.0 - future_frac) * hn + future_frac * hp) * h_scale;
            (pn, pp, hn, eh)
        };
        out.party_now[i] = p_now;
        out.party_proj[i] = p_proj;
        out.heart_now[i] = h_now;

        let guest_val = (1.0 - future_frac) * p_now + future_frac * p_proj;
        let earned_heart_upside = if !deck_empty && !s.no_party && p.hearts > 0 {
            (p.hearts as f32)
                * (eff_heart - h_now).max(0.0)
                * if n == 2 && !s.is_classic { 0.65 } else { 0.38 }
        } else {
            0.0
        };

        // Shared-color guest contention against rivals
        let mut clash = 0.0_f32;
        if !s.no_party {
            for k in 0..4 {
                let own_c = cc[k] as f32;
                if own_c <= 1.0 {
                    continue;
                }
                let mut rp = 0.0_f32;
                for j in 0..n {
                    if j == i {
                        continue;
                    }
                    let rc = s.players[j].color_counts[k] as f32;
                    if rc >= 2.0 {
                        rp += (rc / p_tot_col[j].max(2.0)) * (rc / 3.0).min(1.0);
                    }
                }
                if rp > 0.0 {
                    clash += own_c * rp.min(1.2) * if k < 2 { 0.44 } else { 0.36 };
                }
            }
        }
        out.clash[i] = clash;

        let mut min_other = 5u8;
        if deck_empty {
            for j in 0..n {
                if j != i && tte[j] < min_other {
                    min_other = tte[j];
                }
            }
        }

        // Live heart chain detection across active recipes
        let mut live_h: f32 = 0.0;
        for r in 0..p.active_len as usize {
            if p.last_heart_out >= 0 && p.last_heart_out == p.active[r].heart_in as i8 {
                live_h = live_h.max(0.5);
                if p.active_len == 2 && p.active[r].heart_out == p.active[1 - r].heart_in {
                    live_h = 1.0;
                }
            }
        }
        out.live_heart_lvl[i] = live_h;

        // Exact sequential 2-recipe reserve matching & heart-chain ordering
        let mut best_pot = 0.0_f32;
        let order_len = p.active_len as usize;
        let orders: &[[usize; 2]] = if order_len == 2 {
            &[[0, 1], [1, 0]]
        } else if order_len == 1 {
            &[[0, 0]]
        } else {
            &[]
        };

        if order_len > 0 {
            let base_q = (1.0 - future_frac) * cur_q + future_frac * proj_q;
            for ord in orders {
                let mut rem = p.reserve;
                let mut last_h = p.last_heart_out;
                let mut c_cur = cc;
                let mut q_cur = base_q;
                let mut g_cur = if s.no_party {
                    0.0
                } else {
                    expected_party_score_float(&c_cur, q_cur, copies)
                };
                let mut pot = 0.0_f32;
                let mut tot_matched = 0u8;

                for oi in 0..order_len {
                    let rec = &p.active[ord[oi]];
                    let mut ord_m = 0u8;
                    let mut dup_pen = 0.0_f32;
                    for t in 0..8 {
                        let need = rec.open_by_type[t];
                        if need > 0 {
                            let use_t = need.min(rem[t]);
                            ord_m += use_t;
                            rem[t] -= use_t;
                            let rem_open = need - use_t;
                            if rem_open >= 2 {
                                dup_pen += ((rem_open - 1) as f32) * 0.48;
                            }
                        }
                    }
                    let miss = rec.open_count - ord_m;
                    let w_m = miss.min(rem[WILD]);
                    rem[WILD] -= w_m;
                    let matched = ord_m + w_m;
                    tot_matched += matched;

                    let mut conv_w = 0u8;
                    if matched < rec.open_count {
                        let mut nw = 0u8;
                        for t in 0..8 {
                            nw += rem[t];
                        }
                        if nw >= 3 {
                            conv_w = (rec.open_count - matched).min(nw / 3);
                        }
                    }

                    let heart_hit = !s.no_party && last_h >= 0 && last_h == rec.heart_in as i8;
                    let mut c_next = c_cur;
                    c_next[rec.color as usize] += 1;
                    let q_next = q_cur + if heart_hit { 1.0 } else { 0.0 };
                    let g_next = if s.no_party {
                        0.0
                    } else {
                        expected_party_score_float(&c_next, q_next, copies)
                    };
                    let g_delta = g_next - g_cur;
                    let long_multi = if is_multi && eff_factions <= 4 {
                        ((turns_per_player - 4.0) / 8.0).clamp(0.0, 1.0)
                    } else {
                        0.0
                    };
                    let extra_h = if heart_hit {
                        let raw_h = g_next - expected_party_score_float(&c_next, q_cur, copies);
                        let h_mult = if !is_multi && !s.is_classic {
                            0.80
                        } else {
                            0.52 + 0.26 * long_multi
                        };
                        (eff_heart - raw_h).max(0.0) * h_mult
                    } else {
                        0.0
                    };
                    let fut_h = if oi + 1 == order_len && !deck_empty && !s.no_party {
                        let fh_w = if !is_multi { 0.28 } else { 0.28 + 0.22 * long_multi };
                        out.unseen_h_in[rec.heart_out as usize] * eff_heart * fh_w
                    } else {
                        0.0
                    };
                    // True recipe completion value: points + Party guest delta + heart upside +
                    // shared-deck tempo value (scales continuously with game length!)
                    let deck_tempo_v = if !deck_empty && !s.no_party {
                        if !is_multi {
                            turns_scale * 1.05
                        } else if long_multi > 0.0 {
                            turns_scale * 0.55 * long_multi
                        } else {
                            0.0
                        }
                    } else {
                        0.0
                    };
                    let total_rec_val = (rec.points as f32) + g_delta + extra_h + fut_h + deck_tempo_v;
                    let filled = (rec.total_slots - rec.open_count) as f32;

                    // Wild-holding dominance: holding a wild in reserve beats prematurely spending it
                    let wild_flex = if !is_multi && (!s.is_classic || p.reserve_total < s.storage_limit) {
                        1.04
                    } else {
                        0.92 + 0.08 * long_multi
                    };
                    let ord_w = if !is_multi { 0.79 } else { 0.68 + 0.09 * long_multi };
                    let eff_m = (ord_m as f32) * ord_w + (w_m as f32) * wild_flex + (conv_w as f32) * 0.70;

                    // Continuous red-slot magnetism in 3..8p tables
                    let mut free_help = 0.0_f32;
                    if extra_players > 0.0 && rec.open_count >= 2 && !deck_empty {
                        let mut o_red = 0u8;
                        let mut o_norm = 0u8;
                        for t in 0..8 {
                            let c = rec.open_by_type[t];
                            if c > 0 {
                                if (rec.red_mask & (1 << t)) != 0 {
                                    o_red += c;
                                } else {
                                    o_norm += c;
                                }
                            }
                        }
                        let rc = (o_red.min(rec.open_count - 1) as f32) * (extra_players * 0.36).min(0.76);
                        let nc = (o_norm.min(rec.open_count.saturating_sub(1 + o_red)) as f32)
                            * (extra_players * 0.09).min(0.34);
                        free_help = (rc + nc).min((rec.open_count as f32) - 0.35);
                    }

                    let eff_filled = (filled + eff_m + free_help - dup_pen).max(0.0);
                    let ratio = (eff_filled / (rec.total_slots.max(1) as f32)).min(1.0);
                    let max_inc = if matched >= rec.open_count {
                        if !is_multi { 0.92 } else { 0.90 }
                    } else if !is_multi {
                        0.82
                    } else {
                        0.78 + 0.03 * long_multi
                    };
                    let lin_r: f32 = if !is_multi { 0.56 } else { 0.30 + 0.14 * long_multi };
                    let conv_r: f32 = (if !is_multi { 0.90_f32 } else { 0.86_f32 } - lin_r).max(0.05);
                    let shaped = (lin_r * ratio + conv_r * ratio.powf(if !is_multi { 2.05 } else { 2.50 - 0.30 * long_multi })).min(max_inc);

                    let deadline = if deck_empty {
                        let rem_need = rec.open_count.saturating_sub(matched).saturating_sub(conv_w);
                        if min_other == 0 {
                            if rem_need == 0 { 0.55 } else if rem_need == 1 { 0.14 } else { 0.02 }
                        } else if min_other == 1 {
                            if rem_need <= 1 { 0.82 } else if rem_need <= 2 { 0.45 } else { 0.16 }
                        } else {
                            0.88
                        }
                    } else {
                        1.0
                    };

                    let disc = if oi == 0 { 1.0 } else if matched >= rec.open_count { 0.95 } else { 0.90 };
                    let prog_scale = if !is_multi {
                        1.08
                    } else if eff_factions <= 4 {
                        0.84 + 0.18 * long_multi
                    } else {
                        0.72 + 0.08 * ((turns_per_player - 2.0) / 4.0).clamp(0.0, 1.0)
                    };
                    pot += total_rec_val * shaped * deadline * disc * prog_scale;

                    if !is_multi && w_m > 0 && !deck_empty && p.reserve_total < s.storage_limit {
                        pot += (w_m as f32) * 0.46;
                    }
                    if oi == 0 && heart_hit && (!deck_empty || min_other >= 1) {
                        let lf = match rec.open_count {
                            1 => 1.0,
                            2 => 0.80,
                            3 => 0.62,
                            _ => 0.46,
                        };
                        let mut hp = 0.25 * lf * eff_heart;
                        if order_len == 2 && rec.heart_out == p.active[ord[1]].heart_in {
                            hp *= 1.50;
                        }
                        pot += hp;
                    }

                    last_h = rec.heart_out as i8;
                    c_cur = c_next;
                    q_cur = q_next;
                    g_cur = g_next;
                }

                let spare_wilds = rem[WILD] as f32;
                let spare_nw = p.reserve_total.saturating_sub(tot_matched).saturating_sub(rem[WILD]) as f32;
                let wf = if deck_empty && min_other == 0 { 0.25 } else { 1.0 };
                // In crowded 3..8p games, spending 3 picks to convert is slow compared to +3 red placements;
                // in long 2p Extended, spare wilds & conversions shine!
                let wild_unit = if !is_multi && !s.is_classic {
                    2.45
                } else if !is_multi {
                    2.05
                } else if eff_factions <= 4 {
                    1.68
                } else {
                    1.15
                };
                let cf = if !deck_empty {
                    if !is_multi && !s.is_classic {
                        if p.base_draws >= 4 { 0.32 } else { 0.44 }
                    } else if !is_multi {
                        0.14
                    } else if eff_factions <= 4 && !s.is_classic {
                        0.10
                    } else {
                        0.0
                    }
                } else if !is_multi {
                    0.10
                } else {
                    0.0
                };
                let stor_pen = if s.is_classic {
                    (p.reserve_total.saturating_sub(2) as f32) * 0.85
                } else {
                    let soft_cap = if p.base_draws >= 4 {
                        s.storage_limit.saturating_sub(4)
                    } else {
                        s.storage_limit.saturating_sub(2)
                    };
                    (p.reserve_total.saturating_sub(soft_cap) as f32) * 0.44
                };
                let total_pot = pot + spare_wilds * wild_unit * wf + spare_nw * cf - stor_pen;
                if total_pot > best_pot {
                    best_pot = total_pot;
                }
            }
        } else {
            let wf = if deck_empty { 0.20 } else { 1.0 };
            best_pot = (p.reserve[WILD] as f32) * 2.0 * wf
                + (p.reserve_total.saturating_sub(p.reserve[WILD]) as f32) * 0.20 * wf;
        }
        out.recipe_pot[i] = best_pot;

        // Replacement equity, color focus, tempo, and endgame last-completer bonus
        let rep_scale = if !is_multi && !s.is_classic { 1.0 } else { turns_scale.max(0.28) };
        let rep_bonus = if p.drawn_replacements > 0 {
            let h_prob = if p.last_heart_out >= 0 {
                out.unseen_h_in[p.last_heart_out as usize]
            } else {
                0.0
            };
            let base_rep = if s.no_party {
                1.2
            } else if !is_multi {
                1.35 + 0.85 * long_game
            } else if eff_factions <= 4 {
                0.55 + 0.45 * ((turns_per_player - 2.0) / 5.0).clamp(0.0, 1.0)
            } else {
                0.45 + 0.25 * ((turns_per_player - 2.0) / 4.0).clamp(0.0, 1.0)
            };
            (p.drawn_replacements as f32) * (base_rep * rep_scale + h_prob * eff_heart * 0.30 * rep_scale)
        } else {
            0.0
        };

        let max_col = cc[0].max(cc[1]).max(cc[2]).max(cc[3]) as f32;
        let color_focus = if s.no_party {
            0.0
        } else {
            deck_frac * (if !is_multi { 0.32 } else { 0.20 }) * (max_col * max_col * 0.22 + (cc[0].min(cc[1]) as f32) * 0.78 + ((cc[2] + cc[3]) as f32) * 0.10)
        };
        let tempo_comp = if !deck_empty && !s.no_party {
            (p.completed_count as f32) * (if !is_multi && !s.is_classic { 1.35 } else if !is_multi { 0.65 } else { 0.28 }) * turns_scale
        } else {
            0.0
        };
        let end_prox = if s.recipe_deck_count <= 4 {
            ((5 - s.recipe_deck_count) as f32) / 5.0
        } else {
            0.0
        };
        let last_comp = if !s.no_party && s.last_completer as usize == i {
            1.8 * end_prox * (0.6 + 0.15 * max_col)
        } else {
            0.0
        };
        // Extra draw advantage (Soul Melter EX / Magolor Soul 4-pick engine!)
        let draw_adv = if !deck_empty && p.base_draws > 3 {
            ((p.base_draws - 3) as f32) * turns_per_player.min(8.0) * 1.1
        } else {
            0.0
        };

        out.projected[i] = (p.score as f32)
            + guest_val
            + earned_heart_upside
            + color_focus
            + tempo_comp
            + best_pot
            + rep_bonus
            + last_comp
            + draw_adv
            - (clash / (copies.max(1) as f32));
    }

    out
}

fn recipe_sort_key(r: &ActiveRecipe) -> (u8, u8, u8) {
    (r.open_count, 255u8.saturating_sub(r.points), r.recipe_idx)
}

fn recipe_reserve_match_ratio(r: &ActiveRecipe, reserve: &[u8; 9]) -> f32 {
    if r.open_count == 0 {
        return 1.0;
    }
    let mut matched = 0u8;
    for t in 0..8 {
        matched += r.open_by_type[t].min(reserve[t]);
    }
    let rem = r.open_count.saturating_sub(matched);
    matched += rem.min(reserve[WILD]);
    (matched as f32) / (r.open_count as f32)
}

/// Extract canonical, permutation-invariant per-player + global features for ANY player count (2..=8),
/// Classic or Extended mode, Soul Melter EX, and arbitrary boss/objective configurations.
pub fn extract_features(s: &TurnState) -> ExtractedFeatures {
    let n = (s.num_players as usize).clamp(2, MAX_PLAYERS);
    let ana = compute_analytic_summary(s);
    let mut out = ExtractedFeatures {
        num_players: n,
        inputs: [[0.0; INPUT_DIM]; MAX_PLAYERS],
        analytic_scores: ana.projected,
    };

    // Shared 32-dim global context
    let mut g = [0.0_f32; GLOBAL_FEAT_DIM];
    g[0] = if s.is_classic { 1.0 } else { 0.0 };
    g[1] = (s.storage_limit as f32) / 12.0;
    g[2] = (n as f32) / 8.0;
    g[3] = 1.0 / (n as f32);
    g[4] = ((s.recipe_deck_count as f32) / 36.0).min(1.5);
    g[5] = (((s.recipe_deck_count as f32) / (n as f32)) / 15.0).min(1.5);
    g[6] = if s.recipe_deck_count == 0 { 1.0 } else { 0.0 };
    g[7] = 1.0; // Full availability in the existing feature layout.
    for k in 0..4 {
        g[8 + k] = ana.unseen_h_in[k];
        g[12 + k] = ana.unseen_col[k];
    }
    g[16] = ana.unseen_pts / 8.0;
    g[17] = ana.unseen_slots / 5.0;
    for t in 0..9 {
        g[18 + t] = (s.market[t] as f32) / 4.0;
    }
    if s.market_helper >= 0 && s.market_helper < 4 {
        g[27 + s.market_helper as usize] = 1.0;
    }
    g[31] = if s.no_party { 1.0 } else { 0.0 };

    let actor = s.actor as usize;
    let copies = s.estimated_guest_copies();
    let eff_factions = if s.ally_mask != 0 {
        let mut allies = 0usize;
        for p in 0..n {
            if (s.ally_mask & (1 << p)) != 0 {
                allies += 1;
            }
        }
        (n - allies + usize::from(allies > 0)).max(2)
    } else {
        n
    };
    let turns_per_player = (s.recipe_deck_count as f32) / (n as f32);
    let long_game_frac = ((turns_per_player - 2.0) / 10.0).clamp(0.0, 1.0);

    let mut mean_proj = 0.0_f32;
    let mut max_all_proj = f32::NEG_INFINITY;
    let mut second_all_proj = f32::NEG_INFINITY;
    let mut max_all_score = f32::NEG_INFINITY;
    let mut leader_seat = 0usize;
    let mut tte_all = [2u8; MAX_PLAYERS];
    let mut table_colors = [0.0_f32; 4];
    let mut seat_can_finish_mkt = [false; MAX_PLAYERS];
    for i in 0..n {
        let pr = ana.projected[i];
        mean_proj += pr;
        if pr > max_all_proj {
            second_all_proj = max_all_proj;
            max_all_proj = pr;
            leader_seat = i;
        } else if pr > second_all_proj {
            second_all_proj = pr;
        }
        let sc = s.players[i].score as f32;
        if sc > max_all_score {
            max_all_score = sc;
        }
        tte_all[i] = estimate_turns_to_end(&s.players[i]);
        for k in 0..4 {
            table_colors[k] += s.players[i].color_counts[k] as f32;
        }
        let pl = &s.players[i];
        let da = pl.base_draws.max(1);
        for r in 0..pl.active_len as usize {
            let rec = &pl.active[r];
            let mut fr = 0u8;
            let mut fm = 0u8;
            for t in 0..8 {
                let need = rec.open_by_type[t];
                if need > 0 {
                    let ur = need.min(pl.reserve[t]);
                    fr += ur;
                    fm += (need - ur).min(s.market[t]);
                }
            }
            if fr + fm.min(da) + pl.reserve[WILD] >= rec.open_count {
                seat_can_finish_mkt[i] = true;
                break;
            }
        }
    }
    mean_proj /= n as f32;
    let next_to_act = (actor + 1) % n;
    let actor_is_ally = s.ally_mask != 0 && (s.ally_mask & (1 << actor)) != 0;

    for i in 0..n {
        let p = &s.players[i];
        let mut max_other_score = f32::NEG_INFINITY;
        let mut max_other_hearts = f32::NEG_INFINITY;
        let mut max_other_comp = f32::NEG_INFINITY;
        let mut max_other_proj = f32::NEG_INFINITY;
        for j in 0..n {
            if j == i {
                continue;
            }
            let sc = s.players[j].score as f32;
            let ht = s.players[j].hearts as f32;
            let cp = s.players[j].completed_count as f32;
            let pr = ana.projected[j];
            if sc > max_other_score { max_other_score = sc; }
            if ht > max_other_hearts { max_other_hearts = ht; }
            if cp > max_other_comp { max_other_comp = cp; }
            if pr > max_other_proj { max_other_proj = pr; }
        }
        if !max_other_score.is_finite() {
            max_other_score = 0.0;
            max_other_hearts = 0.0;
            max_other_comp = 0.0;
            max_other_proj = 0.0;
        }

        let cc = p.color_counts;
        let mut max_c = cc[0];
        let mut sec_c = 0u8;
        for k in 1..4 {
            if cc[k] >= max_c {
                sec_c = max_c;
                max_c = cc[k];
            } else if cc[k] > sec_c {
                sec_c = cc[k];
            }
        }
        let distinct_c = ((cc[0] > 0) as u8
            + (cc[1] > 0) as u8
            + (cc[2] > 0) as u8
            + (cc[3] > 0) as u8) as f32;

        let row = &mut out.inputs[i];

        // 0..24: core seat stats + exact analytical projected score & margin!
        row[0] = (p.score as f32) / 50.0;
        row[1] = ((p.score as f32) - max_other_score) / 25.0;
        row[2] = (ana.projected[i] - max_other_proj) / 25.0;
        row[3] = (p.hearts as f32) / 10.0;
        row[4] = ((p.hearts as f32) - max_other_hearts) / 6.0;
        row[5] = (p.completed_count as f32) / 16.0;
        row[6] = (cc[0] as f32) / 8.0;
        row[7] = (cc[1] as f32) / 8.0;
        row[8] = (cc[2] as f32) / 8.0;
        row[9] = (cc[3] as f32) / 8.0;
        row[10] = (max_c as f32) / 8.0;
        row[11] = (sec_c as f32) / 6.0;
        row[12] = (cc[0].min(cc[1]) as f32) / 6.0;
        row[13] = ((p.completed_count as f32) - max_other_comp) / 8.0;
        row[14] = distinct_c / 4.0;
        if p.last_heart_out >= 0 && p.last_heart_out < 4 {
            row[15 + p.last_heart_out as usize] = 1.0;
            row[19] = 1.0;
        }
        row[20] = if s.last_completer as usize == i { 1.0 } else { 0.0 };
        row[21] = if actor == i { 1.0 } else { 0.0 };
        row[22] = (((i + n - actor) % n) as f32) / (n as f32);
        row[23] = (p.base_draws as f32) / 4.0;

        // 24..32: exact analytical economics (used as inputs AND clean residual anchor!)
        row[24] = ana.projected[i] / 50.0;
        row[25] = (ana.projected[i] - mean_proj) / 25.0;
        row[26] = ana.recipe_pot[i] / 30.0;
        row[27] = ana.live_heart_lvl[i];
        row[28] = ana.clash[i] / 6.0;
        row[29] = (p.total_guest_quota() as f32) / 12.0;
        row[30] = if s.target_score > 0 {
            ((s.target_score - p.score).max(0) as f32) / (s.target_score.max(1) as f32)
        } else {
            (p.extra_guest_quota as f32) / 4.0
        };
        row[31] = (p.drawn_replacements as f32) / 2.0;

        // 32..44: reserve & storage
        let mut non_wild_res = 0u8;
        for t in 0..8 {
            row[32 + t] = (p.reserve[t] as f32) / 4.0;
            non_wild_res += p.reserve[t];
        }
        row[40] = (p.reserve[WILD] as f32) / 4.0;
        row[41] = (p.reserve_total as f32) / 12.0;
        row[42] = ((s.storage_limit.saturating_sub(p.reserve_total)) as f32)
            / (s.storage_limit.max(1) as f32);
        row[43] = if non_wild_res >= 3 {
            1.0
        } else {
            0.0
        };

        // 44..102: 2 canonical active recipes x 29 features = 58 floats
        let order: [usize; 2] = if p.active_len == 2
            && recipe_sort_key(&p.active[1]) < recipe_sort_key(&p.active[0])
        {
            [1, 0]
        } else {
            [0, 1]
        };

        for slot in 0..2 {
            let base = 44 + slot * 29;
            if slot < p.active_len as usize {
                let r_idx = order[slot];
                let rec = &p.active[r_idx];
                let other_chains = if p.active_len == 2 {
                    let other = &p.active[order[1 - slot]];
                    rec.heart_out == other.heart_in
                } else {
                    false
                };
                let mut open_red = 0u8;
                for t in 0..8 {
                    if rec.open_by_type[t] > 0 && (rec.red_mask & (1 << t)) != 0 {
                        open_red += rec.open_by_type[t];
                    }
                }

                row[base] = 1.0;
                row[base + 1] = (rec.points as f32) / 8.0;
                row[base + 2 + (rec.color as usize).min(3)] = 1.0;
                row[base + 6 + (rec.heart_in as usize).min(3)] = 1.0;
                row[base + 10 + (rec.heart_out as usize).min(3)] = 1.0;
                for t in 0..8 {
                    row[base + 14 + t] = (rec.open_by_type[t] as f32) / 2.0;
                }
                row[base + 22] = (rec.open_count as f32) / 5.0;
                row[base + 23] = (rec.total_slots.saturating_sub(rec.open_count) as f32) / 5.0;
                row[base + 24] = (open_red as f32) / 3.0;
                row[base + 25] = recipe_reserve_match_ratio(rec, &p.reserve);
                row[base + 26] = if p.last_heart_out >= 0 && p.last_heart_out == rec.heart_in as i8 {
                    1.0
                } else {
                    0.0
                };
                row[base + 27] = if other_chains { 1.0 } else { 0.0 };
                row[base + 28] = (rec.used_wilds as f32) / 3.0;
            }
        }

        // 102..104: retired flag & active recipe count
        row[102] = if p.retired { 1.0 } else { 0.0 };
        row[103] = (p.active_len as f32) / 2.0;

        // 104..144: Rich tactical market-synergy, guest-profile, tempo & boss context (40 floats!)
        let mut rec_mkt_frac = [0.0_f32; 2];
        let mut rec_can_comp = [0.0_f32; 2];
        let mut rec_live_h_comp = [0.0_f32; 2];
        let mut rec_red_in_mkt = [0.0_f32; 2];
        let mut total_open = 0u8;
        let mut min_open = 5u8;
        let mut combined_need = [0u8; 8];
        let draws_avail = p.base_draws.max(1);

        for slot in 0..p.active_len as usize {
            let rec = &p.active[order[slot]];
            total_open += rec.open_count;
            min_open = min_open.min(rec.open_count);
            let mut from_res = 0u8;
            let mut from_mkt = 0u8;
            let mut raw_mkt_hits = 0u8;
            let mut red_open = 0u8;
            let mut red_mkt = 0u8;
            for t in 0..8 {
                let need = rec.open_by_type[t];
                if need == 0 {
                    continue;
                }
                combined_need[t] = combined_need[t].saturating_add(need);
                let ur = need.min(p.reserve[t]);
                from_res += ur;
                let rem = need - ur;
                if rem > 0 {
                    from_mkt += rem.min(s.market[t]);
                }
                raw_mkt_hits += need.min(s.market[t]);
                if (rec.red_mask & (1 << t)) != 0 {
                    red_open += need;
                    red_mkt += need.min(s.market[t]);
                }
            }
            rec_mkt_frac[slot] = (raw_mkt_hits as f32) / (rec.open_count.max(1) as f32);
            let cov = rec.open_count.min(from_res + from_mkt.min(draws_avail) + p.reserve[WILD]);
            if cov >= rec.open_count {
                rec_can_comp[slot] = 1.0;
                if !s.no_party && p.last_heart_out >= 0 && p.last_heart_out == rec.heart_in as i8 {
                    rec_live_h_comp[slot] = 1.0;
                }
            }
            if red_open > 0 {
                rec_red_in_mkt[slot] = (red_mkt as f32) / (red_open as f32);
            }
        }
        let mut both_comp = 0.0_f32;
        if p.active_len == 2 {
            let mut fr = 0u8;
            let mut fm = 0u8;
            for t in 0..8 {
                let need = combined_need[t];
                if need > 0 {
                    let ur = need.min(p.reserve[t]);
                    fr += ur;
                    fm += (need - ur).min(s.market[t]);
                }
            }
            if fr + fm.min(draws_avail) + p.reserve[WILD] >= total_open {
                both_comp = 1.0;
            }
        }

        row[104] = rec_mkt_frac[0];
        row[105] = rec_can_comp[0];
        row[106] = rec_live_h_comp[0];
        row[107] = rec_mkt_frac[1];
        row[108] = rec_can_comp[1];
        row[109] = rec_live_h_comp[1];
        row[110] = both_comp;
        row[111] = rec_red_in_mkt[0];
        row[112] = rec_red_in_mkt[1];

        // 113..117: Marginal Party EV of +1 sweet of each color
        if !s.no_party {
            let q = p.total_guest_quota() as f32;
            let base_ev = ana.party_now[i];
            for k in 0..4 {
                let mut cc_plus = cc;
                cc_plus[k] = cc_plus[k].saturating_add(1);
                let ev_plus = expected_party_score_float(&cc_plus, q, copies);
                row[113 + k] = (ev_plus - base_ev) / 10.0;
            }
            // 117..120: Top-1, Top-3 mean, and All-20 mean guest score profile
            let mut top3 = [0i32; 3];
            let mut g_sum = 0i32;
            for gi in 0..NUM_GUESTS {
                let v = score_guest(gi, &cc);
                g_sum += v;
                if v > top3[0] {
                    top3[2] = top3[1];
                    top3[1] = top3[0];
                    top3[0] = v;
                } else if v > top3[1] {
                    top3[2] = top3[1];
                    top3[1] = v;
                } else if v > top3[2] {
                    top3[2] = v;
                }
            }
            row[117] = (top3[0] as f32) / 25.0;
            row[118] = ((top3[0] + top3[1] + top3[2]) as f32) / 75.0;
            row[119] = (g_sum as f32) / 300.0;
        }

        let mut max_other_q = 0u8;
        let mut min_other_tte = 3u8;
        for j in 0..n {
            if j != i && !s.players[j].retired {
                max_other_q = max_other_q.max(s.players[j].total_guest_quota());
                min_other_tte = min_other_tte.min(tte_all[j]);
            }
        }
        row[120] = ((p.total_guest_quota() as f32) - (max_other_q as f32)) / 6.0;
        row[121] = ana.party_now[i] / 50.0;
        row[122] = ana.party_proj[i] / 60.0;
        row[123] = ana.heart_now[i] / 12.0;
        row[124] = (tte_all[i] as f32) / 3.0;
        row[125] = (min_other_tte as f32) / 3.0;
        row[126] = if (p.score as f32) >= max_other_score { 1.0 } else { 0.0 };
        row[127] = if ana.projected[i] >= max_other_proj { 1.0 } else { 0.0 };
        row[128] = (ana.projected[i] - max_all_proj) / 25.0;
        row[129] = (ana.projected[i] - if second_all_proj.is_finite() { second_all_proj } else { max_all_proj }) / 25.0;
        row[130] = if i == next_to_act { 1.0 } else { 0.0 };
        if s.ally_mask != 0 {
            let seat_is_ally = (s.ally_mask & (1 << i)) != 0;
            row[131] = if seat_is_ally == actor_is_ally { 1.0 } else { 0.0 };
            row[132] = if seat_is_ally != actor_is_ally { 1.0 } else { 0.0 };
        }
        // 133: helper synergy on board for seat i
        let free_stor = s.storage_limit.saturating_sub(p.reserve_total);
        row[133] = match s.market_helper {
            0 => if s.is_classic || free_stor >= s.market_total.saturating_sub(1) { 1.0 } else { 0.0 },
            1 => {
                let mut m = 0u8;
                for t in 0..8 {
                    m += combined_need[t].min(s.market[t]);
                }
                (m as f32 / 4.0).min(1.0)
            }
            2 => 0.85,
            3 => if s.is_classic || free_stor >= 2 { 1.0 } else { 0.0 },
            _ => 0.0,
        };
        row[134] = (total_open as f32) / 10.0;
        row[135] = if p.active_len > 0 { (min_open as f32) / 5.0 } else { 0.0 };
        row[136] = if i == actor { (s.rival_completed_this_turn as f32) / 2.0 } else { 0.0 };
        row[137] = if i == actor { (s.convert_market_picks as f32) / 3.0 } else { 0.0 };
        row[138] = 1.0 / (eff_factions as f32);
        row[139] = long_game_frac;
        let ref_seat = if i == leader_seat { (i + 1) % n } else { leader_seat };
        for k in 0..4 {
            row[140 + k] = ((cc[k] as f32) - (s.players[ref_seat].color_counts[k] as f32)) / 6.0;
        }

        // 144..176: STR6 deep table-dynamics, market overlap, rank, color monopoly & urgency (32 floats!)
        let mut own_red_total = 0u8;
        for slot in 0..p.active_len as usize {
            let rec = &p.active[order[slot]];
            for t in 0..8 {
                if rec.open_by_type[t] > 0 && (rec.red_mask & (1 << t)) != 0 {
                    own_red_total = own_red_total.saturating_add(rec.open_by_type[t]);
                }
            }
        }
        let mut surplus_nw = 0u8;
        for t in 0..8 {
            if s.market[t] > 0 && combined_need[t] > 0 {
                row[144 + t] = (combined_need[t].min(s.market[t]) as f32) / 3.0;
            }
            surplus_nw = surplus_nw.saturating_add(p.reserve[t].saturating_sub(combined_need[t]));
        }
        row[152] = (surplus_nw as f32) / 6.0;
        row[153] = (own_red_total as f32) / 5.0;
        let next_i = (i + 1) % n;
        row[154] = if seat_can_finish_mkt[next_i] { 1.0 } else { 0.0 };
        let mut rival_fin_cnt = 0.0_f32;
        let mut better_cnt = 0usize;
        for j in 0..n {
            if j != i && !s.players[j].retired {
                if seat_can_finish_mkt[j] {
                    rival_fin_cnt += 1.0;
                }
                if ana.projected[j] > ana.projected[i] {
                    better_cnt += 1;
                }
            }
        }
        row[155] = rival_fin_cnt / ((n - 1).max(1) as f32);
        row[156] = ((p.score as f32) - max_all_score) / 25.0;
        row[157] = (better_cnt as f32) / ((n - 1).max(1) as f32);
        row[158] = if ana.projected[i] <= max_all_proj - 8.0 { 1.0 } else { 0.0 };
        if p.active_len >= 1 {
            let r0 = &p.active[order[0]];
            row[159] = if r0.open_count == 1 { 1.0 } else { 0.0 };
            row[161] = ana.unseen_h_in[(r0.heart_out as usize).min(3)];
            row[163] = row[113 + (r0.color as usize).min(3)];
        }
        if p.active_len >= 2 {
            let r1 = &p.active[order[1]];
            row[160] = if r1.open_count == 1 { 1.0 } else { 0.0 };
            row[162] = ana.unseen_h_in[(r1.heart_out as usize).min(3)];
            row[164] = row[113 + (r1.color as usize).min(3)];
        }
        row[165] = 0.0; // There is no depletion of the pouch.
        row[166] = (s.draws_left as f32) / 6.0;
        row[167] = if p.base_draws >= 4 { 1.0 } else { 0.0 };
        let mut dom_k = 0usize;
        for k in 0..4 {
            row[168 + k] = table_colors[k] / ((n as f32) * 4.0);
            if cc[k] > cc[dom_k] {
                dom_k = k;
            }
        }
        row[172] = if table_colors[dom_k] > 0.0 {
            (cc[dom_k] as f32) / table_colors[dom_k]
        } else {
            0.0
        };
        row[173] = (ana.party_proj[i] - ana.party_proj[leader_seat]) / 30.0;
        row[174] = ((p.score - s.players[leader_seat].score) as f32) / 25.0;
        row[175] = if s.recipe_deck_count == 0 {
            1.0
        } else {
            (1.0 - (s.recipe_deck_count as f32) / 12.0).clamp(0.0, 1.0)
        };

        // 176..208: global context
        row[PLAYER_FEAT_DIM..INPUT_DIM].copy_from_slice(&g);
    }

    out
}
