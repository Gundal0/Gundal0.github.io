---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch04-ownership/","dg-note-properties":{}}
---


# 4장 소유권

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - Rust가 가비지 컬렉터 없이 메모리를 안전하게 관리하는 원리를 설명할 수 있다.
> - 소유권의 세 가지 규칙을 말하고, 코드에서 값의 소유자가 언제 바뀌는지 추적할 수 있다.
> - 이동(move), 복사(copy), 복제(clone)의 차이와 각각의 비용을 구분할 수 있다.
> - 값이 해제되는 시점과 순서를 예측할 수 있다.
> - `E0382`, `E0507` 같은 소유권 관련 컴파일 오류를 읽고 올바르게 고칠 수 있다.

소유권(ownership)은 Rust를 다른 언어와 구별 짓는 가장 중요한 개념입니다. 이 장의 내용은 이후 모든 장의 바탕이 됩니다. 5장의 차용, 13장의 라이프타임, 17장의 스마트 포인터, 18장의 동시성, 그리고 28장의 `Pin`까지 모두 소유권 위에 세워져 있습니다.

처음에는 규칙이 지나치게 엄격하게 느껴질 수 있습니다. 하지만 이 장을 다 읽고 나면, 그 엄격함이 여러분이 다른 언어에서 런타임에 겪던 문제들을 컴파일 시간으로 옮겨 온 결과라는 것을 알게 될 것입니다.

## 4.1 왜 소유권인가

프로그램이 실행되는 동안 쓰는 메모리는 언젠가 반납해야 합니다. 이 문제를 푸는 방법은 크게 세 가지입니다.

**프로그래머가 직접 관리하는 방식.** C에서는 `malloc`으로 할당하고 `free`로 해제합니다. 빠르고 예측 가능하지만, 모든 책임이 사람에게 있습니다. 해제를 잊으면 메모리 누수(memory leak)가, 두 번 해제하면 이중 해제(double free)가, 해제한 뒤에 쓰면 해제 후 사용(use-after-free)이 일어납니다. 마이크로소프트와 구글은 자사 제품 보안 취약점의 약 70%가 이런 메모리 안전성 문제에서 비롯된다고 발표한 바 있습니다.

**가비지 컬렉터(GC)가 관리하는 방식.** Java, Python, Go, JavaScript는 런타임이 더 이상 쓰이지 않는 메모리를 찾아 회수합니다. 안전하고 편하지만 대가가 있습니다. 회수 시점을 프로그래머가 정할 수 없고, 수집 작업이 CPU와 메모리를 소비하며, 일부 GC는 실행을 잠시 멈추기도 합니다. 또한 GC는 메모리만 관리할 뿐 파일 핸들, 소켓, 잠금(lock) 같은 다른 자원의 해제는 여전히 프로그래머가 `close()`나 `try-with-resources`, `with` 문으로 챙겨야 합니다.

**소유권으로 관리하는 방식.** Rust는 세 번째 길을 택했습니다. 모든 값에는 소유자(owner)가 정확히 하나 있고, 소유자가 사라질 때 값도 해제됩니다. 컴파일러는 이 규칙이 지켜지는지 컴파일 시간에 검사하고, 해제 코드를 알맞은 위치에 자동으로 삽입합니다. 런타임 비용은 없습니다.

| | 수동 관리 (C) | GC (Java, Go 등) | 소유권 (Rust) |
|---|---|---|---|
| 해제 시점 | 프로그래머가 결정 | 런타임이 결정 | 컴파일러가 결정(스코프 끝) |
| 런타임 비용 | 없음 | 있음(수집, 일시 정지) | 없음 |
| 이중 해제, 해제 후 사용 | 가능 | 불가능 | 컴파일 오류 |
| 메모리 외 자원 관리 | 수동 | 대부분 수동 | 자동(RAII) |
| 배워야 할 것 | 규율 | 거의 없음 | 소유권 규칙 |

표의 마지막 줄이 이 장의 주제입니다. Rust가 요구하는 것은 규칙을 익히는 일이고, 그 대가로 C의 성능과 GC 언어의 안전성을 함께 얻습니다.

## 4.2 스택과 힙

소유권이 왜 이렇게 설계되었는지 이해하려면, 값이 메모리의 어디에 놓이는지 알아야 합니다. Python이나 Java에서는 이 구분을 거의 의식하지 않지만, Rust에서는 중요합니다.

**스택(stack)** 은 함수가 호출될 때마다 쌓이고 반환될 때 걷히는 메모리 영역입니다. 할당과 해제가 스택 포인터를 옮기는 것만으로 끝나므로 매우 빠릅니다. 단, 스택에 놓이는 값은 **컴파일 시간에 크기가 정해져** 있어야 합니다. `i32`(4바이트), `bool`(1바이트), `[u8; 16]`(16바이트) 같은 값이 그렇습니다.

**힙(heap)** 은 크기가 실행 중에 정해지거나 바뀌는 데이터를 위한 영역입니다. 할당자(allocator)에게 공간을 요청하면 할당자가 빈 자리를 찾아 그 주소를 돌려줍니다. 스택보다 느리고, 다 쓴 뒤에는 반드시 반납해야 합니다.

`String`은 두 영역을 함께 씁니다. 문자열의 실제 바이트는 힙에 있고, 스택에는 그 바이트를 관리하는 세 개의 값, 즉 **포인터, 용량(capacity), 길이(length)** 가 있습니다. 64비트 시스템에서 이 머리(header)는 24바이트입니다.

```text
let s = String::from("hello");

      스택 (s)                          힙
 ┌──────────┬─────────┐         ┌───┬───┬───┬───┬───┐
 │ ptr      │ ────────┼───────▶ │ h │ e │ l │ l │ o │
 ├──────────┼─────────┤         └───┴───┴───┴───┴───┘
 │ capacity │ 5       │
 ├──────────┼─────────┤
 │ length   │ 5       │
 └──────────┴─────────┘
```

힙 메모리는 누군가가 반납해야 합니다. 그 "누군가"를 정하는 규칙이 바로 소유권입니다.

## 4.3 소유권의 세 가지 규칙

Rust의 소유권은 세 문장으로 요약됩니다.

1. Rust의 모든 값에는 **소유자**라고 부르는 변수가 있다.
2. 한 시점에 소유자는 **하나뿐**이다.
3. 소유자가 스코프를 벗어나면 값은 **해제(drop)** 된다.

이 장의 나머지는 이 세 문장의 결과를 하나씩 살펴보는 과정입니다. 규칙 3은 해제가 언제 일어나는지를, 규칙 2는 대입이나 함수 호출 때 무슨 일이 일어나는지를 결정합니다.

## 4.4 스코프와 drop

스코프(scope)는 변수가 유효한 범위입니다. 보통 중괄호 `{ }`로 둘러싸인 블록이 스코프가 됩니다. 규칙 3에 따라 변수가 스코프를 벗어나면 Rust는 그 값의 **drop** 을 호출합니다.

