---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch05-references-borrowing/","dg-note-properties":{}}
---


# 5장 참조와 차용, 슬라이스

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 참조를 만들어 소유권을 넘기지 않고 값을 빌려줄 수 있다.
> - 공유 참조(`&T`)와 가변 참조(`&mut T`)의 규칙을 말하고, 그 규칙이 막는 버그를 설명할 수 있다.
> - 참조가 언제 끝나는지(NLL) 판단하고, 차용 충돌 오류를 코드 순서를 바꿔 해결할 수 있다.
> - 매달린 참조가 컴파일되지 않는 이유를 설명할 수 있다.
> - 문자열 슬라이스(`&str`)와 일반 슬라이스(`&[T]`)를 쓰고, 그 메모리 표현을 설명할 수 있다.
> - 함수의 매개변수로 `String`, `&str`, `&mut String` 중 무엇을 받을지 결정할 수 있다.

4장의 끝에서 우리는 불편함 하나를 남겨 두었습니다. 문자열의 길이를 재려고 소유권을 넘겼다가 튜플로 돌려받아야 했던 `calculate_length`입니다. 이 장은 그 불편함을 해결하는 **참조(reference)** 와 **차용(borrowing)** 을 다룹니다.

참조 자체는 새로운 개념이 아닙니다. C의 포인터, C++의 참조, Java와 Python의 객체 참조가 모두 비슷한 일을 합니다. Rust의 참조가 다른 점은 컴파일러가 **참조의 사용 규칙을 검사한다**는 것입니다. 이 규칙을 검사하는 컴파일러의 구성 요소를 **차용 검사기(borrow checker)** 라고 부릅니다. Rust를 배우는 사람이 가장 많이 다투는 상대이자, Rust가 데이터 경쟁 없는 동시성을 약속할 수 있는 근거입니다.

## 5.1 소유권을 넘기지 않고 빌려주기

**예제 5-1** 참조로 빌려주기 (`code/ch05-references-borrowing/examples/ex01_borrow.rs`)

```rust
//! 예제 5-1: 참조로 빌려주기.
//! 실행: cargo run -p ch05-references-borrowing --example ex01_borrow

fn calculate_length(s: &String) -> usize {
    s.len()
} // `s` goes out of scope, but it does not own the String: nothing is dropped

fn main() {
    let s = String::from("hello");
    let len = calculate_length(&s); // lend `s` instead of moving it
    println!("'{s}' has {len} bytes"); // `s` is still ours

    // Several shared references may exist at the same time.
    let r1 = &s;
    let r2 = &s;
    println!("{r1} and {r2} point to the same String: {}", std::ptr::eq(r1, r2));

    // A reference is a pointer: 8 bytes on a 64-bit machine.
    println!("size_of::<&String>() = {}", std::mem::size_of::<&String>());

    // Method calls and comparisons auto-dereference.
    let r = &s;
    println!("r.len() = {}, *r == \"hello\": {}", r.len(), *r == "hello");
}
```

```text
'hello' has 5 bytes
hello and hello point to the same String: true
size_of::<&String>() = 8
r.len() = 5, *r == "hello": true
```

`&s`는 `s`를 **가리키는 참조**를 만듭니다. 타입은 `&String`이며 "String에 대한 참조"라고 읽습니다. 참조를 만드는 행위를 **차용(borrowing)** 이라고 부릅니다. 실생활에서 물건을 빌리는 것과 같습니다. 빌린 사람은 물건을 쓸 수 있지만 주인이 아니므로, 다 쓰면 돌려줘야 하고 마음대로 버릴 수도 없습니다.

메모리 관점에서 보면 참조는 포인터입니다.

```text
   calculate_length의 s         main의 s                       힙
  ┌─────────┐             ┌──────────┬───────┐         ┌───┬───┬───┬───┬───┐
  │ ptr ────┼────────────▶│ ptr      │ ──────┼───────▶ │ h │ e │ l │ l │ o │
  └─────────┘             │ capacity │ 5     │         └───┴───┴───┴───┴───┘
   &String (8바이트)       │ length   │ 5     │
                          └──────────┴───────┘
                           String (24바이트)
```

함수 `calculate_length`의 매개변수 `s`는 `String`을 소유하지 않으므로, 함수가 끝나 `s`가 스코프를 벗어나도 아무것도 해제되지 않습니다. 원래 값은 `main`의 `s`가 계속 소유합니다.

참조를 쓰는 방법에 대해 두 가지를 알아 둡시다.

**역참조(dereference).** 참조가 가리키는 값에 접근하려면 `*` 연산자를 씁니다. 예제의 `*r == "hello"`가 그 예입니다. 하지만 실제로 `*`를 쓸 일은 많지 않습니다.

**자동 역참조.** 메서드를 호출할 때(`r.len()`), 필드에 접근할 때, `println!`으로 출력할 때 Rust는 필요한 만큼 자동으로 역참조합니다. C처럼 `->`와 `.`을 구분할 필요가 없습니다. 이 동작은 17장에서 배울 `Deref` 트레이트로 일반화됩니다.

## 5.2 공유 참조와 가변 참조

참조에는 두 종류가 있습니다.

| | 공유 참조 `&T` | 가변 참조 `&mut T` |
|---|---|---|
| 만드는 법 | `&x` | `&mut x` (`x`는 `mut`이어야 함) |
| 할 수 있는 일 | 읽기 | 읽기와 쓰기 |
| 동시에 몇 개 | 여러 개 | 하나만 |
| `Copy` 여부 | `Copy` | `Copy` 아님 |
| 다른 이름 | 불변 참조 | 배타적 참조(exclusive reference) |

`&T`를 불변 참조(immutable reference)라고도 부르지만, 공유 참조(shared reference)라는 이름이 본질을 더 잘 드러냅니다. 마찬가지로 `&mut T`의 본질은 "가변"이 아니라 **"배타적"** 입니다. 이 구분이 왜 중요한지는 17장의 내부 가변성에서 분명해집니다.

**예제 5-2** 가변 참조 (`code/ch05-references-borrowing/examples/ex02_mutable.rs`)

```rust
//! 예제 5-2: 가변 참조.
//! 실행: cargo run -p ch05-references-borrowing --example ex02_mutable

fn add_exclamation(s: &mut String) {
    s.push('!');
}

fn double_all(values: &mut [i32]) {
    for v in values.iter_mut() {
        *v *= 2; // write through the reference with `*`
    }
}

fn main() {
    let mut greeting = String::from("hello");
    add_exclamation(&mut greeting);
    add_exclamation(&mut greeting);
    println!("{greeting}");

    let mut numbers = [1, 2, 3];
    double_all(&mut numbers);
    println!("{numbers:?}");

    // Explicit dereference on a plain integer reference
    let mut count = 10;
    let r = &mut count;
    *r += 5;
    println!("count = {count}");

    // Only one mutable reference at a time, but scopes can separate them.
    let mut text = String::from("a");
    {
        let first = &mut text;
        first.push('b');
    } // `first` ends here
    let second = &mut text;
    second.push('c');
    println!("text = {text}");
}
```

```text
hello!!
[2, 4, 6]
count = 15
text = abc
```

