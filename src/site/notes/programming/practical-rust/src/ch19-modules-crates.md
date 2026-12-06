---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch19-modules-crates/","dg-note-properties":{}}
---


# 19장 모듈, 크레이트, 워크스페이스

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 모듈 트리를 설계하고, 모듈을 한 파일 안에 또는 여러 파일로 나눠 정의할 수 있다.
> - `pub`, `pub(crate)`, `pub(super)`, `pub(in path)`로 항목의 가시성을 필요한 만큼만 열 수 있다.
> - `use`, 절대 경로와 상대 경로, 별칭, 재수출(`pub use`)을 관용에 맞게 쓸 수 있다.
> - 하나의 패키지에 라이브러리와 여러 바이너리, 예제, 통합 테스트를 배치할 수 있다.
> - Cargo 기능(features)으로 선택적인 코드와 의존성을 켜고 끌 수 있다.
> - 워크스페이스로 여러 크레이트를 함께 관리할 수 있다.
> - 시맨틱 버저닝과 Cargo의 버전 요구 사항을 이해하고, 크레이트를 crates.io에 배포하는 절차를 설명할 수 있다.

지금까지 우리는 모듈과 크레이트를 여러 번 스쳐 지나갔습니다. 6장에서 `lib.rs`와 `main.rs`를 나눴고, 7장에서 `mod geometry { ... }`로 비공개 필드를 만들었고, 12장에서 트레이트를 `use`로 가져와야 메서드를 쓸 수 있었고, 14장에서 파일을 여섯 개로 나눴습니다. 그때마다 "19장에서 자세히 다룬다"고 미뤄 두었습니다.

이 장은 Rust 코드를 **조직하는** 방법을 다룹니다. 작은 프로그램에서는 사소해 보이지만, 코드가 커지고 여러 사람이 함께 일하고 다른 사람이 쓸 라이브러리를 배포하게 되면, 무엇을 공개하고 무엇을 숨길지가 설계의 핵심이 됩니다. 7장에서 비공개 필드로 불변 조건을 지켰던 것처럼, 모듈의 가시성은 **API의 경계**를 정합니다.

이 장의 예제 코드는 `code/ch19-modules`에 있으며, 지금까지와 달리 여러 파일로 이루어진 실제 크레이트입니다.

## 19.1 모듈 트리와 가시성

### 용어 정리

| 용어 | 의미 | 예 |
|---|---|---|
| **패키지(package)** | `Cargo.toml` 하나와 그것이 빌드하는 크레이트들의 묶음 | `code/ch19-modules/` |
| **크레이트(crate)** | 컴파일의 단위. 하나의 라이브러리 또는 실행 파일 | `ch19_modules` 라이브러리, `areas` 바이너리 |
| **크레이트 루트(crate root)** | 컴파일러가 크레이트를 읽기 시작하는 파일 | `src/lib.rs`, `src/main.rs`, `src/bin/areas.rs` |
| **모듈(module)** | 크레이트 안에서 항목을 묶고 가시성을 정하는 이름 공간 | `geometry`, `geometry::shapes` |
| **경로(path)** | 항목의 이름 | `crate::geometry::shapes::Rect` |

한 패키지는 라이브러리 크레이트를 **많아야 하나**, 바이너리 크레이트를 여러 개 가질 수 있습니다. 크레이트 안의 모듈들은 크레이트 루트를 뿌리로 하는 **트리**를 이룹니다.

### 한 파일 안의 모듈

**예제 19-1** 한 파일 안의 모듈 트리와 가시성 (`code/ch19-modules/examples/ex01_inline_modules.rs`)

```rust
//! 예제 19-1: 한 파일 안의 모듈 트리와 가시성.
//! 실행: cargo run -p ch19-modules --example ex01_inline_modules

mod restaurant {
    pub mod front_of_house {
        pub fn add_to_waitlist(name: &str) -> String {
            format!("{name} added ({})", super::back_of_house::kitchen_status())
        }

        fn seat_at_table() {} // private: only usable inside front_of_house

        pub fn seat_everyone() {
            seat_at_table();
        }
    }

    mod back_of_house {
        // pub(super): visible to the parent `restaurant` and its other children
        pub(super) fn kitchen_status() -> &'static str {
            "kitchen open"
        }

        // A public struct may still have private fields.
        pub struct Breakfast {
            pub toast: String,
            seasonal_fruit: String,
        }

        impl Breakfast {
            pub fn summer(toast: &str) -> Breakfast {
                Breakfast { toast: toast.to_string(), seasonal_fruit: String::from("peaches") }
            }
            pub fn fruit(&self) -> &str {
                &self.seasonal_fruit
            }
        }

        // A public enum makes all its variants public.
        #[derive(Debug)]
        pub enum Appetizer {
            Soup,
            Salad,
        }
    }

    pub fn eat_at_restaurant() -> String {
        let mut meal = back_of_house::Breakfast::summer("rye");
        meal.toast = String::from("wheat"); // pub field: may change
        // meal.seasonal_fruit = ...;       // private field: error[E0616]
        let order = [back_of_house::Appetizer::Soup, back_of_house::Appetizer::Salad];
        format!("{} toast with {}, then {:?}", meal.toast, meal.fruit(), order)
    }
}

fn main() {
    // Absolute path from the crate root, and a relative path.
    println!("{}", crate::restaurant::front_of_house::add_to_waitlist("ferris"));
    restaurant::front_of_house::seat_everyone();
    println!("{}", restaurant::eat_at_restaurant());
    // restaurant::back_of_house::kitchen_status(); // error[E0603]: module `back_of_house` is private
}
```

```text
ferris added (kitchen open)
wheat toast with peaches, then [Soup, Salad]
```

`mod 이름 { ... }`은 모듈을 정의합니다. 이 예제의 모듈 트리는 다음과 같습니다.

```text
crate
└── restaurant
    ├── front_of_house   (pub)
    │   ├── add_to_waitlist   (pub)
    │   ├── seat_at_table     (private)
    │   └── seat_everyone     (pub)
    ├── back_of_house    (private)
    │   ├── kitchen_status    (pub(super))
    │   ├── Breakfast         (pub struct, 필드 하나는 private)
    │   └── Appetizer         (pub enum)
    └── eat_at_restaurant (pub)
```

### 가시성 규칙

Rust의 가시성 규칙은 한 문장으로 요약됩니다. **모든 항목은 기본적으로 비공개이며, 비공개 항목은 그것이 정의된 모듈과 그 하위 모듈에서만 보입니다.** 자식은 부모의 비공개 항목을 볼 수 있지만, 부모는 자식의 비공개 항목을 볼 수 없습니다. 그래서 `restaurant`의 `eat_at_restaurant`는 비공개 모듈 `back_of_house`를 쓸 수 있지만(같은 부모 아래의 형제), `main`에서는 `restaurant::back_of_house`에 접근할 수 없습니다.

가시성을 여는 방법은 다섯 단계가 있습니다.

| 표기 | 보이는 범위 |
|---|---|
| (없음) | 현재 모듈과 그 하위 모듈 |
| `pub(self)` | 위와 같음(명시적 표기) |
| `pub(super)` | 부모 모듈과 그 하위 전체 |
| `pub(in crate::a::b)` | 지정한 조상 모듈과 그 하위 전체 |
| `pub(crate)` | 현재 크레이트 전체 |
| `pub` | 어디서나(크레이트 밖 포함, 경로상의 모듈들도 공개라면) |

몇 가지 세부 규칙이 있습니다.

