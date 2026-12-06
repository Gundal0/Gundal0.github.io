---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch13-lifetimes/","dg-note-properties":{}}
---


# 13장 라이프타임

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 라이프타임 표기가 무엇을 표현하는지, 그리고 무엇을 표현하지 **않는지** 설명할 수 있다.
> - 참조를 돌려주는 함수에 알맞은 라이프타임 매개변수를 붙일 수 있다.
> - 라이프타임 생략 규칙 세 가지를 말하고, 표기가 필요한 경우를 판단할 수 있다.
> - 참조를 필드로 가지는 구조체를 정의하고, 그 메서드의 반환 라이프타임을 올바르게 정할 수 있다.
> - `&'static T`와 `T: 'static` 바운드의 차이를 설명할 수 있다.
> - 라이프타임 바운드(`T: 'a`, `'a: 'b`)와 공변성, 불변성을 기초 수준에서 이해한다.
> - 라이프타임 문제를 만났을 때 소유, 위치, 범위 축소 같은 설계로 피할 수 있다.

5장에서 우리는 함수가 참조를 돌려줄 수 있는 조건을 배웠습니다. "반환되는 참조는 매개변수로 받은 참조에서 나와야 한다." 그런데 매개변수가 두 개라면 어떻게 될까요? 컴파일러는 반환된 참조가 어느 쪽에서 나왔는지 어떻게 알까요? 이 질문의 답이 **라이프타임(lifetime)** 입니다.

라이프타임은 Rust에서 가장 낯선 개념으로 꼽힙니다. 다른 주류 언어에는 대응하는 것이 없기 때문입니다. 하지만 라이프타임은 새로운 규칙이 아니라, 5장의 차용 규칙 "참조는 항상 유효한 값을 가리켜야 한다"를 **함수와 구조체의 경계를 넘어** 검사하기 위한 표기일 뿐입니다. 이 장의 목표는 그 표기를 읽고 쓰는 법, 그리고 무엇보다 **라이프타임 표기가 필요 없게 설계하는 법**을 익히는 것입니다.

## 13.1 라이프타임은 무엇을 표현하는가

모든 참조에는 그 참조가 유효한 범위, 즉 라이프타임이 있습니다. 대부분의 경우 컴파일러가 알아서 추론하므로 우리는 의식하지 않았습니다. 5장의 NLL 분석이 그 추론의 일부입니다.

추론이 함수 안에서 끝날 때는 문제가 없습니다. 그러나 함수의 경계를 넘을 때는 정보가 필요합니다. 다음 함수를 봅시다.

```rust,ignore
fn longest(x: &str, y: &str) -> &str {
    if x.len() > y.len() { x } else { y }
}
```

이 함수는 컴파일되지 않습니다(13.8절 실수 1). 컴파일러는 함수를 **시그니처만 보고** 호출하는 쪽을 검사합니다(11장에서 제네릭이 그랬던 것처럼). 그런데 시그니처만으로는 반환된 `&str`이 `x`에서 왔는지 `y`에서 왔는지 알 수 없습니다. 그러면 호출하는 쪽에서 결과를 언제까지 쓸 수 있는지 판단할 수 없습니다. `x`가 해제되면 무효가 될까요, `y`가 해제되면 무효가 될까요?

**라이프타임 표기는 이 관계를 시그니처에 적는 방법입니다.**

```rust,ignore
fn longest<'a>(x: &'a str, y: &'a str) -> &'a str
```

`'a`는 **라이프타임 매개변수**입니다. 작은따옴표로 시작하고 보통 짧은 소문자 이름을 씁니다. 11장의 타입 매개변수처럼 함수 이름 뒤의 꺾쇠괄호에 선언하고, 참조 타입의 `&` 뒤에 붙입니다. 이 시그니처는 다음을 뜻합니다.

> 어떤 라이프타임 `'a`가 있어서, `x`와 `y`가 모두 적어도 `'a` 동안 유효하다면, 반환값도 `'a` 동안 유효하다.

호출하는 쪽에서 `'a`는 두 인수의 라이프타임 중 **더 짧은 쪽**이 됩니다. 따라서 반환된 참조는 두 인수가 모두 살아 있는 동안만 쓸 수 있습니다.

여기서 가장 중요한 점이 있습니다. **라이프타임 표기는 값이 얼마나 오래 사는지를 바꾸지 않습니다.** 값의 수명은 4장의 소유권 규칙(스코프)이 정합니다. 라이프타임 표기는 여러 참조의 수명 사이의 **관계**를 컴파일러에게 설명할 뿐이며, 컴파일러는 그 설명이 실제 코드와 일치하는지 검사합니다. 함수 본문이 시그니처와 다른 일을 하면(예: `'a`라고 약속하지 않은 참조를 돌려주면) 본문에서 오류가 나고, 호출하는 쪽이 약속을 어기면(결과를 너무 오래 쓰면) 호출하는 쪽에서 오류가 납니다.

## 13.2 함수 시그니처의 라이프타임

**예제 13-1** 라이프타임 매개변수가 필요한 함수 (`code/ch13-lifetimes/examples/ex01_longest.rs`)

```rust
//! 예제 13-1: 라이프타임 매개변수가 필요한 함수.
//! 실행: cargo run -p ch13-lifetimes --example ex01_longest

/// The returned reference lives as long as the *shorter* of the two inputs.
fn longest<'a>(x: &'a str, y: &'a str) -> &'a str {
    if x.len() >= y.len() { x } else { y }
}

/// Only `x` can be returned, so `y` needs no relation to the result.
fn first_or<'a>(x: &'a str, _y: &str) -> &'a str {
    x
}

fn main() {
    let a = String::from("a fairly long string");
    let result;
    {
        let b = String::from("short");
        // Fine: `result` is used while both `a` and `b` are alive.
        let inner = longest(&a, &b);
        println!("inside the block: {inner}");

        // `first_or` ties the result only to `a`, so it may outlive `b`.
        result = first_or(&a, &b);
    } // `b` is dropped here
    println!("after the block: {result}");
}
```

```text
inside the block: a fairly long string
after the block: a fairly long string
```

`longest`의 결과 `inner`는 `a`와 `b`가 모두 살아 있는 블록 안에서만 썼으므로 문제가 없습니다. 실제로는 `a`가 더 길어서 `a`를 돌려받았지만, 컴파일러는 실행 결과가 아니라 **시그니처**로 판단합니다. 시그니처가 "결과는 `x`나 `y` 중 하나에서 온다"고 말하므로, 결과를 블록 밖에서 쓰면 `b`가 해제된 뒤라서 컴파일되지 않습니다(13.8절 실수 2).

반면 `first_or<'a>(x: &'a str, _y: &str) -> &'a str`는 결과가 **`x`에만** 묶여 있다고 약속합니다. `y`에는 `'a`를 붙이지 않았으므로 `y`의 수명은 결과와 무관합니다. 그래서 `result = first_or(&a, &b)`는 `b`가 해제된 블록 밖에서도 쓸 수 있습니다. 시그니처를 정확하게 쓰면 호출하는 쪽의 자유가 늘어납니다.

