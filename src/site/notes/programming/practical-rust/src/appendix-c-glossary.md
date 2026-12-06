---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/appendix-c-glossary/","dg-note-properties":{}}
---


# 부록 C. 용어 대조표

이 책은 Rust 용어를 한국어로 옮기되, 처음 나올 때 영어를 함께 적었습니다(「이 책의 구성과 읽는 법」 참고). 이 부록은 그 번역어를 영어 원어와 함께 모으고, 다른 한국어 자료에서 마주칠 수 있는 표기를 덧붙입니다. 영어 문서, 컴파일러 메시지, 크레이트 문서를 읽을 때 사전처럼 쓰십시오.

## 표기 원칙

- **뜻이 분명한 한국어가 있으면 옮긴다.** 소유권(ownership), 차용(borrowing), 이동(move), 열거형(enum), 구조체(struct)처럼 씁니다.
- **업계에서 소리 나는 대로 쓰는 말은 음차한다.** 트레이트, 클로저, 퓨처, 크레이트, 라이프타임, 슬라이스, 이터레이터처럼 한국어 개발자 사이에서 이미 굳어진 말은 억지로 옮기지 않았습니다.
- **코드에 그대로 나오는 이름은 영어로 둔다.** `Send`, `Sync`, `Waker`, `Pin`, `PhantomData`처럼 타입이나 트레이트 이름 자체를 가리킬 때는 번역하지 않습니다.
- **한 개념에는 한 번역어.** 같은 책 안에서 표기가 흔들리지 않도록 했습니다. 다만 같은 영어 단어가 다른 개념을 가리키는 경우(예: invariant는 "항상 성립해야 하는 조건"이면 불변 조건, 분산의 한 종류이면 불변성)는 뜻에 따라 다르게 옮겼습니다.

한국어 Rust 자료의 표기는 아직 하나로 통일되어 있지 않습니다. 예를 들어 Rust 공식 입문서의 한국어 번역판인 『러스트 프로그래밍 언어』(doc.rust-kr.org)는 borrowing을 "대여", reference를 "참조자"로 옮기고, 구글의 Comprehensive Rust 한국어판은 같은 개념에 "빌림"과 "대여"를 함께 씁니다. lifetime도 자료에 따라 "라이프타임", "수명", "생명주기"로 다양하게 쓰입니다. 아래 표의 "다른 표기" 열은 이런 대안을 모은 것이며, 어느 쪽이 옳다는 뜻은 아닙니다. 영어 원어를 알아 두면 어떤 자료를 읽든 같은 개념을 알아볼 수 있습니다.

## 1부·2부: 기초와 핵심

| 이 책의 표기 | 영어 | 다른 표기, 참고 |
|---|---|---|
| 소유권 | ownership | |
| 소유자 | owner | |
| 이동 | move | |
| 복사 | copy | `Copy` 트레이트 |
| 복제 | clone | `Clone` 트레이트 |
| 해제 | drop | `Drop` 트레이트. "드롭"이라고도 함 |
| 차용 | borrowing | 대여, 빌림 |
| 차용 검사기 | borrow checker | 대여 검사기, 빌림 검사기 |
| 참조 | reference | 참조자 |
| 공유 참조 / 가변 참조 | shared reference / mutable reference | 불변 참조 |
| 역참조 | dereference | |
| 재차용 | reborrow | |
| 슬라이스, 문자열 슬라이스 | slice, string slice | |
| 섀도잉 | shadowing | 가리기 |
| 가변성 | mutability | |
| 표현식 / 문장 | expression / statement | 식 / 구문 |
| 스코프, 범위 | scope | 유효 범위 |
| 임시 값 | temporary | |
| 구조체 / 튜플 구조체 / 유닛 구조체 | struct / tuple struct / unit struct | |
| 열거형, 변형 | enum, variant | 배리언트 |
| 패턴, 패턴 매칭 | pattern, pattern matching | |
| 갈래 | (match) arm | 팔, 암 |
| 구조 분해 | destructuring | |
| 바인딩 | binding | |
| 연관 함수 / 메서드 | associated function / method | |
| 오류 전파 | error propagation | `?` 연산자 |
| 복구 가능한 오류 / 복구 불가능한 오류 | recoverable / unrecoverable error | |
| 패닉 | panic | |
| 언와인딩 | unwinding | 스택 풀기, 되감기 |
| 오버플로 | overflow | 넘침 |
| 컬렉션 | collection | |
| 제네릭 | generics | 일반화 |
| 상수 제네릭 | const generics | |
| 단형화 | monomorphization | |
| 트레이트 | trait | 특성 |
| 트레이트 바운드 | trait bound | 트레이트 경계 |
| 기본 구현 | default implementation | |
| 고아 규칙 | orphan rule | |
| 블랭킷 구현 | blanket implementation | 포괄 구현 |
| 라이프타임 | lifetime | 수명, 생명주기 |
| 라이프타임 생략 규칙 | lifetime elision rules | |
| 정적 라이프타임 | `'static` | |

