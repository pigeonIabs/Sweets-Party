use crate::data::{score_guest, NUM_GUESTS};
use crate::features::{compute_analytic_summary, extract_features, INPUT_DIM};
use crate::state::{TurnState, MAX_PLAYERS};

// BigNet (OmniStar STR7): ~1.33M params, 3 stacked Pre-RMSNorm + QKNorm + Softcap + 7-Head Attention + SwiGLU + 61-Bin HL-Gauss
pub const BIG_D: usize = 224;
pub const BIG_LAYERS: usize = 3;
pub const BIG_HEADS: usize = 7;
pub const BIG_FFN: usize = 320;
pub const BIG_H2: usize = 128;
pub const BIG_BINS: usize = 61; // [-30.0 .. +30.0] pts (1.0-pt step)
pub const BIG_HEAD_OUT: usize = 1 + BIG_BINS + 1; // 63

// FastNet (Stockfish-17 style distilled Small Net): ~135K params, 1-Layer QKNorm + 4-Head Attention + SwiGLU + 41-Bin HL-Gauss
pub const FAST_D: usize = 128;
pub const FAST_LAYERS: usize = 1;
pub const FAST_HEADS: usize = 4;
pub const FAST_FFN: usize = 160;
pub const FAST_H2: usize = 64;
pub const FAST_BINS: usize = 41; // [-20.0 .. +20.0] pts (1.0-pt step)
pub const FAST_HEAD_OUT: usize = 1 + FAST_BINS + 1; // 43

pub const HEAD_DIM: usize = 32; // Shared across BigNet (7*32=224) and FastNet (4*32=128)
pub const ATTN_SOFTCAP: f32 = 30.0;
pub const WEIGHTS_MAGIC: [u8; 4] = *b"STR7";

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[link(wasm_import_module = "wat")]
extern "C" {
    fn wat_gemm_i8x16_4x2(
        wq: *const i8,
        sc: *const f32,
        b: *const f32,
        x0: *const i16,
        x1: *const i16,
        xsc0: f32,
        xsc1: f32,
        o0: *mut f32,
        o1: *mut f32,
        in_dim: usize,
        out_dim: usize,
    );
    fn wat_gemm_i8x16_2x4(
        wq: *const i8,
        sc: *const f32,
        b: *const f32,
        x0: *const i16,
        x1: *const i16,
        x2: *const i16,
        x3: *const i16,
        xsc0: f32,
        xsc1: f32,
        xsc2: f32,
        xsc3: f32,
        o0: *mut f32,
        o1: *mut f32,
        o2: *mut f32,
        o3: *mut f32,
        in_dim: usize,
        out_dim: usize,
    );
}

enum QuantBytes {
    Static(&'static [u8]),
    Owned(Vec<u8>),
}

impl QuantBytes {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    #[inline(always)]
    fn as_i8_ptr(&self) -> *const i8 {
        match self {
            Self::Static(s) => s.as_ptr() as *const i8,
            Self::Owned(v) => v.as_ptr() as *const i8,
        }
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    #[inline(always)]
    fn as_bytes(&self) -> &[u8] {
        match self {
            Self::Static(s) => s,
            Self::Owned(v) => v.as_slice(),
        }
    }
}

/// Zero-copy Int8 per-row quantized weight matrix (4x smaller RAM than f32, zero dequant startup!).
struct QuantMatrix {
    q: QuantBytes,
    scales: Vec<f32>,
}

struct QkTransformerBlock<const D: usize, const H: usize, const FFN: usize> {
    rms_attn: [f32; D],
    w_q: QuantMatrix,
    b_q: [f32; D],
    w_k: QuantMatrix,
    b_k: [f32; D],
    w_v: QuantMatrix,
    b_v: [f32; D],
    w_o: QuantMatrix,
    b_o: [f32; D],
    q_norm: [f32; HEAD_DIM],
    k_norm: [f32; HEAD_DIM],
    rel_bias: [[f32; MAX_PLAYERS]; H],

