---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch31-atomics/","dg-note-properties":{}}
---


# 31장 원자적 연산과 메모리 순서: 동시성 프리미티브의 내부

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 원자적 읽기와 쓰기만으로는 왜 부족한지, 읽기-수정-쓰기 연산이 무엇을 보장하는지 설명할 수 있다.
> - `compare_exchange` 반복문과 `fetch_update`로 잠금 없는 갱신을 작성할 수 있다.
> - happens-before 관계를 기준으로 `Relaxed`, `Release`, `Acquire`, `AcqRel`, `SeqCst`를 고를 수 있다.
> - 펜스(`fence`)가 무엇이며 언제 쓰는지 안다.
> - 스핀 락, 일회용 채널, `Arc`를 직접 만들고 각 메모리 순서가 왜 충분한지 논증할 수 있다.
> - 거짓 공유를 측정하고 캐시 라인 정렬로 피할 수 있다.
> - `loom`으로 가능한 모든 실행 순서를 탐색해 동시성 코드를 검증할 수 있다.

18장에서 `Mutex`, `Arc`, 채널, 그리고 `AtomicUsize`를 썼습니다. 그때는 "이 타입은 여러 스레드에서 안전하게 쓸 수 있다"는 약속만 믿었습니다. 이 장에서는 그 약속이 어떻게 지켜지는지 봅니다. 모든 동기화 도구의 바닥에는 **원자적 연산**과 **메모리 순서**가 있습니다.

메모리 순서는 Rust에서 가장 어려운 주제 중 하나로 꼽힙니다. 직관과 다르게 동작하는 데다, 틀린 코드가 테스트를 통과하고 특정 CPU에서만 가끔 실패하기 때문입니다. 그래서 이 장은 두 가지를 함께 합니다. 하나는 실제 하드웨어에서 "불가능해 보이는" 결과를 관찰해 문제를 눈으로 확인하는 것이고, 다른 하나는 `loom`이라는 모델 검사기로 모든 가능성을 기계적으로 탐색하는 것입니다.

예제 코드는 `code/ch31-atomics`에 있습니다. 측정값은 2개의 하드웨어 스레드를 가진 x86_64 가상 머신(Intel Xeon 2.1GHz)에서 얻은 것이며, 이 환경에서 두 스레드를 동시에 돌린 처리량은 코어 하나를 조금 넘는 정도였습니다. 여러분의 컴퓨터에서는 수치가 다르게 나옵니다.

## 31.1 원자적 연산이 필요한 이유

두 스레드가 같은 변수를 동시에 읽고 쓰면 **데이터 경쟁**이고, Rust에서 데이터 경쟁은 정의되지 않은 동작입니다(27장). 안전한 Rust는 이것을 컴파일 시간에 막지만, 그렇다면 공유 카운터는 어떻게 만들까요? 하나는 `Mutex`이고, 다른 하나가 **원자적 타입**입니다. `AtomicU64`의 연산은 나눌 수 없는 하나의 단위로 일어나므로, 여러 스레드가 동시에 해도 데이터 경쟁이 아닙니다.

하지만 "각 연산이 원자적"이라는 것이 "내 코드가 원자적"이라는 뜻은 아닙니다. 예제 31-1은 두 스레드가 카운터를 각각 2천만 번 증가시킵니다. 첫 번째는 원자적 `load`와 원자적 `store`를 따로 하고, 두 번째는 `fetch_add` 하나로 합니다.

**예제 31-1** 잃어버린 갱신 (`code/ch31-atomics/examples/ex01_lost_update.rs`)

```rust,ignore
//! 예제 31-1: 원자적인 읽기와 쓰기만으로는 부족하다 - 잃어버린 갱신.
//! 실행: cargo run --release -p ch31-atomics --example ex01_lost_update

use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;

const PER_THREAD: u64 = 20_000_000;

fn run(name: &str, f: fn(&AtomicU64)) {
    let counter = AtomicU64::new(0);
    thread::scope(|s| {
        for _ in 0..2 {
            s.spawn(|| {
                for _ in 0..PER_THREAD {
                    f(&counter);
                }
            });
        }
    });
    let got = counter.into_inner();
    println!("{name:<14} expected {}, got {got} ({} lost)", 2 * PER_THREAD, 2 * PER_THREAD - got);
}

fn main() {
    // Two separate atomic operations: another thread can write between them.
    run("load + store", |c| {
        let v = c.load(Ordering::Relaxed);
        c.store(v + 1, Ordering::Relaxed);
    });
    // One indivisible read-modify-write.
    run("fetch_add", |c| {
        c.fetch_add(1, Ordering::Relaxed);
    });
}
```

```text
$ cargo run --release -p ch31-atomics --example ex01_lost_update
load + store   expected 40000000, got 27872604 (12127396 lost)
fetch_add      expected 40000000, got 40000000 (0 lost)
```

첫 줄은 실행할 때마다 다릅니다. 같은 환경에서 다른 실행은 `got 34597457 (5402543 lost)`이었습니다. 원인은 `load`와 `store` **사이**에 다른 스레드가 끼어들 수 있다는 것입니다. 두 스레드가 모두 `5`를 읽고 둘 다 `6`을 쓰면 증가 하나가 사라집니다. 이것을 **잃어버린 갱신(lost update)** 이라고 합니다. 정의되지 않은 동작은 아니지만 논리 오류입니다.

`fetch_add`는 읽기, 더하기, 쓰기를 **하나의** 나눌 수 없는 연산으로 합니다. x86_64에서는 `lock xadd` 명령 하나로 컴파일되며, 그 명령이 실행되는 동안 다른 코어는 해당 캐시 라인을 건드릴 수 없습니다. 이런 연산을 **읽기-수정-쓰기(read-modify-write, RMW)** 연산이라고 부릅니다.

> **참고**: 처음 실험할 때는 스레드당 10만 번 정도로 돌렸는데 갱신이 하나도 사라지지 않았습니다. 스레드 하나가 그 정도 일은 운영체제의 시간 조각(time slice) 하나 안에 끝내 버려서, 두 스레드가 실제로 겹쳐 실행되지 않았기 때문입니다. 동시성 버그가 "내 컴퓨터에서는 재현되지 않는" 전형적인 이유입니다.

## 31.2 원자적 타입과 연산

표준 라이브러리의 `std::sync::atomic`에는 `AtomicBool`, `AtomicI8`~`AtomicI64`, `AtomicU8`~`AtomicU64`, `AtomicIsize`, `AtomicUsize`, `AtomicPtr<T>`가 있습니다. 모두 **`&self`** 로 값을 바꾸므로 내부 가변성(17장) 타입이며, `Sync`이므로 `&`로 여러 스레드가 공유할 수 있습니다. 대상 플랫폼이 지원하지 않는 크기(예: 일부 32비트 플랫폼의 `AtomicU64`)는 아예 존재하지 않으며, `#[cfg(target_has_atomic = "64")]`로 확인할 수 있습니다.

주요 연산은 다음과 같습니다. `Ordering` 매개변수는 31.3절에서 다룹니다.

| 연산 | 하는 일 | 돌려주는 값 |
|---|---|---|
| `load(order)` | 읽기 | 현재 값 |
| `store(v, order)` | 쓰기 | 없음 |
| `swap(v, order)` | 쓰고 이전 값 받기 | 이전 값 |
| `fetch_add`, `fetch_sub` | 더하기, 빼기(넘치면 순환) | 이전 값 |
| `fetch_and`, `fetch_or`, `fetch_xor`, `fetch_nand` | 비트 연산 | 이전 값 |
| `fetch_max`, `fetch_min` | 최댓값, 최솟값으로 갱신 | 이전 값 |
| `compare_exchange(expected, new, success, failure)` | 현재 값이 `expected`일 때만 `new`로 바꿈 | `Ok(이전 값)` 또는 `Err(실제 값)` |
| `fetch_update(set, fetch, f)` | `f`의 결과로 바꾸기를 성공할 때까지 반복 | `Ok(이전 값)` 또는 `Err(현재 값)` |
| `get_mut`, `into_inner` | `&mut`나 소유권이 있을 때 일반 접근 | `&mut T`, `T` |

`fetch_*` 계열이 **이전** 값을 돌려준다는 점에 주의하십시오. `fetch_add(1)`이 `5`를 돌려줬다면 지금 값은 `6`이고, 그 `5`는 "내가 받은 번호"처럼 쓸 수 있습니다.

### compare_exchange: 모든 RMW의 일반형

내장 연산으로 표현할 수 없는 갱신은 **비교 후 교환(compare-and-swap, CAS)** 반복문으로 만듭니다. 현재 값을 읽고, 새 값을 계산하고, "그동안 아무도 바꾸지 않았다면" 새 값으로 바꿉니다. 누군가 먼저 바꿨다면 그 값으로 다시 시도합니다.

**예제 31-3** 넘치지 않는 ID 할당기 (`code/ch31-atomics/examples/ex03_compare_exchange.rs`)

