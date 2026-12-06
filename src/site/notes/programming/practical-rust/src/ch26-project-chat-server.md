---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch26-project-chat-server/","dg-note-properties":{}}
---


# 26장 프로젝트: 비동기 채팅 서버

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 줄 단위 텍스트 프로토콜을 설계하고, 해석 코드를 입출력과 분리해 테스트할 수 있다.
> - 공유 상태를 액터 하나가 소유하게 하여 잠금 없는 비동기 서버를 설계할 수 있다.
> - 연결마다 읽기 태스크와 쓰기 태스크를 두고, 둘의 수명을 올바르게 엮을 수 있다.
> - 한 클라이언트의 느림이 전체를 멈추지 않도록 큐 크기와 버리기 정책으로 역압력을 설계할 수 있다.
> - 줄 길이, 유휴 시간, 전송 속도에 상한을 두어 적대적인 클라이언트로부터 서버를 지킬 수 있다.
> - 종료 신호를 받아 모든 클라이언트에게 알리고 연결을 정리하는 우아한 종료를 구현할 수 있다.
> - 동시성 버그를 통합 테스트로 찾아내고 원인을 설계 수준에서 고칠 수 있다.

4부의 마지막 장입니다. 23장의 Tokio, 18장과 23장의 액터 패턴, 25장의 측정 습관을 모아 **비동기 채팅 서버**를 만듭니다. 21장의 웹 서버는 요청 하나에 응답 하나로 끝났지만, 채팅 서버는 **오래 유지되는 연결** 위에서 **여러 클라이언트에게 동시에** 메시지를 보내야 합니다. 이 차이가 새로운 문제들을 만듭니다. 메시지를 받지 않는 클라이언트가 있으면 어떻게 할 것인가? 서버를 끌 때 연결된 수백 명에게 어떻게 알릴 것인가?

이 장은 완성된 코드를 보여 주는 데 그치지 않고, 만드는 과정에서 **실제로 만난 버그 두 개**를 함께 다룹니다. 둘 다 컴파일은 잘 되었고, 단위 테스트도 통과했으며, 실제 TCP 연결을 쓰는 통합 테스트에서야 드러났습니다. 동시성 프로그램의 버그가 어디에 숨는지 보여 주는 좋은 사례입니다.

예제 코드는 `code/ch26-chat-server`에 있습니다.

## 26.1 요구 사항과 프로토콜 설계

### 요구 사항

1. 클라이언트는 TCP로 접속해 한 줄씩 텍스트를 주고받는다. `nc`나 `telnet`으로도 쓸 수 있어야 한다.
2. 접속하면 `guest1` 같은 임시 이름을 받고, `/nick`으로 바꿀 수 있다. 이름은 겹칠 수 없다.
3. 보낸 메시지는 같은 방의 모든 사람에게 전달된다. `/me`, `/who`, `/quit`, 그리고 연습 문제로 `/msg`(귓속말), `/join`과 `/rooms`(방)를 지원한다.
4. 메시지를 받지 않거나 느리게 받는 클라이언트가 **다른 사람의 대화를 늦추면 안 된다.**
5. 너무 긴 줄, 오랫동안 아무것도 보내지 않는 연결, 너무 빨리 보내는 클라이언트는 제한한다.
6. Ctrl-C로 종료하면 모든 클라이언트에게 알린 뒤 연결을 닫고, 통계를 출력한다.
7. 모든 동작을 실제 TCP 연결로 자동 테스트한다.

### 완성된 모습

실제 서버에 두 클라이언트가 접속해 나눈 대화입니다. 출력은 각 클라이언트가 받은 줄입니다.

```text
--- bob (먼저 접속)
-- welcome, guest1! 1 in lobby
-- guest2 joined
-- guest1 is now bob
-- guest2 is now ann
<ann> hello everyone
* bob waves
-- rooms: lobby (2)
-- ann moved to rust
-- to ann: see you

--- ann
-- welcome, guest2! 2 in lobby
-- guest1 is now bob
-- guest2 is now ann
<ann> hello everyone
-- online in lobby: ann, bob
* bob waves
-- you are in rust (1 here)
[bob -> you] see you
-- bye

--- 서버 (Ctrl-C)
chat server on 127.0.0.1:7072 (Ctrl-C to stop)

shutting down...
delivered 18 lines, dropped 0, kicked 0 slow client(s)
```

### 프로토콜

프로토콜은 **줄 단위 텍스트**로 정했습니다. 사람이 `nc`로 직접 접속해 쓸 수 있고, 디버깅할 때 오가는 내용을 그대로 읽을 수 있기 때문입니다. 서버가 보내는 줄은 첫 글자로 종류를 구분합니다(`<이름>` 대화, `*` 행동, `--` 알림, `!!` 오류, `[... -> you]` 귓속말).

**목록 26-1** 프로토콜 (`code/ch26-chat-server/src/protocol.rs`)

````rust,ignore
//! 줄 단위 텍스트 프로토콜. 클라이언트가 보내는 한 줄은 명령 하나다.
//!
//! ```text
//! /nick <name>   이름 바꾸기 (1~16자, 영문/숫자/밑줄)
//! /who           같은 방의 접속자 목록
//! /msg <nick> <text>  귓속말 (연습 문제 1)
//! /join <room>   방 옮기기 (연습 문제 4)
//! /rooms         방 목록 (연습 문제 4)
//! /me <action>   행동 메시지
//! /quit          나가기
//! <text>         모두에게 말하기
//! ```

use std::fmt;

pub const MAX_NICK: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    Say(String),
    Me(String),
    Nick(String),
    Who,
    Quit,
    Msg { to: String, text: String },
    Join(String),
    Rooms,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProtocolError {
    Empty,
    UnknownCommand(String),
    MissingArgument(&'static str),
    BadNick(String),
}

impl fmt::Display for ProtocolError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ProtocolError::Empty => write!(f, "empty message"),
            ProtocolError::UnknownCommand(c) => write!(f, "unknown command /{c} (try /who, /nick, /me, /msg, /join, /rooms, /quit)"),
            ProtocolError::MissingArgument(c) => write!(f, "/{c} needs an argument"),
            ProtocolError::BadNick(n) => write!(f, "invalid nick {n:?}: use 1-{MAX_NICK} letters, digits or _"),
        }
    }
}

impl std::error::Error for ProtocolError {}

pub fn valid_nick(n: &str) -> bool {
    (1..=MAX_NICK).contains(&n.len()) && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// 한 줄(줄바꿈 제외)을 명령으로 해석한다.
pub fn parse(line: &str) -> Result<Command, ProtocolError> {
    let line = line.trim_end_matches(['\r', '\n']);
    if line.trim().is_empty() {
        return Err(ProtocolError::Empty);
    }
    let Some(rest) = line.strip_prefix('/') else {
        return Ok(Command::Say(line.to_string()));
    };
    let (cmd, arg) = rest.split_once(' ').unwrap_or((rest, ""));
    let arg = arg.trim();
    match cmd {
        "who" => Ok(Command::Who),
        "quit" => Ok(Command::Quit),
        "me" if arg.is_empty() => Err(ProtocolError::MissingArgument("me")),
        "me" => Ok(Command::Me(arg.to_string())),
        "nick" if arg.is_empty() => Err(ProtocolError::MissingArgument("nick")),
        "nick" if !valid_nick(arg) => Err(ProtocolError::BadNick(arg.to_string())),
        "nick" => Ok(Command::Nick(arg.to_string())),
        "msg" => {
            let (to, text) = arg.split_once(' ').ok_or(ProtocolError::MissingArgument("msg"))?;
            let text = text.trim();
            if !valid_nick(to) {
                return Err(ProtocolError::BadNick(to.to_string()));
            }
            if text.is_empty() {
                return Err(ProtocolError::MissingArgument("msg"));
            }
            Ok(Command::Msg { to: to.to_string(), text: text.to_string() })
        }
        "join" if arg.is_empty() => Err(ProtocolError::MissingArgument("join")),
        "join" if !valid_nick(arg) => Err(ProtocolError::BadNick(arg.to_string())),
        "join" => Ok(Command::Join(arg.to_string())),
        "rooms" => Ok(Command::Rooms),
        other => Err(ProtocolError::UnknownCommand(other.to_string())),
    }
}

/// 서버가 클라이언트에게 보내는 한 줄. 첫 글자로 종류를 구분한다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Chat { from: String, text: String },
    Action { from: String, text: String },
    Notice(String),
    Error(String),
    Private { from: String, text: String },
}

impl fmt::Display for Event {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Event::Chat { from, text } => write!(f, "<{from}> {text}"),
            Event::Action { from, text } => write!(f, "* {from} {text}"),
            Event::Notice(t) => write!(f, "-- {t}"),
            Event::Error(t) => write!(f, "!! {t}"),
            Event::Private { from, text } => write!(f, "[{from} -> you] {text}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_commands() {
        assert_eq!(parse("hello there\r\n"), Ok(Command::Say("hello there".into())));
        assert_eq!(parse("/who"), Ok(Command::Who));
        assert_eq!(parse("/quit"), Ok(Command::Quit));
        assert_eq!(parse("/me waves  "), Ok(Command::Me("waves".into())));
        assert_eq!(parse("/nick ferris_2"), Ok(Command::Nick("ferris_2".into())));
        // A line that starts with a space is ordinary text, even if it contains a slash.
        assert_eq!(parse(" /who"), Ok(Command::Say(" /who".into())));
        assert_eq!(parse("/msg bob hi there"), Ok(Command::Msg { to: "bob".into(), text: "hi there".into() }));
        assert_eq!(parse("/join rust"), Ok(Command::Join("rust".into())));
        assert_eq!(parse("/rooms"), Ok(Command::Rooms));
    }