어떤 타입이 해제될 때 할 일을 직접 정하려면 `Drop` 트레이트를 구현합니다. 트레이트는 12장에서 자세히 다루므로, 지금은 "해제될 때 실행되는 메서드를 정의하는 문법"으로만 이해해도 충분합니다. 다음 예제는 해제될 때 자기 이름을 출력하는 타입을 만들어 해제 시점을 눈으로 확인합니다.

**예제 4-1** 스코프가 끝나면 값이 해제된다 (`code/ch04-ownership/examples/ex01_scope.rs`)

```rust
//! 예제 4-1: 스코프가 끝나면 값이 해제된다.
//! 실행: cargo run -p ch04-ownership --example ex01_scope

struct Noisy(&'static str);

impl Drop for Noisy {
    fn drop(&mut self) {
        println!("drop: {}", self.0);
    }
}

fn main() {
    let _a = Noisy("a");
    {
        let _b = Noisy("b");
        println!("inner scope ends");
    } // `_b` goes out of scope here
    let _c = Noisy("c");
    println!("main ends");
} // `_c`, then `_a` are dropped here
```

```text
inner scope ends
drop: b
main ends
drop: c
drop: a
```

`_b`는 안쪽 블록이 끝나는 순간 해제되고, `_a`와 `_c`는 `main`이 끝날 때 해제됩니다. 변수 이름 앞의 밑줄은 "이 변수를 읽지 않아도 경고하지 말라"는 관례입니다. (뒤에서 보겠지만 이름 없이 `_`만 쓰는 것과는 의미가 전혀 다릅니다.)

`String`, `Vec`, `File`, `MutexGuard` 같은 표준 라이브러리 타입은 모두 `Drop`을 구현하고 있습니다. `String`은 해제될 때 힙 버퍼를 반납하고, `File`은 파일을 닫으며, `MutexGuard`는 잠금을 풉니다. 이처럼 자원의 수명을 값의 수명에 묶는 기법을 **RAII**(Resource Acquisition Is Initialization)라고 부릅니다. C++에서 온 이름이지만, Rust에서는 소유권 규칙 덕분에 훨씬 엄격하게 적용됩니다. 파일을 닫는 것을 잊을 방법 자체가 없습니다.

> **참고**: `Drop::drop`은 직접 호출할 수 없습니다. 값을 일찍 해제하고 싶다면 표준 라이브러리의 `drop(value)` 함수를 씁니다. 이 함수가 어떻게 동작하는지는 4.6절에서 알게 됩니다.

## 4.5 이동, 복사, 복제

### 이동

다음 코드를 봅시다.

```rust
let s1 = String::from("hello");
let s2 = s1;
```

Python이나 Java였다면 `s1`과 `s2`가 같은 객체를 가리키는 두 개의 참조가 되었을 것입니다. C++이었다면 문자열 전체가 복사되었을 것입니다. Rust는 어느 쪽도 아닙니다.

`let s2 = s1;`이 실행되면 스택의 머리 24바이트(포인터, 용량, 길이)가 `s2`로 복사됩니다. 힙의 바이트는 그대로입니다. 여기까지만 보면 두 변수가 같은 버퍼를 가리키는 상태가 되는데, 이대로 두면 문제가 생깁니다. 스코프가 끝날 때 `s1`과 `s2`가 각각 버퍼를 해제하려 할 것이고, 이는 이중 해제입니다.

Rust는 이 문제를 규칙 2로 해결합니다. 소유자는 하나뿐이어야 하므로, 대입이 끝나는 순간 **`s1`은 더 이상 유효하지 않습니다.** 소유권이 `s1`에서 `s2`로 **이동(move)** 한 것입니다.

```text
           s1 (무효)                    s2
 ┌──────────┬───────┐         ┌──────────┬───────┐
 │ ptr      │ ░░░░░ │         │ ptr      │ ──────┼──┐
 │ capacity │ ░░░░░ │         │ capacity │ 5     │  │
 │ length   │ ░░░░░ │         │ length   │ 5     │  │
 └──────────┴───────┘         └──────────┴───────┘  │
                                                    ▼
                                    ┌───┬───┬───┬───┬───┐
                                    │ h │ e │ l │ l │ o │  (힙)
                                    └───┴───┴───┴───┴───┘
```

이동한 뒤 `s1`을 쓰려고 하면 컴파일 오류가 납니다. 해제는 이제 `s2`만 책임지므로 이중 해제는 일어날 수 없습니다. 이 검사는 모두 컴파일 시간에 이루어지며, 실행 중에는 "`s1`이 유효한가"를 확인하는 코드가 전혀 없습니다.

이동은 비용이 낮습니다. 문자열이 1바이트든 1GB든 복사되는 것은 머리 24바이트뿐입니다. 다음 예제는 이를 직접 확인합니다.

**예제 4-2** 복사와 이동, 그리고 명시적 복제 (`code/ch04-ownership/examples/ex02_move.rs`)

```rust
//! 예제 4-2: 복사(Copy)와 이동(move), 그리고 명시적 복제(clone).
//! 실행: cargo run -p ch04-ownership --example ex02_move

fn main() {
    // Copy types are duplicated bit for bit on assignment.
    let x = 5;
    let y = x;
    println!("x = {x}, y = {y}");

    // A String owns a heap buffer, so assignment moves ownership.
    let s1 = String::from("hello");
    let s2 = s1;
    // println!("{s1}"); // error[E0382]: borrow of moved value: `s1`
    println!("s2 = {s2}");

    // A move copies only the (pointer, capacity, length) header.
    // The heap buffer itself stays where it is.
    let a = String::from("heap data");
    let before = a.as_ptr();
    let b = a;
    let after = b.as_ptr();
    println!("same heap buffer after move: {}", before == after);
    println!("size of String header: {} bytes", std::mem::size_of::<String>());

    // clone() performs an explicit deep copy into a new buffer.
    let c = b.clone();
    println!("b = {b}, c = {c}");
    println!("same heap buffer after clone: {}", b.as_ptr() == c.as_ptr());
}
```

```text
x = 5, y = 5
s2 = hello
same heap buffer after move: true
size of String header: 24 bytes
b = heap data, c = heap data
same heap buffer after clone: false
```

`as_ptr()`는 문자열이 가리키는 힙 버퍼의 주소를 돌려줍니다. 이동 전후의 주소가 같다는 것은 힙 데이터가 전혀 복사되지 않았다는 뜻입니다.

> **더 깊이**: "이동"은 컴파일러의 관점에서 말하면 비트 단위 복사(memcpy)와 원래 변수의 무효화입니다. 최적화가 켜지면 복사 자체가 사라지는 경우도 많습니다. 중요한 것은 이동이 **항상 얕은 복사이며 사용자 정의 코드가 끼어들 수 없다**는 점입니다. C++의 이동 생성자처럼 이동 중에 임의의 코드가 실행되는 일은 Rust에 없습니다. 이 성질은 28장의 `Pin`을 이해하는 열쇠가 됩니다.

### 복사: Copy 타입

