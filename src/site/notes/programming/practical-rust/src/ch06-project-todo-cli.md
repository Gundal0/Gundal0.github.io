---
{"dg-publish":true,"permalink":"/programming/practical-rust/src/ch06-project-todo-cli/","dg-note-properties":{}}
---


# 6장 프로젝트: 할 일 관리 CLI (1) 기본 기능

> **학습 목표**
>
> 이 장을 마치면 다음을 할 수 있습니다.
>
> - 요구 사항을 정리하고, 입출력과 로직을 분리하는 구조로 작은 프로그램을 설계할 수 있다.
> - 명령행 인수와 표준 입력을 읽는 대화형 프로그램을 작성할 수 있다.
> - 프로그램의 각 데이터를 누가 소유하고 누가 빌리는지 결정하고, 그 결정을 코드로 표현할 수 있다.
> - 사용자 입력의 오류를 패닉 없이 처리할 수 있다.
> - 입출력 없이 로직을 테스트하는 방법을 쓸 수 있다.

1부의 마지막 장입니다. 지금까지 배운 것, 즉 Cargo, 변수와 타입, 함수와 제어 흐름, 소유권과 차용만으로 실제로 쓸 수 있는 프로그램을 만들어 봅니다. 주제는 할 일 관리 프로그램입니다. 단순한 주제지만, 사용자 입력을 받아 데이터를 저장하고 수정하고 삭제하는 모든 프로그램의 기본 구조가 들어 있습니다.

이 프로젝트는 2부의 14장에서 다시 이어집니다. 14장에서는 구조체, 열거형, 트레이트, 오류 처리를 써서 이 프로그램을 다시 설계하고 파일 저장 기능을 더합니다. 그러니 이 장의 코드가 "아직 배우지 않은 도구 없이 최선을 다한 버전"이라는 점을 기억하며 읽으십시오. 몇몇 곳에서는 다음 장들에서 배울 문법을 맛보기로 쓰며, 그때마다 표시해 두었습니다.

## 6.1 요구 사항과 설계

### 요구 사항

만들 프로그램 `todo`는 다음과 같이 동작합니다.

1. 실행하면 프롬프트(`>`)를 보여 주고, 사용자가 명령을 한 줄씩 입력한다.
2. 명령은 `add <내용>`, `list`, `done <번호>`, `undo <번호>`, `remove <번호>`, `clear`(완료된 항목 일괄 삭제), `help`, `quit`이다.
3. 번호는 사용자에게 1부터 보여 준다.
4. 명령행 인수로 할 일을 넘기면 시작할 때 목록에 넣는다.
5. 잘못된 명령이나 번호는 오류 메시지를 보여 주고 계속 진행한다. **어떤 입력에도 패닉하지 않는다.**
6. 입력이 끝나면(Ctrl-D, 또는 파이프의 끝) 정상 종료한다.
7. 한글과 이모지를 포함한 모든 텍스트를 올바르게 다룬다.

파일 저장은 이번 버전의 요구 사항에서 뺐습니다. 파일 입출력에는 실패할 수 있는 작업이 많아 9장의 오류 처리를 배운 뒤에 다루는 것이 좋기 때문입니다.

### 완성된 모습

설계에 들어가기 전에 완성된 프로그램의 실행 모습을 먼저 보겠습니다. 입력을 파이프로 넘겨 실행한 결과입니다.

```text
$ printf 'help\nadd buy milk\nadd 장보기 🛒\nlist\ndone 1\ndone 7\nlist\nremove 2\nfly\nlist\nquit\n' \
    | cargo run -q -p ch06-todo-cli -- "read chapter 6"
todo: 1 task(s) loaded. Type `help` for commands.
> commands:
  add <text>     add a task
  list           show all tasks
  done <n>       mark task n as done
  undo <n>       mark task n as not done
  remove <n>     delete task n
  clear          delete all done tasks
  help           show this help
  quit           exit
> added #2: buy milk
> added #3: 장보기 🛒
> 1. [ ] read chapter 6
2. [ ] buy milk
3. [ ] 장보기 🛒
(0/3 done)
> #1 is done: read chapter 6
> no task numbered '7'
> 1. [x] read chapter 6
2. [ ] buy milk
3. [ ] 장보기 🛒
(1/3 done)
> removed: buy milk
> unknown command: fly (type `help`)
> 1. [x] read chapter 6
2. [ ] 장보기 🛒
(1/2 done)
> bye (2 task(s) left)
```

파이프로 입력을 넘겼기 때문에 사용자가 친 명령은 화면에 보이지 않고 프롬프트 뒤에 바로 결과가 이어집니다. 직접 실행해서 입력하면 명령과 결과가 번갈아 보입니다.

### 구조: 입출력과 로직을 나눈다

이 프로그램에서 가장 중요한 설계 결정은 **입출력(I/O)과 로직을 분리하는 것**입니다.

