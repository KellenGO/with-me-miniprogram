/**
 * 预览用的假数据。
 *
 * 每个页面写两份：有数据 / 空状态。
 * 空状态一定要看 —— 新用户第一次打开就是那个样子，
 * 「还没有记录」写得丑的话第一印象就毁了。
 */

const periods = require('../utils/periods.js');
const time = require('../utils/time.js');
const courseColors = require('../utils/course-colors.js');
const theme = require('../utils/theme.js');
const stickers = require('../utils/timeline-stickers.js');
const timelinePhotos = require('../utils/timeline-photos.js');
const journalDiy = require('../utils/journal-diy.js');
const ledgerUtil = require('../utils/ledger.js');
const ledgerIcons = require('../utils/ledger-icons.js');

// ---------------- 首页 ----------------

const homeFull = {
  loading: false,
  errorText: '',
  daysTogether: 372,
  startDateText: '2025年11月14日',
  todayText: '11月16日 · 周一',
  weekdayText: '周一',
  momoName: '木木',
  taName: '小弦',
  momoAvatar: '',
  taAvatar: '',
  myStatusHas: true,
  myStatusKind: 'school',
  myStatusIcon: 'school',
  myStatusText: '上课',
  myStatusNote: '高数 · 教三201',
  myStatusRemain: '还剩 3 小时',
  myStatusAutoTag: '',
  taStatusHas: true,
  taStatusKind: 'heart',
  taStatusIcon: 'heart',
  taStatusText: '想你',
  taStatusNote: '晚上一起吃面',
  taStatusRemain: '还剩 18 小时',
  taStatusAutoTag: '',
  statusSheet: false,
  statusMode: 'manual',
  statusTarget: 'momo',
  statusDraftKind: 'school',
  statusDraftIcon: 'school',
  statusDraftLabel: '上课',
  statusNote: '',
  autoClassEnabled: true,
  autoRules: [
    { id: 'r1', start: '23:00', end: '07:30', kind: 'sleep', icon: 'zzz', label: '睡觉', note: '晚安啦', enabled: true },
  ],
  autoStatusChoices: require('../utils/status.js').STATUS_OPTIONS.filter(function (o) { return o.kind !== 'idle'; }),
  ruleStart: '12:30',
  ruleEnd: '14:00',
  ruleKind: 'coffee',
  ruleIcon: 'coffee',
  ruleLabel: '喝东西',
  ruleNote: '',
  rulePickingKind: false,
  lastMessage: { whoName: '小弦', who: 'ta', text: '在上课，晚上找你' },
  unreadCount: 2,
  nextMilestone: {
    title: '一起去看海',
    dateText: '1月20日',
    weekdayText: '周三',
    dirText: '还有',
    mainText: '65',
    unit: '天',
    isToday: false,
    dir: 'forward',
  },
  promiseSummary: {
    totalCount: 5,
    pendingCount: 3,
    doneCount: 2,
    needMyAgreeCount: 1,
    highlightTitle: '冬天一起去滑雪',
    highlightState: 'need_my_agree',
    progressText: '2/5',
  },
  ledgerSummary: {
    monthKey: '2026-11',
    monthLabel: '11月',
    entryCount: 4,
    expenseCents: 32850,
    incomeCents: 50000,
    expenseText: '¥328.50',
    incomeText: '¥500.00',
    countText: '11月 · 4笔',
    summaryText: '支出 ¥328.50 · 收入 ¥500.00',
  },
};

const homeEmpty = Object.assign({}, homeFull, {
  myBio: '今天也要好好生活',
  taBio: '晚风很温柔，记得早点睡',
  myStatusHas: false,
  myStatusKind: 'idle',
  myStatusIcon: 'sun',
  myStatusText: '没设状态',
  myStatusNote: '',
  myStatusRemain: '',
  myStatusAutoTag: '',
  taStatusHas: false,
  taStatusKind: 'idle',
  taStatusIcon: 'sun',
  taStatusText: '没设状态',
  taStatusNote: '',
  taStatusRemain: '',
  taStatusAutoTag: '',
  statusSheet: false,
  lastMessage: null,
  unreadCount: 0,
  nextMilestone: null,
  promiseSummary: {
    totalCount: 0,
    pendingCount: 0,
    doneCount: 0,
    needMyAgreeCount: 0,
    highlightTitle: '',
    highlightState: 'empty',
    progressText: '',
  },
  ledgerSummary: {
    monthKey: '2026-11',
    monthLabel: '11月',
    entryCount: 0,
    expenseCents: 0,
    incomeCents: 0,
    expenseText: '',
    incomeText: '',
    countText: '',
    summaryText: '',
  },
});

// ---------------- 课表 ----------------

/** 生成一个人的网格。plan 是「行 -> 列 -> [课程名, 地点, 占几节]」。 */
function makeSchedule(name, nowIndex, plan, stateText) {
  const rows = periods.SCHEDULE_MOMO.map(function (p, idx) {
    return {
      index: idx + 1,
      startTime: periods.hhmm(p.start),
      endTime: periods.hhmm(p.end),
      timeText: periods.rangeText(p),
      gapBefore: idx > 0 && p.start - periods.SCHEDULE_MOMO[idx - 1].end >= 60,
      isNow: idx + 1 === nowIndex,
    };
  });

  const flatCourses = [];
  const total = rows.length;
  for (let p = 0; p < total; p += 1) {
    for (let d = 0; d < 7; d += 1) {
      const c = plan[p] && plan[p][d];
      if (c) flatCourses.push({ name: c[0] });
    }
  }
  const colorMap = courseColors.buildColorMap(flatCourses);
  const todayDay = 6;

  const grid = [];
  for (let p = 0; p < total; p += 1) {
    const row = [];
    for (let d = 0; d < 7; d += 1) {
      const c = plan[p] && plan[p][d];
      if (!c) {
        row.push(null);
        continue;
      }
      const span = c[2] || 0;
      const totalSpan = span + 1;
      const start = p + 1;
      const end = p + 1 + span;
      const isNow = d === todayDay && nowIndex >= start && nowIndex <= end;
      const palette = courseColors.resolveCourseColor({ name: c[0] }, colorMap);
      row.push({
        _id: 'c' + p + '-' + d,
        fullName: c[0],
        name: c[0],
        room: c[1] || '',
        day: d,
        start: start,
        end: end,
        isNow: isNow,
        isStart: true,
        isEnd: span === 0,
        showText: true,
        span: totalSpan,
        blockHeight: totalSpan * 100 + (totalSpan - 1) * 4,
        blockStyle: courseColors.blockStyleOf(palette, isNow),
        nameStyle: 'color: ' + palette.text + ';',
        roomStyle: 'color: ' + palette.roomText + ';',
        dotStyle: 'background: rgba(' + palette.rgb + ', 0.94);',
      });
    }
    grid.push(row);
  }

  return {
    loading: false,
    week: ['一', '二', '三', '四', '五', '六', '日'],
    todayDay: todayDay,
    viewWho: 'momo',
    momoName: '木木',
    taName: '小弦',
    rows: rows,
    grid: grid,
    nowIndex: nowIndex,
    stateText: stateText,
    editing: false,
    formId: '',
    formName: '',
    formRoom: '',
    formDayIndex: 0,
    formStartIndex: 0,
    formEndIndex: 0,
    formColor: '',
    colorOptions: courseColors.COURSE_COLORS,
    weekOptions: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
    startOptions: rows.map(function (r) {
      return '第' + r.index + '节';
    }),
    endOptions: rows.map(function (r) {
      return '第' + r.index + '节';
    }),
    todayCourses: [
      {
        _id: 't1',
        name: '晚课选修',
        room: '教四201',
        timeText: '18:30-19:20',
        start: 9,
        end: 9,
        status: 'now',
        colorSolid: courseColors.resolveCourseColor({ name: '晚课选修' }, colorMap).solid,
      },
    ],
  };
}

// 木木的课：周一满，周三空，周日下午有课
const momoPlan = [
  /* 1 */[['高等数学', '教三201'], null, ['英语', '教二108'], null, ['大学物理', '教一302'], null, null],
  /* 2 */[null, ['机械设计基础', '教三102', 2], null, ['体育', '西操场'], null, null, null],
  /* 3 */[['程序设计', '机房 A'], null, null, ['.NET', '机房 B'], null, null, null],
  /* 4 */[['程序设计', '机房 A'], null, null, ['.NET', '机房 B'], null, null, null],
  /* 5 */[['马克思', '教一302'], null, null, ['数据库', '教二203'], null, null, null],
  /* 6 */[null, ['大学物理实验', '理科楼'], null, ['数据库', '教二203'], null, null, null],
  /* 7 */[],
  /* 8 */[],
  /* 9 */[['晚课选修', '教四201'], null, null, null, null, null, null],
  /* 10 */[],
  /* 11 */[],
];

const scheduleFull = makeSchedule('momo', 9, momoPlan, '第 9 节 · 还有 10 分钟');

const scheduleEmpty = makeSchedule(
  'momo',
  0,
  [[], [], [], [], [], [], [], [], [], [], []],
  '今天的课上完了'
);
scheduleEmpty.todayCourses = [];

// ---------------- 时光 ----------------

const MOODS = [
  { key: 'happy', emoji: '😊', text: '开心' },
  { key: 'love', emoji: '🥰', text: '想你' },
  { key: 'calm', emoji: '😌', text: '平静' },
  { key: 'tired', emoji: '😪', text: '累了' },
  { key: 'sad', emoji: '🥲', text: '难过' },
  { key: 'angry', emoji: '😤', text: '生气' },
];

