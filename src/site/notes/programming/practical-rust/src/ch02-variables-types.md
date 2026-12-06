---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch02-variables-types/","dg-note-properties":{}}
---


# 2장 변수, 가변성, 기본 타입

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 불변 변수, `mut` 변수, 섀도잉의 차이를 설명하고 상황에 맞게 고를 수 있다.
> - Rust의 정수 타입을 고르고, 오버플로가 일어날 때의 동작과 이를 다루는 메서드를 설명할 수 있다.
> - 부동소수점의 함정을 알고, `as`, `From`, `TryFrom`으로 숫자 타입을 안전하게 변환할 수 있다.
> - `bool`, `char`, 튜플, 배열을 쓰고 그 메모리 표현을 설명할 수 있다.
> - 타입 추론이 언제 동작하고 언제 타입 표기가 필요한지 판단할 수 있다.
> - `const`와 `static`의 차이를 설명할 수 있다.

이 장은 다른 언어 경험이 있는 독자에게 익숙한 내용처럼 보입니다. 변수, 정수, 부동소수점, 배열은 어느 언어에나 있습니다. 하지만 Rust는 이 기초에서부터 다른 선택을 합니다. 변수는 기본적으로 불변이고, 정수 타입 사이의 암묵적 변환은 없으며, 정수 오버플로는 조용히 넘어가지 않습니다. 이 선택들은 모두 같은 철학에서 나옵니다. **의도는 코드에 드러나야 하고, 실수는 가능한 한 일찍 드러나야 한다**는 것입니다.

## 2.1 let과 불변성

Rust에서 변수는 `let`으로 선언하며, **기본적으로 불변(immutable)** 입니다. 한번 값을 묶으면(bind) 다른 값을 대입할 수 없습니다.

```rust,compile_fail
fn main() {
    let x = 5;
    x = 6; // error[E0384]: cannot assign twice to immutable variable `x`
    println!("{x}");
}
```

Rust 문서에서 변수를 "선언한다"는 말보다 "묶는다(bind)"는 말을 자주 쓰는 이유가 여기에 있습니다. `let x = 5;`는 "x라는 상자에 5를 넣는다"기보다 "5라는 값에 x라는 이름을 붙인다"에 가깝습니다.

왜 불변이 기본일까요? 프로그램을 읽을 때 가장 어려운 일 중 하나는 "이 변수의 값이 지금 무엇인가?"를 추적하는 것입니다. 변수가 불변이면 선언 한 줄만 보고 그 값을 알 수 있습니다. 변수가 변할 수 있다면 선언부터 지금 줄까지의 모든 코드를 살펴야 합니다. Rust는 변할 수 있는 변수에 `mut`을 붙이게 해서, 읽는 사람이 주의해야 할 곳을 표시합니다. 이 원칙은 5장에서 참조를 다룰 때 훨씬 큰 의미를 가집니다. 불변 참조와 가변 참조의 구분이 Rust의 동시성 안전성을 떠받치기 때문입니다.

## 2.2 mut와 섀도잉

### mut

값을 바꿔야 하는 변수는 `mut`을 붙여 선언합니다.

```rust
let mut count = 0;
count += 1;
count += 1;
println!("{count}"); // 2
```

`mut` 변수에 다른 값을 대입할 수는 있지만, **타입은 바꿀 수 없습니다.** `count`가 정수로 시작했다면 끝까지 정수입니다.

### 섀도잉

Rust에는 `mut` 말고도 같은 이름에 새 값을 붙이는 방법이 있습니다. 같은 이름으로 `let`을 다시 쓰는 **섀도잉(shadowing)** 입니다.

**예제 2-1** 불변성, mut, 섀도잉 (`code/ch02-variables-types/examples/ex01_mutability.rs`)

```rust
//! 예제 2-1: 불변성, mut, 섀도잉.
//! 실행: cargo run -p ch02-variables-types --example ex01_mutability

fn main() {
    // Bindings are immutable by default.
    let x = 5;
    println!("x = {x}");
    // x = 6; // error[E0384]: cannot assign twice to immutable variable `x`

    // `mut` allows reassignment, but the type stays the same.
    let mut count = 0;
    count += 1;
    count += 1;
    println!("count = {count}");

    // Shadowing creates a *new* binding with the same name.
    let spaces = "   ";
    let spaces = spaces.len(); // &str -> usize: allowed, it is a new variable
    println!("spaces = {spaces}");

    // Shadowing is scoped: the inner binding disappears with the block.
    let level = 1;
    {
        let level = level * 10;
        println!("inner level = {level}");
    }
    println!("outer level = {level}");

    // A common idiom: parse and shadow, then the value is immutable again.
    let input = "42";
    let input: i32 = input.parse().expect("not a number");
    println!("parsed input + 1 = {}", input + 1);
}
```

```text
x = 5
count = 2
spaces = 3
inner level = 10
outer level = 1
parsed input + 1 = 43
```

섀도잉은 기존 변수를 바꾸는 것이 아니라 **같은 이름의 새 변수를 만드는 것**입니다. 이전 변수는 가려질(shadowed) 뿐입니다. 그래서 `mut`과 달리 다음이 가능합니다.

- **타입을 바꿀 수 있습니다.** `spaces`는 `&str`에서 `usize`로 바뀌었습니다. 새 변수이므로 새 타입을 가질 수 있습니다.
- **스코프가 끝나면 원래 변수가 돌아옵니다.** 안쪽 블록의 `level`은 블록이 끝나면 사라지고, 바깥 `level`이 다시 보입니다.
- **결과는 다시 불변입니다.** `let input: i32 = input.parse()...` 이후의 `input`은 불변 변수입니다.

마지막 패턴은 Rust 코드에서 매우 흔합니다. 문자열 입력을 받아 숫자로 바꾸거나, 원본 데이터를 정제한 결과에 같은 이름을 붙이는 경우입니다. 다른 언어였다면 `input_str`, `input_num`처럼 이름을 지어내야 했을 것입니다. 섀도잉은 "이 값은 같은 개념이지만 형태가 바뀌었다"는 의도를 표현합니다.

| | `mut` | 섀도잉 |
|---|---|---|
| 하는 일 | 같은 변수의 값을 바꾼다 | 같은 이름의 새 변수를 만든다 |
| 타입 변경 | 불가 | 가능 |
| 그 뒤의 가변성 | 계속 가변 | 새 `let`에 `mut`이 없으면 불변 |
| 쓰는 곳 | 누적, 카운터, 반복 중 갱신 | 형태 변환(파싱, 정제), 단계별 가공 |

