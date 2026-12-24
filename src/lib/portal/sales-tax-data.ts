import { createHash } from "node:crypto";
import flRatesData from "./tax-data/fl_rates_2026_2027.json";
import rulesData from "./tax-data/fl_ny_rules.json";
import nyRatesData from "./tax-data/ny_rates.json";
import type { getSql } from "./db";

type Sql = ReturnType<typeof getSql>;

type FlRateRow = {
  county: string;
  calendar_year: string;
  effective_from: string;
  effective_to: string;
  state_rate_pct: string;
  county_surtax_pct: string;
  combined_rate_pct: string;
  surtax_item_cap_usd: string;
  surtax_source?: string;
  state_rate_source?: string;
};

type NyRateRow = {
  jurisdiction: string;
  kind?: string;
  reporting_code?: string;
  combined_rate_pct: string;
  in_mctd?: string;
  clothing_local_exemption?: string;
  clothing_rate_under_110_pct?: string;
  effective_from: string;
  effective_to?: string;
  rate_source?: string;
};

type RuleRow = {
  id: string;
  state: string;
  topic?: string;
  item?: string;
  taxability?: string;
  conditions?: string;
  source_url?: string;
  source_name?: string;
  effective_date?: string;
  status?: string;
  notes?: string;
};

function checksum(data: unknown): string {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

async function latestChecksum(sql: Sql, kind: string): Promise<string | null> {
  const [row] = await sql`
    select checksum from sales_tax_data_load where kind = ${kind} order by loaded_at desc limit 1`;
  return row ? String(row.checksum) : null;
}

async function recordLoad(sql: Sql, kind: string, version: string, sum: string, rowCount: number) {
  await sql`
    insert into sales_tax_data_load (kind, version, checksum, row_count) values (${kind}, ${version}, ${sum}, ${rowCount})`;
}

async function loadFlRates(sql: Sql) {
  const rows = flRatesData as FlRateRow[];
  const sum = checksum(rows);
  if ((await latestChecksum(sql, "fl_rates")) === sum) return;
  await sql.begin(async (tx) => {
    await tx`delete from sales_tax_fl_rates`;
    await tx`
      insert into sales_tax_fl_rates
        (county, calendar_year, effective_from, effective_to, state_rate_pct, county_surtax_pct, combined_rate_pct, surtax_item_cap_usd, source)
      ${tx(
        rows.map((r) => ({
          county: r.county,
          calendar_year: Number(r.calendar_year),
          effective_from: r.effective_from,
          effective_to: r.effective_to,
          state_rate_pct: r.state_rate_pct,
          county_surtax_pct: r.county_surtax_pct,
          combined_rate_pct: r.combined_rate_pct,
          surtax_item_cap_usd: r.surtax_item_cap_usd,
          source: r.surtax_source || r.state_rate_source || "",
        })),
        "county",
        "calendar_year",
        "effective_from",
        "effective_to",
        "state_rate_pct",
        "county_surtax_pct",
        "combined_rate_pct",
        "surtax_item_cap_usd",
        "source",
      )}`;
    await recordLoad(tx, "fl_rates", "2026-2027", sum, rows.length);
  });
}

async function loadNyRates(sql: Sql) {
  const rows = nyRatesData as NyRateRow[];
  const sum = checksum(rows);
  if ((await latestChecksum(sql, "ny_rates")) === sum) return;
  await sql.begin(async (tx) => {
    await tx`delete from sales_tax_ny_rates`;
    await tx`
      insert into sales_tax_ny_rates
        (jurisdiction, effective_from, kind, reporting_code, combined_rate_pct, in_mctd, clothing_local_exemption, clothing_rate_under_110_pct, effective_to, source)
      ${tx(
        rows.map((r) => ({
          jurisdiction: r.jurisdiction,
          effective_from: r.effective_from,
          kind: r.kind || "",
          reporting_code: r.reporting_code || "",
          combined_rate_pct: r.combined_rate_pct,
          in_mctd: r.in_mctd === "yes",
          clothing_local_exemption: r.clothing_local_exemption || "",
          clothing_rate_under_110_pct: r.clothing_rate_under_110_pct || null,
          effective_to: r.effective_to || null,
          source: r.rate_source || "",
        })),
        "jurisdiction",
        "effective_from",
        "kind",
        "reporting_code",
        "combined_rate_pct",
        "in_mctd",
        "clothing_local_exemption",
        "clothing_rate_under_110_pct",
        "effective_to",
        "source",
      )}`;
    await recordLoad(tx, "ny_rates", "pub718-2025-03", sum, rows.length);
  });
}

async function loadRules(sql: Sql) {
  const data = rulesData as { version: string; rules: RuleRow[] };
  const sum = checksum(data);
  if ((await latestChecksum(sql, "rules")) === sum) return;
  await sql.begin(async (tx) => {
    await tx`delete from sales_tax_rules`;
    await tx`
      insert into sales_tax_rules
        (id, state, topic, item, taxability, conditions, source_url, source_name, effective_date, status, notes, rules_version)
      ${tx(
        data.rules.map((r) => ({
          id: r.id,
          state: r.state,
          topic: r.topic || "",
          item: r.item || "",
          taxability: r.taxability || "",
          conditions: r.conditions || "",
          source_url: r.source_url || "",
          source_name: r.source_name || "",
          effective_date: r.effective_date || null,
          status: r.status || "",
          notes: r.notes || "",
          rules_version: data.version,
        })),
        "id",
        "state",
        "topic",
        "item",
        "taxability",
        "conditions",
        "source_url",
        "source_name",
        "effective_date",
        "status",
        "notes",
        "rules_version",
      )}`;
    await recordLoad(tx, "rules", data.version, sum, data.rules.length);
  });
}

/** Loads the checked-in rate/rule reference data on first use and whenever the files change -- called once from db()'s own bootstrap, same pattern as the SCHEMA migration itself. */
export async function loadSalesTaxReferenceData(sql: Sql): Promise<void> {
  await Promise.all([loadFlRates(sql), loadNyRates(sql), loadRules(sql)]);
}
