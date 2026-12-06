---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch25-performance/","dg-note-properties":{}}
---


# 25장 성능 측정과 최적화

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 최적화 전에 무엇을, 어떻게 측정해야 하는지 설명할 수 있다.
> - `criterion`으로 통계적으로 의미 있는 벤치마크를 작성하고 결과를 읽을 수 있다.
> - 프로파일러와 할당 계수기로 병목을 찾을 수 있다.
> - 불필요한 할당을 찾아 줄이는 대표적인 기법(버퍼 재사용, 용량 예약, `Cow`)을 쓸 수 있다.
> - 메모리 배치(크기, 정렬, 채움, 니치)를 이해하고, 캐시 친화적인 데이터 배치(SoA, 순회 순서)를 고를 수 있다.
> - 릴리스 프로필의 최적화 옵션을 상황에 맞게 설정할 수 있다.
> - 컴파일러의 자동 벡터화(SIMD)를 돕는 코드를 쓸 수 있다.

이 책의 여러 장에서 "25장에서 측정한다"고 미뤄 둔 질문들이 있습니다. 16장에서는 이터레이터가 손으로 쓴 반복문만큼 빠르다고 했고, 10장에서는 `HashMap`의 기본 해시 함수가 안전하지만 가장 빠르지는 않다고 했으며, 10장과 20장에서는 `format!`보다 `write!`가 할당이 적다고 했습니다. 이 장에서 그 주장들을 **실제로 측정합니다.**

Rust는 빠른 언어로 알려져 있지만, Rust로 썼다고 저절로 빠르지는 않습니다. 불필요한 할당, 캐시를 무시한 데이터 배치, 디버그 빌드로 한 측정은 어느 언어에서나 성능을 망칩니다. 반대로 Rust는 성능에 영향을 주는 결정들, 즉 할당, 복사, 메모리 배치, 디스패치 방식을 코드에 드러내므로, 무엇이 비용을 만드는지 찾고 고치기가 비교적 쉽습니다.

이 장의 예제 코드는 `code/ch25-performance`에 있습니다. 벤치마크 결과는 필자의 작업 환경(가상 머신, CPU 코어 1개)에서 측정한 값이며, 여러분의 컴퓨터에서는 절대값이 다를 것입니다. 중요한 것은 **같은 환경에서 잰 값들 사이의 비율**입니다.

## 25.1 측정 없이는 최적화도 없다

도널드 커누스(Donald Knuth)의 유명한 문장 "섣부른 최적화는 모든 악의 근원이다"는 종종 "최적화하지 마라"로 오해되지만, 원래 문장은 이렇게 이어집니다. "...그러나 그 결정적인 3%의 기회를 놓쳐서는 안 된다." 핵심은 **어디가 그 3%인지 측정으로 찾으라**는 것입니다. 프로그래머의 직관은 병목의 위치를 맞히는 데 놀라울 정도로 서툽니다.

최적화 작업은 다음 순서를 따릅니다.

1. **목표를 정합니다.** "빠르게"가 아니라 "요청 하나를 10ms 안에", "1GB 파일을 30초 안에"처럼 숫자로 정합니다. 목표를 이미 만족한다면 최적화할 필요가 없습니다.
2. **현실적인 입력으로 측정합니다.** 실제 데이터의 크기와 분포를 쓰십시오. 원소 10개로 잰 결과는 원소 100만 개에서 의미가 없습니다.
3. **프로파일러로 병목을 찾습니다.** 전체 시간의 대부분을 쓰는 곳을 찾습니다(25.3절).
4. **병목만 고칩니다.** 전체 시간의 1%를 쓰는 함수를 두 배 빠르게 해도 전체는 0.5% 빨라질 뿐입니다(암달의 법칙).
5. **다시 측정합니다.** 고친 것이 실제로 빨라졌는지, 다른 곳이 느려지지 않았는지 확인합니다. 20장의 테스트로 결과가 여전히 올바른지도 확인합니다.

그리고 언제나 **릴리스 빌드**로 측정하십시오. 1장에서 말했듯이 디버그 빌드는 최적화를 하지 않고, 정수 오버플로 검사 같은 추가 검사를 합니다. 간단한 반복문 하나로 비교해 보면 필자의 환경에서 디버그 빌드는 159ms, 릴리스 빌드는 65ms였고, 이터레이터 사슬처럼 인라인에 기대는 코드는 차이가 열 배를 넘기도 합니다. 디버그 빌드에서 잰 값으로 내린 결론은 대부분 틀립니다.

## 25.2 criterion 벤치마크

20장에서 `Instant`와 `black_box`로 만든 간단한 측정은 결과가 얼마나 흔들리는지, 두 측정의 차이가 우연인지를 알려 주지 못했습니다. **`criterion`** 은 이 문제를 해결하는 Rust의 사실상 표준 벤치마크 도구입니다. 예열, 수십 번의 표본 측정, 이상치 탐지, 신뢰 구간 계산, 이전 실행과의 비교를 자동으로 합니다.

`Cargo.toml`에 개발 의존성과 벤치마크 대상을 추가합니다.

```toml
[dev-dependencies]
criterion = { version = ">=0.5, <0.9", default-features = false }

[[bench]]
name = "hotspots"   # benches/hotspots.rs
harness = false     # use criterion's main instead of the built-in test harness
```

버전을 범위로 적은 것은 19장에서 말한 MSRV 인식 해석기 때문입니다. 이 책의 최소 지원 버전인 1.85에서 빌드되는 가장 최신 버전(작성 시점에 0.7)을 Cargo가 골라 줍니다. `default-features = false`는 그래프 생성과 `rayon` 의존성을 꺼서 빌드를 가볍게 합니다.

**목록 25-1** 벤치마크 (`code/ch25-performance/benches/hotspots.rs`)

```rust,ignore
//! 25장의 벤치마크. 실행: cargo bench -p ch25-performance
//! 하나만: cargo bench -p ch25-performance -- strings

use ch25_performance::*;
use criterion::{BenchmarkId, Criterion, Throughput, criterion_group, criterion_main};
use std::hint::black_box;
use std::time::Duration;

fn strings(c: &mut Criterion) {
    let items: Vec<(String, u32)> = (0..1000).map(|i| (format!("item-{i}"), i)).collect();
    let items: Vec<(&str, u32)> = items.iter().map(|(s, n)| (s.as_str(), *n)).collect();
    let mut g = c.benchmark_group("strings");
    g.bench_function("format", |b| b.iter(|| report_format(black_box(&items))));
    g.bench_function("write", |b| b.iter(|| report_write(black_box(&items))));
    g.bench_function("with_capacity", |b| b.iter(|| report_with_capacity(black_box(&items))));
    g.finish();
}

fn hashing(c: &mut Criterion) {
    let keys: Vec<u32> = (0..100_000u32).map(|i| i.wrapping_mul(2_654_435_761) % 10_000).collect();
    let mut g = c.benchmark_group("hashing");
    g.throughput(Throughput::Elements(keys.len() as u64));
    g.bench_function("siphash", |b| b.iter(|| count_std(black_box(&keys))));
    g.bench_function("fxhash", |b| b.iter(|| count_fx(black_box(&keys))));
    g.finish();
}

fn layout(c: &mut Criterion) {
    let ps: Vec<Particle> = (0..100_000).map(|i| Particle { mass: i as f32, ..Default::default() }).collect();
    let soa = Particles::from_aos(&ps);
    let mut g = c.benchmark_group("layout");
    g.bench_function("aos_total_mass", |b| b.iter(|| total_mass_aos(black_box(&ps))));
    g.bench_function("soa_total_mass", |b| b.iter(|| total_mass_soa(black_box(&soa))));

    let n = 1024;
    let m: Vec<f64> = (0..n * n).map(|i| i as f64).collect();
    g.bench_function("matrix_rows", |b| b.iter(|| sum_rows(black_box(&m), n)));
    g.bench_function("matrix_cols", |b| b.iter(|| sum_cols(black_box(&m), n)));
    g.finish();
}

fn simd(c: &mut Criterion) {
    let mut g = c.benchmark_group("sum_f32");
    for size in [1_000usize, 100_000] {
        let xs: Vec<f32> = (0..size).map(|i| (i % 13) as f32).collect();
        g.throughput(Throughput::Elements(size as u64));
        g.bench_with_input(BenchmarkId::new("naive", size), &xs, |b, xs| b.iter(|| sum_f32_naive(black_box(xs))));
        g.bench_with_input(BenchmarkId::new("lanes", size), &xs, |b, xs| b.iter(|| sum_f32_lanes(black_box(xs))));
    }
    g.finish();
}

fn config() -> Criterion {
    // Shorter than the defaults so the whole suite finishes in about a minute.
    Criterion::default().warm_up_time(Duration::from_millis(300)).measurement_time(Duration::from_secs(1)).sample_size(30)
}

criterion_group! {
    name = benches;
    config = config();
    targets = strings, hashing, layout, simd
}

// Exercises: run with `cargo bench -p ch25-performance -- exercises`
mod exercises {
    use ch25_performance::solutions::*;
    use criterion::Criterion;
    use std::hint::black_box;

    pub fn run(c: &mut Criterion) {
        let mut g = c.benchmark_group("exercises");
        let text = "the quick brown fox jumps over the lazy dog The End ".repeat(2000);
        g.bench_function("normalize_naive", |b| b.iter(|| normalize_naive(black_box(&text))));
        g.bench_function("normalize_fast", |b| b.iter(|| normalize_fast(black_box(&text))));
        g.bench_function("top_words_baseline", |b| b.iter(|| top_words_baseline(black_box(&text), 3)));
        g.bench_function("top_words_fast", |b| b.iter(|| top_words_fast(black_box(&text), 3)));

        let mut bodies: Vec<Body> = (0..100_000).map(|i| Body { x: i as f32, vx: 1.0, vy: 1.0, ..Default::default() }).collect();
        let mut soa = Bodies::from_aos(&bodies);
        g.bench_function("step_aos", |b| b.iter(|| step_aos(black_box(&mut bodies), 0.01)));
        g.bench_function("step_soa", |b| b.iter(|| black_box(&mut soa).step(0.01)));

        let n = 256;
        let a: Vec<f64> = (0..n * n).map(|i| (i % 7) as f64).collect();
        let bm: Vec<f64> = (0..n * n).map(|i| (i % 5) as f64).collect();
        g.bench_function("matmul_ijk_256", |b| b.iter(|| matmul_ijk(black_box(&a), black_box(&bm), n)));
        g.bench_function("matmul_ikj_256", |b| b.iter(|| matmul_ikj(black_box(&a), black_box(&bm), n)));
        g.finish();
    }
}

criterion_group! {
    name = exercise_benches;
    config = config();
    targets = exercises::run
}

criterion_main!(benches, exercise_benches);
```

