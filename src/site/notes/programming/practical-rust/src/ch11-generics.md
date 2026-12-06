---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch11-generics/","dg-note-properties":{}}
---


# 11장 제네릭

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 중복된 코드를 제네릭 함수, 구조체, 열거형으로 일반화할 수 있다.
> - 타입 매개변수에 트레이트 바운드를 붙여 필요한 기능을 요구할 수 있다.
> - `impl` 블록을 모든 타입 인수에 대해, 또는 특정 타입이나 조건에 대해서만 정의할 수 있다.
> - 단형화가 무엇인지, 제네릭의 실행 비용과 코드 크기 비용이 어떻게 생기는지 설명할 수 있다.
> - const 제네릭으로 배열 길이나 행렬 모양 같은 값을 타입에 담을 수 있다.
> - 타입 매개변수의 기본값과 "안쪽 비제네릭 함수" 패턴을 쓸 수 있다.

지금까지 우리는 이미 많은 제네릭 타입을 썼습니다. `Vec<T>`, `Option<T>`, `Result<T, E>`, `HashMap<K, V>`가 모두 그렇습니다. 이 장에서는 그런 타입과 함수를 **직접 만드는** 법을 배웁니다.

**제네릭(generic)** 은 타입을 매개변수로 받는 코드입니다. 함수가 값을 매개변수로 받아 여러 값에 대해 같은 계산을 하듯이, 제네릭 코드는 타입을 매개변수로 받아 여러 타입에 대해 같은 코드를 씁니다. Java와 C#의 제네릭, C++의 템플릿과 같은 목적이지만, 구현 방식과 검사 시점이 다릅니다. 11.2절에서 그 차이를 자세히 봅니다.

이 장과 다음 장은 짝을 이룹니다. 제네릭 코드가 타입에 무엇을 요구할 수 있는지는 **트레이트**가 정하기 때문입니다. 이 장에서는 `PartialOrd`, `Copy`, `Display` 같은 표준 트레이트를 바운드로 쓰는 것까지만 다루고, 트레이트를 정의하고 구현하는 법은 12장에서 배웁니다.

## 11.1 제네릭 함수와 타입

### 제네릭 함수

**예제 11-1** 제네릭 함수 (`code/ch11-generics/examples/ex01_generic_fn.rs`)

```rust
//! 예제 11-1: 제네릭 함수.
//! 실행: cargo run -p ch11-generics --example ex01_generic_fn

// Two functions that differ only in the element type...
fn largest_i32(list: &[i32]) -> i32 {
    let mut largest = list[0];
    for &item in list {
        if item > largest {
            largest = item;
        }
    }
    largest
}

// ...become one generic function. `T: PartialOrd + Copy` says what T must support.
fn largest<T: PartialOrd + Copy>(list: &[T]) -> T {
    let mut largest = list[0];
    for &item in list {
        if item > largest {
            largest = item;
        }
    }
    largest
}

// A generic function that needs nothing from T at all.
fn swap_pair<A, B>(pair: (A, B)) -> (B, A) {
    let (a, b) = pair;
    (b, a)
}

fn main() {
    println!("largest_i32 = {}", largest_i32(&[34, 50, 25, 100, 65]));
    println!("largest i32  = {}", largest(&[34, 50, 25, 100, 65]));
    println!("largest f64  = {}", largest(&[1.5, -2.0, 9.25]));
    println!("largest char = {}", largest(&['y', 'm', 'a', 'q']));

    // T is inferred from the arguments, or given explicitly with the turbofish.
    let swapped = swap_pair((1, "one"));
    let explicit = swap_pair::<&str, bool>(("yes", true));
    println!("{swapped:?} {explicit:?}");

    // The standard library is full of generic functions.
    let biggest = std::cmp::max(3, 7);
    let parsed = "2.5".parse::<f32>().unwrap();
    println!("max = {biggest}, parsed = {parsed}");
}
```

```text
largest_i32 = 100
largest i32  = 100
largest f64  = 9.25
largest char = y
("one", 1) (true, "yes")
max = 7, parsed = 2.5
```

`largest_i32`는 `i32` 슬라이스에서만 동작합니다. `f64`나 `char`에도 같은 일을 하려면 함수를 복사해 타입만 바꿔야 할 것입니다. 제네릭 함수 `largest<T>`는 함수 이름 뒤의 꺾쇠괄호에 **타입 매개변수(type parameter)** `T`를 선언하고, 함수 본문과 시그니처에서 구체적인 타입 대신 `T`를 씁니다. 타입 매개변수의 이름은 관례상 대문자 한 글자(`T`, `U`, `K`, `V`, `E`)나 짧은 카멜 케이스 이름을 씁니다.

`T: PartialOrd + Copy` 부분이 **트레이트 바운드(trait bound)** 입니다. 함수 본문은 `item > largest`로 비교하고, `let mut largest = list[0];`처럼 슬라이스에서 값을 복사합니다. 그러니 `T`는 비교할 수 있어야 하고(`PartialOrd`) 복사할 수 있어야(`Copy`) 합니다. 바운드는 "이 함수를 쓰려면 `T`는 이런 능력을 가져야 한다"는 **계약**입니다. 바운드를 빠뜨리면 함수 정의 자체가 컴파일되지 않습니다(11.6절 실수 1).

`swap_pair<A, B>`처럼 타입 매개변수가 여러 개일 수도 있고, 바운드가 전혀 없을 수도 있습니다. `swap_pair`는 값을 옮기기만 할 뿐 비교하거나 출력하지 않으므로 아무 능력도 요구하지 않습니다.

타입 인수는 대부분 인수의 타입으로부터 추론됩니다. 추론할 수 없거나 명시하고 싶을 때는 2장에서 본 **터보피시**(`swap_pair::<&str, bool>(...)`)를 씁니다.

### 제네릭 구조체와 impl 블록

**예제 11-2** 제네릭 구조체와 impl 블록 (`code/ch11-generics/examples/ex02_generic_struct.rs`)