> **주의**: 섀도잉은 강력하지만 남용하면 읽기 어려워집니다. 같은 함수 안에서 같은 이름이 서로 무관한 의미로 여러 번 다시 묶이면 혼란스럽습니다. 섀도잉은 "같은 개념의 다음 단계"를 표현할 때만 쓰십시오.

## 2.3 정수와 오버플로 규칙

### 정수 타입

Rust의 정수 타입은 부호 여부와 비트 수가 이름에 그대로 드러납니다.

| 비트 | 부호 있음 | 부호 없음 | 부호 있음 범위 |
|---|---|---|---|
| 8 | `i8` | `u8` | -128 ~ 127 |
| 16 | `i16` | `u16` | -32,768 ~ 32,767 |
| 32 | `i32` | `u32` | 약 ±21억 |
| 64 | `i64` | `u64` | 약 ±922경 |
| 128 | `i128` | `u128` | 약 ±1.7 × 10³⁸ |
| 포인터 크기 | `isize` | `usize` | 64비트 시스템에서 `i64`와 같음 |

어떤 타입을 써야 할지는 다음 기준으로 정합니다.

- **특별한 이유가 없으면 `i32`.** 타입을 표기하지 않은 정수 리터럴의 기본 타입이며, 대부분의 시스템에서 빠릅니다.
- **인덱스와 길이는 `usize`.** 배열 인덱스, 컬렉션의 길이, 메모리 크기는 모두 `usize`입니다. `v.len()`의 반환 타입이 `usize`이므로 이것과 비교하거나 계산할 값도 `usize`로 맞추게 됩니다.
- **바이트 데이터는 `u8`.** 파일 내용, 네트워크 패킷, 이미지 픽셀 등입니다.
- **범위가 정해진 값은 그 범위에 맞는 타입.** 음수가 될 수 없는 값은 부호 없는 타입으로 표현하면 잘못된 값을 타입 수준에서 막을 수 있습니다.

다른 언어와 비교하면, C의 `int`나 `long`처럼 플랫폼에 따라 크기가 달라지는 타입이 없다는 점(`isize`/`usize` 제외)과, Java처럼 부호 없는 타입이 없는 언어와 달리 모든 크기의 부호 없는 타입이 있다는 점이 다릅니다.

### 정수 리터럴

**예제 2-2** 정수 타입, 리터럴, 오버플로를 다루는 메서드 (`code/ch02-variables-types/examples/ex02_integers.rs`)

```rust
//! 예제 2-2: 정수 타입, 리터럴, 오버플로를 다루는 메서드.
//! 실행: cargo run -p ch02-variables-types --example ex02_integers

fn main() {
    // Literal forms
    let million = 1_000_000; // underscores for readability; type i32 by default
    let hex = 0xff;
    let octal = 0o77;
    let binary = 0b1111_0000;
    let byte = b'A'; // u8
    let suffixed = 42u64;
    println!("{million} {hex} {octal} {binary} {byte} {suffixed}");

    // Ranges of some integer types
    println!("i8:  {} ..= {}", i8::MIN, i8::MAX);
    println!("u8:  {} ..= {}", u8::MIN, u8::MAX);
    println!("i32: {} ..= {}", i32::MIN, i32::MAX);
    println!("usize is {} bits on this machine", usize::BITS);

    // Explicit overflow handling
    let x: u8 = 250;
    println!("checked_add(10):     {:?}", x.checked_add(10));
    println!("checked_add(5):      {:?}", x.checked_add(5));
    println!("wrapping_add(10):    {}", x.wrapping_add(10));
    println!("saturating_add(10):  {}", x.saturating_add(10));
    println!("overflowing_add(10): {:?}", x.overflowing_add(10));

    // Integer division truncates toward zero; % keeps the sign of the dividend.
    println!("7 / 2 = {}, -7 / 2 = {}", 7 / 2, -7 / 2);
    println!("7 % 3 = {}, -7 % 3 = {}, (-7i32).rem_euclid(3) = {}", 7 % 3, -7 % 3, (-7i32).rem_euclid(3));
}
```

```text
1000000 255 63 240 65 42
i8:  -128 ..= 127
u8:  0 ..= 255
i32: -2147483648 ..= 2147483647
usize is 64 bits on this machine
checked_add(10):     None
checked_add(5):      Some(255)
wrapping_add(10):    4
saturating_add(10):  255
overflowing_add(10): (4, true)
7 / 2 = 3, -7 / 2 = -3
7 % 3 = 1, -7 % 3 = -1, (-7i32).rem_euclid(3) = 2
```

리터럴에는 밑줄을 넣어 읽기 쉽게 할 수 있고(`1_000_000`), 접두사로 진법을 정할 수 있으며(`0x`, `0o`, `0b`), 접미사로 타입을 정할 수 있습니다(`42u64`, `7i8`). `b'A'`는 ASCII 문자의 바이트 값(`u8`)입니다.

### 오버플로: 조용히 넘어가지 않는다

`u8` 변수에 250이 들어 있는데 10을 더하면 어떻게 될까요? 결과 260은 `u8`의 범위를 넘습니다. 언어마다 답이 다릅니다. C에서 부호 있는 정수의 오버플로는 정의되지 않은 동작이고, Java는 조용히 값을 감싸며(wrap), Python은 정수의 크기 제한이 없습니다.

Rust의 답은 **빌드 프로필에 따라 다르지만, 어느 쪽도 정의되지 않은 동작은 아니다**입니다.

- **디버그 빌드**(`cargo build`, `cargo test`): 오버플로가 일어나면 **패닉(panic)** 합니다. 프로그램이 `attempt to add with overflow` 메시지와 함께 멈춥니다.
- **릴리스 빌드**(`cargo build --release`): 검사를 생략하고 2의 보수 방식으로 **값을 감쌉니다**(250 + 10 = 4). 검사 비용을 없애기 위해서입니다.

