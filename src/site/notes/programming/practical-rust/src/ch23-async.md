---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch23-async/","dg-note-properties":{}}
---


# 23장 async/await 실전

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 스레드와 비교해 비동기 태스크가 유리한 상황과 불리한 상황을 설명할 수 있다.
> - `async fn`, `async` 블록, `.await`의 동작을 이해하고, 순차 실행과 동시 실행(`join!`)을 구분할 수 있다.
> - Tokio 런타임에서 태스크를 생성하고(`spawn`, `JoinSet`), 결과와 패닉과 취소를 처리할 수 있다.
> - `select!`와 `timeout`으로 경쟁, 시간 제한, 종료 신호를 다루고, 취소가 무엇을 뜻하는지 설명할 수 있다.
> - 비동기 채널(`mpsc`, `oneshot`, `broadcast`, `watch`)과 `Semaphore`로 액터, 동시성 제한, 종료 처리를 구현할 수 있다.
> - 트레이트에 `async fn`을 정의하고, 블로킹 작업을 `spawn_blocking`으로 분리할 수 있다.
> - 비동기 코드의 흔한 함정(`.await` 누락, 블로킹 호출, `.await`를 넘는 동기 잠금)을 알아보고 피할 수 있다.
> - 가상 시간으로 비동기 코드를 결정적으로 테스트할 수 있다.

21장의 웹 서버는 동시에 처리할 수 있는 연결 수가 작업 스레드 수로 제한되었습니다. 그리고 처리기는 대부분의 시간을 **기다리는 데** 썼습니다. 이 장은 그 문제를 푸는 도구인 **비동기 프로그래밍(asynchronous programming)** 을 실전 수준으로 다룹니다.

Rust의 `async`/`await`는 언어에 내장되어 있지만, 비동기 코드를 실행하는 **런타임**은 언어에 포함되어 있지 않습니다. 이 장에서는 사실상 표준인 **Tokio**를 씁니다. Rust의 비동기가 내부에서 어떻게 동작하는지, 즉 `Future`, `Poll`, `Waker`, `Pin`이 무엇이고 런타임이 퓨처를 어떻게 실행하는지는 28장에서 executor를 직접 만들며 다룹니다. 이 장은 그 내부를 몰라도 비동기 코드를 올바르게 쓸 수 있도록, **사용하는 쪽의 관점**에서 필요한 것을 다룹니다. 다만 몇 가지 동작은 내부 원리를 알아야 이해되므로, 필요한 곳에서 28장을 참조합니다.

이 장의 예제는 `code/ch23-async`에 있으며 `tokio`를 의존성으로 씁니다.

```toml
[dependencies]
tokio = { version = "1", features = ["rt-multi-thread", "macros", "time", "sync", "net", "io-util"] }
```

Tokio는 기능(19장)으로 나뉘어 있어 필요한 부분만 켭니다. 처음에는 `features = ["full"]`로 모두 켜도 괜찮습니다.

## 23.1 왜 비동기인가

**예제 23-1** 왜 비동기인가: 만 개의 기다림 (`code/ch23-async/examples/ex01_why_async.rs`)

```rust,ignore
//! 예제 23-1: 왜 비동기인가 - 만 개의 기다림.
//! 실행: cargo run --release -p ch23-async --example ex01_why_async

use std::time::{Duration, Instant};

fn round_ms(d: Duration) -> u128 {
    (d.as_millis() + 50) / 100 * 100
}

fn with_threads(n: usize) -> Duration {
    let start = Instant::now();
    let handles: Vec<_> = (0..n).map(|_| std::thread::spawn(|| std::thread::sleep(Duration::from_millis(100)))).collect();
    for h in handles {
        h.join().unwrap();
    }
    start.elapsed()
}

async fn with_tasks(n: usize) -> Duration {
    let start = Instant::now();
    let handles: Vec<_> = (0..n).map(|_| tokio::spawn(tokio::time::sleep(Duration::from_millis(100)))).collect();
    for h in handles {
        h.await.unwrap();
    }
    start.elapsed()
}

#[tokio::main]
async fn main() {
    // 10,000 OS threads: each one gets its own stack; spawning them is not free.
    let t = tokio::task::spawn_blocking(|| with_threads(10_000)).await.unwrap();
    println!("10,000 threads, 100 ms each: about {} ms", round_ms(t));

    // 10,000 tasks: a task that is waiting costs only the size of its future.
    let t = with_tasks(10_000).await;
    println!("10,000 tasks,   100 ms each: about {} ms", round_ms(t));

    // Ten times more tasks still fits easily.
    let t = with_tasks(100_000).await;
    println!("100,000 tasks,  100 ms each: about {} ms", round_ms(t));
}
```

```text
$ cargo run --release -p ch23-async --example ex01_why_async
10,000 threads, 100 ms each: about 600 ms
10,000 tasks,   100 ms each: about 100 ms
100,000 tasks,  100 ms each: about 200 ms
```

(측정값은 컴퓨터마다 다릅니다. 필자의 환경에서 스레드 버전은 600~800ms 사이에서 흔들렸습니다.)

각 작업은 100ms 동안 **기다리기만** 합니다. 스레드 만 개로 하면 스레드를 만들고 정리하는 비용 때문에 600~800ms가 걸리고, 운영체제에 따라서는 스레드 수 제한에 걸려 실패하기도 합니다. 반면 **태스크(task)** 만 개는 거의 정확히 100ms에 끝나고, 열 배인 십만 개도 200ms 정도면 됩니다. 늘어난 100ms는 태스크 십만 개를 만들고 거두는 비용인데, 같은 수의 스레드였다면 아예 만들 수 없었을 것입니다.

차이는 **기다리는 방식**에 있습니다.

- 스레드가 `thread::sleep`이나 블로킹 `read`로 기다리면, 운영체제는 그 스레드를 멈춰 둡니다. 스레드는 기다리는 동안에도 스택 메모리(대개 수 MB의 가상 메모리)와 커널 자원을 차지합니다.
- 태스크가 `.await`로 기다리면, 태스크는 자신의 상태를 저장하고 **스레드를 놓아줍니다.** 같은 스레드가 다른 태스크를 실행합니다. 기다리던 일이 준비되면 런타임이 태스크를 다시 실행합니다. 기다리는 태스크가 차지하는 메모리는 그 퓨처의 크기, 대개 수백 바이트뿐입니다.

그래서 비동기는 **동시에 기다리는 일이 많을 때** 빛납니다. 수천 개의 네트워크 연결을 다루는 서버, 많은 외부 API를 동시에 호출하는 클라이언트, 데이터베이스와 캐시와 다른 서비스를 오가는 웹 애플리케이션이 그렇습니다.

반대로 비동기가 **도움이 되지 않는** 경우도 분명합니다.

| 작업의 성격 | 적합한 도구 |
|---|---|
| 많은 입출력을 동시에 기다림(네트워크 서버, API 클라이언트) | 비동기(이 장) |
| CPU를 많이 쓰는 계산(이미지 처리, 압축, 수치 계산) | 스레드, `rayon`(18장) |
| 적은 수의 단순한 작업, 명령행 도구 | 동기 코드. 비동기는 불필요한 복잡도를 더함 |

비동기는 CPU 계산을 빠르게 만들지 않습니다. 계산하는 동안에는 기다리지 않으므로 스레드를 놓아줄 기회가 없고, 오히려 다른 태스크들을 굶기게 됩니다(23.8절 함정 4). 그리고 비동기 코드는 동기 코드보다 복잡합니다. 런타임 의존성, 색이 다른 함수(async와 non-async), 취소, `Send` 요구 등 이 장에서 다룰 개념들이 그 대가입니다.

## 23.2 async fn과 .await

**예제 23-2** async fn, .await, 순차와 동시 (`code/ch23-async/examples/ex02_basics.rs`)