```rust,ignore
//! 예제 31-3: compare_exchange 반복문과 fetch_update.
//! 실행: cargo run -p ch31-atomics --example ex03_compare_exchange

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::thread;

/// An ID allocator that refuses to wrap around, unlike a plain fetch_add.
fn allocate_id(next: &AtomicU32) -> Option<u32> {
    let mut current = next.load(Ordering::Relaxed);
    loop {
        let new = current.checked_add(1)?; // give up instead of overflowing
        match next.compare_exchange_weak(current, new, Ordering::Relaxed, Ordering::Relaxed) {
            Ok(_) => return Some(current),
            Err(actual) => current = actual, // someone else won; retry with their value
        }
    }
}

/// The same loop, written with fetch_update.
fn allocate_id_v2(next: &AtomicU32) -> Option<u32> {
    next.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |n| n.checked_add(1)).ok()
}

fn main() {
    let next = AtomicU32::new(0);
    let ids: Vec<u32> = thread::scope(|s| {
        let handles: Vec<_> = (0..4).map(|_| s.spawn(|| (0..1000).filter_map(|_| allocate_id(&next)).collect::<Vec<_>>())).collect();
        handles.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let mut sorted = ids.clone();
    sorted.sort_unstable();
    sorted.dedup();
    println!("allocated {} ids, {} unique, next = {}", ids.len(), sorted.len(), next.load(Ordering::Relaxed));

    let almost_full = AtomicU32::new(u32::MAX - 1);
    println!("near the end: {:?} {:?} {:?}", allocate_id_v2(&almost_full), allocate_id_v2(&almost_full), allocate_id_v2(&almost_full));

    // Built-in read-modify-write operations cover many cases without a loop.
    let peak = AtomicU64::new(0);
    thread::scope(|s| {
        for t in 0..4u64 {
            let peak = &peak;
            s.spawn(move || {
                for i in 0..1000 {
                    peak.fetch_max(t * 1000 + i, Ordering::Relaxed);
                }
            });
        }
    });
    println!("fetch_max = {}", peak.load(Ordering::Relaxed));
}
```

```text
$ cargo run --release -p ch31-atomics --example ex03_compare_exchange
allocated 4000 ids, 4000 unique, next = 4000
near the end: Some(4294967294) None None
fetch_max = 3999
```

`fetch_add`는 `u32::MAX`에서 `0`으로 조용히 순환하므로 ID가 중복될 수 있지만, `allocate_id`는 `checked_add`가 실패하면 포기합니다. 마지막 ID `4294967294`(`u32::MAX - 1`)를 준 뒤에는 `None`을 돌려주고, 값은 `u32::MAX`에 머뭅니다.

`compare_exchange_weak`는 값이 같아도 **가끔 실패할 수 있는** 버전입니다. ARM 같은 LL/SC(load-linked/store-conditional) 방식의 CPU에서는 강한 버전이 내부에 반복문을 하나 더 넣어야 하지만, 약한 버전은 그것을 생략합니다. 어차피 반복문 안에서 다시 시도한다면 약한 버전을 쓰고, 한 번만 시도하고 결과를 판단해야 한다면 강한 `compare_exchange`를 씁니다. `fetch_update`는 이 반복문을 대신 써 주는 메서드이며, 클로저가 `None`을 돌려주면 멈춥니다.

> **참고**: CAS 반복문에는 **ABA 문제**가 있습니다. 값이 `A`에서 `B`로 바뀌었다가 다시 `A`가 되면, CAS는 아무 일도 없었다고 판단합니다. 정수 카운터에서는 상관없지만, 포인터를 CAS로 바꾸는 잠금 없는 스택에서는 해제 후 재할당된 같은 주소 때문에 자료 구조가 깨질 수 있습니다. 실무에서 잠금 없는 자료 구조가 `crossbeam-epoch` 같은 메모리 회수 기법을 함께 쓰는 이유입니다.

## 31.3 메모리 순서

지금까지는 `Ordering::Relaxed`만 썼습니다. 카운터처럼 **그 변수 하나**만 중요할 때는 이것으로 충분합니다. 문제는 원자적 변수로 **다른 데이터**를 보호하거나 알릴 때 생깁니다.

### 순서는 바뀐다

여러분이 쓴 순서대로 메모리 연산이 일어난다는 보장은 없습니다. 순서를 바꾸는 주체는 둘입니다.

- **컴파일러**: 한 스레드의 결과가 같다면 명령의 순서를 바꾸고, 값을 레지스터에 보관하고, 쓰기를 합칩니다.
- **CPU**: 쓰기를 **저장 버퍼(store buffer)** 에 넣어 두고 다음 명령으로 넘어갑니다. ARM이나 RISC-V는 이보다 훨씬 많은 재배치를 허용합니다.

이것을 직접 관찰해 봅시다. 예제 31-2는 메모리 모델 연구에서 쓰는 **저장 버퍼 리트머스 테스트**입니다. 스레드 A는 `x = 1` 후 `y`를 읽고, 스레드 B는 `y = 1` 후 `x`를 읽습니다. 네 문장을 어떤 순서로 섞든 한 스레드의 쓰기는 다른 스레드의 읽기보다 먼저 일어나므로, 두 스레드가 **모두** `0`을 읽는 `(0, 0)`은 불가능해 보입니다.

**예제 31-2** 저장 버퍼 리트머스 테스트 (`code/ch31-atomics/examples/ex02_store_buffering.rs`)

```rust,ignore
//! 예제 31-2: 하드웨어가 실제로 순서를 바꾸는 것을 관찰하기(저장 버퍼 리트머스 테스트).
//! 실행: cargo run --release -p ch31-atomics --example ex02_store_buffering
//! 코어가 둘 이상인 컴퓨터에서 실행해야 의미가 있다.

use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;

const ROUNDS: u32 = 200_000;

/// A spinning rendezvous: both threads leave within a few nanoseconds of each other,
/// unlike std::sync::Barrier, which parks and wakes threads microseconds apart.
struct SpinBarrier {
    arrived: AtomicU32,
    generation: AtomicU32,
}

impl SpinBarrier {
    fn wait(&self) {
        let generation = self.generation.load(Ordering::Acquire);
        if self.arrived.fetch_add(1, Ordering::AcqRel) == 1 {
            self.arrived.store(0, Ordering::Relaxed);
            self.generation.fetch_add(1, Ordering::Release);
        } else {
            while self.generation.load(Ordering::Acquire) == generation {
                std::hint::spin_loop();
            }
        }
    }
}


/// Thread A: x = 1; r1 = y.     Thread B: y = 1; r2 = x.
/// In any interleaving of these four statements, at least one thread runs its store
/// before the other thread's load, so (r1, r2) == (0, 0) "should" be impossible.
fn litmus(order: Ordering) -> [u32; 4] {
    let (x, y) = (AtomicU32::new(0), AtomicU32::new(0));
    let (r1, r2) = (AtomicU32::new(0), AtomicU32::new(0));
    let start = SpinBarrier { arrived: AtomicU32::new(0), generation: AtomicU32::new(0) };
    let end = SpinBarrier { arrived: AtomicU32::new(0), generation: AtomicU32::new(0) };
    let mut counts = [0u32; 4]; // index = r1 * 2 + r2
    thread::scope(|s| {
        s.spawn(|| {
            for _ in 0..ROUNDS {
                start.wait();
                x.store(1, order);
                r1.store(y.load(order), Ordering::Relaxed);
                end.wait();
                end.wait(); // let the main thread read the results and reset
            }
        });
        for _ in 0..ROUNDS {
            start.wait();
            y.store(1, order);
            r2.store(x.load(order), Ordering::Relaxed);
            end.wait();
            let i = (r1.load(Ordering::Relaxed) * 2 + r2.load(Ordering::Relaxed)) as usize;
            counts[i] += 1;
            x.store(0, Ordering::Relaxed);
            y.store(0, Ordering::Relaxed);
            end.wait();
        }
    });
    counts
}

fn main() {
    let cores = thread::available_parallelism().map(|n| n.get()).unwrap_or(1);
    println!("{ROUNDS} rounds on {cores} hardware thread(s)\n");
    println!("{:<8} {:>9} {:>9} {:>9} {:>9}", "order", "(0,0)", "(0,1)", "(1,0)", "(1,1)");
    for (name, order) in [("Relaxed", Ordering::Relaxed), ("SeqCst", Ordering::SeqCst)] {
        let c = litmus(order);
        println!("{name:<8} {:>9} {:>9} {:>9} {:>9}", c[0], c[1], c[2], c[3]);
    }
}
```

```text
$ cargo run --release -p ch31-atomics --example ex02_store_buffering
200000 rounds on 2 hardware thread(s)

order        (0,0)     (0,1)     (1,0)     (1,1)
Relaxed      43417    119918     36665         0
SeqCst           0    124668     75220       112
```

`Relaxed`에서 "불가능한" `(0, 0)`이 20만 번 중 4만 번 넘게 나왔습니다. 각 코어가 자기 쓰기를 저장 버퍼에 넣어 둔 채 다음 읽기를 먼저 실행했고, 그 순간 상대 코어의 쓰기는 아직 메모리에 반영되지 않았기 때문입니다. x86_64는 메모리 모델이 강한 편(TSO, total store order)이라 이것이 허용되는 **유일한** 재배치인데도 이렇게 자주 일어납니다. `SeqCst`로 바꾸면 컴파일러가 x86_64에서 쓰기를 `xchg` 명령으로 바꿔 저장 버퍼를 비우게 하므로 `(0, 0)`이 사라집니다. 세 번 더 실행했을 때도 `SeqCst`의 `(0, 0)`은 항상 `0`이었고, `Relaxed`는 25261, 61944번이 나왔습니다.

이 측정에는 두 가지 함정이 있었습니다. 처음에는 표준 `Barrier`로 두 스레드를 출발시켰는데 `(0, 0)`이 한 번도 나오지 않았습니다. `Barrier`는 스레드를 재웠다 깨우므로 두 스레드가 몇 마이크로초씩 어긋나 출발했고, 그 사이 저장 버퍼가 이미 비었기 때문입니다. 그래서 바쁘게 기다리는 `SpinBarrier`를 만들었습니다. 그리고 `(1, 1)`은 두 스레드가 정확히 겹쳐야 나오는 결과라 드물며, 코어가 하나뿐인 컴퓨터에서는 `(0, 0)`이 나오지 않습니다.

### happens-before

메모리 순서는 "어떤 명령이 먼저 실행되는가"가 아니라 **"어떤 쓰기가 어떤 읽기에 보이는가"** 를 정하는 규칙입니다. Rust는 C++20의 메모리 모델을 따르며, 그 중심 개념이 **happens-before** 관계입니다.