디버그 빌드에서 패닉하는 이유는, 개발과 테스트 중에 오버플로 버그를 일찍 발견하기 위해서입니다. 릴리스 빌드에서 감싸는 동작은 "오버플로는 버그이며, 버그가 있는 코드의 결과는 감싸진 값이다"라는 의미입니다. 즉 **두 경우 모두 오버플로를 버그로 취급합니다.** 감싸는 동작에 기대는 코드를 작성하면 안 됩니다. 필요하다면 `Cargo.toml`에서 릴리스 빌드에도 검사를 켤 수 있습니다(`[profile.release]`에 `overflow-checks = true`).

오버플로가 예상되는 계산이라면, 원하는 동작을 **메서드로 명시**합니다.

| 메서드 | 오버플로 시 결과 | 쓰는 곳 |
|---|---|---|
| `checked_add` | `None` (정상이면 `Some(값)`) | 오버플로를 오류로 처리해야 할 때 |
| `wrapping_add` | 감싼 값 | 해시 계산, 난수 생성처럼 감싸기가 의도인 경우 |
| `saturating_add` | 타입의 최댓값 또는 최솟값 | 음량, 체력처럼 한계에서 멈추는 값 |
| `overflowing_add` | `(감싼 값, 오버플로 여부)` | 다중 정밀도 산술처럼 올림수가 필요한 경우 |

덧셈뿐 아니라 `sub`, `mul`, `div`, `pow` 등에도 같은 이름 규칙의 메서드가 있습니다. `checked_add`가 돌려주는 `Option`은 "값이 있거나 없음"을 표현하는 타입으로, 8장에서 자세히 다룹니다.

### 나눗셈과 나머지

정수 나눗셈은 0 쪽으로 버립니다(`-7 / 2 == -3`). 나머지 연산자 `%`의 결과는 피제수(나뉘는 수)의 부호를 따릅니다(`-7 % 3 == -1`). 수학적인 나머지(항상 0 이상)가 필요하다면 `rem_euclid`를 씁니다. 배열 인덱스를 순환시킬 때처럼 음수가 나오면 안 되는 경우에 유용합니다. 정수를 0으로 나누면 빌드 프로필과 관계없이 항상 패닉합니다.

## 2.4 부동소수점, bool, char

### 부동소수점

부동소수점 타입은 `f32`와 `f64` 두 가지이며, 기본은 `f64`입니다. 현대 CPU에서 `f64`는 `f32`와 속도 차이가 거의 없고 정밀도는 훨씬 높습니다. 둘 다 IEEE 754 표준을 따르므로 다른 언어와 똑같은 함정이 있습니다.

**예제 2-3** 부동소수점과 as 변환 (`code/ch02-variables-types/examples/ex03_floats_casts.rs`)

```rust
//! 예제 2-3: 부동소수점과 as 변환.
//! 실행: cargo run -p ch02-variables-types --example ex03_floats_casts

fn main() {
    let a: f64 = 0.1 + 0.2;
    println!("0.1 + 0.2 = {a}");
    println!("0.1 + 0.2 == 0.3 ? {}", a == 0.3);
    println!("close enough ? {}", (a - 0.3).abs() < f64::EPSILON);

    let nan = f64::NAN;
    println!("NaN == NaN ? {}", nan == nan);
    println!("is_nan ? {}", nan.is_nan());
    println!("1.0 / 0.0 = {}", 1.0_f64 / 0.0);

    // `as` conversions between numeric types
    let big: i32 = 300;
    println!("300 as u8   = {}", big as u8); // keeps the low 8 bits
    println!("-1 as u8    = {}", -1i32 as u8);
    println!("3.99 as i32 = {}", 3.99_f64 as i32); // truncates toward zero
    println!("-3.99 as i32 = {}", -3.99_f64 as i32);
    println!("1e10 as i32 = {}", 1e10_f64 as i32); // saturates
    println!("NaN as i32  = {}", f64::NAN as i32); // becomes 0

    // Lossless conversions with From / TryFrom
    let small: u8 = 200;
    let widened = u32::from(small);
    let narrowed = u8::try_from(300_i32);
    println!("u32::from(200u8) = {widened}, u8::try_from(300) = {narrowed:?}");
}
```

```text
0.1 + 0.2 = 0.30000000000000004
0.1 + 0.2 == 0.3 ? false
close enough ? true
NaN == NaN ? false
is_nan ? true
1.0 / 0.0 = inf
300 as u8   = 44
-1 as u8    = 255
3.99 as i32 = 3
-3.99 as i32 = -3
1e10 as i32 = 2147483647
NaN as i32  = 0
u32::from(200u8) = 200, u8::try_from(300) = Err(TryFromIntError(PosOverflow))
```

`0.1`과 `0.2`는 2진수로 정확히 표현할 수 없으므로, 부동소수점 값은 `==`로 비교하지 말고 허용 오차 안에 있는지로 비교해야 합니다. 예제의 `f64::EPSILON`은 1 근처에서의 간격이므로 0에서 멀리 떨어진 큰 값에는 너무 작습니다. 실무에서는 값의 크기에 비례하는 상대 오차를 쓰는 것이 안전합니다.

**NaN**(Not a Number)은 자기 자신과도 같지 않습니다. 이 성질 때문에 Rust에서 부동소수점 타입은 "완전한 동등성"을 뜻하는 `Eq` 트레이트와 "완전한 순서"를 뜻하는 `Ord` 트레이트를 구현하지 않습니다. 그 결과 `f64` 벡터는 `sort()`로 바로 정렬할 수 없고 `sort_by(|a, b| a.total_cmp(b))`처럼 비교 방법을 명시해야 하며, `f64`는 `HashMap`의 키가 될 수 없습니다. 다른 언어에서 조용히 이상한 결과를 내던 문제를 타입 시스템이 미리 막는 사례입니다. 트레이트는 12장에서 자세히 다룹니다.

### 숫자 타입 변환

Rust에는 숫자 타입 사이의 **암묵적 변환이 없습니다.** `i32`와 `i64`를 더하려면 한쪽을 명시적으로 변환해야 합니다. 변환 방법은 세 가지입니다.

| 방법 | 손실 가능성 | 실패 시 | 예 |
|---|---|---|---|
| `T::from(x)` | 없음(넓히는 변환만 제공) | 컴파일 오류 | `u32::from(200u8)` |
| `T::try_from(x)` | 확인함 | `Err` 반환 | `u8::try_from(300)` |
| `x as T` | 있음 | 조용히 자르거나 포화 | `300 as u8 == 44` |

