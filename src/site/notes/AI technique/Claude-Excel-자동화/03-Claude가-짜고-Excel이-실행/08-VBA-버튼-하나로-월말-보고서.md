---
{"dg-publish":true,"permalink":"/ai-technique/claude-excel/03-claude-excel/08-vba/","title":"8장. VBA: 버튼 하나로 월말 보고서 만들기","tags":["claude","excel","vba","매크로","보고서자동화"],"dg-note-properties":{"title":"8장. VBA: 버튼 하나로 월말 보고서 만들기","part":"III부. Claude가 짜고 Excel이 실행한다","chapter":8,"level":"중급","time":"60분","tags":["claude","excel","vba","매크로","보고서자동화"]}}
---


# 8장. VBA: 버튼 하나로 월말 보고서 만들기

> [!info] 필요 환경
> - Excel 데스크톱 (Windows 권장, Mac도 대부분 동작), 개발 도구 탭 (3장)
> - Claude 무료 요금제도 가능 (코드 생성만 하므로 파일 업로드 불필요)
> - 예제: `examples/data/한빛테크_매출_2025.xlsx`, `examples/ch08/월말보고서.bas`
> - 정답 비교: `examples/ch05/월간매출보고서_2025-12.xlsx`

> [!note] 실행 검증 범위
> 이 장의 VBA 코드는 문법과 논리를 검토했지만, Microsoft Excel에서만 실행되므로 독자의 Excel에서 실행하게 됩니다. 12월 결과의 지점별 매출은 5장의 정답 파일과 같아야 합니다.

## 학습 목표

- Claude에게 VBA 매크로를 요청하는 작업 지시서를 쓸 수 있다.
- 받은 코드를 Excel에 넣고, 버튼에 연결하고, 실행할 수 있다.
- 오류가 나면 오류 메시지와 상황을 Claude에게 전달해서 고칠 수 있다.

## 8.1 왜 아직도 VBA인가

VBA는 오래된 언어지만, 회사 PC에서 **아무것도 설치하지 않고** 쓸 수 있는 자동화 도구라는 점에서 여전히 강력합니다. Claude 시대에 VBA의 단점(배우기 어렵고 문법이 낡음)은 거의 사라졌습니다. 코드는 Claude가 짜기 때문입니다.

| 장점 | 단점 |
|---|---|
| 설치 불필요, 모든 Windows Excel에서 동작 | Excel 웹에서는 동작하지 않음 (→ 10장 Office Scripts) |
| 버튼 하나로 실행, Claude 없이 반복 | 매크로 보안 설정이 필요 (21장) |
| 열려 있는 Excel 화면을 직접 조작 | 수십만 행 이상은 느림 (→ 9장 Power Query, 13장 Python) |

## 8.2 프롬프트

7장에서 배운 대로, VBA를 받을 때는 데이터를 올릴 필요가 없습니다. 구조와 규칙만 정확히 적습니다.

```prompt
## 역할과 상황
Excel VBA 매크로를 만들어 줘. 나는 VBA를 읽을 줄은 모르고, 붙여 넣고 실행만 할 수 있어.

## 통합 문서 구조
- `매출` 시트: 1행 머리글, A 주문번호, B 주문일(날짜), C 지점, D 권역, E 담당자, F 고객코드, G 고객사,
  H 제품코드, I 수량, J 단가, K 할인율, L 매출액. 약 2,500행, 2025년 데이터
- `예산` 시트: 1행 머리글, A 지점, B 월(1~12 숫자), C 목표매출

## 할 일
1. 실행하면 보고서를 만들 월(1~12)을 입력받는다.
2. `보고서_2025-MM` 시트를 만든다. 이미 있으면 지우고 다시 만든다.
3. 예산 시트의 지점 순서대로 지점, 매출, 목표, 달성률, 차이를 쓴다.
   - 매출: 해당 월에 주문일이 속한 매출액 합계
   - 달성률 = 매출/목표 (엑셀 수식으로), 차이 = 매출-목표 (엑셀 수식으로)
4. 맨 아래 합계 행
5. 서식: 머리글 남색 배경 흰 글씨, 금액 #,##0, 달성률 0.0%, 차이 음수 빨간색,
   달성률 90% 미만 연한 빨강 / 100% 이상 연한 초록 조건부 서식
6. 보고서 시트를 새 통합 문서로 복사해 원본과 같은 폴더에 `월말보고서_2025-MM.xlsx`로 저장한다.

## 제약
- 매출, 예산 시트는 읽기만 한다
- 속도를 위해 화면 갱신을 끄고, 끝나면 반드시 다시 켠다 (오류가 나도)
- 오류가 나면 오류 번호와 내용을 메시지 상자로 보여 준다
- 프로시저 이름, 변수 이름은 영어로 (한글 문자열과 주석은 괜찮음)
- 주석은 한국어로, 단계마다 달아 줘

## 검증 방법
12월로 실행했을 때 합계 행 매출이 575,255,470이어야 해.
```

