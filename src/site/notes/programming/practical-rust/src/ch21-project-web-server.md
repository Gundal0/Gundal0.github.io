---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch21-project-web-server/","dg-note-properties":{}}
---


# 21장 프로젝트: 멀티스레드 웹 서버

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - TCP 연결 위에서 HTTP/1.1 요청을 해석하고 응답을 직렬화할 수 있다.
> - 외부 입력을 해석하는 코드를 크기 제한, 시간 제한, 명시적인 오류 타입으로 방어적으로 작성할 수 있다.
> - 클로저와 트레이트 객체로 경로와 처리기를 연결하는 라우터를 설계할 수 있다.
> - 채널과 `Arc<Mutex<_>>`로 고정 크기 스레드 풀을 구현하고, 그것이 연결마다 스레드를 만드는 방식보다 나은 이유를 설명할 수 있다.
> - `Drop`으로 우아한 종료를 구현해 진행 중인 요청을 끝까지 처리할 수 있다.
> - 실제 네트워크 연결을 쓰는 통합 테스트를 작성할 수 있다.

3부의 마지막 장입니다. 클로저(15장), 스마트 포인터(17장), 스레드와 채널과 뮤텍스(18장), 모듈 구조(19장), 테스트(20장)를 모두 엮어 **멀티스레드 웹 서버**를 만듭니다. 외부 크레이트는 쓰지 않고, 표준 라이브러리만으로 TCP 연결을 받고, HTTP 요청을 해석하고, 여러 스레드에서 동시에 응답합니다.

이 서버는 실무용이 아닙니다. HTTP/1.1의 아주 작은 부분만 구현하고, TLS도, 연결 유지(keep-alive)도 없습니다. 실무에서는 `hyper`, `axum`, `actix-web` 같은 프레임워크를 씁니다. 그래도 직접 만들어 보면 그 프레임워크들이 내부에서 무엇을 하는지, 그리고 왜 4부의 비동기 프로그래밍이 필요한지를 몸으로 이해할 수 있습니다. 26장에서는 이 장의 서버를 비동기로 다시 만들며 차이를 비교합니다.

> **참고**: 『The Rust Programming Language』의 마지막 장도 비슷한 웹 서버를 만듭니다. 이 장은 그보다 한 걸음 더 나아가 요청 해석의 오류 처리, 라우터, 실제 네트워크를 쓰는 통합 테스트, 그리고 흔히 놓치는 동시성 함정을 다룹니다.

## 21.1 요구 사항과 설계

### 요구 사항

1. `127.0.0.1`의 지정한 포트에서 HTTP/1.1 요청을 받는다.
2. `GET`과 `POST`를 지원한다. 그 밖의 메서드에는 501로 응답한다.
3. 경로 패턴으로 처리기를 연결한다. `/hello/:name`처럼 경로 매개변수를 지원한다. 경로가 없으면 404, 경로는 있지만 메서드가 다르면 405.
4. 정해진 수의 작업 스레드로 여러 요청을 **동시에** 처리한다.
5. 잘못된 요청(형식 오류, 너무 큰 헤더나 본문, 아무것도 보내지 않는 클라이언트)이 서버를 멈추거나 작업 스레드를 독차지하지 못한다.
6. 종료할 때 새 연결은 받지 않되, **이미 받은 요청은 끝까지 처리한다.**
7. 모든 동작을 실제 TCP 연결로 자동 테스트할 수 있다.

### 완성된 모습

```text
$ cargo run -p ch21-web-server -- 7979 4
listening on http://127.0.0.1:7979 with 4 worker threads (Ctrl-C to stop)

$ curl http://127.0.0.1:7979/hello/ferris
hello, ferris!

$ curl -i http://127.0.0.1:7979/nope
HTTP/1.1 404 Not Found
Content-Type: text/plain; charset=utf-8
Content-Length: 19
Connection: close

no route for /nope

$ curl -X POST --data 'ping' http://127.0.0.1:7979/echo
ping

$ curl http://127.0.0.1:7979/hits; curl http://127.0.0.1:7979/hits
1
2

$ for i in 1 2 3 4; do curl -s http://127.0.0.1:7979/sleep & done; wait
slept 2s
slept 2s
slept 2s
slept 2s
                         # 네 요청이 함께 약 2초 만에 끝난다 (순차라면 8초)

$ curl -X DELETE -i http://127.0.0.1:7979/
HTTP/1.1 501 Not Implemented
```

### 모듈 구조

```text
src/
├── lib.rs       모듈 선언과 재수출
├── http.rs      Request 해석, Response 직렬화, ParseError
├── router.rs    경로 패턴 매칭과 처리기 연결
├── pool.rs      고정 크기 스레드 풀
├── server.rs    연결 수락, 풀에 위임, 우아한 종료
└── main.rs      경로 등록과 실행 (얇은 껍질)
tests/
└── server.rs    실제 TCP 연결로 하는 통합 테스트
```

요청 하나가 흐르는 경로는 다음과 같습니다.

```text
 클라이언트 ──TCP──▶ [acceptor 스레드] listener.incoming()
                          │ 연결(TcpStream)을 작업으로 감싸
                          ▼
                    ThreadPool::execute ──채널──▶ [worker-0..N]
                                                     │
                                       Request::read_from(stream)
                                                     │
                                         Router::handle(&request)
                                                     │
                                       Response::to_bytes() ──TCP──▶ 클라이언트
```

수락(accept)하는 스레드는 연결을 받아 풀에 넘기기만 하고, 실제 처리는 작업 스레드가 합니다. 그래서 처리가 느린 요청이 있어도 새 연결은 계속 받을 수 있습니다.

## 21.2 TCP와 HTTP 기초

HTTP/1.1은 TCP 위의 **텍스트 프로토콜**입니다. 클라이언트가 연결을 열고 다음과 같은 바이트를 보냅니다.

```text
POST /echo HTTP/1.1\r\n          ← 요청 줄: 메서드, 경로, 버전
Host: 127.0.0.1:7979\r\n         ← 헤더들: "이름: 값"
Content-Length: 4\r\n
\r\n                             ← 빈 줄: 헤더의 끝
ping                             ← 본문: Content-Length 바이트
```

서버는 같은 형식으로 응답합니다.

```text
HTTP/1.1 200 OK\r\n              ← 상태 줄: 버전, 상태 코드, 이유 문구
Content-Length: 4\r\n
Connection: close\r\n
\r\n
ping
```

줄 끝이 `\r\n`이라는 것, 헤더가 빈 줄로 끝난다는 것, 본문의 길이는 `Content-Length` 헤더로 알려 준다는 것만 알면 이 장의 서버를 이해하는 데 충분합니다.

### 요청 해석: 외부 입력을 믿지 않기

**목록 21-1** HTTP 요청 해석과 응답 직렬화 (`code/ch21-web-server/src/http.rs`)

