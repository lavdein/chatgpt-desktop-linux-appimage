"use strict";

const WINDOW_BORDER_ID = "chatgpt-linux-window-border";
const WINDOW_CONTROLS_ID = "chatgpt-linux-window-controls";
const WINDOW_ACTION_PROTOCOL = "chatgpt-linux-window-action:";
const styledWindows = new WeakSet();
let electronModule = null;

function detectLinuxDesktop(env = process.env) {
  const currentDesktop = (env.XDG_CURRENT_DESKTOP || "").toLowerCase();
  const session = (env.DESKTOP_SESSION || "").toLowerCase();

  let desktop = "generic";
  if (currentDesktop.includes("kde") || env.KDE_FULL_SESSION) desktop = "kde";
  else if (currentDesktop.includes("gnome") || session.includes("gnome"))
    desktop = "gnome";
  else if (currentDesktop.includes("xfce") || session.includes("xfce"))
    desktop = "xfce";
  else if (
    currentDesktop.includes("cinnamon") ||
    session.includes("cinnamon")
  )
    desktop = "cinnamon";

  const backend = env.WAYLAND_DISPLAY ? "wayland" : "x11";
  return { desktop, backend };
}

function buildWindowChromeCSS() {
  return `
    :root {
      --chatgpt-linux-border-radius: 8px;
      --chatgpt-linux-border-color: rgba(0, 0, 0, 0.16);
      --chatgpt-linux-control-color: rgba(32, 33, 35, 0.82);
      --chatgpt-linux-control-bg: rgba(0, 0, 0, 0.06);
      --chatgpt-linux-control-bg-hover: rgba(0, 0, 0, 0.12);
      --chatgpt-linux-control-bg-active: rgba(0, 0, 0, 0.18);
      --chatgpt-linux-scrollbar-thumb: rgba(0, 0, 0, 0.24);
      --chatgpt-linux-scrollbar-thumb-hover: rgba(0, 0, 0, 0.38);
      --chatgpt-linux-titlebar-bg: var(--sidebar-surface-primary, #f7f7f7);
    }
    :root[data-chatgpt-window-focused="false"] {
      --chatgpt-linux-border-color: rgba(0, 0, 0, 0.10);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --chatgpt-linux-border-color: rgba(255, 255, 255, 0.18);
        --chatgpt-linux-control-color: rgba(255, 255, 255, 0.86);
        --chatgpt-linux-control-bg: rgba(255, 255, 255, 0.08);
        --chatgpt-linux-control-bg-hover: rgba(255, 255, 255, 0.16);
        --chatgpt-linux-control-bg-active: rgba(255, 255, 255, 0.22);
        --chatgpt-linux-scrollbar-thumb: rgba(255, 255, 255, 0.24);
        --chatgpt-linux-scrollbar-thumb-hover: rgba(255, 255, 255, 0.38);
      }
      :root[data-chatgpt-window-focused="false"] {
        --chatgpt-linux-border-color: rgba(255, 255, 255, 0.10);
      }
    }
    ::-webkit-scrollbar {
      width: 8px;
      height: 8px;
      background: transparent;
    }
    ::-webkit-scrollbar-track,
    ::-webkit-scrollbar-corner {
      background: transparent;
    }
    ::-webkit-scrollbar-button {
      -webkit-appearance: none;
      appearance: none;
      display: none;
      width: 0;
      height: 0;
      min-width: 0;
      min-height: 0;
      border: 0;
      background: transparent;
    }
    ::-webkit-scrollbar-thumb {
      min-height: 36px;
      border: 2px solid transparent;
      border-radius: 999px;
      background-color: transparent;
      background-clip: content-box;
    }
    *:hover::-webkit-scrollbar-thumb {
      background-color: var(--chatgpt-linux-scrollbar-thumb);
    }
    ::-webkit-scrollbar-thumb:hover {
      border-width: 1px;
      background-color: var(--chatgpt-linux-scrollbar-thumb-hover);
    }
    #${WINDOW_BORDER_ID} {
      position: fixed;
      z-index: 2147483647;
      inset: 0;
      box-sizing: border-box;
      border: 1px solid var(--chatgpt-linux-border-color);
      border-radius: var(--chatgpt-linux-border-radius);
      pointer-events: none;
      contain: strict;
    }
    :root[data-chatgpt-window-state="maximized"] #${WINDOW_BORDER_ID} {
      border-radius: 0;
    }
    :root[data-chatgpt-window-state="fullscreen"] #${WINDOW_BORDER_ID} {
      display: none;
    }
    html body #page-header {
      padding-inline-end: 104px !important;
      background-color: var(--chatgpt-linux-titlebar-bg) !important;
    }
    [class~="group/scroll-root"]::before {
      content: "";
      position: sticky;
      z-index: 19;
      inset-block-start: 0;
      display: block;
      width: 100%;
      height: 88px;
      flex: 0 0 88px;
      margin-block-end: -88px;
      pointer-events: none;
      background: linear-gradient(
        to bottom,
        color-mix(in srgb, var(--chatgpt-linux-titlebar-bg) 86%, transparent) 0 36px,
        color-mix(in srgb, var(--chatgpt-linux-titlebar-bg) 68%, transparent) 52px,
        color-mix(in srgb, var(--chatgpt-linux-titlebar-bg) 28%, transparent) 70px,
        transparent 100%
      );
    }
    #${WINDOW_CONTROLS_ID} {
      position: fixed;
      z-index: 2147483646;
      inset-block-start: 0;
      inset-inline-end: 0;
      height: 48px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding-inline: 10px;
      color: var(--chatgpt-linux-control-color);
      background-color: var(--chatgpt-linux-titlebar-bg);
      pointer-events: auto;
      -webkit-app-region: no-drag;
    }
    #${WINDOW_CONTROLS_ID} button {
      width: 24px;
      height: 24px;
      min-width: 24px;
      min-height: 24px;
      display: grid;
      place-items: center;
      padding: 0;
      border: 0;
      border-radius: 50%;
      color: inherit;
      background: var(--chatgpt-linux-control-bg);
      cursor: default;
      -webkit-app-region: no-drag;
      transition: background-color 120ms ease, color 120ms ease;
    }
    #${WINDOW_CONTROLS_ID} button:hover {
      background: var(--chatgpt-linux-control-bg-hover);
    }
    #${WINDOW_CONTROLS_ID} button:active {
      background: var(--chatgpt-linux-control-bg-active);
    }
    #${WINDOW_CONTROLS_ID} button:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
    #${WINDOW_CONTROLS_ID} button[data-window-action="close"]:hover {
      color: #ffffff;
      background: #e5484d;
    }
    #${WINDOW_CONTROLS_ID} button[data-window-action="close"]:active {
      color: #ffffff;
      background: #c93c42;
    }
    #${WINDOW_CONTROLS_ID} svg {
      width: 14px;
      height: 14px;
      pointer-events: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    #${WINDOW_CONTROLS_ID} .chatgpt-linux-restore-icon {
      display: none;
    }
    :root[data-chatgpt-window-state="maximized"]
      #${WINDOW_CONTROLS_ID} .chatgpt-linux-maximize-icon {
      display: none;
    }
    :root[data-chatgpt-window-state="maximized"]
      #${WINDOW_CONTROLS_ID} .chatgpt-linux-restore-icon {
      display: block;
    }
    :root[data-chatgpt-window-state="fullscreen"] #${WINDOW_CONTROLS_ID} {
      display: none;
    }
    :is(
      [data-testid*="window-control"],
      [data-testid*="titlebar"] button,
      [class*="titlebar"] button,
      [class*="title-bar"] button
    ) {
      -webkit-app-region: no-drag;
    }
  `.replace(/\n\s+/g, " ");
}

