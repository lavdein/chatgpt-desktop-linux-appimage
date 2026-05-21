#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const { URL, URLSearchParams } = require("node:url");

const DEFAULT_STORE_URL = "https://apps.microsoft.com/detail/9nt1r1c2hh7j";
const DEFAULT_RING = "Retail";
const DEFAULT_LANG = "en";
const RG_API_URL = "https://store.rg-adguard.net/api/GetFiles";
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120 Safari/537.36";

function usage() {
  console.log(`Usage: node scripts/download/msixbundle.js [options]

Download the latest ChatGPT Desktop MSIX bundle from Microsoft Store links
resolved through store.rg-adguard.net.

Options:
  --output-dir DIR      Directory to save the MSIX bundle into
  --store-url URL       Microsoft Store URL (default: ${DEFAULT_STORE_URL})
  --product-id ID       Microsoft Store ProductId (alternative to --store-url)
  --ring RING           Store ring: Retail, RP, WIS, WIF (default: ${DEFAULT_RING})
  --lang LANG           Store language (default: ${DEFAULT_LANG})
  -h, --help            Show this help
`);
}

function parseArgs(argv) {
  const args = {
    outputDir: null,
    storeUrl: DEFAULT_STORE_URL,
    productId: null,
    ring: DEFAULT_RING,
    lang: DEFAULT_LANG,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[i];
    };

    switch (arg) {
      case "--output-dir":
        args.outputDir = next();
        break;
      case "--store-url":
        args.storeUrl = next();
        break;
      case "--product-id":
        args.productId = next();
        break;
      case "--ring":
        args.ring = next();
        break;
      case "--lang":
        args.lang = next();
        break;
      case "-h":
      case "--help":
        usage();
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!args.outputDir) throw new Error("--output-dir is required");
  return args;
}

function request(url, options = {}, body = null, redirects = 0) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === "http:" ? http : https;
    const req = transport.request(
      target,
      {
        method: options.method || "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          ...options.headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const location = res.headers.location;
          if (
            location &&
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            redirects < 10
          ) {
            const nextUrl = new URL(location, target).toString();
            request(nextUrl, options, body, redirects + 1).then(
              resolve,
              reject,
            );
            return;
          }

          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
            url: target.toString(),
          });
        });
      },
    );

    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

function decodeHtml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function stripTags(value) {
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractLinks(html) {
  const links = [];
  const re = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = re.exec(html))) {
    links.push({
      href: decodeHtml(match[1]),
      text: decodeHtml(stripTags(match[2])),
    });
  }
  return links;
}

function scoreLink(link) {
  const lower = decodeURIComponent(`${link.text} ${link.href}`).toLowerCase();
  let score = 0;
  if (lower.includes("openai.chatgpt-desktop")) score += 1000;
  if (lower.includes(".msixbundle")) score += 500;
  if (lower.includes("_neutral_")) score += 200;
  if (lower.includes("_x64_")) score += 100;
  if (lower.includes("_arm64_")) score -= 50;
  if (lower.includes(".blockmap")) score -= 1000;
  if (lower.includes(".eappx") || lower.includes(".emsix")) score -= 500;
  return score;
}

function chooseBundleLink(links, html) {
  const packageLinks = links.filter((link) => {
    const lower = decodeURIComponent(`${link.text} ${link.href}`).toLowerCase();
    return (
      /\.(appx|appxbundle|msix|msixbundle)(\s|\?|$)/.test(lower) &&
      !lower.includes(".blockmap")
    );
  });

  packageLinks.sort((a, b) => scoreLink(b) - scoreLink(a));
  const selected = packageLinks[0];
  if (!selected) {
    const snippet = html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
    throw new Error(
      "rg-adguard response did not contain MSIX/AppX download links" +
        (snippet ? `; response starts with: ${snippet}` : ""),
    );
  }
  return selected;
}

function filenameFromHeaders(headers, fallbackUrl, preferredName = null) {
  if (preferredName) return preferredName;
  const cd = headers["content-disposition"] || "";
  const utf = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf) return decodeURIComponent(utf[1].trim().replace(/^"|"$/g, ""));
  const plain = cd.match(/filename=([^;]+)/i);
  if (plain) return plain[1].trim().replace(/^"|"$/g, "");

  const pathname = new URL(fallbackUrl).pathname;
  const base = path.basename(pathname);
  return decodeURIComponent(base || "ChatGPT.msixbundle");
}

async function resolveDownloadLink(args) {
  const params = new URLSearchParams();
  if (args.productId) {
    params.set("type", "ProductId");
    params.set("url", args.productId);
  } else {
    params.set("type", "url");
    params.set("url", args.storeUrl);
  }
  params.set("ring", args.ring);
  params.set("lang", args.lang);

  const res = await request(
    RG_API_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://store.rg-adguard.net",
        Referer: "https://store.rg-adguard.net/",
      },
    },
    params.toString(),
  );

  const html = res.body.toString("utf8");
  if (res.statusCode !== 200) {
    throw new Error(`rg-adguard returned HTTP ${res.statusCode}`);
  }
  if (/Just a moment|cf_chl|Enable JavaScript and cookies/i.test(html)) {
    throw new Error(
      "rg-adguard returned a Cloudflare challenge instead of links. " +
        "Open https://store.rg-adguard.net/ in a browser or retry later; " +
        "the build cannot solve interactive anti-bot challenges.",
    );
  }

  return chooseBundleLink(extractLinks(html), html);
}

async function downloadFile(link, outputDir) {
  const url = typeof link === "string" ? link : link.href;
  const preferredName = typeof link === "string" ? null : link.text;
  fs.mkdirSync(outputDir, { recursive: true });
  const res = await request(url, {
    headers: {
      Referer: "https://store.rg-adguard.net/",
      Accept: "application/octet-stream,*/*",
    },
  });

  if (res.statusCode !== 200) {
    throw new Error(`download returned HTTP ${res.statusCode}`);
  }

  const filename = filenameFromHeaders(res.headers, url, preferredName);
  const outputPath = path.join(outputDir, filename);
  fs.writeFileSync(outputPath, res.body);
  return outputPath;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  console.error("==> Resolving latest ChatGPT MSIX bundle URL");
  const link = await resolveDownloadLink(args);
  console.error(
    `==> Downloading ${decodeURIComponent(link.text || link.href)}`,
  );
  const file = await downloadFile(link, args.outputDir);
  console.log(file);
}

main().catch((err) => {
  console.error(`download-msixbundle: ${err.message}`);
  process.exit(1);
});
