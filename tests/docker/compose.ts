import { randomUUID } from "node:crypto"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../..", import.meta.url))
const composeFile = fileURLToPath(new URL("./compose.providers.yml", import.meta.url))

export function run(command: string, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env: {
      ...process.env,
      ...env,
    },
    encoding: "utf8",
  })

  if (result.status === 0) return result.stdout

  throw new Error(
    [`Command failed: ${command} ${args.join(" ")}`, result.stdout.trim(), result.stderr.trim()]
      .filter(Boolean)
      .join("\n\n"),
  )
}

function runStreaming(command: string, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env: {
      ...process.env,
      ...env,
    },
    stdio: "inherit",
  })

  if (result.status === 0) return

  throw new Error(`Command failed: ${command} ${args.join(" ")}`)
}

export class ComposeEnvironment {
  readonly env = {
    COMPOSE_PROJECT_NAME: `provider-tests-${randomUUID().slice(0, 8)}`,
  }

  up(services?: string[]) {
    runStreaming(
      "docker",
      ["compose", "-f", composeFile, "up", "-d", "--wait", ...(services?.length ? services : [])],
      this.env,
    )
  }

  down() {
    spawnSync("docker", ["compose", "-f", composeFile, "down", "-v"], {
      cwd: root,
      env: {
        ...process.env,
        ...this.env,
      },
      encoding: "utf8",
    })
  }

  private containerID(service: string) {
    const containerID = run(
      "docker",
      [
        "ps",
        "--filter",
        `label=com.docker.compose.project=${this.env.COMPOSE_PROJECT_NAME}`,
        "--filter",
        `label=com.docker.compose.service=${service}`,
        "--format",
        "{{.ID}}",
      ],
      this.env,
    )
      .trim()
      .split("\n")[0]

    if (!containerID) throw new Error(`No running container found for service: ${service}`)

    return containerID
  }

  serviceURL(service: string, port: number) {
    // The published host port is the only address guaranteed routable from
    // the test process (colima and other VM-backed docker hosts do not route
    // container subnet IPs; CI and docker desktop do, and published ports
    // work everywhere).
    const hostPort = run(
      "docker",
      [
        "inspect",
        "-f",
        `{{(index .NetworkSettings.Ports "${port}/tcp" 0).HostPort}}`,
        this.containerID(service),
      ],
      this.env,
    ).trim()

    return `http://127.0.0.1:${hostPort}`
  }

  exec(service: string, script: string) {
    return run(
      "docker",
      ["compose", "-f", composeFile, "exec", "-T", service, "sh", "-lc", script],
      this.env,
    )
  }
}