예제 4-2의 첫 부분에서 `let y = x;` 뒤에도 `x`를 쓸 수 있었습니다. `i32`는 **`Copy`** 트레이트를 구현하기 때문입니다. `Copy` 타입은 대입이나 함수 호출 때 이동하는 대신 값 전체가 복사되고, 원래 변수도 계속 유효합니다.

어떤 타입이 `Copy`가 될 수 있을까요? 비트를 그대로 복사해도 안전한 타입, 즉 **해제할 때 따로 할 일이 없는** 타입입니다.

- 모든 정수 타입(`i8`~`i128`, `u8`~`u128`, `isize`, `usize`)
- 부동소수점 타입(`f32`, `f64`), `bool`, `char`
- 공유 참조 `&T` (5장에서 다룹니다)
- 원소가 모두 `Copy`인 튜플과 배열: `(i32, bool)`, `[u8; 4]`
- `Copy`를 파생(derive)한 사용자 정의 타입

반대로 `String`, `Vec<T>`, `Box<T>`처럼 힙 자원을 소유한 타입은 `Copy`가 아닙니다. 원소 중 하나라도 `Copy`가 아니면 튜플도 `Copy`가 아닙니다. `(i32, String)`은 이동합니다.

`Copy`와 `Drop`은 함께 구현할 수 없습니다. 해제할 때 할 일이 있는 값을 비트 단위로 복사하면, 복사본마다 해제 코드가 실행되어 같은 자원을 여러 번 정리하게 되기 때문입니다. 이 규칙을 어기면 4.9절의 `E0184` 오류가 납니다.

### 복제: clone

힙 데이터까지 복사한 독립적인 사본이 정말로 필요하다면 `clone()`을 호출합니다. 예제 4-2의 마지막 부분처럼 `clone`은 새 힙 버퍼를 할당하고 내용을 복사하므로, 원본과 사본의 버퍼 주소가 다릅니다.

`clone`은 비용이 클 수 있는 연산입니다. Rust가 깊은 복사를 자동으로 하지 않고 반드시 `clone()`을 명시하게 만든 것은, 비용이 큰 작업이 코드에 눈에 띄게 드러나도록 하기 위해서입니다. 코드 리뷰에서 `.clone()`이 보이면 "여기서 정말 사본이 필요한가?"를 물어볼 수 있습니다.

| 연산 | 문법 | 원래 변수 | 비용 | 해당 타입 |
|---|---|---|---|---|
| 이동 | `let b = a;` | 무효 | 머리만 복사(작음) | `Copy`가 아닌 모든 타입 |
| 복사 | `let b = a;` | 유효 | 값 전체 복사(작음) | `Copy` 타입 |
| 복제 | `let b = a.clone();` | 유효 | 타입마다 다름(클 수 있음) | `Clone` 타입 |

같은 `let b = a;`라는 문법이 타입에 따라 이동이 되기도 하고 복사가 되기도 한다는 점에 주의하십시오. 어느 쪽인지는 타입이 `Copy`인지에 달려 있습니다.

## 4.6 함수와 소유권

함수에 값을 넘기는 것은 대입과 같습니다. `Copy`가 아닌 값은 함수의 매개변수로 이동하고, `Copy` 값은 복사됩니다. 반환값도 마찬가지로 호출한 쪽으로 소유권이 이동합니다.

**예제 4-3** 함수 호출과 반환값으로 소유권이 오간다 (`code/ch04-ownership/examples/ex03_functions.rs`)

```rust
//! 예제 4-3: 함수 호출과 반환값으로 소유권이 오간다.
//! 실행: cargo run -p ch04-ownership --example ex03_functions

fn takes_ownership(s: String) {
    println!("takes_ownership got: {s}");
} // `s` is dropped here and its heap buffer is freed

fn makes_copy(n: i32) {
    println!("makes_copy got: {n}");
}

fn gives_ownership() -> String {
    String::from("yours") // ownership moves out to the caller
}

fn takes_and_gives_back(s: String) -> String {
    s
}

fn calculate_length(s: String) -> (String, usize) {
    let len = s.len();
    (s, len) // hand the String back together with the result
}

fn main() {
    let s = String::from("hello");
    takes_ownership(s);
    // println!("{s}"); // error[E0382]: `s` was moved into the function

    let n = 7;
    makes_copy(n);
    println!("n is still usable: {n}");

    let s1 = gives_ownership();
    let s2 = String::from("ping");
    let s3 = takes_and_gives_back(s2);
    println!("s1 = {s1}, s3 = {s3}");

    let (s4, len) = calculate_length(String::from("ownership"));
    println!("'{s4}' has {len} bytes");
}
```

```text
takes_ownership got: hello
makes_copy got: 7
n is still usable: 7
s1 = yours, s3 = ping
'ownership' has 9 bytes
```

`takes_ownership(s)`를 호출하면 `s`의 소유권이 매개변수로 넘어가고, 함수가 끝날 때 문자열이 해제됩니다. 이제 표준 라이브러리의 `drop` 함수가 어떻게 동작하는지 알 수 있습니다. `drop`의 정의는 사실상 다음과 같습니다.

```rust
pub fn drop<T>(_x: T) {}
```

아무 일도 하지 않는 함수입니다. 값의 소유권을 받아서, 함수가 끝나는 순간 규칙 3에 따라 해제될 뿐입니다. 소유권이 언어의 규칙이기 때문에 이런 함수가 라이브러리 수준에서 가능합니다.

예제의 `calculate_length`는 불편함을 드러냅니다. 문자열의 길이만 알고 싶을 뿐인데, 소유권을 넘겼다가 튜플로 다시 돌려받아야 했습니다. 값을 쓰기만 하고 소유하지는 않는 방법이 필요합니다. 그것이 다음 장의 주제인 **참조(reference)와 차용(borrowing)** 입니다.

## 4.7 해제 순서

대부분의 프로그램에서는 해제 순서를 신경 쓸 필요가 없습니다. 하지만 잠금, 트랜잭션, 파일처럼 정리 순서가 의미를 가지는 자원을 다룰 때는 규칙을 정확히 알아야 합니다. Rust의 해제 순서는 명확하게 정의되어 있습니다.

**예제 4-4** 해제 순서의 규칙 (`code/ch04-ownership/examples/ex04_drop_order.rs`)

```rust
//! 예제 4-4: 해제 순서의 규칙.
//! 실행: cargo run -p ch04-ownership --example ex04_drop_order

struct Noisy(&'static str);

impl Drop for Noisy {
    fn drop(&mut self) {
        println!("  drop: {}", self.0);
    }
}

struct Pair {
    _first: Noisy,
    _second: Noisy,
}

fn main() {
    println!("1) locals: reverse order of declaration");
    {
        let _x = Noisy("x");
        let _y = Noisy("y");
    }

    println!("2) struct fields: order of declaration");
    {
        let _p = Pair {
            _first: Noisy("first"),
            _second: Noisy("second"),
        };
    }

    println!("3) vector elements: index order");
    {
        let _v = vec![Noisy("v[0]"), Noisy("v[1]")];
    }

    println!("4) `let _ =` does not bind, so the value drops at once");
    {
        let _ = Noisy("underscore");
        let _named = Noisy("named");
        println!("  end of block");
    }

    println!("5) explicit drop() ends ownership early");
    {
        let early = Noisy("early");
        drop(early);
        println!("  after drop(early)");
    }

    println!("6) temporaries drop at the end of the statement");
    {
        let len = Noisy("temp").0.len();
        println!("  len = {len}");
    }
}
```

