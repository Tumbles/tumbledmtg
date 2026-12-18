"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { BuilderProps } from "./builder";
import { builderPref } from "./local";

// The builders read browser storage while they start, so they render in the browser only.
const loading = () => <p className="muted builder-loading">Loading the deckbuilder…</p>;
const Builder = dynamic(() => import("./builder"), { ssr: false, loading });
const MobileBuilder = dynamic(() => import("./mobile"), { ssr: false, loading });

export function BuilderLoader(props: BuilderProps) {
  const [mode, setMode] = useState<"mobile" | "desktop" | null>(null);
  useEffect(() => setMode(builderPref()), []);
  if (!mode) return loading();
  return mode === "mobile" ? <MobileBuilder {...props} /> : <Builder {...props} />;
}
