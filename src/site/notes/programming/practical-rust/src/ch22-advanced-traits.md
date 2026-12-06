---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch22-advanced-traits/","dg-note-properties":{}}
---


# 22장 고급 트레이트와 타입 시스템

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 연관 타입과 제네릭 매개변수 중 무엇을 쓸지 판단하고, 연관 상수와 완전 한정 문법을 쓸 수 있다.
> - GAT(제네릭 연관 타입)로 표준 `Iterator`가 표현할 수 없는 "빌려주는 이터레이터" 같은 추상화를 만들 수 있다.
> - 상위 랭크 트레이트 바운드(`for<'a>`)가 필요한 상황을 알아보고 쓸 수 있다.
> - 트레이트 객체로도 쓸 수 있는 트레이트를 설계하고, `clone_box`, `dyn Any` 같은 기법을 쓸 수 있다.
> - 타입 상태 패턴으로 잘못된 순서의 호출을 컴파일 오류로 만들 수 있다.
> - `PhantomData`로 단위, ID, 상태를 타입에 새기고, `derive`가 만드는 바운드의 함정을 피할 수 있다.
> - 블랭킷 구현과 일관성 규칙의 관계를 이해하고, 봉인된 트레이트로 공개 트레이트의 구현을 제한할 수 있다.

12장에서 트레이트의 기본을, 11장에서 제네릭을, 13장에서 라이프타임을 배웠습니다. 이 장은 그 셋이 만나는 지점을 다룹니다. 여기서 다루는 기법들은 매일 쓰는 것은 아니지만, 라이브러리를 설계하거나 다른 사람의 라이브러리를 읽을 때 반드시 마주칩니다. 표준 라이브러리, `serde`, `tokio`, `axum` 같은 크레이트의 시그니처가 낯설게 느껴졌다면, 그 낯섦의 대부분이 이 장의 내용입니다.

이 장을 관통하는 주제는 2부에서 시작한 생각의 연장입니다. **타입으로 더 많은 것을 표현하면, 더 많은 실수가 컴파일 오류가 된다.** 7장의 뉴타입, 8장의 열거형 상태, 11장의 const 제네릭에 이어, 이 장에서는 상태 전이의 순서, 측정 단위, 그리고 "이 참조는 어떤 라이프타임에 대해서도 동작한다"는 약속까지 타입에 새깁니다.

## 22.1 연관 타입과 제네릭 매개변수

12장에서 `Add<Rhs = Self>`의 `Rhs`는 제네릭 매개변수이고 `Output`은 연관 타입이며, 둘의 차이는 22장에서 다룬다고 했습니다.

**예제 22-1** 연관 타입과 제네릭 매개변수, 연관 상수 (`code/ch22-advanced-traits/examples/ex01_assoc_vs_generic.rs`)

```rust
//! 예제 22-1: 연관 타입과 제네릭 매개변수, 연관 상수.
//! 실행: cargo run -p ch22-advanced-traits --example ex01_assoc_vs_generic

use std::collections::HashMap;

/// Associated type: each implementor picks exactly one `Item`.
trait Store {
    type Item;
    const NAME: &'static str; // associated constant
    fn put(&mut self, item: Self::Item) -> usize;
    fn get(&self, id: usize) -> Option<&Self::Item>;
}

/// Generic parameter: one type may implement the trait many times.
trait Encode<Format> {
    fn encode(&self) -> String;
}

struct Json;
struct Csv;

#[derive(Debug)]
struct User {
    name: String,
    age: u32,
}

impl Encode<Json> for User {
    fn encode(&self) -> String {
        format!(r#"{{"name":"{}","age":{}}}"#, self.name, self.age)
    }
}

impl Encode<Csv> for User {
    fn encode(&self) -> String {
        format!("{},{}", self.name, self.age)
    }
}

#[derive(Default)]
struct UserStore {
    users: HashMap<usize, User>,
}

impl Store for UserStore {
    type Item = User;
    const NAME: &'static str = "users";
    fn put(&mut self, item: User) -> usize {
        let id = self.users.len() + 1;
        self.users.insert(id, item);
        id
    }
    fn get(&self, id: usize) -> Option<&User> {
        self.users.get(&id)
    }
}

// With an associated type, callers name only the store; the item type follows from it.
fn describe<S: Store>(store: &S, id: usize) -> String
where
    S::Item: std::fmt::Debug,
{
    format!("{}[{id}] = {:?}", S::NAME, store.get(id))
}

// With a generic parameter, callers must choose which implementation they mean.
fn export<F>(u: &User) -> String
where
    User: Encode<F>,
{
    <User as Encode<F>>::encode(u)
}

fn main() {
    let mut store = UserStore::default();
    let id = store.put(User { name: String::from("ferris"), age: 8 });
    println!("{}", describe(&store, id));

    let u = store.get(id).unwrap();
    println!("json: {}", export::<Json>(u));
    println!("csv:  {}", export::<Csv>(u));
    // Fully qualified syntax picks one implementation explicitly:
    println!("again: {}", <User as Encode<Csv>>::encode(u));
}
```

```text
users[1] = Some(User { name: "ferris", age: 8 })
json: {"name":"ferris","age":8}
csv:  ferris,8
again: ferris,8
```

두 방식의 차이는 **한 타입이 그 트레이트를 몇 번 구현할 수 있는가**입니다.

| | 연관 타입 `type Item;` | 제네릭 매개변수 `trait Encode<F>` |
|---|---|---|
| 한 타입의 구현 수 | 하나 | 타입 인수마다 하나씩, 여러 개 |
| 누가 정하나 | 구현하는 쪽 | 사용하는 쪽이 고름 |
| 사용할 때 | 추론됨. `S::Item`으로 참조 | 명시해야 할 때가 많음 |
| 예 | `Iterator::Item`, `Deref::Target`, `Add::Output` | `From<T>`, `AsRef<T>`, `PartialEq<Rhs>` |

`UserStore`가 저장하는 것은 `User` 하나뿐이므로 `Store`의 `Item`은 연관 타입이 자연스럽습니다. 연관 타입 덕분에 `describe<S: Store>`는 저장소의 타입만 받고, 항목의 타입은 `S::Item`으로 따라옵니다. 제네릭 매개변수였다면 `describe<S: Store<I>, I>`처럼 항목 타입까지 함께 다녀야 합니다.

반대로 `User`는 JSON으로도 CSV로도 인코딩될 수 있으므로 `Encode<Format>`은 제네릭 매개변수여야 합니다. 그 대가로 사용하는 쪽이 어느 구현을 원하는지 알려 줘야 합니다. `export::<Json>(u)`의 터보피시나, **완전 한정 문법(fully qualified syntax)** `<User as Encode<Csv>>::encode(u)`가 그 방법입니다. 완전 한정 문법은 같은 이름의 메서드가 여러 트레이트에 있을 때 어느 것을 부를지 정하는 데도 씁니다.

선택 기준은 간단합니다. **"이 타입에 대해 이 관계가 하나뿐인가?"** 그렇다면 연관 타입, 여럿일 수 있다면 제네릭 매개변수입니다.

`const NAME: &'static str;`은 **연관 상수**입니다. 구현마다 값을 정하며, `S::NAME`처럼 타입을 통해 접근합니다. 7장의 `Point::ORIGIN`이나 `i32::MAX`와 같지만 트레이트로 추상화되어 있어, 제네릭 코드에서 "이 타입의 이름", "이 단위의 기호"처럼 타입마다 다른 상수를 쓸 수 있습니다(예제 22-7, 연습 문제 3).

## 22.2 GAT: 제네릭 연관 타입

`Iterator`의 `next(&mut self) -> Option<Self::Item>`에서 `Item`은 이터레이터를 빌린 `&mut self`와 아무 관계가 없습니다. 그래서 `next`가 돌려준 값들을 **동시에** 쥐고 있을 수 있습니다. `v.iter_mut()`이 내준 가변 참조들을 모두 `collect`해 벡터에 담을 수 있는 이유입니다. 이것은 장점이지만, 동시에 제약이기도 합니다. 이터레이터가 **자기 자신의 내부를 빌려주는** 것은 표현할 수 없습니다.