```rust,ignore
//! HTTP/1.1의 아주 작은 부분집합.

use std::collections::HashMap;
use std::fmt;
use std::io::{self, BufRead};

/// 요청 메서드. 이 서버가 아는 것만.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Method {
    Get,
    Post,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Request {
    pub method: Method,
    pub path: String,
    pub headers: HashMap<String, String>, // keys are lowercase
    pub body: Vec<u8>,
}

/// 요청을 해석하지 못한 이유. 각각 응답 상태 코드로 이어진다.
#[derive(Debug)]
pub enum ParseError {
    Io(io::Error),
    Malformed(&'static str),
    UnsupportedMethod(String),
    TooLarge,
}

impl From<io::Error> for ParseError {
    fn from(e: io::Error) -> Self {
        ParseError::Io(e)
    }
}

impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ParseError::Io(e) => write!(f, "i/o error: {e}"),
            ParseError::Malformed(what) => write!(f, "malformed request: {what}"),
            ParseError::UnsupportedMethod(m) => write!(f, "unsupported method {m}"),
            ParseError::TooLarge => write!(f, "request too large"),
        }
    }
}

impl std::error::Error for ParseError {}

/// 요청 줄과 헤더의 최대 크기, 본문의 최대 크기.
pub const MAX_HEAD: usize = 8 * 1024;
pub const MAX_BODY: usize = 64 * 1024;

impl Request {
    /// 스트림에서 요청 하나를 읽는다.
    pub fn read_from(reader: &mut impl BufRead) -> Result<Request, ParseError> {
        let mut head_bytes = 0;
        let mut line = String::new();

        let n = reader.read_line(&mut line)?;
        if n == 0 {
            return Err(ParseError::Malformed("connection closed before request line"));
        }
        head_bytes += n;
        let mut parts = line.split_whitespace();
        let method = match parts.next() {
            Some("GET") => Method::Get,
            Some("POST") => Method::Post,
            Some(other) => return Err(ParseError::UnsupportedMethod(other.to_string())),
            None => return Err(ParseError::Malformed("empty request line")),
        };
        let path = parts.next().ok_or(ParseError::Malformed("missing path"))?.to_string();
        match parts.next() {
            Some(v) if v.starts_with("HTTP/1.") => {}
            _ => return Err(ParseError::Malformed("missing or unsupported HTTP version")),
        }

        let mut headers = HashMap::new();
        loop {
            line.clear();
            let n = reader.read_line(&mut line)?;
            head_bytes += n;
            if head_bytes > MAX_HEAD {
                return Err(ParseError::TooLarge);
            }
            let l = line.trim_end_matches(['\r', '\n']);
            if l.is_empty() {
                break; // blank line: end of headers
            }
            let (name, value) = l.split_once(':').ok_or(ParseError::Malformed("header without ':'"))?;
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }

        let len: usize = match headers.get("content-length") {
            Some(v) => v.parse().map_err(|_| ParseError::Malformed("bad content-length"))?,
            None => 0,
        };
        if len > MAX_BODY {
            return Err(ParseError::TooLarge);
        }
        let mut body = vec![0; len];
        reader.read_exact(&mut body)?;
        Ok(Request { method, path, headers, body })
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Response {
    pub fn new(status: u16) -> Self {
        Response { status, headers: Vec::new(), body: Vec::new() }
    }

    pub fn text(status: u16, body: impl Into<String>) -> Self {
        Response::new(status).header("Content-Type", "text/plain; charset=utf-8").body(body.into().into_bytes())
    }

    pub fn html(body: impl Into<String>) -> Self {
        Response::new(200).header("Content-Type", "text/html; charset=utf-8").body(body.into().into_bytes())
    }

    pub fn header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_string(), value.to_string()));
        self
    }

    pub fn body(mut self, body: Vec<u8>) -> Self {
        self.body = body;
        self
    }

    pub fn reason(status: u16) -> &'static str {
        match status {
            200 => "OK",
            400 => "Bad Request",
            404 => "Not Found",
            405 => "Method Not Allowed",
            413 => "Payload Too Large",
            500 => "Internal Server Error",
            501 => "Not Implemented",
            503 => "Service Unavailable",
            _ => "Unknown",
        }
    }

    /// 전송할 바이트. Content-Length와 Connection: close를 붙인다.
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut head = format!("HTTP/1.1 {} {}\r\n", self.status, Response::reason(self.status));
        for (k, v) in &self.headers {
            head.push_str(&format!("{k}: {v}\r\n"));
        }
        head.push_str(&format!("Content-Length: {}\r\nConnection: close\r\n\r\n", self.body.len()));
        let mut out = head.into_bytes();
        out.extend_from_slice(&self.body);
        out
    }
}

impl From<&ParseError> for Response {
    fn from(e: &ParseError) -> Self {
        let status = match e {
            ParseError::UnsupportedMethod(_) => 501,
            ParseError::TooLarge => 413,
            ParseError::Malformed(_) | ParseError::Io(_) => 400,
        };
        Response::text(status, format!("{e}\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::BufReader;

    fn parse(raw: &str) -> Result<Request, ParseError> {
        Request::read_from(&mut BufReader::new(raw.as_bytes()))
    }

    #[test]
    fn parses_get() {
        let r = parse("GET /hello?x=1 HTTP/1.1\r\nHost: localhost\r\nUser-Agent: test\r\n\r\n").unwrap();
        assert_eq!(r.method, Method::Get);
        assert_eq!(r.path, "/hello?x=1");
        assert_eq!(r.headers["host"], "localhost");
        assert!(r.body.is_empty());
    }

    #[test]
    fn parses_post_body() {
        let r = parse("POST /echo HTTP/1.1\r\nContent-Length: 5\r\n\r\nhello extra").unwrap();
        assert_eq!(r.body, b"hello");
    }

    #[test]
    fn rejects_bad_requests() {
        assert!(matches!(parse(""), Err(ParseError::Malformed(_))));
        assert!(matches!(parse("DELETE / HTTP/1.1\r\n\r\n"), Err(ParseError::UnsupportedMethod(m)) if m == "DELETE"));
        assert!(matches!(parse("GET /\r\n\r\n"), Err(ParseError::Malformed(_))));
        assert!(matches!(parse("GET / HTTP/1.1\r\nbroken\r\n\r\n"), Err(ParseError::Malformed(_))));
        let huge = format!("GET / HTTP/1.1\r\nX: {}\r\n\r\n", "a".repeat(MAX_HEAD));
        assert!(matches!(parse(&huge), Err(ParseError::TooLarge)));
        assert!(matches!(parse("POST / HTTP/1.1\r\nContent-Length: 999999\r\n\r\n"), Err(ParseError::TooLarge)));
        assert!(matches!(parse("POST / HTTP/1.1\r\nContent-Length: 10\r\n\r\nshort"), Err(ParseError::Io(_))));
    }

    #[test]
    fn serializes_response() {
        let bytes = Response::text(200, "hi").to_bytes();
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(text.contains("Content-Length: 2\r\n"));
        assert!(text.ends_with("\r\n\r\nhi"));
    }
}
```

네트워크에서 오는 바이트는 9장에서 말한 **외부 입력**의 전형입니다. 악의적이거나 고장 난 클라이언트가 무엇이든 보낼 수 있습니다. `Request::read_from`은 요구 사항 5를 지키기 위해 다음과 같이 방어합니다.

- **크기 제한.** 요청 줄과 헤더의 합이 `MAX_HEAD`(8KB)를, 본문이 `MAX_BODY`(64KB)를 넘으면 `TooLarge`로 거부합니다. 제한이 없으면 클라이언트가 끝없이 헤더를 보내 메모리를 고갈시킬 수 있습니다. 특히 `Content-Length: 99999999999`를 믿고 `vec![0; len]`을 할당하면 요청 하나로 서버가 죽습니다.
- **명시적인 오류 타입.** `ParseError`의 각 변형은 응답 상태 코드로 대응됩니다(`From<&ParseError> for Response`). 잘못된 요청은 패닉이 아니라 400, 413, 501 응답이 됩니다. 9장의 원칙대로 외부 입력의 문제는 `Result`로 다룹니다.
- **패닉하지 않는 자르기.** 헤더는 `split_once(':')`로 나누고, 바이트 위치로 문자열을 자르지 않습니다(5장).
- **헤더 이름의 정규화.** HTTP 헤더 이름은 대소문자를 구분하지 않으므로 소문자로 바꿔 저장합니다. `headers["content-length"]`는 클라이언트가 `Content-Length`라고 보내든 `content-length`라고 보내든 찾아집니다.

`read_from`이 `TcpStream`이 아니라 `&mut impl BufRead`를 받는 것도 중요한 설계 결정입니다. 그 덕분에 단위 테스트에서 `BufReader::new(raw.as_bytes())`처럼 메모리의 바이트로 해석기를 검사할 수 있습니다. 네트워크 없이, 빠르고 결정적으로. 20장의 "숨은 입력을 주입하라"를 트레이트로 실천한 것입니다.

`Response`는 빌더 패턴으로 만듭니다. `Response::new(200).header(...).body(...)`처럼 `self`를 받아 고친 `self`를 돌려주는 메서드를 이어 씁니다(7장의 `self` 수신자). `to_bytes`는 항상 `Content-Length`와 `Connection: close`를 붙입니다. 이 서버는 응답 하나를 보내고 연결을 닫으므로, 클라이언트에게 그 사실을 알려야 합니다.

## 21.3 라우터: 클로저를 저장하기

**목록 21-2** 경로와 처리기 연결 (`code/ch21-web-server/src/router.rs`)

