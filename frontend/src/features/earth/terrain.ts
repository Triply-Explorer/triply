import { Credit, CustomHeightmapTerrainProvider, GeographicTilingScheme } from 'cesium'

/**
 * Real elevation without an account: the open "Terrain Tiles" dataset (Mapzen / Linux
 * Foundation, hosted on AWS Open Data, public S3 bucket, CORS enabled, no key).
 *
 * The tiles are Web Mercator PNG images in "Terrarium" encoding, while Cesium's globe uses
 * geographic (WGS84 longitude/latitude) tiles. They are therefore not handed to Cesium as
 * they are: for every Cesium terrain tile, a 32 × 32 grid of heights is sampled at its exact
 * longitude/latitude positions from the matching Mercator tiles (bilinear interpolation).
 * Neighbouring tiles sample the same positions along their shared edge, so they join without
 * seams; Cesium's tile skirts cover the joins between different detail levels.
 *
 * Decoding (from the dataset documentation): height = (R × 256 + G + B / 256) − 32768 metres.
 * Heights below sea level are set to 0: the dataset includes the ocean floor, and the
 * satellite imagery shows the sea surface, not the sea bed.
 */

const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium'
const GRID = 32
/** Coarser than this Cesium level (≈0.7° tiles), relief is not visible: flat, no requests. */
const MIN_TERRAIN_LEVEL = 8
/**
 * Which Mercator zoom feeds which Cesium level. Cesium refines one level at a time and waits
 * for each level's terrain before it shows the next level's sharper imagery. If every level
 * needed its own download, a city view would wait for about seven downloads in a row
 * (measured: ≈10 s to sharp imagery). Neighbouring levels therefore share one source zoom:
 * after the first download, the next levels are read from the same, already loaded tiles.
 * Zoom 12 (≈38 m per pixel at the equator, the most detailed used) shows mountains and valleys
 * faithfully under the 10 m satellite imagery, at a fraction of the dataset's maximum (15).
 */
/** Detail level of the closest city view (≈23 km above the city). */
const MAX_CITY_LEVEL = 13
function sourceZoom(level: number): number {
  if (level <= 10) return 7 // ≈1.2 km per pixel: regional relief
  if (level <= 13) return 10 // ≈150 m per pixel: city and valley scale
  return 12
}
const MAX_CONCURRENT_REQUESTS = 6
/** Longest wait for a tile's elevation data before its imagery is shown without it. */
const MAX_WAIT_MS = 1500
const MAX_CACHED_TILES = 96
/** After this many failed source tiles in a row, terrain is switched off (flat Earth again). */
const MAX_FAILURES_IN_A_ROW = 12
const MERCATOR_MAX_LATITUDE = 85.0511287798
const TILE_SIZE = 256

const TERRAIN_CREDIT =
  'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener noreferrer">Terrain Tiles</a> (Mapzen, AWS Open Data; <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener noreferrer">sources</a>)'
/** The attribution the dataset requires, listed in Cesium's "Data attribution" panel. */
const TERRAIN_SOURCES = [
  'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736',
  'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017',
  'Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich',
  'Canada terrain data contains information licensed under the Open Government Licence – Canada',
  'Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers',
  'Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration',
  'Mexico terrain data source: INEGI, Continental relief, 2016',
  'New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)',
  'Norway terrain data © Kartverket',
  'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved',
  'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey',
]

type Pixels = Uint8ClampedArray

/** Turns an image file into its RGBA pixels (works with and without OffscreenCanvas). */
async function decodePng(blob: Blob): Promise<Pixels> {
  const bitmap = await createImageBitmap(blob)
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', {
        willReadFrequently: true,
      })
      if (context === null) throw new Error('No 2D canvas')
      context.drawImage(bitmap, 0, 0)
      return context.getImageData(0, 0, bitmap.width, bitmap.height).data
    }
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (context === null) throw new Error('No 2D canvas')
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data
  } finally {
    bitmap.close()
  }
}

export interface TerrainHandle {
  provider: CustomHeightmapTerrainProvider
  /**
   * Starts downloading the few elevation tiles around a place the camera is about to fly to
   * (a 2 × 2 block at each source zoom, the same tiles Cesium would ask for after landing),
   * so sharp imagery is not held back by terrain when the flight ends.
   */
  prefetch: (longitude: number, latitude: number) => void
  /** Stops all pending downloads (when the Earth is destroyed). */
  destroy: () => void
}

/**
 * Creates the terrain provider. `onUnavailable` is called once if the elevation service keeps
 * failing; the caller then returns to the flat (ellipsoid) Earth.
 */
