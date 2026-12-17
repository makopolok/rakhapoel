export interface Env {
  SEEN_ARTICLES: KVNamespace;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
}

interface Article {
  source: string;
  title: string;
  url: string;
  // Publication time in ms since epoch, or null when the source gives no parsable date
  published: number | null;
  // Posted only to fill the slots other items leave in a run
  lowPriority?: boolean;
  // Overrides the URL-based dedupe key (forum threads: one post per thread per day)
  key?: string;
  // Records the source's first items separately from other pages under the same name
  primeKey?: string;
}

interface FeedSource {
  name: string;
  url: string;
  // true: keep only Hapoel Tel Aviv football headlines (general sports feeds)
  // false: keep everything (Hapoel-only sources such as the fans forum)
  filter: boolean;
  // Items whose title or forum/category matches this are low priority (checked on the raw item)
  lowPriority?: RegExp;
  // Forum feeds: dedupe by thread title per Israel day, so a busy thread posts at most once a day
  perThreadDaily?: boolean;
}

// 1. Feeds (RSS or Atom)
const FEED_SOURCES: FeedSource[] = [
  // Walla Sport, Israeli football section (feed 3 was Walla's general news feed)
  { name: "ONE", url: "https://www.one.co.il/rss", filter: true },
  { name: "Walla! Sport", url: "https://rss.walla.co.il/feed/156", filter: true },
  { name: "Ynet Sport", url: "https://www.ynet.co.il/Integration/StoryRss3.xml", filter: true },
  // Fans forum: new topics only, football and basketball sections
  // New topics, and new replies (each active thread at most once a day). Topics from the
  // "משמרות המהפכה של אוסישקין" board are low priority: they only fill leftover slots.
  { name: "השדים האדומים", url: "https://www.shedim.org/app.php/feed/topics", filter: false, lowPriority: /משמרות\s*המהפכה/, perThreadDaily: true },
  { name: "השדים האדומים", url: "https://www.shedim.org/app.php/feed", filter: false, lowPriority: /משמרות\s*המהפכה/, perThreadDaily: true },
  // Fan podcasts: every new episode
  { name: "🎙 לא מציאה", url: "https://anchor.fm/s/f5edc8f8/podcast/rss", filter: false },
  { name: "🎙 צבע אדום", url: "https://rss.castbox.fm/everest/174e9e5db0274cc790be16a25d715c7c.xml", filter: false },
  { name: "🎙 קורבה פוד", url: "https://anchor.fm/s/108c95a00/podcast/rss", filter: false },
  { name: "🎙 הפוֹדל", url: "https://anchor.fm/s/108756314/podcast/rss", filter: false },
  { name: "🎙 ONE הפועל תל אביב", url: "https://www.omnycontent.com/d/playlist/ae6ed7c5-9419-4a64-8b67-ae6e00cf868a/3616e511-acde-44a4-b246-ae7600d2f756/7602ca6b-0bdc-41ec-af31-ae7600d3540c/podcast.rss", filter: false },
];

// 2. Pages without a working feed, read as HTML. Sport5 dropped its RSS feed. (ONE's home page is now
// built in the browser, so ONE is read from its new feed, www.one.co.il/rss, above.)
interface HtmlSource {
  name: string;
  url: string;
  // The link of each headline
  linkSelector: string;
  // Where the headline text sits inside the link (comma-separated); without it, all the link's text is used
  titleSelector?: string;
  // true: keep only Hapoel Tel Aviv football headlines; false: the page is already Hapoel-only
  filter: boolean;
  // Set when a new page joins an existing name, so its current headlines are recorded, not posted
  primeKey?: string;
}

const HTML_SOURCES: HtmlSource[] = [
  {
    name: "Sport1",
    url: "https://sport1.maariv.co.il/soccer/teams/40677/",
    linkSelector: 'a[href*="/article/"]',
    titleSelector: "h3",
    filter: false,
  },
  // Sport5's Hapoel Tel Aviv team page: football headlines about the club only
  {
    name: "Sport5",
    url: "https://www.sport5.co.il/team.aspx?FolderID=164",
    linkSelector: 'h2 a[href*="articles.aspx"]',
    filter: false,
    primeKey: "Sport5:team164",
  },
];

