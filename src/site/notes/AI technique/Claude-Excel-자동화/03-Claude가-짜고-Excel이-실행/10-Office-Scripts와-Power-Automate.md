---
{"dg-publish":true,"permalink":"/ai-technique/claude-excel/03-claude-excel/10-office-scripts-power-automate/","title":"10장. Office Scripts와 Power Automate","tags":["claude","excel","office-scripts","power-automate","typescript","예약실행"],"dg-note-properties":{"title":"10장. Office Scripts와 Power Automate","part":"III부. Claude가 짜고 Excel이 실행한다","chapter":10,"level":"중급","time":"45분","tags":["claude","excel","office-scripts","power-automate","typescript","예약실행"]}}
---


# 10장. Office Scripts와 Power Automate: 클라우드에서 예약 실행

> [!info] 필요 환경
> - 회사(업무용) Microsoft 365 계정, OneDrive 또는 SharePoint
> - Excel 웹 또는 Microsoft 365 데스크톱의 **자동화(Automate)** 탭
> - Power Automate (예약 실행에 필요, 회사 라이선스에 따라 다름)
> - 예제: `examples/ch10/지점별집계.ts`

> [!note] 실행 검증 범위
> 이 장의 TypeScript 코드는 문법과 논리를 검토했고, Excel 웹에서 실행하게 됩니다. `집계` 시트의 합계는 `매출` 시트 매출액 합계와 같아야 합니다.

## 학습 목표

- VBA와 Office Scripts의 차이를 알고 언제 무엇을 쓸지 고를 수 있다.
- Claude에게 Office Scripts 코드를 받아 Excel 웹에서 실행할 수 있다.
- Power Automate로 스크립트를 예약 실행하고 결과를 메일로 받는 흐름을 만들 수 있다.

## 10.1 Office Scripts는 클라우드 시대의 매크로

| | VBA | Office Scripts |
|---|---|---|
| 언어 | VBA | TypeScript (JavaScript 계열) |
| 실행 위치 | 내 PC의 Excel 데스크톱 | Excel 웹, Microsoft 365 데스크톱 |
| 파일 위치 | 어디든 | OneDrive / SharePoint |
| 예약 실행 | 내 PC가 켜져 있어야 함 (19장) | **Power Automate로 PC 없이** |
| 할 수 없는 일 | 웹에서 실행 | 다른 파일 직접 열기, 화면 대화상자 |

Office Scripts의 가장 큰 장점은 **내 PC가 꺼져 있어도 클라우드에서 돌아간다**는 점입니다. 매일 아침 7시에 집계 시트를 갱신하고 결과를 메일로 보내는 일을, PC를 켜 두지 않고도 할 수 있습니다.

## 10.2 프롬프트

```prompt
Excel Office Scripts(TypeScript) 코드를 짜 줘. Excel 웹의 자동화 탭에 붙여 넣을 거야.

## 통합 문서 구조
- '매출' 시트 A1부터 데이터, 1행 머리글
- 열 중에 '지점'과 '매출액'이 있음 (열 위치는 바뀔 수 있으니 머리글 이름으로 찾아 줘)

## 할 일
1. 지점별 매출액 합계를 계산한다
2. '집계' 시트를 지우고 새로 만들어 지점, 매출액을 매출액 큰 순으로 쓴다. 맨 아래 합계 행
3. 머리글 남색 배경 흰 글씨, 금액 #,##0, 열 너비 자동
4. D1에 "갱신: 날짜 시간"을 쓴다
5. 총매출을 반환한다 (Power Automate에서 메일 본문에 쓸 거야)

## 제약
- '매출' 시트나 필요한 열이 없으면 알기 쉬운 한국어 오류 메시지로 멈춘다
- Office Scripts에서 지원하지 않는 API(파일 시스템 접근, alert 등)는 쓰지 않는다
```

"열 위치는 바뀔 수 있으니 머리글 이름으로 찾아 줘"라는 문장 하나로, 누군가 열을 하나 끼워 넣어도 깨지지 않는 코드를 받을 수 있습니다.

## 10.3 Claude가 만든 코드

