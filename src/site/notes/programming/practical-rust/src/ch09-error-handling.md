---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch09-error-handling/","dg-note-properties":{}}
---


# 9장 에러 처리: Result, Option, ? 연산자

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 복구할 수 없는 오류(패닉)와 복구할 수 있는 오류(`Result`)를 구분하고, 각각을 언제 써야 하는지 판단할 수 있다.
> - 패닉이 일어날 때 언와인딩이 어떻게 진행되는지 설명할 수 있다.
> - `Result`를 `match`와 메서드로 다루고, `?` 연산자로 오류를 전파할 수 있다.
> - `?`가 `From` 트레이트로 오류를 변환하는 원리를 설명하고 이용할 수 있다.
> - 열거형으로 오류 타입을 설계하고, `Display`, `Error`, `source`를 구현할 수 있다.
> - 라이브러리와 애플리케이션에 맞는 오류 전략을 고르고, `thiserror`와 `anyhow`를 쓸 수 있다.

프로그램은 실패합니다. 파일이 없고, 네트워크가 끊기고, 사용자가 숫자 자리에 글자를 입력합니다. 언어마다 실패를 다루는 방식이 다릅니다. C는 반환값으로 오류 코드를 돌려주지만 확인하지 않아도 컴파일러가 아무 말도 하지 않습니다. Java, Python, C++은 예외(exception)를 던지는데, 함수 시그니처만 보고는 어떤 예외가 날 수 있는지 알기 어렵고, 예외가 어디서 잡힐지는 호출 스택 전체를 봐야 알 수 있습니다. Go는 `(값, error)` 쌍을 돌려주지만, 오류를 확인하지 않고 값을 쓰는 것을 막지는 못합니다.

Rust는 오류를 두 종류로 나눕니다. **복구할 수 없는 오류**는 버그를 뜻하며 **패닉(panic)** 으로 프로그램을 멈춥니다. **복구할 수 있는 오류**는 예상 가능한 실패이며 **`Result` 타입의 값**으로 돌려줍니다. 예외는 없습니다. 8장에서 `Option`이 "값이 없을 수 있음"을 타입에 드러냈듯이, `Result`는 "실패할 수 있음"을 타입에 드러내고 처리를 강제합니다.

## 9.1 복구할 수 있는 오류와 없는 오류

어떤 오류를 패닉으로, 어떤 오류를 `Result`로 다뤄야 할까요? 기준은 **"이 실패가 프로그램의 버그인가, 아니면 정상적인 상황에서 일어날 수 있는 일인가?"** 입니다.

| | 패닉 | `Result` |
|---|---|---|
| 의미 | 버그. 프로그램이 일어날 수 없다고 가정한 상황 | 예상 가능한 실패 |
| 예 | 배열 범위 밖 접근, 불변 조건 위반, `unwrap`한 `None` | 파일 없음, 잘못된 입력, 네트워크 오류 |
| 누가 처리하나 | 아무도 처리하지 않음. 프로그램(또는 스레드)이 멈춤 | 호출한 쪽이 판단 |
| 시그니처 | 드러나지 않음 | 반환 타입에 드러남 |

몇 가지 구체적인 지침은 다음과 같습니다.

- **외부에서 들어온 데이터의 문제는 `Result`.** 사용자 입력, 파일 내용, 네트워크 응답은 언제든 잘못될 수 있으며, 그것은 프로그램의 버그가 아닙니다. 6장 프로젝트가 잘못된 번호에 패닉하지 않고 메시지를 보여 준 것처럼 처리해야 합니다.
- **함수의 계약을 호출하는 쪽이 어긴 경우는 패닉이 정당할 수 있다.** 예를 들어 `Vec::remove(i)`는 `i`가 범위 밖이면 패닉합니다. 범위를 확인하는 것은 호출하는 쪽의 책임이며, 그 약속을 어긴 것은 호출하는 코드의 버그이기 때문입니다. 이런 함수는 문서에 "# Panics" 절로 패닉 조건을 명시합니다.
- **계속 진행하면 더 나쁜 일이 생길 때는 패닉.** 내부 불변 조건이 깨진 것을 발견했다면, 잘못된 데이터로 계속 진행하는 것보다 즉시 멈추는 것이 안전합니다.
- **예제, 프로토타입, 테스트에서는 `unwrap`과 `expect`도 괜찮다.** 다만 실제 코드로 옮길 때 하나씩 검토해야 합니다.

## 9.2 panic!과 언와인딩

**예제 9-1** 패닉과 언와인딩 (`code/ch09-error-handling/examples/ex01_panic.rs`)

```rust
//! 예제 9-1: 패닉과 언와인딩.
//! 실행: cargo run -p ch09-error-handling --example ex01_panic

struct Guard(&'static str);

impl Drop for Guard {
    fn drop(&mut self) {
        println!("  cleanup: {}", self.0);
    }
}

fn risky(divisor: i32) -> i32 {
    let _g = Guard("inside risky");
    if divisor == 0 {
        panic!("divisor must not be zero");
    }
    100 / divisor
}

fn main() {
    println!("1) normal call: {}", risky(4));

    // catch_unwind is for special cases (FFI boundaries, thread pools), not for
    // ordinary error handling. It is used here only to observe unwinding.
    println!("2) panicking call:");
    let result = std::panic::catch_unwind(|| risky(0));
    println!("  caught a panic: {}", result.is_err());

    println!("3) common sources of panics:");
    let v = vec![1, 2, 3];
    let i = std::hint::black_box(10);
    let r = std::panic::catch_unwind(|| v[i]);
    println!("  index out of bounds caught: {}", r.is_err());
    let r = std::panic::catch_unwind(|| None::<i32>.expect("value should be present"));
    println!("  expect on None caught: {}", r.is_err());
}
```

```text
  cleanup: inside risky
1) normal call: 25
2) panicking call:

thread 'main' (4609) panicked at ch09-error-handling/examples/ex01_panic.rs:15:9:
divisor must not be zero
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
  cleanup: inside risky
  caught a panic: true
3) common sources of panics:

thread 'main' (4609) panicked at ch09-error-handling/examples/ex01_panic.rs:32:42:
index out of bounds: the len is 3 but the index is 10
  index out of bounds caught: true

thread 'main' (4609) panicked at ch09-error-handling/examples/ex01_panic.rs:34:53:
value should be present
  expect on None caught: true
```

(패닉 메시지는 표준 오류로, 나머지는 표준 출력으로 나가므로 실행 환경에 따라 줄의 순서가 조금 다르게 보일 수 있습니다. 스레드 이름 옆의 번호도 실행마다 다릅니다.)

`panic!` 매크로는 메시지를 출력하고 **언와인딩(unwinding)** 을 시작합니다. 언와인딩은 호출 스택을 거꾸로 거슬러 올라가며 각 함수의 지역 변수를 해제하는 과정입니다. 예제에서 패닉이 일어났는데도 `cleanup: inside risky`가 출력된 것이 그 증거입니다. 4장의 `Drop`과 RAII가 패닉 상황에서도 자원을 정리해 줍니다. 파일은 닫히고, 잠금은 풀리고, 메모리는 해제됩니다.

