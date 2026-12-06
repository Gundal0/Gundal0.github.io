---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch32-project-mini-runtime/","dg-note-properties":{}}
---


# 32장 프로젝트: 미니 async 런타임

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - async 런타임을 실행기, 실행 큐, 리액터, 타이머라는 부품으로 나누어 설명할 수 있다.
> - `epoll`과 `eventfd`를 안전한 Rust 타입으로 감쌀 수 있다.
> - 엣지 트리거 방식의 준비 알림을 Waker와 연결하고, 준비 상태를 지우는 경쟁 조건을 tick으로 막을 수 있다.
> - `Wake` 트레이트로 태스크를 실행 큐에 다시 넣는 Waker를 만들고, `spawn`과 `JoinHandle`을 구현할 수 있다.
> - 스레드 없이 정렬된 타이머 목록과 `epoll_wait`의 시간 제한으로 `sleep`을 구현할 수 있다.
> - 논블로킹 소켓으로 비동기 `accept`, `connect`, `read`, `write`를 만들 수 있다.
> - 직접 만든 런타임과 Tokio의 차이를 설명하고, 런타임 선택과 사용에서 주의할 점을 안다.

28장에서 `Future`, `Waker`, `Pin`을 직접 구현하고 퓨처 하나를 구동하는 `block_on`을 만들었습니다. 그 장의 마지막 표는 실제 런타임과의 거리를 정리했습니다. 태스크가 하나뿐이고, Waker는 스레드를 깨우기만 하고, 타이머마다 스레드를 하나씩 만들었습니다. 이 장에서는 그 거리를 좁힙니다. 23장과 26장에서 Tokio로 했던 일, 즉 태스크 수백 개가 소켓 수백 개를 다루는 서버를 **스레드 하나와 직접 만든 런타임**으로 돌리는 것이 목표입니다.

이 장은 5부의 모든 내용을 모읍니다. 27장의 `unsafe`와 SAFETY 주석, 28장의 퓨처와 Waker, 30장의 FFI(여기서는 리눅스 시스템 호출), 31장의 원자적 연산과 메모리 순서가 모두 쓰입니다. 결과물은 약 600줄이고 의존성은 시스템 호출 선언을 위한 `libc` 하나뿐입니다.

예제 코드 `code/ch32-mini-runtime`은 **리눅스 전용**입니다. `epoll`이 리눅스 API이기 때문이며, 다른 운영체제에서는 크레이트가 비어 있는 상태로 빌드됩니다. macOS나 Windows 사용자는 WSL2, 컨테이너, 가상 머신에서 실행하십시오. 측정값은 31장과 같은 2개의 하드웨어 스레드를 가진 x86_64 리눅스 가상 머신에서 얻었습니다.

## 32.1 설계: 태스크, 큐, 리액터

런타임은 네 부품으로 이루어집니다.

```text
          spawn(future)
               │
               ▼
        ┌─────────────┐  pop   ┌───────────────┐   Pending   ┌────────────────────────┐
        │  실행 큐     │──────►│  실행기: poll  │───────────►│ Waker를 저장            │
        │ (VecDeque)  │        └───────────────┘             │  - 소켓: ScheduledIo    │
        └─────────────┘                                      │  - 타이머: BTreeMap     │
               ▲                                             └───────────┬────────────┘
               │ wake: 큐에 다시 넣음                                     │
               │                                  ┌──────────────────────▼───────┐
               └──────────────────────────────────│ 리액터: epoll_wait(시간 제한) │
                                                  └──────────────────────────────┘
```

- **태스크**: `spawn`으로 만든 퓨처 하나와 그 상태. 힙에 고정되어(`Pin<Box<dyn Future>>`) 실행 큐와 Waker들이 `Arc`로 가리킵니다.
- **실행 큐**: poll할 준비가 된 태스크들의 줄입니다.
- **실행기**: 큐에서 태스크를 꺼내 poll합니다. 큐가 비면 리액터에서 잠듭니다.
- **리액터**: `epoll` 하나로 모든 소켓을 감시하고, 정렬된 목록으로 모든 타이머를 관리합니다. 소켓이 준비되거나 타이머가 만료되면 저장된 Waker를 부르고, Waker는 태스크를 다시 큐에 넣습니다.

핵심은 28장의 `block_on`과 **잠드는 방법**이 다르다는 것입니다. 28장은 `thread::park`로 잠들고 타이머 스레드가 `unpark`로 깨웠습니다. 여기서는 `epoll_wait`에서 잠들며, 소켓 이벤트, 타이머 마감(시간 제한), 그리고 다른 스레드의 깨우기(`eventfd`)가 모두 같은 `epoll_wait`를 깨웁니다. 기다릴 것이 아무리 많아도 잠드는 곳은 한 군데입니다.

크레이트 구성은 다음과 같습니다.

| 모듈 | 역할 | `unsafe` |
|---|---|---|
| `sys` | `epoll`, `eventfd` 시스템 호출의 안전한 래퍼 | 있음 |
| `reactor` | 소켓 등록, 준비 상태와 Waker, 타이머 목록 | 없음 |
| `runtime` | 태스크, 실행 큐, `block_on`, `spawn`, `JoinHandle` | 없음 |
| `time` | `sleep` 퓨처 | 없음 |
| `net` | `TcpListener`, `TcpStream` | `connect`의 시스템 호출만 |

30장의 원칙대로 `unsafe`를 가장 아래 계층에 모았습니다. 위의 세 모듈은 안전한 Rust만으로 작성되어 있으므로, 메모리 안전성을 검토할 범위가 `sys`와 `net`의 몇십 줄로 줄어듭니다. 이 런타임은 `block_on`을 호출한 **스레드 하나**에서 모든 태스크를 실행합니다. 그래도 Waker는 어느 스레드에서나 부를 수 있어야 합니다(`Waker`는 `Send + Sync`이므로). 이 요구가 설계의 여러 곳에 영향을 줍니다.

## 32.2 운영체제 계층: epoll과 eventfd

**`epoll`** 은 리눅스의 I/O 이벤트 알림 기능입니다. 감시할 파일 디스크립터(fd)를 `epoll_ctl`로 등록해 두고 `epoll_wait`를 부르면, 등록된 fd 중 준비된 것이 생기거나 시간 제한이 지날 때까지 잠들었다가 준비된 fd 목록을 돌려줍니다. fd가 만 개여도 비용은 준비된 fd의 수에 비례합니다. macOS와 BSD의 `kqueue`, Windows의 IOCP가 같은 역할을 하며, Tokio가 쓰는 `mio` 크레이트는 이 셋을 하나의 API로 감쌉니다.

**`eventfd`** 는 커널이 관리하는 64비트 카운터입니다. 값을 쓰면 카운터가 올라가고 fd가 읽기 가능해지므로, 이것을 `epoll`에 등록해 두면 **다른 스레드가 `epoll_wait`에서 잠든 런타임을 깨울 수 있습니다**.

**목록 32-1** epoll과 eventfd 래퍼 (`code/ch32-mini-runtime/src/sys.rs`)

```rust,ignore
//! 운영체제 계층: epoll과 eventfd를 감싼 얇은 안전 래퍼. 이 크레이트의 `unsafe`는 대부분 여기 있다.

use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::time::Duration;

/// Turns the C convention "-1 and errno" into `io::Result`.
pub(crate) fn cvt(ret: libc::c_int) -> io::Result<libc::c_int> {
    if ret < 0 { Err(io::Error::last_os_error()) } else { Ok(ret) }
}

/// 준비된 파일 디스크립터 하나에 대한 알림.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Event {
    pub token: u64,
    pub readable: bool,
    pub writable: bool,
}

/// epoll 인스턴스. epoll_ctl과 epoll_wait는 여러 스레드에서 동시에 호출해도 되므로 `&self`를 받는다.
pub(crate) struct Epoll {
    fd: OwnedFd,
}

impl Epoll {
    pub fn new() -> io::Result<Epoll> {
        // SAFETY: epoll_create1 has no pointer arguments; on success it returns a new fd we own.
        let fd = cvt(unsafe { libc::epoll_create1(libc::EPOLL_CLOEXEC) })?;
        // SAFETY: `fd` is a freshly created descriptor that nothing else owns.
        let fd = unsafe { OwnedFd::from_raw_fd(fd) };
        Ok(Epoll { fd })
    }

    /// `fd`의 읽기·쓰기 준비를 엣지 트리거 방식으로 감시한다. 알림에는 `token`이 담겨 온다.
    pub fn add(&self, fd: RawFd, token: u64) -> io::Result<()> {
        self.add_with(fd, token, libc::EPOLLIN | libc::EPOLLOUT | libc::EPOLLRDHUP | libc::EPOLLET)
    }

    /// 읽기 준비만 감시한다(항상 쓰기 가능한 eventfd용).
    pub fn add_readable(&self, fd: RawFd, token: u64) -> io::Result<()> {
        self.add_with(fd, token, libc::EPOLLIN | libc::EPOLLET)
    }

    fn add_with(&self, fd: RawFd, token: u64, events: libc::c_int) -> io::Result<()> {
        let mut event = libc::epoll_event { events: events as u32, u64: token };
        // SAFETY: `event` is a valid epoll_event for the duration of the call; the kernel copies it.
        cvt(unsafe { libc::epoll_ctl(self.fd.as_raw_fd(), libc::EPOLL_CTL_ADD, fd, &mut event) })?;
        Ok(())
    }

    pub fn delete(&self, fd: RawFd) -> io::Result<()> {
        // SAFETY: a null event pointer is allowed for EPOLL_CTL_DEL (since Linux 2.6.9).
        cvt(unsafe { libc::epoll_ctl(self.fd.as_raw_fd(), libc::EPOLL_CTL_DEL, fd, std::ptr::null_mut()) })?;
        Ok(())
    }

    /// 준비된 fd가 생기거나 `timeout`이 지날 때까지 잠든다. `None`이면 무한히 기다린다.
    /// `buffer`는 커널이 이벤트를 써 넣을 작업 공간이다(용량만큼 받는다).
    pub fn wait(&self, buffer: &mut Vec<libc::epoll_event>, timeout: Option<Duration>, out: &mut Vec<Event>) -> io::Result<()> {
        // Round up: a 0.4 ms timeout must not become 0 ms, or we would spin until the deadline.
        let ms = match timeout {
            None => -1,
            Some(d) => d.as_nanos().div_ceil(1_000_000).min(i32::MAX as u128) as i32,
        };
        buffer.clear();
        let capacity = buffer.capacity().min(i32::MAX as usize) as libc::c_int;
        let n = loop {
            // SAFETY: the kernel writes at most `capacity` events into the buffer's spare capacity.
            let r = unsafe { libc::epoll_wait(self.fd.as_raw_fd(), buffer.as_mut_ptr(), capacity, ms) };
            match cvt(r) {
                Ok(n) => break n as usize,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue, // a signal; retry
                Err(e) => return Err(e),
            }
        };
        // SAFETY: epoll_wait initialized the first `n` elements.
        unsafe { buffer.set_len(n) };
        for e in buffer.drain(..) {
            // epoll_event is #[repr(packed)] on x86_64: copy fields out, never take references to them.
            let (bits, token) = (e.events as libc::c_int, e.u64);
            // Errors and hang-ups wake both directions: the next read or write reports what happened.
            let broken = bits & (libc::EPOLLERR | libc::EPOLLHUP) != 0;
            out.push(Event {
                token,
                readable: broken || bits & (libc::EPOLLIN | libc::EPOLLRDHUP) != 0,
                writable: broken || bits & libc::EPOLLOUT != 0,
            });
        }
        Ok(())
    }
}

/// 다른 스레드가 epoll_wait에서 잠든 리액터를 깨우는 데 쓰는 커널 카운터.
pub(crate) struct EventFd {
    file: File,
}

impl EventFd {
    pub fn new() -> io::Result<EventFd> {
        // SAFETY: no pointer arguments; on success returns a new fd we own.
        let fd = cvt(unsafe { libc::eventfd(0, libc::EFD_CLOEXEC | libc::EFD_NONBLOCK) })?;
        // SAFETY: freshly created and owned by nobody else. std's File gives us safe read/write.
        Ok(EventFd { file: File::from(unsafe { OwnedFd::from_raw_fd(fd) }) })
    }

    /// 카운터를 1 올린다. epoll은 이 fd를 읽기 가능으로 알린다.
    pub fn notify(&self) {
        // Can only fail if the counter would overflow u64, in which case it is already readable.
        let _ = (&self.file).write(&1u64.to_ne_bytes());
    }

    /// 카운터를 0으로 되돌린다.
    pub fn drain(&self) {
        let mut buf = [0u8; 8];
        let _ = (&self.file).read(&mut buf); // WouldBlock when already 0: fine
    }

    pub fn as_raw_fd(&self) -> RawFd {
        self.file.as_raw_fd()
    }
}
```

