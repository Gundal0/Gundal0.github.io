---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch30-ffi/","dg-note-properties":{}}
---


# 30장 FFI: C와 함께 쓰기

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - ABI와 `extern "C"`가 무엇인지, 왜 FFI 경계의 타입이 제한되는지 설명할 수 있다.
> - 빌드 스크립트로 C 코드를 컴파일해 연결하고, `unsafe extern "C"` 블록으로 C 함수를 선언할 수 있다.
> - 원시 바인딩 위에 건전한 안전 래퍼를 만들 수 있다.
> - 문자열(`CString`, `CStr`)과 메모리 소유권을 경계 너머로 올바르게 주고받을 수 있다.
> - 불투명 핸들을 RAII 타입으로 감쌀 수 있다.
> - Rust 클로저를 C 콜백으로 넘기고, 패닉이 경계를 넘지 않도록 할 수 있다.
> - Rust 함수를 C에 공개하고, 오류와 패닉을 C가 이해할 수 있는 형태로 바꿀 수 있다.
> - `bindgen`과 `cbindgen`의 역할을 안다.

Rust는 혼자 쓰이는 일이 드뭅니다. 운영체제의 API, 수십 년 동안 다듬어진 C 라이브러리(SQLite, OpenSSL, zlib), 그리고 Python, Node.js, Ruby 같은 다른 언어의 확장 모듈은 모두 **C의 호출 규약**으로 서로 대화합니다. 다른 언어와 함수를 주고받는 이 경계를 **FFI(foreign function interface)** 라고 부릅니다.

FFI 경계는 27장의 `unsafe`가 가장 많이 쓰이는 곳입니다. 컴파일러는 경계 건너편의 코드를 볼 수 없으므로, 선언이 맞는지, 포인터가 유효한지, 누가 메모리를 해제하는지를 모두 프로그래머가 보장해야 합니다. 이 장의 목표는 그 책임을 **작은 원시 바인딩 층에 가두고**, 그 위에 Rust다운 안전한 API를 만드는 것입니다.

예제 코드 `code/ch30-ffi`는 실제 C 라이브러리(`csrc/stats.c`)를 함께 빌드합니다. 시스템에 C 컴파일러(gcc, clang, MSVC 중 하나)가 있어야 합니다.

## 30.1 ABI와 extern "C"

**ABI(application binary interface)** 는 컴파일된 코드끼리 함수를 호출하는 규칙입니다. 인수를 어느 레지스터나 스택 위치에 놓는지, 반환값을 어디에 두는지, 구조체를 어떤 바이트 배치로 놓는지를 정합니다. Rust의 기본 ABI는 **불안정**합니다. 컴파일러 버전마다 바뀔 수 있고, 25장에서 본 것처럼 구조체 필드의 순서도 컴파일러가 마음대로 바꿉니다. 그래서 다른 언어와 대화하려면 양쪽이 합의한 ABI를 명시해야 합니다.

- **`extern "C"`**: 함수가 그 플랫폼의 C 호출 규약을 따르게 합니다.
- **`#[repr(C)]`**: 구조체와 열거형의 메모리 배치를 C와 같게 합니다(25장 예제 25-2).

FFI 경계를 넘을 수 있는 타입도 제한됩니다.

| Rust | C | 비고 |
|---|---|---|
| `i32`, `u64`, `f64` 등 | `int32_t`, `uint64_t`, `double` | 크기가 정해진 타입을 쓸 것 |
| `std::ffi::c_int`, `c_long`, `c_char` | `int`, `long`, `char` | 플랫폼마다 크기가 다른 C 타입 |
| `usize` | `size_t` | |
| `*const T`, `*mut T` | `const T*`, `T*` | |
| `Option<&T>`, `Option<NonNull<T>>` | `T*`(NULL 가능) | 니치 최적화로 같은 배치(8장) |
| `#[repr(C)] struct` | `struct` | 필드도 FFI 안전해야 함 |
| `extern "C" fn(...)` | 함수 포인터 | |
| `&str`, `String`, `Vec<T>`, `&[T]` | 없음 | 포인터와 길이로 나눠서 넘긴다 |

컴파일러는 FFI 안전하지 않은 타입을 `extern` 선언에 쓰면 경고합니다(30.7절).

## 30.2 C 함수 호출하기

### 빌드 스크립트로 C 코드 연결하기

C 라이브러리가 시스템에 설치되어 있다면 `#[link(name = "z")]`처럼 연결만 하면 되지만, 여기서는 C 소스를 크레이트와 함께 배포하고 빌드합니다. Cargo는 패키지 루트의 **`build.rs`** 를 먼저 컴파일해 실행하는데, 이것을 **빌드 스크립트**라고 합니다.

**목록 30-1** 빌드 스크립트 (`code/ch30-ffi/build.rs`)

```rust,ignore
//! 빌드 스크립트: 패키지를 컴파일하기 전에 C 코드를 정적 라이브러리로 빌드한다.

fn main() {
    cc::Build::new()
        .file("csrc/stats.c")
        .warnings(true)
        .flag_if_supported("-Wextra")
        .compile("stats"); // produces libstats.a and tells Cargo to link it

    // Rebuild only when the C sources change.
    println!("cargo::rerun-if-changed=csrc/stats.c");
    println!("cargo::rerun-if-changed=csrc/stats.h");
}
```

`cc` 크레이트는 플랫폼에 맞는 C 컴파일러를 찾아 C 파일을 정적 라이브러리로 빌드하고, Cargo에게 그것을 연결하라고 알립니다. 빌드 스크립트에서만 쓰는 의존성은 `[build-dependencies]`에 둡니다. `cargo::rerun-if-changed`는 C 파일이 바뀔 때만 빌드 스크립트를 다시 실행하게 하며, 이것이 없으면 Cargo는 패키지의 어떤 파일이 바뀌어도 빌드 스크립트를 다시 실행합니다. `Cargo.toml`의 `links = "stats"`는 이 패키지가 `stats`라는 네이티브 라이브러리를 연결한다고 선언해, 같은 라이브러리를 두 패키지가 연결하는 충돌을 Cargo가 막게 합니다.

### C 쪽 코드

**목록 30-2** C 헤더 (`code/ch30-ffi/csrc/stats.h`)

```c
/* stats.h: a small C library used by chapter 30. */
#ifndef STATS_H
#define STATS_H

#include <stddef.h>
#include <stdint.h>

/* Plain functions over arrays and strings */
int64_t stats_sum(const int32_t *data, size_t len);
size_t str_count_char(const char *s, char c);

/* Returns a heap string the caller must release with greet_free. NULL on failure. */
char *greet(const char *name);
void greet_free(char *s);

/* Structs passed by value must have the same layout on both sides. */
typedef struct {
    double x;
    double y;
} Point;
double point_dist(Point a, Point b);

/* Callbacks: C calls back into the caller for every even element. */
typedef void (*even_cb)(int32_t value, void *user_data);
void for_each_even(const int32_t *data, size_t len, even_cb cb, void *user_data);

/* An opaque handle: callers never see the struct's fields. */
typedef struct Counter Counter;
Counter *counter_new(const char *label);
void counter_add(Counter *c, int32_t n);
int64_t counter_total(const Counter *c);
const char *counter_label(const Counter *c);
void counter_free(Counter *c);

/* Calls a function implemented in Rust (see rust_checksum in src/lib.rs). */
uint32_t c_checksum_twice(const uint8_t *data, size_t len);

#endif
```

**목록 30-3** C 구현 (`code/ch30-ffi/csrc/stats.c`)