언와인딩이 스레드의 맨 위까지 올라가면 그 스레드가 끝납니다. 메인 스레드라면 프로그램 전체가 종료 코드 101로 끝납니다. `RUST_BACKTRACE=1` 환경 변수를 설정하면 패닉이 일어난 지점까지의 호출 스택이 출력되어 디버깅에 도움이 됩니다.

예제에서 쓴 `std::panic::catch_unwind`는 언와인딩을 중간에 잡는 함수입니다. **일반적인 오류 처리에 써서는 안 됩니다.** 패닉은 버그를 뜻하므로, 잡아서 계속 진행하는 것은 버그를 숨기는 일입니다. `catch_unwind`는 스레드 풀이 작업 하나의 패닉 때문에 전체가 죽지 않게 하거나, 30장에서 다룰 FFI 경계에서 패닉이 C 코드로 넘어가지 않게 하는 등의 특수한 경우에만 씁니다. 이 예제에서는 언와인딩을 관찰하기 위해서만 썼습니다.

> **참고**: `Cargo.toml`의 `[profile.release]`에 `panic = "abort"`를 설정하면 언와인딩 없이 즉시 프로세스를 종료합니다. 실행 파일이 작아지고 약간 빨라지지만, `Drop`이 실행되지 않고 `catch_unwind`도 동작하지 않습니다. 임베디드 환경이나 크기가 중요한 바이너리에서 씁니다.

## 9.3 Result와 ? 연산자

### Result

`Result`는 표준 라이브러리에 정의된 열거형입니다.

```rust,ignore
enum Result<T, E> {
    Ok(T),   // success, carrying a value of type T
    Err(E),  // failure, carrying an error of type E
}
```

`Option<T>`가 "값 또는 없음"이었다면 `Result<T, E>`는 "값 또는 **실패의 이유**"입니다. 실패한 이유를 담을 수 있다는 점이 다릅니다.

**예제 9-2** Result로 실패를 값으로 다루기 (`code/ch09-error-handling/examples/ex02_result.rs`)

```rust
//! 예제 9-2: Result로 실패를 값으로 다루기.
//! 실행: cargo run -p ch09-error-handling --example ex02_result

use std::fs;
use std::io::ErrorKind;

fn main() {
    let dir = std::env::temp_dir().join("practical-rust-ch09");
    fs::create_dir_all(&dir).expect("temp dir");
    let path = dir.join("greeting.txt");
    let _ = fs::remove_file(&path); // start from a clean state; ignore "not found"

    // match on Result: handle success and each kind of failure.
    for attempt in 1..=2 {
        match fs::read_to_string(&path) {
            Ok(text) => println!("attempt {attempt}: read {:?}", text.trim()),
            Err(e) if e.kind() == ErrorKind::NotFound => {
                println!("attempt {attempt}: not found, creating it");
                fs::write(&path, "hello from chapter 9\n").expect("write");
            }
            Err(e) => println!("attempt {attempt}: other error: {e}"),
        }
    }

    // Parsing returns Result as well.
    for s in ["42", "-7", "4x2", ""] {
        match s.parse::<i32>() {
            Ok(n) => println!("{s:?} -> Ok({n})"),
            Err(e) => println!("{s:?} -> Err({e})"),
        }
    }

    // Combinators work like the Option ones.
    let doubled: Result<i32, _> = "21".parse::<i32>().map(|n| n * 2);
    let fallback = "oops".parse::<i32>().unwrap_or(0);
    println!("doubled = {doubled:?}, fallback = {fallback}");
}
```

```text
attempt 1: not found, creating it
attempt 2: read "hello from chapter 9"
"42" -> Ok(42)
"-7" -> Ok(-7)
"4x2" -> Err(invalid digit found in string)
"" -> Err(cannot parse integer from empty string)
doubled = Ok(42), fallback = 0
```

`fs::read_to_string`은 `Result<String, io::Error>`를 돌려줍니다. 시그니처만 보고도 이 함수가 실패할 수 있고, 실패하면 `io::Error`를 준다는 것을 알 수 있습니다. 8장의 `match`와 가드로 성공, 특정 종류의 실패(`NotFound`), 나머지 실패를 각각 다르게 처리했습니다.

`Result`의 메서드는 `Option`과 거의 같습니다. `map`, `and_then`, `unwrap_or`, `unwrap_or_else`, `is_ok`, `is_err`, `ok()`(→ `Option`), `expect`, `unwrap` 등이 있고, 오류 쪽을 변환하는 `map_err`가 더 있습니다.

`Result`에는 `#[must_use]` 속성이 붙어 있어서, 돌려받은 `Result`를 쓰지 않고 버리면 컴파일러가 경고합니다(9.8절 실수 4). C에서 반환된 오류 코드를 무시하던 실수를 막는 장치입니다. 정말로 결과를 무시하려면 `let _ = save();`처럼 의도를 명시합니다.

### ? 연산자

함수 안에서 실패할 수 있는 작업을 여러 번 한다면, 각 결과를 `match`로 처리하는 것은 번거롭습니다. 대부분의 경우 원하는 처리는 "실패하면 그 오류를 호출한 쪽에 그대로 돌려주는 것", 즉 **오류 전파(propagation)** 입니다. `?` 연산자가 바로 이 일을 합니다.

**예제 9-3** ? 연산자로 오류 전파하기 (`code/ch09-error-handling/examples/ex03_question_mark.rs`)

```rust
//! 예제 9-3: ? 연산자로 오류 전파하기.
//! 실행: cargo run -p ch09-error-handling --example ex03_question_mark

use std::error::Error;
use std::fs;
use std::io;
use std::path::Path;

/// Reads a file that contains one integer per line and returns their sum.
fn sum_file(path: &Path) -> Result<i64, Box<dyn Error>> {
    let text = fs::read_to_string(path)?; // io::Error -> Box<dyn Error>
    let mut total = 0;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        total += line.parse::<i64>()?; // ParseIntError -> Box<dyn Error>
    }
    Ok(total)
}

/// The same reading step written without `?`, to show what it expands to.
fn read_verbose(path: &Path) -> Result<String, io::Error> {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) => return Err(From::from(e)),
    };
    Ok(text)
}

fn main() -> Result<(), Box<dyn Error>> {
    let dir = std::env::temp_dir().join("practical-rust-ch09");
    fs::create_dir_all(&dir)?;

    let good = dir.join("numbers.txt");
    fs::write(&good, "10\n20\n\n12\n")?;
    let bad = dir.join("bad-numbers.txt");
    fs::write(&bad, "10\ntwenty\n")?;
    let missing = dir.join("does-not-exist.txt");

    println!("good:    {:?}", sum_file(&good).map_err(|e| e.to_string()));
    println!("bad:     {:?}", sum_file(&bad).map_err(|e| e.to_string()));
    println!("missing: {}", sum_file(&missing).is_err());
    println!("verbose: {:?}", read_verbose(&good)?.lines().count());

    Ok(()) // main itself can return Result
}
```