export function createOpenTerrain(onUnavailable: () => void): TerrainHandle {
  const abort = new AbortController()
  const cache = new Map<string, Promise<Pixels | null>>()
  const queue: (() => void)[] = []
  let running = 0
  let failuresInARow = 0
  let unavailable = false

  function runNext(): void {
    while (running < MAX_CONCURRENT_REQUESTS && queue.length > 0) {
      running++
      queue.shift()?.()
    }
  }

  async function download(z: number, x: number, y: number): Promise<Pixels | null> {
    await new Promise<void>((resolve) => {
      queue.push(resolve)
      runNext()
    })
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await fetch(`${TILE_URL}/${z}/${x}/${y}.png`, { signal: abort.signal })
          if (!response.ok) throw new Error(`Elevation tile ${response.status}`)
          const pixels = await decodePng(await response.blob())
          failuresInARow = 0
          return pixels
        } catch (error) {
          if (abort.signal.aborted) return null
          if (attempt === 1) throw error
        }
      }
      return null
    } catch {
      failuresInARow++
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW && !unavailable) {
        unavailable = true
        onUnavailable()
      }
      return null
    } finally {
      running--
      runNext()
    }
  }

  function sourceTile(z: number, x: number, y: number): Promise<Pixels | null> {
    const key = `${z}/${x}/${y}`
    let tile = cache.get(key)
    if (tile === undefined) {
      tile = download(z, x, y)
      // A failed tile is forgotten, so it can be requested again later.
      void tile.then((pixels) => {
        if (pixels === null) cache.delete(key)
      })
      cache.set(key, tile)
      if (cache.size > MAX_CACHED_TILES) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
      }
    } else {
      // Recently used: move to the end (least recently used tiles are dropped first).
      cache.delete(key)
      cache.set(key, tile)
    }
    return tile
  }

  const tilingScheme = new GeographicTilingScheme()

  async function heights(x: number, y: number, level: number): Promise<Float32Array> {
    const result = new Float32Array(GRID * GRID)
    if (unavailable) return result
    const rectangle = tilingScheme.tileXYToRectangle(x, y, level)
    const zoom = sourceZoom(level)
    const worldPixels = TILE_SIZE * 2 ** zoom
    const tilesPerSide = 2 ** zoom

    // Mercator pixel position of every sample.
    const px = new Float64Array(GRID * GRID)
    const py = new Float64Array(GRID * GRID)
    const needed = new Map<string, [number, number]>()
    for (let row = 0; row < GRID; row++) {
      // Row 0 is the northern edge (Cesium heightmap order).
      const latitude = rectangle.north - ((rectangle.north - rectangle.south) * row) / (GRID - 1)
      const clamped = Math.max(
        -MERCATOR_MAX_LATITUDE,
        Math.min(MERCATOR_MAX_LATITUDE, (latitude * 180) / Math.PI),
      )
      const phi = (clamped * Math.PI) / 180
      const mercatorY = (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2
      for (let column = 0; column < GRID; column++) {
        const longitude = rectangle.west + ((rectangle.east - rectangle.west) * column) / (GRID - 1)
        const mercatorX = ((longitude * 180) / Math.PI + 180) / 360
        const index = row * GRID + column
        px[index] = Math.min(Math.max(mercatorX * worldPixels - 0.5, 0), worldPixels - 1)
        py[index] = Math.min(Math.max(mercatorY * worldPixels - 0.5, 0), worldPixels - 1)
        const tx = Math.min(Math.floor(px[index] / TILE_SIZE), tilesPerSide - 1)
        const ty = Math.min(Math.floor(py[index] / TILE_SIZE), tilesPerSide - 1)
        needed.set(`${tx}/${ty}`, [tx, ty])
        // The neighbouring pixel used for interpolation may sit in the next tile.
        const tx2 = Math.min(Math.floor((px[index] + 1) / TILE_SIZE), tilesPerSide - 1)
        const ty2 = Math.min(Math.floor((py[index] + 1) / TILE_SIZE), tilesPerSide - 1)
        needed.set(`${tx2}/${ty}`, [tx2, ty])
        needed.set(`${tx}/${ty2}`, [tx, ty2])
        needed.set(`${tx2}/${ty2}`, [tx2, ty2])
      }
    }

    const tiles = new Map<string, Pixels | null>()
    const loaded = Promise.all(
      [...needed].map(async ([key, [tx, ty]]) => {
        tiles.set(key, await sourceTile(zoom, tx, ty))
      }),
    )
    // Cesium shows a level's sharper imagery only once its terrain is there. If the elevation
    // service is slow, this tile gives up waiting (parent relief, see below) so the imagery is
    // not held back; the download continues and serves the next tiles from the cache.
    let timer = 0
    const slow = new Promise<'slow'>((resolve) => {
      timer = window.setTimeout(() => resolve('slow'), MAX_WAIT_MS)
    })
    const outcome = await Promise.race([loaded, slow])
    window.clearTimeout(timer)
    if (outcome === 'slow') throw new Error('Elevation data is slow for this tile')
    // A source tile could not be downloaded: fail this tile. Cesium then reuses the parent
    // tile's relief (upsampled) instead of showing a flat hole, e.g. in a mountain range.
    if ([...tiles.values()].some((pixels) => pixels === null)) {
      throw new Error('Elevation data not available for this tile')
    }

    // Height of one Mercator pixel (null when its tile is missing).
    const pixelHeight = (gx: number, gy: number): number | null => {
      const tx = Math.min(Math.floor(gx / TILE_SIZE), tilesPerSide - 1)
      const ty = Math.min(Math.floor(gy / TILE_SIZE), tilesPerSide - 1)
      const data = tiles.get(`${tx}/${ty}`)
      if (data === null || data === undefined) return null
      const offset = ((gy - ty * TILE_SIZE) * TILE_SIZE + (gx - tx * TILE_SIZE)) * 4
      return (
        (data[offset] ?? 0) * 256 + (data[offset + 1] ?? 0) + (data[offset + 2] ?? 0) / 256 - 32768
      )
    }

    for (let index = 0; index < GRID * GRID; index++) {
      const x0 = Math.floor(px[index] ?? 0)
      const y0 = Math.floor(py[index] ?? 0)
      const x1 = Math.min(x0 + 1, worldPixels - 1)
      const y1 = Math.min(y0 + 1, worldPixels - 1)
      const fx = (px[index] ?? 0) - x0
      const fy = (py[index] ?? 0) - y0
      const h00 = pixelHeight(x0, y0)
      const h10 = pixelHeight(x1, y0)
      const h01 = pixelHeight(x0, y1)
      const h11 = pixelHeight(x1, y1)
      if (h00 === null || h10 === null || h01 === null || h11 === null) continue
      const height = (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy
      result[index] = Math.max(0, height)
    }
    return result
  }

  const credit = new Credit(TERRAIN_CREDIT, true)
  const provider = new CustomHeightmapTerrainProvider({
    width: GRID,
    height: GRID,
    tilingScheme,
    credit,
    callback: (x, y, level) =>
      level < MIN_TERRAIN_LEVEL ? new Float32Array(GRID * GRID) : heights(x, y, level),
  })

  // Failed tiles are handled above (parent relief) and counted for the flat-Earth fallback;
  // a listener keeps Cesium from logging every one of them to the console.
  const ignoreTileError = () => undefined
  provider.errorEvent.addEventListener(ignoreTileError)

  function prefetch(longitude: number, latitude: number): void {
    if (unavailable || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return
    const phi =
      (Math.max(-MERCATOR_MAX_LATITUDE, Math.min(MERCATOR_MAX_LATITUDE, latitude)) * Math.PI) / 180
    for (const zoom of new Set([sourceZoom(MIN_TERRAIN_LEVEL), sourceZoom(MAX_CITY_LEVEL)])) {
      const tiles = 2 ** zoom
      const fx = ((longitude + 180) / 360) * tiles
      const fy = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * tiles
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      // The neighbouring column and row on the side of the point (the view spans tile edges).
      const x1 = fx - x0 < 0.5 ? x0 - 1 : x0 + 1
      const y1 = Math.min(Math.max(fy - y0 < 0.5 ? y0 - 1 : y0 + 1, 0), tiles - 1)
      for (const x of new Set([x0, x1])) {
        for (const y of new Set([Math.min(y0, tiles - 1), y1])) {
          void sourceTile(zoom, ((x % tiles) + tiles) % tiles, y)
        }
      }
    }
  }

  return {
    provider,
    prefetch,
    destroy: () => {
      provider.errorEvent.removeEventListener(ignoreTileError)
      abort.abort()
      queue.length = 0
    },
  }
}

/** The dataset's full attribution, for Cesium's expandable "Data attribution" panel. */
export function terrainSourceCredits(): Credit[] {
  return TERRAIN_SOURCES.map((text) => new Credit(text, false))
}
