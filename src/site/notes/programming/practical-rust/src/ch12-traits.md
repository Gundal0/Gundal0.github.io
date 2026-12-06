---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch12-traits/","dg-note-properties":{}}
---


# 12장 트레이트

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 트레이트를 정의하고 여러 타입에 구현하며, 기본 메서드로 공통 동작을 제공할 수 있다.
> - `impl Trait`, 제네릭 바운드, `where` 절로 트레이트를 요구하는 함수를 쓰고, 셋의 차이를 설명할 수 있다.
> - 블랭킷 구현과 조건부 구현이 무엇인지 설명할 수 있다.
> - 반환 위치의 `impl Trait`로 구체 타입을 숨길 수 있다.
> - 트레이트 객체(`dyn Trait`)로 서로 다른 타입을 한 컬렉션에 담고, 정적 디스패치와 동적 디스패치를 비교해 고를 수 있다.
> - 고아 규칙을 설명하고 뉴타입 패턴으로 우회할 수 있다.
> - `Display`, `From`, `FromStr`, 연산자 트레이트, `Iterator` 등 표준 트레이트를 구현할 수 있다.

**트레이트(trait)** 는 타입이 가져야 할 동작의 집합을 정의합니다. 다른 언어의 인터페이스(Java, C#, Go)나 타입 클래스(Haskell)와 비슷합니다. 지금까지 우리는 트레이트를 여러 번 만났습니다. `derive`로 얻은 `Debug`와 `Clone`, 7장에서 직접 구현한 `Display`, 9장의 `Error`와 `From`, 11장의 바운드로 쓴 `PartialOrd`가 모두 트레이트입니다.

이 장에서는 트레이트를 직접 정의하고, 트레이트로 **다형성(polymorphism)** 을 표현하는 두 가지 방식, 즉 11장의 제네릭(정적 디스패치)과 트레이트 객체(동적 디스패치)를 비교합니다. Rust에는 클래스 상속이 없습니다. 공통 동작은 트레이트로, 데이터의 공유는 구조체의 조합(composition)으로 표현합니다.

## 12.1 트레이트 정의와 구현

**예제 12-1** 트레이트 정의, 구현, 기본 메서드 (`code/ch12-traits/examples/ex01_define.rs`)

```rust
//! 예제 12-1: 트레이트 정의, 구현, 기본 메서드.
//! 실행: cargo run -p ch12-traits --example ex01_define

trait Summary {
    // Required: every implementor must provide this.
    fn author(&self) -> String;

    // Provided: a default body that implementors may override.
    fn summarize(&self) -> String {
        format!("(read more from {}...)", self.author())
    }
}

struct Article {
    title: String,
    author: String,
    body: String,
}

struct Post {
    username: String,
    text: String,
    reposts: u32,
}

impl Summary for Article {
    fn author(&self) -> String {
        self.author.clone()
    }

    fn summarize(&self) -> String {
        let preview: String = self.body.chars().take(20).collect();
        format!("{}, by {} - {preview}...", self.title, self.author)
    }
}

impl Summary for Post {
    fn author(&self) -> String {
        format!("@{}", self.username)
    }
    // `summarize` is not overridden: the default is used.
}

// Traits can be implemented for types we did not define, too.
impl Summary for i32 {
    fn author(&self) -> String {
        String::from("the number line")
    }
}

fn main() {
    let article = Article {
        title: String::from("Traits in Rust"),
        author: String::from("goose"),
        body: String::from("A trait defines shared behavior in an abstract way."),
    };
    let post = Post { username: String::from("ferris"), text: String::from("hello"), reposts: 3 };

    println!("{}", article.summarize());
    println!("{} [{} reposts, {} chars]", post.summarize(), post.reposts, post.text.len());
    println!("{}", 42.summarize());
}
```

```text
Traits in Rust, by goose - A trait defines shar...
(read more from @ferris...) [3 reposts, 5 chars]
(read more from the number line...)
```

`trait Summary { ... }`는 트레이트를 정의합니다. 트레이트 안에는 메서드의 시그니처를 나열합니다. 시그니처만 있고 본문이 없는 메서드(`author`)는 **필수 메서드(required method)** 로, 트레이트를 구현하는 모든 타입이 반드시 구현해야 합니다. 본문이 있는 메서드(`summarize`)는 **기본 메서드(provided method)** 로, 구현하는 타입이 그대로 쓰거나 재정의(override)할 수 있습니다.

`impl Summary for Article { ... }`는 `Article` 타입에 `Summary` 트레이트를 구현합니다. 7장의 `impl Article { ... }`과 달리 트레이트 이름과 `for`가 들어가며, 블록 안에는 트레이트가 요구하는 메서드만 둘 수 있습니다. `Article`은 `summarize`를 재정의했고, `Post`는 기본 구현을 그대로 썼습니다.

기본 메서드는 같은 트레이트의 다른 메서드를 호출할 수 있습니다. 기본 `summarize`가 필수 메서드 `author`를 호출하는 것처럼, **작은 필수 메서드 몇 개를 구현하면 많은 기능을 무료로 얻는** 설계가 트레이트의 전형적인 형태입니다. 16장의 `Iterator`가 극단적인 예입니다. `next` 하나만 구현하면 `map`, `filter`, `sum` 등 70개가 넘는 메서드를 얻습니다.

예제의 마지막 부분처럼 우리가 정의한 트레이트를 `i32` 같은 표준 타입에 구현할 수도 있습니다. 어떤 조합이 허용되는지는 12.6절의 고아 규칙이 정합니다.

> **참고**: 트레이트는 다른 트레이트를 전제로 할 수 있습니다. `trait Report: Summary + Display { ... }`는 "`Report`를 구현하려면 `Summary`와 `Display`도 구현해야 한다"는 뜻이며, 이때 `Summary`와 `Display`를 `Report`의 **상위 트레이트(supertrait)** 라고 부릅니다. 9장의 `Error` 트레이트가 `Debug + Display`를 상위 트레이트로 요구하는 것이 그 예입니다. 상속처럼 보이지만 데이터는 물려받지 않으며, "이 능력이 있으면 저 능력도 있다"는 조건일 뿐입니다.

## 12.2 트레이트 바운드와 where 절

트레이트의 진가는 **트레이트를 구현한 어떤 타입이든 받는 함수**를 쓸 때 드러납니다.

**예제 12-2** 트레이트를 매개변수로, 바운드, where 절, 블랭킷 구현 (`code/ch12-traits/examples/ex02_bounds.rs`)

```rust
//! 예제 12-2: 트레이트를 매개변수로, 바운드, where 절, 블랭킷 구현.
//! 실행: cargo run -p ch12-traits --example ex02_bounds

use std::fmt::{Debug, Display};

trait Describe {
    fn describe(&self) -> String;
}

// Blanket implementation: every type that implements Display gets Describe for free.
impl<T: Display> Describe for T {
    fn describe(&self) -> String {
        format!("<<{self}>>")
    }
}

// Three equivalent ways to write "any type that implements Describe".
fn show_impl(item: &impl Describe) -> String {
    item.describe()
}

fn show_generic<T: Describe>(item: &T) -> String {
    item.describe()
}

fn show_where<T>(item: &T) -> String
where
    T: Describe,
{
    item.describe()
}

// Multiple bounds, and different bounds for different parameters.
fn compare_and_print<T, U>(a: &T, b: &T, label: &U) -> String
where
    T: PartialOrd + Display,
    U: Debug + ?Sized,
{
    let bigger = if a >= b { a } else { b };
    format!("{label:?}: bigger is {bigger}")
}

// `impl Trait` arguments are independent types; generic T forces the same type.
fn both_impl(a: &impl Display, b: &impl Display) -> String {
    format!("{a} & {b}")
}

fn both_same<T: Display>(a: &T, b: &T) -> String {
    format!("{a} & {b}")
}

fn main() {
    println!("{}", show_impl(&3.5));
    println!("{}", show_generic(&"text"));
    println!("{}", show_where(&'x'));
    println!("{}", compare_and_print(&3, &9, "ints"));
    println!("{}", both_impl(&1, &"one")); // two different types: fine
    println!("{}", both_same(&1, &2)); // must be the same type
    // both_same(&1, &"one"); // error[E0308]: mismatched types
}
```

```text
<<3.5>>
<<text>>
<<x>>
"ints": bigger is 9
1 & one
1 & 2
```

"`Describe`를 구현하는 어떤 타입이든"을 표현하는 방법이 세 가지 있습니다.

```rust,ignore
fn show_impl(item: &impl Describe) -> String            // impl Trait in argument position
fn show_generic<T: Describe>(item: &T) -> String        // generic with an inline bound
fn show_where<T>(item: &T) -> String where T: Describe  // generic with a where clause
```

세 형태는 같은 코드로 컴파일됩니다. 모두 11장의 단형화를 따르는 제네릭 함수입니다. 선택 기준은 가독성입니다.

- **인수 위치의 `impl Trait`** 는 짧고 읽기 쉽습니다. 타입 매개변수에 이름을 붙일 필요가 없을 때 씁니다.
- **인라인 바운드** `<T: Describe>`는 같은 타입을 여러 곳에서 언급해야 할 때 씁니다. `both_same<T: Display>(a: &T, b: &T)`는 두 인수가 **같은 타입**이어야 함을 표현하는데, `both_impl(a: &impl Display, b: &impl Display)`는 두 인수가 서로 다른 타입이어도 됩니다.
- **`where` 절**은 바운드가 많거나 길 때 시그니처를 읽기 쉽게 합니다. `compare_and_print`처럼 타입 매개변수가 여럿이고 각자 바운드가 다른 경우에 씁니다.

`U: Debug + ?Sized`의 `?Sized`는 "`U`의 크기가 컴파일 시간에 정해지지 않아도 된다"는 뜻입니다. 타입 매개변수는 기본적으로 크기가 알려진(`Sized`) 타입만 받는데, `str`처럼 크기가 정해지지 않은 타입도 참조 뒤에서는 받을 수 있게 하는 것입니다. 예제에서 `label`로 `&str`을 넘기면 `U`가 `str`이 됩니다. 22장에서 자세히 다룹니다.

### 블랭킷 구현과 조건부 구현

예제의 `impl<T: Display> Describe for T`는 **블랭킷 구현(blanket implementation)** 입니다. "`Display`를 구현하는 **모든** 타입에 `Describe`를 구현한다"는 뜻이며, 그 덕분에 `f64`, `&str`, `char`에 따로 구현하지 않아도 `describe`를 호출할 수 있었습니다.

표준 라이브러리는 블랭킷 구현을 많이 씁니다. 7장에서 `Display`를 구현하면 `to_string()`이 생긴다고 했는데, 그 이유가 `impl<T: Display + ?Sized> ToString for T`라는 블랭킷 구현입니다. 9장에서 `From`을 구현하면 반대 방향의 `Into`가 생긴다고 했던 것도 `impl<T, U: From<T>> Into<U> for T` 덕분입니다.

11장에서 본 `impl<T: Bound> Type<T>`, 즉 조건을 만족할 때만 메서드를 제공하는 방식은 트레이트 구현에도 똑같이 쓰입니다. `#[derive(PartialEq)]`가 만드는 구현이 `impl<T: PartialEq> PartialEq for Pair<T>` 형태인 것이 그 예입니다(11장 연습 문제 2). 원소가 비교 가능할 때만 컨테이너도 비교 가능한 것입니다.

## 12.3 반환 위치의 impl Trait

`impl Trait`는 반환 타입 자리에도 쓸 수 있습니다. 의미는 인수 위치와 다릅니다.

**예제 12-3** 반환 위치의 impl Trait (`code/ch12-traits/examples/ex03_impl_trait.rs`)

```rust
//! 예제 12-3: 반환 위치의 impl Trait.
//! 실행: cargo run -p ch12-traits --example ex03_impl_trait

use std::fmt::Display;

// The caller only knows "some type that implements Display".
fn make_label(n: u32) -> impl Display {
    format!("item-{n:03}")
}

// Very useful for iterators and closures, whose concrete types are long or unnameable.
fn evens(limit: u32) -> impl Iterator<Item = u32> {
    (0..limit).filter(|n| n % 2 == 0)
}

fn multiplier(factor: i32) -> impl Fn(i32) -> i32 {
    move |x| x * factor
}

fn main() {
    let label = make_label(7);
    println!("{label}");
    // label.len(); // error[E0599]: the concrete String is hidden behind `impl Display`

    let v: Vec<u32> = evens(10).collect();
    println!("{v:?}");

    let triple = multiplier(3);
    println!("{}", triple(14));
}
```

```text
item-007
[0, 2, 4, 6, 8]
42
```

`fn make_label(n: u32) -> impl Display`는 "이 함수는 `Display`를 구현하는 **어떤 하나의 구체 타입**을 돌려준다. 그 타입이 무엇인지는 알려 주지 않겠다"는 뜻입니다. 구체 타입은 함수 작성자가 정하고(여기서는 `String`), 호출하는 쪽은 `Display`의 기능만 쓸 수 있습니다. `label.len()`은 컴파일되지 않습니다. 이렇게 구현을 숨겨 두면, 나중에 반환 타입을 바꿔도 호출하는 코드가 깨지지 않습니다.

반환 위치의 `impl Trait`가 가장 빛나는 곳은 이터레이터와 클로저입니다. `(0..limit).filter(|n| n % 2 == 0)`의 실제 타입은 `Filter<Range<u32>, {closure@...}>`인데, 클로저의 타입은 이름이 없어서 **직접 적을 수조차 없습니다.** `impl Iterator<Item = u32>`는 그 타입을 적지 않고도 돌려줄 수 있게 해 줍니다. 15장과 16장에서 자주 쓰게 될 형태입니다.

반환 위치의 `impl Trait`에는 중요한 제약이 있습니다. **함수가 돌려주는 구체 타입은 하나여야 합니다.** `if`의 두 갈래에서 서로 다른 이터레이터를 돌려주면 컴파일 오류입니다(12.8절 실수 6). 경우에 따라 다른 타입을 돌려줘야 한다면 다음 절의 트레이트 객체가 필요합니다.

> **참고**: 2024 에디션에서는 반환 위치의 `impl Trait`가 함수의 모든 라이프타임 매개변수를 자동으로 "캡처"하도록 규칙이 바뀌었습니다. 대부분의 코드에서는 차이를 느끼지 못하지만, 이전 에디션의 코드를 옮길 때 차용 오류가 생기거나 사라질 수 있습니다. 13장에서 라이프타임을 배운 뒤 다시 언급합니다.

## 12.4 트레이트 객체와 동적 디스패치

11장의 제네릭은 컴파일 시간에 타입이 정해집니다. `Vec<T>`에는 한 가지 타입만 담을 수 있습니다. 그렇다면 원과 사각형을 **한 벡터에** 담아 각각의 넓이를 구하려면 어떻게 해야 할까요?

8장에서는 열거형으로 이 문제를 풀었습니다. 도형의 종류가 정해져 있다면 좋은 방법입니다. 하지만 라이브러리 사용자가 새 도형을 추가할 수 있어야 한다면, 열거형은 닫혀 있으므로 쓸 수 없습니다. 이때 필요한 것이 **트레이트 객체(trait object)** 입니다.

**예제 12-4** 트레이트 객체와 동적 디스패치 (`code/ch12-traits/examples/ex04_dyn.rs`)

```rust
//! 예제 12-4: 트레이트 객체와 동적 디스패치.
//! 실행: cargo run -p ch12-traits --example ex04_dyn

use std::mem::size_of;

trait Shape {
    fn area(&self) -> f64;
    fn name(&self) -> String {
        String::from("shape")
    }
}

struct Circle {
    r: f64,
}

struct Square {
    side: f64,
}

impl Shape for Circle {
    fn area(&self) -> f64 {
        std::f64::consts::PI * self.r * self.r
    }
    fn name(&self) -> String {
        format!("circle(r={})", self.r)
    }
}

impl Shape for Square {
    fn area(&self) -> f64 {
        self.side * self.side
    }
    fn name(&self) -> String {
        format!("square({})", self.side)
    }
}

// Static dispatch: one copy per concrete type, calls resolved at compile time.
fn total_area_generic<S: Shape>(shapes: &[S]) -> f64 {
    shapes.iter().map(|s| s.area()).sum()
}

// Dynamic dispatch: one copy, calls go through a vtable at run time.
fn total_area_dyn(shapes: &[Box<dyn Shape>]) -> f64 {
    shapes.iter().map(|s| s.area()).sum()
}

fn print_one(shape: &dyn Shape) {
    println!("  {} -> {:.2}", shape.name(), shape.area());
}

fn main() {
    // A generic slice can only hold one concrete type.
    let circles = [Circle { r: 1.0 }, Circle { r: 2.0 }];
    println!("circles total = {:.2}", total_area_generic(&circles));

    // A slice of trait objects can mix types.
    let mixed: Vec<Box<dyn Shape>> = vec![Box::new(Circle { r: 1.0 }), Box::new(Square { side: 3.0 })];
    for s in &mixed {
        print_one(s.as_ref());
    }
    println!("mixed total = {:.2}", total_area_dyn(&mixed));

    // A trait object pointer is "fat": data pointer + vtable pointer.
    println!("size_of::<&Circle>()    = {}", size_of::<&Circle>());
    println!("size_of::<&dyn Shape>() = {}", size_of::<&dyn Shape>());
    println!("size_of::<Box<dyn Shape>>() = {}", size_of::<Box<dyn Shape>>());
}
```

```text
circles total = 15.71
  circle(r=1) -> 3.14
  square(3) -> 9.00
mixed total = 12.14
size_of::<&Circle>()    = 8
size_of::<&dyn Shape>() = 16
size_of::<Box<dyn Shape>>() = 16
```

`dyn Shape`는 "`Shape`를 구현하는 어떤 타입"을 뜻하는 타입입니다. 구체 타입마다 크기가 다르므로 `dyn Shape`는 크기를 알 수 없는 타입이고, 그래서 항상 `&dyn Shape`나 `Box<dyn Shape>`처럼 **포인터 뒤에** 둡니다. `Box`는 값을 힙에 두는 포인터로, 17장에서 자세히 다룹니다.

트레이트 객체 포인터는 5장의 슬라이스처럼 **넓은 포인터**입니다. 데이터를 가리키는 포인터와, 그 타입의 메서드 구현들을 모아 둔 표인 **vtable**(가상 함수 테이블)을 가리키는 포인터로 이루어집니다. `&Circle`은 8바이트지만 `&dyn Shape`는 16바이트인 이유입니다.

```text
 &dyn Shape (16바이트)                      Circle의 vtable (컴파일러가 생성)
 ┌──────────────┬─────┐                  ┌──────────────────────────────┐
 │ data ptr ────┼──┐  │                  │ drop_in_place::<Circle>      │
 │ vtable ptr ──┼──┼──┼───────────────▶  │ size, align                  │
 └──────────────┴──┼──┘                  │ Shape::area  for Circle      │
                   ▼                     │ Shape::name  for Circle      │
            ┌────────────┐               └──────────────────────────────┘
            │ Circle{r}  │
            └────────────┘
```

`s.area()`를 호출하면 vtable에서 `area`의 주소를 꺼내 간접 호출합니다. 실행 중에 어떤 함수를 부를지 정하므로 이것을 **동적 디스패치(dynamic dispatch)** 라고 부르고, 제네릭처럼 컴파일 시간에 정하는 것을 **정적 디스패치(static dispatch)** 라고 부릅니다.

| | 정적 디스패치 (제네릭, `impl Trait`) | 동적 디스패치 (`dyn Trait`) |
|---|---|---|
| 호출 대상 결정 | 컴파일 시간 | 실행 시간(vtable) |
| 한 컬렉션에 여러 타입 | 불가 | 가능 |
| 실행 비용 | 없음. 인라인 최적화 가능 | 간접 호출. 인라인 불가 |
| 코드 크기 | 타입마다 사본 | 사본 하나 |
| 포인터 크기 | 보통 포인터 | 넓은 포인터 |
| 쓸 수 있는 트레이트 | 모든 트레이트 | dyn 호환(dyn-compatible) 트레이트만 |

간접 호출 자체의 비용은 대개 무시할 만하지만, 인라인 최적화를 막는다는 점이 작은 함수가 매우 많이 호출되는 경로에서는 차이를 만들 수 있습니다. 기본 원칙은 다음과 같습니다. **서로 다른 타입을 섞어 다뤄야 하거나, 코드 크기와 컴파일 시간이 문제라면 `dyn`을, 그렇지 않으면 제네릭을 쓴다.**

### dyn 호환성

모든 트레이트를 트레이트 객체로 쓸 수 있는 것은 아닙니다. vtable을 만들 수 있는 트레이트만 `dyn`으로 쓸 수 있으며, 이런 트레이트를 **dyn 호환(dyn-compatible)** 이라고 부릅니다(예전 문서에서는 "객체 안전(object safe)"이라고 불렀습니다). 대표적인 제약은 다음 두 가지입니다.

- 메서드가 **`Self`를 값으로 돌려주거나 받으면** 안 됩니다. `fn duplicate(&self) -> Self`는 구체 타입을 모르는 상태에서 반환값의 크기를 알 수 없습니다(12.8절 실수 5). `Clone` 트레이트가 dyn 호환이 아닌 이유입니다.
- 메서드가 **제네릭 타입 매개변수**를 가지면 안 됩니다. vtable에는 함수가 정해진 개수만큼 들어가야 하는데, 제네릭 메서드는 타입마다 무한히 많은 사본을 가질 수 있기 때문입니다.

이런 메서드가 꼭 필요하다면 그 메서드에 `where Self: Sized`를 붙여 "트레이트 객체에서는 이 메서드를 쓸 수 없다"고 표시하면, 나머지 메서드로 트레이트를 `dyn`으로 쓸 수 있습니다. 연습 문제 4의 `and` 메서드가 그 예입니다.

## 12.5 고아 규칙과 뉴타입 패턴

트레이트를 구현할 수 있는 조합에는 규칙이 있습니다. **트레이트나 타입 중 적어도 하나는 현재 크레이트에서 정의한 것이어야 합니다.** 이것을 **고아 규칙(orphan rule)** 이라고 부릅니다.

**예제 12-5** 고아 규칙과 뉴타입 패턴 (`code/ch12-traits/examples/ex05_orphan_newtype.rs`)

```rust
//! 예제 12-5: 고아 규칙과 뉴타입 패턴.
//! 실행: cargo run -p ch12-traits --example ex05_orphan_newtype

use std::fmt;
use std::ops::Deref;

// impl fmt::Display for Vec<String> { ... } // error[E0117]: both are foreign

/// A local wrapper makes the implementation legal.
struct Lines(Vec<String>);

impl fmt::Display for Lines {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for (i, line) in self.0.iter().enumerate() {
            writeln!(f, "{:>3} | {line}", i + 1)?;
        }
        Ok(())
    }
}

// Deref lets the wrapper be used like the inner Vec for reading.
impl Deref for Lines {
    type Target = Vec<String>;
    fn deref(&self) -> &Vec<String> {
        &self.0
    }
}

// Implementing a foreign trait (Display) for a local type is always allowed...
struct Celsius(f64);

impl fmt::Display for Celsius {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:.1}°C", self.0)
    }
}

// ...and so is implementing a local trait for a foreign type.
trait Shout {
    fn shout(&self) -> String;
}

impl Shout for str {
    fn shout(&self) -> String {
        self.to_uppercase() + "!"
    }
}

fn main() {
    let text = Lines(vec![String::from("fn main() {"), String::from("}")]);
    print!("{text}");
    println!("line count via Deref: {}", text.len());
    println!("{}", Celsius(21.456));
    println!("{}", "hello".shout());
}
```

```text
  1 | fn main() {
  2 | }
line count via Deref: 2
21.5°C
HELLO!
```

| 트레이트 | 타입 | 허용 | 예 |
|---|---|---|---|
| 내 것 | 내 것 | 예 | `impl Shape for Circle` |
| 내 것 | 남의 것 | 예 | `impl Shout for str` |
| 남의 것 | 내 것 | 예 | `impl Display for Celsius` |
| 남의 것 | 남의 것 | **아니요** | `impl Display for Vec<String>` (E0117) |

이 규칙은 **일관성(coherence)** 을 지키기 위한 것입니다. 만약 두 크레이트가 각자 `impl Display for Vec<String>`을 정의할 수 있다면, 두 크레이트를 함께 쓰는 프로그램에서 어느 구현을 써야 할지 정할 수 없습니다. 고아 규칙은 어떤 트레이트와 타입의 조합에 대해 구현이 **전 세계에 많아야 하나**임을 보장합니다.

남의 트레이트를 남의 타입에 구현하고 싶다면 7장의 **뉴타입 패턴**을 씁니다. `struct Lines(Vec<String>)`은 우리 크레이트의 타입이므로 `Display`를 구현할 수 있습니다. 뉴타입의 단점은 안쪽 타입의 메서드를 쓸 수 없다는 것인데, 예제처럼 17장에서 배울 `Deref`를 구현하면 읽기 메서드(`text.len()`)를 그대로 쓸 수 있습니다. 다만 `Deref`를 뉴타입에 쓰는 것은 "이 타입은 사실상 안쪽 타입이다"라는 의미가 되므로, 7장의 `Percent`처럼 불변 조건을 지키려는 뉴타입에는 쓰지 말아야 합니다.

## 12.6 표준 라이브러리의 핵심 트레이트

표준 라이브러리의 트레이트를 구현하면 우리 타입이 언어와 생태계에 자연스럽게 녹아듭니다.

**예제 12-6** 표준 라이브러리의 핵심 트레이트 구현하기 (`code/ch12-traits/examples/ex06_std_traits.rs`)

```rust
//! 예제 12-6: 표준 라이브러리의 핵심 트레이트 구현하기.
//! 실행: cargo run -p ch12-traits --example ex06_std_traits

use std::fmt;
use std::ops::{Add, Mul, Neg};
use std::str::FromStr;

#[derive(Debug, Clone, Copy, PartialEq, Default)]
struct Vec2 {
    x: f64,
    y: f64,
}

// Operator overloading: `a + b`
impl Add for Vec2 {
    type Output = Vec2;
    fn add(self, rhs: Vec2) -> Vec2 {
        Vec2 { x: self.x + rhs.x, y: self.y + rhs.y }
    }
}

// `v * 2.0`: the right-hand side type differs from Self.
impl Mul<f64> for Vec2 {
    type Output = Vec2;
    fn mul(self, k: f64) -> Vec2 {
        Vec2 { x: self.x * k, y: self.y * k }
    }
}

impl Neg for Vec2 {
    type Output = Vec2;
    fn neg(self) -> Vec2 {
        Vec2 { x: -self.x, y: -self.y }
    }
}

impl fmt::Display for Vec2 {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "({}, {})", self.x, self.y)
    }
}

// From<(f64, f64)> also gives us `.into()` for free.
impl From<(f64, f64)> for Vec2 {
    fn from((x, y): (f64, f64)) -> Self {
        Vec2 { x, y }
    }
}

// FromStr enables `"1,2".parse::<Vec2>()`.
impl FromStr for Vec2 {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let (a, b) = s.split_once(',').ok_or("expected `x,y`")?;
        let x = a.trim().parse::<f64>().map_err(|e| e.to_string())?;
        let y = b.trim().parse::<f64>().map_err(|e| e.to_string())?;
        Ok(Vec2 { x, y })
    }
}

// A minimal Iterator implementation (chapter 16 goes deeper).
struct Countdown(u32);

impl Iterator for Countdown {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        if self.0 == 0 {
            None
        } else {
            self.0 -= 1;
            Some(self.0 + 1)
        }
    }
}

fn main() {
    let a = Vec2 { x: 1.0, y: 2.0 };
    let b: Vec2 = (3.0, -1.0).into();
    println!("a + b = {}", a + b);
    println!("a * 2 = {}", a * 2.0);
    println!("-a = {}", -a);
    println!("default = {}", Vec2::default());
    println!("parse ok:  {:?}", "0.5, 4".parse::<Vec2>());
    println!("parse err: {:?}", "nope".parse::<Vec2>());

    let launch: Vec<u32> = Countdown(3).collect();
    let sum: u32 = Countdown(4).sum();
    println!("countdown = {launch:?}, sum = {sum}");
}
```

```text
a + b = (4, 1)
a * 2 = (2, 4)
-a = (-1, -2)
default = (0, 0)
parse ok:  Ok(Vec2 { x: 0.5, y: 4.0 })
parse err: Err("expected `x,y`")
countdown = [3, 2, 1], sum = 10
```

**연산자 오버로딩.** `std::ops`의 트레이트를 구현하면 연산자를 쓸 수 있습니다. `a + b`는 `Add::add(a, b)`의 축약입니다. Rust의 연산자 오버로딩은 정해진 트레이트로만 가능하므로, 새 연산자를 만들거나 연산자의 우선순위를 바꿀 수는 없습니다.

`Add` 트레이트의 정의를 보면 두 가지 새로운 문법이 있습니다.

```rust,ignore
trait Add<Rhs = Self> {
    type Output;
    fn add(self, rhs: Rhs) -> Self::Output;
}
```

`Rhs = Self`는 11장의 **기본 타입 매개변수**입니다. `impl Add for Vec2`처럼 쓰면 오른쪽 피연산자도 `Vec2`이고, `impl Mul<f64> for Vec2`처럼 쓰면 오른쪽이 `f64`입니다. `type Output;`은 **연관 타입(associated type)** 으로, 구현하는 쪽이 정하는 타입입니다. 연산 결과의 타입이 무엇인지 구현마다 정할 수 있게 해 줍니다. 11장의 `T: Add<Output = T>`는 "결과 타입이 `T`인 덧셈"이라는 뜻이었습니다.

연관 타입과 제네릭 매개변수의 차이는 22장에서 자세히 다루지만, 요점은 이것입니다. **제네릭 매개변수는 한 타입이 여러 번 구현할 수 있게 하고**(`Vec2`는 `Mul<f64>`와 `Mul<Vec2>`를 둘 다 구현할 수 있음), **연관 타입은 구현마다 하나로 정해집니다**(`Add<f64> for Vec2`의 `Output`은 하나뿐).

**변환 트레이트.**

| 트레이트 | 메서드 | 의미 |
|---|---|---|
| `From<T>` / `Into<T>` | `from`, `into` | 실패하지 않는 변환. `From`을 구현하면 `Into`가 생긴다 |
| `TryFrom<T>` / `TryInto<T>` | `try_from`, `try_into` | 실패할 수 있는 변환. `Result`를 돌려준다(2장) |
| `FromStr` | `from_str` | 문자열에서 파싱. `str::parse`가 이 트레이트를 쓴다 |
| `AsRef<T>` | `as_ref` | 저렴하게 참조로 변환. 11장의 `P: AsRef<Path>` |
| `Display` | `fmt` | 사용자용 출력과 `to_string()` |

`FromStr`을 구현하면 `"0.5, 4".parse::<Vec2>()`처럼 표준 라이브러리의 `parse`를 우리 타입에 쓸 수 있습니다. 연관 타입 `type Err`로 파싱 오류의 타입을 정합니다.

**`Iterator`.** `next` 하나만 구현하면 `collect`, `sum`, `map`, `filter` 등을 모두 쓸 수 있습니다. 예제의 `Countdown`이 그 예이며, 16장의 주제입니다.

**그 밖의 자주 쓰는 트레이트.** 7장에서 파생으로 얻었던 `Debug`, `Clone`, `Copy`, `PartialEq`, `Eq`, `PartialOrd`, `Ord`, `Hash`, `Default`, 4장의 `Drop`, 17장에서 다룰 `Deref`, 18장에서 다룰 `Send`와 `Sync`가 있습니다.

## 12.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch12-traits/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 트레이트를 구현하지 않은 타입을 넘김 (E0277)

```rust,compile_fail
trait Summary { fn summarize(&self) -> String; }
struct Note;
fn notify(item: &impl Summary) -> String { item.summarize() }

fn main() { notify(&Note); }
```

```text
error[E0277]: the trait bound `Note: Summary` is not satisfied
 --> src/main.rs:5:20
  |
5 | fn main() { notify(&Note); }
  |             ------ ^^^^^ unsatisfied trait bound
  |             |
  |             required by a bound introduced by this call
  |
help: the trait `Summary` is not implemented for `Note`
 --> src/main.rs:2:1
  |
2 | struct Note;
  | ^^^^^^^^^^^
help: this trait has no implementations, consider adding one
 --> src/main.rs:1:1
  |
1 | trait Summary { fn summarize(&self) -> String; }
  | ^^^^^^^^^^^^^
note: required by a bound in `notify`
 --> src/main.rs:3:23
  |
3 | fn notify(item: &impl Summary) -> String { item.summarize() }
  |                       ^^^^^^^ required by this bound in `notify`
```

트레이트 바운드 오류는 Rust에서 가장 자주 보는 오류 중 하나이며, 메시지는 대개 이 구조를 따릅니다. 첫 줄의 "`타입: 트레이트` is not satisfied"가 무엇이 부족한지 말하고, 마지막 `note: required by a bound in ...`이 **누가** 그 트레이트를 요구했는지 알려 줍니다. 바운드가 여러 겹의 제네릭 함수를 거쳐 전달되면 `note`가 여러 개 이어지는데, 그 사슬을 따라가면 요구 사항의 출처를 찾을 수 있습니다.

### 실수 2: 필수 메서드를 구현하지 않음 (E0046)

```rust,compile_fail
trait Shape {
    fn area(&self) -> f64;
    fn perimeter(&self) -> f64;
}

struct Square(f64);

impl Shape for Square {
    fn area(&self) -> f64 { self.0 * self.0 }
}
```

```text
error[E0046]: not all trait items implemented, missing: `perimeter`
 --> src/lib.rs:8:1
  |
3 |     fn perimeter(&self) -> f64;
  |     --------------------------- `perimeter` from trait
...
8 | impl Shape for Square {
  | ^^^^^^^^^^^^^^^^^^^^^ missing `perimeter` in implementation
```

빠진 메서드를 추가합니다. rust-analyzer의 "Implement missing members" 기능을 쓰면 빠진 메서드의 시그니처를 자동으로 채워 줍니다. 아직 구현할 준비가 안 되었다면 본문에 `todo!()`를 넣어 일단 컴파일되게 할 수 있습니다.

### 실수 3: 외부 트레이트를 외부 타입에 구현 (E0117)

```rust,compile_fail
impl std::fmt::Display for Vec<String> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.join(", "))
    }
}
```

```text
error[E0117]: only traits defined in the current crate can be implemented for types defined outside of the crate
 --> src/lib.rs:1:1
  |
1 | impl std::fmt::Display for Vec<String> {
  | ^^^^^^^^^^^^^^^^^^^^^^^^^^^-----------
  |                            |
  |                            `Vec` is not defined in the current crate
  |
  = note: impl doesn't have any local type before any uncovered type parameters
  = note: for more information see https://doc.rust-lang.org/reference/items/implementations.html#orphan-rules
  = note: define and implement a trait or new type instead
```

12.5절의 고아 규칙입니다. 마지막 `note`가 해결책 두 가지를 정확히 제시합니다. 우리 트레이트를 정의하거나(예제 12-5의 `Shout`), 뉴타입을 만드는 것(`Lines`)입니다.

### 실수 4: 트레이트가 범위 안에 없음 (E0599)

```rust,compile_fail
mod shapes {
    pub trait Area { fn area(&self) -> f64; }
    pub struct Sq(pub f64);
    impl Area for Sq { fn area(&self) -> f64 { self.0 * self.0 } }
}

fn main() {
    let s = shapes::Sq(2.0);
    println!("{}", s.area());
}
```

```text
error[E0599]: no method named `area` found for struct `Sq` in the current scope
 --> src/main.rs:9:22
  |
2 |     pub trait Area { fn area(&self) -> f64; }
  |                         ---- the method is available for `Sq` here
3 |     pub struct Sq(pub f64);
  |     ------------- method `area` not found for this struct
...
9 |     println!("{}", s.area());
  |                      ^^^^ method not found in `Sq`
  |
  = help: items from traits can only be used if the trait is in scope
help: trait `Area` which provides `area` is implemented but not in scope; perhaps you want to import it
  |
1 + use crate::shapes::Area;
  |
```

**트레이트의 메서드는 그 트레이트가 범위 안에 있을 때만 호출할 수 있습니다.** `Sq`가 `Area`를 구현하더라도, `use crate::shapes::Area;`로 트레이트를 가져오지 않으면 `s.area()`가 보이지 않습니다. 6장에서 `flush`를 쓰려고 `std::io::Write`를, 10장에서 `write!`를 `String`에 쓰려고 `std::fmt::Write`를 가져온 것도 이 때문입니다.

이 규칙이 있는 이유는, 서로 다른 크레이트의 두 트레이트가 같은 이름의 메서드를 가질 수 있기 때문입니다. 범위 안에 있는 트레이트만 고려하면 이름 충돌이 줄어듭니다. 자주 쓰는 트레이트(`Clone`, `Iterator`, `ToString` 등)는 **프렐루드(prelude)** 에 들어 있어 자동으로 범위 안에 있습니다. 라이브러리들도 흔히 `use some_crate::prelude::*;`로 자주 쓰는 트레이트를 한꺼번에 가져오게 해 줍니다.

### 실수 5: dyn으로 쓸 수 없는 트레이트 (E0038)

```rust,compile_fail
trait Cloner {
    fn duplicate(&self) -> Self;
}

fn keep(_items: Vec<Box<dyn Cloner>>) {}
```

```text
error[E0038]: the trait `Cloner` is not dyn compatible
 --> src/lib.rs:5:25
  |
5 | fn keep(_items: Vec<Box<dyn Cloner>>) {}
  |                         ^^^^^^^^^^ `Cloner` is not dyn compatible
  |
note: for a trait to be dyn compatible it needs to allow building a vtable
      for more information, visit <https://doc.rust-lang.org/reference/items/traits.html#dyn-compatibility>
 --> src/lib.rs:2:28
  |
1 | trait Cloner {
  |       ------ this trait is not dyn compatible...
2 |     fn duplicate(&self) -> Self;
  |                            ^^^^ ...because method `duplicate` references the `Self` type in its return type
  = help: consider moving `duplicate` to another trait
```

12.4절의 dyn 호환성 규칙입니다. 메시지가 정확히 어떤 메서드의 어떤 부분이 문제인지 가리킵니다. 해결책은 상황에 따라 다릅니다. `fn duplicate(&self) -> Self where Self: Sized;`로 그 메서드를 트레이트 객체에서 제외하거나, 트레이트 객체에서도 복제가 필요하다면 `fn duplicate(&self) -> Box<dyn Cloner>;`처럼 상자에 담아 돌려주게 바꿉니다.

### 실수 6: impl Trait 반환에서 서로 다른 타입 (E0308)

```rust,compile_fail
fn numbers(even: bool) -> impl Iterator<Item = u32> {
    if even {
        (0..10).filter(|n| n % 2 == 0)
    } else {
        (0..10).map(|n| n * 2 + 1)
    }
}
```

```text
error[E0308]: `if` and `else` have incompatible types
 --> src/lib.rs:5:9
  |
2 | /     if even {
3 | |         (0..10).filter(|n| n % 2 == 0)
  | |         ------------------------------
  | |         |              |
  | |         |              the expected closure
  | |         expected because of this
4 | |     } else {
5 | |         (0..10).map(|n| n * 2 + 1)
  | |         ^^^^^^^^^^^^^^^^^^^^^^^^^^ expected `Filter<Range<{integer}>, {closure@...}>`, found `Map<Range<{integer}>, {closure@...}>`
6 | |     }
  | |_____- `if` and `else` have incompatible types
  |
help: you could change the return type to be a boxed trait object
  |
1 - fn numbers(even: bool) -> impl Iterator<Item = u32> {
1 + fn numbers(even: bool) -> Box<dyn Iterator<Item = u32>> {
  |
help: if you change the return type to expect trait objects, box the returned expressions
  |
3 ~         Box::new((0..10).filter(|n| n % 2 == 0))
4 |     } else {
5 ~         Box::new((0..10).map(|n| n * 2 + 1))
  |
```

12.3절의 제약입니다. 두 갈래가 돌려주는 이터레이터의 타입(`Filter<...>`와 `Map<...>`)이 다르므로 "하나의 구체 타입"이라는 조건을 어깁니다. 컴파일러가 정확히 12.4절의 해결책, 즉 `Box<dyn Iterator>`로 바꾸라고 제안합니다. 동적 디스패치의 비용을 피하고 싶다면 두 경우를 하나의 이터레이터 표현식으로 합치거나(`(0..10).map(move |n| if even { n * 2 } else { n * 2 + 1 })`), 두 경우를 담는 열거형을 만들어 `Iterator`를 직접 구현할 수도 있습니다.

## 12.8 설계 관점: 열거형인가, 트레이트인가

8장의 설계 관점에서 "닫힌 경우의 집합"에는 열거형이, "열린 집합"에는 트레이트가 적합하다고 했습니다. 이제 두 도구를 모두 배웠으니 이 선택을 구체적으로 정리합니다.

| | 열거형 | 트레이트 (제네릭 또는 `dyn`) |
|---|---|---|
| 경우의 집합 | 닫힘. 작성자가 모든 경우를 앎 | 열림. 사용자가 새 타입을 추가할 수 있음 |
| 새 **경우** 추가 | 모든 `match`를 고쳐야 함(컴파일러가 알려 줌) | 새 타입에 `impl`만 추가 |
| 새 **연산** 추가 | 새 메서드에 `match` 하나 | 트레이트에 메서드를 추가하면 모든 구현을 고쳐야 함 |
| 데이터 접근 | `match`로 모든 필드에 접근 | 트레이트 메서드로만 접근 |
| 메모리 | 값으로 저장, 할당 없음 | 제네릭은 할당 없음, `dyn`은 대개 `Box` |

이 표는 유명한 **표현 문제(expression problem)** 를 요약합니다. 경우를 추가하기 쉬운 설계와 연산을 추가하기 쉬운 설계는 서로 반대입니다. 둘 중 어느 쪽이 자주 바뀔지를 생각해 고르십시오.

- 애플리케이션 내부의 상태, 명령, 메시지처럼 **경우가 정해진** 데이터는 열거형이 대개 더 단순합니다.
- 라이브러리의 확장 지점, 즉 플러그인, 저장소, 출력 형식, 검증 규칙처럼 **사용자가 구현을 제공하는** 곳은 트레이트가 맞습니다. 14장에서 할 일 프로그램의 저장소를 트레이트로 추상화하는 것이 그 예입니다.

트레이트를 쓰기로 했다면 다음 원칙을 따르십시오.

**트레이트는 작게.** 메서드가 많은 트레이트는 구현하기 번거롭고, 일부 메서드만 의미 있는 타입도 모든 메서드를 구현해야 합니다. 필수 메서드는 최소한으로 두고, 나머지는 기본 메서드나 블랭킷 구현으로 제공하십시오. 표준 라이브러리의 `Read`, `Write`, `Iterator`가 좋은 본보기입니다.

**먼저 제네릭, 필요하면 `dyn`.** 정적 디스패치가 기본이고, 서로 다른 타입을 한곳에 담아야 하거나 코드 크기가 문제일 때 `dyn`으로 바꾸십시오. 트레이트를 처음부터 dyn 호환으로 설계해 두면 두 방식 모두 열어 둘 수 있습니다.

**표준 트레이트를 구현하라.** 타입이 출력될 수 있다면 `Display`를, 문자열에서 만들어질 수 있다면 `FromStr`을, 다른 타입에서 변환된다면 `From`을 구현하십시오. 사용자는 새로운 메서드 이름을 배울 필요 없이 `to_string()`, `parse()`, `into()`처럼 이미 아는 방식으로 우리 타입을 쓸 수 있습니다. 『Rust API Guidelines』는 이를 "일반적인 트레이트를 적극적으로 구현하라(C-COMMON-TRAITS)"고 표현합니다.

## 요약

- 트레이트는 타입이 가져야 할 동작을 정의한다. 필수 메서드는 구현해야 하고, 기본 메서드는 재정의할 수 있다. `impl Trait for Type`으로 구현한다.
- 상위 트레이트(`trait A: B`)는 "A를 구현하려면 B도 구현해야 한다"는 조건이다. 데이터를 상속하지 않는다.
- 트레이트를 요구하는 함수는 `&impl Trait`, `<T: Trait>`, `where T: Trait`로 쓴다. 모두 단형화되는 제네릭이며, 같은 타입을 강제하려면 이름 붙은 타입 매개변수를 쓴다.
- 블랭킷 구현(`impl<T: Display> MyTrait for T`)은 조건을 만족하는 모든 타입에 트레이트를 구현한다.
- 반환 위치의 `impl Trait`는 하나의 구체 타입을 숨긴다. 이터레이터와 클로저를 돌려줄 때 유용하다.
- `dyn Trait`는 트레이트 객체로, 데이터 포인터와 vtable 포인터로 된 넓은 포인터 뒤에 둔다. 서로 다른 타입을 한 컬렉션에 담을 수 있고, 호출은 동적 디스패치로 이루어진다. `Self`를 값으로 돌려주거나 제네릭 메서드가 있는 트레이트는 dyn 호환이 아니다.
- 고아 규칙: 트레이트나 타입 중 하나는 현재 크레이트의 것이어야 한다. 뉴타입으로 우회한다.
- 연산자 트레이트(`Add` 등), 변환 트레이트(`From`, `TryFrom`, `FromStr`, `AsRef`), `Display`, `Iterator`를 구현하면 타입이 생태계에 자연스럽게 녹아든다. 연관 타입(`type Output`)은 구현마다 하나로 정해지는 타입이다.
- 트레이트의 메서드는 트레이트가 범위 안에 있어야 호출할 수 있다.

## 퀴즈

**문제 1.** 다음 코드는 무엇을 출력할까요?

```rust,ignore
trait Greet {
    fn name(&self) -> String;
    fn hello(&self) -> String {
        format!("Hello, {}!", self.name())
    }
}

struct En;
struct Ko;

impl Greet for En {
    fn name(&self) -> String { "world".into() }
}

impl Greet for Ko {
    fn name(&self) -> String { "세계".into() }
    fn hello(&self) -> String { format!("안녕, {}!", self.name()) }
}

fn main() {
    println!("{} {}", En.hello(), Ko.hello());
}
```

<details>
<summary>정답 보기</summary>

**`Hello, world! 안녕, 세계!`** 입니다. `En`은 기본 `hello`를 쓰고, `Ko`는 재정의한 `hello`를 씁니다. 두 경우 모두 `hello` 안에서 호출한 `name`은 각 타입의 구현입니다.

</details>

**문제 2.** 다음 두 함수의 차이는 무엇일까요?

```rust,ignore
fn a(x: &impl Display, y: &impl Display) {}
fn b<T: Display>(x: &T, y: &T) {}
```

<details>
<summary>정답 보기</summary>

`a`는 `x`와 `y`가 서로 다른 타입이어도 됩니다(`a(&1, &"one")` 가능). `b`는 둘 다 같은 타입 `T`여야 합니다(`b(&1, &"one")`은 `E0308`). 두 함수 모두 정적 디스패치로 단형화됩니다.

</details>

**문제 3.** 64비트 시스템에서 `Box<dyn Display>`의 크기는 몇 바이트일까요? 그리고 왜 그럴까요?

<details>
<summary>정답 보기</summary>

**16바이트**입니다. 트레이트 객체를 가리키는 포인터는 데이터 포인터(8바이트)와 vtable 포인터(8바이트)로 이루어진 넓은 포인터이기 때문입니다.

</details>

**문제 4.** 다음 중 고아 규칙 때문에 **허용되지 않는** 구현은 무엇일까요? (`MyTrait`과 `MyType`은 현재 크레이트에 정의되어 있습니다.)

1. `impl MyTrait for String`
2. `impl std::fmt::Display for MyType`
3. `impl std::fmt::Display for Option<String>`
4. `impl MyTrait for Vec<MyType>`

<details>
<summary>정답 보기</summary>

**3번**입니다. `Display`와 `Option`이 모두 외부의 것이고, 타입 인수 `String`도 외부 타입입니다. 4번은 트레이트 `MyTrait`이 현재 크레이트의 것이므로 허용됩니다.

</details>

**문제 5.** 다음 트레이트 중 `dyn`으로 쓸 수 **없는** 것은 무엇일까요?

1. `trait A { fn run(&self); }`
2. `trait B { fn make() -> Self where Self: Sized; fn run(&self); }`
3. `trait C { fn convert<T>(&self, t: T); }`
4. `trait D { fn name(&self) -> String; }`

<details>
<summary>정답 보기</summary>

**3번**입니다. 제네릭 메서드는 vtable에 담을 수 없습니다. 2번은 `Self`를 돌려주는 메서드가 있지만 `where Self: Sized`로 트레이트 객체에서 제외했으므로 dyn 호환입니다. 다만 `dyn B`로는 `make`를 호출할 수 없습니다.

</details>

**문제 6.** `impl Add<f64> for Vec2`와 `impl Add<Vec2> for Vec2`를 함께 구현할 수 있을까요? 그리고 `impl Iterator for Countdown`을 `Item = u32`와 `Item = u64`로 두 번 구현할 수 있을까요?

<details>
<summary>정답 보기</summary>

첫 번째는 **가능합니다.** `Add`의 오른쪽 타입은 제네릭 매개변수이므로 `Add<f64>`와 `Add<Vec2>`는 서로 다른 트레이트로 취급됩니다. 두 번째는 **불가능합니다.** `Item`은 연관 타입이므로 한 타입의 `Iterator` 구현은 하나뿐이고, 그 `Item`도 하나로 정해집니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch12-traits/src/solutions.rs`에 있습니다.

### 연습 문제 1: 도형 트레이트

넓이, 둘레, 이름을 돌려주는 필수 메서드와, 이 셋을 이용해 `"rect area=6.00 perimeter=10.00"` 형식의 요약을 만드는 기본 메서드 `report`를 가진 `Shape` 트레이트를 정의하십시오. `Circle`과 `Rect`에 구현하고, `&[Box<dyn Shape>]`에서 넓이가 가장 큰 도형을 찾는 `largest_area`를 작성하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub trait Shape {
    fn area(&self) -> f64;
    fn perimeter(&self) -> f64;
    fn name(&self) -> &'static str;

    fn report(&self) -> String {
        format!("{} area={:.2} perimeter={:.2}", self.name(), self.area(), self.perimeter())
    }
}

pub fn largest_area(shapes: &[Box<dyn Shape>]) -> Option<&dyn Shape> {
    let mut best: Option<&dyn Shape> = None;
    for s in shapes {
        match best {
            Some(b) if b.area() >= s.area() => {}
            _ => best = Some(s.as_ref()),
        }
    }
    best
}
```

`report`는 기본 메서드로 한 번만 작성했으므로, 새 도형을 추가할 때 세 필수 메서드만 구현하면 됩니다. `largest_area`는 `&Box<dyn Shape>`가 아니라 `&dyn Shape`를 돌려줍니다. `Box::as_ref`로 상자 안을 빌린 것으로, 호출하는 쪽은 도형이 상자에 담겨 있었다는 사실을 알 필요가 없습니다. 빈 슬라이스에 대해서는 `None`을 돌려줍니다.

</details>

### 연습 문제 2: 색상 파싱과 출력

`Rgb(u8, u8, u8)` 타입에 `FromStr`과 `Display`를 구현해, `"#ff8000".parse::<Rgb>()`로 만들고 `to_string()`으로 다시 `"#ff8000"`이 되게 하십시오. `#`이 없는 경우, 16진수 여섯 자리가 아닌 경우, 16진수가 아닌 글자가 있는 경우를 구분하는 오류 타입 `ColorError`를 만드십시오. `"#ff80é0"`처럼 ASCII가 아닌 문자가 섞여도 패닉하면 안 됩니다.

**힌트**: `u8::from_str_radix(s, 16)`는 16진수 문자열을 파싱합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
impl FromStr for Rgb {
    type Err = ColorError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let hex = s.strip_prefix('#').ok_or(ColorError::MissingHash)?;
        if !hex.is_ascii() {
            return Err(ColorError::BadHex(hex.to_string()));
        }
        if hex.len() != 6 {
            return Err(ColorError::WrongLength(hex.len()));
        }
        let byte = |i: usize| {
            u8::from_str_radix(&hex[i..i + 2], 16).map_err(|_| ColorError::BadHex(hex[i..i + 2].to_string()))
        };
        Ok(Rgb(byte(0)?, byte(2)?, byte(4)?))
    }
}

