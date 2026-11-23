function sampleSpace() {
  const now = Date.now();
  function day(offset) {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }
  const tea = '/docs/素材库/样图/照片/两杯茶.jpg';
  const flowers = '/docs/素材库/样图/照片/雏菊.jpg';
  const me = { kind: 'study', text: '学习', icon: 'book', at: now - 3600000, note: '图书馆靠窗的老位置' };
  const ta = { kind: 'miss', text: '想你', icon: 'heart', at: now - 900000, note: '给你留了一杯茶' };
  return {
    profile: { momoName: '木木', taName: '小弦', startDate: day(-371),
      momoBio: '喜欢慢慢走，也喜欢热茶。', taBio: '沿途的小事都想拍给你。',
      statusMomo: me, statusTa: ta, statusHistory: [{ ...me, who: 'momo' }, { ...ta, who: 'ta' }] },
    milestone: [
      { _id: 'sea', title: '一起去看海', date: day(18), dir: 'forward', note: '坐早班车，在海边吃早餐。', pinnedAt: now },
      { _id: 'birthday', title: '小弦的生日', date: day(63), dir: 'forward', repeat: true },
      { _id: 'first', title: '在一起的第一天', date: day(-371), dir: 'backward' }],
    timeline: [
      { _id: 'tea-letter', date: day(0), who: 'momo', title: '靠窗的两杯茶', text: '你把热的那杯推给我。窗外下着小雨，我们又多坐了半小时。', templateId: 'envelope', mood: '开心', photoUrl: tea, _createdAt: now - 1800000 },
      { _id: 'flower-walk', kind: 'footprint', place: '街角花店', title: '街角花店', date: day(-3), who: 'momo', photoUrl: flowers, footprintNotes: { momo: '本来只想路过，最后抱回一束雏菊。', ta: '店主还送了一小枝叶子。' }, footprintRevision: 0, canDeleteFootprint: true },
      { _id: 'park', kind: 'footprint', place: '河边公园', title: '河边公园', date: day(-12), who: 'ta', footprintNotes: { momo: '找到了那张绿色长椅。', ta: '下次带本书来吧。' }, footprintRevision: 0 },
      { _id: 'rain', date: day(-36), who: 'ta', title: '借你半把伞', text: '一路都在躲水洼。回头一看，你那边的肩膀还是湿了。', templateId: 'envelope' }],
    message: ['木木，周末去花市吗？', '去！上次那家茶铺就在旁边。', '那我在老位置等你。'].map((text, i) =>
      ({ _id: 'msg' + i, from: i === 1 ? 'momo' : 'ta', text, at: now - (3 - i) * 360000 })),
    album: [{ _id: 'weekend', name: '周末散步', _createdAt: now }, { _id: 'daily', name: '餐桌日记', _createdAt: now - 3600000 }],
    photo: [{ _id: 'flowers', fileID: flowers, albumId: 'weekend', caption: '街角的雏菊', date: day(-3), who: 'ta' },
      { _id: 'tea', fileID: tea, albumId: 'daily', caption: '两杯热茶', date: day(0), who: 'momo' }],
    course: [['高等数学', '教三 201', 0, 1, 'momo'], ['设计史', '图文 302', 1, 3, 'momo'], ['英语', '教一 105', 3, 5, 'momo'],
      ['摄影实践', '艺术楼', 1, 1, 'ta'], ['文学选读', '文科楼', 2, 3, 'ta']].map(([name, room, day, start, who], i) =>
      ({ _id: 'course' + i, name, room, day, start, end: start + 1, who }))
  };
}
