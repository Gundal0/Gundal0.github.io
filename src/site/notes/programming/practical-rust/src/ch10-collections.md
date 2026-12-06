---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch10-collections/","dg-note-properties":{}}
---


# 10장 컬렉션: Vec, String, HashMap

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - `Vec`의 길이와 용량을 구분하고, 재할당을 줄이는 방법을 쓸 수 있다.
> - 정렬, 중복 제거, 이진 탐색, 범위 제거 같은 벡터와 슬라이스 연산을 쓸 수 있다.
> - `String`을 만들고 이어 붙이는 여러 방법의 소유권 차이를 설명하고, UTF-8 문자열을 안전하게 다룰 수 있다.
> - `HashMap`과 엔트리 API로 빈도 세기, 그룹 묶기 같은 작업을 할 수 있다.
> - `BTreeMap`, `HashSet`, `BTreeSet`, `VecDeque`, `BinaryHeap` 중 문제에 맞는 컬렉션을 고를 수 있다.
> - `Cow`로 필요할 때만 할당하는 API를 만들 수 있다.

지금까지 `Vec`과 `String`을 여러 번 썼지만, 그 내부가 어떻게 생겼는지, 언제 메모리를 할당하는지는 깊이 다루지 않았습니다. 이 장에서는 표준 라이브러리의 컬렉션을 체계적으로 살펴봅니다. 2장의 배열과 튜플은 크기가 컴파일 시간에 정해졌지만, 이 장의 컬렉션은 모두 **힙에 데이터를 두고 실행 중에 크기가 바뀝니다.**

컬렉션은 4장과 5장의 소유권과 차용 규칙이 가장 자주 적용되는 곳이기도 합니다. 컬렉션은 원소를 소유하고, 원소를 빌려주고, 원소를 꺼내 줍니다. 이 장의 많은 내용은 그 규칙을 구체적인 API에서 확인하는 과정입니다.

## 10.1 Vec의 내부 구조와 용량

4장에서 `String`이 스택에 포인터, 용량, 길이 세 값을 두고 힙에 실제 데이터를 둔다고 배웠습니다. `Vec<T>`도 똑같습니다. 실제로 `String`은 내부적으로 `Vec<u8>`을 감싼 타입입니다.

```text
 Vec<u64> (스택, 24바이트)                  힙
 ┌──────────┬────────┐          ┌────┬────┬────┬────┬────┬────┬────┬────┐
 │ ptr      │ ───────┼────────▶ │ 10 │ 20 │ 30 │ 40 │ 50 │ ?? │ ?? │ ?? │
 │ capacity │ 8      │          └────┴────┴────┴────┴────┴────┴────┴────┘
 │ length   │ 5      │          ◀─────── 길이 5 ───────▶◀── 남는 공간 ──▶
 └──────────┴────────┘
```

**길이(length)** 는 실제로 들어 있는 원소의 수이고, **용량(capacity)** 은 재할당 없이 담을 수 있는 원소의 수입니다. 길이가 용량에 도달한 상태에서 `push`하면, `Vec`은 더 큰 버퍼를 새로 할당하고, 기존 원소를 옮기고, 옛 버퍼를 해제합니다. 이것이 5장 실수 3에서 원소의 참조를 쥔 채 `push`할 수 없었던 이유입니다.

**예제 10-1** Vec의 내부 구조와 용량 (`code/ch10-collections/examples/ex01_vec_capacity.rs`)

```rust
//! 예제 10-1: Vec의 내부 구조와 용량.
//! 실행: cargo run -p ch10-collections --example ex01_vec_capacity

fn main() {
    // Growth: capacity at least doubles when it runs out (an amortized O(1) push).
    let mut v: Vec<u64> = Vec::new();
    let mut last_cap = v.capacity();
    let mut reallocations = 0;
    for i in 0..1000 {
        v.push(i);
        if v.capacity() != last_cap {
            reallocations += 1;
            last_cap = v.capacity();
        }
    }
    println!("pushed 1000 items with {reallocations} reallocations, capacity = {}", v.capacity());

    // Reserving up front avoids reallocations entirely.
    let mut w: Vec<u64> = Vec::with_capacity(1000);
    let ptr = w.as_ptr();
    for i in 0..1000 {
        w.push(i);
    }
    println!("with_capacity: same buffer after 1000 pushes? {}", ptr == w.as_ptr());

    // len vs capacity, clear and shrink
    w.truncate(10);
    println!("after truncate: len = {}, capacity = {}", w.len(), w.capacity());
    w.shrink_to_fit();
    println!("after shrink_to_fit: len = {}, capacity = {}", w.len(), w.capacity());
    w.clear();
    println!("after clear: len = {}, capacity = {}", w.len(), w.capacity());

    // A Vec is three words on the stack, whatever it holds.
    println!("size_of::<Vec<u64>>() = {}", std::mem::size_of::<Vec<u64>>());
}
```

```text
pushed 1000 items with 9 reallocations, capacity = 1024
with_capacity: same buffer after 1000 pushes? true
after truncate: len = 10, capacity = 1000
after shrink_to_fit: len = 10, capacity = 10
after clear: len = 0, capacity = 10
size_of::<Vec<u64>>() = 24
```

원소 1000개를 하나씩 넣는 동안 재할당은 9번뿐이었습니다. `Vec`은 공간이 부족해질 때마다 용량을 (대략) 두 배로 늘리기 때문입니다. 재할당 한 번의 비용은 원소 수에 비례하지만, 재할당이 드물게 일어나므로 원소 하나를 넣는 평균 비용은 O(1)입니다. 이것을 **분할 상환(amortized) O(1)** 이라고 부릅니다. 정확한 증가 정책은 구현의 세부 사항이며 버전에 따라 바뀔 수 있으므로, 9라는 숫자에 의존하는 코드를 써서는 안 됩니다.

넣을 원소의 수를 미리 안다면 `Vec::with_capacity(n)`이나 `reserve(n)`으로 공간을 확보해 재할당을 완전히 없앨 수 있습니다. 예제에서 1000번 `push`한 뒤에도 버퍼 주소가 그대로인 것이 그 증거입니다. 성능이 중요한 반복문에서 효과가 큽니다.

`truncate`와 `clear`는 길이만 줄이고 용량은 그대로 둡니다. 버퍼를 다시 쓸 생각이라면 이것이 효율적입니다(6장 프로젝트의 입력 버퍼). 메모리를 운영체제에 돌려주고 싶다면 `shrink_to_fit`을 씁니다.

## 10.2 자주 쓰는 Vec 연산

`Vec`과 슬라이스에는 다른 언어에서 직접 구현해야 했던 많은 알고리즘이 메서드로 들어 있습니다. 5장에서 말했듯이 이 메서드들의 대부분은 슬라이스(`[T]`)에 정의되어 있어서, 배열과 벡터 모두에 쓸 수 있습니다.

