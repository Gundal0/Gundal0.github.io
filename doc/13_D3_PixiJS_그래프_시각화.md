# 13장. D3 + PixiJS 그래프 시각화 — 힘 기반 레이아웃과 WebGL 렌더링

> **난이도**: ★★★ → ★★★★★
> **선수 지식**: 1장(비동기, Set/Map), 4장(import map), 12장
> **버전 기준**: d3-force 3, d3-selection 3, d3-zoom 3, d3-drag 3, PixiJS 7.4
> **이 장을 마치면**: 이 프로젝트의 `graphScript.njk`(약 550줄)를 이해하고, 그래프 데이터 → BFS 로컬 그래프 → 힘 시뮬레이션 → WebGL 렌더링 → 줌/드래그/호버 상호작용까지 갖춘 지식 그래프 뷰어를 직접 만든다.

---

## 목차

1. [그래프 이론 기초](#1-그래프-이론-기초)
2. [graph.json 데이터 구조](#2-graphjson)
3. [로컬 그래프: BFS와 “다리” 문제](#3-로컬-그래프-bfs)
4. [d3-force: 물리 시뮬레이션](#4-d3-force)
5. [SVG로 먼저 그려 보기 (d3-selection)](#5-svg로-그리기)
6. [왜 PixiJS(WebGL)인가](#6-왜-pixijs인가)
7. [PixiJS 기본: Application, Container, Graphics, Text](#7-pixijs-기본)
8. [D3 시뮬레이션 + Pixi 렌더 루프 결합](#8-d3--pixi-결합)
9. [d3-zoom: 확대·이동](#9-d3-zoom)
10. [d3-drag: 노드 끌기와 클릭 구분](#10-d3-drag)
11. [호버 하이라이트와 부드러운 전환](#11-호버-하이라이트)
12. [CSS 변수 색을 WebGL 색으로](#12-css-색-변환)
13. [성능과 메모리](#13-성능과-메모리)
14. [종합: 미니 지식 그래프 뷰어](#14-종합)
15. [연습 문제](#15-연습-문제)
16. [체크리스트](#16-체크리스트)

---

## 1. 그래프 이론 기초

| 용어 | 의미 | 디지털 가든에서 |
|---|---|---|
| 노드(정점) | 대상 | 노트 |
| 엣지(간선) | 관계 | 링크 |
| 방향 그래프 | A→B ≠ B→A | outBound / backLinks |
| 차수(degree) | 연결 수 | 노드 크기 = `2 + √degree` |
| 이웃 | 직접 연결된 노드 | neighbors |
| 거리(hop) | 최단 경로 길이 | 로컬 그래프 깊이 |
| 연결 요소 | 서로 도달 가능한 무리 | 주제 클러스터 |

**표현 방식**

```js
// 간선 목록 (graph.json의 links)
const links = [{ source: 0, target: 1 }, { source: 1, target: 2 }];

// 인접 리스트 (탐색에 유리)
const adj = { 0: new Set([1]), 1: new Set([0, 2]), 2: new Set([1]) };
```

---

## 2. graph.json

6장의 `computeGraph`가 만들어 `/graph.json`으로 출력합니다.

```jsonc
{
  "homeAlias": "/",
  "nodes": {
    "/": { "id": 0, "title": "TOC", "url": "/", "group": "none", "home": true,
           "outBound": ["/notes/rust-1/"], "neighbors": ["/notes/rust-1/"], "backLinks": [],
           "size": 1, "hide": false, "private": false, "noteIcon": "" },
    "/notes/rust-1/": { "id": 1, "title": "1장", "group": "Rust_Master", ... }
  },
  "links": [{ "source": 0, "target": 1 }]
}
```

- `nodes`는 **URL → 노드** 객체(맵), `links`는 **id 기반** 간선 배열
- `group`은 상위 폴더명(색 구분용)
- `hide`가 true면 렌더하지 않음

```js
const graphData = await fetch("/graph.json").then(r => r.json());
```

---

## 3. 로컬 그래프 BFS

현재 노트에서 **깊이 d 이내**의 노드만 보여 줍니다. 너비 우선 탐색(BFS)이 정확히 이것입니다.

```js
function localGraph(graph, currentUrl, depth = 1) {
  const nodes = graph.nodes;
  const current = nodes[currentUrl] || Object.values(nodes).find(n => n.home);
  if (!current) return null;

  const hidden = new Set(Object.values(nodes).filter(n => n.hide).map(n => n.id));
  const canBridge = id => id === current.id || !hidden.has(id);    // ★ 숨긴 노드는 통과 불가

  // 무방향 인접 리스트
  const adj = {};
  for (const { source: s, target: t } of graph.links) {
    if (!canBridge(s) || !canBridge(t)) continue;
    (adj[s] ||= new Set()).add(t);
    (adj[t] ||= new Set()).add(s);
  }

  // BFS: frontier(현재 층)를 한 단계씩 확장
  const visited = new Set([current.id]);
  let frontier = new Set([current.id]);
  for (let i = 0; i < depth && frontier.size; i++) {
    const next = new Set();
    for (const id of frontier) for (const nb of adj[id] || []) {
      if (!visited.has(nb)) { visited.add(nb); next.add(nb); }
    }
    frontier = next;
  }

  const outNodes = Object.values(nodes).filter(n => !n.hide && visited.has(n.id));
  const ids = new Set(outNodes.map(n => n.id));
  return { nodes: outNodes, links: graph.links.filter(l => ids.has(l.source) && ids.has(l.target)) };
}
```

**“다리(bridge)” 문제** — 프로젝트 주석 요약:

> 숨긴 노드(홈, 목차 허브)는 수많은 노트와 연결됩니다. BFS가 이런 노드를 **경유**하면 서로 무관한 노트들이 2-hop 거리로 묶이고, 정작 허브는 숨겨져 렌더되지 않으니 “경로 없이 떠 있는” 노드가 생깁니다. 그래서 숨긴 노드는 **도착점은 될 수 있어도 통과점은 될 수 없게** 했습니다(단, 현재 노드 자신은 예외).

```
       [TOC(hidden)]
       /    |     \
   Rust1  Claude1  Story1      ← depth 2에서 Rust1 → TOC → Claude1 로 엉뚱하게 연결되는 것을 차단
```

> 💡 시간 복잡도 O(V + E). 프로젝트 코드의 `ids.indexOf(...)`는 배열 탐색이라 O(V·E)가 되는데, 위처럼 `Set`을 쓰면 O(E)입니다 — 작은 개선 포인트(연습 문제 2).

---

## 4. d3-force

노드를 **입자**, 링크를 **스프링**으로 보고 힘을 반복 적용해 보기 좋은 배치를 찾습니다.

```js
import { forceSimulation, forceManyBody, forceCenter, forceLink, forceCollide, forceRadial } from "d3-force";

const nodes = [{ id: 0 }, { id: 1 }, { id: 2 }];
const links = [{ source: 0, target: 1 }, { source: 1, target: 2 }];

const sim = forceSimulation(nodes)
  .force("charge",  forceManyBody().strength(-60))                     // 노드끼리 밀어냄(음수)
  .force("center",  forceCenter(200, 150).strength(0.5))               // 무게중심을 화면 중앙으로
  .force("link",    forceLink(links).id(d => d.id).distance(40))       // 연결된 노드는 일정 거리
  .force("collide", forceCollide(d => 6).iterations(3))                // 겹침 방지
  .force("radial",  forceRadial(120, 200, 150).strength(0.05))         // 원형으로 살짝 모음
  .on("tick", () => {
    // 매 프레임 nodes[i].x, .y 가 갱신됨 → 여기서 그린다
  })
  .on("end", () => console.log("안정화"));
```

| 힘 | 효과 | 주요 파라미터 |
|---|---|---|
| `forceManyBody` | 전하(쿨롱) — 음수면 척력 | `strength`, `distanceMax` |
| `forceLink` | 스프링 | `distance`, `strength`, `id` 접근자 |
| `forceCenter` | 평균 위치를 중심으로 이동 | `x, y`, `strength` |
| `forceCollide` | 반지름 기반 충돌 | `radius`, `iterations` |
| `forceRadial` | 특정 반지름 원으로 끌어당김 | `radius`, `strength` |
| `forceX/forceY` | 축 방향 끌기 | |

**시뮬레이션 수명: alpha**

```
alpha(“온도”) 1 → 매 tick마다 alphaDecay로 감소 → alphaMin(0.001) 아래면 정지
드래그 시작: sim.alphaTarget(0.3~1).restart()   ← 다시 데움
드래그 끝:   sim.alphaTarget(0)                  ← 서서히 식음
```

`forceLink(links).id(d => d.id)`를 지정하면 `source/target`이 **숫자 id에서 노드 객체 참조로 치환**됩니다(시뮬레이션이 links 배열을 변경). 그래서 프로젝트의 `buildDegreeMap`은 두 경우를 모두 처리합니다:

```js
const sid = typeof l.source === "object" ? l.source.id : l.source;
```

---

## 5. SVG로 그리기

노드가 수백 개 이하이면 SVG + d3-selection이 가장 쉽습니다(개념 학습용).

```html
<!-- svg-graph.html : 로컬 서버(npx serve)로 열기 -->
<svg id="g" width="400" height="300" style="background:#202020"></svg>
<script type="importmap">
{ "imports": {
  "d3-force": "https://cdn.jsdelivr.net/npm/d3-force@3/+esm",
  "d3-selection": "https://cdn.jsdelivr.net/npm/d3-selection@3/+esm"
} }
</script>
<script type="module">
import { forceSimulation, forceManyBody, forceLink, forceCenter } from "d3-force";
import { select } from "d3-selection";

const nodes = ["홈", "Rust", "소유권", "빌림", "Claude", "MCP"].map((title, id) => ({ id, title }));
const links = [[0,1],[1,2],[2,3],[1,3],[0,4],[4,5]].map(([source, target]) => ({ source, target }));

const svg = select("#g");
const line = svg.append("g").attr("stroke", "#888").selectAll("line").data(links).join("line");
const node = svg.append("g").selectAll("g").data(nodes).join("g");
node.append("circle").attr("r", 6).attr("fill", "#61baf5");
node.append("text").text(d => d.title).attr("fill", "#ddd").attr("font-size", 10).attr("dy", -9).attr("text-anchor", "middle");

forceSimulation(nodes)
  .force("charge", forceManyBody().strength(-120))
  .force("link", forceLink(links).id(d => d.id).distance(50))
  .force("center", forceCenter(200, 150))
  .on("tick", () => {
    line.attr("x1", d => d.source.x).attr("y1", d => d.source.y)
        .attr("x2", d => d.target.x).attr("y2", d => d.target.y);
    node.attr("transform", d => `translate(${d.x},${d.y})`);
  });
</script>
```

**d3-selection 핵심: 데이터 조인**

```js
selection.selectAll("circle").data(array, keyFn).join(
  enter  => enter.append("circle"),          // 새 데이터 → 새 요소
  update => update,                          // 기존
  exit   => exit.remove()                    // 사라진 데이터 → 요소 제거
);
```

---

## 6. 왜 PixiJS인가

| | SVG | Canvas 2D | WebGL (Pixi) |
|---|---|---|---|
| 요소 수 한계(60fps) | 수백~1천 | 수천 | 수만 |
| 이벤트/히트 테스트 | DOM 이벤트 | 직접 구현 | Pixi 이벤트 시스템 |
| 텍스트 품질 | 최고 | 좋음 | 텍스처(해상도 관리 필요) |
| 스타일 | CSS | 코드 | 코드 |

전체 그래프(Full Graph) 모드에서는 수백~수천 노드를 매 프레임 다시 그리므로 GPU 렌더링이 유리합니다. 그래서 프로젝트는 **레이아웃은 D3, 렌더링은 Pixi**로 분업합니다.

---

## 7. PixiJS 기본

```html
<div id="stage"></div>
<script src="https://cdn.jsdelivr.net/npm/pixi.js@7.4.2/dist/pixi.min.js"></script>
<script>
const { Application, Container, Graphics, Text } = PIXI;           // UMD 전역

const app = new Application({ width: 400, height: 300, backgroundAlpha: 0, antialias: true, resolution: window.devicePixelRatio, autoDensity: true });
document.getElementById("stage").appendChild(app.view);           // <canvas>

const world = new Container();                                     // 장면 그래프의 그룹
app.stage.addChild(world);

const edges = new Graphics();                                      // 벡터 그리기
edges.lineStyle(1, 0x888888, 0.6).moveTo(50, 50).lineTo(200, 120);
world.addChild(edges);

const dot = new Graphics();
dot.beginFill(0x61baf5).drawCircle(0, 0, 8).endFill();
dot.position.set(200, 120);
dot.eventMode = "static";                                          // 포인터 이벤트 받기 (v7)
dot.cursor = "pointer";
dot.on("pointerover", () => dot.scale.set(1.5));
dot.on("pointerout",  () => dot.scale.set(1));
world.addChild(dot);

const label = new Text("소유권", { fontSize: 36, fill: 0xeeeeee });
label.anchor.set(0.5, 1);
label.scale.set(1 / 3);              // 크게 렌더 후 축소 → 확대해도 선명
label.position.set(200, 108);
world.addChild(label);

app.ticker.add((delta) => { dot.rotation += 0.01 * delta; });      // 매 프레임 콜백
</script>
```

| 개념 | 설명 |
|---|---|
| `Application` | 렌더러 + 캔버스 + ticker(requestAnimationFrame 루프) |
| `Container` | 자식들을 묶는 노드 (위치·스케일 상속) — 줌은 `world` 컨테이너 변환으로 |
| `Graphics` | 선·원 그리기. 매 프레임 `clear()` 후 다시 그리기 가능 |
| `Text` | 텍스트를 텍스처로. `resolution`·스케일 트릭으로 선명도 확보 |
| 이벤트 | `eventMode`(v7.2+) / 구버전 `interactive = true` |

> 🔍 프로젝트: `label.resolution = 2; label.anchor.set(0.5, 1); label.scale.set(1/3); label.alpha = 0;` — 라벨은 처음엔 투명, 줌 수준에 따라 나타납니다(11절).

---

## 8. D3 + Pixi 결합

```
              ┌─────────── d3-force ───────────┐
nodes[] ───▶  │ tick: x, y 갱신 (CPU, 물리)     │
              └──────────────┬─────────────────┘
                             │ 같은 nodes 객체 공유
              ┌──────────────▼─────────────────┐
              │ Pixi ticker: x, y 읽어 GPU 렌더 │
              └────────────────────────────────┘
```

```js
// 노드마다 Pixi 객체를 만들고 시뮬레이션 데이터와 연결
const renderNodes = simNodes.map(d => {
  const gfx = new Graphics();
  gfx.beginFill(color).drawCircle(0, 0, radius(d)).endFill();
  nodesContainer.addChild(gfx);
  return { sim: d, gfx };
});

const linkGfx = new Graphics();      // 모든 간선을 하나의 Graphics에 → draw call 1번

app.ticker.add(() => {
  linkGfx.clear();
  linkGfx.lineStyle(1, linkColor, 0.4);
  for (const l of simLinks) {
    linkGfx.moveTo(l.source.x, l.source.y).lineTo(l.target.x, l.target.y);
  }
  for (const n of renderNodes) n.gfx.position.set(n.sim.x, n.sim.y);
});
```

> 💡 **간선을 하나의 Graphics로 묶는 것**이 핵심 최적화입니다. 간선마다 객체를 만들면 수천 개의 draw call이 생깁니다.

---

## 9. d3-zoom

d3-zoom은 **입력(휠, 핀치, 드래그)만 해석**해 변환(transform: k, x, y)을 알려 줍니다. 무엇을 확대할지는 우리가 정합니다 → Pixi 컨테이너에 적용.

```js
import { select } from "d3-selection";
import { zoom as d3Zoom, zoomIdentity } from "d3-zoom";

const zoomBehavior = d3Zoom()
  .scaleExtent([0.2, 8])
  .on("zoom", ({ transform }) => {
    world.position.set(transform.x, transform.y);
    world.scale.set(transform.k);
    updateLabelOpacity(transform.k);          // 확대할수록 라벨 표시
  });

select(app.view).call(zoomBehavior);
// 리셋
select(app.view).call(zoomBehavior.transform, zoomIdentity);
```

라벨 투명도 예:

```js
function updateLabelOpacity(k) {
  const a = Math.max(0, Math.min(1, (k - 1.2) / 1.5));   // 1.2배 이상부터 서서히
  for (const n of renderNodes) if (n.sim.id !== hoveredId) n.label.alpha = a;
}
```

---

## 10. d3-drag

**주의**: 노드가 SVG 요소가 아니라 캔버스 안의 그림이므로, 드래그 대상을 **좌표로 찾아야** 합니다. 프로젝트는 “현재 호버 중인 노드”를 드래그 대상으로 삼습니다.

```js
import { drag as d3Drag } from "d3-drag";

let dragMoved = false;
select(app.view).call(
  d3Drag()
    .subject(() => hoveredId == null ? null : simNodes.find(n => n.id === hoveredId))  // 대상 없으면 드래그 안 함 → 줌의 패닝이 동작
    .on("start", (event) => {
      dragMoved = false;
      if (!event.active) sim.alphaTarget(1).restart();       // 시뮬레이션 재가열
      event.subject.fx = event.subject.x;                    // fx/fy = 고정 위치
      event.subject.fy = event.subject.y;
    })
    .on("drag", (event) => {
      dragMoved = true;
      const t = world.worldTransform;                        // 화면 → 월드 좌표 변환
      event.subject.fx = (event.sourceEvent.offsetX - t.tx) / t.a;
      event.subject.fy = (event.sourceEvent.offsetY - t.ty) / t.d;
    })
    .on("end", (event) => {
      if (!event.active) sim.alphaTarget(0);
      event.subject.fx = null; event.subject.fy = null;      // 고정 해제
      if (!dragMoved) window.location = nodesById[event.subject.id].url;   // 움직이지 않았으면 = 클릭 → 이동
    })
);
```

| 기법 | 설명 |
|---|---|
| `fx`, `fy` | 시뮬레이션이 이 노드 위치를 고정 |
| `alphaTarget` | 드래그 중 계속 움직이게 온도 유지 |
| 클릭 vs 드래그 | 이동량 0이면 클릭으로 간주해 노트로 이동 |
| subject가 null | 드래그 제스처를 포기 → 같은 요소의 d3-zoom이 패닝 처리 |
| 좌표 변환 | 줌 적용 후에는 화면 좌표 ≠ 시뮬레이션 좌표 |

---

## 11. 호버 하이라이트

```js
let hoveredId = null;
const neighbours = new Set();

function setHover(id) {
  hoveredId = id;
  neighbours.clear();
  if (id != null) {
    neighbours.add(id);
    for (const l of simLinks) {
      if (l.source.id === id || l.target.id === id) { neighbours.add(l.source.id); neighbours.add(l.target.id); }
    }
  }
  for (const n of renderNodes) n.targetAlpha = id == null ? 1 : neighbours.has(n.sim.id) ? 1 : 0.1;
}

// ticker 안에서 선형 보간(lerp)으로 부드럽게
app.ticker.add(() => {
  for (const n of renderNodes) n.gfx.alpha += (n.targetAlpha - n.gfx.alpha) * 0.2;
});
```

> 🔍 프로젝트도 `n.targetAlpha = hoveredNodeId !== null ? (n.active ? 1 : 0.1) : n.baseAlpha;`처럼 **목표값을 정하고 매 프레임 조금씩 다가가는** 방식으로 애니메이션합니다. 상태(목표)와 표현(현재값)을 분리하면 중간에 목표가 바뀌어도 자연스럽습니다.

---

## 12. CSS 색 변환

Pixi는 `0xRRGGBB` 숫자를 원합니다. 하지만 테마 색은 CSS 변수(`--text-accent`), 심지어 `hsl(calc(...))`일 수 있습니다. **브라우저에게 계산을 맡기는** 트릭:

```js
const probe = document.createElement("div");
probe.style.display = "none";
document.body.appendChild(probe);

function resolveColor(cssValue) {
  probe.style.color = cssValue;                                    // 아무 CSS 색이나
  const rgb = getComputedStyle(probe).color;                       // → "rgb(97, 186, 245)"
  const m = rgb.match(/(\d+),\s*(\d+),\s*(\d+)/);
  return m ? (+m[1] << 16) + (+m[2] << 8) + +m[3] : 0x666666;      // 비트 연산으로 합치기
}

const accent = resolveColor(getComputedStyle(document.body).getPropertyValue("--text-accent").trim());
```

> 🔍 `graphScript.njk`의 `resolveColor`, `getCssVar`. 그래프 라벨 색은 `--dg-graph-label-color` → `--text-normal` → `#eee` 순 폴백. Obsidian 테마를 바꾸면 그래프 색도 자동으로 따라갑니다(4장 CSS 변수 = 테마 API).

---

## 13. 성능과 메모리

| 문제 | 대책 |
|---|---|
| 간선 수천 개 | 단일 `Graphics`에 일괄 그리기 |
| 라벨 텍스처 비용 | 줌 레벨 낮을 때 alpha 0, 필요 시 `cacheAsBitmap` |
| 시뮬레이션 CPU | 안정화되면 자동 정지(alpha), `alphaDecay`↑ |
| 페이지 이동 시 누수 | 전체 그래프 닫을 때 `app.destroy(true, { children: true, texture: true })`, `sim.stop()` |
| 고해상도 화면 | `resolution: devicePixelRatio`, `autoDensity: true` |
| 로딩 비용 | `graph.json`은 페이지마다 같은 URL → 브라우저 캐시 |
| 깊은 복사 | `JSON.parse(JSON.stringify(...))`로 원본 보존(시뮬레이션이 객체를 변경하므로) |

> 🔍 `filterLocalGraphData`/`filterFullGraphData`가 처음에 `JSON.parse(JSON.stringify(graphData))`로 **깊은 복사**하는 이유: d3-force가 노드에 `x, y, vx, vy, index`를 쓰고 링크의 source/target을 객체로 바꿔 버리므로, 로컬↔전체 그래프 전환 시 원본이 오염되지 않게 합니다.

---

## 14. 종합

아래 HTML 하나로 이 장의 내용을 모두 담은 미니 뷰어를 만듭니다. `graph.json`을 같은 폴더에 두고 `npx serve`로 여세요(없으면 샘플 데이터 사용).

```html
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8"><title>미니 지식 그래프</title>
<style>
  body { margin: 0; background: #1e1e1e; color: #ddd; font-family: sans-serif; --text-accent: hsl(205, 85%, 67%); }
  #ui { position: fixed; top: 8px; left: 8px; }
  #stage canvas { display: block; }
</style>
<script type="importmap">
{ "imports": {
  "d3-force": "https://cdn.jsdelivr.net/npm/d3-force@3.0.0/+esm",
  "d3-selection": "https://cdn.jsdelivr.net/npm/d3-selection@3.0.0/+esm",
  "d3-zoom": "https://cdn.jsdelivr.net/npm/d3-zoom@3.0.0/+esm",
  "d3-drag": "https://cdn.jsdelivr.net/npm/d3-drag@3.0.0/+esm"
} }
</script>
<script src="https://cdn.jsdelivr.net/npm/pixi.js@7.4.2/dist/pixi.min.js"></script>
</head>
<body>
<div id="ui">깊이 <input id="depth" type="range" min="1" max="4" value="2"> <span id="dv">2</span></div>
<div id="stage"></div>
<script type="module">
import { forceSimulation, forceManyBody, forceCenter, forceLink, forceCollide } from "d3-force";
import { select } from "d3-selection";
import { zoom as d3Zoom } from "d3-zoom";
import { drag as d3Drag } from "d3-drag";
const { Application, Container, Graphics, Text } = PIXI;

const SAMPLE = { nodes: {
  "/":       { id: 0, title: "홈", url: "/", home: true, hide: false },
  "/rust/":  { id: 1, title: "Rust", url: "/rust/" },
  "/own/":   { id: 2, title: "소유권", url: "/own/" },
  "/borrow/":{ id: 3, title: "빌림", url: "/borrow/" },
  "/life/":  { id: 4, title: "라이프타임", url: "/life/" },
  "/claude/":{ id: 5, title: "Claude", url: "/claude/" },
  "/mcp/":   { id: 6, title: "MCP", url: "/mcp/" },
}, links: [[0,1],[1,2],[2,3],[3,4],[1,4],[0,5],[5,6]].map(([source, target]) => ({ source, target })) };

const raw = await fetch("graph.json").then(r => r.ok ? r.json() : SAMPLE).catch(() => SAMPLE);

function localGraph(graph, url, depth) {
  const current = graph.nodes[url] || Object.values(graph.nodes).find(n => n.home);
  const hidden = new Set(Object.values(graph.nodes).filter(n => n.hide).map(n => n.id));
  const ok = id => id === current.id || !hidden.has(id);
  const adj = {};
  for (const { source: s, target: t } of graph.links) if (ok(s) && ok(t)) { (adj[s] ||= new Set()).add(t); (adj[t] ||= new Set()).add(s); }
  const seen = new Set([current.id]); let fr = new Set([current.id]);
  for (let i = 0; i < depth && fr.size; i++) { const nx = new Set(); for (const id of fr) for (const nb of adj[id] || []) if (!seen.has(nb)) { seen.add(nb); nx.add(nb); } fr = nx; }
  const nodes = Object.values(graph.nodes).filter(n => !n.hide && seen.has(n.id)).map(n => ({ ...n, current: n.id === current.id }));
  const ids = new Set(nodes.map(n => n.id));
  return { nodes, links: graph.links.filter(l => ids.has(l.source) && ids.has(l.target)).map(l => ({ ...l })) };
}

const probe = Object.assign(document.createElement("div"), { style: "display:none" });
document.body.appendChild(probe);
const toHex = css => { probe.style.color = css; const m = getComputedStyle(probe).color.match(/(\d+),\s*(\d+),\s*(\d+)/); return m ? (+m[1] << 16) + (+m[2] << 8) + +m[3] : 0x888888; };
const ACCENT = toHex(getComputedStyle(document.body).getPropertyValue("--text-accent"));

const W = innerWidth, H = innerHeight;
const app = new Application({ width: W, height: H, backgroundAlpha: 0, antialias: true, resolution: devicePixelRatio, autoDensity: true });
document.getElementById("stage").appendChild(app.view);

let sim, cleanup = () => {};
function draw(depth) {
  cleanup();
  const { nodes, links } = localGraph(raw, "/", depth);
  const deg = {}; for (const l of links) { deg[l.source] = (deg[l.source] || 0) + 1; deg[l.target] = (deg[l.target] || 0) + 1; }
  const r = n => 3 + 2 * Math.sqrt(deg[n.id] || 0);

  const world = new Container(); app.stage.addChild(world);
  const linkGfx = new Graphics(); world.addChild(linkGfx);
  let hovered = null; const near = new Set();

  const items = nodes.map(n => {
    const g = new Graphics().beginFill(n.current ? 0xffef60 : ACCENT).drawCircle(0, 0, r(n)).endFill();
    g.eventMode = "static"; g.cursor = "pointer";
    g.on("pointerover", () => { hovered = n.id; near.clear(); near.add(n.id); for (const l of links) { if (l.source.id === n.id) near.add(l.target.id); if (l.target.id === n.id) near.add(l.source.id); } });
    g.on("pointerout", () => { hovered = null; });
    const t = new Text(n.title, { fontSize: 36, fill: 0xeeeeee }); t.anchor.set(0.5, 1); t.scale.set(1 / 3);
    world.addChild(g, t);
    return { n, g, t, alpha: 1 };
  });

  sim = forceSimulation(nodes)
    .force("charge", forceManyBody().strength(-150))
    .force("link", forceLink(links).id(d => d.id).distance(60))
    .force("center", forceCenter(W / 2, H / 2))
    .force("collide", forceCollide(d => r(d) + 2));

  const tick = () => {
    linkGfx.clear();
    for (const l of links) {
      const on = hovered == null || (near.has(l.source.id) && near.has(l.target.id));
      linkGfx.lineStyle(1, 0x999999, on ? 0.6 : 0.05).moveTo(l.source.x, l.source.y).lineTo(l.target.x, l.target.y);
    }
    for (const it of items) {
      const target = hovered == null || near.has(it.n.id) ? 1 : 0.1;
      it.alpha += (target - it.alpha) * 0.2;
      it.g.alpha = it.t.alpha = it.alpha;
      it.g.position.set(it.n.x, it.n.y); it.t.position.set(it.n.x, it.n.y - r(it.n) - 2);
    }
  };
  app.ticker.add(tick);

  const zoomB = d3Zoom().scaleExtent([0.3, 6]).on("zoom", ({ transform: t }) => { world.position.set(t.x, t.y); world.scale.set(t.k); });
  let moved = false;
  const dragB = d3Drag()
    .subject(() => (hovered == null ? null : nodes.find(n => n.id === hovered)))
    .on("start", e => { moved = false; if (!e.active) sim.alphaTarget(0.5).restart(); e.subject.fx = e.subject.x; e.subject.fy = e.subject.y; })
    .on("drag", e => { moved = true; const m = world.worldTransform; e.subject.fx = (e.sourceEvent.offsetX - m.tx) / m.a; e.subject.fy = (e.sourceEvent.offsetY - m.ty) / m.d; })
    .on("end", e => { if (!e.active) sim.alphaTarget(0); e.subject.fx = e.subject.fy = null; if (!moved) alert(`이동: ${e.subject.url}`); });
  select(app.view).call(dragB).call(zoomB);

  cleanup = () => { sim.stop(); app.ticker.remove(tick); world.destroy({ children: true }); };
}

const slider = document.getElementById("depth");
slider.addEventListener("input", () => { document.getElementById("dv").textContent = slider.value; draw(+slider.value); });
draw(+slider.value);
</script>
</body>
</html>
```

> 확인할 것: 깊이 슬라이더(BFS), 호버 시 이웃 강조(lerp), 노드 드래그(fx/fy), 빈 곳 드래그=패닝·휠=줌(d3-zoom), 클릭(이동 없는 드래그) 구분, CSS 변수 색. (알림 대신 실제 사이트는 `window.location = url`)

---

## 15. 연습 문제

1. **(★★)** 노드 색을 `group`(상위 폴더) 별로 다르게 하세요(카테고리 팔레트 8색).
2. **(★★★)** 3절 BFS의 `indexOf`를 `Set`으로 바꾼 버전과 원본의 성능을 노드 2,000 / 간선 10,000 랜덤 그래프로 비교하세요.
3. **(★★★)** “이 노트에서 홈까지의 최단 경로”를 BFS로 찾아 경로 간선만 굵게 표시하세요(부모 포인터 기록).
4. **(★★★★)** 전체 그래프에서 **연결 요소**(Union-Find 또는 BFS 반복)를 계산해 고립된 클러스터 수와 크기를 표시하세요.
5. **(★★★★★)** 노드 1만 개에서 60fps를 유지하도록 최적화하세요: 라벨 `cacheAsBitmap`, 화면 밖 노드 컬링, 시뮬레이션을 Web Worker로 이동(위치는 `postMessage`로 Float32Array 전송).

### 정답 예시 (3)

```js
function shortestPath(adj, from, to) {
  const prev = new Map([[from, null]]);
  const q = [from];
  while (q.length) {
    const cur = q.shift();
    if (cur === to) break;
    for (const nb of adj[cur] || []) if (!prev.has(nb)) { prev.set(nb, cur); q.push(nb); }
  }
  if (!prev.has(to)) return null;
  const path = [];
  for (let at = to; at != null; at = prev.get(at)) path.unshift(at);
  return path;   // [from, ..., to]
}
```

---

## 16. 체크리스트

- [ ] 간선 목록 ↔ 인접 리스트 변환과 BFS(층 단위)를 구현할 수 있다
- [ ] 숨긴 허브 노드가 “다리”가 되는 문제와 해결책을 설명할 수 있다
- [ ] d3-force의 힘 5종과 alpha/alphaTarget 수명을 안다
- [ ] forceLink가 source/target을 객체로 치환한다는 점을 안다
- [ ] Pixi의 Application/Container/Graphics/Text와 ticker를 쓸 수 있다
- [ ] d3-zoom 변환을 Pixi 컨테이너에 적용하고 화면↔월드 좌표를 변환할 수 있다
- [ ] 드래그와 클릭을 구분하고 `fx/fy`로 노드를 고정할 수 있다
- [ ] CSS 변수 색을 WebGL 색으로 바꾸는 트릭을 안다
- [ ] 단일 Graphics 배칭, 깊은 복사, destroy 등 성능·메모리 대책을 안다

**더 읽을거리**: https://d3js.org/d3-force · https://pixijs.com/7.x/guides · Observable의 force-directed graph 예제 · *Networks, Crowds, and Markets* (그래프 이론 입문)

← [12장](12_Alpinejs_선언형_UI.md) · [14장. FlexSearch·Mermaid·Prism·Lucide·MathJax →](14_FlexSearch_Mermaid_Prism_Lucide_MathJax.md)
