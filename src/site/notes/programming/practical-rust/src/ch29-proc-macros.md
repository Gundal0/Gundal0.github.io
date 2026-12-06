---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch29-proc-macros/","dg-note-properties":{}}
---


# 29장 절차적 매크로

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 절차적 매크로가 컴파일의 어느 단계에서 무엇을 받아 무엇을 돌려주는지 설명할 수 있다.
> - 파생 매크로(`#[derive(...)]`), 속성 매크로(`#[...]`), 함수형 매크로(`name!(...)`)를 작성할 수 있다.
> - `syn`으로 입력을 구문 트리로 해석하고, `quote`로 코드를 생성할 수 있다.
> - 도우미 속성(`#[describe(skip)]`)과 속성 인수(`#[retry(times = 5)]`)를 해석할 수 있다.
> - 스팬을 이용해 사용자의 코드에서 정확한 위치를 가리키는 오류를 보고할 수 있다.
> - 매크로 로직을 컴파일러 밖에서 단위 테스트하고, 사용자 입장의 통합 테스트와 실패 테스트를 작성할 수 있다.

24장의 선언적 매크로는 토큰 패턴을 맞춰 전개하는 규칙이었습니다. 이 장의 **절차적 매크로(procedural macro)** 는 **토큰을 받아 토큰을 돌려주는 Rust 함수**입니다. 패턴 매칭의 제약이 없으므로 임의의 계산을 할 수 있고, 그래서 `#[derive(Serialize)]`, `#[tokio::main]`, `#[derive(Error)]` 같은 강력한 매크로를 만들 수 있습니다. (`#[derive(Debug)]`와 `#[test]`는 컴파일러에 내장된 매크로이지만 하는 일은 같은 종류입니다.) 9장에서 쓴 `thiserror`의 `#[derive(Error)]`가 바로 절차적 매크로입니다.

절차적 매크로는 강력한 만큼 비용도 큽니다. 별도의 크레이트가 필요하고, 컴파일 시간이 늘고, 디버깅이 어렵습니다. 24장 설계 관점의 "매크로는 마지막 수단"이 여기서는 더 강하게 적용됩니다. 이 장에서는 그 비용을 줄이는 방법, 특히 **좋은 오류 메시지**와 **테스트 전략**에 많은 지면을 씁니다.

이 장의 코드는 두 크레이트로 이루어집니다. `code/ch29-proc-macros`는 매크로를 정의하고, `code/ch29-macros-demo`는 그것을 사용자 입장에서 씁니다. 의존성으로는 작성 시점의 최신 버전인 `syn` 3을 썼습니다. 이 장에서 쓴 `syn`의 API는 2.x에서도 같은 이름으로 존재하므로, 2.x를 쓰는 기존 코드를 읽는 데도 그대로 도움이 됩니다.

## 29.1 TokenStream과 컴파일 단계

### 별도의 크레이트

절차적 매크로는 **컴파일러 안에서 실행되는** 코드이므로 특별한 종류의 크레이트에 둡니다.

```toml
# code/ch29-proc-macros/Cargo.toml
[lib]
proc-macro = true

[dependencies]
syn = { version = "3", features = ["full"] }
quote = "1"
proc-macro2 = "1"
```

`proc-macro = true`인 크레이트는 컴파일러가 동적으로 불러와 실행하는 플러그인으로 빌드됩니다. 이 크레이트는 `#[proc_macro]`, `#[proc_macro_derive]`, `#[proc_macro_attribute]`가 붙은 함수 외에는 아무것도 공개할 수 없고, 정의한 매크로를 **자기 자신 안에서는 쓸 수 없습니다.** 그래서 매크로를 쓰는 코드와 테스트는 다른 크레이트에 둡니다. `serde`가 `serde`와 `serde_derive` 두 크레이트로 나뉘어 있는 이유입니다.

### 무엇을 받고 무엇을 돌려주나

```text
 소스 코드 ──토큰화──▶ 토큰 ──[매크로 전개]──▶ 토큰 ──구문 분석──▶ 타입 검사 ──▶ ...
                               ▲
                     proc_macro 함수: TokenStream → TokenStream
```

절차적 매크로는 **이름 해석과 타입 검사보다 앞서** 실행됩니다. 매크로가 받는 것은 토큰의 흐름(`TokenStream`)뿐이며, 그 안의 `String`이 표준 라이브러리의 `String`인지, `Option`이 정말 `std::option::Option`인지 알 수 없습니다. 타입 정보가 없다는 이 제약은 29.5절의 `Builder`에서 실제로 부딪힙니다.

`TokenStream`은 24장의 토큰 트리(`tt`)의 나열입니다. 식별자, 리터럴, 구두점, 괄호로 묶인 그룹으로 이루어지며, 각 토큰은 소스 코드의 위치를 나타내는 **스팬(span)** 을 가지고 있습니다. 스팬이 29.6절의 정확한 오류 메시지를 가능하게 합니다.

### 세 종류의 매크로

| 종류 | 사용 형태 | 정의 | 받는 것 | 돌려주는 것 |
|---|---|---|---|---|
| 파생 | `#[derive(Describe)]` | `#[proc_macro_derive(Describe)]` | 구조체/열거형/공용체 정의 | **추가할** 항목(대개 `impl` 블록) |
| 속성 | `#[retry(times = 5)]` | `#[proc_macro_attribute]` | 속성 인수 + 붙은 항목 | 항목을 **대체할** 토큰 |
| 함수형 | `hex!("de ad")` | `#[proc_macro]` | 괄호 안의 토큰 | 그 자리를 대체할 토큰 |

파생 매크로는 원래 항목을 **바꿀 수 없고** 무언가를 덧붙이기만 합니다. 속성 매크로는 원래 항목을 받아 **완전히 다른 것으로** 바꿀 수 있습니다. 이 차이가 각각의 용도를 정합니다.

**목록 29-1** 매크로 진입점 (`code/ch29-proc-macros/src/lib.rs`)

```rust,ignore
//! # 29장 절차적 매크로
//!
//! 이 크레이트는 컴파일러 안에서 실행된다(`proc-macro = true`). 공개할 수 있는 것은
//! `#[proc_macro*]` 함수뿐이며, 실제 로직은 하위 모듈에서 `proc_macro2` 타입으로 작성해
//! 일반 단위 테스트로 검사한다.

use proc_macro::TokenStream;
use syn::{DeriveInput, ItemFn, LitStr, parse_macro_input};

mod builder;
mod describe;
mod enum_str;
mod hex;
mod retry;

/// `fn describe(&self) -> String`을 생성한다. 필드 속성 `#[describe(skip)]`,
/// `#[describe(rename = "...")]`를 지원한다.
#[proc_macro_derive(Describe, attributes(describe))]
pub fn derive_describe(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);
    describe::expand(&input).unwrap_or_else(syn::Error::into_compile_error).into()
}

/// 빌더 타입 `<이름>Builder`를 생성한다(연습 문제 2).
#[proc_macro_derive(Builder)]
pub fn derive_builder(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);
    builder::expand(&input).unwrap_or_else(syn::Error::into_compile_error).into()
}

/// 단위 변형만 가진 열거형에 `Display`, `FromStr`, `ALL`을 생성한다(연습 문제 4).
#[proc_macro_derive(EnumStr, attributes(name))]
pub fn derive_enum_str(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);
    enum_str::expand(&input).unwrap_or_else(syn::Error::into_compile_error).into()
}

/// `Result`를 돌려주는 함수를 실패하면 다시 시도하는 함수로 바꾼다.
/// `#[retry]`(기본 3번) 또는 `#[retry(times = 5)]`.
#[proc_macro_attribute]
pub fn retry(args: TokenStream, item: TokenStream) -> TokenStream {
    let func = parse_macro_input!(item as ItemFn);
    retry::expand(args.into(), func).unwrap_or_else(syn::Error::into_compile_error).into()
}