30장에서 배운 패턴이 그대로 쓰였습니다.

- **`cvt`**: C의 "-1을 돌려주고 `errno`에 이유를 둔다" 관례를 `io::Result`로 바꿉니다. `io::Error::last_os_error()`가 `errno`를 읽습니다.
- **`OwnedFd`**: 표준 라이브러리의 소유권 있는 fd 타입입니다. 해제될 때 `close`를 부르므로 RAII로 fd 누수를 막습니다. `EventFd`는 한 걸음 더 나아가 `File`로 감싸, 8바이트 읽기와 쓰기를 `unsafe` 없이 표준 `Read`/`Write`로 합니다.
- **`EPOLL_CLOEXEC`, `EFD_CLOEXEC`**: 이 프로세스가 다른 프로그램을 실행(`exec`)할 때 fd가 새 프로그램으로 새지 않게 합니다. 표준 라이브러리가 만드는 모든 fd에도 붙는 관례입니다.
- **`#[repr(packed)]` 구조체**: x86_64에서 `epoll_event`는 C 헤더와 맞추기 위해 패딩 없이 압축되어 있습니다. 정렬되지 않은 필드의 참조를 만드는 것은 정의되지 않은 동작이므로(컴파일러는 `&e.u64`를 오류 E0793으로 거부합니다), 필드는 항상 값으로 복사해서 꺼냅니다.
- **`EINTR` 재시도**: 시그널이 도착하면 `epoll_wait`가 `Interrupted` 오류로 일찍 돌아옵니다. 오류가 아니므로 다시 부릅니다.
- **시간 제한 올림**: `epoll_wait`는 밀리초 단위입니다. 마감까지 0.4ms 남았을 때 내림하면 0ms가 되어, 마감이 올 때까지 기다리지 않고 계속 돌아오는 바쁜 대기가 됩니다. 그래서 올림합니다. 나노초 단위의 `epoll_pwait2`(리눅스 5.11 이상)를 쓰는 방법도 있습니다.

`epoll`과 `epoll_ctl`, `epoll_wait`는 여러 스레드에서 동시에 불러도 안전하므로 `Epoll`의 메서드는 `&self`를 받습니다. 처음에는 `Epoll` 전체를 `Mutex`에 넣었는데, 그러면 런타임이 `epoll_wait`에서 잠든 동안 락을 쥐고 있어, 다른 스레드에서 소켓을 해제(등록 취소)하려는 코드가 무한히 기다리게 됩니다. 커널이 이미 동기화해 주는 것을 락으로 한 번 더 감싸지 않는 것이 맞습니다.

### 엣지 트리거

`EPOLLET`는 **엣지 트리거(edge-triggered)** 방식을 켭니다. 기본값인 레벨 트리거는 "읽을 데이터가 남아 있는 동안 매번" 알리고, 엣지 트리거는 "읽을 수 없던 상태에서 읽을 수 있는 상태로 **바뀔 때** 한 번" 알립니다. 엣지 트리거를 쓰면 같은 소켓에 대한 알림이 반복되지 않아 효율적이지만, 한 번 알림을 받은 뒤에는 `WouldBlock`이 나올 때까지 읽어야 다음 알림을 받는다는 규칙을 지켜야 합니다. Tokio(mio)도 엣지 트리거를 씁니다. 다음 절의 리액터가 이 규칙을 Waker와 연결합니다.

## 32.3 리액터

리액터는 fd마다 **`ScheduledIo`** 하나를 두고, 거기에 준비 상태(읽기 가능, 쓰기 가능)와 그것을 기다리는 태스크의 Waker를 저장합니다. `epoll`에 fd를 등록할 때 넘기는 64비트 **토큰**으로 이벤트와 `ScheduledIo`를 연결합니다.

**목록 32-2** 리액터 (`code/ch32-mini-runtime/src/reactor.rs`)

```rust,ignore
//! 리액터: 하나의 epoll로 모든 소켓과 타이머를 감시하고, 준비된 것을 기다리는 태스크를 깨운다.

use std::collections::{BTreeMap, HashMap};
use std::io;
use std::os::fd::RawFd;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};
use std::time::{Duration, Instant};

use crate::sys::{Epoll, Event, EventFd};

/// 읽기 준비와 쓰기 준비 중 어느 쪽을 기다리는가.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Interest {
    Read,
    Write,
}

const WAKE_TOKEN: u64 = u64::MAX;

pub(crate) struct Reactor {
    epoll: Epoll,
    buffer: Mutex<Vec<libc::epoll_event>>, // scratch space for epoll_wait; only the runtime thread waits
    wake_fd: EventFd,
    next_token: AtomicU64,
    sources: Mutex<HashMap<u64, Arc<ScheduledIo>>>,
    timers: Mutex<BTreeMap<(Instant, u64), Waker>>,
    next_timer: AtomicU64,
    /// 런타임 스레드가 epoll_wait에서 잠들어 있거나 잠들려는 중인가(`Runtime::park` 참고).
    pub(crate) sleeping: AtomicBool,
    pub(crate) turns: AtomicUsize,
    pub(crate) events: AtomicUsize,
}

impl Reactor {
    pub fn new() -> io::Result<Reactor> {
        let epoll = Epoll::new()?;
        let wake_fd = EventFd::new()?;
        epoll.add_readable(wake_fd.as_raw_fd(), WAKE_TOKEN)?;
        Ok(Reactor {
            epoll,
            buffer: Mutex::new(Vec::with_capacity(256)),
            wake_fd,
            next_token: AtomicU64::new(0),
            sources: Mutex::new(HashMap::new()),
            timers: Mutex::new(BTreeMap::new()),
            next_timer: AtomicU64::new(0),
            sleeping: AtomicBool::new(false),
            turns: AtomicUsize::new(0),
            events: AtomicUsize::new(0),
        })
    }

    /// I/O 이벤트를 기다려 해당 태스크들을 깨우고, 만료된 타이머를 처리한다.
    /// `max_wait`가 `Some(ZERO)`이면 기다리지 않고 확인만 한다.
    pub fn turn(&self, max_wait: Option<Duration>) -> io::Result<()> {
        self.turns.fetch_add(1, Ordering::Relaxed);
        // Never sleep past the earliest timer.
        let until_timer = self.timers.lock().unwrap().keys().next().map(|(deadline, _)| deadline.saturating_duration_since(Instant::now()));
        let timeout = match (max_wait, until_timer) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };

        let mut ready: Vec<Event> = Vec::new();
        let waited = self.epoll.wait(&mut self.buffer.lock().unwrap(), timeout, &mut ready);
        // Awake again: wakes caused by the events below need not write to the eventfd.
        self.sleeping.store(false, Ordering::SeqCst);
        waited?;
        self.events.fetch_add(ready.len(), Ordering::Relaxed);

        for event in ready {
            if event.token == WAKE_TOKEN {
                self.wake_fd.drain();
                continue;
            }
            // Clone the Arc out so the sources lock is not held while waking.
            let io = self.sources.lock().unwrap().get(&event.token).cloned();
            if let Some(io) = io {
                io.set_ready(event.readable, event.writable);
            }
        }
        self.fire_timers();
        Ok(())
    }

    fn fire_timers(&self) {
        let now = Instant::now();
        let expired: Vec<Waker> = {
            let mut timers = self.timers.lock().unwrap();
            let later = timers.split_off(&(now, u64::MAX)); // keys <= (now, MAX) stay in `timers`
            std::mem::replace(&mut *timers, later).into_values().collect()
        };
        // Wake outside the lock: a woken task may register a new timer right away.
        expired.into_iter().for_each(Waker::wake);
    }

    /// 다른 스레드에서 호출해도 된다. epoll_wait에서 잠든 리액터를 깨운다.
    pub fn unpark(&self) {
        self.wake_fd.notify();
    }

    pub fn register(self: &Arc<Self>, fd: RawFd) -> io::Result<Registration> {
        let token = self.next_token.fetch_add(1, Ordering::Relaxed);
        let io = Arc::new(ScheduledIo::new());
        self.sources.lock().unwrap().insert(token, Arc::clone(&io));
        if let Err(e) = self.epoll.add(fd, token) {
            self.sources.lock().unwrap().remove(&token);
            return Err(e);
        }
        Ok(Registration { reactor: Arc::clone(self), token, fd, io })
    }

    pub fn add_timer(&self, deadline: Instant, waker: Waker) -> u64 {
        let id = self.next_timer.fetch_add(1, Ordering::Relaxed);
        self.timers.lock().unwrap().insert((deadline, id), waker);
        id
    }

    /// 이미 등록된 타이머의 Waker를 바꾼다. 이미 만료되어 처리됐다면 아무것도 하지 않는다.
    pub fn update_timer(&self, deadline: Instant, id: u64, waker: &Waker) {
        if let Some(w) = self.timers.lock().unwrap().get_mut(&(deadline, id)) {
            if !w.will_wake(waker) {
                *w = waker.clone();
            }
        }
    }

    pub fn remove_timer(&self, deadline: Instant, id: u64) {
        self.timers.lock().unwrap().remove(&(deadline, id));
    }

    /// 런타임을 끝낼 때 저장된 모든 Waker를 버린다. 퓨처 → 소켓 → 리액터 → Waker → 태스크 → 퓨처로
    /// 이어지는 Arc 순환을 끊는다.
    pub fn shutdown(&self) {
        let timers = std::mem::take(&mut *self.timers.lock().unwrap());
        let sources: Vec<_> = self.sources.lock().unwrap().values().cloned().collect();
        let wakers: Vec<Waker> = sources.iter().flat_map(|io| io.take_wakers()).collect();
        drop((timers, wakers)); // dropped outside every lock
    }
}

/// 소켓 하나의 준비 상태와, 그것을 기다리는 태스크의 Waker.
pub(crate) struct ScheduledIo {
    state: Mutex<IoState>,
}

struct IoState {
    readable: bool,
    writable: bool,
    /// set_ready가 호출될 때마다 증가한다. clear_ready가 새 이벤트를 지우지 않게 한다.
    tick: u64,
    read_waker: Option<Waker>,
    write_waker: Option<Waker>,
}

impl ScheduledIo {
    fn new() -> ScheduledIo {
        // Start optimistic: the first read or write is simply attempted, and WouldBlock tells us
        // to wait. This way we never depend on whether epoll reports a socket that was ready
        // before it was registered.
        ScheduledIo { state: Mutex::new(IoState { readable: true, writable: true, tick: 0, read_waker: None, write_waker: None }) }
    }

    fn set_ready(&self, readable: bool, writable: bool) {
        let (r, w) = {
            let mut s = self.state.lock().unwrap();
            s.tick += 1;
            s.readable |= readable;
            s.writable |= writable;
            (if readable { s.read_waker.take() } else { None }, if writable { s.write_waker.take() } else { None })
        };
        r.into_iter().chain(w).for_each(Waker::wake);
    }

    /// 준비되어 있으면 현재 tick과 함께 `Ready`, 아니면 Waker를 저장하고 `Pending`.
    pub fn poll_ready(&self, cx: &mut Context<'_>, interest: Interest) -> Poll<u64> {
        let mut s = self.state.lock().unwrap();
        let (ready, slot) = match interest {
            Interest::Read => (s.readable, &mut s.read_waker),
            Interest::Write => (s.writable, &mut s.write_waker),
        };
        if ready {
            return Poll::Ready(s.tick);
        }
        match slot {
            Some(w) if w.will_wake(cx.waker()) => {}
            _ => *slot = Some(cx.waker().clone()),
        }
        Poll::Pending
    }

    /// 연산이 WouldBlock을 돌려줬을 때 호출한다. 그 사이 새 이벤트가 왔다면(tick이 바뀜) 지우지 않는다.
    pub fn clear_ready(&self, interest: Interest, tick: u64) {
        let mut s = self.state.lock().unwrap();
        if s.tick == tick {
            match interest {
                Interest::Read => s.readable = false,
                Interest::Write => s.writable = false,
            }
        }
    }

    fn take_wakers(&self) -> Vec<Waker> {
        let mut s = self.state.lock().unwrap();
        s.read_waker.take().into_iter().chain(s.write_waker.take()).collect()
    }
}

/// 리액터에 등록된 fd. 해제될 때 등록을 취소한다. 소유한 fd보다 **먼저** 해제되어야 하므로,
/// 이것을 담는 구조체에서는 fd 필드보다 앞에 선언한다(필드는 선언 순서대로 해제된다).
pub(crate) struct Registration {
    reactor: Arc<Reactor>,
    token: u64,
    fd: RawFd,
    io: Arc<ScheduledIo>,
}

impl Registration {
    /// 논블로킹 연산 `op`를 준비될 때까지 반복한다. 비동기 I/O의 핵심 반복문.
    pub async fn io<R>(&self, interest: Interest, mut op: impl FnMut() -> io::Result<R>) -> io::Result<R> {
        loop {
            let tick = std::future::poll_fn(|cx| self.io.poll_ready(cx, interest)).await;
            match op() {
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => self.io.clear_ready(interest, tick),
                result => return result,
            }
        }
    }
}

impl Drop for Registration {
    fn drop(&mut self) {
        // The fd is still open here (see the type's docs), so EPOLL_CTL_DEL is valid.
        let _ = self.reactor.epoll.delete(self.fd);
        self.reactor.sources.lock().unwrap().remove(&self.token);
    }
}
```

