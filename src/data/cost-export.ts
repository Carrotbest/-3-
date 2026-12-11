import type { CostSheetDoc } from "./cost-sheets"
import { AREA_FACTOR, feeRatePerKg, KG_PER_BALE, LB_PER_KG, yarnFeeBasis, yarnPricePerKg, type FeeGroup } from "./fabric-cost"

/*
 * 원가계산서 엑셀 내보내기.
 *
 * **팀이 쓰던 수기 양식을 그대로 재현한다**(2026-10-21 지시).
 * 칸 배치, 병합, 글꼴과 크기, 테두리, 열 너비와 행 높이, 인쇄 배율까지 원본과 같다.
 * 그 서식을 손으로 옮기면 반드시 어긋나므로 원본에서 **떠낸** 것을 쓴다.
 * 서식표는 `public/templates/cost-sheet-form.json` 이고 값이 들어가는 칸은 비워 두었다.
 * 그 파일에는 단가도 협력사명도 없다. 공개 저장소라 라벨과 서식만 남겼다.
 *
 * **수식을 건다**(R493, 2026-12-11 요구). 받은 사람이 단가나 loss 를 고치면
 * 결과가 따라 움직여야 한다. 식은 `fabric-cost.ts` 의 `computeFabricCost` 를 셀 참조로
 * 옮긴 것이다. **새로 추정한 식을 넣지 말 것.** 누적 마크업이며 `×(1+loss)` 다.
 * 수식 칸에는 계산 결과도 같이 넣는다(`{ formula, result }`). 엑셀이 다시 계산하기
 * 전에도 숫자가 보인다.
 *
 * **양식 칸이 모자라 빠진 줄이 있으면 수식을 걸지 않는다**(`live` 판정). 합계 수식은
 * 시트에 있는 줄만 더하므로 빠진 줄만큼 총액이 웹 화면과 어긋난다. 그 때는 지금까지처럼
 * 계산된 값만 적는다.
 */

const EXCEL_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
const TEMPLATE_URL = `${import.meta.env.BASE_URL}templates/cost-sheet-form.json`

type Edge = "thin" | "hair" | "medium" | "thick" | "double" | "dotted" | "dashed" | null
interface TemplateStyle {
  font: [string | null, number, boolean, string | null]
  fill: string | null
  bd: [Edge, Edge, Edge, Edge]
  bdc: [string | null, string | null, string | null, string | null]
  al: [string | null, string | null, boolean, number]
  nf: string
}
interface CostFormTemplate {
  cols: Record<string, number>
  rows: Record<string, number>
  merges: string[]
  /** 병합 칸의 바깥 테두리. 원본 네 모서리에서 합성해 둔 값이다. 쓰는 이유는 아래 주석 참조. */
  mergeBorders: Record<string, { bd: [Edge, Edge, Edge, Edge]; bdc: [string | null, string | null, string | null, string | null] }>
  page: { scale: number; margins: [number, number, number, number] }
  styles: TemplateStyle[]
  cells: ([string, number] | [string, number, string | number])[]
}

let templateCache: Promise<CostFormTemplate> | null = null
function loadTemplate(): Promise<CostFormTemplate> {
  if (!templateCache) {
    templateCache = fetch(TEMPLATE_URL).then((response) => {
      if (!response.ok) throw new Error("원가계산서 양식을 불러오지 못했습니다.")
      return response.json() as Promise<CostFormTemplate>
    }).catch((error) => { templateCache = null; throw error })
  }
  return templateCache
}

/**
 * 양식의 고정 칸 수. 원본이 병합으로 짜여 있어 줄을 늘리면 아래 칸이 전부 밀린다.
 * 넘치는 건은 싣지 않고 맨 아래에 몇 건이 빠졌는지 적는다. 조용히 버리지 않는다.
 */
const SLOTS: Record<"yarn" | FeeGroup, number[]> = {
  yarn: [10, 11, 12, 13, 14],
  yarnDye: [17, 18],
  knitting: [21],
  dyeing: [24],
  other: [27, 28, 29, 30, 31],
}

