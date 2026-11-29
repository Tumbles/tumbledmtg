"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function CopyButtons({ plain, cockatrice }: { plain: string; cockatrice: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (k: string, text: string) => navigator.clipboard.writeText(text).then(() => setCopied(k));
  return (
    <>
      <button type="button" className="secondary" onClick={() => copy("plain", plain)}>{copied === "plain" ? "Copied" : "Copy list"}</button>
      <button type="button" className="secondary" onClick={() => copy("cockatrice", cockatrice)}>{copied === "cockatrice" ? "Copied" : "Copy for Cockatrice"}</button>
    </>
  );
}

export function DeleteDeckButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="secondary" disabled={busy} onClick={async () => {
      if (!window.confirm("Delete this deck?")) return;
      setBusy(true);
      const res = await fetch(`/api/decks/${id}`, { method: "DELETE" });
      if (res.ok) router.push("/decks");
      else setBusy(false);
    }}>Delete</button>
  );
}