이 예제에서 볼 수 있듯이 **라이프타임 매개변수는 함수 작성자가 내리는 설계 결정**입니다. "결과가 어느 입력을 빌리는가"를 정하는 것이고, 그 결정은 함수 본문이 실제로 하는 일과 일치해야 합니다. `first_or`의 본문이 `y`를 돌려줄 수도 있었다면 이 시그니처는 쓸 수 없습니다(13.8절 실수 3).

## 13.3 생략 규칙

1장부터 5장까지 우리는 `fn first_word(s: &str) -> &str`처럼 라이프타임 없이 참조를 돌려주는 함수를 여러 번 썼습니다. 그 함수들에 라이프타임 표기가 필요 없었던 이유는 **라이프타임 생략 규칙(lifetime elision rules)** 때문입니다. 초기 Rust에서는 모든 참조에 라이프타임을 적어야 했는데, 자주 쓰는 패턴은 컴파일러가 자동으로 채우도록 규칙을 정한 것입니다.

**예제 13-2** 라이프타임 생략 규칙 (`code/ch13-lifetimes/examples/ex02_elision.rs`)

```rust
//! 예제 13-2: 라이프타임 생략 규칙.
//! 실행: cargo run -p ch13-lifetimes --example ex02_elision

// Rule 2: one input reference -> the output gets its lifetime.
fn first_word(s: &str) -> &str {
    s.split_whitespace().next().unwrap_or("")
}
// ...is exactly the same as:
fn first_word_explicit<'a>(s: &'a str) -> &'a str {
    s.split_whitespace().next().unwrap_or("")
}

// Rule 1 alone: each input gets its own lifetime; no output reference, so nothing to infer.
fn same_length(a: &str, b: &str) -> bool {
    a.len() == b.len()
}

// Two inputs and an output: elision cannot decide, so we must write it.
fn pick<'a>(a: &'a str, b: &'a str, first: bool) -> &'a str {
    if first { a } else { b }
}

struct Document {
    title: String,
    body: String,
}

impl Document {
    // Rule 3: with &self, the output gets the lifetime of self.
    fn title(&self) -> &str {
        &self.title
    }

    // Even with another reference parameter, rule 3 still picks &self.
    fn body_or<'a>(&'a self, fallback: &'a str) -> &'a str {
        if self.body.is_empty() { fallback } else { &self.body }
    }
}

fn main() {
    println!("{} / {}", first_word("hello world"), first_word_explicit("  lifetimes rock"));
    println!("{}", same_length("abc", "xyz"));
    println!("{}", pick("left", "right", false));

    let doc = Document { title: String::from("Notes"), body: String::new() };
    println!("{}: {}", doc.title(), doc.body_or("(empty)"));
}
```

```text
hello / lifetimes
true
right
Notes: (empty)
```

규칙은 세 가지입니다. 컴파일러는 이 규칙을 차례로 적용하고, 그래도 반환값의 라이프타임이 정해지지 않으면 오류를 냅니다.

1. **입력의 참조마다 별도의 라이프타임을 붙인다.** `fn f(a: &str, b: &str)`는 `fn f<'a, 'b>(a: &'a str, b: &'b str)`가 된다.
2. **입력 라이프타임이 정확히 하나라면, 모든 출력 참조에 그것을 붙인다.** `fn first_word(s: &str) -> &str`는 `fn first_word<'a>(s: &'a str) -> &'a str`가 된다.
3. **입력 중 하나가 `&self`나 `&mut self`라면, 모든 출력 참조에 `self`의 라이프타임을 붙인다.**

| 시그니처 | 적용되는 규칙 | 결과 |
|---|---|---|
| `fn first_word(s: &str) -> &str` | 1, 2 | 출력은 `s`에 묶임 |
| `fn same_length(a: &str, b: &str) -> bool` | 1 | 출력에 참조가 없으므로 충분 |
| `fn pick(a: &str, b: &str) -> &str` | 1 | 입력이 둘이라 출력을 정할 수 없음 → **표기 필요** |
| `fn title(&self) -> &str` | 1, 3 | 출력은 `self`에 묶임 |
| `fn body_or(&self, fallback: &str) -> &str` | 1, 3 | 출력은 `self`에 묶임 (`fallback`은 아님!) |

마지막 줄에 주의하십시오. 규칙 3 때문에 `&self` 메서드의 반환 참조는 기본적으로 `self`에 묶입니다. `body_or`가 `fallback`을 돌려줄 수도 있다면, 생략된 시그니처는 거짓말이 되어 컴파일되지 않습니다. 예제처럼 `fn body_or<'a>(&'a self, fallback: &'a str) -> &'a str`로 둘 다 묶어야 합니다.

생략 규칙은 **추측이 아니라 기계적인 규칙**입니다. 규칙이 정한 결과가 함수의 실제 동작과 맞지 않으면 컴파일 오류가 납니다. 생략된 라이프타임이 무엇인지 헷갈릴 때는 규칙을 적용해 명시적인 형태로 바꿔 보십시오.

> **참고**: 라이프타임을 적어야 하는데 이름을 짓기 번거로울 때는 `'_`(익명 라이프타임)를 쓸 수 있습니다. `fn tokens(s: &str) -> Vec<Token<'_>>`는 "`Token`이 빌리는 라이프타임은 생략 규칙대로 정해진다"는 뜻입니다. 구조체 타입에 라이프타임이 있다는 사실을 시그니처에서 드러내 주므로, 2018 에디션부터 `Token<'_>`처럼 적는 것이 권장됩니다(연습 문제 4).

## 13.4 구조체 안의 참조

지금까지 구조체는 모든 필드를 소유했습니다. 구조체가 참조를 필드로 가질 수도 있는데, 그러면 구조체 정의에 라이프타임 매개변수가 필요합니다.

**예제 13-3** 참조를 담는 구조체 (`code/ch13-lifetimes/examples/ex03_struct_refs.rs`)

```rust
//! 예제 13-3: 참조를 담는 구조체.
//! 실행: cargo run -p ch13-lifetimes --example ex03_struct_refs

/// Borrows its text from somewhere else; cannot outlive that text.
#[derive(Debug)]
struct Highlight<'a> {
    text: &'a str,
    line: usize,
}

/// A zero-copy tokenizer: every token is a slice of the original input.
struct Tokenizer<'a> {
    rest: &'a str,
}

impl<'a> Tokenizer<'a> {
    fn new(input: &'a str) -> Self {
        Tokenizer { rest: input }
    }

    /// Returns `&'a str`, not `&str`: tokens borrow the *input*, not the tokenizer.
    fn next_token(&mut self) -> Option<&'a str> {
        let trimmed = self.rest.trim_start();
        if trimmed.is_empty() {
            return None;
        }
        let end = trimmed.find(char::is_whitespace).unwrap_or(trimmed.len());
        let (token, rest) = trimmed.split_at(end);
        self.rest = rest;
        Some(token)
    }
}