```text
1) locals: reverse order of declaration
  drop: y
  drop: x
2) struct fields: order of declaration
  drop: first
  drop: second
3) vector elements: index order
  drop: v[0]
  drop: v[1]
4) `let _ =` does not bind, so the value drops at once
  drop: underscore
  end of block
  drop: named
5) explicit drop() ends ownership early
  drop: early
  after drop(early)
6) temporaries drop at the end of the statement
  drop: temp
  len = 4
```

결과를 규칙으로 정리하면 다음과 같습니다.

| 대상 | 해제 순서 | 이유 |
|---|---|---|
| 지역 변수 | 선언의 **역순** | 나중에 만든 값이 먼저 만든 값에 의존할 수 있으므로 |
| 구조체 필드 | 선언 **순서** | 언어 명세로 정해진 규칙 |
| 벡터, 배열의 원소 | 인덱스 순서 | 앞에서부터 차례로 |
| 임시 값 | 그 문장(statement)의 끝 | 이름이 없어 더 이상 접근할 수 없으므로 |

지역 변수를 역순으로 해제하는 규칙은 의존 관계를 지켜 줍니다. 예를 들어 데이터베이스 연결을 먼저 만들고 그 연결로 트랜잭션을 만들었다면, 트랜잭션이 먼저 정리되고 연결이 나중에 닫힙니다.

4번 결과는 특히 중요합니다. `let _named = ...`는 값을 변수에 묶지만, `let _ = ...`는 **아무것도 묶지 않습니다.** `_`는 변수 이름이 아니라 "이 값을 무시하라"는 패턴이기 때문에, 값은 그 문장이 끝나자마자 해제됩니다. 이 차이는 4.9절에서 실제 버그의 원인으로 다시 등장합니다.

## 4.8 부분 이동과 값 꺼내기

### 구조체에서 필드 하나만 이동하기

구조체의 필드 하나만 꺼내 이동시킬 수도 있습니다. 이를 **부분 이동(partial move)** 이라고 합니다. 부분 이동한 뒤에는 남은 필드를 각각 쓸 수 있지만, 구조체 전체는 쓸 수 없습니다. 구조체의 일부가 이미 다른 곳에 있기 때문입니다.

**예제 4-5** 부분 이동, 구조 분해, 그리고 자리 바꿔 꺼내기 (`code/ch04-ownership/examples/ex05_partial_move.rs`)

```rust
//! 예제 4-5: 부분 이동, 구조 분해, 그리고 "자리 바꿔 꺼내기".
//! 실행: cargo run -p ch04-ownership --example ex05_partial_move

#[derive(Debug)]
struct User {
    name: String,
    email: String,
    age: u32,
}

fn main() {
    let user = User {
        name: String::from("Ferris"),
        email: String::from("ferris@example.com"),
        age: 8,
    };

    // Moving one field out leaves `user` partially moved.
    let name = user.name;
    println!("moved out: {name}");
    println!("other fields still usable: {} / {}", user.email, user.age);
    // println!("{user:?}"); // error[E0382]: borrow of partially moved value: `user`

    // Destructuring moves several fields at once.
    let other = User {
        name: String::from("Corro"),
        email: String::from("corro@example.com"),
        age: 3,
    };
    let User { name, email, .. } = other;
    println!("destructured: {name} <{email}>");

    // Option::take moves the value out and leaves None behind.
    let mut slot = Some(String::from("session-token"));
    let taken = slot.take();
    println!("taken = {taken:?}, slot = {slot:?}");

    // mem::take and mem::replace leave a valid value in place.
    let mut buffer = String::from("old contents");
    let old = std::mem::take(&mut buffer);
    println!("take:    old = {old:?}, buffer = {buffer:?}");
    let previous = std::mem::replace(&mut buffer, String::from("new contents"));
    println!("replace: previous = {previous:?}, buffer = {buffer:?}");
}
```

```text
moved out: Ferris
other fields still usable: ferris@example.com / 8
destructured: Corro <corro@example.com>
taken = Some("session-token"), slot = None
take:    old = "old contents", buffer = ""
replace: previous = "", buffer = "new contents"
```

예제 후반부의 세 함수는 실무에서 매우 자주 씁니다. 공통점은 값을 꺼내면서 **그 자리에 유효한 값을 남겨 둔다**는 것입니다.

- `Option::take()`는 `Some(v)`에서 `v`를 꺼내고 그 자리에 `None`을 남깁니다.
- `std::mem::take(&mut x)`는 `x`를 꺼내고 그 자리에 타입의 기본값(`String`이라면 빈 문자열)을 남깁니다.
- `std::mem::replace(&mut x, new)`는 `x`를 꺼내고 그 자리에 `new`를 넣습니다.

`&mut`는 가변 참조로, 다음 장에서 정식으로 다룹니다. 여기서는 "변수를 넘기지 않고 그 안의 값만 바꿀 수 있게 해 주는 것"으로 이해하면 됩니다. 이 함수들이 왜 필요한지는 바로 다음 절에서 분명해집니다.

### 컬렉션에서 값 꺼내기

벡터의 원소를 `names[0]`처럼 인덱스로 꺼내 이동시킬 수는 없습니다. 만약 허용된다면 벡터의 0번 자리에는 이미 이동한 값, 즉 유효하지 않은 값이 남게 되고, 벡터가 해제될 때 그 자리도 해제하려 해서 이중 해제가 일어납니다. 그래서 컬렉션은 원소를 **꺼내면서 구조를 함께 정리하는** 메서드를 제공합니다.

**예제 4-6** 컬렉션 안의 값을 꺼낼 때의 소유권 (`code/ch04-ownership/examples/ex06_vec_ownership.rs`)

```rust
//! 예제 4-6: 컬렉션 안의 값을 꺼낼 때의 소유권.
//! 실행: cargo run -p ch04-ownership --example ex06_vec_ownership

fn main() {
    let mut names = vec![
        String::from("ann"),
        String::from("bob"),
        String::from("cyd"),
        String::from("dee"),
    ];

    // let first = names[0]; // error[E0507]: cannot move out of index of `Vec<String>`

    let first = names.remove(0); // O(n): shifts the rest left
    let last = names.pop(); // O(1): Option<String>
    let any = names.swap_remove(0); // O(1): fills the hole with the last element
    println!("first = {first}, last = {last:?}, swap_removed = {any}");
    println!("remaining = {names:?}");

    // A `for` loop over the vector itself consumes it (into_iter).
    let words = vec![String::from("move"), String::from("into"), String::from("loop")];
    let mut total = 0;
    for w in words {
        total += w.len(); // `w` is an owned String, dropped at the end of each iteration
    }
    // println!("{words:?}"); // error[E0382]: borrow of moved value: `words`
    println!("total bytes = {total}");

    // Moving values *into* a collection transfers ownership to the collection.
    let greeting = String::from("hello");
    let mut inbox = Vec::new();
    inbox.push(greeting);
    // println!("{greeting}"); // error[E0382]: `greeting` now lives inside `inbox`
    println!("inbox = {inbox:?}");
}
```

