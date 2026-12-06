---
{"dg-publish":true,"permalink":"/ai-technique/claude-excel/04-claude/14-excel/","title":"14장. 실행 중인 Excel 제어와 PPT·Word·메일 보고서","tags":["claude","excel","xlwings","python-pptx","python-docx","보고서"],"dg-note-properties":{"title":"14장. 실행 중인 Excel 제어와 PPT·Word·메일 보고서","part":"IV부. Claude가 파일을 직접 다룬다","chapter":14,"level":"고급","time":"70분","tags":["claude","excel","xlwings","python-pptx","python-docx","보고서"]}}
---


# 14장. 실행 중인 Excel 제어와 PPT·Word·메일 보고서 만들기

> [!info] 필요 환경
> - Claude Code, Python 3.10+
> - 14.2절: Windows 또는 Mac에 Microsoft Excel 설치, `pip install xlwings`
> - 14.3절: `pip install matplotlib python-pptx python-docx`
> - 예제: `examples/ch14/xlwings_refresh.py`, `excel_to_reports.py`
> - 입력: `examples/ch13/연간집계_2025.xlsx` (13장 결과)

> [!note] 실행 검증 범위
> `excel_to_reports.py`는 실행해서 PPT, Word, 메일 초안, 차트 이미지가 만들어지는 것을 확인했습니다. `xlwings_refresh.py`는 Excel이 설치된 PC에서만 동작하므로 문법과 논리만 검토했습니다.

## 학습 목표

- openpyxl(파일 편집)과 xlwings(실행 중인 Excel 조작)의 차이를 알고 골라 쓸 수 있다.
- Excel의 새로 고침, 재계산, PDF 내보내기를 Python에서 실행할 수 있다.
- 엑셀 집계 결과로 PPT 요약, Word 보고서, 메일 초안을 한 번에 만들 수 있다.

## 14.1 파일을 편집할까, Excel을 조종할까

13장의 스크립트는 openpyxl로 엑셀 **파일**을 직접 읽고 썼습니다. Excel 프로그램은 필요 없었습니다. 그런데 이런 일은 파일만 편집해서는 할 수 없습니다.

- Power Query 쿼리와 피벗 테이블 **새로 고침** (9장에서 만든 쿼리를 자동으로 새로 고치기)
- 수식을 **계산**한 결과 읽기
- Excel의 기능으로 **PDF 내보내기**
- 이미 만들어 둔 **VBA 매크로 실행**

이런 일에는 **xlwings**를 씁니다. xlwings는 내 PC에 설치된 Excel을 Python에서 조종합니다. 사람이 Excel을 열고 클릭하는 일을 대신한다고 생각하면 됩니다.

| | openpyxl | xlwings |
|---|---|---|
| Excel 설치 | 필요 없음 | **필요** (Windows/Mac) |
| 수식 계산 | 안 함 | Excel이 계산 |
| 쿼리·피벗 새로 고침 | 불가 | 가능 |
| 서버·클라우드 실행 | 가능 | 불가 |
| 속도 | 빠름 | Excel을 띄우므로 느림 |

## 14.2 xlwings로 새로 고침, 재계산, PDF 내보내기

9장의 Power Query나 5장의 보고서 템플릿처럼 **Excel 안에서 계산되는 파일**을 자동으로 갱신하고 PDF로 내보내는 스크립트입니다.

```prompt
xlwings로 다음을 하는 스크립트 xlwings_refresh.py를 만들어 줘.
1. 인자로 받은 엑셀 파일을 연다 (Excel 창이 보이게)
2. 모든 쿼리와 피벗을 새로 고치고, 비동기 쿼리가 끝날 때까지 기다린 뒤 재계산
3. '요약' 시트의 B4(총매출), B7(달성률)을 읽어 화면에 출력
4. '요약' 시트만 같은 이름의 PDF로 저장
5. 저장하고 Excel 종료. 중간에 오류가 나도 Excel은 반드시 종료
```

