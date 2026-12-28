# Mudun Lab website

Bilingual (Arabic / English) platform on cities in Jordan. Built as a
static site with **Eleventy** and edited through a no-code admin panel
(**Sveltia CMS**). Hosted free on **Cloudflare**.

You do **not** need to touch code to publish. You add and edit pieces at
`/admin` in your browser. This README is here only so that, if anyone ever
needs to understand or change the site, they can.

---

## How publishing works (the everyday workflow)

1. Go to `https://mudunlab.org/admin`
2. Log in with GitHub
3. Pick **Research** or **Magazine**
4. Click **New**, fill the form, attach a cover image and/or PDF, and click **Save**
5. The site rebuilds itself in about a minute. Your piece is live.

Editing or deleting: open the piece in `/admin`, change it, save, or delete it.

**Authors:** under "Authors", add one box per person: their name in English and
Arabic, and the link to their LinkedIn page. The name under the title then opens
that page, and the same link goes into the data that Google and AI tools read.
"One line about them" adds an "About the author" block at the end. For work
signed by a team, leave "Authors" empty and use the two "Team name" boxes.

**Arabic only (or English only):** leave the other text empty. Readers of the
other language see a short note and the text that exists. A title and a one-line
summary are still needed in both languages.

**Photo sources:** type the source in the photo's "Caption" box, or in "Cover photo
source" for the cover. It shows as a small line under the photo.

**Photos:** upload them as they are. The editor makes them lighter before saving, and
the site then makes smaller copies for phones by itself. "What the cover photo shows"
(and "Alt text" on a photo inside the text) is one plain line for people who cannot
see the photo, and for Google Images. The cover has a second box for the same line in
Arabic, and so does its source.

---

## What's in here

```
src/
  index.njk .......... Home page
  about.njk .......... About + Founder's note
  field.njk, field/ .. Field projects (edited in code, not in /admin)
  404.njk ............ The page shown for an address that doesn't exist
  research.njk ....... Research index (lists all research)
  magazine.njk ....... Magazine index (lists all magazine pieces)
  join.njk ........... Membership form
  publish.njk ........ Submission form
  contact.njk ........ Contact details

  research/ .......... One .md file per research study  (edited via /admin)
  magazine/ .......... One .md file per magazine piece   (edited via /admin)
  uploads/ ........... Cover images and PDFs             (uploaded via /admin)

  _includes/
    base.njk ......... Shared shell: header, footer, styles, language toggle
    styles.css ....... All the site's styling
    person.njk ....... One author's name, with the link to their page
    entry-card.njk ... The card shown for each piece on the index pages
    layouts/entry.njk  The full page for a single piece
    findings/ ........ The charts and map of the University of Jordan findings page

  _data/
    brand.json ....... The two logos
    categories.json .. Category names in Arabic + English
    ujlines.json ..... The bus lines and stops listed on the bus map page

  admin/
    index.html ....... Loads the CMS
    config.yml ....... Defines the /admin editor
```

Outside src/:
```
lib/languages.js ..... Makes the English and the Arabic version of every page
lib/images.js ........ Makes light copies of photos, and link pictures
lib/tell-search-engines.js  Tells Bing which pages are new or changed
wrangler.jsonc ....... How Cloudflare serves the site
```

Each piece is a small text file with fields like `title_en`, `title_ar`,
`category`, `status`, `authors`, `brief_en`, `brief_ar`. The CMS reads and writes these
files for you; you never edit them by hand.

---

## Running it on your own computer (optional — not needed to publish)

```
npm install
npm start
```

Then open `http://localhost:8080`. To build the final site: `npm run build`
(output lands in `_site/`). Cloudflare runs `npm run build` for you
automatically on every change, so you normally never do this yourself.

Only the `main` branch goes live. Any other branch gets its own preview address, which
nothing links to and Google does not list: the branch's name, then
`-mudun-site.ahmad-a-kawaldeh.workers.dev` (the "Version command" in Cloudflare is
`npx wrangler versions upload`).

---

## SEO, social sharing, and favicon

- `src/_data/site.json` — the domain name and social media links, in one place.
  Update this file to add/change a social link (LinkedIn, Instagram, Facebook)
  and it updates everywhere on the site automatically. Leave a link blank
  (`""`) to hide that icon entirely.
- **Link pictures** (what WhatsApp and LinkedIn show): an article uses its own cover,
  cropped by the site. Other pages use `src/uploads/site/share-en.jpg` and
  `share-ar.jpg` (1200 by 630). A page can have its own with `share_picture:` at the
  top of its file. Apps keep the picture they loaded first, so give a new picture a
  new file name.
- **Titles and descriptions** for Google: `title`, `description`, `ar_title` and
  `ar_description` at the top of each page's file. Articles use their title and
  one-line summary.
- **Arabic in Google:** an article's Arabic page is listed once its Arabic text is
  filled in. Until then Google is pointed to the English one, and the other way round,
  and its card in the other language says which language the text is in.
- `src/feed.njk` — writes `/feed.xml`, a news feed of the latest pieces.
- `src/uploads/site/favicon.ico` and friends — the small icon shown in browser
  tabs and phone home screens.
- `src/sitemap.njk` and `src/robots.txt` — tell Google what pages exist. These
  are automatic; you never need to touch them.
- **Bing** is told about new and changed pages after every publish. DuckDuckGo and
  Microsoft's Copilot work from its list. This is the second half of the "Deploy
  command" in Cloudflare (Workers & Pages, mudun-site, Settings, Build):
  `npx wrangler deploy && (node lib/tell-search-engines.js || true)`. It never stops a
  publish. Google does not take these notices; it reads the sitemap.
- **AI tools are allowed in** (Ahmad's choice, 28 December 2026). That is set in the
  Cloudflare dashboard under Security, Settings, "AI Crawler and Agent access
  policies", with "Bot Preference Sync" off so Cloudflare adds nothing to robots.txt.
- **www** sends people to mudunlab.org. That is a Redirect Rule in Cloudflare.
- `src/llms.njk` — writes `/llms.txt`, a plain list of the site's pages and
  pieces with their authors, for AI tools. It updates itself with every piece.

## Forms

The Join and Publish forms submit to Formspree and email `hello@mudunlab.org`
directly. To change where submissions go, or to see past submissions, log in
at formspree.io — the two forms are named "Mudun — Join" and "Mudun — Publish."

## Notes

- **Arabic style:** digits are 0 to 9 everywhere, months are Jordan's (كانون الأول), and
  the tanween sits before the alif (مجانًا). Pages are in standard Arabic; the bus map page
  and the surveys are in Jordanian dialect, on purpose.
- **Language:** every page has two addresses, `/about/` in English and `/ar/about/`
  in Arabic, made from the same file. The button in the header goes from one to the
  other and remembers the choice. A first visit to the front page from a phone set to
  Arabic opens in Arabic. Links ending in `?lang=ar` still work.
- **Big files** (video, large datasets): link them from Google Drive or YouTube
  rather than uploading them here.
- **The forms** (Join, Publish) submit to Formspree and arrive at hello@mudunlab.org.
```
