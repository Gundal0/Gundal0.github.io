---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch28-future-waker-pin/","dg-note-properties":{}}
---


# 28장 Future, Waker, Pin 직접 구현

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - `Future` 트레이트의 계약을 정확히 설명하고, 퓨처를 직접 구현할 수 있다.
> - `Waker`가 실행기와 이벤트 원천 사이에서 하는 역할을 설명하고, `Wake` 트레이트로 Waker를 만들 수 있다.
> - 외부 크레이트 없이 표준 라이브러리만으로 동작하는 `block_on` 실행기를 작성할 수 있다.
> - 컴파일러가 `async fn`을 어떤 상태 기계로 바꾸는지 설명하고, 같은 상태 기계를 손으로 쓸 수 있다.
> - `Pin`이 막는 문제와 보장하는 내용을 설명하고, 구조적 핀 고정(structural pinning)의 조건을 지키며 핀 투영(pin projection)을 작성할 수 있다.
> - "잃어버린 깨우기(lost wakeup)"와 "poll 안에서의 블로킹" 같은 비동기 코드의 논리 오류를 진단할 수 있다.

23장에서는 Tokio 런타임 위에서 `async`/`.await`를 사용했습니다. `tokio::spawn`으로 태스크를 만들고, `.await`를 붙이면 기다리던 작업이 끝났을 때 코드가 이어서 실행되었습니다. 편리했지만, 그 아래에서 무슨 일이 일어나는지는 보이지 않았습니다.

이 장에서는 그 마법을 걷어 냅니다. 외부 크레이트를 하나도 쓰지 않고 표준 라이브러리만으로 퓨처를 구현하고, 그 퓨처를 구동하는 실행기를 만들고, 두 퓨처를 동시에 진행시키는 조합기를 작성합니다. 그 과정에서 Rust 비동기 설계에서 가장 어렵다고 알려진 `Pin`을 정면으로 다룹니다.

이 장은 27장(unsafe Rust)과 18장(동시성)의 내용을 전제로 합니다. 특히 원시 포인터, `unsafe` 블록의 책임, `Arc`와 `Mutex`를 알고 있어야 합니다. 이 장에서 만든 부품은 32장의 프로젝트에서 다중 태스크 런타임으로 발전합니다.

## 28.1 async/await의 뒤편

`async`/`.await` 코드가 실행될 때 관여하는 구성 요소는 네 가지입니다.

```text
 ┌──────────────────────────────────────────────────────────────────┐
 │  여러분의 코드: async fn / async 블록                               │
 │         │ 컴파일러가 변환                                            │
 │         ▼                                                        │
 │  ① Future  ── 상태 기계. poll될 때마다 할 수 있는 만큼 진행한다         │
 └─────────┬────────────────────────────────────────────▲───────────┘
           │ poll(cx)                                    │ wake()
           │                                             │
 ┌─────────▼──────────┐   Context에 담아 전달   ┌──────────┴───────────┐
 │  ② 실행기(executor) │ ─────────────────────▶ │  ③ Waker              │
 │  퓨처를 poll하는 루프 │ ◀───────────────────── │  "다시 poll해 주세요"     │
 └────────────────────┘    깨우면 다시 poll     └──────────▲───────────┘
                                                         │ 이벤트 발생 시 호출
                                               ┌─────────┴────────────┐
                                               │  ④ 이벤트 원천          │
                                               │  타이머, 소켓, 채널 …   │
                                               └──────────────────────┘
```

1. **퓨처(future)** 는 아직 끝나지 않았을 수 있는 계산입니다. 컴파일러가 `async fn`을 퓨처로 바꿉니다.
2. **실행기(executor)** 는 퓨처의 `poll` 메서드를 호출해 계산을 진행시킵니다.
3. **Waker** 는 "이 퓨처를 다시 poll할 때가 되었다"고 실행기에게 알리는 손잡이입니다.
4. **이벤트 원천(event source)** 은 타이머 만료나 소켓 데이터 도착 같은 사건을 감지하고 Waker를 호출합니다. 실제 런타임에서는 이 역할을 리액터(reactor)라고 부르며, 운영체제의 epoll, kqueue, IOCP 같은 기능을 사용합니다.

Rust의 표준 라이브러리는 ①과 ③의 인터페이스(`Future`, `Waker`, `Context`)만 제공하고, ②와 ④는 제공하지 않습니다. 그래서 Tokio, async-std, smol, embassy 같은 런타임이 각자 실행기와 리액터를 구현합니다. 이 장에서는 ②와 ④를 가장 단순한 형태로 직접 만듭니다.

## 28.2 Future 트레이트

`std::future::Future`의 정의는 다음과 같습니다.

```rust,ignore
pub trait Future {
    type Output;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output>;
}

pub enum Poll<T> {
    Ready(T),
    Pending,
}
```

메서드는 `poll` 하나뿐입니다. 실행기가 `poll`을 호출하면 퓨처는 할 수 있는 만큼 일을 진행한 뒤 둘 중 하나를 돌려줍니다.

- `Poll::Ready(value)`: 계산이 끝났고 결과는 `value`다.
- `Poll::Pending`: 아직 끝나지 않았다. 진행할 수 있게 되면 알려 주겠다.

시그니처의 `self: Pin<&mut Self>`는 28.7절에서 자세히 다룹니다. 지금은 "퓨처를 가변으로 빌리되, 퓨처가 메모리에서 옮겨지지 않는다는 약속이 붙은 참조"라고만 이해해 두십시오.

### poll의 계약

`Future`를 구현하는 쪽과 호출하는 쪽은 다음 계약을 지켜야 합니다. 이 계약은 타입 시스템이 강제하지 않으므로, 어기면 컴파일은 되지만 프로그램이 멈추거나 패닉합니다.

| 계약 | 지켜야 하는 쪽 | 어기면 |
|---|---|---|
| `Pending`을 돌려주기 전에, 진행 가능해졌을 때 `cx.waker()`가 호출되도록 준비해 둔다 | 퓨처 | 실행기가 다시 poll하지 않아 영원히 멈춘다(잃어버린 깨우기) |
| `poll`은 빨리 돌아와야 하며 스레드를 막지(block) 않는다 | 퓨처 | 같은 실행기의 다른 태스크가 모두 멈춘다 |
| `Ready`를 돌려준 퓨처를 다시 poll하지 않는다 | 실행기 | 동작이 정해져 있지 않다. 대개 패닉한다 |
| 퓨처를 한번 poll한 뒤에는 메모리에서 옮기지 않는다 | 실행기 | `Pin`이 타입 수준에서 막는다(28.7절) |

첫 번째 계약이 비동기 Rust의 핵심입니다. Rust의 퓨처는 **폴링 기반이지만 바쁜 대기(busy waiting)를 하지 않습니다.** 실행기는 `Pending`을 받으면 그 퓨처를 잊고 다른 일을 하거나 잠듭니다. 퓨처가 다시 poll되는 유일한 방법은 누군가가 Waker를 호출하는 것입니다.

### 손으로 poll해 보기

실행기 없이 퓨처를 직접 poll해 봅시다. `Waker::noop()`(Rust 1.85에서 안정화)은 호출해도 아무 일도 하지 않는 Waker로, 바쁜 대기 루프로 poll하는 테스트나 실험에 쓸 수 있습니다.

**예제 28-1** 실행기 없이 퓨처를 손으로 poll하기 (`code/ch28-future-waker-pin/examples/ex01_manual_poll.rs`)

```rust
//! 예제 28-1: 실행기 없이 퓨처를 손으로 poll하기.
//! 실행: cargo run -p ch28-future-waker-pin --example ex01_manual_poll

use std::future::Future;
use std::pin::{Pin, pin};
use std::task::{Context, Poll, Waker};

/// `remaining`번 Pending을 돌려준 뒤 완료되는 퓨처.
struct Countdown {
    remaining: u32,
}

impl Future for Countdown {
    type Output = &'static str;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        if self.remaining == 0 {
            Poll::Ready("liftoff")
        } else {
            println!("  poll: {} left", self.remaining);
            self.remaining -= 1;
            cx.waker().wake_by_ref(); // "poll me again"
            Poll::Pending
        }
    }
}

async fn answer() -> u32 {
    println!("  answer() body is running");
    42
}

fn main() {
    // A waker that does nothing. Fine here, because we poll in a busy loop.
    let mut cx = Context::from_waker(Waker::noop());

    println!("1) polling a hand-written future");
    let mut countdown = pin!(Countdown { remaining: 3 });
    loop {
        match countdown.as_mut().poll(&mut cx) {
            Poll::Ready(msg) => {
                println!("  ready: {msg}");
                break;
            }
            Poll::Pending => println!("  pending"),
        }
    }

    println!("2) futures are lazy");
    let fut = answer();
    println!("  future created; its body has not run yet");
    let mut fut = pin!(fut);
    if let Poll::Ready(v) = fut.as_mut().poll(&mut cx) {
        println!("  ready: {v}");
    }
}
```

```text
1) polling a hand-written future
  poll: 3 left
  pending
  poll: 2 left
  pending
  poll: 1 left
  pending
  ready: liftoff
2) futures are lazy
  future created; its body has not run yet
  answer() body is running
  ready: 42
```

예제에서 확인할 점이 두 가지 있습니다.

첫째, `Countdown`은 `Pending`을 돌려주기 전에 `cx.waker().wake_by_ref()`를 호출해 "즉시 다시 poll해 달라"고 요청합니다. 지금은 Waker가 아무 일도 하지 않고 루프가 어차피 계속 poll하므로 차이가 없지만, 실제 실행기에서는 이 호출이 없으면 퓨처가 다시는 poll되지 않습니다.

둘째, **퓨처는 게으릅니다(lazy).** `answer()`를 호출하면 함수 본문이 실행되는 대신 퓨처 값이 만들어질 뿐이고, 본문은 처음 poll될 때 비로소 실행됩니다. JavaScript의 `Promise`는 만들어지는 즉시 실행을 시작한다는 점과 대조적입니다. 그래서 Rust에서 `.await`하지도 않고 실행기에 넘기지도 않은 퓨처는 아무 일도 하지 않으며, 컴파일러는 이런 퓨처에 `unused_must_use` 경고를 띄웁니다.

`std::pin::pin!` 매크로(Rust 1.68)는 값을 현재 스택 프레임에 고정하고 `Pin<&mut T>`를 돌려줍니다. 왜 이것이 필요한지는 28.7절에서 설명합니다.

## 28.3 Context와 Waker

`poll`의 두 번째 인수 `Context`는 현재로서는 `Waker` 하나를 담는 상자입니다. (앞으로 다른 정보가 추가될 수 있도록 별도 타입으로 만들어 두었습니다.) `cx.waker()`로 `&Waker`를 얻을 수 있습니다.