```c
#include "stats.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int64_t stats_sum(const int32_t *data, size_t len) {
    int64_t total = 0;
    for (size_t i = 0; i < len; i++) {
        total += data[i];
    }
    return total;
}

size_t str_count_char(const char *s, char c) {
    size_t n = 0;
    for (; *s != '\0'; s++) {
        if (*s == c) n++;
    }
    return n;
}

char *greet(const char *name) {
    const char *prefix = "Hello, ";
    size_t len = strlen(prefix) + strlen(name) + 2; /* "!" and the terminating NUL */
    char *out = malloc(len);
    if (out == NULL) return NULL;
    snprintf(out, len, "%s%s!", prefix, name);
    return out;
}

void greet_free(char *s) { free(s); }

double point_dist(Point a, Point b) {
    double dx = a.x - b.x, dy = a.y - b.y;
    return sqrt(dx * dx + dy * dy);
}

void for_each_even(const int32_t *data, size_t len, even_cb cb, void *user_data) {
    for (size_t i = 0; i < len; i++) {
        if (data[i] % 2 == 0) cb(data[i], user_data);
    }
}

struct Counter {
    char label[32];
    int64_t total;
};

Counter *counter_new(const char *label) {
    Counter *c = malloc(sizeof(Counter));
    if (c == NULL) return NULL;
    strncpy(c->label, label, sizeof c->label - 1);
    c->label[sizeof c->label - 1] = '\0';
    c->total = 0;
    return c;
}

void counter_add(Counter *c, int32_t n) { c->total += n; }
int64_t counter_total(const Counter *c) { return c->total; }
const char *counter_label(const Counter *c) { return c->label; }
void counter_free(Counter *c) { free(c); }

/* Declared here, defined in Rust with #[unsafe(no_mangle)] extern "C". */
uint32_t rust_checksum(const uint8_t *data, size_t len);

uint32_t c_checksum_twice(const uint8_t *data, size_t len) {
    return rust_checksum(data, len) * 2u;
}
```

이 작은 라이브러리에는 FFI의 대표적인 상황이 모두 들어 있습니다. 배열을 받는 함수, 문자열을 받는 함수, 할당한 메모리를 돌려주는 함수, 구조체를 값으로 주고받는 함수, 콜백을 받는 함수, 불투명 핸들, 그리고 반대로 Rust 함수를 부르는 함수입니다.

### 원시 바인딩

Rust 쪽에서는 먼저 헤더를 **그대로 옮긴** 선언을 `sys` 모듈에 둡니다. 관례적으로 이런 크레이트나 모듈을 `-sys`라고 부릅니다(`libz-sys`, `openssl-sys`).

**목록 30-4** 원시 바인딩과 안전한 래퍼 (`code/ch30-ffi/src/lib.rs`)

```rust,ignore
//! # 30장 FFI: C와 함께 쓰기
//!
//! 구조:
//! - [`sys`]: C 헤더(csrc/stats.h)를 그대로 옮긴 원시 선언. 모두 unsafe.
//! - 크레이트 루트: 그 위의 안전한 래퍼. 사용자는 unsafe를 볼 일이 없다.
//! - [`exports`]: C에서 호출할 수 있게 공개한 Rust 함수.

use std::any::Any;
use std::ffi::{CStr, CString, NulError, c_char, c_void};
use std::marker::PhantomData;
use std::panic::{self, AssertUnwindSafe};
use std::ptr::NonNull;

pub mod exports;
pub mod mistakes;

/// 원시 바인딩. 실무에서는 bindgen이 헤더에서 자동으로 만든다.
pub mod sys {
    use std::ffi::{c_char, c_void};

    /// C와 같은 메모리 배치를 갖는 구조체.
    #[repr(C)]
    #[derive(Debug, Clone, Copy, PartialEq)]
    pub struct Point {
        pub x: f64,
        pub y: f64,
    }

    /// C의 불완전 타입 `Counter`. 크기를 모르므로 포인터로만 다룬다.
    #[repr(C)]
    pub struct Counter {
        _private: [u8; 0],
        _not_send_sync: core::marker::PhantomData<(*mut u8, core::marker::PhantomPinned)>,
    }

    pub type EvenCb = unsafe extern "C" fn(value: i32, user_data: *mut c_void);

    // Rust 2024: the extern block itself is `unsafe` - we promise these signatures match C.
    unsafe extern "C" {
        pub fn stats_sum(data: *const i32, len: usize) -> i64;
        pub fn str_count_char(s: *const c_char, c: c_char) -> usize;
        pub fn greet(name: *const c_char) -> *mut c_char;
        pub fn greet_free(s: *mut c_char);
        /// Takes only plain values and cannot cause UB: callable without `unsafe`.
        pub safe fn point_dist(a: Point, b: Point) -> f64;
        pub fn for_each_even(data: *const i32, len: usize, cb: EvenCb, user_data: *mut c_void);
        pub fn counter_new(label: *const c_char) -> *mut Counter;
        pub fn counter_add(c: *mut Counter, n: i32);
        pub fn counter_total(c: *const Counter) -> i64;
        pub fn counter_label(c: *const Counter) -> *const c_char;
        pub fn counter_free(c: *mut Counter);
        pub fn c_checksum_twice(data: *const u8, len: usize) -> u32;
    }
}

pub use sys::Point;

/// 슬라이스의 합계(C 함수 호출).
pub fn sum(data: &[i32]) -> i64 {
    // SAFETY: the pointer and length come from a valid slice; C only reads `len` elements.
    unsafe { sys::stats_sum(data.as_ptr(), data.len()) }
}

/// 문자열 안의 바이트 `c`의 개수. C 문자열은 NUL로 끝나야 하므로 변환이 필요하다.
pub fn count_char(s: &str, c: u8) -> Result<usize, NulError> {
    let cs = CString::new(s)?; // fails if `s` contains an interior NUL
    // SAFETY: `cs` is a valid NUL-terminated string that outlives the call.
    Ok(unsafe { sys::str_count_char(cs.as_ptr(), c as c_char) })
}

/// C가 할당한 문자열을 받아 Rust `String`으로 복사하고, C의 해제 함수로 돌려준다.
pub fn greet(name: &str) -> Option<String> {
    let cname = CString::new(name).ok()?;
    // SAFETY: `cname` is a valid C string for the duration of the call.
    let raw = unsafe { sys::greet(cname.as_ptr()) };
    if raw.is_null() {
        return None;
    }
    // SAFETY: `raw` is non-null and points to a NUL-terminated string written by greet.
    let text = unsafe { CStr::from_ptr(raw) }.to_string_lossy().into_owned();
    // SAFETY: `raw` came from greet and has not been freed; free it with the matching function.
    unsafe { sys::greet_free(raw) };
    Some(text)
}

/// 두 점 사이의 거리(`safe fn`이므로 unsafe 없이 호출).
pub fn distance(a: Point, b: Point) -> f64 {
    sys::point_dist(a, b)
}

/// C의 콜백 API에 Rust 클로저를 넘긴다. 클로저의 패닉은 C를 건너 전파되지 않고,
/// C 함수가 돌아온 뒤 Rust 쪽에서 다시 일으킨다.
pub fn for_each_even<F: FnMut(i32)>(data: &[i32], f: F) {
    struct State<F> {
        f: F,
        panic: Option<Box<dyn Any + Send>>,
    }

    unsafe extern "C" fn trampoline<F: FnMut(i32)>(value: i32, user: *mut c_void) {
        // SAFETY: `user` is the &mut State<F> we passed below; C hands it back unchanged
        // and only while for_each_even is running.
        let state = unsafe { &mut *user.cast::<State<F>>() };
        if state.panic.is_some() {
            return; // a previous call panicked: skip the rest
        }
        // Unwinding out of an extern "C" function aborts the process; catch it here.
        if let Err(payload) = panic::catch_unwind(AssertUnwindSafe(|| (state.f)(value))) {
            state.panic = Some(payload);
        }
    }

    let mut state = State { f, panic: None };
    // SAFETY: data/len describe a valid slice; trampoline::<F> matches EvenCb; the user
    // pointer stays valid because `state` lives until after the call returns.
    unsafe {
        sys::for_each_even(data.as_ptr(), data.len(), trampoline::<F>, (&raw mut state).cast());
    }
    if let Some(payload) = state.panic {
        panic::resume_unwind(payload);
    }
}

/// C의 불투명 핸들을 소유하는 RAII 래퍼. 해제는 Drop이 맡는다.
pub struct Counter {
    ptr: NonNull<sys::Counter>,
    _not_sync: PhantomData<*mut ()>, // the C code is not thread-safe
}

impl Counter {
    pub fn new(label: &str) -> Option<Counter> {
        let c = CString::new(label).ok()?;
        // SAFETY: `c` is a valid C string; counter_new copies it.
        let ptr = NonNull::new(unsafe { sys::counter_new(c.as_ptr()) })?;
        Some(Counter { ptr, _not_sync: PhantomData })
    }

    pub fn add(&mut self, n: i32) {
        // SAFETY: ptr is a live Counter owned by self; &mut self gives exclusive access.
        unsafe { sys::counter_add(self.ptr.as_ptr(), n) }
    }

    pub fn total(&self) -> i64 {
        // SAFETY: ptr is a live Counter owned by self.
        unsafe { sys::counter_total(self.ptr.as_ptr()) }
    }

    /// 반환된 &str은 self를 빌린다: C가 가진 버퍼를 가리키기 때문이다(13장).
    pub fn label(&self) -> &str {
        // SAFETY: the label buffer lives inside the Counter, which outlives &self.
        unsafe { CStr::from_ptr(sys::counter_label(self.ptr.as_ptr())) }.to_str().unwrap_or("<invalid utf-8>")
    }
}

impl Drop for Counter {
    fn drop(&mut self) {
        // SAFETY: ptr came from counter_new and is freed exactly once, here.
        unsafe { sys::counter_free(self.ptr.as_ptr()) }
    }
}

/// C 함수가 내부에서 Rust의 rust_checksum을 호출한다(양방향 FFI).
pub fn checksum_twice_via_c(data: &[u8]) -> u32 {
    // SAFETY: valid slice pointer and length.
    unsafe { sys::c_checksum_twice(data.as_ptr(), data.len()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calls_into_c() {
        assert_eq!(sum(&[1, 2, 3, i32::MAX]), 6 + i32::MAX as i64);
        assert_eq!(sum(&[]), 0);
        assert_eq!(count_char("banana", b'a'), Ok(3));
        assert!(count_char("ba\0nana", b'a').is_err());
        assert_eq!(greet("ferris").as_deref(), Some("Hello, ferris!"));
        assert_eq!(distance(Point { x: 0.0, y: 0.0 }, Point { x: 3.0, y: 4.0 }), 5.0);
    }

    #[test]
    fn closures_as_callbacks() {
        let mut seen = Vec::new();
        for_each_even(&[1, 2, 3, 4, 6], |v| seen.push(v));
        assert_eq!(seen, [2, 4, 6]);
    }

    #[test]
    fn panics_cross_back_into_rust_safely() {
        let r = std::panic::catch_unwind(|| {
            for_each_even(&[2, 4], |v| {
                if v == 4 {
                    panic!("callback failed at {v}");
                }
            })
        });
        let msg = r.unwrap_err().downcast::<String>().unwrap();
        assert_eq!(*msg, "callback failed at 4");
    }

    #[test]
    fn opaque_handle_with_raii() {
        let mut c = Counter::new("visits").unwrap();
        c.add(5);
        c.add(-2);
        assert_eq!((c.label(), c.total()), ("visits", 3));
        let long = "x".repeat(100);
        assert_eq!(Counter::new(&long).unwrap().label().len(), 31); // C truncates to its buffer
    }

    #[test]
    fn c_calls_rust() {
        let data = b"hello";
        assert_eq!(checksum_twice_via_c(data), exports::checksum(data) * 2);
    }
}
```