> [!tip] "이름은 영어로"를 넣는 이유
> VBA는 한글 프로시저 이름도 동작하지만, Windows의 지역 설정이 한국어가 아닌 PC에서 파일을 열면 이름이 깨질 수 있습니다. 문자열과 주석만 한글로 쓰면 이런 문제를 피할 수 있습니다.

## 8.3 Claude가 만든 코드

아래는 위 프롬프트로 받은 코드를 정리한 것입니다(`examples/ch08/월말보고서.bas`). 코드를 다 이해할 필요는 없지만, 주석을 따라 **무슨 일을 하는지**는 읽어 보세요. 나중에 수정을 요청할 때 도움이 됩니다.

<!-- include: examples/ch08/월말보고서.bas vba -->
```vba
'==========================================================================
' 8장 예제: 버튼 하나로 월말 보고서 만들기
' 대상 통합 문서: 한빛테크_매출_2025.xlsx (시트: 매출, 예산)
' 동작:
'   1) 보고할 월을 입력받는다
'   2) "보고서_YYYY-MM" 시트를 새로 만든다 (이미 있으면 지우고 다시)
'   3) 지점별 매출, 목표, 달성률, 차이를 계산해 표로 쓴다
'   4) 서식과 조건부 서식을 적용하고, 결과를 새 통합 문서(.xlsx)로 저장한다
' 안전 장치: 원본 시트는 읽기만 하며, 저장은 항상 새 파일로 한다.
' 검증 상태: 문법·논리 검토 완료. Microsoft 365 Excel(Windows)에서 실행하세요.
'==========================================================================
Option Explicit

Public Sub CreateMonthlyReport()
    Dim wsS As Worksheet, wsB As Worksheet, wsR As Worksheet
    Dim m As Variant, lastS As Long, lastB As Long
    Dim branches As Object, r As Long, i As Long, key As Variant
    Dim sheetName As String, savePath As String

    On Error GoTo ErrHandler

    Set wsS = ThisWorkbook.Worksheets("매출")
    Set wsB = ThisWorkbook.Worksheets("예산")

    m = Application.InputBox("보고서를 만들 월(1~12)을 입력하세요.", "월말 보고서", Month(Date) - 1, Type:=1)
    If m = False Then Exit Sub
    If m < 1 Or m > 12 Then
        MsgBox "1에서 12 사이의 숫자를 입력하세요.", vbExclamation
        Exit Sub
    End If

    Application.ScreenUpdating = False
    Application.Calculation = xlCalculationManual

    sheetName = "보고서_2025-" & Format(m, "00")
    Application.DisplayAlerts = False
    On Error Resume Next
    ThisWorkbook.Worksheets(sheetName).Delete
    On Error GoTo ErrHandler
    Application.DisplayAlerts = True

    Set wsR = ThisWorkbook.Worksheets.Add(After:=ThisWorkbook.Worksheets(ThisWorkbook.Worksheets.Count))
    wsR.Name = sheetName

    ' --- 지점 목록 (예산 시트 기준, 등장 순서 유지)
    lastB = wsB.Cells(wsB.Rows.Count, 1).End(xlUp).Row
    Set branches = CreateObject("Scripting.Dictionary")
    For r = 2 To lastB
        If wsB.Cells(r, 2).Value = m Then
            If Not branches.Exists(wsB.Cells(r, 1).Value) Then
                branches.Add wsB.Cells(r, 1).Value, wsB.Cells(r, 3).Value   ' 지점 -> 목표
            End If
        End If
    Next r

    ' --- 머리글
    With wsR
        .Range("A1").Value = "한빛테크 2025년 " & m & "월 지점별 실적"
        .Range("A1").Font.Size = 16
        .Range("A1").Font.Bold = True
        .Range("A3:E3").Value = Array("지점", "매출", "목표", "달성률", "차이")
        With .Range("A3:E3")
            .Font.Bold = True
            .Font.Color = RGB(255, 255, 255)
            .Interior.Color = RGB(31, 78, 120)
            .HorizontalAlignment = xlCenter
        End With
    End With

    ' --- 지점별 계산: SUMIFS를 워크시트 함수로 호출 (주문일이 해당 월인 행)
    lastS = wsS.Cells(wsS.Rows.Count, 1).End(xlUp).Row
    Dim startD As Date, endD As Date
    startD = DateSerial(2025, m, 1)
    endD = DateSerial(2025, m + 1, 1)

    i = 4
    For Each key In branches.Keys
        wsR.Cells(i, 1).Value = key
        wsR.Cells(i, 2).Value = Application.WorksheetFunction.SumIfs( _
            wsS.Range("L2:L" & lastS), _
            wsS.Range("C2:C" & lastS), key, _
            wsS.Range("B2:B" & lastS), ">=" & CLng(startD), _
            wsS.Range("B2:B" & lastS), "<" & CLng(endD))
        wsR.Cells(i, 3).Value = branches(key)
        wsR.Cells(i, 4).Formula = "=IF(C" & i & "=0,"""",B" & i & "/C" & i & ")"
        wsR.Cells(i, 5).Formula = "=B" & i & "-C" & i
        i = i + 1
    Next key

    ' --- 합계 행
    wsR.Cells(i, 1).Value = "합계"
    wsR.Cells(i, 2).Formula = "=SUM(B4:B" & i - 1 & ")"
    wsR.Cells(i, 3).Formula = "=SUM(C4:C" & i - 1 & ")"
    wsR.Cells(i, 4).Formula = "=B" & i & "/C" & i
    wsR.Cells(i, 5).Formula = "=B" & i & "-C" & i
    wsR.Range("A" & i & ":E" & i).Font.Bold = True

    ' --- 서식
    wsR.Range("B4:C" & i).NumberFormat = "#,##0"
    wsR.Range("E4:E" & i).NumberFormat = "#,##0;[Red]-#,##0"
    wsR.Range("D4:D" & i).NumberFormat = "0.0%"
    With wsR.Range("D4:D" & i - 1).FormatConditions
        .Delete
        .Add(Type:=xlCellValue, Operator:=xlLess, Formula1:="=0.9").Interior.Color = RGB(248, 203, 173)
        .Add(Type:=xlCellValue, Operator:=xlGreaterEqual, Formula1:="=1").Interior.Color = RGB(198, 239, 206)
    End With
    wsR.Columns("A:E").AutoFit

    Application.Calculation = xlCalculationAutomatic

    ' --- 새 통합 문서로 저장 (원본과 같은 폴더)
    savePath = ThisWorkbook.Path & Application.PathSeparator & "월말보고서_2025-" & Format(m, "00") & ".xlsx"
    wsR.Copy
    Application.DisplayAlerts = False
    ActiveWorkbook.SaveAs Filename:=savePath, FileFormat:=xlOpenXMLWorkbook
    ActiveWorkbook.Close SaveChanges:=False
    Application.DisplayAlerts = True

    Application.ScreenUpdating = True
    MsgBox "완료: " & savePath, vbInformation
    Exit Sub

ErrHandler:
    Application.ScreenUpdating = True
    Application.Calculation = xlCalculationAutomatic
    Application.DisplayAlerts = True
    MsgBox "오류 " & Err.Number & ": " & Err.Description, vbCritical
End Sub
```
<!-- /include -->

