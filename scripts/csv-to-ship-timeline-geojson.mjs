import fs from "node:fs";
import path from "node:path";

const DEFAULT_OUTPUT = path.resolve("public/data/ship-timeline.geojson");

/**
 * Parse a single CSV line, respecting quoted fields and escaped quotes ("").
 */
function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseCsv(text) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);

  if (lines.length < 2) {
    return [];
  }

  const headers = parseCsvLine(lines[0]);
  const rows = [];

  for (let i = 1; i < lines.length; i += 1) {
    const values = parseCsvLine(lines[i]);
    const row = {};
    headers.forEach((header, idx) => {
      row[header] = values[idx] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function toNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function main() {
  const inputArg = process.argv[2];
  const outputArg = process.argv[3];

  if (!inputArg) {
    console.error(
      "Usage: node scripts/csv-to-ship-timeline-geojson.mjs <input.csv> [output.geojson]"
    );
    process.exit(1);
  }

  const inputPath = path.resolve(inputArg);
  const outputPath = outputArg ? path.resolve(outputArg) : DEFAULT_OUTPUT;

  const csvText = fs.readFileSync(inputPath, "utf8");
  const rows = parseCsv(csvText);

  const features = [];
  for (const row of rows) {
    const sequence = toNumber(row.Sequence);
    const lat = toNumber(row.Latitude);
    const lng = toNumber(row.Longitude);

    if (sequence === null || lat === null || lng === null) {
      continue;
    }

    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [lng, lat],
      },
      properties: {
        Sequence: sequence,
        Date: row.Date ?? "",
        Time: row.Time ?? "",
        "Time Difference": row["Time Difference"] ?? "",
        Latitude: lat,
        Longitude: lng,
      },
    });
  }

  features.sort((a, b) => a.properties.Sequence - b.properties.Sequence);

  const geojson = {
    type: "FeatureCollection",
    features,
  };

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(geojson, null, 2)}\n`, "utf8");
  console.log(`Wrote ${features.length} features to ${outputPath}`);
}

main();
