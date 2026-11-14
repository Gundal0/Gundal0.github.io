# 1장. JavaScript 완전정복 — 변수부터 비동기·메모이제이션까지

> **난이도**: ★ → ★★★★
> **선수 지식**: 없음
> **이 장을 마치면**: 이 프로젝트의 `src/helpers/*.js`를 막힘없이 읽고, 같은 수준의 코드를 직접 작성할 수 있다.

---

## 목차

1. [JavaScript는 어떤 언어인가](#1-javascript는-어떤-언어인가)
2. [값과 타입](#2-값과-타입)
3. [변수 선언: let, const, var](#3-변수-선언-let-const-var)
4. [연산자와 형 변환의 함정](#4-연산자와-형-변환의-함정)
5. [제어 흐름](#5-제어-흐름)
6. [함수 — 일급 객체](#6-함수--일급-객체)
7. [스코프와 클로저](#7-스코프와-클로저)
8. [객체](#8-객체)
9. [배열과 고차 함수](#9-배열과-고차-함수)
10. [구조 분해·스프레드·나머지](#10-구조-분해스프레드나머지)
11. [문자열과 템플릿 리터럴](#11-문자열과-템플릿-리터럴)
12. [정규 표현식](#12-정규-표현식)
13. [Map, Set, WeakMap](#13-map-set-weakmap)
14. [클래스와 프로토타입](#14-클래스와-프로토타입)
15. [this의 규칙](#15-this의-규칙)
16. [예외 처리](#16-예외-처리)
17. [이터레이터와 제너레이터](#17-이터레이터와-제너레이터)
18. [비동기 프로그래밍: 콜백 → Promise → async/await](#18-비동기-프로그래밍)
19. [이벤트 루프](#19-이벤트-루프)
20. [모듈](#20-모듈)
21. [실무 패턴: 메모이제이션·캐시·데코레이터](#21-실무-패턴)
22. [브라우저 JavaScript와 DOM](#22-브라우저-javascript와-dom)
23. [연습 문제](#23-연습-문제)
24. [체크리스트와 더 읽을거리](#24-체크리스트와-더-읽을거리)

---

## 1. JavaScript는 어떤 언어인가

| 특성 | 설명 |
|---|---|
| 동적 타입 | 변수에 타입이 없고 **값**에 타입이 있다 |
| 멀티 패러다임 | 명령형 + 객체지향(프로토타입) + 함수형 |
| 싱글 스레드 + 이벤트 루프 | 한 번에 하나의 코드만 실행, I/O는 비동기 |
| 실행 환경 | 브라우저(DOM, fetch), Node.js(fs, path), Deno, Bun … |
| 표준 | ECMAScript (매년 ES2015, ES2016 … 으로 개정) |

이 프로젝트에서는 **두 환경**에서 JavaScript가 실행됩니다.

```
빌드 타임 (Node.js)          런타임 (브라우저)
.eleventy.js                 graphScript.njk 안의 <script type="module">
src/helpers/*.js             searchContainer.njk 안의 <script>
```

첫 프로그램:

```js
// hello.js
console.log("Hello, Digital Garden!");
// 실행: node hello.js
```

---

## 2. 값과 타입

JavaScript의 타입은 **원시 타입 7개 + 객체** 입니다.

| 타입 | 예 | `typeof` |
|---|---|---|
| `number` | `42`, `3.14`, `NaN`, `Infinity` | `"number"` |
| `bigint` | `9007199254740993n` | `"bigint"` |
| `string` | `"abc"`, `'abc'`, `` `abc` `` | `"string"` |
| `boolean` | `true`, `false` | `"boolean"` |
| `undefined` | `undefined` | `"undefined"` |
| `null` | `null` | `"object"` ← 역사적 버그 |
| `symbol` | `Symbol("id")` | `"symbol"` |
| object | `{}`, `[]`, `function(){}`, `new Map()` | `"object"` / `"function"` |

```js
console.log(typeof 42);          // "number"
console.log(typeof "hi");        // "string"
console.log(typeof null);        // "object"  (주의!)
console.log(Array.isArray([]));  // true — 배열 판별은 이렇게
console.log(0.1 + 0.2);          // 0.30000000000000004 (IEEE 754 부동소수점)
console.log(Number.isNaN(Number("abc"))); // true
```

**원시 값은 불변(immutable), 값으로 복사**되고 **객체는 참조로 복사**됩니다.

```js
let a = "x"; let b = a; b = "y";
console.log(a); // "x"

const o1 = { n: 1 }; const o2 = o1; o2.n = 2;
console.log(o1.n); // 2  ← 같은 객체를 가리킴
```

> 🔍 **프로젝트 코드** — `filetreeUtils.js`의 `assignNested`는 이 “참조” 성질을 이용해 `obj = obj[key]`로 내려가며 중첩 객체를 만듭니다(8절에서 다시 다룸).

---

## 3. 변수 선언: let, const, var

```js
const PI = 3.14;    // 재할당 불가 (객체 내부 변경은 가능)
let count = 0;      // 재할당 가능, 블록 스코프
var old = 1;        // 함수 스코프, 호이스팅 — 새 코드에서는 쓰지 않는다
```

| | `const` | `let` | `var` |
|---|---|---|---|
| 스코프 | 블록 `{}` | 블록 | 함수 |
| 재할당 | ✗ | ✓ | ✓ |
| 선언 전 접근 | TDZ 에러 | TDZ 에러 | `undefined` |

```js
const cfg = { minify: true };
cfg.minify = false;      // OK — 객체 내부 변경
// cfg = {};             // TypeError: Assignment to constant variable.
Object.freeze(cfg);      // 진짜 불변이 필요하면 freeze (얕은 동결)
```

> 💡 **규칙**: 기본은 `const`, 재할당이 필요할 때만 `let`. 이 프로젝트도 이 규칙을 따릅니다 (`.eleventy.js`의 `const markdownIt = require(...)`).

---

## 4. 연산자와 형 변환의 함정

### 4.1 동등 비교

```js
console.log(0 == "0");     // true  (암묵적 형 변환)
console.log(0 === "0");    // false (타입까지 비교)
console.log(null == undefined);  // true
console.log(null === undefined); // false
```

> ⚠️ 항상 `===`를 쓰세요. 이 프로젝트의 오래된 코드에는 `process.env.NOTE_ICON_TITLE == "true"` 같은 `==`가 남아 있는데, 환경 변수는 항상 문자열이라 결과는 같지만 습관으로 들이면 안 됩니다.

### 4.2 Truthy / Falsy

Falsy 값은 **8개**뿐: `false, 0, -0, 0n, "", null, undefined, NaN`. 나머지는 전부 truthy(`"false"`, `[]`, `{}`도 truthy!).

```js
if ("false") console.log("문자열 'false'는 truthy"); // 출력됨
```

> 🔍 **프로젝트 코드** — 환경 변수는 문자열이라 `process.env.X === "true"`로 비교합니다 (`notes.11tydata.js`).
> ```js
> let settingValue = noteSetting || (globalSetting === "true" && noteSetting !== false);
> ```
> `noteSetting`이 `true`면 즉시 `true`, 명시적 `false`면 전역값을 무시합니다. 진리표를 직접 그려 보세요.

### 4.3 논리 연산자는 “값”을 반환한다

```js
console.log("a" || "b");    // "a"   (첫 truthy)
console.log("" || "b");     // "b"
console.log("a" && "b");    // "b"   (마지막 값 또는 첫 falsy)
console.log(0 ?? 10);       // 0     (?? 는 null/undefined 일 때만 대체)
console.log(0 || 10);       // 10
```

```js
// 프로젝트 패턴: 기본값
const siteName = process.env.SITE_NAME_HEADER || "Digital Garden";
```

### 4.4 옵셔널 체이닝 `?.`

```js
const note = { data: {} };
console.log(note.data.tags?.length);      // undefined (에러 없음)
console.log(note.template?.read?.());     // undefined
```

> 🔍 `.eleventy.js`: `t.querySelector("thead")?.classList.add("table-view-thead");`

---

## 5. 제어 흐름

```js
// if / else if / else
const n = 7;
if (n % 2 === 0) console.log("짝수");
else console.log("홀수");

// 삼항
const parity = n % 2 === 0 ? "짝수" : "홀수";

// switch — 문자열 분기에 유용 (bases-engine/exprEval.js가 대표적)
function kind(ast) {
  switch (ast.type) {
    case "Literal":    return "리터럴";
    case "Identifier": return "식별자";
    default:           return "기타";
  }
}

// 반복문
for (let i = 0; i < 3; i++) console.log(i);
for (const ch of "abc") console.log(ch);           // 값 순회 (iterable)
for (const key in { a: 1, b: 2 }) console.log(key); // 키 순회 (객체)

let i = 0;
while (i < 3) i++;

// 레이블 없이 break / continue
for (const x of [1, 2, 3, 4]) {
  if (x === 2) continue;
  if (x === 4) break;
  console.log(x); // 1, 3
}
```

> ⚠️ 배열에 `for...in`을 쓰지 마세요(인덱스가 문자열, 상속 속성까지 순회). 배열은 `for...of` 또는 `forEach/map`.

---

## 6. 함수 — 일급 객체

함수는 **값**입니다. 변수에 담고, 인자로 넘기고, 반환할 수 있습니다.

```js
// 1) 함수 선언문 (호이스팅됨)
function add(a, b) { return a + b; }

// 2) 함수 표현식
const sub = function (a, b) { return a - b; };

// 3) 화살표 함수 (this를 바인딩하지 않음)
const mul = (a, b) => a * b;
const square = x => x * x;
const makeObj = () => ({ ok: true });   // 객체 반환 시 괄호 필수

// 기본 매개변수 & 나머지 매개변수
function greet(name = "guest", ...rest) {
  return `hi ${name} (+${rest.length})`;
}
console.log(greet());              // hi guest (+0)
console.log(greet("kim", 1, 2));   // hi kim (+2)

// 고차 함수: 함수를 받거나 반환
const twice = f => x => f(f(x));
console.log(twice(square)(3));     // 81
```

> 🔍 **프로젝트 코드** — `.eleventy.js` 는 함수를 export 합니다. Eleventy가 이 함수를 호출하면서 설정 객체를 넘겨 줍니다.
> ```js
> module.exports = function (eleventyConfig) { ... return { dir: {...} }; };
> ```
> 또한 markdown-it 플러그인은 “`md`를 받는 함수”입니다: `.use(function (md) { ... })`.

---

## 7. 스코프와 클로저

**클로저** = 함수가 자신이 *정의된* 환경의 변수를 기억하는 것.

```js
function makeCounter() {
  let count = 0;                  // 외부에서 접근 불가 (private)
  return {
    inc: () => ++count,
    get: () => count,
  };
}
const c = makeCounter();
c.inc(); c.inc();
console.log(c.get()); // 2
```

클로저의 대표 활용: **상태를 숨긴 모듈**, **캐시**, **부분 적용**.

```js
// 부분 적용
const withPrefix = prefix => s => `${prefix}${s}`;
const toNoteUrl = withPrefix("/notes/");
console.log(toNoteUrl("hello")); // /notes/hello
```

> 🔍 **프로젝트 코드** — `pluginLoader.js` 맨 위의 `let cache = null;`은 모듈 스코프 변수입니다. `loadPlugins()`가 클로저처럼 이 변수를 기억해 두고, 두 번째 호출부터는 디스크를 다시 읽지 않습니다.

### 7.1 고전적 함정: 루프와 var

```js
var fs1 = [];
for (var i = 0; i < 3; i++) fs1.push(() => i);
console.log(fs1.map(f => f())); // [3,3,3]

const fs2 = [];
for (let j = 0; j < 3; j++) fs2.push(() => j);
console.log(fs2.map(f => f())); // [0,1,2]  ← let은 반복마다 새 바인딩
```

---

## 8. 객체

```js
const note = {
  title: "Rust 1장",
  tags: ["rust", "note"],
  "dg-publish": true,             // 하이픈이 있는 키는 따옴표
  url() { return "/notes/rust-1"; }, // 메서드 축약
};

console.log(note.title);
console.log(note["dg-publish"]);  // 대괄호 표기
const key = "title";
console.log(note[key]);           // 동적 키

// 계산된 속성 이름
const field = "permalink";
const meta = { [field]: "/toc/" };

// 속성 존재 확인
console.log("title" in note);                                   // true
console.log(Object.prototype.hasOwnProperty.call(note, "title")); // true (가장 안전)
console.log(Object.hasOwn(note, "title"));                       // ES2022

// 순회
for (const [k, v] of Object.entries({ a: 1, b: 2 })) console.log(k, v);
console.log(Object.keys(note), Object.values({ a: 1 }));

// 복사 & 병합
const copy = { ...note, title: "변경" };      // 얕은 복사
const deep = structuredClone({ a: { b: 1 } }); // 깊은 복사 (Node 17+)
```

> 🔍 **프로젝트 코드** — 경로 배열로 중첩 객체 만들기 (`filetreeUtils.js`):
> ```js
> function assignNested(obj, keyPath, value) {
>   const lastKeyIndex = keyPath.length - 1;
>   for (let i = 0; i < lastKeyIndex; ++i) {
>     const key = keyPath[i];
>     if (!(key in obj)) obj[key] = { isFolder: true };
>     obj = obj[key];          // 참조를 따라 한 단계 내려간다
>   }
>   obj[keyPath[lastKeyIndex]] = value;
> }
> const tree = {};
> assignNested(tree, ["rust", "1장.md"], { isNote: true });
> assignNested(tree, ["rust", "2장.md"], { isNote: true });
> // → { rust: { isFolder: true, "1장.md": {...}, "2장.md": {...} } }
> ```

> 🔍 `hasOwnProperty.call` 패턴은 `pluginLoader.js`의 `resolveSettings`에서 사용됩니다. `registrySettings.hasOwnProperty(...)`를 직접 호출하지 않는 이유: 객체가 `hasOwnProperty`라는 키를 갖거나 `Object.create(null)`로 만들어졌으면 깨지기 때문입니다.

---

## 9. 배열과 고차 함수

```js
const nums = [5, 1, 10, 2];

nums.push(7);              // 끝에 추가 (변경)
nums.pop();                // 끝 제거
nums.unshift(0);           // 앞 추가
nums.shift();              // 앞 제거
console.log(nums.slice(1, 3));   // [1,10] 복사본
console.log(nums.includes(10));  // true
console.log(nums.indexOf(2));    // 3
console.log(nums.at(-1));        // 2 (마지막)
```

### 9.1 map / filter / reduce / find / some / every

```js
const notes = [
  { title: "B", hide: false, links: 3 },
  { title: "a", hide: true,  links: 0 },
  { title: "C", hide: false, links: 5 },
];

const visible = notes.filter(n => !n.hide);
const titles  = visible.map(n => n.title);
const total   = notes.reduce((sum, n) => sum + n.links, 0);
const first   = notes.find(n => n.links > 4);
const anyHidden = notes.some(n => n.hide);
const allHaveTitle = notes.every(n => n.title);

console.log(titles, total, first.title, anyHidden, allHaveTitle);
// [ 'B', 'C' ] 8 C true true

// flatMap: map 후 1단계 평탄화
console.log([[1, 2], [3]].flatMap(x => x)); // [1,2,3]
```

### 9.2 정렬

`sort`는 **원본을 변경**하고, 비교 함수가 없으면 **문자열로 비교**합니다.

```js
console.log([10, 9, 1].sort());            // [1, 10, 9]  ← 함정!
console.log([10, 9, 1].sort((a, b) => a - b)); // [1, 9, 10]

// 대소문자/언어 무시 비교
const t = ["b", "A", "c"];
t.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
console.log(t); // [ 'A', 'b', 'c' ]

// 원본 보존: toSorted (ES2023) 또는 slice().sort()
const sorted = t.slice().sort();
```

> 🔍 **프로젝트 코드** — `pluginLoader.js`의 다중 키 정렬:
> ```js
> .slice()
> .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
> ```
> `order`가 같으면(`0`이 falsy) `||` 뒤의 id 비교로 넘어갑니다. **다중 정렬 키를 `||`로 잇는 관용구**입니다.

### 9.3 직접 구현하는 자연 정렬 (Natural Sort)

파일 트리에서 “2장”이 “10장”보다 앞에 오게 하려면 숫자 덩어리를 숫자로 비교해야 합니다.

```js
const naturalCompare = (a, b) => {
  const A = a.toLowerCase().match(/(\d+|\D+)/g) || [];
  const B = b.toLowerCase().match(/(\d+|\D+)/g) || [];
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    const x = A[i] || "", y = B[i] || "";
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) {
      const d = parseInt(x, 10) - parseInt(y, 10);
      if (d !== 0) return d;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
};

console.log(["10장", "2장", "1장"].sort(naturalCompare)); // [ '1장', '2장', '10장' ]
```

> 이는 `filetreeUtils.js`의 `naturalCompare`를 단순화한 것입니다. 실무에서는 `new Intl.Collator(undefined, { numeric: true }).compare`도 같은 일을 합니다.

---

## 10. 구조 분해·스프레드·나머지

```js
// 배열 구조 분해
const [fileName, header] = "노트#소제목".split("#");
const [first, ...others] = [1, 2, 3];          // others = [2,3]
let x = 1, y = 2; [x, y] = [y, x];             // swap

// 객체 구조 분해 + 이름 바꾸기 + 기본값
const { title, hide = false, data: { tags } = {} } = { title: "T", data: { tags: ["a"] } };

// 함수 매개변수에서
function loadPlugins({ force = false, root = "src/plugins" } = {}) {
  return `${root} force=${force}`;
}
console.log(loadPlugins());                 // src/plugins force=false
console.log(loadPlugins({ force: true }));  // src/plugins force=true

// 스프레드
const merged = { ...{ a: 1 }, ...{ b: 2 } };
const all = [...[1, 2], ...[3]];
console.log(Math.max(...[3, 9, 1]));        // 9
```

> 🔍 위 `loadPlugins` 시그니처는 `pluginLoader.js`의 실제 코드입니다. `= {}` 기본값이 없으면 인자 없이 호출할 때 `undefined`를 구조 분해하다 TypeError가 납니다.

> 🔍 `.eleventy.js` 이미지 규칙: `const [fileName, ...widthAndMetaData] = imageName.split("|");` — `"img.png|alt|300"`을 파일명과 나머지로 나눕니다.

---

## 11. 문자열과 템플릿 리터럴

```js
const s = "  Digital Garden  ";
s.trim();                 // "Digital Garden"
s.toLowerCase();
"a,b,c".split(",");       // ['a','b','c']
"abc".startsWith("a");    // true
"note.md".endsWith(".md");
"abc".includes("b");
"x".padStart(3, "0");     // "00x"
"a-b-c".replaceAll("-", "/"); // "a/b/c"
"hello".slice(1, -1);     // "ell"

// 템플릿 리터럴: 보간과 여러 줄
const name = "kim";
const html = `
  <a class="internal-link" href="/notes/${name}">
    ${name.toUpperCase()}
  </a>`;
```

> 🔍 **프로젝트 코드** — `.eleventy.js`의 `getAnchorLink`는 객체를 HTML 속성 문자열로 만듭니다:
> ```js
> `<a ${Object.keys(attributes).map(key => `${key}="${attributes[key]}"`).join(" ")}>${innerHTML}</a>`
> ```
> 템플릿 리터럴 **안에** 또 템플릿 리터럴이 중첩되어 있습니다.

### 11.1 태그드 템플릿 (심화)

```js
function html(strings, ...values) {
  const esc = v => String(v).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  return strings.reduce((out, str, i) => out + str + (i < values.length ? esc(values[i]) : ""), "");
}
console.log(html`<p>${"<script>"}</p>`); // <p>&lt;script&gt;</p>
```

> XSS를 막는 **이스케이프**는 웹 개발의 기본입니다. 이 프로젝트의 `bases-engine/views.js`와 `basesPlugin.js`에도 `escapeHtml` 함수가 있습니다.

---

## 12. 정규 표현식

이 프로젝트는 **정규식 덩어리**입니다. 위키링크, 태그, 콜아웃, md 링크 모두 정규식으로 찾습니다.

### 12.1 기본 문법

| 패턴 | 의미 | 예 |
|---|---|---|
| `.` | 아무 문자 1개 | `a.c` → abc |
| `*` `+` `?` | 0+ / 1+ / 0~1 | `ab*` |
| `*?` `+?` | 게으른(lazy) 수량자 | `\[\[(.*?)\]\]` |
| `[abc]` `[^abc]` | 문자 클래스 / 부정 | |
| `\d \w \s` | 숫자 / 단어 / 공백 | |
| `^ $` | 시작 / 끝 | |
| `( )` | 캡처 그룹 | |
| `(?: )` | 비캡처 그룹 | |
| `(?=…)` `(?!…)` | 전방 탐색 / 부정 전방 | |
| `(?<=…)` `(?<!…)` | 후방 탐색 / 부정 후방 | |
| 플래그 `g i m s u` | 전역 / 대소문자무시 / 여러줄 / dotAll / 유니코드 | |

### 12.2 사용 메서드

```js
const re = /\[\[(.*?)\|(.*?)\]\]/g;
const text = "참고: [[rust/1장|1장]] 그리고 [[TOC|목차]]";

console.log(re.test(text));                 // true
re.lastIndex = 0;                           // g 플래그 정규식은 상태를 가진다!

console.log(text.match(re));                // ['[[rust/1장|1장]]', '[[TOC|목차]]']

for (const m of text.matchAll(re)) {
  console.log(m[1], "→", m[2]);             // rust/1장 → 1장 ...
}

const out = text.replace(re, (match, file, title) => `<a href="/notes/${file}">${title}</a>`);
console.log(out);
```

> ⚠️ **`g` 플래그 정규식의 `lastIndex` 함정**: `exec`/`test`를 반복 호출하면 마지막 위치를 기억합니다. 그래서 `linkUtils.js`에는 `markdownMdLinkRegex.lastIndex = 0;`, `iframeSrcRegex.lastIndex = 0;` 같은 리셋 코드가 있습니다.

### 12.3 프로젝트 정규식 해부

```js
// linkUtils.js — 이미지가 아닌 .md 링크
const markdownMdLinkRegex =
  /(?<!\!)\[[^\]]*\]\(\s*([^)\s]+?\.(?:md|markdown))(#[^)\s]*)?\s*\)/gi;
```

| 조각 | 의미 |
|---|---|
| `(?<!\!)` | 앞에 `!`가 없을 것 (이미지 `![..](..)` 제외) |
| `\[[^\]]*\]` | `[링크 텍스트]` |
| `\(\s*` | 여는 괄호 + 공백 |
| `([^)\s]+?\.(?:md\|markdown))` | **그룹1**: `.md` 로 끝나는 대상 |
| `(#[^)\s]*)?` | **그룹2**: 선택적 `#앵커` |
| `\s*\)` | 닫는 괄호 |

```js
const tagRegex = /(^|\s|\>)(#[^\s!@#$%^&*()=+\.,\[{\]};:'"?><]+)(?!([^<]*>))/g;
```

- `(^|\s|\>)` : 줄 시작, 공백, 또는 태그 닫힘 `>` 뒤에서만
- `(#[^…]+)` : `#`과 허용 문자들
- `(?!([^<]*>))` : **HTML 태그 속성 안이 아닐 것** (예: `<a href="#x">` 안의 `#x` 제외)

```js
// 직접 실험
const tagRegex = /(^|\s|\>)(#[^\s!@#$%^&*()=+\.,\[{\]};:'"?><]+)(?!([^<]*>))/g;
const html = '<p>#rust 공부 <a href="#anchor">링크</a> #async</p>';
console.log(html.replace(tagRegex, (m, pre, tag) => `${pre}<a class="tag">${tag}</a>`));
// <p><a class="tag">#rust</a> 공부 <a href="#anchor">링크</a> <a class="tag">#async</a></p>
```

### 12.4 Named group과 sticky (심화)

```js
const m = "2026-11-14".match(/(?<y>\d{4})-(?<mo>\d{2})-(?<d>\d{2})/);
console.log(m.groups.y, m.groups.mo); // 2026 11
```

> 💡 정규식은 강력하지만 **중첩 구조(괄호 짝, HTML 트리)**에는 한계가 있습니다. 그래서 이 프로젝트도 HTML 변환은 결국 `node-html-parser`(9장), 표현식은 `jsep`(10장)이라는 진짜 파서를 씁니다.

---

## 13. Map, Set, WeakMap

| 자료구조 | 키 | 특징 | 프로젝트 사용처 |
|---|---|---|---|
| `Object` | 문자열/심볼 | 프로토타입 키 충돌 위험 | `nodes[url]` |
| `Map` | **모든 값** | 삽입 순서 유지, `size` | slugify 캐시, minify 캐시, anchor 캐시 |
| `Set` | - | 중복 없는 값 집합 | `neighbors`, `backLinks`, `KNOWN_SLOTS` |
| `WeakMap` | **객체만** | 키 객체가 GC되면 항목도 사라짐, 순회 불가 | `graphCache`, `fileTreeCache` |

```js
const m = new Map();
m.set("a", 1).set({ id: 1 }, "객체 키");
console.log(m.get("a"), m.has("a"), m.size);
m.delete("a");
for (const [k, v] of m) console.log(k, v);

const s = new Set([1, 2, 2, 3]);
console.log(s.size, [...s]);   // 3 [1,2,3]  — 배열 중복 제거 관용구
s.add(4); s.has(4);

// Set → Array, 중복 링크 제거
const links = ["/a", "/b", "/a"];
console.log(Array.from(new Set(links))); // ['/a','/b']
```

### 13.1 WeakMap으로 “빌드 단위 캐시” 만들기

```js
const cache = new WeakMap();

function expensive(notes) {
  console.log("계산!");
  return notes.length * 2;
}

function getResult(notes) {
  if (!cache.has(notes)) cache.set(notes, expensive(notes));
  return cache.get(notes);
}

let build1 = [1, 2, 3];
getResult(build1); // 계산!
getResult(build1); // (캐시)
let build2 = [1, 2, 3, 4];  // 새 빌드 = 새 배열 객체
getResult(build2); // 계산!
build1 = null;     // 이제 build1 배열과 그 캐시 항목은 GC 대상
```

> 🔍 이것이 `linkUtils.js`의 `getGraph`가 쓰는 기법입니다. 주석: *“Cache the in-flight promise keyed on the collection array itself: each build creates a fresh collections array, so the cache self-invalidates and old entries get GC'd.”* — Eleventy가 **페이지마다** `graph`를 계산하려 해도, 같은 빌드의 `collections.note` 배열은 같은 객체이므로 단 1번만 계산됩니다. O(N²) → O(N).

---

## 14. 클래스와 프로토타입

```js
class Node {
  #secret = 0;                       // private 필드 (ES2022)
  static count = 0;                  // 정적 필드

  constructor(url, title) {
    this.url = url;
    this.title = title;
    this.backLinks = new Set();
    Node.count++;
  }

  addBacklink(url) { this.backLinks.add(url); return this; }   // 메서드 체이닝
  get size() { return this.backLinks.size; }                  // getter
  toString() { return `${this.title}(${this.size})`; }
}

class HomeNode extends Node {
  constructor(url, title) {
    super(url, title);               // 부모 생성자 먼저
    this.home = true;
  }
  toString() { return "🏠 " + super.toString(); }
}

const h = new HomeNode("/", "TOC").addBacklink("/a").addBacklink("/b");
console.log(String(h), Node.count); // 🏠 TOC(2) 1
```

클래스는 **프로토타입의 문법 설탕**입니다.

```js
console.log(Object.getPrototypeOf(h) === HomeNode.prototype);       // true
console.log(Object.getPrototypeOf(HomeNode.prototype) === Node.prototype); // true
```

> 💡 이 프로젝트는 클래스를 거의 쓰지 않고 **함수 + 평범한 객체(plain object)** 중심으로 작성되었습니다. 데이터(노트, 노드)를 JSON으로 그대로 직렬화해야 하기 때문입니다(`graph.json`). 클래스 인스턴스는 `JSON.stringify` 시 메서드·private 필드가 사라지고 Set은 `{}`가 됩니다 — 그래서 `computeGraph` 끝에서 `Array.from(nodes[k].neighbors)`로 Set을 배열로 바꿉니다.

---

## 15. this의 규칙

`this`는 **어떻게 호출되었는지**로 결정됩니다(화살표 함수 제외).

| 호출 방식 | `this` |
|---|---|
| `obj.method()` | `obj` |
| `fn()` | `undefined`(strict) / 전역 |
| `new Fn()` | 새 객체 |
| `fn.call(x)` / `apply` / `bind` | `x` |
| 화살표 함수 | **바깥 스코프의 this** |

```js
const page = {
  url: "/a",
  normal() { return this.url; },
  arrow: () => typeof this,          // 모듈 스코프의 this
};
console.log(page.normal());           // /a
const f = page.normal;
// f();                               // TypeError (this가 undefined)
console.log(f.call({ url: "/b" }));   // /b
```

> 🔍 **프로젝트 코드에서 매우 중요** — Eleventy 필터 안에서 `this.page`에 접근하려면 반드시 `function`을 써야 합니다.
> ```js
> eleventyConfig.addFilter("resolveMdLinks", function (str, pageInputPath) {
>   const inputPath = pageInputPath || (this.page && this.page.inputPath);  // ← this 사용
> });
> eleventyConfig.addTransform("obsidian-html", async function (str) {
>   if (!isMarkdownPage(this.page.inputPath)) return str;                    // ← this 사용
> });
> ```
> 화살표 함수로 바꾸면 `this.page`가 `undefined`가 되어 깨집니다. 반면 `jsonMinifier`는 `this`를 쓰지 않으므로 `async (content, outputPath) => {}` 화살표 함수로 되어 있습니다.

---

## 16. 예외 처리

```js
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.warn(`[json] 파싱 실패: ${error.message}`);
    return null;
  } finally {
    // 항상 실행 (자원 정리)
  }
}

// catch 바인딩 생략 (ES2019) — 프로젝트에서 자주 사용
try { JSON.parse("{"); } catch { /* 무시 */ }

// 커스텀 에러
class PluginError extends Error {
  constructor(pluginId, message) {
    super(`${pluginId}: ${message}`);
    this.name = "PluginError";
    this.pluginId = pluginId;
  }
}
try { throw new PluginError("dg-math", "hook failed"); }
catch (e) { console.log(e instanceof PluginError, e.name, e.message); }

// 원인 체인 (ES2022)
try { try { null.x; } catch (e) { throw new Error("상위 실패", { cause: e }); } }
catch (e) { console.log(e.message, "<-", e.cause.message); }
```

> 🔍 **장애 내성 설계** — 이 프로젝트의 핵심 철학은 “**하나가 망가져도 전체 빌드는 성공**”입니다.
> ```js
> // pluginLoader.js
> try {
>   hooks.setupMarkdown(md, hookContext(plugin));
> } catch (error) {
>   warn(`${plugin.id}: setupMarkdown failed (${error.message}); skipping it`);
> }
> ```
> 예외를 **삼키되 반드시 로그를 남기는** 것이 포인트입니다. 아무 말 없이 삼키면(`catch {}`) 디버깅이 지옥이 됩니다. 프로젝트에서 `catch {}`를 쓴 곳은 “실패해도 원래 값을 쓰면 되는” 곳(미니파이 등)뿐입니다.

---

## 17. 이터레이터와 제너레이터

**이터러블** = `[Symbol.iterator]()`를 가진 객체. `for...of`, 스프레드, 구조 분해가 이를 사용합니다.

```js
// 직접 만든 이터러블
const range = {
  from: 1, to: 3,
  *[Symbol.iterator]() {                 // 제너레이터 메서드
    for (let v = this.from; v <= this.to; v++) yield v;
  },
};
console.log([...range]); // [1,2,3]

// 제너레이터: 실행을 멈췄다(yield) 재개하는 함수
function* idGen() {
  let id = 0;
  while (true) yield id++;
}
const ids = idGen();
console.log(ids.next().value, ids.next().value); // 0 1
```

### 17.1 재귀 제너레이터로 디렉터리 순회

```js
const fs = require("fs");
const path = require("path");

function* walkMarkdownFiles(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;                                 // 없는 폴더는 조용히 종료
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkMarkdownFiles(full);   // 위임
    else if (/\.(md|markdown)$/i.test(entry.name)) yield full;
  }
}

for (const file of walkMarkdownFiles(".")) {
  console.log(file);
  break;   // ← 제너레이터는 "게으르다": 필요한 만큼만 디스크를 읽는다
}
```

> 🔍 위 코드는 `src/helpers/homePage.js`와 동일합니다. `hasHomePageNote`는 홈 노트를 **찾는 즉시 `return true`** 하므로, 제너레이터 덕에 나머지 파일은 읽지도 않습니다. 배열을 먼저 다 만드는 방식보다 메모리·시간 모두 유리합니다.

---

## 18. 비동기 프로그래밍

### 18.1 왜 비동기인가

파일 읽기, 네트워크, 이미지 변환은 느립니다. 싱글 스레드인 JS가 기다리는 동안 멈추지 않도록 “나중에 결과를 받는” 방식을 씁니다.

### 18.2 콜백 → Promise → async/await

```js
const fs = require("fs");

// (1) 콜백 — 중첩되면 "콜백 지옥"
fs.readFile("package.json", "utf8", (err, data) => {
  if (err) return console.error(err);
  console.log("콜백:", data.length);
});

// (2) Promise
fs.promises.readFile("package.json", "utf8")
  .then(data => console.log("Promise:", data.length))
  .catch(err => console.error(err));

// (3) async/await — 동기 코드처럼 읽힌다
async function main() {
  try {
    const data = await fs.promises.readFile("package.json", "utf8");
    console.log("await:", data.length);
  } catch (err) {
    console.error(err);
  }
}
main();
```

### 18.3 Promise 직접 만들기

```js
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function fetchFake(url) {
  return new Promise((resolve, reject) => {
    setTimeout(() => (url ? resolve(`<html>${url}</html>`) : reject(new Error("no url"))), 100);
  });
}

(async () => {
  await sleep(50);
  console.log(await fetchFake("/a"));
})();
```

### 18.4 병렬 실행 도구

| API | 동작 |
|---|---|
| `Promise.all([...])` | 모두 성공하면 결과 배열, 하나라도 실패하면 즉시 reject |
| `Promise.allSettled` | 모두 끝날 때까지 기다리고 각각 `{status, value/reason}` |
| `Promise.race` | 가장 먼저 끝난 것 |
| `Promise.any` | 가장 먼저 **성공**한 것 |

```js
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  console.time("순차");
  await sleep(100); await sleep(100);
  console.timeEnd("순차");               // ~200ms

  console.time("병렬");
  await Promise.all([sleep(100), sleep(100)]);
  console.timeEnd("병렬");               // ~100ms
})();
```

### 18.5 fire-and-forget과 나중에 기다리기 (프로젝트 패턴)

```js
const pending = [];

function startJob(name) {
  const p = new Promise((res, rej) =>
    setTimeout(() => (name === "bad" ? rej(new Error(name)) : res(name)), 100)
  ).catch(err => console.warn(`[image] skip ${err.message}`)); // ← unhandled rejection 방지
  pending.push(p);
  return { url: `/img/${name}.webp` };    // 결과 URL은 즉시 계산해 반환
}

console.log(startJob("a"), startJob("bad"));
// ... 다른 작업 ...
(async () => {
  await Promise.all(pending);             // 끝나기 전에 모두 기다린다
  console.log("모든 이미지 완료");
})();
```

> 🔍 `.eleventy.js`의 `transformImage`가 정확히 이 패턴입니다. `Image(src, options)`를 **await하지 않고** `pendingImageJobs`에 넣고, `Image.statsSync()`로 URL만 즉시 계산합니다. 그리고 `eleventy.after` 이벤트에서 `await Promise.all(pendingImageJobs)`. 렌더링과 이미지 변환이 겹쳐서 빨라집니다.
> ⚠️ `.catch()`를 붙이지 않은 Promise가 reject되면 Node.js는 **프로세스를 종료**합니다(unhandled rejection). 주석: *“A rejection here must not become an unhandled rejection, which would fail the whole build.”*

### 18.6 Promise 자체를 캐시하기

```js
const cache = new Map();
function getOnce(key, compute) {
  if (!cache.has(key)) cache.set(key, compute());   // Promise를 저장
  return cache.get(key);
}
// 동시에 10번 호출해도 compute는 1번만 실행된다 (결과가 아니라 "진행 중인 작업"을 공유)
```

> 🔍 `getGraph`: `cached = computeGraph(data); graphCache.set(notes, cached);` — `computeGraph`는 async 함수이므로 **Promise**를 캐시합니다.

### 18.7 비동기 반복

```js
async function readAll(files) {
  const results = [];
  for (const f of files) {
    results.push(await Promise.resolve(f.toUpperCase()));  // 순차 (순서/메모리 제어가 필요할 때)
  }
  return results;
}
// forEach 안의 await는 기다려 주지 않는다! → for...of 또는 Promise.all(map) 사용
```

> 🔍 `computeGraph`는 `for (let idx...) { const templateContent = await v.template.read(); }` 로 **순차** 처리합니다. 수천 개 노트를 동시에 읽으면 메모리가 폭증할 수 있기 때문입니다.

---

## 19. 이벤트 루프

```js
console.log("1 sync");
setTimeout(() => console.log("4 macrotask (timer)"), 0);
Promise.resolve().then(() => console.log("3 microtask"));
queueMicrotask(() => console.log("3' microtask"));
console.log("2 sync");
// 1 sync → 2 sync → 3 microtask → 3' microtask → 4 macrotask
```

```
┌─────────────── 콜 스택 (동기 코드) ───────────────┐
│ 비면 → 마이크로태스크 큐 전부 실행 (Promise.then) │
│      → 매크로태스크 1개 (setTimeout, I/O 콜백)    │
│      → 반복 (브라우저는 사이사이 렌더링)           │
└──────────────────────────────────────────────────┘
```

- Node.js의 I/O(파일, sharp 이미지 처리)는 **libuv 스레드풀**에서 실행되어 메인 스레드를 막지 않습니다.
- 이 프로젝트의 빌드 스크립트 `UV_THREADPOOL_SIZE=16`은 그 스레드풀 크기(기본 4)를 늘려 병렬 I/O를 높입니다.
- CPU를 오래 쓰는 동기 코드(거대한 정규식, JSON.parse)는 이벤트 루프를 **막습니다** → 6.9절의 `preserveLineBreaks` 비활성화 이유.

---

## 20. 모듈

### 20.1 CommonJS (Node 전통 방식, 이 프로젝트의 빌드 코드)

```js
// math.js
function add(a, b) { return a + b; }
module.exports = { add };          // 또는 exports.add = add;

// main.js
const { add } = require("./math");
console.log(add(1, 2));
```

### 20.2 ES Modules (표준, 브라우저와 테스트 코드)

```js
// math.mjs
export function add(a, b) { return a + b; }
export default function sub(a, b) { return a - b; }

// main.mjs
import sub, { add } from "./math.mjs";
const lazy = await import("./math.mjs");   // 동적 import (top-level await는 ESM만)
```

| | CommonJS | ESM |
|---|---|---|
| 문법 | `require` / `module.exports` | `import` / `export` |
| 로딩 | 동기, 런타임 | 비동기, 정적 분석 가능 |
| 확장자 | `.js`(type 미지정), `.cjs` | `.mjs`, 또는 `"type":"module"` |
| 이 프로젝트 | `.eleventy.js`, helpers | `*.test.js`(Vitest가 변환), 브라우저 `<script type="module">` |

> 🔍 `linkUtils.js` 끝에는 `exports.getGraph = getGraph;` 와 `exports._basesNotesWithLinks = null;`이 있고, `computeGraph` 안에서 `exports._basesNotesWithLinks = basesNotes;`로 **나중에 값을 바꿉니다**. `basesPlugin.js`는 `linkUtils._basesNotesWithLinks`를 *호출 시점에* 읽으므로 갱신된 값을 봅니다. (구조 분해로 `const { _basesNotesWithLinks } = require(...)` 했다면 옛 값을 계속 보게 됩니다 — 중요한 차이!)

---

## 21. 실무 패턴

### 21.1 메모이제이션 + 상한

```js
function memoize(fn, max = 1000) {
  const cache = new Map();
  return function (arg) {
    if (cache.has(arg)) return cache.get(arg);
    const result = fn(arg);
    if (cache.size >= max) cache.clear();   // 단순한 상한 정책
    cache.set(arg, result);
    return result;
  };
}

const slowSlug = s => s.trim().toLowerCase().replace(/\s+/g, "-");
const slug = memoize(slowSlug, 50000);
console.log(slug("Hello World"), slug("Hello World")); // 두 번째는 캐시
```

> 🔍 `src/helpers/utils.js`의 `cachedSlugify`(상한 50,000), `.eleventy.js`의 `cachedMinifyJS/CSS`(상한 2,000)가 이 패턴입니다. 주석에 따르면 slugify는 *“one of the most expensive functions in a build”* 였습니다.
> 💡 더 정교한 정책은 **LRU**(가장 오래 안 쓴 것부터 제거)입니다. `Map`은 삽입 순서를 유지하므로 `delete` 후 재삽입으로 간단한 LRU를 만들 수 있습니다 — 연습 문제 4.

### 21.2 복합 캐시 키

```js
const key = `${filePath}\x00${linkTitle || ""}`;   // 절대 등장하지 않는 구분자(NUL)
```

> `"a|b" + "c"`와 `"a" + "|bc"`처럼 **구분자 충돌**을 막으려면 데이터에 나올 수 없는 문자를 구분자로 씁니다 (`anchorAttributesCache`).

### 21.3 데코레이터(래핑) 패턴

```js
const rules = { fence: (code) => `<pre>${code}</pre>` };

const orig = rules.fence;                       // 1) 원래 함수 보관
rules.fence = (code, lang) => {                 // 2) 새 함수로 교체
  if (lang === "mermaid") return `<pre class="mermaid">${code}</pre>`;
  return orig(code, lang);                      // 3) 처리 못 하면 위임
};

console.log(rules.fence("graph TD", "mermaid"));
console.log(rules.fence("let x", "js"));
```

> 🔍 markdown-it 렌더러 확장의 핵심 패턴(8장). `.eleventy.js`, `basesPlugin.js`, `dg-math/index.js` 모두 이렇게 합니다.

### 21.4 순수 함수와 부수 효과 분리

```js
// 테스트하기 쉬운 순수 함수: 입력 → 출력
function frontmatterIsHomePage(data) {
  const tags = data && data.tags;
  if (Array.isArray(tags)) return tags.includes("gardenEntry");
  if (typeof tags === "string") return tags.split(/[,\s]+/).includes("gardenEntry");
  return false;
}
// 부수 효과(디스크 읽기)는 바깥 함수(fileIsHomePage)로 분리
```

> 🔍 `homePage.js`가 `frontmatterIsHomePage`를 별도로 export하는 이유 — 11장의 테스트에서 디스크 없이 검증하기 위함입니다.

---

## 22. 브라우저 JavaScript와 DOM

```html
<!-- dom-demo.html : 브라우저로 열어 보세요 -->
<ul id="list"></ul>
<input id="q" placeholder="검색">
<script>
  const notes = ["Rust 소유권", "Rust 트레이트", "Claude MCP"];
  const list = document.getElementById("list");
  const q = document.querySelector("#q");

  function render(items) {
    list.innerHTML = "";                         // 비우기
    for (const t of items) {
      const li = document.createElement("li");
      li.textContent = t;                        // textContent는 XSS 안전
      list.appendChild(li);
    }
  }

  q.addEventListener("input", (e) => {
    const term = e.target.value.toLowerCase();
    render(notes.filter(n => n.toLowerCase().includes(term)));
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "k") { // 프로젝트의 검색 단축키와 동일
      e.preventDefault();
      q.focus();
    }
  });

  render(notes);
</script>
```

| API | 용도 | 프로젝트 예 |
|---|---|---|
| `querySelector(All)` | 요소 찾기 | `document.querySelectorAll(".callout")` |
| `classList.add/remove/contains` | 클래스 토글 | 콜아웃 접기 `is-collapsed` |
| `addEventListener` | 이벤트 | `DOMContentLoaded`, `keydown`, `hashchange` |
| `fetch` | HTTP | `fetch('/graph.json').then(r => r.json())` |
| `getComputedStyle` | 계산된 CSS | 콜아웃 아이콘 `--callout-icon` 읽기 |
| `navigator.clipboard` | 클립보드 | 제목 더블클릭 → 링크 복사(`references.njk`) |
| `localStorage` | 저장 | Alpine `$persist` (12장) |

> 🔍 `calloutScript.njk`를 읽어 보세요. CSS 변수로 아이콘 이름을 받아 DOM에 `<i data-lucide>`를 삽입하고, 클릭 시 `is-collapsed` 클래스를 토글합니다 — DOM 조작의 교과서 같은 30줄입니다.

---

## 23. 연습 문제

1. **(★)** 문자열 `"[[rust/1장|1장]] 그리고 [[TOC|목차]]"`에서 `{file, title}` 객체 배열을 만드세요.
2. **(★★)** `notes` 배열(아래)에서 숨기지 않은 노트를 `links` 내림차순 → 제목 오름차순으로 정렬해 제목만 출력하세요.
   ```js
   const notes = [{t:"b",l:2},{t:"a",l:2,hide:true},{t:"c",l:5},{t:"a",l:2}];
   ```
3. **(★★)** `"rust/Rust_Master/1장.md"` 같은 경로 배열을 받아 폴더 트리 객체를 만드는 `buildTree(paths)`를 작성하세요.
4. **(★★★)** `Map`을 이용해 용량 제한 LRU 캐시 `class LRU { get(k); set(k,v) }`를 구현하세요.
5. **(★★★)** 노트 간 링크 `{a:["b"], b:["c"], c:[], d:["a"]}`에서 각 노트의 백링크를 계산하세요.
6. **(★★★★)** `getOnce(key, asyncFn)`을 작성하되, `asyncFn`이 실패하면 캐시에서 제거해 다음 호출 때 재시도하게 만드세요.

### 정답 예시

```js
// 1
const s = "[[rust/1장|1장]] 그리고 [[TOC|목차]]";
console.log([...s.matchAll(/\[\[(.*?)\|(.*?)\]\]/g)].map(([, file, title]) => ({ file, title })));

// 2
const notes = [{t:"b",l:2},{t:"a",l:2,hide:true},{t:"c",l:5},{t:"a",l:2}];
console.log(notes.filter(n => !n.hide).sort((x, y) => y.l - x.l || x.t.localeCompare(y.t)).map(n => n.t));
// [ 'c', 'a', 'b' ]

// 3
function buildTree(paths) {
  const root = {};
  for (const p of paths) {
    const parts = p.split("/");
    let node = root;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) node[part] = { isNote: true };
      else node = node[part] ??= { isFolder: true };   // ??= 논리 할당
    });
  }
  return root;
}
console.log(JSON.stringify(buildTree(["rust/a/1장.md", "rust/2장.md", "TOC.md"]), null, 2));

// 4
class LRU {
  constructor(max) { this.max = max; this.map = new Map(); }
  get(k) {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k);
    this.map.delete(k); this.map.set(k, v);       // 최근 사용으로 이동
    return v;
  }
  set(k, v) {
    this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value); // 가장 오래된 것
  }
}

// 5
const g = { a: ["b"], b: ["c"], c: [], d: ["a"] };
const back = Object.fromEntries(Object.keys(g).map(k => [k, []]));
for (const [src, outs] of Object.entries(g)) for (const t of outs) back[t].push(src);
console.log(back); // { a:['d'], b:['a'], c:['b'], d:[] }

// 6
const cache = new Map();
function getOnce(key, fn) {
  if (!cache.has(key)) {
    const p = fn().catch(err => { cache.delete(key); throw err; });
    cache.set(key, p);
  }
  return cache.get(key);
}
```

---

## 24. 체크리스트와 더 읽을거리

- [ ] `==`와 `===`, falsy 8개, `??`와 `||`의 차이를 설명할 수 있다
- [ ] 클로저로 private 상태를 만들 수 있다
- [ ] `map/filter/reduce/sort`를 조합하고 다중 키 정렬을 할 수 있다
- [ ] 정규식의 lazy 수량자, lookbehind, `g` 플래그의 `lastIndex`를 안다
- [ ] Map/Set/WeakMap의 용도 차이를 설명하고 WeakMap 캐시를 만들 수 있다
- [ ] Eleventy 필터에서 화살표 함수를 쓰면 안 되는 이유를 안다
- [ ] `Promise.all`, unhandled rejection, Promise 캐싱을 이해한다
- [ ] 이벤트 루프에서 마이크로/매크로 태스크 순서를 예측할 수 있다
- [ ] CommonJS의 `exports.x`를 나중에 바꿨을 때의 효과를 설명할 수 있다

**더 읽을거리**

- MDN JavaScript 가이드: https://developer.mozilla.org/ko/docs/Web/JavaScript/Guide
- *You Don't Know JS Yet* (Kyle Simpson) — 스코프/클로저/this 심화
- *JavaScript: The Definitive Guide* 7판
- regex101.com — 정규식 실험·해설 도구
- 이벤트 루프 시각화: Jake Archibald, “In The Loop” (JSConf)

다음 장: [2장. Node.js 런타임과 모듈 →](02_Nodejs_런타임과_모듈.md)