코드에서 눈여겨볼 부분은 세 군데입니다.

- **`On Error GoTo ErrHandler`**: 오류가 나면 맨 아래 `ErrHandler`로 건너뛰어 화면 갱신과 계산 모드를 원래대로 돌려놓습니다. 이게 없으면 오류 후 Excel이 멈춘 것처럼 보일 수 있습니다.
- **`SumIfs`의 날짜 조건**: `">=" & CLng(startD)`처럼 날짜를 숫자로 바꿔 조건을 만듭니다. 날짜 조건은 VBA에서 자주 틀리는 부분입니다.
- **`wsR.Copy` 후 `SaveAs`**: 보고서 시트만 새 통합 문서로 복사해 저장하므로 원본은 바뀌지 않습니다.

## 8.4 Excel에 넣고 실행하기

1. `한빛테크_매출_2025.xlsx`의 **사본**을 열고 **다른 이름으로 저장 > Excel 매크로 사용 통합 문서(\*.xlsm)**로 저장합니다.
2. **Alt+F11**로 VBA 편집기를 엽니다.
3. 왼쪽 프로젝트 창에서 통합 문서를 선택하고 **삽입 > 모듈**을 누릅니다.
4. 코드를 붙여 넣습니다. 첫 줄의 `Attribute VB_Name = ...`는 붙여 넣지 않습니다(파일 가져오기 전용 줄).
5. **Alt+F11**로 Excel로 돌아와 **개발 도구 > 매크로**에서 `CreateMonthlyReport`를 선택하고 **실행**합니다.
6. 월 입력 창에 `12`를 입력합니다.

