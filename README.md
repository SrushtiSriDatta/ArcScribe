# ArcScribe

A free handwriting note-taking app for tablets, inspired by Notewise. It installs like a normal app from Chrome, works offline, and keeps all notes on your device.

## Features

- **Unlimited folders, notebooks and pages.** Folders can go inside folders, as deep as you like.
- **Sections (OneNote-style).** Each notebook has colored section tabs, and pages can move between sections.
- **Pen** with pressure, colors and size. **Highlighter** that sits under your ink.
- **Eraser** that removes whole strokes or erases precisely.
- **Lasso** to select, move, resize, recolor, cut, copy, paste and duplicate.
- **Shapes:** line, arrow, rectangle, ellipse, triangle.
- **Text boxes** and **images**.
- **Templates:** blank, lined, narrow lined, grid, dotted, Cornell. **Paper:** white, cream, gray, dark.
- **PDF:** import a PDF as a notebook, add PDF pages to any notebook, and write on them.
- **Export** a notebook or section as PDF, or a page as PNG.
- **Backup & restore** everything as one file.
- **Palm rejection:** with finger drawing off, fingers scroll and pinch-zoom while only the stylus writes.
- Page sidebar with thumbnails, add/duplicate/reorder/delete pages, search typed text, undo/redo, and light/dark theme.

## Install on an Android tablet

1. Open the GitHub Pages link in **Chrome**.
2. Tap **⋮ → Install app** (or **Add to Home screen**).
3. ArcScribe gets its own icon and opens full screen like any other app. After the first visit it works without internet.

## Keyboard shortcuts

`P` pen · `H` highlighter · `E` eraser · `L` lasso · `S` shapes · `T` text · `Ctrl+Z` / `Ctrl+Y` undo/redo · `Ctrl+C/X/V` copy/cut/paste · `Delete` removes the selection.

## Tech

Plain HTML, CSS and JavaScript with no build step. Notes are stored in IndexedDB. PDF.js and jsPDF are bundled in `lib/`.

© Srushti Sridatta