`add_exclamation(&mut greeting)`은 `greeting`을 수정할 수 있게 빌려줍니다. 함수 시그니처의 `&mut String`과 호출하는 쪽의 `&mut greeting` 모두에 `mut`을 적어야 한다는 점에 주목하십시오. 다른 언어에서는 함수가 인수를 수정하는지 알려면 함수 본문이나 문서를 읽어야 하지만, Rust에서는 **호출하는 코드만 봐도** 알 수 있습니다.

정수를 가리키는 가변 참조를 통해 값을 바꿀 때는 `*r += 5`처럼 역참조를 명시해야 합니다. `r += 5`라고 쓰면 참조 자체에 5를 더하려는 것이 되어 컴파일 오류가 납니다. 반면 `first.push('b')`처럼 메서드를 호출할 때는 자동 역참조 덕분에 `*`가 필요 없습니다.

## 5.3 차용 규칙과 그 이유

차용 검사기가 강제하는 규칙은 두 가지뿐입니다.

> 1. 어느 시점에서든, 하나의 값에 대해 **가변 참조 하나** 또는 **공유 참조 여러 개** 중 하나만 존재할 수 있다.
> 2. 참조는 항상 **유효한 값**을 가리켜야 한다.

첫 번째 규칙은 흔히 **"공유 XOR 가변(aliasing XOR mutability)"** 이라고 요약됩니다. 여러 곳에서 동시에 볼 수 있거나(공유), 한 곳에서 바꿀 수 있거나(가변), 둘 중 하나입니다. 둘 다는 안 됩니다.

이 규칙은 지나치게 엄격해 보입니다. 같은 스레드 안에서 값을 읽으면서 동시에 수정하는 것이 왜 문제일까요? 다른 언어에서 이 규칙이 없을 때 생기는 버그들을 보면 이유가 보입니다.

**반복자 무효화(iterator invalidation).** Java에서 리스트를 순회하면서 그 리스트에 원소를 추가하면 `ConcurrentModificationException`이 발생합니다. C++에서 `std::vector`를 순회하면서 `push_back`을 하면, 벡터가 더 큰 메모리로 재할당될 때 반복자가 해제된 메모리를 가리키게 되어 정의되지 않은 동작이 일어납니다. 둘 다 "읽는 참조가 살아 있는 동안 수정한" 경우입니다. Java는 실행 중에 검사해서 예외를 던지고, C++는 검사하지 않아 메모리 오류가 됩니다. Rust는 이 코드를 **컴파일하지 않습니다**(5.9절 실수 3).

**데이터 경쟁(data race).** 두 스레드가 같은 메모리에 동시에 접근하고, 그중 하나 이상이 쓰기이며, 동기화가 없으면 데이터 경쟁입니다. 결과를 예측할 수 없고 재현하기도 어려운 최악의 버그입니다. 공유 XOR 가변 규칙은 데이터 경쟁의 조건 자체를 불가능하게 만듭니다. 여러 곳에서 접근할 수 있다면 아무도 쓸 수 없고, 누군가 쓸 수 있다면 그 사람만 접근할 수 있기 때문입니다. 18장에서 이 규칙이 스레드 사이에서도 그대로 적용되어 "두려움 없는 동시성(fearless concurrency)"을 가능하게 하는 것을 보게 됩니다.

**최적화.** 컴파일러는 `&mut T`가 그 값을 가리키는 유일한 참조라는 것을 알기 때문에, 함수 안에서 값을 레지스터에 담아 두고 다른 곳에서 바뀌었을까 걱정하지 않을 수 있습니다. C에서 `restrict` 키워드로 수동으로 약속해야 했던 성질이 Rust에서는 모든 가변 참조에 기본으로 적용됩니다.

예제 5-2의 마지막 부분은 첫 번째 규칙을 지키는 가장 간단한 방법을 보여 줍니다. 가변 참조 `first`를 블록 안에 가두면, 블록이 끝날 때 참조도 끝나므로 다음 가변 참조 `second`를 만들 수 있습니다. 그런데 사실 이 블록은 필요 없습니다. 다음 절에서 그 이유를 봅니다.

## 5.4 NLL: 참조는 언제 끝나는가

참조가 "살아 있는" 기간은 어디까지일까요? 초기 Rust(2018 에디션 이전)는 참조가 **스코프의 끝**까지 산다고 보았습니다. 지금의 Rust는 참조가 **마지막으로 사용되는 지점**에서 끝난다고 봅니다. 이 분석을 **NLL(Non-Lexical Lifetimes)** 이라고 부릅니다. 참조의 수명이 어휘적 범위(중괄호)가 아니라 실제 사용으로 결정된다는 뜻입니다.

**예제 5-3** 참조의 수명은 마지막 사용 지점에서 끝난다 (`code/ch05-references-borrowing/examples/ex03_nll.rs`)

```rust
//! 예제 5-3: 참조의 수명은 마지막 사용 지점에서 끝난다 (NLL).
//! 실행: cargo run -p ch05-references-borrowing --example ex03_nll

fn main() {
    let mut scores = vec![70, 85, 90];

    let first = &scores[0]; // shared borrow starts
    println!("first score: {first}"); // ...and ends here, at its last use

    scores.push(100); // so a mutable borrow is fine now
    println!("scores: {scores:?}");

    // Reborrowing: a `&mut` can be lent out temporarily.
    let r = &mut scores;
    add_bonus(r); // implicitly `&mut *r`; `r` is usable again afterwards
    add_bonus(r);
    r.push(0);
    println!("after bonuses: {scores:?}");
}

fn add_bonus(v: &mut Vec<i32>) {
    for s in v.iter_mut() {
        *s += 1;
    }
}
```

```text
first score: 70
scores: [70, 85, 90, 100]
after bonuses: [72, 87, 92, 102, 0]
```

`first`는 `scores`의 원소를 빌리지만, `println!`에서 마지막으로 쓰인 뒤에는 더 이상 쓰이지 않습니다. 그래서 그다음 줄의 `scores.push(100)`이 가변 참조를 만들어도 충돌하지 않습니다. 만약 `push` 뒤에 `first`를 다시 출력했다면 컴파일 오류가 납니다. 차용 충돌 오류를 만났을 때 가장 먼저 시도해 볼 해결책은 **코드의 순서를 바꿔 참조의 사용이 겹치지 않게 하는 것**입니다.

### 재차용

예제의 후반부는 한 가지 의문을 낳습니다. 가변 참조는 `Copy`가 아닌데, 어떻게 `r`을 `add_bonus(r)`에 두 번 넘길 수 있을까요? 첫 번째 호출에서 `r`이 이동했어야 하지 않을까요?

답은 **재차용(reborrow)** 입니다. 가변 참조를 `&mut T`를 받는 자리에 넘기면, 컴파일러는 `r` 자체를 이동시키는 대신 `&mut *r`, 즉 "`r`이 가리키는 값을 다시 빌린 새 참조"를 만들어 넘깁니다. 이 새 참조는 함수 호출이 끝나면 끝나고, 그 동안 `r`은 잠시 쓸 수 없는 상태가 되었다가 다시 쓸 수 있게 됩니다. 재차용은 자동으로 일어나므로 평소에는 의식할 필요가 없지만, 가변 참조가 "빌려준 것을 다시 빌려줄 수 있는" 구조라는 것을 알아 두면 13장의 라이프타임을 이해하기 쉬워집니다.