예를 들어 슬라이스 위를 한 칸씩 움직이며 **겹치는** 가변 창 `[0,1]`, `[1,2]`, `[2,3]`을 내주는 이터레이터를 생각해 봅시다. 두 창을 동시에 쥐면 원소 1을 가리키는 가변 참조가 둘이 되므로, 5장의 규칙상 이전 창을 놓은 뒤에야 다음 창을 받을 수 있어야 합니다. 즉 `Item`의 라이프타임이 `next`를 호출할 때의 `&mut self`에 묶여야 합니다.

**GAT(generic associated type)** 는 연관 타입이 라이프타임이나 타입 매개변수를 가질 수 있게 합니다(Rust 1.65).

**예제 22-2** GAT: 빌려주는 이터레이터 (`code/ch22-advanced-traits/examples/ex02_gat.rs`)

```rust
//! 예제 22-2: GAT - 빌려주는 이터레이터.
//! 실행: cargo run -p ch22-advanced-traits --example ex02_gat

/// A "lending" iterator: each item borrows from the iterator itself,
/// so an item must be dropped before the next one is requested.
/// The standard Iterator cannot express this: its `Item` has no lifetime parameter.
trait LendingIterator {
    type Item<'a>
    where
        Self: 'a;

    fn next(&mut self) -> Option<Self::Item<'_>>;
}

/// Overlapping mutable windows over a slice: [0,1], [1,2], [2,3], ...
struct WindowsMut<'s, T> {
    slice: &'s mut [T],
    start: usize,
    size: usize,
}

impl<'s, T> LendingIterator for WindowsMut<'s, T> {
    type Item<'a>
        = &'a mut [T]
    where
        Self: 'a;

    fn next(&mut self) -> Option<&mut [T]> {
        let window = self.slice.get_mut(self.start..self.start + self.size)?;
        self.start += 1;
        Some(window)
    }
}

fn windows_mut<T>(slice: &mut [T], size: usize) -> WindowsMut<'_, T> {
    WindowsMut { slice, start: 0, size }
}

fn main() {
    // A running "smoothing" pass that writes into overlapping windows in place.
    let mut data = [1, 2, 3, 4, 5];
    let mut it = windows_mut(&mut data, 2);
    while let Some(w) = it.next() {
        w[1] += w[0]; // each window sees the update made by the previous one
    }
    println!("prefix sums in place: {data:?}");

    // std's `chunks_mut` hands out non-overlapping windows, which a normal Iterator can do;
    // overlapping mutable windows need the lending form.
    let mut grid = [0u8; 6];
    for (i, chunk) in grid.chunks_mut(2).enumerate() {
        chunk.fill(i as u8);
    }
    println!("chunks_mut: {grid:?}");
}
```

```text
prefix sums in place: [1, 3, 6, 10, 15]
chunks_mut: [0, 0, 1, 1, 2, 2]
```

`type Item<'a> where Self: 'a;`는 "`Item`은 라이프타임 `'a`를 받는 타입 생성자"라는 뜻이고, `next(&mut self) -> Option<Self::Item<'_>>`는 "돌려주는 항목은 이번 `&mut self` 차용의 라이프타임을 가진다"는 뜻입니다. 그 결과 `while let Some(w) = it.next()`의 `w`는 다음 반복에서 `next`를 부르기 전에 반드시 끝나야 하고, 차용 검사기가 이것을 강제합니다. 겹치는 창 사이에 가변 참조가 두 개 생기는 일은 컴파일 시간에 불가능합니다.

`where Self: 'a` 바운드는 필수입니다(22.8절 실수 5). `Item<'a>`가 `Self` 안의 데이터를 빌린다면, `Self`는 `'a`보다 오래 살아야 하기 때문입니다.

GAT의 다른 쓰임새는 연습 문제 4에서 봅니다. "컬렉션마다 다른 이터레이터 타입을, 컬렉션을 빌린 라이프타임과 함께" 추상화하는 것입니다. 표준 라이브러리에는 아직 빌려주는 이터레이터 트레이트가 없어서, 이런 추상화가 필요하면 직접 정의하거나 `lending-iterator` 같은 크레이트를 씁니다. 다만 빌려주는 이터레이터는 `for` 반복문과 `map`, `collect` 같은 어댑터를 쓸 수 없어 불편하므로, 표준 `Iterator`로 표현할 수 있는 경우에는 그것을 쓰십시오. 겹치지 않는 창이라면 예제처럼 `chunks_mut`으로 충분합니다.

## 22.3 상위 랭크 트레이트 바운드

13장에서 라이프타임 매개변수는 **호출하는 쪽이** 정한다고 했습니다. `fn longest<'a>(x: &'a str, y: &'a str)`를 부를 때 `'a`는 인수들의 라이프타임에서 정해집니다. 그런데 클로저를 받는 함수에서는 이것이 문제가 될 때가 있습니다.

**예제 22-3** 상위 랭크 트레이트 바운드 (`code/ch22-advanced-traits/examples/ex03_hrtb.rs`)

```rust
//! 예제 22-3: 상위 랭크 트레이트 바운드(HRTB).
//! 실행: cargo run -p ch22-advanced-traits --example ex03_hrtb

/// The callback is applied to strings created *inside* this function,
/// so it must work for every lifetime, not one chosen by the caller.
fn on_each_trimmed_line<F>(text: &str, f: F) -> Vec<String>
where
    F: for<'a> Fn(&'a str) -> &'a str,
{
    text.lines()
        .map(|line| {
            let owned = line.trim().to_lowercase(); // a local String
            f(&owned).to_string() // borrow of a local: only `for<'a>` allows this
        })
        .collect()
}

/// `Fn(&str) -> &str` written without `for<'a>` means exactly the same thing:
/// elision in Fn sugar expands to a higher-ranked bound.
fn first_word_of_each<F: Fn(&str) -> &str>(items: &[&str], f: F) -> Vec<String> {
    items.iter().map(|s| f(s).to_string()).collect()
}

fn first_word(s: &str) -> &str {
    s.split_whitespace().next().unwrap_or("")
}

/// HRTB on a trait other than Fn: "T can be compared with a &str of any lifetime".
fn contains_any<T>(haystack: &[T], needles: &[&str]) -> bool
where
    T: for<'a> PartialEq<&'a str>,
{
    haystack.iter().any(|h| needles.iter().any(|n| h == n))
}

