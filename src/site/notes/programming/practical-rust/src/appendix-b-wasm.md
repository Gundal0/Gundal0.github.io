---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/appendix-b-wasm/","dg-note-properties":{}}
---


# 부록 B. WebAssembly 입문

> **학습 목표**
>
> - WebAssembly(wasm)의 실행 모델(선형 메모리, 가져오기와 내보내기, 샌드박스)을 설명할 수 있다.
> - `wasm32-unknown-unknown`과 `wasm32-wasip1` 타깃의 차이를 알고 각각 빌드할 수 있다.
> - 손으로 쓴 C ABI 내보내기로 자바스크립트와 문자열, 구조체, 객체를 주고받을 수 있다.
> - `wasm-bindgen`이 무엇을 자동화하는지 알고, 문자열·클래스·오류·자바스크립트 함수를 경계 너머로 넘길 수 있다.
> - WASI로 브라우저 밖에서 wasm 프로그램을 실행할 수 있다.

**WebAssembly**는 브라우저와 그 밖의 호스트에서 실행되는, 이식 가능한 저수준 바이너리 형식입니다. 웹 페이지에서 네이티브에 가까운 속도로 계산하기 위해 시작되었지만, 지금은 서버리스 플랫폼, 플러그인 시스템(데이터베이스의 사용자 정의 함수, 프록시 필터), 블록체인 등 "신뢰할 수 없는 코드를 안전하게 실행"해야 하는 곳에서도 쓰입니다. Rust는 가비지 컬렉터가 없고 런타임이 작아서 wasm으로 컴파일하기 좋은 언어로 꼽힙니다.

예제 코드는 `code/appb-wasm`(손으로 쓴 경계와 WASI 프로그램)과 `code/appb-wasm-bindgen`에 있습니다. 실행 결과는 Rust 1.97.1의 wasm 타깃, wasm-bindgen 0.2.130, Node.js 22.23으로 얻었습니다. 브라우저 대신 Node.js를 쓴 것은 검증을 자동화하기 위해서이며, `WebAssembly` API는 브라우저와 같습니다.

## B.1 wasm의 실행 모델

wasm 모듈에서 기억할 것은 네 가지입니다.

- **값 타입이 적다.** 함수의 인수와 반환값은 `i32`, `i64`, `f32`, `f64`(와 몇 가지 참조 타입)뿐입니다. 문자열, 구조체, 배열은 경계를 직접 넘을 수 없습니다.
- **선형 메모리.** 모듈은 크기를 늘릴 수 있는 바이트 배열 하나를 메모리로 씁니다(64KiB 페이지 단위). Rust의 스택, 힙, 정적 변수가 모두 그 안에 있고, Rust의 포인터는 이 배열 안의 **오프셋**(`wasm32`에서 32비트)입니다. 호스트는 이 메모리를 바이트 배열로 읽고 쓸 수 있습니다.
- **가져오기와 내보내기.** 모듈은 함수와 메모리를 **내보내고**(export), 호스트가 제공하는 함수를 **가져옵니다**(import). 모듈이 바깥 세계에 영향을 주는 방법은 가져온 함수를 부르는 것뿐입니다.
- **샌드박스.** 모듈은 자기 메모리 밖을 읽을 수 없고, 가져오지 않은 기능(파일, 네트워크, 시계)은 쓸 수 없습니다. 이것이 wasm이 플러그인 형식으로 인기 있는 이유입니다.

30장의 FFI와 비교하면, wasm 경계는 **"C ABI + 메모리가 분리된 프로세스"** 와 비슷합니다. 정수와 포인터만 넘길 수 있고, 포인터는 상대의 주소 공간이 아니라 모듈의 선형 메모리를 가리킵니다.

### 타깃

| 타깃 | 용도 | `std`의 상태 |
|---|---|---|
| `wasm32-unknown-unknown` | 브라우저, 자바스크립트 호스트 | 컴파일은 되지만 파일, 시간, 스레드, 출력 같은 운영체제 기능은 동작하지 않음(오류를 돌려주거나 패닉) |
| `wasm32-wasip1` | WASI 런타임(Wasmtime, Wasmer, Node.js 등) | WASI가 제공하는 만큼 동작: 인수, 환경 변수, 표준 입출력, 허락된 디렉터리의 파일, 시계 |
| `wasm32-wasip2` | WASI 0.2와 컴포넌트 모델 | 소켓 등 더 넓은 API, 언어 간 인터페이스 정의(WIT) |

`rustup target add wasm32-unknown-unknown wasm32-wasip1`로 설치합니다. `wasm32-wasi`라는 옛 이름은 `wasm32-wasip1`로 바뀌었습니다.

## B.2 순수한 로직은 그대로

wasm으로 옮길 코드의 대부분은 특별할 것이 없습니다. 생명 게임과 문자열 통계는 평범한 Rust이고, 호스트(`cargo test`)에서 테스트합니다.

**목록 B-1** 생명 게임 (`code/appb-wasm/src/life.rs`)

