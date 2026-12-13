import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin, username } from "better-auth/plugins";
import { getDb, schema } from "@/db";
import { syncDiscordAvatar } from "./avatars";
import { claimLegacyUser } from "./legacy-claim";
import { sendMail } from "./mailer";

/** Accounts need an email; a Discord sign-in without the email permission gets this stand-in. */
export const placeholderEmail = (discordId: string) => `${discordId}@discord.tumbledmtg.invalid`;

const discordEnabled = Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(getDb(), { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 8,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({ to: user.email, subject: "Reset your TumbledMTG password", text: `Reset your password: ${url}` });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail({ to: user.email, subject: "Verify your TumbledMTG email", text: `Verify your email: ${url}` });
    },
  },
  socialProviders: discordEnabled
    ? {
        discord: {
          clientId: process.env.DISCORD_CLIENT_ID!,
          clientSecret: process.env.DISCORD_CLIENT_SECRET!,
        },
      }
    : {},
  user: { changeEmail: { enabled: true } },
  account: {
    // Unlinking is refused for an account's last sign-in method, so Discord can be
    // unlinked once an email/password login exists.
    accountLinking: { enabled: true, trustedProviders: ["discord"] },
  },
  databaseHooks: {
    account: {
      create: {
        after: async (account) => {
          if (account.providerId !== "discord") return;
          await claimLegacyUser(account.userId, account.accountId);
          await syncDiscordAvatar(getDb(), account.userId, account.accessToken);
        },
      },
      // Each Discord sign-in refreshes the account's tokens: the moment to copy the Discord avatar.
      update: {
        after: async (account) => {
          if (account.providerId === "discord") await syncDiscordAvatar(getDb(), account.userId, account.accessToken);
        },
      },
    },
  },
  plugins: [username(), admin({ adminRoles: ["admin"] }), nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
