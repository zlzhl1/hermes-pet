import { powerMonitor, type Rectangle, screen } from 'electron'

interface Lifecycle {
  settle: (previousDisplays: Rectangle[]) => void
  restore: () => void
}

/** Stop pointer/physics clocks before sleep or a topology change; never replay slept time. */
export function bindVideoPetLifecycle(host: Lifecycle) {
  let displaysBefore = screen.getAllDisplays().map(display => display.bounds)

  const topology = () => {
    host.settle(displaysBefore)
    displaysBefore = screen.getAllDisplays().map(display => display.bounds)
    host.restore()
  }

  const suspend = () => host.settle(displaysBefore)
  const resume = topology
  screen.on('display-added', topology)
  screen.on('display-removed', topology)
  screen.on('display-metrics-changed', topology)
  powerMonitor.on('suspend', suspend)
  powerMonitor.on('lock-screen', suspend)
  powerMonitor.on('resume', resume)
  powerMonitor.on('unlock-screen', resume)

  return () => {
    screen.removeListener('display-added', topology)
    screen.removeListener('display-removed', topology)
    screen.removeListener('display-metrics-changed', topology)
    powerMonitor.removeListener('suspend', suspend)
    powerMonitor.removeListener('lock-screen', suspend)
    powerMonitor.removeListener('resume', resume)
    powerMonitor.removeListener('unlock-screen', resume)
  }
}
