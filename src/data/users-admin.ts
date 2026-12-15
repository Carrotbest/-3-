import { useEffect, useState } from "react"
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where, type Unsubscribe } from "firebase/firestore"

import { auth, db } from "./firebase"
import { departmentById } from "./departments"
import { accessToScreenPermissions, normalizeScreenAccess, type ScreenAccessMap } from "./screen-permissions"

export type ManagedUserStatus = "pending" | "approved" | "rejected"

export interface ManagedUser {
  uid: string
  email: string
  name: string | null
  status: ManagedUserStatus
  access: ScreenAccessMap
  department: string | null
  requestedAt: string | null
  /** 소유자가 마지막으로 권한을 고친 시각(ISO). 없으면 한 번도 안 고친 것이다. */
  permissionsUpdatedAt: string | null
  permissionsUpdatedBy: string | null
}

const STATUS_ORDER: Record<ManagedUserStatus, number> = { pending: 0, approved: 1, rejected: 2 }
const stamp = (value: unknown): string | null => {
  const date = (value as { toDate?: () => Date } | null | undefined)?.toDate
  return typeof date === "function" ? date.call(value).toISOString() : null
}

/** 전체 가입자의 승인 상태와 화면 권한을 실시간 구독한다(소유자 전용). */
export function listenManagedUsers(onData: (users: ManagedUser[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, "users"),
    (snap) => {
      const users = snap.docs.map((d) => {
        const data = d.data() as {
          email?: string
          name?: string | null
          status?: string
          screenPermissions?: unknown
          access?: unknown
          department?: string | null
          permissionsUpdatedAt?: unknown
          permissionsUpdatedBy?: string
          requestedAt?: { toDate?: () => Date }
        }
        const status: ManagedUserStatus = data.status === "approved"
          ? "approved"
          : data.status === "rejected" ? "rejected" : "pending"
        return {
          uid: d.id,
          email: data.email ?? "",
          name: data.name ?? null,
          status,
          // 승인 대기인데 소유자가 아직 권한을 손대지 않았으면 신청 부서 기본값을 쓴다.
          // 신청 문서에 적힌 access를 그대로 믿지 않기 위해서다(R218).
          access: status === "pending" && !data.permissionsUpdatedAt && departmentById(data.department)
            ? { ...departmentById(data.department)!.access }
            : normalizeScreenAccess(data.access, data.screenPermissions),
          department: typeof data.department === "string" ? data.department : null,
          requestedAt: stamp(data.requestedAt),
          permissionsUpdatedAt: stamp(data.permissionsUpdatedAt),
          permissionsUpdatedBy: typeof data.permissionsUpdatedBy === "string" ? data.permissionsUpdatedBy : null,
        }
      })
      users.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
        || (a.requestedAt ?? "").localeCompare(b.requestedAt ?? ""))
      onData(users)
    },
    () => onData([]),
  )
}

/**
 * 승인 대기 건수. 소유자만 구독한다.
 *
 * **`NAV_BADGE_SOURCES`(R341) 에 넣지 마라.** 그쪽은 「마지막으로 그 화면을 본 뒤로 새것」을
 * 세는 장치라 읽음 기준선이 붙는다. 승인 대기는 **승인하기 전까지 남아 있어야 한다.**
 *
 * `isOwner` 를 인자로 받는다. 여기서 `./auth` 를 import 하면 순환 참조가 생길 자리다.
 * `firestore.rules` 는 고칠 것이 없다. `match /users/{uid}` 의 read 가 소유자를 이미 통과시킨다.
 */
export function usePendingUserCount(isOwner: boolean): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!isOwner) { setCount(0); return }
    return onSnapshot(
      query(collection(db, "users"), where("status", "==", "pending")),
      (snap) => setCount(snap.size),
      () => setCount(0),
    )
  }, [isOwner])
  return count
}

export async function approveUser(uid: string, access: ScreenAccessMap, department: string | null): Promise<void> {
  await updateDoc(doc(db, "users", uid), {
    status: "approved",
    access,
    department,
    screenPermissions: accessToScreenPermissions(access),
    approvedAt: serverTimestamp(),
    approvedBy: auth.currentUser?.email ?? "owner",
  })
}

/** 접근 수준과 부서를 저장한다. 예전 화면(라우팅)이 읽는 screenPermissions도 함께 맞춘다. */
export async function updateUserAccess(uid: string, access: ScreenAccessMap, department: string | null): Promise<void> {
  await updateDoc(doc(db, "users", uid), {
    access,
    department,
    screenPermissions: accessToScreenPermissions(access),
    permissionsUpdatedAt: serverTimestamp(),
    permissionsUpdatedBy: auth.currentUser?.email ?? "owner",
  })
}

export async function rejectUser(uid: string): Promise<void> {
  await updateDoc(doc(db, "users", uid), {
    status: "rejected",
    approvedAt: serverTimestamp(),
    approvedBy: auth.currentUser?.email ?? "owner",
  })
}
