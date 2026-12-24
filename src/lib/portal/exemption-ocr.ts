import Anthropic from "@anthropic-ai/sdk";

/**
 * Reads an uploaded sales tax exemption certificate (image or PDF) and pulls out the fields
 * staff would otherwise type in by hand. This never decides anything on its own -- the result
 * only pre-fills an unverified customer_tax_exemptions row; a human still has to check it
 * against the actual file before it counts (same rule as a staff-entered certificate).
 */
export type ExtractedCertificateFields = {
  detectedState: string | null;
  certificateType: string;
  certificateNumber: string;
  validFrom: string | null;
  validTo: string | null;
  confidence: "high" | "medium" | "low";
  notes: string;
};

const MODEL = process.env.EXEMPTION_OCR_MODEL || "claude-sonnet-5-6";

const TOOL_NAME = "record_certificate_fields";

function dateOrNull(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/** Returns null (not a thrown error) whenever extraction can't run or doesn't come back usable -- the upload still has to succeed either way, just unfilled for staff to complete by hand. */
export async function extractExemptionCertificate(
  fileBuffer: Buffer,
  contentType: string,
): Promise<ExtractedCertificateFields | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  const base64 = fileBuffer.toString("base64");
  const source =
    contentType === "application/pdf"
      ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: base64 } }
      : {
          type: "image" as const,
          source: { type: "base64" as const, media_type: contentType as "image/jpeg" | "image/png" | "image/webp", data: base64 },
        };

  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: [
            source,
            {
              type: "text",
              text:
                "This is a US state sales tax exemption certificate (e.g. a resale certificate, " +
                "exempt organization letter, or government exemption form). Read it and record the " +
                "fields with the record_certificate_fields tool. Leave a field blank/null if it isn't " +
                "clearly printed on the certificate -- never guess.",
            },
          ],
        },
      ],
      tools: [
        {
          name: TOOL_NAME,
          description: "Records the fields read off a sales tax exemption certificate.",
          input_schema: {
            type: "object",
            properties: {
              detected_state: {
                type: ["string", "null"],
                description: "Two-letter US state code the certificate is issued for/by (e.g. FL, NY), or null if not clear.",
              },
              certificate_type: {
                type: "string",
                description: "What kind of certificate this is, e.g. Resale, Exempt Organization, Government, Agricultural. Blank if unclear.",
              },
              certificate_number: {
                type: "string",
                description: "The certificate, permit, or registration number printed on the form. Blank if none found.",
              },
              valid_from: { type: ["string", "null"], description: "Issue/start date as YYYY-MM-DD if printed, else null." },
              valid_to: { type: ["string", "null"], description: "Expiration date as YYYY-MM-DD if printed, else null." },
              confidence: { type: "string", enum: ["high", "medium", "low"] },
              notes: { type: "string", description: "Anything illegible, ambiguous, or unusual. Blank if nothing to flag." },
            },
            required: ["certificate_type", "certificate_number", "confidence", "notes"],
          },
        },
      ],
      tool_choice: { type: "tool", name: TOOL_NAME },
    });

    const toolUse = response.content.find((block) => block.type === "tool_use");
    if (!toolUse || toolUse.type !== "tool_use") return null;
    const input = toolUse.input as Record<string, unknown>;

    const confidence = input.confidence === "high" || input.confidence === "medium" || input.confidence === "low" ? input.confidence : "low";
    return {
      detectedState: typeof input.detected_state === "string" ? input.detected_state.toUpperCase().slice(0, 2) : null,
      certificateType: typeof input.certificate_type === "string" ? input.certificate_type.slice(0, 120) : "",
      certificateNumber: typeof input.certificate_number === "string" ? input.certificate_number.slice(0, 120) : "",
      validFrom: dateOrNull(input.valid_from),
      validTo: dateOrNull(input.valid_to),
      confidence,
      notes: typeof input.notes === "string" ? input.notes.slice(0, 500) : "",
    };
  } catch (error) {
    console.error("[exemption-ocr]", error);
    return null;
  }
}
