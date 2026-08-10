#!/usr/bin/env node
"use strict";

// ─────────────────────────────────────────────────────────────────────────────
// Patch strategy
//
// Two types of replacements:
//   • { from: "exact string", to: "..." }
//     Used for structural anchors (method names, string literals) that don't
//     depend on the minifier's variable naming.
//
//   • { fromRe: /regex/, to: "string with $1/$2…" | function(match, ...groups) }
//     Used for patterns that contain minified variable names, which change
//     between app versions. The regex captures the names, and `to` rebuilds
//     the replacement using them — surviving renames transparently.
//
// Build-variable names we depend on are extracted once per file at the top of
// each patch set (see extractMainChunkNames / extractBootstrapNames).
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("node:fs");
const path = require("node:path");

const WRAPPER_SOURCE_FILE = path.join("runtime", "frame-fix-wrapper.js");
const WRAPPER_FILE = "frame-fix-wrapper.cjs";
const LINUX_WINDOW_STYLE_SOURCE_FILE = path.join(
  "runtime",
  "linux-window-style.js",
);
const LINUX_WINDOW_STYLE_FILE = "linux-window-style.cjs";
const ENTRY_FILE = "frame-fix-entry.js";

const asarDir = process.argv[2];
if (!asarDir) {
  console.error("Usage: patch-asar.js <extracted-asar-dir>");
  process.exit(1);
}

// ── package.json ────────────────────────────────────────────────────────────
const pkgPath = path.join(asarDir, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
if (!pkg.originalMain) pkg.originalMain = pkg.main;
pkg.main = ENTRY_FILE;
pkg.desktopName = "chatgpt-desktop.desktop";

const wrapperSourcePath = path.join(__dirname, WRAPPER_SOURCE_FILE);
const linuxWindowStyleSourcePath = path.join(
  __dirname,
  LINUX_WINDOW_STYLE_SOURCE_FILE,
);
if (
  !fs.existsSync(wrapperSourcePath) ||
  !fs.existsSync(linuxWindowStyleSourcePath)
) {
  console.error(
    `Missing runtime source: ${wrapperSourcePath} or ${linuxWindowStyleSourcePath}`,
  );
  process.exit(1);
}

fs.copyFileSync(wrapperSourcePath, path.join(asarDir, WRAPPER_FILE));
fs.copyFileSync(
  linuxWindowStyleSourcePath,
  path.join(asarDir, LINUX_WINDOW_STYLE_FILE),
);
fs.writeFileSync(
  path.join(asarDir, ENTRY_FILE),
  `// ESM entry: install Linux hooks before importing the original main\nimport { createRequire } from 'node:module';\nimport * as electron from 'electron';\nconst require = createRequire(import.meta.url);\nrequire('./${WRAPPER_FILE}');\nrequire('./${LINUX_WINDOW_STYLE_FILE}').applyLinuxWindowStyle(electron);\nawait import('./${pkg.originalMain}');\n`,
);

fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

// ── Resolve main chunk (Vite stub → real bundle) ────────────────────────────
let mainPath = path.join(asarDir, pkg.originalMain);
let main = fs.readFileSync(mainPath, "utf8");
const importedChunk = main.match(/import\s+["'](\.\/main-[^"']+\.js)["'];/);
if (importedChunk) {
  mainPath = path.join(path.dirname(mainPath), importedChunk[1]);
  main = fs.readFileSync(mainPath, "utf8");
}

// ── Resolve bootstrap chunk ──────────────────────────────────────────────────
const bootstrapImport = main.match(
  /import\(["'](\.\/app-bootstrap-[^"']+\.js)["']\)/,
);
if (!bootstrapImport) {
  console.error("Could not locate app-bootstrap chunk import");
  process.exit(1);
}
const bootstrapPath = path.join(path.dirname(mainPath), bootstrapImport[1]);
let bootstrap = fs.readFileSync(bootstrapPath, "utf8");

const settingsStoreImport = bootstrap.match(
  /import Qn from "\.\/(settings-store-[^"]+\.js)";/,
);
if (!settingsStoreImport) {
  console.error("Could not locate settings-store chunk import");
  process.exit(1);
}
const settingsStorePath = path.join(
  path.dirname(bootstrapPath),
  settingsStoreImport[1],
);
let settingsStore = fs.readFileSync(settingsStorePath, "utf8");