`sys` 모듈의 요점은 다음과 같습니다.

- **`unsafe extern "C" { ... }`**: 2024 에디션에서는 `extern` 블록 자체에 `unsafe`를 붙입니다(27장). 이 블록에 적은 시그니처가 실제 C 함수와 맞는다는 것을 **선언하는 쪽이 보증**하기 때문입니다. 시그니처가 틀리면(예: C는 `int64_t`를 돌려주는데 `i32`로 선언) 호출하는 순간 UB입니다. 컴파일러도 링커도 이것을 확인하지 못합니다.
- **`safe fn`**: 블록 안에서 `safe`로 표시한 함수는 `unsafe` 없이 호출할 수 있습니다. `point_dist`는 값만 받고 메모리를 건드리지 않으므로 어떻게 호출해도 UB가 생기지 않습니다. 나머지는 포인터를 받으므로 기본값(`unsafe`)으로 둡니다.
- **`#[repr(C)] struct Point`**: C의 `Point`와 같은 배치를 갖게 합니다.
- **불투명 타입 `Counter`**: C 헤더의 `typedef struct Counter Counter;`처럼 크기를 모르는 타입은 크기 0인 배열 필드를 가진 `#[repr(C)]` 구조체로 표현하고, 포인터로만 다룹니다. `PhantomData<(*mut u8, PhantomPinned)>`는 이 타입이 `Send`, `Sync`, `Unpin`이 아니게 해서, C 쪽의 스레드 안전성을 모르는 상태에서 실수로 스레드 사이를 오가지 않게 합니다. 『The Rustonomicon』이 권하는 형태입니다.

## 30.3 안전한 래퍼 만들기

27장에서 말한 원칙 그대로, 원시 바인딩은 `unsafe`의 작은 핵심이고 사용자는 그 위의 **안전한 래퍼**만 씁니다.

**예제 30-1** Rust에서 C 호출하기: 안전한 래퍼를 통해 (`code/ch30-ffi/examples/ex01_call_c.rs`)

```rust,ignore
//! 예제 30-1: Rust에서 C 호출하기 - 안전한 래퍼를 통해.
//! 실행: cargo run -p ch30-ffi --example ex01_call_c

use ch30_ffi::{Counter, Point, count_char, distance, for_each_even, greet, sum};

fn main() {
    println!("sum = {}", sum(&[10, 20, 30]));
    println!("count 'a' in banana = {:?}", count_char("banana", b'a'));
    println!("count with an interior NUL = {:?}", count_char("ba\0na", b'a'));
    println!("{}", greet("ferris").unwrap());
    println!("distance = {}", distance(Point { x: 1.0, y: 1.0 }, Point { x: 4.0, y: 5.0 }));

    let mut evens = Vec::new();
    for_each_even(&[1, 2, 3, 4, 5, 6], |v| evens.push(v * 10));
    println!("evens * 10 = {evens:?}");

    let mut c = Counter::new("requests").unwrap();
    for n in [3, 4, 5] {
        c.add(n);
    }
    println!("{} = {}", c.label(), c.total());
} // `c` is freed here by Drop -> counter_free
```

