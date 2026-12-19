"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function CopyButtons({ plain }: { plain: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (k: string, text: string) => navigator.clipboard.writeText(text).then(() => setCopied(k));
  return (
    <>
      <button type="button" className="secondary" onClick={() => copy("plain", plain)}>{copied === "plain" ? "Copied" : "Copy to clipboard"}</button>
    </>
  );
}

export function PublishDeckButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="secondary" disabled={busy} title="Adds a locked copy of this version to the public decklists" onClick={async () => {
        if (!window.confirm("Publish this version? It becomes a public decklist that can never be edited. You can delete it later unless it gets used in a league run or tournament. Your own deck stays private and editable.")) return;
        setBusy(true);
        setError(null);
        const res = await fetch(`/api/decks/${id}/publish`, { method: "POST" });
        if (res.ok) {
          const { deckId } = (await res.json()) as { deckId: string };
          router.push(`/decks/${deckId}`);
        } else {
          setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't publish.");
          setBusy(false);
        }
      }}>Publish</button>
      {error && <span className="error small">{error}</span>}
    </>
  );
}

export function DeleteDeckButton({ id, published = false }: { id: string; published?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="secondary" disabled={busy} onClick={async () => {
      if (!window.confirm(published ? "Delete this published decklist? Your own deck is not affected." : "Delete this deck?")) return;
      setBusy(true);
      const res = await fetch(`/api/decks/${id}`, { method: "DELETE" });
      if (res.ok) router.push("/decks");
      else setBusy(false);
    }}>Delete</button>
  );
}

/** Admins only: puts a deck on TumbleBot's choice list, or takes it off. */
export function BotPickButton({ id, on }: { id: string; on: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="secondary" disabled={busy} onClick={async () => {
        setBusy(true);
        setError(null);
        const res = await fetch("/api/admin/bot-pick", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deck: id, on: !on }) });
        if (res.ok) router.refresh();
        else setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't save.");
        setBusy(false);
      }}>{on ? "Remove from TumbleBot's list" : "Add to TumbleBot's list"}</button>
      {error && <span className="error small">{error}</span>}
    </>
  );
}
