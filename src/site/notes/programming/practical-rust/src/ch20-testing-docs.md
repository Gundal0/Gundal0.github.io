---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch20-testing-docs/","dg-note-properties":{}}
---


# 20장 테스트와 문서화

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 단위 테스트, 통합 테스트, 문서 테스트의 차이를 설명하고 각각을 알맞은 곳에 둘 수 있다.
> - `assert!` 계열 매크로, `should_panic`, `Result`를 돌려주는 테스트, `ignore`를 쓸 수 있다.
> - `cargo test`의 출력을 읽고, 테스트를 골라 실행하고, 실패 메시지에서 원인을 찾을 수 있다.
> - 표 기반 테스트, 공용 도우미 모듈, 정리하는 픽스처로 테스트를 구성할 수 있다.
> - 속성 기반 테스트로 "항상 성립해야 하는 성질"을 검사할 수 있다.
> - 시간이나 파일 시스템 같은 외부 요인을 주입해 결정적으로 테스트할 수 있게 설계할 수 있다.
> - rustdoc으로 예제가 실행되는 문서를 쓸 수 있다.
> - 간단한 벤치마크를 작성하고, 그 한계를 설명할 수 있다.

이 책의 모든 장은 `#[cfg(test)] mod tests`와 문서 테스트로 검증된 코드를 담고 있습니다. 6장에서 "테스트의 자세한 문법과 구성은 20장에서 다룬다"고 약속한 뒤로 열네 장 동안 테스트를 써 왔으니, 이제 그 도구를 체계적으로 정리할 때입니다.

Rust는 테스트를 언어와 도구에 깊이 통합했습니다. 별도의 테스트 프레임워크를 고르거나 설정할 필요 없이 `cargo test` 하나로 단위 테스트, 통합 테스트, 문서 안의 예제까지 모두 실행됩니다. 그리고 문서는 rustdoc이 코드의 주석에서 생성하며, 문서 안의 예제는 테스트로 실행되므로 **문서가 코드와 어긋날 수 없습니다.**

이 장의 예제 크레이트 `code/ch20-testing`은 `"1h30m"` 같은 기간 문자열을 다루는 작은 라이브러리입니다. 테스트할 만한 경계 상황이 많고, 문서화할 만한 공개 API가 있으며, 속성 기반 테스트에 어울리는 "왕복" 성질을 가지고 있어 골랐습니다.

## 20.1 단위 테스트와 통합 테스트

Rust 프로젝트의 테스트는 위치에 따라 세 종류로 나뉩니다.

| 종류 | 위치 | 접근할 수 있는 것 | 목적 |
|---|---|---|---|
| 단위 테스트 | 각 모듈의 `#[cfg(test)] mod tests` | 비공개 항목까지 모두 | 작은 단위의 정확성 |
| 통합 테스트 | `tests/*.rs` | 공개 API만 | 바깥 사용자의 관점에서 함께 동작하는지 |
| 문서 테스트 | 문서 주석 안의 코드 블록 | 공개 API만 | 문서의 예제가 실제로 동작하는지 |

### 단위 테스트

**목록 20-1** 예제 라이브러리와 단위 테스트 (`code/ch20-testing/src/lib.rs`)

````rust,ignore
//! # durations: 사람이 읽는 기간 문자열
//!
//! `"1h30m"` 같은 문자열과 [`std::time::Duration`]을 서로 바꾼다.
//!
//! ```
//! use ch20_testing::{format_duration, parse_duration};
//!
//! let d = parse_duration("1h30m")?;
//! assert_eq!(d.as_secs(), 5400);
//! assert_eq!(format_duration(d), "1h30m");
//! # Ok::<(), ch20_testing::ParseDurationError>(())
//! ```
//!
//! 이 크레이트는 20장의 예제이며, 테스트의 종류별로 다음 위치에 있다.
//!
//! | 종류 | 위치 |
//! |---|---|
//! | 단위 테스트 | 각 모듈 아래의 `#[cfg(test)] mod tests` |
//! | 문서 테스트 | 문서 주석 안의 코드 블록 |
//! | 통합 테스트 | `tests/*.rs` |
//! | 속성 기반 테스트 | `tests/properties.rs` |

use std::fmt;
use std::time::Duration;

pub mod mistakes;
pub mod solutions;

/// 기간 문자열을 해석하지 못한 이유.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ParseDurationError {
    /// 빈 문자열.
    Empty,
    /// 숫자 없이 단위만 있음. 예: `"h"`.
    MissingNumber { at: usize },
    /// 숫자 뒤에 단위가 없음. 예: `"90"`.
    MissingUnit,
    /// 알 수 없는 단위. 예: `"5x"`.
    UnknownUnit(char),
    /// 결과가 너무 큼.
    Overflow,
}

impl fmt::Display for ParseDurationError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty => write!(f, "empty duration"),
            Self::MissingNumber { at } => write!(f, "expected a number at byte {at}"),
            Self::MissingUnit => write!(f, "number without a unit (use d, h, m or s)"),
            Self::UnknownUnit(c) => write!(f, "unknown unit {c:?} (use d, h, m or s)"),
            Self::Overflow => write!(f, "duration is too large"),
        }
    }
}

impl std::error::Error for ParseDurationError {}

/// 단위 문자 하나가 몇 초인지. 비공개 도우미 함수지만 단위 테스트할 수 있다.
fn unit_seconds(unit: char) -> Option<u64> {
    match unit {
        'd' => Some(86_400),
        'h' => Some(3_600),
        'm' => Some(60),
        's' => Some(1),
        _ => None,
    }
}

/// `"1d2h30m15s"` 형식의 문자열을 [`Duration`]으로 바꾼다.
///
/// 단위는 `d`(일), `h`(시), `m`(분), `s`(초)이며, 순서와 반복에 제한이 없다.
/// 각 부분의 값을 모두 더한다. 공백은 무시한다.
///
/// # Examples
///
/// ```
/// use ch20_testing::parse_duration;
/// use std::time::Duration;
///
/// assert_eq!(parse_duration("90s"), Ok(Duration::from_secs(90)));
/// assert_eq!(parse_duration("1h 1m"), Ok(Duration::from_secs(3660)));
/// ```
///
/// # Errors
///
/// 형식이 맞지 않으면 [`ParseDurationError`]를 돌려준다.
///
/// ```
/// use ch20_testing::{parse_duration, ParseDurationError};
///
/// assert_eq!(parse_duration("5x"), Err(ParseDurationError::UnknownUnit('x')));
/// assert_eq!(parse_duration("90"), Err(ParseDurationError::MissingUnit));
/// ```
pub fn parse_duration(input: &str) -> Result<Duration, ParseDurationError> {
    let s: String = input.chars().filter(|c| !c.is_whitespace()).collect();
    if s.is_empty() {
        return Err(ParseDurationError::Empty);
    }
    let mut total: u64 = 0;
    let mut number: Option<u64> = None;
    for (i, c) in s.char_indices() {
        if let Some(digit) = c.to_digit(10) {
            let n = number.unwrap_or(0);
            number = Some(n.checked_mul(10).and_then(|n| n.checked_add(u64::from(digit))).ok_or(ParseDurationError::Overflow)?);
        } else {
            let secs = unit_seconds(c).ok_or(ParseDurationError::UnknownUnit(c))?;
            let n = number.take().ok_or(ParseDurationError::MissingNumber { at: i })?;
            let part = n.checked_mul(secs).ok_or(ParseDurationError::Overflow)?;
            total = total.checked_add(part).ok_or(ParseDurationError::Overflow)?;
        }
    }
    if number.is_some() {
        return Err(ParseDurationError::MissingUnit);
    }
    Ok(Duration::from_secs(total))
}

