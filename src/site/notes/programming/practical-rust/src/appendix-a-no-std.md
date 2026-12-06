---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/appendix-a-no-std/","dg-note-properties":{}}
---


# 부록 A. no_std 입문

> **학습 목표**
>
> - `std`, `alloc`, `core`가 각각 무엇을 제공하고 무엇을 요구하는지 설명할 수 있다.
> - `#![no_std]` 라이브러리를 작성하고, 일반 `std` 프로그램과 테스트에서 함께 쓸 수 있다.
> - 힙 없이 고정 크기 자료 구조와 `core::fmt`로 일할 수 있다.
> - `no_std` 바이너리에 필요한 것(진입점, 패닉 처리기, C 런타임 함수)을 알고, 운영체제 위에서 표준 라이브러리 없이 도는 프로그램을 만들 수 있다.
> - 임베디드 Rust 생태계의 구성을 안다.

Rust의 표준 라이브러리는 파일, 스레드, 네트워크, 힙처럼 **운영체제가 제공하는 기능**을 전제로 합니다. 그런데 Rust는 운영체제가 없는 곳에서도 쓰입니다. 마이크로컨트롤러의 펌웨어, 운영체제 커널, 부트로더, 그리고 다음 부록의 WebAssembly 일부가 그렇습니다. 이런 곳을 위해 Rust는 표준 라이브러리를 세 층으로 나눠 두었습니다.

예제 코드는 `code/appa-no-std`(라이브러리)와 `code/appa-freestanding`(독립 실행형 프로그램)에 있습니다. 이 부록을 검증한 환경에는 임베디드 타깃(예: `thumbv7em-none-eabihf`)의 표준 라이브러리를 내려받을 수 없어, 마이크로컨트롤러용 빌드는 실행하지 못했습니다. 대신 리눅스 x86_64 위에서 `std`도 C 라이브러리도 쓰지 않는 프로그램을 만들어 `no_std`의 모든 요소를 직접 확인합니다.

## A.1 core, alloc, std

| 크레이트 | 제공하는 것 | 요구하는 것 |
|---|---|---|
| `core` | 기본 타입, `Option`/`Result`, 트레이트(`Iterator`, `Clone`, `Add` 등), 슬라이스와 `str` 메서드, `core::fmt`, `core::sync::atomic`, `core::cell`, `core::ptr`, `core::mem` | 아무것도 없음(메모리 복사 함수 몇 개만) |
| `alloc` | `Box`, `Vec`, `String`, `Rc`, `Arc`, `BTreeMap`, `format!` | 전역 할당자(`#[global_allocator]`) |
| `std` | `core`와 `alloc`의 전부를 다시 공개 + 파일, 스레드, `HashMap`, 시간, 네트워크, `println!`, 패닉 시 언와인딩 | 운영체제 |

`std::option::Option`과 `core::option::Option`은 **같은 타입**입니다. `std`는 `core`와 `alloc`의 내용을 다시 공개(re-export)할 뿐이므로, `no_std` 라이브러리가 돌려준 `Option`이나 `&str`을 `std` 프로그램이 그대로 받습니다. `HashMap`이 `alloc`에 없는 이유는 기본 해시 함수가 운영체제의 난수로 시드를 정하기 때문입니다(`hashbrown` 크레이트가 `no_std`용 해시맵을 제공합니다).

크레이트 맨 위에 `#![no_std]`를 쓰면 `std`의 프렐류드 대신 `core`의 프렐류드가 들어옵니다. `Vec`, `String`, `println!`이 사라지고, `core::`로 시작하는 경로만 남습니다.

## A.2 no_std 라이브러리 만들기

**목록 A-1** 크레이트 루트 (`code/appa-no-std/src/lib.rs`)

```rust,ignore
//! # 부록 A. no_std 입문
//!
//! 표준 라이브러리 없이 `core`(와 선택적으로 `alloc`)만으로 동작하는 라이브러리.
//! 마이크로컨트롤러, 운영체제 커널, 부트로더처럼 운영체제가 없는 곳에서 쓸 수 있다.
//!
//! 테스트할 때만 `std`를 쓴다. 테스트 하네스가 `std`(스레드, 출력, 패닉 처리)를 필요로 하기 때문이다.

#![cfg_attr(not(test), no_std)]
#![deny(unsafe_code)]

#[cfg(feature = "alloc")]
extern crate alloc;

pub mod command;
pub mod fmt_buf;
pub mod mistakes;
pub mod ring;
pub mod solutions;

#[cfg(feature = "alloc")]
pub mod history;
```

`#![cfg_attr(not(test), no_std)]`가 핵심입니다. 라이브러리 자체는 `no_std`로 빌드되지만, `cargo test`로 테스트할 때만 `std`를 씁니다. 테스트 하네스가 스레드, 출력, 패닉 붙잡기에 `std`를 쓰기 때문입니다. 이렇게 하면 운영체제가 없는 곳에 들어갈 코드를 평범한 개발 컴퓨터에서 테스트할 수 있습니다. 임베디드 개발에서 로직을 하드웨어와 분리해 호스트에서 테스트하는 가장 흔한 방법입니다.

### 힙 없이: 고정 크기 자료 구조

**목록 A-2** 링 버퍼 (`code/appa-no-std/src/ring.rs`)

