---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch24-declarative-macros/","dg-note-properties":{}}
---


# 24장 선언적 매크로

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 매크로가 함수와 어떻게 다른지, 그리고 언제 매크로가 필요한지 설명할 수 있다.
> - `macro_rules!`로 여러 갈래를 가진 매크로를 작성하고, 프래그먼트 지정자로 입력을 해석할 수 있다.
> - 반복(`$(...)*`, `$(...),+`, `$(...)?`)으로 가변 길이 입력을 처리하고 코드를 생성할 수 있다.
> - 위생성이 어떤 이름을 보호하고 어떤 이름은 보호하지 않는지 설명할 수 있다.
> - `#[macro_export]`와 `$crate`로 다른 크레이트에서 쓸 수 있는 매크로를 만들 수 있다.
> - 재귀 매크로와 TT 먼처로 작은 DSL을 만들 수 있다.
> - 매크로의 오류 메시지를 읽고, `compile_error!`와 `cargo expand`로 매크로를 디버깅할 수 있다.

1장부터 우리는 `println!`, `vec!`, `format!`, `assert_eq!`, `matches!`, `write!`, 그리고 23장의 `tokio::join!`과 `select!`를 써 왔습니다. 이름 끝의 느낌표가 **매크로(macro)** 를 뜻한다는 것도 1장에서 배웠습니다. 이 장에서는 그 매크로들을 직접 만드는 방법을 배웁니다.

Rust의 매크로는 두 종류입니다. 이 장의 **선언적 매크로(declarative macro)**, 즉 `macro_rules!`는 "이런 모양의 입력이 오면 이런 코드로 바꿔라"는 규칙을 **패턴 매칭**으로 적습니다. 29장의 **절차적 매크로(procedural macro)** 는 토큰을 받아 토큰을 돌려주는 Rust 함수로, `#[derive(...)]`나 `#[tokio::main]`이 그 예입니다. 선언적 매크로가 더 간단하고 대부분의 필요를 채워 줍니다.

C의 전처리기 매크로를 경험했다면 매크로라는 말에 경계심이 들 수도 있습니다. Rust의 매크로는 C와 다릅니다. 텍스트를 치환하지 않고 **토큰 트리**를 다루며, 결과가 반드시 올바른 Rust 문법이어야 하고, 지역 변수 이름이 섞이지 않도록 **위생적(hygienic)** 입니다. 그래도 매크로는 함수보다 읽고 디버깅하기 어려우므로, 이 장의 마지막에서 매크로를 **쓰지 말아야 할 때**도 함께 정리합니다.

## 24.1 macro_rules! 기초

**예제 24-1** macro_rules! 기초 (`code/ch24-macros/examples/ex01_basics.rs`)

```rust
//! 예제 24-1: macro_rules! 기초.
//! 실행: cargo run -p ch24-macros --example ex01_basics

// The simplest macro: no input, expands to an expression.
macro_rules! hello {
    () => {
        String::from("hello from a macro")
    };
}

// Several arms, tried from top to bottom like `match`.
macro_rules! describe {
    () => {
        "nothing"
    };
    (zero) => {
        "the word zero"
    };
    ($x:expr) => {
        if $x > 0 { "positive" } else { "not positive" }
    };
}

// Works for any type that supports `*`, because it expands at the call site.
macro_rules! square {
    ($x:expr) => {{
        let v = $x; // evaluate the argument once
        v * v
    }};
}

// Repetition: one or more comma-separated expressions, with an optional trailing comma.
macro_rules! max {
    ($first:expr $(, $rest:expr)* $(,)?) => {{
        // With a single argument the loop below is empty and `mut` is unused;
        // the allow keeps the warning from appearing at every call site.
        #[allow(unused_mut)]
        let mut m = $first;
        $(
            if $rest > m {
                m = $rest;
            }
        )*
        m
    }};
}

fn main() {
    println!("{}", hello!());
    println!("{} / {} / {} / {}", describe!(), describe!(zero), describe!(5), describe!(-1 - 1));
    println!("square!(7) = {}, square!(1.5) = {}", square!(7), square!(1.5));

    let mut calls = 0;
    let mut next = || {
        calls += 1;
        calls
    };
    println!("square!(next()) = {} (next called once)", square!(next()));

    println!("max = {}", max!(3, 9, 4,));
    println!("max of one = {}", max!("only"));
    // Macros can be invoked with (), [] or {}; by convention vec! uses [] and blocks use {}.
    let v = vec![1, 2, 3];
    println!("{v:?}");
}
```

```text
hello from a macro
nothing / the word zero / positive / not positive
square!(7) = 49, square!(1.5) = 2.25
square!(next()) = 1 (next called once)
max = 9
max of one = only
[1, 2, 3]
```

### 매크로의 구조

```rust,ignore
macro_rules! 이름 {
    (패턴1) => { 전개1 };
    (패턴2) => { 전개2 };
}
```

`macro_rules!`는 8장의 `match`와 비슷합니다. 호출할 때 넘긴 토큰들을 위에서부터 각 **갈래(arm, rule)** 의 패턴과 비교하고, 처음 맞는 갈래의 **전개(expansion)** 로 매크로 호출을 바꿉니다. `describe!`의 세 갈래가 그 예입니다. 인수가 없으면 첫째, 정확히 `zero`라는 단어면 둘째, 그 밖의 표현식이면 셋째 갈래가 선택됩니다. `zero`처럼 `$`가 붙지 않은 토큰은 **그대로** 맞아야 합니다.

`$x:expr`는 **메타 변수(metavariable)** 입니다. "여기에 표현식 하나가 와야 하고, 그것을 `$x`라고 부르겠다"는 뜻입니다. 전개에서 `$x`를 쓰면 그 자리에 받은 표현식이 들어갑니다. `:expr` 부분을 **프래그먼트 지정자(fragment specifier)** 라고 하며 24.2절에서 모두 살펴봅니다.

### 함수와 무엇이 다른가

`square!`는 함수 `fn square(x: i32) -> i32`와 비슷해 보이지만 세 가지가 다릅니다.

1. **타입에 구애받지 않습니다.** 매크로는 호출 지점에서 코드로 펼쳐진 뒤에 타입 검사를 받으므로, `square!(7)`은 정수 곱셈, `square!(1.5)`는 부동소수점 곱셈이 됩니다. 11장의 제네릭과 `Mul` 바운드로도 할 수 있지만, 매크로는 바운드 없이 됩니다. 장점이자 단점입니다. 잘못 쓰면 오류가 매크로 정의가 아니라 펼쳐진 코드에서 납니다.
2. **인수의 개수가 정해지지 않습니다.** `max!(3, 9, 4)`와 `max!("only")`처럼 가변 개수의 인수를 받을 수 있습니다. Rust 함수는 가변 인수를 지원하지 않으므로, `println!`과 `vec!`이 매크로인 가장 큰 이유가 이것입니다.
3. **인수는 값이 아니라 코드입니다.** `square!(next())`가 펼쳐지면 `next()`라는 **코드**가 전개 안에 들어갑니다. 만약 전개가 `$x * $x`였다면 `next() * next()`가 되어 `next`가 두 번 호출됩니다. 그래서 전개의 첫 줄에서 `let v = $x;`로 한 번만 평가해 두었습니다. 예제의 출력 "next called once"가 그 결과입니다. C 매크로의 고전적인 함정(`#define SQUARE(x) ((x)*(x))`)을 피하는 방법입니다.