/// 16진수 문자열 리터럴을 컴파일 시간에 바이트 배열로 바꾼다. `hex!("de ad be ef")`.
#[proc_macro]
pub fn hex(input: TokenStream) -> TokenStream {
    let lit = parse_macro_input!(input as LitStr);
    hex::expand(&lit).unwrap_or_else(syn::Error::into_compile_error).into()
}
```

진입점 함수들은 모두 같은 모양입니다. `parse_macro_input!`으로 입력을 `syn`의 구문 트리로 해석하고, 실제 로직은 하위 모듈의 `expand` 함수에 맡기며, 그 결과가 오류면 `into_compile_error()`로 컴파일 오류를 내는 토큰으로 바꿉니다. 이 구조가 29.7절의 테스트 전략의 바탕입니다.

## 29.2 파생 매크로

첫 매크로는 구조체와 열거형에 사람이 읽기 좋은 설명을 돌려주는 `describe` 메서드를 만드는 `#[derive(Describe)]`입니다. 표준 `Debug`와 비슷하지만, 필드별로 숨기거나(`skip`) 이름을 바꿀(`rename`) 수 있습니다.

**예제 29-1** 파생 매크로 Describe (`code/ch29-macros-demo/examples/ex01_derive.rs`)

```rust,ignore
//! 예제 29-1: 파생 매크로 Describe.
//! 실행: cargo run -p ch29-macros-demo --example ex01_derive

use ch29_macros_demo::{Account, Describe};

#[derive(Describe)]
struct Point {
    x: i32,
    y: i32,
}

#[derive(Describe)]
struct Meters(f64);

#[derive(Describe)]
struct Marker;

#[derive(Describe)]
enum Shape {
    Circle { r: f64 },
    Square(f64),
    Empty,
}

#[derive(Describe)]
struct Wrapper<T: std::fmt::Debug> {
    inner: T, // generics are carried over by split_for_impl
}

fn main() {
    println!("{}", Point { x: 1, y: -2 }.describe());
    println!("{}", Meters(3.5).describe());
    println!("{}", Marker.describe());
    for s in [Shape::Circle { r: 1.0 }, Shape::Square(2.0), Shape::Empty] {
        print!("{}  ", s.describe());
    }
    println!();
    println!("{}", Wrapper { inner: vec![1, 2] }.describe());
    let acc = Account { owner: "ferris".into(), password_hash: "secret!".into(), balance: 1050 };
    println!("{}", acc.describe());
}
```

```text
Point { x: 1, y: -2 }
Meters(3.5)
Marker
Shape::Circle { r: 1.0 }  Shape::Square(2.0)  Shape::Empty
Wrapper { inner: [1, 2] }
Account { owner: "ferris", balance_cents: 1050 }
```

`Account`는 데모 크레이트의 `lib.rs`에 다음과 같이 정의되어 있습니다. 비밀번호 해시는 출력에서 빠지고, `balance`는 `balance_cents`라는 이름으로 나옵니다.

```rust,ignore
#[derive(Debug, Describe)]
pub struct Account {
    pub owner: String,
    #[describe(skip)]
    pub password_hash: String,
    #[describe(rename = "balance_cents")]
    pub balance: i64,
}
```

**목록 29-2** Describe의 구현 (`code/ch29-proc-macros/src/describe.rs`)

```rust,ignore
//! #[derive(Describe)]의 구현.

use proc_macro2::TokenStream;
use quote::quote;
use syn::{Data, DeriveInput, Fields, LitStr};

/// 필드 하나에 붙은 #[describe(...)] 속성의 해석 결과.
#[derive(Default)]
struct FieldOptions {
    skip: bool,
    rename: Option<String>,
}

fn field_options(attrs: &[syn::Attribute]) -> syn::Result<FieldOptions> {
    let mut opts = FieldOptions::default();
    for attr in attrs.iter().filter(|a| a.path().is_ident("describe")) {
        attr.parse_nested_meta(|meta| {
            if meta.path.is_ident("skip") {
                opts.skip = true;
                Ok(())
            } else if meta.path.is_ident("rename") {
                let s: LitStr = meta.value()?.parse()?;
                opts.rename = Some(s.value());
                Ok(())
            } else {
                Err(meta.error("expected `skip` or `rename = \"...\"`"))
            }
        })?;
    }
    Ok(opts)
}

