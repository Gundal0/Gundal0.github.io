---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch03-functions-control-flow/","dg-note-properties":{}}
---


# 3장 함수, 표현식, 제어 흐름

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 매개변수와 반환값이 있는 함수를 정의하고, 튜플로 여러 값을 돌려줄 수 있다.
> - 문장(statement)과 표현식(expression)을 구분하고, 세미콜론이 값에 미치는 영향을 설명할 수 있다.
> - `if`를 값으로 쓰고, 조건에 `bool`만 올 수 있는 이유를 설명할 수 있다.
> - `loop`, `while`, `for`를 상황에 맞게 고르고, `loop`와 레이블 블록에서 값을 돌려줄 수 있다.
> - 레이블이 붙은 `break`와 `continue`로 중첩 반복을 제어할 수 있다.

함수와 반복문은 어느 언어에나 있으므로 이 장의 문법 자체는 금방 익숙해질 것입니다. 이 장에서 정말 중요한 것은 한 가지입니다. **Rust는 표현식 중심의 언어**라는 사실입니다. 블록, `if`, `match`, `loop`가 모두 값을 가집니다. 이 성질을 이해하면 Rust 코드가 왜 `return`을 잘 쓰지 않는지, 왜 삼항 연산자가 없는지, 왜 세미콜론 하나가 컴파일 오류를 만드는지 모두 설명됩니다.

## 3.1 함수와 매개변수

함수는 `fn` 키워드로 정의합니다. 이름은 관례상 소문자와 밑줄을 쓰는 스네이크 케이스(snake_case)로 짓습니다.

**예제 3-1** 함수, 매개변수, 반환값 (`code/ch03-functions-control-flow/examples/ex01_functions.rs`)

```rust
//! 예제 3-1: 함수, 매개변수, 반환값.
//! 실행: cargo run -p ch03-functions-control-flow --example ex01_functions

fn main() {
    greet("Ferris", 3);
    let area = rectangle_area(3.0, 4.5);
    println!("area = {area}");
    let (q, r) = div_rem(17, 5);
    println!("17 = 5 * {q} + {r}");
    println!("abs_diff(3, 10) = {}", abs_diff(3, 10));
}

// Parameter types are always written out; they are never inferred.
fn greet(name: &str, times: u32) {
    for _ in 0..times {
        println!("Hello, {name}!");
    }
}

// The last expression of the body is the return value.
fn rectangle_area(width: f64, height: f64) -> f64 {
    width * height
}

// Return several values with a tuple.
fn div_rem(a: i32, b: i32) -> (i32, i32) {
    (a / b, a % b)
}

// `return` exits early; the final expression covers the remaining case.
fn abs_diff(a: u32, b: u32) -> u32 {
    if a > b {
        return a - b;
    }
    b - a
}
```

```text
Hello, Ferris!
Hello, Ferris!
Hello, Ferris!
area = 13.5
17 = 5 * 3 + 2
abs_diff(3, 10) = 7
```

몇 가지 규칙을 정리합니다.

- **매개변수의 타입은 반드시 적어야 합니다.** 지역 변수는 타입을 추론하지만, 함수의 시그니처는 추론하지 않습니다. 시그니처는 함수를 쓰는 쪽과 맺는 계약이기 때문입니다. 함수 본문을 고쳤다고 시그니처가 조용히 바뀐다면, 그 함수를 쓰는 모든 코드가 영향을 받을 것입니다. 시그니처를 명시하게 한 덕분에 컴파일러는 함수 하나를 다른 함수와 독립적으로 검사할 수 있고, 오류 메시지도 정확한 위치를 가리킬 수 있습니다.
- **반환 타입은 `->` 뒤에 적습니다.** 반환 타입을 생략하면 유닛 `()`를 돌려줍니다.
- **함수 본문의 마지막 표현식이 반환값입니다.** `rectangle_area`처럼 `return` 없이 값을 돌려주는 것이 관용적인 스타일입니다. `return`은 `abs_diff`처럼 함수 중간에서 일찍 빠져나갈 때 씁니다.
- **함수를 정의하는 순서는 상관없습니다.** `main`이 `greet`보다 앞에 있어도 됩니다. C처럼 함수를 미리 선언할 필요가 없습니다.
- **여러 값은 튜플로 돌려줍니다.** `div_rem`처럼 돌려주고, 호출하는 쪽에서 `let (q, r) = ...`로 구조 분해합니다.

Rust에는 함수 오버로딩(같은 이름에 매개변수만 다른 함수 여러 개)과 기본 매개변수 값, 이름 붙은 인수가 없습니다. 대신 이름을 다르게 짓거나(`new`, `with_capacity`), 12장의 트레이트로 다형성을 표현하거나, 7장의 구조체와 빌더 패턴으로 선택적 설정을 표현합니다.

## 3.2 문장과 표현식

Rust의 코드는 **문장(statement)** 과 **표현식(expression)** 으로 이루어집니다.

- **표현식**은 값을 계산합니다. `5`, `x + 1`, `rectangle_area(3.0, 4.5)`, `if ... { } else { }`, `{ ... }` 블록이 모두 표현식입니다.
- **문장**은 어떤 동작을 하지만 값을 돌려주지 않습니다. `let` 선언과, 표현식 뒤에 세미콜론을 붙인 **표현식 문장**이 여기에 해당합니다.

이 구분이 실제로 어떤 차이를 만드는지 예제로 확인해 봅시다.