### 비동기 I/O의 핵심 반복문

`Registration::io`는 이 장에서 가장 중요한 함수입니다. 소켓 연산을 퓨처로 바꾸는 방법이 이 열 줄에 담겨 있습니다.

1. 준비 상태를 확인합니다. 준비되지 않았다면 Waker를 저장하고 `Pending`을 돌려줍니다(`poll_fn`이 `ScheduledIo::poll_ready`를 퓨처로 바꿉니다).
2. 준비되었다면 **논블로킹** 연산(`read`, `accept` 등)을 실제로 시도합니다.
3. 성공하거나 다른 오류가 나면 끝입니다.
4. `WouldBlock`이면 "사실은 준비되지 않았다"는 뜻이므로 준비 상태를 지우고 1로 돌아갑니다. 엣지 트리거 규칙대로 `WouldBlock`을 확인했으므로 다음 엣지에서 알림이 옵니다.

준비 상태는 **낙관적으로** `true`에서 시작합니다. 새 소켓은 일단 연산을 시도해 보고, `WouldBlock`이 나와야 기다립니다. 이렇게 하면 "등록 전에 이미 데이터가 도착해 있던 소켓에 대해 `epoll`이 알림을 주는가"라는 미묘한 질문에 기댈 필요가 없습니다.

### tick: 준비 상태를 지울 때의 경쟁

4단계에는 함정이 있습니다. 연산이 `WouldBlock`을 돌려준 **직후**, 준비 상태를 지우기 **직전**에 새 데이터가 도착했다고 합시다. 리액터는 그 엣지를 보고 준비 상태를 `true`로 만들지만, 곧이어 우리가 `false`로 지웁니다. 엣지 트리거이므로 그 데이터에 대한 알림은 다시 오지 않고, 태스크는 데이터가 있는데도 영원히 기다립니다. **잃어버린 깨우기**입니다.

런타임이 스레드 하나라면 리액터가 태스크 실행 도중에 끼어들 수 없으니 괜찮지 않을까요? 지금은 그렇지만, 다중 스레드 런타임에서는 다른 스레드의 리액터가 언제든 끼어듭니다. 그래서 Tokio와 같은 방법으로 막습니다. `ScheduledIo`는 이벤트가 올 때마다 증가하는 **tick**을 가지고, `poll_ready`는 준비 상태와 함께 그때의 tick을 돌려줍니다. `clear_ready`는 tick이 그대로일 때만, 즉 그 사이에 새 이벤트가 없었을 때만 준비 상태를 지웁니다. 31장의 `compare_exchange`와 같은 발상입니다. "내가 본 상태에서 바뀌지 않았다면" 갱신합니다.

### 타이머

타이머는 `(마감 시각, id)`를 키로 하는 `BTreeMap`에 Waker와 함께 저장됩니다. `BTreeMap`은 키 순서로 정렬되어 있으므로, 가장 이른 마감은 `keys().next()`이고 만료된 타이머들은 `split_off`로 한 번에 떼어 냅니다. id는 마감 시각이 같은 타이머들을 구별합니다. `turn`은 `epoll_wait`의 시간 제한을 가장 이른 마감까지로 줄이므로, 타이머를 위한 스레드가 필요 없습니다. 실제 런타임은 타이머가 수백만 개일 때를 위해 **계층적 타이밍 휠**을 쓰지만 원리는 같습니다.

### Waker는 락 밖에서 부른다

`set_ready`, `fire_timers`, `shutdown`은 모두 Waker를 락 안에서 **꺼내기만** 하고, 락을 푼 뒤에 부르거나 해제합니다. Waker를 부르면 무슨 코드가 실행될지 우리는 모릅니다. 그 코드가 같은 락을 잡으려 하면(예: 깨어난 태스크가 즉시 새 타이머를 등록) 교착 상태가 되고, Waker를 해제하는 것조차 태스크의 소멸자를 실행할 수 있습니다. 28장의 타이머에서 "깨우기 전에 락을 푼다"고 했던 원칙을 모든 곳에 적용한 것입니다.

### 해제 순서

`Registration`은 해제될 때 `epoll`에서 fd를 지웁니다. 그런데 fd가 이미 닫혔다면 지울 수 없습니다. 더 나쁘게는, 닫힌 fd 번호를 다른 파일이 재사용해 엉뚱한 fd를 지울 수도 있습니다. 그래서 `TcpStream`은 `registration` 필드를 `inner`(소켓) 필드보다 **앞에** 선언합니다. Rust는 구조체 필드를 선언 순서대로 해제하므로(4장), 등록 취소가 항상 `close`보다 먼저 일어납니다. 필드 순서가 정확성에 영향을 주는 드문 경우이므로 주석으로 이유를 남겼습니다.

## 32.4 실행기: 태스크와 실행 큐

**목록 32-3** 실행기 (`code/ch32-mini-runtime/src/runtime.rs`)