- **`pub`은 경로 전체가 열려야 의미가 있습니다.** 공개 함수가 비공개 모듈 안에 있으면 그 모듈 밖에서는 도달할 수 없습니다. `back_of_house`의 `pub struct Breakfast`는 `restaurant` 안에서만 보입니다.
- **구조체의 필드는 각각 따로 공개합니다.** `pub struct`라도 필드는 기본적으로 비공개입니다. 비공개 필드가 하나라도 있으면 바깥에서는 구조체 리터럴로 값을 만들 수 없으므로, `Breakfast::summer` 같은 생성자가 필요합니다. 7장의 `Percent`가 이 규칙으로 불변 조건을 지켰습니다.
- **열거형의 변형은 열거형이 공개면 모두 공개입니다.** 변형 하나만 숨기는 것은 `match`의 철저성 검사와 맞지 않기 때문입니다.
- **테스트 모듈은 자식이므로** 부모의 비공개 항목을 테스트할 수 있습니다. `src/geometry/shapes.rs`의 `tests` 모듈이 비공개 필드 `width`에 접근하는 것이 그 예입니다(20장).

## 19.2 파일로 모듈 나누기

모듈이 커지면 파일로 나눕니다. `mod geometry;`처럼 **본문 없이 세미콜론으로 끝나는** 선언은 "이 모듈의 내용은 다른 파일에 있다"는 뜻입니다. 컴파일러는 정해진 위치에서 파일을 찾습니다.

`code/ch19-modules`의 구조는 다음과 같습니다.

```text
ch19-modules/
├── Cargo.toml
├── src/
│   ├── lib.rs             라이브러리 크레이트 루트: mod geometry; mod report; ...
│   ├── geometry.rs        geometry 모듈: mod shapes; mod units;
│   ├── geometry/
│   │   ├── shapes.rs      geometry::shapes 모듈
│   │   └── units.rs       geometry::units 모듈
│   ├── report.rs          report 모듈
│   ├── main.rs            바이너리 크레이트 루트 (이름: ch19-modules)
│   └── bin/
│       └── areas.rs       두 번째 바이너리 크레이트 루트 (이름: areas)
├── examples/              cargo run --example 로 실행하는 예제들
└── tests/
    └── features.rs        통합 테스트 (20장)
```

규칙은 다음과 같습니다. 모듈 `a`를 선언한 파일이 크레이트 루트(`lib.rs`, `main.rs`)라면 컴파일러는 `src/a.rs`를 찾습니다. 모듈 `a` 안에서 `mod b;`를 선언하면 `src/a/b.rs`를 찾습니다. 즉 **디렉터리 구조가 모듈 트리를 그대로 반영합니다.**

> **참고**: 2018 에디션 이전에는 하위 모듈을 가진 모듈을 `src/geometry/mod.rs`에 두어야 했습니다. 이 방식도 여전히 지원되지만, 편집기 탭에 `mod.rs`가 여러 개 열리면 구분하기 어렵기 때문에, 지금은 `src/geometry.rs`와 `src/geometry/` 디렉터리를 함께 두는 방식이 권장됩니다. 한 프로젝트 안에서는 한 가지 방식으로 통일하십시오.

`mod` 선언은 **모듈 트리에 모듈을 추가**하는 것이지, 다른 언어의 `import`나 `#include`가 아닙니다. 같은 파일을 두 곳에서 `mod`로 선언하면 같은 코드가 두 모듈로 두 번 컴파일됩니다. 이미 트리에 있는 모듈을 다른 곳에서 쓰려면 `use`로 경로를 가져옵니다(19.8절 실수 7).

`src/geometry/shapes.rs`의 내용을 보십시오.

```rust,ignore
//! 도형 트레이트와 구현.

use super::round2; // the parent module's item
use super::units::Meters; // a sibling module through the parent

pub trait Shape {
    fn name(&self) -> &'static str;
    fn area(&self) -> f64;

    /// 넓이를 소수점 아래 둘째 자리로 반올림한 값.
    fn rounded_area(&self) -> f64 {
        round2(self.area())
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Circle {
    pub radius: Meters,
}

/// Fields are private: a Rect can only be built through `Rect::new`,
/// which rejects negative sides.
#[derive(Debug, Clone, Copy)]
pub struct Rect {
    width: Meters,
    height: Meters,
}

impl Rect {
    pub fn new(width: f64, height: f64) -> Option<Self> {
        (width >= 0.0 && height >= 0.0).then_some(Rect { width: Meters(width), height: Meters(height) })
    }

    pub fn width(&self) -> Meters {
        self.width
    }

    /// Only code in `geometry` (this module's parent) and its descendants may call this.
    pub(super) fn scale_unchecked(&mut self, k: f64) {
        self.width = Meters(self.width.0 * k);
        self.height = Meters(self.height.0 * k);
    }
}

impl Shape for Circle {
    fn name(&self) -> &'static str {
        "circle"
    }
    fn area(&self) -> f64 {
        std::f64::consts::PI * self.radius.0 * self.radius.0
    }
}

impl Shape for Rect {
    fn name(&self) -> &'static str {
        "rect"
    }
    fn area(&self) -> f64 {
        self.width.0 * self.height.0
    }
}

#[cfg(test)]
mod tests {
    use super::*; // tests may use private items of their parent module

    #[test]
    fn private_fields_are_visible_to_child_modules() {
        let mut r = Rect::new(2.0, 3.0).unwrap();
        r.scale_unchecked(2.0);
        assert_eq!((r.width.0, r.height.0), (4.0, 6.0));
    }
}
```

`use super::round2`는 부모 모듈(`geometry`)의 `pub(crate)` 함수를, `use super::units::Meters`는 형제 모듈의 타입을 가져옵니다. `Rect`의 필드는 비공개이고 `Rect::new`만 공개되어 있어, 크레이트 밖에서는 음수 변의 사각형을 만들 수 없습니다. `scale_unchecked`는 `pub(super)`이므로 부모인 `geometry` 모듈만 호출할 수 있고, `geometry.rs`는 이것을 검사하는 공개 함수 `scaled`로 감싸 내보냅니다.

```rust,ignore
//! 도형과 단위. 하위 모듈은 `src/geometry/` 디렉터리에 있다.

pub mod shapes;
pub mod units;

use shapes::Rect;

/// Visible everywhere inside this crate, but not to users of the crate.
pub(crate) fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// The parent module may call `Rect::scale_unchecked` (it is `pub(super)`),
/// and wraps it in a checked public function.
pub fn scaled(mut rect: Rect, k: f64) -> Option<Rect> {
    if k < 0.0 {
        return None;
    }
    rect.scale_unchecked(k);
    Some(rect)
}
```

이처럼 **위험한 저수준 연산은 좁은 가시성으로, 검사하는 고수준 연산은 넓은 가시성으로** 두는 것이 가시성 설계의 기본 패턴입니다. 27장의 `unsafe` 코드를 안전한 API로 감쌀 때도 같은 구조를 씁니다.

## 19.3 use와 경로

**예제 19-2** use, 경로, 별칭, 재수출 (`code/ch19-modules/examples/ex02_use_paths.rs`)

```rust
//! 예제 19-2: use, 경로, 별칭, 재수출.
//! 실행: cargo run -p ch19-modules --example ex02_use_paths

use std::collections::HashMap; // bring a type into scope
use std::fmt::{self, Display}; // `self` imports the module itself as well
use std::io::Result as IoResult; // rename to avoid a clash
use std::{cmp::Ordering, mem}; // nested paths

mod network {
    pub mod client {
        pub fn connect() -> &'static str {
            "connected"
        }
    }

    // Re-export: users can write `network::connect` instead of `network::client::connect`.
    pub use self::client::connect;
}

struct Pair(i32, i32);

impl Display for Pair {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "({}, {})", self.0, self.1)
    }
}

fn read_nothing() -> IoResult<usize> {
    Ok(0)
}

fn main() {
    let mut scores: HashMap<&str, i32> = HashMap::new();
    scores.insert("a", 1);
    println!("{scores:?} {}", Pair(1, 2));
    println!("{:?} {}", 3.cmp(&5) == Ordering::Less, mem::size_of::<Pair>());
    println!("{:?}", read_nothing());

    // Functions: idiomatic to import the parent module, then call module::function.
    use network::client;
    println!("{} / {}", client::connect(), network::connect());
}
```

```text
{"a": 1} (1, 2)
true 8
Ok(0)
connected / connected
```