**예제 10-2** 자주 쓰는 Vec과 슬라이스 연산 (`code/ch10-collections/examples/ex02_vec_ops.rs`)

```rust
//! 예제 10-2: 자주 쓰는 Vec과 슬라이스 연산.
//! 실행: cargo run -p ch10-collections --example ex02_vec_ops

fn main() {
    let mut v = vec![5, 3, 8, 3, 1, 8, 8, 2];

    v.extend([9, 7]);
    v.insert(0, 4);
    println!("start:        {v:?}");

    v.sort_unstable();
    println!("sorted:       {v:?}");
    v.dedup(); // removes *consecutive* duplicates
    println!("dedup:        {v:?}");
    println!("binary_search(7) = {:?}, (6) = {:?}", v.binary_search(&7), v.binary_search(&6));

    v.retain(|&x| x % 2 == 1);
    println!("odd only:     {v:?}");

    let drained: Vec<i32> = v.drain(1..3).collect(); // remove a range and take ownership
    println!("drained {drained:?}, left {v:?}");

    let mut words = vec!["pear", "fig", "banana", "kiwi"];
    words.sort_by_key(|w| w.len());
    println!("by length:    {words:?}");
    words.sort_by(|a, b| b.cmp(a));
    println!("reverse alpha: {words:?}");
    words.reverse();
    println!("reversed:     {words:?}");

    let (small, big): (Vec<i32>, Vec<i32>) = (1..=10).partition(|&x| x <= 3);
    println!("partition:    {small:?} {big:?}");

    let nested = vec![vec![1, 2], vec![3], vec![]];
    println!("concat:       {:?}", nested.concat());
    println!("join:         {}", ["a", "b", "c"].join("-"));
}
```

```text
start:        [4, 5, 3, 8, 3, 1, 8, 8, 2, 9, 7]
sorted:       [1, 2, 3, 3, 4, 5, 7, 8, 8, 8, 9]
dedup:        [1, 2, 3, 4, 5, 7, 8, 9]
binary_search(7) = Ok(5), (6) = Err(5)
odd only:     [1, 3, 5, 7, 9]
drained [3, 5], left [1, 7, 9]
by length:    ["fig", "pear", "kiwi", "banana"]
reverse alpha: ["pear", "kiwi", "fig", "banana"]
reversed:     ["banana", "fig", "kiwi", "pear"]
partition:    [1, 2, 3] [4, 5, 6, 7, 8, 9, 10]
concat:       [1, 2, 3]
join:         a-b-c
```

몇 가지 메서드의 세부 사항을 짚어 둡니다.

- **`sort`와 `sort_unstable`.** `sort`는 같은 값의 원래 순서를 유지하는 **안정 정렬(stable sort)** 이고, `sort_unstable`은 순서를 보장하지 않는 대신 대개 더 빠르고 추가 메모리를 쓰지 않습니다. 정수처럼 같은 값을 구분할 수 없는 경우에는 `sort_unstable`이 좋은 선택입니다. 레코드를 여러 기준으로 차례로 정렬할 때처럼 순서 유지가 중요하면 `sort`를 씁니다.
- **`sort_by_key`와 `sort_by`.** 정렬 기준을 클로저로 지정합니다. `sort_by_key(|w| w.len())`는 길이 기준이며 안정 정렬이므로 같은 길이의 `"pear"`와 `"kiwi"`는 원래 순서를 유지했습니다. `sort_by`는 두 원소를 비교하는 함수를 받습니다. 9장 연습 문제에서 쓴 `cmp`와 `then`으로 여러 기준을 조합할 수 있습니다.
- **`dedup`은 연속된 중복만 지웁니다.** 그래서 보통 정렬한 뒤에 씁니다. 순서를 유지하며 모든 중복을 지우려면 `HashSet`이 필요합니다(연습 문제 2).
- **`binary_search`** 는 정렬된 슬라이스에서 값을 찾아 `Ok(위치)`를, 없으면 `Err(삽입할 위치)`를 돌려줍니다. 정렬 상태를 유지하며 원소를 넣을 때 `v.insert(pos, x)`와 함께 쓰기 좋습니다.
- **`drain(범위)`** 는 범위의 원소를 벡터에서 제거하면서 그 소유권을 이터레이터로 넘겨줍니다. 4장에서 본 "꺼내면서 구조를 정리하는" 메서드의 범위 버전입니다.

## 10.3 String과 UTF-8

`String`은 "유효한 UTF-8임이 보장된 `Vec<u8>`"입니다. 이 보장 덕분에 Rust의 문자열은 언제나 올바른 텍스트이지만, 바이트와 문자가 일대일로 대응하지 않는다는 사실을 늘 의식해야 합니다.

**예제 10-3** String과 UTF-8 (`code/ch10-collections/examples/ex03_strings.rs`)

```rust
//! 예제 10-3: String과 UTF-8.
//! 실행: cargo run -p ch10-collections --example ex03_strings

use std::fmt::Write; // for write! into a String

fn main() {
    // Building strings
    let mut s = String::from("Hello");
    s.push(',');
    s.push_str(" world");
    println!("{s}");

    // `+` takes ownership of the left operand and borrows the right one.
    let a = String::from("tic");
    let b = String::from("tac");
    let c = a + "-" + &b + "-toe"; // `a` is moved; `b` is only borrowed
    println!("{c} (b is still {b})");

    // format! never takes ownership and reads better with many pieces.
    let d = format!("{b}-{b}-{}", "boom");
    println!("{d}");

    // write! appends formatted text to an existing String without a temporary.
    let mut report = String::new();
    for (i, item) in ["milk", "eggs"].iter().enumerate() {
        writeln!(report, "{}. {item}", i + 1).unwrap();
    }
    print!("{report}");

    // Bytes, chars and their positions
    let word = "naïve 한글";
    println!("len = {} bytes, {} chars", word.len(), word.chars().count());
    for (i, ch) in word.char_indices().filter(|(_, c)| !c.is_ascii()) {
        println!("  byte {i}: {ch:?} ({} bytes)", ch.len_utf8());
    }

    // Searching and transforming
    let text = "the quick brown fox jumps over the lazy dog";
    println!("contains fox: {}", text.contains("fox"));
    println!("find 'the' from 1: {:?}", text[1..].find("the").map(|i| i + 1));
    println!("replace: {}", text.replace("the", "a"));
    println!("words: {}", text.split_whitespace().count());
    println!("upper: {}", "straße".to_uppercase());
    let csv = "  name, age ,city ";
    let fields: Vec<&str> = csv.split(',').map(str::trim).collect();
    println!("fields: {fields:?}");

    // Converting between String, &str and bytes
    let owned: String = "slice".to_string();
    let borrowed: &str = &owned;
    let bytes: &[u8] = borrowed.as_bytes();
    let back = String::from_utf8(bytes.to_vec()).expect("valid UTF-8");
    let lossy = String::from_utf8_lossy(&[0x66, 0x6f, 0xff, 0x6f]);
    println!("{back} {lossy}");
}
```

