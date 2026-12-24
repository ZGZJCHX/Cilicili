# Cilicili

第三方哔哩哔哩 Windows 桌面客户端 · [English](#english) · [下载](https://github.com/ZGZJCHX/Cilicili/releases/latest)

由于 B 站 Windows 桌面客户端使用体验过于差，一气之下怒写出这个美丽的桌面客户端。

设计采用苹果的有色玻璃为原料，B 站客户端为主题重新搭建。使用上对于原客户端用户来说几乎没有学习成本。程序在后台运行时性能占用极低，更好的外观并未带来更大的性能损耗。针对平时使用 B 站时个人感受到的许多痛点也一一进行了优化。

![首页](docs/img/home.jpg)

![播放](docs/img/player.jpg)

## 有什么

- **干净**：没有广告、带货和 AI 总结
- **播放**：最高 8K，支持 HDR，杜比视界视频按 HDR 播放；弹幕、字幕、倍速、画中画
- **HDR**：高光按你屏幕的峰值亮度压缩，不会死白
- **网速**：多条线路同时下载，在海外也能较快起播
- **关注**：可以只显示你选的 UP
- **其他**：追番、直播、历史、收藏、稍后再看、私信和通知、创作中心
- **省电**：放在后台又没在播放时，动画和大部分轮询都会停，只留新消息提醒；用电池时，自动清晰度够铺满屏幕就不再往上升
- **MCP**：让 Claude 等 AI 助手查视频、下载视频、取字幕和评论、看私信，不能替你发送或删除任何内容（读取回复、@ 和赞的通知会清掉对应的未读）

## 安装

需要 64 位的 Windows 10 或 11。到 [Releases](https://github.com/ZGZJCHX/Cilicili/releases/latest) 下载：

- `Cilicili-*-setup.exe`：安装包，不需要管理员权限
- `Cilicili-*-win-x64.zip`：免安装版，解压后运行 `Cilicili.exe`

程序没有代码签名，第一次运行时 Windows 可能会拦一下，点“更多信息”→“仍要运行”。

用哔哩哔哩手机客户端扫码登录。登录状态和设置只存在你的电脑上（`%APPDATA%\Cilicili`），卸载时会保留，不要了可以手动删除。

## 接到 AI 助手

先登录，再到 设置 › 通用 › 关于 点“复制 MCP 配置”，粘贴到助手的 MCP 设置里。用它下载视频还需要 ffmpeg：`winget install Gyan.FFmpeg`。

## 自己构建

需要 Node.js 24 或更新版本。

```powershell
npm install
npm test
npm run pack   # 可直接运行的 release\Cilicili
npm run dist   # 安装包和 zip，在 release\dist
```

## 说明

个人作品，和哔哩哔哩官方无关，相关名称、图标和内容归权利人所有。下载的内容仅供个人使用。代码采用 [MIT](LICENSE) 许可。

---

## English

An unofficial Bilibili desktop client for Windows. The interface is in Chinese only.

The official Windows client was so frustrating to use that I got fed up and built this beautiful one instead.

The design takes Apple's tinted glass as its material and the Bilibili client as its theme, rebuilt from the ground up. If you've used the official client, there's almost nothing new to learn. It uses very little in the background, and the better looks don't cost you extra performance. I also worked through the many things that bothered me in daily use and improved them one by one.

### Features

- **Clean**: no ads, no shopping links, no AI summaries
- **Playback**: up to 8K, with HDR (Dolby Vision videos play as HDR), danmaku (scrolling comments), subtitles, speed control and picture-in-picture
- **HDR**: highlights are compressed to your display's peak brightness instead of clipping
- **Network**: downloads from several CDN routes at once, so videos start reasonably quickly even outside China
- **Following**: choose which creators appear in your feed
- **Also**: anime, live streams, history, favorites, watch later, messages and notifications, and creator tools
- **Power**: when the app is in the background and nothing is playing, animations and most polling stop; only new-message checks keep running. On battery, automatic quality goes no higher than needed to fill your screen
- **MCP**: lets AI assistants such as Claude look up and download videos, get subtitles and comments, and read your messages. It can't send or delete anything for you (reading reply, mention and like notifications marks them as read)

### Install

Requires 64-bit Windows 10 or 11. Get it from [Releases](https://github.com/ZGZJCHX/Cilicili/releases/latest):

- `Cilicili-*-setup.exe`: installer, no administrator rights needed
- `Cilicili-*-win-x64.zip`: portable version. Unzip it and run `Cilicili.exe`

The app isn't code-signed, so Windows may warn you the first time. Choose **More info**, then **Run anyway**.

Sign in by scanning the QR code with the Bilibili mobile app. Your login and settings are stored only on your computer, in `%APPDATA%\Cilicili`. Uninstalling keeps them; delete the folder if you no longer need them.

### Connect an AI assistant

Sign in, go to 设置 › 通用 › 关于 (Settings › General › About), click **复制 MCP 配置** (Copy MCP config), and paste it into your assistant's MCP settings. Downloading videos this way also needs ffmpeg: `winget install Gyan.FFmpeg`.

### Build

Requires Node.js 24 or later.

```powershell
npm install
npm test
npm run pack   # ready-to-run app in release\Cilicili
npm run dist   # installer and zip in release\dist
```

### Notes

A personal project, not affiliated with Bilibili. Bilibili's names, logos and content belong to their owners. Downloaded content is for personal use only. The code is released under the [MIT License](LICENSE).