```rust
//! 예제 11-2: 제네릭 구조체와 impl 블록.
//! 실행: cargo run -p ch11-generics --example ex02_generic_struct

#[derive(Debug, Clone, Copy, PartialEq)]
struct Point<T> {
    x: T,
    y: T,
}

// Methods for every Point<T>
impl<T> Point<T> {
    fn new(x: T, y: T) -> Self {
        Point { x, y }
    }

    fn x(&self) -> &T {
        &self.x
    }

    fn swap(self) -> Point<T> {
        Point { x: self.y, y: self.x }
    }
}

// Methods only for Point<f64>
impl Point<f64> {
    fn distance_from_origin(&self) -> f64 {
        (self.x.powi(2) + self.y.powi(2)).sqrt()
    }
}

// Methods for Point<T> when T supports addition and copying
impl<T: std::ops::Add<Output = T> + Copy> Point<T> {
    fn sum(&self) -> T {
        self.x + self.y
    }
}

// Two type parameters, and a method that introduces more.
#[derive(Debug)]
struct Pair<X, Y> {
    first: X,
    second: Y,
}

impl<X, Y> Pair<X, Y> {
    fn mix<X2, Y2>(self, other: Pair<X2, Y2>) -> Pair<X, Y2> {
        Pair { first: self.first, second: other.second }
    }
}

fn main() {
    let int_point = Point::new(5, 10);
    let float_point = Point::new(3.0, 4.0);
    println!("{int_point:?} x = {}", int_point.x());
    println!("swapped = {:?}", int_point.swap());
    println!("distance = {}", float_point.distance_from_origin());
    println!("sums: {} and {}", int_point.sum(), float_point.sum());
    // int_point.distance_from_origin(); // error[E0599]: only defined for Point<f64>

    let a = Pair { first: 1, second: "one" };
    let b = Pair { first: 'x', second: 2.5 };
    println!("{:?}", a.mix(b));
}
```

```text
Point { x: 5, y: 10 } x = 5
swapped = Point { x: 10, y: 5 }
distance = 5
sums: 15 and 7
Pair { first: 1, second: 2.5 }
```

구조체도 타입 매개변수를 가질 수 있습니다. `Point<T>`는 두 필드가 **같은** 타입 `T`이므로 `Point { x: 5, y: 4.0 }`은 컴파일되지 않습니다(11.6절 실수 2). 두 필드의 타입이 달라도 된다면 `Pair<X, Y>`처럼 타입 매개변수를 두 개 둡니다.

제네릭 타입에 메서드를 정의하는 `impl` 블록에는 세 가지 형태가 있습니다. 이 구분은 제네릭을 쓰는 코드에서 매우 중요합니다.

| 형태 | 의미 | 예제 |
|---|---|---|
| `impl<T> Point<T>` | **모든** `T`에 대한 메서드 | `new`, `x`, `swap` |
| `impl Point<f64>` | `T`가 **정확히** `f64`일 때만 | `distance_from_origin` |
| `impl<T: 바운드> Point<T>` | `T`가 **조건을 만족할 때만** | `sum` (덧셈과 복사가 가능할 때) |

첫 번째 형태에서 `impl` 바로 뒤의 `<T>`는 "이 블록에서 `T`를 타입 매개변수로 쓰겠다"는 선언입니다. 이것이 없으면 `Point<T>`의 `T`를 `T`라는 이름의 구체적인 타입으로 해석합니다.

두 번째와 세 번째 형태는 **타입 인수에 따라 메서드가 있기도 하고 없기도 하게** 만듭니다. `Point<i32>`에는 `distance_from_origin`이 없으므로 호출하면 컴파일 오류입니다(11.6절 실수 3). `Vec<T>`의 `sort` 메서드가 `T: Ord`일 때만 존재하고, `HashMap`의 `insert`가 `K: Eq + Hash`일 때만 존재하는 것(10장 실수 4)도 같은 원리입니다. 그 덕분에 `Vec<f64>`라는 타입은 만들 수 있지만 `sort`는 호출할 수 없습니다.

`sum`의 바운드 `T: std::ops::Add<Output = T> + Copy`는 "`T`끼리 더할 수 있고 결과도 `T`이며, 복사할 수 있다"는 뜻입니다. `Add<Output = T>`의 문법은 12장에서 배웁니다.

`Pair::mix`처럼 메서드 자체가 추가로 타입 매개변수를 가질 수도 있습니다. 구조체의 타입 매개변수(`X`, `Y`)는 `impl` 뒤에, 메서드만의 타입 매개변수(`X2`, `Y2`)는 메서드 이름 뒤에 선언합니다.

### 제네릭 열거형

**예제 11-3** 제네릭 열거형과 제네릭 컬렉션 타입 (`code/ch11-generics/examples/ex03_generic_enum.rs`)

```rust
//! 예제 11-3: 제네릭 열거형과 제네릭 컬렉션 타입.
//! 실행: cargo run -p ch11-generics --example ex03_generic_enum

// The standard Option and Result are ordinary generic enums.
#[derive(Debug)]
enum Maybe<T> {
    Just(T),
    Nothing,
}

impl<T> Maybe<T> {
    fn map<U>(self, f: impl FnOnce(T) -> U) -> Maybe<U> {
        match self {
            Maybe::Just(v) => Maybe::Just(f(v)),
            Maybe::Nothing => Maybe::Nothing,
        }
    }

    fn unwrap_or(self, default: T) -> T {
        match self {
            Maybe::Just(v) => v,
            Maybe::Nothing => default,
        }
    }
}

// A generic container with a private Vec<T>.
#[derive(Debug)]
struct Stack<T> {
    items: Vec<T>,
}

impl<T> Stack<T> {
    fn new() -> Self {
        Stack { items: Vec::new() }
    }
    fn push(&mut self, item: T) {
        self.items.push(item);
    }
    fn pop(&mut self) -> Option<T> {
        self.items.pop()
    }
    fn peek(&self) -> Option<&T> {
        self.items.last()
    }
    fn len(&self) -> usize {
        self.items.len()
    }
}

fn main() {
    let a: Maybe<i32> = Maybe::Just(20);
    let b: Maybe<i32> = Maybe::Nothing;
    println!("{:?}", a.map(|n| n.to_string() + "!"));
    println!("{}", b.unwrap_or(0));

    let mut words: Stack<String> = Stack::new();
    words.push(String::from("generic"));
    words.push(String::from("stack"));
    println!("peek = {:?}, len = {}", words.peek(), words.len());

    let mut numbers = Stack::new(); // Stack<{integer}> -> Stack<i32> from the push below
    numbers.push(1);
    numbers.push(2);
    println!("pop = {:?}, pop = {:?}, pop = {:?}", numbers.pop(), numbers.pop(), numbers.pop());
}
```