전개를 **이중 중괄호** `{{ ... }}`로 감싼 것에도 이유가 있습니다. 바깥쪽 중괄호는 `macro_rules!` 문법의 일부이고, 안쪽 중괄호는 **블록 표현식**을 만듭니다. 3장에서 배운 대로 블록은 마지막 표현식을 값으로 가지므로, 여러 문장으로 된 전개가 하나의 값을 돌려줄 수 있고, 안에서 만든 지역 변수가 바깥으로 새지 않습니다.

매크로는 `name!(...)`, `name![...]`, `name!{...}` 중 어느 괄호로도 호출할 수 있습니다. 관례적으로 `vec![...]`처럼 컬렉션은 대괄호, 함수처럼 쓰는 매크로는 소괄호, 항목(구조체, 함수)을 정의하는 매크로는 중괄호를 씁니다.

## 24.2 프래그먼트 지정자

**예제 24-2** 프래그먼트 지정자 (`code/ch24-macros/examples/ex02_fragments.rs`)

```rust
//! 예제 24-2: 프래그먼트 지정자.
//! 실행: cargo run -p ch24-macros --example ex02_fragments

use std::collections::HashMap;

// ident + ty + expr: generate a function.
macro_rules! getter {
    ($name:ident, $t:ty, $value:expr) => {
        fn $name() -> $t {
            $value
        }
    };
}

getter!(answer, u32, 42);
getter!(greeting, &'static str, "hi");

// vis + ident + ty with repetition: generate a struct and a constructor.
macro_rules! record {
    ($vis:vis struct $name:ident { $($field:ident : $t:ty),* $(,)? }) => {
        #[derive(Debug, Clone, PartialEq)]
        $vis struct $name {
            $(pub $field: $t),*
        }

        impl $name {
            #[allow(clippy::too_many_arguments)]
            $vis fn new($($field: $t),*) -> Self {
                Self { $($field),* }
            }
        }
    };
}

record!(pub struct Point { x: f64, y: f64 });
record!(struct User { name: String, age: u32, });

// tt (token tree) with literal separators: a map literal.
macro_rules! hashmap {
    ($($k:expr => $v:expr),* $(,)?) => {{
        let mut m = HashMap::new();
        $(m.insert($k, $v);)*
        m
    }};
}

// pat: forward a pattern (plus an optional guard) into a match, like std's `matches!`.
// A guard is not part of a pattern, so it needs its own optional `$(if $guard:expr)?`.
macro_rules! is_variant {
    ($value:expr, $pattern:pat $(if $guard:expr)?) => {
        match $value {
            $pattern $(if $guard)? => true,
            _ => false,
        }
    };
}

// literal, block and stringify!: log the code that is about to run.
macro_rules! logged {
    ($label:literal, $body:block) => {{
        println!("[{}] running {}", $label, stringify!($body));
        $body
    }};
}

fn main() {
    println!("{} {}", answer(), greeting());
    println!("{:?}", Point::new(1.0, 2.5));
    println!("{:?}", User::new("ferris".into(), 8));

    let m = hashmap! { "one" => 1, "two" => 2, };
    let mut keys: Vec<_> = m.keys().collect();
    keys.sort();
    println!("{keys:?}");

    let n = Some(3);
    println!("is Some(odd) = {}", is_variant!(n, Some(x) if x % 2 == 1));
    println!("is None = {}", is_variant!(n, None));
    let total = logged!("sum", { (1..=10).sum::<i32>() });
    println!("total = {total}");
}
```

```text
42 hi
Point { x: 1.0, y: 2.5 }
User { name: "ferris", age: 8 }
["one", "two"]
is Some(odd) = true
is None = false
[sum] running { (1..=10).sum::<i32>() }
total = 55
```

| 지정자 | 맞는 것 | 예 |
|---|---|---|
| `expr` | 표현식 | `1 + 2`, `foo()`, `if a { b } else { c }` |
| `ident` | 식별자(이름) | `x`, `Point`, `answer` |
| `ty` | 타입 | `u32`, `Vec<String>`, `&'static str` |
| `pat` | 패턴(`\|` 포함) | `Some(x)`, `1..=5`, `A \| B` |
| `path` | 경로 | `std::fmt::Display`, `crate::home` |
| `literal` | 리터럴 | `42`, `"text"`, `'c'`, `true` |
| `block` | 중괄호 블록 | `{ a; b }` |
| `stmt` | 문장 | `let x = 1` |
| `item` | 항목 | `fn f() {}`, `struct S;` |
| `vis` | 가시성(비어 있을 수도 있음) | `pub`, `pub(crate)`, (없음) |
| `lifetime` | 라이프타임 | `'a`, `'static` |
| `meta` | 속성의 내용 | `derive(Debug)`, `doc = "..."` |
| `tt` | 토큰 트리 하나 | 아무 토큰 하나, 또는 괄호로 묶인 덩어리 하나 |

예제의 매크로들이 지정자를 조합해 코드를 생성하는 방식을 보십시오.

- `getter!`는 `ident`, `ty`, `expr`로 **함수를 정의합니다.** 매크로가 표현식뿐 아니라 항목(함수, 구조체, `impl` 블록)도 생성할 수 있다는 것을 보여 줍니다.
- `record!`는 `vis`와 반복을 써서 **구조체와 생성자를 함께** 만듭니다. `vis`는 비어 있을 수도 있으므로 `pub struct`와 `struct` 둘 다 받습니다.
- `is_variant!`는 `pat`를 `match`에 그대로 넘깁니다. 패턴의 가드(`if x % 2 == 1`)는 패턴의 일부가 아니므로 `$(if $guard:expr)?`로 따로 받았습니다. 처음에 이것을 빼먹었다가 "no rules expected keyword `if`" 오류를 받았는데, 표준 라이브러리의 `matches!`도 정확히 이 형태로 정의되어 있습니다.
- `logged!`는 `stringify!`로 받은 블록을 **문자열로** 바꿔 출력합니다. `stringify!`와 `concat!`은 매크로 안에서 코드를 문자열로 다룰 때 자주 쓰는 내장 매크로입니다.

### tt: 가장 유연한 지정자

`tt`(token tree)는 **토큰 하나**, 또는 `()`, `[]`, `{}`로 묶인 덩어리 하나에 맞습니다. 다른 지정자들은 받은 토큰을 해석해서 "표현식", "타입" 같은 단위로 만들지만, `tt`는 해석하지 않고 그대로 넘깁니다. 그래서 다른 매크로에 토큰을 그대로 전달하거나(`$($t:tt)*`), 아직 정해지지 않은 문법을 받을 때 씁니다. 24.5절의 TT 먼처가 `tt`의 진가를 보여 줍니다.

### 뒤에 올 수 있는 토큰의 제한

`expr`, `ty`, `pat` 같은 지정자 뒤에는 **아무 토큰이나 올 수 없습니다.** 예를 들어 `$cond:expr { ... }`는 거부됩니다(24.7절 실수 5). `expr`이 어디서 끝나는지 모호해지기 때문입니다. `a { b }`는 구조체 리터럴일 수도 있습니다. 이 제한은 미래의 Rust 버전이 표현식 문법을 확장해도 기존 매크로의 의미가 바뀌지 않도록 하기 위한 것입니다. `expr` 뒤에는 `=>`, `,`, `;`만 올 수 있습니다. 해결책은 구분자를 넣거나(`$cond:expr => { ... }`), `$body:block`처럼 다른 지정자를 쓰는 것입니다.

> **참고**: 2024 에디션에서 `expr`은 `const { ... }` 블록과 `_` 표현식에도 맞도록 넓어졌습니다. 이전 동작이 필요하면 `expr_2021`을 씁니다. 대부분의 매크로에는 영향이 없습니다.

## 24.3 반복

**예제 24-3** 반복으로 코드 생성하기 (`code/ch24-macros/examples/ex03_repetition.rs`)

