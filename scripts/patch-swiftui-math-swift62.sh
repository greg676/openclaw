#!/usr/bin/env bash
# Patch swiftui-math for Swift 6.2 + standalone toolchain compatibility:
# - @Entry in extensions is disallowed in Swift 6.2 -> use manual EnvironmentKey
# - #Preview requires Xcode's PreviewsMacros -> wrap in #if false when building with swift.org toolchain
# Apply after swift package resolve, before swift build.
set -euo pipefail

MACOS_DIR="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../apps/macos" && pwd)}"
SWIFTUI_MATH="${MACOS_DIR}/.build/checkouts/swiftui-math/Sources/SwiftUIMath"

if [[ ! -d "${SWIFTUI_MATH}" ]]; then
  echo "swiftui-math not found (run swift package resolve first)"
  exit 0
fi

# 1) Font.swift - replace @Entry with manual EnvironmentKey
FONT_SWIFT="${SWIFTUI_MATH}/Font.swift"
if [[ -f "${FONT_SWIFT}" ]] && ! grep -q "MathFontKey" "${FONT_SWIFT}" 2>/dev/null; then
  chmod u+w "${FONT_SWIFT}" 2>/dev/null || true
  perl -i -0pe 's/extension EnvironmentValues \{\n  @Entry var mathFont = Math\.Font\(name: \.latinModern, size: 20\)\n\}/private struct MathFontKey: EnvironmentKey {\n  static let defaultValue: Math.Font = Math.Font(name: .latinModern, size: 20)\n}\n\nextension EnvironmentValues {\n  var mathFont: Math.Font {\n    get { self[MathFontKey.self] }\n    set { self[MathFontKey.self] = newValue }\n  }\n}/s' "${FONT_SWIFT}"
fi

# 2) RenderingMode.swift - same @Entry fix
RENDER_SWIFT="${SWIFTUI_MATH}/RenderingMode.swift"
if [[ -f "${RENDER_SWIFT}" ]] && grep -q "@Entry" "${RENDER_SWIFT}" 2>/dev/null; then
  chmod u+w "${RENDER_SWIFT}" 2>/dev/null || true
  perl -i -0pe 's/extension EnvironmentValues \{\n  @Entry var mathRenderingMode: Math\.RenderingMode = \.monochrome\n\}/private struct MathRenderingModeKey: EnvironmentKey {\n  static let defaultValue: Math.RenderingMode = .monochrome\n}\n\nextension EnvironmentValues {\n  var mathRenderingMode: Math.RenderingMode {\n    get { self[MathRenderingModeKey.self] }\n    set { self[MathRenderingModeKey.self] = newValue }\n  }\n}/s' "${RENDER_SWIFT}"
fi

# 3) TypesettingStyle.swift - same @Entry fix
TYPESET_SWIFT="${SWIFTUI_MATH}/TypesettingStyle.swift"
if [[ -f "${TYPESET_SWIFT}" ]] && grep -q "@Entry" "${TYPESET_SWIFT}" 2>/dev/null; then
  chmod u+w "${TYPESET_SWIFT}" 2>/dev/null || true
  perl -i -0pe 's/extension EnvironmentValues \{\n  @Entry var mathTypesettingStyle: Math\.TypesettingStyle = \.display\n\}/private struct MathTypesettingStyleKey: EnvironmentKey {\n  static let defaultValue: Math.TypesettingStyle = .display\n}\n\nextension EnvironmentValues {\n  var mathTypesettingStyle: Math.TypesettingStyle {\n    get { self[MathTypesettingStyleKey.self] }\n    set { self[MathTypesettingStyleKey.self] = newValue }\n  }\n}/s' "${TYPESET_SWIFT}"
fi

# 4) Math.swift - disable #Preview (requires Xcode PreviewsMacros, not in swift.org toolchain)
MATH_SWIFT="${SWIFTUI_MATH}/Math.swift"
if [[ -f "${MATH_SWIFT}" ]] && grep -q "#Preview" "${MATH_SWIFT}" 2>/dev/null && ! grep -q "#if false.*#Preview" "${MATH_SWIFT}" 2>/dev/null; then
  chmod u+w "${MATH_SWIFT}" 2>/dev/null || true
  # Insert #if false before first #Preview, add #endif after last Preview block
  perl -i -0pe 's/^(\}\n\n)(#Preview\()/\1#if false\n$2/s; s/(\n#Preview\("[^"]*"\) \{[^}]*\}\s*)\n(\s*)$/\1\n#endif\n$2/s' "${MATH_SWIFT}" || true
fi

echo "swiftui-math patched for Swift 6.2"