`as`의 동작은 정확히 정의되어 있지만 직관적이지 않을 수 있습니다. 정수를 더 작은 정수로 바꾸면 아래쪽 비트만 남고(300은 2진수로 `1_0010_1100`이므로 아래 8비트 `0010_1100` = 44), 부동소수점을 정수로 바꾸면 0 쪽으로 버리되 범위를 넘으면 최댓값이나 최솟값으로 **포화**하고 NaN은 0이 됩니다.

권장하는 원칙은 다음과 같습니다. **값을 잃을 수 없는 변환에는 `from`을, 잃을 수 있는 변환에는 `try_from`을 쓰고, `as`는 손실이 의도된 경우(예: 해시 값의 아래 비트만 쓰기)나 부동소수점과 정수 사이의 변환에만 씁니다.** `as`는 코드를 리뷰할 때 "여기서 값이 잘릴 수 있는가?"를 확인해야 하는 표시로 받아들이십시오.

### bool과 char

**예제 2-4** bool과 char (`code/ch02-variables-types/examples/ex04_bool_char.rs`)

```rust
//! 예제 2-4: bool과 char.
//! 실행: cargo run -p ch02-variables-types --example ex04_bool_char

fn main() {
    let ready = true;
    let done: bool = false;
    println!("ready && !done = {}", ready && !done);

    // char is a Unicode scalar value: always 4 bytes.
    let letters = ['a', 'Z', '한', '🦀'];
    for c in letters {
        println!(
            "{c:?}: U+{:04X}, {} byte(s) in UTF-8, alphabetic = {}",
            c as u32,
            c.len_utf8(),
            c.is_alphabetic()
        );
    }
    println!("size_of::<char>() = {}", std::mem::size_of::<char>());

    // Digits and case conversion
    println!("'7'.to_digit(10) = {:?}", '7'.to_digit(10));
    println!("'x'.to_ascii_uppercase() = {}", 'x'.to_ascii_uppercase());
}
```

```text
ready && !done = true
'a': U+0061, 1 byte(s) in UTF-8, alphabetic = true
'Z': U+005A, 1 byte(s) in UTF-8, alphabetic = true
'한': U+D55C, 3 byte(s) in UTF-8, alphabetic = true
'🦀': U+1F980, 4 byte(s) in UTF-8, alphabetic = false
size_of::<char>() = 4
'7'.to_digit(10) = Some(7)
'x'.to_ascii_uppercase() = X
```

`bool`은 `true`와 `false` 두 값을 가지며 1바이트를 차지합니다. Rust에는 **참 같은 값(truthy)이 없습니다.** C나 Python처럼 0이나 빈 문자열을 조건으로 쓸 수 없고, 조건에는 반드시 `bool`이 와야 합니다(3장).

`char`는 작은따옴표로 쓰며, ASCII 문자 하나가 아니라 **유니코드 스칼라 값(Unicode scalar value)** 하나를 표현합니다. 그래서 한글이나 이모지도 `char` 하나에 담기고, `char`는 항상 4바이트입니다. 반면 문자열(`String`, `&str`)은 UTF-8로 인코딩되어 문자마다 1~4바이트를 차지합니다. 예제의 `len_utf8()`이 그 크기를 보여 줍니다. 이 차이 때문에 문자열의 n번째 문자에 인덱스로 바로 접근할 수 없는데, 그 이유는 5장과 10장에서 다룹니다.

> **참고**: 사용자가 "한 글자"로 인식하는 단위는 `char`와 다를 수 있습니다. 예를 들어 국기 이모지 🇰🇷는 `char` 두 개로 이루어져 있습니다. 이런 단위(grapheme cluster)를 다루려면 `unicode-segmentation` 같은 크레이트가 필요합니다.

## 2.5 튜플과 배열

여러 값을 묶는 기본 타입은 튜플과 배열 두 가지입니다.

**예제 2-5** 튜플과 배열 (`code/ch02-variables-types/examples/ex05_tuples_arrays.rs`)

```rust
//! 예제 2-5: 튜플과 배열.
//! 실행: cargo run -p ch02-variables-types --example ex05_tuples_arrays

fn main() {
    // Tuples group values of different types.
    let record: (&str, u32, f64) = ("Ferris", 8, 1.5);
    println!("name = {}, age = {}, height = {}", record.0, record.1, record.2);
    let (name, age, _) = record; // destructuring
    println!("{name} is {age}");

    // The empty tuple `()` is the "unit" value.
    let unit = ();
    println!("unit = {unit:?}, size = {}", std::mem::size_of::<()>());

    // Arrays have a fixed length that is part of the type.
    let primes: [u32; 5] = [2, 3, 5, 7, 11];
    let zeros = [0u8; 4];
    println!("primes = {primes:?}, len = {}", primes.len());
    println!("zeros = {zeros:?}");
    println!("first = {}, last = {}", primes[0], primes[primes.len() - 1]);

    // Indexing is bounds-checked at run time; get() returns an Option instead.
    let i = 10;
    println!("primes.get({i}) = {:?}", primes.get(i));
    println!("primes.get(2) = {:?}", primes.get(2));

    let mut grid = [[0; 3]; 2]; // 2 rows x 3 columns
    grid[1][2] = 9;
    println!("grid = {grid:?}");
}
```

```text
name = Ferris, age = 8, height = 1.5
Ferris is 8
unit = (), size = 0
primes = [2, 3, 5, 7, 11], len = 5
zeros = [0, 0, 0, 0]
first = 2, last = 11
primes.get(10) = None
primes.get(2) = Some(5)
grid = [[0, 0, 0], [0, 0, 9]]
```

**튜플(tuple)** 은 타입이 서로 다른 값을 고정된 개수만큼 묶습니다. `.0`, `.1`처럼 위치로 접근하거나, `let (name, age, _) = record;`처럼 **구조 분해(destructuring)** 로 한꺼번에 꺼냅니다. `_`는 "이 자리의 값은 필요 없다"는 뜻입니다. 함수에서 여러 값을 돌려줄 때 주로 씁니다(3장). 필드에 이름을 붙이고 싶다면 7장의 구조체를 씁니다.

원소가 없는 튜플 `()`는 **유닛(unit)** 이라고 부르며, 크기가 0인 값입니다. "의미 있는 값이 없음"을 표현합니다. 반환값을 적지 않은 함수는 실제로는 `()`를 돌려주며, 이것은 3장에서 표현식을 다룰 때 중요해집니다.

