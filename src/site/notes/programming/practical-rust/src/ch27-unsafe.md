---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch27-unsafe/","dg-note-properties":{}}
---


# 27장 unsafe Rust와 메모리 모델

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - `unsafe`가 허용하는 다섯 가지 일과, `unsafe`가 끄지 **않는** 검사를 구분할 수 있다.
> - 정의되지 않은 동작(UB)이 무엇이며 왜 "동작하는 것처럼 보이는" UB가 가장 위험한지 설명할 수 있다.
> - 원시 포인터를 만들고, 산술 연산하고, 안전하게 역참조할 수 있다.
> - `unsafe` 코드를 안전한 API로 감싸고, 그 안전성을 `// SAFETY:` 주석과 불변 조건으로 논증할 수 있다.
> - Rust의 별칭 규칙을 이해하고, 원시 포인터와 참조를 섞을 때의 위험을 설명할 수 있다.
> - `MaybeUninit`으로 초기화되지 않은 메모리를 올바르게 다룰 수 있다.
> - Miri와 디버그 빌드의 전제 조건 검사로 `unsafe` 코드를 검증하는 방법을 안다.
> - 2024 에디션에서 바뀐 `unsafe` 관련 규칙을 따를 수 있다.

5부에 들어섰습니다. 지금까지 우리는 컴파일러가 메모리 안전성을 보장하는 **안전한 Rust**만 썼습니다. 그런데 표준 라이브러리의 `Vec`, `String`, `Rc`, `Mutex`, 채널은 내부에서 원시 포인터와 직접적인 메모리 할당을 씁니다. 컴파일러가 안전성을 증명할 수 없는 코드를, 사람이 증명하고 `unsafe`로 표시한 뒤, 안전한 API로 감싼 것입니다.

이 장은 그 `unsafe`의 세계를 다룹니다. 목표는 `unsafe`를 자유롭게 쓰는 것이 아니라 **필요한 최소한으로, 올바르게** 쓰는 것입니다. `unsafe` 블록 하나는 "여기서는 내가 컴파일러 대신 책임진다"는 서명입니다. 그 책임이 무엇인지 정확히 알아야 서명할 수 있습니다.

이 장의 예제는 `code/ch27-unsafe`에 있으며, 크레이트 전체에 `#![deny(unsafe_op_in_unsafe_fn)]`를 켜고 모든 `unsafe` 블록에 왜 안전한지 설명하는 `// SAFETY:` 주석을 달았습니다.

## 27.1 unsafe가 허용하는 다섯 가지

`unsafe` 블록이나 `unsafe fn` 안에서만 할 수 있는 일은 정확히 다섯 가지입니다.

1. **원시 포인터를 역참조한다.**
2. **`unsafe` 함수나 메서드를 호출한다**(FFI 함수 포함).
3. **가변 정적 변수(`static mut`)에 접근하거나 수정한다.**
4. **`unsafe` 트레이트를 구현한다**(`unsafe impl Send for ...`).
5. **`union`의 필드를 읽는다.**

그 밖의 모든 것은 `unsafe` 안에서도 **똑같이 검사됩니다.** 차용 검사기는 여전히 참조를 검사하고, 타입 검사도 그대로이며, 범위 검사가 있는 인덱스(`v[i]`)도 여전히 범위를 검사합니다. `unsafe`는 컴파일러를 끄는 스위치가 아니라, 위의 다섯 가지 연산을 허용하는 좁은 문입니다.

`unsafe`라는 단어는 두 방향으로 쓰입니다.

- **`unsafe fn`, `unsafe trait`**: "이것을 쓰는 쪽이 지켜야 할 조건이 있다"는 **선언**입니다. 그 조건은 문서의 `# Safety` 절에 적습니다.
- **`unsafe { ... }`, `unsafe impl`**: "나는 그 조건을 확인했다"는 **서명**입니다. 왜 조건이 지켜지는지 `// SAFETY:` 주석에 적습니다.

이 구분은 2024 에디션에서 더 분명해졌습니다. `unsafe fn` 본문 안에서도 `unsafe` 연산마다 별도의 `unsafe` 블록이 필요하다는 린트(`unsafe_op_in_unsafe_fn`)가 기본으로 경고합니다(27.9절 실수 5). "이 함수를 쓰려면 조건이 필요하다"와 "이 줄은 안전하다"는 다른 주장이기 때문입니다.

## 27.2 정의되지 않은 동작

`unsafe` 코드의 책임은 한 문장으로 요약됩니다. **정의되지 않은 동작(undefined behavior, UB)을 일으키지 않는 것.** UB는 "이상한 결과가 나온다"가 아닙니다. 프로그램에 UB가 있으면 컴파일러는 **그 프로그램에 대해 아무것도 보장하지 않습니다.** 최적화는 UB가 일어나지 않는다고 **가정**하고 코드를 변형하므로, UB는 그 줄이 아니라 전혀 다른 곳에서, 다른 컴파일러 버전에서, 다른 최적화 수준에서 다른 모습으로 나타납니다.

Rust 참조 문서가 나열하는 UB의 주요 항목은 다음과 같습니다.

| UB | 예 |
|---|---|
| 매달린 포인터, 널 포인터, 정렬되지 않은 포인터를 역참조 | 해제된 메모리 읽기, `*(null as *const i32)` |
| 별칭 규칙 위반 | `&mut T`가 살아 있는 동안 같은 곳을 다른 경로로 읽거나 쓰기(27.5절) |
| 데이터 경쟁 | 두 스레드가 동기화 없이 같은 메모리에 접근, 하나 이상이 쓰기 |
| 유효하지 않은 값 만들기 | `bool`에 2, `char`에 서로게이트, 열거형에 없는 판별자, 널 참조, `&str`에 잘못된 UTF-8 |
| 초기화되지 않은 메모리 읽기 | 정수라도 UB(27.6절) |
| 범위를 벗어난 포인터 산술 | `ptr.add(n)`이 할당 범위 밖으로 나감 |
| 불변 데이터 수정 | 공유 참조 뒤의 값을 `UnsafeCell` 없이 수정 |
| `unsafe` 함수의 전제 조건 위반 | `get_unchecked`에 범위 밖 인덱스, `from_utf8_unchecked`에 잘못된 바이트 |

### 동작하는 것처럼 보이는 UB

UB의 가장 위험한 성질은 **대개 동작하는 것처럼 보인다**는 것입니다. 이 책의 작업 환경에서 실제로 실행해 본 세 가지 사례입니다.

```rust,ignore
// (1) 정렬되지 않은 포인터로 u32 읽기
let a = [1u8, 2, 3, 4, 5, 6, 7, 8];
let p = unsafe { a.as_ptr().add(1) } as *const u32;
let v = unsafe { std::ptr::read(p) };   // UB: u32는 4바이트 정렬이 필요
println!("{v}");                        // 디버그와 릴리스 모두 84148994를 출력했다
```

x86 프로세서는 정렬되지 않은 읽기를 하드웨어로 처리해 주므로 이 코드는 "그럴듯한" 값을 출력합니다. 같은 코드가 다른 CPU에서는 프로그램을 죽이고, 다른 최적화에서는 엉뚱한 값을 냅니다. 올바른 코드는 `ptr::read_unaligned`를 쓰는 것입니다.

```rust,ignore
// (2) 범위를 벗어난 get_unchecked
let v = vec![1, 2, 3];
let x = unsafe { *v.get_unchecked(5) };
```

```text
디버그 빌드:
thread 'main' panicked at src/main.rs:3:25:
unsafe precondition(s) violated: slice::get_unchecked requires that the index is within the slice
Aborted

릴리스 빌드:
Illegal instruction
```

Rust 1.78부터 디버그 빌드는 표준 라이브러리 `unsafe` 함수의 전제 조건 중 많은 것을 실행 시간에 검사하고, 위반하면 프로세스를 즉시 중단합니다(언와인딩하지 않습니다). 릴리스 빌드에서는 검사가 없고, 이번에는 최적화기가 "이 경로는 UB이므로 도달할 수 없다"고 판단해 그 자리에 **프로세스를 죽이는 명령**을 넣었습니다. 같은 코드가 다른 상황에서는 아무 값이나 읽어 계속 실행될 수도 있습니다.