impl fmt::Display for Rgb {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}
```

`hex[i..i + 2]`는 바이트 범위로 자르므로, ASCII가 아닌 문자가 있으면 문자 경계가 아닌 곳을 자르다 패닉할 수 있습니다(5장). 그래서 **자르기 전에** `is_ascii()`로 확인했습니다. ASCII 문자열에서는 모든 바이트 위치가 문자 경계이므로 그 뒤의 자르기는 안전합니다. 검사의 순서가 안전성을 결정하는 예입니다.

`Display`와 `FromStr`을 짝으로 구현하면, 정답 파일의 테스트처럼 "파싱한 뒤 출력하면 원래 문자열"이라는 왕복(round-trip) 성질을 테스트할 수 있습니다. 직렬화 코드를 검증하는 강력한 방법입니다.

</details>

### 연습 문제 3: 금액 덧셈과 제네릭 합계

7장의 `Money { cents: i64 }`에 `Add`, `Sub`, `std::iter::Sum`을 구현하고, `Add`와 `Default`를 구현하는 어떤 `Copy` 타입이든 슬라이스의 합을 구하는 제네릭 함수 `total<T>(items: &[T]) -> T`를 작성하십시오. 이 함수가 `Money`, `f64`, `i32`에 모두 동작해야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn total<T>(items: &[T]) -> T
where
    T: std::ops::Add<Output = T> + Default + Copy,
{
    let mut acc = T::default();
    for &x in items {
        acc = acc + x;
    }
    acc
}
```