<!-- include: examples/ch14/xlwings_refresh.py python -->
```python
"""
14장 예제: xlwings로 '실행 중인 Excel'을 제어하기
- 열려 있는 통합 문서의 모든 쿼리/피벗을 새로 고치고, 요약 셀 값을 읽어 오고, PDF로 내보냅니다.
- Windows 또는 Mac에 Microsoft Excel이 설치되어 있어야 합니다(openpyxl과의 차이).
설치: pip install xlwings
실행: python xlwings_refresh.py "C:\\한빛테크\\월간매출보고서_2025-12.xlsx"
검증 상태: 문법·논리 검토 완료. Excel이 설치된 PC에서 실행하세요.
"""
import sys
from pathlib import Path

import xlwings as xw

path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("월간매출보고서_2025-12.xlsx")

app = xw.App(visible=True, add_book=False)     # 동작을 눈으로 확인하려면 visible=True
try:
    wb = app.books.open(str(path))
    wb.api.RefreshAll()                         # Power Query, 피벗 등 모두 새로 고침
    app.api.CalculateUntilAsyncQueriesDone()    # 비동기 쿼리가 끝날 때까지 대기 (Windows)
    app.calculate()

    ws = wb.sheets["요약"]
    total = ws.range("B4").value
    rate = ws.range("B7").value
    print(f"총매출 {total:,.0f}원, 목표 달성률 {rate:.1%}")

    pdf = path.with_suffix(".pdf")
    ws.to_pdf(str(pdf))                         # 요약 시트만 PDF로
    wb.save()
    print("PDF 저장:", pdf)
finally:
    app.quit()
```
<!-- /include -->

`try ... finally` 구조가 중요합니다. 오류가 나도 `finally` 아래의 `app.quit()`이 실행되어 Excel이 백그라운드에 남지 않습니다. Excel이 보이지 않는 상태로 계속 떠 있으면 다음 실행 때 파일이 잠겨 있다는 오류가 납니다.

> [!tip] 기존 VBA 매크로를 Python에서 실행하기
> 8장에서 만든 매크로도 xlwings로 부를 수 있습니다. `wb.macro("CreateMonthlyReport")()`처럼 씁니다. 다만 매크로에 `InputBox`가 있으면 사람이 입력할 때까지 멈추므로, Claude에게 "월을 인자로 받는 버전의 매크로를 따로 만들어 줘"라고 요청하세요.

## 14.3 엑셀 결과로 PPT, Word, 메일 초안 만들기

집계는 엑셀로 끝나지 않습니다. 대부분 PPT 한 장, Word 보고서, 메일로 이어집니다. 이 마지막 단계까지 자동화해 봅니다.

```prompt
13장 결과인 연간집계_2025.xlsx로 다음을 만드는 스크립트 excel_to_reports.py를 만들어 줘.

입력 시트: 월별추이(월, 매출액, 주문수, 전월대비), 지점x월(지점별·월별, 합계 열), 제품TOP10

출력
1. 월별추이.png: 월별 매출 막대 차트, 단위 억 원, 한글 글꼴 (Windows는 맑은 고딕)
2. 연간보고_2025.pptx: 16:9 슬라이드 1장. 왼쪽에 핵심 요약 4줄, 오른쪽에 차트
3. 연간보고_2025.docx: 제목, 핵심 요약(글머리 기호), 차트, 지점별 연간 매출 표
4. 메일초안.txt: 팀장에게 보내는 보고 메일. 제목 줄 포함, 핵심 요약, 첨부 안내

핵심 요약 4줄은 데이터에서 계산해서 만든다 (문장을 지어내지 말 것):
연간 총매출, 최고·최저 월, 매출 1위 지점, 매출 1위 제품

필요 패키지: pandas, openpyxl, matplotlib, python-pptx, python-docx
```

**"핵심 요약은 데이터에서 계산해서 만든다"**는 조건이 중요합니다. 요약 문장의 숫자가 코드로 계산되므로, 다음 달에 데이터가 바뀌면 요약도 자동으로 바뀌고, 숫자를 잘못 옮겨 적는 실수도 없습니다.

실행 결과는 다음과 같습니다.

```bash
python excel_to_reports.py
```

```text
연간 총매출 40.5억 원
최고 월: 12월 (5.75억), 최저 월: 2월 (2.09억)
매출 1위 지점: 서울강남 (6.17억)
매출 1위 제품: CAM-PTZ-30 (5.59억)
생성: 연간보고_2025.pptx, 연간보고_2025.docx, 메일초안.txt, 월별추이.png
```

만들어진 차트 이미지는 다음과 같습니다.

![2025년 월별 매출 차트](/img/user/AI%20technique/Claude-Excel-%EC%9E%90%EB%8F%99%ED%99%94/assets/ch14-monthly-sales.png)

