"use client";
import dynamic from "next/dynamic";
import type { BuilderProps } from "./builder";

// The builder reads browser storage while it starts, so it renders in the browser only.
const Builder = dynamic(() => import("./builder"), { ssr: false, loading: () => <p className="muted builder-loading">Loading the deckbuilder…</p> });

export function BuilderLoader(props: BuilderProps) {
  return <Builder {...props} />;
}
