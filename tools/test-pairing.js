/**
 * 情侣空间配对、防串台隔离与视角映射集成测试。
 * 运行：node tools/test-pairing.js
 */

const assert = require('assert');
const crypto = require('crypto');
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
    promise: [],
    encryptedMigration: [],
  };
  let seq = 1;
  let currentOpenid = 'openid_default';
  const deletedFiles = [];
  const photoUrlRequests = [];
  const files = Object.create(null);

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
      remove: async function () {
        const size = tables[name].length;
        tables[name] = tables[name].filter(d => !matchCond(d, cond));
        return { stats: { removed: size - tables[name].length } };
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
        const id = opts.data._id || name + '_' + seq++;
        if (tables[name].some(d => d._id === id)) throw new Error('duplicate id');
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
    getTempFileURL: async function (opts) {
      photoUrlRequests.push(opts.fileList.slice());
      return {
        fileList: opts.fileList.map(function (id) {
          if (id.endsWith('/missing.jpg')) return { fileID: id, status: -1 };
          return { fileID: id, status: 0, tempFileURL: 'https://example.test/' + id.slice(8) };
        }),
      };
    },
    downloadFile: async function (opts) {
      const id = opts && opts.fileID;
      if (!id || !Object.prototype.hasOwnProperty.call(files, id)) {
        throw new Error('file not found: ' + id);
      }
      return { fileContent: files[id] };
    },
    deleteFile: async function (opts) {
      const list = (opts && opts.fileList) || [];
      list.forEach(function (f) {
        deletedFiles.push(f);
        delete files[f];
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
    files: files,
    deletedFiles: deletedFiles,
    photoUrlRequests: photoUrlRequests,
    setOpenid: function (id) {
      currentOpenid = id;
    },
    setFile: function (fileID, content) {
      files[fileID] = content;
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
        const fileID = 'cloud://cloud1-d8gqi5is99e70295c/' + opts.cloudPath;
        if (!Object.prototype.hasOwnProperty.call(cloudEnv.files, fileID)) {
          cloudEnv.setFile(fileID, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]));
        }
        return { fileID: fileID };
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

function deferred() {
  let resolve;
  const promise = new Promise(function (done) { resolve = done; });
  return { promise: promise, resolve: resolve };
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
    let probes = 0;
    clientA = makeClientFor('openid_A', cloudEnv, function (event) {
      if (event.action === 'getSession') probes += 1;
      return coupleSync.main(event);
    });
    const [s0, second] = await Promise.all([clientA.store.ensureSession(), clientA.store.ensureSession()]);
    assert.strictEqual(probes, 1);
    assert.deepStrictEqual(second, s0);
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
    const shared = await clientA.store.addItem('timeline', {
      who: 'momo',
      title: '公开日记',
      visibility: 'both',
      stickerId: 'flower-kitten',
      stickerSide: 'left',
      photoUrl: 'cloud://a.jpg',
      photos: [{ url: 'cloud://a.jpg', x: 50, y: 13 }, { url: 'cloud://b.jpg', x: 50, y: 50 }],
    });

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const bTimeline = await clientB.store.fetchAll('timeline');
    assert.strictEqual(bTimeline.length, 1);
    assert.strictEqual(bTimeline[0].title, '公开日记');
    assert.strictEqual(bTimeline[0].who, 'ta');
    assert.deepStrictEqual([bTimeline[0].stickerId, bTimeline[0].stickerSide], ['flower-kitten', 'left']);
    assert.deepStrictEqual(bTimeline[0].photos, [{ url: 'cloud://a.jpg', x: 50, y: 13 }, { url: 'cloud://b.jpg', x: 50, y: 50 }]);

    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.updateItem('timeline', shared._id, {
      stickerId: '', stickerSide: 'right', photoUrl: 'cloud://b.jpg', photos: bTimeline[0].photos.slice().reverse(),
    });
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const updated = (await clientB.store.fetchAll('timeline'))[0];
    assert.strictEqual(updated.stickerId, '');
    assert.strictEqual(updated.photoUrl, 'cloud://b.jpg');
    assert.strictEqual(updated.photos[1].y, 13);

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
    await assert.rejects(clientA.store.removeItem('message', aMsgs[0]._id), /只能删除自己的记录/);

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

  await check('正式配对空间的加密准备可恢复、可重试，并保留旧记录和双方足迹便签', async function () {
    const { createEncryptionSetup } = require('../utils/e2ee/setup.js');
    const migrationCloud = createInMemoryCloudSdk();
    const migrationSync = loadCoupleSync(migrationCloud.sdk);
    const openidA = 'migration_A';
    const openidB = 'migration_B';
    const oldImage = Buffer.from('synthetic-image-content');
    const oldImageId = 'cloud://legacy/synthetic.jpg';
    const files = new Map([[oldImageId, Uint8Array.from(oldImage).buffer]]);
    let fileSequence = 0;

    async function request(openid, action, data) {
      migrationCloud.setOpenid(openid);
      const response = await migrationSync.main(Object.assign({ action }, data));
      if (!response.ok) throw Object.assign(new Error(response.message), { code: response.code });
      return response;
    }

    function device(openid, dispatch = request) {
      const storage = new Map();
      const localFiles = new Map();
      localFiles.set('/synthetic-device-image.jpg', Uint8Array.from(oldImage).buffer);
      const api = {
        getStorageSync: key => storage.get(key),
        setStorageSync: (key, value) => storage.set(key, value),
        arrayBufferToBase64: bytes => Buffer.from(bytes).toString('base64'),
        base64ToArrayBuffer: encoded => Uint8Array.from(Buffer.from(encoded, 'base64')).buffer,
        getRandomValues: options => options.success({ randomValues: Uint8Array.from(crypto.randomBytes(options.length)).buffer }),
        env: { USER_DATA_PATH: '/data' },
        getFileSystemManager: () => ({
          stat: ({ path: file, success }) => success({ stats: { size: localFiles.get(file).byteLength } }),
          readFile: ({ filePath, success }) => success({ data: localFiles.get(filePath).slice(0) }),
          writeFile: ({ filePath, data, success }) => { localFiles.set(filePath, data.slice(0)); success(); },
          unlink: ({ filePath, success }) => { localFiles.delete(filePath); success(); },
        }),
        cloud: {
          downloadFile: async ({ fileID }) => {
            assert.ok(files.has(fileID));
            const tempFilePath = '/download/' + ++fileSequence;
            localFiles.set(tempFilePath, files.get(fileID).slice(0));
            return { tempFilePath };
          },
          uploadFile: async ({ cloudPath, filePath }) => {
            assert.match(cloudPath, /^couples\/[0-9a-z_]+\/encrypted\/[0-9a-f]{64}\/[0-9a-f]{32}\.bin$/);
            const fileID = 'cloud://migration/' + cloudPath;
            const encrypted = localFiles.get(filePath).slice(0);
            assert.ok(!Buffer.from(encrypted).includes(oldImage));
            files.set(fileID, encrypted);
            return { fileID };
          },
        },
      };
      return createEncryptionSetup(api, (action, data) => dispatch(openid, action, data));
    }

    const space = await request(openidA, 'createSpace');
    await request(openidB, 'joinSpace', { inviteCode: space.inviteCode });
    const message = await request(openidA, 'addItem', { collection: 'message', data: { text: '旧留言 🌙' } });
    const secret = await request(openidA, 'addItem', { collection: 'timeline', data: { text: '旧私密日记', visibility: 'self' } });
    await request(openidA, 'addItem', { collection: 'course', data: { name: '保留原云同步的课程' } });
    await request(openidA, 'saveProfile', { profile: { termStartMomo: '2026-09-07' } });
    migrationCloud.tables.timeline.push({
      _id: 'legacy-footprint', coupleId: space.coupleId, kind: 'footprint', who: 'momo', _creatorOpenid: openidA,
      title: '旧足迹', photoUrl: oldImageId,
      footprintNoteA: { author: openidA, text: 'A 便签' }, footprintNoteB: { author: openidB, text: 'B 便签' },
    });
    migrationCloud.tables.timeline.push({
      _id: 'unknown-private-owner', coupleId: space.coupleId, who: 'ta', visibility: 'self', text: '未知作者的私密旧记录',
    });
    const planA = (await request(openidA, 'planEncryptionMigration')).job;
    const planB = (await request(openidB, 'planEncryptionMigration')).job;
    assert.ok(!JSON.stringify(planA).includes('B 便签'));
    assert.ok(!JSON.stringify(planB).includes('旧私密日记'));
    assert.ok(!JSON.stringify(planB).includes('未知作者的私密旧记录'));
    assert.ok(!planA.records.some(row => row.collection === 'course'));
    const profileCopy = planA.records.find(row => row.collection === 'profile');
    assert.strictEqual(profileCopy.data.termStartMomo, undefined);
    assert.strictEqual(profileCopy.data.scheduleMomo, undefined);
    assert.deepStrictEqual(planA.blocked, [{ collection: 'timeline', id: 'unknown-private-owner', reason: 'unavailable-owner' }]);
    assert.ok(planB.records.some(row => row.collection === 'footprintNote' && row.data.text === 'B 便签'));
    assert.strictEqual(planA.mediaRecords, 1);

    let interrupted = false;
    const a = device(openidA, async function (openid, action, data) {
      const result = await request(openid, action, data);
      if (!interrupted && action === 'stageEncryptionMigration') {
        interrupted = true;
        throw new Error('模拟响应丢失');
      }
      return result;
    });
    const b = device(openidB);
    assert.deepStrictEqual(await a.status(), { state: 'enable' });
    assert.deepStrictEqual(await a.register(), { state: 'waiting' });
    const bStatus = await b.register();
    const aStatus = await a.status();
    assert.strictEqual(aStatus.code, bStatus.code);
    await assert.rejects(a.verify('错误核对码'), /核对码不一致/);
    await a.verify(bStatus.code);
    await b.verify(aStatus.code);

    await assert.rejects(a.prepareCopies(), /模拟响应丢失/);
    const resumed = await a.prepareCopies();
    assert.deepStrictEqual(resumed, { count: planA.records.length, written: planA.records.length - 1, blocked: 1, mediaRecords: 1 });
    assert.strictEqual((await a.prepareCopies()).written, 0);
    assert.strictEqual(files.size, 2);
    assert.deepStrictEqual(Buffer.from(files.get(oldImageId)), oldImage);
    const filePair = Array.from(files.entries()).find(entry => entry[0] !== oldImageId);
    const tamperedImage = new Uint8Array(filePair[1].slice(0));
    tamperedImage[tamperedImage.length - 1] ^= 0x01;
    files.set(filePair[0], tamperedImage.buffer);
    await assert.rejects(a.prepareCopies(), /图片密文校验失败/);
    files.set(filePair[0], filePair[1]);
    assert.strictEqual((await b.prepareCopies()).count, planB.records.length);
    assert.deepStrictEqual(await a.reviewCopies(), [
      { count: planA.records.length, total: planA.records.length, blocked: 1 },
      { count: planB.records.length, total: planB.records.length, blocked: 0 },
    ]);
    const stored = migrationCloud.tables.encryptedMigration;
    assert.ok(!JSON.stringify(stored).includes('旧私密日记'));
    assert.ok(!JSON.stringify(stored).includes('B 便签'));
    const privateReadAsB = await request(openidB, 'readEncryptionMigration', {
      generation: planB.generation, collection: 'timeline', id: secret.item._id,
    });
    assert.strictEqual(privateReadAsB.row, null);
    assert.strictEqual((await request(openidA, 'fetchAll', { collection: 'message' })).list[0].text, '旧留言 🌙');
    assert.strictEqual((await request(openidA, 'fetchAll', { collection: 'course' })).list[0].name, '保留原云同步的课程');

    const backup = await a.backup();
    const newA = device(openidA);
    assert.deepStrictEqual(await newA.status(), { state: 'restore' });
    await assert.rejects(device(openidB).restore(backup), /当前配对设备不匹配/);
    const codeParts = backup.split('.');
    const original = codeParts[6];
    codeParts[6] = (original[0] === 'A' ? 'B' : 'A') + original.slice(1);
    await assert.rejects(newA.restore(codeParts.join('.')), /密文校验失败/);
    assert.deepStrictEqual(await newA.restore(backup), { state: 'ready' });
    assert.strictEqual((await newA.prepareCopies()).written, 0);

    const previous = stored.find(row => row.collection === 'message');
    const oldRevision = previous.sourceRevision;
    await request(openidA, 'updateItem', { collection: 'message', id: message.item._id, data: { text: '旧留言已更新' } });
    await assert.rejects(request(openidA, 'stageEncryptionMigration', { generation: planA.generation, record: previous }),
      error => error.code === 'SOURCE_CHANGED');
    assert.strictEqual((await newA.prepareCopies()).written, 1);
    const replacement = migrationCloud.tables.encryptedMigration.find(row => row.collection === 'message');
    assert.strictEqual(replacement._id, previous._id);
    assert.notStrictEqual(replacement.sourceRevision, oldRevision);

    // Only the in-memory environment is switched for the read/write check.
    const doc = migrationCloud.tables.couple.find(row => row._id === space.coupleId);
    doc.encryptionGeneration = planA.generation;
    const aSession = await request(openidA, 'getSession');
    const bSession = await request(openidB, 'getSession');
    assert.strictEqual(aSession.encryptionProtected, true);
    assert.strictEqual(aSession.profile.momoName, undefined);
    await assert.rejects(request(openidA, 'fetchAll', { collection: 'message' }), error => error.code === 'ENCRYPTION_REQUIRED');
    await assert.rejects(request(openidA, 'addItem', { collection: 'message', data: { text: '不应写入的明文' } }),
      error => error.code === 'ENCRYPTION_REQUIRED');
    await assert.rejects(request(openidA, 'mutatePromise', { operation: 'create', data: { title: '不应写入的明文约定' } }),
      error => error.code === 'ENCRYPTION_REQUIRED');
    const liveA = await newA.liveRecords(aSession);
    const liveB = await b.liveRecords(bSession);
    const migrated = (await liveB.list('message'))[0];
    assert.strictEqual(migrated.text, '旧留言已更新');
    assert.strictEqual(migrated.from, 'ta');
    assert.strictEqual(await liveB.read('timeline', secret.item._id), null);
    assert.strictEqual((await liveA.read('timeline', secret.item._id)).text, '旧私密日记');
    const newMessage = await liveA.add('message', { text: '新增的密文留言 🐾' });
    assert.strictEqual((await liveB.read('message', newMessage._id)).text, '新增的密文留言 🐾');
    await assert.rejects(liveB.update('message', newMessage._id, { text: '无权编辑' }), /无权修改/);
    await liveA.update('message', newMessage._id, { text: '编辑后的密文留言' });
    assert.strictEqual((await liveB.read('message', newMessage._id)).text, '编辑后的密文留言');
    await liveA.remove('message', newMessage._id);
    assert.strictEqual(await liveB.read('message', newMessage._id), null);
    const footprint = await liveB.read('timeline', 'legacy-footprint');
    assert.deepStrictEqual(footprint.footprintNotes, { momo: 'B 便签', ta: 'A 便签' });
    assert.notStrictEqual(footprint.photoUrl, oldImageId);
    const openedImages = await liveB.openImages([footprint.photoUrl]);
    assert.ok(openedImages.get(footprint.photoUrl).startsWith('/data/withme-e2ee-render-'));
    await liveB.mutateFootprint('note', footprint._id, { text: 'B 的新便签' });
    const footprintAsA = await liveA.read('timeline', footprint._id);
    assert.deepStrictEqual(footprintAsA.footprintNotes, { momo: 'A 便签', ta: 'B 的新便签' });
    await assert.rejects(liveB.mutateFootprint('delete', footprint._id, { revision: 0 }), /只有创建者/);
    const alias = await liveA.uploadImage('/synthetic-device-image.jpg');
    const addedPhoto = await liveA.add('photo', { name: '加密相片', fileID: alias });
    assert.strictEqual((await liveB.read('photo', addedPhoto._id)).fileID, alias);
    assert.ok((await liveB.openImages([alias])).has(alias));
    await liveB.putFixed('spaceProfile', 'common', { startDate: '2026-02-03' });
    assert.strictEqual((await liveA.read('spaceProfile', 'common')).startDate, '2026-02-03');
    assert.strictEqual((await request(openidA, 'fetchAll', { collection: 'course' })).list[0].name, '保留原云同步的课程');

    const normal = makeClientFor(openidA, migrationCloud, migrationSync.main);
    global.wx.arrayBufferToBase64 = bytes => Buffer.from(bytes).toString('base64');
    global.wx.base64ToArrayBuffer = encoded => Uint8Array.from(Buffer.from(encoded, 'base64')).buffer;
    global.wx.getRandomValues = options => options.success({ randomValues: Uint8Array.from(crypto.randomBytes(options.length)).buffer });
    assert.strictEqual((await normal.store.ensureSession()).encryptionProtected, true);

    // Courses and screenshot import remain available even without restored encryption keys.
    const previousKey = process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = 'test-fake-key';
    migrationSync._setVisionRequester(async function (options) {
      assert.match(options.dataUrl, /^data:image\/png;base64,/);
      return '{"courses":[{"name":"截图导入的课","day":2,"start":3,"end":4,"weeks":"1-16周"}]}';
    });
    try {
      const parsed = await normal.store.parseScheduleImage('tmp/paired-schedule.png', 11);
      const imported = await normal.store.importCourses(parsed.courses, 'append');
      assert.strictEqual(imported.importedCount, 1);
      assert.ok((await normal.store.fetchAll('course')).some(item => item.name === '截图导入的课'));
      assert.ok(migrationCloud.deletedFiles.some(fileId => fileId.includes('/schedule-import/')));
      assert.ok(migrationCloud.tables.course.some(item => item.name === '截图导入的课'));
      assert.ok(!migrationCloud.tables.encryptedMigration.some(row => row.collection === 'course'));
    } finally {
      migrationSync._setVisionRequester(null);
      if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = previousKey;
    }

    await (await normal.store.encryptionSetup()).restore(backup);
    assert.strictEqual((await normal.store.loadProfile()).startDate, '2026-02-03');
    const updated = await normal.store.saveProfile({ momoName: '密文昵称', termStartMomo: '2026-09-14' }, true);
    assert.strictEqual(updated.momoName, '密文昵称');
    assert.strictEqual(updated.termStartMomo, '2026-09-14');
    const profileDoc = migrationCloud.tables.couple.find(row => row._id === space.coupleId);
    assert.notStrictEqual(profileDoc.momoName, '密文昵称');
    assert.strictEqual(profileDoc.termStartMomo, '2026-09-14');
    const fromNormalPage = await normal.store.addItem('message', { text: '正式入口写入密文' });
    assert.strictEqual(fromNormalPage.text, '正式入口写入密文');
    assert.ok((await normal.store.fetchAll('message')).some(item => item._id === fromNormalPage._id));
    assert.ok(!JSON.stringify(migrationCloud.tables).includes('正式入口写入密文'));

    await request(openidB, 'leaveSpace');
    const remaining = await request(openidA, 'getSession');
    assert.strictEqual(remaining.encryptionProtected, true);
    assert.strictEqual(remaining.encryptionGeneration, '');
    await request(openidB, 'joinSpace', { inviteCode: remaining.inviteCode });
    const rejoined = await request(openidB, 'getSession');
    assert.strictEqual(rejoined.encryptionProtected, true);
    assert.strictEqual(rejoined.encryptionGeneration, '');
    await assert.rejects(request(openidB, 'getEncryptionDevices'), error => error.code === 'ENCRYPTION_STATE');
    await assert.rejects(request(openidB, 'listEncryptedRecords', { collection: 'message', generation: planA.generation }),
      error => error.code === 'ENCRYPTION_STATE');
    await assert.rejects(request(openidB, 'fetchAll', { collection: 'message' }), error => error.code === 'ENCRYPTION_REQUIRED');
  });

  await check('核对设备公钥后双向同步加密留言，并可用恢复码打开历史', async function () {
    const messages = require('./e2ee-message/messages.js');
    const testCloud = createInMemoryCloudSdk();
    const sync = loadCoupleSync(testCloud.sdk);
    const env = 'withme-encryption-test';
    const calls = [];
    const textA = '你好，With ME 🌙\n测试留言 %&';
    const textB = '收到 🐾';

    function makeApi(openid) {
      const storage = new Map();
      return {
        cloud: {
          init: function (config) { assert.strictEqual(config.env, env); },
          callFunction: async function (request) {
            assert.strictEqual(request.name, 'coupleSync');
            assert.strictEqual(request.config.env, env);
            calls.push(request);
            testCloud.setOpenid(openid);
            return { result: await sync.main(request.data) };
          },
        },
        arrayBufferToBase64: function (buffer) { return Buffer.from(buffer).toString('base64'); },
        base64ToArrayBuffer: function (value) { return Uint8Array.from(Buffer.from(value, 'base64')).buffer; },
        getRandomValues: function (request) {
          request.success({ randomValues: Uint8Array.from(crypto.randomBytes(request.length)).buffer });
        },
        getStorageSync: function (name) { return storage.get(name); },
        setStorageSync: function (name, value) { storage.set(name, value); },
      };
    }

    function makeDevice(openid, options) {
      return messages.createClient(Object.assign(makeApi(openid), options), env);
    }

    const offlineApi = makeApi('local_device');
    delete offlineApi.cloud;
    await messages.checkDevice(offlineApi);
    assert.throws(function () { messages.createClient({}, clientA.store.DEFAULT_CLOUD_ENV); }, /测试通行码/);
    const sender = makeDevice('encrypted_sender');
    const recipient = makeDevice('encrypted_recipient');
    const space = await sender.createSpace();
    await assert.rejects(sender.publishDevice(space), /完成测试配对/);
    await assert.rejects(sender.sendMessage(space, '', textA), /完成测试配对/);

    const joined = await recipient.joinSpace(space.inviteCode);
    assert.strictEqual(recipient.loadKey(joined), '');
    await assert.rejects(recipient.recoverKey(joined, space.inviteCode), /恢复码格式无效/);
    const paired = await sender.getSession();
    assert.deepStrictEqual(await sender.getPairing(paired), { status: 'start' });
    await sender.publishDevice(paired);
    await sender.publishDevice(paired);
    assert.deepStrictEqual(await sender.getPairing(paired), { status: 'waiting' });
    await recipient.publishDevice(joined);
    const senderCheck = await sender.getPairing(paired);
    const recipientCheck = await recipient.getPairing(joined);
    assert.deepStrictEqual(senderCheck, recipientCheck);
    assert.match(senderCheck.code, /^[0-9a-f]{64}$/);
    assert.strictEqual(sender.loadKey(paired), '');
    assert.strictEqual(recipient.loadKey(joined), '');
    await assert.rejects(sender.confirmDevice(paired, '123456'), /核对码不一致/);

    const offers = testCloud.tables.message.filter(function (item) { return item.keyOffer; });
    assert.strictEqual(offers.length, 2);
    const peerOffer = offers[1].keyOffer;
    const realPeerKey = peerOffer.publicKey;
    const replacement = crypto.generateKeyPairSync('x25519').publicKey.export({ type: 'spki', format: 'der' });
    peerOffer.publicKey = replacement.subarray(-32).toString('base64');
    await assert.rejects(sender.confirmDevice(paired, recipientCheck.code), /核对码不一致/);
    peerOffer.publicKey = Buffer.alloc(32).toString('base64');
    const invalidCheck = await sender.getPairing(paired);
    await assert.rejects(sender.confirmDevice(paired, invalidCheck.code), /设备公钥无效/);
    assert.strictEqual(sender.loadKey(paired), '');
    peerOffer.publicKey = realPeerKey;

    const key = await sender.confirmDevice(paired, recipientCheck.code);
    const groupedCode = senderCheck.code.match(/.{4}/g).join(' ').toUpperCase();
    assert.strictEqual(await recipient.confirmDevice(joined, groupedCode), key);
    assert.strictEqual(recipient.loadKey(joined), key);
    const saved = await sender.sendMessage(paired, key, textA);
    const reply = await recipient.sendMessage(joined, key, textB);
    assert.notStrictEqual(saved.encrypted.nonce, reply.encrypted.nonce);
    assert.strictEqual(saved.text, undefined);
    const stored = testCloud.tables.message.find(function (item) { return item._id === saved._id; });
    assert.deepStrictEqual(stored.encrypted, saved.encrypted);
    assert.strictEqual(stored.text, undefined);
    const writes = calls.filter(function (call) { return call.data.action === 'addItem'; });
    assert.deepStrictEqual(writes.map(function (call) { return Object.keys(call.data.data); }), [
      ['keyOffer'], ['keyOffer'], ['encrypted'], ['encrypted'],
    ]);
    writes.slice(0, 2).forEach(function (call) {
      assert.deepStrictEqual(Object.keys(call.data.data.keyOffer), ['version', 'publicKey']);
    });
    [textA, textB, key].forEach(function (value) {
      assert.ok(!JSON.stringify(calls).includes(value));
      assert.ok(!JSON.stringify(testCloud.tables.message).includes(value));
    });
    const fromA = (await recipient.readMessages(joined, key)).find(function (item) { return item.id === saved._id; });
    const fromB = (await sender.readMessages(paired, key)).find(function (item) { return item.id === reply._id; });
    assert.strictEqual(fromA.text, textA);
    assert.strictEqual(fromB.text, textB);
    assert.strictEqual(fromA.mine, false);
    assert.strictEqual(fromB.mine, false);

    const restored = makeDevice('encrypted_recipient');
    const restoredSession = await restored.getSession();
    assert.strictEqual(restored.loadKey(restoredSession), '');
    assert.deepStrictEqual(await restored.getPairing(restoredSession), { status: 'recover' });
    await assert.rejects(restored.publishDevice(restoredSession), /导入恢复码/);
    const wrongKey = crypto.randomBytes(32).toString('base64');
    const unreadable = await restored.readMessages(restoredSession, wrongKey);
    assert.strictEqual(unreadable.length, 2);
    assert.ok(unreadable.every(function (item) { return item.unreadable; }));
    await assert.rejects(restored.recoverKey(restoredSession, wrongKey), /无法解密历史留言/);
    assert.strictEqual(restored.loadKey(restoredSession), '');
    await restored.recoverKey(restoredSession, key);
    const history = await restored.readMessages(restoredSession, restored.loadKey(restoredSession));
    assert.deepStrictEqual(history.map(function (item) { return item.text; }).sort(), [textA, textB].sort());

    const outsider = makeDevice('encrypted_outsider');
    const otherSpace = await outsider.createSpace();
    await outsider.recoverKey(otherSpace, key);
    assert.deepStrictEqual(await outsider.readMessages(otherSpace, key), []);
    testCloud.tables.message.push(Object.assign({}, stored, { _id: 'copied', coupleId: otherSpace.coupleId }));
    assert.deepStrictEqual(await outsider.readMessages(otherSpace, key), [{ id: 'copied', unreadable: true }]);

    const ciphertext = stored.encrypted.ciphertext;
    stored.encrypted.ciphertext = (ciphertext[0] === 'A' ? 'B' : 'A') + ciphertext.slice(1);
    const tampered = (await recipient.readMessages(joined, key)).find(function (item) { return item.id === saved._id; });
    assert.deepStrictEqual(tampered, { id: saved._id, unreadable: true });

    const noRandom = makeDevice('encrypted_sender', { getRandomValues: undefined });
    const callCount = calls.length;
    await assert.rejects(noRandom.sendMessage(paired, key, textA), /不支持安全随机数/);
    assert.strictEqual(calls.length, callCount);
  });

  await check('足迹并发创建、共享手帐排版、双方独立正文与原子冲突控制', async function () {
    function write(member, operation, id, data) {
      cloudEnv.setOpenid('openid_' + member);
      return coupleSync.main({ action: 'mutateFootprint', operation, id, data });
    }
    const photo1 = await clientA.images.save('tmp/fp1.jpg', 'timeline/footprint-1.jpg');
    const photo2 = await clientA.images.save('tmp/fp2.jpg', 'timeline/footprint-2.jpg');
    const initialJournal = {
      version: 2,
      paperId: 'mist-blue',
      textOffset: 75,
      head: { size: 16, paperId: 'clear' },
      tail: { size: 0, paperId: 'same' },
      left: { size: 0, paperId: 'same' },
      right: { size: 0, paperId: 'same' },
      layers: [{ key: 's1', stickerId: 'flower-kitten', x: 75, y: 40, size: 28, rotation: 15 }],
    };
    const details = {
      place: '南京',
      date: '2026-11-10',
      requestId: 'sample001',
      text: '出发',
      fontId: 'cute',
      mood: 'happy',
      pinnedAt: 1000,
      templateId: 'envelope',
      align: 'center',
      stickerId: 'flower-kitten',
      stickerSide: 'right',
      journal: initialJournal,
      photos: [{ url: photo1, x: 30, y: 70 }, { url: photo2, x: 50, y: 50 }],
    };
    const creates = await Promise.all([write('A', 'create', '', details), write('A', 'create', '', details)]);
    const id = creates[0].item._id;
    assert.equal(creates[1].item._id, id);
    assert.equal(creates[0].item.photos.length, 2);
    assert.equal(creates[0].item.mood, 'happy');
    assert.equal(creates[0].item.pinnedAt, 1000);
    assert.equal(creates[0].item.templateId, 'envelope');
    assert.equal(creates[0].item.align, 'center');
    assert.equal(creates[0].item.journal.paperId, 'mist-blue');
    assert.equal(creates[0].item.journal.layers.length, 1);
    assert.deepEqual(creates[0].item.footprintFonts, { momo: 'cute', ta: '' });

    // 双方并发只改各自正文与字体，无需版本号且互不覆盖
    const results = await Promise.all([
      write('A', 'note', id, { text: '桥边', fontId: 'handwrite' }),
      write('B', 'note', id, { text: '河岸', fontId: 'serif' }),
    ]);
    assert.ok(results.every(result => result.ok));

    // B 同步修改共享手帐样式 + 自己文字 (includeNote: true)，A 的文字与字体保持完整；旧 revision 被拦截
    const nextJournal = Object.assign({}, initialJournal, {
      paperId: 'sage',
      layers: [{ key: 's1', stickerId: 'flower-kitten', x: 24, y: 40, size: 28, rotation: 0 }],
    });
    const changed = {
      ...details,
      revision: 0,
      place: '秦淮河',
      mood: 'calm',
      pinnedAt: 2000,
      templateId: 'custom',
      align: 'left',
      stickerId: 'flower-kitten',
      stickerSide: 'left',
      journal: nextJournal,
      photos: [{ url: photo2, x: 40, y: 60 }],
      includeNote: true,
      text: '夜游秦淮',
      fontId: 'cute',
    };
    const editRes = await write('B', 'details', id, changed);
    assert.ok(editRes.ok);
    assert.equal(editRes.footprintRevision, 1);
    assert.deepEqual(editRes.retiredPhotos, [photo1]);
    assert.equal((await write('A', 'details', id, changed)).code, 'FOOTPRINT_CONFLICT');
    assert.equal((await write('C', 'note', id, { text: '其他空间' })).ok, false);

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const b = await clientB.store.loadTimelineRecord(id);
    assert.deepEqual(b.footprintNotes, { momo: '夜游秦淮', ta: '桥边' });
    assert.deepEqual(b.footprintFonts, { momo: 'cute', ta: 'handwrite' });
    assert.equal(b.title, '秦淮河');
    assert.equal(b.mood, 'calm');
    assert.equal(b.pinnedAt, 2000);
    assert.equal(b.templateId, 'custom');
    assert.equal(b.align, 'left');
    assert.equal(b.journal.paperId, 'sage');
    assert.deepEqual(b.photos, [{ url: photo2, x: 40, y: 60 }]);
    assert.equal(b.canDeleteFootprint, false);
    assert.equal((await write('B', 'delete', id, { revision: 1 })).ok, false);
    const delRes = await write('A', 'delete', id, { revision: 1 });
    assert.ok(delRes.ok);
    assert.deepEqual(delRes.retiredPhotos, [photo2]);
    assert.equal(await clientB.store.loadTimelineRecord(id), null);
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

  await check('相册照片由云函数为配对双方签名，另一对情侣和其他用途的文件不能换链', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const datePath = 'couple-photos/2026-11-20/';
    const photoId = await clientA.images.save('tmp/p.jpg', datePath + 'photo.jpg');
    await clientA.store.addItem('photo', { fileID: photoId });
    assert.ok((await clientA.store.getAlbumPhotoUrls([photoId])).has(photoId));

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const photos = await clientB.store.fetchAll('photo');
    assert.strictEqual(photos[0].fileID, photoId);
    const photoDir = photoId.slice(0, photoId.lastIndexOf('/') + 1);
    const missing = photoDir + 'missing.jpg';
    const privatePhoto = photoId.replace('/couple-photos/', '/timeline/');
    const traversal = photoDir + '../../timeline/private.jpg';
    const urls = await clientB.store.getAlbumPhotoUrls([photoId, photoId, missing, privatePhoto, traversal, 'saved/p.jpg']);
    assert.strictEqual(urls.size, 1);
    assert.ok(urls.get(photoId).startsWith('https://'));
    assert.deepStrictEqual(cloudEnv.photoUrlRequests[1], [photoId, missing]);
    assert.strictEqual(cloudEnv.tables.photo[0].fileID, photoId);

    const many = Array.from({ length: 51 }, function (_, i) { return photoDir + i + '.jpg'; });
    assert.strictEqual((await clientB.store.getAlbumPhotoUrls(many)).size, 51);
    assert.deepStrictEqual(cloudEnv.photoUrlRequests.slice(2).map(function (ids) { return ids.length; }), [50, 1]);

    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    await clientC.store.ensureSession();
    assert.strictEqual((await clientC.store.getAlbumPhotoUrls([photoId])).size, 0);
    assert.strictEqual(cloudEnv.photoUrlRequests.length, 4);
  });

  await check('性别、外观和课表可分别修改，A / B 两个人各自保存', async function () {
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const profB0 = await clientB.store.loadProfile();
    // 未自定义课表前，B 自己的课表(蓝方/momo)不能误用 A 的 11 节预设
    assert.strictEqual(profB0.scheduleMomo.length, 10);
    assert.strictEqual(profB0.scheduleTa.length, 11);

    // A 设女生、樱花信笺和自定义 8 节课
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const profA1 = await clientA.store.loadProfile();
    profA1.momoGender = 'female';
    profA1.momoTheme = 'rose';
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
    for (const key of ['press', 'comic', 'fridge', 'village']) {
      const saved = await clientA.store.saveProfile({ momoSkin: key }, true);
      assert.strictEqual(saved.momoSkin, key);
      assert.strictEqual(saved.momoTheme, 'rose');
    }

    // B 设男生、作业本绿和自定义 6 节课
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const profB1 = await clientB.store.loadProfile();
    assert.strictEqual(profB1.taGender, 'female');
    assert.strictEqual(profB1.taTheme, 'rose');
    assert.strictEqual(profB1.momoSkin, 'stickers');
    assert.strictEqual(profB1.scheduleTa.length, 8);

    profB1.momoGender = 'male';
    profB1.momoTheme = 'matcha';
    profB1.scheduleMomo = [
      { start: 500, end: 545 },
      { start: 555, end: 600 },
      { start: 840, end: 885 },
      { start: 895, end: 940 },
      { start: 1140, end: 1185 },
      { start: 1195, end: 1240 },
    ];
    await clientB.store.saveProfile(profB1);
    const savedB = await clientB.store.saveProfile({ momoSkin: 'comic' }, true);
    assert.strictEqual(savedB.momoSkin, 'comic');
    assert.strictEqual(savedB.momoTheme, 'matcha');
    const invalid = await clientB.store.saveProfile({ momoSkin: 'matcha' }, true);
    assert.strictEqual(invalid.momoSkin, 'comic');
    const retired = await clientB.store.saveProfile({ momoSkin: 'notebook' }, true);
    assert.strictEqual(retired.momoSkin, 'stickers');
    assert.strictEqual(retired.momoTheme, 'matcha');

    // 刷新后确认双方各自的性别、皮肤和课表。
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const profA2 = await clientA.store.loadProfile();
    assert.strictEqual(profA2.momoGender, 'female');
    assert.strictEqual(profA2.momoTheme, 'rose');
    assert.strictEqual(profA2.momoSkin, 'village');
    assert.strictEqual(profA2.scheduleMomo.length, 8);
    assert.strictEqual(profA2.taGender, 'male');
    assert.strictEqual(profA2.taTheme, 'matcha');
    assert.strictEqual(profA2.scheduleTa.length, 6);
  });

  await check('解除配对后旧匹配码作废且隔离前任隐私，本人用新码重入仍可见自己记录', async function () {
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const bPrivate = await clientB.store.addItem('timeline', {
      who: 'momo',
      title: 'B的私密日记',
      visibility: 'self',
    });
    const bScheduled = await clientB.store.addItem('timeline', {
      who: 'momo',
      title: 'B的定时信',
      visibleAt: Date.now() + 60000,
    });

    await clientB.store.leaveSpace();
    const sB = await clientB.store.ensureSession(true);
    assert.strictEqual(sB.paired, false);

    // 旧匹配码已作废，原伴侣无法直接凭旧码回到原空间
    await assert.rejects(clientB.store.joinSpace(couple1Code), /匹配码不存在/);

    // A 依然在原空间里，收到新匹配码，数据完好，且 B 的个人资料已清空
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const sA = await clientA.store.ensureSession(true);
    assert.strictEqual(sA.paired, true);
    assert.strictEqual(sA.partnerJoined, false);
    assert.ok(sA.inviteCode && sA.inviteCode !== couple1Code);
    assert.strictEqual((await clientA.store.fetchAll('timeline')).length, 2);
    const profA = await clientA.store.loadProfile();
    assert.strictEqual(profA.taName, 'Ta');
    assert.strictEqual(profA.taBio, '');
    assert.strictEqual(profA.taAvatar, '');
    assert.strictEqual(profA.taGender, '');
    assert.strictEqual(profA.statusTa.kind, 'idle');
    assert.strictEqual(profA.scheduleTa.length, 10);

    // 新用户 E 顶替空槽位后，继承不到前任 B 的资料/皮肤，也读写不了 B 的私密/定时/课程/留言记录
    const clientE = makeClientFor('openid_E', cloudEnv, coupleSync.main);
    await clientE.store.joinSpace(sA.inviteCode);
    const profE = await clientE.store.loadProfile();
    assert.strictEqual(profE.momoName, '我');
    assert.strictEqual(profE.momoSkin, 'stickers');
    assert.strictEqual(profE.momoGender, '');
    const eTimeline = await clientE.store.fetchAll('timeline');
    assert.strictEqual(eTimeline.some(function (it) { return it._id === bPrivate._id || it._id === bScheduled._id; }), false);
    assert.strictEqual(await clientE.store.loadTimelineRecord(bPrivate._id), null);
    assert.strictEqual(await clientE.store.loadTimelineRecord(bScheduled._id), null);
    await assert.rejects(clientE.store.updateItem('timeline', bPrivate._id, { title: '篡改' }), /只能修改自己的记录/);
    await assert.rejects(clientE.store.removeItem('timeline', bPrivate._id), /只能删除自己的记录/);

    const aCourses = await clientA.store.fetchAll('course');
    const aMsgs = await clientA.store.fetchAll('message');
    await assert.rejects(clientE.store.removeItem('course', aCourses[0]._id), /只能删除自己的记录/);
    await assert.rejects(clientE.store.removeItem('message', aMsgs[0]._id), /只能删除自己的记录/);

    // E 退出后刷新匹配码，原伴侣 B 用最新匹配码重新加入仍可读回自己的私密记录
    await clientE.store.leaveSpace();
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const sA2 = await clientA.store.ensureSession(true);
    assert.ok(sA2.inviteCode && sA2.inviteCode !== sA.inviteCode);

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const rejoined = await clientB.store.joinSpace(sA2.inviteCode);
    assert.strictEqual(rejoined.coupleId, couple1Id);
    assert.strictEqual(rejoined.partnerJoined, true);
    assert.strictEqual((await clientB.store.loadTimelineRecord(bPrivate._id))._id, bPrivate._id);
  });

  await check('删除文件严格校验路径穿越与目录白名单', async function () {
    const beforeCount = cloudEnv.deletedFiles.length;
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();

    const traversal = 'cloud://cloud1-d8gqi5is99e70295c/couples/' + couple1Id + '/../other/avatars/x.jpg';
    const fontFile = 'cloud://cloud1-d8gqi5is99e70295c/fonts/cute.woff2';
    const arbitrary = 'cloud://cloud1-d8gqi5is99e70295c/other/x.jpg';
    const validAvatar = 'cloud://cloud1-d8gqi5is99e70295c/couples/' + couple1Id + '/avatars/me-123.jpg';
    const validPhoto = 'cloud://cloud1-d8gqi5is99e70295c/couples/' + couple1Id + '/couple-photos/2026-11-22/abc.jpg';

    await clientA.store.deleteCloudFiles([traversal, fontFile, arbitrary, validAvatar, validPhoto]);
    const newlyDeleted = cloudEnv.deletedFiles.slice(beforeCount);
    assert.deepStrictEqual(newlyDeleted, [validAvatar, validPhoto]);
  });

  await check('getMediaUrls 为同空间双方签名头像/日子/相册/可见时光，拦截私密与跨情侣注入', async function () {
    const reqBefore = cloudEnv.photoUrlRequests.length;
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();

    const avatarA = await clientA.images.save('tmp/av.jpg', 'avatars/me-av1.jpg');
    await clientA.store.saveProfile({ momoAvatar: avatarA }, true);
    const milestoneBg = await clientA.images.save('tmp/ms.jpg', 'milestone/123-ms.jpg');
    await clientA.store.addItem('milestone', { title: '纪念', date: '2026-11-22', bgImage: milestoneBg });
    const albumPhoto = await clientA.images.save('tmp/al.jpg', 'couple-photos/2026-11-22/al1.jpg');
    await clientA.store.addItem('photo', { fileID: albumPhoto });

    const tlPub = await clientA.images.save('tmp/tp.jpg', 'timeline/1-pub.jpg');
    const tlPriv = await clientA.images.save('tmp/tv.jpg', 'timeline/2-priv.jpg');
    const tlSched = await clientA.images.save('tmp/ts.jpg', 'timeline/3-sched.jpg');
    await clientA.store.addItem('timeline', { who: 'momo', title: '公开图', photoUrl: tlPub, photos: [{ url: tlPub, x: 50, y: 50 }] });
    await clientA.store.addItem('timeline', { who: 'momo', title: '私密图', visibility: 'self', photoUrl: tlPriv, photos: [{ url: tlPriv, x: 50, y: 50 }] });
    await clientA.store.addItem('timeline', { who: 'momo', title: '定时图', visibleAt: Date.now() + 60000, photoUrl: tlSched, photos: [{ url: tlSched, x: 50, y: 50 }] });

    const allFiles = [avatarA, milestoneBg, albumPhoto, tlPub, tlPriv, tlSched];
    const urlsA = await clientA.store.getMediaUrls(allFiles);
    assert.strictEqual(urlsA.size, 6);
    assert.strictEqual(cloudEnv.photoUrlRequests.length, reqBefore + 1);
    // 命中本地缓存，不再请求云函数
    const urlsACached = await clientA.store.getMediaUrls(allFiles);
    assert.strictEqual(urlsACached.size, 6);
    assert.strictEqual(cloudEnv.photoUrlRequests.length, reqBefore + 1);

    // 伴侣 B 可拿头像/日子/相册/公开时光图，但拿不到私密和未到时间的时光图
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const urlsB = await clientB.store.getMediaUrls(allFiles.concat(['cloud://cloud1-d8gqi5is99e70295c/fonts/cute.woff2']));
    assert.strictEqual(urlsB.size, 4);
    assert.ok(urlsB.has(avatarA) && urlsB.has(milestoneBg) && urlsB.has(albumPhoto) && urlsB.has(tlPub));
    assert.strictEqual(urlsB.has(tlPriv), false);
    assert.strictEqual(urlsB.has(tlSched), false);

    // 另一对情侣 C 即使把情侣 1 的 fileID 写入自己的资料或时光，也无法换链
    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    await clientC.store.ensureSession();
    await clientC.store.saveProfile({ momoAvatar: avatarA }, true);
    await clientC.store.addItem('timeline', { who: 'momo', title: '偷图', photoUrl: tlPub, photos: [{ url: tlPub, x: 50, y: 50 }] });
    const urlsC = await clientC.store.getMediaUrls(allFiles);
    assert.strictEqual(urlsC.size, 0);
  });

  await check('防伪造伴侣身份写入记录与状态历史，且返回记录剥离 _openid / _creatorOpenid', async function () {
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const forgedTl = await clientB.store.addItem('timeline', { who: 'ta', title: '防伪造' });
    assert.strictEqual(forgedTl.who, 'momo');
    assert.strictEqual(forgedTl._creatorOpenid, undefined);
    assert.strictEqual(forgedTl._openid, undefined);

    const forgedCourse = await clientB.store.addItem('course', { who: 'ta', name: '伪造课', day: 2, start: 1, end: 2 });
    assert.strictEqual(forgedCourse.who, 'momo');
    assert.strictEqual(forgedCourse._creatorOpenid, undefined);

    await clientB.store.updateItem('timeline', forgedTl._id, { who: 'ta', title: '改后标题' });
    await clientB.store.saveProfile({ statusHistory: [{ who: 'ta', kind: 'sleep', text: '伪造睡觉', at: 987654 }] }, true);

    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const aRead = await clientA.store.loadTimelineRecord(forgedTl._id);
    assert.strictEqual(aRead.who, 'ta');
    assert.strictEqual(aRead._creatorOpenid, undefined);
    const profA = await clientA.store.loadProfile();
    assert.strictEqual(
      profA.statusHistory.some(function (h) { return h.at === 987654; }),
      false
    );
  });

  await check('同机多空间 message_seen_at 按 coupleId 隔离并在退出空间时清理', async function () {
    const sharedStorage = {};
    function makeSameDeviceClient(openid) {
      global.wx = {
        getStorageSync: function (k) { return sharedStorage[k] === undefined ? '' : sharedStorage[k]; },
        setStorageSync: function (k, v) { sharedStorage[k] = JSON.parse(JSON.stringify(v)); },
        removeStorageSync: function (k) { delete sharedStorage[k]; },
        cloud: {
          init: function () {},
          callFunction: async function (opts) {
            cloudEnv.setOpenid(openid);
            return { result: await coupleSync.main(opts.data || {}) };
          },
        },
      };
      delete require.cache[require.resolve('../utils/store.js')];
      const store = require('../utils/store.js');
      store.initCloud(store.DEFAULT_CLOUD_ENV);
      return store;
    }

    const s1Store = makeSameDeviceClient('openid_dev1');
    const sp1 = await s1Store.createSpace();
    s1Store.setMessageSeenAt(5000);
    assert.strictEqual(s1Store.getMessageSeenAt(), 5000);
    assert.strictEqual(sharedStorage['message_seen_at_' + sp1.coupleId], 5000);
    await s1Store.leaveSpace();
    assert.strictEqual(sharedStorage['message_seen_at_' + sp1.coupleId], undefined);

    const s2Store = makeSameDeviceClient('openid_dev2');
    const sp2 = await s2Store.createSpace();
    assert.strictEqual(s2Store.getMessageSeenAt(), 0);
    s2Store.setMessageSeenAt(8000);
    assert.strictEqual(sharedStorage['message_seen_at_' + sp2.coupleId], 8000);
    await s2Store.leaveSpace();
  });

  await check('单人空空间退出与加入新空间清理残留记录，且单人退出弹窗只需一次确认', async function () {
    const f1 = makeClientFor('openid_solo1', cloudEnv, coupleSync.main);
    const spSolo1 = await f1.store.createSpace();
    await f1.store.addItem('timeline', { who: 'momo', title: '单人日记' });
    await f1.store.addItem('milestone', { title: '单人日子', date: '2026-11-22' });
    assert.strictEqual(cloudEnv.tables.timeline.some(function (d) { return d.coupleId === spSolo1.coupleId; }), true);
    await f1.store.leaveSpace();
    assert.strictEqual(cloudEnv.tables.couple.some(function (d) { return d._id === spSolo1.coupleId; }), false);
    assert.strictEqual(cloudEnv.tables.timeline.some(function (d) { return d.coupleId === spSolo1.coupleId; }), false);
    assert.strictEqual(cloudEnv.tables.milestone.some(function (d) { return d.coupleId === spSolo1.coupleId; }), false);

    // 单人空间直接输入他人匹配码加入时，旧单人空间及数据一并清理
    const host = makeClientFor('openid_host', cloudEnv, coupleSync.main);
    const hostSpace = await host.store.createSpace();
    const f2 = makeClientFor('openid_solo2', cloudEnv, coupleSync.main);
    const spSolo2 = await f2.store.createSpace();
    await f2.store.addItem('timeline', { who: 'momo', title: '将被清理的草稿' });
    await f2.store.joinSpace(hostSpace.inviteCode);
    assert.strictEqual(cloudEnv.tables.couple.some(function (d) { return d._id === spSolo2.coupleId; }), false);
    assert.strictEqual(cloudEnv.tables.timeline.some(function (d) { return d.coupleId === spSolo2.coupleId; }), false);

    // pair-confirm: 未配对单人退出只弹一次确认，已配对保留二次口令确认
    const modals = [];
    global.wx = {
      showModal: function (opts) {
        modals.push(opts);
        opts.success({ confirm: true, content: opts.editable ? '确定解除配对' : '' });
      },
      showToast: function () {},
    };
    delete require.cache[require.resolve('../utils/pair-confirm.js')];
    const confirmLeaveSpace = require('../utils/pair-confirm.js');

    assert.strictEqual(await confirmLeaveSpace({ partnerJoined: false }), true);
    assert.strictEqual(modals.length, 1);
    assert.strictEqual(Boolean(modals[0].editable), false);

    modals.length = 0;
    assert.strictEqual(await confirmLeaveSpace({ partnerJoined: true }), true);
    assert.strictEqual(modals.length, 2);
    assert.strictEqual(Boolean(modals[1].editable), true);
  });

  await check('共享在途读取，后续读取独立，写入和换空间不会复用旧结果', async function () {
    const actions = [];
    let pause;
    const client = makeClientFor('openid_reads', cloudEnv, async function (event) {
      actions.push(event.action);
      const response = await coupleSync.main(event);
      if (pause && event.action === pause.action) {
        const gate = pause;
        pause = null;
        gate.started.resolve();
        await gate.release.promise;
      }
      return response;
    });
    await client.store.createSpace();
    const record = await client.store.addItem('timeline', { who: 'momo', title: '最初的标题', photos: [{ x: 20 }] });
    actions.length = 0;

    const [left, right, first, second] = await Promise.all([
      client.store.loadProfile(), client.store.loadProfile(),
      client.store.fetchAll('timeline'), client.store.fetchAll('timeline'),
    ]);
    assert.strictEqual(actions.filter((action) => action === 'loadProfile').length, 1);
    assert.strictEqual(actions.filter((action) => action === 'fetchAll').length, 1);
    left.statusMomo.kind = 'study';
    first[0].photos[0].x = 90;
    assert.strictEqual(right.statusMomo.kind, 'idle');
    assert.strictEqual(client.store.getSession().profile.statusMomo.kind, 'idle');
    assert.strictEqual(second[0].photos[0].x, 20);
    await client.store.fetchAll('timeline');
    assert.strictEqual(actions.filter((action) => action === 'fetchAll').length, 2);

    const writeGate = { action: 'fetchAll', started: deferred(), release: deferred() };
    pause = writeGate;
    const reading = client.store.fetchAll('timeline');
    await writeGate.started.promise;
    await client.store.updateItem('timeline', record._id, { title: '写入后的标题' });
    writeGate.release.resolve();
    assert.strictEqual((await reading)[0].title, '写入后的标题');

    const profileGate = { action: 'loadProfile', started: deferred(), release: deferred() };
    pause = profileGate;
    const oldProfile = client.store.loadProfile();
    await profileGate.started.promise;
    await client.store.saveProfile({ momoName: '新昵称' }, true);
    profileGate.release.resolve();
    assert.strictEqual((await oldProfile).momoName, '新昵称');
    assert.strictEqual(client.store.getSession().profile.momoName, '新昵称');

    const spaceGate = { action: 'fetchAll', started: deferred(), release: deferred() };
    pause = spaceGate;
    const oldRead = client.store.fetchAll('timeline');
    const rejected = assert.rejects(oldRead, { code: 'SPACE_CHANGED' });
    await spaceGate.started.promise;
    await client.store.leaveSpace();
    await client.store.createSpace();
    assert.deepStrictEqual(await client.store.fetchAll('timeline'), []);
    spaceGate.release.resolve();
    await rejected;
  });

  await check('状态写入只传状态和新增历史，清除保留历史与其他资料', async function () {
    const requests = [];
    const client = makeClientFor('openid_status_write', cloudEnv, function (event) {
      requests.push(event);
      return coupleSync.main(event);
    });
    await client.store.createSpace();
    await client.store.saveProfile({ momoName: '当前昵称', momoSkin: 'comic' }, true);
    requests.length = 0;

    const clock = Date.now;
    let now = clock();
    let updated;
    let cleared;
    Date.now = () => now++;
    try {
      await client.store.saveMyStatus({ kind: 'study' }, '看书');
      updated = await client.store.saveMyStatus({ kind: 'eat' });
      cleared = await client.store.saveMyStatus(null);
    } finally {
      Date.now = clock;
    }
    assert.deepStrictEqual(requests.map((event) => event.action), Array(3).fill('saveProfile'));
    assert.deepStrictEqual(Object.keys(requests[0].profile).sort(), ['_updatedAt', 'statusHistory', 'statusMomo']);
    assert.deepStrictEqual(Object.keys(requests[2].profile).sort(), ['_updatedAt', 'statusMomo']);
    assert.strictEqual(requests[1].profile.statusHistory.length, 1);
    assert.strictEqual(updated.statusMomo.kind, 'eat');
    assert.strictEqual(cleared.statusMomo.kind, 'idle');
    assert.deepStrictEqual(cleared.statusHistory.map((entry) => entry.kind), ['study', 'eat']);
    assert.strictEqual(cleared.momoName, '当前昵称');
    assert.strictEqual(cleared.momoSkin, 'comic');
  });

  await check('信笺按 ID 读取，遵守私密、定时与空间隔离，旧云函数仅探测一次', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    const scheduled = await clientA.store.addItem('timeline', { who: 'momo', visibleAt: Date.now() + 60000 });
    const shared = await clientA.store.addItem('timeline', { who: 'momo', visibleAt: Date.now() - 60000 });
    assert.strictEqual((await clientA.store.loadTimelineRecord(aTimelineId))._id, aTimelineId);
    assert.strictEqual((await clientA.store.loadTimelineRecord(scheduled._id))._id, scheduled._id);

    const actions = [];
    clientB = makeClientFor('openid_B', cloudEnv, function (event) {
      actions.push(event.action);
      return coupleSync.main(event);
    });
    assert.strictEqual((await clientB.store.loadTimelineRecord(shared._id)).who, 'ta');
    assert.strictEqual(await clientB.store.loadTimelineRecord(aTimelineId), null);
    assert.strictEqual(await clientB.store.loadTimelineRecord(scheduled._id), null);
    assert.strictEqual(await clientB.store.loadTimelineRecord('missing'), null);
    assert.strictEqual(actions.includes('fetchAll'), false);

    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    assert.strictEqual(await clientC.store.loadTimelineRecord(shared._id), null);

    actions.length = 0;
    clientB = makeClientFor('openid_B', cloudEnv, function (event) {
      actions.push(event.action);
      if (event.action === 'loadTimelineRecord') return { ok: false, code: 'UNKNOWN_ACTION' };
      return coupleSync.main(event);
    });
    assert.strictEqual((await clientB.store.loadTimelineRecord(shared._id))._id, shared._id);
    assert.strictEqual(await clientB.store.loadTimelineRecord(scheduled._id), null);
    assert.strictEqual(actions.filter((action) => action === 'loadTimelineRecord').length, 1);
    assert.strictEqual(actions.filter((action) => action === 'fetchAll').length, 2);
  });

  await check('客户端足迹多图变更与删除自动清理废弃云文件', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const fp1 = await clientA.images.save('tmp/clean1.jpg', 'timeline/footprint-clean-1.jpg');
    const fp2 = await clientA.images.save('tmp/clean2.jpg', 'timeline/footprint-clean-2.jpg');
    const beforeDeleted = cloudEnv.deletedFiles.length;
    const created = await clientA.store.mutateFootprint('create', '', {
      place: '苏州',
      date: '2026-11-18',
      requestId: 'clean001',
      photos: [{ url: fp1, x: 50, y: 50 }, { url: fp2, x: 50, y: 50 }],
    });
    const updated = await clientA.store.mutateFootprint('details', created.item._id, {
      place: '苏州',
      date: '2026-11-18',
      revision: created.item.footprintRevision,
      photos: [{ url: fp2, x: 50, y: 50 }],
    });
    assert.deepStrictEqual(updated.retiredPhotos, [fp1]);
    await Promise.all(updated.retiredPhotos.map(url => clientA.images.remove(url)));
    assert.strictEqual(cloudEnv.deletedFiles.length, beforeDeleted + 1);
    assert.strictEqual(cloudEnv.deletedFiles[beforeDeleted], fp1);
    const reloaded = await clientA.store.loadTimelineRecord(created.item._id);
    const deleted = await clientA.store.mutateFootprint('delete', created.item._id, {
      revision: reloaded.footprintRevision,
    });
    assert.deepStrictEqual(deleted.retiredPhotos, [fp2]);
    await Promise.all(deleted.retiredPhotos.map(url => clientA.images.remove(url)));
    assert.strictEqual(cloudEnv.deletedFiles.length, beforeDeleted + 2);
    assert.strictEqual(cloudEnv.deletedFiles[beforeDeleted + 1], fp2);
  });

  await check('parseSchedule 校验密钥、隔离截图路径、清洗课程并清理临时截图', async function () {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    try {
      clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
      await clientA.store.ensureSession();
      await assert.rejects(
        clientA.store.parseScheduleImage('tmp/kebiao.png', 11),
        function (err) {
          assert.strictEqual(err.code, 'AI_NOT_CONFIGURED');
          return true;
        }
      );

      process.env.DEEPSEEK_API_KEY = 'test-fake-key';

      clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
      const sessionC = await clientC.store.ensureSession();
      const crossFileID = 'cloud://cloud1-d8gqi5is99e70295c/couples/' + sessionC.coupleId + '/schedule-import/other.png';
      cloudEnv.setFile(crossFileID, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

      cloudEnv.setOpenid('openid_A');
      const crossRes = await coupleSync.main({ action: 'parseSchedule', fileID: crossFileID });
      assert.strictEqual(crossRes.ok, false);
      assert.strictEqual(crossRes.code, 'FORBIDDEN');

      const traversalRes = await coupleSync.main({
        action: 'parseSchedule',
        fileID: 'cloud://cloud1-d8gqi5is99e70295c/couples/' + couple1Id + '/schedule-import/../secrets.png',
      });
      assert.strictEqual(traversalRes.ok, false);
      assert.strictEqual(traversalRes.code, 'FORBIDDEN');

      let capturedDataUrl = '';
      coupleSync._setVisionRequester(async function (opts) {
        capturedDataUrl = opts.dataUrl;
        assert.strictEqual(opts.apiKey, 'test-fake-key');
        return '```json\n{"courses":[{"name":"操作系统","room":"@主楼 302","day":"周三","start":3,"end":4,"weeks":"1-16周"},{"name":"高等数学","room":"教一 101","day":0,"start":1,"end":2,"weeks":"单周"}]}\n```';
      });

      const deletedBefore = cloudEnv.deletedFiles.length;
      clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
      await clientA.store.ensureSession();
      const parsed = await clientA.store.parseScheduleImage('tmp/kebiao.png', 11);
      assert.strictEqual(parsed.ok, true);
      assert.ok(capturedDataUrl.indexOf('data:image/png;base64,') === 0);
      assert.strictEqual(parsed.courses.length, 2);
      assert.strictEqual(parsed.courses[0].name, '高等数学');
      assert.deepStrictEqual(parsed.courses[0].weeks, [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]);
      assert.strictEqual(parsed.courses[1].name, '操作系统');
      assert.strictEqual(parsed.courses[1].room, '主楼 302');
      assert.strictEqual(parsed.courses[1].day, 2);
      assert.strictEqual(parsed.courses[1].weeks.length, 16);
      assert.strictEqual(parsed.courses[1].note, '');
      assert.strictEqual(cloudEnv.deletedFiles.length, deletedBefore + 1);
      assert.ok(cloudEnv.deletedFiles[deletedBefore].indexOf('/schedule-import/') > 0);

      // 识图失败时同样清理临时截图
      coupleSync._setVisionRequester(async function () {
        const err = new Error('识图超时');
        err.code = 'AI_TIMEOUT';
        throw err;
      });
      await assert.rejects(
        clientA.store.parseScheduleImage('tmp/fail.png', 11),
        function (err) {
          assert.strictEqual(err.code, 'AI_TIMEOUT');
          return true;
        }
      );
      assert.strictEqual(cloudEnv.deletedFiles.length, deletedBefore + 2);
    } finally {
      coupleSync._setVisionRequester(null);
      if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = prevKey;
    }
  });

  await check('importCourses 批量替换与追加严格隔离伴侣课表并拦截冲突', async function () {
    // B 先导入自己的课程
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const bImport = await clientB.store.importCourses(
      [{ name: 'B的英语', room: '外语楼 201', day: 0, start: 1, end: 2 }],
      'replace'
    );
    assert.strictEqual(bImport.ok, true);
    assert.strictEqual(bImport.importedCount, 1);

    // A 替换导入自己的课表（包含第1-2节与B同时段），不得删掉 B 的课程
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const aReplace1 = await clientA.store.importCourses(
      [
        { name: 'A的高数', room: '教三 101', day: 0, start: 1, end: 2 },
        { name: 'A的线代', room: '教三 102', day: 1, start: 3, end: 4 },
      ],
      'replace'
    );
    assert.strictEqual(aReplace1.importedCount, 2);

    // A 再次替换导入，只替换 A 自己的旧课，B 的课仍在
    const aReplace2 = await clientA.store.importCourses(
      [{ name: 'A的算法', room: '实验楼 401', day: 2, start: 1, end: 2 }],
      'replace'
    );
    assert.strictEqual(aReplace2.importedCount, 1);
    assert.strictEqual(aReplace2.removedCount, 2);

    const aListAfterReplace = await clientA.store.fetchAll('course');
    assert.strictEqual(aListAfterReplace.filter(c => c.who === 'momo').length, 1);
    assert.strictEqual(aListAfterReplace.find(c => c.who === 'momo').name, 'A的算法');
    assert.strictEqual(aListAfterReplace.filter(c => c.who === 'ta').length, 1);
    assert.strictEqual(aListAfterReplace.find(c => c.who === 'ta').name, 'B的英语');

    // A 追加导入冲突节次被拦截
    await assert.rejects(
      clientA.store.importCourses([{ name: '冲突课', room: '', day: 2, start: 2, end: 3 }], 'append'),
      function (err) {
        assert.strictEqual(err.code, 'COURSE_CONFLICT');
        return true;
      }
    );

    // A 追加导入不冲突节次成功，B 端视角正确反转为 ta / momo
    const aAppend = await clientA.store.importCourses(
      [{ name: 'A的概率论', room: '教二 202', day: 4, start: 5, end: 6 }],
      'append'
    );
    assert.strictEqual(aAppend.importedCount, 1);

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const bList = await clientB.store.fetchAll('course');
    assert.strictEqual(bList.filter(c => c.who === 'momo').length, 1);
    assert.strictEqual(bList.find(c => c.who === 'momo').name, 'B的英语');
    assert.strictEqual(bList.filter(c => c.who === 'ta').length, 2);
  });

  await check('同节次不重叠周次课程可并存导入，交叉周次仍拦截，且双方独立保存开学周一', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const okNonOverlap = await clientA.store.importCourses(
      [
        { name: '上半学期', room: 'A1', day: 0, start: 1, end: 2, weeks: [1, 2, 3, 4, 5, 6, 7, 8] },
        { name: '下半学期', room: 'A2', day: 0, start: 1, end: 2, weeks: [9, 10, 11, 12, 13, 14, 15, 16] },
      ],
      'replace'
    );
    assert.strictEqual(okNonOverlap.importedCount, 2);
    assert.deepStrictEqual(okNonOverlap.items[0].weeks, [1, 2, 3, 4, 5, 6, 7, 8]);

    await assert.rejects(
      clientA.store.importCourses(
        [{ name: '交叉课', room: '', day: 0, start: 1, end: 2, weeks: [8, 9] }],
        'append'
      ),
      function (err) {
        assert.strictEqual(err.code, 'COURSE_CONFLICT');
        return true;
      }
    );

    await clientA.store.saveProfile({ termStartMomo: '2026-09-02' }, true);
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.saveProfile({ termStartMomo: '2026-09-09' }, true);
    const profB = await clientB.store.loadProfile();
    assert.strictEqual(profB.termStartMomo, '2026-09-07');
    assert.strictEqual(profB.termStartTa, '2026-08-31');

    // 独立配对空间验证退出清理 termStart
    const c1 = makeClientFor('openid_W1', cloudEnv, coupleSync.main);
    const sp = await c1.store.createSpace();
    const c2 = makeClientFor('openid_W2', cloudEnv, coupleSync.main);
    await c2.store.joinSpace(sp.inviteCode);
    await c2.store.saveProfile({ termStartMomo: '2026-09-14' }, true);
    await c2.store.leaveSpace();
    const c1After = makeClientFor('openid_W1', cloudEnv, coupleSync.main);
    const p1 = await c1After.store.loadProfile();
    assert.strictEqual(p1.termStartTa, '');
  });

  await check('约定：双人拉钩、合影签名、各自留念、防串台与废弃照片回收', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const created = await clientA.store.mutatePromise('create', '', {
      title: '冬天一起去滑雪',
      note: '去崇礼玩两天',
      pinnedAt: 0,
      createdDate: '2026-11-24',
    });
    assert.strictEqual(created.ok, true);
    assert.strictEqual(created.item.who, 'momo');
    assert.strictEqual(created.item.myAgreed, true);
    assert.strictEqual(created.item.taAgreed, false);
    const promiseId = created.item._id;

    // 通用 CRUD 禁止绕过 mutatePromise
    cloudEnv.setOpenid('openid_A');
    const badAdd = await coupleSync.main({ action: 'addItem', collection: 'promise', data: { title: '非法' } });
    assert.strictEqual(badAdd.ok, false);
    assert.strictEqual(badAdd.code, 'INVALID_ARGS');
    const badUpd = await coupleSync.main({ action: 'updateItem', collection: 'promise', id: promiseId, data: { title: '非法' } });
    assert.strictEqual(badUpd.ok, false);
    assert.strictEqual(badUpd.code, 'INVALID_ARGS');
    const badRem = await coupleSync.main({ action: 'removeItem', collection: 'promise', id: promiseId });
    assert.strictEqual(badRem.ok, false);
    assert.strictEqual(badRem.code, 'INVALID_ARGS');

    // B 视角：who 为 ta、myAgreed 为 false、taAgreed 为 true，且剥离内部字段
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const bList = await clientB.store.fetchAll('promise');
    const bItem = bList.find(function (x) { return x._id === promiseId; });
    assert.ok(bItem);
    assert.strictEqual(bItem.who, 'ta');
    assert.strictEqual(bItem.myAgreed, false);
    assert.strictEqual(bItem.taAgreed, true);
    assert.strictEqual(bItem.agreedA, undefined);
    assert.strictEqual(bItem.agreedB, undefined);
    assert.strictEqual(bItem.doneNoteA, undefined);
    assert.strictEqual(bItem.doneNoteB, undefined);
    assert.strictEqual(bItem._openid, undefined);
    assert.strictEqual(bItem._creatorOpenid, undefined);

    // B 拉钩，再次拉钩保持幂等
    const bAgreed1 = await clientB.store.mutatePromise('agree', promiseId);
    assert.strictEqual(bAgreed1.item.myAgreed, true);
    assert.strictEqual(bAgreed1.item.taAgreed, true);
    const bAgreed2 = await clientB.store.mutatePromise('agree', promiseId);
    assert.strictEqual(bAgreed2.item.myAgreedAt, bAgreed1.item.myAgreedAt);

    // A 兑现并上传 1 张照片 + 留下一句话
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const ski1 = await clientA.images.save('tmp/ski1.jpg', 'promise/ski-1.jpg');
    const fulfilled = await clientA.store.mutatePromise('fulfill', promiseId, {
      doneDate: '2026-11-25',
      donePhoto: ski1,
      myNote: '摔了三跤但超开心',
    });
    assert.strictEqual(fulfilled.item.done, true);
    assert.strictEqual(fulfilled.item.donePhoto, ski1);
    assert.deepStrictEqual(fulfilled.item.doneNotes, { momo: '摔了三跤但超开心', ta: '' });
    const aMedia = await clientA.store.getMediaUrls([ski1]);
    assert.ok(aMedia.get(ski1));

    // B 补写自己的一句话，不覆盖 A 的话，B 也可签名读取照片
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const bNoted = await clientB.store.mutatePromise('note', promiseId, { myNote: '下次冲中级道' });
    assert.deepStrictEqual(bNoted.item.doneNotes, { momo: '下次冲中级道', ta: '摔了三跤但超开心' });
    const bMedia = await clientB.store.getMediaUrls([ski1]);
    assert.ok(bMedia.get(ski1));

    // 第三者情侣 C 读写、签名与删图均被隔离拦截
    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    await clientC.store.ensureSession();
    assert.strictEqual((await clientC.store.fetchAll('promise')).some(function (x) { return x._id === promiseId; }), false);
    assert.strictEqual((await clientC.store.getMediaUrls([ski1])).has(ski1), false);
    await assert.rejects(clientC.store.mutatePromise('agree', promiseId), { code: 'FORBIDDEN' });
    await assert.rejects(clientC.store.mutatePromise('note', promiseId, { myNote: '偷写' }), { code: 'FORBIDDEN' });
    await assert.rejects(clientC.store.mutatePromise('delete', promiseId), { code: 'FORBIDDEN' });
    const deletedBeforeC = cloudEnv.deletedFiles.length;
    await clientC.store.deleteCloudFiles([ski1]);
    assert.strictEqual(cloudEnv.deletedFiles.length, deletedBeforeC);

    // 路径穿越图片路径被拦截
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    await assert.rejects(
      clientA.store.mutatePromise('edit', promiseId, {
        title: '冬天一起去滑雪',
        donePhoto: 'cloud://cloud1-d8gqi5is99e70295c/couples/' + couple1Id + '/promise/../hack.jpg',
      }),
      { code: 'INVALID_ARGS' }
    );

    // A 替换照片并返回 retiredPhoto，通过 deleteFiles 清理旧图
    const ski2 = await clientA.images.save('tmp/ski2.jpg', 'promise/ski-2.jpg');
    const replaced = await clientA.store.mutatePromise('edit', promiseId, {
      title: '冬天一起去滑雪',
      note: '去崇礼玩两天',
      pinnedAt: 100,
      doneDate: '2026-11-25',
      donePhoto: ski2,
      myNote: '摔了三跤但超开心',
    });
    assert.strictEqual(replaced.retiredPhoto, ski1);
    const deletedBeforeA = cloudEnv.deletedFiles.length;
    await clientA.images.remove(replaced.retiredPhoto);
    assert.strictEqual(cloudEnv.deletedFiles.length, deletedBeforeA + 1);
    assert.strictEqual(cloudEnv.deletedFiles[deletedBeforeA], ski1);

    // B 恢复待兑现，返回 ski2 并清空双方一句话
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const reopened = await clientB.store.mutatePromise('reopen', promiseId);
    assert.strictEqual(reopened.retiredPhoto, ski2);
    assert.strictEqual(reopened.item.done, false);
    assert.strictEqual(reopened.item.donePhoto, '');
    assert.deepStrictEqual(reopened.item.doneNotes, { momo: '', ta: '' });

    // 再次兑现后删除，返回 ski3
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const ski3 = await clientA.images.save('tmp/ski3.jpg', 'promise/ski-3.jpg');
    await clientA.store.mutatePromise('fulfill', promiseId, { doneDate: '2026-11-26', donePhoto: ski3, myNote: '再滑' });
    const deleted = await clientA.store.mutatePromise('delete', promiseId);
    assert.strictEqual(deleted.retiredPhoto, ski3);
    assert.strictEqual((await clientA.store.fetchAll('promise')).some(function (x) { return x._id === promiseId; }), false);
  });

  console.log('\n通过 ' + passed + ' 项配对与防串台测试');
}

main().catch(function (err) {
  console.error(err);
  process.exitCode = 1;
});