    #[test]
    fn rejects_bad_input() {
        assert_eq!(parse("   "), Err(ProtocolError::Empty));
        assert_eq!(parse("/nick"), Err(ProtocolError::MissingArgument("nick")));
        assert_eq!(parse("/nick bad name!"), Err(ProtocolError::BadNick("bad name!".into())));
        assert_eq!(parse(&format!("/nick {}", "x".repeat(17))), Err(ProtocolError::BadNick("x".repeat(17))));
        assert_eq!(parse("/nick 한글"), Err(ProtocolError::BadNick("한글".into())));
        assert_eq!(parse("/dance"), Err(ProtocolError::UnknownCommand("dance".into())));
        assert_eq!(parse("/msg bob"), Err(ProtocolError::MissingArgument("msg")));
        assert_eq!(parse("/msg bob   "), Err(ProtocolError::MissingArgument("msg")));
        assert_eq!(parse("/join"), Err(ProtocolError::MissingArgument("join")));
    }

    #[test]
    fn formats_events() {
        assert_eq!(Event::Chat { from: "ann".into(), text: "hi".into() }.to_string(), "<ann> hi");
        assert_eq!(Event::Action { from: "ann".into(), text: "waves".into() }.to_string(), "* ann waves");
        assert_eq!(Event::Notice("bob joined".into()).to_string(), "-- bob joined");
        assert_eq!(Event::Error("nope".into()).to_string(), "!! nope");
    }
}
````

14장의 `command.rs`와 같은 구조입니다. `parse`는 문자열을 `Command` 열거형으로 바꾸기만 하고, 입출력도 상태도 없습니다. 그래서 네트워크 없이 단위 테스트할 수 있고, 잘못된 입력(빈 줄, 모르는 명령, 잘못된 이름)은 `ProtocolError`로 구분됩니다. 서버가 보내는 줄은 `Event`의 `Display`가 정합니다(12장). 형식이 한 곳에 있으므로 서버 코드 어디에서도 문자열을 직접 조립하지 않습니다.

이름 검사 `valid_nick`이 ASCII 영문, 숫자, 밑줄만 허용하는 것은 의도적인 단순화입니다. 유니코드 이름을 허용하면 눈으로 구분할 수 없는 서로 다른 이름(예: 라틴 문자 `a`와 키릴 문자 `а`)으로 다른 사람을 사칭하는 문제를 다뤄야 합니다.

## 26.2 구조: 허브 액터와 연결 태스크

### 왜 액터인가

채팅 서버의 상태는 접속자 목록, 각자의 이름과 방, 그리고 방마다의 최근 대화입니다. 모든 연결이 이 상태를 읽고 바꿉니다. 18장의 방식대로 `Arc<Mutex<State>>`로 공유할 수도 있지만, 23장에서 권한 대로 **액터**로 만들었습니다.

```text
                    ┌──────────────────────── 허브 액터 (태스크 하나) ──┐
 연결 1 ─ 읽기 태스크 ─HubMsg─▶│ clients: HashMap<ClientId, Client>          │
 연결 2 ─ 읽기 태스크 ─HubMsg─▶│ history: HashMap<room, VecDeque<Line>>      │
 연결 3 ─ 읽기 태스크 ─HubMsg─▶│ 명령을 하나씩 처리, 잠금 없음                 │
                    └───┬───────────────┬───────────────┬────────────┘
                        │ try_send      │ try_send      │ try_send
                        ▼ (큐 256)      ▼               ▼
                   쓰기 태스크 1     쓰기 태스크 2     쓰기 태스크 3
                        │               │               │
                     소켓 1          소켓 2          소켓 3
```

**허브 액터**가 모든 상태를 소유하고, 연결의 읽기 태스크들은 `mpsc` 채널로 `HubMsg`를 보냅니다. 허브는 메시지를 하나씩 순서대로 처리하므로 잠금이 필요 없고, "이름이 이미 쓰이고 있는지 확인한 뒤 바꾼다" 같은 확인-변경 연산이 18장에서 말한 경쟁 조건 없이 원자적으로 이루어집니다.

### 허브

**목록 26-2** 허브 액터 (`code/ch26-chat-server/src/hub.rs`)