```rust
//! 예제 24-3: 반복으로 코드 생성하기.
//! 실행: cargo run -p ch24-macros --example ex03_repetition

trait Describe {
    fn describe(&self) -> String;
}

// One macro call implements the trait for many types.
macro_rules! impl_describe {
    ($($t:ty),+ $(,)?) => {
        $(
            impl Describe for $t {
                fn describe(&self) -> String {
                    format!("{} ({} bytes): {}", stringify!($t), std::mem::size_of::<$t>(), self)
                }
            }
        )+
    };
}

impl_describe!(u8, i32, f64, char, bool);

// An enum plus a list of its variants and their names, kept in sync automatically.
macro_rules! named_enum {
    ($name:ident { $($variant:ident),+ $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        enum $name {
            $($variant),+
        }

        impl $name {
            const ALL: &'static [$name] = &[$($name::$variant),+];

            fn name(self) -> &'static str {
                match self {
                    $($name::$variant => stringify!($variant)),+
                }
            }
        }
    };
}

named_enum!(Color { Red, Green, Blue });

// Nested repetition: groups of items.
macro_rules! groups {
    ($($group:ident: [$($item:expr),*]);* $(;)?) => {{
        let mut out = Vec::new();
        $(
            let items: Vec<i32> = vec![$($item),*];
            out.push((stringify!($group), items.iter().sum::<i32>()));
        )*
        out
    }};
}

fn main() {
    println!("{}", 7u8.describe());
    println!("{}", 'x'.describe());
    println!("{}", true.describe());

    for c in Color::ALL {
        print!("{} ", c.name());
    }
    println!("({} colors)", Color::ALL.len());

    println!("{:?}", groups!(small: [1, 2]; big: [10, 20, 30]; empty: []));
}
```

```text
u8 (1 bytes): 7
char (4 bytes): x
bool (1 bytes): true
Red Green Blue (3 colors)
[("small", 3), ("big", 60), ("empty", 0)]
```

반복은 `$( ... ) 구분자 연산자` 형태입니다.

| 형태 | 의미 |
|---|---|
| `$( ... )*` | 0번 이상 |
| `$( ... )+` | 1번 이상 |
| `$( ... )?` | 0번 또는 1번(구분자 없음) |
| `$( ... ),*` | 쉼표로 구분된 0번 이상 |
| `$( ... );+` | 세미콜론으로 구분된 1번 이상 |

패턴의 반복은 입력의 반복에 맞고, 전개에서 **같은 메타 변수를 같은 형태의 반복 안에** 쓰면 받은 횟수만큼 펼쳐집니다. `impl_describe!(u8, i32, f64, char, bool)`의 `$($t:ty),+`는 다섯 타입을 받고, 전개의 `$( impl Describe for $t { ... } )+`가 다섯 개의 `impl` 블록이 됩니다. 이렇게 **비슷한 구현을 여러 타입에 반복하는** 것이 매크로의 가장 흔한 쓰임새입니다. 표준 라이브러리도 정수 타입 열두 개에 대한 메서드들(`checked_add`, `count_ones` 등)을 매크로로 생성합니다.

몇 가지 규칙과 관용구가 있습니다.

- **마지막 쉼표.** `$(,)?`를 패턴 끝에 붙이면 `max!(3, 9, 4,)`처럼 마지막 쉼표를 허용합니다. 여러 줄에 걸쳐 쓰는 매크로 호출에서 유용합니다.
- **함께 반복되는 변수는 횟수가 같아야 합니다.** `$(($a, $b)),*`처럼 두 메타 변수를 한 반복 안에서 쓰면, 둘은 같은 횟수로 반복되어야 합니다(24.7절 실수 2).
- **중첩.** `groups!`의 `$($group:ident: [$($item:expr),*]);*`처럼 반복 안에 반복을 둘 수 있습니다. 전개에서도 같은 깊이로 중첩해야 합니다.

`named_enum!`은 매크로가 **중복을 없애는** 전형적인 예입니다. 열거형의 변형 목록, 모든 변형의 배열 `ALL`, 이름을 돌려주는 `match`는 같은 목록을 세 번 반복해야 하고, 변형을 추가할 때 한 곳이라도 빠뜨리면 버그가 됩니다. 매크로는 목록을 한 번만 받아 셋을 모두 생성하므로 어긋날 수 없습니다. 8장에서 "철저성 검사는 값을 소비하는 쪽만 지켜 준다"고 했던 빈틈(14장 연습 문제 1)을 매크로가 메운 셈입니다.

## 24.4 위생성과 매크로의 범위

**예제 24-4** 위생성과 $crate, 매크로의 범위 (`code/ch24-macros/examples/ex04_hygiene.rs`)

```rust
//! 예제 24-4: 위생성과 $crate, 매크로의 범위.
//! 실행: cargo run -p ch24-macros --example ex04_hygiene

// A macro's own local variables cannot clash with the caller's.
macro_rules! double_it {
    ($e:expr) => {{
        let x = $e; // this `x` lives in the macro's syntax context
        x * 2
    }};
}

// To create a binding the caller can see, the caller must supply the name.
macro_rules! make_var {
    ($name:ident = $value:expr) => {
        let $name = $value;
    };
}

mod helpers {
    pub fn shout(s: &str) -> String {
        s.to_uppercase()
    }

    // Inside a library, `$crate::` points at that library from wherever the macro is used.
    // (In an example binary `$crate` is this file's crate.)
    macro_rules! loud {
        ($s:expr) => {
            $crate::helpers::shout($s)
        };
    }
    pub(crate) use loud; // make the macro usable by path, like any other item
}

fn main() {
    let x = 10;
    // Without hygiene, the macro's `let x = x + 1` would capture the caller's x confusingly.
    println!("double_it!(x + 1) = {}, x is still {x}", double_it!(x + 1));

    make_var!(answer = 42);
    println!("answer = {answer}");

    println!("{}", helpers::loud!("hygiene"));
}
```

```text
double_it!(x + 1) = 22, x is still 10
answer = 42
HYGIENE
```

### 위생성

`double_it!`의 전개는 `let x = $e; x * 2`입니다. 호출하는 쪽에도 `x`가 있고, 인수 `x + 1`에도 `x`가 들어 있습니다. C 매크로처럼 텍스트를 치환했다면 `let x = x + 1; x * 2`가 되어 혼란스러웠을 것입니다. 하지만 Rust 매크로는 **위생적(hygienic)** 입니다. 매크로 정의 안에서 만든 지역 변수 `x`와 호출하는 쪽의 `x`는 이름이 같아도 **서로 다른 변수**로 취급됩니다. 각 식별자는 자신이 **어디서 쓰였는지**(구문 문맥, syntax context)를 기억하기 때문입니다. 그래서 `double_it!(x + 1)`의 `x`는 호출하는 쪽의 `x`(10)를 가리키고, 결과는 22이며, 바깥 `x`는 바뀌지 않습니다.

위생성의 반대 방향도 성립합니다. 매크로 안에서 만든 변수는 바깥에서 쓸 수 없습니다(24.7절 실수 4). 호출하는 쪽에서 쓸 변수를 매크로가 만들게 하려면, `make_var!(answer = 42)`처럼 **호출하는 쪽이 이름을 넘겨야** 합니다. 그 이름은 호출하는 쪽의 문맥을 가지므로 바깥에서 보입니다.

> **주의**: `macro_rules!`의 위생성은 **지역 변수와 루프 레이블에만** 적용됩니다. 함수, 구조체, 트레이트 같은 **항목의 이름은 위생적이지 않습니다.** 매크로가 `fn helper() {}`를 생성하면, 그 이름은 호출한 모듈의 다른 `helper`와 충돌할 수 있습니다. 항목을 생성하는 매크로에서는 이름을 호출하는 쪽에서 받거나, 충돌할 가능성이 낮은 이름을 쓰십시오.

