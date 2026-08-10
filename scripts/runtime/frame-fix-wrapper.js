// Inject frame fix before main app loads
const Module = require("module");
const path = require("path");
const {
  detectLinuxDesktop,
  installLinuxWindowStyle,
} = require("./linux-window-style.cjs");
const originalRequire = Module.prototype.require;

console.log("[Frame Fix] Wrapper loaded");

// Fix process.resourcesPath to match the actual location of app.asar.
// AppImage builds already point at the right resources dir, but deriving from
// __dirname (the asar root) keeps the wrapper robust when Electron resolves
// resources relative to its own binary instead of the packaged app.
const derivedResourcesPath = path.dirname(__dirname);
if (derivedResourcesPath !== process.resourcesPath) {
  console.log("[Frame Fix] Correcting process.resourcesPath");
  console.log("[Frame Fix]   Was:", process.resourcesPath);
  console.log("[Frame Fix]   Now:", derivedResourcesPath);
  process.resourcesPath = derivedResourcesPath;
}

// Menu bar visibility mode, controlled by CHATGPT_MENU_BAR env var:
//   'auto'    - hidden by default, Alt toggles visibility (current default)
//   'visible' - always visible, Alt does not toggle (stable layout)
//   'hidden'  - always hidden, Alt does not toggle
// Also accepts boolean-style aliases: 1/true/yes/on -> visible, 0/false/no/off -> hidden
const VALID_MENU_BAR_MODES = ["auto", "visible", "hidden"];
const MENU_BAR_ALIASES = {
  1: "visible",
  true: "visible",
  yes: "visible",
  on: "visible",
  0: "hidden",
  false: "hidden",
  no: "hidden",
  off: "hidden",
};
const rawMenuBarMode = (process.env.CHATGPT_MENU_BAR || "auto").toLowerCase();
const resolvedMode = MENU_BAR_ALIASES[rawMenuBarMode] || rawMenuBarMode;
const MENU_BAR_MODE = VALID_MENU_BAR_MODES.includes(resolvedMode)
  ? resolvedMode
  : "auto";
if (resolvedMode !== rawMenuBarMode) {
  console.log(
    `[Frame Fix] CHATGPT_MENU_BAR '${process.env.CHATGPT_MENU_BAR}' resolved to '${resolvedMode}'`,
  );
} else if (resolvedMode !== MENU_BAR_MODE) {
  console.warn(
    `[Frame Fix] Unknown CHATGPT_MENU_BAR value '${process.env.CHATGPT_MENU_BAR}', falling back to 'auto'. Valid: ${VALID_MENU_BAR_MODES.join(", ")}, or 0/1/true/false/yes/no/on/off`,
  );
}
console.log(`[Frame Fix] Menu bar mode: ${MENU_BAR_MODE}`);

const LINUX_DESKTOP = detectLinuxDesktop();
console.log(
  `[Frame Fix] Titlebar style: frameless (de=${LINUX_DESKTOP.desktop}, backend=${LINUX_DESKTOP.backend})`,
);

// Optional close-to-tray mode. Keep it off by default on Linux so closing
// the window actually terminates the AppImage process instead of leaving an
// invisible Electron instance mounted under /tmp/.mount_*.
// Set CHATGPT_CLOSE_TO_TRAY=1 to keep the app alive in tray after close.
const CLOSE_TO_TRAY =
  process.platform === "linux" && process.env.CHATGPT_CLOSE_TO_TRAY === "1";
console.log(`[Frame Fix] Close-to-tray: ${CLOSE_TO_TRAY ? "on" : "off"}`);

// Identify the main window independently of minified upstream symbols. The main
// BrowserWindow is the only top-level window configured with both an app title
// and a minimum size. Other windows retain their existing framed/frameless mode.
function isMainWindow(options) {
  return Boolean(
    options &&
      !("parent" in options) &&
      typeof options.title === "string" &&
      options.title.length > 0 &&
      Number.isFinite(options.minWidth) &&
      Number.isFinite(options.minHeight),
  );
}

