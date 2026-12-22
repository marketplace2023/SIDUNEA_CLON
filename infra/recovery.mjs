import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const [command, point = "latest"] = process.argv.slice(2);
const archive = process.env.AGD_ARCHIVE_VOLUME;
if (!archive || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/.test(archive))
  throw Error("AGD_ARCHIVE_VOLUME required");
const compose = [
  "compose",
  "--env-file",
  ".env",
  "-f",
  "infra/compose.yaml",
  "-f",
  "infra/compose.recovery.yaml",
  ...(process.env.AGD_RESTORED_VOLUME
    ? ["-f", "infra/compose.restored.yaml"]
    : []),
];
function docker(args, script) {
  const input = script
    ? readFileSync(
        new URL("./postgres/" + script + ".sh", import.meta.url),
        "utf8",
      ).replaceAll("\r\n", "\n")
    : undefined;
  return execFileSync("docker", args, {
    input,
    stdio: ["pipe", "pipe", "inherit"],
    encoding: "utf8",
  }).trim();
}
if (command === "up") {
  console.log(docker([...compose, "up", "-d", "--wait", "postgres"]));
} else if (command === "status") {
  docker(["volume", "inspect", archive]);
  console.log(
    docker([
      "run",
      "--rm",
      "--network",
      "none",
      "--user",
      "postgres",
      "--mount",
      "type=volume,source=" + archive + ",target=/archive,readonly",
      "postgres:18",
      "bash",
      "-ec",
      `
    cd /archive
    point=$(ls -1 points | LC_ALL=C sort | tail -1)
    [[ $point =~ ^[0-9]{8}T[0-9]{15}Z$ ]] || { echo "No recovery point" >&2; exit 1; }
    read -r base < "points/$point"
    test -s "base/$base/backup_manifest"
    epoch=$(date -u -d "\${point:0:8} \${point:9:2}:\${point:11:2}:\${point:13:2}" +%s)
    age=$(($(date +%s) - epoch))
    echo "point=$point age_seconds=$age RPO=900" >&2
    (( age >= 0 && age <= 900 ))
  `,
    ]),
  );
} else if (command === "base" || command === "point") {
  const container = docker([...compose, "ps", "-q", "postgres"]);
  const mounted = docker([
    "inspect",
    "--format",
    '{{range .Mounts}}{{if eq .Destination "/archive"}}{{.Name}}{{end}}{{end}}',
    container,
  ]);
  if (mounted !== archive) throw Error("Unexpected archive volume");
  console.log(
    docker(
      [
        ...compose,
        "exec",
        "-T",
        "-u",
        "postgres",
        "postgres",
        "bash",
        "-se",
        "--",
        command,
      ],
      "backup",
    ),
  );
} else if (command === "drill" || command === "restore") {
  const start = Date.now();
  const files = realpathSync(process.env.FILES_BACKUP_DIR);
  const volume = "agd-restored-" + randomUUID();
  docker(["volume", "inspect", archive]);
  const persist = command === "restore";
  if (persist)
    console.log("Destino nuevo (usar solo tras verificación):", volume);
  const output = docker(
    [
      "run",
      "--rm",
      "-i",
      "--network",
      "none",
      "--mount",
      "type=volume,source=" + archive + ",target=/archive,readonly",
      "--mount",
      "type=bind,source=" + files + ",target=/documents,readonly",
      ...(persist ? ["-v", volume + ":/var/lib/postgresql"] : []),
      "postgres:18",
      "bash",
      "-ec",
      'install -d -m 700 -o postgres -g postgres "$PGDATA"; exec gosu postgres bash -se -- "$1"',
      "_",
      point,
    ],
    "restore",
  );
  const match = /^verified (\d{8}T\d{15}Z) (\d{8}T\d{15}Z) (\d+)$/.exec(
    output.split("\n").at(-1),
  );
  if (!match) throw Error("Missing recovery evidence");
  const report = {
    archive,
    point: match[1],
    base: match[2],
    references: Number(match[3]),
    seconds: Math.ceil((Date.now() - start) / 1000),
    verifiedAt: new Date().toISOString(),
  };
  console.log(report);
  const dest = join(files, "last-verified.json");
  const temp = dest + "." + randomUUID();
  writeFileSync(temp, JSON.stringify(report), { flag: "wx", mode: 0o600 });
  renameSync(temp, dest);
  if (report.seconds > 14400) throw Error("RTO > 4 h");
} else
  throw Error(
    "Usage: pnpm recovery up|base|point|status|drill|restore [point]",
  );
