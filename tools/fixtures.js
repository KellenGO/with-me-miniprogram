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

// ---------------- 首页 ----------------

const homeFull = {
  loading: false,
  errorText: '',
  daysTogether: 372,
  startDateText: '2025年11月9日',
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
  hasRecent: true,
  recent: [
    {
      _id: '1',
      text: '今天一起去吃了那家很辣的粉，她辣到眼睛红红的还在笑。',
      mood: '开心',
      moodEmoji: '😊',
      photo: '',
      whoName: '木木',
      whoAvatar: '',
      whoClass: 'momo',
      dateText: '今天',
    },
    {
      _id: '2',
      text: '上课偷偷想他，想得出神被老师点名了。',
      mood: '想你',
      moodEmoji: '🥰',
      photo: '',
      whoName: '小弦',
      whoAvatar: '',
      whoClass: 'ta',
      dateText: '昨天',
    },
  ],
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
  hasRecent: false,
  recent: [],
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

const letterEditFull = {
  loading: false,
  notFound: false,
  mode: 'edit',
  previewing: false,
  editId: 'e1',
  isMine: true,
  templates: stationery.TEMPLATES,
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
  formPhoto: '',
  formPreview: '',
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

const albumDetailEmpty = { loading: false, list: [] };

// ---------------- 状态记录 ----------------

const statusHistoryFull = {
  loading: false,
  groups: [
    {
      key: '2026-11-17',
      title: '今天 · 周二',
      items: [
        { at: 1, who: 'momo', whoName: '木木', initial: '木', icon: 'soup', text: '吃饭', note: '楼下牛肉面', timeText: '12:30' },
        { at: 2, who: 'ta', whoName: '小弦', initial: '小', icon: 'school', text: '上课', note: '', timeText: '10:10' },
        { at: 3, who: 'momo', whoName: '木木', initial: '木', icon: 'book', text: '学习', note: '图书馆三楼', timeText: '09:05' },
      ],
    },
    {
      key: '2026-11-16',
      title: '昨天 · 周一',
      items: [
        { at: 4, who: 'ta', whoName: '小弦', initial: '小', icon: 'heart', text: '想你', timeText: '22:40' },
        { at: 5, who: 'momo', whoName: '木木', initial: '木', icon: 'zzz', text: '睡觉', timeText: '23:50' },
      ],
    },
  ],
};

// ---------------- 留言 ----------------

const messageFull = {
  loading: false,
  draft: '',
  sending: false,
  me: 'momo',
  momoName: '木木',
  taName: '小弦',
  scrollTo: 'm9',
  today: '2026-11-16',
  list: [
    { _id: '1', text: '今天中午吃什么', from: 'momo', mine: true, side: 'right',
      avatarClass: 'momo', initial: '木', showTime: true, timeText: '11:40' },
    { _id: '2', text: '楼下那家面？', from: 'ta', mine: false, side: 'left',
      avatarClass: 'ta', initial: '小', showTime: false, timeText: '11:41' },
    { _id: '3', text: '好，我下课过去', from: 'momo', mine: true, side: 'right',
      avatarClass: 'momo', initial: '木', showTime: false, timeText: '11:42' },
    { _id: '4', text: '我可能会晚五分钟，你先点', from: 'ta', mine: false, side: 'left',
      avatarClass: 'ta', initial: '小', showTime: false, timeText: '11:44' },
    { _id: '5', text: '没事，我等你', from: 'momo', mine: true, side: 'right',
      avatarClass: 'momo', initial: '木', showTime: true, timeText: '17:30' },
    { _id: '6', text: '在上课，晚上找你', from: 'ta', mine: false, side: 'left',
      avatarClass: 'ta', initial: '小', showTime: false, timeText: '17:31' },
  ],
};

const messageEmpty = Object.assign({}, messageFull, { list: [] });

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
  startDateText: '2025年11月9日',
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
  draftTaName: '小弦',
  draftMomoBio: '今天也要好好生活',
  draftMomoGender: 'male',
  draftStartDate: '2025-11-09',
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
const conceptHome = Object.assign({}, homeFull, {
  daysTogether: 372,
  startDateText: '2025年11月14日',
  lastMessage: { who: 'ta', whoName: '小弦', text: '在上课，晚上找你。' },
  unreadCount: 0,
  nextMilestone: { title: '一起去看海', dateText: '1月20日', shortDate: '01/20', dirText: '还有', mainText: '61', unit: '天' },
  recent: [{ previewText: '今天一起去吃了那家很辣的粉。' }],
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
[
  ['album', 'village', albumFull],
  ['timeline', 'press', timelineFull],
  ['schedule', 'comic', scheduleFull],
  ['message', 'fridge', messageFull],
].forEach(function ([page, skinKey, data]) {
  conceptPreviews[page + '-' + skinKey] = { page: page, data: Object.assign({}, data, { skinKey: skinKey }) };
});

module.exports = {
  LIST: {
    pair: { page: 'pair', data: { loading: false, cloudReady: true, paired: false, joinCode: '' } },
    home: { page: 'home', data: homeFull },
    ...conceptPreviews,
    'home-notebook': { page: 'home', data: Object.assign({}, homeFull, { skinKey: 'notebook' }) },
    'home-airmail': { page: 'home', data: Object.assign({}, homeFull, { skinKey: 'airmail' }) },
    'home-stickers': { page: 'home', data: Object.assign({}, homeFull, { skinKey: 'stickers' }) },
    'home-airmail-mist': { page: 'home', data: Object.assign({}, homeFull, { skinKey: 'airmail', myTheme: 'mist' }) },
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
    'schedule-notebook': { page: 'schedule', data: Object.assign({}, scheduleFull, { skinKey: 'notebook' }) },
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
    'timeline-airmail': { page: 'timeline', data: Object.assign({}, timelineFull, { skinKey: 'airmail' }) },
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
    'letter-edit': { page: 'letter', data: letterEditFull },
    'letter-edit-self': {
      page: 'letter',
      data: Object.assign({}, letterEditFull, {
        activePanel: 'options',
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
    message: { page: 'message', data: messageFull },
    'message-empty': { page: 'message', data: messageEmpty },
    calendar: { page: 'calendar', data: calendarFull },
    'calendar-airmail': { page: 'calendar', data: Object.assign({}, calendarFull, { skinKey: 'airmail' }) },
    'calendar-bg': {
      page: 'calendar',
      data: Object.assign({}, calendarFull, {
        list: calendarFull.list.map(function (item, index) {
          return index === 0 ? Object.assign({}, item, { bgImage: SAMPLE_BG, pinnedAt: 1 }) : item;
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
    'mine-rose-notebook': { page: 'mine', data: Object.assign({}, mineFull, { skinKey: 'notebook', myTheme: 'rose' }) },
    'mine-mist-fridge': { page: 'mine', data: Object.assign({}, mineFull, { skinKey: 'fridge', myTheme: 'mist' }) },
    'mine-local': { page: 'mine', data: mineLocal },
  },
};