## 3부: 중급

| 이 책의 표기 | 영어 | 다른 표기, 참고 |
|---|---|---|
| 클로저 | closure | |
| 캡처 | capture | 포획 |
| 이터레이터 | iterator | 반복자 |
| 어댑터 | (iterator) adapter | |
| 소비 | consume | 이터레이터를 소비하는 메서드 |
| 지연 평가, 게으른 | lazy | |
| 스마트 포인터 | smart pointer | |
| 참조 카운트 | reference counting | 참조 카운팅 |
| 약한 참조 | weak reference | |
| 순환 참조 | reference cycle | |
| 내부 가변성 | interior mutability | |
| 스레드 | thread | |
| 채널 | channel | |
| 생산자 / 소비자 | producer / consumer | |
| 뮤텍스 | mutex | `Mutex` |
| 데이터 경쟁 | data race | |
| 경쟁 조건 | race condition | |
| 교착 상태 | deadlock | |
| 자동 트레이트 | auto trait | `Send`, `Sync` |
| 모듈, 크레이트, 패키지, 워크스페이스 | module, crate, package, workspace | |
| 크레이트 루트 | crate root | |
| 가시성 | visibility | |
| 다시 공개 | re-export | |
| 프렐류드 | prelude | |
| 기능, 기능 플래그 | feature (flag) | 피처 |
| 에디션 | edition | 판 |
| 속성 | attribute | 애트리뷰트 |
| 문서 주석, 문서 테스트 | doc comment, doctest | |
| 단위 테스트 / 통합 테스트 | unit test / integration test | |
| 속성 기반 테스트 | property-based testing | |
| 스레드 풀 | thread pool | |

## 4부: 고급

| 이 책의 표기 | 영어 | 다른 표기, 참고 |
|---|---|---|
| 연관 타입 | associated type | |
| 연관 상수 | associated constant | |
| 상위 트레이트 | supertrait | 슈퍼트레이트 |
| 트레이트 객체 | trait object | `dyn Trait` |
| dyn 호환 | dyn compatible | 예전 이름은 객체 안전(object safe) |
| 정적 디스패치 / 동적 디스패치 | static / dynamic dispatch | |
| 뉴타입, 뉴타입 패턴 | newtype (pattern) | |
| 타입 상태 패턴 | typestate pattern | |
| 마커 트레이트 | marker trait | |
| 제로 비용 추상화 | zero-cost abstraction | |
| 분산, 공변성, 불변성 | variance, covariance, invariance | 변성 |
| 고차 트레이트 바운드 | higher-ranked trait bound (HRTB) | `for<'a>` |
| 터보피시 | turbofish | `::<>` |
| 비동기 | asynchronous | |
| 퓨처 | future | |
| 태스크 | task | |
| 런타임 | runtime | |
| 선언적 매크로 | declarative macro (`macro_rules!`) | |
| 절차적 매크로 | procedural macro | |
| 위생 | hygiene | |
| 토큰 트리 | token tree | |
| 파생 | derive | |
| 프로파일러, 벤치마크 | profiler, benchmark | |
| 정렬, 채움 | alignment, padding | |
| 니치 최적화 | niche optimization | |
| 캐시 라인 | cache line | |

