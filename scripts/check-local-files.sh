#!/usr/bin/env bash
# 本地开发目录（local/）、本机工具的说明与配置、私有项目文档不许进仓。
# 查的是已跟踪与已暂存的路径：.gitignore 只挡没跟踪的文件，`git add -f` 或改了 .gitignore 都会漏，这道闸兜底。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
pattern='^(local/|(.*/)?memory/|(.*/)?MEMORY\.md$|.*\.local\.md$|(PROJECT|PRODUCT|ROADMAP|NOTES)[^/]*\.md$)'
paths=$( { git ls-files; git diff --cached --name-only --diff-filter=ACR; } | sort -u)
# 仓根的说明文件与点开头的目录只收列出来的几样：本机工具的说明与配置都落在这两处，不进仓
stray=$(echo "$paths" | grep -E '^([^/]+\.md$|\.[^/]+/)' | grep -vE '^((README|README\.en|CONTRIBUTING|CHANGELOG)\.md$|\.github/)' || true)
bad=$( { echo "$paths" | grep -E "$pattern" || true; echo "$stray"; } | sed '/^$/d' | sort -u)
if [ -n "$bad" ]; then
  echo "❌ 这些路径属于本地开发目录、本机工具文件或私有项目文档，不许进仓（放进 local/，或从索引里拿掉：git rm --cached <路径>）："
  echo "$bad" | sed 's/^/  /'
  exit 1
fi
echo "✅ 没有本地开发目录、本机工具文件或私有项目文档进仓"
