---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch08-enums-patterns/","dg-note-properties":{}}
---


# 8장 열거형과 패턴 매칭

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 각 변형(variant)이 서로 다른 데이터를 담는 열거형을 정의하고 메서드를 붙일 수 있다.
> - `Option`이 null을 대신하는 방식과 그 장점을 설명하고, 주요 메서드로 값을 다룰 수 있다.
> - `match`의 철저성 검사를 활용해 빠진 경우가 없는 코드를 작성할 수 있다.
> - 구조 분해, 리터럴, 범위, 가드, `@` 바인딩, 슬라이스 패턴을 조합해 쓸 수 있다.
> - `if let`, `let-else`, `while let`, `matches!`를 상황에 맞게 고를 수 있다.
> - 열거형으로 상태를 모델링해 잘못된 상태를 표현할 수 없게 만들 수 있다.

7장의 구조체는 여러 값을 **함께** 묶었습니다. 사용자는 이름 **그리고** 이메일 **그리고** 활성 여부를 가집니다. 이 장의 **열거형(enum)** 은 여러 가능성 중 **하나**를 표현합니다. 도형은 원 **또는** 사각형 **또는** 삼각형입니다. 타입 이론에서는 전자를 곱 타입(product type), 후자를 합 타입(sum type)이라고 부르며, 두 가지를 함께 갖춘 타입 체계를 대수적 데이터 타입(algebraic data type)이라고 합니다.

C, Java, Python에도 `enum`이 있지만 대개 이름 붙은 상수의 목록입니다. Rust의 열거형은 각 변형이 **서로 다른 데이터**를 담을 수 있다는 점에서 훨씬 강력합니다. 여기에 **패턴 매칭(pattern matching)** 이 결합되면, 다른 언어에서 클래스 계층과 `instanceof` 검사, 또는 null 검사로 흩어져 있던 로직이 하나의 정확한 표현이 됩니다.

## 8.1 데이터를 담는 열거형

**예제 8-1** 데이터를 담는 열거형 (`code/ch08-enums-patterns/examples/ex01_enums.rs`)

```rust
//! 예제 8-1: 데이터를 담는 열거형.
//! 실행: cargo run -p ch08-enums-patterns --example ex01_enums

#[derive(Debug, Clone, PartialEq)]
enum Shape {
    Circle { radius: f64 },
    Rectangle { width: f64, height: f64 },
    Triangle(f64, f64, f64), // three side lengths
    Point,
}

impl Shape {
    fn area(&self) -> f64 {
        match self {
            Shape::Circle { radius } => std::f64::consts::PI * radius * radius,
            Shape::Rectangle { width, height } => width * height,
            Shape::Triangle(a, b, c) => {
                // Heron's formula
                let s = (a + b + c) / 2.0;
                (s * (s - a) * (s - b) * (s - c)).sqrt()
            }
            Shape::Point => 0.0,
        }
    }

    fn name(&self) -> &'static str {
        match self {
            Shape::Circle { .. } => "circle",
            Shape::Rectangle { .. } => "rectangle",
            Shape::Triangle(..) => "triangle",
            Shape::Point => "point",
        }
    }
}

// A C-like enum: variants without data, with explicit discriminants.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HttpStatus {
    Ok = 200,
    NotFound = 404,
    InternalError = 500,
}

fn main() {
    let shapes = vec![
        Shape::Circle { radius: 1.0 },
        Shape::Rectangle { width: 3.0, height: 4.0 },
        Shape::Triangle(3.0, 4.0, 5.0),
        Shape::Point,
    ];
    for s in &shapes {
        println!("{:<9} area = {:.3}", s.name(), s.area());
    }

    for status in [HttpStatus::Ok, HttpStatus::NotFound, HttpStatus::InternalError] {
        println!("{status:?} = {}", status as u16);
    }

    // An enum is as large as its largest variant plus a tag.
    println!("size_of::<Shape>() = {}", std::mem::size_of::<Shape>());
    println!("size_of::<HttpStatus>() = {}", std::mem::size_of::<HttpStatus>());
}
```

```text
circle    area = 3.142
rectangle area = 12.000
triangle  area = 6.000
point     area = 0.000
Ok = 200
NotFound = 404
InternalError = 500
size_of::<Shape>() = 32
size_of::<HttpStatus>() = 2
```

`Shape`의 네 변형은 각기 다른 모양의 데이터를 가집니다. 변형의 형태는 구조체와 같은 세 가지입니다.

- `Circle { radius: f64 }`: 이름 붙은 필드를 가진 구조체 형태
- `Triangle(f64, f64, f64)`: 위치로 구분되는 튜플 형태
- `Point`: 데이터가 없는 유닛 형태

변형은 `Shape::Circle { radius: 1.0 }`처럼 열거형 이름으로 한정해 만듭니다. 모든 변형의 타입은 `Shape` 하나이므로, 서로 다른 도형을 `Vec<Shape>` 하나에 담을 수 있습니다. 다른 언어였다면 `Shape` 인터페이스와 구현 클래스 네 개로 표현했을 구조입니다.

열거형에도 `impl` 블록으로 메서드를 붙입니다. `area`와 `name` 메서드는 `match`로 변형을 구분해 각각 다른 계산을 합니다. `match`는 8.3절에서 자세히 다룹니다.

**메모리 표현.** 열거형 값은 "어떤 변형인지"를 나타내는 **태그(tag, 판별자 discriminant)** 와, 가장 큰 변형을 담을 수 있는 공간으로 이루어집니다. `Shape`에서 가장 큰 변형은 `f64` 세 개(24바이트)인 `Triangle`이고, 태그와 정렬을 더해 32바이트가 됩니다. 변형마다 크기가 다르더라도 열거형 값의 크기는 일정하므로 배열이나 벡터에 나란히 담을 수 있습니다. 특정 변형이 다른 변형보다 훨씬 크다면 그 데이터를 17장의 `Box`로 힙에 두어 전체 크기를 줄이기도 합니다.

**C 스타일 열거형.** `HttpStatus`처럼 모든 변형에 데이터가 없는 열거형은 C의 열거형과 같습니다. `= 200`처럼 판별자 값을 직접 정할 수 있고, `as u16`으로 정수로 변환할 수 있습니다. 반대 방향(정수 → 열거형)은 범위 밖의 값이 있을 수 있으므로 `as`로 할 수 없고, `match`나 `TryFrom`으로 직접 구현해야 합니다.

## 8.2 Option: null 없는 세계

null 참조를 발명한 토니 호어(Tony Hoare)는 2009년 이를 "10억 달러짜리 실수"라고 불렀습니다. 어떤 참조든 null일 수 있다면, 참조를 쓰는 모든 곳에서 null을 검사해야 하고, 하나라도 빠뜨리면 `NullPointerException`이나 세그멘테이션 오류가 됩니다. 문제의 핵심은 **"값이 없을 수 있음"이 타입에 드러나지 않는다**는 것입니다.

Rust에는 null이 없습니다. 대신 표준 라이브러리에 다음 열거형이 있습니다.

```rust,ignore
enum Option<T> {
    None,
    Some(T),
}
```

`Option<T>`는 "`T` 타입의 값이 있거나(`Some`) 없음(`None`)"을 표현합니다. `<T>`는 11장에서 배울 제네릭으로, `Option<i32>`, `Option<String>`처럼 어떤 타입에도 쓸 수 있다는 뜻입니다. `Option`, `Some`, `None`은 너무 자주 쓰이므로 `Option::` 없이 바로 쓸 수 있습니다.

