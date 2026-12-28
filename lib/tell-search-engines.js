// Tells Bing which pages are new or changed, after every publish.
//
// DuckDuckGo and Microsoft's Copilot work from Bing's list, so this is how they hear
// about a new piece without waiting for a visit. The notice goes to indexnow.org, which
// passes it on to the search engines that take part. Google does not; it reads sitemap.xml.
//
// It runs in two steps on Cloudflare:
//   1. at the end of the build, it notes which pages differ from the live ones
//   2. once the new version is up, "node lib/tell-search-engines.js" sends those addresses
//      (the second half of the "Deploy command" in the Cloudflare dashboard)
// If anything goes wrong here the site is still published; the build log says what happened.
const fs = require("fs");
const path = require("path");
const site = require("../src/_data/site.json");

// Not a secret. The same words are in a file on the site, which proves the notice is ours.
const KEY = "7592bdd7a465f6f0e6f57c7eb3e41dbc";
const LIST = path.join(__dirname, "..", ".cache", "changed-pages.json");

// What a search engine reads: the title, the description and the page itself, not the menu.
const readable = (html) =>
  [/<title>[\s\S]*?<\/title>/, /<meta name="description"[^>]*>/, /<main[\s\S]*<\/main>/].map((part) => (html.match(part) || [""])[0]).join("\n");

async function noteChangedPages(output) {
  fs.writeFileSync(path.join(output, KEY + ".txt"), KEY);
  if (!process.env.WORKERS_CI) return; // only when Cloudflare builds the site
  fs.rmSync(LIST, { force: true });
  const sitemap = fs.readFileSync(path.join(output, "sitemap.xml"), "utf8");
  const addresses = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const differs = await Promise.all(
    addresses.map(async (address) => {
      try {
        const live = await fetch(address, { signal: AbortSignal.timeout(10000) });
        if (live.status === 404) return true;
        if (!live.ok) return null;
        const built = fs.readFileSync(path.join(output, new URL(address).pathname, "index.html"), "utf8");
        return readable(await live.text()) !== readable(built);
      } catch (e) {
        return null;
      }
    })
  );
  const changed = addresses.filter((_, i) => differs[i]);
  fs.mkdirSync(path.dirname(LIST), { recursive: true });
  fs.writeFileSync(LIST, JSON.stringify(changed));
  const unknown = differs.filter((d) => d === null).length;
  console.log(`[search engines] ${changed.length} of ${addresses.length} pages are new or changed` + (unknown ? `, ${unknown} could not be compared` : ""));
}

async function tell() {
  const changed = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, "utf8")) : [];
  if (!changed.length) return console.log("[search engines] nothing new to tell them");
  const answer = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(site.url).host, key: KEY, urlList: changed }),
    signal: AbortSignal.timeout(20000),
  });
  console.log(`[search engines] told Bing about ${changed.length} pages (answer ${answer.status}):\n  ${changed.join("\n  ")}`);
}

if (require.main === module) tell().catch((e) => console.log("[search engines] not told: " + e.message));

module.exports = { noteChangedPages };
