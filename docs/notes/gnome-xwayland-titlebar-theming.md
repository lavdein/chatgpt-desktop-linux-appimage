# GNOME XWayland titlebar theming notes

Context: ChatGPT Desktop is launched on GNOME Wayland via XWayland (`--ozone-platform=x11`) so GNOME/Mutter provides the desired system titlebar.

## Findings

- On GNOME/Mutter 44+, XWayland server-side decorations are drawn by a separate process:
  - `/usr/libexec/mutter-x11-frames`
- `mutter-x11-frames` uses GTK4/libadwaita, not the Electron process' GTK3 runtime.
- GTK Inspector can inspect `mutter-x11-frames` if it is started with:
  ```bash
  GTK_DEBUG=interactive /usr/libexec/mutter-x11-frames
  ```
- Observed CSS node/classes for the frame/titlebar:
  - `window.background.csd.ssd-frame`
  - `headerbar.default-decoration.titlebar`
  - `windowcontrols button`
- A global user CSS override that affects these frames lives at:
  ```text
  ~/.config/gtk-4.0/gtk.css
  ```
- Example proof-of-concept from GTK Inspector:
  ```css
  * {
    background-color: red;
  }
  ```
  This recolors the ChatGPT XWayland titlebar, proving that the style layer is `mutter-x11-frames` GTK4 CSS.

## Limitation

GTK CSS selectors for the frame do not expose the client application's `WM_CLASS`/window title as CSS classes or attributes. Therefore a normal GTK CSS rule cannot target only ChatGPT while leaving other XWayland server-side frames untouched.

The only simple per-window hint found so far is `_GTK_THEME_VARIANT`, e.g.:

```bash
xprop -id <window-id> -f _GTK_THEME_VARIANT 8u -set _GTK_THEME_VARIANT dark
```

This supports broad dark/light preference only, not arbitrary colors.

## References

- GNOME Discourse: Ubuntu 23.04/Mutter 44 uses GTK4 to draw window decorations, so `~/.config/gtk-4.0/gtk.css` is needed for those decorations.
  - https://discourse.gnome.org/t/not-applying-the-style-on-gtk-css/16301
- Arch Linux forum: `mutter-x11-frames` is a separate Mutter process for XWayland clients.
  - https://bbs.archlinux.org/viewtopic.php?id=296864
- GTK4 CSS docs:
  - https://docs.gtk.org/gtk4/css-overview.html
  - https://docs.gtk.org/gtk4/css-properties.html

## Possible future direction

If per-app arbitrary coloring is required, likely options are non-trivial:

1. Patch/hook `mutter-x11-frames` to add an app-specific GTK CSS class after resolving `_MUTTER_FRAME_FOR` to the client window and reading `WM_CLASS=ChatGPT`.
2. Use a custom in-app/client-side titlebar instead of Mutter's system titlebar.
3. Accept a global GTK4 CSS override for all XWayland server-side titlebars.

Option 1 is risky because it modifies or hooks a GNOME system helper and may break across Mutter updates.