fn main() {
    let text = "  Hello World \n RUST is FUN";
    println!("{:?}", on_each_trimmed_line(text, first_word));
    println!("{:?}", first_word_of_each(&["alpha beta", "gamma"], first_word));
    let owned = vec![String::from("x"), String::from("y")];
    println!("contains_any = {}", contains_any(&owned, &["q", "y"]));
}
```

```text
["hello", "rust"]
["alpha", "gamma"]
contains_any = true
```

`on_each_trimmed_line`은 줄마다 **함수 안에서** 새 문자열 `owned`를 만들어 그 참조를 콜백에 넘깁니다. `owned`의 라이프타임은 반복 한 번 동안뿐이고, 호출하는 쪽은 그것을 알 수도 이름 붙일 수도 없습니다. 만약 시그니처가 `fn on_each<'a, F: Fn(&'a str) -> &'a str>(...)`였다면, `'a`는 호출하는 쪽이 정한 하나의 라이프타임이 되어 함수 안의 지역 문자열을 넘길 수 없습니다.

`F: for<'a> Fn(&'a str) -> &'a str`는 **"모든 라이프타임 `'a`에 대해"** `F`가 `Fn(&'a str) -> &'a str`을 구현한다는 뜻입니다. 이것을 **상위 랭크 트레이트 바운드(higher-ranked trait bound, HRTB)** 라고 부릅니다. 이제 함수는 어떤 라이프타임의 참조든 콜백에 넘길 수 있고, 콜백은 받은 참조의 라이프타임으로 결과를 돌려줘야 합니다.

사실 우리는 이미 HRTB를 써 왔습니다. `first_word_of_each`의 `F: Fn(&str) -> &str`처럼 `Fn` 문법에서 라이프타임을 생략하면, 13장의 생략 규칙이 **자동으로 `for<'a>`로 펼쳐집니다.** 그래서 대부분의 코드에서는 `for<'a>`를 직접 쓸 일이 없습니다. 직접 써야 하는 경우는 다음과 같습니다.

- `Fn` 이외의 트레이트에 대한 바운드. 예제의 `T: for<'a> PartialEq<&'a str>`는 "`T`는 어떤 라이프타임의 `&str`과도 비교할 수 있다"는 뜻입니다.
- 생략 규칙이 원하는 결과를 주지 않는 복잡한 `Fn` 시그니처.
- 라이브러리의 시그니처를 읽을 때. `serde`의 `for<'de> Deserialize<'de>`(소유한 값으로 역직렬화할 수 있는 타입)가 유명한 예입니다.

## 22.4 트레이트 객체로 쓸 수 있게 설계하기

12장에서 dyn 호환 규칙을 배웠습니다. `Self`를 값으로 돌려주거나 제네릭 메서드가 있으면 `dyn`으로 쓸 수 없습니다. 그렇다면 복제하거나 제네릭 편의 메서드를 제공하면서도 `dyn`으로 쓸 수 있는 트레이트는 어떻게 만들까요?

**예제 22-4** 트레이트 객체로 쓸 수 있게 설계하기 (`code/ch22-advanced-traits/examples/ex04_dyn_design.rs`)

```rust
//! 예제 22-4: 트레이트 객체로 쓸 수 있게 설계하기.
//! 실행: cargo run -p ch22-advanced-traits --example ex04_dyn_design

use std::any::Any;
use std::fmt::Debug;

/// A dyn-compatible trait that still offers a generic convenience method.
trait Shape: Debug {
    fn area(&self) -> f64;

    /// Cloning into a box keeps `Shape` usable as `dyn Shape` (Clone itself is not dyn-compatible).
    fn clone_box(&self) -> Box<dyn Shape>;

    /// Lets callers downcast to the concrete type when they really must.
    fn as_any(&self) -> &dyn Any;

    /// A generic method is fine as long as it is excluded from the vtable.
    fn scaled_area<N: Into<f64>>(&self, k: N) -> f64
    where
        Self: Sized,
    {
        self.area() * k.into()
    }
}

impl Clone for Box<dyn Shape> {
    fn clone(&self) -> Self {
        self.clone_box()
    }
}

#[derive(Debug, Clone)]
struct Circle(f64);
#[derive(Debug, Clone)]
struct Square(f64);

impl Shape for Circle {
    fn area(&self) -> f64 {
        std::f64::consts::PI * self.0 * self.0
    }
    fn clone_box(&self) -> Box<dyn Shape> {
        Box::new(self.clone())
    }
    fn as_any(&self) -> &dyn Any {
        self
    }
}

impl Shape for Square {
    fn area(&self) -> f64 {
        self.0 * self.0
    }
    fn clone_box(&self) -> Box<dyn Shape> {
        Box::new(self.clone())
    }
    fn as_any(&self) -> &dyn Any {
        self
    }
}

fn main() {
    let shapes: Vec<Box<dyn Shape>> = vec![Box::new(Circle(1.0)), Box::new(Square(2.0))];
    let copies = shapes.clone(); // works through clone_box
    println!("copies: {copies:?}");

    for s in &shapes {
        match s.as_any().downcast_ref::<Square>() {
            Some(sq) => println!("a square with side {}", sq.0),
            None => println!("not a square, area {:.2}", s.area()),
        }
    }

    // The generic method is available on concrete types only.
    println!("scaled = {}", Square(3.0).scaled_area(2u8));
    // shapes[0].scaled_area(2); // error: the `scaled_area` method cannot be invoked on a trait object

    // Auto traits can be added to a trait object type.
    let sendable: Box<dyn Shape + Send> = Box::new(Circle(0.5));
    println!("send + shape: {:.3}", sendable.area());
}
```

```text
copies: [Circle(1.0), Square(2.0)]
not a square, area 3.14
a square with side 2
scaled = 18
send + shape: 0.785
```

이 예제는 실무에서 자주 쓰는 세 가지 기법을 보여 줍니다.

**`clone_box`.** `Clone::clone(&self) -> Self`는 `Self`를 돌려주므로 dyn 호환이 아닙니다. 대신 `fn clone_box(&self) -> Box<dyn Shape>`를 트레이트에 두고, `Box<dyn Shape>`에 대해 `Clone`을 직접 구현합니다. 그러면 `Vec<Box<dyn Shape>>`도 `clone()`할 수 있습니다. 구현마다 `Box::new(self.clone())`을 반복해야 하는 것이 번거롭다면 `dyn-clone` 크레이트가 이 보일러플레이트를 없애 줍니다.

**`where Self: Sized`로 메서드 제외하기.** 12장 연습 문제 4에서 본 기법입니다. 제네릭 메서드 `scaled_area<N>`에 `where Self: Sized`를 붙이면 vtable에서 제외되므로 트레이트는 dyn 호환을 유지합니다. 대신 이 메서드는 구체 타입에서만 호출할 수 있습니다.

**`dyn Any`로 다운캐스팅.** `std::any::Any`는 `'static` 타입이면 자동으로 구현되는 트레이트로, `downcast_ref::<T>()`로 원래 타입인지 확인하고 꺼낼 수 있습니다. 트레이트에 `fn as_any(&self) -> &dyn Any`를 두면 트레이트 객체에서 구체 타입으로 돌아갈 수 있습니다. 다만 다운캐스팅은 8장에서 말한 "닫힌 경우의 집합"을 실행 시간에 흉내 내는 것이므로, 자주 필요하다면 열거형이 더 나은 설계인지 다시 생각해 보십시오.

`Box<dyn Shape + Send>`처럼 트레이트 객체 타입에 **자동 트레이트를 더할 수 있습니다.** 18장에서 본 대로 `dyn Shape`만으로는 그 객체가 `Send`인지 알 수 없으므로, 다른 스레드로 보낼 트레이트 객체는 `dyn Trait + Send`(공유하려면 `+ Sync`)로 적습니다. 21장의 `Box<dyn Fn(&Request) -> Response + Send + Sync>`가 그 예였습니다.

> **참고**: Rust 1.86부터는 `&dyn Shape`를 상위 트레이트의 객체 `&dyn Debug`로 바로 변환하는 **트레이트 업캐스팅**이 안정화되었습니다. 이 책의 최소 지원 버전(1.85)에서는 쓸 수 없으므로 예제에서는 쓰지 않았습니다.

## 22.5 타입 상태 패턴

8장에서 주문의 상태를 열거형으로 모델링했습니다. 그때 `ship()`을 장바구니 상태에서 호출하면 **실행 시간에** 오류를 돌려줬습니다. 8장의 "더 깊이" 글상자에서 예고했듯이, 상태가 컴파일 시간에 정해지는 경우에는 그 오류를 **컴파일 시간으로** 옮길 수 있습니다.

**예제 22-5** 타입 상태 패턴 (`code/ch22-advanced-traits/examples/ex05_typestate.rs`)

```rust
//! 예제 22-5: 타입 상태 패턴.
//! 실행: cargo run -p ch22-advanced-traits --example ex05_typestate

use std::marker::PhantomData;

// States are empty types: they exist only at compile time.
struct Idle;
struct Connected;
struct Authenticated;

struct Session<State> {
    host: String,
    user: Option<String>,
    log: Vec<String>,
    _state: PhantomData<State>,
}

impl Session<Idle> {
    fn new(host: &str) -> Self {
        Session { host: host.to_string(), user: None, log: vec![], _state: PhantomData }
    }

    fn connect(mut self) -> Session<Connected> {
        self.log.push(format!("connect {}", self.host));
        Session { host: self.host, user: None, log: self.log, _state: PhantomData }
    }
}

impl Session<Connected> {
    fn login(mut self, user: &str, password: &str) -> Result<Session<Authenticated>, Session<Connected>> {
        if password.len() >= 8 {
            self.log.push(format!("login {user}"));
            Ok(Session { host: self.host, user: Some(user.to_string()), log: self.log, _state: PhantomData })
        } else {
            self.log.push(String::from("login rejected"));
            Err(self)
        }
    }
}

impl Session<Authenticated> {
    fn query(&mut self, sql: &str) -> usize {
        self.log.push(format!("query {sql}"));
        sql.len()
    }

    fn logout(mut self) -> Session<Connected> {
        self.log.push(format!("logout {}", self.user.as_deref().unwrap_or("?")));
        Session { host: self.host, user: None, log: self.log, _state: PhantomData }
    }
}

// Methods for every state
impl<S> Session<S> {
    fn history(&self) -> &[String] {
        &self.log
    }
}

fn main() {
    let s = Session::new("db.local").connect();
    let s = match s.login("ferris", "short") {
        Ok(_) => unreachable!(),
        Err(still_connected) => still_connected, // we get the session back
    };
    let mut s = s.login("ferris", "long enough").ok().expect("valid password");
    s.query("SELECT 1");
    let s = s.logout();
    // s.query("SELECT 2"); // error[E0599]: no method `query` for Session<Connected>
    println!("{:#?}", s.history());
    println!("size of the state marker: {} bytes", std::mem::size_of::<PhantomData<Authenticated>>());
}
```

```text
[
    "connect db.local",
    "login rejected",
    "login ferris",
    "query SELECT 1",
    "logout ferris",
]
size of the state marker: 0 bytes
```

**타입 상태(typestate) 패턴**의 구성 요소는 다음과 같습니다.

1. **상태를 나타내는 빈 타입들**: `Idle`, `Connected`, `Authenticated`. 값을 만들 일이 없는 표지(marker)입니다.
2. **상태를 타입 매개변수로 가진 구조체**: `Session<State>`. 상태는 필드로 저장되지 않고 `PhantomData<State>`로만 나타납니다(다음 절).
3. **상태별 `impl` 블록**: `impl Session<Connected> { fn login ... }`. 11장에서 배운 "특정 타입 인수에만 메서드를 정의하는" 기능입니다. 각 메서드는 그 상태에서만 존재합니다.
4. **`self`를 소비하고 새 상태를 돌려주는 전이 메서드**: `connect(self) -> Session<Connected>`. 7장과 8장의 상태 전이 원칙 그대로입니다. 이전 상태의 값은 소비되어 더 이상 쓸 수 없습니다.

그 결과 로그아웃한 세션에 `query`를 호출하면 **컴파일 오류**가 납니다(22.8절 실수 4). 연결하지 않은 세션에 로그인하거나, 로그인하지 않은 세션으로 질의하는 버그는 존재할 수 없습니다. 실패할 수 있는 전이(`login`)는 8장처럼 `Result<새 상태, 원래 상태>`를 돌려줘 실패해도 세션을 잃지 않게 합니다.

**비용은 없습니다.** 상태 표지는 크기가 0이고, 상태별 메서드는 단형화로 구분되며, 실행 시간의 상태 검사도 없습니다.

타입 상태가 적합한 경우와 아닌 경우는 다음과 같습니다.

| 타입 상태가 적합 | 열거형 상태가 적합 |
|---|---|
| 상태 전이가 코드의 흐름으로 정해진다 | 상태가 외부 데이터(파일, 네트워크, 사용자 입력)에서 온다 |
| 빌더, 프로토콜 핸드셰이크, 리소스 수명 주기 | 저장하고 불러오는 주문, 작업 큐의 작업 |
| 상태별 API가 크게 다르다 | 여러 상태의 값을 한 컬렉션에 담아야 한다 |

데이터베이스에서 읽어 온 주문의 상태는 컴파일 시간에 알 수 없으므로 타입 상태로 표현할 수 없습니다. 반면 "연결 → 인증 → 질의"처럼 코드가 순서를 정하는 경우에는 타입 상태가 강력합니다. 연습 문제 2의 빌더가 가장 흔한 실무 사례입니다.

## 22.6 PhantomData와 마커 타입

타입 상태의 `Session<State>`는 `State` 값을 저장하지 않습니다. 그런데 구조체가 타입 매개변수를 선언만 하고 어떤 필드에서도 쓰지 않으면 컴파일 오류가 납니다(22.8절 실수 2). 컴파일러는 쓰지 않는 매개변수가 실수일 가능성이 높다고 보고, 또 그 매개변수와 구조체의 관계(분산, 해제 검사, 자동 트레이트)를 정할 수 없기 때문입니다.

**`std::marker::PhantomData<T>`** 는 크기가 0인 표지 타입으로, "이 구조체는 논리적으로 `T`와 관련이 있다"고 컴파일러에게 알립니다.

**예제 22-6** PhantomData로 단위와 ID를 타입에 새기기 (`code/ch22-advanced-traits/examples/ex06_phantom.rs`)

```rust
//! 예제 22-6: PhantomData로 단위와 ID를 타입에 새기기.
//! 실행: cargo run -p ch22-advanced-traits --example ex06_phantom

use std::marker::PhantomData;
use std::ops::Add;

// Units of measure
#[derive(Debug, Clone, Copy)]
struct Meters;
#[derive(Debug, Clone, Copy)]
struct Feet;

#[derive(Debug, Clone, Copy)]
struct Length<U> {
    value: f64,
    _unit: PhantomData<U>,
}

impl<U> Length<U> {
    fn new(value: f64) -> Self {
        Length { value, _unit: PhantomData }
    }
}

// Adding is only defined for the same unit.
impl<U> Add for Length<U> {
    type Output = Length<U>;
    fn add(self, rhs: Self) -> Self {
        Length::new(self.value + rhs.value)
    }
}

impl Length<Feet> {
    fn to_meters(self) -> Length<Meters> {
        Length::new(self.value * 0.3048)
    }
}

// Typed IDs: an Id<User> cannot be passed where an Id<Order> is expected.
struct Id<T> {
    raw: u64,
    _for: PhantomData<fn() -> T>, // fn() -> T: covariant, and Send/Sync regardless of T
}

impl<T> Id<T> {
    fn new(raw: u64) -> Self {
        Id { raw, _for: PhantomData }
    }
}

struct User;
struct Order;

fn find_order(id: Id<Order>) -> String {
    format!("order #{}", id.raw)
}

fn main() {
    let run = Length::<Meters>::new(5000.0);
    let walk = Length::<Feet>::new(3280.84).to_meters();
    println!("total = {:.1} m", (run + walk).value);
    // run + Length::<Feet>::new(1.0); // error[E0308]: expected Length<Meters>, found Length<Feet>

    let order = Id::<Order>::new(42);
    let _user = Id::<User>::new(7);
    println!("{}", find_order(order));
    // find_order(_user); // error[E0308]: expected `Id<Order>`, found `Id<User>`

    println!(
        "size_of Length<Meters> = {}, size_of Id<User> = {}",
        std::mem::size_of::<Length<Meters>>(),
        std::mem::size_of::<Id<User>>()
    );
}
```

```text
total = 6000.0 m
order #42
size_of Length<Meters> = 8, size_of Id<User> = 8
```

**측정 단위.** `Length<Meters>`와 `Length<Feet>`는 같은 `f64` 하나지만 서로 다른 타입입니다. `impl<U> Add for Length<U>`는 같은 단위끼리만 더하기를 정의하므로, 미터와 피트를 더하는 코드는 컴파일되지 않습니다. 7장에서 `Meters`와 `Feet`를 각각 뉴타입으로 만들었던 것과 비교하면, 연산을 한 번만 정의해 모든 단위에 쓸 수 있다는 장점이 있습니다.

**타입이 붙은 ID.** 데이터베이스의 ID는 대개 모두 `u64`입니다. 사용자 ID를 주문 ID 자리에 넘기는 버그는 흔하고, 테스트에서 ID가 우연히 겹치지 않으면 발견되지도 않습니다. `Id<User>`와 `Id<Order>`로 구분하면 이 버그가 컴파일 오류가 됩니다.

### PhantomData의 형태와 의미

`PhantomData<T>`는 "`T` 값을 소유하는 것처럼" 취급됩니다. 이것은 크기를 제외한 모든 면에서 의미를 가집니다. `T`가 `Send`가 아니면 구조체도 `Send`가 아니게 되고, 13장에서 맛본 분산(variance)도 `T`를 따릅니다. 그래서 의도에 맞는 형태를 골라야 합니다.

| 형태 | 의미 | 쓰는 곳 |
|---|---|---|
| `PhantomData<T>` | `T`를 소유한다 | `T`를 실제로 소유하는 컬렉션 구현(27장) |
| `PhantomData<fn() -> T>` | `T`를 만들어 내는 쪽. `T`와 무관하게 `Send`/`Sync` | 타입이 붙은 ID, 단위, 상태 표지 |
| `PhantomData<&'a T>` | `'a` 동안 `T`를 빌린다 | 포인터로 빌린 데이터를 가리키는 구조체(27장, 30장) |
| `PhantomData<*const T>` | `Send`도 `Sync`도 아님 | 스레드 간 이동을 일부러 막을 때 |

`Id<T>`가 `PhantomData<T>`가 아니라 `PhantomData<fn() -> T>`를 쓴 이유가 여기에 있습니다. `Id<User>`는 `User` 값을 소유하지 않으므로, `User`가 `Send`가 아니더라도 ID는 자유롭게 스레드 사이를 오갈 수 있어야 합니다. `fn() -> T`는 함수 포인터 타입이라 항상 `Send + Sync`이고, `T`에 대해 공변적입니다.

### derive의 함정

`Id<T>`에 `#[derive(Clone, Copy, PartialEq, Eq, Hash)]`를 붙이면 편하겠지만, 함정이 있습니다. **`derive`는 모든 타입 매개변수에 같은 트레이트 바운드를 붙입니다.** `#[derive(Clone)]`은 `impl<T: Clone> Clone for Id<T>`를 만들므로, `User`가 `Clone`이 아니면 `Id<User>`도 `Clone`이 아니게 됩니다(22.8절 실수 6). ID는 `T` 값을 담지 않는데도 말입니다. 연습 문제 1에서 이 트레이트들을 `T`에 아무 바운드 없이 직접 구현합니다. 컴파일러의 오류 메시지도 "원치 않는 바운드를 피하려면 직접 구현하라"고 정확히 제안합니다.

## 22.7 블랭킷 구현과 일관성

12장에서 블랭킷 구현(`impl<T: Display> ToString for T`)과 고아 규칙을 배웠습니다. 두 개념은 **일관성(coherence)** 이라는 하나의 원칙으로 연결됩니다. 어떤 타입과 트레이트의 조합에 대해 구현은 전 세계에 **많아야 하나**여야 한다는 것입니다.

**예제 22-7** 블랭킷 구현, 일관성, 봉인된 트레이트 (`code/ch22-advanced-traits/examples/ex07_coherence.rs`)

```rust
//! 예제 22-7: 블랭킷 구현, 일관성, 봉인된 트레이트.
//! 실행: cargo run -p ch22-advanced-traits --example ex07_coherence

use std::fmt::Display;

/// An extension trait with a blanket impl over everything Display.
trait Shout {
    fn shout(&self) -> String;
}

impl<T: Display + ?Sized> Shout for T {
    fn shout(&self) -> String {
        self.to_string().to_uppercase() + "!"
    }
}

// impl Shout for i32 { ... } // error[E0119]: conflicts with the blanket impl (i32: Display)

/// A sealed trait: users can call it, but only this module can implement it.
mod api {
    mod private {
        pub trait Sealed {}
    }

    pub trait Unit: private::Sealed {
        const SYMBOL: &'static str;
    }

    pub struct Celsius;
    pub struct Kelvin;

    impl private::Sealed for Celsius {}
    impl private::Sealed for Kelvin {}

    impl Unit for Celsius {
        const SYMBOL: &'static str = "°C";
    }
    impl Unit for Kelvin {
        const SYMBOL: &'static str = "K";
    }

    pub fn show<U: Unit>(v: f64) -> String {
        format!("{v}{}", U::SYMBOL)
    }
}

fn main() {
    println!("{} {} {}", "hello".shout(), 42.shout(), 'x'.shout());
    println!("{} {}", api::show::<api::Celsius>(21.5), api::show::<api::Kelvin>(294.65));
    // Outside `api`, `impl api::Unit for MyType` fails: `Sealed` is not reachable.
}
```

```text
HELLO! 42! X!
21.5°C 294.65K
```

### 블랭킷 구현은 자리를 차지한다

`impl<T: Display + ?Sized> Shout for T`를 정의하면, `Display`를 구현하는 모든 타입의 `Shout` 자리가 이미 채워집니다. 그래서 `impl Shout for i32`를 따로 정의하면 "구현이 둘"이 되어 컴파일 오류입니다(22.8절 실수 3). 특정 타입만 다르게 처리하고 싶다는 요구는 흔하지만, 이것을 허용하는 기능(특수화, specialization)은 건전성 문제 때문에 아직 안정화되지 않았습니다.

이 제약은 **라이브러리의 호환성**에도 영향을 줍니다. 라이브러리가 새 블랭킷 구현을 추가하면, 사용자가 그 범위에 속하는 타입에 대해 직접 해 둔 구현과 충돌할 수 있습니다. 그래서 기존 트레이트에 블랭킷 구현을 추가하는 것은 19장의 SemVer 기준으로 **호환되지 않는 변경**으로 간주됩니다. 표준 라이브러리가 `#[fundamental]` 같은 특별한 규칙으로 일부 타입(`&T`, `Box<T>`)을 다르게 취급하는 것도 이 문제와 관련이 있습니다.

### 봉인된 트레이트

트레이트를 공개하면 누구나 그 트레이트를 구현할 수 있습니다. 그런데 라이브러리 작성자가 구현을 **자기만** 하고 싶은 경우가 있습니다.

- 트레이트에 나중에 필수 메서드를 추가하고 싶다. 외부 구현이 있다면 그것들이 모두 깨지므로 호환되지 않는 변경이 됩니다.
- 트레이트가 내부 불변 조건에 기대고 있어 외부 구현을 믿을 수 없다.
- 가능한 구현이 정해진 목록(단위, 형식, 상태)이다.

**봉인된 트레이트(sealed trait)** 패턴은 19장의 가시성 규칙을 이용합니다. 비공개 모듈 안에 공개 트레이트 `Sealed`를 두고, 공개 트레이트 `Unit`이 그것을 상위 트레이트로 요구하게 합니다. `Sealed`는 `api` 모듈 밖에서 **이름으로 접근할 수 없으므로**, 외부에서는 `Sealed`를 구현할 수 없고, 따라서 `Unit`도 구현할 수 없습니다. 하지만 `Unit`의 메서드와 상수는 누구나 쓸 수 있습니다. 표준 라이브러리와 많은 크레이트가 이 패턴을 씁니다.

## 22.8 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch22-advanced-traits/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 트레이트 객체에서 연관 타입을 지정하지 않음 (E0191)

```rust,compile_fail
fn total(items: Box<dyn Iterator>) -> usize { items.count() }
```

```text
error[E0191]: the value of the associated type `Item` in `Iterator` must be specified
 --> src/lib.rs:1:25
  |
1 | fn total(items: Box<dyn Iterator>) -> usize { items.count() }
  |                         ^^^^^^^^
  |
help: specify the associated type
  |
1 | fn total(items: Box<dyn Iterator<Item = /* Type */>>) -> usize { items.count() }
  |                                 +++++++++++++++++++
```

트레이트 객체는 vtable로 메서드를 호출하는데, `next`의 반환 타입 `Option<Self::Item>`의 크기를 알려면 `Item`이 정해져야 합니다. 그래서 `dyn Iterator<Item = u32>`처럼 연관 타입을 명시해야 합니다. 이 함수가 항목의 타입과 무관하게 동작해야 한다면 트레이트 객체 대신 제네릭(`impl Iterator`)으로 받으십시오.

### 실수 2: 쓰지 않는 타입 매개변수 (E0392)

```rust,compile_fail
struct Length<U> {
    value: f64,
}
```

```text
error[E0392]: type parameter `U` is never used
 --> src/lib.rs:1:15
  |
1 | struct Length<U> {
  |               ^ unused type parameter
  |
  = help: consider removing `U`, referring to it in a field, or using a marker such as `PhantomData`
```

22.6절의 이유로 필요한 오류입니다. `_unit: PhantomData<U>` 필드를 추가하십시오. 22.6절의 표를 보고 `U`와의 관계에 맞는 형태(`PhantomData<U>`, `PhantomData<fn() -> U>` 등)를 고르면 더 좋습니다.

### 실수 3: 블랭킷 구현과 겹치는 구현 (E0119)

```rust,compile_fail
use std::fmt::Display;

trait Shout { fn shout(&self) -> String; }

impl<T: Display> Shout for T {
    fn shout(&self) -> String { self.to_string().to_uppercase() }
}

impl Shout for i32 {
    fn shout(&self) -> String { String::from("NUMBER") }
}
```

```text
error[E0119]: conflicting implementations of trait `Shout` for type `i32`
 --> src/lib.rs:9:1
  |
5 | impl<T: Display> Shout for T {
  | ---------------------------- first implementation here
...
9 | impl Shout for i32 {
  | ^^^^^^^^^^^^^^^^^^ conflicting implementation for `i32`
```

22.7절의 일관성 규칙입니다. 해결책은 블랭킷 구현의 범위를 좁히거나(예: 자기 크레이트의 표지 트레이트를 구현한 타입만), 블랭킷 구현 대신 필요한 타입마다 개별 구현을 하거나, `i32`를 뉴타입으로 감싸 다른 타입으로 만드는 것입니다.

### 실수 4: 그 상태에 없는 메서드 호출 (E0599)

```rust,compile_fail
use std::marker::PhantomData;

struct Idle;
struct Connected;
struct Session<S>(PhantomData<S>);

impl Session<Connected> {
    fn query(&self) {}
}

fn main() {
    let s: Session<Idle> = Session(PhantomData);
    s.query();
}
```

```text
error[E0599]: no method named `query` found for struct `Session<Idle>` in the current scope
  --> src/main.rs:13:7
   |
 5 | struct Session<S>(PhantomData<S>);
   | ----------------- method `query` not found for this struct
...
13 |     s.query();
   |       ^^^^^ method not found in `Session<Idle>`
   |
   = note: the method was found for `Session<Connected>`
```

이것은 실수라기보다 **타입 상태 패턴이 의도대로 동작하는 모습**입니다. 11장 실수 3과 같은 메시지 구조이며, `note`가 그 메서드가 어느 상태에 있는지 알려 줍니다. 타입 상태 API를 설계할 때는 상태 타입의 이름을 명확하게 지으십시오. 사용자는 이 오류 메시지로 "먼저 연결해야 한다"는 것을 배우게 됩니다.

### 실수 5: GAT에 where Self: 'a를 빠뜨림

```rust,compile_fail
trait LendingIterator {
    type Item<'a>;
    fn next(&mut self) -> Option<Self::Item<'_>>;
}
```

```text
error: missing required bound on `Item`
 --> src/lib.rs:2:5
  |
2 |     type Item<'a>;
  |     ^^^^^^^^^^^^^-
  |                  |
  |                  help: add the required where clause: `where Self: 'a`
  |
  = note: this bound is currently required to ensure that impls have maximum flexibility
  = note: we are soliciting feedback, see issue #87479 <https://github.com/rust-lang/rust/issues/87479> for more information
```

`next`가 `&'_ mut self`의 라이프타임으로 `Item`을 만드므로, 구현이 `Self` 안의 데이터를 빌린 `Item`을 정의할 수 있으려면 `Self: 'a`가 성립해야 합니다. 컴파일러는 이 바운드를 추론하는 대신 명시를 요구하며, `note`가 말하듯이 이 규칙은 아직 다듬어지는 중입니다. 메시지의 `help`대로 추가하면 됩니다.

### 실수 6: derive가 타입 매개변수에 바운드를 붙임 (E0599)

```rust,compile_fail
use std::marker::PhantomData;

#[derive(Clone, Copy)]
struct Id<T> { raw: u64, _t: PhantomData<T> }

struct User;

fn main() {
    let a: Id<User> = Id { raw: 1, _t: PhantomData };
    let b = a.clone();
}
```

```text
error[E0599]: the method `clone` exists for struct `Id<User>`, but its trait bounds were not satisfied
 --> src/main.rs:10:15
  |
4 | struct Id<T> { raw: u64, _t: PhantomData<T> }
  | ------------ method `clone` not found for this struct because it doesn't satisfy `Id<User>: Clone`
5 |
6 | struct User;
  | ----------- doesn't satisfy `User: Clone`
...
10 |     let b = a.clone();
   |               ^^^^^ method cannot be called on `Id<User>` due to unsatisfied trait bounds
   |
note: trait bound `User: Clone` was not satisfied
  = help: consider manually implementing the trait to avoid undesired bounds
help: consider annotating `User` with `#[derive(Clone)]`
```

컴파일러가 두 가지 해결책을 제시합니다. 두 번째(`User`에 `Clone`을 붙임)는 증상만 감추는 것입니다. `User`가 복제될 수 있어야 할 이유는 없습니다. 첫 번째 `help`("원치 않는 바운드를 피하려면 직접 구현하라")가 올바른 해결책이며, 연습 문제 1이 그렇게 합니다.

## 22.9 설계 관점: 타입은 얼마나 정교해야 하는가

이 장의 기법들은 강력하지만 비용이 있습니다. 타입 매개변수와 바운드가 늘어나면 시그니처를 읽기 어려워지고, 오류 메시지가 길어지며, 컴파일 시간이 늘고, 처음 보는 사람의 학습 곡선이 가팔라집니다.

**잘못 쓰기 쉬운 곳에 투자하라.** 단위를 섞는 실수, ID를 바꿔 넣는 실수, 초기화되지 않은 객체를 쓰는 실수가 실제로 일어나고 비싼 결과를 낳는 곳이라면 타입 상태와 `PhantomData`는 충분히 값어치를 합니다. 반대로 함수 하나 안에서만 쓰이고 테스트로 쉽게 검증되는 값에 단위 타입을 씌우는 것은 과합니다.

**공개 API의 경계에서 정교하게, 내부는 단순하게.** 사용자가 직접 다루는 타입(빌더, 핸들, ID)은 타입 상태와 표지 타입으로 잘못된 사용을 막을 가치가 큽니다. 내부 구현은 단순한 타입으로 쓰고, 경계에서 변환하십시오.

**오류 메시지를 사용자 경험으로 생각하라.** 타입으로 금지한 것은 사용자에게 컴파일 오류로 전달됩니다. 상태 타입의 이름(`Connected`, `HasUrl`), 메서드 이름, 봉인된 트레이트의 문서가 그 오류를 이해하는 단서입니다. 라이브러리를 설계할 때 일부러 틀린 코드를 써서 오류 메시지가 어떻게 보이는지 확인하는 습관을 들이십시오. 이 책의 각 장 "흔한 실수"가 바로 그 연습이었습니다.

**표현력의 순서를 기억하라.** 단순한 것부터 고려하십시오. 함수 하나로 충분한가? 뉴타입이면 되는가(7장)? 열거형이면 되는가(8장)? 제네릭과 트레이트가 필요한가(11, 12장)? 연관 타입, GAT, HRTB, 타입 상태가 필요한가(이 장)? 위로 갈수록 도구는 강력해지고, 코드를 읽는 사람의 부담도 커집니다.

## 요약

- 연관 타입은 구현마다 하나로 정해지는 타입이고, 제네릭 매개변수는 한 타입이 여러 번 구현할 수 있게 한다. "관계가 하나뿐인가"로 고른다. 연관 상수는 타입마다 다른 상수를 추상화한다. 완전 한정 문법 `<T as Trait>::method`로 구현을 지정한다.
- GAT(`type Item<'a> where Self: 'a`)는 연관 타입이 라이프타임과 타입 매개변수를 갖게 해, 자기 내부를 빌려주는 이터레이터 같은 추상화를 가능하게 한다.
- HRTB(`for<'a> Fn(&'a T) -> &'a U`)는 "모든 라이프타임에 대해"를 뜻한다. 함수 안에서 만든 값의 참조를 콜백에 넘길 때 필요하며, `Fn` 문법의 생략된 라이프타임은 자동으로 HRTB가 된다.
- dyn 호환을 유지하면서 복제(`clone_box`), 제네릭 편의 메서드(`where Self: Sized`), 다운캐스팅(`as_any`)을 제공할 수 있다. 트레이트 객체에 `+ Send + Sync`를 더할 수 있다.
- 타입 상태 패턴은 상태를 타입 매개변수로, 상태별 메서드를 상태별 `impl`로, 전이를 `self`를 소비하는 메서드로 표현해 잘못된 순서의 호출을 컴파일 오류로 만든다. 비용은 없다.
- `PhantomData`는 저장하지 않는 타입 매개변수와의 관계를 표시한다. 형태(`T`, `fn() -> T`, `&'a T`, `*const T`)에 따라 자동 트레이트와 분산이 달라진다. `derive`는 모든 타입 매개변수에 바운드를 붙이므로 표지 타입에는 직접 구현한다.
- 일관성 규칙 때문에 블랭킷 구현은 그 범위의 구현 자리를 모두 차지한다. 블랭킷 구현 추가는 호환되지 않는 변경이다. 봉인된 트레이트는 비공개 상위 트레이트로 외부 구현을 막는다.