```rust,ignore
//! 메서드와 경로로 처리기를 찾는다.

use crate::http::{Method, Request, Response};

/// 처리기. 여러 작업 스레드가 동시에 호출하므로 `Send + Sync`여야 한다.
pub type Handler = Box<dyn Fn(&Request) -> Response + Send + Sync>;

struct Route {
    method: Method,
    pattern: String, // "/hello/:name" style
    handler: Handler,
}

#[derive(Default)]
pub struct Router {
    routes: Vec<Route>,
}

/// 경로 매개변수. `/hello/:name`에 `/hello/ferris`가 맞으면 `("name", "ferris")`.
#[derive(Debug, Default, PartialEq)]
pub struct Params(pub Vec<(String, String)>);

impl Params {
    pub fn get(&self, name: &str) -> Option<&str> {
        self.0.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }
}

/// 패턴과 경로(쿼리 문자열 제외)를 맞춰 본다.
pub fn match_path(pattern: &str, path: &str) -> Option<Params> {
    let path = path.split('?').next().unwrap_or("");
    let pat: Vec<&str> = pattern.trim_matches('/').split('/').collect();
    let got: Vec<&str> = path.trim_matches('/').split('/').collect();
    if pat.len() != got.len() {
        return None;
    }
    let mut params = Vec::new();
    for (p, g) in pat.iter().zip(&got) {
        if let Some(name) = p.strip_prefix(':') {
            if g.is_empty() {
                return None;
            }
            params.push((name.to_string(), g.to_string()));
        } else if p != g {
            return None;
        }
    }
    Some(Params(params))
}

impl Router {
    pub fn new() -> Self {
        Self::default()
    }

    /// 처리기는 요청과 경로 매개변수를 받는다.
    pub fn route<F>(mut self, method: Method, pattern: &str, f: F) -> Self
    where
        F: Fn(&Request, &Params) -> Response + Send + Sync + 'static,
    {
        let pattern_owned = pattern.to_string();
        let handler: Handler = Box::new(move |req| {
            let params = match_path(&pattern_owned, &req.path).unwrap_or_default();
            f(req, &params)
        });
        self.routes.push(Route { method, pattern: pattern.to_string(), handler });
        self
    }

    pub fn get<F>(self, pattern: &str, f: F) -> Self
    where
        F: Fn(&Request, &Params) -> Response + Send + Sync + 'static,
    {
        self.route(Method::Get, pattern, f)
    }

    pub fn post<F>(self, pattern: &str, f: F) -> Self
    where
        F: Fn(&Request, &Params) -> Response + Send + Sync + 'static,
    {
        self.route(Method::Post, pattern, f)
    }

    /// 경로가 맞는 처리기를 찾는다. 경로는 맞지만 메서드가 다르면 405.
    pub fn handle(&self, req: &Request) -> Response {
        let mut path_matched = false;
        for r in &self.routes {
            if match_path(&r.pattern, &req.path).is_some() {
                if r.method == req.method {
                    return (r.handler)(req);
                }
                path_matched = true;
            }
        }
        if path_matched {
            Response::text(405, "method not allowed\n")
        } else {
            Response::text(404, format!("no route for {}\n", req.path))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn req(method: Method, path: &str) -> Request {
        Request { method, path: path.to_string(), headers: HashMap::new(), body: Vec::new() }
    }

    #[test]
    fn path_matching() {
        assert_eq!(match_path("/", "/"), Some(Params::default()));
        assert_eq!(match_path("/a/b", "/a/b?x=1"), Some(Params::default()));
        assert_eq!(match_path("/hello/:name", "/hello/ferris").unwrap().get("name"), Some("ferris"));
        assert_eq!(match_path("/hello/:name", "/hello/"), None);
        assert_eq!(match_path("/hello/:name", "/hello/a/b"), None);
        assert_eq!(match_path("/a", "/b"), None);
    }

    #[test]
    fn dispatch() {
        let router = Router::new()
            .get("/", |_, _| Response::text(200, "home"))
            .get("/hello/:name", |_, p| Response::text(200, format!("hi {}", p.get("name").unwrap())))
            .post("/echo", |r, _| Response::new(200).body(r.body.clone()));
        assert_eq!(router.handle(&req(Method::Get, "/")).body, b"home");
        assert_eq!(router.handle(&req(Method::Get, "/hello/ann")).body, b"hi ann");
        assert_eq!(router.handle(&req(Method::Get, "/echo")).status, 405);
        assert_eq!(router.handle(&req(Method::Get, "/nope")).status, 404);
    }
}
```

라우터는 15장 예제 15-4의 레지스트리를 발전시킨 것입니다. 처리기는 각자 다른 타입의 클로저이므로 `Box<dyn Fn(&Request) -> Response + Send + Sync>`에 담아 벡터에 저장합니다.

바운드 `Send + Sync`가 핵심입니다. 라우터는 `Arc<Router>`로 모든 작업 스레드가 **공유**하고, 여러 스레드가 같은 처리기를 **동시에** 호출할 수 있습니다. 18장의 정의대로 여러 스레드가 `&`로 동시에 접근하려면 `Sync`, 다른 스레드로 옮기려면 `Send`여야 합니다. 그래서 처리기가 `RefCell`이나 `Rc`를 캡처하면 경로를 등록하는 순간 컴파일 오류가 납니다(21.7절 실수 2). `main.rs`의 `/hits` 처리기가 요청 수를 셀 때 `AtomicUsize`를 쓰는 이유입니다. 15장의 기준으로 처리기는 `Fn`이어야 합니다. 여러 스레드가 동시에 호출하므로 `FnMut`의 배타적 접근을 보장할 수 없기 때문입니다.

`route` 메서드는 사용자에게 `Fn(&Request, &Params) -> Response`를 받아, 경로 매개변수를 추출하는 단계를 덧붙인 `Handler`로 감쌉니다. **클로저를 받아 클로저로 감싸는** 이 기법은 연습 문제 4의 미들웨어로 이어집니다.

`match_path`는 패턴과 경로를 `/` 단위로 나눠 비교하고, `:name` 조각은 매개변수로 모읍니다. 쿼리 문자열(`?` 뒤)은 비교에서 제외합니다. 경로 패턴을 정규식이 아닌 이렇게 단순한 규칙으로 정한 것은 의도적입니다. 동작을 예측하기 쉽고, 매칭이 빠르며, 테스트하기 쉽습니다.

## 21.4 스레드 풀

### 왜 스레드 풀인가

가장 단순한 서버는 연결을 하나씩 순서대로 처리합니다. 예제 21-1에서 작업 스레드를 하나만 두면 그 동작을 볼 수 있습니다. 200ms 걸리는 요청 여덟 개가 1.6초 걸립니다. 한 클라이언트의 느린 요청이 다른 모든 클라이언트를 기다리게 합니다.

**예제 21-1** 스레드 수에 따른 처리 시간 (`code/ch21-web-server/examples/ex01_load.rs`)

```rust,ignore
//! 예제 21-1: 서버를 띄우고, 동시에 요청을 보내 스레드 수에 따른 차이를 본다.
//! 실행: cargo run -p ch21-web-server --example ex01_load

use ch21_web_server::{Response, Router, Server};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::thread;
use std::time::{Duration, Instant};

fn slow_router() -> Router {
    Router::new().get("/work", |_, _| {
        thread::sleep(Duration::from_millis(200)); // pretend to do 200 ms of work
        Response::text(200, "done")
    })
}

fn fetch(addr: SocketAddr) -> bool {
    let mut s = TcpStream::connect(addr).expect("connect");
    s.write_all(b"GET /work HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).unwrap();
    out.starts_with("HTTP/1.1 200")
}

fn main() {
    for threads in [1, 4, 8] {
        let handle = Server::bind("127.0.0.1:0", slow_router(), threads).unwrap().spawn().unwrap();
        let addr = handle.addr();
        let start = Instant::now();
        let clients: Vec<_> = (0..8).map(|_| thread::spawn(move || fetch(addr))).collect();
        let ok = clients.into_iter().map(|c| c.join().unwrap()).filter(|&b| b).count();
        // Round to the nearest 100 ms so the output is stable.
        let ms = (start.elapsed().as_millis() + 50) / 100 * 100;
        println!("{threads} worker(s): {ok}/8 requests ok in about {ms} ms");
        handle.shutdown();
    }
}
```

```text
1 worker(s): 8/8 requests ok in about 1600 ms
4 worker(s): 8/8 requests ok in about 400 ms
8 worker(s): 8/8 requests ok in about 200 ms
```

다음으로 떠오르는 방법은 **연결마다 스레드를 만드는** 것입니다. `thread::spawn(move || handle_connection(stream))` 한 줄이면 됩니다. 하지만 연결이 만 개 들어오면 스레드도 만 개가 생깁니다. 스레드마다 스택 메모리(대개 수 MB의 가상 메모리)와 운영체제 자원이 들고, 수천 개의 스레드 사이를 오가는 문맥 전환 비용도 커집니다. 갑작스러운 트래픽이나 의도적인 공격에 서버가 무너집니다.

**스레드 풀(thread pool)** 은 정해진 수의 스레드를 미리 만들어 두고, 작업을 큐에 넣으면 빈 스레드가 꺼내 처리하는 구조입니다. 동시에 처리하는 요청 수에 상한이 생기고, 스레드를 만드는 비용도 처음 한 번만 듭니다.

### 구현

**목록 21-3** 고정 크기 스레드 풀 (`code/ch21-web-server/src/pool.rs`)