```rust,ignore
//! 힙 없이 고정 크기 배열 위에 만든 링 버퍼. 센서 값의 최근 N개를 보관하는 식으로 쓴다.

/// 최대 `N`개를 담는 원형 버퍼. 가득 차면 가장 오래된 값을 덮어쓴다.
pub struct RingBuffer<T, const N: usize> {
    items: [Option<T>; N],
    head: usize, // index of the oldest item
    len: usize,
}

impl<T, const N: usize> RingBuffer<T, N> {
    /// `const fn`이므로 `static` 초기화에도 쓸 수 있다.
    pub const fn new() -> Self {
        assert!(N > 0, "capacity must be at least 1");
        RingBuffer { items: [const { None }; N], head: 0, len: 0 }
    }

    /// 값을 넣는다. 가득 차 있었다면 밀려난 가장 오래된 값을 돌려준다.
    pub fn push(&mut self, value: T) -> Option<T> {
        if self.len < N {
            self.items[(self.head + self.len) % N] = Some(value);
            self.len += 1;
            None
        } else {
            let old = self.items[self.head].replace(value);
            self.head = (self.head + 1) % N;
            old
        }
    }

    /// 가장 오래된 값을 꺼낸다.
    pub fn pop(&mut self) -> Option<T> {
        if self.len == 0 {
            return None;
        }
        let value = self.items[self.head].take();
        self.head = (self.head + 1) % N;
        self.len -= 1;
        value
    }

    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn is_full(&self) -> bool {
        self.len == N
    }

    /// 오래된 것부터 차례로 빌려 주는 이터레이터. 할당이 없다.
    pub fn iter(&self) -> impl Iterator<Item = &T> + '_ {
        (0..self.len).filter_map(move |i| self.items[(self.head + i) % N].as_ref())
    }
}

impl<T, const N: usize> Default for RingBuffer<T, N> {
    fn default() -> Self {
        Self::new()
    }
}

/// 정수 값의 이동 평균. 부동소수점 장치가 없는 칩을 생각해 정수로만 계산한다.
pub fn moving_average<const N: usize>(window: &RingBuffer<i32, N>) -> Option<i32> {
    if window.is_empty() {
        return None;
    }
    let sum: i64 = window.iter().map(|&v| i64::from(v)).sum();
    Some((sum / window.len() as i64) as i32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overwrites_the_oldest_when_full() {
        let mut r: RingBuffer<i32, 3> = RingBuffer::new();
        assert_eq!(r.push(1), None);
        r.push(2);
        r.push(3);
        assert!(r.is_full());
        assert_eq!(r.push(4), Some(1));
        assert_eq!(r.iter().copied().collect::<Vec<_>>(), [2, 3, 4]);
        assert_eq!(r.pop(), Some(2));
        assert_eq!(r.len(), 2);
    }

    #[test]
    fn average_of_the_window() {
        let mut r: RingBuffer<i32, 4> = RingBuffer::new();
        assert_eq!(moving_average(&r), None);
        for v in [10, 20, 30, 40, 50] {
            r.push(v);
        }
        assert_eq!(moving_average(&r), Some(35)); // (20 + 30 + 40 + 50) / 4
    }

    #[test]
    fn usable_in_a_static() {
        static EMPTY: RingBuffer<u8, 8> = RingBuffer::new();
        assert!(EMPTY.is_empty());
    }
}
```

`Vec` 대신 크기가 컴파일 시간에 정해진 배열(`[Option<T>; N]`)을 씁니다. 11장의 상수 제네릭(`const N: usize`)이 여기서 진가를 발휘합니다. 크기가 타입에 들어 있으므로 메모리 사용량이 컴파일 시간에 확정되고, 힙 할당이 실패할 일도 없습니다. 메모리가 수십 KB인 마이크로컨트롤러에서는 이것이 큰 장점입니다.

- `[const { None }; N]`: `Option<T>`는 `T`가 `Copy`가 아니면 `[None; N]`으로 만들 수 없습니다. 인라인 `const` 블록(Rust 1.79)은 "매번 이 상수 식을 새로 평가하라"는 뜻이라 `Copy`가 필요 없습니다.
- `const fn new`: `static` 변수의 초기값으로 쓸 수 있습니다. 운영체제가 없는 곳에서는 프로그램 시작 시 실행되는 초기화 코드가 없으므로, 전역 상태를 컴파일 시간 상수로 만들 수 있는 것이 중요합니다.
- `moving_average`는 부동소수점 대신 `i64`로 계산합니다. FPU가 없는 작은 칩에서 부동소수점은 소프트웨어로 흉내 내야 해서 느리고 코드도 커집니다.

### 힙 없이: 서식화

`format!`은 `String`을 만들므로 `alloc`이 필요하지만, `write!` 매크로와 `core::fmt::Write` 트레이트는 `core`에 있습니다. `write_str` 하나만 구현하면 고정 크기 버퍼에도, 직렬 포트에도, 화면에도 서식화된 출력을 쓸 수 있습니다.

**목록 A-3** 고정 크기 서식화 버퍼 (`code/appa-no-std/src/fmt_buf.rs`)

```rust,ignore
//! 고정 크기 버퍼에 `write!`로 서식화하기. `format!`과 `String`은 힙이 필요하지만, `core::fmt`는 필요 없다.

use core::fmt;

/// 최대 `N`바이트의 UTF-8 텍스트를 담는 버퍼.
pub struct FmtBuf<const N: usize> {
    buf: [u8; N],
    len: usize,
}

impl<const N: usize> FmtBuf<N> {
    pub const fn new() -> Self {
        FmtBuf { buf: [0; N], len: 0 }
    }

    pub fn as_str(&self) -> &str {
        // Only whole `&str`s are ever copied in (see write_str), so this cannot fail.
        core::str::from_utf8(&self.buf[..self.len]).unwrap_or("")
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.buf[..self.len]
    }

    pub fn clear(&mut self) {
        self.len = 0;
    }
}

impl<const N: usize> Default for FmtBuf<N> {
    fn default() -> Self {
        Self::new()
    }
}

impl<const N: usize> fmt::Write for FmtBuf<N> {
    /// 남은 공간이 모자라면 아무것도 쓰지 않고 `fmt::Error`를 돌려준다.
    /// 문자열을 중간에서 자르면 UTF-8 문자가 깨질 수 있기 때문이다.
    fn write_str(&mut self, s: &str) -> fmt::Result {
        let end = self.len.checked_add(s.len()).filter(|&e| e <= N).ok_or(fmt::Error)?;
        self.buf[self.len..end].copy_from_slice(s.as_bytes());
        self.len = end;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::fmt::Write;

    #[test]
    fn formats_without_allocation() {
        let mut b: FmtBuf<32> = FmtBuf::new();
        write!(b, "temp={}.{}C", 23, 5).unwrap();
        assert_eq!(b.as_str(), "temp=23.5C");
    }

    #[test]
    fn refuses_to_overflow_and_keeps_valid_utf8() {
        let mut b: FmtBuf<5> = FmtBuf::new();
        b.write_str("ab").unwrap();
        assert!(b.write_str("한글").is_err()); // 6 bytes do not fit in the 3 left
        assert_eq!(b.as_str(), "ab");
    }
}
```

공간이 모자랄 때 들어가는 만큼만 쓰지 않고 **전부 거부**하는 이유는 UTF-8 때문입니다. 3바이트짜리 한글 한 글자를 1바이트만 쓰면 버퍼가 유효하지 않은 UTF-8이 되고, `as_str`이 실패합니다. 이처럼 `no_std`에서는 `String`이 대신 해 주던 판단을 직접 해야 합니다.