**예제 3-2** 문장과 표현식, 블록의 값 (`code/ch03-functions-control-flow/examples/ex02_expressions.rs`)

```rust
//! 예제 3-2: 문장과 표현식, 블록의 값.
//! 실행: cargo run -p ch03-functions-control-flow --example ex02_expressions

// The second block below discards an arithmetic result on purpose.
#![allow(unused_must_use)]

fn main() {
    // A block is an expression: its value is the final expression inside it.
    let y = {
        let x = 3;
        x * x + 1 // no semicolon: this is the block's value
    };
    println!("y = {y}");

    // Adding a semicolon turns the expression into a statement; the block's value is ().
    let unit = {
        let x = 3;
        x * x + 1;
    };
    println!("unit = {unit:?}");

    // Assignment is an expression of type () in Rust, so it cannot be chained like in C.
    let a;
    let assigned = a = 5;
    println!("a = {a}, value of `a = 5` is {assigned:?}");

    // Expressions compose: function calls, macros, blocks, if, match, loop ...
    let label = format!("{}-{}", "item", { 40 + 2 });
    println!("{label}");
}
```

```text
y = 10
unit = ()
a = 5, value of `a = 5` is ()
item-42
```

**블록은 표현식입니다.** 중괄호 블록의 값은 블록 안의 마지막 표현식의 값입니다. 첫 번째 블록은 마지막 줄 `x * x + 1`에 세미콜론이 없으므로 그 값 10이 블록의 값이 됩니다.

**세미콜론은 표현식을 문장으로 바꿉니다.** 두 번째 블록은 마지막 줄에 세미콜론이 붙어 있어서 표현식 문장이 되었고, 블록에는 마지막 표현식이 없습니다. 마지막 표현식이 없는 블록의 값은 유닛 `()`입니다. 버려진 계산 결과 때문에 컴파일러가 경고를 내므로, 예제 파일 맨 위에서 그 경고를 의도적으로 꺼 두었습니다.

이 규칙은 함수 본문에도 똑같이 적용됩니다. 함수 본문도 블록이므로, 마지막 표현식이 반환값이 되는 것은 블록의 값 규칙을 그대로 따른 결과입니다. 그래서 다음 두 함수는 완전히 다릅니다.

```rust,ignore
fn plus_one(x: i32) -> i32 {
    x + 1      // returns x + 1
}

fn plus_one_broken(x: i32) -> i32 {
    x + 1;     // statement; the body evaluates to (), which is not i32
}
```

두 번째 함수는 컴파일 오류입니다(3.7절 실수 1). Rust를 처음 배울 때 가장 자주 만나는 실수 중 하나이며, 컴파일러가 "이 세미콜론을 지우라"고 정확히 알려 줍니다.

**대입은 값을 돌려주지 않습니다.** C나 JavaScript에서는 `a = b = 5`처럼 대입을 연결하거나 `if (x = read())`처럼 조건 안에서 대입할 수 있습니다. Rust에서 대입 표현식의 값은 `()`이므로 이런 코드는 의도대로 동작하지 않고, 조건에 `bool`만 올 수 있으므로 `if x = 5`는 컴파일 오류입니다. C에서 `==` 대신 `=`를 써서 생기던 버그가 원천적으로 막힙니다.

> **참고**: 함수 이름 뒤의 `!`로 끝나는 매크로 호출(`println!`, `format!`)도 표현식입니다. `format!`은 `String` 값을 돌려주고, `println!`은 `()`를 돌려줍니다.

## 3.3 if는 값이다

**예제 3-3** if 표현식 (`code/ch03-functions-control-flow/examples/ex03_if.rs`)

```rust
//! 예제 3-3: if 표현식.
//! 실행: cargo run -p ch03-functions-control-flow --example ex03_if

fn sign(n: i32) -> &'static str {
    if n > 0 {
        "positive"
    } else if n < 0 {
        "negative"
    } else {
        "zero"
    }
}

fn main() {
    for n in [-5, 0, 7] {
        println!("{n} is {}", sign(n));
    }

    // if is an expression, so it replaces the ternary operator.
    let temperature = 28;
    let advice = if temperature > 25 { "shorts" } else { "jacket" };
    println!("wear {advice}");

    // The condition must be a bool. There is no truthiness.
    let items = 3;
    if items != 0 {
        println!("{items} item(s) in the cart");
    }
}
```

```text
-5 is negative
0 is zero
7 is positive
wear shorts
3 item(s) in the cart
```

`if`의 문법은 다른 언어와 거의 같지만 세 가지가 다릅니다.

**조건을 괄호로 감싸지 않습니다.** `if (n > 0)`도 컴파일되지만 컴파일러가 불필요한 괄호라고 경고합니다. 대신 본문의 중괄호는 한 줄이라도 생략할 수 없습니다. C에서 중괄호 없는 `if` 때문에 생기던 버그(유명한 "goto fail" 사례처럼)가 일어날 수 없습니다.

**조건은 반드시 `bool`이어야 합니다.** `if items { ... }`처럼 정수를 조건으로 쓸 수 없습니다. 0이 거짓, 나머지가 참이라는 규칙은 편리하지만, 의도를 숨기고 실수를 부릅니다. "0이 아니면"이라는 뜻이라면 `if items != 0`이라고 써야 합니다.

