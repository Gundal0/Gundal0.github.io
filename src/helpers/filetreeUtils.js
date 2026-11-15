/**
 * ============================================================================
 * filetreeUtils.js — 왼쪽 사이드바 "파일 트리"용 데이터 생성 모듈
 * ============================================================================
 *
 * [전체 관점]
 * - Eleventy의 노트 컬렉션(collections.note)을 받아서, 사이드바에 그릴
 *   "폴더/노트 중첩 객체(트리)"를 만들어 반환한다.
 * - 호출 경로:
 *     src/site/_data/eleventyComputed.js  →  filetree: (data) => getFileTree(data)
 *     → 템플릿 src/plugins/dg-filetree/templates/filetree.njk 에서 `filetree` 변수로 렌더링
 * - 처리 흐름:
 *     1) 노트마다 getPermalinkMeta() 로 표시 정보(링크·이름·아이콘·숨김·고정)와
 *        트리상의 경로(폴더 배열)를 구한다.
 *     2) assignNested() 로 그 경로를 따라 중첩 객체에 노트를 끼워 넣는다.
 *     3) sortTree() 로 폴더마다 재귀적으로 정렬한다.
 *     4) getFileTree() 는 결과를 캐시해 페이지마다 다시 계산하지 않게 한다.
 * - 결과 트리 구조 예:
 *     {
 *       "Dev": {                                  // 폴더
 *         isFolder: true,
 *         "JS.md": { isNote: true, permalink, name, noteIcon, hide, pinned }, // 노트
 *       },
 *       "Home.md": { isNote: true, ... },
 *     }
 *   (노트 키는 항상 ".md"로 끝나고, 폴더 키는 ".md"가 없다.)
 *
 * [함수 단위]
 * - naturalCompare(a, b)
 *     문자열 "자연 정렬" 비교 함수. 대소문자를 무시하고 숫자 부분은 숫자로 비교한다.
 *     예) "file2" < "file10"   (일반 문자열 비교라면 "file10" < "file2")
 *
 * - sortTree(unsorted, navigationOrder, currentPath)
 *     한 단계(폴더)의 키들을 정렬한 새 객체를 만들고, 하위 폴더에 대해 재귀 호출한다.
 *     · navigationOrder[currentPath] 에 수동 순서 목록이 있으면 그 순서를 먼저 따르고
 *       ("Azure" 처럼 확장자 없는 이름도 "Azure.md" 키와 매칭), 나머지는 기본 정렬로 뒤에 붙인다.
 *     · 기본 정렬(defaultCompare): ① pinned 항목 먼저 → ② 폴더가 노트보다 먼저
 *       → ③ naturalCompare 로 이름순.
 *
 * - getPermalinkMeta(note)
 *     노트 하나에서 [메타정보, 폴더경로배열] 을 뽑는다.
 *     · permalink : 프론트매터 permalink, "gardenEntry" 태그가 있으면 "/" (홈)
 *     · name      : 프론트매터 title, 없으면 파일명
 *     · noteIcon  : 프론트매터 noteIcon, 없으면 환경변수 NOTE_ICON_DEFAULT
 *     · hide      : hide 또는 hideInFiletree 가 true 이면 트리에서 숨김(데이터는 유지)
 *     · pinned    : 프론트매터 pinned
 *     · folders   : 프론트매터 "dg-path" 가 있으면 그것을, 없으면 마지막 "/notes/" 이후
 *                   실제 파일 경로를 "/" 로 나눈 배열. 마지막 요소는 항상 ".md" 로 정규화.
 *
 * - assignNested(obj, keyPath, value)
 *     keyPath 배열(["Dev", "JS.md"])을 따라 내려가며 없는 폴더는 { isFolder: true } 로
 *     만들고, 마지막 키에 value(노트 정보)를 넣는다. (obj 를 직접 수정)
 *
 * - getFileTree(data)   ← 외부로 export 되는 유일한 함수
 *     computeFileTree 결과를 WeakMap(컬렉션 배열) → Map(navigationOrder) 2단계로 캐시한다.
 *     빌드마다 컬렉션 배열이 새로 만들어지므로 캐시는 자동으로 무효화된다.
 *
 * - computeFileTree(data)
 *     모든 노트에 getPermalinkMeta + assignNested 를 적용해 트리를 만들고 sortTree 로 정렬해 반환.
 * ============================================================================
 */

