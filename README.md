# Kill Team Firemark

A private companion app for tracking games of Warhammer 40,000: Kill Team (2024 / third edition). Not for sale or distribution — built for one gaming group's own use.

## Credit

Team data (operatives, weapons, abilities, ploys, equipment) comes from [KTDash](https://ktdash.app) by Vincent Josset, used here with credit as requested by the KTDash project.

## Development

### Try a layout locally

Double-click **Open Firemark Test.cmd** on Windows or run `npm run design`. Keep that window open while testing. Visit [Firemark Test](http://127.0.0.1:5196/) on this computer. The test bar offers Original and Larger. Click Add samples in an empty preview to try Canoptek Circle and Raveners.

The dedicated port keeps preview teams separate from GitHub Pages and the usual dev server. The design server substitutes an offline module for Firebase. Only local battles are available. Layout experiments live in `design/styles.css` and stay out of the production build.

### Standard development

```
npm install
npm run dev      # local dev server
npm run build    # production build
npm run update-data   # refresh team data from KTDash (dry run by default; --apply to write, --only=<ID,ID> to limit)
```

See `CLAUDE.md` for standing rules this project follows.
