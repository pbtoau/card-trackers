# Card trackers

Installable web apps for two Google Sheets collections. The sheets stay the source of truth; the pages here load instantly and talk to the sheets only to read the inventory and save changes.

- `pokemon/`, `mtg/`: the apps (built by `tools/build-pwa.js` from the Apps Script page sources).
- `data/<app>/`: weekly mirror of each catalog (`index.json` plus one file per set), refreshed by the `Mirror card data` workflow.
- `tools/mirror.js`: pulls the catalogs from the Apps Script JSON APIs.

The sheets' own web apps keep working as before.
# card-trackers
