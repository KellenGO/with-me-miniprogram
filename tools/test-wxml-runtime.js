/**
 * 检查微信编译后的模板，而不是浏览器预览的合并模板。
 * 用法：node tools/test-wxml-runtime.js <wcc 生成的本地编译产物>
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const fixtures = require('./fixtures.js').LIST;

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

function render(component, fixture, changes) {
  const template = runtime.$gwx('./components/' + component + '/' + component + '.wxml');
  assert.equal(typeof template, 'function', component + ' 应能渲染');
  return JSON.stringify(template({ ...fixture.data, conceptLayout: true, ...changes }, {}));
}

for (const skin of ['village', 'press', 'comic', 'fridge']) {
  const fixture = fixtures['home-' + skin];
  const avatars = { momoAvatar: '/images/ic/users-oat.png', taAvatar: '' };
  const home = render('tab-home', fixture, { ...avatars, unreadCount: 2 });
  for (const content of ['372', '木木', '小弦', '上课', '想你', '小弦的留言', '在上课，晚上找你。', '未读', '一起去看海', '61', '最近的时光', '很辣的粉']) {
    assert.ok(home.includes(content), skin + ' 首页缺少 ' + content);
  }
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
  const emptyHome = render('tab-home', fixture, { lastMessage: null, unreadCount: 0, recent: [], nextMilestone: null });
  for (const content of ['暂无留言', '新增日子', '最近的时光', '新增记录']) {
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
  const withPhoto = render('tab-calendar', calendarFixture, { list: [{ ...first, bgImage: photo, pinnedAt: 1 }, ...rest] });
  for (const content of ['concept-event--photo', 'concept-event__scrim', 'pin-line-white.png', photo]) {
    assert.ok(withPhoto.includes(content), skin + ' 的置顶照片卡缺少 ' + content);
  }
}
assert.deepEqual(warnings, [], '微信模板渲染不应报错');
console.log('微信编译产物验证通过，四套首页及空状态、四套日子页均有对应内容。');