```text
Hello, world
tic-tac-toe (b is still tac)
tac-tac-boom
1. milk
2. eggs
len = 13 bytes, 8 chars
  byte 2: 'ï' (2 bytes)
  byte 7: '한' (3 bytes)
  byte 10: '글' (3 bytes)
contains fox: true
find 'the' from 1: Some(31)
replace: a quick brown fox jumps over a lazy dog
words: 9
upper: STRASSE
fields: ["name", "age", "city"]
slice fo�o
```

### 문자열을 이어 붙이는 세 가지 방법

| 방법 | 소유권 | 할당 | 쓰는 곳 |
|---|---|---|---|
| `s.push_str(t)`, `s.push(c)` | `s`를 가변으로 빌림 | 용량이 부족할 때만 | 하나의 문자열에 계속 덧붙일 때 |
| `a + &b` | `a`를 **소비**하고 결과로 돌려줌, `b`는 빌림 | `a`의 버퍼를 재사용 | 두세 조각을 간단히 이을 때 |
| `format!(...)` | 아무것도 소비하지 않음 | 항상 새 문자열 | 여러 조각과 서식이 섞일 때 |
| `write!(s, ...)` | `s`를 가변으로 빌림 | 용량이 부족할 때만 | 반복문에서 서식 있는 텍스트를 덧붙일 때 |

`+` 연산자는 독특합니다. 왼쪽 피연산자의 `String`을 소비하고 그 버퍼에 오른쪽 `&str`을 덧붙여 돌려줍니다. 그래서 `a + &b` 뒤에는 `a`를 쓸 수 없고, 오른쪽에는 `String`이 아닌 `&str`이 와야 합니다(10.7절 실수 2). 이 동작은 효율적이지만(새 문자열을 만들지 않음) 직관적이지 않으므로, 조각이 여럿이면 `format!`이 읽기 좋습니다.

`write!` 매크로(그리고 줄바꿈을 붙이는 `writeln!`)는 7장에서 `Display`를 구현할 때 포매터에 썼던 것과 같은 매크로입니다. `std::fmt::Write` 트레이트를 가져오면 `String`에도 쓸 수 있습니다. 6장 프로젝트의 `out.push_str(&format!(...))`은 줄마다 임시 문자열을 만들었지만, `writeln!(out, ...)`은 `out`에 바로 씁니다. `String`에 쓰는 것은 실패할 수 없지만 `write!`는 일반적으로 `Result`를 돌려주므로 `.unwrap()`을 붙였습니다.

### 바이트, 문자, 그리고 위치

5장에서 문자열에 정수 인덱스를 쓸 수 없다는 것을 보았습니다. 문자열을 다루는 도구를 정리하면 다음과 같습니다.

| 원하는 것 | 메서드 | 결과 |
|---|---|---|
| 바이트 수 | `len()` | `usize` |
| 문자 수 | `chars().count()` | `usize` (O(n)) |
| 문자를 차례로 | `chars()` | `char`의 이터레이터 |
| 문자와 그 바이트 위치 | `char_indices()` | `(usize, char)`의 이터레이터 |
| 바이트를 차례로 | `bytes()`, `as_bytes()` | `u8`의 이터레이터, `&[u8]` |
| n번째 문자 | `chars().nth(n)` | `Option<char>` (O(n)) |
| 부분 문자열 | `&s[a..b]`, `s.get(a..b)` | `&str`, `Option<&str>` (a, b는 바이트 위치) |

`find`, `split`, `char_indices`처럼 위치를 돌려주는 메서드는 모두 **바이트 위치**를 돌려주며, 그 위치는 항상 문자 경계입니다. 그러니 이 메서드들이 돌려준 위치로 자르면 안전합니다. 5장의 패닉은 계산으로 만들어 낸 위치(예: "앞에서 2바이트")로 자를 때 생깁니다.

대소문자 변환은 문자 수를 바꿀 수 있습니다. `"straße".to_uppercase()`가 `"STRASSE"`가 된 것처럼, `ß`의 대문자는 두 글자입니다. 그래서 `to_uppercase`는 원래 문자열을 제자리에서 바꾸지 않고 새 `String`을 돌려줍니다.

### 바이트에서 문자열로

외부에서 받은 바이트(파일, 네트워크)를 문자열로 바꿀 때는 두 가지 방법이 있습니다. `String::from_utf8(bytes)`는 유효하지 않은 UTF-8이면 `Err`를 돌려주고, `String::from_utf8_lossy(&bytes)`는 유효하지 않은 부분을 대체 문자 `�`(U+FFFD)로 바꿉니다. 데이터가 반드시 올바른 텍스트여야 하면 전자를, 로그 출력처럼 대략 보여 주기만 하면 되면 후자를 씁니다.

## 10.4 HashMap과 엔트리 API

`HashMap<K, V>`는 키로 값을 찾는 해시 테이블입니다. 삽입, 조회, 삭제가 평균 O(1)입니다.

**예제 10-4** HashMap과 엔트리 API (`code/ch10-collections/examples/ex04_hashmap.rs`)

```rust
//! 예제 10-4: HashMap과 엔트리 API.
//! 실행: cargo run -p ch10-collections --example ex04_hashmap

use std::collections::HashMap;

fn main() {
    let mut scores: HashMap<String, u32> = HashMap::new();
    scores.insert(String::from("blue"), 10);
    scores.insert(String::from("red"), 50);

    // get returns Option<&V>
    println!("blue = {:?}, green = {:?}", scores.get("blue"), scores.get("green"));

    // insert overwrites and returns the previous value
    let old = scores.insert(String::from("blue"), 25);
    println!("old blue = {old:?}");

    // The entry API: one lookup for "insert if missing, then modify".
    *scores.entry(String::from("green")).or_insert(0) += 5;
    *scores.entry(String::from("green")).or_insert(0) += 5;
    scores.entry(String::from("red")).and_modify(|v| *v *= 2).or_insert(1);
    println!("green = {}, red = {}", scores["green"], scores["red"]);

    // Word frequency, the classic use
    let text = "the cat sat on the mat the end";
    let mut freq: HashMap<&str, usize> = HashMap::new();
    for word in text.split_whitespace() {
        *freq.entry(word).or_default() += 1;
    }
    // Iteration order of a HashMap is unspecified: sort before printing.
    let mut pairs: Vec<(&str, usize)> = freq.into_iter().collect();
    pairs.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
    println!("frequencies: {pairs:?}");

    // Grouping values under a key
    let people = [("ann", "seoul"), ("bob", "busan"), ("cy", "seoul")];
    let mut by_city: HashMap<&str, Vec<&str>> = HashMap::new();
    for (name, city) in people {
        by_city.entry(city).or_default().push(name);
    }
    let mut cities: Vec<_> = by_city.iter().collect();
    cities.sort();
    println!("by city: {cities:?}");

    // Removing and checking
    let removed = scores.remove("red");
    println!("removed red = {removed:?}, contains red? {}", scores.contains_key("red"));
}
```