## 퀴즈

**문제 1.** 다음 중 연관 타입이 더 적합한 것은 무엇일까요?

1. 한 타입을 여러 형식(JSON, CSV, XML)으로 직렬화하는 트레이트의 형식
2. 컨테이너가 담는 원소의 타입
3. 한 타입을 여러 다른 타입과 비교하는 트레이트의 비교 대상
4. 한 타입에서 여러 타입으로 변환하는 트레이트의 대상 타입

<details>
<summary>정답 보기</summary>

**2번**입니다. 컨테이너 하나가 담는 원소의 타입은 하나로 정해집니다. 나머지는 모두 한 타입이 여러 번 구현해야 하는 관계이므로 제네릭 매개변수가 맞습니다(`Serialize<F>`, `PartialEq<Rhs>`, `From<T>`/`Into<T>`).

</details>

**문제 2.** 표준 `Iterator`로 구현할 수 **없는** 것은 무엇일까요?

1. 슬라이스의 겹치지 않는 가변 조각(`chunks_mut`)
2. 슬라이스의 겹치는 공유 창(`windows`)
3. 슬라이스의 겹치는 가변 창
4. 벡터의 원소에 대한 가변 참조(`iter_mut`)

<details>
<summary>정답 보기</summary>

**3번**입니다. `Iterator`의 항목은 서로 독립적으로 동시에 존재할 수 있어야 하는데, 겹치는 가변 창 두 개가 동시에 존재하면 같은 원소에 대한 가변 참조가 둘이 됩니다. 이것을 표현하려면 항목이 `next`의 차용에 묶이는 빌려주는 이터레이터(GAT)가 필요합니다. 2번은 공유 참조라서 겹쳐도 괜찮습니다.

