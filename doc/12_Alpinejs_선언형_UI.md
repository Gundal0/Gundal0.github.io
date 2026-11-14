# 12장. Alpine.js — HTML 속성으로 만드는 선언형 UI

> **난이도**: ★★ → ★★★
> **선수 지식**: 1장(객체, this, 화살표 함수), 4장(HTML)
> **버전 기준**: Alpine.js 3.11 + @alpinejs/persist (CDN)
> **이 장을 마치면**: 파일 트리·그래프 토글에 쓰인 Alpine 코드를 이해하고, 빌드 도구 없이 상태를 가진 UI 컴포넌트를 만든다. 반응성(reactivity)의 원리를 직접 구현해 본다.

---

## 목차

1. [Alpine.js의 위치](#1-alpinejs의-위치)
2. [설치와 초기화 순서](#2-설치와-초기화)
3. [x-data와 반응형 상태](#3-x-data)
4. [표시와 바인딩: x-show, x-if, x-bind, x-text, x-html](#4-표시와-바인딩)
5. [이벤트: x-on과 수식어](#5-이벤트)
6. [반복과 폼: x-for, x-model](#6-반복과-폼)
7. [x-init, $watch, $nextTick, $refs, $el](#7-라이프사이클과-매직)
8. [$persist — localStorage에 상태 저장](#8-persist)
9. [Alpine.data와 Alpine.store — 재사용과 전역 상태](#9-재사용과-전역-상태)
10. [이 프로젝트의 Alpine 코드 해부](#10-프로젝트-코드-해부)
11. [반응성 원리: Proxy로 미니 Alpine 만들기](#11-반응성-원리)
12. [Alpine vs 바닐라 JS vs React](#12-비교)
13. [연습 문제](#13-연습-문제)
14. [체크리스트](#14-체크리스트)

---

## 1. Alpine.js의 위치

정적 사이트(Eleventy가 만든 HTML)에 **약간의 상호작용**만 필요할 때:

- React/Vue: 빌드 도구, 컴포넌트 트리, 하이드레이션 → 과함
- 바닐라 JS: `querySelector` + 이벤트 + 상태 동기화 코드가 쌓임
- **Alpine**: HTML 속성에 상태와 동작을 선언. 약 15KB, 빌드 불필요

> 🔍 이 프로젝트는 서버에서 HTML 구조를 다 만들어 두고, Alpine은 **열림/닫힘, 모바일/데스크톱 전환, 그래프 깊이** 같은 UI 상태만 담당합니다.

---

## 2. 설치와 초기화

```html
<!-- 플러그인은 반드시 Alpine 본체보다 먼저 로드 -->
<script defer src="https://cdn.jsdelivr.net/npm/@alpinejs/persist@3.x.x/dist/cdn.min.js"></script>
<script defer src="https://cdn.jsdelivr.net/npm/alpinejs@3.x.x/dist/cdn.min.js"></script>
```

> 🔍 `pageheader.njk`도 `persist` → `alpinejs` 순서, 둘 다 `defer`입니다. `defer` 스크립트는 문서 파싱 후 **선언 순서대로** 실행되므로, persist가 `alpine:init` 이벤트에 자신을 등록한 뒤 Alpine이 시작합니다.

초기화 순서:

```
HTML 파싱 → defer 스크립트 실행(persist, alpine) → 'alpine:init' 이벤트 → DOM 스캔(x-data 찾기) → 'alpine:initialized'
```

```html
<script>
  document.addEventListener("alpine:init", () => {
    Alpine.data("counter", () => ({ n: 0 }));   // 여기서 컴포넌트·스토어 등록
  });
</script>
```

---

## 3. x-data

`x-data`가 붙은 요소가 **컴포넌트의 루트**이고, 그 객체가 반응형 상태가 됩니다.

```html
<div x-data="{ open: false, count: 0, get label() { return this.open ? '닫기' : '열기'; } }">
  <button @click="open = !open; count++" x-text="label"></button>
  <span x-text="`토글 ${count}회`"></span>
  <div x-show="open">숨겨진 내용</div>
</div>
```

- 상태가 바뀌면 그 상태를 **읽은** 바인딩만 자동 갱신
- 중첩 `x-data`는 바깥 상태를 **상속**해서 읽을 수 있음(스코프 체인)
- getter(`get label()`)는 계산된 속성

```html
<div x-data="{ theme: 'dark' }">
  <div x-data="{ open: true }">
    <p x-text="theme + ' / ' + open"></p>   <!-- 바깥 theme 접근 가능 -->
  </div>
</div>
```

---

## 4. 표시와 바인딩

| 디렉티브 | 역할 | 예 |
|---|---|---|
| `x-show="expr"` | `display:none` 토글 (DOM 유지) | 폴더 내용 |
| `x-if` (`<template>` 필수) | DOM 추가/제거 | 무거운 그래프 |
| `x-text="expr"` | textContent | 안전 |
| `x-html="expr"` | innerHTML | XSS 주의 |
| `x-bind:attr` / `:attr` | 속성 바인딩 | `:class`, `:href` |
| `x-cloak` | 초기화 전 숨김 (CSS `[x-cloak]{display:none}` 필요) | 깜빡임 방지 |
| `x-transition` | 표시 전환 애니메이션 | |

```html
<div x-data="{ active: true, size: 3 }">
  <a :class="{ 'active-note': active, 'dim': !active }" :href="'/notes/' + size">링크</a>
  <div :style="{ fontSize: size + 'px' }"></div>
  <template x-if="active"><canvas id="graph"></canvas></template>
  <div x-show="active" x-transition.duration.200ms>부드럽게</div>
</div>
```

> 🔍 `filetree.njk`의 `<div x-show="isOpen" style="display:none">` — **서버 렌더 시 `style="display:none"`을 미리 넣는** 이유: Alpine이 초기화되기 전 잠깐 모든 폴더가 펼쳐져 보이는 깜빡임(FOUC)을 막습니다. `x-cloak`과 같은 목적의 다른 기법입니다.

---

## 5. 이벤트

```html
<div x-data="{ q: '' }">
  <input @keydown.enter="search(q)" @keydown.escape="q = ''" x-model="q">
  <button @click.prevent="submit()">전송</button>
  <div @click.outside="open = false">드롭다운</div>
  <div @click.stop="toggle()">부모로 버블링 안 됨</div>
  <div @resize.window="w = window.innerWidth"></div>
  <div @keydown.ctrl.k.window.prevent="openSearch()"></div>
  <input @input.debounce.300ms="fetchResults()">
</div>
```

| 수식어 | 의미 |
|---|---|
| `.prevent` / `.stop` | `preventDefault()` / `stopPropagation()` |
| `.outside` | 요소 바깥 클릭 |
| `.window` / `.document` | 전역 리스너 |
| `.once` | 한 번만 |
| `.debounce` / `.throttle` | 빈도 제한 |
| `.self` | 이벤트 대상이 자기 자신일 때만 |
| 키: `.enter .escape .ctrl.k .shift` | 키 조합 |

> 🔍 파일 트리 폴더는 `@click.stop="isOpen=!isOpen"` — 폴더 안에 폴더가 중첩되어 있으므로 `.stop`이 없으면 안쪽 폴더 클릭이 **바깥 폴더까지 토글**합니다. 노트 링크 div에도 `@click.stop`이 있어 링크 클릭이 폴더를 닫지 않습니다.

---

## 6. 반복과 폼

```html
<div x-data="{ notes: ['Rust', 'Tauri', 'MCP'], filter: '' }">
  <input x-model="filter" placeholder="필터">
  <ul>
    <template x-for="(note, i) in notes.filter(n => n.toLowerCase().includes(filter.toLowerCase()))" :key="note">
      <li x-text="`${i + 1}. ${note}`"></li>
    </template>
  </ul>
  <select x-model.number="depth"><option>1</option><option>2</option></select>
  <input type="checkbox" x-model="showFull">
</div>
```

- `x-for`는 `<template>` 안에, 자식은 **하나의 루트 요소**
- `:key`로 재정렬 시 DOM 재사용
- `x-model` 수식어: `.number`, `.lazy`(change 시), `.debounce`

---

## 7. 라이프사이클과 매직

```html
<div x-data="{ width: 0, depth: 1 }"
     x-init="width = window.innerWidth; $watch('depth', (v, old) => console.log(old, '→', v))">
  <button x-ref="btn" @click="depth++; $nextTick(() => console.log($refs.btn.offsetWidth))">깊이 +1</button>
  <span x-text="$el.tagName"></span>
  <button @click="$dispatch('graph-depth', { depth })">이벤트 발송</button>
</div>
<div @graph-depth.window="console.log('받음', $event.detail.depth)"></div>
```

| 매직 | 의미 |
|---|---|
| `$el` | 현재 요소 |
| `$refs.name` | `x-ref`로 표시한 요소 |
| `$watch(prop, cb)` | 상태 변화 감시 |
| `$nextTick(cb)` | DOM 갱신 후 실행 |
| `$dispatch(name, detail)` | CustomEvent 발생 (버블링) |
| `$store` | 전역 스토어 |
| `$persist(v)` | 영속 상태 (플러그인) |
| `$data` | 현재 스코프 데이터 |

---

## 8. $persist

```html
<div x-data="{ sidebarOpen: $persist(true) }">        <!-- 키: _x_sidebarOpen -->
<div x-data="{ count: $persist(0).as('visit-count') }"> <!-- 키 지정 -->
<div x-data="{ s: $persist('').using(sessionStorage) }">
```

새로고침·페이지 이동 후에도 값이 유지됩니다(같은 출처의 `localStorage`).

> 🔍 **프로젝트 핵심 패턴** — 폴더별 열림 상태를 경로를 키로 저장:
> ```njk
> <div class="folder inner-folder"
>      x-data="{isOpen: $persist(false).as({{currentPath | dump}})}"
>      @click.stop="isOpen=!isOpen">
> ```
> 렌더 결과 예: `x-data="{isOpen: $persist(false).as(&quot;programming/rust&quot;)}"` → 브라우저는 속성값을 디코딩해 `$persist(false).as("programming/rust")`로 평가. 다른 노트로 이동해도 펼쳐 둔 폴더가 그대로 유지되는 UX가 이 한 줄로 구현됩니다.
> ⚠️ 키에 접두사가 없어 다른 기능의 localStorage 키와 충돌할 수 있습니다. 개선한다면 `.as("dg-folder:" + path)`.

---

## 9. 재사용과 전역 상태

### 9.1 Alpine.data — 재사용 컴포넌트

```html
<script>
document.addEventListener("alpine:init", () => {
  Alpine.data("responsive", (breakpoint = 1000) => ({
    isDesktop: window.innerWidth >= breakpoint,
    showFilesMobile: false,
    init() {                                  // 자동 호출
      this.onResize = () => (this.isDesktop = window.innerWidth >= breakpoint);
      window.addEventListener("resize", this.onResize);
    },
    destroy() { window.removeEventListener("resize", this.onResize); },
    toggle() { this.showFilesMobile = !this.showFilesMobile; },
  }));
});
</script>

<nav x-data="responsive(1000)">
  <button x-show="!isDesktop" @click="toggle()">☰</button>
  <div x-show="isDesktop || showFilesMobile">파일 트리</div>
</nav>
```

### 9.2 Alpine.store — 전역 상태

```html
<script>
document.addEventListener("alpine:init", () => {
  Alpine.store("search", { open: false, toggle() { this.open = !this.open; } });
});
</script>
<button @click="$store.search.toggle()">검색</button>
<div x-show="$store.search.open">검색창</div>
```

> 💡 검색처럼 **여러 위치의 버튼**(navbar, 파일 트리)이 같은 상태를 바꿔야 하면 store가 적합합니다. 이 프로젝트는 검색을 바닐라 JS 전역 함수 `window.toggleSearch`로 구현했습니다(14장) — 두 방식을 비교해 보세요.

---

## 10. 프로젝트 코드 해부

### 10.1 파일 트리 반응형 래퍼 (`dg-filetree/templates/filetree.njk`)

```html
<div x-init="isDesktop = (window.innerWidth>=1000) ? true: false;"
     x-on:resize.window="isDesktop = (window.innerWidth>=1000) ? true : false;"
     x-data="{isDesktop: true, showFilesMobile: false}">
  ...
</div>
```

| 부분 | 동작 |
|---|---|
| `x-data` | 초기값 `isDesktop: true` (서버 렌더 기본은 데스크톱) |
| `x-init` | 실제 창 너비로 보정 |
| `@resize.window` | 창 크기 바뀔 때마다 재계산 |

개선 제안: `x-init`과 `@resize` 식이 중복 → `Alpine.data`로 추출(9.1)하거나 `matchMedia("(min-width:1000px)")`의 `change` 이벤트 사용(리사이즈마다 실행되지 않아 효율적).

### 10.2 그래프 컴포넌트 (`graphScript.njk`)

```html
<div id="graph-component" class="graph" x-data="{ showFullGraph: false, graphDepth: 1 }">
  <!-- 전체 그래프 토글 버튼, 깊이 선택 UI -->
</div>
```

그래프 렌더링 자체(D3 + Pixi, 13장)는 일반 ES 모듈 스크립트이고, Alpine은 **UI 상태(전체/로컬, 깊이)**만 들고 있습니다. 상태 변화를 렌더링 코드가 알아야 하므로 `$watch`나 커스텀 이벤트로 연결합니다(연습 문제 4).

### 10.3 재귀 매크로 + Alpine

Nunjucks 매크로가 **서버에서 폴더 트리 HTML을 재귀로 생성**하고(7장 12.1), 각 폴더 div마다 독립 `x-data`가 붙어 **클라이언트에서 각자 열림 상태를 관리**합니다. 서버 렌더링 + 국소 상태라는 “섬(islands) 아키텍처”의 소박한 형태입니다.

---

## 11. 반응성 원리

Alpine(내부적으로 `@vue/reactivity`)의 핵심은 **Proxy로 읽기를 추적하고 쓰기에서 재실행**하는 것입니다. 50줄로 흉내 냅니다.

```html
<!-- mini-alpine.html -->
<div x-data="{ open: false, count: 0 }">
  <button x-on:click="open = !open; count++">토글</button>
  <span x-text="'열림: ' + open + ', 횟수: ' + count"></span>
  <p x-show="open">보이는 내용</p>
</div>

<script>
let activeEffect = null;
const deps = new WeakMap();                    // target → (key → Set<effect>)

function reactive(obj) {
  return new Proxy(obj, {
    get(target, key) {
      if (activeEffect) {                       // ① 읽기 추적
        if (!deps.has(target)) deps.set(target, new Map());
        const m = deps.get(target);
        if (!m.has(key)) m.set(key, new Set());
        m.get(key).add(activeEffect);
      }
      return target[key];
    },
    set(target, key, value) {
      target[key] = value;
      deps.get(target)?.get(key)?.forEach(fn => fn());   // ② 쓰기 시 재실행
      return true;
    },
  });
}

function effect(fn) {
  const run = () => { activeEffect = run; try { fn(); } finally { activeEffect = null; } };
  run();
}

// 표현식 평가: with 문으로 상태를 스코프로 (Alpine도 개념적으로 비슷하게 Function 생성자를 씀)
const evaluate = (state, expr) => new Function("$data", `with ($data) { return (${expr}); }`)(state);
const execute  = (state, stmt) => new Function("$data", `with ($data) { ${stmt} }`)(state);

document.querySelectorAll("[x-data]").forEach(root => {
  const state = reactive(evaluate({}, root.getAttribute("x-data")));
  root.querySelectorAll("*").forEach(el => {
    for (const { name, value } of [...el.attributes]) {
      if (name === "x-text") effect(() => { el.textContent = evaluate(state, value); });
      if (name === "x-show") effect(() => { el.style.display = evaluate(state, value) ? "" : "none"; });
      if (name.startsWith("x-on:")) el.addEventListener(name.slice(5), () => execute(state, value));
    }
  });
});
</script>
```

브라우저로 열어 버튼을 눌러 보세요. `x-text`의 effect는 처음 실행될 때 `open`과 `count`를 **읽었기 때문에** 두 키에 등록되고, 클릭으로 값이 바뀌면 자동으로 다시 실행됩니다.

> ⚠️ 10장과 대조해 보세요: Alpine은 **신뢰된 HTML 속성**(사이트 작성자가 쓴 코드)을 `new Function`으로 실행합니다. 그래서 Alpine 속성 안에 **사용자 입력을 넣으면 안 됩니다**. 10장의 Bases 엔진은 노트 데이터(덜 신뢰)를 다루기에 화이트리스트 평가기를 썼습니다. 같은 “식 평가” 문제라도 **입력의 신뢰 수준**에 따라 다른 설계를 택합니다. 엄격한 CSP 환경에서는 Alpine의 CSP 빌드(`@alpinejs/csp`)를 써야 합니다.

---

## 12. 비교

같은 “폴더 토글”을 세 가지 방식으로:

```html
<!-- 바닐라 -->
<div class="folder"><span class="name">rust</span><div class="children" hidden>...</div></div>
<script>
document.querySelectorAll(".folder > .name").forEach(n =>
  n.addEventListener("click", e => { e.stopPropagation(); n.nextElementSibling.hidden ^= true; }));
</script>

<!-- Alpine -->
<div x-data="{ open: false }" @click.stop="open = !open">rust<div x-show="open">...</div></div>
```

```jsx
// React
function Folder({ name, children }) {
  const [open, setOpen] = useState(false);
  return <div onClick={e => { e.stopPropagation(); setOpen(!open); }}>{name}{open && children}</div>;
}
```

| | 바닐라 | Alpine | React |
|---|---|---|---|
| 빌드 | ✗ | ✗ | ✓ |
| 상태-뷰 동기화 | 수동 | 자동 | 자동 |
| 서버 HTML과 결합 | 좋음 | **아주 좋음** | 하이드레이션 필요 |
| 대규모 앱 | 어려움 | 어려움 | 좋음 |
| 크기 | 0 | ~15KB | ~45KB+ |

> <details> 태그만으로도 접기는 가능합니다 — 다만 상태 영속화(`$persist`)나 모바일/데스크톱 분기가 필요해지면 Alpine이 빛납니다.

---

## 13. 연습 문제

1. **(★)** “맨 위로” 플로팅 버튼: 스크롤이 300px 넘으면 보이고(`@scroll.window`), 클릭하면 부드럽게 위로.
2. **(★★)** 다크/라이트 토글: `$persist`로 저장, `document.body.classList`의 `theme-dark`/`theme-light`를 전환.
3. **(★★)** 10.1의 반응형 래퍼를 `Alpine.data("responsive")`와 `matchMedia`로 리팩터링하세요.
4. **(★★★)** 그래프 깊이 선택(`graphDepth`)이 바뀌면 `$dispatch("graph-depth-change", {depth})`로 이벤트를 보내고, 그래프 모듈 스크립트가 `window.addEventListener`로 받아 다시 그리도록 연결하세요.
5. **(★★★)** 11절 미니 Alpine에 `x-model`(input ↔ 상태 양방향)을 추가하세요.

### 정답 예시

```html
<!-- 1 -->
<button x-data="{ show: false }" @scroll.window="show = window.scrollY > 300" x-show="show" x-transition
        @click="window.scrollTo({ top: 0, behavior: 'smooth' })" style="position:fixed;right:16px;bottom:16px">↑</button>

<!-- 2 -->
<button x-data="{ dark: $persist(true).as('dg-theme-dark') }"
        x-init="$watch('dark', v => { document.body.classList.toggle('theme-dark', v); document.body.classList.toggle('theme-light', !v); }); document.body.classList.toggle('theme-dark', dark); document.body.classList.toggle('theme-light', !dark)"
        @click="dark = !dark" x-text="dark ? '🌙' : '☀️'"></button>
```

```js
// 5: 미니 Alpine에 추가
if (name === "x-model") {
  effect(() => { el.value = evaluate(state, value); });
  el.addEventListener("input", () => { state[value] = el.value; });
}
```

---

## 14. 체크리스트

- [ ] 플러그인 → 본체 로드 순서와 `defer`의 의미를 안다
- [ ] `x-data` 스코프 상속과 getter 계산 속성을 쓸 수 있다
- [ ] `x-show`와 `x-if`의 차이, FOUC 방지 기법을 안다
- [ ] `.stop`, `.outside`, `.window`, `.debounce` 수식어를 적절히 쓴다
- [ ] `$persist(...).as(key)`로 경로별 상태를 저장할 수 있다
- [ ] `Alpine.data`/`Alpine.store`로 재사용·전역 상태를 만든다
- [ ] Proxy 기반 반응성 원리를 설명하고 구현할 수 있다
- [ ] Alpine 표현식에 사용자 입력을 넣으면 안 되는 이유를 안다

**더 읽을거리**: https://alpinejs.dev/start-here · @vue/reactivity 소스 · Alpine CSP build 문서

← [11장](11_Vitest_테스트_주도_개발.md) · [13장. D3·PixiJS 그래프 시각화 →](13_D3_PixiJS_그래프_시각화.md)