```text
Just("20!")
0
peek = Some("stack"), len = 2
pop = Some(2), pop = Some(1), pop = None
```

`Maybe<T>`는 표준 라이브러리의 `Option<T>`와 같은 구조입니다. `Option`과 `Result`가 언어에 내장된 특별한 타입이 아니라 **평범한 제네릭 열거형**이라는 사실을 확인할 수 있습니다. `map` 메서드가 `Maybe<T>`를 받아 `Maybe<U>`를 돌려주는 것처럼, 메서드는 원래와 다른 타입 인수를 가진 값을 만들어 낼 수 있습니다. 매개변수 `f: impl FnOnce(T) -> U`는 "`T`를 받아 `U`를 돌려주는 함수(클로저)"라는 뜻으로, 15장에서 자세히 다룹니다.

`Stack<T>`는 7장 연습 문제 2의 `i32` 전용 스택을 제네릭으로 바꾼 것입니다. 바뀐 것은 `i32`를 `T`로 바꾼 것뿐입니다. 이 스택은 아무 바운드도 요구하지 않으므로 어떤 타입이든 담을 수 있습니다. `let mut numbers = Stack::new();`처럼 타입을 적지 않아도, 나중의 `push(1)`에서 `T`가 추론됩니다.

## 11.2 단형화와 비용

제네릭 코드는 실행 중에 어떻게 동작할까요? 언어마다 답이 다릅니다.

- **Java**는 **타입 소거(type erasure)** 를 씁니다. `List<String>`과 `List<Integer>`는 실행 중에 같은 `List`이며, 원소는 모두 객체 참조로 다뤄집니다. 정수도 객체로 박싱(boxing)해야 합니다.
- **C++** 는 템플릿을 타입마다 따로 펼칩니다. 다만 템플릿 본문은 **사용될 때** 검사되므로, 잘못된 타입으로 쓰면 템플릿 내부 깊은 곳에서 수백 줄짜리 오류가 납니다.
- **Rust**는 C++처럼 타입마다 따로 펼치되, C++과 달리 **정의할 때** 바운드로 검사합니다.

Rust 컴파일러는 제네릭 코드가 실제로 쓰인 타입마다 별도의 구체적인 코드를 생성합니다. 이 과정을 **단형화(monomorphization)** 라고 부릅니다. `largest`를 `i32`, `f64`, `char`로 호출했다면, 컴파일된 프로그램에는 `largest_i32`, `largest_f64`, `largest_char`에 해당하는 세 함수가 들어 있습니다.

**예제 11-4** 단형화: 제네릭은 타입마다 별도의 함수가 된다 (`code/ch11-generics/examples/ex04_monomorphization.rs`)

```rust
//! 예제 11-4: 단형화 - 제네릭은 타입마다 별도의 함수가 된다.
//! 실행: cargo run -p ch11-generics --example ex04_monomorphization

use std::any::type_name;
use std::mem::size_of;

fn describe<T>(_value: &T) -> String {
    format!("{} ({} bytes)", type_name::<T>(), size_of::<T>())
}

fn double<T: std::ops::Add<Output = T> + Copy>(x: T) -> T {
    x + x
}

struct Wrapper<T> {
    _value: T,
}

fn main() {
    println!("{}", describe(&1u8));
    println!("{}", describe(&1.0f64));
    println!("{}", describe(&"text"));
    println!("{}", describe(&vec![1, 2, 3]));

    // Each instantiation is a distinct function with its own address.
    let f_i32: fn(i32) -> i32 = double::<i32>;
    let f_f64: fn(f64) -> f64 = double::<f64>;
    println!("double::<i32> and double::<f64> are different functions: {}", f_i32 as usize != f_f64 as usize);
    println!("{} {}", f_i32(21), f_f64(1.25));

    // The size of a generic type depends on its type argument.
    println!("Wrapper<u8>  = {} bytes", size_of::<Wrapper<u8>>());
    println!("Wrapper<u64> = {} bytes", size_of::<Wrapper<u64>>());
    println!("Wrapper<()>  = {} bytes", size_of::<Wrapper<()>>());
}
```

```text
u8 (1 bytes)
f64 (8 bytes)
&str (16 bytes)
alloc::vec::Vec<i32> (24 bytes)
double::<i32> and double::<f64> are different functions: true
42 2.5
Wrapper<u8>  = 1 bytes
Wrapper<u64> = 8 bytes
Wrapper<()>  = 0 bytes
```

`double::<i32>`와 `double::<f64>`는 주소가 다른 별개의 함수입니다. `Wrapper<T>`의 크기도 `T`에 따라 달라집니다. Java였다면 모든 `Wrapper`가 같은 크기의 객체 참조를 담았을 것입니다.

단형화의 결과는 다음과 같습니다.

**실행 비용이 없습니다.** 각 사본은 그 타입에 맞게 완전히 최적화됩니다. `largest::<i32>`는 손으로 쓴 `largest_i32`와 똑같은 기계어가 됩니다. 박싱도, 간접 호출도, 실행 중 타입 검사도 없습니다. 이것이 7장에서 말한 **제로 비용 추상화**의 핵심 사례입니다.

**오류는 정의에서 잡힙니다.** 컴파일러는 제네릭 함수의 본문을 바운드만 보고 한 번 검사합니다. 본문이 바운드가 보장하는 것만 쓴다면, 그 바운드를 만족하는 어떤 타입으로 호출해도 컴파일이 성공함이 보장됩니다. 호출하는 쪽의 오류도 "이 타입은 `PartialOrd`를 구현하지 않는다"처럼 계약 수준에서 보고됩니다. C++ 템플릿의 악명 높은 오류 메시지가 생기지 않는 이유입니다.

**대신 컴파일 시간과 코드 크기가 늘어납니다.** 타입마다 사본이 생기므로 많은 타입으로 쓰인 큰 제네릭 함수는 실행 파일을 키우고 컴파일을 느리게 합니다. 11.5절에서 이를 줄이는 방법을 봅니다.

12장에서는 단형화 대신 실행 중에 함수를 고르는 **트레이트 객체(`dyn Trait`)** 를 배웁니다. 이 둘 사이의 선택이 Rust에서 다형성을 설계할 때의 핵심 결정입니다.

## 11.3 const 제네릭

