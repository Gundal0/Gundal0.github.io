# 2장. Node.js 런타임과 모듈 — 파일 시스템부터 미니 정적 사이트 생성기까지

> **난이도**: ★★ → ★★★★
> **선수 지식**: 1장
> **이 장을 마치면**: `.eleventy.js` 상단, `get-theme.js`, `normalize-favicon.js`, `imageFormat.js`, `pluginLoader.js`의 Node API 사용을 전부 이해하고, 100줄짜리 미니 SSG를 직접 만든다.

---

## 목차

1. [Node.js의 구조](#1-nodejs의-구조)
2. [실행과 REPL, CLI 옵션](#2-실행과-repl-cli-옵션)
3. [CommonJS 모듈 시스템 깊이 보기](#3-commonjs-모듈-시스템-깊이-보기)
4. [`createRequire` — 다른 패키지의 의존성 빌려 쓰기](#4-createrequire)
5. [`process` 객체와 환경 변수](#5-process-객체와-환경-변수)
6. [dotenv](#6-dotenv)
7. [`path` 모듈과 크로스 플랫폼 경로](#7-path-모듈)
8. [`fs` 모듈: 동기·콜백·Promise](#8-fs-모듈)
9. [glob과 fs-file-tree](#9-glob과-fs-file-tree)
10. [Buffer와 바이너리 — 매직 바이트로 파일 형식 판별](#10-buffer와-바이너리)
11. [crypto — 콘텐츠 해시 파일명](#11-crypto)
12. [HTTP 클라이언트: fetch와 axios](#12-http-클라이언트)
13. [이벤트와 EventEmitter](#13-eventemitter)
14. [스트림 기초](#14-스트림-기초)
15. [성능: libuv 스레드풀과 메모리](#15-성능)
16. [종합 실습: 미니 정적 사이트 생성기](#16-종합-실습-미니-정적-사이트-생성기)
17. [연습 문제](#17-연습-문제)
18. [체크리스트와 더 읽을거리](#18-체크리스트와-더-읽을거리)

---

## 1. Node.js의 구조

```
┌──────────────────────────────────────────┐
│ 여러분의 JS 코드 (.eleventy.js, helpers)  │
├──────────────────────────────────────────┤
│ Node.js 표준 라이브러리 (fs, path, crypto)│
├───────────────┬──────────────────────────┤
│ V8 (JS 엔진)   │ libuv (이벤트 루프, 스레드풀, 비동기 I/O) │
├───────────────┴──────────────────────────┤
│ 운영체제 (파일 시스템, 네트워크)            │
└──────────────────────────────────────────┘
```

- **V8**: JS를 기계어로 JIT 컴파일 (Chrome과 같은 엔진)
- **libuv**: 파일 I/O, DNS, 압축, 암호화 등을 **스레드풀**에서 처리하고 결과를 이벤트 루프에 돌려준다
- 브라우저와 달리 `window`, `document`가 없고 대신 `process`, `require`, `fs`가 있다

```js
console.log(process.version);      // v22.x
console.log(process.platform);     // 'darwin' | 'linux' | 'win32'
console.log(typeof window);        // 'undefined'
console.log(globalThis === global); // true
```

---

## 2. 실행과 REPL, CLI 옵션

```bash
node                         # REPL (대화형) — .exit 로 종료
node script.js arg1 arg2     # 스크립트 실행
node -e 'console.log(1+1)'   # 한 줄 실행
node --watch script.js       # 파일 변경 시 재실행 (Node 18+)
node --inspect script.js     # Chrome DevTools 디버거 연결 (chrome://inspect)
node --max-old-space-size=3072 script.js   # V8 힙 3GB
```

```js
// args.js
console.log(process.argv);   // ['/usr/bin/node', '/path/args.js', ...사용자 인자]
const [, , ...args] = process.argv;
console.log(args);
```

> 🔍 **프로젝트 코드** — `package.json`:
> ```
> "build:eleventy": "cross-env ELEVENTY_ENV=prod UV_THREADPOOL_SIZE=16 NODE_OPTIONS=--max-old-space-size=3072 eleventy"
> ```
> `NODE_OPTIONS` 환경 변수는 `node` 명령에 옵션을 넘기는 또 다른 방법입니다. `eleventy` CLI는 내부적으로 node로 실행되므로 이렇게 힙 크기를 늘립니다(노트·이미지가 많으면 기본 힙으로는 OOM).

---

## 3. CommonJS 모듈 시스템 깊이 보기

### 3.1 모듈은 함수로 감싸진다

Node는 각 파일을 다음과 같은 함수로 감싸 실행합니다.

```js
(function (exports, require, module, __filename, __dirname) {
  // 여러분의 파일 내용
});
```

그래서 `__dirname`(현재 파일의 폴더), `__filename`을 쓸 수 있습니다.

```js
const path = require("path");
console.log(__dirname);                        // 이 파일이 있는 폴더
console.log(path.join(__dirname, "notes"));    // 실행 위치와 무관한 절대 경로
```

> 🔍 `src/site/index.11tydata.js`: `hasHomePageNote(path.join(__dirname, "notes"))` — 현재 작업 디렉터리(cwd)가 아니라 **파일 기준** 경로를 씁니다. 반면 `pluginLoader.js`의 `"src/plugins"`는 **cwd 기준**(프로젝트 루트에서 실행한다는 가정)입니다. 두 방식의 차이를 꼭 구분하세요.

### 3.2 `module.exports` vs `exports`

```js
// ✅ 둘 다 OK
exports.a = 1;
module.exports.b = 2;

// ✅ 통째로 교체
module.exports = { c: 3 };

// ❌ exports 변수 자체를 재할당하면 연결이 끊긴다
exports = { d: 4 };   // 아무 효과 없음
```

### 3.3 모듈 해석(resolution) 순서

`require("x")`일 때:

1. 내장 모듈인가? (`fs`, `path`, `node:fs`)
2. `./`, `../`, `/`로 시작하면 파일 경로: `x`, `x.js`, `x.json`, `x/index.js` 순으로 탐색
3. 아니면 `node_modules/x`를 현재 폴더부터 **상위로 올라가며** 탐색, `package.json`의 `main`/`exports` 사용

```js
console.log(require.resolve("path"));          // 'path' (내장)
console.log(require.resolve("./package.json")); // 절대 경로
```

### 3.4 모듈 캐시 — 싱글턴처럼 동작

```js
// counter.js
let n = 0;
module.exports = { inc: () => ++n };

// main.js
const a = require("./counter");
const b = require("./counter");
a.inc(); a.inc();
console.log(b.inc(), a === b);   // 3 true — 같은 인스턴스
console.log(Object.keys(require.cache).length);
delete require.cache[require.resolve("./counter")]; // 캐시 삭제 → 다음 require 시 재실행
```

> 🔍 `pluginLoader.js`의 모듈 변수 `cache`, `.eleventy.js`의 `anchorAttributesCache` 같은 캐시가 **빌드 내내 유지되는 이유**가 바로 모듈 캐시입니다. `_data/plugins.js`가 `require("../../helpers/pluginLoader")`를 해도 `.eleventy.js`가 쓰는 것과 **같은 인스턴스**입니다.

### 3.5 JSON require

```js
const pkg = require("./package.json");   // JSON 파일은 자동 파싱
console.log(pkg.scripts.build);
```

### 3.6 `node:` 접두사

```js
const fs = require("node:fs");   // 내장 모듈임을 명시 (npm 패키지 'fs'와 혼동 방지)
```

---

## 4. createRequire

`require`는 **현재 파일 위치 기준**으로 `node_modules`를 찾습니다. 그런데 “A 패키지가 내부적으로 쓰는 B 패키지의 *바로 그 버전*”이 필요할 때가 있습니다.

```js
const { createRequire } = require("module");

// html-minifier-terser 패키지 위치를 기준으로 하는 require 함수 생성
const htmlMinifierRequire = createRequire(require.resolve("html-minifier-terser"));
const terser = htmlMinifierRequire("terser");     // html-minifier-terser가 쓰는 terser
const CleanCSS = htmlMinifierRequire("clean-css");
```

> 🔍 위 코드는 `.eleventy.js` 그대로입니다. 이유: 미니파이 결과를 **html-minifier-terser 내장 동작과 완전히 동일하게** 유지하면서 캐시 래퍼만 씌우고 싶기 때문. `package.json`에 `terser`를 따로 추가하면 버전이 달라질 수 있습니다.
> 🔍 `imageFormat.js`도 같은 기법: `createRequire(require.resolve("@11ty/eleventy-img"))("sharp")` — *“so 'can we decode this?' always agrees with what the optimization pipeline can actually do.”*
> 🔍 `matterOptions.js`: `require.resolve("js-yaml", { paths: [require.resolve("gray-matter")] })` — `paths` 옵션으로 같은 일을 합니다.

---

## 5. process 객체와 환경 변수

```js
console.log(process.cwd());           // 현재 작업 디렉터리
console.log(process.env.HOME);        // 환경 변수 (항상 문자열 또는 undefined)
console.log(process.pid, process.uptime());
console.log(process.memoryUsage().heapUsed / 1024 / 1024, "MB");

process.on("exit", (code) => console.log("종료 코드", code));
process.on("unhandledRejection", (reason) => {
  console.error("처리 안 된 Promise 거부:", reason);
});

// process.exit(1);  // 비정상 종료 (CI에서 실패로 처리됨)
```

**환경 변수 설정 방법**

```bash
# macOS/Linux
ELEVENTY_ENV=prod node build.js
# Windows PowerShell
$env:ELEVENTY_ENV="prod"; node build.js
# 어디서나 → cross-env (3장)
npx cross-env ELEVENTY_ENV=prod node build.js
```

> ⚠️ `process.env.X`는 **항상 문자열**입니다. `"false"`는 truthy! 그래서 프로젝트는 `process.env.dgShowToc === "true"`처럼 비교합니다.

### 5.1 타입 강제 변환 헬퍼 (프로젝트 패턴)

```js
function coerceSettingValue(raw, type) {
  if (type === "boolean") return raw === "true" || raw === true;
  if (type === "number") {
    const num = Number(raw);
    return Number.isNaN(num) ? undefined : num;
  }
  return raw;
}
console.log(coerceSettingValue("true", "boolean"), coerceSettingValue("3x", "number")); // true undefined
```

> 🔍 `pluginLoader.js`의 `coerceSettingValue`. 잘못된 값은 `undefined`로 돌려 **기본값으로 폴백**하게 만듭니다.

### 5.2 입력 검증 — 환경 변수로 CSS 인젝션 막기

```js
let logoHeight = (process.env.LOGO_HEIGHT || "").trim();
if (/^\d+(\.\d+)?$/.test(logoHeight)) logoHeight += "px";
else if (!/^\d+(\.\d+)?(px|rem|em|%|vh|vw|ch)$/.test(logoHeight)) logoHeight = "";
```

> 🔍 `_data/meta.js`. 이 값은 `<style>` 안에 그대로 들어가므로, `"10px; } body { display:none"` 같은 값을 **화이트리스트 정규식**으로 차단합니다. *“anything else is ignored so the env value can't inject arbitrary CSS.”*

---

## 6. dotenv

`.env` 파일을 읽어 `process.env`에 넣어 주는 라이브러리입니다.

```bash
npm install dotenv
```

```ini
# .env
SITE_NAME_HEADER=My Garden
dgShowToc=true
# 주석 가능, 따옴표 선택
THEME="https://example.com/theme.css"
```

```js
require("dotenv").config();            // cwd의 .env를 로드
console.log(process.env.SITE_NAME_HEADER);

// 옵션
require("dotenv").config({ path: ".env.local", override: false });
```

| 규칙 | 설명 |
|---|---|
| 기존 값 우선 | 이미 설정된 환경 변수는 덮어쓰지 않는다(`override:false` 기본) → CI에서 주입한 값이 `.env`보다 우선 |
| 여러 번 호출해도 안전 | 프로젝트는 `meta.js`, `get-theme.js`, `notes.11tydata.js` 등 곳곳에서 `config()`를 호출 |
| 비밀 정보 | API 키 등은 `.env`에 두고 `.gitignore`에 추가. 공유용으로 `.env.example` 제공 |

> ⚠️ 이 프로젝트는 `.env`를 **커밋**합니다(설정값만 있고 비밀이 없기 때문, Obsidian 플러그인이 갱신). 실무에서 토큰을 넣는 순간 공개 저장소로 유출되니 주의하세요.

---

## 7. path 모듈

```js
const path = require("path");

path.join("src", "site", "../helpers", "a.js");  // 'src/helpers/a.js' (정규화 포함)
path.resolve("src", "site");                      // 절대 경로 (cwd 기준)
path.basename("/a/b/note.md");                    // 'note.md'
path.basename("/a/b/note.md", ".md");             // 'note'
path.extname("note.md");                          // '.md'
path.dirname("/a/b/note.md");                     // '/a/b'
path.relative("/a/b", "/a/c/d");                  // '../c/d'
path.normalize("a//b/../c/./d");                  // 'a/c/d'
path.parse("/a/b/note.md");                       // { root, dir, base, ext, name }
```

### 7.1 `path` vs `path.posix`

- `path`는 **OS에 따라** 구분자가 다릅니다 (Windows: `\`)
- URL이나 볼트 경로처럼 **항상 `/`** 여야 하는 데이터는 `path.posix`를 쓰세요

```js
const path = require("path");
console.log(path.posix.join("rust", "../ai", "mcp.md"));   // 'ai/mcp.md' (어느 OS든)
```

> 🔍 `linkUtils.js`의 `resolveVaultPath`:
> ```js
> const resolved = decoded.startsWith("/")
>   ? path.posix.normalize(decoded.slice(1))
>   : path.posix.normalize(path.posix.join(sourceDir || "", decoded));
> if (resolved.startsWith("../") || resolved === "..") return null;  // 볼트 밖으로 탈출 차단
> ```
> `glob`에도 `{ posix: true }`를 넘깁니다(`meta.js`): *“keeps forward slashes on Windows, where these paths are … used as URLs (see #416).”* — 실제로 Windows 사용자 버그를 고친 흔적입니다.

### 7.2 경로 탈출(Path Traversal) 방어

```js
function isSafeRelativePath(p) {
  if (typeof p !== "string" || p.length === 0) return false;
  if (p.includes("\\") || p.includes("\0")) return false;
  const trimmed = p.endsWith("/") ? p.slice(0, -1) : p;
  if (trimmed.length === 0 || trimmed.startsWith("/")) return false;
  return trimmed.split("/").every(s => s !== "" && s !== "." && s !== "..");
}
console.log(isSafeRelativePath("templates/a.njk"));   // true
console.log(isSafeRelativePath("../../etc/passwd"));  // false
```

> 🔍 `pluginLoader.js`. 서드파티 플러그인 매니페스트가 `"styles": ["../../.env"]` 같은 값으로 다른 파일을 `dist/`에 복사해 **공개**해 버리는 공격을 막습니다. 보안은 “입력을 신뢰하지 않는다”에서 시작합니다.

---

## 8. fs 모듈

### 8.1 세 가지 스타일

```js
const fs = require("fs");
const fsp = require("fs/promises");   // = fs.promises

// 1) 동기: 간단, 하지만 이벤트 루프를 막는다 (빌드 스크립트·설정 로딩에서는 흔히 사용)
const text = fs.readFileSync("package.json", "utf8");

// 2) 콜백
fs.readFile("package.json", "utf8", (err, data) => { /* ... */ });

// 3) Promise
(async () => { const data = await fsp.readFile("package.json", "utf8"); })();
```

> 💡 **언제 동기 API를 쓰나?** 서버(요청 처리 중)에서는 금지. 하지만 **빌드 도구·CLI·설정 로딩**처럼 순서대로 한 번 실행되는 코드에서는 동기 API가 단순하고 충분히 빠릅니다. 이 프로젝트 helpers는 대부분 `*Sync`를 씁니다.

### 8.2 자주 쓰는 API

```js
const fs = require("fs");
const path = require("path");

fs.existsSync("dist");                                  // 존재 여부
fs.mkdirSync("out/a/b", { recursive: true });           // 중간 폴더까지 생성
fs.writeFileSync("out/a/b/x.txt", "hello");
fs.appendFileSync("out/log.txt", "line\n");
fs.copyFileSync("out/a/b/x.txt", "out/y.txt");
fs.renameSync("out/y.txt", "out/z.txt");
fs.rmSync("out", { recursive: true, force: true });     // rm -rf

const stat = fs.statSync("package.json");
console.log(stat.size, stat.mtime, stat.isFile());

// 디렉터리 목록 — withFileTypes로 stat 호출을 줄인다
for (const entry of fs.readdirSync(".", { withFileTypes: true })) {
  console.log(entry.isDirectory() ? "📁" : "📄", entry.name);
}

// 재귀 목록 (Node 20+)
console.log(fs.readdirSync("src", { recursive: true }).slice(0, 5));
```

### 8.3 “바뀐 경우에만 쓰기” — 파일 감시기 친화적 쓰기

```js
const fs = require("fs");
const path = require("path");

function writeIfChanged(target, content) {
  let existing = null;
  try { existing = fs.readFileSync(target); } catch { /* 아직 없음 */ }
  const buf = Buffer.from(content);
  if (existing && existing.equals(buf)) return false;    // 동일하면 쓰지 않음
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buf);
  return true;
}
```

> 🔍 `pluginLoader.syncSlotTemplates`의 핵심. *“Files are only written when their content changed so a no-op sync never retriggers the dev-server watcher.”* — dev 서버가 파일 변경을 감지해 무한 재빌드 루프에 빠지는 것을 막습니다.

### 8.4 고아 파일 정리 (동기화 알고리즘)

```js
// expected: Map<상대경로, 원본경로>
function syncDir(expected, targetRoot) {
  for (const [rel, src] of expected) writeIfChanged(path.join(targetRoot, rel), fs.readFileSync(src));
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  let existing = [];
  try { existing = walk(targetRoot); } catch {}
  for (const file of existing) {
    if (!expected.has(path.relative(targetRoot, file))) fs.rmSync(file);   // 더 이상 필요 없는 파일 삭제
  }
}
```

---

## 9. glob과 fs-file-tree

### 9.1 glob

셸의 `*.css` 같은 패턴으로 파일을 찾습니다.

```js
const { globSync, glob } = require("glob");   // v10

console.log(globSync("src/site/styles/_theme.*.css", { posix: true }));
console.log(globSync("src/site/logo.{png,jpg,jpeg,gif,svg,webp}"));
(async () => console.log(await glob("**/*.md", { ignore: "node_modules/**" })))();
```

| 패턴 | 의미 |
|---|---|
| `*` | 경로 구분자 제외 아무 문자 |
| `**` | 여러 단계 폴더 |
| `?` | 한 문자 |
| `{a,b}` | a 또는 b |
| `[0-9]` | 문자 범위 |
| `!(x)` | x가 아닌 것 (extglob) |

> 🔍 `meta.js`는 해시가 붙은 테마 파일 `_theme.ab12cd34.css`를 **이름을 모른 채** glob으로 찾고, 로고 파일 확장자도 `{png,…}`로 찾습니다.
> 🔍 `package.json`의 `"test": "vitest run --exclude \"src/plugins/!(dg-*)/**\""` 도 extglob입니다 — “`dg-`로 시작하지 않는 플러그인 폴더(서드파티)는 테스트에서 제외”.

### 9.2 fs-file-tree

```js
const fsFileTree = require("fs-file-tree");
(async () => {
  const tree = await fsFileTree("src/site/_includes/components");
  console.log(Object.keys(tree));   // 파일/폴더 이름이 키인 객체
})();
```

> 🔍 `_data/dynamics.js`가 `components/user/notes/footer/` 같은 폴더를 스캔해 `.njk` 목록을 만듭니다. 폴더가 없으면 예외 → `catch { data[slot] = []; }`.

---

## 10. Buffer와 바이너리

`Buffer`는 바이트 배열입니다(Uint8Array의 하위 클래스).

```js
const b = Buffer.from("가A", "utf8");
console.log(b, b.length);                 // <Buffer ea b0 80 41> 4  (한글 1자 = 3바이트)
console.log(b.toString("hex"));           // 'eab08041'
console.log(Buffer.from("hello").toString("base64"));       // 'aGVsbG8='
console.log(Buffer.from("aGVsbG8=", "base64").toString()); // 'hello'
console.log(Buffer.alloc(4), Buffer.from([0xff, 0xd8]));
console.log(Buffer.from("a").equals(Buffer.from("a")));   // 바이트 비교
```

> 🔍 `.eleventy.js`의 `canvas-markdown` 트랜스폼: `Buffer.from(base64Content, 'base64').toString('utf8')` — HTML 속성에 안전하게 넣기 위해 base64로 인코딩된 마크다운을 복원합니다.

### 10.1 매직 바이트로 파일 형식 판별

파일 확장자는 거짓말을 할 수 있습니다(아이폰 HEIC 사진을 `.jpg`로 저장). **파일 앞부분 바이트**(시그니처)로 실제 형식을 확인합니다.

```js
const fs = require("fs");

function sniff(filePath) {
  const fd = fs.openSync(filePath, "r");
  const h = Buffer.alloc(16);
  fs.readSync(fd, h, 0, 16, 0);     // 처음 16바이트만 읽는다
  fs.closeSync(fd);

  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return "jpeg";
  if (h.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1"))) return "png";
  const ascii = h.toString("latin1");
  if (ascii.startsWith("GIF87a") || ascii.startsWith("GIF89a")) return "gif";
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "webp";
  if (ascii.slice(4, 8) === "ftyp") return "isobmff(" + ascii.slice(8, 12) + ")"; // avif/heic
  return "unknown";
}

fs.writeFileSync("fake.jpg", Buffer.from("\x89PNG\r\n\x1a\n........", "latin1"));
console.log(sniff("fake.jpg"));   // png  ← 확장자는 jpg지만 실제는 PNG
```

> 🔍 `src/helpers/imageFormat.js`의 `isTransformableImage`. 여기에 더해 `isDecodableImage`는 sharp로 실제 디코딩까지 시도합니다(잘린 AVIF 같은 경우). 이 검사가 없으면 깨진 이미지 1장이 **전체 빌드를 실패**시킵니다.

---

## 11. crypto

```js
const crypto = require("crypto");

const hex = crypto.createHash("sha256").update("css 내용").digest("hex");
console.log(hex.substring(0, 8));         // 콘텐츠 해시 8자리

console.log(crypto.randomUUID());         // 랜덤 UUID
```

### 11.1 콘텐츠 해시 파일명 = 캐시 무효화

```
_theme.3fa9c21b.css   ← 내용이 바뀌면 해시가 바뀌어 새 파일명 → 브라우저가 새로 받음
```

> 🔍 `get-theme.js`:
> ```js
> const hashSum = crypto.createHash("sha256");
> hashSum.update(data);
> const hex = hashSum.digest("hex");
> fs.writeFileSync(`src/site/styles/_theme.${hex.substring(0, 8)}.css`, data);
> ```
> 그리고 기존 `_theme.*.css`는 지운 뒤 씁니다. 다른 정적 자산은 `?v={{meta.buildDate|isoDate}}` 쿼리스트링으로 같은 효과를 냅니다.

---

## 12. HTTP 클라이언트

### 12.1 내장 fetch (Node 18+)

```js
(async () => {
  const res = await fetch("https://api.github.com/repos/oleeskild/digitalgarden");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  console.log(json.stargazers_count);
})();
```

### 12.2 axios

```js
const axios = require("axios");

(async () => {
  try {
    const res = await axios.get("https://example.com/theme.css", { timeout: 10000 });
    console.log(res.status, res.headers["content-type"], res.data.length);
  } catch (err) {
    // axios는 4xx/5xx를 자동으로 예외로 던진다 (fetch는 안 던짐!)
    console.error(err.response?.status, err.message);
  }
})();
```

| | fetch | axios |
|---|---|---|
| 설치 | 내장 | npm |
| 4xx/5xx | 정상 resolve (`res.ok`로 확인) | reject |
| JSON | `await res.json()` | `res.data` 자동 |
| 타임아웃 | `AbortSignal.timeout(ms)` | `timeout` 옵션 |
| 인터셉터 | ✗ | ✓ |

> 🔍 `get-theme.js`의 **폴백 재시도** 로직:
> ```js
> try { await axios.get(themeUrl); }
> catch {
>   if (themeUrl.indexOf("theme.css") > -1) themeUrl = themeUrl.replace("theme.css", "obsidian.css");
>   else if (themeUrl.indexOf("obsidian.css") > -1) themeUrl = themeUrl.replace("obsidian.css", "theme.css");
> }
> const res = await axios.get(themeUrl);
> ```
> Obsidian 1.0에서 테마 파일명이 바뀐 호환성 문제를 처리합니다. 개선점: 같은 요청을 두 번 보내는 대신 첫 응답을 재사용할 수 있습니다(연습 문제 3).

---

## 13. EventEmitter

Node의 많은 API(스트림, 서버, Eleventy 설정 객체)는 이벤트 방식입니다.

```js
const { EventEmitter } = require("events");

class Builder extends EventEmitter {
  async build() {
    this.emit("before");
    await new Promise(r => setTimeout(r, 50));
    this.emit("after", { files: 92 });
  }
}

const b = new Builder();
b.on("before", () => console.log("빌드 시작: 캐시 초기화"));
b.on("after", ({ files }) => console.log(`빌드 끝: ${files}개`));
b.once("after", () => console.log("한 번만 실행"));
b.build();
```

> 🔍 `eleventyConfig.on("eleventy.before", fn)` / `on("eleventy.after", async fn)`가 같은 개념입니다. Eleventy는 `after` 리스너가 **반환한 Promise를 기다립니다** — 그래서 이미지 작업을 거기서 await할 수 있습니다.

---

## 14. 스트림 기초

대용량 데이터를 **조각(chunk)** 단위로 처리합니다.

```js
const fs = require("fs");
const zlib = require("zlib");
const { pipeline } = require("stream/promises");

(async () => {
  await pipeline(
    fs.createReadStream("package-lock.json"),
    zlib.createGzip(),
    fs.createWriteStream("package-lock.json.gz")
  );
  console.log("압축 완료");
})();
```

> 이 프로젝트는 파일이 작아 스트림을 직접 쓰지 않지만, `sharp`(이미지)와 Eleventy dev 서버 내부는 스트림 기반입니다.

---

## 15. 성능

### 15.1 libuv 스레드풀

`fs`, `crypto`, `zlib`, DNS 그리고 sharp 같은 네이티브 애드온의 작업은 기본 **4개** 스레드에서 처리됩니다.

```js
// threadpool.js — UV_THREADPOOL_SIZE=1 과 =4 로 각각 실행해 시간 비교
const crypto = require("crypto");
const start = Date.now();
let done = 0;
for (let i = 0; i < 4; i++) {
  crypto.pbkdf2("pw", "salt", 300000, 64, "sha512", () => {
    if (++done === 4) console.log("ms:", Date.now() - start);
  });
}
```

```bash
UV_THREADPOOL_SIZE=1 node threadpool.js   # 약 4배 느림
UV_THREADPOOL_SIZE=4 node threadpool.js
```

### 15.2 메모리 측정

```js
const before = process.memoryUsage().heapUsed;
const big = Array.from({ length: 1e6 }, (_, i) => ({ i }));
console.log(((process.memoryUsage().heapUsed - before) / 1e6).toFixed(1), "MB");
```

> 🔍 `Image.concurrency = 2;` 주석: *“Build containers have few CPUs and little memory; the default queue concurrency of 10 holds ~10 decoded images in memory at once without finishing any faster.”* — 동시성을 무작정 늘리는 것이 항상 빠른 것은 아닙니다. **병목 자원(CPU 코어, 메모리)**에 맞춰야 합니다.

### 15.3 프로파일링

```bash
node --cpu-prof build.js          # .cpuprofile 생성 → Chrome DevTools Performance 탭에서 열기
node --inspect-brk build.js       # 첫 줄에서 멈춤 → chrome://inspect
```

---

## 16. 종합 실습: 미니 정적 사이트 생성기

Eleventy가 하는 일을 100줄로 흉내 냅니다. 이걸 만들어 보면 6장이 훨씬 쉬워집니다.

```bash
mkdir mini-ssg && cd mini-ssg && npm init -y
npm install markdown-it gray-matter @sindresorhus/slugify@1
mkdir -p notes/rust
printf -- '---\ntitle: 홈\n---\n# 환영합니다\n[[rust/소유권|소유권 노트]]로 가기 #rust\n' > notes/index.md
printf -- '---\ntitle: 소유권\n---\n# 소유권\n다시 [[index|홈]]으로\n' > notes/rust/소유권.md
```

```js
// build.js
const fs = require("fs");
const path = require("path");
const matter = require("gray-matter");
const md = require("markdown-it")({ html: true, linkify: true });
const slugify = require("@sindresorhus/slugify");

const SRC = "notes";
const OUT = "dist";

// 1) 수집: 재귀 제너레이터
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (e.name.endsWith(".md")) yield full;
  }
}

// 2) 파싱: 프론트매터 + 본문
const pages = [...walk(SRC)].map(file => {
  const rel = path.relative(SRC, file).split(path.sep).join("/").replace(/\.md$/, "");
  const { data, content } = matter(fs.readFileSync(file, "utf8"));
  const url = rel === "index" ? "/" : `/notes/${rel.split("/").map(s => slugify(s)).join("/")}/`;
  return { rel, url, data, content };
});
const byRel = new Map(pages.map(p => [p.rel, p]));

// 3) 링크 그래프 (백링크)
const wiki = /\[\[(.*?)\|(.*?)\]\]/g;
const backlinks = new Map(pages.map(p => [p.url, new Set()]));
for (const p of pages) {
  for (const [, target] of p.content.matchAll(wiki)) {
    const t = byRel.get(target);
    if (t) backlinks.get(t.url).add(p);
  }
}

// 4) 필터들 (Eleventy 필터와 같은 역할)
const link = html => html.replace(wiki, (m, target, title) => {
  const t = byRel.get(target);
  return t ? `<a class="internal-link" href="${t.url}">${title}</a>`
           : `<a class="internal-link is-unresolved" href="/404">${title}</a>`;
});
const taggify = html => html.replace(/(^|\s|>)(#[\w가-힣-]+)/g, '$1<a class="tag">$2</a>');

// 5) 레이아웃 (템플릿)
const layout = (p, body) => `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${p.data.title || p.rel}</title></head>
<body>
<main>${body}</main>
<aside><h3>백링크</h3><ul>${[...backlinks.get(p.url)]
  .map(b => `<li><a href="${b.url}">${b.data.title || b.rel}</a></li>`).join("") || "<li>없음</li>"}</ul></aside>
</body></html>`;

// 6) 출력
fs.rmSync(OUT, { recursive: true, force: true });
for (const p of pages) {
  const html = layout(p, taggify(link(md.render(p.content))));
  const outFile = path.join(OUT, p.url, "index.html");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, html);
  console.log("✔", p.url);
}

// 7) graph.json
fs.writeFileSync(path.join(OUT, "graph.json"), JSON.stringify(
  Object.fromEntries(pages.map(p => [p.url, { title: p.data.title, backLinks: [...backlinks.get(p.url)].map(b => b.url) }])),
  null, 2));
```

```bash
node build.js
npx serve dist     # 또는 python3 -m http.server -d dist
```

> 💡 **생각해 볼 점**: 이 미니 SSG에 없는 것 — 템플릿 엔진(7장), 데이터 캐스케이드(6장), markdown-it 플러그인(8장), HTML 후처리(9장), 증분 빌드·dev 서버·캐시. 이것들이 Eleventy와 이 프로젝트가 제공하는 가치입니다.

---

## 17. 연습 문제

1. **(★★)** `src/site/notes` 아래 `.md` 파일 수와 총 바이트 수를 출력하는 스크립트를 작성하세요.
2. **(★★)** `.env`를 읽어 `dg`로 시작하는 키만 `{키: boolean}` 객체로 출력하세요.
3. **(★★★)** `get-theme.js`를 개선하세요: 첫 요청이 성공하면 그 응답을 재사용하고, 실패할 때만 대체 URL로 요청. 둘 다 실패하면 경고 후 종료 코드 0으로 끝나게(빌드는 계속).
4. **(★★★)** `writeIfChanged`를 `fs/promises` 버전으로 바꾸고, 100개 파일을 `Promise.all`로 동시에 쓰되 동시성을 8로 제한하는 `pLimit`을 직접 구현하세요.
5. **(★★★★)** 미니 SSG에 “dead link 리포트”(존재하지 않는 위키링크 목록)와 “고아 노트”(백링크 0개) 출력을 추가하세요.

### 정답 예시 (일부)

```js
// 1
const fs = require("fs"), path = require("path");
let count = 0, bytes = 0;
for (const f of fs.readdirSync("src/site/notes", { recursive: true })) {
  if (f.endsWith(".md")) { count++; bytes += fs.statSync(path.join("src/site/notes", f)).size; }
}
console.log(count, bytes);

// 3
require("dotenv").config();
const axios = require("axios");
async function fetchTheme(url) {
  const alt = url.includes("theme.css") ? url.replace("theme.css", "obsidian.css")
            : url.includes("obsidian.css") ? url.replace("obsidian.css", "theme.css") : null;
  for (const u of [url, alt].filter(Boolean)) {
    try { return (await axios.get(u, { timeout: 15000 })).data; }
    catch (e) { console.warn(`[theme] ${u} 실패: ${e.message}`); }
  }
  return null;
}

// 4
function pLimit(n) {
  let active = 0; const queue = [];
  const next = () => {
    if (active >= n || queue.length === 0) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    fn().then(resolve, reject).finally(() => { active--; next(); });
  };
  return fn => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}
```

---

## 18. 체크리스트와 더 읽을거리

- [ ] `__dirname` 기준 경로와 `process.cwd()` 기준 경로를 구분한다
- [ ] 모듈 캐시 때문에 모듈 변수가 싱글턴처럼 동작함을 안다
- [ ] `createRequire`가 필요한 상황을 설명할 수 있다
- [ ] 환경 변수가 문자열임을 알고 안전하게 변환·검증한다
- [ ] `path.posix`를 써야 하는 경우와 경로 탈출 방어를 안다
- [ ] 매직 바이트로 파일 형식을 판별할 수 있다
- [ ] 콘텐츠 해시로 캐시를 무효화하는 원리를 안다
- [ ] fetch와 axios의 에러 처리 차이를 안다
- [ ] libuv 스레드풀 크기와 동시성 제한의 의미를 안다

**더 읽을거리**

- Node.js 공식 문서: https://nodejs.org/docs/latest-v22.x/api/
- *Node.js Design Patterns* 3판 (Casciaro, Mammino)
- libuv 디자인 개요: https://docs.libuv.org/en/v1.x/design.html

← [1장](01_JavaScript_완전정복.md) · [3장. npm과 빌드 스크립트 →](03_npm과_빌드_스크립트.md)