```text
sum = 60
count 'a' in banana = Ok(3)
count with an interior NUL = Err(NulError(2, [98, 97, 0, 110, 97]))
Hello, ferris!
distance = 5
evens * 10 = [20, 40, 60]
requests = 12
```

래퍼마다 경계에서 일어나는 변환과 확인이 다릅니다.

**슬라이스는 포인터와 길이로.** `sum(&[i32])`는 `data.as_ptr()`와 `data.len()`을 넘깁니다. C는 슬라이스를 모르므로 둘로 나눠 넘기는 것이 FFI의 기본 관례입니다. 빈 슬라이스의 `as_ptr()`은 널이 아닌 매달린 포인터일 수 있지만, 길이가 0이면 C가 읽지 않으므로 괜찮습니다.

**`safe fn`은 그대로.** `distance`는 `sys::point_dist`를 `unsafe` 없이 부릅니다.

**불투명 핸들은 RAII로.** `Counter`는 C가 할당한 포인터를 `NonNull`로 소유하고, `Drop`에서 `counter_free`를 부릅니다(17장). 사용자는 해제를 잊을 수도, 두 번 해제할 수도 없습니다. `counter_new`가 널을 돌려주면 `NonNull::new`가 `None`을 만들어 `Counter::new`가 `None`을 돌려줍니다. `label(&self) -> &str`의 라이프타임은 `&self`에 묶입니다. 문자열이 C가 가진 `Counter` 구조체 안의 버퍼를 가리키기 때문이며, 13장의 생략 규칙이 이 관계를 정확히 표현합니다. `PhantomData<*mut ()>` 필드는 C 라이브러리가 스레드 안전하다는 보장이 없으므로 `Counter`가 `Send`/`Sync`가 되지 않게 막습니다.

래퍼를 설계할 때 확인할 것은 27장의 건전성 질문과 같습니다. **이 래퍼를 안전한 코드로 어떻게 호출해도 UB가 생기지 않는가?** 이 장의 래퍼들은 모두 그 질문에 답하는 SAFETY 주석을 가지고 있습니다.

## 30.4 문자열과 메모리 소유권의 경계

### C 문자열

C의 문자열은 **NUL 바이트로 끝나는 바이트의 나열**입니다. Rust의 `&str`은 길이를 따로 가지고 NUL로 끝나지 않으며, 중간에 NUL이 있어도 됩니다. 둘을 잇는 타입이 `std::ffi`에 있습니다.

| 타입 | 소유 | 비유 | 쓰는 곳 |
|---|---|---|---|
| `CString` | 소유 | `String` | Rust → C로 넘길 문자열을 만들 때 |
| `&CStr` | 빌림 | `&str` | C → Rust로 받은 문자열을 읽을 때 |
| `c"..."` | 정적 | 문자열 리터럴 | 컴파일 시간에 정해진 C 문자열(Rust 1.77) |

`CString::new(s)`는 끝에 NUL을 붙인 새 버퍼를 만들고, `s`의 중간에 NUL이 있으면 `NulError`를 돌려줍니다. 예제의 `count_char("ba\0na", ...)`가 그 경우입니다. C 함수는 첫 NUL에서 문자열이 끝났다고 볼 것이므로, 이것을 조용히 잘라 넘기지 않고 오류로 알리는 것이 옳습니다.

반대 방향으로 `CStr::from_ptr(ptr)`은 C가 준 포인터에서 NUL까지를 빌립니다. 결과를 `&str`로 쓰려면 UTF-8인지 확인해야 하며(`to_str()`), C 문자열은 UTF-8이라는 보장이 없으므로 `to_string_lossy()`로 잘못된 바이트를 대체 문자로 바꾸는 방법도 있습니다.

### 누가 해제하는가

FFI에서 가장 흔한 버그는 메모리를 **엉뚱한 할당자로 해제하는** 것입니다. 원칙은 하나입니다. **할당한 쪽이 해제한다.**

- C가 `malloc`으로 할당한 것은 C의 `free`로 해제해야 합니다. Rust의 `drop`이나 `Box::from_raw`로 해제하면 UB입니다. 두 할당자가 같다는 보장이 없기 때문입니다(25장에서 본 것처럼 Rust의 전역 할당자는 바꿀 수 있습니다). 그래서 C 라이브러리는 `greet_free` 같은 해제 함수를 함께 제공하고, Rust의 `greet` 래퍼는 C 문자열을 Rust `String`으로 **복사한 뒤** 즉시 `greet_free`로 돌려줍니다.
- Rust가 할당한 것을 C에 넘겨야 한다면, `CString::into_raw`나 `Box::into_raw`로 소유권을 넘기고, 나중에 C가 **Rust가 공개한 해제 함수**를 불러 `CString::from_raw`/`Box::from_raw`로 되돌려 해제하게 합니다.
- 빌려주기만 한다면(`CString::as_ptr`) C가 그 포인터를 **호출이 끝난 뒤에 보관하지 않는지** 확인해야 합니다. C 함수가 포인터를 저장해 두었다가 나중에 쓰면, 그때는 이미 `CString`이 해제되었을 수 있습니다.

## 30.5 콜백과 패닉 처리

### 클로저를 C 콜백으로

C의 콜백 API는 대개 **함수 포인터와 `void*` 사용자 데이터**의 쌍을 받습니다. C에는 클로저가 없으므로, 콜백에 필요한 상태를 `void*`로 넘기고 C는 그것을 콜백에 그대로 돌려줍니다. Rust의 클로저를 이런 API에 넘기는 표준적인 기법이 **트램펄린(trampoline)** 입니다.

`for_each_even` 래퍼(목록 30-4)를 보십시오.

1. 클로저 `f`를 `State<F>`에 담고, 그 주소를 `void*`로 넘깁니다.
2. 함수 포인터로는 제네릭 함수 `trampoline::<F>`를 넘깁니다. 11장의 단형화 덕분에 클로저 타입마다 전용 트램펄린이 생기며, 그 타입은 `extern "C" fn(i32, *mut c_void)`로 C가 기대하는 모양과 같습니다.
3. C가 트램펄린을 부르면, 트램펄린은 `void*`를 다시 `&mut State<F>`로 바꿔 클로저를 호출합니다.

`user` 포인터가 유효한 것은 `state`가 `sys::for_each_even` 호출이 끝날 때까지 살아 있기 때문이고, 이것은 C 함수가 콜백을 **호출 중에만** 부르고 포인터를 저장하지 않는다는 API 계약에 기댑니다. C 라이브러리가 콜백을 나중에 부르는 API라면(이벤트 루프 등) 클로저를 `Box`에 담아 `into_raw`로 넘기고, 등록을 해제할 때 되돌려 해제해야 합니다.

### 패닉은 경계를 넘을 수 없다

`extern "C"` 함수 밖으로 패닉이 빠져나가면 어떻게 될까요? C 코드는 Rust의 언와인딩을 모르므로 스택을 올바르게 정리할 수 없습니다. 그래서 Rust 1.81부터 **`extern "C"` 함수에서 패닉이 빠져나가려 하면 프로세스를 중단합니다.** 콜백에서 패닉하는 코드를 실행해 보면 다음과 같습니다.

```text
thread 'main' panicked at src/main.rs:3:9:
boom in callback

thread 'main' panicked at library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
...
thread caused non-unwinding panic. aborting.
Aborted
```