// Hapoel Tel Aviv football, minus basketball news, for the general sports feeds
const INCLUDE_REGEX = /הפועל\s*(תל\s*אביב|ת["״']א)/;
const EXCLUDE_REGEX = /(יורוליג|ליגת\s*העל\s*בסל|איטודיס|כדורסל|יד\s*אליהו|היכל\s*שלמה)/;
// Headlines often skip the club's name and use the nickname or a key person instead
// (coach Elinav Barda, CEO Guy Primor, owner Moise Safra)
const KEY_NAMES_REGEX = /(האדומים|ברדה|פרימור|ספרא)/;
// Other Hapoel clubs are "האדומים" too: a nickname-only match is dropped when the story names one of them
const OTHER_HAPOEL_REGEX = /הפועל\s*(באר\s*שבע|ב["״']ש|ירושלים|י-ם|חיפה|פתח\s*תקו?וה|פ["״']ת|כפר\s*סבא|כ["״']ס|רעננה|חדרה|עכו|קריית\s*שמונה|ק["״']ש|רמת\s*גן|ר["״']ג|אום\s*אל[-\s]*פחם|נוף\s*הגליל|טבריה|אילת|גליל\s*עליון|חולון|ראשון)/;

// Another club named in a headline
const OTHER_CLUB_REGEX = new RegExp(
  `(מכבי|בית["״']ר|בני\\s*(סכנין|יהודה|ריינה)|עירוני|מ\\.ס\\.\\s*אשדוד|${OTHER_HAPOEL_REGEX.source})`,
);

// title: the headline. summary: the feed's short description of the story, if any
function isRelevantFootballArticle(title: string, summary = ""): boolean {
  const text = `${title} ${summary}`;
  if (EXCLUDE_REGEX.test(text)) return false;
  // The club named in the headline
  if (INCLUDE_REGEX.test(title)) return true;
  // The club named only in the summary: kept unless the headline is about another club
  // (an odds piece on Maccabi Tel Aviv that lists Hapoel's game too)
  if (INCLUDE_REGEX.test(summary)) return !OTHER_CLUB_REGEX.test(title);
  // The nickname or a key person in the headline, and no other Hapoel club in the story
  return KEY_NAMES_REGEX.test(title) && !OTHER_HAPOEL_REGEX.test(text);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/<[^>]+>/g, "")
    .trim();
}

// RSS: <pubDate> (or <dc:date>). Atom: <published>, else <updated>. Returns null if none parses.
function parseItemDate(item: string): number | null {
  for (const tag of ["pubDate", "published", "dc:date", "updated"]) {
    const raw = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"))?.[1];
    if (!raw) continue;
    const t = Date.parse(decodeHtmlEntities(raw));
    if (!Number.isNaN(t)) return t;
  }
  return null;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function fetchFeedSource(source: FeedSource): Promise<Article[]> {
  const res = await fetch(source.url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; HTAFC-News-Bot/1.0)" },
  });
  if (!res.ok) return [];

  const xml = await res.text();
  // RSS uses <item>, Atom uses <entry>
  const items = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];
  const matches: Article[] = [];

  for (const item of items) {
    // Numeric entities decoded, tags and attributes kept, so a forum name in <category label="..."> matches too
    const lowPriority =
      source.lowPriority?.test(
        item
          .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
          .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))),
      ) ?? false;
    const rawTitle = item.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    // RSS: <link>url</link>; Atom: <link href="url" .../>
    const rawLink =
      item.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ??
      item.match(/<link[^>]*href="([^"]+)"/i)?.[1] ??
      "";
    // Forum replies are titled "Forum • Re: Topic"; show and dedupe them as the thread itself
    const title = decodeHtmlEntities(rawTitle).replace(/(^|•\s*)Re:\s*/i, "$1");
    const url = decodeHtmlEntities(rawLink);
    const published = parseItemDate(item);
    // RSS: <description>; Atom: <summary>. Decoded twice: feeds often put escaped HTML inside it
    const rawSummary = item.match(/<(description|summary)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? "";
    const summary = decodeHtmlEntities(decodeHtmlEntities(rawSummary)).replace(/\s+/g, " ").slice(0, 600);

    if (title && url && (!source.filter || isRelevantFootballArticle(title, summary))) {
      const article: Article = { source: source.name, title, url, published, lowPriority };
      if (source.perThreadDaily) {
        const day = new Date(published ?? Date.now()).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
        article.key = `seen:thread:${source.name}:${title.slice(0, 150)}:${day}`;
      }
      matches.push(article);
    }
  }
  return matches;
}

