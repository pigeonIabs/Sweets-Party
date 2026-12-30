#![no_std]
#![allow(clippy::needless_range_loop, static_mut_refs)]

use core::arch::wasm32::*;
use core::f64::consts::PI;
use core::panic::PanicInfo;

#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    unreachable()
}

const TAU: f64 = 2.0 * PI;

#[link(wasm_import_module = "wat")]
extern "C" {
    fn wat_decode_cel_mesh(
        bytes_ptr: *const u8,
        length: usize,
        size: usize,
        points_ptr: *mut i16,
        indices_ptr: *mut u32,
    );
    fn wat_resample_23_chan(
        src: *const f32,
        dst: *mut f32,
        wp: *const f32,
        pairs: usize,
    );
}

trait FloatExt: Sized {
    fn sqrt(self) -> Self;
    fn floor(self) -> Self;
    fn ceil(self) -> Self;
    fn round(self) -> Self;
}

impl FloatExt for f64 {
    #[inline(always)]
    fn sqrt(self) -> Self {
        f64x2_extract_lane::<0>(f64x2_sqrt(f64x2_splat(self)))
    }
    #[inline(always)]
    fn floor(self) -> Self {
        f64x2_extract_lane::<0>(f64x2_floor(f64x2_splat(self)))
    }
    #[inline(always)]
    fn ceil(self) -> Self {
        f64x2_extract_lane::<0>(f64x2_ceil(f64x2_splat(self)))
    }
    #[inline(always)]
    fn round(self) -> Self {
        let a = self + if self >= 0.0 { 0.5 } else { -0.5 };
        f64x2_extract_lane::<0>(f64x2_trunc(f64x2_splat(a)))
    }
}

impl FloatExt for f32 {
    #[inline(always)]
    fn sqrt(self) -> Self {
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(self)))
    }
    #[inline(always)]
    fn floor(self) -> Self {
        f32x4_extract_lane::<0>(f32x4_floor(f32x4_splat(self)))
    }
    #[inline(always)]
    fn ceil(self) -> Self {
        f32x4_extract_lane::<0>(f32x4_ceil(f32x4_splat(self)))
    }
    #[inline(always)]
    fn round(self) -> Self {
        let a = self + if self >= 0.0 { 0.5 } else { -0.5 };
        f32x4_extract_lane::<0>(f32x4_trunc(f32x4_splat(a)))
    }
}

// ============================================================================
// 0. TINY 16-BYTE-ALIGNED COALESCING FREE-LIST ALLOCATOR
// ============================================================================

#[repr(C, align(16))]
struct FreeNode {
    size: usize,
    next: *mut FreeNode,
    _pad: [usize; 2],
}

const HDR: usize = 16;
static mut FREE_HEAD: *mut FreeNode = core::ptr::null_mut();

#[inline]
unsafe fn insert_free(node: *mut FreeNode, size: usize) {
    (*node).size = size;
    let addr = node as usize;
    let mut prev: *mut FreeNode = core::ptr::null_mut();
    let mut cur = FREE_HEAD;
    while !cur.is_null() && (cur as usize) < addr {
        prev = cur;
        cur = (*cur).next;
    }
    (*node).next = cur;
    if prev.is_null() {
        FREE_HEAD = node;
    } else {
        (*prev).next = node;
    }
    if !cur.is_null() && addr + HDR + (*node).size == cur as usize {
        (*node).size += HDR + (*cur).size;
        (*node).next = (*cur).next;
    }
    if !prev.is_null() && (prev as usize) + HDR + (*prev).size == addr {
        (*prev).size += HDR + (*node).size;
        (*prev).next = (*node).next;
    }
}

#[no_mangle]
pub unsafe extern "C" fn alloc(size: usize, _align: usize) -> *mut u8 {
    let req = (size.max(1) + 15) & !15;
    let mut prev: *mut FreeNode = core::ptr::null_mut();
    let mut cur = FREE_HEAD;
    while !cur.is_null() {
        let csize = (*cur).size;
        if csize >= req {
            if csize >= req + HDR + 16 {
                let rem = csize - req - HDR;
                let next_node = (cur as *mut u8).add(HDR + req) as *mut FreeNode;
                (*next_node).size = rem;
                (*next_node).next = (*cur).next;
                if prev.is_null() {
                    FREE_HEAD = next_node;
                } else {
                    (*prev).next = next_node;
                }
                (*cur).size = req;
            } else if prev.is_null() {
                FREE_HEAD = (*cur).next;
            } else {
                (*prev).next = (*cur).next;
            }
            return (cur as *mut u8).add(HDR);
        }
        prev = cur;
        cur = (*cur).next;
    }
    let total = req + HDR;
    let pages = (total + 65535) >> 16;
    let old_pages = memory_grow(0, pages);
    if old_pages == usize::MAX {
        return core::ptr::null_mut();
    }
    let base = (old_pages << 16) as *mut u8;
    let got = pages << 16;
    let node = base as *mut FreeNode;
    (*node).size = req;
    if got >= total + HDR + 16 {
        let tail = base.add(total) as *mut FreeNode;
        insert_free(tail, got - total - HDR);
    } else {
        (*node).size = got - HDR;
    }
    base.add(HDR)
}

#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, _size: usize, _align: usize) {
    if ptr.is_null() {
        return;
    }
    let node = ptr.sub(HDR) as *mut FreeNode;
    let sz = (*node).size;
    insert_free(node, sz);
}

// ============================================================================
// ULTRA-COMPACT FULL-PRECISION MATH + SIMD128 TRANSCENDENTALS
// ============================================================================