핵심은 **`Option<i32>`와 `i32`가 다른 타입**이라는 점입니다. `Option<i32>`를 `i32`처럼 쓸 수 없습니다(8.7절 실수 2). 값을 쓰려면 반드시 `None`인 경우를 처리해야 합니다. 반대로 `i32` 타입의 값은 **절대 비어 있지 않음**이 보장되므로 검사할 필요가 없습니다. 값이 없을 수 있다는 사실이 타입에 드러나고, 컴파일러가 처리를 강제합니다.

**예제 8-2** Option: null 없는 세계 (`code/ch08-enums-patterns/examples/ex02_option.rs`)

```rust
//! 예제 8-2: Option: null 없는 세계.
//! 실행: cargo run -p ch08-enums-patterns --example ex02_option

use std::mem::size_of;

fn find_user(id: u32) -> Option<&'static str> {
    match id {
        1 => Some("ferris"),
        2 => Some("corro"),
        _ => None,
    }
}

fn first_char_upper(name: &str) -> Option<char> {
    let c = name.chars().next()?; // early-return None for an empty string
    Some(c.to_ascii_uppercase())
}

fn main() {
    // Handling both cases with match
    for id in [1, 3] {
        match find_user(id) {
            Some(name) => println!("user {id}: {name}"),
            None => println!("user {id}: not found"),
        }
    }

    // Common combinators
    let name = find_user(2);
    println!("map:        {:?}", name.map(|n| n.len()));
    println!("unwrap_or:  {}", find_user(9).unwrap_or("guest"));
    println!("and_then:   {:?}", name.and_then(first_char_upper));
    println!("filter:     {:?}", name.filter(|n| n.len() > 10));
    println!("is_some:    {}", name.is_some());
    println!("ok_or:      {:?}", find_user(9).ok_or("no such user"));

    // Borrowing the contents without moving them out
    let maybe_title: Option<String> = Some(String::from("Dr."));
    let len = maybe_title.as_ref().map(|t| t.len());
    println!("title len = {len:?}, title still here: {maybe_title:?}");
    println!("as_deref:   {:?}", maybe_title.as_deref());

    // The niche optimization: Option<&T> needs no extra space.
    println!("size_of::<&u64>() = {}, size_of::<Option<&u64>>() = {}", size_of::<&u64>(), size_of::<Option<&u64>>());
    println!("size_of::<u64>() = {}, size_of::<Option<u64>>() = {}", size_of::<u64>(), size_of::<Option<u64>>());
}
```

```text
user 1: ferris
user 3: not found
map:        Some(5)
unwrap_or:  guest
and_then:   Some('C')
filter:     None
is_some:    true
ok_or:      Err("no such user")
title len = Some(3), title still here: Some("Dr.")
as_deref:   Some("Dr.")
size_of::<&u64>() = 8, size_of::<Option<&u64>>() = 8
size_of::<u64>() = 8, size_of::<Option<u64>>() = 16
```

### Option의 주요 메서드

`match`로 두 경우를 모두 처리하는 것이 기본이지만, 자주 쓰는 처리는 메서드로 간결하게 쓸 수 있습니다. 메서드에 넘기는 `|n| n.len()` 같은 것은 15장의 클로저이며, "인수를 받아 값을 돌려주는 작은 함수"로 이해하면 됩니다.

| 메서드 | `Some(v)`일 때 | `None`일 때 | 쓰는 곳 |
|---|---|---|---|
| `map(f)` | `Some(f(v))` | `None` | 값이 있으면 변환 |
| `and_then(f)` | `f(v)` (`Option`을 돌려주는 `f`) | `None` | 실패할 수 있는 단계를 잇기 |
| `filter(p)` | 조건을 만족하면 `Some(v)`, 아니면 `None` | `None` | 조건 검사 |
| `unwrap_or(d)` | `v` | `d` | 기본값 |
| `unwrap_or_default()` | `v` | 타입의 기본값 | 기본값 |
| `ok_or(e)` | `Ok(v)` | `Err(e)` | `Result`로 변환(9장) |
| `is_some()`, `is_none()` | `true`/`false` | `false`/`true` | 존재 여부만 필요할 때 |
| `as_ref()` | `Some(&v)` | `None` | 소유권을 넘기지 않고 내용을 빌리기 |
| `as_deref()` | `Some(&*v)` | `None` | `Option<String>` → `Option<&str>` |
| `take()` | `Some(v)`, 원래 자리는 `None` | `None` | 값을 꺼내 옮기기(4장) |
| `unwrap()`, `expect(msg)` | `v` | **패닉** | 프로토타입, 또는 `None`이 불가능함을 확신할 때 |

`?` 연산자는 `Option`을 돌려주는 함수 안에서 쓸 수 있으며, `None`이면 함수에서 즉시 `None`을 돌려줍니다. `first_char_upper`의 `name.chars().next()?`가 그 예입니다. 9장에서 `Result`와 함께 자세히 다룹니다.

`unwrap`과 `expect`는 `None`일 때 패닉하므로, null 검사를 빠뜨린 것과 비슷한 결과를 낼 수 있습니다. 차이는 그 위험이 **코드에 눈에 띄게 드러난다**는 점입니다. 코드 리뷰에서 `unwrap()`이 보이면 "여기서 `None`이 정말 불가능한가?"를 물어볼 수 있습니다. 테스트와 예제 코드, 그리고 논리적으로 `None`이 불가능한 곳에서만 쓰고, 그 경우에도 이유를 설명하는 메시지와 함께 `expect`를 쓰는 것이 좋습니다.

### 비용이 없는 Option

`Option`이 추가 메모리를 차지할까요? 예제의 마지막 두 줄이 답합니다. `Option<&u64>`는 `&u64`와 크기가 같습니다. Rust의 참조는 절대 null이 아니므로, 컴파일러가 **null 값(0)을 `None`을 표현하는 데 씁니다.** 이 최적화를 **니치 최적화(niche optimization)** 라고 하며, `Box<T>`, `NonZeroU32`, `char` 등 "쓰이지 않는 비트 패턴"이 있는 타입에 모두 적용됩니다. 결과적으로 `Option<&T>`는 C의 nullable 포인터와 기계어 수준에서 완전히 같지만, null 검사를 빠뜨릴 수 없다는 안전성이 더해집니다. 반면 `u64`는 모든 비트 패턴이 유효한 값이므로 `Option<u64>`는 태그를 위한 공간이 필요합니다.

## 8.3 match와 철저성 검사

**예제 8-3** match와 철저성 검사 (`code/ch08-enums-patterns/examples/ex03_match.rs`)

```rust
//! 예제 8-3: match와 철저성 검사.
//! 실행: cargo run -p ch08-enums-patterns --example ex03_match

#[derive(Debug, Clone, Copy)]
enum Coin {
    Penny,
    Nickel,
    Dime,
    Quarter,
}

fn value_in_cents(coin: Coin) -> u32 {
    match coin {
        Coin::Penny => 1,
        Coin::Nickel => 5,
        Coin::Dime => 10,
        Coin::Quarter => 25,
    }
}

fn describe(n: i32) -> &'static str {
    match n {
        i32::MIN..=-1 => "negative",
        0 => "zero",
        1 | 2 | 3 => "small",
        4..=9 => "digit",
        _ => "large", // the catch-all arm
    }
}

fn main() {
    let purse = [Coin::Quarter, Coin::Dime, Coin::Nickel, Coin::Penny];
    let mut total = 0;
    for coin in purse {
        total += value_in_cents(coin);
    }
    println!("total = {total} cents");

    for n in [-5, 0, 2, 7, 42] {
        println!("{n} is {}", describe(n));
    }

    // match is an expression; every arm must produce the same type.
    let flag = true;
    let label = match flag {
        true => "on",
        false => "off",
    };
    println!("flag is {label}");
}
```