async function fetchHtmlSource(source: HtmlSource): Promise<Article[]> {
  const res = await fetch(source.url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; HTAFC-News-Bot/1.0)" },
  });
  if (!res.ok) return [];

  const articles: Article[] = [];
  const seenUrls = new Set<string>();
  let currentHref = "";
  let currentText = "";

  // Called when a headline link closes: by then all of its text has arrived
  const flush = () => {
    const href = currentHref;
    const title = decodeHtmlEntities(currentText.replace(/\s+/g, " "));
    currentHref = "";
    currentText = "";
    if (!href || seenUrls.has(href)) return;
    if (title.length <= 15 || EXCLUDE_REGEX.test(title)) return;
    if (source.filter && !isRelevantFootballArticle(title)) return;
    seenUrls.add(href);
    articles.push({ source: source.name, title, url: href, published: null, primeKey: source.primeKey });
  };

  const collect = {
    text(chunk: Text) {
      if (currentHref) currentText += chunk.text;
    },
  };

  let rewriter = new HTMLRewriter().on(source.linkSelector, {
    element(el) {
      // HTMLRewriter gives the raw attribute, so &amp; in a query string is still encoded
      const href = el.getAttribute("href")?.replace(/&amp;/g, "&");
      if (!href) return;
      try {
        currentHref = new URL(href, source.url).toString();
      } catch {
        return;
      }
      currentText = "";
      el.onEndTag(() => flush());
    },
    // Without a title selector, the whole link text is the headline
    ...(source.titleSelector ? {} : collect),
  });
  if (source.titleSelector) {
    for (const part of source.titleSelector.split(",")) {
      rewriter = rewriter.on(`${source.linkSelector} ${part.trim()}`, collect);
    }
  }

  await rewriter.transform(res).text();
  return articles;
}

async function sendTelegramMessage(env: Env, article: Article): Promise<boolean> {
  const text = `🔴⚪ <b>${escapeHtml(article.source)}</b>\n${escapeHtml(article.title)}\n\n${article.url}`;
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: false,
    }),
  });
  return res.ok;
}

// Forum links carry #p123 anchors; news links carry tracking queries. Keep the part that identifies the page.
function dedupeKey(url: string): string {
  const u = new URL(url);
  if (u.hostname.endsWith("shedim.org")) {
    return `seen:shedim:${u.searchParams.get("t") ?? u.searchParams.get("p") ?? url}`;
  }
  // Sport5 serves every article from /articles.aspx and tells them apart by docID
  const docId = u.searchParams.get("docID");
  if (docId) return `seen:${u.origin}${u.pathname}?docID=${docId}`;
  return `seen:${u.origin}${u.pathname}`;
}

// Free-plan Workers allow ~50 outgoing requests per run, and Telegram allows ~20 messages a minute
// in a channel. Send at most this many per run; the rest go out on the next cron runs.
const MAX_SENDS_PER_RUN = 15;

// No source (the whole fans forum counts as one) posts more than this many times in a row in the
// channel. Its next item waits, unmarked, until another source posts, so the channel stays varied.
const MAX_SAME_SOURCE_IN_A_ROW = 2;
const LAST_SOURCE_KEY = "state:last-source";
// ...unless the channel has been quiet this long: then the count starts again, so a single busy
// source (the forum overnight) does not leave the channel silent for hours
const SAME_SOURCE_RESET_MS = 2 * 60 * 60 * 1000;

// Only items published in the last 24 hours are posted. Older dated items are skipped.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

const SEEN_TTL_DATED = 2592000; // 30 days: well past the 24-hour window, so a dated item cannot come back
const SEEN_TTL_UNDATED = 31536000; // 365 days: undated items have no age check to fall back on

// Undated items (the HTML pages, or a feed item with no parsable date) cannot be aged.
// The first time a source returns items, its undated ones are recorded as seen without posting;
// after that, an undated item that was not there before is treated as new.
function primedKey(source: string): string {
  return `primed:${source}`;
}

