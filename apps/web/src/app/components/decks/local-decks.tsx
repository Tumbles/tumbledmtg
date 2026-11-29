"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getFormat } from "@tbld/rules";
import { authClient } from "@/lib/auth-client";
import { localDecks, removeLocalDeck, type LocalDeck } from "../builder/local";

async function saveToAccount(d: LocalDeck): Promise<boolean> {
  const res = await fetch("/api/decks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: d.name.trim() || "Untitled deck", format: d.format, visibility: d.visibility, description: d.description, list: d.list }),
  }).catch(() => null);
  if (res?.ok) removeLocalDeck(d.id);
  return Boolean(res?.ok);
}

/** Decks kept in this browser: a quiet button on the decks page that opens them in a popup. */
export function LocalDecks() {
  const { data } = authClient.useSession();
  const [decks, setDecks] = useState<LocalDeck[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => setDecks(localDecks()), []);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  if (!decks.length) return null;
  const refresh = () => setDecks(localDecks());
  return (
    <>
      <button type="button" className="local-decks-btn small" onClick={() => setOpen(true)}>Decks in this browser ({decks.length})</button>
      {open && (
        <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="modal" role="dialog" aria-label="Decks in this browser" style={{ width: "min(640px, 100%)" }}>
            <button type="button" className="icon close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
            <h2>Decks in this browser</h2>
            <p className="muted small">{data?.user ? "These decks aren't in your account yet." : "Sign in to save these decks to an account."}</p>
            <table className="deck-table">
              <tbody>
                {decks.map((d) => (
                  <tr key={d.id}>
                    <td><Link href={`/build?local=${d.id}`}>{d.name || "Untitled deck"}</Link></td>
                    <td className="muted">{getFormat(d.format).name}</td>
                    <td className="muted">{new Date(d.updatedAt).toLocaleDateString()}</td>
                    <td>
                      {data?.user && <button type="button" className="link" onClick={async () => { await saveToAccount(d); refresh(); window.location.reload(); }}>Save to my account</button>}{" "}
                      <button type="button" className="link" onClick={() => { if (window.confirm("Remove this deck from this browser?")) { removeLocalDeck(d.id); refresh(); } }}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

/** After sign-in: offers to save decks kept in this browser to the account. */
export function LocalDeckOffer() {
  const { data } = authClient.useSession();
  const path = usePathname();
  const [decks, setDecks] = useState<LocalDeck[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem("tbld.offerDismissed") === "1";
    } catch {}
    setDecks(dismissed ? [] : localDecks());
  }, [data?.user?.id]);
  if (!data?.user || !decks.length || path.startsWith("/build") || path.endsWith("/edit")) return null;
  const dismiss = () => {
    try {
      sessionStorage.setItem("tbld.offerDismissed", "1");
    } catch {}
    setDecks([]);
  };
  return (
    <div className="container offer">
      <span>{decks.length === 1 ? "A deck is" : `${decks.length} decks are`} kept in this browser.</span>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true);
        for (const d of decks) await saveToAccount(d);
        setBusy(false);
        setDecks(localDecks());
      }}>Save to my account</button>
      <button type="button" className="secondary" onClick={dismiss}>Not now</button>
    </div>
  );
}
