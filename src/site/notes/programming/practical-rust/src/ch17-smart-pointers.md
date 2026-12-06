---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch17-smart-pointers/","dg-note-properties":{}}
---


# 17장 스마트 포인터: Box, Rc, RefCell, Weak

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 스마트 포인터가 무엇인지, 일반 참조와 무엇이 다른지 설명할 수 있다.
> - `Box<T>`로 값을 힙에 두고, 재귀 타입과 큰 값, 트레이트 객체에 쓸 수 있다.
> - `Deref`와 `Drop`을 구현해 직접 스마트 포인터를 만들고, 역참조 강제 변환이 동작하는 원리를 설명할 수 있다.
> - `Rc<T>`로 하나의 값을 여러 소유자가 공유하게 할 수 있다.
> - `RefCell<T>`로 내부 가변성을 얻고, 차용 규칙이 실행 시간에 검사되는 방식을 설명할 수 있다.
> - `Rc`의 순환 참조가 메모리 누수를 일으키는 이유를 알고, `Weak<T>`로 순환을 끊을 수 있다.
> - `Cell`, `OnceCell`, `LazyCell`, `LazyLock` 중 상황에 맞는 것을 고를 수 있다.

5장에서 배운 참조(`&T`, `&mut T`)는 값을 빌리기만 할 뿐 소유하지 않습니다. 그리고 차용 규칙은 컴파일 시간에 검사됩니다. 대부분의 프로그램은 이것으로 충분하지만, 세 가지 상황에서는 한계가 드러납니다.

1. **크기를 컴파일 시간에 알 수 없는 값.** 자기 자신을 포함하는 재귀 타입이나 트레이트 객체.
2. **소유자가 여럿이어야 하는 값.** 그래프의 노드, 여러 곳에서 공유하는 캐시나 설정.
3. **컴파일러가 증명할 수 없지만 실제로는 안전한 변경.** 공유 참조(`&self`)만 받는 인터페이스를 통해 내부 상태를 바꿔야 하는 경우.

**스마트 포인터(smart pointer)** 는 이런 상황을 위한 타입입니다. 포인터처럼 동작하면서(`Deref`), 가리키는 값을 **소유**하고, 추가 기능(참조 카운트, 실행 시간 차용 검사)을 제공하며, 해제될 때 정리 작업을 합니다(`Drop`). 사실 우리는 이미 스마트 포인터를 많이 썼습니다. `String`과 `Vec<T>`도 힙 버퍼를 소유하고 `Deref`를 구현하는 스마트 포인터입니다.

이 장의 도구들은 강력하지만, 5장, 10장, 13장의 설계 관점에서 거듭 말했듯이 **먼저 단순한 소유 구조로 풀 수 있는지 검토한 뒤에** 쓰는 것이 좋습니다. 17.8절에서 그 판단 기준을 정리합니다.

## 17.1 Box와 재귀 타입

`Box<T>`는 가장 단순한 스마트 포인터입니다. 값을 힙에 두고, 스택에는 그 값을 가리키는 포인터 하나만 둡니다. `Box`가 스코프를 벗어나면 힙의 값도 해제됩니다. 소유권 규칙은 일반 값과 똑같습니다. 추가 기능도, 실행 비용도 거의 없습니다.

**예제 17-1** Box와 재귀 타입 (`code/ch17-smart-pointers/examples/ex01_box.rs`)

```rust
//! 예제 17-1: Box와 재귀 타입.
//! 실행: cargo run -p ch17-smart-pointers --example ex01_box

use std::mem::size_of;

// A recursive type needs indirection: Box gives it a known size.
#[derive(Debug)]
enum List {
    Cons(i32, Box<List>),
    Nil,
}

use List::{Cons, Nil};

impl List {
    fn sum(&self) -> i32 {
        match self {
            Cons(v, rest) => v + rest.sum(),
            Nil => 0,
        }
    }
}

// An expression tree: each node owns its children through Box.
#[derive(Debug)]
enum Expr {
    Num(f64),
    Add(Box<Expr>, Box<Expr>),
    Mul(Box<Expr>, Box<Expr>),
    Neg(Box<Expr>),
}

fn eval(e: &Expr) -> f64 {
    match e {
        Expr::Num(n) => *n,
        Expr::Add(a, b) => eval(a) + eval(b),
        Expr::Mul(a, b) => eval(a) * eval(b),
        Expr::Neg(a) => -eval(a),
    }
}

fn main() {
    let list = Cons(1, Box::new(Cons(2, Box::new(Cons(3, Box::new(Nil))))));
    println!("{list:?} sums to {}", list.sum());

    // (2 + 3) * -4
    let e = Expr::Mul(
        Box::new(Expr::Add(Box::new(Expr::Num(2.0)), Box::new(Expr::Num(3.0)))),
        Box::new(Expr::Neg(Box::new(Expr::Num(4.0)))),
    );
    println!("eval = {}", eval(&e));

    // A Box is one pointer on the stack; the value lives on the heap.
    let big = Box::new([0u8; 1_000_000]); // moving `big` copies 8 bytes, not a megabyte
    println!("size_of::<Box<[u8; 1000000]>>() = {}", size_of::<Box<[u8; 1_000_000]>>());
    println!("first byte = {}, len = {}", big[0], big.len());
    println!("size_of::<List>() = {}", size_of::<List>());

    // Box<T> can be moved out of with `*`, unlike other smart pointers.
    let boxed = Box::new(String::from("unboxed"));
    let s: String = *boxed;
    println!("{s}");
}
```

```text
Cons(1, Cons(2, Cons(3, Nil))) sums to 6
eval = -20
size_of::<Box<[u8; 1000000]>>() = 8
first byte = 0, len = 1000000
size_of::<List>() = 16
unboxed
```

`Box`가 필요한 상황은 세 가지입니다.

**재귀 타입.** `enum List { Cons(i32, List), Nil }`은 컴파일되지 않습니다(17.7절 실수 1). 8장에서 배웠듯이 열거형의 크기는 가장 큰 변형의 크기인데, `Cons`가 `List`를 품고 그 `List`가 또 `Cons`를 품으니 크기가 무한해집니다. `Box<List>`로 바꾸면 `Cons`가 품는 것은 크기가 고정된 포인터이므로 문제가 사라집니다. 예제의 `Expr`처럼 트리 구조(구문 트리, 표현식 트리, 파일 시스템 트리)를 표현할 때 늘 쓰는 기법입니다.

**큰 값을 옮길 때.** 4장에서 이동은 값의 바이트를 복사하는 것이라고 했습니다. 1MB 배열을 이동하면 1MB가 복사됩니다. `Box`에 담으면 이동할 때 포인터 8바이트만 복사됩니다. 또한 스택은 크기가 제한되어 있으므로(대개 수 MB), 큰 배열을 스택에 두면 스택 오버플로가 날 수 있습니다.

**트레이트 객체.** 12장의 `Box<dyn Trait>`입니다. 크기를 모르는 `dyn Trait` 값을 힙에 두고 넓은 포인터로 가리킵니다.

`Box`는 다른 스마트 포인터와 달리 `*boxed`로 안의 값을 **이동해 꺼낼 수** 있습니다. `Box`가 언어에 특별히 통합된 타입이기 때문입니다.