// ── Extract build-variable names from main chunk ─────────────────────────────
// These are the minifier-assigned identifiers we must track across app updates.
function extractMainChunkNames(code) {
  const m = {};

  // Extract each name from the single electron import that contains "app as"
  m.app = (code.match(/\bapp as (\w+)[,\s]/) || [])[1];
  m.shell = (code.match(/\bshell as (\w+)[,\s]/) || [])[1];
  m.menu = (code.match(/\bMenu as (\w+)[,\s]/) || [])[1];

  // import * as HHH from "os"  (not "node:os" — different binding)
  m.os = (code.match(/import \* as (\w+) from "os"/) || [])[1];

  // import HHH, { join as ..., ... } from "node:path"  (default import, not the "import * as" binding)
  m.pathJoin = (
    code.match(/import (\w+), \{[^}]*\bjoin as \w+[^}]*\} from "node:path";/) ||
    []
  )[1];

  for (const [k, v] of Object.entries(m)) {
    if (!v) {
      console.error(`Could not extract variable name: ${k}`);
      process.exit(1);
    }
  }
  return m;
}

const N = extractMainChunkNames(main);

// ── Extract bootstrap variable names ────────────────────────────────────────
function extractBootstrapNames(code) {
  const m = {};

  // import { app as AAA, ..., BrowserWindow as BBB, ... } from "electron"
  const elMatch = code.match(/import \{[^}]+\} from "electron";/);
  if (elMatch) {
    const s = elMatch[0];
    m.app = (s.match(/\bapp as (\w+)/) || [])[1];
    m.bw = (s.match(/\bBrowserWindow as (\w+)/) || [])[1];
    m.path = null; // resolved separately
  }

  // import ..., { join as JJJ, ... } from ... (path module)
  const pathMatch = code.match(/\bpath\b[^;]*?resolve as (\w+)/);
  m.resolve = pathMatch ? pathMatch[1] : null;

  return m;
}

// ============================================================
//  MAIN CHUNK PATCHES
// ============================================================

