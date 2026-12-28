// Two languages, two addresses.
//
// Every page is written once, with its English and Arabic text side by side
// (data-en="…" data-ar="…"). This turns each one into two real pages:
//     /about/      in English
//     /ar/about/   in Arabic
// so that Google can list the Arabic ones, and a link someone shares opens in the
// language they were reading. Nothing has to be done at /admin for this to work.
const cheerio = require("cheerio");

const text = (v) => (typeof v === "string" ? v.trim() : "");

// Which languages a piece really has text in. Pages other than articles have both.
function readyLanguages(piece) {
  if (!piece || !["research", "magazine"].includes(piece.type)) return "en ar";
  if (piece.status === "preparation") return "en";
  const english = text(piece.brief_en) || piece.findings;
  const arabic = text(piece.brief_ar) && piece.ar_ready !== false;
  if (english && arabic) return "en ar";
  return arabic ? "ar" : "en";
}

// Titles and descriptions shown by Google read better without the small vowel marks.
const plainArabic = (v) => text(v).replace(/[\u064B-\u0652\u0670]/g, "");

const arabicAddress = (address) => "/ar" + address;

// Links to the site's own pages. Files, the surveys and the editor have one address only.
const isPage = (href) => /^\/(?!\/)/.test(href) && !/^\/(ar|uploads|uj|safe|app|admin|survey|i)(\/|$|[?#])/.test(href) && !/\.[a-z0-9]{2,5}($|[?#])/i.test(href);

function makePage(html, address, language, site) {
  const $ = cheerio.load(html);
  const root = $("html");
  const other = language === "en" ? "ar" : "en";
  const ready = (root.attr("data-langs") || "en ar").split(" ");
  const missing = address === "/404.html";
  const own = language === "ar" ? arabicAddress(address) : address;
  const twin = missing ? (language === "ar" ? "/" : "/ar/") : language === "ar" ? address : arabicAddress(address);

  root.removeAttr("data-langs").attr("lang", language).attr("dir", language === "ar" ? "rtl" : "ltr");
  if (!missing) root.attr("data-twin", twin);
  $("body").attr("data-lang", language);

  // Blocks that belong to the other language leave the page altogether.
  $(`[data-only="${other}"]`).remove();
  $(`[data-only="${language}"]`).removeAttr("data-only");

  // The text itself.
  $("[data-en]").each(function () {
    const el = $(this);
    const words = el.attr("data-" + language);
    if (words !== undefined) el.text(words);
    else if (!el.text().trim() && !el.children().length) el.text(el.attr("data-en"));
  });
  $("[data-en-ph]").each(function () {
    const words = $(this).attr(`data-${language}-ph`);
    if (words !== undefined) $(this).attr("placeholder", words);
  });
  // What a screen reader says, and what shows when the pointer rests on something.
  for (const name of ["alt", "title", "aria-label"]) {
    const mark = name === "aria-label" ? "data-ar-label" : "data-ar-" + name;
    $(`[${mark}]`).each(function () {
      if (language === "ar") $(this).attr(name, $(this).attr(mark));
      $(this).removeAttr(mark);
    });
  }

  // Pairs of boxes, one per language: the reader's own language comes first.
  $("[data-ar-first]").each(function () {
    const box = $(this).removeAttr("data-ar-first");
    if (language === "ar") box.insertBefore(box.prev());
  });

  // Title, description and share text.
  $("head [data-ar]").each(function () {
    const el = $(this);
    const words = el.attr("data-ar");
    if (language === "ar" && words) el.is("title") ? el.text(words) : el.attr("content", words);
    el.removeAttr("data-ar");
  });

  if (language === "ar") {
    $("a[href]").each(function () {
      const href = $(this).attr("href");
      if (isPage(href)) $(this).attr("href", arabicAddress(href));
    });
  } else {
    // The survey opens in Arabic; someone reading in English gets it in English.
    $("a[href='/uj/']").attr("href", "/uj/?lang=en");
  }

  // The language button is a real link, so Google can follow it too.
  $("#langBtn").attr({ href: twin, hreflang: other, lang: other, dir: other === "ar" ? "rtl" : "ltr" }).text(other === "ar" ? "العربية" : "English");

  // Which address Google should list, and where the other language is.
  const head = $("head");
  const both = ready.includes("en") && ready.includes("ar");
  const english = site.url + address;
  const arabic = site.url + arabicAddress(address);
  const listed = both ? site.url + own : ready.includes("ar") ? arabic : english;
  if (missing) {
    $('meta[name="robots"]').attr("content", "noindex");
    $('meta[property="og:url"]').remove();
  } else {
    const links = [`<link rel="canonical" href="${listed}">`];
    if (both) links.push(`<link rel="alternate" hreflang="en" href="${english}">`, `<link rel="alternate" hreflang="ar" href="${arabic}">`, `<link rel="alternate" hreflang="x-default" href="${english}">`);
    head.find('meta[name="robots"]').after("\n" + links.join("\n"));
    $('meta[property="og:url"]').attr("content", listed);
  }
  $('meta[property="og:locale"]').attr("content", language === "ar" ? "ar_JO" : "en_US");

  // The side-by-side text is only needed where a form can switch language without
  // losing what someone has typed.
  if (!$("form").length) $("[data-en], [data-ar]").removeAttr("data-en").removeAttr("data-ar");

  return $;
}

module.exports = { makePage, readyLanguages, plainArabic, arabicAddress };
