# Collage Studio

在浏览器中制作圆形、椭圆形和矩形拼图，支持分区裁剪、边缘羽化和高清 PNG 导出。照片在本机处理。

## 本地运行

下载并解压仓库后，用 Chrome、Edge、Firefox 或 Safari 打开 index.html 即可开始拼图。请将 HTML、CSS 和三个 JS 文件放在同一目录。无需安装依赖。也可以将这五个文件一起上传到静态网站托管服务。

## 使用方法

- 在 Layout 页签中设置外轮廓和宽高比。选 Aspect ratio 下的 Custom 可直接填写 W 和 H，支持从 1:10 到 10:1。旁边的互换按钮可交换宽高。
- 在 Sections 中用加减按钮调整分区数量，也可直接点数字选 1 至 10。打开 Outer frame 后可分别控制外圈和内圈。内圈大小可从 15% 调至 100%，按画布短边计算，椭圆或圆形中的内方形以对角线为准。内外轮廓完全重合时会隐藏外圈，调小内圈后可恢复外圈照片。Feathering 统一调节边缘过渡。
- 点击画布中的加号选图，或者用顶部的 Import photos 批量填充空位。分区从正上方开始，按顺时针排列，先内圈再外圈。手机上批量导入使用顶部图片加号按钮。
- 点击照片会打开 Photos 页签并标出分区。可拖动、使用滚轮或触屏双指缩放，也可通过滑块精调。Reset crop 重置当前照片的裁剪。切回 Layout 可以查看无选中框的预览。
- 在 Photos 的 Photo sections 中，把有照片的缩略图拖到另一个分区即可交换照片。拖到空位即可移动。内外圈可以互拖，缩放和位置设置随照片一起移动。拖出分区后松手或按 Esc 取消。
- 在 Photos → Photo sections 右侧点 Clear 并确认，可清除当前站点在本浏览器内保存的全部照片、隐藏分区照片、裁剪缓存和撤销记录。此操作无法撤销，保留布局和宽高比，不影响原始文件。
- 在 Photos 中可替换照片或点垃圾桶移除。用顶部按钮或 Ctrl / ⌘ Z 撤销，Ctrl / ⌘ Shift Z 重做。撤销记录在刷新后清空。
- Download PNG 导出长边 3000 像素的图片，短边按比例四舍五入。圆形或椭圆形外轮廓以外的区域透明，空白分区保留底色。导出的图片没有加号和按钮。
- 网页将编辑内容保存在当前浏览器的 IndexedDB 中。网址、浏览器或设备不同，内容互不共享。部分浏览器限制本地文件和隐私窗口存储，请及时下载成图。清除网站数据会清除本机草稿。

## GitHub Pages

在仓库的 Settings → Pages 中选择 Deploy from a branch，将来源设为 main 分支的 / (root) 并保存。此项目无需构建。

## Source

- index.html — layout and controls
- style.css — desktop and mobile styles
- geometry.js — section bounds, markers and hit testing
- renderer.js — Canvas masks, feathering and export rendering
- editor.js — interaction, local storage, history and PNG download

This is an independent rewrite. No personal photos, browser data or hosting credentials are included.
