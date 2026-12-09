/**
 * Compares the keyword search memory uses today (Postgres full text, ranked by ts_rank_cd) with
 * Neon's BM25 (`lakebase_text`), on a fixed set of facts and past work whose right answers are known.
 * See MEMORY_DESIGN.md §10 and PLAN.md, phase 2, step 4.
 *
 *   BM25_DATABASE_URL=<a Neon *branch*, never the live database> npm run compare:bm25 -w @relay/api
 *
 * Everything happens in a scratch schema, `bm25_compare`, dropped at the end (pass --keep to look
 * at it afterwards). Without `lakebase_text` it measures the current search alone, so it runs locally.
 * Pass --http where port 5432 is blocked: it then goes through Neon's SQL-over-HTTPS endpoint, and
 * the timings include a network round trip per search.
 */
import { Client } from "pg";

type Doc = { id: string; text: string };
type Case = { q: string; want: string };

// A brand's facts and past work, worded like the real thing. Several share common words
// ("post", "focus", "hooks") so ranking, not just matching, decides who comes first.
const DOCS: Doc[] = [
  { id: "time", text: "The user likes to post at 6pm on weekdays" },
  { id: "time-old", text: "Posting time used to be 8am before the audience moved" },
  { id: "lagos", text: "Our audience is mostly in Lagos and Accra" },
  { id: "cheap", text: "Never use the word cheap in any post or caption" },
  { id: "emoji", text: "No emoji in captions, the brand voice is calm" },
  { id: "launch", text: "Version 2 launches on 12 January with team calendars" },
  { id: "price", text: "Tempo costs 6 dollars a month, with a free plan for students" },
  { id: "rival", text: "Competitor Flowtime posts daily study-with-me videos on TikTok" },
  { id: "rival2", text: "Competitor Pomofocus mostly posts carousels on Instagram" },
  { id: "newsletter", text: "The newsletter goes out every Friday morning" },
  { id: "founder", text: "The founder, Ada, records the voiceovers herself" },
  { id: "hashtags", text: "Niche hashtags: #deepwork #studytok #productivity" },
  { id: "format", text: "Short videos under 30 seconds do best for this account" },
  { id: "hooks-focus", text: "Hooks: Your to-do list isn't a plan. 27 minutes of focus beats 4 hours of open tabs. Planned 90 minutes, got 63." },
  { id: "hooks-students", text: "Hooks for students: Exam season? Plan the week, not the night. Study blocks beat all-nighters." },
  { id: "hooks-remote", text: "Hooks for remote engineers: Meetings ate your day again. Protect two deep work blocks before lunch." },
  { id: "plan-week", text: "Content plan for the week: Monday focus myths carousel, Wednesday desk setup video, Friday honest numbers post" },
  { id: "plan-launch", text: "Launch plan for version 2: teaser on 5 January, demo video on 12 January, founder story on 14 January" },
  { id: "research", text: "Research on TikTok: focus timer videos with real screen recordings beat stock footage by 3x" },
  { id: "review", text: "Review of the desk setup video: the hook starts too late, the voiceover begins after 2 seconds" },
  { id: "caption", text: "Caption for the focus myths carousel: Multitasking is a myth. Here is what 47 minutes of real focus looks like." },
  { id: "insights", text: "Insights: the honest numbers post reached 3x the account's usual views; saves doubled" },
  { id: "post-ig", text: "Posted the desk setup video to Instagram as a private draft" },
  { id: "goal", text: "Goal: drive sign-ups from the site, about 5 posts a week" },
];

const CASES: Case[] = [
  { q: "what time do I post?", want: "time" },
  { q: "where is my audience?", want: "lagos" },
  { q: "words I should never use", want: "cheap" },
  { q: "when does version 2 launch?", want: "launch" },
  { q: "how much does Tempo cost?", want: "price" },
  { q: "what is Flowtime doing?", want: "rival" },
  { q: "which day is the newsletter?", want: "newsletter" },
  { q: "who records the voiceovers?", want: "founder" },
  { q: "the hooks about focus", want: "hooks-focus" },
  { q: "hooks for students", want: "hooks-students" },
  { q: "hooks for remote engineers", want: "hooks-remote" },
  { q: "this week's content plan", want: "plan-week" },
  { q: "the launch plan for version 2", want: "plan-launch" },
  { q: "what did the TikTok research find?", want: "research" },
  { q: "review of the desk setup video", want: "review" },
  { q: "caption for the focus myths carousel", want: "caption" },
  { q: "how did the honest numbers post do?", want: "insights" },
  { q: "is the desk setup video posted?", want: "post-ig" },
  { q: "my posting goal", want: "goal" },
  { q: "which hashtags do we use?", want: "hashtags" },
];

const orQuery = (text: string) => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 24).join(" | ");
const out = (s: string) => process.stdout.write(`${s}\n`);
const LIMIT = 5;
const ROUNDS = 20;

type Method = { name: string; search: (q: string) => Promise<string[]> };

