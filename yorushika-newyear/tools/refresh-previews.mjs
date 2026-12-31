/**
 * Refresh the Apple Music preview URLs / artwork links inside assets/songs.js.
 *
 * The song selection and lyric snippets are editorial and are kept untouched.
 * Only the fields that Apple controls (preview URL, artwork, store link) are
 * refreshed from the public iTunes Search API.
 *
 * Usage: node tools/refresh-previews.mjs
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const dataFile = path.resolve(fileURLToPath(new URL("../assets/songs.js", import.meta.url)));
const source = fs.readFileSync(dataFile, "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);

const data = sandbox.window.YORUSHIKA_DATA;
if (!data || !Array.isArray(data.songs)) {
  throw new Error("Could not read YORUSHIKA_DATA from assets/songs.js");
}

const songs = data.songs;
const batches = [];
for (let index = 0; index < songs.length; index += 40) {
  batches.push(songs.slice(index, index + 40).map((song) => String(song.id)));
}

const tracks = new Map();
for (const batch of batches) {
  const url = `https://itunes.apple.com/lookup?id=${batch.join(",")}&country=jp&entity=song&limit=200`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`iTunes lookup failed: HTTP ${response.status}`);
  const payload = await response.json();
  for (const item of payload.results || []) {
    if (item.wrapperType === "track" && item.kind === "song") {
      tracks.set(String(item.trackId), item);
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}

let updated = 0;
const missing = [];
for (const song of songs) {
  const track = tracks.get(String(song.id));
  if (!track) {
    missing.push(song.title);
    continue;
  }
  if (track.previewUrl) {
    song.preview = track.previewUrl;
    updated += 1;
  }
  if (track.artworkUrl100) {
    song.artwork = track.artworkUrl100.replace(/\/\d+x\d+bb\.jpg$/, "/300x300bb.jpg");
  }
  if (track.trackViewUrl) song.appleMusic = track.trackViewUrl;
}

data.meta = {
  ...(data.meta || {}),
  title: "夜鹿 · 本命歌词签",
  count: songs.length,
  clipLength: 10,
};

fs.writeFileSync(
  dataFile,
  `window.YORUSHIKA_DATA = ${JSON.stringify(data, null, 2)};\n`,
  "utf8",
);

console.log(`Refreshed ${updated}/${songs.length} preview links.`);
if (missing.length) {
  console.warn(`Missing from iTunes (kept as-is): ${missing.join(" / ")}`);
}