const stationery = require('../utils/stationery.js');
const fonts = require('../utils/fonts.js');

const timelineFull = {
  loading: false,
  footprintView: false,
  footprints: [],
  startDate: '2025-11-09',
  fontVersion: 0,
  groups: [
    {
      key: '2026-11',
      title: '2026年11月',
      items: [
        {
          _id: 'e1',
          whoClass: 'momo',
          whoName: '木木',
          initial: '木',
          date: '2026-11-16',
          dateHuman: '今天',
          dateFormatted: '11月16日',
          moodEmoji: '😊',
          moodText: '开心',
          templateId: 'envelope',
          fontId: 'handwrite',
          align: 'left',
          title: '辣到眼红的小粉店',
          text: '今天一起去吃了那家很辣的粉，她辣到眼睛红红的还在笑。后来又顺路买了两杯冰豆奶边走边喝。',
          photoUrl: '',
          visibility: 'both',
          isSelfOnly: false,
          isPending: false,
          pendingText: '',
          visibleAtText: '',
          visibleAtShort: '',
        },
        {
          _id: 'e2',
          whoClass: 'ta',
          whoName: '小弦',
          initial: '小',
          date: '2026-11-15',
          dateHuman: '昨天',
          dateFormatted: '11月15日',
          moodEmoji: '🥰',
          moodText: '想你',
          templateId: 'calendar',
          fontId: 'cute',
          align: 'left',
          title: '',
          text: '上课偷偷想他，想得出神被老师点名了，全班都在笑。',
          photoUrl: '',
          visibility: 'self',
          isSelfOnly: true,
          isPending: false,
          pendingText: '',
          visibleAtText: '',
          visibleAtShort: '',
        },
        {
          _id: 'e3',
          whoClass: 'momo',
          whoName: '木木',
          initial: '木',
          date: '2026-11-12',
          dateHuman: '11月12日',
          dateFormatted: '11月12日',
          moodEmoji: '😌',
          moodText: '平静',
          templateId: 'lined',
          fontId: 'cute',
          align: 'left',
          title: '',
          text: '没什么特别的事，就是很安稳的一天，想把这份平静留给未来的我们。',
          photoUrl: '',
          visibility: 'both',
          isSelfOnly: false,
          isPending: true,
          pendingText: '2026-12-24 才可见',
          visibleAtText: '2026-12-24',
          visibleAtShort: '12月24日',
        },
        {
          _id: 'e4',
          whoClass: 'ta',
          whoName: '小弦',
          initial: '小',
          date: '2026-11-10',
          dateHuman: '11月10日',
          dateFormatted: '11月10日',
          moodEmoji: '😊',
          moodText: '开心',
          templateId: 'notebook',
          fontId: 'cute',
          align: 'left',
          title: '',
          text: '文字信件总有一种老派浪漫的质感，而时间是我们的见证者。',
          photoUrl: '',
          visibility: 'both',
          isSelfOnly: false,
          isPending: false,
          pendingText: '',
          visibleAtText: '',
          visibleAtShort: '',
        },
        {
          _id: 'e5',
          whoClass: 'momo',
          whoName: '木木',
          initial: '木',
          date: '2026-11-08',
          dateHuman: '11月8日',
          dateFormatted: '11月8日',
          moodEmoji: '😌',
          moodText: '平静',
          templateId: 'autumn',
          fontId: 'serif',
          align: 'left',
          title: '',
          text: '晚风落叶，银杏叶铺满了操场旁边的小路。',
          photoUrl: '',
          visibility: 'both',
          isSelfOnly: false,
          isPending: false,
          pendingText: '',
          visibleAtText: '',
          visibleAtShort: '',
        },
        {
          _id: 'e6',
          whoClass: 'ta',
          whoName: '小弦',
          initial: '小',
          date: '2026-11-05',
          dateHuman: '11月5日',
          dateFormatted: '11月5日',
          moodEmoji: '🥰',
          moodText: '想你',
          templateId: 'postcard',
          fontId: 'handwrite',
          align: 'left',
          title: '',
          text: '在这个快节奏的时代里，写信给远方的你。',
          photoUrl: '',
          visibility: 'both',
          isSelfOnly: false,
          isPending: false,
          pendingText: '',
          visibleAtText: '',
          visibleAtShort: '',
        },
      ],
    },
  ],
  monthKeys: ['2026-11'],
  monthIndex: 0,
  monthTitle: '2026年11月',
  momoName: '木木',
  taName: '小弦',
  today: '2026-11-16',
};

timelineFull.displayGroups = timelineFull.groups;

const timelineEmpty = Object.assign({}, timelineFull, {
  groups: [],
  displayGroups: [],
  monthKeys: [],
  monthTitle: '',
});

const letterViewFull = {
  loading: false,
  notFound: false,
  mode: 'view',
  previewing: false,
  editId: 'e1',
  isMine: true,
  templates: stationery.TEMPLATES,
  fontList: fonts.FONT_LIST,
  moods: MOODS,
  templateId: 'envelope',
  fontId: 'handwrite',
  fontVersion: 0,
  fontLoading: false,
  fontStatusMap: {},
  align: 'left',
  deskBg: stationery.getTemplate('envelope').deskBg,
  isDarkDesk: true,
  whoName: '木木',
  startDate: '2025-11-09',
  today: '2026-11-16',
  canvasHeight: 720,
  exporting: false,
  viewItem: {
    _id: 'e1',
    whoClass: 'momo',
    whoName: '木木',
    whoAvatar: '',
    initial: '木',
    date: '2026-10-29',
    dateFormatted: '2026年10月29日',
    moodEmoji: '🥰',
    moodText: '想你',
    title: '给你的秋日信',
    text: '突然想到秋天快过完了，于是想给你写信。人们都说秋天是收获的季节，只要想到你在，整个秋天都变温柔了。',
    photoUrl: '',
    pinnedAt: 1,
    isSelfOnly: false,
    isPending: false,
    pendingText: '',
  },
};

const letterFull = letterViewFull;

/** 信笺概念版：与参考稿同一份信（11月20日 · 木木 / 路过那家小店 / 一行正文） */
const letterConceptView = Object.assign({}, letterViewFull, {
  viewItem: Object.assign({}, letterViewFull.viewItem, {
    _id: 'e1',
    date: '2026-11-20',
    dateFormatted: '2026年11月20日',
    title: '路过那家小店',
    text: '今天一起去吃了那家很辣的粉。',
  }),
});

const letterEditFull = {
  loading: false,
  notFound: false,
  mode: 'edit',
  previewing: false,
  editId: 'e1',
  isMine: true,
  templates: [stationery.getTemplate(journalDiy.TEMPLATE_ID), ...stationery.TEMPLATES],
  journalPapers: journalDiy.PAPERS,
  journalSpacePapers: journalDiy.SPACE_PAPERS,
  journalSpaceMax: journalDiy.MAX_SPACE_SIZE,
  journalSideMax: journalDiy.MAX_SIDE_SIZE,
  journalSliderColor: theme.getTheme('oat').primary,
  journalRegions: journalDiy.REGIONS,
  journalRegion: 'head',
  paperTab: 'template',
  journal: journalDiy.toView({
    layers: [{ key: 's1', stickerId: 'flower-kitten', x: 76, y: 42, size: 26, rotation: 0 }],
  }, stationery.getTemplate('lined').deskBg),
  journalSpacePreview: null,
  journalSelection: '',
  journalStep: 'layout',
  writingFocus: false,
  writingPaperBg: stationery.getTemplate('lined').paperBg,
  writingPaperSrc: '',
  writingInkColor: stationery.getTemplate('lined').inkColor,
  writingAccentColor: stationery.getTemplate('lined').accentColor,
  writingMutedColor: stationery.getTemplate('lined').mutedColor,
  writingRuled: stationery.getTemplate('lined').ruled,
  writingFontCss: fonts.getFontFamilyCss('cute'),
  journalCanUndo: false,
  journalCanRedo: false,
  stickerGroups: stickers.GROUPS,
  stickerGroupIndex: 0,
  formSticker: null,
  formStickerSide: 'right',
  fontList: fonts.FONT_LIST,
  moods: MOODS,
  templateId: 'lined',
  fontId: 'cute',
  fontVersion: 0,
  fontLoading: false,
  fontStatusMap: {},
  align: 'left',
  deskBg: stationery.getTemplate('lined').deskBg,
  isDarkDesk: false,
  formTitle: '辣到眼红的小粉店',
  formText: '今天一起去吃了那家很辣的粉，她辣到眼睛红红的还在笑。',
  formMood: 'happy',
  formMoodText: '开心',
  formDate: '2026-10-29',
  formDateText: '10月29日 周四',
  formPhotos: [],
  photoIndex: 0,
  photoLimit: timelinePhotos.MAX_PHOTOS,
  formVisibility: 'both',
  formPinned: false,
  formPinnedAt: 0,
  formVisibleAt: 0,
  formVisibleAtText: '',
  hasOptionsDot: true,
  whoName: '木木',
  startDate: '2025-11-09',
  today: '2026-11-16',
  keyboardHeight: 0,
  activePanel: '',
  activePanelMounted: false,
  activePanelVisible: false,
  panelType: '',
  canvasHeight: 720,
};

// ---------------- 相册 ----------------

const albumFull = {
  loading: false,
  albums: [
    { _id: 'a1', name: '旅行', cover: '', count: 24, preview: [] },
    { _id: 'a2', name: '日常', cover: '', count: 87, preview: [] },
    { _id: 'a3', name: '他拍的', cover: '', count: 6, preview: [] },
    { _id: 'a4', name: '吃过的饭', cover: '', count: 31, preview: [] },
  ],
  unfiledCount: 3,
  totalPhotos: 151,
  naming: false,
  nameMode: 'create',
  nameValue: '',
  renameId: '',
};

