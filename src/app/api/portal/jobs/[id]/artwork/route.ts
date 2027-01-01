import { Zip, ZipPassThrough } from "fflate";
import { getUser } from "@/lib/portal/auth";
import { db } from "@/lib/portal/db";
import { int } from "@/lib/portal/http";
import { can } from "@/lib/portal/permissions";

type Params = { params: Promise<{ id: string }> };

const safeName = (name: string) => name.replace(/[^a-z0-9 ._()-]+/gi, "_").trim() || "artwork";

function attachment(body: BodyInit, fileName: string, type: string) {
  return new Response(body, {
    headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${safeName(fileName)}"` },
  });
}

/** A job's submitted artwork as a download: the file itself when there's one, a zip when there are several. Streamed, so print-size art isn't capped by the response size limit. */
export async function GET(_request: Request, { params }: Params) {
  const user = await getUser();
  if (!user) return new Response("Your session has ended. Sign in again.", { status: 401 });
  if (user.role !== "staff") return new Response("Your account can't download artwork.", { status: 403 });
  if (!(await can(user, "jobs"))) return new Response("Your role doesn't have access to this area.", { status: 403 });

  const id = int((await params).id);
  const sql = await db();
  const files = await sql<{ id: number; file_name: string; url: string; sales_order_number: string }[]>`
    select ff.id, ff.file_name, ff.url, j.sales_order_number
    from jobs j join folder_files ff on ff.folder_id = j.folder_id
    where j.id = ${id} order by ff.id`;
  if (!files.length) return new Response("This job has no artwork to download.", { status: 404 });

  if (files.length === 1) {
    const response = await fetch(files[0].url);
    if (!response.ok || !response.body) return new Response("The artwork couldn't be fetched. Try again.", { status: 502 });
    return attachment(response.body, files[0].file_name, "application/octet-stream");
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const zip = new Zip((error, chunk, final) => {
        if (error) return controller.error(error);
        controller.enqueue(chunk);
        if (final) controller.close();
      });
      try {
        const used = new Set<string>();
        for (const file of files) {
          const response = await fetch(file.url);
          // Fail the whole download rather than hand production a zip that's silently missing art.
          if (!response.ok) throw new Error(`Couldn't fetch artwork file ${file.id}`);
          let name = safeName(file.file_name);
          if (used.has(name.toLowerCase())) name = `${file.id}-${name}`;
          used.add(name.toLowerCase());
          // Stored, not compressed: artwork is almost always already-compressed images.
          const entry = new ZipPassThrough(name);
          zip.add(entry);
          entry.push(new Uint8Array(await response.arrayBuffer()), true);
        }
        zip.end();
      } catch (error) {
        console.error("[portal]", error);
        controller.error(error);
      }
    },
  });
  return attachment(stream, `${files[0].sales_order_number || `job-${id}`} artwork.zip`, "application/zip");
}