```rust,ignore
//! 고정 크기 스레드 풀.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

type Job = Box<dyn FnOnce() + Send + 'static>;

pub struct ThreadPool {
    workers: Vec<Worker>,
    sender: Option<Sender<Job>>, // None once shutdown has started
}

struct Worker {
    id: usize,
    handle: Option<JoinHandle<()>>,
}

/// 풀을 만들 수 없는 이유.
#[derive(Debug, PartialEq, Eq)]
pub struct PoolCreationError;

impl std::fmt::Display for PoolCreationError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "a thread pool needs at least one thread")
    }
}

impl std::error::Error for PoolCreationError {}

impl ThreadPool {
    /// `size`개의 작업 스레드를 만든다.
    ///
    /// # Errors
    ///
    /// `size`가 0이면 오류.
    pub fn new(size: usize) -> Result<ThreadPool, PoolCreationError> {
        if size == 0 {
            return Err(PoolCreationError);
        }
        let (sender, receiver) = mpsc::channel::<Job>();
        // One receiver, shared by all workers: whoever takes the lock gets the next job.
        let receiver = Arc::new(Mutex::new(receiver));
        let workers = (0..size).map(|id| Worker::spawn(id, Arc::clone(&receiver))).collect();
        Ok(ThreadPool { workers, sender: Some(sender) })
    }

    /// 작업을 큐에 넣는다. 빈 작업 스레드가 꺼내 실행한다.
    pub fn execute<F>(&self, f: F)
    where
        F: FnOnce() + Send + 'static,
    {
        if let Some(sender) = &self.sender {
            // Sending only fails if every worker has exited, which cannot happen before shutdown.
            let _ = sender.send(Box::new(f));
        }
    }

    pub fn size(&self) -> usize {
        self.workers.len()
    }
}

impl Worker {
    fn spawn(id: usize, receiver: Arc<Mutex<Receiver<Job>>>) -> Worker {
        let handle = thread::Builder::new()
            .name(format!("worker-{id}"))
            .spawn(move || {
                loop {
                    // The guard is a temporary: the lock is released before the job runs.
                    let message = receiver.lock().expect("receiver lock poisoned").recv();
                    match message {
                        Ok(job) => job(),
                        Err(_) => break, // channel closed: the pool is shutting down
                    }
                }
            })
            .expect("failed to spawn worker thread");
        Worker { id, handle: Some(handle) }
    }
}

impl Drop for ThreadPool {
    /// 우아한 종료: 새 작업을 막고, 큐의 작업이 모두 끝날 때까지 기다린다.
    fn drop(&mut self) {
        drop(self.sender.take()); // closing the channel makes every recv() return Err
        for worker in &mut self.workers {
            if let Some(handle) = worker.handle.take() {
                if handle.join().is_err() {
                    eprintln!("worker {} panicked", worker.id);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{Duration, Instant};

    #[test]
    fn zero_threads_is_an_error() {
        assert_eq!(ThreadPool::new(0).err(), Some(PoolCreationError));
    }

    #[test]
    fn runs_every_job_before_drop_returns() {
        let counter = Arc::new(AtomicUsize::new(0));
        {
            let pool = ThreadPool::new(4).unwrap();
            for _ in 0..100 {
                let c = Arc::clone(&counter);
                pool.execute(move || {
                    c.fetch_add(1, Ordering::SeqCst);
                });
            }
        } // drop waits for the queue to drain
        assert_eq!(counter.load(Ordering::SeqCst), 100);
    }

    #[test]
    fn jobs_run_in_parallel() {
        let pool = ThreadPool::new(4).unwrap();
        let start = Instant::now();
        for _ in 0..4 {
            pool.execute(|| thread::sleep(Duration::from_millis(200)));
        }
        drop(pool);
        assert!(start.elapsed() < Duration::from_millis(700), "took {:?}", start.elapsed());
    }

    #[test]
    fn a_panicking_job_kills_only_its_worker() {
        let pool = ThreadPool::new(2).unwrap();
        pool.execute(|| panic!("job failed"));
        let done = Arc::new(AtomicUsize::new(0));
        let d = Arc::clone(&done);
        pool.execute(move || {
            d.fetch_add(1, Ordering::SeqCst);
        });
        drop(pool);
        assert_eq!(done.load(Ordering::SeqCst), 1);
    }
}
```

설계의 중심은 **하나의 채널을 모든 작업 스레드가 공유하는** 것입니다. `execute`는 작업(클로저)을 상자에 담아 채널로 보내고, 작업 스레드들은 `Arc<Mutex<Receiver<Job>>>`로 공유한 수신자에서 다음 작업을 꺼냅니다. 18장의 `mpsc` 채널은 수신자가 하나뿐이어서, 여러 스레드가 받으려면 `Mutex`로 감싸야 합니다. 잠금을 얻은 스레드 하나만 다음 작업을 받습니다.

타입들을 하나씩 짚어 봅시다.

- **`type Job = Box<dyn FnOnce() + Send + 'static>`**. 작업은 한 번 실행되고(`FnOnce`), 다른 스레드로 옮겨지며(`Send`), 언제 실행될지 모르므로 짧게 사는 참조를 담을 수 없습니다(`'static`). 바로 `thread::spawn`의 바운드와 같습니다(18장). 실행할 클로저의 타입이 제각각이므로 트레이트 객체로 상자에 담습니다(12장).
- **`execute<F: FnOnce() + Send + 'static>`**. 사용자는 상자를 신경 쓰지 않고 클로저를 그대로 넘깁니다. 상자에 담는 것은 풀의 내부 구현입니다.
- **`ThreadPool::new`는 `Result`를 돌려줍니다.** 스레드 0개짜리 풀은 작업을 영원히 실행하지 않으므로 9장의 기준에 따라 오류로 알립니다. `PoolCreationError`는 `Display`와 `Error`를 구현하므로 `Server::bind`에서 `io::Error::other`로 감싸 전파할 수 있습니다.

작업 스레드의 반복문에는 이 장에서 가장 중요한 한 줄이 있습니다.

```rust,ignore
let message = receiver.lock().expect("receiver lock poisoned").recv();
```

`lock()`이 돌려준 가드는 이름 없는 임시 값이므로 **이 문장의 세미콜론에서 해제됩니다**(4장, 18장). 그래서 작업을 실행하는 동안에는 잠금을 쥐고 있지 않고, 다른 작업 스레드가 다음 작업을 꺼낼 수 있습니다. 이것을 `while let Ok(job) = receiver.lock().unwrap().recv() { job(); }`이라고 쓰면, 같은 코드처럼 보이지만 가드가 **반복문 본문이 끝날 때까지** 살아 있어 작업 스레드들이 사실상 하나씩 실행됩니다. 컴파일 오류도 경고도 없이 병렬성만 사라지는 이 함정은 21.7절 실수 4에서 실제로 측정해 봅니다.

## 21.5 서버와 우아한 종료

**목록 21-4** 연결 수락과 종료 (`code/ch21-web-server/src/server.rs`)

```rust,ignore
//! 연결을 받아 스레드 풀에 넘기고, 요청을 받으면 종료하는 서버.

use crate::http::{Request, Response};
use crate::pool::ThreadPool;
use crate::router::Router;
use std::io::{self, BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// 처리한 연결 수 등 서버 통계.
#[derive(Debug, Default)]
pub struct Stats {
    pub connections: AtomicUsize,
    pub errors: AtomicUsize,
}

pub struct Server {
    listener: TcpListener,
    router: Arc<Router>,
    pool: ThreadPool,
    stats: Arc<Stats>,
    stop: Arc<AtomicBool>,
}

/// 실행 중인 서버를 멈추는 손잡이.
pub struct ServerHandle {
    addr: SocketAddr,
    stop: Arc<AtomicBool>,
    stats: Arc<Stats>,
    thread: Option<JoinHandle<()>>,
}

impl Server {
    /// 주소에 바인드한다. 포트 0은 운영체제가 빈 포트를 고르게 한다(테스트에 유용).
    pub fn bind(addr: &str, router: Router, threads: usize) -> io::Result<Server> {
        let listener = TcpListener::bind(addr)?;
        let pool = ThreadPool::new(threads).map_err(io::Error::other)?;
        Ok(Server {
            listener,
            router: Arc::new(router),
            pool,
            stats: Arc::new(Stats::default()),
            stop: Arc::new(AtomicBool::new(false)),
        })
    }

    pub fn local_addr(&self) -> io::Result<SocketAddr> {
        self.listener.local_addr()
    }

    pub fn stats(&self) -> Arc<Stats> {
        Arc::clone(&self.stats)
    }

    /// 종료 신호를 받을 때까지 연결을 받는다. 돌아가기 전에 진행 중인 요청을 모두 마친다.
    pub fn run(self) {
        for stream in self.listener.incoming() {
            if self.stop.load(Ordering::SeqCst) {
                break;
            }
            let stream = match stream {
                Ok(s) => s,
                Err(_) => {
                    self.stats.errors.fetch_add(1, Ordering::Relaxed);
                    continue;
                }
            };
            self.stats.connections.fetch_add(1, Ordering::Relaxed);
            let router = Arc::clone(&self.router);
            let stats = Arc::clone(&self.stats);
            self.pool.execute(move || {
                if handle_connection(stream, &router).is_err() {
                    stats.errors.fetch_add(1, Ordering::Relaxed);
                }
            });
        }
        // `self.pool` is dropped here: the pool waits for queued requests to finish.
    }

    /// 별도 스레드에서 실행하고, 멈출 수 있는 손잡이를 돌려준다.
    pub fn spawn(self) -> io::Result<ServerHandle> {
        let addr = self.local_addr()?;
        let stop = Arc::clone(&self.stop);
        let stats = Arc::clone(&self.stats);
        let thread = thread::Builder::new().name("acceptor".into()).spawn(move || self.run())?;
        Ok(ServerHandle { addr, stop, stats, thread: Some(thread) })
    }
}

impl ServerHandle {
    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn stats(&self) -> &Stats {
        &self.stats
    }

    /// 종료한다. `accept`는 막혀 있으므로 자기 자신에게 연결해 깨운다.
    pub fn shutdown(mut self) {
        self.stop_and_join();
    }

    fn stop_and_join(&mut self) {
        if let Some(t) = self.thread.take() {
            self.stop.store(true, Ordering::SeqCst);
            let _ = TcpStream::connect(self.addr); // wake up the blocking accept()
            let _ = t.join();
        }
    }
}

impl Drop for ServerHandle {
    fn drop(&mut self) {
        self.stop_and_join();
    }
}

/// 연결 하나를 처리한다: 요청 하나를 읽고, 응답하고, 닫는다.
pub fn handle_connection(stream: TcpStream, router: &Router) -> io::Result<()> {
    // A client that connects and then says nothing must not occupy a worker forever.
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut writer = stream.try_clone()?;
    let mut reader = BufReader::new(stream);
    let response = match Request::read_from(&mut reader) {
        Ok(req) => router.handle(&req),
        Err(e) => Response::from(&e),
    };
    writer.write_all(&response.to_bytes())?;
    writer.flush()
}
```