비교 대상 함수들은 라이브러리(`src/lib.rs`)에 두고, 각 쌍이 같은 결과를 내는지 단위 테스트로 확인합니다. **빠르지만 틀린 코드는 쓸모가 없으므로**, 벤치마크하는 모든 최적화에는 동등성 테스트가 따라야 합니다.

**목록 25-2** 비교 대상 구현들 (`code/ch25-performance/src/lib.rs`)

```rust,ignore
//! # 25장 성능 측정과 최적화
//!
//! 벤치마크(`benches/hotspots.rs`)가 비교하는 구현들. 각 쌍은 테스트로 결과가 같음을 확인한다.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::hash::{BuildHasherDefault, Hasher};

pub mod alloc_counter;
pub mod mistakes;
pub mod solutions;

// ---------------------------------------------------------------------------
// 25.2 문자열 만들기: 할당 횟수가 다른 세 가지 방법
// ---------------------------------------------------------------------------

/// 줄마다 `format!`으로 임시 String을 만들어 이어 붙인다.
pub fn report_format(items: &[(&str, u32)]) -> String {
    let mut out = String::new();
    for (name, qty) in items {
        out += &format!("{name}: {qty}\n");
    }
    out
}

/// `write!`로 바로 버퍼에 쓴다. 임시 String이 없다.
pub fn report_write(items: &[(&str, u32)]) -> String {
    let mut out = String::new();
    for (name, qty) in items {
        writeln!(out, "{name}: {qty}").unwrap();
    }
    out
}

/// 필요한 크기를 대략 계산해 한 번에 할당한다.
pub fn report_with_capacity(items: &[(&str, u32)]) -> String {
    let estimate: usize = items.iter().map(|(n, _)| n.len() + 2 + 10 + 1).sum();
    let mut out = String::with_capacity(estimate);
    for (name, qty) in items {
        writeln!(out, "{name}: {qty}").unwrap();
    }
    out
}

// ---------------------------------------------------------------------------
// 25.2 해시 함수: 표준 SipHash와 빠르지만 DoS에 약한 FxHash
// ---------------------------------------------------------------------------

/// rustc가 내부에서 쓰는 FxHash와 같은 알고리즘. 외부 입력을 키로 쓰면 안 된다(10장).
#[derive(Default, Clone, Copy)]
pub struct FxHasher {
    hash: u64,
}

const SEED: u64 = 0x51_7c_c1_b7_27_22_0a_95;

impl FxHasher {
    #[inline]
    fn add(&mut self, word: u64) {
        self.hash = (self.hash.rotate_left(5) ^ word).wrapping_mul(SEED);
    }
}

impl Hasher for FxHasher {
    #[inline]
    fn write(&mut self, bytes: &[u8]) {
        let mut chunks = bytes.chunks_exact(8);
        for c in &mut chunks {
            self.add(u64::from_le_bytes(c.try_into().unwrap()));
        }
        for &b in chunks.remainder() {
            self.add(u64::from(b));
        }
    }
    #[inline]
    fn write_u64(&mut self, n: u64) {
        self.add(n);
    }
    #[inline]
    fn write_u32(&mut self, n: u32) {
        self.add(u64::from(n));
    }
    #[inline]
    fn write_usize(&mut self, n: usize) {
        self.add(n as u64);
    }
    #[inline]
    fn finish(&self) -> u64 {
        self.hash
    }
}

pub type FxHashMap<K, V> = HashMap<K, V, BuildHasherDefault<FxHasher>>;

pub fn count_std(keys: &[u32]) -> HashMap<u32, u32> {
    let mut m = HashMap::new();
    for &k in keys {
        *m.entry(k).or_insert(0) += 1;
    }
    m
}

pub fn count_fx(keys: &[u32]) -> FxHashMap<u32, u32> {
    let mut m = FxHashMap::default();
    for &k in keys {
        *m.entry(k).or_insert(0) += 1;
    }
    m
}

// ---------------------------------------------------------------------------
// 25.5 데이터 배치: 구조체의 배열(AoS)과 배열의 구조체(SoA)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default)]
pub struct Particle {
    pub pos: [f32; 3],
    pub vel: [f32; 3],
    pub mass: f32,
    pub charge: f32,
    pub id: u64,
    pub flags: u64,
}

#[derive(Debug, Default, Clone)]
pub struct Particles {
    pub pos_x: Vec<f32>,
    pub pos_y: Vec<f32>,
    pub pos_z: Vec<f32>,
    pub mass: Vec<f32>,
}

impl Particles {
    pub fn from_aos(ps: &[Particle]) -> Self {
        let mut s = Particles::default();
        for p in ps {
            s.pos_x.push(p.pos[0]);
            s.pos_y.push(p.pos[1]);
            s.pos_z.push(p.pos[2]);
            s.mass.push(p.mass);
        }
        s
    }
}

/// 질량만 필요한데 입자 전체(48바이트)를 메모리에서 읽어 온다.
pub fn total_mass_aos(ps: &[Particle]) -> f32 {
    ps.iter().map(|p| p.mass).sum()
}

/// 질량 배열(4바이트씩 연속)만 읽는다.
pub fn total_mass_soa(ps: &Particles) -> f32 {
    ps.mass.iter().sum()
}

/// 행 우선으로 저장된 n×n 행렬을 행 순서로 더한다(메모리 순서와 같음).
pub fn sum_rows(m: &[f64], n: usize) -> f64 {
    let mut s = 0.0;
    for r in 0..n {
        for c in 0..n {
            s += m[r * n + c];
        }
    }
    s
}

/// 같은 행렬을 열 순서로 더한다(매번 n칸씩 건너뜀).
pub fn sum_cols(m: &[f64], n: usize) -> f64 {
    let mut s = 0.0;
    for c in 0..n {
        for r in 0..n {
            s += m[r * n + c];
        }
    }
    s
}

// ---------------------------------------------------------------------------
// 25.7 SIMD 맛보기: 컴파일러가 벡터화할 수 있게 돕기
// ---------------------------------------------------------------------------

/// 부동소수점 덧셈은 결합 법칙이 성립하지 않으므로 컴파일러가 순서를 바꿀 수 없다.
/// 그래서 이 반복문은 한 번에 하나씩 더하는 코드로 남는다.
pub fn sum_f32_naive(xs: &[f32]) -> f32 {
    let mut s = 0.0;
    for &x in xs {
        s += x;
    }
    s
}

/// 누산기 8개로 나눠 더하면 순서를 바꾸는 것이 "우리의 결정"이 되므로,
/// 컴파일러가 8개를 한 번에 처리하는 SIMD 명령을 쓸 수 있다.
pub fn sum_f32_lanes(xs: &[f32]) -> f32 {
    let mut acc = [0.0f32; 8];
    let mut chunks = xs.chunks_exact(8);
    for c in &mut chunks {
        for i in 0..8 {
            acc[i] += c[i];
        }
    }
    let tail: f32 = chunks.remainder().iter().sum();
    acc.iter().sum::<f32>() + tail
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_are_identical() {
        let items = [("apple", 3), ("kiwi", 12), ("fig", 0)];
        let a = report_format(&items);
        assert_eq!(a, "apple: 3\nkiwi: 12\nfig: 0\n");
        assert_eq!(a, report_write(&items));
        assert_eq!(a, report_with_capacity(&items));
    }

    #[test]
    fn hash_maps_agree() {
        let keys: Vec<u32> = (0..10_000).map(|i| (i * 7919) % 1000).collect();
        let a = count_std(&keys);
        let b = count_fx(&keys);
        assert_eq!(a.len(), b.len());
        for (k, v) in &a {
            assert_eq!(b[k], *v);
        }
    }

    #[test]
    fn layouts_agree() {
        let ps: Vec<Particle> = (0..1000).map(|i| Particle { mass: i as f32 * 0.5, ..Default::default() }).collect();
        assert_eq!(total_mass_aos(&ps), total_mass_soa(&Particles::from_aos(&ps)));
        assert_eq!(std::mem::size_of::<Particle>(), 48);
        let n = 64;
        let m: Vec<f64> = (0..n * n).map(|i| i as f64).collect();
        assert_eq!(sum_rows(&m, n), sum_cols(&m, n));
    }

    #[test]
    fn lane_sum_is_close() {
        let xs: Vec<f32> = (0..10_001).map(|i| (i % 7) as f32 * 0.25).collect();
        let (a, b) = (sum_f32_naive(&xs), sum_f32_lanes(&xs));
        // Same numbers, different order of additions: equal up to rounding.
        assert!((a - b).abs() <= a.abs() * 1e-6, "{a} vs {b}");
    }
}
```

