---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch16-iterators/","dg-note-properties":{}}
---


# 16장 이터레이터

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - `Iterator` 트레이트의 구조를 설명하고, `for` 반복문이 이터레이터로 어떻게 펼쳐지는지 말할 수 있다.
> - 이터레이터가 게으르다(lazy)는 것이 무엇을 뜻하는지 설명할 수 있다.
> - `iter`, `iter_mut`, `into_iter`를 상황에 맞게 고를 수 있다.
> - 자주 쓰는 어댑터(`map`, `filter`, `zip`, `flat_map` 등)와 소비자(`collect`, `sum`, `fold`, `find` 등)를 조합해 반복문을 표현식으로 바꿀 수 있다.
> - `Iterator`를 직접 구현하고, 컬렉션 타입에 `IntoIterator`를 구현할 수 있다.
> - 이터레이터가 손으로 쓴 반복문만큼 빠른 이유를 설명할 수 있다.
> - 확장 트레이트로 새 어댑터를 만들 수 있다.

3장에서 `for` 반복문을 배울 때 "`.iter()`, `.enumerate()`, `.collect()`는 16장에서 배울 이터레이터의 메서드"라고 미뤄 두었습니다. 그 뒤로 거의 모든 장에서 이터레이터를 썼습니다. 이 장에서 마침내 그 정체를 밝힙니다.

**이터레이터(iterator)** 는 값의 순서열을 하나씩 내놓는 객체입니다. 개념은 Python의 이터레이터나 Java의 `Iterator`와 같지만, Rust의 이터레이터는 15장의 클로저와 결합해 **반복 로직을 데이터 변환의 사슬로 표현**하게 해 줍니다. 그리고 11장의 단형화 덕분에 그 사슬은 손으로 쓴 반복문과 같은 기계어로 컴파일됩니다. 표현력과 성능을 맞바꾸지 않는다는 Rust의 철학이 가장 잘 드러나는 곳입니다.

## 16.1 Iterator 트레이트

이터레이터의 핵심은 표준 라이브러리의 트레이트 하나입니다.

```rust,ignore
pub trait Iterator {
    type Item;
    fn next(&mut self) -> Option<Self::Item>;

    // ... more than 70 provided methods: map, filter, sum, collect, ...
}
```

`type Item`은 12장에서 배운 **연관 타입**으로, 이터레이터가 내놓는 값의 타입입니다. 필수 메서드는 `next` 하나뿐입니다. `next`는 다음 값을 `Some`으로 돌려주고, 더 이상 값이 없으면 `None`을 돌려줍니다. `&mut self`를 받는다는 점에 주목하십시오. 이터레이터는 자신이 어디까지 진행했는지를 **상태**로 가지고 있고, `next`를 부를 때마다 그 상태를 바꿉니다.

**예제 16-1** Iterator 트레이트와 for 반복문의 정체 (`code/ch16-iterators/examples/ex01_iterator_trait.rs`)

```rust
//! 예제 16-1: Iterator 트레이트와 for 반복문의 정체.
//! 실행: cargo run -p ch16-iterators --example ex01_iterator_trait

fn main() {
    let v = vec![10, 20, 30];

    // Calling next() by hand
    let mut it = v.iter(); // must be `mut`: next() advances the iterator
    println!("{:?} {:?} {:?} {:?}", it.next(), it.next(), it.next(), it.next());

    // What a `for` loop does behind the scenes
    let mut iter = IntoIterator::into_iter(&v);
    while let Some(x) = iter.next() {
        print!("{x} ");
    }
    println!();

    // Iterators are lazy: nothing runs until something consumes them.
    let lazy = v.iter().map(|x| {
        println!("  mapping {x}");
        x * 2
    });
    println!("map created, nothing printed yet");
    let doubled: Vec<i32> = lazy.collect();
    println!("doubled = {doubled:?}");

    // Ranges, strings and many other things are iterators too.
    let squares: Vec<u32> = (1..=5).map(|n| n * n).collect();
    let letters: String = "hello".chars().rev().collect();
    println!("{squares:?} {letters}");
}
```

```text
Some(10) Some(20) Some(30) None
10 20 30 
map created, nothing printed yet
  mapping 10
  mapping 20
  mapping 30
doubled = [20, 40, 60]
[1, 4, 9, 16, 25] olleh
```

### for 반복문의 정체

`for x in collection { ... }`은 컴파일러가 다음과 같이 펼치는 문법입니다.

```rust,ignore
let mut iter = IntoIterator::into_iter(collection);
while let Some(x) = iter.next() {
    // ...
}
```

`IntoIterator`는 "이터레이터로 바꿀 수 있는 것"을 뜻하는 트레이트입니다. `Vec`, 배열, 범위, `HashMap`, 그리고 이터레이터 자신이 모두 이 트레이트를 구현합니다. 5장에서 본 `for x in &v`, `for x in &mut v`, `for x in v`의 차이는 `&Vec<T>`, `&mut Vec<T>`, `Vec<T>` 각각의 `IntoIterator` 구현이 다르기 때문이었습니다. 8장의 `while let`이 여기서 다시 등장합니다.

### 이터레이터는 게으르다

`v.iter().map(...)`을 만드는 시점에는 아무 일도 일어나지 않았습니다. `map`은 클로저를 **저장해 두는 새 이터레이터**를 만들 뿐이고, 클로저는 누군가 `next`를 불러 값을 요청할 때 비로소 실행됩니다. 예제에서 `collect`가 값을 요청하자 그때서야 `mapping`이 출력되었습니다. 28장에서 본 퓨처의 게으름과 같은 성질입니다.

게으름 덕분에 다음이 가능합니다.

- **필요한 만큼만 계산합니다.** `(1..).map(f).find(p)`는 무한 범위에서도 조건을 만족하는 첫 값을 찾는 즉시 멈춥니다.
- **중간 컬렉션을 만들지 않습니다.** `filter(...).map(...).sum()`은 걸러진 벡터나 변환된 벡터를 따로 만들지 않고, 원소 하나하나가 사슬 전체를 통과합니다.

반대로 게으름은 흔한 실수의 원인이기도 합니다. 어댑터만 만들고 소비하지 않으면 아무 일도 일어나지 않으며, 컴파일러가 경고합니다(16.7절 실수 1).

## 16.2 iter, iter_mut, into_iter

컬렉션에서 이터레이터를 얻는 방법은 세 가지이며, 5장의 소유권 표와 정확히 대응합니다.

**예제 16-2** iter, iter_mut, into_iter (`code/ch16-iterators/examples/ex02_iter_kinds.rs`)