`Waker`가 제공하는 주요 메서드는 다음과 같습니다.

| 메서드 | 동작 |
|---|---|
| `wake(self)` | 태스크를 깨운다. Waker를 소비한다 |
| `wake_by_ref(&self)` | 태스크를 깨운다. Waker를 소비하지 않는다 |
| `clone(&self)` | Waker를 복제한다. 이벤트 원천에 저장해 둘 때 쓴다 |
| `will_wake(&self, other)` | 두 Waker가 같은 태스크를 깨우는지 확인한다. 불필요한 복제를 피할 때 쓴다 |

`Waker`는 실행기마다 다르게 동작해야 합니다. Tokio의 Waker는 태스크를 실행 큐에 넣고, 우리가 만들 `block_on`의 Waker는 잠든 스레드를 깨웁니다. 이 다형성은 트레이트 객체가 아니라 **`RawWaker`와 수동 가상 함수 테이블(`RawWakerVTable`)** 로 구현되어 있습니다. 데이터 포인터 하나와 함수 포인터 네 개(clone, wake, wake_by_ref, drop)로 이루어진 구조로, 할당자가 없는 `no_std` 환경에서도 Waker를 만들 수 있게 하기 위한 설계입니다.

`RawWaker`를 직접 다루려면 `unsafe` 코드가 필요하고 실수하기 쉽습니다. 다행히 할당자를 쓸 수 있는 환경이라면 안전한 대안이 있습니다. **`std::task::Wake` 트레이트**(Rust 1.51)를 구현한 타입을 `Arc`에 담으면 `Waker::from(arc)`으로 Waker를 만들 수 있습니다. 표준 라이브러리가 `Arc`의 참조 카운트를 이용해 가상 함수 테이블을 대신 만들어 줍니다.

```rust,ignore
pub trait Wake {
    fn wake(self: Arc<Self>);
    fn wake_by_ref(self: &Arc<Self>) { self.clone().wake(); } // default
}
```

이 장에서는 `Wake` 트레이트를 사용합니다. `RawWaker`로 같은 것을 만드는 방법은 이 장의 연습 문제와 부록 A(no_std)에서 다시 만납니다.

## 28.4 첫 실행기: block_on

가장 단순한 실행기는 퓨처 하나를 현재 스레드에서 끝까지 구동하는 `block_on`입니다. 동기 코드의 `main`에서 비동기 코드를 시작할 때 쓰는 함수로, `#[tokio::main]`이 내부적으로 하는 일도 본질적으로 이것입니다.

알고리즘은 간단합니다. 퓨처를 poll하고, `Pending`이면 Waker가 호출될 때까지 스레드를 재우고, 깨어나면 다시 poll합니다. 스레드를 재우고 깨우는 데는 표준 라이브러리의 `thread::park()`와 `Thread::unpark()`를 씁니다.

**목록 28-1** `block_on` 실행기 (`code/ch28-future-waker-pin/src/executor.rs`)

```rust,ignore
//! 가장 단순한 실행기: 퓨처 하나를 현재 스레드에서 끝까지 구동한다.

use std::future::Future;
use std::pin::pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::task::{Context, Poll, Wake, Waker};
use std::thread::{self, Thread};

/// `block_on`에서 잠든 스레드를 깨우는 Waker의 실제 구현.
struct ThreadWaker {
    thread: Thread,
    wakes: AtomicUsize,
}

impl Wake for ThreadWaker {
    fn wake(self: Arc<Self>) {
        self.wake_by_ref();
    }

    fn wake_by_ref(self: &Arc<Self>) {
        self.wakes.fetch_add(1, Ordering::Relaxed);
        self.thread.unpark();
    }
}

/// 실행 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stats {
    /// `poll`을 호출한 횟수
    pub polls: usize,
    /// Waker가 깨운 횟수
    pub wakes: usize,
}

/// 퓨처가 완료될 때까지 현재 스레드를 막고(block) 결과를 돌려준다.
pub fn block_on<F: Future>(fut: F) -> F::Output {
    block_on_with_stats(fut).0
}

/// [`block_on`]과 같지만 poll/wake 횟수를 함께 돌려준다.
pub fn block_on_with_stats<F: Future>(fut: F) -> (F::Output, Stats) {
    // 1. Pin the future on this stack frame. It never moves again.
    let mut fut = pin!(fut);

    // 2. Build a Waker that unparks this thread.
    let state = Arc::new(ThreadWaker {
        thread: thread::current(),
        wakes: AtomicUsize::new(0),
    });
    let waker = Waker::from(Arc::clone(&state));
    let mut cx = Context::from_waker(&waker);

    // 3. Poll, and sleep between polls until someone calls wake().
    let mut polls = 0;
    loop {
        polls += 1;
        match fut.as_mut().poll(&mut cx) {
            Poll::Ready(output) => {
                let wakes = state.wakes.load(Ordering::Relaxed);
                return (output, Stats { polls, wakes });
            }
            // park() may also return spuriously; the loop simply polls again.
            Poll::Pending => thread::park(),
        }
    }
}
```

코드는 세 단계로 이루어집니다.

**1단계: 퓨처를 고정한다.** `pin!(fut)`은 퓨처를 `block_on`의 스택 프레임에 고정합니다. `block_on`이 반환될 때까지 퓨처는 이 자리에서 움직이지 않습니다.

**2단계: Waker를 만든다.** `ThreadWaker`는 현재 스레드의 핸들을 담고, `wake`가 호출되면 그 스레드를 `unpark`합니다. 실행 통계를 보여 주기 위해 깨운 횟수도 셉니다. Waker는 다른 스레드로 보내질 수 있으므로(타이머 스레드가 호출합니다) 카운터는 원자적 타입(31장)을 씁니다.

**3단계: poll하고 잠든다.** `fut.as_mut()`는 `Pin<&mut F>`를 다시 빌려(reborrow) 루프를 돌 때마다 쓸 수 있게 합니다.

`park`/`unpark`의 의미론은 이 실행기가 올바르게 동작하는 이유와 직결되므로 정확히 알아 둘 필요가 있습니다.

- 각 스레드는 **토큰(token)** 을 최대 하나 가집니다. `unpark()`는 토큰을 주고, `park()`는 토큰이 있으면 그것을 소비하고 즉시 반환하며, 없으면 토큰이 생길 때까지 잠듭니다.
- 따라서 `poll`이 `Pending`을 돌려준 직후, `park()`를 호출하기 **전에** 다른 스레드가 `unpark()`를 호출해도 깨우기를 잃지 않습니다. 토큰이 남아 있다가 `park()`를 즉시 반환시키기 때문입니다. 이것이 없다면 "poll과 park 사이의 경쟁 조건"으로 깨우기를 잃을 수 있습니다.
- `park()`는 이유 없이 반환될 수도 있습니다(spurious wakeup). 우리 코드는 깨어나면 그냥 다시 poll하므로 문제가 없습니다. 퓨처가 아직 준비되지 않았다면 다시 `Pending`을 돌려줄 것입니다.

> **주의**: `block_on`을 비동기 컨텍스트 안에서, 즉 다른 퓨처의 `poll` 안에서 호출하면 안 됩니다. 바깥 실행기의 스레드를 막아 버리기 때문입니다. Tokio는 이 상황을 감지하면 패닉합니다.

## 28.5 깨어날 이유 만들기: 타이머 퓨처

실행기가 생겼지만, 아직 Waker를 호출해 줄 이벤트 원천이 없습니다. 가장 단순한 이벤트 원천으로 타이머를 만들어 봅시다. 처음 poll되면 별도 스레드를 띄워 정해진 시간만큼 잠들게 하고, 깨어난 스레드가 Waker를 호출하는 방식입니다.

**목록 28-2** 지연 시작하는 타이머 퓨처 (`code/ch28-future-waker-pin/src/timer.rs`)

```rust,ignore
//! 정해진 시간이 지나면 완료되는 퓨처.
//!
//! 퓨처는 게을러야(lazy) 한다: 처음 poll될 때 비로소 타이머 스레드를 시작한다.

use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};
use std::thread;
use std::time::Duration;

/// 타이머 스레드와 퓨처가 공유하는 상태.
struct Shared {
    completed: bool,
    waker: Option<Waker>,
}

/// `duration`이 지나면 `Ready(())`가 되는 퓨처.
pub struct TimerFuture {
    duration: Duration,
    shared: Option<Arc<Mutex<Shared>>>,
}

impl TimerFuture {
    pub fn new(duration: Duration) -> Self {
        TimerFuture { duration, shared: None }
    }
}

/// 밀리초 단위 타이머를 만드는 편의 함수.
pub fn sleep_ms(ms: u64) -> TimerFuture {
    TimerFuture::new(Duration::from_millis(ms))
}

impl Future for TimerFuture {
    type Output = ();

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        // TimerFuture is Unpin (it holds only a Duration and an Arc),
        // so we may safely get a plain `&mut Self` out of the pin.
        let this = self.get_mut();

        match &this.shared {
            None => {
                // First poll: register the waker, then start the timer thread.
                let shared = Arc::new(Mutex::new(Shared {
                    completed: false,
                    waker: Some(cx.waker().clone()),
                }));
                let for_thread = Arc::clone(&shared);
                let duration = this.duration;
                thread::spawn(move || {
                    thread::sleep(duration);
                    let waker = {
                        let mut s = for_thread.lock().unwrap();
                        s.completed = true;
                        s.waker.take()
                    }; // release the lock *before* waking
                    if let Some(w) = waker {
                        w.wake();
                    }
                });
                this.shared = Some(shared);
                Poll::Pending
            }
            Some(shared) => {
                let mut s = shared.lock().unwrap();
                if s.completed {
                    return Poll::Ready(());
                }
                // The task may have been moved to another executor since the
                // last poll, so always keep the most recent waker.
                match &s.waker {
                    Some(old) if old.will_wake(cx.waker()) => {}
                    _ => s.waker = Some(cx.waker().clone()),
                }
                Poll::Pending
            }
        }
    }
}
```

이 짧은 코드에 비동기 이벤트 원천을 작성할 때의 원칙이 거의 모두 들어 있습니다.

**게으르게 시작한다.** `TimerFuture::new`는 아무 일도 하지 않고, 첫 poll에서 스레드를 띄웁니다. 28.2절에서 본 퓨처의 게으름을 지키는 것입니다. 만약 `new`에서 바로 타이머를 시작했다면, 퓨처를 만들어 두고 나중에 `.await`할 때 이미 시간이 흘러 버려 의도와 다르게 동작할 것입니다.