### 연결 처리

`run`은 `listener.incoming()`으로 연결을 하나씩 받아, `Arc::clone`한 라우터와 함께 클로저로 감싸 풀에 넘깁니다. 18장의 "반복문 안에서 `Arc::clone`으로 섀도잉한 뒤 `move`"라는 관용구 그대로입니다.

`handle_connection`은 연결 하나에서 요청 하나를 읽고 응답을 쓴 뒤 연결을 닫습니다. 첫 줄의 `set_read_timeout`이 요구 사항 5의 마지막 부분을 지킵니다. 연결만 해 놓고 아무것도 보내지 않는 클라이언트가 있다면, 시간 제한이 없을 때 작업 스레드 하나가 영원히 `read`에서 기다립니다. 그런 클라이언트가 작업 스레드 수만큼 있으면 서버 전체가 멈춥니다. 이런 공격을 **슬로로리스(slowloris)** 라고 부릅니다. 시간 제한이 지나면 `read`가 오류를 돌려주고, 해석기는 400으로 응답한 뒤 연결을 닫습니다.

`stream.try_clone()`으로 같은 연결을 읽기용과 쓰기용 두 핸들로 나눈 것은, 읽기용을 `BufReader`가 소유해 버리기 때문입니다. 두 핸들은 운영체제 수준에서 같은 소켓을 가리킵니다.

### 우아한 종료

요구 사항 6은 "새 연결은 받지 않되 받은 요청은 끝까지"입니다. 이것을 두 단계로 구현합니다.

**1단계: 수락을 멈추기.** `run`의 반복문은 연결을 받을 때마다 `stop` 플래그(`AtomicBool`)를 확인하고, 켜져 있으면 빠져나옵니다. 문제는 `incoming()`이 다음 연결이 올 때까지 **막혀(block)** 있다는 것입니다. 플래그를 켜도 다음 연결이 오기 전에는 확인할 기회가 없습니다. `ServerHandle::shutdown`은 플래그를 켠 뒤 **자기 자신에게 연결해** 막힌 `accept`를 깨우는 고전적인 기법을 씁니다. 그 연결은 플래그 확인 직후 버려집니다.

**2단계: 진행 중인 작업 마치기.** `run`이 반복문을 빠져나오면 함수가 끝나면서 `self.pool`이 해제되고, `ThreadPool`의 `Drop`이 실행됩니다. `Drop`은 먼저 `sender`를 해제해 채널을 닫습니다. 18장에서 배운 대로 모든 `Sender`가 해제되면 `recv()`는 큐에 남은 작업을 다 돌려준 **뒤에** `Err`를 돌려주므로, 작업 스레드들은 큐를 모두 비운 다음 반복문을 빠져나옵니다. `Drop`은 마지막으로 모든 작업 스레드를 `join`해 끝날 때까지 기다립니다.

`sender`를 `Option<Sender<Job>>`으로 둔 것은 `Drop`의 `&mut self`에서 `Sender`를 **꺼내** 해제하기 위해서입니다(`take()`). 작업 스레드의 `JoinHandle`도 같은 이유로 `Option`에 담았습니다. `join`은 `self`를 소비하는데 `&mut self`에서는 필드를 이동할 수 없기 때문입니다(21.7절 실수 3). 4장의 `Option::take`가 여기서 진가를 발휘합니다.

결과적으로 종료는 RAII로 표현됩니다. `ServerHandle`을 해제하면(`shutdown`을 부르든, 스코프를 벗어나든) 수락이 멈추고, 풀이 해제되며, 큐가 비워지고, 스레드가 모두 끝납니다. 통합 테스트의 `shutdown_finishes_in_flight_requests`가 이 성질을 검사합니다.

> **참고**: 실제 서버라면 Ctrl-C(SIGINT) 신호를 받아 `shutdown`을 호출하도록 연결합니다. 표준 라이브러리에는 신호 처리 기능이 없으므로 `ctrlc` 같은 크레이트를 쓰며, 연습으로 직접 연결해 보기를 권합니다.

### 실행 파일

**목록 21-5** 경로 등록과 실행 (`code/ch21-web-server/src/main.rs`)

```rust,ignore
//! 멀티스레드 웹 서버.
//!
//! 실행: cargo run -p ch21-web-server -- [포트] [스레드 수]
//! 확인: curl http://127.0.0.1:7878/hello/ferris

use ch21_web_server::{Response, Router, Server};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::Duration;

fn build_router(hits: Arc<AtomicUsize>) -> Router {
    Router::new()
        .get("/", |_, _| Response::html("<!doctype html><h1>Hello from Rust</h1>\n"))
        .get("/hello/:name", |_, p| Response::text(200, format!("hello, {}!\n", p.get("name").unwrap_or("?"))))
        .get("/sleep", |_, _| {
            thread::sleep(Duration::from_secs(2));
            Response::text(200, "slept 2s\n")
        })
        .get("/hits", move |_, _| {
            let n = hits.fetch_add(1, Ordering::Relaxed) + 1;
            Response::text(200, format!("{n}\n"))
        })
        .post("/echo", |req, _| Response::new(200).header("Content-Type", "application/octet-stream").body(req.body.clone()))
}

fn main() -> std::io::Result<()> {
    let mut args = std::env::args().skip(1);
    let port: u16 = args.next().and_then(|a| a.parse().ok()).unwrap_or(7878);
    let threads: usize = args.next().and_then(|a| a.parse().ok()).unwrap_or(4);

    let router = build_router(Arc::new(AtomicUsize::new(0)));
    let server = Server::bind(&format!("127.0.0.1:{port}"), router, threads)?;
    println!("listening on http://{} with {threads} worker threads (Ctrl-C to stop)", server.local_addr()?);
    server.run();
    Ok(())
}
```

`main.rs`는 경로를 등록하고 서버를 실행할 뿐입니다. 6장부터 지켜 온 "얇은 껍질" 원칙입니다. `/hits` 처리기는 `Arc<AtomicUsize>`를 `move`로 캡처해 모든 작업 스레드가 공유하는 카운터를 갱신합니다.

## 21.6 통합 테스트

**목록 21-6** 실제 TCP 연결로 하는 통합 테스트 (`code/ch21-web-server/tests/server.rs`)

```rust,ignore
//! 통합 테스트: 실제 TCP 연결로 서버를 검사한다. 포트 0으로 바인드해 테스트끼리 충돌하지 않는다.

use ch21_web_server::{Response, Router, Server};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::atomic::Ordering;
use std::thread;
use std::time::{Duration, Instant};

fn router() -> Router {
    Router::new()
        .get("/", |_, _| Response::text(200, "home"))
        .get("/hello/:name", |_, p| Response::text(200, format!("hi {}", p.get("name").unwrap())))
        .get("/slow", |_, _| {
            thread::sleep(Duration::from_millis(300));
            Response::text(200, "slow")
        })
        .post("/echo", |r, _| Response::new(200).body(r.body.clone()))
}

/// 원시 요청을 보내고 (상태 코드, 본문)을 돌려준다.
fn send(addr: SocketAddr, raw: &str) -> (u16, String) {
    let mut s = TcpStream::connect(addr).unwrap();
    s.write_all(raw.as_bytes()).unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).unwrap();
    let status = out[9..12].parse().unwrap();
    let body = out.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default();
    (status, body)
}

fn get(addr: SocketAddr, path: &str) -> (u16, String) {
    send(addr, &format!("GET {path} HTTP/1.1\r\nHost: test\r\n\r\n"))
}

#[test]
fn serves_routes_and_errors() {
    let handle = Server::bind("127.0.0.1:0", router(), 2).unwrap().spawn().unwrap();
    let addr = handle.addr();
    assert_eq!(get(addr, "/"), (200, "home".into()));
    assert_eq!(get(addr, "/hello/ferris"), (200, "hi ferris".into()));
    assert_eq!(get(addr, "/missing").0, 404);
    assert_eq!(send(addr, "POST / HTTP/1.1\r\n\r\n").0, 405);
    assert_eq!(send(addr, "PUT / HTTP/1.1\r\n\r\n").0, 501);
    assert_eq!(send(addr, "GET /\r\n\r\n").0, 400); // no HTTP version
    assert_eq!(send(addr, "garbage\r\n\r\n").0, 501); // an unknown first word is read as a method
    assert_eq!(send(addr, "POST /echo HTTP/1.1\r\nContent-Length: 4\r\n\r\nping"), (200, "ping".into()));
    handle.shutdown();
}

#[test]
fn handles_requests_concurrently() {
    let handle = Server::bind("127.0.0.1:0", router(), 4).unwrap().spawn().unwrap();
    let addr = handle.addr();
    let start = Instant::now();
    let clients: Vec<_> = (0..4).map(|_| thread::spawn(move || get(addr, "/slow"))).collect();
    for c in clients {
        assert_eq!(c.join().unwrap().1, "slow");
    }
    // Four 300 ms requests on four workers: about 300 ms, not 1200 ms.
    assert!(start.elapsed() < Duration::from_millis(1000), "took {:?}", start.elapsed());
    assert!(handle.stats().connections.load(Ordering::Relaxed) >= 4);
    handle.shutdown();
}

#[test]
fn shutdown_finishes_in_flight_requests() {
    let handle = Server::bind("127.0.0.1:0", router(), 2).unwrap().spawn().unwrap();
    let addr = handle.addr();
    let client = thread::spawn(move || get(addr, "/slow"));
    thread::sleep(Duration::from_millis(50)); // let the request reach a worker
    handle.shutdown(); // must wait for /slow to complete
    assert_eq!(client.join().unwrap(), (200, "slow".into()));
}
```

