const photos = require('../../utils/timeline-photos.js');

Component({
  properties: {
    src: { type: String, value: '' },
    x: { type: Number, value: 50 },
    y: { type: Number, value: 50 },
    editable: { type: Boolean, value: false },
  },

  data: { cropStyle: '' },

  observers: {
    src: function (src) {
      if (this._source === src) return;
      this._source = src;
      this._size = null;
      this._drag = null;
      if (this.data.cropStyle) this.setData({ cropStyle: '' });
    },
    'x, y': function (x, y) {
      this.renderCrop(x, y);
    },
  },

  methods: {
    onImageLoad: function (e) {
      const { width, height } = e.detail;
      if (width <= 0 || height <= 0 || e.currentTarget.dataset.src !== this.data.src) return;
      this._size = photos.coverSize(width / height);
      this.renderCrop(this.data.x, this.data.y);
    },

    renderCrop: function (x, y) {
      if (!this._size) return;
      const { width, height } = this._size;
      const left = (100 - width) * photos.focus(x) / 100;
      const top = (100 - height) * photos.focus(y) / 100;
      this.setData({ cropStyle: 'width:' + width + '%;height:' + height + '%;left:' + left + '%;top:' + top + '%;' });
    },

    startDrag: function (e) {
      const touch = e.touches[0];
      if (!touch || !this._size) return;
      const drag = {
        startX: touch.clientX, startY: touch.clientY,
        x: this.data.x, y: this.data.y,
      };
      this._drag = drag;
      this.createSelectorQuery().select('.cover-frame').boundingClientRect((rect) => {
        if (!rect || this._drag !== drag) return;
        drag.overflowX = (this._size.width - 100) * rect.width / 100;
        drag.overflowY = (this._size.height - 100) * rect.height / 100;
      }).exec();
    },

    drag: function (e) {
      const drag = this._drag;
      const touch = e.touches[0];
      if (!drag || !touch) return;
      if (drag.overflowX > 0) drag.x = photos.focus(this.data.x - (touch.clientX - drag.startX) / drag.overflowX * 100);
      if (drag.overflowY > 0) drag.y = photos.focus(this.data.y - (touch.clientY - drag.startY) / drag.overflowY * 100);
      this.renderCrop(drag.x, drag.y);
    },

    endDrag: function () {
      const drag = this._drag;
      this._drag = null;
      if (drag) this.triggerEvent('focuschange', { src: this.data.src, x: drag.x, y: drag.y });
    },
  },
});
