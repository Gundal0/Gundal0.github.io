# 9장. HTML 후처리와 이미지 최적화 — node-html-parser, 미니파이, eleventy-img

> **난이도**: ★★★ → ★★★★
> **선수 지식**: 1, 2, 4, 6, 8장
> **버전 기준**: node-html-parser 7.0, html-minifier-terser 7.2 (terser 5, clean-css 5), @11ty/eleventy-img 4.0 (sharp 0.33)
> **이 장을 마치면**: `.eleventy.js`의 `obsidian-html`·`canvas-markdown`·`htmlMinifier` 트랜스폼과 이미지 파이프라인을 처음부터 재구현할 수 있고, 캐시·조기 반환·단일 파싱 같은 빌드 최적화를 설계할 수 있다.

---

## 목차

1. [빌드 후처리가 필요한 이유](#1-후처리가-필요한-이유)
2. [node-html-parser 기본](#2-node-html-parser-기본)
3. [DOM 조작 API 총정리](#3-dom-조작-api)
4. [실전 ①: Obsidian 콜아웃 변환기 재구현](#4-콜아웃-변환기)
5. [실전 ②: 표 감싸기와 dataview 표 클래스](#5-표-감싸기)
6. [실전 ③: 단일 파싱 트랜스폼으로 합치기](#6-단일-파싱-트랜스폼)
7. [HTML 미니파이: html-minifier-terser](#7-html-미니파이)
8. [JS 미니파이: terser / CSS 미니파이: clean-css](#8-terser와-clean-css)
9. [미니파이 결과 캐싱 설계](#9-미니파이-캐싱)
10. [이미지 최적화: sharp와 eleventy-img](#10-이미지-최적화)
11. [이미지 파이프라인 재구현](#11-이미지-파이프라인)
12. [파비콘: 정규화와 생성](#12-파비콘)
13. [RSS 피드 플러그인](#13-rss)
14. [연습 문제](#14-연습-문제)
15. [체크리스트](#15-체크리스트)

---

## 1. 후처리가 필요한 이유

마크다운 → HTML 변환 이후에야 알 수 있거나 하기 쉬운 일이 있습니다.

| 작업 | 왜 HTML 단계에서? |
|---|---|
| 콜아웃 | markdown-it이 이미 중첩 blockquote를 올바르게 만들었으므로 태그만 바꾸면 됨 |
| `<img>` → `<picture>` | 최종 이미지 경로가 확정된 후 |
| 표 감싸기 | 모든 경로(마크다운 표, dataview 표)에 일괄 적용 |
| 미니파이 | 레이아웃까지 합쳐진 최종 문자열 대상 |

**정규식 vs DOM 파서**

```js
// ❌ 정규식으로 중첩 blockquote를 다루기는 불가능에 가깝다
html.replace(/<blockquote>([\s\S]*?)<\/blockquote>/g, ...)   // 중첩 시 짝이 어긋남
// ✅ 파서로 트리를 만들고 노드를 다룬다
```

---

## 2. node-html-parser 기본

```bash
npm i node-html-parser
```

```js
const { parse } = require("node-html-parser");

const root = parse(`
<main class="content cm-s-obsidian">
  <h1 id="t">제목</h1>
  <p>본문 <a href="/x" class="internal-link">링크</a></p>
  <img src="/img/user/a.png" alt="그림">
</main>`);

const main = root.querySelector("main");
console.log(main.classList.contains("cm-s-obsidian"));  // true
console.log(root.querySelector("#t").text);             // 제목
console.log(root.querySelectorAll("a").length);         // 1
console.log(root.querySelector("img").getAttribute("src"));
console.log(root.toString() === root.innerHTML);        // 직렬화
```

| 라이브러리 | 속도 | 정확성 | 용도 |
|---|---|---|---|
| **node-html-parser** | 매우 빠름 | 관대한 파싱(일부 비표준) | 빌드 후처리(이 프로젝트) |
| cheerio | 빠름 | parse5/htmlparser2 | jQuery 스타일 조작 |
| jsdom | 느림 | 브라우저 수준 | 테스트, 스크립트 실행 필요 시 |
| linkedom | 빠름 | 준수 | SSR |

> 💡 빌드 시스템에서는 페이지 수 × 파싱 횟수가 곧 빌드 시간이므로 **빠른 파서**를 고르고 **파싱 횟수를 줄이는 것**이 핵심입니다.

---

## 3. DOM 조작 API

```js
const { parse } = require("node-html-parser");
const root = parse('<div><blockquote><p>[!tip] 제목</p><p>내용</p></blockquote></div>');
const bq = root.querySelector("blockquote");

// 읽기
bq.tagName;              // 'BLOCKQUOTE'
bq.innerHTML;            // 내부 HTML 문자열
bq.text;                 // 텍스트 (엔티티 디코딩)
bq.rawText;              // 텍스트 (원문)
bq.childNodes;           // 텍스트 노드 포함
bq.parentNode;
bq.getAttribute("x"); bq.attributes;

// 쓰기
bq.tagName = "div";                       // ★ 태그 이름 바꾸기
bq.classList.add("callout");
bq.classList.remove("x");
bq.setAttribute("data-callout", "tip");
bq.removeAttribute("data-x");
bq.innerHTML = "<div class='callout-content'>새 내용</div>";  // 내부 교체 (자동 파싱)
bq.set_content("텍스트 또는 HTML");
bq.insertAdjacentHTML("afterbegin", "<span>앞</span>");
bq.appendChild(parse("<i>끝</i>"));
bq.replaceWith(parse("<hr>"));
bq.remove();

console.log(root.toString());
```

> ⚠️ `classList.add("")`(빈 문자열)은 아무것도 추가하지 않지만, 브라우저 DOM에서는 예외를 던집니다. 이 프로젝트의 `blockquote.classList.add(isCollapsable ? "is-collapsible" : "")`는 node-html-parser의 관대함에 기댄 코드입니다. 이식성을 생각하면 `if`로 감싸는 편이 안전합니다.

---

## 4. 콜아웃 변환기

목표: markdown-it이 만든

```html
<blockquote>
<p>[!warning]- 접힌 경고
내용 첫 줄</p>
<blockquote><p>[!info] 중첩</p></blockquote>
</blockquote>
```

를 다음으로 바꾸기:

```html
<div class="callout is-collapsible is-collapsed" data-callout="warning">
  <div class="callout-title"><div class="callout-title-inner">접힌 경고</div><div class="callout-fold">…</div></div>
  <div class="callout-content">…<div class="callout" data-callout="info">…</div></div>
</div>
```

```js
const { parse } = require("node-html-parser");

// [!type|metadata]+/- title
const calloutMeta = /\[!([\w-]*)\|?(\s?.*)\](\+|\-){0,1}(\s?.*)/;

function transformCalloutBlockquotes(blockquotes) {
  for (const bq of blockquotes) {
    // ① 안쪽부터 처리 (중첩 지원)
    transformCalloutBlockquotes(bq.querySelectorAll("blockquote"));

    let content = bq.innerHTML;
    if (!calloutMeta.test(content)) continue;      // 일반 인용문은 그대로

    let type = "", meta = "", titleDiv = "", collapsible = false, collapsed = false;

    // ② 첫 매치를 제거하면서 정보 추출
    content = content.replace(calloutMeta, (_, callout, metaData, collapse, title) => {
      collapsible = Boolean(collapse);
      collapsed = collapse === "-";
      const titleText = title.replace(/(<\/{0,1}\w+>)/, "")
        ? title
        : callout.charAt(0).toUpperCase() + callout.slice(1).toLowerCase();   // 제목 없으면 타입명
      const fold = collapsible ? `<div class="callout-fold"><i icon-name="chevron-down"></i></div>` : "";
      type = callout; meta = metaData;
      titleDiv = `<div class="callout-title"><div class="callout-title-inner">${titleText}</div>${fold}</div>`;
      return "";
    });

    if (content === "\n<p>\n") content = "";       // 제목만 있는 콜아웃
    const contentDiv = content ? `\n<div class="callout-content">${content}</div>` : "";

    // ③ 노드 자체를 div.callout 으로 변신
    bq.tagName = "div";
    bq.classList.add("callout");
    if (collapsible) bq.classList.add("is-collapsible");
    if (collapsed) bq.classList.add("is-collapsed");
    bq.setAttribute("data-callout", type.toLowerCase());
    if (meta) bq.setAttribute("data-callout-metadata", meta);
    bq.innerHTML = `${titleDiv}${contentDiv}`;
  }
}

const md = require("markdown-it")({ breaks: true });
const html = md.render("> [!warning]- 접힌 경고\n> 내용 첫 줄\n> > [!info] 중첩\n> > 안쪽");
const root = parse(html);
transformCalloutBlockquotes(root.querySelectorAll("blockquote"));
console.log(root.toString());
```

**설계 포인트**

| 포인트 | 설명 |
|---|---|
| 후위 순회(post-order) 재귀 | 안쪽 blockquote를 먼저 변환해야 바깥의 `innerHTML`에 이미 변환된 결과가 포함됨 |
| `querySelectorAll`은 모든 후손 | 바깥 루프에서도 안쪽 blockquote를 다시 만나지만, 이미 `div`로 바뀌어 정규식 매치가 실패하거나 `[!…]`가 제거되어 `continue` |
| `replace`의 콜백으로 추출 + 제거 | 한 번의 정규식으로 정보 수집과 문자열 정리를 동시에 |
| 공유 헬퍼 | 같은 함수를 `obsidian-html`과 `canvas-markdown` 두 트랜스폼이 재사용 |

> 🔍 실제 코드는 이 함수가 접기 아이콘에 `<i icon-name="chevron-down">`을 쓰고, 클라이언트의 `calloutScript.njk`가 클릭 이벤트로 `is-collapsed`를 토글합니다. 빌드(구조) + 런타임(동작)의 분업입니다.

---

## 5. 표 감싸기

```js
function transformTables(root) {
  // 본문 바로 아래 표만 → 가로 스크롤 래퍼
  for (const t of root.querySelectorAll(".cm-s-obsidian > table")) {
    const inner = t.innerHTML;
    t.tagName = "div";
    t.classList.add("table-wrapper");
    t.innerHTML = `<table>${inner}</table>`;
  }
  // Dataview 플러그인이 만든 표 → Obsidian 클래스 부여 (테마 CSS 호환)
  for (const t of root.querySelectorAll(".cm-s-obsidian > .block-language-dataview > table")) {
    t.classList.add("dataview", "table-view-table");
    t.querySelector("thead")?.classList.add("table-view-thead");
    t.querySelectorAll("thead > tr > th").forEach(th => th.classList.add("table-view-th"));
  }
}
```

> 💡 **노드를 감싸는 트릭**: 새 부모를 만들어 끼워 넣는 대신, 기존 `<table>` 노드의 태그를 `div`로 바꾸고 원래 내용을 새 `<table>`로 감싸 넣습니다. 부모 노드 조작이 필요 없어 간단합니다.

---

## 6. 단일 파싱 트랜스폼

```js
eleventyConfig.addTransform("obsidian-html", async function (str) {
  if (!str || !isMarkdownPage(this.page.inputPath)) return str;   // 조기 반환
  const parsed = parse(str);                                        // ★ 파싱 1회
  transformDataviewJsLinks(parsed);
  transformCalloutBlockquotes(parsed.querySelectorAll("blockquote"));
  await transformPictures(parsed);
  transformTables(parsed);
  return parsed.innerHTML;                                          // ★ 직렬화 1회
});
```

**비용 모델**: 페이지 N개, 트랜스폼 k개, 파싱 비용 P, 직렬화 비용 S

- 분리된 트랜스폼: `N × k × (P + S)`
- 통합 트랜스폼: `N × (P + S) + N × Σ(각 변환 비용)`

이 프로젝트는 k=4 → 1로 줄였습니다. 각 변환 함수는 `parsed` 트리를 **공유**하고 순서대로 적용합니다(파이프라인 패턴).

`canvas-markdown`은 반대로 **값싼 문자열 검사로 대부분 페이지를 건너뜁니다**:

```js
if (!str || !str.includes('data-markdown="')) return str;
```

---

## 7. HTML 미니파이

```bash
npm i html-minifier-terser
```

```js
const { minify } = require("html-minifier-terser");

(async () => {
  const out = await minify(`
    <!DOCTYPE html>
    <html>
      <!-- 주석 -->
      <body>
        <p>  여러   공백   </p>
        <script> const  a = 1 ;  console.log( a ) </script>
        <style> body {  color : red ; } </style>
      </body>
    </html>`, {
    useShortDoctype: true,
    removeComments: true,
    collapseWhitespace: true,
    conservativeCollapse: true,  // 공백을 완전히 지우지 않고 1칸 남김 (레이아웃 안전)
    minifyCSS: true,             // 또는 함수
    minifyJS: true,              // 또는 함수
    keepClosingSlash: true,      // <br /> 유지 (XML 호환)
  });
  console.log(out);
})();
```

| 옵션 | 효과 | 주의 |
|---|---|---|
| `collapseWhitespace` | 공백 축약 | `<pre>` 내부는 보존 |
| `conservativeCollapse` | 최소 1칸 유지 | 인라인 요소 사이 공백 보존 |
| `preserveLineBreaks` | 줄바꿈 보존 | **큰 텍스트에서 매우 느림** (아래) |
| `removeComments` | 주석 제거 | 조건부 주석·라이선스 주석 주의 |
| `minifyJS/CSS` | 인라인 스크립트/스타일 압축 | 비용 큼 → 캐시 |

> 🔍 프로젝트 주석: *“preserveLineBreaks is intentionally off: its trailing-whitespace regex is quadratic on large text chunks and was one of the biggest single costs of the whole build.”* — 정규식의 **최악 시간 복잡도(catastrophic backtracking)** 가 실제 빌드 병목이 된 사례입니다. 측정해서 원인을 찾고 옵션 하나로 해결했습니다.

---

## 8. terser와 clean-css

```js
const { minify } = require("terser");
(async () => {
  const r = await minify("function add(first, second) { return first + second; } console.log(add(1, 2));", {
    compress: true, mangle: true,
  });
  console.log(r.code);   // function add(d,n){return d+n}console.log(add(1,2));  (변수명은 버전에 따라 다를 수 있음)
})();
```

```js
const CleanCSS = require("clean-css");
const out = new CleanCSS({}).minify("body { color : red ; margin: 0px 0px 0px 0px }");
console.log(out.styles, out.errors);   // body{color:red;margin:0}
```

**인라인 이벤트 핸들러(`onclick="..."`)는 `return`이 함수 밖에 있을 수 있어** terser에 `parse: { bare_returns: true }`가 필요합니다. 인라인 `style="..."` 속성은 규칙이 아니므로 `*{...}`로 감싸서 압축한 뒤 다시 벗깁니다.

```js
function wrapCSS(text, type) {
  if (type === "inline") return `*{${text}}`;              // style 속성
  if (type === "media")  return `@media ${text}{a{top:0}}`; // media 속성
  return text;
}
function unwrapCSS(text, type) {
  const m = type === "inline" ? text.match(/^\*\{([\s\S]*)\}$/)
          : type === "media"  ? text.match(/^@media ([\s\S]*?)\s*{[\s\S]*}$/) : null;
  return m ? m[1] : text;
}
```

> 🔍 이 래핑 로직은 html-minifier-terser 내부 동작을 **그대로 복제**한 것입니다. 왜 복제했을까요? → 다음 절.

---

## 9. 미니파이 캐싱

**관찰**: 모든 페이지가 같은 레이아웃을 쓰므로 인라인 `<script>`(그래프, 검색, TOC …)와 `<style>`이 **거의 동일**합니다. 그런데 html-minifier-terser는 페이지마다 terser를 다시 돌립니다.

**해결**: `minifyJS`/`minifyCSS` 옵션에 **함수**를 넘기면 html-minifier-terser가 그 함수를 호출합니다. 함수 안에서 입력 문자열을 키로 캐시합니다.

```js
const { createRequire } = require("module");
const req = createRequire(require.resolve("html-minifier-terser"));
const terser = req("terser");          // ★ html-minifier-terser가 쓰는 바로 그 버전
const CleanCSS = req("clean-css");

const MAX = 2000;
const jsCache = new Map();
const cssCache = new Map();
const put = (c, k, v) => { if (c.size >= MAX) c.clear(); c.set(k, v); };

async function cachedMinifyJS(text, inline) {
  const key = `${inline ? 1 : 0}:${text}`;
  if (jsCache.has(key)) return jsCache.get(key);
  let result;
  try {
    const start = text.match(/^\s*<!--.*/);                       // 옛날식 <!-- 감싸기 제거
    const code = start ? text.slice(start[0].length).replace(/\n\s*-->\s*$/, "") : text;
    const m = await terser.minify(code, { parse: { bare_returns: inline } });
    result = m.code.replace(/;$/, "");
  } catch {
    result = text;                                                // 실패 시 원본 (빌드 계속)
  }
  put(jsCache, key, result);
  return result;
}

function cachedMinifyCSS(text, type) {
  const key = `${type || ""}:${text}`;
  if (cssCache.has(key)) return cssCache.get(key);
  const out = new CleanCSS({}).minify(wrapCSS(text, type));
  const result = out.errors.length ? text : unwrapCSS(out.styles, type);
  put(cssCache, key, result);
  return result;
}

// 사용
// htmlMinifier.minify(content, { …, minifyCSS: cachedMinifyCSS, minifyJS: cachedMinifyJS })
```

| 설계 결정 | 이유 |
|---|---|
| 키에 `inline`/`type` 포함 | 같은 텍스트라도 옵션이 다르면 결과가 다름 |
| 상한 후 전체 clear | LRU보다 단순, 메모리 상한 보장. 레이아웃 스크립트는 곧 다시 캐시됨 |
| “같은 결과” 보장 | 같은 terser/clean-css 인스턴스·옵션·에러 폴백을 복제 → 캐시 유무로 출력이 달라지지 않음 |

> 💡 **일반 원칙**: 라이브러리 내부 동작을 캐시로 감쌀 때는 “캐시가 없을 때와 출력이 비트 단위로 같다”를 보장해야 합니다. 그렇지 않으면 캐시가 버그의 원인이 됩니다.

---

## 10. 이미지 최적화

### 10.1 sharp

libvips 기반의 고성능 이미지 처리 라이브러리(네이티브 애드온).

```js
const sharp = require("sharp");
(async () => {
  const meta = await sharp("photo.jpg").metadata();
  console.log(meta.format, meta.width, meta.height);

  await sharp("photo.jpg").resize({ width: 700 }).webp({ quality: 80 }).toFile("photo-700.webp");
  await sharp("photo.jpg").resize(500).jpeg({ mozjpeg: true }).toFile("photo-500.jpg");
})();
```

### 10.2 eleventy-img

sharp 위에서 **여러 너비·여러 포맷 생성 + 디스크 캐시 + 메타데이터**를 제공.

```js
const Image = require("@11ty/eleventy-img");

(async () => {
  const options = {
    widths: [500, 700],
    formats: ["webp", "jpeg"],
    outputDir: "./dist/img/optimized",
    urlPath: "/img/optimized",
  };

  const metadata = await Image("src/site/img/user/a.png", options);   // 실제 생성 (async)
  console.log(metadata.webp.map(i => [i.width, i.url]));

  const stats = Image.statsSync("src/site/img/user/a.png", options);  // 생성 없이 메타데이터만 (sync)
  console.log(stats.jpeg[0].url);

  // HTML 생성 헬퍼
  console.log(Image.generateHTML(metadata, { alt: "설명", sizes: "100vw", loading: "lazy", decoding: "async" }));
})();
```

| API | 동기/비동기 | 파일 생성 | 용도 |
|---|---|---|---|
| `Image(src, opts)` | async | ✓ | 실제 변환 |
| `Image.statsSync(src, opts)` | sync | ✗ | URL·크기 예측 (원본 이미지 크기를 읽어 계산) |
| `Image.generateHTML` | sync | ✗ | `<picture>` 생성 |
| `Image.concurrency` | 설정 | | 동시 처리 수 (기본 10) |

---

## 11. 이미지 파이프라인

```mermaid
sequenceDiagram
    participant T as obsidian-html 트랜스폼
    participant D as isDecodableImage
    participant I as eleventy-img
    participant Q as pendingImageJobs
    participant A as eleventy.after

    T->>T: .cm-s-obsidian img 순회
    T->>T: src가 "/"로 시작 & .svg 아님?
    T->>D: 매직 바이트 + sharp 디코드 프로브
    D-->>T: false → 원본 <img> 유지 (continue)
    T->>I: Image(src, opts) — await 하지 않음
    I-->>Q: Promise(.catch로 경고만) push
    T->>I: Image.statsSync(src, opts)
    I-->>T: {webp:[500,700], jpeg:[500,700]} URL
    T->>T: <img> → <picture> + <source> 4개
    Note over T: 렌더링은 계속 진행
    A->>Q: await Promise.all(pendingImageJobs)
```

핵심 코드:

```js
const Image = require("@11ty/eleventy-img");
Image.concurrency = 2;                     // 메모리 적은 CI 컨테이너
const pendingImageJobs = [];

function transformImage(src, widths = ["500", "700"]) {
  const options = { widths, formats: ["webp", "jpeg"], outputDir: "./dist/img/optimized", urlPath: "/img/optimized" };
  pendingImageJobs.push(
    Image(src, options).catch(err => console.warn(`[image] Skipping optimization of ${src}: ${err.message}`))
  );
  return Image.statsSync(src, options);
}

async function transformPictures(root) {
  if (process.env.USE_FULL_RESOLUTION_IMAGES === "true") return;
  for (const img of root.querySelectorAll(".cm-s-obsidian img")) {
    const src = img.getAttribute("src");
    if (!src || !src.startsWith("/") || src.endsWith(".svg")) continue;   // 외부/벡터 제외
    const file = "./src/site" + decodeURI(src);                            // URL → 파일 경로 (한글 파일명!)
    if (!(await isDecodableImage(file))) continue;
    try {
      const meta = transformImage(file);
      fillPictureSourceSets(src, img.classList.value, img.getAttribute("alt"), meta, img.getAttribute("width") || "", img);
    } catch { /* 장애 내성: 원본 유지 */ }
  }
}

// eleventyConfig.on("eleventy.after", async () => { await Promise.all(pendingImageJobs); pendingImageJobs.length = 0; });
```

**왜 이렇게 설계했나**

| 결정 | 이유 |
|---|---|
| `statsSync`로 URL 먼저 | HTML 생성에는 URL만 필요. 실제 변환을 기다리면 렌더링이 멈춤 |
| fire-and-forget + `.catch` | 변환은 백그라운드, 실패해도 unhandled rejection 없음 |
| `eleventy.after`에서 대기 | 빌드가 “완료”를 보고한 뒤에도 작업이 남아 CI가 프로세스를 죽이는 것 방지 |
| 디코드 프로브 | 주석: *“feeding an undecodable file to eleventy-img fails the whole build via unhandled promise rejections in its internals.”* — `.catch`로도 못 막는 내부 거부가 있어 **사전 차단** |
| `decodeURI(src)` | `/img/user/%ED%95%9C%EA%B8%80.png` → 실제 파일명 |
| 너비 500/700만 | `fillPictureSourceSets`가 두 개만 참조, 원본은 `<img src>` 폴백 |

---

## 12. 파비콘

`normalize-favicon.js`: 사용자가 `favicon.svg`라는 이름으로 **PNG/JPEG를 올리는** 실수를 흡수합니다.

```js
// 핵심 아이디어
const RASTER = [
  { mime: "image/png",  bytes: [0x89, 0x50, 0x4e, 0x47] },
  { mime: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
];
function wrapRaster(buffer, mime) {
  const href = `data:${mime};base64,${buffer.toString("base64")}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">` +
         `<image width="512" height="512" href="${href}"/></svg>`;    // 래스터를 SVG로 감싼다
}
```

그 결과 `.cache/favicon.normalized.svg`를 `eleventy-plugin-gen-favicons`가 받아 각종 크기 PNG와 `manifest`를 생성합니다:

```njk
{% favicons './.cache/favicon.normalized.svg', appleIconBgColor='#123' %}
```

> 💡 **사용자 실수를 빌드가 흡수**하는 것도 장애 내성의 일부입니다. “파일 형식이 틀렸습니다”로 빌드를 실패시키는 대신 정상 동작하는 형태로 바꿉니다.

---

## 13. RSS

```js
const pluginRss = require("@11ty/eleventy-plugin-rss");
eleventyConfig.addPlugin(pluginRss, { posthtmlRenderOptions: { closingSingleTag: "slash", singleTags: ["link"] } });
```

제공 필터: `dateToRfc3339`, `dateToRfc822`, `getNewestCollectionItemDate`, `absoluteUrl`, `htmlToAbsoluteUrls`.

```njk
<content type="html">{{- note.templateContent | hideDataview | taggify | link | resolveMdLinks(note.inputPath) | htmlToAbsoluteUrls(meta.siteBaseUrl) | xmlSafe -}}</content>
```

> 🔍 피드는 **다른 노트의 내용**을 렌더하므로, `resolveMdLinks`가 `this.page`(=feed.xml)가 아니라 `note.inputPath`를 기준으로 상대 링크를 해석하도록 인자를 받습니다. `xmlSafe`는 `<br>` → `<br />` 등 XML 규칙을 맞춥니다.

---

## 14. 연습 문제

1. **(★★)** 트랜스폼을 추가해 본문의 모든 `<img>`에 `loading="lazy" decoding="async"`를 넣으세요(이미 있으면 건너뛰기).
2. **(★★★)** 4절 콜아웃 변환기에 대해 “제목만 있는 콜아웃”, “메타데이터 `[!note|wide]`”, “3단 중첩” 테스트 케이스를 작성하세요.
3. **(★★★)** 미니파이 캐시의 적중률을 측정하는 카운터를 넣고, 실제 빌드에서 JS 캐시 적중률을 출력하세요.
4. **(★★★★)** `transformPictures`를 개선해 `<picture>`에 `sizes`/`srcset`(너비 기술자 `500w, 700w`)을 쓰는 표준 방식으로 바꾸고, 두 방식의 장단점을 비교하세요.
5. **(★★★★)** 이미지 처리 동시성을 1/2/4/8로 바꿔 빌드 시간과 최대 RSS 메모리(`/usr/bin/time -v`)를 측정하고 최적값을 찾으세요.

### 정답 예시

```js
// 1
eleventyConfig.addTransform("lazy-images", function (str) {
  if (!str || !(this.page.outputPath || "").endsWith(".html") || !str.includes("<img")) return str;
  const root = parse(str);
  for (const img of root.querySelectorAll("img")) {
    if (!img.getAttribute("loading")) img.setAttribute("loading", "lazy");
    if (!img.getAttribute("decoding")) img.setAttribute("decoding", "async");
  }
  return root.toString();
});
```

> 1번 개선: 이미 `obsidian-html` 트랜스폼이 파싱한 트리가 있으니, 새 트랜스폼을 만들기보다 `transformPictures` 단계에 합치는 것이 6절의 원칙에 맞습니다.

---

## 15. 체크리스트

- [ ] 정규식 대신 DOM 파서를 써야 하는 경우를 판단한다
- [ ] node-html-parser로 태그 변경·클래스·속성·innerHTML 조작을 할 수 있다
- [ ] 후위 순회 재귀로 중첩 구조를 변환할 수 있다
- [ ] 트랜스폼 통합과 조기 반환으로 파싱 비용을 줄인다
- [ ] html-minifier-terser 옵션과 `preserveLineBreaks` 성능 문제를 안다
- [ ] 라이브러리 동작을 보존하는 캐시 래퍼를 설계할 수 있다
- [ ] eleventy-img의 `Image()`/`statsSync()` 차이와 fire-and-forget 패턴을 안다
- [ ] 장애 내성(디코드 프로브, 원본 폴백)을 설계할 수 있다

← [8장](08_markdown-it_파서와_플러그인.md) · [10장. jsep으로 만드는 인터프리터 →](10_jsep으로_만드는_인터프리터.md)
