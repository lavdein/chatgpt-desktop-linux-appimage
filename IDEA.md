Решить проблему с перекраской тайтлбара, почему то это работает только в вейланд режиме.

❯ GTK_DEBUG=interactive \
/home/lavdein/Code/ChatGPT/ChatGPT-1.2026.133.0-x86_64.AppImage \
  --ozone-platform=wayland

css:
window.background.csd,
window.csd,
window.csd > decoration,
window.background.csd > decoration,
.titlebar,
headerbar,
headerbar.titlebar {
  background: #ff3355;
  background-color: #ff3355;
  color: white;
}

button.titlebutton,
.titlebutton {
  color: white;
}
