import type { LucideIcon } from "lucide-react"
import {
  BookOpenCheck,
  BarChart3,
  Boxes,
  Building2,
  CalendarDays,
  Calculator,
  ClipboardList,
  Globe2,
  Layers3,
  LayoutDashboard,
  LayoutGrid,
  Microscope,
  Settings,
  ShieldCheck,
  Waves,
  Workflow,
  Wrench,
} from "lucide-react"

export interface RouteDefinition {
  path: string
  title: string
  subtitle: string
}

export interface NavigationItem {
  label: string
  path: string
  icon: LucideIcon
  /** 소유자(관리자)만 보이는 항목. 화면 권한과 무관하게 감춘다. */
  ownerOnly?: boolean
  children?: Array<Pick<NavigationItem, "label" | "path">>
}

export interface NavigationGroup {
  label: string
  /** 사이드바 구역 강조색(R220). 호버·클릭·현재 화면 글라스 효과에 쓴다. */
  accent: string
  items: NavigationItem[]
}

export const routeDefinitions: RouteDefinition[] = [
  { path: "/", title: "HOME", subtitle: "원단 개발 업무 현황을 한눈에 확인합니다." },
  { path: "/meta", title: "META", subtitle: "지금 접속한 사람들이 어느 화면에서 무엇을 하고 있는지 공간으로 봅니다." },
  { path: "/request", title: "DEVELOPMENT REQUEST", subtitle: "1팀 의뢰 건의 접수와 개발 현황을 한 원장에서 관리합니다." },
  { path: "/development", title: "PROGRESS OVERVIEW", subtitle: "개발 건의 전체 진행 현황을 확인합니다." },
  { path: "/development/workspace", title: "DD MASTER", subtitle: "Development Dashboard 전체 열과 샘플 관리 상태를 한 시트에서 관리합니다." },
  { path: "/development/eu", title: "DD MASTER · EU", subtitle: "EU 개발 건을 확인합니다." },
  { path: "/development/season", title: "DD MASTER · SEASON", subtitle: "시즌별 개발 건을 확인합니다." },
  { path: "/development/core", title: "DD MASTER · CORE", subtitle: "Core 개발 건을 확인합니다." },
  { path: "/development/project", title: "DD MASTER · PROJECT", subtitle: "프로젝트별 개발 건을 확인합니다." },
  { path: "/rdda", title: "RDDA REPORT", subtitle: "RDDA 보고 현황을 확인합니다." },
  { path: "/ts", title: "TROUBLE SHOOTING", subtitle: "Technical Service 업무를 관리합니다." },
  { path: "/study", title: "TECHNICAL REFERENCES", subtitle: "팀이 공유하는 원단 자료를 분류하고 검색합니다." },
  { path: "/protocol", title: "BUYER PROTOCOLS", subtitle: "바이어별 시험 방법과 기준을 한 표에서 비교합니다." },
  { path: "/fabric-analysis", title: "FABRIC ANALYSIS", subtitle: "원단 분석 의뢰와 결과를 관리합니다." },
  { path: "/cost", title: "COST SHEET", subtitle: "국내 원단 원가계산서 보관과 검색" },
  { path: "/gd", title: "GD DATA CENTER", subtitle: "GD MES 9년 자료로 작지 물량 추이를 봅니다." },
  { path: "/warehouse", title: "WAREHOUSE", subtitle: "완료 샘플의 입고·보관·소진·폐기 이력을 관리합니다." },
  { path: "/calendar", title: "CALENDAR", subtitle: "팀 일정과 주요 납기를 확인합니다." },
  { path: "/setting", title: "SETTING", subtitle: "사용자 권한, 데이터 보호, 작업 이력, 연동을 관리합니다." },
  { path: "/trend/macro", title: "MARKET PULSE", subtitle: "거시 지표·원자재 가격·바이어 실적으로 시장 흐름을 봅니다." },
  { path: "/trend/fabric", title: "FABRIC TREND", subtitle: "소재·원사·원단·염색가공 개발 기사를 모아 봅니다." },
  { path: "/trend/portfolio", title: "PORTFOLIO", subtitle: "팀이 개발한 기능성 원단 자산입니다." },
  { path: "/process-innovation", title: "PROCESS INNOVATION", subtitle: "프로세스 혁신 화면을 준비하고 있습니다." },
]

export const navigationGroups: NavigationGroup[] = [
  {
    label: "개요",
    accent: "#6366f1",
    items: [
      { label: "HOME", path: "/", icon: LayoutDashboard },
      { label: "META", path: "/meta", icon: Building2 },
    ],
  },
  {
    label: "샘플 관리",
    accent: "#0d9488",
    items: [
      { label: "FABRIC ANALYSIS", path: "/fabric-analysis", icon: Microscope },
      { label: "DEVELOPMENT REQUEST", path: "/request", icon: ClipboardList },
      {
        label: "DD MASTER",
        path: "/development/workspace",
        icon: LayoutGrid,
        children: [
          { label: "PROGRESS OVERVIEW", path: "/development" },
          { label: "EU", path: "/development/eu" },
          { label: "SEASON", path: "/development/season" },
          { label: "CORE", path: "/development/core" },
          { label: "PROJECT", path: "/development/project" },
        ],
      },
      { label: "COST SHEET", path: "/cost", icon: Calculator },
      { label: "WAREHOUSE", path: "/warehouse", icon: Boxes },
    ],
  },
  {
    label: "기술 · 분석",
    accent: "#ea580c",
    items: [
      { label: "TROUBLE SHOOTING", path: "/ts", icon: Wrench },
      { label: "TECHNICAL REFERENCES", path: "/study", icon: BookOpenCheck },
      // 소유자 전용이 아니라 화면 권한으로 연다(R342). SETTING에서 사람별로 읽기를 준다.
      { label: "BUYER PROTOCOLS", path: "/protocol", icon: ShieldCheck },
      { label: "RDDA REPORT", path: "/rdda", icon: ClipboardList },
      { label: "GD DATA CENTER", path: "/gd", icon: BarChart3 },
    ],
  },
  {
    label: "트렌드 · 일정",
    accent: "#c026d3",
    items: [
      { label: "FABRIC TREND", path: "/trend/fabric", icon: Waves },
      { label: "MARKET PULSE", path: "/trend/macro", icon: Globe2 },
      { label: "PORTFOLIO", path: "/trend/portfolio", icon: Layers3 },
      { label: "PROCESS INNOVATION", path: "/process-innovation", icon: Workflow },
      { label: "CALENDAR", path: "/calendar", icon: CalendarDays },
    ],
  },
  {
    label: "시스템",
    accent: "#475569",
    items: [
      { label: "SETTING", path: "/setting", icon: Settings, ownerOnly: true },
    ],
  },
]
