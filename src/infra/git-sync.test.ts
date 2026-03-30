import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runCommandWithTimeout } from "../process/exec.js";
import { runGitSync } from "./git-sync.js";

vi.mock("../process/exec.js", () => ({
  runCommandWithTimeout: vi.fn(),
}));

const runMock = vi.mocked(runCommandWithTimeout);

describe("runGitSync", () => {
  it("returns skip when base dir does not exist", async () => {
    const result = await runGitSync({
      baseDir: "/nonexistent/path/xyz",
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("目录不存在");
    expect(runMock).not.toHaveBeenCalled();
  });

  it("returns skip when no git repos in base dir", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "git-sync-test-"));
    try {
      fs.mkdirSync(path.join(tmp, "empty-dir"), { recursive: true });
      const result = await runGitSync({ baseDir: tmp });
      expect(result.message).toContain("未发现可同步的 Git 仓库");
      expect(runMock).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("returns skip when no SleekFlow repos matched", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "git-sync-test-"));
    const repoDir = path.join(tmp, "other-repo");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
    try {
      runMock.mockResolvedValueOnce({
        stdout: "https://github.com/other/repo.git\n",
        stderr: "",
        code: 0,
      } as never);
      const result = await runGitSync({ baseDir: tmp });
      expect(result.matched).toBe(0);
      expect(result.message).toContain("未发现可同步的 SleekFlow 仓库");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("counts success when git pull succeeds", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "git-sync-test-"));
    const repoDir = path.join(tmp, "sleekflow-repo");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
    try {
      runMock
        .mockResolvedValueOnce({
          stdout: "https://github.com/SleekFlow/foo.git\n",
          stderr: "",
          code: 0,
        } as never)
        .mockResolvedValueOnce({ stdout: "", stderr: "", code: 0 } as never)
        .mockResolvedValueOnce({
          stdout: "Already up to date.",
          stderr: "",
          code: 0,
        } as never);
      const result = await runGitSync({ baseDir: tmp });
      expect(result.matched).toBe(1);
      expect(result.success).toBe(1);
      expect(result.message).toContain("已同步");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