이 함수는 11장의 제네릭과 이 장의 트레이트가 만나는 지점입니다. "0"을 어떻게 만드는지는 `Default`가, "더하기"가 무엇인지는 `Add`가 정의합니다. 함수는 그 두 능력만 요구하므로, 우리가 만든 `Money`와 표준 타입 `f64`, `i32`를 똑같이 다룹니다.

`Sum`을 구현하면 `items.iter().copied().sum::<Money>()`처럼 이터레이터의 `sum` 메서드도 쓸 수 있습니다. 표준 트레이트를 구현하면 표준 라이브러리의 도구가 우리 타입에 그대로 열립니다.

</details>

### 연습 문제 4 (도전): 조합 가능한 검증 규칙

입력 문자열을 검사하는 `Rule` 트레이트를 설계하십시오.

- 필수 메서드 `check(&self, input: &str) -> Result<(), String>`
- 두 규칙을 모두 만족해야 하는 규칙을 만드는 기본 메서드 `and(self, other) -> And<Self, R>`. `MinLen(8).and(HasDigit).and(MaxLen(16))`처럼 이어 쓸 수 있어야 한다.
- 이 트레이트는 `Box<dyn Rule>`로도 쓸 수 있어야 한다. `validate_all(input, &[Box<dyn Rule>])`은 실패한 모든 규칙의 메시지를 모은다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub trait Rule {
    fn check(&self, input: &str) -> Result<(), String>;

    fn and<R: Rule>(self, other: R) -> And<Self, R>
    where
        Self: Sized,
    {
        And(self, other)
    }
}