> **참고**: `size_of::<List>()`가 16바이트인 것은 8장의 니치 최적화 덕분입니다. `Box`는 null이 될 수 없으므로 `Nil`을 null 포인터로 표현하고, `Cons`는 `i32`(4바이트, 정렬로 8바이트)와 포인터(8바이트)를 담습니다.

## 17.2 Deref와 Drop

스마트 포인터를 스마트 포인터답게 만드는 두 트레이트가 `Deref`와 `Drop`입니다. 직접 만들어 보며 원리를 확인합시다.

**예제 17-2** Deref와 Drop (`code/ch17-smart-pointers/examples/ex02_deref_drop.rs`)

```rust
//! 예제 17-2: Deref와 Drop.
//! 실행: cargo run -p ch17-smart-pointers --example ex02_deref_drop

use std::ops::{Deref, DerefMut};

/// A minimal smart pointer that logs when it is dropped.
struct Tracked<T: std::fmt::Debug> {
    value: T,
    name: &'static str,
}

impl<T: std::fmt::Debug> Tracked<T> {
    fn new(name: &'static str, value: T) -> Self {
        println!("  create {name}");
        Tracked { value, name }
    }
}

impl<T: std::fmt::Debug> Deref for Tracked<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.value
    }
}

impl<T: std::fmt::Debug> DerefMut for Tracked<T> {
    fn deref_mut(&mut self) -> &mut T {
        &mut self.value
    }
}

impl<T: std::fmt::Debug> Drop for Tracked<T> {
    fn drop(&mut self) {
        println!("  drop {} (value = {:?})", self.name, self.value);
    }
}

fn greet(name: &str) -> String {
    format!("hello, {name}")
}

fn main() {
    println!("1) Deref: * and method calls see through the pointer");
    let x = Tracked::new("x", 5);
    println!("  *x + 1 = {}", *x + 1); // *x is *(x.deref())

    println!("2) deref coercion: &Tracked<String> -> &String -> &str");
    let mut name = Tracked::new("name", String::from("ferris"));
    println!("  {}", greet(&name));
    name.push_str("!"); // DerefMut lets us call &mut String methods
    println!("  len via auto-deref = {}", name.len());

    println!("3) early drop with std::mem::drop");
    drop(x);
    println!("  x is gone");

    println!("4) end of main");
}
```

```text
1) Deref: * and method calls see through the pointer
  create x
  *x + 1 = 6
2) deref coercion: &Tracked<String> -> &String -> &str
  create name
  hello, ferris
  len via auto-deref = 7
3) early drop with std::mem::drop
  drop x (value = 5)
  x is gone
4) end of main
  drop name (value = "ferris!")
```

### Deref

`Deref` 트레이트는 `*` 연산자의 동작을 정의합니다. `impl Deref for Tracked<T>`에서 `type Target = T`와 `fn deref(&self) -> &T`를 구현하면, `*x`는 `*(x.deref())`로 펼쳐집니다. `deref`가 참조를 돌려주고 그 참조를 다시 역참조하는 구조이므로, `*x`가 스마트 포인터에서 값을 **이동해 꺼내지는** 않습니다(`Box`는 예외입니다).

`Deref`의 진짜 힘은 **역참조 강제 변환(deref coercion)** 입니다. 함수가 `&str`을 기대하는데 `&Tracked<String>`을 넘기면, 컴파일러는 `Deref`를 따라 `&Tracked<String>` → `&String` → `&str`로 필요한 만큼 자동 변환합니다. 5장에서 `&String`이 `&str`로 바뀌던 것, 10장에서 `Vec`이 슬라이스 메서드를 쓸 수 있던 것, 12장의 뉴타입이 안쪽 타입의 메서드를 쓰던 것이 모두 이 기능입니다. 변환은 컴파일 시간에 결정되므로 실행 비용이 없습니다.

`DerefMut`을 함께 구현하면 가변 참조에도 같은 일이 일어납니다. `name.push_str("!")`이 `Tracked<String>`을 통해 `String::push_str`을 호출할 수 있는 이유입니다.

> **주의**: `Deref`는 **포인터처럼 동작하는 타입**을 위한 것입니다. 상속을 흉내 내려고 `Deref`를 쓰는 것(예: `struct Admin { user: User }`에 `Deref<Target = User>`를 구현)은 안티패턴으로 여겨집니다. 메서드가 어디서 오는지 불분명해지고, 12장에서 말했듯이 뉴타입이 지키려던 불변 조건을 우회하게 만들 수 있습니다.

### Drop

4장에서 `Drop`으로 해제 시점을 관찰했습니다. 스마트 포인터에서 `Drop`은 **자원을 정리하는 곳**입니다. `Box`는 힙 메모리를 해제하고, `Rc`는 참조 카운트를 줄이며, 18장의 `MutexGuard`는 잠금을 풉니다. 4장에서 말한 RAII의 실체가 바로 이 `Drop` 구현들입니다.

`Drop::drop`은 직접 호출할 수 없고, 일찍 해제하려면 `std::mem::drop`을 씁니다(4장). 예제에서 `drop(x)`가 `x`를 즉시 해제한 반면, `name`은 `main`이 끝날 때 해제되었습니다.

## 17.3 Rc와 공유 소유

4장의 소유권 규칙 2는 "소유자는 하나뿐"이었습니다. 그런데 하나의 값을 여러 곳이 소유해야 하는 경우가 있습니다. 그래프에서 여러 간선이 같은 노드를 가리키거나, 여러 객체가 같은 설정을 공유하는 경우입니다. 이때 누가 "마지막 소유자"가 되어 값을 해제할지는 실행 중에야 알 수 있습니다.

`Rc<T>`(Reference Counted)는 **참조 카운트**로 이 문제를 풉니다. `Rc::clone`은 값을 복제하지 않고 카운트만 1 늘린 새 포인터를 만들고, 각 `Rc`가 해제될 때 카운트가 1 줄며, 카운트가 0이 되면 값이 해제됩니다.

**예제 17-3** Rc로 공유 소유하기 (`code/ch17-smart-pointers/examples/ex03_rc.rs`)

```rust
//! 예제 17-3: Rc로 공유 소유하기.
//! 실행: cargo run -p ch17-smart-pointers --example ex03_rc

use std::rc::Rc;

#[derive(Debug)]
enum List {
    Cons(i32, Rc<List>),
    Nil,
}

use List::{Cons, Nil};

fn sum(list: &List) -> i32 {
    match list {
        Cons(v, rest) => v + sum(rest),
        Nil => 0,
    }
}

#[derive(Debug)]
struct Texture {
    name: String,
    bytes: usize,
}

#[derive(Debug)]
struct Sprite {
    position: (i32, i32),
    texture: Rc<Texture>, // many sprites can share one texture
}

fn main() {
    // Two lists that share a tail: a -> 5 -> 10 -> Nil; b -> 3 -> (a); c -> 4 -> (a)
    let a = Rc::new(Cons(5, Rc::new(Cons(10, Rc::new(Nil)))));
    println!("count after creating a = {}", Rc::strong_count(&a));
    let b = Cons(3, Rc::clone(&a));
    println!("count after creating b = {}", Rc::strong_count(&a));
    {
        let c = Cons(4, Rc::clone(&a));
        println!("count after creating c = {}", Rc::strong_count(&a));
        println!("c = {c:?}");
    }
    println!("count after c goes out of scope = {}", Rc::strong_count(&a));
    println!("b = {b:?}, sum = {}", sum(&b));

    // Shared, read-only resources
    let grass = Rc::new(Texture { name: String::from("grass.png"), bytes: 4096 });
    let sprites: Vec<Sprite> = (0..3)
        .map(|i| Sprite { position: (i * 16, 0), texture: Rc::clone(&grass) })
        .collect();
    println!(
        "{} sprites share {:?} ({} bytes, {} owners)",
        sprites.len(),
        grass.name,
        grass.bytes,
        Rc::strong_count(&grass)
    );
    println!("same allocation: {}", Rc::ptr_eq(&sprites[0].texture, &sprites[2].texture));
    println!("first sprite at {:?}", sprites[0].position);
}
```

