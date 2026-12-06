---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch07-structs/","dg-note-properties":{}}
---


# 7장 구조체와 메서드

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 이름 붙은 필드를 가진 구조체, 튜플 구조체, 유닛 구조체를 정의하고 생성할 수 있다.
> - 구조체 갱신 문법을 쓰고, 그때 일어나는 이동을 설명할 수 있다.
> - `impl` 블록에 메서드를 정의하고, `&self`, `&mut self`, `self` 중 알맞은 수신자를 고를 수 있다.
> - 연관 함수와 연관 상수를 쓰고, `new` 같은 생성자 관례를 따를 수 있다.
> - 비공개 필드와 검증하는 생성자로 타입의 불변 조건(invariant)을 지킬 수 있다.
> - `derive`로 `Debug`, `Clone`, `PartialEq`, `Ord`, `Hash`, `Default` 등을 얻고, `Display`를 직접 구현할 수 있다.

2부는 타입을 설계하는 법을 다룹니다. 그 첫걸음이 **구조체(struct)** 입니다. 구조체는 관련된 값들을 하나로 묶고 각각에 이름을 붙입니다. 다른 언어의 클래스나 레코드와 비슷하지만, Rust의 구조체는 데이터만 정의하고, 동작은 `impl` 블록에서 따로 정의합니다. 상속은 없습니다. 대신 12장의 트레이트가 공통 동작을 표현합니다.

6장의 할 일 프로그램에서 우리는 할 일을 `(String, bool)` 튜플로 표현하고 `task.0`, `task.1`로 접근했습니다. 이 장을 마치면 그 코드가 왜 읽기 어려웠는지, 그리고 구조체로 어떻게 고칠 수 있는지 분명해집니다. 실제로 연습 문제 3에서 그 작업을 합니다.

## 7.1 구조체 정의와 생성

**예제 7-1** 구조체 정의, 생성, 필드 접근, 갱신 문법 (`code/ch07-structs/examples/ex01_define.rs`)

```rust
//! 예제 7-1: 구조체 정의, 생성, 필드 접근, 갱신 문법.
//! 실행: cargo run -p ch07-structs --example ex01_define

#[derive(Debug)]
struct User {
    name: String,
    email: String,
    active: bool,
    login_count: u64,
}

fn build_user(name: String, email: String) -> User {
    User {
        name,  // field init shorthand: same as `name: name`
        email,
        active: true,
        login_count: 0,
    }
}

fn main() {
    let mut user1 = build_user(String::from("ferris"), String::from("ferris@example.com"));
    user1.login_count += 1; // the whole instance is mutable, never single fields
    println!("{} <{}> logins={}", user1.name, user1.email, user1.login_count);

    // Struct update syntax: take the remaining fields from `user1`.
    let user2 = User {
        email: String::from("corro@example.com"),
        ..user1
    };
    println!("{user2:?}");

    // `name` (a String) was *moved* from user1 into user2; Copy fields were copied.
    println!("user1 still has: {} {} {}", user1.email, user1.active, user1.login_count);
    // println!("{}", user1.name); // error[E0382]: value borrowed here after move

    // Pretty debug printing and the dbg! macro (prints to stderr with file and line).
    println!("{user2:#?}");
    let doubled = dbg!(user2.login_count * 2);
    println!("doubled = {doubled}");
}
```

```text
ferris <ferris@example.com> logins=1
User { name: "ferris", email: "corro@example.com", active: true, login_count: 1 }
user1 still has: ferris@example.com true 1
User {
    name: "ferris",
    email: "corro@example.com",
    active: true,
    login_count: 1,
}
[ch07-structs/examples/ex01_define.rs:39:19] user2.login_count * 2 = 2
doubled = 2
```

구조체는 `struct` 키워드와 이름, 그리고 중괄호 안의 `필드: 타입` 목록으로 정의합니다. 타입 이름은 대문자로 시작하는 카멜 케이스(UpperCamelCase)로 짓습니다. 인스턴스는 `User { name: ..., email: ..., ... }`처럼 **모든 필드에 값을 주어** 만듭니다. 필드 하나라도 빠뜨리면 컴파일 오류입니다(7.7절 실수 1). Rust에는 "초기화되지 않은 필드"나 암묵적인 기본값이 없습니다.

몇 가지 편의 문법이 있습니다.

**필드 초기화 축약.** 변수 이름과 필드 이름이 같으면 `name: name` 대신 `name`만 써도 됩니다. `build_user`처럼 매개변수로 받은 값을 그대로 필드에 넣을 때 자주 씁니다.

**가변성은 인스턴스 전체에 적용됩니다.** `let mut user1`로 선언하면 모든 필드를 바꿀 수 있고, `mut` 없이 선언하면 어떤 필드도 바꿀 수 없습니다. 특정 필드만 가변으로 표시하는 문법은 없습니다. 필드별로 수정 권한을 나누고 싶다면 7.5절의 비공개 필드와 메서드로 표현합니다.

**구조체 갱신 문법(struct update syntax).** `User { email: ..., ..user1 }`은 명시하지 않은 나머지 필드를 `user1`에서 가져옵니다. 여기서 4장의 규칙이 그대로 적용된다는 점에 주의하십시오. `..user1`은 **대입과 같으므로**, `Copy`가 아닌 필드(`name: String`)는 `user1`에서 `user2`로 **이동**하고, `Copy` 필드(`active`, `login_count`)는 복사됩니다. 그 결과 `user1`은 부분 이동된 상태가 되어, `user1.email`(명시적으로 새 값을 줬으므로 이동하지 않음)과 `Copy` 필드는 쓸 수 있지만 `user1.name`은 쓸 수 없습니다(7.7절 실수 4).

**디버그 출력.** `#[derive(Debug)]`를 붙이면 `{:?}`와 `{:#?}`로 구조체를 출력할 수 있습니다. `dbg!` 매크로는 표현식과 그 값을 파일 이름, 줄 번호와 함께 **표준 오류**로 출력하고, 값을 그대로 돌려줍니다. 그래서 `let doubled = dbg!(user2.login_count * 2);`처럼 기존 코드 중간에 끼워 넣어 값을 확인할 수 있습니다. `dbg!`는 인수의 소유권을 가져갔다가 돌려주므로, 값을 다시 쓰고 싶다면 `dbg!(&value)`처럼 참조를 넘기십시오.

> **더 깊이**: Rust 컴파일러는 메모리를 절약하기 위해 구조체 필드의 메모리 배치 순서를 자유롭게 바꿀 수 있습니다. 선언 순서가 메모리 순서라는 보장이 없습니다. C와 데이터를 주고받을 때처럼 배치가 중요하다면 `#[repr(C)]`를 붙여 C와 같은 규칙을 따르게 합니다(30장).