```text
blue = Some(10), green = None
old blue = Some(10)
green = 10, red = 100
frequencies: [("the", 3), ("cat", 1), ("end", 1), ("mat", 1), ("on", 1), ("sat", 1)]
by city: [("busan", ["bob"]), ("seoul", ["ann", "cy"])]
removed red = Some(100), contains red? false
```

### 기본 연산과 소유권

- `insert(k, v)`는 키와 값의 **소유권을 가져갑니다.** 이미 같은 키가 있으면 값을 바꾸고 이전 값을 `Some`으로 돌려줍니다.
- `get(&k)`는 `Option<&V>`를 돌려줍니다. 맵이 값을 계속 소유하므로 참조를 빌려줄 뿐입니다. `HashMap<String, _>`에서 `get("blue")`처럼 `&str`로 찾을 수 있는 것은 `String`이 `&str`로 빌려 비교할 수 있음을 알리는 `Borrow` 트레이트 덕분입니다.
- `map[&k]`는 키가 없으면 **패닉**합니다. 키가 반드시 있다고 확신할 때만 씁니다.
- `remove(&k)`는 값을 꺼내 소유권을 돌려줍니다(`Option<V>`).

### 엔트리 API

"키가 없으면 넣고, 있으면 수정한다"는 작업은 맵을 쓰는 코드에서 가장 흔합니다. `get`으로 확인한 뒤 `insert`하는 방식은 해시 계산과 탐색을 두 번 하고, 5장의 차용 규칙 때문에 쓰기도 번거롭습니다(10.7절 실수 3). **엔트리 API**는 이 작업을 한 번의 탐색으로 처리합니다.

```rust,ignore
*map.entry(key).or_insert(0) += 1;     // insert 0 if missing, then add 1
map.entry(key).or_default().push(x);   // insert an empty Vec if missing, then push
map.entry(key).and_modify(|v| *v *= 2).or_insert(1);
```

`entry(key)`는 키의 자리를 가리키는 `Entry`를 돌려주고, `or_insert(기본값)`은 자리가 비어 있으면 기본값을 넣은 뒤 **값에 대한 가변 참조**를 돌려줍니다. 그래서 `*... += 1`로 바로 수정할 수 있습니다. `or_default()`는 타입의 기본값(정수 0, 빈 벡터)을 씁니다. 예제의 단어 빈도 세기와 도시별 그룹 묶기가 이 API의 대표적인 쓰임새입니다.

### 순서와 해시 함수

**`HashMap`의 순회 순서는 정해져 있지 않습니다.** 넣은 순서도, 키의 순서도 아니며, 같은 프로그램이라도 실행할 때마다 달라집니다. 예제에서 결과를 출력하기 전에 벡터로 모아 정렬한 이유입니다. 순서가 필요하다면 정렬하거나, 키 순서를 유지하는 `BTreeMap`을 씁니다.

실행마다 순서가 달라지는 이유는 Rust의 기본 해시 함수(SipHash)가 프로세스마다 무작위 키를 쓰기 때문입니다. 공격자가 같은 해시 값을 가지는 키를 대량으로 보내 해시 테이블을 느리게 만드는 **해시 충돌 공격(HashDoS)** 을 막기 위해서입니다. 이 안전성의 대가로 SipHash는 가장 빠른 해시 함수는 아닙니다. 외부 입력을 키로 쓰지 않는 성능이 중요한 코드에서는 `rustc-hash`(FxHash)나 `ahash` 같은 크레이트로 더 빠른 해시 함수를 쓰기도 합니다(25장).

키 타입은 `Eq`와 `Hash`를 구현해야 합니다(7장). `f64`는 이 조건을 만족하지 않으므로 키가 될 수 없습니다(10.7절 실수 4).

## 10.5 그 밖의 컬렉션

**예제 10-5** BTreeMap, HashSet, VecDeque, BinaryHeap (`code/ch10-collections/examples/ex05_other_collections.rs`)

```rust
//! 예제 10-5: BTreeMap, HashSet, VecDeque, BinaryHeap.
//! 실행: cargo run -p ch10-collections --example ex05_other_collections

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, BinaryHeap, HashSet, VecDeque};

fn main() {
    // BTreeMap: sorted by key, supports range queries.
    let mut temps: BTreeMap<u32, f64> = BTreeMap::new();
    for (hour, t) in [(9, 18.5), (6, 15.0), (15, 24.0), (12, 22.5), (18, 20.0)] {
        temps.insert(hour, t);
    }
    println!("all (sorted): {temps:?}");
    let daytime: Vec<_> = temps.range(9..=15).collect();
    println!("09..=15: {daytime:?}");
    println!("first = {:?}, last = {:?}", temps.first_key_value(), temps.last_key_value());

    // HashSet: membership and set algebra
    let a: HashSet<i32> = [1, 2, 3, 4].into_iter().collect();
    let b: HashSet<i32> = [3, 4, 5].into_iter().collect();
    let mut inter: Vec<_> = a.intersection(&b).copied().collect();
    let mut union: Vec<_> = a.union(&b).copied().collect();
    let mut diff: Vec<_> = a.difference(&b).copied().collect();
    inter.sort();
    union.sort();
    diff.sort();
    println!("a & b = {inter:?}, a | b = {union:?}, a - b = {diff:?}");
    let mut seen = HashSet::new();
    println!("insert 7: {}, insert 7 again: {}", seen.insert(7), seen.insert(7));

    // BTreeSet keeps elements sorted.
    let tags: BTreeSet<&str> = ["rust", "async", "rust", "cli"].into_iter().collect();
    println!("tags = {tags:?}");

    // VecDeque: a ring buffer, O(1) at both ends.
    let mut queue: VecDeque<&str> = VecDeque::new();
    queue.push_back("first");
    queue.push_back("second");
    queue.push_front("urgent");
    while let Some(job) = queue.pop_front() {
        print!("{job} ");
    }
    println!();

    // BinaryHeap: a max-heap priority queue; wrap in Reverse for a min-heap.
    let mut heap = BinaryHeap::from([3, 9, 1, 7]);
    heap.push(5);
    print!("max-heap pops:");
    while let Some(x) = heap.pop() {
        print!(" {x}");
    }
    println!();
    let mut min_heap = BinaryHeap::new();
    for (priority, task) in [(2, "write"), (1, "plan"), (3, "ship")] {
        min_heap.push(Reverse((priority, task)));
    }
    let Reverse((p, t)) = min_heap.pop().unwrap();
    println!("min-heap first: {t} (priority {p})");
}
```

