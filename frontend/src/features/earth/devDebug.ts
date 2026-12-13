import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  type CesiumWidget,
  HeadingPitchRange,
  Math as CesiumMath,
  Matrix4,
  SceneTransforms,
} from 'cesium'

/**
 * Development builds only (imported from a branch that Vite removes in production):
 * read-only camera facts for automated browser tests, e.g. "which longitude/latitude is
 * under this pixel?". Returns the function that removes it again.
 */
export function exposeDebugInfo(
  widget: CesiumWidget,
  controller: { currentZoom: () => number; level: number },
): () => void {
  const camera = widget.camera
  let renders = 0
  const removeCounter = widget.scene.postRender.addEventListener(() => {
    renders++
  })
  const debug = {
    /** Frames Cesium actually rendered (requestRenderMode skips frames when nothing changes). */
    renders: () => renders,
    /** Where the centre of the Earth appears on screen (the globe's centre). */
    earthCenter: () => {
      const point = SceneTransforms.worldToWindowCoordinates(widget.scene, Cartesian3.ZERO)
      return point === undefined ? null : { x: point.x, y: point.y }
    },
    /** Raw access for experiments in automated tests (development builds only). */
    scene: () => widget.scene,
    sse: () => widget.scene.globe.maximumScreenSpaceError,
    resolutionScale: () => widget.resolutionScale,
    drawingBuffer: () => ({
      width: widget.scene.drawingBufferWidth,
      height: widget.scene.drawingBufferHeight,
    }),
    maxZoomDistance: () => widget.scene.screenSpaceCameraController.maximumZoomDistance,
    zoom: () => controller.currentZoom(),
    level: () => controller.level,
    camera: () => {
      const position = camera.positionCartographic
      return {
        lon: CesiumMath.toDegrees(position.longitude),
        lat: CesiumMath.toDegrees(position.latitude),
        height: position.height,
        heading: CesiumMath.toDegrees(camera.heading),
        pitch: CesiumMath.toDegrees(camera.pitch),
        roll: CesiumMath.toDegrees(camera.roll),
      }
    },
    pick: (x: number, y: number) => {
      const point = camera.pickEllipsoid(new Cartesian2(x, y))
      if (point === undefined) return null
      const cartographic = Cartographic.fromCartesian(point)
      return {
        lon: CesiumMath.toDegrees(cartographic.longitude),
        lat: CesiumMath.toDegrees(cartographic.latitude),
      }
    },
    viewers: () => document.querySelectorAll('.cesium-widget').length,
    /** Places the camera above a point, looking with a heading/pitch (degrees): for tuning. */
    setView: (lon: number, lat: number, height: number, heading: number, pitch: number) => {
      camera.setView({
        destination: Cartesian3.fromDegrees(lon, lat, height),
        orientation: {
          heading: CesiumMath.toRadians(heading),
          pitch: CesiumMath.toRadians(pitch),
          roll: 0,
        },
      })
      widget.scene.requestRender()
    },
    /** Looks at a point from a heading/pitch (degrees) and range (metres): for tuning views. */
    lookAt: (lon: number, lat: number, heading: number, pitch: number, range: number) => {
      camera.lookAt(
        Cartesian3.fromDegrees(lon, lat),
        new HeadingPitchRange(CesiumMath.toRadians(heading), CesiumMath.toRadians(pitch), range),
      )
      camera.lookAtTransform(Matrix4.IDENTITY)
      widget.scene.requestRender()
    },
  }
  Object.assign(window, { __TRIPLY_EARTH_DEBUG__: debug })
  return () => {
    removeCounter()
    Reflect.deleteProperty(window, '__TRIPLY_EARTH_DEBUG__')
  }
}
