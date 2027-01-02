import { put } from "@vercel/blob";
import { randomBytes } from "node:crypto";
import { db } from "./db";
import { visitorFolder } from "./design-visitors";
import { addFolderFile } from "./files";
import { PortalError } from "./http";

/**
 * "Create with AI" in the designer tool: two logo options per request, drawn
 * by OpenAI and saved for good in the visitor's folder (see design-visitors.ts).
 * A saved logo can also be changed ("add 2027"), which makes two new versions
 * and leaves the original as it was.
 */

const UPLOADED_BY = "AI logo";

const IMAGE_MODEL = "gpt-image-2.6-sunburst";
const QUALITY = process.env.AI_LOGO_QUALITY || "medium";
/** Writes the art descriptions the image model draws from. */
const BRIEF_MODEL = process.env.AI_BRIEF_MODEL || "gpt-5.4-mini";
/** Requests per rolling 24 hours -- each one is two paid images. Staff skip the first two. */
export const LIMIT_PER_BROWSER = 10;
const LIMIT_PER_IP = 20;
export const LIMIT_TOTAL = Number(process.env.AI_LOGO_DAILY_LIMIT) || 40;

/** Asked for plain logos, the model draws flat clip art, so the two are kept far apart: one rich, one simple. */
const STYLES = [
  "Style: a richly detailed full-color illustration with depth: soft shading, lifelike texture (fur, knit, fabric, " +
    "glass and the like) and fine linework. Choose the composition, pose, props and small details that best tell the " +
    "story, finished to a premium standard.",
  "Style: a clean, simple version with bold shapes and a few solid colors, suited to embroidery.",
];

/** Without these the image model letters the whole request, color names and typos included. */
const WORD_RULES =
  "The customer's request is a quickly typed description of the design they want. It is not a caption, so do not " +
  "copy it onto the artwork. Words naming colors, styles, moods or things to draw say how it should look: follow " +
  "them and never write them as lettering. For example, \"pink\" means make the design pink, not write PINK. " +
  "Letter only what a person would actually print on the shirt: names of people, families, teams or businesses, " +
  "places, events, years and slogans. Text inside quotation marks is lettered exactly as typed and replaces that " +
  "choice. Correct obvious typos in ordinary words and place names (Bahmas means Bahamas), but keep people's and " +
  "business names exactly as typed. If the request calls for no words, use none. Colors the customer names are " +
  "the main colors of the design, whatever the style.";

const ART_RULES =
  "Work like a talented illustrator, not a literal one: the request is a starting point, so bring it to life with " +
  "thoughtful details and personality while keeping everything the customer asked for. The result will be printed " +
  "on merchandise: one centered piece of art on a fully transparent background with a clean outer edge, not shown " +
  "on a shirt, hat or other product. Make it original: never reproduce an existing brand's logo or a copyrighted " +
  "character.";

const EDIT_VERSIONS = 2;

/**
 * The image model redraws the whole picture to make a change, and left to itself it will
 * rename things on the way (a family name came back as "Commission"), so the wording is pinned.
 */
const editBrief = (change: string, origin: string) =>
  [
    "Edit the attached logo. Do exactly the one change the customer asks for and nothing else: this is the same " +
      "logo afterwards, not a new design. Keep the layout, illustration, shapes and lettering style as they are.",
    "The wording already on the logo is final. Reproduce every word and name letter for letter as it appears in " +
      "the attached image. Never replace, translate, autocorrect or invent a word, name or place, even one that " +
      "looks unusual, because family and business names often do.",
    origin && `For checking the spelling of names only, the logo was first requested as: "${origin}". Add nothing from this.`,
    `The customer's change: "${change}"`,
    "That is an instruction, not a caption. Letter new words only if it asks for them (\"add 2027\" adds just 2027). " +
      "Asking for more or different colors means recoloring parts of the existing design. A comparison to another " +
      "place or design is about the look only and never changes the wording.",
    "Keep the same level of detail, shading and texture, on a fully transparent background with a clean outer " +
      "edge, not shown on any product. Never add an existing brand's logo or a copyrighted character.",
  ]
    .filter(Boolean)
    .join("\n");

