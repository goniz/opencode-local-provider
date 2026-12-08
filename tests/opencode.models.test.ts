import { describe, expect, test } from "bun:test"

import { ComposeEnvironment, run } from "./docker/compose"

// The CI image's loader version is unverified locally (Docker unavailable);
// the export is V2-only ({ id, setup }), so a V1 image fails this test — it
// doubles as the V2 loader check. The opencode 2.4.6 host is the local proof
// via the plugins-dir symlink.
describe("opencode docker integration", () => {
  test("lists the default llama.cpp model after plugin install", () => {
    const compose = new ComposeEnvironment()

    try {
      run("bun", ["run", "build"])
      compose.up(["llamacpp", "opencode"])

      const output = compose.exec(
        "opencode",
        [
          "export HOME=/tmp/opencode-home",
          "mkdir -p \"$HOME\" /tmp/opencode-test",
          "cd /tmp/opencode-test",
          "opencode plugin /workspace",
          "opencode models",
        ].join(" && "),
      )

      expect(output).toContain("llamacpp/")
      expect(output).toContain("LFM2.5-350M")
    } finally {
      compose.down()
    }
  }, 600_000)
})
