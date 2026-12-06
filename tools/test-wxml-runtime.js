/**
 * 检查微信编译后的模板，而不是浏览器预览的合并模板。
 * 用法：node tools/test-wxml-runtime.js <wcc 生成的本地编译产物>
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fixtures = require('./fixtures.js').LIST;
const { TEMPLATES, getTemplate } = require('../utils/stationery.js');
const stickers = require('../utils/timeline-stickers.js');
const journalDiy = require('../utils/journal-diy.js');
const stickerMetrics = require('../utils/journal-sticker-metrics.js');

const target = process.argv[2];
if (!target) {
  throw new Error('请传入 wcc 生成的本地 WXML 编译产物');
}

const warnings = [];
const runtime = {
  window: {},
  console: {
    warn: (...args) => warnings.push(args.join(' ')),
    log: (...args) => warnings.push(args.join(' ')),
  },
};
vm.runInNewContext(fs.readFileSync(target, 'utf8'), runtime);
const parseRuntimeJson = vm.runInNewContext('JSON.parse', runtime);

function render(component, fixture, changes) {
  const template = runtime.$gwx('./components/' + component + '/' + component + '.wxml');
  assert.equal(typeof template, 'function', component + ' 应能渲染');
  return JSON.stringify(template({ ...fixture.data, conceptLayout: true, ...changes }, {}));
}

for (const skin of ['village', 'press', 'comic', 'fridge']) {
  const fixture = fixtures['home-' + skin];
  const avatars = { momoAvatar: '/images/ic/users-oat.png', taAvatar: '' };
  const home = render('tab-home', fixture, { ...avatars, unreadCount: 2 });
  for (const content of ['372', '木木', '小弦', '上课', '想你', '小弦的留言', '在上课，晚上找你。', '未读', '一起去看海', '61', '记账', '支出 ¥328.50 · 收入 ¥500.00']) {
    assert.ok(home.includes(content), skin + ' 首页缺少 ' + content);
  }
  assert.ok(!home.includes('最近的时光'), skin + ' 首页不应再包含最近的时光');
  if (skin === 'village') {
    assert.match(home, /"class":"field-flower"[^}]*"mode":"widthFix"/, '抱花小猫应按原图比例贴在背景上');
  }
  if (skin === 'press') {
    assert.ok(home.includes('木木 & 小弦'), '画报封面的名字应使用 & 分隔');
  }
  if (skin === 'village' || skin === 'fridge') {
    assert.ok(home.includes('concept-avatar__photo'), skin + ' 应显示自己的头像');
    assert.ok(home.includes('concept-avatar--ta'), skin + ' 应显示对方的头像或首字');
    assert.ok(home.includes('"小"'), skin + ' 应显示对方名字的首字');
  }
  const emptyHome = render('tab-home', fixture, {
    lastMessage: null,
    unreadCount: 0,
    ledgerSummary: { countText: '', summaryText: '' },
    nextMilestone: null,
  });
  for (const content of ['暂无留言', '新增日子', '记账', '暂无记录']) {
    assert.ok(emptyHome.includes(content), skin + ' 首页空状态缺少 ' + content);
  }

  const calendarFixture = fixtures['calendar-' + skin];
  const calendar = render('tab-calendar', calendarFixture, { filtersOpen: true });
  for (const content of ['一起去看海', '她的生日', '在一起', '61', '114', '372', '筛选', '新增日子']) {
    assert.ok(calendar.includes(content), skin + ' 日子页缺少 ' + content);
  }
  if (skin === 'village' || skin === 'fridge') {
    assert.ok(calendar.includes('"mode":"widthFix"'), skin + ' 的页脚贴纸应按原图比例显示');
  }
  const photo = '/images/journal/book-nap-kitten.png';
  const [first, ...rest] = calendarFixture.data.list;
  const withPhoto = render('tab-calendar', calendarFixture, { list: [{ ...first, bgImage: photo, bgImageSrc: photo, pinnedAt: 1 }, ...rest] });
  for (const content of ['concept-event--photo', 'concept-event__scrim', 'pin-line-white.png', photo]) {
    assert.ok(withPhoto.includes(content), skin + ' 的置顶照片卡缺少 ' + content);
  }
}

for (const skin of ['classic', 'village', 'press', 'comic', 'fridge']) {
  const appearance = { skinKey: skin, conceptLayout: skin !== 'classic' };
  const calendar = render('tab-calendar', fixtures.calendar, { ...appearance, tabs: [] });
  assert.doesNotMatch(calendar, /纪念|倒数|每年/, skin + ' 的日子卡片仍有标签');
  for (const content of ['她的生日', '3月14日', '118', '第一次见面', '今天', 'openSortMenu', 'startSortDrag']) {
    assert.ok(calendar.includes(content), skin + ' 的日子卡片缺少 ' + content);
  }
  const editor = render('tab-calendar', fixtures['calendar-editing'], appearance);
  assert.ok(!calendar.includes('removeEditedDay'), skin + ' 的列表还可直接删除日子');
  for (const content of ['每年重复', 'onRepeatChange', 'spring-switch is-on', '她的生日 还有', 'cal-hero--forward', 'removeEditedDay']) {
    assert.ok(editor.includes(content), skin + ' 日子编辑页缺少 ' + content);
  }
  assert.ok(!editor.includes('pickDir') && !editor.includes('"类型"'), skin + ' 日子编辑页仍有手动类型选择');
  const menu = render('tab-calendar', fixtures.calendar, {
    ...appearance, sortMenuMounted: true, sortMenuVisible: true, sortMode: 'manual',
    sortOptions: [
      { mode: 'default', text: '默认顺序' }, { mode: 'ascending', text: '天数从小到大' },
      { mode: 'descending', text: '天数从大到小' }, { mode: 'manual', text: '手动排序' },
    ],
  });
  for (const content of ['手动排序', '天数从小到大', '天数从大到小', '默认顺序', 'chooseSortMode', 'sort-option--checked']) {
    assert.ok(menu.includes(content), skin + ' 排序菜单缺少 ' + content);
  }
  assert.equal(menu.split('sort-option--checked').length - 1, 1, skin + ' 排序菜单只应选中一项');
  const dragged = render('tab-calendar', fixtures.calendar, {
    ...appearance, sortMode: 'manual', dragDayId: fixtures.calendar.data.list[1]._id,
    dragOffset: -90, dragNeighborOffsets: [110, 0], dragSettling: true,
  });
  for (const content of ['day-list--sorting', 'day-sort-card--settling', 'top:-90px;', 'top:110px;']) {
    assert.ok(dragged.includes(content), skin + ' 拖动让位缺少 ' + content);
  }
}

for (const skin of ['classic', 'village', 'press', 'comic', 'fridge']) {
  const footprints = [];
  for (const place of ['南京', '长沙', '武汉']) {
    footprints.unshift({ _id: place, place, date: '2026-11-23' });
    const view = render('tab-timeline', { data: {} }, {
      conceptLayout: skin !== 'classic', skinKey: skin, footprintView: true, footprints,
    });
    assert.ok(view.includes('一起走过') && view.includes('trip-card'), skin);
    const rows = view.split('"class":"trip-row ').slice(1);
    assert.equal(rows.length, footprints.length);
    rows.forEach((row, i) => {
      assert.ok(row.includes(footprints[i].place), skin);
      assert.equal(row.startsWith('trip-row--right'), footprints[i].place === '长沙', skin);
    });
  }
}
const letterPage = runtime.$gwx('./pages/letter/letter.wxml');
const letterCard = runtime.$gwx('./components/letter-card/letter-card.wxml');
const journal = journalDiy.toView({
  version: 2,
  paperId: 'mist-blue',
  head: { size: 55, paperId: 'clear' },
  tail: { size: 20, paperId: 'sage' },
  left: { size: 14, paperId: 'clear' },
  right: { size: 8, paperId: 'blush' },
  layers: [{ key: 'k1', stickerId: 'flower-kitten', x: 41, y: 52, size: 30, rotation: 15, underText: true }],
});
const customTpl = getTemplate(journalDiy.TEMPLATE_ID);
const shellClass = /"class":"[^"]*\bmain-shell\b[^"]*"/g;
assert.equal(stickers.STICKERS.length, 69, '应收录全部 69 件贴纸素材');
assert.equal(new Set(stickers.STICKERS.map((sticker) => sticker.id)).size, stickers.STICKERS.length, '贴纸 ID 不能重复');
for (const sticker of stickers.STICKERS) {
  assert.ok(fs.existsSync(path.join(__dirname, '..', sticker.src)), '缺少贴纸文件 ' + sticker.src);
  const frame = stickerMetrics.get(sticker.id, 26, 0);
  assert.ok(frame.imageWidth > 1 && frame.imageHeight > 1, '缺少贴纸像素边界 ' + sticker.id);
}
for (const paper of journalDiy.PAPERS) {
  assert.ok(fs.existsSync(path.join(__dirname, '..', paper.src)), '缺少底板文件 ' + paper.src);
}

for (const skin of ['village', 'press', 'comic', 'fridge', 'stickers']) {
  const conceptLayout = skin !== 'stickers';
  const shellCount = conceptLayout ? 1 : 0;
  const skinData = { skinKey: skin, myTint: 'rose', conceptLayout };
  const compose = fixtures[conceptLayout ? 'compose-' + skin : 'letter-edit'].data;
  const view = fixtures[conceptLayout ? 'letter-' + skin : 'letter-view'].data;
  const sticker = stickers.getSticker('flower-kitten');
  stickers.GROUPS.forEach((category, index) => {
    const picker = JSON.stringify(letterPage({ ...compose, ...skinData, activePanel: 'sticker', journalStep: 'layout',
      stickerGroupIndex: index }, {}));
    assert.equal((picker.match(/"bindtap":"pickStickerGroup"/g) || []).length, stickers.GROUPS.length);
    assert.equal((picker.match(/"bindtap":"pickSticker"/g) || []).length, category.items.length);
    assert.ok(category.items.every((item) => picker.includes(item.src)), skin + ' 应显示该组的全部贴纸');
    assert.ok(picker.includes('sticker-picker') && !picker.includes('journal-tray') && !picker.includes('sticker-sample'), skin + ' 应使用统一贴纸抽屉');
  });

  const entryPhoto = '/images/journal/umbrella-pets.png';
  const otherPhoto = '/images/journal/camera-dog.png';
  const entryPhotos = [{ url: entryPhoto, x: 50, y: 12 }, { url: otherPhoto, x: 50, y: 50 }];
  const group = { key: '2026-11', items: [
    { _id: 'blank', title: '不贴的记录', stickerId: '', stickerSrc: '' },
    { _id: 'chosen', title: '有贴纸的记录', text: '日记正文', fontCss: 'WithMeHandwrite, serif', stickerId: sticker.id, stickerSrc: sticker.src, stickerSide: 'left', coverPhoto: entryPhotos[0], photos: entryPhotos },
  ] };
  const timeline = render('tab-timeline', fixtures['timeline-fridge'], { ...skinData, groups: [group], displayGroups: [group], monthIndex: 0 });
  assert.ok(timeline.includes(sticker.src), skin + ' 应显示选择的贴纸');
  assert.equal((timeline.match(conceptLayout ? /"class":"entry__art"/g : /"class":"wall-item__sticker [^"]*"/g) || []).length, 1, skin + ' 不应为不贴的记录渲染贴纸');
  assert.ok(timeline.includes(conceptLayout ? 'entry--sticker-left' : 'wall-item__sticker--left'), skin + ' 应按选择的位置显示');
  assert.ok(timeline.includes(entryPhoto), skin + ' 应显示记录配图');
  assert.ok(!timeline.includes(otherPhoto), skin + ' 列表只显示第一张照片');
  assert.equal((timeline.match(/"tag":"wx-cover-photo"/g) || []).length, 1, skin + ' 只应给有配图的记录显示一张照片');
  assert.ok(timeline.includes('"y":12'), skin + ' 应使用保存的配图取景');
  if (conceptLayout) {
    for (const part of ['title', 'text']) {
      const style = new RegExp('"class":"entry__' + part + '(?: [^"]*)?","style":"font-family: WithMeHandwrite, serif;"');
      assert.match(timeline, style, skin + ' 的列表应使用记录字体');
    }
  }

  const previewPhotos = entryPhotos.map((photo) => ({ ...photo, preview: photo.url }));
  const photoDrawer = JSON.stringify(letterPage({ ...compose, ...skinData, activePanel: 'photos', formPhotos: previewPhotos }, {}));
  assert.ok(photoDrawer.includes('"bind:focuschange":"adjustCover"') && photoDrawer.includes('"bindtouchstart":"startPhotoDrag"') &&
    photoDrawer.includes('"catchtouchmove":"dragPhoto"') && photoDrawer.includes('"catchtouchend":"finishPhotoDrag"'), skin + ' 应支持拖动调序和取景');
  const photoReader = JSON.stringify(letterPage({ ...view, ...skinData, viewItem: { ...view.viewItem, photoUrl: entryPhoto, photos: previewPhotos } }, {}));
  for (const [mode, page] of [['阅读', photoReader], ['编辑', photoDrawer]]) {
    assert.equal((page.match(/"bindtap":"previewPhoto"/g) || []).length, entryPhotos.length, skin + mode + ' 应支持点开所有照片');
    assert.ok(page.includes(entryPhoto) && page.includes(otherPhoto), skin + mode + ' 应显示全部照片');
    assert.ok(page.indexOf('letter-gallery') < page.indexOf('wx-letter-card'), skin + mode + ' 的宫格应在信纸上方');
    assert.ok(!page.includes('"photoUrl":'), skin + mode + ' 的照片不可再传给信纸');
  }

  for (const template of TEMPLATES) {
    const selection = { ...skinData, templateId: template.id };
    const editor = JSON.stringify(letterPage({ ...compose, ...selection, journalStep: 'layout', activePanel: 'template',
      templates: [customTpl, ...TEMPLATES] }, {}));
    const reader = JSON.stringify(letterPage({ ...view, ...selection }, {}));
    const templateProp = '"templateId":"' + template.id + '"';

    assert.equal((editor.match(/"bindtap":"pickTemplate"/g) || []).length, TEMPLATES.length + 1, skin + ' 应显示自定义和全部模板');
    assert.ok(editor.includes('tpl-custom') && editor.includes('自定义'), skin + ' 缺少自定义模板入口');
    assert.ok(editor.includes('"data-id":"' + template.id + '","id":"tpl-' + template.id + '"'), skin + ' 缺少模板 ' + template.id);
    assert.ok(editor.includes('"mode":"full"') && editor.includes(templateProp) &&
      editor.includes('"journalEditable":true') && editor.includes('journal-paper-tabs'), skin + ' 预设信纸应使用统一纸面抽屉');
    const writer = JSON.stringify(letterPage({ ...compose, ...selection, journalStep: 'text', activePanel: '' }, {}));
    assert.equal((writer.match(/"adjustPosition":true/g) || []).length, 2, skin + ' 预设信纸应使用同一原生文字编辑器');
    assert.ok(reader.includes('"mode":"full"') && reader.includes(templateProp), skin + ' 阅读应使用记录的模板');
    assert.equal((editor.match(shellClass) || []).length, shellCount, skin + ' 写信外框层数错误');
    assert.equal((reader.match(shellClass) || []).length, shellCount, skin + ' 阅读外框层数错误');
    assert.equal(editor.includes('letter-skinned tone-rose'), conceptLayout, skin + ' 写信应使用对应外框');
    assert.equal(reader.includes('letter-skinned tone-rose'), conceptLayout, skin + ' 阅读应使用对应外框');
  }

  const custom = { ...skinData, templateId: journalDiy.TEMPLATE_ID, journal };
  const customText = JSON.stringify(letterPage({ ...compose, ...custom, journalStep: 'text', activePanel: '' }, {}));
  const customLayout = { ...compose, ...custom, journalStep: 'layout', journalSelection: 'k1' };
  const customClean = JSON.stringify(letterPage({ ...customLayout, activePanel: '' }, {}));
  const customEdit = JSON.stringify(letterPage({ ...customLayout, activePanel: 'paper', paperTab: 'template', journalPapers: journalDiy.PAPERS }, {}));
  const spaceLayout = { ...customLayout, activePanel: 'paper', paperTab: 'space', journalRegions: journalDiy.REGIONS,
    journalSpacePapers: journalDiy.SPACE_PAPERS, journalSpaceMax: journalDiy.MAX_SPACE_SIZE, journalSideMax: journalDiy.MAX_SIDE_SIZE };
  const spacePicker = JSON.stringify(letterPage({ ...spaceLayout, journalRegion: 'left' }, {}));
  const headPicker = JSON.stringify(letterPage({ ...spaceLayout, journalRegion: 'head' }, {}));
  const customStickers = JSON.stringify(letterPage({ ...customLayout, activePanel: 'sticker', stickerGroupIndex: 0 }, {}));
  const customPreview = JSON.stringify(letterPage({ ...customLayout, previewing: true, activePanel: '' }, {}));
  const customView = JSON.stringify(letterPage(parseRuntimeJson(JSON.stringify({ ...view, ...custom })), {}));
  assert.equal((customText.match(/"adjustPosition":true/g) || []).length, 2, skin + ' 写字时标题和正文都应原生避让');
  assert.ok(customText.includes('"tag":"wx-input"') && customText.includes('"tag":"wx-textarea"'));
  assert.ok(!customText.includes('"tag":"wx-scroll-view"') && !customText.includes('journal-tools'));
  assert.ok(customClean.includes('sticker-float') && !customClean.includes('journal-tray') &&
    !/"class":"journal-tools(?: |")/.test(customClean), skin + ' 选中贴纸时底部应浮出轻量调节条');
  assert.ok(customEdit.includes('"journalEditable":true') && customEdit.includes('"mode":"full"') && !customEdit.includes('"tag":"wx-textarea"'));
  assert.ok(customPreview.includes('"journalEditable":false') && !customPreview.includes('journal-steps') && !customPreview.includes('editor-bar') && !customPreview.includes('sticker-float'));
  assert.equal((customEdit.match(/"bindtap":"pickJournalPaper"/g) || []).length, journalDiy.PAPERS.length + journalDiy.SPACE_PAPERS.length);
  assert.ok(customClean.includes('移除贴纸') && customClean.includes('"bind:journalmove":"moveJournalSticker"'));
  assert.ok(spacePicker.includes('页首') && spacePicker.includes('页尾') && spacePicker.includes('透明'));
  assert.ok(spacePicker.includes('左侧') && spacePicker.includes('右侧') && spacePicker.includes('宽度'));
  assert.ok(spacePicker.includes('"tag":"wx-slider"') && spacePicker.includes('"max":20') && headPicker.includes('"max":60'));
  assert.ok(spacePicker.includes('"bindchanging":"previewJournalSpaceSize"') && spacePicker.includes('"bindchange":"commitJournalSpaceSize"'));
  assert.equal((spacePicker.match(/"bindtap":"pickJournalPaper"/g) || []).length, journalDiy.PAPERS.length + journalDiy.SPACE_PAPERS.length);
  assert.ok(spacePicker.includes('journal-paper__swatch--clear') && customClean.includes('文字下'));
  assert.equal((customStickers.match(/"bindtap":"pickSticker"/g) || []).length, stickers.GROUPS[0].items.length);
  assert.ok(!customStickers.includes('sticker-sides') && customStickers.includes('drawer-mask'));
  assert.ok(!customClean.includes('写字') && !customClean.includes('撤销') && !customClean.includes('重做'));
  assert.ok(customView.includes(journal.paper.src) && customView.includes(journal.layers[0].src));
  assert.ok(!customView.includes('sticker-float'));
}

for (const [mode, journalEditable] of [['full', true], ['full', false], ['compact', false]]) {
  const rendered = JSON.stringify(letterCard({ mode, journal, journalEditable, journalSelection: 'k1', text: '手账内容', tid: customTpl.id, tpl: customTpl, d: { dotFullDate: '2026.11.21' } }, {}));
  assert.ok(rendered.includes(journal.paper.src));
  assert.equal(rendered.includes(journal.layers[0].src), mode !== 'compact');
  const { frame } = journal.layers[0];
  const geometry = 'left:' + (41 + frame.offsetX) + '%;margin-top:' + (52 + frame.offsetY) +
    '%;width:' + frame.width + '%;padding-top:' + frame.height + '%;transform:translate(-50%, -50%) rotate(15deg);';
  assert.equal(rendered.includes(geometry), mode !== 'compact');
  assert.equal(rendered.includes('is-selected') && rendered.includes('"catchtouchmove":"moveJournalDrag"'), journalEditable);
  assert.equal(rendered.includes('diy-board__extension--guide'), journalEditable);
  if (mode !== 'compact') {
    assert.ok(rendered.includes('background-color:transparent;') && rendered.includes(journal.tail.paper.src));
    assert.ok(rendered.includes('width:14%;background-color:transparent;') && rendered.includes(journal.right.paper.src));
    assert.ok(rendered.includes('diy-board__sticker--under') && rendered.includes('opacity:0.46;'));
  }
  assert.ok(!rendered.includes('"tag":"wx-textarea"') && !rendered.includes('"tag":"wx-input"'));
  if (mode !== 'compact') assert.ok(rendered.indexOf('diy-board"') < rendered.indexOf('手账内容') && rendered.indexOf('手账内容') < rendered.indexOf(journal.layers[0].src));
}
assert.deepEqual(warnings, [], '微信模板渲染不应报错');
console.log('微信编译产物验证通过，五套皮肤均可使用全部信纸和自定义手账。');
