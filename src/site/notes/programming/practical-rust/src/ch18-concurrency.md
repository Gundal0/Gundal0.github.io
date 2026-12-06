---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch18-concurrency/","dg-note-properties":{}}
---


# 18장 동시성: 스레드, 채널, 공유 상태

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 스레드를 만들고 `join`으로 결과를 받으며, 스레드의 패닉을 처리할 수 있다.
> - 범위 스레드(`thread::scope`)로 지역 데이터를 빌려 쓰는 병렬 코드를 작성할 수 있다.
> - 채널로 스레드 사이에 메시지를 보내고, 채널이 닫히는 조건과 역압력(back-pressure)을 설명할 수 있다.
> - `Arc<Mutex<T>>`와 `RwLock`으로 상태를 공유하고, 잠금 구간을 짧게 유지하며, 포이즈닝을 처리할 수 있다.
> - `Send`와 `Sync`의 의미를 설명하고, 컴파일러가 데이터 경쟁을 막는 원리를 말할 수 있다.
> - Rust가 막아 주지 **않는** 동시성 버그(교착 상태, 경쟁 조건)를 알고, 잠금 순서로 교착 상태를 피할 수 있다.

5장에서 "공유 XOR 가변" 규칙이 데이터 경쟁을 불가능하게 만든다고 했고, 13장과 17장에서는 스레드에 넘기는 값이 `'static`이어야 하며 `Rc`는 스레드로 보낼 수 없다는 것을 보았습니다. 이 장에서 그 조각들이 하나로 모입니다.

동시성 프로그래밍은 어렵기로 유명합니다. 데이터 경쟁은 드물게, 재현할 수 없게, 디버거를 붙이면 사라지는 방식으로 나타납니다. Rust의 약속은 **데이터 경쟁을 컴파일 시간에 막는다**는 것입니다. Rust 커뮤니티는 이것을 **"두려움 없는 동시성(fearless concurrency)"** 이라고 부릅니다. 다만 이 약속에는 분명한 범위가 있습니다. Rust는 교착 상태나 논리적 경쟁 조건까지 막아 주지는 않습니다. 이 장은 무엇이 보장되고 무엇이 보장되지 않는지를 정확히 구분하는 것을 목표로 합니다.

이 장은 운영체제 스레드를 다룹니다. 수많은 입출력 작업을 동시에 기다리는 일에는 23장의 `async`가 더 적합하며, 그 차이는 23장에서 설명합니다.

## 18.1 스레드 생성과 join

**예제 18-1** 스레드 생성과 join (`code/ch18-concurrency/examples/ex01_spawn_join.rs`)

```rust
//! 예제 18-1: 스레드 생성과 join.
//! 실행: cargo run -p ch18-concurrency --example ex01_spawn_join

use std::thread;
use std::time::Duration;

fn slow_square(n: u64) -> u64 {
    thread::sleep(Duration::from_millis(50));
    n * n
}

fn main() {
    // spawn returns a JoinHandle; join waits and hands back the closure's result.
    let handle = thread::spawn(|| slow_square(7));
    println!("main keeps working while the thread runs");
    let result = handle.join().expect("thread panicked");
    println!("result = {result}");

    // Several threads: start them all, then join them all.
    let handles: Vec<thread::JoinHandle<u64>> = (1..=4).map(|n| thread::spawn(move || slow_square(n))).collect();
    let results: Vec<u64> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    println!("results = {results:?}");

    // move: the thread takes ownership of what it uses.
    let words = vec![String::from("alpha"), String::from("beta")];
    let h = thread::spawn(move || words.iter().map(|w| w.len()).sum::<usize>());
    println!("total length = {}", h.join().unwrap());

    // A panic in a thread is reported through join() as an Err.
    let failing = thread::Builder::new()
        .name(String::from("worker-7"))
        .spawn(|| {
            if thread::current().name() == Some("worker-7") {
                panic!("something went wrong");
            }
        })
        .unwrap();
    println!("join on a panicked thread is_err = {}", failing.join().is_err());
}
```

```text
main keeps working while the thread runs
result = 49
results = [1, 4, 9, 16]
total length = 9
join on a panicked thread is_err = true
```

(스레드의 패닉 메시지 `thread 'worker-7' panicked at ... something went wrong`은 표준 오류로 출력되므로 위의 출력 사이 어딘가에 섞여 나타납니다.)

`thread::spawn`은 클로저를 받아 새 운영체제 스레드에서 실행하고, `JoinHandle<T>`를 돌려줍니다. `T`는 클로저의 반환 타입입니다. `handle.join()`은 스레드가 끝날 때까지 기다린 뒤 `Result<T, _>`를 돌려줍니다. 스레드가 정상적으로 끝나면 `Ok(반환값)`이고, 패닉으로 끝나면 `Err`입니다.

몇 가지 규칙을 정리합니다.

- **`spawn`의 클로저는 `'static`이고 `Send`여야 합니다.** 새 스레드는 그것을 만든 함수보다 오래 살 수 있으므로 지역 변수를 빌릴 수 없고(13장 실수 6), 다른 스레드로 옮겨지므로 `Send`여야 합니다(18.6절). 그래서 거의 항상 `move` 클로저를 씁니다(15장).
- **결과는 반환값으로 받습니다.** 공유 변수에 결과를 써 넣는 대신 클로저가 값을 돌려주고 `join`으로 받는 것이 가장 단순하고 안전합니다. 예제의 `results`처럼 여러 스레드를 먼저 모두 시작한 뒤 차례로 `join`하면 스레드들이 병렬로 실행됩니다. `spawn`하자마자 `join`하면 순차 실행과 다를 바 없습니다.
- **스레드의 패닉은 그 스레드만 멈춥니다.** 9장에서 패닉은 언와인딩으로 스레드를 끝낸다고 했습니다. 패닉은 다른 스레드로 전파되지 않고, `join`의 `Err`로 전달됩니다. 무시할지, 다시 패닉할지(`unwrap`), 복구할지는 `join`하는 쪽이 정합니다.
- **`main`이 끝나면 프로세스가 끝납니다.** `join`하지 않은 스레드는 일을 끝내지 못한 채 강제로 종료됩니다. 결과가 필요 없더라도 스레드가 일을 마쳐야 한다면 반드시 `join`하십시오.

`thread::Builder`는 스레드 이름과 스택 크기를 정할 수 있게 해 줍니다. 이름은 패닉 메시지와 디버거에 표시되므로 오래 사는 작업 스레드에는 이름을 붙이는 것이 좋습니다. `thread::available_parallelism()`은 하드웨어가 동시에 실행할 수 있는 스레드 수의 추정치를 돌려주며, 작업을 몇 개의 스레드로 나눌지 정할 때 씁니다.

## 18.2 범위 스레드

`spawn`의 `'static` 요구는 불편할 때가 많습니다. 큰 벡터를 여러 스레드가 나눠 읽고 싶을 뿐인데, 벡터를 `Arc`로 감싸거나 조각마다 복사해야 합니다. 함수가 끝나기 전에 모든 스레드를 `join`한다면 빌려도 안전할 텐데, `spawn`의 시그니처만으로는 그것을 보장할 수 없습니다.

**범위 스레드(scoped thread)** 는 그 보장을 제공합니다(Rust 1.63). `thread::scope(|s| { ... })` 안에서 `s.spawn`으로 만든 스레드는 **`scope`가 돌아가기 전에 반드시 모두 `join`됩니다.** 그래서 범위 바깥의 지역 데이터를 빌릴 수 있습니다.

**예제 18-2** 범위 스레드: 지역 데이터를 빌려 쓰는 스레드 (`code/ch18-concurrency/examples/ex02_scoped.rs`)