## 5.5 매달린 참조가 불가능한 이유

두 번째 규칙 "참조는 항상 유효한 값을 가리켜야 한다"는 **매달린 참조(dangling reference)** 를 막습니다. 매달린 참조는 이미 해제된 메모리를 가리키는 참조로, C에서 지역 변수의 주소를 반환할 때 생기는 고전적인 버그입니다.

```rust,compile_fail
fn dangle() -> &String {
    let s = String::from("hello");
    &s // `s` is dropped when the function returns
}
```

이 함수는 컴파일되지 않습니다. `s`는 함수가 끝날 때 해제되므로, 그 참조를 돌려주면 해제된 메모리를 가리키게 됩니다. 컴파일러가 보여 주는 오류(5.9절 실수 6)는 "라이프타임 지정자가 없다"는 다소 엉뚱해 보이는 내용인데, 이것은 13장의 주제인 **라이프타임(lifetime)** 과 관련이 있습니다. 지금은 다음 규칙만 기억하면 충분합니다.

> 함수가 참조를 돌려준다면, 그 참조는 **매개변수로 받은 참조로부터** 나온 것이어야 한다.

함수 안에서 새로 만든 값은 함수가 끝나면 해제되므로 그 참조를 돌려줄 수 없습니다. 이런 경우에는 참조가 아니라 **값 자체(`String`)를 돌려줘** 소유권을 호출하는 쪽에 넘기면 됩니다.

반대로 예제 5-4의 `first_word(s: &str) -> &str`는 매개변수 `s`가 가리키는 문자열의 일부를 돌려주므로 문제가 없습니다. 돌려준 참조는 원래 문자열이 살아 있는 동안 유효하고, 차용 검사기는 호출한 쪽에서 원래 문자열이 그보다 먼저 해제되거나 수정되지 않는지 검사합니다.

## 5.6 문자열 슬라이스와 &str

참조는 값 전체뿐 아니라 **연속된 일부**를 가리킬 수도 있습니다. 이것을 **슬라이스(slice)** 라고 부릅니다.

**예제 5-4** 문자열 슬라이스 (`code/ch05-references-borrowing/examples/ex04_string_slices.rs`)

```rust
//! 예제 5-4: 문자열 슬라이스.
//! 실행: cargo run -p ch05-references-borrowing --example ex04_string_slices

/// Returns the first word of `s` (everything before the first space).
fn first_word(s: &str) -> &str {
    for (i, b) in s.bytes().enumerate() {
        if b == b' ' {
            return &s[..i];
        }
    }
    s
}

fn main() {
    let sentence = String::from("hello wonderful world");

    let hello = &sentence[0..5];
    let world = &sentence[16..];
    let whole = &sentence[..];
    println!("[{hello}] [{world}] [{whole}]");

    // A slice is a (pointer, length) pair: a "fat" pointer of 16 bytes.
    println!("size_of::<&str>() = {}", std::mem::size_of::<&str>());
    println!("hello starts at the same address as sentence: {}", hello.as_ptr() == sentence.as_ptr());

    // &String coerces to &str, and string literals already are &str.
    println!("first_word(&sentence) = {}", first_word(&sentence));
    println!("first_word(\"literal text\") = {}", first_word("literal text"));
    println!("first_word(&sentence[6..]) = {}", first_word(&sentence[6..]));

    // Byte indices must fall on UTF-8 character boundaries.
    let korean = "안녕하세요";
    println!("len = {} bytes, chars = {}", korean.len(), korean.chars().count());
    println!("&korean[0..3] = {}", &korean[0..3]); // one 3-byte character
    println!("is_char_boundary(1) = {}", korean.is_char_boundary(1));
    println!("korean.get(0..1) = {:?}", korean.get(0..1)); // None instead of a panic
}
```

```text
[hello] [world] [hello wonderful world]
size_of::<&str>() = 16
hello starts at the same address as sentence: true
first_word(&sentence) = hello
first_word("literal text") = literal
first_word(&sentence[6..]) = wonderful
len = 15 bytes, chars = 5
&korean[0..3] = 안
is_char_boundary(1) = false
korean.get(0..1) = None
```

`&sentence[0..5]`는 `sentence`의 0번부터 5번 바이트 앞까지를 가리키는 **문자열 슬라이스**이며, 타입은 `&str`입니다. 범위 문법은 3장의 반복문과 같아서 `[..5]`, `[16..]`, `[..]`처럼 시작이나 끝을 생략할 수 있습니다.

슬라이스는 원래 문자열의 바이트를 복사하지 않습니다. 원래 데이터의 시작 위치를 가리키는 포인터와 길이, 두 값으로 이루어집니다. 그래서 `&str`의 크기는 포인터 하나(8바이트)인 `&String`과 달리 16바이트입니다. 이처럼 포인터에 부가 정보가 붙은 참조를 **넓은 포인터(fat pointer)** 라고 부릅니다.

```text
 hello: &str                        sentence의 힙 버퍼
 ┌────────┬─────┐       ┌───┬───┬───┬───┬───┬───┬───┬─────┬───┬───┬───┬───┬───┐
 │ ptr ───┼─────┼─────▶ │ h │ e │ l │ l │ o │   │ w │ ... │ w │ o │ r │ l │ d │
 │ len    │ 5   │       └───┴───┴───┴───┴───┴───┴───┴─────┴───┴───┴───┴───┴───┘
 └────────┴─────┘         0   1   2   3   4   5   6          16  17  18  19  20
 world: &str: ptr = 16번 위치, len = 5
```

### String과 &str

이제 두 문자열 타입의 관계를 정리할 수 있습니다.

| | `String` | `&str` |
|---|---|---|
| 소유 | 소유한다. 해제할 책임이 있다 | 빌린다 |
| 크기 변경 | 가능(`push`, `push_str`) | 불가 |
| 메모리 | 스택의 머리(24바이트) + 힙 버퍼 | 넓은 포인터(16바이트)가 어딘가의 UTF-8 바이트를 가리킴 |
| 만드는 법 | `String::from`, `to_string`, `format!` | 리터럴, `&s[..]`, `&String`에서 자동 변환 |

**문자열 리터럴은 `&str`입니다.** `"literal text"`의 바이트는 컴파일된 실행 파일 안에 들어 있고, 리터럴은 그곳을 가리키는 슬라이스입니다. 이 데이터는 프로그램이 실행되는 내내 존재하므로 리터럴의 정확한 타입은 `&'static str`입니다. 2장의 연습 문제에서 본 `'static`이 바로 이것입니다.

**`&String`은 `&str`로 자동 변환됩니다.** `first_word(&sentence)`에서 `&sentence`의 타입은 `&String`인데 함수는 `&str`를 받습니다. 컴파일러가 **역참조 강제 변환(deref coercion)** 으로 `&String`을 `&str`로 바꿔 주기 때문입니다. 덕분에 `&str`를 받는 함수 하나로 `String`, 리터럴, 다른 슬라이스를 모두 처리할 수 있습니다. 이것이 5.8절에서 다룰 API 설계 원칙의 근거입니다.