/// [`Duration`]을 가장 짧은 표준 형식으로 바꾼다. 1초 미만은 버린다.
///
/// ```
/// use ch20_testing::format_duration;
/// use std::time::Duration;
///
/// assert_eq!(format_duration(Duration::from_secs(93_784)), "1d2h3m4s");
/// assert_eq!(format_duration(Duration::from_secs(0)), "0s");
/// ```
pub fn format_duration(d: Duration) -> String {
    let mut secs = d.as_secs();
    if secs == 0 {
        return String::from("0s");
    }
    let mut out = String::new();
    for (unit, size) in [('d', 86_400), ('h', 3_600), ('m', 60), ('s', 1)] {
        let n = secs / size;
        if n > 0 {
            out.push_str(&format!("{n}{unit}"));
            secs %= size;
        }
    }
    out
}

/// `total`을 `parts`개로 최대한 고르게 나눈다. 앞쪽 몫이 하나씩 더 크다.
///
/// ```
/// assert_eq!(ch20_testing::split_evenly(10, 3), vec![4, 3, 3]);
/// ```
///
/// # Panics
///
/// `parts`가 0이면 패닉한다.
///
/// ```should_panic
/// ch20_testing::split_evenly(10, 0);
/// ```
pub fn split_evenly(total: u64, parts: usize) -> Vec<u64> {
    assert!(parts > 0, "parts must be at least 1");
    let parts_u64 = parts as u64;
    let (base, extra) = (total / parts_u64, total % parts_u64);
    (0..parts_u64).map(|i| base + u64::from(i < extra)).collect()
}

/// 파일의 각 줄을 기간으로 해석해 합계를 낸다. 빈 줄과 `#` 주석은 건너뛴다.
///
/// # Errors
///
/// 파일을 읽지 못하거나 어떤 줄의 형식이 틀리면 줄 번호와 함께 오류를 돌려준다.
pub fn total_from_file(path: &std::path::Path) -> Result<Duration, Box<dyn std::error::Error>> {
    let text = std::fs::read_to_string(path)?;
    let mut total = Duration::ZERO;
    for (i, line) in text.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let d = parse_duration(line).map_err(|e| format!("line {}: {e}", i + 1))?;
        total += d;
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Unit tests can test private functions.
    #[test]
    fn units() {
        assert_eq!(unit_seconds('h'), Some(3600));
        assert_eq!(unit_seconds('x'), None);
    }

    #[test]
    fn parses_mixed_units() {
        assert_eq!(parse_duration("1d2h3m4s").unwrap().as_secs(), 93_784);
        assert_eq!(parse_duration("30m1h").unwrap().as_secs(), 5_400); // order does not matter
        assert_eq!(parse_duration("1m1m").unwrap().as_secs(), 120); // repeats add up
    }

    // A test can return Result and use `?`.
    #[test]
    fn whitespace_is_ignored() -> Result<(), ParseDurationError> {
        assert_eq!(parse_duration(" 1 h \t 5 m ")?.as_secs(), 3_900);
        Ok(())
    }

    #[test]
    fn errors() {
        use ParseDurationError::*;
        assert_eq!(parse_duration(""), Err(Empty));
        assert_eq!(parse_duration("h"), Err(MissingNumber { at: 0 }));
        assert_eq!(parse_duration("1h2"), Err(MissingUnit));
        assert_eq!(parse_duration("3w"), Err(UnknownUnit('w')));
        assert_eq!(parse_duration("99999999999999999999s"), Err(Overflow));
    }

    #[test]
    #[should_panic(expected = "parts must be at least 1")]
    fn split_into_zero_parts_panics() {
        split_evenly(1, 0);
    }

    #[test]
    #[ignore = "slow: run with `cargo test -- --ignored`"]
    fn exhaustive_round_trip_for_one_day() {
        for s in 0..86_400 {
            let d = Duration::from_secs(s);
            assert_eq!(parse_duration(&format_duration(d)), Ok(d));
        }
    }
}
````

단위 테스트는 테스트할 코드와 **같은 파일**에, 보통 맨 아래의 `tests` 모듈에 둡니다. 그 구조의 각 부분에는 이유가 있습니다.

- **`#[cfg(test)]`** 는 `cargo test`로 빌드할 때만 이 모듈을 컴파일하라는 뜻입니다. 일반 빌드(`cargo build`)에서는 테스트 코드가 바이너리에 들어가지 않습니다. 19장의 `#[cfg(feature = ...)]`와 같은 조건부 컴파일입니다.
- **`mod tests`** 는 자식 모듈이므로 19장의 가시성 규칙에 따라 부모의 **비공개 항목**에 접근할 수 있습니다. 예제의 `units` 테스트가 비공개 함수 `unit_seconds`를 직접 검사합니다.
- **`use super::*;`** 는 부모 모듈의 항목을 모두 가져옵니다. 19장에서 글롭 가져오기는 테스트와 프렐루드에만 쓰라고 했는데, 이것이 그 예외입니다. 이 줄을 빠뜨리면 테스트 안에서 부모의 함수를 찾지 못합니다(20.7절 실수 2).
- **`#[test]`** 가 붙은 함수가 테스트입니다. 테스트 함수는 매개변수가 없어야 하고, `()`이나 `Result<(), E>`를 돌려줍니다.

### 테스트의 결과를 정하는 방법

테스트는 **패닉하면 실패, 그렇지 않으면 성공**입니다. 단언(assertion) 매크로는 조건이 맞지 않을 때 유용한 메시지와 함께 패닉합니다.

| 매크로 | 실패 조건 | 실패 시 출력 |
|---|---|---|
| `assert!(조건)` | 조건이 거짓 | 조건식 |
| `assert_eq!(a, b)` | `a != b` | 두 값(`Debug`) |
| `assert_ne!(a, b)` | `a == b` | 두 값 |
| `debug_assert!` 계열 | 위와 같음 | 릴리스 빌드에서는 검사하지 않음 |

모든 단언 매크로는 마지막 인수로 서식 문자열을 받아 실패 메시지에 덧붙입니다. 표 기반 테스트에서 어떤 입력이 실패했는지 알려 주는 데 특히 유용합니다(20.3절).

이 밖의 테스트 속성은 다음과 같습니다.

- **`#[should_panic(expected = "...")]`**: 패닉해야 성공입니다. `split_evenly`처럼 계약 위반에 패닉하는 함수를 검사합니다. `expected`로 패닉 메시지의 일부를 지정하십시오. 지정하지 않으면 엉뚱한 이유(예: 인덱스 범위 초과)로 패닉해도 테스트가 통과합니다(20.7절 실수 4).
- **`Result`를 돌려주는 테스트**: `whitespace_is_ignored`처럼 `Result<(), E>`를 돌려주면 테스트 안에서 `?`를 쓸 수 있습니다. `Err`를 돌려주면 실패입니다. 오류 타입은 `Debug`를 구현해야 합니다(20.7절 실수 3).
- **`#[ignore]`**: 기본 실행에서 제외합니다. 느리거나 네트워크가 필요한 테스트에 쓰며, 이유를 문자열로 적을 수 있습니다.

### 통합 테스트

`tests/` 디렉터리의 각 파일은 **별도의 크레이트**로 컴파일됩니다. 19장에서 본 대로 바깥 사용자처럼 라이브러리를 `ch20_testing::`로 가져와 쓰며, 공개 API에만 접근할 수 있습니다.

**목록 20-2** 표 기반 통합 테스트 (`code/ch20-testing/tests/parse.rs`)