```rust
//! 예제 18-2: 범위 스레드 - 지역 데이터를 빌려 쓰는 스레드.
//! 실행: cargo run -p ch18-concurrency --example ex02_scoped

use std::thread;

fn main() {
    let data: Vec<u64> = (1..=1_000_000).collect();
    let mut labels = vec![String::from("a"), String::from("b"), String::from("c"), String::from("d")];

    // Every thread spawned inside the scope is joined before `scope` returns,
    // so the threads may borrow `data` and `labels` without `move` or Arc.
    let total = thread::scope(|s| {
        let chunk = data.len().div_ceil(4);
        let handles: Vec<_> = data.chunks(chunk).map(|part| s.spawn(move || part.iter().sum::<u64>())).collect();
        handles.into_iter().map(|h| h.join().unwrap()).sum::<u64>()
    });
    println!("parallel sum = {total}, expected = {}", 1_000_000u64 * 1_000_001 / 2);

    // Disjoint mutable borrows: each thread gets its own element.
    thread::scope(|s| {
        for (i, label) in labels.iter_mut().enumerate() {
            s.spawn(move || label.push_str(&format!("-{i}")));
        }
    });
    println!("labels = {labels:?}");

    // Readers and one writer on different data at the same time.
    let mut log = Vec::new();
    thread::scope(|s| {
        s.spawn(|| println!("reader sees {} items", data.len()));
        s.spawn(|| log.push("written from a scoped thread"));
    });
    println!("log = {log:?}");
}
```

```text
parallel sum = 500000500000, expected = 500000500000
labels = ["a-0", "b-1", "c-2", "d-3"]
reader sees 1000000 items
log = ["written from a scoped thread"]
```

예제에서 세 가지를 확인할 수 있습니다.

- **공유 차용.** `data.chunks(chunk)`로 나눈 각 조각(`&[u64]`)을 스레드가 빌려 합계를 냅니다. 복사도, `Arc`도 없습니다. 각 스레드의 반환값을 `join`으로 모아 더합니다.
- **겹치지 않는 가변 차용.** `labels.iter_mut()`이 내주는 `&mut String`들은 서로 다른 원소를 가리키므로, 각 스레드가 자기 원소를 동시에 수정해도 됩니다. 5장의 차용 규칙이 스레드 사이에서도 그대로 성립합니다. 같은 원소를 두 스레드에 가변으로 빌려주는 코드는 컴파일되지 않습니다.
- **읽기와 쓰기의 공존.** 한 스레드는 `data`를 읽고 다른 스레드는 `log`에 씁니다. 서로 다른 데이터이므로 충돌이 없습니다.

범위 스레드는 "데이터를 나눠 병렬로 처리하고 결과를 합친다"는 가장 흔한 병렬 처리 패턴에 꼭 맞습니다. 연습 문제 1과 4가 이 패턴을 씁니다.

> **참고**: 이런 데이터 병렬 처리를 대규모로 해야 한다면 `rayon` 크레이트가 사실상 표준입니다. `data.par_iter().map(f).sum()`처럼 16장의 이터레이터에 `par_`를 붙이기만 하면 작업 훔치기(work stealing) 스레드 풀에서 병렬로 실행합니다.

## 18.3 채널로 메시지 주고받기

스레드 사이에서 데이터를 주고받는 방법은 크게 두 가지입니다. **메시지를 보내거나**(이 절), **메모리를 공유하거나**(다음 절). Go 언어의 격언 "메모리를 공유해서 통신하지 말고, 통신해서 메모리를 공유하라"는 전자를 권장합니다. Rust는 두 방식 모두를 안전하게 지원합니다.

`std::sync::mpsc`는 **mpsc(multiple producer, single consumer)** 채널을 제공합니다. 보내는 쪽(`Sender`)은 여럿일 수 있고, 받는 쪽(`Receiver`)은 하나입니다.

**예제 18-3** 채널로 메시지 주고받기 (`code/ch18-concurrency/examples/ex03_channels.rs`)

```rust
//! 예제 18-3: 채널로 메시지 주고받기.
//! 실행: cargo run -p ch18-concurrency --example ex03_channels

use std::sync::mpsc;
use std::thread;
use std::time::Duration;

#[derive(Debug)]
enum Event {
    Progress { worker: usize, done: u32 },
    Finished { worker: usize },
}

fn main() {
    // 1) One producer, one consumer. send() moves the value into the channel.
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        for word in ["hi", "from", "the", "thread"] {
            tx.send(word.to_string()).unwrap();
        }
    }); // tx is dropped here, which closes the channel
    let received: Vec<String> = rx.iter().collect(); // ends when all senders are gone
    println!("received = {received:?}");

    // 2) Multiple producers: clone the Sender.
    let (tx, rx) = mpsc::channel();
    for worker in 0..3 {
        let tx = tx.clone();
        thread::spawn(move || {
            for done in 1..=2 {
                tx.send(Event::Progress { worker, done }).unwrap();
            }
            tx.send(Event::Finished { worker }).unwrap();
        });
    }
    drop(tx); // drop the original, or rx.iter() would never end
    let mut finished = Vec::new();
    let mut progress = Vec::new();
    for event in rx {
        match event {
            Event::Progress { worker, done } => progress.push((worker, done)),
            Event::Finished { worker } => finished.push(worker),
        }
    }
    // Messages from different threads interleave unpredictably: sort before printing.
    progress.sort();
    finished.sort();
    println!("progress = {progress:?}");
    println!("finished = {finished:?}");

    // 3) A bounded channel applies back-pressure: send blocks when the buffer is full.
    let (tx, rx) = mpsc::sync_channel::<u32>(2);
    let producer = thread::spawn(move || {
        for i in 0..5 {
            tx.send(i).unwrap(); // waits while 2 items are already queued
        }
    });
    thread::sleep(Duration::from_millis(20));
    let got: Vec<u32> = rx.iter().collect();
    producer.join().unwrap();
    println!("bounded channel delivered {got:?}");

    // 4) recv_timeout for consumers that must not wait forever
    let (_tx, rx) = mpsc::channel::<u32>();
    println!("recv_timeout = {:?}", rx.recv_timeout(Duration::from_millis(10)));
}
```

```text
received = ["hi", "from", "the", "thread"]
progress = [(0, 1), (0, 2), (1, 1), (1, 2), (2, 1), (2, 2)]
finished = [0, 1, 2]
bounded channel delivered [0, 1, 2, 3, 4]
recv_timeout = Err(Timeout)
```

**`send`는 소유권을 옮깁니다.** `tx.send(word.to_string())`은 `String`의 소유권을 채널로, 결국 받는 스레드로 넘깁니다. 보낸 뒤에는 보낸 쪽이 그 값을 쓸 수 없습니다. 4장의 이동 규칙이 스레드 경계에서 동작하는 모습이며, 바로 이것 때문에 메시지 전달이 안전합니다. 같은 데이터를 두 스레드가 동시에 가지는 일이 원천적으로 없습니다.

**채널은 모든 `Sender`가 해제되면 닫힙니다.** `rx.recv()`는 메시지가 올 때까지 기다리고, 채널이 닫혀 더 올 메시지가 없으면 `Err`를 돌려줍니다. `rx.iter()`와 `for event in rx`는 이 시점에 반복을 끝냅니다. 여러 생산자 예제에서 반복문 앞의 `drop(tx)`가 중요합니다. 원래의 `tx`는 복제만 하고 쓰지 않았는데, 이것을 해제하지 않으면 채널이 영원히 닫히지 않아 `for` 반복문이 끝나지 않습니다. 채널을 쓰는 프로그램이 멈춰 있다면 가장 먼저 의심할 곳입니다.

