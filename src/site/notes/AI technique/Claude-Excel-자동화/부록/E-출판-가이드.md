---
{"dg-publish":true,"permalink":"/ai-technique/claude-excel//e/","title":"부록 E. 출판 가이드: Obsidian에서 PDF·EPUB까지","tags":["부록","출판","pandoc","obsidian"],"dg-note-properties":{"title":"부록 E. 출판 가이드: Obsidian에서 PDF·EPUB까지","tags":["부록","출판","pandoc","obsidian"]}}
---


# 부록 E. 출판 가이드: Obsidian에서 PDF·EPUB까지

이 책의 원고는 Obsidian 볼트로 구성되어 있으며, `publish/` 폴더의 설정으로 Pandoc을 이용해 EPUB, Word(.docx), PDF로 변환할 수 있습니다.

## E.1 볼트 구조

```text
Claude-Excel-자동화/
├── 00-표지.md, 00-목차.md, 00-머리말.md
├── 01-시작하기/ … 06-믿을-수-있는-자동화/     ← 본문 22장
├── 부록/                                     ← 부록 A~E
├── examples/                                 ← 장별 예제 파일
├── assets/                                   ← 그림
└── publish/
    ├── metadata.yaml        ← 제목, 저자, 판 정보 (여기서 바꾸면 모든 출력에 반영)
    ├── chapters.txt         ← 책에 들어갈 파일 순서
    ├── callouts.lua         ← Obsidian 콜아웃 → 출판용 상자 변환 필터
    ├── epub.css             ← EPUB 스타일
    ├── build.sh / build.bat ← 빌드 스크립트
    └── README.md
```

## E.2 이 원고가 지키는 Markdown 규칙

출판 호환성을 위해 원고는 다음 규칙을 따릅니다.

| 요소 | 원고의 쓰임 | Obsidian | Pandoc 출판 |
|---|---|---|---|
| 링크 | 표준 `[텍스트](경로.md)` | 정상 동작 | 책 안에서는 장 제목 텍스트로 남음 |
| 콜아웃 | `> [!tip] 제목` | 색 상자 | `callouts.lua`가 제목 있는 상자로 변환 |
| 접힌 콜아웃 | `> [!success]- 해답` | 접혀 있음 | 펼친 상태로 출력 |
| 다이어그램 | ` ```mermaid ` | 그림으로 표시 | 코드 블록으로 남음 (E.5 참고) |
| frontmatter | 장별 title, part, level, tags | 속성으로 표시 | 빌드 시 무시 (메타데이터는 metadata.yaml) |
| 코드 | ` ```vba `, ` ```python `, ` ```prompt ` 등 | 강조 표시 | 강조 표시 (prompt는 일반 코드 상자) |

위키링크(`[[...]]`)와 Obsidian 전용 임베드(`![[...]]`)는 쓰지 않았습니다.

## E.3 준비

1. **Pandoc** 3.x를 설치합니다(pandoc.org).
2. PDF가 필요하면 다음 중 하나를 설치합니다.
   - **XeLaTeX** (TeX Live 또는 MiKTeX) + 한글 글꼴 (Noto Sans CJK KR, 나눔고딕 등)
   - 또는 Word 파일로 출력한 뒤 Word에서 PDF로 저장 (가장 간단)

## E.4 빌드하기

볼트 최상위 폴더에서 실행합니다.

```bash
# macOS / Linux
bash publish/build.sh          # EPUB + DOCX
bash publish/build.sh pdf      # PDF도 함께 (XeLaTeX 필요)
```

```bat
REM Windows
publish\build.bat
```

결과는 `publish/dist/` 폴더에 생깁니다.

- `Claude로-Excel-업무-자동화하기.epub`
- `Claude로-Excel-업무-자동화하기.docx`
- `Claude로-Excel-업무-자동화하기.pdf` (선택)

## E.5 다이어그램을 그림으로 넣으려면

Pandoc은 Mermaid 코드를 그림으로 바꾸지 않습니다. 출판본에 다이어그램을 그림으로 넣으려면 둘 중 하나를 고르세요.

1. **mermaid-filter** 같은 Pandoc 필터를 설치해 빌드 명령에 추가합니다(Node.js 필요).
2. Obsidian에서 각 다이어그램을 이미지로 내보내 `assets/`에 저장하고, 출판용 사본에서 코드 블록을 이미지 링크로 바꿉니다.

## E.6 Obsidian에서 바로 PDF로 내보내기

장 하나를 빠르게 PDF로 만들 때는 Obsidian의 **파일 메뉴 > PDF로 내보내기**를 쓰면 됩니다. 콜아웃과 Mermaid가 화면 그대로 출력됩니다. 책 전체를 한 권으로 묶으려면 Pandoc 빌드를 쓰세요.

## E.7 출판 전 점검표

- [ ] `publish/metadata.yaml`의 제목, 저자, 판 정보, 날짜를 확인했다.
- [ ] 제품 이름, 메뉴, 요금제 정보를 출간 시점 기준으로 다시 확인했다(머리말의 "바뀌는 것" 참고).
- [ ] 모든 예제 스크립트를 `examples/ch03/make_dataset.py`부터 다시 실행해 본문의 숫자와 같은지 확인했다.
- [ ] 깨진 링크가 없다 (`publish/check_links.py` 실행).
- [ ] 상표 표기(표지)를 확인했다.