### 경로

경로는 두 가지 형태로 시작합니다.

- **절대 경로**: `crate::`(현재 크레이트의 루트) 또는 외부 크레이트 이름(`std::`, `anyhow::`)으로 시작합니다.
- **상대 경로**: `self::`(현재 모듈), `super::`(부모 모듈), 또는 현재 모듈 안의 이름으로 시작합니다.

어느 쪽을 쓸지는 코드가 함께 움직일 가능성으로 정합니다. 두 모듈이 항상 같이 옮겨진다면 상대 경로가, 따로 옮겨질 수 있다면 절대 경로가 수정할 곳을 줄여 줍니다. 많은 프로젝트가 `crate::`로 시작하는 절대 경로를 기본으로 씁니다.

### use의 관용

`use`는 경로에 짧은 이름을 붙여 현재 스코프로 가져옵니다. Rust 커뮤니티의 관례는 다음과 같습니다.

- **함수는 부모 모듈까지 가져오고 `모듈::함수`로 호출합니다.** `use network::client;` 후 `client::connect()`. 함수가 어디서 왔는지 호출 지점에서 보입니다.
- **타입, 트레이트, 열거형은 이름까지 가져옵니다.** `use std::collections::HashMap;` 후 `HashMap::new()`.
- **이름이 겹치면 별칭을 씁니다.** `use std::io::Result as IoResult;`. 또는 부모 모듈을 가져와 `io::Result`와 `fmt::Result`처럼 구분합니다.
- **중첩 경로로 줄을 줄입니다.** `use std::{cmp::Ordering, mem};`, `use std::fmt::{self, Display};`(`self`는 `fmt` 모듈 자체).
- **글롭(`*`)은 프렐루드와 테스트에서만.** `use some::module::*;`는 무엇을 가져오는지 보이지 않고 이름 충돌을 일으킬 수 있습니다. `use super::*;`(테스트 모듈)와 `use crate::prelude::*;`처럼 의도된 경우에만 씁니다.

`cargo fmt`는 `use` 문을 자동으로 정렬하고 합쳐 줍니다.

### 재수출

`pub use`는 가져온 이름을 **현재 모듈의 공개 API로 다시 내보냅니다.** 예제의 `pub use self::client::connect;` 덕분에 사용자는 `network::connect()`라고 쓸 수 있습니다.

재수출은 **파일 구조와 공개 API를 분리**하게 해 줍니다. `src/lib.rs`를 보십시오.

````rust,ignore
//! # shapes-kit: 19장의 예제 라이브러리
//!
//! 모듈 트리:
//!
//! ```text
//! crate
//! ├── geometry            (src/geometry.rs)
//! │   ├── shapes          (src/geometry/shapes.rs)
//! │   └── units           (src/geometry/units.rs)
//! ├── report              (src/report.rs)
//! ├── prelude             (아래에 인라인으로 정의)
//! ├── mistakes, solutions
//! ```

pub mod geometry;
pub mod report;

pub mod mistakes;
pub mod solutions;

// Re-exports: the public API does not have to mirror the file layout.
pub use geometry::shapes::{Circle, Rect, Shape};
pub use report::summarize;

/// `use ch19_modules::prelude::*;` brings the most common items into scope.
pub mod prelude {
    pub use crate::geometry::shapes::{Circle, Rect, Shape};
    pub use crate::geometry::units::Meters;
}

/// Library version, taken from Cargo.toml at compile time.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
````

내부적으로 `Rect`는 `geometry::shapes` 깊숙이 있지만, `pub use geometry::shapes::{Circle, Rect, Shape};` 덕분에 사용자는 `ch19_modules::Rect`라고 쓸 수 있습니다. 나중에 내부 파일 구조를 바꾸더라도 재수출만 유지하면 사용자 코드는 깨지지 않습니다. 표준 라이브러리도 이렇게 합니다. `std::collections::HashMap`의 실제 구현은 `std::collections::hash::map` 깊숙이 있습니다.

**프렐루드(prelude) 모듈**은 재수출의 특수한 용례입니다. 자주 함께 쓰는 항목들을 한 모듈에 모아 두면, 사용자는 `use ch19_modules::prelude::*;` 한 줄로 가져올 수 있습니다. 12장에서 트레이트 메서드를 쓰려면 트레이트를 가져와야 한다고 했는데, 프렐루드는 그런 트레이트들을 한꺼번에 가져오는 데 특히 유용합니다. Rust 자체도 모든 파일에 `std::prelude`를 자동으로 가져오며, `Option`, `Vec`, `String`, `Clone`, `Iterator` 등을 `use` 없이 쓸 수 있는 이유가 이것입니다.

## 19.4 라이브러리 크레이트와 바이너리 크레이트

하나의 패키지가 라이브러리와 여러 바이너리를 함께 가질 수 있습니다. Cargo는 다음 위치를 자동으로 인식합니다.

| 위치 | 대상 | 실행/빌드 |
|---|---|---|
| `src/lib.rs` | 라이브러리 크레이트(패키지 이름, 하이픈은 밑줄로) | `cargo build` |
| `src/main.rs` | 패키지 이름과 같은 이름의 바이너리 | `cargo run` |
| `src/bin/*.rs` | 파일 이름을 이름으로 하는 바이너리 | `cargo run --bin areas` |
| `examples/*.rs` | 예제 바이너리 | `cargo run --example ex01_inline_modules` |
| `tests/*.rs` | 통합 테스트(20장) | `cargo test` |
| `benches/*.rs` | 벤치마크(25장) | `cargo bench` |

**예제 19-3** 라이브러리 크레이트를 바깥에서 쓰기 (`code/ch19-modules/examples/ex03_library.rs`)

```rust,ignore
//! 예제 19-3: 라이브러리 크레이트를 바깥에서 쓰기.
//! 실행: cargo run -p ch19-modules --example ex03_library
//!       cargo run -p ch19-modules --example ex03_library --features fancy

use ch19_modules::prelude::*;
use ch19_modules::{VERSION, summarize};

fn main() {
    println!("shapes-kit {VERSION}");
    let rect = Rect::new(3.0, 4.0).expect("valid sides");
    let circle = Circle { radius: Meters(1.0) };
    println!("{}", summarize(&[&rect, &circle]));
    println!("rect width = {}", rect.width());
    // Rect { width: Meters(1.0), height: Meters(1.0) }; // error[E0451]: fields are private
    // ch19_modules::geometry::round2(1.0);              // error[E0603]: pub(crate) is not visible here

    #[cfg(feature = "metrics")]
    println!("measured so far: {}", ch19_modules::report::measured_count());
}
```

```text
shapes-kit 0.1.0
rect      12.00
circle     3.14
total     15.14
rect width = 3 m
```

바이너리, 예제, 통합 테스트는 모두 라이브러리 크레이트를 **외부 크레이트처럼** 씁니다. 그래서 `ch19_modules::`로 시작하는 경로로 공개 API에만 접근할 수 있습니다. 주석 처리한 두 줄은 비공개 필드와 `pub(crate)` 함수에 접근하려는 시도로, 주석을 풀면 컴파일 오류가 납니다(19.8절 실수 1, 2).

이 성질은 설계에 유용합니다. **바이너리를 라이브러리의 첫 번째 사용자로 만드십시오.** 6장과 14장에서 로직을 `lib.rs`에, 입출력을 `main.rs`에 둔 것이 이 원칙입니다. 바이너리가 라이브러리의 공개 API만으로 작성될 수 있다면, 그 API는 다른 사용자에게도 충분할 가능성이 높습니다. 예제의 `src/bin/areas.rs`도 공개 API(프렐루드와 `summarize`)만 씁니다.

```text
$ cargo run -q -p ch19-modules --bin areas -- 2 5 0.5
rect      10.00
circle     0.79
total     10.79
```

`env!("CARGO_PKG_VERSION")`은 컴파일 시간에 Cargo가 설정하는 환경 변수를 읽는 매크로로, `Cargo.toml`의 버전을 코드에 넣을 때 씁니다.

