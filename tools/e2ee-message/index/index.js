const messages = require('../messages.js');

Page({
  data: {
    envInput: messages.SHARED_TEST_ENV,
    accessCode: '',
    sharedTestEnv: messages.SHARED_TEST_ENV,
    inviteInput: '',
    keyInput: '',
    peerCode: '',
    draft: '',
    connected: false,
    session: null,
    pairing: null,
    hasKey: false,
    canRecover: false,
    list: [],
    busy: false,
    error: '',
    checkPassed: false,
  },

  onInput: function (event) {
    const field = event.currentTarget.dataset.field;
    this.setData({ [field]: event.detail.value });
  },

  async perform(operation) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: '' });
    try {
      await operation();
    } catch (error) {
      this.setData({ error: error.message || error.errMsg || '操作失败' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async showSession(session) {
    const key = session.paired ? this.client.loadKey(session) : '';
    this.setData({ connected: true, session: session, hasKey: Boolean(key) });
    const list = session.partnerJoined && key ? await this.client.readMessages(session, key) : [];
    const pairing = session.partnerJoined && !key ? await this.client.getPairing(session) : null;
    const canRecover = session.partnerJoined && (!key || !!list.length && list.every(item => item.unreadable));
    this.setData({ list: list, pairing: pairing, canRecover: canRecover });
  },

  connect: function () {
    return this.perform(async () => {
      const client = messages.createClient(wx, this.data.envInput.trim(), this.data.accessCode.trim());
      const session = await client.getSession();
      this.client = client;
      this.setData({ accessCode: '' });
      await this.showSession(session);
    });
  },

  checkDevice: function () {
    return this.perform(async () => {
      this.setData({ checkPassed: false });
      await messages.checkDevice(wx);
      this.setData({ checkPassed: true });
    });
  },

  refresh: function () {
    return this.perform(async () => this.showSession(await this.client.getSession()));
  },

  createSpace: function () {
    return this.perform(async () => this.showSession(await this.client.createSpace()));
  },

  joinSpace: function () {
    return this.perform(async () => {
      const session = await this.client.joinSpace(this.data.inviteInput.trim());
      this.setData({ inviteInput: '' });
      await this.showSession(session);
    });
  },

  publishDevice: function () {
    return this.perform(async () => {
      await this.client.publishDevice(this.data.session);
      await this.showSession(this.data.session);
    });
  },

  confirmDevice: function () {
    return this.perform(async () => {
      await this.client.confirmDevice(this.data.session, this.data.peerCode);
      this.setData({ peerCode: '' });
      await this.showSession(this.data.session);
    });
  },

  importKey: function () {
    return this.perform(async () => {
      await this.client.recoverKey(this.data.session, this.data.keyInput);
      this.setData({ keyInput: '' });
      await this.showSession(this.data.session);
    });
  },

  copyKey: function () {
    return this.perform(async () => {
      const key = this.client.loadKey(this.data.session);
      if (key) await wx.setClipboardData({ data: key });
    });
  },

  send: function () {
    return this.perform(async () => {
      const session = await this.client.getSession();
      if (session.coupleId !== this.data.session.coupleId || session.role !== this.data.session.role) {
        this.setData({ draft: '', list: [] });
        await this.showSession(session);
        throw new Error('测试空间已变更');
      }
      const text = this.data.draft.trim();
      await this.client.sendMessage(session, this.client.loadKey(session), text);
      this.setData({ draft: '' });
      await this.showSession(session);
    });
  },
});