**`if`는 표현식이므로 값을 가집니다.** `let advice = if temperature > 25 { "shorts" } else { "jacket" };`처럼 쓸 수 있으므로 별도의 삼항 연산자(`? :`)가 없습니다. 값으로 쓸 때는 두 가지 조건이 있습니다. 모든 갈래(arm)의 값이 **같은 타입**이어야 하고, `else`가 반드시 있어야 합니다. `else`가 없으면 조건이 거짓일 때의 값이 없기 때문입니다(정확히는 `()`가 됩니다).

`sign` 함수처럼 함수 본문 전체가 하나의 `if` 표현식인 형태도 흔합니다. `if`가 함수 본문의 마지막 표현식이므로, 선택된 갈래의 값이 곧 반환값이 됩니다. 이처럼 Rust 코드에서 `return`이 드문 이유는 대부분의 제어 흐름이 값을 돌려주기 때문입니다.

> **참고**: `else if`가 길게 이어진다면 8장에서 배울 `match`가 더 나은 선택일 때가 많습니다. 예제 3-6의 `fizzbuzz_match`에서 미리 맛볼 수 있습니다.

## 3.4 loop, while, for

Rust의 반복문은 세 가지입니다.

**예제 3-4** loop, while, for (`code/ch03-functions-control-flow/examples/ex04_loops.rs`)

```rust
//! 예제 3-4: loop, while, for.
//! 실행: cargo run -p ch03-functions-control-flow --example ex04_loops

fn main() {
    // loop with a value: `break value` returns it from the loop.
    let mut n = 27u64;
    let mut steps = 0;
    let steps_to_one = loop {
        if n == 1 {
            break steps;
        }
        n = if n % 2 == 0 { n / 2 } else { 3 * n + 1 };
        steps += 1;
    };
    println!("collatz(27) reaches 1 in {steps_to_one} steps");

    // while: check a condition before each iteration.
    let mut countdown = 3;
    while countdown > 0 {
        print!("{countdown}... ");
        countdown -= 1;
    }
    println!("liftoff!");

    // for over ranges
    let exclusive: Vec<i32> = (1..5).collect();
    let inclusive: Vec<i32> = (1..=5).collect();
    let reversed: Vec<i32> = (1..=5).rev().collect();
    let stepped: Vec<i32> = (0..10).step_by(3).collect();
    println!("1..5 = {exclusive:?}");
    println!("1..=5 = {inclusive:?}");
    println!("(1..=5).rev() = {reversed:?}");
    println!("(0..10).step_by(3) = {stepped:?}");

    // for over an array, with and without the index
    let fruits = ["apple", "banana", "cherry"];
    for fruit in fruits {
        print!("{fruit} ");
    }
    println!();
    for (i, fruit) in fruits.iter().enumerate() {
        print!("{i}:{fruit} ");
    }
    println!();

    // continue skips to the next iteration.
    let mut odd_sum = 0;
    for i in 1..=10 {
        if i % 2 == 0 {
            continue;
        }
        odd_sum += i;
    }
    println!("sum of odd numbers in 1..=10 = {odd_sum}");
}
```

```text
collatz(27) reaches 1 in 111 steps
3... 2... 1... liftoff!
1..5 = [1, 2, 3, 4]
1..=5 = [1, 2, 3, 4, 5]
(1..=5).rev() = [5, 4, 3, 2, 1]
(0..10).step_by(3) = [0, 3, 6, 9]
apple banana cherry 
0:apple 1:banana 2:cherry 
sum of odd numbers in 1..=10 = 25
```

### loop

`loop`는 `break`를 만날 때까지 무한히 반복합니다. `while true`와 비슷해 보이지만 중요한 차이가 있습니다. **`loop`는 `break 값`으로 값을 돌려줄 수 있습니다.** 예제에서 콜라츠 수열의 단계 수를 `break steps`로 돌려주고, 그 값을 `let steps_to_one = loop { ... };`로 받았습니다. 재시도 로직("성공할 때까지 반복하고 결과를 돌려준다")에 자주 쓰는 패턴입니다.

`loop`가 무한히 반복한다는 사실을 컴파일러가 안다는 점도 유용합니다. 예를 들어 `loop` 뒤의 코드는 `break` 없이는 도달할 수 없으므로, 컴파일러는 변수가 `loop` 안에서 반드시 초기화된다는 것을 이해할 수 있습니다. `while true`로는 이런 분석이 되지 않습니다.

### while

`while`은 매 반복 전에 조건을 검사합니다. 반복 횟수를 미리 알 수 없고 조건으로 끝을 판단할 때 씁니다. `while`은 조건이 처음부터 거짓이면 한 번도 실행되지 않을 수 있으므로, `break`로 값을 돌려줄 수 없습니다. 어떤 값을 돌려줘야 할지 정할 수 없기 때문입니다.

### for

`for`는 컬렉션이나 범위의 원소를 차례로 순회합니다. Rust 코드에서 가장 많이 쓰는 반복문이며, 다음 이유로 `while`과 인덱스 변수를 쓰는 방식보다 권장됩니다.

- **인덱스 범위를 벗어날 수 없습니다.** `while i < arr.len()`에서 조건을 잘못 쓰면 패닉하지만, `for x in arr`에는 그런 실수의 여지가 없습니다.
- **더 빠를 수 있습니다.** 인덱스로 접근하면 매번 범위 검사가 일어나지만, `for`로 순회하면 컴파일러가 검사를 생략할 수 있습니다.
- **의도가 분명합니다.** "모든 원소에 대해"라는 의도가 코드에 그대로 드러납니다.

범위(range) 문법은 다음과 같습니다.

