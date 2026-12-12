"use client";
import { useRouter } from "next/navigation";

export function BugStatusButton({ id, status }: { id: string; status: "open" | "done" }) {
  const router = useRouter();
  async function flip() {
    await fetch("/api/admin/bug-status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, status: status === "open" ? "done" : "open" }) });
    router.refresh();
  }
  return <button className="secondary" onClick={() => void flip()}>{status === "open" ? "Mark done" : "Reopen"}</button>;
}
