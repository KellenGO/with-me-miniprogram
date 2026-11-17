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

## 日常用法

```bash
node tools/check.js    # 改完代码先跑这个
node tools/test.js     # 动了 utils/ 就跑这个
node tools/simulate.js # 动了页面逻辑就跑这个
```

## 加图标

1. 在 `fetch_icons.js` 的 `JOBS` 里加一行，查好 Tabler 的文件名
2. `node tools/fetch_icons.js`
3. `node tools/check.js` —— 它会告诉你有没有多出来的图

只加真的用得到的。主包 2MB 上限，图堆多了就是浪费。