## 7.2 튜플 구조체와 유닛 구조체

필드에 이름 대신 위치만 있는 구조체도 있습니다.

**예제 7-2** 튜플 구조체, 뉴타입, 유닛 구조체 (`code/ch07-structs/examples/ex02_tuple_unit.rs`)

```rust
//! 예제 7-2: 튜플 구조체, 뉴타입, 유닛 구조체.
//! 실행: cargo run -p ch07-structs --example ex02_tuple_unit

#[derive(Debug, Clone, Copy)]
struct Rgb(u8, u8, u8);

// Newtypes: same representation, different meaning.
#[derive(Debug, Clone, Copy)]
struct Meters(f64);
#[derive(Debug, Clone, Copy)]
struct Feet(f64);

impl Feet {
    fn to_meters(self) -> Meters {
        Meters(self.0 * 0.3048)
    }
}

fn add_distance(a: Meters, b: Meters) -> Meters {
    Meters(a.0 + b.0)
}

// A unit struct carries no data. It is useful as a marker or as a trait implementor.
#[derive(Debug)]
struct AlwaysEqual;

fn main() {
    let orange = Rgb(255, 165, 0);
    let Rgb(r, g, b) = orange; // destructure a tuple struct
    println!("{orange:?} -> r={r}, g={g}, b={b}, green again = {}", orange.1);

    let run = Meters(5000.0);
    let walk = Feet(3280.84).to_meters();
    // add_distance(run, Feet(10.0)); // error[E0308]: expected `Meters`, found `Feet`
    println!("total = {:.1} m", add_distance(run, walk).0);

    // Newtypes cost nothing at run time.
    println!("size_of::<Meters>() = {}, size_of::<f64>() = {}",
        std::mem::size_of::<Meters>(), std::mem::size_of::<f64>());

    let marker = AlwaysEqual;
    println!("{marker:?} has size {}", std::mem::size_of::<AlwaysEqual>());
}
```

```text
Rgb(255, 165, 0) -> r=255, g=165, b=0, green again = 165
total = 6000.0 m
size_of::<Meters>() = 8, size_of::<f64>() = 8
AlwaysEqual has size 0
```

**튜플 구조체(tuple struct)** 는 `struct Rgb(u8, u8, u8);`처럼 정의하고, 튜플처럼 `.0`, `.1`로 접근하거나 구조 분해합니다. 필드의 의미가 위치만으로 분명할 때(색상의 RGB, 좌표의 x와 y) 씁니다.

튜플 구조체는 일반 튜플과 달리 **고유한 타입**입니다. `Rgb(255, 165, 0)`과 `(255, 165, 0)`은 다른 타입이고, 필드 구성이 같은 두 튜플 구조체도 서로 다른 타입입니다. 이 성질을 이용하는 것이 **뉴타입 패턴(newtype pattern)** 입니다. `Meters(f64)`와 `Feet(f64)`는 둘 다 `f64` 하나를 감쌀 뿐이지만, `add_distance(run, Feet(10.0))`은 컴파일되지 않습니다. 1999년 NASA의 화성 기후 궤도선은 한 팀이 파운드-초 단위로, 다른 팀이 뉴턴-초 단위로 계산한 값을 섞어 쓰다 추락했습니다. 뉴타입은 이런 실수를 타입 수준에서 막습니다.

뉴타입의 비용은 **없습니다.** 예제가 보여 주듯이 `Meters`의 크기는 `f64`와 같고, 컴파일된 코드도 같습니다. Rust의 "제로 비용 추상화(zero-cost abstraction)" 원칙의 대표적인 예입니다.

**유닛 구조체(unit struct)** 는 필드가 하나도 없는 구조체입니다. 크기가 0이며, 데이터 없이 타입 자체가 의미를 가질 때 씁니다. 12장에서 트레이트를 구현하기 위한 타입으로, 22장에서 타입 수준의 표지(marker)로 다시 만납니다.

## 7.3 impl 블록과 메서드

구조체에 동작을 붙이려면 `impl` 블록 안에 **메서드(method)** 를 정의합니다.

**예제 7-3** 메서드와 세 가지 self (`code/ch07-structs/examples/ex03_methods.rs`)

```rust
//! 예제 7-3: 메서드와 세 가지 self.
//! 실행: cargo run -p ch07-structs --example ex03_methods

#[derive(Debug, Clone, PartialEq)]
struct Rectangle {
    width: u32,
    height: u32,
}

impl Rectangle {
    // &self: read only. Shorthand for `self: &Self`.
    fn area(&self) -> u32 {
        self.width * self.height
    }

    fn can_hold(&self, other: &Rectangle) -> bool {
        self.width > other.width && self.height > other.height
    }

    // &mut self: modify in place.
    fn scale(&mut self, factor: u32) {
        self.width *= factor;
        self.height *= factor;
    }

    // self: take ownership and turn the value into something else.
    fn into_dimensions(self) -> (u32, u32) {
        (self.width, self.height)
    }
}

// Several impl blocks for one type are allowed.
impl Rectangle {
    fn is_square(&self) -> bool {
        self.width == self.height
    }
}

fn main() {
    let mut rect = Rectangle { width: 30, height: 50 };
    let small = Rectangle { width: 10, height: 40 };

    println!("area = {}", rect.area());
    println!("can hold small? {}", rect.can_hold(&small));
    println!("square? {}", rect.is_square());

    rect.scale(2); // auto-borrows: (&mut rect).scale(2)
    println!("scaled = {rect:?}");

    // Method call syntax is sugar for a function call with an explicit receiver.
    println!("Rectangle::area(&rect) = {}", Rectangle::area(&rect));

    let (w, h) = rect.into_dimensions(); // `rect` is consumed here
    println!("dimensions = {w} x {h}");
    // println!("{rect:?}"); // error[E0382]: borrow of moved value: `rect`
}
```

```text
area = 1500
can hold small? true
square? false
scaled = Rectangle { width: 60, height: 100 }
Rectangle::area(&rect) = 6000
dimensions = 60 x 100
```

메서드는 첫 번째 매개변수가 `self`인 함수입니다. `self`는 메서드를 호출한 인스턴스를 가리키며, 그 타입은 `impl` 대상인 `Self`(여기서는 `Rectangle`)와 관련됩니다. 하나의 타입에 `impl` 블록을 여러 개 둘 수 있습니다. 12장에서 트레이트 구현을 별도 블록으로 나누게 되고, 11장에서 특정 제네릭 인수에 대해서만 메서드를 정의하는 데 이 기능을 씁니다.