### 힙 없이: 빌려 오는 파서

**목록 A-4** 명령 파서 (`code/appa-no-std/src/command.rs`)

```rust,ignore
//! 직렬 포트로 들어온 한 줄 명령을 해석한다. 결과는 입력을 빌리므로 할당이 없다.

/// 해석된 명령. `&'a str`은 입력 버퍼를 가리킨다.
#[derive(Debug, PartialEq, Eq)]
pub enum Command<'a> {
    Led { on: bool },
    Set { key: &'a str, value: i32 },
    Get { key: &'a str },
    Reset,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ParseError {
    Empty,
    UnknownCommand,
    MissingArgument,
    BadNumber,
    TrailingInput,
}

impl core::fmt::Display for ParseError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        let msg = match self {
            ParseError::Empty => "empty line",
            ParseError::UnknownCommand => "unknown command",
            ParseError::MissingArgument => "missing argument",
            ParseError::BadNumber => "bad number",
            ParseError::TrailingInput => "unexpected extra input",
        };
        f.write_str(msg)
    }
}

// core::error::Error is stable since Rust 1.81, so no_std errors can work with `?` and std code.
impl core::error::Error for ParseError {}

pub fn parse(line: &str) -> Result<Command<'_>, ParseError> {
    let mut words = line.split_ascii_whitespace();
    let cmd = match words.next().ok_or(ParseError::Empty)? {
        "led" => match words.next().ok_or(ParseError::MissingArgument)? {
            "on" => Command::Led { on: true },
            "off" => Command::Led { on: false },
            _ => return Err(ParseError::UnknownCommand),
        },
        "set" => {
            let key = words.next().ok_or(ParseError::MissingArgument)?;
            let value = words.next().ok_or(ParseError::MissingArgument)?;
            Command::Set { key, value: value.parse().map_err(|_| ParseError::BadNumber)? }
        }
        "get" => Command::Get { key: words.next().ok_or(ParseError::MissingArgument)? },
        "reset" => Command::Reset,
        _ => return Err(ParseError::UnknownCommand),
    };
    match words.next() {
        Some(_) => Err(ParseError::TrailingInput),
        None => Ok(cmd),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_commands() {
        assert_eq!(parse("led on"), Ok(Command::Led { on: true }));
        assert_eq!(parse("  set  speed -40 "), Ok(Command::Set { key: "speed", value: -40 }));
        assert_eq!(parse("get speed"), Ok(Command::Get { key: "speed" }));
        assert_eq!(parse("reset"), Ok(Command::Reset));
    }

    #[test]
    fn reports_errors() {
        assert_eq!(parse(""), Err(ParseError::Empty));
        assert_eq!(parse("fly"), Err(ParseError::UnknownCommand));
        assert_eq!(parse("set speed"), Err(ParseError::MissingArgument));
        assert_eq!(parse("set speed fast"), Err(ParseError::BadNumber));
        assert_eq!(parse("reset now"), Err(ParseError::TrailingInput));
    }
}
```

`Command<'a>`는 입력 문자열의 일부를 `&'a str`로 빌립니다(13장). 키를 `String`으로 복사하지 않으므로 할당이 필요 없습니다. `core::error::Error`는 Rust 1.81에서 안정화되어, `no_std` 라이브러리의 오류도 `std`의 `Box<dyn Error>`나 `?`와 함께 쓸 수 있습니다.

### alloc: 할당자만 있으면

`alloc` 기능을 켜면 `extern crate alloc;`으로 `alloc` 크레이트를 연결해 `Vec`과 `String`을 씁니다(`code/appa-no-std/src/history.rs`). `alloc`은 운영체제가 아니라 **할당자**만 요구합니다. 바이너리 쪽에서 `#[global_allocator]`로 할당자를 하나 지정하면 되며, 임베디드에서는 `embedded-alloc` 크레이트로 정해진 메모리 영역을 힙으로 씁니다. 연습 문제 4에서 가장 단순한 할당자를 만듭니다.

라이브러리는 이렇게 **기능 플래그(feature)** 로 층을 나누는 것이 관례입니다(19장). `serde`, `log`, `heapless` 같은 크레이트는 기본 기능에 `std`를 두고, `default-features = false`로 끄면 `no_std`로, `alloc` 기능을 켜면 힙을 쓰는 API가 추가되는 구성을 씁니다.

## A.3 no_std 바이너리: 무엇이 더 필요한가

라이브러리는 `#![no_std]` 한 줄로 충분하지만, **실행 파일**을 만들려면 `std`가 몰래 해 주던 일을 모두 직접 해야 합니다. 이것을 눈으로 보기 위해, 리눅스 위에서 돌지만 `std`도 C 라이브러리(`libc`)도 C 런타임(`crt1.o`)도 쓰지 않는 프로그램을 만듭니다.

**목록 A-5** 독립 실행형 프로그램 (`code/appa-freestanding/src/main.rs`)

