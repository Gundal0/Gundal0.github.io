# 4장. HTML · CSS · SCSS — 디지털 가든의 겉모습 만들기

> **난이도**: ★ → ★★★
> **선수 지식**: 없음
> **이 장을 마치면**: 이 프로젝트의 레이아웃 HTML 구조와 스타일 계층(obsidian-base → 테마 → digital-garden-base → custom-style)을 이해하고, CSS 변수와 SCSS로 나만의 테마를 만든다.

---

## 목차

1. [HTML 문서의 뼈대](#1-html-문서의-뼈대)
2. [시맨틱 태그와 접근성](#2-시맨틱-태그와-접근성)
3. [head 안의 것들: meta, link, script](#3-head-안의-것들)
4. [반응형 이미지: picture와 srcset](#4-반응형-이미지)
5. [CSS 기본: 선택자·명시도·캐스케이드](#5-css-기본)
6. [박스 모델과 레이아웃: Flexbox, Grid, position](#6-박스-모델과-레이아웃)
7. [CSS 사용자 정의 속성(변수)과 테마](#7-css-변수와-테마)
8. [반응형: 미디어 쿼리와 color-scheme](#8-반응형)
9. [Sass/SCSS 문법](#9-sassscss-문법)
10. [Sass 빌드: CLI와 JS API](#10-sass-빌드)
11. [이 프로젝트의 스타일 아키텍처](#11-스타일-아키텍처)
12. [실습: 나만의 가든 테마 만들기](#12-실습)
13. [연습 문제](#13-연습-문제)
14. [체크리스트](#14-체크리스트)

---

## 1. HTML 문서의 뼈대

```html
<!DOCTYPE html>
<html lang="ko">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>나의 정원</title>
    <link rel="stylesheet" href="/styles/style.css">
  </head>
  <body class="theme-dark">
    <nav class="navbar">...</nav>
    <main class="content">
      <header><h1>제목</h1></header>
      <p>본문</p>
    </main>
    <aside class="sidebar">...</aside>
    <footer>...</footer>
  </body>
</html>
```

> 🔍 `src/site/_includes/layouts/note.njk`의 실제 구조:
> ```
> html[lang=meta.mainLanguage, style="color-scheme: only dark"]
> ├─ head ← components/pageheader.njk
> └─ body.theme-dark.markdown-preview-view.markdown-rendered …
>    ├─ (navigation region: 파일 트리 또는 navbar)
>    ├─ main.content.cm-s-obsidian
>    │   ├─ header (h1 제목, 태그, 슬롯)
>    │   └─ 본문 HTML
>    ├─ aside (sidebar.njk: 그래프, TOC, 백링크)
>    └─ 스크립트들
> ```
> `markdown-preview-view`, `cm-s-obsidian` 같은 클래스는 **Obsidian 앱 내부 클래스 이름**입니다. 이 이름을 그대로 쓰기 때문에 Obsidian 커뮤니티 테마 CSS가 웹에서도 그대로 적용됩니다. 영리한 호환 전략입니다.

---

## 2. 시맨틱 태그와 접근성

| 태그 | 의미 |
|---|---|
| `<header>`, `<footer>` | 머리말/꼬리말 |
| `<nav>` | 내비게이션 |
| `<main>` | 문서의 주 콘텐츠(페이지당 1개) |
| `<aside>` | 부가 정보(사이드바) |
| `<article>`, `<section>` | 독립 글 / 구획 |
| `<h1>`~`<h6>` | 제목 계층 (TOC 생성의 근거) |

**접근성(a11y) 기본**

```html
<button type="button" aria-label="닫기"><i data-lucide="x"></i></button>  <!-- 아이콘 버튼엔 aria-label -->
<span class="page-panel-handle" aria-hidden="true"></span>                <!-- 장식 요소는 숨김 -->
<img src="a.png" alt="그래프 화면 캡처">                                    <!-- 대체 텍스트 -->
```

> 🔍 `sidebar.njk`의 닫기 버튼은 `aria-label="{{ meta.uiStrings.pagePanelClose }}"`로 **다국어화된 레이블**을 씁니다.

---

## 3. head 안의 것들

```html
<meta name="description" content="요약">
<meta property="og:title" content="SNS 미리보기 제목">   <!-- Open Graph는 property -->
<link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="/styles/a.css?v=2026-11-14">  <!-- 쿼리스트링으로 캐시 무효화 -->

<script src="a.js"></script>          <!-- 파싱 멈추고 즉시 실행 -->
<script defer src="b.js"></script>    <!-- 파싱 끝난 뒤 순서대로 실행 -->
<script async src="c.js"></script>    <!-- 다운로드 끝나는 즉시 실행(순서 보장 X) -->
<script type="module">import x from "y";</script>  <!-- ESM, 기본적으로 defer -->

<script type="importmap">
{ "imports": { "d3-force": "https://cdn.jsdelivr.net/npm/d3-force@3.0.0/+esm" } }
</script>
```

> 🔍 `pageheader.njk`가 이 모든 것을 사용합니다.
> - `metatags` 프론트매터를 돌며 `og:`로 시작하면 `property`, 아니면 `name` 속성
> - Alpine.js는 `defer` (DOM이 다 만들어진 뒤 초기화돼야 하므로)
> - Prism은 `async` (순서 무관)
> - d3는 **import map**으로 `import { forceSimulation } from 'd3-force'`를 가능하게 함 (번들러 없이 ESM 사용)
> - `integrity="sha512-..."` + `crossorigin` = **SRI(Subresource Integrity)**: CDN 파일이 변조되면 브라우저가 실행 거부

---

## 4. 반응형 이미지

```html
<picture>
  <source media="(max-width:480px)"  srcset="/img/optimized/a-500.webp" type="image/webp">
  <source media="(max-width:480px)"  srcset="/img/optimized/a-500.jpeg">
  <source media="(max-width:1920px)" srcset="/img/optimized/a-700.webp" type="image/webp">
  <source media="(max-width:1920px)" srcset="/img/optimized/a-700.jpeg">
  <img src="/img/user/a.png" alt="설명" width="300">
</picture>
```

브라우저는 위에서부터 **조건(media)과 형식(type)을 만족하는 첫 source**를 고릅니다. webp를 지원하지 않는 구형 브라우저는 jpeg로, 아무 것도 맞지 않으면 `<img>`의 원본으로.

> 🔍 `.eleventy.js`의 `fillPictureSourceSets`가 본문 `<img>`를 정확히 이 구조로 바꿉니다(9장).

---

## 5. CSS 기본

### 5.1 선택자

```css
p { }                     /* 타입 */
.callout { }              /* 클래스 */
#page-panel { }           /* id */
a.internal-link { }       /* 결합 */
.content > table { }      /* 자식 */
.toc a { }                /* 자손 */
h2 + p { }                /* 인접 형제 */
a[href^="http"] { }       /* 속성 시작 */
.callout[data-callout="warning"] { }   /* 속성 값 */
a:hover, li:first-child, p::first-line { }
.callout.is-collapsed .callout-content { display: none; }
:is(h1, h2, h3) { }  :where(.a, .b) { }  .card:has(img) { }
```

### 5.2 명시도(Specificity)와 캐스케이드

| 선택자 | 명시도 (id, class, type) |
|---|---|
| `p` | (0,0,1) |
| `.tag` | (0,1,0) |
| `main .tag` | (0,1,1) |
| `#x .tag` | (1,1,0) |
| `style="..."` | 인라인: 최우선 |
| `!important` | 모든 것 위 (남용 금지) |

명시도가 같으면 **나중에 선언된 것**이 이깁니다. 그래서 CSS 파일 **로드 순서**가 중요합니다.

> 🔍 `pageheader.njk`의 링크 순서:
> 1. `obsidian-base.css` + 테마 CSS **또는** `style.css`(기본 테마)
> 2. `digital-garden-base.css`
> 3. `custom-style.css` ← **사용자**
> 4. 플러그인 스타일 — 주석 *“Plugin styles load before user styles so user CSS keeps the last word”*
> 5. 사용자 컴포넌트 스타일(`dynamics.styles`)
>
> 그리고 `custom-style.scss`의 안내: *“ADD YOUR CUSTOM STYLING HERE (INSIDE THE body {...} section.)”* — `body { h1 {...} }`로 쓰면 `body h1`이 되어 명시도가 (0,0,2)로 올라가 기본 스타일 `h1`(0,0,1)을 이깁니다.

---

## 6. 박스 모델과 레이아웃

```css
* { box-sizing: border-box; }   /* width에 padding/border 포함 — 거의 모든 프로젝트의 첫 줄 */

.box {
  margin: 16px;           /* 바깥 여백 */
  border: 1px solid #444;
  padding: 12px 12px 12px 24px;  /* 위 오른 아래 왼 (콜아웃의 --callout-padding) */
}
```

### 6.1 Flexbox — 1차원 정렬

```css
.navbar {
  display: flex;
  justify-content: space-between;   /* 주축: 로고 ← → 액션 버튼 */
  align-items: center;              /* 교차축 */
  gap: 8px;
}
.navbar-actions { display: flex; gap: 4px; }
```

### 6.2 Grid — 2차원 배치

```css
.layout {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr) 320px;  /* 파일트리 | 본문 | 사이드바 */
  min-height: 100vh;
}
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; }
```

> 🔍 Bases의 cards 뷰(`views.js`, `obsidian-bases.scss`)가 `auto-fill + minmax` 패턴을 씁니다.

### 6.3 position

```css
#tooltip-wrapper { position: fixed; z-index: 10; }  /* 링크 미리보기: 뷰포트 기준 */
.sidebar { position: sticky; top: 0; }              /* 스크롤 따라 붙음 */
.callout-fold { position: absolute; right: 8px; }   /* 가장 가까운 positioned 조상 기준 */
```

---

## 7. CSS 변수와 테마

```css
:root {
  --background-primary: rgb(32, 31, 31);
  --text-normal: #dcddde;
  --text-accent: rgb(97, 186, 245);
}
body { background: var(--background-primary); color: var(--text-normal); }
a    { color: var(--text-accent, blue); }   /* 두 번째 인자 = 폴백 */

.theme-light {                               /* 범위 안에서 재정의 */
  --background-primary: #fff;
  --text-normal: #222;
}
```

CSS 변수의 특징:

- **런타임에 상속·재정의**된다 (Sass 변수는 컴파일 시 사라짐)
- JS에서 읽고 쓸 수 있다

```js
getComputedStyle(document.body).getPropertyValue("--text-accent");
document.body.style.setProperty("--dg-content-max-width", "900px");
```

> 🔍 `calloutScript.njk`는 `getComputedStyle(elem).getPropertyValue('--callout-icon')`로 **CSS 변수에 담긴 아이콘 이름**을 읽어 Lucide 아이콘을 삽입합니다. 테마 CSS만 바꿔도 콜아웃 아이콘이 바뀌는, CSS ↔ JS 협업의 좋은 예입니다.
> 🔍 README의 `--dg-content-max-width`, `--dg-sidebar-max-width` 등이 이 프로젝트가 공개한 **테마 API**입니다.

```css
/* 콜아웃 타입별 색 — Obsidian 방식 */
.callout[data-callout="warning"] { --callout-color: 236, 117, 0; --callout-icon: lucide-alert-triangle; }
.callout { background: rgba(var(--callout-color), 0.1); border-left: 4px solid rgb(var(--callout-color)); }
```

---

## 8. 반응형

```css
/* 모바일 우선: 기본은 작은 화면, 큰 화면에서 확장 */
.sidebar { display: none; }
@media (min-width: 1000px) {
  .sidebar { display: block; }
}

/* 사용자 OS 설정 */
@media (prefers-color-scheme: dark) { }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }

/* 인쇄 */
@media print { .sidebar, nav { display: none; } }
```

```html
<html style="color-scheme: only dark">   <!-- 스크롤바·폼 컨트롤도 다크로, 브라우저 자동 반전 방지 -->
```

> 🔍 파일 트리는 JS(Alpine)로 `window.innerWidth >= 1000`을 판별해 데스크톱/모바일 UI를 전환합니다(12장). CSS만으로 가능한 것은 CSS로, 상태(열림/닫힘)가 필요하면 JS로 — 역할 분담을 보세요.

---

## 9. Sass/SCSS 문법

Sass는 CSS로 컴파일되는 전처리기입니다. **SCSS**는 CSS와 같은 중괄호 문법을 쓰는 Sass 방언입니다.

### 9.1 중첩과 부모 참조 `&`

```scss
.callout {
  padding: 12px;
  &.is-collapsed .callout-content { display: none; }   // .callout.is-collapsed .callout-content
  &-title { font-weight: 600; }                        // .callout-title
  .theme-light & { background: #f5f5f5; }              // .theme-light .callout
  &:hover { opacity: .9; }
}
```

### 9.2 변수, 맵, 반복

```scss
$breakpoint: 1000px;
$callouts: (
  note:    (68, 138, 255),
  warning: (236, 117, 0),
  danger:  (233, 49, 71),
);

@each $name, $rgb in $callouts {
  .callout[data-callout="#{$name}"] {
    --callout-color: #{nth($rgb, 1)}, #{nth($rgb, 2)}, #{nth($rgb, 3)};
  }
}

@media (min-width: $breakpoint) { .sidebar { display: block; } }
```

### 9.3 믹스인과 함수

```scss
@mixin card($radius: 8px) {
  border-radius: $radius;
  box-shadow: 0 2px 8px rgba(0, 0, 0, .2);
  overflow: hidden;
}
.bases-card { @include card(12px); }

@function rem($px, $base: 16px) { @return calc($px / $base) * 1rem; }
h1 { font-size: rem(32px); }   // 2rem
```

### 9.4 모듈 시스템: @use / @forward (권장) vs @import (폐기 예정)

```scss
// _tokens.scss  (partial: _로 시작 → 단독 출력 안 됨)
$accent: #61baf5;

// style.scss
@use "tokens";
a { color: tokens.$accent; }
@use "sass:math";
.half { width: math.div(100%, 2); }
```

### 9.5 상속 @extend와 플레이스홀더

```scss
%visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.sr-only { @extend %visually-hidden; }
```

### 9.6 CSS 변수 vs Sass 변수

| | Sass `$var` | CSS `--var` |
|---|---|---|
| 결정 시점 | 컴파일 | 런타임 |
| 상속/범위 재정의 | ✗ | ✓ |
| 연산·반복·조건 | ✓ | `calc()` 정도 |
| JS 접근 | ✗ | ✓ |
| 용도 | 빌드 시 생성 로직 | 테마·사용자 커스터마이징 |

> 💡 이 프로젝트처럼 “사용자가 테마를 갈아 끼우는” 시스템은 **CSS 변수**가 공개 API, Sass는 내부 생산성 도구로 쓰는 것이 정석입니다.

---

## 10. Sass 빌드

### 10.1 CLI

```bash
npx sass src/site/styles:dist/styles --style compressed    # 폴더:폴더
npx sass --watch src/site/styles:dist/styles               # 감시
npx sass in.scss out.css --source-map
```

### 10.2 JS API

```js
const sass = require("sass");
const result = sass.compile("src/site/styles/custom-style.scss", { style: "compressed" });
console.log(result.css.slice(0, 100));

const r2 = sass.compileString(".a { .b { color: red } }");
console.log(r2.css);   // .a .b { color: red; }
```

> 🔍 `pluginLoader.compilePluginStyles`는 CLI 대신 JS API를 **파일별로 try/catch**하며 호출합니다. 주석: *“so a syntax error in one third-party stylesheet warns instead of failing the whole build, and disabled plugins aren't compiled at all.”* — CLI로 폴더 전체를 컴파일하면 하나의 오류가 전부를 멈춥니다.

---

## 11. 스타일 아키텍처

```
src/site/styles/
├── style.scss               (212줄)  기본 다크 테마 — "수정 금지, 업데이트 시 덮어씀"
├── obsidian-base.scss       (19k줄)  Obsidian 앱 기본 CSS (외부 테마 사용 시 바탕)
├── obsidian-bases.scss      (264줄)  Bases 뷰(table/cards/list) 스타일
├── digital-garden-base.scss (2k줄)   가든 고유 UI: 파일트리, 사이드바, 검색, 그래프
├── custom-style.scss        (13줄)   ★ 사용자 영역
└── user/                    (선택)   사용자 SCSS → dynamics.styles 로 자동 링크
```

```mermaid
flowchart LR
  A{THEME 설정?} -- 예 --> B[obsidian-base.css] --> C[_theme.해시.css]
  A -- 아니오 --> D[style.css]
  C --> E[digital-garden-base.css]
  D --> E
  E --> F[custom-style.css]
  F --> G[plugins/*.css]
  G --> H[styles/user/*.css]
```

**업데이트 안전성 설계**: `plugin-info.json`의 `filesToAdd`에 `custom-style.scss`가 있고, Obsidian 플러그인은 “없을 때만 추가”합니다. 즉 **템플릿 업데이트가 사용자 스타일을 덮어쓰지 않도록** 파일 단위로 책임을 분리했습니다.

---

## 12. 실습

`src/site/styles/custom-style.scss`:

```scss
@use "sass:color";

$accent: #7ad3a5;     // 민트 정원

body {
  --dg-content-max-width: 820px;
  --text-accent: #{$accent};
  --text-accent-hover: #{color.adjust($accent, $lightness: 10%)};
  --background-primary: #14191a;
  --background-secondary: #1c2325;

  h1 { color: $accent; letter-spacing: -0.02em; }
  h2 { color: color.adjust($accent, $hue: 40deg); border-bottom: 1px solid #ffffff1a; padding-bottom: .3em; }

  a.internal-link {
    text-decoration: none;
    border-bottom: 1px dashed currentColor;
    &.is-unresolved { opacity: .5; border-bottom-style: dotted; }
  }

  a.tag {
    background: rgba($accent, .12);
    border-radius: 999px;
    padding: 0 .6em;
  }

  .callout { border-radius: 10px; }

  @media (max-width: 600px) {
    h1 { font-size: 1.6rem; }
  }
}
```

```bash
npm run dev   # 저장할 때마다 watch:sass 가 dist/styles/custom-style.css 재생성
```

---

## 13. 연습 문제

1. **(★)** 내부 링크 중 아직 없는 노트(`is-unresolved`)를 빨간 취소선으로 표시하세요.
2. **(★★)** Sass `@each`로 `note/tip/warning/danger` 4가지 콜아웃 색을 생성하세요.
3. **(★★)** 인쇄할 때 사이드바·내비게이션을 숨기고 본문 폭을 100%로 만드세요.
4. **(★★★)** `prefers-color-scheme: light`일 때 자동으로 라이트 팔레트로 바뀌게 하되, `BASE_THEME`이 `color-scheme: only dark`를 지정하므로 어떤 충돌이 생기는지 조사하고 해결책을 제시하세요.
5. **(★★★)** 명시도 문제: 테마 CSS의 `.markdown-rendered h1 { color: red }`를 `custom-style`에서 이기려면? `!important` 없이 세 가지 방법을 쓰세요.

### 정답 예시

```scss
// 1
body a.internal-link.is-unresolved { color: #e5534b; text-decoration: line-through; }

// 2
$types: (note: #448aff, tip: #00bfa5, warning: #ec7500, danger: #e93147);
@each $t, $c in $types {
  .callout[data-callout="#{$t}"] { --callout-color: #{red($c)}, #{green($c)}, #{blue($c)}; }
}

// 3
@media print {
  nav, aside, .filetree-sidebar { display: none !important; }
  main.content { max-width: 100% !important; }
}
```

5번: ① 명시도 올리기 `body .markdown-rendered h1` ② 같은 명시도로 **나중에 로드**(custom-style은 이미 뒤) ③ `:is(#_, .markdown-rendered) h1`처럼 id 가중치를 흉내 내거나 `@layer`로 계층 관리.

---

## 14. 체크리스트

- [ ] `defer`, `async`, `type="module"`, import map의 차이를 설명한다
- [ ] `<picture>`의 source 선택 규칙을 안다
- [ ] 명시도를 계산하고 로드 순서로 우선순위를 설계한다
- [ ] CSS 변수와 Sass 변수의 차이·용도를 안다
- [ ] Sass의 `&`, `@each`, `@mixin`, `@use`를 쓸 수 있다
- [ ] 이 프로젝트의 스타일 로드 순서와 “사용자 파일 분리” 전략을 설명한다

← [3장](03_npm과_빌드_스크립트.md) · [5장. Markdown·YAML·JSON →](05_Markdown_YAML_JSON.md)