```rust,ignore
// (3) 정렬되지 않은 포인터로 슬라이스 만들기
let a = [0u8; 16];
let p = a.as_ptr().wrapping_add(1) as *const u32;
let s: &[u32] = unsafe { std::slice::from_raw_parts(p, 2) };
```

```text
디버그 빌드:
unsafe precondition(s) violated: slice::from_raw_parts requires the pointer to be aligned and non-null, and the total size of the slice not to exceed `isize::MAX`
Aborted

릴리스 빌드:
2            (아무 일 없이 길이를 출력했다)
```

**릴리스 빌드에서 "잘 동작한다"는 것은 UB가 없다는 증거가 아닙니다.** 그래서 `unsafe` 코드는 반드시 디버그 빌드의 테스트와 Miri(27.7절)로 검증해야 합니다.

널 포인터처럼 컴파일 시간에 알 수 있는 일부 경우는 컴파일러가 바로 거부합니다.

```text
error: calling this function with a null pointer is undefined behavior, even if the result of the function is unused
 --> src/main.rs:3:30
  |
3 |     let s: &[u32] = unsafe { std::slice::from_raw_parts(p, 1) };
  |                              ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  |
note: null pointer originates from here
 --> src/main.rs:2:25
  |
2 |     let p: *const u32 = std::ptr::null();
  |                         ^^^^^^^^^^^^^^^^
  = note: `#[deny(invalid_null_arguments)]` on by default
```

## 27.3 원시 포인터

**예제 27-1** 원시 포인터 (`code/ch27-unsafe/examples/ex01_raw_pointers.rs`)

```rust
//! 예제 27-1: 원시 포인터.
//! 실행: cargo run -p ch27-unsafe --example ex01_raw_pointers

use std::ptr;

fn main() {
    let mut x = 10;

    // Creating raw pointers is safe; dereferencing them is not.
    let r1 = &raw const x; // Rust 1.82: a raw pointer without an intermediate reference
    let r2 = &raw mut x;
    unsafe {
        *r2 += 1;
        println!("*r1 = {}", *r1);
    }

    // Raw pointers may alias: two *mut to the same place are allowed to exist.
    let a = &raw mut x;
    let b = &raw mut x;
    unsafe {
        *a += 1;
        *b += 1;
    }
    println!("x = {x}");

    // Pointer arithmetic over an array
    let arr = [10u16, 20, 30, 40];
    let base = arr.as_ptr();
    let third = unsafe { *base.add(2) }; // add(n) moves by n * size_of::<u16>() bytes
    println!("third = {third}, byte distance = {}", unsafe { base.add(2).byte_offset_from(base) });

    // Null and dangling pointers are fine to hold, not to dereference.
    let null: *const i32 = ptr::null();
    println!("null.is_null() = {}", null.is_null());
    println!("as_ref on null = {:?}", unsafe { null.as_ref() }); // Option<&i32>: None

    // Addresses
    let addr = r1 as usize;
    println!("address is {}-byte aligned: {}", align_of::<i32>(), addr % align_of::<i32>() == 0);

    // ptr::read / ptr::write move values without running Drop on the destination.
    let mut slot = String::from("old");
    let taken = unsafe { ptr::read(&slot) }; // now two Strings own the same buffer...
    unsafe { ptr::write(&mut slot, String::from("new")) }; // ...so overwrite without dropping "old"
    println!("taken = {taken}, slot = {slot}");
}
```

```text
*r1 = 11
x = 13
third = 30, byte distance = 4
null.is_null() = true
as_ref on null = None
address is 4-byte aligned: true
taken = old, slot = new
```

원시 포인터 `*const T`와 `*mut T`는 참조와 달리 다음이 **허용됩니다.**

- 널이거나 매달려 있을 수 있습니다.
- 같은 곳을 가리키는 `*mut`가 여러 개 있을 수 있습니다(차용 규칙의 대상이 아님).
- 라이프타임이 없습니다.
- 자동으로 해제되지 않습니다.

대신 역참조할 때 **그 모든 것이 괜찮은지 프로그래머가 보장해야** 합니다. 포인터를 만드는 것은 안전하고, 역참조하는 것만 `unsafe`입니다.

**`&raw const x`, `&raw mut x`** (Rust 1.82)는 참조를 거치지 않고 원시 포인터를 만듭니다. `&x as *const _`는 먼저 참조를 만들었다가 변환하는데, 참조를 만드는 것 자체가 "이 값은 유효하고 정렬되어 있다"는 주장이므로, 정렬되지 않은 구조체 필드(`#[repr(packed)]`)나 초기화되지 않은 메모리에 대해서는 그 순간 UB가 됩니다. 원시 포인터가 목적이라면 `&raw`를 쓰십시오.

**포인터 산술**: `p.add(n)`은 `n * size_of::<T>()` 바이트만큼 이동합니다. 결과가 같은 할당(배열, 벡터 버퍼) 안이거나 바로 끝 다음이어야 하며, 그렇지 않으면 **포인터를 만드는 것만으로** UB입니다. 범위 밖으로 나갈 수 있는 계산에는 `wrapping_add`를 쓰고, 역참조하기 전에 범위를 확인합니다.

**`ptr::read`와 `ptr::write`** 는 값을 "비트 단위로" 옮깁니다. `read`는 원래 자리의 값을 그대로 둔 채 복사본을 만들므로, 예제처럼 같은 `String` 버퍼를 소유한 값이 둘이 됩니다. `write`는 대상 자리의 기존 값을 **해제하지 않고** 덮어씁니다. 둘을 짝지어 쓰면 소유권을 수동으로 옮길 수 있으며, 둘 중 하나만 쓰면 이중 해제나 누수가 생깁니다. 4장의 `mem::replace`와 `mem::take`가 이 두 연산을 안전하게 묶은 것입니다.

**`as_ref()`/`as_mut()`** 은 널이면 `None`, 아니면 `Some(&T)`를 돌려줍니다. 널 검사를 강제하므로 C 코드에서 받은 포인터를 다룰 때 유용합니다(30장). 널이 아닌 것이 보장되는 포인터는 `NonNull<T>`로 표현하며, 8장의 니치 최적화로 `Option<NonNull<T>>`가 포인터 하나 크기가 됩니다.

## 27.4 안전한 추상화 만들기

`unsafe`를 쓰는 올바른 방법은 **작은 `unsafe` 핵심을 안전한 API로 감싸는 것**입니다. 그 API를 쓰는 코드는 무엇을 하든(안전한 코드만으로는) UB를 일으킬 수 없어야 합니다. 이 성질을 **건전성(soundness)** 이라고 부릅니다.

**예제 27-2** unsafe를 안전한 API로 감싸기 (`code/ch27-unsafe/examples/ex02_safe_abstraction.rs`)

```rust
//! 예제 27-2: unsafe를 안전한 API로 감싸기.
//! 실행: cargo run -p ch27-unsafe --example ex02_safe_abstraction

/// Two mutable references to different elements of one slice.
/// The borrow checker cannot prove `i != j`, so safe code cannot express this.
fn get_two_mut<T>(s: &mut [T], i: usize, j: usize) -> Option<(&mut T, &mut T)> {
    if i == j || i >= s.len() || j >= s.len() {
        return None;
    }
    let p = s.as_mut_ptr();
    // SAFETY: i and j are in bounds and different, so the two references never overlap.
    // Both borrow from `s`, whose exclusive borrow lasts as long as the returned references.
    unsafe { Some((&mut *p.add(i), &mut *p.add(j))) }
}

/// The standard library's split_at_mut, written by hand.
fn my_split_at_mut<T>(s: &mut [T], mid: usize) -> (&mut [T], &mut [T]) {
    let len = s.len();
    assert!(mid <= len, "mid out of bounds");
    let p = s.as_mut_ptr();
    // SAFETY: [0, mid) and [mid, len) are in bounds and disjoint.
    unsafe { (std::slice::from_raw_parts_mut(p, mid), std::slice::from_raw_parts_mut(p.add(mid), len - mid)) }
}

fn main() {
    let mut v = vec![1, 2, 3, 4, 5];
    if let Some((a, b)) = get_two_mut(&mut v, 0, 4) {
        std::mem::swap(a, b);
    }
    println!("after swap: {v:?}");
    println!("same index -> {:?}", get_two_mut(&mut v, 2, 2).is_none());

    let (left, right) = my_split_at_mut(&mut v, 2);
    left[0] *= 10;
    right[0] *= 100;
    println!("after split: {v:?}");
    // In real code use the standard versions: split_at_mut, and (Rust 1.86+) get_disjoint_mut.
}
```

