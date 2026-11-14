# 15장. Git · GitHub Actions · 배포 — 노트 작성부터 공개 URL까지 자동화

> **난이도**: ★★ → ★★★★
> **선수 지식**: 3장(npm scripts), 5장(YAML)
> **이 장을 마치면**: Obsidian → GitHub → Actions → Pages로 이어지는 배포 파이프라인 전체를 이해하고, 워크플로를 수정·확장(테스트, 캐시, 링크 검사, 미리보기 배포)하며, 문제 발생 시 진단할 수 있다.

---

## 목차

1. [전체 배포 파이프라인](#1-전체-배포-파이프라인)
2. [Git 핵심 개념](#2-git-핵심-개념)
3. [일상 명령어와 브랜치 전략](#3-일상-명령어)
4. [.gitignore와 커밋 대상 판단](#4-gitignore)
5. [GitHub Actions 문법](#5-github-actions-문법)
6. [deploy.yml 한 줄씩 해부](#6-deployyml-해부)
7. [build.yml과 Dependabot](#7-buildyml과-dependabot)
8. [GitHub Pages 동작 원리](#8-github-pages)
9. [Netlify와 Vercel 설정 비교](#9-netlify와-vercel)
10. [워크플로 확장: 테스트·캐시·링크 검사·스케줄](#10-워크플로-확장)
11. [시크릿과 환경 변수](#11-시크릿과-환경-변수)
12. [트러블슈팅](#12-트러블슈팅)
13. [연습 문제](#13-연습-문제)
14. [체크리스트](#14-체크리스트)

---

## 1. 전체 배포 파이프라인

```mermaid
sequenceDiagram
  participant O as Obsidian + Digital Garden 플러그인
  participant G as GitHub 저장소 (main)
  participant A as GitHub Actions
  participant P as GitHub Pages
  participant V as 방문자
  O->>G: Publish (GitHub API로 notes/*.md, img 커밋)
  G->>A: push 이벤트 → deploy.yml 시작
  A->>A: checkout → setup-node 22 → npm install → npm run build
  A->>P: upload-pages-artifact(dist) → deploy-pages
  P-->>V: https://gundal0.github.io
```

> 🔍 Obsidian 플러그인은 로컬 `git`을 쓰지 않고 **GitHub REST API**로 직접 파일을 커밋합니다(그래서 커밋 메시지가 “Published multiple files”). 개발자가 템플릿 코드를 고칠 때는 로컬 `git`을 씁니다. 두 경로가 같은 `main`에 커밋하므로 **pull을 자주** 해야 충돌을 피합니다.

---

## 2. Git 핵심 개념

```
작업 디렉터리 ──git add──▶ 스테이징(Index) ──git commit──▶ 로컬 저장소(.git) ──git push──▶ 원격(GitHub)
      ▲                                                                                  │
      └──────────────────────────── git pull (fetch + merge/rebase) ◀───────────────────┘
```

| 개념 | 설명 |
|---|---|
| 커밋 | 스냅샷 + 메타데이터 + 부모 포인터 (SHA 해시로 식별) |
| 브랜치 | 커밋을 가리키는 움직이는 포인터 |
| HEAD | 현재 체크아웃 위치 |
| 원격(origin) | GitHub 저장소 |
| merge / rebase | 이력 합치기 / 다시 쌓기 |

---

## 3. 일상 명령어

```bash
git clone https://github.com/Gundal0/Gundal0.github.io.git
git status                      # 변경 확인
git diff                        # 변경 내용
git add src/helpers/userSetup.js
git commit -m "feat: youtube fence 지원"
git pull --rebase               # 원격(플러그인 커밋) 먼저 받아 위에 쌓기
git push

git log --oneline --graph -20
git log -- src/site/notes/TOC.md        # 특정 파일 이력
git blame .eleventy.js                  # 줄별 작성 커밋
git show HEAD~1
git restore 파일                         # 작업 변경 취소
git revert <커밋>                        # 되돌리는 새 커밋 (공유 브랜치에서 안전)
git stash / git stash pop                # 임시 보관
```

**브랜치 전략 (개인 가든)**

```bash
git switch -c feature/korean-search      # 기능 브랜치
# ... 작업 & 커밋 ...
git push -u origin feature/korean-search
gh pr create --fill                      # PR → build.yml이 빌드 검사
# 머지되면 main push → deploy.yml이 배포
```

**커밋 메시지 규칙(Conventional Commits)**

```
feat: 한국어 2-gram 검색 인코더
fix: 표 안 위키링크 \| 처리
docs: 아키텍처 문서 추가
refactor: isExternalHref 모듈 분리
test: naturalCompare 경계값
chore: 의존성 업데이트
```

**업스트림 템플릿 업데이트 받기**

```bash
git remote add upstream https://github.com/oleeskild/digitalgarden.git
git fetch upstream
git merge upstream/main     # 충돌 시 custom-style.scss, userSetup.js 등 사용자 파일은 내 것 유지
```

> 💡 Obsidian 플러그인의 “Update template” 기능은 `plugin-info.json`의 `filesToDelete/filesToAdd`와 업스트림 파일을 이용해 PR을 만들어 줍니다. 수동 병합과 같은 일을 자동화한 것입니다.

---

## 4. .gitignore

```gitignore
node_modules
dist
src/site/styles/theme.*.css
src/site/styles/_theme.*.css      # 빌드 때 get-theme.js가 다시 받음
src/site/_includes/plugins/        # pluginLoader가 생성하는 복사본
.cache
_site/
**/.DS_Store
```

| 커밋한다 | 커밋하지 않는다 |
|---|---|
| 소스, 노트, 이미지, `package-lock.json`, 워크플로 | `node_modules`, 빌드 결과(`dist`), 생성 파일, OS 파일, 비밀 정보 |

> 원칙: **재생성 가능한 것은 커밋하지 않는다.** 단 lock 파일은 “재현성”을 위해 커밋합니다(3장).

---

## 5. GitHub Actions 문법

```yaml
name: 워크플로 이름

on:                                  # 트리거
  push:
    branches: [main]
    paths: ["src/**", "package*.json"]    # 이 경로가 바뀔 때만
  pull_request:
  workflow_dispatch:                 # 수동 실행 버튼
  schedule:
    - cron: "0 18 * * *"             # 매일 UTC 18시 (KST 03시)

permissions:                         # GITHUB_TOKEN 권한 (최소 권한 원칙)
  contents: read

concurrency:                         # 동시 실행 제어
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

env:                                 # 전역 환경 변수
  NODE_VERSION: 22

jobs:
  build:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [20, 22]               # 매트릭스: 조합마다 job 실행
    steps:
      - uses: actions/checkout@v5    # 마켓플레이스 액션
      - uses: actions/setup-node@v5
        with:
          node-version: ${{ matrix.node }}
          cache: npm
      - name: 설치
        run: npm ci
      - name: 조건부 단계
        if: github.event_name == 'push'
        run: echo "push 이벤트"
      - id: info
        run: echo "count=$(ls src/site/notes | wc -l)" >> "$GITHUB_OUTPUT"
      - run: echo "노트 폴더 항목 ${{ steps.info.outputs.count }}개"

  deploy:
    needs: build                     # 의존 관계
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - run: echo deploy
```

| 개념 | 설명 |
|---|---|
| workflow | `.github/workflows/*.yml` 하나 |
| job | 독립 러너(VM)에서 실행, 기본 병렬, `needs`로 순서 |
| step | job 안의 순차 단계 (`uses` 또는 `run`) |
| action | 재사용 단계 (`owner/repo@버전`) |
| 표현식 | `${{ ... }}` — `github`, `env`, `secrets`, `steps`, `matrix`, `needs` 컨텍스트 |
| artifact | job 간 파일 전달 |

---

## 6. deploy.yml 해부

```yaml
name: Deploy Digital Garden to GitHub Pages

on:
  push:
    branches: [main]          # ① main에 푸시될 때 (Obsidian publish 포함)
  workflow_dispatch:          # ② Actions 탭에서 수동 재배포

permissions:
  contents: read              # ③ 코드 읽기만
  pages: write                # ④ Pages 배포 권한
  id-token: write             # ⑤ OIDC 토큰 발급 → deploy-pages가 Pages에 인증

concurrency:
  group: pages
  cancel-in-progress: true    # ⑥ 연속 publish 시 이전 빌드 취소, 최신만 배포

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22    # ⑦ package.json engines(22.x)와 일치
          cache: npm          # ⑧ ~/.npm 캐시 (lock 파일 해시 키)
      - run: npm install
      - run: npm run build    # ⑨ prebuild → get-theme → sass ∥ eleventy
      - uses: actions/configure-pages@v6
      - uses: actions/upload-pages-artifact@v5
        with:
          path: ./dist        # ⑩ dist를 tar로 묶어 artifact 업로드

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages      # ⑪ 저장소 Environments에 기록, 보호 규칙 가능
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v5   # ⑫ artifact를 Pages에 게시
```

> 💡 **build/deploy 분리 이유**: deploy job만 `github-pages` 환경과 Pages 권한을 사용 → 권한 범위 최소화, 실패 지점 구분, 재배포 용이.

**저장소 설정 필수**: Settings → Pages → Build and deployment → Source: **GitHub Actions**.

---

## 7. build.yml과 Dependabot

```yaml
# build.yml (요약)
on:
  push: { branches: ["main"] }
  pull_request: { branches: ["main"] }
jobs:
  build:
    runs-on: ubuntu-22.04
    strategy:
      matrix:
        node-version: [20.x]
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with: { node-version: ${{ matrix.node-version }}, cache: 'npm' }
      - run: npm install
      - run: npm run build --if-present
```

관찰과 개선점:

| 관찰 | 영향 | 개선 |
|---|---|---|
| Node 20 vs engines 22.x | 배포 환경과 다른 버전에서 검사 | `[22.x]` 또는 `[20.x, 22.x]` 매트릭스 |
| `actions/*@v3` (구버전) | 지원 종료된 Node 런타임 경고 | v4/v5로 |
| `npm test` 없음 | 테스트 회귀를 못 잡음 | 테스트 단계 추가 |
| main push 시 deploy와 중복 빌드 | 러너 시간 낭비 | `pull_request`만 트리거 |

**Dependabot** (`.github/dependabot.yml`): 주기적으로 업데이트 PR을 생성 → build.yml이 검사 → 사람이 머지. 이 프로젝트의 실제 설정:

```yaml
version: 2
updates:
  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
    ignore:
      - dependency-name: "@sindresorhus/slugify"      # 2.x는 ESM 전용 → require 불가 (3장 4절)
      - dependency-name: "@11ty/eleventy-plugin-rss"
        versions: [ "^1.2.0" ]
```

> 💡 `ignore`는 “알고 있는 호환성 문제”를 문서화하는 역할도 합니다. 개선한다면 `package-ecosystem: "github-actions"` 항목을 추가해 워크플로의 `actions/*@v3` 같은 구버전도 자동 갱신하게 할 수 있습니다.

---

## 8. GitHub Pages

| 항목 | 내용 |
|---|---|
| 사용자 사이트 | 저장소 이름 `<user>.github.io` → `https://<user>.github.io/` (루트 경로) |
| 프로젝트 사이트 | 다른 이름 → `https://<user>.github.io/<repo>/` (하위 경로! 절대 경로 `/styles/..` 깨짐 → Eleventy `pathPrefix` 필요) |
| 404 | `dist/404.html`을 자동 사용 |
| 정적 파일만 | 서버 코드·리다이렉트 규칙·커스텀 헤더 불가 |
| 커스텀 도메인 | Settings → Pages → Custom domain + DNS CNAME, `dist/CNAME` 파일 |
| HTTPS | 자동 |

> 🔍 이 저장소는 `Gundal0.github.io`라는 **사용자 사이트**라서 모든 절대 경로(`/notes/...`, `/graph.json`)가 그대로 동작합니다. 같은 템플릿을 `my-garden` 같은 이름으로 만들면 링크가 깨지므로 주의하세요.
> 🔍 `.env`의 `SITE_BASE_URL`이 비어 있으면 `feed.xml`이 생성되지 않고 sitemap의 `<loc>`도 상대 경로가 됩니다. `SITE_BASE_URL=gundal0.github.io`로 설정하면 `meta.js`가 `https://`를 붙여 줍니다.

---

## 9. Netlify와 Vercel

```toml
# netlify.toml
[build]
  publish = "dist"
  command = "npm install && npm run build"

[[redirects]]
  from = "/api/*"
  to = "/.netlify/functions/:splat"   # 서버리스 함수 (예전 검색 API의 흔적)
  status = 200

[[redirects]]
  from = "/*"
  to = "/404"
  status = 404                        # 없는 경로 → 404 페이지
```

```json
// vercel.json
{
  "outputDirectory": "dist",
  "installCommand": "npm install",
  "buildCommand": "npm run build",
  "devCommand": "npm run start",
  "routes": [
    { "handle": "filesystem" },
    { "src": "/(.*)", "status": 404, "dest": "/404" }
  ]
}
```

| | GitHub Pages | Netlify | Vercel |
|---|---|---|---|
| 설정 | Actions YAML | `netlify.toml` | `vercel.json` |
| PR 미리보기 배포 | 직접 구성 | 자동 | 자동 |
| 리다이렉트/헤더 | ✗ | ✓ | ✓ |
| 서버리스 함수 | ✗ | ✓ | ✓ |
| 비용(개인) | 무료 | 무료 티어 | 무료 티어 |

> ⚠️ `vercel.json`의 `devCommand: "npm run start"` — `package.json`에 `start` 스크립트가 없습니다. 템플릿의 오래된 흔적이며 `vercel dev`를 쓰려면 `"start": "npm run dev"`를 추가해야 합니다. 이처럼 **설정 파일 간 불일치**를 찾아내는 것도 코드 리딩의 일부입니다.

---

## 10. 워크플로 확장

### 10.1 테스트 + 캐시 + 빌드 산출물 크기 리포트

```yaml
# .github/workflows/ci.yml
name: CI
on:
  pull_request:
    branches: [main]
permissions:
  contents: read
jobs:
  test-and-build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm test
      - name: eleventy-img 캐시
        uses: actions/cache@v4
        with:
          path: .cache
          key: eleventy-cache-${{ hashFiles('src/site/img/**') }}
      - run: npm run build
      - name: 산출물 요약
        run: |
          echo "### 빌드 결과" >> "$GITHUB_STEP_SUMMARY"
          echo "- HTML: $(find dist -name '*.html' | wc -l)개" >> "$GITHUB_STEP_SUMMARY"
          echo "- 전체 크기: $(du -sh dist | cut -f1)" >> "$GITHUB_STEP_SUMMARY"
          echo "- searchIndex.json: $(du -h dist/searchIndex.json | cut -f1)" >> "$GITHUB_STEP_SUMMARY"
```

### 10.2 깨진 링크 검사

```yaml
      - name: 내부 링크 검사
        run: |
          npx -y linkinator dist --recurse --skip "^https?://(?!localhost)" --silent
```

또는 빌드 결과의 `is-unresolved` 링크 개수 집계:

```yaml
      - run: |
          count=$(grep -ro 'is-unresolved' dist --include=*.html | wc -l)
          echo "미해결 위키링크: $count" >> "$GITHUB_STEP_SUMMARY"
```

### 10.3 정기 재빌드

```yaml
on:
  schedule:
    - cron: "17 21 * * *"   # 매일 KST 06:17 — "오늘 날짜" 기반 Bases 쿼리(today())를 갱신
```

> 💡 Bases의 `today()`/`now()`는 **빌드 시각** 기준입니다. 정적 사이트는 다시 빌드하지 않으면 “오늘”이 갱신되지 않으므로 정기 재빌드가 필요할 수 있습니다.

---

## 11. 시크릿과 환경 변수

```yaml
- run: npm run build
  env:
    SITE_BASE_URL: ${{ vars.SITE_BASE_URL }}          # 저장소 Variables (공개 설정값)
    SOME_API_TOKEN: ${{ secrets.SOME_API_TOKEN }}     # 저장소 Secrets (마스킹됨)
```

| 종류 | 위치 | 용도 |
|---|---|---|
| `.env` | 저장소 파일 | 이 프로젝트의 기본 설정 (비밀 아님) |
| Actions Variables | Settings → Secrets and variables → Variables | 환경별 설정값 |
| Actions Secrets | 〃 → Secrets | 토큰·키 (로그에서 `***`로 가려짐) |
| `GITHUB_TOKEN` | 자동 | 저장소 API (권한은 `permissions`로 제한) |

> 2장 6절: dotenv는 이미 설정된 환경 변수를 덮어쓰지 않으므로, **Actions에서 주입한 값이 `.env`보다 우선**합니다. 운영/미리보기 설정을 분리할 때 유용합니다.

---

## 12. 트러블슈팅

| 증상 | 확인 | 원인/해결 |
|---|---|---|
| 배포는 성공했는데 변경이 안 보임 | 브라우저 강력 새로고침, Actions 로그 시각 | 캐시 / 이전 빌드가 취소됨(concurrency) |
| `npm install` 실패 | 로그의 `ERESOLVE` | 의존성 충돌 → lock 갱신 또는 `--legacy-peer-deps`(임시) |
| Eleventy `DuplicatePermalinkOutputError` | 어떤 두 파일인지 로그에 표시 | 같은 permalink, 같은 파일명(다른 폴더), 홈 노트 2개 |
| `JavaScript heap out of memory` | | `NODE_OPTIONS=--max-old-space-size` 확인, 이미지 동시성 |
| 이미지 단계에서 실패 | `[image] Skipping` 경고 | 손상 이미지 → 원본 사용(빌드는 계속) |
| 테마 다운로드 실패 | `get-theme` 단계 | `THEME` URL 확인, 네트워크 |
| Pages 404 | Settings → Pages Source | “GitHub Actions”로 설정됐는지 |
| 로컬은 되는데 CI 실패 | Node 버전, 대소문자 | macOS는 파일명 대소문자 무시, Linux는 구분! (`Note.md` vs `note.md`) |

로컬에서 CI 재현:

```bash
nvm use 22
rm -rf node_modules dist && npm ci && npm run build
# 또는 act (https://github.com/nektos/act) 로 워크플로를 도커에서 실행
```

---

## 13. 연습 문제

1. **(★★)** `build.yml`을 Node 22, actions v5, `npm ci` + `npm test` + `npm run build`로 현대화하고 PR에서만 실행되게 하세요.
2. **(★★)** 10.1의 빌드 요약에 “노트 수 / 미해결 링크 수 / 가장 큰 HTML 5개”를 추가하세요.
3. **(★★★)** PR마다 `dist`를 artifact로 업로드하고, PR 코멘트에 다운로드 링크를 남기는 워크플로를 작성하세요(`actions/upload-artifact`, `actions/github-script`).
4. **(★★★)** Netlify에 같은 저장소를 연결해 PR 미리보기 배포를 활성화하고, GitHub Pages와 응답 헤더 차이(`curl -I`)를 비교하세요.
5. **(★★★★)** 노트 변경만 있는 커밋(`src/site/notes/**`)과 코드 변경 커밋을 구분해, 코드 변경일 때만 테스트를 돌리는 워크플로를 `paths` 필터와 `dorny/paths-filter`로 각각 구현하고 장단점을 비교하세요.

### 정답 예시 (1)

```yaml
name: Check build
on:
  pull_request:
    branches: [main]
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm test
      - run: npm run build
```

---

## 14. 체크리스트

- [ ] Obsidian publish → Actions → Pages 흐름을 그릴 수 있다
- [ ] add/commit/pull --rebase/push와 브랜치·PR 흐름을 쓸 수 있다
- [ ] 재생성 가능한 파일을 커밋하지 않는 원칙을 안다
- [ ] workflow/job/step/action, `needs`, `permissions`, `concurrency`를 설명할 수 있다
- [ ] deploy.yml의 각 줄과 Pages 설정(Source: GitHub Actions)을 안다
- [ ] 사용자 사이트 vs 프로젝트 사이트의 경로 차이를 안다
- [ ] Variables/Secrets/.env의 우선순위를 안다
- [ ] 대소문자·Node 버전 같은 CI 전용 실패를 진단할 수 있다

**더 읽을거리**: *Pro Git* (무료, https://git-scm.com/book/ko/v2) · GitHub Actions 문서 · GitHub Pages 문서

← [14장](14_FlexSearch_Mermaid_Prism_Lucide_MathJax.md) · [16장. 종합 프로젝트 →](16_종합프로젝트_가든_플러그인_개발.md)
