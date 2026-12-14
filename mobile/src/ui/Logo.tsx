import * as Native from 'react-native'

export function Logo({ size = 34, label = '落叶AI 标志' }: { size?: number; label?: string }) {
  return (
    <Native.Image
      source={require('../../assets/luoyeai-mark.png')}
      resizeMode="contain"
      style={{ width: size, height: size }}
      accessible={Boolean(label)}
      accessibilityRole="image"
      accessibilityLabel={label || undefined}
    />
  )
}