**메서드 호출은 함수 호출의 축약입니다.** `rect.area()`는 `Rectangle::area(&rect)`와 같습니다. 이 둘이 같다는 것을 알면 메서드가 마법이 아니라는 점이 분명해집니다. 메서드는 구조체의 이름 공간 안에 정의된 함수이고, 점(`.`) 문법은 첫 인수를 앞으로 꺼내 쓴 것일 뿐입니다.

**자동 참조.** `rect.scale(2)`를 호출할 때 `&mut rect`라고 쓰지 않았습니다. 메서드 호출에서는 컴파일러가 수신자의 시그니처에 맞게 `&`, `&mut`, `*`를 자동으로 붙여 줍니다. C++의 `->`처럼 포인터인지 값인지에 따라 문법을 바꿀 필요가 없습니다. 이 편리함 덕분에 메서드 호출 지점에서는 차용이 눈에 덜 띄지만, 차용 규칙은 그대로 적용됩니다. `rect`가 불변이면 `rect.scale(2)`는 컴파일되지 않습니다(7.7절 실수 2).

## 7.4 self, &self, &mut self

메서드의 수신자(receiver)는 세 가지 형태 중 하나입니다. 5장의 매개변수 설계 원칙이 그대로 적용됩니다.

| 수신자 | 의미 | 호출 후 인스턴스 | 쓰는 곳 |
|---|---|---|---|
| `&self` | 읽기만 한다 | 그대로 | 조회, 계산(`area`, `len`, `is_empty`) |
| `&mut self` | 수정한다 | 내용이 바뀜 | 상태 변경(`scale`, `push`, `clear`) |
| `self` | 소유권을 가져간다 | 사용 불가(소비됨) | 다른 값으로 변환(`into_*`), 상태 전이, 빌더 |

`&self`는 `self: &Self`의, `&mut self`는 `self: &mut Self`의 축약입니다. 수신자 타입을 명시하는 형태도 쓸 수 있는데, 28장의 `self: Pin<&mut Self>`가 그 예입니다.

**`self`로 받는 메서드는 드뭅니다만, 강력합니다.** `into_dimensions(self)`는 사각형을 소비해 튜플로 바꿉니다. 호출 뒤에는 `rect`를 쓸 수 없습니다. 이 성질은 "이 값은 이 시점 이후 더 이상 존재하지 않는다"를 컴파일러가 보장하게 해 줍니다. 4장 설계 관점에서 말한 `send(email: Draft) -> Sent`가 바로 이런 메서드입니다. 이름이 `into_`로 시작하는 메서드는 자신을 소비해 다른 타입으로 바꾼다는 관례가 있고(`String::into_bytes`, `Vec::into_iter`), `as_`는 저렴하게 다른 관점의 참조를 빌려준다는(`String::as_str`, `as_bytes`), `to_`는 비용이 드는 변환으로 새 값을 만든다는(`to_string`, `to_uppercase`) 관례가 있습니다.

`Copy` 타입은 예외입니다. 예제 7-2의 `Feet::to_meters(self)`는 `self`로 받지만, `Feet`가 `Copy`이므로 호출 뒤에도 원래 값을 쓸 수 있습니다. 작은 `Copy` 타입은 참조보다 값으로 넘기는 것이 오히려 효율적이므로, 표준 라이브러리도 `i32::abs(self)`처럼 값으로 받습니다.

> **주의**: `&self` 메서드에서 필드를 반환하려 할 때 자주 실수합니다. `fn name(&self) -> String { self.name }`은 빌린 인스턴스에서 필드를 **이동**하려는 것이므로 컴파일되지 않습니다(7.7절 실수 3). 읽기 전용 접근자(getter)는 `fn name(&self) -> &str { &self.name }`처럼 참조를 돌려줍니다.

## 7.5 연관 함수와 생성자 관례

`impl` 블록 안의 함수 중 `self`를 받지 않는 함수를 **연관 함수(associated function)** 라고 부릅니다. 다른 언어의 정적 메서드에 해당하며, `타입::함수()`로 호출합니다. `String::from`, `Vec::new`가 연관 함수입니다.

**예제 7-4** 연관 함수, 생성자 관례, 캡슐화된 불변 조건 (`code/ch07-structs/examples/ex04_constructors.rs`)

```rust
//! 예제 7-4: 연관 함수, 생성자 관례, 캡슐화된 불변 조건.
//! 실행: cargo run -p ch07-structs --example ex04_constructors

mod geometry {
    #[derive(Debug, Clone, Copy, PartialEq)]
    pub struct Point {
        pub x: f64,
        pub y: f64,
    }

    impl Point {
        pub const ORIGIN: Point = Point { x: 0.0, y: 0.0 }; // associated constant

        pub fn new(x: f64, y: f64) -> Self {
            Self { x, y }
        }

        pub fn distance(&self, other: &Point) -> f64 {
            ((self.x - other.x).powi(2) + (self.y - other.y).powi(2)).sqrt()
        }
    }

    /// A percentage that is always within 0..=100.
    /// The field is private, so the only way in is through `new`.
    #[derive(Debug, Clone, Copy, PartialEq)]
    pub struct Percent(u8);

    impl Percent {
        pub fn new(value: u8) -> Option<Self> {
            if value <= 100 { Some(Self(value)) } else { None }
        }

        pub fn value(self) -> u8 {
            self.0
        }
    }
}

use geometry::{Percent, Point};

fn main() {
    let p = Point::new(3.0, 4.0);
    println!("distance from origin = {}", p.distance(&Point::ORIGIN));

    println!("Percent::new(42)  = {:?}", Percent::new(42));
    println!("Percent::new(150) = {:?}", Percent::new(150));
    let half = Percent::new(50).expect("valid percentage");
    println!("half = {}%", half.value());
    // let broken = geometry::Percent(150); // error[E0603]: tuple struct constructor `Percent` is private

    // Standard library constructors follow the same conventions.
    let mut names: Vec<String> = Vec::with_capacity(8);
    names.push(String::new());
    println!("capacity >= 8: {}", names.capacity() >= 8);
}
```

```text
distance from origin = 5
Percent::new(42)  = Some(Percent(42))
Percent::new(150) = None
half = 50%
capacity >= 8: true
```

### 생성자 관례

Rust에는 생성자라는 특별한 문법이 없습니다. 구조체 리터럴(`Point { x, y }`)이 유일한 생성 방법이고, 생성 로직이 필요하면 그것을 감싼 연관 함수를 만듭니다. 관례는 다음과 같습니다.