// Detect if a non-main window intends to be frameless (Quick Entry/About).
// Window kinds — see build-reference/app-extracted/.vite/build/index.js:
//   Quick Entry:    titleBarStyle:"hidden",      frame:false  (caught early)
//   About:          titleBarStyle:"hiddenInset", no minWidth, no parent
//   Main:           titleBarStyle:"hidden",      minWidth:600
//   Hardware Buddy: titleBarStyle:"hiddenInset", parent set (child modal — keep frame)
// minWidth excludes Main; the `parent` key excludes Hardware Buddy. About
// went from "" to "hiddenInset" upstream, so the test matches either.
function isPopupWindow(options) {
  if (!options) return false;
  if (options.frame === false) return true;
  if ("parent" in options) return false;
  if (
    (options.titleBarStyle === "" || options.titleBarStyle === "hiddenInset") &&
    !options.minWidth
  )
    return true;
  return false;
}

// autoUpdater no-op: every property access returns a chainable function
// so `.on(...).once(...).setFeedURL(...).checkForUpdates()` is harmless.
// `getFeedURL` returns '' so any code that inspects the URL gets a
// well-typed empty string rather than undefined. `then`/`catch`/`finally`
// and `Symbol.toPrimitive`/`Symbol.iterator` resolve to `undefined` so the
// Proxy is not mistaken for a thenable (which would call chainNoop as
// `then(resolve, reject)` and never resolve — silent await hang) or
// asked to coerce to a primitive. Writes land on the target but are
// shadowed by the get-trap. Defined once and reused across all
// require('electron') calls. Linux-only; macOS/Windows still see the
// real autoUpdater. See #567.
const autoUpdaterNoop = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === "getFeedURL") return () => "";
      if (
        prop === "then" ||
        prop === "catch" ||
        prop === "finally" ||
        prop === Symbol.toPrimitive ||
        prop === Symbol.iterator
      ) {
        return undefined;
      }
      return function chainNoop() {
        return autoUpdaterNoop;
      };
    },
  },
);

function remapCompanionShortcut(accelerator) {
  if (process.platform !== "linux" || typeof accelerator !== "string") {
    return accelerator;
  }
  const normalized = accelerator.replace(/\s+/g, "").toLowerCase();
  if (normalized === "option+space" || normalized === "alt+space") {
    return "Ctrl+Alt+Space";
  }
  return accelerator;
}

// Build the patched BrowserWindow class and Menu interceptor once,
// on first require('electron'), then reuse via Proxy on every access.
let PatchedBrowserWindow = null;
let patchedSetApplicationMenu = null;
let electronModule = null;

