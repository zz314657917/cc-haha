const { copyFile, mkdir } = require('node:fs/promises')
const { join } = require('node:path')
const { AndroidConfig, withStringsXml, withAndroidStyles, withDangerousMod } = require('expo/config-plugins')

module.exports = function withAndroidBrand(config, { displayName }) {
  // Android permission dialogs and launcher labels both read app_name. Keep the shared/iOS name intact.
  config = withStringsXml(config, next => {
    next.modResults = AndroidConfig.Strings.setStringItem([{ $: { name: 'app_name' }, _: displayName }], next.modResults)
    return next
  })
  config = withAndroidStyles(config, next => {
    const parent = { name: 'Theme.App.SplashScreen' }
    for (const [name, value] of Object.entries({
      'android:windowBackground': '@drawable/luoyeai_splash',
      'android:windowSplashScreenBackground': '@android:color/white',
      'android:windowSplashScreenAnimatedIcon': '@mipmap/ic_launcher',
    })) {
      AndroidConfig.Styles.assignStylesValue(next.modResults, { add: true, name, value, parent })
    }
    return next
  })
  return withDangerousMod(config, ['android', async next => {
    const { projectRoot, platformProjectRoot } = next.modRequest
    const drawable = join(platformProjectRoot, 'app/src/main/res/drawable')
    await mkdir(drawable, { recursive: true })
    await copyFile(join(projectRoot, 'assets/android-splash.xml'), join(drawable, 'luoyeai_splash.xml'))
    return next
  }])
}
