# 四皮肤扩写 · 协作手册（每位子代理必读）

项目：`C:\Users\Kellen\Desktop\WithME_miniprogram`（微信小程序，原生框架，无构建步骤）。

## 任务背景

项目有四套「概念皮肤」（key 固定为这四值）：

| skinKey | 中文名 | 气质 |
| --- | --- | --- |
| `village` | 宠物村 | 手账纸、圆角不规则、虚线小径、绿色田野、Georgia 衬线 |
| `press` | 双人画报 | 报纸排版、双线分隔、衬线标题、方正无圆角、密集专栏 |
| `comic` | 猫狗漫画 | 粗黑描边 4.7rpx、硬投影（右上偏移）、分镜格、斜纹底 |
| `fridge` | 冰箱贴 | 磁贴便签、手写纸横线、圆形磁钉、随机小角度旋转 |

**目前只有「首页」和「日子」两个页面做了这四套皮肤**（文件：

- `components/tab-home/concepts.wxml` + `tab-home.wxss`
- `components/tab-calendar/concepts.wxml` + `tab-calendar.wxss`
- 样式在 `styles/concept-skins.wxss`

其余页面仍是旧的一套皮肤（`skin-stickers` 风格）。**任务就是把四套皮肤补全到所有剩余页面。**

## 唯一的视觉标准（重要）

参考稿：`C:\Users\Kellen\.codex\visualizations\2026\11\20\01a1f932-ec2e-7d02-ae6a-fd119f4ccf4b\with-me-all-pages.html`

已把它按「皮肤 × 页面」截好图，放在 `tools/ref/`：

```
tools/ref/village-timeline.png   press-timeline.png   comic-timeline.png   fridge-timeline.png
tools/ref/village-album.png      …（同样四套）
```
页面清单：`timeline` `album` `schedule` `mine` `message` `pair` `album-detail` `history` `letter` `compose`。

**动手前必须先看自己负责页面的 4 张 ref 截图**，那是标准答案。用 `tools/montage.js` 拼成一张看：

```bash
node tools/montage.js ref village-album press-album comic-album fridge-album
# 输出 tools/ref/_montage-village-album.jpg
```

## 换算规则

参考稿手机内容宽 320px ≙ 小程序 750rpx，即 **px × 2.344 = rpx**。
`styles/concept-skins.wxss` 里已有大量换算好的值，**优先复用/照抄同类块的数值**，不要自己凭空发明间距。

微信小程序限制（务必遵守）：

- 只用 `view` / `text` / `image` / `scroll-view` / `button` / `input` / `textarea` / `picker`。
- **没有** `<div>` `<span>` `<table>` `<ul>` `<li>` `<form>` `<label>`。表格用 `view` + flex/grid 手搓。
- **没有** CSS `:nth-child` 的部分支持问题——`nth-child` 是**支持**的，可以放心用。
- **没有** `color-mix()`、`backdrop-filter`、`inset` 简写（用 `left/top/right/bottom`）、`aspect-ratio`、`gap` 在 flex 里建议配 `margin` 兜底但现代基础库已支持 `gap`（本项目已大量使用 `gap`，可以继续用）。
- `image` 必须给 `mode`（`aspectFit` / `aspectFill` / `widthFix`）。
- 自定义组件里 `class` 不能穿透父级选择器做后代选择（`styleIsolation: shared` 已开，但仍尽量用自身的 class 组合，别依赖 `.a .b` 跨组件）。
- WXML 里事件用 `bindtap` / `catchtap` / `bindlongpress`，**不支持** `bindclick`。
- 所有需要无障碍的图标按钮加 `aria-label`。

## 代码接入约定（四套皮肤统一的开关）

每个页面/组件都用**同一个** `conceptLayout` 布尔值切换新老版式。组件的 `properties` 已由 `utils/tab-behavior.js` 提供；页面则从 `theme.hasConceptLayout(skinKey)` 得到。

WXML 里的写法（照抄 `components/tab-timeline/tab-timeline.wxml` 的现成范例）：

```xml
<block wx:if="{{conceptLayout}}">
  <include src="./concepts.wxml" />
</block>
<view wx:else class="page …">
  …旧版式原样保留…
</view>
```

**不要删除旧版式**，它仍是默认皮肤 `stickers` 的实现。只新增 `concepts.wxml` 并把分支接进去。

样式写到 `styles/concept-pages.wxss`（已存在、已 `@import` 进 `app.wxss`）。
如果某个页面的样式特别长（>250 行），可以按页面拆成 `styles/concept-<页面>.wxss`，记得在 `app.wxss` 里加一行 `@import`。**多人协作时优先用后者，避免改同一个文件冲突。**

