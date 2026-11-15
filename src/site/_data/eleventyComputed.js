/**
 * ============================================================================
 * eleventyComputed.js — 모든 페이지에 "계산된 데이터(Computed Data)"를 주입하는 파일
 * ============================================================================
 *
 * [전체 관점]
 * - Eleventy는 _data 폴더 안의 "eleventyComputed.js" 라는 이름을 특별하게 취급한다.
 *   여기서 export 한 각 키는 "전역 데이터"가 아니라, 페이지마다 렌더링 직전에
 *   함수로 계산되어 그 페이지의 데이터(data cascade)에 추가된다.
 *   → 템플릿(.njk)에서 {{ graph }}, {{ filetree }} 처럼 바로 쓸 수 있다.
 * - 이 파일 자체는 로직이 거의 없고, 실제 계산은 src/helpers/* 모듈에 위임한다.
 *   즉 "헬퍼 함수 ↔ 템플릿 변수" 를 연결해 주는 접착(glue) 역할이다.
 *
 * - 제공하는 계산 데이터 4가지:
 *   | 키           | 계산 함수                        | 주요 사용처                                       |
 *   |--------------|----------------------------------|---------------------------------------------------|
 *   | graph        | linkUtils.getGraph (async)       | sidebar.njk(백링크), graph.njk → /graph.json(그래프 뷰) |
 *   | filetree     | filetreeUtils.getFileTree        | dg-filetree/templates/filetree.njk (왼쪽 트리)     |
 *   | userComputed | userUtils.userComputed           | 사용자 정의 계산용 확장 지점 (기본은 빈 객체 {})    |
 *   | noteProps    | data["dg-note-properties"] 그대로 | 노트 프론트매터 속성을 짧은 이름으로 접근하기 위한 별칭 |
 *
 * [동작 흐름]
 *   1) 빌드 시작: Eleventy가 노트(.md)들을 읽어 collections.note 등 컬렉션과
 *      각 페이지의 기본 데이터(프론트매터, 전역 _data 등)를 준비한다.
 *   2) 페이지마다 렌더링 직전: Eleventy가 이 파일의 각 키에 대해
 *      함수(data) 를 호출한다. data = 그 페이지의 전체 데이터(collections 포함).
 *        - graph    : getGraph(data)
 *                     → 모든 노트의 위키링크/내부링크를 분석해 { homeAlias, nodes, links } 생성
 *                       (async 이므로 Eleventy가 await 로 결과를 기다림)
 *        - filetree : getFileTree(data)
 *                     → 노트들을 폴더 구조의 중첩 객체로 만들고 정렬
 *        - userComputed : userComputed(data) → 사용자가 추가한 계산 결과
 *        - noteProps    : 현재 페이지의 "dg-note-properties" 값을 그대로 복사
 *   3) 반환값이 해당 페이지 data 에 같은 이름으로 들어간다.
 *      예) data.graph, data.filetree
 *   4) 템플릿(note.njk, index.njk, filetree.njk, sidebar.njk, graph.njk 등)이
 *      이 값들을 사용해 HTML/JSON 을 출력한다.
 *
 *   ※ 성능: 2)는 "페이지 수만큼" 반복 호출된다. 하지만 graph, filetree 는 노트 컬렉션에만
 *     의존하므로, 각 헬퍼 내부에서 WeakMap 캐시(키 = collections.note 배열)로
 *     한 빌드당 한 번만 실제 계산하고 나머지 페이지는 캐시를 재사용한다.
 *
 *   흐름 요약:
 *     노트(.md) → Eleventy 컬렉션 → [eleventyComputed: 페이지마다 호출]
 *       → helpers(linkUtils / filetreeUtils / userUtils, 캐시) → data.graph / data.filetree ...
 *       → Nunjucks 템플릿 → 최종 HTML · /graph.json
 * ============================================================================
 */
const { getGraph } = require("../../helpers/linkUtils");
const { getFileTree } = require("../../helpers/filetreeUtils");
const { userComputed } = require("../../helpers/userUtils");

module.exports = {
  graph: async (data) => await getGraph(data),
  filetree: (data) => getFileTree(data),
  userComputed: (data) => userComputed(data),
  noteProps: (data) => data["dg-note-properties"]
};