const mainPatches = [
  // ── Platform compatibility ──────────────────────────────────────────────

  {
    name: "platform dispatcher fallback",
    // Regex: match the function that dispatches to windows/macOS lambdas and
    // throws "Unsupported platform". Captures: [1] fnName, [2] winArg,
    // [3] macArg, [4] winCheck, [5] macCheck.
    fromRe:
      /function (\w+)\(\{\n  windows: (\w+),\n  macOS: (\w+)\n\}\) \{\n  if \((\w+)\)\n    return \2\(\);\n  if \((\w+)\)\n    return \3\(\);\n  throw new Error\("Unsupported platform"\);\n\}/,
    to: 'function $1({\n  windows: $2,\n  macOS: $3\n}) {\n  if ($4 || process.platform === "linux")\n    return $2();\n  if ($5)\n    return $3();\n  throw new Error("Unsupported platform");\n}',
  },

  {
    name: "linux windows-addon stub",
    // Regex: match "const VAR = process.platform === 'win32' ? FN() : {};"
    // Captures: [1] varName (Lr), [2] loaderFn (zpa).
    fromRe: /const (\w+) = process\.platform === "win32" \? (\w+)\(\) : \{\};/,
    to(_, varName, loaderFn) {
      const app = N.app;
      const os = N.os;
      return `const ${varName} = process.platform === "win32" ? ${loaderFn}() : process.platform === "linux" ? {
  WindowsAddon: {
    initialize() {},
    setJumpListTasks() {},
    checkForUpdatesAsync: async () => void 0,
    requestMicPermission: async () => true,
    takePhoto: async () => void 0,
    takeScreenshot: async () => void 0,
    isStartupTaskActivation: () => false,
    isStartupTaskEnabled: async () => false,
    getGPUInfo: async () => ({ adapterDescription: "Linux GPU", activeVendorId: 0, activeDeviceId: 0 }),
    getLocalCacheFolderPath: () => ${app}.getPath("userData"),
    getPairableApps: async () => [],
    getPairableAppHeader: async () => void 0,
    getPairableAppContent: async () => "",
    getTextFromApp: async () => void 0,
    initializeTelemetry() {},
    getSystemID: () => ${os}.hostname(),
    getDeviceProductName: () => \`\${${os}.type()} \${${os}.release()}\`
  },
  SentryInitParameters: class { constructor(...e) { this.args = e; } },
  JumpListConfig: class { constructor(items) { this.items = items; } },
  JumpListConfigItem: class { constructor(...e) { this.args = e; } },
  PairingAppWindowID: class { constructor(windowID) { this.windowID = windowID; this.ID = windowID; } }
} : {};`;
    },
  },

  // ── macOS guards (structural — method names are stable) ─────────────────

  {
    name: "mac/linux activate handler guard",
    from: `  applyPlatformQuirks(u) {\n    Ze.on("activate", () => {\n      u.showApp();\n    }), Enr.setApplicationMenu(null);\n  }`
      .replace("Ze", N.app)
      .replace("Enr", N.menu),
    to: `  applyPlatformQuirks(u) {\n    process.platform === "darwin" && Ze.on("activate", () => {\n      u.showApp();\n    }), Enr.setApplicationMenu(null);\n  }`
      .replace("Ze", N.app)
      .replace("Enr", N.menu),
  },

  {
    name: "main window vibrancy linux guard",
    from: '  applyMainWindowStyle(u) {\n    u.setVibrancy("sidebar");\n  }',
    to: '  applyMainWindowStyle(u) {\n    process.platform === "darwin" && u.setVibrancy("sidebar");\n  }',
  },

  {
    name: "companion window vibrancy linux guard",
    from: '  applyCompanionWindowStyle(u) {\n    u.setVibrancy("hud");\n  }',
    to: '  applyCompanionWindowStyle(u) {\n    process.platform === "darwin" && u.setVibrancy("hud");\n  }',
  },

  // ── System / identity ───────────────────────────────────────────────────

  {
    name: "mac system uuid linux fallback",
    // Regex: match the function that starts with "try {" right after its
    // declaration — unique enough since it's the only platform-UUID getter.
    // Captures: [1] fnName.
    fromRe: new RegExp(
      `function (jpa)\\(\\) \\{\\n  try \\{`.replace("jpa", "\\w+"),
    ),
    to: `function $1() {\n  if (process.platform === "linux")\n    return ${N.os}.hostname();\n  try {`,
  },

  {
    name: "mac update URL linux fallback",
    // xsa = shell; the string "go/sidetron" is a stable unique anchor.
    fromRe:
      /checkForUpdates\(\) \{\n    return (\w+)\.openExternal\("https:\/\/go\/sidetron"\), Promise\.resolve\(\);\n  \}/,
    to: 'checkForUpdates() {\n    return process.platform === "linux" ? Promise.resolve() : ($1.openExternal("https://go/sidetron"), Promise.resolve());\n  }',
  },

  // ── Tray icon ────────────────────────────────────────────────────────────

  {
    name: "linux tray icon png fallback",
    // Windows tray code picks TrayDark/Light.ico; ICO may not render correctly
    // on Linux. Use the PNG asset (TrayTemplate.png) instead.
    fromRe:
      /const (\w+) = (\w+)\(\) === "dark" \? "TrayDark\.ico" : "TrayLight\.ico";\n  return (\w+)\.createFromPath\((\w+)\.join\((\w+)\(\), \1\)\);/,
    to(_, iconVar, themeFunc, nativeImg, pathMod, pathFn) {
      return `const ${iconVar} = process.platform === "linux" ? "TrayTemplate.png" : ${themeFunc}() === "dark" ? "TrayDark.ico" : "TrayLight.ico";\n  return ${nativeImg}.createFromPath(${pathMod}.join(${pathFn}(), ${iconVar}));`;
    },
  },

  // ── Native addon ────────────────────────────────────────────────────────

  {
    name: "linux initializeNativeAddon no-op",
    // Method name is stable; body is structural.
    from: "initializeNativeAddon(u, l) {\n    const y = k$e(u);\n    Ht.initialize(y, {\n      create: (m) => new Uint8Array(m)\n    }, Ze.isPackaged), Ht.setJumpListTasks(this.createJumpListTasks(l));\n  }".replace(
      /Ze/g,
      N.app,
    ),
    to: 'initializeNativeAddon(u, l) {\n    if (process.platform === "linux") return;\n    const y = k$e(u);\n    Ht.initialize(y, {\n      create: (m) => new Uint8Array(m)\n    }, Ze.isPackaged), Ht.setJumpListTasks(this.createJumpListTasks(l));\n  }'.replace(
      /Ze/g,
      N.app,
    ),
  },

  // ── Auth URL host fix ───────────────────────────────────────────────────

  {
    name: "linux wpa() host fix — return chatgpt.com instead of hostname",
    // wpa() has a Linux-specific branch that returns os.hostname() (e.g.
    // "fedora") instead of "chatgpt.com". This is used by zu() to rewrite
    // the auth callback URL host, turning chatgpt://... into
    // https://fedora/... which fails with ERR_CONNECTION_REFUSED.
    // Remove the Linux branch so all platforms use new URL(XYe()).host,
    // which returns the correct web environment host (chatgpt.com).
    fromRe:
      /if \(process\.platform === "linux"\)\n    return \w+\.hostname\(\);\n  (try \{\n    return new URL\(\w+\(\)\)\.host;)/,
    to: "$1",
  },

  // ── User data path ──────────────────────────────────────────────────────

  {
    name: "linux userData path — use standard Electron path",
    // Method name is stable; content references the extracted path.join
    // default import, Ht (native addon, stable), and Ze (app) which we
    // substitute from extracted names. Upstream now aliases the app's
    // display name via .replace("ChatGPT Classic", "ChatGPT") when building
    // the Roaming folder name; kept as a literal since it isn't minified.
    from: `getUserDataFolder() {\n    return Ze.isPackaged ? Tg.join(Ht.getLocalCacheFolderPath(), "Roaming", Ze.getName().replace("ChatGPT Classic", "ChatGPT")) : Ze.getPath("userData");\n  }`
      .replace(/Ze/g, N.app)
      .replace(/\bTg\b/g, N.pathJoin),
    to: `getUserDataFolder() {\n    if (process.platform === "linux") return Ze.getPath("userData");\n    return Ze.isPackaged ? Tg.join(Ht.getLocalCacheFolderPath(), "Roaming", Ze.getName().replace("ChatGPT Classic", "ChatGPT")) : Ze.getPath("userData");\n  }`
      .replace(/Ze/g, N.app)
      .replace(/\bTg\b/g, N.pathJoin),
  },
];

// ============================================================
//  BOOTSTRAP CHUNK PATCHES
// ============================================================

const bootstrapPatches = [
  // ── Electron 43 Linux window chrome ─────────────────────────────────────
  {
    name: "linux main window uses Electron 43 frameless rounded surface",
    fromRe:
      /(      show: !1,\n      title: \w+\.getName\(\),\n)(      width: \w+,\n      height: \w+,\n      minWidth: 360,\n      minHeight: 340,)/,
    to: '$1      ...process.platform === "linux" ? { frame: !1, roundedCorners: !0, transparent: !1 } : {},\n$2',
  },

  {
    name: "linux main window always requests custom titlebar view",
    fromRe:
      /(\w+\(this, "setupMainWindow", \((\w+)\) => \{\n\s+)this\.statsigClient\.checkGate\("chatgpt-sidetron-companion-arch"\) &&/,
    to: '$1(this.statsigClient.checkGate("chatgpt-sidetron-companion-arch") || process.platform === "linux") &&',
  },

  // ── Protocol / deep links ───────────────────────────────────────────────
  // Keep this Linux-only fix; window behavior is handled by frame-fix-wrapper.
  {
    name: "linux protocol registration with explicit argv",
    from: "  !me.isPackaged && Yr ? (me.removeAsDefaultProtocolClient(_n), me.setAsDefaultProtocolClient(_n, process.execPath, [\n    /* eng-disable PROTOCOL_HANDLER_JS_CHECK */\n    Ru.resolve(process.argv[1])\n  ])) : me.setAsDefaultProtocolClient(\n    /* eng-disable PROTOCOL_HANDLER_JS_CHECK */\n    _n\n  );",
    to: '  process.platform === "linux" ? me.setAsDefaultProtocolClient(_n, process.execPath, [Ru.resolve(process.argv[1] || "")]) : !me.isPackaged && Yr ? (me.removeAsDefaultProtocolClient(_n), me.setAsDefaultProtocolClient(_n, process.execPath, [\n    /* eng-disable PROTOCOL_HANDLER_JS_CHECK */\n    Ru.resolve(process.argv[1])\n  ])) : me.setAsDefaultProtocolClient(\n    /* eng-disable PROTOCOL_HANDLER_JS_CHECK */\n    _n\n  );',
  },

  {
    name: "linux force companion chatbar window_style",
    from: '        const o = nt("chatbar_view");\n        B.info("Loading companion windw", o), t.loadURL(o);',
    to: '        let o = nt("chatbar_view");\n        if (process.platform === "linux") {\n          try {\n            const u = new URL(o);\n            u.searchParams.set("window_style", "chatbar_view");\n            o = u.toString();\n          } catch {}\n        }\n        B.info("Loading companion windw", o), t.loadURL(o);',
  },

  {
    name: "linux companion visible in taskbar",
    from: "        t.setSkipTaskbar(!0), this.companionWindow.setWindow(t), Fn(t, Me.getConfig(), () => {",
    to: '        t.setSkipTaskbar(process.platform === "linux" ? !1 : !0), this.companionWindow.setWindow(t), Fn(t, Me.getConfig(), () => {',
  },

  {
    name: "linux companion arch config uses regular framed window",
    from: "          alwaysOnTop: !0,\n          maximizable: !1,\n          show: !1,\n          x: o.x,\n          y: o.y,\n          width: o.width,\n          height: o.height,\n          minWidth: 360,\n          minHeight: 280",
    to: '          alwaysOnTop: process.platform === "linux" ? !1 : !0,\n          frame: process.platform === "linux" ? !0 : void 0,\n          maximizable: !1,\n          show: !1,\n          x: o.x,\n          y: o.y,\n          width: o.width,\n          height: o.height,\n          minWidth: 360,\n          minHeight: 280',
  },

  {
    name: "linux companion legacy config uses regular framed window",
    from: '          alwaysOnTop: !0,\n          frame: !1,\n          maximizable: !1,\n          backgroundMaterial: "mica",',
    to: '          alwaysOnTop: process.platform === "linux" ? !1 : !0,\n          frame: process.platform === "linux" ? !0 : !1,\n          maximizable: !1,\n          backgroundMaterial: "mica",',
  },

  {
    name: "linux global shortcut remap at registration",
    from: 'const da = [\n  "Option+Space"\n  // On Windows, brings up the "Move" menu\n], ii = /* @__PURE__ */ new Map();',
    to: 'function GptLinuxShortcut(e) {\n  if (process.platform !== "linux" || typeof e !== "string") return e;\n  const t = e.replace(/Control/g, "Ctrl").replace(/Option/g, "Alt");\n  const n = t.replace(/\\s+/g, "").toLowerCase();\n  return n === "alt+space" || n === "ctrl+alt+space" ? "Ctrl+Alt+Space" : t;\n}\nconst da = [\n  process.platform === "linux" ? "Ctrl+Alt+Space" : "Option+Space"\n  // On Windows, brings up the "Move" menu\n], ii = /* @__PURE__ */ new Map();',
  },

  {
    name: "linux global shortcut remap on unregister",
    from: 'function Qc(e, t) {\n  if (e === "") {',
    to: 'function Qc(e, t) {\n  e = GptLinuxShortcut(e);\n  if (e === "") {',
  },

  {
    name: "linux global shortcut remap on register",
    from: 'function fa(e, t, n) {\n  if (e === "") {',
    to: 'function fa(e, t, n) {\n  e = GptLinuxShortcut(e);\n  console.log("[Linux Shortcut] registering " + t + ": " + e);\n  if (e === "") {',
  },

  {
    name: "linux global shortcut registration result log",
    from: "  qt.register(e, () => n(e)) ? B.info(`Sidetron Shortcuts: ${t} registered for ${e}`) : B.warn(`Sidetron Shortcuts: ${t} failed to register for ${e}`);",
    to: '  const gptLinuxRegistered = qt.register(e, () => n(e));\n  console.log("[Linux Shortcut] register result " + t + ": " + e + " => " + gptLinuxRegistered);\n  gptLinuxRegistered ? B.info(`Sidetron Shortcuts: ${t} registered for ${e}`) : B.warn(`Sidetron Shortcuts: ${t} failed to register for ${e}`);',
  },
];
const settingsStorePatches = [
  {
    name: "linux default companion shortcut uses Ctrl+Alt+Space",
    from: 'companionWindowShortcut: "Option+Space"',
    to: 'companionWindowShortcut: process.platform === "linux" ? "Ctrl+Alt+Space" : "Option+Space"',
  },
];

// ============================================================
//  ENGINE
// ============================================================

function applyReplacements(filePath, source, patches) {
  for (const p of patches) {
    if (p.fromRe) {
      // ── Regex-based replacement ────────────────────────────────────────
      if (!p.fromRe.test(source)) {
        console.error(
          `Patch regex not found in ${path.basename(filePath)}: ${p.name}`,
        );
        process.exit(1);
      }
      source = source.replace(p.fromRe, p.to);
    } else {
      // ── Exact-string replacement ───────────────────────────────────────
      if (!source.includes(p.from)) {
        console.error(
          `Patch anchor not found in ${path.basename(filePath)}: ${p.name}`,
        );
        process.exit(1);
      }
      source = source.replace(p.from, p.to);
    }
    console.log(`  Applied: ${p.name}`);
  }
  fs.writeFileSync(filePath, source);
  console.log(`Patched  ${path.relative(asarDir, filePath)}`);
}

console.log("\n── Main chunk ──────────────────────────────────────");
applyReplacements(mainPath, main, mainPatches);

console.log("\n── Bootstrap chunk ─────────────────────────────────");
applyReplacements(bootstrapPath, bootstrap, bootstrapPatches);

console.log("\n── Settings chunk ──────────────────────────────────");
applyReplacements(settingsStorePath, settingsStore, settingsStorePatches);