```text
all (sorted): {6: 15.0, 9: 18.5, 12: 22.5, 15: 24.0, 18: 20.0}
09..=15: [(9, 18.5), (12, 22.5), (15, 24.0)]
first = Some((6, 15.0)), last = Some((18, 20.0))
a & b = [3, 4], a | b = [1, 2, 3, 4, 5], a - b = [1, 2]
insert 7: true, insert 7 again: false
tags = {"async", "cli", "rust"}
urgent first second 
max-heap pops: 9 7 5 3 1
min-heap first: plan (priority 1)
```

**`BTreeMap<K, V>`** 은 키를 **정렬된 순서로** 유지하는 맵입니다. 연산은 O(log n)으로 `HashMap`보다 느리지만, 키 순서로 순회할 수 있고, `range(9..=15)`처럼 키 범위로 조회할 수 있으며, 가장 작은 키와 가장 큰 키를 바로 꺼낼 수 있습니다. 키 타입은 `Ord`를 구현해야 합니다. 출력이 항상 같은 순서여야 하는 경우(설정 파일 저장, 테스트 출력)에도 유용합니다.

**`HashSet<T>`와 `BTreeSet<T>`** 는 값만 있는 맵, 즉 집합입니다. 원소가 들어 있는지 확인하고(`contains`), 중복을 제거하고, 교집합, 합집합, 차집합을 구합니다. `insert`가 새로 넣었는지를 `bool`로 돌려준다는 점이 유용합니다. "처음 본 것인가?"를 한 번에 확인하고 기록할 수 있기 때문입니다(연습 문제 2).

**`VecDeque<T>`** 는 원형 버퍼(ring buffer)로 구현된 양방향 큐입니다. 앞과 뒤 모두에서 O(1)로 넣고 뺄 수 있습니다. `Vec`의 `remove(0)`이나 `insert(0, x)`는 모든 원소를 옮기므로 O(n)입니다. 앞에서 꺼내는 일이 잦다면, 즉 작업 큐나 너비 우선 탐색이라면 `VecDeque`를 씁니다.

**`BinaryHeap<T>`** 는 우선순위 큐입니다. 가장 큰 원소를 O(1)로 보고 O(log n)으로 꺼냅니다. 가장 **작은** 원소부터 꺼내려면 원소를 `std::cmp::Reverse`로 감싸 순서를 뒤집습니다. 예제처럼 `(우선순위, 작업)` 튜플을 넣으면 튜플의 사전식 비교 덕분에 우선순위로 정렬됩니다. 다익스트라 알고리즘 같은 그래프 알고리즘과 작업 스케줄러에 쓰입니다.

표준 라이브러리에는 `LinkedList`도 있지만, 거의 모든 경우에 `Vec`이나 `VecDeque`가 더 빠릅니다. 현대 CPU에서는 메모리에 연속으로 놓인 데이터를 읽는 것이 포인터를 따라가는 것보다 훨씬 빠르기 때문입니다(25장).

## 10.6 Cow: 필요할 때만 할당하기

함수가 입력을 **대개는 그대로** 돌려주지만 **가끔은 수정해야** 하는 경우가 있습니다. 탭 문자를 공백으로 바꾸는 함수라면, 대부분의 줄에는 탭이 없으므로 수정할 필요가 없습니다. 하지만 반환 타입이 `String`이라면 수정하지 않는 경우에도 복사본을 만들어야 하고, `&str`이라면 수정한 경우를 돌려줄 수 없습니다(5장 실수 7).

`std::borrow::Cow`(Clone on Write)는 이 문제를 풉니다. `Cow<'a, str>`은 빌린 `&'a str`이거나 소유한 `String`인 열거형입니다.

```rust,ignore
enum Cow<'a, B: ?Sized + ToOwned> {
    Borrowed(&'a B),
    Owned(<B as ToOwned>::Owned),
}
```

정의의 세부 문법(라이프타임, `?Sized`, 연관 타입)은 13장과 22장에서 배우므로 지금은 "빌린 것 또는 소유한 것"이라는 구조만 보면 됩니다.

**예제 10-6** Cow로 필요할 때만 할당하기 (`code/ch10-collections/examples/ex06_cow.rs`)

```rust
//! 예제 10-6: Cow로 필요할 때만 할당하기.
//! 실행: cargo run -p ch10-collections --example ex06_cow

use std::borrow::Cow;

/// Replaces tabs with four spaces. Most inputs have no tabs, so borrow when possible.
fn expand_tabs(input: &str) -> Cow<'_, str> {
    if input.contains('\t') {
        Cow::Owned(input.replace('\t', "    "))
    } else {
        Cow::Borrowed(input)
    }
}

fn describe(c: &Cow<'_, str>) -> &'static str {
    match c {
        Cow::Borrowed(_) => "borrowed",
        Cow::Owned(_) => "owned",
    }
}

fn main() {
    for line in ["no tabs here", "\tindented", "a\tb"] {
        let out = expand_tabs(line);
        // A Cow<str> derefs to &str, so it can be used like one.
        println!("{:<9} len {:>2}: {out:?}", describe(&out), out.len());
    }

    // to_mut turns a borrowed Cow into an owned one only when we modify it.
    let mut c = expand_tabs("plain");
    println!("before to_mut: {}", describe(&c));
    c.to_mut().push('!');
    println!("after to_mut:  {} {c:?}", describe(&c));

    // into_owned gives a String in both cases.
    let s: String = expand_tabs("x\ty").into_owned();
    println!("{s}");
}
```

```text
borrowed  len 12: "no tabs here"
owned     len 12: "    indented"
owned     len  6: "a    b"
before to_mut: borrowed
after to_mut:  owned "plain!"
x    y
```

탭이 없는 줄은 `Cow::Borrowed`로 입력을 그대로 빌려 돌려주므로 할당이 없고, 탭이 있는 줄만 `Cow::Owned`로 새 문자열을 만듭니다. `Cow<str>`은 `&str`로 자동 역참조되므로 호출하는 쪽은 둘을 구분하지 않고 문자열처럼 쓸 수 있습니다. `to_mut()`은 수정이 필요한 순간에만 빌린 값을 복제해 소유한 값으로 바꿉니다. 이름 그대로 "쓸 때 복제"입니다.

6장 프로젝트에서 `help` 명령이 상수 문자열을 `to_string()`으로 복사해야 했던 것을 기억하십시오. `execute`가 `Cow<'static, str>`을 돌려주게 하면, 상수 메시지는 `Cow::Borrowed`로, `format!`으로 만든 메시지는 `Cow::Owned`로 돌려줄 수 있습니다. 표준 라이브러리에서는 `String::from_utf8_lossy`가 `Cow<str>`을 돌려줍니다. 입력이 이미 올바른 UTF-8이면 복사하지 않기 위해서입니다.