## 19.5 Cargo 기능

**기능(feature)** 은 크레이트의 일부 코드와 의존성을 선택적으로 켜고 끄는 Cargo의 장치입니다. `code/ch19-modules/Cargo.toml`의 `[features]` 절을 보십시오.

```toml
[features]
default = []
fancy = []
metrics = []
csv = []        # 연습 문제 4에서 추가
full = ["fancy", "metrics", "csv"]
```

각 기능은 이름과, 그 기능이 함께 켜는 다른 기능들의 목록입니다. `default`는 사용자가 따로 지정하지 않아도 켜지는 기능들입니다. 코드에서는 `#[cfg(feature = "이름")]` 속성으로 기능에 따라 항목을 포함하거나 뺍니다.

```rust,ignore
//! 도형 목록을 요약하는 보고서. 기능(feature)에 따라 출력이 달라진다.

use crate::geometry::shapes::Shape;

#[cfg(feature = "metrics")]
use std::sync::atomic::{AtomicUsize, Ordering};

#[cfg(feature = "metrics")]
static MEASURED: AtomicUsize = AtomicUsize::new(0);

/// 지금까지 측정한 도형 수. `metrics` 기능이 켜져 있을 때만 존재한다.
#[cfg(feature = "metrics")]
pub fn measured_count() -> usize {
    MEASURED.load(Ordering::Relaxed)
}

pub fn summarize(shapes: &[&dyn Shape]) -> String {
    #[cfg(feature = "metrics")]
    MEASURED.fetch_add(shapes.len(), Ordering::Relaxed);

    let total: f64 = shapes.iter().map(|s| s.rounded_area()).sum();
    let lines: Vec<String> = shapes.iter().map(|s| format!("{:<6} {:>8.2}", s.name(), s.rounded_area())).collect();
    render(&lines, total)
}

/// 연습 문제 4: `csv` 기능이 켜져 있을 때만 존재하는 함수.
#[cfg(feature = "csv")]
pub fn to_csv(shapes: &[&dyn Shape]) -> String {
    let mut out = String::from("name,area\n");
    for s in shapes {
        out.push_str(&format!("{},{:.2}\n", s.name(), s.rounded_area()));
    }
    out
}

#[cfg(not(feature = "fancy"))]
fn render(lines: &[String], total: f64) -> String {
    format!("{}\ntotal  {total:>8.2}", lines.join("\n"))
}

#[cfg(feature = "fancy")]
fn render(lines: &[String], total: f64) -> String {
    let width = lines.iter().map(|l| l.chars().count()).max().unwrap_or(0).max(15);
    let bar = "─".repeat(width + 2);
    let mut out = format!("┌{bar}┐\n");
    for l in lines {
        out.push_str(&format!("│ {l:<width$} │\n"));
    }
    out.push_str(&format!("├{bar}┤\n│ {:<width$} │\n└{bar}┘", format!("total  {total:>8.2}")));
    out
}
```

`report.rs`는 기능을 쓰는 세 가지 방식을 보여 줍니다.

- **항목 전체를 넣고 빼기.** `measured_count` 함수와 `MEASURED` 정적 변수는 `metrics` 기능이 켜져 있을 때만 존재합니다. 꺼져 있으면 컴파일러는 그 코드를 아예 보지 않습니다.
- **같은 이름의 다른 구현.** `render`는 `fancy`가 켜져 있으면 상자를 그리는 버전, 꺼져 있으면 평범한 버전이 됩니다. `#[cfg(not(...))]`로 둘이 동시에 존재하지 않게 합니다.
- **문장 하나만.** `summarize` 안의 `MEASURED.fetch_add(...)`는 `#[cfg]`를 문장에 붙여 기능이 켜졌을 때만 실행합니다.

기능은 명령행에서 켭니다.

```text
$ cargo run -q -p ch19-modules --example ex03_library --features fancy
shapes-kit 0.1.0
┌─────────────────┐
│ rect      12.00 │
│ circle     3.14 │
├─────────────────┤
│ total     15.14 │
└─────────────────┘
rect width = 3 m

$ cargo run -q -p ch19-modules --example ex03_library --features full
...
measured so far: 2
```

다른 크레이트에서 이 라이브러리를 의존성으로 쓸 때는 `Cargo.toml`에서 켭니다.

```toml
[dependencies]
ch19-modules = { version = "0.1", features = ["fancy"] }
```

**선택적 의존성.** 기능의 가장 흔한 용도는 무거운 의존성을 선택적으로 만드는 것입니다. `serde = { version = "1", optional = true }`로 선언하고 `[features] serde = ["dep:serde"]`로 기능에 연결하면, 사용자가 `serde` 기능을 켤 때만 `serde`를 내려받아 컴파일합니다. 직렬화 지원, 비동기 런타임 연동, 추가 알고리즘 등을 이런 식으로 제공하는 크레이트가 많습니다.

> **주의**: 기능은 **더하기만 해야 합니다(additive).** 하나의 빌드에서 같은 크레이트는 한 번만 컴파일되고, 여러 의존 크레이트가 요청한 기능들의 **합집합**이 켜지기 때문입니다. 어떤 크레이트는 `fancy`를 켜고 다른 크레이트는 켜지 않았다면, 둘 다 `fancy`가 켜진 버전을 쓰게 됩니다. 그러니 기능을 켰을 때 공개 API가 사라지거나 동작이 호환되지 않게 바뀌면 안 됩니다. `report.rs`의 `fancy`는 출력 모양만 바꾸고 함수 시그니처는 그대로이며, `metrics`는 함수를 **추가**할 뿐입니다. "no_std" 같은 기능을 만들고 싶다면 반대로 "std" 기능을 기본으로 켜 두고 끌 수 있게 하는 것이 관례입니다(부록 A).

기능 조합이 많아지면 조합마다 컴파일되는지 테스트해야 합니다. `code/ch19-modules/tests/features.rs`는 `cfg!(feature = "fancy")`로 기능에 따라 다른 기대값을 검사합니다. CI에서 `cargo test`, `cargo test --features fancy`, `cargo test --all-features`를 모두 실행하는 것이 좋으며, `cargo-hack` 같은 도구는 모든 기능 조합을 자동으로 검사해 줍니다.

## 19.6 워크스페이스

여러 패키지를 함께 개발한다면 **워크스페이스(workspace)** 로 묶습니다. 이 책의 예제 코드 자체가 워크스페이스입니다.

```toml
# code/Cargo.toml
[workspace]
resolver = "3"
members = [
    "ch01-getting-started",
    "ch02-variables-types",
    # ...
    "ch19-modules",
]

[workspace.package]
edition = "2024"
rust-version = "1.85"
license = "MIT OR Apache-2.0"
authors = ["goose"]
```

```toml
# code/ch19-modules/Cargo.toml
[package]
name = "ch19-modules"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
authors.workspace = true
```

워크스페이스의 멤버들은 다음을 공유합니다.

- **하나의 `Cargo.lock`.** 모든 멤버가 같은 버전의 의존성을 씁니다. 9장과 14장이 둘 다 `thiserror`를 쓰지만, 한 번만 내려받고 한 번만 컴파일합니다.
- **하나의 `target/` 디렉터리.** 빌드 결과를 공유하므로 디스크와 컴파일 시간이 절약됩니다.
- **공통 설정의 상속.** `[workspace.package]`에 적은 값을 각 멤버가 `edition.workspace = true`처럼 상속합니다. 이 책의 모든 크레이트가 같은 에디션과 최소 지원 버전을 쓰는 것이 이 설정 덕분입니다. 의존성 버전도 `[workspace.dependencies]`에 한 번 적고 멤버에서 `thiserror = { workspace = true }`로 상속할 수 있습니다.

워크스페이스 루트에서 실행하는 Cargo 명령은 기본적으로 모든 멤버에 적용되고, `-p 패키지`로 하나를 고릅니다. 이 책에서 계속 쓴 `cargo run -p ch19-modules --example ...`의 `-p`가 이것입니다.