**Pending 전에 Waker를 등록한다.** 첫 poll에서 Waker를 공유 상태에 저장한 **뒤에** 스레드를 띄우고 `Pending`을 돌려줍니다. 순서가 반대라면 매우 짧은 타이머의 경우 스레드가 Waker가 등록되기 전에 완료될 수 있습니다.

**항상 최신 Waker를 보관한다.** 퓨처는 poll 사이에 다른 태스크나 다른 실행기로 옮겨질 수 있습니다. 23장의 `select!`나 `tokio::spawn`이 그런 예입니다. 그래서 poll될 때마다 저장된 Waker가 현재 Waker와 같은 태스크를 깨우는지 `will_wake`로 확인하고, 다르면 교체합니다. 이 규칙을 어기면 엉뚱한 태스크를 깨우고 정작 기다리는 태스크는 영원히 잠드는 버그가 생깁니다.

**잠금을 푼 뒤에 깨운다.** 타이머 스레드는 Waker를 꺼낸 뒤 잠금을 풀고 나서 `wake()`를 호출합니다. 잠금을 쥔 채로 깨우면, 깨어난 실행기가 즉시 poll을 호출해 같은 잠금을 얻으려다 기다리게 됩니다. 단일 스레드에서는 비효율로 끝나지만, Waker 구현이 같은 스레드에서 poll을 바로 실행하는 런타임에서는 교착 상태가 될 수 있습니다.

> **참고**: 타이머마다 스레드를 띄우는 방식은 교육용입니다. 실제 런타임은 스레드 하나(리액터)가 모든 타이머를 우선순위 큐나 타이머 휠(timer wheel)로 관리하고, 소켓은 epoll 같은 운영체제 기능으로 수천 개를 한꺼번에 감시합니다. 32장에서 epoll 기반 리액터를 만듭니다.

이제 실행기와 이벤트 원천이 모두 갖추어졌습니다. 진짜 `async` 코드를 실행해 봅시다.

**예제 28-2** 직접 만든 block_on으로 async 코드 실행하기 (`code/ch28-future-waker-pin/examples/ex02_block_on.rs`)

```rust,ignore
//! 예제 28-2: 직접 만든 block_on으로 async 코드 실행하기.
//! 실행: cargo run -p ch28-future-waker-pin --example ex02_block_on

use ch28_future_waker_pin::executor::block_on_with_stats;
use ch28_future_waker_pin::timer::sleep_ms;
use std::time::Instant;

async fn fetch(label: &str, ms: u64) -> String {
    sleep_ms(ms).await;
    format!("{label} after {ms} ms")
}

fn main() {
    let start = Instant::now();
    let (results, stats) = block_on_with_stats(async {
        let a = fetch("first", 100).await;
        let b = fetch("second", 100).await;
        vec![a, b]
    });
    for r in &results {
        println!("{r}");
    }
    println!("polls = {}, wakes = {}", stats.polls, stats.wakes);
    println!("elapsed ~ {} ms (sequential)", start.elapsed().as_millis() / 10 * 10);
}
```

```text
first after 100 ms
second after 100 ms
polls = 3, wakes = 2
elapsed ~ 200 ms (sequential)
```

poll이 세 번, 깨우기가 두 번 일어났습니다. 첫 poll에서 첫 타이머가 시작되어 `Pending`, 첫 타이머가 깨워서 두 번째 poll에서 두 번째 타이머가 시작되어 `Pending`, 두 번째 타이머가 깨워서 세 번째 poll에서 `Ready`입니다. 바쁜 대기는 전혀 없습니다. 스레드는 200밀리초 중 거의 전부를 `park()` 안에서 잠들어 있었습니다.

두 `fetch`가 차례로 실행되어 200밀리초가 걸렸다는 점도 기억해 두십시오. `.await`는 "이 퓨처가 끝날 때까지 기다린다"는 뜻이므로, 연속된 `.await`는 순차 실행입니다. 동시에 실행하는 방법은 28.8절에서 다룹니다.

## 28.6 async fn은 상태 기계다

`async fn`을 컴파일러는 어떤 퓨처로 바꿀까요? 답은 **열거형으로 표현된 상태 기계(state machine)** 입니다. `.await` 지점마다 상태가 하나씩 생기고, 각 상태는 그 지점을 넘어 살아남아야 하는 지역 변수를 필드로 가집니다.

다음 예제는 `async fn`과, 컴파일러가 만드는 것과 같은 구조의 상태 기계를 나란히 놓고 실행합니다.

**예제 28-3** async fn을 손으로 쓴 상태 기계로 바꿔 보기 (`code/ch28-future-waker-pin/examples/ex03_state_machine.rs`)

```rust,ignore
//! 예제 28-3: async fn을 손으로 쓴 상태 기계로 바꿔 보기.
//! 실행: cargo run -p ch28-future-waker-pin --example ex03_state_machine

use ch28_future_waker_pin::executor::block_on;
use ch28_future_waker_pin::timer::{TimerFuture, sleep_ms};
use std::future::Future;
use std::mem::size_of_val;
use std::pin::Pin;
use std::task::{Context, Poll};

// The compiler turns this...
async fn add_slowly(a: u32, b: u32) -> u32 {
    sleep_ms(10).await;
    let x = a + 1;
    sleep_ms(10).await;
    x + b
}

// ...into roughly this.
enum AddSlowly {
    Start { a: u32, b: u32 },
    WaitFirst { a: u32, b: u32, timer: TimerFuture },
    WaitSecond { x: u32, b: u32, timer: TimerFuture },
    Done,
}

impl Future for AddSlowly {
    type Output = u32;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<u32> {
        // Every field is Unpin, so AddSlowly is Unpin and get_mut is safe.
        let this = self.get_mut();
        loop {
            let next = match this {
                AddSlowly::Start { a, b } => AddSlowly::WaitFirst {
                    a: *a,
                    b: *b,
                    timer: sleep_ms(10),
                },
                AddSlowly::WaitFirst { a, b, timer } => match Pin::new(timer).poll(cx) {
                    Poll::Pending => return Poll::Pending,
                    Poll::Ready(()) => AddSlowly::WaitSecond {
                        x: *a + 1,
                        b: *b,
                        timer: sleep_ms(10),
                    },
                },
                AddSlowly::WaitSecond { x, b, timer } => match Pin::new(timer).poll(cx) {
                    Poll::Pending => return Poll::Pending,
                    Poll::Ready(()) => {
                        let result = *x + *b;
                        *this = AddSlowly::Done;
                        return Poll::Ready(result);
                    }
                },
                AddSlowly::Done => panic!("polled after completion"),
            };
            *this = next;
        }
    }
}

fn main() {
    let generated = add_slowly(1, 2);
    let handwritten = AddSlowly::Start { a: 1, b: 2 };
    println!("size of compiler-generated future: {} bytes", size_of_val(&generated));
    println!("size of hand-written future:       {} bytes", size_of_val(&handwritten));
    println!("generated   -> {}", block_on(generated));
    println!("handwritten -> {}", block_on(handwritten));
}
```

```text
size of compiler-generated future: 48 bytes
size of hand-written future:       40 bytes
generated   -> 4
handwritten -> 4
```

상태 기계를 읽는 요령은 다음과 같습니다.

- **`Start`**: 아직 한 번도 poll되지 않은 상태. 인수 `a`, `b`를 담고 있습니다. 퓨처의 게으름이 여기서 나옵니다. `add_slowly(1, 2)`를 호출하면 이 상태의 값이 만들어질 뿐입니다.
- **`WaitFirst`**: 첫 번째 `.await`에서 멈춘 상태. 그 뒤에서 쓰는 `a`, `b`와 기다리는 타이머를 담습니다.
- **`WaitSecond`**: 두 번째 `.await`에서 멈춘 상태. `a`는 더 이상 필요 없으므로 담지 않고, 대신 계산해 둔 `x`를 담습니다.
- **`Done`**: 완료된 상태. 이 상태에서 다시 poll되면 패닉합니다. 컴파일러가 만든 퓨처도 같은 경우에 `` `async fn` resumed after completion `` 메시지와 함께 패닉합니다.

`poll` 안의 `loop`는 하위 퓨처가 `Ready`인 동안 상태를 계속 전진시키고, `Pending`을 만나면 즉시 반환합니다. 하위 퓨처의 `Pending`이 그대로 위로 전파되는 구조입니다. 실행기가 최상위 퓨처를 poll하면 이 호출이 `.await`의 사슬을 따라 가장 안쪽 퓨처까지 내려갑니다.

크기 차이(48바이트와 40바이트)는 컴파일러가 만든 상태 기계가 몇 가지 정보를 더 담기 때문입니다. 예를 들어 하위 퓨처의 상태, 패닉 이후의 "오염(poisoned)" 상태 등이 있으며, 정확한 배치는 컴파일러 구현에 따라 달라집니다. 중요한 것은 **퓨처의 크기가 `.await`를 넘어 살아남는 변수들로 결정된다**는 점입니다. `.await` 너머로 큰 배열을 들고 있으면 퓨처가 그만큼 커지고, 그 퓨처를 담는 모든 상위 퓨처도 커집니다. 25장에서 이 크기를 줄이는 방법을 다룹니다.

### 자기 참조: Pin이 필요한 이유

이제 이 장에서 가장 중요한 질문에 다가갈 수 있습니다. 다음 `async fn`은 어떤 상태 기계가 될까요?

```rust,ignore
async fn read_into_buffer(socket: &Socket) -> usize {
    let mut buf = [0u8; 1024];
    let n = socket.read(&mut buf).await; // `buf` is borrowed across the await
    n
}
```

`.await` 지점에서 멈춘 상태는 `buf` 배열과, `buf`를 가리키는 참조를 품은 `read` 퓨처를 **함께** 담아야 합니다. 즉 상태 기계가 자기 자신의 필드를 가리키는 포인터를 갖는, **자기 참조 구조체(self-referential struct)** 가 됩니다.

4장에서 이동은 비트 단위 복사라고 배웠습니다. 자기 참조 구조체를 다른 주소로 이동하면 필드는 새 주소로 복사되지만, 필드를 가리키던 포인터는 여전히 옛 주소를 가리킵니다. 매달린 포인터가 되는 것입니다. 일반적인 안전한 Rust 코드에서는 차용 검사기가 자기 참조 자체를 만들 수 없게 막지만, 컴파일러가 만드는 `async` 상태 기계는 이 제약을 벗어나 자기 참조를 만들 수 있어야 합니다. 그래야 `.await` 너머로 지역 변수를 빌려 쓸 수 있기 때문입니다.