```rust,ignore
//! 허브 액터: 접속자, 이름, 방, 최근 대화를 한 태스크가 소유한다. 잠금이 없다.

use crate::protocol::{Command, Event};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::sync::Arc;
use tokio::sync::{mpsc, oneshot};

pub type ClientId = u64;

/// 한 줄을 여러 클라이언트에게 보낼 때 복사하지 않도록 Arc<str>로 공유한다(25장).
pub type Line = Arc<str>;

pub const LOBBY: &str = "lobby";

/// 허브에 보내는 메시지.
#[derive(Debug)]
pub enum HubMsg {
    Join { id: ClientId, outbox: mpsc::Sender<Line>, reply: oneshot::Sender<String> },
    Command { id: ClientId, cmd: Command },
    Leave { id: ClientId },
    Private { id: ClientId, event: Event },
    Shutdown { done: oneshot::Sender<()> },
}

struct Client {
    nick: String,
    room: String,
    outbox: mpsc::Sender<Line>,
    dropped: u32,
}

/// 허브의 정책 설정.
#[derive(Debug, Clone, Copy)]
pub struct HubConfig {
    /// 큐가 가득 차 버린 메시지가 이 수를 넘으면 그 클라이언트를 끊는다.
    pub max_dropped: u32,
    /// 방마다 기억해 두었다가 새로 들어온 사람에게 보여 줄 최근 대화 줄 수(연습 문제 3).
    pub history: usize,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct HubStats {
    pub delivered: u64,
    pub dropped: u64,
    pub kicked: u64,
}

pub struct Hub {
    clients: HashMap<ClientId, Client>,
    history: HashMap<String, VecDeque<Line>>,
    config: HubConfig,
    next_guest: u64,
    pub stats: HubStats,
}

impl Hub {
    pub fn new(config: HubConfig) -> Hub {
        Hub { clients: HashMap::new(), history: HashMap::new(), config, next_guest: 1, stats: HubStats::default() }
    }

    /// 액터 루프. 모든 핸들(Sender)이 사라지거나 Shutdown을 받으면 끝난다.
    pub async fn run(mut self, mut inbox: mpsc::Receiver<HubMsg>) -> HubStats {
        while let Some(msg) = inbox.recv().await {
            if let HubMsg::Shutdown { done } = msg {
                self.broadcast_all(Event::Notice(String::from("server is shutting down")));
                self.clients.clear(); // dropping every outbox ends every writer task
                let _ = done.send(());
                break;
            }
            self.handle(msg);
        }
        self.stats
    }

    /// 메시지 하나를 처리한다. 동기 함수이므로 런타임 없이 테스트할 수 있다.
    pub fn handle(&mut self, msg: HubMsg) {
        match msg {
            HubMsg::Join { id, outbox, reply } => {
                let nick = self.fresh_guest_name();
                self.clients.insert(id, Client { nick: nick.clone(), room: LOBBY.into(), outbox, dropped: 0 });
                let _ = reply.send(nick.clone());
                let here = self.members(LOBBY).len();
                self.send_to(id, Event::Notice(format!("welcome, {nick}! {here} in {LOBBY}")));
                self.replay_history(id, LOBBY);
                self.broadcast_room(LOBBY, Event::Notice(format!("{nick} joined")), Some(id));
            }
            HubMsg::Leave { id } => {
                if let Some(c) = self.clients.remove(&id) {
                    self.broadcast_room(&c.room, Event::Notice(format!("{} left", c.nick)), None);
                }
            }
            HubMsg::Private { id, event } => self.send_to(id, event),
            HubMsg::Command { id, cmd } => self.command(id, cmd),
            HubMsg::Shutdown { .. } => unreachable!("handled in run"),
        }
    }

    fn command(&mut self, id: ClientId, cmd: Command) {
        let Some((nick, room)) = self.clients.get(&id).map(|c| (c.nick.clone(), c.room.clone())) else { return };
        match cmd {
            Command::Say(text) => {
                let line = self.broadcast_room(&room, Event::Chat { from: nick, text }, None);
                self.remember(&room, line);
            }
            Command::Me(text) => {
                let line = self.broadcast_room(&room, Event::Action { from: nick, text }, None);
                self.remember(&room, line);
            }
            Command::Who => {
                let names: BTreeSet<String> = self.members(&room).into_iter().map(|i| self.clients[&i].nick.clone()).collect();
                let list = names.into_iter().collect::<Vec<_>>().join(", ");
                self.send_to(id, Event::Notice(format!("online in {room}: {list}")));
            }
            Command::Nick(new) => {
                if new == nick {
                    return;
                }
                if self.find(&new).is_some() {
                    self.send_to(id, Event::Error(format!("nick {new} is taken")));
                    return;
                }
                if let Some(c) = self.clients.get_mut(&id) {
                    c.nick = new.clone();
                }
                self.broadcast_all(Event::Notice(format!("{nick} is now {new}")));
            }
            Command::Quit => {
                self.send_to(id, Event::Notice(String::from("bye")));
                // Removing the client drops its outbox; its writer flushes "bye" and closes.
                self.clients.remove(&id);
                self.broadcast_room(&room, Event::Notice(format!("{nick} left")), None);
            }
            // Exercise 1: private messages.
            Command::Msg { to, text } => match self.find(&to) {
                Some(target) if target == id => self.send_to(id, Event::Error(String::from("you cannot /msg yourself"))),
                Some(target) => {
                    self.send_to(target, Event::Private { from: nick, text: text.clone() });
                    self.send_to(id, Event::Notice(format!("to {to}: {text}")));
                }
                None => self.send_to(id, Event::Error(format!("no user named {to}"))),
            },
            // Exercise 4: rooms.
            Command::Join(new_room) => {
                if new_room == room {
                    return;
                }
                self.broadcast_room(&room, Event::Notice(format!("{nick} moved to {new_room}")), Some(id));
                if let Some(c) = self.clients.get_mut(&id) {
                    c.room = new_room.clone();
                }
                let here = self.members(&new_room).len();
                self.send_to(id, Event::Notice(format!("you are in {new_room} ({here} here)")));
                self.replay_history(id, &new_room);
                self.broadcast_room(&new_room, Event::Notice(format!("{nick} joined")), Some(id));
            }
            Command::Rooms => {
                let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
                for c in self.clients.values() {
                    *counts.entry(c.room.as_str()).or_insert(0) += 1;
                }
                let list: Vec<String> = counts.iter().map(|(r, n)| format!("{r} ({n})")).collect();
                self.send_to(id, Event::Notice(format!("rooms: {}", list.join(", "))));
            }
        }
    }

    fn find(&self, nick: &str) -> Option<ClientId> {
        self.clients.iter().find(|(_, c)| c.nick == nick).map(|(&i, _)| i)
    }

    fn members(&self, room: &str) -> Vec<ClientId> {
        self.clients.iter().filter(|(_, c)| c.room == room).map(|(&i, _)| i).collect()
    }

    fn fresh_guest_name(&mut self) -> String {
        loop {
            let n = format!("guest{}", self.next_guest);
            self.next_guest += 1;
            if self.find(&n).is_none() {
                return n;
            }
        }
    }

    // Exercise 3: per-room history in a ring buffer.
    fn remember(&mut self, room: &str, line: Line) {
        if self.config.history == 0 {
            return;
        }
        let h = self.history.entry(room.to_string()).or_default();
        if h.len() == self.config.history {
            h.pop_front();
        }
        h.push_back(line);
    }

    fn replay_history(&mut self, id: ClientId, room: &str) {
        let lines: Vec<Line> = self.history.get(room).map(|h| h.iter().cloned().collect()).unwrap_or_default();
        if lines.is_empty() {
            return;
        }
        self.send_to(id, Event::Notice(format!("last {} message(s):", lines.len())));
        for l in lines {
            self.deliver(id, &l);
        }
    }

    pub fn send_to(&mut self, id: ClientId, event: Event) {
        let line: Line = event.to_string().into();
        self.deliver(id, &line);
    }

    fn broadcast_all(&mut self, event: Event) {
        let line: Line = event.to_string().into();
        let ids: Vec<ClientId> = self.clients.keys().copied().collect();
        for id in ids {
            self.deliver(id, &line);
        }
    }

    /// 방의 모두에게 보낸다. `except`는 제외. 보낸 줄을 돌려준다(기록용).
    pub fn broadcast_room(&mut self, room: &str, event: Event, except: Option<ClientId>) -> Line {
        let line: Line = event.to_string().into(); // formatted once, shared by everyone
        for id in self.members(room) {
            if Some(id) != except {
                self.deliver(id, &line);
            }
        }
        line
    }

    /// try_send: never wait for one slow client while everyone else waits for the hub.
    fn deliver(&mut self, id: ClientId, line: &Line) {
        let Some(c) = self.clients.get_mut(&id) else { return };
        match c.outbox.try_send(Arc::clone(line)) {
            Ok(()) => self.stats.delivered += 1,
            Err(mpsc::error::TrySendError::Full(_)) => {
                c.dropped += 1;
                self.stats.dropped += 1;
                if c.dropped > self.config.max_dropped {
                    let (nick, room) = (c.nick.clone(), c.room.clone());
                    self.clients.remove(&id); // too slow: disconnect
                    self.stats.kicked += 1;
                    self.broadcast_room(&room, Event::Notice(format!("{nick} was disconnected (too slow)")), None);
                }
            }
            Err(mpsc::error::TrySendError::Closed(_)) => {
                self.clients.remove(&id); // connection already gone
            }
        }
    }

    pub fn online(&self) -> usize {
        self.clients.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::parse;

    fn hub(history: usize) -> Hub {
        Hub::new(HubConfig { max_dropped: 10, history })
    }

    fn join(hub: &mut Hub, id: ClientId, cap: usize) -> (mpsc::Receiver<Line>, String) {
        let (tx, rx) = mpsc::channel(cap);
        let (reply, mut nick_rx) = oneshot::channel();
        hub.handle(HubMsg::Join { id, outbox: tx, reply });
        (rx, nick_rx.try_recv().unwrap())
    }

    fn drain(rx: &mut mpsc::Receiver<Line>) -> Vec<String> {
        let mut v = Vec::new();
        while let Ok(l) = rx.try_recv() {
            v.push(l.to_string());
        }
        v
    }

    fn cmd(hub: &mut Hub, id: ClientId, line: &str) {
        hub.handle(HubMsg::Command { id, cmd: parse(line).unwrap() });
    }

    #[test]
    fn join_say_nick_who_quit() {
        let mut hub = hub(0);
        let (mut a, an) = join(&mut hub, 1, 16);
        let (mut b, bn) = join(&mut hub, 2, 16);
        assert_eq!((an.as_str(), bn.as_str()), ("guest1", "guest2"));
        assert_eq!(drain(&mut a), ["-- welcome, guest1! 1 in lobby", "-- guest2 joined"]);
        assert_eq!(drain(&mut b), ["-- welcome, guest2! 2 in lobby"]);

        cmd(&mut hub, 1, "/nick ann");
        cmd(&mut hub, 2, "/nick ann");
        cmd(&mut hub, 2, "hello");
        assert_eq!(drain(&mut b), ["-- guest1 is now ann", "!! nick ann is taken", "<guest2> hello"]);

        cmd(&mut hub, 2, "/who");
        assert_eq!(drain(&mut b), ["-- online in lobby: ann, guest2"]);

        cmd(&mut hub, 1, "/quit");
        assert_eq!(drain(&mut a).last().map(String::as_str), Some("-- bye"));
        assert_eq!(drain(&mut b), ["-- ann left"]);
        assert_eq!(hub.online(), 1);
    }

    #[test]
    fn slow_client_is_dropped_and_others_keep_receiving() {
        let mut hub = Hub::new(HubConfig { max_dropped: 3, history: 0 });
        let (mut fast, _) = join(&mut hub, 1, 64);
        let (_slow, _) = join(&mut hub, 2, 2); // never drained, queue of 2
        drain(&mut fast);
        for i in 0..10 {
            cmd(&mut hub, 1, &format!("msg {i}"));
        }
        let got = drain(&mut fast);
        assert_eq!(got.iter().filter(|l| l.starts_with("<guest1> msg")).count(), 10);
        assert!(got.contains(&String::from("-- guest2 was disconnected (too slow)")));
        assert_eq!(hub.online(), 1);
        assert_eq!(hub.stats.kicked, 1);
    }

    #[test]
    fn exercise1_private_messages() {
        let mut hub = hub(0);
        let (mut a, _) = join(&mut hub, 1, 16);
        let (mut b, _) = join(&mut hub, 2, 16);
        let (mut c, _) = join(&mut hub, 3, 16);
        cmd(&mut hub, 2, "/nick bob");
        drain(&mut a);
        drain(&mut b);
        drain(&mut c);
        cmd(&mut hub, 1, "/msg bob psst");
        cmd(&mut hub, 1, "/msg nobody hi");
        cmd(&mut hub, 1, "/msg guest1 me");
        assert_eq!(drain(&mut b), ["[guest1 -> you] psst"]);
        assert_eq!(drain(&mut a), ["-- to bob: psst", "!! no user named nobody", "!! you cannot /msg yourself"]);
        assert!(drain(&mut c).is_empty()); // nobody else sees it
    }

    #[test]
    fn exercise3_history_is_replayed_to_newcomers() {
        let mut hub = hub(2);
        let (_a, _) = join(&mut hub, 1, 16);
        for t in ["one", "two", "three"] {
            cmd(&mut hub, 1, t);
        }
        let (mut b, _) = join(&mut hub, 2, 16);
        assert_eq!(
            drain(&mut b),
            ["-- welcome, guest2! 2 in lobby", "-- last 2 message(s):", "<guest1> two", "<guest1> three"]
        );
    }

    #[test]
    fn exercise4_rooms_isolate_conversations() {
        let mut hub = hub(0);
        let (mut a, _) = join(&mut hub, 1, 32);
        let (mut b, _) = join(&mut hub, 2, 32);
        let (mut c, _) = join(&mut hub, 3, 32);
        drain(&mut c);
        cmd(&mut hub, 1, "/join rust");
        cmd(&mut hub, 2, "/join rust");
        drain(&mut a);
        drain(&mut b);
        assert_eq!(drain(&mut c), ["-- guest1 moved to rust", "-- guest2 moved to rust"]);

        cmd(&mut hub, 1, "in rust");
        cmd(&mut hub, 3, "in lobby");
        assert_eq!(drain(&mut b), ["<guest1> in rust"]);
        assert_eq!(drain(&mut c), ["<guest3> in lobby"]);

        cmd(&mut hub, 3, "/rooms");
        assert_eq!(drain(&mut c), ["-- rooms: lobby (1), rust (2)"]);
        cmd(&mut hub, 1, "/who");
        assert_eq!(drain(&mut a), ["<guest1> in rust", "-- online in rust: guest1, guest2"]);
    }
}
```

설계의 요점을 짚어 봅시다.

**`handle`은 동기 함수입니다.** 비동기인 것은 `run`의 수신 루프뿐이고, 메시지를 처리하는 로직은 `.await`가 없는 평범한 함수입니다. 그래서 단위 테스트는 런타임 없이 `hub.handle(...)`을 직접 부르고, 클라이언트의 우편함(`mpsc::Receiver`)을 `try_recv`로 비워 보며 결과를 확인합니다. 23장 설계 관점의 "순수한 로직은 동기로 두고 비동기에서 호출하라"를 적용한 것입니다. 허브의 테스트 다섯 개는 네트워크 없이 수 밀리초 안에 끝납니다.

