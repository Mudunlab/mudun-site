const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const cheerio = require("cheerio");
const MarkdownIt = require("markdown-it");
const { lightenPictures, sharePicture, describe } = require("./lib/images.js");
const { makePage, readyLanguages, plainArabic, arabicAddress } = require("./lib/languages.js");
const { noteChangedPages } = require("./lib/tell-search-engines.js");
const site = require("./src/_data/site.json");
const md = new MarkdownIt({ html: false, linkify: true });

const escapeHtml = md.utils.escapeHtml;

// Renders an article's text. The editor saves a photo that has something in its
// "Caption" box as one line of HTML:
//   <figure><img src="…" alt="…"><figcaption>…</figcaption></figure>
// Raw HTML is switched off in articles, so those photos are picked out first and
// put back as real photos, with their caption, once the rest has been rendered.
// "level" is where its own headings start: 2 right under the title, 3 under "The brief".
function renderArticle(markdown, level) {
  const photos = [];
  const source = markdown.replace(/<figure>((?:(?!<\/?figure>)[\s\S])*)<\/figure>/g, (whole, inner) => {
    const $ = cheerio.load(inner, null, false);
    const img = $("img").first();
    const src = img.attr("src") || "";
    const link = img.parent("a").attr("href") || "";
    if (!src || !md.validateLink(src)) return "";
    photos.push({
      html: `<img src="${escapeHtml(src)}" alt="${escapeHtml(img.attr("alt") || "")}" data-photo="${photos.length}">`,
      link: link && md.validateLink(link) ? link : "",
      caption: cleanCaption($("figcaption").contents().toArray()),
    });
    return `\n\nMUDUNPHOTO${photos.length - 1}END\n\n`;
  });
  const html = md.render(source).replace(/MUDUNPHOTO(\d+)END/g, (mark, i) => {
    const photo = photos[i];
    if (!photo) return mark;
    return photo.link ? `<a href="${escapeHtml(photo.link)}">${photo.html}</a>` : photo.html;
  });
  return groupConsecutiveImages(html, photos, level || 2);
}

// A caption can hold bold, italic and links. Everything else becomes plain text.
function cleanCaption(nodes, insideLink) {
  return nodes
    .map((n) => {
      if (n.type === "text") return insideLink ? escapeHtml(n.data) : md.renderInline(n.data);
      if (n.type !== "tag") return "";
      const inner = cleanCaption(n.children, insideLink || n.name === "a");
      if (["strong", "b", "em", "i"].includes(n.name)) return `<${n.name}>${inner}</${n.name}>`;
      const link = n.name === "a" ? cleanLink(n.attribs.href) : "";
      return link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener">${inner}</a>` : inner;
    })
    .join("")
    .trim();
}