```rust,ignore
//! 실행기: 태스크를 실행 큐에서 꺼내 poll하고, 할 일이 없으면 리액터에서 잠든다.

use std::any::Any;
use std::cell::RefCell;
use std::collections::VecDeque;
use std::future::Future;
use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::pin::{Pin, pin};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::task::{Context, Poll, Wake, Waker};
use std::time::Duration;

use crate::reactor::Reactor;

type BoxFuture = Pin<Box<dyn Future<Output = ()> + Send + 'static>>;

/// 한 번의 실행 큐 순회에서 poll할 최대 태스크 수. 리액터와 메인 퓨처가 굶지 않게 한다.
const BUDGET: usize = 128;

/// 런타임 내부 상태. 태스크와 Waker는 이것을 `Weak`로 가리킨다.
pub(crate) struct Shared {
    queue: Mutex<VecDeque<Arc<Task>>>,
    pub(crate) reactor: Arc<Reactor>,
    spawned: AtomicUsize,
    polls: AtomicUsize,
}

impl Shared {
    fn schedule(&self, task: Arc<Task>) {
        self.queue.lock().unwrap().push_back(task);
        self.unpark_if_sleeping();
    }

    fn unpark_if_sleeping(&self) {
        // SeqCst pairs with the SeqCst store in `Runtime::park`: either the runtime thread sees
        // our work when it re-checks, or we see `sleeping == true` and wake it (31.3, store buffering).
        if self.reactor.sleeping.load(Ordering::SeqCst) {
            self.reactor.unpark();
        }
    }
}

/// spawn된 퓨처 하나.
struct Task {
    future: Mutex<Option<BoxFuture>>, // None once completed
    shared: Weak<Shared>,
    /// 이미 실행 큐에 있는가. 같은 태스크가 큐에 두 번 들어가지 않게 한다.
    queued: AtomicBool,
}

impl Wake for Task {
    fn wake(self: Arc<Self>) {
        self.wake_by_ref();
    }

    fn wake_by_ref(self: &Arc<Self>) {
        if self.queued.swap(true, Ordering::AcqRel) {
            return; // already queued
        }
        if let Some(shared) = self.shared.upgrade() {
            shared.schedule(Arc::clone(self));
        } // runtime gone: nothing will ever run this task again
    }
}

impl Task {
    fn run(self: Arc<Self>, shared: &Shared) {
        // Clear the flag *before* polling, so a wake that happens during poll queues us again.
        self.queued.store(false, Ordering::Release);
        let waker = Waker::from(Arc::clone(&self));
        let mut cx = Context::from_waker(&waker);
        let mut slot = self.future.lock().unwrap();
        if let Some(future) = slot.as_mut() {
            shared.polls.fetch_add(1, Ordering::Relaxed);
            if future.as_mut().poll(&mut cx).is_ready() {
                *slot = None; // drop the finished future now, not when the last Waker goes away
            }
        }
    }
}

/// 런타임 하나. 이 장의 런타임은 `block_on`을 호출한 스레드 하나에서 모든 태스크를 실행한다.
pub struct Runtime {
    shared: Arc<Shared>,
}

/// 런타임 통계(관찰과 테스트용).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stats {
    pub tasks_spawned: usize,
    pub task_polls: usize,
    pub reactor_turns: usize,
    pub io_events: usize,
}

impl Runtime {
    pub fn new() -> io::Result<Runtime> {
        Ok(Runtime {
            shared: Arc::new(Shared {
                queue: Mutex::new(VecDeque::new()),
                reactor: Arc::new(Reactor::new()?),
                spawned: AtomicUsize::new(0),
                polls: AtomicUsize::new(0),
            }),
        })
    }

    /// 태스크를 만든다. `block_on` 밖에서도 부를 수 있으며, 태스크는 다음 `block_on` 동안 실행된다.
    pub fn spawn<F>(&self, future: F) -> JoinHandle<F::Output>
    where
        F: Future + Send + 'static,
        F::Output: Send + 'static,
    {
        spawn_on(&self.shared, future)
    }

    /// `future`가 끝날 때까지 현재 스레드에서 런타임을 돌린다.
    pub fn block_on<F: Future>(&self, future: F) -> F::Output {
        let _context = enter(Arc::clone(&self.shared));
        let mut future = pin!(future);
        let main = Arc::new(MainWaker { woken: AtomicBool::new(true), shared: Arc::downgrade(&self.shared) });
        let waker = Waker::from(Arc::clone(&main));
        let mut cx = Context::from_waker(&waker);

        loop {
            // 1. The main future, only when something woke it.
            if main.woken.swap(false, Ordering::AcqRel) {
                if let Poll::Ready(output) = future.as_mut().poll(&mut cx) {
                    return output;
                }
            }
            // 2. A bounded batch of ready tasks.
            for _ in 0..BUDGET {
                let Some(task) = self.shared.queue.lock().unwrap().pop_front() else { break };
                task.run(&self.shared);
            }
            // 3. I/O and timers: just check if there is more work, otherwise sleep.
            self.park(&main);
        }
    }

    fn park(&self, main: &MainWaker) {
        let shared = &self.shared;
        let has_work = |s: &Shared| !s.queue.lock().unwrap().is_empty() || main.woken.load(Ordering::SeqCst);
        if has_work(shared) {
            shared.reactor.turn(Some(Duration::ZERO)).expect("epoll_wait failed");
            return;
        }
        // Announce that we are about to sleep, then look one last time (see `unpark_if_sleeping`).
        shared.reactor.sleeping.store(true, Ordering::SeqCst);
        let timeout = if has_work(shared) { Some(Duration::ZERO) } else { None };
        shared.reactor.turn(timeout).expect("epoll_wait failed"); // clears `sleeping` on return
    }

    pub fn stats(&self) -> Stats {
        let s = &self.shared;
        Stats {
            tasks_spawned: s.spawned.load(Ordering::Relaxed),
            task_polls: s.polls.load(Ordering::Relaxed),
            reactor_turns: s.reactor.turns.load(Ordering::Relaxed),
            io_events: s.reactor.events.load(Ordering::Relaxed),
        }
    }
}

impl Drop for Runtime {
    fn drop(&mut self) {
        // Unfinished tasks are dropped here (like tokio). Queued tasks are owned by the queue;
        // waiting tasks are owned by the Wakers stored in the reactor.
        let queued = std::mem::take(&mut *self.shared.queue.lock().unwrap());
        drop(queued);
        self.shared.reactor.shutdown();
    }
}

/// `block_on`에 넘긴 퓨처의 Waker. 태스크가 아니므로 큐 대신 깃발을 쓴다.
struct MainWaker {
    woken: AtomicBool,
    shared: Weak<Shared>,
}

impl Wake for MainWaker {
    fn wake(self: Arc<Self>) {
        self.wake_by_ref();
    }
    fn wake_by_ref(self: &Arc<Self>) {
        self.woken.store(true, Ordering::SeqCst);
        if let Some(shared) = self.shared.upgrade() {
            shared.unpark_if_sleeping();
        }
    }
}

// ---------------------------------------------------------------------------
// 현재 런타임(스레드 지역 문맥)
// ---------------------------------------------------------------------------

thread_local! {
    static CURRENT: RefCell<Option<Arc<Shared>>> = const { RefCell::new(None) };
}

struct EnterGuard;

fn enter(shared: Arc<Shared>) -> EnterGuard {
    CURRENT.with(|c| {
        let mut c = c.borrow_mut();
        assert!(c.is_none(), "cannot call block_on inside a runtime (it would block the runtime thread)");
        *c = Some(shared);
    });
    EnterGuard
}

impl Drop for EnterGuard {
    fn drop(&mut self) {
        CURRENT.with(|c| c.borrow_mut().take());
    }
}

/// 현재 스레드에서 실행 중인 런타임. `block_on` 밖이면 패닉한다.
pub(crate) fn current() -> Arc<Shared> {
    CURRENT.with(|c| c.borrow().clone()).expect("this function must be called from within Runtime::block_on")
}

// ---------------------------------------------------------------------------
// spawn과 JoinHandle
// ---------------------------------------------------------------------------

/// 현재 런타임에 태스크를 만든다. `block_on` 안(태스크 안 포함)에서 불러야 한다.
pub fn spawn<F>(future: F) -> JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    spawn_on(&current(), future)
}

fn spawn_on<F>(shared: &Arc<Shared>, future: F) -> JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    let state = Arc::new(Mutex::new(JoinState { result: None, waker: None }));
    let for_task = Arc::clone(&state);
    let mut future = Box::pin(future);
    let wrapped = async move {
        // A panic inside the task must not unwind through the executor: catch it and hand it
        // to the JoinHandle, like std::thread::JoinHandle::join does.
        let result = std::future::poll_fn(|cx| match catch_unwind(AssertUnwindSafe(|| future.as_mut().poll(cx))) {
            Ok(Poll::Pending) => Poll::Pending,
            Ok(Poll::Ready(v)) => Poll::Ready(Ok(v)),
            Err(panic) => Poll::Ready(Err(panic)),
        })
        .await;
        let waker = {
            let mut s = for_task.lock().unwrap();
            s.result = Some(result);
            s.waker.take()
        };
        if let Some(w) = waker {
            w.wake();
        }
    };
    let task = Arc::new(Task { future: Mutex::new(Some(Box::pin(wrapped))), shared: Arc::downgrade(shared), queued: AtomicBool::new(true) });
    shared.spawned.fetch_add(1, Ordering::Relaxed);
    shared.schedule(task);
    JoinHandle { state }
}

struct JoinState<T> {
    result: Option<Result<T, Box<dyn Any + Send>>>,
    waker: Option<Waker>,
}

/// 태스크의 결과를 기다리는 퓨처. 태스크가 패닉했다면 `Err`(패닉 값)를 돌려준다.
/// 기다리지 않고 해제해도 태스크는 계속 실행된다(분리, detach).
pub struct JoinHandle<T> {
    state: Arc<Mutex<JoinState<T>>>,
}

impl<T> Future for JoinHandle<T> {
    type Output = Result<T, Box<dyn Any + Send>>;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        let mut s = self.state.lock().unwrap();
        if let Some(result) = s.result.take() {
            return Poll::Ready(result);
        }
        match &s.waker {
            Some(w) if w.will_wake(cx.waker()) => {}
            _ => s.waker = Some(cx.waker().clone()),
        }
        Poll::Pending
    }
}

impl<T> JoinHandle<T> {
    pub fn is_finished(&self) -> bool {
        self.state.lock().unwrap().result.is_some()
    }
}

/// 다른 태스크에게 차례를 넘긴다. 한 번 `Pending`을 돌려주면서 자신을 곧바로 다시 깨운다.
pub async fn yield_now() {
    let mut yielded = false;
    std::future::poll_fn(|cx| {
        if yielded {
            return Poll::Ready(());
        }
        yielded = true;
        cx.waker().wake_by_ref();
        Poll::Pending
    })
    .await
}
```

### 태스크와 Waker

28장의 Waker는 스레드를 깨웠지만, 여기서는 **태스크를 실행 큐에 다시 넣습니다**. 표준 라이브러리의 `Wake` 트레이트를 `Task`에 구현하면 `Waker::from(Arc<Task>)`로 Waker가 만들어지므로, 28장에서 연습 문제로 남겼던 `RawWaker`의 `unsafe` 가상 함수 표를 직접 쓸 필요가 없습니다.

- **`queued` 깃발**: 한 번의 poll 동안 소켓 두 개와 타이머가 모두 Waker를 부르면 같은 태스크가 큐에 세 번 들어갑니다. `swap(true)`로 이미 큐에 있으면 넣지 않습니다. 실행기는 poll **직전에** 깃발을 내립니다. poll 도중에 온 깨우기가 태스크를 다시 큐에 넣을 수 있어야 하기 때문입니다(poll 직후에 내리면 그 깨우기를 잃습니다). 깨우는 쪽의 `AcqRel`과 실행기의 `Release`는 "깨우기 전에 준비한 데이터를 다음 poll이 본다"는 것을 보장합니다. 실제로 이 런타임에서는 큐의 `Mutex`가 같은 보장을 이미 주지만, 깃발만 보고 판단하는 코드가 생겨도 안전하도록 의도를 순서에 남겼습니다.
- **`Weak<Shared>`**: 태스크는 런타임을 약한 참조로 가리킵니다. 강한 참조였다면 런타임 → 큐 → 태스크 → 런타임의 순환이 생깁니다(17장). 런타임이 사라진 뒤 Waker가 불리면 `upgrade`가 실패하고 조용히 아무것도 하지 않습니다.
- **완료된 퓨처는 즉시 해제**: `Ready`가 나오면 `Option`을 `None`으로 바꿔 퓨처(와 그것이 쥔 소켓, 버퍼)를 바로 해제합니다. 태스크 자체는 Waker가 남아 있는 동안 살아 있지만 빈 껍데기입니다.

### 실행 루프와 예산

`block_on`의 루프는 세 단계입니다. 메인 퓨처를 (깨워졌을 때만) poll하고, 큐에서 최대 `BUDGET`(128)개의 태스크를 poll하고, 리액터를 돌립니다. 예산이 없다면 서로를 계속 깨우는 태스크 둘이 실행기를 독점해, 리액터가 소켓 이벤트를 수집하지 못하고 메인 퓨처도 끝나지 못합니다. Tokio도 태스크마다 예산을 두는 **협조적 스케줄링**으로 같은 문제를 막습니다.

### 잠들기: 31장의 저장 버퍼 문제

`park`가 이 장에서 가장 미묘한 부분입니다. 실행기는 할 일이 없으면 `epoll_wait`에서 시간 제한 없이 잠듭니다. 그런데 다른 스레드(예: 연습 문제 2의 블로킹 작업 스레드)가 그 순간 태스크를 깨운다면? 깨우는 쪽은 큐에 태스크를 넣고 `eventfd`에 써서 실행기를 깨워야 합니다. 매번 `eventfd`에 쓰는 것은 시스템 호출이므로, 실행기가 실제로 잠들어 있을 때만 쓰고 싶습니다. 그래서 `sleeping` 깃발을 둡니다.

```text
실행기                                    깨우는 스레드
sleeping = true          (SeqCst)        queue.push(task)
if queue.is_empty() {                    if sleeping   (SeqCst)
    epoll_wait(무한)                         eventfd.notify()
}
```

31장 예제 31-2의 구조와 같습니다. 각 스레드가 "내 변수에 쓰고 상대의 변수를 읽습니다". 순서가 약하면 실행기는 큐가 비었다고 보고, 깨우는 쪽은 `sleeping == false`를 봐서, 둘 다 상대의 쓰기를 놓치는 `(0, 0)` 결과가 나오고 실행기는 영원히 잡니다. 그래서 깃발을 `SeqCst`로 읽고 씁니다. 그러면 적어도 한쪽은 상대의 쓰기를 보므로, 실행기가 일을 발견하거나 깨우는 쪽이 `eventfd`에 씁니다. 이 런타임에서는 큐가 `Mutex`로 보호되어 있어 락이 이미 동기화를 제공하지만, 잠금 없는 큐로 바꾸는 순간 `SeqCst`가 정확성을 지키는 유일한 장치가 됩니다. 덧붙여 `eventfd`는 카운터이므로, 불필요하게 한 번 더 쓰는 것은 해롭지 않습니다. 실행기가 잠들지 않고 한 번 더 돌 뿐입니다.

`sleeping`은 `epoll_wait`가 돌아오자마자 리액터가 내립니다. 처음 구현에서는 `turn`이 끝난 뒤 실행기가 내렸는데, 그러면 `turn` 안에서 타이머가 태스크를 깨울 때 깃발이 아직 `true`라 매번 `eventfd`에 쓰고 있었습니다. 예제 32-2의 통계에서 `io_events`가 647이던 것이 이 불필요한 깨우기였고, 깃발을 리액터로 옮기자 0이 되었습니다. 28장에서 poll과 wake 횟수를 관찰하는 테스트 실행기를 두라고 했던 조언이, 버그는 아니지만 비효율을 찾아 준 사례입니다.

### 현재 런타임: 스레드 지역 문맥

`spawn(future)`와 `TcpListener::bind`는 런타임을 인수로 받지 않습니다. Tokio처럼 **스레드 지역 변수**(`thread_local!`)에 현재 런타임을 두고, `block_on`이 들어갈 때 설정하고 나올 때 지우기 때문입니다(`EnterGuard`의 `Drop`). 그래서 `block_on` 밖에서 `spawn`을 부르면 패닉합니다. Tokio의 "there is no reactor running, must be called from the context of a Tokio 1.x runtime"이라는 유명한 패닉이 같은 원리입니다. 런타임 안에서 다시 `block_on`을 부르는 것도 막습니다. 런타임 스레드를 블로킹해 그 위의 모든 태스크를 멈추게 하기 때문입니다.

### spawn과 JoinHandle

`spawn`은 사용자의 퓨처를 한 번 더 감쌉니다. 감싼 퓨처는 사용자의 퓨처를 poll하다가 끝나면 결과를 공유 상태에 넣고, `JoinHandle`이 저장해 둔 Waker를 부릅니다. 31장의 일회용 채널과 같은 구조이며, 동기화는 `Mutex`로 단순하게 했습니다.