```rust,ignore
//! 부록 A 예제: 운영체제 위에서 돌지만 표준 라이브러리도 C 라이브러리도 쓰지 않는 프로그램.
//! 리눅스 x86_64 전용. 실행: cd code/appa-freestanding && cargo run --release -- hello world

#![no_std]
#![no_main]

use core::arch::{asm, global_asm};
use core::ffi::{CStr, c_char};
use core::fmt::{self, Write};
use core::panic::PanicInfo;

mod mem;

// Exercise 4: with `--features heap`, a bump allocator over a static array serves `alloc`.
#[cfg(feature = "heap")]
extern crate alloc;

#[cfg(feature = "heap")]
#[global_allocator]
static HEAP: appa_no_std::solutions::bump::BumpAllocator<65536> = appa_no_std::solutions::bump::BumpAllocator::new();

use appa_no_std::command::{Command, parse};
use appa_no_std::fmt_buf::FmtBuf;
use appa_no_std::ring::{RingBuffer, moving_average};

// The kernel starts the process here, with no C runtime to set anything up.
// At entry, rsp points at argc, followed by the argv pointers, a null, envp, a null, ...
global_asm!(
    ".globl _start",
    "_start:",
    "xor ebp, ebp",   // the outermost frame: tells debuggers where the stack ends
    "mov rdi, rsp",   // first argument of rust_main: pointer to argc
    "and rsp, -16",   // the ABI requires a 16-byte aligned stack before `call`
    "call {main}",
    "ud2",            // rust_main never returns
    main = sym rust_main,
);

// ---------------------------------------------------------------------------
// System calls (x86_64 Linux ABI: number in rax, arguments in rdi, rsi, rdx; rcx and r11 clobbered)
// ---------------------------------------------------------------------------

const SYS_WRITE: usize = 1;
const SYS_EXIT_GROUP: usize = 231;

fn write(fd: usize, bytes: &[u8]) -> isize {
    let ret: isize;
    // SAFETY: write(2) only reads `bytes.len()` bytes from a valid slice; no Rust memory is written.
    unsafe {
        asm!(
            "syscall",
            inlateout("rax") SYS_WRITE as isize => ret,
            in("rdi") fd,
            in("rsi") bytes.as_ptr(),
            in("rdx") bytes.len(),
            lateout("rcx") _,
            lateout("r11") _,
            options(nostack, readonly),
        );
    }
    ret
}

fn exit(code: i32) -> ! {
    // SAFETY: exit_group(2) ends the process and never returns.
    unsafe { asm!("syscall", in("rax") SYS_EXIT_GROUP, in("rdi") code, options(noreturn, nostack)) }
}

/// 표준 출력(fd 1) 또는 표준 오류(fd 2). `core::fmt::Write`만 구현하면 `write!`를 쓸 수 있다.
struct Fd(usize);

impl Write for Fd {
    fn write_str(&mut self, s: &str) -> fmt::Result {
        let mut rest = s.as_bytes();
        while !rest.is_empty() {
            match write(self.0, rest) {
                n if n > 0 => rest = &rest[n as usize..],
                -4 => continue, // EINTR
                _ => return Err(fmt::Error),
            }
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// The program
// ---------------------------------------------------------------------------

/// # Safety
/// Called only from `_start` with the initial stack pointer laid out by the kernel.
unsafe extern "C" fn rust_main(stack: *const usize) -> ! {
    // SAFETY: the kernel guarantees argc at the top of the stack, then argc valid pointers to
    // NUL-terminated strings that live for the whole process.
    let args = unsafe {
        let argc = *stack;
        let argv = stack.add(1).cast::<*const c_char>();
        core::slice::from_raw_parts(argv, argc)
    };

    let mut out = Fd(1);
    let _ = writeln!(out, "hello from a freestanding Rust program ({} args)", args.len());
    for (i, &arg) in args.iter().enumerate() {
        // SAFETY: see above.
        let arg = unsafe { CStr::from_ptr(arg) };
        let _ = writeln!(out, "  argv[{i}] = {}", arg.to_str().unwrap_or("<not UTF-8>"));
    }

    // The no_std library works here exactly as it does under std.
    let mut window: RingBuffer<i32, 4> = RingBuffer::new();
    for sample in [20, 22, 21, 25, 30, 28] {
        window.push(sample);
    }
    let mut line: FmtBuf<64> = FmtBuf::new();
    let _ = write!(line, "moving average of the last {}: {:?}", window.len(), moving_average(&window));
    let _ = writeln!(out, "{}", line.as_str());

    for input in ["set speed 40", "led blink"] {
        match parse(input) {
            Ok(Command::Set { key, value }) => {
                let _ = writeln!(out, "parsed: set {key} = {value}");
            }
            Ok(other) => {
                let _ = writeln!(out, "parsed: {other:?}");
            }
            Err(e) => {
                let _ = writeln!(out, "error in {input:?}: {e}");
            }
        }
    }

    #[cfg(feature = "heap")]
    {
        use alloc::{format, string::String, vec::Vec};
        let mut history = appa_no_std::history::History::new(2);
        for line in ["led on", "get speed", "reset"] {
            history.record(line);
        }
        let quoted: Vec<String> = history.lines().iter().map(|l| format!("<{l}>")).collect();
        let _ = writeln!(out, "heap: history {quoted:?}, {} bytes used", HEAP.used());
    }

    if args.len() > 1 && args[1..].iter().any(|&a| unsafe { CStr::from_ptr(a) } == c"panic") {
        panic!("requested by the command line");
    }
    exit(0)
}

/// `no_std` 바이너리는 패닉 처리기를 직접 정의해야 한다. 여기서는 메시지를 출력하고 끝낸다.
#[panic_handler]
fn panic(info: &PanicInfo) -> ! {
    let _ = writeln!(Fd(2), "panic: {info}");
    exit(101)
}
```

### 진입점

평소의 Rust 프로그램은 `main`에서 시작하는 것처럼 보이지만, 실제로는 C 런타임의 `_start`가 먼저 실행되어 스택과 인수를 정리하고, `std`의 런타임이 패닉 처리, 표준 입출력, 스레드 지역 저장소를 준비한 뒤에 `main`을 부릅니다. `#![no_main]`은 "그런 `main`이 없다"는 선언이고, 진입점 `_start`는 우리가 `global_asm!`으로 직접 씁니다. 커널은 프로세스를 시작할 때 스택 꼭대기에 `argc`, 그 위에 `argv` 포인터들을 놓아 두므로, 스택 포인터를 첫 번째 인수로 `rust_main`에 넘깁니다. x86_64 호출 규약은 `call` 직전에 스택이 16바이트로 정렬되어 있기를 요구하므로 `and rsp, -16`으로 맞춥니다. 이 정렬을 빼먹으면 정렬된 SSE 명령을 쓰는 코드에서 가끔 프로그램이 죽는 찾기 어려운 버그가 됩니다.

### 시스템 호출

출력과 종료는 `asm!`으로 커널에 직접 요청합니다. x86_64 리눅스에서는 시스템 호출 번호를 `rax`에, 인수를 `rdi`, `rsi`, `rdx`에 넣고 `syscall` 명령을 실행하며, 커널은 `rcx`와 `r11`을 덮어씁니다. `asm!`의 `lateout("rcx") _`는 그 사실을 컴파일러에 알려 줍니다. `Fd`가 `core::fmt::Write`를 구현하므로 그 위에서 `writeln!`이 동작합니다. `std`의 `println!`도 결국 이렇게 `write` 시스템 호출을 부르며, 그 위에 버퍼링과 락을 더한 것입니다.

### 패닉 처리기

