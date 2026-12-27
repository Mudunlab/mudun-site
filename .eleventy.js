const cheerio = require("cheerio");
const MarkdownIt = require("markdown-it");
const md = new MarkdownIt({ html: false, linkify: true });

// After rendering markdown to HTML, find runs of two or more consecutive
// "lone image" paragraphs (exactly what a writer gets when they paste several
// photos in a row) and turn each run into a swipeable gallery — reusing the
// same slide-viewer used for presentations. A single photo is left untouched.
function groupConsecutiveImages(html) {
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
    if (run.length >= 2) {
      const galleryId = "gallery-" + Math.random().toString(36).slice(2, 9);
      const imgsHtml = run
        .map((node) => $.html($(node).children("img")))
        .join("");
      const countLabelEn = `${run.length} photos. Swipe or use the arrows.`;
      const countLabelAr = `${run.length} صور. مرّر أو استخدم الأسهم.`;
      const galleryHtml = `<p class="photo-count" data-en="${countLabelEn}" data-ar="${countLabelAr}"></p><div class="slide-viewer" id="${galleryId}">${imgsHtml}</div><div class="slide-nav"><button type="button" aria-label="Previous photo" onclick="document.getElementById('${galleryId}').scrollBy({left:-320,behavior:'smooth'})">‹</button><button type="button" aria-label="Next photo" onclick="document.getElementById('${galleryId}').scrollBy({left:320,behavior:'smooth'})">›</button></div>`;
      $(run[0]).before(galleryHtml);
      run.forEach((node) => $(node).remove());
    }
    i = j; // move past this whole run (grouped or not) and continue scanning
  }
  return root.html();
}

module.exports = function (eleventyConfig) {
  // Renders the rich-text/markdown magazine content (headings, bold, inline
  // images pasted or dropped into the CMS editor) as real HTML on the page.
  eleventyConfig.addFilter("markdownify", function (str) {
    return groupConsecutiveImages(md.render(str || ""));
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
  eleventyConfig.addPassthroughCopy({ "src/llms.txt": "llms.txt" });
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