`spawn`의 트레이트 바운드 `F: Future + Send + 'static`은 23장에서 Tokio를 쓸 때 본 것과 같습니다. 이 런타임은 스레드 하나에서 실행하므로 엄밀히는 `Send`가 필요 없지만, `Waker`가 `Send + Sync`여야 해서 태스크(퓨처 포함)를 담은 `Arc<Task>`가 스레드를 넘나들 수 있어야 합니다. `Send`가 아닌 퓨처를 받으려면 Tokio의 `LocalSet`처럼 태스크가 만들어진 스레드에서만 poll하도록 보장하는 별도의 장치가 필요합니다. `'static`은 태스크가 그것을 만든 함수보다 오래 살 수 있기 때문입니다.

**태스크 안의 패닉**은 `catch_unwind`로 잡아 `JoinHandle`에 `Err`로 전달합니다. 잡지 않으면 패닉이 실행기를 지나 `block_on`을 호출한 스레드까지 풀려 나가 런타임 전체가 죽습니다. 표준 `thread::JoinHandle::join`과 같은 `Result<T, Box<dyn Any + Send>>`를 돌려주도록 했습니다.

### 종료와 Arc 순환

런타임을 해제할 때 끝나지 않은 태스크도 해제해야 합니다. 큐에 있는 태스크는 큐를 비우면 됩니다. 문제는 소켓을 기다리는 태스크입니다.

```text
리액터 → ScheduledIo → Waker → Task → 퓨처 → TcpListener → Registration → Arc<Reactor>
```

강한 참조의 순환이므로 아무도 해제되지 않습니다. 그래서 `Runtime::drop`이 `reactor.shutdown()`으로 저장된 모든 Waker를 버려 순환을 끊습니다. 통합 테스트 `dropping_the_runtime_drops_unfinished_tasks`가 이것을 확인합니다. 이 테스트를 쓰면서 흥미로운 사실도 발견했습니다. Waker를 어디에도 저장하지 않고 `Pending`을 돌려주는 태스크(예: `std::future::pending()`)는 poll이 끝나자마자 해제됩니다. 이 런타임에서 기다리는 태스크를 소유하는 것은 **Waker뿐**이기 때문입니다. 그 태스크의 `JoinHandle`은 영원히 기다립니다. Tokio는 모든 태스크를 런타임의 목록에 따로 보관하므로 이런 태스크도 런타임이 끝날 때까지 살아 있습니다. 어느 쪽이든 Waker를 등록하지 않고 `Pending`을 돌려주는 퓨처는 버그입니다(28장 실수 5).

## 32.5 타이머와 첫 실행

**목록 32-4** sleep (`code/ch32-mini-runtime/src/time.rs`)

```rust,ignore
//! 타이머: 스레드를 만들지 않고, 리액터의 정렬된 타이머 목록과 epoll_wait의 시간 제한으로 구현한다.

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use crate::reactor::Reactor;

/// `deadline`이 지나면 완료되는 퓨처.
pub struct Sleep {
    deadline: Instant,
    registered: Option<(Arc<Reactor>, u64)>,
}

pub fn sleep(duration: Duration) -> Sleep {
    sleep_until(Instant::now() + duration)
}

pub fn sleep_until(deadline: Instant) -> Sleep {
    Sleep { deadline, registered: None }
}

impl Future for Sleep {
    type Output = ();

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        let this = self.get_mut(); // Sleep is Unpin
        if Instant::now() >= this.deadline {
            if let Some((reactor, id)) = this.registered.take() {
                reactor.remove_timer(this.deadline, id); // usually already removed when it fired
            }
            return Poll::Ready(());
        }
        match &this.registered {
            Some((reactor, id)) => reactor.update_timer(this.deadline, *id, cx.waker()),
            None => {
                let reactor = Arc::clone(&crate::runtime::current().reactor);
                let id = reactor.add_timer(this.deadline, cx.waker().clone());
                this.registered = Some((reactor, id));
            }
        }
        Poll::Pending
    }
}

impl Drop for Sleep {
    fn drop(&mut self) {
        // A cancelled sleep must not leave its Waker (and thus its task) in the reactor.
        if let Some((reactor, id)) = self.registered.take() {
            reactor.remove_timer(self.deadline, id);
        }
    }
}
```

`Sleep`은 처음 poll될 때 리액터에 타이머를 등록하고, 다시 poll될 때는 Waker만 갱신합니다(태스크가 다른 Waker로 poll될 수 있으므로, 28장). **취소**도 처리해야 합니다. `Sleep`이 마감 전에 해제되면(예: 연습 문제 1의 `timeout`에서 작업이 먼저 끝남) 리액터에 Waker가 남아, 끝난 태스크를 쓸데없이 붙잡고 있게 됩니다. `Drop`에서 타이머를 지웁니다. Rust의 퓨처는 해제가 곧 취소이므로, 리소스를 등록하는 퓨처는 항상 `Drop`에서 등록을 취소해야 합니다.

첫 예제는 태스크 다섯 개가 서로 다른 시간만큼 잠들고, 하나는 패닉합니다.

**예제 32-1** spawn과 JoinHandle (`code/ch32-mini-runtime/examples/ex01_spawn_join.rs`)

```rust,ignore
//! 예제 32-1: 태스크 여러 개를 한 스레드에서 동시에 실행하고 JoinHandle로 결과 받기.
//! 실행: cargo run -p ch32-mini-runtime --example ex01_spawn_join

#[cfg(target_os = "linux")]
fn main() -> std::io::Result<()> {
    use ch32_mini_runtime::time::sleep;
    use ch32_mini_runtime::{Runtime, spawn};
    use std::time::{Duration, Instant};

    let rt = Runtime::new()?;
    let start = Instant::now();
    let total = rt.block_on(async {
        let handles: Vec<_> = (1..=5u64)
            .map(|i| {
                spawn(async move {
                    let ms = 600 - i * 100; // the first task sleeps longest
                    sleep(Duration::from_millis(ms)).await;
                    println!("task {i} done after {ms} ms on {:?}", std::thread::current().id());
                    i * 10
                })
            })
            .collect();

        let failing = spawn(async { panic!("boom") });
        assert!(failing.await.is_err()); // the panic stays inside its task

        let mut sum = 0;
        for h in handles {
            sum += h.await.expect("task panicked");
        }
        sum
    });
    println!("sum = {total}, elapsed = {} ms", start.elapsed().as_millis());
    println!("{:?}", rt.stats());
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("this example needs Linux (epoll)");
}
```

```text
$ cargo run --release -p ch32-mini-runtime --example ex01_spawn_join

thread 'main' (3556) panicked at ch32-mini-runtime/examples/ex01_spawn_join.rs:24:37:
boom
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
task 5 done after 100 ms on ThreadId(1)
task 4 done after 200 ms on ThreadId(1)
task 3 done after 300 ms on ThreadId(1)
task 2 done after 400 ms on ThreadId(1)
task 1 done after 500 ms on ThreadId(1)
sum = 150, elapsed = 500 ms
Stats { tasks_spawned: 6, task_polls: 11, reactor_turns: 7, io_events: 0 }
```

- 패닉 메시지는 패닉 훅이 출력한 것이고, 패닉 자체는 태스크 안에서 잡혀 `failing.await`이 `Err`를 받았습니다. 프로그램은 계속 실행됩니다.
- 다섯 태스크가 **같은 스레드**(`ThreadId(1)`)에서 동시에 잠들어, 전체 시간은 합(1500ms)이 아니라 최댓값(500ms)입니다.
- poll은 11번입니다. 잠드는 태스크 다섯이 각각 두 번(처음, 깨어난 뒤), 패닉한 태스크가 한 번입니다. 리액터는 7번 돌았고 그중 대부분은 타이머 마감까지 잠든 것입니다. 바쁜 대기가 전혀 없습니다.

두 번째 예제는 타이머 10만 개를 동시에 겁니다. 28장의 `TimerFuture`는 타이머마다 OS 스레드를 만들었으므로 이 규모에서는 동작하지 않습니다.

**예제 32-2** 타이머 10만 개 (`code/ch32-mini-runtime/examples/ex02_many_timers.rs`)

```rust,ignore
//! 예제 32-2: 타이머 10만 개. 28장의 TimerFuture는 타이머마다 스레드를 만들었다.
//! 실행: cargo run --release -p ch32-mini-runtime --example ex02_many_timers

#[cfg(target_os = "linux")]
fn threads() -> String {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    status.lines().find(|l| l.starts_with("Threads:")).unwrap_or("Threads: ?").to_string()
}

#[cfg(target_os = "linux")]
fn main() -> std::io::Result<()> {
    use ch32_mini_runtime::time::sleep;
    use ch32_mini_runtime::{Runtime, spawn};
    use std::time::{Duration, Instant};

    const N: u64 = 100_000;
    let rt = Runtime::new()?;
    let start = Instant::now();
    rt.block_on(async {
        let handles: Vec<_> = (0..N).map(|i| spawn(sleep(Duration::from_millis(200 + i % 100)))).collect();
        sleep(Duration::from_millis(100)).await;
        println!("while sleeping: {}", threads());
        for h in handles {
            h.await.unwrap();
        }
    });
    println!("{N} timers finished in {} ms", start.elapsed().as_millis());
    println!("{:?}", rt.stats());
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("this example needs Linux (epoll)");
}
```

```text
$ cargo run --release -p ch32-mini-runtime --example ex02_many_timers
while sleeping: Threads:	1
100000 timers finished in 320 ms
Stats { tasks_spawned: 100000, task_polls: 200000, reactor_turns: 1721, io_events: 0 }
```

타이머 10만 개가 기다리는 동안 프로세스의 스레드는 1개입니다. 마감은 200~299ms에 퍼져 있으므로 전체 320ms 중 런타임의 비용은 약 20ms입니다. 태스크마다 정확히 두 번 poll되었고, 리액터는 같은 밀리초에 만료되는 타이머들을 한 번에 처리했습니다.

## 32.6 비동기 TCP

**목록 32-5** 비동기 TCP (`code/ch32-mini-runtime/src/net.rs`)

