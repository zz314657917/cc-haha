import { test } from 'bun:test'
import { execFileSync } from 'node:child_process'

// Exercise the real components without leaking native module mocks to other suites.
test('Logo and the decorative scanner mark render the bundled desktop robot', () => {
  const script = `
    import assert from 'node:assert/strict'
    import { mock } from 'bun:test'
    mock.module(${JSON.stringify(import.meta.resolve('react-native'))}, () => ({
      Image: 'Image', Text: 'Text', View: 'View', AccessibilityInfo: {}, ActivityIndicator: null,
      Animated: {}, Easing: {}, FlatList: null, Modal: null, Pressable: null, ScrollView: null,
      TextInput: null, useWindowDimensions: () => ({}), Platform: { OS: 'android', select: v => v.android },
    }))
    mock.module(${JSON.stringify(import.meta.resolve('react-native-svg'))}, () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }))
    mock.module(${JSON.stringify(import.meta.resolve('react-native-safe-area-context'))}, () => ({ SafeAreaView: null, useSafeAreaInsets: () => ({}) }))
    mock.module(${JSON.stringify(import.meta.resolve('expo-router'))}, () => ({ router: {} }))
    mock.module(${JSON.stringify(import.meta.resolve('./KeyboardViewport'))}, () => ({ KeyboardViewport: null }))
    mock.module(${JSON.stringify(import.meta.resolve('./theme'))}, () => ({ useTheme: () => ({}) }))
    mock.module(${JSON.stringify(import.meta.resolve('./icons'))}, () => ({ Icon: null }))
    const { Logo } = require(${JSON.stringify(import.meta.resolve('./Logo'))})
    const { BrandMark } = require(${JSON.stringify(import.meta.resolve('./kit'))})
    mock.module(${JSON.stringify(import.meta.resolve('../../assets/luoyeai-mark.png'))}, () => ({ default: 101 }))
    const asset = require(${JSON.stringify(import.meta.resolve('../../assets/luoyeai-mark.png'))})
    const image = Logo({ size: 78 })
    assert.equal(image.type, 'Image')
    assert.equal(image.props.source, asset)
    assert.deepEqual(image.props.style, { width: 78, height: 78 })
    assert.equal(image.props.accessibilityLabel, '落叶AI 标志')
    const scanner = BrandMark({ size: 22 })
    assert.equal(scanner.type, Logo)
    const decorative = scanner.type(scanner.props)
    assert.equal(decorative.props.source, asset)
    assert.equal(decorative.props.style.width, 22)
    assert.equal(decorative.props.accessible, false)
  `
  execFileSync(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] })
})