정의되지 않은 동작 대신 확실한 중단이므로 안전하지만, 콜백 하나의 버그로 프로그램 전체가 죽습니다. 그래서 트램펄린은 클로저 호출을 `catch_unwind`로 감싸 패닉을 **붙잡아 저장하고**, C 함수가 정상적으로 돌아온 뒤 Rust 쪽에서 `resume_unwind`로 **다시 일으킵니다.** 테스트 `panics_cross_back_into_rust_safely`가 콜백의 패닉이 C를 무사히 지나 Rust의 `catch_unwind`까지 전달되는 것을 확인합니다. 9장에서 "`catch_unwind`는 FFI 경계 같은 특수한 경우에 쓴다"고 했던 바로 그 경우입니다.

> **참고**: 패닉이 C 프레임을 지나 언와인딩되기를 **의도한다면** `extern "C-unwind"` ABI를 씁니다. C++ 예외와 Rust 패닉이 서로를 지나갈 수 있게 하는 ABI로, 양쪽 코드가 모두 언와인딩을 견디도록 작성되어 있어야 합니다. 대부분의 C 라이브러리는 그렇지 않으므로 이 장의 방식처럼 경계에서 붙잡는 것이 안전합니다.

## 30.6 Rust를 C에서 호출하기

반대 방향도 같은 원리입니다. Rust 함수를 `extern "C"`로 만들고, 컴파일러가 이름을 바꾸지 않도록(name mangling) `#[unsafe(no_mangle)]`을 붙입니다.

**목록 30-5** C에 공개하는 Rust 함수 (`code/ch30-ffi/src/exports.rs`)

```rust,ignore
//! C에서 호출할 수 있게 공개한 Rust 함수. 이름을 그대로 두고(no_mangle) C 호출 규약을 쓴다.

use std::ffi::{CStr, c_char};
use std::panic;

/// 순수 Rust 구현(테스트와 래퍼가 공유).
pub fn checksum(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in data {
        a = (a + u32::from(byte)) % 65_521;
        b = (b + a) % 65_521;
    }
    (b << 16) | a // Adler-32
}

/// C에 공개하는 Adler-32 체크섬. `data`가 NULL이면 0을 돌려준다.
///
/// # Safety
/// `data`는 NULL이거나 `len`바이트를 읽을 수 있는 포인터여야 한다.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rust_checksum(data: *const u8, len: usize) -> u32 {
    if data.is_null() {
        return 0;
    }
    // SAFETY: the caller guarantees `len` readable bytes at a non-null `data`.
    let bytes = unsafe { std::slice::from_raw_parts(data, len) };
    checksum(bytes)
}

/// 오류 코드. C에는 Result가 없으므로 정수로 알린다.
pub const OK: i32 = 0;
pub const ERR_NULL: i32 = -1;
pub const ERR_UTF8: i32 = -2;
pub const ERR_PARSE: i32 = -3;
pub const ERR_PANIC: i32 = -99;

/// 문자열을 포트 번호로 해석해 `*out`에 쓴다. 성공하면 0, 실패하면 음수 오류 코드.
/// 패닉은 경계를 넘지 않고 ERR_PANIC이 된다.
///
/// # Safety
/// `s`는 NULL이거나 NUL로 끝나는 문자열, `out`은 NULL이거나 쓸 수 있는 u16 포인터여야 한다.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rust_parse_port(s: *const c_char, out: *mut u16) -> i32 {
    if s.is_null() || out.is_null() {
        return ERR_NULL;
    }
    let result = panic::catch_unwind(|| {
        // SAFETY: non-null and NUL-terminated per the contract.
        let text = match unsafe { CStr::from_ptr(s) }.to_str() {
            Ok(t) => t,
            Err(_) => return Err(ERR_UTF8),
        };
        if text == "panic" {
            panic!("simulated bug"); // to show that panics are contained
        }
        text.trim().parse::<u16>().map_err(|_| ERR_PARSE)
    });
    match result {
        Ok(Ok(port)) => {
            // SAFETY: non-null and writable per the contract.
            unsafe { out.write(port) };
            OK
        }
        Ok(Err(code)) => code,
        Err(_) => ERR_PANIC,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::CString;

    #[test]
    fn checksum_matches_known_value() {
        assert_eq!(checksum(b"Wikipedia"), 0x11E6_0398); // the example from the Adler-32 article
        // SAFETY: valid pointer/length, and NULL is handled.
        unsafe {
            assert_eq!(rust_checksum(b"Wikipedia".as_ptr(), 9), 0x11E6_0398);
            assert_eq!(rust_checksum(std::ptr::null(), 5), 0);
        }
    }

    #[test]
    fn parse_port_error_codes() {
        let mut port = 0u16;
        let call = |s: &str, out: *mut u16| {
            let c = CString::new(s).unwrap();
            // SAFETY: valid C string and output pointer.
            unsafe { rust_parse_port(c.as_ptr(), out) }
        };
        assert_eq!(call(" 8080 ", &mut port), OK);
        assert_eq!(port, 8080);
        assert_eq!(call("99999", &mut port), ERR_PARSE);
        assert_eq!(call("panic", &mut port), ERR_PANIC);
        // SAFETY: null pointers are allowed by the contract.
        assert_eq!(unsafe { rust_parse_port(std::ptr::null(), &mut port) }, ERR_NULL);
    }
}
```

**예제 30-2** C에서 Rust 호출하기, 그리고 경계에서의 오류와 패닉 (`code/ch30-ffi/examples/ex02_c_calls_rust.rs`)

```rust,ignore
//! 예제 30-2: C에서 Rust 호출하기, 그리고 경계에서의 오류와 패닉.
//! 실행: cargo run -p ch30-ffi --example ex02_c_calls_rust

use ch30_ffi::checksum_twice_via_c;
use ch30_ffi::exports::{self, rust_parse_port};
use std::ffi::CString;

fn main() {
    let data = b"Wikipedia";
    println!("checksum (Rust)        = {:#010x}", exports::checksum(data));
    println!("checksum * 2 (via C)   = {:#010x}", checksum_twice_via_c(data));

    for input in ["8080", "70000", "panic"] {
        let c = CString::new(input).unwrap();
        let mut port = 0u16;
        // SAFETY: valid C string and output pointer, as rust_parse_port requires.
        let code = unsafe { rust_parse_port(c.as_ptr(), &mut port) };
        println!("rust_parse_port({input:?}) -> code {code}, port {port}");
    }
}
```

```text
checksum (Rust)        = 0x11e60398
checksum * 2 (via C)   = 0x23cc0730
rust_parse_port("8080") -> code 0, port 8080
rust_parse_port("70000") -> code -3, port 0
rust_parse_port("panic") -> code -99, port 0
```

(세 번째 호출의 `simulated bug` 패닉 메시지는 표준 오류에 출력되지만, 프로세스는 계속 실행됩니다.)

C 쪽의 `c_checksum_twice`는 헤더에 선언만 된 `rust_checksum`을 호출하고, 링커가 그 기호를 Rust 크레이트에서 찾아 연결합니다. 이 예제에서는 C와 Rust가 하나의 실행 파일로 연결되지만, 실제로 Rust 라이브러리를 C 프로그램에 넘길 때는 `Cargo.toml`에 `crate-type = ["cdylib"]`(동적 라이브러리)나 `["staticlib"]`(정적 라이브러리)을 지정해 빌드합니다. Python 확장(PyO3), Node.js 확장(napi-rs)도 내부적으로 이 방식입니다.

C에 공개하는 함수를 설계하는 원칙은 다음과 같습니다.