```rust,ignore
//! 비동기 TCP: 표준 라이브러리의 소켓을 논블로킹 모드로 바꾸고 리액터에 등록한다.

use std::io::{self, Read, Write};
use std::mem;
use std::net::{self, SocketAddr, ToSocketAddrs};
use std::os::fd::{AsRawFd, FromRawFd};

use crate::reactor::{Interest, Registration};
use crate::sys::cvt;

pub struct TcpListener {
    // Field order matters: `registration` must be dropped before `inner` closes the fd.
    registration: Registration,
    inner: net::TcpListener,
}

impl TcpListener {
    /// 주소에 바인딩한다. bind와 listen은 즉시 끝나므로 동기 함수다.
    pub fn bind(addr: impl ToSocketAddrs) -> io::Result<TcpListener> {
        let inner = net::TcpListener::bind(addr)?;
        inner.set_nonblocking(true)?;
        let registration = crate::runtime::current().reactor.register(inner.as_raw_fd())?;
        Ok(TcpListener { registration, inner })
    }

    pub fn local_addr(&self) -> io::Result<SocketAddr> {
        self.inner.local_addr()
    }

    pub async fn accept(&self) -> io::Result<(TcpStream, SocketAddr)> {
        let (stream, addr) = self.registration.io(Interest::Read, || self.inner.accept()).await?;
        Ok((TcpStream::from_std(stream)?, addr))
    }
}

pub struct TcpStream {
    registration: Registration, // dropped first, see TcpListener
    inner: net::TcpStream,
}

impl TcpStream {
    fn from_std(inner: net::TcpStream) -> io::Result<TcpStream> {
        inner.set_nonblocking(true)?;
        let registration = crate::runtime::current().reactor.register(inner.as_raw_fd())?;
        Ok(TcpStream { registration, inner })
    }

    /// 논블로킹 connect: 커널은 EINPROGRESS를 돌려주고 연결은 뒤에서 진행된다.
    /// 소켓이 쓰기 가능해지면 연결이 끝난 것이고, 성공 여부는 SO_ERROR로 확인한다.
    pub async fn connect(addr: SocketAddr) -> io::Result<TcpStream> {
        let domain = if addr.is_ipv4() { libc::AF_INET } else { libc::AF_INET6 };
        let flags = libc::SOCK_STREAM | libc::SOCK_NONBLOCK | libc::SOCK_CLOEXEC;
        // SAFETY: no pointer arguments; on success we get a new fd.
        let fd = cvt(unsafe { libc::socket(domain, flags, 0) })?;
        // SAFETY: `fd` is a fresh socket owned by nobody else; TcpStream now closes it on drop.
        let inner = unsafe { net::TcpStream::from_raw_fd(fd) };

        let (storage, len) = socket_addr_to_c(&addr);
        // SAFETY: `storage` holds a valid sockaddr_in/sockaddr_in6 of `len` bytes.
        let r = unsafe { libc::connect(fd, (&raw const storage).cast::<libc::sockaddr>(), len) };
        match cvt(r) {
            Ok(_) => {}
            Err(e) if e.raw_os_error() == Some(libc::EINPROGRESS) => {}
            Err(e) => return Err(e),
        }

        let stream = TcpStream::from_std(inner)?;
        stream
            .registration
            .io(Interest::Write, || {
                if let Some(e) = stream.inner.take_error()? {
                    return Err(e); // e.g. ECONNREFUSED
                }
                match stream.inner.peer_addr() {
                    Ok(_) => Ok(()),
                    // Still in progress (we polled before the kernel finished): wait for writability.
                    Err(e) if e.kind() == io::ErrorKind::NotConnected => Err(io::ErrorKind::WouldBlock.into()),
                    Err(e) => Err(e),
                }
            })
            .await?;
        Ok(stream)
    }

    pub async fn read(&self, buf: &mut [u8]) -> io::Result<usize> {
        self.registration.io(Interest::Read, || (&self.inner).read(buf)).await
    }

    pub async fn write(&self, buf: &[u8]) -> io::Result<usize> {
        self.registration.io(Interest::Write, || (&self.inner).write(buf)).await
    }

    pub async fn write_all(&self, mut buf: &[u8]) -> io::Result<()> {
        while !buf.is_empty() {
            match self.write(buf).await? {
                0 => return Err(io::ErrorKind::WriteZero.into()),
                n => buf = &buf[n..],
            }
        }
        Ok(())
    }

    /// 쓰기 방향을 닫는다. 상대는 read에서 0(EOF)을 받는다.
    pub fn shutdown_write(&self) -> io::Result<()> {
        self.inner.shutdown(net::Shutdown::Write)
    }

    pub fn peer_addr(&self) -> io::Result<SocketAddr> {
        self.inner.peer_addr()
    }
}

fn socket_addr_to_c(addr: &SocketAddr) -> (libc::sockaddr_storage, libc::socklen_t) {
    // SAFETY: sockaddr_storage is plain old data; all-zero bytes are a valid value.
    let mut storage: libc::sockaddr_storage = unsafe { mem::zeroed() };
    let len = match addr {
        SocketAddr::V4(a) => {
            // SAFETY: sockaddr_storage is large and aligned enough for any sockaddr type.
            let sin = unsafe { &mut *(&raw mut storage).cast::<libc::sockaddr_in>() };
            sin.sin_family = libc::AF_INET as libc::sa_family_t;
            sin.sin_port = a.port().to_be();
            sin.sin_addr = libc::in_addr { s_addr: u32::from_ne_bytes(a.ip().octets()) };
            mem::size_of::<libc::sockaddr_in>()
        }
        SocketAddr::V6(a) => {
            // SAFETY: as above.
            let sin6 = unsafe { &mut *(&raw mut storage).cast::<libc::sockaddr_in6>() };
            sin6.sin6_family = libc::AF_INET6 as libc::sa_family_t;
            sin6.sin6_port = a.port().to_be();
            sin6.sin6_flowinfo = a.flowinfo();
            sin6.sin6_addr = libc::in6_addr { s6_addr: a.ip().octets() };
            sin6.sin6_scope_id = a.scope_id();
            mem::size_of::<libc::sockaddr_in6>()
        }
    };
    (storage, len as libc::socklen_t)
}
```

`TcpListener`와 `TcpStream`은 표준 라이브러리의 소켓을 `set_nonblocking(true)`로 바꾸고 리액터에 등록한 것입니다. `accept`, `read`, `write`는 모두 `Registration::io`에 표준 라이브러리의 논블로킹 연산을 넘기는 한 줄짜리 함수입니다. 표준 라이브러리의 `Read`와 `Write`는 `&TcpStream`에도 구현되어 있으므로 `&self`로 읽고 쓸 수 있습니다.

**`connect`만은 표준 라이브러리로 할 수 없습니다.** `std::net::TcpStream::connect`는 연결이 끝날 때까지 블로킹하고, 논블로킹 모드는 소켓이 만들어진 **뒤에야** 켤 수 있기 때문입니다. 그래서 `libc::socket`에 `SOCK_NONBLOCK`을 주어 처음부터 논블로킹 소켓을 만들고 `connect`를 부릅니다. 커널은 `EINPROGRESS`를 돌려주고 연결은 뒤에서 진행됩니다. 소켓이 **쓰기 가능**해지면 연결 시도가 끝난 것이고, 성공했는지는 `SO_ERROR` 소켓 옵션(표준 라이브러리의 `take_error`)으로 확인합니다. 연결 거부 같은 오류가 여기서 나옵니다. 준비 상태가 낙관적으로 시작하므로 첫 시도에서는 아직 연결 중일 수 있는데, 이때 `peer_addr`가 돌려주는 `NotConnected`를 `WouldBlock`으로 바꿔 기다리게 합니다. `SocketAddr`를 C의 `sockaddr_in`/`sockaddr_in6`로 바꾸는 부분은 30장의 `#[repr(C)]` 구조체 다루기와 같습니다. 포트는 네트워크 바이트 순서(빅 엔디언)로 바꿉니다.

이제 에코 서버와 클라이언트 400개를 한 스레드에서 돌려 봅시다.

**예제 32-3** 비동기 에코 서버 (`code/ch32-mini-runtime/examples/ex03_echo.rs`)

```rust,ignore
//! 예제 32-3: 비동기 TCP 에코 서버와 클라이언트 수백 개를 한 스레드에서.
//! 실행: cargo run --release -p ch32-mini-runtime --example ex03_echo

#[cfg(target_os = "linux")]
fn main() -> std::io::Result<()> {
    use ch32_mini_runtime::net::{TcpListener, TcpStream};
    use ch32_mini_runtime::{Runtime, spawn};
    use std::time::Instant;

    // Each connection uses two fds (client and server side). 400 stays below the common
    // default limit of 1024 open files (`ulimit -n`).
    const CLIENTS: usize = 400;
    const MESSAGES: usize = 100;

    let rt = Runtime::new()?;
    let start = Instant::now();
    let bytes = rt.block_on(async {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let addr = listener.local_addr()?;

        // Server: one task per connection, echoing until the client closes its side.
        spawn(async move {
            loop {
                let (stream, _) = listener.accept().await.expect("accept");
                spawn(async move {
                    let mut buf = [0u8; 1024];
                    loop {
                        match stream.read(&mut buf).await {
                            Ok(0) | Err(_) => break, // EOF or reset
                            Ok(n) => {
                                if stream.write_all(&buf[..n]).await.is_err() {
                                    break;
                                }
                            }
                        }
                    }
                });
            }
        });

        // Clients: all connect at once; each sends MESSAGES lines and checks the echo.
        let clients: Vec<_> = (0..CLIENTS)
            .map(|c| {
                spawn(async move {
                    let stream = TcpStream::connect(addr).await?;
                    let mut total = 0;
                    for m in 0..MESSAGES {
                        let line = format!("client {c:03} message {m:03}\n");
                        stream.write_all(line.as_bytes()).await?;
                        let mut got = vec![0u8; line.len()];
                        let mut filled = 0;
                        while filled < got.len() {
                            match stream.read(&mut got[filled..]).await? {
                                0 => return Err(std::io::ErrorKind::UnexpectedEof.into()),
                                n => filled += n,
                            }
                        }
                        assert_eq!(got, line.as_bytes());
                        total += got.len();
                    }
                    Ok::<usize, std::io::Error>(total)
                })
            })
            .collect();

        let mut bytes = 0;
        for c in clients {
            bytes += c.await.expect("client panicked")?;
        }
        Ok::<usize, std::io::Error>(bytes)
    })?;

    let elapsed = start.elapsed();
    println!("{CLIENTS} clients x {MESSAGES} round trips = {} echoes, {bytes} bytes", CLIENTS * MESSAGES);
    println!("elapsed {} ms on a single thread", elapsed.as_millis());
    println!("{:?}", rt.stats());
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("this example needs Linux (epoll)");
}
```

```text
$ cargo run --release -p ch32-mini-runtime --example ex03_echo
400 clients x 100 round trips = 40000 echoes, 920000 bytes
elapsed 1240 ms on a single thread
Stats { tasks_spawned: 801, task_polls: 81059, reactor_turns: 808, io_events: 80806 }
```

서버 쪽 연결 400개, 클라이언트 400개, 그리고 받기 태스크 하나가 모두 하나의 스레드에서 동시에 진행되었습니다. 왕복 4만 번에 약 1.2초, 왕복 하나에 30µs 정도이며 대부분은 커널의 TCP 처리와 시스템 호출입니다. 통계를 보면 리액터는 808번만 돌았는데 이벤트는 8만 개였습니다. `epoll_wait` 한 번이 평균 100개의 준비된 소켓을 돌려준 것이며, 이것이 스레드마다 연결 하나를 맡기는 21장의 서버와 비교해 이벤트 기반 설계가 확장되는 이유입니다. 21장의 스레드 풀 서버로 연결 400개를 동시에 유지하려면 스레드 400개가 필요합니다.

연결 수를 400으로 정한 이유는 연결 하나에 fd가 두 개(클라이언트 쪽, 서버 쪽) 필요하고, 많은 리눅스 배포판의 기본 열린 파일 수 제한(`ulimit -n`)이 1024이기 때문입니다. 서버 프로그램이 수만 개의 연결을 다루려면 이 제한을 올려야 합니다.

### 통합 테스트

`code/ch32-mini-runtime/tests/runtime.rs`는 런타임의 성질을 하나씩 검증합니다. 몇 가지는 직접 만든 런타임에서 특히 틀리기 쉬운 부분을 겨냥합니다.

- `a_waker_can_be_called_from_another_thread`: 런타임이 시간 제한 없이 잠든 상태에서 다른 스레드가 Waker를 부르면 `eventfd`로 깨어나는지 확인합니다. `sleeping` 깃발 처리가 틀리면 이 테스트가 멈춥니다.
- `large_writes_wait_for_the_peer`: 8MiB를 한 번에 쓰게 해 소켓 버퍼가 가득 차는 `WouldBlock`과, 상대가 읽을 때 오는 `EPOLLOUT` 깨우기를 검증합니다.
- `connecting_to_a_closed_port_fails`: 논블로킹 `connect`의 `SO_ERROR` 경로가 `ConnectionRefused`를 돌려주는지 확인합니다.
- `dropping_the_runtime_drops_unfinished_tasks`: 32.4절의 Arc 순환을 끊었는지 확인합니다.
- `yield_now`로 두 태스크가 번갈아 실행되는지, 마감 순서대로 타이머가 끝나는지, 패닉이 `JoinHandle`로 전달되는지도 확인합니다.

## 32.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 메시지는 Rust 1.97의 실제 출력이며, `code/ch32-mini-runtime/src/mistakes.rs`의 문서 테스트가 검증합니다. 직접 만든 런타임이지만 Tokio를 쓸 때와 같은 메시지가 나옵니다. 바운드(`Send + 'static`)가 같기 때문입니다.

### 실수 1: Send가 아닌 값을 .await 너머로 들고 있기

```rust,ignore
spawn(async {
    let counter = Rc::new(1);
    yield_now().await;
    println!("{counter}");
});
```