```rust,ignore
//! 통합 테스트: 공개 API만 쓴다. 각 파일은 별도의 크레이트로 컴파일된다.

mod common;

use ch20_testing::{ParseDurationError, format_duration, parse_duration};
use common::hms;

#[test]
fn table_of_valid_inputs() {
    let cases = [
        ("1s", hms(0, 0, 1)),
        ("59s", hms(0, 0, 59)),
        ("1m", hms(0, 1, 0)),
        ("1h30m", hms(1, 30, 0)),
        ("2h 15m 30s", hms(2, 15, 30)),
        ("1d", hms(24, 0, 0)),
    ];
    for (input, expected) in cases {
        assert_eq!(parse_duration(input), Ok(expected), "input: {input:?}");
    }
}

#[test]
fn table_of_invalid_inputs() {
    for (input, expected) in [
        ("", ParseDurationError::Empty),
        ("   ", ParseDurationError::Empty),
        ("m", ParseDurationError::MissingNumber { at: 0 }),
        ("10", ParseDurationError::MissingUnit),
        ("10y", ParseDurationError::UnknownUnit('y')),
        ("1h-5m", ParseDurationError::UnknownUnit('-')),
    ] {
        assert_eq!(parse_duration(input), Err(expected.clone()), "input: {input:?}");
        assert!(!expected.to_string().is_empty());
    }
}

#[test]
fn formats_canonically() {
    assert_eq!(format_duration(hms(0, 90, 0)), "1h30m");
    assert_eq!(format_duration(hms(25, 0, 1)), "1d1h1s");
}
```

통합 테스트는 단위 테스트가 놓치는 것을 잡습니다. 각 함수가 따로는 잘 동작해도 함께 쓸 때 문제가 생길 수 있고, 공개 API가 실제로 쓰기 불편할 수도 있습니다. 통합 테스트는 **라이브러리의 첫 번째 외부 사용자** 역할을 합니다. 19장의 "바이너리를 라이브러리의 첫 사용자로"와 같은 생각입니다.

> **참고**: 바이너리 크레이트(`src/main.rs`만 있는 패키지)는 통합 테스트에서 가져올 수 없습니다. 이것이 6장부터 로직을 `lib.rs`에 두고 `main.rs`를 얇게 유지한 또 하나의 이유입니다.

## 20.2 cargo test 사용법

`cargo test`는 세 종류의 테스트를 모두 빌드하고 실행합니다.

```text
$ cargo test -p ch20-testing --lib

running 6 tests
test tests::errors ... ok
test tests::exhaustive_round_trip_for_one_day ... ignored, slow: run with `cargo test -- --ignored`
test tests::parses_mixed_units ... ok
test tests::split_into_zero_parts_panics - should panic ... ok
test tests::units ... ok
test tests::whitespace_is_ignored ... ok

test result: ok. 5 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.02s
```

`--` 앞의 인수는 Cargo가, 뒤의 인수는 테스트 실행기가 받습니다. 자주 쓰는 형태는 다음과 같습니다.

| 명령 | 하는 일 |
|---|---|
| `cargo test` | 모든 테스트 |
| `cargo test table` | 이름에 `table`이 들어간 테스트만 |
| `cargo test --lib` | 단위 테스트만 |
| `cargo test --test parse` | `tests/parse.rs`만 |
| `cargo test --doc` | 문서 테스트만 |
| `cargo test -- --ignored` | `#[ignore]`된 테스트만 |
| `cargo test -- --include-ignored` | 무시된 테스트까지 모두 |
| `cargo test -- --nocapture` | 성공한 테스트의 출력도 보여 줌 |
| `cargo test -- --test-threads=1` | 테스트를 하나씩 순서대로 |

```text
$ cargo test -p ch20-testing --test parse table
test table_of_invalid_inputs ... ok
test table_of_valid_inputs ... ok
test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out; finished in 0.00s
```

두 가지 기본 동작을 알아 두어야 합니다.

**테스트는 병렬로 실행됩니다.** 기본적으로 여러 스레드에서 동시에 실행되므로, 테스트끼리 파일, 환경 변수, 전역 상태를 공유하면 가끔 실패하는 테스트가 됩니다(20.7절 실수 5). 테스트는 서로 독립적이어야 합니다.

**출력은 성공한 테스트에서 숨겨집니다.** 테스트 안의 `println!` 출력은 테스트가 실패했을 때만 보입니다. 디버깅 중에 성공한 테스트의 출력도 보고 싶다면 `--nocapture`를 씁니다.

### 실패 메시지 읽기

일부러 틀린 테스트를 만들어 실패 출력을 봅시다.

```rust,ignore
#[test]
fn deliberately_wrong() {
    let d = parse_duration("1h30m").unwrap();
    assert_eq!(d.as_secs(), 5000, "1h30m should be 5000 seconds (it is not)");
}
```

```text
---- deliberately_wrong stdout ----

thread 'deliberately_wrong' panicked at tests/fail.rs:7:5:
assertion `left == right` failed: 1h30m should be 5000 seconds (it is not)
  left: 5400
 right: 5000
```

`assert_eq!`는 두 값을 `Debug` 형식으로 보여 줍니다. 그래서 단언에 쓰는 타입은 `Debug`를 구현해야 하고, 7장에서 "대부분의 타입에 `#[derive(Debug)]`를 붙이라"고 한 이유 중 하나가 이것입니다. `left`와 `right`라는 이름은 매크로 인수의 순서를 뜻합니다. 팀 안에서 `assert_eq!(실제값, 기대값)` 순서를 정해 두면 실패 메시지를 읽기 쉬워집니다.

## 20.3 테스트 구성과 픽스처

### 표 기반 테스트

목록 20-2의 `table_of_valid_inputs`는 입력과 기대값의 쌍을 배열에 나열하고 반복문으로 검사합니다. 이런 **표 기반 테스트(table-driven test)** 는 경우를 추가하기 쉽고, 테스트가 무엇을 검사하는지 한눈에 보입니다. 단언의 마지막 인수 `"input: {input:?}"`가 없으면 실패했을 때 어떤 행이 문제인지 알 수 없으므로 반드시 넣으십시오.

단점은 첫 번째 실패에서 테스트 전체가 멈춘다는 것입니다. 경우마다 독립된 테스트 이름이 필요하다면 함수를 나누거나, 19장에서 본 매크로(24장에서 자세히 다룹니다)로 테스트 함수를 생성하거나, `rstest` 같은 크레이트를 씁니다.

### 공용 도우미 모듈

여러 통합 테스트 파일이 같은 도우미를 쓴다면 `tests/common/mod.rs`에 둡니다.

**목록 20-3** 통합 테스트의 공용 도우미와 픽스처 (`code/ch20-testing/tests/common/mod.rs`)

```rust,ignore
//! 통합 테스트들이 함께 쓰는 도우미. `tests/common/mod.rs`에 두면 테스트 크레이트로 취급되지 않는다.
//! 테스트 파일마다 따로 컴파일되므로, 어떤 파일은 일부 도우미를 쓰지 않는다. 그 경고를 끈다.
#![allow(dead_code)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

pub fn hms(h: u64, m: u64, s: u64) -> Duration {
    Duration::from_secs(h * 3600 + m * 60 + s)
}

/// 테스트마다 고유한 임시 디렉터리. 해제될 때 지운다(픽스처).
pub struct TempDir {
    path: PathBuf,
}

impl TempDir {
    pub fn new(label: &str) -> TempDir {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("ch20-{label}-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&path).expect("create temp dir");
        TempDir { path }
    }

    pub fn write(&self, name: &str, contents: &str) -> PathBuf {
        let p = self.path.join(name);
        std::fs::write(&p, contents).expect("write fixture file");
        p
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}
```

`tests/common.rs`가 아니라 `tests/common/mod.rs`에 두는 데는 이유가 있습니다. Cargo는 `tests/` 바로 아래의 `.rs` 파일을 모두 별도의 테스트 크레이트로 취급하므로, `tests/common.rs`라고 하면 테스트가 하나도 없는 크레이트가 하나 더 생겨 출력에 나타납니다. 하위 디렉터리의 `mod.rs`는 테스트 크레이트로 취급되지 않습니다. 19장에서 권장하지 않은 `mod.rs` 방식이 여기서는 관례입니다.