`Cow`는 성능이 중요한 경로에서 쓰는 도구입니다. 모든 함수에 쓰면 시그니처만 복잡해지므로, 할당 비용이 측정 가능한 문제가 될 때 고려하십시오.

## 10.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch10-collections/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 문자열에 정수 인덱스 (E0277)

```rust,compile_fail
fn main() {
    let s = String::from("hello");
    let c = s[0];
}
```

```text
error[E0277]: the type `str` cannot be indexed by `{integer}`
 --> src/main.rs:3:15
  |
3 |     let c = s[0];
  |               ^ string indices are ranges of `usize`
  |
  = help: the trait `SliceIndex<str>` is not implemented for `{integer}`
  = note: you can use `.chars().nth()` or `.bytes().nth()`
          for more information, see chapter 8 in The Book: <https://doc.rust-lang.org/book/ch08-02-strings.html#indexing-into-strings>
```

실제 출력에는 이어서 트레이트 구현 목록이 나오지만, 핵심은 `note:`입니다. 문자열은 범위로만 자를 수 있고, 위치의 문자를 원한다면 `chars().nth(0)`, 바이트를 원한다면 `bytes().nth(0)`나 `s.as_bytes()[0]`을 씁니다. 첫 글자를 원하는 경우가 많으므로 `s.chars().next()`도 기억해 두십시오.

### 실수 2: String + String (E0308)

```rust,compile_fail
fn main() {
    let a = String::from("a");
    let b = String::from("b");
    let c = a + b;
}
```

```text
error[E0308]: mismatched types
 --> src/main.rs:4:17
  |
4 |     let c = a + b;
  |                 ^ expected `&str`, found `String`
  |
help: consider borrowing here
  |
4 |     let c = a + &b;
  |                 +
```

10.3절에서 본 대로 `+`의 오른쪽은 `&str`이어야 합니다. `a + &b`로 고치면 됩니다(`&String`이 `&str`로 자동 변환됩니다). 이 설계는 의도적입니다. 오른쪽까지 소비하면 그 버퍼는 쓰이지 않고 버려질 것이므로, 빌리기만 하는 것이 맞습니다.

### 실수 3: get으로 얻은 참조를 쥔 채 insert (E0502)

```rust,compile_fail
use std::collections::HashMap;

fn main() {
    let mut m: HashMap<&str, i32> = HashMap::new();
    m.insert("a", 1);
    let a = m.get("a").unwrap();
    m.insert("b", 2);
    println!("{a}");
}
```

```text
error[E0502]: cannot borrow `m` as mutable because it is also borrowed as immutable
 --> src/main.rs:6:5
  |
5 |     let a = m.get("a").unwrap();
  |             - immutable borrow occurs here
6 |     m.insert("b", 2);
  |     ^^^^^^^^^^^^^^^^ mutable borrow occurs here
7 |     println!("{a}");
  |                - immutable borrow later used here
```

5장의 벡터 사례와 같은 이유입니다. `insert`는 해시 테이블의 크기를 키우며 원소를 재배치할 수 있으므로, 원소를 가리키는 참조가 살아 있는 동안에는 허용되지 않습니다. 값이 `Copy`라면 `let a = *m.get("a").unwrap();`나 `m["a"]`로 복사해 두면 됩니다. 조회한 뒤 그 결과에 따라 맵을 수정하는 것이 목적이라면 엔트리 API가 정답인 경우가 많습니다.

### 실수 4: Hash를 구현하지 않는 타입을 키로 (E0599)

```rust,compile_fail
use std::collections::HashMap;

fn main() {
    let mut m: HashMap<f64, &str> = HashMap::new();
    m.insert(1.5, "x");
}
```

```text
error[E0599]: the method `insert` exists for struct `HashMap<f64, &str>`, but its trait bounds were not satisfied
 --> src/main.rs:5:7
  |
5 |     m.insert(1.5, "x");
  |       ^^^^^^
  |
  = note: the following trait bounds were not satisfied:
          `f64: Eq`
          `f64: Hash`
```

흥미롭게도 `HashMap<f64, &str>` 타입을 선언하고 `new()`로 만드는 것까지는 오류가 아닙니다. 오류는 `insert` 메서드에서 납니다. `HashMap`의 `insert`가 정의된 `impl` 블록에 `K: Eq + Hash` 조건이 붙어 있기 때문입니다(11장, 12장). "메서드는 존재하지만 조건을 만족하지 않는다"는 메시지가 그 구조를 보여 줍니다. 부동소수점을 키로 써야 한다면 정수로 바꾸거나(예: 센트, 밀리미터), `total_cmp`로 순서를 정의한 뉴타입을 만들어 `BTreeMap`의 키로 씁니다.

### 실수 5(논리 오류): HashMap의 순회 순서에 기대기

```rust,ignore
let mut m = HashMap::new();
m.insert("b", 2);
m.insert("a", 1);
let keys: Vec<_> = m.keys().collect();
assert_eq!(keys, ["b", "a"]); // may pass today and fail tomorrow
```

이 테스트는 어떤 실행에서는 통과하고 어떤 실행에서는 실패합니다. 10.4절에서 설명한 대로 순회 순서는 실행마다 달라지기 때문입니다. 출력이나 테스트 결과가 순서에 의존한다면 정렬하거나 `BTreeMap`을 쓰십시오. "가끔 실패하는 테스트"의 흔한 원인 중 하나입니다.

## 10.8 설계 관점: 컬렉션 고르기

컬렉션 선택은 대부분 다음 표로 정리됩니다.

| 필요한 것 | 컬렉션 | 핵심 연산의 비용 |
|---|---|---|
| 순서 있는 목록, 끝에서 넣고 빼기 | `Vec<T>` | push/pop O(1)\*, 인덱스 O(1) |
| 양 끝에서 넣고 빼기(큐) | `VecDeque<T>` | 양 끝 O(1)\* |
| 키로 값 찾기 | `HashMap<K, V>` | 평균 O(1) |
| 키 순서 유지, 범위 조회 | `BTreeMap<K, V>` | O(log n) |
| 포함 여부, 중복 제거 | `HashSet<T>` | 평균 O(1) |
| 정렬된 집합 | `BTreeSet<T>` | O(log n) |
| 가장 큰(작은) 것 먼저 | `BinaryHeap<T>` | push/pop O(log n), peek O(1) |

\* 분할 상환 비용

**의심스러우면 `Vec`.** `Vec`은 메모리에 연속으로 놓여 캐시 효율이 가장 좋습니다. 원소가 수십 개 정도라면 `Vec`을 선형 탐색하는 것이 `HashMap`보다 빠른 경우도 흔합니다. 이론적인 복잡도만으로 고르지 말고, 데이터의 크기와 실제 연산 패턴을 생각하십시오. 정말 성능이 중요하다면 25장의 방법으로 측정하십시오.