```text
error: future cannot be sent between threads safely
   --> ch32-mini-runtime/examples/zz_m1.rs:6:9
    |
  6 | /         spawn(async {
  7 | |             let counter = Rc::new(1);
  8 | |             ch32_mini_runtime::yield_now().await;
  9 | |             println!("{counter}");
 10 | |         });
    | |__________^ future created by async block is not `Send`
    |
    = help: within `{async block@ch32-mini-runtime/examples/zz_m1.rs:6:15: 6:20}`, the trait `Send` is not implemented for `Rc<i32>`
note: future is not `Send` as this value is used across an await
   --> ch32-mini-runtime/examples/zz_m1.rs:8:44
    |
  7 |             let counter = Rc::new(1);
    |                 ------- has type `Rc<i32>` which is not `Send`
  8 |             ch32_mini_runtime::yield_now().await;
    |                                            ^^^^^ await occurs here, with `counter` maybe used later
note: required by a bound in `ch32_mini_runtime::spawn`
   --> ch32-mini-runtime/src/runtime.rs:233:17
    |
233 |     F: Future + Send + 'static,
    |                 ^^^^ required by this bound in `spawn`
```

(메시지를 수집할 때 쓴 임시 예제 파일의 경로가 그대로 남아 있으며, 마지막 `note`는 앞의 두 줄을 생략했습니다.) 28장에서 본 것처럼 `async` 블록은 `.await` 지점을 넘어 살아 있는 지역 변수를 상태 기계의 필드로 저장합니다. `counter`가 `.await` 너머에서 쓰이므로 퓨처가 `Rc`를 품게 되고, `Rc`는 `Send`가 아니므로 퓨처도 `Send`가 아닙니다. 메시지의 `note`가 정확히 어느 `.await`이 문제인지 짚어 줍니다. `Arc`를 쓰거나, `.await` 전에 `drop(counter)`로 버리거나, 블록 `{ }`으로 수명을 줄이면 됩니다. 23장의 함정 2에서 `MutexGuard`를 `.await` 너머로 들고 있던 것과 같은 원리입니다.

### 실수 2: 지역 변수를 빌리는 태스크 (E0373)

```rust,ignore
let names = vec!["a", "b"];
spawn(async {
    println!("{}", names.len());
});
```

```text
error[E0373]: async block may outlive the current function, but it borrows `names`, which is owned by the current function
 --> ch32-mini-runtime/examples/zz_m2.rs:6:15
  |
6 |         spawn(async {
  |               ^^^^^ may outlive borrowed value `names`
7 |             println!("{}", names.len());
  |                            ----- `names` is borrowed here
  |
  = note: async blocks are not executed immediately and must either take a reference or ownership of outside variables they use
help: to force the async block to take ownership of `names` (and any other referenced variables), use the `move` keyword
  |
6 |         spawn(async move {
  |                     ++++
```

`spawn`이 `'static`을 요구하므로 태스크는 지역 변수를 빌릴 수 없습니다. 18장의 `thread::spawn`과 같은 상황이며 해결책도 같습니다. `move`로 소유권을 옮기거나, 여러 태스크가 공유해야 하면 `Arc`로 감쌉니다. 18장의 `thread::scope`에 해당하는 "범위가 정해진 태스크"는 async에서는 안전하게 만들기 어려운 것으로 알려져 있습니다. 퓨처는 poll되지 않은 채 `mem::forget`될 수 있어, 범위가 끝나기 전에 태스크가 끝났다고 보장할 수 없기 때문입니다.

### 실수 3: 런타임 밖에서 spawn

```rust,ignore
fn main() {
    ch32_mini_runtime::spawn(async {}); // no block_on running on this thread
}
```

```text
this function must be called from within Runtime::block_on
```

실행 시간 패닉입니다. `spawn`은 스레드 지역 문맥에서 런타임을 찾으므로, `block_on` 밖이나 런타임이 없는 다른 스레드(예: `std::thread::spawn`으로 만든 스레드)에서 부르면 실패합니다. 런타임 밖에서 태스크를 만들려면 `Runtime::spawn`처럼 런타임을 명시적으로 받는 API를 씁니다. Tokio에서는 `Handle`을 복제해 다른 스레드로 넘깁니다.

### 실수 4(논리 오류): 태스크 안에서 블로킹

```rust,ignore
spawn(async {
    std::thread::sleep(Duration::from_millis(200)); // blocks the runtime thread
});
```

컴파일도 되고 경고도 없지만, 이 런타임에는 스레드가 하나뿐이므로 200ms 동안 **모든** 태스크와 리액터가 멈춥니다. `tests/quiz.rs`의 테스트는 10ms 타이머가 200ms가 지나서야 끝나는 것을 확인합니다. 블로킹 파일 I/O, CPU를 오래 쓰는 계산, 동기 락의 긴 대기도 마찬가지입니다. 비동기 대응 함수(`time::sleep`)를 쓰거나, 연습 문제 2의 `spawn_blocking`으로 별도 스레드에 넘깁니다. 다중 스레드 런타임인 Tokio에서도 워커 스레드 하나가 멈추면 그 스레드의 태스크들이 멈추므로, 23장에서 말한 "async 코드에서 블로킹하지 말라"는 규칙이 여기서 나옵니다.

### 실수 5(논리 오류): JoinHandle을 버리면 취소된다는 착각

`JoinHandle`을 기다리지 않고 해제해도 태스크는 계속 실행됩니다(분리). Tokio와 표준 스레드도 같습니다. 태스크를 멈추려면 Tokio의 `JoinHandle::abort`나 취소 토큰처럼 명시적인 장치가 필요합니다. 반대로 **퓨처**는 해제하면 즉시 취소됩니다. `spawn`하지 않고 `timeout`이나 `select!` 안에서 기다리던 퓨처는, 다른 쪽이 먼저 끝나면 다음 `.await` 지점에서 멈춘 채로 해제됩니다. 이 차이를 혼동하면 "취소했다고 생각한 작업이 계속 돌고" "계속 돌 줄 알았던 작업이 사라지는" 버그가 생깁니다.

## 32.8 설계 관점: 돌아보기

28장 끝의 표를 다시 보면서 이 장의 런타임과 Tokio를 비교해 봅시다.

| 구성 요소 | 28장 | 이 장 | Tokio |
|---|---|---|---|
| 실행 단위 | 퓨처 하나 | `spawn`된 태스크, `JoinHandle` | 같음 + `abort`, `JoinSet`, `LocalSet` |
| 스케줄링 | poll → park | 실행 큐 하나, 예산 128 | 워커 스레드마다 지역 큐 + 작업 훔치기, LIFO 슬롯 |
| Waker | 스레드 `unpark` | 태스크를 큐에 넣음 | 같음, 태스크 상태를 원자적 비트 필드 하나로 관리 |
| I/O | 없음 | epoll 엣지 트리거, tick | mio(epoll/kqueue/IOCP), 같은 tick 기법 |
| 타이머 | 타이머마다 스레드 | `BTreeMap` + `epoll_wait` 시간 제한 | 계층적 타이밍 휠 |
| 태스크 메모리 | 없음 | `Arc<Task>` + `Box<dyn Future>` 두 번 할당 | 헤더와 퓨처를 한 번에 할당, 손으로 쓴 vtable |
| 스레드 | 1 | 1 | 워커 N개 + 블로킹 풀 |

이 표에서 기억할 설계 원칙을 정리합니다.

**런타임은 정책이다.** `Future`와 `Waker`라는 표준 인터페이스 아래에서 스케줄링, 공정성, 스레드 수, 타이머 정밀도는 모두 런타임이 정하는 정책입니다. 단일 스레드 런타임은 락 경합이 없고 동작을 예측하기 쉬워 임베디드(embassy)와 일부 서버(monoio, glommio처럼 코어마다 런타임 하나를 두는 설계)에서 쓰입니다. 다중 스레드에 작업 훔치기를 하는 Tokio는 다양한 작업량에 무난한 범용 선택입니다. 라이브러리를 만든다면 특정 런타임에 묶이지 않도록, 런타임 기능(`spawn`, 타이머, 소켓)을 쓰는 부분을 얇게 분리하십시오.

**`unsafe`는 바닥에, 불변 조건은 타입에.** `unsafe`는 시스템 호출을 감싸는 `sys`와 `connect`에만 있고, 그 위의 리액터와 실행기는 안전한 Rust입니다. 해제 순서(필드 선언 순서), 한 번만 큐에 넣기(`queued` 깃발), 런타임 문맥(`EnterGuard`의 `Drop`) 같은 불변 조건은 타입과 RAII로 표현했습니다. 리뷰할 때 어디를 의심해야 하는지가 분명합니다.

**동시성 코드에는 관찰 장치를 둔다.** `Stats`는 몇 줄짜리 카운터지만, 불필요한 `eventfd` 깨우기를 찾아냈고, 예제마다 바쁜 대기가 없음을 숫자로 보여 주었습니다. 실제 런타임도 같은 이유로 `tokio-console`과 런타임 메트릭을 제공합니다.

**직접 만든 것을 실무에 쓰지 말고, 실무 도구를 이해하는 데 쓴다.** 이 런타임에는 다중 스레드도, 공정한 I/O 예산도, 시그널 처리도, 파일 I/O도, 정교한 오류 처리도 없습니다. 그러나 이제 Tokio 문서의 "블로킹하지 말라", "`Send`가 필요하다", "`JoinHandle`을 버려도 태스크는 돈다", "런타임 문맥 밖에서 부르지 말라" 같은 규칙이 **왜** 있는지 설명할 수 있습니다. 이것이 이 장의 목표였습니다.

## 요약

- async 런타임은 태스크, 실행 큐, 실행기, 리액터로 이루어진다. 실행기는 큐의 태스크를 poll하고, 할 일이 없으면 리액터의 `epoll_wait`에서 잠든다.
- `epoll`은 많은 fd의 준비를 한 번에 기다리게 하고, `eventfd`는 다른 스레드가 잠든 리액터를 깨우게 한다. 시스템 호출은 `cvt`, `OwnedFd`, SAFETY 주석을 갖춘 얇은 모듈에 가둔다.
- 엣지 트리거에서는 `WouldBlock`이 나올 때까지 연산하고 그때 준비 상태를 지운다. 지우는 사이에 온 이벤트를 잃지 않도록 tick을 비교한다. 준비 상태는 낙관적으로 시작한다.
- Waker는 `Wake` 트레이트로 만들며 태스크를 큐에 다시 넣는다. `queued` 깃발로 중복을 막고, poll 직전에 깃발을 내린다. 태스크는 런타임을 `Weak`로 가리킨다.
- 실행기는 예산으로 공정성을 지키고, "잠들려 한다" 깃발과 큐 확인을 `SeqCst`로 맞춰 잃어버린 깨우기를 막는다. Waker는 항상 락 밖에서 부른다.
- `spawn`은 스레드 지역 문맥에서 런타임을 찾고, `Send + 'static`을 요구하며, 패닉을 `catch_unwind`로 잡아 `JoinHandle`에 전달한다.
- 타이머는 정렬된 목록과 `epoll_wait`의 시간 제한으로 스레드 없이 구현한다. 리소스를 등록하는 퓨처는 `Drop`에서 등록을 취소한다. 퓨처의 해제가 곧 취소다.
- 비동기 소켓은 논블로킹 표준 소켓 + 리액터 등록이다. `connect`는 `EINPROGRESS` → 쓰기 가능 → `SO_ERROR` 순서로 완료를 확인한다. 등록 취소는 fd를 닫기 전에 한다.
- 런타임 종료 시 저장된 Waker를 버려 리액터와 태스크 사이의 `Arc` 순환을 끊는다.

## 퀴즈

**문제 1.** 이 장의 런타임에서 태스크가 `Pending`을 돌려줄 때, 태스크를 다시 실행 큐에 넣는 것은 누구일까요?