```text
first = ann, last = Some("dee"), swap_removed = bob
remaining = ["cyd"]
total bytes = 12
inbox = ["hello"]
```

| 메서드 | 동작 | 시간 복잡도 |
|---|---|---|
| `remove(i)` | i번 원소를 꺼내고 뒤의 원소를 한 칸씩 당긴다 | O(n) |
| `swap_remove(i)` | i번 원소를 꺼내고 마지막 원소로 빈자리를 채운다(순서가 바뀜) | O(1) |
| `pop()` | 마지막 원소를 꺼낸다. 비어 있으면 `None` | O(1) |
| `for x in v` | 벡터 전체를 소비하며 원소를 하나씩 이동시킨다 | 원소당 O(1) |

`for w in words`는 벡터를 **소비(consume)** 합니다. 반복문이 벡터의 소유권을 가져가므로 반복이 끝난 뒤에는 `words`를 쓸 수 없습니다. 벡터를 남겨 두고 원소를 읽기만 하려면 `for w in &words`처럼 참조를 순회해야 하는데, 이 역시 5장에서 다룹니다.

## 4.9 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력입니다. 각 코드가 실제로 컴파일에 실패하는지는 `code/ch04-ownership/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 오류 메시지의 구조

Rust의 오류 메시지는 일정한 구조를 가집니다. 첫 번째 실수의 메시지로 구조를 익혀 봅시다.

```rust,compile_fail
fn main() {
    let s1 = String::from("hello");
    let s2 = s1;
    println!("{s1}, {s2}");
}
```

```text
error[E0382]: borrow of moved value: `s1`
 --> src/main.rs:4:16
  |
2 |     let s1 = String::from("hello");
  |         -- move occurs because `s1` has type `String`, which does not implement the `Copy` trait
3 |     let s2 = s1;
  |              -- value moved here
4 |     println!("{s1}, {s2}");
  |                ^^ value borrowed here after move
  |
help: consider cloning the value if the performance cost is acceptable
  |
3 |     let s2 = s1.clone();
  |                ++++++++
```

메시지는 네 부분으로 나뉩니다.

1. **첫 줄**: 오류 코드(`E0382`)와 한 줄 요약. "이동한 값을 빌렸다"는 뜻입니다. `println!`은 인수를 참조로 받으므로 "use"가 아니라 "borrow"라고 표시됩니다.
2. **위치**(`-->`): 파일, 줄, 열.
3. **이야기**: 밑줄과 설명이 붙은 코드 조각이 **시간 순서대로** 사건을 보여 줍니다. 2번 줄에서 `s1`의 타입이 `Copy`가 아니어서 이동이 일어날 수 있다는 배경을, 3번 줄에서 이동이 일어난 지점을, 4번 줄에서 이동한 값을 쓴 지점(`^^`)을 가리킵니다.
4. **도움말**(`help:`): 고치는 방법의 제안. `+` 표시는 추가할 코드입니다.

오류 코드의 자세한 설명은 `rustc --explain E0382`로 볼 수 있습니다. 메시지가 길어 보여도, 위에서 아래로 "배경 → 원인 → 결과 → 해결책" 순서로 읽으면 됩니다.

> **주의**: 컴파일러의 `help`는 컴파일을 통과시키는 방법을 제안할 뿐, 항상 최선의 설계를 제안하지는 않습니다. `clone()`은 가장 손쉬운 해결책이지만, 대부분의 경우 더 나은 답은 소유권을 넘기지 않는 것(참조)이거나 이동한 값을 다시 쓰지 않도록 코드 흐름을 바꾸는 것입니다.

### 실수 1: 이동한 값을 다시 사용 (E0382)

위에서 본 오류입니다. 고치는 방법은 상황에 따라 세 가지입니다.

- 두 변수가 모두 필요하고 사본을 만들어도 괜찮다면 `let s2 = s1.clone();`
- `s1`이 더 이상 필요 없다면 이동 뒤에 `s1`을 쓰지 않도록 코드를 고친다.
- 값을 읽기만 한다면 `let s2 = &s1;`로 빌린다(5장).

### 실수 2: 반복문 안에서 이동 (E0382)

```rust,compile_fail
fn consume(_s: String) {}

fn main() {
    let s = String::from("once");
    for _ in 0..2 {
        consume(s);
    }
}
```

```text
error[E0382]: use of moved value: `s`
 --> src/main.rs:6:17
  |
4 |     let s = String::from("once");
  |         - move occurs because `s` has type `String`, which does not implement the `Copy` trait
5 |     for _ in 0..2 {
  |     ------------- inside of this loop
6 |         consume(s);
  |                 ^ value moved here, in previous iteration of loop
  |
note: consider changing this parameter type in function `consume` to borrow instead if owning the value isn't necessary
 --> src/main.rs:1:16
  |
1 | fn consume(_s: String) {}
  |    -------     ^^^^^^ this parameter takes ownership of the value
  |    |
  |    in this function
```

첫 번째 반복에서 `s`가 이동했으므로 두 번째 반복에는 넘길 값이 없습니다. 이 메시지에서 눈여겨볼 부분은 `note:`입니다. 컴파일러는 문제의 원인이 호출하는 쪽이 아니라 **함수 시그니처**에 있을 수 있다고 지적합니다. `consume`이 문자열을 정말 소유해야 하는지 되묻는 것입니다. 소유할 필요가 없다면 매개변수를 `&str`로 바꾸는 것이 근본적인 해결책입니다. 반복마다 새 값이 필요하다면 반복문 안에서 값을 만들어야 합니다.

### 실수 3: 인덱스로 값을 꺼내 이동 (E0507)

```rust,compile_fail
fn main() {
    let names = vec![String::from("ann"), String::from("bob")];
    let first = names[0];
    println!("{first}");
}
```

```text
error[E0507]: cannot move out of index of `Vec<String>`
 --> src/main.rs:3:17
  |
3 |     let first = names[0];
  |                 ^^^^^^^^ move occurs because value has type `String`, which does not implement the `Copy` trait
  |
help: consider borrowing here
  |
3 |     let first = &names[0];
  |                 +
help: consider cloning the value if the performance cost is acceptable
  |
3 |     let first = names[0].clone();
  |                         ++++++++
```