/** 概念版相册：与参考稿一一对应的两个相册 + 未分类，封面用示意照片 */
const albumConcept = {
  loading: false,
  albums: [
    { _id: 'a1', name: '日常', cover: '', count: 24, preview: [] },
    { _id: 'a2', name: '路上', cover: '', count: 18, preview: [] },
  ],
  unfiledCount: 3,
  totalPhotos: 45,
  naming: false,
  nameMode: 'create',
  nameValue: '',
  renameId: '',
};

const albumEmpty = {
  loading: false,
  albums: [],
  unfiledCount: 0,
  totalPhotos: 0,
  naming: false,
  nameMode: 'create',
  nameValue: '',
  renameId: '',
};

const albumDetailEmpty = { loading: false, albumName: '日常', list: [] };

/** 两张冷调静物示意图，用于相册/相册内页的版式核对 */
function samplePhoto(id, c1, c2, c3) {
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">' +
      '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="' + c1 + '"/><stop offset="60%" stop-color="' + c2 + '"/>' +
      '<stop offset="100%" stop-color="' + c3 + '"/></linearGradient></defs>' +
      '<rect width="480" height="360" fill="url(#' + id + ')"/>' +
      '<ellipse cx="300" cy="230" rx="130" ry="92" fill="#fff" fill-opacity="0.16"/>' +
      '<ellipse cx="150" cy="150" rx="86" ry="64" fill="#fff" fill-opacity="0.10"/>' +
    '</svg>'
  );
}
const SAMPLE_PHOTO_A = samplePhoto('pa', '#7f8f96', '#b7c2c4', '#dfd3c6');
const SAMPLE_PHOTO_B = samplePhoto('pb', '#8c9aa0', '#c2cbc9', '#e2d9cd');

// 概念版相册的封面：两张示意静物，与参考稿的「两杯茶 / 雏菊」位置对应
albumConcept.albums[0].preview = [SAMPLE_PHOTO_A];
albumConcept.albums[0].cover = SAMPLE_PHOTO_A;
albumConcept.albums[1].preview = [SAMPLE_PHOTO_B];
albumConcept.albums[1].cover = SAMPLE_PHOTO_B;

const albumDetailFull = {
  loading: false,
  albumName: '日常',
  list: [
    { _id: 'p1', fileID: 'p1', imageSrc: SAMPLE_PHOTO_A, date: '2026-11-16', dateText: '11月16日', caption: '11月16日' },
    { _id: 'p2', fileID: 'p2', imageSrc: SAMPLE_PHOTO_B, date: '2026-11-18', dateText: '11月18日', caption: '11月18日' },
  ],
};

// ---------------- 状态记录 ----------------

const statusHistoryFull = {
  loading: false,
  groups: [
    {
      key: '2026-11-20',
      title: '今天 · 周五',
      dateText: '11月20日 · 周五',
      items: [
        { at: 1, who: 'ta', whoName: '小弦', initial: '小', icon: 'heart', text: '想你', note: '', timeText: '12:30' },
        { at: 2, who: 'momo', whoName: '木木', initial: '木', icon: 'school', text: '上课', note: '', timeText: '10:15' },
        { at: 3, who: 'ta', whoName: '小弦', initial: '小', icon: 'walk', text: '在路上', note: '', timeText: '08:05' },
      ],
    },
    {
      key: '2026-11-19',
      title: '昨天 · 周四',
      dateText: '11月19日 · 周四',
      items: [
        { at: 4, who: 'momo', whoName: '木木', initial: '木', icon: 'zzz', text: '睡觉', note: '', timeText: '22:40' },
        { at: 5, who: 'ta', whoName: '小弦', initial: '小', icon: 'soup', text: '吃饭', note: '', timeText: '18:50' },
      ],
    },
  ],
};

// ---------------- 留言 ----------------

const messageUnreadList = [
  { _id: '6', text: '冰箱里有洗好的草莓，回来先垫垫肚子', from: 'ta', mine: false, whoName: '小弦',
    avatarClass: 'ta', initial: '小', at: 1763286660000, timeText: '17:31', unread: true },
];

const messageReadList = [
  { _id: '5', text: '今天降温了，晚上下班我顺路去接你', from: 'momo', mine: true, whoName: '木木',
    avatarClass: 'momo', initial: '木', at: 1763285400000, timeText: '17:30', unread: false },
  { _id: '4', text: '出门别忘带伞，预报说傍晚有小雨', from: 'ta', mine: false, whoName: '小弦',
    avatarClass: 'ta', initial: '小', at: 1763264640000, timeText: '11:44', unread: false },
  { _id: '3', text: '阳台的茉莉开了一朵，明天早上给你看', from: 'momo', mine: true, whoName: '木木',
    avatarClass: 'momo', initial: '木', at: 1763264520000, timeText: '11:42', unread: false },
  { _id: '2', text: '周末想再去喝上次那家海盐拿铁', from: 'ta', mine: false, whoName: '小弦',
    avatarClass: 'ta', initial: '小', at: 1763264460000, timeText: '11:41', unread: false },
  { _id: '1', text: '新买的薄荷糖放在玄关小盘子里啦', from: 'momo', mine: true, whoName: '木木',
    avatarClass: 'momo', initial: '木', at: 1763264400000, timeText: '11:40', unread: false },
];

const messageFull = {
  loading: false,
  composing: false,
  composingMounted: false,
  composingVisible: false,
  draft: '',
  draftLen: 0,
  sending: false,
  justSentId: '',
  me: 'momo',
  momoName: '木木',
  taName: '小弦',
  today: '2026-11-16',
  unreadCount: messageUnreadList.length,
  unreadList: messageUnreadList,
  readList: messageReadList,
  list: messageUnreadList.concat(messageReadList),
};

const messageEmpty = Object.assign({}, messageFull, {
  unreadCount: 0,
  unreadList: [],
  readList: [],
  list: [],
});

// ---------------- 日子（纪念日 + 倒数日） ----------------

function day(over) {
  return Object.assign(
    {
      _id: 'd',
      title: '',
      date: '2026-11-16',
      repeat: false,
      dir: 'forward',
      note: '',
      dateText: '',
      weekdayText: '',
    },
    over
  );
}

/** 用 time.dayInfo 生成一条，保证预览和真实渲染逻辑一致。 */
function mkDay(base) {
  const info = time.dayInfo(base, new Date(2026, 10, 16));
  return Object.assign({}, base, {
    info: info,
    dateText: info.dateText,
    weekdayText: info.weekdayText,
  });
}

const dayItems = [
  mkDay(day({ _id: 'm1', title: '她的生日', date: '1999-03-14', repeat: true, dir: 'forward', note: '记得提前藏礼物' })),
  mkDay(day({ _id: 'm2', title: '在一起', date: '2025-11-09', repeat: true, dir: 'backward' })),
  mkDay(day({ _id: 'm3', title: '一起去看海', date: '2027-01-20', repeat: false, dir: 'forward', note: '机票已买，住三晚' })),
  mkDay(day({ _id: 'm4', title: '第一次见面', date: '2026-11-16', repeat: true, dir: 'backward' })),
  mkDay(day({ _id: 'm5', title: '搬进新家', date: '2026-09-01', repeat: false, dir: 'backward' })),
  mkDay(day({ _id: 'm6', title: '期末考试开始', date: '2026-12-28', repeat: false, dir: 'forward' })),
];

const calendarFull = {
  loading: false,
  all: dayItems,
  list: dayItems,
  tab: 'all',
  tabs: [
    { key: 'all', text: '全部' },
    { key: 'backward', text: '纪念' },
    { key: 'forward', text: '倒数' },
  ],
  counts: { all: 6, backward: 3, forward: 3 },
  editing: false,
  formId: '',
  formTitle: '',
  formDate: '2026-11-16',
  formRepeat: false,
  formDir: 'forward',
  formNote: '',
  today: '2026-11-16',
};

const calendarEmpty = Object.assign({}, calendarFull, {
  all: [],
  list: [],
  counts: { all: 0, backward: 0, forward: 0 },
});

/** 只筛「还有」的样子，验证 tab 切换后的排版 */
const calendarForward = Object.assign({}, calendarFull, {
  tab: 'forward',
  list: dayItems.filter(function (d) {
    return d.info.dir === 'forward';
  }),
});

// ---------------- 我的 ----------------

const mineFull = {
  loading: false,
  cloudReady: true,
  inviteCode: 'QM7X8P',
  partnerJoined: true,
  daysTogether: 372,
  startDateText: '2025年11月14日',
  today: '2026-11-16',
  momoName: '木木',
  taName: '小弦',
  momoAvatar: '',
  taAvatar: '',
  momoBio: '今天也要好好生活',
  taBio: '晚风很温柔，记得早点睡',
  momoGender: 'male',
  taGender: 'female',
  myTheme: 'oat',
  themeList: theme.THEME_LIST,
  skinList: theme.SKIN_LIST,
  savingAppearance: false,
  draftMomoName: '木木',
  draftMomoBio: '今天也要好好生活',
  draftMomoGender: 'male',
  draftStartDate: '2025-11-14',
  momoMeta: '8:00 起 · 每节 50 分钟',
  taMeta: '8:10 起 · 每节 45 分钟',
  myStatus: {
    hasStatus: true,
    isManual: true,
    manualKind: 'school',
    icon: 'school',
    text: '上课',
    note: '高数 · 教三201',
    meta: '高数 · 教三201 · 还剩 3 小时',
  },
  taStatus: {
    hasStatus: true,
    isManual: true,
    manualKind: 'heart',
    icon: 'heart',
    text: '想你',
    note: '晚上一起吃面',
    meta: '晚上一起吃面 · 还剩 18 小时',
  },
  editingProfile: false,
  editingStatus: false,
  statusDraftKind: 'school',
  statusDraftIcon: 'school',
  statusDraftLabel: '上课',
  statusDraftNote: '',
  statusGroups: require('../utils/status.js').STATUS_GROUPS,
  editingSchedule: '',
  scheduleRows: [],
  schedPresets: periods.SCHEDULE_PRESETS,
  schedBuilderOpen: false,
  schedBuilder: periods.inferBuilderDefaults(periods.SCHEDULE_MOMO),
};

