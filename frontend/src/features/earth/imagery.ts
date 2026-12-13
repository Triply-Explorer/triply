import {
  Credit,
  GeographicTilingScheme,
  ImageryLayer,
  Ion,
  type TileProviderError,
  UrlTemplateImageryProvider,
} from 'cesium'

/**
 * The Earth's imagery. No account, token, subscription or billing is needed, and no Google,
 * Bing or Cesium ion service is called:
 *
 * - Global views: Solar System Scope's Earth textures (based on NASA Blue Marble), CC BY 4.0,
 *   bundled with the app as small tile pyramids in /earth (see public/earth/README.md):
 *   a vibrant day map, a cloud layer and a city-lights layer for the cinematic look.
 * - Closer views: EOxCloudless 2024, a cloud-free Sentinel-2 satellite mosaic (10 m per pixel)
 *   by EOX IT Services GmbH, through its public WMTS endpoint under CC BY-NC-SA 4.0
 *   (non-commercial use, attribution required). It fades in as the camera comes closer.
 */

/**
 * The WGS84 (EPSG:4326) tile set: unlike Web Mercator it also covers the poles, and its
 * level 0 (2 × 1 tiles) matches Cesium's GeographicTilingScheme. Sentinel-2's 10 m detail
 * ends at level 13 (verified tile by tile); Cesium enlarges that level when the camera goes
 * closer, so street-level detail comes from the separate street map instead.
 */
const EOX_MAXIMUM_LEVEL = 13
const EOX_URL =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024/default/WGS84/{z}/{y}/{x}.jpg'
const EOX_CREDIT =
  '<a href="https://cloudless.eox.at" target="_blank" rel="noopener noreferrer">EOxCloudless 2024</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024), <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC-SA 4.0</a>'
const EARTH_TEXTURE_CREDIT =
  'Earth textures: <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener noreferrer">Solar System Scope</a>, based on NASA Blue Marble, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>'

/** A tile that fails because of a passing network problem is requested again, at most twice. */
const MAX_TILE_RETRIES = 2
const TEXTURE_ROOT = `${import.meta.env.BASE_URL}earth`

/**
 * CesiumJS ships with a demo Cesium ion token. Clearing it guarantees that nothing in the
 * app can quietly use it (the Earth makes no ion request at all).
 */
export function disableIon(): void {
  Ion.defaultAccessToken = ''
}

function retryPassingErrors(provider: UrlTemplateImageryProvider): void {
  // Until a retry succeeds, Cesium keeps showing the coarser parent tile (never a hole).
  provider.errorEvent.addEventListener((error: TileProviderError) => {
    error.retry = error.timesRetried < MAX_TILE_RETRIES
  })
}

/** One of the bundled texture pyramids (512 px WebP tiles). */
function textureLayer(folder: string, maximumLevel: number, credit: Credit | undefined) {
  const provider = new UrlTemplateImageryProvider({
    url: `${TEXTURE_ROOT}/${folder}/{z}/{x}/{y}.webp`,
    tilingScheme: new GeographicTilingScheme(),
    tileWidth: 512,
    tileHeight: 512,
    maximumLevel,
    credit,
  })
  retryPassingErrors(provider)
  // Sentinel-2 mosaics are rather dark and dull seen up close: a little lift and colour.
  return new ImageryLayer(provider, {
    brightness: 1.12,
    contrast: 1.06,
    saturation: 1.18,
    gamma: 1.12,
  })
}

/** The day map: the Earth as seen from space in the global views. */
export function createDayLayer(): ImageryLayer {
  const layer = textureLayer('day', 3, new Credit(EARTH_TEXTURE_CREDIT, true))
  // A touch more colour and contrast, closer to the bright travel look of the references.
  layer.saturation = 1.25
  layer.contrast = 1.06
  layer.brightness = 1.14
  layer.gamma = 1.02
  return layer
}

/** White clouds with transparency (fades out when zooming in). */
export function createCloudLayer(): ImageryLayer {
  return textureLayer('clouds', 1, undefined)
}

/** Warm city lights (Explore mode only). */
export function createLightsLayer(): ImageryLayer {
  const layer = textureLayer('lights', 1, undefined)
  layer.alpha = 0
  layer.show = false
  return layer
}

export function createSentinelLayer(): ImageryLayer {
  const provider = new UrlTemplateImageryProvider({
    url: EOX_URL,
    tilingScheme: new GeographicTilingScheme(),
    maximumLevel: EOX_MAXIMUM_LEVEL,
    credit: new Credit(EOX_CREDIT, true),
  })
  retryPassingErrors(provider)
  return new ImageryLayer(provider)
}
