/**
 * 信纸卡片：时光列表（compact）、阅读页（full）、写信页（edit）共用。
 * 12 套模板见 utils/stationery.js。
 */
const stationery = require('../../utils/stationery.js');
const fonts = require('../../utils/fonts.js');

Component({
  options: { multipleSlots: false },

  properties: {
    mode: { type: String, value: 'full' }, // compact | full | edit
    templateId: { type: String, value: stationery.DEFAULT_TEMPLATE_ID },
    fontId: { type: String, value: '' },
    fontVersion: { type: Number, value: 0 }, // 字体加载完成后由宿主 +1，触发重算
    align: { type: String, value: 'left' },
    title: { type: String, value: '' },
    text: { type: String, value: '' },
    photoUrl: { type: String, value: '' },
    date: { type: String, value: '' },
    startDate: { type: String, value: '' },
    whoName: { type: String, value: '' },
    moodText: { type: String, value: '' },
  },

  data: {
    tid: stationery.DEFAULT_TEMPLATE_ID,
    tpl: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID),
    d: stationery.formatLetterDate(''),
    fontStyle: '',
    alignVal: 'left',
    isDarkPaper: false,
    phStyle: '',
  },

  observers: {
    'templateId, fontId, fontVersion, align, date, startDate': function (templateId, fontId, fontVersion, align, date, startDate) {
      const tid = stationery.resolveTemplateId(templateId);
      const tpl = stationery.getTemplate(tid);
      const fid = fonts.resolveFontId(fontId, tid);
      const isDarkPaper = Boolean(tpl && tpl.isDarkPaper);
      const phStyle = isDarkPaper && tpl && tpl.mutedColor ? 'color:' + tpl.mutedColor + ';' : '';
      this.setData({
        tid: tid,
        tpl: tpl,
        d: stationery.formatLetterDate(date, startDate),
        fontStyle: 'font-family:' + fonts.getFontFamilyCss(fid) + ';color:' + tpl.inkColor + ';',
        alignVal: stationery.resolveAlign(align),
        isDarkPaper: isDarkPaper,
        phStyle: phStyle,
      });
    },
  },

  methods: {
    onTitleInput: function (e) {
      this.triggerEvent('titleinput', { value: e.detail.value });
    },
    onTextInput: function (e) {
      this.triggerEvent('textinput', { value: e.detail.value });
    },
    onKeyboardHeight: function (e) {
      this.triggerEvent('keyboardheightchange', { height: (e.detail && e.detail.height) || 0 });
    },
    onEditorBlur: function () {
      this.triggerEvent('editorblur', {});
    },
    onPhotoTap: function () {
      if (this.data.mode === 'compact') return;
      this.triggerEvent('previewphoto', { url: this.data.photoUrl });
    },
    onClearPhoto: function () {
      this.triggerEvent('clearphoto', {});
    },
  },
});