const mineLocal = Object.assign({}, mineFull, { cloudReady: false });

// ======================================================================

const SAMPLE_BG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="360" viewBox="0 0 800 360">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#1e3c72"/><stop offset="55%" stop-color="#4568dc"/><stop offset="100%" stop-color="#b06ab3"/>' +
      '</linearGradient></defs>' +
      '<rect width="800" height="360" fill="url(#g)"/>' +
      '<circle cx="620" cy="90" r="95" fill="#ffffff" fill-opacity="0.14"/>' +
      '<circle cx="170" cy="280" r="140" fill="#ffffff" fill-opacity="0.08"/>' +
    '</svg>'
  );

const conceptPreviews = {};
/**
 * 四皮肤 × 全部页面的对照矩阵。
 * 每页都给概念版版式提供与原组件同名的数据，只换 skinKey，
 * 这样 tools/preview.js 就能一次把所有皮肤×页面渲染出来逐页核对。
 */
const skinMatrix = {};
const MATRIX_PAGES = [
  ['timeline', timelineFull],
  ['album', albumConcept],
  ['schedule', scheduleFull],
  ['mine', mineFull],
  ['message', messageFull],
  ['pair', { loading: false, cloudReady: true, paired: false, joinCode: '' }],
  ['album-detail', albumDetailFull],
  ['status-history', statusHistoryFull],
  ['letter', letterConceptView],
  // 写信态与信笺阅读态同属 pages/letter，第三个元素指定真正的页面与 fixture 前缀
  ['compose', letterEditFull, { page: 'letter' }],
];
/** 配对页页头插画：每套皮肤一固定张 */
const PAIR_ARTS = {
  village: '/images/journal/umbrella-pets.png',
  press: '/images/journal/camera-dog.png',
  comic: '/images/journal/back-to-back.png',
  fridge: '/images/journal/envelope-kitten.png',
};

/** 概念版课表：与参考稿同一份样例（6 节 × 7 天，含今天的三节课） */
const CONCEPT_PERIODS = ['08:00', '09:55', '11:00', '14:00', '15:55', '19:00'];
const CONCEPT_SCHEDULE_PLAN = [
  [['高数'], null, ['英语'], null, ['设计'], null, null],
  [null, ['体育'], null, ['文学'], null, null, null],
  [null, null, ['高数'], null, ['英语'], null, null],
  [['实验', 2], null, null, null, ['数据库'], null, null],
  [['实验', 0], null, null, null, null, null, null],
  [null, null, null, ['选修'], null, null, null],
];
const CONCEPT_TODAY = [
  ['设计', '08:00'],
  ['英语', '11:00'],
  ['数据库', '14:00'],
];

/** 给课表补概念版要用的派生字段：标题、日期区间、视图用的行 */
function withConceptSchedule(out, skinKey) {
  const scheduleTitles = { village: '课程花圃', press: '本周课表', comic: '课表分镜', fridge: '本周磁贴课表' };
  out.conceptTitle = scheduleTitles[skinKey] || scheduleTitles.village;
  out.conceptRange = '11月16日 – 22日';
  out.week = ['一', '二', '三', '四', '五', '六', '日'];
  out.rows = CONCEPT_PERIODS.map(function (hhmm, idx) {
    return {
      index: idx + 1,
      startTime: hhmm,
      endTime: hhmm,
      timeText: hhmm,
      gapBefore: false,
      isNow: false,
    };
  });
  out.conceptRows = CONCEPT_SCHEDULE_PLAN.map(function (line, rowIndex) {
    return {
      key: 'r' + rowIndex,
      cells: line.map(function (course, dayIndex) {
        const name = course ? course[0] : '';
        const span = course && course.length > 1 ? course[1] : 1;
        if (span === 0) return null;
        return {
          key: dayIndex,
          filled: Boolean(name),
          span: span,
          tint: (rowIndex + dayIndex) % 4,
          name: name,
          room: '',
          isNow: false,
        };
      }).filter(Boolean),
    };
  });
  out.todayCourses = CONCEPT_TODAY.map(function (pair, idx) {
    return { _id: 't' + idx, name: pair[0], room: '', timeText: pair[1], start: 1, end: 1, status: 'next' };
  });
}

/** 给时光记录补上概念版要用的字段和贴纸 */
function withConceptArt(data, skinKey) {
  const out = Object.assign({}, data);
  function fill(items) {
    return (items || []).map(function (item) {
      const isFp = item.kind === 'footprint' || item.isFootprint;
      const sticker = isFp ? null : stickers.forRecord(item, true);
      return Object.assign({}, item, {
        title: item.title || (item.text || '').slice(0, 10),
        previewText: item.previewText || String(item.text || '').replace(/\s*\n+\s*/g, ' ').trim(),
        stickerSrc: sticker ? sticker.src : '',
        stickerSide: stickers.resolveSide(item.stickerSide),
        coverPhoto: timelinePhotos.fromRecord(item)[0] || null,
      });
    });
  }
  if (out.list) out.list = fill(out.list);
  if (out.groups) out.groups = out.groups.map(function (g) { return Object.assign({}, g, { items: fill(g.items) }); });
  if (out.displayGroups) out.displayGroups = out.displayGroups.map(function (g) { return Object.assign({}, g, { items: fill(g.items) }); });
  // 时光页：以 displayGroups / groups 为准。不能只看 list —— 相册内页和
  // 状态记录也有 list / groups，误判会把「小径上的时光」塞进它们的标题。
  const isTimeline = Boolean(out.displayGroups);
  const titles = { village: '小径上的时光', press: '时光专栏', comic: '时光分镜', fridge: '回忆磁贴' };
  if (isTimeline && titles[skinKey]) out.conceptTitle = titles[skinKey];
  // 相册概念版：标题与「未分类」的空相册插画（与 tab-album.js 的派生逻辑一致）
  if (out.albums) {
    const albumTitles = { village: '小径相簿', press: '摄影版', comic: '照片分镜', fridge: '照片磁贴' };
    out.conceptTitle = albumTitles[skinKey] || albumTitles.village;
    out.conceptArt = '/images/journal/camera-dog.png';
  }
  out.pairArt = PAIR_ARTS[skinKey] || PAIR_ARTS.village;
  // 四套皮肤的新信都从空白信封开始。
  if (out.mode === 'edit') {
    out.templateId = 'envelope';
    out.fontId = stationery.getTemplate(out.templateId).defaultFont;
    out.editId = '';
    out.formTitle = '';
    out.formText = '';
    out.formMood = '';
    out.formMoodText = '';
    out.formVisibility = 'both';
    out.formVisibleAt = 0;
    out.formVisibleAtText = '';
    out.hasOptionsDot = false;
  }
  // 我的概念版：页头标题固定「我的」，作息行与状态行按 mine.js 的派生规则给值
  if (out.momoMeta) {
    out.conceptTitle = '我的';
    out.conceptMomoMeta = '08:00 · 50 分钟';
    out.conceptTaMeta = '08:10 · 45 分钟';
    out.conceptMomoState = '上课 · 高数';
    out.conceptTaState = '想你';
  }
  // 课表概念版：换成与参考稿同一份 6 节样例，并按皮肤取标题
  if (out.grid) withConceptSchedule(out, skinKey);
  return out;
}
['village', 'press', 'comic', 'fridge'].forEach(function (skinKey) {
  MATRIX_PAGES.forEach(function (pair) {
    const page = pair[0];
    const data = pair[1];
    const target = pair[2] || null;
    skinMatrix[page + '-' + skinKey] = {
      page: target && target.page ? target.page : page,
      data: Object.assign(withConceptArt(data, skinKey), { skinKey: skinKey }),
    };
  });
});
/**
 * 主题色 × 皮肤 的抽查组合：五种主题色必须都能搭任意皮肤，
 * 缺一个就可能出现「强调色跟纸色撞在一起」的难读画面。
 */
const THEME_PROBES = [
  ['timeline', 'village', 'caramel', timelineFull],
  ['timeline', 'press', 'matcha', timelineFull],
  ['timeline', 'comic', 'mist', timelineFull],
  ['timeline', 'fridge', 'rose', timelineFull],
  ['schedule', 'village', 'rose', scheduleFull],
  ['schedule', 'press', 'mist', scheduleFull],
  ['schedule', 'comic', 'caramel', scheduleFull],
  ['schedule', 'fridge', 'matcha', scheduleFull],
  ['mine', 'village', 'mist', mineFull],
  ['mine', 'press', 'rose', mineFull],
  ['mine', 'comic', 'matcha', mineFull],
  ['mine', 'fridge', 'caramel', mineFull],
  ['album', 'village', 'mist', albumConcept],
  ['album', 'press', 'rose', albumConcept],
  ['album', 'comic', 'caramel', albumConcept],
  ['album', 'fridge', 'matcha', albumConcept],
];
THEME_PROBES.forEach(function (probe) {
  skinMatrix[probe[0] + '-' + probe[1] + '-' + probe[2]] = {
    page: probe[0],
    data: Object.assign(withConceptArt(probe[3], probe[1]), {
      skinKey: probe[1],
      myTheme: probe[2],
    }),
  };
});