```text
count after creating a = 1
count after creating b = 2
count after creating c = 3
c = Cons(4, Cons(5, Cons(10, Nil)))
count after c goes out of scope = 2
b = Cons(3, Cons(5, Cons(10, Nil))), sum = 18
3 sprites share "grass.png" (4096 bytes, 4 owners)
same allocation: true
first sprite at (0, 0)
```

```text
   b ──▶ Cons(3, ─┐
                  ├──▶ a: Rc ──▶ [strong: 3] Cons(5, ──▶ Cons(10, ──▶ Nil)
   c ──▶ Cons(4, ─┘
```

몇 가지 중요한 점이 있습니다.

**`Rc::clone(&a)`라고 쓰는 관례.** `a.clone()`도 같은 일을 하지만, `Rc::clone`이라고 쓰면 깊은 복제가 아니라 카운트 증가라는 것이 코드에서 분명히 드러납니다. 4장에서 말한 "`clone()`을 보면 비용을 의심하라"는 습관에서 이 경우를 쉽게 구분할 수 있습니다.

**`Rc`는 읽기 전용입니다.** `Rc<T>`는 `Deref`만 구현하고 `DerefMut`은 구현하지 않습니다. 여러 소유자가 동시에 가변 참조를 얻으면 5장의 "공유 XOR 가변" 규칙이 깨지기 때문입니다. `Rc` 안의 값을 바꾸려 하면 컴파일 오류가 납니다(17.7절 실수 2). 공유하면서 바꿔야 한다면 다음 절의 `RefCell`과 함께 씁니다.

**`Rc`는 단일 스레드용입니다.** 참조 카운트를 원자적이지 않은 일반 정수로 바꾸므로 빠르지만, 여러 스레드가 동시에 카운트를 바꾸면 데이터 경쟁이 됩니다. 그래서 `Rc`는 다른 스레드로 보낼 수 없고(17.7절 실수 4), 다중 스레드에서는 18장의 `Arc`를 씁니다.

**비용.** `Rc::new`는 값과 두 카운트(strong, weak)를 함께 힙에 할당합니다. `Rc::clone`과 해제는 카운트를 바꾸는 정수 연산 하나입니다. `Rc::ptr_eq`는 두 `Rc`가 같은 할당을 가리키는지 비교합니다.

## 17.4 RefCell과 내부 가변성

5장의 차용 규칙은 **컴파일 시간에** 검사됩니다. 검사는 보수적이어서, 실제로는 안전하지만 컴파일러가 증명할 수 없는 코드도 거부합니다. 대표적인 경우가 "공유 참조를 통해 내부 상태를 바꿔야 하는" 상황입니다.

`RefCell<T>`는 차용 규칙의 검사를 **실행 시간으로** 옮깁니다. `RefCell`의 `borrow()`는 공유 차용을, `borrow_mut()`는 가변 차용을 얻으며, 이때 `RefCell`은 내부의 카운터로 현재 차용 상태를 추적합니다. 규칙을 어기면, 즉 이미 빌려준 상태에서 `borrow_mut()`을 호출하면 **패닉**합니다. 이렇게 `&T`를 통해 값을 바꿀 수 있게 하는 것을 **내부 가변성(interior mutability)** 이라고 부릅니다.

**예제 17-4** RefCell과 내부 가변성 (`code/ch17-smart-pointers/examples/ex04_refcell.rs`)

```rust
//! 예제 17-4: RefCell과 내부 가변성.
//! 실행: cargo run -p ch17-smart-pointers --example ex04_refcell

use std::cell::RefCell;
use std::rc::Rc;

/// An interface whose method takes &self, as many callback-style APIs do.
trait Messenger {
    fn send(&self, msg: &str);
}

/// A test double that must record messages even though `send` takes &self.
struct RecordingMessenger {
    sent: RefCell<Vec<String>>,
}

impl Messenger for RecordingMessenger {
    fn send(&self, msg: &str) {
        self.sent.borrow_mut().push(msg.to_string()); // mutate through &self
    }
}

fn warn_if_over_quota(m: &dyn Messenger, used: u32, quota: u32) {
    if used * 100 / quota >= 90 {
        m.send(&format!("warning: {used}/{quota} used"));
    }
}

#[derive(Debug)]
struct Account {
    owner: String,
    balance: i64,
}

fn main() {
    // 1) Interior mutability behind &self
    let rec = RecordingMessenger { sent: RefCell::new(Vec::new()) };
    warn_if_over_quota(&rec, 50, 100);
    warn_if_over_quota(&rec, 95, 100);
    println!("recorded: {:?}", rec.sent.borrow());

    // 2) The borrow rules are checked at run time.
    let cell = RefCell::new(5);
    {
        let r1 = cell.borrow();
        let r2 = cell.borrow(); // many shared borrows: fine
        println!("r1 = {r1}, r2 = {r2}, try_borrow_mut while reading: {:?}", cell.try_borrow_mut().is_ok());
    } // r1, r2 dropped here
    *cell.borrow_mut() += 1;
    println!("after borrow_mut: {}", cell.borrow());

    // 3) Rc<RefCell<T>>: shared *and* mutable
    let joint = Rc::new(RefCell::new(Account { owner: String::from("ann & bob"), balance: 100 }));
    let ann = Rc::clone(&joint);
    let bob = Rc::clone(&joint);
    ann.borrow_mut().balance -= 30;
    bob.borrow_mut().balance += 50;
    let acc = joint.borrow();
    println!("{}: balance {} (owners: {})", acc.owner, acc.balance, Rc::strong_count(&joint));
}
```

```text
recorded: ["warning: 95/100 used"]
r1 = 5, r2 = 5, try_borrow_mut while reading: false
after borrow_mut: 6
ann & bob: balance 120 (owners: 3)
```

**`&self` 인터페이스 뒤의 상태.** `Messenger::send`는 `&self`를 받습니다. 메시지를 보내는 일이 객체의 상태를 바꾸지 않는다고 설계했기 때문입니다. 그런데 테스트에서는 보낸 메시지를 기록해야 합니다. 트레이트의 시그니처를 `&mut self`로 바꾸면 모든 구현과 호출하는 코드가 영향을 받습니다. `RecordingMessenger`는 기록용 벡터를 `RefCell`에 담아 `&self`로도 기록할 수 있게 합니다. 14장 실수 1과 비교해 보십시오. 그때는 트레이트를 `&mut self`로 고쳤지만, 트레이트를 바꿀 수 없는 상황이라면 `RefCell`이 답입니다.