`cargo bench -p ch25-performance`의 결과 중 일부는 다음과 같습니다.

```text
strings/format          time:   [61.350 µs 63.109 µs 65.307 µs]
strings/write           time:   [28.788 µs 29.030 µs 29.308 µs]
strings/with_capacity   time:   [28.771 µs 29.678 µs 30.806 µs]
hashing/siphash         time:   [1.0188 ms 1.0268 ms 1.0370 ms]
                        thrpt:  [96.433 Melem/s 97.385 Melem/s 98.155 Melem/s]
hashing/fxhash          time:   [317.60 µs 318.58 µs 319.75 µs]
                        thrpt:  [312.75 Melem/s 313.90 Melem/s 314.86 Melem/s]
```

### 결과 읽기

`time:` 줄의 세 숫자는 **95% 신뢰 구간의 하한, 추정값, 상한**입니다. `strings/format`은 약 63µs이며 진짜 값은 61~65µs 사이에 있을 가능성이 높다는 뜻입니다. 두 결과의 구간이 겹치지 않으면 차이가 의미 있다고 볼 수 있습니다. `write`와 `with_capacity`는 구간이 겹치므로 **이 측정으로는 둘을 구별할 수 없습니다.** `throughput`을 설정하면 `thrpt:` 줄에 초당 처리량도 표시됩니다.

벤치마크를 다시 실행하면 criterion은 이전 결과와 비교해 `change: [-3.1% -1.2% +0.4%] (p = 0.21 > 0.05) No change in performance detected.` 같은 줄을 덧붙입니다. 코드를 고친 뒤 개선되었는지, 다른 변경이 성능을 떨어뜨리지 않았는지 확인하는 데 유용합니다.

### 측정이 보여 준 것

- **`format!` 대 `write!`**: 줄마다 임시 `String`을 만드는 `format!`이 두 배 이상 느렸습니다. 10장에서 설명한 차이가 숫자로 확인되었습니다. 반면 미리 용량을 예약한 `with_capacity`는 `write!`와 차이를 구별할 수 없었습니다. 다음 절에서 보듯이 할당 횟수는 12번에서 1번으로 크게 줄었지만, 이 크기에서는 그 차이가 시간에 거의 드러나지 않은 것입니다. **할당 횟수와 시간은 다른 지표**이며, 최적화의 근거는 목표한 지표여야 합니다.
- **SipHash 대 FxHash**: 같은 정수 키 10만 개를 세는 데 FxHash가 약 3.2배 빨랐습니다. 10장에서 말한 "안전성의 대가"가 이 정도입니다. FxHash는 공격자가 충돌하는 키를 쉽게 만들 수 있으므로, **외부 입력을 키로 쓰는 맵에는 쓰면 안 됩니다.** 컴파일러 내부처럼 키를 신뢰할 수 있는 곳에서 씁니다. 예제의 `FxHasher`는 `rustc-hash` 크레이트의 알고리즘을 그대로 옮긴 것이며, 실무에서는 그 크레이트를 쓰십시오. 11장의 타입 매개변수 기본값 덕분에 `HashMap<K, V, BuildHasherDefault<FxHasher>>`처럼 해시 함수만 바꿔 끼울 수 있습니다.

### 좋은 벤치마크의 조건

- **`black_box`로 입력과 출력을 감쌉니다.** 20장에서 본 대로, 입력이 상수면 컴파일러가 결과를 미리 계산하고, 결과를 쓰지 않으면 계산 자체를 지울 수 있습니다. criterion의 `b.iter(|| ...)`는 클로저의 반환값을 자동으로 `black_box`에 넘기지만, 입력은 직접 감싸야 합니다.
- **준비 작업은 측정 밖에서 합니다.** 입력 데이터는 `b.iter` 밖에서 만듭니다. 측정할 작업이 입력을 소비한다면 `iter_batched`로 매 반복마다 새 입력을 준비합니다.
- **여러 크기로 잽니다.** 예제의 `sum_f32` 그룹처럼 `BenchmarkId`로 크기별 결과를 나란히 보면, 작은 입력에서는 빠르지만 큰 입력에서 느려지는 알고리즘을 찾을 수 있습니다.
- **조용한 환경에서 잽니다.** 다른 프로그램이 CPU를 쓰고 있으면 결과가 흔들립니다. 노트북은 전원을 연결하고, CI의 공유 머신에서 잰 결과는 참고만 하십시오.

> **참고**: 표준 라이브러리에도 `#[bench]` 속성이 있지만 아직 불안정(nightly 전용)합니다. criterion 외에 `divan`도 간결한 문법으로 인기를 얻고 있습니다.

## 25.3 프로파일링 도구

벤치마크는 "이 함수가 얼마나 걸리는가"에 답하고, **프로파일러**는 "프로그램이 어디에서 시간을 쓰는가"에 답합니다. 최적화할 함수를 고르기 전에 프로파일러로 병목을 찾으십시오.

| 도구 | 플랫폼 | 하는 일 |
|---|---|---|
| `perf` | Linux | 표본 추출 프로파일러. `perf record`, `perf report` |
| `cargo flamegraph` | Linux, macOS | `perf`/`dtrace` 결과로 불꽃 그래프(flame graph) 생성 |
| `samply` | Linux, macOS, Windows | 표본 추출 결과를 Firefox Profiler로 보여 줌 |
| Instruments | macOS | Xcode의 Time Profiler, Allocations |
| Visual Studio, VTune | Windows | 통합 프로파일러 |
| `heaptrack`, `dhat` | Linux / 모든 플랫폼(크레이트) | 할당 위치와 횟수 추적 |
| `tokio-console` | 모든 플랫폼 | 비동기 태스크별 실행 시간과 대기 시간(23장) |