// Natural sort comparison - handles numbers anywhere in the string
//
// [문법 설명]
// - 반환값 규칙    : Array.prototype.sort() 의 비교 함수(comparator) 형식을 따른다.
//                    음수 → a 가 앞, 양수 → b 가 앞, 0 → 순서 유지(같음).
//                    예) ["file10", "file2"].sort(naturalCompare) → ["file2", "file10"]
const naturalCompare = (a, b) => {
  // const는 재할당할 수 없는 변수에 대한 선언이다.
  // (a, b) => {...} 는 화살표 함수(Arrow Function, ES6)이다.
  // natural Compare는 변수 이름이고, 여기에 함수를 담아 함수 이름처럼 사용한다. 예) naturalCompare("a2", "a10")
  const aLower = a.toLowerCase();
  const bLower = b.toLowerCase();

  // Split into chunks of text and numbers
  const aChunks = aLower.match(/(\d+|\D+)/g) || [];
  const bChunks = bLower.match(/(\d+|\D+)/g) || [];

  const maxLen = Math.max(aChunks.length, bChunks.length);

  for (let i = 0; i < maxLen; i++) {
    const aChunk = aChunks[i] || '';
    const bChunk = bChunks[i] || '';

    const aIsNum = /^\d+$/.test(aChunk);
    const bIsNum = /^\d+$/.test(bChunk);

    if (aIsNum && bIsNum) {
      // Compare as numbers
      const diff = parseInt(aChunk, 10) - parseInt(bChunk, 10);
      if (diff !== 0) return diff;
    } else {
      // Compare as strings
      if (aChunk < bChunk) return -1;
      if (aChunk > bChunk) return 1;
    }
  }

  return 0;
};

const sortTree = (unsorted, navigationOrder, currentPath) => {
  const orderList = navigationOrder && navigationOrder[currentPath];

  const defaultCompare = (a, b) => {
    let a_pinned = unsorted[a].pinned || false;
    let b_pinned = unsorted[b].pinned || false;
    if (a_pinned != b_pinned) {
      return a_pinned ? -1 : 1;
    }
    const a_is_note = a.indexOf(".md") > -1;
    const b_is_note = b.indexOf(".md") > -1;
    if (a_is_note && !b_is_note) return 1;
    if (!a_is_note && b_is_note) return -1;
    return naturalCompare(a, b);
  };

  let orderedKeys;

  if (orderList && Array.isArray(orderList)) {
    const existingKeys = new Set(Object.keys(unsorted));
    // Build a map from ordering names to actual tree keys
    // The ordering uses stems (e.g. "Azure") while tree keys may have ".md" (e.g. "Azure.md")
    const resolveKey = (name) => {
      if (existingKeys.has(name)) return name;
      if (existingKeys.has(name + ".md")) return name + ".md";
      return null;
    };
    const resolvedOrdered = [];
    const resolvedSet = new Set();
    for (const name of orderList) {
      const key = resolveKey(name);
      if (key && !resolvedSet.has(key)) {
        resolvedOrdered.push(key);
        resolvedSet.add(key);
      }
    }
    const unorderedKeys = Object.keys(unsorted)
      .filter((k) => !resolvedSet.has(k))
      .sort(defaultCompare);

    orderedKeys = [...resolvedOrdered, ...unorderedKeys];
  } else {
    orderedKeys = Object.keys(unsorted).sort(defaultCompare);
  }

  const orderedTree = orderedKeys.reduce((obj, key) => {
    obj[key] = unsorted[key];
    return obj;
  }, {});

  for (const key of Object.keys(orderedTree)) {
    if (orderedTree[key].isFolder) {
      const childPath = currentPath === "/" ? `/${key}` : `${currentPath}/${key}`;
      orderedTree[key] = sortTree(orderedTree[key], navigationOrder, childPath);
    }
  }

  return orderedTree;
};

