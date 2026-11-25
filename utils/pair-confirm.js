const PHRASE = '确定解除配对';

function showModal(options) {
  return new Promise((resolve, reject) => {
    wx.showModal(Object.assign({}, options, { success: resolve, fail: reject }));
  });
}

async function confirmLeaveSpace(options) {
  const partnerJoined = !options || options.partnerJoined !== false;
  if (!partnerJoined) {
    const res = await showModal({
      title: '退出空间？',
      content: '退出后将关闭当前等待空间',
      confirmText: '退出',
      confirmColor: '#944D53',
    });
    return Boolean(res && res.confirm);
  }

  const warning = await showModal({
    title: '解除配对？',
    content: '解除后，你将无法访问当前空间的共享内容。若对方仍在，原空间内容会保留给对方。若当前只有你一人，空间将关闭。',
    confirmText: '继续',
    confirmColor: '#944D53',
  });
  if (!warning.confirm) return false;

  const confirmation = await showModal({
    title: '输入「' + PHRASE + '」',
    editable: true,
    placeholderText: PHRASE,
    confirmText: '解除配对',
    confirmColor: '#944D53',
  });
  if (!confirmation.confirm) return false;
  if (String(confirmation.content || '').trim() === PHRASE) return true;
  wx.showToast({ title: '请输入完整确认语', icon: 'none' });
  return false;
}

module.exports = confirmLeaveSpace;