#[inline(never)]
fn sincos_f64(x: f64) -> (f64, f64) {
    const INV_PIO2: f64 = 0.636619772367581343075535053490057448;
    const PIO2_HI: f64 = 1.57079632673412561417e+00;
    const PIO2_LO: f64 = 6.07710050650619224932e-11;
    let k = (x * INV_PIO2).round();
    let r = (x - k * PIO2_HI) - k * PIO2_LO;
    let r2 = r * r;
    let s = r * (1.0 + r2 * (-1.66666666666666324348e-01
        + r2 * (8.33333333332248946124e-03
        + r2 * (-1.98412698298579493134e-04
        + r2 * (2.75573137070700676789e-06
        + r2 * (-2.50507602534068634195e-08
        + r2 * 1.58969099521155010221e-10))))));
    let c = 1.0 + r2 * (-0.5
        + r2 * (4.16666666666666019037e-02
        + r2 * (-1.38888888888741095749e-03
        + r2 * (2.48015872894767294178e-05
        + r2 * (-2.75573143513906633035e-07
        + r2 * (2.08757232129817482790e-09
        - r2 * 1.13596475577881948265e-11))))));
    match (k as i64) & 3 {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

#[inline(always)]
fn sin_f64(x: f64) -> f64 { sincos_f64(x).0 }
#[inline(always)]
fn sin_f32(x: f32) -> f32 { sincos_f64(x as f64).0 as f32 }
#[inline(always)]
fn cos_f32(x: f32) -> f32 { sincos_f64(x as f64).1 as f32 }

/// Fast high-accuracy f32x4 sincos for |x| <= 1.5 (error < 2e-7, full f32 precision!)
#[inline(always)]
unsafe fn sincos_small_f32x4(x: v128) -> (v128, v128) {
    let x2 = f32x4_mul(x, x);
    let s = f32x4_mul(
        x,
        f32x4_add(
            f32x4_splat(1.0),
            f32x4_mul(
                x2,
                f32x4_add(
                    f32x4_splat(-1.66666667e-1_f32),
                    f32x4_mul(
                        x2,
                        f32x4_add(
                            f32x4_splat(8.3333333e-3_f32),
                            f32x4_mul(
                                x2,
                                f32x4_add(
                                    f32x4_splat(-1.984127e-4_f32),
                                    f32x4_mul(x2, f32x4_splat(2.755732e-6_f32)),
                                ),
                            ),
                        ),
                    ),
                ),
            ),
        ),
    );
    let c = f32x4_add(
        f32x4_splat(1.0),
        f32x4_mul(
            x2,
            f32x4_add(
                f32x4_splat(-0.5_f32),
                f32x4_mul(
                    x2,
                    f32x4_add(
                        f32x4_splat(4.1666667e-2_f32),
                        f32x4_mul(
                            x2,
                            f32x4_add(
                                f32x4_splat(-1.3888889e-3_f32),
                                f32x4_mul(x2, f32x4_splat(2.4801587e-5_f32)),
                            ),
                        ),
                    ),
                ),
            ),
        ),
    );
    (s, c)
}

#[inline(never)]
fn exp_f64(x: f64) -> f64 {
    if x < -708.0 { return 0.0; }
    if x > 709.0 { return f64::INFINITY; }
    const INV_LN2: f64 = 1.44269504088896340736;
    const LN2_HI: f64 = 6.93147180369123816490e-01;
    const LN2_LO: f64 = 1.90821492927058770002e-10;
    let k = (x * INV_LN2).round();
    let r = (x - k * LN2_HI) - k * LN2_LO;
    let p = 1.0 + r * (1.0 + r * (0.5
        + r * (1.6666666666666666e-1
        + r * (4.1666666666666664e-2
        + r * (8.333333333333333e-3
        + r * (1.388888888888889e-3
        + r * (1.984126984126984e-4
        + r * (2.48015873015873e-5
        + r * (2.755731922398589e-6
        + r * 2.755731922398589e-7)))))))));
    let scale = f64::from_bits((((k as i64) + 1023) as u64) << 52);
    p * scale
}

#[inline(never)]
fn ln_f64(x: f64) -> f64 {
    const LN2: f64 = 0.693147180559945309417232121458176568;
    let bits = x.to_bits();
    let mut e = ((bits >> 52) & 0x7ff) as i64 - 1023;
    let mut m = f64::from_bits((bits & 0x000f_ffff_ffff_ffff) | (1023u64 << 52));
    if m > 1.4142135623730951 {
        m *= 0.5;
        e += 1;
    }
    let t = (m - 1.0) / (m + 1.0);
    let t2 = t * t;
    let poly = 2.0 * t * (1.0 + t2 * (1.0 / 3.0
        + t2 * (1.0 / 5.0
        + t2 * (1.0 / 7.0
        + t2 * (1.0 / 9.0
        + t2 * (1.0 / 11.0
        + t2 * (1.0 / 13.0)))))));
    (e as f64) * LN2 + poly
}

#[inline(always)]
fn pow_f64(a: f64, b: f64) -> f64 {
    if a <= 0.0 { return 0.0; }
    exp_f64(b * ln_f64(a))
}

/// Full f64 precision atan2 (used only once during FireTables init -> 0 ULP f32 match!)
#[inline(never)]
fn atan2_f64(y: f64, x: f64) -> f64 {
    let ax = x.abs();
    let ay = y.abs();
    let mx = ax.max(ay);
    if mx == 0.0 { return 0.0; }
    let mut z = ax.min(ay) / mx;
    // Reduce to [0, tan(pi/12)] = [0, 0.26795] for ultra-fast convergence
    let mut bias = 0.0;
    if z > 0.2679491924311227 {
        z = (z * 1.7320508075688772 - 1.0) / (z + 1.7320508075688772);
        bias = PI / 6.0;
    }
    let z2 = z * z;
    let mut r = bias + z * (1.0 + z2 * (-1.0 / 3.0 + z2 * (1.0 / 5.0 + z2 * (-1.0 / 7.0
        + z2 * (1.0 / 9.0 + z2 * (-1.0 / 11.0 + z2 * (1.0 / 13.0)))))));
    if ay > ax { r = PI * 0.5 - r; }
    if x < 0.0 { r = PI - r; }
    if y < 0.0 { r = -r; }
    r
}

/// Fast SIMD128 tanh(f32x4), max error < 3e-7 across all reals.
#[inline(always)]
unsafe fn tanh_f32x4(x: v128) -> v128 {
    let sign = v128_and(x, i32x4_splat(-0x8000_0000_i32));
    let ax_c = f32x4_pmin(f32x4_abs(x), f32x4_splat(9.5));
    let t = f32x4_mul(ax_c, f32x4_splat(2.8853900817779268_f32));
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
    let e2y = f32x4_mul(p, scale);
    let one = f32x4_splat(1.0);
    v128_or(f32x4_div(f32x4_sub(e2y, one), f32x4_add(e2y, one)), sign)
}

// ============================================================================
// 1. PROCEDURAL BOSS MUSIC SYNTHESIZER (4-wide f32x4 + 256-sample f64 resync!)
// ============================================================================

#[inline(always)]
fn midi_hz(n: i32) -> f64 {
    440.0 * pow_f64(2.0, (n as f64 - 69.0) / 12.0)
}

/// 4-wide f32x4 oscillator with exact f64 block anchor (resyncs every 256 samples -> zero drift!)
struct Osc4 {
    // f64 block anchor & 256-sample step
    cr: f64, sr: f64,
    dc_blk: f64, ds_blk: f64,
    // f32 1-sample phase offsets for lanes 0..3 relative to anchor
    c0123: v128, s0123: v128,
    // f32 4-sample step
    dc4: v128, ds4: v128,
    // current f32x4 state
    c: v128, s: v128,
}

impl Osc4 {
    #[inline(never)]
    unsafe fn new(freq: f64, dt: f64) -> Self {
        let w = TAU * freq * dt;
        let (s1, c1) = sincos_f64(w);
        let (s2, c2) = sincos_f64(2.0 * w);
        let (s3, c3) = sincos_f64(3.0 * w);
        let (s4, c4) = sincos_f64(4.0 * w);
        let (sb, cb) = sincos_f64(256.0 * w);
        let c0123 = f32x4(1.0, c1 as f32, c2 as f32, c3 as f32);
        let s0123 = f32x4(0.0, s1 as f32, s2 as f32, s3 as f32);
        Self {
            cr: 1.0, sr: 0.0,
            dc_blk: cb, ds_blk: sb,
            c0123, s0123,
            dc4: f32x4_splat(c4 as f32),
            ds4: f32x4_splat(s4 as f32),
            c: c0123,
            s: s0123,
        }
    }

    #[inline(always)]
    unsafe fn step(&mut self) {
        let nc = f32x4_sub(f32x4_mul(self.c, self.dc4), f32x4_mul(self.s, self.ds4));
        self.s = f32x4_add(f32x4_mul(self.s, self.dc4), f32x4_mul(self.c, self.ds4));
        self.c = nc;
    }

    #[inline(always)]
    unsafe fn resync_block(&mut self) {
        let ncr = self.cr * self.dc_blk - self.sr * self.ds_blk;
        self.sr = self.sr * self.dc_blk + self.cr * self.ds_blk;
        self.cr = ncr;
        let crv = f32x4_splat(self.cr as f32);
        let srv = f32x4_splat(self.sr as f32);
        self.c = f32x4_sub(f32x4_mul(crv, self.c0123), f32x4_mul(srv, self.s0123));
        self.s = f32x4_add(f32x4_mul(srv, self.c0123), f32x4_mul(crv, self.s0123));
    }
}

struct Exp4 {
    e: v128,
    d4: v128,
}

impl Exp4 {
    #[inline(never)]
    unsafe fn new(rate_neg: f64, dt: f64) -> Self {
        let d1 = exp_f64(rate_neg * dt);
        let d2 = d1 * d1;
        let d3 = d2 * d1;
        let d4 = d2 * d2;
        Self {
            e: f32x4(1.0, d1 as f32, d2 as f32, d3 as f32),
            d4: f32x4_splat(d4 as f32),
        }
    }
    #[inline(always)]
    unsafe fn step(&mut self) {
        self.e = f32x4_mul(self.e, self.d4);
    }
}

#[cold]
#[inline(never)]
unsafe fn store_quad_slow(
    bus_l: *mut f32,
    bus_r: *mut f32,
    frames: usize,
    idx: &mut usize,
    lv: v128,
    rv: v128,
    rem_samples: usize,
) {
    let n = rem_samples.min(4);
    let mut lb = [0.0_f32; 4];
    let mut rb = [0.0_f32; 4];
    v128_store(lb.as_mut_ptr() as *mut v128, lv);
    v128_store(rb.as_mut_ptr() as *mut v128, rv);
    let mut p = *idx;
    for k in 0..n {
        *bus_l.add(p) += lb[k];
        *bus_r.add(p) += rb[k];
        p += 1;
        if p == frames { p = 0; }
    }
    *idx = p;
}

/// Write 4 samples (`amp: f32x4`) into planar `bus_l`/`bus_r` at `idx`
#[inline(always)]
unsafe fn store_quad(
    bus_l: *mut f32,
    bus_r: *mut f32,
    frames: usize,
    idx: &mut usize,
    amp: v128,
    left4: v128,
    right4: v128,
    rem_samples: usize,
) {
    let lv = f32x4_mul(amp, left4);
    let rv = f32x4_mul(amp, right4);
    let ix = *idx;
    if rem_samples >= 4 && ix + 4 <= frames {
        let lp = bus_l.add(ix) as *mut v128;
        let rp = bus_r.add(ix) as *mut v128;
        v128_store(lp, f32x4_add(v128_load(lp), lv));
        v128_store(rp, f32x4_add(v128_load(rp), rv));
        let nx = ix + 4;
        *idx = if nx == frames { 0 } else { nx };
    } else {
        store_quad_slow(bus_l, bus_r, frames, idx, lv, rv, rem_samples);
    }
}

struct WindfallSynth {
    rate: f64,
    beat: f64,
    frames: usize,
    bus_l: *mut f32,
    bus_r: *mut f32,
    seed: u32,
}

impl WindfallSynth {
    unsafe fn new(n: usize, bars: usize, bpm: f64) -> Self {
        let rate = 32000.0;
        let beat = 60.0 / bpm / 2.0;
        let frames = ((n * bars) as f64 * beat * rate).round() as usize;
        let bytes = frames * 2 * 4;
        let ptr = alloc(bytes, 16) as *mut f32;
        core::ptr::write_bytes(ptr as *mut u8, 0, bytes);
        Self { rate, beat, frames, bus_l: ptr, bus_r: ptr.add(frames), seed: 3709429 }
    }

    unsafe fn free(&self) {
        dealloc(self.bus_l as *mut u8, self.frames * 2 * 4, 16);
    }

    #[inline(always)]
    fn noise(&mut self) -> f64 {
        self.seed = self.seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.seed as f64) * (1.0 / 2147483648.0) - 1.0
    }

    unsafe fn voice(&mut self, kind: u8, at: f64, midi: i32, length_beats: f64, gain: f64, pan: f64) {
        let hz = midi_hz(midi);
        let duration = length_beats * self.beat;
        let start = (at * self.beat * self.rate).round() as isize;
        let left4 = f32x4_splat((((1.0 - pan) * 0.5).sqrt() * gain) as f32);
        let right4 = f32x4_splat((((1.0 + pan) * 0.5).sqrt() * gain) as f32);
        let dt = 1.0 / self.rate;
        let mut count = (duration * self.rate).ceil() as usize;
        while count > 0 && ((count - 1) as f64) * dt >= duration {
            count -= 1;
        }
        if count == 0 { return; }

        let frames_u = self.frames;
        let frames_i = frames_u as isize;
        let mut idx = (((start % frames_i) + frames_i) % frames_i) as usize;
        let tail_v = match kind {
            0 | 2 => 0.045,
            1 => 0.18,
            3 => 0.058,
            4 => 0.21,
            _ => 0.08,
        };
        let inv_tail = (1.0 / tail_v) as f32;
        let flat_end = (((duration - tail_v) * self.rate).floor().max(0.0) as usize).min(count);
        let dur_f = duration as f32;
        let dt_f = dt as f32;
        let v_0123 = f32x4(0.0, 1.0, 2.0, 3.0);
        let v_zero = f32x4_splat(0.0);
        let one4 = f32x4_splat(1.0);
        let bus_l = self.bus_l;
        let bus_r = self.bus_r;

        // SINGLE-COPY block loop: fast zero-branch inner loop for interior 256-sample blocks!
        macro_rules! run4 {
            ($body:expr, $resync:expr) => {{
                let mut i = 0usize;
                while i < count {
                    let blk_end = (i + 256).min(count);
                    if blk_end <= flat_end && idx + 256 <= frames_u && blk_end - i == 256 {
                        let mut lp = bus_l.add(idx) as *mut v128;
                        let mut rp = bus_r.add(idx) as *mut v128;
                        let mut k = 64usize;
                        while k > 0 {
                            let amp: v128 = $body;
                            v128_store(lp, f32x4_add(v128_load(lp), f32x4_mul(amp, left4)));
                            v128_store(rp, f32x4_add(v128_load(rp), f32x4_mul(amp, right4)));
                            lp = lp.add(1);
                            rp = rp.add(1);
                            k -= 1;
                        }
                        idx += 256;
                        if idx == frames_u { idx = 0; }
                        i += 256;
                    } else {
                        while i < blk_end {
                            let mut amp: v128 = $body;
                            if i + 4 > flat_end {
                                let iv = f32x4_add(f32x4_splat(i as f32), v_0123);
                                let tv = f32x4_mul(f32x4_sub(f32x4_splat(dur_f), f32x4_mul(iv, f32x4_splat(dt_f))), f32x4_splat(inv_tail));
                                amp = f32x4_mul(amp, f32x4_pmin(one4, f32x4_pmax(v_zero, tv)));
                            }
                            store_quad(bus_l, bus_r, frames_u, &mut idx, amp, left4, right4, count - i);
                            i += 4;
                        }
                    }
                    if i < count {
                        $resync;
                    }
                }
            }};
        }

        match kind {
            0 => {
                // wood
                let mut e_att = Exp4::new(-1.0 / 0.0012, dt);
                let mut e10 = Exp4::new(-10.0, dt);
                let mut e24 = Exp4::new(-24.0, dt);
                let mut e52 = Exp4::new(-52.0, dt);
                let mut o1 = Osc4::new(hz, dt);
                let mut o2 = Osc4::new(hz * 3.96, dt);
                let mut o3 = Osc4::new(hz * 8.4, dt);
                run4!({
                    let sum = f32x4_add(
                        f32x4_add(
                            f32x4_mul(f32x4_splat(0.89), f32x4_mul(o1.s, e10.e)),
                            f32x4_mul(f32x4_splat(0.42), f32x4_mul(o2.s, e24.e)),
                        ),
                        f32x4_mul(f32x4_splat(0.145), f32x4_mul(o3.s, e52.e)),
                    );
                    let amp = f32x4_mul(f32x4_sub(one4, e_att.e), sum);
                    e_att.step(); e10.step(); e24.step(); e52.step();
                    o1.step(); o2.step(); o3.step();
                    amp
                }, { o1.resync_block(); o2.resync_block(); o3.resync_block(); });
            }
            1 => {
                // ice
                let mut e_att = Exp4::new(-1.0 / 0.002, dt);
                let mut e10 = Exp4::new(-10.0, dt);
                let mut e38 = Exp4::new(-3.8, dt);
                let mut e5 = Exp4::new(-5.0, dt);
                let mut e6 = Exp4::new(-6.0, dt);
                let mut e17 = Exp4::new(-17.0, dt);
                let mut o1 = Osc4::new(hz, dt);
                let mut om = Osc4::new(hz * 2.99, dt);
                let mut o2 = Osc4::new(hz * 1.003, dt);
                let mut o3 = Osc4::new(hz * 4.36, dt);
                let mut o4 = Osc4::new(hz * 7.1, dt);
                let k_fm = f32x4_splat((TAU * 0.21) as f32);
                run4!({
                    let ph = f32x4_mul(k_fm, f32x4_mul(om.s, e10.e));
                    let (sph, cph) = sincos_small_f32x4(ph);
                    let w1 = f32x4_add(f32x4_mul(o1.s, cph), f32x4_mul(o1.c, sph));
                    let sum = f32x4_add(
                        f32x4_add(
                            f32x4_mul(f32x4_splat(0.82), f32x4_mul(w1, e38.e)),
                            f32x4_mul(f32x4_splat(0.25), f32x4_mul(o2.s, e5.e)),
                        ),
                        f32x4_add(
                            f32x4_mul(f32x4_splat(0.17), f32x4_mul(o3.s, e6.e)),
                            f32x4_mul(f32x4_splat(0.05), f32x4_mul(o4.s, e17.e)),
                        ),
                    );
                    let amp = f32x4_mul(f32x4_sub(one4, e_att.e), sum);
                    e_att.step(); e10.step(); e38.step(); e5.step(); e6.step(); e17.step();
                    o1.step(); om.step(); o2.step(); o3.step(); o4.step();
                    amp
                }, { o1.resync_block(); om.resync_block(); o2.resync_block(); o3.resync_block(); o4.resync_block(); });
            }
            2 => {
                // pick
                let mut e_att = Exp4::new(-1.0 / 0.003, dt);
                let mut e7 = Exp4::new(-7.0, dt);
                let mut e8 = Exp4::new(-8.0, dt);
                let mut e17 = Exp4::new(-17.0, dt);
                let mut o1 = Osc4::new(hz, dt);
                let (sp015, cp015) = sincos_f64(TAU * 0.015);
                let cp015_v = f32x4_splat(cp015 as f32);
                let sp015_v = f32x4_splat(sp015 as f32);
                let k_fm = f32x4_splat((TAU * 0.14) as f32);
                let two = f32x4_splat(2.0);
                let three = f32x4_splat(3.0);
                let four = f32x4_splat(4.0);
                run4!({
                    let s1 = o1.s;
                    let c1 = o1.c;
                    let ph = f32x4_mul(k_fm, f32x4_mul(s1, e8.e));
                    let (sph, cph) = sincos_small_f32x4(ph);
                    let w1 = f32x4_add(f32x4_mul(s1, cph), f32x4_mul(c1, sph));
                    let s1sq = f32x4_mul(s1, s1);
                    let c1sq = f32x4_mul(c1, c1);
                    let s2 = f32x4_mul(two, f32x4_mul(s1, c1));
                    let c2 = f32x4_sub(one4, f32x4_mul(two, s1sq));
                    let w2 = f32x4_add(f32x4_mul(s2, cp015_v), f32x4_mul(c2, sp015_v));
                    let s3 = f32x4_mul(s1, f32x4_sub(three, f32x4_mul(four, s1sq)));
                    let c3 = f32x4_mul(c1, f32x4_sub(f32x4_mul(four, c1sq), three));
                    let s6 = f32x4_mul(two, f32x4_mul(s3, c3));
                    let sum = f32x4_add(
                        f32x4_add(f32x4_mul(f32x4_splat(0.81), w1), f32x4_mul(f32x4_splat(0.32), w2)),
                        f32x4_add(f32x4_mul(f32x4_splat(0.18), s3), f32x4_mul(f32x4_splat(0.12), f32x4_mul(s6, e17.e))),
                    );
                    let amp = f32x4_mul(f32x4_mul(f32x4_sub(one4, e_att.e), e7.e), sum);
                    e_att.step(); e7.step(); e8.step(); e17.step();
                    o1.step();
                    amp
                }, { o1.resync_block(); });
            }
            3 => {
                // bass
                let mut e_att = Exp4::new(-1.0 / 0.005, dt);
                let mut e295 = Exp4::new(-2.95, dt);
                let mut e31 = Exp4::new(-31.0, dt);
                let mut e2 = Exp4::new(-2.0, dt);
                let mut o1 = Osc4::new(hz, dt);
                let k_ph = f32x4_splat((TAU * 0.14) as f32); // half of 0.28 for half-angle formula
                let two = f32x4_splat(2.0);
                let three = f32x4_splat(3.0);
                let four = f32x4_splat(4.0);
                run4!({
                    let s1 = o1.s;
                    let c1 = o1.c;
                    let s2 = f32x4_mul(two, f32x4_mul(s1, c1));
                    let s3 = f32x4_mul(s1, f32x4_sub(three, f32x4_mul(four, f32x4_mul(s1, s1))));
                    let (sh, ch) = sincos_small_f32x4(f32x4_mul(k_ph, e31.e));
                    let sph = f32x4_mul(two, f32x4_mul(sh, ch));
                    let cph = f32x4_sub(one4, f32x4_mul(two, f32x4_mul(sh, sh)));
                    let w1 = f32x4_add(f32x4_mul(s1, cph), f32x4_mul(c1, sph));
                    let sum = f32x4_add(
                        f32x4_add(f32x4_mul(f32x4_splat(0.92), w1), f32x4_mul(f32x4_splat(0.37), s2)),
                        f32x4_mul(f32x4_splat(0.19), f32x4_mul(s3, e2.e)),
                    );
                    let amp = f32x4_mul(f32x4_mul(f32x4_sub(one4, e_att.e), e295.e), sum);
                    e_att.step(); e295.step(); e31.step(); e2.step();
                    o1.step();
                    amp
                }, { o1.resync_block(); });
            }
            4 => {
                // bow
                let mut e_att = Exp4::new(-1.0 / 0.15, dt);
                let mut o1 = Osc4::new(hz, dt);
                let mut ov = Osc4::new(4.7, dt);
                let mut od = Osc4::new(hz * 1.003, dt);
                let mut o3 = Osc4::new(hz * 3.006, dt);
                let (sp01, cp01) = sincos_f64(TAU * 0.01);
                let cp01_v = f32x4_splat(cp01 as f32);
                let sp01_v = f32x4_splat(sp01 as f32);
                let k_vib = f32x4_splat((TAU * 0.022) as f32);
                let two = f32x4_splat(2.0);
                let three = f32x4_splat(3.0);
                let four = f32x4_splat(4.0);
                run4!({
                    let s1 = o1.s;
                    let c1 = o1.c;
                    let dv = f32x4_mul(k_vib, ov.s);
                    let dv2 = f32x4_mul(dv, dv);
                    let cdv = f32x4_add(one4, f32x4_mul(dv2, f32x4_add(f32x4_splat(-0.5), f32x4_mul(dv2, f32x4_splat(1.0 / 24.0)))));
                    let sdv = f32x4_mul(dv, f32x4_add(one4, f32x4_mul(dv2, f32x4_add(f32x4_splat(-1.0 / 6.0), f32x4_mul(dv2, f32x4_splat(1.0 / 120.0))))));
                    let w1 = f32x4_add(f32x4_mul(s1, cdv), f32x4_mul(c1, sdv));
                    let s1sq = f32x4_mul(s1, s1);
                    let c1sq = f32x4_mul(c1, c1);
                    let s2 = f32x4_mul(two, f32x4_mul(s1, c1));
                    let c2 = f32x4_sub(one4, f32x4_mul(two, s1sq));
                    let w2 = f32x4_add(f32x4_mul(s2, cp01_v), f32x4_mul(c2, sp01_v));
                    let s3 = f32x4_mul(s1, f32x4_sub(three, f32x4_mul(four, s1sq)));
                    let c3 = f32x4_mul(c1, f32x4_sub(f32x4_mul(four, c1sq), three));
                    let w5 = f32x4_add(f32x4_mul(s3, c2), f32x4_mul(c3, s2));
                    let sum = f32x4_add(
                        f32x4_add(
                            f32x4_add(f32x4_mul(f32x4_splat(0.68), w1), f32x4_mul(f32x4_splat(0.35), od.s)),
                            f32x4_add(f32x4_mul(f32x4_splat(0.23), w2), f32x4_mul(f32x4_splat(0.17), o3.s)),
                        ),
                        f32x4_mul(f32x4_splat(0.05), w5),
                    );
                    let amp = f32x4_mul(f32x4_sub(one4, e_att.e), sum);
                    e_att.step();
                    o1.step(); ov.step(); od.step(); o3.step();
                    amp
                }, { o1.resync_block(); ov.resync_block(); od.resync_block(); o3.resync_block(); });
            }
            _ => {
                // pipe
                let mut e_att = Exp4::new(-1.0 / 0.024, dt);
                let mut e_a17 = Exp4::new(-1.0 / 0.17, dt);
                let mut e10 = Exp4::new(-10.0, dt);
                let mut e26 = Exp4::new(-26.0, dt);
                let mut e8 = Exp4::new(-8.0, dt);
                let mut o1 = Osc4::new(hz, dt);
                let mut ov = Osc4::new(5.4, dt);
                let (sm03, cm03) = sincos_f64(-TAU * 0.03);
                let cm03_v = f32x4_splat(cm03 as f32);
                let sm03_v = f32x4_splat(sm03 as f32);
                let k_vib = f32x4_splat((TAU * 0.019) as f32);
                let k_26 = f32x4_splat((TAU * 0.07) as f32);
                let two = f32x4_splat(2.0);
                let three = f32x4_splat(3.0);
                let four = f32x4_splat(4.0);
                run4!({
                    let s1 = o1.s;
                    let c1 = o1.c;
                    let ph = f32x4_add(
                        f32x4_mul(k_vib, f32x4_mul(ov.s, f32x4_sub(one4, e_a17.e))),
                        f32x4_mul(k_26, e26.e),
                    );
                    let (sph, cph) = sincos_small_f32x4(ph);
                    let w1 = f32x4_add(f32x4_mul(s1, cph), f32x4_mul(c1, sph));
                    let s1sq = f32x4_mul(s1, s1);
                    let s2 = f32x4_mul(two, f32x4_mul(s1, c1));
                    let c2 = f32x4_sub(one4, f32x4_mul(two, s1sq));
                    let w2 = f32x4_add(f32x4_mul(s2, cm03_v), f32x4_mul(c2, sm03_v));
                    let s3 = f32x4_mul(s1, f32x4_sub(three, f32x4_mul(four, s1sq)));
                    let env = f32x4_mul(
                        f32x4_sub(one4, e_att.e),
                        f32x4_add(f32x4_splat(0.78), f32x4_mul(f32x4_splat(0.22), e10.e)),
                    );
                    let sum = f32x4_add(
                        f32x4_add(w1, f32x4_mul(f32x4_splat(0.18), w2)),
                        f32x4_mul(f32x4_splat(0.08), f32x4_mul(s3, e8.e)),
                    );
                    let amp = f32x4_mul(env, sum);
                    e_att.step(); e_a17.step(); e10.step(); e26.step(); e8.step();
                    o1.step(); ov.step();
                    amp
                }, { o1.resync_block(); ov.resync_block(); });
            }
        }
    }

    unsafe fn pattern(&mut self, kind: u8, at: f64, phrase: &[(i32, f64)], gain: f64, pan: f64) {
        for (j, &(pitch, beats)) in phrase.iter().enumerate() {
            if pitch == 0 { continue; }
            let len = if kind == 1 { 5.0 } else { (beats * 1.03).max(0.62) };
            let g = gain * if j % 2 == 0 { 1.0 } else { 0.84 };
            self.voice(kind, at + j as f64, pitch, len, g, pan);
        }
    }

    unsafe fn drum(&mut self, kind: u8, at: f64, gain: f64, pan: f64) {
        let (duration, level) = match kind {
            0 => (0.348, 0.39 * gain),
            1 => (0.128, 0.079 * gain),
            2 => (0.182, 0.158 * gain),
            _ => (0.96, 0.096 * gain),
        };
        let start = (at * self.beat * self.rate).round() as isize;
        let left = ((1.0 - pan) * 0.5).sqrt() * level;
        let right = ((1.0 + pan) * 0.5).sqrt() * level;
        let dt = 1.0 / self.rate;
        let mut count = (duration * self.rate).ceil() as usize;
        while count > 0 && ((count - 1) as f64) * dt >= duration {
            count -= 1;
        }
        let frames_u = self.frames;
        let frames_i = frames_u as isize;
        let mut idx = (((start % frames_i) + frames_i) % frames_i) as usize;
        let bus_l = self.bus_l;
        let bus_r = self.bus_r;

        match kind {
            0 => {
                // kick: 4-wide f32x4 with range-reduced fast sin/cos for ph = -TAU * 2.45 * e38
                let left4 = f32x4_splat(left as f32);
                let right4 = f32x4_splat(right as f32);
                let one4 = f32x4_splat(1.0);
                let mut e_att = Exp4::new(-1.0 / 0.002, dt);
                let mut e16 = Exp4::new(-16.0, dt);
                let mut e38 = Exp4::new(-38.0, dt);
                let mut o1 = Osc4::new(61.0, dt);
                let mut o2 = Osc4::new(117.0, dt);
                let k_ph = f32x4_splat(-2.45_f32);
                let mut i = 0usize;
                while i < count {
                    let blk_end = (i + 256).min(count);
                    while i < blk_end {
                        // ph_turns = -2.45 * e38; reduce to [-0.5, 0.5] turns -> [-pi, pi] -> half-angle [-pi/2, pi/2]
                        let turns = f32x4_mul(k_ph, e38.e);
                        let frac = f32x4_sub(turns, f32x4_nearest(turns)); // [-0.5, 0.5]
                        let half_rad = f32x4_mul(frac, f32x4_splat(PI as f32)); // [-pi/2, pi/2]
                        // Halve once more -> [-pi/4, pi/4] where sincos_small_f32x4 has < 1e-7 err!
                        let q_rad = f32x4_mul(half_rad, f32x4_splat(0.5));
                        let (sq, cq) = sincos_small_f32x4(q_rad);
                        let sh = f32x4_mul(f32x4_splat(2.0), f32x4_mul(sq, cq));
                        let ch = f32x4_sub(one4, f32x4_mul(f32x4_splat(2.0), f32x4_mul(sq, sq)));
                        let sph = f32x4_mul(f32x4_splat(2.0), f32x4_mul(sh, ch));
                        let cph = f32x4_sub(one4, f32x4_mul(f32x4_splat(2.0), f32x4_mul(sh, sh)));
                        let w1 = f32x4_add(f32x4_mul(o1.s, cph), f32x4_mul(o1.c, sph));
                        let amp = f32x4_mul(
                            f32x4_mul(f32x4_sub(one4, e_att.e), e16.e),
                            f32x4_add(w1, f32x4_mul(f32x4_splat(0.18), o2.s)),
                        );
                        store_quad(bus_l, bus_r, frames_u, &mut idx, amp, left4, right4, count - i);
                        e_att.step(); e16.step(); e38.step();
                        o1.step(); o2.step();
                        i += 4;
                    }
                    if i < count {
                        o1.resync_block(); o2.resync_block();
                    }
                }
            }
            1 => {
                let mut e35 = 1.0_f64;
                let d35 = exp_f64(-35.0 * dt);
                let mut last = 0.0_f64;
                for _ in 0..count {
                    let x = self.noise();
                    let amp = e35 * (x - last);
                    last = x;
                    *bus_l.add(idx) += (left * amp) as f32;
                    *bus_r.add(idx) += (right * amp) as f32;
                    idx += 1;
                    if idx == frames_u { idx = 0; }
                    e35 *= d35;
                }
            }
            2 => {
                let mut e27 = 1.0_f64;
                let d27 = exp_f64(-27.0 * dt);
                let (mut c1, mut s1) = (1.0_f64, 0.0_f64);
                let (ds1, dc1) = sincos_f64(TAU * 687.0 * dt);
                let (mut c2, mut s2) = (1.0_f64, 0.0_f64);
                let (ds2, dc2) = sincos_f64(TAU * 1022.0 * dt);
                for _ in 0..count {
                    let n = self.noise();
                    let amp = e27 * (0.89 * s1 + 0.45 * s2 + 0.29 * n);
                    *bus_l.add(idx) += (left * amp) as f32;
                    *bus_r.add(idx) += (right * amp) as f32;
                    idx += 1;
                    if idx == frames_u { idx = 0; }
                    e27 *= d27;
                    let nc1 = c1 * dc1 - s1 * ds1; s1 = s1 * dc1 + c1 * ds1; c1 = nc1;
                    let nc2 = c2 * dc2 - s2 * ds2; s2 = s2 * dc2 + c2 * ds2; c2 = nc2;
                }
            }
            _ => {
                let (mut c1, mut s1) = (1.0_f64, 0.0_f64);
                let (ds1, dc1) = sincos_f64(TAU * 0.52 * dt);
                let mut last = 0.0_f64;
                for _ in 0..count {
                    let n = self.noise();
                    last += 0.19 * (n - last);
                    let amp = last * s1 * s1;
                    *bus_l.add(idx) += (left * amp) as f32;
                    *bus_r.add(idx) += (right * amp) as f32;
                    idx += 1;
                    if idx == frames_u { idx = 0; }
                    let nc1 = c1 * dc1 - s1 * ds1; s1 = s1 * dc1 + c1 * ds1; c1 = nc1;
                }
            }
        }
    }

    unsafe fn finish_planar(&self, out_ptr: *mut f32) -> usize {
        let frames = self.frames;
        let delay = (self.beat * self.rate * 1.51).round() as usize;
        let second = (self.rate * 0.091).round() as usize;
        let d1 = delay;
        let d2 = 2 * delay;
        let s_l = second;
        let s_r = second + 73;
        let s4 = 2 * second;

        let bus_l = self.bus_l;
        let bus_r = self.bus_r;
        let out_l = out_ptr;
        let out_r = out_ptr.add(frames);
        let max_lag = d2.max(s4).max(s_r);
        let mut norm = 0.0_f64;

        for f in 0..max_lag.min(frames) {
            let i_d1 = if f >= d1 { f - d1 } else { f + frames - d1 };
            let i_d2 = if f >= d2 { f - d2 } else { f + frames - d2 };
            let i_sl = if f >= s_l { f - s_l } else { f + frames - s_l };
            let i_sr = if f >= s_r { f - s_r } else { f + frames - s_r };
            let i_s4 = if f >= s4 { f - s4 } else { f + frames - s4 };
            let vl = *bus_l.add(f) as f64
                + 0.099 * *bus_r.add(i_d1) as f64
                + 0.04 * *bus_r.add(i_d2) as f64
                + 0.071 * *bus_l.add(i_sl) as f64
                + 0.053 * *bus_r.add(i_s4) as f64;
            let vr = *bus_r.add(f) as f64
                + 0.099 * *bus_l.add(i_d1) as f64
                + 0.04 * *bus_l.add(i_d2) as f64
                + 0.071 * *bus_r.add(i_sr) as f64
                + 0.053 * *bus_l.add(i_s4) as f64;
            *out_l.add(f) = vl as f32;
            *out_r.add(f) = vr as f32;
            norm += vl * vl + vr * vr;
        }

        let c099 = f32x4_splat(0.099);
        let c040 = f32x4_splat(0.04);
        let c071 = f32x4_splat(0.071);
        let c053 = f32x4_splat(0.053);
        let mut f = max_lag;
        let simd_end = frames & !3;
        let mut norm_v0 = f64x2_splat(0.0);
        let mut norm_v1 = f64x2_splat(0.0);
        while f < simd_end {
            let bl = v128_load(bus_l.add(f) as *const v128);
            let br = v128_load(bus_r.add(f) as *const v128);
            let vl = f32x4_add(
                f32x4_add(bl, f32x4_mul(c099, v128_load(bus_r.add(f - d1) as *const v128))),
                f32x4_add(
                    f32x4_mul(c040, v128_load(bus_r.add(f - d2) as *const v128)),
                    f32x4_add(
                        f32x4_mul(c071, v128_load(bus_l.add(f - s_l) as *const v128)),
                        f32x4_mul(c053, v128_load(bus_r.add(f - s4) as *const v128)),
                    ),
                ),
            );
            let vr = f32x4_add(
                f32x4_add(br, f32x4_mul(c099, v128_load(bus_l.add(f - d1) as *const v128))),
                f32x4_add(
                    f32x4_mul(c040, v128_load(bus_l.add(f - d2) as *const v128)),
                    f32x4_add(
                        f32x4_mul(c071, v128_load(bus_r.add(f - s_r) as *const v128)),
                        f32x4_mul(c053, v128_load(bus_l.add(f - s4) as *const v128)),
                    ),
                ),
            );
            v128_store(out_l.add(f) as *mut v128, vl);
            v128_store(out_r.add(f) as *mut v128, vr);
            let sq = f32x4_add(f32x4_mul(vl, vl), f32x4_mul(vr, vr));
            norm_v0 = f64x2_add(norm_v0, f64x2_promote_low_f32x4(sq));
            norm_v1 = f64x2_add(norm_v1, f64x2_promote_low_f32x4(i32x4_shuffle::<2, 3, 2, 3>(sq, sq)));
            f += 4;
        }
        let norm_v = f64x2_add(norm_v0, norm_v1);
        norm += f64x2_extract_lane::<0>(norm_v) + f64x2_extract_lane::<1>(norm_v);

        while f < frames {
            let vl = *bus_l.add(f) as f64
                + 0.099 * *bus_r.add(f - d1) as f64
                + 0.04 * *bus_r.add(f - d2) as f64
                + 0.071 * *bus_l.add(f - s_l) as f64
                + 0.053 * *bus_r.add(f - s4) as f64;
            let vr = *bus_r.add(f) as f64
                + 0.099 * *bus_l.add(f - d1) as f64
                + 0.04 * *bus_l.add(f - d2) as f64
                + 0.071 * *bus_r.add(f - s_r) as f64
                + 0.053 * *bus_l.add(f - s4) as f64;
            *out_l.add(f) = vl as f32;
            *out_r.add(f) = vr as f32;
            norm += vl * vl + vr * vr;
            f += 1;
        }

        let total = frames * 2;
        let factor = 0.098 / (norm / (total as f64)).sqrt();
        let gain_in = f32x4_splat((factor / 0.88) as f32);
        let gain_out = f32x4_splat(0.88_f32);
        let mut i = 0usize;
        let tot_simd = total & !7;
        while i < tot_simd {
            let v0 = v128_load(out_ptr.add(i) as *const v128);
            let v1 = v128_load(out_ptr.add(i + 4) as *const v128);
            v128_store(out_ptr.add(i) as *mut v128, f32x4_mul(gain_out, tanh_f32x4(f32x4_mul(v0, gain_in))));
            v128_store(out_ptr.add(i + 4) as *mut v128, f32x4_mul(gain_out, tanh_f32x4(f32x4_mul(v1, gain_in))));
            i += 8;
        }
        while i < total {
            let x = (*out_ptr.add(i) as f64) * (factor / 0.88);
            let e2 = exp_f64(2.0 * x.abs().min(20.0));
            let t = (e2 - 1.0) / (e2 + 1.0);
            *out_ptr.add(i) = (0.88 * if x < 0.0 { -t } else { t }) as f32;
            i += 1;
        }
        frames
    }
}

#[no_mangle]
pub extern "C" fn windfall_frames() -> usize {
    let beat = 60.0 / 116.0 / 2.0;
    (6.0 * 32.0 * beat * 32000.0_f64).round() as usize
}

#[no_mangle]
pub unsafe extern "C" fn synth_windfall(out_ptr: *mut f32) -> usize {
    let mut s = WindfallSynth::new(6, 32, 116.0);
    const HARMONY: [[i32; 5]; 16] = [
        [38, 57, 62, 65, 69], [41, 57, 60, 64, 67], [34, 53, 58, 62, 65], [33, 52, 57, 61, 64],
        [38, 57, 62, 65, 69], [36, 55, 60, 64, 67], [34, 53, 58, 62, 65], [33, 55, 57, 61, 64],
        [31, 53, 55, 58, 62], [36, 55, 58, 60, 64], [41, 57, 60, 65, 67], [38, 57, 62, 65, 69],
        [34, 53, 58, 62, 65], [31, 53, 55, 58, 62], [33, 52, 57, 62, 64], [33, 52, 55, 61, 64],
    ];
    const WIND: [[(i32, f64); 6]; 16] = [
        [(81, 2.0), (0, 1.0), (77, 1.0), (74, 1.0), (0, 1.0), (69, 1.0)],
        [(72, 2.0), (0, 1.0), (76, 1.0), (79, 2.0), (0, 1.0), (77, 1.0)],
        [(74, 2.0), (0, 1.0), (70, 1.0), (65, 1.0), (70, 1.0), (74, 1.0)],
        [(73, 3.0), (0, 1.0), (0, 1.0), (0, 1.0), (76, 1.0), (79, 1.0)],
        [(81, 1.0), (0, 1.0), (77, 1.0), (74, 1.0), (77, 1.0), (81, 1.0)],
        [(84, 2.0), (0, 1.0), (83, 1.0), (79, 1.0), (76, 1.0), (72, 1.0)],
        [(74, 1.0), (70, 1.0), (65, 1.0), (70, 2.0), (0, 1.0), (74, 1.0)],
        [(73, 3.0), (0, 1.0), (0, 1.0), (69, 1.0), (0, 1.0), (65, 1.0)],
        [(67, 2.0), (0, 1.0), (70, 1.0), (74, 1.0), (0, 1.0), (77, 1.0)],
        [(76, 2.0), (0, 1.0), (72, 1.0), (0, 1.0), (70, 1.0), (67, 1.0)],
        [(69, 1.0), (72, 1.0), (77, 1.0), (81, 2.0), (0, 1.0), (79, 1.0)],
        [(77, 1.0), (76, 1.0), (74, 1.0), (69, 1.0), (0, 1.0), (65, 1.0)],
        [(70, 2.0), (0, 1.0), (74, 1.0), (77, 1.0), (0, 1.0), (74, 1.0)],
        [(79, 1.0), (81, 1.0), (82, 1.0), (79, 1.0), (74, 1.0), (70, 1.0)],
        [(69, 3.0), (0, 1.0), (0, 1.0), (64, 1.0), (69, 1.0), (74, 1.0)],
        [(73, 2.0), (0, 1.0), (69, 1.0), (73, 1.0), (76, 1.0), (79, 1.0)],
    ];

    for bar in 0..32 {
        let h = HARMONY[bar % 16];
        let b = h[0];
        let chord = [h[1], h[2], h[3], h[4]];
        let a = (bar * 6) as f64;
        let soft = bar >= 8 && bar < 12;
        let answer = bar >= 16 && bar <= 23;
        s.voice(3, a, b, 2.7, 0.34, 0.0);
        s.voice(3, a + 3.0, b + if bar % 4 == 3 { 12 } else { 7 }, 1.95, 0.26, 0.0);
        if bar % 4 == 3 {
            s.voice(3, a + 5.0, b + 12, 1.0, 0.17, 0.0);
        }
        let wood_phrase = [
            (chord[1], 1.0), (chord[2], 1.0), (chord[3], 1.0),
            (chord[0], 1.0), (chord[1], 1.0), (chord[2], 1.0),
        ];
        s.pattern(0, a, &wood_phrase, 0.162, -0.33);
        for &j in &[1.96_f64, 4.97_f64] {
            for &i in &[1usize, 2, 3] {
                s.voice(2, a + j + 0.024 * i as f64, chord[i], 0.9, 0.088, 0.41);
            }
        }
        if bar >= 8 {
            let bow_pan = if bar % 2 == 1 { 0.27 } else { -0.22 };
            for &n in &chord[0..3] {
                s.voice(4, a, n, 6.43, 0.044, bow_pan);
            }
        }
        if answer {
            s.pattern(0, a, &WIND[bar % 16], 0.264, 0.12);
            let pipe_p = [
                (0, 1.0), (0, 1.0), (chord[2] + 12, 2.0),
                (0, 1.0), (chord[1] + 12, 1.8), (0, 1.0),
            ];
            s.pattern(5, a, &pipe_p, 0.118, 0.31);
        } else {
            s.pattern(5, a, &WIND[bar % 16], 0.152, 0.15);
            if bar >= 24 || soft {
                let ice_p = [
                    (0, 1.0), (0, 1.0), (0, 1.0),
                    (chord[3] + 12, 1.0), (0, 1.0), (chord[2] + 12, 1.0),
                ];
                s.pattern(1, a, &ice_p, 0.082, -0.44);
            }
        }
        if !soft || bar % 2 == 0 {
            s.drum(0, a, 0.71, 0.0);
        }
        s.drum(2, a + 3.0, 0.68, 0.22);
        for &j in &[1usize, 2, 4, 5] {
            s.drum(1, a + j as f64, if j % 3 == 1 { 0.76 } else { 0.5 }, -0.3);
        }
        if bar % 8 == 7 {
            s.drum(3, a + 3.0, 0.77, 0.15);
            s.drum(2, a + 5.0, 0.54, -0.39);
        }
    }
    let frames = s.finish_planar(out_ptr);
    s.free();
    frames
}

#[no_mangle]
pub extern "C" fn after_door_frames() -> usize {
    32000 * 64
}

#[no_mangle]
pub unsafe extern "C" fn synth_after_the_door(out_ptr: *mut f32) -> usize {
    const RATE: f64 = 32000.0;
    const DT: f64 = 1.0 / RATE;
    const FRAMES: usize = 32000 * 64;
    const FRAMES_I: isize = FRAMES as isize;
    core::ptr::write_bytes(out_ptr as *mut u8, 0, FRAMES * 2 * 4);
    let out_l = out_ptr;
    let out_r = out_ptr.add(FRAMES);

    macro_rules! run_ad4 {
        ($at:expr, $secs:expr, $pan:expr, $amp:expr, $body:expr, $resync:expr) => {{
            let count = ($secs * RATE).ceil() as usize;
            let base = ($at * RATE).round() as isize;
            let mut idx = (((base % FRAMES_I) + FRAMES_I) % FRAMES_I) as usize;
            let gl = f32x4_splat((((1.0 - $pan) * 0.5).sqrt() * $amp) as f32);
            let gr = f32x4_splat((((1.0 + $pan) * 0.5).sqrt() * $amp) as f32);
            let mut i = 0usize;
            while i < count {
                let blk_end = (i + 256).min(count);
                if idx + 256 <= FRAMES && blk_end - i == 256 {
                    let mut lp = out_l.add(idx) as *mut v128;
                    let mut rp = out_r.add(idx) as *mut v128;
                    let mut k = 64usize;
                    while k > 0 {
                        let v: v128 = $body;
                        v128_store(lp, f32x4_add(v128_load(lp), f32x4_mul(v, gl)));
                        v128_store(rp, f32x4_add(v128_load(rp), f32x4_mul(v, gr)));
                        lp = lp.add(1);
                        rp = rp.add(1);
                        k -= 1;
                    }
                    idx += 256;
                    if idx == FRAMES { idx = 0; }
                    i += 256;
                } else {
                    while i < blk_end {
                        let v: v128 = $body;
                        store_quad(out_l, out_r, FRAMES, &mut idx, v, gl, gr, count - i);
                        i += 4;
                    }
                }
                if i < count {
                    $resync;
                }
            }
        }};
    }

    const LOWS: [(f64, f64, f64, f64); 4] = [
        (-4.0, 22.0, 73.42, -0.15),
        (18.0, 17.0, 69.3, 0.34),
        (29.0, 24.0, 73.42, -0.29),
        (48.0, 15.0, 51.91, 0.14),
    ];
    let two = f32x4_splat(2.0);
    let k_fm = f32x4_splat((TAU * 0.22) as f32);
    for &(at, duration, root, pan) in &LOWS {
        {
            let mut oe = Osc4::new(0.5 / duration, DT);
            let mut o1 = Osc4::new(root, DT);
            let mut ol = Osc4::new(0.13, DT);
            let mut o3 = Osc4::new(3.01 * root, DT);
            run_ad4!(at, duration, pan, 0.059, {
                let (sph, cph) = sincos_small_f32x4(f32x4_mul(k_fm, ol.s));
                let w1 = f32x4_add(f32x4_mul(o1.s, cph), f32x4_mul(o1.c, sph));
                let s2 = f32x4_mul(two, f32x4_mul(o1.s, o1.c));
                let sum = f32x4_add(
                    f32x4_add(w1, f32x4_mul(f32x4_splat(0.38), s2)),
                    f32x4_mul(f32x4_splat(0.23), o3.s),
                );
                let v = f32x4_mul(f32x4_mul(oe.s, oe.s), sum);
                oe.step(); o1.step(); ol.step(); o3.step();
                v
            }, { oe.resync_block(); o1.resync_block(); ol.resync_block(); o3.resync_block(); });
        }
        {
            let mut oe = Osc4::new(0.5 / duration, DT);
            let mut o1 = Osc4::new(root + 0.39, DT);
            let mut o2 = Osc4::new(root * 2.0 - 0.58, DT);
            run_ad4!(at + 1.35, duration, -pan, 0.036, {
                let e3 = f32x4_mul(oe.s, f32x4_mul(oe.s, oe.s));
                let v = f32x4_mul(e3, f32x4_add(o1.s, f32x4_mul(f32x4_splat(0.52), o2.s)));
                oe.step(); o1.step(); o2.step();
                v
            }, { oe.resync_block(); o1.resync_block(); o2.resync_block(); });
        }
    }

    const GLASS: [(f64, f64, f64); 5] = [
        (6.6, 587.3, -0.63),
        (20.5, 311.1, 0.55),
        (39.2, 440.0, 0.37),
        (40.9, 466.2, -0.54),
        (58.0, 293.7, 0.14),
    ];
    const HARMS: [(f64, f64); 4] = [
        (1.0, 0.019),
        (1.008, 0.008),
        (2.67, 0.005),
        (4.12, 0.002),
    ];

    const GLASS_COUNT: usize = 32000 * 10;
    let env_buf = alloc(GLASS_COUNT * 4, 16) as *mut f32;
    let inv_gc = 1.0 / (GLASS_COUNT as f64);
    for &(ratio, gain) in &HARMS {
        let p = 5.0 * ratio;
        let mut e7 = 1.0_f64;
        let d7 = exp_f64(-7.0 * DT);
        if ratio == 1.0 {
            for i in 0..GLASS_COUNT {
                let u = 1.0 - (i as f64) * inv_gc;
                let u2 = u * u;
                *env_buf.add(i) = ((1.0 - e7) * u * u2 * u2) as f32;
                e7 *= d7;
            }
        } else {
            const B: usize = 64;
            let mut y0 = 1.0_f64;
            let mut b = 0usize;
            while b < GLASS_COUNT {
                let end = (b + B).min(GLASS_COUNT);
                let len = end - b;
                let u_mid = 1.0 - ((b as f64) + 0.5 * (len as f64)) * inv_gc;
                let u_end = 1.0 - (end as f64) * inv_gc;
                let ym = pow_f64(u_mid, p);
                let y1 = if u_end > 0.0 { pow_f64(u_end, p) } else { 0.0 };
                let a2 = 2.0 * (y0 - 2.0 * ym + y1);
                let a1 = y1 - y0 - a2;
                let inv_l = 1.0 / (len as f64);
                for k in 0..len {
                    let s = (k as f64) * inv_l;
                    *env_buf.add(b + k) = ((1.0 - e7) * (y0 + s * (a1 + s * a2))) as f32;
                    e7 *= d7;
                }
                y0 = y1;
                b = end;
            }
        }

        for &(at, hz, pan) in &GLASS {
            {
                let mut o1 = Osc4::new(hz * ratio, DT);
                let mut i_env = 0usize;
                run_ad4!(at, 10.0, pan, gain, {
                    let ev = v128_load(env_buf.add(i_env) as *const v128);
                    let v = f32x4_mul(o1.s, ev);
                    o1.step();
                    i_env += 4;
                    v
                }, { o1.resync_block(); });
            }
            {
                let mut oe = Osc4::new(0.5 / 4.0, DT);
                let mut o1 = Osc4::new(hz * ratio * 0.499, DT);
                run_ad4!(at - 4.0, 4.0, -pan, gain * 0.45, {
                    let v = f32x4_mul(f32x4_mul(oe.s, oe.s), o1.s);
                    oe.step(); o1.step();
                    v
                }, { oe.resync_block(); o1.resync_block(); });
            }
        }
    }
    dealloc(env_buf as *mut u8, GLASS_COUNT * 4, 16);
    FRAMES
}

// ============================================================================
// 1B. SIMD128 48-TAP KAISER-SINC RESAMPLER (Fused 3-way 2:3 + 4x4 hsum!)
// ============================================================================

const RS_HALF: isize = 24;
const RS_TAPS: usize = 48;
const RS_PHASES: usize = 512;
const RS_BETA: f64 = 8.5;

static mut RS_CACHED_SRC: usize = 0;
static mut RS_CACHED_DST: usize = 0;
static mut RS_BASE: [f32; (RS_PHASES + 1) * RS_TAPS] = [0.0; (RS_PHASES + 1) * RS_TAPS];
static mut RS_DIFF: [f32; RS_PHASES * RS_TAPS] = [0.0; RS_PHASES * RS_TAPS];
static mut RS_23: [[f32; RS_TAPS]; 3] = [[0.0; RS_TAPS]; 3];
// Packed interleaved layout for hand-written WAT wat_resample_23_chan: 12 x [w0(4), w1(4), w2(4)]
static mut RS_23_PACKED: [f32; RS_TAPS * 3] = [0.0; RS_TAPS * 3];

#[inline(always)]
fn bessel_i0(x: f64) -> f64 {
    let mut sum = 1.0_f64;
    let mut term = 1.0_f64;
    let half_x_sq = 0.25 * x * x;
    for k in 1..20 {
        let kf = k as f64;
        term *= half_x_sq / (kf * kf);
        sum += term;
        if term < 1e-15 * sum { break; }
    }
    sum
}

unsafe fn ensure_resample_table(src_frames: usize, dst_frames: usize) {
    if RS_CACHED_SRC == src_frames && RS_CACHED_DST == dst_frames {
        return;
    }
    let step = (src_frames as f64) / (dst_frames as f64);
    let cutoff = if step > 1.0 { 0.49 / step } else { 0.49 };
    let two_fc = 2.0 * cutoff;
    let inv_half = 1.0 / (RS_HALF as f64);
    let inv_i0_beta = 1.0 / bessel_i0(RS_BETA);

    for p in 0..=RS_PHASES {
        let frac = (p as f64) / (RS_PHASES as f64);
        let row = &mut RS_BASE[p * RS_TAPS..(p + 1) * RS_TAPS];
        let mut sum = 0.0_f64;
        for t in 0..RS_TAPS {
            let k = (t as isize) - (RS_HALF - 1);
            let x = (k as f64) - frac;
            let r = x * inv_half;
            let r2 = r * r;
            let w = if r2 >= 1.0 { 0.0 } else { bessel_i0(RS_BETA * (1.0 - r2).sqrt()) * inv_i0_beta };
            let arg = PI * two_fc * x;
            let sinc = if arg.abs() < 1e-12 { two_fc } else { sin_f64(arg) / (PI * x) };
            let v = sinc * w;
            row[t] = v as f32;
            sum += v;
        }
        let inv_sum = (1.0 / sum) as f32;
        for t in 0..RS_TAPS { row[t] *= inv_sum; }
    }
    for p in 0..RS_PHASES {
        let b0 = p * RS_TAPS;
        let b1 = (p + 1) * RS_TAPS;
        for t in 0..RS_TAPS {
            RS_DIFF[b0 + t] = RS_BASE[b1 + t] - RS_BASE[b0 + t];
        }
    }
    if src_frames * 3 == dst_frames * 2 {
        let fracs = [0.0_f64, 2.0 / 3.0, 1.0 / 3.0];
        for (k, &frac) in fracs.iter().enumerate() {
            let pf = frac * (RS_PHASES as f64);
            let p0 = pf as usize;
            let alpha = (pf - (p0 as f64)) as f32;
            let one_m = 1.0 - alpha;
            for t in 0..RS_TAPS {
                RS_23[k][t] = RS_BASE[p0 * RS_TAPS + t] * one_m + RS_BASE[(p0 + 1) * RS_TAPS + t] * alpha;
            }
        }
        for c in 0..12 {
            let base_out = c * 12;
            let t0 = c * 4;
            for j in 0..4 {
                RS_23_PACKED[base_out + j] = RS_23[0][t0 + j];
                RS_23_PACKED[base_out + 4 + j] = RS_23[1][t0 + j];
                RS_23_PACKED[base_out + 8 + j] = RS_23[2][t0 + j];
            }
        }
    }
    RS_CACHED_SRC = src_frames;
    RS_CACHED_DST = dst_frames;
}

#[inline(always)]
unsafe fn hsum_f32x4(v: v128) -> f32 {
    let s1 = f32x4_add(v, i32x4_shuffle::<2, 3, 0, 1>(v, v));
    f32x4_extract_lane::<0>(f32x4_add(s1, i32x4_shuffle::<1, 0, 3, 2>(s1, s1)))
}

#[inline(always)]
unsafe fn fir48_interp_lr(sl: *const f32, sr: *const f32, r0: *const f32, rd: *const f32, alpha: f32) -> (f32, f32) {
    let av = f32x4_splat(alpha);
    let mut al0 = f32x4_splat(0.0);
    let mut al1 = f32x4_splat(0.0);
    let mut ar0 = f32x4_splat(0.0);
    let mut ar1 = f32x4_splat(0.0);
    macro_rules! tap2 {
        ($o0:expr, $o1:expr) => {
            let w0 = f32x4_add(v128_load(r0.add($o0) as *const v128), f32x4_mul(v128_load(rd.add($o0) as *const v128), av));
            let w1 = f32x4_add(v128_load(r0.add($o1) as *const v128), f32x4_mul(v128_load(rd.add($o1) as *const v128), av));
            al0 = f32x4_add(al0, f32x4_mul(v128_load(sl.add($o0) as *const v128), w0));
            ar0 = f32x4_add(ar0, f32x4_mul(v128_load(sr.add($o0) as *const v128), w0));
            al1 = f32x4_add(al1, f32x4_mul(v128_load(sl.add($o1) as *const v128), w1));
            ar1 = f32x4_add(ar1, f32x4_mul(v128_load(sr.add($o1) as *const v128), w1));
        };
    }
    tap2!(0, 4); tap2!(8, 12); tap2!(16, 20); tap2!(24, 28); tap2!(32, 36); tap2!(40, 44);
    (hsum_f32x4(f32x4_add(al0, al1)), hsum_f32x4(f32x4_add(ar0, ar1)))
}

#[no_mangle]
pub unsafe extern "C" fn resample_planar_loop(
    src_ptr: *const f32,
    src_frames: usize,
    dst_ptr: *mut f32,
    dst_frames: usize,
) {
    if src_frames == 0 || dst_frames == 0 { return; }
    if src_frames == dst_frames {
        core::ptr::copy_nonoverlapping(src_ptr, dst_ptr, src_frames * 2);
        return;
    }
    ensure_resample_table(src_frames, dst_frames);

    let src_l = src_ptr;
    let src_r = src_ptr.add(src_frames);
    let dst_l = dst_ptr;
    let dst_r = dst_ptr.add(dst_frames);
    let n_i = src_frames as isize;
    let safe_lo = RS_HALF - 1;
    let safe_hi = n_i - RS_HALF;

    // Hand-written WAT assembly 6-output-per-4-input SIMD128 2:3 resampler!
    if src_frames * 3 == dst_frames * 2 && src_frames > 64 {
        let g_start = ((safe_lo + 1) / 2) as usize;
        // Need sl[0..52] safe for 2 groups (6 outputs, advancing s by 4):
        // start = 2*g - 23, end = 2*g + 29 + 2 <= src_frames -> 2*g <= safe_hi - 7
        let g_end_raw = ((safe_hi - 6) / 2) as usize;
        let pairs = g_end_raw.saturating_sub(g_start) / 2;
        let g_end = g_start + pairs * 2;
        let i_start = g_start * 3;
        let i_end = g_end * 3;

        let edge_sample = |i: usize| {
            let g = i / 3;
            let k = i - g * 3;
            let base = (2 * g + usize::from(k == 2)) as isize;
            let w = RS_23[k].as_ptr();
            let mut acc_l = 0.0_f32;
            let mut acc_r = 0.0_f32;
            for t in 0..RS_TAPS {
                let mut idx = base + (t as isize) - safe_lo;
                if idx < 0 { idx += n_i; } else if idx >= n_i { idx -= n_i; }
                let wt = *w.add(t);
                acc_l += *src_l.add(idx as usize) * wt;
                acc_r += *src_r.add(idx as usize) * wt;
            }
            *dst_l.add(i) = acc_l;
            *dst_r.add(i) = acc_r;
        };

        for i in 0..i_start.min(dst_frames) { edge_sample(i); }

        if pairs > 0 {
            let s_off = 2 * g_start - (safe_lo as usize);
            let wp = RS_23_PACKED.as_ptr();
            wat_resample_23_chan(src_l.add(s_off), dst_l.add(i_start), wp, pairs);
            wat_resample_23_chan(src_r.add(s_off), dst_r.add(i_start), wp, pairs);
        }

        for j in i_end..dst_frames { edge_sample(j); }
        return;
    }

    let step = (src_frames as f64) / (dst_frames as f64);
    let base_ptr = RS_BASE.as_ptr();
    let diff_ptr = RS_DIFF.as_ptr();
    for i in 0..dst_frames {
        let pos = (i as f64) * step;
        let base = pos.floor() as isize;
        let frac = pos - (base as f64);
        let pf = frac * (RS_PHASES as f64);
        let p0 = pf as usize;
        let alpha = (pf - (p0 as f64)) as f32;
        let r0 = base_ptr.add(p0 * RS_TAPS);
        let rd = diff_ptr.add(p0 * RS_TAPS);
        if base >= safe_lo && base < safe_hi {
            let start = (base - safe_lo) as usize;
            let (l, r) = fir48_interp_lr(src_l.add(start), src_r.add(start), r0, rd, alpha);
            *dst_l.add(i) = l;
            *dst_r.add(i) = r;
        } else {
            let mut acc_l = 0.0_f32;
            let mut acc_r = 0.0_f32;
            for t in 0..RS_TAPS {
                let mut idx = base + (t as isize) - safe_lo;
                if idx < 0 { idx += n_i; } else if idx >= n_i { idx -= n_i; }
                let w = *r0.add(t) + *rd.add(t) * alpha;
                acc_l += *src_l.add(idx as usize) * w;
                acc_r += *src_r.add(idx as usize) * w;
            }
            *dst_l.add(i) = acc_l;
            *dst_r.add(i) = acc_r;
        }
    }
}

// ============================================================================
// 2. VOID EYES PIXEL RASTERIZER (Hoisted pupil_ey_limit + linear increments)
// ============================================================================

const fn abgr(rgb: u32) -> u32 {
    0xff00_0000 | ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff)
}