// After rendering markdown to HTML, find runs of two or more consecutive
// "lone image" paragraphs (exactly what a writer gets when they paste several
// photos in a row) and turn each run into a swipeable gallery — reusing the
// same slide-viewer used for presentations. A single photo stays as it is, with
// its source line underneath if one was typed (in its "Caption" or "Title" box).
function groupConsecutiveImages(html, photos, level) {
  const $ = cheerio.load(`<div id="_root">${html}</div>`);
  const root = $("#_root");

  // Whichever heading size the writer picked first, the page's headings go down one
  // step at a time. The size they see stays the one they picked.
  const headings = root.find("h1,h2,h3,h4,h5,h6").toArray();
  const shift = headings.length ? level - Math.min(...headings.map((h) => +h.name[1])) : 0;
  if (shift) {
    for (const h of headings) {
      $(h).addClass("as-" + h.name);
      h.name = h.tagName = "h" + Math.min(6, +h.name[1] + shift);
    }
  }

  function isLoneImageParagraph(node) {
    const $el = $(node);
    return (
      $el.is("p") &&
      $el.children().length === 1 &&
      $el.children("img").length === 1 &&
      $el.clone().children().remove().end().text().trim() === ""
    );
  }

  function takeSource(img) {
    const photo = photos[img.attr("data-photo")];
    const source = photo ? photo.caption : md.renderInline((img.attr("title") || "").trim());
    img.removeAttr("data-photo").removeAttr("title");
    return source;
  }

  const sourceLine = (tag, html) => `<${tag} class="photo-source"><bdi>${html}</bdi></${tag}>`;

  const children = root.children().toArray();
  let i = 0;
  while (i < children.length) {
    if (!isLoneImageParagraph(children[i])) {
      i++;
      continue;
    }
    // collect the run of consecutive lone-image paragraphs starting here
    let j = i;
    const run = [];
    while (j < children.length && isLoneImageParagraph(children[j])) {
      run.push(children[j]);
      j++;
    }
    const sources = [...new Set(run.map((node) => takeSource($(node).children("img"))).filter(Boolean))];
    if (run.length === 1 && sources.length) {
      $(run[0]).replaceWith(`<figure>${$.html($(run[0]).children("img"))}${sourceLine("figcaption", sources[0])}</figure>`);
    }
    if (run.length >= 2) {
      const imgsHtml = run
        .map((node) => $.html($(node).children("img")))
        .join("");
      const galleryId = "gallery-" + crypto.createHash("md5").update(html + i).digest("hex").slice(0, 7);
      const countLabelEn = `${run.length} photos. Swipe or use the arrows.`;
      const countLabelAr = `${run.length} صور. مرّر أو استخدم الأسهم.`;
      // In Arabic the first photo is on the right, so "next" moves to the left.
      const move = (step) => `var g=document.getElementById('${galleryId}');g.scrollBy({left:${step}*(getComputedStyle(g).direction==='rtl'?-1:1),behavior:'smooth'})`;
      const galleryHtml = `<p class="photo-count" data-en="${countLabelEn}" data-ar="${countLabelAr}"></p><div class="slide-viewer" id="${galleryId}">${imgsHtml}</div><div class="slide-nav"><button type="button" aria-label="Previous photo" data-ar-label="الصورة السابقة" onclick="${move(-320)}">‹</button><button type="button" aria-label="Next photo" data-ar-label="الصورة التالية" onclick="${move(320)}">›</button></div>`;
      $(run[0]).before(galleryHtml);
      if (sources.length) $(run[0]).before(sourceLine("p", sources.join(" · ")));
      run.forEach((node) => $(node).remove());
    }
    i = j; // move past this whole run (grouped or not) and continue scanning
  }

  // photos with a caption that sit anywhere else: inside a link, a list, a line of text
  $("img[data-photo]").each(function () {
    const img = $(this);
    const source = takeSource(img);
    const block = img.closest("p");
    if (!source) return;
    if (block.length) block.after(sourceLine("p", source));
    else img.after(sourceLine("p", source));
  });
  return root.html();
}

const text = (v) => (typeof v === "string" ? v.trim() : "");

// Tidies a pasted profile link: adds https:// if it's missing, drops the tracking
// part the LinkedIn app adds when you share, and ignores anything that isn't a
// web address.
function cleanLink(value) {
  let v = text(value);
  if (!v) return "";
  if (!/^https?:\/\//i.test(v)) {
    if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(v)) return "";
    v = "https://" + v.replace(/^\/+/, "");
  }
  let url;
  try {
    url = new URL(v);
  } catch (e) {
    return "";
  }
  if (!url.hostname.includes(".")) return "";
  if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
    const profile = url.pathname.match(/\/(in|company|school)\/([^/]+)/);
    if (profile) return `https://www.linkedin.com/${profile[1]}/${profile[2]}/`;
  }
  return url.href;
}

// One tidy list of authors for every piece, whatever was filled in at /admin:
// the "Authors" boxes, or a team name, or nothing (then it's Mudun Lab).
function authorList(authors, teamEn, teamAr) {
  const people = (Array.isArray(authors) ? authors : [])
    .filter((a) => a && (text(a.name_en) || text(a.name_ar)))
    .map((a) => {
      const link = cleanLink(a.linkedin);
      const host = link ? new URL(link).hostname.replace(/^www\./, "") : "";
      return {
        en: text(a.name_en) || text(a.name_ar),
        ar: text(a.name_ar) || text(a.name_en),
        link,
        linkedin: /(^|\.)linkedin\.com$/.test(host),
        host: /(^|\.)linkedin\.com$/.test(host) ? "LinkedIn" : host,
        about_en: text(a.about_en) || text(a.about_ar),
        about_ar: text(a.about_ar) || text(a.about_en),
      };
    });
  if (people.length) return people;
  return [
    {
      en: text(teamEn) || text(teamAr) || "Mudun Lab",
      ar: text(teamAr) || text(teamEn) || "مدن لاب",
      team: true,
    },
  ];
}

const isoDay = (d) => (d ? new Date(d).toISOString().slice(0, 10) : undefined);