각 테스트 파일은 `mod common;`으로 이 모듈을 포함합니다. 테스트 파일마다 `common`이 **따로 컴파일**되므로, `TempDir`을 쓰지 않는 `parse.rs`에서는 "쓰이지 않는 코드" 경고가 납니다. 파일 맨 위의 `#![allow(dead_code)]`가 그것을 끕니다.

### 정리하는 픽스처

**픽스처(fixture)** 는 테스트에 필요한 환경(파일, 디렉터리, 데이터)을 준비하고 끝나면 정리하는 도구입니다. 다른 언어의 테스트 프레임워크는 `setUp`/`tearDown` 메서드를 제공하지만, Rust에서는 4장의 **RAII**가 그 역할을 합니다. `TempDir`은 만들 때 고유한 디렉터리를 만들고, `Drop`에서 지웁니다. 테스트가 성공하든, 단언이 실패해 패닉하든(9장에서 본 대로 언와인딩 중에도 `Drop`이 실행됩니다) 정리가 보장됩니다.

**목록 20-4** 픽스처를 쓰는 테스트 (`code/ch20-testing/tests/files.rs`)

```rust,ignore
//! 통합 테스트: 파일을 다루는 테스트는 테스트마다 고유한 임시 디렉터리를 쓴다.

mod common;

use ch20_testing::total_from_file;
use common::{TempDir, hms};

#[test]
fn sums_a_file() {
    let dir = TempDir::new("sum");
    let path = dir.write("log.txt", "# work log\n1h\n\n30m\n45m 30s\n");
    assert_eq!(total_from_file(&path).unwrap(), hms(2, 15, 30));
}

#[test]
fn reports_the_bad_line() {
    let dir = TempDir::new("bad");
    let path = dir.write("log.txt", "1h\noops\n");
    let err = total_from_file(&path).unwrap_err();
    assert_eq!(err.to_string(), "line 2: unknown unit 'o' (use d, h, m or s)");
}

#[test]
fn missing_file_is_an_error() {
    let dir = TempDir::new("missing");
    assert!(total_from_file(&dir.path().join("nope.txt")).is_err());
}
```

디렉터리 이름에 프로세스 ID와 원자적 카운터를 붙인 것은 **병렬 실행 때문**입니다. 모든 테스트가 같은 경로를 쓰면, 동시에 실행되는 두 테스트가 서로의 파일을 덮어씁니다. 실무에서는 `tempfile` 크레이트가 같은 일을 더 견고하게 해 줍니다.

## 20.4 속성 기반 테스트

예제 기반 테스트는 "입력 `"1h30m"`의 결과는 5400초"처럼 개별 사례를 검사합니다. 개발자가 떠올린 사례만 검사한다는 한계가 있습니다. **속성 기반 테스트(property-based testing)** 는 반대로 접근합니다. "**어떤** 입력이든 이 성질이 성립해야 한다"는 속성을 적으면, 도구가 무작위 입력을 수백 개 만들어 검사합니다.

Rust에서는 `proptest` 크레이트가 널리 쓰입니다. 테스트에만 필요한 크레이트이므로 `[dependencies]`가 아니라 **`[dev-dependencies]`** 에 추가합니다. 개발 의존성은 테스트, 예제, 벤치마크를 빌드할 때만 쓰이고, 라이브러리를 쓰는 사람에게는 전달되지 않습니다.

```toml
[dev-dependencies]
proptest = "1"
```

**목록 20-5** 속성 기반 테스트 (`code/ch20-testing/tests/properties.rs`)

```rust,ignore
//! 속성 기반 테스트: 무작위 입력으로 "항상 성립해야 하는 성질"을 검사한다.

use ch20_testing::{format_duration, parse_duration, split_evenly};
use proptest::prelude::*;
use std::time::Duration;

proptest! {
    /// 형식으로 바꾼 뒤 다시 해석하면 원래 값이 된다 (왕복).
    #[test]
    fn format_then_parse_round_trips(secs in 0u64..10_000_000_000) {
        let d = Duration::from_secs(secs);
        prop_assert_eq!(parse_duration(&format_duration(d)), Ok(d));
    }

    /// 해석은 어떤 문자열에도 패닉하지 않는다.
    #[test]
    fn parse_never_panics(s in "\\PC*") {
        let _ = parse_duration(&s);
    }

    /// 나눈 몫의 합은 원래 값이고, 몫들의 차이는 1 이하다.
    #[test]
    fn split_evenly_preserves_total(total in 0u64..1_000_000, parts in 1usize..100) {
        let v = split_evenly(total, parts);
        prop_assert_eq!(v.len(), parts);
        prop_assert_eq!(v.iter().sum::<u64>(), total);
        let (lo, hi) = (v.iter().min().unwrap(), v.iter().max().unwrap());
        prop_assert!(hi - lo <= 1);
    }
}
```

`proptest!` 매크로 안에서 `secs in 0u64..10_000_000_000`은 "이 범위에서 무작위로 고른 값"을, `s in "\\PC*"`는 "이 정규식에 맞는 무작위 문자열"(`\PC`는 제어 문자가 아닌 임의의 유니코드 문자)을 뜻합니다. 각 테스트는 기본적으로 256개의 무작위 입력으로 실행됩니다.

좋은 속성을 찾는 몇 가지 유형이 있습니다.

| 유형 | 예 |
|---|---|
| **왕복(round trip)** | `parse(format(x)) == x`, `decode(encode(x)) == x` |
| **불변량(invariant)** | 나눈 몫의 합은 원래 값, 정렬 결과의 길이는 입력과 같음 |
| **멱등성(idempotence)** | `dedup(dedup(x)) == dedup(x)`, `sort(sort(x)) == sort(x)` |
| **기준 구현과 비교(oracle)** | 빠른 구현의 결과 == 느리지만 명백히 맞는 구현의 결과 |
| **패닉하지 않음** | 어떤 입력에도 `parse`는 패닉하지 않는다(퍼징의 축소판) |

### 축소: 실패를 가장 작은 사례로

속성 기반 테스트의 진가는 실패했을 때 드러납니다. 시간을 빼먹는 버그가 있는 형식 함수로 왕복 테스트를 하면 다음과 같은 결과가 나옵니다.

```text
Test failed: assertion failed: `(left == right)`
  left: `0`,
 right: `3600` at tests/fail.rs:18.
minimal failing input: secs = 3600
```

처음 실패한 무작위 입력은 아마 `73419` 같은 큰 수였겠지만, proptest는 입력을 점점 줄여 가며 **여전히 실패하는 가장 작은 입력**을 찾았습니다. 3600초, 즉 정확히 1시간입니다. 이 숫자만 보고도 "시간 단위를 빼먹었다"는 원인을 짐작할 수 있습니다. 이 과정을 **축소(shrinking)** 라고 부릅니다.

proptest는 실패한 입력을 `proptest-regressions/` 디렉터리에 기록해 두고 다음 실행 때 먼저 검사합니다. 이 파일은 버전 관리에 커밋해 두면 같은 버그의 재발을 막는 회귀 테스트가 됩니다.

> **참고**: 속성 기반 테스트의 극단적인 형태가 **퍼징(fuzzing)** 입니다. `cargo-fuzz`는 코드 커버리지를 관찰하면서 새로운 실행 경로를 여는 입력을 찾아 돌연변이를 일으키며, 몇 시간에서 며칠 동안 실행해 파서와 디코더의 패닉이나 정의되지 않은 동작을 찾습니다. 외부 입력을 해석하는 코드라면 고려할 만합니다.

## 20.5 테스트하기 쉬운 설계

테스트하기 어려운 코드는 대개 **숨은 입력**을 가지고 있습니다. 현재 시각, 무작위 수, 파일 시스템, 네트워크, 환경 변수처럼 함수의 매개변수에 드러나지 않지만 결과에 영향을 주는 것들입니다. 이런 코드를 테스트하려면 실제로 시간이 흐르기를 기다리거나 파일을 만들어야 하고, 결과가 실행마다 달라집니다.