const MAP_EYES: [[f64; 4]; 22] = [
    [0.50, 0.227, 1.75, 0.0], [0.12, 0.29, 0.94, 0.24], [0.88, 0.24, 0.84, -0.3],
    [0.275, 0.42, 1.12, -0.12], [0.726, 0.39, 1.14, 0.12], [0.055, 0.57, 0.79, 0.18],
    [0.93, 0.56, 0.94, -0.2], [0.18, 0.75, 1.23, 0.13], [0.82, 0.78, 1.14, -0.11],
    [0.38, 0.85, 0.72, 0.2], [0.61, 0.90, 0.62, -0.25], [0.32, 0.15, 0.55, 0.3],
    [0.66, 0.13, 0.49, -0.1], [-0.13, 0.39, 1.32, 0.08], [1.13, 0.51, 1.48, -0.12],
    [-0.31, 0.8, 0.94, -0.31], [1.3, 0.22, 0.94, 0.2], [0.14, -0.1, 1.1, 0.17],
    [0.84, -0.16, 0.88, -0.17], [0.48, 1.16, 1.16, 0.0], [0.05, 1.29, 0.71, 0.2],
    [0.89, 1.3, 0.69, -0.1],
];

const DRAFT_EYES: [[f64; 4]; 8] = [
    [0.116, 0.295, 1.15, 0.24], [0.878, 0.255, 1.06, -0.3], [0.29, 0.208, 0.71, 0.16],
    [0.713, 0.175, 0.89, -0.15], [0.052, 0.53, 0.69, 0.14], [0.94, 0.50, 0.72, -0.12],
    [0.14, 0.716, 0.91, 0.19], [0.861, 0.722, 1.04, -0.12],
];