### $crate

다른 크레이트에서 쓰일 매크로가 자기 크레이트의 함수나 타입을 참조하려면 경로가 문제가 됩니다. 매크로가 펼쳐지는 곳은 **사용자의 크레이트**이므로, 전개 안의 `crate::helpers::shout`는 사용자 크레이트의 `helpers`를 가리킵니다. 특수 메타 변수 **`$crate`** 는 항상 **매크로를 정의한 크레이트**를 가리킵니다. 그래서 `$crate::helpers::shout`는 어디서 펼쳐지든 올바른 함수를 가리킵니다.

같은 이유로, 내보내는 매크로 안에서는 표준 라이브러리도 `::std::fmt::Display`처럼 **절대 경로**로 씁니다. 사용자가 자기 모듈에 `std`나 `fmt`라는 이름을 정의했을 수 있기 때문입니다. 연습 문제 3의 `newtype!`이 이 규칙을 따릅니다.

### 매크로의 범위와 내보내기

`macro_rules!` 매크로는 다른 항목과 달리 기본적으로 **텍스트 순서**로 범위가 정해집니다. 파일 안에서 정의된 **뒤에서만** 쓸 수 있고(24.7절 실수 3), 정의한 모듈과 그 이후의 하위 모듈에서 보입니다. 이 특이한 규칙을 보완하는 두 가지 방법이 있습니다.

- **`pub(crate) use 매크로이름;`**: 매크로를 일반 항목처럼 경로로 쓸 수 있게 합니다. 예제의 `helpers::loud!`가 그렇게 호출되었습니다. 크레이트 안에서 매크로를 조직하는 현대적인 방법입니다.
- **`#[macro_export]`**: 매크로를 **크레이트 루트에** 공개해, 다른 크레이트에서 `ch24_macros::hashmap!`처럼 쓸 수 있게 합니다. 모듈 안에서 정의했더라도 경로는 항상 크레이트 루트입니다.

`code/ch24-macros/src/lib.rs`의 `hashmap!`과 `assert_approx!`가 다른 크레이트에서 쓰이는 매크로의 완성형입니다.

````rust,ignore
//! # 24장 선언적 매크로: 라이브러리에서 내보내는 매크로, 연습 문제 정답, 컴파일 실패 예제
//!
//! `#[macro_export]` 매크로는 크레이트 루트에 놓이므로 `ch24_macros::hashmap!`처럼 쓴다.

pub mod mistakes;
pub mod solutions;

#[doc(hidden)]
pub mod __private {
    // Items that exported macros need. `$crate::__private::...` reaches them from any crate.
    pub use std::collections::HashMap;
}

/// 맵 리터럴. 마지막 쉼표를 허용한다(연습 문제 1).
///
/// ```
/// let m = ch24_macros::hashmap! { "a" => 1, "b" => 2, };
/// assert_eq!(m["b"], 2);
/// let empty: std::collections::HashMap<u8, u8> = ch24_macros::hashmap! {};
/// assert!(empty.is_empty());
/// ```
#[macro_export]
macro_rules! hashmap {
    ($($k:expr => $v:expr),* $(,)?) => {{
        #[allow(unused_mut)]
        let mut m = $crate::__private::HashMap::new();
        $( m.insert($k, $v); )*
        m
    }};
}

/// 두 부동소수점 값이 가까운지 검사한다. 허용 오차와 메시지는 선택(연습 문제 2).
///
/// ```
/// ch24_macros::assert_approx!(0.1 + 0.2, 0.3);
/// ch24_macros::assert_approx!(1.0, 1.05, eps = 0.1);
/// ch24_macros::assert_approx!(2.0, 2.0, eps = 1e-12, "exact {}", "match");
/// ```
///
/// ```should_panic
/// ch24_macros::assert_approx!(1.0, 2.0);
/// ```
#[macro_export]
macro_rules! assert_approx {
    ($a:expr, $b:expr $(,)?) => {
        $crate::assert_approx!($a, $b, eps = 1e-9)
    };
    ($a:expr, $b:expr, eps = $eps:expr $(,)?) => {
        $crate::assert_approx!($a, $b, eps = $eps, "values differ")
    };
    ($a:expr, $b:expr, eps = $eps:expr, $($msg:tt)+) => {{
        let (a, b, eps): (f64, f64, f64) = ($a, $b, $eps);
        if (a - b).abs() > eps {
            panic!(
                "assertion `left ≈ right` failed: {}\n  left: {a}\n right: {b}\n   eps: {eps}",
                format_args!($($msg)+)
            );
        }
    }};
}
````

`hashmap!`은 `HashMap`을 `$crate::__private::HashMap`으로 참조합니다. 사용자가 `use std::collections::HashMap;`을 하지 않아도 동작하게 하기 위해서입니다. `__private`처럼 밑줄로 시작하고 `#[doc(hidden)]`을 붙인 모듈은 "매크로 내부용이니 직접 쓰지 말라"는 관례적인 표시입니다. `tests/exported.rs`의 통합 테스트가 이 매크로들을 **다른 크레이트에서** 써 보며, 경로 문제가 없는지 확인합니다.

## 24.5 재귀 매크로와 TT 먼처

매크로는 자기 자신을 호출할 수 있습니다. 이 **재귀**로 반복만으로는 표현하기 어려운 처리를 할 수 있습니다.

**예제 24-5** 재귀 매크로와 TT 먼처: 작은 라우팅 DSL (`code/ch24-macros/examples/ex05_tt_muncher.rs`)

```rust
//! 예제 24-5: 재귀 매크로와 TT 먼처 - 작은 라우팅 DSL.
//! 실행: cargo run -p ch24-macros --example ex05_tt_muncher

#[derive(Debug, Clone, Copy, PartialEq)]
enum Method {
    Get,
    Post,
}

type Handler = fn(&str) -> String;

fn home(_: &str) -> String {
    String::from("home")
}
fn echo(body: &str) -> String {
    format!("echo {body}")
}
fn health(_: &str) -> String {
    String::from("ok")
}

// Counting by recursion: each step peels off one token tree.
macro_rules! count {
    () => { 0usize };
    ($head:tt $($tail:tt)*) => { 1usize + count!($($tail)*) };
}

// A TT muncher: consume the input from the front, one route at a time,
// accumulating the parsed routes in `[...]`, and recurse on the rest.
macro_rules! routes {
    // Done: no more input; emit the accumulated routes.
    (@acc [$($done:tt)*]) => {
        vec![$($done)*]
    };
    // GET "path" => handler, ...
    (@acc [$($done:tt)*] GET $path:literal => $h:path $(, $($rest:tt)*)?) => {
        routes!(@acc [$($done)* (Method::Get, $path, $h as Handler),] $($($rest)*)?)
    };
    // POST "path" => handler, ...
    (@acc [$($done:tt)*] POST $path:literal => $h:path $(, $($rest:tt)*)?) => {
        routes!(@acc [$($done)* (Method::Post, $path, $h as Handler),] $($($rest)*)?)
    };
    // A bare "path" => handler defaults to GET.
    (@acc [$($done:tt)*] $path:literal => $h:path $(, $($rest:tt)*)?) => {
        routes!(@acc [$($done)* (Method::Get, $path, $h as Handler),] $($($rest)*)?)
    };
    // Public entry point.
    ($($input:tt)*) => {
        routes!(@acc [] $($input)*)
    };
}

fn main() {
    println!("count!(a b c d) = {}", count!(a b c d));

    let table: Vec<(Method, &str, Handler)> = routes! {
        "/" => home,
        POST "/echo" => echo,
        GET "/health" => health,
    };
    for (m, path, h) in &table {
        println!("{m:?} {path:<8} -> {}", h("x"));
    }
}
```

