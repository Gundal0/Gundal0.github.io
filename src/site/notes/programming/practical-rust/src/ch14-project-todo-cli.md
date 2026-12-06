---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch14-project-todo-cli/","dg-note-properties":{}}
---


# 14장 프로젝트: 할 일 관리 CLI (2) 구조화와 영속화

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 기존 프로그램의 약점을 찾아내고, 2부에서 배운 도구로 하나씩 고칠 수 있다.
> - 구조체, 뉴타입, 열거형으로 도메인을 모델링해 잘못된 값과 상태를 타입 수준에서 막을 수 있다.
> - 트레이트로 저장 방식을 추상화하고, 테스트용 구현과 실제 구현을 바꿔 끼울 수 있다.
> - 계층별 오류 타입을 설계하고, 최상위에서 맥락을 붙여 사용자에게 보여 줄 수 있다.
> - 파일을 안전하게 쓰고 읽으며, 손상된 파일을 줄 번호와 함께 보고할 수 있다.
> - 하나의 크레이트를 모듈로 나눠 각 모듈의 책임을 분명히 할 수 있다.

6장에서 1부의 도구만으로 할 일 프로그램을 만들었고, 6.7절에서 그 한계를 정리했습니다. 튜플의 필드에는 이름이 없었고, 명령은 문자열이었고, 오류는 결과 메시지와 구분되지 않았고, 프로그램을 끝내면 목록이 사라졌습니다. 이 장에서는 2부에서 배운 도구로 이 한계를 하나씩 해결합니다.

이 장의 목적은 새로운 문법을 배우는 것이 아니라, **이미 배운 도구를 하나의 설계로 엮는 것**입니다. 각 결정이 어느 장의 어떤 원칙에서 나왔는지 표시해 두었으니, 개념이 흐릿하다면 해당 장을 다시 펼쳐 보십시오.

## 14.1 요구 사항과 설계

### 바뀌는 요구 사항

6장의 요구 사항을 모두 유지하면서 다음을 추가합니다.

1. 목록은 파일에 저장되며, 다음에 실행하면 이어서 쓸 수 있다. 파일 경로는 `--file` 옵션으로 정하고 기본값은 `todo.txt`다.
2. 파일은 사람이 읽고 편집할 수 있는 텍스트 형식이다(`[x] buy milk`).
3. 저장 도중 프로그램이 죽어도 기존 파일이 손상되지 않는다.
4. 파일이 손상되어 있으면 **덮어쓰지 않고** 몇 번째 줄이 문제인지 알려 준 뒤 종료한다.
5. 할 일의 내용을 바꾸는 `edit <n> <text>` 명령과 짧은 별칭(`a`, `d`, `rm` 등)을 추가한다.
6. 목록이 바뀐 경우에만 저장한다.

### 완성된 모습

```text
$ printf 'add buy milk\nadd 장보기 🛒\ndone 1\nlist\ndone 9\nfly\nquit\n' | todo
todo: 0 task(s) in todo.txt. Type `help` for commands.
> added #1: buy milk
> added #2: 장보기 🛒
> #1 is done: buy milk
>   1. [x] buy milk
  2. [ ] 장보기 🛒
(1/2 done)
> error: there is no task #9
> error: unknown command `fly` (type `help`)
> bye (2 task(s) saved)

$ cat todo.txt
[x] buy milk
[ ] 장보기 🛒

$ printf 'list\nedit 2 장보기 🛒 #home\nclear\nlist\n' | todo
todo: 2 task(s) in todo.txt. Type `help` for commands.
>   1. [x] buy milk
  2. [ ] 장보기 🛒
(1/2 done)
> #2: '장보기 🛒' -> '장보기 🛒 #home'
> cleared 1 done task(s)
>   1. [ ] 장보기 🛒 #home
(0/1 done)
> 
bye (1 task(s) saved)

$ echo 'garbage' >> todo.txt && todo
Error: failed to open todo.txt

Caused by:
    todo.txt:2: expected `[ ] text` or `[x] text`, found "garbage"
```

### 모듈 구조

6장에서는 `lib.rs` 하나에 모든 로직이 있었습니다. 이번에는 책임에 따라 모듈로 나눕니다. 모듈 체계는 19장에서 자세히 다루지만, 지금은 "`src/task.rs` 파일이 `task` 모듈이 되고, `lib.rs`의 `pub mod task;`가 그것을 크레이트에 포함한다"는 것만 알면 충분합니다.

```text
src/
├── lib.rs       모듈 선언과 공개 API 재수출(pub use)
├── task.rs      Task, TaskNumber            ── 도메인 (7장, 12장)
├── command.rs   Command, ParseError         ── 입력 해석 (8장, 9장)
├── storage.rs   Storage 트레이트와 구현들     ── 영속화 (9장, 12장)
├── error.rs     TodoError                    ── 애플리케이션 오류 (9장)
├── app.rs       App<S: Storage>              ── 명령 실행 (11장, 12장)
└── main.rs      인수 처리와 입출력 루프         ── 껍질 (6장, 9장)
```

데이터의 흐름은 다음과 같습니다.

```text
 입력 한 줄 ──parse_command──▶ Command ──App::execute──▶ Outcome / TodoError
  (&str)       (command.rs)     (열거형)    (app.rs)          │
                                              │               ▼
                                              ▼          main.rs가 출력
                                        Storage::save
                                    (FileStorage 또는 MemoryStorage)
```

6장의 핵심 원칙 **"입출력과 로직의 분리"** 는 그대로 유지됩니다. `main.rs`는 여전히 얇은 껍질이고, 나머지는 모두 입출력 없이 테스트할 수 있습니다. 다만 이번에는 저장이라는 새로운 입출력이 생겼으므로, 그것도 트레이트 뒤로 분리해 테스트할 수 있게 만듭니다(14.3절).

## 14.2 도메인 모델링: 구조체와 열거형

### Task: 이름 있는 필드

**목록 14-1** 할 일과 사용자에게 보이는 번호 (`code/ch14-todo-cli/src/task.rs`)

```rust,ignore
//! 할 일과, 사용자에게 보이는 번호.

use std::fmt;
use std::num::NonZeroUsize;
use std::str::FromStr;

/// 할 일 하나. 6장의 `(String, bool)` 튜플을 대신한다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Task {
    pub text: String,
    pub done: bool,
}

impl Task {
    pub fn new(text: impl Into<String>) -> Self {
        Task { text: text.into(), done: false }
    }
}

impl fmt::Display for Task {
    /// `[x] buy milk` 형식. 파일 저장 형식과 화면 출력 형식이 같다.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mark = if self.done { 'x' } else { ' ' };
        write!(f, "[{mark}] {}", self.text)
    }
}

/// 사용자에게 보이는 1부터 시작하는 번호.
///
/// 내부 인덱스(`usize`, 0부터)와 타입이 달라서 둘을 섞어 쓰면 컴파일 오류가 난다.
/// 6장 6.6절 실수 4("번호 변환을 여러 곳에 흩어 두기")를 타입으로 막는다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TaskNumber(NonZeroUsize);

impl TaskNumber {
    pub fn new(n: usize) -> Option<Self> {
        NonZeroUsize::new(n).map(TaskNumber)
    }

    /// 내부 인덱스로의 변환은 오직 이곳에서만 일어난다.
    pub fn to_index(self) -> usize {
        self.0.get() - 1
    }

    pub fn from_index(index: usize) -> Self {
        TaskNumber(NonZeroUsize::new(index + 1).expect("index + 1 is never zero"))
    }
}

impl fmt::Display for TaskNumber {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "#{}", self.0)
    }
}

impl FromStr for TaskNumber {
    type Err = ();
    fn from_str(s: &str) -> Result<Self, ()> {
        s.parse::<usize>().ok().and_then(TaskNumber::new).ok_or(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_formats() {
        let mut t = Task::new("buy milk");
        assert_eq!(t.to_string(), "[ ] buy milk");
        t.done = true;
        assert_eq!(t.to_string(), "[x] buy milk");
    }

    #[test]
    fn numbers_and_indices() {
        let n: TaskNumber = "3".parse().unwrap();
        assert_eq!(n.to_index(), 2);
        assert_eq!(TaskNumber::from_index(2), n);
        assert_eq!(n.to_string(), "#3");
        assert!("0".parse::<TaskNumber>().is_err());
        assert!("-1".parse::<TaskNumber>().is_err());
        assert_eq!(std::mem::size_of::<Option<TaskNumber>>(), std::mem::size_of::<usize>());
    }
}
```