const EMPTY_MATRIX_PAGES = [
  ['timeline', timelineEmpty],
  ['album', albumEmpty],
  ['schedule', scheduleEmpty],
  ['status-history', { loading: false, groups: [] }],
  ['message', messageEmpty],
  ['album-detail', albumDetailEmpty],
];
['village', 'press', 'comic', 'fridge'].forEach(function (skinKey) {
  EMPTY_MATRIX_PAGES.forEach(function (pair) {
    skinMatrix[pair[0] + '-empty-' + skinKey] = {
      page: pair[0],
      data: Object.assign(withConceptArt(pair[1], skinKey), { skinKey: skinKey }),
    };
  });
});

const conceptHome = Object.assign({}, homeFull, {
  daysTogether: 372,
  startDateText: '2025年11月14日',
  lastMessage: { who: 'ta', whoName: '小弦', text: '在上课，晚上找你。' },
  unreadCount: 0,
  nextMilestone: { title: '一起去看海', heading: '下一个日子', dateText: '1月20日', shortDate: '01/20', dirText: '还有', mainText: '61', unit: '天' },
});
const conceptCalendar = Object.assign({}, calendarFull, {
  counts: { all: 3, backward: 1, forward: 2 },
  list: [
    { _id: 'sea', title: '一起去看海', dateText: '1月20日', info: { dir: 'forward', mainText: '61', unit: '天' } },
    { _id: 'birthday', title: '她的生日', dateText: '3月14日', info: { dir: 'forward', mainText: '114', unit: '天' } },
    { _id: 'together', title: '在一起', dateText: '11月14日', info: { dir: 'backward', mainText: '372', unit: '天' } },
  ],
});
['village', 'press', 'comic', 'fridge'].forEach(function (skinKey) {
  conceptPreviews['home-' + skinKey] = { page: 'home', data: Object.assign({}, conceptHome, { skinKey: skinKey }) };
  conceptPreviews['calendar-' + skinKey] = { page: 'calendar', data: Object.assign({}, conceptCalendar, { skinKey: skinKey }) };
});

/* 首页也要验证「主题色换掉之后仍然读得清」，所以补四组换色抽检 */
[
  ['village', 'matcha'],
  ['press', 'caramel'],
  ['comic', 'rose'],
  ['fridge', 'mist'],
].forEach(function (pair) {
  const key = 'home-' + pair[0] + '-' + pair[1];
  skinMatrix[key] = {
    page: 'home',
    data: Object.assign({}, conceptHome, { skinKey: pair[0], myTheme: pair[1] }),
  };
  conceptPreviews[key] = skinMatrix[key];
});
[
  ['album', 'village', albumConcept],
  ['timeline', 'press', timelineFull],
  ['schedule', 'comic', scheduleFull],
  ['message', 'fridge', messageFull],
].forEach(function ([page, skinKey, data]) {
  conceptPreviews[page + '-' + skinKey] = { page: page, data: Object.assign({}, data, { skinKey: skinKey }) };
});
// 配对已建空间：验证「匹配码 + 进入 / 退出」分支在概念版里也成立
['village', 'press', 'comic', 'fridge'].forEach(function (skinKey) {
  conceptPreviews['pair-code-' + skinKey] = {
    page: 'pair',
    data: { loading: false, cloudReady: true, paired: true, partnerJoined: false, inviteCode: 'QM7X8P', joinCode: '', skinKey: skinKey },
  };
});

// ---------------- 足迹路线与详情/编辑矩阵 ----------------
const footprintRouteItems = [
  {
    _id: 'fp1',
    place: '海南 · 万宁',
    date: '2026-11-15',
    dateDot: '2026.11.15',
    coverPhoto: { url: SAMPLE_PHOTO_A, x: 50, y: 50 },
    photoCount: 4,
    moodEmoji: '😊',
    pinnedAt: 1700000000000,
    hasMomoNote: true,
    hasTaNote: true,
  },
  {
    _id: 'fp2',
    place: '张家界',
    date: '2026-10-04',
    dateDot: '2026.10.04',
    coverPhoto: null,
    photoCount: 0,
    moodEmoji: '😌',
    pinnedAt: 0,
    hasMomoNote: true,
    hasTaNote: false,
  },
  {
    _id: 'fp3',
    place: '南京',
    date: '2026-08-23',
    dateDot: '2026.08.23',
    coverPhoto: { url: SAMPLE_PHOTO_B, x: 50, y: 50 },
    photoCount: 2,
    moodEmoji: '🥰',
    pinnedAt: 0,
    hasMomoNote: false,
    hasTaNote: true,
  },
];

const footprintRouteBase = Object.assign({}, timelineFull, {
  footprintView: true,
  momoName: '木木',
  taName: '小弦',
  momoInitial: '木',
  taInitial: '小',
  momoAvatar: '',
  taAvatar: '',
  footprints: footprintRouteItems,
});

const footprintSamplePhotos = [
  { url: SAMPLE_PHOTO_A, preview: SAMPLE_PHOTO_A, x: 50, y: 50 },
  { url: SAMPLE_PHOTO_B, preview: SAMPLE_PHOTO_B, x: 50, y: 50 },
  { url: SAMPLE_BG, preview: SAMPLE_BG, x: 50, y: 50 },
  { url: SAMPLE_PHOTO_A, preview: SAMPLE_PHOTO_A, x: 35, y: 65 },
];

const footprintDualNotes = [
  {
    name: '木木',
    text: '傍晚走到海边，鞋子拎在手上。浪追过来的时候，你比我跑得还快。',
    fontId: 'handwrite',
    whoClass: 'momo',
  },
  {
    name: '小弦',
    text: '捡到一枚小贝壳，回来才发现它一直躺在口袋里。',
    fontId: 'serif',
    whoClass: 'ta',
  },
];

const footprintStickerObj = stickers.getSticker('flower-kitten');
const footprintPresetCollage = journalDiy.toView({
  version: 2,
  paperId: 'ivory',
  textOffset: 0,
  head: { size: 0, paperId: 'same' },
  tail: { size: 0, paperId: 'same' },
  left: { size: 0, paperId: 'same' },
  right: { size: 0, paperId: 'same' },
  layers: [{ key: 'fp-s1', stickerId: 'flower-kitten', x: 78, y: 18, size: 22, rotation: -8 }],
}, stationery.getTemplate('postcard').deskBg);

const footprintCustomJournal = journalDiy.toView({
  version: 2,
  paperId: 'mist-blue',
  textOffset: 0,
  head: { size: 22, paperId: 'ivory' },
  tail: { size: 0, paperId: 'same' },
  left: { size: 0, paperId: 'same' },
  right: { size: 0, paperId: 'same' },
  layers: [{ key: 'fp-s2', stickerId: 'flower-kitten', x: 76, y: 24, size: 24, rotation: 6 }],
});

const footprintReadBase = Object.assign({}, letterViewFull, {
  editId: 'fp1',
  isMine: true,
  isFootprint: true,
  canDelete: true,
  footprintRevision: 1,
  templateId: 'postcard',
  fontId: 'handwrite',
  align: 'left',
  deskBg: stationery.getTemplate('postcard').deskBg,
  isDarkDesk: false,
  templates: [stationery.getTemplate(journalDiy.TEMPLATE_ID), ...stationery.TEMPLATES],
  whoName: '木木 & 小弦',
  myName: '木木',
  taName: '小弦',
  myInitial: '木',
  taInitial: '小',
  momoAvatar: '',
  taAvatar: '',
  formPlace: '海南 · 万宁',
  formText: footprintDualNotes[0].text,
  taText: footprintDualNotes[1].text,
  taFontId: 'serif',
  taFontCss: fonts.getFontFamilyCss('serif'),
  dualNotes: footprintDualNotes,
  journal: footprintPresetCollage,
  viewItem: {
    _id: 'fp1',
    kind: 'footprint',
    isFootprint: true,
    place: '海南 · 万宁',
    title: '',
    text: '',
    date: '2026-11-15',
    dateFormatted: '2026年11月15日',
    moodEmoji: '😊',
    moodText: '开心',
    canDeleteFootprint: true,
    footprintRevision: 1,
    hasMomoNote: true,
    hasTaNote: true,
    momoAvatar: '',
    taAvatar: '',
    momoInitial: '木',
    taInitial: '小',
    whoName: '木木 & 小弦',
    dualNotes: footprintDualNotes,
    photos: footprintSamplePhotos.map(function (p) { return { url: p.url, x: p.x, y: p.y }; }),
    photoUrl: SAMPLE_PHOTO_A,
    journal: footprintPresetCollage,
    pinnedAt: 1700000000000,
    isSelfOnly: false,
    isPending: false,
    pendingText: '',
  },
});