```text
total = 41 cents
-5 is negative
0 is zero
2 is small
7 is digit
42 is large
flag is on
```

`match`는 값을 위에서부터 차례로 각 **갈래(arm)** 의 패턴과 비교하고, 처음으로 맞는 갈래의 코드를 실행합니다. 갈래는 `패턴 => 표현식`의 형태이며, `if`처럼 `match` 전체가 표현식이므로 모든 갈래의 값은 같은 타입이어야 합니다.

`match`의 가장 중요한 성질은 **철저성(exhaustiveness)** 입니다. 컴파일러는 패턴들이 값의 가능한 모든 경우를 다루는지 검사하고, 빠진 경우가 있으면 컴파일 오류를 냅니다(8.7절 실수 1). `bool`에 대해 `true`와 `false`를 모두 다뤘는지, 정수 범위가 `i32::MIN`부터 `i32::MAX`까지 빈틈없는지까지 검사합니다.

이 성질의 진가는 코드가 **변할 때** 드러납니다. `Coin`에 `HalfDollar` 변형을 추가했다고 해 봅시다. 다른 언어에서는 `Coin`을 처리하는 모든 `switch` 문을 찾아 새 경우를 추가해야 하고, 하나라도 빠뜨리면 실행 중에 잘못된 동작을 합니다. Rust에서는 컴파일러가 `HalfDollar`를 처리하지 않은 모든 `match`를 정확히 알려 줍니다. 새 변형을 추가하는 일이 "컴파일 오류를 하나씩 고치는" 기계적인 작업이 됩니다.

### 와일드카드 _를 조심해서 쓰기

`_`는 모든 값에 맞는 **와일드카드(wildcard)** 패턴입니다. `describe` 함수처럼 나머지 모든 경우를 한꺼번에 처리할 때 씁니다. 정수처럼 경우가 너무 많아 일일이 나열할 수 없을 때는 필수입니다.

하지만 열거형에 `_`를 쓰면 철저성 검사의 이점을 잃습니다. `Coin`의 `match`에 `_ => 0` 갈래가 있다면, `HalfDollar`를 추가해도 컴파일러는 아무 말도 하지 않고 `HalfDollar`의 가치는 조용히 0이 됩니다. **열거형의 변형은 가능한 한 명시적으로 나열하십시오.** 정말 "나머지 모두"가 같은 처리를 받아야 하는 경우에만 `_`를 씁니다.

> **참고**: 라이브러리의 공개 열거형에 `#[non_exhaustive]` 속성을 붙이면, 다른 크레이트에서 그 열거형을 `match`할 때 `_` 갈래를 강제합니다. 라이브러리 작성자가 나중에 변형을 추가해도 사용자의 코드가 깨지지 않게 하기 위한 장치로, `std::io::ErrorKind`가 대표적인 예입니다.

## 8.4 패턴의 모든 것

패턴은 `match`뿐 아니라 `let`, 함수 매개변수, `for` 반복문, `if let` 등 Rust의 여러 곳에서 쓰입니다. 패턴 문법을 한곳에 모아 살펴봅시다.

**예제 8-4** 패턴의 모든 것 (`code/ch08-enums-patterns/examples/ex04_patterns.rs`)

```rust
//! 예제 8-4: 패턴의 모든 것.
//! 실행: cargo run -p ch08-enums-patterns --example ex04_patterns

#[derive(Debug)]
struct Point {
    x: i32,
    y: i32,
}

#[derive(Debug)]
enum Event {
    Click { at: Point, button: u8 },
    Key(char),
    Resize(u32, u32),
}

fn handle(event: &Event) -> String {
    match event {
        // Nested destructuring with a literal inside
        Event::Click { at: Point { x: 0, y: 0 }, .. } => String::from("click at origin"),
        // Match guard: an extra boolean condition
        Event::Click { at, button } if *button > 1 => format!("secondary click at {at:?}"),
        Event::Click { at: Point { x, y }, .. } => format!("click at ({x}, {y})"),
        // @ binding: test a range and keep the value
        Event::Key(c @ 'a'..='z') => format!("lowercase key {c}"),
        Event::Key(c) => format!("other key {c:?}"),
        Event::Resize(w, h) if w == h => format!("square resize {w}"),
        Event::Resize(w, h) => format!("resize {w}x{h}"),
    }
}

fn summarize(values: &[i32]) -> String {
    // Slice patterns
    match values {
        [] => String::from("empty"),
        [only] => format!("one element: {only}"),
        [first, second] => format!("two elements: {first}, {second}"),
        [first, .., last] => format!("{} elements from {first} to {last}", values.len()),
    }
}

fn main() {
    let events = [
        Event::Click { at: Point { x: 0, y: 0 }, button: 1 },
        Event::Click { at: Point { x: 3, y: 4 }, button: 2 },
        Event::Click { at: Point { x: 5, y: 6 }, button: 1 },
        Event::Key('q'),
        Event::Key('Q'),
        Event::Resize(100, 100),
        Event::Resize(800, 600),
    ];
    for e in &events {
        println!("{}", handle(e));
    }

    for v in [&[][..], &[7], &[1, 2], &[1, 2, 3, 4]] {
        println!("{}", summarize(v));
    }

    // Patterns also appear in let, function parameters and for loops.
    let Point { x: px, y: py } = Point { x: 10, y: 20 };
    let ((a, b), c) = ((1, 2), 3);
    println!("px={px} py={py} a={a} b={b} c={c}");
    for (i, (name, score)) in [("ann", 90), ("bob", 72)].iter().enumerate() {
        println!("{i}: {name} {score}");
    }
}
```

```text
click at origin
secondary click at Point { x: 3, y: 4 }
click at (5, 6)
lowercase key q
other key 'Q'
square resize 100
resize 800x600
empty
one element: 7
two elements: 1, 2
4 elements from 1 to 4
px=10 py=20 a=1 b=2 c=3
0: ann 90
1: bob 72
```

| 패턴 | 예 | 의미 |
|---|---|---|
| 리터럴 | `0`, `'a'`, `"quit"`, `true` | 그 값과 같으면 맞음 |
| 변수 | `x`, `name` | 무엇이든 맞고, 값을 그 이름에 묶음 |
| 와일드카드 | `_` | 무엇이든 맞고, 묶지 않음 |
| 나머지 | `..` | 구조체, 튜플, 슬라이스의 나머지 부분을 무시 |
| 범위 | `1..=5`, `'a'..='z'`, `..=-1` | 범위 안이면 맞음 |
| 또는 | `1 \| 2 \| 3` | 어느 하나라도 맞으면 맞음 |
| 구조 분해 | `Point { x, y }`, `(a, b)`, `Some(v)` | 구조를 열고 안쪽 패턴과 비교 |
| 바인딩 | `c @ 'a'..='z'` | 안쪽 패턴과 비교하면서 전체 값을 `c`에 묶음 |
| 슬라이스 | `[first, .., last]`, `[]`, `[x]` | 길이와 원소로 비교 |
| 참조 | `&x`, `&(a, b)` | 참조를 벗기고 안쪽과 비교 |
| 가드 | `pattern if 조건` | 패턴이 맞고 조건도 참이면 맞음(`match`에서만) |

예제의 `handle` 함수에서 몇 가지를 짚어 봅니다.

**중첩 패턴.** `Event::Click { at: Point { x: 0, y: 0 }, .. }`은 열거형 변형 안의 구조체 필드 안의 리터럴까지 한 번에 비교합니다. 다른 언어였다면 `if`가 서너 겹 중첩되었을 조건입니다.