fn find_lines<'a>(text: &'a str, needle: &str) -> Vec<Highlight<'a>> {
    let mut found = Vec::new();
    for (i, line) in text.lines().enumerate() {
        if line.contains(needle) {
            found.push(Highlight { text: line, line: i + 1 });
        }
    }
    found
}

fn main() {
    let poem = String::from("roses are red\nviolets are blue\nrust is fast\nand so are you");
    for h in find_lines(&poem, "are") {
        println!("{:>2}: {}", h.line, h.text);
    }

    let mut tok = Tokenizer::new("  let x =  42 ;");
    let first = tok.next_token();
    let second = tok.next_token(); // fine: `first` borrows the input, not `tok`
    let mut rest = Vec::new();
    while let Some(t) = tok.next_token() {
        rest.push(t);
    }
    println!("{first:?} {second:?} {rest:?}");
}
```

```text
 1: roses are red
 2: violets are blue
 4: and so are you
Some("let") Some("x") ["=", "42", ";"]
```

`struct Highlight<'a> { text: &'a str, line: usize }`는 "`Highlight`는 `'a` 동안 유효한 문자열을 빌린다. 따라서 `Highlight` 자체도 `'a`보다 오래 살 수 없다"는 뜻입니다. 이 구조체는 원문 텍스트를 복사하지 않으므로 가볍지만, 원문이 살아 있는 동안만 쓸 수 있습니다(13.8절 실수 4).

`find_lines<'a>(text: &'a str, needle: &str) -> Vec<Highlight<'a>>`의 시그니처는 결과가 `text`를 빌리고 `needle`과는 무관하다는 것을 정확히 표현합니다. 검색어는 검색이 끝나면 버려도 되지만, 결과는 원문이 살아 있는 동안 계속 쓸 수 있습니다.

### Tokenizer: 누구를 빌리는가

`Tokenizer<'a>`는 이 장에서 가장 중요한 예입니다. `next_token`의 시그니처를 보십시오.

```rust,ignore
fn next_token(&mut self) -> Option<&'a str>
```

생략 규칙 3을 따랐다면 `-> Option<&str>`는 `&mut self`의 라이프타임에 묶였을 것입니다. 그러면 반환된 토큰을 쥐고 있는 동안 `tokenizer`가 가변으로 빌려진 상태로 남아, `next_token`을 다시 호출할 수 없습니다. 첫 번째 토큰을 들고 두 번째 토큰을 얻는 `let first = tok.next_token(); let second = tok.next_token();`이 컴파일되지 않는 것입니다.

하지만 토큰은 토크나이저가 아니라 **원래 입력 문자열**의 일부입니다. 그래서 `&'a str`, 즉 구조체가 빌리고 있는 입력의 라이프타임 `'a`로 명시했습니다. 이제 토큰은 토크나이저의 차용과 무관하게, 입력이 살아 있는 동안 자유롭게 쓸 수 있습니다.

이처럼 **"반환되는 참조가 진짜로 빌리는 것은 무엇인가?"** 를 묻는 것이 라이프타임 설계의 핵심입니다. 생략 규칙의 기본값이 항상 정답은 아니며, 특히 `&mut self` 메서드에서 기본값이 너무 보수적인 경우가 많습니다(13.8절 실수 5).

`impl<'a> Tokenizer<'a>`처럼 라이프타임 매개변수가 있는 타입의 `impl` 블록에서도 11장의 제네릭과 같은 규칙으로 매개변수를 선언합니다.

## 13.5 'static의 두 가지 의미

`'static`은 특별한 라이프타임 이름입니다. 그런데 이 이름은 서로 관련은 있지만 **다른 두 가지 상황**에서 쓰이므로 혼동하기 쉽습니다.

**예제 13-4** 'static의 두 가지 의미 (`code/ch13-lifetimes/examples/ex04_static.rs`)

```rust
//! 예제 13-4: 'static의 두 가지 의미.
//! 실행: cargo run -p ch13-lifetimes --example ex04_static

use std::fmt::Debug;
use std::thread;

// Meaning 1: a reference that is valid for the entire program.
static GREETING: &str = "hello"; // string literals live in the binary
fn version() -> &'static str {
    "1.0.0"
}

// Meaning 2: a *bound* `T: 'static` means "T holds no short-lived borrows".
// Owned types such as String and Vec<i32> satisfy it, even though they are freed later.
fn keep_forever<T: Debug + 'static>(value: T) -> Box<dyn Debug> {
    Box::new(value)
}

fn main() {
    println!("{GREETING} {}", version());

    let owned = String::from("owned data");
    let boxed = keep_forever(owned); // String: 'static, so this works
    println!("{boxed:?}");
    let boxed_vec = keep_forever(vec![1, 2, 3]);
    println!("{boxed_vec:?}");

    // thread::spawn requires 'static closures: move ownership in.
    let name = String::from("worker");
    let handle = thread::spawn(move || format!("{name} done"));
    println!("{}", handle.join().unwrap());

    // Box::leak turns an owned value into a &'static reference (the memory is never freed).
    let leaked: &'static str = Box::leak(String::from("leaked config").into_boxed_str());
    println!("{leaked}");
}
```

```text
hello 1.0.0
"owned data"
[1, 2, 3]
worker done
leaked config
```

**의미 1: `&'static T`, 프로그램 전체 동안 유효한 참조.** 문자열 리터럴(`&'static str`)과 `static` 변수의 참조가 여기에 해당합니다. 데이터가 실행 파일 안에 들어 있어서 프로그램이 끝날 때까지 사라지지 않습니다. `Box::leak`으로 힙 데이터를 의도적으로 해제하지 않고 `&'static` 참조를 얻을 수도 있습니다. 프로그램 시작 시 한 번 읽는 설정처럼, 끝까지 쓰이는 데이터에만 쓰십시오.

**의미 2: `T: 'static` 바운드, 짧게 사는 참조를 담고 있지 않은 타입.** `keep_forever<T: Debug + 'static>`이 받는 `String`과 `Vec<i32>`는 언젠가 해제되는데도 이 바운드를 만족합니다. **`T: 'static`은 "`T`가 영원히 산다"가 아니라 "`T`가 원한다면 영원히 살 수 있다", 즉 `T` 안에 `'static`이 아닌 참조가 없다는 뜻이기 때문입니다.** 소유한 데이터만으로 이루어진 타입은 모두 `'static`입니다. 반면 `&'a str`(`'a`가 `'static`이 아닌 경우)을 담은 `Highlight<'a>`는 `'static`이 아닙니다.

이 바운드가 가장 자주 나오는 곳이 `thread::spawn`입니다. 새 스레드는 그것을 만든 함수보다 오래 살 수 있으므로, 스레드에 넘기는 클로저는 `'static`이어야 합니다. 그래서 예제에서 `move` 클로저로 `name`의 **소유권을 넘겼습니다.** 빌려서 넘기려 하면 `E0373` 오류가 납니다(13.8절 실수 6). 23장의 `tokio::spawn`도 같은 요구를 합니다.

