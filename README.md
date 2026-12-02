# Kill Team Firemark

A private companion app for tracking games of Warhammer 40,000: Kill Team (2024 / third edition). Not for sale or distribution — built for one gaming group's own use.

## Credit

Team data (operatives, weapons, abilities, ploys, equipment) comes from [KTDash](https://ktdash.app) by Vincent Josset, used here with credit as requested by the KTDash project.

## Development

```
npm install
npm run dev      # local dev server
npm run build    # production build
npm run update-data   # refresh team data from KTDash (dry run by default; --apply to write, --only=<ID,ID> to limit)
```

See `CLAUDE.md` for standing rules this project follows.