```text
good:    Ok(42)
bad:     Err("invalid digit found in string")
missing: true
verbose: 4
```

`fs::read_to_string(path)?`는 결과가 `Ok(text)`면 `text`를 꺼내 식의 값으로 쓰고, `Err(e)`면 **함수에서 즉시 `Err`를 돌려줍니다.** `read_verbose`가 `?` 없이 같은 일을 하는 코드를 보여 줍니다. `?`는 대략 다음과 같이 펼쳐집니다.

```rust,ignore
match expression {
    Ok(value) => value,
    Err(e) => return Err(From::from(e)),
}
```

여기서 중요한 부분은 `From::from(e)`입니다. `?`는 오류를 그대로 돌려주는 것이 아니라, **함수의 반환 타입에 맞는 오류 타입으로 변환해서** 돌려줍니다. 이 변환 덕분에 `sum_file` 안에서 `io::Error`를 내는 `?`와 `ParseIntError`를 내는 `?`가 모두 `Box<dyn Error>`로 바뀌어 하나의 반환 타입으로 모일 수 있었습니다. 변환 규칙은 9.5절에서 자세히 다룹니다.

`?`는 `Option`에도 쓸 수 있습니다(8장). 단, 한 함수 안에서 `Result`의 `?`와 `Option`의 `?`를 섞을 수는 없습니다. 함수의 반환 타입이 `Result`라면 `Option` 값에는 `ok_or(...)`로 `Result`로 바꾼 뒤 `?`를 씁니다.

**`main`도 `Result`를 돌려줄 수 있습니다.** 예제의 `fn main() -> Result<(), Box<dyn Error>>`처럼 선언하면 `main` 안에서 `?`를 쓸 수 있습니다. `main`이 `Err`를 돌려주면 오류를 `Debug` 형식으로 출력(`Error: ...`)하고 종료 코드 1로 끝납니다. 간단한 프로그램에서는 편리하지만, 사용자에게 보이는 메시지가 `Debug` 형식이라는 점은 9.6절에서 다시 다룹니다.

### Box<dyn Error>

`Box<dyn Error>`는 "표준 `Error` 트레이트를 구현하는 어떤 오류든"을 뜻하는 타입입니다. `dyn Error`는 12장에서 배울 트레이트 객체이고, `Box`는 17장에서 배울 힙 할당 포인터입니다. 지금은 "아무 오류나 담을 수 있는 상자"로 이해하면 충분합니다. 표준 라이브러리의 모든 오류 타입은 `Box<dyn Error>`로 자동 변환되므로, 오류 타입을 따로 설계하지 않고도 `?`를 쓸 수 있어 프로토타입과 작은 프로그램에 편리합니다.

대신 잃는 것이 있습니다. 호출한 쪽은 오류가 구체적으로 어떤 종류인지 알기 어렵습니다(문자열로 출력할 수는 있지만 `match`할 수는 없습니다). 호출한 쪽이 오류의 종류에 따라 다르게 대응해야 한다면 직접 오류 타입을 설계해야 합니다.

## 9.4 오류 타입 설계

라이브러리나 모듈이 제대로 된 API를 제공하려면 자기 오류 타입을 정의하는 것이 좋습니다. Rust에서 오류 타입은 대개 **열거형**입니다. 실패할 수 있는 이유들이 곧 변형이 됩니다.

**예제 9-4** 직접 만드는 오류 타입 (`code/ch09-error-handling/examples/ex04_custom_error.rs`)

```rust
//! 예제 9-4: 직접 만드는 오류 타입.
//! 실행: cargo run -p ch09-error-handling --example ex04_custom_error

use std::fmt;
use std::num::ParseIntError;

#[derive(Debug)]
enum ConfigError {
    MissingKey(&'static str),
    BadLine { line: usize, content: String },
    BadNumber { key: String, source: ParseIntError },
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::MissingKey(k) => write!(f, "missing required key `{k}`"),
            ConfigError::BadLine { line, content } => write!(f, "line {line}: expected `key = value`, got {content:?}"),
            ConfigError::BadNumber { key, .. } => write!(f, "value of `{key}` is not a valid number"),
        }
    }
}

impl std::error::Error for ConfigError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            ConfigError::BadNumber { source, .. } => Some(source),
            _ => None,
        }
    }
}

#[derive(Debug)]
struct Config {
    host: String,
    port: u16,
}

fn parse_config(text: &str) -> Result<Config, ConfigError> {
    let mut host = None;
    let mut port = None;
    for (i, raw) in text.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, value) = line
            .split_once('=')
            .ok_or_else(|| ConfigError::BadLine { line: i + 1, content: raw.to_string() })?;
        let (key, value) = (key.trim(), value.trim());
        match key {
            "host" => host = Some(value.to_string()),
            "port" => {
                let p = value
                    .parse::<u16>()
                    .map_err(|source| ConfigError::BadNumber { key: key.to_string(), source })?;
                port = Some(p);
            }
            _ => {} // unknown keys are ignored
        }
    }
    Ok(Config {
        host: host.ok_or(ConfigError::MissingKey("host"))?,
        port: port.unwrap_or(80),
    })
}

fn report(err: &dyn std::error::Error) -> String {
    let mut msg = err.to_string();
    let mut cause = err.source();
    while let Some(c) = cause {
        msg.push_str(&format!(" (caused by: {c})"));
        cause = c.source();
    }
    msg
}

fn main() {
    let inputs = [
        "host = example.com\nport = 8080",
        "# no host\nport = 8080",
        "host = a\nthis line is broken",
        "host = a\nport = 99999",
    ];
    for text in inputs {
        match parse_config(text) {
            Ok(cfg) => println!("ok:  host={}, port={}", cfg.host, cfg.port),
            Err(e) => println!("err: {}", report(&e)),
        }
    }
}
```

```text
ok:  host=example.com, port=8080
err: missing required key `host`
err: line 2: expected `key = value`, got "this line is broken"
err: value of `port` is not a valid number (caused by: number too large to fit in target type)
```

좋은 오류 타입은 다음 요소를 갖춥니다.

**호출한 쪽이 구분해야 하는 경우마다 변형을 둔다.** `ConfigError`는 키가 빠진 경우, 줄 형식이 잘못된 경우, 숫자가 잘못된 경우를 구분합니다. 호출한 쪽은 `match`로 "키가 빠졌으면 기본 설정을 쓴다" 같은 대응을 할 수 있습니다.

**맥락을 담는다.** `BadLine`은 줄 번호와 내용을, `BadNumber`는 어떤 키의 값이 문제인지를 담습니다. "숫자가 잘못되었다"보다 "port의 값이 잘못되었다"가 훨씬 유용한 메시지입니다.

**`Debug`와 `Display`를 구현한다.** `Debug`는 개발자용으로 파생하고, `Display`는 사용자에게 보여 줄 메시지를 직접 작성합니다. `Display` 메시지는 관례상 소문자로 시작하고 마침표 없이 짧게 씁니다. 다른 메시지와 연결되어 출력될 수 있기 때문입니다.

