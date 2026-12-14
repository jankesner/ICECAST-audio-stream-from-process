import { execFileSync, spawn } from "node:child_process";
import { select } from "@inquirer/prompts";
import loopback from "loopback-capture";

// ==========================================
// CONFIGURATION
// ==========================================

const ICECAST = {
    host: "host.tld",
    port: 80,
    username: "source",
    password: "pass",
    mount: "/mountpoint/source",
    bitrate: "192k"
};

// ==========================================
// PROCESS ENUMERATION
// ==========================================


function getProcesses() {
    const command = `
        $items = Get-Process -ErrorAction SilentlyContinue |
            Select-Object Id, ProcessName, MainWindowTitle

        $json = ConvertTo-Json -InputObject @($items) -Compress -Depth 3

        [Convert]::ToBase64String(
            [System.Text.Encoding]::UTF8.GetBytes($json)
        )
    `;

    const encoded = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", command],
        {
            encoding: "utf8",
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024
        }
    ).trim();

    if (!encoded) {
        return [];
    }

    const json = Buffer.from(encoded, "base64").toString("utf8");
    const result = JSON.parse(json);

    return (Array.isArray(result) ? result : [result])
        .filter(p => p.Id > 0)
        .sort((a, b) =>
            a.ProcessName.localeCompare(b.ProcessName)
        );
}


// ==========================================
// PROCESS SELECTION
// ==========================================

async function selectProcess() {
    const processes = getProcesses();

    if (!processes.length) {
        throw new Error("No processes found.");
    }

    console.log(`\nFound ${processes.length} processes.\n`);

    const pid = await select({
        message: "Select application to stream:",
        pageSize: 20,
        choices: processes.map(p => ({
            name: `${p.ProcessName.padEnd(30)} PID: ${p.Id} ${
                p.MainWindowTitle
                    ? "| " + p.MainWindowTitle
                    : ""
            }`,
            value: p.Id
        }))
    });

    return processes.find(p => p.Id === pid);
}

// ==========================================
// ICECAST URL
// ==========================================

function getIcecastUrl() {
    const user = encodeURIComponent(ICECAST.username);
    const pass = encodeURIComponent(ICECAST.password);

    return `icecast://${user}:${pass}@${ICECAST.host}:${ICECAST.port}${ICECAST.mount}`;
}

// ==========================================
// AUDIO STREAMING
// ==========================================

async function startStreaming(processInfo) {
    const capture = new loopback.LoopbackCapture();

    console.log("\nStarting audio capture...");
    console.log(`Process: ${processInfo.ProcessName}`);
    console.log(`PID: ${processInfo.Id}`);

    const ffmpeg = spawn("ffmpeg", [
        "-hide_banner",
        "-loglevel", "warning",

        // Input: PCM from selected process
        "-f", "s16le",
        "-ar", "48000",
        "-ac", "2",
        "-i", "pipe:0",

        // MP3 encoding
        "-vn",
        "-c:a", "libmp3lame",
        "-b:a", ICECAST.bitrate,

        // Icecast output
        "-content_type", "audio/mpeg",
        "-f", "mp3",
        getIcecastUrl()

    ], {
        stdio: ["pipe", "ignore", "inherit"],
        windowsHide: true
    });

    ffmpeg.on("error", error => {
        console.error("FFmpeg error:", error.message);
    });

    ffmpeg.on("close", code => {
        console.log(`FFmpeg stopped (code: ${code})`);
    });

    // Capture selected application's audio
    capture.start(processInfo.Id, chunk => {
        if (ffmpeg.stdin.writable) {
            ffmpeg.stdin.write(chunk);
        }
    });

    console.log("\nStreaming to Icecast!");
    console.log(
        `http://${ICECAST.host}:${ICECAST.port}${ICECAST.mount}`
    );
    console.log("\nPress CTRL+C to stop.\n");

    // Graceful shutdown
    const shutdown = () => {
        console.log("\nStopping stream...");

        capture.stop();

        if (!ffmpeg.stdin.destroyed) {
            ffmpeg.stdin.end();
        }

        setTimeout(() => {
            if (!ffmpeg.killed) {
                ffmpeg.kill();
            }
            process.exit(0);
        }, 1000);
    };

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
}

// ==========================================
// MAIN
// ==========================================

async function main() {
    try {
        const selected = await selectProcess();
        await startStreaming(selected);
    } catch (error) {
        console.error("\nError:", error.message);
        process.exitCode = 1;
    }
}

main();
