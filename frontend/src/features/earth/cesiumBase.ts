/**
 * Tells CesiumJS where its static files (web workers, star textures, …) are served:
 * /cesium/ — see the cesiumStaticFiles plugin in vite.config.ts.
 *
 * Must run before the `cesium` module is evaluated, so it lives in its own module that
 * EarthViewer imports first (ES modules are evaluated in import order).
 */
declare global {
  interface Window {
    CESIUM_BASE_URL?: string
  }
}

window.CESIUM_BASE_URL = `${import.meta.env.BASE_URL}cesium/`

export {}