- **`new`**: 가장 기본적인 생성자. 인수가 없거나 필수 값만 받습니다.
- **`with_*`**: 설정을 추가로 받는 생성자. `Vec::with_capacity(n)`처럼 씁니다.
- **`from_*`**: 다른 표현에서 변환하는 생성자. `String::from_utf8(bytes)`.
- **실패할 수 있는 생성자**는 `Option`이나 `Result`를 돌려줍니다. `Percent::new`가 그 예입니다.
- **필수 값이 없는 타입**은 `new` 대신 또는 함께 `Default` 트레이트를 구현합니다(7.6절).

`impl` 블록 안에서 `Self`는 그 타입의 이름을 대신합니다. `Self { x, y }`, `-> Self`처럼 쓰면 타입 이름이 바뀌어도 고칠 곳이 줄어듭니다. **연관 상수(associated constant)** 도 정의할 수 있습니다. `Point::ORIGIN`, `i32::MAX`, `f64::EPSILON`이 그 예입니다.

### 비공개 필드와 불변 조건

예제 7-4에서 가장 중요한 부분은 `Percent`입니다. `Percent`는 0~100 사이의 값만 가져야 한다는 **불변 조건**을 가집니다. 이 조건을 어떻게 강제할까요?

Rust의 **가시성(visibility)** 은 모듈 단위로 동작합니다. 구조체와 필드, 함수는 기본적으로 **비공개(private)** 이며, 같은 모듈(과 그 하위 모듈) 안에서만 보입니다. `pub`을 붙여야 모듈 밖에서 쓸 수 있습니다. 예제에서는 `mod geometry { ... }`로 모듈을 만들고, `Percent` 타입과 `new`, `value` 메서드는 `pub`으로, 필드 `.0`은 비공개로 두었습니다.

그 결과 `geometry` 모듈 밖에서는 `Percent(150)`처럼 직접 만들 수 없고(7.7절 실수 5와 비슷한 `E0603` 오류), 반드시 `Percent::new`를 거쳐야 합니다. `new`가 범위를 검사하므로, **모듈 밖의 코드가 만드는 모든 `Percent` 값은 0~100 범위에 있음이 보장됩니다.** 이 값을 받는 함수는 범위를 다시 검사할 필요가 없습니다. 검사는 생성 시점에 한 번만 일어나고, 그 결과는 타입에 기록됩니다.

이 기법을 흔히 **"검증하지 말고 파싱하라(parse, don't validate)"** 라고 부릅니다. 값을 받을 때마다 검증하는 대신, 경계에서 한 번 검증해 더 정확한 타입으로 바꾸고, 내부에서는 그 타입을 믿는 것입니다. 2장의 설계 관점에서 예고한 내용이 바로 이것입니다.

`Point`처럼 불변 조건이 없는 단순한 데이터라면 필드를 `pub`으로 열어 두는 것도 좋은 선택입니다. 모든 필드에 접근자 메서드를 만드는 것은 Rust에서 관용적이지 않습니다. **지켜야 할 불변 조건이 있을 때 필드를 숨기십시오.** 모듈과 가시성 규칙은 19장에서 자세히 다룹니다.

## 7.6 derive로 기본 트레이트 얻기

`#[derive(...)]` 속성은 표준 트레이트의 구현을 컴파일러가 자동으로 만들게 합니다. 트레이트는 12장에서 정식으로 다루지만, `derive`는 지금 바로 쓸 수 있을 만큼 간단하고 유용합니다.

**예제 7-5** derive로 얻는 표준 트레이트 (`code/ch07-structs/examples/ex05_derive.rs`)

```rust
//! 예제 7-5: derive로 얻는 표준 트레이트.
//! 실행: cargo run -p ch07-structs --example ex05_derive

use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
struct Version {
    major: u32,
    minor: u32,
    patch: u32,
}

#[derive(Debug, Clone, Default, PartialEq)]
struct Settings {
    name: String,
    retries: u32,
    verbose: bool,
    ratio: f64,
}

fn main() {
    let v1 = Version { major: 1, minor: 2, patch: 3 };
    let v2 = Version { major: 1, minor: 10, patch: 0 };

    // PartialOrd/Ord compare fields in declaration order (lexicographically).
    println!("{v1:?} < {v2:?} ? {}", v1 < v2);
    println!("max = {:?}", v1.max(v2));

    let mut versions = vec![v2, v1, Version::default()];
    versions.sort();
    println!("sorted = {versions:?}");

    // Hash + Eq lets a type be a HashSet / HashMap key.
    let unique: HashSet<Version> = [v1, v1, v2].into_iter().collect();
    println!("unique versions = {}", unique.len());

    // Default fills every field with its own default value.
    let base = Settings::default();
    println!("{base:?}");
    let custom = Settings { retries: 3, ..Default::default() };
    println!("{custom:?}");

    // Clone vs Copy: Settings owns a String, so it can only be cloned.
    let copy = custom.clone();
    println!("clone equal? {}", copy == custom);
}
```

```text
Version { major: 1, minor: 2, patch: 3 } < Version { major: 1, minor: 10, patch: 0 } ? true
max = Version { major: 1, minor: 10, patch: 0 }
sorted = [Version { major: 0, minor: 0, patch: 0 }, Version { major: 1, minor: 2, patch: 3 }, Version { major: 1, minor: 10, patch: 0 }]
unique versions = 2
Settings { name: "", retries: 0, verbose: false, ratio: 0.0 }
Settings { name: "", retries: 3, verbose: false, ratio: 0.0 }
clone equal? true
```

| 트레이트 | 얻는 기능 | 파생 조건 | 비고 |
|---|---|---|---|
| `Debug` | `{:?}` 출력 | 모든 필드가 `Debug` | 거의 모든 타입에 붙일 것 |
| `Clone` | `.clone()` | 모든 필드가 `Clone` | 필드별 복제 |
| `Copy` | 이동 대신 복사 | 모든 필드가 `Copy`, `Clone`도 함께 | `Drop`과 함께 쓸 수 없음(4장) |
| `PartialEq`, `Eq` | `==`, `!=` | 모든 필드가 해당 트레이트 | 부동소수점 필드가 있으면 `Eq` 불가 |
| `PartialOrd`, `Ord` | `<`, `>`, `max`, `sort` | 모든 필드가 해당 트레이트 | 필드 선언 순서로 사전식 비교 |
| `Hash` | `HashMap`, `HashSet`의 키 | 모든 필드가 `Hash` | `Eq`와 함께 |
| `Default` | `Type::default()` | 모든 필드가 `Default` | 숫자 0, 빈 문자열, `false` 등 |

`PartialOrd`/`Ord`를 파생하면 **필드를 선언한 순서대로** 비교합니다. `Version`의 필드를 `major`, `minor`, `patch` 순서로 선언했기 때문에 시맨틱 버전이 올바르게 비교됩니다. 필드 순서를 바꾸면 비교 결과가 달라지므로, 순서에 의미가 있는 타입은 필드 순서에 주의해야 합니다.

