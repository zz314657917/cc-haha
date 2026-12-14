import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import app from '../app.json'

const root = join(import.meta.dir, '..')

test('Android launcher uses the desktop mark and a padded adaptive foreground', () => {
  const { android } = app.expo
  expect(readFileSync(join(root, android.icon)).equals(readFileSync(join(root, '../desktop/src/assets/luoyeai-mark.png')))).toBe(true)
  // Check the actual image, not just its filename: cyan eyes inside the circular safe zone.
  const { PNG } = require('pngjs')
  const { width, height, data } = PNG.sync.read(readFileSync(join(root, android.adaptiveIcon.foregroundImage)))
  expect(width).toBe(height)
  let eyes = 0
  let radius = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    if (data[i + 3] < 128) continue
    radius = Math.max(radius, Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2))
    if (y > height / 2 && data[i] < 64 && data[i + 1] > 180 && data[i + 2] > 180) eyes++
  }
  expect(radius / width).toBeLessThan(33 / 108)
  expect(eyes).toBeGreaterThan(100)
})

test('Android config mods write the permission/launcher label and select the robot on both startup paths', async () => {
  const entry = app.expo.plugins.find(p => Array.isArray(p) && p[0] === './plugins/withAndroidBrand')
  expect(Array.isArray(entry)).toBe(true)
  const [plugin, options] = entry as [string, { displayName: string }]
  const { mods } = require(join(root, plugin))({}, options)
  expect(mods.ios).toBeUndefined()
  const platformProjectRoot = mkdtempSync(join(tmpdir(), 'android-brand-'))
  try {
    const modRequest = { projectRoot: root, platformProjectRoot }
    const strings = await mods.android.strings({ modRequest, modResults: { resources: { string: [{ $: { name: 'app_name' }, _: 'cc-haha' }] } } })
    expect(strings.modResults.resources.string).toEqual([{ $: { name: 'app_name' }, _: '落叶AI' }])
    const styles = await mods.android.styles({ modRequest, modResults: { resources: { style: [{ $: { name: 'Theme.App.SplashScreen', parent: 'AppTheme' }, item: [] }] } } })
    const items = styles.modResults.resources.style[0].item
    expect(items).toContainEqual({ $: { name: 'android:windowSplashScreenAnimatedIcon' }, _: '@mipmap/ic_launcher' })
    expect(items).toContainEqual({ $: { name: 'android:windowBackground' }, _: '@drawable/luoyeai_splash' })
    await mods.android.dangerous({ modRequest, modResults: {} })
    const drawable = readFileSync(join(platformProjectRoot, 'app/src/main/res/drawable/luoyeai_splash.xml'), 'utf8')
    expect(drawable).toContain('android:drawable="@mipmap/ic_launcher"')
    expect(drawable).toContain('android:gravity="center"')
  } finally {
    rmSync(platformProjectRoot, { recursive: true, force: true })
  }
})