```text
after swap: [5, 2, 3, 4, 1]
same index -> true
after split: [50, 2, 300, 4, 1]
```

5장에서 같은 벡터의 두 원소를 동시에 가변으로 빌릴 수 없다고 했습니다. 컴파일러는 `i`와 `j`가 다른지 알 수 없기 때문입니다. `get_two_mut`는 **실행 시간에** `i != j`와 범위를 확인한 뒤, 원시 포인터로 두 참조를 만듭니다. 확인을 통과한 경우에만 `unsafe` 블록에 도달하므로, 이 함수를 어떤 인수로 호출해도 겹치는 가변 참조는 생기지 않습니다. 이것이 건전한 API입니다.

`// SAFETY:` 주석이 이 논증을 기록합니다. 좋은 SAFETY 주석은 다음 질문에 답합니다.

- `unsafe` 연산이 요구하는 전제 조건은 무엇인가?(포인터가 범위 안, 정렬됨, 별칭 없음 등)
- 그 조건이 **왜** 여기서 성립하는가?(바로 위의 검사, 타입의 불변 조건 등)

표준 라이브러리에는 이미 검증된 버전이 있습니다. `split_at_mut`은 `my_split_at_mut`과 같은 구현이고, Rust 1.86부터는 여러 원소를 한 번에 빌리는 `get_disjoint_mut`도 있습니다. **표준 라이브러리에 있는 것을 직접 `unsafe`로 다시 만들지 마십시오.** 연습 문제 1에서 `split_at_mut`만으로 `get_two_mut`를 `unsafe` 없이 만들어 봅니다.

### 불변 조건과 unsafe의 범위

연습 문제 4의 `MyVec<T>`는 표준 `Vec`의 핵심을 직접 구현합니다.

**목록 27-1** 직접 만드는 Vec (`code/ch27-unsafe/src/my_vec.rs`)

```rust,ignore
//! 연습 문제 4(도전): 직접 만드는 Vec. 할당, 재할당, 해제, Drop을 손으로 관리한다.

use std::alloc::{self, Layout};
use std::marker::PhantomData;
use std::ptr::{self, NonNull};

/// 불변 조건:
/// 1. `cap == 0`이면 `ptr`은 dangling이고 아무것도 할당되지 않았다.
/// 2. `cap > 0`이면 `ptr`은 `Layout::array::<T>(cap)`으로 할당된 메모리를 가리킨다.
/// 3. 앞의 `len`개 원소는 초기화되어 있고, 나머지 `cap - len`개는 초기화되지 않았다.
/// 4. `len <= cap`.
pub struct MyVec<T> {
    ptr: NonNull<T>,
    cap: usize,
    len: usize,
    _owns: PhantomData<T>, // we own T values: drop check and auto traits follow T
}

// SAFETY: MyVec<T> owns its elements exactly like Vec<T>; sending or sharing it is as safe
// as sending or sharing the Ts themselves.
unsafe impl<T: Send> Send for MyVec<T> {}
// SAFETY: see above; &MyVec<T> only gives out &T.
unsafe impl<T: Sync> Sync for MyVec<T> {}

impl<T> MyVec<T> {
    pub const fn new() -> Self {
        assert!(size_of::<T>() != 0, "zero-sized types are not supported in this example");
        MyVec { ptr: NonNull::dangling(), cap: 0, len: 0, _owns: PhantomData }
    }

    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn capacity(&self) -> usize {
        self.cap
    }

    fn grow(&mut self) {
        let new_cap = if self.cap == 0 { 4 } else { self.cap * 2 };
        let new_layout = Layout::array::<T>(new_cap).expect("capacity overflow");
        assert!(new_layout.size() <= isize::MAX as usize, "allocation too large");
        let new_ptr = if self.cap == 0 {
            // SAFETY: new_layout has a non-zero size (T is not zero-sized, new_cap > 0).
            unsafe { alloc::alloc(new_layout) }
        } else {
            let old_layout = Layout::array::<T>(self.cap).unwrap();
            // SAFETY: ptr was allocated with old_layout (invariant 2); new size is non-zero.
            unsafe { alloc::realloc(self.ptr.as_ptr().cast(), old_layout, new_layout.size()) }
        };
        self.ptr = match NonNull::new(new_ptr.cast::<T>()) {
            Some(p) => p,
            None => alloc::handle_alloc_error(new_layout),
        };
        self.cap = new_cap;
    }

    pub fn push(&mut self, value: T) {
        if self.len == self.cap {
            self.grow();
        }
        // SAFETY: len < cap after growing, so the slot is inside the allocation and
        // uninitialized (invariant 3); write does not drop the old (garbage) contents.
        unsafe { ptr::write(self.ptr.as_ptr().add(self.len), value) };
        self.len += 1;
    }

    pub fn pop(&mut self) -> Option<T> {
        if self.len == 0 {
            return None;
        }
        self.len -= 1;
        // SAFETY: the element at the old last index was initialized; after decrementing
        // len it is considered uninitialized, so reading moves it out exactly once.
        Some(unsafe { ptr::read(self.ptr.as_ptr().add(self.len)) })
    }

    pub fn as_slice(&self) -> &[T] {
        // SAFETY: the first len elements are initialized (invariant 3); ptr is non-null and
        // aligned even when cap == 0 (dangling is fine for len == 0).
        unsafe { std::slice::from_raw_parts(self.ptr.as_ptr(), self.len) }
    }

    pub fn as_mut_slice(&mut self) -> &mut [T] {
        // SAFETY: as above, and &mut self guarantees exclusive access.
        unsafe { std::slice::from_raw_parts_mut(self.ptr.as_ptr(), self.len) }
    }
}

impl<T> Default for MyVec<T> {
    fn default() -> Self {
        Self::new()
    }
}

impl<T> std::ops::Deref for MyVec<T> {
    type Target = [T];
    fn deref(&self) -> &[T] {
        self.as_slice()
    }
}

impl<T> std::ops::DerefMut for MyVec<T> {
    fn deref_mut(&mut self) -> &mut [T] {
        self.as_mut_slice()
    }
}

impl<T> Drop for MyVec<T> {
    fn drop(&mut self) {
        // Drop every initialized element first...
        // SAFETY: the first len elements are initialized and dropped exactly once here.
        unsafe { ptr::drop_in_place(self.as_mut_slice()) };
        // ...then free the buffer.
        if self.cap > 0 {
            let layout = Layout::array::<T>(self.cap).unwrap();
            // SAFETY: allocated with exactly this layout (invariant 2).
            unsafe { alloc::dealloc(self.ptr.as_ptr().cast(), layout) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::rc::Rc;

    #[test]
    fn push_pop_index() {
        let mut v = MyVec::new();
        for i in 0..100 {
            v.push(i);
        }
        assert_eq!(v.len(), 100);
        assert!(v.capacity() >= 100);
        assert_eq!(v[42], 42); // through Deref<Target = [T]>
        v[0] = -1;
        assert_eq!(v.iter().take(2).copied().collect::<Vec<_>>(), [-1, 1]);
        assert_eq!(v.pop(), Some(99));
        assert_eq!(v.len(), 99);
    }

    #[test]
    fn owns_and_drops_heap_values() {
        let mut v = MyVec::new();
        for w in ["a", "bb", "ccc", "dddd", "eeeee"] {
            v.push(w.to_string()); // forces a reallocation after 4
        }
        assert_eq!(v.pop().as_deref(), Some("eeeee"));
        assert_eq!(v.join(","), "a,bb,ccc,dddd");
    }

    struct DropCounter(Rc<Cell<u32>>);
    impl Drop for DropCounter {
        fn drop(&mut self) {
            self.0.set(self.0.get() + 1);
        }
    }

    #[test]
    fn every_element_is_dropped_exactly_once() {
        let drops = Rc::new(Cell::new(0));
        {
            let mut v = MyVec::new();
            for _ in 0..10 {
                v.push(DropCounter(Rc::clone(&drops)));
            }
            drop(v.pop()); // one dropped here
            assert_eq!(drops.get(), 1);
        } // nine dropped by MyVec::drop
        assert_eq!(drops.get(), 10);
    }

    #[test]
    fn empty_vec_never_allocates() {
        let v: MyVec<u64> = MyVec::new();
        assert_eq!((v.len(), v.capacity()), (0, 0));
        assert!(v.as_slice().is_empty());
    }
}
```