</details>

**문제 3.** `fn apply<F: Fn(&str) -> usize>(f: F)`의 바운드를 생략 없이 쓰면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**`F: for<'a> Fn(&'a str) -> usize`** 입니다. `Fn` 문법에서 생략된 입력 라이프타임은 HRTB로 펼쳐집니다. 따라서 `apply` 안에서 만든 지역 문자열의 참조도 `f`에 넘길 수 있습니다.

</details>

**문제 4.** 예제 22-5의 `Session`에서 `Session<Authenticated>`의 크기는 `Session<Idle>`의 크기와 비교해 어떨까요?

<details>
<summary>정답 보기</summary>

**같습니다.** 상태는 크기가 0인 `PhantomData<State>`로만 나타나므로, 모든 상태의 `Session`은 같은 필드(`host`, `user`, `log`)를 가진 같은 크기의 구조체입니다. 상태 전이는 필드를 옮겨 담는 것일 뿐이고, 대개 최적화로 복사조차 사라집니다.

</details>

**문제 5.** `struct Handle<T> { raw: u32, _t: PhantomData<T> }`에서 `T = Rc<i32>`이면 `Handle<Rc<i32>>`는 `Send`일까요? `PhantomData<fn() -> T>`로 바꾸면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

`PhantomData<T>`라면 **`Send`가 아닙니다.** `PhantomData<Rc<i32>>`는 `Rc<i32>`를 소유하는 것처럼 취급되어 `Rc`의 `!Send`를 물려받기 때문입니다. `PhantomData<fn() -> T>`로 바꾸면 함수 포인터는 항상 `Send + Sync`이므로 **`Send`가 됩니다.** 핸들이 `T` 값을 실제로 소유하지 않는다면 후자가 의도에 맞습니다.