function getWindowState(win) {
  if (win.isFullScreen()) return "fullscreen";
  if (win.isMaximized()) return "maximized";
  return "normal";
}

function buildRendererStateScript(profile, state, focused) {
  const controlsMarkup = `
    <button type="button" data-window-action="minimize" aria-label="Minimize" title="Minimize">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5h8" /></svg>
    </button>
    <button type="button" data-window-action="toggle-maximize" aria-label="Maximize or restore" title="Maximize or restore">
      <svg class="chatgpt-linux-maximize-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5" /></svg>
      <svg class="chatgpt-linux-restore-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 5V4.75C6 3.78 6.78 3 7.75 3h3.5C12.22 3 13 3.78 13 4.75v3.5C13 9.22 12.22 10 11.25 10H11" /><rect x="3" y="6" width="7" height="7" rx="1.5" /></svg>
    </button>
    <button type="button" data-window-action="close" aria-label="Close" title="Close">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7m0-7-7 7" /></svg>
    </button>
  `.replace(/\n\s+/g, " ");
  return `(() => {
    const root = document.documentElement;
    if (!root) return;
    root.dataset.chatgptLinuxDesktop = ${JSON.stringify(profile.desktop)};
    root.dataset.chatgptLinuxBackend = ${JSON.stringify(profile.backend)};
    root.dataset.chatgptWindowState = ${JSON.stringify(state)};
    root.dataset.chatgptWindowFocused = ${JSON.stringify(String(focused))};
    if (!document.getElementById(${JSON.stringify(WINDOW_BORDER_ID)})) {
      const border = document.createElement("div");
      border.id = ${JSON.stringify(WINDOW_BORDER_ID)};
      border.setAttribute("aria-hidden", "true");
      root.appendChild(border);
    }
    if (!document.getElementById(${JSON.stringify(WINDOW_CONTROLS_ID)})) {
      const controls = document.createElement("div");
      controls.id = ${JSON.stringify(WINDOW_CONTROLS_ID)};
      controls.setAttribute("role", "group");
      controls.setAttribute("aria-label", "Window controls");
      controls.innerHTML = ${JSON.stringify(controlsMarkup)};
      controls.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-window-action]");
        if (!button) return;
        window.location.href = ${JSON.stringify(`${WINDOW_ACTION_PROTOCOL}//`)} + button.dataset.windowAction;
      });
      root.appendChild(controls);
    }
  })()`;
}

function installLinuxWindowStyle(win, profile = detectLinuxDesktop()) {
  if (process.platform !== "linux" || styledWindows.has(win)) return;
  styledWindows.add(win);

  const css = buildWindowChromeCSS();
  let insertedCssKey = null;

  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(WINDOW_ACTION_PROTOCOL)) return;
    event.preventDefault();
    let action;
    try {
      action = new URL(url).hostname;
    } catch {
      return;
    }
    if (action === "minimize") win.minimize();
    else if (action === "toggle-maximize") {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === "close") {
      if (process.env.CHATGPT_CLOSE_TO_TRAY === "1") win.hide();
      else if (electronModule?.app) {
        electronModule.app._quittingIntentionally = true;
        electronModule.app.quit();
      } else win.close();
    }
  });

  const syncRendererState = () => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    const script = buildRendererStateScript(
      profile,
      getWindowState(win),
      win.isFocused(),
    );
    win.webContents.executeJavaScript(script).catch(() => {});
  };

  win.webContents.on("dom-ready", async () => {
    try {
      if (insertedCssKey) {
        await win.webContents.removeInsertedCSS(insertedCssKey).catch(() => {});
      }
      insertedCssKey = await win.webContents.insertCSS(css);
    } catch {}
    syncRendererState();
  });

  for (const eventName of [
    "focus",
    "blur",
    "maximize",
    "unmaximize",
    "enter-full-screen",
    "leave-full-screen",
  ]) {
    win.on(eventName, syncRendererState);
  }

  console.log(
    `[Linux Window Style] installed (de=${profile.desktop}, backend=${profile.backend})`,
  );
}

function isMainBrowserWindow(win) {
  if (win.getParentWindow()) return false;
  const [minWidth, minHeight] = win.getMinimumSize();
  return Boolean(win.getTitle() && minWidth > 0 && minHeight > 0);
}

function isMainWindowURL(url) {
  try {
    return new URL(url).searchParams.get("window_style") === "main_view";
  } catch {
    return false;
  }
}

function applyLinuxWindowStyle(electron) {
  if (process.platform !== "linux" || !electron?.app) return;
  electronModule = electron;
  const profile = detectLinuxDesktop();
  electron.app.on("browser-window-created", (_event, win) => {
    if (isMainBrowserWindow(win)) {
      installLinuxWindowStyle(win, profile);
      return;
    }
    win.webContents.on(
      "did-start-navigation",
      (_navigationEvent, url, _isInPlace, isMainFrame) => {
        if (isMainFrame && isMainWindowURL(url)) {
          installLinuxWindowStyle(win, profile);
        }
      },
    );
  });
  console.log(
    `[Linux Window Style] watching windows (de=${profile.desktop}, backend=${profile.backend})`,
  );
}

module.exports = {
  WINDOW_BORDER_ID,
  WINDOW_ACTION_PROTOCOL,
  WINDOW_CONTROLS_ID,
  applyLinuxWindowStyle,
  buildRendererStateScript,
  buildWindowChromeCSS,
  detectLinuxDesktop,
  isMainBrowserWindow,
  isMainWindowURL,
  installLinuxWindowStyle,
};
