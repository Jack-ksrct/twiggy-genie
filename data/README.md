# Twiggy catalog

[Setup](../setup.ps1) downloads and verifies the [original dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) automatically. To reuse an existing download, put `1797832421911-twiggy_genie_v1.zip` here. Older checkouts can keep the ZIP in the repository root.

To verify just the catalog, run this from the project root with Python 3.12.

```powershell
py -3.12 runtime/assets.py --catalog-only
```

The [asset loader](../runtime/assets.py) checks the archive checksum and verifies existing JSON files before reusing them. Git ignores the ZIP and extracted files.

| Local file | Contents |
| --- | --- |
| `twiggy_genie_v1/restaurants.json` | 120 restaurants across six cities, including locations, ratings and opening hours |
| `twiggy_genie_v1/dishes.json` | 3,000 menu items with prices, preparation times and dietary tags |
| `twiggy_genie_v1/intents.json` | 40 sample requests and profiles for the [evaluation runner](../evals/eval.mjs) |

The catalog is read-only input. The app stores accounts, conversations, carts and orders in PostgreSQL.