```rust,ignore
//! 콘웨이의 생명 게임. 칸 하나가 1바이트(0 또는 1)라서 자바스크립트가 wasm 메모리를 바로 읽을 수 있다.

pub struct Universe {
    width: u32,
    height: u32,
    cells: Vec<u8>,
    scratch: Vec<u8>, // the next generation, reused to avoid allocating on every tick
}

impl Universe {
    pub fn new(width: u32, height: u32) -> Universe {
        let n = (width * height) as usize;
        Universe { width, height, cells: vec![0; n], scratch: vec![0; n] }
    }

    pub fn width(&self) -> u32 {
        self.width
    }

    pub fn height(&self) -> u32 {
        self.height
    }

    fn index(&self, row: u32, col: u32) -> usize {
        (row * self.width + col) as usize
    }

    pub fn set(&mut self, row: u32, col: u32, alive: bool) {
        let i = self.index(row, col);
        self.cells[i] = u8::from(alive);
    }

    pub fn is_alive(&self, row: u32, col: u32) -> bool {
        self.cells[self.index(row, col)] == 1
    }

    pub fn cells(&self) -> &[u8] {
        &self.cells
    }

    /// 가장자리는 반대편과 이어진다(토러스).
    fn live_neighbors(&self, row: u32, col: u32) -> u8 {
        let mut count = 0;
        for dr in [self.height - 1, 0, 1] {
            for dc in [self.width - 1, 0, 1] {
                if dr == 0 && dc == 0 {
                    continue;
                }
                let r = (row + dr) % self.height;
                let c = (col + dc) % self.width;
                count += self.cells[self.index(r, c)];
            }
        }
        count
    }

    pub fn tick(&mut self) {
        for row in 0..self.height {
            for col in 0..self.width {
                let i = self.index(row, col);
                let alive = self.cells[i] == 1;
                self.scratch[i] = match (alive, self.live_neighbors(row, col)) {
                    (true, 2) | (true, 3) | (false, 3) => 1,
                    _ => 0,
                };
            }
        }
        std::mem::swap(&mut self.cells, &mut self.scratch);
    }

    pub fn render(&self) -> String {
        let mut s = String::with_capacity(((self.width + 1) * self.height) as usize);
        for row in self.cells.chunks(self.width as usize) {
            s.extend(row.iter().map(|&c| if c == 1 { '#' } else { '.' }));
            s.push('\n');
        }
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blinker_oscillates() {
        let mut u = Universe::new(5, 5);
        for c in 1..4 {
            u.set(2, c, true);
        }
        u.tick();
        assert!(u.is_alive(1, 2) && u.is_alive(2, 2) && u.is_alive(3, 2));
        assert!(!u.is_alive(2, 1));
        u.tick();
        assert_eq!(u.render(), ".....\n.....\n.###.\n.....\n.....\n");
    }

    #[test]
    fn glider_returns_shifted_after_four_ticks() {
        let mut u = Universe::new(8, 8);
        for (r, c) in [(0, 1), (1, 2), (2, 0), (2, 1), (2, 2)] {
            u.set(r, c, true);
        }
        let before: Vec<(u32, u32)> = (0..8).flat_map(|r| (0..8).map(move |c| (r, c))).filter(|&(r, c)| u.is_alive(r, c)).collect();
        for _ in 0..4 {
            u.tick();
        }
        for (r, c) in before {
            assert!(u.is_alive(r + 1, c + 1)); // moved one cell down and right
        }
    }
}
```

**목록 B-2** 문자열 통계 (`code/appb-wasm/src/text.rs`)

```rust,ignore
//! 문자열 통계. 자바스크립트 문자열은 UTF-16이고 Rust 문자열은 UTF-8이라는 차이를 보여 준다.

/// `#[repr(C)]`: 자바스크립트가 wasm 메모리에서 u32 네 개를 선언 순서대로 읽는다(30장).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct TextStats {
    pub bytes: u32,
    pub chars: u32,
    pub words: u32,
    pub lines: u32,
}