타입 매개변수는 타입을 받습니다. **const 제네릭(const generics)** 은 **값**을 매개변수로 받습니다. 지금까지 배열 `[T; N]`의 길이 `N`이 타입의 일부라는 것을 보았는데, const 제네릭은 그 `N`을 우리 코드에서도 매개변수로 다룰 수 있게 해 줍니다(Rust 1.51).

**예제 11-5** const 제네릭 (`code/ch11-generics/examples/ex05_const_generics.rs`)

```rust
//! 예제 11-5: const 제네릭.
//! 실행: cargo run -p ch11-generics --example ex05_const_generics

/// Works for arrays of any length; N is part of the type.
fn sum<const N: usize>(values: [i32; N]) -> i32 {
    let mut total = 0;
    for v in values {
        total += v;
    }
    total
}

/// A matrix whose shape is checked at compile time.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Matrix<const R: usize, const C: usize> {
    data: [[i32; C]; R],
}

impl<const R: usize, const C: usize> Matrix<R, C> {
    fn new(data: [[i32; C]; R]) -> Self {
        Matrix { data }
    }

    fn transpose(&self) -> Matrix<C, R> {
        let mut out = [[0; R]; C];
        for i in 0..R {
            for j in 0..C {
                out[j][i] = self.data[i][j];
            }
        }
        Matrix { data: out }
    }

    /// (R x C) * (C x K) = (R x K). A shape mismatch does not compile.
    fn mul<const K: usize>(&self, other: &Matrix<C, K>) -> Matrix<R, K> {
        let mut out = [[0; K]; R];
        for i in 0..R {
            for j in 0..K {
                for k in 0..C {
                    out[i][j] += self.data[i][k] * other.data[k][j];
                }
            }
        }
        Matrix { data: out }
    }
}

fn main() {
    println!("sum of 3 = {}", sum([1, 2, 3]));
    println!("sum of 5 = {}", sum([1, 2, 3, 4, 5]));

    let a = Matrix::new([[1, 2, 3], [4, 5, 6]]); // 2 x 3
    let b = a.transpose(); // 3 x 2
    let c = a.mul(&b); // 2 x 2
    println!("a = {:?}", a.data);
    println!("b = {:?}", b.data);
    println!("a * b = {:?}", c.data);
    // a.mul(&a); // error[E0308]: expected `&Matrix<3, _>`, found `&Matrix<2, 3>`

    // Standard library examples: arrays implement traits for every N.
    let zeros: [u8; 4] = Default::default();
    println!("default array = {zeros:?}, equal arrays: {}", [1, 2] == [1, 2]);
}
```

```text
sum of 3 = 6
sum of 5 = 15
a = [[1, 2, 3], [4, 5, 6]]
b = [[1, 4], [2, 5], [3, 6]]
a * b = [[14, 32], [32, 77]]
default array = [0, 0, 0, 0], equal arrays: true
```

`fn sum<const N: usize>(values: [i32; N])`는 길이가 몇이든 배열을 받습니다. 슬라이스 `&[i32]`를 받는 것과 비슷해 보이지만, 길이가 **컴파일 시간에** 알려진다는 차이가 있습니다. 컴파일러는 반복문을 펼치거나 범위 검사를 없애는 최적화를 할 수 있고, 배열을 값으로 받을 수도 있습니다.

`Matrix<const R: usize, const C: usize>`가 const 제네릭의 진가를 보여 줍니다. 행렬의 모양(행 수와 열 수)이 타입에 들어 있으므로, `mul`의 시그니처 `fn mul<const K: usize>(&self, other: &Matrix<C, K>) -> Matrix<R, K>`는 행렬 곱셈의 규칙 "(R×C) × (C×K) = (R×K)"를 그대로 표현합니다. 모양이 맞지 않는 곱셈은 실행 중 오류가 아니라 **컴파일 오류**가 됩니다. `transpose`가 `Matrix<R, C>`를 `Matrix<C, R>`로 바꾸는 것도 타입에 드러납니다.

const 제네릭의 매개변수로는 현재 정수 타입, `bool`, `char`만 쓸 수 있으며, `N + 1` 같은 계산 결과를 타입에 쓰는 것은 아직 안정화되지 않았습니다. 이런 제약 안에서도 고정 크기 버퍼, 행렬, 벡터 연산처럼 크기가 의미를 가지는 타입에 유용합니다. 연습 문제 3에서 용량이 타입에 들어간 원형 버퍼를 만듭니다.

표준 라이브러리도 const 제네릭을 씁니다. 1.47 이전에는 배열의 트레이트 구현이 길이 32까지만 있었지만, 지금은 모든 `[T; N]`이 `Default`, `PartialEq`, `Debug` 등을 구현합니다.

## 11.4 타입 매개변수의 기본값

타입 매개변수에는 **기본값**을 줄 수 있습니다. 대부분의 사용자가 같은 타입을 쓰지만, 필요하면 바꿀 수 있게 하고 싶을 때 씁니다.

**예제 11-6** 타입 매개변수의 기본값과 코드 크기를 줄이는 안쪽 함수 패턴 (`code/ch11-generics/examples/ex06_defaults_and_size.rs`)

```rust
//! 예제 11-6: 타입 매개변수의 기본값과, 코드 크기를 줄이는 안쪽 함수 패턴.
//! 실행: cargo run -p ch11-generics --example ex06_defaults_and_size

use std::collections::HashMap;
use std::path::Path;

// A default type parameter: `Counter` alone means `Counter<u64>`.
#[derive(Debug, Default)]
struct Counter<T = u64> {
    count: T,
}

impl Counter {
    fn tick(&mut self) {
        self.count += 1;
    }
}

// The standard HashMap is `HashMap<K, V, S = RandomState>`.
type Scores = HashMap<String, u32>;

/// A generic, convenient front door that accepts &str, String, &Path, PathBuf ...
pub fn file_name_len<P: AsRef<Path>>(path: P) -> usize {
    // ...and a non-generic inner function that holds the real work.
    // Only the one-line wrapper is duplicated per type; `inner` is compiled once.
    fn inner(path: &Path) -> usize {
        path.file_name().map(|n| n.len()).unwrap_or(0)
    }
    inner(path.as_ref())
}

fn main() {
    let mut c = Counter::default();
    c.tick();
    c.tick();
    let small: Counter<u8> = Counter { count: 250 };
    println!("{c:?} {small:?}");

    let mut scores: Scores = HashMap::new();
    scores.insert("ann".into(), 90);
    println!("{scores:?}");

    println!("{}", file_name_len("/tmp/report.txt"));
    println!("{}", file_name_len(String::from("notes.md")));
    println!("{}", file_name_len(Path::new("/")));
}
```

