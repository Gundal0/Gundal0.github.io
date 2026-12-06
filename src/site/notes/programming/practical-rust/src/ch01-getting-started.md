---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch01-getting-started/","dg-note-properties":{}}
---


# 1장 Rust 시작하기: 설치, rustup, Cargo

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - Rust가 어떤 문제를 풀기 위해 만들어졌고 어디에 쓰이는지 설명할 수 있다.
> - rustup으로 Rust 툴체인을 설치하고, 버전과 구성 요소를 관리할 수 있다.
> - Cargo로 프로젝트를 만들고, 빌드하고, 실행하고, 검사할 수 있다.
> - `println!`의 서식 지정 문법을 쓰고, 표준 입력에서 값을 읽을 수 있다.
> - 에디션과 릴리스 주기가 무엇인지 알고, 필요한 문서를 찾아 읽을 수 있다.

이 장은 여행 준비에 해당합니다. Rust를 설치하고, 첫 프로그램을 만들고, 앞으로 매일 쓰게 될 도구인 Cargo에 익숙해집니다. 이미 Rust를 설치해 본 독자라도 1.5절(Cargo의 명령들)과 1.6절(에디션)은 훑어보기를 권합니다. 이후 장에서 이 내용을 당연한 것으로 여기고 진행합니다.

## 1.1 Rust는 어떤 언어인가

Rust는 2006년 그레이던 호어(Graydon Hoare)의 개인 프로젝트로 시작해, 2009년부터 Mozilla의 후원을 받아 개발되었고, 2015년 5월에 1.0이 나왔습니다. 2021년부터는 AWS, Google, Microsoft, Huawei 등이 참여하는 비영리 단체인 Rust 재단(Rust Foundation)이 프로젝트를 지원합니다.

Rust가 내건 목표는 세 단어로 요약됩니다.

- **성능**: 가비지 컬렉터와 런타임이 없고, C와 C++ 수준의 실행 속도와 메모리 효율을 낸다.
- **신뢰성**: 메모리 안전성과 스레드 안전성을 컴파일 시간에 보장한다. 해제 후 사용, 이중 해제, 데이터 경쟁 같은 버그는 안전한 Rust 코드에서 컴파일되지 않는다.
- **생산성**: 친절한 컴파일러 메시지, 통합 빌드 도구(Cargo), 표준화된 포매터와 린터, 풍부한 패키지 생태계(crates.io)를 제공한다.

다른 언어들은 이 세 가지 중 두 가지를 고르게 했습니다. C와 C++은 성능을 주는 대신 안전성을 프로그래머에게 맡기고, Java와 Go는 안전성을 주는 대신 가비지 컬렉터의 비용을 받아들입니다. Rust의 핵심 주장은 **소유권(ownership)** 이라는 규칙 체계로 세 가지를 동시에 얻을 수 있다는 것이며, 그 규칙을 4장과 5장에서 배웁니다.

오늘날 Rust는 다음과 같은 곳에서 쓰입니다.

| 분야 | 사례 |
|---|---|
| 운영체제와 시스템 | 리눅스 커널(6.1부터 Rust 지원), 안드로이드, 윈도우의 일부 구성 요소 |
| 클라우드 인프라 | AWS Firecracker(서버리스 가상 머신), Cloudflare의 프록시와 엣지 서비스 |
| 개발 도구 | ripgrep, uv와 ruff(파이썬 도구), Deno, 각종 컴파일러와 번들러 |
| 웹과 백엔드 | 고성능 웹 서버, 데이터베이스, 메시지 브로커 |
| 임베디드와 WebAssembly | 마이크로컨트롤러 펌웨어, 브라우저에서 실행되는 고성능 모듈 |

반대로 Rust가 늘 최선의 선택은 아닙니다. 빠른 프로토타이핑이나 짧은 스크립트, 데이터 탐색에는 Python이 더 생산적일 수 있습니다. Rust는 학습 곡선이 가파르고 컴파일 시간이 깁니다. 이 책은 그 학습 곡선을 가능한 한 완만하게 만드는 것을 목표로 합니다.

## 1.2 rustup으로 툴체인 설치하기

Rust는 공식 설치 도구인 **rustup** 으로 설치합니다. 운영체제의 패키지 관리자로도 설치할 수 있지만, 버전이 오래되었거나 여러 버전을 오가기 어려운 경우가 많으므로 rustup을 권합니다.

### 리눅스와 macOS

터미널에서 다음 명령을 실행합니다.

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

설치 프로그램이 몇 가지를 묻는데, 기본값(1번)을 고르면 됩니다. 설치가 끝나면 새 터미널을 열거나 다음 명령으로 환경 변수를 다시 읽습니다.

```bash
source "$HOME/.cargo/env"
```

Rust 컴파일러는 마지막 단계에서 시스템의 링커(linker)를 사용합니다. 리눅스에서는 C 컴파일러 도구 모음이 필요합니다. 우분투와 데비안이라면 `sudo apt install build-essential`, 페도라라면 `sudo dnf install gcc`를 실행하십시오. macOS에서는 `xcode-select --install`로 명령행 도구를 설치합니다.

