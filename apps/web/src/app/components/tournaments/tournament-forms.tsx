"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { call, Modal } from "../play/play-client";
import { BOT_FILL_LABELS, BOT_FILLS, BOT_MAX, WEEKDAYS } from "@/lib/tournament-config";

/** The collapsible TumbleBot settings of a tournament or weekly template. It starts collapsed. */
function BotSettings({ min, fill, onMin, onFill }: { min: number; fill: string; onMin: (n: number) => void; onFill: (f: string) => void }) {
  return (
    <details className="bot-settings">
      <summary>TumbleBot Settings</summary>
      <div className="settings">
        <label>Minimum TumbleBots
          <input type="number" min={0} max={BOT_MAX} step={1} value={min} onChange={(e) => onMin(Math.max(0, Math.min(BOT_MAX, Math.floor(Number(e.target.value)) || 0)))} />
        </label>
        <label>Add TumbleBots so that the number of players is:
          <button type="button" className="toggle-btn" onClick={() => onFill(BOT_FILLS[(BOT_FILLS.indexOf(fill as (typeof BOT_FILLS)[number]) + 1) % BOT_FILLS.length]!)}>{BOT_FILL_LABELS[fill] ?? fill}</button>
        </label>
      </div>
    </details>
  );
}

export interface FormInitial {
  name: string;
  description: string;
  structure: string;
  seeding: string;
  topCut: number;
  swissRounds: number | null;
  startsAt: string;
  botMin: number;
  botFill: string;
}

/** `<input type=datetime-local>` takes the viewer's local time. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Creates a hand-planned tournament, or (with `editId`) edits one that hasn't started. */
export function TournamentForm({ initial, editId, weekly, onDone }: { initial?: FormInitial; editId?: string; weekly?: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: initial?.name ?? "", description: initial?.description ?? "", structure: initial?.structure ?? "single_elim", seeding: initial?.seeding ?? "random",
    topCut: initial?.topCut ?? 0, swissRounds: initial?.swissRounds ?? ("" as number | ""), startsAt: initial ? toLocalInput(initial.startsAt) : "",
    botMin: initial?.botMin ?? 0, botFill: initial?.botFill ?? "none",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const swiss = f.structure === "swiss";
  const submit = async () => {
    setBusy(true);
    setError(null);
    const body = { ...f, startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : "", swissRounds: swiss && f.swissRounds !== "" ? Number(f.swissRounds) : null, topCut: swiss ? Number(f.topCut) : 0 };
    const res = editId ? await call("POST", `/api/tournaments/${editId}`, { action: "edit", ...body }) : await call("POST", "/api/tournaments", body);
    setBusy(false);
    if (!res.ok) return setError(String(res.data.error ?? "Something went wrong."));
    if (!editId && typeof res.data.id === "string") router.push(`/tournaments/${res.data.id}`);
    else router.refresh();
    onDone?.();
  };
  return (
    <form className="play-dialog" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label>Name <input type="text" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={100} required /></label>
      <label>Description <textarea value={f.description} onChange={(e) => set("description", e.target.value)} rows={3} /></label>
      <div className="settings">
        {!weekly && (
          <label>Structure
            <select value={f.structure} onChange={(e) => set("structure", e.target.value)}>
              <option value="single_elim">Single elimination</option>
              <option value="double_elim">Double elimination</option>
              <option value="swiss">Swiss</option>
            </select>
          </label>
        )}
        {!weekly && (
          <label>Seeding
            <select value={f.seeding} onChange={(e) => set("seeding", e.target.value)}>
              <option value="random">Random</option>
              <option value="rating">By rating</option>
            </select>
          </label>
        )}
        {swiss && (
          <label>Top cut
            <select value={f.topCut} onChange={(e) => set("topCut", Number(e.target.value))}>
              <option value={0}>None</option>
              <option value={4}>Top 4</option>
              <option value={8}>Top 8</option>
            </select>
          </label>
        )}
        {swiss && <label>Swiss rounds <input type="number" min={1} max={15} value={f.swissRounds} onChange={(e) => set("swissRounds", e.target.value === "" ? "" : Number(e.target.value))} placeholder="By players" /></label>}
        <label>Starts <input type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} required /></label>
      </div>
      <BotSettings min={f.botMin} fill={f.botFill} onMin={(n) => set("botMin", n)} onFill={(v) => set("botFill", v)} />
      <p className="small muted">Best of 3{f.structure === "double_elim" ? " (the Grand Final is one best of 5)" : ""}. Times are in your own time zone. Check-in opens 30 minutes before the start.</p>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button disabled={busy}>{editId ? "Save" : "Create tournament"}</button></div>
    </form>
  );
}

export function EditTournament({ id, initial, weekly }: { id: string; initial: FormInitial; weekly: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="secondary" onClick={() => setOpen(true)}>Edit</button>
      {open && <Modal title="Edit tournament" onClose={() => setOpen(false)}><TournamentForm initial={initial} editId={id} weekly={weekly} onDone={() => setOpen(false)} /></Modal>}
    </>
  );
}

export interface TemplateRow {
  id: string;
  name: string;
  description: string;
  weekday: number;
  time: string;
  active: boolean;
  botMin: number;
  botFill: string;
}

/** Creates a weekly template, or changes one. */
export function TemplateForm({ initial, onDone }: { initial?: TemplateRow; onDone?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ name: initial?.name ?? "TumbledMTG Weekly", description: initial?.description ?? "", weekday: initial?.weekday ?? 5, time: initial?.time ?? "18:00", botMin: initial?.botMin ?? 0, botFill: initial?.botFill ?? "none" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    const res = await call("POST", "/api/tournament-templates", { id: initial?.id, active: initial?.active ?? true, ...f, ...extra });
    setBusy(false);
    if (!res.ok) return setError(String(res.data.error ?? "Something went wrong."));
    router.refresh();
    onDone?.();
  };
  return (
    <form className="play-dialog" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label>Name <input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={100} /></label>
      <label>Description <textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={2} /></label>
      <div className="settings">
        <label>Day
          <select value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
        </label>
        <label>Time (Vancouver) <input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} required /></label>
      </div>
      <BotSettings min={f.botMin} fill={f.botFill} onMin={(n) => setF({ ...f, botMin: n })} onFill={(v) => setF({ ...f, botFill: v })} />
      <p className="small muted">Single elimination, best of 3, random seeding. Each tournament opens for registration 7 days before its start.</p>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {initial && <button type="button" className="secondary" disabled={busy} onClick={() => void save({ active: !initial.active })}>{initial.active ? "Stop" : "Resume"}</button>}
        <button disabled={busy}>{initial ? "Save" : "Add weekly template"}</button>
      </div>
    </form>
  );
}

export function EditTemplate({ t }: { t: TemplateRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="secondary" onClick={() => setOpen(true)}>Edit</button>
      {open && <Modal title="Weekly template" onClose={() => setOpen(false)}><TemplateForm initial={t} onDone={() => setOpen(false)} /></Modal>}
    </>
  );
}
