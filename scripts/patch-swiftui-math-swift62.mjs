#!/usr/bin/env node
/**
 * Patch swiftui-math for Swift 6.2 + standalone toolchain compatibility:
 * - @Entry in extensions is disallowed in Swift 6.2 -> use manual EnvironmentKey
 * - #Preview requires Xcode's PreviewsMacros -> wrap in #if false
 * Apply after swift package resolve, before swift build.
 */
import fs from "node:fs";
import path from "node:path";

const macosDir = process.argv[2] || path.join(process.cwd(), "apps/macos");
const swiftuiMath = path.join(macosDir, ".build/checkouts/swiftui-math/Sources/SwiftUIMath");

if (!fs.existsSync(swiftuiMath)) {
  console.log("swiftui-math not found (run swift package resolve first)");
  process.exit(0);
}

function patchFile(filePath, replacements) {
  if (!fs.existsSync(filePath)) return false;
  let content = fs.readFileSync(filePath, "utf8");
  let changed = false;
  for (const [from, to] of replacements) {
    if (content.includes(from)) {
      content = content.replace(from, to);
      changed = true;
    }
  }
  if (changed) {
    fs.chmodSync(filePath, 0o644);
    fs.writeFileSync(filePath, content);
  }
  return changed;
}

// 1) Font.swift
const fontPath = path.join(swiftuiMath, "Font.swift");
patchFile(fontPath, [
  [
    `extension EnvironmentValues {
  @Entry var mathFont = Math.Font(name: .latinModern, size: 20)
}`,
    `private struct MathFontKey: EnvironmentKey {
  static let defaultValue: Math.Font = Math.Font(name: .latinModern, size: 20)
}

extension EnvironmentValues {
  var mathFont: Math.Font {
    get { self[MathFontKey.self] }
    set { self[MathFontKey.self] = newValue }
  }
}`,
  ],
]);

// 2) RenderingMode.swift
const renderPath = path.join(swiftuiMath, "RenderingMode.swift");
patchFile(renderPath, [
  [
    `extension EnvironmentValues {
  @Entry var mathRenderingMode: Math.RenderingMode = .monochrome
}`,
    `private struct MathRenderingModeKey: EnvironmentKey {
  static let defaultValue: Math.RenderingMode = .monochrome
}

extension EnvironmentValues {
  var mathRenderingMode: Math.RenderingMode {
    get { self[MathRenderingModeKey.self] }
    set { self[MathRenderingModeKey.self] = newValue }
  }
}`,
  ],
]);

// 3) TypesettingStyle.swift
const typesetPath = path.join(swiftuiMath, "TypesettingStyle.swift");
patchFile(typesetPath, [
  [
    `extension EnvironmentValues {
  @Entry var mathTypesettingStyle: Math.TypesettingStyle = .display
}`,
    `private struct MathTypesettingStyleKey: EnvironmentKey {
  static let defaultValue: Math.TypesettingStyle = .display
}

extension EnvironmentValues {
  var mathTypesettingStyle: Math.TypesettingStyle {
    get { self[MathTypesettingStyleKey.self] }
    set { self[MathTypesettingStyleKey.self] = newValue }
  }
}`,
  ],
]);

// 4) Math.swift - wrap all #Preview blocks in #if false
const mathPath = path.join(swiftuiMath, "Math.swift");
if (fs.existsSync(mathPath)) {
  let mathContent = fs.readFileSync(mathPath, "utf8");
  if (mathContent.includes("#Preview") && !mathContent.includes("#if false\n#Preview")) {
    const firstPreview = mathContent.indexOf("#Preview(");
    if (firstPreview > 0) {
      const before = mathContent.slice(0, firstPreview);
      const previews = mathContent.slice(firstPreview);
      const patched = before + "#if false\n" + previews + "\n#endif\n";
      fs.chmodSync(mathPath, 0o644);
      fs.writeFileSync(mathPath, patched);
    }
  }
}

// 5) Peekaboo - fix Logger concurrency: use local logger in static methods
const peekabooHostPath = path.join(
  macosDir,
  ".build/checkouts/Peekaboo/Core/PeekabooCore/Sources/PeekabooBridge/PeekabooBridgeHost.swift"
);
if (fs.existsSync(peekabooHostPath)) {
  let content = fs.readFileSync(peekabooHostPath, "utf8");
  if (content.includes("nonisolated static let logger")) {
    content = content.replace(
      "    private nonisolated static let logger = Logger(subsystem: \"boo.peekaboo.bridge\", category: \"host\")\n\n",
      ""
    );
    content = content.replace(
      "    {\n        while !Task.isCancelled {\n            var addr = sockaddr()",
      "    {\n        let logger = Logger(subsystem: \"boo.peekaboo.bridge\", category: \"host\")\n        while !Task.isCancelled {\n            var addr = sockaddr()"
    );
    content = content.replace(
      "    {\n        let peer = self.peerInfoIfAllowed(fd: fd, allowedTeamIDs: allowedTeamIDs)",
      "    {\n        let logger = Logger(subsystem: \"boo.peekaboo.bridge\", category: \"host\")\n        let peer = self.peerInfoIfAllowed(fd: fd, allowedTeamIDs: allowedTeamIDs)"
    );
    content = content.replace(
      "    private nonisolated static func peerInfoIfAllowed(fd: Int32, allowedTeamIDs: Set<String>) -> PeekabooBridgePeer? {\n        var pid: pid_t = 0",
      "    private nonisolated static func peerInfoIfAllowed(fd: Int32, allowedTeamIDs: Set<String>) -> PeekabooBridgePeer? {\n        let logger = Logger(subsystem: \"boo.peekaboo.bridge\", category: \"host\")\n        var pid: pid_t = 0"
    );
    content = content.replace(/self\.logger\./g, "logger.");
    fs.chmodSync(peekabooHostPath, 0o644);
    fs.writeFileSync(peekabooHostPath, content);
  }
}

console.log("swiftui-math + deps patched for Swift 6.2");