> **주의**: 라이프타임 오류를 만났을 때 `'static`을 붙여 해결하려는 유혹을 조심하십시오. 컴파일러가 `'static`을 제안하더라도(5장 실수 6에서 보았듯이), 대부분의 경우 올바른 해결책은 소유한 값을 쓰거나 라이프타임 관계를 바르게 표현하는 것입니다. `'static`은 "이 데이터는 정말로 끝까지 산다" 또는 "이 타입은 아무것도 빌리지 않는다"는 뜻일 때만 쓰십시오.

## 13.6 라이프타임 바운드와 분산 입문

### 라이프타임 바운드

라이프타임에도 11장의 트레이트 바운드처럼 관계를 지정할 수 있습니다.

- **`'long: 'short`**: "`'long`은 `'short`보다 오래 산다(outlives)". 
- **`T: 'a`**: "`T` 안의 모든 참조는 `'a`보다 오래 산다".

**예제 13-5** 라이프타임 바운드와 분산 맛보기 (`code/ch13-lifetimes/examples/ex05_variance.rs`)

```rust
//! 예제 13-5: 라이프타임 바운드와 분산 맛보기.
//! 실행: cargo run -p ch13-lifetimes --example ex05_variance

use std::fmt::Display;

/// `T: 'a` : everything inside T must outlive 'a, because we hold &'a T.
struct Labeled<'a, T: Display + 'a> {
    label: &'a str,
    value: &'a T,
}

impl<'a, T: Display> Labeled<'a, T> {
    fn render(&self) -> String {
        format!("{} = {}", self.label, self.value)
    }
}

/// 'long: 'short reads "'long outlives 'short".
fn shorten<'short, 'long: 'short>(s: &'long str) -> &'short str {
    s // a longer-lived reference can be used where a shorter one is expected
}

fn print_both<'a>(a: &'a str, b: &'a str) {
    println!("{a} | {b}");
}

fn main() {
    let n = 42;
    let l = Labeled { label: "answer", value: &n };
    println!("{}", l.render());

    // Covariance: &'static str is accepted where &'a str is needed.
    let local = String::from("local");
    print_both("static literal", &local); // 'a shrinks to fit the shorter one
    println!("{}", shorten("works"));
}
```

```text
answer = 42
static literal | local
works
```

`Labeled<'a, T: Display + 'a>`는 `&'a T`를 담습니다. `T` 안에 `'a`보다 짧은 참조가 있다면, `&'a T`가 가리키는 값이 `'a`가 끝나기 전에 무효가 될 수 있습니다. `T: 'a` 바운드가 그것을 막습니다. 실제로는 `&'a T`라는 필드 타입에서 컴파일러가 이 바운드를 추론해 주므로 대개 생략할 수 있지만, 의미를 알아 두면 오류 메시지를 읽기 쉬워집니다.

### 공변성

`print_both<'a>(a: &'a str, b: &'a str)`에 `&'static str`인 리터럴과 짧게 사는 `&local`을 함께 넘길 수 있었습니다. 두 인수의 라이프타임이 다른데 어떻게 하나의 `'a`가 되었을까요?

**더 오래 사는 참조는 더 짧게 사는 참조가 필요한 곳에 쓸 수 있기 때문입니다.** `&'static str`은 `&'a str`이 필요한 어디에든 쓸 수 있습니다. 더 오래 유효하다는 것은 더 강한 약속이기 때문입니다. 이 성질을 **공변성(covariance)** 이라고 부릅니다. `&'a T`는 `'a`에 대해 공변적이고, 그래서 컴파일러는 `'a`를 두 인수 중 짧은 쪽으로 정할 수 있습니다. `shorten` 함수가 이 관계를 명시적으로 보여 줍니다.

### 불변성: &mut의 함정

그런데 `&mut`에서는 이 유연함이 사라집니다. 다음 코드는 컴파일되지 않습니다.

```rust,compile_fail
fn assign<'a>(target: &mut &'a str, value: &'a str) {
    *target = value;
}

fn main() {
    let mut s: &'static str = "static";
    {
        let local = String::from("local");
        assign(&mut s, &local);
    }
    println!("{s}");
}
```

```text
error[E0597]: `local` does not live long enough
 --> src/main.rs:8:24
  |
5 |     let mut s: &'static str = "static";
  |                ------------ type annotation requires that `local` is borrowed for `'static`
6 |     {
7 |         let local = String::from("local");
  |             ----- binding `local` declared here
8 |         assign(&mut s, &local);
  |                        ^^^^^^ borrowed value does not live long enough
9 |     }
  |     - `local` dropped here while still borrowed
```

만약 컴파일러가 `&mut &'static str`을 `&mut &'short str`로 줄여 주었다면, `assign`이 짧게 사는 `&local`을 `s`에 써 넣을 수 있고, 블록이 끝난 뒤 `println!("{s}")`가 해제된 메모리를 읽게 됩니다. 그래서 `&mut T`는 `T`에 대해 **불변(invariant)** 입니다. `T`의 라이프타임을 늘리지도 줄이지도 않습니다. 메시지의 첫 줄 "type annotation requires that `local` is borrowed for `'static`"이 정확히 이것을 말합니다. `s`의 타입이 `&'static str`이고 불변성 때문에 `'a`가 `'static`으로 고정되므로, `&local`도 `'static` 동안 유효해야 한다는 것입니다.

분산(variance)은 22장과 27장에서 `PhantomData`와 `unsafe` 코드를 다룰 때 다시 깊게 다룹니다. 지금은 "공유 참조는 유연하고, 가변 참조는 엄격하다"는 직관을 기억하면 충분합니다. 5장의 "공유 XOR 가변" 규칙과 같은 정신입니다.

## 13.7 차용 검사기와 다투지 않는 설계

라이프타임 매개변수가 많아질수록 코드는 읽기 어려워지고, 수정할 때마다 차용 오류가 연쇄적으로 생깁니다. 숙련된 Rust 개발자는 라이프타임을 능숙하게 쓰는 만큼이나 **라이프타임이 필요 없게 설계하는** 데 능숙합니다.

**예제 13-6** 라이프타임과 싸우지 않는 설계: 참조 대신 위치나 소유한 값 (`code/ch13-lifetimes/examples/ex06_design.rs`)