**`std::error::Error` 트레이트를 구현한다.** 이 트레이트를 구현하면 `Box<dyn Error>`로 변환될 수 있고, 다른 오류 처리 도구와 함께 쓸 수 있습니다. 필수 메서드는 없으며(`Debug`와 `Display`가 전제 조건입니다), 선택적으로 `source`를 구현합니다.

**원인을 `source`로 연결한다.** `BadNumber`는 원래의 `ParseIntError`를 `source` 필드에 보관하고, `Error::source` 메서드로 그것을 돌려줍니다. 이렇게 하면 오류가 **원인의 사슬(chain)** 을 이룹니다. 예제의 `report` 함수는 `while let`으로 사슬을 따라가며 "value of `port` is not a valid number (caused by: number too large to fit in target type)"처럼 전체 맥락을 출력합니다. `Display` 메시지에 원인의 메시지를 직접 포함하지 않은 것에 주의하십시오. 포함하면 사슬을 출력할 때 같은 내용이 두 번 나옵니다. **자기 수준의 메시지는 `Display`에, 아래 수준의 원인은 `source`에** 두는 것이 원칙입니다.

예제에서 `ok_or_else`와 `map_err`가 하는 역할도 눈여겨보십시오. `split_once`가 돌려준 `Option`을 `ok_or_else`로 `Result`로 바꾸고, `parse`의 `ParseIntError`를 `map_err`로 맥락을 담은 `ConfigError::BadNumber`로 바꾼 뒤 `?`를 씁니다. **오류를 위로 전파하기 전에, 현재 수준에서만 알 수 있는 맥락을 덧붙이는 것**이 좋은 오류 메시지의 비결입니다. 파싱 함수 안에서는 "숫자가 잘못되었다"만 알지만, 설정 파서는 "어떤 키의" 숫자인지 압니다.

## 9.5 From으로 오류 변환하기

9.3절에서 `?`가 `From::from`으로 오류를 변환한다고 했습니다. 따라서 오류 타입에 `From` 트레이트를 구현하면, `?`가 하위 오류를 자동으로 우리 오류 타입으로 바꿔 줍니다.

**예제 9-5** From 구현으로 ?가 오류를 자동 변환하게 하기 (`code/ch09-error-handling/examples/ex05_from.rs`)

```rust
//! 예제 9-5: From 구현으로 ? 가 오류를 자동 변환하게 하기.
//! 실행: cargo run -p ch09-error-handling --example ex05_from

use std::fmt;
use std::num::ParseIntError;

#[derive(Debug)]
enum AppError {
    Io(std::io::Error),
    Parse(ParseIntError),
    Negative(i64),
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AppError::Io(e) => write!(f, "I/O error: {e}"),
            AppError::Parse(e) => write!(f, "parse error: {e}"),
            AppError::Negative(n) => write!(f, "negative value: {n}"),
        }
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e)
    }
}

impl From<ParseIntError> for AppError {
    fn from(e: ParseIntError) -> Self {
        AppError::Parse(e)
    }
}

fn parse_positive(s: &str) -> Result<i64, AppError> {
    let n: i64 = s.trim().parse()?; // ParseIntError -> AppError via From
    if n < 0 {
        return Err(AppError::Negative(n));
    }
    Ok(n)
}

fn read_positive(path: &std::path::Path) -> Result<i64, AppError> {
    let text = std::fs::read_to_string(path)?; // io::Error -> AppError via From
    parse_positive(&text)
}

fn main() {
    for s in ["17", "-3", "x"] {
        match parse_positive(s) {
            Ok(n) => println!("{s:?} -> {n}"),
            Err(e) => println!("{s:?} -> {e}"),
        }
    }
    let missing = std::path::Path::new("/definitely/not/here.txt");
    if let Err(AppError::Io(e)) = read_positive(missing) {
        println!("io error kind = {:?}", e.kind());
    }

    // Collecting an iterator of Results stops at the first error.
    let all: Result<Vec<i64>, AppError> = ["1", "2", "3"].iter().map(|s| parse_positive(s)).collect();
    let some_bad: Result<Vec<i64>, AppError> = ["1", "-2", "x"].iter().map(|s| parse_positive(s)).collect();
    println!("all = {all:?}");
    println!("some_bad = {}", some_bad.unwrap_err());
}
```

```text
"17" -> 17
"-3" -> negative value: -3
"x" -> parse error: invalid digit found in string
io error kind = NotFound
all = Ok([1, 2, 3])
some_bad = negative value: -2
```

`impl From<ParseIntError> for AppError`가 있으므로, `AppError`를 돌려주는 함수 안에서 `s.trim().parse()?`의 `ParseIntError`가 자동으로 `AppError::Parse`로 감싸집니다. `map_err`를 매번 쓸 필요가 없습니다.

`From`을 쓸지 `map_err`를 쓸지는 다음 기준으로 정합니다. 하위 오류를 **맥락 없이 그대로 감싸기만 하면 된다면** `From`이 편리합니다. 하위 오류에 **이 지점에서만 알 수 있는 정보를 덧붙여야 한다면**(예제 9-4의 키 이름) `map_err`를 씁니다. `From`은 어느 지점에서 변환하든 같은 결과를 내므로 맥락을 담을 수 없기 때문입니다.

예제의 마지막 부분은 유용한 관용구를 보여 줍니다. `Result`를 돌려주는 이터레이터를 `collect::<Result<Vec<_>, _>>()`로 모으면, 모두 성공하면 `Ok(벡터)`를, 하나라도 실패하면 **첫 번째 오류**를 돌려줍니다. 모든 오류를 모으고 싶다면 연습 문제 2처럼 반복문으로 직접 나눠 담습니다. 16장에서 이터레이터를 다루며 다시 봅니다.

## 9.6 라이브러리와 애플리케이션의 오류 전략

오류를 어떻게 다룰지는 코드가 **라이브러리**인지 **애플리케이션**인지에 따라 다릅니다.

**라이브러리는 정확한 오류 타입을 제공한다.** 라이브러리는 자신을 누가 어떻게 쓸지 모릅니다. 어떤 사용자는 특정 오류에서 복구하고 싶어 하고, 어떤 사용자는 로그만 남기고 싶어 합니다. 그래서 라이브러리는 `match`할 수 있는 구체적인 열거형 오류를 돌려줘야 하고, 오류를 직접 출력하거나 프로그램을 종료하면 안 됩니다. 결정은 호출한 쪽의 몫입니다.

**애플리케이션은 맥락을 쌓아 사람에게 보여 준다.** 애플리케이션의 최상위에서 오류의 대부분은 더 이상 복구할 방법이 없고, 사용자나 운영자에게 무엇이 잘못되었는지 알려 주는 것이 목표입니다. 이때 중요한 것은 정확한 타입보다 **맥락의 사슬**입니다. "설정 파일 /etc/app.toml을 읽지 못했다 → 권한이 없다"처럼 무엇을 하다가 왜 실패했는지가 드러나야 합니다.