구조체 정의 위의 주석에 적힌 네 가지 **불변 조건**이 이 타입의 안전성을 떠받칩니다. 모든 `unsafe` 블록의 SAFETY 주석은 이 불변 조건을 근거로 들고, 모든 메서드는 불변 조건을 깨지 않고 끝나야 합니다.

여기서 중요한 사실이 있습니다. **`unsafe` 블록의 안전성은 그 블록 밖의 코드에도 의존합니다.** `push`의 `ptr::write`가 안전한 것은 `len < cap`이기 때문이고, 그것을 보장하는 것은 `unsafe`가 아닌 평범한 코드 `if self.len == self.cap { self.grow(); }`입니다. 만약 누군가 `pub fn set_len(&mut self, n: usize) { self.len = n; }`이라는 **`unsafe`가 전혀 없는** 메서드를 추가하면, `as_slice`가 초기화되지 않은 메모리를 읽는 UB가 가능해집니다. 그래서 **`unsafe`의 경계는 블록이 아니라 모듈입니다.** 필드를 비공개로 두어(7장, 19장) 같은 모듈의 코드만 불변 조건을 건드릴 수 있게 하고, 그 모듈 전체를 신중하게 검토해야 합니다. 표준 `Vec::set_len`이 `unsafe fn`인 이유가 이것입니다.

몇 가지 세부 사항을 짚어 둡니다.

- **`NonNull<T>`와 `PhantomData<T>`**: 원시 포인터만 있으면 컴파일러는 `MyVec<T>`가 `T`를 소유한다는 것을 모릅니다. `PhantomData<T>`(22장)가 "`T`를 소유한다"고 알려, 해제 검사(drop check)와 자동 트레이트가 `T`를 따르게 합니다.
- **`unsafe impl Send/Sync`**: 원시 포인터는 `Send`도 `Sync`도 아니므로(18장) 자동 구현되지 않습니다. `Vec`처럼 `T`가 그렇다면 그렇다고 직접 약속합니다. 이것이 27.1절의 네 번째 `unsafe` 연산입니다.
- **할당과 해제의 짝**: `alloc`, `realloc`, `dealloc`은 같은 `Layout`으로 짝을 맞춰야 합니다. 할당이 실패하면 `handle_alloc_error`로 중단합니다.
- **`Drop`의 순서**: 원소들을 먼저 `drop_in_place`로 해제한 뒤 버퍼를 해제합니다. 순서가 바뀌면 해제된 메모리의 원소를 해제하게 됩니다.
- **크기가 0인 타입**: `Layout::array::<()>(n)`은 크기가 0이고, 크기 0의 할당은 UB이므로 이 예제는 `new`에서 거부합니다. 표준 `Vec`은 이 경우를 따로 처리합니다.

테스트 `every_element_is_dropped_exactly_once`는 `Drop`이 정확히 한 번씩 호출되는지 셉니다. 이중 해제나 누수는 이런 테스트로 잡을 수 있지만, 해제 후 사용이나 별칭 위반은 테스트가 통과해도 숨어 있을 수 있습니다. 그것이 27.7절의 Miri가 필요한 이유입니다.

## 27.5 별칭 규칙

5장의 "공유 XOR 가변" 규칙은 안전한 코드의 편의를 위한 것만이 아닙니다. 컴파일러는 이 규칙을 **최적화의 근거**로 씁니다. `&mut T`가 살아 있는 동안에는 다른 누구도 그 값을 읽거나 쓰지 않는다고 가정하므로, 값을 레지스터에 두고 메모리에서 다시 읽지 않는 식의 최적화를 합니다.

그래서 원시 포인터를 쓰는 `unsafe` 코드도 **참조가 관련된 순간부터는** 이 규칙을 지켜야 합니다.

```rust,ignore
let mut x = 0;
let p = &raw mut x;
let r = &mut x;          // r: an exclusive reference to x
unsafe { *p = 1; }       // UB: writes to x through another path while r is alive
*r += 1;
```

`r`이 살아 있는 동안 `p`로 `x`를 쓰면, 컴파일러가 `r`에 대해 가정한 배타성이 깨집니다. 원시 포인터끼리는 자유롭게 별칭을 가질 수 있지만(예제 27-1의 `a`와 `b`), 참조와 원시 포인터를 섞을 때는 **참조의 수명 동안 다른 경로로 접근하지 않아야** 합니다.

이 규칙을 정확하게 정의하려는 연구 모델이 **Stacked Borrows**와 그 후속인 **Tree Borrows**입니다. 각 메모리 위치에 "누가 접근 권한을 가지고 있는가"를 스택이나 트리로 기록하고, 새 참조를 만들거나 접근할 때마다 그 구조를 갱신하며, 권한이 없는 접근을 UB로 판정합니다. 이 모델은 아직 Rust의 공식 규칙으로 확정되지 않았지만, Miri가 이 모델로 코드를 검사하므로 사실상의 기준 역할을 합니다.

실무에서 지킬 원칙은 다음과 같습니다.

- **원시 포인터로 작업하는 구간에서는 원시 포인터만 쓰십시오.** 중간에 `&mut`를 만들었다가 버렸다가 하지 마십시오.
- **참조는 짧게 만드십시오.** 원시 포인터에서 참조를 만들었다면 그 참조를 쓰는 동안에는 다른 경로로 접근하지 않습니다.
- **공유 참조 뒤의 값을 바꾸려면 `UnsafeCell`** 을 쓰십시오. 17장의 `Cell`, `RefCell`, 18장의 `Mutex`, 원자적 타입이 모두 내부에서 `UnsafeCell`을 씁니다. 이것이 `&T`를 통해 값을 바꿔도 되는 **유일한** 합법적인 방법입니다.

## 27.6 MaybeUninit과 초기화

Rust의 모든 값은 항상 유효해야 합니다. 그런데 큰 배열을 원소별로 초기화하거나, C 함수가 채워 줄 버퍼를 준비하거나, 직접 만든 컬렉션의 빈 칸을 표현하려면 **아직 초기화되지 않은 메모리**를 다뤄야 합니다.

**예제 27-3** MaybeUninit과 초기화 (`code/ch27-unsafe/examples/ex03_maybeuninit.rs`)

```rust
//! 예제 27-3: MaybeUninit과 초기화.
//! 실행: cargo run -p ch27-unsafe --example ex03_maybeuninit

use std::mem::MaybeUninit;

#[derive(Debug)]
struct Sensor {
    id: u32,
    name: String,
}

/// Build an array element by element without a placeholder value.
fn make_sensors() -> [Sensor; 3] {
    let mut arr: [MaybeUninit<Sensor>; 3] = [const { MaybeUninit::uninit() }; 3];
    for (i, slot) in arr.iter_mut().enumerate() {
        slot.write(Sensor { id: i as u32, name: format!("sensor-{i}") });
    }
    // SAFETY: every element was written above. MaybeUninit<T> has the same layout as T.
    unsafe { std::mem::transmute::<[MaybeUninit<Sensor>; 3], [Sensor; 3]>(arr) }
}

fn main() {
    println!("{:?}", make_sensors());

    // The safe alternative is almost always better:
    let safe: [Sensor; 3] = std::array::from_fn(|i| Sensor { id: i as u32 + 10, name: format!("s{i}") });
    println!("{:?}", safe.iter().map(|s| (s.id, s.name.as_str())).collect::<Vec<_>>());

    // Reading uninitialized memory is UB even for integers; MaybeUninit makes that explicit.
    let mut x = MaybeUninit::<u64>::uninit();
    x.write(42);
    let value = unsafe { x.assume_init() }; // fine: written first
    println!("value = {value}");
}
```

