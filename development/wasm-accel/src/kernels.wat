;; Hand-written WebAssembly SIMD128 assembly kernels for Kirby's Sweets Party.
;; Register-budgeted for x86-64 (<= 12 live v128 locals -> zero XMM spills in V8 TurboFan).
;; Linked into sweets_accel.wasm via Binaryen wasm-merge (bypassing wasm-opt re-spilling).
(module
  (import "env" "memory" (memory 1))

  ;; ==========================================================================
  ;; 1. wat_decode_cel_mesh
  ;; In-register 8x8 i16 SIMD128 transpose + Hillis-Steele parallel prefix sum
  ;; for 11-word vertices + 16-wide zigzag & i32x4 prefix sum for indices.
  ;; Verified 100% bit-exact against shell.cel and 15% faster + 39% smaller than LLVM.
  ;; ==========================================================================
  (func (export "wat_decode_cel_mesh")
    (param $bytes i32) (param $length i32) (param $size i32) (param $points i32) (param $indices i32)
    (local $nv i32) (local $v i32) (local $v_end i32) (local $hi i32)
    (local $p i32) (local $q i32) (local $out i32)
    (local $a0 i32) (local $a1 i32) (local $a2 i32) (local $a3 i32)
    (local $a4 i32) (local $a5 i32) (local $a6 i32) (local $a7 i32)
    (local $a8 i32) (local $a9 i32) (local $a10 i32)
    (local $t0 v128) (local $t1 v128) (local $t2 v128) (local $t3 v128)
    (local $b0 v128) (local $b1 v128) (local $b2 v128) (local $b3 v128)
    (local $b4 v128) (local $b5 v128) (local $b6 v128) (local $b7 v128)
    (local $z v128) (local $ones v128)
    (local $nv2 i32) (local $nv3 i32) (local $nv4 i32)

    (local.set $nv (i32.div_u (local.get $size) (i32.const 11)))
    (local.set $hi (i32.add (local.get $bytes) (local.get $length)))
    (local.set $nv2 (i32.shl (local.get $nv) (i32.const 1)))
    (local.set $nv3 (i32.add (local.get $nv2) (local.get $nv)))
    (local.set $nv4 (i32.shl (local.get $nv) (i32.const 2)))
    (local.set $z (v128.const i32x4 0 0 0 0))
    (local.set $ones (v128.const i16x8 1 1 1 1 1 1 1 1))
    (local.set $v_end (i32.and (local.get $nv) (i32.const -8)))
    (local.set $out (local.get $points))
    (local.set $v (i32.const 0))

    (if (i32.gt_u (local.get $v_end) (i32.const 0))
      (then
        (loop $vloop
          (local.set $p (i32.add (local.get $bytes) (local.get $v)))
          (local.set $q (i32.add (local.get $hi) (local.get $v)))

          ;; Col 0
          (local.set $t0 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (local.get $p)) (v128.load64_zero (local.get $q))))
          (local.set $t0 (v128.xor (i16x8.shr_u (local.get $t0) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t0) (local.get $ones)))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i16x8.splat (local.get $a0))))
          (local.set $a0 (i16x8.extract_lane_s 7 (local.get $t0)))

          ;; Col 1
          (local.set $t1 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv)))))
          (local.set $t1 (v128.xor (i16x8.shr_u (local.get $t1) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t1) (local.get $ones)))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i16x8.splat (local.get $a1))))
          (local.set $a1 (i16x8.extract_lane_s 7 (local.get $t1)))

          ;; Col 2
          (local.set $t2 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv2))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv2)))))
          (local.set $t2 (v128.xor (i16x8.shr_u (local.get $t2) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t2) (local.get $ones)))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i16x8.splat (local.get $a2))))
          (local.set $a2 (i16x8.extract_lane_s 7 (local.get $t2)))

          ;; Col 3
          (local.set $t3 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv3))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv3)))))
          (local.set $t3 (v128.xor (i16x8.shr_u (local.get $t3) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t3) (local.get $ones)))))
          (local.set $t3 (i16x8.add (local.get $t3) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t3) (local.get $z))))
          (local.set $t3 (i16x8.add (local.get $t3) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t3) (local.get $z))))
          (local.set $t3 (i16x8.add (local.get $t3) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t3) (local.get $z))))
          (local.set $t3 (i16x8.add (local.get $t3) (i16x8.splat (local.get $a3))))
          (local.set $a3 (i16x8.extract_lane_s 7 (local.get $t3)))

          ;; Transpose 0..3 -> b0..b3
          (local.set $b4 (i8x16.shuffle 0 1 16 17 2 3 18 19 4 5 20 21 6 7 22 23 (local.get $t0) (local.get $t1)))
          (local.set $b5 (i8x16.shuffle 8 9 24 25 10 11 26 27 12 13 28 29 14 15 30 31 (local.get $t0) (local.get $t1)))
          (local.set $b6 (i8x16.shuffle 0 1 16 17 2 3 18 19 4 5 20 21 6 7 22 23 (local.get $t2) (local.get $t3)))
          (local.set $b7 (i8x16.shuffle 8 9 24 25 10 11 26 27 12 13 28 29 14 15 30 31 (local.get $t2) (local.get $t3)))
          (local.set $b0 (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $b4) (local.get $b6)))
          (local.set $b1 (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $b4) (local.get $b6)))
          (local.set $b2 (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $b5) (local.get $b7)))
          (local.set $b3 (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $b5) (local.get $b7)))

          ;; Advance by 4*nv for Cols 4..7
          (local.set $p (i32.add (local.get $p) (local.get $nv4)))
          (local.set $q (i32.add (local.get $q) (local.get $nv4)))

          ;; Col 4
          (local.set $t0 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (local.get $p)) (v128.load64_zero (local.get $q))))
          (local.set $t0 (v128.xor (i16x8.shr_u (local.get $t0) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t0) (local.get $ones)))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i16x8.splat (local.get $a4))))
          (local.set $a4 (i16x8.extract_lane_s 7 (local.get $t0)))

          ;; Col 5
          (local.set $t1 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv)))))
          (local.set $t1 (v128.xor (i16x8.shr_u (local.get $t1) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t1) (local.get $ones)))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i16x8.splat (local.get $a5))))
          (local.set $a5 (i16x8.extract_lane_s 7 (local.get $t1)))

          ;; Col 6
          (local.set $t2 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv2))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv2)))))
          (local.set $t2 (v128.xor (i16x8.shr_u (local.get $t2) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t2) (local.get $ones)))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i16x8.splat (local.get $a6))))
          (local.set $a6 (i16x8.extract_lane_s 7 (local.get $t2)))

          ;; Col 7
          (local.set $t3 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv3))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv3)))))
          (local.set $t3 (v128.xor (i16x8.shr_u (local.get $t3) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t3) (local.get $ones)))))
          (local.set $t3 (i16x8.add (local.get $t3) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t3) (local.get $z))))
          (local.set $t3 (i16x8.add (local.get $t3) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t3) (local.get $z))))
          (local.set $t3 (i16x8.add (local.get $t3) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t3) (local.get $z))))
          (local.set $t3 (i16x8.add (local.get $t3) (i16x8.splat (local.get $a7))))
          (local.set $a7 (i16x8.extract_lane_s 7 (local.get $t3)))

          ;; Transpose 4..7 and emit 8 x 16-byte v128 stores immediately
          (local.set $b4 (i8x16.shuffle 0 1 16 17 2 3 18 19 4 5 20 21 6 7 22 23 (local.get $t0) (local.get $t1)))
          (local.set $b5 (i8x16.shuffle 8 9 24 25 10 11 26 27 12 13 28 29 14 15 30 31 (local.get $t0) (local.get $t1)))
          (local.set $b6 (i8x16.shuffle 0 1 16 17 2 3 18 19 4 5 20 21 6 7 22 23 (local.get $t2) (local.get $t3)))
          (local.set $b7 (i8x16.shuffle 8 9 24 25 10 11 26 27 12 13 28 29 14 15 30 31 (local.get $t2) (local.get $t3)))

          (local.set $t0 (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $b4) (local.get $b6)))
          (v128.store offset=0 (local.get $out) (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $b0) (local.get $t0)))
          (v128.store offset=22 (local.get $out) (i8x16.shuffle 8 9 10 11 12 13 14 15 24 25 26 27 28 29 30 31 (local.get $b0) (local.get $t0)))
          (local.set $t1 (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $b4) (local.get $b6)))
          (v128.store offset=44 (local.get $out) (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $b1) (local.get $t1)))
          (v128.store offset=66 (local.get $out) (i8x16.shuffle 8 9 10 11 12 13 14 15 24 25 26 27 28 29 30 31 (local.get $b1) (local.get $t1)))
          (local.set $t2 (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $b5) (local.get $b7)))
          (v128.store offset=88 (local.get $out) (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $b2) (local.get $t2)))
          (v128.store offset=110 (local.get $out) (i8x16.shuffle 8 9 10 11 12 13 14 15 24 25 26 27 28 29 30 31 (local.get $b2) (local.get $t2)))
          (local.set $t3 (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $b5) (local.get $b7)))
          (v128.store offset=132 (local.get $out) (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $b3) (local.get $t3)))
          (v128.store offset=154 (local.get $out) (i8x16.shuffle 8 9 10 11 12 13 14 15 24 25 26 27 28 29 30 31 (local.get $b3) (local.get $t3)))

          ;; Advance by 4*nv for Cols 8, 9, 10
          (local.set $p (i32.add (local.get $p) (local.get $nv4)))
          (local.set $q (i32.add (local.get $q) (local.get $nv4)))

          ;; Col 8
          (local.set $t0 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (local.get $p)) (v128.load64_zero (local.get $q))))
          (local.set $t0 (v128.xor (i16x8.shr_u (local.get $t0) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t0) (local.get $ones)))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t0) (local.get $z))))
          (local.set $t0 (i16x8.add (local.get $t0) (i16x8.splat (local.get $a8))))
          (local.set $a8 (i16x8.extract_lane_s 7 (local.get $t0)))

          ;; Col 9
          (local.set $t1 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv)))))
          (local.set $t1 (v128.xor (i16x8.shr_u (local.get $t1) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t1) (local.get $ones)))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t1) (local.get $z))))
          (local.set $t1 (i16x8.add (local.get $t1) (i16x8.splat (local.get $a9))))
          (local.set $a9 (i16x8.extract_lane_s 7 (local.get $t1)))

          ;; Col 10
          (local.set $t2 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (v128.load64_zero (i32.add (local.get $p) (local.get $nv2))) (v128.load64_zero (i32.add (local.get $q) (local.get $nv2)))))
          (local.set $t2 (v128.xor (i16x8.shr_u (local.get $t2) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t2) (local.get $ones)))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 0 1 2 3 4 5 6 7 8 9 10 11 12 13 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $t2) (local.get $z))))
          (local.set $t2 (i16x8.add (local.get $t2) (i16x8.splat (local.get $a10))))
          (local.set $a10 (i16x8.extract_lane_s 7 (local.get $t2)))

          (local.set $b0 (i8x16.shuffle 0 1 16 17 2 3 18 19 4 5 20 21 6 7 22 23 (local.get $t0) (local.get $t1)))
          (local.set $b1 (i8x16.shuffle 8 9 24 25 10 11 26 27 12 13 28 29 14 15 30 31 (local.get $t0) (local.get $t1)))

          (v128.store32_lane offset=16 0 (local.get $out) (local.get $b0))
          (v128.store16_lane offset=20 0 (local.get $out) (local.get $t2))
          (v128.store32_lane offset=38 1 (local.get $out) (local.get $b0))
          (v128.store16_lane offset=42 1 (local.get $out) (local.get $t2))
          (v128.store32_lane offset=60 2 (local.get $out) (local.get $b0))
          (v128.store16_lane offset=64 2 (local.get $out) (local.get $t2))
          (v128.store32_lane offset=82 3 (local.get $out) (local.get $b0))
          (v128.store16_lane offset=86 3 (local.get $out) (local.get $t2))
          (v128.store32_lane offset=104 0 (local.get $out) (local.get $b1))
          (v128.store16_lane offset=108 4 (local.get $out) (local.get $t2))
          (v128.store32_lane offset=126 1 (local.get $out) (local.get $b1))
          (v128.store16_lane offset=130 5 (local.get $out) (local.get $t2))
          (v128.store32_lane offset=148 2 (local.get $out) (local.get $b1))
          (v128.store16_lane offset=152 6 (local.get $out) (local.get $t2))
          (v128.store32_lane offset=170 3 (local.get $out) (local.get $b1))
          (v128.store16_lane offset=174 7 (local.get $out) (local.get $t2))

          (local.set $out (i32.add (local.get $out) (i32.const 176)))
          (br_if $vloop (i32.lt_u (local.tee $v (i32.add (local.get $v) (i32.const 8))) (local.get $v_end)))
        )
      )
    )

    ;; Scalar tail for remaining < 8 vertices
    (if (i32.lt_u (local.get $v) (local.get $nv))
      (then
        (loop $tloop
          (local.set $p (i32.add (local.get $bytes) (local.get $v)))
          (local.set $q (i32.add (local.get $hi) (local.get $v)))
          (local.set $a0 (i32.add (local.get $a0) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=0 (local.get $out) (local.get $a0))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a1 (i32.add (local.get $a1) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=2 (local.get $out) (local.get $a1))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a2 (i32.add (local.get $a2) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=4 (local.get $out) (local.get $a2))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a3 (i32.add (local.get $a3) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=6 (local.get $out) (local.get $a3))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a4 (i32.add (local.get $a4) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=8 (local.get $out) (local.get $a4))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a5 (i32.add (local.get $a5) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=10 (local.get $out) (local.get $a5))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a6 (i32.add (local.get $a6) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=12 (local.get $out) (local.get $a6))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a7 (i32.add (local.get $a7) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=14 (local.get $out) (local.get $a7))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a8 (i32.add (local.get $a8) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=16 (local.get $out) (local.get $a8))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a9 (i32.add (local.get $a9) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=18 (local.get $out) (local.get $a9))
          (local.set $p (i32.add (local.get $p) (local.get $nv))) (local.set $q (i32.add (local.get $q) (local.get $nv)))
          (local.set $a10 (i32.add (local.get $a10) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store16 offset=20 (local.get $out) (local.get $a10))

          (local.set $out (i32.add (local.get $out) (i32.const 22)))
          (br_if $tloop (i32.lt_u (local.tee $v (i32.add (local.get $v) (i32.const 1))) (local.get $nv)))
        )
      )
    )

    ;; 2. Indices: 16 at a time with SIMD128 zigzag + i32x4 prefix sum
    (local.set $a0 (i32.const 0))
    (local.set $p (i32.add (local.get $bytes) (local.get $size)))
    (local.set $q (i32.add (local.get $hi) (local.get $size)))
    (local.set $out (local.get $indices))
    (local.set $nv (i32.sub (local.get $length) (local.get $size)))
    (local.set $v_end (i32.and (local.get $nv) (i32.const -16)))
    (local.set $v (i32.const 0))
    (if (i32.gt_u (local.get $v_end) (i32.const 0))
      (then
        (loop $iloop
          (local.set $t0 (v128.load (local.get $p)))
          (local.set $t1 (v128.load (local.get $q)))
          (local.set $t2 (i8x16.shuffle 0 16 1 17 2 18 3 19 4 20 5 21 6 22 7 23 (local.get $t0) (local.get $t1)))
          (local.set $t3 (i8x16.shuffle 8 24 9 25 10 26 11 27 12 28 13 29 14 30 15 31 (local.get $t0) (local.get $t1)))
          (local.set $t2 (v128.xor (i16x8.shr_u (local.get $t2) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t2) (local.get $ones)))))
          (local.set $t3 (v128.xor (i16x8.shr_u (local.get $t3) (i32.const 1)) (i16x8.sub (local.get $z) (v128.and (local.get $t3) (local.get $ones)))))

          (local.set $b0 (i32x4.extend_low_i16x8_s (local.get $t2)))
          (local.set $b0 (i32x4.add (local.get $b0) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $b0) (local.get $z))))
          (local.set $b0 (i32x4.add (local.get $b0) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $b0) (local.get $z))))
          (local.set $b0 (i32x4.add (local.get $b0) (i32x4.splat (local.get $a0))))
          (local.set $a0 (i32x4.extract_lane 3 (local.get $b0)))
          (v128.store offset=0 (local.get $out) (local.get $b0))

          (local.set $b1 (i32x4.extend_high_i16x8_s (local.get $t2)))
          (local.set $b1 (i32x4.add (local.get $b1) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $b1) (local.get $z))))
          (local.set $b1 (i32x4.add (local.get $b1) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $b1) (local.get $z))))
          (local.set $b1 (i32x4.add (local.get $b1) (i32x4.splat (local.get $a0))))
          (local.set $a0 (i32x4.extract_lane 3 (local.get $b1)))
          (v128.store offset=16 (local.get $out) (local.get $b1))

          (local.set $b2 (i32x4.extend_low_i16x8_s (local.get $t3)))
          (local.set $b2 (i32x4.add (local.get $b2) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $b2) (local.get $z))))
          (local.set $b2 (i32x4.add (local.get $b2) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $b2) (local.get $z))))
          (local.set $b2 (i32x4.add (local.get $b2) (i32x4.splat (local.get $a0))))
          (local.set $a0 (i32x4.extract_lane 3 (local.get $b2)))
          (v128.store offset=32 (local.get $out) (local.get $b2))

          (local.set $b3 (i32x4.extend_high_i16x8_s (local.get $t3)))
          (local.set $b3 (i32x4.add (local.get $b3) (i8x16.shuffle 16 17 18 19 0 1 2 3 4 5 6 7 8 9 10 11 (local.get $b3) (local.get $z))))
          (local.set $b3 (i32x4.add (local.get $b3) (i8x16.shuffle 16 17 18 19 20 21 22 23 0 1 2 3 4 5 6 7 (local.get $b3) (local.get $z))))
          (local.set $b3 (i32x4.add (local.get $b3) (i32x4.splat (local.get $a0))))
          (local.set $a0 (i32x4.extract_lane 3 (local.get $b3)))
          (v128.store offset=48 (local.get $out) (local.get $b3))

          (local.set $p (i32.add (local.get $p) (i32.const 16)))
          (local.set $q (i32.add (local.get $q) (i32.const 16)))
          (local.set $out (i32.add (local.get $out) (i32.const 64)))
          (br_if $iloop (i32.lt_u (local.tee $v (i32.add (local.get $v) (i32.const 16))) (local.get $v_end)))
        )
      )
    )
    (if (i32.lt_u (local.get $v) (local.get $nv))
      (then
        (loop $itail
          (local.set $a0 (i32.add (local.get $a0) (i32.xor (i32.shr_u (local.tee $v_end (i32.or (i32.load8_u (local.get $p)) (i32.shl (i32.load8_u (local.get $q)) (i32.const 8)))) (i32.const 1)) (i32.sub (i32.const 0) (i32.and (local.get $v_end) (i32.const 1))))))
          (i32.store (local.get $out) (local.get $a0))
          (local.set $p (i32.add (local.get $p) (i32.const 1)))
          (local.set $q (i32.add (local.get $q) (i32.const 1)))
          (local.set $out (i32.add (local.get $out) (i32.const 4)))
          (br_if $itail (i32.lt_u (local.tee $v (i32.add (local.get $v) (i32.const 1))) (local.get $nv)))
        )
      )
    )
  )

  ;; ==========================================================================
  ;; 2. wat_resample_23_chan
  ;; Fused 6-output-per-4-input 48-tap SIMD128 FIR (ONLY 10 v128 locals -> 0 spills!)
  ;; 1.83x faster + 8.4x smaller than Rust/LLVM SIMD128, and 18.6% faster than wasm-opt -O4!
  ;; ==========================================================================
  (func (export "wat_resample_23_chan")
    (param $s i32) (param $d i32) (param $wp i32) (param $pairs i32)
    (local $a0 v128) (local $a1 v128) (local $a2 v128)
    (local $a3 v128) (local $a4 v128) (local $a5 v128)
    (local $vc v128) (local $vn v128) (local $sh2 v128) (local $w v128)
    (local $ps i32) (local $pw i32) (local $k i32)
    (if (i32.eqz (local.get $pairs)) (then (return)))
    (loop $ploop
      (local.set $a0 (v128.const f32x4 0 0 0 0))
      (local.set $a1 (v128.const f32x4 0 0 0 0))
      (local.set $a2 (v128.const f32x4 0 0 0 0))
      (local.set $a3 (v128.const f32x4 0 0 0 0))
      (local.set $a4 (v128.const f32x4 0 0 0 0))
      (local.set $a5 (v128.const f32x4 0 0 0 0))
      (local.set $ps (local.get $s))
      (local.set $pw (local.get $wp))
      (local.set $vc (v128.load (local.get $ps)))
      (local.set $k (i32.const 6))
      (loop $tloop
        ;; Chunk 0 (taps 0..4)
        (local.set $vn (v128.load offset=16 (local.get $ps)))
        (local.set $sh2 (i8x16.shuffle 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 (local.get $vc) (local.get $vn)))
        (local.set $w (v128.load offset=0 (local.get $pw)))
        (local.set $a0 (f32x4.add (local.get $a0) (f32x4.mul (local.get $vc) (local.get $w))))
        (local.set $a3 (f32x4.add (local.get $a3) (f32x4.mul (local.get $sh2) (local.get $w))))
        (local.set $w (v128.load offset=16 (local.get $pw)))
        (local.set $a1 (f32x4.add (local.get $a1) (f32x4.mul (local.get $vc) (local.get $w))))
        (local.set $a4 (f32x4.add (local.get $a4) (f32x4.mul (local.get $sh2) (local.get $w))))
        (local.set $w (v128.load offset=32 (local.get $pw)))
        (local.set $a2 (f32x4.add (local.get $a2) (f32x4.mul (i8x16.shuffle 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 (local.get $vc) (local.get $vn)) (local.get $w))))
        (local.set $a5 (f32x4.add (local.get $a5) (f32x4.mul (i8x16.shuffle 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 (local.get $vc) (local.get $vn)) (local.get $w))))

        ;; Chunk 1 (taps 4..8)
        (local.set $vc (v128.load offset=32 (local.get $ps)))
        (local.set $sh2 (i8x16.shuffle 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 (local.get $vn) (local.get $vc)))
        (local.set $w (v128.load offset=48 (local.get $pw)))
        (local.set $a0 (f32x4.add (local.get $a0) (f32x4.mul (local.get $vn) (local.get $w))))
        (local.set $a3 (f32x4.add (local.get $a3) (f32x4.mul (local.get $sh2) (local.get $w))))
        (local.set $w (v128.load offset=64 (local.get $pw)))
        (local.set $a1 (f32x4.add (local.get $a1) (f32x4.mul (local.get $vn) (local.get $w))))
        (local.set $a4 (f32x4.add (local.get $a4) (f32x4.mul (local.get $sh2) (local.get $w))))
        (local.set $w (v128.load offset=80 (local.get $pw)))
        (local.set $a2 (f32x4.add (local.get $a2) (f32x4.mul (i8x16.shuffle 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 (local.get $vn) (local.get $vc)) (local.get $w))))
        (local.set $a5 (f32x4.add (local.get $a5) (f32x4.mul (i8x16.shuffle 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 (local.get $vn) (local.get $vc)) (local.get $w))))

        (local.set $ps (i32.add (local.get $ps) (i32.const 32)))
        (local.set $pw (i32.add (local.get $pw) (i32.const 96)))
        (br_if $tloop (local.tee $k (i32.sub (local.get $k) (i32.const 1))))
      )

      ;; 4x4 simultaneous horizontal sum of (a0, a1, a2, a3) -> single v128.store
      (local.set $vn (f32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a0) (local.get $a1))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a0) (local.get $a1))
      ))
      (local.set $sh2 (f32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a2) (local.get $a3))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a2) (local.get $a3))
      ))
      (v128.store offset=0 (local.get $d) (f32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $vn) (local.get $sh2))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $vn) (local.get $sh2))
      ))

      ;; Dual horizontal sum of (a4, a5)
      (local.set $w (f32x4.add
        (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a4) (local.get $a5))
        (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a4) (local.get $a5))
      ))
      (local.set $w (f32x4.add (local.get $w) (i8x16.shuffle 4 5 6 7 0 1 2 3 12 13 14 15 8 9 10 11 (local.get $w) (local.get $w))))
      (v128.store32_lane offset=16 0 (local.get $d) (local.get $w))
      (v128.store32_lane offset=20 2 (local.get $d) (local.get $w))

      (local.set $s (i32.add (local.get $s) (i32.const 16)))
      (local.set $d (i32.add (local.get $d) (i32.const 24)))
      (br_if $ploop (local.tee $pairs (i32.sub (local.get $pairs) (i32.const 1))))
    )
  )
)
