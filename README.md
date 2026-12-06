# ArcScribe

A free handwriting note-taking app for Android tablets, inspired by Notewise. It installs as a real Android app, works fully offline, and keeps your notes on your tablet.

## Install on your tablet

1. On the tablet, open **https://github.com/SrushtiSriDatta/arcscribe/releases/latest/download/ArcScribe.apk**
2. Open the downloaded file. If Android asks, allow your browser or Files app to **install unknown apps**, then tap **Install**.
3. To update later, download the newest APK the same way and install it over the old one. Your notes stay.

Every push to `main` builds a new APK automatically (see the **Actions** tab) and publishes it under **Releases**.

## Features

**Home:** Hello screen with note cards (date, title and a preview of the first page) and colored folder cards · All / Favorites / Trash tabs · search · sort · Trash keeps deleted notes for 30 days.

**Editor:** floating toolbars like Notewise · quick bar for the active tool (line type, 3 thickness presets, favorite colors, + to add a color) · tap the active tool again, or the sliders icon, for its full settings panel · page counter and zoom pill · page up/down arrows · read mode (eye) · hide toolbar · ⋯ menu with Export, Rename, Favorites, Move to, Go to page, Change template, Scroll and layout (vertical or horizontal), Stylus & finger, Details and Delete.

**Pen:** Natural, Ball, Calligraphy, Fountain, Pencil, Marker and Watercolor · pressure sensitivity (0–10) · stabilization (0–10) · solid, dashed or dotted lines · hold to draw a shape · scribble to erase · circle to lasso · low-latency drawing.

**More tools:** highlighter (freehand or straight) · eraser (whole stroke or precise, optionally highlighter only) · lasso (move, resize, recolor, cut, copy, paste, duplicate) · shapes · text boxes in 13 fonts · sticky notes · tables · stickers · images · tape that hides answers until tapped · laser pointer · ruler · zoom box.

**Pages:** blank, lined, narrow, grid, dotted and Cornell templates on white, cream, gray or dark paper · sections · page sidebar and all-pages overview · add, duplicate, reorder, rotate, move between sections.

**Gestures:** palm rejection (stylus writes, fingers scroll and pinch-zoom) · two-finger tap to undo, three-finger tap to redo.

**PDF & sharing:** import PDFs and write on them · export a note, a section or a page · backup and restore everything.

## Build it yourself

Needs Node 24, JDK 21 and the Android SDK.

```
npm ci
npx cap sync android
cd android && ./gradlew assembleRelease
```

The app itself is plain HTML, CSS and JavaScript in `www/`. The Android wrapper is [Capacitor](https://capacitorjs.com).

© Srushti Sridatta
