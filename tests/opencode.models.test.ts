import { describe, expect, test } from "bun:test"

import { ComposeEnvironment, run } from "./docker/compose"

// The CI image's loader version is unverified locally (Docker unavailable when
// the dual export landed); CI runs this test, and the V2 path was verified on
// the opencode v2.4.5 host instead. If this image turns out to be V1, this is
// the V1 coverage and the host check stays the V2 proof.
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