| 문법 | 의미 | 예 |
|---|---|---|
| `a..b` | a 이상 b 미만 | `1..5` → 1, 2, 3, 4 |
| `a..=b` | a 이상 b 이하 | `1..=5` → 1, 2, 3, 4, 5 |
| `(a..b).rev()` | 거꾸로 | `(1..=5).rev()` → 5, 4, 3, 2, 1 |
| `(a..b).step_by(n)` | n씩 건너뛰며 | `(0..10).step_by(3)` → 0, 3, 6, 9 |

C 스타일의 `for (i = 0; i < n; i++)`는 Rust에 없습니다. 거의 모든 경우 `for i in 0..n`으로 충분하고, 원소와 인덱스가 함께 필요하면 예제처럼 `.iter().enumerate()`를 씁니다. 예제의 `.collect()`, `.rev()`, `.enumerate()`는 16장에서 배울 이터레이터의 메서드입니다. 지금은 "범위나 배열을 다루는 편리한 도구"로만 알아 두면 됩니다.

`continue`는 이번 반복의 나머지를 건너뛰고 다음 반복으로 넘어갑니다. `break`와 `continue`는 세 반복문 모두에서 쓸 수 있습니다.

## 3.5 레이블이 붙은 break와 값을 돌려주는 블록

반복문이 중첩되면 `break`는 가장 안쪽 반복문만 빠져나옵니다. 바깥 반복문까지 한 번에 빠져나오려면 **레이블(label)** 을 씁니다.

**예제 3-5** 레이블이 붙은 break와 continue (`code/ch03-functions-control-flow/examples/ex05_labels.rs`)

```rust
//! 예제 3-5: 레이블이 붙은 break와 continue.
//! 실행: cargo run -p ch03-functions-control-flow --example ex05_labels

fn main() {
    // Find the first pair (a, b) with a < b <= 20 and a * b == 91.
    let mut found = None;
    'outer: for a in 1..=20 {
        for b in (a + 1)..=20 {
            if a * b == 91 {
                found = Some((a, b));
                break 'outer; // leave both loops at once
            }
        }
    }
    println!("found = {found:?}");

    // `continue 'label` jumps to the next iteration of the labeled loop.
    'rows: for row in 0..4 {
        for col in 0..4 {
            if col > row {
                println!();
                continue 'rows;
            }
            print!("({row},{col}) ");
        }
        println!();
    }

    // A labeled block can also produce a value with `break 'label value` (Rust 1.65+).
    let grade = 87;
    let letter = 'grade: {
        if grade >= 90 {
            break 'grade 'A';
        }
        if grade >= 80 {
            break 'grade 'B';
        }
        'C'
    };
    println!("grade {grade} -> {letter}");
}
```

```text
found = Some((7, 13))
(0,0) 
(1,0) (1,1) 
(2,0) (2,1) (2,2) 
(3,0) (3,1) (3,2) (3,3) 
grade 87 -> B
```

레이블은 작은따옴표로 시작하는 이름(`'outer`)이며, 반복문 앞에 콜론과 함께 붙입니다. `break 'outer`는 그 레이블이 붙은 반복문을, `continue 'rows`는 그 레이블이 붙은 반복문의 다음 반복을 가리킵니다. 다른 언어에서는 플래그 변수를 두거나, 함수로 분리해 `return`하거나, `goto`를 써야 했던 상황입니다.

예제의 마지막 부분은 **레이블 블록(labeled block)** 입니다(Rust 1.65). 반복문이 아닌 일반 블록에도 레이블을 붙이고 `break '레이블 값`으로 일찍 빠져나오면서 값을 돌려줄 수 있습니다. 여러 조건을 차례로 검사해 결과를 정하는 코드를 별도 함수로 분리하지 않고 쓸 수 있습니다. 다만 이런 코드는 함수로 분리하는 편이 읽기 좋은 경우가 많으므로, 함수로 나누기 어색할 때만 쓰십시오.

> **참고**: 레이블이 작은따옴표로 시작하는 것은 13장에서 배울 라이프타임 표기(`'a`)와 모양이 같습니다. 둘은 전혀 다른 기능이지만, 컴파일러가 이름의 종류를 구분하는 방식이 같습니다.

## 3.6 종합 예제: FizzBuzz 세 가지

지금까지 배운 것으로 FizzBuzz를 세 가지 방식으로 작성해 보겠습니다. 1부터 15까지 세면서, 3의 배수는 Fizz, 5의 배수는 Buzz, 15의 배수는 FizzBuzz, 나머지는 숫자를 출력합니다.

**예제 3-6** FizzBuzz 세 가지 방식 (`code/ch03-functions-control-flow/examples/ex06_fizzbuzz.rs`)

```rust
//! 예제 3-6: 지금까지 배운 것으로 FizzBuzz 세 가지 방식.
//! 실행: cargo run -p ch03-functions-control-flow --example ex06_fizzbuzz

fn fizzbuzz_if(n: u32) -> String {
    if n % 15 == 0 {
        String::from("FizzBuzz")
    } else if n % 3 == 0 {
        String::from("Fizz")
    } else if n % 5 == 0 {
        String::from("Buzz")
    } else {
        n.to_string()
    }
}

// A preview of `match` (chapter 8): matching on a tuple of booleans.
fn fizzbuzz_match(n: u32) -> String {
    match (n % 3 == 0, n % 5 == 0) {
        (true, true) => String::from("FizzBuzz"),
        (true, false) => String::from("Fizz"),
        (false, true) => String::from("Buzz"),
        (false, false) => n.to_string(),
    }
}

// Build the word piece by piece.
fn fizzbuzz_concat(n: u32) -> String {
    let mut s = String::new();
    if n % 3 == 0 {
        s.push_str("Fizz");
    }
    if n % 5 == 0 {
        s.push_str("Buzz");
    }
    if s.is_empty() { n.to_string() } else { s }
}

fn main() {
    for n in 1..=15 {
        let a = fizzbuzz_if(n);
        assert_eq!(a, fizzbuzz_match(n));
        assert_eq!(a, fizzbuzz_concat(n));
        print!("{a} ");
    }
    println!();
}
```