pub fn stats(text: &str) -> TextStats {
    TextStats {
        bytes: text.len() as u32,
        chars: text.chars().count() as u32,
        words: text.split_whitespace().count() as u32,
        lines: text.lines().count() as u32,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_utf8() {
        let s = stats("안녕 Rust\nwasm 세상");
        assert_eq!(s, TextStats { bytes: 23, chars: 15, words: 4, lines: 2 });
    }
}
```

칸 하나를 `u8` 하나로 둔 것은 자바스크립트가 wasm 메모리를 `Uint8Array`로 **복사 없이** 볼 수 있게 하기 위해서입니다. `TextStats`에 `#[repr(C)]`를 붙인 이유도 같습니다. 자바스크립트가 이 구조체를 `u32` 네 개로 읽으므로 필드 배치가 선언 순서대로 고정되어야 합니다(25장, 30장).

## B.3 손으로 쓴 경계: C ABI 내보내기

**목록 B-3** 자바스크립트에 공개하는 함수 (`code/appb-wasm/src/ffi.rs`)

```rust,ignore
//! 자바스크립트에 공개하는 함수들(30장의 "Rust를 C에서 호출하기"와 같은 방식).
//!
//! wasm 함수의 인수와 반환값은 `i32`, `i64`, `f32`, `f64`뿐이다. 문자열이나 구조체는 wasm의
//! 선형 메모리에 두고 포인터(메모리 안의 오프셋)와 길이를 넘긴다.

use crate::life::Universe;
use crate::text::{TextStats, stats};

/// 자바스크립트가 문자열을 써 넣을 버퍼를 wasm 메모리에 할당한다.
#[unsafe(no_mangle)]
pub extern "C" fn alloc_bytes(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf); // ownership goes to the caller until dealloc_bytes
    ptr
}

/// # Safety
/// `ptr` and `len` must come from one `alloc_bytes(len)` call, and be freed only once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc_bytes(ptr: *mut u8, len: usize) {
    // SAFETY: by the contract above, this is exactly the allocation alloc_bytes made.
    drop(unsafe { Vec::from_raw_parts(ptr, 0, len) });
}

/// 결과를 담을 정적 영역. 자바스크립트는 반환된 주소에서 u32 네 개를 읽는다.
static mut LAST_STATS: TextStats = TextStats { bytes: 0, chars: 0, words: 0, lines: 0 };

/// # Safety
/// `ptr..ptr+len` must be readable memory holding UTF-8 text.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn text_stats(ptr: *const u8, len: usize) -> *const TextStats {
    // SAFETY: the caller wrote `len` bytes at `ptr`; invalid UTF-8 is rejected below, not assumed.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    let result = std::str::from_utf8(bytes).map(stats).unwrap_or_default();
    // SAFETY: a wasm module instance is single-threaded; nothing else touches LAST_STATS
    // while this function runs, and we hand out only a raw pointer.
    unsafe {
        LAST_STATS = result;
        &raw const LAST_STATS
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn universe_new(width: u32, height: u32) -> *mut Universe {
    Box::into_raw(Box::new(Universe::new(width, height)))
}

/// # Safety
/// `u` must come from `universe_new` and not have been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn universe_set(u: *mut Universe, row: u32, col: u32, alive: bool) {
    // SAFETY: by the contract, `u` is a live, unaliased Universe.
    unsafe { (*u).set(row, col, alive) }
}

/// # Safety
/// As for `universe_set`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn universe_tick(u: *mut Universe) {
    // SAFETY: as above.
    unsafe { (*u).tick() }
}

/// 칸 배열의 주소. 자바스크립트는 `new Uint8Array(memory.buffer, ptr, width * height)`로 복사 없이 읽는다.
///
/// # Safety
/// As for `universe_set`. The pointer is valid until the next tick or free.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn universe_cells(u: *const Universe) -> *const u8 {
    // SAFETY: as above.
    unsafe { (*u).cells().as_ptr() }
}

/// # Safety
/// `u` must come from `universe_new` and is invalid afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn universe_free(u: *mut Universe) {
    // SAFETY: by the contract, we own this Box.
    drop(unsafe { Box::from_raw(u) });
}
```

30장의 "Rust를 C에서 호출하기"와 같은 기법입니다. `#[unsafe(no_mangle)] pub extern "C" fn`이 wasm 모듈의 내보내기가 되고, `Cargo.toml`의 `crate-type = ["cdylib", "rlib"]`에서 `cdylib`이 `.wasm` 파일을, `rlib`이 테스트와 다른 크레이트를 위한 Rust 라이브러리를 만듭니다.

- **문자열**: 자바스크립트가 `alloc_bytes`로 wasm 메모리에 버퍼를 받아 UTF-8 바이트를 써 넣고, `(포인터, 길이)`로 넘깁니다. 다 쓰면 `dealloc_bytes`로 돌려줍니다. 할당한 쪽(Rust)이 해제한다는 30장의 원칙 그대로입니다.
- **결과 구조체**: `text_stats`는 정적 변수에 결과를 두고 그 주소를 돌려줍니다. 간단하지만 다음 호출이 결과를 덮어쓰므로, 연습 문제 1에서 출력 포인터 방식으로 고칩니다. `static mut`의 참조를 만드는 것은 2024 에디션에서 오류이므로 `&raw const`로 원시 포인터만 만듭니다(27장).
- **객체**: `Universe`는 `Box::into_raw`로 힙에 두고 그 주소를 **불투명 핸들**로 넘깁니다. 자바스크립트는 그 숫자를 다시 넘겨줄 뿐 안을 들여다보지 않습니다. 30장의 불투명 핸들과 같고, `universe_free`를 부르지 않으면 메모리가 샙니다. 자바스크립트의 가비지 컬렉터는 wasm 메모리 안의 Rust 객체를 모릅니다.

빌드하면 내보낸 함수들이 담긴 26KB의 `.wasm` 파일이 생깁니다.

```text
$ cargo build --release --target wasm32-unknown-unknown -p appb-wasm
$ ls -l target/wasm32-unknown-unknown/release/appb_wasm.wasm
-rwxr-xr-x 2 root root 26108 Dec  6 08:48 target/wasm32-unknown-unknown/release/appb_wasm.wasm
```

### 자바스크립트 쪽

**목록 B-4** wasm 모듈 불러오기 (`code/appb-wasm/js/run.mjs`)

```js
// 부록 B: wasm 모듈을 Node.js에서 불러 Rust 함수를 호출한다. 브라우저에서도 같은 WebAssembly API를 쓴다.
// 실행: node js/run.mjs path/to/appb_wasm.wasm
import { readFile } from "node:fs/promises";

const path = process.argv[2];
const { instance } = await WebAssembly.instantiate(await readFile(path), {});
const wasm = instance.exports;
console.log("exports:", Object.keys(wasm).join(", "));

// 1. Strings: encode to UTF-8, copy into wasm memory, pass (pointer, length).
const text = "안녕 Rust\nwasm 세상";
const bytes = new TextEncoder().encode(text);
const ptr = wasm.alloc_bytes(bytes.length);
new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
const statsPtr = wasm.text_stats(ptr, bytes.length);
wasm.dealloc_bytes(ptr, bytes.length);
// TextStats is #[repr(C)]: four u32 fields in declaration order.
const [b, c, w, l] = new Uint32Array(wasm.memory.buffer, statsPtr, 4);
console.log(`JS length ${text.length} (UTF-16 units); Rust: ${b} bytes, ${c} chars, ${w} words, ${l} lines`);

// 2. A Rust object behind an opaque pointer, and zero-copy access to its memory.
const W = 8, H = 6;
const u = wasm.universe_new(W, H);
for (const [r, c] of [[0, 1], [1, 2], [2, 0], [2, 1], [2, 2]]) wasm.universe_set(u, r, c, 1);
for (let gen = 0; gen <= 4; gen += 2) {
  // Re-create the view every time: memory.buffer is replaced when the wasm memory grows.
  const cells = new Uint8Array(wasm.memory.buffer, wasm.universe_cells(u), W * H);
  const rows = [];
  for (let r = 0; r < H; r++) rows.push(Array.from(cells.subarray(r * W, (r + 1) * W), (x) => (x ? "#" : ".")).join(""));
  console.log(`generation ${gen}:\n${rows.join("\n")}`);
  wasm.universe_tick(u);
  wasm.universe_tick(u);
}
wasm.universe_free(u);
console.log(`memory: ${wasm.memory.buffer.byteLength / 65536} pages of 64 KiB`);
```

```text
$ node appb-wasm/js/run.mjs target/wasm32-unknown-unknown/release/appb_wasm.wasm
exports: memory, alloc_bytes, dealloc_bytes, text_stats, universe_cells, universe_free, universe_new, universe_set, universe_tick
JS length 15 (UTF-16 units); Rust: 23 bytes, 15 chars, 4 words, 2 lines
generation 0:
.#......
..#.....
###.....
........
........
........
generation 2:
........
..#.....
#.#.....
.##.....
........
........
generation 4:
........
..#.....
...#....
.###....
........
........
memory: 18 pages of 64 KiB
```

- **UTF-16과 UTF-8**: 자바스크립트의 `text.length`는 UTF-16 코드 단위 수(15)이고, Rust의 `len()`은 UTF-8 바이트 수(23)입니다. 한글 한 글자는 UTF-16으로 1단위, UTF-8로 3바이트입니다. 경계를 넘을 때마다 `TextEncoder`/`TextDecoder`로 변환해야 하며, 이 비용 때문에 문자열을 자주 주고받는 설계는 느려집니다.
- **복사 없는 접근**: 칸 배열은 `new Uint8Array(memory.buffer, ptr, len)`으로 wasm 메모리를 직접 봅니다. 4세대 뒤 글라이더가 한 칸씩 오른쪽 아래로 옮겨 간 것이 보입니다.
- **뷰를 다시 만드는 이유**: Rust가 메모리를 늘리면(`memory.grow`) 기존 `ArrayBuffer`는 무효가 되고 `memory.buffer`가 새 객체로 바뀝니다. 오래된 뷰를 들고 있으면 빈 배열을 보게 됩니다. 28장의 "포인터를 오래 들고 있지 말라"와 같은 원칙입니다.
- **메모리 18페이지**: 약 1.1MiB입니다. 대부분은 Rust가 wasm 모듈에 기본으로 잡는 1MiB 스택입니다.

손으로 쓴 경계는 원리를 이해하기에는 좋지만, 함수마다 메모리 관리 규약을 지켜야 하고 실수하면 메모리가 깨집니다. 이것을 자동화하는 도구가 `wasm-bindgen`입니다.

## B.4 wasm-bindgen

`wasm-bindgen`은 두 부분으로 이루어집니다. `#[wasm_bindgen]` 속성 매크로(29장의 절차적 매크로)가 Rust 쪽 접착 코드를 생성하고, 같은 버전의 `wasm-bindgen` CLI가 `.wasm` 파일을 읽어 자바스크립트 접착 코드와 TypeScript 선언을 생성합니다.

**목록 B-5** wasm-bindgen 예제 (`code/appb-wasm-bindgen/src/lib.rs`)

```rust,ignore
//! 부록 B: wasm-bindgen으로 문자열, 구조체, 오류, 자바스크립트 함수를 경계 너머로 주고받기.
//! `wasm-bindgen` CLI가 자바스크립트 접착 코드를 생성하므로, 부록 B의 `appb-wasm`에서 손으로
//! 하던 메모리 복사와 포인터 관리가 사라진다.

pub mod solutions;

use std::collections::HashMap;
use wasm_bindgen::prelude::*;

// JavaScript functions that Rust may call. wasm-bindgen generates the import glue.
#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    fn log(message: &str);
}

/// 문자열을 받아 문자열을 돌려준다. UTF-16 ↔ UTF-8 변환과 메모리 복사는 생성된 코드가 한다.
#[wasm_bindgen]
pub fn greet(name: &str) -> String {
    format!("안녕하세요, {name}님! (from Rust)")
}

/// `Result`의 `Err`는 자바스크립트 예외가 된다.
#[wasm_bindgen]
pub fn parse_celsius(input: &str) -> Result<f64, JsError> {
    let c: f64 = input.trim().parse().map_err(|e| JsError::new(&format!("{input:?} is not a number: {e}")))?;
    if c < -273.15 {
        return Err(JsError::new("below absolute zero"));
    }
    Ok(c * 9.0 / 5.0 + 32.0)
}

#[wasm_bindgen]
pub fn log_from_rust(message: &str) {
    log(&format!("[rust] {message}"));
}

/// 자바스크립트 클래스가 되는 구조체. 객체는 wasm 메모리에 있고, 자바스크립트는 핸들만 가진다.
#[wasm_bindgen]
#[derive(Default)]
pub struct WordCounter {
    counts: HashMap<String, u32>,
}

#[wasm_bindgen]
impl WordCounter {
    #[wasm_bindgen(constructor)]
    pub fn new() -> WordCounter {
        WordCounter::default()
    }

    pub fn add_text(&mut self, text: &str) {
        for word in text.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()) {
            *self.counts.entry(word.to_lowercase()).or_default() += 1;
        }
    }

    /// 가장 많이 나온 단어 `n`개. 횟수가 같으면 사전순.
    pub fn top(&self, n: usize) -> Vec<String> {
        let mut entries: Vec<(&String, &u32)> = self.counts.iter().collect();
        entries.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
        entries.into_iter().take(n).map(|(w, c)| format!("{w}:{c}")).collect()
    }

    #[wasm_bindgen(getter)]
    pub fn distinct(&self) -> usize {
        self.counts.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // On a native target the #[wasm_bindgen] functions are ordinary Rust functions,
    // as long as they do not touch JavaScript (log, JsError).
    #[test]
    fn native_logic() {
        assert_eq!(greet("goose"), "안녕하세요, goose님! (from Rust)");
        let mut c = WordCounter::new();
        c.add_text("The cat and the hat. THE END");
        assert_eq!(c.top(2), ["the:3", "and:1"]);
        assert_eq!(c.distinct(), 5);
    }
}
```

- **`&str`을 받고 `String`을 돌려주는 함수**가 그대로 자바스크립트 함수가 됩니다. B.3에서 손으로 한 버퍼 할당, UTF-8 변환, 복사, 해제를 생성된 코드가 합니다.
- **`Result<T, JsError>`** 의 `Err`는 자바스크립트 예외가 됩니다.
- **`extern "C"` 블록**은 자바스크립트 함수를 **가져옵니다**. `js_namespace = console`로 `console.log`를 Rust에서 부릅니다.
- **`#[wasm_bindgen]` 구조체**는 자바스크립트 클래스가 됩니다. `constructor`, `getter` 같은 속성으로 자바스크립트다운 API를 만듭니다. 객체 자체는 여전히 wasm 메모리에 있고 자바스크립트는 핸들만 가집니다.
- 테스트에서 보듯 `#[wasm_bindgen]` 함수도 네이티브 타깃에서는 평범한 Rust 함수라서, 자바스크립트를 건드리지 않는 로직은 `cargo test`로 테스트할 수 있습니다.

```text
$ cargo build --release --target wasm32-unknown-unknown -p appb-wasm-bindgen
$ wasm-bindgen --target nodejs --out-dir pkg target/wasm32-unknown-unknown/release/appb_wasm_bindgen.wasm
$ ls pkg
appb_wasm_bindgen.d.ts  appb_wasm_bindgen.js  appb_wasm_bindgen_bg.wasm  appb_wasm_bindgen_bg.wasm.d.ts
```

생성된 TypeScript 선언(`appb_wasm_bindgen.d.ts`)의 일부입니다. Rust의 문서 주석이 그대로 옮겨지고, `Result`는 반환 타입에서 사라져 예외로 바뀌었습니다.

```ts
export class WordCounter {
    free(): void;
    [Symbol.dispose](): void;
    add_text(text: string): void;
    constructor();
    /**
     * 가장 많이 나온 단어 `n`개. 횟수가 같으면 사전순.
     */
    top(n: number): string[];
    readonly distinct: number;
}

export function greet(name: string): string;
export function parse_celsius(input: string): number;
```

(연습 문제 3의 메서드를 추가하기 전의 출력이며, 일부 선언과 문서 주석은 생략했습니다.)

**목록 B-6** 생성된 모듈 쓰기 (`code/appb-wasm-bindgen/js/test.mjs`)

```js
// 부록 B: wasm-bindgen이 생성한 Node.js용 모듈을 쓴다.
// 실행: wasm-bindgen --target nodejs --out-dir pkg <path>/appb_wasm_bindgen.wasm && node js/test.mjs pkg
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const rust = require(resolve(process.argv[2], "appb_wasm_bindgen.js"));

console.log(rust.greet("goose"));
console.log("25 C =", rust.parse_celsius("25"), "F");
for (const bad of ["warm", "-300"]) {
  try {
    rust.parse_celsius(bad);
  } catch (e) {
    console.log(`caught ${e.constructor.name}: ${e.message}`);
  }
}
rust.log_from_rust("Rust called console.log");

const counter = new rust.WordCounter();
counter.add_text("The cat and the hat. THE END");
console.log("top:", counter.top(2), "distinct:", counter.distinct);
counter.free(); // Rust memory is not garbage-collected: free it (or use `using` / FinalizationRegistry)

// Exercise 3: methods added in src/solutions.rs.
const a = new rust.WordCounter();
const b = new rust.WordCounter();
a.add_text("red green");
b.add_text("Red blue");
a.merge(b);
console.log("countOf(red):", a.countOf("RED"), "b still usable:", b.distinct);
a.free();
b.free();
```

```text
$ node appb-wasm-bindgen/js/test.mjs pkg
안녕하세요, goose님! (from Rust)
25 C = 77 F
caught Error: "warm" is not a number: invalid float literal
caught Error: below absolute zero
[rust] Rust called console.log
top: [ 'the:3', 'and:1' ] distinct: 5
countOf(red): 2 b still usable: 2
```

`free()`를 부르는 것에 주목하십시오. Rust 객체는 자바스크립트의 가비지 컬렉터가 관리하지 않으므로, 다 쓴 객체는 명시적으로 해제해야 합니다. 생성된 클래스는 `Symbol.dispose`를 구현하므로 `using counter = new WordCounter()` 구문(명시적 자원 관리)을 지원하는 환경에서는 범위를 벗어날 때 자동으로 해제됩니다. Rust의 `Drop`을 자바스크립트로 가져온 셈입니다.

`--target`은 생성할 접착 코드의 형식을 정합니다. `nodejs`는 CommonJS 모듈, `web`은 브라우저에서 바로 불러오는 ES 모듈, `bundler`는 webpack이나 Vite 같은 번들러용입니다. 실무에서는 빌드, `wasm-bindgen` 실행, `package.json` 생성을 한 번에 하는 `wasm-pack`(또는 Trunk, Leptos 같은 프레임워크의 도구)을 씁니다. DOM이나 `fetch` 같은 브라우저 API는 `web-sys`, 자바스크립트 내장 객체는 `js-sys` 크레이트가 `wasm-bindgen`으로 생성한 바인딩을 제공합니다.

브라우저에서 쓰려면 `--target web`으로 생성한 뒤 다음처럼 불러옵니다. 이 코드는 브라우저에서 실행해 검증하지 않았습니다.

```js
import init, { greet } from "./pkg/appb_wasm_bindgen.js";
await init(); // fetches and instantiates appb_wasm_bindgen_bg.wasm
document.body.textContent = greet("browser");
```

## B.5 WASI: 브라우저 밖의 wasm

**WASI(WebAssembly System Interface)** 는 wasm 모듈이 파일, 시계, 난수, 표준 입출력 같은 시스템 기능을 쓰기 위해 가져오는 **표준 함수 집합**입니다. `wasm32-wasip1` 타깃의 `std`는 이 함수들 위에 구현되어 있으므로 평범한 `std` 프로그램이 그대로 컴파일됩니다.

**목록 B-7** WASI 프로그램 (`code/appb-wasm/src/bin/wasi_hello.rs`)

```rust,ignore
//! 부록 B 예제: 평범한 std 프로그램. 네이티브로도, wasm32-wasip1로도 빌드된다.
//! WASI 런타임이 명령줄 인수, 환경 변수, 표준 입출력, 허락된 디렉터리의 파일을 제공한다.

use std::io::Read;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    println!("hello from {} on {}", args[0], std::env::consts::ARCH);
    println!("args: {:?}", &args[1..]);

    let mut input = String::new();
    std::io::stdin().read_to_string(&mut input).expect("read stdin");
    let s = appb_wasm::text::stats(&input);
    println!("stdin: {} bytes, {} chars, {} words, {} lines", s.bytes, s.chars, s.words, s.lines);

    match std::fs::read_to_string("/data/greeting.txt") {
        Ok(text) => println!("file: {}", text.trim()),
        Err(e) => println!("file: {e}"),
    }
    // Wall-clock time also comes from the host through WASI.
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap();
    println!("clock works: {}", now.as_secs() > 1_600_000_000);
}
```

이 프로그램은 네이티브로도 실행됩니다. wasm으로 빌드해 Node.js의 WASI 구현으로 실행해 봅시다. 실무에서는 `wasmtime run --dir ...` 같은 전용 런타임을 많이 씁니다.

**목록 B-8** WASI 실행기 (`code/appb-wasm/js/run-wasi.mjs`)

```js
// 부록 B: wasm32-wasip1로 빌드한 std 프로그램을 Node.js의 WASI 구현으로 실행한다.
// 실행: echo "some input" | node js/run-wasi.mjs path/to/wasi_hello.wasm
import { readFile, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WASI } from "node:wasi";

const dir = await mkdtemp(join(tmpdir(), "wasi-"));
await writeFile(join(dir, "greeting.txt"), "hello from a preopened directory\n");

const wasi = new WASI({
  version: "preview1",
  args: ["wasi_hello", "--name", "goose"],
  env: {},
  preopens: { "/data": dir }, // the only part of the file system the module can see
});
const module = await WebAssembly.compile(await readFile(process.argv[2]));
const instance = await WebAssembly.instantiate(module, wasi.getImportObject());
process.exitCode = wasi.start(instance);
```

```text
$ cargo build --release --target wasm32-wasip1 -p appb-wasm --bin wasi_hello
$ printf 'one two three\n넷 다섯\n' | node appb-wasm/js/run-wasi.mjs target/wasm32-wasip1/release/wasi_hello.wasm
(node:16208) ExperimentalWarning: WASI is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
hello from wasi_hello on wasm32
args: ["--name", "goose"]
stdin: 25 bytes, 19 chars, 5 words, 2 lines
file: hello from a preopened directory
clock works: true
```

WASI의 핵심은 **능력 기반 보안(capability-based security)** 입니다. 모듈은 호스트가 명시적으로 열어 준(preopen) 디렉터리만 볼 수 있습니다. 여기서는 임시 디렉터리를 모듈 안의 `/data`로 보이게 했고, 모듈은 그 밖의 파일 시스템을 전혀 볼 수 없습니다. 같은 `std::fs::read_to_string`이라도 네이티브 프로그램은 사용자의 모든 파일을 읽을 수 있지만, WASI 모듈은 허락받은 것만 읽습니다. 명령줄 인수와 환경 변수도 호스트가 정해 준 것만 보입니다.

## B.6 크기와 성능

- **크기**: B.3의 모듈은 26KB, wasm-bindgen 모듈은 88KB(`HashMap`과 서식화 코드 포함), WASI 프로그램은 108KB였습니다. 웹에서는 내려받는 크기가 곧 시작 시간이므로 `opt-level = "z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`(25장)와 `wasm-opt`(Binaryen) 후처리로 더 줄입니다. 서식화(`format!`, `{:?}`)와 패닉 메시지가 크기의 큰 부분을 차지합니다.
- **경계 비용**: wasm 안의 계산은 빠르지만, 경계를 넘는 호출과 문자열 변환은 비쌉니다. 작은 함수를 자바스크립트에서 수백만 번 부르기보다, 큰 작업을 한 번에 넘기고 결과를 메모리에서 한 번에 읽는 설계가 낫습니다. 생명 게임에서 칸을 하나씩 묻지 않고 배열 전체를 보게 한 것이 그 예입니다.
- **스레드와 SIMD**: wasm에는 SIMD(`core::arch::wasm32`)와 공유 메모리 기반 스레드 제안이 있지만, 스레드는 브라우저의 보안 헤더 설정과 nightly 기능이 필요한 등 아직 제약이 많습니다.

## B.7 흔한 실수

이 절의 항목들은 컴파일 오류가 아니라 실행 시간이나 설계의 실수입니다. 이 책의 환경에서 실행해 확인한 것은 그렇다고 밝힙니다.

**`wasm32-unknown-unknown`에서 `std`의 운영체제 기능을 씀.** 이 타깃에서도 `std::fs::read`나 `SystemTime::now()`는 **컴파일됩니다**. 하지만 실행하면 파일 함수는 "operation not supported on this platform" 오류를 돌려주고, `SystemTime::now()`는 패닉합니다. 직접 실행해 보니 그 패닉은 자바스크립트에서 메시지 없이 `RuntimeError: unreachable` 예외로만 보였습니다. 이 타깃에는 패닉 메시지를 출력할 곳이 없기 때문이며, 개발 중에는 `console_error_panic_hook` 크레이트로 패닉 메시지를 `console.error`에 보내게 하면 디버깅이 훨씬 쉬워집니다. 브라우저용 코드에서는 `web-sys`/`js-sys`로 자바스크립트 API를 쓰고(시간은 `js_sys::Date::now()`), 그런 의존성을 쓰는 크레이트가 이 타깃을 지원하는지 확인하십시오. `getrandom`처럼 운영체제 기능에 기대는 크레이트는 이 타깃에서 별도의 기능 플래그를 켜야 합니다.

**CLI와 크레이트의 버전이 다름.** `wasm-bindgen` CLI는 `.wasm` 안에 매크로가 남긴 정보를 읽으므로 크레이트와 **정확히 같은 버전**이어야 합니다. 이 책의 예제는 `wasm-bindgen = "=0.2.130"`으로 버전을 고정했습니다. 버전이 다르면 CLI가 형식이 맞지 않는다는 오류를 내고 멈춥니다(이 경우는 이 책의 환경에서 재현하지 않았습니다).

**Rust 객체를 해제하지 않음.** B.3의 `universe_free`나 B.4의 `free()`를 부르지 않으면 wasm 메모리가 샙니다. 페이지를 오래 열어 두는 웹 앱에서는 메모리가 계속 자랍니다.

**오래된 메모리 뷰.** `Uint8Array`를 한 번 만들어 두고 계속 쓰다가, Rust 쪽 할당으로 메모리가 늘어나면 그 뷰는 분리된(detached) 버퍼를 가리켜 길이가 0이 됩니다. Rust 함수를 부른 뒤에는 뷰를 다시 만드십시오.

**경계를 너무 자주 넘음.** 데이터 하나마다 Rust 함수를 부르면 계산보다 호출과 변환 비용이 커서 자바스크립트로만 짠 것보다 느려질 수 있습니다. 25장의 원칙대로 측정한 뒤, 일을 크게 묶어서 넘기십시오.

## 요약

- wasm 모듈은 정수와 실수만 주고받고, 선형 메모리 하나를 쓰며, 호스트가 준 함수만 가져와 쓸 수 있는 샌드박스다. Rust의 포인터는 선형 메모리 안의 오프셋이다.
- `wasm32-unknown-unknown`은 자바스크립트 호스트용(운영체제 기능 없음), `wasm32-wasip1`은 WASI 런타임용(인수, 입출력, 허락된 파일, 시계)이다.
- 손으로 쓴 경계는 30장의 C ABI와 같다. 문자열은 (포인터, 길이)와 할당/해제 함수로, 구조체는 `#[repr(C)]`로, 객체는 불투명 핸들로 넘긴다. 자바스크립트는 `Uint8Array`로 wasm 메모리를 복사 없이 볼 수 있지만, 메모리가 늘어나면 뷰를 다시 만들어야 한다.
- `wasm-bindgen`은 문자열 변환, 클래스, 예외, 자바스크립트 함수 가져오기를 자동화하고 TypeScript 선언을 생성한다. CLI와 크레이트의 버전은 같아야 하고, Rust 객체는 `free()`로 해제한다.
- WASI는 능력 기반 보안으로, 호스트가 열어 준 디렉터리만 모듈에 보인다.
- 경계 비용과 바이너리 크기가 wasm 설계의 주된 고려 사항이다.

## 퀴즈

**문제 1.** 다음 Rust 함수를 `#[unsafe(no_mangle)] pub extern "C"`로 wasm에 내보내려고 합니다. 그대로 내보낼 수 있는 것은 무엇일까요?

1. `fn area(w: f64, h: f64) -> f64`
2. `fn shout(s: &str) -> String`
3. `fn first(v: Vec<u32>) -> Option<u32>`

<details>
<summary>정답 보기</summary>

**1번**입니다. `f64`는 wasm의 값 타입입니다. `&str`(포인터와 길이 쌍), `String`, `Vec`, `Option`은 wasm 값 타입으로 표현할 수 없으므로, (포인터, 길이) 정수와 할당 규약으로 바꾸거나 `wasm-bindgen`을 써야 합니다. 참고로 `extern "C"`에서 `Option<u32>`는 FFI 안전하지 않다는 경고도 납니다(30장).

</details>

**문제 2.** 자바스크립트에서 `"🦀"`(게 이모지)의 `length`는 2이고, Rust로 넘긴 뒤 `len()`은 4입니다. 각각 무엇을 센 것일까요?

<details>
<summary>정답 보기</summary>

자바스크립트의 `length`는 **UTF-16 코드 단위** 수입니다. 게 이모지는 기본 다국어 평면 밖의 문자라 서로게이트 쌍(2단위)으로 표현됩니다. Rust의 `len()`은 **UTF-8 바이트** 수이고, 같은 문자는 4바이트입니다. `chars().count()`는 1(유니코드 스칼라 값의 수)입니다. 경계를 넘는 위치나 길이를 계산할 때 단위를 혼동하면 문자열이 잘못 잘립니다.

</details>

**문제 3.** WASI 예제에서 모듈이 `/etc/passwd`를 읽으려고 하면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**읽을 수 없습니다.** 호스트가 열어 준 디렉터리는 `/data`(실제로는 임시 디렉터리)뿐이므로, 그 밖의 경로는 모듈에게 존재하지 않습니다. `std::fs::read_to_string`은 오류를 돌려줍니다. 네이티브 프로그램과 같은 코드라도 실행 권한은 호스트가 정하는 것이 WASI의 능력 기반 보안입니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/appb-wasm/src/solutions.rs`와 `code/appb-wasm-bindgen/src/solutions.rs`에 있습니다.

### 연습 문제 1: 출력 포인터

`text_stats`는 정적 변수에 결과를 두어, 결과를 읽기 전에 다른 호출이 덮어쓸 수 있습니다. 호출자가 준비한 메모리에 결과를 쓰는 `text_stats_into(ptr, len, out) -> u32`(성공 0, UTF-8 오류 1)를 만드십시오. `out`이 4바이트로 정렬되어 있지 않을 수 있다면 어떻게 써야 할까요?

<details>
<summary>정답 보기</summary>

`out.write_unaligned(stats(text))`로 씁니다. 자바스크립트가 `alloc_bytes(16)`으로 받은 버퍼는 `Vec<u8>`의 할당이므로 정렬이 1바이트만 보장됩니다. `*out = value`는 `out`이 `TextStats`의 정렬(4바이트)을 지킨다고 가정하므로, 정렬되지 않은 주소라면 정의되지 않은 동작입니다. 30장의 "출력 포인터로 결과를, 반환값으로 오류 코드를" 관례를 wasm에 적용한 것이며, 정적 변수를 없앴으므로 재진입에도 안전합니다.

</details>

### 연습 문제 2: 칸을 비트로 압축하기

생명 게임의 칸 배열을 8칸당 1바이트로 압축하는 `pack_cells`와 되돌리는 `unpack_cells`를 만드십시오. 이것이 wasm에서 어떤 이점과 비용이 있을까요?

<details>
<summary>정답 보기</summary>

칸 `i`를 바이트 `i / 8`의 비트 `i % 8`에 둡니다. 메모리와 자바스크립트로 넘기는 데이터가 8분의 1이 되어 큰 격자에서 캐시 효율과 전송량이 좋아집니다. 대신 자바스크립트 쪽에서 비트를 풀어야 하고, Rust 쪽의 이웃 계산도 비트 연산이 됩니다. "Rust and WebAssembly" 안내서의 생명 게임 튜토리얼이 같은 최적화를 `fixedbitset` 크레이트로 보여 줍니다. 무엇이 병목인지(계산인지, 경계 전송인지, 그리기인지) 먼저 측정하는 것이 순서입니다.

</details>

### 연습 문제 3: wasm-bindgen 클래스 확장하기

`WordCounter`에 다른 카운터의 결과를 더하는 `merge(&mut self, other: &WordCounter)`와, 자바스크립트에서 `countOf`라는 이름으로 보이는 `count_of(&self, word: &str) -> u32`를 추가하십시오. `merge`에 넘긴 자바스크립트 객체는 그 뒤에도 쓸 수 있을까요?

<details>
<summary>정답 보기</summary>

`#[wasm_bindgen] impl WordCounter` 블록을 하나 더 만들어 메서드를 추가하고, 이름은 `#[wasm_bindgen(js_name = countOf)]`로 바꿉니다. `&WordCounter`로 받으면 wasm-bindgen은 그 객체를 **빌려서** 넘기므로 자바스크립트 쪽 객체는 그대로 쓸 수 있습니다(`b still usable: 2`). 반대로 `other: WordCounter`처럼 값으로 받으면 소유권이 Rust로 넘어가, 자바스크립트 쪽 핸들은 무효가 되고 다시 쓰면 예외가 납니다. Rust의 소유권 규칙이 경계 너머 자바스크립트 API의 의미까지 정하는 것입니다.

</details>

## 더 읽을거리

- 『Rust and WebAssembly』 안내서(rustwasm.github.io/docs/book): 생명 게임을 브라우저에서 만드는 튜토리얼
- 『The wasm-bindgen Guide』: 지원되는 타입, 속성, `web-sys`/`js-sys` 사용법
- WebAssembly 명세(webassembly.org)와 MDN의 WebAssembly 문서
- WASI 문서(wasi.dev)와 Wasmtime 안내서: 능력 기반 보안과 컴포넌트 모델
- Leptos, Yew, Dioxus: Rust로 웹 프론트엔드를 만드는 프레임워크
- `wasm-pack`, Trunk, `wasm-opt`(Binaryen) 문서