`Task`는 7장 연습 문제 3의 구조체입니다. `task.0`이 `task.text`가 되었습니다. `Display`를 구현해 `[x] buy milk` 형식을 정의했는데, 이 형식이 **화면 출력과 파일 저장에 모두** 쓰입니다. 형식이 한 곳에 정의되어 있으므로 둘이 어긋날 일이 없습니다(12장).

### TaskNumber: 번호와 인덱스를 다른 타입으로

6장 6.6절의 실수 4는 "사용자에게 보이는 번호(1부터)와 내부 인덱스(0부터)를 섞어 쓰는 버그"였습니다. 6장에서는 변환을 `parse_number` 함수 한 곳에 모으는 규율로 막았지만, 규율은 지키지 않으면 그만입니다. 이번에는 **타입으로** 막습니다.

`TaskNumber`는 7장의 뉴타입입니다. 사용자 번호는 `TaskNumber`, 내부 인덱스는 `usize`이므로, `tasks.get(n)`처럼 번호를 인덱스 자리에 쓰면 컴파일되지 않습니다(14.6절 실수 3). 변환은 `to_index()`와 `from_index()`에서만 일어나고, 그 안에 "1을 뺀다/더한다"가 단 한 번씩 적혀 있습니다.

안쪽 타입으로 `usize` 대신 표준 라이브러리의 `NonZeroUsize`를 썼습니다. "번호는 0이 될 수 없다"는 사실이 타입에 들어가고, 8장의 니치 최적화 덕분에 `Option<TaskNumber>`가 `usize`와 같은 크기가 됩니다(정답 파일의 테스트가 확인합니다). `FromStr`을 구현했으므로 `"3".parse::<TaskNumber>()`로 문자열에서 바로 만들 수 있고, `"0"`이나 `"-1"`은 파싱 단계에서 거부됩니다. 7장의 "검증하지 말고 파싱하라"입니다.

### Command: 명령을 타입으로

**목록 14-2** 입력 해석 (`code/ch14-todo-cli/src/command.rs`)

```rust,ignore
//! 입력 한 줄을 명령으로 해석한다. 8장 연습 문제 2를 다듬은 것.

use crate::task::TaskNumber;
use thiserror::Error;

/// 사용자가 내릴 수 있는 명령. 해석이 끝나면 문자열은 더 이상 쓰이지 않는다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    Add(String),
    List,
    Done(TaskNumber),
    Undo(TaskNumber),
    Remove(TaskNumber),
    Edit(TaskNumber, String),
    Clear,
    Help,
    Quit,
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ParseError {
    #[error("empty input")]
    Empty,
    #[error("`{0}` needs an argument (type `help`)")]
    MissingArgument(&'static str),
    #[error("`{0}` is not a task number")]
    BadNumber(String),
    #[error("unknown command `{0}` (type `help`)")]
    Unknown(String),
}

/// "첫 단어"와 "나머지"로 나눈다. 둘 다 입력의 슬라이스다.
fn split_word(s: &str) -> (&str, &str) {
    let s = s.trim();
    let (word, rest) = s.split_once(char::is_whitespace).unwrap_or((s, ""));
    (word, rest.trim())
}

fn number(command: &'static str, arg: &str) -> Result<TaskNumber, ParseError> {
    if arg.is_empty() {
        return Err(ParseError::MissingArgument(command));
    }
    arg.parse().map_err(|()| ParseError::BadNumber(arg.to_string()))
}

pub fn parse_command(line: &str) -> Result<Command, ParseError> {
    let (word, arg) = split_word(line);
    match word {
        "" => Err(ParseError::Empty),
        "add" | "a" if arg.is_empty() => Err(ParseError::MissingArgument("add")),
        "add" | "a" => Ok(Command::Add(arg.to_string())),
        "list" | "ls" => Ok(Command::List),
        "done" | "d" => number("done", arg).map(Command::Done),
        "undo" | "u" => number("undo", arg).map(Command::Undo),
        "remove" | "rm" => number("remove", arg).map(Command::Remove),
        "edit" | "e" => {
            let (n, text) = split_word(arg);
            let n = number("edit", n)?;
            if text.is_empty() {
                return Err(ParseError::MissingArgument("edit"));
            }
            Ok(Command::Edit(n, text.to_string()))
        }
        "clear" => Ok(Command::Clear),
        "help" | "?" => Ok(Command::Help),
        "quit" | "exit" | "q" => Ok(Command::Quit),
        other => Err(ParseError::Unknown(other.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(x: usize) -> TaskNumber {
        TaskNumber::new(x).unwrap()
    }

    #[test]
    fn parses_every_command() {
        assert_eq!(parse_command("add buy milk"), Ok(Command::Add("buy milk".into())));
        assert_eq!(parse_command("a\tsnack"), Ok(Command::Add("snack".into())));
        assert_eq!(parse_command("ls"), Ok(Command::List));
        assert_eq!(parse_command("done 2"), Ok(Command::Done(n(2))));
        assert_eq!(parse_command("undo 1"), Ok(Command::Undo(n(1))));
        assert_eq!(parse_command("rm 3"), Ok(Command::Remove(n(3))));
        assert_eq!(parse_command("edit 1  buy oat milk "), Ok(Command::Edit(n(1), "buy oat milk".into())));
        assert_eq!(parse_command("clear"), Ok(Command::Clear));
        assert_eq!(parse_command("?"), Ok(Command::Help));
        assert_eq!(parse_command("q"), Ok(Command::Quit));
    }

    #[test]
    fn reports_errors() {
        assert_eq!(parse_command("   "), Err(ParseError::Empty));
        assert_eq!(parse_command("add"), Err(ParseError::MissingArgument("add")));
        assert_eq!(parse_command("done"), Err(ParseError::MissingArgument("done")));
        assert_eq!(parse_command("done 0"), Err(ParseError::BadNumber("0".into())));
        assert_eq!(parse_command("edit 1"), Err(ParseError::MissingArgument("edit")));
        assert_eq!(parse_command("fly"), Err(ParseError::Unknown("fly".into())));
        assert_eq!(parse_command("fly").unwrap_err().to_string(), "unknown command `fly` (type `help`)");
    }
}
```

8장 연습 문제 2의 `parse_command`를 다듬었습니다. 달라진 점은 두 가지입니다. 번호 인수의 타입이 `usize`에서 `TaskNumber`가 되었고, `ParseError`를 `thiserror`로 정의해 `Display`와 `Error`를 얻었습니다(9장).

가장 중요한 변화는 6장 6.7절에서 예고한 **해석과 실행의 분리**입니다. `parse_command`는 문자열을 `Command`로 바꾸기만 하고, 실행은 하지 않습니다. 해석이 성공한 뒤의 코드는 문자열을 전혀 다루지 않습니다. 명령 이름의 오타는 해석 단계에서 `ParseError::Unknown`이 되고, 실행 단계에서는 존재할 수 없습니다. `Done(TaskNumber)`는 번호가 유효한 형식임을 보장하므로, 실행 단계는 "그 번호의 할 일이 있는가"만 확인하면 됩니다.

`split_word`가 `split_once(' ')` 대신 `split_once(char::is_whitespace)`를 써서 탭으로 구분한 입력(`"a\tsnack"`)도 받는다는 점도 눈여겨보십시오. `split_once`는 문자 하나뿐 아니라 문자를 판정하는 함수도 받습니다(12장의 트레이트 덕분입니다).