- 같은 스레드 안에서는 프로그램 순서대로 happens-before가 성립합니다.
- 스레드 사이에서는 **동기화**가 있을 때만 성립합니다. 대표적인 것이 **Release 쓰기와 그 값을 읽은 Acquire 읽기**의 짝입니다.
- happens-before는 이어집니다. A → B이고 B → C이면 A → C입니다.

A가 B보다 happens-before라면, B는 A의 결과(그리고 A 이전의 모든 쓰기)를 반드시 봅니다. happens-before가 없다면 어떤 순서로 보일지 보장되지 않습니다.

### 다섯 가지 순서

| 순서 | 쓸 수 있는 연산 | 보장 |
|---|---|---|
| `Relaxed` | 모든 연산 | 그 변수 하나에 대한 원자성과 수정 순서만 보장. 다른 메모리와의 순서는 없음 |
| `Release` | 쓰기, RMW | 이 쓰기 **이전**의 모든 메모리 연산이 이 쓰기 뒤로 넘어가지 않음 |
| `Acquire` | 읽기, RMW | 이 읽기 **이후**의 모든 메모리 연산이 이 읽기 앞으로 넘어가지 않음 |
| `AcqRel` | RMW | `Acquire`와 `Release`를 동시에 |
| `SeqCst` | 모든 연산 | `AcqRel`에 더해, 모든 스레드가 동의하는 단일한 전역 순서에 모든 `SeqCst` 연산이 놓임 |

`Relaxed`라도 **한 변수의 수정 순서**는 모든 스레드가 동의합니다. 예제 31-1의 `fetch_add`가 정확했던 이유이며, 어떤 스레드도 카운터가 줄어드는 것을 보지 않습니다. 하지만 두 변수 `x`와 `y` 사이의 순서는 스레드마다 다르게 보일 수 있습니다.

### Release와 Acquire: 데이터를 알리는 짝

가장 흔한 패턴은 **메시지 전달**입니다. 한 스레드가 데이터를 쓰고 깃발을 올리면, 다른 스레드는 깃발을 보고 데이터를 읽습니다.

```rust,ignore
// thread 1
DATA.store(42, Relaxed);
READY.store(true, Release);   // everything above is published with this store

// thread 2
if READY.load(Acquire) {      // if we see `true`, we also see everything before the Release
    assert_eq!(DATA.load(Relaxed), 42); // guaranteed
}
```

Acquire 읽기가 Release 쓰기의 값을 읽으면, Release **이전**의 모든 쓰기가 Acquire **이후**의 모든 읽기보다 happens-before가 됩니다. 깃발이 데이터를 보호하는 문지기 역할을 합니다. 이름도 여기서 왔습니다. 잠금을 **획득(acquire)** 할 때 Acquire를, **해제(release)** 할 때 Release를 씁니다.

두 곳 중 하나라도 `Relaxed`로 바꾸면 보장이 사라집니다. 깃발은 `true`인데 데이터는 아직 `0`으로 보일 수 있습니다. x86_64는 쓰기끼리, 읽기끼리의 순서를 하드웨어가 지켜 주므로 이 코드가 우연히 동작할 때가 많지만, 컴파일러는 여전히 순서를 바꿀 수 있고 ARM에서는 실제로 실패합니다. 31.9절에서 `loom`으로 이 실패를 확인합니다.

### SeqCst는 언제 필요한가

`SeqCst`가 Release/Acquire보다 더 주는 것은 **서로 다른 변수에 대한 연산들의 단일한 전역 순서**입니다. 예제 31-2처럼 각 스레드가 "내 쓰기 후 상대의 변수를 읽는" 패턴, 즉 Dekker 알고리즘이나 "깃발 둘로 서로를 확인하는" 코드가 대표적입니다. Release/Acquire로는 예제 31-2의 `(0, 0)`을 막을 수 없습니다. 쓰기 뒤의 읽기는 Release와 Acquire 어느 쪽 규칙으로도 앞으로 넘어오는 것이 금지되지 않기 때문입니다.

실무의 지침은 다음과 같습니다.

1. 변수 하나의 카운터, 통계, ID 할당 → `Relaxed`
2. 데이터를 알리거나 잠금을 구현 → 쓰는 쪽 `Release`, 읽는 쪽 `Acquire`, RMW는 `AcqRel`
3. 위 둘로 설명할 수 없고 여러 변수의 전역 순서가 필요 → `SeqCst`

"잘 모르겠으면 `SeqCst`"라는 조언도 흔하지만, `SeqCst`는 **잘못된 알고리즘을 고쳐 주지 않습니다**. 예제 31-1의 `load` + `store`는 `SeqCst`로 바꿔도 갱신을 잃습니다. 순서가 문제가 아니라 원자성이 문제이기 때문입니다. 어떤 순서를 고르든 "왜 이것으로 충분한가"를 happens-before로 설명할 수 있어야 하며, 이 장의 모든 코드는 그 설명을 주석으로 답니다.

## 31.4 펜스

**펜스(`std::sync::atomic::fence`)** 는 특정 변수에 묶이지 않은 순서 장벽입니다. `fence(Release)` 뒤의 `Relaxed` 쓰기는 Release 쓰기처럼, `Relaxed` 읽기 뒤의 `fence(Acquire)`는 Acquire 읽기처럼 동작합니다. 쓰임새는 두 가지입니다.

- **조건부로만 동기화가 필요할 때**: 읽은 값에 따라 동기화가 필요할 때만 Acquire 비용을 냅니다. 31.7절의 `Arc` 해제가 이 경우입니다.
- **여러 변수를 한 번에**: 여러 `Relaxed` 읽기 뒤에 펜스 하나를 둡니다.

`compiler_fence`는 컴파일러의 재배치만 막고 CPU 명령은 내보내지 않습니다. 같은 스레드에서 실행되는 시그널 처리기와의 동기화처럼 아주 특수한 경우에만 씁니다.

## 31.5 스핀 락 만들기

이제 직접 만들어 봅시다. **스핀 락**은 잠금을 얻을 때까지 바쁘게 반복하는 가장 단순한 락입니다. 17장의 `UnsafeCell`, 27장의 `unsafe impl Sync`, 18장의 가드 패턴이 모두 모입니다.

**목록 31-1** 스핀 락 (`code/ch31-atomics/src/spin_lock.rs`)

```rust,ignore
//! 스핀 락: 잠금을 얻을 때까지 바쁘게 기다리는 가장 단순한 락.

use std::cell::UnsafeCell;
use std::ops::{Deref, DerefMut};
use std::sync::atomic::{AtomicBool, Ordering};

pub struct SpinLock<T> {
    locked: AtomicBool,
    value: UnsafeCell<T>,
}

// SAFETY: the lock guarantees that at most one thread accesses `value` at a time,
// so sharing &SpinLock<T> between threads is fine as long as T itself may move
// between threads (the guard hands out &mut T on whichever thread holds the lock).
unsafe impl<T: Send> Sync for SpinLock<T> {}

impl<T> SpinLock<T> {
    pub const fn new(value: T) -> Self {
        SpinLock { locked: AtomicBool::new(false), value: UnsafeCell::new(value) }
    }

    pub fn lock(&self) -> Guard<'_, T> {
        loop {
            // Acquire: if we win the lock, everything the previous holder wrote before its
            // Release store (in Guard::drop) is visible to us.
            if !self.locked.swap(true, Ordering::Acquire) {
                return Guard { lock: self };
            }
            // Test-and-test-and-set: while someone holds the lock, spin on a plain load so the
            // cache line can stay shared instead of bouncing between cores on every swap.
            while self.locked.load(Ordering::Relaxed) {
                std::hint::spin_loop();
            }
        }
    }

    pub fn try_lock(&self) -> Option<Guard<'_, T>> {
        self.locked
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .ok()
            .map(|_| Guard { lock: self })
    }

    pub fn into_inner(self) -> T {
        self.value.into_inner()
    }
}

/// 잠금을 쥐고 있다는 증거. 해제될 때 잠금을 푼다(17장, 18장의 가드와 같은 구조).
pub struct Guard<'a, T> {
    lock: &'a SpinLock<T>,
}

impl<T> Deref for Guard<'_, T> {
    type Target = T;
    fn deref(&self) -> &T {
        // SAFETY: a Guard exists only while this thread holds the lock (exclusive access).
        unsafe { &*self.lock.value.get() }
    }
}

impl<T> DerefMut for Guard<'_, T> {
    fn deref_mut(&mut self) -> &mut T {
        // SAFETY: as above; &mut self ensures this is the only reference from this guard.
        unsafe { &mut *self.lock.value.get() }
    }
}

impl<T> Drop for Guard<'_, T> {
    fn drop(&mut self) {
        // Release: our writes to `value` happen-before the next Acquire that takes the lock.
        self.lock.locked.store(false, Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    #[test]
    fn mutual_exclusion() {
        let lock = SpinLock::new(Vec::new());
        thread::scope(|s| {
            for t in 0..4 {
                let lock = &lock;
                s.spawn(move || {
                    for i in 0..1000 {
                        lock.lock().push(t * 1000 + i);
                    }
                });
            }
        });
        let mut v = lock.into_inner();
        assert_eq!(v.len(), 4000);
        v.sort_unstable();
        v.dedup();
        assert_eq!(v.len(), 4000); // nothing lost, nothing duplicated
    }

    #[test]
    fn try_lock_fails_while_held() {
        let lock = SpinLock::new(1);
        let g = lock.lock();
        assert!(lock.try_lock().is_none());
        drop(g);
        assert_eq!(*lock.try_lock().unwrap(), 1);
    }
}
```

핵심을 짚어 봅시다.