pub fn expand(input: &DeriveInput) -> syn::Result<TokenStream> {
    let name = &input.ident;
    let name_str = name.to_string();
    let (impl_generics, ty_generics, where_clause) = input.generics.split_for_impl();

    let body = match &input.data {
        Data::Struct(s) => match &s.fields {
            Fields::Named(fields) => {
                let mut parts = Vec::new();
                for f in &fields.named {
                    let opts = field_options(&f.attrs)?;
                    if opts.skip {
                        continue;
                    }
                    let ident = f.ident.as_ref().expect("named field");
                    let label = opts.rename.unwrap_or_else(|| ident.to_string());
                    parts.push(quote! { format!("{}: {:?}", #label, self.#ident) });
                }
                quote! {
                    let parts: ::std::vec::Vec<::std::string::String> = vec![#(#parts),*];
                    format!("{} {{ {} }}", #name_str, parts.join(", "))
                }
            }
            Fields::Unnamed(fields) => {
                let mut parts = Vec::new();
                for (i, f) in fields.unnamed.iter().enumerate() {
                    if field_options(&f.attrs)?.skip {
                        continue;
                    }
                    let index = syn::Index::from(i);
                    parts.push(quote! { format!("{:?}", self.#index) });
                }
                quote! {
                    let parts: ::std::vec::Vec<::std::string::String> = vec![#(#parts),*];
                    format!("{}({})", #name_str, parts.join(", "))
                }
            }
            Fields::Unit => quote! { ::std::string::String::from(#name_str) },
        },
        Data::Enum(e) => {
            let arms = e.variants.iter().map(|v| {
                let vname = &v.ident;
                let label = format!("{name_str}::{vname}");
                match &v.fields {
                    Fields::Named(f) => {
                        let idents: Vec<_> = f.named.iter().map(|f| f.ident.as_ref().expect("named")).collect();
                        let names: Vec<String> = idents.iter().map(|i| i.to_string()).collect();
                        quote! {
                            #name::#vname { #(#idents),* } => {
                                let parts: ::std::vec::Vec<::std::string::String> =
                                    vec![#(format!("{}: {:?}", #names, #idents)),*];
                                format!("{} {{ {} }}", #label, parts.join(", "))
                            }
                        }
                    }
                    Fields::Unnamed(f) => {
                        // Bind tuple fields to fresh names: __0, __1, ...
                        let binds: Vec<_> = (0..f.unnamed.len()).map(|i| quote::format_ident!("__{}", i)).collect();
                        quote! {
                            #name::#vname(#(#binds),*) => {
                                let parts: ::std::vec::Vec<::std::string::String> = vec![#(format!("{:?}", #binds)),*];
                                format!("{}({})", #label, parts.join(", "))
                            }
                        }
                    }
                    Fields::Unit => quote! { #name::#vname => ::std::string::String::from(#label), },
                }
            });
            quote! { match self { #(#arms)* } }
        }
        Data::Union(u) => {
            return Err(syn::Error::new(u.union_token.span, "Describe cannot be derived for unions"));
        }
    };

    Ok(quote! {
        impl #impl_generics #name #ty_generics #where_clause {
            pub fn describe(&self) -> ::std::string::String {
                #body
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // The logic works on proc_macro2 types, so it can be unit-tested outside the compiler.
    #[test]
    fn expands_named_struct() {
        let input: DeriveInput = syn::parse_quote! {
            struct User { name: String, #[describe(skip)] password: String, #[describe(rename = "years")] age: u32 }
        };
        let out = expand(&input).unwrap().to_string();
        assert!(out.contains("\"name\""));
        assert!(out.contains("\"years\""));
        assert!(!out.contains("password"));
    }

    #[test]
    fn rejects_unions_and_bad_options() {
        let u: DeriveInput = syn::parse_quote! { union U { a: u32, b: f32 } };
        assert_eq!(expand(&u).unwrap_err().to_string(), "Describe cannot be derived for unions");
        let bad: DeriveInput = syn::parse_quote! { struct S { #[describe(hide)] x: u8 } };
        assert_eq!(expand(&bad).unwrap_err().to_string(), "expected `skip` or `rename = \"...\"`");
    }
}
```

구현을 단계별로 읽어 봅시다.

**1. 입력은 `DeriveInput`입니다.** 파생 매크로의 입력은 항상 구조체, 열거형, 공용체 중 하나이며, `syn::DeriveInput`이 그것을 표현합니다. `ident`(이름), `generics`(제네릭 매개변수), `data`(`Data::Struct`/`Enum`/`Union`)를 가집니다. 8장의 열거형과 `match`로 각 경우를 처리합니다.

**2. 필드의 모양에 따라 코드가 달라집니다.** 이름 있는 필드(`Fields::Named`), 튜플 필드(`Fields::Unnamed`), 유닛(`Fields::Unit`)을 각각 다르게 처리합니다. 튜플 구조체의 필드는 `self.0`처럼 숫자로 접근하는데, 숫자 `0`을 그냥 `quote!`에 넣으면 `0usize` 같은 리터럴이 되므로 `syn::Index::from(i)`로 필드 인덱스 토큰을 만듭니다. 열거형 변형의 튜플 필드는 `__0`, `__1` 같은 새 이름으로 묶습니다(`format_ident!`).

**3. 도우미 속성을 해석합니다.** `#[proc_macro_derive(Describe, attributes(describe))]`의 `attributes(describe)`는 "이 파생 매크로가 `#[describe(...)]`라는 속성을 쓴다"고 컴파일러에게 알립니다. 이것이 없으면 컴파일러는 `#[describe(skip)]`을 모르는 속성이라고 거부합니다. `field_options`는 `Attribute::parse_nested_meta`로 괄호 안의 `skip`과 `rename = "..."`을 하나씩 해석하고, 모르는 것이 오면 그 위치를 가리키는 오류를 돌려줍니다.

**4. 제네릭을 옮깁니다.** `input.generics.split_for_impl()`은 `impl<T: Debug>`, `Wrapper<T>`, `where ...`에 들어갈 세 조각을 돌려줍니다. 이것을 쓰지 않으면 `Wrapper<T>` 같은 제네릭 타입에서 매크로가 깨집니다. 예제의 `Wrapper`가 이것을 확인합니다.

**5. 절대 경로로 생성합니다.** 생성하는 코드에서 `::std::string::String`, `::std::vec::Vec`처럼 맨 앞에 `::`가 붙은 절대 경로를 썼습니다. 24장에서 말한 것과 같은 이유입니다. 매크로가 전개되는 곳은 사용자의 모듈이고, 사용자가 `String`이라는 이름의 다른 타입을 정의해 두었을 수 있습니다.

## 29.3 속성 매크로

속성 매크로는 함수, 구조체, 모듈 같은 항목에 붙어 그 항목을 **다른 코드로 바꿉니다.** `#[tokio::main]`이 `async fn main`을 런타임을 만드는 동기 `main`으로 바꾸는 것이 대표적인 예입니다.

여기서는 `Result`를 돌려주는 함수가 실패하면 정해진 횟수만큼 다시 시도하게 만드는 `#[retry]`를 만듭니다.

**예제 29-2** 속성 매크로 #[retry]와 함수형 매크로 hex! (`code/ch29-macros-demo/examples/ex02_attribute.rs`)

```rust,ignore
//! 예제 29-2: 속성 매크로 #[retry]와 함수형 매크로 hex!.
//! 실행: cargo run -p ch29-macros-demo --example ex02_attribute

use ch29_macros_demo::{MAGIC, always_fails, flaky, hex};
use std::cell::Cell;

fn main() {
    let calls = Cell::new(0);
    println!("flaky -> {:?} after {} call(s)", flaky(&calls), calls.get());

    let calls = Cell::new(0);
    println!("always_fails -> {:?} after {} call(s)", always_fails(&calls), calls.get());

    const KEY: [u8; 8] = hex!("00112233 44556677");
    println!("MAGIC = {MAGIC:02x?}, KEY = {KEY:?}");
}
```

```text
flaky -> Ok(3) after 3 call(s)
always_fails -> Err("failure #3") after 3 call(s)
MAGIC = [7f, 45, 4c, 46], KEY = [0, 17, 34, 51, 68, 85, 102, 119]
```

데모 크레이트의 `flaky`는 처음 두 번 실패하고 세 번째에 성공하는 함수이며 `#[retry(times = 5)]`가 붙어 있습니다. 결과는 세 번 호출된 뒤의 `Ok(3)`입니다. `always_fails`에는 인수 없는 `#[retry]`가 붙어 기본값인 세 번 시도한 뒤 마지막 오류를 돌려줍니다.

**목록 29-3** #[retry]의 구현 (`code/ch29-proc-macros/src/retry.rs`)

```rust,ignore
//! #[retry]의 구현. 속성 인수 해석과 함수 본문 감싸기.

use proc_macro2::TokenStream;
use quote::quote;
use syn::{ItemFn, LitInt, ReturnType};

pub fn expand(args: TokenStream, mut func: ItemFn) -> syn::Result<TokenStream> {
    // Parse `times = N` (optional).
    let mut times: u32 = 3;
    if !args.is_empty() {
        let parser = syn::meta::parser(|meta| {
            if meta.path.is_ident("times") {
                let lit: LitInt = meta.value()?.parse()?;
                times = lit.base10_parse()?;
                if times == 0 {
                    return Err(syn::Error::new(lit.span(), "times must be at least 1"));
                }
                Ok(())
            } else {
                Err(meta.error("expected `times = <number>`"))
            }
        });
        syn::parse::Parser::parse2(parser, args)?;
    }

    if func.sig.asyncness.is_some() {
        return Err(syn::Error::new_spanned(func.sig.asyncness, "#[retry] does not support async fn"));
    }
    if matches!(func.sig.output, ReturnType::Default) {
        return Err(syn::Error::new_spanned(&func.sig.ident, "#[retry] needs a function that returns a Result"));
    }

    // The original body becomes a closure that is called up to `times` times.
    let body = &func.block;
    let output = match &func.sig.output {
        ReturnType::Type(_, ty) => ty,
        ReturnType::Default => unreachable!(),
    };
    func.block = syn::parse_quote!({
        let mut __attempt: u32 = 0;
        loop {
            __attempt += 1;
            let __result: #output = (|| #body)();
            match __result {
                ::std::result::Result::Ok(v) => break ::std::result::Result::Ok(v),
                ::std::result::Result::Err(e) if __attempt >= #times => break ::std::result::Result::Err(e),
                ::std::result::Result::Err(_) => continue,
            }
        }
    });
    Ok(quote!(#func))
}
```

속성 매크로의 진입점은 **두 개의** `TokenStream`을 받습니다. 첫째는 속성의 괄호 안(`times = 5`), 둘째는 속성이 붙은 항목 전체(함수 정의)입니다.

**속성 인수 해석.** `syn::meta::parser`는 `이름 = 값` 형태의 인수를 하나씩 해석하는 도우미입니다. 29.2절의 `parse_nested_meta`와 같은 방식으로, `times`가 오면 정수 리터럴로 읽고(`LitInt::base10_parse`), 그 밖의 이름이 오면 오류를 냅니다. 0번 시도는 의미가 없으므로 그 리터럴을 가리키며 거부합니다.

**함수 바꾸기.** 함수는 `syn::ItemFn`으로 해석되어 시그니처(`sig`)와 본문(`block`)을 따로 다룰 수 있습니다. `#[retry]`는 시그니처는 그대로 두고, 원래 본문을 클로저 `(|| 원래본문)()`로 감싸 최대 `times`번 호출하는 반복문으로 본문을 바꿉니다. `syn::parse_quote!`는 `quote!`처럼 코드를 쓰되 그 결과를 바로 `syn`의 구문 트리 타입(`Block`)으로 해석해 줍니다.

**입력 검증.** 반환 타입이 없는 함수, `async fn`에는 이 변환이 맞지 않으므로 거부합니다. 반환 타입이 정말 `Result`인지는 검사할 수 없다는 점에 주목하십시오. 29.1절에서 말했듯이 매크로는 타입 정보를 모르므로, `-> MyResult<T>` 같은 타입 별칭을 `Result`인지 판단할 수 없습니다. 대신 생성한 코드의 `match`가 `Ok`/`Err` 패턴을 쓰므로, `Result`가 아닌 타입이면 **전개된 뒤의 타입 검사에서** 오류가 납니다. 매크로가 할 수 없는 검사는 컴파일러에게 맡기는 것도 하나의 설계입니다.

생성된 코드에서 지역 변수 이름을 `__attempt`, `__result`처럼 지은 것은 24장에서 말한 위생성 때문입니다. 절차적 매크로가 만든 식별자는 기본적으로 **호출한 곳의 문맥**(`Span::call_site()`)을 가지므로, 사용자의 본문에 `attempt`라는 변수가 있으면 충돌할 수 있습니다. 밑줄 두 개로 시작하는 이름은 충돌 가능성을 줄이는 관례입니다. 더 확실하게 하려면 `Span::mixed_site()`로 만든 식별자를 써서 `macro_rules!`와 같은 위생성을 얻을 수 있습니다.

## 29.4 함수형 매크로

함수형 매크로는 24장의 `macro_rules!`처럼 `name!(...)`으로 호출하지만, 입력을 임의의 Rust 코드로 처리할 수 있습니다. 예제 29-2의 `hex!`는 16진수 문자열 리터럴을 **컴파일 시간에** 바이트 배열로 바꿉니다.

**목록 29-4** hex!의 구현 (`code/ch29-proc-macros/src/hex.rs`)

```rust,ignore
//! hex!("...")의 구현. 잘못된 입력은 컴파일 오류가 되며, 오류는 리터럴을 가리킨다.

use proc_macro2::TokenStream;
use quote::quote;
use syn::LitStr;

pub fn decode(s: &str) -> Result<Vec<u8>, String> {
    let digits: Vec<char> = s.chars().filter(|c| !c.is_whitespace()).collect();
    if digits.len() % 2 != 0 {
        return Err(format!("odd number of hex digits ({})", digits.len()));
    }
    digits
        .chunks(2)
        .map(|pair| {
            let hi = pair[0].to_digit(16).ok_or_else(|| format!("invalid hex digit {:?}", pair[0]))?;
            let lo = pair[1].to_digit(16).ok_or_else(|| format!("invalid hex digit {:?}", pair[1]))?;
            Ok((hi * 16 + lo) as u8)
        })
        .collect()
}

pub fn expand(lit: &LitStr) -> syn::Result<TokenStream> {
    let bytes = decode(&lit.value()).map_err(|msg| syn::Error::new(lit.span(), msg))?;
    Ok(quote! { [#(#bytes),*] })
}

#[cfg(test)]
mod tests {
    use super::decode;

    #[test]
    fn decodes() {
        assert_eq!(decode("de ad BE ef"), Ok(vec![0xde, 0xad, 0xbe, 0xef]));
        assert_eq!(decode(""), Ok(vec![]));
        assert_eq!(decode("abc"), Err("odd number of hex digits (3)".into()));
        assert_eq!(decode("zz"), Err("invalid hex digit 'z'".into()));
    }
}
```

`hex!("7f 45 4c 46")`는 컴파일 시간에 `[127u8, 69u8, 76u8, 70u8]`로 바뀌므로, 실행 시간의 해석 비용도 실패 가능성도 없습니다. 그래서 `const MAGIC: [u8; 4] = hex!(...)`처럼 상수 정의에도 쓸 수 있습니다. 잘못된 16진수는 **컴파일 오류**가 되며, 그 오류는 문자열 리터럴을 가리킵니다(29.6절).

`macro_rules!`로는 이 매크로를 만들 수 없습니다. 24장의 선언적 매크로는 문자열 리터럴을 받을 수는 있지만 그 **내용을 들여다볼** 수는 없기 때문입니다. 리터럴의 내용을 검사하거나 변환하는 일, 예를 들어 SQL 쿼리 검사(`sqlx::query!`), 정규식이나 포맷 문자열의 컴파일 시간 검사는 절차적 매크로의 영역입니다. `format!`의 포맷 문자열 검사도 같은 종류의 일을 하는데, 이것은 컴파일러에 내장되어 있습니다.

`decode` 함수가 `proc_macro` 타입과 무관한 평범한 함수라는 점도 중요합니다. 그래서 컴파일러 없이 일반 단위 테스트로 검사할 수 있습니다(29.7절).

## 29.5 syn과 quote

절차적 매크로 생태계는 세 크레이트 위에 서 있습니다.

| 크레이트 | 역할 |
|---|---|
| `proc-macro2` | 컴파일러의 `proc_macro` 타입을 감싼 래퍼. 컴파일러 밖(단위 테스트)에서도 쓸 수 있다 |
| `syn` | `TokenStream`을 Rust 구문 트리(`DeriveInput`, `ItemFn`, `Expr`, `Type` 등)로 해석 |
| `quote` | `quote! { ... }`로 Rust 코드를 쓰듯 `TokenStream`을 생성 |

### syn: 해석

`syn`은 Rust의 거의 모든 문법을 타입으로 표현합니다. 필요한 부분만 기능(19장)으로 켜는데, 파생 매크로만 만든다면 기본 기능으로 충분하고, 함수 본문 같은 임의의 코드를 해석하려면 `features = ["full"]`이 필요합니다. 이 장의 `#[retry]`가 `ItemFn`을 해석하므로 `full`을 켰습니다.

`syn`의 구문 트리를 다루는 일은 8장의 패턴 매칭 연습과 같습니다. 연습 문제 2의 `Builder`에서 필드 타입이 `Option<T>`인지 확인하는 코드를 보십시오.

```rust,ignore
fn option_inner(ty: &Type) -> Option<&Type> {
    let Type::Path(p) = ty else { return None };
    let seg = p.path.segments.last()?;
    if seg.ident != "Option" {
        return None;
    }
    let PathArguments::AngleBracketed(args) = &seg.arguments else { return None };
    match args.args.first()? {
        GenericArgument::Type(t) => Some(t),
        _ => None,
    }
}
```

`let-else`, `?`, 중첩된 열거형 패턴으로 `Option<T>`의 구문 트리를 한 층씩 벗겨 냅니다. 그리고 이 함수에는 29.1절의 근본적인 한계가 그대로 드러납니다. 이름이 `Option`인지 볼 뿐이므로, 사용자가 `type Maybe<T> = Option<T>;`를 쓰면 알아보지 못하고, 자기만의 `Option` 타입을 정의했다면 잘못 알아봅니다. 대부분의 derive 매크로가 이런 휴리스틱을 쓰며, 그 한계를 문서에 적어 둡니다.

### quote: 생성

`quote!`는 안에 쓴 Rust 코드를 `TokenStream`으로 만들고, `#변수`로 값을 끼워 넣습니다. 24장과 비슷한 반복 문법도 있습니다.

| 문법 | 의미 |
|---|---|
| `#name` | `ToTokens`를 구현하는 값(식별자, 타입, 표현식, 다른 `TokenStream`)을 끼워 넣음 |
| `#(#items)*` | 이터레이터의 각 원소를 이어서 펼침 |
| `#(#items),*` | 쉼표로 구분해 펼침 |
| `#(#a => #b,)*` | 여러 이터레이터를 함께 펼침(길이가 같아야 함) |

문자열을 끼워 넣으면 **문자열 리터럴**이 되고, `Ident`를 끼워 넣으면 **식별자**가 됩니다. `format_ident!("{}Builder", name)`은 새 식별자를 만들 때 씁니다. `quote!`는 코드를 문자열로 조립하는 것보다 안전합니다. 괄호가 맞지 않는 코드는 만들 수 없고, 끼워 넣은 토큰의 스팬이 보존되기 때문입니다.

**예제 29-3** Builder와 EnumStr (`code/ch29-macros-demo/examples/ex03_builder_enum.rs`)

```rust,ignore
//! 예제 29-3: Builder와 EnumStr.
//! 실행: cargo run -p ch29-macros-demo --example ex03_builder_enum

use ch29_macros_demo::{Level, Request};

fn main() {
    let req = Request::builder().url("https://example.com").method("GET").timeout_secs(30u64).build();
    println!("{req:?}");
    println!("{:?}", Request::builder().url("x").build());

    for l in Level::ALL {
        print!("{l} ");
    }
    println!();
    println!("{:?} / {:?}", "warning".parse::<Level>(), "warn".parse::<Level>());
}
```

```text
Ok(Request { url: "https://example.com", method: "GET", timeout_secs: Some(30), body: None })
Err("missing field `method`")
debug info warning error
Ok(Warn) / Err("unknown value \"warn\" (expected one of: debug, info, warning, error)")
```

`#[derive(Builder)]` 한 줄이 `RequestBuilder` 타입, 필드마다의 설정 메서드, 필수 필드를 확인하는 `build()`, 그리고 `Request::builder()`를 만듭니다(연습 문제 2). `#[derive(EnumStr)]`은 24장 연습 문제 4의 `string_enum!`을 파생 매크로로 다시 만든 것입니다(연습 문제 4). 열거형 정의는 평범한 Rust 코드로 남고, 매크로는 거기에 기능을 덧붙이기만 하므로, rust-analyzer와 문서화 도구가 정의를 그대로 이해합니다. 24장에서 "복잡해지면 derive 매크로로 옮기라"고 한 이유입니다.

## 29.6 오류 보고와 스팬

절차적 매크로의 품질은 **잘못된 입력에 대한 오류 메시지**로 결정됩니다. 사용자는 매크로의 구현을 보지 못하므로, 오류 메시지가 사용자의 코드에서 무엇이 잘못되었는지를 정확히 가리켜야 합니다.

### 패닉하지 말고 syn::Error를 돌려주라

매크로 안에서 패닉하면 컴파일러는 그것을 오류로 보고합니다. `hex!`의 구현을 `decode(...).unwrap()`으로 바꿔 보면 사용자는 다음을 봅니다.

```text
error: proc macro panicked
 --> src/main.rs:2:17
  |
2 |     let bytes = ch29_macros_demo::hex!("0g");
  |                 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  |
  = help: message: called `Result::unwrap()` on an `Err` value: "invalid hex digit 'g'"
```

원인을 짐작할 수는 있지만, 매크로 호출 전체를 가리키고, 메시지에 `Result::unwrap()` 같은 구현 세부 사항이 섞여 있습니다. 반면 실제 구현처럼 `syn::Error::new(lit.span(), msg)`를 돌려주면 이렇게 됩니다.

```text
error: invalid hex digit 'g'
 --> src/main.rs:2:40
  |
2 |     let bytes = ch29_macros_demo::hex!("0g");
  |                                        ^^^^
```

오류가 **문자열 리터럴만** 정확히 가리킵니다. `syn::Error`는 메시지와 스팬을 담고, `into_compile_error()`는 그것을 `compile_error!("...")` 호출로 바꾼 토큰을 만들어, 컴파일러가 그 스팬 위치에 오류를 표시하게 합니다.

### 스팬을 고르는 법

오류를 만드는 방법은 두 가지입니다.

- `syn::Error::new(span, msg)`: 특정 토큰의 스팬을 직접 지정합니다.
- `syn::Error::new_spanned(&node, msg)`: 구문 트리 노드 전체(여러 토큰)의 범위를 가리킵니다.

이 장의 매크로들이 실제로 내는 오류를 보면, 각각이 문제의 **가장 좁은 위치**를 가리키도록 스팬을 골랐습니다.

```text
error: Describe cannot be derived for unions
 --> src/main.rs:3:1
  |
3 | union U { a: u32, b: f32 }
  | ^^^^^

error: expected `skip` or `rename = "..."`
 --> src/main.rs:3:23
  |
3 | struct S { #[describe(hide)] x: u8 }
  |                       ^^^^

error: EnumStr variants cannot have fields
 --> src/main.rs:3:20
  |
3 | enum Shape { Circle(f64), Square }
  |                    ^^^^^

error: #[retry] needs a function that returns a Result
 --> src/main.rs:2:4
  |
2 | fn hello() { println!("hi"); }
  |    ^^^^^

error: times must be at least 1
 --> src/main.rs:1:35
  |
1 | #[ch29_macros_demo::retry(times = 0)]
  |                                   ^
```

`union` 키워드, 모르는 옵션 이름 `hide`, 필드가 있는 변형의 필드 부분 `(f64)`, 함수 이름, 잘못된 숫자 `0`. 사용자는 오류 메시지만 보고 무엇을 고쳐야 할지 압니다. `parse_nested_meta`의 `meta.error(...)`는 지금 해석 중인 이름의 스팬을 자동으로 씁니다.

여러 오류를 한꺼번에 보고하고 싶다면 `syn::Error::combine`으로 오류들을 합칠 수 있습니다. 첫 오류에서 멈추면 사용자는 오류를 하나 고칠 때마다 다시 컴파일해야 합니다.

### 생성한 코드의 오류

매크로가 만든 코드에서 오류가 나면 컴파일러는 그 오류를 매크로 호출 위치에 표시합니다.

```text
error[E0592]: duplicate definitions with name `describe`
 --> src/main.rs:2:10
  |
2 | #[derive(Describe)]
  |          ^^^^^^^^ duplicate definitions for `describe`
...
5 |     fn describe(&self) -> String { String::from("mine") }
  |     ---------------------------- other definition for `describe`
  |
  = note: this error originates in the derive macro `Describe` (in Nightly builds, run with -Z macro-backtrace for more info)
```

사용자가 이미 `describe` 메서드를 정의해 둔 타입에 `#[derive(Describe)]`를 붙인 경우입니다. 이것은 매크로의 설계 선택에서 온 문제입니다. 이 매크로는 고유 메서드를 생성하므로 이름이 충돌할 수 있습니다. 표준 라이브러리의 `derive`들처럼 **트레이트를 구현하는** 방식이었다면(`impl Describe for Point`), 사용자의 고유 메서드와 충돌하지 않습니다. 실무의 파생 매크로는 거의 언제나 트레이트를 구현하며, 이 장에서는 크레이트를 하나 더 만들지 않기 위해 고유 메서드를 택했습니다.

## 29.7 테스트 전략

절차적 매크로는 세 층에서 테스트합니다.

**1. 로직의 단위 테스트(매크로 크레이트 안).** 진입점 함수는 `proc_macro::TokenStream`을 다루므로 컴파일러 밖에서 호출할 수 없지만, 실제 로직을 담은 `expand` 함수들은 `proc_macro2` 타입으로 작성했으므로 일반 단위 테스트에서 호출할 수 있습니다. `describe.rs`의 테스트는 `syn::parse_quote!`로 입력 구문 트리를 만들고, `expand`의 결과 토큰을 문자열로 바꿔 검사하거나, 오류 메시지를 확인합니다. `hex.rs`의 `decode`처럼 토큰과 무관한 순수 함수로 분리할 수 있는 부분은 분리하면 더 쉽게 테스트됩니다.

**2. 사용자 입장의 통합 테스트(사용하는 크레이트).** 매크로를 실제로 쓰고 생성된 코드가 **올바르게 동작하는지** 확인합니다.

**목록 29-5** 매크로의 통합 테스트 (`code/ch29-macros-demo/tests/macros.rs`)

```rust,ignore
//! 통합 테스트: 매크로를 사용자 입장에서 검사한다.

use ch29_macros_demo::*;
use std::cell::Cell;

#[derive(Describe)]
struct Point {
    x: i32,
    y: i32,
}

#[test]
fn describe_outputs() {
    assert_eq!(Point { x: 1, y: 2 }.describe(), "Point { x: 1, y: 2 }");
    let a = Account { owner: "ann".into(), password_hash: "h".into(), balance: 5 };
    assert_eq!(a.describe(), r#"Account { owner: "ann", balance_cents: 5 }"#);
}

#[test]
fn builder() {
    let r = Request::builder().method("POST").url("/a").body("hi").build().unwrap();
    assert_eq!(r, Request { url: "/a".into(), method: "POST".into(), timeout_secs: None, body: Some("hi".into()) });
    assert_eq!(Request::builder().url("/a").build(), Err("missing field `method`"));
}

#[test]
fn enum_str_round_trip() {
    for l in Level::ALL {
        assert_eq!(l.to_string().parse::<Level>(), Ok(*l));
    }
    assert_eq!(Level::Warn.as_str(), "warning");
    assert!("warn".parse::<Level>().unwrap_err().contains("expected one of: debug, info, warning, error"));
}

#[test]
fn retry_attribute() {
    let c = Cell::new(0);
    assert_eq!(flaky(&c), Ok(3));
    assert_eq!(c.get(), 3);
    let c = Cell::new(0);
    assert_eq!(always_fails(&c), Err("failure #3".into())); // default: 3 attempts
}

#[test]
fn hex_is_a_compile_time_array() {
    const B: [u8; 3] = hex!("ff 00 7f");
    assert_eq!(B, [255, 0, 127]);
    assert_eq!(MAGIC, *b"\x7fELF");
}
```

`EnumStr`의 왕복 테스트(`to_string` 후 `parse`), `Builder`의 필수 필드 오류, `retry`의 시도 횟수, `hex!`가 상수 문맥에서 쓰이는지를 검사합니다.

**3. 실패 테스트.** 잘못된 입력이 **컴파일 오류가 되는지** 확인합니다. 이 책에서는 20장의 `compile_fail` 문서 테스트로 검사했습니다(`code/ch29-macros-demo/src/mistakes.rs`). 다만 `compile_fail`은 컴파일이 실패하는지만 확인하고 **오류 메시지가 무엇인지는** 확인하지 않습니다. 실무에서는 `trybuild` 크레이트를 씁니다. 실패해야 하는 소스 파일과 기대하는 컴파일러 출력(`.stderr` 파일)을 나란히 두고 정확히 비교하므로, 오류 메시지와 스팬의 회귀까지 잡아냅니다. `serde`, `thiserror`, `tokio`가 모두 이 방식으로 매크로를 테스트합니다.

**전개 결과 보기.** 24장의 `cargo expand`는 절차적 매크로에도 동작합니다. 생성한 코드가 기대와 다르다면 가장 먼저 확인할 도구입니다. 매크로 개발 중에는 `expand`의 결과를 `eprintln!("{}", tokens)`으로 출력해 보는 것도 간단하고 효과적입니다(컴파일할 때 출력됩니다).

## 29.8 흔한 실수

이 장의 오류 메시지는 Rust 1.97의 실제 출력입니다. 매크로가 보고하는 오류들은 29.6절에서 보았고, `code/ch29-macros-demo/src/mistakes.rs`의 문서 테스트가 그 입력들이 모두 컴파일에 실패하는지 확인합니다. 여기서는 매크로를 **만드는 쪽**의 실수를 정리합니다.

### 실수 1: 진입점에서 패닉

29.6절에서 본 대로, `unwrap()`이나 `panic!`은 "proc macro panicked"라는 막연한 오류를 냅니다. 사용자의 입력이 잘못될 수 있는 모든 곳에서 `syn::Result`를 돌려주고, 진입점에서 `unwrap_or_else(syn::Error::into_compile_error)`로 바꾸십시오. 9장의 원칙 그대로입니다. 외부 입력(여기서는 사용자의 코드)의 문제는 `Result`로 다룹니다.

### 실수 2: 상대 경로로 생성

```rust,ignore
quote! {
    impl #name {
        fn describe(&self) -> String { ... }   // which `String`?
    }
}
```

사용자의 모듈에 `String`이라는 다른 타입이 있거나, `#![no_std]` 크레이트라면 이 코드는 깨집니다. 표준 라이브러리의 항목은 `::std::string::String`처럼, 자기 크레이트의 항목은 사용자가 의존하는 공개 크레이트 경로로 씁니다(절차적 매크로에는 24장의 `$crate`가 없으므로, `serde_derive`는 `::serde::Serialize`처럼 바깥 크레이트 이름을 직접 씁니다).

### 실수 3: 제네릭을 잊음

```rust,ignore
quote! { impl #name { ... } }   // breaks for struct Wrapper<T>
```

`#[derive]`는 제네릭 타입에도 붙으므로, `split_for_impl()`의 세 조각을 `impl #impl_generics #name #ty_generics #where_clause`처럼 항상 써야 합니다. 테스트에 제네릭 타입을 하나 꼭 넣으십시오(예제 29-1의 `Wrapper`).

### 실수 4: 도우미 속성을 선언하지 않음

`#[proc_macro_derive(Describe)]`에 `attributes(describe)`를 빠뜨리면, 사용자가 `#[describe(skip)]`을 쓸 때 "cannot find attribute `describe` in this scope" 오류가 납니다. 파생 매크로가 읽는 속성은 모두 등록해야 합니다.

### 실수 5: 이름 충돌

생성한 메서드나 지역 변수가 사용자의 이름과 충돌하는 경우입니다(29.6절의 `E0592`). 트레이트를 구현하는 방식, `__` 접두사, `Span::mixed_site()`로 피합니다.

### 실수 6: 타입을 알 수 있다고 가정함

`option_inner`처럼 이름으로 타입을 추측하는 코드는 타입 별칭이나 같은 이름의 다른 타입을 구분하지 못합니다. 매크로가 판단할 수 없는 것은 생성한 코드의 타입 검사에 맡기거나(29.3절의 `retry`), 사용자가 속성으로 명시하게 하십시오(`#[builder(optional)]`).

## 29.9 설계 관점: 생성된 코드는 사용자의 코드다

절차적 매크로가 생성한 코드는 사용자의 크레이트 안에서 컴파일됩니다. 사용자는 그 코드를 보지 못하지만, 그 코드의 오류, 경고, 컴파일 시간, 성능은 모두 사용자가 겪습니다. 그래서 좋은 절차적 매크로는 다음을 지킵니다.

**사람이 손으로 썼을 코드를 생성하라.** 생성된 코드가 이상한 경고(사용되지 않는 변수, 불필요한 `mut`)를 내면 그것은 사용자의 코드에서 보고됩니다. `cargo expand`로 결과를 읽어 보고, 사람이 썼다면 그렇게 썼을지 확인하십시오.

**오류는 매크로가 먼저, 정확하게.** 지원하지 않는 입력은 매크로가 먼저 발견해 좁은 스팬과 해결책을 담은 메시지로 보고하십시오. 생성한 코드가 깨진 채로 컴파일러에게 넘어가면 사용자는 보지도 못한 코드에 대한 오류를 받습니다.

**트레이트를 구현하라.** 고유 메서드보다 트레이트 구현이 충돌하지 않고, 제네릭 코드에서 바운드로 쓸 수 있으며, 매크로 없이 손으로 구현할 수도 있습니다. 사용자에게 매크로를 쓰지 않을 자유를 주는 것입니다.

**컴파일 시간을 의식하라.** `syn`의 `full` 기능은 컴파일 시간을 꽤 늘립니다. 매크로 크레이트는 모든 사용자 빌드의 초반에 컴파일되어야 하므로 의존성 그래프의 병목이 되기 쉽습니다. 필요한 기능만 켜고, 생성하는 코드의 양도 줄이십시오.

**마지막 수단으로.** 24장의 결론이 여기서는 더 강하게 적용됩니다. 함수, 제네릭, 트레이트, 선언적 매크로로 안 될 때만 절차적 매크로를 쓰십시오. 정당한 경우는 타입 정의를 보고 트레이트를 구현해야 할 때(`derive`), 함수나 항목 전체를 변환해야 할 때(속성), 리터럴의 내용을 컴파일 시간에 검사하거나 변환해야 할 때(함수형)입니다.

## 요약

- 절차적 매크로는 `TokenStream`을 받아 `TokenStream`을 돌려주는 함수이며, `proc-macro = true`인 별도 크레이트에 둔다. 이름 해석과 타입 검사보다 먼저 실행되므로 타입 정보가 없다.
- 파생 매크로는 항목에 무언가를 덧붙이고, 속성 매크로는 항목을 대체하며, 함수형 매크로는 호출 자리를 대체한다.
- `syn`은 입력을 구문 트리(`DeriveInput`, `ItemFn`, `LitStr` 등)로 해석하고, `quote!`는 `#변수`와 `#(...)*` 반복으로 코드를 생성한다. `proc-macro2`는 이 둘을 컴파일러 밖에서도 쓸 수 있게 한다.
- 도우미 속성은 `attributes(...)`로 등록하고 `parse_nested_meta`로 해석한다. 속성 매크로의 인수는 `syn::meta::parser`로 해석한다. 제네릭은 `split_for_impl`로 옮긴다. 생성 코드에는 절대 경로를 쓴다.
- 패닉 대신 `syn::Error`를 돌려주고, `new`나 `new_spanned`로 문제의 가장 좁은 위치를 가리킨다. `into_compile_error`가 그것을 `compile_error!`로 바꾼다.
- 로직은 `proc_macro2` 타입의 `expand` 함수에 두어 단위 테스트하고, 사용하는 크레이트에서 통합 테스트하며, 실패 입력은 `compile_fail`이나 `trybuild`로 검사한다. `cargo expand`로 결과를 확인한다.
- 생성된 코드는 사용자의 코드다. 사람이 쓸 법한 코드를 생성하고, 트레이트를 구현하고, 컴파일 시간을 의식한다.

## 퀴즈

**문제 1.** 다음 중 절차적 매크로가 **할 수 없는** 것은 무엇일까요?

1. 구조체의 필드 이름 목록을 얻는다.
2. 필드의 타입이 `Display`를 구현하는지 확인한다.
3. 문자열 리터럴의 내용을 검사한다.
4. 함수의 본문을 다른 코드로 바꾼다.

<details>
<summary>정답 보기</summary>

**2번**입니다. 절차적 매크로는 타입 검사보다 먼저 실행되므로 어떤 타입이 어떤 트레이트를 구현하는지 알 수 없습니다. 필요하다면 생성한 코드에 `where T: Display` 같은 바운드나 `fn _assert<T: Display>() {}` 같은 검사용 코드를 넣어 컴파일러가 확인하게 합니다.

</details>

**문제 2.** 파생 매크로와 속성 매크로의 가장 큰 차이는 무엇일까요?

<details>
<summary>정답 보기</summary>

파생 매크로는 원래 항목을 그대로 두고 **새 항목(대개 `impl`)을 덧붙이기만** 하는 반면, 속성 매크로는 원래 항목을 입력으로 받아 **완전히 대체하는** 토큰을 돌려줍니다. 그래서 원래 정의를 바꿔야 한다면(함수 본문 감싸기, 구조체에 필드 추가) 속성 매크로가 필요합니다.

</details>

**문제 3.** `quote! { let name = #s; }`에서 `s`가 `String` 값 `"x"`일 때와 `Ident` 값 `x`일 때 생성되는 코드는 각각 무엇일까요?

<details>
<summary>정답 보기</summary>

`String`이면 **`let name = "x";`**(문자열 리터럴), `Ident`면 **`let name = x;`**(변수 `x`를 가리키는 식별자)입니다. 같은 `#s`라도 끼워 넣는 값의 타입이 `ToTokens`로 무엇을 만드는지 정합니다. 식별자를 만들려면 `format_ident!`나 `Ident::new`를 씁니다.

</details>

**문제 4.** 파생 매크로가 `impl #name { ... }`만 생성하고 `split_for_impl`을 쓰지 않으면, `struct Pair<T> { a: T, b: T }`에 붙였을 때 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**컴파일 오류**가 납니다. 생성된 코드가 `impl Pair { ... }`가 되는데, `Pair`는 타입 인수가 필요한 제네릭 타입이므로 "missing generics for struct `Pair`" 오류가 납니다. `impl<T> Pair<T> { ... }`를 만들려면 `split_for_impl()`의 결과를 `impl #impl_generics #name #ty_generics #where_clause`로 써야 합니다.

</details>

**문제 5.** 매크로 안에서 `.unwrap()` 대신 `syn::Error`를 돌려주는 것이 사용자에게 어떤 차이를 만들까요?

<details>
<summary>정답 보기</summary>

`unwrap()`이 실패하면 "proc macro panicked"라는 오류가 매크로 호출 전체를 가리키며, 메시지에 구현 세부 사항이 섞입니다. `syn::Error`는 원하는 스팬, 예를 들어 잘못된 리터럴이나 모르는 옵션 이름만 가리키는 깔끔한 메시지를 만들 수 있어, 사용자가 무엇을 고쳐야 할지 바로 알 수 있습니다(29.6절).

</details>

## 연습 문제

정답 코드는 `code/ch29-proc-macros/src/`의 각 모듈에, 사용 예와 테스트는 `code/ch29-macros-demo`에 있습니다.

### 연습 문제 1: skip과 rename

`#[derive(Describe)]`에 필드 속성 `#[describe(skip)]`(출력에서 제외)과 `#[describe(rename = "...")]`(출력 이름 변경)을 추가하십시오. 모르는 옵션에는 그 옵션 이름을 가리키는 오류를 내야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
fn field_options(attrs: &[syn::Attribute]) -> syn::Result<FieldOptions> {
    let mut opts = FieldOptions::default();
    for attr in attrs.iter().filter(|a| a.path().is_ident("describe")) {
        attr.parse_nested_meta(|meta| {
            if meta.path.is_ident("skip") {
                opts.skip = true;
                Ok(())
            } else if meta.path.is_ident("rename") {
                let s: LitStr = meta.value()?.parse()?;
                opts.rename = Some(s.value());
                Ok(())
            } else {
                Err(meta.error("expected `skip` or `rename = \"...\"`"))
            }
        })?;
    }
    Ok(opts)
}
```

`parse_nested_meta`는 `#[describe(skip, rename = "x")]`처럼 쉼표로 구분된 여러 항목을 하나씩 클로저에 넘깁니다. `meta.value()?`는 `=` 뒤의 값을 해석할 준비를 하고, `.parse()?`로 문자열 리터럴로 읽습니다. 진입점에 `attributes(describe)`를 등록하는 것도 잊지 마십시오(29.8절 실수 4). `describe.rs`의 단위 테스트와 데모 크레이트의 `Account`가 이 기능을 검사합니다.

</details>

### 연습 문제 2: Builder

이름 있는 필드를 가진 구조체에 `<이름>Builder` 타입을 생성하는 `#[derive(Builder)]`를 만드십시오. 필드마다 같은 이름의 설정 메서드가 있고, `build()`는 필수 필드가 빠졌으면 `Err("missing field `...`")`를 돌려줍니다. `Option<T>` 타입의 필드는 선택 사항이며 설정 메서드는 `T`를 받습니다.

<details>
<summary>정답 보기</summary>

`code/ch29-proc-macros/src/builder.rs`가 정답입니다. 필드마다 세 조각의 코드, 즉 빌더의 저장 필드(필수 필드는 `Option<T>`로 감쌈), 설정 메서드, `build()` 안의 필드 초기화식을 만들어 각각 벡터에 모은 뒤, `quote!`의 `#(#storage,)*`로 한꺼번에 펼칩니다.

설정 메서드가 `impl Into<T>`를 받게 해 `.url("...")`처럼 `&str`도 넘길 수 있게 했습니다. 7장 연습 문제 3에서 본 기법입니다. 필수 필드는 `self.#ident.ok_or(#missing)?`로 꺼내며, `#missing`은 매크로가 미리 만든 문자열 `"missing field `url`"` 같은 리터럴입니다.

이 매크로는 22장 연습 문제 2의 타입 상태 빌더와 달리 필수 필드 누락을 **실행 시간에** 보고합니다. 타입 상태로 컴파일 시간에 잡으려면 필드마다 상태 타입 매개변수를 생성해야 해서 매크로가 훨씬 복잡해집니다. `typed-builder`와 `bon` 크레이트가 그 방식을 구현합니다. 그리고 `option_inner`가 이름으로만 `Option`을 알아본다는 한계(29.5절)도 문서에 적어 둘 사항입니다.

</details>

### 연습 문제 3: 인수를 받는 속성 매크로

`Result`를 돌려주는 함수를 실패하면 다시 시도하는 함수로 바꾸는 `#[retry]`를 만드십시오. `#[retry]`는 세 번, `#[retry(times = N)]`은 N번 시도합니다. `times = 0`, 모르는 인수, 반환 타입이 없는 함수, `async fn`은 정확한 위치를 가리키는 오류로 거부하십시오.

<details>
<summary>정답 보기</summary>

`code/ch29-proc-macros/src/retry.rs`가 정답입니다. 두 부분으로 나뉩니다.

인수 해석은 `syn::meta::parser`로 만든 파서를 `Parser::parse2`로 인수 토큰에 적용합니다. `times = 0`은 `syn::Error::new(lit.span(), ...)`로 숫자 리터럴을 가리켜 거부합니다.

함수 변환은 원래 본문을 `(|| #body)()`로 감싸 최대 `times`번 호출하는 반복문을 새 본문으로 만듭니다. 클로저로 감싸는 이유는, 원래 본문 안의 `return`이나 `?`가 바깥 함수가 아니라 **한 번의 시도**에서 빠져나가게 하기 위해서입니다. 클로저 없이 본문을 반복문 안에 그대로 넣으면, 본문의 `?`가 첫 실패에서 바로 함수 전체를 끝내 버립니다.

이 구현에는 한계가 있습니다. 본문이 매개변수를 이동시키면(예: `String` 매개변수를 소비) 클로저를 두 번 호출할 수 없어 컴파일 오류가 납니다. 다시 시도할 수 있는 연산은 입력을 소비하지 않아야 하므로, 이 오류는 사실 올바른 제약입니다. 23장의 `retry` 함수가 클로저를 `FnMut`로 받은 것과 같은 이유입니다.

</details>

### 연습 문제 4 (도전): EnumStr

24장 연습 문제 4의 `string_enum!`을 파생 매크로로 다시 만드십시오. 단위 변형만 가진 열거형에 `as_str`, `Display`, `FromStr`, `ALL`을 생성하며, 기본 이름은 변형 이름의 소문자이고 `#[name = "..."]`로 바꿀 수 있습니다. 필드가 있는 변형, 문자열이 아닌 `name` 값, 중복된 이름은 각각 정확한 위치를 가리키는 오류로 거부하십시오.

<details>
<summary>정답 보기</summary>

`code/ch29-proc-macros/src/enum_str.rs`가 정답입니다. 24장의 선언적 매크로 버전과 비교하면 다음이 나아졌습니다.

- **열거형 정의가 평범한 Rust 코드로 남습니다.** `#[derive(EnumStr)]`만 덧붙이므로 rust-analyzer, 문서 도구, 다른 파생 매크로(`Debug`, `Clone`)가 그대로 동작합니다.
- **기본 이름을 계산합니다.** `v.ident.to_string().to_lowercase()`처럼 이름을 가공하는 것은 선언적 매크로로는 할 수 없습니다(24장의 버전에서는 모든 변형에 문자열을 직접 적어야 했습니다).
- **매크로가 검증합니다.** 필드가 있는 변형은 그 필드를, 중복된 이름은 두 번째 변형을 가리키는 오류를 냅니다.

`#[name = "warning"]`처럼 `이름 = 값` 형태의 속성은 `attr.meta.require_name_value()?`로 꺼내고, 값이 문자열 리터럴인지 `match`로 확인합니다. 데모 크레이트의 통합 테스트는 모든 변형의 왕복(`to_string` 후 `parse`)과 오류 메시지를 검사합니다.

</details>

## 더 읽을거리

- 『The Rust Reference』의 "Procedural Macros"
- David Tolnay, "proc-macro-workshop"(github.com/dtolnay/proc-macro-workshop): `syn`과 `quote`의 저자가 만든 실습 과제 모음. 이 장의 `Builder`를 단계별로 완성하는 과제로 시작해, `trybuild`로 오류 메시지까지 검사합니다. 이 장 다음의 가장 좋은 학습 자료입니다.
- `syn`, `quote`, `trybuild`의 문서(docs.rs)
- `serde_derive`와 `thiserror-impl`의 소스: 실무 수준의 파생 매크로가 오류 처리, 제네릭, 속성 해석을 어떻게 하는지 볼 수 있습니다.

다음 장에서는 Rust와 C의 경계를 다룹니다. 27장의 `unsafe`가 다른 언어와 메모리와 소유권을 주고받는 곳에서 어떻게 쓰이는지 봅니다.