### UTF-8과 문자 경계

Rust의 문자열은 항상 유효한 UTF-8입니다. 그런데 UTF-8에서 문자 하나는 1~4바이트를 차지하므로, 바이트 인덱스로 문자를 자르다 보면 문자의 중간을 자를 수 있습니다. "안녕하세요"는 다섯 글자지만 15바이트이고, 첫 글자 '안'은 0~2번 바이트를 차지합니다. `&korean[0..1]`처럼 문자 중간을 자르면 결과가 유효한 UTF-8이 아니게 되므로 Rust는 **패닉**합니다(5.9절 실수 8). 범위가 경계에 맞는지 확신할 수 없다면 `get(0..1)`을 쓰면 됩니다. 패닉 대신 `None`을 돌려줍니다.

같은 이유로 `s[0]`처럼 문자열에 정수 인덱스로 접근하는 문법은 아예 없습니다. 0번 "문자"인지 0번 "바이트"인지 모호하고, 문자 기준이라면 앞에서부터 세야 하므로 O(1)이 아니기 때문입니다. 문자 단위로 다루려면 `s.chars()`, 바이트 단위로 다루려면 `s.bytes()`나 `s.as_bytes()`를 씁니다. `first_word`는 공백이 1바이트 ASCII 문자이므로 바이트 단위로 찾아도 안전합니다. 찾은 위치가 반드시 문자 경계이기 때문입니다.

## 5.7 배열과 벡터의 슬라이스

슬라이스는 문자열 전용이 아닙니다. 배열과 벡터의 연속된 일부도 `&[T]` 타입의 슬라이스로 가리킬 수 있습니다.

**예제 5-5** 배열과 벡터의 슬라이스 (`code/ch05-references-borrowing/examples/ex05_slices.rs`)

```rust
//! 예제 5-5: 배열과 벡터의 슬라이스.
//! 실행: cargo run -p ch05-references-borrowing --example ex05_slices

fn sum(values: &[i32]) -> i32 {
    let mut total = 0;
    for v in values {
        total += v;
    }
    total
}

fn largest(values: &[i32]) -> Option<i32> {
    let mut best = *values.first()?;
    for &v in values {
        if v > best {
            best = v;
        }
    }
    Some(best)
}

fn main() {
    let array = [3, 1, 4, 1, 5, 9, 2, 6];
    let vector = vec![10, 20, 30];

    // One function accepts arrays, vectors and parts of either.
    println!("sum(&array) = {}", sum(&array));
    println!("sum(&vector) = {}", sum(&vector));
    println!("sum(&array[2..5]) = {}", sum(&array[2..5]));
    println!("largest(&array) = {:?}", largest(&array));
    println!("largest(&[]) = {:?}", largest(&[]));

    // Useful slice methods
    let (left, right) = array.split_at(3);
    println!("split_at(3): {left:?} | {right:?}");
    println!("first = {:?}, last = {:?}", array.first(), array.last());
    println!("contains(&9) = {}", array.contains(&9));
    print!("windows(3) sums:");
    for w in array.windows(3) {
        print!(" {}", sum(w));
    }
    println!();
    print!("chunks(3):");
    for c in array.chunks(3) {
        print!(" {c:?}");
    }
    println!();

    // Mutable slices
    let mut data = [5, 3, 8, 1];
    data[1..].sort();
    println!("sorted tail: {data:?}");
    data.swap(0, 3);
    println!("after swap(0, 3): {data:?}");
}
```

```text
sum(&array) = 31
sum(&vector) = 60
sum(&array[2..5]) = 10
largest(&array) = Some(9)
largest(&[]) = None
split_at(3): [3, 1, 4] | [1, 5, 9, 2, 6]
first = Some(3), last = Some(6)
contains(&9) = true
windows(3) sums: 8 6 10 15 16 17
chunks(3): [3, 1, 4] [1, 5, 9] [2, 6]
sorted tail: [5, 1, 3, 8]
after swap(0, 3): [8, 1, 3, 5]
```

`sum(values: &[i32])` 하나로 배열(`&array`), 벡터(`&vector`), 그 일부(`&array[2..5]`)를 모두 처리했습니다. `&[i32; 8]`과 `&Vec<i32>`가 `&[i32]`로 자동 변환되기 때문입니다. 문자열에서 `&str`이 하던 역할을 일반 데이터에서는 `&[T]`가 합니다. 실제로 `&str`은 "유효한 UTF-8임이 보장된 `&[u8]`"이라고 생각해도 됩니다.

슬라이스에는 유용한 메서드가 많습니다. `split_at`, `first`, `last`, `contains`, `windows`(겹치는 창), `chunks`(겹치지 않는 묶음), `sort`, `swap`, `binary_search`, `iter` 등입니다. 이 메서드들은 대부분 배열과 벡터가 아니라 **슬라이스에 정의되어** 있고, 배열과 벡터는 슬라이스로 자동 변환되어 그 메서드를 씁니다. 그래서 표준 라이브러리 문서에서 `Vec`의 메서드를 찾을 때는 `Vec` 문서의 "Methods from Deref<Target = [T]>" 부분도 함께 보아야 합니다.

가변 슬라이스 `&mut [T]`도 있습니다. `data[1..].sort()`는 배열의 1번부터 끝까지만 정렬합니다. 원본 배열의 일부를 제자리에서 수정하는 것입니다.

`largest`는 빈 슬라이스가 들어오면 가장 큰 값이 없으므로 `Option<i32>`를 돌려줍니다. 첫 줄의 `*values.first()?`는 첫 원소의 참조를 얻어(`first()`), 없으면 함수에서 `None`을 돌려주고(`?`), 있으면 역참조해 값을 복사합니다(`*`). `for &v in values`의 `&v`는 참조를 구조 분해해 값을 꺼내는 패턴입니다. `i32`가 `Copy`이므로 가능한 방법이며, 8장에서 패턴을 자세히 다룹니다.

## 5.8 API 설계: 무엇을 받을 것인가

### 컬렉션을 순회하는 세 가지 방법

4장에서 `for x in v`가 벡터를 소비한다는 것을 보았습니다. 참조를 배운 지금은 세 가지 선택지가 있습니다.

**예제 5-6** 컬렉션을 순회하는 세 가지 방법 (`code/ch05-references-borrowing/examples/ex06_iterate.rs`)

```rust
//! 예제 5-6: 컬렉션을 순회하는 세 가지 방법.
//! 실행: cargo run -p ch05-references-borrowing --example ex06_iterate

fn main() {
    let mut names = vec![String::from("ann"), String::from("bob")];

    // 1. Shared borrow: read each element; `names` stays usable.
    for name in &names {
        print!("{name} "); // name: &String
    }
    println!("| still have {} names", names.len());

    // 2. Mutable borrow: modify each element in place.
    for name in &mut names {
        name.push('!'); // name: &mut String
    }
    println!("{names:?}");

    // 3. By value: consume the vector and take ownership of each element.
    let mut total = 0;
    for name in names {
        total += name.len(); // name: String
    }
    println!("total = {total}");
    // println!("{names:?}"); // error[E0382]: `names` was moved by the loop
}
```