- **`unsafe impl<T: Send> Sync`**: `UnsafeCell<T>`는 `Sync`가 아니므로 `SpinLock<T>`도 자동으로 `Sync`가 되지 않습니다. 락이 한 번에 한 스레드만 접근하게 하므로 공유해도 된다고 우리가 약속합니다. `T: Sync`가 아니라 `T: Send`인 이유는 가드가 잠금을 쥔 아무 스레드에나 `&mut T`를 주기 때문입니다. 값이 스레드 사이를 **옮겨 다니는** 것과 같습니다. 표준 `Mutex<T>`도 같은 바운드를 씁니다.
- **`swap(true, Acquire)`**: 이전 값이 `false`였다면 우리가 잠금을 얻은 것입니다. Acquire이므로 직전 소유자가 해제 전에 한 쓰기를 모두 봅니다.
- **`store(false, Release)`**: 가드의 `Drop`에서 잠금을 풉니다. 임계 구역의 쓰기가 다음 소유자에게 보이도록 Release입니다. 이 Release와 다음 소유자의 Acquire가 짝을 이뤄 임계 구역들이 happens-before로 한 줄로 이어집니다.
- **test-and-test-and-set**: 잠금이 잡혀 있는 동안 `swap`을 반복하면 매번 캐시 라인을 독점 상태로 가져와야 하므로 코어 사이에 라인이 계속 오갑니다. 그래서 `Relaxed` 읽기로 기다리다가, 풀린 것처럼 보일 때만 `swap`을 다시 시도합니다. 읽기만 하는 동안에는 라인을 여러 코어가 공유 상태로 가질 수 있습니다.
- **`std::hint::spin_loop()`**: x86의 `pause` 명령처럼 CPU에게 "바쁜 대기 중"이라고 알려 전력과 하이퍼스레드 자원을 아낍니다.
- **`try_lock`의 `compare_exchange(false, true, Acquire, Relaxed)`**: 성공하면 잠금을 얻으므로 Acquire, 실패하면 아무것도 얻지 않으므로 `Relaxed`입니다.

> **경고**: 스핀 락을 일반 응용 프로그램에서 쓰지 마십시오. 잠금을 쥔 스레드가 운영체제에 의해 선점되면, 기다리는 스레드는 그 시간 조각 내내 CPU를 태웁니다. 표준 `Mutex`는 짧게 돌다가 리눅스의 futex 같은 커널 기능으로 스레드를 재우므로 거의 항상 더 낫습니다. 스핀 락은 커널이나 인터럽트 처리기처럼 잘 수 없는 곳, 또는 임계 구역이 몇 나노초로 매우 짧다고 증명된 곳에서만 의미가 있습니다.

## 31.6 일회용 채널 만들기

다음은 값 하나를 보내는 채널입니다. 받는 쪽은 바쁘게 기다리는 대신 **스레드를 재웁니다**. `std::thread::park`는 현재 스레드를 재우고, 다른 스레드가 그 스레드의 `Thread` 핸들로 `unpark`를 부르면 깨어납니다.

**목록 31-2** 일회용 채널 (`code/ch31-atomics/src/oneshot.rs`)

```rust,ignore
//! 값 하나를 보내는 채널. 받는 쪽은 값이 올 때까지 스레드를 재운다(park).

use std::cell::UnsafeCell;
use std::marker::PhantomData;
use std::mem::MaybeUninit;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, Thread};

struct Inner<T> {
    message: UnsafeCell<MaybeUninit<T>>,
    ready: AtomicBool,
    receiver: Thread, // the thread that called channel(); only it may receive
}

// SAFETY: `message` is written exactly once by the Sender (before ready=true, Release) and read
// exactly once by the Receiver (after observing ready=true, Acquire); the types below make
// each of those happen at most once. T: Send because the value moves between threads.
unsafe impl<T: Send> Sync for Inner<T> {}

/// 만들어진 스레드에서만 받을 수 있으므로 `Receiver`는 `Send`가 아니다.
pub fn channel<T>() -> (Sender<T>, Receiver<T>) {
    let inner = Arc::new(Inner {
        message: UnsafeCell::new(MaybeUninit::uninit()),
        ready: AtomicBool::new(false),
        receiver: thread::current(),
    });
    (Sender { inner: Arc::clone(&inner) }, Receiver { inner, _not_send: PhantomData })
}

pub struct Sender<T> {
    inner: Arc<Inner<T>>,
}

pub struct Receiver<T> {
    inner: Arc<Inner<T>>,
    _not_send: PhantomData<*const ()>, // park/unpark targets the creating thread
}

impl<T> Sender<T> {
    /// `self`를 소비하므로 두 번 보낼 수 없다.
    pub fn send(self, message: T) {
        // SAFETY: only this (single, consumed) Sender writes, and the Receiver does not read
        // until it sees ready == true, which we set afterwards.
        unsafe { (*self.inner.message.get()).write(message) };
        // Release: the write above happens-before the receiver's Acquire load of `ready`.
        self.inner.ready.store(true, Ordering::Release);
        self.inner.receiver.unpark();
    }
}

impl<T> Receiver<T> {
    /// 값이 준비될 때까지 기다린다. 보내는 쪽이 보내지 않고 사라지면 영원히 기다린다(연습 거리).
    pub fn recv(self) -> T {
        // swap(false): we take the message, so Drop must not drop it again.
        while !self.inner.ready.swap(false, Ordering::Acquire) {
            thread::park(); // may wake spuriously; the loop re-checks
        }
        // SAFETY: ready was true, so the message was fully written (Acquire pairs with Release),
        // and we just set ready = false, so it is read exactly once.
        unsafe { (*self.inner.message.get()).assume_init_read() }
    }

    pub fn is_ready(&self) -> bool {
        self.inner.ready.load(Ordering::Relaxed)
    }
}

impl<T> Drop for Inner<T> {
    fn drop(&mut self) {
        // &mut self: no other thread can touch us, so no atomic ordering is needed.
        if *self.ready.get_mut() {
            // SAFETY: sent but never received: initialized and still owned by the channel.
            unsafe { self.message.get_mut().assume_init_drop() }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn sends_across_threads() {
        let (tx, rx) = channel();
        thread::scope(|s| {
            s.spawn(move || {
                thread::sleep(Duration::from_millis(20));
                tx.send(String::from("hello"));
            });
            assert_eq!(rx.recv(), "hello");
        });
    }

    #[test]
    fn unreceived_message_is_dropped_once() {
        let marker = Arc::new(());
        let (tx, rx) = channel();
        tx.send(Arc::clone(&marker));
        assert!(rx.is_ready());
        drop(rx);
        assert_eq!(Arc::strong_count(&marker), 1); // the channel dropped its copy
    }
}
```

- **메시지 전달 패턴 그대로입니다.** `send`는 값을 쓴 뒤 `ready`를 Release로 올리고, `recv`는 `ready`를 Acquire로 확인한 뒤 값을 읽습니다. 31.3절의 `DATA`/`READY` 코드와 같은 구조입니다.
- **타입이 "정확히 한 번"을 보장합니다.** `send(self)`와 `recv(self)`가 자신을 소비하므로 두 번 보내거나 두 번 받을 수 없고, `Sender`와 `Receiver`는 `Clone`이 아닙니다. 그래서 `UnsafeCell`에 쓰는 스레드와 읽는 스레드가 각각 하나뿐이라는 `unsafe impl Sync`의 전제를 컴파일러가 지켜 줍니다. 런타임 검사로 지켜야 했을 불변 조건을 타입으로 옮긴 것이며, 이 책에서 여러 번 본 설계입니다(22장 타입 상태 패턴).
- **`park`는 거짓으로 깨어날 수 있습니다.** 그래서 반드시 조건을 반복해 확인합니다. 반대로 `unpark`가 `park`보다 먼저 불리면 "깨움 토큰"이 남아 있어 다음 `park`가 즉시 돌아오므로, 깨움을 놓치지 않습니다.
- **`Receiver`는 `Send`가 아닙니다.** `unpark`는 채널을 만든 스레드를 깨우므로, 받는 쪽이 다른 스레드로 옮겨 가면 엉뚱한 스레드를 깨우고 받는 쪽은 영원히 잡니다. `PhantomData<*const ()>`로 `Send`를 끄고, 이 제약을 타입으로 표현합니다.
- **보냈지만 받지 않은 값은 해제해야 합니다.** `Inner`의 `Drop`에서 `ready`가 `true`면 값을 해제합니다. `&mut self`가 있으면 다른 스레드가 접근할 수 없으므로 원자적 연산 없이 `get_mut`을 씁니다. `recv`가 `swap(false, ...)`로 깃발을 내리는 이유도 여기에 있습니다. 받아 간 값을 `Drop`이 다시 해제하면 이중 해제가 되기 때문입니다.

이 채널에는 일부러 남긴 한계가 있습니다. 보내는 쪽이 보내지 않고 해제되면 받는 쪽은 영원히 기다립니다. 표준 채널과 `tokio::sync::oneshot`은 이 경우 오류를 돌려줍니다. 고치는 방법은 연습 문제로 남깁니다.

## 31.7 Arc 직접 만들기

`Arc`는 원자적 참조 카운트로 할당을 공유합니다. 구조는 간단하지만, 메모리 순서 선택은 이 장에서 가장 미묘합니다.

**목록 31-3** 직접 만드는 Arc (`code/ch31-atomics/src/my_arc.rs`)