따라서 필요한 것은 "**한번 poll을 시작한 퓨처는 메모리에서 옮겨지지 않는다**"는 보장입니다. 그 보장을 타입으로 표현한 것이 `Pin`입니다.

## 28.7 Pin

### 문제를 눈으로 확인하기

먼저 자기 참조 구조체가 이동할 때 정말로 포인터가 깨지는지 확인해 봅시다. 다음 예제는 포인터를 역참조하지 않고 주소만 비교하므로 정의되지 않은 동작(UB) 없이 문제를 관찰할 수 있습니다.

**예제 28-4** 자기 참조 구조체가 이동하면 왜 문제인가, 그리고 Pin의 해법 (`code/ch28-future-waker-pin/examples/ex04_self_referential.rs`)

```rust
//! 예제 28-4: 자기 참조 구조체가 이동하면 왜 문제인가, 그리고 Pin의 해법.
//! 실행: cargo run -p ch28-future-waker-pin --example ex04_self_referential

use std::marker::PhantomPinned;
use std::pin::Pin;
use std::ptr;

/// 자기 필드를 가리키는 포인터를 가진 구조체 (Pin 없음).
struct SelfRef {
    value: String,
    ptr_to_value: *const String,
}

impl SelfRef {
    fn new(value: &str) -> Self {
        SelfRef { value: value.to_string(), ptr_to_value: ptr::null() }
    }
    fn init(&mut self) {
        self.ptr_to_value = &self.value;
    }
    /// Only compares addresses; never dereferences a possibly dangling pointer.
    fn pointer_is_valid(&self) -> bool {
        ptr::eq(self.ptr_to_value, &self.value)
    }
}

/// 같은 구조를 Pin으로 보호한 버전.
struct PinnedSelfRef {
    value: String,
    ptr_to_value: *const String,
    _pin: PhantomPinned, // opts out of Unpin
}

impl PinnedSelfRef {
    fn new(value: &str) -> Pin<Box<Self>> {
        let mut boxed = Box::pin(PinnedSelfRef {
            value: value.to_string(),
            ptr_to_value: ptr::null(),
            _pin: PhantomPinned,
        });
        let ptr: *const String = &boxed.value;
        // SAFETY: we write one field through the pin and never move the value.
        unsafe { boxed.as_mut().get_unchecked_mut().ptr_to_value = ptr };
        boxed
    }
    fn pointer_is_valid(self: Pin<&Self>) -> bool {
        ptr::eq(self.ptr_to_value, &self.value)
    }
    fn value_through_pointer(self: Pin<&Self>) -> &str {
        // SAFETY: the value is pinned, so the pointer set in `new` stays valid.
        unsafe { &*self.ptr_to_value }
    }
}

fn main() {
    println!("1) without Pin");
    let mut a = SelfRef::new("hello");
    a.init();
    println!("  before move: pointer valid = {}", a.pointer_is_valid());
    let moved = Box::new(a); // the bytes are copied to a new (heap) location
    println!("  after move:  pointer valid = {}", moved.pointer_is_valid());

    println!("2) with Pin<Box<T>>");
    let pinned = PinnedSelfRef::new("hello");
    println!("  before move: pointer valid = {}", pinned.as_ref().pointer_is_valid());
    let moved = pinned; // only the Box pointer moves; the value stays put
    println!("  after move:  pointer valid = {}", moved.as_ref().pointer_is_valid());
    println!("  value via pointer = {}", moved.as_ref().value_through_pointer());
}
```

```text
1) without Pin
  before move: pointer valid = true
  after move:  pointer valid = false
2) with Pin<Box<T>>
  before move: pointer valid = true
  after move:  pointer valid = true
  value via pointer = hello
```

`Pin`이 없는 첫 번째 경우, 값을 `Box`로 옮기자 포인터가 더 이상 자기 필드를 가리키지 않습니다. 이 상태에서 `ptr_to_value`를 역참조했다면 해제 후 사용과 같은 UB가 됩니다. 두 번째 경우에는 값이 힙에 고정되어 있고 `Pin<Box<_>>`라는 **포인터만** 이동하므로, 자기 참조가 계속 유효합니다.

### Pin이 보장하는 것

`Pin<P>`는 포인터 타입 `P`(`&mut T`, `Box<T>` 등)를 감싸는 래퍼입니다. `Pin<P>`가 존재하는 한, **그것이 가리키는 `T` 값은 메모리에서 옮겨지지 않는다**는 것을 보장합니다. 정확히는 다음 두 가지입니다.

1. **이동 금지**: `Pin<P>`를 통해서는 `T`를 옮길 수 있는 `&mut T`를 안전하게 얻을 수 없다. 따라서 `mem::swap`, `mem::replace`, 값 이동 같은 연산을 할 수 없다.
2. **해제 보장(drop guarantee)**: 고정된 값의 메모리는, 그 값의 `drop`이 실행되기 전에는 무효화되거나 재사용되지 않는다.

두 번째 보장은 덜 알려져 있지만 중요합니다. 침입형 연결 리스트(intrusive linked list)처럼 다른 객체가 고정된 값의 주소를 기억하는 구조에서, 값이 해제되기 전에 자신을 목록에서 제거할 기회를 보장해 줍니다. 그래서 `mem::forget`으로 고정된 값의 해제를 건너뛰는 것은 허용되지만(메모리 누수는 안전합니다), 그 메모리를 해제 없이 재사용하는 것은 금지됩니다.

`Pin`이 이 보장을 어떻게 구현하는지 보면 이해가 쉬워집니다. `Pin<P>`는 `Deref`는 구현하지만 `DerefMut`는 **`T: Unpin`일 때만** 구현합니다. 즉 고정된 값을 읽는 것은 자유롭지만, 가변으로 접근하려면 이동해도 안전한 타입이어야 합니다.

### Unpin: 이동해도 괜찮은 타입

**`Unpin`** 은 "이 타입은 고정되어 있든 아니든 이동해도 안전하다"는 뜻의 자동 트레이트(auto trait)입니다. `Send`, `Sync`처럼 필드가 모두 `Unpin`이면 구조체도 자동으로 `Unpin`이 됩니다. 정수, `String`, `Vec`, `Box`를 비롯한 거의 모든 타입이 `Unpin`입니다. 자기 참조를 갖지 않으니 이동해도 문제가 없기 때문입니다.

`Unpin`이 아닌(`!Unpin`) 타입은 두 종류뿐입니다.

- **컴파일러가 만든 `async` 상태 기계.** 자기 참조를 가질 수 있으므로 `!Unpin`입니다.
- **`PhantomPinned` 필드를 가진 타입.** 예제 28-4의 `PinnedSelfRef`처럼 직접 `Unpin`을 거부할 때 씁니다. `PhantomPinned`는 크기가 0인 마커 타입입니다.

`T: Unpin`이면 `Pin<&mut T>`는 사실상 `&mut T`와 다를 바 없습니다. `Pin::new(&mut value)`로 안전하게 만들고 `pin.get_mut()`로 안전하게 되돌릴 수 있습니다. 이 장의 `TimerFuture`와 손으로 쓴 `AddSlowly` 상태 기계가 `get_mut()`를 쓸 수 있었던 이유입니다. 필드가 모두 `Unpin`이라 구조체도 `Unpin`이 되었기 때문입니다.

> **주의**: `Unpin`은 "고정할 수 없다"는 뜻이 아니라 "**고정이 아무 의미가 없다**"는 뜻입니다. 이름 때문에 헷갈리기 쉬우니 "MoveSafe" 정도로 읽으면 이해가 쉽습니다.

### 값을 고정하는 두 가지 방법

| 방법 | 위치 | 수명 | 비용 | 쓰는 곳 |
|---|---|---|---|---|
| `pin!(value)` | 현재 스택 프레임 | 현재 스코프 안 | 없음 | `block_on`, 퓨처를 잠깐 poll할 때 |
| `Box::pin(value)` | 힙 | 자유롭게 옮기고 저장 가능 | 할당 1회 | 태스크 저장, `Pin<Box<dyn Future>>` |

`pin!` 매크로는 값을 매크로가 만든 숨은 지역 변수로 옮긴 뒤 그것을 가리키는 `Pin<&mut T>`를 돌려줍니다. 원래 값에는 더 이상 접근할 수 없으므로 고정 이후 이동이 불가능합니다. 반면 `Box::pin`은 값을 힙에 두기 때문에 `Pin<Box<T>>` 자체는 자유롭게 옮길 수 있습니다. 실행기가 태스크를 큐에 넣고 빼는 동안 퓨처가 제자리에 있을 수 있는 이유입니다.

### Pin API 정리

| 메서드 | 안전성 | 조건 | 설명 |
|---|---|---|---|
| `Pin::new(p)` | 안전 | `T: Unpin` | 고정 래퍼를 만든다 |
| `Pin::new_unchecked(p)` | **unsafe** | 없음 | 호출자가 고정 보장을 책임진다 |
| `pin.as_mut()` | 안전 | | `Pin<&mut T>`로 다시 빌린다 |
| `pin.as_ref()` | 안전 | | `Pin<&T>`로 빌린다 |
| `pin.set(value)` | 안전 | | 이전 값을 제자리에서 해제하고 새 값으로 교체한다 |
| `pin.get_mut()` | 안전 | `T: Unpin` | `&mut T`를 얻는다 |
| `pin.get_unchecked_mut()` | **unsafe** | 없음 | `&mut T`를 얻는다. 호출자가 이동하지 않을 책임을 진다 |
| `pin.map_unchecked_mut(f)` | **unsafe** | 없음 | 필드에 대한 `Pin<&mut U>`를 만든다(핀 투영) |

### 구조적 핀 고정과 핀 투영

`!Unpin` 퓨처를 필드로 가진 퓨처를 직접 구현하려면, `Pin<&mut Self>`에서 필드의 `Pin<&mut Field>`를 얻어야 합니다. 이 연산을 **핀 투영(pin projection)** 이라고 합니다. 필드마다 둘 중 하나를 선택해야 합니다.

- **구조적으로 고정(structurally pinned)**: 바깥이 고정되면 필드도 고정된 것으로 취급한다. `Pin<&mut Self>` → `Pin<&mut Field>`를 제공한다.
- **구조적으로 고정하지 않음**: 바깥이 고정되어도 필드는 자유롭게 옮길 수 있다. `Pin<&mut Self>` → `&mut Field`를 제공한다.

필드를 구조적으로 고정하기로 했다면 다음 조건을 **모두** 지켜야 합니다. 하나라도 어기면 안전한 코드에서 고정된 값을 옮길 수 있게 되어 UB로 이어집니다.