```text
ann bob | still have 2 names
["ann!", "bob!"]
total = 8
```

| 문법 | 원소의 타입 | 컬렉션은 | 쓰는 곳 |
|---|---|---|---|
| `for x in &v` | `&T` | 그대로 남는다 | 읽기만 할 때 (가장 흔함) |
| `for x in &mut v` | `&mut T` | 그대로 남는다(내용은 바뀜) | 원소를 제자리에서 수정할 때 |
| `for x in v` | `T` | 소비된다 | 원소의 소유권을 가져가야 할 때 |

이 표는 이 장 전체의 요약이기도 합니다. **읽기만 하면 빌리고, 수정하면 가변으로 빌리고, 가져가야 할 때만 소유권을 받는다.**

### 매개변수 타입 고르기

함수의 매개변수 타입을 정할 때 다음 질문을 순서대로 던지십시오.

1. **함수가 값을 저장하거나, 다른 곳으로 넘기거나, 반환값의 일부로 돌려주는가?** 그렇다면 소유권을 받습니다. `String`, `Vec<T>`.
2. **함수가 값을 수정하는가?** 그렇다면 가변으로 빌립니다. `&mut String`, `&mut Vec<T>`, 길이를 바꾸지 않는다면 `&mut [T]`.
3. **읽기만 하는가?** 그렇다면 빌리되, 가능한 한 **일반적인 타입**으로 받습니다. `&String` 대신 `&str`, `&Vec<T>` 대신 `&[T]`.

세 번째 원칙이 특히 중요합니다. `fn count_words(s: &String)`은 `String`이 있어야만 호출할 수 있지만, `fn count_words(s: &str)`은 `String`, 리터럴, 다른 문자열의 일부 모두에 쓸 수 있습니다. 호출하는 쪽에서 `&String`을 넘기면 자동으로 변환되므로 잃는 것은 없습니다. Clippy는 `&String`이나 `&Vec<T>`를 매개변수로 받는 함수에 `ptr_arg` 경고를 띄워 이 원칙을 상기시켜 줍니다.

반환 타입에도 같은 원칙이 적용됩니다. 입력의 일부를 돌려주는 함수는 슬라이스를 돌려줘 할당을 피하고(`first_word`, 연습 문제 4의 `trim_spaces`), 새 데이터를 만드는 함수는 소유한 값을 돌려줍니다(`to_uppercase`가 `String`을 돌려주는 것처럼).

## 5.9 흔한 실수와 컴파일러 메시지 읽기

차용 오류 메시지는 공통된 구조를 가집니다. 메시지에 밑줄이 붙은 세 지점, 즉 **차용이 시작된 곳**, **충돌이 일어난 곳**, **차용이 나중에 쓰인 곳**을 찾으면 원인이 보입니다. 해결책도 대개 셋 중 하나입니다. 순서를 바꿔 사용이 겹치지 않게 하거나, 필요한 값을 미리 복사해 두거나, 구조를 바꿔 차용 자체를 피하는 것입니다.

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch05-references-borrowing/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 공유 참조가 살아 있는 동안 가변 참조 (E0502)

```rust,compile_fail
fn main() {
    let mut s = String::from("hello");
    let r1 = &s;
    let r2 = &mut s;
    r2.push('!');
    println!("{r1}");
}
```

```text
error[E0502]: cannot borrow `s` as mutable because it is also borrowed as immutable
 --> src/main.rs:4:14
  |
3 |     let r1 = &s;
  |              -- immutable borrow occurs here
4 |     let r2 = &mut s;
  |              ^^^^^^ mutable borrow occurs here
5 |     r2.push('!');
6 |     println!("{r1}");
  |                -- immutable borrow later used here
```

세 지점이 모두 표시되어 있습니다. 3번 줄에서 공유 차용이 시작되고, 4번 줄에서 가변 차용이 충돌하며, 6번 줄에서 공유 참조가 다시 쓰이므로 공유 차용이 4번 줄을 지나서까지 살아 있습니다. 6번 줄의 `println!`을 4번 줄 앞으로 옮기면 NLL 덕분에 오류가 사라집니다.

### 실수 2: 가변 참조 두 개 (E0499)

```rust,compile_fail
fn main() {
    let mut s = String::from("hello");
    let a = &mut s;
    let b = &mut s;
    a.push('!');
    b.push('?');
}
```

```text
error[E0499]: cannot borrow `s` as mutable more than once at a time
 --> src/main.rs:4:13
  |
3 |     let a = &mut s;
  |             ------ first mutable borrow occurs here
4 |     let b = &mut s;
  |             ^^^^^^ second mutable borrow occurs here
5 |     a.push('!');
  |     - first borrow later used here
```

같은 값에 대한 두 가변 참조는 사용이 겹치지 않을 때만 허용됩니다. 이 예제에서는 사실 참조 변수가 필요 없습니다. `s.push('!'); s.push('?');`라고 쓰면 됩니다. 메서드 호출은 그 호출 동안만 값을 빌립니다.

### 실수 3: 원소의 참조를 쥔 채 벡터에 push (E0502)

```rust,compile_fail
fn main() {
    let mut v = vec![1, 2, 3];
    let first = &v[0];
    v.push(4);
    println!("{first}");
}
```

```text
error[E0502]: cannot borrow `v` as mutable because it is also borrowed as immutable
 --> src/main.rs:4:5
  |
3 |     let first = &v[0];
  |                  - immutable borrow occurs here
4 |     v.push(4);
  |     ^^^^^^^^^ mutable borrow occurs here
5 |     println!("{first}");
  |                ----- immutable borrow later used here
```

5.3절에서 말한 반복자 무효화가 바로 이 상황입니다. "원소 하나를 읽고 있을 뿐인데 끝에 추가하는 것이 왜 문제인가?"라는 의문이 들 수 있습니다. `push`는 용량이 부족하면 더 큰 버퍼를 새로 할당하고 원소를 옮긴 뒤 옛 버퍼를 해제합니다. 그러면 `first`는 해제된 메모리를 가리키게 됩니다. 컴파일러는 `push`가 재할당을 할지 안 할지 모르므로 항상 막습니다.

해결책은 상황에 따라 다릅니다. 원소 값만 필요하다면 `let first = v[0];`처럼 복사해 둡니다(`i32`는 `Copy`). `String` 같은 원소라면 `push` 전에 필요한 작업을 끝내거나, 필요하면 `clone()`합니다. 원소를 가리키는 위치 정보를 오래 유지해야 한다면 참조 대신 **인덱스**를 저장하는 것이 Rust다운 방법입니다.

### 실수 4: 불변 변수를 가변으로 빌림 (E0596)

```rust,compile_fail
fn main() {
    let s = String::from("hello");
    let r = &mut s;
    r.push('!');
}
```

```text
error[E0596]: cannot borrow `s` as mutable, as it is not declared as mutable
 --> src/main.rs:3:13
  |
3 |     let r = &mut s;
  |             ^^^^^^ cannot borrow as mutable
  |
help: consider changing this to be mutable
  |
2 |     let mut s = String::from("hello");
  |         +++
```