**`Line = Arc<str>`로 한 번만 만듭니다.** 방에 100명이 있으면 메시지 하나를 100번 보내야 합니다. `String`을 100번 복제하는 대신, `broadcast_room`은 `Event`를 한 번만 문자열로 만들어 `Arc<str>`에 담고 각 우편함에는 `Arc::clone`(참조 카운트 증가)만 보냅니다. 25장의 할당 줄이기를 17장의 `Rc`/`Arc`로 실천한 것입니다.

**허브는 절대 기다리지 않습니다.** 이것이 이 설계의 핵심이며 26.4절에서 자세히 봅니다.

**참가자 수명은 우편함의 수명입니다.** 클라이언트를 `clients` 맵에서 제거하면 그 클라이언트의 `Sender<Line>`이 해제되고, 쓰기 태스크의 `recv()`가 큐에 남은 줄들을 모두 내준 뒤 `None`을 돌려줘 끝납니다(18장의 채널 종료 규칙). `/quit`에 대한 `-- bye`가 그 뒤에 확실히 전달되는 이유입니다. 허브가 클라이언트를 끊는 모든 경우, 즉 `/quit`, 너무 느림, 서버 종료가 이 하나의 메커니즘으로 처리됩니다.

### 서버와 연결

**목록 26-3** 연결 수락, 연결별 태스크, 종료 (`code/ch26-chat-server/src/server.rs`)

```rust,ignore
//! 연결을 받아 연결마다 두 태스크(읽기, 쓰기)를 띄우고, 종료 신호에 맞춰 정리한다.

use crate::hub::{ClientId, Hub, HubConfig, HubMsg, HubStats, Line};
use crate::protocol::{self, Command, Event};
use std::io;
use std::net::SocketAddr;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinSet;
use tokio::time::timeout;

#[derive(Debug, Clone, Copy)]
pub struct ServerConfig {
    /// 한 줄의 최대 바이트 수. 넘으면 오류를 보내고 연결을 끊는다.
    pub max_line: usize,
    /// 이 시간 동안 아무것도 보내지 않으면 끊는다.
    pub idle_timeout: Duration,
    /// 클라이언트마다 보낼 메시지를 쌓아 둘 수 있는 개수.
    pub client_queue: usize,
    /// 큐가 가득 차서 버린 메시지가 이 수를 넘으면 끊는다.
    pub max_dropped: u32,
    /// 종료할 때 연결 태스크들이 끝나기를 기다리는 최대 시간.
    pub shutdown_grace: Duration,
    /// 방마다 새로 들어온 사람에게 보여 줄 최근 대화 수.
    pub history: usize,
    /// 클라이언트 하나가 1초에 보낼 수 있는 줄 수. None이면 제한 없음(연습 문제 2).
    pub max_lines_per_sec: Option<u32>,
}

impl Default for ServerConfig {
    fn default() -> Self {
        ServerConfig {
            max_line: 1024,
            idle_timeout: Duration::from_secs(300),
            client_queue: 256,
            max_dropped: 32,
            shutdown_grace: Duration::from_secs(5),
            history: 20,
            max_lines_per_sec: Some(20),
        }
    }
}

/// 실행 중인 서버. `shutdown`으로 멈추고 통계를 받는다.
pub struct ServerHandle {
    addr: SocketAddr,
    stop: watch::Sender<bool>,
    task: tokio::task::JoinHandle<HubStats>,
}

impl ServerHandle {
    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub async fn shutdown(self) -> HubStats {
        let _ = self.stop.send(true);
        self.task.await.expect("server task panicked")
    }
}

/// 바인드하고 서버를 백그라운드 태스크로 시작한다.
pub async fn start(addr: &str, config: ServerConfig) -> io::Result<ServerHandle> {
    let listener = TcpListener::bind(addr).await?;
    let addr = listener.local_addr()?;
    let (stop, stop_rx) = watch::channel(false);
    let task = tokio::spawn(run(listener, config, stop_rx));
    Ok(ServerHandle { addr, stop, task })
}

async fn run(listener: TcpListener, config: ServerConfig, mut stop: watch::Receiver<bool>) -> HubStats {
    let (hub_tx, hub_rx) = mpsc::channel::<HubMsg>(1024);
    let hub = tokio::spawn(Hub::new(HubConfig { max_dropped: config.max_dropped, history: config.history }).run(hub_rx));
    let mut connections = JoinSet::new();
    let mut next_id: ClientId = 1;

    loop {
        tokio::select! {
            accepted = listener.accept() => {
                let Ok((stream, _)) = accepted else { continue };
                let id = next_id;
                next_id += 1;
                connections.spawn(connection(id, stream, hub_tx.clone(), config));
            }
            // Reap finished connection tasks so the set does not grow forever.
            Some(_) = connections.join_next(), if !connections.is_empty() => {}
            _ = stop.changed() => break,
        }
    }

    // 1) stop accepting (the listener is dropped here), 2) tell the hub, which notifies
    //    everyone and drops every outbox, 3) wait a bounded time for connections to close.
    drop(listener);
    let (done, done_rx) = oneshot::channel();
    let _ = hub_tx.send(HubMsg::Shutdown { done }).await;
    let _ = done_rx.await;
    drop(hub_tx);
    let _ = timeout(config.shutdown_grace, async { while connections.join_next().await.is_some() {} }).await;
    connections.abort_all();
    hub.await.expect("hub panicked")
}

/// 연결 하나: 쓰기는 별도 태스크가, 읽기는 이 태스크가 맡는다.
///
/// The connection does not watch the shutdown signal itself. It ends when the client
/// leaves, or when its writer ends because the hub dropped this client's outbox
/// (shutdown, /quit, or "too slow"). That way the hub decides, and every message the
/// hub queued before letting go - such as the shutdown notice - is still delivered.
async fn connection(id: ClientId, stream: TcpStream, hub: mpsc::Sender<HubMsg>, config: ServerConfig) {
    let (read_half, mut write_half) = stream.into_split();
    let (outbox, mut inbox) = mpsc::channel::<Line>(config.client_queue);

    // Writer: forwards lines from the hub to the socket until the hub drops `outbox`.
    let mut writer = tokio::spawn(async move {
        while let Some(line) = inbox.recv().await {
            let ok = write_half.write_all(line.as_bytes()).await.is_ok() && write_half.write_all(b"\n").await.is_ok();
            if !ok {
                break;
            }
        }
        let _ = write_half.shutdown().await;
    });

    let (reply, nick) = oneshot::channel();
    if hub.send(HubMsg::Join { id, outbox, reply }).await.is_err() || nick.await.is_err() {
        writer.abort();
        return;
    }

    let mut limiter = config.max_lines_per_sec.map(|n| crate::solutions::TokenBucket::new(n, n));
    let mut reader = BufReader::new(read_half);
    let mut line = String::new();
    loop {
        line.clear();
        // Read at most max_line + 1 bytes, so an endless line cannot exhaust memory.
        let mut limited = (&mut reader).take(config.max_line as u64 + 1);
        let read = limited.read_line(&mut line);
        let result = tokio::select! {
            r = timeout(config.idle_timeout, read) => r,
            // The hub let go of us and the writer has flushed everything: stop reading.
            _ = &mut writer => return,
        };
        let n = match result {
            Ok(Ok(n)) => n,
            Ok(Err(_)) => break, // i/o error or invalid UTF-8
            Err(_) => {
                send_direct(&hub, id, Event::Error(String::from("idle timeout"))).await;
                break;
            }
        };
        if n == 0 {
            break; // client closed the connection
        }
        if !line.ends_with('\n') && n > config.max_line {
            send_direct(&hub, id, Event::Error(format!("line longer than {} bytes", config.max_line))).await;
            break;
        }
        if let Some(l) = limiter.as_mut() {
            if !l.try_take(tokio::time::Instant::now()) {
                send_direct(&hub, id, Event::Error(String::from("slow down: too many messages"))).await;
                continue;
            }
        }
        match protocol::parse(&line) {
            Ok(cmd) => {
                let quit = cmd == Command::Quit;
                if hub.send(HubMsg::Command { id, cmd }).await.is_err() || quit {
                    break;
                }
            }
            Err(protocol::ProtocolError::Empty) => {}
            Err(e) => send_direct(&hub, id, Event::Error(e.to_string())).await,
        }
    }

    let _ = hub.send(HubMsg::Leave { id }).await;
    // The hub drops our outbox when it removes us; the writer then flushes and exits.
    let _ = timeout(Duration::from_secs(1), writer).await;
}

/// 이 클라이언트에게만 메시지를 보낸다. 허브를 거치므로 다른 메시지와 순서가 섞이지 않는다.
async fn send_direct(hub: &mpsc::Sender<HubMsg>, id: ClientId, event: Event) {
    let _ = hub.send(HubMsg::Private { id, event }).await;
}
```

`run`은 `select!`로 세 가지를 기다립니다. 새 연결, 끝난 연결 태스크의 수거(`JoinSet`이 무한히 커지지 않도록), 종료 신호입니다. 새 연결마다 `connection` 태스크를 `JoinSet`에 넣습니다.

`connection`은 23장 예제 23-7처럼 소켓을 읽기 절반과 쓰기 절반으로 나눕니다. **쓰기 절반은 별도의 쓰기 태스크**가 가지고, 허브가 보낸 줄을 소켓에 씁니다. **읽기 절반은 이 태스크가 직접** 읽어 명령으로 해석한 뒤 허브에 보냅니다. 쓰기를 별도 태스크로 분리했기 때문에, 클라이언트가 아무것도 보내지 않는 동안에도 다른 사람의 메시지를 받을 수 있습니다.

입력 쪽의 방어는 21장과 같은 원칙을 비동기 도구로 구현합니다.