## 14.3 트레이트로 저장소 추상화

파일에 저장하는 기능을 추가하면 문제가 생깁니다. `App`이 파일을 직접 읽고 쓴다면, `App`을 테스트할 때마다 임시 파일을 만들고 지워야 하고, 디스크가 꽉 찬 경우처럼 만들어 내기 어려운 상황은 테스트할 수 없습니다.

해결책은 12장의 설계 관점에서 말한 **확장 지점을 트레이트로** 만드는 것입니다.

**목록 14-3** 저장소 트레이트와 두 구현 (`code/ch14-todo-cli/src/storage.rs`)

```rust,ignore
//! 할 일 목록을 저장하고 불러오는 방법을 추상화한다.

use crate::task::Task;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use thiserror::Error;

/// 저장소. 애플리케이션은 이 트레이트만 알고, 파일인지 메모리인지는 모른다.
pub trait Storage {
    fn load(&self) -> Result<Vec<Task>, StorageError>;
    fn save(&mut self, tasks: &[Task]) -> Result<(), StorageError>;
}

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("cannot access {path}")]
    Io {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("{path}:{line}: expected `[ ] text` or `[x] text`, found {content:?}")]
    Corrupt { path: PathBuf, line: usize, content: String },
}

// ---------------------------------------------------------------------------
// 파일 저장소
// ---------------------------------------------------------------------------

/// 사람이 읽고 고칠 수 있는 텍스트 파일 하나에 저장한다. 한 줄에 할 일 하나.
#[derive(Debug, Clone)]
pub struct FileStorage {
    path: PathBuf,
}

impl FileStorage {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        FileStorage { path: path.into() }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn io_error(&self, source: io::Error) -> StorageError {
        StorageError::Io { path: self.path.clone(), source }
    }
}

/// 한 줄을 할 일로 해석한다. 형식이 맞지 않으면 None.
fn parse_line(line: &str) -> Option<Task> {
    let (mark, text) = (line.get(..3)?, line.get(4..)?);
    if line.as_bytes().get(3) != Some(&b' ') || text.is_empty() {
        return None;
    }
    let done = match mark {
        "[ ]" => false,
        "[x]" => true,
        _ => return None,
    };
    Some(Task { text: text.to_string(), done })
}

impl Storage for FileStorage {
    fn load(&self) -> Result<Vec<Task>, StorageError> {
        let text = match fs::read_to_string(&self.path) {
            Ok(t) => t,
            // A missing file simply means "no tasks yet".
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(self.io_error(e)),
        };
        let mut tasks = Vec::new();
        for (i, line) in text.lines().enumerate() {
            if line.trim().is_empty() {
                continue;
            }
            let task = parse_line(line).ok_or_else(|| StorageError::Corrupt {
                path: self.path.clone(),
                line: i + 1,
                content: line.to_string(),
            })?;
            tasks.push(task);
        }
        Ok(tasks)
    }

    /// 임시 파일에 다 쓴 뒤 이름을 바꾼다. 쓰는 도중에 프로그램이 죽어도
    /// 원래 파일이 반쯤 쓰인 상태로 남지 않는다.
    fn save(&mut self, tasks: &[Task]) -> Result<(), StorageError> {
        let mut out = String::new();
        for t in tasks {
            out.push_str(&t.to_string());
            out.push('\n');
        }
        let tmp = self.path.with_extension("tmp");
        fs::write(&tmp, out).map_err(|e| self.io_error(e))?;
        fs::rename(&tmp, &self.path).map_err(|e| self.io_error(e))
    }
}

// ---------------------------------------------------------------------------
// 메모리 저장소 (테스트용)
// ---------------------------------------------------------------------------

/// 디스크에 닿지 않는 저장소. 저장 횟수를 세어 테스트에서 확인할 수 있다.
#[derive(Debug, Default, Clone)]
pub struct MemoryStorage {
    pub tasks: Vec<Task>,
    pub saves: usize,
}

impl Storage for MemoryStorage {
    fn load(&self) -> Result<Vec<Task>, StorageError> {
        Ok(self.tasks.clone())
    }

    fn save(&mut self, tasks: &[Task]) -> Result<(), StorageError> {
        self.tasks = tasks.to_vec();
        self.saves += 1;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join("practical-rust-ch14");
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join(name);
        let _ = fs::remove_file(&p);
        p
    }

    #[test]
    fn line_format() {
        assert_eq!(parse_line("[ ] milk"), Some(Task::new("milk")));
        assert_eq!(parse_line("[x] 장보기 🛒"), Some(Task { text: "장보기 🛒".into(), done: true }));
        assert_eq!(parse_line("[?] milk"), None);
        assert_eq!(parse_line("[ ]milk"), None);
        assert_eq!(parse_line("[ ] "), None);
        assert_eq!(parse_line("é"), None); // must not panic on multibyte input
    }

    #[test]
    fn file_round_trip() {
        let path = temp_path("round-trip.txt");
        let mut storage = FileStorage::new(&path);
        assert_eq!(storage.load().unwrap(), Vec::new()); // missing file = empty list
        let tasks = vec![Task::new("a"), Task { text: "b c".into(), done: true }];
        storage.save(&tasks).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "[ ] a\n[x] b c\n");
        assert_eq!(FileStorage::new(&path).load().unwrap(), tasks);
        assert!(!path.with_extension("tmp").exists());
    }

    #[test]
    fn corrupt_file_reports_line() {
        let path = temp_path("corrupt.txt");
        fs::write(&path, "[ ] ok\n\nnot a task\n").unwrap();
        let err = FileStorage::new(&path).load().unwrap_err();
        match &err {
            StorageError::Corrupt { line, content, .. } => {
                assert_eq!(*line, 3);
                assert_eq!(content, "not a task");
            }
            other => panic!("unexpected error: {other}"),
        }
        assert!(err.to_string().ends_with(":3: expected `[ ] text` or `[x] text`, found \"not a task\""));
    }
}
```

`Storage` 트레이트는 메서드 두 개뿐입니다(12장의 "트레이트는 작게"). `load`는 `&self`로, `save`는 `&mut self`로 받습니다. 저장은 저장소의 상태를 바꿀 수 있는 작업이기 때문입니다. 실제로 `MemoryStorage`는 저장할 때 자기 필드를 바꿉니다. `save`를 `&self`로 설계했다면 `MemoryStorage`를 구현할 수 없었을 것입니다(14.6절 실수 1).

**`FileStorage`** 는 실제 파일에 저장합니다. 세부 사항은 14.5절에서 다룹니다.

**`MemoryStorage`** 는 디스크에 닿지 않고 벡터에 저장하며, 저장 횟수를 셉니다. 테스트는 이 저장소로 `App`을 만들어 "목록을 바꾼 명령만 저장하는가?" 같은 성질을 확인할 수 있습니다. 이런 테스트용 구현을 흔히 **테스트 더블(test double)** 또는 **가짜(fake)** 라고 부르며, 20장에서 자세히 다룹니다.

### App: 제네릭으로 저장소를 받기

**목록 14-4** 명령 실행 (`code/ch14-todo-cli/src/app.rs`)

