---
{"dg-publish":true,"permalink":"/programming/practical-rust/readme/","dg-note-properties":{}}
---


# 실전 Rust: 기초부터 언어 내부까지

저자: goose

다른 언어 경험이 있는 개발자를 위한 Rust 강좌입니다. 기초 문법에서 시작해 unsafe, 비동기 런타임 내부, 절차적 매크로, FFI, 메모리 순서까지 다룹니다. 모든 장은 이론, 예제, 흔한 실수와 컴파일러 메시지 해설, 퀴즈, 연습 문제로 구성됩니다.

- 기준: Rust 2024 에디션, Rust 1.85 이상 (예제는 Rust 1.97과 최소 지원 버전 1.85 모두에서 검증)
- 형식: mdBook 원고(`src/`) + 실행 가능한 예제 워크스페이스(`code/`)

## 현재 원고 상태

| 상태 | 내용 |
|---|---|
| 완료 | 서문, 이 책의 구성과 읽는 법, 전체 목차와 학습 로드맵 |
| 완료 | 1부 기초 전체 (1~6장) |
| 완료 | 2부 핵심 전체 (7~14장) |
| 완료 | 3부 중급 전체 (15~21장) |
| 완료 | 4부 고급 전체 (22~26장) |
| 완료 | 5부 전체 (27~32장) |
| 완료 | 부록 A no_std 입문, 부록 B WebAssembly 입문, 부록 C 용어 대조표 |

## 디렉터리 구조

```text
.
├── book.toml              # mdBook 설정
├── src/                   # 원고 (마크다운)
│   ├── SUMMARY.md         # 목차 (mdBook)
│   ├── preface.md
│   ├── how-to-read.md
│   ├── toc.md             # 상세 목차와 학습 로드맵
│   ├── ch01-getting-started.md … ch06-project-todo-cli.md   # 1부
│   ├── ch07-structs.md … ch14-project-todo-cli.md           # 2부
│   ├── ch15-closures.md … ch21-project-web-server.md        # 3부
│   ├── ch22-advanced-traits.md … ch26-project-chat-server.md # 4부
│   ├── ch27-unsafe.md … ch32-project-mini-runtime.md     # 5부
│   └── appendix-a-no-std.md … appendix-c-glossary.md      # 부록
├── code/                  # Cargo 워크스페이스: 모든 예제와 정답
│   └── appa-freestanding/ # 부록 A의 독립 실행형 프로그램(별도 워크스페이스)
└── tools/
    ├── expand_includes.py # 원고에 예제 파일을 삽입
    ├── check_snippets.py  # 원고의 모든 Rust 코드 블록을 컴파일 검증
    └── verify.sh          # 전체 검증
```

## 읽기

마크다운 뷰어로 `src/`의 파일을 바로 읽을 수 있습니다. 웹 책으로 보려면:

```bash
cargo install mdbook
mdbook serve --open
```

## 예제 실행과 검증

```bash
cd code
cargo run -p ch04-ownership --example ex01_scope   # 예제 실행
cargo test                                          # 정답, 퀴즈, 컴파일 실패 예제 검증
```

원고와 코드 전체를 한 번에 검증하려면 책의 루트에서 `./tools/verify.sh`를 실행합니다(크레이트가 30개를 넘어 전체 검증에 5분 이상 걸립니다). 최소 지원 버전 검사도 함께 하려면 1.85 툴체인의 `bin` 디렉터리를 `MSRV_TOOLCHAIN_BIN` 환경 변수로 지정합니다(예: `MSRV_TOOLCHAIN_BIN=$(dirname $(rustup which --toolchain 1.85 rustc)) ./tools/verify.sh`). 31장의 loom 모델 검사(`RUSTFLAGS="--cfg loom"`로 별도 빌드)도 이 스크립트가 함께 실행합니다.

30장(FFI)은 C 컴파일러가, 32장(미니 async 런타임)은 리눅스(epoll)가 필요합니다. 32장의 크레이트는 다른 운영체제에서 비어 있는 상태로 빌드되므로 워크스페이스 전체 빌드는 막지 않습니다. 부록 A의 독립 실행형 프로그램(`code/appa-freestanding`)은 리눅스 x86_64 전용이며, 부록 B의 wasm 예제를 실행하려면 `rustup target add wasm32-unknown-unknown wasm32-wasip1`, Node.js, 그리고 `cargo install wasm-bindgen-cli --version 0.2.130`이 필요합니다. `verify.sh`는 이 도구들이 있을 때만 해당 단계를 실행합니다(wasm 타깃이 다른 툴체인에 있다면 `WASM_TOOLCHAIN_BIN`으로 지정).