    rms_ffn: [f32; D],
    w_gate: QuantMatrix, // [FFN, D]
    b_gate: [f32; FFN],
    w_up: QuantMatrix,   // [FFN, D]
    b_up: [f32; FFN],
    w_down: QuantMatrix, // [D, FFN]
    b_down: [f32; D],
}

struct TransformerNet<
    const D: usize,
    const H: usize,
    const FFN: usize,
    const H2: usize,
    const BINS: usize,
    const HEAD_OUT: usize,
> {
    w_in: QuantMatrix, // [D, INPUT_DIM]
    b_in: [f32; D],
    layers: Vec<QkTransformerBlock<D, H, FFN>>,
    rms_final: [f32; D],
    w_head_in: QuantMatrix, // [H2, D]
    b_head_in: [f32; H2],
    wh: Vec<[f32; H2]>, // [HEAD_OUT][H2]
    bh: [f32; HEAD_OUT],
}

/// OmniStar Dual-Net (STR7):
/// - `big`:  ~1.33M-param 3-Layer Pre-RMSNorm + QKNorm + Softcap + SwiGLU + 61-Bin HL-Gauss Transformer
/// - `fast`: optional distilled ~135K-param 1-Layer QKNorm Transformer
pub struct StarNet {
    big: TransformerNet<BIG_D, BIG_HEADS, BIG_FFN, BIG_H2, BIG_BINS, BIG_HEAD_OUT>,
    fast: Option<TransformerNet<FAST_D, FAST_HEADS, FAST_FFN, FAST_H2, FAST_BINS, FAST_HEAD_OUT>>,
}

#[derive(Clone, Copy, Debug)]
pub struct EvalOutput {
    pub win_probs: [f32; MAX_PLAYERS],
    pub pred_scores: [f32; MAX_PLAYERS],
    pub tactical_q: [f32; MAX_PLAYERS],
}

#[inline(always)]
fn fast_exp_f32(x: f32) -> f32 {
    let xc = x.clamp(-87.0, 88.0);
    let t = xc * 1.4426950408889634_f32;
    let k = t.round();
    let f = t - k;
    let p = 1.0 + f * (0.69314718 + f * (0.24022650 + f * (0.05550411 + f * (0.00961813 + f * 0.00133336))));
    let ki = k as i32;
    let scale = f32::from_bits(((ki + 127) as u32) << 23);
    p * scale
}

#[inline(always)]
fn fast_tanh_f32(x: f32) -> f32 {
    let ax = x.abs().min(9.5);
    let e2 = fast_exp_f32(2.0 * ax);
    let mag = (e2 - 1.0) / (e2 + 1.0);
    if x < 0.0 { -mag } else { mag }
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn fast_exp_f32x4(x: core::arch::wasm32::v128) -> core::arch::wasm32::v128 {
    use core::arch::wasm32::*;
    let xc = f32x4_pmin(f32x4_pmax(x, f32x4_splat(-87.0)), f32x4_splat(88.0));
    let t = f32x4_mul(xc, f32x4_splat(1.4426950408889634_f32));
    let k = f32x4_nearest(t);
    let f = f32x4_sub(t, k);
    let p = f32x4_add(
        f32x4_splat(1.0),
        f32x4_mul(
            f,
            f32x4_add(
                f32x4_splat(0.69314718_f32),
                f32x4_mul(
                    f,
                    f32x4_add(
                        f32x4_splat(0.24022650_f32),
                        f32x4_mul(
                            f,
                            f32x4_add(
                                f32x4_splat(0.05550411_f32),
                                f32x4_mul(
                                    f,
                                    f32x4_add(
                                        f32x4_splat(0.00961813_f32),
                                        f32x4_mul(f, f32x4_splat(0.00133336_f32)),
                                    ),
                                ),
                            ),
                        ),
                    ),
                ),
            ),
        ),
    );
    let scale = i32x4_shl(i32x4_add(i32x4_trunc_sat_f32x4(k), i32x4_splat(127)), 23);
    f32x4_mul(p, scale)
}

#[inline(always)]
fn silu_mul_slice(gate: &mut [f32], up: &[f32]) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let n = gate.len();
        let gp = gate.as_mut_ptr();
        let up_p = up.as_ptr();
        let one = f32x4_splat(1.0);
        let mut i = 0usize;
        while i + 4 <= n {
            let g = v128_load(gp.add(i) as *const v128);
            let u = v128_load(up_p.add(i) as *const v128);
            let s = f32x4_div(g, f32x4_add(one, fast_exp_f32x4(f32x4_neg(g))));
            v128_store(gp.add(i) as *mut v128, f32x4_mul(s, u));
            i += 4;
        }
        return;
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for i in 0..gate.len() {
        let g = gate[i];
        gate[i] = (g / (1.0 + fast_exp_f32(-g))) * up[i];
    }
}

#[inline(always)]
fn silu_in_place(x: &mut [f32]) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let n = x.len();
        let xp = x.as_mut_ptr();
        let one = f32x4_splat(1.0);
        let mut i = 0usize;
        while i + 4 <= n {
            let v = v128_load(xp.add(i) as *const v128);
            v128_store(xp.add(i) as *mut v128, f32x4_div(v, f32x4_add(one, fast_exp_f32x4(f32x4_neg(v)))));
            i += 4;
        }
        return;
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for v in x.iter_mut() {
        let g = *v;
        *v = g / (1.0 + fast_exp_f32(-g));
    }
}

#[inline(always)]
fn dot_f32(a: &[f32], b: &[f32]) -> f32 {
    debug_assert_eq!(a.len(), b.len());
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let n = a.len();
        let mut acc0 = f32x4_splat(0.0);
        let mut acc1 = f32x4_splat(0.0);
        let mut i = 0usize;
        let ap = a.as_ptr();
        let bp = b.as_ptr();
        while i + 8 <= n {
            let a0 = v128_load(ap.add(i) as *const v128);
            let b0 = v128_load(bp.add(i) as *const v128);
            let a1 = v128_load(ap.add(i + 4) as *const v128);
            let b1 = v128_load(bp.add(i + 4) as *const v128);
            acc0 = f32x4_add(acc0, f32x4_mul(a0, b0));
            acc1 = f32x4_add(acc1, f32x4_mul(a1, b1));
            i += 8;
        }
        acc0 = f32x4_add(acc0, acc1);
        let s1 = f32x4_add(acc0, i32x4_shuffle::<2, 3, 0, 1>(acc0, acc0));
        let mut sum = f32x4_extract_lane::<0>(f32x4_add(s1, i32x4_shuffle::<1, 0, 3, 2>(s1, s1)));
        while i < n {
            sum += *ap.add(i) * *bp.add(i);
            i += 1;
        }
        return sum;
    }

    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        let n = a.len();
        let mut s0 = 0.0_f32;
        let mut s1 = 0.0_f32;
        let mut s2 = 0.0_f32;
        let mut s3 = 0.0_f32;
        let mut i = 0usize;
        while i + 4 <= n {
            s0 += a[i] * b[i];
            s1 += a[i + 1] * b[i + 1];
            s2 += a[i + 2] * b[i + 2];
            s3 += a[i + 3] * b[i + 3];
            i += 4;
        }
        let mut sum = (s0 + s1) + (s2 + s3);
        while i < n {
            sum += a[i] * b[i];
            i += 1;
        }
        sum
    }
}

#[inline(always)]
fn rms_norm(x: &[f32], gamma: &[f32], out: &mut [f32]) {
    let sq = dot_f32(x, x);
    let inv_rms = 1.0_f32 / (sq / (x.len() as f32) + 1e-5).sqrt();
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let n = x.len();
        let iv = f32x4_splat(inv_rms);
        let xp = x.as_ptr();
        let gp = gamma.as_ptr();
        let op = out.as_mut_ptr();
        let mut i = 0usize;
        while i + 4 <= n {
            let v = f32x4_mul(f32x4_mul(v128_load(xp.add(i) as *const v128), iv), v128_load(gp.add(i) as *const v128));
            v128_store(op.add(i) as *mut v128, v);
            i += 4;
        }
        return;
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for d in 0..x.len() {
        out[d] = x[d] * inv_rms * gamma[d];
    }
}

#[inline(always)]
fn rms_norm_in_place(x: &mut [f32], gamma: &[f32]) {
    let sq = dot_f32(x, x);
    let inv_rms = 1.0_f32 / (sq / (x.len() as f32) + 1e-5).sqrt();
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let n = x.len();
        let iv = f32x4_splat(inv_rms);
        let xp = x.as_mut_ptr();
        let gp = gamma.as_ptr();
        let mut i = 0usize;
        while i + 4 <= n {
            let v = f32x4_mul(f32x4_mul(v128_load(xp.add(i) as *const v128), iv), v128_load(gp.add(i) as *const v128));
            v128_store(xp.add(i) as *mut v128, v);
            i += 4;
        }
        return;
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for d in 0..x.len() {
        x[d] = x[d] * inv_rms * gamma[d];
    }
}

