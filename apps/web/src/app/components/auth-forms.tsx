"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { Avatar } from "./avatar";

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

function Field({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label>
      {label}
      <input {...props} />
    </label>
  );
}

function DiscordButton({ callbackURL, label }: { callbackURL: string; label: string }) {
  return (
    <button type="button" className="secondary" onClick={() => authClient.signIn.social({ provider: "discord", callbackURL })}>
      {label}
    </button>
  );
}

/** The big Discord button at the top of the sign-in popup. It shows even where Discord sign-in isn't set up yet. */
function FeaturedDiscord({ enabled, callbackURL }: { enabled: boolean; callbackURL: string }) {
  const [note, setNote] = useState(false);
  return (
    <div className="discord-feature">
      <button
        type="button"
        className="discord-btn"
        onClick={() => (enabled ? authClient.signIn.social({ provider: "discord", callbackURL }) : setNote(true))}
      >
        Continue with Discord
      </button>
      {note && <p className="muted">Discord sign-in isn&apos;t available yet. Use your email or username below.</p>}
      <p className="discord-or muted"><span>or sign in with your account</span></p>
    </div>
  );
}

/**
 * `onDone` replaces going to `next` after signing in with a password (the sign-in popup reloads the page).
 * `featureDiscord` puts a prominent Discord button first, shown even when `discord` is false.
 */
export function SignInForm({ discord, next = "/", onDone, title = "Sign in", featureDiscord = false }: { discord: boolean; next?: string; onDone?: () => void; title?: string; featureDiscord?: boolean }) {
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
    <>
      <h1>{title}</h1>
      {featureDiscord ? <FeaturedDiscord enabled={discord} callbackURL={next} /> : discord && <p><DiscordButton callbackURL={next} label="Continue with Discord" /></p>}
      <form className="stack" onSubmit={submit}>
        <Field label="Email or username" value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" required />
        <Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>Sign in</button>
      </form>
      <p><Link href="/forgot-password">Forgot password?</Link> · <Link href={next === "/" ? "/sign-up" : `/sign-up?next=${encodeURIComponent(next)}`}>Create an account</Link></p>
    </>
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
  if (sent) return <p className="ok">Check {email} for a link to verify your email address.</p>;
  return (
    <>
      <h1>Create an account</h1>
      {discord && <p><DiscordButton callbackURL={next} label="Continue with Discord" /></p>}
      <form className="stack" onSubmit={submit}>
        <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        <Field label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="nickname" required minLength={3} maxLength={30} />
        <Field label="Password (8+ characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>Sign up</button>
      </form>
      <p><Link href="/sign-in">Already have an account?</Link></p>
    </>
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

export function OnboardingForm() {
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const [username, setUsername] = useState("");
  const { error, busy, submit } = useSubmit(
    () => authClient.updateUser({ username, displayUsername: username }),
    () => {
      router.push("/");
      router.refresh();
    },
  );
  useEffect(() => {
    if (!isPending && !data) router.replace("/sign-in");
    if (data?.user.username) router.replace("/");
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
