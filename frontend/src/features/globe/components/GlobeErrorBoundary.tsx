import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface GlobeErrorBoundaryProps {
  fallback: ReactNode
  children: ReactNode
}

interface GlobeErrorBoundaryState {
  hasError: boolean
}

/**
 * Catches errors thrown while loading or rendering the 3D globe and shows the fallback instead,
 * so a WebGL problem never breaks the rest of the page. (React requires a class for this.)
 */
class GlobeErrorBoundary extends Component<GlobeErrorBoundaryProps, GlobeErrorBoundaryState> {
  state: GlobeErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): GlobeErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('The 3D globe failed to load.', error, info.componentStack)
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children
  }
}

export default GlobeErrorBoundary