`Settings`는 `f64` 필드 때문에 `Eq`, `Ord`, `Hash`를 파생할 수 없습니다. 2장에서 본 NaN 때문입니다. 또한 `String` 필드 때문에 `Copy`가 될 수 없고 `Clone`만 가능합니다. 파생 조건은 "모든 필드가 그 트레이트를 구현해야 한다"로 일관되므로, 필드 타입을 보면 어떤 트레이트를 파생할 수 있는지 알 수 있습니다.

`Default`와 구조체 갱신 문법을 함께 쓰는 `Settings { retries: 3, ..Default::default() }`는 매우 흔한 관용구입니다. 바꾸고 싶은 필드만 적고 나머지는 기본값으로 채웁니다. Rust에 기본 매개변수가 없는 것을 보완하는 방법 중 하나입니다.

### Display 직접 구현하기

`Debug`는 파생할 수 있지만, 사용자에게 보여 줄 형식인 `Display`는 파생할 수 없습니다. 사용자에게 어떻게 보일지는 프로그래머만 정할 수 있기 때문입니다. 직접 구현하는 방법을 미리 보겠습니다.

**예제 7-6** Display를 직접 구현해 사용자용 출력 만들기 (`code/ch07-structs/examples/ex06_display.rs`)

```rust
//! 예제 7-6: Display를 직접 구현해 사용자용 출력 만들기.
//! 실행: cargo run -p ch07-structs --example ex06_display

use std::fmt;

#[derive(Debug, Clone, Copy)]
struct Money {
    cents: i64,
}

impl fmt::Display for Money {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let sign = if self.cents < 0 { "-" } else { "" };
        let abs = self.cents.abs();
        write!(f, "{sign}${}.{:02}", abs / 100, abs % 100)
    }
}

fn main() {
    let prices = [Money { cents: 1999 }, Money { cents: 5 }, Money { cents: -250 }];
    for p in prices {
        println!("{p} (debug: {p:?})");
    }
    // Display also gives us to_string() for free.
    let label: String = prices[0].to_string();
    println!("label = {label}, width-aware: [{:>10}]", label);
}
```

```text
$19.99 (debug: Money { cents: 1999 })
$0.05 (debug: Money { cents: 5 })
-$2.50 (debug: Money { cents: -250 })
label = $19.99, width-aware: [    $19.99]
```

`impl fmt::Display for Money`는 "`Money` 타입에 `Display` 트레이트를 구현한다"는 뜻입니다. 트레이트가 요구하는 `fmt` 메서드를 정의하면, `{}`로 출력할 수 있게 되고 `to_string()` 메서드도 자동으로 생깁니다. `write!` 매크로는 `format!`과 같은 문법으로 포매터에 씁니다. 반환 타입 `fmt::Result`는 9장의 `Result`의 한 형태입니다.

예제의 마지막 줄에서 너비 지정자 `{:>10}`을 `Money` 값이 아니라 `label` 문자열에 적용한 이유가 있습니다. 우리의 `fmt` 구현은 `write!`로 바로 출력하므로 호출한 쪽의 너비와 정렬 설정을 무시합니다. 설정을 존중하려면 `f.pad(...)`를 쓰거나, 먼저 문자열을 만든 뒤 출력해야 합니다. 12장에서 트레이트를 정식으로 배운 뒤 이런 세부 사항을 다시 다룹니다.

> **참고**: 금액을 `f64`로 표현하지 않고 센트 단위의 정수로 표현한 것도 의도적인 설계입니다. 2장에서 본 부동소수점 오차가 금액 계산에서는 실제 손실이 됩니다.

## 7.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch07-structs/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 필드를 빠뜨림 (E0063)

```rust,compile_fail
struct Point { x: i32, y: i32 }

fn main() {
    let p = Point { x: 1 };
}
```

```text
error[E0063]: missing field `y` in initializer of `Point`
 --> src/main.rs:4:13
  |
4 |     let p = Point { x: 1 };
  |             ^^^^^ missing `y`
```

모든 필드에 값을 줘야 합니다. 일부 필드만 정하고 싶다면 `Default`를 파생하고 `Point { x: 1, ..Default::default() }`로 씁니다.

### 실수 2: 불변 인스턴스에서 &mut self 메서드 호출 (E0596)

```rust,compile_fail
struct Counter { n: u32 }

impl Counter {
    fn bump(&mut self) { self.n += 1; }
}

fn main() {
    let c = Counter { n: 0 };
    c.bump();
}
```

```text
error[E0596]: cannot borrow `c` as mutable, as it is not declared as mutable
 --> src/main.rs:9:5
  |
9 |     c.bump();
  |     ^ cannot borrow as mutable
  |
help: consider changing this to be mutable
  |
8 |     let c = Counter { n: 0 };
  |         +++
```

5장 실수 4와 같은 오류가 메서드 호출에서 나타났습니다. `c.bump()`는 `Counter::bump(&mut c)`와 같으므로 `c`가 가변이어야 합니다. 메서드 호출의 자동 참조 때문에 `&mut`가 코드에 보이지 않을 뿐입니다.

### 실수 3: &self 메서드에서 필드를 이동해 반환 (E0507)

```rust,compile_fail
struct User { name: String }

impl User {
    fn name(&self) -> String {
        self.name
    }
}
```

```text
error[E0507]: cannot move out of `self.name` which is behind a shared reference
 --> src/lib.rs:5:9
  |
5 |         self.name
  |         ^^^^^^^^^ move occurs because `self.name` has type `String`, which does not implement the `Copy` trait
  |
help: consider cloning the value if the performance cost is acceptable
  |
5 |         self.name.clone()
  |                  ++++++++
```

"behind a shared reference"가 핵심입니다. `self`는 빌린 참조이므로 그 안의 필드를 가져갈 수 없습니다. 컴파일러는 `clone()`을 제안하지만, 접근자의 관용적인 형태는 참조를 돌려주는 것입니다. `fn name(&self) -> &str { &self.name }`. 정말로 이름의 소유권을 넘기고 인스턴스는 버릴 생각이라면 `fn into_name(self) -> String { self.name }`처럼 `self`로 받습니다.

### 실수 4: 갱신 문법 뒤에 이동한 필드 사용 (E0382)

```rust,compile_fail
#[derive(Debug)]
struct User { name: String, active: bool }

fn main() {
    let a = User { name: String::from("a"), active: true };
    let b = User { active: false, ..a };
    println!("{} {:?}", a.name, b);
}
```

