# Kill Team Firemark

### Team rules on phones

The Pages tab loads one searchable image at a time. Text uses the current KTDash library, including optional rules, and works without a PDF. The original files stay in `public/rules/`.

For local page previews, install Poppler with `pdftocairo` and `pdftotext` on your PATH. The dev, design and production builds generate pages for changed PDFs in the ignored `public/rule-pages/` folder. The first run can take several minutes. GitHub Pages builds install Poppler automatically. See [the coverage check](data/inventory-and-keywords.md) for known differences between sources.

A private companion app for tracking games of Warhammer 40,000: Kill Team (2024 / third edition). Not for sale or distribution — built for one gaming group's own use.

## Credit

Team data (operatives, weapons, abilities, ploys, equipment) comes from [KTDash](https://ktdash.app) by Vincent Josset, used here with credit as requested by the KTDash project.

## Development

### Try a layout locally

Double-click **Open Firemark Test.cmd** on Windows or run `npm run design`. Keep that window open while testing. Visit [Firemark Test](http://127.0.0.1:5196/) on this computer. Click Add samples in an empty preview to try Canoptek Circle and Raveners. Open [layout comparison](http://127.0.0.1:5196/#compare) in a fresh tab to try Original and Larger.

The dedicated port keeps preview teams separate from GitHub Pages and the usual dev server. The design server substitutes an offline module for Firebase. Only local battles are available. The live app and test app share Design G. The test bar, sample teams and offline settings load only through `design/start.js`.

The Git tag [archive/pre-design-g](https://github.com/crepracon/KillTeamFiremark/tree/archive/pre-design-g) preserves the last release with the original layout. It contains the app source and its bundled rules. Keep separate backups of your personal teams.

### Standard development

```
npm install
npm run dev      # local dev server
npm run build    # production build
npm run update-data   # refresh team data from KTDash (dry run by default; --apply to write, --only=<ID,ID> to limit)
```

See `CLAUDE.md` for standing rules this project follows.