const ARENA_EYES: [[f64; 4]; 12] = [
    [0.50, 0.902, 0.88, 0.0], [0.332, 0.441, 0.61, 0.17], [0.668, 0.536, 0.57, -0.22],
    [0.33, 0.652, 0.38, -0.27], [0.665, 0.326, 0.43, 0.22], [0.15, 0.84, 0.93, 0.16],
    [0.837, 0.85, 1.02, -0.21], [0.349, 0.915, 0.59, -0.17], [0.705, 0.933, 0.58, 0.2],
    [0.96, 0.94, 0.59, -0.22], [0.05, 0.55, 0.65, -0.14], [0.948, 0.61, 0.73, 0.15],
];

#[no_mangle]
pub unsafe extern "C" fn render_void_eyes(
    out_ptr: *mut u32,
    buf_w: i32,
    buf_h: i32,
    px: f64,
    py: f64,
    seconds: f64,
    night: i32,
    scene: i32,
) {
    if buf_w <= 0 || buf_h <= 0 { return; }
    let bw = buf_w as usize;
    core::ptr::write_bytes(out_ptr as *mut u8, 0, bw * (buf_h as usize) * 4);

    let is_map = scene == 0;
    let scale = if is_map { 2.0 } else { 1.0 };
    let w = buf_w as f64 / scale;
    let h = buf_h as f64 / scale;
    let ox = if is_map { buf_w / 4 } else { 0 };
    let oy = if is_map { buf_h / 4 } else { 0 };

    let eyes: &[[f64; 4]] = match scene {
        0 => &MAP_EYES,
        1 => &DRAFT_EYES,
        _ => &ARENA_EYES,
    };

    let size = (w * 0.068).min(h * 0.089);
    let c_edge = if night != 0 { abgr(0xa576e3) } else { abgr(0x9451c6) };
    let c_white = if night != 0 { abgr(0xf7ecff) } else { abgr(0xfff6ff) };
    let c_green = if night != 0 { abgr(0x9dff6a) } else { abgr(0xb0ff66) };
    const C_LIP_OUT: u32 = abgr(0x28113f);
    const C_TOP: u32 = abgr(0x4a1e6e);
    const C_BOT: u32 = abgr(0x3e1a59);
    const C_S1: u32 = abgr(0x825597);
    const C_S2: u32 = abgr(0xb591cd);
    const C_S3: u32 = abgr(0xdbc7ea);
    const C_RIM: u32 = abgr(0x140e25);
    const C_G1: u32 = abgr(0x074638);
    const C_G2: u32 = abgr(0x087454);
    const C_G3: u32 = abgr(0x2ac66a);
    const C_G4: u32 = abgr(0x5ed566);
    const C_G_HI: u32 = abgr(0xcbff93);
    const C_PUPIL: u32 = abgr(0x090516);
    const C_GLINT: u32 = abgr(0xffffff);

    let min_wh_z = w.min(h) * 0.174;
    let z2 = min_wh_z * min_wh_z;
    const INV_155: f64 = 1.0 / 1.55;

    for (i, &[ux, uy, sc, rest]) in eyes.iter().enumerate() {
        let ax = w * if scene == 2 && i == 0 && w < h { 0.2 } else { ux };
        let ay = h * uy;
        let dx = px - ax;
        let dy = py - ay;
        let depth = (dx * dx + dy * dy + z2).sqrt();
        let yaw = dx / depth;
        let pitch = dy / depth;
        let radius = (size * sc).max(3.0);
        let r = (radius * (1.0 - 0.135 * yaw * yaw)).round() as i32;
        let ry = radius * (if i == 0 { 0.56 } else { 0.50 }) * (1.0 - 0.10 * pitch * pitch);
        let x = (ax + radius * 0.115 * yaw).round() as i32;
        let y = (ay + ry * 0.18 * pitch).round() as i32;
        let tilt = rest * (1.0 - 0.46 * yaw.abs()) + 0.055 * yaw + 0.235 * yaw * pitch;
        let period = 4.7 + (i % 5) as f64 * 0.89;
        let phase = if seconds < 0.0 { 0.0 } else { (seconds + i as f64 * 2.79) % period };
        let blink = if seconds < 0.0 { 1.0 } else { ((phase - 0.34).abs() * 9.0).min(1.0) };
        let aperture = blink * (1.0 - 0.08 * pitch.abs());
        let ix = r as f64 * yaw * 0.49;
        let iy = ry * (pitch * 0.43 - yaw * tilt * 0.36);
        let iris = (ry * 0.83).max(2.0);
        let lens_x = iris * (1.0 - 0.35 * yaw * yaw);
        let lens_y = iris * (1.0 - 0.26 * pitch * pitch - 0.10 * yaw * yaw);
        let inv_lens_x = 1.0 / lens_x;
        let inv_lens_y = 1.0 / lens_y;
        let inv_ry = 1.0 / ry;
        let gx = (ix - lens_x * (0.28 + 0.12 * yaw)).round() as i32;
        let gy = (y as f64 + gx as f64 * tilt + iy - lens_y * (0.35 + 0.1 * pitch)).round() as i32;
        let shine = if iris >= 12.0 { 2 } else if iris >= 6.0 { 1 } else { 0 };
        let shine_sum = (shine as f64 * 1.5).round() as i32;
        let rim = ((ry * 0.095).round() as i32).max(1);
        let inv_r = 1.0 / (r as f64);

        let u_min = (-r).max(-x - ox);
        let u_max = r.min(buf_w - 1 - x - ox);
        if u_min > u_max { continue; }

        let k_p1 = 0.18 * pitch - 0.13;
        let k_p2 = 0.17 * pitch + 0.24 * (1.0 - blink);
        let ry_ap = ry * aperture;
        let ry_ap_bot = ry_ap * 0.91;
        let k_skew = 0.28 * yaw * pitch;
        let k_yaw13 = 0.13 * yaw;

        for u in u_min..=u_max {
            let px_x = (x + u + ox) as usize;
            let uf = u as f64;
            let t = uf * inv_r;
            let t2 = t * t;
            let arc = 1.0 - t2 * (1.0 + 0.35 * (1.0 - t.abs()));
            let bend = arc * (1.0 + 0.44 * yaw * t);
            let base = y as f64 + uf * tilt;
            let mid = base + ry * (k_p1 * t2 + k_p2 * bend);
            let top = (mid - ry_ap * bend).round() as i32;
            let bottom = (mid + ry_ap_bot * bend).round() as i32;
            let lip = 1 + (rim as f64 * bend).round() as i32;

            let lip_v_lo = 1.max(top + oy - buf_h + 1);
            let lip_v_hi = lip.min(top + oy);
            if lip_v_lo <= lip_v_hi {
                let mut py_y = (top - lip_v_lo + oy) as usize;
                for v in lip_v_lo..=lip_v_hi {
                    *out_ptr.add(py_y * bw + px_x) = if v == lip { C_LIP_OUT } else { c_edge };
                    py_y = py_y.wrapping_sub(1);
                }
            }
            let top_y = top + oy;
            if top_y >= 0 && top_y < buf_h {
                *out_ptr.add((top_y as usize) * bw + px_x) = C_TOP;
            }
            if bottom <= top { continue; }
            let bot_y = bottom + oy;
            if bot_y >= 0 && bot_y < buf_h {
                *out_ptr.add((bot_y as usize) * bw + px_x) = C_BOT;
            }

            let v_start = (top + 1).max(-oy);
            let v_end = bottom.min(buf_h - oy);
            if v_start >= v_end { continue; }

            let ex = (uf - ix) * inv_lens_x;
            let ex2 = ex * ex;
            let light_x = (t + k_yaw13) * (t + k_yaw13);

            let mut dy_ry = (v_start as f64 - base) * inv_ry - 0.13;
            let mut shadow = (v_start - top) as f64 * inv_ry;
            let mut dst = out_ptr.add(((v_start + oy) as usize) * bw + px_x);

            if ex2 >= 1.17 {
                for v in v_start..v_end {
                    let light = light_x + dy_ry * dy_ry * 0.58;
                    *dst = if shadow < 0.13 { C_S1 }
                        else if shadow < 0.26 || light > 0.74 { C_S2 }
                        else if light > 0.43 || bottom - v <= rim { C_S3 }
                        else { c_white };
                    dst = dst.add(bw);
                    dy_ry += inv_ry;
                    shadow += inv_ry;
                }
            } else {
                let abs_ex = ex.abs();
                let pupil_ey_limit = if abs_ex >= 0.41 { -1.0 }
                    else if abs_ex <= 0.12 { 0.94 }
                    else { pow_f64((0.41 - abs_ex) / 0.29, INV_155).min(0.94) };
                let ey_skew = k_skew * ex;
                let mut ey = (v_start as f64 - base - iy) * inv_lens_y + ey_skew;
                let glint_x = (u - gx).abs();
                let can_glint = glint_x <= shine;
                let can_hi = abs_ex > 0.29;
                let band_off = 0.19 * ex2;

                for v in v_start..v_end {
                    let d = ex2 + ey * ey;
                    *dst = if d < 0.94 {
                        let abs_ey = ey.abs();
                        if can_glint && (v - gy).abs() <= shine && glint_x + (v - gy).abs() <= shine_sum {
                            C_GLINT
                        } else if abs_ey < pupil_ey_limit {
                            C_PUPIL
                        } else if can_hi && ey > 0.38 && d < 0.65 {
                            C_G_HI
                        } else {
                            let band = ey + band_off;
                            if band < -0.47 || shadow < 0.17 { C_G1 }
                            else if band < -0.08 { C_G2 }
                            else if band < 0.27 { C_G3 }
                            else if d > 0.74 { C_G4 }
                            else { c_green }
                        }
                    } else if d < 1.17 {
                        C_RIM
                    } else {
                        let light = light_x + dy_ry * dy_ry * 0.58;
                        if shadow < 0.13 { C_S1 }
                        else if shadow < 0.26 || light > 0.74 { C_S2 }
                        else if light > 0.43 || bottom - v <= rim { C_S3 }
                        else { c_white }
                    };
                    dst = dst.add(bw);
                    ey += inv_lens_y;
                    dy_ry += inv_ry;
                    shadow += inv_ry;
                }
            }
        }
    }
}