## 5부: 초고급과 부록

| 이 책의 표기 | 영어 | 다른 표기, 참고 |
|---|---|---|
| 정의되지 않은 동작 | undefined behavior (UB) | 미정의 동작 |
| 원시 포인터 | raw pointer | 로 포인터 |
| 건전성, 건전하다 | soundness, sound | |
| 불변 조건 | invariant | 불변식 |
| 실행기 | executor | 익스큐터 |
| 리액터 | reactor | |
| 실행 큐 | run queue | |
| 깨우기, 잃어버린 깨우기 | wake-up, lost wake-up | |
| 고정, 핀 | pinning, pin | `Pin` |
| 자기 참조 구조체 | self-referential struct | |
| 구조적 핀 고정, 핀 투영 | structural pinning, pin projection | |
| 협조적 스케줄링 | cooperative scheduling | |
| 작업 훔치기 | work stealing | |
| 엣지 트리거 / 레벨 트리거 | edge-triggered / level-triggered | |
| 논블로킹 | non-blocking | |
| 외부 함수 인터페이스 | foreign function interface (FFI) | |
| 호출 규약, ABI | calling convention, application binary interface | |
| 불투명 타입, 불투명 핸들 | opaque type, opaque handle | |
| 트램펄린 | trampoline | |
| 빌드 스크립트 | build script (`build.rs`) | |
| 원자적 연산 | atomic operation | |
| 읽기-수정-쓰기 | read-modify-write (RMW) | |
| 비교 후 교환 | compare-and-swap (CAS) | `compare_exchange` |
| 잃어버린 갱신 | lost update | |
| 메모리 순서 | memory ordering | |
| happens-before 관계 | happens-before | 선행 관계 |
| 펜스 | fence | 메모리 장벽(memory barrier) |
| 저장 버퍼 | store buffer | |
| 거짓 공유 | false sharing | |
| 스핀 락 | spin lock | |
| 모델 검사 | model checking | |
| 할당자, 전역 할당자 | allocator, global allocator | |
| 범프 할당자 | bump allocator | |
| 독립 실행형 | freestanding | |
| 진입점 | entry point | |
| 패닉 처리기 | panic handler | |
| 선형 메모리 | linear memory | |
| 가져오기 / 내보내기 | import / export | |
| 능력 기반 보안 | capability-based security | |

## 자주 보는 영어 약어

| 약어 | 원어 | 이 책에서 나온 곳 |
|---|---|---|
| ABI | Application Binary Interface | 30장 |
| CAS | Compare-And-Swap | 31장 |
| FFI | Foreign Function Interface | 30장 |
| HAL / PAC | Hardware Abstraction Layer / Peripheral Access Crate | 부록 A |
| HRTB | Higher-Ranked Trait Bound | 22장 |
| MSRV | Minimum Supported Rust Version | 19장, 25장 |
| RAII | Resource Acquisition Is Initialization | 4장, 17장 |
| RMW | Read-Modify-Write | 31장 |
| UB | Undefined Behavior | 27장 |
| WASI | WebAssembly System Interface | 부록 B |

## 더 읽을거리

- 『The Rust Programming Language』와 한국어 번역판 『러스트 프로그래밍 언어』(doc.rust-kr.org)
- 『The Rust Reference』의 용어 정의와 『Rust Compiler Development Guide』의 용어집(Glossary)
- 구글 Comprehensive Rust 한국어판(google.github.io/comprehensive-rust/ko)
- 컴파일러 오류 코드 색인(doc.rust-lang.org/error_codes): 이 책의 "흔한 실수" 절에 나온 E로 시작하는 코드의 공식 설명