```rust,ignore
//! 예제 23-2: async fn, .await, 순차와 동시.
//! 실행: cargo run -p ch23-async --example ex02_basics

use std::time::{Duration, Instant};
use tokio::time::sleep;

async fn fetch_price(item: &str, ms: u64) -> u32 {
    sleep(Duration::from_millis(ms)).await; // pretend to call a remote service
    item.len() as u32 * 100
}

fn round_ms(d: Duration) -> u128 {
    (d.as_millis() + 25) / 50 * 50
}

#[tokio::main]
async fn main() {
    // Sequential: each .await waits before the next call starts.
    let start = Instant::now();
    let a = fetch_price("apple", 200).await;
    let b = fetch_price("kiwi", 200).await;
    println!("sequential: {} in about {} ms", a + b, round_ms(start.elapsed()));

    // Concurrent: join! polls both futures at the same time on this task.
    let start = Instant::now();
    let (a, b) = tokio::join!(fetch_price("apple", 200), fetch_price("kiwi", 200));
    println!("join!:      {} in about {} ms", a + b, round_ms(start.elapsed()));

    // Futures are lazy: nothing happens until they are awaited (or spawned).
    let fut = fetch_price("lazy", 10);
    println!("future created, not yet running");
    println!("result = {}", fut.await);

    // An async block is an anonymous future that can capture variables.
    let name = String::from("pear");
    let block = async move { fetch_price(&name, 10).await + 1 };
    println!("async block = {}", block.await);
}
```

```text
sequential: 900 in about 400 ms
join!:      900 in about 200 ms
future created, not yet running
result = 400
async block = 401
```

### async fn은 퓨처를 돌려준다

`async fn fetch_price(item: &str, ms: u64) -> u32`는 실제로는 다음과 같은 함수입니다.

```rust,ignore
fn fetch_price<'a>(item: &'a str, ms: u64) -> impl Future<Output = u32> + 'a
```

호출하면 본문이 실행되는 것이 아니라 **퓨처(future)** 가 만들어집니다. 퓨처는 "나중에 `u32`를 내놓을 계산"이며, 16장의 이터레이터처럼 **게으릅니다.** 예제에서 `let fut = fetch_price("lazy", 10);`을 한 뒤에도 아무 일도 일어나지 않았고, `fut.await`에서 비로소 실행되었습니다.

`async fn`의 반환 퓨처는 인수들을 캡처하므로, 위의 시그니처처럼 참조 인수의 라이프타임을 가집니다(13장). 이것이 `tokio::spawn`에 `async fn`을 넘길 때 `'static` 문제가 생기는 이유입니다(23.3절).

### .await는 기다리는 지점이다

`.await`는 퓨처가 완료될 때까지 기다리고 결과를 꺼냅니다. 기다리는 동안 현재 태스크는 실행을 멈추고 스레드를 다른 태스크에 양보합니다. `.await`는 `async fn`이나 `async` 블록 안에서만 쓸 수 있습니다(23.8절 함정 1).

`.await`를 차례로 쓰면 **순차 실행**입니다. 첫 번째 `fetch_price`가 끝나야 두 번째가 시작되므로 200 + 200 = 400ms가 걸렸습니다. 이것은 동기 코드처럼 읽히는 비동기 코드의 장점이자 함정입니다. 비동기로 썼다고 저절로 동시에 실행되지 않습니다.

### join!으로 동시에

`tokio::join!(a, b)`는 두 퓨처를 **같은 태스크 안에서 동시에** 진행시키고, 둘 다 끝나면 결과를 튜플로 돌려줍니다. 두 요청이 겹쳐서 기다리므로 200ms에 끝났습니다. 스레드를 하나도 추가로 쓰지 않았다는 점에 주목하십시오. 하나의 태스크가 두 퓨처를 번갈아 진행시킨 것입니다.

### async 블록

`async move { ... }`는 익명 퓨처를 만드는 **async 블록**입니다. 15장의 클로저처럼 주변 변수를 캡처하며, `move`를 붙이면 소유권을 가져갑니다. 태스크로 spawn할 코드, `select!`의 갈래, 즉석에서 만드는 작은 비동기 작업에 씁니다.

> **참고**: `#[tokio::main]`은 `main`을 일반 함수로 바꾸고, 그 안에서 Tokio 런타임을 만들어 `async` 본문을 실행하는 매크로입니다. 대략 `fn main() { tokio::runtime::Runtime::new().unwrap().block_on(async { ... }) }`과 같습니다. 28장에서 이 `block_on`을 직접 구현합니다.

## 23.3 Tokio 런타임과 태스크

`join!`은 한 태스크 안의 동시성입니다. 여러 CPU 코어를 쓰려면, 또는 독립적으로 수명을 가지는 작업을 만들려면 **태스크를 생성(spawn)** 합니다.

**예제 23-3** 태스크 생성, JoinHandle, JoinSet, 중단 (`code/ch23-async/examples/ex03_spawn.rs`)

```rust,ignore
//! 예제 23-3: 태스크 생성, JoinHandle, JoinSet, 중단.
//! 실행: cargo run -p ch23-async --example ex03_spawn

use std::time::Duration;
use tokio::task::JoinSet;
use tokio::time::sleep;

async fn work(id: u32) -> u32 {
    sleep(Duration::from_millis(10 * u64::from(5 - id))).await;
    id * id
}

#[tokio::main]
async fn main() {
    // spawn runs the future on the runtime, possibly on another worker thread.
    let handle = tokio::spawn(work(3));
    println!("spawned; result = {}", handle.await.unwrap());

    // JoinSet: spawn many, collect results in completion order.
    let mut set = JoinSet::new();
    for id in 1..=4 {
        set.spawn(work(id));
    }
    let mut finished = Vec::new();
    while let Some(res) = set.join_next().await {
        finished.push(res.unwrap());
    }
    println!("completion order: {finished:?}"); // shorter sleeps finish first

    // A panicking task does not bring down the runtime: join returns Err(JoinError).
    let bad = tokio::spawn(async { panic!("task failed") });
    let err = bad.await.unwrap_err();
    println!("panicked = {}", err.is_panic());

    // abort() cancels a task at its next .await point.
    let long = tokio::spawn(async {
        sleep(Duration::from_secs(60)).await;
        "never"
    });
    long.abort();
    println!("cancelled = {}", long.await.unwrap_err().is_cancelled());
}
```

```text
spawned; result = 9
completion order: [16, 9, 4, 1]
panicked = true
cancelled = true
```

(태스크의 패닉 메시지는 표준 오류로 출력됩니다.)

### 런타임의 구조

Tokio의 기본 런타임(`rt-multi-thread`)은 CPU 코어 수만큼의 **작업 스레드**를 두고, 그 위에서 태스크들을 실행합니다. 21장의 스레드 풀과 비슷하지만 결정적인 차이가 있습니다. 21장의 작업 스레드는 작업 하나가 끝날 때까지 그 작업에 묶여 있었지만, Tokio의 작업 스레드는 태스크가 `.await`에서 기다리면 **즉시 다른 태스크로 넘어갑니다.** 그래서 작업 스레드 몇 개로 수만 개의 태스크를 처리할 수 있습니다. 한가한 스레드가 바쁜 스레드의 대기열에서 태스크를 가져오는 **작업 훔치기(work stealing)** 로 부하를 고르게 나눕니다.

입출력과 타이머는 **반응기(reactor)** 가 처리합니다. 태스크가 소켓에서 읽으려는데 데이터가 없으면, 반응기에 "데이터가 오면 깨워 달라"고 등록하고 기다립니다. 반응기는 운영체제의 이벤트 알림(Linux의 epoll, macOS의 kqueue, Windows의 IOCP)으로 수많은 소켓을 한꺼번에 지켜보다가, 준비된 소켓의 태스크를 깨웁니다. 이 "깨우기"가 28장의 `Waker`입니다.

### spawn과 JoinHandle