```rust,ignore
//! 명령을 실행하고, 목록이 바뀌면 저장한다.

use crate::command::Command;
use crate::error::TodoError;
use crate::storage::{Storage, StorageError};
use crate::task::{Task, TaskNumber};

pub const HELP: &str = "\
commands:
  add <text>        add a task               (a)
  list              show all tasks           (ls)
  done <n>          mark task n as done      (d)
  undo <n>          mark task n as not done  (u)
  edit <n> <text>   change the text of task n (e)
  remove <n>        delete task n            (rm)
  clear             delete all done tasks
  help              show this help           (?)
  quit              exit                     (q)";

/// 명령 실행의 결과.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    Message(String),
    Quit,
}

/// 애플리케이션. 저장소의 종류는 타입 매개변수 `S`로 정해진다(정적 디스패치).
pub struct App<S: Storage> {
    tasks: Vec<Task>,
    storage: S,
}

impl<S: Storage> App<S> {
    /// 저장소에서 목록을 불러와 시작한다.
    pub fn open(storage: S) -> Result<Self, StorageError> {
        let tasks = storage.load()?;
        Ok(App { tasks, storage })
    }

    pub fn tasks(&self) -> &[Task] {
        &self.tasks
    }

    pub fn storage(&self) -> &S {
        &self.storage
    }

    fn task_mut(&mut self, n: TaskNumber) -> Result<&mut Task, TodoError> {
        self.tasks.get_mut(n.to_index()).ok_or(TodoError::NoSuchTask(n))
    }

    fn render_list(&self) -> String {
        if self.tasks.is_empty() {
            return String::from("(no tasks)");
        }
        let mut out = String::new();
        for (i, t) in self.tasks.iter().enumerate() {
            out.push_str(&format!("{:>3}. {t}\n", i + 1));
        }
        let done = self.tasks.iter().filter(|t| t.done).count();
        out.push_str(&format!("({done}/{} done)", self.tasks.len()));
        out
    }

    /// 명령 하나를 실행한다. 목록을 바꾼 명령은 성공한 뒤에 저장한다.
    pub fn execute(&mut self, command: Command) -> Result<Outcome, TodoError> {
        let (message, changed) = match command {
            Command::Add(text) => {
                self.tasks.push(Task::new(text));
                let n = TaskNumber::from_index(self.tasks.len() - 1);
                (format!("added {n}: {}", self.tasks.last().expect("just pushed").text), true)
            }
            Command::List => (self.render_list(), false),
            Command::Done(n) => {
                let t = self.task_mut(n)?;
                t.done = true;
                (format!("{n} is done: {}", t.text), true)
            }
            Command::Undo(n) => {
                let t = self.task_mut(n)?;
                t.done = false;
                (format!("{n} is not done: {}", t.text), true)
            }
            Command::Edit(n, text) => {
                let t = self.task_mut(n)?;
                let old = std::mem::replace(&mut t.text, text);
                (format!("{n}: '{old}' -> '{}'", t.text), true)
            }
            Command::Remove(n) => {
                if n.to_index() >= self.tasks.len() {
                    return Err(TodoError::NoSuchTask(n));
                }
                let removed = self.tasks.remove(n.to_index());
                (format!("removed: {}", removed.text), true)
            }
            Command::Clear => {
                let before = self.tasks.len();
                self.tasks.retain(|t| !t.done);
                let removed = before - self.tasks.len();
                (format!("cleared {removed} done task(s)"), removed > 0)
            }
            Command::Help => (HELP.to_string(), false),
            Command::Quit => return Ok(Outcome::Quit),
        };
        if changed {
            self.storage.save(&self.tasks)?;
        }
        Ok(Outcome::Message(message))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::command::parse_command;
    use crate::storage::MemoryStorage;

    fn run(app: &mut App<MemoryStorage>, line: &str) -> Result<Outcome, TodoError> {
        app.execute(parse_command(line)?)
    }

    fn msg(app: &mut App<MemoryStorage>, line: &str) -> String {
        match run(app, line) {
            Ok(Outcome::Message(m)) => m,
            Ok(Outcome::Quit) => String::from("<quit>"),
            Err(e) => format!("error: {e}"),
        }
    }

    #[test]
    fn session_saves_only_on_change() {
        let mut app = App::open(MemoryStorage::default()).unwrap();
        assert_eq!(msg(&mut app, "add buy milk"), "added #1: buy milk");
        assert_eq!(msg(&mut app, "add walk dog"), "added #2: walk dog");
        assert_eq!(msg(&mut app, "done 1"), "#1 is done: buy milk");
        assert_eq!(msg(&mut app, "list"), "  1. [x] buy milk\n  2. [ ] walk dog\n(1/2 done)");
        assert_eq!(msg(&mut app, "help").lines().next(), Some("commands:"));
        assert_eq!(app.storage().saves, 3); // add, add, done; list and help do not save
        assert_eq!(app.storage().tasks, app.tasks());
    }

    #[test]
    fn errors_change_nothing() {
        let mut app = App::open(MemoryStorage { tasks: vec![Task::new("a")], saves: 0 }).unwrap();
        assert_eq!(msg(&mut app, "done 5"), "error: there is no task #5");
        assert_eq!(msg(&mut app, "rm 2"), "error: there is no task #2");
        assert_eq!(msg(&mut app, "done x"), "error: `x` is not a task number");
        assert_eq!(msg(&mut app, "clear"), "cleared 0 done task(s)");
        assert_eq!(app.storage().saves, 0);
        assert_eq!(app.tasks(), [Task::new("a")]);
    }

    #[test]
    fn edit_remove_clear_quit() {
        let mut app = App::open(MemoryStorage::default()).unwrap();
        for line in ["add a", "add b", "add c", "done 1", "done 3"] {
            run(&mut app, line).unwrap();
        }
        assert_eq!(msg(&mut app, "edit 2 bee"), "#2: 'b' -> 'bee'");
        assert_eq!(msg(&mut app, "clear"), "cleared 2 done task(s)");
        assert_eq!(msg(&mut app, "rm 1"), "removed: bee");
        assert_eq!(msg(&mut app, "list"), "(no tasks)");
        assert_eq!(run(&mut app, "quit").unwrap(), Outcome::Quit);
    }
}
```

`App<S: Storage>`는 저장소의 타입을 타입 매개변수로 받습니다. 실제 프로그램은 `App<FileStorage>`, 테스트는 `App<MemoryStorage>`를 씁니다. 11장의 단형화 덕분에 두 경우 모두 간접 호출 없이 컴파일되며, 실제 프로그램에는 테스트용 코드가 전혀 들어가지 않습니다.

12장에서 배운 대로 `Box<dyn Storage>`를 필드로 두는 방법도 있습니다. 그러면 실행 중에 저장소를 고를 수 있지만, 이 프로그램은 시작할 때 저장소가 정해지므로 정적 디스패치로 충분합니다. 연습 문제 3에서 동적 디스패치 버전을 만들어 봅니다.

`execute`의 구조를 살펴봅시다.

- **`match command`가 모든 명령을 처리합니다.** `_` 갈래가 없으므로, `Command`에 변형을 추가하면 이 `match`가 컴파일 오류를 내 처리를 잊을 수 없습니다(8장, 연습 문제 1).
- **각 갈래는 `(메시지, 바뀌었는가)` 튜플을 돌려줍니다.** `match`가 끝난 뒤 한 곳에서 "바뀌었으면 저장"합니다. 저장 로직이 갈래마다 흩어지지 않고, 요구 사항 6이 한 줄로 구현됩니다. `Clear`는 실제로 지운 것이 있을 때만 `true`를 돌려줍니다.
- **`?`로 오류를 전파합니다.** `task_mut`은 `Result<&mut Task, TodoError>`를 돌려주므로 없는 번호는 `?`에서 즉시 오류가 됩니다. 오류가 나면 목록이 바뀌지 않고 저장도 일어나지 않습니다. 9장 연습 문제 3에서 말한 "실패하면 아무것도 바뀌지 않는다"는 성질입니다.
- **메시지는 저장하기 전에 만듭니다.** `Done` 갈래에서 `t`(가변 참조)로 메시지를 만든 뒤 갈래가 끝나야 `t`의 차용이 끝나고, 그 뒤에 `self.storage.save(&self.tasks)`가 `self`의 다른 필드를 빌릴 수 있습니다. 순서를 바꾸면 14.6절 실수 2의 오류가 납니다.
- **`Edit`은 `mem::replace`로 이전 내용을 꺼냅니다.** 6장 연습 문제 2와 같은 기법입니다.