// The description of an article that Google and AI tools read. It names the real
// people who wrote it, with the link that shows who they are. "language" is the
// language of the page it goes on.
function articleData(piece, site, language) {
  const ready = readyLanguages(piece).split(" ");
  const arabic = language === "ar" && ready.includes("ar");
  const address = site.url + (arabic || !ready.includes("en") ? arabicAddress(piece.url) : piece.url);
  const org = { "@id": `${site.url}/#organization` };
  const people = authorList(piece.authors, piece.author_en, piece.author_ar);
  const author = people[0].team
    ? org
    : people.map((p) => ({
        "@type": "Person",
        name: arabic ? p.ar : p.en,
        alternateName: p.ar !== p.en ? (arabic ? p.en : p.ar) : undefined,
        description: (arabic ? p.about_ar : p.about_en) || undefined,
        url: p.link || undefined,
        sameAs: p.link ? [p.link] : undefined,
      }));
  const references = (piece.references || []).map((r) => text(r && r.text)).filter(Boolean);
  const data = {
    "@type": "Article",
    "@id": address + "#article",
    headline: arabic ? plainArabic(piece.title_ar) : piece.title_en,
    alternativeHeadline: piece.title_ar && piece.title_ar !== piece.title_en ? (arabic ? piece.title_en : piece.title_ar) : undefined,
    description: arabic ? plainArabic(piece.why_ar) : piece.why_en,
    image: encodeURI(decodeURI(site.url + (text(piece.cover) || "/uploads/site/share-city-en.jpg"))),
    author,
    creditText: people[0].team && people[0].en !== "Mudun Lab" ? people[0].en : undefined,
    publisher: org,
    datePublished: isoDay(piece.date),
    dateCreated: isoDay(piece.date_created),
    url: address,
    mainEntityOfPage: address,
    isPartOf: { "@id": `${site.url}/#website` },
    inLanguage: arabic || !ready.includes("en") ? "ar" : "en",
    citation: references.length ? references : undefined,
  };
  return asScript(data);
}

const asScript = (data) => JSON.stringify(data, null, 2).replace(/</g, "\\u003c");

// Where a page sits on the site (Research > the study), which Google can show
// above the title instead of the bare address.
const SECTIONS = {
  "/research/": { en: "Research", ar: "الأبحاث" },
  "/magazine/": { en: "Magazine", ar: "المجلّة" },
  "/field/": { en: "Field", ar: "الميدان" },
};
function trailData(url, titleEn, titleAr, language) {
  const section = Object.keys(SECTIONS).find((s) => url && url.startsWith(s) && url !== s);
  if (!section) return "";
  const at = (u) => site.url + (language === "ar" ? arabicAddress(u) : u);
  return asScript({
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: plainArabic(SECTIONS[section][language]) || SECTIONS[section][language], item: at(section) },
      { "@type": "ListItem", position: 2, name: language === "ar" ? plainArabic(titleAr) || titleEn : titleEn, item: at(url) },
    ],
  });
}