1. 구조체는 **모든 구조적 고정 필드가 `Unpin`일 때만 `Unpin`** 이어야 한다. 자동 트레이트 규칙이 기본으로 이를 지켜 주므로, 직접 `impl Unpin`을 쓰지만 않으면 된다.
2. 구조체의 `Drop` 구현이 그 필드를 **옮겨서는 안 된다.** `drop(&mut self)`는 고정되지 않은 `&mut self`를 받으므로, 여기서 필드를 옮기면 고정 보장이 깨진다.
3. 해제 보장을 지켜야 한다. 구조체가 해제될 때 필드도 반드시 해제되어야 한다.
4. `Pin<&mut Self>`에서 그 필드를 **옮기는 다른 안전한 API를 제공해서는 안 된다.** 예를 들어 `Option<Field>`에서 `take()`로 꺼내는 메서드를 `Pin<&mut Self>`에 대해 제공하면 안 된다.

이 조건이 실제 코드에서 어떻게 지켜지는지는 다음 절의 `join2`에서 봅니다. 실무에서는 이 조건을 매크로로 자동 검증해 주는 `pin-project-lite`나 `pin-project` 크레이트를 씁니다. 이 장에서 손으로 써 보는 이유는 그 매크로가 무엇을 대신해 주는지 이해하기 위해서입니다.

## 28.8 동시성 조합: join2

28.5절의 예제에서 두 `fetch`는 순차적으로 실행되었습니다. 두 작업을 **동시에** 진행시키려면, 하나의 퓨처가 두 하위 퓨처를 번갈아 poll해야 합니다. 이것이 `join` 조합기(combinator)입니다. 표준 라이브러리의 `std::future::join!`은 집필 시점에 아직 불안정(unstable) 기능이므로, 직접 만들어 봅시다.

설계는 다음과 같습니다. 각 하위 퓨처를 `MaybeDone`이라는 열거형으로 감쌉니다. `MaybeDone`은 진행 중(`Pending(F)`), 결과 보관 중(`Done(Output)`), 결과를 꺼냄(`Taken`)의 세 상태를 가집니다. `Join2`는 poll될 때마다 아직 끝나지 않은 하위 퓨처를 모두 poll하고, 둘 다 `Done`이 되면 결과를 꺼내 `Ready`를 돌려줍니다.

**목록 28-3** `join2` 조합기와 수동 핀 투영 (`code/ch28-future-waker-pin/src/join.rs`)

```rust,ignore
//! 두 퓨처를 한 태스크 안에서 동시에 진행시키는 `join2`.
//!
//! 핀 투영(pin projection)을 `unsafe`로 직접 작성한다. 실무에서는
//! `pin-project-lite` 크레이트나 `std::future::join!`(불안정) 등을 쓴다.

use std::future::Future;
use std::mem;
use std::pin::Pin;
use std::task::{Context, Poll};

/// 아직 진행 중이거나, 결과를 보관 중이거나, 결과를 이미 꺼낸 퓨처.
pub enum MaybeDone<F: Future> {
    Pending(F),
    Done(F::Output),
    Taken,
}

impl<F: Future> MaybeDone<F> {
    /// 결과가 준비되었으면 `true`.
    fn poll_ready(self: Pin<&mut Self>, cx: &mut Context<'_>) -> bool {
        // SAFETY: We never move the inner future out of `Pending`.
        // Assigning to `*this` below drops the old value in place first,
        // which is exactly what the Pin drop guarantee asks for.
        let this = unsafe { self.get_unchecked_mut() };
        match this {
            MaybeDone::Pending(fut) => {
                // SAFETY: `fut` is structurally pinned: it lives inside a pinned
                // `MaybeDone` and is never moved while in the `Pending` state.
                let fut = unsafe { Pin::new_unchecked(fut) };
                match fut.poll(cx) {
                    Poll::Ready(output) => {
                        *this = MaybeDone::Done(output);
                        true
                    }
                    Poll::Pending => false,
                }
            }
            MaybeDone::Done(_) => true,
            MaybeDone::Taken => panic!("MaybeDone polled after its output was taken"),
        }
    }

    /// 보관 중인 결과를 꺼낸다. `Done` 상태에서만 호출해야 한다.
    fn take_output(self: Pin<&mut Self>) -> F::Output {
        // SAFETY: We only move out of the enum after checking that it does
        // not contain a (pinned) future.
        let this = unsafe { self.get_unchecked_mut() };
        assert!(matches!(this, MaybeDone::Done(_)), "output is not ready");
        match mem::replace(this, MaybeDone::Taken) {
            MaybeDone::Done(output) => output,
            _ => unreachable!(),
        }
    }
}

/// [`join2`]가 돌려주는 퓨처.
pub struct Join2<A: Future, B: Future> {
    a: MaybeDone<A>,
    b: MaybeDone<B>,
}

/// 두 퓨처를 모두 완료할 때까지 기다린 뒤 두 결과를 튜플로 돌려준다.
pub fn join2<A: Future, B: Future>(a: A, b: B) -> Join2<A, B> {
    Join2 {
        a: MaybeDone::Pending(a),
        b: MaybeDone::Pending(b),
    }
}

impl<A: Future, B: Future> Future for Join2<A, B> {
    type Output = (A::Output, B::Output);

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        // SAFETY: structural pinning of `a` and `b`:
        // 1. we never move them out of `self`;
        // 2. `Join2` is `Unpin` only when its fields are (the auto trait rule);
        // 3. `Join2` has no `Drop` impl that could move them.
        let this = unsafe { self.get_unchecked_mut() };
        let mut a = unsafe { Pin::new_unchecked(&mut this.a) };
        let mut b = unsafe { Pin::new_unchecked(&mut this.b) };

        // Poll both, every time: polling only `a` until it finishes would
        // serialize the two futures and defeat the purpose of joining.
        let a_ready = a.as_mut().poll_ready(cx);
        let b_ready = b.as_mut().poll_ready(cx);

        if a_ready && b_ready {
            Poll::Ready((a.take_output(), b.take_output()))
        } else {
            Poll::Pending
        }
    }
}
```

`unsafe` 블록마다 붙은 `SAFETY` 주석이 앞 절의 네 조건과 어떻게 대응하는지 확인해 보십시오.

- `Join2::poll`은 `a`, `b` 필드를 구조적으로 고정합니다. 조건 1은 자동 `Unpin` 규칙으로, 조건 2는 `Drop`을 구현하지 않는 것으로 지켜집니다. 조건 4를 위해 `Pin<&mut Join2>`에서 필드를 꺼내는 공개 API는 하나도 없습니다.
- `MaybeDone::poll_ready`는 퓨처가 완료되었을 때 `*this = MaybeDone::Done(output)`으로 열거형 전체를 덮어씁니다. 대입은 **이전 값을 제자리에서 해제한 뒤** 새 값을 쓰므로, 고정된 퓨처는 옮겨지지 않고 해제됩니다. 해제 보장(조건 3)을 지키는 방법입니다.
- `MaybeDone::take_output`은 `mem::replace`로 열거형에서 값을 **옮겨 꺼냅니다.** 이것이 안전한 이유는 먼저 `Done` 상태인지 확인했기 때문입니다. `Done`에는 고정된 퓨처가 없고 결과 값만 있으며, 결과 값은 구조적으로 고정되지 않습니다. 만약 확인 없이 `Pending` 상태에서 `replace`를 했다면 고정된 퓨처를 옮기는 UB가 됩니다.

**예제 28-5** join2로 두 퓨처를 동시에 진행시키기 (`code/ch28-future-waker-pin/examples/ex05_join.rs`)

```rust,ignore
//! 예제 28-5: join2로 두 퓨처를 동시에 진행시키기.
//! 실행: cargo run -p ch28-future-waker-pin --example ex05_join

use ch28_future_waker_pin::executor::block_on_with_stats;
use ch28_future_waker_pin::join::join2;
use ch28_future_waker_pin::timer::sleep_ms;
use std::time::Instant;

async fn task(label: &'static str, ms: u64) -> &'static str {
    println!("{label}: start");
    sleep_ms(ms).await;
    println!("{label}: done after {ms} ms");
    label
}

fn main() {
    let start = Instant::now();
    let ((a, b), stats) = block_on_with_stats(join2(task("A", 300), task("B", 200)));
    println!("results = ({a}, {b})");
    println!("polls = {}, wakes = {}", stats.polls, stats.wakes);
    // Roughly max(300, 200) rather than 300 + 200.
    let ms = start.elapsed().as_millis();
    println!("elapsed ~ {} ms (concurrent)", (ms + 50) / 100 * 100);
}
```

```text
A: start
B: start
B: done after 200 ms
A: done after 300 ms
results = (A, B)
polls = 3, wakes = 2
elapsed ~ 300 ms (concurrent)
```

두 작업이 동시에 진행되어, 전체 시간은 합(500밀리초)이 아니라 최댓값(300밀리초)이 되었습니다. 스레드는 하나뿐인데도 동시성을 얻은 것입니다. 이것이 비동기 프로그래밍의 핵심입니다. **동시성(concurrency)은 여러 작업이 진행 중인 상태이고, 병렬성(parallelism)은 여러 작업이 같은 순간에 실행되는 상태입니다.** `join2`는 동시성을 주지만 병렬성은 주지 않습니다. 두 퓨처의 `poll`은 같은 스레드에서 번갈아 실행됩니다. 병렬성을 원한다면 32장에서처럼 여러 워커 스레드를 가진 실행기에 태스크를 `spawn`해야 합니다.

`Join2::poll`이 매번 **두 퓨처를 모두** poll한다는 점에 주목하십시오. "a가 끝날 때까지 a만 poll하고, 그다음 b를 poll한다"는 방식은 결국 순차 실행이 됩니다. 반대로 깨운 쪽만 골라 poll하려면 하위 퓨처마다 별도의 Waker를 만들어 누가 깨웠는지 추적해야 합니다. `futures` 크레이트의 `FuturesUnordered`가 그렇게 동작하며, 하위 퓨처가 수천 개일 때 큰 차이를 만듭니다.

> **더 깊이**: `join`의 짝인 `select`는 먼저 끝난 퓨처의 결과를 돌려주고 나머지 퓨처를 **해제**합니다. Rust에서 비동기 작업의 취소는 퓨처를 해제하는 것으로 이루어집니다. 퓨처는 다음 poll이 오지 않으면 그 자리에서 멈출 뿐이므로, 상태 기계가 `.await` 지점에서 해제되면 그 지점 이후의 코드는 실행되지 않습니다. 23장에서 다룬 "취소 안전성(cancellation safety)" 문제가 여기서 비롯됩니다. 연습 문제 3의 `timeout`이 이 구조를 직접 경험하게 해 줍니다.