- **줄 길이 제한**: `(&mut reader).take(max_line + 1)`로 한 번에 읽을 수 있는 바이트를 제한합니다. 줄바꿈 없이 끝없이 보내는 클라이언트가 메모리를 고갈시킬 수 없습니다. 제한을 넘으면 오류를 보내고 연결을 끊습니다.
- **유휴 시간 제한**: 읽기를 `timeout(idle_timeout, ...)`으로 감쌉니다(23장).
- **전송 속도 제한**: 연습 문제 2의 토큰 버킷으로 클라이언트마다 초당 줄 수를 제한합니다.

### 실행 파일

**목록 26-4** 실행 파일 (`code/ch26-chat-server/src/main.rs`)

```rust,ignore
//! 비동기 채팅 서버.
//!
//! 실행: cargo run -p ch26-chat-server -- [포트]
//! 접속: nc 127.0.0.1 7000   (또는 telnet)

use ch26_chat_server::{ServerConfig, start};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let port: u16 = std::env::args().nth(1).and_then(|p| p.parse().ok()).unwrap_or(7000);
    let server = start(&format!("127.0.0.1:{port}"), ServerConfig::default()).await?;
    println!("chat server on {} (Ctrl-C to stop)", server.addr());

    tokio::signal::ctrl_c().await?;
    println!("\nshutting down...");
    let stats = server.shutdown().await;
    println!("delivered {} lines, dropped {}, kicked {} slow client(s)", stats.delivered, stats.dropped, stats.kicked);
    Ok(())
}
```

21장에서 "실제 서버라면 Ctrl-C 신호를 받아 종료를 호출하도록 연결한다"고 했던 것을, Tokio의 `signal` 기능의 `tokio::signal::ctrl_c()`로 구현했습니다. 신호를 기다리는 것도 그저 또 하나의 `.await`입니다.

## 26.3 역압력: 느린 클라이언트를 어떻게 할 것인가

요구 사항 4가 이 프로젝트에서 가장 어려운 문제입니다.

허브가 클라이언트에게 메시지를 보낼 때 `outbox.send(line).await`를 쓴다고 해 봅시다. 클라이언트의 우편함이 가득 차 있으면 허브는 자리가 날 때까지 **기다립니다.** 그동안 허브는 다른 어떤 메시지도 처리하지 못합니다. 결국 **가장 느린 클라이언트 한 명이 채팅방 전체의 속도를 정하게** 됩니다. 와이파이가 끊긴 노트북 한 대, 혹은 일부러 읽지 않는 악의적인 클라이언트 하나로 서버가 멈춥니다.

그래서 허브는 `try_send`를 씁니다. 기다리지 않고, 큐가 가득 차 있으면 즉시 `Full` 오류를 받습니다. 그다음에 무엇을 할지가 **정책**입니다.

| 정책 | 장점 | 단점 |
|---|---|---|
| 기다린다(`send().await`) | 메시지를 잃지 않음 | 한 명이 전체를 멈춤 |
| 무제한 큐 | 기다리지도 잃지도 않음 | 느린 클라이언트마다 메모리가 끝없이 늘어남 |
| 버린다 | 다른 사람은 영향 없음 | 느린 클라이언트는 일부 메시지를 놓침 |
| 끊는다 | 자원을 확실히 회수 | 일시적으로 느린 클라이언트도 끊길 수 있음 |
| **버리다가 계속되면 끊는다** | 일시적인 느림은 견디고, 계속 느리면 회수 | 임계값을 정해야 함 |

이 서버는 마지막 정책을 씁니다. `deliver`는 큐가 가득 차면 그 메시지를 버리고 클라이언트별 `dropped` 수를 늘리며, 그 수가 `max_dropped`를 넘으면 클라이언트를 제거합니다. 제거하면 우편함이 해제되어 그 연결이 닫힙니다. 허브 테스트 `slow_client_is_dropped_and_others_keep_receiving`은 우편함을 전혀 비우지 않는 클라이언트가 있어도 다른 클라이언트가 메시지 열 개를 모두 받고, 느린 클라이언트는 끊기는 것을 확인합니다.

이것은 18장과 21장에서 말한 **역압력**의 변형입니다. 21장 연습 문제 3의 제한된 풀은 넘치는 요청을 503으로 거절했고, 여기서는 넘치는 메시지를 버리고 결국 연결을 거절합니다. 어떤 정책이든 **상한이 있어야 한다**는 것이 핵심입니다.

### 첫 번째 버그: 폭주 속에서 사라진 작별 인사

처음 구현에서 클라이언트 큐의 크기는 64였습니다. 단위 테스트와 두 클라이언트의 통합 테스트는 모두 통과했습니다. 그런데 클라이언트 50개가 **동시에** 접속해 이름을 바꾸고 나가는 테스트 `many_clients_at_once`가 실패했습니다.

```text
thread 'many_clients_at_once' panicked at tests/chat.rs:34:60:
closed while waiting for "-- bye"
```

`/quit`을 보낸 클라이언트가 `-- bye`를 받지 못한 채 연결이 닫힌 것입니다. 원인은 이렇습니다. 50명이 접속하고 이름을 바꾸면 "joined"와 "is now" 알림이 약 100번 방송되고, 각각이 50명에게 전달됩니다. 허브는 이 일을 매우 빠르게 처리하는 반면, 쓰기 태스크들은 CPU 코어 하나(필자의 테스트 환경)를 나눠 쓰며 소켓에 씁니다. 쓰기 태스크가 따라잡기 전에 일부 큐가 64를 넘었고, `try_send`가 `Full`을 돌려주어 정책대로 `-- bye`가 버려진 것입니다.

**정책은 설계대로 동작했습니다.** 문제는 큐의 크기가 정상적인 폭주를 견디기에 너무 작았다는 것입니다. 해결책은 두 가지였습니다.

- 기본 큐 크기를 256으로 늘렸습니다. 큐 하나가 차지하는 것은 `Arc<str>` 포인터 256개(약 4KB)뿐이므로 비용이 작습니다.
- 테스트의 기대값을 실제 요구 사항에 맞췄습니다. "`/quit` 후에는 연결이 닫힌다"가 요구 사항이지, "반드시 `-- bye`를 받는다"는 아닙니다. 그래서 테스트는 이제 서버가 연결을 닫을 때까지 읽습니다.

이 경험에서 얻을 교훈은 **큐의 크기와 임계값은 측정해서 정해야 한다**는 것입니다. 너무 작으면 정상적인 폭주에도 메시지를 잃고, 너무 크면 느린 클라이언트를 오래 붙잡아 메모리를 낭비합니다. 실무 서버라면 버린 메시지 수(`HubStats::dropped`)를 지표로 내보내 운영 중에 조정합니다.

## 26.4 우아한 종료

종료 순서는 21장의 스레드 풀과 같은 원칙을 따릅니다. **새 일을 막고, 받은 일은 마치고, 그다음에 정리한다.**

1. 종료 신호(`watch` 채널)를 받으면 `run`의 수락 루프가 멈추고, 리스너를 해제해 새 연결을 거부합니다.
2. 허브에 `HubMsg::Shutdown`을 보냅니다. 허브는 모든 클라이언트에게 `-- server is shutting down`을 보내고, `clients`를 비워 모든 우편함을 해제합니다.
3. 우편함이 해제되면 각 쓰기 태스크는 큐에 남은 줄(종료 알림 포함)을 모두 쓴 뒤 소켓을 닫고 끝납니다.
4. 쓰기 태스크가 끝나면 그 연결의 읽기 루프도 끝납니다(아래 참고).
5. `run`은 `shutdown_grace` 동안 연결 태스크들이 끝나기를 기다리고, 그래도 남은 것은 `abort_all`로 중단합니다. 기다림에도 상한이 있어야 합니다.

### 두 번째 버그: 종료 알림을 받지 못한 클라이언트

처음 구현에서는 각 연결 태스크도 종료 신호를 직접 지켜봤습니다. 읽기 루프의 `select!`에 `stop.changed()` 갈래가 있어서, 신호를 받으면 즉시 루프를 빠져나와 허브에 `Leave`를 보냈습니다. 합리적으로 보이는 설계였지만, `shutdown_notifies_and_closes_every_client` 테스트가 실패했습니다.

```text
thread 'shutdown_notifies_and_closes_every_client' panicked at tests/chat.rs:34:60:
closed while waiting for "-- server is shutting down"
```

종료 신호는 `run`과 모든 연결 태스크에게 **동시에** 전달됩니다. 어떤 연결 태스크는 `run`이 허브에 `Shutdown`을 보내기 **전에** 먼저 `Leave`를 보냈고, 허브는 그 클라이언트를 제거해 우편함을 닫았습니다. 그 클라이언트는 종료 알림을 받기 전에 연결이 닫혔습니다. 실행할 때마다 어느 클라이언트가 그렇게 될지 달라지는, 전형적인 경쟁 조건입니다. 18장에서 말했듯이 Rust는 데이터 경쟁은 막지만 이런 **논리적 경쟁 조건**은 막지 못합니다.

해결책은 **결정권을 한 곳에 두는 것**이었습니다. 연결 태스크는 더 이상 종료 신호를 보지 않습니다. 대신 자기 쓰기 태스크가 끝나는 것을 기다립니다.

```rust,ignore
let result = tokio::select! {
    r = timeout(config.idle_timeout, read) => r,
    // The hub let go of us and the writer has flushed everything: stop reading.
    _ = &mut writer => return,
};
```

쓰기 태스크가 끝나는 것은 허브가 우편함을 놓았을 때뿐이고, 허브는 우편함을 놓기 **전에** 보낼 것을 모두 큐에 넣습니다. 그래서 종료, `/quit`, 느린 클라이언트 제거 모두에서, 허브가 마지막으로 보낸 메시지가 클라이언트에게 도착한 **뒤에** 연결이 닫힙니다. 무엇이 언제 끝나는지를 허브 하나가 결정하므로 순서가 꼬일 여지가 없습니다. 이 수정으로 `connection` 함수의 매개변수도 하나 줄었습니다. 더 단순한 설계가 더 올바른 설계였던 셈입니다.