```rust
//! 예제 13-6: 라이프타임과 싸우지 않는 설계 - 참조 대신 위치나 소유한 값.
//! 실행: cargo run -p ch13-lifetimes --example ex06_design

use std::ops::Range;

/// Option A: borrow the source. Light, but the index cannot outlive the text.
struct BorrowedIndex<'a> {
    words: Vec<&'a str>,
}

/// Option B: store positions. Owns nothing borrowed, so it has no lifetime parameter.
struct SpanIndex {
    spans: Vec<Range<usize>>,
}

impl SpanIndex {
    fn build(text: &str) -> Self {
        let mut spans = Vec::new();
        let mut start = None;
        for (i, c) in text.char_indices() {
            match (c.is_whitespace(), start) {
                (false, None) => start = Some(i),
                (true, Some(s)) => {
                    spans.push(s..i);
                    start = None;
                }
                _ => {}
            }
        }
        if let Some(s) = start {
            spans.push(s..text.len());
        }
        SpanIndex { spans }
    }

    /// The text is passed back in when needed.
    fn word<'t>(&self, text: &'t str, i: usize) -> Option<&'t str> {
        self.spans.get(i).map(|r| &text[r.clone()])
    }
}

/// Option C: own the data. Simplest to use; costs a copy.
struct OwnedIndex {
    words: Vec<String>,
}

fn main() {
    let text = String::from("lifetimes are about relationships");

    let borrowed = BorrowedIndex { words: text.split_whitespace().collect() };
    println!("borrowed: {:?}", borrowed.words);

    let spans = SpanIndex::build(&text);
    println!("span 2 = {:?} -> {:?}", spans.spans[2], spans.word(&text, 2));

    let owned = OwnedIndex { words: text.split_whitespace().map(String::from).collect() };
    drop(text); // only the owned index survives this
    println!("owned: {:?}", owned.words);
}
```

```text
borrowed: ["lifetimes", "are", "about", "relationships"]
span 2 = 14..19 -> Some("about")
owned: ["lifetimes", "are", "about", "relationships"]
```

같은 "단어 색인"을 세 가지 방식으로 만들었습니다.

| 방식 | 라이프타임 | 비용 | 원문이 사라지면 | 적합한 곳 |
|---|---|---|---|---|
| A. 원문을 빌림 (`Vec<&'a str>`) | 있음 | 가장 적음 | 쓸 수 없음 | 짧게 쓰고 버리는 분석 결과 |
| B. 위치를 저장 (`Vec<Range<usize>>`) | 없음 | 적음 | 위치만 남음 | 원문과 색인을 따로 보관해야 할 때 |
| C. 데이터를 소유 (`Vec<String>`) | 없음 | 복사 비용 | 그대로 쓸 수 있음 | 오래 보관, 다른 스레드로 전달 |

방식 B의 `SpanIndex`는 원문을 빌리지 않고 단어의 **바이트 범위**만 저장합니다. 그래서 라이프타임 매개변수가 없고, 원문과 따로 저장하거나 옮길 수 있습니다. 단어 자체가 필요할 때는 `word(&text, i)`처럼 원문을 다시 넘겨받아 그 순간에만 빌립니다. 5장과 10장의 설계 관점에서 말한 "참조 대신 인덱스"를 적용한 것입니다.

차용 검사기와 다투고 있다면 다음 순서로 생각해 보십시오.

1. **참조를 더 짧게 쓸 수 있는가?** 참조를 구조체에 저장하지 말고, 필요한 함수에 인수로 넘기는 방식으로 바꿀 수 있는지 보십시오. 참조는 함수 호출 동안만 빌리는 용도에 가장 잘 맞습니다.
2. **소유할 수 있는가?** 데이터가 작거나 복사 비용이 문제가 되지 않는다면 `String`, `Vec<T>`로 소유하십시오. 가장 단순한 해법이며, 대개 충분히 빠릅니다.
3. **위치나 키로 표현할 수 있는가?** 큰 데이터를 한곳에 두고 나머지는 인덱스, 범위, ID로 가리키는 방식은 Rust에서 매우 흔합니다.
4. **공유 소유가 필요한가?** 정말로 여러 곳이 같은 데이터를 소유해야 한다면 17장의 `Rc`와 `Arc`를 씁니다.
5. 위의 방법이 맞지 않을 때, **라이프타임 매개변수로 관계를 정확히 표현합니다.** 토크나이저나 파서처럼 성능을 위해 복사 없이 입력을 빌려야 하는 경우가 여기에 해당합니다.

> **참고**: 12장에서 예고했듯이, 2024 에디션에서는 반환 위치의 `impl Trait`가 함수의 모든 라이프타임 매개변수를 캡처합니다. 예를 들어 `fn words(s: &str) -> impl Iterator<Item = &str>`의 반환값은 `s`를 빌린 것으로 간주됩니다. 반대로 어떤 라이프타임도 캡처하지 않는다고 명시하려면 `impl Iterator<Item = u32> + use<>`처럼 `use<..>` 문법을 씁니다(Rust 1.82).

## 13.8 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch13-lifetimes/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 반환할 참조의 출처를 알 수 없음 (E0106)

```rust,compile_fail
fn longest(x: &str, y: &str) -> &str {
    if x.len() > y.len() { x } else { y }
}
```

```text
error[E0106]: missing lifetime specifier
 --> src/lib.rs:1:33
  |
1 | fn longest(x: &str, y: &str) -> &str {
  |               ----     ----     ^ expected named lifetime parameter
  |
  = help: this function's return type contains a borrowed value, but the signature does not say whether it is borrowed from `x` or `y`
help: consider introducing a named lifetime parameter
  |
1 | fn longest<'a>(x: &'a str, y: &'a str) -> &'a str {
  |           ++++     ++          ++          ++
```

5장 실수 6과 같은 오류 코드지만 `help`의 설명이 다릅니다. 이번에는 빌려 올 곳이 **둘 있어서** 어느 쪽인지 정해야 한다는 것입니다. 생략 규칙 2가 적용되지 않는 경우입니다. 컴파일러의 제안대로 두 입력과 출력을 같은 `'a`로 묶는 것이 이 함수에 맞는 답입니다. 다만 13.2절의 `first_or`처럼 결과가 한쪽에서만 온다면 그쪽에만 붙이는 편이 더 정확합니다.

### 실수 2: 결과가 짧은 쪽 입력보다 오래 쓰임 (E0597)

```rust,compile_fail
fn longest<'a>(x: &'a str, y: &'a str) -> &'a str {
    if x.len() > y.len() { x } else { y }
}

fn main() {
    let a = String::from("long string");
    let result;
    {
        let b = String::from("xyz");
        result = longest(&a, &b);
    }
    println!("{result}");
}
```

```text
error[E0597]: `b` does not live long enough
  --> src/main.rs:10:30
   |
 9 |         let b = String::from("xyz");
   |             - binding `b` declared here
10 |         result = longest(&a, &b);
   |                              ^^ borrowed value does not live long enough
11 |     }
   |     - `b` dropped here while still borrowed
12 |     println!("{result}");
   |                ------ borrow later used here
```

이 프로그램을 실행하면 실제로는 `a`가 반환되므로 안전할 것입니다. 하지만 컴파일러는 실행 결과가 아니라 시그니처로 판단합니다. 시그니처가 "결과는 `b`일 수도 있다"고 말하므로, `b`가 해제된 뒤 `result`를 쓰는 것을 막습니다. 메시지의 네 지점(선언, 차용, 해제, 나중의 사용)이 5장에서 배운 차용 오류의 구조와 같습니다. 결과를 블록 안에서만 쓰거나, `b`를 블록 밖으로 옮기거나, 결과를 `to_string()`으로 소유하면 해결됩니다.