**메시지의 도착 순서.** 한 생산자가 보낸 메시지들은 보낸 순서대로 도착하지만, 여러 생산자의 메시지가 어떻게 섞일지는 정해져 있지 않습니다. 예제는 결과를 정렬해서 출력합니다. 10장의 `HashMap` 순서처럼, 테스트가 이 순서에 의존하면 가끔 실패하는 테스트가 됩니다.

**열거형 메시지.** 메시지 타입을 8장의 열거형으로 정의하면, 받는 쪽은 `match`로 모든 종류를 처리했는지 컴파일러의 검사를 받습니다. 채널로 통신하는 스레드들은 사실상 **메시지 프로토콜**로 대화하는 것이고, 열거형이 그 프로토콜의 명세가 됩니다.

**제한된 채널과 역압력.** `mpsc::channel()`은 버퍼가 무제한입니다. 생산자가 소비자보다 빠르면 메모리가 계속 늘어납니다. `mpsc::sync_channel(n)`은 버퍼를 n개로 제한하고, 버퍼가 가득 차면 `send`가 소비자가 꺼내 갈 때까지 기다립니다. 이렇게 느린 소비자가 빠른 생산자의 속도를 늦추는 것을 **역압력(back-pressure)** 이라고 부르며, 오래 실행되는 시스템에서는 거의 항상 필요합니다. 21장의 웹 서버와 26장의 채팅 서버에서 다시 다룹니다.

> **참고**: 표준 라이브러리의 채널은 기능이 단순합니다. 여러 소비자, `select`(여러 채널 중 먼저 오는 것 받기)가 필요하면 `crossbeam-channel`이나 `flume` 크레이트를 씁니다. 31장에서는 채널을 직접 만들어 봅니다.

## 18.4 Mutex와 RwLock

채널 대신 데이터를 직접 공유해야 할 때도 있습니다. 여러 스레드가 하나의 카운터, 캐시, 설정을 함께 읽고 쓰는 경우입니다. 이때 쓰는 것이 **뮤텍스(mutex, mutual exclusion)** 입니다.

**예제 18-4** Mutex, RwLock, 그리고 포이즈닝 (`code/ch18-concurrency/examples/ex04_mutex_rwlock.rs`)

```rust
//! 예제 18-4: Mutex, RwLock, 그리고 포이즈닝.
//! 실행: cargo run -p ch18-concurrency --example ex04_mutex_rwlock

use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use std::thread;

fn main() {
    // 1) A counter shared by 8 threads
    let counter = Arc::new(Mutex::new(0u64));
    let handles: Vec<_> = (0..8)
        .map(|_| {
            let counter = Arc::clone(&counter);
            thread::spawn(move || {
                for _ in 0..1000 {
                    *counter.lock().unwrap() += 1; // the guard unlocks at the end of the statement
                }
            })
        })
        .collect();
    for h in handles {
        h.join().unwrap();
    }
    println!("counter = {}", *counter.lock().unwrap());

    // 2) Keep the critical section short: compute outside, lock only to publish.
    let results = Arc::new(Mutex::new(HashMap::new()));
    thread::scope(|s| {
        for n in 1..=5u64 {
            let results = &results; // scoped threads can borrow the Arc
            s.spawn(move || {
                let value: u64 = (1..=n).product(); // work without holding the lock
                results.lock().unwrap().insert(n, value);
            });
        }
    });
    let mut pairs: Vec<_> = results.lock().unwrap().iter().map(|(&k, &v)| (k, v)).collect();
    pairs.sort();
    println!("factorials = {pairs:?}");

    // 3) RwLock: many readers at once, or one writer.
    let config = RwLock::new(String::from("v1"));
    thread::scope(|s| {
        for _ in 0..3 {
            s.spawn(|| {
                let c = config.read().unwrap();
                assert!(c.starts_with('v'));
            });
        }
    });
    *config.write().unwrap() = String::from("v2");
    println!("config = {}", config.read().unwrap());

    // 4) Poisoning: a thread panicked while holding the lock.
    let shared = Arc::new(Mutex::new(vec![1, 2, 3]));
    let s2 = Arc::clone(&shared);
    let r = thread::spawn(move || {
        let mut v = s2.lock().unwrap();
        v.push(4);
        panic!("crash while holding the lock");
    })
    .join();
    println!("thread panicked = {}", r.is_err());
    match shared.lock() {
        Ok(v) => println!("not poisoned: {v:?}"),
        Err(poisoned) => {
            let v = poisoned.into_inner(); // the data is still there; decide whether it is usable
            println!("poisoned, recovered data = {v:?}");
        }
    }
}
```

```text
counter = 8000
factorials = [(1, 1), (2, 2), (3, 6), (4, 24), (5, 120)]
config = v2
thread panicked = true
poisoned, recovered data = [1, 2, 3, 4]
```

### Mutex와 잠금 가드

`Mutex<T>`는 값 `T`를 감싸고, 한 번에 한 스레드만 그 값에 접근하게 합니다. `lock()`을 호출하면 다른 스레드가 잠금을 풀 때까지 기다린 뒤 **`MutexGuard<T>`** 를 돌려줍니다. 가드는 17장의 `RefMut`처럼 `Deref`/`DerefMut`으로 안의 값에 접근하게 해 주고, 해제될 때(`Drop`) 잠금을 풉니다.

이 설계의 장점은 다른 언어의 뮤텍스와 비교하면 분명해집니다.

- **데이터와 잠금이 하나입니다.** C나 Java에서는 뮤텍스와 그것이 보호하는 데이터가 별개라서, 잠금 없이 데이터에 접근하는 실수를 컴파일러가 막지 못합니다. Rust에서는 데이터가 `Mutex` **안에** 있으므로, `lock()`을 거치지 않고는 데이터에 접근할 방법이 없습니다.
- **잠금 해제를 잊을 수 없습니다.** 가드가 스코프를 벗어나면 자동으로 풀립니다(4장의 RAII). 함수 중간에 `return`하거나 `?`로 오류를 전파하거나 패닉해도 마찬가지입니다.

`Mutex<T>`는 17장의 `RefCell<T>`의 다중 스레드 버전이라고 생각할 수 있습니다. 둘 다 `&self`로 내부 값을 바꾸게 해 주지만, `RefCell`은 충돌하면 패닉하고 `Mutex`는 기다립니다.

### 잠금 구간을 짧게

예제의 첫 부분에서 `*counter.lock().unwrap() += 1;`은 가드를 이름 없는 임시 값으로 쓰므로, 4장의 규칙대로 **문장이 끝나는 즉시** 잠금이 풀립니다. 4장 실수 6에서 본 `let _ = mutex.lock()`이 잠금을 즉시 풀어 버리는 것과 같은 규칙의 다른 면입니다.

두 번째 부분은 중요한 원칙을 보여 줍니다. **잠금은 공유 데이터에 접근하는 동안만 잡으십시오.** 팩토리얼 계산은 잠금 **밖에서** 하고, 결과를 맵에 넣을 때만 잠금을 잡습니다. 잠금을 쥔 채 계산하면 다른 스레드들이 모두 기다려야 하므로 병렬 처리의 의미가 사라집니다. 잠금을 쥔 채 입출력을 하거나, 다른 잠금을 잡거나, 다른 함수의 콜백을 호출하는 것도 피해야 합니다(18.7절).

### RwLock

`RwLock<T>`(읽기-쓰기 잠금)는 **여러 읽기 또는 하나의 쓰기**를 허용합니다. `read()`는 공유 가드를, `write()`는 배타적 가드를 돌려줍니다. 5장의 "공유 XOR 가변"을 실행 시간에 구현한 것입니다. 설정처럼 읽기가 압도적으로 많은 데이터에 적합합니다. 다만 쓰기가 잦으면 오히려 `Mutex`보다 느릴 수 있고, 플랫폼에 따라 쓰기 스레드가 오래 기다릴 수 있습니다. 측정 없이 `RwLock`이 더 빠를 것이라고 가정하지 마십시오.

