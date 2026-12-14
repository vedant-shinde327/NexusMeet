import { JobRestartPolicy } from "livekit-server-sdk";
import { version } from "mongoose";

const DEFAULT_RUNNER_URL =
    process.env.CODE_RUNNER_URL ||
    "https://api.onlinecompiler.io/api/v2/piston/execute";

export const SUPPORTED_LANGUAGES = {
    javascript: { pistonLang: "javascript", version: "*", fileName: "main.js" },
    python: { pistonLang: "python", version: "*", fileName: "main.py" },
    cpp: { pistonLang: "cpp", version: "*", fileName: "main.cpp" },
    java: { pistonLang: "java", version: "*", fileName: "Main.java" },
    c: { pistonLang: "c", version: "*", fileName: "main.c" },
};

const MAX_OUTPUT_CHARS = 16000;

function truncateOutput(str = "") {
    if (typeof str !== "string") return "";
    if (str.length <= MAX_OUTPUT_CHARS) return str;
    return str.slice(0, MAX_OUTPUT_CHARS) + "\n... [output truncated at 16kB]";
}

export async function executeSandboxedCode({ language, code, stdin = "" }) {
    const langConfig = SUPPORTED_LANGUAGES[language];
    if (!langConfig) {
        throw new Error(`Unsupported Language: ${language}`);
    }

    const apiKey = process.env.CODE_RUNNER_API_KEY;
    if (!apiKey) {
        throw new Error(
            "Server code execution is not configured (missing CODE_RUNNER_API_KEY)."
        );
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const startedAt = Date.now();
    try {
        const response = await fetch(DEFAULT_RUNNER_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: apiKey,
            },
            body: JSON.stringify({
                language: langConfig.pistonLang,
                version: langConfig.version,
                files: [{ name: langConfig.fileName, content: code }],
                stdin: String(stdin).slice(0, 8000),
                run_timeout: 5000,
            }),
            signal: controller.signal,
        });

        if (!response.ok) {
            const errText = await response.text().catch(() => "");
            throw new Error(`Execution provider returned HTTP ${response.status}: ${errText.slice(0, 200)}`);
        }

        const data = await response.json();
        const compileStderr = data.compile?.stderr || "";
        const runStdout = data.run?.stdout || "";
        const runStderr = data.run?.stderr || "";
        const exitCode = data.compile?.code && data.compile.code !== 0
            ? data.compile.code
            : (data.run?.code ?? 0);

        return {
            language,
            stdout: truncateOutput(runStdout),
            stderr: truncateOutput([compileStderr, runStderr].filter(Boolean).join("\n")),
            exitCode,
            durationMs: Date.now() - startedAt,
        };
    } catch (err) {
        if (err.name === "AbortError") {
            return {
                stdout: "",
                stderr: "Execution timed out (exceeded 12 seconds). Check for infinite loops.",
                exitCode: 124,
                durationMs: Date.now() - startedAt,
            };
        }
        throw err;
    }finally {
        clearTimeout(timeoutId);
    }
}