`tasks()`가 `&[Task]`를 돌려주는 것도 5장과 10장의 원칙을 따른 것입니다. 바깥에서는 목록을 읽을 수만 있고, 수정은 반드시 `execute`를 거칩니다. 그래야 "바뀌면 저장한다"는 규칙이 우회되지 않습니다.

## 14.4 오류 타입 설계

이 프로그램에는 오류가 세 계층에 있습니다.

| 계층 | 타입 | 원인 | 처리 |
|---|---|---|---|
| 입력 해석 | `ParseError` | 모르는 명령, 잘못된 번호 형식 | 메시지를 보여 주고 계속 |
| 명령 실행 | `TodoError` | 없는 번호, 저장 실패 | 메시지를 보여 주고 계속 |
| 시작 | `StorageError` (+ anyhow 맥락) | 파일을 읽을 수 없음, 손상된 파일 | 메시지를 보여 주고 **종료** |

**목록 14-5** 애플리케이션 오류 (`code/ch14-todo-cli/src/error.rs`)

```rust,ignore
//! 애플리케이션 오류.

use crate::command::ParseError;
use crate::storage::StorageError;
use crate::task::TaskNumber;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum TodoError {
    #[error(transparent)]
    Parse(#[from] ParseError),
    #[error("there is no task {0}")]
    NoSuchTask(TaskNumber),
    #[error("could not save tasks")]
    Storage(#[from] StorageError),
}
```

`TodoError`는 9장의 원칙대로 `thiserror`로 정의한 열거형입니다. `#[from]`이 붙은 변형 덕분에 `execute` 안에서 `self.storage.save(...)?`의 `StorageError`가, `main`에서 `parse_command(...)`의 `ParseError`가 자동으로 `TodoError`로 바뀝니다.

`Parse` 변형의 `#[error(transparent)]`는 `ParseError`의 메시지를 그대로 보여 줍니다. 사용자에게 "parse error: unknown command" 같은 이중 표현을 보여 줄 필요가 없기 때문입니다. 반면 `Storage` 변형은 "could not save tasks"라는 자기 수준의 메시지를 두고, 원인(`StorageError`)은 `source`로 연결합니다. 9장 9.4절의 "자기 수준의 메시지는 `Display`에, 원인은 `source`에"입니다.

`StorageError`는 오류에 **맥락**을 담습니다. `Io`는 어떤 파일 경로에서 실패했는지, `Corrupt`는 몇 번째 줄의 어떤 내용이 문제인지 담습니다. 표준 라이브러리의 `io::Error`는 경로를 담지 않으므로, 이 맥락이 없으면 사용자는 "No such file or directory"라는 메시지만 보고 어떤 파일인지 알 수 없습니다.

### main: 계속할 오류와 멈출 오류

**목록 14-6** 입출력 껍질 (`code/ch14-todo-cli/src/main.rs`)

```rust,ignore
//! 할 일 관리 CLI (2): 파일에 저장되는 버전.
//!
//! 실행: cargo run -p ch14-todo-cli -- --file my-tasks.txt
//! 기본 파일: 현재 디렉터리의 todo.txt

use anyhow::{Context, Result, bail};
use ch14_todo_cli::{App, FileStorage, Outcome, parse_command};
use std::io::{self, BufRead, Write};
use std::path::PathBuf;

fn parse_args() -> Result<PathBuf> {
    let mut args = std::env::args().skip(1);
    let mut path = PathBuf::from("todo.txt");
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--file" | "-f" => {
                path = args.next().context("--file needs a path")?.into();
            }
            "--help" | "-h" => {
                println!("usage: todo [--file PATH]");
                std::process::exit(0);
            }
            other => bail!("unknown argument `{other}` (try --help)"),
        }
    }
    Ok(path)
}

fn main() -> Result<()> {
    let path = parse_args()?;
    let storage = FileStorage::new(&path);
    // Loading problems are fatal: better stop than overwrite a file we could not read.
    let mut app = App::open(storage).with_context(|| format!("failed to open {}", path.display()))?;
    println!("todo: {} task(s) in {}. Type `help` for commands.", app.tasks().len(), path.display());

    let stdin = io::stdin();
    let mut line = String::new();
    loop {
        print!("> ");
        io::stdout().flush()?;
        line.clear();
        if stdin.lock().read_line(&mut line)? == 0 {
            println!();
            break;
        }
        if line.trim().is_empty() {
            continue;
        }
        // Errors from a single command are reported, and the loop goes on.
        let result = parse_command(&line).map_err(Into::into).and_then(|cmd| app.execute(cmd));
        match result {
            Ok(Outcome::Message(m)) => println!("{m}"),
            Ok(Outcome::Quit) => break,
            Err(e) => println!("error: {:#}", anyhow::Error::from(e)),
        }
    }
    println!("bye ({} task(s) saved)", app.tasks().len());
    Ok(())
}
```

`main`은 9장의 애플리케이션 전략대로 `anyhow`를 씁니다. 두 종류의 오류를 다르게 다룹니다.

**시작할 때의 오류는 치명적입니다.** `App::open`이 실패하면 `with_context`로 "failed to open todo.txt"라는 맥락을 붙여 `main`에서 돌려줍니다. `main`이 `Err`를 돌려주면 `anyhow`는 오류 사슬을 `Caused by:`와 함께 출력하고 종료 코드 1로 끝납니다. 14.1절의 마지막 실행 예가 그 모습입니다. 손상된 파일을 만났을 때 빈 목록으로 시작해 버리면, 다음 저장에서 사용자의 데이터를 덮어쓰게 됩니다. 요구 사항 4가 "덮어쓰지 않고 종료"인 이유입니다.

**명령 하나의 오류는 보고하고 계속합니다.** 입력 루프 안에서 `parse_command(&line).map_err(Into::into).and_then(|cmd| app.execute(cmd))`는 해석과 실행을 하나의 `Result<Outcome, TodoError>`로 엮습니다. `map_err(Into::into)`는 `ParseError`를 `TodoError`로 바꿉니다(`#[from]`이 만든 `From` 구현 덕분에 `Into`가 생깁니다). 오류는 `{:#}` 형식으로 사슬 전체를 한 줄에 출력합니다. 예를 들어 저장에 실패하면 `error: could not save tasks: cannot access todo.txt: No space left on device`가 출력됩니다.

인수 처리는 표준 라이브러리만으로 했습니다. `--file` 하나뿐이라 충분하지만, 옵션이 늘어나면 6장에서 언급한 `clap` 크레이트를 쓰는 것이 좋습니다. `bail!`과 `context`로 잘못된 인수에 대한 오류도 같은 방식으로 보고합니다.

## 14.5 파일 저장과 불러오기

목록 14-3의 `FileStorage`를 자세히 봅시다.

### 읽기: 없는 파일과 손상된 파일

`load`는 세 가지 경우를 구분합니다.

- **파일이 없으면** 빈 목록을 돌려줍니다. 처음 실행할 때는 파일이 없는 것이 정상이기 때문입니다. 9장 예제 9-2처럼 `ErrorKind::NotFound`를 가드로 걸러 냅니다.
- **읽을 수 없으면**(권한 없음 등) 경로를 담은 `StorageError::Io`를 돌려줍니다.
- **형식이 맞지 않는 줄이 있으면** 줄 번호와 내용을 담은 `StorageError::Corrupt`를 돌려줍니다. 9장 연습 문제 2의 "줄 번호와 함께 보고하기"입니다.

`parse_line`은 `line.get(..3)`과 `line.get(4..)`로 자릅니다. `&line[..3]`으로 자르면 첫 글자가 여러 바이트인 줄(`"é"`)에서 문자 경계가 아닌 곳을 잘라 패닉할 수 있습니다(5장). `get`은 그 경우 `None`을 돌려주므로, 손상된 파일이 패닉을 일으키는 대신 `Corrupt` 오류가 됩니다. 파일 내용은 외부에서 온 데이터이므로 9.1절의 기준대로 어떤 내용이 와도 패닉하면 안 됩니다. 정답 파일의 테스트가 이 경우를 확인합니다.