#[inline(always)]
fn add_residual(dst: &mut [f32], src: &[f32]) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let n = dst.len();
        let dp = dst.as_mut_ptr();
        let sp = src.as_ptr();
        let mut i = 0usize;
        while i + 4 <= n {
            v128_store(dp.add(i) as *mut v128, f32x4_add(v128_load(dp.add(i) as *const v128), v128_load(sp.add(i) as *const v128)));
            i += 4;
        }
        return;
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for d in 0..dst.len() {
        dst[d] += src[d];
    }
}

#[inline(always)]
fn axpy_head(dst: &mut [f32], src: &[f32], w: f32) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        use core::arch::wasm32::*;
        let wv = f32x4_splat(w);
        let dp = dst.as_mut_ptr();
        let sp = src.as_ptr();
        let mut i = 0usize;
        while i < HEAD_DIM {
            let d0 = v128_load(dp.add(i) as *const v128);
            let s0 = v128_load(sp.add(i) as *const v128);
            v128_store(dp.add(i) as *mut v128, f32x4_add(d0, f32x4_mul(wv, s0)));
            i += 4;
        }
        return;
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    for d in 0..HEAD_DIM {
        dst[d] += w * src[d];
    }
}

/// Quantize `n` seat activation vectors `f32 -> i16` (16-bit full signed range `[-32767, +32767]`).
/// Shared across Q/K/V and Gate/Up projections!
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn quantize_batch<const IN: usize>(
    xs: &[[f32; IN]; MAX_PLAYERS],
    n: usize,
    q_out: &mut [[i16; IN]; MAX_PLAYERS],
    sc_out: &mut [f32; MAX_PLAYERS],
) {
    use core::arch::wasm32::*;
    for p in 0..n {
        let xp = xs[p].as_ptr();
        let mut mx = f32x4_splat(1e-7_f32);
        let mut i = 0usize;
        while i < IN {
            mx = f32x4_pmax(mx, f32x4_abs(v128_load(xp.add(i) as *const v128)));
            mx = f32x4_pmax(mx, f32x4_abs(v128_load(xp.add(i + 4) as *const v128)));
            i += 8;
        }
        let m1 = f32x4_pmax(mx, i32x4_shuffle::<2, 3, 0, 1>(mx, mx));
        let max_abs = f32x4_extract_lane::<0>(f32x4_pmax(m1, i32x4_shuffle::<1, 0, 3, 2>(m1, m1)));
        let inv_sc = 32767.0_f32 / max_abs;
        sc_out[p] = max_abs * (1.0_f32 / 32767.0_f32);
        let iv = f32x4_splat(inv_sc);
        let qp = q_out[p].as_mut_ptr();
        let mut j = 0usize;
        while j < IN {
            let v0 = i32x4_trunc_sat_f32x4(f32x4_nearest(f32x4_mul(v128_load(xp.add(j) as *const v128), iv)));
            let v1 = i32x4_trunc_sat_f32x4(f32x4_nearest(f32x4_mul(v128_load(xp.add(j + 4) as *const v128), iv)));
            v128_store(qp.add(j) as *mut v128, i16x8_narrow_i32x4(v0, v1));
            j += 8;
        }
    }
}

/// Execute pre-quantized `QuantMatrix` against `n` seats using hand-written WAT pmaddwd GEMM!
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn linear_apply_quant<const IN: usize, const OUT: usize>(
    w: &QuantMatrix,
    b: &[f32; OUT],
    qx: &[[i16; IN]; MAX_PLAYERS],
    xsc: &[f32; MAX_PLAYERS],
    n: usize,
    outs: &mut [[f32; OUT]; MAX_PLAYERS],
) {
    let wq = w.q.as_i8_ptr();
    let sc = w.scales.as_ptr();
    let bp = b.as_ptr();
    if n <= 2 {
        wat_gemm_i8x16_4x2(
            wq, sc, bp,
            qx[0].as_ptr(), qx[1].as_ptr(),
            xsc[0], xsc[1],
            outs[0].as_mut_ptr(), outs[1].as_mut_ptr(),
            IN, OUT,
        );
    } else if n <= 4 {
        wat_gemm_i8x16_2x4(
            wq, sc, bp,
            qx[0].as_ptr(), qx[1].as_ptr(), qx[2].as_ptr(), qx[3].as_ptr(),
            xsc[0], xsc[1], xsc[2], xsc[3],
            outs[0].as_mut_ptr(), outs[1].as_mut_ptr(), outs[2].as_mut_ptr(), outs[3].as_mut_ptr(),
            IN, OUT,
        );
    } else if n <= 6 {
        wat_gemm_i8x16_2x4(
            wq, sc, bp,
            qx[0].as_ptr(), qx[1].as_ptr(), qx[2].as_ptr(), qx[3].as_ptr(),
            xsc[0], xsc[1], xsc[2], xsc[3],
            outs[0].as_mut_ptr(), outs[1].as_mut_ptr(), outs[2].as_mut_ptr(), outs[3].as_mut_ptr(),
            IN, OUT,
        );
        wat_gemm_i8x16_4x2(
            wq, sc, bp,
            qx[4].as_ptr(), qx[5].as_ptr(),
            xsc[4], xsc[5],
            outs[4].as_mut_ptr(), outs[5].as_mut_ptr(),
            IN, OUT,
        );
    } else {
        wat_gemm_i8x16_2x4(
            wq, sc, bp,
            qx[0].as_ptr(), qx[1].as_ptr(), qx[2].as_ptr(), qx[3].as_ptr(),
            xsc[0], xsc[1], xsc[2], xsc[3],
            outs[0].as_mut_ptr(), outs[1].as_mut_ptr(), outs[2].as_mut_ptr(), outs[3].as_mut_ptr(),
            IN, OUT,
        );
        wat_gemm_i8x16_2x4(
            wq, sc, bp,
            qx[4].as_ptr(), qx[5].as_ptr(), qx[6].as_ptr(), qx[7].as_ptr(),
            xsc[4], xsc[5], xsc[6], xsc[7],
            outs[4].as_mut_ptr(), outs[5].as_mut_ptr(), outs[6].as_mut_ptr(), outs[7].as_mut_ptr(),
            IN, OUT,
        );
    }
}