20장의 원칙들이 네트워크 서버 테스트에 적용되었습니다.

- **포트 0으로 바인드합니다.** 운영체제가 비어 있는 포트를 골라 주므로, 병렬로 실행되는 테스트들이 같은 포트를 두고 충돌하지 않습니다(20.8절 실수 5). `handle.addr()`로 실제로 배정된 주소를 얻습니다.
- **원시 바이트로 요청합니다.** HTTP 클라이언트 라이브러리를 쓰지 않고 직접 바이트를 보내므로, `PUT`이나 버전 없는 요청처럼 정상적인 클라이언트가 보내지 않을 입력도 검사할 수 있습니다.
- **동시성을 시간으로 검사합니다.** `handles_requests_concurrently`는 300ms 걸리는 요청 네 개가 약 300ms 만에 끝나는지 확인합니다. 시간 기반 테스트는 느린 CI 환경에서 흔들릴 수 있으므로 기준을 넉넉하게(1초) 잡았습니다.
- **우아한 종료를 검사합니다.** 느린 요청을 보낸 직후 종료를 호출해도 그 요청이 정상 응답을 받는지 확인합니다.
- **`ServerHandle`의 `Drop`이 정리를 보장합니다.** 테스트가 단언에서 실패해 패닉해도 서버 스레드가 남지 않습니다(20장의 RAII 픽스처).

이 테스트들을 처음 작성할 때 한 가지 실패가 있었습니다. `"garbage\r\n\r\n"`을 보내면 400을 기대했는데, 서버는 501을 돌려주었습니다. 해석기가 요청 줄의 첫 단어를 메서드로 읽기 때문에, `garbage`는 "형식 오류"가 아니라 "모르는 메서드"가 됩니다. HTTP 명세에 비추어도 타당한 동작이므로, 테스트의 기대값을 고치고 형식 오류를 검사하는 별도의 사례(`GET /` 뒤에 버전이 없는 요청)를 추가했습니다. **테스트가 실패했을 때 코드와 테스트 중 무엇이 틀렸는지 판단하는 것**도 테스트를 쓰는 과정의 일부입니다.

## 21.7 흔한 실수와 컴파일러 메시지 읽기

이 절의 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch21-web-server/src/mistakes.rs`의 문서 테스트와 단위 테스트로 검증됩니다.

### 실수 1: Rc를 작업 스레드로 보냄 (E0277)

```rust,ignore
use ch21_web_server::ThreadPool;
use std::rc::Rc;

fn main() {
    let pool = ThreadPool::new(2).unwrap();
    let config = Rc::new(String::from("cfg"));
    let c = Rc::clone(&config);
    pool.execute(move || println!("{c}"));
}
```

```text
error[E0277]: `Rc<String>` cannot be sent between threads safely
  --> src/main.rs:7:18
   |
 7 |     pool.execute(move || println!("{c}"));
   |          ------- -------^^^^^^^^^^^^^^^^
   |          |       |
   |          |       `Rc<String>` cannot be sent between threads safely
   |          |       within this `{closure@src/main.rs:7:18: 7:25}`
   |          required by a bound introduced by this call
   |
   = help: within `{closure@src/main.rs:7:18: 7:25}`, the trait `Send` is not implemented for `Rc<String>`
note: required by a bound in `ThreadPool::execute`
  --> ch21-web-server/src/pool.rs:51:23
   |
51 |         F: FnOnce() + Send + 'static,
   |                       ^^^^ required by this bound in `ThreadPool::execute`
```

17장 실수 4와 같은 오류지만, 이번에는 마지막 `note`가 **우리가 작성한** `ThreadPool::execute`의 바운드를 가리킵니다. 우리가 정의한 API의 바운드도 표준 라이브러리와 똑같이 컴파일러가 강제합니다. 풀을 설계할 때 `Send` 바운드를 빠뜨렸다면, 풀 내부의 `sender.send(Box::new(f))`에서 오류가 났을 것입니다. 바운드를 공개 시그니처에 명시하면 오류가 사용자의 코드 위치에서 보고되어 훨씬 이해하기 쉽습니다. `Arc`로 바꾸면 해결됩니다.

### 실수 2: 처리기가 RefCell을 공유 (E0277)

```rust,ignore
use ch21_web_server::{Response, Router};
use std::cell::RefCell;