| | 라이브러리 | 애플리케이션 |
|---|---|---|
| 오류 타입 | 구체적인 열거형 | 어떤 오류든 담는 타입(`Box<dyn Error>`, `anyhow::Error`) |
| 목표 | 호출한 쪽이 판단할 수 있게 | 사람이 이해할 수 있게 |
| 맥락 | 변형의 필드로 | 각 단계에서 문장으로 덧붙임 |
| 출력, 종료 | 하지 않음 | 최상위에서 함 |
| 도우미 크레이트 | `thiserror` | `anyhow` |

## 9.7 thiserror와 anyhow

예제 9-4와 9-5에서 보았듯이, 오류 타입마다 `Display`, `Error`, `From`을 손으로 구현하는 것은 반복적인 일입니다. Rust 생태계에서는 이 일을 두 크레이트가 맡으며, 사실상 표준으로 쓰입니다. 이 책에서 처음으로 외부 크레이트를 쓰는 곳이므로, `code/ch09-error-handling/Cargo.toml`에 다음 의존성을 추가했습니다.

```toml
[dependencies]
thiserror = "2"
anyhow = "1"
```

**예제 9-6** thiserror(라이브러리)와 anyhow(애플리케이션) (`code/ch09-error-handling/examples/ex06_thiserror_anyhow.rs`)

```rust,ignore
//! 예제 9-6: thiserror(라이브러리)와 anyhow(애플리케이션).
//! 실행: cargo run -p ch09-error-handling --example ex06_thiserror_anyhow

mod inventory {
    use std::collections::HashMap;
    use thiserror::Error;

    /// The library's error type: precise and matchable.
    #[derive(Debug, Error)]
    pub enum InventoryError {
        #[error("unknown item `{0}`")]
        UnknownItem(String),
        #[error("not enough `{item}`: requested {requested}, available {available}")]
        Insufficient { item: String, requested: u32, available: u32 },
        #[error("invalid quantity")]
        BadQuantity(#[from] std::num::ParseIntError),
    }

    pub struct Inventory {
        stock: HashMap<String, u32>,
    }

    impl Inventory {
        pub fn new(items: &[(&str, u32)]) -> Self {
            Inventory { stock: items.iter().map(|(k, v)| (k.to_string(), *v)).collect() }
        }

        /// Parses a request like "apple 3" and removes the items from stock.
        pub fn take(&mut self, request: &str) -> Result<u32, InventoryError> {
            let (item, qty) = request.split_once(' ').unwrap_or((request, "1"));
            let qty: u32 = qty.trim().parse()?; // ParseIntError -> BadQuantity via #[from]
            let available = self
                .stock
                .get_mut(item)
                .ok_or_else(|| InventoryError::UnknownItem(item.to_string()))?;
            if *available < qty {
                return Err(InventoryError::Insufficient {
                    item: item.to_string(),
                    requested: qty,
                    available: *available,
                });
            }
            *available -= qty;
            Ok(*available)
        }
    }
}

use anyhow::{Context, Result, bail};
use inventory::{Inventory, InventoryError};

/// Application code: any error type, plus human-readable context.
fn process(orders: &[&str]) -> Result<()> {
    let mut inv = Inventory::new(&[("apple", 5), ("pear", 1)]);
    for (i, order) in orders.iter().enumerate() {
        match inv.take(order) {
            Ok(left) => println!("order {}: {order:?} ok, {left} left", i + 1),
            // The library error stays matchable: recover from one specific case.
            Err(InventoryError::Insufficient { item, available, .. }) => {
                println!("order {}: only {available} {item} left, skipping", i + 1)
            }
            Err(e) => return Err(e).with_context(|| format!("order {} ({order:?}) failed", i + 1)),
        }
    }
    if orders.is_empty() {
        bail!("no orders given");
    }
    Ok(())
}

fn main() {
    for batch in [&["apple 2", "pear 3", "apple 1"][..], &["apple 1", "kiwi 1"], &["apple x"], &[]] {
        if let Err(e) = process(batch) {
            // {:#} prints the whole context chain on one line.
            println!("error: {e:#}");
        }
    }
}
```

```text
order 1: "apple 2" ok, 3 left
order 2: only 1 pear left, skipping
order 3: "apple 1" ok, 2 left
order 1: "apple 1" ok, 4 left
error: order 2 ("kiwi 1") failed: unknown item `kiwi`
error: order 1 ("apple x") failed: invalid quantity: invalid digit found in string
error: no orders given
```

### thiserror

`thiserror`는 오류 열거형에 `#[derive(Error)]`를 붙이면 `Display`, `Error`, `From`을 자동으로 구현해 줍니다.

- `#[error("...")]`: 변형의 `Display` 메시지. `{0}`, `{item}`처럼 필드를 참조할 수 있습니다.
- `#[from]`: 그 필드 타입으로부터의 `From` 구현을 만들고, 동시에 `source`로 지정합니다. `BadQuantity(#[from] ParseIntError)` 덕분에 `take` 안의 `parse()?`가 자동으로 변환됩니다.
- `#[source]`: `From` 없이 `source`로만 지정합니다(연습 문제 4).
- `#[error(transparent)]`: 감싼 오류의 메시지와 `source`를 그대로 내보냅니다(연습 문제 4).

생성되는 코드는 예제 9-4와 9-5에서 손으로 쓴 것과 같습니다. `thiserror`는 공개 API에 아무것도 노출하지 않으므로, 라이브러리가 `thiserror`를 쓰는지는 사용자에게 보이지 않습니다. 나중에 손으로 쓴 구현으로 바꿔도 호환성이 깨지지 않습니다.

### anyhow

`anyhow::Error`는 `Box<dyn Error>`를 개선한 타입입니다. 어떤 오류든 담을 수 있고, `?`로 자동 변환되며, 다음 기능을 더합니다.

- **`context`/`with_context`**: 오류에 맥락을 문장으로 덧붙입니다. `Err(e).with_context(|| format!("order {} failed", ...))`는 원래 오류를 원인으로 하는 새 오류를 만듭니다. 맥락 문자열을 만드는 비용은 오류가 났을 때만 들도록 클로저를 받는 `with_context`를 주로 씁니다.
- **`bail!`, `anyhow!`**: 즉석에서 오류를 만들어 돌려줍니다. `bail!("no orders given")`은 `return Err(anyhow!("no orders given"))`와 같습니다.
- **사슬 출력**: `{}`는 가장 바깥 메시지만, `{:#}`는 사슬 전체를 한 줄로, `{:?}`는 사슬 전체를 여러 줄로(설정하면 백트레이스까지) 출력합니다. 예제의 출력 `order 1 ("apple x") failed: invalid quantity: invalid digit found in string`은 애플리케이션의 맥락, 라이브러리 오류, 표준 라이브러리의 원인이 차례로 이어진 사슬입니다.
- **`anyhow::Result<T>`**: `Result<T, anyhow::Error>`의 별칭입니다.

예제에서 가장 중요한 부분은 `process` 함수의 `match`입니다. 라이브러리의 `InventoryError`는 정확한 열거형이므로, 애플리케이션은 `Insufficient` 경우만 골라 **복구**(그 주문을 건너뜀)하고, 나머지 오류에는 맥락을 덧붙여 위로 전파합니다. 라이브러리가 `anyhow::Error`를 돌려줬다면 이런 선택적 복구가 어려웠을 것입니다. 두 크레이트의 역할 분담이 9.6절의 전략을 그대로 구현합니다.

