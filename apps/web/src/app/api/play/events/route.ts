import { getDb } from "@/db";
import { playState, sweepAway } from "@/lib/play";
import { maintenance } from "@/lib/maintenance";
import { join, leave, subscribe } from "@/lib/play-bus";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { playSweep?: ReturnType<typeof setInterval> };
g.playSweep ??= setInterval(() => void sweepAway(getDb()).catch((e) => console.error("play sweep", e)), 15_000);

/** Server-sent events: the viewer's play state, sent again after every change. Keeps the viewer online. */
export async function GET(req: Request) {
  const me = await currentUser();
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let last = "";
      let timer: ReturnType<typeof setTimeout> | undefined;
      let closed = false;
      const write = (s: string) => {
        if (closed) return;
        try { controller.enqueue(enc.encode(s)); } catch { stop(); }
      };
      const send = async () => {
        timer = undefined;
        const json = JSON.stringify(await playState(getDb(), me?.id ?? null).catch(() => null));
        if (json !== last && json !== "null") write(`data: ${(last = json)}\n\n`);
      };
      const unsubscribe = subscribe(() => void (timer ??= setTimeout(send, 150)));
      // A card update starts and ends outside the app, so look for it here
      let paused = maintenance();
      const watch = setInterval(() => { const now = maintenance(); if (now !== paused) { paused = now; void send(); } }, 3000);
      const keepAlive = setInterval(() => write(": keep-alive\n\n"), 25_000);
      stop = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(keepAlive);
        clearInterval(watch);
        clearTimeout(timer);
        if (me) leave(me.id);
        try { controller.close(); } catch {}
      };
      req.signal.addEventListener("abort", stop);
      write("retry: 3000\n\n");
      if (me) join(me.id);
      void send();
    },
    cancel() { stop(); },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
}