`no_std` 바이너리는 `#[panic_handler]`로 패닉이 일어났을 때 할 일을 정해야 합니다. 이 함수는 `-> !`이므로 돌아올 수 없습니다. 여기서는 메시지를 표준 오류에 쓰고 종료 코드 101로 끝냅니다(101은 `std`의 패닉 종료 코드와 같습니다). 임베디드에서는 보통 `panic-halt`(무한 루프), `panic-probe`(디버거로 메시지 전송), 또는 칩을 재시작하는 처리기를 고릅니다.

`Cargo.toml`에는 `panic = "abort"`를 둡니다. 언와인딩은 스택을 거슬러 올라가며 소멸자를 실행하는 복잡한 런타임 지원(`eh_personality`)이 필요한데, 그것은 `std`에만 있습니다. 프로필 설정은 워크스페이스 전체에 적용되므로, 이 크레이트는 `code/Cargo.toml`의 `exclude`로 워크스페이스에서 빼고 자신의 `[workspace]`를 가집니다.

### 링커 설정과 C 런타임 함수

`.cargo/config.toml`에서 링커에 `-nostdlib`(C 라이브러리와 C 런타임을 연결하지 않음), `-static`(실행 시간에 불러올 것이 없음), 그리고 `relocation-model=static`(재배치가 필요 없는 일반 실행 파일)을 지정합니다. 위치 독립 실행 파일(PIE)은 시작할 때 누군가 주소를 고쳐 줘야 하는데, 그 일을 하던 C 런타임이 없기 때문입니다.

이 상태로 처음 빌드했을 때 링커는 다음 오류를 냈습니다.

```text
rust-lld: error: undefined symbol: strlen
rust-lld: error: undefined symbol: memcpy
rust-lld: error: undefined symbol: rust_eh_personality
```

(실제 출력에서 각 오류 아래의 참조 위치 줄은 생략했습니다.) 세 가지 모두 `no_std`의 중요한 사실을 알려 줍니다.

- **`memcpy`, `memset`, `memcmp`**: 컴파일러는 큰 값의 복사나 배열 초기화를 이 C 함수 호출로 바꿉니다. `core`는 이 함수들이 어딘가에 있다고 가정합니다. 보통은 C 라이브러리가, 임베디드 타깃에서는 `compiler_builtins` 크레이트가 제공합니다.
- **`strlen`**: `CStr::from_ptr`이 문자열 길이를 셀 때 부릅니다.
- **`rust_eh_personality`**: `rustup`으로 받은 `core`는 언와인딩을 지원하도록 **미리 컴파일되어** 있어서, `panic = "abort"`로 빌드해도 그 해제 정보 표가 이 심볼을 참조합니다. 실제로는 호출되지 않으므로 빈 함수를 둡니다. 임베디드 타깃용 `core`는 처음부터 `abort`로 컴파일되어 있어 이 문제가 없습니다.

**목록 A-6** C 런타임 함수 (`code/appa-freestanding/src/mem.rs`)

```rust,ignore
//! 컴파일러가 호출하는 C 함수들. 보통은 C 라이브러리가 제공하지만, 여기에는 C 라이브러리가 없다.
//!
//! 루프로 쓰면 LLVM이 그 루프를 다시 `memcpy` 호출로 바꿔 무한 재귀가 될 수 있으므로,
//! x86의 문자열 명령(`rep movsb` 등)으로 직접 구현한다.

use core::arch::asm;
use core::ffi::{c_char, c_int};

/// # Safety
/// Same contract as C's memcpy: valid, non-overlapping regions of `n` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn memcpy(dest: *mut u8, src: *const u8, n: usize) -> *mut u8 {
    // SAFETY: the caller guarantees both regions are valid for n bytes. The direction flag is
    // clear on function entry (System V ABI), so rep movsb copies forwards.
    unsafe {
        asm!("rep movsb", inout("rdi") dest => _, inout("rsi") src => _, inout("rcx") n => _, options(nostack, preserves_flags));
    }
    dest
}

/// # Safety
/// Same contract as C's memmove: valid regions of `n` bytes that may overlap.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn memmove(dest: *mut u8, src: *const u8, n: usize) -> *mut u8 {
    if (dest as usize) <= (src as usize) || (dest as usize) >= (src as usize).wrapping_add(n) {
        // SAFETY: copying forwards is correct when dest is below src or the regions do not overlap.
        return unsafe { memcpy(dest, src, n) };
    }
    // SAFETY: dest overlaps the end of src, so copy backwards (direction flag set, then cleared
    // again as the ABI requires).
    unsafe {
        asm!(
            "std",
            "rep movsb",
            "cld",
            inout("rdi") dest.add(n - 1) => _,
            inout("rsi") src.add(n - 1) => _,
            inout("rcx") n => _,
            options(nostack),
        );
    }
    dest
}

/// # Safety
/// Same contract as C's memset.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn memset(s: *mut u8, c: c_int, n: usize) -> *mut u8 {
    // SAFETY: the caller guarantees the region is valid for n bytes.
    unsafe {
        asm!("rep stosb", inout("rdi") s => _, inout("rcx") n => _, in("al") c as u8, options(nostack, preserves_flags));
    }
    s
}

/// # Safety
/// Same contract as C's memcmp.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn memcmp(a: *const u8, b: *const u8, n: usize) -> c_int {
    for i in 0..n {
        // SAFETY: the caller guarantees both regions are valid for n bytes.
        let (x, y) = unsafe { (core::ptr::read_volatile(a.add(i)), core::ptr::read_volatile(b.add(i))) };
        if x != y {
            return c_int::from(x) - c_int::from(y);
        }
    }
    0
}

/// # Safety
/// Same contract as C's bcmp (equality only).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bcmp(a: *const u8, b: *const u8, n: usize) -> c_int {
    // SAFETY: forwarded contract.
    unsafe { memcmp(a, b, n) }
}

/// # Safety
/// `s` must point to a NUL-terminated string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn strlen(s: *const c_char) -> usize {
    let mut n = 0;
    // SAFETY: the caller guarantees a terminating NUL, so every byte up to it is readable.
    while unsafe { core::ptr::read_volatile(s.add(n)) } != 0 {
        n += 1;
    }
    n
}

/// 미리 컴파일된 `core`는 언와인딩을 지원하도록 빌드되어 있어, 해제 정보 표가 이 심볼을 참조한다.
/// `panic = "abort"`에서는 절대 호출되지 않으므로 빈 함수로 링커를 만족시킨다.
#[unsafe(no_mangle)]
pub extern "C" fn rust_eh_personality() {}

/// 미리 컴파일된 `alloc`에는 언와인딩 경로가 남아 있어 이 함수를 참조한다(`heap` 기능에서만).
/// `panic = "abort"`에서는 호출되지 않는다.
#[cfg(feature = "heap")]
#[unsafe(no_mangle)]
pub extern "C" fn _Unwind_Resume() -> ! {
    loop {}
}
```