**가드(guard).** `Event::Click { at, button } if *button > 1`은 패턴이 맞고 추가 조건도 참일 때만 선택됩니다. 가드는 패턴으로 표현할 수 없는 조건(두 필드의 비교 `w == h` 같은)을 쓸 때 유용합니다. 단, 컴파일러는 가드의 조건을 분석하지 않으므로, 가드가 붙은 갈래는 철저성 검사에서 "일부만 다룬다"고 간주됩니다. 그래서 가드 갈래 뒤에는 가드 없는 갈래가 필요합니다.

**@ 바인딩.** `Event::Key(c @ 'a'..='z')`는 문자가 소문자 범위에 있는지 비교하면서 그 문자를 `c`에 묶습니다. 범위 패턴 자체는 값을 묶지 않으므로, 값도 쓰고 싶을 때 `@`를 씁니다.

**순서가 중요합니다.** `match`는 위에서부터 처음 맞는 갈래를 고릅니다. 원점 클릭 갈래를 일반 클릭 갈래 뒤에 두면 절대 선택되지 않습니다. 컴파일러는 이런 도달할 수 없는 갈래에 경고를 띄웁니다.

**슬라이스 패턴.** `summarize`는 슬라이스의 길이와 원소를 패턴으로 구분합니다. `[first, .., last]`는 "원소가 두 개 이상이고, 첫 원소와 마지막 원소를 묶는다"는 뜻입니다. 길이를 검사하고 인덱스로 접근하는 코드보다 짧고, 범위를 벗어난 접근이 불가능합니다.

### 바인딩 모드: 참조를 match할 때

`handle`은 `&Event`를 받아 `match event`로 비교합니다. 그런데 패턴에는 `&`가 없습니다. 어떻게 참조를 열거형 패턴과 비교할 수 있을까요? 그리고 `at`, `button`의 타입은 무엇일까요?

Rust는 참조를 참조가 아닌 패턴과 비교하면 **자동으로 참조를 벗기고, 안에서 묶는 변수들을 참조로 만듭니다.** 이것을 **기본 바인딩 모드(default binding modes)** 또는 "match 인체공학(match ergonomics)"이라고 부릅니다. 그래서 `at`은 `&Point`, `button`은 `&u8`이 되고, 가드에서 `*button > 1`처럼 역참조했습니다. 이 규칙 덕분에 빌린 값을 `match`해도 값이 이동하지 않습니다.

반대로 소유한 값을 `match`하면 패턴의 변수가 값을 **이동**시킵니다(8.7절 실수 4). 값을 다시 써야 한다면 `match &name`처럼 참조를 `match`하는 것이 가장 간단한 해결책입니다.

## 8.5 if let, let-else, while let

`match`는 모든 경우를 다뤄야 하므로, 한 가지 경우에만 관심이 있을 때는 장황합니다. 이를 위한 축약 문법들이 있습니다.

**예제 8-5** if let, let-else, while let, matches! (`code/ch08-enums-patterns/examples/ex05_if_let.rs`)

```rust
//! 예제 8-5: if let, let-else, while let, matches!.
//! 실행: cargo run -p ch08-enums-patterns --example ex05_if_let

fn parse_pair(s: &str) -> Option<(i32, i32)> {
    // let-else: bind on success, otherwise leave the function
    let Some((a, b)) = s.split_once(',') else {
        return None;
    };
    let Ok(a) = a.trim().parse::<i32>() else {
        return None;
    };
    let Ok(b) = b.trim().parse::<i32>() else {
        return None;
    };
    Some((a, b))
}

fn main() {
    // if let: care about one pattern only
    let config_max: Option<u8> = Some(3);
    if let Some(max) = config_max {
        println!("maximum is {max}");
    }

    // if let ... else
    let input = "42x";
    if let Ok(n) = input.parse::<i32>() {
        println!("number {n}");
    } else {
        println!("{input:?} is not a number");
    }

    println!("{:?} {:?} {:?}", parse_pair("3, 4"), parse_pair("3"), parse_pair("a,4"));

    // while let: loop as long as the pattern matches
    let mut stack = vec![1, 2, 3];
    while let Some(top) = stack.pop() {
        print!("{top} ");
    }
    println!();

    // matches!: a pattern test that returns bool
    let c = 'k';
    println!("is lowercase vowel? {}", matches!(c, 'a' | 'e' | 'i' | 'o' | 'u'));
    println!("is in a..=m? {}", matches!(c, 'a'..='m'));
}
```

```text
maximum is 3
"42x" is not a number
Some((3, 4)) None None
3 2 1 
is lowercase vowel? false
is in a..=m? true
```

| 문법 | 동작 | 쓰는 곳 |
|---|---|---|
| `if let P = v { .. }` | 맞으면 블록 실행 | 한 경우만 처리할 때 |
| `if let P = v { .. } else { .. }` | 맞으면 첫 블록, 아니면 둘째 블록 | 두 경우를 처리하되 둘째는 패턴이 필요 없을 때 |
| `let P = v else { 탈출 };` | 맞으면 변수를 묶고 계속, 아니면 `else`에서 반드시 탈출 | 가드 절. 실패를 먼저 걸러 내고 정상 경로를 평평하게 |
| `while let P = v { .. }` | 맞는 동안 반복 | 스택에서 꺼내기, 큐 처리, 이터레이터 수동 순회 |
| `matches!(v, P)` | 맞으면 `true` | 조건식 안에서 패턴 검사 |

`let-else`(Rust 1.65)는 6장 프로젝트에서 이미 썼습니다. 예제의 `parse_pair`처럼 실패할 수 있는 단계를 여러 번 거칠 때 특히 읽기 좋습니다. 각 단계가 실패하면 즉시 함수를 빠져나가므로 성공 경로가 들여쓰기 없이 위에서 아래로 이어집니다. 9장에서 배울 `?` 연산자는 이 패턴을 오류 처리에 맞게 더 간결하게 만든 것입니다.

`if let`과 `match`의 선택은 다음 기준으로 합니다. 두 경우 이상을 각각 다르게 처리하거나 철저성 검사가 필요하면 `match`를, 한 경우에만 관심이 있으면 `if let`을 씁니다.

> **참고**: Rust 1.88부터는 2024 에디션에서 `if let` 조건을 `&&`로 이을 수 있는 **let 체인(let chains)** 을 쓸 수 있습니다. 이 책의 최소 지원 버전(1.85)에서는 쓸 수 없으므로 예제에서는 쓰지 않았지만, 최신 버전을 쓴다면 중첩된 `if let`을 평평하게 만드는 데 유용합니다.
>
> ```rust,ignore
> if let Some(name) = maybe_name
>     && name.len() > 3
>     && let Some(first) = name.chars().next()
> {
>     println!("{name} starts with {first}");
> }
> ```

## 8.6 열거형으로 상태 모델링하기

열거형의 가장 강력한 쓰임새는 **상태(state)** 를 모델링하는 것입니다. 주문이 장바구니, 결제 완료, 배송 중, 취소의 네 상태를 가진다고 해 봅시다. 다른 언어에서 흔히 보는 표현은 다음과 같습니다.

```rust,ignore
struct Order {
    status: String,            // "cart", "paid", "shipped", "cancelled"
    items: Vec<String>,
    amount: Option<u64>,       // only meaningful when paid
    tracking: Option<String>,  // only meaningful when shipped
    cancel_reason: Option<String>,
}
```