해결책은 14장에서 저장소를 트레이트로 추상화한 것과 같습니다. **숨은 입력을 트레이트로 만들어 주입합니다.** 연습 문제 4의 속도 제한기가 그 예입니다.

```rust,ignore
pub trait Clock {
    fn now(&self) -> Duration;
}

pub struct RateLimiter<C: Clock> { clock: C, /* ... */ }
```

실제 코드는 `SystemClock`을, 테스트는 `advance`로 시간을 직접 흘리는 `FakeClock`을 넣습니다. 그러면 "10초 창에서 세 번까지"라는 규칙을 실제로 10초를 기다리지 않고, 매번 같은 결과로 검사할 수 있습니다. 11장의 단형화 덕분에 실제 코드에는 간접 호출 비용도 없습니다.

이 기법을 흔히 **의존성 주입(dependency injection)** 이라고 부르지만, Rust에서는 특별한 프레임워크가 필요 없습니다. 제네릭 매개변수 하나면 됩니다. 테스트를 먼저 생각하며 설계하면 자연스럽게 6장부터 지켜 온 원칙들, 즉 입출력과 로직의 분리, 작은 트레이트, 순수한 함수로 이어집니다. 테스트하기 쉬운 설계는 대개 좋은 설계입니다.

> **참고**: 트레이트를 직접 만들기 번거로울 때는 `mockall` 크레이트가 트레이트에서 모의 객체(mock)를 자동으로 생성해 줍니다. 다만 모의 객체를 과하게 쓰면 테스트가 구현의 세부 사항(어떤 메서드가 몇 번 호출되는지)에 묶여, 리팩터링할 때마다 테스트를 고쳐야 하는 문제가 생깁니다. 가능하면 이 장의 `FakeClock`이나 14장의 `MemoryStorage`처럼 **실제로 동작하는 가벼운 구현(fake)** 을 쓰십시오.

## 20.6 rustdoc으로 문서 쓰기

### 문서 주석

Rust의 문서는 코드 안의 **문서 주석**에서 생성됩니다.

- `///`는 바로 다음 항목(함수, 타입, 필드 등)의 문서입니다.
- `//!`는 이 주석을 **포함하는** 항목, 보통 모듈이나 크레이트 전체의 문서입니다. `lib.rs` 맨 위의 `//!`가 크레이트 첫 페이지가 됩니다.

문서 주석은 마크다운으로 쓰며, `cargo doc --open`으로 HTML 문서를 만들어 브라우저로 볼 수 있습니다. crates.io에 배포한 크레이트의 문서는 docs.rs가 같은 방식으로 만들어 게시합니다(19장).

목록 20-1의 `parse_duration` 문서는 표준적인 구조를 따릅니다.

1. **한 줄 요약.** 첫 문단은 목록과 검색 결과에 표시되므로 짧게 씁니다.
2. **자세한 설명.** 동작, 입력 형식, 주의 사항.
3. **`# Examples`.** 가장 흔한 사용 예. 사실상 필수입니다.
4. **`# Errors`.** `Result`를 돌려주는 함수라면 어떤 경우에 어떤 오류가 나는지.
5. **`# Panics`.** 패닉할 수 있다면 그 조건(`split_evenly`).
6. **`# Safety`.** `unsafe` 함수라면 호출하는 쪽이 지켜야 할 조건(27장).

`[`Duration`]`, `[`ParseDurationError`]`처럼 대괄호와 백틱으로 감싼 이름은 **문서 내 링크**가 됩니다. rustdoc이 경로를 해석해 해당 항목의 문서로 연결해 주며, 이름이 틀리면 경고를 냅니다.

### 문서 테스트

문서 주석의 코드 블록은 **테스트로 컴파일되고 실행됩니다.** `cargo test`의 마지막 부분 "Doc-tests"가 그것입니다. 이것이 Rust 문서의 가장 큰 장점입니다. 예제가 오래되어 더 이상 동작하지 않으면 테스트가 실패하므로, 문서의 예제는 항상 실제로 동작합니다.

문서 테스트를 쓰는 요령은 다음과 같습니다.

- **각 코드 블록은 별도의 크레이트로 컴파일됩니다.** 통합 테스트처럼 크레이트 이름으로 가져와야 하고(`use ch20_testing::parse_duration;`), 공개 API만 쓸 수 있습니다.
- **`fn main`은 자동으로 감싸집니다.** 블록에 `main`이 없으면 rustdoc이 코드를 `fn main() { ... }`으로 감쌉니다.
- **`?`를 쓰려면** 블록 끝에 `Ok::<(), 오류타입>(())`을 둡니다. 크레이트 문서의 첫 예제가 그 형태입니다.
- **`#`으로 시작하는 줄은 숨겨집니다.** 컴파일과 실행에는 포함되지만 문서에는 보이지 않습니다. 반복되는 `use` 문이나 마지막의 `Ok(...)`처럼 독자에게 중요하지 않은 줄을 숨깁니다. 이 책의 원고에서도 몇 곳에 이 기능을 썼습니다.
- **코드 블록 속성**으로 동작을 바꿉니다.

| 속성 | 의미 | 쓰는 곳 |
|---|---|---|
| (없음) 또는 `rust` | 컴파일하고 실행. 패닉하면 실패 | 대부분의 예제 |
| `should_panic` | 패닉해야 성공 | `# Panics` 절의 예 |
| `compile_fail` | 컴파일에 실패해야 성공 | 잘못된 사용법을 보여 줄 때 |
| `no_run` | 컴파일만 하고 실행하지 않음 | 네트워크나 파일이 필요한 예 |
| `ignore` | 컴파일도 하지 않음 | 의사 코드. 가능하면 피함 |
| `text` | 코드가 아님 | 출력 예시 |

`compile_fail`은 이 책 전체에서 "흔한 실수" 예제를 검증하는 데 써 왔습니다. 각 장의 `mistakes.rs`는 사실 문서 주석의 `compile_fail` 블록 모음입니다.

> **참고**: 크레이트 맨 위에 `#![warn(missing_docs)]`를 두면 문서가 없는 공개 항목마다 경고가 나옵니다. 배포할 라이브러리라면 켜 두는 것이 좋습니다. `cargo doc --document-private-items`는 비공개 항목까지 문서로 만들어 팀 내부 문서로 쓸 수 있습니다.

## 20.7 벤치마크 맛보기

성능을 측정하는 코드를 **벤치마크(benchmark)** 라고 합니다. 정식 도구는 25장에서 다루고, 여기서는 측정의 기본 형태와 함정만 봅니다.

**예제 20-1** 벤치마크 맛보기 (`code/ch20-testing/examples/ex01_bench.rs`)

```rust,ignore
//! 예제 20-1: 벤치마크 맛보기 - 측정의 기본 형태.
//! 실행: cargo run --release -p ch20-testing --example ex01_bench
//! (정확한 측정은 25장의 criterion을 쓴다.)

use ch20_testing::{format_duration, parse_duration};
use std::hint::black_box;
use std::time::{Duration, Instant};

fn measure<F: FnMut()>(name: &str, iterations: u32, mut f: F) {
    // Warm up, so that the first iterations do not distort the result.
    for _ in 0..iterations / 10 {
        f();
    }
    let start = Instant::now();
    for _ in 0..iterations {
        f();
    }
    let per_iter = start.elapsed() / iterations;
    println!("{name:<8} {per_iter:>10.2?} per call");
}

fn main() {
    let n = 1_000_000;
    // black_box stops the optimizer from removing work whose result is unused.
    measure("parse", n, || {
        black_box(parse_duration(black_box("1d2h3m4s")).unwrap());
    });
    measure("format", n, || {
        black_box(format_duration(black_box(Duration::from_secs(93_784))));
    });
}
```