### 실수 3: 시그니처가 약속하지 않은 참조를 반환 (E0621)

```rust,compile_fail
fn first_or<'a>(x: &'a str, y: &str) -> &'a str {
    if x.is_empty() { y } else { x }
}
```

```text
error[E0621]: explicit lifetime required in the type of `y`
 --> src/lib.rs:2:23
  |
2 |     if x.is_empty() { y } else { x }
  |                       ^ lifetime `'a` required
  |
help: add explicit lifetime `'a` to the type of `y`
  |
1 | fn first_or<'a>(x: &'a str, y: &'a str) -> &'a str {
  |                                 ++
```

실수 2와 반대 방향의 오류입니다. 이번에는 **함수 본문**이 시그니처의 약속을 어겼습니다. 시그니처는 결과가 `x`에만 묶인다고 했는데, 본문이 `y`를 돌려줄 수 있습니다. 컴파일러는 본문을 시그니처에 맞추라고 합니다. 이 함수가 정말 `y`를 돌려줄 수 있어야 한다면 `y`에도 `'a`를 붙여야 하고, 그러면 호출하는 쪽은 결과를 `y`가 살아 있는 동안만 쓸 수 있게 됩니다. 시그니처의 정확함과 호출하는 쪽의 자유는 맞바꾸는 관계입니다.

### 실수 4: 구조체가 빌린 값보다 오래 삶 (E0597)

```rust,compile_fail
struct Holder<'a> { text: &'a str }

fn main() {
    let h;
    {
        let s = String::from("temporary");
        h = Holder { text: &s };
    }
    println!("{}", h.text);
}
```

이 코드는 실수 2와 같은 `E0597` 오류("`s` does not live long enough")를 냅니다. 참조를 담은 구조체는 그 참조처럼 취급되므로, 빌린 값보다 오래 쓸 수 없습니다. 구조체가 원문보다 오래 살아야 한다면 13.7절의 방식 B나 C로 바꾸십시오.

### 실수 5: &mut self에서 나온 참조를 쥔 채 다른 메서드 호출 (E0502)

```rust,compile_fail
struct Cache { items: Vec<String> }

impl Cache {
    fn get_or_insert(&mut self, s: &str) -> &String {
        self.items.push(s.to_string());
        self.items.last().unwrap()
    }
    fn len(&self) -> usize { self.items.len() }
}

fn main() {
    let mut c = Cache { items: Vec::new() };
    let first = c.get_or_insert("a");
    println!("{} {}", c.len(), first);
}
```

```text
error[E0502]: cannot borrow `c` as immutable because it is also borrowed as mutable
  --> src/main.rs:14:23
   |
13 |     let first = c.get_or_insert("a");
   |                 - mutable borrow occurs here
14 |     println!("{} {}", c.len(), first);
   |                       ^        ----- mutable borrow later used here
   |                       |
   |                       immutable borrow occurs here
```

Rust를 쓰다 보면 반드시 만나는 오류입니다. 생략 규칙 3에 따라 `get_or_insert`의 반환 참조는 `&mut self`의 라이프타임에 묶입니다. 즉 `first`가 살아 있는 동안 `c`는 **가변으로 빌려진 상태**로 간주됩니다. 메서드가 끝났는데도 말입니다. 그래서 `c.len()`처럼 읽기만 하는 메서드도 호출할 수 없습니다.

이 경우에는 생략 규칙이 틀린 것이 아니라 실제로 안전하지 않을 수 있기 때문에 막는 것입니다. 반환된 참조는 `self.items` 안의 원소를 가리키고, 컴파일러는 `get_or_insert`가 `&mut self`로 무엇을 했는지 시그니처 이상은 모릅니다. 해결책은 다음 중 하나입니다.

- **순서를 바꿉니다.** `let n = c.len();`을 먼저 하고, 그 뒤에 `first`를 얻습니다.
- **필요한 것만 복사해 둡니다.** 참조 대신 `c.get_or_insert("a").clone()`이나 길이 같은 값을 받습니다.
- **API를 나눕니다.** "넣기"(`&mut self`, 아무것도 돌려주지 않거나 인덱스를 돌려줌)와 "읽기"(`&self`, 참조를 돌려줌)를 별도 메서드로 만들면, 읽기 결과는 공유 차용에만 묶입니다. 10장의 엔트리 API가 하나의 메서드로 두 일을 하면서도 쓰기 편한 것은, 반환된 가변 참조로 바로 수정하는 용도로 설계되었기 때문입니다.

### 실수 6: 'static이 필요한 곳에 빌린 값 (E0373)

```rust,compile_fail
fn main() {
    let name = String::from("worker");
    let handle = std::thread::spawn(|| println!("{name}"));
    handle.join().unwrap();
}
```

```text
error[E0373]: closure may outlive the current function, but it borrows `name`, which is owned by the current function
 --> src/main.rs:3:37
  |
3 |     let handle = std::thread::spawn(|| println!("{name}"));
  |                                     ^^            ---- `name` is borrowed here
  |                                     |
  |                                     may outlive borrowed value `name`
  |
note: function requires argument type to outlive `'static`
 --> src/main.rs:3:18
  |
3 |     let handle = std::thread::spawn(|| println!("{name}"));
  |                  ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
help: to force the closure to take ownership of `name` (and any other referenced variables), use the `move` keyword
  |
3 |     let handle = std::thread::spawn(move || println!("{name}"));
  |                                     ++++
```

13.5절의 `T: 'static` 바운드가 실제로 작동하는 모습입니다. `note`가 `spawn`이 `'static`을 요구한다고 알려 주고, `help`가 `move`로 소유권을 넘기라고 제안합니다. `join()`으로 스레드가 끝날 때까지 기다리는데도 빌릴 수 없는 이유는, `spawn`의 시그니처만으로는 그 사실을 알 수 없기 때문입니다. 스레드가 끝나기 전에 원래 함수가 돌아가지 않는다는 것을 보장하는 **범위 스레드(scoped thread)** 를 쓰면 빌릴 수 있는데, 18장에서 다룹니다.

## 13.9 설계 관점: 라이프타임은 관계의 문서다

이 장의 내용을 설계의 언어로 정리합니다.

**라이프타임 매개변수는 API 문서다.** `fn find_lines<'a>(text: &'a str, needle: &str) -> Vec<Highlight<'a>>`는 주석 없이도 "결과는 원문을 빌리고, 검색어는 빌리지 않는다"고 말합니다. 다른 언어에서는 문서에 "반환된 객체는 원본 버퍼가 해제된 뒤 쓰면 안 된다"고 적고 사용자가 지키기를 바라야 했지만, Rust에서는 컴파일러가 지켜 줍니다.

**정확한 시그니처가 사용자를 자유롭게 한다.** 결과가 실제로 빌리는 것에만 라이프타임을 묶으십시오. `first_or`의 `y`나 `Tokenizer::next_token`의 `'a`처럼, 불필요하게 넓은 묶음을 풀어 주면 호출하는 쪽의 코드가 훨씬 자연스러워집니다.

