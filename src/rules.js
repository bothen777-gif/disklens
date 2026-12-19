'use strict';
/**
 * 文件分类规则库
 * kind: 'del'  = 可以删除（删除后不会让系统或软件坏掉）
 *       'keep' = 不可删除（直接删除会让系统/软件出问题，或需要用正确方式处理）
 * risk: 'low'  = 低风险，放心删，会自动重建或本来就是垃圾
 *       'mid'  = 需确认，删除后数据会丢失或需要重新下载，确认不需要再删
 * 规则按顺序匹配，先命中先生效。
 */

const EXT = {
  video: 'mp4 mkv avi mov wmv flv webm m4v ts rmvb rm mpg mpeg 3gp vob m2ts'.split(' '),
  audio: 'mp3 flac wav ape m4a aac ogg wma dsf dff'.split(' '),
  image: 'jpg jpeg png gif bmp heic heif raw cr2 cr3 nef arw dng orf tif tiff psd webp'.split(' '),
  doc: 'pdf doc docx xls xlsx ppt pptx txt epub mobi azw3 caj md csv'.split(' '),
  archive: 'zip rar 7z tar gz tgz bz2 xz zst'.split(' '),
  installer: 'exe msi msix msixbundle appx appxbundle dmg pkg apk'.split(' '),
  diskimg: 'iso img gho wim esd'.split(' '),
  vmdisk: 'vhd vhdx vmdk vdi qcow2 avhdx'.split(' '),
  program: 'dll sys pak dat bin pdb ocx cab mui drv node so dylib jar asar ucas utoc vpk bundle assets resource'.split(' ')
};
const setOf = (a) => new Set(a);
const S = Object.fromEntries(Object.entries(EXT).map(([k, v]) => [k, setOf(v)]));

const USER_RE = /^\/users\/[^/]+\//;
const CACHE_SEG_RE = /\/(cache|caches|cache2|cachestorage|code cache|gpucache|shadercache|grshadercache|dawncache|graphitedawncache|cache_data|webcache|temp|tmp)\//;
const BROWSER_RE = /\/(google\/chrome|microsoft\/edge|bravesoftware\/brave-browser|vivaldi|opera software|360chrome|360se6|tencent\/qqbrowser|sogouexplorer|chromium)\//;