```text
Counter { count: 2 } Counter { count: 250 }
{"ann": 90}
10
8
0
```

`struct Counter<T = u64>`로 선언하면, 타입 인수 없이 `Counter`라고 쓸 때 `Counter<u64>`가 됩니다. `impl Counter { ... }`의 `tick`도 `Counter<u64>`에만 정의됩니다.

표준 라이브러리의 `HashMap`이 대표적인 예입니다. 정의는 `HashMap<K, V, S = RandomState>`이며, 세 번째 매개변수 `S`는 해시 함수입니다. 대부분의 사용자는 `HashMap<K, V>`라고 쓰고 기본 해시 함수(SipHash)를 쓰지만, 10장에서 말한 더 빠른 해시 함수가 필요하면 `S`를 바꿀 수 있습니다. 12장에서 볼 연산자 트레이트 `Add<Rhs = Self>`도 기본값을 씁니다.

예제의 `type Scores = HashMap<String, u32>;`는 6장에서 쓴 **타입 별칭**입니다. 긴 제네릭 타입에 이름을 붙여 코드를 읽기 쉽게 합니다. 9장의 `anyhow::Result<T>`도 `Result<T, anyhow::Error>`의 별칭입니다.

## 11.5 제네릭과 코드 크기

단형화는 실행 비용이 없는 대신 코드 크기를 키울 수 있습니다. 대부분의 프로그램에서는 문제가 되지 않지만, 라이브러리에서 공개 API가 넓게 쓰인다면 신경 쓸 가치가 있습니다.

예제 11-6의 `file_name_len`이 표준 라이브러리에서 널리 쓰이는 해결책을 보여 줍니다. 공개 함수는 `P: AsRef<Path>`로 제네릭하게 받아 `&str`, `String`, `&Path`, `PathBuf` 등을 모두 편리하게 받지만, 실제 작업은 **제네릭이 아닌 안쪽 함수** `inner(path: &Path)`가 합니다. 그러면 타입마다 복제되는 것은 `inner(path.as_ref())`를 호출하는 한 줄짜리 바깥 함수뿐이고, 본문은 한 번만 컴파일됩니다. `std::fs::read_to_string` 같은 함수들이 실제로 이렇게 구현되어 있습니다.

코드 크기를 줄이는 다른 방법들은 다음과 같습니다.

- **타입에 의존하지 않는 부분을 분리합니다.** 제네릭 함수 안에서 `T`와 무관한 계산(문자열 처리, 입출력)은 별도 함수로 뺍니다.
- **트레이트 객체를 씁니다.** 성능이 결정적이지 않은 경로에서는 12장의 `&dyn Trait`가 사본을 하나만 만듭니다.
- **측정합니다.** `cargo bloat` 같은 도구로 어떤 함수가 몇 번 단형화되어 얼마나 차지하는지 확인할 수 있습니다(25장).

대부분의 경우 제네릭을 자유롭게 쓰고, 컴파일 시간이나 바이너리 크기가 실제 문제가 될 때 이 기법들을 적용하면 됩니다.

## 11.6 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch11-generics/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 바운드 없이 연산자 사용 (E0369)

```rust,compile_fail
fn largest<T>(list: &[T]) -> &T {
    let mut largest = &list[0];
    for item in list {
        if item > largest {
            largest = item;
        }
    }
    largest
}
```

```text
error[E0369]: binary operation `>` cannot be applied to type `&T`
 --> src/lib.rs:4:17
  |
4 |         if item > largest {
  |            ---- ^ ------- &T
  |            |
  |            &T
  |
help: consider restricting type parameter `T` with trait `PartialOrd`
  |
1 | fn largest<T: std::cmp::PartialOrd>(list: &[T]) -> &T {
  |             ++++++++++++++++++++++
```

11.2절에서 말한 "정의에서 검사한다"가 이 오류입니다. 이 함수를 아직 한 번도 호출하지 않았는데도 오류가 납니다. 바운드가 없는 `T`는 어떤 타입이든 될 수 있고, 그중에는 비교할 수 없는 타입도 있기 때문입니다. 컴파일러가 필요한 바운드를 정확히 제안합니다.

이 버전은 원소를 복사하지 않고 참조를 돌려주므로 `Copy` 바운드가 필요 없다는 점도 눈여겨보십시오. 예제 11-1의 `largest`는 `Copy`를 요구했기 때문에 `String` 슬라이스에는 쓸 수 없었지만, 이 버전은 `PartialOrd`만 요구하므로 `&[String]`에도 쓸 수 있습니다. **바운드는 적을수록 함수의 쓰임새가 넓어집니다.**

### 실수 2: 같은 T에 다른 타입 (E0308)

```rust,compile_fail
struct Point<T> { x: T, y: T }

fn main() {
    let p = Point { x: 5, y: 4.0 };
}
```

```text
error[E0308]: mismatched types
 --> src/main.rs:4:30
  |
4 |     let p = Point { x: 5, y: 4.0 };
  |                              ^^^ expected integer, found floating-point number
```

컴파일러는 `x: 5`에서 `T`가 정수 타입이라고 결정한 뒤, `y: 4.0`이 그와 맞지 않는다고 보고합니다. 의도에 따라 두 값을 같은 타입으로 맞추거나(`5.0`), 구조체에 타입 매개변수를 두 개 둡니다.

### 실수 3: 특정 타입에만 있는 메서드 호출 (E0599)

```rust,compile_fail
struct Point<T> { x: T, y: T }

impl Point<f64> {
    fn norm(&self) -> f64 { (self.x * self.x + self.y * self.y).sqrt() }
}

fn main() {
    let p = Point { x: 3, y: 4 };
    p.norm();
}
```

```text
error[E0599]: no method named `norm` found for struct `Point<{integer}>` in the current scope
 --> src/main.rs:9:7
  |
1 | struct Point<T> { x: T, y: T }
  | --------------- method `norm` not found for this struct
...
9 |     p.norm();
  |       ^^^^ method not found in `Point<{integer}>`
  |
  = note: the method was found for `Point<f64>`
```