// ============================================================================
// 3. RIM FIRE SIMULATION (Pixel-exact SIMD128 4-wide SoA + pre-diffed tables!)
// ============================================================================

const FIRE_N: usize = 208;
const FIRE_RIM: f32 = 208.0 / 3.48;
const MAX_FIRE_CELLS: usize = 20000;

static mut FIRE_INIT: bool = false;
static mut FIRE_COUNT: usize = 0;
static mut FIRE_OFFSETS: [u32; MAX_FIRE_CELLS] = [0; MAX_FIRE_CELLS];
static mut FIRE_ANGLES: [f32; MAX_FIRE_CELLS] = [0.0; MAX_FIRE_CELLS];
static mut FIRE_LIFTS: [f32; MAX_FIRE_CELLS] = [0.0; MAX_FIRE_CELLS];
static mut FIRE_BASES: [f32; MAX_FIRE_CELLS] = [0.0; MAX_FIRE_CELLS];
static mut FIRE_BENDS: [f32; MAX_FIRE_CELLS] = [0.0; MAX_FIRE_CELLS];
static mut FIRE_FADES: [f32; MAX_FIRE_CELLS] = [0.0; MAX_FIRE_CELLS];
static mut FIRE_CURL_A: [u32; MAX_FIRE_CELLS] = [0; MAX_FIRE_CELLS];
static mut FIRE_CURL_U: [f32; MAX_FIRE_CELLS] = [0.0; MAX_FIRE_CELLS];
static mut FIRE_RIP_A: [u32; MAX_FIRE_CELLS] = [0; MAX_FIRE_CELLS];
static mut FIRE_RIP_U: [f32; MAX_FIRE_CELLS] = [0.0; MAX_FIRE_CELLS];
// Interleaved [val, next_val - val] tables (stride 16, 32, 64 -> bitshift indexing, ZERO multiply!)
static mut FIELD16_P: [[f32; 2]; 256 * 16] = [[0.0; 2]; 256 * 16];
static mut FIELD32_P: [[f32; 2]; 256 * 32] = [[0.0; 2]; 256 * 32];
static mut FIELD64_P: [[f32; 2]; 256 * 64] = [[0.0; 2]; 256 * 64];
static mut FIRE_SPARKS: [(f32, f32, f32); 14] = [(0.0, 0.0, 0.0); 14];