`tokio::spawn(future)`은 퓨처를 런타임에 넘기고 `JoinHandle<T>`를 돌려줍니다. 18장의 `thread::spawn`과 같은 모양이고, 같은 요구 사항을 가집니다.

```rust,ignore
pub fn spawn<F>(future: F) -> JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
```

태스크는 다른 작업 스레드로 옮겨질 수 있으므로 `Send`, 그것을 만든 함수보다 오래 살 수 있으므로 `'static`이어야 합니다. 그래서 `async move` 블록으로 필요한 값의 소유권을 넘기는 것이 기본입니다(23.8절 함정 3). 퓨처가 `Send`가 되려면, `.await` 지점을 넘어 살아 있는 모든 지역 변수가 `Send`여야 합니다. 28장에서 보듯이 `async` 블록은 `.await`를 넘는 변수들을 필드로 가진 구조체이고, 18장의 자동 트레이트 규칙에 따라 필드가 모두 `Send`여야 구조체도 `Send`이기 때문입니다.

`JoinHandle`을 `.await`하면 `Result<T, JoinError>`를 얻습니다. 18장의 스레드처럼 태스크의 패닉은 런타임 전체를 멈추지 않고 `JoinError`로 전달되며, `is_panic()`으로 확인합니다. `JoinHandle`을 버려도 태스크는 계속 실행됩니다(분리, detach).

### JoinSet

`JoinSet`은 여러 태스크를 모아 관리하는 컬렉션입니다. `join_next()`는 **먼저 끝나는 순서대로** 결과를 돌려줍니다. 예제에서 짧게 기다린 `id = 4`의 결과 16이 가장 먼저 나왔습니다. `JoinSet`이 해제되면 남은 태스크들은 모두 중단됩니다. 태스크의 수명을 스코프에 묶는 데 유용하며, 18장의 범위 스레드와 비슷한 역할을 합니다.

### 중단

`handle.abort()`는 태스크를 **취소**합니다. 태스크는 다음 `.await` 지점에서 멈추고, 그 퓨처는 해제됩니다(그 안의 지역 변수들의 `Drop`이 실행됩니다). 취소는 비동기 Rust의 중요한 특성이므로 다음 절에서 자세히 봅니다.

## 23.4 select!와 취소

**예제 23-4** select!, 시간 제한, 취소 (`code/ch23-async/examples/ex04_select.rs`)

```rust,ignore
//! 예제 23-4: select!, 시간 제한, 취소.
//! 실행: cargo run -p ch23-async --example ex04_select

use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio::time::{sleep, timeout};

async fn slow_answer() -> u32 {
    sleep(Duration::from_millis(500)).await;
    42
}

#[tokio::main]
async fn main() {
    // timeout: race a future against a timer.
    println!("timeout(100ms) = {:?}", timeout(Duration::from_millis(100), slow_answer()).await.is_err());
    println!("timeout(1s)    = {:?}", timeout(Duration::from_secs(1), slow_answer()).await);

    // select!: whichever branch completes first wins; the others are dropped (cancelled).
    tokio::select! {
        v = slow_answer() => println!("answer {v}"),
        _ = sleep(Duration::from_millis(50)) => println!("select!: the timer won, slow_answer was dropped"),
    }

    // A worker loop that stops on a shutdown signal.
    let (tx, mut rx) = mpsc::channel::<u32>(8);
    let (stop_tx, mut stop_rx) = watch::channel(false);
    let worker = tokio::spawn(async move {
        let mut total = 0;
        loop {
            tokio::select! {
                Some(n) = rx.recv() => total += n,
                _ = stop_rx.changed() => break,
            }
        }
        total
    });
    for n in 1..=5 {
        tx.send(n).await.unwrap();
    }
    sleep(Duration::from_millis(20)).await; // let the worker drain the channel
    stop_tx.send(true).unwrap();
    println!("worker total before shutdown = {}", worker.await.unwrap());
}
```

```text
timeout(100ms) = true
timeout(1s)    = Ok(42)
select!: the timer won, slow_answer was dropped
worker total before shutdown = 15
```

### select!

`tokio::select!`는 여러 퓨처를 동시에 진행시키다가 **가장 먼저 끝나는 갈래 하나**를 실행합니다. 나머지 퓨처들은 **해제됩니다.** 예제에서 50ms 타이머가 먼저 끝났으므로 `slow_answer()` 퓨처는 완료되지 못하고 버려졌습니다.

`tokio::time::timeout(시간, 퓨처)`은 이것을 감싼 편의 함수로, 시간 안에 끝나면 `Ok(결과)`, 아니면 `Err(Elapsed)`를 돌려줍니다. 네트워크 요청처럼 무한히 기다릴 수 있는 모든 작업에는 시간 제한을 거십시오. 21장에서 `set_read_timeout`이 했던 역할입니다.

### 취소는 해제다

Rust 비동기에서 **취소는 퓨처를 해제하는 것**입니다. 퓨처는 게으르므로, 더 이상 폴링하지 않고 해제하면 다음 단계는 영원히 실행되지 않습니다. 이것은 다른 언어의 취소(예외를 던지거나 취소 토큰을 확인)보다 단순하고 강력하지만, 하나의 중요한 결과가 있습니다. **퓨처는 어떤 `.await` 지점에서든 멈출 수 있습니다.**

```rust,ignore
async fn transfer(from: &Account, to: &Account, amount: u64) {
    from.withdraw(amount).await;
    // If this future is dropped here (timeout, select!, abort), the money is gone.
    to.deposit(amount).await;
}
```

`select!`의 한 갈래나 `timeout`으로 감싼 퓨처가 `.await` 사이에서 해제되면, 중간 상태로 남습니다. 그래서 `select!`에 넣는 퓨처는 **취소 안전(cancellation safe)** 해야 합니다. 중간에 버려져도 데이터를 잃거나 일관성이 깨지지 않아야 한다는 뜻입니다. Tokio의 문서는 각 메서드가 취소 안전한지 명시합니다. 예를 들어 `mpsc::Receiver::recv`는 취소 안전합니다(메시지를 받기 전에 버려지면 메시지는 채널에 남습니다). 반면 `AsyncReadExt::read_exact`는 그렇지 않습니다(일부만 읽은 데이터를 잃을 수 있습니다).

### 종료 신호

예제의 마지막 부분은 실무에서 가장 흔한 `select!` 사용법입니다. 작업 루프가 **일과 종료 신호 중 먼저 오는 것**을 기다립니다. `watch` 채널(23.5절)의 `changed()`가 종료 신호 역할을 합니다. 연습 문제 4에서 이것을 발전시켜, 종료 신호를 받은 뒤에도 큐에 남은 작업은 마저 처리하는 우아한 종료를 만듭니다. 21장의 스레드 풀이 `Drop`으로 했던 일의 비동기 버전입니다.

## 23.5 비동기 채널과 동기화

18장의 채널과 뮤텍스는 스레드를 **막아서** 기다립니다. 비동기 코드에서 스레드를 막으면 그 스레드의 다른 태스크들까지 멈추므로, Tokio는 `.await`로 기다리는 비동기 버전을 제공합니다.

**예제 23-5** 비동기 채널과 동기화: 액터, 브로드캐스트, 세마포어 (`code/ch23-async/examples/ex05_channels_sync.rs`)