/** 规则表 */
const RULES = [
  // ---------- 回收站 / 系统大文件 ----------
  { id: 'recycle', kind: 'del', risk: 'low', what: '回收站里的文件（你之前删除的东西）',
    impact: '会被彻底删除，之后无法再从回收站还原。不影响系统运行。',
    tip: '最简单的做法：在桌面右键“回收站”→“清空回收站”。',
    test: (p) => p.startsWith('/$recycle.bin/') || p.includes('/.trash/') || p.includes('/.trashes/') },

  { id: 'pagefile', kind: 'keep', what: '虚拟内存（页面文件）：内存不够时，Windows 用它临时存放数据',
    impact: '正在被系统使用，无法直接删除；强行关闭虚拟内存可能导致程序崩溃或蓝屏。',
    tip: '如要释放空间：此电脑→属性→高级系统设置→性能“设置”→高级→虚拟内存，调小大小或改放到其他盘。',
    test: (p) => p === '/pagefile.sys' },

  { id: 'hiberfil', kind: 'keep', what: '休眠文件：电脑“休眠”和“快速启动”时，用来保存内存里的内容',
    impact: '正在被系统使用，无法直接删除。',
    tip: '如果你不用休眠：以管理员身份打开命令提示符，输入 powercfg -h off，它会自动消失（代价是不能休眠、开机快速启动失效）。',
    test: (p) => p === '/hiberfil.sys' },

  { id: 'swapfile', kind: 'keep', what: '交换文件：Windows 应用商店类应用的内存交换空间',
    impact: '由系统管理，无法直接删除；它会随虚拟内存设置一起变化。',
    test: (p) => p === '/swapfile.sys' },

  { id: 'sysvol', kind: 'keep', what: '系统还原点和卷影副本（系统保护数据）',
    impact: '受系统保护，无法直接删除；删除后将无法把系统还原到之前的状态。',
    tip: '如要释放空间：搜索“创建还原点”→选择磁盘→配置→“删除”，或调小最大使用量。',
    test: (p) => p.startsWith('/system volume information/') },

  // ---------- 系统升级残留 / 更新缓存 ----------
  { id: 'winold', kind: 'del', risk: 'mid', what: '旧版 Windows 备份（升级系统后留下的上一版本）',
    impact: '删除后无法再“回退到以前的 Windows 版本”。新系统用得没问题就可以删。',
    tip: '建议用 Windows 自带“磁盘清理”→“清理系统文件”→勾选“以前的 Windows 安装”来删，直接删常会提示权限不足。',
    test: (p) => p.startsWith('/windows.old/') },

  { id: 'winupgrade', kind: 'del', risk: 'low', what: 'Windows 升级过程中的临时安装文件',
    impact: '升级完成后已无用处，删除不影响系统；如果升级还没完成，需要重新下载。',
    test: (p) => p.startsWith('/$windows.~bt/') || p.startsWith('/$windows.~ws/') || p.startsWith('/$winreagent/') || p.startsWith('/esd/') },

  { id: 'wudownload', kind: 'del', risk: 'low', what: 'Windows 更新下载缓存（已下载的更新安装包）',
    impact: '已安装的更新不受影响；还没安装的更新会重新下载。',
    tip: '也可用“磁盘清理”→“清理系统文件”→“Windows 更新清理”。',
    test: (p) => p.startsWith('/windows/softwaredistribution/download/') },

  { id: 'delivery', kind: 'del', risk: 'low', what: '传递优化缓存（Windows 更新与局域网其他电脑共享的分片）',
    impact: '不影响系统，只是之后可能少了从局域网加速下载更新的能力。',
    test: (p) => p.includes('/deliveryoptimization/') },

  { id: 'wintemp', kind: 'del', risk: 'low', what: '系统临时文件夹中的文件',
    impact: '程序用完留下的临时数据，删除一般没有影响；正在使用的文件会删除失败，跳过即可。',
    test: (p) => p.startsWith('/windows/temp/') },

  { id: 'memdump', kind: 'del', risk: 'low', what: '蓝屏/系统崩溃时生成的内存转储文件',
    impact: '只用于分析蓝屏原因，删除不影响系统运行；之后就无法再用它排查那次蓝屏了。',
    test: (p) => p === '/windows/memory.dmp' || p.startsWith('/windows/minidump/') || p.startsWith('/windows/livekernelreports/') },

  { id: 'winlogs', kind: 'del', risk: 'low', what: 'Windows 系统日志与安装日志',
    impact: '只是运行记录，删除不影响系统；只是无法再查看历史问题记录。',
    test: (p) => p.startsWith('/windows/logs/') || p.startsWith('/windows/panther/') ||
      (p.startsWith('/windows/') && !p.startsWith('/windows/system32/') && /\.(log|etl)$/.test(p)) },

  { id: 'prefetch', kind: 'del', risk: 'low', what: '预读取文件：记录程序启动方式，帮助加快打开速度',
    impact: '删除后程序第一次打开会稍慢一点，之后会自动重建。通常很小，删了意义不大。',
    test: (p) => p.startsWith('/windows/prefetch/') },

  { id: 'wer', kind: 'del', risk: 'low', what: '程序崩溃错误报告和崩溃转储',
    impact: '只用于向微软或开发者报告错误，删除不影响任何软件运行。',
    test: (p) => p.includes('/microsoft/windows/wer/') || p.includes('/appdata/local/crashdumps/') },

  // ---------- 系统核心（不可删） ----------
  { id: 'wininstaller', kind: 'keep', what: 'Windows Installer 缓存：已安装软件的安装、修复、卸载所需文件',
    impact: '删除后相关软件可能无法卸载、修复或打补丁（例如 Office、各种运行库）。',
    tip: '不要手动删除。卸载不需要的软件，这里的对应文件会自动清理。',
    test: (p) => p.startsWith('/windows/installer/') },

  { id: 'winsxs', kind: 'keep', what: 'WinSxS 组件存储：系统组件和更新的各个版本',
    impact: '直接删除会导致系统更新失败、功能损坏甚至无法启动。这里很多文件与系统文件共用空间，实际占用比显示的小。',
    tip: '安全的清理方式：管理员命令提示符运行 Dism /Online /Cleanup-Image /StartComponentCleanup',
    test: (p) => p.startsWith('/windows/winsxs/') },

  { id: 'driverstore', kind: 'keep', what: '驱动程序仓库：已安装的硬件驱动',
    impact: '删除后硬件可能无法正常工作或重新识别。',
    test: (p) => p.startsWith('/windows/system32/driverstore/') },

  { id: 'windows', kind: 'keep', what: 'Windows 操作系统文件',
    impact: '系统运行必需，删除可能导致功能异常、蓝屏或无法开机。',
    test: (p) => p.startsWith('/windows/') },

  { id: 'boot', kind: 'keep', what: '系统启动与恢复环境文件',
    impact: '删除后电脑可能无法开机，或无法进入系统恢复。',
    test: (p) => p.startsWith('/boot/') || p.startsWith('/efi/') || p.startsWith('/recovery/') || p === '/bootmgr' || p === '/bootnxt' },

  { id: 'steamgame', kind: 'keep', what: '已安装的游戏文件（Steam 等游戏平台）',
    impact: '直接删除会让游戏无法启动，平台也会认为游戏已损坏。',
    tip: '不玩了的话，请在 Steam / 游戏平台里“卸载”，空间会完整释放。',
    test: (p) => p.includes('/steamapps/common/') || p.includes('/epic games/') || p.includes('/wegameapps/') },

  { id: 'steamcache', kind: 'del', risk: 'low', what: '游戏平台的着色器缓存 / 下载临时文件',
    impact: '删除后游戏首次运行可能稍卡（会重新生成着色器），不影响存档。',
    test: (p) => p.includes('/steamapps/shadercache/') || p.includes('/steamapps/temp/') || p.includes('/steam/appcache/') },

  { id: 'programs', kind: 'keep', what: '已安装软件的程序文件',
    impact: '直接删除会让软件打不开或报错，而且注册表、开始菜单残留还在。',
    tip: '不需要的软件请到“设置→应用→已安装的应用”中卸载。',
    test: (p) => p.startsWith('/program files/') || p.startsWith('/program files (x86)/') || p.includes('/windowsapps/') ||
      p.includes('/appdata/local/programs/') },

  { id: 'pkgcache', kind: 'keep', what: '软件安装包缓存（Visual Studio、VC++ 运行库等）',
    impact: '删除后对应软件可能无法修复、更新或正常卸载。',
    test: (p) => p.startsWith('/programdata/package cache/') },

  { id: 'defender', kind: 'keep', what: 'Windows 安全中心（Defender）病毒库与数据',
    impact: '删除会影响杀毒防护。',
    test: (p) => p.includes('/microsoft/windows defender/') },

  { id: 'wsl', kind: 'keep', what: 'WSL / Docker 的 Linux 虚拟磁盘',
    impact: '删除后里面的 Linux 系统、容器、镜像和数据会全部丢失。',
    tip: '可在 Docker 里执行 docker system prune 清理，或用 wsl --unregister 删除不用的发行版。',
    test: (p, n) => n === 'ext4.vhdx' || n === 'docker_data.vhdx' || p.includes('/docker/wsl/') },

  { id: 'vmdisk', kind: 'keep', what: '虚拟机磁盘文件（VMware / VirtualBox / Hyper-V）',
    impact: '删除后整台虚拟机及其中的数据都会丢失。',
    tip: '不需要的虚拟机，请在虚拟机软件里“删除虚拟机”。',
    test: (p, n, e) => S.vmdisk.has(e) },

  { id: 'outlook', kind: 'keep', what: 'Outlook 邮件数据文件',
    impact: '删除后本地邮件、联系人、日历可能丢失（.pst 是唯一副本时无法找回）。',
    test: (p, n, e) => e === 'pst' || e === 'ost' },

  // ---------- 用户临时 & 缓存 ----------
  { id: 'usertemp', kind: 'del', risk: 'low', what: '用户临时文件夹中的文件',
    impact: '软件用完留下的临时数据，删除一般没有影响；正在被使用的会删除失败，跳过即可。',
    test: (p) => p.includes('/appdata/local/temp/') },

  { id: 'browsercache', kind: 'del', risk: 'low', what: '浏览器缓存（网页图片、脚本等临时副本）',
    impact: '书签、密码、历史记录都不受影响；网页第一次打开会稍慢，之后自动重建。',
    test: (p) => (BROWSER_RE.test(p) && CACHE_SEG_RE.test(p)) || (p.includes('/mozilla/firefox/profiles/') && p.includes('/cache2/')) },

  { id: 'inetcache', kind: 'del', risk: 'low', what: '系统网页缓存（IE / 部分软件内置浏览器）',
    impact: '删除没有影响，会自动重建。',
    test: (p) => p.includes('/microsoft/windows/inetcache/') || p.includes('/microsoft/windows/temporary internet files/') },

  { id: 'thumbcache', kind: 'del', risk: 'low', what: '缩略图 / 图标缓存',
    impact: '删除后文件夹里的图片预览需要重新生成，第一次打开会稍慢。',
    test: (p, n) => p.includes('/microsoft/windows/explorer/') && (n.startsWith('thumbcache_') || n.startsWith('iconcache_')) },

  { id: 'gpucache', kind: 'del', risk: 'low', what: '显卡着色器缓存（NVIDIA / AMD / DirectX）',
    impact: '删除后游戏和图形软件首次运行可能稍卡一下，随后自动重建。',
    test: (p) => p.includes('/nvidia/dxcache/') || p.includes('/nvidia/glcache/') || p.includes('/nvidia corporation/nv_cache/') ||
      p.includes('/amd/dxcache/') || p.includes('/amd/glcache/') || p.includes('/amd/dxccache/') || p.includes('/d3dscache/') },

  { id: 'devcache', kind: 'del', risk: 'low', what: '开发工具的包下载缓存（npm / yarn / pnpm / pip）',
    impact: '已安装的项目不受影响；下次安装同样的包时需要重新下载。',
    test: (p) => p.includes('/npm-cache/') || p.includes('/yarn/cache/') || p.includes('/yarn/berry/cache/') || p.includes('/pnpm/store/') ||
      p.includes('/pip/cache/') || p.includes('/.cache/pip/') || p.includes('/uv/cache/') || p.includes('/.cache/uv/') },

  { id: 'condapkgs', kind: 'del', risk: 'low', what: 'Conda 安装包缓存',
    impact: '已创建的环境不受影响；以后安装同样的包需重新下载。',
    tip: '推荐在命令行运行 conda clean --all 来清理。',
    test: (p) => /\/(anaconda3|miniconda3|miniforge3|\.conda)\/pkgs\//.test(p) },

  { id: 'buildcache', kind: 'del', risk: 'mid', what: '开发依赖仓库（Gradle / Maven / NuGet / Cargo / Go）',
    impact: '删除后项目下次编译要重新下载所有依赖，耗时且需要联网；不会损坏代码。',
    test: (p) => p.includes('/.gradle/caches/') || p.includes('/.gradle/wrapper/dists/') || p.includes('/.m2/repository/') ||
      p.includes('/.nuget/packages/') || p.includes('/.cargo/registry/') || p.includes('/go/pkg/mod/') },

  { id: 'aimodels', kind: 'del', risk: 'mid', what: 'AI 模型文件缓存（HuggingFace / ModelScope / Ollama 等）',
    impact: '删除后下次使用这些模型需要重新下载（通常很大、很慢）。不用的模型可以放心删。',
    test: (p) => p.includes('/.cache/huggingface/') || p.includes('/.cache/modelscope/') || p.includes('/.modelscope/') ||
      p.includes('/.ollama/models/') || p.includes('/.cache/torch/') || p.includes('/.cache/lm-studio/') || p.includes('/.lmstudio/models/') },

  { id: 'android', kind: 'del', risk: 'mid', what: '安卓模拟器镜像 / 系统镜像',
    impact: '删除后对应的模拟器将无法启动，需要在 Android Studio 中重新下载创建。',
    test: (p) => p.includes('/.android/avd/') || p.includes('/android/sdk/system-images/') },

  { id: 'nodemodules', kind: 'del', risk: 'mid', what: '项目依赖文件夹 node_modules',
    impact: '删除后该项目暂时无法运行，在项目目录执行 npm install 即可恢复。旧项目不用了可以删。',
    test: (p) => p.includes('/node_modules/') },

  { id: 'chatcache', kind: 'del', risk: 'low', what: '微信 / QQ 等聊天软件的缓存',
    impact: '删除后聊天记录不受影响，图片预览、表情等会重新加载。',
    test: (p) => /\/(wechat files|xwechat_files|tencent files|wxwork|dingtalk)\//.test(p) && CACHE_SEG_RE.test(p) },

  { id: 'chatfiles', kind: 'del', risk: 'mid', what: '微信 / QQ 等聊天中收发的文件、图片和视频',
    impact: '删除后在聊天中点开这些文件会提示“已过期或被清理”。重要文件请先另存。',
    tip: '更推荐在微信“设置→存储空间→管理”中按聊天清理。',
    test: (p) => /\/(wechat files|xwechat_files|tencent files|wxwork|dingtalk)\//.test(p) && !/\/(db_storage|msg\/multi)\//.test(p) && !/\.db$/.test(p) },

  { id: 'chatdb', kind: 'keep', what: '聊天软件的聊天记录数据库',
    impact: '删除后本机的聊天记录会丢失。',
    test: (p) => /\/(wechat files|xwechat_files|tencent files|wxwork|dingtalk)\//.test(p) },

  { id: 'maccache', kind: 'del', risk: 'low', what: '应用缓存（macOS Library/Caches）',
    impact: '删除后软件会自动重建缓存，首次打开可能稍慢。',
    test: (p) => p.includes('/library/caches/') },

  { id: 'syslog', kind: 'del', risk: 'low', what: '系统日志',
    impact: '只是运行记录，删除不影响系统运行。',
    test: (p) => p.startsWith('/var/log/') || p.startsWith('/private/var/log/') },

  { id: 'unixsys', kind: 'keep', what: '操作系统与软件文件',
    impact: '系统或软件运行必需，删除可能导致系统异常。',
    test: (p) => /^\/(system|usr|bin|sbin|lib|lib64|etc|opt|applications|private\/var\/vm|snap|boot)\//.test(p) },

  // ---------- 通用缓存/垃圾文件 ----------
  { id: 'appcache', kind: 'del', risk: 'low', what: '软件缓存 / 临时文件',
    impact: '软件运行时生成的临时数据，删除后会自动重建；极少数软件可能需要重新登录。',
    test: (p) => (p.includes('/appdata/') || p.includes('/programdata/') || p.includes('/.cache/')) && CACHE_SEG_RE.test(p) },

  { id: 'dump', kind: 'del', risk: 'low', what: '程序崩溃转储文件',
    impact: '只用于分析程序崩溃原因，删除不影响任何软件。',
    test: (p, n, e) => e === 'dmp' || e === 'mdmp' || e === 'hdmp' },

  { id: 'log', kind: 'del', risk: 'low', what: '日志文件（软件运行记录）',
    impact: '删除不影响软件使用；只是无法再查看历史运行记录。正在写入的日志会删除失败。',
    test: (p, n, e) => e === 'log' || e === 'etl' || /\.log\.\d+$/.test(n) },

  { id: 'tmpfile', kind: 'del', risk: 'low', what: '临时文件 / 未下载完成的文件',
    impact: '程序遗留的临时文件或中断的下载，删除没有影响（若正在下载，下载会中断）。',
    test: (p, n, e) => e === 'tmp' || e === 'temp' || n.startsWith('~$') || e === 'crdownload' || e === 'part' || e === 'partial' || e === '!ut' || e === 'td' || e === 'xltd' },

  { id: 'chk', kind: 'del', risk: 'low', what: '磁盘检查（chkdsk）恢复出的文件碎片',
    impact: '通常是无法识别的数据碎片，删除没有影响。',
    test: (p, n, e) => p.includes('/found.0') || e === 'chk' },

  { id: 'bak', kind: 'del', risk: 'mid', what: '备份文件（.bak / .old）',
    impact: '是某个文件的旧备份，原文件正常时可删；删除后就不能再用它恢复旧版本。',
    test: (p, n, e) => e === 'bak' || e === 'old' || e === 'backup' },

  // ---------- 云同步 ----------
  { id: 'onedrive', kind: 'del', risk: 'mid', what: 'OneDrive / 网盘同步文件',
    impact: '注意：在这里删除，云端和其他设备上的同一文件也会被删除！',
    tip: '只想省本机空间：右键文件→“释放空间”，文件仍保留在云端。',
    test: (p) => /^\/users\/[^/]+\/onedrive[^/]*\//.test(p) || p.includes('/baidunetdisk') || p.includes('/百度网盘') },

  // ---------- 程序数据（不可删） ----------
  { id: 'appdata', kind: 'keep', what: '软件的配置和数据（AppData）',
    impact: '删除后对应软件可能丢失设置、登录状态、本地数据，甚至无法启动。',
    tip: '不再使用的软件请先卸载，卸载后可再手动删除它残留的文件夹。',
    test: (p) => p.includes('/appdata/') },

  { id: 'programdata', kind: 'keep', what: '软件共享数据（ProgramData）',
    impact: '软件和服务运行所需的数据与配置，删除可能导致软件异常。',
    test: (p) => p.startsWith('/programdata/') },

  { id: 'devhome', kind: 'keep', what: '开发工具或软件的数据目录（用户目录下的隐藏文件夹）',
    impact: '通常是软件的配置、SDK 或数据，删除可能导致对应工具无法使用。',
    test: (p) => /^\/users\/[^/]+\/\.[^/]+\//.test(p) || /^\/(home|users)\/[^/]+\/\.[^/]+\//.test(p) },

  // ---------- 个人文件（可删，需确认） ----------
  { id: 'dl-installer', kind: 'del', risk: 'mid', what: '下载的安装包',
    impact: '软件安装好后安装包就没用了，删除不影响已安装的软件；以后重装需要重新下载。',
    test: (p, n, e) => p.includes('/downloads/') && S.installer.has(e) },
  { id: 'dl-archive', kind: 'del', risk: 'mid', what: '下载的压缩包',
    impact: '如果已经解压过，删除压缩包不影响解压出来的文件；否则里面的内容会丢失。',
    test: (p, n, e) => p.includes('/downloads/') && S.archive.has(e) },
  { id: 'diskimg', kind: 'del', risk: 'mid', what: '光盘/系统镜像文件（ISO 等）',
    impact: '通常用来装系统或软件，用完后可删；以后要用需要重新下载。',
    test: (p, n, e) => S.diskimg.has(e) },
  { id: 'installer', kind: 'del', risk: 'mid', what: '软件安装包',
    impact: '安装完成后一般不再需要，删除不影响已安装的软件。',
    test: (p, n, e) => (e === 'msi' || e === 'apk' || e === 'dmg' || e === 'pkg' || e === 'msix' || e === 'appx') && USER_RE.test(p) },
  { id: 'video', kind: 'del', risk: 'mid', what: '视频文件（你的个人文件）',
    impact: '不影响系统和软件运行，但删除后视频就没有了。请确认已备份或不再需要。',
    test: (p, n, e) => S.video.has(e) },
  { id: 'audio', kind: 'del', risk: 'mid', what: '音频文件（你的个人文件）',
    impact: '不影响系统和软件运行，但删除后音频就没有了。请确认已备份或不再需要。',
    test: (p, n, e) => S.audio.has(e) },
  { id: 'image', kind: 'del', risk: 'mid', what: '图片 / 照片（你的个人文件）',
    impact: '不影响系统和软件运行，但删除后图片就没有了。照片请务必先备份。',
    test: (p, n, e) => S.image.has(e) && !p.includes('/appdata/') },
  { id: 'archive', kind: 'del', risk: 'mid', what: '压缩包',
    impact: '不影响系统运行；如果里面的内容已解压或已不需要，可以删除。',
    test: (p, n, e) => S.archive.has(e) },
  { id: 'document', kind: 'del', risk: 'mid', what: '文档（你的个人文件）',
    impact: '不影响系统和软件运行，但删除后文档就没有了。确认不再需要再删。',
    test: (p, n, e) => S.doc.has(e) },
  { id: 'download', kind: 'del', risk: 'mid', what: '“下载”文件夹中的文件',
    impact: '从网上下载的文件，不影响系统运行；确认不再需要后可以删除。',
    test: (p) => /^\/users\/[^/]+\/downloads\//.test(p) },

  // ---------- 兜底 ----------
  { id: 'progfile', kind: 'keep', what: '程序文件 / 软件资源（可能属于某个已安装软件或游戏）',
    impact: '直接删除可能让对应的软件或游戏无法运行。',
    tip: '如果确认是不用的软件，请通过卸载程序删除。',
    test: (p, n, e) => S.program.has(e) || S.installer.has(e) },

  { id: 'userfile', kind: 'keep', what: '个人文件夹中的文件（无法确定用途）',
    impact: '这是你自己文件夹中的文件，软件无法判断你是否还需要，所以不建议删除。',
    test: (p) => USER_RE.test(p) || /^\/home\/[^/]+\//.test(p) },

  { id: 'unknown', kind: 'keep', what: '未识别的文件',
    impact: '无法确定这个文件的用途，为安全起见不建议删除。',
    tip: '可以点“打开位置”看看它所在的文件夹，一般能根据文件夹名判断是哪个软件的。',
    test: () => true }
];

const RULE_INDEX = new Map(RULES.map((r, i) => [r.id, i]));

/** 把完整路径规范成规则匹配用的形式：小写、正斜杠、去掉盘符 */
function normalize(fullPath) {
  let p = fullPath.replace(/\\/g, '/').toLowerCase();
  p = p.replace(/^[a-z]:/, '');
  if (!p.startsWith('/')) p = '/' + p;
  return p;
}

/** 返回规则下标 */
function classify(fullPath) {
  const p = normalize(fullPath);
  const slash = p.lastIndexOf('/');
  const name = p.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1) : '';
  for (let i = 0; i < RULES.length; i++) {
    if (RULES[i].test(p, name, ext)) return i;
  }
  return RULES.length - 1;
}

/** 给界面用的规则说明（去掉函数） */
function rulesMeta() {
  return RULES.map(({ id, kind, risk, what, impact, tip }) => ({ id, kind, risk: risk || null, what, impact, tip: tip || null }));
}

module.exports = { RULES, RULE_INDEX, classify, normalize, rulesMeta };