```rust
//! 예제 16-2: iter, iter_mut, into_iter.
//! 실행: cargo run -p ch16-iterators --example ex02_iter_kinds

use std::collections::HashMap;

fn main() {
    let mut names = vec![String::from("ann"), String::from("bob")];

    // iter(): yields &T, the collection stays usable
    let lengths: Vec<usize> = names.iter().map(|s| s.len()).collect();
    println!("lengths = {lengths:?}");

    // iter_mut(): yields &mut T, modify in place
    for s in names.iter_mut() {
        s.make_ascii_uppercase();
    }
    println!("upper = {names:?}");

    // into_iter(): yields T, consumes the collection
    let owned: Vec<String> = names.into_iter().map(|s| s + "!").collect();
    println!("owned = {owned:?}");
    // println!("{names:?}"); // error[E0382]: `names` was moved by into_iter

    // Arrays iterate by value since the 2021 edition.
    let arr = [1, 2, 3];
    let total: i32 = arr.into_iter().sum(); // yields i32, not &i32
    println!("array sum = {total}");

    // A HashMap yields (key, value) pairs; order is unspecified, so sort first.
    let stock: HashMap<&str, u32> = [("apple", 3), ("pear", 0), ("fig", 7)].into_iter().collect();
    let mut available: Vec<&str> = stock.iter().filter(|&(_, &n)| n > 0).map(|(&k, _)| k).collect();
    available.sort_unstable();
    println!("available = {available:?}");

    // drain(..) removes elements but keeps the Vec (and its capacity).
    let mut queue = vec![1, 2, 3, 4, 5];
    let first_two: Vec<i32> = queue.drain(..2).collect();
    println!("drained {first_two:?}, left {queue:?}");
}
```

```text
lengths = [3, 3]
upper = ["ANN", "BOB"]
owned = ["ANN!", "BOB!"]
array sum = 6
available = ["apple", "fig"]
drained [1, 2], left [3, 4, 5]
```

| 메서드 | `Item` 타입 | 컬렉션은 | `for` 문법 |
|---|---|---|---|
| `iter()` | `&T` | 그대로 남음 | `for x in &v` |
| `iter_mut()` | `&mut T` | 내용이 바뀔 수 있음 | `for x in &mut v` |
| `into_iter()` | `T` | 소비됨 | `for x in v` |

몇 가지 세부 사항을 짚어 둡니다.

**배열의 `into_iter`.** 2021 에디션부터 배열의 `into_iter()`는 원소를 **값으로** 내놓습니다. 그래서 `arr.into_iter().sum()`의 원소는 `&i32`가 아니라 `i32`입니다. 2018 에디션까지는 배열의 `into_iter()`가 참조를 내놓았는데, 이 불일치를 고친 것이 2021 에디션의 변경 사항 중 하나입니다(1장).

**`HashMap`의 순회.** `(키, 값)` 쌍을 내놓으며, 10장에서 말했듯이 순서는 정해져 있지 않습니다. 예제처럼 결과를 정렬해서 쓰십시오. 키만, 값만 필요하다면 `keys()`, `values()`, `values_mut()`, `into_keys()`, `into_values()`가 있습니다.

**`drain`.** 10장에서 본 `drain(범위)`는 원소를 컬렉션에서 꺼내 소유권을 넘겨주는 이터레이터입니다. `into_iter`와 달리 컬렉션 자체(와 용량)는 남습니다.

**클로저 매개변수의 패턴.** `filter(|&(_, &n)| n > 0)`처럼 클로저 매개변수에 8장의 참조 패턴을 쓰는 일이 많습니다. `filter`는 `&Item`을 넘겨주므로, `iter()`(Item이 `&T`) 위의 `filter` 클로저는 `&&T`를 받습니다. 그래서 `|&&n| n > 0`이나 `|x| **x > 0`처럼 참조를 두 겹 벗기는 코드가 자주 보입니다. 처음에는 낯설지만, 타입을 따라가면 이유가 분명합니다. 막힐 때는 rust-analyzer의 인레이 힌트로 클로저 매개변수의 타입을 확인하십시오.

## 16.3 어댑터와 소비자

`Iterator`의 70여 개 기본 메서드는 크게 두 종류로 나뉩니다.

- **어댑터(adapter)**: 이터레이터를 받아 **다른 이터레이터**를 돌려줍니다. 게으르며, 소비자가 호출할 때까지 아무 일도 하지 않습니다. `map`, `filter`, `zip`, `take` 등.
- **소비자(consumer)**: 이터레이터를 끝까지(또는 필요한 만큼) 돌려 **최종 값**을 만듭니다. `collect`, `sum`, `count`, `fold`, `find` 등.

이터레이터 사슬은 "원천 → 어댑터 → 어댑터 → ... → 소비자"의 모양을 가집니다.

**예제 16-3** 어댑터와 소비자 (`code/ch16-iterators/examples/ex03_adapters.rs`)

```rust
//! 예제 16-3: 어댑터와 소비자.
//! 실행: cargo run -p ch16-iterators --example ex03_adapters

use std::collections::{BTreeMap, HashSet};

fn main() {
    let nums = [3, 8, 1, 9, 4, 7, 2];

    // --- Adapters: turn an iterator into another iterator (lazy) ---
    let evens_doubled: Vec<i32> = nums.iter().filter(|&&n| n % 2 == 0).map(|n| n * 2).collect();
    println!("filter+map:   {evens_doubled:?}");

    let indexed: Vec<(usize, &i32)> = nums.iter().enumerate().skip(2).take(3).collect();
    println!("enumerate:    {indexed:?}");

    let names = ["ann", "bob", "cy"];
    let ages = [31, 25, 40];
    let pairs: Vec<String> = names.iter().zip(ages.iter()).map(|(n, a)| format!("{n}:{a}")).collect();
    println!("zip:          {pairs:?}");

    let joined: Vec<i32> = nums.iter().take(2).chain(nums.iter().rev().take(2)).copied().collect();
    println!("chain:        {joined:?}");

    let prefix: Vec<&i32> = nums.iter().take_while(|&&n| n < 9).collect();
    let after: Vec<&i32> = nums.iter().skip_while(|&&n| n < 9).collect();
    println!("take_while:   {prefix:?}  skip_while: {after:?}");

    let words = ["hello world", "rust is fun"];
    let all_words: Vec<&str> = words.iter().flat_map(|s| s.split_whitespace()).collect();
    println!("flat_map:     {all_words:?}");

    let nested = vec![vec![1, 2], vec![], vec![3]];
    let flat: Vec<i32> = nested.into_iter().flatten().collect();
    let somes: Vec<i32> = [Some(1), None, Some(3)].into_iter().flatten().collect();
    println!("flatten:      {flat:?} {somes:?}");

    let parsed: Vec<i32> = ["1", "x", "3"].iter().filter_map(|s| s.parse().ok()).collect();
    println!("filter_map:   {parsed:?}");

    let running: Vec<i32> = nums.iter().scan(0, |acc, &n| { *acc += n; Some(*acc) }).collect();
    println!("scan:         {running:?}");

    // --- Consumers: drive the iterator and produce a value ---
    println!("sum = {}, product = {}", nums.iter().sum::<i32>(), nums.iter().product::<i32>());
    println!("count = {}, max = {:?}, min = {:?}", nums.len(), nums.iter().max(), nums.iter().min());
    println!("any > 8: {}, all > 0: {}", nums.iter().any(|&n| n > 8), nums.iter().all(|&n| n > 0));
    println!("find > 5: {:?}, position of 9: {:?}", nums.iter().find(|&&n| n > 5), nums.iter().position(|&n| n == 9));
    let (lo, hi) = nums.iter().fold((i32::MAX, i32::MIN), |(lo, hi), &n| (lo.min(n), hi.max(n)));
    println!("fold:         min = {lo}, max = {hi}");
    let longest = names.iter().max_by_key(|n| n.len());
    println!("max_by_key:   {longest:?}");
    let (small, big): (Vec<i32>, Vec<i32>) = nums.iter().partition(|&&n| n < 5);
    println!("partition:    {small:?} {big:?}");

    // collect() builds whatever type you ask for.
    let unique: HashSet<char> = "mississippi".chars().collect();
    let by_len: BTreeMap<usize, &str> = names.iter().map(|n| (n.len(), *n)).collect();
    let all_ok: Result<Vec<i32>, _> = ["1", "2"].iter().map(|s| s.parse::<i32>()).collect();
    let sentence: String = all_words.join(" ");
    println!("collect: {} unique, {by_len:?}, {all_ok:?}, {sentence:?}", unique.len());
}
```

