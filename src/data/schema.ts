/* schema.ts — 데이터 계약
   IA_화면구성_v7 DEVELOPMENT 17개 항목 기준 */

export interface DevRecordSource {
  sheet: string
  row: number
}

/** DD 원본의 확장 기술데이터. 값이 없으면 필드 자체를 생략한다. */
export interface DevTechnical {
  /** DD 64열 중 개발 DETAIL 원본 식별값. 상단 요약 필드와 별도로 원문을 보존한다. */
  development?: { developer?: string; co?: string; developmentNo?: string }
  /** 첨부 작업지시서에서 생성된 행의 중복 등록 방지용 원본 식별값. */
  intakeSource?: { kind: "zaji"; requestKey: string; optionKey: string }
  /** FABRIC REQUEST 옵션과의 연결. 연결 정보는 DD 행 한쪽에만 저장한다. */
  requestLink?: { reqId: string; lineId: string }
  // 공정 작업처 (DD 공정 SCHEDULE 그룹의 Mill 컬럼)
  mills?: { yarn?: string; knitting?: string; dyeing?: string; finishing?: string }
  // 공정별 완료일 (기존 processReached 판정에 쓰는 Status 원본값)
  processDates?: { yarn?: string; knitting?: string; dyeing?: string; finishing?: string }
  /**
   * GD MES 공정 카드에서 받은 실적(R490). `gdProcessCard` 컬렉션이 원본이고 여기 있는 것은
   * 사본이다. DD MASTER 가 자동으로 채운다. 사람이 고치지 않는다.
   *
   * 값이 없는 칸은 빈 문자열이다. `undefined` 를 넣으면 Firestore 가 키를 거부한다(R340).
   */
  gdProcess?: {
    arrangement?: string
    preSetting?: string
    pDyeing?: string
    cDyeing?: string
    netDry?: string
    tenter?: string
    tumble?: string
    inspection?: string
    /** 카드의 마지막 단계 이름. 현재 어디까지 왔는지 한 줄로 보여 줄 때 쓴다. */
    lastStep?: string
    /** 공정 경로. 빈 칸이 왜 비었는지 설명한다. 텀블을 안 거치는 원단이 43% 다. */
    route?: string
  }
  /** @deprecated R492. 옮기기가 끝나면 비는 자리다. 다음 배포에서 뺀다. 새로 읽지 마라. */
  targetDates?: { yarn?: string; knitting?: string; dyeing?: string; finishing?: string }
  /** 개발 건 별칭(Project). DD의 Style No. 오른쪽 열에서 사람이 적는 웹 전용 값. */
  project?: string
  /** 납기 구분(R375). `"지정"`이면 사업부나 1팀이 준 납기다. 비면 우리가 정한 값이다. */
  dueDateFixed?: string
  // 개발 사양
  yarnDetail?: string
  arrangeNo?: string
  finishing?: string[]
  /** Finishing A~D의 빈 칸 위치까지 유지하기 위한 원본 슬롯. */
  finishingSlots?: { a?: string; b?: string; c?: string; d?: string }
  sampleDates?: { fds?: string; yds?: string }
  /**
   * FDS/YDS 요청서의 BODY 값. 비어 있으면 `opt`에서 만든다(B01, B02...).
   * GD가 작지 접수 순서를 바꾼 경우에만 사람이 채운다. 채워지면 `opt`보다 우선한다.
   */
  bodyNo?: string
  optionProgress?: string
  review?: string
  // ORIGINAL 분석
  original?: {
    brand?: string
    contents?: string
    construction?: string
    weight?: number | null
    yarn?: string
    comments?: string
  }
  // 실측 물성
  actual?: {
    width?: number | null
    weight?: number | null
    balance?: number | null // Target 대비 실측 중량 차이. 퍼센트 숫자다(-10.1 = -10.1%). 소수 비율이 아니다
    shrinkageLength?: number | null
    shrinkageWidth?: number | null
  }
  // 편직 사양
  knitSpec?: {
    inch?: string
    gauge?: string
    needles?: string
    loopF?: string
    loopT?: string
    loopB?: string
  }
  // 공정단계별 폭/중량과 조건
  stageData?: {
    greige?: { width?: number | null; weight?: number | null }
    dry?: {
      width?: number | null
      weight?: number | null
      shrinkageLength?: number | null
      shrinkageWidth?: number | null
    }
    tenter?: {
      width?: number | null
      weight?: number | null
      temp?: number | null
      speed?: number | null
      overFeed?: number | null
    }
    finish?: { width?: number | null; weight?: number | null }
  }
  // 리뷰
  passFail?: string
  failReason?: string
  styleHistory?: string
  /**
   * 원가계산서 포인터와 열 표시용 요약(R268).
   * 계산서 본문은 `costSheets` 컬렉션에 있다. 여기에 본문을 넣지 않는다.
   * `records`는 배열 통째로 재업로드되는 구조라 이력을 담으면 편집 비용이 계속 커진다.
   */
  costRef?: {
    sheetId: string
    groupId: string
    version: number
    /** 계산 시각 epoch ms. */
    at: number
    netKrwPerYd: number
    netPerYd: number
    /** USD/kg. 2026-10-21에 더했다. 그 전에 저장된 행에는 없어 DD의 $/kg 칸이 빈다. */
    netPerKg?: number
  }
}