- **모든 포인터를 의심하라.** C는 널을 넘길 수 있으므로 확인하고(`ERR_NULL`), 문서의 `# Safety` 절에 포인터가 만족해야 할 조건을 적습니다. 함수 자체도 `unsafe extern "C" fn`으로 선언해 Rust에서 호출할 때 그 조건을 의식하게 합니다.
- **오류는 정수로.** C에는 `Result`가 없으므로 오류 코드를 돌려주고, 결과는 출력 포인터(`out: *mut u16`)로 씁니다. 상수 이름을 붙여 헤더에도 공개합니다.
- **패닉을 경계에서 막아라.** `rust_parse_port`는 본문 전체를 `catch_unwind`로 감싸, 예상치 못한 패닉도 `ERR_PANIC`이라는 오류 코드로 바꿉니다. 30.5절에서 본 것처럼, 그러지 않으면 패닉이 프로세스 전체를 중단시킵니다.
- **Rust 타입을 노출하지 마라.** `String`, `Vec`, 트레이트 객체는 C가 이해할 수 없습니다. 원시 타입, `#[repr(C)]` 구조체, 불투명 포인터만 씁니다.

## 30.7 bindgen과 cbindgen

이 장에서는 바인딩을 손으로 썼지만, 큰 라이브러리라면 자동화 도구를 씁니다.

- **`bindgen`**: C/C++ 헤더를 읽어 `sys` 모듈의 `extern` 선언과 `#[repr(C)]` 타입을 **자동으로 생성**합니다. libclang으로 헤더를 실제로 해석하므로, 매크로 상수, 비트 필드, 공용체까지 정확하게 옮깁니다. 보통 빌드 스크립트에서 실행해 `OUT_DIR`에 결과를 쓰고, `include!(concat!(env!("OUT_DIR"), "/bindings.rs"))`로 가져옵니다. 헤더가 바뀔 때마다 손으로 고칠 필요가 없고, 30.2절에서 말한 "시그니처가 C와 맞지 않는" 위험을 크게 줄입니다.
- **`cbindgen`**: 반대로 Rust 코드의 `extern "C"` 함수와 `#[repr(C)]` 타입을 읽어 **C 헤더를 생성**합니다. 30.6절처럼 Rust 라이브러리를 C에 공개할 때 헤더와 구현이 어긋나지 않게 해 줍니다.

자동 생성된 바인딩도 여전히 **원시 바인딩**이라는 점을 기억하십시오. `bindgen`이 만든 함수는 모두 `unsafe`이며, 안전한 래퍼(30.3절)는 여전히 사람이 설계해야 합니다. 라이브러리의 소유권 규칙과 스레드 안전성은 헤더에 적혀 있지 않기 때문입니다.

> **참고**: 이 책의 검증 환경에는 libclang이 없어 `bindgen`을 실행하지 못했으므로, 생성 결과는 싣지 않았습니다. 이 장의 `sys` 모듈은 헤더를 보고 손으로 옮긴 것입니다.

## 30.8 흔한 실수와 컴파일러 메시지 읽기

이 절의 메시지는 Rust 1.97의 실제 출력이며, `code/ch30-ffi/src/mistakes.rs`의 문서 테스트가 경고를 오류로 승격해 검증합니다.

### 실수 1: 임시 CString의 포인터

```rust,ignore
let p = CString::new("hi").unwrap().as_ptr();
unsafe { puts(p) }; // p is already dangling
```

```text
warning: this creates a dangling pointer because temporary `CString` is dropped at end of statement
 --> src/main.rs:3:41
  |
3 |     let p = CString::new("hi").unwrap().as_ptr();
  |             --------------------------- ^^^^^^ pointer created here
  |             |
  |             this `CString` is dropped at end of statement
  |
  = help: bind the `CString` to a variable such that it outlives the pointer returned by `as_ptr`
  = note: a dangling pointer is safe, but dereferencing one is undefined behavior
```

FFI에서 가장 유명한 실수이며, 26장 실수 1(임시 값을 빌린 퓨처)과 같은 원리입니다. `CString`은 이름 없는 임시 값이므로 문장 끝에서 해제되고, `p`는 해제된 버퍼를 가리킵니다. 경고의 `help`대로 `let cs = CString::new("hi")?;`로 이름을 붙인 뒤 `cs.as_ptr()`을 쓰십시오. 컴파일러가 경고로 잡아 주는 것은 이 단순한 형태뿐이므로, 원리를 기억하는 것이 중요합니다.

### 실수 2: repr(C) 없는 구조체를 넘김

```rust,ignore
pub struct Point { x: f64, y: f64 }

unsafe extern "C" {
    fn point_len(p: Point) -> f64;
}
```

```text
warning: `extern` block uses type `Point`, which is not FFI-safe
 --> src/lib.rs:4:21
  |
4 |     fn point_len(p: Point) -> f64;
  |                     ^^^^^ not FFI-safe
  |
  = help: consider adding a `#[repr(C)]` or `#[repr(transparent)]` attribute to this struct
  = note: this struct has unspecified layout
```

Rust 구조체의 배치는 정해져 있지 않으므로(25장), C의 구조체와 필드 순서와 채움이 같다는 보장이 없습니다. 이 예처럼 필드가 같은 타입 두 개라면 우연히 맞을 수도 있지만, 그것은 UB가 "동작하는 것처럼 보이는" 27장의 사례일 뿐입니다. `#[repr(C)]`를 붙이십시오.

### 실수 3: Rust 타입을 C에 넘김

```rust,ignore
unsafe extern "C" {
    fn puts(s: String) -> i32;
}
```

```text
warning: `extern` block uses type `String`, which is not FFI-safe
 --> src/lib.rs:2:16
  |
2 |     fn puts(s: String) -> i32;
  |                ^^^^^^ not FFI-safe
  |
  = help: consider adding a `#[repr(C)]` or `#[repr(transparent)]` attribute to this struct
  = note: this struct has unspecified layout
```

`help`는 일반적인 제안이라 이 경우에는 맞지 않습니다. `String`에 `#[repr(C)]`를 붙일 수는 없습니다. 올바른 선언은 `fn puts(s: *const c_char) -> c_int;`이고, 호출할 때 `CString`으로 변환합니다. FFI 경고는 기본적으로 **경고**일 뿐이므로, FFI 코드가 있는 크레이트에서는 `#![deny(improper_ctypes)]`로 오류로 만드는 것을 권합니다.

### 실수 4(실행 시간): extern "C" 경계를 넘는 패닉

30.5절에서 본 대로, `extern "C"` 함수 밖으로 패닉이 빠져나가면 "panic in a function that cannot unwind"와 함께 프로세스가 중단됩니다. C에서 호출될 수 있는 모든 Rust 함수(공개 함수와 콜백)는 `catch_unwind`로 감싸십시오.

### 실수 5(논리 오류): 다른 할당자로 해제

```rust,ignore
let raw = unsafe { sys::greet(name.as_ptr()) };
let s = unsafe { CString::from_raw(raw) }; // UB: raw came from C's malloc, not from Rust
```

`CString::from_raw`는 **`CString::into_raw`로 만든 포인터만** 받습니다. C의 `malloc`으로 할당된 메모리를 Rust의 할당자로 해제하는 것은 UB이며, 할당자가 우연히 같은 플랫폼에서는 테스트를 통과합니다. 30.4절의 원칙, "할당한 쪽이 해제한다"를 지키십시오.

## 30.9 설계 관점: 경계를 좁고 분명하게