```text
┌──────────────────────── main.rs (입출력) ───────────────────────┐
│  명령행 인수 읽기 → 초기 목록                                        │
│  loop {                                                       │
│     프롬프트 출력, 한 줄 읽기  ──── &str ────┐                       │
│                                           ▼                   │
│     결과 출력 ◀──── String ──── ┌──────── lib.rs (로직) ──────────┐│
│  }                            │  execute(line, &mut tasks)     ││
│                               │    → 명령 해석, 목록 수정,         ││
│                               │      결과 문자열 생성              ││
│                               └────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

`lib.rs`의 `execute` 함수는 명령 한 줄(`&str`)과 할 일 목록(`&mut Vec<Task>`)을 받아, 목록을 수정하고 사용자에게 보여 줄 결과를 `String`으로 돌려줍니다. **`execute`는 직접 출력하지도, 입력을 읽지도 않습니다.** 입출력은 모두 `main.rs`가 맡습니다.

이렇게 나누면 다음 이점이 있습니다.

- **테스트할 수 있습니다.** `execute`는 문자열을 받아 문자열을 돌려주는 함수이므로, 키보드 없이 `assert_eq!`로 검증할 수 있습니다. 이 장의 모든 동작은 단위 테스트로 확인됩니다.
- **입출력 방식을 바꾸기 쉽습니다.** 나중에 명령행 인수 방식, 웹 서버, GUI로 바꾸더라도 `execute`는 그대로 쓸 수 있습니다.
- **소유권이 단순해집니다.** 입력 버퍼는 `main`이 소유하고, `execute`는 그것을 빌려 읽기만 합니다.

Cargo 패키지 하나에 `src/lib.rs`(라이브러리 크레이트)와 `src/main.rs`(바이너리 크레이트)를 함께 둘 수 있습니다. `main.rs`는 `use ch06_todo_cli::execute;`로 라이브러리의 공개 함수를 가져다 씁니다. 패키지 이름의 하이픈(`-`)은 크레이트 이름에서 밑줄(`_`)로 바뀝니다. `Cargo.toml`의 `[[bin]]` 절은 실행 파일 이름을 `todo`로 정합니다. 이 구조는 19장에서 자세히 다룹니다.

### 데이터 표현

할 일 하나는 내용(문자열)과 완료 여부(`bool`)로 이루어집니다. 아직 구조체를 배우지 않았으므로 튜플로 표현하고, 타입 별칭(type alias)으로 이름을 붙입니다.

```rust,ignore
pub type Task = (String, bool);
```

`type`은 기존 타입에 새 이름을 붙일 뿐 새 타입을 만들지는 않습니다. `Task`와 `(String, bool)`은 완전히 같은 타입입니다. 그래도 `Vec<Task>`가 `Vec<(String, bool)>`보다 의도를 잘 드러냅니다. 7장에서 이 별칭을 진짜 구조체로 바꿉니다.

내용을 `&str`이 아니라 `String`으로 저장한다는 결정이 이 프로젝트의 핵심 설계 포인트입니다. 6.4절에서 자세히 다룹니다.

## 6.2 명령행 인수와 입력 루프

먼저 입출력을 맡는 `main.rs`를 봅시다.

**목록 6-1** 입출력 부분 (`code/ch06-todo-cli/src/main.rs`)

```rust,ignore
//! 할 일 관리 CLI의 입출력 부분.
//!
//! 실행: cargo run -p ch06-todo-cli -- "first task" "second task"
//! 비대화식 실행: printf 'add milk\nlist\nquit\n' | cargo run -q -p ch06-todo-cli

use ch06_todo_cli::{Task, execute};
use std::io::{self, Write};

fn main() {
    // Command-line arguments become the initial tasks. The first argument is the program path.
    let mut tasks: Vec<Task> = Vec::new();
    for arg in std::env::args().skip(1) {
        tasks.push((arg, false)); // `arg` is an owned String: move it straight in
    }
    println!("todo: {} task(s) loaded. Type `help` for commands.", tasks.len());

    // One buffer, reused for every line.
    let mut line = String::new();
    loop {
        print!("> ");
        io::stdout().flush().expect("failed to flush stdout");

        line.clear();
        let bytes_read = io::stdin().read_line(&mut line).expect("failed to read stdin");
        if bytes_read == 0 {
            println!();
            break; // end of input (Ctrl-D, or the end of a pipe)
        }

        let input = line.trim(); // borrows `line` until its last use below
        if input.is_empty() {
            continue;
        }
        if input == "quit" || input == "exit" {
            break;
        }
        println!("{}", execute(input, &mut tasks));
    }
    println!("bye ({} task(s) left)", tasks.len());
}
```

### 명령행 인수

`std::env::args()`는 명령행 인수를 차례로 돌려주는 이터레이터입니다. 첫 번째 원소는 프로그램 자신의 경로이므로 `.skip(1)`로 건너뜁니다. 각 원소는 소유한 `String`이므로 복사 없이 목록에 그대로 **이동**할 수 있습니다. `cargo run`으로 실행할 때는 `--` 뒤에 쓴 값이 프로그램의 인수가 됩니다. `--` 앞의 인수는 Cargo 자신이 받습니다.

> **참고**: `env::args()`는 인수에 유효하지 않은 유니코드가 있으면 패닉합니다. 파일 경로처럼 임의의 바이트가 올 수 있는 인수를 다루려면 `env::args_os()`를 씁니다. 실제 명령행 도구는 대개 `clap` 크레이트로 인수를 처리하며, 도움말과 오류 메시지까지 자동으로 만들어 줍니다.

### 입력 루프

입력 루프는 1장의 예제 1-3을 반복문으로 감싼 형태지만, 몇 가지 세부 사항이 다릅니다.

**프롬프트를 즉시 출력한다.** `print!`은 줄바꿈이 없어서, 표준 출력의 버퍼에 머물다가 나중에 한꺼번에 출력될 수 있습니다. 그러면 사용자가 입력해야 할 때 프롬프트가 보이지 않습니다. `io::stdout().flush()`로 버퍼를 비워 즉시 출력합니다. `flush`를 쓰려면 `std::io::Write` 트레이트를 가져와야(`use`) 합니다. 트레이트의 메서드는 트레이트가 범위 안에 있을 때만 호출할 수 있기 때문인데, 이 규칙은 12장에서 설명합니다.

**버퍼 하나를 재사용한다.** 반복마다 새 `String`을 만드는 대신, 반복문 밖에서 `line`을 하나 만들고 매번 `line.clear()`로 비웁니다. `clear`는 내용만 지우고 할당된 용량은 유지하므로, 첫 몇 줄을 읽은 뒤에는 할당이 더 이상 일어나지 않습니다. `read_line`은 기존 내용 **뒤에 덧붙이므로** `clear`를 빠뜨리면 이전 입력이 계속 쌓이는 버그가 생깁니다.

**입력의 끝을 감지한다.** `read_line`은 읽은 바이트 수를 돌려주며, 0이면 입력이 끝났다는 뜻입니다. 이 검사가 없으면 파이프로 입력을 넘겼을 때 입력이 끝난 뒤에도 빈 문자열을 계속 읽으며 무한 반복에 빠집니다. 요구 사항 6을 지키는 부분입니다.

**차용의 범위.** `let input = line.trim();`의 `input`은 `line`을 빌린 슬라이스입니다. 이 차용은 `execute(input, &mut tasks)`에서 마지막으로 쓰인 뒤 끝나므로, 다음 반복의 `line.clear()`가 `line`을 가변으로 빌릴 수 있습니다. 5장의 NLL이 실제 코드에서 동작하는 모습입니다. 만약 `input`을 반복문 밖의 변수에 저장해 두려 했다면 다음 반복의 `clear`에서 차용 충돌이 났을 것입니다(6.6절 실수 1).

`quit`과 빈 줄은 `main`에서 직접 처리합니다. `quit`은 반복문의 제어 흐름을 바꾸는 명령이므로 문자열만 돌려주는 `execute`가 처리할 수 없기 때문입니다.

## 6.3 명령 해석과 실행

이제 로직을 맡는 `lib.rs`를 봅시다. 단위 테스트까지 포함한 전체 코드입니다.

**목록 6-2** 로직 부분 (`code/ch06-todo-cli/src/lib.rs`)

```rust,ignore
//! # 6장 프로젝트: 할 일 관리 CLI (1)
//!
//! 명령 한 줄을 받아 할 일 목록을 바꾸고 출력할 문자열을 돌려주는 로직.
//! 입출력(main.rs)과 분리되어 있어 단위 테스트로 검증할 수 있다.