### 포이즈닝

`lock()`이 `Result`를 돌려주는 이유는 **포이즈닝(poisoning)** 때문입니다. 어떤 스레드가 잠금을 쥔 채 패닉하면, 그 데이터는 수정 도중의 일관되지 않은 상태일 수 있습니다. 그래서 `Mutex`는 "오염됨"으로 표시되고, 이후의 `lock()`은 `Err(PoisonError)`를 돌려줍니다.

`lock().unwrap()`은 "다른 스레드가 패닉했다면 나도 패닉하겠다"는 선택입니다. 대부분의 프로그램에서 합리적인 기본값입니다. 데이터가 여전히 쓸 만하다고 판단할 수 있다면, 예제처럼 `PoisonError::into_inner()`로 가드를 꺼내 계속 쓸 수 있습니다. 예제에서 패닉 직전에 넣은 `4`가 남아 있는 것을 볼 수 있습니다. 데이터가 수정 도중에 멈췄을 수 있다는 점을 기억하고 판단하십시오.

## 18.5 Arc

`Mutex`를 여러 스레드가 공유하려면 여러 스레드가 그것을 **소유**해야 합니다(`spawn`의 `'static` 요구). 17장의 `Rc`가 공유 소유를 제공하지만, `Rc`는 스레드로 보낼 수 없습니다. **`Arc<T>`(Atomically Reference Counted)** 는 참조 카운트를 원자적 연산(31장)으로 바꾸는, 스레드 안전한 `Rc`입니다. API는 `Rc`와 같습니다.

```rust,ignore
let counter = Arc::new(Mutex::new(0u64));
let handles: Vec<_> = (0..8)
    .map(|_| {
        let counter = Arc::clone(&counter); // one owner per thread
        thread::spawn(move || { /* ... */ })
    })
    .collect();
```

예제 18-4의 이 패턴, 즉 **"반복문 안에서 `Arc::clone`으로 같은 이름을 섀도잉한 뒤 `move`로 넘긴다"** 는 다중 스레드 Rust 코드에서 가장 자주 보는 관용구입니다. 15장 예제 15-3에서 일부 값만 이동하기 위해 블록 안에서 `clone`한 것과 같은 기법입니다.

| 단일 스레드 | 다중 스레드 | 차이 |
|---|---|---|
| `Rc<T>` | `Arc<T>` | 카운트 증감이 원자적 연산(약간 더 비쌈) |
| `RefCell<T>` | `Mutex<T>`, `RwLock<T>` | 충돌 시 패닉 대신 대기 |
| `Cell<T>` | `AtomicUsize` 등 원자적 타입 | 하드웨어 원자적 명령 |
| `Rc<RefCell<T>>` | `Arc<Mutex<T>>` | 위의 두 가지 |

`Arc`도 `Rc`처럼 안의 값을 읽기 전용으로만 줍니다(18.8절 실수 2). 공유하면서 바꾸려면 `Arc<Mutex<T>>`처럼 내부 가변성 타입과 조합합니다. 바꿀 필요가 없는 데이터, 즉 읽기 전용 설정이나 큰 참조 테이블은 `Arc<T>`만으로 충분하며 잠금 비용도 없습니다.

범위 스레드 안에서는 `Arc`가 필요 없는 경우가 많습니다. 예제 18-4의 두 번째 부분처럼 범위 스레드는 지역 변수를 빌릴 수 있으므로, `Mutex`를 `Arc` 없이 `&Mutex`로 공유해도 됩니다. `Arc`는 스레드의 수명이 정적으로 묶이지 않을 때, 즉 `thread::spawn`이나 스레드 풀을 쓸 때 필요합니다.

## 18.6 Send와 Sync

지금까지 본 규칙들, 즉 `Rc`는 보낼 수 없고, `Arc<RefCell<T>>`는 공유할 수 없고, `Arc<Mutex<T>>`는 된다는 것은 모두 두 마커 트레이트로 표현됩니다.

- **`Send`**: 이 타입의 값을 **다른 스레드로 옮겨도(소유권을 넘겨도)** 안전하다.
- **`Sync`**: 이 타입의 값을 **여러 스레드가 동시에 공유 참조로 접근해도** 안전하다. 정확히는, `&T`가 `Send`이면 `T`는 `Sync`이다.

**예제 18-5** Send와 Sync, 그리고 원자적 타입 (`code/ch18-concurrency/examples/ex05_send_sync.rs`)

```rust
//! 예제 18-5: Send와 Sync, 그리고 원자적 타입.
//! 실행: cargo run -p ch18-concurrency --example ex05_send_sync

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

fn is_send<T: Send>() -> bool {
    true
}
fn is_sync<T: Sync>() -> bool {
    true
}

// A compile-time table: each line only compiles if the bound holds.
fn checks() {
    let _ = (is_send::<String>(), is_sync::<String>());
    let _ = (is_send::<Vec<u8>>(), is_sync::<Vec<u8>>());
    let _ = (is_send::<Arc<i32>>(), is_sync::<Arc<i32>>());
    let _ = (is_send::<Mutex<Vec<u8>>>(), is_sync::<Mutex<Vec<u8>>>());
    let _ = (is_send::<Cell<i32>>(), is_send::<RefCell<i32>>()); // Send, but not Sync
    let _ = is_sync::<AtomicUsize>();
    // is_send::<Rc<i32>>();      // error: Rc is neither Send nor Sync
    // is_sync::<RefCell<i32>>(); // error: RefCell is not Sync
}

fn main() {
    checks();
    println!("all Send/Sync checks compiled");

    // An atomic counter: no lock, no guard (chapter 31 explains Ordering).
    let hits = Arc::new(AtomicUsize::new(0));
    thread::scope(|s| {
        for _ in 0..4 {
            s.spawn(|| {
                for _ in 0..250 {
                    hits.fetch_add(1, Ordering::Relaxed);
                }
            });
        }
    });
    println!("atomic hits = {}", hits.load(Ordering::Relaxed));

    // Rc vs Arc: same API, different guarantees.
    let rc = Rc::new(1);
    let arc = Arc::new(1);
    println!("Rc strong = {}, Arc strong = {}", Rc::strong_count(&rc), Arc::strong_count(&arc));
}
```

```text
all Send/Sync checks compiled
atomic hits = 1000
Rc strong = 1, Arc strong = 1
```

`checks` 함수는 실행되는 코드가 아니라 **컴파일 시간의 검증표**입니다. 각 줄은 그 타입이 해당 트레이트를 구현할 때만 컴파일됩니다. 주석 처리한 줄의 주석을 풀면 컴파일 오류가 납니다.

| 타입 | `Send` | `Sync` | 이유 |
|---|---|---|---|
| `i32`, `String`, `Vec<T>` (T가 둘 다일 때) | ✓ | ✓ | 소유한 데이터만 담음 |
| `Rc<T>` | ✗ | ✗ | 원자적이지 않은 참조 카운트 |
| `Arc<T>` (T: Send + Sync) | ✓ | ✓ | 원자적 참조 카운트 |
| `Cell<T>`, `RefCell<T>` | ✓ | ✗ | 옮기는 것은 되지만, 동시에 접근하면 내부 가변성이 경쟁을 일으킴 |
| `Mutex<T>` (T: Send) | ✓ | ✓ | 잠금이 배타적 접근을 보장 |
| `MutexGuard<T>` | ✗ | ✓ | 일부 플랫폼에서 잠금은 잡은 스레드가 풀어야 함 |
| 원시 포인터 `*const T`, `*mut T` | ✗ | ✗ | 컴파일러가 안전성을 알 수 없음(27장) |