이 구조체는 **잘못된 상태를 표현할 수 있습니다.** `status`가 `"cart"`인데 `tracking`이 있는 주문, `status`에 오타(`"shiped"`)가 들어간 주문, 결제 완료인데 `amount`가 `None`인 주문이 모두 타입 검사를 통과합니다. 이런 모순을 막는 책임은 주문을 다루는 모든 코드에 흩어집니다.

열거형으로 표현하면 각 상태가 **그 상태에서만 의미 있는 데이터**를 가집니다.

**예제 8-6** 열거형으로 상태 모델링하기 (`code/ch08-enums-patterns/examples/ex06_state_machine.rs`)

```rust
//! 예제 8-6: 열거형으로 상태 모델링하기.
//! 실행: cargo run -p ch08-enums-patterns --example ex06_state_machine

#[derive(Debug, Clone, PartialEq)]
enum Order {
    Cart { items: Vec<String> },
    Paid { items: Vec<String>, amount: u64 },
    Shipped { items: Vec<String>, tracking: String },
    Cancelled { reason: String },
}

impl Order {
    fn new() -> Self {
        Order::Cart { items: Vec::new() }
    }

    fn add(&mut self, item: &str) -> Result<(), String> {
        match self {
            Order::Cart { items } => {
                items.push(item.to_string());
                Ok(())
            }
            other => Err(format!("cannot add items to a {} order", other.state())),
        }
    }

    // Each transition consumes the old state and returns the new one.
    fn pay(self, amount: u64) -> Result<Order, (Order, String)> {
        match self {
            Order::Cart { items } if !items.is_empty() => Ok(Order::Paid { items, amount }),
            Order::Cart { .. } => Err((self, String::from("cart is empty"))),
            other => {
                let msg = format!("cannot pay a {} order", other.state());
                Err((other, msg))
            }
        }
    }

    fn ship(self, tracking: &str) -> Result<Order, (Order, String)> {
        match self {
            Order::Paid { items, .. } => Ok(Order::Shipped { items, tracking: tracking.to_string() }),
            other => {
                let msg = format!("cannot ship a {} order", other.state());
                Err((other, msg))
            }
        }
    }

    fn cancel(self, reason: &str) -> Order {
        match self {
            Order::Shipped { .. } => self, // too late: nothing changes
            _ => Order::Cancelled { reason: reason.to_string() },
        }
    }

    fn state(&self) -> &'static str {
        match self {
            Order::Cart { .. } => "cart",
            Order::Paid { .. } => "paid",
            Order::Shipped { .. } => "shipped",
            Order::Cancelled { .. } => "cancelled",
        }
    }
}

fn main() {
    let mut order = Order::new();
    order.add("book").unwrap();
    order.add("pen").unwrap();
    println!("1. {order:?}");

    let order = order.pay(2500).expect("payable");
    println!("2. {order:?}");

    let mut order = order;
    println!("3. add after payment: {:?}", order.add("mug"));

    // Shipping a paid order works; shipping it again fails and hands the order back.
    let order = order.ship("TRK-1").expect("shippable");
    let (order, err) = order.ship("TRK-2").unwrap_err();
    println!("4. {err}; still {}", order.state());

    let order = order.cancel("changed my mind");
    println!("5. cancel after shipping keeps state: {}", order.state());

    let empty = Order::new();
    let (_, err) = empty.pay(0).unwrap_err();
    println!("6. {err}");
}
```

```text
1. Cart { items: ["book", "pen"] }
2. Paid { items: ["book", "pen"], amount: 2500 }
3. add after payment: Err("cannot add items to a paid order")
4. cannot ship a shipped order; still shipped
5. cancel after shipping keeps state: shipped
6. cart is empty
```

이제 "결제 금액이 없는 결제 완료 주문"이나 "운송장 번호가 있는 장바구니"는 **표현할 방법 자체가 없습니다.** 이 원칙을 **"잘못된 상태를 표현할 수 없게 만들라(make illegal states unrepresentable)"** 라고 부릅니다.

상태 전이 메서드의 설계에도 주목하십시오.

- `add(&mut self)`는 상태를 바꾸지 않고 내용만 수정하므로 가변 참조로 받습니다. 장바구니가 아니면 오류를 돌려줍니다.
- `pay(self)`, `ship(self)`는 **`self`를 소비하고 새 상태를 돌려줍니다.** 이전 상태의 값은 더 이상 존재하지 않으므로, 결제한 장바구니에 계속 물건을 담는 코드는 컴파일되지 않습니다. 장바구니의 `items`는 복사 없이 새 상태로 이동합니다.
- 전이가 실패하면 `Err((원래 주문, 메시지))`로 **원래 주문을 돌려줍니다.** `self`를 소비했으므로 실패했을 때 돌려주지 않으면 주문이 사라지기 때문입니다. 반환 타입 `Result`는 다음 장에서 정식으로 다룹니다. 지금은 `Ok`와 `Err` 두 변형을 가진 열거형으로 이해하면 됩니다.

`pay`의 `match`에서 `Order::Cart { items } if !items.is_empty()`가 가드를 써서 "비어 있지 않은 장바구니"만 결제를 허용한다는 점, 그리고 다음 갈래 `Order::Cart { .. } => Err((self, ...))`에서 `self`를 통째로 돌려줄 수 있다는 점도 눈여겨보십시오. 첫 갈래의 가드가 실패하면 `items`는 이동하지 않은 것으로 처리되므로 `self`가 온전히 남아 있습니다.

> **더 깊이**: 이 예제는 상태를 런타임 값으로 표현합니다. 22장에서는 상태를 **타입 매개변수**로 표현해, `ship()`을 장바구니 상태의 주문에 호출하는 것 자체를 컴파일 오류로 만드는 **타입 상태(typestate) 패턴**을 배웁니다. 상태가 컴파일 시간에 정해지는 경우에는 타입 상태가, 실행 중에 바뀌는 경우(파일에서 읽어 온 주문 등)에는 이 장의 열거형 방식이 적합합니다.

## 8.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch08-enums-patterns/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 처리하지 않은 경우가 있는 match (E0004)

```rust,compile_fail
enum Direction { North, East, South, West }

fn turn(d: Direction) -> &'static str {
    match d {
        Direction::North => "up",
        Direction::South => "down",
    }
}
```

```text
error[E0004]: non-exhaustive patterns: `Direction::East` and `Direction::West` not covered
 --> src/lib.rs:4:11
  |
4 |     match d {
  |           ^ patterns `Direction::East` and `Direction::West` not covered
  |
note: `Direction` defined here
 --> src/lib.rs:1:6
  |
1 | enum Direction { North, East, South, West }
  |      ^^^^^^^^^          ----         ---- not covered
  |                         |
  |                         not covered
  = note: the matched value is of type `Direction`
help: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern, a match arm with multiple or-patterns as shown, or multiple match arms
  |
6 ~         Direction::South => "down",
7 ~         Direction::East | Direction::West => todo!(),
  |
```

철저성 검사가 동작하는 모습입니다. 컴파일러는 빠진 변형을 정확히 나열하고, 열거형 정의에서 그 변형의 위치까지 표시합니다. `help`의 `todo!()`는 "아직 구현하지 않음"을 뜻하는 매크로로, 실행되면 패닉합니다. 일단 컴파일되게 해 두고 나중에 채울 때 씁니다. 8.3절에서 말한 대로, 여기서 `_ => ...`로 덮기보다 빠진 변형을 명시적으로 처리하는 것이 좋습니다.

### 실수 2: Option을 값처럼 사용 (E0369)

```rust,compile_fail
fn main() {
    let price: Option<u32> = Some(100);
    let total = price + 10;
}
```