```text
count!(a b c d) = 4
Get /        -> home
Post /echo    -> echo x
Get /health  -> ok
```

### 재귀로 세기

`count!`는 입력이 비면 `0`, 아니면 첫 토큰 트리 하나를 떼어 내고 `1 + count!(나머지)`로 펼칩니다. `count!(a b c d)`는 `1 + 1 + 1 + 1 + 0`이 되고, 컴파일러가 상수로 계산합니다. 8장의 재귀 패턴(`[first, rest @ ..]`)과 같은 사고방식입니다. 다만 재귀 깊이에는 한도(기본 128)가 있어서, 수백 개의 토큰을 이 방식으로 세면 "recursion limit reached" 오류가 납니다. 연습 문제 4의 `COUNT`는 재귀 없이 배열의 길이로 세는 방법을 씁니다.

### TT 먼처

`routes!`는 `"/" => home`, `POST "/echo" => echo`처럼 **갈래마다 모양이 다를 수 있는** 입력을 받습니다. 메서드가 있을 수도 없을 수도 있으므로 단순한 반복 패턴 하나로는 표현하기 어렵습니다. 이럴 때 쓰는 기법이 **TT 먼처(TT muncher)** 입니다. 입력을 앞에서부터 한 단위씩 **씹어 먹으며(munch)** 처리하고, 나머지를 `$($rest:tt)*`로 받아 재귀 호출합니다.

`routes!`의 구조는 다음과 같습니다.

1. **공개 입구**: `($($input:tt)*)`는 모든 입력을 받아 내부 규칙 `@acc []`로 넘깁니다. `@acc`는 의미 없는 표식으로, 내부 규칙이 사용자의 입력과 섞이지 않게 합니다. 관례적으로 `@`로 시작하는 이름을 씁니다.
2. **누적기(accumulator)**: `[$($done:tt)*]`는 지금까지 처리한 경로들을 담는 대괄호입니다. 처리할 때마다 새 경로를 여기 덧붙여 다음 재귀에 넘깁니다.
3. **처리 규칙들**: `GET 경로 => 처리기`, `POST 경로 => 처리기`, `경로 => 처리기` 세 모양을 각각의 갈래가 처리합니다. 각 갈래는 앞부분을 소비하고, 뒤에 쉼표와 나머지가 있으면(`$(, $($rest:tt)*)?`) 그것으로 재귀합니다.
4. **종료 규칙**: 입력이 다 소비되어 `@acc [...]`만 남으면 누적된 것을 `vec![...]`로 펼칩니다.

갈래의 **순서가 중요**합니다. `GET`과 `POST` 갈래가 메서드 없는 갈래보다 위에 있어야 합니다. `macro_rules!`는 위에서부터 처음 맞는 갈래를 고르므로, 순서가 바뀌면 `GET`이 `literal`로 해석되려다 실패합니다.

TT 먼처는 강력하지만 읽기 어렵고, 입력이 길면 재귀 한도와 컴파일 시간 문제가 생깁니다. 문법이 이 정도로 복잡해지면 29장의 절차적 매크로를 고려할 때입니다. 실무의 많은 DSL 매크로(`html!`, `json!`)가 처음에는 TT 먼처로 시작했다가 절차적 매크로로 옮겨 갔습니다.

## 24.6 매크로 디버깅

매크로가 예상대로 동작하지 않을 때 쓸 수 있는 도구들입니다.

**예제 24-6** 매크로 디버깅과 친절한 오류 (`code/ch24-macros/examples/ex06_debugging.rs`)

```rust
//! 예제 24-6: 매크로 디버깅과 친절한 오류.
//! 실행: cargo run -p ch24-macros --example ex06_debugging

// compile_error! turns bad input into a clear message instead of a confusing one.
macro_rules! percent {
    ($n:literal %) => {
        ($n as f64) / 100.0
    };
    ($($other:tt)*) => {
        compile_error!(concat!("expected `<number> %`, found `", stringify!($($other)*), "`"))
    };
}

// stringify! shows exactly which tokens a macro received.
macro_rules! show_tokens {
    ($($t:tt)*) => {
        println!("received {} token tree(s): {}", 0 $(+ { let _ = stringify!($t); 1 })*, stringify!($($t)*))
    };
}

// An optional part with `$(...)?`.
macro_rules! greet {
    ($name:expr $(, title = $title:expr)?) => {{
        let mut s = String::from("Hello, ");
        $( s.push_str($title); s.push(' '); )?
        s.push_str($name);
        s
    }};
}

fn main() {
    println!("{}", percent!(25 %));
    // let bad = percent!(25 percent); // error: expected `<number> %`, found `25 percent`
    show_tokens!(a + (b * c) [1, 2] "s");
    println!("{}", greet!("Ferris"));
    println!("{}", greet!("Ferris", title = "Dr."));
    // To see what a macro expands to:  cargo install cargo-expand && cargo expand --example ex06_debugging
}
```

```text
0.25
received 5 token tree(s): a + (b * c) [1, 2] "s"
Hello, Ferris
Hello, Dr. Ferris
```

**`cargo expand`로 전개 결과 보기.** 가장 강력한 도구입니다. `cargo install cargo-expand`로 설치하면 `cargo expand --example ex06_debugging`처럼 매크로가 모두 펼쳐진 코드를 보여 줍니다. `println!`, `#[derive]`, `#[tokio::main]`이 실제로 무엇으로 바뀌는지 확인하는 데도 유용합니다(전개 결과에는 불안정한 내부 API가 보일 수 있습니다). rust-analyzer의 "Expand macro recursively" 기능도 편집기 안에서 같은 일을 합니다.

**`stringify!`로 받은 토큰 확인.** `show_tokens!`처럼 받은 토큰을 문자열로 출력하면, 매크로가 입력을 어떻게 나눴는지 볼 수 있습니다. `a + (b * c) [1, 2] "s"`가 토큰 트리 다섯 개(`a`, `+`, `(...)`, `[...]`, `"s"`)라는 것이 24.2절의 `tt` 정의를 확인해 줍니다.

**`compile_error!`로 친절한 오류.** 마지막 갈래에 `$($other:tt)*`처럼 모든 것을 받는 패턴을 두고 `compile_error!`로 펼치면, 잘못된 입력에 대해 사용자가 이해할 수 있는 메시지를 줄 수 있습니다.

```text
error: expected `<number> %`, found `25 percent`
 --> src/main.rs:3:26
  |
5 | fn main() { let x = percent!(25 percent); }
  |                     -------------------- in this macro invocation
```

`compile_error!`가 없었다면 "no rules expected the token `percent`"라는, 무엇을 써야 하는지 알려 주지 않는 메시지가 나왔을 것입니다.

**선택적인 부분은 `$(...)?`로.** `greet!`의 `$(, title = $title:expr)?`는 "쉼표와 `title = 값`이 있을 수도 있다"는 패턴이고, 전개의 `$( ... )?`는 그것이 있을 때만 펼쳐집니다. 갈래를 두 개 만드는 것보다 중복이 적습니다.

## 24.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch24-macros/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 어떤 규칙에도 맞지 않는 입력

```rust,compile_fail
macro_rules! pair {
    ($a:expr, $b:expr) => { ($a, $b) };
}

fn main() {
    let p = pair!(1; 2);
}
```

