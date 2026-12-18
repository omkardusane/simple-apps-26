# Photo sheet maker

A single-file page that lays photos out on an A3, A4, Letter or 6 x 4 in sheet for printing as
fridge magnets, stickers, bookmarks and keepsakes.

Photos never leave the browser. There is no server, account or network call (apart from the
Google Fonts stylesheet for the page fonts).

## Running it

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8080
```

## What it does

- Packs all photos onto one sheet, as large as they will fit (auto-size), or at a height you set.
- 14 shapes, ratio options including the photo's original proportions, and a size factor per photo.
- Every look setting can be set per photo, or left on the sheet default: shape, ratio, size,
  photo style, frame, color, date stamp, caption background.
- 15 photo styles, including Polaroid, disposable cam, old camera and film noir, plus an optional
  orange film date stamp with an editable date.
- Captions, taken from file names by default.
- Splits one panorama across several magnets.
- Downloads the sheet as a 300 dpi PDF or PNG. Print at 100% scale.
- Saves and loads settings as a `.json` file (photos are not stored in it).

When the page runs inside Claude it saves files through Claude's downloads capability. Anywhere
else it uses an ordinary browser download.