function getPermalinkMeta(note, key) {
  let permalink = "/";
  let parts = note.filePathStem.split("/");
  let name = parts[parts.length - 1];
  let noteIcon = process.env.NOTE_ICON_DEFAULT;
  let hide = false;
  let pinned = false;
  let folders = null;
  try {
    if (note.data.permalink) {
      permalink = note.data.permalink;
    }
    if (note.data.tags && note.data.tags.indexOf("gardenEntry") != -1) {
      permalink = "/";
    }
    if (note.data.title) {
      name = note.data.title;
    }
    if (note.data.noteIcon) {
      noteIcon = note.data.noteIcon;
    }
    // Reason for adding the hide flag instead of removing completely from file tree is to
    // allow users to use the filetree data elsewhere without the fear of losing any data.
    if (note.data.hide || note.data.hideInFiletree) {
      hide = true;
    }
    if (note.data.pinned) {
      pinned = note.data.pinned;
    }
    if (note.data["dg-path"]) {
      folders = note.data["dg-path"].split("/");
    } else {
      // Ensure we extract everything after the LAST "notes/" occurrence
      const parts = note.filePathStem.split("/notes/");
      if (parts.length > 1) {
        folders = parts.slice(-1)[0].split("/"); // Take the last part after "notes/"
      } else {
        folders = []; // Handle unexpected cases gracefully
      }
    }
    // Path rewrite rules produce a dg-path that already includes the ".md"
    // extension (e.g. "Path Rewriting/note.md" -> "note.md"). Strip it before
    // re-appending so we don't end up with a double extension ("note.md.md"),
    // which would prevent the stem-based navigation ordering from matching.
    const lastFolder = folders[folders.length - 1];
    folders[folders.length - 1] =
      (lastFolder.endsWith(".md") ? lastFolder.slice(0, -3) : lastFolder) +
      ".md";
  } catch {
    //ignore
  }

  return [{ permalink, name, noteIcon, hide, pinned }, folders];
}

function assignNested(obj, keyPath, value) {
  const lastKeyIndex = keyPath.length - 1;
  for (let i = 0; i < lastKeyIndex; ++i) {
    const key = keyPath[i];
    if (!(key in obj)) {
      obj[key] = { isFolder: true };
    }
    obj = obj[key];
  }
  obj[keyPath[lastKeyIndex]] = value;
}

// getFileTree is called from eleventyComputed, i.e. once per rendered page,
// but its result only depends on the note collection and navigation order.
// Cache per collection array (fresh each build, so the cache self-invalidates
// across watch-mode rebuilds); navigationOrder is the inner key since it can
// in principle differ per data cascade entry.
const fileTreeCache = new WeakMap();

function getFileTree(data) {
  const notes = data.collections.note;
  if (!notes) {
    return computeFileTree(data);
  }
  let byOrder = fileTreeCache.get(notes);
  if (!byOrder) {
    byOrder = new Map();
    fileTreeCache.set(notes, byOrder);
  }
  const orderKey = data.navigationOrder || null;
  if (!byOrder.has(orderKey)) {
    byOrder.set(orderKey, computeFileTree(data));
  }
  return byOrder.get(orderKey);
}

function computeFileTree(data) {
  const tree = {};
  (data.collections.note || []).forEach((note) => {
    const [meta, folders] = getPermalinkMeta(note);
    assignNested(tree, folders, { isNote: true, ...meta });
  });
  const navigationOrder = data.navigationOrder || null;
  const fileTree = sortTree(tree, navigationOrder, "/");
  return fileTree;
}

exports.getFileTree = getFileTree;