멤버끼리는 경로 의존성으로 서로를 씁니다. 예를 들어 웹 서버 바이너리 패키지가 같은 워크스페이스의 도메인 라이브러리를 쓴다면 `domain = { path = "../domain" }`처럼 선언합니다. 큰 프로젝트는 흔히 이런 구조를 가집니다.

```text
myapp/
├── Cargo.toml          [workspace]
├── crates/
│   ├── core/           도메인 모델과 로직 (라이브러리)
│   ├── storage/        데이터베이스 연동 (라이브러리, core에 의존)
│   ├── api/            HTTP API (라이브러리, core와 storage에 의존)
│   └── cli/            관리 도구 (바이너리)
└── server/             서버 실행 파일 (바이너리, api에 의존)
```

크레이트를 나누면 경계가 컴파일러로 강제되고(`pub`이 아닌 것은 다른 크레이트가 쓸 수 없음), 변경된 크레이트와 그에 의존하는 크레이트만 다시 컴파일되어 빌드가 빨라집니다. 반대로 너무 잘게 나누면 공개 API가 늘어나고 관리할 것이 많아집니다. 처음에는 하나의 크레이트 안에서 모듈로 나누고, 경계가 안정되고 컴파일 시간이 문제가 될 때 크레이트로 분리하는 것이 일반적입니다.

> **참고**: `resolver = "3"`은 Cargo의 의존성 해석 방식 버전입니다. 2024 에디션의 기본값이며, 의존성 버전을 고를 때 각 크레이트의 `rust-version`(최소 지원 버전)을 고려합니다. 이 책의 워크스페이스가 Rust 1.85에서도 빌드되는 데 이 설정이 도움이 됩니다.

## 19.7 의존성 관리와 시맨틱 버저닝

### 시맨틱 버저닝

crates.io의 크레이트는 **시맨틱 버저닝(semantic versioning, SemVer)** 을 따릅니다. 버전 `주.부.수`(MAJOR.MINOR.PATCH)에서,

- **주 버전**은 호환되지 않는 변경(공개 API 삭제, 시그니처 변경)이 있을 때 올립니다.
- **부 버전**은 호환되는 기능 추가가 있을 때 올립니다.
- **수 버전**은 호환되는 버그 수정이 있을 때 올립니다.

Rust 생태계에는 추가 규칙이 있습니다. **`0.x` 버전에서는 부 버전이 주 버전 역할을 합니다.** `0.3`에서 `0.4`로 가는 것은 호환되지 않는 변경일 수 있고, `0.3.1`에서 `0.3.2`는 호환되어야 합니다. 많은 크레이트가 오랫동안 `0.x`에 머무는 것은 이 규칙 덕분에 `0.x` 안에서도 호환성을 표현할 수 있기 때문입니다.

### 버전 요구 사항

`Cargo.toml`의 `thiserror = "2"`는 "정확히 2"가 아니라 **"2와 호환되는 버전"** 을 뜻합니다. 이것을 캐럿(caret) 요구 사항이라고 부르며, `^2`와 같습니다.

| 요구 사항 | 허용 범위 | 설명 |
|---|---|---|
| `"2"`, `"^2"` | `>=2.0.0, <3.0.0` | 주 버전이 같으면 호환 |
| `"2.0.21"` | `>=2.0.21, <3.0.0` | 최소 버전을 지정 |
| `"0.4"` | `>=0.4.0, <0.5.0` | 0.x에서는 부 버전까지 고정 |
| `"~1.2"` | `>=1.2.0, <1.3.0` | 부 버전까지 고정 |
| `"=1.2.3"` | 정확히 1.2.3 | 드물게 씀 |
| `"*"` | 아무 버전 | crates.io에 배포할 크레이트에서는 금지 |

라이브러리는 **가능한 한 넓은 범위**를 요구해야 합니다. 그래야 그 라이브러리를 쓰는 사람이 다른 의존성과 버전을 맞추기 쉽습니다. 대신 요구 사항에 적은 **최소 버전에서도 실제로 동작해야** 합니다. 새 버전에서 추가된 기능을 쓴다면 최소 버전을 올려 적으십시오.

### Cargo.lock과 의존성 확인

1장에서 말했듯이 `Cargo.lock`은 실제로 선택된 정확한 버전을 기록합니다. 다음 명령들로 의존성을 관리합니다.

- `cargo update`: 요구 사항 범위 안에서 최신 버전으로 갱신하고 `Cargo.lock`을 고칩니다. `cargo update -p thiserror`처럼 하나만 갱신할 수도 있습니다.
- `cargo tree`: 의존성 트리를 보여 줍니다. 어떤 크레이트가 왜 들어왔는지, 같은 크레이트의 여러 버전이 섞여 있는지 확인할 때 씁니다.

```text
$ cargo tree -p ch14-todo-cli
ch14-todo-cli v0.2.0 (/home/user/practical-rust/code/ch14-todo-cli)
├── anyhow v1.0.105
└── thiserror v2.0.21
    └── thiserror-impl v2.0.21 (proc-macro)
        ├── proc-macro2 v1.0.107
        │   └── unicode-ident v1.0.27
        ├── quote v1.0.47
        │   └── proc-macro2 v1.0.107 (*)
        └── syn v3.0.10
            ├── proc-macro2 v1.0.107 (*)
            ├── quote v1.0.47 (*)
            └── unicode-ident v1.0.27
```

`thiserror` 하나를 추가했는데 크레이트 여섯 개가 함께 들어왔습니다. `thiserror-impl`은 29장에서 배울 절차적 매크로이고, `syn`, `quote`, `proc-macro2`는 절차적 매크로를 만드는 데 쓰는 사실상 표준 크레이트들입니다. 의존성 하나를 추가할 때마다 이런 **전이 의존성(transitive dependency)** 이 따라온다는 것을 기억하십시오. 컴파일 시간, 바이너리 크기, 그리고 공급망 보안에 영향을 줍니다.

> **참고**: `cargo audit`은 의존성에 알려진 보안 취약점이 있는지 RustSec 데이터베이스와 대조해 검사하고, `cargo deny`는 라이선스와 중복 버전, 허용되지 않은 출처까지 검사합니다. 배포하는 애플리케이션이라면 CI에 넣는 것이 좋습니다.

`Cargo.toml`의 `rust-version = "1.85"`는 이 크레이트를 빌드하는 데 필요한 최소 Rust 버전(MSRV, minimum supported Rust version)을 선언합니다. 그보다 오래된 컴파일러로 빌드하면 Cargo가 명확한 오류를 보여 줍니다. 이 책의 검증 스크립트는 Rust 1.85에서도 모든 예제를 빌드하고 테스트해 이 선언을 확인합니다.

## 19.8 crates.io에 배포하기

라이브러리를 다른 사람과 공유하는 표준적인 방법은 crates.io에 배포하는 것입니다. 절차는 다음과 같습니다.

**1. 메타데이터를 채웁니다.** `Cargo.toml`에 다음 필드가 필요하거나 권장됩니다.

```toml
[package]
name = "shapes-kit"              # crates.io에서 유일해야 함
version = "0.1.0"
edition = "2024"
rust-version = "1.85"
description = "Small geometry helpers"   # 필수
license = "MIT OR Apache-2.0"            # 필수 (또는 license-file)
repository = "https://github.com/you/shapes-kit"
documentation = "https://docs.rs/shapes-kit"
readme = "README.md"
keywords = ["geometry", "shapes"]        # 최대 5개
categories = ["mathematics"]
```

Rust 생태계의 관례는 `MIT OR Apache-2.0` 이중 라이선스입니다. Rust 컴파일러와 표준 라이브러리도 같은 라이선스를 씁니다.

**2. 문서를 씁니다.** crates.io에 배포한 크레이트의 문서는 docs.rs가 자동으로 빌드해 게시합니다. 20장에서 문서 주석을 쓰는 법을 다룹니다.