`Send`와 `Sync`는 **자동 트레이트(auto trait)** 입니다. 28장의 `Unpin`처럼, 구조체의 모든 필드가 `Send`이면 구조체도 자동으로 `Send`가 됩니다. 필드 중 하나라도 `Rc`이면 구조체 전체가 `Send`가 아닙니다. 그래서 우리가 만든 타입에 대해 따로 신경 쓸 필요가 거의 없고, 컴파일러가 필드를 따라 판단합니다.

이제 `thread::spawn`의 시그니처를 읽을 수 있습니다.

```rust,ignore
pub fn spawn<F, T>(f: F) -> JoinHandle<T>
where
    F: FnOnce() -> T + Send + 'static,
    T: Send + 'static,
```

클로저는 한 번 호출되고(`FnOnce`, 15장), 다른 스레드로 옮겨지며(`Send`), 짧게 사는 참조를 담지 않아야(`'static`, 13장) 합니다. 반환값도 `join`하는 스레드로 옮겨지므로 `Send`여야 합니다. 클로저가 `Rc`를 캡처하면 클로저가 `Send`가 아니게 되어 17장 실수 4의 오류가 납니다.

**이것이 데이터 경쟁을 막는 원리입니다.** 데이터 경쟁이 일어나려면 두 스레드가 같은 메모리에 동시에 접근하고, 그중 하나 이상이 쓰기여야 합니다. 스레드 사이에 값을 넘기는 모든 API(`spawn`, `send`, `scope`)가 `Send`와 `Sync`를 요구하고, 내부 가변성을 주는 타입 중 동기화가 없는 것은 `Sync`가 아니므로, "공유되면서 동기화 없이 바뀌는 메모리"를 만들 방법이 안전한 코드에는 없습니다. 이 모든 것이 컴파일 시간에 검사되고 실행 비용은 전혀 없습니다.

`Send`나 `Sync`를 직접 구현하려면 `unsafe impl`이 필요합니다. 컴파일러가 검증할 수 없는 약속을 프로그래머가 하는 것이기 때문이며, 27장과 31장에서 다룹니다.

예제의 `AtomicUsize`는 잠금 없이 하드웨어의 원자적 명령으로 정수를 갱신하는 타입입니다. `fetch_add`의 두 번째 인수 `Ordering::Relaxed`는 메모리 순서로, 단순한 카운터에는 `Relaxed`로 충분하지만 그 의미를 이해하려면 31장 전체가 필요합니다.

## 18.7 교착 상태 피하기

Rust는 데이터 경쟁을 막지만, **교착 상태(deadlock)** 는 막지 못합니다. 교착 상태는 두 스레드가 서로 상대가 쥔 잠금을 기다리며 영원히 멈추는 상황입니다. 안전한 코드에서도 일어날 수 있고, 컴파일러는 경고하지 않습니다.

전형적인 예는 계좌 이체입니다. 스레드 A가 계좌 X에서 Y로 이체하며 X의 잠금을 잡고 Y를 기다리는 동안, 스레드 B가 Y에서 X로 이체하며 Y의 잠금을 잡고 X를 기다리면, 둘 다 영원히 기다립니다.

**예제 18-6** 교착 상태를 피하는 잠금 순서 (`code/ch18-concurrency/examples/ex06_deadlock.rs`)

```rust
//! 예제 18-6: 교착 상태를 피하는 잠금 순서.
//! 실행: cargo run -p ch18-concurrency --example ex06_deadlock

use std::sync::{Arc, Mutex};
use std::thread;

#[derive(Debug)]
struct Account {
    id: u32,
    balance: Mutex<i64>,
}

/// Locks are always taken in ascending id order, whatever the transfer direction.
/// Two opposite transfers can therefore never wait for each other forever.
fn transfer(from: &Account, to: &Account, amount: i64) -> bool {
    if from.id == to.id {
        return false;
    }
    let (first, second) = if from.id < to.id { (from, to) } else { (to, from) };
    let mut a = first.balance.lock().unwrap();
    let mut b = second.balance.lock().unwrap();
    let (from_bal, to_bal) = if from.id < to.id { (&mut *a, &mut *b) } else { (&mut *b, &mut *a) };
    if *from_bal < amount {
        return false;
    }
    *from_bal -= amount;
    *to_bal += amount;
    true
}

fn main() {
    let x = Arc::new(Account { id: 1, balance: Mutex::new(1000) });
    let y = Arc::new(Account { id: 2, balance: Mutex::new(1000) });

    let handles: Vec<_> = (0..4)
        .map(|i| {
            let (x, y) = (Arc::clone(&x), Arc::clone(&y));
            thread::spawn(move || {
                for _ in 0..1000 {
                    // Half the threads go x -> y, the other half y -> x.
                    if i % 2 == 0 { transfer(&x, &y, 1) } else { transfer(&y, &x, 1) };
                }
            })
        })
        .collect();
    for h in handles {
        h.join().unwrap();
    }
    let total = *x.balance.lock().unwrap() + *y.balance.lock().unwrap();
    println!("finished without deadlock; total = {total}");

    // try_lock never blocks: useful for detecting contention.
    let m = Mutex::new(0);
    let guard = m.lock().unwrap();
    println!("try_lock while held = {}", m.try_lock().is_ok());
    drop(guard);
    println!("try_lock after release = {}", m.try_lock().is_ok());
}
```

```text
finished without deadlock; total = 2000
try_lock while held = false
try_lock after release = true
```

해결책은 **모든 스레드가 같은 순서로 잠금을 잡는 것**입니다. 예제의 `transfer`는 이체 방향과 관계없이 항상 ID가 작은 계좌부터 잠급니다. 그러면 "X를 쥐고 Y를 기다리는" 스레드와 "Y를 쥐고 X를 기다리는" 스레드가 동시에 존재할 수 없습니다. 네 스레드가 반대 방향으로 천 번씩 이체해도 교착 상태 없이 끝나고, 잔액의 합도 보존됩니다.

교착 상태를 피하는 실용적인 원칙들은 다음과 같습니다.

- **잠금을 하나만 쓴다.** 관련된 데이터를 하나의 `Mutex` 안에 함께 두면 순서 문제가 사라집니다. 성능이 실제 문제가 될 때까지는 이것이 가장 단순합니다.
- **여러 잠금을 잡아야 한다면 순서를 정한다.** 예제처럼 ID, 주소 등 전역적으로 정해지는 순서를 씁니다.
- **잠금을 쥔 채 알 수 없는 코드를 호출하지 않는다.** 콜백, 트레이트 객체의 메서드, 다른 모듈의 함수는 내부에서 무엇을 잠글지 모릅니다. 17장 연습 문제 4의 "차용을 쥔 채 함수를 호출하지 않는다"와 같은 원칙입니다.
- **같은 스레드에서 같은 `Mutex`를 두 번 잠그지 않는다.** 표준 라이브러리의 `Mutex`는 재진입을 지원하지 않으므로, 이미 잡은 잠금을 다시 잡으려 하면 교착 상태에 빠지거나 패닉합니다(동작은 플랫폼에 따라 다릅니다).
- **기다릴 수 없다면 `try_lock`.** `try_lock`은 기다리지 않고 즉시 `Err`를 돌려줍니다. 경합을 감지하거나 다른 일을 먼저 할 때 씁니다.

> **주의**: 교착 상태 외에도 Rust가 막지 못하는 동시성 버그가 있습니다. **경쟁 조건(race condition)**, 즉 결과가 스레드 실행 순서에 따라 달라지는 **논리** 오류입니다. 예를 들어 "잔액을 읽고 → 잠금을 풀고 → 충분하면 다시 잠가서 뺀다"는 코드는 데이터 경쟁은 없지만, 두 단계 사이에 다른 스레드가 잔액을 바꿀 수 있어 잔액이 음수가 될 수 있습니다. 확인과 변경은 **한 번의 잠금 안에서** 해야 합니다. 예제의 `transfer`가 잔액 확인과 갱신을 같은 가드 안에서 하는 이유입니다.

