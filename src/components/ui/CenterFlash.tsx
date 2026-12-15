export function CenterFlash({ message }: { message: string | null }) {
  if (!message) return null
  return <div className="pointer-events-none fixed inset-0 z-[85] grid place-items-center">
    <div role="status" className="rounded-full bg-[var(--foreground)] px-4 py-2 text-xs font-medium text-[var(--background)] shadow-lg">{message}</div>
  </div>
}