## 9.8 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch09-error-handling/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: Result를 돌려주지 않는 함수에서 ? 사용 (E0277)

```rust,compile_fail
fn main() {
    let n: i32 = "42".parse()?;
    println!("{n}");
}
```

```text
error[E0277]: the `?` operator can only be used in a function that returns `Result` or `Option` (or another type that implements `FromResidual`)
 --> src/main.rs:2:30
  |
1 | fn main() {
  | --------- this function should return `Result` or `Option` to accept `?`
2 |     let n: i32 = "42".parse()?;
  |                              ^ cannot use the `?` operator in a function that returns `()`
  |
help: consider adding return type
  |
1 ~ fn main() -> Result<(), Box<dyn std::error::Error>> {
2 |     let n: i32 = "42".parse()?;
3 |     println!("{n}");
4 +     Ok(())
  |
```

`?`는 실패하면 함수에서 `Err`를 **돌려주는** 연산자이므로, 함수의 반환 타입이 `Result`(또는 `Option`)여야 합니다. 컴파일러의 제안대로 `main`의 반환 타입을 바꾸고 마지막에 `Ok(())`를 추가하면 됩니다. 마지막 줄을 잊으면 `()`를 돌려주게 되어 다른 오류가 납니다.

### 실수 2: Result를 값처럼 사용 (E0308)

```rust,compile_fail
fn main() {
    let n: i32 = "42".parse::<i32>();
}
```

```text
error[E0308]: mismatched types
 --> src/main.rs:2:18
  |
2 |     let n: i32 = "42".parse::<i32>();
  |            ---   ^^^^^^^^^^^^^^^^^^^ expected `i32`, found `Result<i32, ParseIntError>`
  |            |
  |            expected due to this
  |
  = note: expected type `i32`
             found enum `Result<i32, ParseIntError>`
help: consider using `Result::expect` to unwrap the `Result<i32, ParseIntError>` value, panicking if the value is a `Result::Err`
  |
2 |     let n: i32 = "42".parse::<i32>().expect("REASON");
  |                                     +++++++++++++++++
```

8장의 `Option`과 같은 원리입니다. `Result<i32, _>`는 `i32`가 아닙니다. 컴파일러는 `expect`를 제안하지만, 이것은 "실패하면 패닉"을 선택하는 것입니다. 9.1절의 기준에 따라, 입력이 외부에서 온다면 `?`로 전파하거나 `match`로 처리하는 것이 맞습니다. `"REASON"` 자리에는 왜 실패할 수 없는지를 설명하는 문장을 넣는 것이 관례입니다.

### 실수 3: 변환할 수 없는 오류에 ? 사용 (E0277)

```rust,compile_fail
#[derive(Debug)]
enum MyError { Bad }

fn parse(s: &str) -> Result<i32, MyError> {
    let n = s.parse::<i32>()?;
    Ok(n)
}
```

```text
error[E0277]: `?` couldn't convert the error to `MyError`
 --> src/lib.rs:5:29
  |
4 | fn parse(s: &str) -> Result<i32, MyError> {
  |                      -------------------- expected `MyError` because of this
5 |     let n = s.parse::<i32>()?;
  |               --------------^ the trait `From<ParseIntError>` is not implemented for `MyError`
  |               |
  |               this can't be annotated with `?` because it has type `Result<_, ParseIntError>`
  |
note: `MyError` needs to implement `From<ParseIntError>`
 --> src/lib.rs:2:1
  |
2 | enum MyError { Bad }
  | ^^^^^^^^^^^^
  = note: the question mark operation (`?`) implicitly performs a conversion on the error value using the `From` trait
```

마지막 `note`가 9.5절의 내용을 그대로 설명합니다. `?`는 `From`으로 오류를 변환하는데, `ParseIntError`에서 `MyError`로 가는 `From` 구현이 없다는 것입니다. 해결책은 두 가지입니다. `impl From<ParseIntError> for MyError`를 구현하거나(또는 `thiserror`의 `#[from]`), 이 지점에서 맥락을 담아 `map_err(|e| MyError::...)?`로 직접 변환합니다.

### 실수 4: Result를 무시함

```rust,ignore
fn save() -> Result<(), String> { Err(String::from("disk full")) }

fn main() {
    save();
}
```

```text
warning: unused `Result` that must be used
 --> src/main.rs:4:5
  |
4 |     save();
  |     ^^^^^^
  |
  = note: this `Result` may be an `Err` variant, which should be handled
  = note: `#[warn(unused_must_use)]` (part of `#[warn(unused)]`) on by default
help: use `let _ = ...` to ignore the resulting value
  |
4 |     let _ = save();
  |     +++++++
```

오류가 아니라 경고이므로 프로그램은 실행되고, 저장에 실패해도 아무도 모르게 됩니다. 이 경고는 절대 무시하지 마십시오. 처리하거나(`save()?`), 실패해도 괜찮은 이유가 있을 때만 `let _ =`로 무시하되 그 이유를 주석으로 남기십시오. CI에서 `cargo clippy -- -D warnings`로 경고를 오류로 다루면 이런 실수가 저장소에 들어오는 것을 막을 수 있습니다.

### 실수 5(설계): 오류를 문자열로만 표현하기

`Result<T, String>`은 간편하지만, 호출한 쪽이 오류의 종류를 구분하려면 문자열을 비교해야 합니다. 메시지 문구를 고치는 순간 그 비교가 조용히 깨집니다. 또한 `String`은 `Error` 트레이트를 구현하지 않아 원인 사슬에 넣을 수 없습니다. 작은 내부 함수나 프로토타입이 아니라면, 처음부터 열거형 오류 타입을 정의하십시오. `thiserror`를 쓰면 문자열을 쓰는 것과 비교해 코드가 거의 늘지 않습니다.

## 9.9 설계 관점: 실패를 타입에 새기기

이 장의 원칙을 정리합니다.

**실패할 수 있는 함수는 시그니처로 말한다.** 함수가 `Result`를 돌려주면, 호출하는 모든 코드가 실패 가능성을 알고 처리를 강제받습니다. 반대로 `Result`를 돌려주지 않는 함수는 "나는 (패닉할 버그가 없는 한) 실패하지 않는다"고 약속하는 셈입니다. 이 약속을 지키기 위해 함수 안에서 `unwrap`을 남발하고 있지는 않은지 점검하십시오.

**경계에서 검증하고, 내부에서는 믿는다.** 7장의 "검증하지 말고 파싱하라"는 오류 처리와 짝을 이룹니다. 외부 입력은 경계에서 한 번 파싱해 `Result`로 실패를 처리하고, 성공하면 정확한 타입(`Percent`, `Command`, `Config`)으로 바꿉니다. 내부 코드는 그 타입을 받으므로 같은 검증과 같은 오류 처리를 반복하지 않습니다.

**오류에는 그 수준의 맥락을 담는다.** 낮은 수준의 오류("파일을 찾을 수 없음")는 그 자체로는 쓸모가 적습니다. 각 수준은 자신이 하던 일을 맥락으로 덧붙여야 합니다. 라이브러리는 변형의 필드로, 애플리케이션은 `context`로. 사용자가 보는 최종 메시지가 "무엇을 하다가, 무엇 때문에" 실패했는지 말해 주는지 확인하십시오.

**복구할지 전파할지는 정보를 가진 쪽이 정한다.** 낮은 수준의 함수는 대개 어떻게 복구해야 할지 모릅니다. 그래서 오류를 전파하는 것이 기본이고, `?`가 그것을 간결하게 만듭니다. 복구는 충분한 정보를 가진 높은 수준에서, 정확한 오류 타입을 `match`해서 합니다.

## 요약

- Rust는 오류를 복구할 수 없는 것(패닉)과 복구할 수 있는 것(`Result`)으로 나눈다. 패닉은 버그를, `Result`는 예상 가능한 실패를 뜻한다. 예외는 없다.
- `panic!`은 언와인딩으로 스택을 거슬러 올라가며 지역 변수를 해제한다. `catch_unwind`는 일반적인 오류 처리용이 아니다.
- `Result<T, E>`는 `Ok(T)` 또는 `Err(E)`이며 `#[must_use]`다. `Option`과 비슷한 메서드에 `map_err`가 더 있다.
- `?`는 `Ok`면 값을 꺼내고, `Err`면 `From::from`으로 변환한 오류를 함수에서 즉시 돌려준다. `main`도 `Result`를 돌려줄 수 있다.
- `Box<dyn Error>`는 어떤 오류든 담지만 호출한 쪽이 종류를 구분하기 어렵다.
- 좋은 오류 타입은 열거형이며, 구분해야 할 경우마다 변형을 두고, 맥락을 필드로 담고, `Display`와 `Error`를 구현하고, 원인을 `source`로 연결한다.
- 맥락 없이 감싸기만 하면 `From`, 맥락을 덧붙여야 하면 `map_err`를 쓴다.
- 라이브러리는 정확한 오류 타입(`thiserror`)을, 애플리케이션은 맥락을 쌓는 범용 오류 타입(`anyhow`)을 쓴다.