**API는 구체적인 컬렉션보다 슬라이스와 이터레이터로.** 5장에서 `&Vec<T>` 대신 `&[T]`를 받으라고 했던 원칙이 여기에도 적용됩니다. 함수가 원소를 차례로 읽기만 한다면 16장의 이터레이터를 받으면 `Vec`, `VecDeque`, `HashSet` 어느 것이든 넘길 수 있습니다. 반환할 때도 내부 컬렉션을 그대로 노출하기보다 슬라이스나 이터레이터를 돌려주면 내부 표현을 나중에 바꿀 수 있습니다.

**컬렉션이 원소를 소유한다는 것을 설계에 반영하라.** 6장에서 본 것처럼, 오래 사는 컬렉션은 자기 원소를 소유해야 합니다. 원소끼리 서로를 가리켜야 하는 구조라면 5장의 설계 관점에서 말한 대로 참조 대신 인덱스나 키를 저장하는 방법을 먼저 고려하십시오.

## 요약

- `Vec<T>`는 포인터, 용량, 길이로 이루어지며 힙에 원소를 연속으로 둔다. 용량이 부족하면 재할당하며, `push`는 분할 상환 O(1)이다. 크기를 알면 `with_capacity`로 재할당을 없앤다.
- 정렬(`sort`, `sort_unstable`, `sort_by_key`), 중복 제거(`dedup`, 정렬 후), 탐색(`binary_search`), 범위 제거(`drain`) 등 많은 알고리즘이 슬라이스 메서드로 제공된다.
- `String`은 유효한 UTF-8인 `Vec<u8>`이다. `push_str`, `+`(왼쪽을 소비, 오른쪽은 `&str`), `format!`, `write!`로 이어 붙인다. 위치는 바이트 단위이며, 문자 단위로는 `chars`, `char_indices`를 쓴다.
- `HashMap`은 키와 값의 소유권을 가져간다. 엔트리 API로 "없으면 넣고 수정하기"를 한 번에 한다. 순회 순서는 정해져 있지 않다. 키는 `Eq + Hash`여야 한다.
- `BTreeMap`/`BTreeSet`은 정렬 순서와 범위 조회를, `HashSet`은 포함 여부와 집합 연산을, `VecDeque`는 양방향 큐를, `BinaryHeap`은 우선순위 큐를 제공한다.
- `Cow`는 빌린 값과 소유한 값을 함께 표현해, 수정이 필요한 경우에만 할당하게 해 준다.

## 퀴즈

**문제 1.** 다음 코드 뒤에 `v.len()`과 `v.capacity()`는 각각 얼마일까요?

```rust,ignore
let mut v: Vec<i32> = Vec::with_capacity(10);
v.extend([1, 2, 3]);
v.clear();
```

<details>
<summary>정답 보기</summary>

**길이 0, 용량 10**입니다. `clear`는 원소를 모두 해제하지만 할당된 버퍼는 그대로 둡니다.

</details>

**문제 2.** 다음 코드는 컴파일될까요? 컴파일된다면 마지막 줄에서 무엇이 출력될까요?

```rust,ignore
let a = String::from("x");
let b = String::from("y");
let c = a + &b;
println!("{c} {b}");
```

<details>
<summary>정답 보기</summary>

**컴파일되고 `xy y`를 출력합니다.** `a`는 `+`에 소비되었지만 `b`는 빌려졌을 뿐이므로 계속 쓸 수 있습니다. 마지막 줄에서 `a`를 쓰려 했다면 `E0382` 오류가 났을 것입니다.

</details>

**문제 3.** `vec![3, 1, 3, 2, 1].dedup()`을 실행한 결과는 무엇일까요? (`dedup`은 벡터를 제자리에서 바꿉니다.)

<details>
<summary>정답 보기</summary>

**`[3, 1, 3, 2, 1]`**, 즉 변화가 없습니다. `dedup`은 **연속된** 중복만 제거하는데, 이 벡터에는 연속된 중복이 없습니다. 모든 중복을 제거하려면 먼저 정렬하거나(`[1, 2, 3]`), 순서를 유지하려면 `HashSet`을 씁니다.

</details>

**문제 4.** 다음 중 작업 큐(앞에서 꺼내고 뒤에 넣음)로 가장 적합한 것은 무엇일까요?

1. `Vec`에서 `remove(0)`과 `push`
2. `VecDeque`에서 `pop_front`와 `push_back`
3. `BinaryHeap`
4. `HashSet`

<details>
<summary>정답 보기</summary>

**2번**입니다. `Vec::remove(0)`은 모든 원소를 앞으로 옮기므로 O(n)이지만, `VecDeque::pop_front`는 O(1)입니다. `BinaryHeap`은 넣은 순서가 아니라 크기 순서로 꺼내고, `HashSet`은 순서가 없습니다.

</details>

**문제 5.** 다음 코드 뒤에 `counts`에는 무엇이 들어 있을까요?

```rust,ignore
let mut counts: HashMap<char, u32> = HashMap::new();
for c in "hello".chars() {
    *counts.entry(c).or_insert(0) += 1;
}
```

<details>
<summary>정답 보기</summary>

**`h: 1, e: 1, l: 2, o: 1`** 입니다(순서는 정해져 있지 않음). `entry(c).or_insert(0)`은 처음 보는 문자에 0을 넣고 그 값의 가변 참조를 돌려주며, `+= 1`이 그 값을 늘립니다.

</details>

**문제 6.** `"héllo"`에서 `find('l')`의 결과는 무엇일까요?

<details>
<summary>정답 보기</summary>

**`Some(3)`** 입니다. `find`는 바이트 위치를 돌려주는데, `é`가 2바이트이므로 첫 번째 `l`은 0(`h`), 1~2(`é`) 다음인 3번 바이트에 있습니다. 문자 기준 위치(2)와 다르다는 점에 주의하십시오. 이 위치로 `&s[..3]`처럼 자르는 것은 안전합니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch10-collections/src/solutions.rs`에 있습니다.

### 연습 문제 1: 단어 빈도 상위 n개

텍스트에서 가장 자주 나오는 단어 n개를 `(단어, 횟수)`의 벡터로 돌려주는 `top_words(text: &str, n: usize) -> Vec<(String, usize)>`를 작성하십시오. 단어는 소문자로 바꾸고, 앞뒤의 문장 부호(`.`, `!`, `,` 등)를 떼어 냅니다. 횟수가 많은 순서로, 같으면 단어의 사전 순서로 정렬합니다.

<details>
<summary>정답 보기</summary>

```rust
use std::collections::HashMap;