가변 참조를 만들려면 원래 변수가 `mut`이어야 합니다. 불변으로 선언한 값은 어떤 경로로도 수정할 수 없다는 2장의 약속이 참조를 통해서도 지켜집니다.

### 실수 5: 빌려준 값을 이동 (E0505)

```rust,compile_fail
fn main() {
    let s = String::from("hello");
    let r = &s;
    let moved = s;
    println!("{r} {moved}");
}
```

```text
error[E0505]: cannot move out of `s` because it is borrowed
 --> src/main.rs:4:17
  |
2 |     let s = String::from("hello");
  |         - binding `s` declared here
3 |     let r = &s;
  |             -- borrow of `s` occurs here
4 |     let moved = s;
  |                 ^ move out of `s` occurs here
5 |     println!("{r} {moved}");
  |                - borrow later used here
```

빌려준 물건을 다른 사람에게 줘 버리면 빌린 사람이 가진 참조는 무효가 됩니다. 이동은 소유자를 바꾸는 일이므로, 빌려준 기간 동안에는 할 수 없습니다. 메시지의 `help:`는 `clone()`을 제안하지만(전체 출력에는 포함되어 있습니다), 대개는 이동을 참조의 마지막 사용 뒤로 옮기는 것으로 충분합니다.

### 실수 6: 지역 변수의 참조를 반환 (E0106)

```rust,compile_fail
fn dangle() -> &String {
    let s = String::from("hello");
    &s
}
```

```text
error[E0106]: missing lifetime specifier
 --> src/lib.rs:1:16
  |
1 | fn dangle() -> &String {
  |                ^ expected named lifetime parameter
  |
  = help: this function's return type contains a borrowed value, but there is no value for it to be borrowed from
help: consider using the `'static` lifetime, but this is uncommon unless you're returning a borrowed value from a `const` or a `static`
  |
1 | fn dangle() -> &'static String {
  |                 +++++++
help: instead, you are more likely to want to return an owned value
  |
