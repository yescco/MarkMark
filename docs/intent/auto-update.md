# MarkMark Auto-Update — Statement of Intent

- **Date**: 2026-12-07
- **Status**: Confirmed

## Intent Summary

- **Outcome**: 为 MarkMark 接入基于 Tauri 官方 updater 的应用内自动更新（启动静默检查、标题栏轻量提示、点击后下载安装并重启），并配置 GitHub Actions 自动编译、签名、生成 `latest.json` 并发布到 GitHub Release。
- **User**: 开发者本人以及使用 MarkMark Windows 桌面端的用户。
- **Why now**: 软件将按语义化版本 `x.y.z` 在 GitHub Release 持续发布，希望打通“推标签自动发版 -> 客户端一键无缝升级”的闭环，避免手动去网页下载覆盖和本地手写 `latest.json`。
- **Success**: 推送语义化版本标签后，GitHub Actions 自动生成带签名产物与 `latest.json` 的 Release；旧版 MarkMark 启动后台静默检查到新版后，仅在标题栏出现轻量更新按钮，点击后下载并自动安装重启到新版本（无更新或离线时静默忽略、不弹窗打扰）。
- **Constraint**: 基于 Windows 平台与 MarkMark 极简无打扰定位（不阻塞启动、重启前保持静默保存/热退出不弹窗），且需一次性生成并妥善保存 Tauri 更新签名密钥（私钥配置到 GitHub Secrets）。
- **Out of scope**: 暂不做 macOS/Linux 多平台构建、不做独立设置页或手动“检查更新”菜单、不在未点击时后台预下载安装包、不做强制更新弹窗或国内镜像源/加速代理。

## Key Behavioral Decisions (Confirmed)

1. **升级方式与发布链路**：
   - 客户端采用 Tauri 官方 updater 方案（应用内自动下载、验签、安装并重启）。
   - 发布端采用 GitHub Actions 自动化流程，按语义化版本 `x.y.z` 在 GitHub Release 发布带签名的 Windows 安装产物及 `latest.json`。
2. **客户端触发与交互**：
   - 应用启动时在后台静默检查更新，不阻塞启动；无更新、离线或检查失败时静默忽略，不弹报错窗口。
   - 检测到新版本后，仅在极简标题栏显示轻量提示按钮，不主动预下载，也不弹出模态提醒框。
   - 用户主动点击标题栏更新按钮后，开始下载更新包并在完成后自动安装、重启应用（保持 MarkMark 原有的静默保存与零弹窗热退出体验）。