fn top_words(text: &str, n: usize) -> Vec<(String, usize)> {
    let mut freq: HashMap<String, usize> = HashMap::new();
    for raw in text.split_whitespace() {
        let word = raw.trim_matches(|c: char| c.is_ascii_punctuation()).to_lowercase();
        if !word.is_empty() {
            *freq.entry(word).or_default() += 1;
        }
    }
    let mut pairs: Vec<(String, usize)> = freq.into_iter().collect();
    pairs.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    pairs.truncate(n);
    pairs
}
```

`to_lowercase`가 새 `String`을 만들므로 맵의 키는 `String`입니다. `into_iter()`로 맵을 소비해 쌍들의 소유권을 벡터로 옮긴 뒤 정렬합니다. `b.1.cmp(&a.1)`처럼 `b`와 `a`의 순서를 바꾸면 내림차순이 되고, `then_with`가 첫 기준이 같을 때의 두 번째 기준을 정합니다. 두 번째 기준이 없으면 같은 횟수의 단어들 순서가 `HashMap`의 순회 순서를 따라 실행마다 달라집니다. 10.7절 실수 5를 피하는 방법입니다.

</details>

### 연습 문제 2: 순서를 유지하며 중복 제거

문자열 슬라이스의 목록에서 처음 나온 순서를 유지하며 중복을 제거하는 `dedup_keep_order(items: &[&str]) -> Vec<String>`을 작성하십시오. `["b", "a", "b", "c", "a"]`는 `["b", "a", "c"]`가 되어야 합니다.

<details>
<summary>정답 보기</summary>

```rust
use std::collections::HashSet;

fn dedup_keep_order(items: &[&str]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for &item in items {
        if seen.insert(item) {
            out.push(item.to_string());
        }
    }
    out
}
```

`HashSet::insert`가 새로 넣었을 때만 `true`를 돌려준다는 성질을 이용했습니다. "처음 보는가?"를 확인하는 일과 "봤다"고 기록하는 일이 한 번의 호출로 끝납니다. 정렬 후 `dedup`하는 방식은 O(n log n)이고 순서를 잃지만, 이 방식은 평균 O(n)이고 순서를 유지합니다.

</details>

### 연습 문제 3: 애너그램 묶기

단어 목록을 받아 서로 애너그램(글자를 재배열해 만들 수 있는 단어)인 것끼리 묶어 돌려주는 `group_anagrams(words: &[&str]) -> Vec<Vec<String>>`을 작성하십시오. 결과가 항상 같도록 각 그룹 안의 단어와 그룹들을 모두 정렬하십시오.

**힌트**: 두 단어가 애너그램이라면 글자를 정렬한 결과가 같습니다.

<details>
<summary>정답 보기</summary>

```rust
use std::collections::HashMap;

fn group_anagrams(words: &[&str]) -> Vec<Vec<String>> {
    let mut groups: HashMap<Vec<char>, Vec<String>> = HashMap::new();
    for &w in words {
        let mut key: Vec<char> = w.chars().collect();
        key.sort_unstable();
        groups.entry(key).or_default().push(w.to_string());
    }
    let mut result: Vec<Vec<String>> = groups
        .into_values()
        .map(|mut g| {
            g.sort();
            g
        })
        .collect();
    result.sort();
    result
}
```

정렬된 글자 벡터를 키로 쓰는 것이 핵심입니다. `Vec<char>`는 `Eq`와 `Hash`를 구현하므로 맵의 키가 될 수 있습니다. `String`이 아니라 `Vec<char>`를 키로 쓴 것은 한글 같은 멀티바이트 문자도 올바르게 정렬하기 위해서입니다. 바이트를 정렬하면 UTF-8 문자가 깨질 수 있습니다.

`into_values()`는 맵을 소비해 값들의 소유권을 넘겨줍니다. 그룹 벡터 자체를 정렬할 수 있는 것은 `Vec<String>`이 `Ord`를 구현해 사전식으로 비교되기 때문입니다.

</details>

### 연습 문제 4 (도전): 평균, 중앙값, 최빈값

정수 슬라이스를 받아 평균, 중앙값, 최빈값을 담은 `Summary`를 돌려주는 `summarize(values: &[i32]) -> Option<Summary>`를 작성하십시오. 빈 슬라이스에는 `None`을 돌려줍니다. 원소 수가 짝수면 중앙값은 가운데 두 값의 평균입니다. 최빈값이 여럿이면 모두 오름차순으로 돌려줍니다. `[i32::MAX, i32::MAX]`의 평균도 오버플로 없이 계산해야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn summarize(values: &[i32]) -> Option<Summary> {
    if values.is_empty() {
        return None;
    }
    let sum: i64 = values.iter().map(|&v| i64::from(v)).sum();
    let mean = sum as f64 / values.len() as f64;

    let mut sorted = values.to_vec();
    sorted.sort_unstable();
    let mid = sorted.len() / 2;
    let median = if sorted.len() % 2 == 0 {
        (f64::from(sorted[mid - 1]) + f64::from(sorted[mid])) / 2.0
    } else {
        f64::from(sorted[mid])
    };

    let mut counts: HashMap<i32, usize> = HashMap::new();
    for &v in values {
        *counts.entry(v).or_default() += 1;
    }
    let max = counts.values().copied().max().unwrap_or(0);
    let mut modes: Vec<i32> = counts.into_iter().filter(|&(_, c)| c == max).map(|(v, _)| v).collect();
    modes.sort_unstable();

    Some(Summary { mean, median, modes })
}
```

세 값이 각각 다른 도구를 씁니다. 평균은 합계를 `i64`로 넓혀 오버플로를 막고(2장 연습 문제 2와 같은 원리), 중앙값은 `to_vec()`으로 **복사본**을 만들어 정렬합니다. 매개변수가 `&[i32]`이므로 원본을 정렬할 수 없고, 정렬할 수 있다고 해도 호출한 쪽의 데이터 순서를 몰래 바꾸는 것은 나쁜 설계입니다. 최빈값은 `HashMap`으로 횟수를 세고, 가장 큰 횟수를 가진 값들을 모읍니다.

빈 슬라이스에 `None`을 돌려주는 것은 9장의 원칙을 따른 것입니다. 빈 입력의 평균은 정의되지 않으므로, 0이나 NaN을 돌려주는 대신 타입으로 그 사실을 알립니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 8장 "Common Collections"
- `std::collections` 모듈 문서: 각 컬렉션의 성능 특성 표와 "언제 어떤 컬렉션을 쓸 것인가"에 대한 공식 안내
- `std::borrow::Cow` 문서
- Alexis Beingessner, "Learn Rust With Entirely Too Many Linked Lists": 연결 리스트를 Rust로 구현하며 소유권, `Box`, `Rc`, `unsafe`를 배우는 유명한 글. 17장과 27장을 읽은 뒤 도전해 보십시오.

다음 장에서는 제네릭을 다룹니다. `Vec<T>`, `Option<T>`, `HashMap<K, V>`의 `T`, `K`, `V`가 무엇인지, 그리고 그런 타입과 함수를 직접 만드는 방법을 배웁니다.