async function score(m: Method) {
  let top1 = 0, top5 = 0, rr = 0;
  const misses: string[] = [];
  for (const c of CASES) {
    const ids = await m.search(c.q);
    const at = ids.indexOf(c.want);
    if (at === 0) top1++;
    if (at >= 0 && at < LIMIT) top5++;
    if (at >= 0) rr += 1 / (at + 1);
    if (at !== 0) misses.push(`"${c.q}" → ${ids[0] ?? "nothing"}${at > 0 ? ` (right one at #${at + 1})` : at < 0 ? " (right one not found)" : ""}`);
  }
  const t0 = performance.now();
  for (let r = 0; r < ROUNDS; r++) for (const c of CASES) await m.search(c.q);
  const ms = (performance.now() - t0) / (ROUNDS * CASES.length);
  return { name: m.name, top1, top5, mrr: rr / CASES.length, ms, misses };
}

type Row = Record<string, unknown>;
/** `setup` runs first in the same session (a SET for that query). */
type Db = { query: (sql: string, params?: unknown[], setup?: string) => Promise<{ rows: Row[] }>; end: () => Promise<void> };

async function tcp(url: string): Promise<Db> {
  const c = new Client({ connectionString: url });
  await c.connect();
  return {
    query: async (sql, params, setup) => {
      if (setup) await c.query(setup);
      return c.query(sql, params);
    },
    end: () => c.end(),
  };
}

/** Neon's SQL over HTTPS: every call is its own transaction, so a SET goes in with its query. */
function http(url: string): Db {
  const endpoint = `https://${new URL(url).host}/sql`;
  const headers = { "Neon-Connection-String": url, "Content-Type": "application/json" };
  const post = async (body: unknown) => {
    const res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(body) });
    const json = (await res.json()) as { message?: string; rows?: Row[]; results?: { rows: Row[] }[] };
    if (!res.ok) throw new Error(json.message ?? `HTTP ${res.status}`);
    return json;
  };
  return {
    query: async (sql, params = [], setup) => {
      if (!setup) return { rows: (await post({ query: sql, params })).rows ?? [] };
      const { results } = await post({ queries: [{ query: setup.replace(/^SET /, "SET LOCAL "), params: [] }, { query: sql, params }] });
      return { rows: results?.[1]?.rows ?? [] };
    },
    end: async () => {},
  };
}

async function main() {
  const url = process.env.BM25_DATABASE_URL;
  if (!url) throw new Error("Set BM25_DATABASE_URL to a Neon branch (not the live database).");
  const keep = process.argv.includes("--keep");
  const c = process.argv.includes("--http") ? http(url) : await tcp(url);
  out(`Database: ${new URL(url).host}`);

  await c.query("DROP SCHEMA IF EXISTS bm25_compare CASCADE");
  await c.query("CREATE SCHEMA bm25_compare");
  await c.query(`CREATE TABLE bm25_compare.docs (id text PRIMARY KEY, text text NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED)`);
  for (const d of DOCS) await c.query("INSERT INTO bm25_compare.docs (id, text) VALUES ($1, $2)", [d.id, d.text]);
  await c.query("CREATE INDEX docs_tsv ON bm25_compare.docs USING gin (tsv)");

  const methods: Method[] = [
    {
      name: "Plain full text (today)",
      search: async (q) => {
        const { rows } = await c.query(
          "SELECT id FROM bm25_compare.docs WHERE tsv @@ to_tsquery('english', $1) ORDER BY ts_rank_cd(tsv, to_tsquery('english', $1)) DESC LIMIT $2",
          [orQuery(q), LIMIT],
        );
        return rows.map((r) => String(r.id));
      },
    },
  ];

  let bm25 = false;
  try {
    await c.query("CREATE EXTENSION IF NOT EXISTS lakebase_text");
    await c.query("CREATE INDEX docs_bm25 ON bm25_compare.docs USING lakebase_bm25 (tsv tsvector_bm25_ops)");
    bm25 = true;
    methods.push({
      name: "BM25 (lakebase_text)",
      search: async (q) => {
        // <@> is the negative BM25 score: lower is better, 0 is no match.
        const { rows } = await c.query(
          `SELECT id, tsv <@> to_bm25query(to_tsvector('english', $1), 'bm25_compare.docs_bm25') AS score
             FROM bm25_compare.docs ORDER BY score LIMIT $2`,
          [q, LIMIT],
          `SET lakebase_bm25.default_limit TO ${LIMIT}`,
        );
        return rows.filter((r) => Number(r.score) < 0).map((r) => String(r.id));
      },
    });
  } catch (e) {
    out(`BM25 isn't available here (${(e as Error).message.split("\n")[0]}). Measuring today's search only.`);
  }

  const results = [];
  for (const m of methods) results.push(await score(m));

  out(`\n${CASES.length} questions over ${DOCS.length} saved items\n`);
  out("Method                     Right first   In top 5   MRR    ms per search");
  for (const r of results) out(`${r.name.padEnd(27)}${`${r.top1}/${CASES.length}`.padEnd(14)}${`${r.top5}/${CASES.length}`.padEnd(11)}${r.mrr.toFixed(2).padEnd(7)}${r.ms.toFixed(1)}`);
  for (const r of results) if (r.misses.length) out(`\n${r.name}, not first:\n  ${r.misses.join("\n  ")}`);
  if (bm25) {
    const [plain, b] = results;
    const verdict = b.top1 > plain.top1 || (b.top1 === plain.top1 && b.mrr > plain.mrr + 0.02) ? "BM25 ranks better on this set." : "No clear gain from BM25 on this set: keep plain full text.";
    out(`\n${verdict}`);
  }

  if (!keep) await c.query("DROP SCHEMA bm25_compare CASCADE");
  await c.end();
}

main().catch((e) => {
  process.stderr.write(`${e instanceof Error ? e.message : e}\n`);
  process.exit(1);
});
