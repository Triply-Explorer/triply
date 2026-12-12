import { CanvasTexture, SRGBColorSpace } from 'three'

/** The subset of GeoJSON used by land-50m.geojson: one Polygon per feature. */
export interface LandGeoJson {
  features: { geometry: { coordinates: number[][][] } }[]
}

const TEXTURE_WIDTH = 2048
const TEXTURE_HEIGHT = TEXTURE_WIDTH / 2

// Temporary palette, to be replaced by the design system.
const OCEAN_COLOR = '#2d6274'
const LAND_COLOR = '#ebe3d1'
const COASTLINE_COLOR = '#c8bc9f'
const GRATICULE_COLOR = 'rgba(255, 255, 255, 0.07)'

// Equirectangular projection: longitude −180…180 → x 0…width, latitude 90…−90 → y 0…height.
function toCanvasX(longitude: number): number {
  return ((longitude + 180) / 360) * TEXTURE_WIDTH
}

function toCanvasY(latitude: number): number {
  return ((90 - latitude) / 180) * TEXTURE_HEIGHT
}

/** Draws oceans, a 30° latitude/longitude grid and the land polygons onto a canvas. */
function drawEarthMap(land: LandGeoJson): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = TEXTURE_WIDTH
  canvas.height = TEXTURE_HEIGHT
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('2D canvas is not supported')
  }

  context.fillStyle = OCEAN_COLOR
  context.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT)

  context.strokeStyle = GRATICULE_COLOR
  context.lineWidth = 1.5
  context.beginPath()
  for (let longitude = -150; longitude < 180; longitude += 30) {
    context.moveTo(toCanvasX(longitude), 0)
    context.lineTo(toCanvasX(longitude), TEXTURE_HEIGHT)
  }
  for (let latitude = -60; latitude <= 60; latitude += 30) {
    context.moveTo(0, toCanvasY(latitude))
    context.lineTo(TEXTURE_WIDTH, toCanvasY(latitude))
  }
  context.stroke()

  // One path for all land; "evenodd" keeps holes (inner rings) open.
  context.beginPath()
  for (const feature of land.features) {
    for (const ring of feature.geometry.coordinates) {
      ring.forEach(([longitude, latitude], index) => {
        const x = toCanvasX(longitude)
        const y = toCanvasY(latitude)
        if (index === 0) {
          context.moveTo(x, y)
        } else {
          context.lineTo(x, y)
        }
      })
      context.closePath()
    }
  }
  context.fillStyle = LAND_COLOR
  context.fill('evenodd')
  context.strokeStyle = COASTLINE_COLOR
  context.lineWidth = 1.5
  context.stroke()

  return canvas
}

export function createEarthTexture(land: LandGeoJson): CanvasTexture {
  const texture = new CanvasTexture(drawEarthMap(land))
  texture.colorSpace = SRGBColorSpace
  // Sharper map near the edge of the globe; Three.js caps it at what the GPU supports.
  texture.anisotropy = 8
  return texture
}