4.8절에서 본 것처럼, 인덱스로 이동하면 벡터에 구멍이 생기므로 허용되지 않습니다. 컴파일러는 빌리기와 복제를 제안하지만, 원소를 정말 꺼내고 싶다면 세 번째 선택지가 있습니다. `names.remove(0)`, `names.swap_remove(0)`, `names.pop()`처럼 벡터의 구조를 함께 정리하는 메서드를 쓰는 것입니다. `Vec<Option<String>>`이라면 `names[0].take()`도 가능합니다.

이 오류가 `Vec<i32>`에서는 나지 않는다는 점도 기억해 두십시오. `i32`는 `Copy`이므로 `let first = numbers[0];`는 값을 복사할 뿐입니다.

### 실수 4: 부분 이동한 구조체 전체를 사용 (E0382)

```rust,compile_fail
#[derive(Debug)]
struct User { name: String, age: u32 }

fn main() {
    let user = User { name: String::from("Ferris"), age: 8 };
    let name = user.name;
    println!("{name} {user:?}");
}
```

```text
error[E0382]: borrow of partially moved value: `user`
 --> src/main.rs:7:23
  |
6 |     let name = user.name;
  |                --------- value partially moved here
7 |     println!("{name} {user:?}");
  |                       ^^^^ value borrowed here after partial move
  |
  = note: partial move occurs because `user.name` has type `String`, which does not implement the `Copy` trait
```

`user.age`는 여전히 쓸 수 있지만 `user` 전체는 쓸 수 없습니다. 이름만 필요하다면 `user.name.clone()`이나 `&user.name`을, 구조체를 해체할 생각이라면 `let User { name, age } = user;`로 구조 분해하는 것이 의도를 더 분명히 드러냅니다.

### 실수 5: Copy와 Drop을 함께 구현 (E0184)

```rust,compile_fail
#[derive(Clone, Copy)]
struct Handle(u32);

impl Drop for Handle {
    fn drop(&mut self) {}
}
```

```text
error[E0184]: the trait `Copy` cannot be implemented for this type; the type has a destructor
 --> src/main.rs:2:8
  |
1 | #[derive(Clone, Copy)]
  |                 ---- in this derive macro expansion
2 | struct Handle(u32);
  |        ^^^^^^ `Copy` not allowed on types with destructors
  |
note: destructor declared here
 --> src/main.rs:5:5
  |
5 |     fn drop(&mut self) {}
  |     ^^^^^^^^^^^^^^^^^^
```

4.5절에서 설명한 규칙입니다. `Handle`이 운영체제 자원의 번호를 담고 있고 `drop`에서 그 자원을 닫는다고 해 봅시다. `Copy`가 허용된다면 복사본이 생길 때마다 같은 자원을 닫으려 할 것입니다. 해제 로직이 필요한 타입은 이동 의미론을 따라야 합니다. 사본이 필요하다면 `Clone`만 구현하고, `clone`에서 자원을 올바르게 복제(예: 운영체제에 핸들 복제를 요청)하도록 만듭니다.

### 실수 6: `let _ =`로 가드를 즉시 해제

4.7절에서 `let _ =`는 값을 즉시 해제한다고 배웠습니다. 살아 있는 동안만 의미를 가지는 값, 즉 잠금 가드, 타이머, 트랜잭션 같은 값에 이 문법을 쓰면 버그가 됩니다. 18장에서 다룰 `Mutex`를 미리 예로 들어 보겠습니다.

```rust,compile_fail
use std::sync::Mutex;

fn main() {
    let counter = Mutex::new(0);
    let _ = counter.lock().unwrap();
}
```

```text
error: non-binding let on a synchronization lock
 --> src/main.rs:5:9
  |
5 |     let _ = counter.lock().unwrap();
  |         ^ this lock is not assigned to a binding and is immediately dropped
  |
  = note: `#[deny(let_underscore_lock)]` (part of `#[deny(let_underscore)]`) on by default
help: consider binding to an unused variable to avoid immediately dropping the value
  |
5 |     let _unused = counter.lock().unwrap();
  |          ++++++
help: consider immediately dropping the value
  |
5 -     let _ = counter.lock().unwrap();
5 +     drop(counter.lock().unwrap());
  |
```

이 오류에는 `E` 번호가 없습니다. 언어 규칙 위반이 아니라 **린트(lint)** 이기 때문입니다. 코드 자체는 문법적으로 올바르지만, 잠금을 얻자마자 풀어 버리는 코드는 거의 확실히 실수이므로 `let_underscore_lock` 린트가 기본적으로 오류(deny)로 막습니다. `help`는 두 가지 의도를 구분해 제안합니다. 잠금을 유지하려 했다면 `_unused`처럼 이름을 붙이고, 정말로 즉시 풀려 했다면 `drop(...)`으로 의도를 드러내라는 것입니다.

> **주의**: 이 린트는 표준 라이브러리의 잠금 타입만 알아봅니다. 직접 만든 가드 타입이나 다른 크레이트의 가드에 `let _ =`를 쓰면 경고조차 없이 컴파일됩니다. 해제 로직이 있는 모든 타입에 경고하는 `let_underscore_drop` 린트가 있지만 기본적으로 꺼져 있으므로, 필요하다면 크레이트 맨 위에 `#![warn(let_underscore_drop)]`을 추가하십시오. 가장 확실한 습관은 살아 있는 동안 의미를 가지는 값에 항상 `_guard`처럼 이름을 붙이는 것입니다.

## 4.10 설계 관점: 소유권으로 생각하기

소유권 규칙은 단지 컴파일러를 통과하기 위한 제약이 아닙니다. 함수와 타입을 설계할 때 "이 값은 누구의 책임인가?"를 명시적으로 결정하게 만드는 도구입니다.

**함수 시그니처는 계약이다.** `fn store(s: String)`은 "나는 이 문자열을 가져가서 보관하겠다"는 선언이고, 5장에서 볼 `fn print(s: &str)`은 "나는 잠깐 보기만 하겠다"는 선언입니다. 다른 언어에서는 문서나 관례로만 전달되던 이 정보가 Rust에서는 타입에 새겨지고 컴파일러가 강제합니다. 함수를 설계할 때는 다음 질문을 던지십시오.

- 함수가 값을 저장하거나, 다른 스레드로 보내거나, 반환값의 일부로 돌려주는가? 그렇다면 **소유권을 받는다**(`String`, `Vec<T>`).
- 함수가 값을 읽기만 하는가? 그렇다면 **빌린다**(`&str`, `&[T]`). 5장에서 다룹니다.
- 함수가 값을 수정하지만 소유할 필요는 없는가? 그렇다면 **가변으로 빌린다**(`&mut T`).

**소비하는 API는 상태 전이를 표현한다.** 값을 받아 다른 값을 돌려주는 함수는 "이전 상태는 더 이상 존재하지 않는다"는 사실을 타입으로 표현합니다. 예를 들어 `fn send(email: Draft) -> Sent`라는 함수가 있다면, 전송한 뒤에 초안을 실수로 다시 보내는 코드는 컴파일되지 않습니다. 이 아이디어는 22장의 타입 상태(typestate) 패턴으로 발전합니다.