```text
filter+map:   [16, 8, 4]
enumerate:    [(2, 1), (3, 9), (4, 4)]
zip:          ["ann:31", "bob:25", "cy:40"]
chain:        [3, 8, 2, 7]
take_while:   [3, 8, 1]  skip_while: [9, 4, 7, 2]
flat_map:     ["hello", "world", "rust", "is", "fun"]
flatten:      [1, 2, 3] [1, 3]
filter_map:   [1, 3]
scan:         [3, 11, 12, 21, 25, 32, 34]
sum = 34, product = 12096
count = 7, max = Some(9), min = Some(1)
any > 8: true, all > 0: true
find > 5: Some(8), position of 9: Some(3)
fold:         min = 1, max = 9
max_by_key:   Some("bob")
partition:    [3, 1, 4, 2] [8, 9, 7]
collect: 4 unique, {2: "cy", 3: "bob"}, Ok([1, 2]), "hello world rust is fun"
```

### 자주 쓰는 어댑터

| 어댑터 | 하는 일 |
|---|---|
| `map(f)` | 각 원소를 변환 |
| `filter(p)` | 조건을 만족하는 원소만 |
| `filter_map(f)` | 변환하면서 `None`은 버림(`map` + `filter` + 꺼내기) |
| `enumerate()` | `(인덱스, 원소)` 쌍 |
| `zip(other)` | 두 이터레이터를 짝지음. 짧은 쪽에서 끝남 |
| `chain(other)` | 이어 붙임 |
| `take(n)`, `skip(n)` | 앞의 n개만 / 앞의 n개를 건너뜀 |
| `take_while(p)`, `skip_while(p)` | 조건이 처음 거짓이 될 때까지 / 그때부터 |
| `flat_map(f)`, `flatten()` | 원소마다 나온 이터레이터를 펼침 |
| `rev()` | 뒤에서부터(양방향 이터레이터만) |
| `step_by(n)` | n개마다 하나 |
| `scan(초기값, f)` | 상태를 누적하며 중간 결과를 내놓음 |
| `peekable()` | 소비하지 않고 다음 원소를 미리 볼 수 있게 함 |
| `copied()`, `cloned()` | `&T`를 `T`로(복사 / 복제) |
| `inspect(f)` | 원소를 바꾸지 않고 들여다봄(디버깅용) |

### 자주 쓰는 소비자

| 소비자 | 결과 |
|---|---|
| `collect()` | 컬렉션(`Vec`, `String`, `HashMap`, `HashSet`, `Result<Vec<_>, _>` 등) |
| `sum()`, `product()` | 합, 곱 |
| `count()` | 개수 |
| `min()`, `max()`, `min_by_key(f)`, `max_by_key(f)` | 최솟값, 최댓값 (`Option`) |
| `fold(초기값, f)` | 누적 계산의 일반형 |
| `any(p)`, `all(p)` | 조건을 만족하는 것이 있는가 / 모두 만족하는가 |
| `find(p)`, `position(p)` | 처음으로 조건을 만족하는 원소 / 그 위치 |
| `partition(p)` | 조건으로 두 컬렉션으로 나눔 |
| `for_each(f)` | 각 원소에 부수 효과 실행 |
| `last()`, `nth(n)` | 마지막 / n번째 원소 |

몇 가지를 자세히 봅시다.

**`collect`는 결과 타입을 보고 동작합니다.** `collect`가 무엇을 만들지는 `FromIterator` 트레이트로 정해지며, 결과 타입을 타입 표기나 터보피시(`collect::<Vec<_>>()`)로 알려 줘야 합니다(16.7절 실수 2). 같은 `collect`가 예제에서 `HashSet<char>`, `BTreeMap`, `String`, `Result<Vec<i32>, _>`를 만들었습니다. 특히 `Result`로 모으면 첫 오류에서 멈추는 동작은 9장에서 본 대로입니다. `Vec<_>`의 `_`는 원소 타입을 추론하라는 뜻입니다.

**`fold`는 모든 소비자의 일반형입니다.** `sum`, `count`, `max`, `collect`는 모두 `fold`로 쓸 수 있습니다. 예제에서는 최솟값과 최댓값을 한 번의 순회로 함께 구했습니다(11장 연습 문제 1의 `min_max`를 한 줄로 쓴 셈입니다). 다만 전용 소비자가 있으면 그것이 의도를 더 잘 드러내므로, `fold`는 맞는 소비자가 없을 때 씁니다.

**`max_by_key`는 같은 값이 여럿이면 마지막 것을 돌려줍니다.** `"ann"`과 `"bob"`의 길이가 같아 마지막인 `"bob"`이 나왔습니다. `min_by_key`는 반대로 첫 번째 것을 돌려줍니다. 문서에 명시된 동작이므로, 동점의 처리가 중요하다면 문서를 확인하십시오.

**짧은 회로(short-circuit).** `any`, `all`, `find`, `position`, `take_while`은 답이 정해지는 순간 멈춥니다. 나머지 원소는 생성조차 되지 않습니다. 게으름 덕분입니다.

## 16.4 직접 이터레이터 구현하기

`next` 하나만 구현하면 위의 모든 어댑터와 소비자를 공짜로 얻습니다. 12장에서 말한 "작은 필수 메서드, 많은 기본 메서드" 설계의 극단적인 예입니다.

**예제 16-4** 직접 이터레이터 구현하기 (`code/ch16-iterators/examples/ex04_custom.rs`)

```rust
//! 예제 16-4: 직접 이터레이터 구현하기.
//! 실행: cargo run -p ch16-iterators --example ex04_custom

use std::iter;

/// An infinite Fibonacci sequence.
struct Fibonacci {
    a: u64,
    b: u64,
}

impl Iterator for Fibonacci {
    type Item = u64;
    fn next(&mut self) -> Option<u64> {
        let current = self.a;
        (self.a, self.b) = (self.b, self.a.checked_add(self.b)?);
        Some(current)
    }
}

fn fibonacci() -> Fibonacci {
    Fibonacci { a: 0, b: 1 }
}

/// A collection type that can be iterated with `for row in &grid`.
struct Grid {
    width: usize,
    cells: Vec<char>,
}

impl Grid {
    fn rows(&self) -> std::slice::Chunks<'_, char> {
        self.cells.chunks(self.width)
    }
}

impl<'a> IntoIterator for &'a Grid {
    type Item = &'a [char];
    type IntoIter = std::slice::Chunks<'a, char>;
    fn into_iter(self) -> Self::IntoIter {
        self.rows()
    }
}

fn main() {
    // All 70+ Iterator methods come for free once `next` exists.
    let first: Vec<u64> = fibonacci().take(10).collect();
    let even_sum: u64 = fibonacci().take_while(|&n| n < 4_000_000).filter(|n| n % 2 == 0).sum();
    println!("{first:?}");
    println!("sum of even terms below 4 million = {even_sum}");
    // The iterator ends when checked_add overflows, so even an "infinite" sequence can be counted.
    println!("terms yielded = {}", fibonacci().count());

    let grid = Grid { width: 3, cells: "abcdefghi".chars().collect() };
    for row in &grid {
        println!("{}", row.iter().collect::<String>());
    }

    // Iterators without writing a struct
    let mut n = 1;
    let powers: Vec<u32> = iter::from_fn(|| {
        n *= 2;
        (n <= 64).then_some(n)
    })
    .collect();
    let halves: Vec<u32> = iter::successors(Some(100u32), |&x| (x > 1).then_some(x / 2)).collect();
    let pattern: String = iter::repeat("ab").take(3).chain(iter::once("!")).collect();
    println!("{powers:?} {halves:?} {pattern}");
}
```

