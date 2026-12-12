"use client";
import { usePathname } from "next/navigation";
import { useState } from "react";

/** A small "Report a bug" button in the bottom-right corner of every page. */
export function BugReportButton() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  async function send() {
    setState("sending");
    try {
      const res = await fetch("/api/bug-reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "site", message: text, pageUrl: location.href }),
      });
      if (!res.ok) throw new Error();
      setState("sent"); setText("");
      setTimeout(() => { setOpen(false); setState("idle"); }, 1500);
    } catch { setState("error"); }
  }
  if (path.startsWith("/match/")) return null;
  return (
    <div className="bug-report">
      {open ? (
        <div className="bug-report-box">
          <textarea autoFocus rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What went wrong?" aria-label="Describe the bug" />
          <div className="bug-report-row">
            <button disabled={!text.trim() || state === "sending"} onClick={() => void send()}>Send</button>
            <button className="secondary" onClick={() => setOpen(false)}>Cancel</button>
            {state === "sent" && <span className="ok small">Thanks, sent.</span>}
            {state === "error" && <span className="error small">Couldn't send.</span>}
          </div>
        </div>
      ) : (
        <button className="bug-report-open" onClick={() => setOpen(true)} title="Report a bug">🐞 Report a bug</button>
      )}
    </div>
  );
}
