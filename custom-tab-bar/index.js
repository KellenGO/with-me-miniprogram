Component({
  data: {
    selected: 0,
    hidden: false,
    list: [
      {
        pagePath: '/pages/home/home',
        text: '首页',
        iconPath: '/images/tab/home-grey.png',
        selectedIconPath: '/images/tab/home-on.png',
      },
      {
        pagePath: '/pages/calendar/calendar',
        text: '日子',
        iconPath: '/images/tab/calendar-grey.png',
        selectedIconPath: '/images/tab/calendar-on.png',
      },
      {
        pagePath: '/pages/timeline/timeline',
        text: '时光',
        iconPath: '/images/tab/timeline-grey.png',
        selectedIconPath: '/images/tab/timeline-on.png',
      },
      {
        pagePath: '/pages/album/album',
        text: '相册',
        iconPath: '/images/tab/album-grey.png',
        selectedIconPath: '/images/tab/album-on.png',
      },
      {
        pagePath: '/pages/schedule/schedule',
        text: '课表',
        iconPath: '/images/tab/schedule-grey.png',
        selectedIconPath: '/images/tab/schedule-on.png',
      },
    ],
  },

  methods: {
    switchTab: function (e) {
      const ds = e.currentTarget.dataset;
      const url = ds.path;
      const index = Number(ds.index);
      if (index !== this.data.selected) {
        this.setData({ selected: index });
      }
      wx.switchTab({ url: url });
    },
  },
});