```text
[0, 1, 1, 2, 3, 5, 8, 13, 21, 34]
sum of even terms below 4 million = 4613732
terms yielded = 92
abc
def
ghi
[2, 4, 8, 16, 32, 64] [100, 50, 25, 12, 6, 3, 1] ababab!
```

**`Fibonacci`** 는 15장 연습 문제 2의 피보나치 생성기 클로저를 구조체로 바꾼 것입니다. 상태(`a`, `b`)가 필드가 되고, 클로저 본문이 `next`가 되었습니다. 15장에서 말했듯이 상태를 가진 클로저와 이터레이터는 같은 개념의 두 표현입니다.

이 이터레이터는 원칙적으로 무한하지만, `checked_add`에 `?`를 붙여 `u64`가 넘치기 직전에 `None`을 돌려주도록 했습니다. 그래서 `count()`로 끝까지 셀 수 있습니다. 92라는 숫자는 F(0)부터 F(91)까지입니다. `next`가 현재 값을 돌려주기 전에 두 단계 앞의 값을 계산하므로, 3장 연습 문제 1에서 본 것과 같은 "한 칸 앞서 계산하는" 경계 효과가 있습니다. 이터레이터를 설계할 때 언제 `None`을 돌려줄지는 신중하게 정해야 합니다.

`take_while(...).filter(...).sum()`은 프로젝트 오일러 2번 문제의 풀이입니다. 반복문으로 쓰면 종료 조건, 조건 검사, 누적 변수가 한 덩어리로 섞이지만, 이터레이터 사슬은 "400만 미만의 항 중에서 → 짝수만 → 더한다"를 읽는 순서대로 표현합니다.

### 컬렉션에 IntoIterator 구현하기

`Grid`는 직접 만든 컬렉션 타입입니다. `impl<'a> IntoIterator for &'a Grid`를 구현하면 `for row in &grid`로 순회할 수 있습니다. 표준 컬렉션과 똑같은 사용법입니다. 연관 타입 `IntoIter`에는 실제 이터레이터 타입(여기서는 슬라이스의 `Chunks`)을 적습니다. 13장의 라이프타임이 여기에 쓰였습니다. 행 슬라이스 `&'a [char]`는 격자를 빌린 것이므로 격자의 차용 라이프타임 `'a`에 묶입니다.

표준 라이브러리의 관례는 세 가지 구현을 모두 제공하는 것입니다. `&Collection`은 `iter()`와, `&mut Collection`은 `iter_mut()`와, `Collection`은 소비하는 이터레이터와 같은 동작을 합니다.

### 구조체 없이 이터레이터 만들기

간단한 이터레이터는 `std::iter`의 함수로 만들 수 있습니다.

| 함수 | 만드는 이터레이터 |
|---|---|
| `iter::from_fn(f)` | 클로저가 `Some`을 돌려주는 동안 그 값들 |
| `iter::successors(first, f)` | 이전 값으로 다음 값을 계산하는 수열 |
| `iter::repeat(x)`, `iter::repeat_n(x, n)`(1.82) | 같은 값의 반복 |
| `iter::once(x)`, `iter::empty()` | 값 하나 / 빈 이터레이터 |

`(n <= 64).then_some(n)`은 조건이 참이면 `Some(n)`, 거짓이면 `None`을 돌려주는 `bool`의 메서드로, 이터레이터의 종료 조건을 짧게 쓸 때 유용합니다.

## 16.5 제로 비용 추상화의 실제

이터레이터 사슬은 클로저 몇 개와 어댑터 구조체 몇 개로 이루어집니다. 이것이 손으로 쓴 반복문보다 느리지 않을까요?

**예제 16-5** 제로 비용 추상화 (`code/ch16-iterators/examples/ex05_zero_cost.rs`)

```rust
//! 예제 16-5: 제로 비용 추상화 - 반복문과 이터레이터는 같은 일을 같은 비용으로 한다.
//! 실행: cargo run --release -p ch16-iterators --example ex05_zero_cost

/// Sum of squares of the even numbers, written as a loop.
fn loop_version(data: &[u64]) -> u64 {
    let mut total = 0;
    let mut i = 0;
    while i < data.len() {
        let x = data[i]; // bounds-checked index
        if x % 2 == 0 {
            total += x * x;
        }
        i += 1;
    }
    total
}

/// The same computation as an iterator chain.
fn iterator_version(data: &[u64]) -> u64 {
    data.iter().filter(|&&x| x % 2 == 0).map(|&x| x * x).sum()
}

fn main() {
    let data: Vec<u64> = (0..1_000_000).collect();
    let a = loop_version(&data);
    let b = iterator_version(&data);
    println!("loop = {a}, iterator = {b}, equal = {}", a == b);
    // To compare the generated code:
    //   cargo rustc --release -p ch16-iterators --example ex05_zero_cost -- --emit asm
    // Both functions compile to a tight loop; the iterator version has no bounds checks.
}
```

```text
loop = 166666166667000000, iterator = 166666166667000000, equal = true
```

릴리스 빌드에서 두 함수는 거의 같은 기계어로 컴파일됩니다. 이유는 앞의 장들에서 이미 배웠습니다.

1. **어댑터는 제네릭 구조체입니다.** `filter(...)`는 `Filter<Iter<u64>, {클로저}>` 타입의 값을, `map(...)`은 그것을 감싼 `Map<Filter<...>, {클로저}>`를 만듭니다. 모든 타입이 컴파일 시간에 정해집니다(11장).
2. **클로저는 캡처를 필드로 가진 구조체이고, 호출은 정적 디스패치입니다**(15장). 동적 디스패치나 힙 할당이 없습니다.
3. **그래서 컴파일러는 사슬 전체를 인라인합니다.** `sum`이 `Map::next`를 부르고, 그것이 `Filter::next`를, 그것이 `Iter::next`를 부르는 호출들이 모두 하나의 반복문으로 합쳐집니다.

오히려 이터레이터 쪽이 **더 빠를 때도** 있습니다. `loop_version`의 `data[i]`는 5장에서 배운 대로 범위를 검사합니다. 컴파일러가 이 검사를 최적화로 없애는 경우도 많지만 항상 그렇지는 않습니다. 반면 슬라이스 이터레이터는 시작 포인터와 끝 포인터로 구현되어 있어 애초에 범위를 벗어날 수 없으므로 검사가 필요 없습니다. 3장에서 "`for`가 인덱스 반복보다 빠를 수 있다"고 한 이유입니다.

예제의 주석처럼 `cargo rustc --release ... -- --emit asm`으로 생성된 어셈블리를 직접 볼 수 있습니다. Compiler Explorer(godbolt.org) 같은 도구를 쓰면 더 편합니다. 성능을 측정하는 방법은 25장에서 다룹니다.