export interface DevRecord {
  styleNo: string
  opt: string
  season: string
  category: string
  buyer: string
  owner: string
  planner: string
  gdNo: string
  saNo: string
  construction: string
  weight: number | ""
  color: string
  dyeing: string
  stage: string
  dueDate: string
  flNo: string
  note: string
  devType?: "GD" | "국내"
  devStatus?: string
  requestDate?: string
  /** 웹 신규 작지를 실제 DD MASTER에 등록한 시각. 기본 최신순 정렬에 사용한다. */
  registeredAt?: string
  receivedDate?: string
  /** GD Hanger Tag의 Remark(Keeping). 원문 줄바꿈을 보존한다. */
  gdRemark?: string
  /** 공정별 완료 여부 — 각 공정 Status(완료일)이 파싱일 이전·당일이면 true. FL# 있으면 전 공정 true. */
  processReached?: { yarn: boolean; knitting: boolean; dyeing: boolean; finishing: boolean }
  /** 수동 정렬 순서. 값이 있으면 요청일 정렬보다 우선한다(드래그로 재배치). */
  sortOrder?: number
  tech?: DevTechnical
  _src: DevRecordSource
}

/**
 * 1팀 소싱 차트의 스타일 1건. 엑셀 27열 중 스타일 단위로 공통인 값만 담는다.
 * 옵션별로 갈리는 값은 RequestOption이 갖는다.
 */
export interface RequestStyle {
  /** 내부 식별자. crypto.randomUUID 기반. 화면 표시는 chart + seq로 한다. */
  reqId: string
  /** 소속 차트명. 예: "26.FEB EU MARKET" */
  chart: string
  /** 소속 보드. R148 이관 전 데이터에는 없다. */
  boardId?: string
  /** 이 보드에서의 결과. 비어 있으면 진행중으로 본다. */
  result?: RequestResult
  /** 결과를 정한 시각(ISO) */
  resultAt?: string
  /** 진행 단계. 엑셀의 시트 두 개를 이 값 하나로 대신한다. */
  stage: "분석" | "개발"
  /** 차트 내 순번(엑셀 A열) */
  seq: number
  // ORIGINAL — 엑셀 B~G
  /** Storage 오브젝트 경로. 예: "requests/<reqId>/full.webp" */
  imagePath?: string
  /** 목록용 썸네일 경로 */
  imageThumbPath?: string
  /** 엑셀 C열. EU MARKET·SEASON 건은 DD의 Style No.와 같은 값을 쓰는 것이 관행이다. */
  garmentNo: string
  brand: string
  contents: string
  origConstruction: string
  origWeight: number | ""
  // 분석 — 엑셀 H~M
  yarnAnalysis: string
  devConstruction: string
  comment: string
  analyst: string
  // 의뢰 — 엑셀 N~Q
  urgent: boolean
  /** 1팀 의뢰 담당(엑셀 O열) */
  requester: string
  /** R&D 개발 담당(엑셀 P열) */
  developer: string
  /** 엑셀 Q열. 화면 이름은 "개발요청"이다(R388). 필드명은 저장된 열 설정 때문에 그대로 둔다. */
  devPlan: string
  /** 개발에서 반드시 맞춰야 할 점(R388). 옛 데이터에는 없다. */
  keyPoint?: string
  /** 3팀 의견(R388). 보드 작성이 끝난 뒤 웹에서 적는 칸이다. 옛 데이터에는 없다. */
  teamOpinion?: string
  /**
   * REMARK. 스타일 1건의 코멘트를 여러 줄로 적는 칸(R291).
   * 값이 `undefined`면 아직 옮기지 않은 옛 데이터다. 읽을 때는 `styleRemarkText`를 쓴다.
   */
  remark?: string
  /**
   * 이 스타일이 넘어온 분석 건 id(R352). 없으면 분석에서 오지 않은 건이다.
   * 엑셀 양식(`TEMPLATE_COLUMNS`)에는 없다. 웹에서만 사는 값이다.
   */
  analysisId?: string
  /** 넘어온 분석 건의 AN 번호. 표시용이며 판정에 쓰지 않는다. */
  analysisAnNo?: string
  /**
   * 사진이 분석 건에서 빌려 온 것인가(R361). 경로가 `requests/analysis-{분석id}/...`를 가리킨다.
   * 의뢰 화면에서 사진을 새로 올리면 이 값을 뗀다. 삭제는 `reqId` 기준이라 이 값과 무관하다.
   */
  imageFrom?: "analysis"
  options: RequestOption[]
  createdAt: string
  updatedAt: string
}

