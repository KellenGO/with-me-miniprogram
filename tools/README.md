# tools

开发辅助脚本。它们**不参与小程序运行**，只在本地跑。

| 脚本 | 干什么 | 依赖 |
| --- | --- | --- |
| `fetch_icons.js` | 从 Tabler Icons 官方仓库拉图标，渲染成 PNG 放到 `images/` | `npm i sharp` |
| `check.js` | 查图标引用是否存在、WXML 绑的方法是否实现、有没有闲置图片 | 无 |
| `test.js` | 作息时间、状态判断、日期计算的逻辑自测 | 无 |
| `simulate.js` | 把页面跑起来，模拟用户点按，验证「改数据能存住」 | 无 |
| `test-media-pin.js` | 图片本地持久化、云端失败处理、日子与时光置顶回归 | 无 |
| `preview.js` | 把 WXML 按 wx:if / wx:for / {{}} 渲染成 HTML | `fixtures.js` |
| `shot.js` | 给 preview 出来的页面截图 | `npm i playwright` + Chromium |
| `shot2.js` | 同上，但用 `playwright-core` + 本机缓存的 Chromium（本机只有 core） | 无额外安装 |
| `ref-shot.js` | 从参考稿 HTML 里截出「四皮肤 × 每页」的标准答案到 `tools/ref/` | 无额外安装 |
| `montage.js` | 把多张截图拼成一张对照大图（`ref` 或 `shots`） | 无额外安装 |
| `diff.js` | 把参考稿和当前实现上下拼成一张图，逐页核对还原度 | 无额外安装 |

## 日常用法

```bash
node tools/check.js    # 改完代码先跑这个
node tools/test.js     # 动了 utils/ 就跑这个
node tools/simulate.js # 动了页面逻辑就跑这个
```

## 核对四套概念皮肤的还原度

四套皮肤（宠物村 / 双人画报 / 猫狗漫画 / 冰箱贴）是照参考稿 `with-me-all-pages.html`
逐页复刻的。改完样式后这样核对：

```bash
node tools/preview.js                       # 渲染所有皮肤 × 所有页面
node tools/shot2.js timeline-village timeline-press timeline-comic timeline-fridge
node tools/diff.js timeline                 # 参考稿 vs 当前实现，上下拼一张
```

`tools/fixtures.js` 里已有完整的「皮肤 × 页面」矩阵（`<页面>-<皮肤>`）、
各皮肤的空状态（`<页面>-empty-<皮肤>`）和主题色抽检（`<页面>-<皮肤>-<主题>`）。

协作规范见 [docs/concept-skin-playbook.md](../docs/concept-skin-playbook.md)。

## 加图标

1. 在 `fetch_icons.js` 的 `JOBS` 里加一行，查好 Tabler 的文件名
2. `node tools/fetch_icons.js`
3. `node tools/check.js` —— 它会告诉你有没有多出来的图

只加真的用得到的。主包 2MB 上限，图堆多了就是浪费。