**실행 시간 검사.** `borrow()`와 `borrow_mut()`는 일반 참조 대신 `Ref<T>`와 `RefMut<T>`라는 가드(guard)를 돌려줍니다. 가드는 `Deref`로 안의 값에 접근하게 해 주고, 해제될 때(`Drop`) 차용 카운터를 되돌립니다. 예제의 블록 안에서는 공유 차용이 두 개 살아 있으므로 `try_borrow_mut()`이 실패합니다. 패닉 대신 `Result`를 돌려주는 `try_` 버전은 차용 충돌이 정상적으로 일어날 수 있는 경우에 씁니다.

**`Rc<RefCell<T>>`.** `Rc`는 공유를, `RefCell`은 가변을 줍니다. 둘을 조합하면 "여러 소유자가 함께 바꿀 수 있는 값"이 됩니다. 예제의 공동 계좌가 그 예이며, 15장 연습 문제 4에서 두 클로저가 하나의 로그를 공유한 것도 이 조합이었습니다. 다만 이 조합은 Rust의 컴파일 시간 보장을 상당 부분 포기하는 것이므로 신중하게 쓰십시오(17.8절).

| | `&mut T` | `RefCell<T>` |
|---|---|---|
| 차용 규칙 검사 | 컴파일 시간 | 실행 시간 |
| 규칙 위반 시 | 컴파일 오류 | 패닉(`try_`는 `Err`) |
| 비용 | 없음 | 차용 카운터 증감 |
| 스레드 | 보낼 수 있음 | 한 스레드 안에서만 공유(`Sync` 아님) |

`RefCell`의 다중 스레드 버전은 18장의 `Mutex`와 `RwLock`입니다. 규칙 위반 시 패닉하는 대신 다른 스레드가 차용을 끝낼 때까지 **기다린다**는 점이 다릅니다.

## 17.5 Weak로 순환 끊기

`Rc`는 참조 카운트가 0이 될 때 값을 해제합니다. 그런데 두 값이 서로를 `Rc`로 가리키면 어떻게 될까요? 각자의 카운트가 서로 때문에 절대 0이 되지 않으므로, 둘 다 영원히 해제되지 않습니다. **메모리 누수**입니다.

**예제 17-5** 순환 참조와 Weak (`code/ch17-smart-pointers/examples/ex05_weak.rs`)

```rust
//! 예제 17-5: 순환 참조와 Weak.
//! 실행: cargo run -p ch17-smart-pointers --example ex05_weak

use std::cell::RefCell;
use std::rc::{Rc, Weak};

#[derive(Debug)]
struct Node {
    name: String,
    parent: RefCell<Weak<Node>>,      // does not keep the parent alive
    children: RefCell<Vec<Rc<Node>>>, // keeps the children alive
}

impl Node {
    fn new(name: &str) -> Rc<Node> {
        Rc::new(Node { name: name.to_string(), parent: RefCell::new(Weak::new()), children: RefCell::new(vec![]) })
    }
}

impl Drop for Node {
    fn drop(&mut self) {
        println!("  drop node {}", self.name);
    }
}

fn add_child(parent: &Rc<Node>, child: &Rc<Node>) {
    *child.parent.borrow_mut() = Rc::downgrade(parent);
    parent.children.borrow_mut().push(Rc::clone(child));
}

fn path(node: &Rc<Node>) -> String {
    let mut names = vec![node.name.clone()];
    let mut current = node.parent.borrow().upgrade();
    while let Some(p) = current {
        names.push(p.name.clone());
        current = p.parent.borrow().upgrade();
    }
    names.reverse();
    names.join("/")
}

/// A node type that uses strong references in both directions: a leak.
struct Leaky {
    other: RefCell<Option<Rc<Leaky>>>,
}

impl Drop for Leaky {
    fn drop(&mut self) {
        println!("  drop Leaky (never printed for the cycle)");
    }
}

fn main() {
    println!("1) a tree with Weak parent links");
    {
        let root = Node::new("root");
        let docs = Node::new("docs");
        let file = Node::new("guide.md");
        add_child(&root, &docs);
        add_child(&docs, &file);
        println!("  path = {}", path(&file));
        println!(
            "  docs: strong = {}, weak = {}",
            Rc::strong_count(&docs),
            Rc::weak_count(&docs)
        );
    }
    println!("  (the whole tree was freed)");

    println!("2) a weak reference does not keep its target alive");
    let weak = {
        let temp = Node::new("temp");
        Rc::downgrade(&temp)
    };
    println!("  upgrade after drop = {:?}", weak.upgrade().map(|n| n.name.clone()));

    println!("3) a strong cycle leaks");
    {
        let a = Rc::new(Leaky { other: RefCell::new(None) });
        let b = Rc::new(Leaky { other: RefCell::new(Some(Rc::clone(&a))) });
        *a.other.borrow_mut() = Some(Rc::clone(&b));
        println!("  a strong = {}, b strong = {}", Rc::strong_count(&a), Rc::strong_count(&b));
    }
    println!("  end of scope: neither Leaky was dropped");
}
```

```text
1) a tree with Weak parent links
  path = root/docs/guide.md
  docs: strong = 2, weak = 1
  drop node root
  drop node docs
  drop node guide.md
  (the whole tree was freed)
2) a weak reference does not keep its target alive
  drop node temp
  upgrade after drop = None
3) a strong cycle leaks
  a strong = 2, b strong = 2
  end of scope: neither Leaky was dropped
```

예제의 3번이 순환 참조의 누수를 보여 줍니다. `a`와 `b`가 서로를 가리키므로, 스코프가 끝나 지역 변수 `a`, `b`가 해제되어도 카운트는 2에서 1로 줄 뿐입니다. `Drop`의 메시지가 출력되지 않았습니다.

> **주의**: 메모리 누수는 Rust의 **안전성 보장 범위 밖**입니다. 해제 후 사용이나 이중 해제와 달리, 누수는 메모리를 낭비할 뿐 정의되지 않은 동작을 일으키지 않으므로 안전한 코드에서도 일어날 수 있습니다. `std::mem::forget`과 `Box::leak`(13장)이 안전한 함수인 이유이기도 합니다. Rust는 누수를 막아 주지 않으니, `Rc` 순환은 설계로 피해야 합니다.

**`Weak<T>`** 는 순환을 끊는 도구입니다. `Rc::downgrade(&rc)`로 만드는 **약한 참조**는 weak 카운트만 늘리고 strong 카운트는 늘리지 않습니다. 값은 strong 카운트가 0이 되면 해제되며, weak 참조가 남아 있어도 상관없습니다. 그래서 `Weak`로 값에 접근하려면 `upgrade()`를 호출해 `Option<Rc<T>>`를 얻어야 합니다. 값이 이미 해제되었다면 `None`입니다(예제의 2번).

트리 구조가 대표적인 쓰임새입니다. **부모는 자식을 소유하고(`Rc`), 자식은 부모를 참조만 합니다(`Weak`).** 부모가 사라지면 자식도 사라져야 하지만, 자식이 부모를 살려 두어서는 안 되기 때문입니다. 예제 1번에서 트리의 루트가 스코프를 벗어나자 모든 노드가 해제되었습니다. 해제 순서를 보면 부모가 먼저 해제되고(`root`), 그 `Drop` 과정에서 자식 목록이 해제되며 자식들이 차례로 해제됩니다.

