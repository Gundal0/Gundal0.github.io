# 10장. jsep으로 만드는 인터프리터 — 렉서·파서·AST·평가기와 쿼리 엔진

> **난이도**: ★★★★ → ★★★★★
> **선수 지식**: 1장(재귀, switch, Map), 5장(YAML)
> **버전 기준**: jsep 1.4, yaml 2.8
> **이 장을 마치면**: 컴파일러 프런트엔드의 기본(토큰화·파싱·AST)을 직접 구현하고, jsep AST를 평가하는 **안전한 트리 워킹 인터프리터**와 Obsidian Bases 스타일 **쿼리 엔진**(필터·수식·정렬·그룹·요약·뷰)을 만든다. 이 프로젝트의 `src/helpers/bases-engine/` 전체를 읽고 확장할 수 있다.

---

## 목차

1. [왜 인터프리터를 만드는가](#1-왜-인터프리터인가)
2. [언어 처리 파이프라인](#2-언어-처리-파이프라인)
3. [직접 만드는 렉서(토크나이저)](#3-렉서)
4. [직접 만드는 파서: 재귀 하강 + 우선순위 상승(Pratt)](#4-파서)
5. [AST 설계](#5-ast-설계)
6. [jsep — 검증된 표현식 파서](#6-jsep)
7. [트리 워킹 평가기](#7-트리-워킹-평가기)
8. [도메인 객체: file, note, formula](#8-도메인-객체)
9. [메서드 디스패치와 내장 함수](#9-메서드-디스패치)
10. [안전성: 왜 eval/new Function을 쓰지 않는가](#10-안전성)
11. [AST 캐싱과 성능](#11-ast-캐싱)
12. [쿼리 엔진: 필터 블록(and/or/not)](#12-필터-블록)
13. [수식(formulas), 정렬, 그룹, 제한, 요약](#13-수식정렬그룹요약)
14. [뷰 렌더링(table/cards/list)과 HTML 이스케이프](#14-뷰-렌더링)
15. [markdown-it 플러그인으로 통합](#15-markdown-it-통합)
16. [이 프로젝트의 bases-engine 지도](#16-bases-engine-지도)
17. [연습 문제](#17-연습-문제)
18. [체크리스트와 더 읽을거리](#18-체크리스트와-더-읽을거리)

---

## 1. 왜 인터프리터인가

Obsidian **Bases**는 노트를 데이터베이스처럼 조회하는 기능입니다. 노트 안에 이렇게 씁니다.

````markdown
```base
filters:
  and:
    - file.inFolder("programming/rust")
    - 'file.name.contains("장")'
formulas:
  nameLen: "file.name.length"
views:
  - type: table
    name: Rust 챕터
    order: [file.name, formula.nameLen, tags]
    sort:
      - property: file.name
        direction: ASC
```
````

`file.name.contains("장")` 같은 **문자열로 된 식**을 노트마다 계산해야 합니다. 즉 작은 **프로그래밍 언어**를 실행해야 합니다. 이것이 인터프리터입니다.

> 이 장의 기술은 검색 쿼리, 규칙 엔진, 스프레드시트 수식, 템플릿 엔진(7장 Nunjucks도 내부에 파서와 컴파일러가 있음), 설정 DSL 등 어디에나 쓰입니다.

---

## 2. 언어 처리 파이프라인

```mermaid
flowchart LR
  S["문자열<br/>file.size > 1000 && !draft"] --> L[렉서<br/>Lexer]
  L --> T["토큰열<br/>IDENT(file) DOT IDENT(size) OP(>) NUM(1000) OP(&&) OP(!) IDENT(draft)"]
  T --> P[파서<br/>Parser]
  P --> A["AST(추상 구문 트리)"]
  A --> E[평가기<br/>Evaluator]
  C[(컨텍스트: 노트 데이터)] --> E
  E --> V[값: true/false/숫자/문자열]
```

| 단계 | 입력 | 출력 | 이 프로젝트 |
|---|---|---|---|
| 렉서 | 문자열 | 토큰 | jsep 내부 |
| 파서 | 토큰 | AST | jsep (`exprParser.js`) |
| 평가기 | AST + 노트 | 값 | `exprEval.js` |
| 엔진 | YAML 쿼리 + 노트들 | 행·그룹·요약 | `queryEngine.js` |
| 뷰 | 결과 | HTML | `views.js` |

---

## 3. 렉서

먼저 jsep 없이 직접 만들어 봅니다(원리를 알아야 라이브러리를 제대로 씁니다).

```js
// lexer.js
const OPERATORS = ["&&", "||", "==", "!=", ">=", "<=", ">", "<", "+", "-", "*", "/", "%", "!"];
const PUNCT = new Set(["(", ")", ".", ",", "[", "]"]);

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }                         // 공백 건너뛰기

    if (/\d/.test(ch)) {                                          // 숫자
      let j = i; while (j < src.length && /[\d.]/.test(src[j])) j++;
      tokens.push({ type: "num", value: Number(src.slice(i, j)) }); i = j; continue;
    }
    if (ch === '"' || ch === "'") {                               // 문자열 (이스케이프 지원)
      let j = i + 1, out = "";
      while (j < src.length && src[j] !== ch) {
        if (src[j] === "\\") { out += src[j + 1]; j += 2; } else out += src[j++];
      }
      if (j >= src.length) throw new SyntaxError(`닫히지 않은 문자열 (위치 ${i})`);
      tokens.push({ type: "str", value: out }); i = j + 1; continue;
    }
    if (/[A-Za-z_가-힣]/.test(ch)) {                               // 식별자
      let j = i; while (j < src.length && /[\w가-힣]/.test(src[j])) j++;
      tokens.push({ type: "ident", value: src.slice(i, j) }); i = j; continue;
    }
    const op = OPERATORS.find(o => src.startsWith(o, i));         // 긴 연산자 먼저 (>= 가 > 보다 먼저)
    if (op) { tokens.push({ type: "op", value: op }); i += op.length; continue; }
    if (PUNCT.has(ch)) { tokens.push({ type: ch }); i++; continue; }

    throw new SyntaxError(`예상치 못한 문자 '${ch}' (위치 ${i})`);
  }
  tokens.push({ type: "eof" });
  return tokens;
}

module.exports = { tokenize };
// console.log(tokenize('file.size >= 1000 && !note.draft'));
```

> 💡 **최장 일치(maximal munch)**: `>=`를 `>`와 `=`로 쪼개지 않도록 긴 연산자를 먼저 검사합니다. `OPERATORS` 배열 순서가 곧 규칙입니다.

---

## 4. 파서

### 4.1 문법(Grammar)

```
expr       := binary(0)
binary(p)  := unary ( OP[prec >= p] binary(prec+1) )*      ← 우선순위 상승
unary      := ("!" | "-") unary | postfix
postfix    := primary ( "." IDENT | "[" expr "]" | "(" args ")" )*
primary    := NUM | STR | IDENT | "(" expr ")" | "[" args "]"
args       := ( expr ("," expr)* )?
```

### 4.2 연산자 우선순위

| 우선순위 | 연산자 | 결합 |
|---|---|---|
| 1 | `||` | 왼쪽 |
| 2 | `&&` | 왼쪽 |
| 3 | `==` `!=` | 왼쪽 |
| 4 | `<` `>` `<=` `>=` | 왼쪽 |
| 5 | `+` `-` | 왼쪽 |
| 6 | `*` `/` `%` | 왼쪽 |
| 7 | 단항 `!` `-` | 오른쪽 |
| 8 | `.` `[]` `()` | 왼쪽 |

### 4.3 구현

```js
// parser.js
const { tokenize } = require("./lexer");

const PREC = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };

function parse(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const expect = (type) => {
    const t = next();
    if (t.type !== type) throw new SyntaxError(`'${type}'가 필요하지만 '${t.value ?? t.type}'를 만남`);
    return t;
  };

  function parseBinary(minPrec) {
    let left = parseUnary();
    while (peek().type === "op" && PREC[peek().value] >= minPrec) {
      const op = next().value;
      const right = parseBinary(PREC[op] + 1);          // +1 → 왼쪽 결합
      left = { type: "BinaryExpression", operator: op, left, right };
    }
    return left;
  }

  function parseUnary() {
    if (peek().type === "op" && (peek().value === "!" || peek().value === "-")) {
      const operator = next().value;
      return { type: "UnaryExpression", operator, argument: parseUnary(), prefix: true };
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let node = parsePrimary();
    for (;;) {
      if (peek().type === ".") {
        next();
        node = { type: "MemberExpression", computed: false, object: node, property: { type: "Identifier", name: expect("ident").value } };
      } else if (peek().type === "[") {
        next();
        const property = parseBinary(0); expect("]");
        node = { type: "MemberExpression", computed: true, object: node, property };
      } else if (peek().type === "(") {
        next();
        node = { type: "CallExpression", callee: node, arguments: parseArgs(")") };
      } else return node;
    }
  }

  function parseArgs(close) {
    const args = [];
    if (peek().type !== close) {
      do { args.push(parseBinary(0)); } while (peek().type === "," && next());
    }
    expect(close);
    return args;
  }

  function parsePrimary() {
    const t = next();
    switch (t.type) {
      case "num": case "str": return { type: "Literal", value: t.value };
      case "ident": return { type: "Identifier", name: t.value };
      case "(": { const e = parseBinary(0); expect(")"); return e; }
      case "[": return { type: "ArrayExpression", elements: parseArgs("]") };
      default: throw new SyntaxError(`예상치 못한 토큰 '${t.value ?? t.type}'`);
    }
  }

  const ast = parseBinary(0);
  expect("eof");
  return ast;
}

module.exports = { parse };
// console.log(JSON.stringify(parse('1 + 2 * 3 > 6 && !x'), null, 1));
```

`1 + 2 * 3 > 6 && !x`의 AST:

```
            &&
          /    \
        >        !
      /   \      |
     +     6     x
   /   \
  1     *
       / \
      2   3
```

> 💡 이 “우선순위 상승(precedence climbing)” 기법은 Pratt 파서의 단순화된 형태로, jsep도 같은 계열의 알고리즘(binary operator precedence 스택)을 씁니다. 손으로 짠 파서는 **에러 메시지를 원하는 대로** 만들 수 있다는 장점이 있습니다.

---

## 5. AST 설계

우리 파서는 의도적으로 **jsep(=ESTree 유사) 형식**과 같은 노드 이름을 썼습니다. 그래서 다음 절의 평가기는 두 파서 모두에서 동작합니다.

| 노드 | 필드 | 예 |
|---|---|---|
| `Literal` | `value`, `raw` | `"장"`, `1000` |
| `Identifier` | `name` | `draft`, `file` |
| `MemberExpression` | `object`, `property`, `computed` | `file.name`, `tags[0]` |
| `CallExpression` | `callee`, `arguments` | `file.hasTag("rust")` |
| `UnaryExpression` | `operator`, `argument` | `!draft` |
| `BinaryExpression` | `operator`, `left`, `right` | `a > 1`, `a && b` (jsep는 논리 연산도 Binary) |
| `ConditionalExpression` | `test`, `consequent`, `alternate` | `x ? 1 : 2` |
| `ArrayExpression` | `elements` | `[1, 2]` |
| `Compound` | `body` | `a, b` (jsep 전용) |

> 💡 표준 형식(ESTree)을 따르면 도구 생태계(AST 탐색기 astexplorer.net, 변환기)를 재사용할 수 있습니다.

---

## 6. jsep

```bash
npm i jsep
```

```js
const jsep = require("jsep");

const ast = jsep('file.name.contains("장") && file.size > 1000');
console.log(JSON.stringify(ast, null, 2));
```

jsep 특징:

- 작고(~수 KB) 빠름, **파싱만** 함(실행 X) → 안전
- 플러그인으로 확장: `@jsep-plugin/regex`, `@jsep-plugin/object`, `@jsep-plugin/arrow` …
- 연산자 커스터마이즈:

```js
jsep.addBinaryOp("contains", 10);       // a contains b
jsep.addUnaryOp("not");
jsep.addIdentifierChar("@");
jsep.removeBinaryOp(">>>");
```

에러 처리 래퍼 (프로젝트 `exprParser.js`):

```js
function parseExpression(expression) {
  if (typeof expression !== "string") throw new Error("Expression must be a string");
  if (expression.trim() === "") throw new Error("Expression must not be empty");
  try {
    return jsep(expression);
  } catch (err) {
    throw new Error('Failed to parse expression "' + expression + '": ' + err.message);   // 원래 식을 포함한 메시지
  }
}
```

> 💡 **에러 메시지에 입력을 포함**하는 것은 사용자(노트 작성자)가 어느 식이 틀렸는지 바로 알 수 있게 합니다.

---

## 7. 트리 워킹 평가기

AST를 재귀적으로 내려가며 값을 계산합니다.

```js
// evaluator.js
function evaluate(ast, ctx) {
  switch (ast.type) {
    case "Literal":
      return ast.value;

    case "Identifier":
      if (ast.name === "true") return true;
      if (ast.name === "false") return false;
      if (ast.name === "null") return null;
      return ctx.lookup(ast.name);                       // 변수 조회는 컨텍스트에 위임

    case "UnaryExpression": {
      const v = evaluate(ast.argument, ctx);
      if (ast.operator === "!") return !v;
      if (ast.operator === "-") return -v;
      throw new Error(`지원하지 않는 단항 연산자 ${ast.operator}`);
    }

    case "BinaryExpression": {
      // 단락 평가(short-circuit): 오른쪽을 평가하기 전에 결정
      if (ast.operator === "&&") return evaluate(ast.left, ctx) && evaluate(ast.right, ctx);
      if (ast.operator === "||") return evaluate(ast.left, ctx) || evaluate(ast.right, ctx);
      const l = evaluate(ast.left, ctx), r = evaluate(ast.right, ctx);
      switch (ast.operator) {
        case "==": return l === r;    case "!=": return l !== r;
        case ">":  return l > r;      case "<":  return l < r;
        case ">=": return l >= r;     case "<=": return l <= r;
        case "+":  return l + r;      case "-":  return l - r;
        case "*":  return l * r;      case "%":  return l % r;
        case "/":  return r === 0 ? undefined : l / r;   // 0으로 나누기 → undefined (Infinity 대신)
      }
      throw new Error(`지원하지 않는 연산자 ${ast.operator}`);
    }

    case "ConditionalExpression":
      return evaluate(ast.test, ctx) ? evaluate(ast.consequent, ctx) : evaluate(ast.alternate, ctx);

    case "ArrayExpression":
      return ast.elements.map(e => evaluate(e, ctx));

    case "MemberExpression": {
      const obj = evaluate(ast.object, ctx);
      const key = ast.computed ? evaluate(ast.property, ctx) : ast.property.name;
      return ctx.getProperty(obj, key);                   // 속성 접근도 위임 (화이트리스트)
    }

    case "CallExpression": {
      const args = ast.arguments.map(a => evaluate(a, ctx));
      if (ast.callee.type === "Identifier") return ctx.callFunction(ast.callee.name, args);
      if (ast.callee.type === "MemberExpression") {
        const obj = evaluate(ast.callee.object, ctx);
        const method = ast.callee.computed ? evaluate(ast.callee.property, ctx) : ast.callee.property.name;
        return ctx.callMethod(obj, method, args);
      }
      throw new Error("호출할 수 없는 대상");
    }
  }
  throw new Error(`알 수 없는 노드 ${ast.type}`);
}

module.exports = { evaluate };
```

> 🔍 프로젝트의 `exprEval.evalExpr`와 구조가 같습니다. 차이점:
> - 알 수 없는 노드·연산자에서 예외 대신 `undefined`를 반환 → 쿼리 하나의 이상한 식이 전체를 깨지 않음
> - `==`는 `valuesEqual`(링크·날짜·배열 비교 지원)
> - 비교 연산에서 Date와 ISO 문자열이 섞이면 **둘 다 날짜로 강제 변환**(`coerceDate`)
> - `file.`, `note.`, `formula.` 접두사를 특수 처리

---

## 8. 도메인 객체

평가기는 언어 규칙만 알고, **“file이 무엇인가”는 컨텍스트가 정의**합니다(관심사 분리).

```js
// context.js
function createContext(note, formulas = {}) {
  const fileProps = {
    name: () => note.path.split("/").pop().replace(/\.[^.]+$/, ""),
    path: () => note.path,
    folder: () => note.path.includes("/") ? note.path.slice(0, note.path.lastIndexOf("/")) : "",
    tags: () => (note.metadata.tags || []).filter(t => t !== "note" && t !== "gardenEntry"),
    links: () => note.links || [],
  };
  const FILE = Symbol("file"), NOTE = Symbol("note"), FORMULA = Symbol("formula");

  return {
    lookup(name) {
      if (name === "file") return FILE;
      if (name === "note") return NOTE;
      if (name === "formula") return FORMULA;
      return note.metadata[name];                         // 맨 이름 = 노트 속성
    },
    getProperty(obj, key) {
      if (obj === FILE) return fileProps[key]?.();
      if (obj === NOTE) return note.metadata[key];
      if (obj === FORMULA) return formulas[key];
      if (obj == null) return undefined;                  // null-safe
      if (key === "length" && (typeof obj === "string" || Array.isArray(obj))) return obj.length;
      if (typeof obj === "object" && Object.hasOwn(obj, key)) return obj[key];
      return undefined;                                   // 프로토타입 접근 차단!
    },
    callMethod(obj, method, args) {
      if (obj === FILE) {
        if (method === "hasTag") return (note.metadata.tags || []).includes(String(args[0]).replace(/^#/, ""));
        if (method === "inFolder") return note.path.startsWith(String(args[0]).replace(/\/$/, "") + "/");
        return undefined;
      }
      return callBuiltinMethod(obj, method, args);
    },
    callFunction(name, args) {
      return callGlobal(name, args);
    },
  };
}
```

> 🔍 프로젝트의 `resolveFileProperty(prop, note)`, `resolveFileMethod(method, args, note)`가 이 역할입니다. 지원 속성: `name, path, folder, ext, tags, links, backlinks, properties, size, ctime, mtime`. 메서드: `hasTag, inFolder, hasProperty, hasLink`. `links/backlinks`는 6장의 그래프 계산 결과를 주입받은 것(`_linkPaths`, `_backlinkPaths`)입니다.

---

## 9. 메서드 디스패치

값의 **타입에 따라** 쓸 수 있는 메서드를 화이트리스트로 정의합니다.

```js
function callBuiltinMethod(obj, method, args) {
  if (method === "isEmpty") return obj == null || obj.length === 0 || (typeof obj === "object" && Object.keys(obj).length === 0);

  if (typeof obj === "string") {
    switch (method) {
      case "contains":   return obj.includes(String(args[0]));
      case "startsWith": return obj.startsWith(String(args[0]));
      case "endsWith":   return obj.endsWith(String(args[0]));
      case "lower":      return obj.toLowerCase();
      case "upper":      return obj.toUpperCase();
      case "replace":    return obj.split(String(args[0])).join(String(args[1] ?? ""));
      case "slice":      return obj.slice(args[0], args[1]);
    }
  }
  if (Array.isArray(obj)) {
    switch (method) {
      case "contains": return obj.some(v => v === args[0]);
      case "join":     return obj.join(args[0] ?? ", ");
      case "unique":   return [...new Set(obj)];
      case "sort":     return [...obj].sort();
    }
  }
  if (typeof obj === "number") {
    switch (method) {
      case "round":   return Number(obj.toFixed(args[0] ?? 0));
      case "toFixed": return obj.toFixed(args[0] ?? 0);
    }
  }
  if (obj instanceof Date) {
    if (method === "format") return obj.toISOString().slice(0, 10);   // 단순화
  }
  return undefined;                                         // 미지원 → undefined (예외 아님)
}

function callGlobal(name, args) {
  switch (name) {
    case "today": { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
    case "now":   return new Date();
    case "date":  { const d = new Date(args[0]); return isNaN(d) ? undefined : d; }
    case "if":    return args[0] ? args[1] : args[2];
    case "number":return Number(args[0]);
    case "min":   return Math.min(...args);
    case "max":   return Math.max(...args);
    case "list":  return Array.isArray(args[0]) ? args[0] : args;
  }
  return undefined;
}
```

> 🔍 프로젝트 `callMethod`는 Obsidian Bases의 함수 목록(문자열·숫자·리스트·날짜·링크 메서드)을 훨씬 많이 구현합니다. 새 함수를 추가할 때는 이 `switch`에 case를 추가하고 `__tests__/exprEval.test.js`에 테스트를 추가하면 됩니다.

### 9.1 통합 실행

```js
const parse = require("jsep");                  // 삼항 ?: 이 필요하므로 jsep 사용 (손 파서에 추가하는 것은 연습 문제 1)
const { evaluate } = require("./evaluator");     // 같은 AST 형식이라 평가기는 그대로 재사용

const note = { path: "programming/rust/4장. 소유권.md", metadata: { tags: ["rust"], draft: false, size: 2048 } };
const ctx = createContext(note);

for (const src of [
  'file.name.contains("소유권")',
  'file.inFolder("programming/rust") && !draft',
  'file.hasTag("#rust") ? "러스트" : "기타"',
  'file.name.length * 2',
  'size / 0',
]) {
  console.log(src.padEnd(45), "→", evaluate(parse(src), ctx));
}
```

```
file.name.contains("소유권")                     → true
file.inFolder("programming/rust") && !draft     → true
file.hasTag("#rust") ? "러스트" : "기타"          → 러스트
file.name.length * 2                            → 14
size / 0                                        → undefined
```

---

## 10. 안전성

“그냥 `new Function("note", "return " + expr)` 하면 되지 않나?”

```js
const expr = 'file.name.constructor.constructor("return process")().exit()';
// new Function으로 실행하면 → 빌드 프로세스 종료, 혹은 파일 시스템 접근까지 가능
```

| 방식 | 위험 |
|---|---|
| `eval`, `new Function`, `vm` | 임의 코드 실행(RCE). `vm`도 샌드박스가 아님(Node 문서 명시) |
| **AST + 화이트리스트 평가기** | 정의한 연산·속성·메서드만 가능 |

화이트리스트 평가기의 방어 포인트:

1. `getProperty`에서 `Object.hasOwn` 검사 → `constructor`, `__proto__`, `prototype` 접근 차단
2. 메서드는 `switch`로 명시된 것만
3. 함수 호출은 `callGlobal` 목록만
4. 무한 루프 문법(반복문, 재귀 정의)이 언어에 없음 → 항상 종료

> 💡 노트는 작성자 본인이 쓰지만, 남이 만든 볼트를 가져오거나 PR로 노트를 받는 경우도 있습니다. **“데이터는 실행하지 않는다”**는 원칙은 언제나 유효합니다.

---

## 11. AST 캐싱

같은 필터 식이 **모든 노트에 대해** 평가됩니다. 파싱은 한 번이면 충분합니다.

```js
const astCache = new Map();
function getCachedAST(expression) {
  if (astCache.has(expression)) return astCache.get(expression);
  let ast = null;
  try { ast = parse(expression); } catch { /* 잘못된 식 → null 캐시 (재시도 비용도 절약) */ }
  astCache.set(expression, ast);
  return ast;
}
```

> 🔍 `queryEngine.js`의 `filterASTCache`. **실패도 캐시**(negative caching)한다는 점에 주목하세요. 그리고 `basesPlugin.js`는 한 단계 위에서 **렌더된 HTML 전체**를 `YAML + 노트 지문(fingerprint)` 키로 캐시하고, `linkUtils.js`는 그래프용 쿼리 결과를 `YAML` 키로 캐시합니다. 3단 캐시 구조입니다.

| 캐시 | 키 | 값 | 무효화 |
|---|---|---|---|
| `filterASTCache` | 식 문자열 | AST | 없음(식이 같으면 AST도 같음) |
| `basesQueryCache`(linkUtils) | YAML | 결과 URL 목록 | `computeGraph` 시작 시 clear |
| `renderCache`(basesPlugin) | YAML + 노트 지문 | HTML | `clearRenderCache()` + buildId |

---

## 12. 필터 블록

YAML 구조로 논리 조합을 표현합니다.

```yaml
filters:
  and:
    - file.inFolder("programming")
    - or:
        - file.hasTag("rust")
        - file.hasTag("tauri")
    - not:
        - 'file.name.startsWith("00")'
```

```js
function matchesFilter(note, block, ctxFactory) {
  if (block == null) return true;
  if (typeof block === "string") {                              // 식
    const ast = getCachedAST(block);
    if (!ast) return false;
    try { return Boolean(evaluate(ast, ctxFactory(note))); } catch { return false; }
  }
  if (Array.isArray(block)) return block.every(b => matchesFilter(note, b, ctxFactory));   // 암묵적 AND
  if (block.and) return block.and.every(b => matchesFilter(note, b, ctxFactory));
  if (block.or)  return block.or.some(b => matchesFilter(note, b, ctxFactory));
  if (block.not) return ![].concat(block.not).some(b => matchesFilter(note, b, ctxFactory));
  return true;
}
```

> 이것도 재귀 인터프리터입니다 — **YAML 트리**를 평가합니다. `some`/`every`가 단락 평가를 해 줍니다.

---

## 13. 수식·정렬·그룹·요약

### 13.1 전체 엔진

```js
// mini-bases.js — 앞 절의 evaluate(7절), createContext(8절), getCachedAST(11절), matchesFilter(12절)를 같은 파일에 함께 두거나 require 하세요
const yaml = require("yaml");

function executeBaseQuery(yamlText, notes) {
  const q = yaml.parse(yamlText.replace(/\\\|/g, "|"));        // 5장의 \| 문제 동일 처리
  if (!q || !Array.isArray(q.views) || q.views.length === 0) throw new Error("views 배열이 필요합니다");

  const formulas = q.formulas || {};

  // ① 수식 계산: 노트마다 formula 값을 미리 계산해 둔다
  const rows = notes.map(note => {
    const row = { ...note, formulas: {} };
    for (const [name, expr] of Object.entries(formulas)) {
      const ast = getCachedAST(String(expr));
      try { row.formulas[name] = ast ? evaluate(ast, createContext(note, row.formulas)) : undefined; }
      catch { row.formulas[name] = undefined; }
    }
    return row;
  });
  const ctxFactory = row => createContext(row, row.formulas);

  // ② 전역 필터
  const base = rows.filter(r => matchesFilter(r, q.filters, ctxFactory));

  // ③ 뷰별 처리
  const views = q.views.map(v => {
    let vr = base.filter(r => matchesFilter(r, v.filters, ctxFactory));
    vr = applySort(vr, v.sort || [], ctxFactory);
    let groups = v.groupBy ? applyGroup(vr, v.groupBy.property, ctxFactory) : null;
    if (v.limit != null) vr = vr.slice(0, v.limit);
    const summaries = computeSummaries(vr, v.summaries || {}, ctxFactory);
    return { type: v.type || "table", name: v.name || "Untitled", order: v.order || ["file.name"], rows: vr, groups, summaries };
  });
  return { views };
}

// 속성 경로 문자열 → 값 ("file.name", "formula.x", "tags")
function getValue(row, property, ctxFactory) {
  const ast = getCachedAST(property);
  try { return ast ? evaluate(ast, ctxFactory(row)) : undefined; } catch { return undefined; }
}

function compare(a, b) {
  const empty = v => v == null || v === "";
  if (empty(a) && empty(b)) return 0;
  if (empty(a)) return 1;                  // 빈 값은 항상 뒤로
  if (empty(b)) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (a instanceof Date && b instanceof Date) return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function applySort(rows, sortDefs, ctxFactory) {
  if (!sortDefs.length) return rows;
  return [...rows].sort((x, y) => {
    for (const s of sortDefs) {
      const dir = String(s.direction || "ASC").toUpperCase() === "DESC" ? -1 : 1;
      const c = compare(getValue(x, s.property, ctxFactory), getValue(y, s.property, ctxFactory));
      if (c !== 0) return c * dir;       // 다중 키 정렬
    }
    return 0;
  });
}

function applyGroup(rows, property, ctxFactory) {
  const map = new Map();
  for (const r of rows) {
    const key = String(getValue(r, property, ctxFactory) ?? "(없음)");
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return [...map].map(([key, rows]) => ({ key, rows }));
}

const SUMMARY = {
  Count:  v => v.length,
  Sum:    v => v.filter(Number.isFinite).reduce((a, b) => a + b, 0),
  Average:v => { const n = v.filter(Number.isFinite); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : undefined; },
  Min:    v => Math.min(...v.filter(Number.isFinite)),
  Max:    v => Math.max(...v.filter(Number.isFinite)),
  Empty:  v => v.filter(x => x == null || x === "").length,
  Unique: v => new Set(v.map(String)).size,
};

function computeSummaries(rows, defs, ctxFactory) {
  const out = {};
  for (const [property, type] of Object.entries(defs)) {
    const values = rows.map(r => getValue(r, property, ctxFactory));
    out[property] = SUMMARY[type] ? SUMMARY[type](values) : undefined;
  }
  return out;
}
```

> 💡 `getValue`가 “속성 경로”도 **식으로 파싱**해 평가한다는 점이 우아합니다: `file.name`, `formula.nameLen`, `tags` 모두 같은 평가기로 처리됩니다. (프로젝트의 `getSortValue`는 성능을 위해 접두사별 빠른 경로를 따로 둡니다.)

### 13.2 실행

```js
const notes = [
  { path: "programming/rust/4장. 소유권.md", metadata: { tags: ["rust"], level: 2 } },
  { path: "programming/rust/10장. 모듈.md",   metadata: { tags: ["rust"], level: 3 } },
  { path: "programming/rust/2장. 타입.md",    metadata: { tags: ["rust"], level: 1 } },
  { path: "AI technique/MCP.md",              metadata: { tags: ["ai"],   level: 2 } },
];

const result = executeBaseQuery(`
filters:
  and:
    - file.inFolder("programming/rust")
    - 'file.name.contains("장")'
formulas:
  nameLen: "file.name.length"
views:
  - type: table
    name: Rust 챕터
    order: [file.name, level, formula.nameLen]
    sort:
      - property: file.name
        direction: ASC
    summaries:
      level: Average
`, notes);

const v = result.views[0];
console.log(v.rows.map(r => r.path.split("/").pop()), v.summaries);
// [ '2장. 타입.md', '4장. 소유권.md', '10장. 모듈.md' ] { level: 2 }   ← numeric 정렬 덕분에 10장이 마지막
```

---

## 14. 뷰 렌더링

```js
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderTable(view, ctxFactory) {
  const head = view.order.map(c => `<th>${esc(c)}</th>`).join("");
  const body = view.rows.map(r =>
    `<tr>${view.order.map(c => `<td>${formatCell(getValue(r, c, ctxFactory), c, r)}</td>`).join("")}</tr>`
  ).join("\n");
  return `<div class="bases-view" data-view-type="table"><h4>${esc(view.name)}</h4>
<table><thead><tr>${head}</tr></thead><tbody>
${body}
</tbody></table></div>`;
}

function formatCell(value, column, row) {
  if (column === "file.name") return `<a class="internal-link" href="${esc(row.url || "#")}">${esc(value)}</a>`;
  if (Array.isArray(value)) return value.map(v => `<span class="tag">${esc(v)}</span>`).join(" ");
  if (value instanceof Date) return esc(value.toISOString().slice(0, 10));
  if (typeof value === "number") return esc(Number.isInteger(value) ? value : value.toFixed(2));
  return esc(value);
}
```

> ⚠️ **모든 값을 이스케이프**합니다. 노트 속성(`title: "<img src=x onerror=alert(1)>"`)이 그대로 HTML이 되면 XSS입니다. 프로젝트 `views.js`의 `escapeHtml`, `basesPlugin.js`의 에러 메시지 출력도 같은 원칙을 지킵니다.

> 🔍 프로젝트의 `views.js`(약 700줄)는 table 외에 **cards**(커버 이미지, `imageFit`, `imageAspectRatio`), **list**, 그룹 헤더, 요약 바, 뷰 탭 아이콘까지 렌더하며, 브라우저 쪽 `basesScript.njk`가 여러 뷰 사이 탭 전환을 담당합니다.

---

## 15. markdown-it 통합

```js
function basesPlugin(md, { getNotes }) {
  const orig = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const t = tokens[idx];
    if (t.info.trim() !== "base") return orig(tokens, idx, options, env, self);
    try {
      const notes = getNotes(env);
      const { views } = executeBaseQuery(t.content, notes);
      return views.map(v => renderTable(v, row => createContext(row, row.formulas))).join("\n");
    } catch (err) {
      return `<div class="obsidian-base-error">${esc(err.message)}</div>`;   // 실패해도 페이지는 렌더
    }
  };
}

const md = require("markdown-it")().use(basesPlugin, { getNotes: env => env.notes });
console.log(md.render("```base\nviews:\n  - type: table\n    order: [file.name]\n```", { notes }));
```

---

## 16. bases-engine 지도

```
src/helpers/
├── basesPlugin.js          markdown-it fence 'base' → renderBaseBlock (renderCache)
│                           notes = linkUtils._basesNotesWithLinks || env.basesNotes
└── bases-engine/
    ├── index.js            공개 API: parseExpression, evalExpr, evalFilter, executeBaseQuery, renderViews
    ├── exprParser.js       jsep 래퍼 + 에러 메시지
    ├── exprEval.js         evalExpr(AST, note, formulas, context)
    │                       ├─ resolveFileProperty / resolveFileMethod  (file.*)
    │                       ├─ callMethod (문자열·숫자·배열·날짜·링크 메서드)
    │                       ├─ callGlobalFunction (today, now, date, if, link, image, number, min, max, list)
    │                       └─ valuesEqual, coerceDate, formatDate
    ├── queryEngine.js      executeBaseQuery: YAML → views[{rows, groups, summaries}]
    │                       filterASTCache, matchesFilter(and/or/not), applySorting, applyGrouping, computeSummaries
    ├── views.js            renderViews: table / cards / list + 그룹 헤더 + 요약 바
    ├── noteLinks.js        parseWikilink, createNoteIndex(이름→노트), wikilinkDisplayTitle
    ├── noteMetadata.js     pickNoteMetadata: Eleventy 캐스케이드 내부 키 제거
    ├── imageIndex.js       img/user 스캔 → 짧은 경로 위키링크 커버 이미지 해석
    └── __tests__/          파서·평가기·엔진·뷰·링크·이미지 테스트 7종
```

**데이터 흐름 전체**

```mermaid
flowchart LR
  N[collections.note] --> PM[pickNoteMetadata] --> BN[basesNotes]
  G[computeGraph] -->|_links/_backlinks 주입| BNL[_basesNotesWithLinks]
  BN --> BP
  BNL --> BP[basesPlugin fence]
  BP --> Q[executeBaseQuery]
  Q --> V[renderViews] --> H[HTML]
  G -->|```base 결과 URL을 링크로| GR[graph.json 엣지]
```

> 💡 흥미로운 순환: 그래프는 Bases 쿼리 결과를 **링크로 간주**해 엣지를 추가하고, Bases 쿼리는 그래프의 **백링크를 조회**할 수 있습니다. 이를 위해 `computeGraph`는 3-pass로 동작합니다(6장, 아키텍처 문서 6.3절).

---

## 17. 연습 문제

1. **(★★★)** 3~4절의 손 파서에 `? :` 삼항 연산자를 추가하세요(우선순위는 `||`보다 낮게, 오른쪽 결합).
2. **(★★★)** 평가기에 `file.wordCount`를 추가하고 정렬·요약에 사용해 보세요. 프로젝트 `exprEval.js`에 같은 기능을 추가하고 Vitest 테스트를 작성하세요.
3. **(★★★★)** 파서 에러 메시지에 **열 위치와 캐럿 표시**를 추가하세요.
   ```
   file.name.contains("장"
                           ^ ')'가 필요합니다
   ```
4. **(★★★★)** 상수 접기(constant folding) 최적화: `1 + 2 * 3`처럼 리터럴만으로 된 부분 트리를 파싱 직후 미리 계산하는 `optimize(ast)`를 작성하세요.
5. **(★★★★★)** AST를 JS 클로저로 **컴파일**하는 `compile(ast) → (ctx) => value`를 작성하고, 트리 워킹 평가기 대비 1만 노트 × 10만 회 평가 성능을 비교하세요(eval/new Function 금지).
6. **(★★★★★)** 10절의 보안 공격 문자열들(`constructor`, `__proto__`, `toString.call`)로 프로젝트 `exprEval.js`를 퍼징하는 테스트를 작성하고 결과를 보고하세요.

### 정답 예시

```js
// 4: 상수 접기
function optimize(ast) {
  switch (ast.type) {
    case "BinaryExpression": {
      const left = optimize(ast.left), right = optimize(ast.right);
      if (left.type === "Literal" && right.type === "Literal" && !["&&", "||"].includes(ast.operator)) {
        return { type: "Literal", value: evaluate({ ...ast, left, right }, {}) };
      }
      return { ...ast, left, right };
    }
    case "UnaryExpression": {
      const argument = optimize(ast.argument);
      return argument.type === "Literal" ? { type: "Literal", value: evaluate({ ...ast, argument }, {}) } : { ...ast, argument };
    }
    default: return ast;
  }
}

// 5: 클로저 컴파일
function compile(ast) {
  switch (ast.type) {
    case "Literal": { const v = ast.value; return () => v; }
    case "Identifier": { const n = ast.name; return ctx => ctx.lookup(n); }
    case "BinaryExpression": {
      const l = compile(ast.left), r = compile(ast.right);
      switch (ast.operator) {
        case "&&": return c => l(c) && r(c);
        case "||": return c => l(c) || r(c);
        case ">":  return c => l(c) > r(c);
        case "+":  return c => l(c) + r(c);
        // ...
      }
    }
    // MemberExpression, CallExpression … 동일 패턴
  }
}
// 트리를 매번 switch로 해석하는 대신, 한 번 만든 클로저 체인을 반복 호출 → 보통 수 배 빠름
```

---

## 18. 체크리스트와 더 읽을거리

- [ ] 렉서·파서·AST·평가기의 역할을 구분하고 각각 구현할 수 있다
- [ ] 연산자 우선순위와 결합 방향을 재귀 하강으로 구현할 수 있다
- [ ] jsep AST 노드 타입과 필드를 안다
- [ ] 단락 평가, null-safe 접근, 0 나누기 처리를 설계할 수 있다
- [ ] 평가기(언어)와 컨텍스트(도메인)를 분리할 수 있다
- [ ] eval 없는 화이트리스트 평가기가 왜 안전한지 설명할 수 있다
- [ ] AST 캐싱·부정 캐싱·렌더 캐싱의 계층을 설계할 수 있다
- [ ] 필터 블록(and/or/not), 다중 키 정렬, 그룹, 요약을 구현할 수 있다
- [ ] 출력 시 모든 사용자 데이터를 이스케이프한다

**더 읽을거리**

- *Crafting Interpreters* (Robert Nystrom) — https://craftinginterpreters.com (무료, 강력 추천)
- Pratt Parsing: “Simple but Powerful Pratt Parsing” (matklad)
- jsep: https://ericsmekens.github.io/jsep/
- ESTree 명세: https://github.com/estree/estree
- AST Explorer: https://astexplorer.net

← [9장](09_HTML_후처리와_이미지_최적화.md) · [11장. Vitest →](11_Vitest_테스트_주도_개발.md)
