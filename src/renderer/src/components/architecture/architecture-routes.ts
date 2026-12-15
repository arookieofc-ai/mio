import { useEffect, useState } from 'react'
import type { RoutingScene } from './architecture-layout'

function loadArchitectureRouter() {
  return import('./route-architecture')
}

export function useArchitectureRoutes(scene: RoutingScene) {
  const [result, setResult] = useState<{ scene: RoutingScene; paths: string[] }>()
  useEffect(() => {
    if (scene.edges.length === 0) {
      return
    }
    let live = true
    const fallback = () => {
      void loadArchitectureRouter()
        .then(({ routeArchitecture }) => {
          if (live) {
            setResult({ scene, paths: routeArchitecture(scene) })
          }
        })
        .catch(() => undefined)
    }
    let worker: Worker
    try {
      worker = new Worker(new URL('./architecture-routing.worker.ts', import.meta.url), {
        type: 'module'
      })
    } catch {
      fallback()
      return () => {
        live = false
      }
    }
    const timeout = setTimeout(() => worker.terminate(), 8000)
    worker.onerror = () => {
      clearTimeout(timeout)
      worker.terminate()
      fallback()
    }
    worker.onmessage = ({ data }: MessageEvent<string[]>) => {
      setResult({ scene, paths: data })
      clearTimeout(timeout)
      worker.terminate()
    }
    worker.postMessage(scene)
    return () => {
      live = false
      clearTimeout(timeout)
      worker.terminate()
    }
  }, [scene])
  return result?.scene === scene ? result.paths : undefined
}