**배열(array)** 은 같은 타입의 값을 고정된 개수만큼 묶습니다. 타입 표기 `[u32; 5]`에서 볼 수 있듯이 **길이가 타입의 일부**입니다. `[u32; 5]`와 `[u32; 6]`은 서로 다른 타입이며, 배열의 길이는 컴파일 시간에 정해져야 합니다. `[0u8; 4]`처럼 같은 값을 반복하는 문법도 있습니다. 배열은 스택에 놓이며, 길이가 바뀌어야 한다면 10장의 `Vec`을 씁니다.

배열 인덱스는 **실행 시간에 범위를 검사합니다.** `primes[10]`은 패닉하며, 다른 메모리를 읽는 일은 일어나지 않습니다. C에서 이런 실수는 버퍼 오버플로 취약점이 됩니다. 인덱스가 범위 안인지 확신할 수 없다면 `get(i)`을 쓰면 됩니다. `get`은 패닉 대신 `Option`을 돌려줍니다. 컴파일러가 범위를 벗어남을 미리 알 수 있는 경우(예: 길이 5인 배열에 상수 인덱스 10)는 컴파일 시간에 오류를 냅니다.

## 2.6 타입 추론과 타입 표기

Rust는 정적 타입 언어이지만 대부분의 변수에 타입을 적을 필요가 없습니다. 컴파일러가 **타입 추론(type inference)** 으로 알아내기 때문입니다. 추론은 변수의 선언뿐 아니라 그 뒤에 변수가 어떻게 쓰이는지까지 보고 이루어집니다.

```rust
let mut values = Vec::new(); // the element type is not known yet
values.push(1u8);            // now it is: Vec<u8>
```

타입 표기가 필요한 경우는 크게 세 가지입니다.

1. **여러 타입이 가능한데 정보가 부족할 때.** 대표적인 예가 문자열 파싱입니다. `"42".parse()`는 정수, 부동소수점, IP 주소 등 여러 타입으로 파싱할 수 있으므로, 어떤 타입으로 파싱할지 알려 줘야 합니다.
2. **기본값과 다른 타입을 원할 때.** `let x = 5;`는 `i32`이므로 `u64`가 필요하면 `let x: u64 = 5;` 또는 `let x = 5u64;`라고 씁니다.
3. **함수의 시그니처.** 매개변수와 반환값의 타입은 항상 적어야 합니다(3장). 함수의 경계가 곧 문서이자 계약이기 때문입니다.

파싱처럼 함수 호출에 타입을 알려 주는 방법은 두 가지입니다.

```rust
let a: i32 = "42".parse().unwrap(); // annotate the variable
let b = "42".parse::<i32>().unwrap(); // turbofish
```

두 번째 형태의 `::<>`를 **터보피시(turbofish)** 라고 부릅니다. 변수에 타입을 적기 어려운 표현식 중간에서 유용합니다. `unwrap()`은 `expect`처럼 실패하면 패닉하고 성공하면 값을 꺼내는 메서드입니다(9장).

> **참고**: rust-analyzer의 인레이 힌트를 켜 두면 추론된 타입을 편집기에서 바로 볼 수 있습니다. 컴파일러가 무엇을 추론했는지 확인하고 싶을 때는 일부러 틀린 타입을 적어(`let x: () = 표현식;`) 오류 메시지가 알려 주는 실제 타입을 보는 요령도 있습니다.

## 2.7 상수와 static

**예제 2-6** 상수와 static (`code/ch02-variables-types/examples/ex06_const_static.rs`)

```rust
//! 예제 2-6: 상수와 static.
//! 실행: cargo run -p ch02-variables-types --example ex06_const_static

const SECONDS_PER_HOUR: u32 = 60 * 60; // evaluated at compile time
const MAX_USERS: usize = 1_000;
static GREETING: &str = "hello"; // one fixed address for the whole program

const fn square(x: u32) -> u32 {
    x * x
}
const AREA: u32 = square(12);

fn main() {
    println!("{SECONDS_PER_HOUR} seconds per hour");
    println!("up to {MAX_USERS} users");
    println!("{GREETING}, area = {AREA}");

    // Constants can size arrays because they are known at compile time.
    let buffer = [0u8; MAX_USERS];
    println!("buffer has {} bytes", buffer.len());
}
```

```text
3600 seconds per hour
up to 1000 users
hello, area = 144
buffer has 1000 bytes
```

**상수(`const`)** 는 컴파일 시간에 값이 정해지는 이름입니다. 이름은 관례상 대문자와 밑줄로 쓰고, 타입 표기가 반드시 필요하며, 함수 밖(전역)에도 선언할 수 있습니다. 컴파일러는 상수를 쓰는 곳마다 값을 그대로 붙여 넣으므로, 상수에는 고유한 메모리 주소가 없습니다. 값은 컴파일 시간에 계산할 수 있어야 하는데, 산술 연산과 `const fn`으로 표시된 함수 호출이 가능합니다. 상수는 컴파일 시간에 알려진 값이므로 배열의 길이로도 쓸 수 있습니다.

**`static`** 은 프로그램 전체에서 **고정된 주소 하나**를 가지는 값입니다. 프로그램이 실행되는 동안 계속 존재합니다. 문자열 상수 테이블처럼 큰 데이터를 한 곳에 두거나, 주소 자체가 의미를 가질 때 씁니다. 가변 `static`(`static mut`)도 있지만, 여러 스레드가 동시에 접근하면 데이터 경쟁이 생길 수 있으므로 읽거나 쓸 때마다 `unsafe`가 필요하고, 2024 에디션부터는 `static mut`의 참조를 만드는 것 자체가 기본적으로 오류로 처리됩니다. 전역 가변 상태가 필요하다면 18장과 31장에서 다룰 원자적 타입이나 `Mutex`를 씁니다.

| | `let` | `const` | `static` |
|---|---|---|---|
| 값이 정해지는 시점 | 실행 중 | 컴파일 시간 | 컴파일 시간 |
| 메모리 주소 | 스택의 한 자리 | 없음(쓰는 곳마다 복사) | 프로그램 전체에서 하나 |
| 전역 선언 | 불가 | 가능 | 가능 |
| 타입 표기 | 선택 | 필수 | 필수 |
| 주 용도 | 일반 변수 | 설정값, 상수, 배열 길이 | 큰 전역 데이터, 고정 주소가 필요한 값 |