```text
1 2 Fizz 4 Buzz Fizz 7 8 Fizz Buzz 11 Fizz 13 14 FizzBuzz 
```

세 함수는 같은 결과를 내지만 생각하는 방식이 다릅니다.

- `fizzbuzz_if`는 `if` 표현식의 값을 그대로 함수의 반환값으로 씁니다. 조건의 순서가 중요합니다. 15의 배수 검사를 먼저 해야 합니다.
- `fizzbuzz_match`는 8장의 `match`를 미리 보여 줍니다. 두 조건의 조합 네 가지를 표처럼 나열하므로 빠진 경우가 없는지 한눈에 보이며, 실제로 컴파일러가 모든 경우를 다뤘는지 검사해 줍니다.
- `fizzbuzz_concat`은 문자열을 조각조각 이어 붙입니다. 마지막 줄 `if s.is_empty() { n.to_string() } else { s }`는 `if` 표현식이 함수의 반환값이 되는 형태입니다.

`main`의 `assert_eq!`는 두 값이 같지 않으면 패닉하는 매크로입니다. 세 구현이 서로 같은 결과를 내는지 실행할 때마다 확인합니다. 20장에서 이런 검사를 테스트로 체계화합니다.

## 3.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch03-functions-control-flow/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 반환할 표현식 뒤에 세미콜론 (E0308)

```rust,compile_fail
fn plus_one(x: i32) -> i32 {
    x + 1;
}
```

```text
error[E0308]: mismatched types
 --> src/lib.rs:1:24
  |
1 | fn plus_one(x: i32) -> i32 {
  |    --------            ^^^ expected `i32`, found `()`
  |    |
  |    implicitly returns `()` as its body has no tail or `return` expression
2 |     x + 1;
  |          - help: remove this semicolon to return this value
```

3.2절에서 설명한 바로 그 실수입니다. 메시지가 원인을 정확히 짚습니다. 본문에 마지막 표현식(tail expression)이 없으므로 `()`를 돌려주는데, 시그니처는 `i32`를 약속했다는 것입니다. "found `()`"를 보면 세미콜론부터 의심하는 습관을 들이십시오.

### 실수 2: 조건이 bool이 아님 (E0308)

```rust,compile_fail
fn main() {
    let items = 3;
    if items {
        println!("not empty");
    }
}
```

```text
error[E0308]: mismatched types
 --> src/main.rs:3:8
  |
3 |     if items {
  |        ^^^^^ expected `bool`, found integer
```

`if items != 0`처럼 원하는 조건을 명시합니다. 문자열이 비었는지 확인하려면 `s.is_empty()`, 컬렉션이 비었는지는 `v.is_empty()`를 씁니다. "found integer"라고 구체적인 타입 대신 "integer"라고 표시되는 이유는, 정수 리터럴 `3`의 정확한 타입(`i32`인지 `u8`인지)이 아직 정해지지 않았기 때문입니다.

### 실수 3: if와 else의 타입이 다름 (E0308)

```rust,compile_fail
fn main() {
    let n = 5;
    let label = if n > 0 { "positive" } else { 0 };
}
```

```text
error[E0308]: `if` and `else` have incompatible types
 --> src/main.rs:3:48
  |
3 |     let label = if n > 0 { "positive" } else { 0 };
  |                            ----------          ^ expected `&str`, found integer
  |                            |
  |                            expected because of this
```

`if` 표현식의 타입은 하나여야 합니다. 첫 번째 갈래가 `&str`이므로 두 번째 갈래도 `&str`이어야 합니다. 동적 타입 언어에서 온 독자라면 "경우에 따라 다른 타입을 돌려주고 싶다"는 생각이 들 수 있는데, Rust에서는 8장의 열거형으로 "여러 가능성 중 하나"를 표현합니다.

### 실수 4: else 없는 if를 값으로 사용 (E0317)

```rust,compile_fail
fn main() {
    let n = 5;
    let label: &str = if n > 0 { "positive" };
}
```

```text
error[E0317]: `if` may be missing an `else` clause
 --> src/main.rs:3:23
  |
3 |     let label: &str = if n > 0 { "positive" };
  |         -----         ^^^^^^^^^^^^^^^^^^^^^^^ expected `&str`, found `()`
  |         |
  |         expected because of this assignment
  |
  = note: `if` expressions without `else` evaluate to `()`
  = help: consider adding an `else` block that evaluates to the expected type
```

`note:`가 규칙을 그대로 설명합니다. `else`가 없는 `if`의 값은 `()`입니다. 조건이 거짓일 때 쓸 값을 정해 `else`를 추가하십시오. 값이 "있을 수도 없을 수도 있다"면 8장의 `Option`을 씁니다. `if n > 0 { Some("positive") } else { None }`

### 실수 5: while에서 값을 가진 break (E0571)