필드 타입 `RefCell<Weak<Node>>`과 `RefCell<Vec<Rc<Node>>>`에 주목하십시오. 노드는 `Rc`로 공유되므로 `&Node`만 얻을 수 있는데, 부모와 자식 링크는 노드를 만든 **뒤에** 연결해야 합니다. 그래서 링크를 `RefCell`에 담아 내부 가변성으로 바꿉니다. `Rc<RefCell<...>>`과 `Weak`의 조합이 Rust에서 양방향 링크를 가진 그래프를 만드는 표준 방식입니다.

## 17.6 Cell, OnceCell, LazyCell

`RefCell` 외에도 내부 가변성을 주는 타입이 몇 가지 더 있습니다. 각각 더 좁은 용도에 맞춰 더 가볍습니다.

**예제 17-6** Cell, OnceCell, LazyCell, 그리고 스레드 간 버전 (`code/ch17-smart-pointers/examples/ex06_cells.rs`)

```rust
//! 예제 17-6: Cell, OnceCell, LazyCell, 그리고 스레드 간 버전.
//! 실행: cargo run -p ch17-smart-pointers --example ex06_cells

use std::cell::{Cell, LazyCell, OnceCell};
use std::collections::HashMap;
use std::sync::LazyLock;

struct Widget {
    id: u32,
    clicks: Cell<u32>,           // Copy value, mutated through &self
    label: OnceCell<String>,     // computed at most once, on first use
}

impl Widget {
    fn click(&self) {
        self.clicks.set(self.clicks.get() + 1);
    }

    fn label(&self) -> &str {
        self.label.get_or_init(|| {
            println!("  (computing label for widget {})", self.id);
            format!("widget-{:03}", self.id)
        })
    }
}

// A global, lazily built, read-only table. LazyLock is the thread-safe version.
static UNITS: LazyLock<HashMap<&'static str, f64>> = LazyLock::new(|| {
    println!("  (building unit table)");
    HashMap::from([("km", 1000.0), ("m", 1.0), ("cm", 0.01)])
});

fn main() {
    let w = Widget { id: 7, clicks: Cell::new(0), label: OnceCell::new() };
    w.click();
    w.click();
    println!("clicks = {}", w.clicks.get());
    println!("label = {}", w.label());
    println!("label again = {}", w.label()); // not recomputed

    let lazy = LazyCell::new(|| {
        println!("  (expensive init)");
        42
    });
    println!("before first use");
    println!("value = {}, again = {}", *lazy, *lazy);

    println!("2.5 km = {} m", 2.5 * UNITS["km"]);
    println!("30 cm = {} m", 30.0 * UNITS["cm"]);
}
```

```text
clicks = 2
  (computing label for widget 7)
label = widget-007
label again = widget-007
before first use
  (expensive init)
value = 42, again = 42
  (building unit table)
2.5 km = 2500 m
30 cm = 0.3 m
```

| 타입 | 할 수 있는 일 | 비용 | 쓰는 곳 |
|---|---|---|---|
| `Cell<T>` | 값을 통째로 넣고(`set`) 꺼내기(`get`, `T: Copy`일 때) | 없음 | 카운터, 플래그 |
| `RefCell<T>` | 내부를 빌리기(`borrow`, `borrow_mut`) | 차용 카운터 | 컬렉션, 복잡한 상태 |
| `OnceCell<T>` | 한 번만 초기화(`get_or_init`), 이후 읽기 | 거의 없음 | 지연 계산되는 필드 |
| `LazyCell<T>` | 처음 접근할 때 정해진 함수로 초기화 | 거의 없음 | 지연 초기화되는 지역 값(1.80) |
| `OnceLock<T>`, `LazyLock<T>` | 위의 두 가지의 스레드 안전 버전 | 동기화 | 전역(`static`) 값(1.70, 1.80) |

**`Cell<T>`** 은 참조를 빌려주지 않습니다. 값을 통째로 넣고 빼기만 하므로 차용 충돌이 원리적으로 불가능하고, 그래서 검사 비용도 없습니다. 대신 `get`은 값을 복사해서 돌려주므로 `T: Copy`일 때만 쓸 수 있습니다(17.7절 실수 3). `Copy`가 아닌 값은 `replace`나 `take`로 꺼냅니다. 예제의 클릭 수처럼 `&self` 메서드에서 작은 값을 갱신할 때 가장 적합합니다.

**`OnceCell<T>`** 은 처음 접근할 때 한 번만 값을 계산합니다. `get_or_init`이 돌려주는 참조는 `&self`의 라이프타임을 가지므로, `label(&self) -> &str`처럼 계산된 값을 빌려줄 수 있습니다. `RefCell`로는 가드를 반환해야 해서 이렇게 할 수 없습니다.

**`LazyCell<T>`** 과 **`LazyLock<T>`** 은 초기화 함수를 생성할 때 미리 정해 둔다는 점이 `OnceCell`과 다릅니다. 처음 역참조할 때 자동으로 초기화됩니다. 특히 `LazyLock`은 2장에서 "전역 가변 상태가 필요하면 나중에 다룬다"고 했던 문제의 표준 해법 중 하나입니다. `static UNITS: LazyLock<HashMap<...>>`처럼 실행 중에 만들어야 하는 전역 값을, 여러 스레드에서 안전하게, 처음 쓸 때 한 번만 만듭니다. 예전에는 `lazy_static`이나 `once_cell` 크레이트가 하던 일이 Rust 1.80부터 표준 라이브러리에 들어왔습니다.

## 17.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch17-smart-pointers/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 재귀 타입에 간접 참조가 없음 (E0072)

```rust,compile_fail
enum List {
    Cons(i32, List),
    Nil,
}
```

```text
error[E0072]: recursive type `List` has infinite size
 --> src/lib.rs:1:1
  |
1 | enum List {
  | ^^^^^^^^^
2 |     Cons(i32, List),
  |               ---- recursive without indirection
  |
help: insert some indirection (e.g., a `Box`, `Rc`, or `&`) to break the cycle
  |
2 |     Cons(i32, Box<List>),
  |               ++++    +
```

17.1절의 설명 그대로입니다. "간접 참조(indirection)"는 값을 직접 담는 대신 포인터로 가리키는 것을 말합니다. 소유해야 하면 `Box`, 공유해야 하면 `Rc`, 빌리기만 하면 `&`를 씁니다.

### 실수 2: Rc 안의 값을 수정 (E0596)

```rust,compile_fail
use std::rc::Rc;

fn main() {
    let shared = Rc::new(vec![1, 2, 3]);
    shared.push(4);
}
```

```text
error[E0596]: cannot borrow data in an `Rc` as mutable
 --> src/main.rs:5:5
  |
5 |     shared.push(4);
  |     ^^^^^^ cannot borrow as mutable
  |
  = help: trait `DerefMut` is required to modify through a dereference, but it is not implemented for `Rc<Vec<i32>>`
```