pub struct And<A, B>(A, B);

impl<A: Rule, B: Rule> Rule for And<A, B> {
    fn check(&self, input: &str) -> Result<(), String> {
        self.0.check(input)?;
        self.1.check(input)
    }
}
```

`and`는 제네릭 메서드이고 `self`를 값으로 받으므로, 그대로라면 `Rule`은 dyn 호환이 아닙니다(실수 5). `where Self: Sized`를 붙여 이 메서드를 트레이트 객체에서 제외했기 때문에 `Box<dyn Rule>`도 쓸 수 있습니다. 결과적으로 정적 조합(`And<And<MinLen, HasDigit>, MaxLen>`, 단형화되어 비용 없음)과 동적 목록(`Vec<Box<dyn Rule>>`, 실행 중에 규칙을 구성)을 하나의 트레이트로 모두 지원합니다.

`And`는 그 자체로 `Rule`을 구현하므로 `And`를 다시 `and`로 이을 수 있습니다. 작은 규칙들을 조합해 큰 규칙을 만드는 이런 설계를 **조합기 패턴(combinator pattern)** 이라고 부르며, 16장의 이터레이터 어댑터와 23장의 퓨처 조합기가 같은 구조입니다.

`validate_all`이 모든 실패를 모으는 반면 `And::check`는 첫 실패에서 멈춘다는 차이도 눈여겨보십시오. 9장 연습 문제 2와 같은 선택입니다. 비밀번호 입력 화면이라면 모든 실패를 한꺼번에 보여 주는 편이 사용자에게 친절합니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 10.2절 "Traits", 18장 "Object-Oriented Programming Features", 20.2절 "Advanced Traits"
- 『Rust API Guidelines』의 "Interoperability" 장: 어떤 표준 트레이트를 구현해야 하는지에 대한 공식 지침
- 『The Rust Reference』의 "Trait objects"와 "Dyn compatibility" 절

다음 장은 2부의 마지막 이론 장인 라이프타임입니다. 5장에서 미뤄 두었던 질문, "참조를 돌려주는 함수의 시그니처에 왜 `'a` 같은 표기가 필요한가"에 답합니다.