```rust,ignore
//! 예제 23-5: 비동기 채널과 동기화 - 액터, 브로드캐스트, 세마포어.
//! 실행: cargo run -p ch23-async --example ex05_channels_sync

use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{Semaphore, broadcast, mpsc, oneshot};
use tokio::time::sleep;

/// Messages for a small "bank" actor. Each request carries a reply channel.
enum Command {
    Deposit(u64),
    Balance { reply: oneshot::Sender<u64> },
}

fn spawn_bank() -> mpsc::Sender<Command> {
    let (tx, mut rx) = mpsc::channel(32); // bounded: back-pressure on senders
    tokio::spawn(async move {
        let mut balance = 0u64; // owned by this task only: no lock needed
        while let Some(cmd) = rx.recv().await {
            match cmd {
                Command::Deposit(n) => balance += n,
                Command::Balance { reply } => {
                    let _ = reply.send(balance);
                }
            }
        }
    });
    tx
}

#[tokio::main]
async fn main() {
    // 1) Actor: many clients, one owner of the state.
    let bank = spawn_bank();
    let mut clients = Vec::new();
    for i in 1..=10u64 {
        let bank = bank.clone();
        clients.push(tokio::spawn(async move { bank.send(Command::Deposit(i)).await.unwrap() }));
    }
    for c in clients {
        c.await.unwrap();
    }
    let (reply, answer) = oneshot::channel();
    bank.send(Command::Balance { reply }).await.unwrap();
    println!("balance = {}", answer.await.unwrap());

    // 2) Broadcast: every subscriber gets every message.
    let (tx, _) = broadcast::channel::<String>(16);
    let mut a = tx.subscribe();
    let mut b = tx.subscribe();
    tx.send(String::from("hello all")).unwrap();
    println!("a got {:?}, b got {:?}", a.recv().await.unwrap(), b.recv().await.unwrap());

    // 3) Semaphore: at most 2 "requests" in flight at once.
    let limit = Arc::new(Semaphore::new(2));
    let start = Instant::now();
    let mut tasks = Vec::new();
    for _ in 0..6 {
        let limit = Arc::clone(&limit);
        tasks.push(tokio::spawn(async move {
            let _permit = limit.acquire_owned().await.unwrap(); // released when dropped
            sleep(Duration::from_millis(100)).await;
        }));
    }
    for t in tasks {
        t.await.unwrap();
    }
    let ms = (start.elapsed().as_millis() + 50) / 100 * 100;
    println!("6 jobs, 2 at a time, 100 ms each: about {ms} ms");
}
```

```text
balance = 55
a got "hello all", b got "hello all"
6 jobs, 2 at a time, 100 ms each: about 300 ms
```

| 도구 | 보내는 쪽 → 받는 쪽 | 쓰는 곳 |
|---|---|---|
| `mpsc` | 여럿 → 하나 | 작업 큐, 액터의 우편함 |
| `oneshot` | 하나 → 하나, 값 하나 | 요청에 대한 응답 |
| `broadcast` | 여럿 → 여럿, 모두가 모든 메시지를 받음 | 채팅방, 이벤트 알림(26장) |
| `watch` | 하나 → 여럿, 최신 값만 유지 | 설정 변경, 종료 신호 |
| `Mutex`, `RwLock` | 공유 상태 | `.await`를 넘어 잠금을 쥐어야 할 때 |
| `Semaphore` | 허가증 n개 | 동시 실행 수 제한 |
| `Notify` | 신호 | 단순한 깨우기 |

### 액터 패턴

예제의 은행은 **액터(actor)** 입니다. 상태(`balance`)를 **하나의 태스크만** 소유하고, 다른 태스크들은 `mpsc` 채널로 명령을 보냅니다. 응답이 필요한 명령은 `oneshot::Sender`를 함께 보내고, 액터가 그것으로 답합니다. 상태를 한 태스크가 독점하므로 잠금이 전혀 필요 없고, 명령은 도착한 순서대로 하나씩 처리되므로 18장의 경쟁 조건도 생기지 않습니다. 18.9절의 "메시지로 소유권을 넘긴다"를 비동기로 구현한 것이며, 연습 문제 3과 26장의 채팅 서버가 이 패턴을 씁니다.

`mpsc::channel(32)`처럼 **용량을 정한** 채널을 쓴 것에 주목하십시오. 큐가 가득 차면 `send().await`가 자리가 날 때까지 기다리므로, 18장과 21장에서 말한 역압력이 자연스럽게 생깁니다. Tokio에는 용량 없는 `unbounded_channel`도 있지만, 생산자가 더 빠르면 메모리가 끝없이 늘어나므로 신중히 써야 합니다.

### 어떤 Mutex를 쓸까

비동기 코드에서 공유 상태가 필요하다면 두 가지 선택이 있습니다.

- **`std::sync::Mutex`**: 잠금을 **`.await` 사이에 쥐지 않는다면** 이것이 더 빠르고 권장됩니다. 잠금 구간이 짧은 계산뿐이라면 스레드를 막는 시간도 짧습니다. 다만 가드를 쥔 채 `.await`하면 퓨처가 `Send`가 아니게 되어 `spawn`할 수 없습니다(23.8절 함정 2). 컴파일러가 막아 주는 것은 다행인데, 그대로 허용되었다면 잠금을 쥔 채 스레드를 놓아줘 교착 상태가 생길 수 있기 때문입니다.
- **`tokio::sync::Mutex`**: `lock().await`로 기다리며, 가드를 `.await` 사이에 쥘 수 있습니다. 예제 23-6의 `MemoryKv::set`이 그렇게 합니다. 대신 `std`의 것보다 느립니다.

Tokio 문서의 권고를 요약하면 이렇습니다. **기본은 `std::sync::Mutex`, 잠금을 쥔 채 기다려야 할 때만 `tokio::sync::Mutex`.** 그리고 공유 상태 자체를 액터로 바꿀 수 있는지 먼저 생각해 보십시오.

### Semaphore로 동시성 제한

`Semaphore::new(2)`는 허가증 2개를 가진 세마포어입니다. `acquire_owned().await`는 허가증을 얻을 때까지 기다리고, 돌려받은 허가증(`_permit`)이 해제될 때 반납됩니다(RAII). 예제에서 작업 6개가 동시에 2개씩만 실행되어 300ms가 걸렸습니다. 외부 API의 요청 제한, 데이터베이스 연결 수 제한, 동시 다운로드 수 제한에 씁니다. 연습 문제 1에서 이것으로 "동시에 최대 N개까지만 실행하는 map"을 만듭니다.

## 23.6 트레이트의 async fn과 블로킹 작업

**예제 23-6** 트레이트의 async fn, 그리고 블로킹 작업 다루기 (`code/ch23-async/examples/ex06_traits_blocking.rs`)

```rust,ignore
//! 예제 23-6: 트레이트의 async fn, 그리고 블로킹 작업 다루기.
//! 실행: cargo run -p ch23-async --example ex06_traits_blocking

use std::collections::HashMap;
use std::time::Duration;
use tokio::sync::Mutex;

/// async fn in a trait (stable since Rust 1.75).
trait KeyValue {
    async fn get(&self, key: &str) -> Option<String>;
    async fn set(&self, key: &str, value: String);
}

struct MemoryKv {
    map: Mutex<HashMap<String, String>>, // tokio's Mutex: its guard may be held across .await
}

impl KeyValue for MemoryKv {
    async fn get(&self, key: &str) -> Option<String> {
        self.map.lock().await.get(key).cloned()
    }

    async fn set(&self, key: &str, value: String) {
        let mut map = self.map.lock().await;
        tokio::time::sleep(Duration::from_millis(1)).await; // pretend the write takes a while
        map.insert(key.to_string(), value);
    }
}

// Generic over the trait: static dispatch, works with any implementation.
async fn copy_key<K: KeyValue>(kv: &K, from: &str, to: &str) -> bool {
    match kv.get(from).await {
        Some(v) => {
            kv.set(to, v).await;
            true
        }
        None => false,
    }
}

fn expensive_hash(data: &[u8]) -> u64 {
    // CPU-bound work that would block an async worker thread for a long time.
    let mut h: u64 = 1469598103934665603;
    for _ in 0..200 {
        for &b in data {
            h = (h ^ u64::from(b)).wrapping_mul(1099511628211);
        }
    }
    h
}

#[tokio::main]
async fn main() {
    let kv = MemoryKv { map: Mutex::new(HashMap::new()) };
    kv.set("greeting", String::from("hello")).await;
    println!("copied = {}", copy_key(&kv, "greeting", "copy").await);
    println!("copy = {:?}", kv.get("copy").await);

    // Move blocking or CPU-heavy work off the async worker threads.
    let data = vec![7u8; 100_000];
    let hash = tokio::task::spawn_blocking(move || expensive_hash(&data)).await.unwrap();
    println!("hash computed on a blocking thread: {}", hash != 0);
}
```