```text
$ cargo run --release -p ch20-testing --example ex01_bench
parse       50.00ns per call
format     224.00ns per call
```

(측정값은 컴퓨터와 실행할 때마다 다릅니다.)

측정의 세 가지 기본은 다음과 같습니다.

1. **`--release`로 빌드합니다.** 1장에서 말했듯이 디버그 빌드는 열 배 이상 느릴 수 있어, 그 측정값은 아무 의미가 없습니다.
2. **`std::hint::black_box`로 최적화를 막습니다.** 결과를 쓰지 않는 계산은 컴파일러가 통째로 지울 수 있습니다. 입력이 상수라면 컴파일 시간에 미리 계산해 버릴 수도 있습니다. `black_box`는 컴파일러에게 "이 값은 알 수 없는 곳에서 쓰인다/온다"고 알려 이런 최적화를 막습니다. 2장의 오버플로 테스트에서 쓴 것과 같은 도구입니다.
3. **여러 번 반복하고, 먼저 예열합니다.** 한 번의 실행은 너무 짧아 시계의 정밀도보다 작고, 처음 몇 번은 캐시가 비어 있어 느립니다.

이 정도로 충분하지 않은 이유도 분명합니다. 실행마다 결과가 흔들리는데, 그 흔들림이 얼마나 큰지(분산), 두 측정의 차이가 우연인지 아닌지(통계적 유의성)를 알 수 없습니다. 25장에서 다룰 `criterion`은 이런 통계 처리와 이전 실행과의 비교를 자동으로 해 줍니다. 그래도 "이 함수가 대략 몇 나노초 걸리는가"를 빠르게 확인하는 데는 이 예제 정도로도 유용합니다. 결과를 보면 형식화가 해석보다 네 배쯤 느린데, `format!`으로 부분 문자열을 여러 번 할당하기 때문으로 짐작할 수 있습니다. 10장의 `write!`로 바꾸면 얼마나 빨라지는지 직접 측정해 보십시오.

## 20.8 흔한 실수와 컴파일러 메시지 읽기

컴파일 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch20-testing/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 통합 테스트에서 비공개 함수 사용 (E0603)

```rust,ignore
// tests/units.rs
#[test]
fn units() {
    assert_eq!(ch20_testing::unit_seconds('h'), Some(3600));
}
```

```text
error[E0603]: function `unit_seconds` is private
  --> tests/units.rs:3:30
   |
 3 |     assert_eq!(ch20_testing::unit_seconds('h'), Some(3600));
   |                              ^^^^^^^^^^^^ private function
   |
note: the function `unit_seconds` is defined here
  --> src/lib.rs:59:1
   |
59 | fn unit_seconds(unit: char) -> Option<u64> {
   | ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
```

통합 테스트는 외부 크레이트이므로 비공개 항목에 접근할 수 없습니다. 비공개 함수는 같은 파일의 단위 테스트에서 검사하십시오. 테스트하려고 함수를 `pub`으로 바꾸는 것은 19장의 원칙에 어긋납니다. 공개 API는 테스트를 위해서가 아니라 사용자를 위해 정해야 합니다.

### 실수 2: 테스트 모듈에서 부모의 항목을 가져오지 않음 (E0425)

```rust,ignore
fn double(x: i32) -> i32 { x * 2 }

#[cfg(test)]
mod tests {
    #[test]
    fn doubles() {
        assert_eq!(double(2), 4);
    }
}
```

```text
error[E0425]: cannot find function `double` in this scope
 --> src/lib.rs:7:20
  |
7 |         assert_eq!(double(2), 4);
  |                    ^^^^^^ not found in this scope
  |
help: consider importing this function
  |
5 +     use crate::double;
  |
```

`tests`는 별개의 모듈이므로 부모의 이름이 자동으로 보이지 않습니다. 19장에서 배운 대로 자식은 부모의 비공개 항목에 **접근할 권한**은 있지만, 이름을 쓰려면 경로로 가져와야 합니다. `use super::*;`를 추가하십시오. (실제 출력에는 엉뚱한 `help`가 하나 더 나오는데, 이처럼 컴파일러의 제안이 항상 적절하지는 않습니다.) 이 오류는 `cargo build`에서는 나지 않고 `cargo test`에서만 납니다. `#[cfg(test)]` 모듈은 테스트 빌드에서만 컴파일되기 때문입니다.

### 실수 3: 테스트의 오류 타입이 Debug가 아님 (E0277)

```rust,ignore
struct MyError;

#[test]
fn returns_result() -> Result<(), MyError> {
    Ok(())
}
```

```text
error[E0277]: `MyError` doesn't implement `Debug`
 --> src/lib.rs:4:24
  |
3 | #[test]
  | ------- in this attribute macro expansion
4 | fn returns_result() -> Result<(), MyError> {
  |                        ^^^^^^^^^^^^^^^^^^^ the trait `Debug` is not implemented for `MyError`
  |
help: consider annotating `MyError` with `#[derive(Debug)]`
```

테스트가 `Err`를 돌려주면 실행기가 그 오류를 `Debug`로 출력해야 하기 때문입니다. 9장의 `main`이 `Result`를 돌려줄 때와 같은 요구입니다. `Box<dyn std::error::Error>`나 `anyhow::Result<()>`를 테스트의 반환 타입으로 쓰면 어떤 오류든 `?`로 전파할 수 있어 편리합니다.

### 실수 4(논리 오류): expected 없는 should_panic

```rust,ignore
#[test]
#[should_panic]
fn split_into_zero_parts_panics() {
    let parts = vec![1, 2];
    let _ = parts[5];                  // panics here, for the wrong reason
    ch20_testing::split_evenly(1, 0);  // never reached
}
```

이 테스트는 통과합니다. 하지만 검사하려던 `split_evenly`의 패닉이 아니라 엉뚱한 인덱스 오류로 패닉했습니다. `split_evenly`가 나중에 고장 나 패닉하지 않게 되어도 이 테스트는 계속 통과할 것입니다. `#[should_panic(expected = "parts must be at least 1")]`처럼 **기대하는 메시지를 지정**하면 다른 이유의 패닉은 실패로 처리됩니다.

### 실수 5(논리 오류): 병렬 테스트가 같은 자원을 공유

```rust,ignore
#[test]
fn writes_report() {
    std::fs::write("/tmp/report.txt", "a").unwrap();
    assert_eq!(std::fs::read_to_string("/tmp/report.txt").unwrap(), "a");
}

#[test]
fn writes_other_report() {
    std::fs::write("/tmp/report.txt", "b").unwrap();
    assert_eq!(std::fs::read_to_string("/tmp/report.txt").unwrap(), "b");
}
```

각 테스트는 혼자 실행하면 통과하지만, 함께 병렬로 실행하면 가끔 실패합니다. 한 테스트가 쓴 직후 다른 테스트가 같은 파일을 덮어쓸 수 있기 때문입니다. 18장에서 본 경쟁 조건이 테스트에서 나타난 것입니다. 20.3절의 `TempDir`처럼 테스트마다 고유한 자원을 쓰십시오. `--test-threads=1`로 문제를 숨기는 것은 마지막 수단입니다. 같은 문제가 환경 변수(`std::env::set_var`는 2024 에디션부터 `unsafe`입니다), 전역 상태, 외부 서비스에서도 일어납니다.

## 20.9 설계 관점: 무엇을 테스트할 것인가

**공개된 동작을 테스트하라.** 테스트가 구현의 세부 사항(비공개 필드의 값, 내부 함수 호출 순서)에 의존하면, 동작은 그대로인데 구현을 바꿀 때마다 테스트가 깨집니다. 단위 테스트에서 비공개 함수를 검사하는 것은 그 함수가 까다로운 로직을 담고 있을 때만 하고, 대부분의 테스트는 공개 API를 통해 동작을 검사하십시오.

