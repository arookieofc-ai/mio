import { expect, it } from 'vitest'
import {
  parseLauncherActivity,
  queryLauncherActivitiesArgs,
  startActivityArgs,
  startLauncherActivityArgs
} from './android-app-control'

it('picks the package launcher component and ignores other activities', () => {
  const output = [
    'priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true',
    '  com.example.app/.MainActivity  ',
    'com.other.app/.MainActivity'
  ].join('\r\n')
  expect(parseLauncherActivity(output, 'com.example.app')).toBe('com.example.app/.MainActivity')
  expect(parseLauncherActivity('No activities found', 'com.example.app')).toBeNull()
})

it('quotes component and package arguments so adb shell keeps $ in nested class names', () => {
  const component = 'com.example.app/.Outer$Inner'
  expect(startActivityArgs('emulator-5554', component).at(-1)).toBe(
    "'com.example.app/.Outer$Inner'"
  )
  expect(startLauncherActivityArgs('emulator-5554', component).at(-1)).toBe(
    "'com.example.app/.Outer$Inner'"
  )
  expect(queryLauncherActivitiesArgs('emulator-5554', 'com.example.$app').at(-1)).toBe(
    "'com.example.$app'"
  )
})