```text
copied = true
copy = Some("hello")
hash computed on a blocking thread: true
```

### 트레이트의 async fn

Rust 1.75부터 트레이트에 `async fn`을 정의할 수 있습니다. 14장의 `Storage` 트레이트를 비동기로 만든다면 예제의 `KeyValue`처럼 쓰면 됩니다. 제네릭(`K: KeyValue`)으로 쓰면 정적 디스패치로 잘 동작합니다.

두 가지 제약을 알아 두어야 합니다.

- **트레이트 객체(`dyn KeyValue`)로 쓸 수 없습니다.** `async fn`은 구현마다 크기가 다른 퓨처를 돌려주므로 12장의 dyn 호환 규칙에 걸립니다. 동적 디스패치가 필요하면 반환 타입을 `Pin<Box<dyn Future<Output = T> + Send + '_>>`로 쓰거나, 이것을 자동으로 해 주는 `async-trait` 크레이트를 씁니다(각 호출마다 힙 할당 하나가 듭니다).
- **반환 퓨처가 `Send`인지 트레이트 정의로 알 수 없습니다.** 공개 트레이트에 `async fn`을 쓰면 컴파일러가 이 점을 경고합니다(`async_fn_in_trait` 린트). 이 트레이트의 구현을 `tokio::spawn`에 넘겨야 한다면, 트레이트를 `fn get(&self, key: &str) -> impl Future<Output = Option<String>> + Send;`처럼 `Send`를 명시한 형태로 정의하십시오.

### 블로킹 작업

비동기 작업 스레드에서 **오래 걸리는 동기 코드**를 실행하면, 그 스레드의 다른 태스크들이 모두 멈춥니다(23.8절 함정 4). 블로킹 코드에는 두 종류가 있습니다.

- **블로킹 입출력**: `std::fs`, `std::net`, `std::thread::sleep`, 동기 데이터베이스 드라이버. Tokio의 비동기 버전(`tokio::fs`, `tokio::net`, `tokio::time::sleep`)으로 바꾸십시오.
- **CPU 계산**: 해시, 압축, 이미지 처리, 큰 JSON 파싱. `.await` 지점이 없어 스레드를 놓아주지 못합니다.

둘 다 `tokio::task::spawn_blocking(클로저)`로 옮길 수 있습니다. Tokio는 블로킹 작업용 **별도의 스레드 풀**을 두고 그곳에서 클로저를 실행하며, 결과를 `.await`할 수 있는 `JoinHandle`로 돌려줍니다. 예제의 `expensive_hash`가 그렇게 실행되었습니다. 대량의 CPU 계산이라면 18장의 `rayon`에 맡기고 결과를 `oneshot` 채널로 받는 방법도 있습니다.

경험적인 기준은 **`.await` 사이의 실행 시간이 수십~수백 마이크로초를 넘지 않게** 하는 것입니다.

## 23.7 비동기 네트워크 프로그래밍

**예제 23-7** 비동기 TCP 에코 서버와 클라이언트 (`code/ch23-async/examples/ex07_tcp_echo.rs`)

```rust,ignore
//! 예제 23-7: 비동기 TCP 에코 서버와 클라이언트.
//! 실행: cargo run -p ch23-async --example ex07_tcp_echo

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

async fn serve(listener: TcpListener) {
    loop {
        let Ok((socket, _)) = listener.accept().await else { continue };
        // One task per connection: cheap enough to do for thousands of clients.
        tokio::spawn(async move {
            let (read, mut write) = socket.into_split();
            let mut lines = BufReader::new(read).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if write.write_all(format!("echo: {line}\n").as_bytes()).await.is_err() {
                    break;
                }
            }
        });
    }
}

async fn client(addr: std::net::SocketAddr, id: u32) -> String {
    let stream = TcpStream::connect(addr).await.unwrap();
    let (read, mut write) = stream.into_split();
    write.write_all(format!("hello from {id}\n").as_bytes()).await.unwrap();
    let mut lines = BufReader::new(read).lines();
    lines.next_line().await.unwrap().unwrap()
}

#[tokio::main]
async fn main() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(serve(listener));

    let mut replies = Vec::new();
    let handles: Vec<_> = (1..=3).map(|id| tokio::spawn(client(addr, id))).collect();
    for h in handles {
        replies.push(h.await.unwrap());
    }
    println!("{replies:#?}");
}
```

```text
[
    "echo: hello from 1",
    "echo: hello from 2",
    "echo: hello from 3",
]
```

21장의 서버와 비교해 보십시오.

| | 21장(스레드) | 이 예제(비동기) |
|---|---|---|
| 연결 수락 | `listener.incoming()` (블로킹) | `listener.accept().await` |
| 연결 처리 | 스레드 풀의 작업 하나 | **연결마다 태스크 하나** |
| 동시 연결 수 상한 | 작업 스레드 수 | 메모리가 허락하는 만큼(수만 개 이상) |
| 읽기와 쓰기 | `BufRead`, `Write` | `AsyncBufReadExt`, `AsyncWriteExt` |

21.4절에서 "연결마다 스레드를 만들면 안 된다"고 했지만, 비동기에서는 **연결마다 태스크를 만드는 것이 기본**입니다. 태스크는 23.1절에서 본 대로 저렴하기 때문입니다. 코드 구조는 21장의 "연결마다 스레드" 버전과 거의 같아 보이지만, 확장성은 비교할 수 없이 좋습니다.

`socket.into_split()`은 연결을 읽기 절반과 쓰기 절반으로 나눠, 각각 다른 곳에서 소유할 수 있게 합니다. 21장의 `try_clone`과 비슷한 역할이지만 운영체제 핸들을 복제하지 않습니다. 26장의 채팅 서버에서는 읽기 절반과 쓰기 절반을 서로 다른 태스크에 줍니다.

`AsyncBufReadExt`, `AsyncWriteExt`는 12장의 **확장 트레이트**입니다. Tokio의 `AsyncRead`/`AsyncWrite` 트레이트는 최소한의 `poll_*` 메서드만 가지고, `read_line`, `write_all` 같은 편의 메서드는 이 확장 트레이트들이 블랭킷 구현으로 제공합니다. 16장의 `PairsExt`와 같은 구조이며, 그래서 `use`로 가져와야 메서드가 보입니다(12장 실수 4).

## 23.8 흔한 함정

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch23-async/src/mistakes.rs`의 문서 테스트와 단위 테스트로 검증됩니다.

### 함정 1: async가 아닌 함수에서 .await (E0728)

```rust,compile_fail
async fn fetch() -> u32 { 1 }

fn main() {
    let x = fetch().await;
}
```

```text
error[E0728]: `await` is only allowed inside `async` functions and blocks
 --> src/main.rs:4:21
  |
