# Pictor (v0.3.2)

Creative desktop app for Windows, built with Electron. It has two modules:

- **Pixel Studio**: images to pixel art, pixel selection and editing tools, color panel (HEX, screen eyedropper, color names), harmonies, shade ramp, mix, image palette, classic palettes, history and favorites, palette export, image export (PNG, WEBP, JPG, BMP, GIF, TIFF, ICO, SVG, PDF) and `.pxstudio` projects.
- **Starboard**: idea boards connected like a family tree (parents, children, siblings, second parents and red strings), four zoom levels (Universe, Galaxy, Solar System, Planet), three themes (Galaxy, Corkboard, Sketchbook), search, path playback, minimap, trash, undo and `.starboard` boards.
  - Ideas hold text, images, videos, audio files, recorded voice notes, checklists and links.
  - Paste (Ctrl+V) or drop images and files into the selected idea, or as a new unattached idea when nothing is selected.
  - Images travel both ways between Pixel Studio and Starboard.
  - Board templates (Mind map, Detective board, Storyboard, Moodboard), four automatic layouts and export to PNG, SVG, PDF or a Markdown outline.

## Versions

- **0.3.2**: the installer, uninstaller and installer header use the new Pictor icon; `build-installer.bat` deletes the old `dist` folder before building.
- **0.3.1**: new boards start blank by default (Enter); Ctrl + mouse wheel jumps between Universe, Galaxy, Solar System and Planet; optional reopening of your saved projects and boards on start.
- **0.3.0**: Starboard content (images, video, audio, voice notes, checklists, links), Pixel Studio ↔ Starboard image exchange, templates, layouts, map export, new app icon. `.starboard` files now pack their media inside (older boards still open).
- **0.2.0**: renamed to Pictor; Starboard first build; autosave switch in the title bar; selection clears when switching to a painting tool.
- **0.1.1**: archived Pixel Studio build (see the `v0.1.1` tag).

## Easiest way

Double-click **start.bat** to run the app, or **build-installer.bat** to create the installer.
If Node.js is not installed, they download a portable copy into `tools\node` (inside this folder).

## Terminal

Use **Command Prompt (cmd)**, not PowerShell, or call `npm.cmd` instead of `npm`:

```bash
npm.cmd install
npm.cmd start
npm.cmd run dist
```

The installer is written to `dist\Pictor Setup 0.3.2.exe`. Windows SmartScreen may warn about an unknown publisher because the app is not code-signed: choose **More info → Run anyway**. If Windows keeps showing an old icon, it is its icon cache: run `ie4uinit.exe -show` or restart.

## Where things are stored

- App settings, history, favorites and custom backgrounds: `%APPDATA%\Pictor\`
- Projects and boards: wherever you save them. `.pxstudio` is one compressed file; `.starboard` is one file that packs the board and all its images, videos and audio.
- If **Reopen my projects on start** is checked (bottom of the side panel), Pictor remembers only the locations of the files you had open and opens them again next time.
- While a board is open, its media lives in a working folder inside `%APPDATA%\Pictor\media`, cleared each time the app starts.

## Shortcuts

**Everywhere**: Ctrl+S save · Ctrl+Z / Ctrl+Y undo / redo

**Pixel Studio**: Ctrl+V new project from the clipboard image · Ctrl+A select all · V W M B E F tools · G grid · Space+drag or middle mouse to pan · wheel to zoom · Alt+click picks a color · Delete erases the selection · Esc clears it

**Starboard**: Ctrl+N new board · Ctrl+F search · Ctrl+V pastes text or images into the selected idea or as a new idea · Esc or a click on empty space deselects · F2 rename · Delete moves the idea to the trash · Esc leaves Planet view · wheel zooms (past the limits it changes level) · Ctrl + wheel jumps one level · drag empty space to pan · drag an idea to move it with its branch (Shift moves it alone) · drag the dot under an idea to connect it or create a child

## Project layout

```
main.js                main process: window, dialogs, files, settings, screen eyedropper
preload.js             safe bridge exposed to the UI as window.api
src/index.html         UI
src/styles.css         shared styles and Pixel Studio
src/starboard.css      Starboard styles and themes
src/js/colors.js       color math, names, classic palettes
src/js/pixelate.js     image → pixel art (downscale, k-means palette, edge cleanup)
src/js/encoders.js     BMP, TIFF, ICO, GIF, SVG encoders
src/js/ui.js           toasts, modals, popovers
src/js/pixel-studio.js Pixel Studio module
src/js/starboard.js    Starboard module
src/js/app.js          app shell: settings, backgrounds, module switch, close prompt
src/eyedropper.html + src/js/eyedropper.js   fullscreen picker window
assets/backgrounds     built-in backgrounds
build/                 icons (app, .pxstudio, .starboard)
```