export const REQUEST_BOARD_KINDS = ["시즌 개발", "바이어 미팅", "소재 시리즈", "기타"] as const
export type RequestBoardKind = (typeof REQUEST_BOARD_KINDS)[number]
/** 「묶음」은 다른 스타일에 합쳐 개발하는 건이다(R392). 그 스타일은 표에서 회색으로 덮인다. */
export const REQUEST_RESULTS = ["진행중", "완료", "드롭", "보류", "묶음"] as const
export type RequestResult = (typeof REQUEST_RESULTS)[number]

export interface RequestBoardEvent {
  at: string
  by: string
  name: string
  action: "create" | "update" | "close" | "reopen" | "add" | "remove" | "result"
  target?: string
  from?: string
  to?: string
}

export interface RequestBoard {
  boardId: string
  name: string
  kind: RequestBoardKind
  /** 소팀. 자유 입력 */
  team: string
  note: string
  status: "진행" | "종결"
  order: number
  createdAt: string
  createdBy: string
  createdByName: string
  closedAt?: string
  closedBy?: string
  closedByName?: string
  updatedAt: string
  /** 몇 년 뒤에도 보는 이력. 작업 이력은 90일만 보관하므로 여기 따로 남긴다. */
  history: RequestBoardEvent[]
}

import type { ProcessStepKey } from "./request-process-stage"

export interface RequestArchiveStage {
  reqId: string
  optId: string
  lineId?: string
  linked: boolean
  label: string
  stepKey?: ProcessStepKey
  /** 2026-10-07부터 HOLD·DROP·REJECT로 적는다. 그 전에 종결한 스냅샷에는 한글 표기가 남아 있다. */
  halted?: "HOLD" | "DROP" | "REJECT" | "보류" | "드롭" | "반려"
  currentIndex: number
  total: number
  flNo?: string
}

export interface RequestArchive {
  archiveId: string
  boardId: string
  board: RequestBoard
  styles: RequestStyle[]
  stages: RequestArchiveStage[]
  closedAt: string
  closedBy: string
  closedByName: string
}

/**
 * 스타일에서 파생된 옵션 라인 1건. DD MASTER 행과 1대1로 연결한다.
 * 개발처·Yarn ETA·READY DATE·FL#은 연결된 DD 행에서 읽어 표시하므로 여기 저장하지 않는다.
 */
export interface RequestOption {
  /** `${reqId}#${no}` */
  optId: string
  /** 번호가 바뀌어도 변하지 않는 옵션 고유 ID. DD 연결 키. */
  lineId?: string
  /** 옵션 번호. 1부터 */
  no: number
  /** YARN DETAIL. 원사 사양만 적는다. 조직과 중량은 아래 두 칸으로 나눴다. */
  yarnDetail: string
  /** CONS. 원단 조직. `constructions.ts` 목록 값만 받는다. 분리 전 데이터에는 없다. */
  construction?: string
  /** W'T. 목표 중량(g/m2). 분리 전 데이터에는 없다. */
  weight?: number | ""
  /**
   * CO. 이 옵션의 개발처(R389). `DD_COMPANY_OPTIONS` 값만 받는다.
   * 한 스타일 안에서도 옵션마다 다를 수 있어 스타일이 아니라 옵션에 둔다.
   */
  co?: string
  /** 엑셀 T열 */
  color: string
  /** 엑셀 U열 */
  dyeingMethod: string
  /**
   * FINISH. 가공과 편직 사양을 함께 적는 자유 입력 칸이다(R423).
   * PRINT, BRUSH 같은 가공과 FEEDER STP 같은 편직 사양을 한 칸에 적는다(2026-11-12 박향근 확정).
   * DD 로 넘어갈 때 Finishing A(`tech.finishingSlots.a`)로 들어간다. 옛 데이터에는 없다.
   * `DevTechnical.finish`(brush, chemical)와 이름만 같고 다른 값이다.
   */
  finish?: string
  /**
   * 옛 옵션별 REMARK. R291에서 스타일 단위(`RequestStyle.remark`)로 옮겼다.
   * 새로 쓰지 않는다. 옛 데이터를 읽어 합쳐 보여 주는 용도로만 남긴다.
   */
  remark?: string
  /** 미사용. DD 쪽 requestLink로 대체. */
  ddLink?: { styleNo: string; opt: string }
}