**clone은 설계의 신호다.** `clone()`이 여기저기 흩어져 있다면 소유 구조를 다시 생각해 볼 때입니다. 데이터를 누가 소유하고 누가 빌려 쓰는지 정리하면 대부분의 `clone`은 사라집니다. 그렇다고 `clone`을 두려워할 필요는 없습니다. 작은 값이나 프로그램 시작 시 한 번 실행되는 코드에서는 `clone`이 가장 단순하고 읽기 좋은 해법일 때가 많습니다. 성능이 문제가 되는지는 25장의 방법으로 측정한 뒤에 판단하십시오.

## 요약

- Rust는 가비지 컬렉터 없이 **소유권 규칙**으로 메모리와 자원을 관리한다. 검사는 컴파일 시간에 이루어지며 런타임 비용이 없다.
- 소유권의 세 가지 규칙: 모든 값에는 소유자가 있다, 소유자는 하나뿐이다, 소유자가 스코프를 벗어나면 값은 해제된다.
- `Copy`가 아닌 값의 대입과 함수 호출은 **이동**이다. 머리만 얕게 복사되고 원래 변수는 무효가 된다.
- `Copy` 타입은 복사되며 원래 변수도 유효하다. 해제 로직이 있는 타입은 `Copy`가 될 수 없다.
- 깊은 복사는 `clone()`으로 명시한다. 비용이 드러나도록 하기 위한 설계다.
- 지역 변수는 선언의 역순으로, 구조체 필드는 선언 순서로, 임시 값은 문장 끝에서 해제된다. `let _ =`는 값을 즉시 해제한다.
- 구조체 필드는 부분 이동할 수 있다. 컬렉션의 원소는 인덱스로 이동시킬 수 없으며 `remove`, `pop`, `take`, `mem::replace` 같은 메서드로 꺼낸다.
- 소유권을 넘겼다 돌려받는 불편함은 다음 장의 **참조와 차용**으로 해결한다.

## 퀴즈