`note:`가 핵심입니다. 메서드는 있지만 `Point<f64>`에만 있다는 것입니다. `Point { x: 3.0, y: 4.0 }`으로 만들거나, `norm`이 여러 타입에서 동작해야 한다면 바운드가 있는 `impl<T: ...> Point<T>`로 옮겨야 합니다. 정수 좌표의 노름(norm)은 정수가 아니므로 이 경우에는 `f64`로 변환하는 메서드를 따로 두는 것이 자연스럽습니다.

### 실수 4: 타입 인수를 추론할 수 없음 (E0282)

```rust,compile_fail
fn main() {
    let v = Vec::new();
    println!("{}", v.len());
}
```

```text
error[E0282]: type annotations needed for `Vec<_>`
 --> src/main.rs:2:9
  |
2 |     let v = Vec::new();
  |         ^   ---------- type must be known at this point
  |
help: consider giving `v` an explicit type, where the type for type parameter `T` is specified
  |
2 |     let v: Vec<T> = Vec::new();
  |          ++++++++
```

벡터에 원소를 하나도 넣지 않았으므로 `T`를 정할 단서가 없습니다. `len()`은 `T`와 무관하지만, 컴파일러는 모든 타입이 정해져야 코드를 생성할 수 있습니다(단형화). `help`의 `Vec<T>`에서 `T`는 실제 타입으로 바꿔 써야 하는 자리입니다. `let v: Vec<i32> = Vec::new();`나 `Vec::<i32>::new()`로 고칩니다.

### 실수 5: 모양이 맞지 않는 const 제네릭 (E0308)

```rust,compile_fail
fn dot<const N: usize>(a: [i32; N], b: [i32; N]) -> i32 {
    let mut s = 0;
    for i in 0..N { s += a[i] * b[i]; }
    s
}

fn main() {
    dot([1, 2, 3], [4, 5]);
}
```

```text
error[E0308]: mismatched types
 --> src/main.rs:8:20
  |
8 |     dot([1, 2, 3], [4, 5]);
  |     ---            ^^^^^^ expected an array with a size of 3, found one with a size of 2
  |     |
  |     arguments to this function are incorrect
  |
note: function defined here
 --> src/main.rs:1:4
  |
1 | fn dot<const N: usize>(a: [i32; N], b: [i32; N]) -> i32 {
  |    ^^^                              -----------
```

const 제네릭이 길이가 다른 벡터의 내적이라는 버그를 컴파일 시간에 잡았습니다. 슬라이스 `&[i32]`를 받는 버전이었다면 실행 중에 길이를 검사하거나, 검사를 잊으면 범위를 벗어나 패닉했을 것입니다.

## 11.7 설계 관점: 언제 제네릭으로 만들 것인가

제네릭은 강력하지만, 모든 코드를 제네릭으로 만들 필요는 없습니다.

**중복이 실제로 생겼을 때 일반화하라.** 처음부터 "나중에 다른 타입에도 쓸지 모른다"며 제네릭으로 만들면, 타입 매개변수와 바운드가 코드를 읽기 어렵게 만듭니다. 구체적인 타입으로 먼저 작성하고, 같은 코드를 두 번째 타입에 복사하려는 순간 제네릭으로 바꾸십시오. 예제 11-1의 `largest_i32`에서 `largest<T>`로 가는 과정이 그 순서입니다.

**바운드는 필요한 최소한으로.** 바운드는 호출하는 쪽에 대한 요구 사항입니다. 실수 1에서 본 것처럼 `Copy`를 요구하지 않는 설계로 바꾸면 더 많은 타입이 함수를 쓸 수 있습니다. 함수 본문에 꼭 필요한 능력만 요구하십시오.

**구조체 정의에는 바운드를 붙이지 말고 impl에 붙여라.** `struct Pair<T: PartialOrd> { ... }`처럼 정의에 바운드를 붙이면, 그 타입을 언급하는 모든 곳(함수 시그니처, 다른 구조체의 필드)에 바운드를 반복해야 합니다. 대신 `struct Pair<T>`로 정의하고, 바운드가 필요한 메서드만 `impl<T: PartialOrd> Pair<T>`에 모으는 것이 관례입니다. 연습 문제 2가 이 설계를 다룹니다. 표준 라이브러리의 `HashMap<K, V>` 정의에도 `K: Hash` 바운드가 없고, 메서드의 `impl` 블록에만 있습니다.

**타입으로 표현할 수 있는 제약은 타입으로.** const 제네릭의 행렬 예제처럼, "길이가 같아야 한다", "모양이 맞아야 한다" 같은 제약을 타입에 담으면 실행 중 검사와 그 검사를 잊는 버그가 함께 사라집니다. 7장의 뉴타입, 8장의 열거형 상태와 같은 원칙의 연장입니다.

## 요약

- 제네릭은 타입을 매개변수로 받는 코드다. 함수, 구조체, 열거형, 메서드가 타입 매개변수를 가질 수 있다.
- 트레이트 바운드(`T: PartialOrd + Copy`)는 타입 매개변수에 요구하는 능력이다. 본문은 바운드가 보장하는 것만 쓸 수 있다.
- `impl<T> Type<T>`는 모든 타입 인수에, `impl Type<f64>`는 특정 타입에만, `impl<T: Bound> Type<T>`는 조건을 만족할 때만 메서드를 정의한다.
- Rust는 단형화로 타입마다 별도의 코드를 생성한다. 실행 비용은 없지만 컴파일 시간과 코드 크기가 늘 수 있다. 제네릭 코드는 정의 시점에 바운드로 검사된다.
- const 제네릭(`const N: usize`)은 값을 타입 매개변수로 받아 배열 길이, 행렬 모양 같은 제약을 컴파일 시간에 검사한다.
- 타입 매개변수에 기본값을 줄 수 있다(`HashMap<K, V, S = RandomState>`). 타입 별칭으로 긴 타입에 이름을 붙인다.
- 제네릭 바깥 함수와 비제네릭 안쪽 함수로 나누면 코드 크기를 줄일 수 있다.
- 바운드는 최소한으로, 구조체 정의가 아니라 `impl` 블록에 붙인다.

## 퀴즈

**문제 1.** 다음 함수에 필요한 최소한의 트레이트 바운드는 무엇일까요?

