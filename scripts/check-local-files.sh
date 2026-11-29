#!/usr/bin/env bash
# 本地开发目录（local/）与代理记忆、私有项目文档不许进仓。
# 查的是已跟踪与已暂存的路径：.gitignore 只挡没跟踪的文件，`git add -f` 或改了 .gitignore 都会漏，这道闸兜底。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
pattern='^(local/|\.claude/|(.*/)?memory/|(.*/)?MEMORY\.md$|.*\.local\.md$|(PROJECT|PRODUCT|ROADMAP|NOTES)[^/]*\.md$)'
bad=$( { git ls-files; git diff --cached --name-only --diff-filter=ACR; } | sort -u | grep -E "$pattern" || true)
if [ -n "$bad" ]; then
  echo "❌ 这些路径属于本地开发目录或代理 / 私有项目文档，不许进仓（放进 local/，或从索引里拿掉：git rm --cached <路径>）："
  echo "$bad" | sed 's/^/  /'
  exit 1
fi
echo "✅ 没有本地开发目录或代理 / 私有项目文档进仓"
