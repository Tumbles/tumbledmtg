import { headers } from "next/headers";
import { auth } from "./auth";

/** The signed-in user, or null (also when the database can't be reached). */
export async function currentUser() {
  try {
    return (await auth.api.getSession({ headers: await headers() }))?.user ?? null;
  } catch (e) {
    console.error("session unavailable", e);
    return null;
  }
}