> [!warning] 한글 글꼴
> matplotlib은 기본 글꼴에 한글이 없어서 차트의 한글이 네모(□)로 나옵니다. 스크립트는 `Malgun Gothic`(맑은 고딕), `NanumGothic`, `Noto Sans CJK KR` 순서로 설치된 글꼴을 찾아 씁니다. 차트에 네모가 보이면 Claude에게 "차트 한글이 네모로 나와. 내 PC는 Windows 11이야"라고 알려 주세요.

## 14.4 메일은 초안까지만

메일 초안은 텍스트 파일로 만들었습니다. Outlook으로 바로 보내는 것도 기술적으로는 가능하지만(Windows에서 `win32com`으로 Outlook 조종), 이 책은 **초안까지만** 자동화하기를 권합니다.

- 숫자가 틀린 보고 메일이 팀장에게 자동으로 가는 것은 되돌릴 수 없습니다.
- 받는 사람, 첨부 파일을 잘못 고르는 실수는 사람이 마지막에 보면 쉽게 막을 수 있습니다.

자동 발송이 꼭 필요하다면 19장의 무인 자동화 원칙(검증 통과 시에만 발송, 실패 시 알림)을 먼저 적용하세요.

## 14.5 전체 흐름 연결하기

13장과 14장을 이으면 다음과 같은 파이프라인이 됩니다.

```mermaid
flowchart LR
    A["월별 CSV 12개"] -->|monthly_pipeline.py| B["연간집계_2025.xlsx"]
    B -->|excel_to_reports.py| C["PPT 1장"]
    B --> D["Word 보고서"]
    B --> E["메일 초안"]
    F["보고서 템플릿.xlsx<br/>(쿼리·수식)"] -->|xlwings_refresh.py| G["새로 고침 + PDF"]
```

이 흐름을 버튼 하나, 또는 예약 실행 하나로 묶는 방법은 15장과 19장에서 다룹니다.

## 검증 체크포인트

> [!warning] 검증 체크포인트
> - [ ] PPT와 Word의 핵심 요약 숫자가 `연간집계_2025.xlsx`의 값과 같다.
> - [ ] 차트의 한글이 깨지지 않았다.
> - [ ] xlwings 스크립트 실행 후 작업 관리자에 Excel이 남아 있지 않다.
> - [ ] 메일 초안의 받는 사람, 첨부 파일 이름을 직접 확인했다.

## 연습문제

1. PPT를 1장에서 3장(요약, 지점별, 제품별)으로 늘려 달라는 프롬프트를 써 보세요. 회사 PPT 템플릿을 쓰고 싶다면 무엇을 추가로 알려 줘야 할까요?
2. 핵심 요약에 "전년 대비 증감"을 넣으려면 무엇이 더 필요할까요?
3. openpyxl만 쓸 수 있는 환경(예: 클라우드 서버)에서 수식 결과를 읽어야 한다면 어떤 방법이 있을까요?

> [!success]- 해답
> 1. 예시: "excel_to_reports.py의 PPT를 3장으로 늘려 줘. 2장: 지점별 연간 매출 가로 막대 차트, 3장: 제품 TOP10 표. 회사 템플릿 '한빛_템플릿.pptx'를 열어서 레이아웃 '제목 및 내용'을 써 줘." 템플릿을 쓰려면 템플릿 파일 경로와 **사용할 레이아웃 이름**을 알려 줘야 합니다. 레이아웃 이름을 모르면 "템플릿의 레이아웃 이름 목록을 먼저 출력해 줘"라고 요청하세요.
> 2. 2024년 데이터가 필요합니다. 데이터가 없는데 "전년 대비"를 요청하면 Claude가 숫자를 지어낼 위험이 있으므로, CLAUDE.md나 프롬프트에 "데이터에 없는 기간은 비교하지 않는다"를 넣어 두세요.
> 3. ① 수식 대신 pandas로 같은 값을 계산해 검증, ② LibreOffice를 명령줄로 실행해 재계산한 사본을 읽기(20장 `verify_report.py`의 `--recalc` 옵션), ③ 처음부터 수식이 아닌 값으로 쓰고 수식은 표시용으로만 두기.

---

이전 장: [[AI technique/Claude-Excel-자동화/04-Claude가-파일을-직접-다룬다/13-Claude-Code와-Python으로-대량-처리\|13장. Claude Code와 Python으로 대량 처리하기]] · 다음 장: [[AI technique/Claude-Excel-자동화/04-Claude가-파일을-직접-다룬다/15-대시보드-자동-갱신-파이프라인\|15장. 대시보드 자동 갱신 파이프라인]]
