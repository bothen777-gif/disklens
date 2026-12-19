<p align="center"><img src="docs/icon.png" width="112" alt="DiskLens 图标"></p>

<h1 align="center">DiskLens 磁盘透视</h1>

<p align="center">选中一个硬盘，把里面的文件从大到小排好，告诉你哪些能删、它们是做什么的、删了会怎样。</p>

<p align="center"><a href="https://github.com/bothen777-gif/disklens/releases/latest"><b>⬇ 下载最新版（Windows）</b></a></p>

---

## 功能

- **选择磁盘**：左侧显示电脑上所有磁盘及剩余空间，也可以只扫描某个文件夹。
- **从大到小排列**：扫描完成后，文件分成两张表：
  1. **可以删除**（由大到小）：每个文件都写明 **这是什么**、**删除后的影响**，并标出风险：
     - <kbd>低风险</kbd>：缓存、临时文件、日志、回收站等，删除后会自动重建或本来就没用；
     - <kbd>需确认</kbd>：安装包、镜像、视频、AI 模型、聊天文件等，删除后数据会丢失或要重新下载。
  2. **不可删除**（由大到小）：系统文件、已安装软件、软件数据等，说明 **为什么不能删**；像 `pagefile.sys`、`hiberfil.sys`、`WinSxS`、`Windows.old` 这类文件，还会给出 **安全释放空间的办法**。
- **按类型汇总**：一眼看出浏览器缓存、Windows 更新缓存、旧系统备份等各占多少空间，点击即可筛选。
- **安全删除**：勾选文件后“移到回收站”，不会直接永久删除；扫描过程只读取文件信息。
- **搜索和筛选**：按文件名/路径搜索，按风险筛选。
- **管理员模式**：普通权限无法读取部分系统文件夹，一键“以管理员身份重启”即可完整扫描。
- 深色模式、键盘操作、高对比度配色。

内置 60 多条中文识别规则，覆盖 Windows 系统文件、Windows 更新、浏览器（Chrome / Edge / Firefox / 360 / QQ 浏览器等）、显卡着色器缓存、微信 / QQ / 企业微信 / 钉钉、Steam、Docker / WSL、虚拟机、OneDrive、npm / pip / conda / Gradle / Maven / NuGet / Cargo、HuggingFace / Ollama 模型等。规则在 [`src/rules.js`](src/rules.js)，欢迎补充。

## 下载安装

到 [Releases](https://github.com/bothen777-gif/disklens/releases/latest) 下载：

| 文件 | 说明 |
| --- | --- |
| `DiskLens-Setup-x.y.z.exe` | 安装版：双击安装，会创建桌面和开始菜单快捷方式，可在“设置→应用”里卸载 |
| `DiskLens-Portable-x.y.z-win-x64.zip` | 免安装版：解压后运行 `DiskLens.exe` |

> 安装程序没有代码签名，第一次运行时 Windows 可能提示“Windows 已保护你的电脑”，点 **更多信息 → 仍要运行** 即可。

## 使用

1. 在左侧选择一个磁盘（例如 `C:`），点击右上角 **开始扫描**；
2. 等待扫描完成（C 盘通常需要 1–3 分钟）；
3. 先看 **可以删除** 表，点击某一行可以展开完整路径和建议做法；
4. 勾选要清理的文件 → **移到回收站** → 确认无误后清空回收站即可释放空间。

## 开发

```bash
npm install
npm start                 # 运行
npm run dist:win          # 生成 Windows 安装包（需要安装 NSIS）
```

技术栈：Electron + 原生 HTML/CSS/JS；扫描在 worker 线程中进行，只保留每类最大的 2000 个文件，内存占用稳定。界面按 ui-ux-pro-max 设计系统实现（App Shell 布局、极简瑞士风格、图标同色系的青绿与琥珀配色）。

推送到 `main` 分支时，GitHub Actions 会在 Windows 上自动构建，并以 `package.json` 中的版本号发布到 Release。

## 免责声明

DiskLens 的判断基于文件路径和类型的规则，只能作为参考。删除前请确认文件确实不再需要，重要数据请先备份。

## 许可证

MIT