## 퀴즈

**문제 1.** 다음 중 패닉보다 `Result`로 다루는 것이 적절한 경우는 무엇일까요?

1. 정렬된 벡터를 받기로 한 함수에 정렬되지 않은 벡터가 들어옴
2. 사용자가 입력한 날짜 문자열의 형식이 잘못됨
3. 내부 캐시의 크기가 음수가 됨
4. 배열 인덱스 계산이 잘못되어 범위를 벗어남

<details>
<summary>정답 보기</summary>

**2번**입니다. 사용자 입력이 잘못되는 것은 정상적으로 일어날 수 있는 일이며 프로그램의 버그가 아닙니다. 1번은 호출하는 쪽이 계약을 어긴 버그, 3번과 4번은 내부 불변 조건이 깨진 버그입니다.

</details>

**문제 2.** 다음 함수는 무엇을 돌려줄까요?

```rust,ignore
fn f() -> Result<i32, std::num::ParseIntError> {
    let a: i32 = "10".parse()?;
    let b: i32 = "x".parse()?;
    let c: i32 = "30".parse()?;
    Ok(a + b + c)
}
```

<details>
<summary>정답 보기</summary>

**`Err(ParseIntError)`** 입니다. `"x"`의 파싱이 실패하는 순간 `?`가 함수에서 오류를 돌려주므로, `c`는 계산되지 않습니다.

</details>

**문제 3.** `?`가 오류를 변환할 때 사용하는 트레이트는 무엇일까요?

1. `Into`
2. `From`
3. `Display`
4. `Error`

<details>
<summary>정답 보기</summary>

**2번** `From`입니다. `?`는 `Err(e)`를 만나면 `From::from(e)`로 함수의 오류 타입으로 변환합니다. (`From`을 구현하면 반대 방향의 `Into`가 자동으로 구현되므로 둘은 짝을 이룹니다.)

</details>

**문제 4.** 다음 코드는 무엇을 출력할까요?

```rust,ignore
fn main() {
    let results: Result<Vec<i32>, _> = ["1", "2", "three", "4"]
        .iter()
        .map(|s| s.parse::<i32>())
        .collect();
    println!("{}", results.is_ok());
}
```

<details>
<summary>정답 보기</summary>

**`false`** 입니다. `Result`의 이터레이터를 `Result<Vec<_>, _>`로 모으면 하나라도 실패할 때 첫 번째 오류가 결과가 됩니다.

</details>

**문제 5.** 예제 9-4의 `ConfigError::BadNumber`의 `Display` 메시지에 원인(`ParseIntError`)의 메시지를 포함하지 **않은** 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

원인은 `source`로 따로 제공되므로, 오류 사슬을 출력하는 도구(예제의 `report`, `anyhow`의 `{:#}`)가 원인 메시지를 이어서 출력합니다. `Display`에도 원인을 넣으면 같은 내용이 두 번 출력됩니다. 각 수준의 `Display`는 자기 수준의 메시지만 담는 것이 원칙입니다.

</details>

**문제 6.** 라이브러리의 공개 함수가 `anyhow::Result<T>`를 돌려주는 것이 바람직하지 않은 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

호출하는 쪽이 오류의 종류를 `match`로 구분해 선택적으로 복구하기 어렵기 때문입니다. 또한 라이브러리 사용자에게 `anyhow`에 대한 의존을 강요하게 됩니다. 라이브러리는 정확한 열거형 오류 타입을 제공하고, `anyhow`는 애플리케이션에서 쓰는 것이 좋습니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch09-error-handling/src/solutions.rs`에 있습니다.

### 연습 문제 1: key=value 파싱

`"key = value"` 형식의 한 줄을 `(String, i32)`로 파싱하는 `parse_kv(line: &str) -> Result<(String, i32), KvError>`를 작성하십시오. `KvError`는 `=`가 없는 경우(`MissingEquals`), 키가 비어 있는 경우(`EmptyKey`), 값이 정수가 아닌 경우(`BadValue(ParseIntError)`)의 세 변형을 가지며, `Display`와 `Error`를 구현해야 합니다. `thiserror`는 쓰지 마십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn parse_kv(line: &str) -> Result<(String, i32), KvError> {
    let (k, v) = line.split_once('=').ok_or(KvError::MissingEquals)?;
    let k = k.trim();
    if k.is_empty() {
        return Err(KvError::EmptyKey);
    }
    let v = v.trim().parse::<i32>().map_err(KvError::BadValue)?;
    Ok((k.to_string(), v))
}
```

`ok_or`로 `Option`을 `Result`로, `map_err`로 하위 오류를 우리 오류로 바꾼 뒤 `?`를 씁니다. `map_err(KvError::BadValue)`처럼 튜플 변형을 함수로 넘기는 형태는 8장 연습 문제 2에서도 보았습니다. 오류 타입의 `Display`와 `Error` 구현은 정답 파일을 참고하십시오.

</details>