### 쓰기: 원자적 교체

`save`는 파일에 직접 쓰지 않습니다. 먼저 `todo.tmp`라는 임시 파일에 전체 내용을 쓰고, 다 쓴 뒤에 `fs::rename`으로 원래 파일을 교체합니다.

```text
직접 쓰기:    todo.txt ──[쓰는 중 프로그램이 죽음]──▶ 반쯤 쓰인 todo.txt  ✗

임시 파일 쓰기: todo.tmp ──[다 씀]──▶ rename ──▶ todo.txt (완전한 새 내용)
              (도중에 죽으면 todo.txt는 이전 내용 그대로)          ✓
```

같은 파일 시스템 안에서의 `rename`은 대부분의 운영체제에서 **원자적(atomic)** 입니다. 다른 프로그램은 이전 파일이나 새 파일 중 하나만 볼 수 있고, 그 중간 상태를 볼 수 없습니다. 요구 사항 3을 지키는 표준적인 기법입니다. 정말로 전원이 꺼지는 상황까지 견디려면 이름을 바꾸기 전에 임시 파일을 디스크에 강제로 기록(`File::sync_all`)해야 하는데, 이 프로그램의 요구 사항에서는 생략했습니다.

### 파일 형식의 선택

파일 형식으로 JSON이나 TOML 대신 `[x] text` 형식의 일반 텍스트를 고른 이유는 세 가지입니다. 사람이 편집기로 열어 바로 읽고 고칠 수 있고(요구 사항 2), 외부 크레이트(`serde`) 없이 구현할 수 있으며, 화면 출력 형식과 같아서 `Display` 하나로 둘 다 처리할 수 있습니다. 대신 할 일 내용에 줄바꿈을 넣을 수 없다는 제약이 있습니다. 입력이 한 줄씩 들어오므로 지금은 문제가 없지만, 형식을 확장해야 한다면 `serde`와 JSON 같은 구조화된 형식을 고려할 때입니다.

## 14.6 흔한 실수와 컴파일러 메시지 읽기

이 프로젝트를 만들며 마주칠 법한 실수들입니다. 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch14-todo-cli/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 저장소 트레이트의 save를 &self로 설계 (E0594)

```rust,compile_fail
struct Task;

trait Storage {
    fn save(&self, tasks: &[Task]);
}

struct MemoryStorage { saves: usize }

impl Storage for MemoryStorage {
    fn save(&self, _tasks: &[Task]) {
        self.saves += 1;
    }
}
```

```text
error[E0594]: cannot assign to `self.saves`, which is behind a `&` reference
 --> src/lib.rs:11:9
   |
11 |         self.saves += 1;
   |         ^^^^^^^^^^^^^^^ `self` is a `&` reference, so it cannot be written to
   |
help: consider changing this to be a mutable reference in the `impl` method and the `trait` definition
   |
 4 ~     fn save(&mut self, tasks: &[Task]);
 ...
10 ~     fn save(&mut self, _tasks: &[Task]) {
   |
```

트레이트의 메서드 시그니처는 **모든 구현이 지켜야 하는 계약**입니다. 트레이트를 설계할 때 "파일 저장은 `self`를 바꾸지 않으니 `&self`면 충분하다"고 생각하기 쉽지만, 다른 구현(메모리 저장소, 캐시, 연결을 유지하는 데이터베이스 저장소)은 상태를 바꿔야 할 수 있습니다. 컴파일러의 제안처럼 트레이트 정의와 구현을 함께 `&mut self`로 바꿔야 합니다. 트레이트를 설계할 때는 현재의 구현 하나가 아니라 **있을 수 있는 구현들**을 생각해야 합니다.

### 실수 2: 할 일의 가변 참조를 쥔 채 저장 (E0499)

```rust,compile_fail
struct Task { text: String }
struct Mem;
impl Mem { fn save(&mut self, _t: &[Task]) {} }
struct App { tasks: Vec<Task>, storage: Mem }

impl App {
    fn task_mut(&mut self, i: usize) -> &mut Task { &mut self.tasks[i] }

    fn rename(&mut self, i: usize, text: String) -> String {
        let t = self.task_mut(i);
        t.text = text;
        self.storage.save(&self.tasks);
        t.text.clone()
    }
}
```

```text
error[E0499]: cannot borrow `self.storage` as mutable more than once at a time
  --> src/lib.rs:12:9
   |
10 |         let t = self.task_mut(i);
   |                 ---- first mutable borrow occurs here
11 |         t.text = text;
12 |         self.storage.save(&self.tasks);
   |         ^^^^^^^^^^^^ second mutable borrow occurs here
13 |         t.text.clone()
   |         ------ first borrow later used here
```

13장 실수 5와 같은 구조입니다. `task_mut(&mut self)`가 돌려준 참조는 생략 규칙에 따라 `self` **전체**를 가변으로 빌린 것으로 간주되므로, `t`가 살아 있는 동안 `self.storage`도 `self.tasks`도 쓸 수 없습니다. 실제 출력에는 `self.tasks`에 대한 `E0502`가 하나 더 이어집니다.

해결책은 `t`의 사용을 저장 **전에** 끝내는 것입니다. 목록 14-4의 `execute`가 각 갈래에서 메시지를 먼저 만들고 `match`가 끝난 뒤에 저장하는 이유가 이것입니다. 메서드 대신 필드에 직접 접근하는 `let t = &mut self.tasks[i];`로 바꾸는 방법도 있습니다. 그러면 컴파일러는 `self.tasks`만 빌렸다는 것을 알 수 있어서, `self.storage`를 따로 빌리는 것은 허용됩니다(필드 단위 차용). 다만 `&self.tasks`는 여전히 충돌합니다.

### 실수 3: 사용자 번호를 인덱스처럼 사용 (E0277)

```rust,ignore
use ch14_todo_cli::{Task, TaskNumber};

fn main() {
    let tasks = vec![Task::new("a")];
    let n = TaskNumber::new(1).unwrap();
    let t = tasks.get(n);
}
```

```text
error[E0277]: the type `[Task]` cannot be indexed by `TaskNumber`
 --> src/main.rs:6:23
  |
6 |     let t = tasks.get(n);
  |                   --- ^ slice indices are of type `usize` or ranges of `usize`
  |                   |
  |                   required by a bound introduced by this call
  |
help: the trait `SliceIndex<[Task]>` is not implemented for `TaskNumber`
```

이것은 실수가 아니라 **설계가 의도대로 동작하는 모습**입니다. 6장에서는 같은 실수가 조용히 엉뚱한 할 일을 지우거나 패닉으로 이어졌지만, 이제는 컴파일 오류입니다. `tasks.get(n.to_index())`로 변환을 명시해야 합니다. 뉴타입은 이렇게 "이 숫자는 무엇을 세는 숫자인가"를 컴파일러가 확인하게 해 줍니다.

### 실수 4(논리 오류): 손상된 파일을 빈 목록으로 취급

`load`에서 형식이 맞지 않는 줄을 그냥 건너뛰거나, 오류가 나면 빈 목록으로 시작하는 구현은 사용자에게 친절해 보이지만 위험합니다. 사용자가 편집기로 파일을 고치다 실수로 한 줄을 망가뜨렸다고 해 봅시다. 프로그램이 조용히 그 줄을(또는 전체를) 무시하고 시작한 뒤 할 일을 하나 추가하면, `save`가 망가진 줄을 **영영 지워 버립니다.** 데이터를 다루는 프로그램에서 오류를 "관대하게" 처리하는 것은 대개 데이터 손실로 이어집니다. 확신할 수 없을 때는 멈추고 사용자에게 알리십시오.

## 14.7 돌아보기: 설계 관점

6장의 버전과 비교해 무엇이 바뀌었는지 정리합니다.