Module.prototype.require = function (id) {
  const result = originalRequire.apply(this, arguments);

  if (id === "electron") {
    // Build patches once from the real electron module
    if (!PatchedBrowserWindow) {
      electronModule = result;
      const OriginalBrowserWindow = result.BrowserWindow;
      const OriginalMenu = result.Menu;

      PatchedBrowserWindow = class BrowserWindowWithLinuxChrome extends (
        OriginalBrowserWindow
      ) {
        constructor(options) {
          console.log("[Frame Fix] BrowserWindow constructor called");
          let popup = false;
          let mainWindow = false;
          if (process.platform === "linux") {
            options = options || {};
            const originalFrame = options.frame;
            mainWindow = isMainWindow(options);
            popup = !mainWindow && isPopupWindow(options);

            if (mainWindow) {
              // Electron 43 clips the real Linux CSD surface and primary web
              // contents to 8px rounded corners. Keep the window opaque so no
              // transparent-window mask or square backing surface is involved.
              options.frame = false;
              options.roundedCorners = true;
              options.transparent = false;
              options.backgroundColor ||= result.nativeTheme.shouldUseDarkColors
                ? "#212121"
                : "#ffffff";
              options.autoHideMenuBar = MENU_BAR_MODE === "auto";
              delete options.titleBarStyle;
              delete options.titleBarOverlay;
              console.log(
                `[Frame Fix] Main window frame changed from ${originalFrame} to frameless`,
              );
            } else if (popup) {
              // Popup/Quick Entry windows: keep frameless for proper UX
              options.frame = false;
              // Remove macOS-specific titlebar options that don't apply on Linux
              delete options.titleBarStyle;
              delete options.titleBarOverlay;
              console.log("[Frame Fix] Popup detected, keeping frameless");
            } else {
              // Keep regular secondary windows system-decorated, matching the
              // existing Linux behavior for payment/companion/modal windows.
              options.frame = true;
              // Menu bar behavior depends on CHATGPT_MENU_BAR mode:
              // 'auto' (default): hidden, Alt toggles
              // 'visible'/'hidden': no Alt toggle
              options.autoHideMenuBar = MENU_BAR_MODE === "auto";
              delete options.titleBarStyle;
              delete options.titleBarOverlay;
              console.log(
                `[Frame Fix] Secondary window frame changed from ${originalFrame} to true`,
              );
            }
          }
          super(options);

          if (process.platform === "linux") {
            if (popup) {
              const snapshot = {
                frame: options.frame,
                alwaysOnTop: options.alwaysOnTop,
                transparent: options.transparent,
                titleBarStyle: options.titleBarStyle,
                titleBarOverlay: options.titleBarOverlay,
                width: options.width,
                height: options.height,
                minWidth: options.minWidth,
                minHeight: options.minHeight,
              };
              console.log(
                "[Frame Fix][Popup] constructor options:",
                JSON.stringify(snapshot),
              );
              this.webContents.on(
                "did-start-navigation",
                (_evt, url, _isInPlace, isMainFrame) => {
                  if (isMainFrame) {
                    console.log(
                      `[Frame Fix][Popup] did-start-navigation: ${url}`,
                    );
                  }
                },
              );
              this.webContents.on(
                "did-fail-load",
                (_evt, code, desc, validatedURL, isMainFrame) => {
                  if (isMainFrame) {
                    console.warn(
                      `[Frame Fix][Popup] did-fail-load: code=${code} desc=${desc} url=${validatedURL}`,
                    );
                  }
                },
              );
              this.webContents.on("did-finish-load", () => {
                try {
                  const current = this.webContents.getURL();
                  console.log(`[Frame Fix][Popup] did-finish-load: ${current}`);
                } catch {}
              });
            }
            // Hide menu bar after window creation (unless user wants it visible)
            if (MENU_BAR_MODE !== "visible") {
              this.setMenuBarVisibility(false);
            }

            // Quit on Ctrl+Q, but only when ChatGPT has keyboard focus.
            // Replaces a prior globalShortcut registration that grabbed
            // the key system-wide and, on non-QWERTY layouts (e.g.
            // AZERTY), swallowed other shortcuts like Ctrl+A because
            // Electron matches globals by physical keycode. Fixes: #399
            this.webContents.on("before-input-event", (event, input) => {
              if (input.type !== "keyDown") return;
              if (!input.control) return;
              if (input.alt || input.shift || input.meta) return;
              if (input.key !== "q" && input.key !== "Q") return;
              event.preventDefault();
              electronModule.app.quit();
            });

            // In 'hidden' mode, suppress Alt toggle by re-hiding
            // on every show event. In 'auto' mode, let
            // autoHideMenuBar handle the toggle natively.
            if (MENU_BAR_MODE === "hidden") {
              this.on("show", () => {
                this.setMenuBarVisibility(false);
              });
            }

            if (mainWindow) {
              installLinuxWindowStyle(this, LINUX_DESKTOP);
            }

            if (!popup) {
              // Close-to-tray: intercept close on main windows and hide
              // instead. app.on('before-quit') below sets the flag when
              // the user picks an explicit quit path, so real quits still
              // let the window actually close. Popups (Quick Entry,
              // About) already dismiss via hide() in the upstream code;
              // they never see close events, so they're unaffected.
              // Fixes: #448
              if (CLOSE_TO_TRAY) {
                this.on("close", (e) => {
                  if (
                    !result.app._quittingIntentionally &&
                    !this.isDestroyed()
                  ) {
                    e.preventDefault();
                    this.hide();
                  }
                });
              }

              // Directly set child view bounds to match content size.
              // This bypasses Chromium's stale LayoutManagerBase cache
              // (only invalidated via _NET_WM_STATE atom changes, which
              // KWin corner-snap/quick-tile never sets). Instead of
              // monkey-patching getContentBounds() (which causes drag
              // resize jitter at ~60Hz), we only act on discrete state
              // changes. Fixes: #239
              const fixChildBounds = () => {
                if (this.isDestroyed()) return false;
                const children = this.contentView?.children;
                if (!children?.length) return false;
                const [cw, ch] = this.getContentSize();
                if (cw <= 0 || ch <= 0) return false;
                const cur = children[0].getBounds();
                if (cur.width !== cw || cur.height !== ch) {
                  children[0].setBounds({ x: 0, y: 0, width: cw, height: ch });
                  return true;
                }
                return false;
              };

              // Geometry settles in stages after state changes.
              // Three passes at 0/16/150ms cover immediate, next-frame,
              // and compositor-animation-complete timing.
              const fixAfterStateChange = () => {
                fixChildBounds();
                setTimeout(fixChildBounds, 16);
                setTimeout(fixChildBounds, 150);
              };

              // Suppresses resize/moved→fixAfterStateChange cascade
              // during jiggle. Without this, each setSize triggers the
              // resize handler, creating 6+ unnecessary timer callbacks.
              let jiggling = false;

              // Track interactive (user-drag) resizing. will-resize
              // only fires for user-initiated drags, not programmatic
              // setSize() or WM-initiated resizes. On Wayland compositors
              // where will-resize may not fire, the guard stays false —
              // safe because jiggle only triggers from armed pairs.
              let userResizing = false;
              let userResizeTimer = null;
              this.on("will-resize", () => {
                userResizing = true;
                if (userResizeTimer) clearTimeout(userResizeTimer);
                userResizeTimer = setTimeout(() => {
                  userResizing = false;
                }, 300);
              });

              // Debounced 1px jiggle for workspace switches where tile
              // size is unchanged (bounds match but compositor cache is
              // stale). Only called from armed-pair handlers, never
              // from resize/maximize. Same pattern as ready-to-show
              // but debounced and guarded.
              // INVARIANT: debounce (100ms) must exceed jiggle duration
              // (50ms) to prevent overlapping jiggles on rapid workspace
              // switching. Do not reduce debounce below jiggle timeout.
              let jiggleTimer = null;
              const jiggleIfStale = () => {
                if (jiggleTimer) clearTimeout(jiggleTimer);
                jiggleTimer = setTimeout(() => {
                  jiggleTimer = null;
                  if (this.isDestroyed() || userResizing) return;
                  if (!fixChildBounds()) {
                    jiggling = true;
                    const [w, h] = this.getSize();
                    this.setSize(w + 1, h);
                    setTimeout(() => {
                      if (!this.isDestroyed()) {
                        this.setSize(w, h);
                        fixChildBounds();
                      }
                      jiggling = false;
                    }, 50);
                  }
                }, 100);
              };

              for (const evt of [
                "maximize",
                "unmaximize",
                "enter-full-screen",
                "leave-full-screen",
              ]) {
                this.on(evt, fixAfterStateChange);
              }

              // KWin corner-snap/quick-tile emits 'moved' but not
              // 'maximize'/'unmaximize'. Guard with a size-change check
              // so normal window drags (position-only) are ignored.
              let lastSize = [0, 0];
              this.on("moved", () => {
                if (this.isDestroyed() || jiggling) return;
                const [w, h] = this.getSize();
                if (w !== lastSize[0] || h !== lastSize[1]) {
                  lastSize = [w, h];
                  fixAfterStateChange();
                }
              });

              // Tiling WMs (Hyprland, i3, sway) emit 'resize' on
              // workspace switches with stale getContentBounds()
              // cache. The size-change guard in fixChildBounds()
              // prevents unnecessary work during drag resize.
              // Fixes: #323
              this.on("resize", () => {
                if (!jiggling) fixAfterStateChange();
              });

              // ready-to-show fires once per window lifecycle
              this.once("ready-to-show", () => {
                if (MENU_BAR_MODE !== "visible") {
                  this.setMenuBarVisibility(false);
                }
                // One-time jiggle for initial layout. Fixes: #84
                const [w, h] = this.getSize();
                this.setSize(w + 1, h + 1);
                setTimeout(() => {
                  if (this.isDestroyed()) return;
                  this.setSize(w, h);
                  fixAfterStateChange();
                }, 50);
              });

              // Tiling WMs signal workspace switches via blur/focus
              // (Hyprland) or hide/show pairs. Jiggle only fires
              // when fixChildBounds() finds no mismatch (stale
              // compositor cache on same-size workspace switch).
              // Fixes: #323
              const armPair = (armEvt, fireEvt) => {
                let armed = false;
                this.on(armEvt, () => {
                  armed = true;
                });
                this.on(fireEvt, () => {
                  if (armed) {
                    armed = false;
                    jiggleIfStale();
                  }
                });
              };

              this.on("focus", () => {
                this.flashFrame(false); // Fixes: #149
              });
              armPair("blur", "focus");
              armPair("hide", "show");
            }

            console.log("[Frame Fix] Linux patches applied");
          }
        }
      };

      // Copy static methods and properties from original
      for (const key of Object.getOwnPropertyNames(OriginalBrowserWindow)) {
        if (key !== "prototype" && key !== "length" && key !== "name") {
          try {
            const descriptor = Object.getOwnPropertyDescriptor(
              OriginalBrowserWindow,
              key,
            );
            if (descriptor) {
              Object.defineProperty(PatchedBrowserWindow, key, descriptor);
            }
          } catch (e) {
            // Ignore errors for non-configurable properties
          }
        }
      }

      // Intercept Menu.setApplicationMenu to hide menu bar on Linux.
      // In 'hidden' mode, force-hide after every menu update.
      // In 'auto' mode, only hide initially (autoHideMenuBar handles
      // Alt toggle — re-hiding here would break that). Fixes: #321
      const originalSetAppMenu =
        OriginalMenu.setApplicationMenu.bind(OriginalMenu);
      patchedSetApplicationMenu = function (menu) {
        console.log("[Frame Fix] Intercepting setApplicationMenu");
        originalSetAppMenu(menu);
        if (process.platform === "linux" && MENU_BAR_MODE === "hidden") {
          for (const win of PatchedBrowserWindow.getAllWindows()) {
            if (win.isDestroyed()) continue;
            win.setMenuBarVisibility(false);
          }
          console.log("[Frame Fix] Menu bar hidden on all windows");
        }
      };

      // Arm the close-to-tray flag on every real quit path
      // (app.quit() from Ctrl+Q, tray Quit, cmd+Q, SIGTERM). The
      // BrowserWindow close handler above checks this flag to
      // decide whether to hide or actually close. Harmless when
      // CLOSE_TO_TRAY is off (the close handler is never attached).
      if (CLOSE_TO_TRAY) {
        result.app.on("before-quit", () => {
          result.app._quittingIntentionally = true;
        });
      }

      // Global Ctrl+Q.
      //
      // The Ctrl+Q handler is replicated here from the per-window setup above
      // because before-input-event only fires on the webContents that has
      // keyboard focus. The BrowserView has its own webContents that takes
      // focus over the main window, so a handler on the main window alone never
      // sees keypresses when the BrowserView is focused (the typical case).
      // Adding it to every webContents covers main + BrowserView + popups.
      // Linux-only because the per-window handler above is Linux-only.
      if (process.platform === "linux") {
        result.app.on("web-contents-created", (_evt, wc) => {
          wc.on("before-input-event", (event, input) => {
            if (input.type !== "keyDown") return;
            if (!input.control) return;
            if (input.alt || input.shift || input.meta) return;
            if (input.key !== "q" && input.key !== "Q") return;
            event.preventDefault();
            result.app.quit();
          });
        });
      }

      // Route app.{get,set}LoginItemSettings through XDG Autostart on Linux.
      // Electron's openAtLogin is a no-op on Linux (electron/electron#15198),
      // which both prevents the app's "Run on startup" toggle from
      // persisting and makes isStartupOnLoginEnabled() return undefined
      // (the app's IPC handler then fails boolean validation). Writing
      // $XDG_CONFIG_HOME/autostart/chatgpt-desktop.desktop is honoured by
      // every mainstream DE (GNOME/KDE/XFCE/Cinnamon/MATE/LXQt).
      if (process.platform === "linux") {
        const fs = require("fs");
        const os = require("os");

        // XDG Base Directory Spec §3: autostart lives under $XDG_CONFIG_HOME/autostart,
        // falling back to ~/.config/autostart only when the env var is unset or empty.
        // Home-manager / dotfile setups relocate this; writing unconditionally to
        // ~/.config would drop the entry in the wrong place for those users.
        const xdgConfigHome =
          process.env.XDG_CONFIG_HOME && process.env.XDG_CONFIG_HOME.trim()
            ? process.env.XDG_CONFIG_HOME
            : path.join(os.homedir(), ".config");
        const autostartDir = path.join(xdgConfigHome, "autostart");
        const autostartPath = path.join(
          autostartDir,
          "chatgpt-desktop.desktop",
        );

        // Desktop Entry Exec= escaping (freedesktop.org Desktop Entry Spec):
        // quote args containing whitespace or reserved chars; double-backslash
        // and escape inner quotes inside the quoted form.
        const escapeExecArg = (s) => {
          const reserved = /[\s"`$\\]/;
          if (!reserved.test(s)) return s;
          return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
        };

        // Resolve the Exec/Icon targets at toggle time (not module load),
        // so an AppImage run picks up process.env.APPIMAGE — the absolute
        // path to the current .AppImage, set by the AppImage runtime.
        // Without this, AppImage users who haven't integrated via
        // AppImageLauncher get a file that launches a `chatgpt-desktop`
        // binary not on $PATH, silently failing at next login. Icon=
        // accepts an absolute file path; DEs fall back gracefully when
        // they can't extract the embedded icon.
        const resolveAutostartTarget = () => {
          if (process.env.APPIMAGE) {
            return {
              exec: escapeExecArg(process.env.APPIMAGE),
              icon: escapeExecArg(process.env.APPIMAGE),
            };
          }
          return { exec: "chatgpt-desktop", icon: "chatgpt-desktop" };
        };

        // StartupWMClass matches the AppImage desktop entry so DEs group an
        // autostarted window with user-launched instances under the same
        // taskbar / dock entry.
        const buildAutostartContent = () => {
          const { exec, icon } = resolveAutostartTarget();
          return `[Desktop Entry]
Type=Application
Name=ChatGPT
Exec=${exec}
Icon=${icon}
StartupWMClass=chatgpt-desktop
Terminal=false
X-GNOME-Autostart-enabled=true
`;
        };

        const origGetLoginItemSettings = result.app.getLoginItemSettings.bind(
          result.app,
        );
        result.app.getLoginItemSettings = function (...args) {
          const settings = origGetLoginItemSettings(...args);
          const enabled = fs.existsSync(autostartPath);
          settings.openAtLogin = enabled;
          // executableWillLaunchAtLogin is Windows-only in Electron and
          // comes back undefined on Linux; coerce to boolean so the app's
          // IPC handler's typeof === 'boolean' validation passes.
          settings.executableWillLaunchAtLogin = enabled;
          return settings;
        };

        const origSetLoginItemSettings = result.app.setLoginItemSettings.bind(
          result.app,
        );
        result.app.setLoginItemSettings = function (opts = {}) {
          // Intentionally ignore opts.path / opts.name: process.execPath on
          // Electron is the electron binary itself, not the launcher script
          // that sets up ELECTRON_FORCE_IS_PACKAGED / ozone flags / orphan
          // cleanup. Honouring opts.path would write a broken autostart
          // entry that skips all of that. resolveAutostartTarget() derives
          // the right Exec line from the current runtime instead.
          if (typeof opts.openAtLogin === "boolean") {
            try {
              fs.mkdirSync(autostartDir, { recursive: true });
              if (opts.openAtLogin) {
                fs.writeFileSync(autostartPath, buildAutostartContent());
                console.log("[Autostart] wrote", autostartPath);
              } else {
                try {
                  fs.unlinkSync(autostartPath);
                  console.log("[Autostart] removed", autostartPath);
                } catch (err) {
                  if (err.code !== "ENOENT") throw err;
                }
              }
            } catch (err) {
              console.error("[Autostart] failed to toggle", autostartPath, err);
            }
          }
          return origSetLoginItemSettings(opts);
        };
        console.log("[Autostart] XDG Autostart shim installed");
      }

      console.log("[Frame Fix] Patches built successfully");
    }

    // Return a Proxy that intercepts property access on the electron module.
    // This is needed because electron's exports use non-configurable getters,
    // so we cannot directly reassign module.BrowserWindow.
    return new Proxy(result, {
      get(target, prop, receiver) {
        if (prop === "BrowserWindow") return PatchedBrowserWindow;
        if (prop === "Menu") {
          // Return a proxy for Menu that intercepts setApplicationMenu
          const originalMenu = target.Menu;
          return new Proxy(originalMenu, {
            get(menuTarget, menuProp) {
              if (menuProp === "setApplicationMenu")
                return patchedSetApplicationMenu;
              return Reflect.get(menuTarget, menuProp);
            },
          });
        }
        if (prop === "globalShortcut" && process.platform === "linux") {
          const originalGlobalShortcut = target.globalShortcut;
          return new Proxy(originalGlobalShortcut, {
            get(gsTarget, gsProp, gsReceiver) {
              const original = Reflect.get(gsTarget, gsProp, gsReceiver);
              if (
                (gsProp === "register" ||
                  gsProp === "isRegistered" ||
                  gsProp === "unregister") &&
                typeof original === "function"
              ) {
                return function patchedGlobalShortcut(accelerator, ...args) {
                  const mapped = remapCompanionShortcut(accelerator);
                  if (mapped !== accelerator) {
                    console.log(
                      `[Frame Fix] globalShortcut ${String(gsProp)} remap: ${accelerator} -> ${mapped}`,
                    );
                  }
                  return original.call(gsTarget, mapped, ...args);
                };
              }
              return original;
            },
          });
        }
        if (prop === "autoUpdater" && process.platform === "linux") {
          // Force autoUpdater into a no-op on Linux. Upstream's bundled
          // app code may set an upstream desktop update feed when
          // app.isPackaged is true (we set ELECTRON_FORCE_IS_PACKAGED=true
          // unconditionally). Today this is a happy accident: Electron's Linux
          // autoUpdater is unimplemented and logs "AutoUpdater is not supported
          // on Linux", so the calls no-op. If a future Electron implements it,
          // every install would start hitting that feed and would either 404
          // or — worse — receive content the install wasn't prepared for.
          // AppImage updates are handled outside the bundled app; upstream
          // desktop update feeds have no Linux AppImage artifacts.
          // We replace the entire autoUpdater object with a Proxy that
          // no-ops every method and returns chainable stubs for EventEmitter
          // calls so listener registration in the bundled code is harmless.
          // See #567.
          return autoUpdaterNoop;
        }
        return Reflect.get(target, prop, receiver);
      },
    });
  }

  return result;
};
