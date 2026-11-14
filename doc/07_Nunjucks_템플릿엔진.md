# 7장. Nunjucks 템플릿 엔진 — 레이아웃, 매크로, 그리고 스코프의 함정

> **난이도**: ★★ → ★★★★
> **선수 지식**: 1장, 4장
> **버전 기준**: nunjucks 3.2.4 (Eleventy 3 내장)
> **이 장을 마치면**: `note.njk`, `sidebar.njk`, `filetree.njk`, `pluginSlot.njk`를 읽고 수정할 수 있으며, include 스코프 누수 같은 고급 함정을 피한다.

---

## 목차

1. [Nunjucks란](#1-nunjucks란)
2. [독립 실행 환경 만들기](#2-독립-실행-환경)
3. [출력과 표현식](#3-출력과-표현식)
4. [필터](#4-필터)
5. [조건문과 테스트](#5-조건문과-테스트)
6. [반복문과 loop 변수](#6-반복문)
7. [변수 할당: set과 블록 set](#7-변수-할당)
8. [주석, raw, 공백 제어](#8-주석-raw-공백-제어)
9. [자동 이스케이프와 safe](#9-자동-이스케이프와-safe)
10. [템플릿 상속: extends와 block](#10-템플릿-상속)
11. [include와 스코프 공유](#11-include와-스코프-공유)
12. [macro와 import — 재귀 컴포넌트](#12-macro와-import)
13. [커스텀 필터·전역·확장](#13-커스텀-필터전역확장)
14. [고급: include 스코프 누수와 프레임 로컬 바인딩](#14-고급-스코프-누수)
15. [Nunjucks로 JSON/XML 만들기](#15-jsonxml-생성)
16. [이 프로젝트 템플릿 해부](#16-프로젝트-템플릿-해부)
17. [연습 문제](#17-연습-문제)
18. [체크리스트](#18-체크리스트)

---

## 1. Nunjucks란

Mozilla가 만든 JavaScript 템플릿 엔진으로, Python의 **Jinja2** 문법을 따릅니다.

| 구문 | 의미 |
|---|---|
| `{{ 표현식 }}` | 출력 |
| `{% 태그 %}` | 제어 (if, for, set, include, macro …) |
| `{# 주석 #}` | 출력되지 않는 주석 |

---

## 2. 독립 실행 환경

Eleventy 없이 Nunjucks만 실습하는 놀이터를 만듭니다.

```bash
mkdir njk-lab && cd njk-lab && npm init -y && npm i nunjucks
mkdir views
```

```js
// run.js
const nunjucks = require("nunjucks");
const env = nunjucks.configure("views", { autoescape: true, trimBlocks: false });

env.addFilter("upper2", s => String(s).toUpperCase());

console.log(env.renderString("안녕 {{ name | upper2 }}!", { name: "garden" }));
// 안녕 GARDEN!

// 파일 렌더
// console.log(env.render("page.njk", { title: "제목" }));
```

이 장의 예제는 `env.renderString(템플릿, 데이터)`로 실행해 보세요.

---

## 3. 출력과 표현식

```njk
{{ title }}
{{ note.data.title }}          {# 점 표기 #}
{{ note["dg-publish"] }}       {# 하이픈 키는 대괄호 #}
{{ graph.nodes[page.url] }}    {# 동적 키 #}
{{ 1 + 2 * 3 }} {{ 10 // 3 }} {{ 10 % 3 }} {{ 2 ** 10 }}
{{ "a" ~ "b" }}                {# 문자열 연결 → ab #}
{{ items.length }}             {# JS 속성 접근 가능 #}
{{ title or page.fileSlug }}   {# or / and / not #}
{{ "x" if cond else "y" }}     {# 인라인 if #}
{{ [1, 2, 3] }} {{ {a: 1} }}   {# 배열/객체 리터럴 #}
{{ user.name if user }}        
{{ fn(1, 2) }}                 {# 데이터의 함수 호출 #}
{{ "abc".toUpperCase() }}      {# JS 메서드 호출도 가능 #}
```

> ⚠️ 정의되지 않은 변수는 기본적으로 **빈 문자열**로 출력됩니다(에러 아님). 오타를 찾기 어려우므로 `throwOnUndefined: true` 옵션으로 디버깅할 수 있습니다.

---

## 4. 필터

`값 | 필터(인자)` — 왼쪽에서 오른쪽으로 체이닝.

| 내장 필터 | 예 | 결과 |
|---|---|---|
| `default(d)` / `d` | `{{ x | default("없음") }}` | undefined면 대체 |
| `length` | `{{ tags | length }}` | 길이 |
| `join(sep)` | `{{ tags | join(", ") }}` | |
| `first`, `last` | | |
| `lower`, `upper`, `capitalize`, `title` | | |
| `replace(a, b)` | | |
| `truncate(n)` | `{{ text | truncate(100) }}` | |
| `striptags` | HTML 태그 제거 | |
| `escape` / `e` | HTML 이스케이프 | |
| `safe` | 이스케이프 안 함 | |
| `dump(indent)` | `JSON.stringify` | 디버깅 필수 |
| `sort(reverse, caseSens, attr)` | `{{ notes | sort(attribute="data.title") }}` | |
| `reverse`, `batch(n)`, `groupby("attr")`, `selectattr("x")`, `rejectattr("x")` | | |
| `int`, `float`, `round`, `abs`, `sum` | | |
| `urlencode`, `indent`, `wordcount`, `trim` | | |

Eleventy가 추가하는 필터: `url`, `slugify`, `log`, `get*CollectionItem`, `inputPathToUrl` 등.

```njk
{{ content | hideDataview | taggify | link | resolveMdLinks | safe }}
{# 왼쪽부터 순서대로 적용, 마지막 safe 로 HTML 그대로 출력 #}

{{ meta.uiStrings.searchPreviewPlaceholder | default("Select a result to preview") }}
```

---

## 5. 조건문과 테스트

```njk
{% if settings.dgShowToc === true %}
  ...
{% elif settings.dgShowBacklinks %}
  ...
{% else %}
  ...
{% endif %}

{% if tag != 'gardenEntry' and tag != 'note' %}#{{ tag }}{% endif %}
{% if "afterContent" in slotName %}하단{% endif %}        {# in 연산자 #}
{% if contentClasses and "canvas-page" in contentClasses %}{% endif %}
{% if not meta.themeStyle %}기본 테마{% endif %}

{# 테스트(is) #}
{% if x is defined %}{% endif %}
{% if n is divisibleby(3) %}{% endif %}
{% if value is string %}{% endif %}
```

> 🔍 `===`/`!==`도 동작합니다. 이 프로젝트는 `settings.dgShowFileTree !== true`처럼 **엄격 비교**를 즐겨 씁니다. 설정 값이 `"true"` 문자열이나 `undefined`인 경우와 구분하기 위함입니다.

---

## 6. 반복문

```njk
{% for tag in tags %}
  <a class="tag">#{{ tag }}</a>
{% else %}
  태그 없음              {# 빈 배열일 때 #}
{% endfor %}

{# 객체 순회: key, value #}
{% for name, content in metatags %}
  <meta name="{{ name }}" content="{{ content }}">
{% endfor %}

{# 배열 언패킹 #}
{% for a, b in [[1, 2], [3, 4]] %}{{ a }}-{{ b }} {% endfor %}   {# → 1-2 3-4 #}
```

**loop 변수**

| 변수 | 의미 |
|---|---|
| `loop.index` / `loop.index0` | 1부터 / 0부터 |
| `loop.revindex` | 끝에서부터 |
| `loop.first` / `loop.last` | 첫/마지막 여부 |
| `loop.length` | 전체 길이 |

```njk
[{% for t in tags %}"{{ t }}"{% if not loop.last %},{% endif %}{% endfor %}]
{# → ["a","b","c"]  JSON 쉼표 처리 관용구 #}
```

> ⚠️ `break`/`continue`는 없습니다. 필터(`selectattr`, 커스텀 필터)로 미리 거르세요 → `collections.note | notHidden`.

---

## 7. 변수 할당

```njk
{% set slotName = "notes.footer" %}
{% set a, b = 1 %}                      {# 여러 변수 #}
{% set tocHtml = (content and (content | hideDataview | link | toc)) %}

{# 블록 set: 렌더 결과를 변수로 캡처 #}
{% set badge %}
  <span class="badge">{{ count }}</span>
{% endset %}
{{ badge | safe }}
```

> ⚠️ **for 루프 안의 set은 루프 밖으로 새지 않습니다**(루프마다 새 프레임). 누적이 필요하면 배열에 push하는 식으로 우회합니다:
> ```njk
> {% set ns = { count: 0 } %}   {# 객체는 참조라 내부 변경이 유지됨 #}
> ```

---

## 8. 주석, raw, 공백 제어

```njk
{# 이 주석은 출력되지 않습니다 #}

{% raw %}
  {{ 이것은 해석되지 않고 그대로 출력 }}
{% endraw %}

{%- if x -%}   {# 하이픈: 태그 앞/뒤 공백·줄바꿈 제거 #}
  내용
{%- endif -%}
```

> 🔍 `pluginSlot.njk`와 `pageheader.njk`의 `{%- for style in plugins.styles -%}` 처럼 하이픈을 쓰면 `<head>` 안에 빈 줄이 쌓이지 않습니다. JSON/XML 출력(`feed.njk`의 `{%- if note.url != "/" -%}`)에서는 공백이 결과물 품질에 직접 영향을 줍니다.

---

## 9. 자동 이스케이프와 safe

Eleventy의 Nunjucks는 `autoescape: true`가 기본입니다.

```js
env.renderString("{{ html }}", { html: "<b>굵게</b>" });        // &lt;b&gt;굵게&lt;/b&gt;
env.renderString("{{ html | safe }}", { html: "<b>굵게</b>" }); // <b>굵게</b>
```

| 상황 | 할 일 |
|---|---|
| 사용자/외부 입력을 HTML에 출력 | 그대로 `{{ x }}` (자동 이스케이프) |
| 우리가 만든 HTML(렌더된 마크다운) | `| safe` |
| HTML 속성 안 | 자동 이스케이프가 `"`도 처리 |
| `<script>` 안 JS 값 | `{{ x | dump | safe }}` (JSON으로) |

> 🔍 `filetree.njk`: `x-data="{isOpen: $persist(false).as({{currentPath | dump}})}"` — 경로 문자열을 JS 리터럴로 안전하게 넣기 위해 `dump`(JSON.stringify)를 사용. 자동 이스케이프가 `"`를 `&quot;`로 바꾸지만 HTML 속성 안이라 브라우저가 다시 `"`로 디코딩하므로 올바르게 동작합니다.
> ⚠️ `safe` 남용은 XSS의 원인입니다. 이 프로젝트에서 `safe`는 “빌드가 생성한 HTML”에만 씁니다.

---

## 10. 템플릿 상속

```njk
{# base.njk #}
<!DOCTYPE html>
<html>
<head><title>{% block title %}기본 제목{% endblock %}</title></head>
<body>
  <main>{% block content %}{% endblock %}</main>
  <footer>{% block footer %}© 2026{% endblock %}</footer>
</body>
</html>
```

```njk
{# note.njk #}
{% extends "base.njk" %}
{% block title %}{{ title }} | 정원{% endblock %}
{% block content %}
  <h1>{{ title }}</h1>
  {{ content | safe }}
{% endblock %}
{% block footer %}{{ super() }} — 노트 페이지{% endblock %}   {# 부모 내용 + 추가 #}
```

> 💡 Eleventy에서는 `extends`보다 **레이아웃 체이닝**(`layout:` 프론트매터)을 더 많이 씁니다. 이 프로젝트도 `extends` 대신 `include` + 레이아웃 방식을 씁니다. `extends`는 “블록 단위 오버라이드”가 필요할 때 유리합니다.

---

## 11. include와 스코프 공유

```njk
{% include "components/navbar.njk" %}
{% include imp %}                                   {# 변수로 경로 지정 (동적) #}
{% include "maybe.njk" ignore missing %}             {# 없어도 에러 없음 #}
```

**include된 템플릿은 포함한 쪽의 컨텍스트(변수)를 그대로 봅니다.**

```njk
{# layouts/note.njk #}
{% set slotName = "notes.footer" %}
{% include "components/pluginSlot.njk" %}   {# pluginSlot.njk 안에서 slotName 사용 가능 #}
```

> 🔍 이것이 이 프로젝트의 “인자 넘기기” 관용구입니다. Nunjucks의 `include`는 인자를 받지 않으므로(`with` 구문 없음), **`set`으로 변수를 만든 뒤 include**합니다.
> ```njk
> {% set regionName = "navigation" %}
> {% set regionFallback = "components/navbar.njk" %}
> {% include "components/pluginRegion.njk" %}
> ```

`dynamics` 패턴 — 폴더에 파일만 넣으면 자동 include:

```njk
{% for imp in dynamics.notes.footer %}
  {% include imp %}
{% endfor %}
```

---

## 12. macro와 import

macro는 **매개변수를 받는 템플릿 함수**입니다.

```njk
{% macro tag(name, cls="tag") %}
  <a class="{{ cls }}" data-content="#{{ name }}">#{{ name }}</a>
{% endmacro %}

{{ tag("rust") }}
{{ tag("ai", cls="tag highlight") }}    {# 키워드 인자 #}
```

다른 파일의 매크로 가져오기:

```njk
{% import "macros/ui.njk" as ui %}
{{ ui.tag("rust") }}
{% from "macros/ui.njk" import tag, badge %}
```

### 12.1 재귀 매크로 — 파일 트리

```njk
{% macro menuItem(name, node, depth, currentPath) %}
  {% if node.isNote %}
    <div class="notelink" style="padding-left: {{ depth }}em">
      <a href="{{ node.permalink }}">{{ node.name }}</a>
    </div>
  {% elif node.isFolder %}
    <details>
      <summary>{{ name }}</summary>
      {% for childName, child in node %}
        {{ menuItem(childName, child, depth + 1, currentPath + "/" + childName) }}
      {% endfor %}
    </details>
  {% endif %}
{% endmacro %}

{% for name, node in filetree %}
  {{ menuItem(name, node, 0, name) }}
{% endfor %}
```

```js
// 실행해 보기
const tree = {
  rust: { isFolder: true,
    "1장.md": { isNote: true, name: "1장", permalink: "/notes/1/" },
    adv: { isFolder: true, "T1.md": { isNote: true, name: "T1", permalink: "/notes/t1/" } } },
  "TOC.md": { isNote: true, name: "TOC", permalink: "/" },
};
console.log(env.renderString(TEMPLATE, { filetree: tree }));
```

> 🔍 `dg-filetree/templates/filetree.njk`의 `menuItem` 매크로가 이 구조입니다. 폴더 객체를 `{% for fileOrFolderName, child in fileOrFolder %}`로 순회하면 `isFolder: true` 속성도 순회 대상이 되지만, 값이 `true`(객체 아님)라서 `isNote`/`isFolder` 검사에서 걸러집니다. 의도적으로 단순화한 설계입니다.
> ⚠️ 매크로는 **자신만의 스코프**를 가집니다. 바깥 변수(예: `permalink`)는 보이지 않으므로 필요하면 인자로 넘기세요. 실제 코드에서 `active-note` 비교에 쓰는 `permalink`가 매크로 안에서 어떻게 해석되는지 직접 확인해 보세요(연습 문제 5).

---

## 13. 커스텀 필터·전역·확장

```js
const nunjucks = require("nunjucks");
const env = new nunjucks.Environment(new nunjucks.FileSystemLoader("views"), { autoescape: true });

env.addFilter("readingTime", (html, wpm = 200) =>
  Math.max(1, Math.round(String(html).replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length / wpm)));

env.addGlobal("now", () => new Date().toISOString());

// 비동기 필터: 콜백 방식
env.addFilter("delayUpper", (s, cb) => setTimeout(() => cb(null, s.toUpperCase()), 10), true);
env.renderString("{{ 'a' | delayUpper }}", {}, (err, out) => console.log(out)); // A
```

Eleventy에서는:

```js
eleventyConfig.addFilter("readingTime", fn);           // 모든 엔진 공용
eleventyConfig.addNunjucksFilter("onlyNjk", fn);       // Nunjucks 전용
eleventyConfig.addNunjucksAsyncFilter("af", (v, cb) => cb(null, v));
eleventyConfig.addNunjucksGlobal("siteYear", 2026);
eleventyConfig.addNunjucksTag(...);                    // 커스텀 태그 (확장)
```

### 13.1 커스텀 태그 (Extension) — 심화

```js
function CalloutExtension() {
  this.tags = ["callout"];
  this.parse = function (parser, nodes) {
    const tok = parser.nextToken();
    const args = parser.parseSignature(null, true);
    parser.advanceAfterBlockEnd(tok.value);
    const body = parser.parseUntilBlocks("endcallout");
    parser.advanceAfterBlockEnd();
    return new nodes.CallExtension(this, "run", args, [body]);
  };
  this.run = function (context, type, body) {
    return new nunjucks.runtime.SafeString(`<div class="callout" data-callout="${type}">${body()}</div>`);
  };
}
env.addExtension("Callout", new CalloutExtension());
console.log(env.renderString('{% callout "tip" %}안녕{% endcallout %}'));
```

> 이것은 Nunjucks의 **파서 API**를 직접 다루는 것입니다. 실무에서는 Eleventy의 `addPairedShortcode`가 같은 일을 훨씬 간단히 해 줍니다.

---

## 14. 고급: 스코프 누수

`pluginSlot.njk`의 주석은 Nunjucks의 미묘한 동작을 설명합니다.

```njk
{#
  pluginSettings is bound as a loop variable (frame-local) rather than via
  {% set %}: sets inside included templates leak into the includer's
  context in Nunjucks, which would let one plugin's binding clobber
  another's when slots render nested inside a plugin template.
#}
{%- if plugins and plugins.slots[slotName] -%}
  {%- for pluginSlotEntry in plugins.slots[slotName] -%}
    {%- for pluginSettings in [plugins.settings[pluginSlotEntry.pluginId]] -%}
      {% include pluginSlotEntry.file %}
    {%- endfor -%}
  {%- endfor -%}
{%- endif -%}
```

**실험해 보기**

```js
const nunjucks = require("nunjucks");
const fs = require("fs");
fs.mkdirSync("views", { recursive: true });
const env = new nunjucks.Environment(new nunjucks.FileSystemLoader("views"));

// (1) set 방식: include된 템플릿이 같은 이름을 다시 set 한다
fs.writeFileSync("views/child.njk", '{% set who = "child" %}child sees {{ who }}');
console.log(env.renderString('{% set who = "parent" %}{% include "child.njk" %} / parent sees {{ who }}'));
// nunjucks 3.2.4의 단순한 경우: "child sees child / parent sees parent"

// (2) for 트릭: 루프 변수는 루프 프레임에만 존재한다
fs.writeFileSync("views/c2.njk", "{{ ps }}");
console.log(env.renderString('{% for ps in ["inner"] %}{% include "c2.njk" %}{% endfor %}/[{{ ps }}]'));
// "inner/[]"  ← 루프 안 include는 ps를 보고, 루프 밖에는 ps가 남지 않는다
```

> 단순한 예에서는 (1)이 새지 않습니다. 하지만 Nunjucks의 `set`은 “현재 프레임이 최상위면 **컨텍스트**에 기록”하는 규칙이 있어, include·매크로·슬롯이 여러 겹 중첩되는 상황에서는 어느 프레임에 값이 기록될지 예측하기 어렵습니다. 이 프로젝트는 서로 모르는 서드파티 플러그인 템플릿이 중첩 렌더링되는 환경이라, **“set 대신 루프 변수”라는 방어적 설계**를 택하고 그 이유를 주석으로 남겼습니다.

**해결 기법**: `{% for x in [값] %}` — 원소 1개짜리 배열을 도는 루프는 **새 프레임**을 만들고 루프 변수는 그 프레임에만 존재합니다. 즉 “블록 스코프 `let`”을 흉내 내는 트릭입니다.

```njk
{% for pluginSettings in [plugins.settings["dg-timestamps"]] %}
  {% include "plugins/dg-timestamps/templates/header.njk" %}   {# 여기서 pluginSettings 사용 #}
{% endfor %}
{# 루프 밖에서는 pluginSettings가 사라짐 → 다른 플러그인의 설정과 섞이지 않음 #}
```

> 💡 **교훈**: 템플릿 엔진도 “언어”입니다. 스코프·프레임 규칙을 모르면 플러그인처럼 서로 모르는 코드가 섞일 때 버그가 납니다. 이 프로젝트는 그 버그를 테스트(`__tests__/pluginLoader.test.js`)와 주석으로 남겨 두었습니다.

---

## 15. JSON/XML 생성

```njk
---
permalink: /graph.json
eleventyExcludeFromCollections: true
---
{{ graph | jsonify | safe }}
```

```njk
---
permalink: /sitemap.xml
eleventyExcludeFromCollections: true
---
<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  {% for page in collections.all %}{% if not page.data.hide %}
  <url>
    <loc>{{ meta.siteBaseUrl }}{{ page.url | url }}</loc>
    <lastmod>{{ (page.data.updated or page.date) | dateToZulu }}</lastmod>
  </url>
  {% endif %}{% endfor %}
</urlset>
```

> ⚠️ `feed.njk`는 프론트매터를 `---json` 으로 시작해 **JSON 형식 프론트매터**를 씁니다. gray-matter가 지원하는 언어 지정 문법입니다.
> ⚠️ `sitemap.njk`의 `{% for page in collections.all %}`는 루프 변수 이름이 Eleventy의 `page`를 **가립니다(shadowing)**. 루프 안에서는 현재 페이지가 아니라 순회 중인 항목입니다. 혼동을 피하려면 `item` 같은 다른 이름을 쓰는 것이 좋습니다.

---

## 16. 프로젝트 템플릿 해부

### 16.1 `layouts/note.njk` 구조 요약

```njk
---
permalink: "notes/{{ page.fileSlug | slugify }}/"     ← 레이아웃 프론트매터: 기본 permalink
---
<html lang="{{ meta.mainLanguage }}" style="color-scheme: only {{ meta.baseTheme }}">
<head>
  {% include "components/pageheader.njk" %}
  {% set slotName = "common.head" %}{% include "components/pluginSlot.njk" %}
  {% set slotName = "notes.head" %}{% include "components/pluginSlot.njk" %}
  {% for imp in dynamics.common.head %}{% include imp %}{% endfor %}
</head>
<body class="theme-{{meta.baseTheme}} … {% if settings.dgShowFileTree !== true %}no-filetree{% endif %}">
  {% set regionName = "navigation" %}{% set regionFallback = "components/navbar.njk" %}
  {% include "components/pluginRegion.njk" %}
  <main class="content cm-s-obsidian {{contentClasses}}">
    <header> 제목 · 태그 · header 슬롯 </header>
    beforeContent 슬롯
    {{ content | hideDataview | taggify | link | resolveMdLinks | safe }}
    afterContent 슬롯
  </main>
  {% if 사이드바 필요 %}{% include "components/sidebar.njk" %}{% endif %}
  footer 슬롯 · 스크립트 include
</body>
</html>
```

**확장 지점 3중 구조**

| 방식 | 대상 | 특징 |
|---|---|---|
| `pluginSlot.njk` | 가든 플러그인 | 매니페스트 선언, 설정 바인딩 |
| `pluginRegion.njk` | 가든 플러그인(배타) | 1개만, 없으면 fallback |
| `dynamics.*` | 사용자 파일 | 폴더에 `.njk` 넣으면 끝 |

### 16.2 `sidebar.njk`의 TOC

```njk
{% set tocHtml = (content and (content | hideDataview | link | toc)) %}
{% if tocHtml %} <div class="toc">{{ tocHtml | safe }}</div> {% endif %}
```

`toc` 필터(eleventy-plugin-nesting-toc)는 HTML의 `h1~h6`에서 `id`를 읽어 중첩 목록을 만듭니다. 그래서 markdown-it 단계에서 **고유 id**를 붙이는 것(`namedHeadingsFilter`)이 중요합니다(8장).

### 16.3 `dg-timestamps/templates/header.njk` — 슬롯 이름으로 분기

```njk
{%- if pluginSettings.position == "both"
    or (pluginSettings.position == "bottom" and "afterContent" in slotName)
    or (pluginSettings.position != "bottom" and not ("afterContent" in slotName)) -%}
```

같은 템플릿을 `header`와 `afterContent` 두 슬롯에 등록하고, **공유 스코프의 `slotName`**으로 자기 위치를 판별합니다.

---

## 17. 연습 문제

1. **(★)** `{% for %}`와 `loop.last`로 `["a","b","c"]` → `a, b 그리고 c`를 출력하세요.
2. **(★★)** `macro`로 `callout(type, title)`을 만들고 `caller()`를 이용해 본문을 감싸세요.
   (힌트: `{% call callout("tip", "팁") %}본문{% endcall %}`)
3. **(★★)** `components/user/notes/afterContent/edit-link.njk`를 만들어 각 노트 하단에 “GitHub에서 보기” 링크를 표시하세요(`page.inputPath` 사용).
4. **(★★★)** 14절의 실험을 확장해 include → macro → include로 3단 중첩된 상황에서 `set`과 `for` 트릭의 동작을 비교하고 결과를 표로 정리하세요.
5. **(★★★)** `filetree.njk`의 `menuItem` 매크로 안에서 `permalink`가 무엇을 가리키는지 실험으로 확인하고, 안전하게 현재 페이지 URL을 비교하도록 매크로 인자를 추가하세요.
6. **(★★★★)** 13.1절 방식으로 `{% details "제목" %}…{% enddetails %}` 커스텀 태그를 만드세요.

### 정답 예시

```njk
{# 1 #}
{% for x in items %}{{ x }}{% if loop.revindex == 2 %} 그리고 {% elif not loop.last %}, {% endif %}{% endfor %}

{# 2 #}
{% macro callout(type, title) %}
<div class="callout" data-callout="{{ type }}">
  <div class="callout-title">{{ title }}</div>
  <div class="callout-content">{{ caller() }}</div>
</div>
{% endmacro %}
{% call callout("tip", "팁") %}<p>본문</p>{% endcall %}

{# 3: src/site/_includes/components/user/notes/afterContent/edit-link.njk #}
<p class="edit-link">
  <a href="https://github.com/Gundal0/Gundal0.github.io/blob/main/{{ page.inputPath | replace('./', '') }}" target="_blank">GitHub에서 보기</a>
</p>
```

---

## 18. 체크리스트

- [ ] `{{ }}`, `{% %}`, `{# #}`와 공백 제어 `-`를 구분한다
- [ ] `loop.*` 변수와 `for … else`를 쓸 수 있다
- [ ] 자동 이스케이프와 `safe`, `dump`의 사용처를 안다
- [ ] `set` + `include`로 인자를 전달하는 관용구를 이해한다
- [ ] macro의 독립 스코프와 재귀 매크로를 쓸 수 있다
- [ ] include 스코프 누수와 단일 원소 for 트릭을 설명할 수 있다
- [ ] Nunjucks로 JSON/XML을 만들 때의 위험을 안다

**더 읽을거리**: https://mozilla.github.io/nunjucks/templating.html · https://www.11ty.dev/docs/languages/nunjucks/

← [6장](06_Eleventy_정적사이트생성기.md) · [8장. markdown-it →](08_markdown-it_파서와_플러그인.md)