### 윈도우

[rustup.rs](https://rustup.rs)에서 `rustup-init.exe`를 내려받아 실행합니다. 윈도우에서는 Microsoft C++ 빌드 도구(Visual Studio Build Tools의 "C++를 사용한 데스크톱 개발" 워크로드)가 링커로 쓰입니다. 설치 프로그램이 빌드 도구가 없다고 알려 주면 안내에 따라 먼저 설치하십시오.

### 설치 확인

```bash
rustc --version
cargo --version
```

다음과 비슷한 출력이 나오면 성공입니다. 버전 번호는 설치한 시점에 따라 다릅니다.

```text
rustc 1.97.1 (8bab26f4f 2026-07-14)
cargo 1.97.1 (c980f4866 2026-06-30)
```

### 툴체인과 구성 요소 관리

rustup은 여러 **툴체인(toolchain)** 을 함께 설치하고 오갈 수 있게 해 줍니다.

| 채널 | 설명 | 주 용도 |
|---|---|---|
| `stable` | 6주마다 나오는 안정 버전 | 거의 모든 작업. 이 책의 기준 |
| `beta` | 다음 안정 버전의 후보 | 새 버전 미리 시험하기 |
| `nightly` | 매일 빌드되는 개발 버전. 불안정 기능 사용 가능 | 27장의 Miri 같은 일부 도구 |

자주 쓰는 rustup 명령은 다음과 같습니다.

```bash
rustup update                       # 설치된 모든 툴체인을 최신으로
rustup toolchain install nightly    # nightly 설치
cargo +nightly build                # 이번 명령만 nightly로 실행
rustup component add rust-src       # 구성 요소 추가
rustup doc --std                    # 표준 라이브러리 문서를 오프라인으로 열기
```

기본 설치에는 컴파일러(`rustc`), 빌드 도구(`cargo`), 표준 라이브러리, 포매터(`rustfmt`), 린터(`clippy`), 오프라인 문서가 들어 있습니다.

### 편집기 설정

Rust 코드를 편하게 작성하려면 편집기에 **rust-analyzer** 를 설치하십시오. VS Code, IntelliJ 계열(RustRover), Neovim, Helix, Zed 등 대부분의 편집기가 지원합니다. rust-analyzer는 타입 정보 표시, 자동 완성, 정의로 이동, 리팩터링, 그리고 저장할 때마다 오류 표시 기능을 제공합니다. 특히 변수 옆에 추론된 타입을 흐리게 보여 주는 인레이 힌트(inlay hint)는 Rust를 배우는 동안 큰 도움이 됩니다.

## 1.3 첫 프로그램과 rustc

전통에 따라 "Hello, world!"부터 시작합니다. 아무 디렉터리에서 `main.rs` 파일을 만들고 다음 내용을 입력합니다.

**예제 1-1** 첫 번째 Rust 프로그램 (`code/ch01-getting-started/examples/ex01_hello.rs`)

```rust
//! 예제 1-1: 첫 번째 Rust 프로그램.
//! 실행: cargo run -p ch01-getting-started --example ex01_hello

fn main() {
    println!("Hello, world!");
}
```

컴파일하고 실행합니다.

```bash
rustc main.rs
./main          # 윈도우에서는 .\main.exe
```

```text
Hello, world!
```

세 줄짜리 프로그램이지만 살펴볼 것이 몇 가지 있습니다.

- `fn main()`은 프로그램의 **진입점(entry point)** 입니다. 실행 파일은 항상 `main` 함수에서 시작합니다. 함수 정의는 `fn` 키워드로 시작하며, 본문은 중괄호로 감쌉니다.
- `println!`의 느낌표는 이것이 함수가 아니라 **매크로(macro)** 라는 표시입니다. 매크로는 컴파일 시간에 다른 코드로 펼쳐지는 코드입니다. `println!`이 매크로인 이유는 인수의 개수와 서식을 컴파일 시간에 검사하기 위해서입니다. 함수로는 그렇게 할 수 없습니다. 매크로를 직접 만드는 법은 24장과 29장에서 다룹니다.
- 문장은 세미콜론으로 끝납니다. 세미콜론의 의미는 3장에서 생각보다 중요하다는 것을 알게 됩니다.
- 들여쓰기는 공백 네 칸이 표준입니다. 직접 맞출 필요는 없습니다. `rustfmt`가 맞춰 줍니다.

`rustc`는 컴파일러를 직접 호출하는 방법입니다. 파일 하나짜리 실험에는 충분하지만, 실제 프로젝트에서는 거의 쓰지 않습니다. 의존성 관리, 여러 파일 컴파일, 테스트 실행을 모두 맡아 주는 **Cargo** 가 있기 때문입니다.

## 1.4 Cargo 프로젝트의 구조

Cargo는 Rust의 빌드 시스템이자 패키지 관리자입니다. 새 프로젝트를 만들어 봅시다.

```bash
cargo new hello
cd hello
```

```text
    Creating binary (application) `hello` package
```

Cargo는 다음 구조를 만듭니다.

```text
hello/
├── .git/          # Git 저장소 (이미 저장소 안이라면 만들지 않음)
├── .gitignore     # target/ 디렉터리를 무시하도록 설정됨
├── Cargo.toml     # 패키지 설정 파일
└── src/
    └── main.rs    # Hello, world! 코드가 들어 있음
```

`Cargo.toml`은 TOML 형식의 **매니페스트(manifest)** 입니다.

```toml
[package]
name = "hello"
version = "0.1.0"
edition = "2024"

[dependencies]
```

`[package]` 절은 패키지의 이름, 버전, 에디션(1.6절)을 정하고, `[dependencies]` 절에는 이 패키지가 쓰는 외부 라이브러리를 적습니다.

Rust에서 컴파일의 단위를 **크레이트(crate)** 라고 부르고, 하나 이상의 크레이트와 `Cargo.toml`을 묶은 것을 **패키지(package)** 라고 부릅니다. `src/main.rs`가 있으면 실행 파일을 만드는 바이너리 크레이트(binary crate)가, `src/lib.rs`가 있으면 다른 코드가 가져다 쓰는 라이브러리 크레이트(library crate)가 됩니다. 라이브러리 패키지는 `cargo new --lib 이름`으로 만듭니다. 크레이트와 모듈 체계는 19장에서 자세히 다룹니다.

### 의존성 추가하기

외부 라이브러리는 [crates.io](https://crates.io)라는 공개 저장소에서 가져옵니다. 예를 들어 난수를 만드는 `rand` 크레이트를 추가하려면 다음 명령을 실행합니다.

```bash
cargo add rand
```

`Cargo.toml`의 `[dependencies]` 절에 `rand = "0.9"` 같은 줄이 추가되고, 다음 빌드 때 Cargo가 크레이트를 내려받아 함께 컴파일합니다. 버전 문자열 `"0.9"`는 "0.9.x 중 가장 최신의 호환 버전"이라는 뜻입니다. 이 규칙(시맨틱 버저닝)과 의존성 관리는 19장에서 다룹니다.

이 책의 예제는 특별한 이유가 없는 한 외부 크레이트를 쓰지 않습니다. 표준 라이브러리만으로 무엇을 할 수 있는지 먼저 아는 것이 생태계를 잘 쓰는 데도 도움이 되기 때문입니다.

### Cargo.lock

처음 빌드하면 `Cargo.lock` 파일이 생깁니다. 이 파일에는 실제로 선택된 의존성의 **정확한** 버전이 기록됩니다. `Cargo.toml`이 "0.9.x면 된다"는 허용 범위라면, `Cargo.lock`은 "지금 0.9.2를 쓰고 있다"는 기록입니다. 덕분에 다른 사람이나 CI 서버가 빌드해도 같은 버전으로 빌드됩니다. 이 파일은 Cargo가 관리하므로 직접 편집하지 말고, 버전 관리 시스템에 커밋하십시오. 의존성을 허용 범위 안에서 최신으로 올리려면 `cargo update`를 실행합니다.

## 1.5 빌드, 실행, 검사

Cargo의 주요 명령은 다음과 같습니다.

| 명령 | 하는 일 |
|---|---|
| `cargo build` | 디버그 빌드. 결과는 `target/debug/` |
| `cargo run` | 빌드한 뒤 실행 |
| `cargo check` | 실행 파일을 만들지 않고 컴파일 오류만 검사. 가장 빠름 |
| `cargo build --release` | 최적화 빌드. 결과는 `target/release/` |
| `cargo test` | 테스트 실행(20장) |
| `cargo fmt` | 표준 스타일로 코드 정리 |
| `cargo clippy` | 흔한 실수와 개선점을 알려 주는 린터 실행 |
| `cargo doc --open` | 프로젝트와 의존성의 문서를 만들어 브라우저로 열기 |

`hello` 디렉터리에서 `cargo run`을 실행해 봅시다.

```text
   Compiling hello v0.1.0 (/home/user/hello)
    Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.17s
     Running `target/debug/hello`
Hello, world!
```

**디버그 빌드와 릴리스 빌드.** `cargo build`는 컴파일이 빠르고 디버깅 정보가 담긴 `dev` 프로필로 빌드합니다. 최적화를 하지 않기 때문에 실행 속도는 느립니다. 성능을 측정하거나 배포할 때는 반드시 `--release`를 붙이십시오. 두 빌드의 실행 속도는 열 배 이상 차이 날 수 있습니다. 두 프로필은 성능 외에도 차이가 하나 있는데, 정수 오버플로를 검사하는지 여부입니다. 이것은 2장에서 다룹니다.

**`cargo check`를 자주 쓰십시오.** 코드를 작성하는 동안에는 실행 파일이 필요 없고, 컴파일되는지만 알면 될 때가 많습니다. `cargo check`는 코드 생성 단계를 건너뛰므로 `cargo build`보다 훨씬 빠릅니다. rust-analyzer도 내부적으로 이와 비슷한 검사를 합니다.

**`cargo fmt`와 `cargo clippy`는 습관으로.** Rust 생태계는 코드 스타일을 두고 논쟁하지 않습니다. 모두 `rustfmt`의 결과를 따르기 때문입니다. `clippy`는 700개가 넘는 규칙으로 버그 가능성, 성능 문제, 관용적이지 않은 코드를 찾아 줍니다. 커밋하기 전에 두 명령을 실행하는 습관을 들이면 코드 리뷰에서 지적받을 일이 크게 줄어듭니다.

## 1.6 println!과 표준 입력

앞으로 모든 예제에서 출력을 쓸 것이므로 `println!`의 서식 문법을 정리해 둡시다. 이 문법은 `format!`(문자열 만들기), `print!`(줄바꿈 없이 출력), `eprintln!`(표준 오류로 출력)에서 똑같이 쓰입니다.

**예제 1-2** println!의 서식 지정 (`code/ch01-getting-started/examples/ex02_formatting.rs`)

```rust
//! 예제 1-2: println!의 서식 지정.
//! 실행: cargo run -p ch01-getting-started --example ex02_formatting

fn main() {
    let name = "Ferris";
    let age = 8;
    let pi = 3.14159265;

    // Positional, named and inline arguments
    println!("{} is {} years old", name, age);
    println!("{0} likes {1}; {1} likes {0}", "Rust", "Ferris");
    println!("{who} says {what}", who = name, what = "hello");
    println!("{name} is {age} years old"); // inline (Rust 1.58+)

    // Width, alignment and fill
    println!("[{:>8}]", "right");
    println!("[{:<8}]", "left");
    println!("[{:^8}]", "mid");
    println!("[{:*^8}]", "mid");
    println!("[{:08.3}]", pi); // zero-pad to width 8, 3 decimals

    // Number bases
    println!("{0} = {0:b} (bin) = {0:o} (oct) = {0:x} (hex) = {0:#x}", 255);

    // Debug formatting
    let point = (3, -7);
    let list = ["a", "b"];
    println!("{point:?} {list:?}");
    println!("{list:#?}");

    // Escaping braces
    println!("{{literal braces}} and {}", "a value");

    // Standard error and building strings
    eprintln!("this goes to stderr");
    let s = format!("{name}-{age:03}");
    println!("{s}");
}
```

```text
Ferris is 8 years old
Rust likes Ferris; Ferris likes Rust
Ferris says hello
Ferris is 8 years old
[   right]
[left    ]
[  mid   ]
[**mid***]
[0003.142]
255 = 11111111 (bin) = 377 (oct) = ff (hex) = 0xff
(3, -7) ["a", "b"]
[
    "a",
    "b",
]
{literal braces} and a value
this goes to stderr
Ferris-008
```

서식 지정자의 일반형은 `{인수:채움 정렬 너비.정밀도 종류}`입니다. 자주 쓰는 형태를 표로 정리합니다.

| 형태 | 의미 | 예 → 결과 |
|---|---|---|
| `{}` | 다음 인수, 사용자용 표시(`Display`) | `"{}", 5` → `5` |
| `{0}`, `{1}` | 위치로 지정 | `"{1}{0}", 'a', 'b'` → `ba` |
| `{name}` | 이름으로 지정하거나 같은 이름의 변수를 바로 사용 | `"{x}"` |
| `{:?}` | 개발자용 표시(`Debug`) | `"{:?}", "hi"` → `"hi"` |
| `{:#?}` | 줄을 나눠 보기 좋게 표시한 `Debug` | 중첩 구조를 볼 때 |
| `{:>8}`, `{:<8}`, `{:^8}` | 너비 8칸에 오른쪽, 왼쪽, 가운데 정렬 | `[   right]` |
| `{:*^8}` | `*`로 채우며 가운데 정렬 | `[**mid***]` |
| `{:.3}` | 소수점 아래 3자리 | `3.142` |
| `{:08.3}` | 0으로 채운 너비 8, 소수점 아래 3자리 | `0003.142` |
| `{:b}`, `{:o}`, `{:x}`, `{:X}` | 2진, 8진, 16진(소문자, 대문자) | `ff` |
| `{:#x}`, `{:#b}` | 접두사(`0x`, `0b`) 포함 | `0xff` |
| `{{`, `}}` | 중괄호 문자 자체 | `{` |

중괄호 안에 변수 이름을 바로 쓰는 `{name}` 형태는 Rust 1.58부터 쓸 수 있으며, 이 책에서 가장 많이 쓰는 형태입니다. 다만 `{x.len()}`이나 `{user.name}`처럼 표현식이나 필드 접근은 쓸 수 없으므로, 그런 경우에는 `{}`와 인수를 따로 씁니다.

`Display`(`{}`)와 `Debug`(`{:?}`)의 차이도 기억해 두십시오. `Display`는 최종 사용자에게 보여 줄 형태이고 타입마다 직접 구현해야 합니다. `Debug`는 개발자가 값의 구조를 확인하기 위한 형태이고 `#[derive(Debug)]`로 자동으로 만들 수 있습니다. 튜플과 배열은 `Display`를 구현하지 않으므로 `{:?}`로만 출력할 수 있습니다. 두 트레이트는 7장과 12장에서 직접 구현합니다.

### 표준 입력에서 읽기

이번에는 사용자에게 입력을 받아 봅시다.

**예제 1-3** 표준 입력에서 한 줄 읽기 (`code/ch01-getting-started/examples/ex03_greet.rs`)

```rust
//! 예제 1-3: 표준 입력에서 한 줄 읽기.
//! 실행: echo Ferris | cargo run -p ch01-getting-started --example ex03_greet

use std::io;

fn main() {
    println!("What is your name?");

    let mut input = String::new();
    io::stdin()
        .read_line(&mut input)
        .expect("failed to read from stdin");

    let name = input.trim();
    if name.is_empty() {
        println!("Hello, stranger!");
    } else {
        println!("Hello, {name}! Your name has {} characters.", name.chars().count());
    }
}
```

```text
$ echo Ferris | cargo run -q -p ch01-getting-started --example ex03_greet
What is your name?
Hello, Ferris! Your name has 6 characters.
```

아직 배우지 않은 문법이 여럿 등장하지만, 흐름만 이해하면 충분합니다.

- `use std::io;`는 표준 라이브러리의 `io` 모듈을 현재 범위로 가져옵니다(19장).
- `let mut input = String::new();`는 비어 있는 가변 문자열을 만듭니다. `mut`은 2장, `String`은 4장과 10장에서 다룹니다.
- `read_line(&mut input)`은 한 줄을 읽어 `input` 끝에 덧붙입니다. `&mut`은 "이 변수를 수정할 수 있게 빌려준다"는 뜻으로, 5장의 주제입니다.
- `read_line`은 실패할 수 있는 작업이므로 `Result`라는 값을 돌려줍니다. `.expect("...")`는 실패하면 메시지와 함께 프로그램을 멈추고, 성공하면 결과를 꺼냅니다. 이 방식은 예제에서는 간편하지만 실제 프로그램에서는 오류를 제대로 처리해야 합니다(9장).
- 읽은 줄에는 끝에 줄바꿈 문자가 붙어 있으므로 `trim()`으로 앞뒤 공백을 잘라 냅니다.
- `name.chars().count()`는 바이트 수가 아니라 **문자** 수를 셉니다. `name.len()`은 바이트 수를 돌려주는데, 한글처럼 UTF-8에서 여러 바이트를 차지하는 문자에서는 두 값이 다릅니다. 이 차이는 5장과 10장에서 다시 만납니다.

## 1.7 에디션과 릴리스 주기

Rust는 **6주마다** 새 안정 버전을 냅니다. 1.84, 1.85, 1.86처럼 마이너 버전이 올라가며, 새 버전은 이전 버전으로 작성된 코드를 그대로 컴파일하는 것을 원칙으로 합니다. `rustup update`로 언제든 최신 버전을 받을 수 있고, 업데이트 때문에 코드가 깨질 걱정은 거의 하지 않아도 됩니다.

그런데 언어를 개선하다 보면 하위 호환성을 깨야 하는 변경이 필요할 때가 있습니다. 예를 들어 새 키워드(`async`, `await`)를 추가하면 그 단어를 변수 이름으로 쓰던 코드가 깨집니다. Rust는 이 문제를 **에디션(edition)** 으로 해결합니다.

| 에디션 | 안정화 | 주요 변화의 예 |
|---|---|---|
| 2015 | Rust 1.0 | 최초 에디션 |
| 2018 | Rust 1.31 | 모듈 경로 단순화, `async`/`await` 키워드 예약 |
| 2021 | Rust 1.56 | 클로저의 필드 단위 캡처, 배열의 `IntoIterator` |
| 2024 | Rust 1.85 | `impl Trait` 캡처 규칙 개선, `unsafe extern` 블록, 임시 값 해제 시점 조정 |

에디션의 핵심 성질은 다음 세 가지입니다.

- 에디션은 **크레이트마다** 정합니다(`Cargo.toml`의 `edition` 필드). 2015 에디션 크레이트와 2024 에디션 크레이트를 한 프로그램에서 함께 쓸 수 있습니다.
- 에디션은 3년 주기로 나오며, 하위 호환성을 깨는 변경은 새 에디션을 선택한 크레이트에만 적용됩니다.
- `cargo fix --edition`이 기존 코드를 새 에디션으로 대부분 자동 변환해 줍니다.

이 책은 2024 에디션을 기준으로 합니다. `cargo new`로 만든 프로젝트는 자동으로 최신 에디션을 사용합니다. 인터넷에서 찾은 예제가 컴파일되지 않는다면, 그 예제가 오래된 에디션을 가정하고 있는지 확인해 보십시오. 에디션마다 달라지는 동작은 해당 내용을 다루는 장에서 따로 표시합니다.

## 1.8 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch01-getting-started/src/mistakes.rs`의 문서 테스트로 검증됩니다. 4장에서 오류 메시지의 구조를 자세히 해설하지만, 처음부터 메시지를 끝까지 읽는 습관을 들이는 것이 좋습니다.

### 실수 1: println 뒤의 느낌표를 빠뜨림 (E0423)

```rust,compile_fail
fn main() {
    println("Hello");
}
```

```text
error[E0423]: expected function, found macro `println`
 --> src/main.rs:2:5
  |
2 |     println("Hello");
  |     ^^^^^^^ not a function
  |
help: use `!` to invoke the macro
  |
2 |     println!("Hello");
  |            +
```

컴파일러는 `println`이 함수가 아니라 매크로라는 것을 알고 정확한 수정 방법을 제안합니다. `help:` 아래의 `+` 표시는 "이 위치에 이 문자를 추가하라"는 뜻입니다.

### 실수 2: 서식 문자열과 인수의 개수가 다름

```rust,compile_fail
fn main() {
    let name = "Ferris";
    println!("{} is {} years old", name);
}
```

```text
error: 2 positional arguments in format string, but there is 1 argument
 --> src/main.rs:3:15
  |
3 |     println!("{} is {} years old", name);
  |               ^^    ^^             ----
```

다른 많은 언어에서는 이런 실수가 실행 중에 드러나거나 이상한 출력으로 이어집니다. Rust에서는 `println!`이 매크로이기 때문에 **컴파일 시간에** 서식 문자열을 분석해 오류를 냅니다. 이 오류에는 `E` 번호가 없습니다. 매크로가 직접 만든 오류이기 때문입니다.

### 실수 3: 세미콜론을 빠뜨림

```rust,compile_fail
fn main() {
    let x = 5
    println!("{x}");
}
```

```text
error: expected `;`, found `println`
 --> src/main.rs:2:14
  |
2 |     let x = 5
  |              ^ help: add `;` here
3 |     println!("{x}");
  |     ------- unexpected token
```

문법 오류(parse error)는 컴파일러가 코드의 구조를 읽는 단계에서 발생하므로, 이 오류를 고치기 전에는 다른 오류가 보고되지 않습니다. 문법 오류를 고쳤더니 갑자기 오류가 여러 개 나타나는 것은 정상입니다. 컴파일이 다음 단계로 진행했다는 뜻입니다.

### 실수 4: 작은따옴표로 문자열을 씀

```rust,compile_fail
fn main() {
    println!('Hello');
}
```

```text
error: character literal may only contain one codepoint
 --> src/main.rs:2:14
  |
2 |     println!('Hello');
  |              ^^^^^^^
  |
help: if you meant to write a string literal, use double quotes
  |
2 -     println!('Hello');
2 +     println!("Hello");
  |
```

Python이나 JavaScript와 달리 Rust에서 작은따옴표와 큰따옴표는 다른 타입입니다. `'a'`는 문자 하나(`char`), `"a"`는 문자열(`&str`)입니다(2장). `help:`의 `-`와 `+` 줄은 "이 줄을 저 줄로 바꾸라"는 뜻입니다.

### 실수 5: 링커를 찾을 수 없음

새로 설치한 리눅스에서 첫 빌드를 하면 대략 다음과 같은 오류를 만날 수 있습니다.

```text
error: linker `cc` not found
  |
  = note: No such file or directory (os error 2)
```

코드의 문제가 아니라 1.2절에서 설명한 C 도구 모음이 없다는 뜻입니다. `build-essential`(데비안 계열)이나 `gcc`(페도라 계열)를 설치하면 해결됩니다. 윈도우에서 비슷한 오류(`link.exe` not found)가 나면 Visual Studio Build Tools를 설치하십시오.

### 실수 6: 프로젝트 밖에서 cargo 명령 실행

```text
error: could not find `Cargo.toml` in `/home/user` or any parent directory
```

Cargo 명령은 현재 디렉터리나 그 상위 디렉터리에서 `Cargo.toml`을 찾습니다. `cargo new`로 프로젝트를 만든 뒤 `cd`로 그 디렉터리에 들어가는 것을 잊었을 때 흔히 보는 메시지입니다.

## 1.9 설계 관점: 도구가 강제하는 일관성

이 장에서 설치한 도구들은 Rust 문화의 중요한 부분을 보여 줍니다. Rust 생태계에서는 **빌드 시스템, 패키지 관리자, 포매터, 린터, 테스트 러너, 문서 생성기가 모두 하나의 공식 도구 상자에 들어 있습니다.** C++ 프로젝트를 시작할 때 CMake와 Bazel, Conan과 vcpkg 사이에서 고민하던 시간이 Rust에서는 필요 없습니다.

이 일관성은 개인의 생산성 이상의 의미를 가집니다.

- **어떤 Rust 프로젝트든 같은 방식으로 빌드됩니다.** 처음 보는 오픈 소스 저장소도 `cargo build`와 `cargo test`면 됩니다.
- **코드 리뷰가 스타일이 아니라 내용에 집중합니다.** `cargo fmt`가 스타일 논쟁을 없애기 때문입니다.
- **문서가 코드와 함께 삽니다.** crates.io에 올라간 모든 크레이트의 문서는 [docs.rs](https://docs.rs)에서 같은 형식으로 볼 수 있습니다.

프로젝트를 시작할 때 다음 세 가지를 CI(지속적 통합)에 넣는 것을 권합니다. `cargo fmt --check`(스타일 검사), `cargo clippy -- -D warnings`(경고를 오류로 취급), `cargo test`. 이 책의 예제 워크스페이스도 이 기준을 통과합니다.

### 문서와 도움을 찾는 곳

| 자료 | 용도 |
|---|---|
| `rustup doc --std` 또는 doc.rust-lang.org/std | 표준 라이브러리 레퍼런스. 가장 자주 보게 될 문서 |
| `rustc --explain E0382` | 오류 코드의 자세한 설명과 예제 |
| docs.rs | crates.io에 있는 모든 크레이트의 문서 |
| 『The Rust Programming Language』 | 공식 입문서. 한국어 번역판이 있음 |
| 『Rust by Example』 | 예제 중심의 공식 자료 |
| users.rust-lang.org | 공식 사용자 포럼 |

## 요약

- Rust는 가비지 컬렉터 없이 메모리 안전성을 보장하며, 성능, 신뢰성, 생산성을 함께 목표로 하는 언어다.
- rustup으로 툴체인을 설치하고 관리한다. 기본 채널은 `stable`이며, 리눅스와 윈도우에서는 링커(C 도구 모음, MSVC 빌드 도구)가 따로 필요하다.
- Cargo는 빌드 시스템이자 패키지 관리자다. `cargo new`, `check`, `build`, `run`, `test`, `fmt`, `clippy`, `doc`을 주로 쓴다.
- `Cargo.toml`은 패키지 설정과 의존성의 허용 범위를, `Cargo.lock`은 실제로 선택된 정확한 버전을 기록한다.
- 디버그 빌드는 빠르게 컴파일되지만 느리게 실행된다. 성능을 측정할 때는 `--release`를 쓴다.
- `println!`은 매크로이며 서식 문자열을 컴파일 시간에 검사한다. `{}`는 `Display`, `{:?}`는 `Debug` 형식이다.
- Rust는 6주마다 새 버전을, 3년마다 새 에디션을 낸다. 에디션은 크레이트마다 정하며 서로 섞어 쓸 수 있다.

## 퀴즈

**문제 1.** 다음 중 `cargo check`에 대한 설명으로 옳은 것은 무엇일까요?

1. 테스트를 실행한다.
2. 실행 파일을 만들지 않고 컴파일 오류만 검사하므로 `cargo build`보다 빠르다.
3. 코드 스타일을 검사한다.
4. 의존성을 최신 버전으로 업데이트한다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 1번은 `cargo test`, 3번은 `cargo fmt --check`나 `cargo clippy`, 4번은 `cargo update`의 설명입니다.

</details>

**문제 2.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let lang = "Rust";
    let year = 2015;
    println!("{lang} 1.0 was released in {year}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `Rust 1.0 was released in 2015`입니다. 중괄호 안에 범위 안의 변수 이름을 바로 쓸 수 있습니다(Rust 1.58 이상).

</details>

**문제 3.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let numbers = [1, 2, 3];
    println!("{}", numbers);
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다** (`E0277`). 배열은 `Display`를 구현하지 않으므로 `{}`로 출력할 수 없습니다. `{:?}`나 `{numbers:?}`를 쓰면 `[1, 2, 3]`이 출력됩니다. 컴파일러는 이 경우 `{:?}`를 쓰라고 제안합니다.

</details>

**문제 4.** `println!("[{:>6.2}]", 3.14159)`의 출력은 무엇일까요?

1. `[3.14  ]`
2. `[  3.14]`
3. `[3.14159]`
4. `[003.14]`

<details>
<summary>정답 보기</summary>

**2번**입니다. 너비 6칸에 오른쪽 정렬(`>`), 소수점 아래 2자리(`.2`)입니다. `3.14`는 4글자이므로 왼쪽에 공백 두 칸이 채워집니다. 4번처럼 0으로 채우려면 `{:06.2}`라고 써야 합니다.

</details>

**문제 5.** 2018 에디션으로 작성된 라이브러리 크레이트를 2024 에디션 프로젝트에서 의존성으로 쓸 수 있을까요?

<details>
<summary>정답 보기</summary>

**쓸 수 있습니다.** 에디션은 크레이트마다 정해지며, 각 크레이트는 자기 에디션의 규칙으로 컴파일됩니다. 서로 다른 에디션의 크레이트를 한 프로그램에서 자유롭게 섞어 쓸 수 있는 것이 에디션 체계의 핵심입니다.

</details>

**문제 6.** `Cargo.lock` 파일에 대한 설명으로 옳지 **않은** 것은 무엇일까요?

1. 실제로 선택된 의존성의 정확한 버전을 기록한다.
2. 다른 환경에서도 같은 버전으로 빌드되게 해 준다.
3. 의존성을 추가할 때 직접 편집해야 한다.
4. `cargo update`를 실행하면 허용 범위 안에서 갱신된다.

<details>
<summary>정답 보기</summary>

**3번**입니다. 의존성은 `Cargo.toml`에 추가하며(`cargo add` 명령을 쓰면 편합니다), `Cargo.lock`은 Cargo가 자동으로 관리합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch01-getting-started/src/solutions.rs`에 있습니다. 정답 파일은 테스트하기 쉽도록 출력하는 대신 `format!`으로 문자열을 돌려주는 함수로 작성했습니다.

### 연습 문제 1: 첫 프로젝트

`cargo new`로 `about-me` 프로젝트를 만들고, 자기 이름과 좋아하는 프로그래밍 언어를 출력하도록 고치십시오. 그다음 다음 명령을 차례로 실행하고, 각 명령이 무엇을 출력하는지, `target/` 디렉터리에 무엇이 생기는지 관찰하십시오.

`cargo check` → `cargo build` → `cargo run` → `cargo build --release` → `cargo fmt` → `cargo clippy`

<details>
<summary>정답 보기</summary>

정답은 각자 다르지만 관찰할 점은 같습니다.

- `cargo check`는 `target/debug/`에 실행 파일을 만들지 않습니다. 검사 결과만 저장합니다.
- `cargo build`는 `target/debug/about-me`(윈도우는 `about-me.exe`)를 만듭니다.
- `cargo run`은 이미 빌드되어 있고 코드가 바뀌지 않았다면 컴파일을 건너뛰고 바로 실행합니다.
- `cargo build --release`는 `target/release/` 아래에 따로 빌드합니다. 디버그 빌드와 결과물이 섞이지 않습니다.
- `cargo fmt`는 코드가 이미 표준 스타일이면 아무것도 출력하지 않습니다. 일부러 들여쓰기를 망가뜨린 뒤 다시 실행해 보십시오.
- `cargo clippy`는 문제가 없으면 경고 없이 끝납니다.

</details>

### 연습 문제 2: 고정 폭 표

상품 이름, 수량, 가격을 받아 다음 형식의 표 한 줄을 만드십시오. 이름은 왼쪽 정렬 10칸, 수량은 오른쪽 정렬 5칸, 가격은 소수점 아래 둘째 자리까지 오른쪽 정렬 10칸입니다.

```text
|apple     |    3|      1.50|
|watermelon|   12|     12.35|
```

<details>
<summary>정답 보기</summary>

```rust
fn table_row(name: &str, qty: u32, price: f64) -> String {
    format!("|{name:<10}|{qty:>5}|{price:>10.2}|")
}

fn main() {
    println!("{}", table_row("apple", 3, 1.5));
    println!("{}", table_row("watermelon", 12, 12.345));
}
```

정렬, 너비, 정밀도를 한 지정자 안에 함께 쓸 수 있습니다. 이름이 10글자보다 길면 잘리지 않고 표가 밀린다는 점에 주의하십시오. 서식 지정자의 너비는 최소 너비입니다.

</details>

### 연습 문제 3: 진법 변환

0~255 사이의 정수를 받아 `5 = 00000101 = 0x05`처럼 10진수, 8자리로 0을 채운 2진수, 두 자리 16진수(접두사 포함)로 보여 주는 문자열을 만드십시오.

**힌트**: `#` 플래그를 쓰면 접두사 `0x`도 너비에 포함됩니다.

<details>
<summary>정답 보기</summary>

```rust
fn bases(n: u8) -> String {
    format!("{n} = {n:08b} = {n:#04x}")
}

fn main() {
    println!("{}", bases(5));   // 5 = 00000101 = 0x05
    println!("{}", bases(255)); // 255 = 11111111 = 0xff
}
```

`{n:#04x}`에서 너비 4는 접두사 `0x` 두 글자를 포함한 값이므로, 숫자 부분은 두 자리가 됩니다.

</details>

### 연습 문제 4: 인사 프로그램 다듬기

예제 1-3을 고쳐, 이름을 입력하지 않고 엔터만 누르면 `Hello, stranger!`를, 이름을 입력하면 `Hello, 이름!`을 출력하는 함수를 따로 만드십시오. 입력 줄 끝의 줄바꿈과 앞뒤 공백은 무시해야 합니다. 그리고 `"  Ferris \n"`처럼 공백이 섞인 입력으로 결과를 확인해 보십시오.

<details>
<summary>정답 보기</summary>

```rust
fn greeting(line: &str) -> String {
    let name = line.trim();
    if name.is_empty() {
        String::from("Hello, stranger!")
    } else {
        format!("Hello, {name}!")
    }
}

fn main() {
    println!("{}", greeting("  Ferris \n")); // Hello, Ferris!
    println!("{}", greeting("\n"));          // Hello, stranger!
}
```

입력을 읽는 부분(`read_line`)과 입력을 처리하는 부분(`greeting`)을 나누었다는 점이 중요합니다. 처리하는 부분은 입력 장치 없이 바로 테스트할 수 있습니다. 정답 파일의 `greeting_trims_newline` 테스트가 그 예입니다. 입출력과 로직을 분리하는 이 습관은 6장 프로젝트의 설계로 이어집니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 1장 "Getting Started"
- 『The Cargo Book』: Cargo의 모든 기능에 대한 공식 문서. 특히 "Cargo Guide" 부분
- `std::fmt` 모듈 문서: 서식 지정 문법의 전체 명세
- 『The Rust Edition Guide』: 각 에디션에서 바뀐 내용과 이전 방법

다음 장에서는 변수와 기본 타입을 다룹니다. Rust의 변수가 기본적으로 불변이라는 점이 첫 번째 놀라움이 될 것입니다.
