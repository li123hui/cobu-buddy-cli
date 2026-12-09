#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "========================================"
echo "  Antigravity CLI Manager - macOS 一键构建"
echo "========================================"
echo

if bash "$SCRIPT_DIR/build-mac.sh"; then
  echo
  echo "✅ 构建成功！根目录下的应用已更新。"
else
  echo
  echo "❌ 构建失败，请查看上方报错信息。"
fi

echo
read -r -p "按回车键关闭窗口..."
