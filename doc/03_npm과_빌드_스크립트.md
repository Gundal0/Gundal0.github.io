# 3장. npm과 빌드 스크립트 — package.json을 설계하는 법

> **난이도**: ★ → ★★★
> **선수 지식**: 2장 일부
> **이 장을 마치면**: 이 프로젝트의 `package.json`을 한 줄도 빠짐없이 설명하고, 크로스 플랫폼 빌드 파이프라인을 직접 설계할 수 있다.

---

## 목차

1. [npm이란](#1-npm이란)
2. [package.json 해부](#2-packagejson-해부)
3. [의존성의 종류](#3-의존성의-종류)
4. [시맨틱 버저닝(semver)](#4-시맨틱-버저닝)
5. [package-lock.json과 재현 가능한 빌드](#5-package-lockjson)
6. [node_modules 구조와 해석](#6-node_modules-구조)
7. [npm scripts 기본](#7-npm-scripts-기본)
8. [pre/post 훅](#8-prepost-훅)
9. [npm-run-all — 순차·병렬 실행](#9-npm-run-all)
10. [cross-env — OS 무관 환경 변수](#10-cross-env)
11. [rimraf — OS 무관 삭제](#11-rimraf)
12. [npx와 로컬 바이너리](#12-npx와-로컬-바이너리)
13. [이 프로젝트의 빌드 파이프라인 완전 분석](#13-빌드-파이프라인-완전-분석)
14. [보안과 유지보수: audit, outdated, Dependabot](#14-보안과-유지보수)
15. [연습 문제](#15-연습-문제)
16. [체크리스트](#16-체크리스트)

---

## 1. npm이란

**npm**(Node Package Manager)은 ① 공개 패키지 저장소(registry.npmjs.org) ② CLI 도구 ③ `package.json` 규약의 총칭입니다. 대안으로 `pnpm`, `yarn`, `bun`이 있지만 이 프로젝트는 npm을 씁니다(CI에서 `cache: npm`).

```bash
npm init -y                 # package.json 생성
npm install markdown-it     # dependencies에 추가 (= npm i)
npm install -D vitest       # devDependencies에 추가
npm install                 # package.json/lock 기준으로 전부 설치
npm ci                      # lock 파일 그대로 깨끗하게 설치 (CI 권장)
npm uninstall axios
npm update                  # 범위 안에서 최신으로
npm ls markdown-it          # 의존성 트리에서 위치 확인
npm view @11ty/eleventy versions --json | tail
```

---

## 2. package.json 해부

이 프로젝트의 `package.json`:

```jsonc
{
  "name": "web",                 // 패키지 이름 (배포하지 않으므로 의미 적음)
  "version": "1.0.0",
  "description": "",
  "main": "index.js",            // require("web") 시 진입점 (여기선 미사용)
  "scripts": { ... },            // 7장에서 상세
  "keywords": [],
  "author": "",
  "license": "MIT",
  "engines": { "node": "22.x" }, // 지원 Node 버전 선언 (호스팅 서비스가 참고)
  "devDependencies": { ... },
  "dependencies": { ... }
}
```

| 필드 | 의미 | 팁 |
|---|---|---|
| `type` | `"module"`이면 `.js`가 ESM | 이 프로젝트는 생략 → CommonJS |
| `engines` | Node 버전 요구 | Netlify/Vercel이 이 값으로 Node 선택. `engine-strict`로 강제 가능 |
| `private: true` | 실수로 `npm publish` 방지 | 애플리케이션 저장소에는 추가 권장 |
| `exports` | 패키지 공개 진입점 제어 | 라이브러리 작성 시 |
| `bin` | CLI 명령 등록 | `eleventy` 명령이 여기서 옴 |

---

## 3. 의존성의 종류

| 종류 | 설치 명령 | 의미 |
|---|---|---|
| `dependencies` | `npm i x` | 실행(빌드 결과 생성)에 필요 |
| `devDependencies` | `npm i -D x` | 개발·테스트에만 필요 |
| `peerDependencies` | (라이브러리 작성자가 선언) | “사용자가 이 버전을 설치해야 함” (예: 플러그인 → 호스트) |
| `optionalDependencies` | | 설치 실패해도 OK (예: OS별 네이티브 바이너리) |

> 🔍 이 프로젝트의 구분이 다소 독특합니다. `@11ty/eleventy`, `sass`는 dev인데 `markdown-it`, `npm-run-all`, `rimraf`는 dependencies입니다. **정적 사이트는 빌드 결과(dist)만 배포**되므로 실질적 차이는 거의 없지만, `npm install --production`(`--omit=dev`)으로 설치하는 호스팅에서는 dev 의존성이 빠져 빌드가 실패할 수 있습니다. 그래서 호스팅 설정은 모두 그냥 `npm install`을 씁니다.

---

## 4. 시맨틱 버저닝

`MAJOR.MINOR.PATCH` — 예: `3.1.2`

| 올림 | 의미 |
|---|---|
| MAJOR | 하위 호환이 깨지는 변경 |
| MINOR | 기능 추가(호환) |
| PATCH | 버그 수정(호환) |

| 범위 표기 | 허용 범위 | 예 |
|---|---|---|
| `^3.1.2` | `>=3.1.2 <4.0.0` | 기본값. MINOR/PATCH 업데이트 허용 |
| `~3.1.2` | `>=3.1.2 <3.2.0` | PATCH만 |
| `3.1.2` | 정확히 | 고정 |
| `^0.7.1` | `>=0.7.1 <0.8.0` | **0.x는 MINOR가 MAJOR처럼 취급** |
| `*`, `latest` | 아무거나 | 위험 |

```bash
npx semver -r "^1.2.0" 1.9.9 2.0.0   # → 1.9.9 (범위 내 버전만 출력)
```

> 🔍 `"@sindresorhus/slugify": "^1.1.0"` — slugify 2.x부터는 **ESM 전용**이 되어 CommonJS `require`로 불러올 수 없습니다. MAJOR를 올리지 않고 1.x에 머무르는 이유입니다. 이런 “ESM 전용 전환”은 최근 생태계에서 자주 만나는 MAJOR 변경입니다.

---

## 5. package-lock.json

- `package.json`은 **허용 범위**, `package-lock.json`은 **실제 설치된 정확한 버전과 무결성 해시** 기록
- 커밋해야 합니다 → 모두가 같은 버전으로 빌드 (재현성)

```jsonc
// package-lock.json 일부
"node_modules/markdown-it": {
  "version": "14.3.0",
  "resolved": "https://registry.npmjs.org/markdown-it/-/markdown-it-14.3.0.tgz",
  "integrity": "sha512-...",
  "dependencies": { "linkify-it": "^5.0.0", ... }
}
```

| 명령 | lock 파일 |
|---|---|
| `npm install` | 범위 안이면 lock 존중, 필요 시 갱신 |
| `npm ci` | lock과 package.json이 불일치하면 **에러**, `node_modules` 삭제 후 설치 |

> 💡 CI에서는 `npm ci`가 더 빠르고 안전합니다. 이 프로젝트의 workflow는 `npm install`을 쓰는데, Obsidian 플러그인이 템플릿 업데이트 시 `package.json`을 바꾸고 lock은 안 바꾸는 경우를 견디기 위한 선택으로 보입니다.

설치된 정확한 버전 확인 스크립트:

```js
const lock = require("./package-lock.json").packages;
for (const n of Object.keys(require("./package.json").dependencies))
  console.log(n, lock[`node_modules/${n}`]?.version);
```

---

## 6. node_modules 구조

```
node_modules/
├── markdown-it/            ← 최상위로 끌어올림(hoisting)
├── gray-matter/
│   └── (js-yaml은 최상위에 3.x가 있으면 공유)
├── html-minifier-terser/
├── terser/                 ← html-minifier-terser의 의존성 (hoisted)
└── .bin/
    ├── eleventy -> ../@11ty/eleventy/cmd.cjs
    ├── sass, vitest, rimraf, cross-env, run-p, run-s ...
```

- 버전 충돌 시 하위 폴더에 별도 사본(`node_modules/a/node_modules/b`)
- 그래서 “어떤 패키지가 쓰는 바로 그 사본”이 필요하면 `createRequire`(2장 4절)

```bash
npm ls js-yaml        # 누가 어떤 버전의 js-yaml을 쓰는지
npm explain sharp     # 왜 설치되었는지
```

---

## 7. npm scripts 기본

```jsonc
"scripts": {
  "hello": "echo hello",
  "build": "node build.js"
}
```

```bash
npm run hello
npm run build -- --verbose   # -- 뒤 인자는 스크립트에 전달
npm test                      # test, start 는 run 생략 가능
```

**스크립트 실행 시 특징**

- `node_modules/.bin`이 PATH에 자동 추가 → `eleventy`, `sass`를 전역 설치 없이 사용
- 셸은 macOS/Linux에서 `sh`, Windows에서 `cmd.exe` → **`VAR=x cmd`, `rm -rf`, `&` 같은 문법이 Windows에서 안 됨** → `cross-env`, `rimraf`, `npm-run-all` 필요
- `npm_package_*` 환경 변수로 package.json 값 접근 (`process.env.npm_package_version`)

---

## 8. pre/post 훅

이름 앞에 `pre`/`post`를 붙이면 npm이 자동으로 전후에 실행합니다.

```jsonc
"prebuild": "rimraf dist",     // npm run build 하면 먼저 실행
"build": "...",
"postbuild": "echo done"       // build 후 실행
```

> 🔍 이 프로젝트: `npm run build` → `prebuild`(dist 삭제) → `build`. 이전 빌드에서 삭제된 노트의 HTML이 `dist`에 남는 것을 막습니다.
> ⚠️ `npm run build:eleventy`를 직접 실행하면 `prebuild`는 **실행되지 않습니다**(훅은 정확히 같은 이름에만 붙음).

---

## 9. npm-run-all

```bash
npm-run-all a b c                 # 순차 (= run-s a b c)
npm-run-all --parallel a b        # 병렬 (= run-p a b)
npm-run-all a --parallel b c      # a 끝나면 b,c 병렬
npm-run-all "build:*"             # glob: build:로 시작하는 모든 스크립트
npm-run-all --parallel watch:*    # 하나라도 실패하면 나머지 종료(기본)
npm-run-all -p -c a b             # --continue-on-error
```

> 🔍 이 프로젝트:
> ```
> "build": "npm-run-all get-theme --parallel build:*"
> "dev":   "npm-run-all get-theme build:sass --parallel watch:*"
> ```
> - build: 테마를 **먼저** 받아야(`_theme.*.css` 생성) Sass·Eleventy가 사용 가능 → 순차, 그 다음 `build:sass`와 `build:eleventy`는 독립적 → 병렬
> - dev: 최초 CSS를 한 번 만든 뒤 두 watcher(`watch:sass`, `watch:eleventy`)를 **동시에 계속** 실행

> 💡 npm 7+에는 `--workspaces`, `concurrently` 패키지 등 대안도 있습니다. `npm-run-all`은 오래 유지보수가 멈췄으니 새 프로젝트에서는 `npm-run-all2`(포크)나 `concurrently`를 고려하세요.

---

## 10. cross-env

```jsonc
"watch:eleventy": "cross-env ELEVENTY_ENV=dev eleventy --serve"
```

- `ELEVENTY_ENV=dev eleventy` 문법은 Windows `cmd`에서 동작하지 않음
- `cross-env`가 OS에 맞게 환경 변수를 설정한 뒤 명령을 실행

```js
// 확인용 env.js
console.log(process.env.ELEVENTY_ENV);
```
```bash
npx cross-env ELEVENTY_ENV=prod node env.js   # prod
```

> 🔍 `.eleventy.js`는 `process.env.ELEVENTY_ENV === "prod"`일 때만 HTML/JSON을 압축하고, `meta.env`로 템플릿에도 노출합니다.

---

## 11. rimraf

`rm -rf`의 크로스 플랫폼 버전.

```bash
npx rimraf dist
npx rimraf "dist/**/*.map" --glob
```

```js
// Node 14.14+ 에서는 내장으로도 가능
require("fs").rmSync("dist", { recursive: true, force: true });
```

---

## 12. npx와 로컬 바이너리

```bash
npx eleventy --version          # node_modules/.bin/eleventy 실행
npx eleventy --dryrun           # 쓰지 않고 빌드
npx eleventy --serve --port 3000
npx sass --version
npx vitest --ui                 # (추가 설치 필요) 테스트 UI
npx -y cowsay hi                # 설치 안 된 패키지는 임시 다운로드 후 실행
```

---

## 13. 빌드 파이프라인 완전 분석

```jsonc
"scripts": {
  "prebuild":       "rimraf dist",
  "dev":            "npm-run-all get-theme build:sass --parallel watch:*",
  "watch:sass":     "sass --watch src/site/styles:dist/styles",
  "watch:eleventy": "cross-env ELEVENTY_ENV=dev eleventy --serve",
  "build:eleventy": "cross-env ELEVENTY_ENV=prod UV_THREADPOOL_SIZE=16 NODE_OPTIONS=--max-old-space-size=3072 eleventy",
  "build:sass":     "sass src/site/styles:dist/styles --style compressed",
  "get-theme":      "node src/site/get-theme.js",
  "build":          "npm-run-all get-theme --parallel build:*",
  "test":           "vitest run --exclude \"src/plugins/!(dg-*)/**\""
}
```

```mermaid
gantt
    title npm run build 타임라인(개념도)
    dateFormat  X
    axisFormat %s
    section 순차
    prebuild (rimraf dist)     :a1, 0, 1
    get-theme (axios)          :a2, after a1, 2
    section 병렬
    build:sass                 :b1, after a2, 2
    build:eleventy             :b2, after a2, 10
```

| 스크립트 | 왜 이렇게 했나 |
|---|---|
| `sass src/site/styles:dist/styles` | `입력폴더:출력폴더` 형식. `_`로 시작하는 파일은 partial이라 단독 출력되지 않음 → 그래서 `_theme.*.css`는 `.eleventy.js`의 `addPassthroughCopy("src/site/styles/_theme.*.css")`로 따로 복사 |
| `--style compressed` | CSS 압축 (dev에서는 생략 → 디버깅 용이) |
| `UV_THREADPOOL_SIZE=16` | sharp 이미지 변환·파일 I/O 병렬성 |
| `--max-old-space-size=3072` | 노트가 많을 때 OOM 방지 |
| `vitest run` | watch 없이 1회 실행 (CI용) |
| `--exclude "src/plugins/!(dg-*)/**"` | 사용자가 설치한 서드파티 플러그인 테스트는 실행 안 함 |

**호스팅별 빌드 명령 비교**

| 호스팅 | 설정 파일 | 명령 | 출력 |
|---|---|---|---|
| GitHub Pages | `.github/workflows/deploy.yml` | `npm install` → `npm run build` | `./dist` |
| Netlify | `netlify.toml` | `npm install && npm run build` | `dist` |
| Vercel | `vercel.json` | `installCommand`, `buildCommand` | `outputDirectory: dist` |

---

## 14. 보안과 유지보수

```bash
npm audit                 # 알려진 취약점
npm audit fix             # 범위 내 자동 수정
npm outdated              # 현재/허용 최신/최신 버전 비교
npm doctor
```

```
Package          Current  Wanted  Latest
markdown-it       14.3.0  14.3.0  14.3.0
@11ty/eleventy-img 4.0.2   4.0.2   6.x    ← MAJOR 차이: 변경 로그 확인 후 수동 업그레이드
```

> 🔍 `.github/dependabot.yml`이 정기적으로 의존성 업데이트 PR을 만듭니다. 머지 전에 `npm test`와 `npm run build`가 통과하는지 확인하는 것이 `build.yml` 워크플로의 역할입니다.

**공급망 보안 수칙**

1. 패키지 이름 오타(typosquatting) 주의
2. `postinstall` 스크립트를 가진 낯선 패키지 경계 (`npm install --ignore-scripts`로 점검)
3. lock 파일 커밋, CI는 `npm ci`
4. 플러그인처럼 “빌드 시 코드 실행”되는 확장은 신뢰할 수 있는 작성자만 (README 경고 참고)

---

## 15. 연습 문제

1. **(★)** `npm run clean`(dist 삭제)과 `npm run serve`(dist를 정적 서빙)를 추가하세요.
2. **(★★)** `lint:md` 스크립트를 추가해 `markdownlint-cli2`로 `src/site/notes/**/*.md`를 검사하세요(실패해도 빌드는 계속되도록 `build`에는 넣지 마세요).
3. **(★★)** `npm run build:analyze`를 만들어 빌드 후 `dist` 안 파일 종류별 용량을 출력하는 Node 스크립트를 실행하세요.
4. **(★★★)** `prebuild`에 `npm test`를 넣으면 어떤 장단점이 있는지 서술하세요.
5. **(★★★)** `package.json`의 의존성 중 실제 소스에서 `require`되지 않는 패키지를 찾는 스크립트를 작성하세요(힌트: `grep -r "require(\"이름\")"`).

### 정답 예시

```jsonc
// 1
"clean": "rimraf dist",
"serve": "npx -y serve dist"
```

```js
// 3: scripts/analyze.js  →  "build:analyze": "npm run build && node scripts/analyze.js"
const fs = require("fs"), path = require("path");
const stats = {};
for (const f of fs.readdirSync("dist", { recursive: true })) {
  const p = path.join("dist", f);
  if (!fs.statSync(p).isFile()) continue;
  const ext = path.extname(f) || "(none)";
  stats[ext] = (stats[ext] || 0) + fs.statSync(p).size;
}
console.table(Object.entries(stats).sort((a, b) => b[1] - a[1])
  .map(([ext, b]) => ({ ext, KB: (b / 1024).toFixed(1) })));
```

4번 해설: 장점 — 테스트 실패 시 배포를 막음. 단점 — 빌드 시간 증가, 콘텐츠만 바꾼(노트 추가) 배포도 테스트에 막힘. 그래서 이 프로젝트는 테스트를 별도 단계(개발자 로컬/PR)로 분리했습니다.

---

## 16. 체크리스트

- [ ] `^`, `~`, 0.x 버전 범위를 정확히 해석한다
- [ ] lock 파일의 역할과 `npm ci`의 차이를 안다
- [ ] `node_modules/.bin`이 PATH에 들어가는 원리를 안다
- [ ] pre/post 훅이 언제 실행되는지 안다
- [ ] `npm-run-all`의 순차/병렬 조합으로 파이프라인을 설계할 수 있다
- [ ] Windows 호환을 위해 `cross-env`, `rimraf`가 필요한 이유를 안다

← [2장](02_Nodejs_런타임과_모듈.md) · [4장. HTML·CSS·SCSS →](04_HTML_CSS_SCSS.md)
