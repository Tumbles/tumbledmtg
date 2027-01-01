import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { marked } from "marked";
import { notFound } from "next/navigation";

const SLUGS = ["standard"] as const;
const dir = () => process.env.RULES_DIR ?? path.join(process.cwd(), "../../content/rules");

export function generateStaticParams() {
  return SLUGS.map((slug) => ({ slug }));
}
export const dynamicParams = false;

const slugify = (t: string) => t.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function load(slug: string): { title: string; html: string; toc: { id: string; text: string }[] } | null {
  if (!(SLUGS as readonly string[]).includes(slug)) return null;
  const md = readFileSync(path.join(dir(), `${slug}.md`), "utf8");
  const toc: { id: string; text: string }[] = [];
  // Every heading gets an id, and the rules under "Important rules" and the smaller differences become the page's jump list
  const html = marked.parse(md.replace(/^# .+\n/, ""), { async: false }).replace(/<h([23])>(.+?)<\/h\1>/g, (_, level: string, text: string) => {
    const id = slugify(text);
    if (level === "3" || /smaller/i.test(text)) toc.push({ id, text: text.replace(/<[^>]+>/g, "") });
    return `<h${level} id="${id}">${text}</h${level}>`;
  });
  return { title: /^# (.+)$/m.exec(md)?.[1] ?? slug, html, toc };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: load((await params).slug)?.title };
}

export default async function Rules({ params }: { params: Promise<{ slug: string }> }) {
  const page = load((await params).slug);
  if (!page) notFound();
  // The Markdown is our own repository content, not user input.
  return (
    <div className="rules-page">
      <h1>{page.title}</h1>
      <div className="rules-layout">
        <nav className="rules-toc" aria-label="On this page">
          <span className="rules-toc-title">On this page</span>
          {page.toc.map((t) => <a key={t.id} href={`#${t.id}`}>{t.text}</a>)}
        </nav>
        <div className="prose" dangerouslySetInnerHTML={{ __html: page.html }} />
      </div>
    </div>
  );
}