**층을 나누라.** 원시 바인딩(`sys`, 대개 별도의 `-sys` 크레이트)과 안전한 래퍼를 분리하십시오. 원시 층은 C 헤더를 기계적으로 옮긴 것이고(`bindgen`), 래퍼 층은 소유권, 수명, 오류, 스레드 안전성을 Rust의 타입으로 표현하는 **설계**입니다. `openssl-sys`와 `openssl`, `libsqlite3-sys`와 `rusqlite`가 이 구조입니다.

**C의 규칙을 Rust 타입으로 옮기라.** C 라이브러리의 문서에 적힌 규칙, 즉 "이 핸들은 `free` 함수로 해제해야 한다", "이 문자열은 핸들이 살아 있는 동안만 유효하다", "이 함수는 스레드 안전하지 않다"를 각각 `Drop`, 라이프타임, `!Send`로 표현하면, 사용자는 문서를 읽지 않아도 그 규칙을 어길 수 없습니다. 이것이 Rust로 C 라이브러리를 감싸는 가장 큰 가치입니다.

**경계를 넘는 것은 최소한으로.** 경계를 넘는 호출마다 변환 비용(문자열 복사, 검사)과 `unsafe` 검토 비용이 듭니다. 작은 함수를 많이 부르는 대신 큰 단위의 작업을 한 번에 넘기는 API가 대개 더 빠르고 안전합니다.

**양쪽에서 테스트하라.** 래퍼의 단위 테스트, 그리고 가능하다면 C 쪽의 새니타이저(AddressSanitizer)를 켠 테스트로 메모리 오류를 찾으십시오. Miri는 C 코드를 실행할 수 없으므로(27장), FFI 경계의 검증에는 새니타이저와 Valgrind 같은 도구가 필요합니다.

## 요약

- FFI는 C의 ABI로 다른 언어와 함수를 주고받는다. `extern "C"`로 호출 규약을, `#[repr(C)]`로 메모리 배치를 맞추고, FFI 안전한 타입(정수, 포인터, `repr(C)` 구조체, 함수 포인터)만 넘긴다.
- 빌드 스크립트(`build.rs`)와 `cc` 크레이트로 C 코드를 빌드해 연결한다. `rerun-if-changed`와 `links`를 설정한다.
- 2024 에디션의 `unsafe extern "C"` 블록에 C 시그니처를 선언한다. 시그니처가 맞는지는 선언하는 쪽의 책임이다. 메모리를 건드리지 않는 함수는 `safe fn`으로 표시할 수 있다.
- 원시 바인딩 위에 건전한 안전 래퍼를 만든다. 슬라이스는 포인터와 길이로, 불투명 핸들은 `NonNull`과 `Drop`을 가진 RAII 타입으로, C 버퍼를 가리키는 문자열은 `&self`에 묶인 라이프타임으로 표현한다.
- `CString`은 Rust → C, `&CStr`은 C → Rust 문자열이다. 중간의 NUL은 오류다. 메모리는 할당한 쪽이 해제한다.
- 클로저는 트램펄린 함수와 `void*` 사용자 데이터로 C 콜백에 넘긴다. `extern "C"` 밖으로 빠져나가는 패닉은 프로세스를 중단하므로 `catch_unwind`로 붙잡아 경계 건너편에서 다시 일으키거나 오류 코드로 바꾼다.
- `#[unsafe(no_mangle)] pub unsafe extern "C" fn`으로 Rust 함수를 C에 공개한다. 포인터를 검사하고, 오류는 정수 코드로, 결과는 출력 포인터로 돌려준다. `cdylib`/`staticlib`으로 빌드한다.
- `bindgen`은 C 헤더에서 원시 바인딩을, `cbindgen`은 Rust 코드에서 C 헤더를 생성한다. 안전한 래퍼는 여전히 사람이 설계한다.

## 퀴즈

**문제 1.** 다음 중 `extern "C"` 함수의 매개변수로 그대로 쓸 수 있는 것은 무엇일까요?

1. `&str`
2. `Vec<u8>`
3. `*const c_char`
4. `Option<String>`

<details>
<summary>정답 보기</summary>

**3번**입니다. `&str`은 (포인터, 길이) 쌍으로 된 넓은 포인터라 C에 대응하는 타입이 없고, `Vec`과 `String`은 배치가 정해지지 않은 Rust 타입입니다. 문자열은 `CString`으로 변환해 `*const c_char`로 넘깁니다.

</details>

**문제 2.** 다음 코드의 문제는 무엇이며, 어떻게 고칠까요?

```rust,ignore
fn print(s: &str) {
    unsafe { puts(CString::new(s).unwrap().as_ptr()) };
}
```

<details>
<summary>정답 보기</summary>

**이 경우는 실제로 문제가 없습니다.** 임시 `CString`은 그것을 포함하는 **문장 전체**가 끝날 때 해제되므로, `puts` 호출이 끝날 때까지 살아 있습니다. 30.8절 실수 1이 문제였던 것은 포인터를 `let p = ...;`로 변수에 저장해 **다음 문장에서** 썼기 때문입니다. 그래도 `unwrap()`은 중간에 NUL이 있으면 패닉하므로, 실무에서는 `CString`을 변수로 만들고 오류를 처리하는 것이 읽기도 쉽고 안전합니다. 이처럼 임시 값의 수명 규칙(4장)을 정확히 아는 것이 FFI에서 중요합니다.

</details>

**문제 3.** C 라이브러리의 `char* make_name(void)`가 `malloc`으로 할당한 문자열을 돌려줍니다. Rust에서 이것을 `String`으로 받는 올바른 순서는 무엇일까요?

<details>
<summary>정답 보기</summary>

1. 반환된 포인터가 널인지 확인한다.
2. `CStr::from_ptr(ptr)`로 빌려 `to_string_lossy().into_owned()`(또는 `to_str()`)로 Rust `String`에 **복사**한다.
3. C 라이브러리가 제공하는 해제 함수(없다면 C의 `free`)로 원래 포인터를 해제한다.

`CString::from_raw`로 소유권을 가져오거나 Rust의 할당자로 해제하면 안 됩니다. 할당한 쪽(C)이 해제해야 합니다.

</details>

**문제 4.** C 라이브러리가 콜백을 등록해 두었다가 나중에(등록 함수가 돌아온 뒤에) 호출합니다. 30.5절의 `for_each_even` 래퍼처럼 지역 변수의 주소를 `void*`로 넘기면 어떤 문제가 생길까요?

<details>
<summary>정답 보기</summary>

등록 함수가 돌아오면 지역 변수(`state`)는 해제되므로, 나중에 C가 콜백에 넘겨주는 `void*`는 **매달린 포인터**가 되어 UB입니다. 이런 API에는 클로저를 `Box`에 담아 `Box::into_raw`로 힙에 고정된 포인터를 넘기고, 등록을 해제할 때 `Box::from_raw`로 되돌려 해제해야 합니다. 래퍼 타입의 `Drop`에서 등록 해제와 메모리 해제를 함께 하면 안전합니다.

</details>

**문제 5.** C에서 호출되는 Rust 함수가 `catch_unwind` 없이 패닉하면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