**문제 1.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let a = 10;
    let b = a;
    println!("{a} {b}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `10 10`입니다. `i32`는 `Copy` 타입이므로 `let b = a;`는 값을 복사하며 `a`도 계속 유효합니다.

</details>

**문제 2.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let v = vec![1, 2, 3];
    let w = v;
    println!("{}", v.len());
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다** (`E0382`). 원소가 `i32`라서 헷갈리기 쉽지만, `Copy`인지는 원소가 아니라 `Vec<i32>`라는 타입 자체로 판단합니다. `Vec`은 힙 버퍼를 소유하므로 `Copy`가 아니며, `let w = v;`에서 이동합니다.

</details>

**문제 3.** 다음 중 `Copy`가 **아닌** 타입은 무엇일까요?

1. `(i32, char)`
2. `[f64; 3]`
3. `&str`
4. `(u8, String)`

<details>
<summary>정답 보기</summary>

**4번**입니다. 튜플은 모든 원소가 `Copy`일 때만 `Copy`입니다. `String`이 `Copy`가 아니므로 `(u8, String)`도 아닙니다. 3번 `&str`은 공유 참조이며, 공유 참조는 `Copy`입니다(5장).

</details>

**문제 4.** 다음 프로그램의 출력은 무엇일까요?

```rust,ignore
struct D(&'static str);

impl Drop for D {
    fn drop(&mut self) {
        print!("{} ", self.0);
    }
}

fn main() {
    let _a = D("a");
    let _ = D("b");
    let _c = D("c");
}
```

<details>
<summary>정답 보기</summary>

**`b c a`** 입니다. `let _ = D("b");`는 값을 아무 변수에도 묶지 않으므로 그 문장이 끝나는 즉시 `b`가 해제됩니다. 나머지 지역 변수는 `main`이 끝날 때 선언의 역순, 즉 `_c`, `_a` 순서로 해제됩니다.

</details>

**문제 5.** 다음 코드는 컴파일될까요?

```rust,ignore
fn length(s: String) -> usize {
    s.len()
}

fn main() {
    let s = String::from("hi");
    let n = length(s.clone());
    println!("{s} {n}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `hi 2`입니다. 함수에는 복제본이 이동하고 원본 `s`는 그대로 남습니다. 다만 길이를 재기 위해 힙 할당과 복사를 하는 셈이므로 좋은 설계는 아닙니다. 5장에서 `fn length(s: &str)`로 고치는 법을 배웁니다.

</details>

**문제 6.** 다음 코드는 컴파일될까요?

```rust,ignore
struct Person {
    name: String,
    id: u32,
}

fn main() {
    let p = Person { name: String::from("Ferris"), id: 1 };
    let n = p.name;
    println!("{n} {}", p.id);
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** `p.name`이 부분 이동했지만, 이동하지 않은 필드 `p.id`는 따로 쓸 수 있습니다. `p` 전체를 쓰려고 했다면 `E0382`가 났을 것입니다.

</details>

**문제 7.** `let s2 = s1;`에서 `s1`이 `String`일 때 실제로 일어나는 일은 무엇일까요?

1. 힙의 문자열 데이터가 새 버퍼로 복사된다.
2. 스택의 포인터, 용량, 길이가 `s2`로 복사되고 `s1`은 무효가 된다.
3. 문자열의 참조 카운트가 1 증가한다.
4. `s1`과 `s2`가 같은 버퍼를 공유하고 나중에 둘 다 해제한다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 1번은 `clone()`의 동작이고, 3번은 17장의 `Rc`의 동작입니다. 4번은 이중 해제로 이어지므로 Rust가 막는 상황입니다.

</details>

**문제 8.** `Copy`와 `Drop`을 함께 구현할 수 없는 가장 직접적인 이유는 무엇일까요?

1. `Copy` 타입은 스택에만 존재할 수 있기 때문에
2. 비트 단위 복사본마다 해제 코드가 실행되어 같은 자원을 여러 번 정리하게 되기 때문에
3. `Drop`을 구현한 타입은 크기가 컴파일 시간에 정해지지 않기 때문에
4. 컴파일러가 두 트레이트의 메서드 이름 충돌을 해결하지 못하기 때문에

<details>
<summary>정답 보기</summary>

**2번**입니다. `Copy`는 "비트를 그대로 복사해도 안전하다"는 약속인데, 해제할 때 할 일이 있는 타입에서는 이 약속이 깨집니다. 1번과 3번은 사실이 아니며(`Box<T>` 같은 힙 소유 타입도 스택의 머리는 크기가 고정되어 있습니다), 4번의 메서드 충돌은 존재하지 않습니다.

</details>

## 연습 문제

연습 문제의 정답 코드와 테스트는 `code/ch04-ownership/src/solutions.rs`에 있습니다. 정답을 확인한 뒤 `cargo test -p ch04-ownership`으로 검증해 보십시오.

### 연습 문제 1: 컴파일 오류 고치기

다음 코드는 컴파일되지 않습니다. 오류의 원인을 설명하고, **두 가지 다른 방법**으로 고치십시오. 단, `print_twice`의 매개변수 타입을 참조로 바꾸는 방법은 쓰지 마십시오(5장에서 배울 세 번째 방법입니다).

```rust,compile_fail
fn print_twice(s: String) {
    println!("{s}");
    println!("{s}");
}

fn main() {
    let greeting = String::from("hi");
    print_twice(greeting);
    print_twice(greeting);
}
```

<details>
<summary>정답 보기</summary>

첫 번째 호출에서 `greeting`의 소유권이 `print_twice`의 매개변수로 이동하고, 함수가 끝날 때 문자열이 해제됩니다. 두 번째 호출에서는 이미 이동한 값을 넘기려 하므로 `E0382`가 납니다.

**방법 A: 복제본을 넘긴다.** 가장 간단하지만 호출할 때마다 할당이 일어납니다.

```rust
fn print_twice(s: String) {
    println!("{s}");
    println!("{s}");
}

fn main() {
    let greeting = String::from("hi");
    print_twice(greeting.clone());
    print_twice(greeting);
}
```

마지막 호출에는 원본을 넘겨도 됩니다. 그 뒤로 `greeting`을 쓰지 않기 때문입니다.

**방법 B: 소유권을 돌려받는다.** 할당은 없지만 시그니처가 번거로워집니다.

```rust
fn print_twice(s: String) -> String {
    println!("{s}");
    println!("{s}");
    s
}

fn main() {
    let greeting = String::from("hi");
    let greeting = print_twice(greeting); // shadowing
    print_twice(greeting);
}
```

두 방법 모두 불편함이 있다는 점이 핵심입니다. 이 불편함을 없애는 것이 5장의 참조입니다.

</details>

### 연습 문제 2: 복제 없이 나누기

문자열 벡터를 받아, 길이가 `limit` 이하인 단어와 그보다 긴 단어의 두 벡터로 나누는 함수를 작성하십시오. 원래 순서를 유지해야 하며, `clone()`을 쓰면 안 됩니다.

```rust,ignore
fn partition_by_len(words: Vec<String>, limit: usize) -> (Vec<String>, Vec<String>) {
    todo!()
}
```

**힌트**: `for` 반복문으로 벡터를 소비하면 각 원소의 소유권을 하나씩 얻을 수 있습니다.

<details>
<summary>정답 보기</summary>

```rust
fn partition_by_len(words: Vec<String>, limit: usize) -> (Vec<String>, Vec<String>) {
    let mut short = Vec::new();
    let mut long = Vec::new();
    for w in words {
        if w.len() <= limit {
            short.push(w);
        } else {
            long.push(w);
        }
    }
    (short, long)
}
```

`for w in words`가 벡터를 소비하면서 각 `String`의 소유권을 `w`로 넘겨주고, `push`가 그 소유권을 새 벡터로 옮깁니다. 정답 파일의 테스트 `partition_moves_without_cloning`은 이동 전후의 힙 버퍼 주소를 비교해 복제가 일어나지 않았음을 확인합니다.

16장에서 배울 이터레이터를 쓰면 한 줄로 쓸 수 있습니다. `words.into_iter().partition(|w| w.len() <= limit)`

</details>

### 연습 문제 3: 첫 원소를 맨 뒤로

벡터의 첫 번째 원소를 맨 뒤로 옮긴 벡터를 돌려주는 함수를 작성하십시오. 빈 벡터는 그대로 돌려줍니다. `clone()`을 쓰면 안 됩니다.

```rust,ignore
fn rotate_first_to_back(v: Vec<String>) -> Vec<String> {
    todo!()
}
```

<details>
<summary>정답 보기</summary>

```rust
fn rotate_first_to_back(mut v: Vec<String>) -> Vec<String> {
    if !v.is_empty() {
        let first = v.remove(0);
        v.push(first);
    }
    v
}
```

매개변수 앞의 `mut`에 주목하십시오. 소유권을 받은 값은 받은 쪽이 자유롭게 가변으로 다룰 수 있습니다. 호출한 쪽에서 `mut`로 선언했는지와는 무관합니다. 소유자가 바뀌었기 때문입니다.

`remove(0)`은 O(n)입니다. 표준 라이브러리의 `v.rotate_left(1)`은 원소를 제자리에서 회전시키며 같은 일을 합니다. 실무에서는 이 메서드를 쓰십시오.

</details>

### 연습 문제 4 (도전): 받은 편지함

다음 타입이 있습니다.

```rust
struct Inbox {
    messages: Vec<String>,
}
```

다음 두 함수를 작성하십시오.

1. `take_first(inbox: Inbox) -> (Option<String>, Inbox)`: 첫 메시지를 꺼내고 편지함을 돌려준다. 비어 있으면 `None`.
2. `into_messages(inbox: Inbox) -> Vec<String>`: 편지함을 소비해 메시지 벡터만 남긴다.

그리고 생각해 보십시오. `take_first`는 왜 `Inbox`를 다시 돌려줘야 할까요? 더 자연스러운 시그니처는 무엇일까요?

<details>
<summary>정답 보기</summary>

```rust
struct Inbox {
    messages: Vec<String>,
}

fn take_first(mut inbox: Inbox) -> (Option<String>, Inbox) {
    let first = if inbox.messages.is_empty() {
        None
    } else {
        Some(inbox.messages.remove(0))
    };
    (first, inbox)
}

fn into_messages(inbox: Inbox) -> Vec<String> {
    inbox.messages
}
```

`into_messages`는 구조체를 소비하면서 필드 하나를 이동시킵니다. 구조체의 나머지 부분(여기서는 없음)은 함수가 끝날 때 해제됩니다. 표준 라이브러리에서 이름이 `into_`로 시작하는 메서드(`into_iter`, `into_bytes`, `into_inner` 등)는 이처럼 자신을 소비하는 변환이라는 관례가 있습니다.

`take_first`가 편지함을 돌려줘야 하는 이유는, 소유권을 가져간 함수가 돌려주지 않으면 편지함이 함수 끝에서 해제되기 때문입니다. 함수가 원하는 것은 편지함을 **소유하는 것**이 아니라 **잠시 수정하는 것**입니다. 따라서 더 자연스러운 시그니처는 가변 참조를 쓰는 `fn take_first(inbox: &mut Inbox) -> Option<String>`이며, 7장에서 배울 메서드 문법으로는 `inbox.take_first()`가 됩니다. 이 형태가 바로 `Vec::pop`의 시그니처입니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 4.1절 "What Is Ownership?": 이 장과 같은 주제를 공식 문서의 관점에서 다룹니다.
- 『The Rust Reference』의 "Destructors" 절: 해제 순서 규칙의 정확한 명세입니다. 임시 값의 수명 연장 같은 세부 규칙이 궁금할 때 참고하십시오.
- `std::mem` 모듈 문서: `take`, `replace`, `swap`, `forget`의 정확한 동작과 용례를 설명합니다.

다음 장에서는 소유권을 넘기지 않고 값을 빌려 쓰는 방법, 즉 참조와 차용을 배웁니다. 이 장의 연습 문제에서 느낀 불편함이 어떻게 사라지는지 확인해 보십시오.