fn main() {
    let hits = RefCell::new(0);
    let router = Router::new().get("/hits", move |_, _| {
        *hits.borrow_mut() += 1;
        Response::text(200, hits.borrow().to_string())
    });
}
```

```text
error[E0277]: `RefCell<i32>` cannot be shared between threads safely
  --> src/main.rs:6:45
   |
 6 |       let router = Router::new().get("/hits", move |_, _| {
   |                                  ---          ^----------
   |                                  |            |
   |                                  |            within this `{closure@src/main.rs:6:45: 6:56}`
   |                                  required by a bound introduced by this call
 ...
   = help: within `{closure@...}`, the trait `Sync` is not implemented for `RefCell<i32>`
   = note: if you want to do aliasing and mutation between multiple threads, use `std::sync::RwLock` instead
note: required by a bound in `Router::get`
```

단일 스레드 프로그램이었다면 맞는 코드입니다. 하지만 여러 작업 스레드가 같은 처리기를 동시에 호출하므로 `RefCell`의 비원자적 차용 카운터가 경쟁에 노출됩니다. 컴파일러의 제안처럼 `Mutex`나 `RwLock`을 쓰거나, 카운터라면 `main.rs`처럼 `AtomicUsize`를 씁니다. 경로를 **등록하는 시점**에 오류가 나므로, 서버를 실행해 보기 전에 문제를 알 수 있습니다.

### 실수 3: &mut self에서 JoinHandle을 꺼내 join (E0507)

```rust,compile_fail
use std::thread::JoinHandle;

struct Worker { handle: JoinHandle<()> }
struct Pool { workers: Vec<Worker> }

impl Drop for Pool {
    fn drop(&mut self) {
        for worker in &mut self.workers {
            worker.handle.join().unwrap();
        }
    }
}
```

```text
error[E0507]: cannot move out of `worker.handle` which is behind a mutable reference
 --> src/lib.rs:9:13
  |
9 |             worker.handle.join().unwrap();
  |             ^^^^^^^^^^^^^ ------ `worker.handle` moved due to this method call
  |             |
  |             move occurs because `worker.handle` has type `JoinHandle<()>`, which does not implement the `Copy` trait
  |
note: `JoinHandle::<T>::join` takes ownership of the receiver `self`, which moves `worker.handle`
```

`join(self)`는 핸들을 소비하는데, `drop(&mut self)`에서는 필드를 빌릴 수만 있고 옮길 수는 없습니다. 7장 실수 3과 같은 구조입니다. 필드를 `Option<JoinHandle<()>>`로 바꾸고 `worker.handle.take()`로 꺼내면, 필드에는 `None`이 남고 우리는 핸들을 소유하게 됩니다. `self.workers.drain(..)`으로 벡터에서 작업 스레드를 통째로 꺼내는 방법도 있습니다(연습 문제 3의 `BoundedPool`).

### 실수 4(논리 오류): while let으로 작업을 받아 잠금을 쥔 채 실행

```rust,ignore
// Looks equivalent to the version in pool.rs, but is not.
while let Ok(job) = receiver.lock().unwrap().recv() {
    job(); // the MutexGuard is still alive here!
}
```

이 코드는 컴파일되고, 모든 작업을 올바르게 실행하며, 테스트도 대부분 통과합니다. 하지만 **작업 스레드가 하나인 것처럼** 동작합니다. `while let`의 조건식에서 만들어진 임시 값(가드)은 반복문 본문이 끝날 때까지 살아 있으므로, 한 스레드가 작업을 실행하는 동안 다른 스레드들은 `lock()`에서 기다립니다.

`mistakes.rs`의 테스트가 두 방식을 직접 측정합니다. 150ms짜리 작업 네 개를 작업 스레드 네 개로 실행하면, 목록 21-3의 `let` + `match` 방식은 약 150ms, `while let` 방식은 약 600ms가 걸립니다. 작성하는 동안 측정한 값은 각각 200ms와 801ms였습니다(200ms 작업).

4장에서 배운 "임시 값은 문장의 끝에서 해제된다"는 규칙을 정확히 알면 피할 수 있는 버그입니다. **잠금 가드를 만드는 표현식은 별도의 `let` 문으로 끝내고, 그 결과만 다음 문장에서 쓰십시오.** 18장 퀴즈 4에서 같은 원리를 확인했습니다. (2024 에디션에서 `if let`의 임시 값 해제 시점이 앞당겨졌지만, `while let`과 `match`의 조건식은 여전히 본문이 끝날 때까지 임시 값을 유지합니다.)

### 실수 5(논리 오류): 시간 제한 없는 읽기

`handle_connection`에서 `set_read_timeout`을 빼도 모든 테스트가 통과합니다. 테스트의 클라이언트는 모두 요청을 바로 보내기 때문입니다. 하지만 실제 네트워크에서는 연결만 하고 아무것도 보내지 않는 클라이언트(느린 회선, 고장 난 프로그램, 공격자)가 있고, 그런 연결 네 개면 작업 스레드 네 개짜리 서버 전체가 멈춥니다. 외부 입력을 기다리는 모든 곳에는 상한(시간, 크기, 개수)이 있어야 합니다. 이런 결함은 정상 경로의 테스트로는 드러나지 않으므로, "적대적인 클라이언트"를 흉내 내는 테스트를 따로 작성해야 합니다(연습 문제 3과 더 읽을거리 참고).

## 21.8 돌아보기: 설계 관점

### 이 장에서 쓴 도구

| 필요 | 도구 | 장 |
|---|---|---|
| 서로 다른 처리기를 한 목록에 | `Box<dyn Fn + Send + Sync>` | 12, 15 |
| 처리기 공유 | `Arc<Router>` | 17, 18 |
| 작업 분배 | `mpsc` 채널 + `Arc<Mutex<Receiver>>` | 18 |
| 종료 신호 | `AtomicBool` | 18 |
| 자원 정리와 우아한 종료 | `Drop`, `Option::take` | 4, 17 |
| 외부 입력 방어 | `Result`, 오류 열거형, 크기와 시간 제한 | 9 |
| 네트워크 없이 해석기 테스트 | `impl BufRead` 매개변수 | 20 |
| 실제 연결로 통합 테스트 | 포트 0, RAII 핸들 | 20 |

### 스레드 기반 서버의 한계

예제 21-1에서 작업 스레드를 늘리면 처리 시간이 줄었습니다. 그렇다면 스레드를 만 개로 늘리면 되지 않을까요? 21.4절에서 말한 이유로 그럴 수 없습니다. 이 서버는 **동시에 처리할 수 있는 연결 수 = 작업 스레드 수**라는 근본적인 한계를 가집니다.

그런데 예제의 처리기가 한 일을 다시 보면, 대부분의 시간을 `thread::sleep`, 즉 **기다리는 데** 썼습니다. 실제 웹 서버의 처리기도 대부분의 시간을 데이터베이스 응답, 다른 서비스의 응답, 디스크를 기다리며 보냅니다. 기다리는 동안 스레드 하나를 통째로 붙잡아 두는 것은 낭비입니다.

**4부의 비동기 프로그래밍**은 이 문제를 풉니다. 기다리는 작업은 스레드를 놓아주고, 결과가 준비되면 다시 실행되도록 하는 것입니다. 그러면 적은 수의 스레드로 수만 개의 연결을 동시에 다룰 수 있습니다. 28장에서 직접 만든 `Future`, `Waker`, `block_on`이 그 원리이고, 23장에서 Tokio로 실전에 적용하며, 26장에서 이 장과 같은 서버를 비동기로 다시 만들어 차이를 비교합니다.

### 더 나아간다면

이 서버를 실무 수준으로 만들려면 다음이 필요합니다. 연결 유지(keep-alive)로 연결 하나에서 여러 요청을 처리하기, 청크 전송(chunked transfer encoding), TLS, 압축, 더 정교한 오류 로깅과 지표, 그리고 무엇보다 HTTP 명세의 수많은 예외 사항을 견디는 해석기입니다. 이 목록이 길다는 것 자체가 실무에서 검증된 프레임워크를 쓰는 이유입니다.

## 요약

- HTTP/1.1은 TCP 위의 텍스트 프로토콜이다. 요청 줄, `\r\n`으로 끝나는 헤더들, 빈 줄, `Content-Length` 바이트의 본문으로 이루어진다.
- 외부 입력은 크기 제한, 시간 제한, 명시적인 오류 타입으로 방어한다. 해석 실패는 패닉이 아니라 400, 413, 501 같은 응답이 된다.
- 해석기가 `impl BufRead`를 받게 하면 네트워크 없이 단위 테스트할 수 있다.
- 처리기는 `Box<dyn Fn(&Request) -> Response + Send + Sync>`로 저장한다. 여러 작업 스레드가 동시에 호출하므로 `Send + Sync`와 `Fn`이 필요하다.
- 스레드 풀은 정해진 수의 작업 스레드가 공유 채널(`Arc<Mutex<Receiver<Job>>>`)에서 작업을 꺼내 실행하는 구조다. 작업 타입은 `Box<dyn FnOnce() + Send + 'static>`이다.
- 잠금 가드는 `let` 문으로 끝내 작업 실행 전에 해제한다. `while let` 조건식의 가드는 본문 내내 살아 있어 병렬성을 없앤다.
- 우아한 종료는 플래그와 자기 연결로 수락을 멈추고, 풀의 `Drop`이 채널을 닫아 큐를 비운 뒤 모든 작업 스레드를 `join`하는 방식으로 구현한다. `Option::take`로 `&mut self`에서 소유권을 꺼낸다.
- 통합 테스트는 포트 0으로 바인드하고, 원시 바이트로 요청하며, RAII 핸들로 정리를 보장한다.
- 스레드 기반 서버의 동시 처리 수는 스레드 수로 제한된다. 기다리는 시간이 대부분인 작업에는 4부의 비동기 방식이 적합하다.

## 퀴즈

**문제 1.** 다음 요청에 서버는 어떤 상태 코드로 응답할까요?

1. `GET /hello/ann HTTP/1.1` (헤더 없음)
2. `POST /hello/ann HTTP/1.1`
3. `GET /hello/ HTTP/1.1`
4. `PATCH / HTTP/1.1`

<details>
<summary>정답 보기</summary>

**200, 405, 404, 501**입니다. 1번은 `/hello/:name`에 맞습니다. 2번은 경로는 맞지만 그 경로에 `POST` 처리기가 없으므로 405입니다. 3번은 `:name` 자리가 비어 있어 `match_path`가 거부하므로 어떤 경로에도 맞지 않아 404입니다. 4번은 해석기가 모르는 메서드이므로 501입니다.

</details>

**문제 2.** `Router`의 처리기 타입에서 `Sync` 바운드를 빼면 어떤 문제가 생길까요?

<details>
<summary>정답 보기</summary>

`Arc<Router>`를 여러 작업 스레드에 보낼 수 없게 됩니다. `Arc<T>`가 `Send`이려면 `T`가 `Sync`여야 하는데(18장), 처리기가 `Sync`가 아니면 `Router`도 `Sync`가 아니기 때문입니다. 그 결과 `Server::run`의 `self.pool.execute(...)`에서 컴파일 오류가 납니다. 바운드를 처리기 타입에 명시해 두면 오류가 처리기를 **등록하는** 사용자 코드에서 보고되어 원인을 찾기 쉽습니다.

</details>

**문제 3.** 작업 스레드가 2개인 풀에 각각 1초 걸리는 작업 5개를 넣으면, `drop(pool)`은 대략 언제 돌아올까요?

<details>
<summary>정답 보기</summary>

**약 3초 뒤**입니다. 두 스레드가 작업을 두 개씩 동시에 처리하므로 1초에 두 개씩, 다섯 개는 3초(2 + 2 + 1)가 걸립니다. `Drop`은 큐의 작업이 모두 끝나고 작업 스레드들이 종료될 때까지 기다립니다.

</details>

**문제 4.** `ThreadPool`의 `Drop`에서 `drop(self.sender.take())`를 빼먹으면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**프로그램이 영원히 멈춥니다.** 채널이 닫히지 않으므로 작업 스레드들의 `recv()`가 계속 다음 작업을 기다리고, `Drop`의 `join`은 끝나지 않는 스레드를 영원히 기다립니다. 18장 실수 5(원래의 `Sender`를 해제하지 않음)의 변형입니다. (`sender` 필드 자체는 `Drop::drop`이 끝난 **뒤에** 자동으로 해제되므로, `join` 시점에는 아직 살아 있습니다.)

</details>

**문제 5.** 통합 테스트에서 고정 포트(예: 7878) 대신 포트 0을 쓰는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

테스트들은 병렬로 실행되므로, 여러 테스트가 같은 포트에 바인드하려 하면 하나만 성공하고 나머지는 "주소가 이미 사용 중" 오류로 실패합니다. 개발자 컴퓨터에서 다른 프로그램이 그 포트를 쓰고 있을 수도 있습니다. 포트 0을 쓰면 운영체제가 비어 있는 포트를 골라 주므로 이런 충돌이 없습니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch21-web-server/src/solutions.rs`에 있습니다.

### 연습 문제 1: 쿼리 문자열

경로의 쿼리 문자열을 맵으로 바꾸는 `parse_query(path: &str) -> HashMap<String, String>`을 작성하고, 이것으로 `/add?a=40&b=2`에 `42`를 응답하는 처리기를 만드십시오. `+`는 공백으로, `%41` 같은 퍼센트 인코딩은 해당 바이트로 바꿉니다. 잘못된 인코딩(`%zz`, 끝의 `%`, `%` 뒤의 한글)에 패닉하면 안 됩니다. 숫자가 아니거나 더하기가 넘치면 400으로 응답합니다.

<details>
<summary>정답 보기</summary>

정답 파일의 `percent_decode`는 문자열을 **바이트 단위로** 처리합니다.

```rust,ignore
b'%' if i + 2 < bytes.len() => {
    match (hex(bytes[i + 1]), hex(bytes[i + 2])) {
        (Some(h), Some(l)) => {
            out.push(h * 16 + l);
            i += 2;
        }
        _ => out.push(b'%'),
    }
}
```

`%` 뒤의 두 글자를 `&s[i + 1..i + 3]`처럼 문자열로 잘라 파싱하고 싶어지지만, `%é1`처럼 `%` 뒤에 여러 바이트 문자가 오면 문자 경계가 아닌 곳을 잘라 패닉합니다(5장). 이 함정은 이 정답을 처음 작성할 때 실제로 빠졌다가 테스트를 추가하며 고친 것입니다. 디코딩한 바이트는 `String::from_utf8_lossy`로 문자열로 바꿔, `%E2%9C%93`처럼 여러 바이트로 인코딩된 문자(✓)도 올바르게 복원합니다.

`add_handler`는 `checked_add`(2장)로 오버플로를 확인합니다. 사용자 입력으로 하는 산술은 넘칠 수 있다고 가정해야 합니다.

</details>

### 연습 문제 2: 안전한 정적 파일 제공

지정한 루트 디렉터리 아래의 파일을 제공하는 `serve_file(root, url_path) -> Response`를 작성하십시오. 확장자에 따라 `Content-Type`을 정하고, 없는 파일은 404입니다. 가장 중요한 요구 사항은 `/../etc/passwd` 같은 경로로 **루트 밖의 파일을 읽을 수 없어야** 한다는 것입니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn safe_join(root: &Path, url_path: &str) -> Option<PathBuf> {
    let rel = url_path.split('?').next()?.trim_start_matches('/');
    let mut out = root.to_path_buf();
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(out)
}
```

**경로 탐색(path traversal)** 은 웹 서버에서 가장 흔한 보안 취약점 중 하나입니다. 문자열에서 `..`을 찾아 지우는 방식은 `....//` 같은 변형이나 인코딩에 쉽게 뚫립니다. 정답은 `Path::components()`로 경로를 **구성 요소 단위로 해석**하고, 일반 이름(`Normal`)과 `.`(`CurDir`)만 허용하며 나머지는 모두 거부합니다. 8장의 철저한 `match`가 보안에도 도움이 됩니다. `Component`의 모든 변형을 나열했으므로, 어떤 경우를 허용하고 어떤 경우를 거부하는지가 코드에 명시적으로 드러납니다.

실무에서는 여기에 더해 심볼릭 링크가 루트 밖을 가리키는 경우(정규화한 경로가 여전히 루트 아래인지 `canonicalize`로 확인)도 막아야 합니다.

</details>

### 연습 문제 3: 큐가 제한된 풀

`ThreadPool`의 채널은 무제한이므로, 요청이 처리 속도보다 빨리 들어오면 큐가 끝없이 길어지고 응답 시간도 끝없이 늘어납니다. 18장의 `sync_channel`로 큐 길이를 제한한 `BoundedPool`을 만드십시오. `try_execute`는 큐가 가득 차 있으면 기다리지 않고 작업을 `Err`로 돌려줍니다. 서버는 이때 503 Service Unavailable로 응답할 수 있습니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn try_execute<F>(&self, f: F) -> Result<(), Box<dyn FnOnce() + Send>>
where
    F: FnOnce() + Send + 'static,
{
    match self.sender.as_ref().expect("pool is running").try_send(Box::new(f)) {
        Ok(()) => Ok(()),
        Err(TrySendError::Full(job)) | Err(TrySendError::Disconnected(job)) => Err(job),
    }
}
```

`sync_channel(queue)`의 `try_send`는 버퍼가 가득 차면 즉시 `TrySendError::Full(값)`을 돌려주며, 보내려던 값의 소유권을 **돌려줍니다.** 그래서 호출한 쪽은 작업을 잃지 않고, 거부된 연결로 503 응답을 보낼 수 있습니다. 9장에서 말한 "실패해도 값을 잃지 않는" 설계이며, 8장 예제의 `pay`가 실패하면 주문을 돌려준 것과 같은 패턴입니다.

이것이 18장에서 말한 **역압력**입니다. 처리할 수 없는 요청을 큐에 쌓아 두면 모든 요청의 응답이 느려지지만, 일찍 거절하면 받아들인 요청은 제시간에 처리되고, 거절당한 클라이언트는 다시 시도하거나 다른 서버로 갈 수 있습니다. 부하가 높을 때 일부를 빨리 실패시키는 것이 전체를 천천히 실패시키는 것보다 낫습니다.

정답 파일의 테스트는 작업 스레드 1개, 큐 1칸인 풀에 50ms짜리 작업 10개를 빠르게 넣어, 대부분이 거부되고 실행된 수와 거부된 수의 합이 10인지 확인합니다.

</details>

### 연습 문제 4 (도전): 미들웨어

처리기를 받아 처리기를 돌려주는 **미들웨어** 두 개를 만드십시오.

- `timed(handler)`: 처리 시간을 마이크로초 단위로 `X-Elapsed-Micros` 헤더에 붙인다.
- `with_header(name, value, handler)`: 고정된 헤더를 붙인다.

두 미들웨어를 겹쳐 `with_header("X-Powered-By", "rust", timed(handler))`처럼 쓸 수 있어야 하고, 결과를 그대로 `Router::get`에 넘길 수 있어야 합니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn timed<F>(inner: F) -> impl Fn(&Request, &Params) -> Response + Send + Sync + 'static
where
    F: Fn(&Request, &Params) -> Response + Send + Sync + 'static,
{
    move |req, params| {
        let start = Instant::now();
        let resp = inner(req, params);
        resp.header("X-Elapsed-Micros", &start.elapsed().as_micros().to_string())
    }
}
```

15장 예제 15-4의 `compose`처럼 **함수를 받아 함수를 돌려주는** 고차 함수입니다. 받은 처리기를 `move`로 캡처한 새 클로저를 `impl Fn`으로 돌려줍니다. 입력과 출력의 바운드가 같으므로(`Fn(&Request, &Params) -> Response + Send + Sync + 'static`), 미들웨어의 결과를 다른 미들웨어에 다시 넣을 수 있고 라우터에도 그대로 등록할 수 있습니다. 모든 것이 정적 디스패치이므로 미들웨어를 여러 겹 쌓아도 간접 호출 비용이 없습니다.

이 구조가 `axum`과 `tower` 같은 프레임워크의 미들웨어(레이어) 개념의 핵심입니다. 그 프레임워크들은 이것을 트레이트(`Service`, `Layer`)로 일반화해 비동기 처리기와 오류 처리까지 다룹니다. 12장의 "클로저인가, 트레이트인가"에서 말했듯이, 단순한 경우에는 클로저가, 이름과 여러 메서드가 필요한 경우에는 트레이트가 적합합니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 21장 "Final Project: Building a Multithreaded Web Server"
- RFC 9112 "HTTP/1.1": HTTP 메시지 형식의 공식 명세. 이 장의 해석기가 얼마나 많은 것을 생략했는지 확인할 수 있습니다.
- OWASP의 "Path Traversal"과 "Slowloris" 문서: 연습 문제 2와 21.7절 실수 5에서 다룬 공격의 설명
- `hyper`와 `axum`의 문서: 이 장에서 만든 구성 요소들이 실무 프레임워크에서 어떤 모습인지 비교해 보십시오.

3부를 마쳤습니다. 이제 여러분은 클로저와 이터레이터로 표현력 있는 코드를 쓰고, 스마트 포인터로 복잡한 소유 구조를 표현하고, 스레드로 동시성을 다루고, 프로젝트를 모듈과 크레이트로 조직하고, 테스트와 문서로 품질을 지킬 수 있습니다. 4부에서는 고급 트레이트와 타입 시스템, 비동기 프로그래밍, 매크로, 성능 최적화를 다룹니다. 이 장의 마지막에서 본 스레드 기반 서버의 한계가 4부의 출발점입니다.