#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
#[inline(always)]
fn linear_apply_native<const IN: usize, const OUT: usize>(
    w: &QuantMatrix,
    b: &[f32; OUT],
    xs: &[[f32; IN]; MAX_PLAYERS],
    n: usize,
    outs: &mut [[f32; OUT]; MAX_PLAYERS],
) {
    let qb = w.q.as_bytes();
    for o in 0..OUT {
        let row = &qb[o * IN..(o + 1) * IN];
        let sc = w.scales[o];
        let bo = b[o];
        for p in 0..n {
            let mut sum = 0.0_f32;
            for k in 0..IN {
                sum += (row[k] as i8 as f32) * xs[p][k];
            }
            outs[p][o] = sum * sc + bo;
        }
    }
}

fn read_u32(bytes: &[u8], off: &mut usize) -> Option<u32> {
    if *off + 4 > bytes.len() {
        return None;
    }
    let v = u32::from_le_bytes(bytes[*off..*off + 4].try_into().ok()?);
    *off += 4;
    Some(v)
}

fn read_f32(bytes: &[u8], off: &mut usize) -> Option<f32> {
    Some(f32::from_bits(read_u32(bytes, off)?))
}

fn read_f32_arr<const N: usize>(bytes: &[u8], off: &mut usize) -> Option<[f32; N]> {
    let mut out = [0.0_f32; N];
    for v in out.iter_mut() {
        *v = read_f32(bytes, off)?;
    }
    Some(out)
}

#[inline(never)]
fn read_quant_matrix_owned(
    bytes: &[u8],
    off: &mut usize,
    rows: usize,
    cols: usize,
) -> Option<(QuantMatrix, Vec<f32>)> {
    let mut scales = Vec::with_capacity(rows);
    for _ in 0..rows {
        scales.push(read_f32(bytes, off)?);
    }
    let mut bias = Vec::with_capacity(rows);
    for _ in 0..rows {
        bias.push(read_f32(bytes, off)?);
    }
    let q_len = rows * cols;
    if *off + q_len > bytes.len() {
        return None;
    }
    let q = QuantBytes::Owned(bytes[*off..*off + q_len].to_vec());
    *off += q_len;
    Some((QuantMatrix { q, scales }, bias))
}

#[inline(never)]
fn read_quant_matrix_static(
    bytes: &'static [u8],
    off: &mut usize,
    rows: usize,
    cols: usize,
) -> Option<(QuantMatrix, Vec<f32>)> {
    let mut scales = Vec::with_capacity(rows);
    for _ in 0..rows {
        scales.push(read_f32(bytes, off)?);
    }
    let mut bias = Vec::with_capacity(rows);
    for _ in 0..rows {
        bias.push(read_f32(bytes, off)?);
    }
    let q_len = rows * cols;
    if *off + q_len > bytes.len() {
        return None;
    }
    let q = QuantBytes::Static(&bytes[*off..*off + q_len]);
    *off += q_len;
    Some((QuantMatrix { q, scales }, bias))
}

fn copy_arr<const N: usize>(v: &[f32]) -> Option<[f32; N]> {
    if v.len() != N {
        return None;
    }
    let mut out = [0.0_f32; N];
    out.copy_from_slice(v);
    Some(out)
}