```rust,ignore
//! 직접 만드는 Arc. 증가는 Relaxed, 감소는 Release, 해제 직전에 Acquire 펜스.

use std::ops::Deref;
use std::ptr::NonNull;
use std::sync::atomic::{AtomicUsize, Ordering, fence};

struct ArcData<T> {
    count: AtomicUsize,
    data: T,
}

pub struct MyArc<T> {
    ptr: NonNull<ArcData<T>>,
}

// SAFETY: like std's Arc: sending a MyArc gives another thread shared access (&T, needs Sync)
// and possibly the last drop (runs T's destructor there, needs Send).
unsafe impl<T: Send + Sync> Send for MyArc<T> {}
// SAFETY: same reasoning; &MyArc<T> can be cloned into a MyArc<T> on another thread.
unsafe impl<T: Send + Sync> Sync for MyArc<T> {}

impl<T> MyArc<T> {
    pub fn new(data: T) -> MyArc<T> {
        let boxed = Box::new(ArcData { count: AtomicUsize::new(1), data });
        MyArc { ptr: NonNull::from(Box::leak(boxed)) }
    }

    fn inner(&self) -> &ArcData<T> {
        // SAFETY: the allocation lives as long as at least one MyArc (this one) exists.
        unsafe { self.ptr.as_ref() }
    }

    pub fn strong_count(this: &Self) -> usize {
        this.inner().count.load(Ordering::Relaxed)
    }

    /// 연습 문제 3: 유일한 소유자일 때만 가변 참조를 준다.
    pub fn get_mut(this: &mut Self) -> Option<&mut T> {
        // Acquire: if the count is 1, every other MyArc has been dropped; their Release
        // decrements happen-before this load, so their last uses of the data are finished.
        if this.inner().count.load(Ordering::Acquire) == 1 {
            // SAFETY: we are the only MyArc and hold it by &mut, so nobody else can reach data.
            Some(unsafe { &mut this.ptr.as_mut().data })
        } else {
            None
        }
    }
}

impl<T> Deref for MyArc<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.inner().data
    }
}

impl<T> Clone for MyArc<T> {
    fn clone(&self) -> Self {
        // Relaxed: incrementing only needs atomicity; we already hold a reference, so the
        // data cannot be freed concurrently, and nothing else is published by this increment.
        if self.inner().count.fetch_add(1, Ordering::Relaxed) > usize::MAX / 2 {
            std::process::abort(); // like std: an absurd count means leaked clones (mem::forget)
        }
        MyArc { ptr: self.ptr }
    }
}

impl<T> Drop for MyArc<T> {
    fn drop(&mut self) {
        // Release: our uses of the data happen-before the decrement that another thread may see.
        if self.inner().count.fetch_sub(1, Ordering::Release) == 1 {
            // Acquire fence: synchronizes with every earlier Release decrement, so all other
            // threads' uses of the data happen-before we free it.
            fence(Ordering::Acquire);
            // SAFETY: the count reached zero: we were the last owner; the pointer came from Box::leak.
            drop(unsafe { Box::from_raw(self.ptr.as_ptr()) });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use std::thread;

    static DROPS: AtomicUsize = AtomicUsize::new(0);
    struct Probe;
    impl Drop for Probe {
        fn drop(&mut self) {
            DROPS.fetch_add(1, Ordering::Relaxed);
        }
    }

    #[test]
    fn shared_across_threads_and_dropped_once() {
        let a = MyArc::new((Probe, 42));
        thread::scope(|s| {
            for _ in 0..8 {
                let c = a.clone();
                s.spawn(move || {
                    let local: Vec<MyArc<(Probe, i32)>> = (0..100).map(|_| c.clone()).collect();
                    assert!(local.iter().all(|x| x.1 == 42));
                });
            }
        });
        assert_eq!(MyArc::strong_count(&a), 1);
        assert_eq!(DROPS.load(Ordering::Relaxed), 0);
        drop(a);
        assert_eq!(DROPS.load(Ordering::Relaxed), 1);
    }

    #[test]
    fn get_mut_only_when_unique() {
        let mut a = MyArc::new(5);
        let b = a.clone();
        assert!(MyArc::get_mut(&mut a).is_none());
        drop(b);
        *MyArc::get_mut(&mut a).unwrap() += 1;
        assert_eq!(*a, 6);
    }
}
```

**복제는 `Relaxed`입니다.** 복제하는 스레드는 이미 `MyArc`를 하나 가지고 있으므로 카운트가 0이 될 수 없고, 데이터가 해제될 걱정이 없습니다. 증가로 다른 스레드에 알릴 데이터도 없습니다. 필요한 것은 증가가 사라지지 않는 원자성뿐입니다.

**감소는 `Release`, 해제 직전에 `Acquire` 펜스입니다.** 마지막 소유자가 데이터를 해제할 때, 다른 모든 스레드가 그 데이터를 쓰던 일은 이미 끝나 있어야 합니다. 스레드 A가 데이터를 읽고 `MyArc`를 해제하고, 스레드 B가 마지막으로 해제한다고 합시다.

1. A의 데이터 사용 → A의 `fetch_sub(Release)` (같은 스레드, 프로그램 순서)
2. A의 Release 감소 → B의 `fence(Acquire)` (B의 `fetch_sub`가 A가 남긴 값에서 이어지는 수정 순서를 읽었으므로 동기화)
3. B의 펜스 → B의 `Box::from_raw` 해제 (프로그램 순서)

따라서 A의 사용이 B의 해제보다 happens-before입니다. 감소 자체를 `AcqRel`로 해도 맞지만, 그러면 마지막이 아닌 대부분의 감소도 Acquire 비용을 냅니다. 펜스를 쓰면 마지막 하나만 비용을 냅니다. 표준 라이브러리의 `Arc`도 같은 방식입니다.

**카운트가 넘칠 수 있습니다.** `mem::forget(arc.clone())`을 반복하면 해제 없이 카운트만 올라가 언젠가 0으로 순환하고, 그러면 아직 쓰이는 데이터가 해제됩니다. 안전한 코드로 일으킬 수 있는 문제이므로, 표준 `Arc`처럼 터무니없는 값에서 `abort`로 막습니다. 패닉이 아니라 `abort`인 이유는 패닉이 풀리는 동안 다른 스레드가 계속 복제할 수 있기 때문입니다.

**`get_mut`은 `Acquire`로 카운트를 읽습니다.** 카운트가 1이면 다른 소유자들은 모두 해제되었고, 그들의 Release 감소와 이 Acquire 읽기가 짝을 이뤄 그들의 마지막 사용이 끝났음을 보장합니다. `&mut self`로 받으므로 지금 이 순간 다른 누구도 복제할 수 없습니다.

`MyArc<T>`의 `Send`/`Sync` 구현의 바운드가 `T: Send + Sync`인 이유도 생각해 봅시다. `MyArc`를 다른 스레드로 보내면 그 스레드가 `&T`를 얻으므로 `T: Sync`가 필요하고, 그 스레드가 마지막 소유자가 되어 `T`의 소멸자를 실행할 수 있으므로 `T: Send`도 필요합니다. 17장에서 `Rc`가 `Send`가 아니었던 이유를 뒤집어 본 것입니다.

## 31.8 성능: 경합과 거짓 공유

원자적 연산은 공짜가 아닙니다. 비용의 대부분은 명령 자체가 아니라 **캐시 일관성 프로토콜**에서 나옵니다. 코어가 어떤 메모리에 쓰려면 그 메모리를 담은 **캐시 라인**(x86_64에서 64바이트)을 독점 상태로 가져와야 하고, 다른 코어의 복사본은 무효가 됩니다. 두 코어가 같은 라인에 번갈아 쓰면 라인이 코어 사이를 계속 오갑니다.

문제는 **서로 다른 변수**라도 같은 캐시 라인에 있으면 같은 일이 일어난다는 것입니다. 이것을 **거짓 공유(false sharing)** 라고 합니다.

**예제 31-4** 거짓 공유 (`code/ch31-atomics/examples/ex04_false_sharing.rs`)

```rust,ignore
//! 예제 31-4: 거짓 공유 - 서로 다른 변수인데도 느려지는 이유.
//! 실행: cargo run --release -p ch31-atomics --example ex04_false_sharing

use std::hint::black_box;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::Instant;

const N: u64 = 20_000_000;

#[allow(dead_code)]
struct Packed {
    a: AtomicU64,
    b: AtomicU64, // right next to `a`: same 64-byte cache line
}

#[repr(align(64))] // each counter gets its own cache line (128 is safer on some CPUs)
struct Padded(AtomicU64);

fn time(name: &str, a: &AtomicU64, b: &AtomicU64) {
    let start = Instant::now();
    thread::scope(|s| {
        s.spawn(|| {
            for _ in 0..N {
                a.fetch_add(1, Ordering::Relaxed);
            }
        });
        s.spawn(|| {
            for _ in 0..N {
                b.fetch_add(1, Ordering::Relaxed);
            }
        });
    });
    black_box((a.load(Ordering::Relaxed), b.load(Ordering::Relaxed)));
    println!("{name:<28} {:>6} ms", start.elapsed().as_millis());
}

fn main() {
    let shared = AtomicU64::new(0);
    time("one shared counter", &shared, &shared);

    let packed = Packed { a: AtomicU64::new(0), b: AtomicU64::new(0) };
    time("two counters, same line", &packed.a, &packed.b);

    let (pa, pb) = (Padded(AtomicU64::new(0)), Padded(AtomicU64::new(0)));
    time("two counters, padded", &pa.0, &pb.0);
}
```

```text
$ cargo run --release -p ch31-atomics --example ex04_false_sharing
one shared counter              708 ms
two counters, same line         454 ms
two counters, padded            212 ms
```

같은 환경의 다른 두 실행은 `304 / 357 / 255 ms`와 `982 / 833 / 113 ms`였습니다. 하드웨어 스레드 두 개를 다른 가상 머신들과 나눠 쓰는 환경이라 편차가 매우 크며, 이 수치로 정확한 배율을 말할 수는 없습니다. 그래도 세 번 모두 **캐시 라인을 분리한 경우가 가장 빨랐다**는 경향은 같았습니다. 전용 코어가 여러 개인 컴퓨터에서는 차이가 보통 몇 배로 더 분명하게 나타납니다. 25장에서 말했듯 이런 수치는 여러분의 하드웨어에서 직접 측정해야 합니다.

`#[repr(align(64))]`는 타입의 정렬을 64바이트로 늘려, 각 카운터가 자기 캐시 라인을 갖게 합니다. 일부 인텔 CPU는 인접한 두 라인을 함께 가져오므로 128바이트가 더 안전하며, `crossbeam-utils`의 `CachePadded`는 플랫폼별로 알맞은 값을 고릅니다. 스레드별 통계, 작업 큐의 머리와 꼬리처럼 **서로 다른 스레드가 자주 쓰는** 필드를 분리할 때 씁니다.