**3. 패키지를 확인합니다.** `cargo package --list`는 배포될 파일 목록을, `cargo publish --dry-run`은 실제로 배포하지 않고 패키지를 만들어 빌드까지 확인합니다. 의도하지 않은 큰 파일이나 비밀 정보가 포함되지 않았는지 확인하십시오. `Cargo.toml`의 `include`나 `exclude`로 조절할 수 있습니다.

**4. 배포합니다.** crates.io 계정에서 API 토큰을 발급받아 `cargo login`으로 등록한 뒤 `cargo publish`를 실행합니다.

배포에 관해 기억할 점이 있습니다.

- **배포는 영구적입니다.** 한번 배포한 버전은 삭제할 수 없습니다. 그 버전에 의존하는 다른 크레이트가 계속 빌드되어야 하기 때문입니다. 심각한 문제가 있는 버전은 `cargo yank --version 0.1.0`으로 **회수(yank)** 할 수 있는데, 회수된 버전은 새 프로젝트가 선택하지 않지만, 이미 `Cargo.lock`에 그 버전을 기록한 프로젝트는 계속 쓸 수 있습니다.
- **비밀 정보를 확인하십시오.** 실수로 배포한 API 키는 되돌릴 수 없습니다. 즉시 키를 폐기하십시오.
- **`publish = false`.** 이 책의 예제 크레이트들처럼 배포할 의도가 없는 패키지에는 `publish = false`를 적어 실수로 배포하는 것을 막습니다.
- **SemVer를 지키십시오.** 부 버전이나 수 버전에서 공개 API를 깨뜨리면 그 크레이트를 쓰는 모든 프로젝트가 `cargo update`만으로 깨집니다. `cargo-semver-checks`는 두 버전의 공개 API를 비교해 호환성을 깨뜨리는 변경을 찾아 줍니다.

## 19.9 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch19-modules/src/mistakes.rs`의 문서 테스트로 검증됩니다. 실수 1~5는 `ch19_modules` 라이브러리를 **바깥에서** 쓰는 코드입니다.

### 실수 1: pub(crate) 항목을 크레이트 밖에서 사용 (E0603)

```rust,ignore
fn main() {
    let x = ch19_modules::geometry::round2(1.234);
}
```

```text
error[E0603]: function `round2` is private
 --> src/main.rs:2:37
  |
2 |     let x = ch19_modules::geometry::round2(1.234);
  |                                     ^^^^^^ private function
  |
note: the function `round2` is defined here
 --> ch19-modules/src/geometry.rs:9:1
  |
9 | pub(crate) fn round2(x: f64) -> f64 {
  | ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
```

`pub(crate)`는 크레이트 밖에서 보면 비공개와 같으므로 메시지가 "private function"이라고 말합니다. 크레이트 안에서는 자유롭게 쓰되 공개 API로는 약속하지 않으려는 도우미 함수에 `pub(crate)`가 적합합니다. 공개해야 한다면 `pub`으로 바꾸되, 그것이 앞으로 지켜야 할 약속이 된다는 점(19.7절의 SemVer)을 기억하십시오.

### 실수 2: 비공개 필드로 구조체 생성 (E0451)

```rust,ignore
use ch19_modules::geometry::units::Meters;

fn main() {
    let r = ch19_modules::Rect { width: Meters(1.0), height: Meters(1.0) };
}
```

```text
error[E0451]: fields `width` and `height` of struct `Rect` are private
 --> src/main.rs:4:34
  |
4 |     let r = ch19_modules::Rect { width: Meters(1.0), height: Meters(1.0) };
  |                                  ^^^^^ private field ^^^^^^ private field
```

7장 실수 5(비공개 필드 읽기, E0616)의 생성 버전입니다. 비공개 필드가 있는 구조체는 바깥에서 리터럴로 만들 수 없으므로, 공개된 생성자 `Rect::new`를 써야 합니다. 이것이 불변 조건을 지키는 장치입니다.

### 실수 3: pub(super) 메서드를 밖에서 호출 (E0624)

```rust,ignore
fn main() {
    let mut r = ch19_modules::Rect::new(1.0, 1.0).unwrap();
    r.scale_unchecked(2.0);
}
```

```text
error[E0624]: method `scale_unchecked` is private
  --> src/main.rs:3:7
   |
 3 |     r.scale_unchecked(2.0);
   |       ^^^^^^^^^^^^^^^ private method
   |
  ::: ch19-modules/src/geometry/shapes.rs:39:5
   |
39 |     pub(super) fn scale_unchecked(&mut self, k: f64) {
   |     ------------------------------------------------ private method defined here
```

`:::` 표시는 오류의 원인이 다른 파일에 있음을 보여 줍니다. 공개된 대안인 `geometry::scaled`를 쓰면 됩니다. 19.2절에서 설명한 "저수준은 좁게, 고수준은 넓게"의 결과입니다.

### 실수 4: 없는 경로를 use (E0432)

```rust,ignore
use ch19_modules::shapes::Circle;
```

```text
error[E0432]: unresolved import `ch19_modules::shapes`
 --> src/main.rs:1:19
  |
1 | use ch19_modules::shapes::Circle;
  |                   ^^^^^^ could not find `shapes` in `ch19_modules`
```

`shapes`는 `geometry` 아래에 있으므로 올바른 경로는 `ch19_modules::geometry::shapes::Circle`이고, 재수출 덕분에 `ch19_modules::Circle`도 됩니다. 라이브러리의 문서(docs.rs 또는 `cargo doc --open`)를 보면 재수출된 경로가 표시되므로 가장 짧은 공개 경로를 찾을 수 있습니다.

### 실수 5: 기능이 꺼져 있어 항목이 없음 (E0425)

```rust,ignore
use ch19_modules::report::*;

fn main() {
    let n = measured_count();
}
```

```text
error[E0425]: cannot find function `measured_count` in this scope
 --> src/main.rs:4:13
  |
4 |     let n = measured_count();
  |             ^^^^^^^^^^^^^^ not found in this scope
```

`metrics` 기능을 켜지 않은 빌드에서는 `measured_count`가 존재하지 않습니다. 메시지는 단지 "찾을 수 없다"고만 하므로, 이름을 틀렸는지 기능이 꺼졌는지 구분하기 어렵습니다. 라이브러리의 문서에서 그 항목이 어떤 기능을 필요로 하는지 확인하고 `features = ["metrics"]`로 켜십시오. 라이브러리 작성자라면 문서에 기능 요구 사항을 표시해 두는 것이 좋습니다(docs.rs는 `#[doc(cfg(...))]`로 이를 자동 표시하는 방법을 제공합니다).

### 실수 6: 크레이트 안에서만 공개된 항목을 공개로 재수출 (E0364)

```rust,compile_fail
mod inner {
    pub(crate) fn helper() {}
}
pub use inner::helper;
# fn main() {}
```

```text
error[E0364]: `helper` is only public within the crate, and cannot be re-exported outside
 --> src/lib.rs:4:9
  |
4 | pub use inner::helper;
  |         ^^^^^^^^^^^^^
  |
note: consider marking `helper` as `pub` in the imported module
```

재수출로 가시성을 **넓힐 수는 없습니다.** `pub use`는 원래 항목이 허락하는 범위 안에서만 다시 내보낼 수 있습니다. 공개할 의도라면 원래 항목을 `pub`으로 바꾸십시오. (원래 항목이 완전히 비공개라면 `E0603` "private function" 오류가 납니다.)

### 실수 7: 모듈 파일이 없음 (E0583)

```rust,compile_fail
mod network;
# fn main() {}
```

```text
error[E0583]: file not found for module `network`
 --> src/main.rs:1:1
  |
1 | mod network;
  | ^^^^^^^^^^^^
  |
  = help: to create the module `network`, create file "network.rs" or "network/mod.rs"
  = note: if there is a `mod network` elsewhere in the crate already, import it with `use crate::...` instead
```