<!-- include: examples/ch10/지점별집계.ts typescript -->
```typescript
/**
 * 10장 예제: Office Scripts — '매출' 표를 지점별로 집계해 '집계' 시트를 다시 만든다.
 * 실행 위치: Excel 웹 또는 Microsoft 365 데스크톱의 [자동화] 탭 > 새 스크립트
 * Power Automate에서 '스크립트 실행' 동작으로 예약 실행할 수 있다.
 * 전제: 통합 문서가 OneDrive/SharePoint에 있고, '매출' 시트의 A1부터 데이터가 있다.
 * 반환값: 총매출(Power Automate에서 메일 본문에 사용)
 * 검증 상태: 문법·논리 검토 완료. Excel 웹에서 실행하세요.
 */
function main(workbook: ExcelScript.Workbook): number {
  const src = workbook.getWorksheet("매출");
  if (!src) {
    throw new Error("'매출' 시트가 없습니다.");
  }
  const values = src.getUsedRange().getValues();
  const header = values[0].map(v => String(v));
  const iBranch = header.indexOf("지점");
  const iAmount = header.indexOf("매출액");
  if (iBranch < 0 || iAmount < 0) {
    throw new Error("'지점' 또는 '매출액' 열을 찾을 수 없습니다.");
  }

  // 1) 지점별 합계
  const totals = new Map<string, number>();
  for (let r = 1; r < values.length; r++) {
    const b = String(values[r][iBranch]);
    const a = Number(values[r][iAmount]) || 0;
    if (!b) continue;
    totals.set(b, (totals.get(b) ?? 0) + a);
  }

  // 2) '집계' 시트 다시 만들기
  workbook.getWorksheet("집계")?.delete();
  const out = workbook.addWorksheet("집계");
  const rows: (string | number)[][] = [["지점", "매출액"]];
  [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([b, a]) => rows.push([b, a]));
  const grand = [...totals.values()].reduce((s, v) => s + v, 0);
  rows.push(["합계", grand]);

  const rng = out.getRangeByIndexes(0, 0, rows.length, 2);
  rng.setValues(rows);
  out.getRange("A1:B1").getFormat().getFont().setBold(true);
  out.getRange("A1:B1").getFormat().getFill().setColor("#1F4E78");
  out.getRange("A1:B1").getFormat().getFont().setColor("#FFFFFF");
  out.getRangeByIndexes(1, 1, rows.length - 1, 1).setNumberFormatLocal("#,##0");
  out.getRangeByIndexes(rows.length - 1, 0, 1, 2).getFormat().getFont().setBold(true);
  out.getRange("A:B").getFormat().autofitColumns();

  // 3) 실행 기록 남기기
  out.getRange("D1").setValue(`갱신: ${new Date().toLocaleString("ko-KR")}`);

  return grand;
}
```
<!-- /include -->

`main` 함수의 첫 번째 매개변수 `workbook`이 지금 열린 통합 문서입니다. 반환 형식(`: number`)을 지정하면 Power Automate에서 그 값을 다음 단계로 넘길 수 있습니다.

## 10.4 Excel 웹에서 실행하기

1. `한빛테크_매출_2025.xlsx`를 OneDrive에 올리고 Excel 웹에서 엽니다.
2. **자동화 > 새 스크립트**를 누릅니다.
3. 편집기의 기본 코드를 지우고 위 코드를 붙여 넣은 뒤, 스크립트 이름을 `지점별집계`로 바꿔 저장합니다.
4. **실행**을 누릅니다. `집계` 시트가 생기고, 합계가 4,050,923,870이면 성공입니다.

오류가 나면 편집기 아래 **출력** 창에 메시지와 줄 번호가 나옵니다. 그대로 복사해 Claude에게 보여 주세요.

## 10.5 Power Automate로 매일 아침 실행하기

Power Automate의 클라우드 흐름으로 다음을 만듭니다.

```mermaid
flowchart LR
    A["되풀이<br/>평일 07:30"] --> B["Excel Online<br/>스크립트 실행<br/>(지점별집계)"]
    B --> C["Outlook<br/>메일 보내기<br/>본문: 총매출 = result"]
```

