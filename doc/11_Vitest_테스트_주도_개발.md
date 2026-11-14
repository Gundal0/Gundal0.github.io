# 11장. Vitest로 배우는 테스트 주도 개발 — 단위 테스트, 픽스처, 모킹, 회귀 방지

> **난이도**: ★★ → ★★★★
> **선수 지식**: 1, 2장
> **버전 기준**: vitest 4.1
> **이 장을 마치면**: 이 프로젝트의 테스트 20여 개 파일 구조를 이해하고, 픽스처 기반 플러그인 로더 테스트·빌드 견고성 테스트를 직접 작성하며, TDD로 새 기능을 추가한다.

---

## 목차

1. [왜 테스트를 쓰는가](#1-왜-테스트인가)
2. [Vitest 시작하기](#2-vitest-시작하기)
3. [describe / it / expect](#3-describe--it--expect)
4. [매처(Matcher) 총정리](#4-매처)
5. [비동기 테스트](#5-비동기-테스트)
6. [준비와 정리: beforeEach / afterEach](#6-준비와-정리)
7. [테스트 더블: vi.fn, vi.spyOn, vi.mock](#7-테스트-더블)
8. [파일 시스템 테스트와 픽스처](#8-픽스처)
9. [이 프로젝트의 테스트 해부](#9-프로젝트-테스트-해부)
10. [테스트 설계 원칙](#10-테스트-설계-원칙)
11. [TDD 실습: 위키링크 별칭 파서](#11-tdd-실습)
12. [커버리지, 감시 모드, CI](#12-커버리지와-ci)
13. [연습 문제](#13-연습-문제)
14. [체크리스트](#14-체크리스트)

---

## 1. 왜 테스트인가

| 이점 | 이 프로젝트의 예 |
|---|---|
| 회귀 방지 | Windows 경로 버그(#416), YAML `\|` 문제, 홈 노트 중복 출력 충돌이 다시 생기지 않게 |
| 리팩터링 자신감 | 4개 트랜스폼을 1개로 합칠 때 출력이 같은지 확인 |
| 문서 역할 | `hideInGraph`는 숨기지만 private은 아니다 — 테스트 이름이 곧 명세 |
| 설계 개선 | 테스트하기 쉬운 순수 함수로 분리(`frontmatterIsHomePage`) |

**테스트 피라미드**

```
        /\        E2E (브라우저로 사이트 클릭)    — 적게, 느림
       /  \       통합 (실제 Eleventy 빌드 후 dist 검사)
      /____\      단위 (함수 하나)                — 많이, 빠름 ← 이 프로젝트의 주력
```

---

## 2. Vitest 시작하기

```bash
npm i -D vitest
```

```jsonc
// package.json
"scripts": { "test": "vitest run", "test:watch": "vitest" }
```

```js
// sum.js (CommonJS)
exports.sum = (a, b) => a + b;
```

```js
// sum.test.js (ESM 문법 — Vitest가 변환)
import { describe, it, expect } from "vitest";
import { sum } from "./sum.js";

describe("sum", () => {
  it("두 수를 더한다", () => {
    expect(sum(1, 2)).toBe(3);
  });
});
```

```bash
npx vitest run          # 1회 실행
npx vitest              # 감시 모드
npx vitest run linkUtils   # 이름 필터
npx vitest run -t "hide"   # 테스트 이름 필터
```

> 💡 Vitest는 Vite 기반이라 ESM/TypeScript를 설정 없이 지원하고, Jest와 거의 같은 API를 가집니다. 테스트 파일은 ESM `import`로 쓰지만 CommonJS 모듈(`module.exports`)도 문제없이 가져옵니다 — 이 프로젝트가 그렇습니다.

> 🔍 `package.json`: `"test": "vitest run --exclude \"src/plugins/!(dg-*)/**\""` — 사용자가 설치한 서드파티 플러그인 안의 테스트는 돌리지 않습니다.

---

## 3. describe / it / expect

```js
import { describe, it, test, expect } from "vitest";

describe("그룹 이름", () => {
  it("동작을 서술하는 문장", () => { expect(1 + 1).toBe(2); });
  test("it과 같은 의미", () => {});

  it.skip("잠시 건너뛰기", () => {});
  it.todo("나중에 작성할 테스트");
  // it.only("이것만 실행", () => {});   ← 커밋 금지!

  describe("중첩 그룹", () => { /* ... */ });
});

// 파라미터화 테스트
it.each([
  ["1장", "10장", -1],
  ["10장", "2장", 1],
])("naturalCompare(%s, %s) 부호는 %i", (a, b, sign) => {
  expect(Math.sign(naturalCompare(a, b))).toBe(sign);
});
```

**AAA 패턴**

```js
it("hide:true 노트는 그래프에서 숨겨지고 private이 된다", async () => {
  // Arrange (준비)
  const notes = [makeNote("secret", { hide: true })];
  // Act (실행)
  const graph = await getGraph({ collections: { note: notes } });
  // Assert (검증)
  expect(graph.nodes["/secret/"].hide).toBe(true);
  expect(graph.nodes["/secret/"].private).toBe(true);
});
```

---

## 4. 매처

| 매처 | 의미 |
|---|---|
| `toBe(x)` | `Object.is` 동일 (원시값, 같은 참조) |
| `toEqual(obj)` | 깊은 동등 (undefined 속성 무시) |
| `toStrictEqual(obj)` | 깊은 동등 + undefined/클래스까지 엄격 |
| `toBeTruthy()` / `toBeFalsy()` | |
| `toBeNull()` / `toBeUndefined()` / `toBeDefined()` | |
| `toContain(item)` | 배열/문자열 포함 |
| `toMatch(/re/)` | 문자열 정규식 |
| `toHaveLength(n)` | |
| `toHaveProperty("a.b", v)` | 경로 속성 |
| `toMatchObject(부분)` | 부분 일치 |
| `toThrow(/msg/)` | 예외 (함수로 감싸야 함) |
| `toBeGreaterThan(n)`, `toBeCloseTo(0.3, 5)` | 숫자 |
| `.not.` | 부정 |
| `expect.arrayContaining([...])`, `expect.objectContaining({...})`, `expect.any(String)` | 비대칭 매처 |

```js
expect({ a: 1, b: { c: [1, 2] } }).toEqual({ a: 1, b: { c: [1, 2] } });
expect(() => parseExpression("")).toThrow("must not be empty");
expect(tree).toMatchObject({ rust: { isFolder: true } });
expect(html).toMatch(/class="internal-link is-unresolved"/);
expect(0.1 + 0.2).toBeCloseTo(0.3);
```

### 4.1 스냅샷

```js
it("콜아웃 HTML", () => {
  expect(renderCallout("> [!tip] 팁\n> 본문")).toMatchSnapshot();          // __snapshots__/ 에 저장
  expect(renderCallout("> [!note]")).toMatchInlineSnapshot();              // 테스트 파일에 직접 기록
});
// 의도적으로 바뀌었으면: npx vitest run -u
```

> ⚠️ 스냅샷은 편하지만 “무엇이 맞는지” 생각하지 않게 만듭니다. 큰 HTML은 핵심 부분만 `toMatch`로 검증하는 편이 유지보수에 좋습니다.

---

## 5. 비동기 테스트

```js
it("async/await", async () => {
  const graph = await getGraph({ collections: { note: [] } });
  expect(graph.links).toEqual([]);
});

it("Promise 매처", async () => {
  await expect(Promise.resolve(1)).resolves.toBe(1);
  await expect(Promise.reject(new Error("x"))).rejects.toThrow("x");
});

it("타이머 가짜로", () => {
  vi.useFakeTimers();
  const fn = vi.fn();
  setTimeout(fn, 1000);
  vi.advanceTimersByTime(1000);
  expect(fn).toHaveBeenCalledOnce();
  vi.useRealTimers();
});
```

> ⚠️ `async` 테스트에서 `await`을 빠뜨리면 테스트가 검증 전에 끝나 **항상 통과**합니다. Promise를 반환하거나 await하세요.

---

## 6. 준비와 정리

```js
import { beforeAll, afterAll, beforeEach, afterEach } from "vitest";

let originalEnv;
beforeEach(() => { originalEnv = { ...process.env }; });
afterEach(() => { process.env = originalEnv; });      // 환경 변수 오염 방지

it("SITE_BASE_URL에 https 자동 부착", async () => {
  process.env.SITE_BASE_URL = "example.com";
  const meta = await require("../../site/_data/meta.js")();
  expect(meta.siteBaseUrl).toBe("https://example.com");
});
```

| 훅 | 실행 시점 |
|---|---|
| `beforeAll` / `afterAll` | 파일(또는 describe)당 1회 |
| `beforeEach` / `afterEach` | 각 테스트 전/후 |

> 💡 **테스트 간 독립성**: 한 테스트가 바꾼 전역 상태(env, 모듈 캐시, 파일)가 다음 테스트에 영향을 주면 실행 순서에 따라 결과가 달라지는 “플레이키(flaky)” 테스트가 됩니다.

---

## 7. 테스트 더블

```js
import { vi } from "vitest";

// 1) 가짜 함수
const warn = vi.fn();
warn("a");
expect(warn).toHaveBeenCalledWith("a");
expect(warn).toHaveBeenCalledTimes(1);
warn.mockReturnValue(42);
warn.mockImplementation((x) => x * 2);

// 2) 기존 메서드 감시 (+선택적 대체)
const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
loadPlugins({ root: "fixtures/plugins-broken", force: true });
expect(spy).toHaveBeenCalledWith(expect.stringContaining("[plugins] badjson"));
spy.mockRestore();

// 3) 모듈 모킹 (ESM import 대상)
vi.mock("axios", () => ({ default: { get: vi.fn().mockResolvedValue({ data: "body{}" }) } }));
```

| 더블 | 용도 |
|---|---|
| Stub | 정해진 값 반환 (`mockReturnValue`) |
| Spy | 호출 기록 확인 (`vi.spyOn`) |
| Mock | 기대 호출 검증 + 대체 |
| Fake | 간단한 실제 구현 (`makeNote`의 `template.read`) |

> ⚠️ `vi.mock`은 **ESM import**에 대해 동작합니다. 테스트 대상이 내부에서 `require("axios")`(CommonJS)로 불러오면 모킹되지 않을 수 있습니다. 이럴 때는 **의존성 주입**(함수 인자로 받기)이나 **fake 객체**가 더 견고합니다 — 이 프로젝트가 대부분 fake를 쓰는 이유입니다.

```js
// 이 프로젝트의 fake: Eleventy 컬렉션 항목을 흉내 냄
function makeNote(slug, data = {}, content = "") {
  return {
    filePathStem: `/notes/${slug}`,
    url: `/${slug}/`,
    fileSlug: slug,
    data: { title: slug, ...data },
    template: { read: async () => ({ content }) },   // getGraph가 읽는 메서드만 구현
  };
}
```

---

## 8. 픽스처

파일 시스템을 읽는 코드(`pluginLoader`, `homePage`, `imageFormat`)는 **테스트용 디렉터리**를 만들어 검증합니다.

```
src/helpers/__fixtures__/
├── plugins-basic/          정상 플러그인 2개 (hello: hooks+styles+assets, aaa-first)
├── plugins-order/          plugins.json의 order 필드 테스트
├── plugins-regions/        같은 region을 두 플러그인이 주장 → 첫 번째만
├── plugins-registry/       enabled:false, settings 덮어쓰기
├── plugins-badregistry/    깨진 plugins.json
├── plugins-broken/         badjson, throwing(훅 예외), mismatch(id≠폴더), unsafe(../ 경로), noid, notaplugin
└── truncated.avif.jpg      확장자는 jpg, 내용은 잘린 AVIF → 디코딩 불가
```

**픽스처 설계 원칙**: “정상 1 + 엣지 케이스 N”. 특히 `plugins-broken`은 *“broken plugin must never fail the build”* 계약을 하나하나 검증하는 카탈로그입니다.

```js
import { describe, it, expect, vi, beforeEach } from "vitest";
const path = require("path");
const loader = require("../pluginLoader");

const FIX = path.join(__dirname, "..", "__fixtures__");

describe("깨진 플러그인", () => {
  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));

  it("매니페스트가 잘못된 플러그인만 건너뛴다", () => {
    const { plugins } = loader.loadPlugins({ root: path.join(FIX, "plugins-broken"), force: true });
    // badjson·mismatch·noid·unsafe 는 제외, notaplugin 은 매니페스트가 없어 조용히 무시
    // throwing 은 매니페스트가 정상이라 로드된다 — 예외는 훅을 "실행할 때" 발생
    expect(plugins.map(p => p.id).sort()).toEqual(["good", "throwing"]);
  });

  it("훅이 예외를 던져도 applyMarkdownHooks는 계속 진행한다", () => {
    const md = require("markdown-it")();
    expect(() => loader.applyMarkdownHooks(md, { root: path.join(FIX, "plugins-broken"), force: true })).not.toThrow();
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/throwing: setupMarkdown failed/));
  });

  it("unsafe 경로는 경고를 남긴다", () => {
    loader.loadPlugins({ root: path.join(FIX, "plugins-broken"), force: true });
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/unsafe path/));
  });
});
```

> 💡 `loadPlugins`가 `root` 옵션을 받도록 설계된 것 자체가 **테스트 용이성을 위한 의존성 주입**입니다. 기본값은 실제 `src/plugins`, 테스트는 픽스처 경로.

### 8.1 임시 디렉터리

```js
import os from "os"; import fs from "fs"; import path from "path";
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-")); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it("홈 노트가 없으면 false", () => {
  fs.writeFileSync(path.join(dir, "a.md"), "---\ntitle: a\n---\n");
  expect(hasHomePageNote(dir)).toBe(false);
});
it("파싱 불가 프론트매터라도 gardenEntry가 보이면 true로 가정", () => {
  fs.writeFileSync(path.join(dir, "h.md"), "---\ntags: [gardenEntry\n---\n");   // 깨진 YAML
  expect(hasHomePageNote(dir)).toBe(true);
});
```

---

## 9. 프로젝트 테스트 해부

| 테스트 파일 | 대상 | 검증하는 핵심 계약 |
|---|---|---|
| `linkUtils.test.js` | `getGraph` | `hide`/`hideInGraph`/`hideInFiletree`의 그래프 노출 규칙 |
| `mdLinkResolution.test.js` | `convertMdHrefs`, `resolveVaultPath` | 상대 `.md` 링크 해석, 볼트 밖 탈출 차단, `data-href` 미변경 |
| `filetreeUtils.test.js` | `getFileTree` | 자연 정렬, 핀, navigationOrder, `dg-path` `.md` 중복 방지 |
| `homePage.test.js` | `hasHomePageNote` | 태그 형식(배열/문자열), 깨진 YAML |
| `imageFormat.test.js` | `isDecodableImage` | 매직 바이트, 잘린 AVIF |
| `__tests__/pluginLoader.test.js` | 플러그인 로더 | 검증·순서·리전·레지스트리·설정 해석·슬롯 동기화 |
| `__tests__/pluginInfo.test.js` | `plugin-info.json` | 템플릿 업데이트 목록에 필요한 파일이 들어 있는가 |
| `__tests__/yamlEscape.test.js` | `matterOptions` | `\|` 처리 |
| `__tests__/meta.test.js` | `_data/meta.js` | env → meta, LOGO_HEIGHT 검증 |
| `__tests__/anchorAttributes.test.js` | 위키링크 해석 | permalink/gardenEntry/dead link |
| `__tests__/buildRobustness.test.js` | 빌드 전체 견고성 | 이상한 입력에도 빌드 성공 |
| `bases-engine/__tests__/*` | 파서·평가기·엔진·뷰 | Bases 문법 호환 |

> 💡 **테스트를 읽는 법**: 새 모듈을 공부할 때 소스보다 **테스트 이름 목록**을 먼저 읽으세요. `npx vitest run --reporter=verbose`로 출력하면 그 자체가 기능 명세서입니다.

```js
// linkUtils.test.js 의 실제 테스트 (요약)
it("hides but does not privatize a note with hideInGraph:true", async () => {
  const graph = await buildGraph([makeNote("graphonly", { hideInGraph: true })]);
  expect(graph.nodes["/graphonly/"].hide).toBe(true);
  expect(graph.nodes["/graphonly/"].private).toBe(false);
});
```

---

## 10. 테스트 설계 원칙

1. **한 테스트, 한 개념** — 실패 메시지만 보고 원인을 알 수 있게
2. **이름은 명세** — “should work” 대신 “dead link는 /404와 is-unresolved를 갖는다”
3. **경계값** — 빈 배열, 빈 문자열, `null`, 숫자 제목(`title: 2024`), 한글·공백·`#` 파일명, Windows 경로
4. **버그는 테스트로 박제** — 버그 리포트 → 실패 테스트 작성 → 수정 → 통과 (회귀 테스트)
5. **구현이 아니라 행동 검증** — 내부 캐시 Map의 크기 대신 “두 번 호출해도 계산은 1번”(spy로) 확인
6. **빠르게** — 단위 테스트는 밀리초. 느린 통합 테스트는 분리
7. **결정적** — 시간·랜덤·순서 의존 제거(fake timers, 정렬)

---

## 11. TDD 실습

**요구사항**: 위키링크 내부 문자열 `"폴더/노트#소제목|별칭"`을 `{ target, heading, alias }`로 나누는 `parseWikilinkInner`.

**🔴 Red — 실패하는 테스트 먼저**

```js
// wikilink.test.js
import { describe, it, expect } from "vitest";
import { parseWikilinkInner } from "./wikilink.js";

describe("parseWikilinkInner", () => {
  it("대상만", () => expect(parseWikilinkInner("노트")).toEqual({ target: "노트", heading: null, alias: null }));
  it("별칭", () => expect(parseWikilinkInner("노트|보이는 이름")).toMatchObject({ target: "노트", alias: "보이는 이름" }));
  it("소제목", () => expect(parseWikilinkInner("노트#개요")).toMatchObject({ target: "노트", heading: "개요" }));
  it("소제목+별칭", () => expect(parseWikilinkInner("a/b#h|x")).toEqual({ target: "a/b", heading: "h", alias: "x" }));
  it("표 안의 \\| 이스케이프", () => expect(parseWikilinkInner("노트\\|별칭")).toMatchObject({ alias: "별칭" }));
  it(".md 확장자 제거", () => expect(parseWikilinkInner("노트.md")).toMatchObject({ target: "노트" }));
  it("공백 정리", () => expect(parseWikilinkInner("  노트 | 별칭 ")).toMatchObject({ target: "노트", alias: "별칭" }));
  it("빈 입력은 null", () => expect(parseWikilinkInner("")).toBeNull());
});
```

```bash
npx vitest run wikilink   # ❌ 모듈 없음 → 실패
```

**🟢 Green — 통과하는 최소 구현**

```js
// wikilink.js
function parseWikilinkInner(inner) {
  if (!inner || !inner.trim()) return null;
  const [left, ...aliasParts] = inner.split(/\\?\|/);
  const alias = aliasParts.length ? aliasParts.join("|").trim() : null;
  const hashIdx = left.indexOf("#");
  const rawTarget = hashIdx >= 0 ? left.slice(0, hashIdx) : left;
  const heading = hashIdx >= 0 ? left.slice(hashIdx + 1).trim() : null;
  const target = rawTarget.trim().replace(/\.(md|markdown)$/i, "");
  return { target, heading, alias };
}
module.exports = { parseWikilinkInner };
```

**🔵 Refactor** — 테스트를 지킨 채 개선(예: 정규식 하나로 바꾸기, 성능 측정). 테스트가 안전망입니다.

**추가 요구사항이 오면?** “같은 노트 내 링크 `[[#소제목]]`” → 테스트 먼저 추가:

```js
it("현재 노트 소제목", () => expect(parseWikilinkInner("#개요")).toEqual({ target: "", heading: "개요", alias: null }));
```

---

## 12. 커버리지와 CI

```bash
npm i -D @vitest/coverage-v8
npx vitest run --coverage
```

```
 File               | % Stmts | % Branch | % Funcs | % Lines
 linkUtils.js       |   92.1  |   85.3   |  100    |  92.0
 pluginLoader.js    |   96.4  |   90.2   |  100    |  96.3
```

```js
// vitest.config.mjs (선택)
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["src/**/*.test.js"],
    exclude: ["src/plugins/!(dg-*)/**", "node_modules/**"],
    coverage: { reporter: ["text", "html"], include: ["src/helpers/**"] },
  },
});
```

GitHub Actions에 테스트 단계 추가(15장):

```yaml
- run: npm ci
- run: npm test
- run: npm run build
```

> 💡 커버리지 100%가 목표가 아닙니다. **위험한 분기**(장애 내성 catch, 보안 검사, 경로 처리)가 테스트되는지가 중요합니다.

---

## 13. 연습 문제

1. **(★★)** `naturalCompare`를 export하도록 바꾸고 `it.each`로 10개 케이스를 테스트하세요(숫자 앞뒤, 대소문자, 빈 문자열).
2. **(★★)** `isSafeRelativePath`의 경계값 테스트를 작성하세요: `""`, `"a/"`, `"/a"`, `"a/../b"`, `"a\\b"`, `"a/./b"`, `"a\0"`.
3. **(★★★)** `getGraph`가 같은 컬렉션 배열로 두 번 호출될 때 `template.read`가 노트당 1번만 호출됨을 `vi.fn`으로 검증하세요.
4. **(★★★)** `.eleventy.js`의 `isExternalHref`를 별도 모듈로 추출하고(리팩터링), 테스트를 먼저 작성한 뒤 추출하세요.
5. **(★★★★)** 통합 테스트: 임시 폴더에 노트 3개를 만들고 Eleventy 프로그래밍 API(`new Eleventy(input, output).write()`)로 빌드한 뒤 `graph.json`과 백링크 HTML을 검증하세요.

### 정답 예시

```js
// 3
it("컬렉션당 그래프는 한 번만 계산된다", async () => {
  const read = vi.fn(async () => ({ content: "" }));
  const notes = ["a", "b"].map(s => ({ ...makeNote(s), template: { read } }));
  await getGraph({ collections: { note: notes } });
  await getGraph({ collections: { note: notes } });
  expect(read).toHaveBeenCalledTimes(2);   // 노트 2개 × 1회
});

// 5 (스케치)
import Eleventy from "@11ty/eleventy";
it("빌드 결과에 백링크가 있다", async () => {
  const elev = new Eleventy(inputDir, outputDir, { configPath: ".eleventy.js", quietMode: true });
  const results = await elev.toJSON();     // 파일을 쓰지 않고 결과만 받기
  const page = results.find(r => r.url === "/notes/b/");
  expect(page.content).toContain('href="/notes/a/"');
}, 30_000);
```

---

## 14. 체크리스트

- [ ] AAA 패턴으로 명세 같은 테스트 이름을 쓴다
- [ ] `toBe`/`toEqual`/`toStrictEqual`/`toMatchObject` 차이를 안다
- [ ] 비동기 테스트에서 await 누락의 위험을 안다
- [ ] spy/stub/fake를 상황에 맞게 고른다 (CommonJS + vi.mock 한계 포함)
- [ ] 픽스처 디렉터리와 임시 디렉터리로 파일 시스템 코드를 테스트한다
- [ ] 버그를 회귀 테스트로 박제하는 습관이 있다
- [ ] Red-Green-Refactor로 기능을 추가해 봤다

**더 읽을거리**: https://vitest.dev/guide/ · Kent Beck, *Test-Driven Development: By Example* · Martin Fowler, “Mocks Aren't Stubs”

← [10장](10_jsep으로_만드는_인터프리터.md) · [12장. Alpine.js →](12_Alpinejs_선언형_UI.md)