경합 자체를 줄이는 것이 더 근본적인 해결책입니다. 스레드마다 지역 카운터를 두고 끝에 합치면(18장의 맵-리듀스 방식) 원자적 연산이 거의 필요 없습니다.

## 31.9 loom으로 동시성 검증하기

31.3절에서 Release/Acquire 중 하나를 `Relaxed`로 바꾸면 메시지 전달이 깨진다고 했습니다. 하지만 x86_64에서 이 코드를 백만 번 돌려도 실패하지 않을 수 있습니다. 하드웨어가 우연히 더 강한 보장을 주기 때문입니다. 테스트를 통과했다는 것이 코드가 옳다는 증거가 되지 못합니다.

**`loom`** 은 이 문제를 위한 **모델 검사기**입니다. `loom::model`에 넘긴 클로저를 여러 번 실행하면서, 스레드 전환 순서의 **모든** 경우와 C++ 메모리 모델이 허용하는 **모든** 값(예: `Relaxed` 읽기가 오래된 값을 보는 경우)을 체계적으로 탐색합니다. `tokio`가 내부 동기화 코드를 이것으로 검증합니다.

`loom`은 표준 라이브러리와 같은 API의 `loom::sync::atomic`, `loom::thread` 등을 제공하므로, 보통은 `#[cfg(loom)]`으로 import만 바꿉니다. 이 장의 크레이트는 `loom`을 `cfg(loom)`일 때만 개발 의존성으로 가져옵니다.

```toml
[target.'cfg(loom)'.dev-dependencies]
loom = "0.7"

[lints.rust]
unexpected_cfgs = { level = "warn", check-cfg = ["cfg(loom)"] }
```

`check-cfg` 설정은 Cargo가 모르는 `cfg(loom)`에 대해 경고하지 않게 합니다.

**목록 31-4** loom 모델 검사 (`code/ch31-atomics/tests/loom.rs`)

```rust,ignore
//! loom 모델 검사: 가능한 모든 스레드 실행 순서(와 메모리 모델이 허용하는 모든 결과)를 탐색한다.
//! 실행: RUSTFLAGS="--cfg loom" cargo test -p ch31-atomics --test loom --release
//! (`--cfg loom` 없이는 이 파일 전체가 비어 있다.)
#![cfg(loom)]

use loom::sync::Arc;
use loom::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use loom::thread;

/// One thread writes data and then raises a flag; the other waits for the flag and reads the data.
fn message_passing(store: Ordering, load: Ordering) {
    loom::model(move || {
        let data = Arc::new(AtomicUsize::new(0));
        let ready = Arc::new(AtomicBool::new(false));
        let (d, r) = (Arc::clone(&data), Arc::clone(&ready));
        let writer = thread::spawn(move || {
            d.store(42, Ordering::Relaxed);
            r.store(true, store);
        });
        if ready.load(load) {
            assert_eq!(data.load(Ordering::Relaxed), 42, "saw the flag but not the data");
        }
        writer.join().unwrap();
    });
}

#[test]
fn release_acquire_publishes_the_data() {
    message_passing(Ordering::Release, Ordering::Acquire);
}

#[test]
#[should_panic(expected = "saw the flag but not the data")]
fn relaxed_flag_can_be_seen_before_the_data() {
    message_passing(Ordering::Relaxed, Ordering::Relaxed);
}

/// A minimal spin lock protecting a counter that is updated with a separate load and store.
fn locked_increments(acquire: Ordering, release: Ordering) {
    // A spin loop can retry forever, so the space of executions is unbounded. Bounding the
    // number of preemptions keeps the search finite; most real bugs need only a few.
    let mut builder = loom::model::Builder::new();
    builder.preemption_bound = Some(3);
    builder.check(move || {
        let locked = Arc::new(AtomicBool::new(false));
        let counter = Arc::new(AtomicUsize::new(0));
        let handles: Vec<_> = (0..2)
            .map(|_| {
                let (locked, counter) = (Arc::clone(&locked), Arc::clone(&counter));
                thread::spawn(move || {
                    // In loom, yield_now tells the scheduler "I cannot make progress until another
                    // thread does", which keeps a spin loop from being explored forever.
                    while locked
                        .compare_exchange(false, true, acquire, Ordering::Relaxed)
                        .is_err()
                    {
                        thread::yield_now();
                    }
                    let v = counter.load(Ordering::Relaxed); // the critical section
                    counter.store(v + 1, Ordering::Relaxed);
                    locked.store(false, release);
                })
            })
            .collect();
        for h in handles {
            h.join().unwrap();
        }
        assert_eq!(counter.load(Ordering::Relaxed), 2, "an increment was lost");
    });
}

#[test]
fn acquire_release_lock_is_correct() {
    locked_increments(Ordering::Acquire, Ordering::Release);
}

#[test]
#[should_panic(expected = "an increment was lost")]
fn relaxed_lock_loses_updates() {
    locked_increments(Ordering::Relaxed, Ordering::Relaxed);
}
```

```text
$ RUSTFLAGS="--cfg loom" cargo test -p ch31-atomics --test loom --release
running 4 tests
....
test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s
```

네 테스트가 모두 통과했습니다. 두 개는 올바른 순서가 **모든 실행에서** 성공함을, 나머지 둘은 `Relaxed` 버전이 **어떤 실행에서** 실패함을(`should_panic`) 확인합니다. `should_panic`을 지우고 실행하면 loom이 찾아낸 실패가 보입니다.

```text
assertion `left == right` failed: saw the flag but not the data
  left: 0
 right: 42
```

```text
assertion `left == right` failed: an increment was lost
  left: 1
 right: 2
```

x86_64 하드웨어에서는 좀처럼 재현되지 않는 실패를 loom은 결정론적으로 찾아냅니다. `LOOM_CHECKPOINT_FILE` 등의 환경 변수로 실패한 실행을 다시 재생할 수도 있습니다.

loom을 쓸 때 알아 둘 점이 있습니다.

- **탐색 공간이 폭발합니다.** 스레드 둘, 연산 몇 개 정도의 작은 테스트에 씁니다. 스핀 루프는 무한히 반복할 수 있으므로 처음에는 "Model exceeded maximum number of branches" 오류가 났습니다. `preemption_bound`로 선점 횟수를 제한하고, 루프 안에서 `loom::thread::yield_now()`로 "다른 스레드가 진행해야 나도 진행할 수 있다"고 알려 해결했습니다. 대부분의 실제 버그는 선점 두세 번이면 드러난다는 연구 결과가 이 제한의 근거입니다.
- **`SeqCst`를 완전히 모델링하지 않습니다.** loom은 `SeqCst` 접근을 `AcqRel`처럼 약하게 다루므로, `SeqCst`에 기대는 올바른 코드를 실패로 보고할 수 있습니다(거짓 경보). 문서에 한계가 정리되어 있습니다.
- **loom은 Miri를 대체하지 않습니다.** Miri(27장)는 `unsafe` 코드의 정의되지 않은 동작과 데이터 경쟁을 찾고, 무작위 스케줄로 약한 메모리 효과도 일부 흉내 냅니다. loom은 동시성 알고리즘의 모든 실행 순서를 탐색합니다. 둘은 보완 관계이며, 이 장의 `unsafe` 코드는 nightly 도구 체인이 있는 환경에서 `cargo +nightly miri test -p ch31-atomics`로 함께 검사하기를 권합니다. 이 책을 검증한 환경에서는 nightly 도구 체인을 내려받을 수 없어 Miri는 실행하지 못했습니다.

## 31.10 흔한 실수와 컴파일러 메시지 읽기

이 절의 메시지는 Rust 1.97의 실제 출력이며, `code/ch31-atomics/src/mistakes.rs`의 문서 테스트가 검증합니다.

### 실수 1: 원자적 타입에 연산자 사용

```rust,ignore
static COUNT: AtomicUsize = AtomicUsize::new(0);
COUNT += 1;
```

```text
error[E0368]: binary assignment operation `+=` cannot be applied to type `Atomic<usize>`
 --> src/main.rs:4:5
  |
4 |     COUNT += 1;
  |     -----^^^^^
  |     |
  |     cannot use `+=` on type `Atomic<usize>`
  |
note: `Atomic<usize>` does not implement `AddAssign<{integer}>`
```

원자적 타입은 연산자를 구현하지 않습니다. 어떤 순서로 할지 정해야 하기 때문입니다. `COUNT.fetch_add(1, Ordering::Relaxed)`를 쓰십시오. 메시지의 `Atomic<usize>`는 최근 버전의 표준 라이브러리가 `AtomicUsize`를 제네릭 타입 `Atomic<usize>`의 별칭으로 정의하기 때문에 나타나는 이름이며, 같은 타입입니다.

### 실수 2: 연산이 허용하지 않는 순서

```rust,ignore
flag.store(true, Ordering::Acquire);
```

```text
error: atomic stores cannot have `Acquire` or `AcqRel` ordering
 --> src/main.rs:4:22
  |
4 |     flag.store(true, Ordering::Acquire);
  |                      ^^^^^^^^^^^^^^^^^
  |
  = help: consider using ordering modes `Release`, `SeqCst` or `Relaxed`
  = note: `#[deny(invalid_atomic_ordering)]` on by default
```

Acquire는 **읽기**에 붙는 순서이므로 쓰기에는 의미가 없습니다. 반대로 `load(Release)`도 같은 린트에 걸립니다. 순서가 상수일 때는 이 린트가 컴파일 시간에 잡지만, 순서를 변수로 넘기면 실행 시간에 `there is no such thing as an acquire store`라는 패닉이 납니다. 순서는 알고리즘의 일부이므로 상수로 쓰는 것이 좋습니다.

### 실수 3: compare_exchange의 실패 순서

```rust,ignore
x.compare_exchange(0, 1, Ordering::Acquire, Ordering::Release);
```

```text
error: `compare_exchange`'s failure ordering may not be `Release` or `AcqRel`, since a failed `compare_exchange` does not result in a write
 --> src/main.rs:4:57
  |