1. Power Automate(make.powerautomate.com)에서 **만들기 > 예약된 클라우드 흐름**을 선택합니다.
2. 반복 주기를 **1일**, 요일을 월~금, 시각을 07:30으로 정합니다.
3. **새 단계 > Excel Online (Business) > 스크립트 실행**을 추가하고 위치(OneDrive), 파일, 스크립트(`지점별집계`)를 고릅니다.
4. **새 단계 > Office 365 Outlook > 메일 보내기(V2)**를 추가합니다. 본문에 동적 콘텐츠 **result**를 넣습니다.
5. 저장하고 **테스트 > 수동으로**를 눌러 한 번 실행해 봅니다.

> [!tip] 흐름 설계도 Claude에게 물어보세요
> Power Automate는 화면 클릭으로 만들지만, 어떤 동작을 어떤 순서로 놓을지는 Claude에게 물어볼 수 있습니다. "매일 아침 OneDrive의 엑셀에서 스크립트를 실행하고, 총매출이 전날보다 20% 이상 떨어지면 팀장에게 경고 메일을 보내는 Power Automate 흐름을 단계별로 설계해 줘. 동작 이름은 한국어 화면 기준으로" 처럼 요청하면 단계별 설계도를 받을 수 있습니다.

## 10.6 Office Scripts의 한계

- **다른 통합 문서를 직접 열 수 없습니다.** 여러 파일을 합치려면 Power Automate가 파일을 하나씩 열어 스크립트에 데이터를 넘기는 방식으로 설계해야 해서 복잡해집니다. 파일 병합은 9장의 Power Query가 낫습니다.
- **실행 시간 제한**이 있습니다. 수만 행 이상을 셀 단위로 처리하면 시간 초과가 날 수 있습니다. `getValues()`로 한 번에 읽고 `setValues()`로 한 번에 쓰는 방식(위 코드가 그렇게 합니다)을 쓰세요.
- 관리자가 기능을 꺼 두었을 수 있습니다. **자동화** 탭이 없으면 IT 부서에 문의하세요.

## 검증 체크포인트

> [!warning] 검증 체크포인트
> - [ ] `집계` 시트의 합계 = `매출` 시트의 매출액 합계 (4,050,923,870)
> - [ ] 스크립트를 두 번 실행해도 오류 없이 `집계` 시트가 다시 만들어진다.
> - [ ] `매출` 시트에서 열 하나를 앞에 끼워 넣고 실행해도 결과가 같다.
> - [ ] Power Automate 흐름의 실행 기록에서 성공을 확인했고, 메일의 숫자가 시트와 같다.

## 연습문제

1. 스크립트를 고쳐서 지점별 합계 옆에 **전체 대비 비중(%)** 열을 추가해 달라고 요청해 보세요.
2. 메일 본문에 총매출뿐 아니라 **1위 지점 이름**도 넣고 싶습니다. 스크립트와 흐름을 어떻게 바꿔야 할까요?
3. 이 일을 VBA로 하면 무엇이 불편할까요?

> [!success]- 해답
> 1. 예시: "집계 시트에 C열 '비중'을 추가해 줘. 각 지점 매출액 ÷ 합계, 0.0% 형식. 합계 행의 비중은 100.0%." 수식(`=B2/$B$14`)으로 넣을지 값으로 넣을지도 지정하세요.
> 2. 반환 형식을 숫자 하나에서 객체로 바꿔 달라고 요청합니다: "main이 { total: number, topBranch: string }을 반환하게 바꿔 줘." Power Automate의 스크립트 실행 동작은 객체의 각 속성을 동적 콘텐츠로 따로 보여 줍니다.
> 3. VBA는 내 PC의 Excel이 켜져 있어야 하므로 매일 아침 자동 실행하려면 PC를 켜 두고 작업 스케줄러를 써야 합니다(19장). 휴가 중이거나 PC가 꺼져 있으면 실행되지 않습니다.

---

이전 장: [[AI technique/Claude-Excel-자동화/03-Claude가-짜고-Excel이-실행/09-Power-Query-지점-파일-자동-병합\|9장. Power Query: 지점 파일 자동 병합]] · 다음 장: [[AI technique/Claude-Excel-자동화/03-Claude가-짜고-Excel이-실행/11-견적서와-거래명세서-일괄-생성\|11장. 견적서와 거래명세서 일괄 생성]]
