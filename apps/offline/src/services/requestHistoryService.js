const fs = require("fs");
const path = require("path");

const getHistoryFilePath = () =>
  path.join(process.cwd(), "log", "requests.json");

const formatRequestDateTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";

  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
};

const readRequestHistory = () => {
  const filePath = getHistoryFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  let contents;
  try {
    contents = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  let records;
  try {
    records = JSON.parse(contents);
  } catch (error) {
    throw new Error(
      `Could not parse request history JSON at ${filePath}: ${error.message}`,
    );
  }

  if (!Array.isArray(records)) {
    throw new Error(`Request history JSON at ${filePath} must contain an array.`);
  }

  return records.sort(
    (first, second) =>
      new Date(second.requestedAt) - new Date(first.requestedAt),
  );
};

const saveRequestHistory = ({ data, requester, mods, url }) => {
  const filePath = getHistoryFilePath();
  const records = readRequestHistory();
  const beatmapset = data.beatmapset || {};

  const record = {
    requestedAt: new Date().toISOString(),
    beatmapId: data.id,
    beatmapsetId: beatmapset.id,
    title: beatmapset.title || beatmapset.title_unicode || "Unknown Title",
    artist: beatmapset.artist || beatmapset.artist_unicode || "Unknown Artist",
    mapper: beatmapset.creator || "Unknown Mapper",
    difficultyRating: data.difficulty_rating ?? null,
    totalLength: data.total_length ?? null,
    bpm: data.bpm ?? null,
    cs: data.cs ?? null,
    hp: data.drain ?? null,
    od: data.accuracy ?? null,
    ar: data.ar ?? null,
    requester,
    mods,
    url,
    coverImage: beatmapset.covers?.cover || null,
  };

  records.unshift(record);
  fs.writeFileSync(filePath, `${JSON.stringify(records, null, 2)}\n`, "utf8");

  return record;
};

module.exports = {
  formatRequestDateTime,
  readRequestHistory,
  saveRequestHistory,
};
