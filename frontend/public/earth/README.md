# Global Earth textures

Tile pyramids (512 px WebP, geographic WGS84 scheme: level 0 = 2 × 1 tiles) used by the
3D Earth in its global views:

| Folder    | Levels | Content                                                        |
| --------- | ------ | -------------------------------------------------------------- |
| `day/`    | 0–3    | Day map (true-colour, vegetation-rich)                         |
| `clouds/` | 0–1    | Cloud cover, white with transparency from the cloud brightness |
| `lights/` | 0–2    | City lights at night, warm colour with transparency            |

Source: **Solar System Scope** textures (`8k_earth_daymap.jpg`, `8k_earth_clouds.jpg`,
`8k_earth_nightmap.jpg`), https://www.solarsystemscope.com/textures/, based on NASA Blue
Marble data. Licence: **Creative Commons Attribution 4.0 International (CC BY 4.0)**,
https://creativecommons.org/licenses/by/4.0/. Credited on screen in the Earth's attribution
area.

Changes made for TRIPLY: resized and cut into tiles, re-encoded as WebP; clouds and city
lights converted to transparent overlays (alpha derived from brightness, quantised).
