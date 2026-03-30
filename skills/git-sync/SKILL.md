---
name: git-sync
description: Sync Git repositories with git pull --ff-only. Scans a base directory for repos matching a URL pattern (e.g. github.com/SleekFlow/*), skips dirty worktrees, and pulls clean repos.
user-invocable: true
command-dispatch: tool
command-tool: git_sync
metadata:
  { "openclaw": { "requires": { "bins": ["git"] }, "emoji": "🔄" } }
---

# git-sync

Sync Git repositories under a configured base directory.

## When to use

- User sends `/git-sync` to sync all matching repos.

## Setup

1. Configure the base directory:

   - `OPENCLAW_GIT_SYNC_BASE` — primary (e.g. `/path/to/workspace-sleekflow`)
   - Or `OPENCLAW_FLOW_REPO_DIR` as fallback

   Add to `~/.openclaw/openclaw.json`:

   ```json
   {
     "env": { "vars": { "OPENCLAW_GIT_SYNC_BASE": "/path/to/your/repos" } }
   }
   ```

   Or use skill config:

   ```json
   {
     "skills": {
       "entries": {
         "git-sync": { "config": { "baseDir": "/path/to/your/repos" } }
       }
     }
   }
   ```

2. If using flow-task: set `OPENCLAW_GIT_SYNC_VIA_SKILL=1` so flow-task skips git-sync when the skill handles it.

## Behavior

- Scans `$BASE/*` for git repos (directories with `.git`)
- Filters to `github.com/SleekFlow/*` only (configurable in core)
- Skips dirty worktrees
- Runs `git pull --ff-only` on clean repos
- Returns: `✅ N synced` / `⏭️ N dirty` / `❌ N failed` / `⚠️ N need rebase`

## Output

- `✅ 3 个已同步` — success
- `⏭️ 2 个有未提交更改` — skipped (dirty)
- `❌ 1 个失败` — pull failed
- `⚠️ 1 个需 rebase` — fast-forward not possible
