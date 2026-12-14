---
name: formula-export
description: 从已保存的公式导出 SVG、PNG、WebP、MathML，或返回源码和 Markdown。
---
先传 blockId、slot 和 format。source、markdown 直接返回文本。Typst 支持 svg、png、webp，KaTeX 支持 mathml。导出图片可以指定 scale（1 到 4 的整数）、background（transparent、white 或十六进制颜色）、includeNumber（已编号的块公式）。不要自行拼接编号。

文件默认仅预览导出选项。用户要求保存时带回 revision 和 apply=true。需要有已启用插件的思源前端在线。保存成功后给用户返回的资源路径和 Markdown，不会自动插入正文。如返回 export-unconfirmed，请检查资源库，不要重复上传。
