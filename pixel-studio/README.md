# Pixel Studio (v0.1.0)

Desktop app for Windows built with Electron. This first build contains:

- **Pixel Studio**: images to pixel art, pixel selection and editing tools, color panel (HEX, screen eyedropper, color names), harmonies, shade ramp, mix, image palette, classic palettes, history and favorites, palette export, image export (PNG, WEBP, JPG, BMP, GIF, TIFF, ICO, SVG, PDF), `.pxstudio` projects, backgrounds, settings with autosave, and an unsaved-changes prompt on close.
- **Starboard**: placeholder screen. It arrives in the next build.

## Requirements

- Windows 10 or 11
- Node.js 20 LTS or newer: https://nodejs.org

## Easiest way (no installs)

Double-click **start.bat** to run the app, or **build-installer.bat** to create the installer.
If Node.js is not installed, they download a portable copy into `tools\node` (inside this folder).

## Run in development (terminal)

Use **Command Prompt (cmd)**, not PowerShell, or call `npm.cmd` instead of `npm`:

```bash
npm.cmd install
npm.cmd start
```

## Build the installer (terminal)

```bash
npm.cmd run dist
```

The installer is written to `dist/Pixel Studio Setup 0.1.0.exe`.
Windows SmartScreen may warn about an unknown publisher because the app is not code-signed: choose **More info → Run anyway**.

## Where things are stored

- App settings, history, favorites and custom backgrounds: `%APPDATA%\Pixel Studio\`
- Projects: wherever you save them (`.pxstudio`, one compressed file).

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+V | New project from the clipboard image |
| Ctrl+S | Save project |
| Ctrl+Z / Ctrl+Y | Undo / Redo |
| Ctrl+A | Select all pixels |
| V W M B E F | Select, Wand, Rectangle, Pencil, Eraser, Bucket |
| G | Toggle grid |
| Space + drag, middle mouse | Pan |
| Mouse wheel | Zoom |
| Alt + click | Pick a color from the canvas |
| Delete | Erase the selection |
| Esc | Clear the selection |

## Project layout

```
main.js            main process: window, dialogs, files, settings, screen eyedropper
preload.js         safe bridge exposed to the UI as window.api
src/index.html     UI
src/styles.css
src/js/colors.js   color math, names, classic palettes
src/js/pixelate.js image → pixel art (downscale, k-means palette, edge cleanup)
src/js/encoders.js BMP, TIFF, ICO, GIF, SVG encoders
src/js/ui.js       toasts, modals, popovers
src/js/pixel-studio.js  Pixel Studio module
src/js/app.js      app shell: settings, backgrounds, module switch, close prompt
src/eyedropper.html + src/js/eyedropper.js  fullscreen picker window
assets/backgrounds built-in backgrounds
build/icon.*       app icon
```