CSS 选择器限定在 `.concept-phone.<skinKey>` 之下，例如：

```css
.concept-phone.village .my-block { … }
.concept-phone.press-paper .my-block { … }
.concept-phone.comic .my-block { … }
.concept-phone.fridge .my-block { … }
```

（注意 `press` 皮肤在 DOM 上的 class 是 `press-paper`，不是 `press`——沿用参考稿的命名。）

## 数据字段

**绝对不要改 `utils/store.js` 的数据结构，也不要新增云函数字段。**
页面 JS 里已有渲染所需的全部数据，只要：

1. 需要派生的展示字段（标题、插画路径、格式化文本）在组件/页面的 JS 里算好塞进 `data`；
2. 用 `observers: { skinKey(...) }` 在切皮肤时重算这些派生字段（参考 `tab-timeline.js` 里 `applyArt` 的写法）。

## 预览与截图（唯一的验收手段）

```bash
node tools/preview.js                                   # 把 WXML 渲染成 HTML
node tools/shot2.js album-village album-press            # 截图到 tools/shots/
node tools/montage.js shots album-village album-press album-comic album-fridge
node tools/montage.js ref   album-village album-press album-comic album-fridge
```

`tools/fixtures.js` 里已经有四皮肤 × 全部页面的矩阵 fixture（命名规则 `<页面>-<皮肤>`，例如 `album-village`、`mine-press`、`message-comic`）。
如果某页 fixture 缺字段导致预览空白，**可以补 fixture**（那是只服务预览的假数据，不进小程序包）。

**验收时必须亲眼看截图**（用 `read_image` 读 `tools/shots/_montage-*.jpg`），和 `tools/ref/` 里对应的 4 张逐个比对：
标题文案、区块顺序、每个块的形态（圆角/描边/旋转/分隔线）、数字的字号层级、动作按钮的位置与样式。

## 文案（严格照参考稿）

参考稿的页面标题与小标题是固定的，直接照抄：

| 页面 | village | press | comic | fridge |
| --- | --- | --- | --- | --- |
| 时光 | 小径上的时光 | 时光专栏 | 时光分镜 | 回忆磁贴 |
| 相册 | 小径相簿 | 摄影版 | 照片分镜 | 照片磁贴 |
| 课表 | 课程花圃 | 本周课表 | 课表分镜 | 本周磁贴课表 |
| 我的 | 我的 | 我的 | 我的 | 我的 |
| 留言 | 留言 | 留言 | 留言 | 留言 |
| 配对 | 配对 | 配对 | 配对 | 配对 |
| 相册内页 | <相册名> | <相册名> | <相册名> | <相册名> |
| 状态记录 | 状态记录 | 状态记录 | 状态记录 | 状态记录 |
| 信笺 | 信笺 | 信笺 | 信笺 | 信笺 |
| 写信 | 写信 | 写信 | 写信 | 写信 |

页面 slug（`tools/ref/` 里的文件名用这个）：`timeline` `album` `schedule` `mine` `message` `pair` `album-detail` `history` `letter` `compose`。

## 项目界面约定（必读，来自 AGENTS.md）

- 优先用图标、符号、颜色、控件状态和布局表达操作与含义。
- 不要加重复解释界面的副标题、小字提示或装饰性说明。图标已表达的操作不再配一行解释。
- 表单标签用简短名词（「名称」「日期」「类型」），按钮直接写动作（「保存」「删除」）。
- 日期、数量、用户内容、错误原因属于必要信息，要保留。图标按钮要有 `aria-label`。
- 保持可爱简笔小动物和手账质感。五种主题色要能搭配任一皮肤（所以颜色只能用 `var(--accent)` `var(--deep)` `var(--paper)` `var(--wash)` `var(--light)` `var(--partner)` `var(--partner-deep)` 这些已定义变量，或中性的纸色/墨色）。
- 动效只反馈具体操作，避免整页或首屏卡片入场位移。

## 收尾自检

```bash
node tools/check.js        # 图标引用是否存在、事件方法是否实现
node tools/preview.js      # 不能有渲染报错
```

`check.js` 会报「绑定了但没实现的方法」——概念版里新增的 `bindtap` 必须在同组件的 JS 里实现。

## 交付格式

完成后回报：

1. 改了/新增了哪些文件；
2. 四个皮肤各一张最终截图路径（`tools/shots/` 下）；
3. 与参考稿的已知差异（如果有）；
4. `node tools/check.js` 的结果。
