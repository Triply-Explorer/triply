# Globe map data

## `land-50m.geojson`

|                 |                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Source          | Natural Earth, 1:50m Physical Vectors, "Land" (`ne_50m_land.geojson`)                                                                                                                |
| Downloaded from | https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_land.geojson (official Natural Earth repository, version 5.2.0-pre)                                       |
| Authors         | Tom Patterson, Nathaniel Vaughn Kelso and Natural Earth contributors                                                                                                                 |
| License         | **Public domain**: "All versions of Natural Earth raster + vector map data found on this website are in the public domain." See https://www.naturalearthdata.com/about/terms-of-use/ |
| Attribution     | Not required. We credit it anyway in the UI: "Map data: Natural Earth".                                                                                                              |

### Changes made for TRIPLY

To keep the download small, the original file (1.6 MB) was reduced to 0.73 MB (≈134 kB gzipped):

1. Coordinates rounded to 1 decimal place (≈11 km). The globe texture is 2048 px wide,
   so one pixel already covers ≈20 km at the equator: no visible detail is lost.
2. Consecutive duplicate points removed; rings with fewer than 4 points (tiny islets) dropped.
3. All feature properties removed. Each feature is a plain GeoJSON `Polygon`.

The file is still standard GeoJSON (longitude, latitude in degrees, WGS 84).

### How it is used

`utils/earthTexture.ts` draws these polygons onto a 2048 × 1024 canvas using an
equirectangular projection (longitude → x, latitude → y). The canvas becomes the texture of
the 3D sphere. Colours are our own; no third-party imagery is used.