대부분의 경우 `const`를 고르면 됩니다. "이 값의 주소가 하나여야 하는가?"라는 질문에 "예"라고 답할 수 있을 때만 `static`을 씁니다.

## 2.8 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch02-variables-types/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 불변 변수에 다시 대입 (E0384)

```rust,compile_fail
fn main() {
    let x = 5;
    x = 6;
    println!("{x}");
}
```

```text
error[E0384]: cannot assign twice to immutable variable `x`
 --> src/main.rs:3:5
  |
2 |     let x = 5;
  |         - first assignment to `x`
3 |     x = 6;
  |     ^^^^^ cannot assign twice to immutable variable
  |
help: consider making this binding mutable
  |
2 |     let mut x = 5;
  |         +++
```

컴파일러는 `mut`을 추가하라고 제안합니다. 하지만 먼저 물어볼 질문이 있습니다. 이 값이 정말 변해야 하는가, 아니면 다른 의미의 값에 새 이름을 붙여야 하는가? 후자라면 섀도잉(`let x = 6;`)이나 아예 다른 이름이 더 나은 선택입니다.

### 실수 2: mut 변수의 타입을 바꾸려 함 (E0308)

```rust,compile_fail
fn main() {
    let mut spaces = "   ";
    spaces = spaces.len();
}
```

```text
error[E0308]: mismatched types
 --> src/main.rs:3:14
  |
2 |     let mut spaces = "   ";
  |                      ----- expected due to this value
3 |     spaces = spaces.len();
  |              ^^^^^^^^^^^^ expected `&str`, found `usize`
```

`E0308`은 Rust에서 가장 자주 보게 될 오류일 것입니다. "이 자리에는 이 타입이 와야 하는데 저 타입이 왔다"는 뜻이며, `expected due to this value`는 왜 그 타입이 기대되는지를 알려 줍니다. `mut`은 값을 바꿀 수 있게 할 뿐 타입을 바꿀 수 있게 하지는 않습니다. 타입이 바뀌어야 한다면 섀도잉을 씁니다.

### 실수 3: 서로 다른 정수 타입끼리 연산 (E0308)

```rust,compile_fail
fn main() {
    let a: i32 = 10;
    let b: i64 = 20;
    let c = a + b;
}
```

```text
error[E0308]: mismatched types
 --> src/main.rs:4:17
  |
4 |     let c = a + b;
  |                 ^ expected `i32`, found `i64`

error[E0277]: cannot add `i64` to `i32`
 --> src/main.rs:4:15
  |
4 |     let c = a + b;
  |               ^ no implementation for `i32 + i64`
  |
  = help: the trait `Add<i64>` is not implemented for `i32`
```

실제 출력에는 `E0277` 뒤에 "다른 타입들은 `Add`를 이렇게 구현한다"는 긴 목록이 이어지지만, 핵심은 처음 몇 줄입니다. 오류가 두 개 나와도 원인은 하나라는 점을 눈여겨보십시오. 컴파일러는 같은 문제를 여러 관점에서 보고하기도 하므로, **첫 번째 오류부터 고치는 것**이 원칙입니다.

해결책은 명시적 변환입니다. `i32`를 `i64`로 넓히는 것은 값을 잃지 않으므로 `let c = i64::from(a) + b;`가 가장 좋은 선택입니다. 이 오류가 자주 난다면 애초에 두 값의 타입을 같게 설계할 수 있는지 생각해 보십시오.

### 실수 4: 범위를 벗어난 리터럴

```rust,compile_fail
fn main() {
    let x: u8 = 256;
}
```

```text
error: literal out of range for `u8`
 --> src/main.rs:2:17
  |
2 |     let x: u8 = 256;
  |                 ^^^
  |
  = note: the literal `256` does not fit into the type `u8` whose range is `0..=255`
  = note: `#[deny(overflowing_literals)]` on by default
```

이 오류는 `overflowing_literals` **린트**가 만든 것입니다. 린트는 문법이나 타입 규칙 위반은 아니지만 거의 확실히 실수인 코드를 잡아내는 검사이며, 기본 수준이 `deny`인 린트는 오류로, `warn`인 린트는 경고로 보고됩니다. `note:`의 마지막 줄이 어떤 린트가 어떤 수준으로 동작했는지 알려 줍니다.

### 실수 5: 컴파일 시간에 드러나는 오버플로

```rust,compile_fail
fn main() {
    let x: u8 = 255 + 1;
}
```

```text
error: this arithmetic operation will overflow
 --> src/main.rs:2:17
  |
2 |     let x: u8 = 255 + 1;
  |                 ^^^^^^^ attempt to compute `u8::MAX + 1_u8`, which would overflow
  |
  = note: `#[deny(arithmetic_overflow)]` on by default
```

컴파일러가 값을 미리 계산할 수 있는 경우에는 오버플로를 컴파일 시간에 잡아냅니다. 값이 실행 중에 정해진다면(예: 사용자 입력) 2.3절에서 설명한 대로 디버그 빌드에서 패닉합니다. 정답 파일의 `debug_builds_panic_on_overflow` 테스트가 그 경우를 확인합니다. 테스트에서 `std::hint::black_box`로 값을 감싼 이유는, 컴파일러가 값을 미리 계산해 이 컴파일 오류를 내지 못하도록 하기 위해서입니다.

### 실수 6: 타입을 추론할 수 없음 (E0284)

```rust,compile_fail
fn main() {
    let n = "42".parse().unwrap();
}
```

```text
error[E0284]: type annotations needed
 --> src/main.rs:2:9
  |
2 |     let n = "42".parse().unwrap();
  |         ^        ----- type must be known at this point
  |
  = note: cannot satisfy `<_ as FromStr>::Err == _`
help: consider giving `n` an explicit type
  |
2 |     let n: /* Type */ = "42".parse().unwrap();
  |          ++++++++++++