```text
error[E0382]: borrow of moved value: `a.name`
 --> src/main.rs:7:25
  |
6 |     let b = User { active: false, ..a };
  |             --------------------------- value moved here
7 |     println!("{} {:?}", a.name, b);
  |                         ^^^^^^ value borrowed here after move
  |
  = note: move occurs because `a.name` has type `String`, which does not implement the `Copy` trait
```

7.1절에서 설명한 갱신 문법의 이동입니다. 메시지가 구조체 전체(`a`)가 아니라 필드(`a.name`)를 지목한다는 점에 주목하십시오. 차용 검사기는 필드 단위로 이동을 추적합니다. `a`를 계속 쓰고 싶다면 `..a.clone()`으로 복제본에서 가져오십시오.

### 실수 5: 비공개 필드에 접근 (E0616)

```rust,compile_fail
mod bank {
    pub struct Account { balance: i64 }
    impl Account {
        pub fn new() -> Self { Account { balance: 0 } }
    }
}

fn main() {
    let acc = bank::Account::new();
    println!("{}", acc.balance);
}
```

```text
error[E0616]: field `balance` of struct `Account` is private
 --> src/main.rs:10:24
  |
10 |     println!("{}", acc.balance);
   |                        ^^^^^^^ private field
```

구조체가 `pub`이어도 필드는 따로 `pub`을 붙여야 공개됩니다. 이 오류를 만났을 때 습관적으로 필드에 `pub`을 붙이기 전에, 그 필드가 왜 비공개인지 생각해 보십시오. 잔액은 입금과 출금 메서드를 통해서만 바뀌어야 하는 값일 것입니다. 읽기만 필요하다면 `pub fn balance(&self) -> i64` 접근자를 추가합니다. 연습 문제 4가 이 설계를 다룹니다.

### 실수 6: PartialEq 없이 == 비교 (E0369)

```rust,compile_fail
struct Point { x: i32, y: i32 }

fn main() {
    let a = Point { x: 1, y: 2 };
    let b = Point { x: 1, y: 2 };
    println!("{}", a == b);
}
```

```text
error[E0369]: binary operation `==` cannot be applied to type `Point`
 --> src/main.rs:6:22
  |
6 |     println!("{}", a == b);
  |                    - ^^ - Point
  |                    |
  |                    Point
  |
note: an implementation of `PartialEq` might be missing for `Point`
 --> src/main.rs:1:1
  |
1 | struct Point { x: i32, y: i32 }
  | ^^^^^^^^^^^^ must implement `PartialEq`
help: consider annotating `Point` with `#[derive(PartialEq)]`
  |
1 + #[derive(PartialEq)]
2 | struct Point { x: i32, y: i32 }
  |
```

새로 정의한 타입은 아무 트레이트도 구현하지 않습니다. 비교, 복제, 출력조차 명시적으로 요청해야 합니다. 처음에는 번거롭지만, 의도하지 않은 능력이 타입에 생기지 않는다는 장점이 있습니다. 예를 들어 비밀번호 해시를 담는 타입은 `Debug`를 파생하지 않아 로그에 실수로 찍히는 것을 막을 수 있습니다. 실무에서는 대부분의 데이터 타입에 최소한 `#[derive(Debug, Clone, PartialEq)]`를 붙이는 것으로 시작합니다.

## 7.8 설계 관점: 타입이 지키는 약속

구조체는 단순한 데이터 묶음 이상입니다. 잘 설계된 구조체는 **약속**을 표현합니다.

**필드 이름은 문서다.** `(String, bool)`의 `bool`이 무엇인지는 코드를 읽어야 알 수 있지만, `Task { text, done }`의 `done`은 이름만으로 의미가 분명합니다. 튜플이나 튜플 구조체는 필드가 두세 개이고 의미가 위치로 자명할 때만 쓰십시오.

**타입은 단위와 의미를 구분한다.** 미터와 피트, 사용자 ID와 주문 ID, 섭씨와 화씨처럼 같은 원시 타입으로 표현되지만 섞이면 안 되는 값은 뉴타입으로 감싸십시오. 비용은 없고, 잘못된 조합은 컴파일되지 않습니다.

**비공개 필드는 불변 조건을 지킨다.** 어떤 값이 항상 만족해야 하는 조건이 있다면 필드를 숨기고, 그 조건을 지키는 생성자와 메서드만 공개하십시오. 그러면 조건을 검사하는 코드가 타입 정의 한 곳에 모이고, 나머지 코드는 그 조건을 믿을 수 있습니다. 연습 문제 4의 `Account`는 잔액이 음수가 되지 않는다는 조건을, 잔액을 부호 없는 정수로 표현하고 출금 메서드에서 검사하는 방식으로 지킵니다.

**수신자는 계약의 일부다.** `&self` 메서드는 인스턴스를 바꾸지 않는다고, `&mut self` 메서드는 바꿀 수 있다고, `self` 메서드는 인스턴스를 소비한다고 약속합니다. 시그니처만 보고도 메서드가 무엇을 할 수 있는지 알 수 있도록 가장 약한 수신자를 고르십시오.

이 원칙들은 8장에서 열거형과 결합해 더 강력해집니다. "값이 가질 수 있는 상태"를 열거형으로, "각 상태의 데이터"를 구조체로 표현하면, 잘못된 상태를 아예 표현할 수 없는 타입을 만들 수 있습니다.

## 요약

- 구조체는 이름 붙은 필드의 묶음이다. 모든 필드에 값을 줘야 생성할 수 있고, 가변성은 인스턴스 전체에 적용된다.
- 필드 초기화 축약(`name`)과 갱신 문법(`..other`)이 있다. 갱신 문법은 `Copy`가 아닌 필드를 **이동**시킨다.
- 튜플 구조체는 위치로 접근하는 고유한 타입이다. 뉴타입 패턴은 비용 없이 의미가 다른 값을 구분한다. 유닛 구조체는 크기가 0이다.
- 메서드는 `impl` 블록에 정의하며, `value.method()`는 `Type::method(&value)`의 축약이다. 컴파일러가 수신자에 맞게 자동으로 참조를 만든다.
- 수신자는 읽기면 `&self`, 수정이면 `&mut self`, 소비면 `self`다. `into_`, `as_`, `to_` 이름 관례가 있다.
- `self`를 받지 않는 연관 함수로 생성자(`new`, `with_*`, `from_*`)를 만든다. `Self`는 현재 타입을 가리킨다.
- 가시성은 모듈 단위다. 필드를 비공개로 두고 검증하는 생성자만 공개하면 불변 조건을 타입으로 보장할 수 있다.
- `derive`로 `Debug`, `Clone`, `Copy`, `PartialEq`, `Eq`, `PartialOrd`, `Ord`, `Hash`, `Default`를 얻는다. 모든 필드가 그 트레이트를 구현해야 하며, `Ord`는 필드 선언 순서로 비교한다. `Display`는 직접 구현한다.