## 28.9 흔한 실수와 컴파일러 메시지 읽기

처음 네 가지는 컴파일 오류이며, `code/ch28-future-waker-pin/src/mistakes.rs`의 문서 테스트로 실제 실패를 검증합니다. 나머지 두 가지는 컴파일은 되지만 잘못 동작하는 논리 오류로, 비동기 코드에서 훨씬 자주 마주치고 찾기도 어렵습니다.

### 실수 1: 고정하지 않고 poll 호출 (E0599)

```rust,compile_fail
use std::future::Future;
use std::task::{Context, Waker};

fn main() {
    let mut fut = async { 1 };
    let mut cx = Context::from_waker(Waker::noop());
    let _ = fut.poll(&mut cx);
}
```

```text
error[E0599]: no method named `poll` found for `async` block `{async block@src/main.rs:5:19: 5:24}` in the current scope
 --> src/main.rs:7:17
  |
7 |     let _ = fut.poll(&mut cx);
  |                 ^^^^ method not found in `{async block@src/main.rs:5:19: 5:24}`
  |
help: consider pinning the expression
  |
7 ~     let mut pinned = std::pin::pin!(fut);
8 ~     let _ = pinned.as_mut().poll(&mut cx);
  |
```

`poll`의 수신자는 `self`나 `&mut self`가 아니라 `Pin<&mut Self>`이므로, 고정되지 않은 퓨처에서는 메서드 자체가 보이지 않습니다. "메서드를 찾을 수 없다"는 메시지가 처음에는 당황스럽지만, 컴파일러의 `help`가 정확한 해결책을 제시합니다. 퓨처가 `Unpin`이라면 `Pin::new(&mut fut).poll(cx)`도 가능하지만, `async` 블록은 `!Unpin`이므로 `pin!`이나 `Box::pin`이 필요합니다.

### 실수 2: `!Unpin` 필드를 가진 퓨처에서 get_mut (E0277)

```rust,compile_fail
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};

struct Wrapper<F> { inner: F }

impl<F: Future> Future for Wrapper<F> {
    type Output = F::Output;
    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<F::Output> {
        let this = self.get_mut();
        unsafe { Pin::new_unchecked(&mut this.inner) }.poll(cx)
    }
}
```

```text
error[E0277]: `F` cannot be unpinned
  --> src/lib.rs:10:25
   |
10 |         let this = self.get_mut();
   |                         ^^^^^^^ within `Wrapper<F>`, the trait `Unpin` is not implemented for `F`
   |
   = note: consider using the `pin!` macro
           consider using `Box::pin` if you need to access the pinned value outside of the current scope
note: required because it appears within the type `Wrapper<F>`
  --> src/lib.rs:5:8
   |
 5 | struct Wrapper<F> { inner: F }
   |        ^^^^^^^
help: consider further restricting type parameter `F` with trait `Unpin`
   |
 7 | impl<F: Future + std::marker::Unpin> Future for Wrapper<F> {
   |                ++++++++++++++++++++
```

`note: required because it appears within the type` 줄이 자동 트레이트 규칙을 보여 줍니다. `F`가 `Unpin`이 아닐 수 있으니 `Wrapper<F>`도 `Unpin`이 아닐 수 있고, 그래서 `get_mut`을 쓸 수 없습니다.

컴파일러는 `F: Unpin` 바운드를 추가하라고 제안합니다. 이렇게 하면 컴파일은 되지만, `async` 블록처럼 가장 흔한 `!Unpin` 퓨처를 감쌀 수 없게 되어 쓸모가 크게 줄어듭니다. 올바른 해결책은 `get_unchecked_mut`과 구조적 핀 고정 조건을 지키는 핀 투영(28.7, 28.8절) 또는 `pin-project-lite`입니다. 컴파일러의 제안이 항상 최선의 설계는 아니라는 4장의 교훈이 여기서도 적용됩니다.

### 실수 3: 고정된 `!Unpin` 값을 바꿔치기 (E0596)

```rust,compile_fail
use std::marker::PhantomPinned;
use std::pin::Pin;

struct Pinned { _pin: PhantomPinned }

fn main() {
    let mut a: Pin<Box<Pinned>> = Box::pin(Pinned { _pin: PhantomPinned });
    let mut b: Pin<Box<Pinned>> = Box::pin(Pinned { _pin: PhantomPinned });
    std::mem::swap(&mut *a, &mut *b);
}
```

```text
error[E0596]: cannot borrow data in dereference of `Pin<Box<Pinned>>` as mutable
 --> src/main.rs:9:20
  |
9 |     std::mem::swap(&mut *a, &mut *b);
  |                    ^^^^^^^ cannot borrow as mutable
  |
  = help: trait `DerefMut` is required to modify through a dereference, but it is not implemented for `Pin<Box<Pinned>>`
```

`Pin`이 이동 금지를 구현하는 방식이 메시지에 그대로 드러납니다. `Pin<P>`는 `T: Unpin`일 때만 `DerefMut`를 구현하므로, `!Unpin` 값에 대해서는 `&mut T`를 얻을 수 없고 따라서 `swap`도 할 수 없습니다. 이것은 실수라기보다 `Pin`이 의도대로 동작하는 모습입니다. 반면 `std::mem::swap(&mut a, &mut b)`처럼 `Pin<Box<_>>` 자체를 바꾸는 것은 허용됩니다. 상자를 바꿀 뿐 내용물은 제자리에 있기 때문입니다.

### 실수 4: std::sync::MutexGuard를 .await 너머로 들고 있기

```rust,compile_fail
use std::sync::Mutex;

fn require_send<T: Send>(_: T) {}
async fn other() {}

fn main() {
    let m = Mutex::new(0);
    require_send(async {
        let guard = m.lock().unwrap();
        other().await;
        drop(guard);
    });
}
```

```text
error: future cannot be sent between threads safely
  --> src/main.rs:8:5
   |
 8 | /     require_send(async {
 9 | |         let guard = m.lock().unwrap();
10 | |         other().await;
11 | |         drop(guard);
12 | |     });
   | |______^ future created by async block is not `Send`
   |
   = help: within `{async block@src/main.rs:8:18: 8:23}`, the trait `Send` is not implemented for `std::sync::MutexGuard<'_, i32>`
note: future is not `Send` as this value is used across an await
  --> src/main.rs:10:17
   |
 9 |         let guard = m.lock().unwrap();
   |             ----- has type `std::sync::MutexGuard<'_, i32>` which is not `Send`
10 |         other().await;
   |                 ^^^^^ await occurs here, with `guard` maybe used later
