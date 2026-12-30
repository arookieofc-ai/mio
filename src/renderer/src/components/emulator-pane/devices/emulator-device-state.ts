import type { SimulatorDeviceRow } from '../session/emulator-pane-types'

export function markSimulatorDeviceState(
  devices: SimulatorDeviceRow[],
  target: string | null | undefined,
  state: string
): SimulatorDeviceRow[] {
  if (!target) {
    return devices
  }

  const exact = devices.find((device) => device.udid === target)
  const named = exact ? [] : devices.filter((device) => device.name === target)
  const selected = exact ?? (named.length === 1 ? named[0] : undefined)
  if (!selected) {
    return devices
  }

  if (selected.state === state) {
    return devices
  }
  return devices.map((device) => (device === selected ? { ...device, state } : device))
}

export function markSimulatorDeviceBooted(
  devices: SimulatorDeviceRow[],
  target: string | null | undefined
): SimulatorDeviceRow[] {
  return markSimulatorDeviceState(devices, target, 'Booted')
}

export function markSimulatorDeviceShutdown(
  devices: SimulatorDeviceRow[],
  target: string | null | undefined
): SimulatorDeviceRow[] {
  return markSimulatorDeviceState(devices, target, 'Shutdown')
}
