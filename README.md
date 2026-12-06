# Pictor (v0.7.0)

Creative desktop app for Windows, built with Electron. It has two modules:

- **Pixel Studio**: images to pixel art, pixel selection and editing tools, color panel (HEX, screen eyedropper, color names), harmonies, shade ramp, mix, image palette, classic palettes, grayscale and black & white, history and favorites, palette export, image export (PNG, WEBP, JPG, BMP, GIF, TIFF, ICO, SVG, PDF) and `.pxstudio` projects.
- **Starboard**: idea boards connected like a family tree (parents, children, siblings, second parents and red strings), four zoom levels (Universe, Galaxy, Solar System, Planet), three themes (Galaxy, Corkboard, Sketchbook), search, path playback, minimap, trash, undo and `.starboard` boards.
  - Ideas hold text, images, videos, audio files, recorded voice notes, checklists and links.
  - Photos share one image box: drag a photo to move it, drag any corner to resize it, click it to see it big. They flow and wrap on their own, a photo can be told to start a new row, and text rows can title the groups. While you drag, a bar shows where the photo or text will land. Text rows take as many lines as they need; drag their right edge to make them narrower.
  - Paste (Ctrl+V) or drop images and files into the selected idea, or as a new unattached idea when nothing is selected.
  - Images travel both ways between Pixel Studio and Starboard.
  - Board templates (Mind map, Detective board, Storyboard, Moodboard), four automatic layouts, and export of the map to PNG, SVG, PDF or a Markdown outline.
  - Export every idea as a PDF book: one A4 page per idea with its text, photos, checklists and links, and clickable jumps to its parent, children and siblings.
  - Or as one web page: a single `.html` file holding the whole board, where videos and voice notes play, checklists can be ticked and the jumps work. It opens in any browser, on a phone too, with no Pictor and no internet. Videos can be left out, and then each one shows a still frame of itself.
  - The web page uses the whole width of the screen and reads like a book of chapters: every idea that hangs from the start opens a chapter, with a contents list that follows you as you read, Previous / Next at the end of each idea, night mode with a starry sky (twinkling stars, nebulas, the odd shooting star), a photo viewer and a reading progress bar. Photos are made lighter for the page (the board keeps the originals), so a board full of photos still opens on a phone.

## Versions

- **0.7.0**: Pixel Studio can turn an image to grayscale or to pure black & white (two colors), kept through resolution and color changes and saved in `.pxstudio`; the Starboard web page was redesigned around chapters and the full width of the screen, with a contents list, Previous / Next, a starry night mode, a photo viewer and lighter photos; idea cards in Solar System no longer try to show a photo thumbnail; in Planet the side panel can reorder chapters (or the children of any idea), leaves out the title, text and Add bar already in the middle, and links can be edited; moving photos and texts inside an image box no longer flickers (a bar shows where they will land and the page scrolls by itself near the edges), and texts there grow with their lines and only get narrower from their right edge; a new installer replaces the installed version by itself (it closes Pictor if open and keeps your settings), so there is no need to uninstall first.
- **0.6.1**: fixed audio and video not playing in the exported web page; the Theme menu can now show or hide the file names of photos, audio and video, here and in anything exported.
- **0.6.0**: image boxes take text rows and can push a photo to a new row; the whole board exports as a PDF book or as one self-contained web page, one page or section per idea, with links between them.
- **0.5.0**: photos in an idea share one image box, with free size and order (drag a corner to resize, drag the photo to move it, click to maximize); the Planet level can use the whole window; text boxes start one line tall and grow; Ctrl+V pastes a screenshot straight into the open idea, even while the cursor is in its title or text; fixed a bug where closing the app did not ask to save a board whose only idea held images, audio or links.
- **0.4.0**: hidden shared-folder sync for Starboard (Ctrl+Alt+Shift+S): reloads boards saved on another PC, protects newer work from being overwritten, warns when a board is open on another PC, and shows a status circle next to Autosave.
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

The installer is written to `dist\Pictor Setup 0.7.0.exe`. Windows SmartScreen may warn about an unknown publisher because the app is not code-signed: choose **More info → Run anyway**. If Windows keeps showing an old icon, it is its icon cache: run `ie4uinit.exe -show` or restart.

## Installing a new version

Just run the new `Pictor Setup x.y.z.exe`; there is no need to uninstall the old one. The installer closes Pictor if it is open (it asks first, so save your work), removes the previous version wherever it was installed (for you only or for everyone) and installs the new one. Settings, history, favorites and backgrounds in `%APPDATA%\Pictor\` are kept. If the old copy was installed for everyone, Windows may ask for administrator permission to remove it.

## Grayscale and black & white (Pixel Studio)

In the color panel, under **Classic palettes**, next to **Reset image**:

- **Grayscale** turns the image into shades of gray.
- **Black & white** leaves only two colors, pure black and pure white. Pictor picks the brightness where each image splits best into dark and light, so the shapes stay readable.

Both keep working when you change the resolution or the number of colors, are saved in the project, and can be undone with Ctrl+Z. **Reset image** removes them.

## Long boards and the web page (Starboard)

For a long story, put one idea per chapter under the start and let each chapter grow its own path. 15 chapters of about 7 ideas each (around 100 ideas) work smoothly. **Tidy up → Tree · left to right** shows each chapter as its own row. **Export → Web page** turns every chapter into a numbered section of the page. To change the order of the chapters, open the start idea in **Planet** and use the arrows under **Chapter order** in the side panel; the same works for the children of any idea.

## Where things are stored

- App settings, history, favorites and custom backgrounds: `%APPDATA%\Pictor\`
- Projects and boards: wherever you save them. `.pxstudio` is one compressed file; `.starboard` is one file that packs the board and all its images, videos and audio.
- If **Reopen my projects on start** is checked (bottom of the side panel), Pictor remembers only the locations of the files you had open and opens them again next time.
- While a board is open, its media lives in a working folder inside `%APPDATA%\Pictor\media`, cleared each time the app starts.

## Working on two PCs (Starboard, optional)

Pictor can work on a board saved in a **shared network folder** on your home network. Nothing is sent over the internet and no ports are opened on the router.

1. On the PC that keeps the boards (PC1): right-click a folder → **Properties → Sharing → Share**, add your Windows account, give it *Read/Write*. Make sure that network is set to **Private** in Windows settings.
2. Save or move your `.starboard` boards into that folder.
3. On the other PC (PC2): open the board from `\\PC1-NAME\FolderName` (Import board, or type the path in the file dialog). It then shows in Recent boards.
4. On both PCs press **Ctrl+Alt+Shift+S** and turn on **Auto-sync Starboard boards** (off by default).

With auto-sync on:

- A circle next to Autosave shows the state: **green** up to date, **yellow** saved on the other PC while you have unsaved changes (click to choose which version to keep), **grey dashed** the shared folder is not reachable (PC1 is off).
- If the board was saved on the other PC and you have no unsaved changes here, it reloads by itself.
- Before saving, Pictor checks that nobody saved a newer version; if so, it asks instead of overwriting.
- While a board is open, a small `<board>.starboard.lock` note says which PC has it, so the other PC warns you before editing at the same time.

The board lives only on PC1: when PC1 is off, PC2 cannot open or save it there (use Save board to keep a copy elsewhere).

## Shortcuts

**Everywhere**: Ctrl+S save · Ctrl+Z / Ctrl+Y undo / redo · Ctrl+Alt+Shift+S shared-folder sync menu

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
build/                 icons (app, .pxstudio, .starboard) and installer.nsh (installer replaces the old version)
```