```

`require_send`는 `tokio::spawn`처럼 퓨처가 `Send`이기를 요구하는 함수를 흉내 낸 것입니다. 28.6절에서 배운 내용으로 이 메시지를 해석할 수 있습니다. `guard`가 `.await`를 넘어 살아 있으므로 상태 기계의 **필드가 되고**, `MutexGuard`가 `Send`가 아니므로 퓨처 전체가 `Send`가 아니게 됩니다. `note: future is not Send as this value is used across an await`가 정확히 그 지점을 가리킵니다.

해결책은 둘 중 하나입니다. 잠금이 필요한 구간을 블록으로 감싸 `.await` 전에 가드가 해제되게 하거나, `.await` 너머로 잠금을 유지해야 한다면 `tokio::sync::Mutex` 같은 비동기 뮤텍스를 씁니다. 전자가 대부분의 경우 더 나은 선택입니다. 잠금을 쥔 채로 기다리는 것 자체가 경합을 키우기 때문입니다.

### 실수 5(논리 오류): Waker를 등록하지 않고 Pending 반환

```rust,ignore
impl Future for BrokenFlag {
    type Output = ();
    fn poll(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<()> {
        if self.flag.load(Ordering::Acquire) {
            Poll::Ready(())
        } else {
            Poll::Pending // nobody will ever wake this task
        }
    }
}
```

컴파일은 되지만, 이 퓨처를 기다리는 태스크는 플래그가 켜져도 **영원히 깨어나지 않습니다.** 이것이 잃어버린 깨우기(lost wakeup)입니다. 예제 28-1처럼 바쁜 대기 루프로 테스트하면 잘 동작하는 것처럼 보이기 때문에 발견하기 어렵습니다.

`Pending`을 돌려주는 모든 경로에는 "누가, 언제 이 Waker를 호출하는가?"에 대한 답이 있어야 합니다. 답은 셋 중 하나입니다. 하위 퓨처가 `Pending`을 돌려주었다면 그 퓨처가 Waker를 등록했을 것이므로 그대로 전파합니다. 직접 이벤트를 기다린다면 `cx.waker().clone()`을 이벤트 원천에 등록합니다(28.5절). 단지 차례를 양보하려는 것이라면 `cx.waker().wake_by_ref()`를 호출합니다(연습 문제 1).

또 하나 흔한 변형은 Waker를 등록하는 것과 상태를 확인하는 것 사이의 **경쟁**입니다. "상태 확인 → (이 사이에 이벤트 발생) → Waker 등록 → Pending"의 순서가 되면 이벤트를 놓칩니다. 28.5절의 타이머는 상태 확인과 Waker 교체를 같은 잠금 안에서 수행하여 이 경쟁을 막습니다.

### 실수 6(논리 오류): poll 안에서 블로킹

```rust,ignore
async fn handler() {
    std::thread::sleep(std::time::Duration::from_secs(1)); // blocks the executor thread
    // std::fs::read(...), heavy CPU loops and blocking locks have the same effect
}
```

`thread::sleep`은 실행기 스레드 자체를 1초 동안 재웁니다. 그동안 같은 스레드의 다른 모든 태스크가 멈춥니다. 우리의 `join2`로 이 함수를 다른 퓨처와 함께 실행하면, 동시성이 사라지고 모든 것이 순차 실행처럼 보일 것입니다.

비동기 코드 안에서는 비동기 버전의 API(`TimerFuture`, `tokio::time::sleep`, `tokio::fs`)를 쓰고, 피할 수 없는 블로킹 작업이나 무거운 계산은 `tokio::task::spawn_blocking`처럼 별도 스레드 풀로 보내야 합니다. 경험적 규칙으로, `.await` 사이의 코드는 수십에서 수백 마이크로초 안에 끝나는 것이 좋습니다.

## 28.10 설계 관점: 실제 런타임과의 거리

이 장에서 만든 부품은 수백 줄에 불과하지만 Rust 비동기 생태계의 뼈대를 모두 갖추고 있습니다. Tokio 같은 실제 런타임과의 차이를 정리하면, 32장에서 무엇을 더 만들어야 하는지가 보입니다.

| 구성 요소 | 이 장의 구현 | 실제 런타임 |
|---|---|---|
| 실행 단위 | 퓨처 하나(`block_on`) | 수많은 태스크를 `spawn`으로 생성, `JoinHandle`로 결과 수신 |
| 스케줄링 | poll → park 반복 | 실행 큐, 다중 워커 스레드, 작업 훔치기(work stealing) |
| Waker | 스레드를 `unpark` | 태스크를 실행 큐에 다시 넣음 |
| 이벤트 원천 | 타이머마다 스레드 하나 | 리액터 하나가 epoll/kqueue/IOCP로 모든 I/O와 타이머 관리 |
| 조합기 | `join2`(매번 둘 다 poll) | 하위 퓨처별 Waker로 깨운 것만 poll |
| 핀 투영 | 손으로 쓴 `unsafe` | `pin-project-lite` 매크로 |

설계 관점에서 기억할 원칙을 세 가지로 정리합니다.

**인터페이스와 구현을 분리한 설계를 이해한다.** Rust는 `Future`와 `Waker`라는 최소한의 인터페이스만 표준화하고 런타임은 생태계에 맡겼습니다. 그 덕분에 같은 `async fn`이 서버(Tokio), 임베디드(embassy), 브라우저(wasm-bindgen-futures)에서 모두 동작합니다. 라이브러리를 작성한다면 특정 런타임에 묶이지 않도록, 가능하면 `Future`와 표준 트레이트만으로 API를 설계하십시오.

**`unsafe`는 작게, 근거는 크게.** 이 장의 `unsafe` 블록은 모두 몇 줄에 불과하지만, 각각에 어떤 불변 조건에 기대는지 `SAFETY` 주석으로 적었습니다. 핀 투영처럼 조건이 미묘한 코드는 검증된 크레이트를 쓰는 것이 최선이고, 직접 써야 한다면 27장에서 배운 Miri로 반드시 검증하십시오. 이 장의 워크스페이스는 `cargo +nightly miri test`로 검사할 수 있습니다.

**퓨처의 계약은 문서와 테스트로 지킨다.** 잃어버린 깨우기와 블로킹은 타입 시스템이 잡아 주지 않습니다. 직접 퓨처를 구현할 때는 이 장의 `block_on_with_stats`처럼 poll과 wake 횟수를 관찰할 수 있는 테스트 실행기를 만들어, "Pending 뒤에 반드시 깨우기가 온다"는 성질을 테스트하십시오.

## 요약

- `Future`는 `poll` 메서드 하나를 가진 트레이트다. `poll`은 `Ready(값)` 또는 `Pending`을 돌려주며, 퓨처는 처음 poll될 때까지 아무 일도 하지 않는다(게으름).
- `Pending`을 돌려주는 퓨처는 진행 가능해졌을 때 `Waker`가 호출되도록 보장해야 한다. 이를 어기면 잃어버린 깨우기로 태스크가 영원히 멈춘다.
- `Waker`는 `RawWaker`와 수동 가상 함수 테이블로 구현되며, 할당자가 있으면 `Wake` 트레이트와 `Arc`로 안전하게 만들 수 있다.
- `block_on`은 poll과 `thread::park`를 반복하는 가장 단순한 실행기다. park/unpark의 토큰 의미론이 깨우기 경쟁을 막아 준다.
- `async fn`은 `.await` 지점마다 상태를 가지는 열거형 상태 기계로 컴파일된다. `.await`를 넘어 살아남는 변수가 필드가 되며, 지역 변수를 빌린 채로 `.await`하면 자기 참조가 생긴다.
- `Pin<P>`는 가리키는 값이 옮겨지지 않고, 해제되기 전에 메모리가 재사용되지 않음을 보장한다. `T: Unpin`이면 고정은 아무 의미가 없으며, `async` 상태 기계와 `PhantomPinned`를 가진 타입만 `!Unpin`이다.
- 필드를 구조적으로 고정하려면 네 가지 조건(자동 `Unpin` 규칙, `Drop`에서 이동 금지, 해제 보장, 이동시키는 API 금지)을 지켜야 한다. 실무에서는 `pin-project-lite`를 쓴다.
- `join`은 한 태스크 안에서 여러 퓨처를 번갈아 poll해 동시성을 얻는다. 동시성은 병렬성과 다르며, 비동기 작업의 취소는 퓨처를 해제하는 것으로 이루어진다.

## 퀴즈

**문제 1.** 다음 프로그램은 무엇을 출력할까요? (`block_on`은 이 장에서 만든 함수입니다.)

```rust,ignore
async fn greet() -> &'static str {
    println!("greeting");
    "hello"
}

fn main() {
    let f = greet();
    println!("created");
    let s = block_on(f);
    println!("{s}");
}
```

<details>
<summary>정답 보기</summary>

```text
created
greeting
hello
```

`greet()`를 호출하면 상태 기계의 `Start` 상태 값이 만들어질 뿐 본문은 실행되지 않습니다. 본문은 `block_on`이 처음 poll할 때 실행됩니다. JavaScript의 `Promise`라면 `greeting`이 먼저 출력되었을 것입니다.

</details>

**문제 2.** 다음 퓨처를 이 장의 `block_on`으로 실행하면 어떻게 될까요?

```rust,ignore
struct Never;