> [!note] .bas 파일 가져오기
> 붙여 넣는 대신 VBA 편집기에서 **파일 > 파일 가져오기**로 `월말보고서.bas`를 불러올 수도 있습니다. 이때 VBA 편집기는 파일을 Windows 기본 인코딩(한국어 Windows는 CP949)으로 읽습니다. 이 책의 `.bas` 파일은 CP949로 저장되어 있지만, 다른 편집기에서 열어 UTF-8로 다시 저장하면 한글이 깨집니다. 한글이 깨지면 붙여 넣기 방식을 쓰세요.

### 버튼에 연결하기

1. **개발 도구 > 삽입 > 단추(양식 컨트롤)**를 선택하고 시트에 그립니다.
2. 매크로 지정 창에서 `CreateMonthlyReport`를 고릅니다.
3. 단추 글자를 "월말 보고서 만들기"로 바꿉니다.

이제 매달 초에 버튼을 누르고 월만 입력하면 됩니다. 2시간 걸리던 일이 1분으로 줄었습니다.

## 8.5 결과 확인하기

12월로 실행하면 `보고서_2025-12` 시트와 `월말보고서_2025-12.xlsx` 파일이 생깁니다. 5장의 정답 파일과 비교합니다.

| 지점 | 매출 | 목표 | 달성률 |
|---|---|---|---|
| 서울강남 | 96,118,920 | 95,300,000 | 100.9% |
| 서울강북 | 62,310,420 | 69,800,000 | 89.3% |
| 인천 | 72,109,900 | 81,400,000 | 88.6% |
| … | … | … | … |
| **합계** | **575,255,470** | **592,200,000** | **97.1%** |

## 8.6 오류가 났을 때

처음 실행에서 오류가 나는 일은 흔합니다. 오류를 Claude에게 전달할 때는 **세 가지**를 같이 주세요.

1. 오류 메시지 전체 (번호 포함)
2. 오류가 난 줄 (VBA 편집기에서 노란색으로 표시된 줄, `디버그` 버튼을 누르면 보임)
3. 그때 상황 (입력한 값, 시트 상태)

