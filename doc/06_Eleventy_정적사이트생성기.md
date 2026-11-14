# 6장. Eleventy(11ty) 정적 사이트 생성기 — 데이터 캐스케이드부터 플러그인 설계까지

> **난이도**: ★★ → ★★★★★
> **선수 지식**: 1~3장, 5장
> **버전 기준**: `@11ty/eleventy` 3.1.2
> **이 장을 마치면**: `.eleventy.js`(약 900줄)를 완전히 해석하고, Eleventy로 위키링크·백링크·그래프가 있는 나만의 디지털 가든을 처음부터 만든다.

---

## 목차

1. [Eleventy의 철학](#1-eleventy의-철학)
2. [첫 사이트: 5분 시작](#2-첫-사이트)
3. [설정 파일과 디렉터리 구조](#3-설정-파일과-디렉터리-구조)
4. [템플릿 언어와 처리 방식](#4-템플릿-언어)
5. [프론트매터와 permalink](#5-프론트매터와-permalink)
6. [레이아웃과 레이아웃 체이닝](#6-레이아웃)
7. [데이터 캐스케이드 — 가장 중요한 개념](#7-데이터-캐스케이드)
8. [전역 데이터 파일(_data)](#8-전역-데이터-파일)
9. [디렉터리/템플릿 데이터 파일(.11tydata.js)](#9-디렉터리템플릿-데이터-파일)
10. [Computed Data (eleventyComputed)](#10-computed-data)
11. [컬렉션](#11-컬렉션)
12. [페이지네이션 — 데이터로 페이지 만들기](#12-페이지네이션)
13. [필터와 숏코드](#13-필터와-숏코드)
14. [트랜스폼](#14-트랜스폼)
15. [Passthrough 복사](#15-passthrough-복사)
16. [이벤트 훅: before / after](#16-이벤트-훅)
17. [마크다운 라이브러리 교체 (setLibrary)](#17-setlibrary)
18. [커스텀 템플릿 확장자 (addExtension)](#18-addextension)
19. [가상 템플릿 (addTemplate)](#19-가상-템플릿)
20. [플러그인 사용과 작성](#20-플러그인)
21. [개발 서버와 watch](#21-개발-서버)
22. [빌드 순서와 생명주기 — 함정 정리](#22-빌드-생명주기)
23. [성능 최적화](#23-성능-최적화)
24. [이 프로젝트의 `.eleventy.js` 완전 해설](#24-eleventyjs-완전-해설)
25. [종합 실습: 나만의 미니 디지털 가든](#25-종합-실습)
26. [연습 문제](#26-연습-문제)
27. [체크리스트와 더 읽을거리](#27-체크리스트와-더-읽을거리)

---

## 1. Eleventy의 철학

| 원칙 | 의미 |
|---|---|
| Zero-config | 설정 없이 `.md`·`.njk`·`.html`을 HTML로 |
| 클라이언트 JS 0 | 기본 출력에 프레임워크 JS가 없다 |
| 템플릿 언어 다원주의 | Nunjucks, Liquid, Markdown, WebC, JS(11ty.js), HTML… 섞어 쓰기 |
| 데이터 중심 | 파일·JSON·JS·API 결과를 하나의 **데이터 캐스케이드**로 병합 |
| 출력 = 파일 시스템 | 입력 구조가 그대로 URL 구조가 됨 (permalink로 변경 가능) |

다른 SSG와 비교:

| | Eleventy | Next.js(SSG) | Hugo | Jekyll |
|---|---|---|---|---|
| 언어 | JS | JS/React | Go | Ruby |
| 클라이언트 런타임 | 없음 | React | 없음 | 없음 |
| 확장성 | JS로 모든 것 | 높음 | 템플릿 함수 | 플러그인 |
| 학습 난이도 | 낮음 | 높음 | 중 | 중 |

---

## 2. 첫 사이트

```bash
mkdir my-garden && cd my-garden
npm init -y
npm install -D @11ty/eleventy@3
echo '# 안녕, 정원' > index.md
npx @11ty/eleventy --serve
# → _site/index.html, http://localhost:8080
```

```
[11ty] Writing ./_site/index.html from ./index.md (liquid)
[11ty] Wrote 1 file in 0.03 seconds
[11ty] Server at http://localhost:8080/
```

> 기본 출력 폴더는 `_site`, 마크다운은 기본적으로 Liquid 전처리를 거칩니다(위 로그의 `(liquid)`). 이 프로젝트는 둘 다 바꿉니다.

---

## 3. 설정 파일과 디렉터리 구조

설정 파일 이름: `eleventy.config.js`, `eleventy.config.cjs`, `eleventy.config.mjs`, 또는 레거시 `.eleventy.js` (이 프로젝트).

```js
// .eleventy.js (CommonJS)
module.exports = function (eleventyConfig) {
  // 1) 각종 등록: 필터, 플러그인, 트랜스폼, 이벤트 ...
  eleventyConfig.addPassthroughCopy("src/site/img");

  // 2) 반환: 디렉터리와 기본 엔진
  return {
    dir: {
      input: "src/site",     // 템플릿 루트
      output: "dist",        // 출력
      includes: "_includes", // 기본값 (input 기준)
      layouts: "_includes",  // 기본값은 includes와 같음
      data: "_data",         // 전역 데이터 (input 기준)
    },
    templateFormats: ["njk", "md", "11ty.js", "canvas"],
    htmlTemplateEngine: "njk",        // .html 파일을 Nunjucks로 전처리
    markdownTemplateEngine: false,    // .md 파일을 템플릿 엔진으로 전처리하지 않음
  };
};
```

```js
// eleventy.config.mjs (ESM) — Eleventy 3에서 권장되는 최신 스타일
export default function (eleventyConfig) {
  eleventyConfig.setInputDirectory("src/site");
  eleventyConfig.setOutputDirectory("dist");
}
export const config = { markdownTemplateEngine: false };
```

> 🔍 **`markdownTemplateEngine: false`가 중요한 이유**: 노트 본문에 `{{ variable }}`이나 `{% raw %}` 같은 코드 예시(예: Rust 매크로, Nunjucks 강좌)가 있으면 기본 설정에서는 Liquid가 해석하려다 **빌드가 깨집니다**. 이 프로젝트는 이중으로 막습니다: 설정의 `markdownTemplateEngine: false` + `notes/notes.json`의 `"templateEngineOverride": "md"`.

`.eleventyignore`:

```
netlify/functions
```

`.gitignore`에 있는 파일과 `node_modules`는 기본으로 무시됩니다.

---

## 4. 템플릿 언어

| 확장자 | 엔진 | 이 프로젝트 사용 |
|---|---|---|
| `.md` | markdown-it (+ 선택적 전처리) | 노트 |
| `.njk` | Nunjucks | 레이아웃, JSON/XML 생성 |
| `.liquid` | LiquidJS | ✗ |
| `.html` | `htmlTemplateEngine` | ✗ |
| `.11ty.js` | JavaScript 함수/클래스 | 지원 목록에만 있음 |
| `.canvas` | 커스텀(`addExtension`) | Obsidian 캔버스 |

`.11ty.js` 예:

```js
// src/site/stats.11ty.js
module.exports = class {
  data() {
    return { permalink: "/stats.json", eleventyExcludeFromCollections: true };
  }
  render({ collections }) {
    return JSON.stringify({ notes: collections.note.length });
  }
};
```

> 💡 JSON을 만들 때 `.njk`보다 `.11ty.js`가 안전합니다(5장 11절 참고).

---

## 5. 프론트매터와 permalink

```markdown
---
title: 소유권
tags: [rust, note]
permalink: /rust/ownership/
date: 2026-11-01
eleventyExcludeFromCollections: false
---
```

**permalink 규칙**

| 값 | 결과 |
|---|---|
| (없음) | `notes/rust/소유권.md` → `/notes/rust/소유권/index.html` |
| `/toc/` | `/toc/index.html` |
| `/feed.xml` | `/feed.xml` |
| `false` | **파일을 쓰지 않음** (데이터·컬렉션에는 남음) |
| `"notes/{{ page.fileSlug | slugify }}/"` | 템플릿 문법 사용 가능 |

`page` 객체 (모든 템플릿에서 사용 가능):

```js
{
  url: "/notes/소유권/",
  fileSlug: "소유권",
  filePathStem: "/notes/rust/소유권",
  inputPath: "./src/site/notes/rust/소유권.md",
  outputPath: "dist/notes/소유권/index.html",
  date: Date,
  outputFileExtension: "html",
}
```

> 🔍 `layouts/note.njk`의 프론트매터 `permalink: "notes/{{ page.fileSlug | slugify }}/"` — **레이아웃의 프론트매터도 캐스케이드에 참여**하므로 이 레이아웃을 쓰는 모든 노트의 기본 permalink가 됩니다. 폴더 구조를 무시하고 `/notes/<파일명 slug>/`로 평탄화합니다. 그래서 위키링크 해석기도 `/notes/${slugify(fileName)}`을 가정합니다(경로 대신 파일명으로 연결하는 Obsidian 방식과 일치).
> ⚠️ 그 결과 다른 폴더의 **같은 파일명** 노트는 충돌합니다. Obsidian 플러그인이 publish 시 permalink를 넣어 주는 이유 중 하나입니다.

---

## 6. 레이아웃

```markdown
---
layout: layouts/note.njk
title: 소유권
---
본문
```

```njk
{# _includes/layouts/note.njk #}
<!DOCTYPE html>
<html><head><title>{{ title }}</title></head>
<body><main>{{ content | safe }}</main></body></html>
```

- 템플릿의 렌더 결과가 레이아웃의 `content` 변수로 들어감
- **체이닝**: 레이아웃도 `layout:`을 가질 수 있다 (`post.njk` → `base.njk`)
- 레이아웃 경로는 `dir.includes`(기본 `_includes`) 기준

`_includes/layouts/post.njk`:

```njk
---
layout: layouts/base.njk
---
<article>{{ content | safe }}</article>
```

> 🔍 이 프로젝트는 `layout`을 프론트매터가 아니라 **computed data**로 결정합니다(10절): 홈 노트면 `layouts/index.njk`, 아니면 `layouts/note.njk`.

---

## 7. 데이터 캐스케이드

여러 출처의 데이터가 **하나의 객체로 병합**되어 템플릿에 전달됩니다. 같은 키는 **우선순위가 높은 쪽이 이깁니다**.

```
높음 ▲  1. eleventyComputed (Computed Data)
     │  2. 템플릿 프론트매터
     │  3. 템플릿 데이터 파일 (note.11tydata.js / .json)
     │  4. 디렉터리 데이터 파일 (notes/notes.11tydata.js, notes/notes.json, 상위 폴더들)
     │  5. 레이아웃 프론트매터
     │  6. 설정 API 전역 데이터 (addGlobalData)
낮음 ▼  7. 전역 데이터 파일 (_data/*.js, *.json)
```

**병합 규칙**

- 객체는 기본적으로 **얕게 덮어쓰기**, 단 `tags` 같은 배열은 **합쳐짐**(deep data merge, Eleventy 1.0+ 기본)
- 전역 데이터는 파일명이 키: `_data/meta.js` → `meta`

이 프로젝트에서 노트 `rust/1장.md`가 받는 데이터:

```mermaid
flowchart BT
  G1["_data/meta.js → meta"] --> M
  G2["_data/dynamics.js → dynamics"] --> M
  G3["_data/plugins.js → plugins"] --> M
  L["layouts/note.njk 프론트매터 → permalink 기본값"] --> M
  D1["notes/notes.json → tags: note, templateEngineOverride: md"] --> M
  D2["notes/notes.11tydata.js → eleventyComputed: layout, permalink, settings, basesNotes"] --> M
  F["노트 프론트매터 → title, dg-publish, tags …"] --> M
  C["_data/eleventyComputed.js → graph, filetree, userComputed, noteProps"] --> M
  M(("최종 데이터<br/>(템플릿에서 사용)"))
```

> 🔍 `notes.json`의 `"tags": "note"`와 노트 프론트매터 `tags: [rust]`는 **합쳐져서** `["note", "rust"]`가 됩니다. 그래서 모든 노트가 `collections.note`에 들어갑니다. 레이아웃에서 `{% if tag != 'gardenEntry' and tag != 'note' %}`로 내부 태그를 숨기는 이유입니다.

데이터 확인 디버깅 팁:

```njk
<pre>{{ settings | dump(2) }}</pre>
<pre>{{ page | dump(2) }}</pre>
```

---

## 8. 전역 데이터 파일

`_data/` 폴더의 파일이 전역 데이터가 됩니다.

```js
// _data/site.json
{ "name": "나의 정원" }
```

```js
// _data/meta.js — 객체, 함수, async 함수 모두 가능
module.exports = async () => {
  const res = await fetch("https://api.github.com/repos/oleeskild/digitalgarden");
  const repo = await res.json();
  return { stars: repo.stargazers_count, buildDate: new Date() };
};
```

```njk
{{ site.name }} — ⭐ {{ meta.stars }}
```

> 🔍 이 프로젝트의 전역 데이터:
>
> | 파일 | 키 | 내용 |
> |---|---|---|
> | `meta.js` | `meta` | `.env` → 사이트 설정, UI 문자열, 테마 경로, 로고 |
> | `dynamics.js` | `dynamics` | 사용자 컴포넌트 include 경로 목록 |
> | `plugins.js` | `plugins` | 플러그인 슬롯/리전/스타일/설정 |
> | `eleventyComputed.js` | (특수) | `eleventyComputed`라는 이름의 전역 데이터 = **모든 템플릿에 적용되는 computed** |
>
> `meta.js`의 함수는 `(data) => …` 시그니처지만 Eleventy 3에서 전역 데이터 함수는 설정 데이터를 받습니다. 대부분 인자를 쓰지 않으니 무시해도 됩니다.

---

## 9. 디렉터리/템플릿 데이터 파일

| 파일 | 적용 범위 |
|---|---|
| `notes/notes.json` / `notes/notes.11tydata.js` | `notes/` 폴더와 하위 모든 템플릿 |
| `notes/rust/1장.11tydata.js` | 그 템플릿 하나 |

```js
// notes/notes.11tydata.js
module.exports = {
  layout: "layouts/note.njk",
  tags: "note",
  eleventyComputed: {
    readingMinutes: data => Math.ceil((data.page.rawInput?.length || 0) / 1000),
  },
};
```

> 🔍 이 프로젝트는 정적인 값은 `notes.json`, 계산이 필요한 값은 `notes.11tydata.js`로 분리했습니다. 두 파일이 동시에 있어도 둘 다 적용됩니다.

---

## 10. Computed Data

다른 데이터를 **참조해서 계산**하는 데이터. 캐스케이드의 **마지막**에 계산되므로 가장 우선합니다.

```js
eleventyComputed: {
  // 값으로 함수: data를 받아 값을 반환
  layout: data => data.tags.includes("gardenEntry") ? "layouts/index.njk" : "layouts/note.njk",
  permalink: data => data.tags.includes("gardenEntry") ? "/" : (data.permalink || undefined),

  // 문자열은 템플릿으로 해석됨
  pageTitle: "{{ title }} | {{ meta.siteName }}",

  // async 가능
  graph: async data => await getGraph(data),
}
```

**의존성 해석**: Eleventy는 computed 함수가 어떤 키에 접근하는지 추적해 **순서를 자동 결정**합니다(A가 B를 참조하면 B 먼저). 순환 참조면 에러.

> 🔍 **이 프로젝트의 computed 데이터 전체**
>
> | 위치 | 키 | 하는 일 |
> |---|---|---|
> | `notes.11tydata.js` | `layout` | gardenEntry → index.njk |
> | 〃 | `permalink` | gardenEntry → `/`, 아니면 프론트매터 값, 없으면 `undefined`(레이아웃 기본값 사용) |
> | 〃 | `basesNotes` | 모든 노트의 경로·URL·메타데이터 (Bases 쿼리용) |
> | 〃 | `settings` | 프론트매터 OR `.env` → 기능 토글 |
> | `_data/eleventyComputed.js` | `graph` | 링크 그래프 |
> | 〃 | `filetree` | 파일 트리 |
> | 〃 | `userComputed` | 사용자 확장 |
> | 〃 | `noteProps` | `dg-note-properties` 별칭 |
>
> ⚠️ `permalink`에 `undefined`를 반환하면 “설정 안 함”으로 간주되어 하위 우선순위 값(레이아웃의 `notes/{{ page.fileSlug | slugify }}/`)이 쓰입니다. `null`이나 `""`와 다릅니다.

### 10.1 computed의 비용 — O(N²) 함정

computed는 **템플릿마다** 실행됩니다. `graph: data => computeGraph(data.collections.note)`는 노트 N개 × 그래프 계산 O(N) = **O(N²)**.

해결: 빌드 단위 캐시 (1장 13.1절 WeakMap).

```js
const graphCache = new WeakMap();
function getGraph(data) {
  const notes = data.collections.note;
  let cached = graphCache.get(notes);
  if (!cached) { cached = computeGraph(data); graphCache.set(notes, cached); }
  return cached;   // Promise 공유
}
```

---

## 11. 컬렉션

### 11.1 태그 기반 컬렉션

`tags`를 가진 템플릿은 자동으로 `collections.<태그>`에 들어갑니다. `collections.all`은 전체.

```njk
<ul>
{% for note in collections.note | reverse %}
  <li><a href="{{ note.url }}">{{ note.data.title or note.fileSlug }}</a></li>
{% endfor %}
</ul>
```

컬렉션 항목 구조:

```js
{
  url, fileSlug, filePathStem, inputPath, outputPath, date,
  data,             // 그 템플릿의 전체 캐스케이드 데이터
  content,          // 렌더된 HTML (레이아웃 제외) — 렌더 이후에만 사용 가능
  templateContent,  // = content
  rawInput,         // 원본 (프론트매터 제외)
  template,         // 내부 Template 객체 (template.read()로 원문 읽기)
}
```

> 🔍 `linkUtils.computeGraph`는 `await v.template.read()`로 **렌더 전 원문**을 읽어 위키링크를 추출합니다. `templateContent`는 아직 렌더되지 않았을 수 있기 때문입니다(그래프가 렌더에 필요하니 닭과 달걀 문제).

### 11.2 컬렉션 제외

```yaml
eleventyExcludeFromCollections: true   # graph.njk, feed.njk, sitemap.njk, 404 등
```

### 11.3 커스텀 컬렉션 (addCollection)

```js
eleventyConfig.addCollection("recentNotes", (collectionApi) =>
  collectionApi.getFilteredByTag("note")
    .filter(n => !n.data.hide)
    .sort((a, b) => b.date - a.date)
    .slice(0, 10)
);

eleventyConfig.addCollection("rust", api => api.getFilteredByGlob("src/site/notes/programming/rust/**/*.md"));
```

| API | 설명 |
|---|---|
| `getAll()` | 전체 |
| `getAllSorted()` | 날짜 정렬 |
| `getFilteredByTag(tag)` | 태그 |
| `getFilteredByTags(a, b)` | 모든 태그 포함 |
| `getFilteredByGlob(glob)` | 경로 패턴 |

### 11.4 커스텀 필터로 컬렉션 거르기

```js
eleventyConfig.addFilter("notHidden", arr => (arr || []).filter(item => !item.data.hide));
```

```njk
{% for post in collections.note | notHidden %} ... {% endfor %}
```

---

## 12. 페이지네이션

하나의 템플릿 + 데이터 배열 → 여러 페이지.

```njk
---
pagination:
  data: collections.note
  size: 1
  alias: target
  addAllPagesToCollections: false
permalink: "/backlinks/{{ target.fileSlug | slugify }}/"
eleventyExcludeFromCollections: true
---
<h1>{{ target.data.title }}의 백링크</h1>
{% for url in graph.nodes[target.url].backLinks %}
  <a href="{{ url }}">{{ url }}</a>
{% endfor %}
```

```njk
---
pagination:
  data: collections.note
  size: 20
permalink: "/all/{% if pagination.pageNumber > 0 %}{{ pagination.pageNumber + 1 }}/{% endif %}"
---
{% for n in pagination.items %}<li>{{ n.data.title }}</li>{% endfor %}
<a href="{{ pagination.href.previous }}">이전</a> <a href="{{ pagination.href.next }}">다음</a>
```

> 이 프로젝트는 페이지네이션을 쓰지 않지만, “태그별 페이지”, “폴더별 목차” 같은 기능을 추가할 때 핵심 도구입니다(연습 문제).

---

## 13. 필터와 숏코드

### 13.1 필터

```js
eleventyConfig.addFilter("upper", s => String(s).toUpperCase());

// this.page 등 컨텍스트가 필요하면 function 사용 (1장 15절)
eleventyConfig.addFilter("fromPage", function (s) {
  return `${s} @ ${this.page.url}`;
});

// 비동기 필터 (Nunjucks에서는 addNunjucksAsyncFilter 또는 Eleventy 3의 async 지원)
eleventyConfig.addAsyncFilter("fetchTitle", async url => (await fetch(url)).statusText);
```

```njk
{{ "hi" | upper }}
{{ content | hideDataview | taggify | link | resolveMdLinks | safe }}
```

> 🔍 이 프로젝트의 필터 전체 (`.eleventy.js` + 플러그인)
>
> | 필터 | 입력 → 출력 |
> |---|---|
> | `isoDate` | Date → ISO 문자열 |
> | `link` | `[[a\|b]]` → `<a>` |
> | `resolveMdLinks(pageInputPath?)` | 상대 `.md` href → permalink (`this.page` 사용) |
> | `taggify` | `#tag` → `<a class="tag">` |
> | `hideDataview` | `(k:: v)` → `v` |
> | `xmlSafe` | RSS용 XML 정리 (자기 닫는 태그 등) |
> | `dateToZulu` | 날짜 → ISO |
> | `jsonify` | JSON.stringify |
> | `notHidden` | 컬렉션에서 `hide` 제거 |
> | `toc` (플러그인) | HTML → 목차 HTML |
> | `htmlToAbsoluteUrls`, `dateToRfc3339`, `getNewestCollectionItemDate` (RSS 플러그인) | 피드 생성 |
> | `stripForSearch`, `searchableTags`, `validJson` (dg-search) | 검색 인덱스 |
> | `slugify`, `url`, `dump`, `safe` … | Eleventy/Nunjucks 내장 |

### 13.2 숏코드

```js
// 일반
eleventyConfig.addShortcode("year", () => `${new Date().getFullYear()}`);
// 짝 숏코드 (내용을 감싼다)
eleventyConfig.addPairedShortcode("callout", (content, type = "note") =>
  `<div class="callout" data-callout="${type}">${content}</div>`);
// 비동기
eleventyConfig.addAsyncShortcode("image", async (src, alt) => { /* eleventy-img */ });
```

```njk
© {% year %}
{% callout "warning" %}조심하세요{% endcallout %}
```

> 🔍 `{% favicons './.cache/favicon.normalized.svg', appleIconBgColor='#123' %}`(`pageheader.njk`)는 `eleventy-plugin-gen-favicons` 플러그인이 등록한 비동기 숏코드입니다.

---

## 14. 트랜스폼

**모든 출력 파일**의 최종 문자열을 받아 변환합니다. 레이아웃까지 적용된 뒤, 파일에 쓰기 직전.

```js
eleventyConfig.addTransform("add-banner", function (content) {
  if ((this.page.outputPath || "").endsWith(".html")) {
    return content.replace("<body>", "<body><div class=banner>베타</div>");
  }
  return content;          // ⚠️ 반드시 반환! 안 하면 빈 파일
});
```

- 등록 **순서대로** 체인 실행
- `this.page.inputPath`, `this.page.outputPath`로 대상 선별
- async 가능

> 🔍 이 프로젝트의 트랜스폼 체인 (등록 순서):
> 1. `obsidian-html` — 마크다운 페이지만, HTML 파싱 1회로 4가지 변환 (9장)
> 2. `canvas-markdown` — `data-markdown=`이 있을 때만
> 3. `htmlMinifier` — prod + `.html`
> 4. `jsonMinifier` — prod + `.json` (화살표 함수 + `(content, outputPath)` 인자 사용)
>
> 💡 **성능 교훈**: 원래 4개의 트랜스폼이 각자 HTML을 파싱/직렬화했는데, 하나로 합쳐 파싱을 1번으로 줄였습니다 — 주석 *“used to be four separate transforms, each doing its own full HTML parse and re-serialize of every page.”*
> 💡 **조기 반환(early return)**: `if (!str || !isMarkdownPage(...)) return str;`, `if (!str.includes('data-markdown="')) return str;` — 비싼 파싱 전에 값싼 문자열 검사로 걸러냅니다.

---

## 15. Passthrough 복사

템플릿 처리 없이 그대로 복사.

```js
eleventyConfig.addPassthroughCopy("src/site/img");                    // → dist/img (input 기준 상대 경로 유지)
eleventyConfig.addPassthroughCopy("src/site/styles/_theme.*.css");    // glob
eleventyConfig.addPassthroughCopy({ "src/site/logo.*": "/" });        // 객체: 원본 → 대상
eleventyConfig.addPassthroughCopy({ "src/plugins/dg-x/assets": "plugins/dg-x/assets" });
```

> 🔍 `pluginLoader.applyEleventyHooks`는 플러그인마다 CSS·스크립트·에셋을 `plugins/<id>/...`로 passthrough 등록합니다.
> 💡 dev 서버에서는 기본적으로 passthrough 파일을 복사하지 않고 **메모리에서 서빙**합니다(빠름). `setServerPassthroughCopyBehavior("copy")`로 변경 가능.

---

## 16. 이벤트 훅

```js
eleventyConfig.on("eleventy.before", async ({ dir, runMode }) => {
  // 빌드(재빌드) 시작 직전
});
eleventyConfig.on("eleventy.after", async ({ results, runMode }) => {
  // 모든 파일 쓰기 완료 후. 반환한 Promise를 Eleventy가 기다림
  console.log(`${results.length}개 파일 생성`);
});
eleventyConfig.on("eleventy.beforeWatch", changedFiles => { /* 변경 파일 */ });
```

> 🔍 이 프로젝트의 이벤트 활용
>
> | 이벤트 | 등록 위치 | 하는 일 |
> |---|---|---|
> | before | `.eleventy.js` | favicon 정규화, **위키링크 캐시 초기화** |
> | before | `pluginLoader` | 플러그인 슬롯 템플릿을 `_includes/plugins/`로 동기화 |
> | after | `.eleventy.js` | 대기 중인 이미지 최적화 작업 `Promise.all` |
> | after | `pluginLoader` | 플러그인 SCSS 컴파일 |
>
> **watch 모드에서 캐시를 언제 비우나?** 모듈 변수 캐시(`anchorAttributesCache`)는 프로세스가 살아 있는 동안 유지되므로, `eleventy.before`에서 비워야 노트 수정이 반영됩니다. 반면 WeakMap 캐시는 키(컬렉션 배열)가 매 빌드 새로 만들어지므로 자동 무효화.

---

## 17. setLibrary

Eleventy가 쓰는 마크다운 인스턴스를 직접 만든 것으로 교체합니다.

```js
const markdownIt = require("markdown-it");
const md = markdownIt({ html: true, breaks: true, linkify: true })
  .use(require("markdown-it-anchor"))
  .use(require("markdown-it-footnote"));
eleventyConfig.setLibrary("md", md);

// 또는 기존 인스턴스를 수정 (Eleventy 2+)
eleventyConfig.amendLibrary("md", mdLib => mdLib.use(require("markdown-it-mark")));
```

> 🔍 이 프로젝트는 `setLibrary`로 교체하고, **같은 인스턴스(`markdownLib`)를 `canvas-markdown` 트랜스폼에서도 재사용**해 렌더 결과를 통일합니다. markdown-it 상세는 8장.

---

## 18. addExtension

새 파일 확장자를 템플릿으로 인식시킵니다.

```js
eleventyConfig.addTemplateFormats("canvas");   // 또는 return의 templateFormats에 추가
eleventyConfig.addExtension("canvas", {
  read: true,                                   // 파일 내용을 읽어 inputContent로 전달
  compile: async function (inputContent, inputPath) {
    const parsed = matter(inputContent, matterOptions);
    return async (data) => parsed.content;      // 렌더 함수 반환
  },
});
```

> 🔍 Obsidian 플러그인이 `.canvas` 파일을 **이미 HTML로 변환해 publish**하므로, 빌드는 프론트매터만 떼고 그대로 출력합니다. 마크다운 텍스트 노드는 base64로 담겨 있다가 `canvas-markdown` 트랜스폼에서 렌더됩니다.

또 다른 예 — `.txt`를 `<pre>`로:

```js
eleventyConfig.addExtension("txt", {
  compile: (input) => async () => `<pre>${input.replace(/</g, "&lt;")}</pre>`,
});
```

---

## 19. 가상 템플릿

파일 없이 **코드로 템플릿을 추가**합니다 (Eleventy 3).

```js
eleventyConfig.addTemplate("virtual/robots.njk", "User-agent: *\nAllow: /\nSitemap: {{ meta.siteBaseUrl }}/sitemap.xml", {
  permalink: "/robots.txt",
  eleventyExcludeFromCollections: true,
});
```

> 🔍 `dg-search/index.js`:
> ```js
> const indexTemplate = fs.readFileSync(path.join(context.pluginDir, "templates", "search-index.njk"), "utf8");
> eleventyConfig.addTemplate("dg-search-index.njk", indexTemplate, {
>   permalink: "/searchIndex.json",
>   eleventyExcludeFromCollections: true,
> });
> ```
> 주석: *“The search index needs collections.note, which slot templates don't get — register it as a virtual template so it joins the data cascade.”* — 플러그인이 사용자의 `src/site`에 파일을 만들지 않고도 새 페이지를 추가하는 깔끔한 방법입니다.

---

## 20. 플러그인

### 20.1 사용

```js
const pluginRss = require("@11ty/eleventy-plugin-rss");
eleventyConfig.addPlugin(pluginRss, { posthtmlRenderOptions: { closingSingleTag: "slash" } });
eleventyConfig.addPlugin(require("eleventy-plugin-nesting-toc"), { tags: ["h1", "h2", "h3"] });
```

### 20.2 작성 — 플러그인은 그냥 함수

```js
// my-reading-time.js
module.exports = function readingTimePlugin(eleventyConfig, { wpm = 200 } = {}) {
  eleventyConfig.addFilter("readingTime", (html = "") => {
    const words = html.replace(/<[^>]+>/g, " ").trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / wpm));
  });
};

// .eleventy.js
eleventyConfig.addPlugin(require("./my-reading-time"), { wpm: 250 });
```

```njk
⏱ {{ content | readingTime }}분
```

> 🔍 이 프로젝트에는 **두 가지 플러그인 개념**이 공존합니다.
> 1. **Eleventy 플러그인**: `addPlugin(faviconsPlugin)`, `tocPlugin`, `pluginRss`
> 2. **가든 플러그인**: `src/plugins/<id>/garden-plugin.json` — 프로젝트 자체 규약. 내부적으로는 `setupEleventy(eleventyConfig, ctx)` 훅을 통해 Eleventy API를 그대로 사용 (16장)

---

## 21. 개발 서버

```bash
npx eleventy --serve            # 기본 8080, 라이브 리로드
npx eleventy --serve --port=3000
npx eleventy --watch            # 서버 없이 감시만
npx eleventy --dryrun           # 쓰지 않음
npx eleventy --incremental      # 변경 파일만 (주의: 의존 데이터 많으면 부정확)
DEBUG=Eleventy* npx eleventy    # 상세 로그
DEBUG=Eleventy:Benchmark* npx eleventy  # 성능 측정
```

```js
eleventyConfig.addWatchTarget("./src/plugins/");     // input 밖 폴더도 감시
eleventyConfig.setServerOptions({ port: 8080, showAllHosts: true });
eleventyConfig.setWatchThrottleWaitTime(100);
```

> 🔍 `pluginLoader.applyEleventyHooks`: `eleventyConfig.addWatchTarget(\`./${root}/\`)` — `src/plugins`는 input(`src/site`) 밖이라 명시적으로 감시합니다.

---

## 22. 빌드 생명주기

```mermaid
flowchart TD
  A[설정 파일 실행] --> B[eleventy.before]
  B --> C[템플릿 파일 탐색]
  C --> D[전역 데이터 로드 _data]
  D --> E[각 템플릿: 프론트매터 + 데이터 파일 → 캐스케이드]
  E --> F[permalink 결정 & 출력 충돌 검사]
  F --> G[컬렉션 생성]
  G --> H[computed data 계산 (컬렉션 사용 가능)]
  H --> I[렌더링 (의존 순서: 컬렉션 content를 쓰는 템플릿은 나중에)]
  I --> J[레이아웃 적용]
  J --> K[트랜스폼 체인]
  K --> L[파일 쓰기 + passthrough]
  L --> M[eleventy.after]
```

**함정 정리**

| 함정 | 설명 | 프로젝트의 대처 |
|---|---|---|
| permalink는 컬렉션보다 먼저 | permalink 계산 시 `collections`를 쓸 수 없다 | `index.11tydata.js`는 디스크를 직접 스캔(`hasHomePageNote`)해 폴백 홈의 permalink를 `false`로 |
| 두 템플릿이 같은 출력 경로 | 빌드 실패 (`DuplicatePermalinkOutputError`) | 홈 노트가 있으면 폴백 index는 `permalink: false`; 파싱 실패 시엔 “홈 있음”으로 가정 |
| `templateContent`를 렌더 전에 접근 | 에러 또는 빈 값 | 그래프는 `template.read()`로 원문 사용 |
| computed가 템플릿마다 실행 | O(N²) | WeakMap 캐시 |
| 모듈 변수 캐시가 watch 중 유지 | 수정이 반영 안 됨 | `eleventy.before`에서 clear |
| 화살표 함수 필터 | `this.page` 없음 | `function` 사용 |

---

## 23. 성능 최적화

1. **측정 먼저**: `DEBUG=Eleventy:Benchmark* npx eleventy`
2. computed/필터 안의 **반복 계산 캐시** (WeakMap, Map + 상한)
3. **파싱 횟수 줄이기**: 트랜스폼 통합, 조기 반환
4. **비싼 I/O 병렬화**: 이미지 fire-and-forget + after에서 대기
5. **dev에서 비싼 단계 생략**: 미니파이는 prod에서만
6. 메모리: `NODE_OPTIONS=--max-old-space-size`, 동시성 제한(`Image.concurrency`)
7. dev 서버의 passthrough emulation 유지

---

## 24. `.eleventy.js` 완전 해설

| 줄 범위(대략) | 블록 | 설명 | 관련 장 |
|---|---|---|---|
| 1~16 | require | markdown-it, gray-matter, 플러그인, 헬퍼 | 2 |
| 10~13 | favicon 정규화 | 모듈 로드 시 1회 실행 | 2 |
| 19~101 | 미니파이 캐시 | `createRequire`로 terser/clean-css, `cachedMinifyJS/CSS` | 9 |
| 103~115 | 헬퍼 import | slugify 캐시, userSetup, pluginLoader, bases | 1 |
| 117~146 | 이미지 | `Image.concurrency=2`, `pendingImageJobs`, `transformImage` | 9 |
| 148~229 | 위키링크 해석 | `getAnchorLink/Attributes`, 캐시, dead link | 이 장, 8 |
| 231~234 | 정규식 | `tagRegex`, `isMarkdownPage` | 1 |
| 236~466 | markdown-it 구성 | 플러그인 체인 + fence/image/link_open 규칙 | 8 |
| 468~556 | 필터 | link, resolveMdLinks, taggify, hideDataview, xmlSafe | 이 장 |
| 558~721 | `obsidian-html` | dataview 링크, 콜아웃, picture, 표 | 9 |
| 723~781 | `canvas-markdown` | base64 마크다운 렌더 | 9 |
| 783~823 | 미니파이 트랜스폼 | prod 전용 | 9 |
| 825~851 | passthrough & 이벤트 & 플러그인 | favicon, toc | 이 장 |
| 853~864 | `.canvas` 확장 | addExtension | 이 장 |
| 866~887 | 기타 필터, RSS | | |
| 889~891 | 플러그인/사용자 훅 | **반드시 마지막에** — 사용자가 앞의 설정을 덮어쓸 수 있게 | 16 |
| 893~904 | return | dir, templateFormats | 이 장 |

> 💡 **확장 순서 설계**: core → 가든 플러그인 → 사용자(`userSetup.js`). 나중 것이 앞의 것을 덮어쓸 수 있으므로 사용자에게 최종 결정권이 있습니다. CSS 로드 순서(4장)와 같은 원리입니다.

---

## 25. 종합 실습

이 프로젝트의 핵심 기능(위키링크, 백링크, 그래프 JSON, 홈 노트, 설정 캐스케이드)을 축소 재현합니다.

```bash
mkdir mini-garden && cd mini-garden && npm init -y
npm i -D @11ty/eleventy@3
npm i markdown-it gray-matter @sindresorhus/slugify@1
mkdir -p src/_data src/_includes/layouts src/notes/rust
```

```js
// .eleventy.js
const markdownIt = require("markdown-it");
const slugify = require("@sindresorhus/slugify");
const fs = require("fs");
const matter = require("gray-matter");

// ① 위키링크 해석 (+캐시)
const cache = new Map();
function resolve(target) {
  if (cache.has(target)) return cache.get(target);
  let href = `/notes/${slugify(target.split("/").pop())}/`, ok = true;
  try {
    const { data } = matter(fs.readFileSync(`src/notes/${target}.md`, "utf8"));
    if (data.permalink) href = data.permalink;
    if ((data.tags || []).includes("home")) href = "/";
  } catch { ok = false; href = "/404/"; }
  const r = { href, ok };
  cache.set(target, r);
  return r;
}

// ② 그래프 (빌드 단위 캐시)
const graphCache = new WeakMap();
async function buildGraph(notes) {
  const nodes = {};
  const stem = {};
  for (const n of notes) {
    const raw = (await n.template.read()).content;
    const key = n.filePathStem.replace("/notes/", "");
    stem[key] = n.url;
    nodes[n.url] = {
      title: n.data.title || n.fileSlug,
      out: [...raw.matchAll(/\[\[(.*?)\|.*?\]\]/g)].map(m => m[1]),
      backLinks: [],
    };
  }
  for (const [url, node] of Object.entries(nodes)) {
    node.out = node.out.map(t => stem[t]).filter(Boolean);
    for (const t of node.out) nodes[t].backLinks.push(url);
  }
  return nodes;
}

module.exports = function (eleventyConfig) {
  eleventyConfig.setLibrary("md", markdownIt({ html: true, breaks: true, linkify: true }));

  eleventyConfig.addFilter("link", (html) =>
    html.replace(/\[\[(.*?)\|(.*?)\]\]/g, (_, target, title) => {
      const { href, ok } = resolve(target);
      return `<a class="internal-link${ok ? "" : " is-unresolved"}" href="${href}">${title}</a>`;
    }));

  eleventyConfig.addGlobalData("eleventyComputed", {
    graph: (data) => {
      const notes = data.collections?.note;
      if (!notes) return {};
      if (!graphCache.has(notes)) graphCache.set(notes, buildGraph(notes));
      return graphCache.get(notes);
    },
  });

  eleventyConfig.on("eleventy.before", () => cache.clear());

  return {
    dir: { input: "src", output: "dist" },
    markdownTemplateEngine: false,
  };
};
```

```js
// src/_data/site.js
module.exports = { name: process.env.SITE_NAME || "미니 정원" };
```

```js
// src/notes/notes.11tydata.js
module.exports = {
  tags: "note",
  layout: "layouts/note.njk",
  eleventyComputed: {
    permalink: d => (d.tags.includes("home") ? "/" : d.permalink || `/notes/${d.page.fileSlug}/`),
    settings: d => ({ showBacklinks: d.showBacklinks ?? process.env.SHOW_BACKLINKS !== "false" }),
  },
};
```

```njk
{# src/_includes/layouts/note.njk #}
<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>{{ title }} | {{ site.name }}</title></head>
<body>
  <nav><a href="/">{{ site.name }}</a></nav>
  <main><h1>{{ title }}</h1>{{ content | link | safe }}</main>
  {% if settings.showBacklinks %}
  <aside><h3>이 페이지를 언급한 노트</h3>
    <ul>{% for url in graph[page.url].backLinks %}<li><a href="{{ url }}">{{ graph[url].title }}</a></li>{% else %}<li>없음</li>{% endfor %}</ul>
  </aside>
  {% endif %}
</body></html>
```

`src/graph.njk` (⚠️ 프론트매터 `---`는 반드시 파일 **첫 줄**이어야 합니다. 그 위에 주석을 두면 프론트매터로 인식되지 않습니다):

```njk
---
permalink: /graph.json
eleventyExcludeFromCollections: true
---
{{ graph | dump | safe }}
```

```markdown
<!-- src/notes/index.md -->
---
title: 홈
tags: [home]
---
[[rust/소유권|소유권]]과 [[rust/빌림|빌림]]을 공부합니다. [[없는노트|없는 노트]]

<!-- src/notes/rust/소유권.md -->
---
title: 소유권
---
[[rust/빌림|빌림]]으로 이어집니다.

<!-- src/notes/rust/빌림.md -->
---
title: 빌림
showBacklinks: true
---
빌림 노트
```

```bash
npx eleventy --serve
```

확인할 것: `/`(홈), `/notes/빌림/`의 백링크 2개, 없는 노트 링크의 `is-unresolved`, `/graph.json`.

> `src/graph.njk`는 컬렉션에서 제외되어 있지만 전역 computed는 모든 템플릿에 적용되므로 `graph`를 받습니다 — 이 프로젝트의 `graph.njk`와 같은 원리입니다.

---

## 26. 연습 문제

1. **(★★)** 실습 사이트에 `/tags/<태그>/` 페이지를 페이지네이션으로 생성하세요(`collections`를 태그별로 순회).
2. **(★★)** 이 프로젝트에 `recentNotes` 컬렉션을 추가하고 폴백 홈(`index.njk`)에 최근 10개를 표시하세요.
3. **(★★★)** `.11ty.js` 템플릿으로 `/orphans.json`(백링크 0개 노트 목록)을 생성하세요.
4. **(★★★)** 트랜스폼으로 모든 외부 링크에 `rel="noopener noreferrer"`를 추가하되, HTML 파일에만, 문자열 검사로 조기 반환하세요.
5. **(★★★★)** `getGraph`를 캐시 없이 쓰면 빌드 시간이 어떻게 변하는지 노트 수(50/200/800, 더미 생성 스크립트 작성)별로 측정하고 그래프로 그리세요.
6. **(★★★★★)** 노트별 “관련 노트”(공통 이웃 수가 많은 순, Jaccard 유사도) Top 5를 computed로 계산해 사이드바에 표시하세요. 시간 복잡도를 분석하세요.

### 힌트·정답 예시

```js
// 3: src/site/orphans.11ty.js
module.exports = class {
  data() { return { permalink: "/orphans.json", eleventyExcludeFromCollections: true }; }
  async render({ graph }) {
    const g = await graph;
    return JSON.stringify(Object.values(g.nodes).filter(n => n.backLinks.length === 0 && !n.home).map(n => n.url));
  }
};
```

```js
// 4
eleventyConfig.addTransform("noopener", function (content) {
  if (!(this.page.outputPath || "").endsWith(".html") || !content.includes('target="_blank"')) return content;
  return content.replace(/<a ([^>]*target="_blank"[^>]*)>/g, (m, attrs) =>
    attrs.includes("rel=") ? m : `<a ${attrs} rel="noopener noreferrer">`);
});
```

6번 힌트: `J(A,B) = |N(A)∩N(B)| / |N(A)∪N(B)|`. 모든 쌍 계산은 O(N²·d). 이웃의 이웃만 후보로 삼으면 O(N·d²)로 줄일 수 있습니다. 결과는 반드시 빌드 단위로 캐시하세요.

---

## 27. 체크리스트와 더 읽을거리

- [ ] 데이터 캐스케이드 우선순위 7단계를 순서대로 말할 수 있다
- [ ] 레이아웃 프론트매터가 permalink 기본값이 되는 원리를 안다
- [ ] computed data가 템플릿마다 실행됨을 알고 캐시로 대응한다
- [ ] 컬렉션 항목의 `data`, `content`, `template.read()` 차이를 안다
- [ ] 필터·숏코드·트랜스폼·이벤트의 실행 시점을 구분한다
- [ ] `addExtension`, `addTemplate`, `setLibrary`를 써 봤다
- [ ] permalink 충돌과 “permalink는 컬렉션보다 먼저” 문제를 설명할 수 있다
- [ ] `.eleventy.js`의 각 블록이 무엇을 하는지 표 없이 설명할 수 있다

**더 읽을거리**

- 공식 문서: https://www.11ty.dev/docs/ (특히 Data Cascade, Computed Data, Order of Operations)
- 11ty Rocks!: https://11ty.rocks/
- Eleventy 소스: https://github.com/11ty/eleventy — `src/TemplateMap.js`(빌드 순서)

← [5장](05_Markdown_YAML_JSON.md) · [7장. Nunjucks →](07_Nunjucks_템플릿엔진.md)