> **참고**: 제로 비용이란 "추상화를 쓰지 않고 손으로 짠 코드보다 느리지 않다"는 뜻입니다. 이터레이터가 마법처럼 알고리즘을 빠르게 만들어 주지는 않습니다. `collect`로 중간 벡터를 만들었다가 다시 순회하는 사슬은, 같은 일을 하는 반복문 두 개와 같은 비용을 치릅니다.

## 16.6 실전 패턴

**예제 16-6** 실전 패턴 (`code/ch16-iterators/examples/ex06_patterns.rs`)

```rust
//! 예제 16-6: 실전 패턴.
//! 실행: cargo run -p ch16-iterators --example ex06_patterns

use std::collections::HashMap;

#[derive(Debug)]
struct Sale {
    region: &'static str,
    amount: u32,
}

/// Returns an iterator that borrows from `text`: the lifetime is captured (chapter 13).
fn long_words(text: &str, min: usize) -> impl Iterator<Item = &str> {
    text.split_whitespace().filter(move |w| w.len() >= min)
}

fn main() {
    let sales = vec![
        Sale { region: "east", amount: 120 },
        Sale { region: "west", amount: 80 },
        Sale { region: "east", amount: 30 },
        Sale { region: "north", amount: 200 },
        Sale { region: "west", amount: 50 },
    ];

    // Group and aggregate with fold into a map.
    let totals: HashMap<&str, u32> = sales.iter().fold(HashMap::new(), |mut m, s| {
        *m.entry(s.region).or_default() += s.amount;
        m
    });
    let mut ranking: Vec<(&str, u32)> = totals.into_iter().collect();
    ranking.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
    println!("ranking = {ranking:?}");

    // Top-N by a key, then format
    let mut by_amount: Vec<&Sale> = sales.iter().collect();
    by_amount.sort_by_key(|s| std::cmp::Reverse(s.amount));
    let top2: Vec<String> = by_amount.iter().take(2).map(|s| format!("{}={}", s.region, s.amount)).collect();
    println!("top 2 = {}", top2.join(", "));

    // Parsing many lines: stop at the first error, keeping its line number.
    let input = "10\n20\nthirty\n40";
    let parsed: Result<Vec<u32>, String> = input
        .lines()
        .enumerate()
        .map(|(i, l)| l.parse::<u32>().map_err(|e| format!("line {}: {e}", i + 1)))
        .collect();
    println!("parsed = {parsed:?}");

    // Neighbours with windows, differences with zip
    let temps = [15, 17, 16, 20, 25];
    let rises = temps.windows(2).filter(|w| w[1] > w[0]).count();
    let deltas: Vec<i32> = temps.iter().zip(temps.iter().skip(1)).map(|(a, b)| b - a).collect();
    println!("rises = {rises}, deltas = {deltas:?}");

    // Peekable: look ahead without consuming (run-length encoding)
    let text = "aaabccdddd";
    let mut chars = text.chars().peekable();
    let mut rle = String::new();
    while let Some(c) = chars.next() {
        let mut run = 1;
        while chars.next_if_eq(&c).is_some() {
            run += 1;
        }
        rle.push_str(&format!("{c}{run}"));
    }
    println!("rle = {rle}");

    let words: Vec<&str> = long_words("an iterator is a lazy sequence", 5).collect();
    println!("long words = {words:?}");
}
```

```text
ranking = [("north", 200), ("east", 150), ("west", 130)]
top 2 = north=200, east=120
parsed = Err("line 3: invalid digit found in string")
rises = 3, deltas = [2, -1, 4, 5]
rle = a3b1c2d4
long words = ["iterator", "sequence"]
```

예제에 담긴 패턴들을 정리합니다.

- **그룹별 집계.** `fold`로 `HashMap`을 만들어 가며 지역별 합계를 냅니다. 10장의 엔트리 API가 `fold` 안에서 그대로 쓰였습니다. 반복문으로 쓰는 것과 비교해 어느 쪽이 읽기 좋은지는 취향과 상황에 따라 다릅니다. 16.8절에서 다시 다룹니다.
- **상위 N개.** 참조의 벡터로 모은 뒤 `sort_by_key(|s| Reverse(s.amount))`로 내림차순 정렬하고 `take(2)`를 합니다. 원본 데이터를 복사하지 않고 참조만 정렬합니다.
- **줄 번호와 함께 파싱.** `enumerate`로 줄 번호를 붙이고, `map_err`로 오류에 맥락을 더한 뒤, `Result`로 `collect`합니다. 9장 연습 문제 2를 한 표현식으로 쓴 것입니다.
- **이웃한 원소 비교.** 슬라이스라면 `windows(2)`가 가장 간단하고, 일반 이터레이터라면 `zip(iter.skip(1))`을 씁니다. 연습 문제 4에서는 이것을 재사용할 수 있는 어댑터로 만듭니다.
- **앞을 미리 보기.** `peekable`과 `next_if_eq`로 같은 문자가 이어지는 동안 소비하며 런 길이 인코딩(run-length encoding)을 만듭니다. 토크나이저나 파서를 손으로 쓸 때 자주 쓰는 도구입니다(13장 연습 문제 4).
- **이터레이터 돌려주기.** `long_words`는 `impl Iterator<Item = &str>`를 돌려줍니다. 결과가 `text`를 빌리므로, 13장에서 말한 2024 에디션의 캡처 규칙에 따라 반환된 이터레이터는 `text`의 라이프타임에 묶입니다. 클로저에 `move`를 붙인 것은 `min`을 클로저 안으로 가져가기 위해서입니다. 15장 실수 5와 같은 이유입니다.

## 16.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch16-iterators/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 어댑터만 만들고 소비하지 않음

```rust,ignore
fn main() {
    let mut log = Vec::new();
    [1, 2, 3].iter().map(|x| log.push(*x));
}
```

```text
warning: unused `Map` that must be used
 --> src/main.rs:3:5
  |
3 |     [1, 2, 3].iter().map(|x| log.push(*x));
  |     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  |
  = note: iterators are lazy and do nothing unless consumed
  = note: `#[warn(unused_must_use)]` (part of `#[warn(unused)]`) on by default
help: use `let _ = ...` to ignore the resulting value
```

`note`가 정확히 16.1절의 내용입니다. "이터레이터는 게으르며 소비되지 않으면 아무것도 하지 않는다." 이 코드에서 `log`는 비어 있습니다. 부수 효과가 목적이라면 `map` 대신 `for_each`를 쓰거나, 더 간단하게 `for` 반복문을 쓰십시오. **`map`은 변환을 위한 것이고, 부수 효과는 `for`나 `for_each`로 표현하는 것**이 관례입니다. `help`가 제안하는 `let _ =`는 이 경우 버그를 숨길 뿐이므로 따르지 마십시오.

### 실수 2: collect할 타입을 알 수 없음 (E0283)

```rust,compile_fail
fn main() {
    let doubled = [1, 2, 3].iter().map(|x| x * 2).collect();
}
```

```text
error[E0283]: type annotations needed
 --> src/main.rs:2:9
  |
2 |     let doubled = [1, 2, 3].iter().map(|x| x * 2).collect();
  |         ^^^^^^^                                   ------- type must be known at this point
  |
  = note: the type must implement `FromIterator<i32>`
note: required by a bound in `collect`
help: consider giving `doubled` an explicit type
  |