표본 추출 프로파일러는 프로그램을 일정한 간격(예: 초당 수천 번)으로 멈춰 그 순간의 호출 스택을 기록합니다. 어떤 함수가 스택에 자주 나타날수록 그 함수에서 시간을 많이 쓴 것입니다. **불꽃 그래프**는 이 스택들을 겹쳐 그린 그림으로, 가로 폭이 넓은 막대가 시간을 많이 쓴 함수입니다.

프로파일링에는 두 가지 준비가 필요합니다.

```toml
[profile.release]
debug = "line-tables-only"   # function names and line numbers in the profile
```

릴리스 빌드에 디버그 정보(줄 번호 정도)를 넣어야 프로파일에 함수 이름이 제대로 나옵니다. 최적화 수준에는 영향을 주지 않습니다. 그리고 인라인된 함수는 호출한 함수에 합쳐져 보인다는 점을 기억하십시오. 16장에서 본 이터레이터 사슬은 프로파일에서 하나의 함수로 보입니다.

### 프로파일러 없이 할당 세기

이 책의 작업 환경에는 `perf`가 없었으므로, 표준 라이브러리만으로 할 수 있는 측정 하나를 소개합니다. **전역 할당자(global allocator)를 바꿔 할당 횟수를 세는** 것입니다.

**목록 25-3** 할당 횟수를 세는 전역 할당자 (`code/ch25-performance/src/alloc_counter.rs`)

````rust,ignore
//! 할당 횟수를 세는 전역 할당자. 프로파일러 없이도 "이 코드가 몇 번 할당하는가"를 잴 수 있다.
//!
//! 쓰려면 바이너리나 테스트 크레이트에서 한 번 등록한다.
//!
//! ```ignore
//! #[global_allocator]
//! static ALLOC: ch25_performance::alloc_counter::Counting = ch25_performance::alloc_counter::Counting;
//! ```

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering};

static ALLOCATIONS: AtomicUsize = AtomicUsize::new(0);
static BYTES: AtomicUsize = AtomicUsize::new(0);

pub struct Counting;

// SAFETY: every call is forwarded unchanged to the system allocator;
// we only add two relaxed counter updates.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
        BYTES.fetch_add(layout.size(), Ordering::Relaxed);
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
        BYTES.fetch_add(new_size, Ordering::Relaxed);
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

/// 클로저를 실행하는 동안 일어난 (할당 횟수, 할당 바이트 수).
/// 다른 스레드의 할당도 함께 세므로, 테스트는 스레드 하나에서 실행해야 정확하다.
pub fn measure<R>(f: impl FnOnce() -> R) -> (R, usize, usize) {
    let (a0, b0) = (ALLOCATIONS.load(Ordering::Relaxed), BYTES.load(Ordering::Relaxed));
    let r = f();
    let (a1, b1) = (ALLOCATIONS.load(Ordering::Relaxed), BYTES.load(Ordering::Relaxed));
    (r, a1 - a0, b1 - b0)
}
````

`GlobalAlloc` 트레이트를 구현한 타입을 `#[global_allocator]`로 등록하면, 프로그램의 모든 힙 할당(`Box`, `Vec`, `String` 등)이 그 타입을 거칩니다. `Counting`은 호출을 시스템 할당자에 그대로 넘기면서 횟수와 바이트 수만 셉니다. `unsafe impl`과 `unsafe fn`은 27장에서 배울 내용입니다. 할당자는 잘못 구현하면 메모리 안전성을 깨뜨릴 수 있으므로 컴파일러가 검증할 수 없는 약속을 요구하는데, 여기서는 시스템 할당자에 위임하기만 하므로 그 약속이 쉽게 지켜집니다(`// SAFETY:` 주석).

**예제 25-1** 할당 횟수 세기 (`code/ch25-performance/examples/ex01_alloc_count.rs`)

```rust,ignore
//! 예제 25-1: 할당 횟수 세기.
//! 실행: cargo run --release -p ch25-performance --example ex01_alloc_count

use ch25_performance::alloc_counter::{Counting, measure};
use ch25_performance::{report_format, report_with_capacity, report_write};

#[global_allocator]
static ALLOC: Counting = Counting;

fn main() {
    let names: Vec<String> = (0..1000).map(|i| format!("item-{i}")).collect();
    let items: Vec<(&str, u32)> = names.iter().map(|s| (s.as_str(), 7)).collect();

    for (label, f) in [
        ("format!", report_format as fn(&[(&str, u32)]) -> String),
        ("write!", report_write),
        ("with_capacity", report_with_capacity),
    ] {
        let (out, allocs, bytes) = measure(|| f(&items));
        println!("{label:<14} {allocs:>5} allocations, {bytes:>7} bytes requested, output {} bytes", out.len());
    }

    // Reusing one buffer across calls: allocations drop to zero once it is large enough.
    let mut buf = String::new();
    let (_, first, _) = measure(|| {
        buf.clear();
        for (n, q) in &items {
            use std::fmt::Write;
            writeln!(buf, "{n}: {q}").unwrap();
        }
    });
    let (_, second, _) = measure(|| {
        buf.clear();
        for (n, q) in &items {
            use std::fmt::Write;
            writeln!(buf, "{n}: {q}").unwrap();
        }
    });
    println!("reused buffer: first call {first} allocations, second call {second}");
}
```

```text
format!         2012 allocations,   64950 bytes requested, output 11890 bytes
write!            12 allocations,   32760 bytes requested, output 11890 bytes
with_capacity      1 allocations,   20890 bytes requested, output 11890 bytes
reused buffer: first call 12 allocations, second call 0
```

천 줄짜리 보고서를 만드는 데 `format!` 방식은 2012번(줄마다 임시 문자열과 그것의 증가, 그리고 결과 버퍼의 증가), `write!` 방식은 12번(결과 버퍼가 두 배씩 자라는 횟수, 10장), 용량을 예약하면 1번 할당했습니다. 버퍼를 재사용하면 두 번째 호출부터는 **할당이 0번**입니다.

이 계수기는 `tests/alloc.rs`에서 **테스트로도** 쓰입니다. "이 함수는 할당을 한 번만 한다"는 성능 요구 사항을 20장의 테스트로 고정해 두면, 나중에 누군가 무심코 `clone()`을 추가했을 때 테스트가 알려 줍니다. 할당 횟수는 시간과 달리 **결정적**이어서 테스트하기 좋습니다.

## 25.4 할당 줄이기

힙 할당은 그 자체로 비용(할당자의 탐색과 동기화)이 들고, 흩어진 메모리를 만들어 캐시 효율을 떨어뜨립니다. 핫 루프 안의 할당은 가장 흔한 성능 문제입니다. 지금까지 여러 장에서 본 기법을 정리합니다.

| 기법 | 예 | 장 |
|---|---|---|
| 용량 예약 | `Vec::with_capacity(n)`, `String::with_capacity(n)` | 10 |
| 버퍼 재사용 | 반복마다 `buf.clear()` 후 다시 쓰기 | 6, 10 |
| 임시 문자열 피하기 | `format!` 대신 `write!` | 10 |
| 빌리기 | `&str`, `&[T]`를 받고 돌려주기 | 5, 13 |
| 필요할 때만 소유 | `Cow<'_, str>` | 10 |
| 복제 대신 공유 | `Rc`, `Arc` | 17, 18 |
| 작은 컬렉션은 스택에 | `smallvec`, `arrayvec`, `[T; N]` | 11 |
| 할당자 바꾸기 | `mimalloc`, `jemalloc`을 `#[global_allocator]`로 | 이 장 |

연습 문제 1과 3이 이 기법들을 실제 코드에 적용합니다. 연습 문제 1에서 단어 목록을 정규화하는 함수는 단어마다 `to_lowercase()`로 새 `String`을 만들지만, 대부분의 단어는 이미 소문자입니다. 바꿀 필요가 없는 단어는 `Cow::Borrowed`로 빌려 주면 할당이 450여 번에서 한 자릿수로 줄고, 시간은 절반 가까이 줄어듭니다.

한 가지 주의할 점이 있습니다. **할당을 줄이는 코드는 대개 더 복잡합니다.** `Cow`는 라이프타임을 끌고 다니고(13장), 재사용 버퍼는 함수 시그니처를 바꾸며, `smallvec`은 의존성을 늘립니다. 프로파일러가 할당이 병목이라고 말할 때만 이런 복잡도를 받아들이십시오.