impl Future for Never {
    type Output = ();
    fn poll(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<()> {
        Poll::Pending
    }
}
```

1. 바쁜 대기 루프로 CPU를 100% 사용하며 계속 poll한다.
2. 첫 poll 뒤 `park()`에서 영원히 잠든다(가짜 깨우기가 없다면).
3. 컴파일 오류가 난다.
4. 패닉한다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 아무도 Waker를 호출하지 않으므로 `unpark`가 일어나지 않고, 스레드는 `park()`에서 잠든 채로 남습니다. 드물게 가짜 깨우기로 `park()`가 반환되더라도 다시 `Pending`을 받고 잠들 뿐입니다. CPU를 소비하지 않는다는 점이 바쁜 대기와의 차이이며, 동시에 잃어버린 깨우기 버그를 찾기 어렵게 만드는 이유이기도 합니다.

</details>

**문제 3.** 다음 중 `Unpin`이 **아닌** 타입은 무엇일까요?

1. `Box<dyn Future<Output = ()>>`
2. `Pin<Box<dyn Future<Output = ()>>>`
3. `async { 1 }`이 만드는 퓨처 타입
4. 이 장의 `TimerFuture`

<details>
<summary>정답 보기</summary>

**3번**입니다. 컴파일러가 만든 `async` 상태 기계는 자기 참조를 가질 수 있으므로 `!Unpin`입니다(실제로 자기 참조가 있든 없든 마찬가지입니다). 1번과 2번은 `Box`가 `Unpin`이므로 `Unpin`입니다. 상자 안의 값이 아니라 상자를 옮기는 것이기 때문입니다. 그래서 `!Unpin` 퓨처를 `Unpin`이 필요한 곳에 쓰고 싶을 때 `Box::pin`으로 감싸는 것이 흔한 해결책입니다. 4번은 필드가 `Duration`과 `Option<Arc<_>>`뿐이므로 `Unpin`입니다.

</details>

**문제 4.** 다음 코드는 컴파일될까요?

```rust,ignore
use std::pin::Pin;

fn main() {
    let mut a = Box::pin(String::from("a"));
    let mut b = Box::pin(String::from("b"));
    std::mem::swap(&mut *a, &mut *b);
    println!("{a} {b}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `b a`입니다. `String`은 `Unpin`이므로 `Pin<Box<String>>`은 `DerefMut`를 구현하고, 내용물을 자유롭게 바꿀 수 있습니다. 28.9절 실수 3과의 차이는 `PhantomPinned`의 유무뿐입니다. `Unpin` 타입에게 `Pin`은 아무 제약도 걸지 않습니다.

</details>

**문제 5.** 다음 두 코드의 실행 시간은 대략 각각 얼마일까요? (`sleep_ms`는 이 장의 타이머입니다.)

```rust,ignore
// (가)
block_on(async {
    sleep_ms(100).await;
    sleep_ms(100).await;
});

// (나)
block_on(join2(sleep_ms(100), sleep_ms(100)));
```

<details>
<summary>정답 보기</summary>

**(가)는 약 200밀리초, (나)는 약 100밀리초**입니다. 연속된 `.await`는 앞의 퓨처가 끝나야 다음 퓨처를 만들고 poll하므로 순차 실행입니다. `join2`는 두 퓨처를 모두 poll해 두 타이머가 동시에 흐르게 합니다. 두 경우 모두 스레드는 하나입니다.

</details>

**문제 6.** 이 장의 `TimerFuture`는 처음 poll될 때 타이머 스레드를 시작합니다. 만약 `TimerFuture::new`에서 바로 스레드를 시작하도록 바꾸면 어떤 문제가 생길까요?

1. Waker가 아직 없어서 컴파일 오류가 난다.
2. 퓨처를 만든 시점부터 시간이 흘러, 나중에 `.await`할 때 기대보다 일찍 완료될 수 있다.
3. 타이머가 영원히 완료되지 않는다.
4. 아무 차이가 없다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 예를 들어 `let t = sleep_ms(100);`으로 만들어 두고 다른 일을 150밀리초 한 뒤 `t.await`하면 즉시 완료됩니다. "퓨처는 poll될 때까지 아무 일도 하지 않는다"는 관례를 어기면 이런 놀라운 동작이 생깁니다. 3번은 일어나지 않습니다. 타이머 스레드가 완료 시점에 Waker가 없으면 `completed`만 기록해 두고, 첫 poll이 그것을 보고 `Ready`를 돌려줄 것입니다. (다만 그러려면 첫 poll 경로도 `completed`를 확인하도록 코드를 고쳐야 합니다.)

</details>

**문제 7.** 구조적으로 고정한 필드 `inner: F`를 가진 퓨처 `Wrapper<F>`에 다음 메서드를 추가하려 합니다. 무엇이 문제일까요?

```rust,ignore
impl<F> Wrapper<F> {
    pub fn into_inner(self: Pin<&mut Self>) -> F
    where
        F: Default,
    {
        let this = unsafe { self.get_unchecked_mut() };
        std::mem::take(&mut this.inner)
    }
}
```

<details>
<summary>정답 보기</summary>

구조적 고정 조건 4 "고정된 상태에서 그 필드를 옮기는 안전한 API를 제공하지 않는다"를 어깁니다. `mem::take`는 고정된 `inner`를 바깥으로 **옮깁니다**. 이 메서드는 안전한 함수(`pub fn`)이므로, 사용자는 `unsafe` 없이 고정된 퓨처를 옮길 수 있게 되고, 그 퓨처가 자기 참조를 가지고 있었다면 UB가 일어납니다. 함수 본문 안의 `unsafe` 블록이 "내가 책임지겠다"는 약속인데, 그 약속을 지키지 못하는 코드입니다. `join2`의 `take_output`이 `Done` 상태, 즉 고정된 퓨처가 없는 상태인지 먼저 확인하는 이유가 바로 이것입니다.

</details>

**문제 8.** `block_on`에서 `poll`이 `Pending`을 돌려준 직후, `thread::park()`를 호출하기 전에 타이머 스레드가 `unpark()`를 호출했습니다. 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**깨우기를 잃지 않습니다.** `unpark()`는 스레드에 토큰을 남겨 두고, 이어서 호출된 `park()`는 토큰을 소비하며 즉시 반환합니다. 실행기는 다시 poll하고 `Ready`를 받습니다. 만약 park/unpark 대신 "깨우기 신호가 오면 그 순간 잠든 스레드만 깨우는" 단순한 조건 변수 사용법을 썼다면, 이 경쟁에서 깨우기를 잃고 영원히 잠들 수 있습니다. `Condvar`를 쓸 때 반드시 플래그와 함께 쓰는 이유도 같습니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch28-future-waker-pin/src/solutions.rs`에 있습니다. `cargo test -p ch28-future-waker-pin`으로 검증하십시오.

### 연습 문제 1: yield_now

긴 계산을 하는 비동기 함수가 중간중간 실행기에게 차례를 양보할 수 있도록, 처음 poll될 때는 `Pending`을, 두 번째 poll될 때는 `Ready(())`를 돌려주는 퓨처 `YieldNow`와 생성 함수 `yield_now()`를 작성하십시오. `block_on_with_stats`로 실행했을 때 poll 횟수가 2, 깨우기 횟수가 1이어야 합니다.

**힌트**: 28.9절의 실수 5를 다시 읽어 보십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct YieldNow {
    yielded: bool,
}

pub fn yield_now() -> YieldNow {
    YieldNow { yielded: false }
}

impl Future for YieldNow {
    type Output = ();

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        if self.yielded {
            Poll::Ready(())
        } else {
            self.yielded = true;
            cx.waker().wake_by_ref();
            Poll::Pending
        }
    }
}
```

`mut self: Pin<&mut Self>`로 받은 뒤 `self.yielded = true`처럼 필드를 바로 수정할 수 있는 것은 `YieldNow`가 `Unpin`이어서 `Pin`이 `DerefMut`를 구현하기 때문입니다.

`wake_by_ref()` 호출이 없으면 `block_on`은 첫 `Pending` 뒤 영원히 잠듭니다. 이 호출은 "나는 지금 당장 다시 진행할 수 있지만 다른 태스크에게 먼저 기회를 주겠다"는 뜻입니다. 단일 퓨처만 실행하는 `block_on`에서는 의미가 없지만, 32장의 다중 태스크 실행기에서는 이 퓨처가 실행 큐의 맨 뒤로 가서 다른 태스크가 먼저 실행됩니다. Tokio의 `tokio::task::yield_now()`가 같은 역할을 합니다.

</details>

### 연습 문제 2: unsafe 없는 poll_fn

클로저를 퓨처로 감싸는 `poll_fn`을 작성하십시오. 클로저는 `FnMut(&mut Context<'_>) -> Poll<T>` 타입이며, 퓨처가 poll될 때마다 클로저를 호출해 그 결과를 돌려줍니다. 표준 라이브러리의 `std::future::poll_fn`(Rust 1.64)과 같은 기능입니다.

**조건**: `unsafe`를 쓰지 마십시오. 그리고 클로저 타입 `F`에 `Unpin` 바운드를 요구하지 마십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct PollFn<F> {
    f: F,
}

impl<F> Unpin for PollFn<F> {}

pub fn poll_fn<T, F>(f: F) -> PollFn<F>
where
    F: FnMut(&mut Context<'_>) -> Poll<T>,
{
    PollFn { f }
}

impl<T, F> Future for PollFn<F>
where
    F: FnMut(&mut Context<'_>) -> Poll<T>,
{
    type Output = T;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<T> {
        (self.get_mut().f)(cx)
    }
}
```

핵심은 `impl<F> Unpin for PollFn<F> {}` 한 줄입니다. 클로저를 호출하는 데는 `&mut F`만 있으면 되고 `Pin<&mut F>`가 필요하지 않으므로, `f` 필드를 **구조적으로 고정하지 않기로** 결정할 수 있습니다. 구조적으로 고정되지 않은 필드는 바깥이 고정되어도 옮겨도 되므로, `F`가 무엇이든 `PollFn<F>`를 무조건 `Unpin`으로 선언하는 것이 건전합니다. 이 선언이 `Unpin` 바운드가 필요한 안전한 `get_mut`을 쓸 수 있게 해 줍니다.

`impl Unpin`은 `unsafe impl`이 아니라는 점에 주목하십시오. `Unpin`을 잘못 구현해도 그것만으로는 UB가 생기지 않습니다. UB는 "이 필드는 구조적으로 고정되었다"고 가정하고 `Pin::new_unchecked`를 쓰는 `unsafe` 코드가 있을 때만 생기며, 그 경우 책임은 `unsafe` 코드 쪽에 있습니다. 그래서 `Unpin`을 직접 구현하는 것과 구조적 핀 투영은 **함께 쓸 수 없는** 선택입니다.

정답 파일의 `poll_fn_can_wrap_a_non_unpin_closure_state` 테스트는 `!Unpin`인 `async` 블록을 `Box::pin`으로 클로저에 담아도 잘 동작함을 확인합니다.

</details>

### 연습 문제 3 (도전): timeout

퓨처와 제한 시간을 받아, 퓨처가 제한 시간 안에 끝나면 `Ok(결과)`를, 그렇지 않으면 `Err(Elapsed)`를 돌려주는 `timeout` 조합기를 작성하십시오. 이 장의 `TimerFuture`를 쓰십시오. 내부 퓨처는 `!Unpin`일 수 있어야 합니다. 퓨처와 타이머가 동시에 준비되면 퓨처의 결과를 우선합니다.

```rust,ignore
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Elapsed;

pub fn timeout<F: Future>(duration: Duration, inner: F) -> Timeout<F> {
    todo!()
}
```

그리고 생각해 보십시오. 시간이 초과되었을 때 내부 퓨처는 어떻게 될까요?

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct Timeout<F> {
    inner: F,
    timer: TimerFuture,
}

pub fn timeout<F: Future>(duration: Duration, inner: F) -> Timeout<F> {
    Timeout { inner, timer: TimerFuture::new(duration) }
}

impl<F: Future> Future for Timeout<F> {
    type Output = Result<F::Output, Elapsed>;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        // SAFETY: `inner` is structurally pinned and never moved out of `self`;
        // `Timeout` has no Drop impl and relies on the auto `Unpin` rule.
        let this = unsafe { self.get_unchecked_mut() };
        let inner = unsafe { Pin::new_unchecked(&mut this.inner) };

        if let Poll::Ready(output) = inner.poll(cx) {
            return Poll::Ready(Ok(output));
        }
        match Pin::new(&mut this.timer).poll(cx) {
            Poll::Ready(()) => Poll::Ready(Err(Elapsed)),
            Poll::Pending => Poll::Pending,
        }
    }
}
```

`inner`는 `!Unpin`일 수 있으므로 구조적으로 고정하고, `timer`는 `Unpin`이므로 고정하지 않고 안전한 `Pin::new`로 다룹니다. 한 구조체 안에서 필드마다 다른 선택을 하는 전형적인 예입니다. 내부 퓨처를 먼저 poll하는 순서가 "동시에 준비되면 결과 우선"이라는 요구 사항을 구현합니다.

두 하위 퓨처가 모두 `Pending`이면 둘 다 같은 Waker를 등록했으므로, 어느 쪽이 먼저 준비되든 태스크가 깨어나 다시 두 퓨처를 poll합니다.

**시간이 초과되면** `Timeout`은 `Err(Elapsed)`를 돌려주고, `Timeout`이 해제될 때 내부 퓨처도 해제됩니다. 내부 퓨처는 마지막으로 멈춘 `.await` 지점에서 그대로 사라지며, 그 뒤의 코드는 실행되지 않습니다. 이것이 Rust 비동기의 취소 방식입니다. 따라서 내부 퓨처가 "데이터를 절반만 쓴 상태"처럼 중간 상태를 남길 수 있는 작업이라면, `timeout`으로 감쌀 때 그 중간 상태를 어떻게 처리할지 설계해야 합니다. 23장에서 다룬 취소 안전성 문제입니다.

참고로, 이 구현의 타이머는 `Timeout`이 처음 poll될 때 시작되며, 시간이 초과되기 전에 `Timeout`이 해제되어도 타이머 스레드는 남은 시간 동안 잠들어 있다가 종료됩니다. 실제 런타임의 타이머는 해제될 때 리액터에서 등록을 취소합니다.

</details>

### 연습 문제 4 (도전, 정답 없음): RawWaker로 Waker 만들기

`Wake` 트레이트를 쓰지 않고 `RawWaker`와 `RawWakerVTable`로 `block_on`용 Waker를 다시 구현하십시오. 데이터 포인터에는 `Arc<Thread>`를 `Arc::into_raw`로 바꾼 값을 넣고, 가상 함수 테이블의 네 함수(clone, wake, wake_by_ref, drop)에서 참조 카운트를 올바르게 관리해야 합니다. 완성한 뒤 Miri(`cargo +nightly miri test`)로 메모리 누수와 UB가 없는지 확인하십시오.

이 문제는 27장(unsafe)의 내용을 종합하는 과제로, 정답 대신 부록 A에서 `no_std` 환경의 Waker를 만들며 같은 기법을 자세히 다룹니다.

## 더 읽을거리

- 표준 라이브러리 `std::pin` 모듈 문서: 고정 보장과 구조적 핀 고정 조건의 공식 설명입니다. 이 장의 28.7절은 이 문서의 내용을 따랐습니다.
- 『Asynchronous Programming in Rust』(async book): 실행기와 Waker의 구조를 다른 예제로 설명합니다.
- `pin-project-lite` 크레이트 문서: 핀 투영을 안전하게 생성하는 매크로입니다. 이 장의 `join2`를 이 매크로로 다시 써 보면 좋은 복습이 됩니다.
- Tokio 소스 코드의 `runtime/task` 모듈: 실제 태스크와 Waker의 구현입니다. 32장을 읽기 전후에 둘러보기를 권합니다.

다음 장에서는 컴파일 시간으로 시선을 옮겨, Rust 코드를 생성하는 Rust 코드인 절차적 매크로를 다룹니다.