export interface LogoOption {
  id: number;
  url: string;
  name: string;
}
export interface LogoSet {
  id: number;
  prompt: string;
  options: LogoOption[];
}

/** Claims a slot against the daily limits before anything is spent; the lock keeps parallel requests from slipping past. */
async function reserve(visitorId: string, ip: string, prompt: string, staff: boolean, origin = ""): Promise<number> {
  const sql = await db();
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('ai_logo_requests'))`;
    const [n] = await tx`
      select
        count(*) filter (where status <> 'failed')::int as total,
        count(*) filter (where status <> 'failed' and visitor_id = ${visitorId})::int as browser,
        count(*) filter (where status <> 'failed' and ip = ${ip})::int as address,
        count(*) filter (where ip = ${ip})::int as attempts
      from ai_logo_requests where created_at > now() - interval '24 hours'`;
    if (!staff && (n.browser >= LIMIT_PER_BROWSER || n.address >= LIMIT_PER_IP || n.attempts >= LIMIT_PER_IP * 2)) {
      throw new PortalError("You've used today's AI ideas. Come back tomorrow, or upload your own artwork.", 429);
    }
    if (n.total >= LIMIT_TOTAL) {
      throw new PortalError("Our AI designer is at today's limit. Try again tomorrow, or upload your own artwork.", 429);
    }
    const [row] = await tx`
      insert into ai_logo_requests (visitor_id, ip, prompt, origin) values (${visitorId}, ${ip}, ${prompt}, ${origin}) returning id`;
    return Number(row.id);
  });
}

/**
 * The image model draws what it is told and little more, so a text model plays art director first,
 * turning a short request into a full description of each design, as ChatGPT does.
 */
const directorBrief = (idea: string) =>
  [
    "You are the art director for a custom merchandise shop. A customer typed this request for artwork:",
    `"${idea}"`,
    `Write ${STYLES.length} briefs for an image generator, one for each of these directions:`,
    ...STYLES.map((style, i) => `${i + 1}. ${style}`),
    "Each brief is 80 to 160 words of concrete description: the subject, its pose and expression, clothing and props, " +
      "the setting or framing shapes, the composition, the color palette, linework, shading and texture, and any lettering " +
      "with its style. Invent tasteful details the customer would enjoy, and keep everything they asked for. If they name " +
      "a brand, team, artist or character as inspiration, describe the general look in your own words and design " +
      "something original without that name, its logo or its character.",
    "In each brief, state the exact words to letter in quotation marks, or say there is no lettering.",
    WORD_RULES,
    'Reply with JSON only: {"briefs": ["...", "..."]}',
  ].join("\n");

async function directBriefs(idea: string): Promise<string[] | null> {
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: BRIEF_MODEL,
        messages: [{ role: "user", content: directorBrief(idea) }],
        response_format: { type: "json_object" },
      }),
      // The customer is waiting; past this the fixed styles are good enough.
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`OpenAI ${response.status}: ${(await response.text()).slice(0, 300)}`);
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const { briefs } = JSON.parse(data.choices?.[0]?.message?.content ?? "") as { briefs?: unknown };
    if (!Array.isArray(briefs) || briefs.length < STYLES.length || !briefs.every((b) => typeof b === "string" && b.trim())) {
      throw new Error("The briefs came back in an unexpected shape.");
    }
    console.log("[ai-logos] briefs written");
    return (briefs as string[]).slice(0, STYLES.length).map((b) => b.slice(0, 2000));
  } catch (error) {
    console.error("[ai-logos] brief writing failed", error);
    return null;
  }
}

/** One brief per option for the same idea: the art director's, or the fixed styles if that can't be had. */
async function writeBriefs(idea: string): Promise<string[]> {
  const written = await directBriefs(idea);
  return STYLES.map((style, i) =>
    [
      `Create artwork for custom merchandise from this customer request: "${idea}"`,
      written ? written[i] : style,
      ART_RULES,
      WORD_RULES,
    ].join("\n"),
  );
}

/** Draws from the prompt alone, or, given `source`, changes that picture as the prompt says. */
async function drawImage(prompt: string, signal: AbortSignal, source?: Buffer): Promise<Buffer> {
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  const settings = {
    model: IMAGE_MODEL,
    prompt,
    n: 1,
    size: "2048x2048",
    quality: QUALITY,
    background: "transparent",
    output_format: "png",
  };
  let body: string | FormData = JSON.stringify(settings);
  if (source) {
    body = new FormData();
    for (const [key, value] of Object.entries(settings)) body.append(key, String(value));
    body.append("image[]", new Blob([new Uint8Array(source)], { type: "image/png" }), "logo.png");
  }
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${base}/images/${source ? "edits" : "generations"}`, {
      method: "POST",
      // For a picture upload, fetch writes the content type itself.
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, ...(source ? {} : { "Content-Type": "application/json" }) },
      body,
      signal,
    });
    if (response.ok) {
      const data = (await response.json()) as { data?: { b64_json?: string }[] };
      const image = data.data?.[0]?.b64_json;
      if (!image) throw new Error("OpenAI returned no image.");
      return Buffer.from(image, "base64");
    }
    const { error } = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    const code = error?.code ?? "";
    if (code === "moderation_blocked" || code === "content_policy_violation") {
      throw new PortalError("That description can't be used. Try describing your logo a different way.");
    }
    // Short-term rate limits and server hiccups clear up on their own; a spent budget doesn't.
    const temporary = response.status >= 500 || (response.status === 429 && !/quota|spend|billing/.test(code));
    if (!temporary || attempt >= 2) {
      throw new Error(`OpenAI ${response.status} ${code}: ${error?.message ?? ""}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 15_000 * (attempt + 1)));
  }
}

export async function createLogos(input: {
  visitorId: string;
  ip: string;
  prompt: string;
  /** Set for a signed-in portal user. */
  email: string;
  staff: boolean;
  /** The id of one of this visitor's logos, when `prompt` is a change to make to it. */
  editId?: number;
}): Promise<LogoSet> {
  if (!process.env.OPENAI_API_KEY) throw new PortalError("AI logos aren't available right now.", 503);
  const sql = await db();
  // Found before anything is counted or spent; people can only change logos they made.
  let sourceUrl = "";
  let origin = "";
  if (input.editId) {
    const [file] = await sql`
      select f.url, r.prompt, r.origin from folder_files f
      join ai_logo_requests r on r.visitor_id = ${input.visitorId} and r.status = 'done' and r.file_ids @> ${sql.json([input.editId])}
      where f.id = ${input.editId} limit 1`;
    if (!file) throw new PortalError("We couldn't find that logo. Pick another one.", 404);
    sourceUrl = String(file.url);
    // A change to a change still points back to the first request.
    const asked = String(file.prompt);
    origin = String(file.origin) || (asked.startsWith("Edit: ") ? "" : asked);
  }
  const prompt = input.editId ? `Edit: ${input.prompt}` : input.prompt;
  const requestId = await reserve(input.visitorId, input.ip, prompt, input.staff, origin);
  try {
    const signal = AbortSignal.timeout(270_000);
    let source: Buffer | undefined;
    if (sourceUrl) {
      const response = await fetch(sourceUrl, { signal });
      if (!response.ok) throw new Error(`Couldn't read the logo to change (${response.status}).`);
      source = Buffer.from(await response.arrayBuffer());
    }
    const briefs = source ? Array<string>(EDIT_VERSIONS).fill(editBrief(input.prompt, origin)) : await writeBriefs(input.prompt);
    const results = await Promise.allSettled(briefs.map((brief) => drawImage(brief, signal, source)));
    const images = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const failure = results.find((r) => r.status === "rejected");
    if (failure) console.error("[ai-logos] an option failed", failure.reason);
    if (!images.length) throw failure?.reason;

    const folderId = await visitorFolder(input.visitorId, input.email, UPLOADED_BY);

    const label = input.prompt.replace(/[^a-zA-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
    const options: LogoOption[] = [];
    for (const [i, image] of images.entries()) {
      const name = `AI ${requestId}-${i + 1} ${label}.png`;
      const blob = await put(`folder-files/${folderId}/ai-${requestId}-${i + 1}-${randomBytes(6).toString("hex")}.png`, image, {
        access: "public",
        contentType: "image/png",
      });
      const file = await addFolderFile(folderId, { fileName: name, url: blob.url, contentType: "image/png", size: image.length }, UPLOADED_BY);
      options.push({ id: file.id, url: file.url, name });
    }
    await sql`
      update ai_logo_requests set status = 'done', file_ids = ${sql.json(options.map((o) => o.id))} where id = ${requestId}`;
    return { id: requestId, prompt, options };
  } catch (error) {
    await sql`update ai_logo_requests set status = 'failed' where id = ${requestId}`;
    throw error;
  }
}

/** Everything this browser has ever created, newest first. */
export async function listLogoSets(visitorId: string): Promise<LogoSet[]> {
  const sql = await db();
  const requests = await sql`
    select id, prompt, file_ids from ai_logo_requests
    where visitor_id = ${visitorId} and status = 'done' order by id desc limit 100`;
  const ids = requests.flatMap((r) => (r.file_ids as number[]) ?? []);
  if (!ids.length) return [];
  const files = await sql`select id, url, file_name from folder_files where id in ${sql(ids)}`;
  const byId = new Map(files.map((f) => [Number(f.id), { id: Number(f.id), url: String(f.url), name: String(f.file_name) }]));
  return requests.map((r) => ({
    id: Number(r.id),
    prompt: String(r.prompt),
    options: ((r.file_ids as number[]) ?? []).flatMap((id) => byId.get(id) ?? []),
  }));
}

/** Copies of any AI logos used in a design, so they can be filed with the job like uploaded art. */
export async function fetchLogoArt(urls: string[]): Promise<{ fileName: string; buffer: Buffer; contentType: string }[]> {
  if (!urls.length) return [];
  const sql = await db();
  // Only addresses we stored ourselves are ever fetched -- the design comes from the browser.
  const files = await sql`select distinct on (url) url, file_name from folder_files where url in ${sql(urls)} and uploaded_by = ${UPLOADED_BY}`;
  const art = [];
  for (const file of files) {
    const response = await fetch(String(file.url));
    if (!response.ok) continue;
    art.push({ fileName: String(file.file_name), buffer: Buffer.from(await response.arrayBuffer()), contentType: "image/png" });
  }
  return art;
}

export interface LogoUsage {
  visitorId: string;
  /** Their email once they've given one, otherwise the same "Guest ..." name as their folder. */
  name: string;
  folderId: number | null;
  requests: number;
  images: number;
  /** The most requests they made within any 24 hours. */
  busiest: number;
  lastUsed: Date;
}

/** What each visitor has made, most images first, for /portal/admin/ai-usage. */
export async function listLogoUsage(): Promise<LogoUsage[]> {
  const sql = await db();
  const rows = await sql`
    with made as (
      select visitor_id, created_at, jsonb_array_length(file_ids) as images,
        count(*) over (partition by visitor_id order by created_at range between interval '24 hours' preceding and current row) as in_day
      from ai_logo_requests where status = 'done'
    ), guests as (
      select m.visitor_id, coalesce(nullif(v.email, ''), 'Guest ' || left(m.visitor_id, 8)) as name,
        count(*)::int as requests, sum(m.images)::int as images, max(m.in_day)::int as busiest, max(m.created_at) as last_used
      from made m left join design_visitors v on v.visitor_id = m.visitor_id
      group by m.visitor_id, v.email
    )
    select g.*, (
      select f.id from file_folders f join file_folders p on p.id = f.parent_folder_id
      where p.name = 'Customer Designs' and f.name = g.name order by f.id limit 1
    ) as folder_id
    from guests g order by g.images desc, g.last_used desc limit 500`;
  return rows.map((r) => ({
    visitorId: String(r.visitor_id),
    name: String(r.name),
    folderId: r.folder_id ? Number(r.folder_id) : null,
    requests: Number(r.requests),
    images: Number(r.images),
    busiest: Number(r.busiest),
    lastUsed: new Date(r.last_used as string),
  }));
}