module.exports = function (eleventyConfig) {
  // The homepage opens with the newest piece marked "Featured" at /admin (or simply
  // the newest one), then the others by date.
  eleventyConfig.addFilter("leadFirst", (items) => {
    const lead = items.find((i) => i.entry.data.featured) || items[0];
    return lead ? [lead, ...items.filter((i) => i !== lead)] : items;
  });

  // Is a bus line's colour too pale for a white number on it?
  eleventyConfig.addFilter("isPale", (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) < 3.6;
  });

  eleventyConfig.addFilter("authorList", authorList);
  eleventyConfig.addFilter("articleData", articleData);
  eleventyConfig.addFilter("cleanLink", cleanLink);
  eleventyConfig.addFilter("isoDay", isoDay);
  eleventyConfig.addFilter("trailData", trailData);
  eleventyConfig.addFilter("readyLanguages", readyLanguages);
  eleventyConfig.addFilter("plainArabic", plainArabic);
  // A date in the form news readers (RSS) expect
  eleventyConfig.addFilter("feedDate", (d) => new Date(d).toUTCString());

  // Renders the rich-text/markdown magazine content (headings, bold, inline
  // images pasted or dropped into the CMS editor) as real HTML on the page.
  eleventyConfig.addFilter("markdownify", function (str, level) {
    return renderArticle(str || "", level);
  });

  // Some slide list items are saved as plain strings, others as {slide: "..."}
  // objects, depending on how they were added in the CMS — handle both safely
  // so a piece never silently shows broken/empty images either way.
  eleventyConfig.addFilter("slideUrl", function (item) {
    if (typeof item === "string") return item;
    if (item && typeof item === "object" && item.slide) return item.slide;
    return "";
  });

  // A list item saved without quotes and containing ": " is read by YAML as a
  // small object ({ "Dwell time": "how long…" }) instead of text. Turn any such
  // item back into the sentence it was meant to be, so it can never print as
  // "[object Object]".
  eleventyConfig.addFilter("listText", function (item) {
    if (item && typeof item === "object") {
      return Object.keys(item)
        .map((k) => (item[k] === null || item[k] === undefined || item[k] === "" ? k : k + ": " + item[k]))
        .join("; ");
    }
    return item;
  });

  // Formats a date correctly for either language, e.g. "July 11, 2026" or "11 تموز 2026"
  // (Jordan's month names, and the digits 0 to 9 used everywhere in the Arabic text)
  eleventyConfig.addFilter("formatDate", function (date, lang) {
    if (!date) return "";
    const locale = lang === "ar" ? "ar-JO-u-nu-latn" : "en";
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(date));
  });

  // Copy the CMS admin panel and uploaded media straight through to the built site
  eleventyConfig.addPassthroughCopy({ "src/admin": "admin" });
  eleventyConfig.addPassthroughCopy({ "src/uploads": "uploads" });
  eleventyConfig.addPassthroughCopy({ "src/_includes/fonts.css": "uploads/fonts/fonts.css" });
  eleventyConfig.addPassthroughCopy({ "src/robots.txt": "robots.txt" });
  eleventyConfig.addPassthroughCopy({ "src/humans.txt": "humans.txt" });
  eleventyConfig.addPassthroughCopy({ "src/_headers": "_headers" });
  eleventyConfig.addPassthroughCopy({ "src/_redirects": "_redirects" });
  // /uj: standalone interactive trip map for the UJ booth. Copied as-is (no layout, no template processing).
  eleventyConfig.addPassthroughCopy({ "src/uj": "uj" });
  eleventyConfig.ignores.add("src/uj/**");
  // /app: standalone "ركبت معنا؟" app survey. Copied as-is.
  eleventyConfig.addPassthroughCopy({ "src/app": "app" });
  eleventyConfig.ignores.add("src/app/**");
  // /safe: women's transport-safety live survey (16 Days workshop, Dec 2026).
  eleventyConfig.addPassthroughCopy({ "src/safe": "safe" });
  eleventyConfig.ignores.add("src/safe/**");

  // Research collection — newest first
  eleventyConfig.addCollection("research", function (collectionApi) {
    return collectionApi
      .getFilteredByGlob("src/research/*.md")
      .sort((a, b) => (b.data.date || 0) - (a.data.date || 0));
  });

  // Magazine collection — newest first
  eleventyConfig.addCollection("magazine", function (collectionApi) {
    return collectionApi
      .getFilteredByGlob("src/magazine/*.md")
      .sort((a, b) => (b.data.date || 0) - (a.data.date || 0));
  });

  // Turns every page into its English and its Arabic version (see lib/languages.js),
  // with pictures that are light enough for a phone (see lib/images.js).
  const arabicPages = new Map();
  async function finish($, output) {
    for (const node of $('meta[property="og:image"]').toArray()) {
      const tag = $(node);
      const local = (tag.attr("content") || "").replace(site.url, "");
      if (tag.attr("data-crop") !== undefined) {
        tag.removeAttr("data-crop");
        const picture = await sharePicture(local, output);
        if (picture) {
          tag.attr("content", site.url + encodeURI(decodeURI(picture.address)));
          $('meta[property="og:image:width"]').attr("content", String(picture.width));
          $('meta[property="og:image:height"]').attr("content", String(picture.height));
        }
      }
      $('meta[name="twitter:image"]').attr("content", tag.attr("content"));
    }
    await lightenPictures($, output);
    return $.html();
  }
  eleventyConfig.addTransform("two-languages", async function (content) {
    const target = this.page.outputPath;
    if (!target || !target.endsWith(".html") || !content.includes("data-langs=")) return content;
    const output = eleventyConfig.dir && eleventyConfig.dir.output ? eleventyConfig.dir.output : "_site";
    const inside = path.relative(output, target);
    arabicPages.set(path.join(output, "ar", inside), await finish(makePage(content, this.page.url, "ar", site), output));
    return finish(makePage(content, this.page.url, "en", site), output);
  });
  eleventyConfig.on("eleventy.after", async ({ directories }) => {
    for (const [file, html] of arabicPages) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, html);
    }
    console.log(`[languages] ${arabicPages.size} Arabic pages written`);
    await noteChangedPages(directories.output);
  });

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    templateFormats: ["njk", "md", "html"],
  };
};
