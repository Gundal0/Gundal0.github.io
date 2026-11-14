# Digital Garden 아키텍처 분석서

> **대상 저장소**: `Gundal0.github.io` (원본 템플릿: [oleeskild/digitalgarden](https://github.com/oleeskild/digitalgarden))
> **목적**: Obsidian 볼트의 노트를 정적 웹사이트(“디지털 가든”)로 빌드해 GitHub Pages에 배포하는 프로젝트의 구조·동작·학습 경로를 한 문서에 정리한다.
> **작성 기준일**: 2026-11-14 (package-lock.json 기준 버전)

---

## 목차

1. [프로젝트 한눈에 보기](#1-프로젝트-한눈에-보기)
2. [사용 언어와 라이브러리](#2-사용-언어와-라이브러리)
   - 2.1 언어
   - 2.2 빌드 타임(Node.js) 라이브러리
   - 2.3 런타임(브라우저) 라이브러리
   - 2.4 개발·테스트·배포 도구
3. [전체 아키텍처](#3-전체-아키텍처)
   - 3.1 3계층 구조
   - 3.2 시스템 컨텍스트 다이어그램
4. [동작 흐름도 — 처음 실행부터 브라우저 표시까지](#4-동작-흐름도--처음-실행부터-브라우저-표시까지)
   - 4.1 전체 흐름(Big Picture)
   - 4.2 `npm run build` 단계별 흐름
   - 4.3 `.eleventy.js` 설정 로딩 순서
   - 4.4 Eleventy 빌드 파이프라인 상세
   - 4.5 노트 1개가 HTML이 되기까지
   - 4.6 브라우저 런타임 흐름
   - 4.7 개발 모드(`npm run dev`) 흐름
   - 4.8 CI/CD 배포 흐름
5. [소스 코드 구조](#5-소스-코드-구조)
   - 5.1 디렉터리 트리
   - 5.2 루트 파일
   - 5.3 `src/helpers` — 빌드 로직
   - 5.4 `src/site` — Eleventy 입력 디렉터리
   - 5.5 `src/plugins` — 가든 플러그인
   - 5.6 생성되는 출력물(`dist/`)
6. [핵심 서브시스템 심층 분석](#6-핵심-서브시스템-심층-분석)
   - 6.1 데이터 캐스케이드와 노트 설정
   - 6.2 Markdown 렌더링 파이프라인
   - 6.3 위키링크 해석과 그래프 생성
   - 6.4 파일 트리 생성
   - 6.5 플러그인 시스템(슬롯/리전/훅)
   - 6.6 Bases 엔진(쿼리 언어 인터프리터)
   - 6.7 HTML 후처리 트랜스폼
   - 6.8 이미지 최적화
   - 6.9 성능 최적화 기법 모음
   - 6.10 장애 내성(Fault Tolerance) 설계
7. [설정(환경 변수·프론트매터) 레퍼런스](#7-설정환경-변수프론트매터-레퍼런스)
8. [확장 포인트 — 어디를 고치면 되나](#8-확장-포인트--어디를-고치면-되나)
9. [이 프로젝트를 공부하기 위한 학습 가이드](#9-이-프로젝트를-공부하기-위한-학습-가이드)
   - 9.1 선수 지식 체크리스트
   - 9.2 추천 소스 읽기 순서
   - 9.3 실습 과제(난이도별)
   - 9.4 디버깅 팁
   - 9.5 자주 겪는 문제
10. [용어집](#10-용어집)
11. [참고 자료](#11-참고-자료)

---

## 1. 프로젝트 한눈에 보기

| 항목 | 내용 |
|---|---|
| 종류 | 정적 사이트 생성(SSG, Static Site Generation) 프로젝트 |
| 핵심 엔진 | **Eleventy(11ty) 3.1** |
| 입력 | `src/site/notes/**/*.md` — Obsidian *Digital Garden* 플러그인이 publish한 마크다운 노트 (현재 92개) |
| 출력 | `dist/` — 순수 HTML/CSS/JS/JSON 정적 파일 |
| 배포 | GitHub Actions → GitHub Pages (Netlify/Vercel 설정도 포함) |
| 런타임 서버 | 없음. 검색·그래프·링크 미리보기 등은 모두 브라우저에서 JSON을 받아 처리 |
| 확장 방식 | `src/plugins/<id>/garden-plugin.json` 기반 플러그인 시스템 + `userSetup.js` 훅 |
| Node 버전 | `engines.node = 22.x` (CI는 22, build.yml은 20) |

**핵심 아이디어**: “Obsidian에서 쓰던 문법(위키링크 `[[...]]`, 콜아웃 `> [!note]`, 태그 `#tag`, Bases 쿼리 등)을 빌드 타임에 HTML로 변환하고, 노트 간 링크 정보를 `graph.json`, 검색 정보를 `searchIndex.json`으로 미리 계산해 둔다.”

```
 Obsidian Vault ──(Digital Garden 플러그인: GitHub API로 커밋)──▶ GitHub repo(src/site/notes)
                                                                   │ push
                                                                   ▼
                                                     GitHub Actions: npm run build
                                                                   │
                                                                   ▼
                                                    dist/ (HTML, CSS, graph.json, searchIndex.json …)
                                                                   │ deploy-pages
                                                                   ▼
                                                     https://gundal0.github.io  ◀── 방문자 브라우저
```

---

## 2. 사용 언어와 라이브러리

### 2.1 언어

| 언어 | 사용 위치 | 역할 | 튜토리얼 |
|---|---|---|---|
| **JavaScript (Node.js, CommonJS)** | `.eleventy.js`, `src/helpers/**`, `src/site/_data/**`, `src/plugins/*/index.js` | 빌드 로직 전체 | `tutorials/01`, `02` |
| **JavaScript (브라우저, ES Modules)** | `.njk` 안의 `<script>` / `<script type="module">` | 그래프, 검색, 콜아웃, TOC 등 UI 동작 | `tutorials/01`, `12~14` |
| **JavaScript (ESM, 테스트)** | `*.test.js` | Vitest 단위 테스트 (`import` 문법) | `tutorials/11` |
| **Nunjucks (`.njk`)** | `src/site/**/*.njk`, `src/plugins/*/templates` | HTML 템플릿, JSON/XML 생성 | `tutorials/07` |
| **Markdown** | `src/site/notes/**/*.md` | 콘텐츠(Obsidian 확장 문법 포함) | `tutorials/05`, `08` |
| **YAML** | 프론트매터, `.github/workflows/*.yml`, Bases 쿼리 | 메타데이터·CI 정의 | `tutorials/05`, `15` |
| **JSON** | `package.json`, `garden-plugin.json`, `notes.json`, `graph.json` | 설정·데이터 교환 | `tutorials/05` |
| **SCSS / CSS** | `src/site/styles/*.scss` | 스타일 (Sass로 컴파일), CSS 변수 기반 테마 | `tutorials/04` |
| **HTML** | 레이아웃 템플릿 | 문서 구조 | `tutorials/04` |
| **TOML** | `netlify.toml` | Netlify 배포 설정 | `tutorials/15` |
| **Shell / dotenv** | `.env`, npm scripts | 환경 변수·명령 | `tutorials/03` |

### 2.2 빌드 타임(Node.js) 라이브러리

`package.json` / `package-lock.json` 기준 실제 설치 버전.

| 라이브러리 | 버전 | 분류 | 이 프로젝트에서의 역할 | 사용 위치 |
|---|---|---|---|---|
| `@11ty/eleventy` | 3.1.2 | SSG 엔진 | 템플릿 → HTML 빌드의 중심 | `.eleventy.js` |
| `@11ty/eleventy-img` | 4.0.2 | 이미지 | 노트 이미지를 webp/jpeg 500·700px로 변환 (내부적으로 `sharp` 0.33) | `.eleventy.js`, `imageFormat.js` |
| `@11ty/eleventy-plugin-rss` | 2.0.4 | 피드 | `feed.xml`(Atom) 생성 필터 제공 | `.eleventy.js`, `feed.njk` |
| `eleventy-plugin-gen-favicons` | 1.1.3 | 파비콘 | SVG → 각종 크기의 favicon 생성 `{% favicons %}` | `pageheader.njk` |
| `eleventy-plugin-nesting-toc` | 1.3.0 | TOC | `toc` 필터로 목차 HTML 생성 | `sidebar.njk` |
| `markdown-it` | 14.3.0 | 마크다운 파서 | Markdown → HTML 렌더러 | `.eleventy.js` |
| `markdown-it-anchor` | 9.0.1 | md 플러그인 | 제목에 id 앵커 부여 | 〃 |
| `markdown-it-mark` | 4.0.0 | md 플러그인 | `==하이라이트==` → `<mark>` | 〃 |
| `markdown-it-footnote` | 3.0.3 | md 플러그인 | 각주 `[^1]` | 〃 |
| `markdown-it-attrs` | 4.3.1 | md 플러그인 | `{.class #id}` 속성 부여 | 〃 |
| `markdown-it-task-checkbox` | 1.0.6 | md 플러그인 | `- [ ]` 체크박스 | 〃 |
| `markdown-it-plantuml` | 1.4.1 | md 플러그인 | ```` ```plantuml ```` 다이어그램 | 〃 |
| `markdown-it-mathjax3` | 4.3.2 | md 플러그인 | `$수식$` → SVG (dg-math 플러그인) | `plugins/dg-math` |
| `gray-matter` | 4.0.3 | 프론트매터 | `---` YAML 헤더 파싱 (내부 `js-yaml` 3.15) | `matterOptions.js`, `homePage.js` |
| `yaml` | 2.8.3 | YAML 파서 | Bases 쿼리 블록 파싱 | `bases-engine/queryEngine.js` |
| `jsep` | 1.4.0 | 표현식 파서 | Bases 필터/수식 문자열 → AST | `bases-engine/exprParser.js` |
| `node-html-parser` | 7.0.2 | HTML DOM | 빌드 후 HTML을 파싱해 콜아웃·표·이미지 변환 | `.eleventy.js` |
| `html-minifier-terser` | 7.2.0 | 압축 | HTML 압축 (내부 `terser` 5.31 / `clean-css`) | `.eleventy.js` |
| `@sindresorhus/slugify` | 1.1.2 | 문자열 | 제목·파일명 → URL slug | `helpers/utils.js` |
| `dotenv` | 16.4.5 | 환경 변수 | `.env` → `process.env` | 여러 곳 |
| `glob` | 10.5.0 | 파일 탐색 | 테마/로고 파일 찾기 | `meta.js`, `get-theme.js` |
| `fs-file-tree` | 1.1.2 | 파일 탐색 | 사용자 컴포넌트 디렉터리 스캔 | `_data/dynamics.js` |
| `axios` | 1.18.1 | HTTP | Obsidian 테마 CSS 다운로드 | `get-theme.js` |
| `sass` | 1.77.6 | CSS 전처리 | SCSS → CSS 컴파일 (CLI + JS API) | npm scripts, `pluginLoader.js` |
| `npm-run-all` | 4.1.5 | 스크립트 | npm 스크립트 병렬/순차 실행 | `package.json` |
| `cross-env` | 10.1.0 | 스크립트 | OS 무관하게 환경 변수 설정 | 〃 |
| `rimraf` | 4.4.1 | 스크립트 | `dist` 삭제 (`prebuild`) | 〃 |
| `vitest` | 4.1.0 | 테스트 | 단위 테스트 러너 | `*.test.js` |

> Eleventy 내부에는 템플릿 엔진 `nunjucks` 3.2.4와 `liquidjs` 10.27이 포함되어 있다(이 프로젝트는 Nunjucks를 주로 사용).

### 2.3 런타임(브라우저) 라이브러리 — CDN 로드

`src/site/_includes/components/pageheader.njk` 등에서 `<script>`로 불러온다. npm 설치가 아니라 **CDN**이다.

| 라이브러리 | 버전 | 역할 | 로드 위치 |
|---|---|---|---|
| **Alpine.js** + `@alpinejs/persist` | 3.11.1 | 선언형 UI 상태(`x-data`, `x-show`, `$persist`) — 파일 트리 접기/펴기, 그래프 토글 | `pageheader.njk` |
| **d3-force / d3-selection / d3-zoom / d3-drag** | 3.x | 그래프 물리 시뮬레이션·줌·드래그 (import map으로 ESM 로드) | `pageheader.njk`, `graphScript.njk` |
| **PixiJS** | 7.4.2 | WebGL 기반 그래프 노드/엣지 렌더링 | `pageheader.njk` |
| **Mermaid** | 11 | ```` ```mermaid ```` 다이어그램 렌더링 | `pageheader.njk` |
| **Prism.js** (+autoloader, okaidia 테마) | 1.25.0 | 코드 블록 문법 강조 | `pageheader.njk` |
| **FlexSearch** | 0.7.21 | 클라이언트 전문 검색 | `dg-search/templates/searchContainer.njk` |
| **Lucide** | latest | 아이콘(`<i data-lucide="...">`) | `lucideIcons.njk` |
| **whatwg-fetch** | 3.6.2 | 구형 브라우저용 fetch 폴리필 | `pageheader.njk` |
| **GitHub Gist embed** | - | ```` ```gist ```` 블록 → `<script src=gist.js>` | `.eleventy.js` |

### 2.4 개발·테스트·배포 도구

| 도구 | 파일 | 역할 |
|---|---|---|
| npm | `package.json` | 의존성·스크립트 관리 |
| Vitest | `src/helpers/**/*.test.js` | 단위 테스트 (`npm test`) |
| GitHub Actions | `.github/workflows/deploy.yml`, `build.yml` | 빌드·GitHub Pages 배포, 빌드 검사 |
| Dependabot | `.github/dependabot.yml` | 의존성 업데이트 PR |
| Netlify | `netlify.toml` | 대체 호스팅 설정 (publish=dist) |
| Vercel | `vercel.json` | 대체 호스팅 설정 |
| Agent Skill | `skills/garden-plugin-author/SKILL.md` | AI 에이전트용 플러그인 작성 가이드 |

---

## 3. 전체 아키텍처

### 3.1 3계층 구조

```
┌──────────────────────────────────────────────────────────────────────┐
│ ① 콘텐츠 계층 (Content)                                              │
│   src/site/notes/**/*.md   ← Obsidian 플러그인이 push                 │
│   프론트매터: dg-publish, permalink, tags(gardenEntry), title, hide…  │
└──────────────────────────────────────────────────────────────────────┘
                 │ (Eleventy가 읽음)
┌──────────────────────────────────────────────────────────────────────┐
│ ② 빌드 계층 (Build-time, Node.js)                                     │
│   .eleventy.js ── markdown-it 파이프라인 / 필터 / 트랜스폼 / 이벤트   │
│   src/helpers  ── linkUtils(그래프) filetreeUtils(트리) pluginLoader  │
│                   bases-engine(쿼리 인터프리터) imageFormat …         │
│   src/site/_data ─ meta, dynamics, plugins, eleventyComputed           │
│   src/site/_includes ─ Nunjucks 레이아웃/컴포넌트                     │
│   src/plugins  ── dg-search, dg-filetree, dg-math, dg-link-preview…   │
└──────────────────────────────────────────────────────────────────────┘
                 │ (dist/ 생성)
┌──────────────────────────────────────────────────────────────────────┐
│ ③ 런타임 계층 (Browser)                                               │
│   HTML + CSS + 인라인 JS                                              │
│   Alpine.js(상태) · d3+Pixi(그래프) · FlexSearch(검색) · Mermaid …    │
│   fetch('/graph.json'), fetch('/searchIndex.json')                    │
└──────────────────────────────────────────────────────────────────────┘
```

### 3.2 시스템 컨텍스트 다이어그램

```mermaid
flowchart LR
    subgraph Local["작성자 PC"]
        OB[Obsidian Vault] --> DGP[Digital Garden 플러그인]
    end
    DGP -- "GitHub API (커밋)" --> GH[(GitHub 저장소<br/>Gundal0.github.io)]
    GH -- push 이벤트 --> GA[GitHub Actions<br/>deploy.yml]
    GA -- "npm install && npm run build" --> DIST[dist/ 정적 파일]
    DIST -- upload-pages-artifact --> GP[GitHub Pages]
    THEME[(Obsidian 테마 CSS URL)] -. axios .-> GA
    CDN[(jsDelivr / cdnjs / unpkg)] -. JS 라이브러리 .-> BR
    GP --> BR[방문자 브라우저]
```

---

## 4. 동작 흐름도 — 처음 실행부터 브라우저 표시까지

### 4.1 전체 흐름(Big Picture)

```mermaid
flowchart TD
    A([npm run build]) --> B[prebuild: rimraf dist]
    B --> C[get-theme: node src/site/get-theme.js]
    C --> D{{병렬 실행 build:*}}
    D --> E[build:sass<br/>SCSS → dist/styles/*.css]
    D --> F[build:eleventy<br/>ELEVENTY_ENV=prod]
    F --> G[.eleventy.js 로딩<br/>설정 함수 실행]
    G --> H[eleventy.before 이벤트<br/>favicon 정규화·캐시 초기화·플러그인 슬롯 동기화]
    H --> I[전역 데이터 _data/*.js 실행]
    I --> J[템플릿 탐색 & 컬렉션 구성<br/>collections.note]
    J --> K[eleventyComputed 계산<br/>graph · filetree · settings · layout · permalink]
    K --> L[각 노트 렌더링<br/>markdown-it → 레이아웃 Nunjucks]
    L --> M[트랜스폼<br/>obsidian-html → canvas-markdown → htmlMinifier → jsonMinifier]
    M --> N[dist/에 파일 쓰기 + passthrough 복사]
    N --> O[eleventy.after 이벤트<br/>이미지 작업 대기·플러그인 SCSS 컴파일]
    O --> P([dist/ 완성 → 배포])
```

### 4.2 `npm run build` 단계별 흐름

`package.json`의 scripts:

```jsonc
"prebuild":       "rimraf dist",                                   // ① npm이 build 전에 자동 실행
"build":          "npm-run-all get-theme --parallel build:*",      // ② 테마 받기 → ③ build:* 병렬
"get-theme":      "node src/site/get-theme.js",
"build:sass":     "sass src/site/styles:dist/styles --style compressed",
"build:eleventy": "cross-env ELEVENTY_ENV=prod UV_THREADPOOL_SIZE=16 NODE_OPTIONS=--max-old-space-size=3072 eleventy"
```

| 순서 | 단계 | 하는 일 | 핵심 파일 |
|---|---|---|---|
| ① | `prebuild` | 이전 빌드 결과 `dist/` 삭제 | rimraf |
| ② | `get-theme` | `.env`의 `THEME` URL이 있으면 axios로 CSS를 받아 `src/site/styles/_theme.<sha256 8자리>.css`로 저장 (`theme.css`↔`obsidian.css` 자동 대체) | `get-theme.js` |
| ③-a | `build:sass` | `src/site/styles/*.scss` → `dist/styles/*.css` (압축) | Sass CLI |
| ③-b | `build:eleventy` | Eleventy 실행. `UV_THREADPOOL_SIZE=16`(libuv 스레드풀↑ → sharp/fs 병렬), 힙 3GB | `.eleventy.js` |

> `--parallel build:*`이므로 Sass와 Eleventy는 **동시에** 돈다. 두 작업은 서로 의존하지 않는다(HTML은 `/styles/style.css` 경로만 참조).

### 4.3 `.eleventy.js` 설정 로딩 순서

Eleventy가 시작되면 `.eleventy.js` 모듈을 `require`한다. **모듈 최상위 코드**가 먼저, 그다음 **export된 설정 함수**가 실행된다.

```mermaid
sequenceDiagram
    participant E as Eleventy CLI
    participant C as .eleventy.js (모듈 최상위)
    participant F as module.exports(eleventyConfig)
    participant P as pluginLoader
    participant U as userSetup.js

    E->>C: require()
    C->>C: normalizeFavicon(favicon.svg → .cache/favicon.normalized.svg)
    C->>C: terser/clean-css 인스턴스 확보, 캐시 Map 생성
    C->>C: Image.concurrency = 2
    E->>F: 설정 함수 호출
    F->>F: setFrontMatterParsingOptions(matterOptions)
    F->>F: markdown-it 인스턴스 + 플러그인 체인 구성
    F->>P: applyMarkdownHooks(md)  (예: dg-math → mathjax3)
    F->>U: userMarkdownSetup(md)
    F->>F: setLibrary("md", markdownLib)
    F->>F: 필터 등록 (link, taggify, hideDataview, resolveMdLinks, xmlSafe, jsonify…)
    F->>F: 트랜스폼 등록 (obsidian-html, canvas-markdown, htmlMinifier, jsonMinifier)
    F->>F: passthrough 복사, 이벤트(before/after), 플러그인(favicons, toc, rss)
    F->>F: addExtension("canvas")
    F->>P: applyEleventyHooks(config)  (passthrough, dg-search 필터·가상 템플릿)
    F->>U: userEleventySetup(config)
    F-->>E: { dir: {input:"src/site", output:"dist"}, templateFormats, htmlTemplateEngine:"njk", markdownTemplateEngine:false }
```

**중요한 반환값**

- `dir.input = "src/site"` → Eleventy는 `src/site` 아래만 템플릿으로 본다. (그래서 루트의 `tutorials/`, `architectures/` 폴더는 사이트에 포함되지 않는다.)
- `markdownTemplateEngine: false` + `notes.json`의 `"templateEngineOverride": "md"` → 노트 마크다운 안의 `{{ }}`, `{% %}`를 **Nunjucks로 해석하지 않는다**. (노트 본문에 코드 예시가 있어도 안전)
- `templateFormats: ["njk","md","11ty.js","canvas"]` → `.canvas` 커스텀 확장자 지원.

### 4.4 Eleventy 빌드 파이프라인 상세

```mermaid
flowchart TD
    subgraph Before["eleventy.before"]
      b1[normalizeFavicon] --> b2[anchorAttributesCache.clear]
      b2 --> b3[pluginLoader.syncSlotTemplates<br/>src/plugins/*/templates → src/site/_includes/plugins/]
    end
    subgraph Data["전역 데이터 (_data)"]
      d1[meta.js<br/>.env → 사이트 메타, uiStrings, themeStyle, logo]
      d2[dynamics.js<br/>components/user/* 슬롯 컴포넌트 스캔]
      d3[plugins.js<br/>loadPlugins force → getTemplateData]
      d4[eleventyComputed.js<br/>graph, filetree, userComputed, noteProps]
    end
    subgraph Dir["디렉터리 데이터"]
      n1[notes/notes.json<br/>tags: note, templateEngineOverride: md]
      n2[notes/notes.11tydata.js<br/>layout, permalink, settings, basesNotes]
      n3[index.11tydata.js<br/>폴백 홈페이지 여부]
    end
    Before --> Data --> Dir --> R[템플릿별 데이터 병합 = Data Cascade]
    R --> COL[collections.note 생성<br/>노트 92개]
    COL --> CMP[computed 데이터 계산<br/>getGraph → WeakMap 캐시로 1회만 계산]
    CMP --> REN[렌더링: md → HTML → 레이아웃 note.njk/index.njk]
    REN --> TR[트랜스폼 체인]
    TR --> W[dist/ 쓰기]
    W --> After["eleventy.after<br/>pendingImageJobs 대기 / compilePluginStyles"]
```

**생성되는 특수 페이지**

| 템플릿 | 출력 | 내용 |
|---|---|---|
| `notes/**/*.md` | `/notes/<slug>/index.html` 또는 프론트매터 `permalink` | 노트 페이지 (`gardenEntry` 태그면 `/`) |
| `index.njk` | `/` (홈 노트가 없을 때만) | 폴백 노트 목록 |
| `dg-fallback-index-marker.njk` | `/dg-fallback-index.txt` | 폴백 홈 사용 여부 마커 |
| `graph.njk` | `/graph.json` | `{{ graph | jsonify }}` — 전체 링크 그래프 |
| `dg-search` 가상 템플릿 | `/searchIndex.json` | 검색 인덱스 |
| `feed.njk` | `/feed.xml` | Atom 피드 (`SITE_BASE_URL` 있을 때) |
| `sitemap.njk` | `/sitemap.xml` | 사이트맵 |
| `random.md` | `/~random/` | 랜덤 노트로 이동 |
| `404.njk` | `/404.html` | Not found |

### 4.5 노트 1개가 HTML이 되기까지

예: `src/site/notes/TOC.md`

```markdown
---
{"dg-publish":true,"permalink":"/toc/","tags":["gardenEntry"],"dg-note-properties":{}}
---
This is a digital garden of Gundal0 goosegun
```

```mermaid
flowchart TD
    S[TOC.md 파일] --> FM[gray-matter + matterOptions<br/>프론트매터 파싱 · \\| 이스케이프 제거]
    FM --> DC[데이터 캐스케이드 병합<br/>notes.json: tags=note<br/>notes.11tydata.js: gardenEntry → layout=index.njk, permalink=/]
    DC --> SET[settings 계산<br/>프론트매터 값 OR .env 전역값]
    SET --> MD[markdown-it 렌더<br/>anchor·mark·footnote·attrs·checkbox·plantuml<br/>namedHeadings·bases·fence(mermaid/ad-/gist)·image·link]
    MD --> LAY[레이아웃 렌더 index.njk / note.njk<br/>content 에 필터 체인 적용]
    LAY --> FIL["content | hideDataview | taggify | link | resolveMdLinks | safe"]
    FIL --> SLOT[플러그인 슬롯·리전 include<br/>파일트리, 검색버튼, 타임스탬프…]
    SLOT --> SB[sidebar.njk: 로컬 그래프 · TOC(toc 필터) · 백링크]
    SB --> T1[transform: obsidian-html<br/>dataview 링크 · 콜아웃 · picture · table-wrapper]
    T1 --> T2[transform: canvas-markdown]
    T2 --> T3[transform: htmlMinifier<br/>캐시된 terser/clean-css]
    T3 --> OUT[dist/index.html]
```

**필터 체인 의미 (`note.njk`)**

| 순서 | 필터 | 하는 일 |
|---|---|---|
| 1 | `hideDataview` | `(key:: value)` 인라인 필드 → `value` |
| 2 | `taggify` | 본문 `#태그` → `<a class="tag">` |
| 3 | `link` | `[[파일\|제목]]` → `getAnchorLink()` → `<a class="internal-link" href="/notes/slug">` (존재하지 않으면 `is-unresolved` + `/404`) |
| 4 | `resolveMdLinks` | `[x](../a/b.md)` 같은 상대 `.md` 링크 → 실제 permalink |
| 5 | `safe` | 이스케이프하지 않고 출력 |

> 위키링크 `[[A|B]]` 형태는 Obsidian 플러그인이 publish 시 미리 `[[A|B]]`로 정규화해 두며, 빌드는 `|`가 포함된 형태만 처리한다(`/\[\[(.*?\|.*?)\]\]/g`).

### 4.6 브라우저 런타임 흐름

```mermaid
sequenceDiagram
    participant B as 브라우저
    participant H as index.html
    participant CDN as CDN
    participant S as 정적 서버

    B->>S: GET /notes/xxx/
    S-->>B: 압축된 HTML
    B->>CDN: Alpine.js, persist, Pixi, Prism, Mermaid(ESM), Lucide, FlexSearch
    B->>B: import map으로 d3-force/selection/zoom/drag 해석
    B->>B: DOMContentLoaded → lucide.createIcons(), 콜아웃 아이콘·접기 이벤트
    B->>B: Alpine 초기화: 파일트리 폴더 상태($persist → localStorage)
    B->>S: fetch('/graph.json')
    S-->>B: nodes/links
    B->>B: filterLocalGraphData(depth) → d3 forceSimulation → Pixi로 그리기
    Note over B: 검색 단축키(Ctrl/Cmd+K) 누르면
    B->>S: fetch('/searchIndex.json?v=빌드일시')
    S-->>B: [{title,url,content,tags}]
    B->>B: FlexSearch.Document 인덱싱 → 결과 목록·미리보기
    Note over B: 내부 링크 hover 시 (dg-link-preview)
    B->>S: 숨김 iframe으로 링크 URL 로드 → 제목·본문 HTML을 툴팁에 복사 (URL별 캐시)
```

### 4.7 개발 모드(`npm run dev`) 흐름

```
npm run dev
 = npm-run-all get-theme build:sass --parallel watch:*
   ├─ get-theme
   ├─ build:sass                      (최초 1회)
   └─ 병렬:
      ├─ watch:sass     sass --watch src/site/styles:dist/styles
      └─ watch:eleventy cross-env ELEVENTY_ENV=dev eleventy --serve   (http://localhost:8080)
```

- dev에서는 `ELEVENTY_ENV=dev`라 **htmlMinifier/jsonMinifier가 동작하지 않는다**(디버깅 쉬움).
- `_data/plugins.js`가 매 빌드마다 `loadPlugins({force:true})` → 플러그인 **슬롯 템플릿·스타일**은 핫리로드. 단 **훅(필터·가상 템플릿)**은 설정 시점에 등록되므로 서버 재시작 필요.
- `addWatchTarget`: `favicon.svg`, `src/plugins/` 변경 감지.
- `eleventy.before`에서 `anchorAttributesCache`를 비우므로 프론트매터 수정이 즉시 반영된다.
- `graphCache`, `fileTreeCache`는 `WeakMap` 키가 “이번 빌드의 collections 배열”이므로 재빌드마다 자동 무효화된다.

### 4.8 CI/CD 배포 흐름

```mermaid
flowchart LR
    P[git push main] --> J1[job: build<br/>ubuntu-latest]
    J1 --> s1[checkout@v5] --> s2[setup-node@v5 node 22, npm cache]
    s2 --> s3[npm install] --> s4[npm run build]
    s4 --> s5[configure-pages@v6] --> s6[upload-pages-artifact@v5 path ./dist]
    s6 --> J2[job: deploy<br/>needs: build]
    J2 --> s7[deploy-pages@v5] --> URL[(github-pages 환경 URL)]
```

- `permissions: pages: write, id-token: write` — OIDC 토큰으로 Pages 배포.
- `concurrency: group: pages, cancel-in-progress: true` — 연속 push 시 이전 배포 취소.
- `build.yml`은 main push/PR 때 Node 20.x로 빌드만 검사한다(배포 X).

---

## 5. 소스 코드 구조

### 5.1 디렉터리 트리

```
Gundal0.github.io/
├── .eleventy.js              ★ Eleventy 설정: markdown-it, 필터, 트랜스폼, 이미지, 이벤트 (≈900줄)
├── .eleventyignore           netlify/functions 제외
├── .env / .env.example       사이트·기능 기본값(환경 변수)
├── package.json              의존성 & npm scripts
├── netlify.toml / vercel.json 대체 호스팅 설정
├── plugin-info.json          Obsidian 플러그인이 템플릿 업데이트 시 추가/삭제할 파일 목록
├── README.md                 템플릿 문서(CSS 변수 등)
├── skills/garden-plugin-author/SKILL.md   AI 에이전트용 플러그인 작성 가이드
├── img/                      README용 로고
├── .github/
│   ├── workflows/deploy.yml  GitHub Pages 배포
│   ├── workflows/build.yml   빌드 검사
│   └── dependabot.yml
└── src/
    ├── helpers/              ★ 빌드 로직 (순수 Node 모듈 + 테스트)
    │   ├── constants.js          ALL_NOTE_SETTINGS
    │   ├── utils.js              slugify 캐시, headerToId, namedHeadings 플러그인
    │   ├── matterOptions.js      gray-matter용 YAML 엔진(\| 처리)
    │   ├── linkUtils.js          ★ 링크 추출, 그래프(getGraph), md 링크 해석
    │   ├── filetreeUtils.js      ★ 파일 트리 생성·자연 정렬
    │   ├── homePage.js           홈(gardenEntry) 노트 존재 확인
    │   ├── pluginLoader.js       ★ 플러그인 탐색·검증·슬롯 동기화·훅 적용
    │   ├── basesPlugin.js        ```base 블록 → HTML (markdown-it 플러그인)
    │   ├── imageFormat.js        매직 바이트로 이미지 디코딩 가능 여부 판별
    │   ├── userSetup.js          사용자 확장 훅 (markdown-it / eleventy)
    │   ├── userUtils.js          사용자 computed 데이터
    │   ├── bases-engine/         ★ Obsidian Bases 쿼리 인터프리터
    │   │   ├── index.js              공개 API
    │   │   ├── exprParser.js         jsep 래퍼 (문자열 → AST)
    │   │   ├── exprEval.js           AST 평가기 (≈760줄)
    │   │   ├── queryEngine.js        필터·정렬·그룹·요약 (≈460줄)
    │   │   ├── views.js              table/cards/list HTML 렌더 (≈690줄)
    │   │   ├── noteLinks.js          위키링크 파싱, 노트 인덱스
    │   │   ├── noteMetadata.js       캐스케이드 내부키 제외
    │   │   ├── imageIndex.js         이미지 경로 인덱스
    │   │   └── __tests__/*.test.js
    │   ├── __tests__/*.test.js       pluginLoader, meta, yamlEscape, buildRobustness …
    │   ├── __fixtures__/             플러그인 테스트용 가짜 플러그인들
    │   └── *.test.js                 linkUtils, filetreeUtils, homePage, imageFormat …
    ├── plugins/              ★ 1st-party 가든 플러그인
    │   ├── dg-filetree/          region "navigation" → 사이드 파일 트리
    │   ├── dg-link-preview/      slot common.footer → hover 미리보기
    │   ├── dg-math/              hooks: markdown-it-mathjax3
    │   ├── dg-search/            hooks + slots → FlexSearch 검색, searchIndex.json
    │   └── dg-timestamps/        slots + settings → 생성/수정일 표시
    └── site/                 ★ Eleventy 입력 디렉터리 (dir.input)
        ├── _data/                전역 데이터
        │   ├── meta.js               .env → meta 객체
        │   ├── dynamics.js           사용자 컴포넌트 경로
        │   ├── plugins.js            플러그인 템플릿 데이터
        │   └── eleventyComputed.js   graph, filetree, userComputed, noteProps
        ├── _includes/
        │   ├── layouts/              note.njk, index.njk, random.njk
        │   └── components/           pageheader, navbar, sidebar, graphScript,
        │                             pluginSlot, pluginRegion, calloutScript …
        ├── notes/                ★ 콘텐츠 (Obsidian에서 publish)
        │   ├── notes.json            디렉터리 데이터(tags: note)
        │   ├── notes.11tydata.js     layout/permalink/settings 계산
        │   └── programming/, AI technique/, writing/, digital garden/, TOC.md …
        ├── styles/               SCSS (style, digital-garden-base, obsidian-base, custom-style …)
        ├── img/                  아이콘·이미지(passthrough)
        ├── index.njk + index.11tydata.js   폴백 홈
        ├── graph.njk / feed.njk / sitemap.njk / 404.njk / random.md
        ├── get-theme.js          테마 다운로드 스크립트
        ├── normalize-favicon.js  favicon SVG 정규화
        └── favicon.svg
```

### 5.2 루트 파일

| 파일 | 설명 |
|---|---|
| `.eleventy.js` | 프로젝트의 “main”. 다음 6가지를 정의한다: ① markdown-it 파이프라인 ② 위키링크 해석(`getAnchorAttributes`, 캐시) ③ 필터 ④ HTML 트랜스폼 ⑤ 이미지 최적화 ⑥ 이벤트/패스스루/플러그인 등록 |
| `.env` | `SITE_NAME_HEADER`, `BASE_THEME`, `dgShow*` 기능 토글 등. `dotenv`로 로딩 |
| `plugin-info.json` | Obsidian 플러그인의 “템플릿 업데이트” 기능이 참조. 사용자 커스텀 파일(`custom-style.scss`, `userUtils.js` …)은 덮어쓰지 않도록 관리 |

### 5.3 `src/helpers` — 빌드 로직

| 모듈 | 공개 함수 | 호출자 | 핵심 알고리즘/포인트 |
|---|---|---|---|
| `utils.js` | `cachedSlugify`, `headerToId`, `namedHeadingsFilter` | `.eleventy.js` | Map 메모이제이션(최대 5만), 제목 id 충돌 시 `-1, -2` 접미사 |
| `matterOptions.js` | `{engines:{yaml}}` | Eleventy, `.eleventy.js`, `homePage.js` | `\|` → `|` 치환 후 js-yaml 파싱 |
| `linkUtils.js` | `getGraph`, `extractLinks`, `convertMdHrefs`, `resolveVaultPath` | `eleventyComputed.js`, `.eleventy.js` | 3-pass 그래프 구축, WeakMap 캐시, 정규식 기반 링크 추출 |
| `filetreeUtils.js` | `getFileTree` | `eleventyComputed.js` | 경로 → 중첩 객체(`assignNested`), 핀 고정 > 폴더 > 노트 > 자연 정렬 |
| `homePage.js` | `hasHomePageNote` | `index.11tydata.js` 등 | 제너레이터(`function*`)로 재귀 파일 순회 |
| `pluginLoader.js` | `loadPlugins`, `applyMarkdownHooks`, `applyEleventyHooks`, `syncSlotTemplates`, `getTemplateData`, `getNoteSettingKeys` | `.eleventy.js`, `_data/plugins.js`, `notes.11tydata.js` | 매니페스트 검증, 경로 탈출 방지, 설정 우선순위(레지스트리→env→default) |
| `basesPlugin.js` | `basesPlugin`, `clearRenderCache` | `.eleventy.js` | fence 규칙 오버라이드, 렌더 캐시(YAML+노트 지문) |
| `imageFormat.js` | `isDecodableImage` | `.eleventy.js` | 매직 바이트 검사 + sharp 디코드 프로브 |
| `bases-engine/*` | `executeBaseQuery`, `renderViews`, `parseExpression`, `evalExpr` | `basesPlugin.js`, `linkUtils.js` | **YAML → AST → 평가 → 뷰 렌더**의 미니 인터프리터 |

### 5.4 `src/site` — Eleventy 입력 디렉터리

| 경로 | 종류 | 역할 |
|---|---|---|
| `_data/meta.js` | 전역 데이터(async 함수) | `.env`를 읽어 `meta.siteName`, `meta.baseTheme`, `meta.themeStyle`, `meta.uiStrings`… 생성. `LOGO_HEIGHT`는 정규식으로 검증해 CSS 인젝션 차단 |
| `_data/dynamics.js` | 전역 데이터 | `_includes/components/user/{index,notes,common}/{head,header,beforeContent,afterContent,footer}` 아래 `.njk` 목록 → 레이아웃에서 `{% for imp in dynamics.notes.footer %}{% include imp %}` |
| `_data/plugins.js` | 전역 데이터 | 플러그인 `slots`, `regions`, `styles`, `scripts`, `settings` |
| `_data/eleventyComputed.js` | 전역 computed | 모든 템플릿에 `graph`, `filetree` 주입 (캐시로 1회 계산) |
| `_includes/layouts/note.njk` | 레이아웃 | 노트 페이지 뼈대 (head·navbar region·main·sidebar·footer slots) |
| `_includes/layouts/index.njk` | 레이아웃 | 홈 노트 / 폴백 홈 |
| `_includes/components/pageheader.njk` | 컴포넌트 | `<head>` 공통: CDN 스크립트, import map, CSS, favicon |
| `_includes/components/sidebar.njk` | 컴포넌트 | 로컬 그래프, TOC, 백링크 |
| `_includes/components/graphScript.njk` | 컴포넌트(≈550줄 JS) | d3-force + PixiJS 그래프 |
| `_includes/components/pluginSlot.njk` / `pluginRegion.njk` | 컴포넌트 | 플러그인 템플릿 include 메커니즘 |
| `notes/notes.11tydata.js` | 디렉터리 데이터 | `layout`, `permalink`, `settings`, `basesNotes` computed |
| `styles/*.scss` | 스타일 | `obsidian-base.scss`(19k줄, Obsidian 기본 테마), `digital-garden-base.scss`, `style.scss`(기본 테마), `custom-style.scss`(사용자) |

### 5.5 `src/plugins` — 가든 플러그인

| 플러그인 | 사용하는 확장 포인트 | 설명 |
|---|---|---|
| `dg-filetree` | `regions.navigation`, `noteSettings: dgShowFileTree` | 내비게이션 영역을 파일 트리로 **교체** (Alpine `$persist`로 폴더 열림 상태 유지) |
| `dg-link-preview` | `slots["common.footer"]` | 내부 링크 hover 툴팁 |
| `dg-math` | `hooks: index.js → setupMarkdown` | markdown-it-mathjax3 등록 + 렌더 실패 시 원문 출력 |
| `dg-search` | `hooks → setupEleventy` + 3개 슬롯 | 필터 3종(`stripForSearch` 등) + **가상 템플릿**(`addTemplate`)으로 `/searchIndex.json` 생성 |
| `dg-timestamps` | 슬롯 6개 + `settings` 6개 | Luxon 포맷으로 생성/수정일 표시 |

### 5.6 생성되는 출력물(`dist/`)

```
dist/
├── index.html                    홈 (TOC.md: gardenEntry)
├── notes/<slug>/index.html       각 노트
├── toc/ …                        permalink 지정 노트
├── graph.json                    그래프 데이터
├── searchIndex.json              검색 인덱스
├── feed.xml, sitemap.xml, 404.html
├── styles/*.css                  Sass 결과
├── plugins/<id>/…                플러그인 CSS/JS/asset
├── img/ , img/optimized/*.webp|jpeg
└── favicon-*.png, apple-touch-icon.png, manifest …
```

---

## 6. 핵심 서브시스템 심층 분석

### 6.1 데이터 캐스케이드와 노트 설정

Eleventy는 여러 출처의 데이터를 **우선순위대로 병합**한다(아래로 갈수록 우선).

```
전역 데이터 (_data/meta.js, dynamics.js, plugins.js)
  < 디렉터리 데이터 (notes/notes.json, notes/notes.11tydata.js)
    < 템플릿 프론트매터 (노트의 --- ... ---)
      < eleventyComputed (마지막에 계산, 다른 데이터를 참조 가능)
```

**설정 결정 로직** (`notes.11tydata.js`):

```js
let settingValue = noteSetting || (globalSetting === "true" && noteSetting !== false);
```

| 프론트매터 | `.env` | 결과 |
|---|---|---|
| `true` | 무관 | `true` |
| `false` | `"true"` | `false` (노트가 명시적으로 끔) |
| 없음 | `"true"` | `true` |
| 없음 | `"false"`/없음 | `false` |

설정 키 = `constants.ALL_NOTE_SETTINGS`(8개) + 플러그인 매니페스트의 `noteSettings`(예: `dgEnableSearch`, `dgShowFileTree`, `dgLinkPreview`).

### 6.2 Markdown 렌더링 파이프라인

`.use()` 순서가 곧 규칙 적용 순서다.

```
markdownIt({breaks:true, html:true, linkify:true})
 ├─ markdown-it-anchor   (slugify: headerToId)
 ├─ markdown-it-mark
 ├─ markdown-it-footnote
 ├─ hashtag_open 렌더러
 ├─ markdown-it-attrs
 ├─ markdown-it-task-checkbox
 ├─ markdown-it-plantuml
 ├─ namedHeadingsFilter  (core ruler 'named_headings' — 고유 id)
 ├─ basesPlugin          (fence 'base' 처리)
 ├─ 인라인 플러그인       (fence: mermaid / transclusion / gist / ad-*,
 │                         image: "img.png|300" 너비,
 │                         link_open: 외부 링크 target=_blank·class)
 ├─ pluginLoader.applyMarkdownHooks (dg-math)
 └─ userMarkdownSetup
```

**렌더러 규칙 체이닝 패턴** — 기존 규칙을 저장해 두고 처리 못 한 경우 위임한다(데코레이터 패턴).

```js
const orig = md.renderer.rules.fence || defaultRender;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  if (tokens[idx].info === "mermaid") return `<pre class="mermaid">…</pre>`;
  return orig(tokens, idx, options, env, self);   // 위임
};
```

### 6.3 위키링크 해석과 그래프 생성

**`getAnchorAttributes(filePath, linkTitle)`** (`.eleventy.js`)

1. `파일#헤더` 분리 → 헤더는 `headerToId`로 앵커화
2. `./src/site/notes/<파일>.md`를 **디스크에서 직접 읽고** 프론트매터 파싱
3. `permalink` 있으면 사용, `gardenEntry`면 `/`, 아니면 `/notes/<slugify(파일)>`
4. 파일이 없으면 `is-unresolved` + `/404` (dead link)
5. 결과를 `Map`에 캐시 (키: `경로\0제목`)

**`computeGraph(data)`** (`linkUtils.js`) — 3-pass 알고리즘

```mermaid
flowchart TD
    P1["Pass 1: 노트별 노드 생성<br/>template.read()로 원문 → extractLinks()<br/>(위키링크, href=/…, canvas iframe, .md 링크)<br/>stemURLs[경로] = url"] --> P2
    P2["Pass 2: outBound를 URL로 정규화<br/>대상 노드의 backLinks/neighbors 추가<br/>links.push({source,target})"] --> P3
    P3["Pass 3: basesNotes에 _links/_backlinks 주입<br/>```base 쿼리 실행 결과도 링크로 추가"] --> OUT["{ homeAlias, nodes, links }<br/>→ graph.json, 백링크, Bases"]
```

- 시간 복잡도: 노트 N개, 링크 L개일 때 O(N + L) (+ Bases 쿼리 비용).
- `getGraph`는 `eleventyComputed`라서 **페이지마다 호출**되지만, `WeakMap<collections.note, Promise>` 캐시 덕에 빌드당 1회만 계산된다. (원래 O(N²) 문제를 해결한 부분 — 주석 참고)

### 6.4 파일 트리 생성

```
collections.note
  → getPermalinkMeta(note): {permalink,name,noteIcon,hide,pinned} + folders(경로 분해 or dg-path)
  → assignNested(tree, ["programming","rust","00 ….md"], meta)   // 중첩 객체 생성
  → sortTree(tree, navigationOrder, "/")                           // 재귀 정렬
```

정렬 규칙: `navigationOrder`(명시 순서) > `pinned` > 폴더 먼저 > `naturalCompare`(“2장” < “10장”).

### 6.5 플러그인 시스템(슬롯/리전/훅)

```mermaid
flowchart LR
    M[garden-plugin.json] --> V{normalizePlugin 검증}
    V -- 필수필드/ID/경로 안전 --> PL[plugin 객체]
    V -- 실패 --> W[console.warn 후 skip<br/>빌드는 계속]
    R[plugins.json 레지스트리<br/>enabled/order/settings] --> PL
    PL --> H1[hooks.setupMarkdown(md, ctx)]
    PL --> H2[hooks.setupEleventy(config, ctx)]
    PL --> SL[slots → _includes/plugins/ 로 복사<br/>pluginSlot.njk 가 include]
    PL --> RG[regions → 1개만 채택<br/>pluginRegion.njk, 없으면 fallback]
    PL --> ST[styles(.scss 컴파일/.css 복사), scripts, assets → dist/plugins/id/]
```

| 개념 | 성질 | 예 |
|---|---|---|
| **Slot** | 추가형(여러 플러그인이 같은 슬롯에 렌더) | `common.footer`, `navbar.actions`, `notes.header` 등 22개 |
| **Region** | 배타형(최대 1개 공급자, 없으면 기본 컴포넌트) | `navigation` |
| **Hook** | 빌드 설정 시점 코드 실행 | `setupMarkdown`, `setupEleventy` |
| **Settings** | 레지스트리 → env → default 순 해석 | dg-timestamps의 `position` |

보안: `isSafeRelativePath`로 `..`, 절대경로, `\`, NUL 차단. ID는 `^[a-z0-9][a-z0-9-]*$`이고 디렉터리명과 같아야 한다.

### 6.6 Bases 엔진(쿼리 언어 인터프리터)

Obsidian **Bases**(노트를 DB처럼 질의) 문법을 빌드 타임에 실행한다.

````markdown
```base
filters:
  and:
    - file.inFolder("programming/rust")
    - 'file.name.contains("장")'
formulas:
  len: "file.name.length"
views:
  - type: table
    name: Rust 챕터
    order: [file.name, formula.len]
    sort:
      - property: file.name
        direction: ASC
```
````

```mermaid
flowchart LR
    Y[YAML 문자열] -->|yaml.parse| Q[쿼리 객체<br/>filters/formulas/views]
    Q --> F[필터 표현식 문자열]
    F -->|jsep| AST[AST<br/>CallExpression/MemberExpression/Binary…]
    AST -->|evalExpr 재귀 평가| VAL[노트별 true/false·값]
    VAL --> QE[queryEngine<br/>filter → sort → group → limit → summaries]
    QE --> VW[views.js<br/>table / cards / list HTML]
```

이 부분은 **컴파일러 이론(파싱·AST·트리 워킹 인터프리터)**을 공부하기 좋은 교재다 → `tutorials/10`.

### 6.7 HTML 후처리 트랜스폼

| 트랜스폼 | 조건 | 처리 |
|---|---|---|
| `obsidian-html` | 마크다운 페이지 | **한 번만 파싱**(node-html-parser) 후 ① dataviewjs 링크 보정 ② `> [!type]` 블록인용 → `.callout` div(중첩 재귀, `+/-` 접기) ③ `<img>` → `<picture>`(webp/jpeg srcset) ④ 표 → `.table-wrapper` |
| `canvas-markdown` | `data-markdown=` 포함 | base64 마크다운을 렌더해 캔버스 노드에 삽입 |
| `htmlMinifier` | prod & `.html` | `collapseWhitespace`, 인라인 JS/CSS는 **입력 문자열별 캐시** |
| `jsonMinifier` | prod & `.json` | `JSON.stringify(JSON.parse())` |

### 6.8 이미지 최적화

```
<img src="/img/user/a.png"> (본문)
  → isDecodableImage(): 매직 바이트(JPEG/PNG/GIF/WebP/TIFF/AVIF) + sharp 디코드 확인
  → transformImage(): Image(src, {widths:[500,700], formats:[webp,jpeg]}) 비동기 시작(fire-and-forget)
                     Image.statsSync()로 URL 메타데이터만 즉시 계산
  → <picture><source media="(max-width:480px)" …><img …></picture>
  → eleventy.after 에서 Promise.all(pendingImageJobs) 대기
```

`USE_FULL_RESOLUTION_IMAGES=true`면 생략. `Image.concurrency = 2`로 메모리 제한 환경 대응.

### 6.9 성능 최적화 기법 모음

| 기법 | 위치 | 효과 |
|---|---|---|
| 메모이제이션(Map) | `cachedSlugify`, `anchorAttributesCache`, minify 캐시 | 반복 계산 제거 |
| WeakMap 빌드 단위 캐시 | `getGraph`, `getFileTree` | O(N²) → O(N), 자동 GC |
| Promise 캐싱 | `graphCache.set(notes, computeGraph(data))` | 동시 호출도 1회 계산 |
| 단일 파싱 트랜스폼 | `obsidian-html` | 4번 파싱 → 1번 |
| Fire-and-forget + after 대기 | 이미지 | 렌더링과 이미지 변환 병렬화 |
| 캐시 상한 후 clear | `MINIFY_CACHE_MAX`, `SLUGIFY_CACHE_MAX` | 메모리 폭주 방지 |
| `preserveLineBreaks` 비활성 | htmlMinifier | 2차 시간 정규식 회피 |
| `UV_THREADPOOL_SIZE=16` | npm script | libuv I/O·sharp 병렬성 ↑ |

### 6.10 장애 내성(Fault Tolerance) 설계

“노트 하나·플러그인 하나가 깨져도 **사이트 전체 빌드는 성공**해야 한다”는 원칙이 곳곳에 있다.

- 플러그인: 모든 실패를 `console.warn` + skip (`pluginLoader.js` 상단 Contract 주석)
- 수식: mathjax 예외 시 원문 escape 출력 (`dg-math`)
- 이미지: 디코딩 불가 파일은 원본 `<img>` 유지, `.catch()`로 unhandled rejection 방지
- 미니파이: 실패 시 원본 반환
- 홈 판별: 프론트매터 파싱 실패 시 “홈 있음”으로 가정(두 템플릿이 `/index.html`을 동시에 쓰는 충돌 방지)
- Bases: 오류 시 `.obsidian-base-error` div 출력

---

## 7. 설정(환경 변수·프론트매터) 레퍼런스

### 7.1 `.env` 주요 항목

| 키 | 기본 | 의미 |
|---|---|---|
| `SITE_NAME_HEADER` | Digital Garden | 사이트 이름 |
| `SITE_BASE_URL` | (빈 값) | 피드·사이트맵 절대 URL. 비어 있으면 feed.xml 미생성 |
| `SITE_MAIN_LANGUAGE` | en | `<html lang>` |
| `BASE_THEME` | dark | `theme-dark` / `theme-light` |
| `THEME` | (빈 값) | Obsidian 커뮤니티 테마 CSS URL |
| `dgHomeLink` … `dgShowTags` | true | 기능 기본값(노트별 오버라이드 가능) |
| `SHOW_CREATED_TIMESTAMP`, `SHOW_UPDATED_TIMESTAMP`, `TIMESTAMP_FORMAT` | false / Luxon 포맷 | dg-timestamps |
| `USE_FULL_RESOLUTION_IMAGES` | false | 이미지 최적화 끄기 |
| `NOTE_ICON_*` | | 노트 아이콘 표시 위치 |
| `STYLE_SETTINGS_CSS`, `STYLE_SETTINGS_BODY_CLASSES` | | Obsidian Style Settings 결과 반영 |
| `UI_*` | | UI 문자열 다국어화(검색창 문구 등) |
| `LOGO_HEIGHT` | | 로고 높이(검증된 CSS 길이만 허용) |

### 7.2 노트 프론트매터

| 키 | 의미 |
|---|---|
| `dg-publish: true` | publish 대상 |
| `permalink` | URL 직접 지정 |
| `tags: [gardenEntry]` | 홈페이지(`/`)로 사용 (Obsidian의 `dg-home`) |
| `title` | 표시 제목 |
| `hide` / `hideInGraph` / `hideInFiletree` | 숨김 범위 |
| `pinned` | 파일 트리 상단 고정 |
| `noteIcon` | 아이콘 |
| `dg-path` | 파일 트리상의 가상 경로 |
| `dg-note-properties` | 사용자 속성(Bases에서 조회) |
| `created`, `updated` | 타임스탬프 |
| `metatags` | `<meta>` 태그 (`og:*`는 property로) |
| `contentClasses` | `<main>`에 추가 클래스 (예: `canvas-page`) |

---

## 8. 확장 포인트 — 어디를 고치면 되나

| 하고 싶은 일 | 수정 위치 | 비고 |
|---|---|---|
| 색·폰트 변경 | `src/site/styles/custom-style.scss` | 템플릿 업데이트에도 보존 |
| markdown-it 플러그인 추가 | `src/helpers/userSetup.js` → `userMarkdownSetup(md)` | `.eleventy.js` 직접 수정보다 안전 |
| Eleventy 필터/숏코드 추가 | `userEleventySetup(eleventyConfig)` | |
| 페이지에 HTML 조각 삽입 | `src/site/_includes/components/user/notes/footer/xxx.njk` | `dynamics.js`가 자동 인식 |
| 재사용 가능한 기능 묶음 | `src/plugins/<my-id>/garden-plugin.json` | `dg-` 접두사 금지, `skills/garden-plugin-author/SKILL.md` 참고 |
| 플러그인 끄기 | `src/plugins/plugins.json` → `{"plugins":{"dg-search":{"enabled":false}}}` | |
| 노트별 computed 데이터 | `src/helpers/userUtils.js` → `userComputed(data)` | 템플릿에서 `userComputed.xxx` |

---

## 9. 이 프로젝트를 공부하기 위한 학습 가이드

### 9.1 선수 지식 체크리스트

| 단계 | 주제 | 확인 질문 | 튜토리얼 |
|---|---|---|---|
| 기초 | JavaScript 문법 | 클로저, 화살표 함수, 구조 분해, `Map/Set/WeakMap`, 정규식을 설명할 수 있는가? | 01 |
| 기초 | 비동기 | `Promise.all`, `async/await`, fire-and-forget의 위험을 아는가? | 01 |
| 기초 | Node.js | `require`/`module.exports`, `fs`, `path.posix`, `process.env`를 쓸 수 있는가? | 02 |
| 기초 | npm | `pre*` 스크립트, `--parallel`, semver `^`를 아는가? | 03 |
| 기초 | HTML/CSS/SCSS | CSS 변수 오버라이드, `<picture>`, Sass 컴파일을 아는가? | 04 |
| 기초 | Markdown/YAML/JSON | 프론트매터 구조와 YAML 이스케이프 규칙을 아는가? | 05 |
| 중급 | Eleventy | 데이터 캐스케이드, 컬렉션, computed, 필터, 트랜스폼 순서를 아는가? | 06 |
| 중급 | Nunjucks | `include`의 스코프 공유, `macro`, 필터 체인을 아는가? | 07 |
| 중급 | markdown-it | 토큰 스트림, 렌더러 규칙, core ruler에 플러그인을 쓸 수 있는가? | 08 |
| 중급 | HTML 후처리 | DOM 파싱·변환, 미니파이, 이미지 파이프라인 | 09 |
| 고급 | 파서/인터프리터 | AST를 재귀 평가하는 인터프리터를 짤 수 있는가? | 10 |
| 고급 | 테스트 | 픽스처 기반 단위 테스트를 작성할 수 있는가? | 11 |
| 프론트 | Alpine / D3·Pixi / FlexSearch 등 | 클라이언트 동작을 수정할 수 있는가? | 12~14 |
| 운영 | GitHub Actions·Pages | 워크플로를 고칠 수 있는가? | 15 |
| 종합 | 플러그인 개발 | 직접 가든 플러그인을 만들 수 있는가? | 16 |

### 9.2 추천 소스 읽기 순서

1. `package.json` → 스크립트로 진입점 파악
2. `.eleventy.js` 마지막 `return { dir … }` → 입력/출력 구조
3. `src/site/notes/notes.json`, `notes.11tydata.js` → 노트가 어떤 데이터를 갖게 되는가
4. `src/site/_includes/layouts/note.njk` → 페이지 뼈대, 필터 체인
5. `.eleventy.js` 상단 `getAnchorAttributes` + `link` 필터 → 위키링크
6. `src/helpers/linkUtils.js` + `src/site/graph.njk` + `graphScript.njk` → 그래프 E2E
7. `src/helpers/filetreeUtils.js` + `dg-filetree/templates/filetree.njk` → 파일 트리 E2E
8. `src/helpers/pluginLoader.js` + `pluginSlot.njk` + `dg-link-preview`(가장 작은 플러그인) → 플러그인
9. `dg-search` (훅 + 가상 템플릿 + 클라이언트 FlexSearch) → 가장 풍부한 플러그인
10. `bases-engine/exprParser.js → exprEval.js → queryEngine.js → views.js` → 인터프리터
11. `*.test.js` → 각 모듈의 의도·경계 조건 확인

### 9.3 실습 과제(난이도별)

| 난이도 | 과제 | 힌트 |
|---|---|---|
| ★ | `custom-style.scss`에서 h1 색 바꾸고 `npm run dev`로 확인 | CSS 변수 |
| ★ | 노트 하나에 `dgShowLocalGraph: false` 넣고 사이드바 변화 확인 | 6.1 설정 표 |
| ★★ | `userSetup.js`에 `markdown-it-sub` 추가해 `H~2~O` 지원 | `md.use()` |
| ★★ | `components/user/notes/footer/copyright.njk` 추가 | `dynamics.js` |
| ★★ | ```` ```youtube ```` fence를 iframe으로 바꾸는 규칙 추가 | 6.2 체이닝 패턴 |
| ★★★ | “읽는 시간” 가든 플러그인 작성(`notes.header` 슬롯) | `tutorials/16` |
| ★★★ | `getGraph`에 고립 노드(링크 0개) 목록을 계산해 페이지로 출력 | computed + njk |
| ★★★★ | Bases 표현식에 `file.wordCount` 속성 추가 + 테스트 | `exprEval.resolveFileProperty` |
| ★★★★ | 빌드 시간 프로파일링(`DEBUG=Eleventy:Benchmark* npx eleventy`) 후 병목 개선 | 6.9 |

### 9.4 디버깅 팁

```bash
npm install
npm run dev                         # http://localhost:8080, 미니파이 없음
npx eleventy --dryrun               # 파일을 쓰지 않고 빌드만
DEBUG=Eleventy* npx eleventy        # Eleventy 내부 로그
npm test                            # Vitest
npx vitest src/helpers/linkUtils.test.js --watch
```

- 템플릿에서 데이터 확인: `<pre>{{ settings | dump | safe }}</pre>`
- 그래프 확인: 브라우저에서 `/graph.json` 열기
- 플러그인 경고는 `[plugins]` 접두사로 콘솔에 나온다.

### 9.5 자주 겪는 문제

| 증상 | 원인 | 해결 |
|---|---|---|
| `/`가 404 | 홈 노트(`gardenEntry`) 없음 | Obsidian에서 *Set as Garden Home Page* → 폴백 목록이 대신 표시됨 |
| 링크가 회색(`is-unresolved`) | 대상 노트 미publish 또는 경로 불일치 | 대상 노트 publish |
| 빌드 출력 충돌(“two templates write /index.html”) | 홈 노트 2개 이상 | `gardenEntry` 하나만 |
| 노트 안 `{{ }}`가 사라짐 | 템플릿 엔진 해석 | 이 프로젝트는 `templateEngineOverride: md`로 이미 방지 |
| 수식 안 보임 | dg-math 비활성 | `plugins.json` 확인 |
| 테마 적용 안 됨 | `THEME` URL 404 | `theme.css`/`obsidian.css` 경로 확인 |

---

## 10. 용어집

| 용어 | 뜻 |
|---|---|
| Digital Garden | 완성된 글이 아니라 계속 자라는 연결된 노트 모음을 공개하는 웹사이트 |
| SSG | Static Site Generator. 빌드 시 HTML을 미리 생성 |
| Eleventy(11ty) | Node.js 기반 SSG |
| Data Cascade | Eleventy가 여러 데이터 출처를 우선순위대로 병합하는 규칙 |
| Collection | 태그 등으로 묶인 템플릿 집합 (`collections.note`) |
| Permalink | 출력 URL |
| Front matter | 파일 상단 `---` 사이 메타데이터(YAML/JSON) |
| Wikilink | `[[노트명|별칭]]` Obsidian 링크 문법 |
| Backlink | 나를 링크하는 다른 노트 |
| Callout | `> [!note] 제목` Obsidian 강조 상자 |
| Transform | Eleventy가 출력 직전 HTML 문자열에 적용하는 함수 |
| Filter | 템플릿에서 `값 | 필터` 형태로 쓰는 변환 함수 |
| Token / Renderer rule | markdown-it의 파싱 결과 단위 / 토큰을 HTML로 바꾸는 함수 |
| AST | 추상 구문 트리 |
| Slot / Region | 플러그인이 HTML을 끼워 넣는 위치(추가형/배타형) |
| Passthrough copy | 가공 없이 그대로 출력 디렉터리로 복사 |
| Import map | 브라우저에서 bare specifier(`'d3-force'`)를 URL로 매핑하는 기능 |

---

## 11. 참고 자료

- Eleventy 공식 문서: https://www.11ty.dev/docs/
- Digital Garden 문서: https://docs.forestry.md/
- Obsidian Digital Garden 플러그인: https://github.com/oleeskild/Obsidian-Digital-Garden
- markdown-it: https://github.com/markdown-it/markdown-it (`docs/architecture.md` 필독)
- Nunjucks: https://mozilla.github.io/nunjucks/templating.html
- jsep: https://ericsmekens.github.io/jsep/
- Vitest: https://vitest.dev/
- Alpine.js: https://alpinejs.dev/
- d3-force: https://d3js.org/d3-force / PixiJS: https://pixijs.com/
- FlexSearch: https://github.com/nextapps-de/flexsearch
- GitHub Pages + Actions: https://docs.github.com/en/pages

> 이어서 학습할 강좌는 [`../tutorials/00_목차_및_학습로드맵.md`](../tutorials/00_목차_및_학습로드맵.md)에서 시작하세요.
