# 8장. markdown-it — 파서 내부 구조와 플러그인 제작

> **난이도**: ★★★ → ★★★★★
> **선수 지식**: 1장, 5장, 6장
> **버전 기준**: markdown-it 14.x
> **이 장을 마치면**: markdown-it의 3단계 파이프라인(core → block/inline → renderer)과 토큰 구조를 이해하고, 렌더러 규칙·인라인 규칙·블록 규칙·코어 규칙 플러그인을 각각 직접 작성한다. 이 프로젝트의 마크다운 확장 전부를 설명할 수 있다.

---

## 목차

1. [왜 정규식이 아니라 파서인가](#1-왜-파서인가)
2. [기본 사용법과 옵션](#2-기본-사용법)
3. [아키텍처: Ruler, Token, Renderer](#3-아키텍처)
4. [토큰 들여다보기](#4-토큰-들여다보기)
5. [플러그인 사용: .use()](#5-플러그인-사용)
6. [유형 ①: 렌더러 규칙 오버라이드](#6-렌더러-규칙)
7. [유형 ②: 코어 규칙 — 제목 id 부여](#7-코어-규칙)
8. [유형 ③: 인라인 규칙 — 위키링크 파서 직접 만들기](#8-인라인-규칙)
9. [유형 ④: 블록 규칙 — 콜아웃 블록 만들기](#9-블록-규칙)
10. [env — 렌더 단위 컨텍스트](#10-env)
11. [이 프로젝트의 플러그인 체인 해부](#11-플러그인-체인-해부)
12. [사용된 서드파티 플러그인 레퍼런스](#12-서드파티-플러그인)
13. [보안: html 옵션과 XSS](#13-보안)
14. [성능과 테스트](#14-성능과-테스트)
15. [연습 문제](#15-연습-문제)
16. [체크리스트](#16-체크리스트)

---

## 1. 왜 파서인가

“`**굵게**`를 `<strong>`으로” 정도는 정규식으로 됩니다. 하지만:

```markdown
`**코드 안은 굵게 아님**`  \*\*이스케이프\*\*  **중첩 *기울임* 포함**
```

중첩·이스케이프·코드 블록 안 예외를 정규식으로 처리하면 곧 지옥이 됩니다. markdown-it은 **CommonMark 명세를 따르는 파서**로, 입력을 **토큰 스트림**으로 만든 뒤 HTML로 렌더합니다. 우리는 그 중간에 끼어들어 확장합니다.

> 🔍 이 프로젝트는 혼합 전략을 씁니다. 표준 문법·코드 블록 처리는 markdown-it에, Obsidian 위키링크·태그는 **렌더 후 HTML에 정규식 필터**(`link`, `taggify`)로. 후자는 단순하지만 “코드 블록 안의 `[[x|y]]`도 링크로 바뀌는” 한계가 있습니다. 8절에서 파서 방식으로 개선해 봅니다.

---

## 2. 기본 사용법

```bash
npm i markdown-it
```

```js
const markdownIt = require("markdown-it");

const md = markdownIt({
  html: true,        // 소스 안 HTML 태그 허용 (기본 false)
  breaks: true,      // \n → <br> (기본 false)
  linkify: true,     // URL 자동 링크
  typographer: false,// 스마트 따옴표 등
});

console.log(md.render("# 제목\n\n**굵게** 그리고 https://11ty.dev"));
// <h1>제목</h1>
// <p><strong>굵게</strong> 그리고 <a href="https://11ty.dev">https://11ty.dev</a></p>

console.log(md.renderInline("*인라인만*"));   // <em>인라인만</em> (p 없음)
```

프리셋: `markdownIt("commonmark")`, `markdownIt("zero")`(모두 끔), `"default"`.

```js
md.disable(["table", "strikethrough"]);  // 규칙 끄기
md.enable("table");
```

---

## 3. 아키텍처

```mermaid
flowchart LR
  S[소스 문자열] --> C[Core Ruler]
  subgraph C[Core chain]
    c1[normalize] --> c2[block] --> c3[inline] --> c4[linkify] --> c5[replacements] --> c6[smartquotes] --> c7[text_join]
  end
  c2 -. 사용 .-> B[Block Ruler<br/>table, code, fence, blockquote, hr, list, heading, paragraph …]
  c3 -. 사용 .-> I[Inline Ruler<br/>text, escape, backticks, emphasis, link, image, autolink, html_inline …]
  C --> T[(Token 배열)]
  T --> R[Renderer<br/>rules.fence, rules.image, rules.link_open …]
  R --> H[HTML]
```

| 구성 요소 | 접근 | 역할 |
|---|---|---|
| `md.core.ruler` | 코어 규칙 체인 | 전체 처리 단계 (블록 파싱, 인라인 파싱, 후처리) |
| `md.block.ruler` | 블록 규칙 | 줄 단위 구조(문단, 목록, 코드 펜스…) |
| `md.inline.ruler` / `ruler2` | 인라인 규칙 | 문단 안 텍스트(강조, 링크…) / 후처리(강조 짝 맞추기) |
| `md.renderer.rules` | 렌더 함수 맵 | 토큰 타입 → HTML |
| `md.utils` | 유틸 | `escapeHtml`, `isSpace` … |

`Ruler` API:

```js
ruler.push(name, fn, opts);             // 맨 뒤
ruler.before(beforeName, name, fn);     // 특정 규칙 앞
ruler.after(afterName, name, fn);
ruler.at(name, fn);                     // 교체
ruler.disable(name) / enable(name)
```

---

## 4. 토큰 들여다보기

```js
const md = require("markdown-it")();
const tokens = md.parse("# 제목 *강조*\n\n```js\nlet a\n```", {});

for (const t of tokens) {
  console.log(t.type.padEnd(16), t.tag.padEnd(5), t.nesting, JSON.stringify(t.content), t.info || "");
}
```

```
heading_open     h1    1 "" 
inline                 0 "제목 *강조*"
heading_close    h1   -1 "" 
fence            code  0 "let a\n" js
```

`inline` 토큰은 `children` 배열을 가집니다:

```js
console.log(tokens[1].children.map(c => c.type));
// [ 'text', 'em_open', 'text', 'em_close' ]
```

**Token 필드**

| 필드 | 의미 |
|---|---|
| `type` | `heading_open`, `inline`, `fence`, `link_open` … |
| `tag` | HTML 태그명 |
| `nesting` | `1` 여는, `-1` 닫는, `0` 자기완결 |
| `attrs` | `[[name, value], …]` — `attrGet/attrSet/attrPush/attrIndex/attrJoin` |
| `content` | 텍스트 내용 |
| `info` | 펜스 언어 정보(```` ```mermaid ```` → `"mermaid"`) |
| `children` | inline 토큰의 자식 |
| `markup` | 원본 기호(`#`, `**`, ```` ``` ````) |
| `map` | 원본 줄 범위 `[start, end]` |
| `block`, `hidden`, `meta` | 기타 |

> 💡 **토큰 디버깅 습관**: 플러그인을 짜기 전에 `md.parse(입력, {})`로 토큰을 찍어 보세요. 무엇을 바꿔야 할지가 바로 보입니다.

---

## 5. 플러그인 사용

플러그인 = `(md, options) => void` 함수.

```js
const md = require("markdown-it")({ html: true })
  .use(require("markdown-it-anchor"), { slugify: s => s.toLowerCase().replace(/\s+/g, "-") })
  .use(require("markdown-it-mark"))
  .use(require("markdown-it-footnote"))
  .use(require("markdown-it-attrs"))
  .use(function myInlinePlugin(md) { /* ... */ });

console.log(md.render("## 안녕 하세요 {.big}\n\n==형광== 각주[^1]\n\n[^1]: 설명"));
```

> ⚠️ **순서가 중요합니다.** 같은 렌더러 규칙(`fence` 등)을 여러 플러그인이 래핑하면 **나중에 등록한 것이 바깥쪽**에서 먼저 실행됩니다.

---

## 6. 렌더러 규칙

### 6.1 기본 패턴 — 래핑과 위임

```js
const md = require("markdown-it")();

const defaultFence = md.renderer.rules.fence ||
  ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token.info.trim() === "mermaid") {
    return `<pre class="mermaid">${md.utils.escapeHtml(token.content.trim())}</pre>`;
  }
  return defaultFence(tokens, idx, options, env, self);   // 나머지는 원래대로
};

console.log(md.render("```mermaid\ngraph TD; A-->B\n```\n```js\n1\n```"));
```

규칙 함수 시그니처 `(tokens, idx, options, env, self)`:

- `tokens[idx]`: 현재 토큰
- `self`: Renderer 인스턴스 (`self.renderToken`, `self.renderInline`, `self.renderAttrs`)
- `env`: 렌더 호출마다 넘기는 사용자 객체 (10절)

> 🔍 이 프로젝트의 fence 규칙은 `info`로 분기합니다: `mermaid` → `<pre class="mermaid">`, `transclusion` → `md.render(code)` 재귀 렌더, `gist` → `<script src="gist.github.com/...js">`, `ad-*` → 콜아웃 HTML. (참고: 실제 코드는 mermaid 내용을 escape하지 않습니다. `-->`가 `--&gt;`가 되어도 Mermaid가 textContent로 읽으므로 동작하지만, 신뢰할 수 없는 입력이라면 escape가 안전합니다.)

### 6.2 이미지 규칙 — Obsidian의 `|너비` 문법

```js
const md = require("markdown-it")();
const defaultImage = md.renderer.rules.image;

md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  // ![alt|300](src) → alt 텍스트가 token.content
  const [alt, ...rest] = token.content.split("|");
  const last = rest[rest.length - 1];
  if (last && !isNaN(last)) {
    token.attrSet("width", `${last}px`);
  }
  token.children = [{ type: "text", content: alt }];   // alt 텍스트에서 |300 제거
  return defaultImage(tokens, idx, options, env, self);
};

console.log(md.render("![고양이|300](/img/cat.png)"));
// <p><img src="/img/cat.png" alt="고양이" width="300px"></p>
```

> 🔍 실제 `.eleventy.js` 버전은 `|`로 나눈 중간 값들을 메타데이터(클래스 등)로 모으고, 마지막 값이 숫자면 너비로 처리합니다. (관찰: 실제 코드는 alt 텍스트에서 `|…`를 제거하지 않고, 숫자가 아닌 마지막 값을 `metaData`에 모으지만 사용하지 않습니다 — 코드 리딩 중 이런 “미완성 흔적”을 발견하는 것도 좋은 공부입니다.)

### 6.3 링크 규칙 — 외부/내부 링크 분류

```js
function isExternalHref(href) {
  if (!href) return false;
  const t = href.trim();
  if (/^(\/|#|\?|\.\/|\.\.\/)/.test(t)) return false;
  return /^[a-z][a-z0-9+.-]*:/i.test(t);   // http:, mailto:, obsidian: …
}

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const t = tokens[idx];
  if (isExternalHref(t.attrGet("href"))) {
    t.attrSet("target", "_blank");
    t.attrJoin("class", "external-link");
  } else {
    t.attrJoin("class", "internal-link");
  }
  return self.renderToken(tokens, idx, options);
};
```

> 🔍 `.eleventy.js`는 `attrIndex`/`attrPush`로 직접 조작하지만, `attrSet`/`attrJoin`을 쓰면 같은 일을 더 짧게 할 수 있습니다. 외부 링크 아이콘은 CSS가 `.external-link`에 `outgoing.svg`를 붙입니다.

### 6.4 hashtag_open 규칙

```js
md.renderer.rules.hashtag_open = () => '<a class="tag">';
```

> 🔍 `.eleventy.js`에 있는 이 규칙은 `markdown-it-hashtag` 같은 플러그인이 만드는 `hashtag_open` 토큰을 위한 것인데, 현재 그 플러그인은 등록되어 있지 않습니다. 실제 태그 변환은 `taggify` 필터가 합니다. 과거 구현의 흔적입니다.

---

## 7. 코어 규칙

코어 규칙은 `state.tokens` 전체를 보고 수정할 수 있습니다. 블록·인라인 파싱이 끝난 뒤에 실행하면 “문서 전체를 아는” 후처리가 가능합니다.

### 7.1 제목에 고유 id 부여 (프로젝트 코드)

```js
const slugify = s => s.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

function namedHeadings(md, state) {
  const ids = {};
  state.tokens.forEach((token, i) => {
    if (token.type === "heading_open") {
      // 제목 텍스트를 HTML로 렌더한 뒤 slug (inline 토큰은 다음 인덱스)
      const text = md.renderer.render(state.tokens[i + 1].children, md.options, state.env);
      let id = slugify(text.replace(/<[^>]+>/g, ""));
      if (ids[id]) { let n = 1; while (ids[`${id}-${n}`]) n++; id = `${id}-${n}`; }  // uncollide
      ids[id] = true;
      token.attrSet("id", id);
    }
  });
}

const md = require("markdown-it")();
md.core.ruler.push("named_headings", namedHeadings.bind(null, md));
console.log(md.render("# 개요\n## 개요\n## 개요"));
// <h1 id="개요">…<h2 id="개요-1">…<h2 id="개요-2">
```

> 🔍 `src/helpers/utils.js`의 `namedHeadings`/`uncollide`/`setAttr`가 이것입니다. 주석: *“Pass env through: renderers like markdown-it-footnote read env.docId and crash on a footnote inside a heading without it”* — 제목 안에 각주가 있는 엣지 케이스에서 터진 버그를 `state.env`를 넘겨 고쳤습니다.
> ⚠️ 실제 프로젝트는 `markdown-it-anchor`도 id를 붙이는데 이후 `named_headings`가 `push`로 맨 뒤에 실행되어 **덮어씁니다**. 두 모듈 모두 `headerToId`(slugify 캐시)를 써서 결과가 일관됩니다.

### 7.2 코어 규칙 예: 읽기 시간 계산을 env에 저장

```js
md.core.ruler.push("reading_time", (state) => {
  const words = state.src.split(/\s+/).filter(Boolean).length;
  state.env.readingMinutes = Math.max(1, Math.round(words / 200));
});
const env = {};
md.render("단어 ".repeat(450), env);
console.log(env.readingMinutes); // 2
```

---

## 8. 인라인 규칙

`[[대상|별칭]]`을 **파서 수준**에서 인식하는 플러그인을 만들어 봅니다. 코드 블록 안의 `[[…]]`는 인라인 규칙이 실행되지 않으므로 자연스럽게 제외됩니다.

```js
// markdown-it-wikilink.js
module.exports = function wikilinkPlugin(md, { resolve = t => ({ href: `/notes/${t}/`, ok: true }) } = {}) {
  function wikilink(state, silent) {
    const start = state.pos;
    const src = state.src;
    if (src.charCodeAt(start) !== 0x5b /* [ */ || src.charCodeAt(start + 1) !== 0x5b) return false;

    const end = src.indexOf("]]", start + 2);
    if (end < 0) return false;

    const inner = src.slice(start + 2, end);
    if (!inner || inner.includes("\n")) return false;

    if (!silent) {
      const [targetRaw, alias] = inner.split(/\\?\|/);       // \| 도 허용 (표 안 위키링크)
      const [target, heading] = targetRaw.split("#");
      const { href, ok } = resolve(target.trim());

      const open = state.push("wikilink_open", "a", 1);
      open.attrSet("href", href + (heading ? `#${heading}` : ""));
      open.attrSet("class", ok ? "internal-link" : "internal-link is-unresolved");

      const text = state.push("text", "", 0);
      text.content = (alias || targetRaw).trim();

      state.push("wikilink_close", "a", -1);
    }
    state.pos = end + 2;          // 소비한 만큼 위치 이동
    return true;
  }

  md.inline.ruler.before("link", "wikilink", wikilink);
};
```

```js
const md = require("markdown-it")().use(require("./markdown-it-wikilink"), {
  resolve: t => (t === "없는노트" ? { href: "/404", ok: false } : { href: `/notes/${encodeURIComponent(t)}/`, ok: true }),
});

console.log(md.render("[[소유권|소유권 노트]], [[빌림#규칙]], [[없는노트]]\n\n`[[코드 안]]`"));
```

```html
<p><a href="/notes/%EC%86%8C%EC%9C%A0%EA%B6%8C/" class="internal-link">소유권 노트</a>,
<a href="/notes/%EB%B9%8C%EB%A6%BC/#규칙" class="internal-link">빌림#규칙</a>,
<a href="/404" class="internal-link is-unresolved">없는노트</a></p>
<p><code>[[코드 안]]</code></p>
```

**인라인 규칙 계약**

| 규칙 | 설명 |
|---|---|
| `state.src`, `state.pos`, `state.posMax` | 입력 문자열과 현재 위치 |
| `silent === true` | “매치 가능한지만 확인”(토큰 생성 금지) — 링크 텍스트 안 검사 등에 사용 |
| `state.push(type, tag, nesting)` | 토큰 생성 |
| 반환값 | 매치하면 `true` + `state.pos` 전진, 아니면 `false`(위치 변경 금지) |
| 첫 문자 빠른 검사 | 성능의 핵심 — 대부분 위치에서 즉시 `false` |

> 💡 렌더러 규칙이 없으면 `wikilink_open`은 기본 `renderToken`으로 `<a ...>`가 됩니다(tag가 `a`라서). 커스텀 HTML이 필요하면 `md.renderer.rules.wikilink_open`을 정의하세요.

---

## 9. 블록 규칙

Obsidian 콜아웃 `> [!note] 제목`을 **블록 파서 수준**에서 처리할 수도 있습니다. 하지만 blockquote 파서와 상호작용이 복잡하므로, 먼저 **간단한 커스텀 컨테이너** 블록 규칙으로 원리를 익힙니다.

```markdown
:::callout warning 주의
내용 **마크다운** 가능
:::
```

```js
module.exports = function calloutBlock(md) {
  function callout(state, startLine, endLine, silent) {
    const pos = state.bMarks[startLine] + state.tShift[startLine];
    const max = state.eMarks[startLine];
    const line = state.src.slice(pos, max);
    const m = line.match(/^:::callout\s+(\w+)\s*(.*)$/);
    if (!m) return false;
    if (silent) return true;

    // 닫는 ::: 찾기
    let next = startLine + 1;
    while (next < endLine) {
      const p = state.bMarks[next] + state.tShift[next];
      if (state.src.slice(p, state.eMarks[next]).trim() === ":::") break;
      next++;
    }

    const open = state.push("callout_open", "div", 1);
    open.attrSet("class", "callout");
    open.attrSet("data-callout", m[1]);
    open.map = [startLine, next];

    const title = state.push("callout_title", "", 0);
    title.content = m[2] || m[1];

    const oldParent = state.parentType, oldLineMax = state.lineMax;
    state.parentType = "callout";
    state.lineMax = next;                                  // 내부만 파싱하도록 제한
    state.md.block.tokenize(state, startLine + 1, next);   // ★ 내부를 다시 블록 파싱 (중첩 가능)
    state.parentType = oldParent;
    state.lineMax = oldLineMax;

    state.push("callout_close", "div", -1);
    state.line = next + 1;
    return true;
  }

  md.block.ruler.before("fence", "callout", callout, { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.renderer.rules.callout_title = (tokens, idx) =>
    `<div class="callout-title"><div class="callout-title-inner">${md.utils.escapeHtml(tokens[idx].content)}</div></div>\n`;
};
```

```js
const md = require("markdown-it")().use(require("./callout-block"));
console.log(md.render(":::callout warning 주의\n내용 **마크다운** 가능\n\n- 목록도\n:::\n\n바깥 문단"));
```

**블록 규칙 계약**: `(state, startLine, endLine, silent)`, `state.bMarks/eMarks/tShift`로 줄 시작·끝·들여쓰기, 처리 후 `state.line` 갱신, `alt` 옵션은 “이 블록이 문단 등을 끊고 시작할 수 있는가”.

> 🔍 **이 프로젝트는 왜 콜아웃을 HTML 후처리로 할까?** Obsidian 콜아웃은 **blockquote 문법 그대로**이므로 markdown-it은 이미 올바른 `<blockquote>`(중첩 포함)를 만듭니다. 첫 줄의 `[!type]`만 보고 태그를 바꾸면 되니 DOM 후처리가 더 단순합니다. 반면 Admonition 스타일 ```` ```ad-note ```` 는 펜스이므로 fence 렌더러에서 `md.render()` 재귀 호출로 처리합니다. **문법의 모양에 따라 가장 단순한 개입 지점을 고르는 것**이 설계 포인트입니다.

---

## 10. env

`md.render(src, env)`의 두 번째 인자는 **이번 렌더 호출 전용 객체**로, 모든 규칙에 전달됩니다.

```js
const md = require("markdown-it")();
md.renderer.rules.fence = (tokens, idx, opts, env) => {
  env.codeBlocks = (env.codeBlocks || 0) + 1;
  return `<pre data-page="${env.pageUrl}">${md.utils.escapeHtml(tokens[idx].content)}</pre>`;
};
const env = { pageUrl: "/notes/a/" };
md.render("```\nx\n```\n```\ny\n```", env);
console.log(env.codeBlocks); // 2
```

> 🔍 Eleventy는 렌더할 때 **페이지 데이터 전체를 env로** 넘깁니다. 그래서 `basesPlugin`의 fence 규칙은 `env.basesNotes`(notes.11tydata.js의 computed)를 읽을 수 있습니다:
> ```js
> const notes = linkUtils._basesNotesWithLinks || (env && env.basesNotes) || [];
> ```
> 그래프 계산 시 만들어 둔 “링크 정보가 포함된 노트 목록”을 우선 쓰고, 없으면 env의 것을 씁니다.

---

## 11. 플러그인 체인 해부

```js
let markdownLib = markdownIt({ breaks: true, html: true, linkify: true })
  .use(require("markdown-it-anchor"), { slugify: headerToId })   // ① 제목 id (+퍼머링크 기능)
  .use(require("markdown-it-mark"))                               // ② ==mark==
  .use(require("markdown-it-footnote"))                           // ③ 각주
  .use(md => { md.renderer.rules.hashtag_open = () => '<a class="tag">'; }) // ④ (레거시)
  .use(require("markdown-it-attrs"))                              // ⑤ {.class #id}
  .use(require("markdown-it-task-checkbox"), { disabled: true, … }) // ⑥ 체크박스
  .use(require("markdown-it-plantuml"), { openMarker: "```plantuml", closeMarker: "```" }) // ⑦
  .use(namedHeadingsFilter)                                       // ⑧ core: 고유 id
  .use(basesPlugin)                                               // ⑨ fence: ```base
  .use(md => { /* fence(mermaid/transclusion/gist/ad-*), image, link_open */ }) // ⑩
  .use(md => pluginLoader.applyMarkdownHooks(md))                 // ⑪ 가든 플러그인 (dg-math)
  .use(userMarkdownSetup);                                        // ⑫ 사용자
```

**fence 규칙 래핑 체인** (⑨→⑩→⑪ 순 등록 = 실행은 역순으로 바깥부터)

```
render fence 토큰
 └─ ⑩ 인라인 플러그인의 fence: mermaid? transclusion? gist? ad-*? → 처리
     └─ 아니면 origFenceRule = ⑨ basesPlugin의 fence: base? → 처리
         └─ 아니면 origFence = markdown-it 기본 fence (코드 하이라이트용 <pre><code class="language-js">)
```

⑦ plantuml은 **블록 규칙**으로 ```` ```plantuml ```` 을 fence보다 먼저 가로채므로 이 체인에 들어오지 않습니다.

**dg-math (⑪)의 안전 래핑**

```js
for (const rule of ["math_inline", "math_block"]) {
  const original = md.renderer.rules[rule];
  if (!original) continue;
  md.renderer.rules[rule] = function (tokens, idx, options, env, self) {
    try { return original(tokens, idx, options, env, self); }
    catch (e) { return md.utils.escapeHtml(tokens[idx].content); }   // 수식 1개 실패 ≠ 빌드 실패
  };
}
```

> *“mathjax-full 3.2.2 throws on characters outside its operator dictionary (e.g. "€") — a stray $...€...$ span in prose would otherwise abort the entire build.”* — 본문에 `$` 두 개가 우연히 있으면(가격 표기 등) 수식으로 오인되는 문제까지 방어합니다.

---

## 12. 서드파티 플러그인

| 플러그인 | 문법 | 출력 | 옵션 메모 |
|---|---|---|---|
| markdown-it-anchor | `## 제목` | `<h2 id="제목">` | `slugify`, `permalink`(앵커 기호) |
| markdown-it-mark | `==텍스트==` | `<mark>` | |
| markdown-it-footnote | `[^1]`, `[^1]: …` | `<sup class="footnote-ref">` + `<section class="footnotes">` | `env.docId`로 id 접두사 |
| markdown-it-attrs | `텍스트 {.c #i k=v}` | 속성 부여 | `allowedAttributes`로 제한 권장 |
| markdown-it-task-checkbox | `- [x]` | `<input type="checkbox" checked disabled>` | `ulClass`, `liClass`, `idPrefix` |
| markdown-it-plantuml | ```` ```plantuml ```` | `<img src="https://www.plantuml.com/plantuml/svg/…">` | 외부 서버에 다이어그램 소스가 전송됨(프라이버시 주의) |
| markdown-it-mathjax3 | `$x$`, `$$x$$` | 서버 사이드 SVG | 빌드 시간 증가, 클라이언트 JS 불필요 |

```js
// 모두 함께 실험
const md = require("markdown-it")({ html: true })
  .use(require("markdown-it-mark"))
  .use(require("markdown-it-footnote"))
  .use(require("markdown-it-attrs"))
  .use(require("markdown-it-task-checkbox"), { disabled: true });

console.log(md.render(`
# 제목 {.title}
==중요==한 내용[^n]

- [ ] 할 일
- [x] 끝

[^n]: 각주 설명
`));
```

---

## 13. 보안

`html: true`이면 마크다운 안의 `<script>`가 그대로 출력됩니다.

```js
require("markdown-it")({ html: true }).render("<script>alert(1)</script>");   // 그대로 출력
require("markdown-it")({ html: false }).render("<script>alert(1)</script>");  // 이스케이프
```

markdown-it은 기본적으로 `javascript:` 같은 위험한 URL을 `validateLink`로 차단합니다.

```js
const md = require("markdown-it")();
console.log(md.render("[x](javascript:alert(1))"));   // 링크로 렌더되지 않음
```

> 🔍 이 프로젝트는 **작성자 = 사이트 주인**(신뢰된 입력)이므로 `html: true`가 합리적입니다. 방문자 입력(댓글 등)을 렌더한다면 `html: false` + DOMPurify 같은 새니타이저가 필수입니다.

---

## 14. 성능과 테스트

- markdown-it은 빠르지만, **렌더러 규칙 안의 비싼 작업**(디스크 읽기, 쿼리 실행)은 캐시하세요 → `basesPlugin`의 `renderCache`(YAML + 노트 지문 키)
- 인라인 규칙은 문자마다 호출될 수 있으므로 **첫 글자 검사로 빠르게 탈락**

테스트 예 (11장 Vitest):

```js
import { describe, it, expect } from "vitest";
import markdownIt from "markdown-it";
import wikilink from "./markdown-it-wikilink.js";

describe("wikilink", () => {
  const md = markdownIt().use(wikilink);
  it("별칭을 텍스트로", () => {
    expect(md.renderInline("[[a|b]]")).toBe('<a href="/notes/a/" class="internal-link">b</a>');
  });
  it("코드 안은 무시", () => {
    expect(md.renderInline("`[[a|b]]`")).toBe("<code>[[a|b]]</code>");
  });
});
```

---

## 15. 연습 문제

1. **(★★)** ```` ```youtube ```` 펜스에 영상 ID를 쓰면 반응형 iframe으로 렌더하는 규칙을 추가하세요(`userSetup.js`에).
2. **(★★★)** 8절 위키링크 플러그인에 `![[이미지.png|300]]` 임베드 지원을 추가하세요.
3. **(★★★)** 코어 규칙으로 문서의 모든 외부 링크 목록을 `env.externalLinks`에 수집하세요.
4. **(★★★★)** 인라인 규칙으로 `#태그`를 파싱하세요. 단, 제목(`# `)·URL 프래그먼트·코드 안은 제외. 기존 `taggify` 정규식 필터와 결과를 비교하는 테스트를 작성하세요.
5. **(★★★★★)** Obsidian 콜아웃(`> [!note]+ 제목`)을 **코어 규칙**으로 처리하세요: `blockquote_open` 다음 `paragraph_open → inline`의 첫 텍스트가 `[!type]`이면 토큰을 `callout_*`로 바꾸고 렌더러를 정의합니다. 중첩 콜아웃까지 지원하고, 프로젝트의 HTML 후처리 결과와 동일한지 비교하세요.

### 정답 예시

```js
// 1: src/helpers/userSetup.js
function userMarkdownSetup(md) {
  const orig = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const t = tokens[idx];
    if (t.info.trim() === "youtube") {
      const id = encodeURIComponent(t.content.trim());
      return `<div style="aspect-ratio:16/9"><iframe src="https://www.youtube-nocookie.com/embed/${id}" style="width:100%;height:100%" frameborder="0" allowfullscreen loading="lazy"></iframe></div>`;
    }
    return orig(tokens, idx, options, env, self);
  };
}

// 3
md.core.ruler.push("collect_external", state => {
  const links = new Set();
  for (const block of state.tokens) {
    for (const t of block.children || []) {
      if (t.type === "link_open") {
        const href = t.attrGet("href");
        if (/^https?:/.test(href)) links.add(href);
      }
    }
  }
  state.env.externalLinks = [...links];
});
```

---

## 16. 체크리스트

- [ ] core / block / inline / renderer의 역할과 실행 순서를 설명할 수 있다
- [ ] `md.parse`로 토큰을 찍어 구조를 분석할 수 있다
- [ ] 렌더러 규칙을 래핑·위임 패턴으로 확장할 수 있다
- [ ] 코어·인라인·블록 규칙 플러그인을 각각 작성할 수 있다
- [ ] `silent` 모드, `state.pos`/`state.line` 계약을 지킨다
- [ ] `env`가 무엇이고 Eleventy가 무엇을 넣어 주는지 안다
- [ ] 이 프로젝트의 플러그인 체인 12단계와 fence 래핑 순서를 그릴 수 있다
- [ ] `html: true`의 보안 함의를 설명할 수 있다

**더 읽을거리**: markdown-it `docs/architecture.md`, `docs/development.md` · CommonMark Spec https://spec.commonmark.org/ · markdown-it-container 소스(블록 규칙 교과서)

← [7장](07_Nunjucks_템플릿엔진.md) · [9장. HTML 후처리와 이미지 최적화 →](09_HTML_후처리와_이미지_최적화.md)