```text
[Sensor { id: 0, name: "sensor-0" }, Sensor { id: 1, name: "sensor-1" }, Sensor { id: 2, name: "sensor-2" }]
[(10, "s0"), (11, "s1"), (12, "s2")]
value = 42
```

`MaybeUninit<T>`는 "`T`일 수도 있고 아직 아무것도 아닐 수도 있는" 메모리입니다. 크기와 정렬은 `T`와 같지만, 컴파일러는 그 안이 유효한 `T`라고 가정하지 않습니다.

- `MaybeUninit::uninit()`으로 만들고, `write(value)`로 채웁니다. `write`는 기존 내용을 해제하지 않습니다(기존 내용은 없으니까요).
- 채운 것이 확실해진 뒤에 `assume_init()`(값을 꺼냄), `assume_init_read()`(복사본을 읽음), `assume_init_drop()`(제자리에서 해제)으로 씁니다. 채우지 않은 것에 이것들을 쓰면 UB입니다.
- **정수라도 초기화되지 않은 값을 읽는 것은 UB입니다.** C에서는 "쓰레기 값"일 뿐이지만, Rust(와 LLVM)에서 초기화되지 않은 메모리는 어떤 고정된 값도 아닌 특별한 상태로 취급되어, 최적화가 예측할 수 없는 결과를 냅니다.

예제의 `make_sensors`는 배열 전체를 채운 뒤 `transmute`로 `[MaybeUninit<Sensor>; 3]`을 `[Sensor; 3]`으로 바꿉니다. 그러나 바로 아래의 `std::array::from_fn`이 같은 일을 **`unsafe` 없이** 합니다. 이 장의 거의 모든 예제가 그렇듯이, 안전한 대안이 있으면 그것을 쓰십시오. 연습 문제 3의 `ArrayStack`은 안전한 대안이 없는 경우, 즉 일부 칸만 채워진 고정 용량 컨테이너를 `MaybeUninit`으로 구현합니다.

### 비트 다시 해석하기

**예제 27-4** 비트 다시 해석하기: transmute 대신 안전한 API (`code/ch27-unsafe/examples/ex04_bits.rs`)

```rust
//! 예제 27-4: 비트 다시 해석하기 - transmute 대신 안전한 API.
//! 실행: cargo run -p ch27-unsafe --example ex04_bits

#[repr(C)]
union IntOrFloat {
    i: u32,
    f: f32,
}

fn main() {
    let f = 1.0f32;

    // Safe and explicit: prefer these.
    println!("to_bits:   {:#010x}", f.to_bits());
    println!("from_bits: {}", f32::from_bits(0x4049_0fdb));
    println!("to_le_bytes: {:?}", 258u32.to_le_bytes());

    // The same thing with transmute: compiles, but checks only that the sizes match.
    // Recent compilers even warn here and suggest to_bits (lint `unnecessary_transmutes`).
    #[allow(unknown_lints, unnecessary_transmutes)]
    let bits: u32 = unsafe { std::mem::transmute(f) };
    println!("transmute: {bits:#010x}");

    // A union field read is unsafe: the compiler cannot know which field was written last.
    let u = IntOrFloat { f: 1.0 };
    println!("union read: {:#010x}", unsafe { u.i });
}
```

```text
to_bits:   0x3f800000
from_bits: 3.1415927
to_le_bytes: [2, 1, 0, 0]
transmute: 0x3f800000
union read: 0x3f800000
```

`mem::transmute`는 한 타입의 비트를 다른 타입으로 그대로 다시 해석하며, 컴파일러는 두 타입의 크기가 같은지만 확인합니다. 그 결과가 유효한 값인지(예: `u8`의 2를 `bool`로)는 전혀 확인하지 않습니다. 대부분의 경우 더 좁고 안전한 대안이 있습니다.

| 하려는 일 | 안전한 대안 |
|---|---|
| 부동소수점의 비트 | `f32::to_bits`, `f32::from_bits` |
| 정수와 바이트 배열 | `to_le_bytes`, `from_be_bytes` 등 |
| 포인터 타입 바꾸기 | `ptr.cast::<U>()` |
| 참조의 라이프타임 늘리기 | 없음. 설계를 바꿀 것(13장) |
| 바이트 슬라이스를 구조체로 | `bytemuck`, `zerocopy` 크레이트 |

최근 컴파일러는 이런 경우에 `unnecessary_transmutes` 경고를 내며 대안을 제안합니다. 예제에서는 비교를 위해 일부러 경고를 껐습니다. `union`의 필드를 읽는 것도 `unsafe`입니다(27.1절의 다섯 번째). 마지막으로 쓴 필드가 무엇인지 컴파일러가 추적하지 않기 때문입니다. 주로 C와 메모리 배치를 맞출 때(30장) 씁니다.

## 27.7 검증 도구: Miri와 디버그 검사

`unsafe` 코드의 UB는 테스트가 통과해도 숨어 있을 수 있습니다(27.2절). 그래서 전용 도구가 필요합니다.

**Miri**는 Rust의 중간 표현(MIR)을 한 명령씩 해석하며 실행하는 인터프리터로, 실행 중에 일어나는 UB를 대부분 탐지합니다. 해제 후 사용, 범위 밖 접근, 정렬 위반, 초기화되지 않은 메모리 읽기, 유효하지 않은 값, 데이터 경쟁, 그리고 27.5절의 별칭 규칙 위반(Stacked Borrows 또는 Tree Borrows 모델)을 찾습니다. 나이틀리 툴체인에서 다음과 같이 씁니다.

```text
rustup +nightly component add miri
cargo +nightly miri test                   # run the test suite under Miri
MIRIFLAGS="-Zmiri-tree-borrows" cargo +nightly miri test
```

Miri는 실제 실행보다 수십~수백 배 느리므로 작은 테스트에 씁니다. 그리고 **실행된 경로의 UB만** 찾으므로, 테스트가 위험한 경로를 지나가야 합니다. `unsafe` 코드를 가진 크레이트라면 CI에서 Miri로 테스트를 돌리는 것이 표준적인 관행입니다.

> **참고**: 이 책의 검증 환경에는 나이틀리 툴체인을 설치할 수 없어 Miri를 실행하지 못했습니다. 그래서 이 장에는 Miri의 출력을 싣지 않았습니다. 대신 이 장의 모든 `unsafe` 코드는 디버그 빌드의 전제 조건 검사가 켜진 상태에서 테스트되었고, `Drop` 횟수를 세는 테스트로 이중 해제와 누수를 확인했습니다. 이 장의 코드를 가져다 쓴다면 `cargo +nightly miri test -p ch27-unsafe`를 먼저 실행해 보기를 권합니다.

Miri 외의 도구들도 있습니다.

- **디버그 빌드의 전제 조건 검사**(27.2절): 표준 라이브러리 `unsafe` 함수의 전제 조건을 실행 시간에 검사합니다. 별도의 설정이 필요 없으므로 **`unsafe` 코드의 테스트는 반드시 디버그 빌드로도 실행**하십시오.
- **새니타이저**: `-Zsanitizer=address`(AddressSanitizer), `thread`(ThreadSanitizer) 등으로 실제 실행 속도에 가깝게 메모리 오류와 데이터 경쟁을 찾습니다. 나이틀리가 필요하며, FFI 경계(30장)처럼 Miri가 들어갈 수 없는 곳에 유용합니다.
- **loom**: 동시성 코드의 가능한 실행 순서를 모두 탐색합니다(31장).
- **cargo-geiger**: 의존성 트리의 `unsafe` 사용량을 보여 줍니다.