1. 실행기가 다음 순회에서 모든 태스크를 다시 poll한다.
2. 태스크가 기다리는 대상(소켓의 `ScheduledIo`, 타이머 목록, `JoinHandle`의 공유 상태 등)에 저장된 Waker가 불릴 때 `Task::wake`가 넣는다.
3. 리액터가 `epoll_wait`가 돌아올 때마다 모든 태스크를 넣는다.
4. 태스크가 스스로 1ms마다 다시 큐에 들어간다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 실행기는 깨워진 태스크만 poll합니다. 28장의 `join2`처럼 "모두 다시 poll"하는 방식은 태스크가 많아지면 대부분의 poll이 낭비이므로, Waker를 통해 깨어날 이유가 생긴 태스크만 큐에 넣습니다. 예제 32-2에서 태스크 10만 개가 각각 정확히 두 번만 poll된 것이 그 결과입니다.

</details>

**문제 2.** 다음 코드에서 `ticker` 태스크의 10ms 타이머는 언제 끝날까요?

```rust,ignore
let ticker = spawn(async { sleep(Duration::from_millis(10)).await; Instant::now() });
let blocker = spawn(async { std::thread::sleep(Duration::from_millis(200)) });
```

<details>
<summary>정답 보기</summary>

**약 200ms 뒤**입니다. 런타임 스레드가 하나뿐이고, `blocker`가 `std::thread::sleep`으로 그 스레드를 200ms 동안 막습니다. 그동안 리액터는 `epoll_wait`를 부를 수 없어 타이머 만료를 처리하지 못합니다. `tests/quiz.rs`에서 확인합니다. `time::sleep`을 쓰거나 블로킹 작업을 `spawn_blocking`으로 넘겨야 합니다.

</details>

**문제 3.** 다음 코드에서 `drop`한 태스크는 실행될까요?

```rust,ignore
rt.block_on(async {
    drop(spawn(async { sleep(Duration::from_millis(10)).await; println!("ran"); }));
    sleep(Duration::from_millis(50)).await;
});
```

<details>
<summary>정답 보기</summary>

**실행되어 `ran`을 출력합니다.** `JoinHandle`을 해제하면 결과를 받을 방법이 없어질 뿐, 태스크는 분리되어 계속 실행됩니다. 메인 퓨처가 50ms를 기다리는 동안 10ms 타이머가 끝납니다. 메인 퓨처가 바로 끝났다면 `block_on`이 돌아온 뒤 태스크는 다음 `block_on`까지 실행되지 않고, 런타임이 해제되면 함께 해제됩니다.

</details>

**문제 4.** `TcpStream`의 필드 순서를 `inner`(소켓), `registration` 순으로 바꾸면 어떤 문제가 생길까요?

<details>
<summary>정답 보기</summary>

필드는 선언 순서대로 해제되므로 소켓이 먼저 닫히고, 그다음 `Registration::drop`이 이미 닫힌 fd 번호로 `EPOLL_CTL_DEL`을 부릅니다. 대개는 `EBADF` 오류로 끝나지만(무시됨), 그 사이 다른 스레드가 같은 번호의 fd를 새로 열었다면 **그 fd의 등록**을 지울 수 있습니다. 또한 커널은 fd가 닫히면 epoll 등록을 자동으로 지우지만, 같은 파일을 가리키는 복제된 fd(`dup`)가 남아 있으면 지우지 않아 알림이 계속 올 수 있습니다. 등록 취소를 먼저 하는 것이 안전합니다.

</details>

**문제 5.** 실행기의 `park`에서 `sleeping` 깃발을 `Relaxed`로 읽고 쓰고, 큐가 `Mutex`가 아니라 잠금 없는 큐라면 어떤 일이 생길 수 있을까요?

<details>
<summary>정답 보기</summary>

31장 예제 31-2의 `(0, 0)` 결과가 생길 수 있습니다. 실행기의 "`sleeping = true` 쓰기 → 큐 확인"과 깨우는 쪽의 "큐에 넣기 → `sleeping` 읽기"가 서로 순서가 바뀌어, 실행기는 빈 큐를 보고 무한히 잠들고 깨우는 쪽은 `sleeping == false`를 보고 `eventfd`에 쓰지 않습니다. 태스크는 큐에 있는데 아무도 실행하지 않는 **잃어버린 깨우기**입니다. 두 연산을 `SeqCst`로 하면 단일한 전역 순서 덕분에 적어도 한쪽은 상대의 쓰기를 봅니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch32-mini-runtime/src/solutions.rs`에 있습니다.

### 연습 문제 1: timeout

`async fn timeout<F: Future>(duration: Duration, future: F) -> Result<F::Output, Elapsed>`를 만드십시오. 시간 안에 끝나면 `Ok`, 아니면 퓨처를 해제(취소)하고 `Err(Elapsed)`를 돌려줍니다. 시간이 지났을 때 내부 퓨처가 정말 해제되는지 테스트하십시오. 28장 연습 문제 3과 무엇이 다를까요?

<details>
<summary>정답 보기</summary>

```rust,ignore
struct Timeout<F> {
    future: Pin<Box<F>>, // boxed: Timeout is Unpin, no pin projection needed
    sleep: Sleep,
}

impl<F: Future> Future for Timeout<F> {
    type Output = Result<F::Output, Elapsed>;
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        if let Poll::Ready(v) = self.future.as_mut().poll(cx) {
            return Poll::Ready(Ok(v));
        }
        match Pin::new(&mut self.sleep).poll(cx) {
            Poll::Ready(()) => Poll::Ready(Err(Elapsed)),
            Poll::Pending => Poll::Pending,
        }
    }
}
```

두 퓨처를 같은 `cx`로 poll하므로 어느 쪽이 깨어나도 같은 태스크가 깨어납니다. 내부 퓨처를 먼저 poll해, 둘 다 준비되었을 때는 작업 결과를 우선합니다. `Elapsed`를 돌려주면 `Timeout`이 해제되면서 내부 퓨처도 해제되고, 내부 퓨처가 쥔 `Sleep`이나 소켓 등록도 각자의 `Drop`으로 정리됩니다. 테스트는 `Drop`에서 깃발을 세우는 값을 내부 퓨처에 넣어 확인합니다.

28장과 다른 점은 타이머가 스레드를 만들지 않고 리액터에 등록된다는 것, 그리고 `Box::pin`으로 핀 투영을 피했다는 것입니다. 할당 한 번을 감수하고 `unsafe`를 없앤 선택이며, 실무에서는 `pin-project-lite`로 할당 없이 같은 일을 합니다.

</details>

### 연습 문제 2: spawn_blocking

블로킹 함수 `f`를 별도의 OS 스레드에서 실행하고 그 결과를 기다리는 퓨처를 돌려주는 `spawn_blocking`을 만드십시오. 블로킹 작업이 도는 동안 다른 태스크가 계속 진행되는지 테스트하십시오.

<details>
<summary>정답 보기</summary>

`Arc<Mutex<(Option<T>, Option<Waker>)>>`를 스레드와 퓨처가 공유합니다. 스레드는 결과를 넣고 저장된 Waker를 **락을 푼 뒤에** 부르며, 퓨처는 결과가 없으면 Waker를 저장하고 `Pending`을 돌려줍니다. 28장의 `TimerFuture`와 같은 구조입니다.

이 연습의 핵심은 Waker가 **런타임 밖의 스레드**에서 불린다는 것입니다. 그 Waker는 태스크를 큐에 넣고, 런타임이 `epoll_wait`에서 잠들어 있다면 `sleeping` 깃발을 보고 `eventfd`로 깨웁니다. 32.4절의 `park` 설계가 없었다면 이 퓨처는 다른 이벤트가 우연히 런타임을 깨울 때까지 기다렸을 것입니다.

정답은 호출마다 스레드를 새로 만듭니다. Tokio의 `spawn_blocking`은 스레드 풀(기본 최대 512개)을 쓰고, 유휴 스레드를 일정 시간 뒤에 정리합니다. 21장의 스레드 풀을 여기에 연결해 보는 것도 좋은 연습입니다.

</details>

### 연습 문제 3: 밀리지 않는 주기 타이머

`interval(period)`와 `tick(&mut self).await`를 만드십시오. 틱 사이에 처리 시간이 걸려도 마감이 `period`의 정확한 배수로 유지되어야 합니다.

<details>
<summary>정답 보기</summary>

다음 마감을 "지금 + `period`"가 아니라 "이전 마감 + `period`"로 계산하고 `sleep_until`을 씁니다. 처리가 늦어 마감이 이미 지났다면 `sleep_until`은 즉시 끝나므로, 밀린 틱을 연달아 따라잡습니다. 테스트는 틱 사이에 5ms씩 블로킹해도 네 번째 틱의 마감이 첫 틱으로부터 정확히 `period * 4`임을 확인합니다.

Tokio의 `interval`은 밀린 틱을 어떻게 처리할지(`Burst`로 따라잡기, `Delay`로 간격 유지, `Skip`으로 건너뛰기)를 `MissedTickBehavior`로 고를 수 있게 합니다. 모니터링 수집기에는 `Skip`이, 일정한 개수의 작업을 보장해야 할 때는 `Burst`가 맞습니다. 정책이 여러 개라는 것을 아는 것이 중요합니다.

</details>

### 연습 문제 4 (도전, 정답 없음): 다중 스레드 실행기

`Runtime::new_multi_thread(n)`을 만들어, 워커 스레드 `n`개가 실행 큐를 공유하며 태스크를 실행하게 하십시오. 다음을 결정해야 합니다.

- 리액터는 누가 돌리는가? (예: `block_on`을 호출한 스레드가 리액터만 돌리고, 워커들은 `Condvar`로 큐를 기다린다.)
- Waker는 큐에 넣은 뒤 누구를 깨워야 하는가? 잠든 워커를 모두 깨우면 "몰려드는 무리(thundering herd)" 문제가 생긴다.
- 같은 태스크를 두 워커가 동시에 poll하지 않는다는 보장은 어디서 오는가? (지금의 `Task::future`의 `Mutex`가 그 역할을 하는가? `queued` 깃발과의 관계는?)
- 32.3절의 tick이 이제 실제로 필요해지는가?

완성하면 예제 32-3을 워커 1개, 2개, 4개로 측정해 보십시오. 코어 수보다 워커가 많을 때와, 태스크 대부분이 I/O를 기다릴 때 차이가 어떻게 나는지 관찰하면 Tokio가 워커마다 지역 큐를 두고 작업을 훔치는 이유를 체감할 수 있습니다. Tokio 블로그의 "Making the Tokio scheduler 10x faster"가 좋은 길잡이입니다.

## 더 읽을거리

- `epoll(7)`, `epoll_ctl(2)`, `eventfd(2)` 매뉴얼 페이지: 엣지 트리거의 규칙과 주의점이 자세히 정리되어 있습니다.
- `mio` 크레이트 소스: 이 장의 `sys`, `reactor`에 해당하는 이식 가능한 이벤트 루프입니다.
- Tokio 블로그 "Making the Tokio scheduler 10x faster"(2019): 작업 훔치기, LIFO 슬롯, 예산 설계의 배경입니다.
- Tokio 소스의 `runtime/io/scheduled_io.rs`: 이 장의 tick 기법의 원형입니다.
- `smol`과 `async-executor`, `async-io` 크레이트: 작고 읽기 쉬운 실무 런타임입니다. 이 장을 마친 뒤 처음 읽을 실제 런타임으로 좋습니다.
- Jon Gjengset, 『Rust for Rustaceans』의 비동기 프로그래밍 장과 그의 "Crust of Rust" 영상 시리즈
- 리눅스의 `io_uring`: 준비 알림(readiness) 대신 완료 알림(completion) 기반의 새 I/O 인터페이스입니다. `tokio-uring`, `monoio`, `glommio`가 이것을 씁니다. 버퍼 소유권을 커널에 넘기는 모델이 Rust의 빌림 규칙과 어떻게 충돌하고 해결되는지 보면, 이 장의 설계가 "준비 기반"이라는 하나의 선택이었음을 알 수 있습니다.

이것으로 본문을 마칩니다. 1장에서 `cargo new`로 시작해, 소유권과 트레이트를 거쳐, 마지막에는 운영체제의 이벤트 알림 위에 비동기 런타임을 세웠습니다. 부록에서는 운영체제 없이 Rust를 쓰는 `no_std`, 브라우저에서 Rust를 실행하는 WebAssembly, 그리고 이 책의 용어 대조표를 다룹니다.