2 |     let doubled: Vec<_> = [1, 2, 3].iter().map(|x| x * 2).collect();
  |                ++++++++
```

`collect`는 무엇이든 만들 수 있으므로 무엇을 만들지 알려 줘야 합니다. 컴파일러가 제안하는 `Vec<_>`처럼 컬렉션의 종류만 정하고 원소 타입은 `_`로 추론하게 하는 것이 관용적입니다. 결과를 바로 다른 함수에 넘긴다면 그 함수의 매개변수 타입으로 추론되므로 표기가 필요 없습니다.

### 실수 3: &T의 이터레이터를 Vec<T>로 collect (E0277)

```rust,compile_fail
fn main() {
    let v = vec![1, 2, 3];
    let copy: Vec<i32> = v.iter().collect();
}
```

```text
error[E0277]: a value of type `Vec<i32>` cannot be built from an iterator over elements of type `&{integer}`
 --> src/main.rs:3:35
  |
3 |     let copy: Vec<i32> = v.iter().collect();
  |                                   ^^^^^^^ value of type `Vec<i32>` cannot be built from `std::iter::Iterator<Item=&{integer}>`
  |
help: the trait `FromIterator<&{integer}>` is not implemented for `Vec<i32>`
      but trait `FromIterator<i32>` is implemented for it
  = help: for that trait implementation, expected `i32`, found `&{integer}`
note: the method call chain might not have had the expected associated types
 --> src/main.rs:3:28
  |
2 |     let v = vec![1, 2, 3];
  |             ------------- this expression has type `Vec<{integer}>`
3 |     let copy: Vec<i32> = v.iter().collect();
  |                            ^^^^^^ `Iterator::Item` is `&{integer}` here
```

이 메시지는 메서드 사슬의 **각 단계에서 `Item`이 무엇인지** 추적해 보여 줍니다. `iter()`가 `&i32`를 내놓으므로 `Vec<i32>`가 아니라 `Vec<&i32>`가 만들어질 수 있습니다. 값이 필요하다면 `.copied()`(복사 가능한 타입)나 `.cloned()`(복제 가능한 타입)를 사이에 넣으십시오. 원본이 더 이상 필요 없다면 `into_iter()`로 소유권째 가져오는 것이 복사도 없고 가장 효율적입니다.

### 실수 4: 이터레이터에 없는 메서드 (E0599)

```rust,compile_fail
fn main() {
    let v = vec![3, 1, 2];
    let sorted = v.iter().sort();
}
```

```text
error[E0599]: no method named `sort` found for struct `std::slice::Iter<'a, T>` in the current scope
 --> src/main.rs:3:27
  |
3 |     let sorted = v.iter().sort();
  |                  -        ^^^^ method not found in `std::slice::Iter<'_, {integer}>`
  |                  |
  |                  method `sort` is available on `&[{integer}]`
```

정렬은 모든 원소를 본 뒤에야 첫 원소를 내놓을 수 있으므로 게으른 이터레이터의 연산이 될 수 없습니다. 그래서 `sort`는 슬라이스의 메서드입니다. 이터레이터를 정렬하려면 `collect`로 벡터에 모은 뒤 정렬합니다. 메시지가 "`sort`는 `&[{integer}]`에 있다"고 알려 줍니다. 같은 이유로 `reverse`(슬라이스, 제자리)와 `rev`(이터레이터, 게으름)도 다른 메서드입니다.

### 실수 5: 지역 값을 빌린 이터레이터를 반환 (E0515)

```rust,compile_fail
fn words() -> impl Iterator<Item = &'static str> {
    let text = String::from("a b c");
    text.split_whitespace()
}
```

```text
error[E0515]: cannot return value referencing local variable `text`
 --> src/lib.rs:3:5
  |
3 |     text.split_whitespace()
  |     ----^^^^^^^^^^^^^^^^^^^
  |     |
  |     returns a value referencing data owned by the current function
  |     `text` is borrowed here
  |
  = help: use `.collect()` to allocate the iterator