`&mut writer`라고 쓴 이유는 26.6절 실수 2에서 봅니다.

## 26.5 통합 테스트

**목록 26-5** 실제 TCP 클라이언트로 하는 통합 테스트 (`code/ch26-chat-server/tests/chat.rs`)

```rust,ignore
//! 통합 테스트: 실제 TCP 클라이언트로 서버와 대화한다.

use ch26_chat_server::{ServerConfig, ServerHandle, start};
use std::net::SocketAddr;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::net::TcpStream;
use tokio::net::tcp::{OwnedReadHalf, OwnedWriteHalf};
use tokio::time::timeout;

struct Client {
    lines: Lines<BufReader<OwnedReadHalf>>,
    write: OwnedWriteHalf,
}

impl Client {
    async fn connect(addr: SocketAddr) -> Client {
        let (r, w) = TcpStream::connect(addr).await.unwrap().into_split();
        Client { lines: BufReader::new(r).lines(), write: w }
    }

    async fn send(&mut self, line: &str) {
        self.write.write_all(format!("{line}\n").as_bytes()).await.unwrap();
    }

    /// 다음 줄. 연결이 닫혔으면 None.
    async fn recv(&mut self) -> Option<String> {
        timeout(Duration::from_secs(3), self.lines.next_line()).await.expect("timed out waiting for a line").ok().flatten()
    }

    /// 주어진 문자열로 시작하는 줄이 올 때까지 읽는다.
    async fn expect(&mut self, prefix: &str) -> String {
        loop {
            let line = self.recv().await.unwrap_or_else(|| panic!("closed while waiting for {prefix:?}"));
            if line.starts_with(prefix) {
                return line;
            }
        }
    }
}

async fn server(config: ServerConfig) -> ServerHandle {
    start("127.0.0.1:0", config).await.unwrap()
}

#[tokio::test]
async fn two_clients_talk() {
    let s = server(ServerConfig::default()).await;
    let mut a = Client::connect(s.addr()).await;
    a.expect("-- welcome, guest1").await;
    let mut b = Client::connect(s.addr()).await;
    b.expect("-- welcome, guest2").await;
    a.expect("-- guest2 joined").await;

    a.send("/nick ann").await;
    b.expect("-- guest1 is now ann").await;
    a.send("hello bob").await;
    assert_eq!(b.expect("<ann>").await, "<ann> hello bob");
    b.send("/me waves").await;
    assert_eq!(a.expect("* ").await, "* guest2 waves");
    b.send("/who").await;
    assert_eq!(b.expect("-- online").await, "-- online in lobby: ann, guest2");
    b.send("/dance").await;
    assert!(b.expect("!!").await.contains("unknown command /dance"));

    b.send("/quit").await;
    b.expect("-- bye").await;
    assert_eq!(b.recv().await, None); // the server closed the connection
    a.expect("-- guest2 left").await;

    let stats = s.shutdown().await;
    assert!(stats.delivered > 0);
}

#[tokio::test]
async fn long_lines_and_idle_clients_are_disconnected() {
    let s = server(ServerConfig { max_line: 32, idle_timeout: Duration::from_millis(300), ..Default::default() }).await;

    let mut long = Client::connect(s.addr()).await;
    long.expect("-- welcome").await;
    long.send(&"x".repeat(100)).await;
    assert_eq!(long.expect("!!").await, "!! line longer than 32 bytes");
    assert_eq!(long.recv().await, None);

    let mut idle = Client::connect(s.addr()).await;
    idle.expect("-- welcome").await;
    assert_eq!(idle.expect("!!").await, "!! idle timeout"); // say nothing for 300 ms
    assert_eq!(idle.recv().await, None);

    s.shutdown().await;
}

#[tokio::test]
async fn shutdown_notifies_and_closes_every_client() {
    let s = server(ServerConfig::default()).await;
    let mut clients = Vec::new();
    for _ in 0..5 {
        let mut c = Client::connect(s.addr()).await;
        c.expect("-- welcome").await;
        clients.push(c);
    }
    let addr = s.addr();
    s.shutdown().await;
    for c in &mut clients {
        c.expect("-- server is shutting down").await;
        assert_eq!(c.recv().await, None);
    }
    // The listener is gone: new connections are refused.
    assert!(TcpStream::connect(addr).await.is_err());
}

#[tokio::test]
async fn many_clients_at_once() {
    let s = server(ServerConfig::default()).await;
    let mut tasks = tokio::task::JoinSet::new();
    for i in 0..50 {
        let addr = s.addr();
        tasks.spawn(async move {
            let mut c = Client::connect(addr).await;
            c.expect("-- welcome").await;
            c.send(&format!("/nick user{i}")).await;
            // Wait for our own rename notice; other clients' notices may arrive first.
            let suffix = format!(" is now user{i}");
            while !c.recv().await.expect("still connected").ends_with(&suffix) {}
            c.send("/quit").await;
            // Read until the server closes the connection.
            while c.recv().await.is_some() {}
        });
    }
    while let Some(r) = tasks.join_next().await {
        r.unwrap();
    }
    s.shutdown().await;
}

#[tokio::test]
async fn flooding_client_is_rate_limited() {
    let s = server(ServerConfig { max_lines_per_sec: Some(3), ..Default::default() }).await;
    let mut a = Client::connect(s.addr()).await;
    a.expect("-- welcome").await;
    for i in 0..10 {
        a.send(&format!("spam {i}")).await;
    }
    let mut chats = 0;
    let mut warnings = 0;
    while chats + warnings < 10 {
        let l = a.recv().await.unwrap();
        if l.starts_with("<guest1> spam") {
            chats += 1;
        } else if l == "!! slow down: too many messages" {
            warnings += 1;
        }
    }
    assert_eq!((chats, warnings), (3, 7)); // burst capacity 3, sent instantly
    s.shutdown().await;
}

#[tokio::test]
async fn rooms_and_private_messages_over_tcp() {
    let s = server(ServerConfig::default()).await;
    let mut a = Client::connect(s.addr()).await;
    a.expect("-- welcome").await;
    let mut b = Client::connect(s.addr()).await;
    b.expect("-- welcome").await;
    a.send("/join rust").await;
    a.expect("-- you are in rust").await;
    b.send("/msg guest1 still there?").await;
    assert_eq!(a.expect("[").await, "[guest2 -> you] still there?");
    s.shutdown().await;
}
```

21장의 통합 테스트와 같은 원칙(포트 0, 원시 바이트)에 비동기 클라이언트 도우미 `Client`를 더했습니다. `expect(prefix)`는 원하는 줄이 올 때까지 다른 줄을 건너뛰며 읽습니다. 여러 클라이언트의 알림이 어떤 순서로 섞일지 정해져 있지 않으므로(18장), 테스트는 정확한 줄 순서 대신 **필요한 줄이 결국 오는지**를 검사합니다. 모든 기다림에는 3초의 시간 제한이 있어, 서버가 멈춰도 테스트는 멈추지 않고 실패합니다.

두 버그는 모두 이 테스트들이 찾았습니다. 허브의 단위 테스트는 메시지를 하나씩 결정적인 순서로 처리하므로 폭주도 경쟁도 일어나지 않습니다. **동시성 버그는 실제로 동시에 실행해 봐야 드러납니다.** 그리고 한 번 통과했다고 믿지 말고 여러 번 실행하십시오. 이 장의 테스트는 수정 후 연속 다섯 번 실행해 모두 통과하는 것을 확인했습니다.

## 26.6 흔한 실수와 컴파일러 메시지 읽기

이 장을 만들면서 실제로 만난 컴파일 오류들입니다(Rust 1.97).

### 실수 1: 임시 값을 빌린 퓨처 (E0716)

줄 길이를 제한하며 읽는 코드를 처음에 이렇게 썼습니다.

```rust,ignore
let read = (&mut reader).take(config.max_line as u64 + 1).read_line(&mut line);
let result = tokio::select! {
    r = timeout(config.idle_timeout, read) => r,
    // ...
};
```

```text
error[E0716]: temporary value dropped while borrowed
   --> src/server.rs:138:20
    |
138 |         let read = (&mut reader).take(config.max_line as u64 + 1).read_line(&mut line);
    |                    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^                     - temporary value is freed at the end of this statement
    |                    |
    |                    creates a temporary value which is freed while still in use
139 |         let result = tokio::select! {
140 |             r = timeout(config.idle_timeout, read) => r,
    |                                              ---- borrow later used here
    |
    = note: consider using a `let` binding to create a longer lived value
```

`take(...)`는 읽는 양을 제한하는 어댑터(`Take`)를 만들고, `read_line`은 그 어댑터를 **빌린** 퓨처를 돌려줍니다. 퓨처는 게으르므로(23장) 실제로 읽는 것은 다음 줄의 `select!`에서입니다. 그런데 이름 없는 임시 값인 `Take`는 첫 문장이 끝날 때 해제됩니다(4장). 동기 코드였다면 `read_line`이 그 문장 안에서 실행을 마쳤겠지만, 비동기에서는 퓨처가 빌린 것이 퓨처보다 먼저 사라지는 것입니다. 컴파일러의 제안대로 `let mut limited = (&mut reader).take(...);`로 이름을 붙여 수명을 늘리면 해결됩니다. **비동기 코드에서는 퓨처를 만드는 시점과 실행하는 시점이 다르다**는 것을 기억하십시오.

### 실수 2: select! 안에서 JoinHandle을 값으로 사용 (E0382)

26.4절의 수정을 처음에 `_ = writer => return,`이라고 썼습니다.