## 25.5 캐시 친화적인 데이터 배치

현대 CPU는 메모리보다 훨씬 빠릅니다. 메모리에서 값 하나를 읽어 오는 데 수백 사이클이 걸리는 동안 CPU는 수백 개의 명령을 실행할 수 있습니다. 이 격차를 메우는 것이 **캐시**입니다. CPU는 메모리를 64바이트 단위의 **캐시 라인**으로 가져오고, 다음에 필요할 것 같은 라인을 미리 가져옵니다(프리페치). 그래서 **연속된 메모리를 차례로 읽는 코드가 압도적으로 빠릅니다.**

### 메모리 배치 들여다보기

**예제 25-2** 메모리 배치 들여다보기: 크기, 정렬, 채움, 니치 (`code/ch25-performance/examples/ex02_layout.rs`)

```rust
//! 예제 25-2: 메모리 배치 들여다보기 - 크기, 정렬, 채움, 니치.
//! 실행: cargo run -p ch25-performance --example ex02_layout

use std::mem::{align_of, size_of};
use std::num::NonZeroU32;

#[allow(dead_code)]
struct Unordered {
    a: u8,
    b: u64,
    c: u8,
    d: u32,
}

#[allow(dead_code)]
#[repr(C)] // C layout: fields stay in declaration order, with padding between them
struct UnorderedC {
    a: u8,
    b: u64,
    c: u8,
    d: u32,
}

#[allow(dead_code)]
#[repr(C)]
struct OrderedC {
    b: u64,
    d: u32,
    a: u8,
    c: u8,
}

#[allow(dead_code)]
enum Message {
    Quit,
    Move { x: i32, y: i32 },
    Write(String),
}

#[allow(dead_code)]
enum BigVariant {
    Small(u8),
    Huge([u8; 1024]),
}

#[allow(dead_code)]
enum BoxedVariant {
    Small(u8),
    Huge(Box<[u8; 1024]>),
}

fn row(name: &str, size: usize, align: usize) {
    println!("{name:<28} size {size:>4}  align {align}");
}

fn main() {
    row("Unordered (Rust layout)", size_of::<Unordered>(), align_of::<Unordered>());
    row("UnorderedC (#[repr(C)])", size_of::<UnorderedC>(), align_of::<UnorderedC>());
    row("OrderedC (#[repr(C)])", size_of::<OrderedC>(), align_of::<OrderedC>());
    println!();
    row("u32", size_of::<u32>(), align_of::<u32>());
    row("Option<u32>", size_of::<Option<u32>>(), align_of::<Option<u32>>());
    row("Option<NonZeroU32>", size_of::<Option<NonZeroU32>>(), align_of::<Option<NonZeroU32>>());
    row("Option<Box<u8>>", size_of::<Option<Box<u8>>>(), align_of::<Option<Box<u8>>>());
    println!();
    row("Message", size_of::<Message>(), align_of::<Message>());
    row("BigVariant", size_of::<BigVariant>(), align_of::<BigVariant>());
    row("BoxedVariant", size_of::<BoxedVariant>(), align_of::<BoxedVariant>());
}
```

```text
Unordered (Rust layout)      size   16  align 8
UnorderedC (#[repr(C)])      size   24  align 8
OrderedC (#[repr(C)])        size   16  align 8

u32                          size    4  align 4
Option<u32>                  size    8  align 4
Option<NonZeroU32>           size    4  align 4
Option<Box<u8>>              size    8  align 8

Message                      size   24  align 8
BigVariant                   size 1025  align 1
BoxedVariant                 size   16  align 8
```

- **정렬과 채움(padding).** 각 타입은 **정렬(alignment)** 요구 사항이 있어서, `u64`는 8의 배수 주소에 놓여야 합니다. `#[repr(C)]`는 필드를 선언 순서대로 배치하므로, `u8` 뒤에 `u64`가 오면 7바이트의 빈 공간(채움)이 생겨 24바이트가 됩니다. 같은 필드를 큰 것부터 선언하면(`OrderedC`) 16바이트입니다. **Rust의 기본 배치는 필드 순서를 자유롭게 바꾸므로** 자동으로 16바이트가 되었습니다(7장의 "더 깊이" 글상자).
- **니치.** `Option<u32>`는 태그 때문에 8바이트지만, 0이 될 수 없는 `NonZeroU32`의 `Option`은 0을 `None`으로 쓰므로 4바이트입니다(8장). 14장의 `TaskNumber`가 `NonZeroUsize`를 쓴 이유입니다.
- **큰 변형.** 열거형의 크기는 가장 큰 변형으로 정해지므로(8장), `BigVariant`는 `Small(u8)`일 때도 1025바이트를 차지합니다. 큰 변형을 `Box`에 담으면 16바이트가 됩니다(17장). 대부분의 값이 작은 변형인 열거형을 벡터에 많이 담는다면 큰 차이를 만듭니다. Clippy의 `large_enum_variant` 경고가 이것을 알려 줍니다.

### 구조체의 배열과 배열의 구조체

입자 시뮬레이션처럼 같은 구조체가 많이 있을 때, 데이터를 배치하는 방법은 두 가지입니다.

```text
AoS (Array of Structs)        Vec<Particle>
 [pos vel mass charge id flags][pos vel mass charge id flags][...]
                                 ↑ 질량만 필요해도 48바이트씩 읽는다

SoA (Struct of Arrays)        Particles { pos_x: Vec, ..., mass: Vec }
 mass: [m m m m m m m m m m m m m m m m ...]
                                 ↑ 필요한 4바이트만 연속으로 읽는다
```

```text
layout/aos_total_mass   time:   [173.75 µs 178.35 µs 183.85 µs]
layout/soa_total_mass   time:   [62.319 µs 62.557 µs 62.892 µs]
layout/matrix_rows      time:   [749.39 µs 765.17 µs 785.51 µs]
layout/matrix_cols      time:   [8.0682 ms 8.1628 ms 8.2752 ms]
```

입자 10만 개의 질량 합계를 구할 때, AoS는 캐시 라인 하나(64바이트)에 질량이 1개 남짓 들어 있지만 SoA는 16개가 들어 있습니다. 결과는 약 2.9배 차이였습니다. 같은 원리로, 행 우선으로 저장된 1024×1024 행렬을 **열 순서로** 더하면 매번 8KB씩 건너뛰어 읽게 되어 행 순서보다 **10배 이상** 느렸습니다. 계산량은 완전히 같은데도 말입니다.

SoA는 게임 엔진의 ECS(entity component system), 데이터 분석의 열 지향(columnar) 형식(Apache Arrow, Parquet)에서 쓰이는 배치입니다. 대신 "입자 하나"를 다루는 코드가 불편해지고, 모든 배열의 길이를 맞게 유지하는 책임이 생깁니다. 대부분의 접근이 **소수의 필드를 많은 원소에 대해** 읽는 패턴일 때 SoA를 고려하십시오. 연습 문제 2와 4가 이 원리를 적용합니다.

## 25.6 컴파일러 최적화 옵션

`Cargo.toml`의 프로필로 컴파일러의 최적화 방식을 조절합니다.

```toml
[profile.release]
opt-level = 3          # 0..3, "s" or "z" (optimize for size)
lto = "fat"            # link-time optimization across all crates
codegen-units = 1      # fewer units: better optimization, slower builds
panic = "abort"        # no unwinding tables (chapter 9)
strip = true           # remove symbols from the binary
debug = "line-tables-only"
```

| 옵션 | 효과 | 대가 |
|---|---|---|
| `opt-level = 3` | 릴리스의 기본값. 속도 최적화 | 없음 |
| `opt-level = "s"`/`"z"` | 크기 최적화 | 대개 약간 느려짐 |
| `lto = "thin"` / `"fat"` | 크레이트 경계를 넘는 인라인과 죽은 코드 제거 | 링크 시간 증가(fat은 크게) |
| `codegen-units = 1` | 크레이트 하나를 통째로 최적화 | 병렬 컴파일을 못 해 빌드가 느려짐 |
| `panic = "abort"` | 언와인딩 코드 제거 | `Drop`이 실행되지 않음, `catch_unwind` 불가(9장) |
| `strip = true` | 기호 제거 | 패닉 백트레이스에 함수 이름이 없음 |