두 가지 원인이 있습니다. 파일을 정말 만들지 않았거나, 파일 위치가 모듈 트리와 맞지 않는 경우입니다(예: `src/a.rs` 안에서 `mod b;`를 선언했는데 `src/b.rs`에 파일을 둠, 올바른 위치는 `src/a/b.rs`). 두 번째 `note`는 다른 언어에서 온 사람이 흔히 하는 실수를 짚습니다. 다른 파일의 모듈을 **쓰려고** `mod`를 선언하는 것입니다. `mod`는 모듈 트리에 추가하는 선언이고, 이미 트리에 있는 모듈을 쓰려면 `use`를 씁니다.

## 19.10 설계 관점: 가시성은 약속이다

`pub`을 붙이는 것은 **약속을 하는 것**입니다. 공개된 항목은 다른 코드가 의존할 수 있고, 배포된 라이브러리라면 SemVer에 따라 다음 주 버전까지 바꿀 수 없습니다. 그래서 가시성은 다음 원칙으로 정합니다.

**필요한 만큼만 열어라.** 기본은 비공개이고, 같은 크레이트의 다른 모듈이 써야 하면 `pub(crate)`, 외부 사용자가 써야 할 때만 `pub`입니다. 나중에 여는 것은 호환되는 변경이지만, 닫는 것은 호환되지 않는 변경입니다.

**공개 API는 작고 평평하게.** 사용자가 알아야 할 타입과 함수는 대개 몇 개뿐입니다. 그것들을 크레이트 루트나 프렐루드에 재수출하고, 내부 구조는 숨기십시오. 사용자는 `ch19_modules::Rect`만 알면 되고, `geometry::shapes`라는 파일 구조를 알 필요가 없습니다.

**필드보다 메서드를.** 공개 필드는 그 타입의 표현을 영원히 고정합니다. 7장의 원칙대로 불변 조건이 있는 타입은 필드를 숨기고 메서드를 공개하십시오. 반대로 불변 조건이 없는 단순한 데이터(좌표, 설정 묶음)는 필드를 공개하는 편이 단순합니다. 다만 나중에 필드를 추가할 가능성이 있다면 `#[non_exhaustive]`(8장)를 붙여, 사용자가 구조체 리터럴로 만들거나 모든 필드를 구조 분해하지 못하게 해 두면 필드 추가가 호환되는 변경이 됩니다.

**모듈 구조는 의존 방향을 드러내야 한다.** 좋은 모듈 구조에서는 의존성이 한 방향으로 흐릅니다. 14장에서 `app`은 `task`, `command`, `storage`를 쓰지만, `task`는 아무것도 쓰지 않았습니다. 하위 모듈이 상위 모듈의 세부 사항에 의존하기 시작하면 경계를 다시 생각해 볼 때입니다.

## 요약

- 패키지는 `Cargo.toml`과 그것이 빌드하는 크레이트들이고, 크레이트는 컴파일 단위이며, 모듈은 크레이트 안의 이름 공간이다. 한 패키지는 라이브러리를 하나까지, 바이너리를 여러 개 가질 수 있다.
- 항목은 기본적으로 비공개이며, 정의된 모듈과 그 하위에서만 보인다. `pub(super)`, `pub(in path)`, `pub(crate)`, `pub`으로 가시성을 단계적으로 연다. 구조체 필드는 따로 공개하고, 공개 열거형의 변형은 모두 공개다.
- `mod 이름;`은 `src/이름.rs`(또는 하위 모듈이면 `src/부모/이름.rs`)에서 모듈을 읽는다. `mod`는 트리에 추가하는 선언이고, 쓰려면 `use`를 쓴다.
- 경로는 `crate::`나 크레이트 이름으로 시작하는 절대 경로, `self::`나 `super::`로 시작하는 상대 경로가 있다. 함수는 부모 모듈까지, 타입은 이름까지 `use`하는 것이 관례다.
- `pub use`로 재수출해 파일 구조와 공개 API를 분리한다. 프렐루드 모듈은 자주 쓰는 항목을 모아 재수출한다.
- 바이너리, 예제, 통합 테스트는 라이브러리를 외부 크레이트처럼 쓴다. 바이너리를 라이브러리의 첫 사용자로 만든다.
- Cargo 기능은 `#[cfg(feature = "...")]`로 코드를, `dep:`로 선택적 의존성을 켜고 끈다. 기능은 더하기만 해야 한다.
- 워크스페이스는 `Cargo.lock`, `target/`, 공통 설정을 공유한다.
- SemVer와 캐럿 요구 사항을 따른다. 0.x에서는 부 버전이 주 버전 역할을 한다. `cargo update`, `cargo tree`로 의존성을 관리한다.
- crates.io 배포는 영구적이다. 메타데이터를 채우고, `--dry-run`으로 확인한 뒤 배포하며, 문제가 있으면 `yank`한다.

## 퀴즈

**문제 1.** 다음 모듈 구조에서 `main`이 호출할 수 있는 함수는 무엇일까요?

```rust,ignore
mod a {
    pub fn f1() {}
    fn f2() {}
    pub mod b {
        pub fn f3() {}
        pub(super) fn f4() {}
    }
    mod c {
        pub fn f5() {}
    }
}
fn main() { /* ? */ }
```

<details>
<summary>정답 보기</summary>

**`a::f1()`과 `a::b::f3()`** 입니다. `f2`는 비공개이고, `f4`는 `pub(super)`이므로 `a`와 그 하위에서만 보이며, `f5`는 공개 함수지만 비공개 모듈 `c` 안에 있어 `main`에서 도달할 수 없습니다. 반면 `a` 안의 코드는 `f2`, `b::f4`, `c::f5`를 모두 호출할 수 있습니다.

</details>

**문제 2.** `src/lib.rs`에 `mod net;`이 있고, `src/net.rs`에 `mod http;`가 있습니다. `http` 모듈의 파일은 어디에 있어야 할까요?

<details>
<summary>정답 보기</summary>

**`src/net/http.rs`** 입니다(예전 방식으로는 `src/net/http/mod.rs`도 가능합니다). 하위 모듈의 파일은 부모 모듈의 이름을 딴 디렉터리 안에 둡니다.

</details>

**문제 3.** 다음 중 버전 요구 사항 `"0.7"`을 만족하는 버전은 무엇일까요? (모두 고르십시오.)

1. `0.7.0`
2. `0.7.15`
3. `0.8.0`
4. `1.0.0`

<details>
<summary>정답 보기</summary>

**1번과 2번**입니다. 0.x에서는 부 버전이 주 버전처럼 취급되므로 `"0.7"`은 `>=0.7.0, <0.8.0`입니다.

</details>

**문제 4.** 라이브러리 A가 `serde` 기능을 끈 채로 크레이트 X를 쓰고, 라이브러리 B가 `serde` 기능을 켠 채로 같은 X를 씁니다. A와 B를 모두 쓰는 애플리케이션을 빌드하면 X는 어떻게 컴파일될까요?

<details>
<summary>정답 보기</summary>

**`serde` 기능이 켜진 상태로 한 번** 컴파일되고, A와 B 모두 그 버전을 씁니다. 기능은 의존 그래프 전체에서 합집합으로 켜지기 때문입니다. 그래서 기능은 켰을 때 무언가를 **추가**할 뿐 기존 동작을 깨뜨리면 안 됩니다.

</details>

**문제 5.** `pub use`의 장점으로 옳지 **않은** 것은 무엇일까요?

1. 내부 모듈 구조를 바꿔도 공개 경로를 유지할 수 있다.
2. 사용자가 짧은 경로로 항목을 쓸 수 있다.
3. `pub(crate)` 항목을 크레이트 밖으로 공개할 수 있다.
4. 여러 모듈의 항목을 프렐루드 하나로 모을 수 있다.

<details>
<summary>정답 보기</summary>

**3번**입니다. 재수출로 원래의 가시성을 넓힐 수는 없습니다(실수 6, E0364).

</details>