`Rc`는 `DerefMut`을 구현하지 않으므로 안의 값을 가변으로 빌릴 수 없습니다. 28장에서 `Pin`이 `DerefMut`을 조건부로만 구현해 이동을 막았던 것과 같은 방식입니다. 공유하면서 수정해야 한다면 `Rc<RefCell<Vec<i32>>>`로 바꾸고 `shared.borrow_mut().push(4)`라고 씁니다. 소유자가 하나뿐이라는 것을 안다면 `Rc::get_mut(&mut shared)`가 `Option<&mut T>`를 돌려주고, `Rc::make_mut`은 필요하면 값을 복제해 가변 참조를 만들어 줍니다(쓸 때 복제, 10장의 `Cow`와 같은 발상).

### 실수 3: Cell에서 Copy가 아닌 값을 get (E0599)

```rust,compile_fail
use std::cell::Cell;

fn main() {
    let c = Cell::new(String::from("x"));
    let s = c.get();
}
```

```text
error[E0599]: the method `get` exists for struct `Cell<String>`, but its trait bounds were not satisfied
 --> src/main.rs:5:15
  |
5 |     let s = c.get();
  |               ^^^
  |
  = note: the following trait bounds were not satisfied:
          `String: Copy`
```

10장 실수 4와 같은 구조의 메시지입니다. `get`은 `T: Copy`인 `impl` 블록에만 정의되어 있습니다. `Cell<String>`에서 값을 꺼내려면 `c.take()`(빈 문자열을 남김)나 `c.replace(new)`를 쓰고, 내용을 빌려 읽어야 한다면 `RefCell`이 맞는 도구입니다.

### 실수 4: Rc를 다른 스레드로 보냄 (E0277)

```rust,compile_fail
use std::rc::Rc;

fn main() {
    let data = Rc::new(5);
    std::thread::spawn(move || println!("{data}"));
}
```

```text
error[E0277]: `Rc<i32>` cannot be sent between threads safely
 --> src/main.rs:5:24
  |
5 |     std::thread::spawn(move || println!("{data}"));
  |     ------------------ -------^^^^^^^^^^^^^^^^^^^
  |     |                  |
  |     |                  `Rc<i32>` cannot be sent between threads safely
  |     |                  within this `{closure@src/main.rs:5:24: 5:31}`
  |     required by a bound introduced by this call
  |
  = help: within `{closure@src/main.rs:5:24: 5:31}`, the trait `Send` is not implemented for `Rc<i32>`
note: required because it's used within this closure
```

17.3절에서 말한 `Rc`의 단일 스레드 제약이 **타입 시스템으로** 강제되는 모습입니다. `Rc`는 `Send` 트레이트를 구현하지 않으므로, `Rc`를 캡처한 클로저도 `Send`가 아니고, `spawn`은 `Send` 클로저만 받습니다. `note`가 이 사슬을 따라 설명합니다. 다른 언어에서는 이런 실수가 드물게 재현되는 경쟁 조건 버그가 되지만, Rust에서는 컴파일 오류입니다. 해결책은 `Arc`이며, 다음 장에서 `Send`, `Sync`와 함께 자세히 다룹니다.

### 실수 5(실행 시간): RefCell을 두 번 가변으로 빌림

```rust,should_panic
use std::cell::RefCell;

fn main() {
    let cell = RefCell::new(vec![1]);
    let first = cell.borrow_mut();
    let second = cell.borrow_mut();
    # drop((first, second));
}
```

```text
thread 'main' panicked at src/main.rs:6:23:
RefCell already borrowed
```

이 코드는 컴파일되지만 실행하면 패닉합니다. 5장의 차용 규칙을 `&mut`로 어겼다면 컴파일 오류였을 실수가, `RefCell`에서는 실행 시간 오류가 됩니다. 이것이 `RefCell`이 치르는 대가입니다. 특히 위험한 것은 차용 가드가 **생각보다 오래 사는** 경우입니다.

```rust,ignore
// The guard from borrow() lives until the end of the whole `if let` statement...
if let Some(first) = cell.borrow().first() {
    cell.borrow_mut().push(*first); // ...so this panics
}
```

`RefCell`을 쓸 때는 **차용을 가능한 한 짧게** 유지하십시오. 필요한 값을 복사해 꺼낸 뒤 가드를 바로 놓아 주고(`let first = cell.borrow().first().copied();`), 가드를 쥔 채로 다른 함수를 호출하지 마십시오. 그 함수가 같은 `RefCell`을 빌릴 수 있기 때문입니다. 연습 문제 4의 캐시가 이 원칙을 따릅니다.

## 17.8 설계 관점: 스마트 포인터를 고르는 법

스마트 포인터는 5장의 정적 규칙으로 표현할 수 없는 소유 구조를 표현하게 해 줍니다. 그만큼 컴파일러의 보장을 일부 내려놓는 것이기도 합니다. 다음 순서로 판단하십시오.

| 필요한 것 | 도구 | 포기하는 것 |
|---|---|---|
| 단일 소유, 힙에 두기 | `Box<T>` | 거의 없음 |
| 공유 소유, 읽기 전용 | `Rc<T>` (`Arc<T>`) | 해제 시점의 정적 예측 |
| `&self`로 작은 값 갱신 | `Cell<T>` (원자적 타입) | 거의 없음 |
| `&self`로 복잡한 상태 갱신 | `RefCell<T>` (`Mutex<T>`) | 차용 규칙의 컴파일 시간 검사 |
| 공유 소유 + 갱신 | `Rc<RefCell<T>>` (`Arc<Mutex<T>>`) | 위의 두 가지 모두 |
| 순환이 있는 그래프 | `Rc` + `Weak` | 누수 방지를 설계로 책임져야 함 |

괄호 안은 다음 장에서 배울 다중 스레드 버전입니다.

**`Rc<RefCell<T>>`는 마지막 수단으로.** 다른 언어에서 온 개발자는 객체 그래프를 그대로 옮기려고 모든 것을 `Rc<RefCell<T>>`로 감싸기 쉽습니다. 그러면 컴파일러가 잡아 주던 차용 오류가 실행 시간 패닉이 되고, 누가 언제 무엇을 바꾸는지 추적하기 어려워집니다. 먼저 다음을 시도하십시오.

- **소유 구조를 트리로.** 대부분의 데이터는 부모가 자식을 소유하는 트리로 표현할 수 있습니다. `Box`나 `Vec`으로 충분합니다(연습 문제 1).
- **인덱스로 연결하기.** 5장, 10장, 13장에서 거듭 말한 방식입니다. 모든 노드를 `Vec<Node>`에 두고, 간선은 인덱스(`usize`)로 표현합니다. 이것을 흔히 **아레나(arena)** 패턴이라고 부르며, 컴파일러, 게임 엔진, 그래프 라이브러리에서 널리 쓰입니다. `Rc`의 카운트 비용도, `RefCell`의 패닉 위험도, 순환 누수도 없습니다.
- **변경을 한 곳에서.** 여러 곳이 같은 상태를 바꿔야 한다면, 상태를 한 소유자에게 두고 변경 요청을 그 소유자에게 보내는 구조(메시지, 명령)를 고려하십시오. 다음 장의 채널이 이 생각을 스레드로 확장합니다.