```prompt
매크로를 실행했더니 "런타임 오류 '1004': 시트 이름을 다른 시트, 개체 라이브러리 또는 Visual Basic에서 참조하는 통합 문서와 같은 이름으로 바꿀 수 없습니다." 가 나왔어.
노란 줄은 wsR.Name = sheetName 이야.
12월로 두 번째 실행했을 때 났어. 첫 번째는 잘 됐어.
```

이 오류는 기존 시트를 지우는 부분이 실패했을 때 납니다(예: 시트가 보호되어 있을 때). Claude는 원인 후보와 고친 코드를 줄 것입니다. **고친 코드를 받으면 바뀐 부분만 설명해 달라고 하세요.** 전체 코드를 다시 붙여 넣기 전에 무엇이 바뀌었는지 아는 게 좋습니다.

```prompt
고친 코드에서 바뀐 줄만 보여 주고, 왜 바꿨는지 한 줄씩 설명해 줘.
```

## 8.7 기능 추가 요청하기

매크로가 잘 돌면 욕심이 생깁니다. 기능 추가는 **한 번에 하나씩** 요청하세요.

```prompt
CreateMonthlyReport 매크로에 기능 하나를 추가해 줘.
저장한 보고서 파일을 PDF로도 같은 폴더에 저장해 줘. 가로 방향, 한 페이지 너비에 맞춤.
기존 동작은 바꾸지 말고, 추가한 부분에 '추가: PDF 저장' 주석을 달아 줘.
```

## 검증 체크포인트

> [!warning] 검증 체크포인트
> - [ ] 원본(.xlsx)이 아니라 사본(.xlsm)에서 실행했다.
> - [ ] 12월 결과의 합계가 575,255,470이다.
> - [ ] 같은 월로 두 번 실행해도 오류 없이 시트가 다시 만들어진다.
> - [ ] 존재하지 않는 값(0, 13, 빈칸)을 입력했을 때 매크로가 안전하게 멈춘다.
> - [ ] 실행 후 Excel이 정상(화면 갱신, 자동 계산)으로 돌아왔다.

## 연습문제

1. 매크로를 1월로 실행해 보세요. 1월 합계는 얼마인가요? 같은 값을 5장의 `make_monthly_report.py 1`로 만든 정답 파일과 비교하세요.
2. 보고서에 "권역" 열을 추가하고 권역별 소계 행을 넣고 싶습니다. 기능 추가 프롬프트를 써 보세요.
3. 이 매크로가 매출 시트의 데이터가 **2026년**으로 바뀌면 제대로 동작할까요? 코드의 어느 부분을 바꿔야 할까요?

> [!success]- 해답
> 1. 1월 합계는 **226,802,150원**이고, 정답 파일의 `요약!B4`와 같아야 합니다. 두 값이 다르면 날짜 조건(`startD`, `endD`)을 의심하세요.
> 2. 예시: "보고서에 B열로 '권역'을 추가하고(예산 시트에는 권역이 없으니 매출 시트에서 지점별 권역을 찾아서), 권역이 바뀔 때마다 '수도권 소계' 같은 소계 행을 넣어 줘. 소계와 합계는 SUBTOTAL(9, ...) 수식으로, 합계가 소계를 이중으로 더하지 않게 해 줘. 지점 순서는 예산 시트 순서 유지."
> 3. 동작하지 않습니다. `DateSerial(2025, m, 1)`과 시트 이름·파일 이름의 `2025`가 고정되어 있습니다. Claude에게 "연도도 입력받게 바꿔 줘" 또는 "매출 시트 주문일의 최대 연도를 자동으로 쓰게 바꿔 줘"라고 요청하세요. **하드코딩된 연도, 경로, 시트 이름**은 자동화 코드에서 가장 흔한 시한폭탄입니다.

---

이전 장: [[AI technique/Claude-Excel-자동화/02-대화로-자동화/07-데이터를-올리지-않고-자동화하기\|7장. 데이터를 올리지 않고 자동화하기]] · 다음 장: [[AI technique/Claude-Excel-자동화/03-Claude가-짜고-Excel이-실행/09-Power-Query-지점-파일-자동-병합\|9장. Power Query: 지점 파일 자동 병합]]
