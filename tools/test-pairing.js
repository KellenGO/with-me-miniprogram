/**
 * 情侣空间配对、防串台隔离与视角映射集成测试。
 * 运行：node tools/test-pairing.js
 */

const assert = require('assert');
const Module = require('module');
const path = require('path');

let passed = 0;

function createInMemoryCloudSdk() {
  const tables = {
    couple: [],
    milestone: [],
    timeline: [],
    photo: [],
    album: [],
    course: [],
    message: [],
  };
  let seq = 1;
  let currentOpenid = 'openid_default';
  const deletedFiles = [];

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function matchCond(doc, cond) {
    if (!cond) return true;
    if (cond.__or) {
      return cond.__or.some(function (sub) {
        return matchCond(doc, sub);
      });
    }
    return Object.keys(cond).every(function (k) {
      return doc[k] === cond[k];
    });
  }

  function makeQuery(name, cond, sortField, sortDir, skipN, limitN) {
    const q = {
      where: function (c) {
        return makeQuery(name, c, sortField, sortDir, skipN, limitN);
      },
      orderBy: function (field, dir) {
        return makeQuery(name, cond, field, dir, skipN, limitN);
      },
      skip: function (n) {
        return makeQuery(name, cond, sortField, sortDir, n, limitN);
      },
      limit: function (n) {
        return makeQuery(name, cond, sortField, sortDir, skipN, n);
      },
      get: async function () {
        let list = (tables[name] || []).filter(function (d) {
          return matchCond(d, cond);
        });
        if (sortField) {
          list = list.slice().sort(function (a, b) {
            const va = a[sortField] || 0;
            const vb = b[sortField] || 0;
            return sortDir === 'desc' ? vb - va : va - vb;
          });
        }
        const s = skipN || 0;
        const l = limitN !== undefined ? limitN : list.length;
        return { data: clone(list.slice(s, s + l)) };
      },
      update: async function (opts) {
        let updated = 0;
        tables[name].forEach(function (d, idx) {
          if (matchCond(d, cond)) {
            tables[name][idx] = Object.assign({}, d, clone(opts.data));
            updated += 1;
          }
        });
        return { stats: { updated: updated } };
      },
    };
    return q;
  }

  const db = {
    command: {
      or: function (arr) {
        return { __or: arr };
      },
    },
    collection: function (name) {
      const base = makeQuery(name, null, null, null, 0, undefined);
      base.add = async function (opts) {
        const id = name + '_' + seq++;
        const doc = Object.assign({ _id: id }, clone(opts.data));
        tables[name].push(doc);
        return { _id: id };
      };
      base.doc = function (id) {
        return {
          get: async function () {
            const hit = tables[name].find(function (d) {
              return d._id === id;
            });
            return { data: hit ? clone(hit) : null };
          },
          update: async function (opts) {
            const idx = tables[name].findIndex(function (d) {
              return d._id === id;
            });
            if (idx < 0) return { stats: { updated: 0 } };
            tables[name][idx] = Object.assign({}, tables[name][idx], clone(opts.data));
            return { stats: { updated: 1 } };
          },
          remove: async function () {
            tables[name] = tables[name].filter(function (d) {
              return d._id !== id;
            });
            return { stats: { removed: 1 } };
          },
        };
      };
      return base;
    },
  };

  const sdk = {
    DYNAMIC_CURRENT_ENV: 'cloud1-d8gqi5is99e70295c',
    init: function () {},
    database: function () {
      return db;
    },
    getWXContext: function () {
      return { OPENID: currentOpenid };
    },
    deleteFile: async function (opts) {
      const list = (opts && opts.fileList) || [];
      list.forEach(function (f) {
        deletedFiles.push(f);
      });
      return {
        fileList: list.map(function (f) {
          return { fileID: f, status: 0 };
        }),
      };
    },
  };

  return {
    sdk: sdk,
    tables: tables,
    deletedFiles: deletedFiles,
    setOpenid: function (id) {
      currentOpenid = id;
    },
  };
}

function loadCoupleSync(mockSdk) {
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return mockSdk;
    return origLoad.apply(this, arguments);
  };
  try {
    const fnPath = path.resolve(__dirname, '../cloudfunctions/coupleSync/index.js');
    delete require.cache[fnPath];
    return require(fnPath);
  } finally {
    Module._load = origLoad;
  }
}