3 | fn main() {
  | --------- this is not `async`
4 |     let x = fetch().await;
  |                     ^^^^^ only allowed inside `async` functions and blocks
```

`.await`는 현재 함수를 멈추고 나중에 재개하는 연산이므로, 그 함수 자체가 퓨처여야 합니다. `main`이라면 `#[tokio::main] async fn main()`으로 바꾸고, 동기 코드의 깊숙한 곳에서 비동기 함수를 불러야 한다면 런타임의 `block_on`을 쓰거나(단, 이미 비동기 컨텍스트 안이라면 안 됩니다), 그 함수들을 비동기로 바꿉니다. 비동기는 호출 사슬을 따라 위로 번지는 경향이 있는데, 이것을 흔히 **함수 색칠 문제(function coloring problem)** 라고 부릅니다.

### 함정 2: std::sync::MutexGuard를 쥔 채 .await

```rust,ignore
use std::sync::{Arc, Mutex};

#[tokio::main]
async fn main() {
    let data = Arc::new(Mutex::new(0));
    let d = Arc::clone(&data);
    tokio::spawn(async move {
        let mut guard = d.lock().unwrap();
        tokio::task::yield_now().await;
        *guard += 1;
    });
}
```

```text
error: future cannot be sent between threads safely
   --> src/main.rs:7:5
    |
  7 | /     tokio::spawn(async move {
  8 | |         let mut guard = d.lock().unwrap();
  9 | |         tokio::task::yield_now().await;
 10 | |         *guard += 1;
 11 | |     });
    | |______^ future created by async block is not `Send`
    |
    = help: within `{async block@src/main.rs:7:18: 7:28}`, the trait `Send` is not implemented for `std::sync::MutexGuard<'_, i32>`
note: future is not `Send` as this value is used across an await
   --> src/main.rs:9:34
    |
  8 |         let mut guard = d.lock().unwrap();
    |             --------- has type `std::sync::MutexGuard<'_, i32>` which is not `Send`
  9 |         tokio::task::yield_now().await;
    |                                  ^^^^^ await occurs here, with `mut guard` maybe used later
note: required by a bound in `tokio::spawn`
```

비동기 Rust에서 가장 자주 보는 오류 중 하나이며, 메시지가 원인을 정확히 짚습니다. "`guard`가 `.await`를 넘어 살아 있고, 그 타입이 `Send`가 아니다." 18장의 표에서 `MutexGuard`는 `Send`가 아니었습니다. 해결책은 세 가지입니다.

1. **가드를 `.await` 전에 해제합니다.** 블록으로 범위를 좁히거나(`{ let mut g = d.lock().unwrap(); *g += 1; }`) `drop(guard)`를 호출합니다. 대부분의 경우 이것이 정답입니다.
2. 정말로 잠금을 쥔 채 기다려야 한다면 `tokio::sync::Mutex`로 바꿉니다.
3. 공유 상태를 액터로 바꿉니다.

### 함정 3: spawn한 async 블록이 지역 변수를 빌림 (E0373)

```rust,ignore
#[tokio::main]
async fn main() {
    let name = String::from("task");
    let h = tokio::spawn(async { println!("{name}") });
    h.await.unwrap();
}
```

```text
error[E0373]: async block may outlive the current function, but it borrows `name`, which is owned by the current function
 --> src/main.rs:4:26
  |
4 |     let h = tokio::spawn(async { println!("{name}") });
  |                          ^^^^^              ---- `name` is borrowed here
  |                          |
  |                          may outlive borrowed value `name`
  |
  = note: async blocks are not executed immediately and must either take a reference or ownership of outside variables they use
help: to force the async block to take ownership of `name` (and any other referenced variables), use the `move` keyword
```

15장과 18장에서 클로저와 스레드로 본 오류의 async 블록 버전입니다. 바로 다음 줄에서 `.await`하는데도 빌릴 수 없는 이유는, `spawn`의 시그니처가 `'static`을 요구하기 때문입니다. 태스크가 언제 끝날지 `spawn`은 알 수 없습니다. `async move`로 소유권을 넘기고, 여러 태스크가 공유해야 하면 `Arc`를 씁니다. 지역 데이터를 빌린 채 동시에 실행하는 것이 목적이라면 `spawn` 대신 `join!`을 쓰십시오. `join!`은 같은 태스크 안에서 실행되므로 빌릴 수 있습니다.

### 함정 4(논리 오류): 비동기 태스크 안의 블로킹 호출

```rust,ignore
tokio::spawn(async {
    std::thread::sleep(Duration::from_millis(100)); // blocks the worker thread
});
```

이 코드는 컴파일되고 잘 동작하는 것처럼 보입니다. 하지만 기다리는 동안 작업 스레드를 붙잡아, 그 스레드에 있는 다른 태스크들을 모두 멈춥니다. `mistakes.rs`의 테스트는 단일 스레드 런타임에서 100ms를 기다리는 태스크 네 개를 실행해 비교합니다. `tokio::time::sleep`을 쓰면 약 100ms, `std::thread::sleep`을 쓰면 약 400ms가 걸립니다. 멀티 스레드 런타임에서는 덜 눈에 띄지만, 작업 스레드 수보다 많은 태스크가 블로킹하면 같은 일이 일어나고, 부하가 높을 때만 나타나 디버깅하기 어렵습니다.

23.6절의 원칙대로 블로킹 호출은 비동기 버전으로 바꾸거나 `spawn_blocking`으로 옮기십시오. Tokio의 `tokio-console` 도구는 오래 스레드를 붙잡는 태스크를 찾아 줍니다.

### 함정 5: 퓨처를 만들고 await하지 않음

```rust,ignore
async fn save() {}

async fn run() {
    save(); // nothing happens
}
```

```text
warning: unused implementer of `Future` that must be used
 --> src/main.rs:4:5
  |
4 |     save();
  |     ^^^^^^
  |
  = note: futures do nothing unless you `.await` or poll them
```

16장 실수 1(소비하지 않은 이터레이터)과 같은 원리입니다. 퓨처는 게으르므로 `.await`하지 않으면 실행되지 않습니다. 저장했다고 생각했는데 아무것도 저장되지 않는 버그가 됩니다. 이 경고를 오류로 다루는 것(`#![deny(unused_must_use)]` 또는 CI의 `-D warnings`)을 강력히 권합니다.

### 가상 시간으로 테스트하기

시간에 의존하는 비동기 코드(재시도, 시간 제한, 속도 제한)를 테스트할 때 실제로 시간이 흐르기를 기다리면 테스트가 느리고 흔들립니다. 20장에서는 `Clock` 트레이트를 주입해 해결했는데, Tokio는 이것을 런타임 수준에서 제공합니다. `test-util` 기능을 켜고 `#[tokio::test(start_paused = true)]`를 쓰면 Tokio의 시계가 **멈춘 상태로** 시작하고, 모든 태스크가 기다리는 상태가 되면 시계가 다음 타이머까지 **즉시 건너뜁니다.** 연습 문제 2의 테스트는 "100ms 뒤 재시도, 200ms 뒤 재시도"를 실제 시간 0으로, `assert_eq!(start.elapsed(), Duration::from_millis(300))`처럼 **정확히** 검사합니다.

## 23.9 설계 관점: 비동기를 언제, 어떻게

**비동기는 경계에서 시작하라.** 네트워크 서버라면 연결을 받고 요청을 처리하는 부분이 비동기의 자연스러운 경계입니다. 순수한 비즈니스 로직(검증, 계산, 변환)은 동기 함수로 두고 비동기 함수에서 호출하십시오. 그러면 로직을 런타임 없이 테스트할 수 있고, 함수 색칠 문제도 줄어듭니다. 14장과 21장의 "입출력과 로직의 분리"가 여기서도 그대로 적용됩니다.

**공유보다 메시지를.** 18장의 원칙이 비동기에서도 유효합니다. 상태를 액터 태스크 하나가 소유하고 채널로 요청을 받으면, 잠금 순서, `.await`를 넘는 가드, 경쟁 조건 같은 문제가 대부분 사라집니다.

**모든 기다림에 상한을.** 시간 제한(`timeout`), 큐 길이(용량 있는 채널), 동시성(`Semaphore`)에 상한을 두십시오. 비동기는 수만 개의 동시 작업을 가능하게 하는 만큼, 상한이 없으면 수만 개의 문제도 동시에 일어납니다.

**취소를 설계하라.** 어떤 퓨처든 `.await` 지점에서 버려질 수 있다는 것을 기억하고, 데이터를 바꾸는 작업은 한 번에 일어나게(또는 되돌릴 수 있게) 만드십시오. 종료 신호를 받는 작업 루프는 받은 작업을 마저 끝내는지, 버리는지를 명시적으로 정하십시오(연습 문제 4).

## 요약

- 비동기 태스크는 기다리는 동안 스레드를 놓아주므로, 많은 입출력을 동시에 기다리는 작업에 적합하다. CPU 계산에는 도움이 되지 않는다.
- `async fn`은 퓨처를 돌려주며 퓨처는 게으르다. `.await`는 완료를 기다리며, 차례로 쓰면 순차 실행이다. `join!`은 한 태스크 안에서 여러 퓨처를 동시에 진행시킨다.
- Tokio 런타임은 작업 스레드와 반응기로 태스크를 실행한다. `tokio::spawn`은 `Send + 'static` 퓨처를 받아 `JoinHandle`을 돌려주며, 패닉은 `JoinError`로 전달된다. `JoinSet`은 태스크들을 모아 완료 순서대로 결과를 준다. `abort`는 태스크를 취소한다.
- `select!`는 먼저 끝나는 갈래를 실행하고 나머지 퓨처를 해제한다. 취소는 퓨처의 해제이며, `select!`에 넣는 퓨처는 취소 안전해야 한다. 모든 외부 기다림에 `timeout`을 건다.
- `mpsc`, `oneshot`, `broadcast`, `watch` 채널과 `Semaphore`로 액터, 요청-응답, 알림, 종료 신호, 동시성 제한을 구현한다. 용량 있는 채널로 역압력을 준다.
- 잠금을 `.await` 사이에 쥐지 않으면 `std::sync::Mutex`를, 쥐어야 하면 `tokio::sync::Mutex`를 쓴다.
- 트레이트의 `async fn`은 제네릭으로 쓸 수 있지만 `dyn`으로는 쓸 수 없다. 블로킹 입출력과 CPU 계산은 `spawn_blocking`으로 옮긴다.
- 비동기 서버는 연결마다 태스크를 만든다. `AsyncReadExt` 등 확장 트레이트로 편의 메서드를 쓴다.
- `start_paused` 가상 시간으로 시간에 의존하는 코드를 결정적으로 테스트한다.

## 퀴즈

**문제 1.** 다음 코드는 대략 얼마나 걸릴까요?

```rust,ignore
async fn wait(ms: u64) { tokio::time::sleep(Duration::from_millis(ms)).await }

#[tokio::main]
async fn main() {
    wait(100).await;
    tokio::join!(wait(200), wait(300));
    wait(100).await;
}
```

<details>
<summary>정답 보기</summary>

**약 500ms**입니다. 첫 `wait(100)`이 끝난 뒤 `join!`이 두 퓨처를 동시에 진행시켜 더 긴 300ms가 걸리고, 마지막 100ms가 이어집니다(100 + 300 + 100).

</details>

**문제 2.** 다음 코드는 무엇을 출력할까요?

```rust,ignore
#[tokio::main]
async fn main() {
    let f = async { println!("A"); 1 };
    println!("B");
    let x = f.await;
    println!("C {x}");
}
```

<details>
<summary>정답 보기</summary>

**`B`, `A`, `C 1`** 순서입니다. async 블록은 퓨처를 만들 뿐 실행하지 않으므로, `f.await`에서 비로소 `A`가 출력됩니다.

</details>

**문제 3.** 다음 중 `tokio::spawn`에 넘길 수 **없는** 것은 무엇일까요?

1. `async move { let v = vec![1, 2, 3]; v.len() }`
2. `async move { let g = std_mutex.lock().unwrap(); drop(g); sleep(d).await; }`
3. `async move { let g = std_mutex.lock().unwrap(); sleep(d).await; drop(g); }`
4. `async move { let g = tokio_mutex.lock().await; sleep(d).await; drop(g); }`

<details>
<summary>정답 보기</summary>

**3번**입니다. `std::sync::MutexGuard`가 `.await`를 넘어 살아 있으므로 퓨처가 `Send`가 아닙니다. 2번은 `.await` 전에 가드를 해제했고, 4번은 `tokio::sync::MutexGuard`이므로 괜찮습니다(`Arc`로 감싼 뮤텍스를 `move`로 넘겼다고 가정합니다).

</details>

**문제 4.** `select!`에서 다른 갈래가 먼저 끝나 버려진 퓨처에는 어떤 일이 일어날까요?

<details>
<summary>정답 보기</summary>

**해제(drop)됩니다.** 더 이상 폴링되지 않으므로 마지막으로 멈춘 `.await` 이후의 코드는 실행되지 않고, 그 퓨처가 가진 지역 변수들의 `Drop`이 실행됩니다. 그래서 `select!`에 넣는 퓨처는 중간에 버려져도 문제가 없는(취소 안전한) 것이어야 합니다.

</details>

**문제 5.** 비동기 웹 서버의 처리기에서 큰 이미지를 리사이즈해야 합니다. 어떻게 하는 것이 좋을까요?

<details>
<summary>정답 보기</summary>

`tokio::task::spawn_blocking`으로 블로킹 스레드 풀에 맡기고 결과를 `.await`합니다(또는 `rayon`에 맡기고 채널로 결과를 받습니다). CPU 계산을 비동기 작업 스레드에서 직접 하면, 계산하는 동안 그 스레드의 다른 요청들이 모두 멈춥니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch23-async/src/solutions.rs`에 있습니다.

### 연습 문제 1: 동시성 제한이 있는 map

항목들에 비동기 함수를 적용하되, **동시에 최대 `limit`개까지만** 실행하고, 결과는 **입력 순서대로** 돌려주는 `map_concurrent(items, limit, f)`를 작성하십시오. 예를 들어 웹 페이지 백 개를 동시에 열 개씩만 내려받는 데 쓸 수 있습니다. 테스트에서는 동시에 실행된 최대 수가 `limit`과 같은지 확인하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub async fn map_concurrent<T, R, F, Fut>(items: Vec<T>, limit: usize, f: F) -> Vec<R>
where
    T: Send + 'static,
    R: Send + 'static,
    F: Fn(T) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = R> + Send + 'static,
{
    let sem = Arc::new(Semaphore::new(limit.max(1)));
    let f = Arc::new(f);
    let mut set = JoinSet::new();
    for (i, item) in items.into_iter().enumerate() {
        let sem = Arc::clone(&sem);
        let f = Arc::clone(&f);
        set.spawn(async move {
            let _permit = sem.acquire_owned().await.expect("semaphore is never closed");
            (i, f(item).await)
        });
    }
    // collect (index, result) pairs in completion order, then put them back in input order
    // ...
}
```

모든 항목을 태스크로 만들되, 각 태스크는 실행 전에 세마포어의 허가증을 받아야 합니다. 허가증이 `limit`개뿐이므로 동시에 실행되는 것은 많아야 `limit`개입니다. `JoinSet`은 완료 순서대로 결과를 주므로, 각 결과에 입력 인덱스를 붙여 두었다가 마지막에 제자리에 넣습니다.

바운드가 많아 보이지만 각각 이유가 있습니다. 함수 `f`는 여러 태스크가 공유하므로 `Arc`에 담고 `Send + Sync`여야 하며, 항목과 결과와 퓨처는 태스크 사이를 오가므로 `Send + 'static`이어야 합니다. 이 함수의 실무판은 `futures` 크레이트의 `StreamExt::buffered`와 `buffer_unordered`입니다.

정답 파일의 테스트는 `start_paused` 가상 시간에서 동시 실행 수의 최댓값(`fetch_max`로 기록)이 정확히 3인지, 뒤쪽 항목이 먼저 끝나도 결과가 입력 순서인지 확인합니다.

</details>

### 연습 문제 2: 지수 백오프 재시도

실패할 수 있는 비동기 작업을 최대 `attempts`번까지 시도하는 `retry`를 작성하십시오. 실패할 때마다 기다리는 시간을 두 배로 늘립니다(100ms, 200ms, 400ms, ...). 마지막 시도도 실패하면 그 오류를 돌려줍니다. 작업은 몇 번째 시도인지를 인수로 받습니다. 가상 시간으로 기다린 총 시간을 **정확히** 검사하는 테스트를 작성하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub async fn retry<T, E, F, Fut>(attempts: u32, base_delay: Duration, mut op: F) -> Result<T, E>
where
    F: FnMut(u32) -> Fut,
    Fut: Future<Output = Result<T, E>>,
{
    let mut delay = base_delay;
    let mut attempt = 1;
    loop {
        match op(attempt).await {
            Ok(v) => return Ok(v),
            Err(e) if attempt >= attempts => return Err(e),
            Err(_) => {
                tokio::time::sleep(delay).await;
                delay *= 2;
                attempt += 1;
            }
        }
    }
}
```

작업은 "퓨처를 만드는 클로저"(`F: FnMut(u32) -> Fut`)로 받습니다. 퓨처는 한 번 `.await`하면 소비되므로, 재시도하려면 매번 새 퓨처를 만들어야 하기 때문입니다. 15장의 기준으로 여러 번 호출하므로 `FnMut`입니다.

정답 파일의 테스트는 `#[tokio::test(start_paused = true)]`에서 세 번째 시도에 성공하는 작업의 총 대기 시간이 정확히 `100 + 200 = 300ms`인지 검사합니다. 실제 시간이었다면 "300ms 이상 400ms 미만" 같은 범위로밖에 검사할 수 없고, 테스트 하나에 0.3초가 걸렸을 것입니다. 20장의 "숨은 입력을 주입하라"를 런타임이 대신해 준 것입니다.

실무에서는 여러 클라이언트가 같은 시점에 재시도해 서버에 부하가 몰리는 것을 막기 위해 대기 시간에 무작위 지터(jitter)를 더하고, 최대 대기 시간에 상한을 둡니다.

</details>

### 연습 문제 3: 카운터 액터

카운터 값을 하나의 태스크가 소유하는 액터를 만들고, 그것과 대화하는 복제 가능한 핸들 `CounterHandle`을 제공하십시오. `incr(n)`은 값을 늘리고, `get()`은 현재 값을 돌려줍니다. 백 개의 태스크가 동시에 1부터 100까지를 더해도 결과가 정확히 5050이어야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
enum Msg {
    Incr(u64),
    Get(oneshot::Sender<u64>),
}

#[derive(Clone)]
pub struct CounterHandle {
    tx: mpsc::Sender<Msg>,
}

impl CounterHandle {
    pub fn spawn() -> CounterHandle {
        let (tx, mut rx) = mpsc::channel(64);
        tokio::spawn(async move {
            let mut value = 0u64;
            while let Some(msg) = rx.recv().await {
                match msg {
                    Msg::Incr(n) => value += n,
                    Msg::Get(reply) => { let _ = reply.send(value); }
                }
            }
        });
        CounterHandle { tx }
    }

    pub async fn get(&self) -> u64 {
        let (reply, rx) = oneshot::channel();
        self.tx.send(Msg::Get(reply)).await.expect("actor alive");
        rx.await.expect("actor replied")
    }
}
```

**핸들 패턴**은 액터를 쓰기 쉽게 만드는 관용구입니다. 사용자는 채널이나 메시지 열거형을 볼 필요 없이 `counter.incr(5).await`처럼 평범한 메서드를 호출합니다. 핸들은 `Sender`만 가지므로 `Clone`이 저렴하고, 모든 핸들이 해제되면 채널이 닫혀 액터의 `while let`이 끝나므로 액터도 자동으로 종료됩니다. 18장의 채널 종료 규칙이 액터의 수명 관리가 된 것입니다.

메시지는 도착 순서대로 하나씩 처리되므로 잠금 없이도 경쟁이 없습니다. `Arc<Mutex<u64>>`로도 같은 일을 할 수 있지만, 상태가 복잡해지고 연산이 여러 단계가 되면 액터 쪽이 추론하기 훨씬 쉽습니다.

</details>

### 연습 문제 4 (도전): 남은 작업을 마치는 종료

작업자 태스크 n개가 공유 큐에서 작업을 꺼내 처리하는 `Workers`를 만드십시오. `shutdown()`을 호출하면 새 작업은 받지 않고, **이미 큐에 들어간 작업은 모두 처리한 뒤** 처리한 총 개수를 돌려줍니다. `watch` 채널로 종료 신호를 보내고, `select!`로 작업과 종료 신호를 함께 기다리십시오.

<details>
<summary>정답 보기</summary>

정답 파일의 작업자 루프는 두 단계로 이루어집니다.

```rust,ignore
loop {
    let job = tokio::select! {
        biased;
        job = async { rx.lock().await.recv().await } => job,
        _ = stop_rx.changed() => None,
    };
    match job {
        Some(ms) => { /* do the job */ done += 1; }
        None => break,
    }
}
// Drain whatever is still queued so no accepted job is lost.
while let Ok(ms) = rx.lock().await.try_recv() {
    /* do the job */
    done += 1;
}
```

`select!`의 `biased;`는 갈래를 무작위가 아닌 **적힌 순서대로** 검사하게 합니다. 작업과 종료 신호가 동시에 준비되어 있으면 작업을 먼저 꺼냅니다. 종료 신호를 받아 루프를 나온 뒤에는 `try_recv`로 큐에 남은 작업을 기다리지 않고 비웁니다.

`shutdown`은 먼저 `Sender`를 해제해 새 작업을 막고, 종료 신호를 보낸 뒤, `JoinSet`으로 모든 작업자가 끝나기를 기다리며 처리 개수를 더합니다. 21장 스레드 풀의 `Drop`과 같은 순서입니다. 채널을 닫는 것만으로도 작업자들이 큐를 비운 뒤 `recv`가 `None`을 돌려줘 끝나게 할 수 있지만, 실무의 작업자는 채널 외에도 여러 곳(타이머, 다른 채널)에서 기다리는 경우가 많으므로 명시적인 종료 신호가 필요합니다.

`rx.lock().await.recv().await`를 감싼 `async` 블록은 취소 안전성에 관한 미묘한 지점입니다. 종료 신호 쪽이 이겨 이 블록이 버려지면 잠금 가드도 함께 해제되고, `recv`는 취소 안전하므로 메시지를 잃지 않습니다. 정답 파일의 테스트는 50ms짜리 작업 10개를 넣고 바로 종료해도 10개가 모두 처리되는지 확인합니다.

</details>

## 더 읽을거리

- Tokio 튜토리얼(tokio.rs/tokio/tutorial): 미니 Redis를 만들며 이 장의 내용을 단계적으로 다룹니다. 특히 "Shared state", "Channels", "Select" 장을 권합니다.
- 『Asynchronous Programming in Rust』(rust-lang.github.io/async-book): 언어 수준의 비동기 개념을 다루는 공식 책
- Alice Ryhl, "Actors with Tokio": 연습 문제 3의 액터와 핸들 패턴을 자세히 설명한 글
- 『Rust for Rustaceans』(Jon Gjengset) 8장 "Asynchronous Programming"
- 28장 "Future, Waker, Pin 직접 구현하기": 이 장의 `.await`, `spawn`, 반응기가 내부에서 어떻게 동작하는지 직접 만들어 봅니다.

다음 장에서는 선언적 매크로를 다룹니다. 이 장에서 쓴 `join!`, `select!` 같은 함수형 매크로를 직접 만드는 방법을 배우며, `#[tokio::main]` 같은 속성 매크로는 29장의 절차적 매크로에서 다룹니다.