</details>

**문제 6.** 라이브러리의 다음 버전에서 기존 트레이트 `Render`에 `impl<T: Display> Render for T`를 추가하려고 합니다. SemVer 관점에서 이 변경은 어떤 버전 번호 변경이 필요할까요?

<details>
<summary>정답 보기</summary>

**주 버전 변경**입니다. 사용자가 자기 타입(`Display`를 구현하는)에 대해 이미 `Render`를 직접 구현해 두었다면, 새 블랭킷 구현과 충돌해 컴파일되지 않습니다(E0119). 호환되지 않는 변경이므로 주 버전을 올려야 합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch22-advanced-traits/src/solutions.rs`에 있습니다.

### 연습 문제 1: 바운드 없는 타입 ID

`Id<T>`를 만들고 `Clone`, `Copy`, `PartialEq`, `Eq`, `Hash`, `Debug`를 구현하십시오. **`T`에 아무 트레이트 바운드도 요구하지 않아야** 합니다. `Debug`는 `Id<Order>(9)`처럼 타입 이름을 함께 보여 주십시오. 아무 트레이트도 구현하지 않는 `User` 타입으로 `Id<User>`를 `HashSet`에 넣어 테스트하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct Id<T> {
    raw: u64,
    _for: PhantomData<fn() -> T>,
}

impl<T> Clone for Id<T> {
    fn clone(&self) -> Self {
        *self
    }
}
impl<T> Copy for Id<T> {}
impl<T> PartialEq for Id<T> {
    fn eq(&self, other: &Self) -> bool {
        self.raw == other.raw
    }
}
impl<T> Eq for Id<T> {}
impl<T> Hash for Id<T> {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.raw.hash(state);
    }
}
```