```text
error: no rules expected `;`
 --> src/main.rs:6:20
  |
1 | macro_rules! pair {
  | ----------------- when calling this macro
...
6 |     let p = pair!(1; 2);
  |                    ^ no rules expected this token in macro call
  |
note: while trying to match `,`
 --> src/main.rs:2:13
  |
2 |     ($a:expr, $b:expr) => { ($a, $b) };
  |             ^
```

매크로 오류 중 가장 흔한 형태입니다. 메시지는 **어떤 토큰에서** 맞추기가 실패했는지, 그리고 `note`에서 **패턴의 어느 부분과** 맞추려다 실패했는지 알려 줍니다. 갈래가 여럿이면 마지막으로 시도한 갈래 기준으로 보고되므로, 의도한 갈래가 아닐 수 있습니다. 24.6절처럼 모든 것을 받는 마지막 갈래에 `compile_error!`를 두면 사용자에게 더 친절한 메시지를 줄 수 있습니다.

### 실수 2: 반복 횟수가 다른 메타 변수를 함께 펼침

```rust,compile_fail
macro_rules! zip {
    ([$($a:expr),*], [$($b:expr),*]) => { vec![$(($a, $b)),*] };
}

fn main() {
    let v = zip!([1, 2, 3], [4, 5]);
}
```

```text
error: meta-variable `a` repeats 3 times, but `b` repeats 2 times
 --> src/main.rs:2:49
  |
2 |     ([$($a:expr),*], [$($b:expr),*]) => { vec![$(($a, $b)),*] };
  |                                                 ^^^^^^^^^^
```

한 반복 안에서 함께 쓰는 메타 변수들은 같은 횟수로 반복되어야 합니다. 이 검사는 매크로를 **호출할 때** 이루어지므로, 정의는 문제없이 컴파일되고 입력의 길이가 다를 때만 오류가 납니다. 길이가 다른 입력을 허용하려면 16장의 `zip`처럼 실행 시간에 짝짓는 코드를 생성하십시오.

### 실수 3: 정의하기 전에 사용

```rust,compile_fail
fn main() {
    let x = twice!(2);
}

macro_rules! twice { ($e:expr) => { $e * 2 }; }
```

```text
error: cannot find macro `twice` in this scope
 --> src/main.rs:2:13
  |
2 |     let x = twice!(2);
  |             ^^^^^ consider moving the definition of `twice` before this call
  |
note: a macro with the same name exists, but it appears later
 --> src/main.rs:5:14
```

24.4절에서 말한 텍스트 순서 범위 때문입니다. 함수는 파일의 어디에 정의하든 쓸 수 있지만, `macro_rules!` 매크로는 정의 **뒤에서만** 쓸 수 있습니다. 매크로를 파일 위쪽이나 별도 모듈(`mod macros;`를 다른 모듈보다 먼저 선언)에 두고, `pub(crate) use`로 경로를 통해 쓰는 것이 깔끔합니다.

### 실수 4: 매크로 안에서 만든 변수를 밖에서 사용 (E0425)

```rust,compile_fail
macro_rules! make_x { () => { let x = 1; }; }

fn main() {
    make_x!();
    println!("{x}");
}
```

```text
error[E0425]: cannot find value `x` in this scope
 --> src/main.rs:5:16
  |
5 |     println!("{x}");
  |                ^ not found in this scope
  |
help: an identifier with the same name is defined here, but is not accessible due to macro hygiene
 --> src/main.rs:1:35
  |
1 | macro_rules! make_x { () => { let x = 1; }; }
  |                                   ^
```

`help`가 "매크로 위생성 때문에 접근할 수 없다"고 정확히 설명합니다. 24.4절의 `make_var!`처럼 이름을 인수로 받으십시오.

### 실수 5: expr 프래그먼트 뒤에 올 수 없는 토큰

```rust,compile_fail
macro_rules! when {
    ($cond:expr { $($body:tt)* }) => { if $cond { $($body)* } };
}
# fn main() {}
```

