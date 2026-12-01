"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function RoleForm({ username: initial = "", role: initialRole = "organiser" }: { username?: string; role?: string }) {
  const router = useRouter();
  const [username, setUsername] = useState(initial);
  const [role, setRole] = useState(initialRole);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setError("");
    const res = await fetch("/api/admin/roles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, role }) });
    setBusy(false);
    if (!res.ok) { setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save."); return; }
    if (!initial) setUsername("");
    router.refresh();
  }
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      {!initial && <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" aria-label="Username" />}
      <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
        <option value="">No role</option><option value="organiser">Organiser</option><option value="admin">Admin</option>
      </select>
      <button disabled={busy || !username} onClick={() => void save()}>{initial ? "Change" : "Give role"}</button>
      {error && <span className="error small">{error}</span>}
    </span>
  );
}