```text
error[E0369]: cannot add `{integer}` to `Option<u32>`
 --> src/main.rs:3:23
  |
3 |     let total = price + 10;
  |                 ----- ^ -- {integer}
  |                 |
  |                 Option<u32>
  |
note: `Option<u32>` does not implement `Add<{integer}>`
```

null이 있는 언어에서라면 실행 중 오류가 될 수 있는 코드가 컴파일 오류가 되었습니다. 값이 없는 경우를 어떻게 처리할지 정해야 합니다. `price.map(|p| p + 10)`은 결과도 `Option`으로 유지하고, `price.unwrap_or(0) + 10`은 기본값을 정하며, `let Some(p) = price else { ... }`는 없는 경우를 따로 처리합니다.

### 실수 3: let에 반박 가능한 패턴 (E0005)

```rust,compile_fail
fn main() {
    let value: Option<i32> = Some(5);
    let Some(x) = value;
}
```

```text
error[E0005]: refutable pattern in local binding
 --> src/main.rs:3:9
  |
3 |     let Some(x) = value;
  |         ^^^^^^^ pattern `None` not covered
  |
  = note: `let` bindings require an "irrefutable pattern", like a `struct` or an `enum` with only one variant
  = note: for more information, visit https://doc.rust-lang.org/book/ch19-02-refutability.html
  = note: the matched value is of type `Option<i32>`
help: you might want to use `let...else` to handle the variant that isn't matched
  |
3 |     let Some(x) = value else { todo!() };
  |                         ++++++++++++++++
```

패턴은 **반박 가능(refutable)** 한 것과 **반박 불가능(irrefutable)** 한 것으로 나뉩니다. `Some(x)`는 `None`이 맞지 않으므로 반박 가능하고, `(a, b)`나 `Point { x, y }`는 그 타입의 모든 값에 맞으므로 반박 불가능합니다. 일반 `let`과 함수 매개변수, `for`에는 반박 불가능한 패턴만 쓸 수 있습니다. 반박 가능한 패턴은 `match`, `if let`, `while let`, `let-else`에 씁니다. 컴파일러가 제안하는 `let-else`가 정확히 이 상황을 위한 문법입니다.

### 실수 4: match가 값을 이동시킴 (E0382)

```rust,compile_fail
fn main() {
    let name: Option<String> = Some(String::from("ferris"));
    match name {
        Some(n) => println!("hello {n}"),
        None => {}
    }
    println!("{name:?}");
}
```

```text
error[E0382]: borrow of partially moved value: `name`
 --> src/main.rs:7:16
  |
4 |         Some(n) => println!("hello {n}"),
  |              - value partially moved here
...
7 |     println!("{name:?}");
  |                ^^^^ value borrowed here after partial move
  |
  = note: partial move occurs because value has type `String`, which does not implement the `Copy` trait
help: borrow this binding in the pattern to avoid moving the value
  |
4 |         Some(ref n) => println!("hello {n}"),
  |              +++
```

소유한 값을 `match`하면 패턴 변수 `n`이 안의 `String`을 이동시킵니다. 컴파일러는 `ref` 키워드를 제안합니다. `ref n`은 "이동하지 말고 참조로 묶어라"는 뜻으로, 바인딩 모드가 도입되기 전부터 있던 문법입니다. 현대적인 해결책은 **값 대신 참조를 `match`하는 것**입니다. `match &name { Some(n) => ..., None => ... }`이라고 쓰면 8.4절의 바인딩 모드가 `n`을 자동으로 `&String`으로 만듭니다. `name.as_ref()`나 `name.as_deref()`를 `match`하는 것도 같은 효과를 냅니다.

### 실수 5: 갈래마다 다른 타입 (E0308)

```rust,compile_fail
fn main() {
    let n = 3;
    let s = match n {
        0 => "zero",
        _ => n,
    };
}
```

```text
error[E0308]: `match` arms have incompatible types
 --> src/main.rs:5:14
  |
3 |       let s = match n {
  |  _____________-
4 | |         0 => "zero",
  | |              ------ this is found to be of type `&str`
5 | |         _ => n,
  | |              ^ expected `&str`, found integer
6 | |     };
  | |_____- `match` arms have incompatible types
```

3장의 `if`와 같은 규칙입니다. 왼쪽에 그어진 선이 `match` 표현식 전체의 범위를 보여 줍니다. 숫자를 문자열로 바꾸려 했다면 `_ => n.to_string()`처럼 두 갈래를 `String`으로 맞춰야 합니다(첫 갈래도 `String::from("zero")`). 정말로 서로 다른 종류의 값을 돌려줘야 한다면, 그것을 표현하는 열거형을 만드는 것이 Rust의 방식입니다.

### 실수 6(논리 오류): 상수 대신 새 변수를 묶는 패턴

```rust,ignore
fn check(n: u32) -> &'static str {
    let max = 100;
    match n {
        max => "at the limit",
        _ => "below",
    }
}
```

```text
warning: unreachable pattern
 --> src/lib.rs:5:9
  |
4 |         max => "at the limit",
  |         --- matches any value
5 |         _ => "below",
  |         ^ no value can reach this
  |
note: there is a binding of the same name; if you meant to pattern match against the value of that binding, that is a feature of constants that is not available for `let` bindings
```

이 코드는 컴파일되지만, `check(5)`가 `"at the limit"`을 돌려줍니다. 패턴 위치의 `max`는 바깥 변수 `max`의 값과 비교하는 것이 아니라, **새 변수 `max`를 만들어 무엇이든 묶는** 변수 패턴이기 때문입니다. 다행히 컴파일러가 둘째 갈래에 도달할 수 없다고 경고하고, `note`에서 정확한 원인까지 설명합니다. 경고를 무시하지 말아야 하는 이유입니다.

패턴에서 값과 비교하려면 `const MAX: u32 = 100;`처럼 **상수**를 쓰거나(상수 이름은 패턴에서 값으로 취급됩니다), 가드로 `m if m == max =>`라고 씁니다. 상수 이름을 대문자로 짓는 관례가 이 혼동을 줄여 줍니다.

## 8.8 설계 관점: 타입으로 경우를 나누기

이 장의 핵심 메시지는 다음과 같습니다. **프로그램의 데이터가 여러 경우 중 하나라면, 그것을 열거형으로 표현하라.**

**불리언 대신 열거형.** `fn connect(secure: bool, verbose: bool)`을 호출하는 `connect(true, false)`는 무엇이 무엇인지 알 수 없습니다. `connect(Transport::Tls, Logging::Quiet)`은 읽는 즉시 의미가 분명하고, 인수 순서를 바꾸면 컴파일 오류가 납니다. 나중에 세 번째 전송 방식이 생겨도 `bool`과 달리 확장할 수 있습니다.

**문자열 대신 열거형.** 6장 프로젝트의 명령 이름, 앞 절 예시의 `status: String`처럼 정해진 값 중 하나만 올 수 있는 데이터를 문자열로 두면 오타가 실행 중에야 드러납니다. 입력 경계에서 문자열을 열거형으로 **파싱**하고, 내부에서는 열거형만 다루십시오. 연습 문제 2가 6장의 명령을 이렇게 바꿉니다. 7장의 "검증하지 말고 파싱하라"가 여기서도 적용됩니다.

**`Option` 필드의 묶음 대신 열거형.** 여러 `Option` 필드가 "이 필드가 `Some`이면 저 필드도 `Some`이어야 한다" 같은 관계를 가진다면, 그 관계를 변형으로 표현하는 열거형을 찾으십시오. 8.6절의 주문이 그 예입니다.