const footprintEditBase = Object.assign({}, letterEditFull, {
  editId: 'fp1',
  isMine: true,
  isFootprint: true,
  canDelete: true,
  footprintRevision: 1,
  templateId: 'custom',
  fontId: 'handwrite',
  align: 'left',
  deskBg: stationery.getTemplate('custom').deskBg,
  isDarkDesk: false,
  whoName: '木木 & 小弦',
  myName: '木木',
  taName: '小弦',
  myInitial: '木',
  taInitial: '小',
  momoAvatar: '',
  taAvatar: '',
  formPlace: '海南 · 万宁',
  formTitle: '',
  formText: footprintDualNotes[0].text,
  taText: footprintDualNotes[1].text,
  taFontId: 'serif',
  taFontCss: fonts.getFontFamilyCss('serif'),
  dualNotes: footprintDualNotes,
  formDate: '2026-11-15',
  formDateText: '11月15日 周日',
  formMood: 'happy',
  formMoodText: '开心',
  formPinned: true,
  formPinnedAt: 1700000000000,
  formPhotos: footprintSamplePhotos,
  journal: footprintCustomJournal,
  writingPaperBg: footprintCustomJournal.paper.color,
  writingPaperSrc: footprintCustomJournal.paper.src,
  writingFontCss: fonts.getFontFamilyCss('handwrite'),
});

const footprintPreviews = {};
['stickers', 'village', 'press', 'comic', 'fridge'].forEach(function (skinKey) {
  footprintPreviews['footprint-route-' + skinKey] = {
    page: 'timeline',
    data: Object.assign(withConceptArt(footprintRouteBase, skinKey), {
      skinKey: skinKey,
      footprintView: true,
      footprints: footprintRouteItems,
    }),
  };
  footprintPreviews['footprint-read-' + skinKey] = {
    page: 'letter',
    data: Object.assign({}, footprintReadBase, { skinKey: skinKey }),
  };
});
footprintPreviews['footprint-read-night'] = {
  page: 'letter',
  data: Object.assign({}, footprintReadBase, {
    skinKey: 'stickers',
    templateId: 'night',
    deskBg: stationery.getTemplate('night').deskBg,
    isDarkDesk: true,
    journal: null,
    viewItem: Object.assign({}, footprintReadBase.viewItem, { journal: null }),
  }),
};
footprintPreviews['footprint-route-empty-stickers'] = {
  page: 'timeline',
  data: Object.assign({}, footprintRouteBase, { skinKey: 'stickers', footprints: [] }),
};
footprintPreviews['footprint-route-empty-village'] = {
  page: 'timeline',
  data: Object.assign(withConceptArt(footprintRouteBase, 'village'), { skinKey: 'village', footprints: [] }),
};
footprintPreviews['footprint-route-village-rose'] = {
  page: 'timeline',
  data: Object.assign(withConceptArt(footprintRouteBase, 'village'), {
    skinKey: 'village',
    myTheme: 'rose',
    footprints: footprintRouteItems,
  }),
};
footprintPreviews['footprint-edit-stickers'] = {
  page: 'letter',
  data: Object.assign({}, footprintEditBase, {
    skinKey: 'stickers',
    journalStep: 'layout',
    journalSelection: 'fp-s2',
  }),
};
footprintPreviews['footprint-edit-writing'] = {
  page: 'letter',
  data: Object.assign({}, footprintEditBase, {
    skinKey: 'stickers',
    journalStep: 'text',
  }),
};
footprintPreviews['footprint-edit-options'] = {
  page: 'letter',
  data: Object.assign({}, footprintEditBase, {
    skinKey: 'stickers',
    journalStep: 'layout',
    activePanel: 'options',
    panelType: 'options',
    activePanelMounted: true,
    activePanelVisible: true,
  }),
};
const timelineWithFootprint = Object.assign({}, timelineFull, {
  groups: [
    {
      key: '2026-11',
      title: '2026年11月',
      items: [
        {
          _id: 'fp1',
          kind: 'footprint',
          isFootprint: true,
          whoClass: 'momo',
          whoName: '木木 & 小弦',
          initial: '木',
          momoInitial: '木',
          taInitial: '小',
          momoAvatar: '',
          taAvatar: '',
          hasMomoNote: true,
          hasTaNote: true,
          place: '海南 · 万宁',
          title: '海南 · 万宁',
          text: '',
          templateId: 'postcard',
          fontId: 'handwrite',
          align: 'left',
          moodText: '开心',
          moodEmoji: '😊',
          date: '2026-11-15',
          dateHuman: '昨天',
          dateFormatted: '11月15日',
          dateDot: '2026.11.15',
          previewText: '傍晚走到海边，鞋子拎在手上。',
          dualNotes: footprintDualNotes,
          compactJournal: null,
          footprintFontCss: fonts.getFontFamilyCss('handwrite'),
          stickerId: 'flower-kitten',
          stickerSrc: footprintStickerObj ? footprintStickerObj.src : '',
          stickerSide: 'right',
          photoCount: 4,
          pinnedAt: 1700000000000,
          photos: footprintSamplePhotos.map(function (p) { return { url: p.url, x: p.x, y: p.y }; }),
          coverPhoto: { url: SAMPLE_PHOTO_A, x: 50, y: 50 },
        },
      ].concat(timelineFull.groups[0].items),
    },
  ],
});
footprintPreviews['timeline-footprint-stickers'] = {
  page: 'timeline',
  data: Object.assign({}, timelineWithFootprint, {
    footprintView: false,
    skinKey: 'stickers',
    displayGroups: timelineWithFootprint.groups,
    footprints: footprintRouteItems,
  }),
};
footprintPreviews['timeline-footprint-village'] = {
  page: 'timeline',
  data: Object.assign(withConceptArt(timelineWithFootprint, 'village'), {
    footprintView: false,
    skinKey: 'village',
    displayGroups: withConceptArt(timelineWithFootprint, 'village').groups,
    footprints: footprintRouteItems,
  }),
};

