import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Search syntax" };

const rows: [string, string, string?][] = [
  ["giant", "Name contains “giant”. Several words must all match; quote a phrase: \"giant spider\"."],
  ["name:giant  title:giant", "Name, the same as typing the words on their own."],
  ['!"Test Bolt"', "Exact name."],
  ["o:flying  text:\"draw a card\"", "Card text contains. ~ stands for the card's own name."],
  ["t:creature  t:elf  t:legendary", "Type line contains (types, supertypes, subtypes)."],
  ["c:wu", "Has at least white and blue. Also c:c (colourless), c:m (multicolour)."],
  ["c=wu", "Exactly white and blue."],
  ["c<=wu  (or c:+wu)", "Can be played in a white-blue deck: colourless, white, blue or white-blue. Hybrid cards count for either colour."],
  ["mv<=3  mv=2  mv>=5", "Mana value. Also pow and tou; pow>tou compares them."],
  ["r:rare  r>=uncommon", "Rarity."],
  ["is:online", "Can be played online now."],
  ["is:counterspell  tag:new", "Tags set by TumbledMTG."],
  ["t:creature or t:sorcery", "Both. Use “or” for either, ( ) to group and - to negate: -t:land (c:r or c:u)."],
  ["order:mv dir:desc", "Sort by name, mv, color, rarity, pow or tou. Default: nonlands first, then mana value, then mono before multicoloured, then WUBRG. Basic lands always come last."],
];

export default function Syntax() {
  return (
    <div className="prose">
      <h1>Search syntax</h1>
      <p>Based on Scryfall's. Old TumbledMTG forms such as <code>c:=wu</code>, <code>o:(a,b)</code> and <code>cmc:3</code> still work.</p>
      <table>
        <tbody>
          {rows.map(([q, m, link]) => (
            <tr key={q}>
              <td><Link href={`/search?q=${encodeURIComponent(link ?? q.split("  ")[0]!.replace(/ \(.*/, ""))}`}><code>{q}</code></Link></td>
              <td>{m}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