21장의 웹 서버 바이너리로 크기를 재 보면 다음과 같습니다.

| 설정 | 크기 |
|---|---|
| 기본 릴리스 | 660 KB |
| `strip = true` | 485 KB |
| + `lto = true`, `codegen-units = 1`, `panic = "abort"` | 409 KB |
| + `opt-level = "z"` | 371 KB |

속도 측면에서 LTO와 `codegen-units = 1`은 보통 몇 퍼센트에서 수십 퍼센트까지 성능을 높이지만, 효과는 프로그램에 따라 크게 다르므로 **측정해서** 결정하십시오. 개발 중의 빌드 속도를 해치지 않도록 이 옵션들은 `[profile.release]`에만 두는 것이 일반적입니다.

### target-cpu

기본적으로 컴파일러는 해당 아키텍처의 **오래된 CPU에서도 동작하는** 명령만 씁니다. x86-64라면 2003년 수준의 명령 집합입니다. `RUSTFLAGS="-C target-cpu=native"`로 빌드하면 빌드하는 컴퓨터의 CPU가 지원하는 모든 명령(AVX2 등)을 쓰지만, 그 바이너리는 더 오래된 CPU에서 실행되지 않을 수 있습니다. 직접 운영하는 서버처럼 실행 환경이 정해져 있을 때 씁니다.

> **참고**: 같은 입력으로 프로그램을 실행해 얻은 실행 정보를 다시 컴파일러에 주는 **프로필 기반 최적화(PGO)** 는 분기 예측과 인라인 결정을 개선해 10% 이상의 효과를 내기도 합니다. `cargo-pgo` 도구가 그 과정을 도와줍니다. Rust 컴파일러 자체도 PGO로 빌드됩니다.

## 25.7 SIMD 맛보기

**SIMD(single instruction, multiple data)** 는 명령 하나로 여러 값을 한꺼번에 처리하는 CPU 기능입니다. 예를 들어 AVX2 명령은 `f32` 8개를 한 번에 더합니다. Rust에서 SIMD를 쓰는 방법은 세 가지입니다.

1. **자동 벡터화**: 컴파일러가 평범한 반복문을 SIMD 명령으로 바꿉니다. 가장 쉽고 이식성이 좋습니다.
2. **`std::simd`**: 이식 가능한 SIMD 타입(`f32x8` 등). 아직 불안정(nightly 전용)입니다.
3. **`std::arch`**: 플랫폼별 명령을 직접 호출하는 `unsafe` 함수들(`_mm256_add_ps` 등). 가장 강력하지만 플랫폼마다 따로 작성해야 합니다.

이 절에서는 1번, 즉 **컴파일러가 벡터화할 수 있게 돕는 법**을 봅니다.

```text
sum_f32/naive/100000    time:   [63.967 µs 65.967 µs 68.610 µs]
                        thrpt:  [1.4575 Gelem/s 1.5159 Gelem/s 1.5633 Gelem/s]
sum_f32/lanes/100000    time:   [7.7968 µs 7.8429 µs 7.8928 µs]
                        thrpt:  [12.670 Gelem/s 12.750 Gelem/s 12.826 Gelem/s]
```

`sum_f32_naive`(목록 25-2)는 평범한 합계 반복문인데, 컴파일러는 이것을 벡터화하지 **못합니다.** 2장에서 본 대로 부동소수점 덧셈은 결합 법칙이 성립하지 않으므로(`(a + b) + c ≠ a + (b + c)`), 더하는 순서를 바꾸면 결과가 달라질 수 있고, 컴파일러는 프로그램의 의미를 바꾸는 최적화를 할 수 없기 때문입니다.

`sum_f32_lanes`는 누산기 8개를 두고 원소를 번갈아 더한 뒤 마지막에 합칩니다. 더하는 순서를 바꾸는 결정을 **우리가 명시적으로** 내렸으므로, 컴파일러는 8개의 누산기를 SIMD 레지스터 하나로 처리할 수 있습니다. 결과는 약 **8.4배** 빨라졌습니다. 두 함수의 결과는 반올림 오차만큼 다를 수 있으므로, 테스트(`lane_sum_is_close`)는 정확한 같음 대신 상대 오차로 비교합니다.

정수 연산에는 이런 문제가 없으므로(정수 덧셈은 결합 법칙이 성립합니다), 정수 합계는 평범한 반복문이나 `iter().sum()`도 자동으로 벡터화됩니다. 벡터화를 돕는 일반적인 요령은 다음과 같습니다.

- **슬라이스와 이터레이터를 쓰십시오.** 범위 검사가 없어야 벡터화가 쉽습니다(16장). `chunks_exact`는 조각의 길이가 정확히 정해져 있다는 것을 컴파일러에게 알려 줍니다.
- **반복 사이의 의존성을 끊으십시오.** 이번 반복의 결과가 다음 반복의 입력이 되면 동시에 처리할 수 없습니다. 누산기를 여러 개로 나누는 것이 그 방법입니다.
- **데이터를 SoA로 두십시오.** 같은 종류의 값이 연속되어야 SIMD 레지스터에 한 번에 실을 수 있습니다.
- **생성된 코드를 확인하십시오.** Compiler Explorer(godbolt.org)에서 `vaddps`(AVX) 같은 SIMD 명령이 나오는지 보거나, `cargo asm` 도구를 씁니다.

## 25.8 흔한 실수

이 장의 실수들은 대부분 컴파일 오류가 아니라 **측정 방법의 실수**입니다. 일부는 `code/ch25-performance/src/mistakes.rs`의 테스트로 재현합니다.

### 실수 1: 디버그 빌드로 측정

`cargo run`이나 `cargo test`의 결과로 성능을 판단하는 것입니다. 디버그 빌드는 인라인, 루프 최적화, 벡터화를 하지 않으므로, 이터레이터 사슬이 반복문보다 열 배 느리게 나오는 식의 잘못된 결론에 이릅니다. `cargo bench`와 `cargo run --release`를 쓰십시오.

### 실수 2: 최적화가 지워 버린 코드를 측정

```rust,ignore
let start = Instant::now();
for i in 0..1_000_000 {
    let _ = expensive(i); // result unused: the whole loop may be removed
}
println!("{:?}", start.elapsed()); // "0 ns"
```

결과를 쓰지 않는 순수한 계산은 컴파일러가 지울 수 있습니다. 측정값이 비현실적으로 작게 나오면 이것을 의심하고, 입력과 결과를 `std::hint::black_box`로 감싸십시오. 반대로 `black_box`를 너무 많이 쓰면 실제 코드에서 일어날 최적화까지 막아 측정이 비관적이 됩니다. 입력과 최종 결과에만 쓰십시오.

### 실수 3: 너무 작거나 비현실적인 입력

원소 10개로 정렬 알고리즘을 비교하면 모든 것이 캐시 안에 있으므로, 원소 100만 개에서 드러나는 캐시 효과가 보이지 않습니다. 반대로 매번 같은 입력을 쓰면 분기 예측기가 패턴을 외워 실제보다 빠르게 나옵니다. 실제 데이터의 크기와 분포를 쓰고, 예제의 `sum_f32` 그룹처럼 여러 크기로 재십시오.

### 실수 4: 결과가 같은지 확인하지 않은 최적화

빠르게 만든 코드가 다른 결과를 낸다면 최적화가 아니라 버그입니다. 특히 부동소수점 연산의 순서를 바꾸면(25.7절) 결과가 미묘하게 달라집니다. `mistakes.rs`의 테스트는 `(1e8 + -1e8) + 1.0`은 `1.0`이지만 `1e8 + (-1e8 + 1.0)`은 `0.0`이라는 것을 보여 줍니다. 모든 최적화에는 20장의 동등성 테스트(가능하면 속성 기반 테스트)를 붙이고, 부동소수점이라면 허용할 오차를 명시적으로 정하십시오.

### 실수 5: 병목이 아닌 곳을 최적화

프로파일 없이 "느려 보이는" 코드를 고치는 것입니다. 전체 시간의 대부분이 네트워크나 데이터베이스를 기다리는 데 쓰이는 웹 서버에서 JSON 직렬화를 두 배 빠르게 해도 응답 시간은 거의 변하지 않습니다. 25.1절의 순서대로, 먼저 프로파일러로 시간이 어디에 쓰이는지 확인하십시오.

## 25.9 설계 관점: 빠른 코드의 대부분은 설계에서 온다