1 - fn dangle() -> &String {
1 + fn dangle() -> String {
  |
```

이 메시지는 두 번째 `help`가 정답입니다. "빌려 올 값이 없다"는 첫 번째 `help`의 설명이 5.5절의 규칙 그대로입니다. 매개변수가 없으니 반환되는 참조가 빌려 올 곳도 없다는 것입니다. 첫 번째 `help`의 `'static`은 컴파일러가 기계적으로 제시하는 대안일 뿐이며, 이 경우에는 맞지 않습니다. 실제로 `&'static String`으로 바꾸면 다음 실수 7과 같은 오류가 납니다. 컴파일러의 제안을 고를 때도 판단이 필요합니다.

### 실수 7: 함수 안에서 만든 값의 참조를 반환 (E0515)

```rust,compile_fail
fn shout(text: &str) -> &str {
    let upper = text.to_uppercase();
    &upper
}
```

```text
error[E0515]: cannot return reference to local variable `upper`
 --> src/lib.rs:3:5
  |
3 |     &upper
  |     ^^^^^^ returns a reference to data owned by the current function
```

실수 6과 같은 문제가 다른 모습으로 나타났습니다. 이번에는 매개변수 `text`가 있으므로 시그니처 자체는 문제가 없고, 컴파일러는 "돌려주는 참조는 `text`에서 빌린 것이어야 한다"고 이해합니다. 그런데 실제로 돌려주는 것은 함수 안에서 만든 `upper`의 참조입니다. `to_uppercase`는 새 문자열을 만들기 때문입니다(대문자로 바꾸면 길이가 바뀔 수도 있어서 원본의 일부로 표현할 수 없습니다). 반환 타입을 `String`으로 바꾸고 `upper`를 그대로 돌려주면 됩니다.

### 실수 8(실행 시간): 문자 경계가 아닌 곳에서 자르기

```rust,should_panic
fn main() {
    let korean = "안녕하세요";
    let first = &korean[0..1];
    println!("{first}");
}
```

```text
thread 'main' panicked at src/main.rs:3:24:
end byte index 1 is not a char boundary; it is inside '안' (bytes 0..3 of string)
```

이 코드는 컴파일되지만 실행하면 패닉합니다. 메시지가 친절하게 어느 문자의 몇 번째 바이트 범위를 침범했는지 알려 줍니다. 5.6절에서 설명했듯이 문자 단위로 다루려면 `chars()`를, 경계를 확신할 수 없다면 `get()`을 씁니다. 사용자 입력처럼 어떤 문자가 들어올지 모르는 문자열에서 고정된 바이트 인덱스로 자르는 코드는 ASCII만으로 테스트했을 때 발견되지 않다가 실제 서비스에서 패닉하는, 전형적인 국제화 버그입니다.

## 5.10 설계 관점: 차용 검사기와 함께 설계하기

차용 검사기와 다투고 있다면, 대개 코드가 아니라 **데이터 구조의 설계**가 문제입니다. 다음 원칙들이 도움이 됩니다.

**참조는 짧게 쓰라.** 참조는 "잠깐 빌려 보는" 용도에 가장 잘 맞습니다. 함수 인수로 넘기고, 계산에 쓰고, 끝내는 것입니다. 참조를 구조체 필드에 오래 보관하려는 순간 13장의 라이프타임이 필요해지고 설계가 복잡해집니다. 오래 유지해야 하는 연결은 참조 대신 인덱스나 키(ID)로 표현하는 것을 먼저 고려하십시오.

**데이터를 소유하는 곳을 하나로 정하라.** 여러 객체가 서로를 참조하는 그래프 구조는 Rust에서 가장 표현하기 어려운 구조입니다. 대신 모든 데이터를 하나의 컬렉션(예: `Vec<Node>`)이 소유하고, 관계는 인덱스로 표현하는 방식이 Rust에서 흔히 쓰입니다. 진짜로 공유 소유가 필요한 경우를 위해 17장의 `Rc`와 `RefCell`이 있지만, 먼저 이 단순한 방식으로 풀 수 있는지 검토하십시오.

**읽기 단계와 쓰기 단계를 나누라.** "순회하면서 수정한다"는 코드가 막히면, "순회하면서 무엇을 바꿀지 모은다"와 "모은 것을 적용한다"의 두 단계로 나누어 보십시오. 첫 단계는 공유 참조만, 둘째 단계는 가변 참조만 쓰므로 충돌이 없습니다. 이 방식은 다른 언어에서도 버그를 줄여 주는 좋은 습관입니다.

**`clone()`은 탈출구이지 패배가 아니다.** 4장에서 말했듯이, 작은 값을 복제해 차용 충돌을 피하는 것은 완전히 정당한 선택입니다. 성능이 문제가 되는지는 측정한 뒤에 판단하십시오. 다만 큰 데이터를 반복해서 복제하고 있다면 그것은 소유 구조를 다시 생각해 보라는 신호입니다.

## 요약

- 참조(`&T`)는 소유권을 넘기지 않고 값을 빌려준다. 참조가 스코프를 벗어나도 원래 값은 해제되지 않는다.
- 공유 참조 `&T`는 여러 개가 동시에 존재할 수 있고 읽기만 가능하다. 가변 참조 `&mut T`는 하나만 존재할 수 있고 읽고 쓸 수 있다. 이 "공유 XOR 가변" 규칙이 반복자 무효화와 데이터 경쟁을 막는다.
- 참조는 마지막으로 사용된 지점에서 끝난다(NLL). 차용 충돌은 사용 순서를 바꿔 해결할 수 있는 경우가 많다.
- 가변 참조를 함수에 넘기면 자동으로 재차용(`&mut *r`)되므로 같은 참조를 여러 번 넘길 수 있다.
- 참조는 항상 유효한 값을 가리켜야 한다. 함수가 반환하는 참조는 매개변수로 받은 참조에서 나와야 하며, 함수 안에서 만든 값은 소유한 값으로 돌려준다.
- 슬라이스는 연속된 일부를 가리키는 넓은 포인터(포인터 + 길이)다. `&str`은 문자열 슬라이스, `&[T]`는 일반 슬라이스다.
- 문자열 리터럴은 `&'static str`이다. `&String`은 `&str`로, `&Vec<T>`와 `&[T; N]`은 `&[T]`로 자동 변환된다.
- 문자열은 UTF-8이므로 바이트 인덱스가 문자 경계가 아니면 패닉한다. 문자 단위로는 `chars()`를, 안전한 자르기에는 `get()`을 쓴다.
- 매개변수는 읽기만 하면 `&str`, `&[T]`로, 수정하면 `&mut`으로, 가져가야 할 때만 소유한 타입으로 받는다.

## 퀴즈

**문제 1.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let mut s = String::from("hi");
    let r1 = &s;
    let r2 = &s;
    println!("{r1} {r2}");
    let r3 = &mut s;
    r3.push('!');
    println!("{r3}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `hi hi`와 `hi!`입니다. `r1`과 `r2`는 첫 번째 `println!`에서 마지막으로 쓰이므로 그 뒤에 가변 참조 `r3`를 만들어도 충돌하지 않습니다(NLL).

</details>

**문제 2.** 다음 코드는 컴파일될까요?

```rust,ignore
fn main() {
    let mut v = vec![1, 2, 3];
    for x in &v {
        if *x == 2 {
            v.push(4);
        }
    }
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다** (`E0502`). `for x in &v`가 반복 내내 `v`를 공유 참조로 빌리고 있으므로, 반복 중에 `v.push(4)`로 가변 참조를 만들 수 없습니다. 바로 반복자 무효화를 막는 규칙입니다. 추가할 원소를 다른 벡터에 모았다가 반복이 끝난 뒤 `v.extend(...)`로 추가하면 됩니다.

</details>

**문제 3.** 64비트 시스템에서 `&String`, `&str`, `&[u8]`, `&[u8; 100]`의 크기는 각각 몇 바이트일까요?

<details>
<summary>정답 보기</summary>

**8, 16, 16, 8바이트**입니다. `&String`과 `&[u8; 100]`은 크기가 컴파일 시간에 알려진 값을 가리키므로 포인터 하나면 됩니다. `&str`과 `&[u8]`은 길이가 타입에 없는 슬라이스를 가리키므로 길이를 함께 담는 넓은 포인터입니다.

</details>

**문제 4.** 다음 함수 시그니처 중 가장 많은 종류의 인수를 받을 수 있는 것은 무엇일까요?

1. `fn f(s: String)`
2. `fn f(s: &String)`
3. `fn f(s: &str)`
4. `fn f(s: &mut String)`

<details>
<summary>정답 보기</summary>

**3번**입니다. `&str`은 문자열 리터럴, `&String`(자동 변환), 다른 문자열의 슬라이스를 모두 받습니다. 1번은 소유권을 가져가고, 2번은 `String`이 있어야 하며, 4번은 가변인 `String`이 있어야 합니다.

</details>

**문제 5.** `"héllo".len()`과 `"héllo".chars().count()`의 값은 각각 무엇일까요?

<details>
<summary>정답 보기</summary>

**6과 5**입니다. `é`는 UTF-8에서 2바이트를 차지하므로 바이트 수는 6, 문자 수는 5입니다. 따라서 `&"héllo"[0..2]`는 패닉하고(`é`의 중간), `&"héllo"[0..3]`은 `"hé"`입니다.

</details>

**문제 6.** 다음 코드는 컴파일될까요?

```rust,ignore
fn add_one(n: &mut i32) {
    *n += 1;
}

fn main() {
    let mut x = 0;
    let r = &mut x;
    add_one(r);
    add_one(r);
    println!("{x}");
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 출력은 `2`입니다. 가변 참조 `r`은 `Copy`가 아니지만, 함수에 넘길 때마다 자동으로 재차용되므로 두 번 넘길 수 있습니다. 마지막 `println!`에서 `x`를 읽을 때는 `r`의 사용이 이미 끝났으므로 문제가 없습니다.

</details>

**문제 7.** 다음 함수는 컴파일될까요?

```rust,ignore
fn first_two(s: &str) -> &str {
    &s[..2]
}
```

<details>
<summary>정답 보기</summary>

**컴파일됩니다.** 반환하는 참조가 매개변수 `s`에서 빌린 것이므로 매달린 참조가 아닙니다. 다만 `first_two("안녕")`처럼 첫 글자가 2바이트보다 긴 문자열을 넣으면 **실행 시간에 패닉**합니다. 컴파일된다고 해서 모든 입력에 안전한 것은 아니라는 예입니다. 첫 두 **문자**가 필요하다면 `s.char_indices()`로 경계를 찾아야 합니다.

</details>

**문제 8.** 다음 코드에서 `total`을 계산한 뒤 `names`를 다시 쓸 수 있으려면 반복문의 첫 줄을 어떻게 바꿔야 할까요?

```rust,ignore
let names = vec![String::from("ann"), String::from("bob")];
let mut total = 0;
for name in names {
    total += name.len();
}
println!("{names:?}");
```

<details>
<summary>정답 보기</summary>

`for name in &names`로 바꿉니다. 그러면 반복이 벡터를 소비하지 않고 빌리기만 하므로 반복이 끝난 뒤에도 `names`를 쓸 수 있습니다. `name`의 타입은 `&String`이 되지만, `name.len()`은 자동 역참조로 그대로 동작합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch05-references-borrowing/src/solutions.rs`에 있습니다.

### 연습 문제 1: 4장의 문제를 다시 풀기

4장 연습 문제 1의 `print_twice`를 이번에는 참조로 고치십시오. `greeting`을 두 번 넘길 수 있어야 하고, 문자열 리터럴도 넘길 수 있어야 합니다.

<details>
<summary>정답 보기</summary>

```rust
fn print_twice(s: &str) {
    println!("{s}");
    println!("{s}");
}

fn main() {
    let greeting = String::from("hi");
    print_twice(&greeting);
    print_twice(&greeting);
    print_twice("literal");
}
```

4장에서 시도한 두 방법(복제, 소유권 돌려받기)과 비교해 보십시오. 할당도 없고, 시그니처도 단순하며, 호출하는 쪽의 `&`가 "빌려줄 뿐"이라는 의도를 드러냅니다. 매개변수를 `&String`이 아니라 `&str`로 받았기 때문에 리터럴도 넘길 수 있습니다.

</details>

### 연습 문제 2: 모음 세기

문자열에서 ASCII 모음(a, e, i, o, u)을 대소문자 구분 없이 세는 함수 `count_vowels(s: &str) -> usize`를 작성하십시오. 한글이 섞여 있어도 패닉하지 않아야 합니다.

<details>
<summary>정답 보기</summary>

```rust
fn count_vowels(s: &str) -> usize {
    let mut count = 0;
    for c in s.chars() {
        if matches!(c.to_ascii_lowercase(), 'a' | 'e' | 'i' | 'o' | 'u') {
            count += 1;
        }
    }
    count
}
```

`chars()`로 문자 단위로 순회하므로 멀티바이트 문자가 있어도 안전합니다. `matches!` 매크로는 값이 패턴에 맞는지를 `bool`로 돌려주며, `|`로 여러 패턴을 나열할 수 있습니다. 8장의 `match`를 간단히 쓰는 형태입니다. `to_ascii_lowercase()`는 ASCII가 아닌 문자는 그대로 돌려줍니다.

</details>

### 연습 문제 3: 첫 글자를 대문자로

`String`을 가변으로 빌려 첫 글자를 대문자로 바꾸는 함수 `capitalize_first(s: &mut String)`을 작성하십시오. 빈 문자열은 그대로 둡니다. `"rust"`는 `"Rust"`가 되어야 하고, 독일어 `"ßtraße"`는 `"SStraße"`가 되어야 합니다(`ß`의 대문자는 두 글자 `SS`입니다).

**힌트**: `char::to_uppercase()`는 문자 하나가 아니라 문자 여러 개를 만들 수 있는 이터레이터를 돌려줍니다. `String::replace_range`를 찾아보십시오.

<details>
<summary>정답 보기</summary>

```rust
fn capitalize_first(s: &mut String) {
    if let Some(first) = s.chars().next() {
        let upper: String = first.to_uppercase().collect();
        s.replace_range(..first.len_utf8(), &upper);
    }
}
```

`s.chars().next()`는 첫 문자를 `Option<char>`로 돌려줍니다. `if let Some(first) = ...`는 값이 있을 때만 블록을 실행하는 문법으로, 8장에서 다룹니다. `first.len_utf8()`로 첫 문자가 차지하는 바이트 수를 구해, 정확히 그 범위만 대문자 문자열로 바꿉니다. 바이트 길이를 1로 가정하고 `s[..1]`을 바꾸려 했다면 한글이나 `ß`에서 패닉했을 것입니다.

`first`가 `char`(복사된 값)이므로 `s.chars()`가 만든 공유 차용은 `first`를 얻은 직후 끝납니다. 그래서 `replace_range`로 `s`를 가변으로 빌릴 수 있습니다.

</details>

### 연습 문제 4: 앞뒤 공백 자르기

앞뒤의 ASCII 공백(`' '`)을 잘라 낸 **슬라이스**를 돌려주는 함수 `trim_spaces(s: &str) -> &str`를 직접 구현하십시오. 새 문자열을 할당하면 안 됩니다. 표준 라이브러리의 `trim`은 쓰지 마십시오.

<details>
<summary>정답 보기</summary>

```rust
fn trim_spaces(s: &str) -> &str {
    let bytes = s.as_bytes();
    let mut start = 0;
    let mut end = bytes.len();
    while start < end && bytes[start] == b' ' {
        start += 1;
    }
    while end > start && bytes[end - 1] == b' ' {
        end -= 1;
    }
    &s[start..end]
}
```

반환값은 입력 문자열 안의 한 구간을 가리키므로 할당이 전혀 없습니다. 정답 파일의 테스트는 결과의 시작 주소가 입력의 2번 바이트 주소와 같은지 확인해 이것을 검증합니다.

바이트 단위로 다뤘는데도 안전한 이유는, 공백 `b' '`가 1바이트 ASCII 문자이고 UTF-8에서 다른 문자의 일부로 나타나지 않기 때문입니다. 따라서 `start`와 `end`는 항상 문자 경계에 있습니다. 표준 라이브러리의 `trim`은 유니코드 공백 전체를 처리하며 같은 원리로 슬라이스를 돌려줍니다.

</details>

### 연습 문제 5 (도전): 두 함수 다시 설계하기

(1) 텍스트에서 가장 긴 단어를 돌려주는 함수 `longest_word(text: &str) -> &str`를 작성하십시오. 길이는 문자 수로 비교하고, 같으면 먼저 나온 단어를 돌려줍니다. 빈 텍스트에는 빈 문자열을 돌려줍니다.

(2) 4장 연습 문제 4의 `take_first(inbox: Inbox) -> (Option<String>, Inbox)`를 가변 참조를 써서 더 자연스러운 시그니처로 다시 작성하십시오. 여기서는 편지함을 `Vec<String>`으로 단순화합니다.

<details>
<summary>정답 보기</summary>

```rust
fn longest_word(text: &str) -> &str {
    let mut best = "";
    for word in text.split_whitespace() {
        if word.chars().count() > best.chars().count() {
            best = word;
        }
    }
    best
}

fn take_first(messages: &mut Vec<String>) -> Option<String> {
    if messages.is_empty() {
        None
    } else {
        Some(messages.remove(0))
    }
}
```

`longest_word`의 `best`는 처음에 리터럴 `""`(`&'static str`)를 가리키다가 나중에 `text`의 일부를 가리킵니다. 두 경우 모두 반환해도 안전합니다. `'static` 데이터는 언제나 유효하고, `text`의 일부는 호출한 쪽이 `text`를 유지하는 동안 유효하기 때문입니다. 13장에서 컴파일러가 이것을 어떻게 판단하는지 배웁니다.

`take_first`는 이제 편지함을 빌려 그 안에서 원소 하나의 **소유권을 꺼내** 돌려줍니다. 편지함 자체의 소유권은 호출한 쪽에 그대로 남습니다. 4장에서 예고한 대로, 이것은 `Vec::pop`과 같은 형태의 시그니처입니다. "컨테이너는 빌리고, 꺼낸 원소는 소유한다"는 형태는 표준 라이브러리 전체에서 반복되는 패턴입니다(`Option::take`, `Vec::remove`, `HashMap::remove`).

</details>

## 더 읽을거리

- 『The Rust Programming Language』 4.2절 "References and Borrowing", 4.3절 "The Slice Type"
- `str`과 `slice`의 표준 라이브러리 문서: 슬라이스 메서드 목록을 한 번 훑어보면 직접 반복문을 쓰는 일이 크게 줄어듭니다.
- Rust 블로그의 "Non-lexical lifetimes" 소개 글(2018): NLL 이전과 이후의 차이를 예제로 설명합니다.

다음 장에서는 1부에서 배운 내용을 모두 동원해 첫 번째 프로젝트인 할 일 관리 프로그램을 만듭니다. 소유권과 차용이 실제 프로그램의 설계에서 어떻게 쓰이는지 보게 됩니다.
