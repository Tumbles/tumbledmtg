"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";
import { Avatar } from "./avatar";
import { DiscordIcon } from "./discord-icon";

function useSubmit(action: () => Promise<{ error?: { message?: string } | null } | void>, onDone: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await action();
      if (res?.error) setError(res.error.message ?? "Something went wrong");
      else onDone();
    } catch {
      setError("Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, submit };
}

function Field({ label, type = "text", ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label>
      {label}
      <input type={type} {...props} />
    </label>
  );
}

/** The blurple button and the "or" line under it. Only where Discord sign-in works. */
function DiscordSignIn({ callbackURL }: { callbackURL: string }) {
  return (
    <>
      <button type="button" className="discord-btn with-icon" onClick={() => authClient.signIn.social({ provider: "discord", callbackURL })}>
        <DiscordIcon />Continue with Discord
      </button>
      <p className="discord-or muted"><span>or</span></p>
    </>
  );
}

/** "Sign in to play against a player": the title names what the visitor asked for. */
function titleFor(action: "Sign in" | "Create an account", next: string) {
  const path = next.split("?")[0];
  if (path === "/play") return `${action} to play against a player`;
  if (path === "/build") return `${action} to save your deck`;
  return action;
}

const withNext = (page: string, next: string) => (next === "/" ? page : `${page}?next=${encodeURIComponent(next)}`);

/** For a page that works signed out. */
function ContinueSignedOut({ next }: { next: string }) {
  const path = next.split("?")[0];
  if (path !== "/play" && path !== "/build") return null;
  return <Link className="button ghost auth-continue" href={next}>Continue without signing in</Link>;
}

/** `popup` is the sign-in popup: its own title and frame, and `onDone` instead of going to `next` (it reloads the page). */
export function SignInForm({ discord, next = "/", onDone, title, popup = false }: { discord: boolean; next?: string; onDone?: () => void; title?: string; popup?: boolean }) {
  const router = useRouter();
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const { error, busy, submit } = useSubmit(
    () => (id.includes("@") ? authClient.signIn.email({ email: id, password }) : authClient.signIn.username({ username: id, password })),
    () => {
      if (onDone) return onDone();
      router.push(next);
      router.refresh();
    },
  );
  return (
    <div className={popup ? "auth" : "auth auth-panel"}>
      <h1>{title ?? titleFor("Sign in", next)}</h1>
      {discord && <DiscordSignIn callbackURL={next} />}
      <form className="stack" onSubmit={submit}>
        <Field label="Email or username" value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" required />
        <Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>Sign in</button>
        <Link className="button outline" href={withNext("/sign-up", next)}>Create Account</Link>
      </form>
      <p className="auth-forgot"><Link href="/forgot-password">Forgot password?</Link></p>
      {!popup && <ContinueSignedOut next={next} />}
    </div>
  );
}

export function SignUpForm({ discord, next = "/" }: { discord: boolean; next?: string }) {
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const { error, busy, submit } = useSubmit(
    () => authClient.signUp.email({ email, password, name: username, username, callbackURL: next }),
    () => setSent(true),
  );
  if (sent) return <div className="auth auth-panel"><p className="ok">Check {email} for a link to verify your email address.</p><ContinueSignedOut next={next} /></div>;
  return (
    <div className="auth auth-panel">
      <h1>{titleFor("Create an account", next)}</h1>
      {discord && <DiscordSignIn callbackURL={next} />}
      <form className="stack" onSubmit={submit}>
        <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        <Field label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="nickname" required minLength={3} maxLength={30} />
        <Field label="Password (8 or more characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>Create Account</button>
        <Link className="button outline" href={withNext("/sign-in", next)}>Sign in</Link>
      </form>
      <ContinueSignedOut next={next} />
    </div>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { error, busy, submit } = useSubmit(() => authClient.requestPasswordReset({ email, redirectTo: "/reset-password" }), () => setSent(true));
  if (sent) return <p className="ok">If an account exists for {email}, a reset link is on its way.</p>;
  return (
    <>
      <h1>Reset password</h1>
      <form className="stack" onSubmit={submit}>
        <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>Send reset link</button>
      </form>
    </>
  );
}

export function ResetPasswordForm({ token }: { token: string | null }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const { error, busy, submit } = useSubmit(
    () => authClient.resetPassword({ newPassword: password, token: token ?? "" }),
    () => router.push("/sign-in"),
  );
  if (!token) return <p className="error">This reset link is invalid or has expired.</p>;
  return (
    <>
      <h1>Choose a new password</h1>
      <form className="stack" onSubmit={submit}>
        <Field label="New password (8+ characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>Save password</button>
      </form>
    </>
  );
}

/** The page asked for before signing in, carried on the onboarding address. */
const askedFor = () => safeNext(new URLSearchParams(window.location.search).get("next") ?? undefined);

export function OnboardingForm() {
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const [username, setUsername] = useState("");
  const { error, busy, submit } = useSubmit(
    () => authClient.updateUser({ username, displayUsername: username }),
    () => {
      router.push(askedFor());
      router.refresh();
    },
  );
  useEffect(() => {
    if (!isPending && !data) router.replace("/sign-in");
    if (data?.user.username) router.replace(askedFor());
  }, [data, isPending, router]);
  if (!data?.user || data.user.username) return null;
  return (
    <>
      <h1>Choose a username</h1>
      <p className="muted">Signed in as {data.user.name}. Pick the name other players will see.</p>
      <form className="stack" onSubmit={submit}>
        <Field label="Username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={30} />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>Continue</button>
      </form>
    </>
  );
}

export function AccountPanel({ discord }: { discord: boolean }) {
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const [accounts, setAccounts] = useState<{ id: string; providerId: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    const res = await authClient.listAccounts();
    setAccounts(res.data?.map((a) => ({ id: a.id, providerId: a.providerId })) ?? []);
  };
  useEffect(() => {
    if (!isPending && !data) router.replace("/sign-in");
    if (data) void refresh();
  }, [data, isPending, router]);

  if (!data?.user) return null;
  const providers = accounts?.map((a) => a.providerId);
  const discordAccount = accounts?.find((a) => a.providerId === "discord");
  const hasPassword = providers?.includes("credential");
  const realEmail = !data.user.email.endsWith("@discord.tumbledmtg.invalid");
  let discordControl: ReactNode = null;
  if (discord && accounts) {
    discordControl = discordAccount ? (
      <button
        className="secondary"
        disabled={!hasPassword}
        title={hasPassword ? undefined : "Add a password first so you can still sign in"}
        onClick={async () => {
          const res = await authClient.unlinkAccount({ accountId: discordAccount.id });
          setError(res.error?.message ?? null);
          await refresh();
        }}
      >
        Unlink Discord
      </button>
    ) : (
      <button className="secondary" onClick={() => authClient.linkSocial({ provider: "discord", callbackURL: "/account" })}>
        Link Discord
      </button>
    );
  }
  return (
    <>
      <h1>{data.user.displayUsername || data.user.username}</h1>
      {data.user.username && <p><Link href={`/players/${data.user.username}`}>View my public profile</Link></p>}
      <table>
        <tbody>
          <tr><td className="muted">Email</td><td>{realEmail ? <>{data.user.email}{!data.user.emailVerified && " (not verified)"}</> : <span className="muted">None (optional)</span>}</td></tr>
          <tr><td className="muted">Sign-in</td><td>{providers?.map((p) => (p === "credential" ? "email and password" : p)).join(", ")}</td></tr>
        </tbody>
      </table>
      {data.user.username && <AvatarSettings username={data.user.username} discordLinked={Boolean(discordAccount)} />}
      {error && <p className="error">{error}</p>}
      <p>{discordControl}</p>
      <p>
        <button
          onClick={async () => {
            await authClient.signOut();
            router.push("/");
            router.refresh();
          }}
        >
          Sign out
        </button>
      </p>
    </>
  );
}

/** Add or change the account's email. Optional for Discord players; it enables password reset and site emails. */
function EmailForm({ hasEmail }: { hasEmail: boolean }) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const { error, busy, submit } = useSubmit(
    () => authClient.changeEmail({ newEmail: email, callbackURL: "/account" }),
    () => setMsg(`Check ${email} for a link to verify it.`),
  );
  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "12px 0" }}>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={hasEmail ? "New email" : "Add an email (optional)"} aria-label="Email" required />
      <button disabled={busy}>{hasEmail ? "Change email" : "Add email"}</button>
      {msg && <span className="ok small">{msg}</span>}
      {error && <span className="error small">{error}</span>}
    </form>
  );
}