4 |     let _ = x.compare_exchange(0, 1, Ordering::Acquire, Ordering::Release);
  |                                                         ^^^^^^^^^^^^^^^^^ invalid failure ordering
  |
  = help: consider using `Acquire` or `Relaxed` failure ordering instead
```

메시지가 이유까지 설명합니다. 실패한 `compare_exchange`는 읽기만 하므로 Release가 의미 없습니다. 실패했을 때 읽은 값으로 다른 데이터를 읽어야 한다면 `Acquire`, 다시 시도만 한다면 `Relaxed`를 씁니다.

### 실수 4: Sync 없이 UnsafeCell을 공유

직접 락을 만들면서 `unsafe impl Sync`를 빠뜨리면 이런 오류가 납니다.

```rust,ignore
struct MyLock { value: UnsafeCell<i32> }
let lock = MyLock { value: UnsafeCell::new(0) };
std::thread::scope(|s| {
    s.spawn(|| unsafe { *lock.value.get() += 1 });
});
```

```text
error[E0277]: `UnsafeCell<i32>` cannot be shared between threads safely
 --> src/main.rs:6:17
  |
6 |         s.spawn(|| unsafe { *lock.value.get() += 1 });
  |           ----- ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ `UnsafeCell<i32>` cannot be shared between threads safely
  |           |
  |           required by a bound introduced by this call
  |
  = help: the trait `Sync` is not implemented for `UnsafeCell<i32>`
  = note: required for `&UnsafeCell<i32>` to implement `Send`
```

메시지가 `MyLock`이 아니라 `UnsafeCell<i32>`를 지목하는 것은 2021 에디션부터 클로저가 필드 단위로 캡처하기 때문입니다(`lock.value`만 빌림). 컴파일러가 막아 주는 것은 다행입니다. `unsafe impl Sync`를 붙이는 순간 "이 타입의 모든 공유 접근이 동기화되어 있다"는 증명 책임을 여러분이 집니다. 이 예제처럼 아무 동기화 없이 `Sync`를 붙이면 데이터 경쟁이 그대로 남습니다.

### 실수 5(논리 오류): 순서만 강하게 하면 된다는 착각

예제 31-1의 `load` + `store`를 `SeqCst`로 바꿔도 갱신은 사라집니다. 메모리 순서는 **보이는 순서**를 정할 뿐, 두 연산 사이에 다른 스레드가 끼어드는 것을 막지 않습니다. 원자성이 필요하면 RMW 연산이나 CAS 반복문을 써야 합니다. 반대 방향의 착각도 있습니다. 카운터를 Release/Acquire로 바꿨다고 그 카운터 값을 보고 다른 데이터가 준비되었다고 판단할 수 있는 것은 아닙니다. 그 데이터를 쓴 스레드가 같은 카운터에 **Release로 쓴** 값을 읽었을 때만 동기화가 성립합니다.

## 31.11 설계 관점: 원자적 연산은 마지막 수단

이 장에서 만든 것들은 표준 라이브러리와 `crossbeam`, `parking_lot`, `tokio`에 이미 더 잘 만들어져 있습니다. 직접 만들어 본 목적은 그 도구들을 정확히 이해하고, 필요할 때 그 내부를 읽을 수 있게 하는 것입니다.

**높은 수준의 도구부터 쓰십시오.** `Mutex`, `RwLock`, 채널, `OnceLock`, `LazyLock`, `Arc`로 표현할 수 있다면 그것이 맞습니다. 경합이 적은 `Mutex`는 원자적 연산 한두 개로 잠그고 풀므로 생각보다 빠릅니다. 원자적 타입을 직접 쓰는 것이 자연스러운 곳은 독립적인 카운터와 통계, 한 번 켜는 깃발, 그리고 측정으로 병목이 증명된 곳입니다.

**순서마다 근거를 쓰십시오.** `unsafe`에 SAFETY 주석을 쓰듯, `Relaxed`가 아닌 모든 순서에는 "무엇과 짝을 이루는가"를, `Relaxed`에는 "왜 다른 데이터와의 순서가 필요 없는가"를 적습니다. 근거를 쓸 수 없다면 이해하지 못한 것입니다.

**불변 조건을 타입으로 옮기십시오.** 일회용 채널은 "한 번만 보내고 한 번만 받는다"를 `self`를 소비하는 메서드로, "만든 스레드에서만 받는다"를 `!Send`로 표현했습니다. 원자적 상태 검사를 줄일수록 틀릴 곳도 줄어듭니다.

**검증 도구를 함께 쓰십시오.** 동시성 코드는 단위 테스트로 정확성을 보일 수 없습니다. loom으로 알고리즘을, Miri와 ThreadSanitizer로 `unsafe`와 데이터 경쟁을, 그리고 실제 다중 코어 하드웨어(가능하면 ARM 포함)에서 스트레스 테스트를 합니다.

## 요약

- 원자적 타입은 `&self`로 나눌 수 없는 연산을 제공한다. 각 연산이 원자적이어도 `load` 후 `store`처럼 연산을 이어 붙이면 갱신을 잃는다. 읽기-수정-쓰기 연산(`fetch_add`, `swap`, `compare_exchange`)을 쓴다.
- `compare_exchange`(반복문에서는 `_weak`)와 `fetch_update`로 임의의 갱신을 잠금 없이 만든다. `fetch_*`는 이전 값을 돌려준다. 포인터 CAS에는 ABA 문제가 있다.
- 컴파일러와 CPU는 메모리 연산의 순서를 바꾼다. x86_64에서도 저장 버퍼 때문에 "불가능해 보이는" 결과가 실제로 관찰된다.
- 메모리 순서는 happens-before 관계를 만든다. `Relaxed`는 원자성만, Release 쓰기와 그 값을 읽은 Acquire 읽기는 그 이전의 모든 쓰기를 알리고, `SeqCst`는 여러 변수에 걸친 단일한 전역 순서를 더한다. 강한 순서가 잘못된 알고리즘을 고쳐 주지는 않는다.
- 펜스는 변수에 묶이지 않은 장벽이며, 조건부 동기화(`Arc` 해제)에 쓴다.
- 스핀 락은 Acquire로 잠그고 Release로 푼다. 일회용 채널은 Release/Acquire 메시지 전달과 park/unpark로, `Arc`는 Relaxed 증가, Release 감소, Acquire 펜스로 만든다. 정확히 한 번, 특정 스레드 같은 불변 조건은 타입으로 표현한다.
- 원자적 연산의 비용은 캐시 라인 이동에서 온다. 서로 다른 변수가 같은 라인에 있으면 거짓 공유가 생기므로 `#[repr(align(64))]`나 `CachePadded`로 분리한다.
- loom은 모든 실행 순서와 메모리 모델이 허용하는 값을 탐색해, 하드웨어에서 재현되지 않는 버그를 결정론적으로 찾는다.

## 퀴즈

**문제 1.** 여러 스레드가 요청 수를 세는 카운터를 증가시키고, 프로그램이 끝날 때 한 번 출력합니다. 증가에 알맞은 순서는 무엇일까요?

1. `Relaxed`
2. `Release`
3. `AcqRel`
4. `SeqCst`

<details>
<summary>정답 보기</summary>

**1번**입니다. 카운터 값 자체만 중요하고 그것으로 다른 데이터를 알리지 않으므로 원자성만 있으면 됩니다. `Relaxed`라도 한 변수의 수정 순서는 모든 스레드가 동의하므로 증가는 사라지지 않습니다. 마지막에 값을 읽을 때도 스레드를 `join`했다면 `join`이 happens-before를 만들어 주므로 `Relaxed` 읽기로 충분합니다.

</details>

**문제 2.** 다음 코드에서 스레드 2의 단언은 항상 성공할까요?

```rust,ignore
// thread 1
DATA.store(42, Relaxed);
READY.store(true, Relaxed);

// thread 2
if READY.load(Acquire) {
    assert_eq!(DATA.load(Relaxed), 42);
}
```

<details>
<summary>정답 보기</summary>

**보장되지 않습니다.** Acquire 읽기는 **Release(또는 그보다 강한) 쓰기**의 값을 읽었을 때만 동기화를 만듭니다. 스레드 1의 `READY` 쓰기가 `Relaxed`이므로 짝이 성립하지 않고, 스레드 2는 `true`를 보고도 `DATA`의 옛 값 `0`을 볼 수 있습니다. 동기화에는 **양쪽**이 모두 필요합니다. x86_64에서는 대개 우연히 성공하지만, 컴파일러가 두 쓰기의 순서를 바꿀 수 있고 ARM에서는 실제로 실패합니다.

</details>

**문제 3.** `x`가 `5`일 때 `x.fetch_add(3, Relaxed)`가 돌려주는 값과, 호출 후 `x`의 값은 무엇일까요?

<details>
<summary>정답 보기</summary>

돌려주는 값은 **이전 값 `5`**, 호출 후 값은 `8`입니다. `fetch_*` 계열은 모두 이전 값을 돌려주며, 이 덕분에 "내가 받은 번호" 같은 용도로 쓸 수 있습니다. `code/ch31-atomics/tests/quiz.rs`에서 확인합니다.

</details>

**문제 4.** `x`가 `10`일 때 `x.compare_exchange(7, 99, Relaxed, Relaxed)`는 무엇을 돌려주고, `x`는 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**`Err(10)`** 을 돌려주고 `x`는 `10`으로 그대로입니다. 현재 값이 기대한 `7`이 아니므로 교환하지 않고, 실제 값을 `Err`에 담아 줍니다. CAS 반복문은 이 값을 다음 시도의 기대값으로 씁니다. 이어서 `compare_exchange(10, 99, ...)`를 하면 `Ok(10)`을 돌려주고 `x`는 `99`가 됩니다.