## 27.8 2024 에디션의 unsafe 변경

2024 에디션은 `unsafe`가 어디에 있는지 더 분명하게 드러내도록 몇 가지 규칙을 바꿨습니다. 이 책은 2024 에디션을 쓰므로 모두 적용됩니다.

| 변경 | 이전 | 2024 |
|---|---|---|
| `unsafe fn` 본문 | 본문 전체가 암묵적으로 `unsafe` | 연산마다 `unsafe { }` 필요(경고) |
| `extern` 블록 | `extern "C" { ... }` | `unsafe extern "C" { ... }` |
| 위험한 속성 | `#[no_mangle]`, `#[export_name]`, `#[link_section]` | `#[unsafe(no_mangle)]` 등 |
| `static mut` 참조 | `&COUNTER`가 경고 | `&COUNTER`가 오류. `&raw const`나 원자적 타입 사용 |
| `std::env::set_var` | 안전한 함수 | `unsafe fn`(멀티스레드에서 데이터 경쟁 가능) |

`extern` 블록에 `unsafe`가 필요한 이유는, 그 블록에 적은 C 함수의 시그니처가 실제 C 함수와 맞는지를 **선언하는 쪽이 책임지기** 때문입니다. 시그니처가 틀리면 호출하는 순간 UB입니다. 블록 안의 개별 함수에는 `safe fn`이라고 표시해 안전하게 호출할 수 있게 할 수도 있습니다(30장).

`static mut`는 사실상 쓰지 말아야 할 기능이 되었습니다. 여러 스레드에서 접근하면 데이터 경쟁이고, 한 스레드에서도 참조를 만들면 쉽게 별칭 규칙을 어깁니다. 전역 카운터라면 `AtomicU64`, 전역 설정이라면 `OnceLock`/`LazyLock`(17장), 전역 상태라면 `Mutex`를 쓰십시오.

## 27.9 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch27-unsafe/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: unsafe 블록 없이 원시 포인터 역참조 (E0133)

```rust,compile_fail
fn main() {
    let x = 5;
    let p = &x as *const i32;
    println!("{}", *p);
}
```

```text
error[E0133]: dereference of raw pointer is unsafe and requires unsafe block
 --> src/main.rs:4:20
  |
4 |     println!("{}", *p);
  |                    ^^ dereference of raw pointer
  |
  = note: raw pointers may be null, dangling or unaligned; they can violate aliasing rules and cause data races: all of these are undefined behavior
```

`note`가 원시 포인터 역참조의 위험을 정확히 나열합니다. `unsafe { *p }`로 감싸기 전에, 그 다섯 가지 위험이 왜 여기서는 없는지 SAFETY 주석으로 적을 수 있는지 먼저 확인하십시오. 적을 수 없다면 원시 포인터가 아니라 참조를 써야 하는 코드입니다.

### 실수 2: 가변 정적 변수의 참조 만들기

```rust,compile_fail
static mut COUNTER: u32 = 0;

fn main() {
    let r = unsafe { &COUNTER };
    println!("{r}");
}
```

```text
error: creating a shared reference to mutable static
 --> src/main.rs:4:22
  |
4 |     let r = unsafe { &COUNTER };
  |                      ^^^^^^^^ shared reference to mutable static
  |
  = note: shared references to mutable statics are dangerous; it's undefined behavior if the static is mutated or if a mutable reference is created for it while the shared reference lives
  = note: `#[deny(static_mut_refs)]` (part of `#[deny(rust_2024_compatibility)]`) on by default
help: use `&raw const` instead to create a raw pointer
  |
4 |     let r = unsafe { &raw const COUNTER };
  |                       +++++++++
```

2024 에디션에서는 오류입니다. 흥미롭게도 `unsafe { COUNTER += 1 }`이나 값을 복사하는 `unsafe { COUNTER }`는 참조를 만들지 않으므로 허용됩니다. 그래도 컴파일러의 제안대로 `&raw const`로 바꾸기보다, 27.8절의 대안(`AtomicU32` 등)으로 `static mut` 자체를 없애십시오.

### 실수 3: unsafe 없는 extern 블록 (2024)

```rust,compile_fail
extern "C" {
    fn abs(x: i32) -> i32;
}
# fn main() {}
```

```text
error: extern blocks must be unsafe
 --> src/lib.rs:1:1
  |
1 | / extern "C" {
2 | |     fn abs(x: i32) -> i32;
3 | | }
  | |_^
```

`unsafe extern "C" { ... }`로 고칩니다. 이전 에디션의 코드를 옮길 때 가장 자주 만나는 오류입니다. `cargo fix --edition`이 자동으로 고쳐 줍니다.

### 실수 4: unsafe(...) 없는 no_mangle (2024)

```rust,compile_fail
#[no_mangle]
pub extern "C" fn add(a: i32, b: i32) -> i32 { a + b }
# fn main() {}
```

```text
error: unsafe attribute used without unsafe
 --> src/lib.rs:1:3
  |
1 | #[no_mangle]
  |   ^^^^^^^^^ usage of unsafe attribute
  |
help: wrap the attribute in `unsafe(...)`
  |
1 | #[unsafe(no_mangle)]
  |   +++++++         +
```

`no_mangle`이 위험한 이유는, 같은 이름의 기호가 프로그램에 둘 있으면 링커가 하나를 골라 다른 쪽 호출이 엉뚱한 함수로 가는 UB가 생기기 때문입니다. 30장에서 Rust 함수를 C에 공개할 때 씁니다.

### 실수 5: unsafe fn 안에서 unsafe 연산을 그냥 씀

```rust,ignore
pub unsafe fn read_first(p: *const u8) -> u8 {
    *p
}
```

```text
warning[E0133]: dereference of raw pointer is unsafe and requires unsafe block
 --> src/lib.rs:2:5
  |
2 |     *p
  |     ^^ dereference of raw pointer
  |
note: an unsafe function restricts its caller, but its body is safe by default
 --> src/lib.rs:1:1
  |