## 18.8 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch18-concurrency/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 반복문 안에서 같은 값을 여러 스레드로 이동 (E0382)

```rust,compile_fail
fn main() {
    let data = vec![1, 2, 3];
    let mut handles = Vec::new();
    for _ in 0..2 {
        handles.push(std::thread::spawn(move || data.len()));
    }
}
```

```text
error[E0382]: use of moved value: `data`
 --> src/main.rs:5:41
  |
2 |     let data = vec![1, 2, 3];
  |         ---- move occurs because `data` has type `Vec<i32>`, which does not implement the `Copy` trait
3 |     let mut handles = Vec::new();
4 |     for _ in 0..2 {
  |     ------------- inside of this loop
5 |         handles.push(std::thread::spawn(move || data.len()));
  |                                         ^^^^^^^ ---- use occurs due to use in closure
  |                                         |
  |                                         value moved into closure here, in previous iteration of loop
  |
help: consider cloning the value before moving it into the closure
  |
5 ~         let value = data.clone();
6 ~         handles.push(std::thread::spawn(move || value.len()));
  |
```

4장 실수 2(반복문 안에서 이동)의 스레드 버전입니다. 첫 번째 반복에서 `data`가 첫 스레드로 이동했으므로 두 번째 스레드에 줄 것이 없습니다. 컴파일러는 복제를 제안하지만, 큰 데이터를 스레드마다 복사하는 것보다 `Arc::new(data)`로 감싸고 반복마다 `Arc::clone`하는 것이 낫습니다(18.5절). 스레드들이 반복문이 끝나기 전에 모두 `join`된다면 범위 스레드로 바꿔 빌리는 것이 가장 단순합니다(18.2절).

### 실수 2: Arc 안의 값을 수정 (E0596)

```rust,compile_fail
use std::sync::Arc;

fn main() {
    let shared = Arc::new(vec![1, 2, 3]);
    let s = Arc::clone(&shared);
    std::thread::spawn(move || s.push(4));
}
```

```text
error[E0596]: cannot borrow data in an `Arc` as mutable
 --> src/main.rs:6:32
  |
6 |     std::thread::spawn(move || s.push(4));
  |                                ^ cannot borrow as mutable
  |
  = help: trait `DerefMut` is required to modify through a dereference, but it is not implemented for `Arc<Vec<i32>>`
```

17장 실수 2와 같은 이유입니다. `Arc`는 공유 소유를 줄 뿐 가변 접근을 주지 않습니다. `Arc<Mutex<Vec<i32>>>`로 바꾸고 `s.lock().unwrap().push(4)`라고 씁니다.

### 실수 3: Arc<RefCell<T>>를 스레드 사이에 공유 (E0277)

```rust,compile_fail
use std::cell::RefCell;
use std::sync::Arc;

fn main() {
    let shared = Arc::new(RefCell::new(0));
    let s = Arc::clone(&shared);
    std::thread::spawn(move || *s.borrow_mut() += 1);
}
```

```text
error[E0277]: `RefCell<i32>` cannot be shared between threads safely
 --> src/main.rs:7:24
  |
7 |     std::thread::spawn(move || *s.borrow_mut() += 1);
  |     ------------------ ^^^^^^^^^^^^^^^^^^^^^^^^^^^^ `RefCell<i32>` cannot be shared between threads safely
  |     |
  |     required by a bound introduced by this call
  |
  = help: the trait `Sync` is not implemented for `RefCell<i32>`
  = note: if you want to do aliasing and mutation between multiple threads, use `std::sync::RwLock` instead
  = note: required for `Arc<RefCell<i32>>` to implement `Send`
```

17장의 `Rc<RefCell<T>>`를 `Rc`만 `Arc`로 바꿔 스레드에 옮기려는 시도입니다. 두 번째 `note`가 18.6절의 규칙을 정확히 보여 줍니다. `Arc<T>`가 `Send`이려면 `T`가 `Sync`여야 하는데(여러 스레드가 `T`를 공유하게 되므로), `RefCell`은 `Sync`가 아닙니다. 첫 번째 `note`가 해결책을 제안합니다. `RefCell`을 `Mutex`나 `RwLock`으로 바꾸십시오. 정수 하나라면 `AtomicI32`가 더 가볍습니다.

### 실수 4: 지역 Mutex의 가드를 반환 (E0515)

```rust,compile_fail
use std::sync::{Mutex, MutexGuard};

fn leak_guard() -> MutexGuard<'static, i32> {
    let m = Mutex::new(0);
    m.lock().unwrap()
}
```

```text
error[E0515]: cannot return value referencing local variable `m`
 --> src/lib.rs:5:5
  |
5 |     m.lock().unwrap()
  |     -^^^^^^^^^^^^^^^^
  |     |
  |     returns a value referencing data owned by the current function
  |     `m` is borrowed here
```

`MutexGuard<'a, T>`에는 라이프타임이 있습니다. 가드는 `Mutex`를 **빌린** 것이므로 `Mutex`보다 오래 살 수 없습니다(13장). 이 덕분에 "잠금이 해제된 뮤텍스를 가리키는 가드"나 "이미 사라진 뮤텍스의 가드" 같은 것이 존재할 수 없습니다. 가드를 함수 밖으로 돌려줘야 한다면 `Mutex`가 함수보다 오래 사는 곳(구조체 필드, `static`, 매개변수)에 있어야 합니다.

### 실수 5(논리 오류): 채널의 원래 Sender를 해제하지 않음

```rust,ignore
let (tx, rx) = mpsc::channel();
for i in 0..3 {
    let tx = tx.clone();
    thread::spawn(move || tx.send(i).unwrap());
}
// forgot: drop(tx);
for v in rx { println!("{v}"); } // prints 0, 1, 2 (in some order), then hangs forever
```

컴파일도 되고 메시지도 받지만, 프로그램이 끝나지 않습니다. `main`이 쥐고 있는 원래의 `tx`가 살아 있어 채널이 닫히지 않으므로, `for v in rx`가 영원히 다음 메시지를 기다립니다. 18.3절에서 말한 대로 반복문 앞에서 `drop(tx)`를 호출하거나, 원래 `tx`를 마지막 생산자에게 복제 없이 넘기십시오.

## 18.9 설계 관점: 공유하지 말고, 해야 한다면 작게

동시성 설계의 원칙을 선호하는 순서대로 정리합니다.

1. **공유하지 않는다.** 각 스레드가 자기 데이터를 소유하고 독립적으로 일한 뒤 결과를 돌려주는 구조가 가장 안전하고 빠릅니다. 범위 스레드와 `join`의 반환값만으로 충분한 경우가 많습니다(연습 문제 1, 4).
2. **메시지로 소유권을 넘긴다.** 스레드들이 협력해야 한다면 채널로 데이터를 넘깁니다. 한 시점에 데이터의 소유자는 하나이므로 잠금이 필요 없습니다. 상태를 가진 스레드 하나가 그 상태를 소유하고, 다른 스레드들은 메시지로 요청을 보내는 **액터(actor)** 구조가 이 원칙의 확장입니다(연습 문제 2, 21장, 26장).
3. **읽기 전용 데이터는 `Arc<T>`로 공유한다.** 바뀌지 않는 데이터는 잠금 없이 공유해도 안전합니다.
4. **바뀌는 데이터는 `Arc<Mutex<T>>`로, 잠금은 짧게.** 이것이 필요한 경우도 분명히 있습니다. 공유 캐시, 연결 풀, 전역 통계 같은 것입니다(연습 문제 3). 잠금 구간을 최소화하고, 잠금을 쥔 채 다른 일을 하지 마십시오.