**경계를 테스트하라.** 버그는 대개 경계에 있습니다. 빈 입력, 하나짜리 입력, 최댓값과 최솟값, 0, 음수, 오버플로 직전, 유니코드, 공백. 이 책의 연습 문제 정답 테스트들이 이런 경우를 반복해서 다룬 이유입니다. 연습 문제 1에서 이 목록을 실제로 적용합니다.

**테스트 이름은 명세다.** `test1`, `test_median` 대신 `median_of_even_count_is_the_mean_of_the_middle_two`처럼 **무엇이 성립해야 하는지**를 이름으로 쓰십시오. 테스트 목록이 그대로 동작 명세가 되고, 실패했을 때 무엇이 깨졌는지 이름만 보고 알 수 있습니다.

**예제 테스트와 속성 테스트를 함께.** 예제 테스트는 읽기 쉽고 특정 버그의 회귀를 막는 데 좋으며, 속성 테스트는 생각하지 못한 경우를 찾는 데 좋습니다. 핵심 로직에는 둘 다 쓰십시오.

**컴파일러가 이미 검사하는 것은 테스트하지 마라.** "이 함수에 문자열을 넘기면 오류가 난다" 같은 것은 타입 시스템이 막아 줍니다. 2부에서 배운 대로 불변 조건을 타입에 새기면(뉴타입, 열거형 상태, 비공개 필드), 그만큼 테스트할 것이 줄어듭니다. **타입은 모든 입력에 대한 증명이고, 테스트는 일부 입력에 대한 검사**입니다. 둘은 서로를 보완합니다.

## 요약

- 단위 테스트는 같은 파일의 `#[cfg(test)] mod tests`에 두며 비공개 항목도 검사할 수 있다. 통합 테스트는 `tests/*.rs`에 두며 공개 API만 쓴다. 문서 테스트는 문서 주석의 코드 블록이다.
- 테스트는 패닉하면 실패한다. `assert!`, `assert_eq!`, `assert_ne!`에 메시지를 덧붙일 수 있다. `should_panic(expected = ...)`, `Result`를 돌려주는 테스트, `#[ignore]`를 쓸 수 있다.
- `cargo test 이름`으로 거르고, `--lib`, `--test`, `--doc`으로 종류를 고르며, `-- --ignored`, `--nocapture`, `--test-threads`로 실행기를 조절한다. 테스트는 병렬로 실행되고 성공한 테스트의 출력은 숨겨진다.
- 표 기반 테스트, `tests/common/mod.rs`의 공용 도우미, `Drop`으로 정리하는 픽스처로 테스트를 구성한다. 병렬 실행을 고려해 테스트마다 고유한 자원을 쓴다.
- 속성 기반 테스트(`proptest`)는 무작위 입력으로 왕복, 불변량, 멱등성 같은 성질을 검사하고, 실패하면 가장 작은 실패 사례로 축소한다. 테스트 전용 크레이트는 `[dev-dependencies]`에 둔다.
- 시간, 파일, 무작위 수 같은 숨은 입력은 트레이트로 만들어 주입하면 결정적으로 테스트할 수 있다.
- `///`와 `//!` 문서 주석은 마크다운이며 `cargo doc`으로 HTML이 된다. `# Examples`, `# Errors`, `# Panics` 절을 쓰고, 문서의 코드 블록은 테스트로 실행된다. `#` 줄은 숨겨지며, `should_panic`, `compile_fail`, `no_run` 속성이 있다.
- 벤치마크는 릴리스 빌드에서 `black_box`로 최적화를 막고 반복과 예열을 거쳐 측정한다. 통계적인 측정은 25장의 도구를 쓴다.

## 퀴즈

**문제 1.** 다음 중 `tests/api.rs`(통합 테스트)에서 할 수 **없는** 것은 무엇일까요?

1. 크레이트의 공개 함수 호출
2. 크레이트의 `pub(crate)` 함수 호출
3. `tests/common/mod.rs`의 도우미 사용
4. `#[should_panic]` 테스트 작성

<details>
<summary>정답 보기</summary>

**2번**입니다. 통합 테스트는 별도의 크레이트이므로 `pub(crate)` 항목은 비공개와 같습니다.

</details>

**문제 2.** `cargo test parse`는 어떤 테스트를 실행할까요?

1. `parse.rs` 파일의 테스트만
2. 이름에 `parse`가 들어간 모든 테스트
3. `#[test(parse)]`가 붙은 테스트
4. `parse` 모듈의 테스트만

<details>
<summary>정답 보기</summary>

**2번**입니다. 인수는 테스트 이름(모듈 경로 포함)에 대한 부분 문자열 필터입니다. `tests::parses_mixed_units`처럼 모듈 경로나 함수 이름에 `parse`가 들어간 테스트가 모두 실행됩니다. 특정 통합 테스트 파일만 실행하려면 `--test parse`를 씁니다.

</details>

**문제 3.** 다음 문서 테스트는 통과할까요?

````rust,ignore
/// ```
/// let v = ch20_testing::split_evenly(7, 2);
/// assert_eq!(v, vec![4, 3]);
/// ```
````

<details>
<summary>정답 보기</summary>

**통과합니다.** 7을 둘로 나누면 몫 3, 나머지 1이므로 앞쪽 하나가 1 더 큰 `[4, 3]`입니다. 이 예제는 `main`이 없으므로 rustdoc이 `fn main`으로 감쌉니다.

</details>

**문제 4.** 다음 중 속성 기반 테스트로 검사하기에 가장 적합한 성질은 무엇일까요?

1. `parse_duration("1h")`는 3600초다.
2. 어떤 `Duration` `d`에 대해서도 `parse_duration(&format_duration(d)) == Ok(d)`다(1초 단위일 때).
3. `format_duration`의 문서에 예제가 있다.
4. `ParseDurationError`는 `Debug`를 구현한다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 모든 입력에 대해 성립해야 하는 왕복 성질입니다. 1번은 개별 사례이므로 예제 테스트가 맞고, 3번은 테스트가 아니라 문서의 문제이며, 4번은 컴파일러가 검사합니다(`Debug`가 없으면 `assert_eq!`가 컴파일되지 않음).

</details>

**문제 5.** 현재 시각에 따라 동작이 달라지는 함수를 테스트하기 쉽게 만드는 가장 좋은 방법은 무엇일까요?

1. 테스트에서 `thread::sleep`으로 실제로 시간을 기다린다.
2. 시간을 돌려주는 트레이트를 만들어 매개변수나 필드로 주입하고, 테스트에서는 가짜 구현을 쓴다.
3. 테스트를 `#[ignore]`로 표시한다.
4. 시스템 시계를 테스트 전에 바꾼다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 숨은 입력을 명시적인 입력으로 바꾸면 테스트가 빠르고 결정적이 됩니다(20.5절, 연습 문제 4).

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch20-testing/src/solutions.rs`에 있습니다.

### 연습 문제 1: 경계 상황 테스트하기

중앙값을 구하는 `median(values: &[f64]) -> Option<f64>`의 단위 테스트를 작성하십시오. 20.9절의 경계 목록을 참고해, 테스트 이름이 명세처럼 읽히도록 짓고, 적어도 다섯 가지 경우를 다루십시오. 테스트를 작성하다가 함수의 동작이 정해지지 않은 경우를 발견하면, 동작을 정하고 함수를 고치십시오.

<details>
<summary>정답 보기</summary>

정답 파일의 테스트 이름만 나열해도 `median`의 명세가 됩니다.

```text
median_of_empty_is_none
median_of_one_value
median_of_even_count_is_the_mean_of_the_middle_two
median_does_not_reorder_the_input
median_with_nan_is_none
median_with_negative_and_infinite_values
```

이 테스트들을 쓰는 과정에서 **NaN의 처리**라는 정해지지 않은 동작이 드러납니다. NaN이 섞인 데이터의 중앙값은 무엇이어야 할까요? 정렬 순서에 따라 결과가 달라질 수 있으므로, 정답에서는 NaN이 하나라도 있으면 `None`을 돌려주도록 정하고 함수를 고쳤습니다. 이처럼 **테스트를 쓰는 일은 명세를 쓰는 일**이며, 경계 상황을 따져 보는 과정에서 설계의 빈틈이 드러납니다. 정렬에 `total_cmp`를 쓴 것은 2장에서 본 대로 `f64`가 `Ord`를 구현하지 않기 때문입니다.

`median_does_not_reorder_the_input`은 함수가 입력을 몰래 바꾸지 않는다는 약속을 검사합니다. 매개변수가 `&[f64]`이므로 컴파일러가 이미 보장하는 성질이지만, 테스트로 의도를 문서화해 두면 나중에 누군가 `&mut [f64]`로 바꾸려 할 때 다시 생각하게 됩니다.

</details>

### 연습 문제 2: 실행되는 문서

전체에서 부분이 차지하는 백분율을 돌려주는 `percent(part: u64, whole: u64) -> Option<f64>`에 문서를 쓰십시오. 한 줄 요약, 자세한 설명, `# Examples` 절을 포함하고, 전체가 0인 경우를 보여 주는 두 번째 예제를 추가하되, 반복되는 `use` 문은 숨기십시오. `cargo test --doc`으로 예제가 실행되는지, `cargo doc --open`으로 문서가 어떻게 보이는지 확인하십시오.