/**
 * 화면과 양식에 함께 쓰는 REMARK 읽기 함수(R291).
 * `style.remark`가 있으면 그 값이고, 없으면 옛 옵션별 REMARK를 번호 없이 줄바꿈으로 이어 붙인다.
 * 옛 값을 합쳐 보여 주다가 사용자가 그 칸을 처음 고치면 `style.remark`로 굳는다.
 */
export function styleRemarkText(style: Pick<RequestStyle, "remark" | "options">): string {
  if (typeof style.remark === "string") return style.remark
  return style.options.map((option) => (option.remark ?? "").trim()).filter(Boolean).join("\n")
}

export interface FabricAnalysisRow {
  anNo: string
  requestDate: string
  completeDate: string
  item: string
  owner: string
}

export const ANALYSIS_STATES = ["작성", "의뢰", "완료"] as const
/** 제거된 이전 상태값(R301). 남아 있는 데이터를 걸러내는 데만 쓴다. 상태 목록에 되돌리지 않는다. */
export const LEGACY_ANALYSIS_CANCELLED = "취소"
export type AnalysisState = (typeof ANALYSIS_STATES)[number]
export const ANALYSIS_REQUEST_TYPES = ["Normal", "Urgent"] as const
export type AnalysisRequestType = (typeof ANALYSIS_REQUEST_TYPES)[number]