module.exports = {
  LIST: {
    pair: { page: 'pair', data: { loading: false, cloudReady: true, paired: false, joinCode: '' } },
    home: { page: 'home', data: homeFull },
    ...conceptPreviews,
    ...footprintPreviews,
    // 四套皮肤 × 全部页面的对照矩阵（用于逐页核对还原度）
    ...skinMatrix,
    'home-stickers': { page: 'home', data: Object.assign({}, homeFull, { skinKey: 'stickers' }) },
    'home-empty': { page: 'home', data: homeEmpty },
    'home-status': {
      page: 'home',
      data: Object.assign({}, homeFull, {
        statusSheet: true,
        statusMode: 'manual',
        statusGroups: require('../utils/status.js').STATUS_GROUPS,
        statusDraftKind: 'school',
        statusDraftIcon: 'school',
        statusDraftLabel: '上课',
        statusNote: '教三 201 占了前排',
        myStatusIcon: 'school',
        myStatusText: '上课',
      }),
    },
    'home-status-auto': {
      page: 'home',
      data: Object.assign({}, homeFull, {
        statusSheet: true,
        statusMode: 'auto',
        statusGroups: require('../utils/status.js').STATUS_GROUPS,
      }),
    },
    schedule: { page: 'schedule', data: scheduleFull },
    'schedule-ta': {
      page: 'schedule',
      data: Object.assign({}, scheduleFull, {
        viewWho: 'ta',
        taName: '小弦',
        stateText: '晚饭 · 25 分钟后上课',
      }),
    },
    'schedule-empty': { page: 'schedule', data: scheduleEmpty },
    timeline: { page: 'timeline', data: timelineFull },
    'timeline-pinned': {
      page: 'timeline',
      data: Object.assign({}, timelineFull, {
        displayGroups: [
          { key: 'pinned', isPinned: true, items: [Object.assign({}, timelineFull.groups[0].items[0], { pinnedAt: 1, date: '2026-11-16', dateFormatted: '11月16日' })] },
          Object.assign({}, timelineFull.groups[0], { items: timelineFull.groups[0].items.slice(1) }),
        ],
      }),
    },
    'timeline-empty': { page: 'timeline', data: timelineEmpty },
    'letter-view': { page: 'letter', data: letterViewFull },
    // 概念版信纸带照片的分支（参考稿没有，只验证 letter-paper__photo 不破版）
    'letter-photo': {
      page: 'letter',
      data: Object.assign({}, withConceptArt(letterConceptView, 'village'), {
        skinKey: 'village',
        viewItem: Object.assign({}, letterConceptView.viewItem, { photoUrl: SAMPLE_BG }),
        conceptPhoto: SAMPLE_BG,
      }),
    },
    'letter-edit': { page: 'letter', data: letterEditFull },
    'letter-edit-sticker': {
      page: 'letter',
      data: Object.assign({}, letterEditFull, {
        journalSelection: 's1',
        journalCanUndo: true,
      }),
    },
    'letter-edit-paper': {
      page: 'letter',
      data: Object.assign({}, letterEditFull, {
        activePanel: 'paper',
        panelType: 'paper',
        paperTab: 'template',
        activePanelMounted: true,
        activePanelVisible: true,
      }),
    },
    'letter-edit-custom-paper': {
      page: 'letter',
      data: Object.assign({}, letterEditFull, {
        templateId: 'custom',
        activePanel: 'paper',
        panelType: 'paper',
        paperTab: 'template',
        activePanelMounted: true,
        activePanelVisible: true,
      }),
    },
    'letter-edit-space': {
      page: 'letter',
      data: Object.assign({}, letterEditFull, {
        activePanel: 'paper',
        panelType: 'paper',
        paperTab: 'space',
        activePanelMounted: true,
        activePanelVisible: true,
      }),
    },
    'letter-edit-writing': {
      page: 'letter',
      data: Object.assign({}, letterEditFull, {
        journalStep: 'text',
        formTitle: '',
        formText: '',
      }),
    },
    'letter-edit-self': {
      page: 'letter',
      data: Object.assign({}, letterEditFull, {
        activePanel: 'options',
        panelType: 'options',
        activePanelMounted: true,
        activePanelVisible: true,
        formText: '只想自己知道',
        formVisibility: 'self',
        formVisibleAt: 0,
        formVisibleAtText: '',
      }),
    },
    album: { page: 'album', data: albumFull },
    'album-stickers': { page: 'album', data: Object.assign({}, albumFull, { skinKey: 'stickers' }) },
    'album-empty': { page: 'album', data: albumEmpty },
    'album-detail': { page: 'album-detail', data: albumDetailEmpty },
    'status-history': { page: 'status-history', data: statusHistoryFull },
    'status-history-empty': { page: 'status-history', data: { loading: false, groups: [] } },
    // 概念版的空状态（时钟图标 + 一句说明），皮肤随便挑一套即可
    'status-history-empty-comic': {
      page: 'status-history',
      data: { loading: false, groups: [], skinKey: 'comic' },
    },
    message: { page: 'message', data: messageFull },
    'message-empty': { page: 'message', data: messageEmpty },
    calendar: { page: 'calendar', data: calendarFull },
    'calendar-bg': {
      page: 'calendar',
      data: Object.assign({}, calendarFull, {
        list: calendarFull.list.map(function (item, index) {
          return index === 0 ? Object.assign({}, item, { bgImage: SAMPLE_BG, bgImageSrc: SAMPLE_BG, pinnedAt: 1 }) : item;
        }),
      }),
    },
    'calendar-pinned': {
      page: 'calendar',
      data: Object.assign({}, calendarFull, {
        list: calendarFull.list.map(function (item, index) {
          return index === 0 ? Object.assign({}, item, { pinnedAt: 1 }) : item;
        }),
      }),
    },
    'calendar-forward': { page: 'calendar', data: calendarForward },
    'calendar-editing': {
      page: 'calendar',
      data: Object.assign({}, calendarFull, {
        editing: true,
        formId: '1',
        formTitle: '一起去看海',
        formRepeat: true,
        formBgImage: SAMPLE_BG,
        formBgPreview: SAMPLE_BG,
      }),
    },
    'calendar-empty': { page: 'calendar', data: calendarEmpty },
    mine: { page: 'mine', data: mineFull },
    'mine-rose-stickers': { page: 'mine', data: Object.assign({}, mineFull, { skinKey: 'stickers', myTheme: 'rose' }) },
    'mine-mist-fridge': { page: 'mine', data: Object.assign({}, mineFull, { skinKey: 'fridge', myTheme: 'mist' }) },
    'mine-local': { page: 'mine', data: mineLocal },
    // 弹层回归对照：旧版式里的状态弹层（皮肤 hoist 前后应完全一致）
    'mine-sheet-stickers': {
      page: 'mine',
      data: Object.assign({}, mineFull, { skinKey: 'stickers', editingStatus: true }),
    },
    'mine-sheet-fridge': {
      page: 'mine',
      data: Object.assign({}, mineFull, { skinKey: 'fridge', editingStatus: true }),
    },
    promise: {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'stickers',
        myTheme: 'oat',
        tab: 'pending',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoAvatar: '',
        taAvatar: '',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 3, done: 2, total: 5, needMyAgree: 1 },
        list: [
          {
            _id: 'pr1',
            title: '冬天一起去滑雪',
            note: '找个周末去崇礼滑两天雪',
            pinnedAt: 0,
            createdDate: '2026-11-20',
            createdDateDot: '2026.11.20',
            myAgreed: false,
            taAgreed: true,
            done: false,
            state: 'need_my_agree',
          },
          {
            _id: 'pr2',
            title: '去海边看一次日出',
            note: '带热可可和毛毯',
            pinnedAt: 1700000000000,
            createdDate: '2026-11-12',
            createdDateDot: '2026.11.12',
            myAgreed: true,
            taAgreed: true,
            done: false,
            state: 'agreed',
          },
          {
            _id: 'pr3',
            title: '一起做一顿火锅',
            note: '',
            pinnedAt: 0,
            createdDate: '2026-11-18',
            createdDateDot: '2026.11.18',
            myAgreed: true,
            taAgreed: false,
            done: false,
            state: 'need_ta_agree',
          },
        ],
      },
    },
    'promise-done': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'stickers',
        myTheme: 'oat',
        tab: 'done',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoAvatar: '',
        taAvatar: '',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 3, done: 2, total: 5, needMyAgree: 1 },
        list: [
          {
            _id: 'pr4',
            title: '去游乐园坐摩天轮',
            note: '傍晚看亮灯',
            pinnedAt: 1700000000000,
            done: true,
            doneDate: '2026-11-10',
            doneDateDot: '2026.11.10',
            donePhoto: SAMPLE_PHOTO_A,
            donePhotoSrc: SAMPLE_PHOTO_A,
            doneNotes: {
              momo: '风很大，但风景特别好看。',
              ta: '下次还要一起坐最高那一节！',
            },
            state: 'done',
          },
          {
            _id: 'pr5',
            title: '深夜散步买糖炒栗子',
            note: '',
            pinnedAt: 0,
            done: true,
            doneDate: '2026-11-02',
            doneDateDot: '2026.11.02',
            donePhoto: '',
            donePhotoSrc: '',
            doneNotes: {
              momo: '',
              ta: '最后两颗最甜。',
            },
            state: 'done',
          },
        ],
      },
    },
    'promise-empty': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'stickers',
        myTheme: 'oat',
        tab: 'pending',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        counts: { pending: 0, done: 0, total: 0, needMyAgree: 0 },
        list: [],
      },
    },
    'promise-village': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'village',
        myTheme: 'oat',
        tab: 'pending',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 2, done: 1, total: 3, needMyAgree: 1 },
        list: [
          { _id: 'pv1', title: '冬天一起去滑雪', note: '周末去崇礼', pinnedAt: 0, createdDateDot: '2026.11.20', myAgreed: false, taAgreed: true, state: 'need_my_agree' },
          { _id: 'pv2', title: '去海边看一次日出', note: '', pinnedAt: 1, createdDateDot: '2026.11.12', myAgreed: true, taAgreed: true, state: 'agreed' },
        ],
      },
    },
    'promise-press': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'press',
        myTheme: 'oat',
        tab: 'done',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 1, done: 1, total: 2, needMyAgree: 0 },
        list: [
          {
            _id: 'pp1',
            title: '去游乐园坐摩天轮',
            note: '傍晚看亮灯',
            pinnedAt: 1,
            done: true,
            doneDateDot: '2026.11.10',
            donePhoto: SAMPLE_PHOTO_A,
            donePhotoSrc: SAMPLE_PHOTO_A,
            doneNotes: { momo: '风很大，但风景特别好看。', ta: '下次还要一起坐最高那一节！' },
            state: 'done',
          },
        ],
      },
    },
    'promise-comic': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'comic',
        myTheme: 'rose',
        tab: 'pending',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 2, done: 1, total: 3, needMyAgree: 1 },
        list: [
          { _id: 'pc1', title: '冬天一起去滑雪', note: '找个周末去崇礼', pinnedAt: 0, createdDateDot: '2026.11.20', myAgreed: false, taAgreed: true, state: 'need_my_agree' },
          { _id: 'pc2', title: '去海边看一次日出', note: '', pinnedAt: 1, createdDateDot: '2026.11.12', myAgreed: true, taAgreed: true, state: 'agreed' },
        ],
      },
    },
    'promise-fridge': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'fridge',
        myTheme: 'mist',
        tab: 'done',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 1, done: 1, total: 2, needMyAgree: 0 },
        list: [
          {
            _id: 'pf1',
            title: '深夜散步买糖炒栗子',
            note: '',
            pinnedAt: 0,
            done: true,
            doneDateDot: '2026.11.02',
            donePhoto: '',
            donePhotoSrc: '',
            doneNotes: { momo: '', ta: '最后两颗最甜。' },
            state: 'done',
          },
        ],
      },
    },
    'promise-fulfill-fridge': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'fridge',
        myTheme: 'mist',
        tab: 'pending',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 1, done: 0, total: 1, needMyAgree: 0 },
        list: [
          { _id: 'pf_open', title: '冬天一起去滑雪', note: '', pinnedAt: 0, createdDateDot: '2026.11.24', myAgreed: true, taAgreed: true, state: 'agreed' },
        ],
        fulfilling: true,
        fulfillingMounted: true,
        fulfillingVisible: true,
        fulfillTitle: '冬天一起去滑雪',
        fulfillDoneDate: '2026-11-24',
        fulfillDoneDateDot: '2026.11.24',
        fulfillPhotoPreview: '',
        fulfillMyNote: '',
        fulfillStamped: false,
      },
    },
    'promise-fulfill-stamped': {
      page: 'promise',
      data: {
        loading: false,
        errorText: '',
        skinKey: 'stickers',
        myTheme: 'oat',
        tab: 'pending',
        tabs: [{ key: 'pending', text: '待兑现' }, { key: 'done', text: '已兑现' }],
        momoName: '木木',
        taName: '小弦',
        momoInitial: '木',
        taInitial: '小',
        counts: { pending: 1, done: 1, total: 2, needMyAgree: 0 },
        list: [
          { _id: 'pr2', title: '去海边看一次日出', note: '带热可可和毛毯', pinnedAt: 1, createdDateDot: '2026.11.12', myAgreed: true, taAgreed: true, state: 'agreed' },
        ],
        fulfilling: true,
        fulfillingMounted: true,
        fulfillingVisible: true,
        fulfillTitle: '去海边看一次日出',
        fulfillDoneDate: '2026-11-24',
        fulfillDoneDateDot: '2026.11.24',
        fulfillPhotoPreview: SAMPLE_PHOTO_A,
        fulfillMyNote: '风很温柔，天边泛起橘粉色。',
        fulfillStamped: true,
      },
    },
    ...buildLedgerFixtures(),
  },
};