미세 최적화(할당 하나 줄이기, 분기 하나 없애기)보다 훨씬 큰 차이는 설계 단계에서 만들어집니다.

**알고리즘과 자료 구조가 먼저다.** O(n²)를 O(n log n)으로 바꾸는 것은 어떤 미세 최적화보다 큰 효과를 냅니다. 10장의 컬렉션 선택표와 9장 연습 문제 4의 중복 검사(O(n²) → `HashSet`으로 O(n))가 그 예입니다. 연습 문제 3의 `select_nth_unstable_by`처럼 전체를 정렬하지 않고 상위 n개만 고르는 것도 알고리즘 수준의 개선입니다.

**데이터의 모양이 성능을 정한다.** 25.5절에서 보았듯이 같은 계산도 데이터 배치에 따라 열 배 차이가 납니다. 자주 함께 읽는 데이터를 가까이 두고, 함께 읽지 않는 데이터(`Body`의 `name_hash` 같은 차가운 데이터)는 떼어 놓으십시오.

**Rust의 기본값은 이미 빠르다.** 이터레이터, 단형화, 소유권 기반의 메모리 관리, 0 비용 추상화 덕분에 관용적인 Rust 코드는 대개 충분히 빠릅니다. `unsafe`나 복잡한 기법은 측정으로 필요성이 입증된 곳에만 쓰십시오. 많은 경우 성능 문제의 해결책은 관용적이지 않은 코드(불필요한 `clone()`, `Rc<RefCell>`의 남용, 핫 루프의 `format!`)를 **관용적으로 고치는 것**입니다.

**성능 요구 사항도 테스트하라.** 할당 횟수처럼 결정적인 지표는 20장의 테스트로, 시간처럼 흔들리는 지표는 criterion의 비교와 CI의 성능 추적으로 지키십시오. 성능은 한 번 달성하면 끝나는 것이 아니라 계속 지켜야 하는 성질입니다.

## 요약

- 목표를 숫자로 정하고, 현실적인 입력으로, 릴리스 빌드에서 측정한다. 프로파일러로 병목을 찾아 그곳만 고치고, 다시 측정한다.
- `criterion`은 예열, 표본 측정, 신뢰 구간, 이전 실행과의 비교를 제공한다. 세 숫자는 신뢰 구간의 하한, 추정값, 상한이다. 입력과 결과를 `black_box`로 감싸고, 동등성 테스트를 함께 둔다.
- 표본 추출 프로파일러(`perf`, `samply`, Instruments)와 불꽃 그래프로 시간이 쓰이는 곳을 찾는다. 릴리스 빌드에 `debug = "line-tables-only"`를 넣는다.
- `#[global_allocator]`로 할당 계수기를 등록하면 할당 횟수를 결정적으로 재고 테스트할 수 있다.
- 할당은 용량 예약, 버퍼 재사용, `write!`, 빌리기, `Cow`로 줄인다. 할당 횟수와 시간은 다른 지표다.
- 타입의 크기는 정렬과 채움, 니치, 가장 큰 변형에 좌우된다. 연속된 메모리를 차례로 읽는 코드가 빠르다. 소수의 필드를 많은 원소에서 읽는다면 SoA를, 행렬은 메모리 순서대로 순회한다.
- 릴리스 프로필의 `lto`, `codegen-units`, `panic`, `strip`, `opt-level`로 속도와 크기를 조절한다. `target-cpu=native`는 실행 환경이 정해져 있을 때 쓴다.
- 부동소수점 합계는 결합 법칙 때문에 자동 벡터화되지 않는다. 누산기를 나누면 컴파일러가 SIMD를 쓸 수 있다.
- 가장 큰 성능 차이는 알고리즘, 자료 구조, 데이터 배치에서 온다.

## 퀴즈

**문제 1.** criterion의 결과가 다음과 같을 때 옳은 해석은 무엇일까요?

```text
a   time:   [10.1 µs 10.3 µs 10.6 µs]
b   time:   [10.4 µs 10.7 µs 11.1 µs]
```

1. `b`가 `a`보다 확실히 느리다.
2. 신뢰 구간이 겹치므로 이 측정만으로는 둘의 차이가 의미 있다고 말하기 어렵다.
3. `a`가 4% 빠르므로 `a`를 써야 한다.
4. 표본이 너무 적어서 결과를 믿을 수 없다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 두 구간(10.1~10.6과 10.4~11.1)이 겹치므로 차이가 측정 잡음일 가능성을 배제할 수 없습니다. 차이를 확인하려면 측정 시간을 늘리거나, 더 큰 입력으로 재거나, 다른 환경에서 반복해 보아야 합니다. 그리고 4% 차이가 목표에 의미 있는지도 따져 보아야 합니다.

</details>

**문제 2.** 64비트 시스템에서 다음 두 구조체의 크기는 각각 얼마일까요?

```rust,ignore
#[repr(C)] struct A { x: u8, y: u32, z: u8 }
struct B { x: u8, y: u32, z: u8 }
```

<details>
<summary>정답 보기</summary>

**A는 12바이트, B는 8바이트**입니다. `#[repr(C)]`는 선언 순서를 지키므로 `x`(1) + 채움(3) + `y`(4) + `z`(1) + 끝 채움(3) = 12바이트입니다. Rust의 기본 배치는 필드를 `y, x, z` 순서로 바꿔 4 + 1 + 1 + 채움 2 = 8바이트로 만듭니다.

</details>

**문제 3.** 입자 100만 개에서 "모든 입자의 x 좌표에 1을 더하는" 연산이 대부분인 시뮬레이션이 있습니다. AoS와 SoA 중 어느 쪽이 유리하고, 그 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

**SoA**가 유리합니다. x 좌표만 연속된 배열에 있으므로 캐시 라인마다 필요한 데이터만 가득 실려 오고, 컴파일러가 SIMD로 여러 좌표를 한 번에 처리할 수 있습니다. AoS라면 x 좌표 하나를 위해 입자 전체를 캐시로 읽어 와야 하므로 메모리 대역폭의 대부분이 낭비됩니다.

</details>

**문제 4.** 다음 중 "외부 사용자가 보낸 문자열을 키로 쓰는 `HashMap`"에 FxHash를 쓰면 안 되는 이유로 가장 적절한 것은 무엇일까요?

1. FxHash는 문자열을 해시할 수 없다.
2. 공격자가 같은 해시 값을 가지는 키를 쉽게 만들어 해시 테이블을 매우 느리게 만들 수 있다.
3. FxHash는 결과가 실행마다 달라진다.
4. FxHash는 `unsafe` 코드를 쓴다.

<details>
<summary>정답 보기</summary>

**2번**입니다. FxHash는 빠르지만 충돌을 일부러 만들기 쉬워 해시 충돌 공격(HashDoS)에 취약합니다(10장). 기본 해시 함수(SipHash)는 프로세스마다 무작위 키를 써서 이런 공격을 막습니다. 3번은 반대로, FxHash는 실행마다 같은 결과를 냅니다(그래서 공격이 쉽습니다).

</details>

**문제 5.** `xs.iter().map(|&x| x as u64).sum::<u64>()`와 `xs.iter().sum::<f32>()` 중 컴파일러가 자동으로 SIMD 명령을 쓰기 쉬운 것은 어느 쪽이고, 그 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

**정수 합계**입니다. 정수 덧셈은 결합 법칙이 성립하므로 컴파일러가 더하는 순서를 바꿔 여러 값을 동시에 더해도 결과가 같습니다. 부동소수점 덧셈은 순서에 따라 반올림 결과가 달라지므로, 컴파일러는 프로그램의 의미를 지키기 위해 순서를 바꾸지 못합니다. 부동소수점 합계를 벡터화하려면 누산기를 나눠 순서를 바꾸는 결정을 직접 내려야 합니다(25.7절).

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch25-performance/src/solutions.rs`에 있고, 할당 횟수 검사는 `tests/alloc.rs`, 벤치마크는 `cargo bench -p ch25-performance -- exercises`로 실행합니다.

### 연습 문제 1: 할당 줄이기

텍스트를 단어로 나눠 앞뒤의 문장 부호를 떼고 소문자로 바꾸는 `normalize_naive`는 단어마다 `String`을 할당합니다. 대부분의 단어가 이미 소문자라는 점을 이용해 할당을 줄인 `normalize_fast`를 작성하고, 할당 계수기로 개선을 확인하는 테스트를 쓰십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn normalize_fast(text: &str) -> Vec<Cow<'_, str>> {
    let mut out = Vec::with_capacity(text.len() / 5);
    for w in text.split_whitespace() {
        let w = w.trim_matches(|c: char| c.is_ascii_punctuation());
        if w.is_empty() {
            continue;
        }
        if w.chars().any(char::is_uppercase) {
            out.push(Cow::Owned(w.to_lowercase()));
        } else {
            out.push(Cow::Borrowed(w));
        }
    }
    out
}
```