**공개 API에서 라이프타임이 있는 타입은 신중하게.** `Highlight<'a>` 같은 타입은 원문과 함께 다녀야 하므로 구조체에 저장하거나, 다른 스레드로 보내거나, 함수에서 돌려주기 어렵습니다. 라이브러리의 핵심 타입이 라이프타임 매개변수를 가지면 그 제약이 사용자 코드 전체로 퍼집니다. 성능이 중요한 내부나 짧게 쓰고 버리는 뷰(view) 타입에는 빌리는 설계를, 오래 보관할 데이터에는 소유하는 설계를 쓰십시오. 많은 라이브러리가 두 버전을 모두 제공합니다. 표준 라이브러리의 `&str`과 `String`, `&Path`와 `PathBuf`가 그 예입니다.

**라이프타임 오류는 설계의 신호다.** 같은 코드에서 라이프타임 오류가 반복된다면, 대개 데이터의 소유 구조가 실제 사용 패턴과 맞지 않는다는 뜻입니다. `'static`을 붙이거나 `clone()`을 흩뿌리기 전에 13.7절의 질문들을 던져 보십시오.

## 요약

- 라이프타임은 참조가 유효한 범위다. 라이프타임 표기는 값의 수명을 바꾸지 않고, 여러 참조의 수명 사이의 **관계**를 시그니처에 적는다.
- `fn longest<'a>(x: &'a str, y: &'a str) -> &'a str`는 결과가 두 입력이 모두 살아 있는 동안 유효하다는 뜻이다. 컴파일러는 본문이 이 약속을 지키는지, 호출하는 쪽이 이 약속 안에서 결과를 쓰는지 검사한다.
- 생략 규칙: 입력 참조마다 라이프타임을 붙이고, 입력이 하나면 출력에 그것을, `&self`가 있으면 출력에 `self`의 것을 붙인다. 그래도 정해지지 않으면 표기가 필요하다.
- 참조를 담은 구조체는 라이프타임 매개변수가 필요하며 빌린 값보다 오래 살 수 없다. 메서드의 반환 참조가 실제로 무엇을 빌리는지(`self`인가, 구조체가 빌린 원문인가)를 정확히 표현해야 한다.
- `&'static T`는 프로그램 전체 동안 유효한 참조다. `T: 'static` 바운드는 `T`가 짧은 참조를 담고 있지 않다는 뜻이며, 소유한 타입은 모두 만족한다. `thread::spawn`이 이 바운드를 요구한다.
- `'a: 'b`는 "`'a`가 `'b`보다 오래 산다", `T: 'a`는 "`T` 안의 참조가 `'a`보다 오래 산다"는 바운드다. `&'a T`는 공변적이라 긴 라이프타임을 짧은 곳에 쓸 수 있지만, `&mut T`는 `T`에 대해 불변이다.
- 라이프타임 문제는 참조를 짧게 쓰거나, 소유하거나, 위치와 키로 표현하는 설계로 피할 수 있다.

## 퀴즈

**문제 1.** 다음 시그니처들 중 라이프타임 표기 **없이** 컴파일되는 것은 무엇일까요?

1. `fn f(a: &str, b: &str) -> &str`
2. `fn f(a: &str, b: usize) -> &str`
3. `fn f() -> &str`
4. `fn f(a: String) -> &str`

<details>
<summary>정답 보기</summary>

**2번**입니다. 입력 참조가 `a` 하나뿐이므로 생략 규칙 2에 따라 출력이 `a`에 묶입니다. 1번은 입력 참조가 둘이라 정할 수 없고, 3번과 4번은 입력 참조가 없어서 출력이 빌릴 곳이 없습니다(4번의 `String`은 소유한 값이므로 함수가 끝나면 해제됩니다).

</details>

**문제 2.** 다음 메서드의 생략된 라이프타임을 명시하면 어떻게 될까요?

```rust,ignore
impl Config {
    fn get(&self, key: &str) -> &str { /* ... */ }
}
```

<details>
<summary>정답 보기</summary>

`fn get<'a, 'b>(&'a self, key: &'b str) -> &'a str`입니다. 규칙 1로 각 입력에 별도의 라이프타임이 붙고, 규칙 3으로 출력에 `self`의 라이프타임이 붙습니다. 따라서 반환값은 `key`와 무관하게 `Config`가 살아 있는 동안 쓸 수 있고, 본문에서 `key`를 돌려주면 컴파일 오류가 납니다.

</details>

**문제 3.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let s1 = String::from("abcd");
    let result;
    {
        let s2 = "xyz";
        result = longest(&s1, s2);
    }
    println!("{result}");
}
```

(`longest`는 13.2절의 `fn longest<'a>(x: &'a str, y: &'a str) -> &'a str`입니다.)

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** `s2`는 블록 안에서 선언되었지만, 그 값은 문자열 리터럴(`&'static str`)이므로 가리키는 데이터는 프로그램 끝까지 유효합니다. 블록이 끝날 때 사라지는 것은 변수 `s2`(참조 자체)일 뿐, 참조가 가리키는 데이터가 아닙니다. 실수 2와 비교하면, 그때의 `b`는 블록 안에서 만든 `String`이었습니다.

</details>

**문제 4.** 다음 중 `T: 'static` 바운드를 만족하는 타입은 무엇일까요? (모두 고르십시오.)

1. `String`
2. `&'static str`
3. `Vec<&'a str>` (`'a`는 함수 안의 지역 라이프타임)
4. `Box<i32>`

<details>
<summary>정답 보기</summary>

**1, 2, 4번**입니다. 소유한 데이터만 담은 타입(`String`, `Box<i32>`)과 `'static` 참조는 바운드를 만족합니다. 3번은 짧게 사는 참조를 담고 있으므로 만족하지 않습니다.

</details>

**문제 5.** `Tokenizer::next_token`의 반환 타입을 `Option<&'a str>`가 아니라 생략 규칙에 맡겨 `Option<&str>`로 쓰면 어떤 일이 생길까요?

<details>
<summary>정답 보기</summary>