pub mod mistakes;
pub mod solutions;

/// 할 일 하나: (내용, 완료 여부). 7장에서 구조체로 바꾼다.
pub type Task = (String, bool);

/// 도움말 문자열.
pub const HELP: &str = "\
commands:
  add <text>     add a task
  list           show all tasks
  done <n>       mark task n as done
  undo <n>       mark task n as not done
  remove <n>     delete task n
  clear          delete all done tasks
  help           show this help
  quit           exit";

/// 명령 한 줄을 실행하고, 사용자에게 보여 줄 결과를 돌려준다.
pub fn execute(line: &str, tasks: &mut Vec<Task>) -> String {
    let (command, arg) = split_command(line);
    if command == "add" {
        add(tasks, arg)
    } else if command == "list" {
        list(tasks)
    } else if command == "done" {
        set_done(tasks, arg, true)
    } else if command == "undo" {
        set_done(tasks, arg, false)
    } else if command == "remove" {
        remove(tasks, arg)
    } else if command == "clear" {
        clear_done(tasks)
    } else if command == "help" {
        HELP.to_string()
    } else {
        format!("unknown command: {command} (type `help`)")
    }
}

/// "add buy milk" -> ("add", "buy milk"). 결과는 모두 `line`의 슬라이스다.
pub fn split_command(line: &str) -> (&str, &str) {
    let line = line.trim();
    let (command, arg) = line.split_once(' ').unwrap_or((line, ""));
    (command, arg.trim())
}

/// 사용자가 입력한 1부터 시작하는 번호를 0부터 시작하는 인덱스로 바꾼다.
/// 숫자가 아니거나 범위를 벗어나면 None.
pub fn parse_number(arg: &str, len: usize) -> Option<usize> {
    let n: usize = arg.parse().ok()?;
    if n >= 1 && n <= len { Some(n - 1) } else { None }
}

fn add(tasks: &mut Vec<Task>, text: &str) -> String {
    if text.is_empty() {
        return String::from("usage: add <text>");
    }
    // `text` borrows from the input line, which the caller reuses.
    // The list must own its data, so we copy the text into a new String.
    tasks.push((text.to_string(), false));
    format!("added #{}: {text}", tasks.len())
}

fn list(tasks: &[Task]) -> String {
    if tasks.is_empty() {
        return String::from("(no tasks)");
    }
    let mut out = String::new();
    let mut done_count = 0;
    for (i, (text, done)) in tasks.iter().enumerate() {
        let mark = if *done { 'x' } else { ' ' };
        out.push_str(&format!("{}. [{mark}] {text}\n", i + 1));
        if *done {
            done_count += 1;
        }
    }
    out.push_str(&format!("({done_count}/{} done)", tasks.len()));
    out
}

fn set_done(tasks: &mut [Task], arg: &str, value: bool) -> String {
    let Some(i) = parse_number(arg, tasks.len()) else {
        return format!("no task numbered '{arg}'");
    };
    let task = &mut tasks[i];
    task.1 = value;
    let verb = if value { "done" } else { "not done" };
    format!("#{} is {verb}: {}", i + 1, task.0)
}

fn remove(tasks: &mut Vec<Task>, arg: &str) -> String {
    let Some(i) = parse_number(arg, tasks.len()) else {
        return format!("no task numbered '{arg}'");
    };
    // `remove` moves the task out of the vector: we now own its String.
    let (text, _) = tasks.remove(i);
    format!("removed: {text}")
}