`trim_matches`는 원래 문자열의 슬라이스를 돌려주므로 할당이 없습니다. 대문자가 있는 단어만 `to_lowercase()`로 새 문자열을 만들고, 나머지는 `Cow::Borrowed`로 빌려 줍니다. 결과 벡터는 단어 수를 대략 추정해(평균 다섯 글자) 미리 용량을 잡았습니다.

`tests/alloc.rs`의 테스트는 451개 단어에 대해 단순한 버전이 450번 이상, 빠른 버전이 20번 미만 할당하는지 확인합니다. 벤치마크에서는 약 927µs에서 507µs로, 1.8배 빨라졌습니다. 반환 타입이 `Vec<String>`에서 `Vec<Cow<'_, str>>`로 바뀌어 입력 텍스트의 라이프타임에 묶인다는 대가를 치렀다는 점도 기억하십시오(13장).

</details>

### 연습 문제 2: AoS를 SoA로

위치, 속도, 그리고 갱신에 쓰이지 않는 차가운 데이터(`name_hash`, `kind`)를 가진 `Body`의 배열에서 `x += vx * dt; y += vy * dt;`를 하는 `step_aos`를 SoA 버전 `Bodies::step`으로 바꾸십시오. 두 버전의 결과가 같은지 테스트하고, 벤치마크로 차이를 재십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn step(&mut self, dt: f32) {
    for (x, vx) in self.x.iter_mut().zip(&self.vx) {
        *x += vx * dt;
    }
    for (y, vy) in self.y.iter_mut().zip(&self.vy) {
        *y += vy * dt;
    }
}
```

`zip`은 두 슬라이스를 같은 길이만큼 함께 순회하므로, 인덱스를 쓸 때와 달리 범위 검사가 없고 컴파일러가 반복문을 벡터화할 수 있습니다. 측정 결과는 `step_aos` 약 140µs, `step_soa` 약 34µs로 4배 정도 빨라졌습니다. AoS는 `Body` 하나(32바이트) 중 16바이트만 쓰고, SoA는 읽는 모든 바이트를 씁니다.

정답 파일의 테스트는 열 번 갱신한 뒤 두 방식의 결과를 비교합니다. 여기서는 연산 순서가 같으므로 부동소수점 결과도 정확히 같습니다.

</details>

### 연습 문제 3: top_words 빠르게

10장 연습 문제 1의 `top_words`를 빠르게 만드십시오. 결과는 원래 구현과 **정확히 같아야** 합니다. 다음 세 가지를 시도해 보고 각각의 효과를 측정하십시오.

1. 이미 소문자인 단어는 빌린 키(`Cow`)로 세기
2. 해시 함수를 FxHash로 바꾸기(입력을 신뢰할 수 있다고 가정)
3. 전체를 정렬하는 대신 상위 n개만 골라 정렬하기

<details>
<summary>정답 보기</summary>

```rust,ignore
let mut pairs: Vec<(Cow<'_, str>, usize)> = freq.into_iter().collect();
let order = |a: &(Cow<'_, str>, usize), b: &(Cow<'_, str>, usize)| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0));
if n < pairs.len() {
    pairs.select_nth_unstable_by(n, order);
    pairs.truncate(n);
}
pairs.sort_unstable_by(order);
```

`select_nth_unstable_by(n, order)`는 배열을 **부분적으로만** 정렬해, n번째 위치에 정렬했을 때 올 원소를 놓고 그보다 앞서는 원소들을 모두 앞쪽에 모읍니다. 평균 O(len)입니다. 그 뒤 앞의 n개만 정렬하면 O(n log n)이므로, 서로 다른 단어가 많고 n이 작을 때 전체 정렬(O(len log len))보다 크게 유리합니다. 25.9절에서 말한 알고리즘 수준의 개선입니다.

정답 파일의 테스트는 n이 0, 1, 3, 100일 때 원래 구현과 결과가 같은지 확인합니다. 순위가 같은 단어들의 순서까지 같아야 하므로, 비교 함수를 원래 구현과 똑같이 써야 합니다. 벤치마크에서는 1.09ms에서 0.55ms로 약 2배 빨라졌습니다. 어느 기법이 얼마나 기여했는지는 하나씩 적용하며 직접 측정해 보십시오. 이 입력(서로 다른 단어가 열 개 남짓)에서는 정렬 개선의 효과가 거의 없고 할당과 해싱의 효과가 대부분일 것입니다. **입력의 특성에 따라 어떤 최적화가 효과적인지가 달라집니다.**

</details>

### 연습 문제 4 (도전): 반복문 순서만 바꿔 행렬 곱셈 빠르게

n×n 행렬 곱셈 `C = A × B`를 교과서 순서(`i-j-k`, 가장 안쪽 반복에서 `B`를 열 방향으로 읽음)로 구현하고, 반복문 순서만 바꾼 `i-k-j` 버전을 만드십시오. 계산량은 같습니다. 256×256 행렬에서 두 버전의 시간을 재고, 차이가 나는 이유를 25.5절의 개념으로 설명하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn matmul_ikj(a: &[f64], b: &[f64], n: usize) -> Vec<f64> {
    let mut c = vec![0.0; n * n];
    for i in 0..n {
        let c_row = &mut c[i * n..(i + 1) * n];
        for k in 0..n {
            let aik = a[i * n + k];
            let b_row = &b[k * n..(k + 1) * n];
            for (cij, bkj) in c_row.iter_mut().zip(b_row) {
                *cij += aik * bkj;
            }
        }
    }
    c
}
```

`i-j-k` 순서의 가장 안쪽 반복은 `b[k * n + j]`를 `k`를 바꿔 가며 읽으므로, 매번 한 행(256 × 8바이트 = 2KB)씩 건너뜁니다. 캐시 라인 하나에서 값 하나만 쓰고 버리는 셈입니다. `i-k-j` 순서에서는 가장 안쪽 반복이 `B`의 한 행과 `C`의 한 행을 **연속으로** 읽고 쓰므로, 캐시 라인을 모두 활용하고 `zip` 덕분에 벡터화도 됩니다.

측정 결과는 `i-j-k` 약 17.3ms, `i-k-j` 약 3.9ms로 **4.4배** 차이였습니다. 반복문 세 줄의 순서만 바꿨을 뿐입니다. 정답 파일의 테스트는 두 버전의 결과가 정확히 같은지 확인합니다(각 `c[i][j]`에 대해 `k` 순서로 더하는 순서가 같으므로 부동소수점 결과도 같습니다).

실무의 행렬 라이브러리(BLAS, `nalgebra`, `ndarray`)는 여기에 행렬을 캐시 크기의 블록으로 나누는 **타일링(tiling)**, 명시적인 SIMD, 멀티스레딩을 더해 다시 수십 배 빠르게 만듭니다. 성능이 중요한 수치 계산은 직접 구현하지 말고 그런 라이브러리를 쓰십시오.

</details>

## 더 읽을거리

- Nicholas Nethercote, 『The Rust Performance Book』(nnethercote.github.io/perf-book): 빌드 설정, 프로파일링, 할당, 해싱 등 Rust 성능의 실용 안내서. 이 장의 가장 중요한 참고 문헌입니다.
- criterion 사용자 안내서(bheisler.github.io/criterion.rs/book)
- Ulrich Drepper, "What Every Programmer Should Know About Memory": 캐시와 메모리 계층의 고전적인 해설
- Brendan Gregg의 블로그와 책 『Systems Performance』: 프로파일링과 불꽃 그래프를 만든 사람의 설명
- Compiler Explorer(godbolt.org): 코드가 어떤 기계어로 컴파일되는지 바로 확인하는 도구

다음 장은 4부의 마지막인 프로젝트입니다. 23장의 Tokio와 이 장의 측정 습관을 함께 써서 비동기 채팅 서버를 만듭니다.