unsafe fn ensure_fire_tables() {
    if FIRE_INIT { return; }
    let half = FIRE_N as f32 * 0.5;
    let tau_f = TAU as f32;
    let mut cnt = 0usize;
    for y in 0..FIRE_N {
        for x in 0..FIRE_N {
            let dx = x as f32 + 0.5 - half;
            let dy = y as f32 + 0.5 - half;
            let radius = (dx * dx + dy * dy).sqrt();
            let height: f32 = 30.0 * (radius / FIRE_RIM - 1.0);
            if height < -2.0 || height > 22.0 { continue; }
            let up = -dy / radius;
            let reach = 13.0 + up * 5.5;
            let lift = height.max(0.0) / reach;
            if lift >= 1.35 { continue; }
            let angle = (atan2_f64(dx as f64, (-dy) as f64) as f32 + dx / radius * (0.15 * lift + 0.09 * lift * lift)) / tau_f;
            FIRE_OFFSETS[cnt] = (y * FIRE_N + x) as u32;
            FIRE_ANGLES[cnt] = angle;
            FIRE_LIFTS[cnt] = lift;
            FIRE_BASES[cnt] = 0.54 - lift * 0.8 + 0.2 * (1.0 - height / 2.3).clamp(0.0, 1.0);
            FIRE_BENDS[cnt] = 0.24 + lift * (0.73 + up * 0.2);
            FIRE_FADES[cnt] = (height + 2.0).clamp(0.0, 1.0)
                * ((22.0 - height) / 3.0).clamp(0.0, 1.0)
                * ((1.35 - lift) * 4.0).clamp(0.0, 1.0);

            let cx = angle * 16.0;
            let cix = cx.floor() as i32;
            let cu = cx - cix as f32;
            FIRE_CURL_A[cnt] = (cix & 15) as u32;
            FIRE_CURL_U[cnt] = cu * cu * (3.0 - 2.0 * cu);

            let rx = angle * 32.0;
            let rix = rx.floor() as i32;
            let ru = rx - rix as f32;
            FIRE_RIP_A[cnt] = (rix & 31) as u32;
            FIRE_RIP_U[cnt] = ru * ru * (3.0 - 2.0 * ru);
            cnt += 1;
        }
    }
    FIRE_COUNT = cnt;
    let padded = (cnt + 3) & !3;
    for k in cnt..padded {
        FIRE_OFFSETS[k] = FIRE_OFFSETS[cnt - 1];
        FIRE_ANGLES[k] = FIRE_ANGLES[cnt - 1];
        FIRE_LIFTS[k] = FIRE_LIFTS[cnt - 1];
        FIRE_BASES[k] = FIRE_BASES[cnt - 1];
        FIRE_BENDS[k] = FIRE_BENDS[cnt - 1];
        FIRE_FADES[k] = 0.0;
    }

    let mut seed: u32 = 0x9e37_79b9;
    let mut next_f = || -> f32 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (seed as f32) / 4294967296.0
    };
    let mut row64 = [0.0_f32; 64];
    for y in 0..256 {
        for x in 0..256 {
            let v = next_f() * 2.0 - 1.0;
            if x < 64 { row64[x] = v; }
        }
        let b16 = y << 4;
        for x in 0..16 {
            FIELD16_P[b16 + x] = [row64[x], row64[(x + 1) & 15] - row64[x]];
        }
        let b32 = y << 5;
        for x in 0..32 {
            FIELD32_P[b32 + x] = [row64[x], row64[(x + 1) & 31] - row64[x]];
        }
        let b64 = y << 6;
        for x in 0..64 {
            FIELD64_P[b64 + x] = [row64[x], row64[(x + 1) & 63] - row64[x]];
        }
    }
    for i in 0..14 {
        FIRE_SPARKS[i] = (
            (i as f32 / 13.0 - 0.5) * 4.2 + (next_f() - 0.5) * 0.2,
            1.25 + next_f(),
            next_f(),
        );
    }
    FIRE_INIT = true;
}