`impl<T> Clone for Id<T>`에는 `T: Clone`이 없습니다. `clone`이 `*self`를 돌려줄 수 있는 것은 바로 아래에서 `Copy`를 구현했기 때문입니다. `Copy`의 상위 트레이트가 `Clone`이므로 둘을 함께 구현할 때는 이 형태가 관례입니다.

`Debug`에서 `std::any::type_name::<T>()`는 `ch22_advanced_traits::solutions::tests::Order` 같은 전체 경로를 돌려주므로, 마지막 `::` 뒤만 잘라 보여 줍니다. 이 문자열의 정확한 형식은 보장되지 않으므로 디버그 출력에만 쓰십시오.

`derive`를 쓰지 않고 다섯 트레이트를 손으로 구현하는 것은 번거롭지만, 표지 타입을 다루는 라이브러리에서는 흔한 일입니다. 이 보일러플레이트를 없애 주는 `derive-where` 같은 크레이트도 있습니다.

</details>

### 연습 문제 2: URL이 있어야 build할 수 있는 빌더

HTTP 요청 빌더 `RequestBuilder`를 타입 상태로 만드십시오. `method`, `header`, `timeout`은 언제든 설정할 수 있지만, `build()`는 `url()`을 호출한 뒤에만 호출할 수 있어야 합니다. `url()`을 호출하지 않고 `build()`를 부르는 코드는 컴파일되지 않아야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct NoUrl;
pub struct HasUrl(String);

