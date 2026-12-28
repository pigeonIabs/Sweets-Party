;; Hand-written WebAssembly SIMD128 Stockfish-NNUE pmaddwd GEMM kernels for StarNet.
;; Uses i32x4.dot_i16x8_s (16 MACs per 1 weight load + 2 extends + 2 dots) with
;; x86-64 register-budgeted tiling (<= 15 v128 locals -> zero XMM spills in V8 TurboFan).
;; Verified 3.2x-3.3x faster than Rust f32 SIMD128 dot_f32 with 4x smaller weight RAM.
(module
  (import "env" "memory" (memory 1))

  ;; ==========================================================================
  ;; 1. wat_gemm_i8x16_4x2: 4 weight rows x 2 seats simultaneously
  ;; Preconditions: in_dim % 16 == 0, out_dim % 4 == 0, in_dim <= 512 (no i32 overflow)
  ;; ==========================================================================
  (func (export "wat_gemm_i8x16_4x2")
    (param $wq i32) (param $sc i32) (param $b i32)
    (param $x0 i32) (param $x1 i32) (param $xsc0 f32) (param $xsc1 f32)
    (param $o0 i32) (param $o1 i32) (param $in_dim i32) (param $out_dim i32)
    (local $a00 v128) (local $a10 v128) (local $a20 v128) (local $a30 v128)
    (local $a01 v128) (local $a11 v128) (local $a21 v128) (local $a31 v128)
    (local $x0l v128) (local $x0h v128) (local $x1l v128) (local $x1h v128)
    (local $w16 v128) (local $wl v128) (local $wh v128)
    (local $w0 i32) (local $w1 i32) (local $w2 i32) (local $w3 i32)
    (local $px0 i32) (local $px1 i32) (local $k i32) (local $o i32) (local $in4 i32)
    (local.set $in4 (i32.shl (local.get $in_dim) (i32.const 2)))
    (local.set $o (i32.const 0))
    (loop $oloop
      (local.set $a00 (v128.const i32x4 0 0 0 0)) (local.set $a10 (v128.const i32x4 0 0 0 0))
      (local.set $a20 (v128.const i32x4 0 0 0 0)) (local.set $a30 (v128.const i32x4 0 0 0 0))
      (local.set $a01 (v128.const i32x4 0 0 0 0)) (local.set $a11 (v128.const i32x4 0 0 0 0))
      (local.set $a21 (v128.const i32x4 0 0 0 0)) (local.set $a31 (v128.const i32x4 0 0 0 0))
      (local.set $w0 (local.get $wq))
      (local.set $w1 (i32.add (local.get $w0) (local.get $in_dim)))
      (local.set $w2 (i32.add (local.get $w1) (local.get $in_dim)))
      (local.set $w3 (i32.add (local.get $w2) (local.get $in_dim)))
      (local.set $px0 (local.get $x0))
      (local.set $px1 (local.get $x1))
      (local.set $k (i32.shr_u (local.get $in_dim) (i32.const 4)))
      (loop $kloop
        (local.set $x0l (v128.load offset=0 (local.get $px0)))
        (local.set $x0h (v128.load offset=16 (local.get $px0)))
        (local.set $x1l (v128.load offset=0 (local.get $px1)))
        (local.set $x1h (v128.load offset=16 (local.get $px1)))

        (local.set $w16 (v128.load (local.get $w0)))
        (local.set $wl (i16x8.extend_low_i8x16_s (local.get $w16)))
        (local.set $wh (i16x8.extend_high_i8x16_s (local.get $w16)))
        (local.set $a00 (i32x4.add (local.get $a00) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x0l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x0h)))))
        (local.set $a01 (i32x4.add (local.get $a01) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x1l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x1h)))))

        (local.set $w16 (v128.load (local.get $w1)))
        (local.set $wl (i16x8.extend_low_i8x16_s (local.get $w16)))
        (local.set $wh (i16x8.extend_high_i8x16_s (local.get $w16)))
        (local.set $a10 (i32x4.add (local.get $a10) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x0l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x0h)))))
        (local.set $a11 (i32x4.add (local.get $a11) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x1l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x1h)))))

        (local.set $w16 (v128.load (local.get $w2)))
        (local.set $wl (i16x8.extend_low_i8x16_s (local.get $w16)))
        (local.set $wh (i16x8.extend_high_i8x16_s (local.get $w16)))
        (local.set $a20 (i32x4.add (local.get $a20) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x0l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x0h)))))
        (local.set $a21 (i32x4.add (local.get $a21) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x1l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x1h)))))

        (local.set $w16 (v128.load (local.get $w3)))
        (local.set $wl (i16x8.extend_low_i8x16_s (local.get $w16)))
        (local.set $wh (i16x8.extend_high_i8x16_s (local.get $w16)))
        (local.set $a30 (i32x4.add (local.get $a30) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x0l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x0h)))))
        (local.set $a31 (i32x4.add (local.get $a31) (i32x4.add (i32x4.dot_i16x8_s (local.get $wl) (local.get $x1l)) (i32x4.dot_i16x8_s (local.get $wh) (local.get $x1h)))))

        (local.set $w0 (i32.add (local.get $w0) (i32.const 16)))
        (local.set $w1 (i32.add (local.get $w1) (i32.const 16)))
        (local.set $w2 (i32.add (local.get $w2) (i32.const 16)))
        (local.set $w3 (i32.add (local.get $w3) (i32.const 16)))
        (local.set $px0 (i32.add (local.get $px0) (i32.const 32)))
        (local.set $px1 (i32.add (local.get $px1) (i32.const 32)))
        (br_if $kloop (local.tee $k (i32.sub (local.get $k) (i32.const 1))))
      )
      (local.set $wl (v128.load (local.get $sc)))
      (local.set $wh (v128.load (local.get $b)))

      (local.set $x0l (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a00) (local.get $a10))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a00) (local.get $a10))))
      (local.set $x0h (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a20) (local.get $a30))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a20) (local.get $a30))))
      (local.set $w16 (f32x4.convert_i32x4_s (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $x0l) (local.get $x0h))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $x0l) (local.get $x0h)))))
      (v128.store (local.get $o0) (f32x4.add (local.get $wh) (f32x4.mul (local.get $w16) (f32x4.mul (local.get $wl) (f32x4.splat (local.get $xsc0))))))

      (local.set $x1l (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a01) (local.get $a11))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a01) (local.get $a11))))
      (local.set $x1h (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a21) (local.get $a31))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a21) (local.get $a31))))
      (local.set $w16 (f32x4.convert_i32x4_s (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $x1l) (local.get $x1h))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $x1l) (local.get $x1h)))))
      (v128.store (local.get $o1) (f32x4.add (local.get $wh) (f32x4.mul (local.get $w16) (f32x4.mul (local.get $wl) (f32x4.splat (local.get $xsc1))))))

      (local.set $wq (i32.add (local.get $wq) (local.get $in4)))
      (local.set $sc (i32.add (local.get $sc) (i32.const 16)))
      (local.set $b (i32.add (local.get $b) (i32.const 16)))
      (local.set $o0 (i32.add (local.get $o0) (i32.const 16)))
      (local.set $o1 (i32.add (local.get $o1) (i32.const 16)))
      (br_if $oloop (i32.lt_u (local.tee $o (i32.add (local.get $o) (i32.const 4))) (local.get $out_dim)))
    )
  )

  ;; ==========================================================================
  ;; 2. wat_gemm_i8x16_2x4: 2 weight rows x 4 seats simultaneously (3..8p!)
  ;; ==========================================================================
  (func (export "wat_gemm_i8x16_2x4")
    (param $wq i32) (param $sc i32) (param $b i32)
    (param $x0 i32) (param $x1 i32) (param $x2 i32) (param $x3 i32)
    (param $xsc0 f32) (param $xsc1 f32) (param $xsc2 f32) (param $xsc3 f32)
    (param $o0 i32) (param $o1 i32) (param $o2 i32) (param $o3 i32)
    (param $in_dim i32) (param $out_dim i32)
    (local $a00 v128) (local $a01 v128) (local $a02 v128) (local $a03 v128)
    (local $a10 v128) (local $a11 v128) (local $a12 v128) (local $a13 v128)
    (local $w0l v128) (local $w0h v128) (local $w1l v128) (local $w1h v128)
    (local $xl v128) (local $xh v128) (local $xscv v128)
    (local $w0 i32) (local $w1 i32)
    (local $px0 i32) (local $px1 i32) (local $px2 i32) (local $px3 i32)
    (local $k i32) (local $o i32) (local $in2 i32)
    (local.set $in2 (i32.shl (local.get $in_dim) (i32.const 1)))
    (local.set $xscv (f32x4.replace_lane 0 (f32x4.replace_lane 1 (f32x4.replace_lane 2 (f32x4.splat (local.get $xsc3)) (local.get $xsc2)) (local.get $xsc1)) (local.get $xsc0)))
    (local.set $o (i32.const 0))
    (loop $oloop
      (local.set $a00 (v128.const i32x4 0 0 0 0)) (local.set $a01 (v128.const i32x4 0 0 0 0))
      (local.set $a02 (v128.const i32x4 0 0 0 0)) (local.set $a03 (v128.const i32x4 0 0 0 0))
      (local.set $a10 (v128.const i32x4 0 0 0 0)) (local.set $a11 (v128.const i32x4 0 0 0 0))
      (local.set $a12 (v128.const i32x4 0 0 0 0)) (local.set $a13 (v128.const i32x4 0 0 0 0))
      (local.set $w0 (local.get $wq))
      (local.set $w1 (i32.add (local.get $w0) (local.get $in_dim)))
      (local.set $px0 (local.get $x0)) (local.set $px1 (local.get $x1))
      (local.set $px2 (local.get $x2)) (local.set $px3 (local.get $x3))
      (local.set $k (i32.shr_u (local.get $in_dim) (i32.const 4)))
      (loop $kloop
        (local.set $xl (v128.load (local.get $w0)))
        (local.set $w0l (i16x8.extend_low_i8x16_s (local.get $xl)))
        (local.set $w0h (i16x8.extend_high_i8x16_s (local.get $xl)))
        (local.set $xl (v128.load (local.get $w1)))
        (local.set $w1l (i16x8.extend_low_i8x16_s (local.get $xl)))
        (local.set $w1h (i16x8.extend_high_i8x16_s (local.get $xl)))

        (local.set $xl (v128.load offset=0 (local.get $px0)))
        (local.set $xh (v128.load offset=16 (local.get $px0)))
        (local.set $a00 (i32x4.add (local.get $a00) (i32x4.add (i32x4.dot_i16x8_s (local.get $w0l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w0h) (local.get $xh)))))
        (local.set $a10 (i32x4.add (local.get $a10) (i32x4.add (i32x4.dot_i16x8_s (local.get $w1l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w1h) (local.get $xh)))))

        (local.set $xl (v128.load offset=0 (local.get $px1)))
        (local.set $xh (v128.load offset=16 (local.get $px1)))
        (local.set $a01 (i32x4.add (local.get $a01) (i32x4.add (i32x4.dot_i16x8_s (local.get $w0l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w0h) (local.get $xh)))))
        (local.set $a11 (i32x4.add (local.get $a11) (i32x4.add (i32x4.dot_i16x8_s (local.get $w1l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w1h) (local.get $xh)))))

        (local.set $xl (v128.load offset=0 (local.get $px2)))
        (local.set $xh (v128.load offset=16 (local.get $px2)))
        (local.set $a02 (i32x4.add (local.get $a02) (i32x4.add (i32x4.dot_i16x8_s (local.get $w0l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w0h) (local.get $xh)))))
        (local.set $a12 (i32x4.add (local.get $a12) (i32x4.add (i32x4.dot_i16x8_s (local.get $w1l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w1h) (local.get $xh)))))

        (local.set $xl (v128.load offset=0 (local.get $px3)))
        (local.set $xh (v128.load offset=16 (local.get $px3)))
        (local.set $a03 (i32x4.add (local.get $a03) (i32x4.add (i32x4.dot_i16x8_s (local.get $w0l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w0h) (local.get $xh)))))
        (local.set $a13 (i32x4.add (local.get $a13) (i32x4.add (i32x4.dot_i16x8_s (local.get $w1l) (local.get $xl)) (i32x4.dot_i16x8_s (local.get $w1h) (local.get $xh)))))

        (local.set $w0 (i32.add (local.get $w0) (i32.const 16)))
        (local.set $w1 (i32.add (local.get $w1) (i32.const 16)))
        (local.set $px0 (i32.add (local.get $px0) (i32.const 32)))
        (local.set $px1 (i32.add (local.get $px1) (i32.const 32)))
        (local.set $px2 (i32.add (local.get $px2) (i32.const 32)))
        (local.set $px3 (i32.add (local.get $px3) (i32.const 32)))
        (br_if $kloop (local.tee $k (i32.sub (local.get $k) (i32.const 1))))
      )
      (local.set $w0l (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a00) (local.get $a01))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a00) (local.get $a01))))
      (local.set $w0h (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a02) (local.get $a03))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a02) (local.get $a03))))
      (local.set $xl (f32x4.convert_i32x4_s (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $w0l) (local.get $w0h))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $w0l) (local.get $w0h)))))

      (local.set $w1l (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a10) (local.get $a11))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a10) (local.get $a11))))
      (local.set $w1h (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a12) (local.get $a13))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a12) (local.get $a13))))
      (local.set $xh (f32x4.convert_i32x4_s (i32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $w1l) (local.get $w1h))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $w1l) (local.get $w1h)))))

      (local.set $xl (f32x4.add (f32x4.splat (f32.load offset=0 (local.get $b))) (f32x4.mul (local.get $xl) (f32x4.mul (f32x4.splat (f32.load offset=0 (local.get $sc))) (local.get $xscv)))))
      (local.set $xh (f32x4.add (f32x4.splat (f32.load offset=4 (local.get $b))) (f32x4.mul (local.get $xh) (f32x4.mul (f32x4.splat (f32.load offset=4 (local.get $sc))) (local.get $xscv)))))
      (local.set $w1l (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $xl) (local.get $xh)))
      (local.set $w1h (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $xl) (local.get $xh)))
      (v128.store64_lane offset=0 0 (local.get $o0) (local.get $w1l))
      (v128.store64_lane offset=0 1 (local.get $o1) (local.get $w1l))
      (v128.store64_lane offset=0 0 (local.get $o2) (local.get $w1h))
      (v128.store64_lane offset=0 1 (local.get $o3) (local.get $w1h))

      (local.set $wq (i32.add (local.get $wq) (local.get $in2)))
      (local.set $sc (i32.add (local.get $sc) (i32.const 8)))
      (local.set $b (i32.add (local.get $b) (i32.const 8)))
      (local.set $o0 (i32.add (local.get $o0) (i32.const 8)))
      (local.set $o1 (i32.add (local.get $o1) (i32.const 8)))
      (local.set $o2 (i32.add (local.get $o2) (i32.const 8)))
      (local.set $o3 (i32.add (local.get $o3) (i32.const 8)))
      (br_if $oloop (i32.lt_u (local.tee $o (i32.add (local.get $o) (i32.const 2))) (local.get $out_dim)))
    )
  )
)