```

게으른 이터레이터는 원천 데이터를 빌린 채로 존재하므로, 함수 안에서 만든 데이터의 이터레이터를 돌려줄 수 없습니다. 5장 실수 7의 이터레이터 버전입니다. `help`의 제안대로 `collect`로 소유한 컬렉션을 만들어 돌려주거나(`Vec<String>`), 원천 데이터를 매개변수로 받아 그것을 빌린 이터레이터를 돌려주는 설계(`fn words(text: &str) -> impl Iterator<Item = &str>`, 예제 16-6의 `long_words`)로 바꾸십시오.

## 16.8 설계 관점: 반복문인가, 이터레이터인가

이터레이터 사슬을 배우면 모든 반복문을 사슬로 바꾸고 싶어집니다. 하지만 목표는 **읽기 쉬운 코드**이지 반복문을 없애는 것이 아닙니다.

**이터레이터가 더 나은 경우**

- **변환, 선택, 집계의 단순한 사슬.** "짝수를 골라 제곱해 더한다"는 `filter`, `map`, `sum`으로 쓰면 읽는 순서가 생각하는 순서와 같습니다. 반복문은 누적 변수와 조건과 갱신이 섞입니다.
- **짧은 회로가 의미를 가질 때.** `any`, `all`, `find`는 의도를 정확히 이름으로 드러냅니다. `let mut found = false; for ... { if ... { found = true; break; } }`보다 `iter.any(...)`가 명확합니다.
- **결과를 불변 변수로 받을 때.** 3장 설계 관점의 "값으로 초기화하라"와 같은 원칙입니다. `let total = ...sum();`의 `total`은 불변이며 한 줄로 정의됩니다.

**반복문이 더 나은 경우**

- **복잡한 제어 흐름.** 여러 조건으로 `break`, `continue`, 조기 `return`을 하거나, 반복 중에 여러 변수를 함께 갱신해야 한다면 반복문이 읽기 쉽습니다.
- **부수 효과가 주목적일 때.** 출력, 파일 쓰기, 여러 컬렉션 갱신은 `for` 반복문이 의도를 더 잘 드러냅니다(16.7절 실수 1).
- **`?`로 오류를 전파하며 반복할 때.** 클로저 안의 `?`는 클로저에서 빠져나갈 뿐 바깥 함수에서 빠져나가지 않습니다. `collect::<Result<...>>()`나 `try_for_each`로 해결할 수 있지만, 오류 처리가 복잡하다면 반복문이 단순합니다.

경험적인 기준은 다음과 같습니다. **사슬이 한 화면에 들어오고, 각 단계에 이름을 붙일 수 있다면 이터레이터를 쓰십시오.** 클로저가 여러 줄로 길어지고 상태를 바꾸기 시작하면 반복문으로 돌아갈 때입니다.

**API 설계에서의 이터레이터.** 10장에서 "API는 구체적인 컬렉션보다 슬라이스와 이터레이터로"라고 했습니다. 함수가 원소를 차례로 읽기만 한다면 `impl IntoIterator<Item = T>`를 받으십시오. 호출하는 쪽은 `Vec`, 배열, `HashSet`, 다른 이터레이터 사슬 무엇이든 넘길 수 있습니다. 결과를 차례로 내놓는 함수라면 `Vec`을 만들어 돌려주기보다 `impl Iterator`를 돌려주는 것을 고려하십시오. 호출하는 쪽이 일부만 쓰거나 다른 컬렉션으로 모을 수 있고, 불필요한 할당이 없습니다.

## 요약

- `Iterator` 트레이트는 연관 타입 `Item`과 필수 메서드 `next(&mut self) -> Option<Item>` 하나로 이루어지며, 70여 개의 기본 메서드를 제공한다.
- `for x in c`는 `IntoIterator::into_iter(c)`와 `while let Some(x) = iter.next()`로 펼쳐진다.
- 이터레이터는 게으르다. 어댑터는 소비자가 값을 요청할 때까지 아무것도 하지 않으며, 필요한 만큼만 계산하고 중간 컬렉션을 만들지 않는다.
- `iter()`는 `&T`, `iter_mut()`는 `&mut T`, `into_iter()`는 `T`를 내놓는다. 배열의 `into_iter()`는 2021 에디션부터 값을 내놓는다.
- 어댑터(`map`, `filter`, `filter_map`, `zip`, `chain`, `take`, `flat_map`, `peekable` 등)는 이터레이터를 돌려주고, 소비자(`collect`, `sum`, `count`, `fold`, `any`, `find`, `partition` 등)는 최종 값을 만든다. `collect`의 결과 타입은 명시해야 한다.
- `next`만 구현하면 모든 메서드를 얻는다. 컬렉션에는 `&Collection`에 대한 `IntoIterator`를 구현해 `for x in &c`를 지원한다. `iter::from_fn`, `successors` 등으로 구조체 없이도 이터레이터를 만들 수 있다.
- 이터레이터 사슬은 단형화와 인라인으로 손으로 쓴 반복문과 같은 코드가 되며, 범위 검사가 없어 더 빠를 수도 있다.
- 단순한 변환과 집계에는 이터레이터를, 복잡한 제어 흐름과 부수 효과에는 반복문을 쓴다.

## 퀴즈

**문제 1.** 다음 코드는 무엇을 출력할까요?

```rust,ignore
fn main() {
    let v = vec![1, 2, 3, 4, 5, 6];
    let r: Vec<i32> = v.iter().map(|x| x * 10).filter(|x| x % 20 == 0).take(2).collect();
    println!("{r:?}");
}
```

<details>
<summary>정답 보기</summary>

**`[20, 40]`** 입니다. 각 원소에 10을 곱하면 10, 20, 30, 40, 50, 60이고, 20의 배수는 20, 40, 60이며, 그중 앞의 두 개를 취합니다. 게으름 덕분에 `take(2)`가 두 개를 얻은 뒤에는 5와 6은 `map`조차 거치지 않습니다.

</details>

**문제 2.** 다음 코드에서 `"checking"`은 몇 번 출력될까요?

```rust,ignore
fn main() {
    let found = (1..=100).inspect(|_| println!("checking")).any(|n| n * n > 10);
    println!("{found}");
}
```

<details>
<summary>정답 보기</summary>

**4번**입니다. `any`는 조건을 처음 만족하는 원소(n = 4, 16 > 10)를 만나는 즉시 `true`를 돌려주고 멈추므로, 1, 2, 3, 4만 생성됩니다.

</details>

**문제 3.** 다음 중 `Vec<String>` 타입의 `names`를 순회한 뒤에도 `names`를 계속 쓸 수 **없게** 되는 것은 무엇일까요?

1. `for n in &names {}`
2. `names.iter().count()`
3. `names.into_iter().count()`
4. `names.iter_mut().for_each(|n| n.push('!'))`

<details>
<summary>정답 보기</summary>

**3번**입니다. `into_iter()`는 벡터의 소유권을 가져가 원소를 값으로 내놓으므로 벡터가 소비됩니다.

</details>

**문제 4.** `[3, 1, 2].iter().rev().collect::<Vec<_>>()`의 원소 타입과 값은 무엇일까요?

<details>
<summary>정답 보기</summary>

**`Vec<&i32>`이고 값은 `[2, 1, 3]`** 입니다. `iter()`가 참조를 내놓으므로 원소 타입은 `&i32`이고, `rev()`는 정렬이 아니라 순서를 뒤집을 뿐입니다.

</details>

**문제 5.** 다음 함수는 컴파일될까요?

```rust,ignore
fn parse_all(lines: &[&str]) -> Result<Vec<i32>, std::num::ParseIntError> {
    lines.iter().map(|l| l.parse::<i32>()?).collect()
}
```

<details>
<summary>정답 보기</summary>

**컴파일되지 않습니다.** 클로저 안의 `?`는 바깥 함수가 아니라 **클로저**에서 빠져나가려 하는데, 클로저의 반환 타입은 `i32`로 추론되어 `?`를 쓸 수 없습니다(`E0277`). `?`를 빼고 `lines.iter().map(|l| l.parse::<i32>()).collect()`라고 쓰면, `Result`의 이터레이터를 `Result<Vec<_>, _>`로 모아 첫 오류에서 멈추는 원하는 동작을 얻습니다.

</details>

**문제 6.** 예제 16-5에서 이터레이터 버전이 반복문 버전보다 빠를 수 있는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

슬라이스 이터레이터는 포인터로 구현되어 범위를 벗어날 수 없으므로 원소마다 범위 검사를 할 필요가 없지만, 인덱스를 쓰는 반복문의 `data[i]`는 컴파일러가 최적화로 없애지 못하면 매번 범위를 검사하기 때문입니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch16-iterators/src/solutions.rs`에 있습니다.

### 연습 문제 1: 반복문을 이터레이터로

다음 함수들을 `for`, `while`, `loop` 없이 이터레이터 사슬로 작성하십시오.

1. `sum_of_odd_squares(values: &[i64]) -> i64`: 홀수의 제곱의 합
2. `is_prime(n: u32) -> bool`: 3장 연습 문제 2
3. `digit_sum(n: u64) -> u64`: 3장 연습 문제 5

<details>
<summary>정답 보기</summary>

```rust
fn sum_of_odd_squares(values: &[i64]) -> i64 {
    values.iter().filter(|&&v| v % 2 != 0).map(|&v| v * v).sum()
}

fn is_prime(n: u32) -> bool {
    n >= 2 && (2..).take_while(|d| d * d <= n).all(|d| n % d != 0)
}

fn digit_sum(n: u64) -> u64 {
    std::iter::successors(Some(n), |&x| (x >= 10).then_some(x / 10)).map(|x| x % 10).sum()
}
```

`is_prime`은 무한 범위 `2..`에서 시작해 `take_while`로 √n까지 자르고, `all`로 나누어떨어지는 수가 없는지 확인합니다. `all`은 짧은 회로이므로 약수를 하나 찾으면 즉시 멈춥니다. 3장의 반복문 버전과 같은 일을 같은 비용으로 합니다.

`digit_sum`의 `successors`는 9875, 987, 98, 9를 만들어 내고, 각각의 `% 10`(5, 7, 8, 9)을 더합니다. 이 경우는 3장의 `while` 반복문이 더 읽기 쉽다고 느낄 수도 있습니다. 16.8절의 기준대로, 사슬로 쓸 수 있다고 해서 항상 사슬이 나은 것은 아닙니다.

</details>

### 연습 문제 2: 단어 빈도를 이터레이터로