반환된 토큰이 `&mut self`의 라이프타임에 묶이므로, 토큰을 쥐고 있는 동안 토크나이저가 가변으로 빌려진 상태가 됩니다. 그래서 `let first = tok.next_token(); let second = tok.next_token();`처럼 첫 토큰을 쓰면서 다음 토큰을 얻을 수 없게 됩니다(`E0499`). 토큰은 토크나이저가 아니라 입력을 빌린 것이므로 `'a`로 명시하는 것이 정확합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch13-lifetimes/src/solutions.rs`에 있습니다.

### 연습 문제 1: 공통 접두사

두 문자열의 공통 접두사를 돌려주는 `common_prefix`를 작성하십시오. 결과는 첫 번째 문자열의 일부를 가리키는 슬라이스여야 하고, **두 번째 문자열이 해제된 뒤에도** 쓸 수 있어야 합니다. 한글처럼 여러 바이트를 차지하는 문자도 올바르게 처리해야 합니다.

<details>
<summary>정답 보기</summary>

```rust
fn common_prefix<'a>(a: &'a str, b: &str) -> &'a str {
    let mut end = 0;
    for ((i, ca), cb) in a.char_indices().zip(b.chars()) {
        if ca != cb {
            break;
        }
        end = i + ca.len_utf8();
    }
    &a[..end]
}
```

결과는 `a`의 일부이므로 `'a`를 `a`와 출력에만 붙였습니다. 두 입력과 출력을 모두 같은 `'a`로 묶어도 컴파일되지만, 그러면 `b`가 해제된 뒤 결과를 쓸 수 없게 됩니다. 정답 파일의 테스트가 그 경우를 확인합니다.

문자 단위로 비교하고, 끝 위치는 `char_indices`의 바이트 위치에 문자의 바이트 길이를 더해 계산하므로 `&a[..end]`가 항상 문자 경계에서 잘립니다. `"한국어"`와 `"한글"`의 공통 접두사는 `"한"`(3바이트)입니다.

</details>

### 연습 문제 2: 생략 규칙으로 충분한 함수

`"key = value"` 한 줄을 받아 앞뒤 공백을 제거한 키와 값을 `Option<(&str, &str)>`로 돌려주는 `split_kv`를 작성하십시오. 라이프타임 표기 없이 작성하고, 생략 규칙이 어떤 시그니처를 만들어 내는지 명시적인 형태로 적어 보십시오.

<details>
<summary>정답 보기</summary>

```rust
fn split_kv(line: &str) -> Option<(&str, &str)> {
    let (k, v) = line.split_once('=')?;
    Some((k.trim(), v.trim()))
}
```

생략 규칙이 만드는 시그니처는 `fn split_kv<'a>(line: &'a str) -> Option<(&'a str, &'a str)>`입니다. 입력 참조가 하나이므로 출력의 모든 참조(튜플 안의 두 개 모두)가 그것에 묶입니다. `split_once`와 `trim`이 모두 입력의 일부를 돌려주므로 할당이 전혀 없습니다.

</details>

### 연습 문제 3: 줄 단위 뷰

원문을 빌려 줄 단위로 접근하게 해 주는 `TextView<'a>`를 만드십시오. 생성할 때 각 줄의 시작 위치를 한 번 계산해 두고, `line(n)`(1부터 시작)은 그 줄의 슬라이스를 돌려줍니다. `\r\n` 줄바꿈도 처리해야 합니다. **반환된 줄은 뷰보다 오래 살 수 있어야 합니다.** 단어가 처음 나오는 줄을 찾는 `find(needle)`도 추가하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct TextView<'a> {
    source: &'a str,
    line_starts: Vec<usize>,
}

impl<'a> TextView<'a> {
    pub fn new(source: &'a str) -> Self {
        let mut line_starts = vec![0];
        for (i, b) in source.bytes().enumerate() {
            if b == b'\n' {
                line_starts.push(i + 1);
            }
        }
        TextView { source, line_starts }
    }

    pub fn line(&self, number: usize) -> Option<&'a str> {
        let start = *self.line_starts.get(number.checked_sub(1)?)?;
        let end = self.line_starts.get(number).map(|&s| s - 1).unwrap_or(self.source.len());
        let line = &self.source[start..end];
        Some(line.strip_suffix('\r').unwrap_or(line))
    }
}
```

`line`의 반환 타입이 `&'a str`, 즉 뷰가 빌린 **원문**의 라이프타임이라는 점이 핵심입니다. 생략 규칙에 맡겨 `&str`로 썼다면 반환된 줄이 `&self`에 묶여, 뷰를 버린 뒤에는 쓸 수 없었을 것입니다. 정답 파일의 테스트는 블록 안에서 만든 뷰로 찾은 줄을 블록 밖에서 쓰는 것으로 이를 확인합니다.

이 구조는 13.7절의 두 방식을 섞은 것입니다. 원문은 빌리되(방식 A), 줄의 경계는 위치로 저장합니다(방식 B). 줄 하나를 얻는 데 O(1)이고 복사가 없습니다. `number.checked_sub(1)?`은 줄 번호 0이 들어왔을 때 오버플로 대신 `None`을 돌려줍니다.

</details>

### 연습 문제 4 (도전): 빌리는 토큰과 소유하는 토큰

간단한 명령어 문법을 토큰으로 나누는 `tokenize(input: &str) -> Result<Vec<Token<'_>>, String>`을 작성하십시오.

- 공백으로 구분된 단어는 입력의 슬라이스를 빌리는 `Token::Word(&'a str)`.
- 정수로 파싱되는 단어는 `Token::Number(i64)`.
- 큰따옴표로 감싼 문자열은 `Token::Quoted(String)`. `\"`와 `\n` 같은 이스케이프를 처리하므로 입력을 빌릴 수 없다.
- 닫히지 않은 따옴표는 오류.

<details>
<summary>정답 보기</summary>

```rust,ignore
#[derive(Debug, PartialEq)]
pub enum Token<'a> {
    Word(&'a str),
    Number(i64),
    Quoted(String), // escapes were processed, so this cannot borrow
}
```

정답 파일의 `tokenize`는 `char_indices().peekable()`로 문자를 하나씩 보면서 단어의 시작과 끝 위치를 찾아 `&input[start..end]`로 빌리고, 따옴표 문자열은 이스케이프를 처리하며 새 `String`에 모읍니다.

이 연습 문제의 요점은 **하나의 열거형 안에서 빌리는 변형과 소유하는 변형이 공존할 수 있다**는 것입니다. 이스케이프가 있는 문자열은 결과가 입력의 어느 연속된 부분과도 같지 않으므로 빌릴 수 없지만, 일반 단어는 빌려서 복사를 피합니다. 10장의 `Cow`가 이 생각을 일반화한 타입입니다. `Quoted`를 `Cow<'a, str>`로 바꾸면 이스케이프가 없는 따옴표 문자열은 빌리고, 있을 때만 소유하게 만들 수 있습니다. 직접 바꿔 보십시오.

반환 타입의 `Token<'_>`는 13.3절에서 말한 익명 라이프타임입니다. 생략 규칙에 따라 `input`의 라이프타임이 들어가며, 타입에 라이프타임이 있다는 사실을 시그니처에서 드러내 줍니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 10.3절 "Validating References with Lifetimes"
- 『The Rustonomicon』의 "Lifetimes", "Subtyping and Variance": 이 장의 13.6절을 정식으로 다룹니다. 27장을 읽기 전에 미리 보아도 좋습니다.
- "Common Rust Lifetime Misconceptions"(pretzelhammer): `T: 'static`의 의미를 비롯해, 라이프타임에 대한 흔한 오해 열 가지를 예제로 바로잡는 글

다음 장에서는 2부에서 배운 구조체, 열거형, 오류 처리, 컬렉션, 제네릭, 트레이트를 모두 동원해 6장의 할 일 프로그램을 다시 설계합니다.