/** 원사 단가를 양식의 Ring / Lbs / Kg 세 칸 중 맞는 자리에 넣는다. */
const PRICE_COLUMN: Record<string, "F" | "G" | "H" | null> = {
  "USD/bale": "F", "USD/lb": "G", "USD/kg": "H", "KRW/kg": null,
}

export async function exportCostSheetWorkbook(doc: CostSheetDoc): Promise<Blob> {
  const [loaded, template] = await Promise.all([import("exceljs"), loadTemplate()])
  const ExcelJS = ((loaded as unknown as { default?: typeof loaded }).default ?? loaded)
  const workbook = new ExcelJS.Workbook()
  // 엑셀이 열자마자 수식을 다시 계산하게 한다. 캐시 결과와 화면이 어긋나지 않는다.
  workbook.calcProperties.fullCalcOnLoad = true
  const sheet = workbook.addWorksheet("원가계산서", {
    pageSetup: {
      paperSize: 9, orientation: "portrait", scale: template.page.scale,
      margins: { left: template.page.margins[0], right: template.page.margins[1], top: template.page.margins[2], bottom: template.page.margins[3], header: 0.2, footer: 0.2 },
    },
    views: [{ showGridLines: false }],
  })

  for (const [column, width] of Object.entries(template.cols)) sheet.getColumn(column).width = width
  for (const [row, height] of Object.entries(template.rows)) sheet.getRow(Number(row)).height = height

  const THIN = { style: "thin" as const, color: { argb: "FF9CA3AF" } }
  const MEDIUM = { style: "medium" as const, color: { argb: "FF374151" } }
  const edge = (style: Edge) => {
    if (style === null) return undefined
    return style === "medium" || style === "thick" || style === "double" ? MEDIUM : THIN
  }
  const applyStyles = () => {
    for (const entry of template.cells) {
      const style = template.styles[entry[1]]
      const cell = sheet.getCell(entry[0])
      cell.font = { name: style.font[0] ?? undefined, size: style.font[1], bold: style.font[2], ...(style.font[3] ? { color: { argb: style.font[3] } } : {}) }
      if (style.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: style.fill } }
      const [t, r, b, l] = style.bd
      cell.border = { top: edge(t), right: edge(r), bottom: edge(b), left: edge(l) }
      // 엑셀 XML 은 세로 가운데를 `center` 로 적지만 ExcelJS 는 `middle` 로 받는다.
      // 그대로 넘기면 조용히 버려져 글자가 칸 위쪽에 붙는다. 서식표는 원본 표기를 담고 있다.
      const vertical = style.al[1] === "center" ? "middle" : style.al[1]
      cell.alignment = {
        ...(style.al[0] ? { horizontal: style.al[0] as "left" } : {}),
        ...(vertical ? { vertical: vertical as "top" } : {}),
        wrapText: style.al[2], ...(style.al[3] ? { indent: style.al[3] } : {}),
      }
      if (style.nf && style.nf !== "General") cell.numFmt = style.nf
    }
  }

  applyStyles()
  /**
   * 표가 표로 보이게 데이터 줄의 빠진 선만 메운다.
   *
   * 원본 양식 자체가 투입% 칸(J)과 Price+Loss 칸(K)의 가로선을 빠뜨리고 있어 그대로
   * 떠내면 숫자가 허공에 뜬다. **이미 있는 선은 건드리지 않는다.** 원본의 굵기와 색이
   * 자리마다 다른데 덮으면 그 구분이 사라진다. 병합 칸은 `mergeBorders` 가 병합 뒤에
   * 다시 입히므로 여기서 손대도 그쪽이 이긴다.
   */
  const GRID_ROWS = [
    ...SLOTS.yarn, 15,
    ...SLOTS.yarnDye, 19, ...SLOTS.knitting, 22, ...SLOTS.dyeing, 25, ...SLOTS.other, 32,
    33, 34, 35, 36, 40,
  ]
  const GRID_COLS = ["C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N"]
  for (const row of GRID_ROWS) {
    for (const column of GRID_COLS) {
      const cell = sheet.getCell(`${column}${row}`)
      const box = cell.border ?? {}
      cell.border = { top: box.top ?? THIN, bottom: box.bottom ?? THIN, left: box.left ?? THIN, right: box.right ?? THIN }
    }
  }
  for (const entry of template.cells) if (entry.length > 2) sheet.getCell(entry[0]).value = entry[2] as string | number
  for (const range of template.merges) sheet.mergeCells(range)
  /*
   * 병합 뒤에 바깥 테두리를 대표 칸에 다시 입힌다.
   *
   * 엑셀은 병합 칸의 테두리를 범위를 이루는 칸들의 테두리로 그린다. 원본은 그 테두리를
   * 네 모서리에 나눠 들고 있는데, ExcelJS 는 병합하면서 딸린 칸을 전부 대표 칸 서식으로 덮는다.
   * 그래서 원본 네 모서리에서 합성해 둔 바깥 테두리를 대표 칸에 입혀야 선 굵기가 원본과 같아진다.
   *
   * **서식을 병합 뒤에 통째로 다시 입히면 안 된다.** ExcelJS 는 병합된 칸의 `getCell` 을
   * 대표 칸으로 연결하므로, 딸린 칸에 쓴다고 생각한 서식이 대표 칸을 덮어 글꼴과 정렬까지 날아간다.
   */
  for (const [range, box] of Object.entries(template.mergeBorders ?? {})) {
    const master = sheet.getCell(range.split(":")[0])
    const [t, r, b, l] = box.bd
    master.border = { top: edge(t), right: edge(r), bottom: edge(b), left: edge(l) }
  }

  const { input, result } = doc.sheet
  const lines = result.lines
  const put = (ref: string, value: string | number | Date | null | undefined) => {
    if (value === null || value === undefined || value === "") return
    sheet.getCell(ref).value = value as string | number | Date
  }
  /** 수식 칸. 결과값도 같이 넣어 엑셀이 다시 계산하기 전에도 숫자가 보인다. */
  const putFormula = (ref: string, formula: string, value: number) => {
    sheet.getCell(ref).value = { formula, result: Number.isFinite(value) ? value : 0 }
  }

  /*
   * 자리부터 모두 정한다. 원사 수식이 공정 줄의 loss 칸을 가리키고 공정 수식이 자기보다
   * 뒤에 있는 공정의 loss 칸을 가리키므로, 한 칸이라도 쓰기 전에 어느 공정이 몇 행인지
   * 다 알고 있어야 한다.
   */
  const yarnSlots = SLOTS.yarn
  const yarns = input.yarns.slice(0, yarnSlots.length)
  /** 공정. 묶음마다 양식의 자리와 소계 줄이 정해져 있다. */
  const SUBTOTAL: Record<FeeGroup, { rows: number[]; loss: string; sum: string }> = {
    yarnDye: { rows: SLOTS.yarnDye, loss: "J19", sum: "K19" },
    knitting: { rows: SLOTS.knitting, loss: "J22", sum: "K22" },
    dyeing: { rows: SLOTS.dyeing, loss: "J25", sum: "K25" },
    other: { rows: SLOTS.other, loss: "J32", sum: "K32" },
  }
  const groupItems = (group: FeeGroup) => input.fees
    .map((fee, index) => ({ fee, index, line: lines[input.yarns.length + index] }))
    .filter((item) => item.fee.group === group)
  /** `input.fees` 인덱스 -> 엑셀 행. 양식에 자리가 없어 빠진 공정은 들어가지 않는다. */
  const feeRowAt = new Map<number, number>()
  let dropped = input.yarns.length - yarns.length
  for (const group of Object.keys(SUBTOTAL) as FeeGroup[]) {
    const slot = SUBTOTAL[group]
    const all = groupItems(group)
    const items = all.slice(0, slot.rows.length)
    dropped += all.length - items.length
    items.forEach((item, at) => feeRowAt.set(item.index, slot.rows[at]))
  }
  /*
   * 수식을 걸어도 되는가. 빠진 줄이 하나라도 있으면 합계 수식이 그만큼 적게 더해
   * 웹 화면과 총액이 갈린다. 환율이나 gr/yd 가 0 이면 나누기가 터진다. 그 때는 값만 적는다.
   */
  const live = dropped === 0 && input.fxRate > 0 && result.grPerYd > 0

  /* 머리 */
  put("E2", new Date(doc.at))
  put("L2", input.fxRate)
  put("E3", doc.buyer)
  put("L3", doc.owner)
  put("E4", doc.styleNo)
  put("E5", doc.storageNo ?? "")
  put("E6", doc.flNo)
  put("E7", [doc.construction, doc.blend?.labelText].filter(Boolean).join("   "))
  put("J5", input.gsm)
  put("L5", input.widthInch)
  // gr/yd = ROUND(gsm × 1.3935 × 폭inch ÷ 60). computeFabricCost 의 grPerYd 와 같은 식이다.
  if (live) putFormula("M5", `ROUND(J5*${AREA_FACTOR}*L5/60,0)`, result.grPerYd)
  else put("M5", Math.round(result.grPerYd))

  /*
   * 원사.
   * H 는 $/kg 환산 칸이다. Ring($/bale)·Lbs($/lb) 로 들어온 단가도 여기서 kg 으로 모으고
   * I 와 K 가 H 를 본다. 그래서 F 나 G 를 고치면 결과가 따라 움직인다.
   * I = H × 이 원사에 걸리는 loss 전부. K = I × 투입% ÷ 100.
   */
  yarns.forEach((yarn, index) => {
    const row = yarnSlots[index]
    const line = lines[index]
    put(`D${row}`, yarn.name)
    const column = PRICE_COLUMN[yarn.priceUnit] ?? null
    if (column) put(`${column}${row}`, yarn.price)
    const perKg = yarnPricePerKg(yarn.price, yarn.priceUnit, input.fxRate)
    if (yarn.priceUnit === "USD/kg") put(`H${row}`, yarn.price)
    else if (!live) put(`H${row}`, perKg)
    else if (yarn.priceUnit === "USD/bale") putFormula(`H${row}`, `F${row}/${KG_PER_BALE}`, perKg)
    else if (yarn.priceUnit === "USD/lb") putFormula(`H${row}`, `G${row}*${LB_PER_KG}`, perKg)
    // 원화 원사 단가는 양식에 칸이 없다. 금액을 수식 안에 두어 환율만이라도 따라가게 한다.
    else putFormula(`H${row}`, `${yarn.price}/$L$2`, perKg)

    // 원사 그룹 공정(선염·연사·인팅)은 그 원사에 체크가 있을 때만 걸린다.
    // 편직·염색·기타는 전부 걸린다. computeFabricCost 의 yarnValues 게이트와 같은 판정이다.
    const factors: string[] = []
    let downstream = 1
    input.fees.forEach((fee, feeIndex) => {
      if (fee.group === "yarnDye") {
        const flagged = yarnFeeBasis(fee) === "twist" ? yarn.twisted : yarn.yarnDyed
        if (!flagged) return
      }
      downstream *= 1 + fee.loss / 100
      const feeRow = feeRowAt.get(feeIndex)
      if (feeRow) factors.push(`(1+J${feeRow}/100)`)
    })
    if (live) putFormula(`I${row}`, [`H${row}`, ...factors].join("*"), perKg * downstream)
    else put(`I${row}`, line?.perKg != null && yarn.ratio ? line.perKg / (yarn.ratio / 100) : null)
    put(`J${row}`, yarn.ratio)
    if (live) putFormula(`K${row}`, `I${row}*J${row}/100`, line?.perKg ?? 0)
    else put(`K${row}`, line?.perKg ?? 0)
    put(`L${row}`, [yarn.yarnDyed ? "선염" : "", yarn.twisted ? "연사" : ""].filter(Boolean).join("·"))
  })
  const yarnFirst = yarnSlots[0]
  const yarnLast = yarnSlots[yarnSlots.length - 1]
  const ratioTotal = yarns.reduce((sum, yarn) => sum + yarn.ratio, 0)
  const yarnTotal = yarns.reduce((sum, _yarn, index) => sum + (lines[index]?.perKg ?? 0), 0)
  if (live) {
    putFormula("J15", `SUM(J${yarnFirst}:J${yarnLast})`, ratioTotal)
    putFormula("K15", `SUM(K${yarnFirst}:K${yarnLast})`, yarnTotal)
  } else {
    put("J15", ratioTotal)
    put("K15", yarnTotal)
  }

  /*
   * 공정.
   * I 는 $/kg 칸이다. 원화 단가는 양식 머리글이 "원화단가" 인 M 칸에 그대로 두고 I 가
   * 거기서 환산한다. K = I × 자기보다 **뒤에 있는** 공정들의 loss 전부. 자기 loss 는 안 먹는다.
   * computeFabricCost 의 feeValues 와 같다. 시트의 줄 순서가 아니라 input.fees 순서다.
   */
  for (const group of Object.keys(SUBTOTAL) as FeeGroup[]) {
    const slot = SUBTOTAL[group]
    const items = groupItems(group).slice(0, slot.rows.length)
    items.forEach((item) => {
      const row = feeRowAt.get(item.index)
      if (!row) return
      put(`D${row}`, [item.fee.label, item.fee.remark].filter(Boolean).join(" · "))
      const ratePerKg = feeRatePerKg(item.fee.rate, item.fee.unit, input.fxRate, result.grPerYd)
      if (item.fee.unit === "KRW/kg" || item.fee.unit === "KRW/yd") put(`M${row}`, item.fee.rate)
      if (!live) put(`I${row}`, ratePerKg)
      else if (item.fee.unit === "KRW/kg") putFormula(`I${row}`, `M${row}/$L$2`, ratePerKg)
      else if (item.fee.unit === "KRW/yd") putFormula(`I${row}`, `M${row}/$L$2/$M$5*1000`, ratePerKg)
      else if (item.fee.unit === "USD/yd") putFormula(`I${row}`, `${item.fee.rate}/$M$5*1000`, ratePerKg)
      else put(`I${row}`, item.fee.rate)
      put(`J${row}`, item.fee.loss)
      const later: string[] = []
      input.fees.forEach((_fee, feeIndex) => {
        if (feeIndex <= item.index) return
        const feeRow = feeRowAt.get(feeIndex)
        if (feeRow) later.push(`(1+J${feeRow}/100)`)
      })
      if (live) putFormula(`K${row}`, [`I${row}`, ...later].join("*"), item.line?.perKg ?? 0)
      else put(`K${row}`, item.line?.perKg ?? 0)
      put(`L${row}`, item.fee.mill ?? "")
    })
    const lossSum = items.reduce((sum, item) => sum + item.fee.loss, 0)
    const feeSum = items.reduce((sum, item) => sum + (item.line?.perKg ?? 0), 0)
    const first = slot.rows[0]
    const last = slot.rows[slot.rows.length - 1]
    /*
     * 소계 loss 칸의 서식이 `0%` 다. 100 으로 나눈 값을 넣어야 3 이 3% 로 보인다.
     * 그냥 3 을 넣으면 300% 로 뜬다. 지금까지 그랬다.
     */
    if (live) {
      putFormula(slot.loss, `SUM(J${first}:J${last})/100`, lossSum / 100)
      putFormula(slot.sum, `SUM(K${first}:K${last})`, feeSum)
    } else {
      put(slot.loss, lossSum / 100)
      put(slot.sum, feeSum)
    }
  }

  /* 결과. 원본은 K 가 $/kg, M 이 $/yd, N 이 ₩/yd 다. */
  const profit = input.profitPct ?? 0
  const totalKrwPerYd = Math.round(result.totalPerYd * input.fxRate)
  if (live) {
    putFormula("K33", "ROUND(K15+K19+K22+K25+K32,2)", result.netPerKg)
    putFormula("M33", "K33*$M$5/1000", result.netPerYd)
    putFormula("N33", "ROUND(M33*$L$2,0)", result.netKrwPerYd)
    putFormula("K34", `ROUND(K33/${LB_PER_KG},2)`, result.netPerLb)
    // 이익률은 사람이 고치는 칸이다. 0 이어도 적어 둔다. 숫자를 바꾸면 아래가 따라 움직인다.
    put("I35", profit)
    putFormula("K35", "K33*I35/100", result.totalPerKg - result.netPerKg)
    putFormula("M35", "K35*$M$5/1000", result.totalPerYd - result.netPerYd)
    putFormula("K36", "K33+K35", result.totalPerKg)
    putFormula("M36", "M33+M35", result.totalPerYd)
    putFormula("N36", "ROUND(M36*$L$2,0)", totalKrwPerYd)
    putFormula("N35", "N36-N33", totalKrwPerYd - result.netKrwPerYd)
    // 보험·운임·수수료는 웹이 받지 않는 값이다. 0 으로 채우지 않고 비워 사람이 적게 둔다.
    // CIF 는 그래서 이익 포함 값과 같다. 나중에 웹이 이 셋을 받으면 여기도 같이 더한다.
    putFormula("K40", "K36", result.totalPerKg)
    putFormula("M40", "M36", result.totalPerYd)
    putFormula("N40", "N36", totalKrwPerYd)
    putFormula("K43", `K40/${LB_PER_KG}`, result.totalPerKg / LB_PER_KG)
  } else {
    put("K33", result.netPerKg)
    put("M33", result.netPerYd)
    put("N33", result.netKrwPerYd)
    put("K34", result.netPerLb)
    if (profit !== 0) {
      put("I35", profit)
      put("K35", result.totalPerKg - result.netPerKg)
      put("M35", result.totalPerYd - result.netPerYd)
      put("N35", totalKrwPerYd - result.netKrwPerYd)
      put("K36", result.totalPerKg)
      put("M36", result.totalPerYd)
      put("N36", totalKrwPerYd)
    } else {
      put("K36", result.netPerKg)
      put("M36", result.netPerYd)
      put("N36", result.netKrwPerYd)
    }
    put("K40", profit !== 0 ? result.totalPerKg : result.netPerKg)
    put("M40", profit !== 0 ? result.totalPerYd : result.netPerYd)
    put("N40", profit !== 0 ? totalKrwPerYd : result.netKrwPerYd)
    put("K43", (profit !== 0 ? result.totalPerKg : result.netPerKg) / LB_PER_KG)
  }

  if (doc.note?.trim()) put("D44", doc.note.trim())
  put("C45", `${doc.version === 0 ? "임시" : `v${doc.version}`}  ·  ${new Date(doc.at).toLocaleString("ko-KR")}  ·  ${doc.by}`)
  if (dropped > 0) put("C46", `※ 양식 칸이 모자라 ${dropped}건을 싣지 못했습니다. 웹 화면에서 전부 확인하세요.`)

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], { type: EXCEL_MIME })
}

export function costSheetFileName(doc: CostSheetDoc): string {
  const date = new Date(doc.at)
  const stamp = `${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`
  const key = (doc.flNo || doc.styleNo).trim().replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "")
  return `원가_${key ? `${key}_` : ""}${stamp}_${doc.version === 0 ? "임시" : `v${doc.version}`}.xlsx`
}
