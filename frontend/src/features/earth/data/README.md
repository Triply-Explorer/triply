# Earth map data

Both files come from **Natural Earth** version 5.x, the official repository
https://github.com/nvkelso/natural-earth-vector (folder `geojson/`).

**License: public domain.** "All versions of Natural Earth raster + vector map data found on
this website are in the public domain." (https://www.naturalearthdata.com/about/terms-of-use/).
Attribution is not required; the app credits "Natural Earth" anyway.

| File                 | Source file                                  | Used for                                        |
| -------------------- | -------------------------------------------- | ----------------------------------------------- |
| `countries-50m.json` | `ne_50m_admin_0_countries.geojson` (242)     | Country picking, hover/selection outline, names |
| `borders-50m.json`   | `ne_50m_admin_0_boundary_lines_land.geojson` | Thin land borders drawn on the satellite globe  |

## Changes made for TRIPLY

The originals (3.1 MB and 0.76 MB) were reduced to 1.27 MB and 0.24 MB
(≈422 kB and ≈83 kB gzipped):

1. Coordinates rounded to 2 decimals (≈1.1 km). The 1:50m source is itself accurate to
   about 1–2 km, so no real detail is lost.
2. Consecutive duplicate points removed; rings with fewer than 4 points dropped.
3. Only these properties kept, renamed:
   - `code` ← `ISO_A2_EH` (ISO 3166-1 alpha-2, the "EH" column also fills France `FR`,
     Norway `NO` and Kosovo `XK`, which are `-99` in `ISO_A2`); `null` for the three
     areas without a code (Somaliland, Northern Cyprus, Siachen Glacier).
   - `name` ← `NAME_EN`
   - `minLabel` ← `MIN_LABEL` (Natural Earth's suggested zoom for showing the name)
   - `label` ← `[LABEL_X, LABEL_Y]` (Natural Earth's label point, inside the country)
4. Geometry stored as `polygons: number[][][]`: polygons → rings → flat
   `[lon, lat, lon, lat, …]` arrays (WGS 84 degrees). The first ring is the outline, the
   others are holes. Polygons are already split at the antimeridian by Natural Earth.

The conversion script is not part of the app; it only reads the two GeoJSON files and
writes these fields.

These files are never formatted by Prettier (see `.prettierignore`): formatting would
multiply their size.
