import { PageHeader } from "@/components/layout/PageHeader"
import { AuditLogPanel } from "@/components/settings/AuditLogPanel"
import { DataProtectionPanel } from "@/components/settings/DataProtectionPanel"
import { UserApprovalPanel } from "@/components/settings/UserApprovalPanel"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { currentUserIsOwner } from "@/data/auth"

/**
 * SETTING(R241, R513). 실제로 동작하는 것만 둔다. 사용자와 권한, 데이터 보호, 작업 이력.
 *
 * 엑셀 업로드는 쓰지 않는다(2026-09-22). 파일 연결 센터, DD 비상용 업로드, 샘플대장 업로드를 없앴다.
 * 예전 기준값, 알림 규칙, 사용자 권한 드롭다운, 팀 계층, 변경 이력은 이 브라우저(localStorage)에만 저장되고
 * 어느 화면도 읽지 않던 카드라 함께 뺐다. 새로 만들 때는 서버에 저장하고 실제로 읽는 곳이 있어야 한다.
 * R513에서 연동 탭을 지웠다(2026-12-16 박향근 지시). 그 안에는 Teams 웹훅 주소 입력칸 하나뿐이었다.
 * **창고 Teams 알림은 그대로 돈다.** `notifyTeams`가 `state/teamsWebhook`을 직접 읽고
 * 창고 입고·출고·출고 취소 다섯 자리에서 살아 있다. 저장된 주소도 지우지 않았다.
 * 다만 **앱 안에서 그 주소를 바꾸거나 끌 길이 없어졌다.** R514에서 쓰는 함수까지 지웠으므로
 * 주소를 바꾸려면 Firestore에서 직접 고친다. 다시 앱에서 바꾸려면 쓰기 함수부터 새로 만든다.
 */
export function Setting() {
  const isOwner = currentUserIsOwner()

  return (
    <section className="min-w-0 space-y-6">
      <PageHeader
        title="SETTING"
        subtitle="사용자 권한, 데이터 보호, 작업 이력을 관리합니다. 엑셀 업로드는 쓰지 않습니다."
      />

      <Tabs defaultValue="users" className="min-w-0">
        <TabsList aria-label="SETTING 메뉴">
          <TabsTrigger value="users">사용자와 권한</TabsTrigger>
          <TabsTrigger value="data">데이터 보호</TabsTrigger>
          <TabsTrigger value="history">작업 이력</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="mt-6 space-y-4">
          <UserApprovalPanel />
        </TabsContent>

        <TabsContent value="data" className="mt-6">
          <DataProtectionPanel isOwner={isOwner} />
        </TabsContent>

        <TabsContent value="history" className="mt-6">
          <AuditLogPanel />
        </TabsContent>
      </Tabs>
    </section>
  )
}