연습 문제 4에서 같은 단어 빈도 계산을 두 방식으로 구현합니다. 스레드마다 지역 맵을 만들고 마지막에 합치는 방식(1번 원칙)과 하나의 `Mutex<HashMap>`을 공유하는 방식(4번)입니다. 둘 다 정확하지만, 후자는 모든 단어마다 잠금을 잡으므로 스레드가 늘어날수록 경합이 심해집니다. 공유를 줄이는 설계가 대개 더 빠르고, 더 단순하며, 더 확장 가능합니다.

## 요약

- `thread::spawn`은 `Send + 'static` 클로저를 새 스레드에서 실행하고 `JoinHandle`을 돌려준다. `join`은 결과를, 패닉이면 `Err`를 돌려준다. `main`이 끝나면 `join`하지 않은 스레드는 종료된다.
- 범위 스레드(`thread::scope`)는 범위가 끝나기 전에 모든 스레드를 `join`하므로 지역 데이터를 빌릴 수 있다. 겹치지 않는 가변 차용도 가능하다.
- `mpsc` 채널의 `send`는 값의 소유권을 옮긴다. 모든 `Sender`가 해제되면 채널이 닫힌다. `sync_channel`은 버퍼를 제한해 역압력을 준다.
- `Mutex<T>`는 데이터를 감싸며, `lock()`이 돌려주는 가드가 해제될 때 잠금이 풀린다. 잠금 구간은 짧게 유지한다. 잠금을 쥔 채 패닉하면 포이즈닝된다. `RwLock`은 여러 읽기 또는 하나의 쓰기를 허용한다.
- `Arc<T>`는 스레드 안전한 `Rc`다. 공유하면서 바꾸려면 `Arc<Mutex<T>>`를 쓴다. 범위 스레드에서는 `Arc` 없이 빌릴 수 있다.
- `Send`는 다른 스레드로 옮겨도 안전함을, `Sync`는 여러 스레드가 공유 참조로 접근해도 안전함을 뜻하는 자동 트레이트다. 스레드 API가 이를 요구하므로 데이터 경쟁은 컴파일 시간에 불가능하다.
- 교착 상태와 논리적 경쟁 조건은 Rust가 막지 못한다. 잠금 순서를 정하고, 잠금을 쥔 채 알 수 없는 코드를 호출하지 않으며, 확인과 변경을 한 번의 잠금 안에서 한다.
- 공유하지 않는 설계, 메시지 전달, 읽기 전용 공유, 잠금 공유의 순서로 고려한다.

## 퀴즈

**문제 1.** 다음 코드가 출력하는 값은 무엇일까요?

```rust,ignore
use std::thread;

fn main() {
    let handles: Vec<_> = (1..=3).map(|i| thread::spawn(move || i * 10)).collect();
    let total: i32 = handles.into_iter().map(|h| h.join().unwrap()).sum();
    println!("{total}");
}
```

<details>
<summary>정답 보기</summary>

**60**입니다. 세 스레드가 10, 20, 30을 돌려주고, `join`으로 받아 더합니다. 스레드들이 어떤 순서로 끝나든 결과는 같습니다.

</details>

**문제 2.** 다음 중 `thread::spawn`(범위 스레드가 아닌)에 넘길 수 **있는** 클로저는 무엇일까요?

1. `|| println!("{}", local_string)` (지역 `String`을 빌림)
2. `move || println!("{}", rc_value)` (`Rc<i32>`를 이동)
3. `move || println!("{}", arc_value)` (`Arc<i32>`를 이동)
4. `move || *refcell_arc.borrow_mut() += 1` (`Arc<RefCell<i32>>`를 이동)

<details>
<summary>정답 보기</summary>

**3번**입니다. 1번은 지역 변수를 빌리므로 `'static`이 아니고(E0373), 2번은 `Rc`가 `Send`가 아니며, 4번은 `RefCell`이 `Sync`가 아니어서 `Arc<RefCell<i32>>`가 `Send`가 아닙니다.

</details>

**문제 3.** 다음 코드는 끝날까요?

```rust,ignore
use std::sync::mpsc;
use std::thread;

fn main() {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        for i in 0..3 {
            tx.send(i).unwrap();
        }
    });
    let sum: i32 = rx.iter().sum();
    println!("{sum}");
}
```

<details>
<summary>정답 보기</summary>

**끝납니다.** 출력은 `3`입니다. `tx`가 스레드 안으로 이동했고, 스레드가 끝날 때 해제되어 채널이 닫히므로 `rx.iter()`가 끝납니다. 18.8절 실수 5와 비교하면, 여기서는 복제하지 않은 원래의 `tx`를 그대로 넘겼으므로 `main`에 남은 `Sender`가 없습니다.

</details>

**문제 4.** 다음 코드에서 잠금은 언제 풀릴까요?

```rust,ignore
let m = Mutex::new(vec![1, 2, 3]);
let len = m.lock().unwrap().len();
expensive_computation(len);
```

<details>
<summary>정답 보기</summary>

**두 번째 줄이 끝날 때** 풀립니다. `m.lock().unwrap()`이 만든 가드는 이름 없는 임시 값이므로 그 문장의 끝에서 해제됩니다. 그래서 `expensive_computation` 동안에는 잠금을 쥐고 있지 않습니다. `let guard = m.lock().unwrap(); let len = guard.len();`으로 썼다면 `guard`가 스코프 끝까지 살아 계산 내내 잠금을 쥐게 됩니다.

</details>

**문제 5.** `RefCell<T>`가 `Send`이지만 `Sync`가 아닌 이유를 설명해 보십시오.

<details>
<summary>정답 보기</summary>

`RefCell`을 통째로 다른 스레드로 **옮기면** 그 뒤로는 그 스레드만 접근하므로 안전합니다(`Send`). 하지만 여러 스레드가 같은 `RefCell`을 **동시에 공유**하면, 내부의 차용 카운터가 원자적이지 않아서 두 스레드가 동시에 `borrow_mut()`의 검사를 통과할 수 있고, 그러면 데이터 경쟁이 생깁니다. 그래서 공유는 허용되지 않습니다(`Sync`가 아님).

</details>

**문제 6.** 두 스레드가 각각 `lock(a)` 후 `lock(b)`, `lock(b)` 후 `lock(a)`를 한다면 어떤 일이 생길 수 있고, 어떻게 고칠 수 있을까요?

<details>
<summary>정답 보기</summary>

첫 스레드가 `a`를, 둘째 스레드가 `b`를 잡은 상태에서 서로 상대의 잠금을 기다리면 **교착 상태**가 됩니다. 두 스레드가 같은 순서(예: 항상 `a` 다음 `b`)로 잠그도록 고치거나, 두 데이터를 하나의 `Mutex`로 합치면 됩니다. Rust의 컴파일러는 이 문제를 잡아 주지 않습니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch18-concurrency/src/solutions.rs`에 있습니다.

### 연습 문제 1: 병렬 합계

슬라이스와 스레드 수를 받아, 슬라이스를 나눠 범위 스레드로 병렬 합계를 구하는 `parallel_sum(data: &[u64], threads: usize) -> u64`를 작성하십시오. 스레드 수가 0이거나 데이터보다 많아도, 데이터가 비어 있어도 올바르게 동작해야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn parallel_sum(data: &[u64], threads: usize) -> u64 {
    let threads = threads.max(1);
    if data.is_empty() {
        return 0;
    }
    let chunk = data.len().div_ceil(threads);
    thread::scope(|s| {
        let handles: Vec<_> = data.chunks(chunk).map(|part| s.spawn(|| part.iter().sum::<u64>())).collect();
        handles.into_iter().map(|h| h.join().unwrap()).sum()
    })
}
```

