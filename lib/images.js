// Pictures: makes every photo light enough for a phone, without anyone having to
// resize anything before uploading it at /admin.
//
//  - each photo gets smaller copies, and the browser picks the one that fits
//  - each picture gets its width and height, so the text doesn't jump while it loads
//  - each article's cover is cropped to the shape WhatsApp and LinkedIn show
//
// The resizing is done by "sharp". If it can't be installed one day, the site still
// builds and simply shows the original photos.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

let sharp = null;
try {
  sharp = require("sharp");
} catch (e) {
  console.warn("[pictures] sharp is not available, so the original photos are used as they are.");
}

const SOURCE = "src";
const CACHE = ".cache/pictures";
const WIDTHS = [480, 720, 960, 1200, 1600];

// How wide a picture is shown, by the place it is in.
const SIZES = {
  card: "(max-width: 760px) 92vw, 52vw",
  half: "(max-width: 820px) 100vw, 54vw",
  pair: "(max-width: 760px) 92vw, 44vw",
  article: "(max-width: 820px) 92vw, 740px",
  cover: "(max-width: 1320px) 100vw, 1200px",
  slide: "(max-width: 780px) 80vw, 660px",
  field: "(max-width: 820px) 60vw, 420px",
  band: "100vw",
};

const files = new Map(); // picture address -> what we know about it

function describe(address) {
  if (files.has(address)) return files.get(address);
  let info = null;
  try {
    const file = path.join(SOURCE, decodeURIComponent(address.split(/[?#]/)[0]));
    const bytes = fs.readFileSync(file);
    const size = measure(bytes);
    if (size) info = { file, bytes, ...size, hash: crypto.createHash("sha1").update(bytes).digest("hex").slice(0, 12) };
  } catch (e) {
    info = null;
  }
  files.set(address, info);
  return info;
}

// Width and height, read from the first bytes of the file.
function measure(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { type: "png", width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") return { type: "webp", width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === "VP8L") {
      const n = b.readUInt32LE(21);
      return { type: "webp", width: 1 + (n & 0x3fff), height: 1 + ((n >> 14) & 0x3fff) };
    }
    if (kind === "VP8 ") return { type: "webp", width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let turned = false;
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const mark = b[i + 1];
      if (mark === 0xff) {
        i++;
        continue;
      }
      const length = b.readUInt16BE(i + 2);
      if (mark === 0xe1 && b.toString("ascii", i + 4, i + 8) === "Exif") turned = isTurned(b.subarray(i + 10, i + 2 + length));
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
        const height = b.readUInt16BE(i + 5);
        const width = b.readUInt16BE(i + 7);
        return turned ? { type: "jpg", width: height, height: width } : { type: "jpg", width, height };
      }
      i += 2 + length;
    }
  }
  return null;
}

// A phone photo taken upright is often stored lying down, with a note to turn it.
function isTurned(t) {
  try {
    const little = t.toString("ascii", 0, 2) === "II";
    const u16 = (o) => (little ? t.readUInt16LE(o) : t.readUInt16BE(o));
    const u32 = (o) => (little ? t.readUInt32LE(o) : t.readUInt32BE(o));
    const start = u32(4);
    for (let i = 0; i < u16(start); i++) if (u16(start + 2 + i * 12) === 0x0112) return u16(start + 2 + i * 12 + 8) >= 5;
  } catch (e) {
    /* no usable note */
  }
  return false;
}

// Makes one smaller copy (or finds it already made) and puts it in the built site.
async function copyAt(info, name, output, draw) {
  const kept = path.join(CACHE, name);
  if (!fs.existsSync(kept)) {
    fs.mkdirSync(CACHE, { recursive: true });
    const made = await draw(sharp(info.bytes).rotate().toColourspace("srgb")).toBuffer();
    fs.writeFileSync(kept + ".part", made);
    fs.renameSync(kept + ".part", kept);
  }
  const target = path.join(output, "i", name);
  if (!fs.existsSync(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(kept, target);
  }
  return { address: "/i/" + name, bytes: fs.statSync(kept).size };
}

function place($, img) {
  const named = img.attr("data-place");
  if (named) return named;
  if (img.closest(".slide-viewer").length) return "slide";
  if (img.closest(".prose").length) return "article";
  return "";
}

// Goes through one finished page.
async function lightenPictures($, output) {
  for (const node of $("img[src^='/']").toArray()) {
    const img = $(node);
    const src = img.attr("src");
    const info = describe(src);
    const where = place($, img);
    img.removeAttr("data-place");
    if (!info) continue;
    if (!img.attr("width") && !img.attr("height")) img.attr("width", String(info.width)).attr("height", String(info.height));
    if (img.closest(".prose, .slide-viewer").length) {
      if (!img.attr("loading")) img.attr("loading", "lazy");
      img.attr("decoding", "async");
    }
    if (!sharp || !where || info.type === "png" || info.bytes.length < 45000) continue;
    const copies = [];
    try {
      for (const width of WIDTHS.filter((w) => w < info.width * 0.95)) {
        const copy = await copyAt(info, `${info.hash}-${width}.jpg`, output, (p) => p.resize({ width }).jpeg({ quality: 74, mozjpeg: true }));
        if (copy.bytes < info.bytes.length) copies.push(`${copy.address} ${width}w`);
      }
    } catch (e) {
      console.warn(`[pictures] ${src}: ${e.message}. Using the original.`);
      continue;
    }
    if (!copies.length) continue;
    if (info.width <= 1700) copies.push(`${encodeURI(decodeURI(src))} ${info.width}w`);
    const lazy = img.attr("loading") === "lazy";
    img.attr("srcset", copies.join(", ")).attr("sizes", (lazy ? "auto, " : "") + (SIZES[where] || SIZES.article));
  }
}

// The picture shown when an article's link is shared: its cover, 1200 by 630.
async function sharePicture(address, output) {
  const info = describe(address);
  if (!info) return null;
  if (!sharp) return { address, width: info.width, height: info.height };
  try {
    const made = await copyAt(info, `${info.hash}-share.jpg`, output, (p) => p.resize({ width: 1200, height: 630, fit: "cover" }).flatten({ background: "#ffffff" }).jpeg({ quality: 80, mozjpeg: true }));
    return { address: made.address, width: 1200, height: 630 };
  } catch (e) {
    console.warn(`[pictures] ${address}: ${e.message}. Using the original.`);
    return { address, width: info.width, height: info.height };
  }
}

module.exports = { lightenPictures, sharePicture, describe };