## 퀴즈

**문제 1.** 다음 코드는 컴파일될까요?

```rust,ignore
#[derive(Debug)]
struct Config { name: String, port: u16 }

fn main() {
    let a = Config { name: String::from("api"), port: 80 };
    let b = Config { name: String::from("web"), ..a };
    println!("{:?} {:?}", a, b);
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 갱신 문법으로 가져온 필드는 `port`뿐인데, `u16`은 `Copy`이므로 복사됩니다. `name`은 `b`에 새 값을 명시했으므로 `a.name`은 이동하지 않습니다. 따라서 `a`는 부분 이동되지 않았고 전체를 쓸 수 있습니다. 실수 4와 비교해 보십시오.

</details>

**문제 2.** `struct UserId(u64);`와 `struct OrderId(u64);`가 있을 때 다음 중 옳은 것은 무엇일까요?

1. 두 타입은 같은 타입이므로 서로 바꿔 쓸 수 있다.
2. `UserId`는 `u64`보다 메모리를 더 차지한다.
3. `fn find(id: UserId)`에 `OrderId(5)`를 넘기면 컴파일 오류가 난다.
4. `UserId(5) == UserId(5)`는 항상 컴파일된다.

<details>
<summary>정답 보기</summary>

**3번**입니다. 튜플 구조체는 필드 구성이 같아도 서로 다른 타입입니다. 2번은 틀렸습니다. 뉴타입은 감싼 타입과 크기가 같습니다. 4번은 `PartialEq`를 파생하지 않았다면 컴파일되지 않습니다.

</details>

**문제 3.** 다음 메서드 중 호출한 뒤에 인스턴스를 더 이상 쓸 수 없게 되는 것은 무엇일까요? (`Thing`은 `Copy`가 아닙니다.)

1. `fn size(&self) -> usize`
2. `fn reset(&mut self)`
3. `fn into_parts(self) -> (String, u32)`
4. `fn new() -> Self`

<details>
<summary>정답 보기</summary>

**3번**입니다. `self`로 받는 메서드는 인스턴스의 소유권을 가져갑니다. 4번은 `self`를 받지 않는 연관 함수이므로 인스턴스에 대해 호출하는 메서드가 아닙니다.

</details>

**문제 4.** 다음 구조체에 `#[derive(Eq, Hash)]`를 붙일 수 있을까요?

```rust,ignore
#[derive(PartialEq)]
struct Reading { sensor: String, value: f64 }
```

<details>
<summary>정답 보기</summary>

**붙일 수 없습니다.** `f64`가 `Eq`와 `Hash`를 구현하지 않기 때문입니다(NaN). 이 타입을 `HashMap`의 키로 쓰려면 `value`를 정수(예: 밀리 단위)로 바꾸거나, 키로는 `sensor`만 쓰는 식으로 설계를 바꿔야 합니다.

</details>

**문제 5.** 다음 코드의 출력은 무엇일까요?

```rust,ignore
#[derive(Debug, PartialEq, PartialOrd)]
struct Score { points: u32, name: &'static str }

fn main() {
    let a = Score { points: 10, name: "zoe" };
    let b = Score { points: 10, name: "amy" };
    println!("{}", a > b);
}
```

<details>
<summary>정답 보기</summary>

**`true`** 입니다. 파생된 `PartialOrd`는 필드를 선언 순서대로 비교합니다. `points`가 같으므로 다음 필드 `name`을 비교하고, `"zoe" > "amy"`이므로 `a > b`입니다.

</details>

**문제 6.** 7.5절의 `Percent`에서 필드를 `pub struct Percent(pub u8);`로 공개하면 어떤 문제가 생길까요?

<details>
<summary>정답 보기</summary>

모듈 밖에서 `Percent(150)`처럼 범위를 벗어난 값을 직접 만들 수 있게 되어, "모든 `Percent`는 0~100"이라는 불변 조건이 깨집니다. 그러면 `Percent`를 받는 모든 함수가 다시 범위를 검사해야 하고, 타입이 주던 보장이 사라집니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch07-structs/src/solutions.rs`에 있습니다.

### 연습 문제 1: 온도 뉴타입

2장 연습 문제 1의 온도 변환을 뉴타입으로 다시 작성하십시오. `Celsius(f64)`와 `Fahrenheit(f64)` 두 타입을 만들고, `Celsius::to_fahrenheit`와 `Fahrenheit::to_celsius` 메서드를 구현하십시오. 같은 단위끼리는 크기를 비교할 수 있어야 합니다.

<details>
<summary>정답 보기</summary>

```rust
#[derive(Debug, Clone, Copy, PartialEq, PartialOrd)]
pub struct Celsius(pub f64);

#[derive(Debug, Clone, Copy, PartialEq, PartialOrd)]
pub struct Fahrenheit(pub f64);

impl Celsius {
    pub fn to_fahrenheit(self) -> Fahrenheit {
        Fahrenheit(self.0 * 9.0 / 5.0 + 32.0)
    }
}

impl Fahrenheit {
    pub fn to_celsius(self) -> Celsius {
        Celsius((self.0 - 32.0) * 5.0 / 9.0)
    }
}
```

변환 메서드가 `self`로 받는 것은 두 타입이 작은 `Copy` 타입이기 때문입니다. 반환 타입이 다른 단위의 타입이므로, 변환 결과를 원래 단위로 착각해 쓰는 실수가 컴파일 오류가 됩니다. `f64` 필드 때문에 `Eq`, `Ord`는 파생할 수 없고 `PartialEq`, `PartialOrd`만 가능합니다.

</details>

### 연습 문제 2: 스택

`Vec<i32>`를 비공개 필드로 감싼 `Stack` 타입을 만들고, `new`, `push`, `pop`(비었으면 `None`), `peek`(맨 위 원소의 참조), `len`, `is_empty` 메서드를 구현하십시오. 각 메서드의 수신자를 신중히 고르십시오.

<details>
<summary>정답 보기</summary>

```rust
#[derive(Debug, Default)]
pub struct Stack {
    items: Vec<i32>,
}