`memcpy`를 평범한 Rust 반복문으로 쓰면 안 됩니다. LLVM은 바이트를 하나씩 복사하는 반복문을 알아보고 `memcpy` 호출로 바꾸는 최적화를 하므로, `memcpy` 안의 반복문이 `memcpy`를 부르는 무한 재귀가 될 수 있습니다. 그래서 x86의 문자열 명령(`rep movsb`, `rep stosb`)을 쓰고, 비교 함수는 `read_volatile`로 그런 변환을 막았습니다.

### 실행

```text
$ cd code/appa-freestanding
$ cargo build --release
$ ./target/release/appa-freestanding hello world
hello from a freestanding Rust program (3 args)
  argv[0] = ./target/release/appa-freestanding
  argv[1] = hello
  argv[2] = world
moving average of the last 4: Some(26)
parsed: set speed = 40
error in "led blink": unknown command
$ ./target/release/appa-freestanding panic; echo "exit code $?"
hello from a freestanding Rust program (2 args)
  argv[0] = ./target/release/appa-freestanding
  argv[1] = panic
moving average of the last 4: Some(26)
parsed: set speed = 40
error in "led blink": unknown command
panic: panicked at src/main.rs:144:9:
requested by the command line
exit code 101
$ file target/release/appa-freestanding
target/release/appa-freestanding: ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, BuildID[sha1]=ae25eda2ca34f21581847a9ba19b89fb00a219c9, not stripped
```

같은 `no_std` 라이브러리의 링 버퍼, 서식화 버퍼, 파서가 `std` 테스트에서와 똑같이 동작합니다. 실행 파일은 정적으로 연결된 33,032바이트이고, 심볼을 지우면(`strip`) 26,296바이트입니다. 비교를 위해 인수를 출력하기만 하는 `std` 프로그램을 같은 환경에서 릴리스 빌드했더니 450,320바이트(심볼을 지우면 346,288바이트)였고, 그나마 C 라이브러리는 동적으로 연결된 상태입니다. `ldd`로 확인하면 "not a dynamic executable", 즉 C 라이브러리를 포함해 아무것도 불러오지 않습니다.

## A.4 임베디드 Rust 생태계 둘러보기

마이크로컨트롤러에서 위의 요소들은 생태계의 크레이트가 맡습니다.

| 층 | 역할 | 대표 크레이트 |
|---|---|---|
| 타깃 | 명령어 집합과 ABI | `thumbv6m-none-eabi`(Cortex-M0), `thumbv7em-none-eabihf`(Cortex-M4F), `riscv32imac-unknown-none-elf` |
| 런타임 | 진입점, 벡터 테이블, 메모리 초기화(A.3의 `_start`) | `cortex-m-rt`, `riscv-rt` |
| 주변 장치 접근(PAC) | 칩의 레지스터를 타입으로(SVD 파일에서 생성) | `stm32f4`, `nrf52840-pac`, `rp2040-pac` |
| 하드웨어 추상화(HAL) | GPIO, UART, SPI, I2C를 안전한 API로 | `stm32f4xx-hal`, `nrf-hal`, `rp2040-hal` |
| 공통 트레이트 | 드라이버가 칩에 상관없이 동작하게 | `embedded-hal` 1.0, `embedded-io` |
| 실행 모델 | 인터럽트 기반 동시성, async | RTIC, Embassy |
| 도구 | 플래시, 디버깅, 로그 | `probe-rs`, `defmt` |

- **`embedded-hal`** 은 "SPI 버스", "출력 핀" 같은 트레이트를 정의합니다. 온도 센서 드라이버를 이 트레이트로만 작성하면 STM32에서도 nRF에서도 라즈베리 파이 Pico에서도 쓸 수 있습니다. 12장의 트레이트 설계가 하드웨어 수준에서 쓰이는 사례입니다.
- **타입 상태 패턴**(22장)이 HAL에서 널리 쓰입니다. 핀을 출력 모드로 바꾸면 `Pin<Output>` 타입이 되어, 입력 모드인 핀에 `set_high`를 부르는 실수가 컴파일 오류가 됩니다.
- **Embassy**는 28장과 32장에서 만든 것과 같은 구조의 async 실행기를 `no_std`로 제공합니다. 리액터 대신 하드웨어 인터럽트가 Waker를 부르고, 할 일이 없으면 CPU를 저전력 상태로 재웁니다(`wfi` 명령). 태스크는 힙 없이 정적 메모리에 놓입니다.
- **`heapless`** 는 이 부록의 링 버퍼, `StackVec`, `FmtBuf`의 실무 버전(`Deque`, `Vec`, `String`)을 제공합니다.

새 칩으로 시작할 때는 `rustup target add thumbv7em-none-eabihf`로 타깃을 설치하고, 칩 제조사별 HAL의 예제 프로젝트(또는 `cargo generate`의 템플릿)에서 출발하는 것이 가장 빠릅니다.

## A.5 흔한 실수와 컴파일러 메시지 읽기

이 절의 메시지는 Rust 1.97의 실제 출력이며, `code/appa-no-std/src/mistakes.rs`의 문서 테스트가 검증합니다.

### 실수 1: std의 매크로 사용

```rust,ignore
#![no_std]
pub fn greet(name: &str) {
    println!("hello, {name}");
}
```

```text
error: cannot find macro `println` in this scope
 --> src/lib.rs:3:5
  |
3 |     println!("hello, {name}");
  |     ^^^^^^^
```

`println!`은 표준 출력이라는 운영체제 기능을 쓰므로 `std`에만 있습니다. 출력할 곳(직렬 포트, 디버거, 화면)을 `core::fmt::Write`로 추상화해 `writeln!(out, ...)`을 쓰거나, 임베디드에서는 `defmt`나 `log` 크레이트의 매크로를 씁니다. `format!`, `vec!`도 `alloc`이 필요합니다.

### 실수 2: alloc 없이 Vec 사용

```rust,ignore
#![no_std]
pub fn names() -> Vec<&'static str> {
    Vec::new()
}
```

