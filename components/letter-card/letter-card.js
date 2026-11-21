/**
 * 信纸卡片：时光列表（compact）、阅读页（full）、写信页（edit）共用。
 * 12 套模板见 utils/stationery.js。
 */
const stationery = require('../../utils/stationery.js');
const fonts = require('../../utils/fonts.js');
const journalDiy = require('../../utils/journal-diy.js');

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
    journal: { type: Object, value: null },
    journalSelection: { type: String, value: '' },
    journalEditable: { type: Boolean, value: false },
  },

  data: {
    tid: stationery.DEFAULT_TEMPLATE_ID,
    tpl: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID),
    d: stationery.formatLetterDate(''),
    fontStyle: '',
    alignVal: 'left',
    isDarkPaper: false,
    phStyle: '',
    journalDrag: null,
    defaultJournalPaper: journalDiy.PAPERS[0],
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
    measureJournalBoard: function (callback) {
      this.createSelectorQuery().select('.diy-board').boundingClientRect(callback).exec();
    },
    selectJournalSticker: function (e) {
      this.triggerEvent('journalselect', { key: e.currentTarget.dataset.key });
    },
    clearJournalSelection: function () {
      if (this.data.journalEditable && this.data.journalSelection) {
        this.triggerEvent('journalselect', { key: '' });
      }
    },
    onJournalTextTap: function () {
      if (this.data.journalEditable) this.triggerEvent('journalwrite');
    },
    onJournalSpaceTap: function (e) {
      if (this.data.journalEditable) this.triggerEvent('journalspace', { region: e.currentTarget.dataset.region });
    },
    startJournalDrag: function (e) {
      this.cancelJournalDrag();
      if (!this.data.journalEditable || e.touches.length !== 1 || !this.data.journal) return;
      const key = e.currentTarget.dataset.key;
      const layer = this.data.journal.layers.find((item) => item.key === key);
      if (!layer) return;
      const touch = e.touches[0];
      const drag = { layer: layer, start: touch, last: touch, ended: false };
      this._journalDrag = drag;
      this.selectJournalSticker(e);
      this.measureJournalBoard((rect) => {
        if (this._journalDrag !== drag) return;
        if (!rect || !rect.width || !rect.height) return this.cancelJournalDrag();
        drag.rect = rect;
        this.updateJournalDrag(drag);
      });
    },
    moveJournalDrag: function (e) {
      const drag = this._journalDrag;
      if (!drag || drag.ended) return;
      if (e.touches.length !== 1) return this.cancelJournalDrag();
      drag.last = e.touches[0];
      this.updateJournalDrag(drag);
    },
    finishJournalDrag: function (e) {
      const drag = this._journalDrag;
      if (!drag) return;
      const touch = e && e.changedTouches && e.changedTouches[0];
      if (touch && Number.isFinite(touch.clientX) && Number.isFinite(touch.clientY)) drag.last = touch;
      drag.ended = true;
      this.updateJournalDrag(drag);
    },
    updateJournalDrag: function (drag) {
      if (!drag.rect) return;
      const dx = drag.last.clientX - drag.start.clientX;
      const dy = drag.last.clientY - drag.start.clientY;
      if (drag.moving || Math.hypot(dx, dy) >= 4) {
        drag.moving = true;
        const { layer, rect } = drag;
        const unitsPerPx = 100 / rect.width;
        const point = journalDiy.position(layer, layer.x + dx * unitsPerPx, layer.y + dy * unitsPerPx, rect.height * unitsPerPx);
        const patch = { key: layer.key, ...point };
        if (drag.ended) this.triggerEvent('journalmove', patch);
        else this.setData({ journalDrag: patch });
      }
      if (drag.ended) this.cancelJournalDrag();
    },
    cancelJournalDrag: function () {
      this._journalDrag = null;
      if (this.data.journalDrag) this.setData({ journalDrag: null });
    },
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
