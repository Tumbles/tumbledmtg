import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { marked } from "marked";
import { notFound } from "next/navigation";

const SLUGS = ["standard", "duplex"] as const;
const dir = () => process.env.RULES_DIR ?? path.join(process.cwd(), "../../content/rules");

export function generateStaticParams() {
  return SLUGS.map((slug) => ({ slug }));
}
export const dynamicParams = false;

function load(slug: string): { title: string; html: string } | null {
  if (!(SLUGS as readonly string[]).includes(slug)) return null;
  const md = readFileSync(path.join(dir(), `${slug}.md`), "utf8");
  return { title: /^# (.+)$/m.exec(md)?.[1] ?? slug, html: marked.parse(md.replace(/^# .+\n/, ""), { async: false }) };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: load((await params).slug)?.title };
}

export default async function Rules({ params }: { params: Promise<{ slug: string }> }) {
  const page = load((await params).slug);
  if (!page) notFound();
  // The Markdown is our own repository content, not user input.
  return (
    <div className="prose">
      <h1>{page.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: page.html }} />
    </div>
  );
}