type AvatarState = { fromDiscord: boolean; uploaded: boolean; hasImage: boolean; discordLinked: boolean; version: number; synced?: boolean };

/** Upload or remove an avatar, and the "Update avatar from Discord" setting (api/account/avatar). */
function AvatarSettings({ username, discordLinked }: { username: string; discordLinked: boolean }) {
  const [st, setSt] = useState<AvatarState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bust, setBust] = useState(0);
  const call = async (init: RequestInit, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/account/avatar", init);
      const j = (await res.json().catch(() => ({}))) as AvatarState & { error?: string };
      if (!res.ok) setMsg({ ok: false, text: j.error ?? "That didn't work. Try again." });
      else {
        setSt(j);
        setBust(Date.now());
        if (j.synced === false) setMsg({ ok: true, text: "Your Discord avatar will be used from your next Discord sign-in." });
        else if (ok) setMsg({ ok: true, text: ok });
      }
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void fetch("/api/account/avatar").then((r) => (r.ok ? r.json() : null)).then((j) => j && setSt(j as AvatarState));
  }, [discordLinked]);
  return (
    <div className="avatar-settings" style={{ display: "flex", gap: 16, alignItems: "center", margin: "16px 0", flexWrap: "wrap" }}>
      <Avatar username={username} size={72} version={bust || st?.version} />
      <div style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <label className="button" style={{ cursor: busy ? "default" : "pointer" }}>
            Upload avatar
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: "That picture is over 5 MB." });
                const fd = new FormData();
                fd.append("file", file);
                void call({ method: "POST", body: fd }, "Avatar updated.");
              }}
            />
          </label>
          {st?.uploaded && <button className="secondary" disabled={busy} onClick={() => call({ method: "DELETE" }, "Uploaded avatar removed.")}>Remove uploaded avatar</button>}
        </div>
        <span className="muted small">PNG, JPEG, WebP or GIF, up to 5 MB. It is cropped to a square.</span>
        {st?.discordLinked && (
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={st.fromDiscord}
              disabled={busy}
              onChange={(e) => call({ method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ fromDiscord: e.target.checked }) })}
            />
            Update avatar from Discord each time I sign in with Discord
          </label>
        )}
        {msg && <span className={(msg.ok ? "ok" : "error") + " small"}>{msg.text}</span>}
      </div>
    </div>
  );
}