10장 연습 문제 1의 `top_words`를 이터레이터 사슬과 `fold`로 다시 작성하십시오. 결과의 정렬 규칙은 같습니다(횟수 내림차순, 같으면 단어 오름차순).

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn top_words(text: &str, n: usize) -> Vec<(String, usize)> {
    let freq = text
        .split_whitespace()
        .map(|raw| raw.trim_matches(|c: char| c.is_ascii_punctuation()).to_lowercase())
        .filter(|w| !w.is_empty())
        .fold(HashMap::new(), |mut m: HashMap<String, usize>, w| {
            *m.entry(w).or_default() += 1;
            m
        });
    let mut pairs: Vec<(String, usize)> = freq.into_iter().collect();
    pairs.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    pairs.into_iter().take(n).collect()
}
```

단어를 정제하는 단계(`map`, `filter`)는 사슬로 쓰니 읽기 좋아졌습니다. 반면 `fold`로 맵을 만드는 부분은 10장의 반복문 버전과 비교해 더 낫다고 말하기 어렵습니다. 클로저가 상태(맵)를 받아 고쳐서 돌려주는 형태가 반복문의 누적 변수와 본질적으로 같기 때문입니다. 정렬은 이터레이터로 할 수 없으므로(16.7절 실수 4) 벡터에 모은 뒤 정렬합니다. 마지막의 `truncate(n)` 대신 `into_iter().take(n).collect()`를 쓴 것은 취향의 문제입니다.

</details>

### 연습 문제 3: 콜라츠 이터레이터

3장의 콜라츠 수열을 이터레이터로 만드십시오. `collatz(6)`은 6, 3, 10, 5, 16, 8, 4, 2, 1을 내놓고 끝납니다. `collatz(0)`은 빈 이터레이터입니다. 그리고 이터레이터의 메서드만으로 다음을 구하십시오.

- 27에서 시작하는 수열의 길이(3장에서 구한 단계 수 111과 어떤 관계인가?)
- 27에서 시작하는 수열의 최댓값

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct Collatz {
    next: Option<u64>,
}

pub fn collatz(start: u64) -> Collatz {
    Collatz { next: (start > 0).then_some(start) }
}

impl Iterator for Collatz {
    type Item = u64;
    fn next(&mut self) -> Option<u64> {
        let current = self.next?;
        self.next = match current {
            1 => None,
            n if n % 2 == 0 => Some(n / 2),
            n => Some(3 * n + 1),
        };
        Some(current)
    }
}
```

`collatz(27).count()`는 **112**로, 3장의 단계 수 111에 시작 숫자 하나를 더한 값입니다. 단계는 원소 사이의 간격이므로 원소 수보다 하나 적습니다. `collatz(27).max()`는 **9232**입니다.

상태를 `Option<u64>`로 표현해 "다음에 내놓을 값이 있는가"를 타입으로 나타냈습니다. 1을 내놓은 뒤 `next`를 `None`으로 바꾸므로, 그 뒤의 `next` 호출은 `self.next?`에서 계속 `None`을 돌려줍니다. 한 번 `None`을 돌려준 뒤에도 계속 `None`을 돌려주는 이터레이터를 **융합된(fused)** 이터레이터라고 하며, 표준 라이브러리는 이 성질을 보장하는 `FusedIterator` 마커 트레이트와, 어떤 이터레이터든 그렇게 만들어 주는 `fuse()` 어댑터를 제공합니다.

3장에서 단계 수를 세는 함수를 따로 만들었던 것과 달리, 이터레이터는 수열 자체를 값으로 만들어 주므로 길이, 최댓값, 짝수의 개수, 처음으로 100을 넘는 값 등 어떤 질문이든 기존 메서드로 답할 수 있습니다.

</details>

### 연습 문제 4 (도전): 확장 트레이트로 어댑터 만들기

모든 이터레이터에 이웃한 원소의 쌍을 내놓는 `.pairs()` 메서드를 추가하십시오. `[1, 2, 3, 4].into_iter().pairs()`는 `(1, 2)`, `(2, 3)`, `(3, 4)`를 내놓습니다. 원소가 하나 이하면 아무것도 내놓지 않습니다. `windows(2)`와 달리 슬라이스가 아닌 **모든 이터레이터**(예: `split`의 결과)에 쓸 수 있어야 합니다.

**힌트**: 어댑터 구조체 `Pairs<I>`와, 그것을 만드는 메서드를 가진 트레이트 `PairsExt`를 정의하고, 모든 `Iterator`에 블랭킷 구현을 하십시오(12장).

<details>
<summary>정답 보기</summary>

```rust,ignore
pub struct Pairs<I: Iterator> {
    iter: I,
    prev: Option<I::Item>,
}

impl<I> Iterator for Pairs<I>
where
    I: Iterator,
    I::Item: Clone,
{
    type Item = (I::Item, I::Item);

    fn next(&mut self) -> Option<Self::Item> {
        let prev = match self.prev.take() {
            Some(p) => p,
            None => self.iter.next()?,
        };
        let current = self.iter.next()?;
        self.prev = Some(current.clone());
        Some((prev, current))
    }
}

pub trait PairsExt: Iterator + Sized {
    fn pairs(self) -> Pairs<Self> {
        Pairs { iter: self, prev: None }
    }
}

impl<I: Iterator> PairsExt for I {}
```

이 구조가 표준 라이브러리의 어댑터들이 구현된 방식 그대로입니다. 어댑터는 안쪽 이터레이터를 필드로 가진 제네릭 구조체이고, `next`에서 안쪽 이터레이터의 `next`를 불러 변환합니다. `map`이 `Map<I, F>`를, `filter`가 `Filter<I, P>`를 만드는 것과 같습니다.

**확장 트레이트(extension trait)** 패턴은 12장의 블랭킷 구현과 고아 규칙이 만나는 지점입니다. 표준 라이브러리의 `Iterator` 트레이트에 메서드를 직접 추가할 수는 없지만, 우리 트레이트 `PairsExt`를 정의하고 모든 `Iterator`에 블랭킷 구현하면, `use PairsExt;`를 한 모든 곳에서 `.pairs()`를 이터레이터 메서드처럼 쓸 수 있습니다. `itertools` 크레이트가 이 방식으로 수십 개의 어댑터를 제공합니다.

각 원소가 두 쌍에 한 번씩 나타나므로 원소를 복제해야 합니다(`I::Item: Clone`). 바운드를 `Pairs`의 `Iterator` 구현에만 두고 `pairs()` 메서드에는 두지 않았으므로, 복제할 수 없는 원소의 이터레이터에도 `.pairs()`를 호출할 수는 있지만 결과를 순회하려 하면 컴파일 오류가 납니다. 11장의 "바운드는 `impl`에"를 따른 것입니다. 참조의 이터레이터(`[..].iter().pairs()`)라면 복제는 참조의 복사일 뿐이므로 비용이 없습니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 13.2~13.4절: 이터레이터와 그 성능
- `std::iter` 모듈 문서와 `Iterator` 트레이트 문서: 모든 어댑터와 소비자의 목록. 한 번쯤 처음부터 끝까지 훑어보면, 직접 구현하려던 것이 이미 있는 경우를 많이 발견하게 됩니다.
- `itertools` 크레이트: `group_by`, `sorted`, `join`, `cartesian_product` 등 표준 라이브러리에 없는 어댑터 모음

다음 장에서는 스마트 포인터를 다룹니다. 지금까지 "17장에서 다룬다"고 미뤄 온 `Box`, `Rc`, `RefCell`, `Deref`의 정체를 밝히고, 5장의 "공유 XOR 가변" 규칙을 실행 시간에 검사하는 방법을 배웁니다.