pub struct RequestBuilder<U> {
    url: U,
    method: String,
    headers: Vec<(String, String)>,
    timeout_secs: u64,
}

impl RequestBuilder<NoUrl> {
    pub fn new() -> Self { /* ... */ }
    pub fn url(self, url: &str) -> RequestBuilder<HasUrl> { /* ... */ }
}

impl<U> RequestBuilder<U> {
    pub fn method(mut self, m: &str) -> Self { /* ... */ }
    pub fn header(mut self, k: &str, v: &str) -> Self { /* ... */ }
    pub fn timeout(mut self, secs: u64) -> Self { /* ... */ }
}

impl RequestBuilder<HasUrl> {
    pub fn build(self) -> HttpRequest { /* ... */ }
}
```

예제 22-5와 다른 점이 하나 있습니다. 상태 타입 `HasUrl(String)`이 **데이터를 담습니다.** 상태가 "URL이 있다"이므로, URL 자체를 상태 타입에 넣으면 `build`에서 `Option`을 풀 필요가 없습니다. `NoUrl` 상태의 빌더에는 URL을 담을 자리가 아예 없고, `HasUrl` 상태에는 반드시 있습니다. 8장의 "잘못된 상태를 표현할 수 없게"를 타입 매개변수로 구현한 것입니다.

선택적인 설정 메서드는 `impl<U>` 블록에 두어 어느 상태에서나 호출할 수 있게 했습니다. 그래서 `RequestBuilder::new().header(...).url(...).method(...)`처럼 순서에 관계없이 이어 쓸 수 있습니다. 필수 값이 여럿이라면 상태 매개변수를 여러 개 두거나(`RequestBuilder<U, M>`), `typed-builder`나 `bon` 같은 크레이트가 이런 빌더를 자동으로 생성해 줍니다.

</details>

### 연습 문제 3: 봉인된 출력 형식 트레이트

보고서의 출력 형식을 나타내는 공개 트레이트 `Format`을 만들고 `Plain`과 `Json` 두 구현을 제공하십시오. 사용자는 `report::<Json>(&items)`처럼 형식을 골라 쓸 수 있지만, **자기 형식을 추가할 수는 없어야** 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub mod formats {
    mod sealed {
        pub trait Sealed {}
    }

    pub trait Format: sealed::Sealed {
        fn render(items: &[(&str, i64)]) -> String;
    }

    pub struct Plain;
    pub struct Json;

    impl sealed::Sealed for Plain {}
    impl sealed::Sealed for Json {}
    // impl Format for Plain / Json { ... }
}
```

`sealed` 모듈은 `formats` 안의 비공개 모듈이므로, `formats` 밖에서는 `formats::sealed::Sealed`라는 경로를 쓸 수 없습니다(19장). 따라서 외부 크레이트가 `impl Format for MyFormat`을 시도하면 상위 트레이트 `Sealed`를 구현할 방법이 없어 실패합니다.

`render`가 `&self` 없는 연관 함수라는 점도 눈여겨보십시오. 형식 타입 `Plain`, `Json`은 값 없이 타입으로만 쓰이며(`report::<Json>`), 타입 상태의 표지 타입과 같은 역할을 합니다. 이 트레이트는 봉인되어 있으므로, 나중에 `fn content_type() -> &'static str` 같은 필수 함수를 추가해도 외부 구현이 없어 호환성이 깨지지 않습니다.

</details>

### 연습 문제 4 (도전): GAT로 컬렉션 추상화하기

"원소를 빌려 순회할 수 있는 컬렉션"을 나타내는 트레이트 `Collection`을 GAT로 정의하십시오. 각 컬렉션은 자기만의 이터레이터 타입을 가지며, 그 이터레이터는 컬렉션을 빌린 라이프타임을 가집니다. `Vec<T>`와, 내부적으로 회전되어 저장되지만 가장 오래된 것부터 순회하는 `Ring<T>`에 구현하고, 어떤 `Collection`이든 받는 `largest`와 `render_all` 함수를 작성하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub trait Collection {
    type Item;
    type Iter<'a>: Iterator<Item = &'a Self::Item>
    where
        Self: 'a;

    fn items(&self) -> Self::Iter<'_>;
}

impl<T> Collection for Ring<T> {
    type Item = T;
    type Iter<'a>
        = std::iter::Chain<std::slice::Iter<'a, T>, std::slice::Iter<'a, T>>
    where
        T: 'a;

    fn items(&self) -> Self::Iter<'_> {
        let (older, newer) = self.buf.split_at(self.head);
        newer.iter().chain(older.iter())
    }
}

pub fn largest<C>(c: &C) -> Option<&C::Item>
where
    C: Collection,
    C::Item: Ord,
{
    c.items().max()
}
```

`type Iter<'a>: Iterator<Item = &'a Self::Item>`는 "컬렉션을 `'a` 동안 빌린 이터레이터이며, 원소의 참조를 `'a` 라이프타임으로 내놓는다"는 뜻입니다. GAT가 없다면 이 관계를 표현할 수 없어서, 트레이트의 메서드가 `Box<dyn Iterator<Item = &T> + '_>`를 돌려주는 방식(할당과 동적 디스패치)으로 타협해야 합니다. GAT 덕분에 `Vec`은 `slice::Iter`를, `Ring`은 두 슬라이스를 이어 붙인 `Chain`을 각자의 구체 타입으로 돌려주며, 모두 정적 디스패치입니다.

`Ring`은 버퍼를 `head`에서 둘로 나눠 뒤쪽(가장 오래된 것)부터 앞쪽 순서로 이어 붙입니다. 16장의 어댑터를 그대로 연관 타입에 적은 것입니다. 이터레이터 타입 이름이 길어지는 것이 GAT의 불편한 점인데, 연관 타입 위치의 `impl Trait`(`type Iter<'a> = impl Iterator<...>`)는 아직 안정화되지 않았습니다.

`largest`와 `render_all`은 `C::Item`에 필요한 바운드(`Ord`, `Display`)만 요구합니다. 하나의 트레이트로 서로 다른 내부 구조의 컬렉션을 같은 함수로 다룰 수 있게 되었습니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 20장 "Advanced Features"(고급 트레이트, 고급 타입)
- 『The Rust Reference』의 "Generic associated types", "Higher-ranked trait bounds", "Trait and lifetime bounds"
- Rust 블로그 "Generic associated types to be stable in Rust 1.65"(2022): GAT의 동기와 한계
- Cliff Biffle, "The Typestate Pattern in Rust": 타입 상태 패턴의 자세한 해설과 임베디드 사례
- 『Rust API Guidelines』의 "Sealed traits protect against downstream implementations (C-SEALED)"

다음 장에서는 비동기 프로그래밍을 실전 도구인 Tokio로 다룹니다. 21장의 스레드 기반 서버가 가진 한계를 어떻게 넘어서는지 확인합니다.