```text
error: `$cond:expr` is followed by `{`, which is not allowed for `expr` fragments
 --> src/lib.rs:2:17
  |
2 |     ($cond:expr { $($body:tt)* }) => { if $cond { $($body)* } };
  |                 ^ not allowed after `expr` fragments
  |
  = note: allowed there are: `=>`, `,` or `;`
```

24.2절의 "뒤에 올 수 있는 토큰" 규칙입니다. 이 오류는 매크로를 **정의할 때** 납니다. `($cond:expr => $body:block)`처럼 허용된 구분자를 넣거나, `($cond:expr, $body:block)`처럼 쉼표로 나누십시오.

### 실수 6: 모호한 반복

```rust,compile_fail
macro_rules! last {
    ($($rest:ident)* $last:ident) => { stringify!($last) };
}

fn main() {
    let s = last!(a b c);
}
```

```text
error: local ambiguity when calling macro `last`: multiple parsing options: built-in NTs ident ('rest') or ident ('last').
 --> src/main.rs:6:19
  |
6 |     let s = last!(a b c);
  |                   ^
```

`macro_rules!`의 매칭기는 **앞을 내다보지 않습니다.** 식별자를 만났을 때 그것이 반복 `$rest`의 일부인지 마지막 `$last`인지 결정할 수 없으므로 거부합니다. 정규 표현식과 달리 되돌아가며(backtracking) 다른 해석을 시도하지 않습니다. "마지막 원소"가 필요하다면 24.5절의 재귀로 하나씩 벗겨 내십시오(`($x:ident) => {...}; ($x:ident $($rest:ident)+) => { last!($($rest)+) };`).

### 실수 7: 끝나지 않는 재귀

```rust,ignore
macro_rules! forever { () => { forever!() }; }

fn main() { forever!(); }
```

```text
error: recursion limit reached while expanding `forever!`
 --> src/main.rs:1:32
  |
  = help: consider increasing the recursion limit by adding a `#![recursion_limit = "256"]` attribute to your crate
```

재귀 매크로에 종료 갈래가 없거나, 재귀 호출이 입력을 줄이지 않으면 이 오류가 납니다. TT 먼처는 매 단계 입력을 반드시 소비해야 합니다. 정상적인 매크로가 긴 입력 때문에 한도에 걸린 경우에만 `recursion_limit`을 늘리십시오.

## 24.8 설계 관점: 매크로는 마지막 수단

매크로는 강력하지만 비용이 큽니다. 매크로 안의 코드는 rust-analyzer의 자동 완성과 타입 힌트가 잘 동작하지 않고, 오류 메시지가 펼쳐진 코드를 가리켜 이해하기 어렵고, 읽는 사람은 매크로 문법이라는 또 하나의 언어를 알아야 합니다. 그래서 다음 순서로 고려하십시오.

1. **함수로 되는가?** 대부분의 경우 됩니다.
2. **제네릭과 트레이트로 되는가?** 타입에 구애받지 않는 코드는 11장과 12장의 도구로 대부분 표현할 수 있습니다. `square!` 대신 `fn square<T: Mul<Output = T> + Copy>(x: T) -> T`.
3. **그래도 안 된다면 매크로.** 매크로가 정당한 경우는 다음과 같습니다.
   - **가변 개수의 인수**: `vec!`, `println!`, `hashmap!`, `max!`.
   - **여러 타입에 대한 반복적인 구현**: `impl_describe!`처럼 트레이트 구현을 여러 타입에 찍어 낼 때.
   - **같은 목록을 여러 곳에 반복해야 할 때**: `named_enum!`, `string_enum!`처럼 한 목록에서 열거형, 배열, `match`를 함께 생성할 때.
   - **코드 자체를 다뤄야 할 때**: 표현식의 텍스트를 출력하는 `assert!`, 지연 평가가 필요한 로깅, 조기 반환(`?` 이전 시대의 `try!`).
   - **작은 DSL**: `routes!`, `select!`처럼 Rust 문법으로 표현하기 어색한 선언적 문법.

**좋은 매크로의 조건**은 다음과 같습니다. 입력 문법이 Rust와 비슷해 처음 보는 사람도 짐작할 수 있고, 잘못된 입력에 `compile_error!`로 명확한 메시지를 주며, 전개 결과가 사람이 손으로 썼을 법한 코드이고, 문서에 예제가 있으며(20장의 문서 테스트로 검증), 내보내는 매크로라면 `$crate`와 절대 경로로 사용자 환경에 무관하게 동작합니다.

## 요약

- 선언적 매크로(`macro_rules!`)는 토큰 패턴과 전개로 이루어진 갈래들을 위에서부터 비교해, 처음 맞는 갈래로 호출을 바꾼다.
- 매크로는 호출 지점에 코드로 펼쳐진 뒤 타입 검사를 받는다. 가변 개수의 인수를 받을 수 있고, 인수는 값이 아니라 코드이므로 한 번만 평가되도록 `let`에 담는다. 여러 문장의 전개는 `{{ ... }}` 블록으로 감싼다.
- 프래그먼트 지정자(`expr`, `ident`, `ty`, `pat`, `literal`, `block`, `vis`, `tt` 등)로 입력을 해석한다. `expr` 등의 뒤에는 정해진 구분자만 올 수 있다. `tt`는 해석하지 않은 토큰 트리 하나다.
- 반복 `$(...),*`, `$(...)+`, `$(...)?`로 가변 길이 입력을 받고 같은 형태로 펼친다. 함께 펼치는 메타 변수는 반복 횟수가 같아야 한다. `$(,)?`로 마지막 쉼표를 허용한다.
- 위생성은 지역 변수와 레이블을 보호한다. 항목 이름은 위생적이지 않다. 호출하는 쪽이 쓸 이름은 인수로 받는다.
- `$crate`는 매크로를 정의한 크레이트를 가리킨다. `#[macro_export]`는 크레이트 루트에 매크로를 공개하고, `pub(crate) use`는 매크로를 경로로 쓰게 한다. `macro_rules!`의 기본 범위는 텍스트 순서다.
- 재귀 매크로와 TT 먼처(누적기와 `@` 내부 규칙)로 갈래마다 모양이 다른 입력을 처리한다. 재귀 깊이에 한도가 있다.
- `cargo expand`, `stringify!`, `compile_error!`, `$(...)?`로 매크로를 디버깅하고 다듬는다.
- 함수, 제네릭과 트레이트로 안 될 때만 매크로를 쓴다.

## 퀴즈

**문제 1.** 다음 매크로 호출의 결과는 무엇일까요?

```rust,ignore
macro_rules! m {
    ($x:literal) => { "literal" };
    ($x:ident) => { "ident" };
    ($x:expr) => { "expr" };
}

fn main() {
    let y = 5;
    println!("{} {} {}", m!(5), m!(y), m!(y + 1));
}
```

<details>
<summary>정답 보기</summary>

**`literal ident expr`** 입니다. `5`는 첫 갈래의 `literal`에, `y`는 둘째 갈래의 `ident`에 먼저 맞습니다(`y`도 표현식이지만 위의 갈래가 먼저 시도됩니다). `y + 1`은 리터럴도 식별자 하나도 아니므로 셋째 갈래에 맞습니다.

</details>

**문제 2.** 다음 코드는 무엇을 출력할까요?

```rust,ignore
macro_rules! twice_bad {
    ($e:expr) => { $e + $e };
}

fn main() {
    let mut n = 0;
    let r = twice_bad!({ n += 1; n });
    println!("{r} {n}");
}
```

<details>
<summary>정답 보기</summary>

**`3 2`** 입니다. 전개가 `{ n += 1; n } + { n += 1; n }`이 되어 블록이 두 번 실행되므로, 첫 블록이 1, 둘째 블록이 2를 돌려주고 합은 3, `n`은 2가 됩니다. 인수를 전개에서 두 번 쓰면 두 번 평가된다는 24.1절의 함정입니다. `{ let v = $e; v + v }`로 고치면 `2 1`이 됩니다.

</details>

**문제 3.** `#[macro_export]`된 매크로 안에서 자기 크레이트의 `helpers::format_name` 함수를 부르려면 경로를 어떻게 써야 할까요?

<details>
<summary>정답 보기</summary>

**`$crate::helpers::format_name(...)`** 입니다. `crate::`는 매크로가 펼쳐지는 사용자의 크레이트를 가리키고, `$crate::`는 매크로를 정의한 크레이트를 가리킵니다. 그리고 `format_name`은 다른 크레이트에서 접근할 수 있도록 `pub`이어야 합니다(19장).

</details>

**문제 4.** `max!(1, 2, 3)`을 `$first:expr $(, $rest:expr)*` 패턴으로 받으면 `$rest`는 몇 번 반복될까요? 그리고 `max!()`은 어떻게 될까요?

<details>
<summary>정답 보기</summary>

`$rest`는 **2번**(2와 3) 반복됩니다. `max!()`은 `$first`에 맞을 표현식이 없으므로 **"no rules expected..." 오류**(정확히는 "unexpected end of macro invocation")가 납니다. 빈 입력에서 최댓값은 정의되지 않으므로, 매크로가 컴파일 시간에 거부하는 것이 적절합니다.

</details>

**문제 5.** 다음 중 매크로 대신 일반 함수나 제네릭으로 쓰는 것이 더 나은 것은 무엇일까요?

1. 임의 개수의 키-값 쌍으로 맵을 만드는 `hashmap!`
2. 두 값 중 큰 것을 돌려주는 `max2!(a, b)`
3. 정수 타입 열 개에 같은 트레이트를 구현하는 `impl_my_trait!`
4. 실패한 조건식의 텍스트를 메시지에 담는 `check!(x > 0)`

<details>
<summary>정답 보기</summary>

**2번**입니다. 인수가 두 개로 정해져 있으므로 `fn max2<T: PartialOrd>(a: T, b: T) -> T`(또는 표준의 `std::cmp::max`)로 충분합니다. 1번은 가변 인수, 3번은 반복적인 구현, 4번은 코드의 텍스트(`stringify!`)가 필요하므로 매크로가 정당합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch24-macros/src/lib.rs`(연습 문제 1, 2)와 `code/ch24-macros/src/solutions.rs`(연습 문제 3, 4)에 있습니다.

### 연습 문제 1: 다른 크레이트에서 쓰는 hashmap!

`hashmap! { "a" => 1, "b" => 2, }`처럼 쓰는 맵 리터럴 매크로를 만들어 `#[macro_export]`로 내보내십시오. 마지막 쉼표와 빈 입력을 허용하고, 사용자가 `HashMap`을 가져오지 않아도 동작해야 하며, 빈 입력에서 "쓰지 않는 `mut`" 경고가 나지 않아야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
#[doc(hidden)]
pub mod __private {
    pub use std::collections::HashMap;
}

#[macro_export]
macro_rules! hashmap {
    ($($k:expr => $v:expr),* $(,)?) => {{
        #[allow(unused_mut)]
        let mut m = $crate::__private::HashMap::new();
        $( m.insert($k, $v); )*
        m
    }};
}
```

세 가지 세부 사항이 있습니다. `$crate::__private::HashMap`은 사용자의 `use` 문과 무관하게 동작하고, 사용자가 자기 `HashMap` 타입을 정의했더라도 충돌하지 않습니다. 빈 입력이면 `insert`가 없어 `mut`이 쓰이지 않으므로 `#[allow(unused_mut)]`을 붙였습니다. 매크로가 생성한 코드의 경고는 **사용자의 코드에서** 보고되므로, 매크로 작성자가 미리 막아 줘야 합니다. 예제 24-1의 `max!`에서도 같은 문제를 만났습니다.

문서 주석의 예제는 20장의 문서 테스트로 실행되며, `tests/exported.rs`는 다른 크레이트에서 이 매크로를 써 봅니다.

</details>

### 연습 문제 2: assert_approx!

두 부동소수점 값이 허용 오차 안에서 같은지 검사하는 `assert_approx!`를 만드십시오. 세 가지 형태를 지원해야 합니다.

```rust,ignore
assert_approx!(0.1 + 0.2, 0.3);                       // default eps = 1e-9
assert_approx!(1.0, 1.05, eps = 0.1);                 // custom eps
assert_approx!(a, b, eps = 1e-6, "step {}", step);   // custom message
```

실패하면 두 값과 허용 오차, 그리고 메시지를 보여 주며 패닉해야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
#[macro_export]
macro_rules! assert_approx {
    ($a:expr, $b:expr $(,)?) => {
        $crate::assert_approx!($a, $b, eps = 1e-9)
    };
    ($a:expr, $b:expr, eps = $eps:expr $(,)?) => {
        $crate::assert_approx!($a, $b, eps = $eps, "values differ")
    };
    ($a:expr, $b:expr, eps = $eps:expr, $($msg:tt)+) => {{
        let (a, b, eps): (f64, f64, f64) = ($a, $b, $eps);
        if (a - b).abs() > eps {
            panic!(
                "assertion `left ≈ right` failed: {}\n  left: {a}\n right: {b}\n   eps: {eps}",
                format_args!($($msg)+)
            );
        }
    }};
}
```

짧은 형태의 갈래들이 긴 형태를 **재귀로 호출**해 기본값을 채웁니다. 로직이 마지막 갈래 한 곳에만 있으므로 수정할 곳도 한 곳입니다. 재귀 호출에도 `$crate::`를 붙여야 다른 크레이트에서 매크로 이름이 해석됩니다.

메시지는 `$($msg:tt)+`로 받아 `format_args!`에 그대로 넘깁니다. 그래서 `"step {}", step`처럼 `format!`과 같은 문법을 쓸 수 있습니다. 표준의 `assert!`와 `assert_eq!`도 같은 방식으로 메시지를 받습니다. 값들을 먼저 `f64` 지역 변수에 담아 인수가 한 번씩만 평가되게 했고, 타입 표기로 정수 리터럴(`assert_approx!(1, 1.0)`)도 `f64`로 맞춰지게 했습니다. 문서 테스트의 `should_panic` 예제가 실패 경로를 검사합니다.

</details>

### 연습 문제 3: newtype!

7장의 뉴타입을 한 줄로 정의하는 매크로를 만드십시오. `newtype!(pub Meters(f64), unit = "m");`은 구조체와 `Debug`, `Clone`, `Copy`, `PartialEq`, `PartialOrd`, 안쪽 타입으로부터의 `From`, 단위를 붙여 출력하는 `Display`(`2.5 m`), 값을 꺼내는 `get()`을 만들어야 합니다. 단위는 선택이며, 문서 주석 같은 속성도 구조체에 전달되어야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
#[macro_export]
macro_rules! newtype {
    ($(#[$meta:meta])* $vis:vis $name:ident($inner:ty) $(, unit = $unit:literal)?) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, PartialOrd)]
        $vis struct $name(pub $inner);

        impl ::std::convert::From<$inner> for $name {
            fn from(v: $inner) -> Self { $name(v) }
        }

        impl ::std::fmt::Display for $name {
            fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
                write!(f, "{}", self.0)?;
                $( write!(f, " {}", $unit)?; )?
                Ok(())
            }
        }
        // ... get()
    };
}
```

`$(#[$meta:meta])*`는 **속성을 받아 전달하는** 관용구입니다. `/// 미터 단위의 길이.` 같은 문서 주석은 사실 `#[doc = "..."]` 속성이므로 이 패턴에 맞고, 생성된 구조체의 문서가 됩니다. 이것이 없으면 매크로로 만든 타입에 문서를 붙일 방법이 없습니다.

내보내는 매크로이므로 `::std::fmt::Display`처럼 맨 앞에 `::`를 붙인 절대 경로를 썼습니다. 사용자의 모듈에 `std`라는 이름의 모듈이 있어도 표준 라이브러리를 가리킵니다. 선택적인 단위는 패턴과 전개 양쪽의 `$( ... )?`로 처리했습니다.

</details>

### 연습 문제 4 (도전): string_enum!

변형마다 문자열을 짝지은 열거형을 정의하는 매크로를 만드십시오.

```rust,ignore
string_enum!(pub enum Level { Debug = "debug", Info = "info", Warn = "warn", Error = "error" });
```

이 한 줄이 열거형, `as_str()`, `Display`, `FromStr`(모르는 문자열이면 가능한 값 목록을 담은 오류), 모든 변형의 배열 `ALL`, 변형 수 `COUNT`를 생성해야 합니다. 모든 변형이 문자열로 바꾼 뒤 다시 파싱하면 원래 값이 되는지(왕복) 테스트하십시오.

<details>
<summary>정답 보기</summary>

정답 파일의 `string_enum!`은 하나의 목록 `$($variant:ident = $text:literal),+`를 다섯 곳에서 펼칩니다. 열거형 정의, `ALL` 배열, `as_str`의 `match`, `FromStr`의 `match`, 그리고 오류 메시지에 담을 기대값 목록입니다. 손으로 썼다면 변형을 하나 추가할 때 다섯 곳을 고쳐야 하고, `FromStr`의 갈래 하나를 빠뜨려도 컴파일러는 알려 주지 않습니다(14장 연습 문제 1에서 본 빈틈). 매크로는 목록을 한 곳에서만 받으므로 어긋날 수 없습니다.

`COUNT`를 24.5절의 재귀 `count!` 대신 `[$(stringify!($variant)),+].len()`으로 계산한 것에 주목하십시오. 각 변형을 문자열 리터럴로 바꾼 배열의 길이이므로 재귀 깊이 제한이 없고, `len()`이 `const fn`이므로 상수로 계산됩니다.

`FromStr`의 오류 타입 `UnknownVariant`는 매크로 밖에 **한 번만** 정의하고, 매크로는 `$crate::solutions::UnknownVariant`로 참조합니다. 매크로 안에 정의했다면 호출마다 같은 이름의 타입이 생겨 충돌합니다(24.4절의 "항목 이름은 위생적이지 않다").

이 정도 복잡도가 선언적 매크로가 편하게 다룰 수 있는 한계에 가깝습니다. 변형마다 별칭 여러 개, 대소문자 무시, 문서 주석 전달 같은 기능이 더해진다면, `strum` 크레이트처럼 29장의 derive 매크로(`#[derive(EnumString, Display)]`)로 만드는 것이 낫습니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 20.5절 "Macros"
- Daniel Keep 외, 『The Little Book of Rust Macros』(veykril.github.io/tlborm): 프래그먼트 규칙, 위생성, TT 먼처, 누적기 등 이 장의 기법을 깊이 다루는 표준 참고서
- 『The Rust Reference』의 "Macros By Example": 문법과 뒤따를 수 있는 토큰 규칙의 정확한 정의
- `cargo-expand`의 문서

다음 장에서는 성능 측정과 최적화를 다룹니다. 지금까지 여러 장에서 "25장에서 측정한다"고 미뤄 둔 질문들, 즉 이터레이터가 정말 반복문만큼 빠른지, 할당이 얼마나 비싼지, 해시 함수를 바꾸면 얼마나 빨라지는지를 `criterion`과 프로파일러로 확인합니다.