impl Stack {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn push(&mut self, value: i32) {
        self.items.push(value);
    }
    pub fn pop(&mut self) -> Option<i32> {
        self.items.pop()
    }
    pub fn peek(&self) -> Option<&i32> {
        self.items.last()
    }
    pub fn len(&self) -> usize {
        self.items.len()
    }
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
}
```

`new`가 `Self::default()`를 부르게 해서 두 생성 방법이 같은 결과를 내도록 했습니다. `peek`은 원소를 꺼내지 않으므로 `&self`를 받아 참조를 돌려줍니다. 필드가 비공개이므로 사용자는 `Vec`의 다른 메서드(예: 중간 원소 삭제)를 쓸 수 없고, 스택의 규칙(마지막에 넣은 것을 먼저 꺼냄)이 지켜집니다.

`len`이 있으면 `is_empty`도 함께 제공하는 것이 Rust의 관례이며, Clippy가 `len_without_is_empty` 경고로 상기시켜 줍니다. 11장에서 이 스택을 `i32` 외의 타입에도 쓸 수 있도록 제네릭으로 바꿉니다.

</details>

### 연습 문제 3: 할 일 구조체

6장의 `Task = (String, bool)`을 구조체 `Task { text: String, done: bool }`로 바꾸고, 다음을 구현하십시오.

- `Task::new(text)`: 완료되지 않은 할 일을 만든다. `&str`과 `String` 모두 받을 수 있으면 좋다.
- `complete(&mut self)`: 완료로 표시한다.
- `line(&self, number: usize) -> String`: 6장의 `list`가 출력하던 `1. [x] buy milk` 형식의 한 줄을 만든다.

<details>
<summary>정답 보기</summary>

```rust
#[derive(Debug, Clone, PartialEq)]
pub struct Task {
    pub text: String,
    pub done: bool,
}

impl Task {
    pub fn new(text: impl Into<String>) -> Self {
        Task { text: text.into(), done: false }
    }

    pub fn complete(&mut self) {
        self.done = true;
    }

    pub fn line(&self, number: usize) -> String {
        let mark = if self.done { 'x' } else { ' ' };
        format!("{number}. [{mark}] {}", self.text)
    }
}
```

`text: impl Into<String>`은 11장과 12장에서 배울 문법을 미리 쓴 것으로, "`String`으로 바꿀 수 있는 어떤 타입이든"이라는 뜻입니다. `&str`을 넘기면 복사해 새 `String`을 만들고, `String`을 넘기면 그대로 이동하므로, 호출하는 쪽에서 `to_string()`을 쓸 필요가 없고 불필요한 복사도 없습니다. `&str`만 받게 하면 이미 `String`을 가진 호출자도 복사를 해야 하고, `String`만 받게 하면 리터럴을 넘길 때 `to_string()`이 필요합니다.

목록 출력 형식이 `Task`의 메서드로 들어오면서, 6장의 `list` 함수는 각 할 일의 `line`을 호출하기만 하면 됩니다. 데이터와 그 데이터의 표현이 한 곳에 모였습니다. 14장에서 이 구조체를 할 일 프로그램에 적용합니다.

</details>

### 연습 문제 4 (도전): 은행 계좌

다음 조건을 만족하는 `Account` 타입을 설계하십시오.

- 소유자 이름과 잔액(센트 단위)을 가진다. 잔액은 **절대 음수가 될 수 없다.**
- `open(owner: &str)`으로 잔액 0인 계좌를 연다.
- `deposit(amount)`, `withdraw(amount) -> bool`(잔액이 부족하면 아무것도 바꾸지 않고 `false`).
- `transfer(&mut self, to: &mut Account, amount) -> bool`: 이체. 실패하면 두 계좌 모두 그대로여야 한다.
- 모든 입출금 기록(입금은 양수, 출금은 음수)을 조회할 수 있다. 단, 외부에서 기록을 수정할 수는 없어야 한다.

<details>
<summary>정답 보기</summary>

```rust
#[derive(Debug)]
pub struct Account {
    owner: String,
    balance: u64,
    history: Vec<i64>,
}

impl Account {
    pub fn open(owner: &str) -> Self {
        Account { owner: owner.to_string(), balance: 0, history: Vec::new() }
    }

    pub fn owner(&self) -> &str {
        &self.owner
    }

    pub fn balance(&self) -> u64 {
        self.balance
    }

    pub fn deposit(&mut self, amount: u64) {
        self.balance += amount;
        self.history.push(amount as i64);
    }

    pub fn withdraw(&mut self, amount: u64) -> bool {
        match self.balance.checked_sub(amount) {
            Some(rest) => {
                self.balance = rest;
                self.history.push(-(amount as i64));
                true
            }
            None => false,
        }
    }

    pub fn transfer(&mut self, to: &mut Account, amount: u64) -> bool {
        if self.withdraw(amount) {
            to.deposit(amount);
            true
        } else {
            false
        }
    }

    pub fn history(&self) -> &[i64] {
        &self.history
    }
}
```

불변 조건을 지키는 장치가 세 겹입니다. 잔액의 타입이 `u64`이므로 음수를 표현할 수 없고, 필드가 비공개이므로 메서드를 거치지 않고는 바꿀 수 없으며, `withdraw`는 2장의 `checked_sub`로 뺄 수 있는지 먼저 확인합니다. `match`는 다음 장에서 배울 문법으로, `Some`이면 첫 갈래를, `None`이면 둘째 갈래를 실행합니다.

`history`는 `&[i64]`를 돌려주므로 외부에서 읽을 수는 있지만 수정할 수는 없습니다. `&Vec<i64>`가 아니라 슬라이스를 돌려준 것은 5장의 원칙을 따른 것으로, 내부 표현을 `Vec`이 아닌 다른 컬렉션으로 바꾸더라도 공개 API를 유지할 여지를 남깁니다.

`transfer`에서 `self`와 `to`가 같은 계좌일 수는 없을까요? `a.transfer(&mut a, 100)`은 같은 값에 대한 가변 참조 두 개를 동시에 만드는 것이므로 차용 검사기가 막습니다(`E0499`). 다른 언어라면 "자기 자신에게 이체" 경우를 따로 처리해야 했을 것입니다.

`amount as i64`는 `u64`의 큰 값을 음수로 잘못 바꿀 수 있습니다(2장). 실무 코드라면 `i64::try_from(amount)`로 검사하거나, 금액 자체를 뉴타입으로 만들어 범위를 제한해야 합니다. 9장의 오류 처리를 배운 뒤 `withdraw`가 `bool` 대신 실패 이유를 담은 `Result`를 돌려주도록 고쳐 보십시오.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 5장 "Using Structs to Structure Related Data"
- 『Rust API Guidelines』의 "Naming"(C-CONV: `as_`, `to_`, `into_` 관례)과 "Predictability"(C-CTOR: 생성자 관례) 항목
- Alexis King, "Parse, don't validate": 7.5절의 설계 원칙을 하스켈 예제로 설명한 글. Rust에도 그대로 적용됩니다.

다음 장에서는 Rust 타입 시스템의 또 다른 축인 열거형을 다룹니다. 구조체가 "이것 **그리고** 저것"을 표현한다면, 열거형은 "이것 **또는** 저것"을 표현합니다.