<details>
<summary>정답 보기</summary>

````rust,ignore
/// 전체에서 부분이 차지하는 백분율.
///
/// 결과는 0.0 이상이며, `part`가 `whole`보다 크면 100.0을 넘을 수 있다.
///
/// # Examples
///
/// ```
/// use ch20_testing::solutions::percent;
///
/// assert_eq!(percent(1, 4), Some(25.0));
/// assert_eq!(percent(3, 2), Some(150.0));
/// ```
///
/// 전체가 0이면 백분율이 정의되지 않으므로 `None`을 돌려준다.
///
/// ```
/// # use ch20_testing::solutions::percent;
/// assert_eq!(percent(5, 0), None);
/// ```
pub fn percent(part: u64, whole: u64) -> Option<f64> {
    (whole != 0).then(|| part as f64 * 100.0 / whole as f64)
}
````

두 번째 예제의 `# use ...` 줄은 컴파일되지만 문서에는 보이지 않습니다. 독자는 핵심인 `percent(5, 0) == None`만 보게 됩니다. "100을 넘을 수 있다"는 설명처럼, 사용자가 놀랄 수 있는 동작은 문서에 명시하고 예제로 보여 주십시오. 그 예제는 테스트로도 실행되므로, 나중에 누군가 결과를 100으로 제한하도록 바꾸면 문서 테스트가 실패해 문서도 함께 고치게 됩니다.

</details>

### 연습 문제 3: 속성으로 검증하기

10장 연습 문제 2의 `dedup_keep_order`를 제네릭으로 일반화하고, 다음 세 속성을 `proptest`로 검사하십시오.

1. 결과에는 중복이 없다.
2. 결과는 입력의 서로 다른 값들을 처음 나온 순서대로 모두 담는다.
3. 두 번 적용해도 한 번 적용한 것과 같다(멱등성).

<details>
<summary>정답 보기</summary>

```rust,ignore
proptest! {
    #[test]
    fn dedup_has_no_duplicates(v in proptest::collection::vec(0u8..20, 0..50)) {
        let out = dedup_keep_order(&v);
        let set: HashSet<_> = out.iter().collect();
        prop_assert_eq!(set.len(), out.len());
    }

    #[test]
    fn dedup_keeps_every_distinct_value_in_first_seen_order(v in proptest::collection::vec(0u8..20, 0..50)) {
        let out = dedup_keep_order(&v);
        let mut expected = Vec::new();
        for x in &v {
            if !expected.contains(x) {
                expected.push(*x);
            }
        }
        prop_assert_eq!(out, expected);
    }

    #[test]
    fn dedup_is_idempotent(v in proptest::collection::vec(any::<i16>(), 0..50)) {
        let once = dedup_keep_order(&v);
        prop_assert_eq!(dedup_keep_order(&once), once.clone());
    }
}
```

두 번째 속성은 20.4절의 **기준 구현과 비교** 유형입니다. O(n²)이지만 명백히 맞는 구현(`expected`)을 기준으로 삼아 빠른 구현의 결과와 비교합니다. 첫 번째와 세 번째 속성은 이 기준 없이도 성립해야 하는 더 약한 성질이지만, 기준 구현 자체에 버그가 있을 가능성에 대비한 안전망이 됩니다.

입력 범위를 `0u8..20`으로 좁힌 것은 의도적입니다. `any::<u8>()`처럼 넓은 범위에서 길이 50 이하의 벡터를 만들면 중복이 거의 생기지 않아, 중복 제거 로직이 제대로 검사되지 않습니다. **무작위 입력이 흥미로운 경우를 충분히 만들어 내는지** 생각하는 것이 좋은 속성 테스트의 요령입니다.

</details>

### 연습 문제 4 (도전): 시간을 주입받는 속도 제한기

고정된 시간 창 안에서 최대 `limit`번만 요청을 허용하는 `RateLimiter`를 만드십시오. 창이 지나면 카운트를 새로 시작합니다. 실제 시간을 기다리지 않고 다음을 테스트할 수 있어야 합니다.

- 10초 창에서 세 번까지 허용하고, 네 번째는 거부한다.
- 9초가 지나도 여전히 거부한다.
- 10초가 지나면 다시 허용한다.

<details>
<summary>정답 보기</summary>

20.5절에서 설명한 구조입니다. 시각의 출처를 `Clock` 트레이트로 만들고, `RateLimiter<C: Clock>`이 그것을 소유합니다.

```rust,ignore
pub trait Clock {
    fn now(&self) -> Duration;
}

#[derive(Default)]
pub struct FakeClock {
    now: std::cell::Cell<Duration>,
}

impl FakeClock {
    pub fn advance(&self, by: Duration) {
        self.now.set(self.now.get() + by);
    }
}

impl Clock for FakeClock {
    fn now(&self) -> Duration {
        self.now.get()
    }
}
```

`FakeClock`이 `Cell`을 쓰는 것에 주목하십시오. 테스트는 `RateLimiter`가 소유한 시계를 `rl.clock().advance(...)`처럼 **공유 참조로** 조작해야 하므로, 17장의 내부 가변성이 필요합니다. `Clock::now`가 `&self`를 받으므로 실제 시계와 가짜 시계 모두 같은 트레이트를 구현할 수 있습니다.

정답 파일의 테스트는 "10초 창에서 세 번"이라는 규칙을 실행 시간 0초로, 매번 같은 결과로 검사합니다. 실제 시간을 썼다면 테스트에 10초 이상 걸리고, 컴퓨터가 바쁠 때 경계 근처에서 가끔 실패했을 것입니다. `SystemClock` 버전도 하나의 테스트로 컴파일과 기본 동작을 확인해, 트레이트 설계가 실제 구현에도 맞는지 검증합니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 11장 "Writing Automated Tests", 14.2절 "Publishing a Crate to Crates.io"(문서 주석)
- 『The rustdoc Book』: 문서 주석, 문서 테스트 속성, 문서 내 링크의 공식 설명
- 『The Rust Programming Language』 부록의 "Useful Development Tools"와 `proptest` 책(proptest-rs.github.io)
- `cargo-nextest`: 더 빠르고 출력이 읽기 쉬운 대체 테스트 실행기. 큰 프로젝트에서 널리 쓰입니다.

다음 장은 3부의 마지막 장인 프로젝트입니다. 클로저, 스마트 포인터, 스레드, 채널, 모듈, 테스트를 모두 동원해 멀티스레드 웹 서버를 만듭니다.