impl<
        const D: usize,
        const H: usize,
        const FFN: usize,
        const H2: usize,
        const BINS: usize,
        const HEAD_OUT: usize,
    > TransformerNet<D, H, FFN, H2, BINS, HEAD_OUT>
{
    #[inline(never)]
    fn read_generic(bytes: &[u8], off: &mut usize, expected_layers: usize, read_qm: &mut dyn FnMut(&mut usize, usize, usize) -> Option<(QuantMatrix, Vec<f32>)>) -> Option<Self> {
        let in_dim = read_u32(bytes, off)? as usize;
        let d_model = read_u32(bytes, off)? as usize;
        let num_layers = read_u32(bytes, off)? as usize;
        let num_heads = read_u32(bytes, off)? as usize;
        let ffn_h = read_u32(bytes, off)? as usize;
        let h2 = read_u32(bytes, off)? as usize;
        let num_bins = read_u32(bytes, off)? as usize;
        if in_dim != INPUT_DIM
            || d_model != D
            || num_layers != expected_layers
            || num_heads != H
            || ffn_h != FFN
            || h2 != H2
            || num_bins != BINS
        {
            return None;
        }

        let (w_in, b_in_v) = read_qm(off, D, INPUT_DIM)?;
        let mut layers = Vec::with_capacity(expected_layers);
        for _ in 0..expected_layers {
            let rms_attn = read_f32_arr::<D>(bytes, off)?;
            let (w_q, b_q_v) = read_qm(off, D, D)?;
            let (w_k, b_k_v) = read_qm(off, D, D)?;
            let (w_v, b_v_v) = read_qm(off, D, D)?;
            let (w_o, b_o_v) = read_qm(off, D, D)?;
            let q_norm = read_f32_arr::<HEAD_DIM>(bytes, off)?;
            let k_norm = read_f32_arr::<HEAD_DIM>(bytes, off)?;

            let mut rel_bias = [[0.0_f32; MAX_PLAYERS]; H];
            for h in 0..H {
                for r in 0..MAX_PLAYERS {
                    rel_bias[h][r] = read_f32(bytes, off)?;
                }
            }

            let rms_ffn = read_f32_arr::<D>(bytes, off)?;
            let (w_gate, b_gate_v) = read_qm(off, FFN, D)?;
            let (w_up, b_up_v) = read_qm(off, FFN, D)?;
            let (w_down, b_down_v) = read_qm(off, D, FFN)?;

            layers.push(QkTransformerBlock {
                rms_attn,
                w_q, b_q: copy_arr(&b_q_v)?,
                w_k, b_k: copy_arr(&b_k_v)?,
                w_v, b_v: copy_arr(&b_v_v)?,
                w_o, b_o: copy_arr(&b_o_v)?,
                q_norm, k_norm, rel_bias,
                rms_ffn,
                w_gate, b_gate: copy_arr(&b_gate_v)?,
                w_up, b_up: copy_arr(&b_up_v)?,
                w_down, b_down: copy_arr(&b_down_v)?,
            });
        }

        let rms_final = read_f32_arr::<D>(bytes, off)?;
        let (w_head_in, b_head_in_v) = read_qm(off, H2, D)?;

        let mut wh = vec![[0.0_f32; H2]; HEAD_OUT];
        for r in 0..HEAD_OUT {
            for c in 0..H2 {
                wh[r][c] = read_f32(bytes, off)?;
            }
        }
        let bh = read_f32_arr::<HEAD_OUT>(bytes, off)?;

        Some(Self {
            w_in, b_in: copy_arr(&b_in_v)?,
            layers, rms_final,
            w_head_in, b_head_in: copy_arr(&b_head_in_v)?,
            wh, bh,
        })
    }

    fn evaluate(&self, s: &TurnState, half_span: f32) -> EvalOutput {
        let feats = extract_features(s);
        let n = feats.num_players;

        let mut x = [[0.0_f32; D]; MAX_PLAYERS];
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        unsafe {
            let mut q_in = [[0i16; INPUT_DIM]; MAX_PLAYERS];
            let mut sc_in = [0.0_f32; MAX_PLAYERS];
            quantize_batch(&feats.inputs, n, &mut q_in, &mut sc_in);
            linear_apply_quant(&self.w_in, &self.b_in, &q_in, &sc_in, n, &mut x);
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        linear_apply_native(&self.w_in, &self.b_in, &feats.inputs, n, &mut x);

        let inv_sqrt_d = 1.0_f32 / (HEAD_DIM as f32).sqrt();
        let mut xn_all = [[0.0_f32; D]; MAX_PLAYERS];
        let mut q_all = [[0.0_f32; D]; MAX_PLAYERS];
        let mut k_all = [[0.0_f32; D]; MAX_PLAYERS];
        let mut v_all = [[0.0_f32; D]; MAX_PLAYERS];
        let mut ctx_all = [[0.0_f32; D]; MAX_PLAYERS];
        let mut tmp_all = [[0.0_f32; D]; MAX_PLAYERS];
        let mut gate_all = [[0.0_f32; FFN]; MAX_PLAYERS];
        let mut up_all = [[0.0_f32; FFN]; MAX_PLAYERS];

        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        let mut q_d = [[0i16; D]; MAX_PLAYERS];
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        let mut q_ffn = [[0i16; FFN]; MAX_PLAYERS];
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        let mut sc_buf = [0.0_f32; MAX_PLAYERS];

        for layer in &self.layers {
            for p in 0..n {
                rms_norm(&x[p], &layer.rms_attn, &mut xn_all[p]);
            }
            // Share ONE quantization of xn_all across Q, K, and V!
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            unsafe {
                quantize_batch(&xn_all, n, &mut q_d, &mut sc_buf);
                linear_apply_quant(&layer.w_q, &layer.b_q, &q_d, &sc_buf, n, &mut q_all);
                linear_apply_quant(&layer.w_k, &layer.b_k, &q_d, &sc_buf, n, &mut k_all);
                linear_apply_quant(&layer.w_v, &layer.b_v, &q_d, &sc_buf, n, &mut v_all);
            }
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            {
                linear_apply_native(&layer.w_q, &layer.b_q, &xn_all, n, &mut q_all);
                linear_apply_native(&layer.w_k, &layer.b_k, &xn_all, n, &mut k_all);
                linear_apply_native(&layer.w_v, &layer.b_v, &xn_all, n, &mut v_all);
            }

            for p in 0..n {
                for h in 0..H {
                    let h_off = h * HEAD_DIM;
                    rms_norm_in_place(&mut q_all[p][h_off..h_off + HEAD_DIM], &layer.q_norm);
                    rms_norm_in_place(&mut k_all[p][h_off..h_off + HEAD_DIM], &layer.k_norm);
                }
            }

            for p in 0..n {
                ctx_all[p].fill(0.0);
                for h in 0..H {
                    let h_off = h * HEAD_DIM;
                    let qp = &q_all[p][h_off..h_off + HEAD_DIM];
                    let mut scores = [f32::NEG_INFINITY; MAX_PLAYERS];
                    let mut max_sc = f32::NEG_INFINITY;
                    for j in 0..n {
                        if s.players[j].retired {
                            continue;
                        }
                        let kj = &k_all[j][h_off..h_off + HEAD_DIM];
                        let rel = if j >= p { j - p } else { j + n - p };
                        let raw_sc = dot_f32(qp, kj) * inv_sqrt_d + layer.rel_bias[h][rel];
                        let sc = ATTN_SOFTCAP * fast_tanh_f32(raw_sc * (1.0 / ATTN_SOFTCAP));
                        scores[j] = sc;
                        if sc > max_sc {
                            max_sc = sc;
                        }
                    }
                    let mut sum_e = 0.0_f32;
                    let mut weights = [0.0_f32; MAX_PLAYERS];
                    for j in 0..n {
                        if scores[j].is_finite() {
                            let e = fast_exp_f32(scores[j] - max_sc);
                            weights[j] = e;
                            sum_e += e;
                        }
                    }
                    if sum_e > 0.0 {
                        let inv = 1.0 / sum_e;
                        for j in 0..n {
                            let w = weights[j] * inv;
                            if w > 0.0 {
                                axpy_head(
                                    &mut ctx_all[p][h_off..h_off + HEAD_DIM],
                                    &v_all[j][h_off..h_off + HEAD_DIM],
                                    w,
                                );
                            }
                        }
                    }
                }
            }

            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            unsafe {
                quantize_batch(&ctx_all, n, &mut q_d, &mut sc_buf);
                linear_apply_quant(&layer.w_o, &layer.b_o, &q_d, &sc_buf, n, &mut tmp_all);
            }
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            linear_apply_native(&layer.w_o, &layer.b_o, &ctx_all, n, &mut tmp_all);

            for p in 0..n {
                add_residual(&mut x[p], &tmp_all[p]);
                rms_norm(&x[p], &layer.rms_ffn, &mut xn_all[p]);
            }

            // Share ONE quantization of xn_all across Gate and Up!
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            unsafe {
                quantize_batch(&xn_all, n, &mut q_d, &mut sc_buf);
                linear_apply_quant(&layer.w_gate, &layer.b_gate, &q_d, &sc_buf, n, &mut gate_all);
                linear_apply_quant(&layer.w_up, &layer.b_up, &q_d, &sc_buf, n, &mut up_all);
            }
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            {
                linear_apply_native(&layer.w_gate, &layer.b_gate, &xn_all, n, &mut gate_all);
                linear_apply_native(&layer.w_up, &layer.b_up, &xn_all, n, &mut up_all);
            }

            for p in 0..n {
                silu_mul_slice(&mut gate_all[p], &up_all[p]);
            }

            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            unsafe {
                quantize_batch(&gate_all, n, &mut q_ffn, &mut sc_buf);
                linear_apply_quant(&layer.w_down, &layer.b_down, &q_ffn, &sc_buf, n, &mut tmp_all);
            }
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            linear_apply_native(&layer.w_down, &layer.b_down, &gate_all, n, &mut tmp_all);

            for p in 0..n {
                add_residual(&mut x[p], &tmp_all[p]);
            }
        }

        // 3. Final RMSNorm -> Head MLP
        for p in 0..n {
            rms_norm(&x[p], &self.rms_final, &mut xn_all[p]);
        }
        let mut h_out_all = [[0.0_f32; H2]; MAX_PLAYERS];
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        unsafe {
            quantize_batch(&xn_all, n, &mut q_d, &mut sc_buf);
            linear_apply_quant(&self.w_head_in, &self.b_head_in, &q_d, &sc_buf, n, &mut h_out_all);
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        linear_apply_native(&self.w_head_in, &self.b_head_in, &xn_all, n, &mut h_out_all);

        let mut logits = [0.0_f32; MAX_PLAYERS];
        let mut raw_deltas = [0.0_f32; MAX_PLAYERS];
        let mut tactical_q = [0.0_f32; MAX_PLAYERS];
        let mut delta_sum = 0.0_f32;

        let deck_approx = (s.recipe_deck_count.min(28)) as f32;
        let deck_scale = if n <= 2 {
            4.2 + deck_approx * 0.18
        } else if n <= 4 {
            (2.6 + deck_approx.min(20.0) * 0.12) * 0.45
        } else {
            (2.6 + deck_approx.min(20.0) * 0.12) * 0.65
        };

        for p in 0..n {
            let h_out = &mut h_out_all[p];
            silu_in_place(h_out);

            let base_logit = (feats.inputs[p][25] * 25.0) / deck_scale;
            logits[p] = base_logit + dot_f32(&self.wh[0], h_out) + self.bh[0];

            let mut bin_logits = [0.0_f32; BINS];
            let mut max_bl = f32::NEG_INFINITY;
            for b in 0..BINS {
                let bl = dot_f32(&self.wh[1 + b], h_out) + self.bh[1 + b];
                bin_logits[b] = bl;
                if bl > max_bl {
                    max_bl = bl;
                }
            }
            let mut sum_be = 0.0_f32;
            let mut mean_d = 0.0_f32;
            for b in 0..BINS {
                let e = fast_exp_f32(bin_logits[b] - max_bl);
                sum_be += e;
                mean_d += e * (-half_span + (b as f32));
            }
            mean_d /= sum_be.max(1e-9);
            raw_deltas[p] = mean_d;
            delta_sum += mean_d;

            tactical_q[p] = 10.0 * fast_tanh_f32(dot_f32(&self.wh[HEAD_OUT - 1], h_out) + self.bh[HEAD_OUT - 1]);
        }

        let mean_delta = delta_sum / (n as f32);
        let mut pred_scores = [0.0_f32; MAX_PLAYERS];
        for p in 0..n {
            pred_scores[p] = feats.analytic_scores[p] + (raw_deltas[p] - mean_delta);
        }

        let mut max_l = f32::NEG_INFINITY;
        for p in 0..n {
            if !s.players[p].retired && logits[p] > max_l {
                max_l = logits[p];
            }
        }
        let mut win_probs = [0.0_f32; MAX_PLAYERS];
        let mut sum_e = 0.0_f32;
        for p in 0..n {
            if s.players[p].retired {
                win_probs[p] = 0.0;
            } else {
                let e = fast_exp_f32(logits[p] - max_l);
                win_probs[p] = e;
                sum_e += e;
            }
        }
        if sum_e > 0.0 {
            let inv = 1.0 / sum_e;
            for p in 0..n {
                win_probs[p] *= inv;
            }
        }

        EvalOutput { win_probs, pred_scores, tactical_q }
    }
}

impl StarNet {
    /// Zero-copy load of embedded static STR7 weights (0.1 ms init, 0 MB extra weight RAM!).
    #[inline(never)]
    pub fn from_static(bytes: &'static [u8]) -> Option<Self> {
        if bytes.len() < 36 || bytes[0..4] != WEIGHTS_MAGIC {
            return None;
        }
        let mut off = 4usize;
        let mut rd = |o: &mut usize, r: usize, c: usize| read_quant_matrix_static(bytes, o, r, c);
        let big = TransformerNet::<BIG_D, BIG_HEADS, BIG_FFN, BIG_H2, BIG_BINS, BIG_HEAD_OUT>::read_generic(
            bytes, &mut off, BIG_LAYERS, &mut rd,
        )?;
        let fast = if off < bytes.len() && bytes[off] == 1 {
            off += 1;
            Some(
                TransformerNet::<FAST_D, FAST_HEADS, FAST_FFN, FAST_H2, FAST_BINS, FAST_HEAD_OUT>::read_generic(
                    bytes, &mut off, FAST_LAYERS, &mut rd,
                )?,
            )
        } else {
            None
        };
        Some(Self { big, fast })
    }

    /// Load dynamic STR7 weights from a runtime byte slice.
    #[inline(never)]
    pub fn from_bytes(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < 36 || bytes[0..4] != WEIGHTS_MAGIC {
            return None;
        }
        let mut off = 4usize;
        let mut rd = |o: &mut usize, r: usize, c: usize| read_quant_matrix_owned(bytes, o, r, c);
        let big = TransformerNet::<BIG_D, BIG_HEADS, BIG_FFN, BIG_H2, BIG_BINS, BIG_HEAD_OUT>::read_generic(
            bytes, &mut off, BIG_LAYERS, &mut rd,
        )?;
        let fast = if off < bytes.len() && bytes[off] == 1 {
            off += 1;
            Some(
                TransformerNet::<FAST_D, FAST_HEADS, FAST_FFN, FAST_H2, FAST_BINS, FAST_HEAD_OUT>::read_generic(
                    bytes, &mut off, FAST_LAYERS, &mut rd,
                )?,
            )
        } else {
            None
        };
        Some(Self { big, fast })
    }

    pub fn has_fast(&self) -> bool {
        self.fast.is_some()
    }

    pub fn evaluate(&self, s: &TurnState) -> EvalOutput {
        self.big.evaluate(s, 30.0)
    }

    pub fn evaluate_fast(&self, s: &TurnState) -> EvalOutput {
        match &self.fast {
            Some(f) => f.evaluate(s, 20.0),
            None => self.big.evaluate(s, 30.0),
        }
    }
}

/// Exact analytical projection of final scores upon entering the Party phase.
pub fn project_entering_party_scores(s: &TurnState) -> [f32; MAX_PLAYERS] {
    let n = s.num_players as usize;
    let mut out = [0.0_f32; MAX_PLAYERS];
    let mut card_vals = [[0.0_f32; NUM_GUESTS]; MAX_PLAYERS];
    let mut rem_picks = [0u8; MAX_PLAYERS];
    let mut total_quota: u32 = 0;

    for p in 0..n {
        out[p] = s.players[p].score as f32;
        if s.no_party {
            continue;
        }
        let q = s.players[p].total_guest_quota();
        rem_picks[p] = q;
        total_quota += q as u32;
        let cc = &s.players[p].color_counts;
        for g in 0..NUM_GUESTS {
            card_vals[p][g] = score_guest(g, cc) as f32;
        }
    }
    if s.no_party || total_quota == 0 {
        return out;
    }

    let copies = ((total_quota + NUM_GUESTS as u32 - 1) / NUM_GUESTS as u32).max(1) as f32;
    let mut pool = [copies; NUM_GUESTS];
    let mut rem_total = (NUM_GUESTS as f32) * copies;
    let mut rem_all = total_quota;
    let start_seat = (s.last_completer as usize) % n;

    while rem_all > 0 && rem_total > 0.5 {
        for offset in 0..n {
            let p = (start_seat + offset) % n;
            if rem_picks[p] == 0 {
                continue;
            }
            rem_picks[p] -= 1;
            rem_all -= 1;
            if rem_total <= 0.5 {
                break;
            }
            let vals = &card_vals[p];
            let mut sum = 0.0_f32;
            for g in 0..NUM_GUESTS {
                sum += pool[g] * vals[g];
            }
            let mean = sum / rem_total;
            let mut pick_ev = 0.0_f32;
            let mut taken_sum = 0.0_f32;
            for g in 0..NUM_GUESTS {
                let w = pool[g];
                if w <= 1e-6 {
                    continue;
                }
                let v = vals[g];
                let mut below_w = 0.0_f32;
                for h in 0..NUM_GUESTS {
                    let vh = vals[h];
                    if vh < v || (vh == v && h < g) {
                        below_w += pool[h];
                    }
                }
                let cdf_hi = ((below_w + w) / rem_total).min(1.0);
                let cdf_lo = (below_w / rem_total).min(1.0);
                let prob_max = (cdf_hi * cdf_hi * cdf_hi - cdf_lo * cdf_lo * cdf_lo).max(0.0);
                let eff = if v > mean { v } else { mean };
                pick_ev += prob_max * eff;
                if v > mean {
                    let take = prob_max.min(w);
                    pool[g] -= take;
                    taken_sum += take;
                }
            }
            let blind_mass = (1.0 - taken_sum).max(0.0);
            if blind_mass > 1e-6 && rem_total - taken_sum > 1e-6 {
                let scale = ((rem_total - taken_sum - blind_mass) / (rem_total - taken_sum)).max(0.0);
                for g in 0..NUM_GUESTS {
                    pool[g] *= scale;
                }
            }
            rem_total = (rem_total - 1.0).max(0.0);
            out[p] += 0.88 * pick_ev + 0.12 * mean;
        }
    }
    out
}

/// Fast analytical evaluation using the unified combinatorial board model.
pub fn eval_bootstrap(s: &TurnState) -> EvalOutput {
    let n = s.num_players as usize;
    let scores = if s.is_cooking_terminal() && !s.no_party {
        project_entering_party_scores(s)
    } else {
        compute_analytic_summary(s).projected
    };

    let scale = if s.is_cooking_terminal() {
        3.2
    } else {
        4.6 + (s.recipe_deck_count.min(28) as f32) * 0.20
    };
    let mut max_s = f32::NEG_INFINITY;
    for p in 0..n {
        if !s.players[p].retired && scores[p] > max_s {
            max_s = scores[p];
        }
    }
    let mut win_probs = [0.0_f32; MAX_PLAYERS];
    let mut sum_e = 0.0_f32;
    for p in 0..n {
        if s.players[p].retired {
            continue;
        }
        let e = fast_exp_f32((scores[p] - max_s) / scale);
        win_probs[p] = e;
        sum_e += e;
    }
    if sum_e > 0.0 {
        let inv = 1.0 / sum_e;
        for p in 0..n {
            win_probs[p] *= inv;
        }
    }

    EvalOutput {
        win_probs,
        pred_scores: scores,
        tactical_q: [0.0; MAX_PLAYERS],
    }
}

fn evaluate_terminal_or_eval(s: &TurnState, seat: usize, net: Option<&StarNet>, use_fast: bool) -> f32 {
    let n = s.num_players as usize;

    if s.target_score > 0 && s.no_party {
        let mut hero_ko = false;
        let mut team_ko = false;
        if s.ally_mask != 0 {
            let mut team_sum: i16 = 0;
            for p in 0..n {
                if (s.ally_mask & (1 << p)) != 0 {
                    team_sum = team_sum.saturating_add(s.players[p].score);
                } else if s.players[p].score >= s.target_score {
                    hero_ko = true;
                }
            }
            if team_sum >= s.target_score {
                team_ko = true;
            }
            let seat_is_ally = (s.ally_mask & (1 << seat)) != 0;
            if team_ko && !hero_ko {
                return if seat_is_ally { 200.0 } else { -200.0 };
            }
            if hero_ko && !team_ko {
                return if seat_is_ally { -200.0 } else { 200.0 };
            }
            if team_ko && hero_ko {
                return 0.0;
            }
        } else {
            let mut any_win = false;
            let mut best_sc = i16::MIN;
            for p in 0..n {
                if s.players[p].score >= s.target_score {
                    any_win = true;
                }
                if s.players[p].score > best_sc {
                    best_sc = s.players[p].score;
                }
            }
            if any_win {
                let mut winners = 0;
                for p in 0..n {
                    if s.players[p].score == best_sc {
                        winners += 1;
                    }
                }
                return if s.players[seat].score == best_sc {
                    200.0 / (winners as f32)
                } else {
                    -200.0 + (s.players[seat].score - best_sc) as f32
                };
            }
        }
    }

    if !s.no_party && s.recipe_deck_count == 0 {
        let mut ended = false;
        for p in 0..n {
            if !s.players[p].retired && s.players[p].active_len == 0 {
                ended = true;
                break;
            }
        }
        if ended {
            let proj = project_entering_party_scores(s);
            let scale = 3.2_f32;
            let mut max_s = f32::NEG_INFINITY;
            for p in 0..n {
                if !s.players[p].retired && proj[p] > max_s {
                    max_s = proj[p];
                }
            }
            let mut sum_e = 0.0_f32;
            let mut probs = [0.0_f32; MAX_PLAYERS];
            for p in 0..n {
                if !s.players[p].retired {
                    let e = fast_exp_f32((proj[p] - max_s) / scale);
                    probs[p] = e;
                    sum_e += e;
                }
            }
            if sum_e > 0.0 {
                for p in 0..n {
                    probs[p] /= sum_e;
                }
            }
            return combine_seat_utility(s, seat, &probs, &proj, 0.0, true, true);
        }
    }

    let out = match net {
        Some(model) => {
            if use_fast {
                model.evaluate_fast(s)
            } else {
                model.evaluate(s)
            }
        }
        None => eval_bootstrap(s),
    };
    combine_seat_utility(
        s,
        seat,
        &out.win_probs,
        &out.pred_scores,
        out.tactical_q[seat],
        false,
        net.is_some(),
    )
}

pub fn evaluate_for_seat(s: &TurnState, seat: usize, net: Option<&StarNet>) -> f32 {
    evaluate_terminal_or_eval(s, seat, net, false)
}

pub fn evaluate_for_seat_fast(s: &TurnState, seat: usize, net: Option<&StarNet>) -> f32 {
    evaluate_terminal_or_eval(s, seat, net, true)
}

#[inline]
fn combine_seat_utility(
    s: &TurnState,
    seat: usize,
    win_probs: &[f32; MAX_PLAYERS],
    scores: &[f32; MAX_PLAYERS],
    tactical_q: f32,
    entering_party: bool,
    has_net: bool,
) -> f32 {
    let n = s.num_players as usize;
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

    let threat_scale = if entering_party {
        2.4
    } else if eff_factions <= 2 {
        3.8 + (s.recipe_deck_count.min(28) as f32) * 0.18
    } else if eff_factions <= 4 {
        (2.5 + (s.recipe_deck_count.min(20) as f32) * 0.11) * 0.29
    } else {
        (2.5 + (s.recipe_deck_count.min(20) as f32) * 0.11) * 0.52
    };

    let wp_weight = if entering_party {
        48.0
    } else if has_net {
        if s.recipe_deck_count <= 2 {
            34.0 / ((s.recipe_deck_count + 1) as f32)
        } else {
            4.5
        }
    } else if s.recipe_deck_count <= 2 {
        46.0 * (0.40 / ((s.recipe_deck_count + 1) as f32))
    } else {
        0.0
    };

    let rival_comp_pen = if !entering_party && s.actor as usize == seat && s.rival_completed_this_turn > 0 {
        (s.rival_completed_this_turn as f32) * if eff_factions <= 2 { 3.2 } else { 1.65 }
    } else {
        0.0
    };
    let conv_mkt_pen = if !entering_party && s.actor as usize == seat && s.convert_market_picks > 0 {
        let per_pick = if eff_factions >= 5 {
            1.40
        } else if eff_factions >= 3 {
            if s.is_classic { 1.15 } else { 0.95 }
        } else if s.is_classic {
            0.38
        } else {
            0.0
        };
        (s.convert_market_picks as f32) * per_pick
    } else {
        0.0
    };
    let turn_pen = rival_comp_pen + conv_mkt_pen;

    if s.ally_mask != 0 && (s.ally_mask & (1 << seat)) != 0 {
        let mut team_wp = 0.0_f32;
        let mut team_best = f32::NEG_INFINITY;
        let mut enemy_best = f32::NEG_INFINITY;
        for p in 0..n {
            if s.players[p].retired {
                continue;
            }
            if (s.ally_mask & (1 << p)) != 0 {
                team_wp += win_probs[p];
                if scores[p] > team_best {
                    team_best = scores[p];
                }
            } else if scores[p] > enemy_best {
                enemy_best = scores[p];
            }
        }
        if !enemy_best.is_finite() || !team_best.is_finite() {
            return wp_weight * team_wp + tactical_q - turn_pen;
        }
        let mut exp_sum = 0.0_f32;
        for p in 0..n {
            if !s.players[p].retired && (s.ally_mask & (1 << p)) == 0 {
                exp_sum += fast_exp_f32((scores[p] - enemy_best) / threat_scale);
            }
        }
        let enemy_threat = enemy_best + threat_scale * exp_sum.max(1e-6).ln();
        return (team_best - enemy_threat) + tactical_q + wp_weight * team_wp - turn_pen;
    }

    let own_wp = win_probs[seat];
    let mut best_rival = f32::NEG_INFINITY;
    for p in 0..n {
        if p != seat && !s.players[p].retired && scores[p] > best_rival {
            best_rival = scores[p];
        }
    }
    if !best_rival.is_finite() {
        return scores[seat] + tactical_q + wp_weight * own_wp - turn_pen;
    }
    let mut exp_sum = 0.0_f32;
    for p in 0..n {
        if p != seat && !s.players[p].retired {
            exp_sum += fast_exp_f32((scores[p] - best_rival) / threat_scale);
        }
    }
    let rival_threat = best_rival + threat_scale * exp_sum.max(1e-6).ln();
    (scores[seat] - rival_threat) + tactical_q + wp_weight * own_wp - turn_pen
}