**구조체와 열거형을 조합하라.** 실제 타입은 대개 둘의 조합입니다. 공통 데이터는 구조체의 필드로, 경우마다 다른 데이터는 열거형 필드로 둡니다. 예를 들어 `struct Order { id: u64, customer: String, state: OrderState }`처럼 모든 상태에 공통인 ID와 고객은 구조체에, 상태별 데이터는 `OrderState` 열거형에 둡니다.

열거형은 "닫힌" 경우의 집합에 적합합니다. 가능한 경우를 라이브러리 작성자가 모두 알고, 그 경우들에 대한 **연산**이 자주 추가되는 상황입니다(`area`, `perimeter`, `name`, ...). 반대로 경우의 집합이 열려 있어 사용자가 새 경우를 추가할 수 있어야 한다면(사용자 정의 도형) 12장의 트레이트가 적합합니다. 이 둘 사이의 선택은 12장에서 다시 다룹니다.

## 요약

- 열거형은 여러 변형 중 하나를 표현한다. 각 변형은 유닛, 튜플, 구조체 형태의 서로 다른 데이터를 담을 수 있다.
- 열거형 값의 크기는 가장 큰 변형에 태그를 더한 것이다. 데이터 없는 열거형은 판별자를 정하고 `as`로 정수로 바꿀 수 있다.
- Rust에는 null이 없고 `Option<T>`가 그 역할을 한다. `Option<T>`와 `T`는 다른 타입이므로 `None`의 처리가 강제된다. `Option<&T>`는 니치 최적화로 추가 비용이 없다.
- `match`는 모든 경우를 다뤘는지 컴파일 시간에 검사한다. 열거형에 `_`를 쓰면 이 검사의 이점을 잃는다.
- 패턴은 리터럴, 변수, `_`, `..`, 범위, `|`, 구조 분해, `@`, 슬라이스, 참조, 가드를 조합한다. 갈래는 위에서부터 비교된다.
- 참조를 `match`하면 바인딩 모드에 따라 변수가 참조로 묶이므로 값이 이동하지 않는다. 소유한 값을 `match`하면 이동한다.
- 한 경우만 처리할 때는 `if let`, 실패를 먼저 걸러 낼 때는 `let-else`, 반복할 때는 `while let`, 조건식에서는 `matches!`를 쓴다.
- 상태를 열거형으로 모델링하면 잘못된 상태를 표현할 수 없게 된다. 상태 전이는 `self`를 소비하고 새 상태를 돌려주는 메서드로 표현한다.

## 퀴즈

**문제 1.** 다음 코드의 출력은 무엇일까요?

```rust,ignore
fn main() {
    let v = [1, 5, 10, 50];
    for n in v {
        let s = match n {
            1 | 2 => "tiny",
            3..=9 => "small",
            x if x % 10 == 0 => "round",
            _ => "other",
        };
        print!("{s} ");
    }
}
```

<details>
<summary>정답 보기</summary>

**`tiny small round round`** 입니다. 1은 첫 갈래, 5는 범위 갈래, 10과 50은 가드 갈래에 맞습니다.

</details>

**문제 2.** 다음 중 `Some(x)` 패턴과 같은 성격(반박 가능)의 패턴은 무엇일까요?

1. `(a, b)`
2. `Point { x, y }`
3. `[first, ..]`
4. `_`

<details>
<summary>정답 보기</summary>

**3번**입니다. `[first, ..]`는 원소가 하나 이상인 슬라이스에만 맞으므로, 빈 슬라이스에 대해 반박될 수 있습니다. 1, 2번은 해당 타입의 모든 값에 맞고, 4번은 무엇에나 맞습니다. (배열 `[T; N]`처럼 길이가 정해진 타입에 대해서는 반박 불가능할 수도 있습니다.)

</details>