1 | pub unsafe fn read_first(p: *const u8) -> u8 {
  | ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  = note: `#[warn(unsafe_op_in_unsafe_fn)]` (part of `#[warn(rust_2024_compatibility)]`) on by default
```

`note`의 한 문장이 27.1절의 구분을 요약합니다. "`unsafe` 함수는 호출하는 쪽을 제한할 뿐, 본문은 기본적으로 안전하다." 본문의 `unsafe` 연산도 `unsafe { }`로 감싸고 SAFETY 주석을 다십시오. 이 장의 크레이트처럼 `#![deny(unsafe_op_in_unsafe_fn)]`로 오류로 승격하는 것을 권합니다.

### 실수 6(논리 오류): 안전한 코드가 깨뜨리는 불변 조건

```rust,ignore
impl<T> MyVec<T> {
    // No `unsafe` anywhere, and still unsound:
    pub fn set_len(&mut self, len: usize) {
        self.len = len;
    }
}
```

27.4절에서 설명한 대로, 이 메서드는 `unsafe`를 쓰지 않지만 `as_slice`의 SAFETY 논증이 기대는 불변 조건("앞의 `len`개는 초기화되어 있다")을 깨뜨립니다. 사용자는 안전한 코드만으로 `v.set_len(100); v[50]`처럼 초기화되지 않은 메모리를 읽을 수 있게 됩니다. 이런 메서드는 `pub unsafe fn`이어야 하고, `# Safety` 절에 조건을 적어야 합니다. **불변 조건을 바꿀 수 있는 모든 공개 API는 `unsafe`의 일부입니다.**

## 27.10 설계 관점: unsafe는 최소한으로, 증명은 최대한으로

**먼저 안전한 방법을 찾으십시오.** 이 장의 예제 대부분에는 안전한 대안이 있었습니다. `split_at_mut`, `get_disjoint_mut`, `array::from_fn`, `to_bits`, `mem::replace`. 성능 때문에 `unsafe`가 필요하다고 생각된다면 25장의 방법으로 먼저 측정하십시오. 범위 검사 하나를 없애기 위한 `get_unchecked`는 대개 이터레이터로 바꾸는 것만으로 같은 효과를 냅니다(16장).

**`unsafe`가 필요한 곳은 정해져 있습니다.** 다른 언어와의 경계(30장), 새로운 자료 구조나 동기화 프리미티브의 핵심(31장, 32장), 하드웨어 접근(부록 A), 그리고 측정으로 증명된 성능 병목입니다.

**작게 감싸고, 모듈로 격리하십시오.** `unsafe` 코드는 작은 모듈 하나에 모으고, 필드를 비공개로 두고, 불변 조건을 문서로 적고, 안전한 API만 공개하십시오. 그러면 검토할 범위가 그 모듈로 한정됩니다.

**모든 `unsafe`에 증명을 남기십시오.** `unsafe fn`에는 `# Safety` 절을, `unsafe` 블록에는 `// SAFETY:` 주석을 다십시오. Clippy의 `undocumented_unsafe_blocks` 린트가 이것을 강제합니다. 증명을 적을 수 없다면 그 코드는 아직 준비되지 않은 것입니다.

**도구로 검증하십시오.** 디버그 빌드의 테스트, `Drop` 횟수를 세는 테스트, 그리고 Miri. `unsafe` 코드에 대해서는 "테스트가 통과했다"가 "올바르다"를 뜻하지 않습니다.

## 요약

- `unsafe`는 다섯 가지 연산(원시 포인터 역참조, `unsafe` 함수 호출, `static mut` 접근, `unsafe` 트레이트 구현, `union` 필드 읽기)만 허용한다. 다른 검사는 그대로다. `unsafe fn`/`unsafe trait`은 조건의 선언이고, `unsafe { }`/`unsafe impl`은 조건을 확인했다는 서명이다.
- UB가 있는 프로그램에 대해 컴파일러는 아무것도 보장하지 않는다. UB는 대개 동작하는 것처럼 보이며, 디버그와 릴리스, 다른 CPU에서 다르게 나타난다. 디버그 빌드는 표준 라이브러리 `unsafe` 함수의 많은 전제 조건을 검사한다.
- 원시 포인터는 널, 매달림, 별칭이 허용되며 역참조만 `unsafe`다. `&raw const`/`&raw mut`로 참조 없이 만들고, `add`는 할당 범위 안에서만, `read`/`write`는 소유권을 수동으로 옮긴다.
- `unsafe`는 작은 핵심을 건전한 안전 API로 감싸 쓴다. 안전성은 불변 조건에 기대며, 불변 조건을 바꿀 수 있는 모든 코드가 `unsafe`의 범위다. 그래서 경계는 블록이 아니라 모듈이다.
- 참조가 살아 있는 동안 다른 경로로 접근하면 별칭 규칙 위반이다. Stacked/Tree Borrows가 이를 정의하려는 모델이다. `&T` 뒤의 값을 바꾸는 유일한 방법은 `UnsafeCell`이다.
- 초기화되지 않은 메모리는 `MaybeUninit<T>`로 다루며, 정수라도 읽으면 UB다. `transmute` 대신 `to_bits`, `cast`, `from_fn` 같은 좁은 API를 쓴다.
- Miri는 실행 경로의 UB를 탐지한다. 디버그 빌드 테스트, 새니타이저, loom과 함께 쓴다.
- 2024 에디션: `unsafe fn` 본문에도 `unsafe { }`, `unsafe extern`, `#[unsafe(no_mangle)]`, `static mut` 참조 금지, `set_var`는 `unsafe`.

## 퀴즈

**문제 1.** 다음 중 `unsafe` 블록 **없이도** 할 수 있는 것은 무엇일까요?

1. `let p = &raw const x;`
2. `let v = *p;` (`p`는 `*const i32`)
3. `COUNTER += 1;` (`COUNTER`는 `static mut`)
4. `let x = u.f;` (`u`는 `union`)

<details>
<summary>정답 보기</summary>

**1번**입니다. 원시 포인터를 **만드는** 것은 안전합니다. 2번(역참조), 3번(`static mut` 접근), 4번(`union` 필드 읽기)은 27.1절의 다섯 가지 연산에 해당합니다.

</details>

**문제 2.** `unsafe` 블록 안에서 `v[10]`(`v`는 길이 3인 벡터)을 쓰면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**평소처럼 범위 검사를 해서 패닉합니다.** `unsafe`는 다섯 가지 연산을 허용할 뿐 다른 검사를 끄지 않습니다. 범위 검사를 건너뛰려면 `v.get_unchecked(10)`처럼 `unsafe` 함수를 명시적으로 호출해야 하고, 그러면 범위를 벗어난 접근은 UB가 됩니다.

</details>

**문제 3.** 어떤 `unsafe` 코드가 릴리스 빌드에서 수천 번의 테스트를 모두 통과했습니다. 이 코드에 UB가 없다고 말할 수 있을까요?

<details>
<summary>정답 보기</summary>

**말할 수 없습니다.** UB는 동작하는 것처럼 보일 수 있고(27.2절의 정렬되지 않은 읽기처럼), 컴파일러 버전, 최적화 수준, CPU가 바뀌면 다르게 나타날 수 있습니다. 디버그 빌드의 전제 조건 검사, Miri, 새니타이저로 검증하고, SAFETY 주석의 논증을 검토해야 합니다.

</details>

**문제 4.** 다음 함수는 건전할까요?

```rust,ignore
pub fn first_byte(s: &str) -> u8 {
    unsafe { *s.as_ptr() }
}
```

<details>
<summary>정답 보기</summary>

**건전하지 않습니다.** 빈 문자열이면 `as_ptr()`이 가리키는 곳에 읽을 바이트가 없으므로(매달린 포인터일 수 있음) 역참조가 UB입니다. 안전한 코드만으로 `first_byte("")`를 호출해 UB를 일으킬 수 있으므로 건전하지 않습니다. `s.as_bytes().first().copied()`처럼 `Option<u8>`을 돌려주는 것이 올바른 설계이며, `unsafe`도 필요 없습니다.

</details>

**문제 5.** 직접 만든 컬렉션 타입에 `unsafe`가 전혀 없는 `pub fn set_len(&mut self, n: usize)`를 추가하면 왜 문제가 될까요?

<details>
<summary>정답 보기</summary>

다른 메서드의 `unsafe` 블록들이 "앞의 `len`개 원소는 초기화되어 있다"는 불변 조건에 기대고 있는데, `set_len`은 안전한 코드에게 그 불변 조건을 깨뜨릴 수단을 주기 때문입니다. 사용자는 `set_len(100)` 뒤에 인덱스로 초기화되지 않은 메모리를 읽어 UB를 일으킬 수 있습니다. 이런 메서드는 `unsafe fn`이어야 합니다. `unsafe`의 안전성 경계는 모듈 전체입니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch27-unsafe/src/solutions.rs`와 `code/ch27-unsafe/src/my_vec.rs`에 있습니다.

### 연습 문제 1: 두 원소를 가변으로 빌리기

슬라이스의 서로 다른 두 원소에 대한 가변 참조를 돌려주는 `get_two_mut(s, i, j) -> Option<(&mut T, &mut T)>`를 원시 포인터로 작성하고, SAFETY 주석으로 건전함을 논증하십시오. 그다음 같은 함수를 `split_at_mut`만으로 **`unsafe` 없이** 작성하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn get_two_mut_safe<T>(s: &mut [T], i: usize, j: usize) -> Option<(&mut T, &mut T)> {
    if i == j || i >= s.len() || j >= s.len() {
        return None;
    }
    let (lo, hi) = (i.min(j), i.max(j));
    let (left, right) = s.split_at_mut(hi);
    let (a, b) = (&mut left[lo], &mut right[0]);
    Some(if i < j { (a, b) } else { (b, a) })
}
```

`split_at_mut(hi)`는 슬라이스를 겹치지 않는 두 조각으로 나누므로, 작은 인덱스는 왼쪽 조각에서, 큰 인덱스는 오른쪽 조각의 첫 원소로 빌릴 수 있습니다. `unsafe`는 `split_at_mut` 안에 있고, 그것은 표준 라이브러리가 검증해 둔 것입니다. **이미 검증된 `unsafe`를 재사용하는 것**이 새 `unsafe`를 쓰는 것보다 언제나 낫습니다.

</details>

### 연습 문제 2: 건전하지 않은 함수 고치기

다음 세 함수는 모두 컴파일되지만 건전하지 않습니다. 각각 어떤 입력으로 UB가 생기는지 설명하고 고치십시오.

```rust,ignore
pub fn first<T>(v: &Vec<T>) -> &T { unsafe { &*v.as_ptr() } }
pub fn as_bytes<T>(v: &T) -> &[u8] {
    unsafe { std::slice::from_raw_parts(v as *const T as *const u8, size_of::<T>()) }
}
pub fn longest_line(text: &str) -> &'static str {
    unsafe { std::mem::transmute(text.lines().max_by_key(|l| l.len()).unwrap_or("")) }
}
```

<details>
<summary>정답 보기</summary>

1. **`first`**: 빈 벡터에서 `as_ptr()`은 매달린 포인터이므로 역참조가 UB입니다. `v.first()`를 돌려주도록(`Option<&T>`) 고칩니다.
2. **`as_bytes`**: `T`가 채움 바이트가 있는 구조체라면(25장 예제 25-2의 `UnorderedC`처럼) 그 바이트는 초기화되지 않았을 수 있고, 그것을 `u8`로 읽는 것은 UB입니다. 정답은 채움이 없는 타입만 표시하는 `unsafe trait Plain`을 만들고 원시 숫자 타입에만 구현해, `as_bytes<T: Plain>(v: &[T])`로 제한합니다. 트레이트는 봉인해(22장) 외부에서 잘못 구현하지 못하게 했습니다. 실무에서는 `bytemuck`이나 `zerocopy`가 derive 매크로로 이 검사를 자동화합니다.
3. **`longest_line`**: `transmute`로 라이프타임을 `'static`으로 늘렸으므로, `text`가 해제된 뒤에도 결과를 쓸 수 있게 되어 해제 후 사용(UB)이 가능합니다. 13장의 정직한 시그니처 `fn longest_line(text: &str) -> &str`로 고치면 `unsafe`가 필요 없습니다.

세 경우 모두 고친 버전에는 `unsafe`가 없거나 훨씬 좁아졌습니다. 건전하지 않은 `unsafe`의 대부분은 **필요 없는 `unsafe`** 입니다.

</details>

### 연습 문제 3: MaybeUninit으로 고정 용량 스택

힙 할당 없이 최대 `N`개를 담는 스택 `ArrayStack<T, const N: usize>`를 `[MaybeUninit<T>; N]`으로 구현하십시오. `push`(가득 차면 값을 돌려줌), `pop`, `as_slice`, 그리고 남은 원소를 정확히 한 번씩 해제하는 `Drop`을 구현하고, `Drop` 횟수를 세는 테스트로 확인하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn pop(&mut self) -> Option<T> {
    if self.len == 0 {
        return None;
    }
    self.len -= 1;
    // SAFETY: the slot at the old top was initialized; decrementing len first means
    // it is now treated as uninitialized, so it is read (moved out) exactly once.
    Some(unsafe { self.slots[self.len].assume_init_read() })
}

impl<T, const N: usize> Drop for ArrayStack<T, N> {
    fn drop(&mut self) {
        for slot in &mut self.slots[..self.len] {
            // SAFETY: slots[..len] are initialized and are dropped exactly once here.
            unsafe { slot.assume_init_drop() };
        }
    }
}
```

`[const { MaybeUninit::uninit() }; N]`은 인라인 상수 블록(Rust 1.79)으로 `MaybeUninit<T>`가 `Copy`가 아니어도 배열을 만듭니다. 불변 조건은 "`slots[..len]`은 초기화되어 있고 나머지는 아니다" 하나이며, `pop`에서 `len`을 **먼저** 줄인 뒤 읽는 순서가 중요합니다. 읽은 뒤 패닉이 일어나는 일은 없지만, 이 순서를 지키면 어느 시점에 멈춰도 불변 조건이 유지되어 `Drop`이 같은 칸을 두 번 해제하지 않습니다.

`Drop`을 구현하지 않으면 남은 원소가 해제되지 않아 누수가 생깁니다(`MaybeUninit`은 안의 값을 자동으로 해제하지 않습니다). 정답 파일의 테스트는 세 개를 넣고 하나를 꺼낸 뒤 스택을 해제해, `Drop`이 정확히 세 번 호출되는지 확인합니다. 11장 연습 문제 3의 `RingBuffer`가 `[Option<T>; N]`으로 같은 문제를 안전하게 풀었던 것과 비교해 보십시오. `Option`은 칸마다 태그를 쓰는 대신 `unsafe`가 필요 없습니다. 대부분의 경우 그 대가는 충분히 작습니다.

</details>

### 연습 문제 4 (도전): 직접 만드는 Vec

`push`, `pop`, `len`, `capacity`, `as_slice`, `Deref<Target = [T]>`, `Drop`을 가진 `MyVec<T>`를 `std::alloc`으로 직접 구현하십시오. 구조체의 불변 조건을 문서로 적고, 모든 `unsafe` 블록의 SAFETY 주석이 그 불변 조건을 근거로 들게 하십시오. 크기가 0인 타입은 지원하지 않아도 됩니다.

<details>
<summary>정답 보기</summary>

목록 27-1이 정답입니다. 핵심은 다음과 같습니다.

- **불변 조건 네 가지**를 구조체 위에 적고, 모든 메서드가 그것을 유지하도록 합니다.
- **`grow`**: 처음에는 `alloc`, 그 뒤로는 `realloc`으로 용량을 두 배로 늘립니다. `Layout::array::<T>(n)`이 크기 계산의 오버플로를 검사하고, 할당 실패는 `handle_alloc_error`로 처리합니다.
- **`push`/`pop`**: `ptr::write`와 `ptr::read`로 소유권을 옮기고, `len`을 정확한 시점에 바꿉니다.
- **`Drop`**: `drop_in_place`로 원소들을 먼저 해제하고, 그다음 버퍼를 해제합니다.
- **`Send`/`Sync`**: `T`를 따라가도록 `unsafe impl`로 직접 약속합니다.
- **`Deref`**: `as_slice`를 통해 인덱스, 이터레이터, `join` 등 슬라이스의 모든 메서드를 얻습니다(17장).

이 구현은 『The Rustonomicon』의 "Implementing Vec" 장을 따른 것으로, 그 장은 여기에 `insert`, `remove`, 이터레이터(`IntoIter`, `Drain`), 크기가 0인 타입 처리까지 단계적으로 더해 갑니다. 이 연습 문제를 마쳤다면 다음 읽을거리로 그 장을 권합니다.

</details>

## 더 읽을거리

- 『The Rustonomicon』(doc.rust-lang.org/nomicon): `unsafe` Rust의 공식 안내서. 이 장의 거의 모든 주제를 더 깊이 다룹니다. 특히 "Implementing Vec"과 "Ownership Based Resource Management".
- 『The Rust Reference』의 "Behavior considered undefined": UB의 공식 목록
- Ralf Jung의 블로그와 논문: Stacked Borrows와 Tree Borrows, Miri의 설계자가 쓴 글
- Miri 저장소(github.com/rust-lang/miri)의 README: 설치와 사용법, 탐지하는 UB의 목록
- 『The Rust Edition Guide』의 "Rust 2024" 장: 27.8절의 변경 사항들의 자세한 설명

다음 장은 이 책의 견본 장으로 먼저 공개했던 "Future, Waker, Pin 직접 구현"입니다. 이 장에서 배운 원시 포인터와 `unsafe`의 책임이 `Pin`과 직접 만든 실행기에서 어떻게 쓰이는지 볼 수 있습니다.