function buildLedgerFixtures() {
  const sampleNow = new Date(2026, 10, 24);
  const sampleDocs = [
    { _id: 'lc1', kind: 'category', who: 'momo', name: '食堂干饭', icon: 'utensils', color: 'peach', private: false, _createdAt: 100 },
    { _id: 'lc2', kind: 'category', who: 'momo', name: '热饮甜品', icon: 'coffee', color: 'amber', private: false, _createdAt: 200 },
    { _id: 'lc3', kind: 'category', who: 'momo', name: '纪念惊喜', icon: 'gift', color: 'pink', private: true, _createdAt: 300 },
    { _id: 'lc4', kind: 'category', who: 'momo', name: '兼职进账', icon: 'piggy-bank', color: 'mint', private: false, _createdAt: 400 },
    { _id: 'le1', kind: 'entry', who: 'momo', type: 'expense', amountCents: 2450, title: '招牌牛肉面', note: '加了卤蛋', date: '2026-11-24', categoryId: 'lc1', private: false, _createdAt: 500 },
    { _id: 'le2', kind: 'entry', who: 'momo', type: 'expense', amountCents: 1800, title: '焦糖玛奇朵', note: '', date: '2026-11-24', categoryId: 'lc2', private: false, _createdAt: 600 },
    { _id: 'le3', kind: 'entry', who: 'momo', type: 'expense', amountCents: 28600, title: '羊毛围巾', note: '下周送她', date: '2026-11-23', categoryId: 'lc3', private: true, _createdAt: 700 },
    { _id: 'le4', kind: 'entry', who: 'momo', type: 'income', amountCents: 50000, title: '家教结算', note: '', date: '2026-11-20', categoryId: 'lc4', private: false, _createdAt: 800 },
  ];
  const listView = ledgerUtil.buildMonthView(sampleDocs, 'momo', '2026-11', 'all', '', sampleNow);
  const filteredView = ledgerUtil.buildMonthView(sampleDocs, 'momo', '2026-11', 'expense', '', sampleNow);
  const folderView = ledgerUtil.buildMonthView(sampleDocs, 'momo', '2026-11', 'all', '', sampleNow);
  const emptyFolderView = ledgerUtil.buildMonthView(
    [{ _id: 'lc1', kind: 'category', who: 'momo', name: '吃饭', icon: 'utensils', color: 'peach', private: false, _createdAt: 100 }],
    'momo',
    '2026-11',
    'all',
    'lc1',
    sampleNow
  );
  const emptyView = ledgerUtil.buildMonthView([], 'momo', '2026-11', 'all', '', sampleNow);
  const iconGroups = ledgerIcons.LEDGER_ICON_GROUPS.map(function (g) {
    return {
      title: g.title,
      items: g.items.map(function (it) { return { id: it.id, src: ledgerIcons.iconSrc(it.id) }; }),
    };
  });
  const base = {
    loading: false,
    errorText: '',
    skinKey: 'stickers',
    myTheme: 'oat',
    viewWho: 'momo',
    viewMode: 'list',
    filterType: 'all',
    activeFolderId: '',
    monthKey: '2026-11',
    currentMonthKey: '2026-11',
    monthLabel: '2026年11月',
    isCurrentMonth: true,
    today: '2026-11-24',
    momoName: '木木',
    taName: '小弦',
    momoAvatar: '',
    taAvatar: '',
    momoInitial: '木',
    taInitial: '小',
    colorOptions: courseColors.COURSE_COLORS,
    iconGroups: iconGroups,
    entrySheet: false,
    entrySheetMounted: false,
    entrySheetVisible: false,
    categorySheet: false,
    categorySheetMounted: false,
    categorySheetVisible: false,
    inlineCatIconGroupIdx: 0,
    catIconGroupIdx: 0,
  };
  return {
    ledger: {
      page: 'ledger',
      data: Object.assign({}, base, {
        summary: listView.summary,
        categories: listView.categories,
        folders: listView.folders,
        activeFolder: null,
        dayGroups: listView.dayGroups,
        hasEntries: listView.dayGroups.length > 0,
        hasFolders: listView.folders.length > 0,
      }),
    },
    'ledger-folders': {
      page: 'ledger',
      data: Object.assign({}, base, {
        viewMode: 'folders',
        summary: folderView.summary,
        categories: folderView.categories,
        folders: folderView.folders,
        activeFolder: null,
        dayGroups: folderView.dayGroups,
        hasEntries: folderView.dayGroups.length > 0,
        hasFolders: folderView.folders.length > 0,
      }),
    },
    'ledger-empty': {
      page: 'ledger',
      data: Object.assign({}, base, {
        summary: emptyView.summary,
        categories: [],
        folders: [],
        activeFolder: null,
        dayGroups: [],
        hasEntries: false,
        hasFolders: false,
      }),
    },
    'ledger-village': {
      page: 'ledger',
      data: Object.assign({}, base, {
        skinKey: 'village',
        myTheme: 'oat',
        summary: listView.summary,
        categories: listView.categories,
        folders: listView.folders,
        activeFolder: null,
        dayGroups: listView.dayGroups,
        hasEntries: true,
        hasFolders: true,
      }),
    },
    'ledger-press': {
      page: 'ledger',
      data: Object.assign({}, base, {
        skinKey: 'press',
        myTheme: 'caramel',
        viewMode: 'folders',
        summary: folderView.summary,
        categories: folderView.categories,
        folders: folderView.folders,
        activeFolder: null,
        dayGroups: folderView.dayGroups,
        hasEntries: true,
        hasFolders: true,
      }),
    },
    'ledger-comic': {
      page: 'ledger',
      data: Object.assign({}, base, {
        skinKey: 'comic',
        myTheme: 'rose',
        summary: listView.summary,
        categories: listView.categories,
        folders: listView.folders,
        activeFolder: null,
        dayGroups: listView.dayGroups,
        hasEntries: true,
        hasFolders: true,
      }),
    },
    'ledger-fridge': {
      page: 'ledger',
      data: Object.assign({}, base, {
        skinKey: 'fridge',
        myTheme: 'mist',
        viewMode: 'folders',
        summary: folderView.summary,
        categories: folderView.categories,
        folders: folderView.folders,
        activeFolder: null,
        dayGroups: folderView.dayGroups,
        hasEntries: true,
        hasFolders: true,
      }),
    },
    'ledger-cat-sheet': {
      page: 'ledger',
      data: Object.assign({}, base, {
        skinKey: 'fridge',
        myTheme: 'mist',
        summary: emptyView.summary,
        categories: [],
        folders: [],
        activeFolder: null,
        dayGroups: [],
        hasEntries: false,
        hasFolders: false,
        categorySheet: true,
        categorySheetMounted: true,
        categorySheetVisible: true,
        editingCatId: '',
        catName: '',
        catIcon: 'utensils',
        catIconSrc: ledgerIcons.iconSrc('utensils'),
        catColor: 'blue',
        catPreviewStyle: 'background:' + courseColors.COURSE_COLORS[0].bg + ';border-color:' + courseColors.COURSE_COLORS[0].border + ';',
        catPrivate: false,
        catIconGroupIdx: 0,
      }),
    },
    'ledger-entry-inline': {
      page: 'ledger',
      data: Object.assign({}, base, {
        summary: listView.summary,
        categories: listView.categories,
        folders: listView.folders,
        activeFolder: null,
        dayGroups: listView.dayGroups,
        hasEntries: true,
        hasFolders: true,
        entrySheet: true,
        entrySheetMounted: true,
        entrySheetVisible: true,
        editingEntryId: '',
        entryType: 'expense',
        entryAmount: '24.5',
        entryCategoryId: '',
        entryTitle: '',
        entryDate: '2026-11-24',
        entryNote: '',
        entryPrivate: false,
        creatingInlineCat: true,
        inlineCatName: '',
        inlineCatIcon: 'coffee',
        inlineCatIconSrc: ledgerIcons.iconSrc('coffee'),
        inlineCatColor: 'peach',
        inlineCatPreviewStyle: 'background:' + courseColors.getColor('peach').bg + ';border-color:' + courseColors.getColor('peach').border + ';',
        inlineCatIconGroupIdx: 0,
      }),
    },
    'ledger-folder-open': {
      page: 'ledger',
      data: Object.assign({}, base, {
        skinKey: 'fridge',
        myTheme: 'mist',
        viewMode: 'folders',
        activeFolderId: 'lc1',
        summary: emptyFolderView.summary,
        categories: emptyFolderView.categories,
        folders: emptyFolderView.folders,
        activeFolder: emptyFolderView.activeFolder,
        dayGroups: emptyFolderView.dayGroups,
        hasEntries: false,
        hasFolders: true,
      }),
    },
    'ledger-filtered': {
      page: 'ledger',
      data: Object.assign({}, base, {
        skinKey: 'fridge',
        myTheme: 'mist',
        viewMode: 'list',
        filterType: 'expense',
        summary: filteredView.summary,
        categories: filteredView.categories,
        folders: filteredView.folders,
        activeFolder: null,
        dayGroups: filteredView.dayGroups,
        hasEntries: filteredView.dayGroups.length > 0,
        hasFolders: filteredView.folders.length > 0,
      }),
    },
  };
}