| 6장의 한계 | 14장의 해결 | 근거가 된 장 |
|---|---|---|
| 튜플 필드에 이름이 없음 | `Task { text, done }` 구조체 | 7장 |
| 번호와 인덱스를 섞을 수 있음 | `TaskNumber` 뉴타입(`NonZeroUsize`) | 7장, 8장 |
| 명령이 문자열이라 오타가 실행 중에 드러남 | `Command` 열거형, 철저한 `match` | 8장 |
| 오류가 결과 메시지와 구분되지 않음 | `ParseError`, `StorageError`, `TodoError` 계층 | 9장 |
| 저장 기능 없음 | `Storage` 트레이트와 `FileStorage` | 9장, 12장 |
| 저장소를 바꿔 끼워 테스트할 수 없음 | `App<S: Storage>`, `MemoryStorage` | 11장, 12장 |
| 모든 코드가 한 파일 | 책임별 모듈 | 19장 예고 |

이 표의 공통점은 **규율을 타입으로 바꾼 것**입니다. 6장에서는 "변환은 한 곳에서만 한다", "명령 이름을 정확히 쓴다", "오류 메시지는 결과와 다르게 다룬다"를 프로그래머가 지켜야 했습니다. 이제 그 규칙들은 타입에 새겨져 있고, 어기면 컴파일되지 않습니다. 2부 전체의 주제가 이것이었습니다.

그 대가도 분명히 있습니다. 코드는 6장보다 길어졌고, 파일은 여섯 개가 되었으며, 처음 읽는 사람은 모듈 사이를 오가야 합니다. 이 정도 규모의 프로그램에서는 6장의 단순한 버전도 충분히 합리적인 선택입니다. 이 장의 구조가 가치를 발휘하는 것은 **프로그램이 자랄 때**입니다. 명령을 추가하면 컴파일러가 처리할 곳을 알려 주고(연습 문제 1), 저장 방식을 추가하면 트레이트 구현 하나로 끝나며(연습 문제 3), 새 기능은 `MemoryStorage`로 바로 테스트할 수 있습니다. 설계의 무게는 프로그램의 수명과 크기에 맞춰 고르십시오.

남은 개선 여지도 있습니다. 동시에 두 프로세스가 같은 파일을 쓰면 나중에 저장한 쪽이 이깁니다(파일 잠금이 필요합니다). 명령 실행 결과가 여전히 문자열이라, 웹 인터페이스를 붙이려면 `Outcome`에 구조화된 데이터를 담아야 합니다. 이런 문제들은 3부 이후의 도구로 다룰 수 있습니다.

## 요약

- 기존 프로그램의 한계를 목록으로 만들고, 각 한계를 그에 맞는 도구로 하나씩 해결했다.
- `Task` 구조체와 `Display`로 화면과 파일의 형식을 한 곳에서 정의했다.
- `TaskNumber(NonZeroUsize)` 뉴타입으로 사용자 번호와 내부 인덱스를 타입 수준에서 구분했다. 변환은 `to_index`/`from_index`에서만 일어난다.
- `parse_command`가 문자열을 `Command` 열거형으로 바꾸고, `App::execute`가 철저한 `match`로 실행한다. 해석과 실행이 분리되었다.
- `Storage` 트레이트로 저장 방식을 추상화하고, `App<S: Storage>`로 실제 파일 저장소와 테스트용 메모리 저장소를 바꿔 끼운다.
- 오류는 계층별 타입(`ParseError`, `StorageError`, `TodoError`)으로 정의하고, 최상위에서 `anyhow`로 맥락을 붙인다. 시작할 때의 오류는 종료하고, 명령 하나의 오류는 보고하고 계속한다.
- 파일은 임시 파일에 쓴 뒤 이름을 바꿔 원자적으로 교체한다. 손상된 파일은 줄 번호와 함께 보고하고 덮어쓰지 않는다.

## 퀴즈

**문제 1.** `App::execute`에서 `Command::List`와 `Command::Help`가 실행될 때 `storage.save`가 호출될까요? 그 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

**호출되지 않습니다.** 두 갈래는 `(메시지, false)`를 돌려주고, `match` 뒤의 `if changed { save }`가 `false`일 때는 저장하지 않습니다. 정답 파일의 `session_saves_only_on_change` 테스트가 `MemoryStorage`의 저장 횟수로 이를 확인합니다.

</details>

**문제 2.** 다음 중 `parse_command`가 오류를 돌려주는 입력은 무엇일까요? (모두 고르십시오.)

1. `"done 0"`
2. `"rm 3"`
3. `"edit 2"`
4. `"a\tsnack"`

<details>
<summary>정답 보기</summary>

**1번과 3번**입니다. `"0"`은 `TaskNumber`로 파싱되지 않으므로 `BadNumber`이고, `"edit 2"`는 새 내용이 없으므로 `MissingArgument("edit")`입니다. 2번은 `Remove(#3)`이 됩니다. 3번 할 일이 실제로 있는지는 실행 단계에서 확인합니다. 4번은 탭으로 구분된 `add`의 별칭이므로 `Add("snack")`이 됩니다.

</details>

**문제 3.** `FileStorage::save`가 `todo.txt`에 직접 쓰지 않고 `todo.tmp`에 쓴 뒤 이름을 바꾸는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

쓰는 도중에 프로그램이 죽거나 디스크가 가득 차도 원래 `todo.txt`가 반쯤 쓰인 상태로 남지 않게 하기 위해서입니다. 같은 파일 시스템 안의 `rename`은 원자적이므로, 파일은 항상 이전 내용이나 새 내용 중 하나입니다.

</details>

**문제 4.** `App`의 필드 `tasks`를 `pub`으로 공개하면 어떤 설계상의 문제가 생길까요?

<details>
<summary>정답 보기</summary>

바깥 코드가 `app.tasks.push(...)`처럼 `execute`를 거치지 않고 목록을 바꿀 수 있게 되어 "목록이 바뀌면 저장한다"는 규칙이 우회됩니다. 그러면 바뀐 내용이 저장되지 않는 버그가 생길 수 있습니다. 7장의 원칙대로, 지켜야 할 불변 조건이 있는 필드는 숨기고 읽기 전용 접근자(`tasks() -> &[Task]`)만 공개합니다.

</details>

**문제 5.** 프로그램을 시작할 때 `todo.txt`가 손상되어 있으면 빈 목록으로 시작하지 않고 종료하는 이유는 무엇일까요?

<details>
<summary>정답 보기</summary>

빈 목록으로 시작한 뒤 사용자가 무언가를 추가하면 `save`가 손상된 파일을 새 내용으로 덮어써, 사용자가 고칠 수 있었던 데이터가 영영 사라지기 때문입니다. 데이터를 다루는 프로그램은 확신할 수 없을 때 멈추고 알려야 합니다(14.6절 실수 4).

</details>

## 연습 문제

연습 문제 2~4의 정답 코드와 테스트는 `code/ch14-todo-cli/src/solutions.rs`에 있습니다.

### 연습 문제 1: 컴파일러와 함께 명령 추가하기

전체 개수, 완료한 개수, 남은 개수를 보여 주는 `stats` 명령을 추가하려고 합니다. `Command` 열거형에 `Stats` 변형을 먼저 추가하고 `cargo check`를 실행해 보십시오. 컴파일러가 어디를 고치라고 하나요? 그리고 컴파일러가 **알려 주지 않는** 곳은 어디인가요?

<details>
<summary>정답 보기</summary>

`Command::Stats`를 추가하면 `App::execute`의 `match command`에서 `E0004`(non-exhaustive patterns: `Command::Stats` not covered)가 납니다. 그 갈래를 추가하면 실행 부분이 완성됩니다.

```rust,ignore
Command::Stats => {
    let done = self.tasks.iter().filter(|t| t.done).count();
    (format!("total {}, done {done}, remaining {}", self.tasks.len(), self.tasks.len() - done), false)
}
```