```text
error[E0425]: cannot find type `Vec` in this scope
 --> src/lib.rs:2:19
  |
2 | pub fn names() -> Vec<&'static str> {
  |                   ^^^ not found in this scope

error[E0433]: cannot find type `Vec` in this scope
 --> src/lib.rs:3:5
  |
3 |     Vec::new()
  |     ^^^ use of undeclared type `Vec`
```

`no_std`의 프렐류드에는 `Vec`이 없습니다. 힙이 정말 필요한지 먼저 생각해 보십시오. 최대 개수가 정해져 있다면 배열이나 `heapless::Vec`이 낫습니다. 힙이 필요하다면 실수 3처럼 `alloc`을 연결합니다. (타입 위치의 오류 코드는 Rust 1.85에서는 E0412로 나옵니다.)

### 실수 3: extern crate alloc 빠뜨림

```rust,ignore
#![no_std]
use alloc::vec::Vec;
```

```text
error[E0433]: cannot find module or crate `alloc` in this scope
 --> src/lib.rs:2:5
  |
2 | use alloc::vec::Vec;
  |     ^^^^^ use of unresolved module or unlinked crate `alloc`
  |
  = help: add `extern crate alloc` to use the `alloc` crate
```

2018 에디션부터 대부분의 `extern crate`가 필요 없어졌지만, `alloc`은 예외입니다. `std`처럼 자동으로 연결되지 않으므로 크레이트 루트에 `extern crate alloc;`을 씁니다. 메시지의 `help`가 정확히 알려 줍니다.

### 실수 4: 패닉 처리기가 없는 no_std 바이너리

```rust,ignore
#![no_std]
#![no_main]
```

```text
error: `#[panic_handler]` function required, but not found
```

`no_std` **바이너리**에서만 나는 오류입니다(라이브러리는 최종 바이너리가 처리기를 제공한다고 가정합니다). `#[panic_handler]` 함수를 직접 쓰거나 `panic-halt` 같은 크레이트를 연결합니다. 처리기는 프로그램 전체에 정확히 하나여야 하므로, 라이브러리가 처리기를 정의하면 그 라이브러리를 쓰는 모든 바이너리와 충돌합니다. 처리기는 바이너리에 두십시오.

### 실수 5(논리 오류): 의존성이 몰래 std를 켬

여러분의 크레이트가 `no_std`여도 의존성 하나가 `std`를 쓰면 임베디드 타깃에서 `can't find crate for std` 오류가 납니다. 많은 크레이트가 `std` 기능을 기본으로 켜 두므로, `Cargo.toml`에서 `default-features = false`로 꺼야 합니다. 더 까다로운 것은 Cargo의 **기능 통합**입니다. 개발 의존성이나 빌드 의존성이 같은 크레이트의 `std` 기능을 켜면, 해결자 버전 1에서는 일반 빌드에도 그 기능이 켜졌습니다. 이 책의 워크스페이스는 해결자 3(2024 에디션 기본, 의존성 종류별로 기능을 분리하는 버전 2의 동작 포함)을 쓰므로 이 문제가 줄어듭니다. 확실히 하려면 `cargo build --target thumbv7em-none-eabihf`처럼 실제 `no_std` 타깃으로 빌드하는 CI 작업을 두는 것이 가장 확실합니다.

## 요약

- `core`는 아무것도 요구하지 않고, `alloc`은 할당자를, `std`는 운영체제를 요구한다. `std`는 앞의 둘을 다시 공개하므로 타입은 서로 호환된다.
- `#![cfg_attr(not(test), no_std)]`로 라이브러리는 `no_std`로, 테스트는 `std`로 빌드해 호스트에서 테스트한다. `std`/`alloc` 지원은 기능 플래그로 나눈다.
- 힙 없이 일하려면 상수 제네릭 배열, `const fn`, `core::fmt::Write`, 입력을 빌리는 타입을 쓴다.
- `no_std` 바이너리에는 진입점(`#![no_main]`과 런타임), `#[panic_handler]`, `panic = "abort"`, 그리고 `memcpy` 같은 C 런타임 함수가 필요하다. 임베디드 타깃에서는 `cortex-m-rt`와 `compiler_builtins`가 이것을 맡는다.
- 임베디드 생태계는 PAC → HAL → `embedded-hal` 트레이트 → 드라이버로 층을 이루며, RTIC과 Embassy가 동시성 모델을 제공한다.

## 퀴즈

**문제 1.** 다음 중 `#![no_std]` 라이브러리에서 `alloc` 없이 쓸 수 있는 것을 모두 고르십시오.

1. `core::fmt::Write`와 `write!`
2. `String`
3. `Option::map`
4. `core::sync::atomic::AtomicU32`
5. `format!`

<details>
<summary>정답 보기</summary>

**1, 3, 4번**입니다. 서식화 트레이트와 매크로, `Option`, 원자적 타입은 모두 `core`에 있습니다. `String`과 `format!`은 힙이 필요하므로 `alloc`이 있어야 합니다. 단, `AtomicU32`는 그 크기의 원자적 명령을 지원하는 타깃에서만 존재합니다(Cortex-M0에는 비교 후 교환 명령이 없어 `compare_exchange`가 없습니다).

</details>

**문제 2.** `#![no_std]` 라이브러리의 테스트에서 `vec![1, 2, 3]`과 `assert_eq!`를 쓸 수 있는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

`#![cfg_attr(not(test), no_std)]` 때문에 테스트 빌드에서는 `no_std`가 적용되지 않고 `std`의 프렐류드가 들어오기 때문입니다. 라이브러리 코드 자체는 `no_std`로 컴파일될 때 `std`를 쓰면 오류가 나므로, 테스트에서만 `std`를 쓰는 것은 안전합니다. (`assert_eq!`는 `core`에도 있습니다.)

</details>

**문제 3.** A.3절의 독립 실행형 프로그램에서 `memcpy`를 다음처럼 쓰면 어떤 문제가 생길 수 있을까요?

```rust,ignore
#[unsafe(no_mangle)]
pub unsafe extern "C" fn memcpy(dest: *mut u8, src: *const u8, n: usize) -> *mut u8 {
    for i in 0..n {
        unsafe { *dest.add(i) = *src.add(i) };
    }
    dest
}
```

<details>
<summary>정답 보기</summary>