```rust,compile_fail
fn main() {
    let mut i = 0;
    let found = while i < 10 {
        if i == 7 { break i; }
        i += 1;
    };
}
```

```text
error[E0571]: `break` with value from a `while` loop
 --> src/main.rs:4:21
  |
3 |     let found = while i < 10 {
  |                 ------------ you can't `break` with a value in a `while` loop
4 |         if i == 7 { break i; }
  |                     ^^^^^^^ can only break with a value inside `loop` or breakable block
  |
help: use `break` on its own without a value inside this `while` loop
```

3.4절에서 설명했듯이 `while`은 한 번도 실행되지 않고 끝날 수 있으므로 값을 돌려줄 수 없습니다. 값을 돌려주려면 `loop`로 바꾸고 종료 조건을 안에서 검사합니다.

```rust
fn main() {
    let mut i = 0;
    let found = loop {
        if i >= 10 { break None; }
        if i == 7 { break Some(i); }
        i += 1;
    };
    println!("{found:?}"); // Some(7)
}
```

`while`의 조건이 거짓이 되어 끝나는 경우를 `break None`으로, 값을 찾은 경우를 `break Some(i)`로 표현했습니다. "찾았을 수도, 못 찾았을 수도 있다"는 결과를 `Option`이 정확히 표현합니다.

### 실수 6: 매개변수 타입 생략

```rust,compile_fail
fn double(x) -> i32 {
    x * 2
}
```

```text
error: expected one of `:`, `@`, or `|`, found `)`
 --> src/lib.rs:1:12
  |
1 | fn double(x) -> i32 {
  |            ^ expected one of `:`, `@`, or `|`
  |
help: if this is a parameter name, give it a type
  |
1 | fn double(x: TypeName) -> i32 {
  |            ++++++++++
help: if this is a type, explicitly ignore the parameter name
  |
1 | fn double(_: x) -> i32 {
  |           ++
```

문법 오류이므로 메시지가 기계적으로 보이지만, `help:`가 두 가지 해석을 모두 제시합니다. `x`가 매개변수 이름이라면 타입을 붙이라는 것입니다. 3.1절에서 설명했듯이 함수 시그니처의 타입은 추론되지 않습니다. 여러 타입에 동작하는 함수가 필요하다면 11장의 제네릭을 씁니다.

## 3.8 설계 관점: 표현식으로 생각하기

Rust의 표현식 중심 문법은 단지 문법의 취향이 아니라, 코드의 구조를 바꿉니다.

**변수를 나중에 채우지 말고, 값으로 초기화하라.** 다른 언어에서는 다음과 같은 코드를 자주 씁니다.

```rust,ignore
let label;
if score >= 90 {
    label = "excellent";
} else {
    label = "good";
}
```

이 코드는 Rust에서도 컴파일되지만(컴파일러는 모든 경로에서 `label`이 정확히 한 번 초기화되는지 검사합니다), 관용적인 형태는 다음과 같습니다.

```rust,ignore
let label = if score >= 90 { "excellent" } else { "good" };
```

두 번째 형태는 `label`이 어떤 값들 중 하나로 정해진다는 사실을 한 문장으로 보여 주고, `label`을 불변으로 유지합니다. 갈래를 추가하다가 한 경로에서 대입을 빠뜨리는 실수도 불가능합니다. 값이 복잡한 계산으로 정해진다면 블록 표현식을 쓰십시오. 계산에만 쓰이는 임시 변수가 블록 안에 갇혀 바깥 스코프를 어지럽히지 않습니다.

**반복문보다 계산의 결과에 이름을 붙여라.** `loop`가 값을 돌려줄 수 있다는 것은 "반복해서 무언가를 찾는다"는 의도를 `let result = loop { ... };`로 표현할 수 있다는 뜻입니다. 16장에서 배울 이터레이터는 이 아이디어를 더 밀고 나가, 대부분의 반복문을 `let total = items.iter().map(...).sum();` 같은 하나의 표현식으로 바꿔 줍니다.

**일찍 반환하는 것은 여전히 좋은 습관이다.** 표현식 중심이라고 해서 `return`을 피할 필요는 없습니다. 함수 앞부분에서 예외적인 경우를 걸러 내는 **가드 절(guard clause)** 은 들여쓰기를 줄이고 정상 경로를 분명하게 만듭니다. 예제 3-1의 `abs_diff`와 연습 문제 2의 `is_prime`이 그 예입니다. 원칙은 단순합니다. 함수의 정상적인 결과는 마지막 표현식으로, 예외적인 탈출은 `return`으로 표현합니다. 9장에서 배울 `?` 연산자는 이 "일찍 반환하기"를 오류 처리에 맞게 다듬은 것입니다.

## 요약

- 함수의 매개변수와 반환값의 타입은 항상 적는다. 함수 본문의 마지막 표현식이 반환값이며, `return`은 일찍 빠져나갈 때 쓴다.
- Rust는 표현식 중심의 언어다. 블록, `if`, `loop`, `match`가 모두 값을 가진다.
- 세미콜론은 표현식을 문장으로 바꾼다. 마지막 표현식이 없는 블록의 값은 `()`다.
- `if`의 조건은 반드시 `bool`이다. `if`를 값으로 쓰려면 모든 갈래의 타입이 같아야 하고 `else`가 있어야 한다. 그래서 삼항 연산자가 없다.
- `loop`는 `break 값`으로 값을 돌려줄 수 있다. `while`은 값을 돌려줄 수 없다.
- `for`는 범위와 컬렉션을 순회하며, 인덱스를 직접 다루는 것보다 안전하고 빠르다. `a..b`는 b 미만, `a..=b`는 b 이하다.
- 레이블(`'outer`)을 붙이면 중첩된 반복문을 한 번에 빠져나오거나 바깥 반복의 다음 차례로 넘어갈 수 있다. 레이블 블록은 `break '레이블 값`으로 값을 돌려준다.

