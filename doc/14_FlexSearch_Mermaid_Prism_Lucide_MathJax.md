# 14장. 클라이언트 라이브러리 5종 — FlexSearch · Mermaid · Prism · Lucide · MathJax

> **난이도**: ★★ → ★★★★
> **선수 지식**: 1장(DOM, fetch), 4장(script 로딩), 8장(markdown-it)
> **버전 기준**: FlexSearch 0.7.21, Mermaid 11, Prism 1.25, Lucide(latest), markdown-it-mathjax3 4.3 (mathjax-full 3.2)
> **이 장을 마치면**: 정적 사이트에서 서버 없이 전문 검색을 구현하고(한국어 검색 개선 포함), 다이어그램·코드 하이라이트·아이콘·수식을 **빌드 타임 vs 런타임** 관점에서 설계할 수 있다.

---

## 목차

1. [빌드 타임 vs 런타임 렌더링](#1-빌드-타임-vs-런타임)
2. [FlexSearch — 서버 없는 전문 검색](#2-flexsearch)
3. [이 프로젝트의 검색 구현 해부](#3-검색-구현-해부)
4. [한국어 검색 문제와 개선](#4-한국어-검색)
5. [Mermaid — 텍스트로 그리는 다이어그램](#5-mermaid)
6. [Prism — 코드 하이라이트](#6-prism)
7. [Lucide — 아이콘](#7-lucide)
8. [MathJax — 수식 (빌드 타임 SVG)](#8-mathjax)
9. [PlantUML과 Gist 임베드](#9-plantuml과-gist)
10. [CDN 사용의 보안과 안정성](#10-cdn-보안)
11. [연습 문제](#11-연습-문제)
12. [체크리스트](#12-체크리스트)

---

## 1. 빌드 타임 vs 런타임

| 기능 | 이 프로젝트 | 시점 | 이유 |
|---|---|---|---|
| 수식 | markdown-it-mathjax3 | **빌드** | 결과가 정적 SVG, 클라이언트 JS 불필요 |
| 다이어그램(Mermaid) | `<pre class="mermaid">` + CDN | **런타임** | 빌드에 헤드리스 브라우저 필요 → 무거움 |
| 다이어그램(PlantUML) | 이미지 URL | 외부 서버 | Java 기반 렌더러를 서버가 대신 |
| 코드 하이라이트 | Prism CDN | **런타임** | 간단, 빌드 시간 0 |
| 아이콘 | Lucide CDN | **런타임** | `<i data-lucide>`를 SVG로 교체 |
| 검색 인덱스 | `searchIndex.json` | **빌드** | 데이터 준비 |
| 검색 실행 | FlexSearch | **런타임** | 사용자 입력 |

**판단 기준**

```
결과가 입력(노트)만으로 결정되는가? ─ 예 ─▶ 빌드 타임이 이상적 (빠른 첫 화면, JS 불필요)
       │                                  단, 빌드 의존성이 무거우면(브라우저 필요) 런타임 고려
       └ 아니오(사용자 입력·화면 크기·테마) ─▶ 런타임
```

> 💡 실무에서는 Prism 대신 **Shiki**(빌드 타임 하이라이트), Mermaid도 `@mermaid-js/mermaid-cli`로 빌드 타임 SVG를 만들기도 합니다. 트레이드오프를 알고 선택하세요(연습 문제 3).

---

## 2. FlexSearch

### 2.1 개념: 역색인(Inverted Index)

```
문서 0: "rust 소유권 규칙"
문서 1: "rust 빌림"
            ↓ 토큰화
역색인:  rust → [0, 1]   소유권 → [0]   규칙 → [0]   빌림 → [1]
검색 "rust 빌림" → [0,1] ∩ [1] = [1]
```

### 2.2 Index (단일 필드)

```html
<script src="https://cdn.jsdelivr.net/npm/flexsearch@0.7.21/dist/flexsearch.bundle.js"></script>
<script>
const index = new FlexSearch.Index({ tokenize: "forward" });
index.add(0, "Rust ownership rules");
index.add(1, "Rust borrowing");
console.log(index.search("own"));       // [0]  (forward: 접두사 매칭)
console.log(index.search("rust", 10));  // [0, 1]
</script>
```

| tokenize | 색인 단위 | “ownership” 검색 가능한 입력 | 메모리 |
|---|---|---|---|
| `strict` | 단어 전체 | ownership | 최소 |
| `forward` | 접두사 | o, ow, own, … | 중 |
| `reverse` | 접두사 + 접미사 | own, ship, … | 큼 |
| `full` | 모든 부분 문자열 | wner … | 최대 |

### 2.3 Document (여러 필드)

```js
const docIndex = new FlexSearch.Document({
  document: { id: "id", index: ["title", "content", "tags"] },
  tokenize: "forward",
});
docIndex.add({ id: 0, title: "소유권", content: "Rust ownership rules", tags: ["rust"] });

const results = docIndex.search("rust", [{ field: "title", limit: 5 }, { field: "content", limit: 10 }]);
// [{ field: "content", result: [0] }, ...] ← 필드별 결과 배열
```

> 🔍 프로젝트는 `new FlexSearch.Document({ cache, charset: "latin:extra", optimize, index: [{field, tokenize, encode}, …] })`처럼 **필드별 설정**을 씁니다: content는 `reverse`(중간 일치 강화), title·tags는 `forward`.

---

## 3. 검색 구현 해부

```mermaid
sequenceDiagram
  participant B as 빌드 (dg-search 훅)
  participant U as 사용자
  participant P as 페이지 스크립트
  participant S as 서버(정적)
  B->>S: /searchIndex.json 생성 (가상 템플릿)
  U->>P: 페이지 로드 (DOMContentLoaded)
  P->>S: fetch('/searchIndex.json?v=빌드시각')
  S-->>P: [{title, url, content, tags}]
  P->>P: createIndex(docs) → FlexSearch.Document
  U->>P: Ctrl/Cmd + K
  P->>P: toggleSearch() → 입력창 표시
  U->>P: 타이핑
  P->>P: index.search(title 5, content 10) 또는 #태그 → tags 필드
  P->>P: 결과 병합·중복 제거 → 하이라이트 → 목록 렌더
  U->>P: ↑↓ 이동 / Enter
  P->>S: fetch(결과 url) → 미리보기 패널(캐시 Map)
```

핵심 포인트:

| 기능 | 구현 |
|---|---|
| 인덱스 버전 관리 | `?v={{meta.buildDate|isoDate}}` → 빌드마다 새 URL, 브라우저 캐시 무효화 |
| 단축키 | `(e.ctrlKey || e.metaKey) && e.key === 'k'` — Mac/Win 모두 |
| 태그 검색 | 입력이 `#`으로 시작하면 `tags` 필드만 |
| 정규화 | NFD 분해 → 결합 발음 부호 제거(`á→a`) → NFC 재조합 |
| 하이라이트 | 검색어를 정규식으로 `<span class="search-highlight">` 감싸기 + 미리보기는 텍스트 노드만 순회 |
| 미리보기 | 결과 페이지 HTML을 fetch → `DOMParser`로 본문 추출, `previewCache`(Map)로 재요청 방지 |
| 키보드 내비 | `currentPreviewIndex`로 선택 상태 관리 |

**검색 인덱스 생성(빌드)** — 5장 11절 참고:

```njk
"content": {{ post.templateContent | link | stripForSearch | jsonify | safe }},
```

`stripForSearch`: 태그 제거 + 공백 압축. 노트 본문 전체를 넣으므로 노트가 많으면 `searchIndex.json`이 수 MB가 될 수 있습니다(연습 문제 4).

**하이라이트 시 정규식 이스케이프**

```js
function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function highlightTerms(text, terms) {
  let out = text;
  for (const t of terms.filter(Boolean)) {
    out = out.replace(new RegExp(`(${escapeRegExp(t)})`, "gi"), '<span class="search-highlight">$1</span>');
  }
  return out;
}
```

> ⚠️ 사용자가 `c++`나 `(`를 검색하면 이스케이프 없이는 `new RegExp`가 예외를 던집니다. 또 결과 텍스트를 innerHTML로 넣을 때는 **텍스트를 먼저 HTML 이스케이프**한 뒤 하이라이트해야 XSS를 막을 수 있습니다.

---

## 4. 한국어 검색

프로젝트의 인코더:

```js
const encoder = (str) => normalizeForSearch(str).split(/([^a-z]|[^\x00-\x7F])/);
```

정규식이 **캡처 그룹**이라 구분자도 결과에 포함되고, **ASCII가 아닌 문자 하나하나가 구분자**입니다. 따라서:

```js
"소유권 규칙".split(/([^a-z]|[^\x00-\x7F])/).filter(Boolean)
// → ['소', '유', '권', ' ', '규', '칙']   ← 한글은 음절 단위 토큰
```

결과: “소유권” 검색 시 “소”, “유”, “권” 각각을 포함한 문서가 모두 걸려 **정밀도가 떨어집니다**(“유권자”, “소유”도 매칭). 영어 위주 템플릿의 한계입니다.

**개선안 A — 한글 단어 보존 + n-gram**

```js
const HANGUL = /[가-힣]+/g;

function koreanAwareEncoder(str) {
  const s = str.toLowerCase().normalize("NFC");
  const tokens = s.match(/[a-z0-9]+|[가-힣]+/g) || [];
  const out = [];
  for (const t of tokens) {
    out.push(t);
    if (/^[가-힣]+$/.test(t) && t.length > 2) {
      for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));   // 2-gram: 조사 붙은 단어 대응 ("소유권은" → "소유","유권","권은")
    }
  }
  return out;
}
console.log(koreanAwareEncoder("Rust의 소유권은 중요하다"));
// [ 'rust', '의', '소유권은', '소유', '유권', '권은', '중요하다', '중요', '요하', '하다' ]
```

**개선안 B — 브라우저 내장 형태소 분절 `Intl.Segmenter`**

```js
const seg = new Intl.Segmenter("ko", { granularity: "word" });
const words = [...seg.segment("Rust의 소유권은 중요하다")].filter(s => s.isWordLike).map(s => s.segment);
// [ 'Rust', '의', '소유권은', '중요하다' ]  ← 문자 체계 경계(라틴/한글)는 나누지만, 한글 어절 안의 조사는 분리하지 않음
```

| 방법 | 장점 | 단점 |
|---|---|---|
| 음절 분리(현재) | 단순, 부분 일치 | 오탐 많음 |
| 2-gram | 조사 문제 완화, 정밀도↑ | 인덱스 크기↑ |
| 어절(Segmenter) | 정확 | 조사 붙은 형태만 일치 → `forward` tokenize와 조합 필요 |
| 형태소 분석기 | 가장 정확 | 브라우저에 사전 로딩 비용 |

> 💡 실무 권장: 제목·태그는 어절 + `forward`, 본문은 2-gram. 변경 후 반드시 실제 노트로 “소유권/빌림/트레이트” 같은 질의의 상위 결과를 비교 평가하세요(연습 문제 1).

---

## 5. Mermaid

### 5.1 사용

````markdown
```mermaid
flowchart LR
  A[노트 작성] --> B{publish?}
  B -- 예 --> C[GitHub push]
  B -- 아니오 --> A
  C --> D[Actions 빌드] --> E[(Pages)]
```
````

빌드: `.eleventy.js` fence 규칙 → `<pre class="mermaid">flowchart LR ...</pre>`
런타임: `pageheader.njk`

```html
<script async type="module">
  import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
  mermaid.initialize({ startOnLoad: true });   // 페이지의 .mermaid 요소를 찾아 SVG로 교체
</script>
```

### 5.2 주요 다이어그램 문법

```mermaid
sequenceDiagram
  participant U as 사용자
  participant S as 서버
  U->>S: 요청
  S-->>U: 응답
```

| 종류 | 키워드 | 용도 |
|---|---|---|
| 플로우차트 | `flowchart TD/LR` | 흐름, 아키텍처 |
| 시퀀스 | `sequenceDiagram` | 컴포넌트 간 호출 |
| 클래스 | `classDiagram` | 객체 설계 |
| 상태 | `stateDiagram-v2` | 상태 머신 |
| ER | `erDiagram` | 데이터 모델 |
| 간트 | `gantt` | 일정 |
| 마인드맵 | `mindmap` | 브레인스토밍 |
| 깃 그래프 | `gitGraph` | 브랜치 전략 |

### 5.3 테마 연동과 수동 렌더

```js
import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
const dark = document.body.classList.contains("theme-dark");
mermaid.initialize({ startOnLoad: false, theme: dark ? "dark" : "default", securityLevel: "strict" });
await mermaid.run({ querySelector: ".mermaid" });

// 문자열 → SVG (동적 생성)
const { svg } = await mermaid.render("id1", "graph TD; A-->B");
document.getElementById("out").innerHTML = svg;
```

> ⚠️ `startOnLoad: true`만 있으면 사이트 테마(다크)와 무관하게 기본 밝은 테마로 그려집니다. 개선해 보세요(연습 문제 2). `securityLevel: "strict"`(기본)는 다이어그램 안의 HTML·클릭 스크립트를 막습니다.

---

## 6. Prism

```html
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/prism/1.25.0/themes/prism-okaidia.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/prism/1.25.0/prism.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/prism/1.25.0/plugins/autoloader/prism-autoloader.min.js"></script>

<pre><code class="language-rust">fn main() { println!("hi"); }</code></pre>
```

- markdown-it이 ```` ```rust ```` 를 `<code class="language-rust">`로 출력 → Prism이 자동 하이라이트
- **autoloader**: 페이지에서 쓰인 언어 문법 파일만 필요할 때 CDN에서 로드 (prism.min.js 기본 번들은 소수 언어만 포함)

```js
// 동적으로 추가된 코드 (예: 검색 미리보기)
Prism.highlightElement(codeEl);
Prism.highlightAllUnder(container);
const html = Prism.highlight("let a = 1;", Prism.languages.javascript, "javascript");
```

| | Prism(런타임) | Shiki(빌드) |
|---|---|---|
| 정확도 | 정규식 기반 | VS Code 문법(TextMate) |
| 클라이언트 JS | 필요 | 불필요 |
| 테마 | CSS | VS Code 테마 |
| 빌드 시간 | 0 | 증가 |

---

## 7. Lucide

```html
<script defer src="https://unpkg.com/lucide@latest"></script>
<i data-lucide="calendar-plus"></i>
<i data-lucide="chevron-down" class="my-icon"></i>
<script defer>
  document.addEventListener("DOMContentLoaded", () => {
    lucide.createIcons({ attrs: { class: ["svg-icon"] } });   // <i data-lucide> → <svg class="svg-icon ...">
  });
</script>
```

> 🔍 프로젝트는 세 곳에서 `createIcons()`를 부릅니다: `lucideIcons.njk`(DOMContentLoaded), `calloutScript.njk`(load 후 콜아웃 아이콘 삽입 뒤 재호출), 검색 결과 렌더 후. **DOM에 새 `<i data-lucide>`를 추가하면 다시 호출해야** 합니다.
> ⚠️ `lucide@latest`는 버전이 고정되지 않아 어느 날 아이콘 이름이 바뀌면 깨질 수 있습니다. 운영 사이트는 버전 고정 권장(10절).

---

## 8. MathJax

dg-math 플러그인이 **빌드 타임**에 수식을 SVG로 바꿉니다.

```js
md.use(require("markdown-it-mathjax3"), {
  tex: { inlineMath: [["$", "$"]] },
  options: { skipHtmlTags: { "[-]": ["pre"] } },   // 기본 스킵 목록에서 pre를 제거 → pre 안도 처리
});
```

```markdown
인라인 $E = mc^2$ 와 블록:

$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$
```

```js
// 직접 실험
const md = require("markdown-it")().use(require("markdown-it-mathjax3"));
const html = md.render("$a^2 + b^2 = c^2$");
console.log(html.slice(0, 120));   // <p><mjx-container class="MathJax" jax="SVG"><svg ...
```

| 방식 | 예 | 장단점 |
|---|---|---|
| 빌드 SVG (이 프로젝트) | markdown-it-mathjax3 | JS 0, 빌드 느려짐, HTML 커짐 |
| 런타임 MathJax | `<script src="tex-svg.js">` | 빌드 빠름, 첫 렌더 지연 |
| KaTeX | markdown-it-katex | 빠름, CSS·폰트 필요, 지원 범위 다소 좁음 |

> 🔍 8장 11절의 “수식 렌더 실패 시 원문 escape” 래퍼를 다시 보세요. 빌드 타임 렌더링은 **실패가 곧 빌드 실패**이므로 방어가 필수입니다. 런타임 렌더링은 실패해도 그 수식만 깨집니다 — 이것도 빌드/런타임 선택의 기준입니다.

---

## 9. PlantUML과 Gist

**PlantUML** (markdown-it-plantuml)

````markdown
```plantuml
@startuml
Alice -> Bob: 안녕
@enduml
```
````

→ 소스를 압축·인코딩해 `https://www.plantuml.com/plantuml/svg/<인코딩>` 이미지로 출력. 다이어그램 소스가 **외부 서버로 전송**된다는 점(비공개 내용 주의).

**Gist** (`.eleventy.js` fence)

````markdown
```gist
oleeskild/abc123#example.js
other/def456
```
````

→ 줄마다 `<script src="https://gist.github.com/<경로>.js?file=<파일>"></script>`. Gist 스크립트는 `document.write`를 사용하므로 **동적으로 삽입하면 동작하지 않고**, 정적 HTML에 처음부터 있어야 합니다(빌드 타임 삽입이 맞는 이유).

---

## 10. CDN 보안

| 위험 | 대책 | 프로젝트 현황 |
|---|---|---|
| CDN 파일 변조 | **SRI** `integrity="sha512-..." crossorigin` | Prism ✓ / Alpine·Pixi·Mermaid·Lucide ✗ |
| 버전 표류 | 정확한 버전 고정 | Mermaid `@11`, Lucide `@latest` → 표류 가능 |
| CDN 장애 | 셀프 호스팅(passthrough) 또는 폴백 | ✗ |
| 추적/프라이버시 | 셀프 호스팅 | ✗ |
| XSS 주입 | CSP 헤더 | ✗ (GitHub Pages는 헤더 설정 불가 → `<meta http-equiv>` 일부 가능) |

SRI 해시 만들기:

```bash
curl -s https://cdn.jsdelivr.net/npm/alpinejs@3.11.1/dist/cdn.min.js | openssl dgst -sha384 -binary | openssl base64 -A
# → <script defer src="..." integrity="sha384-<결과>" crossorigin="anonymous"></script>
```

셀프 호스팅 예:

```js
// .eleventy.js 또는 userEleventySetup
eleventyConfig.addPassthroughCopy({ "node_modules/alpinejs/dist/cdn.min.js": "vendor/alpine.min.js" });
```

---

## 11. 연습 문제

1. **(★★★)** 4절의 `koreanAwareEncoder`를 검색에 적용하고, 실제 노트로 “소유권”, “트레이트”, “MCP 서버” 질의의 상위 5개 결과를 개선 전후 비교표로 정리하세요.
2. **(★★)** Mermaid를 사이트 테마(`theme-dark`/`theme-light`)에 맞게 초기화하도록 `userSetup`/사용자 컴포넌트(`components/user/common/footer/`)로 덮어쓰세요.
3. **(★★★)** Prism을 제거하고 Shiki로 빌드 타임 하이라이트를 적용하세요(markdown-it `highlight` 옵션 또는 `@shikijs/markdown-it`). 빌드 시간과 페이지 JS 크기를 비교하세요.
4. **(★★★)** `searchIndex.json` 크기를 줄이세요: 본문을 앞 N자로 자르기 vs 불용어 제거 vs gzip 효과 측정. 검색 품질과의 트레이드오프를 서술하세요.
5. **(★★★★)** 모든 CDN 스크립트에 버전 고정 + SRI를 적용하는 스크립트(`scripts/sri.js`)를 작성하세요.

### 정답 예시 (2)

```njk
{# src/site/_includes/components/user/common/footer/mermaid-theme.njk #}
<script type="module">
  import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
  mermaid.initialize({ startOnLoad: false, theme: document.body.classList.contains("theme-light") ? "default" : "dark" });
  mermaid.run({ querySelector: "pre.mermaid:not([data-processed])" });
</script>
```

> 기존 `pageheader.njk`의 `startOnLoad: true`와 경쟁하므로, 실제로는 템플릿 업데이트 영향을 받지 않는 방식(이 파일)에서 처리하고 기본 초기화를 끄는 방법을 함께 고민해 보세요.

---

## 12. 체크리스트

- [ ] 기능별로 빌드 타임/런타임 렌더링을 선택하는 기준을 설명할 수 있다
- [ ] 역색인과 FlexSearch tokenize 옵션의 차이를 안다
- [ ] 검색 인덱스 캐시 무효화(`?v=`)와 단축키 구현을 안다
- [ ] 현재 인코더의 한국어 한계와 2-gram/Segmenter 개선을 구현할 수 있다
- [ ] Mermaid 다이어그램 종류와 테마·보안 설정을 안다
- [ ] Prism autoloader와 동적 콘텐츠 재하이라이트를 안다
- [ ] Lucide `createIcons()` 재호출이 필요한 시점을 안다
- [ ] 빌드 타임 수식 렌더링의 장애 위험과 방어를 안다
- [ ] SRI·버전 고정·셀프 호스팅으로 CDN 위험을 줄일 수 있다

← [13장](13_D3_PixiJS_그래프_시각화.md) · [15장. Git·GitHub Actions·배포 →](15_Git_GitHub_Actions_배포.md)
