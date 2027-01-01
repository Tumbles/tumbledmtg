"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Copies the decklist as text; the icon turns into a tick for a moment. */
export function CopyButton({ plain }: { plain: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className={copied ? "secondary icon-btn copied" : "secondary icon-btn"} aria-label={copied ? "Decklist copied" : "Copy decklist"} title={copied ? "Copied" : "Copy decklist"}
      onClick={() => navigator.clipboard.writeText(plain).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {copied ? <path d="M5 13l4 4L19 7" /> : <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>}
      </svg>
    </button>
  );
}

export function PublishDeckButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="secondary" disabled={busy} title="Adds a locked copy of this version to the public decklists" onClick={async () => {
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
      else {
        window.alert("Couldn't delete this decklist.");
        setBusy(false);
      }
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
