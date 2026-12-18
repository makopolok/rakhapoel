import { SONGS, type Song } from "./songs";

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
  // How to find a picture for the post: "page" reads the story's own main photo (og:image) and falls
  // back to the feed's picture; "feed" uses only the feed's picture; unset posts text only
  photo?: "page" | "feed";
  // The picture the feed itself gives for this item, if any
  image?: string;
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
  // See Article.photo. News: "page"; podcasts: "feed" (episode art); forum: none (text only)
  photo?: "page" | "feed";
}

// 1. Feeds (RSS or Atom)
const FEED_SOURCES: FeedSource[] = [
  // Walla Sport, Israeli football section (feed 3 was Walla's general news feed)
  { name: "ONE", url: "https://www.one.co.il/rss", filter: true, photo: "page" },
  { name: "Walla! Sport", url: "https://rss.walla.co.il/feed/156", filter: true, photo: "page" },
  { name: "Ynet Sport", url: "https://www.ynet.co.il/Integration/StoryRss3.xml", filter: true, photo: "page" },
  // Fans forum: new topics only, football and basketball sections
  // New topics, and new replies (each active thread at most once a day). Topics from the
  // "משמרות המהפכה של אוסישקין" board are low priority: they only fill leftover slots.
  { name: "השדים האדומים", url: "https://www.shedim.org/app.php/feed/topics", filter: false, lowPriority: /משמרות\s*המהפכה/, perThreadDaily: true },
  { name: "השדים האדומים", url: "https://www.shedim.org/app.php/feed", filter: false, lowPriority: /משמרות\s*המהפכה/, perThreadDaily: true },
  // Fan podcasts: every new episode
  { name: "🎙 לא מציאה", url: "https://anchor.fm/s/f5edc8f8/podcast/rss", filter: false, photo: "feed" },
  { name: "🎙 צבע אדום", url: "https://rss.castbox.fm/everest/174e9e5db0274cc790be16a25d715c7c.xml", filter: false, photo: "feed" },
  { name: "🎙 קורבה פוד", url: "https://anchor.fm/s/108c95a00/podcast/rss", filter: false, photo: "feed" },
  { name: "🎙 הפוֹדל", url: "https://anchor.fm/s/108756314/podcast/rss", filter: false, photo: "feed" },
  { name: "🎙 ONE הפועל תל אביב", url: "https://www.omnycontent.com/d/playlist/ae6ed7c5-9419-4a64-8b67-ae6e00cf868a/3616e511-acde-44a4-b246-ae7600d2f756/7602ca6b-0bdc-41ec-af31-ae7600d3540c/podcast.rss", filter: false, photo: "feed" },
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
// The HTML pages are all news sites: their posts carry the story's main photo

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

// Hapoel Tel Aviv, football and basketball, for the general sports feeds
const INCLUDE_REGEX = /הפועל\s*(תל\s*אביב|ת["״']א)/;
// Headlines often skip the club's name and use the nickname or a key person instead
// (football coach Elinav Barda, CEO Guy Primor, owner Moise Safra, basketball coach Dimitris Itoudis)
const KEY_NAMES_REGEX = /(האדומים|ברדה|פרימור|ספרא|איטודיס)/;
// Other Hapoel clubs are "האדומים" too: a nickname-only match is dropped when the story names one of them
const OTHER_HAPOEL_REGEX = /הפועל\s*(באר\s*שבע|ב["״']ש|ירושלים|י-ם|חיפה|פתח\s*תקו?וה|פ["״']ת|כפר\s*סבא|כ["״']ס|רעננה|חדרה|עכו|קריית\s*שמונה|ק["״']ש|רמת\s*גן|ר["״']ג|אום\s*אל[-\s]*פחם|נוף\s*הגליל|טבריה|אילת|גליל\s*עליון|חולון|ראשון)/;

// title: the headline. summary: the feed's short description of the story, if any.
// The user wants as much Hapoel content as possible: stories about the next opponent, odds pieces
// and basketball all count, so any story that names the club in its headline or summary is kept.
function isRelevantFootballArticle(title: string, summary = ""): boolean {
  const text = `${title} ${summary}`;
  if (INCLUDE_REGEX.test(text)) return true;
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

// Only plain web addresses are passed to Telegram as a picture
function cleanImageUrl(raw: string | undefined, base: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(decodeHtmlEntities(raw).trim(), base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

// The item's own picture: <media:content>/<media:thumbnail>, an image <enclosure>, an episode's
// <itunes:image>, or else the first <img> inside the description
function feedItemImage(item: string, base: string): string | undefined {
  const attr = (tag: string, name: string) =>
    item.match(new RegExp(`<${tag}\\b[^>]*\\b${name}=["']([^"']+)["']`, "i"))?.[1];
  const media = item.match(/<media:content\b[^>]*>/i)?.[0];
  if (media && !/medium=["'](video|audio)["']|type=["'](video|audio)/i.test(media)) {
    const url = media.match(/\burl=["']([^"']+)["']/i)?.[1];
    if (url) return cleanImageUrl(url, base);
  }
  const enclosure = item.match(/<enclosure\b[^>]*type=["']image\/[^>]*>/i)?.[0];
  const fromEnclosure = enclosure?.match(/\burl=["']([^"']+)["']/i)?.[1];
  const direct = attr("media:thumbnail", "url") ?? fromEnclosure ?? attr("itunes:image", "href");
  if (direct) return cleanImageUrl(direct, base);
  // Descriptions often hold escaped HTML: decode the entities, keep the tags
  const desc = (item.match(/<(description|summary|content:encoded)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
  return cleanImageUrl(desc.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1], base);
}

// The story page's main photo, from its <head> (og:image, else twitter:image). Reads at most the
// first 300 KB and stops at </head>, so a large page costs little.
async function pageMainImage(url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; HTAFC-News-Bot/1.0)" } });
    if (!res.ok || !res.body) return undefined;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let head = "";
    while (head.length < 300_000) {
      const { done, value } = await reader.read();
      if (done) break;
      head += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(head)) break;
    }
    reader.cancel().catch(() => {});
    for (const name of ["og:image", "og:image:url", "og:image:secure_url", "twitter:image"]) {
      const tag = head.match(new RegExp(`<meta\\b[^>]*(?:property|name)=["']${name}["'][^>]*>`, "i"))?.[0];
      const content = tag?.match(/\bcontent=["']([^"']+)["']/i)?.[1];
      const clean = cleanImageUrl(content, url);
      if (clean) return clean;
    }
  } catch {
    // No picture: the post goes out as text
  }
  return undefined;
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
  // The feed's own page (RSS channel <link>), used for items that carry no link of their own,
  // as some podcast hosts (Castbox) publish episodes with only a guid and an audio file
  const channelLink = decodeHtmlEntities(
    xml.replace(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi, "").match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "",
  );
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
    const guid = decodeHtmlEntities(item.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i)?.[1] ?? "");
    // No link of its own: point to the feed's page and tell episodes apart by their guid
    const linkless = !rawLink && !!channelLink && !!guid;
    const url = linkless ? channelLink : decodeHtmlEntities(rawLink);
    const published = parseItemDate(item);
    // RSS: <description>; Atom: <summary>. Decoded twice: feeds often put escaped HTML inside it
    const rawSummary = item.match(/<(description|summary)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? "";
    const summary = decodeHtmlEntities(decodeHtmlEntities(rawSummary)).replace(/\s+/g, " ").slice(0, 600);

    if (title && url && (!source.filter || isRelevantFootballArticle(title, summary))) {
      const article: Article = { source: source.name, title, url, published, lowPriority, photo: source.photo };
      if (source.photo) article.image = feedItemImage(item, url);
      if (linkless) article.key = `seen:guid:${source.name}:${guid.slice(0, 200)}`;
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
    if (title.length <= 15) return;
    if (source.filter && !isRelevantFootballArticle(title)) return;
    seenUrls.add(href);
    articles.push({ source: source.name, title, url: href, published: null, primeKey: source.primeKey, photo: "page" });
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

async function telegram(env: Env, method: string, body: Record<string, unknown>): Promise<boolean> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, parse_mode: "HTML", ...body }),
  });
  return res.ok;
}

// Headline and link only (no article text), the same words with or without a picture
function postText(article: Article): string {
  return `🔴⚪ <b>${escapeHtml(article.source)}</b>\n${escapeHtml(article.title)}\n\n${article.url}`;
}

// With a picture: one photo post, the headline and link as its caption. If Telegram can't use the
// picture (too big, blocked, not an image), the same post goes out as text, as before.
async function sendTelegramMessage(env: Env, article: Article, image?: string): Promise<boolean> {
  const text = postText(article);
  if (image && text.length <= 1024) {
    if (await telegram(env, "sendPhoto", { photo: image, caption: text })) return true;
  }
  return telegram(env, "sendMessage", { text, disable_web_page_preview: false });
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

  // Story pages read for photos this run. Each read is one more outgoing request, so the reads stop
  // well inside the free plan's ~50 per run (sources + sends + photo reads + a few fallbacks).
  let pageReadsLeft = Math.max(0, 45 - FEED_SOURCES.length - HTML_SOURCES.length - 2 * batch.length);

  let sentCount = 0;
  for (const next of batch) {
    // A third post in a row from the same source waits (not marked seen) until another source posts
    if (next.article.source === last.source && last.count >= MAX_SAME_SOURCE_IN_A_ROW) continue;
    let image: string | undefined;
    if (next.article.photo === "page" && pageReadsLeft > 0) {
      pageReadsLeft--;
      image = await pageMainImage(next.article.url);
    }
    image ??= next.article.image;
    // Send first; record only if Telegram accepted it, so failures retry next run
    if (await sendTelegramMessage(env, next.article, image)) {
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

// ---- Song of the day ----
// One song each morning. The cron runs every 15 minutes; the first run from 9:00 Israel time posts
// the day's song (summer or winter time alike). If no run gets through by noon, that day is skipped,
// so a deploy late in the day doesn't post a song at an odd hour.
const SONG_HOUR_FROM = 9;
const SONG_HOUR_UNTIL = 12;
const SONG_USED_KEY = "song:used"; // ids posted in the current round
const songDayKey = (day: string) => `song:day:${day}`;

function israelNow(): { day: string; hour: number } {
  const now = new Date();
  const day = now.toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const hour = Number(now.toLocaleString("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hour12: false }));
  return { day, hour };
}

// The post, as one or more messages (Telegram allows 4,096 characters per message, so a very long
// song continues in a second message, split between lines). The words are sent unchanged.
function songMessages(song: Song): string[] {
  const head = [`🎶 <b>שיר היום</b>`, `<b>${escapeHtml(song.title)}</b>`];
  if (song.melody) head.push(escapeHtml(song.melody));
  const tail = song.youtube ? `\n\n▶️ ${escapeHtml(song.youtube)}` : "";
  const lines = song.lyrics.replace(/^\n+|\s+$/g, "").split("\n").map(escapeHtml);

  const LIMIT = 4000;
  const messages: string[] = [];
  let current = head.join("\n") + "\n\n";
  for (const line of lines) {
    if (current.length + line.length + 1 > LIMIT) {
      messages.push(current.trimEnd());
      current = "";
    }
    current += line + "\n";
  }
  current = current.trimEnd() + tail;
  messages.push(current);
  return messages;
}

// The song list lives in the bot's private storage (KV key "songs:list", a JSON list of songs), so the
// words stay off the public GitHub repo. Without it, the list in src/songs.ts is used.
const SONGS_KV_KEY = "songs:list";
async function loadSongs(env: Env): Promise<Song[]> {
  try {
    const list = await env.SEEN_ARTICLES.get<Song[]>(SONGS_KV_KEY, "json");
    if (Array.isArray(list) && list.length > 0) {
      return list.filter((s) => s && typeof s.id === "string" && typeof s.title === "string" && typeof s.lyrics === "string");
    }
  } catch {
    // Unreadable list: fall back to the file
  }
  return SONGS;
}

// Picks a song not posted in this round, at random. When every song has had its day, a new round starts.
async function pickSong(env: Env): Promise<{ song: Song; used: string[] } | null> {
  const songs = await loadSongs(env);
  if (songs.length === 0) return null;
  let used = (await env.SEEN_ARTICLES.get<string[]>(SONG_USED_KEY, "json")) ?? [];
  let left = songs.filter((s) => !used.includes(s.id));
  if (left.length === 0) {
    used = [];
    left = songs;
  }
  return { song: left[Math.floor(Math.random() * left.length)], used };
}

async function maybeSendSongOfTheDay(env: Env): Promise<boolean> {
  const { day, hour } = israelNow();
  if (hour < SONG_HOUR_FROM || hour >= SONG_HOUR_UNTIL) return false;
  if (await env.SEEN_ARTICLES.get(songDayKey(day))) return false;
  const pick = await pickSong(env);
  if (!pick) return false;

  for (const text of songMessages(pick.song)) {
    // A failed send leaves the day open, so the next run tries again (until noon)
    if (!(await telegram(env, "sendMessage", { text, disable_web_page_preview: !pick.song.youtube }))) return false;
  }
  await env.SEEN_ARTICLES.put(songDayKey(day), pick.song.id, { expirationTtl: 3 * 86400 });
  await env.SEEN_ARTICLES.put(SONG_USED_KEY, JSON.stringify([...pick.used, pick.song.id]));
  return true;
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        await maybeSendSongOfTheDay(env).catch(() => false);
        await checkAllFeeds(env);
      })(),
    );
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
    // Shows the next song posts as they would look, without sending anything
    if (url.pathname === "/song-preview") {
      const songs = await loadSongs(env);
      if (songs.length === 0) return new Response("No songs yet.");
      const id = url.searchParams.get("id");
      const song = songs.find((s) => s.id === id) ?? songs[0];
      return new Response(songMessages(song).join("\n\n----- next message -----\n\n"), {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return new Response("HTAFC News Bot is running.");
  },
};