```

`note:` 줄은 아직 배우지 않은 트레이트 문법이라 어렵게 보이지만, 무시해도 됩니다. 핵심은 `type annotations needed`와 `help:`입니다. `let n: i32 = ...`나 `"42".parse::<i32>()`로 고칩니다. 참고로 `n`을 나중에 `i32`를 받는 함수에 넘기는 코드가 있었다면, 컴파일러가 거기서 타입을 추론해 오류가 나지 않았을 것입니다.

## 2.9 설계 관점: 타입으로 의도를 표현하기

이 장의 규칙들은 하나의 원칙으로 모입니다. **코드를 읽는 사람이 추측하지 않아도 되게 하라.**

- `mut`은 "이 값은 변한다"를, 섀도잉은 "같은 개념의 다음 단계"를 표시합니다.
- `checked_`, `wrapping_`, `saturating_` 메서드는 오버플로를 어떻게 다룰지를 표시합니다.
- `from`, `try_from`, `as`는 변환에서 값을 잃을 수 있는지를 표시합니다.

함수와 데이터를 설계할 때도 같은 원칙을 적용하십시오. 나이를 `i32`로 표현하면 음수 나이가 가능해지고, `u8`로 표현하면 255세 이하라는 가정이 타입에 드러납니다. 하지만 타입만으로 모든 제약을 표현할 수는 없습니다. "1부터 100 사이의 점수" 같은 제약은 7장에서 배울 구조체로 감싸고(뉴타입 패턴), 생성할 때 한 번만 검사하는 방식으로 표현합니다. 이 아이디어는 2부 전체를 관통하는 주제입니다.

정수 타입을 고를 때 지나치게 고민할 필요는 없습니다. 기본은 `i32`, 인덱스와 길이는 `usize`라는 규칙만으로 대부분의 경우가 해결됩니다. 성능이나 메모리가 정말 중요한 곳(예: 수백만 개의 원소를 담는 배열)에서만 더 작은 타입을 고려하십시오.

## 요약

- 변수는 기본적으로 불변이다. 값을 바꾸려면 `mut`을 붙인다. `mut`으로도 타입은 바꿀 수 없다.
- 섀도잉은 같은 이름의 새 변수를 만든다. 타입을 바꿀 수 있고, 결과는 다시 불변이 된다.
- 정수의 기본 타입은 `i32`, 인덱스와 길이는 `usize`다. 정수 타입 사이에 암묵적 변환은 없다.
- 오버플로는 디버그 빌드에서 패닉하고 릴리스 빌드에서 감싸진다. 어느 쪽이든 버그로 취급하며, 의도된 동작은 `checked_`, `wrapping_`, `saturating_`, `overflowing_` 메서드로 명시한다.
- 부동소수점은 `==`로 비교하지 않는다. NaN 때문에 `f64`는 `Eq`, `Ord`를 구현하지 않는다.
- 숫자 변환은 손실이 없으면 `from`, 있을 수 있으면 `try_from`, 손실이 의도된 경우에만 `as`를 쓴다.
- `char`는 유니코드 스칼라 값이며 항상 4바이트다. 문자열은 UTF-8이다.
- 튜플은 서로 다른 타입을, 배열은 같은 타입을 고정 개수만큼 묶는다. 배열의 길이는 타입의 일부이며, 인덱스는 실행 시간에 검사된다.
- `const`는 컴파일 시간 상수로 쓰는 곳마다 복사되고, `static`은 고정된 주소 하나를 가진다.

## 퀴즈

**문제 1.** 다음 코드는 컴파일될까요? 컴파일된다면 출력은 무엇일까요?

```rust,ignore
fn main() {
    let x = 5;
    let x = x * 2;
    {
        let x = "ten";
        println!("{x}");
    }
    println!("{x}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `ten`과 `10`입니다. 두 번째 `let x`는 첫 번째를 가리고(섀도잉), 블록 안의 `let x`는 타입이 다른 새 변수입니다. 블록이 끝나면 블록 안의 `x`가 사라지고 `10`인 `x`가 다시 보입니다.

</details>

**문제 2.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let mut total = 0;
    total = total + 1.5;
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다.** `total`은 `0`으로 초기화되어 정수 타입으로 추론되었고, 정수와 부동소수점은 더할 수 없습니다. 처음부터 `let mut total = 0.0;`으로 선언해야 합니다.

</details>

**문제 3.** `let x: u8 = 200;`일 때 디버그 빌드에서 `x.wrapping_add(100)`과 `x.saturating_add(100)`과 `x.checked_add(100)`의 결과는 각각 무엇일까요?

<details>
<summary>정답 보기</summary>

**`44`, `255`, `None`** 입니다. 300을 256으로 나눈 나머지가 44이므로 감싼 값은 44이고, 포화 덧셈은 최댓값 255에서 멈추며, 검사 덧셈은 오버플로이므로 `None`입니다. 이 메서드들은 빌드 프로필과 관계없이 항상 같은 결과를 냅니다.

</details>

**문제 4.** 다음 중 값이 `true`인 표현식은 무엇일까요?

1. `f64::NAN == f64::NAN`
2. `(0.1 + 0.2) == 0.3`
3. `-7 % 3 == 2`
4. `(-7i32).rem_euclid(3) == 2`

<details>
<summary>정답 보기</summary>

**4번**입니다. 1번은 NaN이 자기 자신과도 같지 않으므로 `false`, 2번은 부동소수점 오차 때문에 `false`, 3번은 `%`의 결과가 피제수의 부호를 따라 `-1`이므로 `false`입니다.

</details>

**문제 5.** `300_i32 as u8`의 값은 무엇이고, 값을 잃지 않고 변환에 실패했는지 확인하려면 무엇을 써야 할까요?

<details>
<summary>정답 보기</summary>

`300 as u8`은 아래 8비트만 남겨 **44**가 됩니다. 실패를 확인하려면 `u8::try_from(300_i32)`를 씁니다. 이 호출은 `Err`를 돌려줍니다.

</details>

**문제 6.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let a = [1, 2, 3];
    let b: [i32; 4] = a;
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다** (`E0308`). 배열의 길이는 타입의 일부이므로 `[i32; 3]`과 `[i32; 4]`는 서로 다른 타입입니다.

</details>

**문제 7.** `const`와 `static`에 대한 설명으로 옳은 것은 무엇일까요?

1. `const`는 실행 중에 값이 정해질 수 있다.
2. `static`은 쓰는 곳마다 값이 복사된다.
3. `const`는 고유한 메모리 주소가 없고, 쓰는 곳에 값이 그대로 들어간다.
4. `static mut`은 안전한 코드에서 자유롭게 읽고 쓸 수 있다.

<details>
<summary>정답 보기</summary>

**3번**입니다. 1번은 `const`가 컴파일 시간에 정해져야 하므로 틀렸고, 2번은 `const`의 설명이며, 4번은 `static mut`에 접근할 때 `unsafe`가 필요하므로 틀렸습니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch02-variables-types/src/solutions.rs`에 있습니다.

### 연습 문제 1: 온도 변환

섭씨를 화씨로, 화씨를 섭씨로 바꾸는 두 함수를 작성하십시오. 공식은 F = C × 9/5 + 32입니다. 그리고 `celsius_to_fahrenheit(100.0)`이 정확히 `212.0`인지, 섭씨 → 화씨 → 섭씨로 왕복 변환한 값이 원래 값과 정확히 같은지 확인해 보십시오.

<details>
<summary>정답 보기</summary>

```rust
fn celsius_to_fahrenheit(c: f64) -> f64 {
    c * 9.0 / 5.0 + 32.0
}

fn fahrenheit_to_celsius(f: f64) -> f64 {
    (f - 32.0) * 5.0 / 9.0
}
```

`9 / 5`라고 쓰면 정수 나눗셈이 되어 1이 됩니다. 사실은 `c * 9 / 5`도 `c`가 `f64`이므로 컴파일 오류가 납니다. 부동소수점 리터럴은 `9.0`처럼 소수점을 붙여야 합니다.

`100.0`은 정확히 `212.0`이 되지만, 임의의 값을 왕복 변환하면 아주 작은 오차가 생길 수 있습니다. 정답 파일의 테스트는 `assert_eq!` 대신 오차가 `1e-9`보다 작은지 확인합니다.

</details>

### 연습 문제 2: 오버플로 없는 평균

`u8` 점수 네 개가 담긴 배열 `[u8; 4]`를 받아 평균을 `f64`로 돌려주는 함수를 작성하십시오. `[255, 255, 255, 255]`를 넣었을 때 디버그 빌드에서도 패닉하지 않아야 합니다.

<details>
<summary>정답 보기</summary>

```rust
fn average(scores: [u8; 4]) -> f64 {
    let sum = u32::from(scores[0])
        + u32::from(scores[1])
        + u32::from(scores[2])
        + u32::from(scores[3]);
    f64::from(sum) / 4.0
}
```

`scores[0] + scores[1] + ...`처럼 `u8` 그대로 더하면 합계가 255를 넘는 순간 디버그 빌드에서 패닉합니다. 더하기 **전에** 넓은 타입으로 바꾸는 것이 핵심입니다. `u8`에서 `u32`로, `u32`에서 `f64`로의 변환은 값을 잃지 않으므로 `from`을 씁니다.

3장에서 배울 반복문과 16장의 이터레이터를 쓰면 배열 길이와 관계없이 쓸 수 있습니다. `scores.iter().map(|&s| u32::from(s)).sum::<u32>()`

</details>

### 연습 문제 3: 오버플로를 검사하는 팩토리얼

n!을 `u64`로 계산하되, 결과가 `u64`에 담기지 않으면 `None`을 돌려주는 함수 `factorial_checked(n: u32) -> Option<u64>`를 작성하십시오. 0! = 1입니다. 20!은 `u64`에 담기지만 21!은 담기지 않습니다.

**힌트**: 반복문은 3장에서 배우지만, 여기서는 `while` 반복문이 다른 언어와 똑같이 동작한다고 생각하면 됩니다. `checked_mul`의 결과에 `?`를 붙이면 `None`일 때 함수가 즉시 `None`을 돌려줍니다(9장에서 자세히 다룹니다).

<details>
<summary>정답 보기</summary>

```rust
fn factorial_checked(n: u32) -> Option<u64> {
    let mut acc: u64 = 1;
    let mut i: u64 = 2;
    while i <= u64::from(n) {
        acc = acc.checked_mul(i)?;
        i += 1;
    }
    Some(acc)
}
```

`checked_mul`이 `Some(값)`을 돌려주면 `?`가 값을 꺼내고, `None`이면 함수 전체가 `None`을 돌려줍니다. `?` 없이 쓰려면 8장의 `match`가 필요합니다. 반환 타입 `Option<u64>`는 "계산할 수 없는 경우가 있다"는 사실을 호출하는 쪽에 알립니다. 이 함수를 쓰는 사람은 `None`을 무시할 수 없습니다.

</details>

### 연습 문제 4: 문자 분류

`char` 하나를 받아 `"digit"`(ASCII 숫자), `"ascii letter"`, `"non-ascii letter"`(한글 등), `"whitespace"`, `"other"` 중 하나를 돌려주는 함수를 작성하십시오. `char`의 메서드 문서(`is_ascii_digit`, `is_alphabetic`, `is_ascii`, `is_whitespace`)를 찾아보며 작성하십시오.

<details>
<summary>정답 보기</summary>

```rust
fn classify(c: char) -> &'static str {
    if c.is_ascii_digit() {
        "digit"
    } else if c.is_alphabetic() {
        if c.is_ascii() { "ascii letter" } else { "non-ascii letter" }
    } else if c.is_whitespace() {
        "whitespace"
    } else {
        "other"
    }
}
```

반환 타입 `&'static str`은 "프로그램 전체 기간 동안 유효한 문자열 조각"을 뜻합니다. 문자열 리터럴이 그런 값입니다. 이 표기는 5장과 13장에서 자세히 다룹니다.

`is_digit(10)` 대신 `is_ascii_digit`을 쓴 이유도 생각해 보십시오. `char::is_numeric`은 아라비아 숫자 외에 다른 문자 체계의 숫자(예: `'٣'`, `'Ⅷ'`)에도 `true`를 돌려줍니다. 입력을 검증할 때는 원하는 범위를 정확히 표현하는 메서드를 골라야 합니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 3.1~3.2절: 변수와 데이터 타입
- 『The Rust Reference』의 "Numeric types"와 "Type cast expressions": `as` 변환 규칙의 정확한 명세
- 표준 라이브러리의 `i32`, `u8`, `f64`, `char` 문서: 각 타입의 메서드 목록. 한 번쯤 끝까지 훑어보기를 권합니다.

다음 장에서는 함수와 제어 흐름을 다룹니다. Rust에서 `if`와 블록이 **값**이라는 사실이 코드를 쓰는 방식을 어떻게 바꾸는지 보게 됩니다.