컴파일러가 알려 주지 **않는** 곳은 `parse_command`입니다. `parse_command`는 `Command`를 `match`하는 것이 아니라 **만드는** 쪽이므로, `"stats"` 문자열을 `Command::Stats`로 바꾸는 갈래를 빠뜨려도 컴파일은 됩니다. 사용자가 `stats`를 입력하면 `Unknown` 오류가 날 뿐입니다. 도움말 문자열 `HELP`도 마찬가지입니다. 철저성 검사는 값을 **소비하는** 쪽만 지켜 줍니다. 생성하는 쪽은 테스트로 지켜야 합니다. 새 명령마다 `parse_command` 테스트를 하나씩 추가하는 습관이 이 빈틈을 메웁니다.

</details>

### 연습 문제 2: 실패하는 저장소로 오류 경로 테스트하기

`save`가 항상 "disk full" 오류를 돌려주는 `FailingStorage`를 만들고, 다음을 확인하는 테스트를 작성하십시오.

- `add` 명령이 `TodoError::Storage` 오류를 돌려준다.
- 오류 사슬 전체를 출력하면 `could not save tasks: cannot access /dev/full: disk full`이 된다.
- `list`처럼 목록을 바꾸지 않는 명령은 저장을 시도하지 않는다.

<details>
<summary>정답 보기</summary>

```rust,ignore
#[derive(Debug, Default)]
pub struct FailingStorage {
    pub attempts: usize,
}

impl Storage for FailingStorage {
    fn load(&self) -> Result<Vec<Task>, StorageError> {
        Ok(Vec::new())
    }

    fn save(&mut self, _tasks: &[Task]) -> Result<(), StorageError> {
        self.attempts += 1;
        Err(StorageError::Io {
            path: "/dev/full".into(),
            source: std::io::Error::other("disk full"),
        })
    }
}
```

디스크를 실제로 가득 채우지 않고도 저장 실패 경로를 테스트할 수 있다는 것이 트레이트로 저장소를 추상화한 가장 큰 이점입니다. 실제 파일 시스템에서는 재현하기 어려운 오류일수록 이런 가짜 구현이 유용합니다.

이 테스트는 한 가지 흥미로운 사실도 드러냅니다. 저장에 실패해도 **메모리의 목록은 이미 바뀌어 있습니다**(`add`가 `push`한 뒤 저장하므로). 다음 명령이 성공적으로 저장하면 그 변경도 함께 저장되므로 큰 문제는 아니지만, 엄격하게 하려면 저장에 실패했을 때 변경을 되돌려야 합니다. 어떻게 구현할 수 있을지 생각해 보십시오(힌트: 변경 전 목록을 복제해 두거나, 새 목록을 먼저 만들어 저장에 성공한 뒤에 교체합니다).

</details>

### 연습 문제 3: 실행 중에 저장소 고르기

명령행 옵션 `--memory`가 주어지면 파일 대신 메모리에 저장하도록 만들고 싶습니다. `App<S: Storage>`는 컴파일 시간에 `S`가 정해지므로 두 타입 중 하나를 실행 중에 고를 수 없습니다. `Box<dyn Storage>`를 돌려주는 `choose_storage(in_memory: bool, path: &str)` 함수를 만들고, `App<Box<dyn Storage>>`를 쓸 수 있게 하십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn choose_storage(in_memory: bool, path: &str) -> Box<dyn Storage> {
    if in_memory {
        Box::new(MemoryStorage::default())
    } else {
        Box::new(FileStorage::new(path))
    }
}

impl Storage for Box<dyn Storage> {
    fn load(&self) -> Result<Vec<Task>, StorageError> {
        (**self).load()
    }
    fn save(&mut self, tasks: &[Task]) -> Result<(), StorageError> {
        (**self).save(tasks)
    }
}
```

`App<S: Storage>`의 `S`에 `Box<dyn Storage>`를 넣으려면 `Box<dyn Storage>` **자체가** `Storage`를 구현해야 합니다. 그래서 상자 안의 트레이트 객체에 호출을 넘기는 구현을 추가했습니다. `(**self)`는 `&Box<dyn Storage>`를 두 번 역참조해 `dyn Storage`에 접근합니다. 이런 위임 구현은 흔한 패턴이며, 표준 라이브러리의 많은 트레이트(`Iterator`, `Read`, `Write`, `Error`)가 `Box<T>`에 대해 같은 구현을 제공합니다.

결과적으로 `App` 코드는 전혀 바꾸지 않고, 정적 디스패치(`App<FileStorage>`)와 동적 디스패치(`App<Box<dyn Storage>>`)를 모두 쓸 수 있게 되었습니다. 12장 설계 관점의 "먼저 제네릭, 필요하면 `dyn`"을 실천한 것입니다.

</details>

### 연습 문제 4 (도전): 태그 집계

할 일 내용에 `#home`, `#work`처럼 `#`으로 시작하는 단어를 태그로 붙인다고 합시다. **완료되지 않은** 할 일의 태그를 세어 많은 순서로(같으면 이름순) 돌려주는 `tag_counts(tasks: &[Task]) -> Vec<(String, usize)>`를 작성하십시오. `#` 하나만 있는 단어는 태그가 아닙니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn tag_counts(tasks: &[Task]) -> Vec<(String, usize)> {
    use std::collections::HashMap;
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for t in tasks.iter().filter(|t| !t.done) {
        for word in t.text.split_whitespace() {
            if let Some(tag) = word.strip_prefix('#').filter(|s| !s.is_empty()) {
                *counts.entry(tag).or_default() += 1;
            }
        }
    }
    let mut v: Vec<(String, usize)> = counts.into_iter().map(|(k, c)| (k.to_string(), c)).collect();
    v.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    v
}
```

10장 연습 문제 1의 단어 빈도 세기와 같은 구조입니다. 다른 점은 맵의 키가 `&str`이라는 것입니다. 태그는 할 일 텍스트의 일부이므로 집계하는 동안에는 빌려 쓰고(5장, 13장), 결과를 돌려줄 때만 `to_string()`으로 소유한 값을 만듭니다. 집계 중에 같은 태그를 만날 때마다 `String`을 할당하지 않습니다.

`strip_prefix('#')`는 `#`으로 시작하면 나머지를 `Some`으로, 아니면 `None`을 돌려주고, `filter`로 빈 태그를 걸러 냅니다(8장의 `Option` 조합기).

이 기능을 명령으로 만들려면 `Command::Tags`를 추가하고 연습 문제 1의 과정을 따르면 됩니다. 이 함수가 `App`이 아니라 `&[Task]`를 받도록 만든 것도 의도적입니다. 데이터만 받는 함수는 `App`이나 저장소 없이 바로 테스트할 수 있습니다.

</details>

## 더 읽을거리

- 『The Rust Programming Language』 12장 "An I/O Project": 같은 단계의 지식으로 `grep`과 비슷한 도구를 만드는 과정. 이 장과 비교하며 읽으면 좋습니다.
- Dan Luu, "Files are hard": 파일을 "안전하게" 쓰는 것이 왜 생각보다 훨씬 어려운지 다룬 글. 14.5절의 원자적 교체가 어디까지 보장하고 어디부터 보장하지 않는지 알 수 있습니다.
- `clap`과 `serde`의 문서: 인수 처리와 구조화된 파일 형식이 필요해질 때 가장 먼저 찾게 될 크레이트입니다.

2부를 마쳤습니다. 이제 여러분은 Rust의 타입 시스템으로 데이터와 동작을 설계하고, 실패를 다루고, 코드를 일반화할 수 있습니다. 3부에서는 클로저와 이터레이터로 더 간결하고 표현력 있는 코드를 쓰는 법, 스마트 포인터로 공유 소유를 다루는 법, 그리고 스레드로 동시성을 다루는 법을 배웁니다. 그 끝에서 멀티스레드 웹 서버를 만듭니다.
