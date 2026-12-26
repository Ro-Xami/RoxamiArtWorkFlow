# Roxami Flow

[在线编辑器](https://ro-xami.github.io/RoxamiArtWorkFlow/) · [下载离线版](https://github.com/Ro-Xami/RoxamiArtWorkFlow/archive/refs/heads/main.zip) · [示例资源库 ZIP](https://ro-xami.github.io/RoxamiArtWorkFlow/assets/Roxami-Examples.zip)

在浏览器里用节点处理图像、生成像素法线、制作动态材质。直接打开 GitHub Pages，或解压仓库后双击 `index.html`。图像计算与资源存储都在本机完成。编辑器使用自己的工作流格式，输出图片、序列帧与图集，不读写虚幻引擎的 `.uasset`。

![材质特效与实时输出](assets/materials.png)

## 从模板开始

| 模板 | 操作 |
| --- | --- |
| [UV 流动贴图](https://ro-xami.github.io/RoxamiArtWorkFlow/?preset=flow) | 替换图像输入，调整 UV 平铺和 Panner 速度 |
| [余烬溶解](https://ro-xami.github.io/RoxamiArtWorkFlow/?preset=burn) | 双击特效卡片，调整噪声、溶解幅度和火焰色 |
| [全息投影](https://ro-xami.github.io/RoxamiArtWorkFlow/?preset=hologram) | 切换扫描线透明度，调节发光强度 |
| [秘法光环](https://ro-xami.github.io/RoxamiArtWorkFlow/?preset=portal) | 查看极坐标、径向渐变和噪声如何共同生成光环 |
| [霓虹轮廓](https://ro-xami.github.io/RoxamiArtWorkFlow/?preset=neon) | 用像素法线驱动 Fresnel 和自发光 |

顶栏「模板」里有 18 套工作流。12 个可展开的特效还包括热浪扭曲、棱镜色差、晶格消散、扇形显隐、流星彩光、飘动星尘、雷达扫描和电弧裂纹。鼠标移到卡片上可预览动画，右上角的方块图标直接打开子图。每个模板直达链接使用独立草稿。

## 材质和动画

1. 在「材质特效」中添加 UV、Time、Panner 和纹理采样。将 UV 和 Time 接入 Panner，Panner 接入纹理采样的 UV 端口，图像输入接入「图像」。也可用默认坐标和时间轴。
2. 选择重复、镜像、钳制或透明边界。像素画可选择最近邻。程序纹理尺寸由画布右上角设置，采样器默认跟随输入贴图。
3. 设置帧率和时长，按 **P** 播放。Time 默认输出秒数，周期设为 0 时不单独循环。切换为周期模式可输出 0 到 1 的相位。中间节点保留浮点精度，图像输出转换为 8 位通道。
4. 单击图像输出上的眼睛固定预览。进入子图时可在侧栏切换最终输出和子图输出。时间轴的图片按钮只导出当前帧，顶栏「导出」可打包整个序列。

节点用法参考 Epic 的[坐标表达式](https://dev.epicgames.com/documentation/en-us/unreal-engine/coordinates-material-expressions-in-unreal-engine)、[数学表达式](https://dev.epicgames.com/documentation/en-us/unreal-engine/math-material-expressions-in-unreal-engine)与[纹理材质函数](https://dev.epicgames.com/documentation/en-us/unreal-engine/texturing-material-functions-in-unreal-engine)。当前实现针对二维贴图。Rotator 角速度用度每秒，自定义旋转以一圈为 1，Fresnel 接收 RGB 法线贴图。

## 分组与自定义特效

- 框选后按 **C** 或 **Ctrl+G** 打组。拖动标题移动整组，双击标题编辑名称和颜色。**Ctrl+Shift+G** 解组。
- 选中有单一结果的节点按 **Alt+G** 封装，外部连线保留。双击特效进入子图，按 **Esc** 返回。也可从右栏「自定义特效」新建。
- 贴图、滑块、开关、标量、二维至四维向量和颜色都可命名。打开「公开参数」可在外层调节或连接输入。外部连线优先，断开后使用内部默认值。按 **I** 在侧栏集中调参。
- 子图里保留一个启用且已连接的图像输出。按 **Ctrl+S** 保存特效，按 **Ctrl+Shift+S** 导出独立文件。特效也能从右键菜单导出。每次添加都会创建可独立修改的实例。
- 保存过的特效可从右侧拖入，也可在左侧「我的特效」或 **Tab** 搜索中找到。

## 配置目录

按 **B** 打开资源库。桌面 Chrome 或 Edge 中点击「选择配置文件夹」并授予读写权限。编辑器读取目录中的配置，重新打开时如需授权，点击「重新授权并加载」。外部改动可点刷新重新读取。

| 内容 | 默认保存位置 |
| --- | --- |
| 工作流 | `Workflows/名称.flow.json` |
| 材质特效 | `Materials/名称.fx.json` |
| 快捷键 | `shortcuts.json` |

在主画布按 **Ctrl+S** 保存工作流。未连接目录时使用浏览器资源库并下载文件。右栏键盘图标可以改键，按 Backspace 清除绑定。资源库的「导入」支持多个 JSON 和本工具生成的 ZIP。重复导入的工作流与特效用编号区分，导入的快捷键会应用到当前资源库。

通过资源库的更多菜单备份整库。可将 ZIP 直接导入或解压后选择解压目录。示例包包含 6 套基础工作流、12 个材质子图和一份默认快捷键配置。默认保存会包含用户素材，分享前可关闭「包含素材」以只保存图结构和参数。单个配置文件上限 128 MB，内嵌素材合计约 92 MB。

![像素法线工作流](assets/workflow.png)

## 把像素法线加到工作流

1. 打开工作流 JSON 或从空画布开始。支持导入 RoxamiStudios 工作流的 v1 蓝图。
2. 将「像素法线」拖到一条已有连线上，或将上游图像接到它左侧的输入端。右侧输出可以连接重命名、合并图集、图像输出等节点。
3. 调整轮廓范围、软化、轮廓和亮度权重、法线强度及绿色通道方向。放大节点可以切换原图、法线和光照。在光照画面拖动光源。
4. 连接「图像输出」并选择 PNG，保留像素尺寸和透明度。若要导出受光后的彩色图像，将「光照预览」的输出接入另一个「图像输出」。

示例图中，蓝线将原图送给像素法线和光照预览，紫线将法线送给光照预览和图像输出。改变光源不会改写法线。算法分别对透明轮廓距离场与亮度计算 Sobel 梯度，仅平滑轮廓斜率。

## 序列和图集

在图像输入中选择多张等尺寸图片，按文件名中的数字排序。时间轴支持逐帧查看和 1–60 fps 播放。批量结果打包为 ZIP。单个输出节点的按钮只导出该分支，顶栏「导出」会收集所有启用的输出节点。

处理规则图集时按顺序连接「拆分图集」 → 「像素法线」 → 「合并图集」。两端使用相同的行数和排列方向，避免相邻帧互相影响。视频拆帧使用浏览器支持的本地视频格式。

## 节点与操作

| 分组 | 节点 |
| --- | --- |
| 输入 | 图像输入、视频拆帧 |
| 变换 | 调整尺寸、裁剪、翻转与旋转 |
| 色彩 | 色彩调整、灰度化、阈值、图层混合 |
| 像素与图集 | 完美像素、像素法线、光照预览、拆分图集、合并图集 |
| 输出 | 批量重命名、图像输出（PNG、JPEG、WebP） |

- 右键画布搜索，右键连线插入节点。拖动端口连线，选中线后按 Delete 断开。按住 Alt 点击端口可断开该端的连线。
- 滚轮缩放，空格拖动画布，F 适应画布，L 自动布局。手机可用左右箭头逐个查看节点。
- Ctrl+Z 撤销，Ctrl+Y 重做，Ctrl+S 保存工作流，Ctrl+O 打开工作流，Ctrl+Enter 运行预览，Ctrl+E 导出。

浏览器使用 IndexedDB 暂存工作流和素材，受本机存储配额与清理策略影响。单幅图像最多 16,777,216 像素，单边最多 16,384 像素。序列 ZIP 最多 65,535 个条目，总大小小于 4 GiB，实际容量取决于可用内存。

## 运行与验证

GitHub Pages 直接发布 `main` 分支根目录，使用相对路径，无构建步骤。在线版在 Web Worker 中处理较大的图像，本地文件模式使用同一套算法。

核心测试在 Node.js 22 或更新版本运行。浏览器测试额外使用 Playwright、pngjs、JSZip 与本机 Chrome。

```sh
node --test tests/engine.test.cjs tests/material.test.cjs
npm install --no-save --package-lock=false playwright pngjs jszip
node tests/browser.cjs
node tests/material-browser.cjs
```

完美像素算法源自 RoxamiStudios Workflow，像素法线算法来自 pixel-normal。示例狐狸由 OpenAI ImageGen 生成并用完美像素采样。图标使用 [Lucide](assets/lucide-LICENSE.txt)。