```rust,ignore
fn print_twice<T>(value: T) {
    println!("{value} {value}");
}
```

1. `T: Copy`
2. `T: std::fmt::Display`
3. `T: std::fmt::Display + Copy`
4. `T: Clone + std::fmt::Debug`

<details>
<summary>정답 보기</summary>

**2번**입니다. `{value}`는 `Display`가 필요합니다. `println!`은 인수를 참조로 받으므로 `value`를 두 번 써도 이동이 일어나지 않아 `Copy`나 `Clone`은 필요 없습니다.

</details>

**문제 2.** 다음 코드는 컴파일될까요?

```rust,ignore
struct Wrapper<T> { value: T }

impl Wrapper<String> {
    fn len(&self) -> usize { self.value.len() }
}

fn main() {
    let w = Wrapper { value: vec![1, 2, 3] };
    println!("{}", w.len());
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다** (`E0599`). `len`은 `Wrapper<String>`에만 정의되어 있고, `w`는 `Wrapper<Vec<i32>>`입니다. `Vec`에도 `len`이 있지만, 그것은 `Wrapper`의 메서드가 아닙니다.

</details>

**문제 3.** 다음 중 단형화에 대한 설명으로 옳은 것은 무엇일까요?

1. 제네릭 함수는 실행 중에 타입을 검사하므로 약간 느리다.
2. 제네릭 함수는 쓰인 타입마다 별도의 코드가 생성된다.
3. 제네릭 함수의 오류는 그 함수를 호출하는 곳에서만 발견된다.
4. `Vec<i32>`와 `Vec<String>`은 실행 중에 같은 코드를 공유한다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 1번은 틀렸습니다. 실행 비용은 없습니다. 3번도 틀렸습니다. 제네릭 함수의 본문은 정의 시점에 바운드로 검사됩니다. 4번은 Java의 타입 소거에 대한 설명입니다.

</details>

**문제 4.** `fn first<const N: usize>(arr: [u8; N]) -> u8 { arr[0] }`을 `first([])`로 호출하면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**컴파일되지만 실행하면 패닉합니다**(`index out of bounds: the len is 0 but the index is 0`). `N`은 0으로 추론되고, 길이 0인 배열의 0번 원소에 접근하기 때문입니다. 제네릭 함수의 본문은 `N`을 모르는 상태에서 검사되므로 컴파일러는 이 문제를 미리 알려 주지 않습니다. const 제네릭은 길이를 타입에 담을 뿐, 길이에 대한 조건(`N > 0`)은 현재 안정 버전에서 표현할 수 없습니다. 빈 배열을 다뤄야 한다면 `arr.first().copied()`처럼 `Option`을 돌려주는 것이 안전합니다.

</details>

**문제 5.** 구조체 정의에 트레이트 바운드를 붙이는 대신 `impl` 블록에 붙이는 것이 권장되는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

정의에 바운드를 붙이면 그 타입을 언급하는 모든 곳(함수 시그니처, 다른 타입의 필드, 다른 `impl` 블록)에 같은 바운드를 반복해야 하고, 바운드가 필요 없는 메서드(`new`, `len` 등)까지 바운드를 만족하는 타입에서만 쓸 수 있게 되기 때문입니다. `impl` 블록에 붙이면 바운드가 실제로 필요한 메서드에만 적용됩니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch11-generics/src/solutions.rs`에 있습니다.

### 연습 문제 1: 최솟값과 최댓값

슬라이스를 한 번만 순회해 최솟값과 최댓값을 함께 돌려주는 제네릭 함수 `min_max<T: PartialOrd + Copy>(values: &[T]) -> Option<(T, T)>`를 작성하십시오. 빈 슬라이스에는 `None`을 돌려줍니다. 정수, 부동소수점, 문자로 테스트해 보십시오.

<details>
<summary>정답 보기</summary>

```rust
fn min_max<T: PartialOrd + Copy>(values: &[T]) -> Option<(T, T)> {
    let (&first, rest) = values.split_first()?;
    let (mut lo, mut hi) = (first, first);
    for &v in rest {
        if v < lo {
            lo = v;
        }
        if v > hi {
            hi = v;
        }
    }
    Some((lo, hi))
}
```

`split_first`는 슬라이스를 첫 원소와 나머지로 나눠 `Option<(&T, &[T])>`로 돌려줍니다. 비어 있으면 `?`로 바로 `None`을 돌려주므로, 빈 슬라이스에서 `values[0]`으로 패닉할 위험이 없습니다. 패턴 `(&first, rest)`는 첫 원소의 참조를 벗겨 값으로 복사합니다(`T: Copy`).

빈 슬라이스를 호출할 때 `min_max::<i32>(&[])`처럼 타입을 명시해야 하는 것은 실수 4와 같은 이유입니다.

</details>

### 연습 문제 2: 조건부 메서드

같은 타입의 값 두 개를 담는 `Pair<T>`를 만드십시오. 모든 `T`에 대해 `new`와 `swap`을 제공하고, `T`가 비교와 출력을 지원할 때만 큰 쪽을 설명하는 `describe_larger(&self) -> String`을 제공하십시오. 비교할 수 없는 타입의 `Pair`도 만들고 `swap`할 수 있어야 합니다.

<details>
<summary>정답 보기</summary>

```rust
use std::fmt::Display;

#[derive(Debug, Clone, PartialEq)]
pub struct Pair<T> {
    pub a: T,
    pub b: T,
}

impl<T> Pair<T> {
    pub fn new(a: T, b: T) -> Self {
        Pair { a, b }
    }
    pub fn swap(self) -> Self {
        Pair { a: self.b, b: self.a }
    }
}

impl<T: PartialOrd + Display> Pair<T> {
    pub fn describe_larger(&self) -> String {
        if self.a >= self.b {
            format!("a is larger or equal: {}", self.a)
        } else {
            format!("b is larger: {}", self.b)
        }
    }
}
```

11.7절의 원칙대로 구조체 정의에는 바운드가 없고, 두 `impl` 블록이 메서드를 나눠 가집니다. 정답 파일의 테스트는 `PartialOrd`도 `Display`도 구현하지 않는 `Opaque` 타입으로 `Pair`를 만들어 `swap`이 동작함을 확인합니다. 정의에 바운드를 붙였다면 이 테스트는 컴파일되지 않았을 것입니다.