## 퀴즈

**문제 1.** 다음 코드는 컴파일될까요? 컴파일된다면 출력은 무엇일까요?

```rust,ignore
fn main() {
    let x = {
        let a = 2;
        let b = 3;
        a * b
    };
    println!("{x}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `6`입니다. 블록의 마지막 표현식 `a * b`에 세미콜론이 없으므로 그 값이 블록의 값이 됩니다. `a`와 `b`는 블록이 끝나면 사라집니다.

</details>

**문제 2.** 다음 함수는 컴파일될까요?

```rust,ignore
fn max(a: i32, b: i32) -> i32 {
    if a > b {
        a
    } else {
        b
    };
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다** (`E0308`). `if` 표현식 전체 뒤에 세미콜론이 붙어 문장이 되었으므로 함수 본문에는 마지막 표현식이 없고, `()`를 돌려주게 됩니다. 마지막 세미콜론을 지우면 컴파일됩니다.

</details>

**문제 3.** 다음 코드의 출력은 무엇일까요?

```rust,ignore
fn main() {
    let mut count = 0;
    let result = loop {
        count += 3;
        if count > 10 {
            break count * 2;
        }
    };
    println!("{result}");
}
```

<details>
<summary>정답 보기</summary>

**24**입니다. `count`는 3, 6, 9, 12로 증가하고, 12에서 처음으로 10을 넘으므로 `break 12 * 2`가 실행됩니다.

</details>

**문제 4.** `for i in 1..4`와 `for i in 1..=4`는 각각 몇 번 반복할까요?

<details>
<summary>정답 보기</summary>

**3번과 4번**입니다. `1..4`는 1, 2, 3이고, `1..=4`는 1, 2, 3, 4입니다.

</details>

**문제 5.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let n = 7;
    let parity = if n % 2 == 0 { "even" } else if n % 2 == 1 { "odd" };
    println!("{parity}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다** (`E0317`). 사람은 두 조건이 모든 경우를 다룬다는 것을 알지만, 컴파일러는 `if`의 조건을 분석해 그것을 증명하지 않습니다. 마지막에 `else`가 없으므로 값이 없는 경로가 존재한다고 판단합니다. 두 번째 조건을 `else`로 바꾸면 됩니다.

</details>

**문제 6.** 다음 코드의 출력은 무엇일까요?

```rust,ignore
fn main() {
    let mut hits = 0;
    'outer: for i in 0..3 {
        for j in 0..3 {
            if j == 2 {
                continue 'outer;
            }
            if i == 2 {
                break 'outer;
            }
            hits += 1;
        }
    }
    println!("{hits}");
}
```

<details>
<summary>정답 보기</summary>

**4**입니다. `i`가 0일 때와 1일 때 각각 `j`가 0, 1인 두 번씩 `hits`가 증가하고(`j == 2`에서 바깥 반복의 다음 차례로 넘어감), `i`가 2가 되면 `j == 0`에서 `break 'outer`로 전체 반복이 끝납니다. 2 + 2 = 4입니다.

</details>

**문제 7.** 다음 중 Rust에 **없는** 기능은 무엇일까요?

1. 값을 돌려주는 `loop`
2. 삼항 연산자 `조건 ? a : b`
3. 레이블이 붙은 `continue`
4. 함수 중간의 `return`

<details>
<summary>정답 보기</summary>

**2번**입니다. `if`가 표현식이므로 `if 조건 { a } else { b }`가 삼항 연산자의 역할을 합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch03-functions-control-flow/src/solutions.rs`에 있습니다.

### 연습 문제 1: 피보나치 수

n번째 피보나치 수를 돌려주는 함수 `fibonacci(n: u32) -> u64`를 반복문으로 작성하십시오. F(0) = 0, F(1) = 1, F(n) = F(n-1) + F(n-2)입니다. F(90)을 계산해 보십시오. 재귀로 작성하면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

```rust
fn fibonacci(n: u32) -> u64 {
    let (mut a, mut b) = (0u64, 1u64);
    for _ in 0..n {
        let next = a + b;
        a = b;
        b = next;
    }
    a
}
```

튜플 구조 분해로 두 가변 변수를 한 줄에 선언했습니다. 반복 변수가 필요 없을 때는 `_`를 씁니다. F(90) = 2,880,067,194,370,816,120입니다. `u64`에는 F(93)까지 담기지만, 이 구현은 반복할 때마다 한 단계 앞의 값(`b`)까지 계산하므로 `fibonacci(93)`을 호출하면 F(94)를 계산하다가 디버그 빌드에서 오버플로로 패닉합니다. 경계 값을 다룰 때는 이런 "한 칸 더 계산하는" 구현의 세부까지 확인해야 합니다.

재귀로 그대로 옮긴 `fib(n - 1) + fib(n - 2)`는 같은 값을 지수적으로 반복 계산하므로 F(50)만 되어도 몇 분이 걸립니다. Rust에는 꼬리 호출 최적화가 보장되지 않으므로 깊은 재귀는 스택 오버플로의 위험도 있습니다. 반복문으로 표현할 수 있는 계산은 반복문으로 쓰는 것이 Rust의 관례입니다.

</details>

### 연습 문제 2: 소수 판별

`is_prime(n: u32) -> bool`을 작성하십시오. 0과 1은 소수가 아닙니다. 2부터 √n까지만 나눠 보면 충분합니다. 제곱근을 계산하는 대신 `d * d <= n` 조건을 쓰면 부동소수점 없이 구현할 수 있습니다.

<details>
<summary>정답 보기</summary>

```rust
fn is_prime(n: u32) -> bool {
    if n < 2 {
        return false;
    }
    let mut d = 2;
    while d * d <= n {
        if n % d == 0 {
            return false;
        }
        d += 1;
    }
    true
}
```

함수 앞부분의 가드 절과 반복 중간의 `return false`가 예외적인 경우를 걸러 내고, 마지막 표현식 `true`가 정상적인 결론을 나타냅니다. 3.8절에서 설명한 "정상 결과는 마지막 표현식, 예외적인 탈출은 `return`" 원칙의 예입니다.

`n`이 `u32::MAX`에 가까우면 `d * d`가 오버플로할 수 있다는 점도 생각해 보십시오. 엄밀하게 하려면 `d <= n / d`로 바꾸면 됩니다.

</details>

### 연습 문제 3: 콜라츠 단계 수

양의 정수 n에서 시작해, 짝수면 2로 나누고 홀수면 3을 곱하고 1을 더하는 과정을 1이 될 때까지 반복합니다. 1에 도달하기까지의 단계 수를 돌려주는 함수 `collatz_steps(start: u64) -> u32`를 `loop`와 `break 값`으로 작성하십시오. 27에서 시작하면 111단계가 걸립니다.

<details>
<summary>정답 보기</summary>

```rust
fn collatz_steps(start: u64) -> u32 {
    let mut n = start;
    let mut steps = 0;
    loop {
        if n <= 1 {
            break steps;
        }
        n = if n % 2 == 0 { n / 2 } else { 3 * n + 1 };
        steps += 1;
    }
}
```

`loop` 표현식이 함수 본문의 마지막 표현식이므로, `break steps`의 값이 곧 함수의 반환값입니다. 다음 값을 계산하는 줄은 `if` 표현식의 값을 바로 대입합니다. 조건을 `n == 1` 대신 `n <= 1`로 쓴 것은 0을 넣었을 때 무한 반복에 빠지지 않게 하기 위해서입니다.

</details>

### 연습 문제 4: 피타고라스 세 쌍

1부터 `limit`까지의 범위에서 a² + b² = c²이고 a < b < c인 첫 번째 세 쌍을 찾는 함수 `first_pythagorean_triple(limit: u32) -> Option<(u32, u32, u32)>`를 작성하십시오. c가 작은 것부터 찾고, 찾자마자 세 겹의 반복문을 한 번에 빠져나와야 합니다. 찾지 못하면 `None`을 돌려줍니다.

<details>
<summary>정답 보기</summary>

```rust
fn first_pythagorean_triple(limit: u32) -> Option<(u32, u32, u32)> {
    let mut found = None;
    'search: for c in 1..=limit {
        for b in 1..c {
            for a in 1..b {
                if a * a + b * b == c * c {
                    found = Some((a, b, c));
                    break 'search;
                }
            }
        }
    }
    found
}
```

안쪽 반복의 범위를 `1..c`, `1..b`로 잡아 a < b < c 조건을 반복 구조로 표현했습니다. `break 'search`가 세 반복문을 한 번에 빠져나옵니다. 함수로 분리했으므로 `found` 변수 없이 `return Some((a, b, c));`로 쓸 수도 있는데, 실제로 그쪽이 더 간결합니다. 레이블은 함수로 나누기 어색한 경우에 진가를 발휘합니다.

</details>

### 연습 문제 5 (도전): 자릿수의 합

음이 아닌 정수의 각 자릿수를 더한 값을 돌려주는 함수 `digit_sum(n: u64) -> u64`를 작성하십시오. 문자열로 변환하지 말고 나눗셈과 나머지만 쓰십시오. `digit_sum(9875)`는 29입니다.

<details>
<summary>정답 보기</summary>

```rust
fn digit_sum(mut n: u64) -> u64 {
    let mut sum = 0;
    while n > 0 {
        sum += n % 10;
        n /= 10;
    }
    sum
}
```

매개변수에 `mut`을 붙이면 함수 안에서 그 값을 바꿀 수 있습니다. 호출하는 쪽의 변수에는 영향이 없습니다. 정수는 `Copy` 타입이라 함수에 복사본이 넘어오기 때문입니다(4장). `% 10`으로 마지막 자릿수를 꺼내고 `/= 10`으로 그 자릿수를 버리는 과정을 0이 될 때까지 반복합니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 3.3절 "Functions", 3.5절 "Control Flow"
- 『The Rust Reference』의 "Statements and expressions" 장: 어떤 구문이 표현식이고 어떤 구문이 문장인지에 대한 정확한 정의
- 『Rust by Example』의 "Flow of Control" 장

다음 장은 이 책의 첫 번째 고비이자 가장 중요한 장인 소유권입니다. 지금까지는 정수와 문자열 리터럴처럼 단순한 값만 다뤘지만, 힙에 데이터를 가진 `String`을 함수에 넘기는 순간 Rust는 다른 언어와 전혀 다르게 동작하기 시작합니다.
