# 5장. Markdown · YAML · JSON — 콘텐츠와 데이터의 언어

> **난이도**: ★ → ★★★
> **선수 지식**: 1장 기초
> **이 장을 마치면**: Obsidian 확장 문법이 섞인 노트를 정확히 쓰고, 프론트매터를 `gray-matter`/`js-yaml`/`yaml`로 안전하게 파싱하며, YAML의 함정을 피한다.

---

## 목차

1. [Markdown 기본 문법 (CommonMark)](#1-markdown-기본-문법)
2. [GFM 확장: 표, 체크박스, 취소선](#2-gfm-확장)
3. [이 프로젝트가 지원하는 확장 문법](#3-이-프로젝트가-지원하는-확장-문법)
4. [Obsidian 전용 문법과 변환 결과](#4-obsidian-전용-문법)
5. [JSON 문법과 JS API](#5-json)
6. [YAML 문법](#6-yaml-문법)
7. [YAML의 함정들](#7-yaml의-함정)
8. [프론트매터와 gray-matter](#8-프론트매터와-gray-matter)
9. [js-yaml vs yaml 라이브러리](#9-js-yaml-vs-yaml)
10. [사례 연구: `\|` 이스케이프 문제](#10-사례-연구)
11. [JSON 생성 시의 함정: 템플릿으로 JSON 만들기](#11-json-생성의-함정)
12. [연습 문제](#12-연습-문제)
13. [체크리스트](#13-체크리스트)

---

## 1. Markdown 기본 문법

````markdown
# 제목 1
## 제목 2
###### 제목 6

문단은 빈 줄로 구분합니다.
줄바꿈은 끝에 공백 두 개  
또는 백슬래시\
(이 프로젝트는 `breaks: true` 옵션이라 그냥 엔터도 <br>)

*기울임* _기울임_  **굵게**  ***둘 다***  `인라인 코드`

- 순서 없는 목록
  - 중첩(들여쓰기 2~4칸)
1. 순서 있는 목록
2. 둘째

> 인용문
> > 중첩 인용

[링크 텍스트](https://example.com "툴팁")
![대체 텍스트](/img/user/a.png)
<https://autolink.com>

---  (수평선)

```js
// 펜스 코드 블록 + 언어 지정 → Prism이 하이라이트
console.log("hi");
```
````

> 🔍 markdown-it 옵션 (`.eleventy.js`): `{ breaks: true, html: true, linkify: true }`
> - `breaks`: Obsidian처럼 엔터 한 번이 줄바꿈
> - `html`: 마크다운 안의 HTML 태그 허용(신뢰된 작성자 전제)
> - `linkify`: `https://...` 텍스트를 자동 링크

---

## 2. GFM 확장

```markdown
| 이름 | 버전 | 정렬 |
|:-----|:----:|-----:|
| eleventy | 3.1 | 오른쪽 |

- [ ] 할 일
- [x] 완료

~~취소선~~
```

> 🔍 표는 markdown-it 기본 지원, 체크박스는 `markdown-it-task-checkbox`(`disabled: true` → 읽기 전용). 빌드 후 `obsidian-html` 트랜스폼이 표를 `<div class="table-wrapper">`로 감싸 가로 스크롤을 가능하게 합니다.

---

## 3. 이 프로젝트가 지원하는 확장 문법

| 문법 | 결과 | 제공자 |
|---|---|---|
| `==형광펜==` | `<mark>` | markdown-it-mark |
| `각주[^1]` + `[^1]: 내용` | 각주 섹션 | markdown-it-footnote |
| `# 제목 {#custom-id .cls}` | 속성 부여 | markdown-it-attrs |
| `- [ ] 할 일` | 체크박스 | markdown-it-task-checkbox |
| ```` ```plantuml ```` | PlantUML 이미지 | markdown-it-plantuml |
| ```` ```mermaid ```` | `<pre class="mermaid">` → 브라우저에서 Mermaid 렌더 | `.eleventy.js` fence 규칙 |
| ```` ```ad-warning ```` | 콜아웃 div (Admonition 플러그인 문법) | `.eleventy.js` fence 규칙 |
| ```` ```gist ```` | GitHub Gist 임베드 | `.eleventy.js` fence 규칙 |
| ```` ```transclusion ```` | 내부 마크다운 렌더 후 div | `.eleventy.js` |
| ```` ```base ```` | Obsidian Bases 쿼리 결과 표/카드 | `basesPlugin.js` |
| `$E=mc^2$`, `$$...$$` | MathJax SVG | dg-math 플러그인 |
| `![](img.png\|300)` | 너비 300px | `.eleventy.js` image 규칙 |

예시:

````markdown
```ad-tip
title: 알아두세요
collapse: open
이 블록은 접을 수 있는 팁 콜아웃이 됩니다.
```

```mermaid
flowchart LR
  노트 --> 빌드 --> 사이트
```

```gist
oleeskild/abc123#example.js
```
````

---

## 4. Obsidian 전용 문법

| Obsidian 문법 | 처리 시점 | 결과 |
|---|---|---|
| `[[노트명]]`, `[[노트명\|별칭]]` | Obsidian 플러그인이 publish 시 `[[노트명\|별칭]]`로 정규화 → 빌드 시 `link` 필터 | `<a class="internal-link" href="/notes/slug">` |
| `[[노트#제목]]` | 〃 | `href="/notes/slug#제목-id"` |
| `#태그` | `taggify` 필터 | `<a class="tag">#태그</a>` |
| `> [!note] 제목` | `obsidian-html` 트랜스폼 | `<div class="callout" data-callout="note">` |
| `> [!tip]+` / `> [!tip]-` | 〃 | 접기 가능 / 기본 접힘 |
| `(key:: value)` | `hideDataview` 필터 | `value`만 남김 |
| `[링크](../a/b.md)` | `resolveMdLinks` 필터 | 실제 permalink로 교정 |
| `![[이미지.png]]` | Obsidian 플러그인이 publish 시 `![](/img/user/...)`로 변환 | `<picture>` |

콜아웃 예:

```markdown
> [!warning]- 주의: 접혀 있는 경고
> 펼치면 보이는 내용
> > [!info] 중첩 콜아웃도 가능
> > 안쪽 내용
```

> 🔍 콜아웃은 마크다운 단계에서는 평범한 `<blockquote>`로 렌더된 뒤, **HTML 후처리 단계**에서 정규식 `/\[!([\w-]*)\|?(\s?.*)\](\+|\-){0,1}(\s?.*)/`로 타입·메타데이터·접기·제목을 뽑아 `div.callout`으로 바꿉니다. 중첩 콜아웃을 위해 `transformCalloutBlockquotes`가 **안쪽 blockquote부터 재귀 처리**합니다(9장).

---

## 5. JSON

### 5.1 문법

```json
{
  "id": "dg-search",
  "version": "1.0.0",
  "slots": { "common.footer": "templates/searchContainer.njk" },
  "noteSettings": ["dgEnableSearch"],
  "enabled": true,
  "order": 10,
  "nothing": null
}
```

규칙: 키는 반드시 **큰따옴표**, 문자열도 큰따옴표, **후행 쉼표 금지**, **주석 금지**, `undefined`·함수·NaN 불가.

### 5.2 JS API

```js
const obj = JSON.parse('{"a":1,"b":[1,2]}');
console.log(JSON.stringify(obj));              // {"a":1,"b":[1,2]}
console.log(JSON.stringify(obj, null, 2));     // 들여쓰기
console.log(JSON.stringify({ s: new Set([1]), u: undefined, d: new Date(0) }));
// {"s":{},"d":"1970-01-01T00:00:00.000Z"}  ← Set은 {}, undefined는 사라짐!

// replacer / reviver
JSON.stringify({ s: new Set([1, 2]) }, (k, v) => v instanceof Set ? [...v] : v); // {"s":[1,2]}
JSON.parse('{"d":"2026-11-14T00:00:00Z"}', (k, v) => k === "d" ? new Date(v) : v);

// 깊은 복사 (함수/Date 손실 주의) — graphScript.njk 가 사용
const clone = JSON.parse(JSON.stringify({ a: { b: 1 } }));
```

> 🔍 `jsonMinifier` 트랜스폼은 `JSON.stringify(JSON.parse(content))`로 공백을 제거합니다. 동시에 **JSON 유효성 검사** 역할도 합니다(실패하면 원본 반환).
> 🔍 `jsonify` 필터: `JSON.stringify(variable) || '""'` — `undefined`를 stringify하면 `undefined`(문자열 아님)가 나오므로 빈 문자열 리터럴로 대체.

### 5.3 JSON 프론트매터

YAML 대신 JSON도 프론트매터가 됩니다. 이 프로젝트의 노트들이 그렇습니다:

```markdown
---
{"dg-publish":true,"permalink":"/toc/","tags":["gardenEntry"],"dg-note-properties":{}}
---
```

YAML은 JSON의 상위집합(superset)이므로 YAML 파서가 그대로 읽습니다.

---

## 6. YAML 문법

```yaml
# 주석
title: Rust 소유권              # 문자열 (따옴표 생략 가능)
quoted: "콜론: 이 있으면 따옴표"
single: '작은따옴표 안에서 ''는 이스케이프'
count: 42                       # 정수
ratio: 3.14
published: true                 # 불리언
empty: null                     # 또는 ~
date: 2026-11-14                # 날짜 (파서에 따라 Date 객체!)

tags:                           # 목록 (블록)
  - rust
  - ownership
tags_inline: [rust, ownership]  # 목록 (플로우)

author:                         # 매핑(객체)
  name: Gunuk
  links: { github: Gundal0 }

description: |                  # 리터럴 블록: 줄바꿈 보존
  첫 줄
  둘째 줄
summary: >                      # 접힌 블록: 줄바꿈 → 공백
  긴 문장을
  한 줄로

defaults: &defaults             # 앵커
  layout: note
page:
  <<: *defaults                 # 병합 (YAML 1.1)
  title: 페이지
```

GitHub Actions 워크플로도 YAML입니다(15장):

```yaml
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - run: npm run build
```

---

## 7. YAML의 함정

| 입력 | 기대 | 실제(YAML 1.1 파서, 예: js-yaml 3) |
|---|---|---|
| `country: NO` | 문자열 "NO" | `false` (노르웨이 문제) |
| `version: 1.10` | "1.10" | `1.1` (숫자) |
| `title: 2024` | "2024" | `2024` (숫자) |
| `time: 12:30` | "12:30" | `750` (60진수, 1.1) |
| `title: 노트: 부제` | 문자열 | **파싱 에러** (콜론+공백) |
| `link: [[노트]]` | 위키링크 | 중첩 배열 `[["노트"]]` |
| `alias: "a\|b"` | `a|b` | **에러**: `\|`는 큰따옴표 안 무효 이스케이프 |
| 탭 들여쓰기 | | **에러** (공백만 허용) |

**해결 원칙: 의심스러우면 따옴표**

```yaml
title: "2024"
version: "1.10"
subtitle: "노트: 부제"
link: "[[노트]]"
```

> 🔍 `index.11tydata.js`의 방어 코드:
> ```js
> // Frontmatter titles aren't always strings (`title: 2024` parses as a number), and the listing sorts them with localeCompare
> function noteTitle(note) { return String((note.data && note.data.title) || note.fileSlug || note.url); }
> ```
> 숫자에는 `localeCompare`가 없어서 `String()`으로 감쌉니다. **외부 데이터의 타입을 가정하지 마라**는 교훈.

---

## 8. 프론트매터와 gray-matter

```bash
npm install gray-matter
```

```js
const matter = require("gray-matter");

const file = `---
title: 소유권
tags: [rust, note]
---
# 본문
내용입니다.`;

const parsed = matter(file);
console.log(parsed.data);     // { title: '소유권', tags: [ 'rust', 'note' ] }
console.log(parsed.content);  // '# 본문\n내용입니다.'
console.log(parsed.isEmpty, parsed.excerpt);

// 프론트매터 쓰기
console.log(matter.stringify("본문", { title: "새 노트", draft: true }));

// 엔진 교체
const custom = matter(file, {
  engines: { yaml: { parse: s => require("js-yaml").load(s), stringify: o => require("js-yaml").dump(o) } },
});

// excerpt
const withEx = matter("---\na: 1\n---\n요약입니다\n---\n본문", { excerpt: true });
console.log(withEx.excerpt);  // '요약입니다\n'
```

> ⚠️ gray-matter는 **입력 문자열 기준으로 결과를 캐시**합니다. 같은 문자열을 다른 옵션으로 두 번 파싱하면 첫 결과가 나올 수 있으니 옵션을 바꿀 때 주의하세요.

> 🔍 프로젝트에서 gray-matter가 쓰이는 3곳
> 1. Eleventy 자체의 프론트매터 파싱 (`eleventyConfig.setFrontMatterParsingOptions(matterOptions)`)
> 2. 위키링크 해석 시 대상 노트의 `permalink`/`tags` 확인 (`computeAnchorAttributes`)
> 3. 홈 노트 존재 여부 확인 (`homePage.js`)
> 세 곳이 **같은 `matterOptions`**를 공유해 파싱 결과가 일관됩니다.

---

## 9. js-yaml vs yaml

| | `js-yaml` (3.x, gray-matter 내장) | `yaml` (2.x) |
|---|---|---|
| YAML 버전 | 1.1 위주 | 1.2 기본 (1.1 옵션) |
| API | `load`, `dump` | `parse`, `stringify`, `parseDocument`(주석 보존 AST) |
| `NO`/`yes` | 불리언 | 1.2에서는 문자열 |
| 에러 메시지 | 보통 | 상세(줄·열) |
| 이 프로젝트 | 프론트매터 | Bases 쿼리 블록 (`queryEngine.js`) |

```js
const yaml = require("yaml");

console.log(yaml.parse("a: NO\nb: 1.10\nc: [1, 2]"));   // { a: 'NO', b: 1.1, c: [1,2] }
console.log(yaml.stringify({ views: [{ type: "table", name: "목록" }] }));

// 에러 위치
try { yaml.parse("a: [1, 2"); } catch (e) { console.log(e.name, e.linePos?.[0]); }

// 주석을 보존한 편집
const doc = yaml.parseDocument("# 설정\nname: a # 이름\n");
doc.set("name", "b");
console.log(String(doc));   // 주석 유지
```

---

## 10. 사례 연구

**문제**: Obsidian은 표 안에서 위키링크의 `|`를 `\|`로 이스케이프합니다. 이 형태가 프론트매터에도 들어옵니다.

```yaml
---
related: "[[Page\|Alias]]"
---
```

YAML 큰따옴표 문자열에서 `\|`는 **정의되지 않은 이스케이프** → 파싱 에러 → 노트 하나 때문에 빌드 실패.

**해결** (`src/helpers/matterOptions.js`):

```js
const jsYamlForMatter = require(
  require.resolve("js-yaml", { paths: [require.resolve("gray-matter")] })   // gray-matter가 쓰는 바로 그 js-yaml
);

module.exports = {
  engines: {
    yaml: {
      parse: (str) => jsYamlForMatter.load(str.replace(/\\\|/g, "|")),       // 파싱 전에 \| → |
      stringify: (obj) => jsYamlForMatter.dump(obj),
    },
  },
};
```

정규식 `/\\\|/g` 해석: `\\` = 백슬래시 1개, `\|` = 파이프 문자 → “`\|` 두 글자”.

같은 처리가 Bases에도 있습니다: `yaml.parse(yamlContent.replace(/\\\|/g, "|"))`.

직접 재현:

```js
const yaml = require("js-yaml");          // npm i js-yaml@3
const src = 'related: "[[Page\\|Alias]]"';
try { yaml.load(src); } catch (e) { console.log("에러:", e.reason); }
console.log(yaml.load(src.replace(/\\\|/g, "|")));   // { related: '[[Page|Alias]]' }
```

> 💡 **설계 교훈**: 외부 도구(Obsidian)가 만든 데이터의 “방언”을 **입구에서 한 번 정규화**하고, 그 정규화 로직을 **한 모듈에서 공유**한다. 테스트(`__tests__/yamlEscape.test.js`)로 회귀를 막는다.

---

## 11. JSON 생성의 함정

템플릿 엔진으로 JSON을 만들면 문자열 이스케이프를 직접 신경 써야 합니다.

```njk
{# dg-search/templates/search-index.njk (요약) #}
[{% for post in collections.note | notHidden %}
{
  "title": {{ post.data.title | jsonify | safe }},
  "url":"{{ post.url }}",
  "content": {{ post.templateContent | link | stripForSearch | jsonify | safe }},
  "tags": [{% for tag in post.data.tags %}"{{tag|validJson}}"{% if not loop.last %},{% endif %}{% endfor %}]
}{% if not loop.last %},{% endif %}
{% endfor %}]
```

| 기법 | 이유 |
|---|---|
| `jsonify` (=`JSON.stringify`) | 따옴표·줄바꿈·유니코드를 자동 이스케이프하고 따옴표까지 붙여 줌 |
| `validJson` | 수동으로 `"..."` 안에 넣을 때 백슬래시를 `\\`로 |
| `loop.last`로 쉼표 제어 | JSON은 후행 쉼표 금지 |
| `safe` | Nunjucks의 HTML 자동 이스케이프(`"` → `&quot;`) 방지 |

> 💡 더 안전한 방법은 **JS에서 객체를 만들고 마지막에 한 번 `JSON.stringify`** 하는 것입니다. `graph.njk`는 그렇게 합니다: `{{ graph | jsonify | safe }}`. 6장에서 JS 템플릿(`.11ty.js`)으로 바꾸는 방법도 다룹니다.

---

## 12. 연습 문제

1. **(★)** 각주, 형광펜, 체크박스, mermaid, 접힌 warning 콜아웃을 모두 포함한 노트를 작성하고 `npm run dev`로 확인하세요.
2. **(★★)** 다음 YAML을 `js-yaml@3`과 `yaml@2`로 각각 파싱해 차이를 표로 정리하세요.
   ```yaml
   a: NO
   b: 1.10
   c: 12:30
   d: 2026-11-14
   e: ~
   ```
3. **(★★)** `src/site/notes` 전체 노트의 프론트매터를 읽어 태그별 노트 수를 내림차순 출력하세요(gray-matter + 2장 재귀 순회).
4. **(★★★)** 프론트매터 파싱에 실패하는 노트를 찾아 파일명과 에러 위치(줄)를 보고하는 “린터”를 작성하세요.
5. **(★★★)** `search-index.njk`를 JS로 다시 작성한다면? `notes` 배열을 받아 같은 JSON을 만드는 함수를 쓰세요.

### 정답 예시

```js
// 3
const fs = require("fs"), path = require("path"), matter = require("gray-matter");
const matterOptions = require("./src/helpers/matterOptions");
const counts = {};
for (const f of fs.readdirSync("src/site/notes", { recursive: true })) {
  if (!f.endsWith(".md")) continue;
  const { data } = matter(fs.readFileSync(path.join("src/site/notes", f), "utf8"), matterOptions);
  for (const t of [].concat(data.tags || [])) counts[t] = (counts[t] || 0) + 1;
}
console.table(Object.entries(counts).sort((a, b) => b[1] - a[1]));

// 5
function buildSearchIndex(notes) {
  return JSON.stringify(notes.filter(n => !n.data.hide).map(n => ({
    title: n.data.title || n.fileSlug,
    date: n.date,
    url: n.url,
    content: n.html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim(),
    tags: n.data.tags || [],
  })));
}
```

---

## 13. 체크리스트

- [ ] CommonMark/GFM 기본 문법과 이 프로젝트의 확장 문법을 쓸 수 있다
- [ ] Obsidian 문법이 “어느 단계에서” HTML이 되는지 안다 (publish / 필터 / 트랜스폼)
- [ ] JSON의 제약(주석·후행쉼표·undefined)과 `JSON.stringify` 동작을 안다
- [ ] YAML 1.1 vs 1.2 함정과 “의심스러우면 따옴표” 원칙을 안다
- [ ] gray-matter로 프론트매터를 읽고 쓰고 엔진을 교체할 수 있다
- [ ] 템플릿으로 JSON을 만들 때의 이스케이프 문제를 안다

← [4장](04_HTML_CSS_SCSS.md) · [6장. Eleventy →](06_Eleventy_정적사이트생성기.md)