async function checkAllFeeds(env: Env): Promise<number> {
  const results = await Promise.allSettled([
    ...FEED_SOURCES.map(fetchFeedSource),
    ...HTML_SOURCES.map(fetchHtmlSource),
  ]);

  const now = Date.now();
  const candidates: Article[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") candidates.push(...r.value);
  }

  // Which sources have already had their undated items recorded
  const sourcesWithUndated = [
    ...new Set(candidates.filter((a) => a.published === null).map((a) => a.primeKey ?? a.source)),
  ];
  const primed = new Map<string, boolean>();
  for (const source of sourcesWithUndated) {
    primed.set(source, (await env.SEEN_ARTICLES.get(primedKey(source))) !== null);
  }

  // Collect new items per source; drop old ones before touching KV
  type Pick = { article: Article; kvKey: string; sortTime: number };
  const bySource = new Map<string, Pick[]>();
  const lowPriorityItems: Pick[] = [];
  const seenThisRun = new Set<string>();
  for (const article of candidates) {
    if (article.published !== null && now - article.published > MAX_AGE_MS) continue;

    let kvKey: string;
    try {
      kvKey = article.key ?? dedupeKey(article.url);
    } catch {
      continue;
    }
    if (seenThisRun.has(kvKey)) continue;
    seenThisRun.add(kvKey);

    if (await env.SEEN_ARTICLES.get(kvKey)) continue;

    if (article.published === null && !primed.get(article.primeKey ?? article.source)) {
      await env.SEEN_ARTICLES.put(kvKey, "1", { expirationTtl: SEEN_TTL_UNDATED });
      continue;
    }

    // A new undated item was first seen now, so it sorts as now
    const pick = { article, kvKey, sortTime: article.published ?? now };
    if (article.lowPriority) {
      lowPriorityItems.push(pick);
      continue;
    }
    const list = bySource.get(article.source) ?? [];
    list.push(pick);
    bySource.set(article.source, list);
  }

  for (const source of sourcesWithUndated) {
    if (!primed.get(source)) await env.SEEN_ARTICLES.put(primedKey(source), "1");
  }

  // Round-robin across sources, newest first within each source, starting with the source
  // whose newest item is most recent
  const queues = [...bySource.values()]
    .map((list) => list.sort((a, b) => b.sortTime - a.sortTime))
    .sort((a, b) => b[0].sortTime - a[0].sortTime);

  // Pick up to MAX_SENDS_PER_RUN items, one per source in turn
  const batch: Pick[] = [];
  while (batch.length < MAX_SENDS_PER_RUN && queues.some((q) => q.length > 0)) {
    for (const queue of queues) {
      if (batch.length >= MAX_SENDS_PER_RUN) break;
      const next = queue.shift();
      if (next) batch.push(next);
    }
  }

  // Low-priority items only fill the slots the other sources left, newest first
  lowPriorityItems.sort((a, b) => b.sortTime - a.sortTime);
  batch.push(...lowPriorityItems.slice(0, MAX_SENDS_PER_RUN - batch.length));

  // Send in time order, oldest first, so the newest item ends up at the bottom of the channel
  batch.sort((a, b) => a.sortTime - b.sortTime);

  // Which source is at the bottom of the channel right now, and how many posts in a row it has
  // there (carried across runs)
  type LastSource = { source: string; count: number; at?: number };
  const start = (await env.SEEN_ARTICLES.get<LastSource>(LAST_SOURCE_KEY, "json")) ?? { source: "", count: 0 };
  let last: LastSource = now - (start.at ?? 0) > SAME_SOURCE_RESET_MS ? { ...start, count: 0 } : { ...start };

  let sentCount = 0;
  for (const next of batch) {
    // A third post in a row from the same source waits (not marked seen) until another source posts
    if (next.article.source === last.source && last.count >= MAX_SAME_SOURCE_IN_A_ROW) continue;
    // Send first; record only if Telegram accepted it, so failures retry next run
    if (await sendTelegramMessage(env, next.article)) {
      const ttl = next.article.published === null ? SEEN_TTL_UNDATED : SEEN_TTL_DATED;
      await env.SEEN_ARTICLES.put(next.kvKey, "1", { expirationTtl: ttl });
      last =
        next.article.source === last.source
          ? { source: last.source, count: last.count + 1, at: Date.now() }
          : { source: next.article.source, count: 1, at: Date.now() };
      sentCount++;
    }
  }
  if (last.source !== start.source || last.count !== start.count || last.at !== start.at) {
    await env.SEEN_ARTICLES.put(LAST_SOURCE_KEY, JSON.stringify(last));
  }
  return sentCount;
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(checkAllFeeds(env));
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/run-now") {
      if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
        return new Response("Missing secret: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set.", { status: 500 });
      }
      try {
        const sent = await checkAllFeeds(env);
        return new Response(`Checked feeds. Sent ${sent} new articles (at most ${MAX_SENDS_PER_RUN} per run).`);
      } catch (err) {
        return new Response(`Run failed: ${err instanceof Error ? err.message : String(err)}`, { status: 500 });
      }
    }
    return new Response("HTAFC News Bot is running.");
  },
};