Rust 1.81부터 `extern "C"` 함수 밖으로 패닉이 빠져나가려 하면 **프로세스가 중단됩니다**("panic in a function that cannot unwind"). 정의되지 않은 동작은 아니지만, 함수 하나의 버그로 프로그램 전체(예: 이 함수를 쓰는 Python 인터프리터)가 죽습니다. 그래서 C에 공개하는 함수는 본문을 `catch_unwind`로 감싸 패닉을 오류 코드로 바꿔야 합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch30-ffi/src/`에 있습니다.

### 연습 문제 1: 안전한 래퍼

C 함수 `stats_sum(const int32_t*, size_t)`과 `str_count_char(const char*, char)`에 대한 안전한 래퍼 `sum(&[i32]) -> i64`와 `count_char(&str, u8) -> Result<usize, NulError>`를 작성하십시오. 각 `unsafe` 블록에 SAFETY 주석을 달고, 빈 슬라이스와 중간에 NUL이 있는 문자열을 테스트하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn sum(data: &[i32]) -> i64 {
    // SAFETY: the pointer and length come from a valid slice; C only reads `len` elements.
    unsafe { sys::stats_sum(data.as_ptr(), data.len()) }
}

pub fn count_char(s: &str, c: u8) -> Result<usize, NulError> {
    let cs = CString::new(s)?;
    // SAFETY: `cs` is a valid NUL-terminated string that outlives the call.
    Ok(unsafe { sys::str_count_char(cs.as_ptr(), c as c_char) })
}
```

`sum`은 실패할 수 없으므로 그냥 값을 돌려주고, `count_char`는 Rust 문자열을 C 문자열로 바꾸는 단계에서 실패할 수 있으므로 `Result`를 돌려줍니다. 경계를 넘는 데 필요한 변환이 실패할 수 있는지가 래퍼의 시그니처를 정합니다. `stats_sum`이 `int64_t`를 돌려주도록 C를 설계한 덕분에 `i32::MAX`를 더해도 넘치지 않는다는 것도 테스트로 확인합니다.

</details>

### 연습 문제 2: 불투명 핸들의 RAII 래퍼

C의 `Counter` API(`counter_new`, `counter_add`, `counter_total`, `counter_label`, `counter_free`)를 감싸는 Rust 타입 `Counter`를 만드십시오. 해제를 잊거나 두 번 해제할 수 없어야 하고, `label()`이 돌려주는 문자열이 `Counter`보다 오래 살 수 없어야 하며, C 코드의 스레드 안전성을 모르므로 `Counter`는 다른 스레드로 보낼 수 없어야 합니다.

<details>
<summary>정답 보기</summary>

목록 30-4의 `Counter`가 정답입니다. 요구 사항과 Rust의 도구가 하나씩 대응합니다.

| 요구 사항 | 도구 |
|---|---|
| 해제를 잊을 수 없다 | `Drop`에서 `counter_free` |
| 두 번 해제할 수 없다 | 포인터를 소유한 값은 하나(이동, 4장) |
| 널 포인터를 쓰지 않는다 | `NonNull::new`로 생성 시 검사 |
| `label()`이 `Counter`보다 오래 살 수 없다 | `fn label(&self) -> &str` 라이프타임 생략(13장) |
| 다른 스레드로 보낼 수 없다 | `PhantomData<*mut ()>`로 `!Send`/`!Sync`(18장, 22장) |
| 동시에 두 곳에서 수정할 수 없다 | `add(&mut self)` |

C 라이브러리의 문서에 흩어져 있던 규칙들이 모두 타입으로 옮겨졌습니다. 30.9절에서 말한 "C의 규칙을 Rust 타입으로 옮기라"의 실례입니다.

</details>

### 연습 문제 3: 패닉을 견디는 콜백

C 함수 `for_each_even(data, len, cb, user_data)`에 Rust 클로저를 넘기는 `for_each_even(data: &[i32], f: impl FnMut(i32))`를 만드십시오. 클로저가 패닉하면 프로세스가 중단되지 않고, C 함수가 돌아온 뒤 호출한 쪽에서 같은 패닉이 다시 일어나야 합니다.

<details>
<summary>정답 보기</summary>

목록 30-4의 `for_each_even`이 정답입니다. 핵심은 세 가지입니다.

1. **트램펄린**: 제네릭 `unsafe extern "C" fn trampoline<F: FnMut(i32)>`가 `void*`를 `&mut State<F>`로 되돌려 클로저를 부릅니다.
2. **패닉 붙잡기**: 클로저 호출을 `catch_unwind(AssertUnwindSafe(...))`로 감싸고, 패닉의 내용(`Box<dyn Any + Send>`)을 `State`에 저장합니다. 이미 패닉한 뒤에는 나머지 호출을 건너뜁니다. `AssertUnwindSafe`는 9장에서 말한 "언와인딩 안전성"을 우리가 책임지겠다는 표시로, 여기서는 패닉 뒤에 그 클로저를 다시 쓰지 않으므로 안전합니다.
3. **다시 일으키기**: C 함수가 돌아온 뒤 저장된 패닉이 있으면 `resume_unwind`로 원래 패닉을 그대로 다시 일으킵니다.

테스트는 바깥에서 `catch_unwind`로 받은 패닉 메시지가 클로저가 낸 "callback failed at 4"와 같은지 확인합니다. 패닉이 C를 지나 정보를 잃지 않고 전달된 것입니다.

</details>

### 연습 문제 4 (도전): C에 공개하는 파서

문자열을 포트 번호(`u16`)로 해석하는 Rust 함수를 C에 공개하십시오. 시그니처는 `int32_t rust_parse_port(const char *s, uint16_t *out)`이며, 성공하면 0을 돌려주고 `*out`에 결과를 씁니다. 널 포인터, 잘못된 UTF-8, 해석 실패, 그리고 **함수 안에서 일어난 패닉**을 각각 다른 음수 오류 코드로 돌려주십시오.

<details>
<summary>정답 보기</summary>

목록 30-5의 `rust_parse_port`가 정답입니다. 구조는 "검사 → `catch_unwind` 안에서 작업 → 결과를 오류 코드로 변환"입니다.

- 널 포인터는 `catch_unwind` **밖에서** 먼저 검사해 `ERR_NULL`을 돌려줍니다. 널을 `CStr::from_ptr`에 넘기는 것 자체가 UB이기 때문입니다.
- 실제 작업은 `catch_unwind` 안에서 하며, 정상적인 실패(`ERR_UTF8`, `ERR_PARSE`)는 `Result`로 돌려줍니다.
- `catch_unwind`가 패닉을 잡으면 `ERR_PANIC`이 됩니다. 예제 30-2에서 `"panic"`을 넣으면 패닉 메시지가 출력되지만 함수는 `-99`를 돌려주고 프로그램은 계속 실행됩니다.
- 성공했을 때만 `*out`에 씁니다. 실패했을 때 출력을 건드리지 않는 것은 C API의 일반적인 관례입니다.

이 함수를 C 프로그램에서 쓰게 하려면 `cbindgen`으로 헤더를 만들고(오류 코드 상수 포함), `crate-type = ["staticlib"]`로 빌드해 C 프로그램과 연결합니다.

</details>

## 더 읽을거리

- 『The Rustonomicon』의 "FFI" 장: 불투명 타입, 콜백, 언와인딩의 공식 안내
- `std::ffi` 모듈 문서: `CString`, `CStr`, `c_*` 타입들
- 『The Cargo Book』의 "Build Scripts": `build.rs`, `links`, `cargo::` 명령의 전체 목록
- `bindgen` 사용자 안내서(rust-lang.github.io/rust-bindgen)와 `cbindgen` 문서
- `rusqlite`와 `libsqlite3-sys`의 소스: 이 장의 `-sys`/래퍼 구조를 실무 수준으로 구현한 예
- PyO3 안내서(pyo3.rs): Rust로 Python 확장 모듈을 만드는 FFI의 실전

다음 장에서는 18장에서 사용하기만 했던 원자적 연산과 동기화 도구의 내부로 들어갑니다. 메모리 순서를 배우고, 스핀 락, 채널, `Arc`를 직접 만듭니다.