### 연습 문제 2: 줄 번호와 함께 보고하기

여러 줄 텍스트의 모든 줄을 `parse_kv`로 파싱하되(빈 줄은 건너뜀), 실패하면 **몇 번째 줄**에서 실패했는지 담은 오류를 돌려주는 `parse_all(text: &str) -> Result<Vec<(String, i32)>, LineError>`를 작성하십시오. `LineError`는 줄 번호와 `KvError`를 담고, `line 2: expected `key=value``처럼 출력됩니다.

그다음 첫 오류에서 멈추지 않고 **모든** 성공 결과와 **모든** 오류를 모으는 `parse_all_collect_errors`도 작성하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn parse_all(text: &str) -> Result<Vec<(String, i32)>, LineError> {
    let mut out = Vec::new();
    for (i, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let pair = parse_kv(line).map_err(|error| LineError { line: i + 1, error })?;
        out.push(pair);
    }
    Ok(out)
}

pub fn parse_all_collect_errors(text: &str) -> (Vec<(String, i32)>, Vec<LineError>) {
    let mut ok = Vec::new();
    let mut errors = Vec::new();
    for (i, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        match parse_kv(line) {
            Ok(pair) => ok.push(pair),
            Err(error) => errors.push(LineError { line: i + 1, error }),
        }
    }
    (ok, errors)
}
```

`parse_kv`는 줄 번호를 모르지만 `parse_all`은 압니다. 그래서 `parse_all`이 `map_err`로 줄 번호를 덧붙입니다. 9.4절의 "현재 수준에서만 알 수 있는 맥락을 덧붙인다"는 원칙입니다.

두 함수는 쓰임새가 다릅니다. 설정 파일을 읽어 프로그램을 시작할 때는 첫 오류에서 멈추는 것으로 충분하지만, 편집기나 린터처럼 사용자에게 오류를 한꺼번에 보여 줘야 할 때는 모든 오류를 모으는 편이 사용자 경험이 좋습니다. 컴파일러가 오류를 하나만 보여 주고 멈추지 않는 것도 같은 이유입니다.

</details>

### 연습 문제 3: 출금을 Result로

7장 연습 문제 4의 `Account::withdraw(&mut self, amount) -> bool`을 `Result<u64, WithdrawError>`(성공하면 남은 잔액)로 바꾸십시오. `WithdrawError`는 금액이 0인 경우(`ZeroAmount`)와 잔액이 부족한 경우(`InsufficientFunds { balance, requested }`)를 구분합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn withdraw(&mut self, amount: u64) -> Result<u64, WithdrawError> {
    if amount == 0 {
        return Err(WithdrawError::ZeroAmount);
    }
    let rest = self
        .balance
        .checked_sub(amount)
        .ok_or(WithdrawError::InsufficientFunds { balance: self.balance, requested: amount })?;
    self.balance = rest;
    Ok(rest)
}
```

`bool`은 실패했다는 사실만 알려 주지만, `Result`는 **왜** 실패했는지와 그때의 잔액까지 알려 줍니다. 호출하는 쪽은 `InsufficientFunds`일 때 "잔액이 70원 있습니다"처럼 구체적인 메시지를 보여 줄 수 있습니다. 또한 `bool` 반환값은 무시해도 아무 경고가 없지만, `Result`는 `#[must_use]`이므로 출금 실패를 확인하지 않는 코드에 경고가 뜹니다.

오류를 확인한 **뒤에** 잔액을 바꾸는 순서도 중요합니다. 실패하면 상태가 전혀 바뀌지 않아야 한다는 것은 오류 처리에서 지켜야 할 중요한 성질이며, 이를 **강한 예외 안전성(strong exception safety)** 이라고 부르기도 합니다.

</details>

### 연습 문제 4 (도전): 파일에서 설정 읽기

파일 경로를 받아 `parse_all`로 파싱하고, 같은 키가 두 번 나오면 오류를 내는 `load_settings(path: &Path) -> Result<Vec<(String, i32)>, LoadError>`를 작성하십시오. `LoadError`는 `thiserror`로 정의하고, 다음 세 경우를 담습니다.

- `Io`: 파일을 읽지 못함. 메시지는 `cannot read <경로>`이고, 원래의 `io::Error`는 `source`로 보존한다.
- `Parse`: `LineError`를 그대로 감싸며, 메시지도 `LineError`의 것을 그대로 쓴다. `?`로 자동 변환된다.
- `Duplicate(String)`: `duplicate key `<키>``

<details>
<summary>정답 보기</summary>

```rust,ignore
#[derive(Debug, thiserror::Error)]
pub enum LoadError {
    #[error("cannot read {path}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error(transparent)]
    Parse(#[from] LineError),
    #[error("duplicate key `{0}`")]
    Duplicate(String),
}

pub fn load_settings(path: &std::path::Path) -> Result<Vec<(String, i32)>, LoadError> {
    let text = std::fs::read_to_string(path)
        .map_err(|source| LoadError::Io { path: path.display().to_string(), source })?;
    let pairs = parse_all(&text)?;
    for (i, (k, _)) in pairs.iter().enumerate() {
        if pairs[..i].iter().any(|(earlier, _)| earlier == k) {
            return Err(LoadError::Duplicate(k.clone()));
        }
    }
    Ok(pairs)
}
```

세 변형이 `thiserror`의 세 가지 쓰임을 보여 줍니다.

- `Io`는 `io::Error`에 **경로라는 맥락**을 덧붙여야 하므로 `#[from]` 대신 `#[source]`를 쓰고 `map_err`로 직접 만듭니다. `io::Error`의 메시지에는 어떤 파일인지가 들어 있지 않기 때문에, 이 맥락이 없으면 사용자는 어떤 파일이 문제인지 알 수 없습니다.
- `Parse`는 `LineError`가 이미 충분한 맥락(줄 번호)을 가지고 있으므로 `#[from]`으로 자동 변환하고, `transparent`로 메시지를 그대로 내보냅니다.
- `Duplicate`는 하위 오류 없이 이 함수에서 새로 발견한 실패입니다.

중복 검사는 각 원소를 앞의 원소들과 비교하므로 O(n²)입니다. 설정 파일 정도의 크기에서는 문제없지만, 다음 장의 `HashSet`을 쓰면 O(n)으로 만들 수 있습니다. 10장을 읽은 뒤 고쳐 보십시오.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 9장 "Error Handling"
- `std::error::Error` 트레이트와 `std::result` 모듈 문서
- `thiserror`와 `anyhow`의 문서(docs.rs): 두 크레이트 모두 문서가 짧고 명확하므로 처음부터 끝까지 읽어 볼 만합니다.
- Andrew Gallant(BurntSushi), "Error Handling in Rust": `ripgrep` 작성자가 쓴 긴 글로, 이 장의 내용을 처음부터 쌓아 올리며 설명합니다.

다음 장에서는 표준 라이브러리의 컬렉션을 다룹니다. 지금까지 자주 써 온 `Vec`과 `String`의 내부를 들여다보고, `HashMap`을 비롯한 다른 컬렉션을 언제 어떻게 쓰는지 배웁니다.