```text
error[E0382]: use of moved value: `writer`
   --> src/server.rs:143:17
    |
116 |     let mut writer = tokio::spawn(async move {
    |         ---------- move occurs because `writer` has type `tokio::task::JoinHandle<()>`, which does not implement the `Copy` trait
...
135 |     loop {
    |     ---- inside of this loop
...
143 |             _ = writer => return,
    |                 ^^^^^^ value moved here, in previous iteration of loop
```

`select!`의 각 갈래는 퓨처를 **값으로** 받으므로, `writer`(`JoinHandle`은 퓨처입니다)가 첫 반복에서 `select!` 안으로 이동해 버립니다. 그 반복에서 다른 갈래가 이기면 `writer` 퓨처는 해제되고, 다음 반복에서는 쓸 것이 없습니다. 18장 실수 1(반복문 안에서 이동)과 같은 구조입니다. **`&mut writer`로 빌려서** 넘기면 퓨처는 반복 사이에 살아남고, 매번 이어서 폴링됩니다. `JoinHandle`처럼 `Unpin`인 퓨처는 `&mut`으로 폴링할 수 있습니다(`Unpin`이 아닌 퓨처라면 28장의 `pin!`으로 먼저 고정해야 합니다).

### 실수 3(설계): 허브가 클라이언트를 기다림

```rust,ignore
// in the hub
for c in self.clients.values() {
    let _ = c.outbox.send(Arc::clone(&line)).await; // one slow client stalls everyone
}
```

컴파일되고, 테스트도 대부분 통과합니다. 26.3절에서 설명한 대로 느린 클라이언트 하나가 허브 전체를 멈추게 하는 설계 결함입니다. 액터는 다른 누구도 기다리지 않아야 합니다. 액터 안의 `.await`는 액터가 받는 모든 요청을 그만큼 늦춘다는 뜻입니다.

### 실수 4(설계): 여러 곳에서 종료를 결정함

26.4절의 두 번째 버그입니다. 종료 신호를 여러 태스크가 각자 지켜보고 각자 정리를 시작하면, 정리 순서가 실행마다 달라지는 경쟁 조건이 생깁니다. 종료 같은 전역적인 결정은 한 곳(여기서는 허브)에서 내리고, 나머지는 그 결정의 **결과**(우편함이 닫힘)를 따르게 하십시오.

## 26.7 돌아보기: 설계 관점

### 21장과의 비교

| | 21장 웹 서버 | 26장 채팅 서버 |
|---|---|---|
| 실행 모델 | 스레드 풀(작업 스레드 4개) | Tokio 태스크(연결마다 2개) |
| 동시 연결 상한 | 작업 스레드 수 | 메모리가 허락하는 만큼 |
| 연결 수명 | 요청 하나 | 클라이언트가 나갈 때까지 |
| 공유 상태 | `Arc<Router>`(읽기 전용) | 허브 액터가 소유(쓰기 포함) |
| 느린 상대 | 읽기 시간 제한 | 시간 제한 + 큐 상한 + 버리기/끊기 정책 |
| 종료 | 풀의 `Drop`이 큐를 비움 | 허브가 알리고 우편함을 닫음 |

### 이 장에서 쓴 도구

| 필요 | 도구 | 장 |
|---|---|---|
| 상태를 잠금 없이 공유 | 액터 + `mpsc` + `oneshot` | 18, 23 |
| 메시지를 복사 없이 여러 곳에 | `Arc<str>` | 17, 25 |
| 느린 상대에 대한 상한 | 제한된 채널, `try_send`, 버리기 정책 | 18, 21, 23 |
| 입력 제한 | `take`, `timeout`, 토큰 버킷 | 21, 23 |
| 종료 신호 | `watch`, `tokio::signal` | 23 |
| 수명의 연결 | 채널 종료, `JoinHandle`을 `select!` | 18, 23 |
| 결정적인 로직 테스트 | 동기 `handle` + `try_recv` | 20 |
| 동시성 테스트 | 실제 TCP, 여러 번 실행 | 20, 21 |
| 시간 테스트 | 가상 시간(`start_paused`) | 23 |

### 설계 원칙

**결정은 한 곳에서.** 상태를 바꾸는 결정(이름 변경, 방 이동)과 수명에 관한 결정(누가 언제 끊기는가)을 모두 허브가 내립니다. 나머지 태스크는 허브에 요청하고, 허브가 내린 결정의 결과를 따릅니다. 두 번째 버그는 이 원칙을 어겼을 때 생겼습니다.

**모든 것에 상한을.** 줄 길이, 유휴 시간, 전송 속도, 큐 크기, 버린 메시지 수, 종료 대기 시간. 상한이 없는 곳은 언젠가 서버를 멈추게 합니다. 그리고 상한의 값은 측정과 운영 지표로 정합니다(첫 번째 버그).

**로직은 동기로, 경계만 비동기로.** 프로토콜 해석과 허브의 처리는 동기 함수이고, 비동기는 소켓과 채널을 다루는 얇은 층뿐입니다. 덕분에 대부분의 로직을 빠르고 결정적인 단위 테스트로 검증할 수 있었습니다.

### 더 나아간다면

실무 채팅 서버라면 TLS(`tokio-rustls`), 인증, 메시지 저장소(데이터베이스), 여러 서버 인스턴스 사이의 방송(Redis pub/sub 등), 웹 브라우저를 위한 WebSocket(`tokio-tungstenite`), 구조화된 로깅과 지표(`tracing`)가 필요합니다. 줄 단위 프로토콜도 길이 접두사나 JSON 같은 구조화된 형식으로 바꾸게 될 것입니다. 이 장에서 다진 구조, 즉 액터, 연결별 읽기/쓰기 태스크, 역압력 정책, 한 곳에서 내리는 종료 결정은 그대로 유효합니다.

## 요약

- 줄 단위 텍스트 프로토콜은 사람이 직접 쓰고 디버깅하기 쉽다. 해석(`parse`)과 출력 형식(`Event`의 `Display`)을 입출력과 분리해 단위 테스트한다.
- 공유 상태는 허브 액터 하나가 소유한다. 연결은 `HubMsg`를 보내고, 허브는 하나씩 처리하므로 잠금과 확인-변경 경쟁이 없다. 처리 로직은 동기 함수로 두어 런타임 없이 테스트한다.
- 연결마다 읽기 태스크와 쓰기 태스크를 둔다. 쓰기 태스크는 허브가 보낸 줄을 소켓에 쓰고, 우편함이 닫히면 남은 줄을 모두 쓴 뒤 끝난다.
- 방송할 줄은 한 번만 만들어 `Arc<str>`로 공유한다.
- 허브는 클라이언트를 기다리지 않는다(`try_send`). 큐가 가득 차면 버리고, 계속되면 끊는다. 큐 크기와 임계값은 측정으로 정한다.
- 줄 길이(`take`), 유휴 시간(`timeout`), 전송 속도(토큰 버킷)에 상한을 둔다.
- 우아한 종료는 수락 중지 → 허브가 알리고 우편함을 닫음 → 쓰기 태스크가 비우고 닫음 → 연결 태스크 종료 → 상한 있는 대기의 순서로 이루어진다. 종료 결정은 한 곳에서 내린다.
- 퓨처는 만드는 시점과 실행 시점이 다르므로 임시 값을 빌린 퓨처에 주의한다. `select!`에서 반복해 기다릴 퓨처는 `&mut`으로 넘긴다.
- 동시성 버그는 실제 동시 실행에서 드러난다. 통합 테스트를 여러 번 실행한다.

## 퀴즈

**문제 1.** 허브가 메시지를 보낼 때 `send().await` 대신 `try_send`를 쓰는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

`send().await`는 우편함이 가득 차면 자리가 날 때까지 기다리는데, 그동안 허브는 다른 메시지를 하나도 처리하지 못합니다. 그러면 가장 느린 클라이언트 한 명이 모든 사람의 대화를 멈추게 됩니다. `try_send`는 기다리지 않고 즉시 결과를 돌려주므로, 허브는 느린 클라이언트에 대한 정책(버리기, 끊기)을 적용하고 다음 일로 넘어갈 수 있습니다.

</details>

**문제 2.** 방에 100명이 있을 때 메시지 하나를 방송하면, 이 서버는 문자열을 몇 번 할당할까요?

<details>
<summary>정답 보기</summary>

**한 번**입니다(엄밀히는 `Event`를 `to_string()`으로 만드는 `String` 하나와 그것을 `Arc<str>`로 옮기는 할당 하나). 각 클라이언트에게는 `Arc::clone`으로 참조 카운트만 늘린 포인터를 보내므로, 100명에게 보내도 문자열 할당은 늘어나지 않습니다.

</details>

**문제 3.** 클라이언트가 `/quit`을 보낸 뒤 `-- bye`를 받고 연결이 닫히기까지의 과정을 순서대로 설명해 보십시오.

<details>
<summary>정답 보기</summary>

1. 읽기 루프가 `/quit`을 `Command::Quit`으로 해석해 허브에 보내고, 루프를 끝낸다.
2. 허브가 그 클라이언트의 우편함에 `-- bye`를 넣고(`send_to`), `clients`에서 제거해 우편함(`Sender`)을 해제한 뒤, 방의 다른 사람들에게 "left"를 방송한다.
3. 쓰기 태스크의 `recv()`가 큐에 남은 `-- bye`를 내주고, 그것을 소켓에 쓴다.
4. 큐가 비고 모든 `Sender`가 해제되었으므로 `recv()`가 `None`을 돌려주고, 쓰기 태스크는 소켓의 쓰기 쪽을 닫고 끝난다.
5. 클라이언트는 `-- bye`를 읽은 뒤 연결이 닫힌 것을 본다.

</details>

**문제 4.** 연결 태스크가 종료 신호(`watch`)를 직접 지켜보면 어떤 문제가 생길까요?