**그래도 쓸 곳은 있습니다.** 콜백과 이벤트 처리기(15장 연습 문제 4), GUI 위젯 트리, 테스트 더블(예제 17-4), 진짜로 공유되는 불변 자원(예제 17-3의 텍스처), 캐시(연습 문제 4)는 스마트 포인터가 자연스러운 곳입니다. 핵심은 **왜 이 도구가 필요한지 말할 수 있을 때** 쓰는 것입니다.

## 요약

- 스마트 포인터는 값을 소유하고, `Deref`로 포인터처럼 동작하며, `Drop`으로 해제 시 정리한다. `String`과 `Vec`도 스마트 포인터다.
- `Box<T>`는 값을 힙에 둔다. 재귀 타입, 큰 값의 저렴한 이동, 트레이트 객체에 쓴다. `*box`로 값을 꺼낼 수 있다.
- `Deref`는 `*`의 동작과 역참조 강제 변환(`&Box<String>` → `&String` → `&str`)을 정의한다. 상속 흉내에 쓰지 않는다.
- `Rc<T>`는 참조 카운트로 공유 소유를 제공한다. `Rc::clone`은 카운트만 늘린다. 안의 값은 읽기 전용이며, 단일 스레드에서만 쓸 수 있다.
- `RefCell<T>`는 차용 규칙을 실행 시간에 검사해 `&T`로 값을 바꾸게 해 준다(내부 가변성). 위반하면 패닉한다. 차용 가드는 짧게 유지한다.
- `Rc`의 순환은 메모리 누수를 일으킨다. 누수는 안전성 보장 밖이다. `Weak<T>`는 strong 카운트를 늘리지 않으며 `upgrade()`로 접근한다. 트리에서는 부모→자식은 `Rc`, 자식→부모는 `Weak`.
- `Cell<T>`는 `Copy` 값의 넣고 빼기, `OnceCell`과 `LazyCell`은 한 번만 하는 초기화, `OnceLock`과 `LazyLock`은 그 스레드 안전 버전이다.
- `Rc<RefCell<T>>`보다 트리 구조, 인덱스 기반 아레나, 단일 소유자 설계를 먼저 고려한다.

## 퀴즈

**문제 1.** 다음 코드는 무엇을 출력할까요?

```rust,ignore
use std::rc::Rc;

fn main() {
    let a = Rc::new(String::from("x"));
    let b = Rc::clone(&a);
    {
        let c = Rc::clone(&b);
        println!("{}", Rc::strong_count(&c));
    }
    drop(a);
    println!("{}", Rc::strong_count(&b));
}
```

<details>
<summary>정답 보기</summary>

**3과 1**입니다. `a`, `b`, `c` 세 포인터가 같은 값을 가리킬 때 카운트는 3이고, `c`가 블록에서 해제되고 `a`가 `drop`된 뒤에는 `b` 하나만 남습니다. 값은 `b`가 해제될 때 함께 해제됩니다.

</details>

**문제 2.** 다음 코드는 컴파일될까요? 실행하면 어떻게 될까요?

```rust,ignore
use std::cell::RefCell;

fn main() {
    let v = RefCell::new(vec![1, 2, 3]);
    let len = v.borrow().len();
    v.borrow_mut().push(len as i32);
    println!("{:?}", v.borrow());
}
```

<details>
<summary>정답 보기</summary>

**컴파일되고 `[1, 2, 3, 3]`을 출력합니다.** `v.borrow().len()`의 가드는 그 문장이 끝날 때 해제되므로(4장의 임시 값 규칙), 다음 줄의 `borrow_mut()`과 충돌하지 않습니다. 길이를 `len`에 복사해 두었기 때문에 가능한 일입니다.

</details>

**문제 3.** 다음 중 `&self` 메서드 안에서 필드를 바꿀 수 **없는** 필드 타입은 무엇일까요?

1. `Cell<u32>`
2. `RefCell<Vec<String>>`
3. `Rc<Vec<String>>`
4. `OnceCell<String>` (처음 한 번)

<details>
<summary>정답 보기</summary>

**3번**입니다. `Rc`는 공유 소유를 줄 뿐 내부 가변성을 주지 않습니다. 1, 2번은 내부 가변성 타입이고, 4번은 첫 초기화를 `&self`로 할 수 있습니다.

</details>

**문제 4.** 트리에서 자식이 부모를 `Rc`로 가리키면 어떤 문제가 생길까요?

<details>
<summary>정답 보기</summary>

부모는 자식을 `Rc`로, 자식은 부모를 `Rc`로 가리키는 순환이 생겨, 트리 전체가 더 이상 쓰이지 않아도 서로의 strong 카운트가 0이 되지 않으므로 **메모리가 해제되지 않습니다**(누수). 자식에서 부모로 가는 링크는 `Weak`여야 합니다.

</details>

**문제 5.** `Box<T>`, `Rc<T>`, `RefCell<T>` 중 다른 스레드로 보낼 수 **없는** 것은 무엇일까요? (`T`는 `String`이라고 합시다.)

<details>
<summary>정답 보기</summary>

**`Rc<String>`** 입니다. `Rc`는 원자적이지 않은 참조 카운트를 쓰므로 `Send`가 아닙니다. `Box<String>`과 `RefCell<String>`은 소유한 값을 통째로 다른 스레드로 **옮기는** 것이므로 `Send`입니다. 다만 `RefCell`은 여러 스레드가 **공유**할 수는 없습니다(`Sync`가 아님). 이 구분은 다음 장의 주제입니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch17-smart-pointers/src/solutions.rs`에 있습니다.

### 연습 문제 1: 이진 탐색 트리

`Option<Box<Node>>`로 자식을 가리키는 이진 탐색 트리 `Bst`를 만드십시오. `insert`(이미 있으면 `false`), `contains`, `len`, `to_sorted_vec`(중위 순회), `height`를 구현하십시오. `insert`와 `contains`는 재귀 없이 반복문으로 작성해 보십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn insert(&mut self, value: i32) -> bool {
    let mut slot = &mut self.root;
    while let Some(node) = slot {
        if value == node.value {
            return false;
        }
        slot = if value < node.value { &mut node.left } else { &mut node.right };
    }
    *slot = Some(Box::new(BstNode { value, left: None, right: None }));
    self.len += 1;
    true
}
```

`insert`의 핵심은 `slot: &mut Option<Box<BstNode>>`, 즉 "새 노드가 들어갈 **자리**를 가리키는 가변 참조"를 따라 내려가는 것입니다. 빈 자리(`None`)를 만나면 그 자리에 새 노드를 씁니다. 이 코드는 차용 검사기가 받아들이는 형태로 정교하게 쓰여 있습니다. `while let Some(node) = slot`이 `slot`을 재차용하고, 루프 본문에서 `slot`을 그 안의 필드로 바꿔 끼웁니다. 5장의 NLL과 재차용이 없었다면 쓸 수 없는 코드입니다.

이 트리는 `Rc`도 `RefCell`도 쓰지 않습니다. 부모가 자식을 소유하는 순수한 트리이므로 `Box`로 충분합니다. 17.8절의 "먼저 트리로"입니다. 균형을 맞추지 않으므로 정렬된 값을 차례로 넣으면 높이가 원소 수와 같아집니다(정답 파일의 `skewed` 테스트). 실무에서는 10장의 `BTreeMap`을 쓰십시오.