경계 상황을 하나씩 처리했습니다. 스레드 수 0은 `max(1)`로 1로 바꾸고, 빈 데이터는 `chunks(0)`이 패닉하므로 미리 걸러 냅니다(`chunk`가 0이 되는 것은 데이터가 비어 있을 때뿐입니다). 스레드 수가 데이터보다 많으면 `div_ceil`이 조각 크기를 1로 만들고 조각 수만큼만 스레드가 생깁니다. `div_ceil`(Rust 1.73)은 올림 나눗셈입니다.

모든 스레드를 먼저 시작한 뒤(`collect`) 나중에 `join`하는 순서가 중요합니다. `map`과 `join`을 하나의 사슬로 쓰면(`.map(spawn).map(join)`), 16장의 게으름 때문에 스레드 하나를 시작하고 끝날 때까지 기다린 뒤 다음 스레드를 시작하게 되어 병렬성이 사라집니다.

</details>

### 연습 문제 2: 파이프라인

세 단계 파이프라인을 만드십시오. 생산자 스레드가 1부터 n까지의 수를 보내면, 변환 스레드가 각 수를 제곱해 다음 채널로 보내고, 호출한 스레드가 결과를 모아 돌려줍니다. 결과는 보낸 순서를 유지해야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn pipeline(n: u64) -> Vec<u64> {
    let (raw_tx, raw_rx) = mpsc::channel::<u64>();
    let (sq_tx, sq_rx) = mpsc::channel::<u64>();

    let producer = thread::spawn(move || {
        for i in 1..=n {
            raw_tx.send(i).unwrap();
        }
    });
    let squarer = thread::spawn(move || {
        for v in raw_rx {
            sq_tx.send(v * v).unwrap();
        }
    });
    let out: Vec<u64> = sq_rx.iter().collect();
    producer.join().unwrap();
    squarer.join().unwrap();
    out
}
```

각 단계는 자기 입력 채널의 `Receiver`와 출력 채널의 `Sender`를 소유합니다. 생산자가 끝나면 `raw_tx`가 해제되어 변환 스레드의 `for v in raw_rx`가 끝나고, 변환 스레드가 끝나면 `sq_tx`가 해제되어 수집하는 `sq_rx.iter()`가 끝납니다. **채널이 닫히는 연쇄**가 파이프라인 전체의 종료를 자연스럽게 전달합니다. 각 채널에 생산자가 하나뿐이므로 순서도 유지됩니다.

이 구조는 단계를 늘리기 쉽고, 각 단계가 서로의 내부를 모르므로 독립적으로 테스트할 수 있습니다. 단계 사이에 `sync_channel`을 쓰면 느린 단계가 빠른 단계를 자연스럽게 늦춥니다.

</details>

### 연습 문제 3: 스레드 안전한 캐시

17장 연습 문제 4의 `Cache`(`RefCell`과 `Cell` 사용)를 여러 스레드가 `&self`로 공유할 수 있도록 `SharedCache`로 바꾸십시오. 계산 함수는 잠금을 쥐지 않은 채 실행되어야 합니다. 실제로 계산한 횟수도 세십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct SharedCache<F: Fn(u64) -> u64 + Send + Sync> {
    func: F,
    memo: Mutex<HashMap<u64, u64>>,
    computed: std::sync::atomic::AtomicUsize,
}

impl<F: Fn(u64) -> u64 + Send + Sync> SharedCache<F> {
    pub fn get(&self, n: u64) -> u64 {
        if let Some(&v) = self.memo.lock().unwrap().get(&n) {
            return v;
        }
        let v = (self.func)(n);
        self.computed.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        *self.memo.lock().unwrap().entry(n).or_insert(v)
    }
}
```

18.5절의 표대로 `RefCell`은 `Mutex`로, `Cell<usize>`는 `AtomicUsize`로 바꿨습니다. 함수 타입에는 `Send + Sync` 바운드를 붙였습니다. 여러 스레드가 `&self.func`를 공유해 호출하므로 `F`가 `Sync`여야 합니다.

계산을 잠금 밖에서 하므로 18.7절에서 말한 **경쟁 조건**이 존재합니다. 두 스레드가 동시에 같은 `n`을 캐시에서 찾지 못하면 둘 다 계산합니다. 이 경우에는 계산 결과가 항상 같으므로 문제가 되지 않고, `entry().or_insert`가 먼저 넣은 값을 유지합니다. 정답 파일의 테스트도 계산 횟수를 정확한 값이 아니라 범위로 검사합니다. 중복 계산이 비싸거나 부수 효과가 있어 반드시 한 번만 계산해야 한다면, 값마다 `OnceLock`을 두는 등 더 정교한 설계가 필요합니다. 이처럼 동시성 코드에서는 "어떤 경쟁을 허용할 것인가"를 의식적으로 결정해야 합니다.

</details>

### 연습 문제 4 (도전): 맵-리듀스 단어 빈도

여러 줄의 텍스트에서 단어 빈도를 병렬로 세는 두 함수를 작성하고, 결과가 같은지 테스트하십시오.

1. `parallel_word_count`: 줄들을 나눠 각 스레드가 **자기만의** `HashMap`을 만들고, 마지막에 하나로 합친다.
2. `locked_word_count`: 모든 스레드가 하나의 `Arc<Mutex<HashMap>>`에 직접 기록한다.

두 방식의 장단점을 18.9절의 원칙에 비추어 설명해 보십시오.

<details>
<summary>정답 보기</summary>

정답 파일의 `parallel_word_count`는 범위 스레드마다 지역 맵을 만들어 반환하고(맵 단계), `join`으로 받은 부분 결과들을 하나로 합칩니다(리듀스 단계). `locked_word_count`는 단어 하나를 셀 때마다 공유 맵의 잠금을 잡습니다. 마지막의 `Arc::try_unwrap(total)`은 다른 소유자가 남아 있지 않을 때 `Arc`에서 값을 꺼내고, `into_inner()`는 `Mutex`에서 값을 꺼냅니다. 범위가 끝나 모든 스레드가 `join`된 뒤이므로 성공이 보장됩니다.

두 방식의 차이는 다음과 같습니다.

- **맵-리듀스**는 맵 단계에서 공유가 전혀 없으므로 잠금도 없고, 스레드가 늘어나도 서로를 기다리지 않습니다. 대신 스레드마다 맵을 하나씩 만들어 메모리를 더 쓰고, 마지막에 합치는 비용이 있습니다.
- **공유 잠금**은 코드가 단순하고 맵이 하나뿐이지만, 단어마다 잠금을 잡으므로 스레드들이 대부분의 시간을 서로를 기다리며 보낼 수 있습니다. 스레드를 늘려도 빨라지지 않고, 오히려 느려질 수도 있습니다.

18.9절의 1번 원칙("공유하지 않는다")이 대부분의 경우 이기는 이유가 여기에 있습니다. 성능 차이를 직접 확인하려면 25장의 벤치마크 도구로 큰 입력에서 측정해 보십시오.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 16장 "Fearless Concurrency"
- Mara Bos, 『Rust Atomics and Locks』(O'Reilly, 2023): 원자적 연산, 메모리 순서, 잠금과 채널을 직접 구현하며 설명하는 책. 31장의 주요 참고 문헌이며 온라인에서 무료로 읽을 수 있습니다.
- `rayon`과 `crossbeam` 크레이트 문서: 데이터 병렬 처리와 고급 동시성 도구
- `std::sync` 모듈 문서: `Barrier`, `Condvar`, `OnceLock` 등 이 장에서 다루지 않은 동기화 도구

다음 장에서는 지금까지 미뤄 온 모듈과 크레이트 체계를 정식으로 다룹니다. 14장에서 파일을 나누며 맛본 구조를, 라이브러리를 배포할 수 있는 수준으로 다듬는 법을 배웁니다.