<details>
<summary>정답 보기</summary>

종료 신호는 모든 태스크에 동시에 전달되므로, 어떤 연결 태스크가 허브가 종료 알림을 보내기 **전에** 먼저 `Leave`를 보낼 수 있습니다. 그러면 허브가 그 클라이언트를 제거해 우편함을 닫으므로, 그 클라이언트는 종료 알림을 받지 못한 채 연결이 닫힙니다. 실행마다 결과가 달라지는 경쟁 조건입니다(26.4절의 두 번째 버그).

</details>

**문제 5.** 다음 코드에서 `fut`를 `select!`에 `&mut fut`가 아니라 `fut`로 넘기면 어떤 오류가 날까요? 그리고 왜 그럴까요?

```rust,ignore
let mut fut = tokio::spawn(work());
loop {
    tokio::select! {
        _ = &mut fut => break,
        msg = rx.recv() => handle(msg),
    }
}
```

<details>
<summary>정답 보기</summary>

**`E0382` "use of moved value: `fut`"** 가 납니다. `select!`는 각 갈래의 퓨처를 값으로 받으므로, 첫 반복에서 `fut`가 이동하고 두 번째 반복에서는 쓸 수 없습니다. 첫 반복에서 `rx.recv()` 갈래가 이기면 `fut`는 해제되어 태스크의 결과를 영영 받을 수 없게 되는 문제도 있습니다. `&mut fut`로 빌려 넘기면 퓨처가 반복 사이에 유지됩니다.

</details>

## 연습 문제

연습 문제 1, 3, 4의 정답은 서버의 기능으로 `src/protocol.rs`와 `src/hub.rs`에 들어가 있고 `hub.rs`의 `exercise*` 테스트와 `tests/chat.rs`가 검증합니다. 연습 문제 2의 정답은 `src/solutions.rs`에 있습니다.

### 연습 문제 1: 귓속말

`/msg <이름> <내용>`으로 특정 사람에게만 메시지를 보내는 기능을 추가하십시오. 받는 사람은 `[보낸이 -> you] 내용`을, 보낸 사람은 `-- to 받는이: 내용`을 받습니다. 없는 이름, 자기 자신, 내용이 없는 경우는 오류입니다. 다른 사람에게는 아무것도 보이지 않아야 합니다.

<details>
<summary>정답 보기</summary>

세 곳을 고칩니다. `protocol.rs`에 `Command::Msg { to, text }`와 그 해석(이름과 내용 검증)을, `Event::Private`와 그 형식을 추가하고, `hub.rs`의 `command`에 처리를 추가합니다.

```rust,ignore
Command::Msg { to, text } => match self.find(&to) {
    Some(target) if target == id => self.send_to(id, Event::Error(String::from("you cannot /msg yourself"))),
    Some(target) => {
        self.send_to(target, Event::Private { from: nick, text: text.clone() });
        self.send_to(id, Event::Notice(format!("to {to}: {text}")));
    }
    None => self.send_to(id, Event::Error(format!("no user named {to}"))),
},
```

새 명령을 추가할 때 14장 연습 문제 1에서 본 과정이 그대로 일어납니다. `Command`에 변형을 추가하면 허브의 `match`가 철저성 오류를 내서 처리를 잊을 수 없지만, `parse`의 해석 갈래는 컴파일러가 알려 주지 않으므로 테스트(`parses_commands`)로 지킵니다. 허브 테스트 `exercise1_private_messages`는 제삼자의 우편함이 비어 있는지까지 확인합니다.

</details>

### 연습 문제 2: 전송 속도 제한

한 클라이언트가 너무 빨리 보내지 못하도록 **토큰 버킷**을 구현하십시오. 버킷은 최대 `capacity`개의 토큰을 담고 초당 `per_sec`개씩 채워지며, 줄 하나를 보낼 때 토큰 하나를 씁니다. 토큰이 없으면 `!! slow down: too many messages`로 알리고 그 줄은 무시합니다. 현재 시각을 인수로 받아 가상 시간으로 테스트할 수 있게 하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn try_take(&mut self, now: Instant) -> bool {
    if let Some(last) = self.last {
        let elapsed = now.saturating_duration_since(last);
        self.tokens = (self.tokens + elapsed.as_secs_f64() * self.per_sec).min(self.capacity);
    }
    self.last = Some(now);
    if self.tokens >= 1.0 {
        self.tokens -= 1.0;
        true
    } else {
        false
    }
}
```

토큰 버킷은 짧은 폭주(용량만큼)는 허용하면서 평균 속도를 제한하는 알고리즘으로, API 속도 제한과 네트워크 트래픽 조절에 널리 쓰입니다. 20장 연습 문제 4의 고정 창 방식과 달리 창의 경계에서 두 배의 요청이 몰리는 문제가 없습니다.

시각을 직접 읽지 않고 **인수로 받는** 설계 덕분에, 단위 테스트는 `Instant`를 원하는 만큼 더해 가며 정확한 값을 검사합니다(20장의 "숨은 입력을 주입하라"). 서버에서는 `tokio::time::Instant::now()`를 넘깁니다. 통합 테스트 `flooding_client_is_rate_limited`는 용량 3인 버킷에 열 줄을 한꺼번에 보내면 정확히 세 줄이 전달되고 일곱 번 경고를 받는지 확인합니다.

</details>

### 연습 문제 3: 대화 기록

새로 들어온 사람이 직전의 대화를 볼 수 있도록, 허브가 방마다 최근 N개의 대화(`Say`, `Me`)를 기억했다가 들어올 때 보여 주게 하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
fn remember(&mut self, room: &str, line: Line) {
    if self.config.history == 0 {
        return;
    }
    let h = self.history.entry(room.to_string()).or_default();
    if h.len() == self.config.history {
        h.pop_front();
    }
    h.push_back(line);
}
```

10장의 `VecDeque`가 이 일에 꼭 맞습니다. 뒤에 넣고 앞에서 빼는 것이 모두 O(1)입니다. 기록하는 것은 `broadcast_room`이 이미 만든 `Line`(`Arc<str>`)이므로 추가 할당이 없고, 새로 온 사람에게 다시 보낼 때도 `Arc::clone`뿐입니다. 25장에서 말한 "한 번 만들어 공유하기"가 기능을 추가할 때도 그대로 효과를 냅니다.

기록은 허브가 소유한 상태의 일부이므로 잠금 없이 다룹니다. 액터 설계에서는 새로운 공유 상태를 추가하는 것이 필드 하나를 추가하는 것만큼 쉽습니다.

</details>

### 연습 문제 4 (도전): 방

모든 사람이 `lobby`에서 시작하고, `/join <방>`으로 방을 옮기며, `/rooms`로 방 목록과 인원을 보는 기능을 추가하십시오. 대화와 행동, 입장과 퇴장 알림은 같은 방에만 전달되고, `/who`는 같은 방의 사람만 보여 줍니다. 이름 변경 알림은 모두에게 보냅니다(이름은 서버 전체에서 유일하므로). 방을 옮기면 새 방의 대화 기록을 보여 줍니다.

<details>
<summary>정답 보기</summary>

`Client`에 `room` 필드를 추가하고, 방송을 `broadcast_room(room, ...)`과 `broadcast_all(...)` 둘로 나눴습니다. 방은 따로 만들거나 지우지 않습니다. `room` 값이 같은 클라이언트들이 곧 방이고, 아무도 없는 방은 저절로 사라집니다. 상태를 최소한으로 유지하면 "빈 방을 언제 지우는가" 같은 문제 자체가 생기지 않습니다.

```rust,ignore
Command::Join(new_room) => {
    if new_room == room {
        return;
    }
    self.broadcast_room(&room, Event::Notice(format!("{nick} moved to {new_room}")), Some(id));
    if let Some(c) = self.clients.get_mut(&id) {
        c.room = new_room.clone();
    }
    // ...welcome, history, and "joined" in the new room
}
```

`members(room)`은 매번 모든 클라이언트를 훑으므로 O(전체 접속자 수)입니다. 접속자가 수천 명이 되면 방마다 구성원 집합(`HashMap<String, HashSet<ClientId>>`)을 따로 유지하는 것이 낫지만, 그러면 두 자료 구조를 항상 일관되게 유지해야 하는 책임이 생깁니다. 25장의 원칙대로, 측정해서 병목이 확인될 때 바꾸십시오.

허브 테스트 `exercise4_rooms_isolate_conversations`는 다른 방의 대화가 섞이지 않는지, `/rooms`와 `/who`의 결과가 맞는지 확인하고, 통합 테스트 `rooms_and_private_messages_over_tcp`는 방을 옮긴 사람에게도 귓속말이 전달되는지 확인합니다.

</details>

## 더 읽을거리

- Tokio 튜토리얼의 "Graceful Shutdown" 문서: 종료 신호, 작업 추적, 시간 제한의 표준 패턴
- Alice Ryhl, "Actors with Tokio": 이 장의 허브 구조의 원형
- Fred Hebert, "Queues Don't Fix Overload": 큐가 과부하를 해결하지 못하는 이유와 역압력의 필요성에 관한 고전적인 글
- `tokio-util`의 `LinesCodec`, `CancellationToken`: 이 장에서 직접 구현한 줄 단위 해석(길이 제한 포함)과 종료 신호의 표준 구현

4부를 마쳤습니다. 이제 여러분은 타입 시스템을 깊이 활용하고, 비동기 서버를 설계하고, 매크로로 반복을 없애고, 측정으로 성능을 개선할 수 있습니다. 5부에서는 지금까지 표준 라이브러리와 크레이트가 감춰 준 것들의 내부로 들어갑니다. `unsafe`와 원시 포인터, 직접 만드는 `Future`와 실행기, 절차적 매크로, C와의 FFI, 그리고 원자적 연산과 메모리 순서입니다.