fn clear_done(tasks: &mut Vec<Task>) -> String {
    let before = tasks.len();
    tasks.retain(|(_, done)| !*done);
    format!("cleared {} done task(s)", before - tasks.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(tasks: &mut Vec<Task>, lines: &[&str]) -> Vec<String> {
        let mut outputs = Vec::new();
        for line in lines {
            outputs.push(execute(line, tasks));
        }
        outputs
    }

    #[test]
    fn split_command_variants() {
        assert_eq!(split_command("add buy milk"), ("add", "buy milk"));
        assert_eq!(split_command("  list  "), ("list", ""));
        assert_eq!(split_command("add    spaced   "), ("add", "spaced"));
    }

    #[test]
    fn parse_number_bounds() {
        assert_eq!(parse_number("1", 3), Some(0));
        assert_eq!(parse_number("3", 3), Some(2));
        assert_eq!(parse_number("0", 3), None);
        assert_eq!(parse_number("4", 3), None);
        assert_eq!(parse_number("-1", 3), None);
        assert_eq!(parse_number("two", 3), None);
    }

    #[test]
    fn full_session() {
        let mut tasks = Vec::new();
        let out = run(
            &mut tasks,
            &["add buy milk", "add walk dog", "done 1", "list", "remove 2", "list"],
        );
        assert_eq!(out[0], "added #1: buy milk");
        assert_eq!(out[2], "#1 is done: buy milk");
        assert_eq!(out[3], "1. [x] buy milk\n2. [ ] walk dog\n(1/2 done)");
        assert_eq!(out[4], "removed: walk dog");
        assert_eq!(out[5], "1. [x] buy milk\n(1/1 done)");
    }

    #[test]
    fn errors_are_reported_not_panicked() {
        let mut tasks = Vec::new();
        let out = run(&mut tasks, &["add", "done 1", "remove x", "fly"]);
        assert_eq!(out[0], "usage: add <text>");
        assert_eq!(out[1], "no task numbered '1'");
        assert_eq!(out[2], "no task numbered 'x'");
        assert_eq!(out[3], "unknown command: fly (type `help`)");
        assert!(tasks.is_empty());
    }

    #[test]
    fn clear_removes_only_done_tasks() {
        let mut tasks = Vec::new();
        run(&mut tasks, &["add a", "add b", "add c", "done 1", "done 3"]);
        assert_eq!(execute("clear", &mut tasks), "cleared 2 done task(s)");
        assert_eq!(tasks, [(String::from("b"), false)]);
        assert_eq!(execute("undo 1", &mut tasks), "#1 is not done: b");
    }

    #[test]
    fn unicode_text_is_kept_intact() {
        let mut tasks = Vec::new();
        assert_eq!(execute("add 장보기 🛒", &mut tasks), "added #1: 장보기 🛒");
    }
}
```

함수별로 살펴봅니다.

### split_command: 빌린 입력을 빌린 조각으로 나누기

`split_command`는 `"add buy milk"`를 `("add", "buy milk")`로 나눕니다. `split_once(' ')`는 첫 번째 공백에서 문자열을 둘로 나눠 `Some((앞, 뒤))`를 돌려주고, 공백이 없으면 `None`을 돌려줍니다. `unwrap_or((line, ""))`는 `None`일 때 쓸 값을 정합니다. 즉 `list`처럼 인수가 없는 명령이면 전체가 명령이고 인수는 빈 문자열입니다. `Option`과 그 메서드는 8장에서 자세히 다룹니다.

반환 타입 `(&str, &str)`에 주목하십시오. 두 결과는 모두 **입력 `line`의 일부를 가리키는 슬라이스**입니다. 새 문자열은 하나도 할당되지 않습니다. 컴파일러는 반환된 슬라이스가 `line`에서 빌린 것임을 알고 있으므로(5.5절의 규칙), 호출한 쪽에서 `line`이 살아 있는 동안만 결과를 쓰도록 검사합니다.

### parse_number: 실패할 수 있는 변환

사용자가 입력한 번호를 인덱스로 바꾸는 일은 여러 이유로 실패할 수 있습니다. 숫자가 아닐 수도 있고(`"two"`), 음수일 수도 있고(`"-1"`), 범위를 벗어날 수도 있습니다(`"0"`, `"7"`). `parse_number`는 이 모든 경우를 `None`으로, 성공을 `Some(인덱스)`로 표현합니다.

```rust,ignore
pub fn parse_number(arg: &str, len: usize) -> Option<usize> {
    let n: usize = arg.parse().ok()?;
    if n >= 1 && n <= len { Some(n - 1) } else { None }
}
```

`arg.parse()`는 `Result`를 돌려주고, `.ok()`는 그것을 `Option`으로 바꾸며, `?`는 `None`이면 함수에서 즉시 `None`을 돌려줍니다(2장 연습 문제 3에서 본 형태입니다). 타입을 `usize`로 정했으므로 `"-1"`은 파싱 단계에서 실패합니다. 음수 검사를 따로 할 필요가 없습니다. 타입이 제약을 표현한 예입니다.

사용자에게 보이는 번호(1부터)와 내부 인덱스(0부터)의 변환을 이 함수 한 곳에 모은 것도 중요합니다. 변환이 여러 곳에 흩어져 있으면 그중 하나에서 1을 더하거나 빼는 것을 잊는 실수가 생기기 쉽습니다.

### let-else: 실패하면 일찍 돌아가기

`set_done`과 `remove`는 `parse_number`의 결과를 다음과 같이 씁니다.

```rust,ignore
let Some(i) = parse_number(arg, tasks.len()) else {
    return format!("no task numbered '{arg}'");
};
```

이것은 8장에서 배울 **let-else** 문법입니다. 오른쪽 값이 `Some(i)` 패턴에 맞으면 `i`에 값을 묶고 다음 줄로 진행하고, 맞지 않으면(`None`이면) `else` 블록을 실행합니다. `else` 블록은 반드시 함수를 빠져나가야(`return`, `break`, `continue`, 패닉) 합니다. 3장에서 말한 가드 절을 `Option`에 맞게 쓴 형태로, 예외적인 경우를 먼저 처리하고 정상 경로를 들여쓰기 없이 이어 쓸 수 있게 해 줍니다.

이 구조 덕분에 요구 사항 5가 지켜집니다. 잘못된 번호는 `tasks[i]`에 도달하기 전에 걸러지므로, 인덱스 범위를 벗어난 패닉이 일어날 수 없습니다.

### execute: 명령에 따라 나누기

`execute`는 명령 이름을 `if`/`else if`로 비교해 알맞은 함수를 부릅니다. 각 갈래가 `String`을 돌려주는 표현식이므로, `if` 표현식 전체가 함수의 반환값이 됩니다(3장). 8장에서는 이 긴 `else if` 사슬을 `match`로, 14장에서는 명령 자체를 열거형으로 바꿉니다.

명령을 실행하는 각 함수의 매개변수 타입을 보면, 5.8절의 원칙이 그대로 적용되어 있습니다.

| 함수 | 목록 매개변수 | 이유 |
|---|---|---|
| `list` | `&[Task]` | 읽기만 한다. 가장 일반적인 타입인 슬라이스로 받는다 |
| `set_done` | `&mut [Task]` | 원소를 수정하지만 길이는 바꾸지 않는다 |
| `add`, `remove`, `clear_done` | `&mut Vec<Task>` | 원소를 추가하거나 삭제해 길이를 바꾼다 |

`execute`는 `&mut Vec<Task>`를 받아 각 함수에 넘기는데, `list(tasks)`처럼 넘기면 `&mut Vec<Task>`가 `&[Task]`로 자동 변환됩니다. 함수가 필요한 것보다 더 많은 권한을 받지 않게 하면, 시그니처만 보고도 그 함수가 목록에 무엇을 할 수 있는지 알 수 있습니다.

### 나머지 함수들

`list`의 `for (i, (text, done)) in tasks.iter().enumerate()`는 인덱스와 원소를 함께 순회하면서 원소인 튜플의 참조를 바로 구조 분해합니다. 원소가 `&(String, bool)`이므로 `text`는 `&String`, `done`은 `&bool`이 되고, 그래서 `*done`으로 역참조해 씁니다. `out.push_str(&format!(...))`은 줄마다 임시 문자열을 만들어 덧붙이는데, 10장에서 `write!` 매크로로 임시 문자열 없이 쓰는 방법을 배웁니다.

`clear_done`은 `retain` 메서드를 씁니다. `retain`은 조건을 만족하는 원소만 남기고 나머지를 제거합니다. `|(_, done)| !*done`은 15장에서 배울 **클로저(closure)**, 즉 이름 없는 함수입니다. "원소를 받아 완료되지 않았으면 `true`를 돌려준다"는 뜻입니다.

## 6.4 소유권과 차용으로 데이터 다루기

이 프로그램에서 각 데이터를 누가 소유하는지 정리해 봅시다.

| 데이터 | 소유자 | 빌려 쓰는 곳 |
|---|---|---|
| 할 일 목록 `Vec<Task>` | `main`의 `tasks` | `execute`와 각 명령 함수(`&mut`, `&`) |
| 입력 버퍼 `String` | `main`의 `line` | `trim`, `split_command`가 만든 슬라이스들 |
| 할 일의 내용 `String` | 목록 안의 각 `Task` | `list`가 출력할 때 |
| 결과 메시지 `String` | `execute`가 만들어 `main`에 이동 | `println!` |

### 왜 내용을 String으로 저장하는가

`add`는 `text.to_string()`으로 입력의 슬라이스를 **복사해** 새 `String`을 만든 뒤 목록에 넣습니다. 슬라이스 `&str`를 그대로 저장하면 복사를 피할 수 있지 않을까요?

그럴 수 없습니다. `text`는 `main`의 입력 버퍼 `line`을 빌린 것인데, `line`은 다음 반복에서 `clear()`로 지워지고 새 입력으로 채워집니다. 목록이 `line`의 슬라이스를 보관하고 있다면, 그 슬라이스는 지워지고 덮어써진 데이터를 가리키게 됩니다. 차용 검사기는 이것을 정확히 잡아냅니다(6.6절 실수 1).

이것이 **소유권 경계**의 전형적인 예입니다. 목록은 입력 버퍼보다 오래 살아야 하므로, 버퍼의 데이터를 빌려서는 안 되고 **자기 소유의 사본**을 가져야 합니다. 일반화하면 다음과 같습니다.

> 데이터를 컬렉션에 오래 보관하려면, 그 컬렉션이 데이터를 소유해야 한다.

반대로 명령행 인수는 처음부터 소유한 `String`으로 받으므로 `tasks.push((arg, false))`로 복사 없이 이동했습니다. 소유한 값은 넘겨주고, 빌린 값은 필요할 때만 복사하는 것입니다.

### 꺼낸 값은 소유한다

`remove`는 `tasks.remove(i)`로 할 일을 목록에서 **꺼냅니다**. 반환값은 소유한 `Task`이므로, `let (text, _) = tasks.remove(i);`로 구조 분해하면 `text`는 소유한 `String`이 됩니다. 이 문자열은 결과 메시지를 만든 뒤 함수가 끝날 때 해제됩니다. 4.8절에서 본 "컬렉션에서 꺼내면서 구조를 정리하는" 메서드의 실제 사용 예입니다.

연습 문제 4에서는 삭제한 할 일을 버리지 않고 휴지통 벡터로 **이동**시켜 나중에 되살리는 기능을 만듭니다. 꺼낸 값을 소유하고 있으니 다른 컬렉션으로 옮기는 데 복사가 필요 없습니다.

### 메시지는 새로 만들어 돌려준다

`execute`는 결과를 `String`으로 돌려줍니다. `&str`을 돌려줄 수 없는 이유는 5장 실수 7과 같습니다. 메시지는 함수 안에서 `format!`으로 새로 만든 값이므로, 소유권을 호출한 쪽에 넘겨야 합니다. 예외는 `help`인데, 도움말은 상수 `HELP`(`&'static str`)이므로 참조로 돌려줄 수도 있었지만, 모든 갈래의 타입을 맞추기 위해 `to_string()`으로 복사했습니다. 이 작은 비효율이 신경 쓰인다면 10장에서 배울 `Cow`라는 타입으로 해결할 수 있습니다.

## 6.5 테스트

로직을 `lib.rs`로 분리한 덕분에 모든 동작을 테스트할 수 있습니다. 목록 6-2의 `#[cfg(test)] mod tests` 블록에 있는 함수들이 테스트입니다. `#[test]`가 붙은 함수는 `cargo test`가 실행하며, 함수 안의 `assert_eq!`가 실패하면 테스트가 실패합니다. 테스트의 자세한 문법과 구성은 20장에서 다루지만, 지금 형태만으로도 충분히 유용합니다.

```bash
cargo test -p ch06-todo-cli
```

테스트의 구성을 보면 요구 사항과 대응합니다.

- `full_session`: 여러 명령을 차례로 실행하며 정상 경로를 확인합니다(요구 사항 1~3).
- `errors_are_reported_not_panicked`: 잘못된 입력에 오류 메시지를 돌려주고 목록이 바뀌지 않는지 확인합니다(요구 사항 5).
- `parse_number_bounds`: 0, 범위 밖, 음수, 숫자가 아닌 문자열 같은 경계 값을 확인합니다.
- `unicode_text_is_kept_intact`: 한글과 이모지를 확인합니다(요구 사항 7).

테스트 도우미 함수 `run`은 명령 목록을 받아 결과 목록을 돌려줍니다. 테스트를 "입력 → 기대 출력"의 표처럼 읽을 수 있게 해 줍니다. 입출력이 분리되어 있지 않았다면 이런 테스트는 표준 입력을 흉내 내는 복잡한 장치 없이는 불가능했을 것입니다.

## 6.6 흔한 실수와 컴파일러 메시지 읽기

이 프로젝트를 만들다 보면 마주칠 법한 실수들입니다. 오류 메시지는 Rust 1.97의 실제 출력이며, `code/ch06-todo-cli/src/mistakes.rs`의 문서 테스트로 검증됩니다.

### 실수 1: 재사용하는 버퍼의 슬라이스를 목록에 저장 (E0502)

6.4절의 설계 결정을 반대로 하면 어떻게 되는지 보여 주는 코드입니다. 입력 루프를 단순화해, 버퍼를 재사용하면서 슬라이스를 목록에 저장합니다.

```rust,compile_fail
fn main() {
    let mut tasks: Vec<&str> = Vec::new();
    let mut line = String::new();
    for input in ["add milk", "add eggs"] {
        line.clear();
        line.push_str(input);
        let text = &line[4..];
        tasks.push(text);
    }
    println!("{tasks:?}");
}
```

```text
error[E0502]: cannot borrow `line` as mutable because it is also borrowed as immutable
 --> src/main.rs:5:9
  |
5 |         line.clear();
  |         ^^^^^^^^^^^^ mutable borrow occurs here
6 |         line.push_str(input);
7 |         let text = &line[4..];
  |                     ---- immutable borrow occurs here
8 |         tasks.push(text);
  |         ----- immutable borrow later used here
```

메시지의 줄 번호 순서가 거꾸로인 것처럼 보이는 데 주목하십시오. 7번 줄의 공유 차용이 5번 줄의 가변 차용과 충돌한다고 합니다. 반복문이기 때문입니다. **첫 번째 반복**의 7번 줄에서 만든 차용이 `tasks`에 저장되어 살아 있는 채로, **두 번째 반복**의 5번 줄에서 `line.clear()`가 실행됩니다. 컴파일러는 반복문을 여러 번 도는 경우까지 추적합니다. 실제 출력에는 `push_str`에 대한 같은 오류가 하나 더 이어집니다.

해결책은 6.4절에서 본 대로, 목록이 데이터를 소유하게 하는 것입니다. `Vec<String>`으로 바꾸고 `tasks.push(text.to_string())`으로 저장합니다.

### 실수 2: 반복하면서 목록에서 삭제 (E0502)

`clear` 명령을 `retain` 없이 직접 구현하려고 하면 다음 코드를 쓰기 쉽습니다.

```rust,compile_fail
fn main() {
    let mut tasks = vec![(String::from("a"), true), (String::from("b"), false)];
    for (i, (_, done)) in tasks.iter().enumerate() {
        if *done {
            tasks.remove(i);
        }
    }
}
```

```text
error[E0502]: cannot borrow `tasks` as mutable because it is also borrowed as immutable
 --> src/main.rs:5:13
  |
3 |     for (i, (_, done)) in tasks.iter().enumerate() {
  |                           ------------------------
  |                           |
  |                           immutable borrow occurs here
  |                           immutable borrow later used here
4 |         if *done {
5 |             tasks.remove(i);
  |             ^^^^^^^^^^^^^^^ mutable borrow occurs here
```

5장 퀴즈 2와 같은 반복자 무효화 문제입니다. 컴파일러가 막지 않았더라도 이 코드는 틀렸습니다. 원소를 삭제하면 뒤의 원소들이 한 칸씩 당겨지므로, 다음 인덱스의 원소를 건너뛰게 됩니다. 다른 언어에서 이 버그는 조용히 일부 원소를 지우지 못하는 형태로 나타납니다.

`retain`이 이 문제를 올바르게 해결하는 표준 방법입니다. 직접 구현해야 한다면 인덱스를 뒤에서부터 순회하거나, `while` 반복문에서 삭제했을 때는 인덱스를 증가시키지 않는 방식을 씁니다.

```rust
fn main() {
    let mut tasks = vec![(String::from("a"), true), (String::from("b"), false)];
    let mut i = 0;
    while i < tasks.len() {
        if tasks[i].1 {
            tasks.remove(i); // do not advance: the next element moved into slot i
        } else {
            i += 1;
        }
    }
    assert_eq!(tasks.len(), 1);
}
```

이 코드는 반복마다 `tasks[i]`를 잠깐 빌렸다가 놓으므로 차용 충돌이 없습니다. 다만 `remove`가 O(n)이므로 전체가 O(n²)이 될 수 있고, `retain`은 O(n)입니다. 표준 라이브러리의 메서드를 먼저 찾아보는 습관이 정확성과 성능을 모두 지켜 줍니다.

### 실수 3: 인덱스로 String을 꺼내 이동 (E0507)

```rust,compile_fail
fn main() {
    let tasks = vec![(String::from("a"), false)];
    let text = tasks[0].0;
    println!("{text}");
}
```

```text
error[E0507]: cannot move out of index of `Vec<(String, bool)>`
 --> src/main.rs:3:16
  |
3 |     let text = tasks[0].0;
  |                ^^^^^^^^^^ move occurs because value has type `String`, which does not implement the `Copy` trait
  |
help: consider borrowing here
  |
3 |     let text = &tasks[0].0;
  |                +
help: consider cloning the value if the performance cost is acceptable
  |
3 |     let text = tasks[0].0.clone();
  |                          ++++++++
```

4장 실수 3과 같은 오류가 튜플의 필드에서 나타났습니다. 출력만 할 목적이라면 컴파일러의 첫 번째 제안대로 빌리면 됩니다. `set_done`에서 `let task = &mut tasks[i];`로 가변 참조를 얻어 `task.0`을 읽은 것이 그 예입니다. 내용을 정말 꺼내야 한다면 `remove`로 원소 전체를 꺼내거나, 연습 문제 2처럼 `mem::replace`로 다른 값과 바꿔치기합니다.

### 실수 4(논리 오류): 번호 변환을 여러 곳에 흩어 두기

컴파일 오류는 아니지만 이런 프로그램에서 가장 흔한 버그입니다. `done` 명령에서는 `n - 1`을 하고, `remove`에서는 깜빡 잊고 `n`을 그대로 쓰는 식입니다. 그러면 `remove 1`이 두 번째 할 일을 지우고, `remove 3`(마지막)은 패닉합니다. 이 프로그램은 변환을 `parse_number` 한 곳에 모으고 모든 명령이 그 함수를 거치게 해서 이 버그를 구조적으로 막았습니다. 14장에서는 "사용자에게 보이는 번호"와 "내부 인덱스"를 서로 다른 타입으로 만들어, 섞어 쓰면 컴파일 오류가 나게 하는 방법을 봅니다.

## 6.7 돌아보기: 설계 관점

1부의 도구만으로 요구 사항을 모두 만족하는 프로그램을 만들었습니다. 이 과정에서 쓴 설계 원칙을 정리하고, 지금 코드의 한계를 짚어 봅시다.

**쓴 원칙들**

- **입출력과 로직의 분리.** 로직은 문자열을 받아 문자열을 돌려주는 순수한 함수로 만들고, 입출력은 얇은 껍질에 모았습니다. 테스트 가능성이 그 결과로 따라왔습니다.
- **소유권 경계의 명시.** 오래 사는 데이터(목록)는 자기 데이터를 소유하고, 잠깐 쓰는 데이터(명령 해석 결과)는 빌립니다.
- **최소 권한의 매개변수.** 각 함수는 필요한 만큼만 빌립니다. `list`는 `&[Task]`, `set_done`은 `&mut [Task]`를 받습니다.
- **실패를 값으로 표현.** 잘못된 입력은 패닉 대신 `Option`과 오류 메시지로 처리했습니다.
- **변환과 검증을 한 곳에.** 번호 변환과 범위 검사를 `parse_number`에 모았습니다.

**지금 코드의 한계**

- **튜플의 필드는 이름이 없다.** `task.0`, `task.1`은 무엇인지 알기 어렵습니다. 필드가 늘어나면(마감일, 우선순위) 더 나빠집니다. 7장의 구조체가 해결합니다.
- **명령이 문자열이다.** `execute`의 `if`/`else if` 사슬에서 명령 이름의 오타는 실행해 보기 전에는 발견되지 않습니다. 8장의 열거형으로 명령을 타입으로 만들면, 해석과 실행이 분리되고 처리하지 않은 명령은 컴파일 오류가 됩니다.
- **오류가 문자열이다.** 오류 메시지가 결과 메시지와 같은 `String` 타입이라, 호출한 쪽에서 성공과 실패를 구분할 수 없습니다. 9장의 `Result`와 오류 타입이 해결합니다.
- **프로그램을 끝내면 목록이 사라진다.** 파일 저장은 9장 이후에 가능합니다.

이 한계들이 2부에서 배울 내용의 동기가 됩니다. 14장에서 이 프로그램을 다시 열어 하나씩 고쳐 나갈 것입니다.

## 요약

- 프로그램을 입출력(`main.rs`)과 로직(`lib.rs`)으로 나누면 로직을 단위 테스트할 수 있고, 소유권 구조도 단순해진다.
- `std::env::args()`로 명령행 인수를 소유한 `String`으로 받는다. 첫 원소는 프로그램 경로다.
- 대화형 입력은 버퍼 하나를 `clear`하며 재사용한다. `read_line`이 0을 돌려주면 입력이 끝난 것이다. 프롬프트는 `flush`로 즉시 출력한다.
- 입력을 해석한 결과는 입력의 슬라이스로 돌려줘 할당을 피한다. 그러나 오래 보관할 데이터는 컬렉션이 소유해야 하므로 `to_string()`으로 복사한다.
- 실패할 수 있는 변환은 `Option`을 돌려주고, `let-else`로 실패를 먼저 처리한다.
- 함수는 필요한 최소한의 권한으로 매개변수를 받는다. 읽기는 `&[T]`, 원소 수정은 `&mut [T]`, 길이 변경은 `&mut Vec<T>`.
- 반복하면서 컬렉션을 수정하는 대신 `retain` 같은 메서드를 쓴다.

## 퀴즈

**문제 1.** `split_command("  done   3 ")`의 결과는 무엇일까요?

<details>
<summary>정답 보기</summary>

**`("done", "3")`** 입니다. 먼저 전체를 `trim`해 `"done   3"`이 되고, 첫 공백에서 나눠 `"done"`과 `"  3"`이 되며, 인수를 다시 `trim`해 `"3"`이 됩니다. 두 결과 모두 원래 입력 문자열의 일부를 가리키는 슬라이스입니다.

</details>

**문제 2.** `parse_number("0", 5)`와 `parse_number("-2", 5)`와 `parse_number("5", 5)`의 결과는 각각 무엇일까요?

<details>
<summary>정답 보기</summary>

**`None`, `None`, `Some(4)`** 입니다. `"0"`은 파싱은 되지만 1 미만이라 범위 밖이고, `"-2"`는 `usize`로 파싱할 수 없어 `.ok()?`에서 `None`이 되며, `"5"`는 마지막 할 일의 인덱스 4가 됩니다.

</details>

**문제 3.** `main.rs`의 입력 루프에서 `line.clear();`를 지우면 어떤 일이 일어날까요?

1. 컴파일 오류가 난다.
2. 두 번째 명령부터 이전 입력이 앞에 붙어 `"add milk\nlist\n"`처럼 해석된다.
3. 아무 차이가 없다.
4. 첫 명령에서 패닉한다.

<details>
<summary>정답 보기</summary>

**2번**입니다. `read_line`은 버퍼의 기존 내용 뒤에 덧붙입니다. `trim`은 앞뒤 공백만 자르므로 중간의 줄바꿈은 남고, `split_once(' ')`가 첫 공백에서 나누면 이상한 명령과 인수가 만들어집니다. 컴파일러는 이런 논리 오류를 잡지 못하므로, 테스트로 잡아야 합니다.

</details>

**문제 4.** `list` 함수의 매개변수를 `&[Task]` 대신 `&Vec<Task>`로 바꾸면 어떻게 될까요?

<details>
<summary>정답 보기</summary>

**지금 코드는 그대로 컴파일되고 동작합니다.** 하지만 `list`가 벡터가 아닌 다른 곳(배열, 벡터의 일부)에 있는 할 일 목록은 받을 수 없게 되어 쓰임새가 좁아집니다. Clippy는 이런 매개변수에 `ptr_arg` 경고를 띄웁니다. 5.8절의 원칙대로, 읽기만 하는 함수는 가장 일반적인 타입인 슬라이스로 받는 것이 좋습니다.

</details>

**문제 5.** `add` 함수에서 `tasks.push((text.to_string(), false))`의 `to_string()`이 꼭 필요한 이유를 한 문장으로 설명해 보십시오.

<details>
<summary>정답 보기</summary>

`text`는 다음 입력을 읽을 때 지워지고 덮어써지는 입력 버퍼를 빌린 슬라이스이므로, 그보다 오래 사는 목록에 저장하려면 목록이 소유하는 사본을 만들어야 하기 때문입니다.

</details>

## 연습 문제

정답 코드와 테스트는 `code/ch06-todo-cli/src/solutions.rs`에 있습니다. 정답 파일의 `execute_extended`는 새 명령을 먼저 처리하고 나머지는 기본 `execute`에 맡기는 방식으로 모든 확장을 하나로 묶습니다. `main.rs`에서 `execute` 대신 이 함수를 쓰도록 바꿔 직접 실행해 보십시오.

### 연습 문제 1: stats 명령

전체 개수, 완료한 개수, 남은 개수를 `total 3, done 1, remaining 2` 형식으로 보여 주는 `stats` 명령을 추가하십시오. 목록을 수정하지 않는 명령이므로 매개변수 타입을 신중히 고르십시오.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn stats(tasks: &[Task]) -> String {
    let mut done = 0;
    for (_, d) in tasks {
        if *d {
            done += 1;
        }
    }
    format!("total {}, done {done}, remaining {}", tasks.len(), tasks.len() - done)
}
```

읽기만 하므로 `&[Task]`로 받습니다. `for (_, d) in tasks`는 슬라이스를 순회하며 각 원소 `&(String, bool)`를 구조 분해합니다. 16장에서 배울 이터레이터로는 `tasks.iter().filter(|(_, d)| *d).count()` 한 줄로 쓸 수 있습니다.

</details>

### 연습 문제 2: edit 명령

`edit <번호> <새 내용>`으로 할 일의 내용을 바꾸고, `#1: 'buy milk' -> 'buy oat milk'`처럼 이전 내용과 새 내용을 보여 주는 명령을 추가하십시오. 이전 내용의 문자열을 복제하지 말고 꺼내 오십시오.

**힌트**: 4장 예제 4-5의 `std::mem::replace`. 인수를 나누는 데는 `split_command`를 재사용할 수 있습니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn edit(tasks: &mut [Task], arg: &str) -> String {
    let (number, text) = split_command(arg);
    let Some(i) = parse_number(number, tasks.len()) else {
        return format!("no task numbered '{number}'");
    };
    if text.is_empty() {
        return String::from("usage: edit <n> <text>");
    }
    let old = std::mem::replace(&mut tasks[i].0, text.to_string());
    format!("#{}: '{old}' -> '{text}'", i + 1)
}
```

`split_command`는 원래 명령과 인수를 나누려고 만든 함수지만, "첫 단어와 나머지"로 나누는 일반적인 함수이므로 `"1 buy oat milk"`를 `("1", "buy oat milk")`로 나누는 데도 쓸 수 있습니다. `mem::replace`는 새 문자열을 그 자리에 넣고 이전 문자열의 **소유권**을 돌려주므로, 복제 없이 이전 내용을 메시지에 쓸 수 있습니다. 길이를 바꾸지 않으므로 매개변수는 `&mut [Task]`로 충분합니다.

</details>

### 연습 문제 3: move 명령

`move <from> <to>`로 할 일의 순서를 바꾸는 명령을 추가하십시오. `a, b, c`에서 `move 3 1`을 하면 `c, a, b`가 됩니다. 번호가 잘못되면 `usage: move <from> <to>`를 보여 줍니다.

<details>
<summary>정답 보기</summary>

```rust,ignore
pub fn move_task(tasks: &mut Vec<Task>, arg: &str) -> String {
    let (a, b) = split_command(arg);
    let (Some(from), Some(to)) = (parse_number(a, tasks.len()), parse_number(b, tasks.len())) else {
        return String::from("usage: move <from> <to>");
    };
    let task = tasks.remove(from);
    tasks.insert(to, task);
    format!("moved #{} to #{}", from + 1, to + 1)
}
```

`let-else`는 튜플 패턴에도 쓸 수 있습니다. 두 번호가 모두 `Some`일 때만 진행합니다. `remove`로 꺼낸 할 일의 소유권을 `insert`로 다시 목록에 넘기므로 문자열 복사가 전혀 없습니다. 길이를 바꾸는 메서드(`remove`, `insert`)를 쓰므로 `&mut Vec<Task>`가 필요합니다.

`remove` 뒤에는 목록이 하나 짧아지므로 `to`가 원래 목록 기준으로 마지막 위치일 때도 `insert`가 범위 안에 있는지 생각해 보십시오. `to`는 `len - 1` 이하로 검증되었고, `remove` 뒤의 길이는 `len - 1`이며, `insert`는 길이와 같은 위치(맨 끝)까지 허용하므로 안전합니다.

</details>

### 연습 문제 4 (도전): 휴지통과 restore

`remove`로 지운 할 일을 버리지 말고 휴지통에 보관했다가, `restore` 명령으로 가장 최근에 지운 것부터 원래 위치에 되살리는 기능을 만드십시오. 휴지통이 비어 있으면 `trash is empty`를 보여 줍니다. 할 일 목록과 휴지통을 함께 다뤄야 하므로 `execute`의 시그니처를 바꿔야 할 것입니다.

**힌트**: 휴지통에는 할 일과 함께 원래 위치도 저장해야 합니다. 두 벡터를 한 이름으로 묶는 데는 7장의 구조체를 미리 써도 좋습니다.

<details>
<summary>정답 보기</summary>

정답 파일은 두 벡터를 `Session` 구조체로 묶고, 확장 명령을 처리하는 `execute_extended(line: &str, s: &mut Session)`을 만듭니다. 핵심 부분은 다음과 같습니다.

```rust,ignore
#[derive(Default)]
pub struct Session {
    pub tasks: Vec<Task>,
    pub trash: Vec<(usize, Task)>,
}

// in execute_extended:
} else if command == "remove" {
    let Some(i) = parse_number(arg, s.tasks.len()) else {
        return format!("no task numbered '{arg}'");
    };
    let task = s.tasks.remove(i);
    let text = task.0.clone(); // the message needs a copy; the task itself goes to the trash
    s.trash.push((i, task));
    format!("removed: {text} (type `restore` to undo)")
} else if command == "restore" {
    let Some((i, task)) = s.trash.pop() else {
        return String::from("trash is empty");
    };
    let at = i.min(s.tasks.len()); // the list may have shrunk since
    let message = format!("restored #{}: {}", at + 1, task.0);
    s.tasks.insert(at, task);
    message
}
```

몇 가지 설계 포인트가 있습니다.

- 휴지통은 벡터를 **스택**처럼 씁니다. `push`로 넣고 `pop`으로 가장 최근 것을 꺼내므로 "최근에 지운 것부터" 요구 사항이 자연스럽게 만족됩니다.
- `remove`에서 `clone()`을 한 번 합니다. 할 일 자체는 휴지통으로 이동해야 하는데 메시지에도 내용이 필요하기 때문입니다. 메시지를 먼저 만들고(`format!`으로 내용을 빌려 씀) 그 뒤에 이동시키면 복제를 피할 수 있습니다. `restore`가 바로 그 순서로 작성되어 있습니다. 두 방식을 비교해 보십시오.
- 할 일을 지운 뒤 다른 할 일도 지웠다면, 처음 지운 것의 원래 위치가 지금 목록의 길이보다 클 수 있습니다. `i.min(s.tasks.len())`이 위치를 목록 끝으로 제한해 `insert`가 패닉하지 않게 합니다. 이런 경계 상황은 정답 파일의 `restore_brings_tasks_back_in_reverse_order` 테스트가 확인합니다.
- `#[derive(Default)]`는 모든 필드를 기본값(빈 벡터)으로 채우는 `Session::default()`를 자동으로 만들어 줍니다(7장).

</details>

## 더 읽을거리

- 『The Rust Programming Language』 12장 "An I/O Project": 비슷한 구조로 `grep`과 같은 명령행 도구를 만듭니다. 이 책의 9장을 읽은 뒤에 보면 좋습니다.
- `std::env`와 `std::io` 모듈 문서
- 『Command Line Applications in Rust』: 명령행 도구를 만드는 실무 지침서로, `clap`을 이용한 인수 처리, 오류 보고, 테스트를 다룹니다.

1부를 마쳤습니다. Rust의 기본 문법과, 무엇보다 소유권과 차용으로 데이터의 흐름을 생각하는 방법을 익혔습니다. 2부에서는 구조체, 열거형, 트레이트, 제네릭으로 **타입을 설계하는 법**을 배웁니다. 이 장에서 튜플과 문자열로 어색하게 표현했던 것들이 어떻게 정확한 타입이 되는지 보게 될 것입니다.