최적화 단계에서 LLVM이 이 반복문을 "바이트 복사 반복문"으로 알아보고 `memcpy` 호출로 바꿀 수 있습니다. 그러면 `memcpy`가 자기 자신을 부르는 무한 재귀가 되어 스택이 넘칩니다. `compiler_builtins` 크레이트는 크레이트 전체에 `#![no_builtins]`를 붙여 이 변환을 막으며, 이 부록에서는 `rep movsb` 명령이나 `read_volatile`로 피했습니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/appa-no-std/src/solutions.rs`에 있습니다.

### 연습 문제 1: 스택 위의 Vec

최대 `N`개를 담는 `StackVec<T, N>`을 만드십시오. `push`는 가득 차면 `Err(value)`를 돌려주고, `pop`과 `as_slice`를 제공하며, `Deref<Target = [T]>`로 슬라이스 메서드를 쓸 수 있게 합니다. `unsafe` 없이 만들려면 `T`에 어떤 제약이 필요할까요?

<details>
<summary>정답 보기</summary>

`T: Copy + Default`로 제한하면 `[T::default(); N]`으로 배열을 채우고 `as_slice`에서 `&self.items[..self.len]`을 돌려줄 수 있습니다. 제약 없이 만들려면 `[MaybeUninit<T>; N]`과 `unsafe`가 필요하며(27장), `heapless::Vec`이 그렇게 구현되어 있습니다. `push`가 `Result`를 돌려주는 것은 "실패할 수 있다"를 타입으로 드러내는 설계입니다. `std`의 `Vec::push`는 할당이 실패하면 프로그램을 중단하지만, 메모리가 정해진 환경에서는 호출자가 가득 찬 경우를 처리해야 합니다.

</details>

### 연습 문제 2: 부동소수점 없이 소수 읽기

`"23.5"`, `"-0.25"`, `"7"` 같은 문자열을 1/100 단위의 `i32`로 읽는 `parse_centi`를 만드십시오(23.5 → 2350). 셋째 자리부터는 버리고, 잘못된 입력과 오버플로는 `None`입니다.

<details>
<summary>정답 보기</summary>

부호를 떼고 `split_once('.')`로 정수부와 소수부를 나눈 뒤, 모든 자리가 숫자인지 확인하고, 정수부의 자리와 소수부의 처음 두 자리(모자라면 `0`으로 채움)를 `checked_mul(10)`과 `checked_add`로 누적합니다. `checked_*`가 `None`을 돌려주면 `?`로 바로 끝나므로 오버플로 처리가 간단합니다. 센서 값이나 금액처럼 소수점 아래 자릿수가 정해진 값은 이렇게 고정소수점 정수로 다루는 것이 FPU 없는 칩에서도, 반올림 오차가 문제 되는 금융 계산에서도 흔한 방법입니다.

</details>

### 연습 문제 3: Command를 다시 문자열로

`Command`에 `core::fmt::Display`를 구현해, `parse`의 결과를 다시 같은 문자열로 출력하게 하십시오. 모든 명령에 대해 "파싱 → 출력 → 다시 파싱"이 같은 값을 내는지 테스트하십시오.

<details>
<summary>정답 보기</summary>

`match`로 각 변형을 `write!(f, "set {key} {value}")`처럼 출력합니다. `Display`는 `core::fmt`에 있으므로 `no_std`에서 구현할 수 있고, 이 구현만 있으면 `std` 쪽에서는 `to_string()`과 `format!`이, `no_std` 쪽에서는 `FmtBuf`에 대한 `write!`가 모두 동작합니다. 왕복 테스트(round-trip test)는 파서와 출력기를 함께 검증하는 간단하고 강력한 방법이며, 20장의 속성 기반 테스트로 확장하기에도 좋습니다.

</details>

### 연습 문제 4 (도전): 범프 할당자

정적 배열에서 앞으로만 잘라 주는 `BumpAllocator<N>`을 만들고 `GlobalAlloc`을 구현하십시오. 정렬을 지켜야 하고, 공간이 모자라면 널 포인터를 돌려줘야 합니다. 여러 스레드(또는 인터럽트)에서 동시에 할당해도 안전하게 하십시오.

<details>
<summary>정답 보기</summary>

다음에 쓸 오프셋을 `AtomicUsize`로 두고, 31장의 `compare_exchange_weak` 반복문으로 `[정렬된 시작, 시작 + 크기)` 구간을 차지합니다. 정렬은 오프셋이 아니라 **실제 주소**를 기준으로 맞춰야 합니다(배열 자체가 1바이트 정렬일 수 있으므로). 공간이 모자라면 `GlobalAlloc::alloc`의 계약대로 널을 돌려주며, 그러면 `alloc` 크레이트가 할당 오류 처리기를 부릅니다. `dealloc`은 아무것도 하지 않으므로 메모리는 다시 쓰이지 않습니다.

A.3의 독립 실행형 프로그램은 `heap` 기능을 켜면 이 할당자를 `#[global_allocator] static HEAP: BumpAllocator<65536> = BumpAllocator::new();`로 등록하고 `appa-no-std`의 `alloc` 기능을 켭니다. 운영체제의 도움 없이 `Vec`, `String`, `format!`이 동작합니다.

```text
$ cargo build --release --features heap && ./target/release/appa-freestanding
...
heap: history ["<get speed>", "<reset>"], 214 bytes used
```

이때 링커가 `undefined symbol: _Unwind_Resume`을 하나 더 요구했습니다. 미리 컴파일된 `alloc`에도 `core`처럼 언와인딩 경로가 남아 있기 때문이며, `rust_eh_personality`와 마찬가지로 호출되지 않는 빈 함수로 해결했습니다(`src/mem.rs`). 시작할 때 한 번 할당하고 해제하지 않는 임베디드 프로그램에서는 범프 할당자로도 충분한 경우가 많고, 그렇지 않다면 `embedded-alloc`의 연결 리스트 할당자를 씁니다.

</details>

## 더 읽을거리

- 『The Embedded Rust Book』(docs.rust-embedded.org/book): 마이크로컨트롤러에서 Rust를 시작하는 공식 안내서
- 『The Embedonomicon』: 이 부록의 A.3처럼 `no_std` 바이너리를 바닥부터 만드는 과정(링커 스크립트, 벡터 테이블)
- Philipp Oppermann, "Writing an OS in Rust"(os.phil-opp.com): `no_std`로 x86_64 커널을 만드는 연재
- `embedded-hal`, `heapless`, Embassy(embassy.dev), RTIC(rtic.rs) 문서
- 『The Rust Reference』의 "Inline assembly" 장과 `core::arch` 문서