</details>

**문제 5.** 31.7절의 `MyArc::drop`에서 `fence(Acquire)`를 지우면 어떤 문제가 생길 수 있을까요?

<details>
<summary>정답 보기</summary>

마지막 소유자가 데이터를 해제할 때, 다른 스레드가 해제 전에 하던 데이터 사용이 끝났다는 보장(happens-before)이 사라집니다. 다른 스레드의 Release 감소와 짝을 이룰 Acquire가 없기 때문입니다. 그러면 해제(그리고 `T`의 소멸자)가 다른 스레드의 마지막 읽기나 쓰기와 경쟁할 수 있고, 이는 데이터 경쟁, 즉 정의되지 않은 동작입니다. 감소를 `AcqRel`로 바꿔도 해결되지만, 그러면 모든 감소가 Acquire 비용을 냅니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch31-atomics/src/solutions.rs`(연습 문제 3은 `src/my_arc.rs`)에 있습니다.

### 연습 문제 1: 잠금 없는 통계 수집기

여러 스레드가 지연 시간을 기록하는 `AtomicStats`를 만드십시오. `record(&self, value: u64)`는 개수, 합, 최솟값, 최댓값을 갱신하고, `snapshot(&self)`은 `(개수, 합, Option<최소>, Option<최대>)`를 돌려줍니다. 기록이 없으면 최소와 최대는 `None`입니다. 어떤 순서를 써야 할까요?

<details>
<summary>정답 보기</summary>

`fetch_add`, `fetch_min`, `fetch_max`를 모두 `Relaxed`로 씁니다. 네 값은 서로 독립적인 통계이며 다른 데이터를 알리지 않습니다. 최솟값은 `u64::MAX`에서 시작하고, `snapshot`은 개수가 0이면 `None`을 돌려줍니다.

알아 둘 점은 기록이 진행 중일 때 `snapshot`의 네 값이 **서로 다른 순간의 값**일 수 있다는 것입니다(개수는 새 기록을 반영했지만 합은 아직인 경우). 통계 목적으로는 대개 괜찮습니다. 네 값이 항상 일관되어야 한다면 `Mutex`가 맞는 도구입니다. 원자적 변수 여러 개는 하나의 원자적 단위가 되지 않습니다.

</details>

### 연습 문제 2: 한 번만 초기화되는 값

`OnceLock::get_or_init`의 작은 버전 `Lazy<T>`를 만드십시오. 상태를 `UNINIT`, `RUNNING`, `DONE` 세 값으로 표현하는 `AtomicU8`과 `UnsafeCell<MaybeUninit<T>>`를 씁니다. 여러 스레드가 동시에 불러도 초기화 함수는 한 번만 실행되어야 합니다. 초기화 함수가 패닉하면 어떻게 해야 할까요?

<details>
<summary>정답 보기</summary>

```rust,ignore
match self.state.compare_exchange(UNINIT, RUNNING, Acquire, Acquire) {
    Ok(_) => { /* run f, write the value, then */ self.state.store(DONE, Release); }
    Err(DONE) => {}
    Err(_) => while self.state.load(Acquire) == RUNNING { spin_loop() }, // then retry
}
// SAFETY: DONE was observed with Acquire, pairing with the Release store above.
unsafe { (*self.value.get()).assume_init_ref() }
```

- `UNINIT → RUNNING` CAS에서 이긴 스레드 하나만 초기화합니다.
- 값을 쓴 뒤 `DONE`을 **Release**로 저장하고, 다른 스레드는 `DONE`을 **Acquire**로 확인한 뒤 값을 읽습니다. 메시지 전달 패턴입니다.
- 초기화 함수가 패닉하면 상태가 `RUNNING`에 영원히 머물러 다른 스레드가 끝없이 기다립니다. 정답 코드는 `Drop`에서 상태를 `UNINIT`으로 되돌리는 가드를 두고, 성공하면 `mem::forget`으로 가드를 버립니다. 표준 `OnceLock`도 패닉 뒤에 다시 초기화를 시도할 수 있게 합니다.
- `T: Send + Sync`일 때만 `Sync`를 구현합니다. 여러 스레드가 `&T`를 얻고(`Sync`), 값이 초기화한 스레드에서 다른 스레드로 넘어가기 때문입니다(`Send`).

실무에서는 표준 `OnceLock`과 `LazyLock`을 쓰십시오. 기다리는 스레드를 바쁘게 돌리지 않고 재웁니다.

</details>

### 연습 문제 3: MyArc::get_mut

`MyArc`에 `fn get_mut(this: &mut Self) -> Option<&mut T>`를 추가하십시오. 다른 `MyArc`가 없을 때만 `Some`을 돌려줍니다. 카운트를 어떤 순서로 읽어야 할까요? 표준 `Arc::get_mut`처럼 `self`가 아닌 `this`를 받는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

카운트를 **Acquire**로 읽고 1이면 가변 참조를 줍니다. 다른 소유자들의 Release 감소와 짝을 이뤄 그들의 데이터 사용이 끝났음을 보장합니다. `Relaxed`로 읽으면 다른 스레드가 해제 직전에 한 읽기와 우리의 쓰기가 경쟁할 수 있습니다. `&mut this`를 받으므로 검사와 사용 사이에 누군가 이 `MyArc`를 복제할 수도 없습니다.

`this`를 받는 연관 함수로 만드는 이유는 `MyArc<T>`가 `Deref<Target = T>`이기 때문입니다. `arc.get_mut()`이라는 메서드로 만들면 `T`에 같은 이름의 메서드가 있을 때 혼동되므로, 표준 스마트 포인터는 `Arc::get_mut(&mut arc)`처럼 호출하게 합니다(17장).

</details>

### 연습 문제 4 (도전): 잠금 없는 SPSC 링 버퍼

고정 크기 배열 위에 **단일 생산자 단일 소비자(SPSC)** 큐를 만드십시오. `spsc::<T, N>()`은 `(Producer, Consumer)`를 돌려주고, `push`는 가득 차면 값을 `Err`로 돌려주며, `pop`은 비어 있으면 `None`입니다. 생산자만 `tail`을, 소비자만 `head`를 씁니다. 각 원자적 연산의 순서를 논증하고, 한 스레드가 10만 개를 넣고 다른 스레드가 순서대로 꺼내는 스트레스 테스트를 작성하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
// push (producer)
let tail = r.tail.load(Relaxed);   // only we write tail
let head = r.head.load(Acquire);   // the consumer finished reading slots before head
if tail.wrapping_sub(head) == N { return Err(value); }
unsafe { (*r.slots[tail % N].get()).write(value) };
r.tail.store(tail.wrapping_add(1), Release); // publish the slot

// pop (consumer)
let head = r.head.load(Relaxed);   // only we write head
let tail = r.tail.load(Acquire);   // pairs with the producer's Release
if head == tail { return None; }
let value = unsafe { (*r.slots[head % N].get()).assume_init_read() };
r.head.store(head.wrapping_add(1), Release); // hand the slot back
```

- **자기 인덱스는 `Relaxed`로 읽습니다.** 그 인덱스를 쓰는 것은 자기 자신뿐이기 때문입니다.
- **`tail`의 Release/Acquire**는 생산자가 칸에 쓴 값을 소비자에게 알립니다.
- **`head`의 Release/Acquire**는 반대 방향입니다. 소비자가 칸을 다 읽었다는 사실을 알려, 생산자가 그 칸을 덮어쓰는 것과 소비자의 읽기가 경쟁하지 않게 합니다. 이 방향을 빠뜨리기 쉽습니다.
- 인덱스를 `N`으로 나눈 나머지가 아니라 계속 증가하는 값으로 두고 `wrapping_sub`로 길이를 계산하면, `head == tail`(빔)과 `tail - head == N`(가득 참)을 구별할 수 있습니다.
- `Producer`와 `Consumer`가 `Clone`이 아니고 `push`/`pop`이 `&mut self`를 받으므로, "생산자와 소비자가 각각 하나"라는 전제를 타입이 보장합니다.
- 큐에 남은 값은 `Ring`의 `Drop`에서 `[head, tail)` 구간을 해제합니다.

실무에서는 `crossbeam-queue`의 `ArrayQueue`(다중 생산자 다중 소비자)나 `rtrb` 같은 크레이트를 쓰며, 이들은 `head`와 `tail`을 서로 다른 캐시 라인에 두고 상대 인덱스를 지역에 캐시해 원자적 읽기도 줄입니다. 31.8절의 거짓 공유를 적용해 보는 것도 좋은 추가 연습입니다.

</details>

## 더 읽을거리

- Mara Bos, 『Rust Atomics and Locks』(O'Reilly, 2023, 저자 웹사이트 marabos.nl에서 무료 공개): 이 장의 주제를 책 한 권으로 다룬, Rust 동시성 프리미티브의 표준 참고서
- `std::sync::atomic` 모듈 문서와 『The Rustonomicon』의 "Atomics" 장
- cppreference의 "std::memory_order": Rust가 따르는 C++20 메모리 모델의 정확한 정의
- Jeff Preshing의 블로그 글 "Memory Reordering Caught in the Act": 예제 31-2와 같은 실험을 C++로 한 고전적인 글
- `loom` 저장소의 README와 문서: 모델 검사의 사용법과 한계
- `crossbeam`, `parking_lot`의 소스: 실무 수준의 잠금 없는 자료 구조와 락 구현

다음 장은 이 책의 마지막 프로젝트입니다. 28장에서 만든 퓨처와 웨이커, 이 장의 원자적 연산과 스레드 깨우기를 리눅스 `epoll`과 결합해, 실제 TCP 소켓을 다루는 미니 async 런타임을 만듭니다.