**문제 6.** 이미 crates.io에 배포한 `1.2.0` 버전에서 공개 함수를 삭제해야 합니다. 새 버전 번호로 적절한 것은 무엇일까요?

<details>
<summary>정답 보기</summary>

**`2.0.0`** 입니다. 공개 API의 삭제는 호환되지 않는 변경이므로 주 버전을 올려야 합니다. `1.3.0`이나 `1.2.1`로 배포하면, `"1.2"` 요구 사항을 가진 모든 프로젝트가 `cargo update` 후 컴파일되지 않게 됩니다. 삭제할 예정이라면 먼저 부 버전에서 `#[deprecated]` 속성으로 경고를 띄워 사용자에게 시간을 주는 것이 좋습니다.

</details>

## 연습 문제

연습 문제 1~3의 정답 코드와 테스트는 `code/ch19-modules/src/solutions.rs`에 있으며, 하나의 작은 도서관 관리 라이브러리를 함께 설계합니다. 연습 문제 4의 정답은 `code/ch19-modules` 크레이트 자체에 반영되어 있습니다(`Cargo.toml`, `src/report.rs`, `tests/features.rs`).

### 연습 문제 1: 모듈로 나누기

다음 기능을 가진 도서관 라이브러리를 `library` 모듈 아래 하위 모듈로 나눠 설계하십시오.

- 도서(`Book`): ISBN과 제목. ISBN-13 체크섬이 맞을 때만 만들 수 있다.
- 대출 창구(`Desk`): 도서를 회원에게 빌려주고, 대출 중인 수를 센다.
- 통계: 회원별 대출 수.
- ISBN 검증 로직.

각 기능을 어느 모듈에 둘지, 모듈 사이의 의존 방향이 어떻게 되는지 먼저 그려 보십시오.

<details>
<summary>정답 보기</summary>

정답 파일의 구조는 다음과 같습니다.

```text
library
├── catalog      Book (pub)            → validation을 사용
├── loans        Desk (pub)            → catalog::Book을 사용
├── validation   is_valid_isbn13       (비공개 모듈, pub(super) 함수)
├── stats        loans_per_member (pub) → loans::Desk를 사용
└── pub use catalog::Book, loans::Desk
```

의존 방향은 `stats → loans → catalog → validation`으로 한 방향입니다. 하위 계층(검증, 도서)은 상위 계층(대출, 통계)을 모릅니다. 새 기능(예: 예약)을 추가하더라도 기존 모듈을 거의 건드리지 않고 `loans`나 `catalog`를 쓰는 새 모듈로 만들 수 있습니다.

`Book`의 `isbn` 필드는 비공개이고, `Book::new`가 검증을 통과할 때만 `Some`을 돌려줍니다. 7장의 "검증하지 말고 파싱하라"를 모듈 경계로 강제한 것입니다.

</details>

### 연습 문제 2: 가시성 고르기

연습 문제 1의 설계에서 다음 항목들의 가시성을 정하고 이유를 설명하십시오.

1. ISBN 검증 함수
2. `validation` 모듈 자체
3. 통계 모듈이 회원 목록을 얻기 위해 `Desk`에 추가한 `members()` 메서드

<details>
<summary>정답 보기</summary>

1. **`pub(super)`**. 검증 함수는 `library` 안의 `catalog`만 쓰면 됩니다. 외부 사용자는 검증을 직접 호출할 필요 없이 `Book::new`를 쓰면 됩니다.
2. **비공개**(가시성 표기 없음). 모듈 전체가 `library`의 내부 구현입니다. 나중에 검증 방식을 바꾸거나 외부 크레이트로 대체해도 사용자에게 영향이 없습니다.
3. **`pub(crate)`**. 통계 모듈은 같은 크레이트 안에 있으므로 이 메서드가 필요하지만, 외부 사용자에게까지 "대출한 회원 목록을 이터레이터로 준다"는 약속을 할 필요는 없습니다. 반환 타입도 `impl Iterator`로 내부 저장 방식(`Vec<(Book, String)>`)을 숨겼습니다.

세 경우 모두 "필요한 만큼만 연다"는 19.10절의 원칙을 따랐습니다.

</details>

### 연습 문제 3: 평평한 공개 API

사용자가 `use solutions::library::{Book, Desk};`처럼 짧은 경로로 핵심 타입을 쓸 수 있게 하십시오. 내부 모듈 구조는 그대로 둡니다.

<details>
<summary>정답 보기</summary>

`library` 모듈 끝에 다음 재수출을 추가합니다.

```rust,ignore
pub use catalog::Book;
pub use loans::Desk;
```

정답 파일의 테스트는 `use super::library::{Book, Desk, stats};`로 이 짧은 경로를 씁니다. 이제 `catalog`나 `loans`의 이름을 바꾸거나 파일을 나눠도, 재수출만 유지하면 사용자 코드는 바뀌지 않습니다.

</details>

### 연습 문제 4 (도전): 기능 추가하기

`code/ch19-modules`에 `csv`라는 기능을 추가하십시오. 기능이 켜지면 `report` 모듈에 도형 목록을 `name,area` 형식의 CSV 문자열로 만드는 `to_csv(shapes: &[&dyn Shape]) -> String` 함수가 생겨야 합니다. 기능이 꺼진 빌드와 켜진 빌드 모두 테스트가 통과하도록 통합 테스트를 작성하고, `full` 기능에도 포함시키십시오. 이 기능이 "더하기만 하는" 규칙을 지키는지 설명하십시오.

<details>
<summary>정답 보기</summary>

`Cargo.toml`을 다음과 같이 고칩니다.

```toml
[features]
default = []
fancy = []
metrics = []
csv = []
full = ["fancy", "metrics", "csv"]
```

`src/report.rs`에 함수를 추가합니다.

```rust,ignore
#[cfg(feature = "csv")]
pub fn to_csv(shapes: &[&dyn Shape]) -> String {
    let mut out = String::from("name,area\n");
    for s in shapes {
        out.push_str(&format!("{},{:.2}\n", s.name(), s.rounded_area()));
    }
    out
}
```

`tests/features.rs`에 기능이 켜졌을 때만 컴파일되는 테스트를 추가합니다.

```rust,ignore
#[cfg(feature = "csv")]
#[test]
fn csv_export() {
    let r = Rect::new(2.0, 3.0).unwrap();
    assert_eq!(ch19_modules::report::to_csv(&[&r]), "name,area\nrect,6.00\n");
}
```

이 기능은 함수를 **추가**할 뿐 기존 함수의 시그니처나 동작을 바꾸지 않으므로 더하기 규칙을 지킵니다. 어떤 의존 크레이트가 `csv`를 켜고 다른 크레이트가 켜지 않아도, 둘 다 `to_csv`가 추가된 버전을 문제없이 씁니다. 반대로 `csv` 기능이 켜지면 `summarize`의 출력 형식을 CSV로 **바꾸도록** 만들었다면, `csv`를 켜지 않은 크레이트가 기대하던 출력이 다른 크레이트 때문에 바뀌는 문제가 생깁니다.

실제로 CSV를 다룬다면 따옴표와 쉼표가 포함된 필드를 처리해야 하므로 `csv` 크레이트를 선택적 의존성(`dep:csv`)으로 추가하는 것이 좋습니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 7장 "Managing Growing Projects with Packages, Crates, and Modules", 14장 "More about Cargo and Crates.io"
- 『The Cargo Book』의 "Features", "Workspaces", "Specifying Dependencies", "Publishing on crates.io"
- 『Rust API Guidelines』: 공개 API 설계의 체크리스트. 특히 "Future proofing" 장은 SemVer를 지키며 API를 진화시키는 방법을 다룹니다.
- 『The Cargo Book』의 "SemVer Compatibility" 장: 어떤 변경이 호환되고 어떤 변경이 호환되지 않는지 사례별로 정리한 표

다음 장에서는 테스트와 문서화를 다룹니다. 지금까지 `#[cfg(test)] mod tests`와 문서 테스트를 써 왔는데, 그 구조와 도구를 체계적으로 배웁니다.
