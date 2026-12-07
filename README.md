# Windows Can Cover (KWin 6.8, Wayland)

Set the panel's visibility to **Windows Go Below**, then enable this script.

## Install
    kpackagetool6 --type=KWin/Script -i windowscancover.kwinscript
Enable it in System Settings > Window Management > KWin Scripts.
Upgrade with `-u` instead of `-i` (log out and in to be sure the new code loads).
Remove with `kpackagetool6 --type=KWin/Script -r windowscancover` (disable it first).

## How it works
A script cannot move a Plasma panel to another layer. "Keep Above" windows share
the panel's layer, so the script moves the windows instead:
the focused window gets Keep Above (every window, with "Panel at the bottom").
Touching the screen edge removes it again until the pointer leaves the panel.

## Known limitations
- Affected windows show "Keep Above" as active in their title bar or menu.
  Clicking it once releases it; click again to keep that window above yourself.
- Scripts cannot read a panel's visibility mode. Panels that reserve space are
  skipped; for auto-hide / dodge panels, untick their screen edge in the settings.
- With focus-follows-mouse and no auto-raise, focusing a window will also raise it.
- If a window stays "Keep Above" after disabling the script, toggle it once.

## Debugging
    journalctl --user -f | grep -i -E "kwin.*(script|qml)|windowscancover"