**문제 3.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let name: Option<String> = Some(String::from("ferris"));
    if let Some(n) = &name {
        println!("{n}");
    }
    println!("{name:?}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** `&name`을 패턴과 비교하므로 바인딩 모드에 의해 `n`은 `&String`이 되고, `name`은 이동하지 않습니다. 실수 4의 해결책입니다.

</details>

**문제 4.** 64비트 시스템에서 `Option<Box<i32>>`의 크기는 몇 바이트일까요?

<details>
<summary>정답 보기</summary>

**8바이트**입니다. `Box<i32>`는 null이 아닌 포인터이므로 니치 최적화가 적용되어 `None`을 null로 표현합니다. `Box<i32>` 자체의 크기와 같습니다.

</details>

**문제 5.** 열거형 `enum Level { Low, Mid, High }`에 대한 `match`에서 `_ => ...` 갈래를 쓰는 대신 세 변형을 모두 명시하는 것이 좋은 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

나중에 `Level`에 새 변형(예: `Critical`)이 추가되었을 때, 변형을 명시한 `match`는 컴파일 오류로 새 경우를 처리하라고 알려 주지만, `_` 갈래가 있으면 새 변형이 조용히 `_`의 처리를 받기 때문입니다. 철저성 검사의 이점을 유지하기 위해서입니다.

</details>

**문제 6.** 다음 `match`는 컴파일될까요?

```rust,ignore
fn classify(n: u8) -> &'static str {
    match n {
        0..=99 => "two digits or less",
        100..=255 => "three digits",
    }
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** `u8`의 범위는 0~255이므로 두 범위가 모든 값을 덮습니다. 컴파일러는 정수 범위 패턴의 철저성도 검사합니다. 범위를 `100..=254`로 바꾸면 `255_u8`가 빠졌다는 `E0004` 오류가 납니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch08-enums-patterns/src/solutions.rs`에 있습니다.

### 연습 문제 1: 신호등

빨강, 노랑, 초록 세 상태를 가진 `Light` 열거형을 만들고, 다음 상태를 돌려주는 `next(self)`(빨강 → 초록 → 노랑 → 빨강)와 각 상태의 지속 시간(초)을 돌려주는 `duration_secs(self)`(빨강 30, 노랑 3, 초록 25)를 구현하십시오.

<details>
<summary>정답 보기</summary>

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Light {
    Red,
    Yellow,
    Green,
}

impl Light {
    pub fn next(self) -> Light {
        match self {
            Light::Red => Light::Green,
            Light::Green => Light::Yellow,
            Light::Yellow => Light::Red,
        }
    }

    pub fn duration_secs(self) -> u32 {
        match self {
            Light::Red => 30,
            Light::Yellow => 3,
            Light::Green => 25,
        }
    }
}
```

데이터 없는 작은 열거형이므로 `Copy`를 파생하고 `self`로 받습니다. 두 `match` 모두 `_` 없이 세 변형을 명시했으므로, 예를 들어 깜빡이는 노랑(`FlashingYellow`)을 추가하면 두 메서드 모두에서 컴파일 오류가 나서 처리를 잊을 수 없습니다.

</details>

### 연습 문제 2: 명령을 열거형으로

6장 할 일 프로그램의 명령을 열거형 `Command`로 표현하고, 문자열 한 줄을 해석하는 `parse_command(line: &str) -> Result<Command, ParseError>`를 작성하십시오.

- `Command`: `Add(String)`, `List`, `Done(usize)`, `Undo(usize)`, `Remove(usize)`, `Clear`, `Help`, `Quit`
- `ParseError`: `Empty`(빈 줄), `MissingArgument(&'static str)`(인수가 필요한 명령에 인수가 없음), `BadNumber(String)`(1 이상의 정수가 아님), `Unknown(String)`(모르는 명령)
- 별칭: `ls`는 `list`, `rm`은 `remove`, `?`는 `help`, `exit`는 `quit`

번호는 사용자가 입력한 그대로(1부터) 저장합니다. 범위 검사는 목록을 아는 쪽에서 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn parse_command(line: &str) -> Result<Command, ParseError> {
    let line = line.trim();
    let (word, arg) = line.split_once(' ').unwrap_or((line, ""));
    let arg = arg.trim();

    let number = |name: &'static str| -> Result<usize, ParseError> {
        if arg.is_empty() {
            return Err(ParseError::MissingArgument(name));
        }
        match arg.parse::<usize>() {
            Ok(n) if n >= 1 => Ok(n),
            _ => Err(ParseError::BadNumber(arg.to_string())),
        }
    };

    match word {
        "" => Err(ParseError::Empty),
        "add" if arg.is_empty() => Err(ParseError::MissingArgument("add")),
        "add" => Ok(Command::Add(arg.to_string())),
        "list" | "ls" => Ok(Command::List),
        "done" => number("done").map(Command::Done),
        "undo" => number("undo").map(Command::Undo),
        "remove" | "rm" => number("remove").map(Command::Remove),
        "clear" => Ok(Command::Clear),
        "help" | "?" => Ok(Command::Help),
        "quit" | "exit" => Ok(Command::Quit),
        other => Err(ParseError::Unknown(other.to_string())),
    }
}
```

`match`는 문자열 슬라이스도 리터럴 패턴과 비교할 수 있습니다. 6장의 긴 `else if` 사슬이 표처럼 읽히는 `match`가 되었고, 별칭은 `|` 패턴으로 간단히 처리했습니다. `"add" if arg.is_empty()`처럼 같은 리터럴에 가드를 붙인 갈래를 먼저 두어 인수가 없는 경우를 걸러 냈습니다.

`number`는 15장에서 배울 클로저로, 주변 변수 `arg`를 사용하는 작은 함수입니다. 세 명령이 같은 번호 해석 로직을 공유합니다. `number("done").map(Command::Done)`에서 `Command::Done`을 함수처럼 넘긴 점도 눈여겨보십시오. 튜플 형태의 열거형 변형은 그 자체로 "값을 받아 열거형을 만드는 함수"입니다.

가장 중요한 변화는 **해석과 실행이 분리**되었다는 것입니다. 해석이 성공하면 이후 코드는 `Command`만 다루므로 명령 이름의 오타가 있을 수 없고, 실행부에서 `match command`로 모든 명령을 처리했는지 컴파일러가 검사합니다. 14장에서 이 함수를 할 일 프로그램에 연결합니다.

</details>

### 연습 문제 3: Option 조합기로 설정 읽기

`"key = value"` 형식의 줄로 이루어진 설정 문자열에서 `port` 키를 찾아 값을 `u16`으로 돌려주는 함수 `port_from_config(config: &str, default: u16) -> u16`을 작성하십시오. 키가 없거나, `=`가 없는 줄이 섞여 있거나, 값이 `u16` 범위가 아니면 `default`를 돌려줍니다. `match`나 `if`를 쓰지 않고 `Option`의 메서드만으로 작성해 보십시오.

<details>
<summary>정답 보기</summary>

```rust
fn port_from_config(config: &str, default: u16) -> u16 {
    config
        .lines()
        .find_map(|line| {
            let (k, v) = line.split_once('=')?;
            if k.trim() == "port" { Some(v.trim()) } else { None }
        })
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(default)
}
```

16장에서 배울 이터레이터의 `find_map`은 각 줄에 클로저를 적용해 처음으로 `Some`을 돌려주는 결과를 찾습니다. 클로저 안에서는 `?`로 `=`가 없는 줄을 건너뛰고, 키가 `port`인 줄의 값 슬라이스를 돌려줍니다(엄밀히는 `if`를 한 번 썼지만, `(k.trim() == "port").then_some(v.trim())`으로 바꿀 수도 있습니다). 그 결과에 `and_then`으로 파싱을 잇고, 마지막에 `unwrap_or`로 기본값을 정합니다.

각 단계가 "실패하면 `None`"이라는 같은 규칙을 따르므로, 실패 경우를 하나하나 처리하는 코드 없이 정상 경로만 쓰면 됩니다. 이렇게 이어지는 메서드 사슬이 길어지면 읽기 어려울 수 있으므로, 세 단계를 넘어가면 `let-else`로 단계를 나누는 것도 고려하십시오.

</details>

### 연습 문제 4 (도전): 자판기 상태 기계

자판기를 상태 기계로 모델링하십시오.

- 상태: `Idle`(대기), `Collecting { inserted }`(동전 투입 중), `Dispensing { change }`(상품과 거스름돈 배출 중)
- 입력: `Coin(u32)`, `Select { price }`, `Cancel`, `Take`
- `step(self, input) -> (Vending, Option<u32>)`: 다음 상태와, 사용자에게 돌려줄 돈이 있으면 그 금액을 돌려준다.

규칙: 대기 중이거나 투입 중에 동전을 넣으면 투입 금액이 늘어납니다. 투입 금액이 가격 이상일 때 선택하면 배출 상태가 됩니다. 투입 중에 취소하면 투입한 돈을 모두 돌려주고 대기 상태가 됩니다. 배출 중에 꺼내면 거스름돈(있다면)을 돌려주고 대기 상태가 됩니다. 그 밖의 모든 조합은 무시하고 상태를 유지합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
impl Vending {
    pub fn step(self, input: Input) -> (Vending, Option<u32>) {
        match (self, input) {
            (Vending::Idle, Input::Coin(c)) => (Vending::Collecting { inserted: c }, None),
            (Vending::Collecting { inserted }, Input::Coin(c)) => {
                (Vending::Collecting { inserted: inserted + c }, None)
            }
            (Vending::Collecting { inserted }, Input::Select { price }) if inserted >= price => {
                (Vending::Dispensing { change: inserted - price }, None)
            }
            (Vending::Collecting { inserted }, Input::Cancel) => (Vending::Idle, Some(inserted)),
            (Vending::Dispensing { change }, Input::Take) => {
                (Vending::Idle, if change > 0 { Some(change) } else { None })
            }
            (state, _) => (state, None),
        }
    }
}
```

**상태와 입력의 튜플을 `match`하는 것**이 상태 기계를 표현하는 관용적인 방법입니다. 각 갈래가 "이 상태에서 이 입력이 오면"이라는 전이 규칙 하나에 대응하므로, 갈래 목록이 곧 상태 전이표가 됩니다.

마지막 갈래 `(state, _)`는 "그 밖의 모든 조합"을 처리하는데, 여기서는 `_`가 정당합니다. 요구 사항 자체가 "나머지는 무시"이기 때문입니다. 대신 이 갈래 때문에 새 상태나 입력을 추가해도 컴파일러가 알려 주지 않는다는 점을 기억해야 합니다. 갈래를 추가할 때 이 마지막 갈래가 새 조합을 의도치 않게 삼키지 않는지 테스트로 확인하십시오.

투입 금액이 부족할 때 선택한 경우는 가드가 실패해 마지막 갈래로 떨어지므로 상태가 유지됩니다. 정답 파일의 `vending_flow` 테스트가 이 경우를 포함한 전체 흐름을 확인합니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 6장 "Enums and Pattern Matching", 19장 "Patterns and Matching"
- `std::option` 모듈 문서: `Option`의 모든 메서드와, 어떤 메서드를 언제 쓰는지에 대한 안내
- Yaron Minsky, "Effective ML"의 "Make illegal states unrepresentable": 8.6절의 원칙이 처음 널리 알려진 강연

다음 장에서는 `Option`의 형제인 `Result`로 오류를 다루는 법을 배웁니다. 이 장의 주문 예제에서 잠깐 본 `Ok`와 `Err`가 Rust 오류 처리의 전부라고 해도 과언이 아닙니다.