function makeClientFor(openid, cloudEnv, fnMain) {
  const storage = {};
  const wxObj = {
    getStorageSync: function (k) {
      return storage[k] === undefined ? '' : storage[k];
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
    removeStorageSync: function (k) {
      delete storage[k];
    },
    cloud: {
      init: function () {},
      callFunction: async function (opts) {
        assert.strictEqual(opts.name, 'coupleSync');
        cloudEnv.setOpenid(openid);
        const result = await fnMain(opts.data || {});
        return { result: result };
      },
      uploadFile: async function (opts) {
        return { fileID: 'cloud://cloud1-d8gqi5is99e70295c/' + opts.cloudPath };
      },
      deleteFile: async function () {
        throw new Error('should delete via coupleSync');
      },
    },
  };

  global.wx = wxObj;
  delete require.cache[require.resolve('../utils/store.js')];
  delete require.cache[require.resolve('../utils/images.js')];
  const store = require('../utils/store.js');
  const images = require('../utils/images.js');
  store.initCloud(store.DEFAULT_CLOUD_ENV);
  return { store: store, images: images, storage: storage };
}

async function check(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✔ ' + name);
}

async function main() {
  const cloudEnv = createInMemoryCloudSdk();
  const coupleSync = loadCoupleSync(cloudEnv.sdk);

  let clientA;
  let clientB;
  let clientC;
  let clientD;
  let couple1Code;
  let couple1Id;
  let aTimelineId;

  await check('未配对时停留在引导门禁，创建空间生成 6 位匹配码', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const s0 = await clientA.store.ensureSession();
    assert.strictEqual(s0.cloudReady, true);
    assert.strictEqual(s0.paired, false);
    assert.strictEqual(clientA.store.shouldShowPairGate(), true);

    const created = await clientA.store.createSpace();
    assert.strictEqual(created.paired, true);
    assert.strictEqual(created.partnerJoined, false);
    assert.strictEqual(created.role, 'A');
    assert.ok(/^[A-Z0-9]{6}$/.test(created.inviteCode));
    couple1Code = created.inviteCode;
    couple1Id = created.coupleId;

    // 尚未点击「进入小屋」且对方尚未加入时，仍停留在引导页
    assert.strictEqual(clientA.store.shouldShowPairGate(), true);
    clientA.store.markSpaceEntered(couple1Id);
    assert.strictEqual(clientA.store.shouldShowPairGate(), false);
  });

  await check('对方输入错误匹配码被拦截，正确匹配码可配对，第三者被拦截防串台', async function () {
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await assert.rejects(clientB.store.joinSpace('BAD999'), /匹配码不存在/);

    const joined = await clientB.store.joinSpace(couple1Code.toLowerCase());
    assert.strictEqual(joined.paired, true);
    assert.strictEqual(joined.partnerJoined, true);
    assert.strictEqual(joined.coupleId, couple1Id);
    assert.strictEqual(joined.role, 'B');
    assert.strictEqual(clientB.store.shouldShowPairGate(), false);

    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    await assert.rejects(clientC.store.joinSpace(couple1Code), /已配对满两人/);
  });

  await check('A 与 B 资料/状态互不覆盖，且双方看到的「我 / Ta」视角自动反转', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const profA = await clientA.store.loadProfile();
    profA.momoName = '阿明';
    profA.momoBio = '在图书馆';
    profA.statusMomo = { kind: 'study', text: '学习', at: Date.now() };
    profA.statusHistory = [{ who: 'momo', kind: 'study', text: '学习', icon: 'book', at: 1000 }];
    await clientA.store.saveProfile(profA);

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const profB = await clientB.store.loadProfile();
    assert.strictEqual(profB.momoName, '我');
    assert.strictEqual(profB.taName, '阿明');
    assert.strictEqual(profB.taBio, '在图书馆');
    assert.strictEqual(profB.statusTa.kind, 'study');
    assert.strictEqual(profB.statusHistory[0].who, 'ta');

    // B 改自己的资料，不得覆盖 A 的昵称和状态
    profB.momoName = '小柔';
    profB.statusMomo = { kind: 'music', text: '听歌', at: Date.now() };
    profB.statusHistory.push({ who: 'momo', kind: 'music', text: '听歌', icon: 'music', at: 2000 });
    await clientB.store.saveProfile(profB);

    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const refreshedA = await clientA.store.loadProfile();
    assert.strictEqual(refreshedA.momoName, '阿明');
    assert.strictEqual(refreshedA.taName, '小柔');
    assert.strictEqual(refreshedA.statusMomo.kind, 'study');
    assert.strictEqual(refreshedA.statusTa.kind, 'music');
    assert.strictEqual(refreshedA.statusHistory.length, 2);
    assert.strictEqual(refreshedA.statusHistory[0].who, 'momo');
    assert.strictEqual(refreshedA.statusHistory[1].who, 'ta');
  });

  await check('时光私密权限、消息/课表视角映射、以及另一对情侣严格隔离防串台', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const priv = await clientA.store.addItem('timeline', {
      who: 'momo',
      title: '悄悄话',
      visibility: 'self',
    });
    aTimelineId = priv._id;
    await clientA.store.addItem('timeline', {
      who: 'momo',
      title: '公开日记',
      visibility: 'both',
    });

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const bTimeline = await clientB.store.fetchAll('timeline');
    assert.strictEqual(bTimeline.length, 1);
    assert.strictEqual(bTimeline[0].title, '公开日记');
    assert.strictEqual(bTimeline[0].who, 'ta');

    // B 不能修改 A 的日记
    await assert.rejects(
      clientB.store.updateItem('timeline', aTimelineId, { title: '篡改' }),
      /只能修改自己的记录/
    );

    // B 发留言与课程，A 端读取映射为 ta
    await clientB.store.addItem('message', { who: 'momo', from: 'momo', text: '晚安', at: 3000 });
    await clientB.store.addItem('course', { who: 'momo', name: '大学英语', day: 0, start: 1, end: 2 });

    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const aMsgs = await clientA.store.fetchAll('message');
    const aCourses = await clientA.store.fetchAll('course');
    assert.strictEqual(aMsgs[0].from, 'ta');
    assert.strictEqual(aMsgs[0].who, 'ta');
    assert.strictEqual(aCourses[0].who, 'ta');

    // 另一对情侣 C + D 完全隔离，既看不到也不能删改情侣 1 的数据
    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    const cSpace = await clientC.store.createSpace();
    clientD = makeClientFor('openid_D', cloudEnv, coupleSync.main);
    await clientD.store.joinSpace(cSpace.inviteCode);

    assert.strictEqual((await clientC.store.fetchAll('timeline')).length, 0);
    assert.strictEqual((await clientC.store.fetchAll('message')).length, 0);
    await assert.rejects(
      clientC.store.removeItem('timeline', aTimelineId),
      /无权删除该记录/
    );
  });

  await check('云存储按空间前缀隔离上传与删除', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const fileID = await clientA.images.save('tmp/p.jpg', 'album/p.jpg');
    assert.ok(fileID.indexOf('couples/' + couple1Id + '/album/p.jpg') >= 0);

    // 情侣 2 无权删情侣 1 的文件
    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    await clientC.store.ensureSession();
    await clientC.images.remove(fileID);
    assert.strictEqual(cloudEnv.deletedFiles.length, 0);

    // 同空间伴侣 B 可以删除共同相册里的文件
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    await clientB.images.remove(fileID);
    assert.strictEqual(cloudEnv.deletedFiles.length, 1);
  });

  await check('性别、自定义主题色与双方独立课表在 A / B 视角双向正确映射', async function () {
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const profB0 = await clientB.store.loadProfile();
    // 未自定义课表前，B 自己的课表(蓝方/momo)不能误用 A 的 11 节预设
    assert.strictEqual(profB0.scheduleMomo.length, 10);
    assert.strictEqual(profB0.scheduleTa.length, 11);

    // A 设女生 + 香芋紫 + 自定义 8 节课
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const profA1 = await clientA.store.loadProfile();
    profA1.momoGender = 'female';
    profA1.momoTheme = 'lavender';
    profA1.scheduleMomo = [
      { start: 480, end: 525 },
      { start: 535, end: 580 },
      { start: 600, end: 645 },
      { start: 655, end: 700 },
      { start: 840, end: 885 },
      { start: 895, end: 940 },
      { start: 960, end: 1005 },
      { start: 1015, end: 1060 },
    ];
    await clientA.store.saveProfile(profA1);

    // B 设男生 + 薄荷绿 + 自定义 6 节课
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const profB1 = await clientB.store.loadProfile();
    assert.strictEqual(profB1.taGender, 'female');
    assert.strictEqual(profB1.taTheme, 'lavender');
    assert.strictEqual(profB1.scheduleTa.length, 8);

    profB1.momoGender = 'male';
    profB1.momoTheme = 'mint';
    profB1.scheduleMomo = [
      { start: 500, end: 545 },
      { start: 555, end: 600 },
      { start: 840, end: 885 },
      { start: 895, end: 940 },
      { start: 1140, end: 1185 },
      { start: 1195, end: 1240 },
    ];
    await clientB.store.saveProfile(profB1);

    // A 刷新后看到 B 的男生/薄荷绿/6 节课，自己的香芋紫与 8 节课不受影响
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const profA2 = await clientA.store.loadProfile();
    assert.strictEqual(profA2.momoGender, 'female');
    assert.strictEqual(profA2.momoTheme, 'lavender');
    assert.strictEqual(profA2.scheduleMomo.length, 8);
    assert.strictEqual(profA2.taGender, 'male');
    assert.strictEqual(profA2.taTheme, 'mint');
    assert.strictEqual(profA2.scheduleTa.length, 6);
  });

  await check('解除配对后保留对方数据，自己可重新加入新空间', async function () {
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    await clientB.store.leaveSpace();
    const sB = await clientB.store.ensureSession(true);
    assert.strictEqual(sB.paired, false);

    // A 依然在原空间里，且数据完好，状态变为等待加入
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const sA = await clientA.store.ensureSession(true);
    assert.strictEqual(sA.paired, true);
    assert.strictEqual(sA.partnerJoined, false);
    assert.strictEqual((await clientA.store.fetchAll('timeline')).length, 2);

    // B 重新输入原匹配码可再次回到 A 的空间
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const rejoined = await clientB.store.joinSpace(couple1Code);
    assert.strictEqual(rejoined.coupleId, couple1Id);
    assert.strictEqual(rejoined.partnerJoined, true);
  });

  console.log('\n通过 ' + passed + ' 项配对与防串台测试');
}

main().catch(function (err) {
  console.error(err);
  process.exitCode = 1;
});