구조체의 `#[derive(PartialEq)]`도 사실 조건부입니다. 파생된 구현은 `impl<T: PartialEq> PartialEq for Pair<T>`이므로, `Pair<Opaque>`는 비교할 수 없지만 그것 때문에 `Pair<Opaque>`를 만들 수 없는 것은 아닙니다.

</details>

### 연습 문제 3: 고정 용량 원형 버퍼

용량 `N`이 타입의 일부인 원형 버퍼 `RingBuffer<T, const N: usize>`를 만드십시오. 내부 저장소는 `[Option<T>; N]` 배열이며 힙 할당이 없어야 합니다.

- `push(value) -> Option<T>`: 가득 차 있으면 가장 오래된 원소를 밀어내고 그것을 돌려준다.
- `pop_oldest() -> Option<T>`: 가장 오래된 원소를 꺼낸다.
- `len`, `is_empty`, `capacity`

**힌트**: 크기 `N`의 `[Option<T>; N]` 배열을 만드는 데 `[None; N]`은 `T: Copy`일 때만 됩니다. `std::array::from_fn`을 찾아보십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct RingBuffer<T, const N: usize> {
    slots: [Option<T>; N],
    head: usize, // index of the oldest element
    len: usize,
}

impl<T, const N: usize> RingBuffer<T, N> {
    pub fn new() -> Self {
        RingBuffer { slots: std::array::from_fn(|_| None), head: 0, len: 0 }
    }

    pub fn push(&mut self, value: T) -> Option<T> {
        if N == 0 {
            return Some(value);
        }
        let tail = (self.head + self.len) % N;
        if self.len == N {
            let evicted = self.slots[tail].replace(value); // tail == head when full
            self.head = (self.head + 1) % N;
            evicted
        } else {
            self.slots[tail] = Some(value);
            self.len += 1;
            None
        }
    }

    pub fn pop_oldest(&mut self) -> Option<T> {
        if self.len == 0 {
            return None;
        }
        let v = self.slots[self.head].take();
        self.head = (self.head + 1) % N;
        self.len -= 1;
        v
    }
}
```

`[None; N]` 문법은 원소를 복사해 배열을 채우므로 `Option<T>: Copy`, 즉 `T: Copy`일 때만 쓸 수 있습니다. `std::array::from_fn(|_| None)`은 인덱스마다 클로저를 호출해 배열을 만들므로 어떤 `T`에도 쓸 수 있습니다.

가득 찼을 때는 `tail`이 `head`와 같아지므로, `Option::replace`로 가장 오래된 값을 꺼내면서 새 값을 넣고 `head`를 한 칸 옮깁니다. 4장에서 배운 "자리를 비우지 않고 꺼내기"(`take`, `replace`)가 여기서도 쓰입니다.

`N == 0`인 경우를 따로 처리한 점에 주목하십시오. 이 검사가 없으면 `% N`이 0으로 나누기가 되어 패닉합니다. `N`은 컴파일 시간 상수이므로, 컴파일러는 `N`이 0이 아닌 사본에서 이 검사를 최적화로 없앱니다.

</details>

### 연습 문제 4 (도전): 제네릭 격자

`width × height` 크기의 2차원 격자 `Grid<T>`를 `Vec<T>` 하나로 구현하십시오.

- `filled(width, height, value)`: 모든 칸을 `value`로 채운다(이 메서드에는 `T: Clone`이 필요하다).
- `get(x, y) -> Option<&T>`, `set(x, y, value) -> bool`: 범위를 벗어나면 `None`/`false`.
- `map<U>(&self, f) -> Grid<U>`: 모든 칸에 함수를 적용해 **원소 타입이 다른** 새 격자를 만든다.

<details>
<summary>정답 보기</summary>

```rust,ignore
impl<T: Clone> Grid<T> {
    pub fn filled(width: usize, height: usize, value: T) -> Self {
        Grid { width, height, cells: vec![value; width * height] }
    }
}

impl<T> Grid<T> {
    fn index(&self, x: usize, y: usize) -> Option<usize> {
        (x < self.width && y < self.height).then(|| y * self.width + x)
    }

    pub fn get(&self, x: usize, y: usize) -> Option<&T> {
        self.index(x, y).map(|i| &self.cells[i])
    }

    pub fn set(&mut self, x: usize, y: usize, value: T) -> bool {
        match self.index(x, y) {
            Some(i) => {
                self.cells[i] = value;
                true
            }
            None => false,
        }
    }

    pub fn map<U>(&self, f: impl Fn(&T) -> U) -> Grid<U> {
        let mut cells = Vec::with_capacity(self.cells.len());
        for c in &self.cells {
            cells.push(f(c));
        }
        Grid { width: self.width, height: self.height, cells }
    }
}
```

`filled`만 `T: Clone`을 요구하는 별도 `impl` 블록에 두어, 복제할 수 없는 타입의 격자도 다른 메서드는 쓸 수 있게 했습니다(`vec![value; n]`이 원소를 복제하기 때문입니다).

2차원 좌표를 1차원 인덱스로 바꾸는 계산과 범위 검사를 `index` 한 곳에 모았습니다. 6장의 `parse_number`와 같은 원칙입니다. `bool::then`은 조건이 참이면 `Some(클로저 결과)`를, 거짓이면 `None`을 돌려줍니다. `x < self.width`만 검사하고 `y`를 검사하지 않으면 `(5, 0)` 같은 좌표가 다른 행의 칸을 가리키는 미묘한 버그가 생기므로 두 축을 모두 검사해야 합니다.

`map`은 `Grid<T>`에서 `Grid<U>`를 만들므로, 숫자 격자를 문자 격자로 바꿔 출력하는 것처럼 원소 타입을 바꾸는 변환에 쓸 수 있습니다. `f: impl Fn(&T) -> U`는 15장에서 배울 클로저 매개변수입니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 10.1절 "Generic Data Types"
- 『The Rust Reference』의 "Generic parameters": const 제네릭을 포함한 제네릭 매개변수의 정확한 규칙
- Rust 블로그 "Const generics MVP hits beta!"(2021): const 제네릭이 도입된 배경과 현재의 제약

다음 장에서는 이 장에서 바운드로만 써 온 트레이트를 직접 정의하고 구현합니다. 제네릭과 트레이트가 만나면서 Rust의 추상화가 완성됩니다.
