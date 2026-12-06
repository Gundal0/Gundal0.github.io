---
{"dg-publish":true,"permalink":"/ai-technique/claude-excel/publish/readme/","dg-note-properties":{}}
---


# publish — 출판 도구 모음

| 파일 | 역할 |
|---|---|
| `metadata.yaml` | 책 제목, 저자, 판 정보, PDF 글꼴. **제목·저자는 여기서만 바꾸면 됩니다** (`title`과 `book-title`을 같이 바꾸세요) |
| `chapters.txt` | 책에 들어갈 파일 순서 |
| `parts/` | 부(Part) 표제지 |
| `callouts.lua` | Obsidian 콜아웃·링크·그림 경로를 출판용으로 바꾸는 Pandoc 필터 |
| `epub.css` | EPUB 스타일 |
| `latex-header.tex` | PDF 코드 줄바꿈, 한글 줄바꿈 설정 |
| `build.sh` / `build.bat` | 빌드 스크립트 (결과: `dist/`) |
| `check_links.py` | 깨진 링크·그림 경로 검사 |
| `sync_includes.py` | 본문 속 예제 코드를 `examples/`의 실제 파일과 동기화, 장별 `프롬프트.md` 생성 |

## 빌드

```bash
bash publish/build.sh        # EPUB + DOCX
bash publish/build.sh pdf    # + PDF (XeLaTeX, fvextra, 한글 글꼴 필요)
```

Windows에서는 `publish\build.bat` (EPUB + DOCX). PDF는 DOCX를 Word에서 PDF로 저장하는 방법이 가장 간단합니다.

## 원고를 고친 뒤 순서

1. 예제 코드를 고쳤다면 `python publish/sync_includes.py`로 본문 갱신
2. `python publish/check_links.py`로 링크 검사
3. `bash publish/build.sh pdf`로 빌드 후 `dist/` 확인

## 알려진 사항

- Pandoc이 `ko.yaml` 번역 파일 경고를 낼 수 있습니다. 결과물에는 영향이 없습니다.
- Mermaid 다이어그램은 출판본에서 코드 블록으로 남습니다. 그림이 필요하면 부록 E.5를 참고하세요.
- `metadata.yaml`의 `CJKmainfont`는 xeCJK 패키지가 있을 때만 주석을 푸세요.
