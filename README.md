# ArcScribe

A free handwriting note-taking app for Android tablets, inspired by Notewise. It installs as a real Android app, works fully offline, and keeps your notes on your tablet.

## Install on your tablet

1. On the tablet, open **https://github.com/SrushtiSriDatta/arcscribe/releases/latest/download/ArcScribe.apk**
2. Open the downloaded file. If Android asks, allow your browser or Files app to **install unknown apps**, then tap **Install**.
3. To update later, download the newest APK the same way and install it over the old one. Your notes stay.

Every push to `main` builds a new APK automatically (see the **Actions** tab) and publishes it under **Releases**.

## Features

**Organize:** unlimited folders (nested), notebooks, sections (OneNote-style tabs) and pages · pin to top · sort · search · portrait or landscape pages.

**Write and draw:**
- Pen with pressure and 6 brushes: ballpoint, fountain pen, pencil, marker, calligraphy, watercolor
- Highlighter (under the ink) · eraser (whole stroke or precise)
- Lasso: move, resize, recolor, cut, copy, paste, duplicate
- Shapes: line, arrow, rectangle, ellipse, triangle
- Ruler: drag with one finger, rotate with two; strokes next to its edge come out straight
- Zoom box: write big at the bottom and it lands small on the page, with auto-advance

**Add things:** text boxes in 13 fonts (including handwriting fonts and Kannada) · sticky notes · tables (add or remove rows and columns, header row) · stickers · images · tape that hides answers until you tap it · laser pointer for presenting.

**Pages:** blank, lined, narrow, grid, dotted and Cornell templates · white, cream, gray and dark paper · page sidebar with thumbnails · add, duplicate, reorder, rotate, move between sections, delete.

**PDF:** import a PDF as a notebook, or add PDF pages to any notebook, and write on them.

**Share and save:** export a notebook or section as PDF, or a page as PNG. Backup and restore everything as one file. On Android these open the share sheet, so you can save to Files or Drive.

**Comfort:** palm rejection (with finger drawing off, fingers scroll and pinch-zoom, only the stylus writes) · customizable toolbar · undo/redo · light and dark theme.

## Build it yourself

Needs Node 24, JDK 21 and the Android SDK.

```
npm ci
npx cap sync android
cd android && ./gradlew assembleRelease
```

The app itself is plain HTML, CSS and JavaScript in `www/`. The Android wrapper is [Capacitor](https://capacitorjs.com).

© Srushti Sridatta