/** FABRIC ANALYSIS 분석 의뢰 1건. AX 리캡 22열을 그대로 옮기고 사진과 상태를 더했다. */
export interface AnalysisRequest {
  id: string
  anNo: string
  state: AnalysisState
  requestedAt: string
  requestType: AnalysisRequestType
  requester: string
  requesterEmail: string
  department: string
  customer: string
  objective: string
  description: string
  requesterComment: string
  source: string
  sourceCode: string
  season: string
  gender: string
  brand: string
  construction: string
  contents: string
  weight: number | ""
  imagePath?: string
  imageThumbPath?: string
  resultImages?: { key: string; imagePath: string; imageThumbPath: string }[]
  inCharge: string
  yarnDescription: string
  constructionRnd: string
  weightRnd: number | ""
  commentRnd: string
  finishedAt: string
  requestReqId?: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type MaterialKind = "TS" | "STUDY" | "MACRO" | "FABRIC" | "PORTFOLIO"

export interface MaterialDetailRow {
  label: string
  value: string
}

export interface MaterialItem {
  id: string
  kind: MaterialKind
  title: string
  summary?: string
  date?: string
  tags: string[]
  link?: string
  owner?: string
  /** 덱 카드 날짜줄 우측에 표시할 부서(현재 TS 의뢰 부서에서 채움). */
  department?: string
  source: "excel" | "manual" | "ts" | "study"
  detail?: MaterialDetailRow[]
  readOnly?: boolean
}

export interface MaterialDiagnostics {
  recognized: number
  byKind: Record<MaterialKind, number>
  unknownKind: number
  missingLink: number
}

export const MATERIAL_KINDS = ["TS", "STUDY", "MACRO", "FABRIC", "PORTFOLIO"] as const satisfies readonly MaterialKind[]

const normalizedMaterialKey = (value: string): string =>
  value.normalize("NFKC").trim().toLocaleLowerCase("ko-KR").replace(/\s+/g, "")

/** 링크가 있으면 링크, 없으면 제목을 기준으로 브라우저마다 같은 자료 ID를 만든다. */
export function materialIdOf(link: string | undefined, title: string): string {
  const key = normalizedMaterialKey(link?.trim() || title)
  let hash = 2166136261
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `material-${(hash >>> 0).toString(36)}`
}

export function httpsMaterialLink(value: string | undefined): string | undefined {
  const candidate = value?.trim()
  if (!candidate?.startsWith("https://")) return undefined
  try {
    return new URL(candidate).protocol === "https:" ? candidate : undefined
  } catch {
    return undefined
  }
}

/** 대장에 없는 건을 창고 화면에서 직접 등록할 때 쓰는 출처 표시. 대장 재업로드가 지우지 않는다. */
export const WEB_INTAKE_SHEET = "웹 등록"

/** 통합원단부 1팀(디자인·마케팅 소싱) 입고 대장 행. 3팀 원단과 채번·집계를 분리하는 표시다. */
export const FABRIC1_INTAKE_SHEET = "1팀 입고"

export interface CompletedSample {
  /** 웹 저장용 고유 키. 엑셀 재업로드 없이도 유지되도록 파싱 시 부여한다(completedSampleId). */
  id?: string
  /** 샘플관리대장 창고보관·소진완료·폐기 시트의 4자리 R&D No. */
  storageNo?: string
  styleNo: string
  flNo: string
  season: string
  category: string
  buyer: string
  owner: string
  construction: string
  process: {
    yarn?: string
    knit: string
    dye: string
    finish: string
    remark: string
  }
  inhouse: {
    widthCm: number | null
    weightGsm: number | null
    shrinkagePct: number | {
      length: number | null
      width: number | null
    }
    pilling: number | null
  }
  completedAt: string
  requestDate?: string
  sourceSheet?: string
  /** DD 레코드가 없는 과거 행을 창고 화면에 대장 그대로 보여주기 위한 원본 값. */
  ledger?: {
    /** 대장 원문. 창고 화면은 정규화된 값이 아니라 이 값을 보여준다. */
    seasonRaw?: string
    categoryRaw?: string
    originalRef?: string
    planner?: string
    yarnDetail?: string
    targetWeight?: number | null
    color?: string
    dyeingSide?: string
    dueDate?: string
    mills?: { yarn?: string; knitting?: string; dyeing?: string; finishing?: string }
    knitSpec?: { inch?: string; needles?: string; feeder?: string; loop?: string }
    greige?: { width?: number | null; weight?: number | null }
  }
}

/**
 * 완료 샘플의 안정적인 고유 키. FL#(정규화) 우선, 없으면 R&D No., 그것도 없으면 시트+스타일로 생성.
 * 엑셀 재업로드가 사라져도 웹 저장분을 이 값으로 식별·중복 판단한다.
 */
export function completedSampleId(sample: Pick<CompletedSample, "id" | "flNo" | "storageNo" | "styleNo" | "sourceSheet">): string {
  if (sample.id) return sample.id
  const fl = (sample.flNo ?? "").replace(/\s+/g, "").toUpperCase()
  if (fl) return `fl:${fl}`
  const rnd = (sample.storageNo ?? "").trim()
  if (rnd) return `rnd:${rnd}`
  return `s:${(sample.sourceSheet ?? "").trim()}:${(sample.styleNo ?? "").trim()}`
}

/** DD와 샘플관리대장을 하나의 업무 흐름으로 보여주기 위한 원단 상태. */
export type FabricLedgerStatus = "DEVELOPING" | "READY" | "WAREHOUSE" | "EXHAUSTED" | "DISPOSED" | "REMOVED"

export type FabricLedgerAction = "COMPLETE" | "RECEIVE" | "UNRECEIVE" | "CONFIRM" | "UNCONFIRM" | "OUTBOUND" | "UNOUTBOUND" | "EXHAUST" | "DISPOSE" | "RESTORE" | "REMOVE" | "NOTE"

/** 원본 엑셀은 그대로 두고 웹에서 변경한 운영 상태만 덧씌운다. */
export interface FabricLedgerOverride {
  key: string
  /** DD 원단의 행 고유번호. 화면에는 표시하지 않고 원장 연결에만 쓴다. */
  recordId?: string
  status: FabricLedgerStatus
  storageNo?: string
  yds?: number
  /** 창고 rack 칸 번호(K-1-1 형식, `src/data/warehouse-rack.ts`). 창고보관 상태에서만 의미가 있다. */
  rackNo?: string
  /**
   * 창고팀이 넣은 값의 잠금(R290). 값은 넣은 창고팀 계정 메일이다.
   * 잠긴 값은 창고팀과 소유자만 고친다. 입고 대기로 내려가면 지운다.
   */
  locks?: { rackNo?: string; yds?: string }
  /** 롤 원단 표시. 채번에는 영향이 없고 화면·자료 표기에만 R을 붙인다. */
  roll?: boolean
  note?: string
  /**
   * 원단 상세에서 직접 고친 값. DD 레코드가 없는 샘플관리대장 행의 수정본이다.
   * DD가 붙은 행은 여기가 아니라 DevRecord에 저장한다(DD MASTER와 같이 움직여야 한다).
   */
  fields?: Record<string, string>
  updatedAt: string
  updatedBy: string
  /** 저장한 계정 메일. 권한 판단과 감사에 쓴다. 화면에는 이름(updatedBy)을 보인다. */
  updatedByEmail?: string
}

/** 모든 업무 처리는 이전/변경 상태를 남기는 추가형 이력으로 저장한다. */
export interface FabricLedgerEvent {
  id: string
  fabricKey: string
  /** DD 원단의 행 고유번호. 화면에는 표시하지 않고 원장 연결에만 쓴다. */
  recordId?: string
  action: FabricLedgerAction
  fromStatus: FabricLedgerStatus
  toStatus: FabricLedgerStatus
  /** 사용자가 고른 날짜(출고는 과거로 지정할 수 있다). 화면 표시에 쓴다. */
  occurredAt: string
  /**
   * 실제로 기록된 시각. 집계 순서는 이 값으로 정한다.
   * 배열 순서를 쓰면 안 된다. 팀 공유 병합이 새 기록을 배열 끝으로 보낼 수 있다.
   */
  recordedAt?: string
  actor: string
  /** 처리한 계정 메일. 권한 판단과 감사에 쓴다. 화면에는 이름(actor)을 보인다. */
  actorEmail?: string
  note: string
  storageNo?: string
  qty?: number
  to?: string
  division?: string
  reason?: string
  /** UNOUTBOUND가 무효로 만드는 OUTBOUND 이벤트의 id. */
  targetEventId?: string
}

export type StudyState = "완료" | "진행" | "계획" | "미진행"

export interface StudyRecord {
  week: number
  owner: string
  topic: string
  category: string
  state: StudyState
  dueDate: string
  weekLabel?: string
  selectionReason?: string
  confirmedDate?: string
  completedDate?: string
  materialFile?: string
  reason?: string
}

export type DevRecordFieldKey = Exclude<keyof DevRecord, "_src" | "processReached" | "tech">

export interface FieldDefinition {
  key: DevRecordFieldKey
  label: string
  width: number
  mono?: boolean
  sticky?: boolean
  align?: "center" | "right"
  unit?: string
  type?: "date"
}

export const FIELDS = [
  { key: "styleNo", label: "Style No.", width: 110, mono: true, sticky: true },
  { key: "opt", label: "Opt", width: 52, mono: true, align: "center" },
  { key: "season", label: "시즌", width: 74, mono: true },
  { key: "category", label: "카테고리", width: 110 },
  { key: "buyer", label: "Buyer", width: 100 },
  { key: "owner", label: "담당", width: 80 },
  { key: "planner", label: "Planner", width: 90 },
  { key: "gdNo", label: "GD#", width: 96, mono: true },
  { key: "saNo", label: "SA#", width: 96, mono: true },
  { key: "construction", label: "조직", width: 110 },
  { key: "weight", label: "중량", width: 84, mono: true, align: "right", unit: " g/m²" },
  { key: "color", label: "컬러", width: 90 },
  { key: "dyeing", label: "염색", width: 90 },
  { key: "stage", label: "공정 단계", width: 110 },
  { key: "dueDate", label: "납기", width: 78, mono: true, type: "date" },
  { key: "flNo", label: "FL#", width: 96, mono: true },
  { key: "note", label: "비고", width: 180 },
] as const satisfies readonly FieldDefinition[]

/** 목록 기본 표시 컬럼 (나머지는 상세창) */
export const DEFAULT_COLUMNS = [
  "styleNo",
  "opt",
  "season",
  "category",
  "buyer",
  "owner",
  "construction",
  "weight",
  "stage",
  "dueDate",
] as const satisfies readonly DevRecordFieldKey[]

export const CATEGORIES = ["SEASON", "CORE", "EU MARKET", "PROJECT"] as const
export type Category = (typeof CATEGORIES)[number]

/** 공정 단계 — 순서가 진행률이다 */
export const STAGES = [
  { key: "yarn", label: "원사" },
  { key: "knit", label: "편직" },
  { key: "dye", label: "염색" },
  { key: "finish", label: "가공" },
  { key: "test", label: "시험" },
  { key: "done", label: "완료" },
] as const

export const STATUS = {
  progress: { key: "progress", label: "진행", tone: "brand" },
  due: { key: "due", label: "납기 임박", tone: "warn" },
  late: { key: "late", label: "지연", tone: "crit" },
  done: { key: "done", label: "완료", tone: "ok" },
  hold: { key: "hold", label: "보류", tone: "neutral" },
} as const

export type StatusKey = keyof typeof STATUS

/** 팀 구성 — 담당자 드롭다운·필터·매트릭스의 기준 순서. 현재 재직 중인 3팀 담당자만 둔다. */
export const MEMBERS = [
  { id: "pkh", name: "박근후", role: "팀장" },
  { id: "phg", name: "박향근", role: "소팀장" },
  { id: "kjh", name: "김지현", role: "팀원" },
  { id: "bjh", name: "변재휘", role: "팀원" },
] as const

export type Member = (typeof MEMBERS)[number]

export const DISPOSAL_DECISIONS = ["keeping", "폐기", "컷팅"] as const
export type DisposalDecision = (typeof DISPOSAL_DECISIONS)[number]
export type DisposalRoundStatus = "검토" | "창고 전달" | "완료"
/** 오더·베스트 원단은 RDDA 성과로 자동 제외한다(R212). 포함 버튼으로 되돌릴 수 있다. */
export type DisposalExclusion = "FL 미기입" | "FL 중복" | "오더 원단" | "베스트 원단"

export interface DisposalItem {
  fabricKey: string
  storageNo: string
  flNo: string
  styleNo: string
  buyer: string
  /** 보관 여부. 없으면 폐기(기본). R151 옛 값은 isKept가 읽는다. */
  keep?: boolean
  /** 라운드를 만들 때 원장에서 복사한다. 옛 라운드에는 없으니 화면이 원장에서 보충한다. */
  requester?: string
  developer?: string
  yarnDetail?: string
  construction?: string
  rackNo?: string
  excluded?: DisposalExclusion
  included?: boolean
  /** R151 호환용. 새 화면은 쓰지 않는다. */
  firstPass?: "보관" | "폐기"
  /** R151 호환용. 새 화면은 쓰지 않는다. */
  teamKeep?: boolean
  meeting?: number | ""
  pickup?: number | ""
  /** Cutting(1yd 컷팅 후 폐기). 폐기일 때만 의미가 있다. */
  swatchLow?: boolean
  /** R151 호환용. 새 화면은 쓰지 않는다. */
  decision?: DisposalDecision
  memo?: string
  cutDoneAt?: string
  cutDoneBy?: string
  disposedAt?: string
  disposedBy?: string
}

export interface DisposalRoundEvent {
  at: string
  by: string
  name: string
  action: "create" | "update" | "send" | "reopen" | "complete" | "cut" | "dispose"
  target?: string
  from?: string
  to?: string
}

export interface DisposalRound {
  roundId: string
  title: string
  status: DisposalRoundStatus
  rangeFrom: number
  rangeTo: number
  /** 범위, 직접 입력, 창고보관 선택 중 무엇으로 만들었는지. 없으면 범위(R520 이전 라운드) */
  source?: "range" | "list" | "selection"
  /** 직접 입력으로 만들 때 사람이 넣은 R&D No./FL# 원문 토큰 */
  pickList?: string[]
  requestedAt: string
  note: string
  createdAt: string
  createdBy: string
  createdByName: string
  updatedAt: string
  sentAt?: string
  sentBy?: string
  completedAt?: string
  /** 마지막으로 반영한 RDDA 라이브러리 파일 */
  rddaUsageFile?: { fileName: string; uploadedAt: string; uploadedBy: string; fileRows: number; matched: number }
  /** 마지막으로 반영한 보관 목록 파일 */
  keepListFile?: { fileName: string; uploadedAt: string; uploadedBy: string; fileFl: number; matched: number; unmatchedFl: string[] }
  items: DisposalItem[]
  history: DisposalRoundEvent[]
}

/**
 * 퇴사한 과거 3팀 담당자. 드롭다운·현재 담당자 목록에는 넣지 않는다.
 * 다만 과거 RDDA·DD 이력 집계에서는 3팀으로 인정해야 하므로 이 목록으로 보정한다.
 */
export const RETIRED_MEMBERS = ["이종현", "박세현", "진영은"] as const

/**
 * 샘플 개발 실적 보드(담당자별 현황·월별 트렌드) 전용 담당자 목록.
 * 박근후(팀장)는 샘플 개발을 직접 하지 않아 실적이 0이므로, 그 자리를 실제 개발 이력이 있는
 * 퇴사자 진영은으로 대체해 보여준다. 드롭다운·현재 담당자 목록(MEMBERS)과는 별개다.
 * `name`은 실데이터 매칭용(레코드 owner), `label`은 화면 표시용이다. 퇴사자는 이니셜로 익명 표기한다.
 */
export const SAMPLE_OWNERS = [
  { id: "jye", name: "진영은", label: "J", role: "팀원" },
  { id: "phg", name: "박향근", label: "박향근", role: "소팀장" },
  { id: "kjh", name: "김지현", label: "김지현", role: "팀원" },
  { id: "bjh", name: "변재휘", label: "변재휘", role: "팀원" },
] as const

/** 담당자 표시명 치환 규칙(실데이터 값 → 화면 표기). 퇴사자 익명화 등에 쓴다. */
const OWNER_DISPLAY_ALIASES = new Map<string, string>([["진영은", "J"]])

/**
 * 담당자 표시명. 실데이터의 owner/advisor 값을 화면 표기로 바꾼다(집계·매칭에는 쓰지 않는다).
 * "진영은/박근후"처럼 슬래시로 이어진 복수 담당자도 토큰별로 치환한다.
 */
export const ownerDisplayName = (name: string): string =>
  (name ?? "")
    .split("/")
    .map((part) => {
      const trimmed = part.trim()
      return OWNER_DISPLAY_ALIASES.get(trimmed) ?? trimmed
    })
    .join("/")

/**
 * 담당 값을 사람 단위로 쪼갠다(R430). "변재휘/김지현"은 병행 개발 건이라 두 사람 각각의 것이다.
 * 집계와 필터는 실이름으로 맞추므로 여기서 표시명으로 바꾸지 않는다. 표시명이 필요하면 바깥에서 씌운다.
 * 빈 조각과 중복은 버린다.
 */
export const ownerNames = (value: string | null | undefined): string[] => {
  const seen = new Set<string>()
  for (const part of String(value ?? "").split("/")) {
    const trimmed = part.trim()
    if (trimmed) seen.add(trimmed)
  }
  return [...seen]
}

/** 그 담당 값이 이 사람의 것인지. 공백은 무시한다. 빈 이름은 늘 거짓이다. */
export const ownerIncludes = (value: string | null | undefined, name: string): boolean => {
  const target = String(name ?? "").replace(/\s+/g, "")
  if (!target) return false
  return ownerNames(value).some((part) => part.replace(/\s+/g, "") === target)
}

/** 민감 필드 — sensitiveUnlocked 가 false면 화면에 그리지 않는다 */
export const SENSITIVE_FIELDS = ["unitPrice", "vendor", "vendorCode"] as const

/** TDS 컬럼 헤더 → 내부 key 매핑. 헤더 표기 흔들림을 흡수한다. */
export const HEADER_MAP = {
  "style no": "styleNo",
  "style no.": "styleNo",
  style: "styleNo",
  스타일: "styleNo",
  opt: "opt",
  option: "opt",
  옵션: "opt",
  season: "season",
  시즌: "season",
  category: "category",
  카테고리: "category",
  구분: "category",
  buyer: "buyer",
  바이어: "buyer",
  owner: "owner",
  담당: "owner",
  담당자: "owner",
  planner: "planner",
  플래너: "planner",
  gd: "gdNo",
  "gd#": "gdNo",
  "gd no": "gdNo",
  sa: "saNo",
  "sa#": "saNo",
  "sa no": "saNo",
  construction: "construction",
  조직: "construction",
  weight: "weight",
  중량: "weight",
  "g/m2": "weight",
  gsm: "weight",
  color: "color",
  컬러: "color",
  색상: "color",
  dyeing: "dyeing",
  염색: "dyeing",
  stage: "stage",
  공정: "stage",
  공정단계: "stage",
  진행: "stage",
  due: "dueDate",
  "due date": "dueDate",
  납기: "dueDate",
  fl: "flNo",
  "fl#": "flNo",
  "fl no": "flNo",
  note: "note",
  비고: "note",
  remark: "note",
} as const satisfies Record<string, DevRecordFieldKey>

export function emptyRecord(): Record<DevRecordFieldKey, ""> {
  return Object.fromEntries(FIELDS.map((field) => [field.key, ""])) as Record<
    DevRecordFieldKey,
    ""
  >
}