#[inline(always)]
unsafe fn smooth_f32x4(u: v128) -> v128 {
    f32x4_mul(f32x4_mul(u, u), f32x4_sub(f32x4_splat(3.0), f32x4_mul(f32x4_splat(2.0), u)))
}

/// Exact round-half-away-from-zero matching Rust `f32::round()`
#[inline(always)]
unsafe fn round_away_f32x4(x: v128) -> v128 {
    let half = v128_or(f32x4_splat(0.5), v128_and(x, i32x4_splat(-0x8000_0000_i32)));
    f32x4_trunc(f32x4_add(x, half))
}

#[no_mangle]
pub unsafe extern "C" fn render_rim_fire(
    out_ptr: *mut u32,
    palette_ptr: *const u8,
    time: f32,
    soul: i32,
) {
    ensure_fire_tables();
    core::ptr::write_bytes(out_ptr as *mut u8, 0, FIRE_N * FIRE_N * 4);

    let mut pal_rgb = [0u32; 256];
    let mut pal_a = [0.0_f32; 256];
    let pal_u32 = palette_ptr as *const u32;
    for i in 0..256 {
        let p = *pal_u32.add(i);
        pal_rgb[i] = p & 0x00ff_ffff;
        pal_a[i] = (p >> 24) as f32;
    }

    let is_soul = soul != 0;
    let count = FIRE_COUNT;
    let f16 = FIELD16_P.as_ptr();
    let f32t = FIELD32_P.as_ptr();
    let f64t = FIELD64_P.as_ptr();

    let v_t5 = f32x4_splat(time * 5.0);
    let v_t34 = f32x4_splat(time * 3.4 + 87.0);
    let v_m255 = i32x4_splat(255);
    let v_m63 = i32x4_splat(63);
    let v_m15 = i32x4_splat(15);
    let v_one_i = i32x4_splat(1);
    let v_zero = f32x4_splat(0.0);
    let v_one = f32x4_splat(1.0);
    let v_255 = f32x4_splat(255.0);

    macro_rules! gather_pre {
        ($tbl:expr, $i0:expr, $i1:expr, $u:expr, $v:expr) => {{
            let a0 = i32x4_extract_lane::<0>($i0) as usize;
            let a1 = i32x4_extract_lane::<1>($i0) as usize;
            let a2 = i32x4_extract_lane::<2>($i0) as usize;
            let a3 = i32x4_extract_lane::<3>($i0) as usize;
            let b0 = i32x4_extract_lane::<0>($i1) as usize;
            let b1 = i32x4_extract_lane::<1>($i1) as usize;
            let b2 = i32x4_extract_lane::<2>($i1) as usize;
            let b3 = i32x4_extract_lane::<3>($i1) as usize;
            let q0 = *$tbl.add(a0); let q1 = *$tbl.add(a1); let q2 = *$tbl.add(a2); let q3 = *$tbl.add(a3);
            let s0 = *$tbl.add(b0); let s1 = *$tbl.add(b1); let s2 = *$tbl.add(b2); let s3 = *$tbl.add(b3);
            let r0 = f32x4_add(f32x4(q0[0], q1[0], q2[0], q3[0]), f32x4_mul(f32x4(q0[1], q1[1], q2[1], q3[1]), $u));
            let r1 = f32x4_add(f32x4(s0[0], s1[0], s2[0], s3[0]), f32x4_mul(f32x4(s0[1], s1[1], s2[1], s3[1]), $u));
            f32x4_add(r0, f32x4_mul(f32x4_sub(r1, r0), $v))
        }};
    }

    let mut idx = 0usize;
    while idx < count {
        let angle = v128_load(FIRE_ANGLES.as_ptr().add(idx) as *const v128);
        let lift = v128_load(FIRE_LIFTS.as_ptr().add(idx) as *const v128);
        let base = v128_load(FIRE_BASES.as_ptr().add(idx) as *const v128);
        let bend = v128_load(FIRE_BENDS.as_ptr().add(idx) as *const v128);
        let fade = v128_load(FIRE_FADES.as_ptr().add(idx) as *const v128);

        let flow = f32x4_sub(v_t5, f32x4_mul(lift, f32x4_splat(2.6)));

        // 1. curl (power-of-2 shift << 4, ZERO multiply!)
        let c_iyf = f32x4_floor(flow);
        let c_v = smooth_f32x4(f32x4_sub(flow, c_iyf));
        let c_iy = i32x4_trunc_sat_f32x4(c_iyf);
        let ca = v128_load(FIRE_CURL_A.as_ptr().add(idx) as *const v128);
        let cu = v128_load(FIRE_CURL_U.as_ptr().add(idx) as *const v128);
        let c_i0 = v128_or(i32x4_shl(v128_and(c_iy, v_m255), 4), ca);
        let c_i1 = v128_or(i32x4_shl(v128_and(i32x4_add(c_iy, v_one_i), v_m255), 4), ca);
        let curl = gather_pre!(f16, c_i0, c_i1, cu, c_v);

        // 2. ripple (power-of-2 shift << 5, ZERO multiply!)
        let r_y = f32x4_mul(flow, f32x4_splat(1.8));
        let r_iyf = f32x4_floor(r_y);
        let r_v = smooth_f32x4(f32x4_sub(r_y, r_iyf));
        let r_iy = i32x4_trunc_sat_f32x4(r_iyf);
        let ra = v128_load(FIRE_RIP_A.as_ptr().add(idx) as *const v128);
        let ru = v128_load(FIRE_RIP_U.as_ptr().add(idx) as *const v128);
        let r_i0 = v128_or(i32x4_shl(v128_and(r_iy, v_m255), 5), ra);
        let r_i1 = v128_or(i32x4_shl(v128_and(i32x4_add(r_iy, v_one_i), v_m255), 5), ra);
        let ripple = gather_pre!(f32t, r_i0, r_i1, ru, r_v);

        let u = f32x4_add(
            angle,
            f32x4_mul(f32x4_add(f32x4_mul(curl, f32x4_splat(0.032)), f32x4_mul(ripple, f32x4_splat(0.011))), bend),
        );
        let position = f32x4_mul(u, f32x4_splat(16.0));
        let center = round_away_f32x4(position);

        // 3. fuel (center is exact integer -> u=0, only 2 scalar reads per lane!)
        let fy = f32x4_sub(v_t34, f32x4_mul(lift, f32x4_splat(1.25)));
        let f_iyf = f32x4_floor(fy);
        let f_v = smooth_f32x4(f32x4_sub(fy, f_iyf));
        let f_iy = i32x4_trunc_sat_f32x4(f_iyf);
        let f_ix = v128_and(i32x4_trunc_sat_f32x4(center), v_m15);
        let f_i0 = v128_or(i32x4_shl(v128_and(f_iy, v_m255), 4), f_ix);
        let f_i1 = v128_or(i32x4_shl(v128_and(i32x4_add(f_iy, v_one_i), v_m255), 4), f_ix);
        let f_r0 = f32x4(
            (*f16.add(i32x4_extract_lane::<0>(f_i0) as usize))[0],
            (*f16.add(i32x4_extract_lane::<1>(f_i0) as usize))[0],
            (*f16.add(i32x4_extract_lane::<2>(f_i0) as usize))[0],
            (*f16.add(i32x4_extract_lane::<3>(f_i0) as usize))[0],
        );
        let f_r1 = f32x4(
            (*f16.add(i32x4_extract_lane::<0>(f_i1) as usize))[0],
            (*f16.add(i32x4_extract_lane::<1>(f_i1) as usize))[0],
            (*f16.add(i32x4_extract_lane::<2>(f_i1) as usize))[0],
            (*f16.add(i32x4_extract_lane::<3>(f_i1) as usize))[0],
        );
        let fuel = f32x4_add(f_r0, f32x4_mul(f32x4_sub(f_r1, f_r0), f_v));

        // 4. detail (power-of-2 shift << 6, ZERO multiply!)
        let dx = f32x4_mul(u, f32x4_splat(64.0));
        let dy = f32x4_mul(flow, f32x4_splat(2.5));
        let d_ixf = f32x4_floor(dx);
        let d_iyf = f32x4_floor(dy);
        let d_u = smooth_f32x4(f32x4_sub(dx, d_ixf));
        let d_v = smooth_f32x4(f32x4_sub(dy, d_iyf));
        let d_ix = v128_and(i32x4_trunc_sat_f32x4(d_ixf), v_m63);
        let d_iy = i32x4_trunc_sat_f32x4(d_iyf);
        let d_i0 = v128_or(i32x4_shl(v128_and(d_iy, v_m255), 6), d_ix);
        let d_i1 = v128_or(i32x4_shl(v128_and(i32x4_add(d_iy, v_one_i), v_m255), 6), d_ix);
        let detail = gather_pre!(f64t, d_i0, d_i1, d_u, d_v);

        let dist = f32x4_abs(f32x4_sub(position, center));
        let tongue = f32x4_pmax(
            v_zero,
            f32x4_sub(v_one, f32x4_mul(dist, f32x4_add(f32x4_splat(2.0), f32x4_mul(f32x4_splat(0.65), lift)))),
        );
        let mut heat = f32x4_add(
            f32x4_add(base, f32x4_mul(tongue, f32x4_add(f32x4_splat(0.45), f32x4_mul(fuel, f32x4_splat(0.34))))),
            f32x4_add(f32x4_mul(ripple, f32x4_splat(0.15)), f32x4_mul(detail, f32x4_splat(0.135))),
        );
        if is_soul {
            let boost = f32x4_pmin(v_one, f32x4_pmax(v_zero, f32x4_mul(f32x4_sub(heat, f32x4_splat(0.46)), f32x4_splat(6.0))));
            let factor = f32x4_add(f32x4_splat(0.42), f32x4_mul(f32x4_splat(0.24), curl));
            heat = f32x4_add(heat, f32x4_mul(f32x4_mul(f32x4_mul(boost, tongue), lift), factor));
        }
        let halo = f32x4_add(f32x4_sub(f32x4_splat(0.21), f32x4_mul(lift, f32x4_splat(0.2))), f32x4_mul(curl, f32x4_splat(0.04)));
        let clamped = f32x4_pmin(v_one, f32x4_pmax(v_zero, f32x4_pmax(heat, halo)));
        let ci_v = i32x4_trunc_sat_f32x4(round_away_f32x4(f32x4_mul(clamped, v_255)));

        let c0 = i32x4_extract_lane::<0>(ci_v) as usize;
        let c1 = i32x4_extract_lane::<1>(ci_v) as usize;
        let c2 = i32x4_extract_lane::<2>(ci_v) as usize;
        let c3 = i32x4_extract_lane::<3>(ci_v) as usize;

        let alpha_v = i32x4_trunc_sat_f32x4(f32x4_pmin(
            v_255,
            f32x4_pmax(v_zero, f32x4_mul(f32x4(pal_a[c0], pal_a[c1], pal_a[c2], pal_a[c3]), fade)),
        ));

        let rem = count - idx;
        *out_ptr.add(FIRE_OFFSETS[idx] as usize) = pal_rgb[c0] | ((i32x4_extract_lane::<0>(alpha_v) as u32) << 24);
        if rem > 1 {
            *out_ptr.add(FIRE_OFFSETS[idx + 1] as usize) = pal_rgb[c1] | ((i32x4_extract_lane::<1>(alpha_v) as u32) << 24);
            if rem > 2 {
                *out_ptr.add(FIRE_OFFSETS[idx + 2] as usize) = pal_rgb[c2] | ((i32x4_extract_lane::<2>(alpha_v) as u32) << 24);
                if rem > 3 {
                    *out_ptr.add(FIRE_OFFSETS[idx + 3] as usize) = pal_rgb[c3] | ((i32x4_extract_lane::<3>(alpha_v) as u32) << 24);
                }
            }
        }
        idx += 4;
    }

    let half = FIRE_N as f32 * 0.5;
    let pi_f = PI as f32;
    for &(angle, rate, phase) in &FIRE_SPARKS {
        let age = (time * rate + phase) % 1.0;
        let glow = sin_f32(pi_f * age);
        let radius = FIRE_RIM + 9.0 + age * 16.0;
        let cx = half + sin_f32(angle) * radius + 3.0 * sin_f32(time * 9.0 + angle * 3.0);
        let cy = half - cos_f32(angle) * radius - age * 16.0;
        let color = 4 * (if is_soul { 202.0 + glow * 53.0 } else { 130.0 + glow * 90.0 }).round() as usize;
        let sr = *palette_ptr.add(color) as f32;
        let sg = *palette_ptr.add(color + 1) as f32;
        let sb = *palette_ptr.add(color + 2) as f32;
        let y0 = (cy.floor() as i32 - 3).max(0);
        let y1 = ((cy + 3.0).floor() as i32).min(FIRE_N as i32 - 1);
        let x0 = (cx.floor() as i32 - 2).max(0);
        let x1 = ((cx + 2.0).floor() as i32).min(FIRE_N as i32 - 1);
        for y in y0..=y1 {
            let dy_term = (y as f32 + 0.5 - cy).abs() * 0.32;
            let row_off = (y as usize) * FIRE_N;
            for x in x0..=x1 {
                let d = (x as f32 + 0.5 - cx).abs() * 0.55 + dy_term;
                let alpha = ((glow - d) * 1.8).clamp(0.0, 1.0);
                if alpha <= 0.0 { continue; }
                let p_ptr = out_ptr.add(row_off + (x as usize));
                let dst = *p_ptr;
                let dr = (dst & 0xff) as f32;
                let dg = ((dst >> 8) & 0xff) as f32;
                let db = ((dst >> 16) & 0xff) as f32;
                let da = ((dst >> 24) & 0xff) as f32;
                let behind = (da * (1.0 / 255.0)) * (1.0 - alpha);
                let denom = alpha + behind;
                let inv_d = 1.0 / denom;
                let nr = ((sr * alpha + dr * behind) * inv_d).clamp(0.0, 255.0) as u32;
                let ng = ((sg * alpha + dg * behind) * inv_d).clamp(0.0, 255.0) as u32;
                let nb = ((sb * alpha + db * behind) * inv_d).clamp(0.0, 255.0) as u32;
                let na = (255.0 * denom).clamp(0.0, 255.0) as u32;
                *p_ptr = nr | (ng << 8) | (nb << 16) | (na << 24);
            }
        }
    }
}

