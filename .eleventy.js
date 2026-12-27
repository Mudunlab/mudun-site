const cheerio = require("cheerio");
const MarkdownIt = require("markdown-it");
const md = new MarkdownIt({ html: false, linkify: true });

const escapeHtml = md.utils.escapeHtml;

// Renders an article's text. The editor saves a photo that has something in its
// "Caption" box as one line of HTML:
//   <figure><img src="…" alt="…"><figcaption>…</figcaption></figure>
// Raw HTML is switched off in articles, so those photos are picked out first and
// put back as real photos, with their caption, once the rest has been rendered.
function renderArticle(markdown) {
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
  return groupConsecutiveImages(html, photos);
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
function groupConsecutiveImages(html, photos) {
  const $ = cheerio.load(`<div id="_root">${html}</div>`);
  const root = $("#_root");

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
      const galleryId = "gallery-" + Math.random().toString(36).slice(2, 9);
      const imgsHtml = run
        .map((node) => $.html($(node).children("img")))
        .join("");
      const countLabelEn = `${run.length} photos. Swipe or use the arrows.`;
      const countLabelAr = `${run.length} صور. مرّر أو استخدم الأسهم.`;
      const galleryHtml = `<p class="photo-count" data-en="${countLabelEn}" data-ar="${countLabelAr}"></p><div class="slide-viewer" id="${galleryId}">${imgsHtml}</div><div class="slide-nav"><button type="button" aria-label="Previous photo" onclick="document.getElementById('${galleryId}').scrollBy({left:-320,behavior:'smooth'})">‹</button><button type="button" aria-label="Next photo" onclick="document.getElementById('${galleryId}').scrollBy({left:320,behavior:'smooth'})">›</button></div>`;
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
// people who wrote it, with the link that shows who they are.
function articleData(piece, site) {
  const org = { "@id": `${site.url}/#organization` };
  const people = authorList(piece.authors, piece.author_en, piece.author_ar);
  const author = people[0].team
    ? org
    : people.map((p) => ({
        "@type": "Person",
        name: p.en,
        alternateName: p.ar !== p.en ? p.ar : undefined,
        description: p.about_en || undefined,
        url: p.link || undefined,
        sameAs: p.link ? [p.link] : undefined,
      }));
  const languages = [text(piece.brief_en) && "en", text(piece.brief_ar) && "ar"].filter(Boolean);
  const references = (piece.references || []).map((r) => text(r && r.text)).filter(Boolean);
  const data = {
    "@type": "Article",
    headline: piece.title_en,
    alternativeHeadline: piece.title_ar && piece.title_ar !== piece.title_en ? piece.title_ar : undefined,
    description: piece.why_en,
    image: encodeURI(decodeURI(site.url + (text(piece.cover) || "/uploads/site/og-image.png"))),
    author,
    creditText: people[0].team && people[0].en !== "Mudun Lab" ? people[0].en : undefined,
    publisher: org,
    datePublished: isoDay(piece.date),
    dateCreated: isoDay(piece.date_created),
    url: site.url + piece.url,
    mainEntityOfPage: site.url + piece.url,
    inLanguage: languages.length ? languages : ["en", "ar"],
    citation: references.length ? references : undefined,
  };
  return JSON.stringify(data, null, 2).replace(/</g, "\\u003c");
}

module.exports = function (eleventyConfig) {
  eleventyConfig.addFilter("authorList", authorList);
  eleventyConfig.addFilter("articleData", articleData);
  eleventyConfig.addFilter("cleanLink", cleanLink);
  eleventyConfig.addFilter("isoDay", isoDay);

  // Renders the rich-text/markdown magazine content (headings, bold, inline
  // images pasted or dropped into the CMS editor) as real HTML on the page.
  eleventyConfig.addFilter("markdownify", function (str) {
    return renderArticle(str || "");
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

  // Formats a date correctly for either language, e.g. "July 11, 2026" or "١١ تموز ٢٠٢٦" (Jordan's month names)
  eleventyConfig.addFilter("formatDate", function (date, lang) {
    if (!date) return "";
    const locale = lang === "ar" ? "ar-JO" : "en";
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

  // Bake the English text into every element at build time, so the page
  // is fully readable even before (or without) JavaScript. The language
  // toggle still works exactly as before — it just overwrites this text.
  eleventyConfig.addTransform("bake-english-text", function (content) {
    if (this.page.outputPath && this.page.outputPath.endsWith(".html")) {
      const $ = cheerio.load(content);
      $("[data-en]").each(function () {
        const el = $(this);
        if (!el.text().trim() && el.children().length === 0) {
          el.text(el.attr("data-en"));
        }
      });
      $("[data-en-ph]").each(function () {
        const el = $(this);
        if (!el.attr("placeholder")) {
          el.attr("placeholder", el.attr("data-en-ph"));
        }
      });
      return $.html();
    }
    return content;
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