</details>

### 연습 문제 2: 공유 재고

두 매장(`Shop`)이 하나의 재고 `Rc<RefCell<HashMap<String, u32>>>`를 공유하게 만드십시오. `sell(&self, item, qty) -> bool`(재고가 충분할 때만 줄임), `restock(&self, item, qty)`, `available(&self, item) -> u32`를 구현하십시오. 모든 메서드가 `&self`를 받는다는 점에 주목하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn sell(&self, item: &str, qty: u32) -> bool {
    let mut stock = self.stock.borrow_mut();
    match stock.get_mut(item) {
        Some(n) if *n >= qty => {
            *n -= qty;
            true
        }
        _ => false,
    }
}
```

각 매장은 `Rc::clone`으로 같은 재고를 가리키고, `borrow_mut()`으로 그 순간에만 가변으로 빌립니다. 한 매장이 팔면 다른 매장의 `available`에도 즉시 반영됩니다.

이 설계가 가능한 이유는 `sell` 안에서 차용을 쥔 채 다른 매장의 메서드를 부르지 않기 때문입니다. 만약 `sell`이 "재고가 부족하면 다른 매장에 요청한다"는 기능을 갖게 되어, `borrow_mut()`을 쥔 채 다른 매장의 `sell`을 부른다면 실수 5의 패닉이 납니다. `Rc<RefCell<T>>`를 쓰는 코드에서는 이런 재진입(reentrancy)을 항상 경계해야 합니다. 이 상황 자체를 피하고 싶다면, 재고를 하나의 `Inventory` 구조체가 소유하고 매장들은 매장 ID와 함께 `inventory.sell(shop_id, item, qty)`를 호출하는 설계가 더 단순합니다.

</details>

### 연습 문제 3: 조직도

직원(`Employee`)이 상사를 `Weak`로, 부하 직원들을 `Rc`로 가리키는 조직도를 만드십시오. `hire(manager, report)`, `manager() -> Option<Rc<Employee>>`, 자신부터 최고 경영자까지의 이름을 돌려주는 `chain_of_command`, 자신 아래의 모든 인원 수를 세는 `headcount`를 구현하십시오. 최고 경영자가 해고(`drop`)되면 그 아래 사람의 `manager()`는 `None`이 되어야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn hire(manager: &Rc<Employee>, report: &Rc<Employee>) {
    *report.manager.borrow_mut() = Rc::downgrade(manager);
    manager.reports.borrow_mut().push(Rc::clone(report));
}

pub fn chain_of_command(self: &Rc<Self>) -> Vec<String> {
    let mut out = vec![self.name.clone()];
    let mut current = self.manager();
    while let Some(m) = current {
        out.push(m.name.clone());
        current = m.manager();
    }
    out
}
```

예제 17-5의 트리와 같은 구조입니다. `chain_of_command`는 `upgrade()`로 얻은 `Rc`를 따라 위로 올라가며, 각 단계의 `Rc`는 루프의 다음 반복에서 해제되므로 카운트가 계속 늘어나지 않습니다. `self: &Rc<Self>` 수신자는 7장에서 말한 "수신자 타입을 명시하는 형태"로, 이 메서드를 `Rc<Employee>`에 대해서만 호출할 수 있게 합니다.

정답 파일의 테스트는 `drop(ceo)` 뒤에 `cto.manager()`가 `None`이 되는 것을 확인합니다. 최고 경영자를 가리키던 strong 참조는 지역 변수 `ceo` 하나뿐이었으므로(부하는 `Weak`로만 가리킴) 즉시 해제되었습니다. 같은 테스트의 `Rc::strong_count(&cto) == 2`(지역 변수와 CEO의 부하 목록)와 `Rc::weak_count(&cto) == 2`(두 부하의 상사 링크)도 카운트의 의미를 확인해 줍니다.

</details>

### 연습 문제 4 (도전): &self로 동작하는 캐시

15장 연습 문제 3의 `Memo`는 `get(&mut self)`였습니다. 같은 기능을 `get(&self)`로 제공하는 `Cache`를 만드십시오. 캐시 적중 횟수도 `&self`로 세어야 합니다. 그리고 계산 함수 `func`가 실행되는 동안에는 어떤 `RefCell` 차용도 쥐고 있지 않도록 하십시오. 왜 그래야 할까요?

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct Cache<F: Fn(u64) -> u64> {
    func: F,
    memo: RefCell<HashMap<u64, u64>>,
    hits: std::cell::Cell<usize>,
}

impl<F: Fn(u64) -> u64> Cache<F> {
    pub fn get(&self, n: u64) -> u64 {
        if let Some(&v) = self.memo.borrow().get(&n) {
            self.hits.set(self.hits.get() + 1);
            return v;
        }
        let v = (self.func)(n); // no RefCell borrow is held during the call
        self.memo.borrow_mut().insert(n, v);
        v
    }
}
```

맵은 `RefCell`로, 횟수는 `Cell`로 감쌌습니다. 17.6절의 표대로 단순한 카운터에는 더 가벼운 `Cell`을 씁니다.

`func` 실행 중에 차용을 쥐지 않아야 하는 이유는 **재진입** 때문입니다. 피보나치처럼 `func`가 같은 캐시의 `get`을 다시 호출하는 재귀적 계산이라고 해 봅시다. 바깥 `get`이 `borrow_mut()`을 쥔 채 `func`를 부르면, 안쪽 `get`의 `borrow()`가 실수 5처럼 패닉합니다. 정답에서는 `if let`의 `borrow()` 가드가 `if let` 문이 끝날 때 해제되고(캐시 미스인 경우), `func` 호출 뒤에야 `borrow_mut()`을 잠깐 얻습니다. 17.7절에서 말한 "차용을 짧게"의 실천입니다. 같은 이유로 `Some(&v)` 패턴으로 값을 복사해 꺼냈습니다. 맵 안의 참조를 돌려주었다면 가드를 함수 밖으로 내보내야 했을 것입니다.

`&self`로 동작하는 캐시는 여러 곳에서 공유 참조로 쓸 수 있다는 장점이 있습니다. 다만 `RefCell`은 `Sync`가 아니므로 여러 스레드에서 공유할 수는 없습니다. 다음 장에서 `Mutex`로 같은 캐시를 스레드 안전하게 바꿔 봅니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 15장 "Smart Pointers"
- `std::cell` 모듈 문서: 내부 가변성 타입들의 비교와 "언제 무엇을 쓸 것인가"에 대한 공식 설명
- Alexis Beingessner, "Learn Rust With Entirely Too Many Linked Lists": `Box`, `Rc`, `RefCell`, 그리고 결국 `unsafe`로 연결 리스트를 구현하며 이 장의 도구들의 한계를 체감하게 해 주는 글
- Catherine West, "Using Rust for Game Development"(RustConf 2018 기조연설): `Rc<RefCell<T>>` 대신 인덱스 기반 설계(ECS)로 가는 과정을 다룬 유명한 강연

다음 장에서는 스레드를 다룹니다. 이 장의 `Rc`와 `RefCell`이 `Arc`와 `Mutex`로 바뀌고, 컴파일러가 `Send`와 `Sync`로 데이터 경쟁을 어떻게 막는지 봅니다.