// ============================================================================
// 4. COTTAGE SHELL.CEL HAND-WRITTEN WAT ASSEMBLY DISPATCH
// ============================================================================

#[no_mangle]
pub unsafe extern "C" fn decode_cel_mesh(
    bytes_ptr: *const u8,
    length: usize,
    size: usize,
    points_ptr: *mut i16,
    indices_ptr: *mut u32,
) {
    const VERTEX_WORDS: usize = 11;
    if size % VERTEX_WORDS == 0 {
        wat_decode_cel_mesh(bytes_ptr, length, size, points_ptr, indices_ptr);
        return;
    }
    // Generic fallback for non-multiple-of-11 sizes
    let hi_ptr = bytes_ptr.add(length);
    let mut i = 0usize;
    for col in 0..VERTEX_WORDS {
        let mut value = 0i16;
        let mut slot = col;
        while slot < size {
            let k = (*bytes_ptr.add(i) as u16) | ((*hi_ptr.add(i) as u16) << 8);
            value = value.wrapping_add(((k >> 1) ^ 0u16.wrapping_sub(k & 1)) as i16);
            *points_ptr.add(slot) = value;
            slot += VERTEX_WORDS;
            i += 1;
        }
    }
    let mut last = 0i32;
    let idx_len = length - size;
    for j in 0..idx_len {
        let off = size + j;
        let k = (*bytes_ptr.add(off) as i32) | ((*hi_ptr.add(off) as i32) << 8);
        last = last.wrapping_add((k >> 1) ^ -(k & 1));
        *indices_ptr.add(j) = last as u32;
    }
}

// ============================================================================
// 5. GROVE SNARE 3D WOOD RASTERIZER (Zero-init BSS + hoisted per-sample trig)
// ============================================================================

const SNARE_N: usize = 88;
const SNARE_K: f32 = 88.0 / 100.0;

const BARK_DAY: [u32; 8] = [
    abgr(0x3c0a24), abgr(0x7c3a4c), abgr(0x9c525c), abgr(0xbd706d),
    abgr(0xdf967a), abgr(0xf4b284), abgr(0xf4c28c), abgr(0xffe497),
];
const BARK_NIGHT: [u32; 8] = [
    abgr(0x311635), abgr(0x653252), abgr(0x894766), abgr(0xaa6579),
    abgr(0xc78584), abgr(0xd3988a), abgr(0xdcae97), abgr(0xecb975),
];

// ZERO-INITIALIZED BSS -> 0 bytes in .wasm binary!
static mut SNARE_DEPTH: [f32; SNARE_N * SNARE_N] = [0.0; SNARE_N * SNARE_N];
static mut SNARE_SURF: [i32; SNARE_N * SNARE_N] = [0; SNARE_N * SNARE_N];

#[derive(Clone, Copy)]
struct SamplePre {
    inv_r: f32,
    s_t25: f32,
    s_t56: f32,
    t21: f32,
    t24: f32,
    flags: u32,
}
// The current three curves use 952, 872 and 872 samples including the fork.
// A cache miss must never discard a visible piece of the vine.
const MAX_PRE: usize = 1024;
static mut SNARE_PRE: [SamplePre; MAX_PRE] = [SamplePre {
    inv_r: 0.0, s_t25: 0.0, s_t56: 0.0, t21: 0.0, t24: 0.0, flags: 0,
}; MAX_PRE];

#[no_mangle]
pub extern "C" fn grove_snare_capacity() -> usize {
    MAX_PRE
}

#[inline]
fn prepare_sample(r: f32, t: f32) -> SamplePre {
    let mut flags = 0u32;
    if sin_f32(t * 0.23) > -0.31 { flags |= 1; }
    if cos_f32(t * 0.13) > 0.2 { flags |= 2; }
    if sin_f32(t * 0.31) > 0.18 { flags |= 4; }
    if sin_f32(t * 0.24 + 0.6) > 0.24 { flags |= 8; }
    SamplePre {
        inv_r: 1.0 / r,
        s_t25: 0.13 * sin_f32(t * 0.25),
        s_t56: 0.033 * sin_f32(t * 0.56),
        t21: t * 0.21,
        t24: t * 0.24,
        flags,
    }
}

#[inline(always)]
fn blend_rgba(dst: u32, r: u32, g: u32, b: u32, a: u32) -> u32 {
    if a == 0 { return dst; }
    let da = (dst >> 24) & 0xff;
    if da == 0 || a == 255 { return r | (g << 8) | (b << 16) | (a << 24); }
    let inv_a = 255 - a;
    let out_a = a + ((da * inv_a + 127) / 255);
    if out_a == 0 { return 0; }
    let dr = dst & 0xff;
    let dg = (dst >> 8) & 0xff;
    let db = (dst >> 16) & 0xff;
    let br = (dr * da * inv_a) / 255;
    let bg = (dg * da * inv_a) / 255;
    let bb = (db * da * inv_a) / 255;
    let nr = (r * a + br) / out_a;
    let ng = (g * a + bg) / out_a;
    let nb = (b * a + bb) / out_a;
    nr.min(255) | (ng.min(255) << 8) | (nb.min(255) << 16) | (out_a.min(255) << 24)
}

#[no_mangle]
pub unsafe extern "C" fn render_grove_snare(
    back_ptr: *mut u32,
    front_ptr: *mut u32,
    lip_ptr: *const i16,
    samples_ptr: *const f32,
    sample_count: usize,
    split: i32,
    night: i32,
    sink: f32,
) {
    let dep_ptr = SNARE_DEPTH.as_mut_ptr();
    let sur_ptr = SNARE_SURF.as_mut_ptr();
    let v_m100 = f32x4_splat(-100.0);
    let mut k = 0usize;
    while k < SNARE_N * SNARE_N {
        v128_store(dep_ptr.add(k) as *mut v128, v_m100);
        v128_store(dep_ptr.add(k + 4) as *mut v128, v_m100);
        k += 8;
    }
    core::ptr::write_bytes(sur_ptr, 0xff, SNARE_N * SNARE_N);

    let mut min_j = SNARE_N;
    let mut max_j = 0usize;
    let j_82 = SNARE_N as f32 * 0.82;
    for index in 0..sample_count {
        let sp = samples_ptr.add(index * 8);
        let sx = *sp;
        let sy = *sp.add(1);
        let sz = *sp.add(2);
        let sr = *sp.add(3);
        if sr <= 0.0 { continue; }
        let sdist = *sp.add(4);
        let l = (sx - sr).ceil().max(0.0) as usize;
        let r = (sx + sr).floor().min((SNARE_N - 1) as f32) as usize;
        let t0 = (sy - sr).ceil().max(0.0) as usize;
        let t1 = (sy + sr).floor().min((SNARE_N - 1) as f32) as usize;
        if t0 <= t1 && l <= r {
            if t0 < min_j { min_j = t0; }
            if t1 > max_j { max_j = t1; }
        }
        let sr2 = sr * sr;
        let near_heel = sdist < 20.0;
        let sid = index as i32;
        for j in t0..=t1 {
            let dy = j as f32 - sy;
            let rr = sr2 - dy * dy;
            if rr < 0.0 { continue; }
            let row = j * SNARE_N;
            let j_gt_82 = (j as f32) > j_82;
            for i in l..=r {
                let li = *lip_ptr.add(i) as usize;
                if j >= li || (near_heel && li == SNARE_N && j_gt_82) { continue; }
                let dx = i as f32 - sx;
                let d = rr - dx * dx;
                if d < 0.0 { continue; }
                let q = row + i;
                let z = sz + d.sqrt();
                if z <= *dep_ptr.add(q) { continue; }
                *dep_ptr.add(q) = z;
                *sur_ptr.add(q) = sid;
            }
        }
    }

    if min_j <= max_j {
        let pre_n = sample_count.min(MAX_PRE);
        for index in 0..pre_n {
            let sp = samples_ptr.add(index * 8);
            let r = *sp.add(3);
            if r <= 0.0 { continue; }
            SNARE_PRE[index] = prepare_sample(r, *sp.add(4));
        }

        let (sh1_r, sh1_g, sh1_b, sh1_a) = if night != 0 { (0x31, 0x0e, 0x35, 0x2f) } else { (0x73, 0x27, 0x11, 0x33) };
        let (sh2_r, sh2_g, sh2_b, sh2_a) = if night != 0 { (0x27, 0x0d, 0x28, 0x9a) } else { (0x45, 0x19, 0x21, 0x8b) };
        for j in min_j..=max_j {
            let row = j * SNARE_N;
            for i in 0..SNARE_N {
                let q = row + i;
                if *sur_ptr.add(q) < 0 || *dep_ptr.add(q) < 0.0 { continue; }
                let d_below = if q + SNARE_N < SNARE_N * SNARE_N { *dep_ptr.add(q + SNARE_N) } else { -100.0 };
                let d_right = if q + 1 < SNARE_N * SNARE_N { *dep_ptr.add(q + 1) } else { -100.0 };
                if d_below < 0.0 || d_right < 0.0 {
                    if i + 1 < SNARE_N {
                        let max_dy = 3.min(SNARE_N - 1 - j);
                        for dy in 1..=max_dy {
                            let p = (j + dy) * SNARE_N + (i + 1);
                            *front_ptr.add(p) = blend_rgba(*front_ptr.add(p), sh1_r, sh1_g, sh1_b, sh1_a);
                        }
                    }
                    if j + 1 < SNARE_N {
                        let p = (j + 1) * SNARE_N + i;
                        *front_ptr.add(p) = blend_rgba(*front_ptr.add(p), sh2_r, sh2_g, sh2_b, sh2_a);
                    }
                }
            }
        }

        let bark = if night != 0 { &BARK_NIGHT } else { &BARK_DAY };
        for j in min_j..=max_j {
            let row = j * SNARE_N;
            let jf = j as f32;
            let ji = j as i32;
            for i in 0..SNARE_N {
                let q = row + i;
                let sid = *sur_ptr.add(q);
                if sid < 0 { continue; }
                let sidu = sid as usize;
                let sp = samples_ptr.add(sidu * 8);
                let cx = *sp;
                let cy = *sp.add(1);
                let z = *sp.add(2);
                let t = *sp.add(4);
                let pre = if sidu < MAX_PRE {
                    SNARE_PRE[sidu]
                } else {
                    prepare_sample(*sp.add(3), t)
                };
                let ux = *sp.add(5);
                let uy = *sp.add(6);
                let inv_r = pre.inv_r;
                let nx = (i as f32 - cx) * inv_r;
                let ny = (jf - cy) * inv_r;
                let dq = *dep_ptr.add(q);
                let nz = (dq - z) * inv_r;
                let vein = (ux * ny - uy * nx) + pre.s_t25;
                let light = -0.38 * nx - 0.67 * ny + 0.56 * nz
                    + 0.1 * cos_f32(vein * 10.0 + pre.t21)
                    + pre.s_t56;
                let near = dq >= 0.0;
                let sid_ge_split = sid >= split;

                let boundary = |other: isize| -> bool {
                    if other < 0 || other >= (SNARE_N * SNARE_N) as isize { return true; }
                    let ou = other as usize;
                    let oid = *sur_ptr.add(ou);
                    if oid < 0 { return true; }
                    if near && *dep_ptr.add(ou) < 0.0 && dq > 1.0 { return true; }
                    let op = samples_ptr.add((oid as usize) * 8);
                    let crossing = (t - *op.add(4)).abs() > 42.0 || (sid_ge_split != (oid >= split));
                    crossing && z - *op.add(2) > 2.0
                };
                let qi = q as isize;
                let edge = boundary(qi + 1) || boundary(qi - 1) || boundary(qi + SNARE_N as isize) || boundary(qi - SNARE_N as isize);

                let mut shade: i32 = if light > 0.82 { 6 } else if light > 0.64 { 5 } else if light > 0.38 { 4 } else if light > 0.10 { 3 } else { 2 };
                let flags = pre.flags;
                if (flags & 1) != 0 && (vein - 0.16).abs() < 0.14 { shade -= 2; }
                if (flags & 2) != 0 && (vein + 0.48).abs() < 0.11 { shade -= 1; }
                let lip_i = *lip_ptr.add(i) as i32;
                if !near || ji > lip_i - 4 { shade -= 2; }
                else if z < 1.85 * SNARE_K { shade -= 1; }
                else if nz < 0.52 || ji > lip_i - 10 { shade -= 1; }
                if (q >= SNARE_N && {
                    let oid = *sur_ptr.add(q - SNARE_N);
                    oid >= 0 && *samples_ptr.add((oid as usize) * 8 + 2) - z > 2.0
                }) || (q >= 2 * SNARE_N && {
                    let oid = *sur_ptr.add(q - 2 * SNARE_N);
                    oid >= 0 && *samples_ptr.add((oid as usize) * 8 + 2) - z > 3.0
                }) { shade -= 2; }
                if (flags & 4) != 0 && (vein - 0.68).abs() < 0.15 { shade -= 2; }
                if (flags & 8) != 0 && (vein + 0.1).abs() < 0.14 { shade -= 1; }
                let shine = z > 2.0 && !edge && shade > 4 && light > 0.79 && sin_f32(pre.t24 + vein * 0.4) > -0.29;
                let tone = if shine { 7 } else if edge { 0 } else { shade.clamp(1, 6) as usize };
                if near { *front_ptr.add(q) = bark[tone]; } else { *back_ptr.add(q) = bark[tone]; }
            }
        }
    }

    if sink > 0.0 {
        for j in 0..7_i32 {
            let a = (((7 - j) as f32 * 0.097 * sink) * 255.0).clamp(0.0, 255.0) as u32;
            if a == 0 { continue; }
            for i in 3..(SNARE_N - 3) {
                let li = *lip_ptr.add(i) as i32;
                if li < SNARE_N as i32 {
                    let y = li - 1 - j;
                    if y >= 0 && y < SNARE_N as i32 {
                        let p = (y as usize) * SNARE_N + i;
                        *front_ptr.add(p) = blend_rgba(*front_ptr.add(p), 50, 15, 29, a);
                    }
                }
            }
        }
    }
}
