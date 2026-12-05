/**
 * 情侣空间配对、防串台隔离与视角映射集成测试。
 * 运行：node tools/test-pairing.js
 */

const assert = require('assert');
const crypto = require('crypto');
const Module = require('module');
const path = require('path');
const storageKey = require('../cloudfunctions/coupleSync/storage-key.js');
const requestStorageKey = storageKey.getKey;
const realWriteVersion = storageKey.writeVersion;

const syntheticKey = crypto.randomBytes(32);
let keyUnavailable = false;
storageKey.writeVersion = () => 'synthetic-v1';
storageKey.getKey = async function (version) {
  if (keyUnavailable || version !== 'synthetic-v1') throw storageKey.unavailable();
  return syntheticKey;
};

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
    ledger: [],
  };
  let seq = 1;
  let currentOpenid = 'openid_default';
  const deletedFiles = [];
  const photoUrlRequests = [];
  const databaseReads = [];
  const files = Object.create(null);
  let beforeTransactionCommit = null;
  let beforeQueryUpdate = null;

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function isPlainObject(v) {
    return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && !Object.prototype.hasOwnProperty.call(v, '__set');
  }

  function collectUpdatePaths(obj, prefix, out) {
    Object.keys(obj).forEach(function (k) {
      const val = obj[k];
      if (val === undefined) return;
      const pathSegs = prefix.concat(k);
      if (isPlainObject(val)) {
        collectUpdatePaths(val, pathSegs, out);
      } else {
        out.push([pathSegs, val]);
      }
    });
  }

  function applyCloudUpdate(doc, patch) {
    const next = clone(doc);
    Object.keys(patch || {}).forEach(function (key) {
      const val = patch[key];
      if (val === undefined) return;
      if (val && typeof val === 'object' && Object.prototype.hasOwnProperty.call(val, '__set')) {
        if (val.__set !== undefined) {
          next[key] = val.__set === null ? null : clone(val.__set);
        }
        return;
      }
      if (isPlainObject(val)) {
        const paths = [];
        collectUpdatePaths(val, [key], paths);
        paths.forEach(function ([segments, leafVal]) {
          let cursor = next;
          for (let i = 0; i < segments.length - 1; i += 1) {
            const seg = segments[i];
            if (cursor[seg] === undefined) {
              cursor[seg] = {};
            } else if (cursor[seg] === null || typeof cursor[seg] !== 'object' || Array.isArray(cursor[seg])) {
              throw new Error(
                "Cannot create field '" + segments[i + 1] + "' in element {" + seg + ': ' + JSON.stringify(cursor[seg]) + '}'
              );
            }
            cursor = cursor[seg];
          }
          const resolvedLeaf = leafVal && typeof leafVal === 'object' && Object.prototype.hasOwnProperty.call(leafVal, '__set')
            ? leafVal.__set
            : leafVal;
          if (resolvedLeaf !== undefined) {
            cursor[segments[segments.length - 1]] = resolvedLeaf === null ? null : clone(resolvedLeaf);
          }
        });
        return;
      }
      next[key] = val === null ? null : clone(val);
    });
    return next;
  }

  function matchCond(doc, cond) {
    if (!cond) return true;
    if (cond.__or) {
      return cond.__or.some(function (sub) {
        return matchCond(doc, sub);
      });
    }
    if (cond.__and) return cond.__and.every(sub => matchCond(doc, sub));
    return Object.keys(cond).every(function (k) {
      if (cond[k] && cond[k].__exists !== undefined) return Object.prototype.hasOwnProperty.call(doc, k) === cond[k].__exists;
      if (cond[k] && cond[k].__gt !== undefined) return doc[k] > cond[k].__gt;
      if (cond[k] && cond[k].__in) return cond[k].__in.includes(doc[k]);
      if (cond[k] && cond[k].__elemMatch) return Array.isArray(doc[k]) && doc[k].some(item => item && matchCond(item, cond[k].__elemMatch));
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
      field: function (projection) {
        return { get: async function () {
          const { data } = await q.get();
          return { data: data.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => projection[key]))) };
        } };
      },
      get: async function () {
        let list = (tables[name] || []).filter(function (d) {
          return matchCond(d, cond);
        });
        if (sortField) {
          list = list.slice().sort(function (a, b) {
            const va = a[sortField] || 0;
            const vb = b[sortField] || 0;
            const diff = va === vb ? 0 : va < vb ? -1 : 1;
            return sortDir === 'desc' ? -diff : diff;
          });
        }
        const s = skipN || 0;
        const l = limitN !== undefined ? limitN : list.length;
        const data = clone(list.slice(s, s + l));
        databaseReads.push({ name, count: data.length });
        return { data };
      },
      update: async function (opts) {
        if (beforeQueryUpdate) await beforeQueryUpdate(name, cond, opts.data);
        let updated = 0;
        tables[name].forEach(function (d, idx) {
          if (matchCond(d, cond)) {
            tables[name][idx] = applyCloudUpdate(d, opts.data);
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
      and: value => ({ __and: value }),
      exists: value => ({ __exists: value }),
      gt: value => ({ __gt: value }),
      in: value => ({ __in: value }),
      elemMatch: value => ({ __elemMatch: value }),
      set: value => ({ __set: value }),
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
            tables[name][idx] = applyCloudUpdate(tables[name][idx], opts.data);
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
    runTransaction: async function (apply) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let operation;
        const value = await apply({ collection: name => ({ doc: id => {
          const snapshot = tables[name].find(row => row._id === id);
          return {
            get: async () => ({ data: snapshot ? clone(snapshot) : null }),
            update: async ({ data }) => { operation = { name, id, snapshot, data }; },
          };
        } }) });
        if (!operation) return value;
        if (beforeTransactionCommit) {
          const change = beforeTransactionCommit;
          beforeTransactionCommit = null;
          await change(operation);
        }
        const index = tables[operation.name].findIndex(row => row._id === operation.id);
        if (index < 0 || tables[operation.name][index] !== operation.snapshot) continue;
        tables[operation.name][index] = applyCloudUpdate(operation.snapshot, operation.data);
        return value;
      }
      throw new Error('simulated transaction conflict');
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
      photoUrlRequests.push(opts.fileList.map(file => typeof file === 'string' ? file : file.fileID));
      return {
        fileList: opts.fileList.map(function (file) {
          const id = typeof file === 'string' ? file : file.fileID;
          if (typeof file !== 'string') assert.strictEqual(file.maxAge, 600);
          if (id.endsWith('/missing.jpg')) return { fileID: id, status: -1 };
          if (id.endsWith('/insecure-http.jpg')) {
            return { fileID: id, status: 0, maxAge: 600, tempFileURL: 'http://example.test/' + id.slice(8) + '?sign=synthetic' };
          }
          if (id.endsWith('/no-maxage.jpg')) {
            return { fileID: id, status: 0, tempFileURL: 'https://example.test/' + id.slice(8) + '?sign=synthetic' };
          }
          if (id.endsWith('/long-maxage.jpg')) {
            return { fileID: id, status: 0, maxAge: 7200, tempFileURL: 'https://example.test/' + id.slice(8) + '?sign=synthetic' };
          }
          if (id.endsWith('/public-bucket.jpg')) {
            return { fileID: id, status: 0, tempFileURL: 'https://example.test/' + id.slice(8) };
          }
          return { fileID: id, status: 0, maxAge: 600, tempFileURL: 'https://example.test/' + id.slice(8) + '?sign=synthetic' };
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
    databaseReads: databaseReads,
    changeBeforeTransactionCommit: fn => { beforeTransactionCommit = fn; },
    changeBeforeQueryUpdate: fn => { beforeQueryUpdate = fn; },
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
    const aPhoto = await clientA.images.save('tmp/a.jpg', 'timeline/a.jpg');
    const bPhoto = await clientA.images.save('tmp/b.jpg', 'timeline/b.jpg');
    const shared = await clientA.store.addItem('timeline', {
      who: 'momo',
      title: '公开日记',
      visibility: 'both',
      stickerId: 'flower-kitten',
      stickerSide: 'left',
      photoUrl: aPhoto,
      photos: [{ url: aPhoto, x: 50, y: 13 }, { url: bPhoto, x: 50, y: 50 }],
    });

    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const bTimeline = await clientB.store.fetchAll('timeline');
    assert.strictEqual(bTimeline.length, 1);
    assert.strictEqual(bTimeline[0].title, '公开日记');
    assert.strictEqual(bTimeline[0].who, 'ta');
    assert.deepStrictEqual([bTimeline[0].stickerId, bTimeline[0].stickerSide], ['flower-kitten', 'left']);
    assert.deepStrictEqual(bTimeline[0].photos, [{ url: aPhoto, x: 50, y: 13 }, { url: bPhoto, x: 50, y: 50 }]);

    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.updateItem('timeline', shared._id, {
      stickerId: '', stickerSide: 'right', photoUrl: bPhoto, photos: bTimeline[0].photos.slice().reverse(),
    });
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const updated = (await clientB.store.fetchAll('timeline'))[0];
    assert.strictEqual(updated.stickerId, '');
    assert.strictEqual(updated.photoUrl, bPhoto);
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

  await check('服务端加密支持原空间升级、换机、事务迁移与权限隔离', async function () {
    const { performance } = require('perf_hooks');
    const env = createInMemoryCloudSdk();
    const sync = loadCoupleSync(env.sdk);
    const coupleId = 'existing-space';
    const image = 'cloud://cloud1-d8gqi5is99e70295c/couples/' + coupleId + '/timeline/legacy.jpg';
    const secret = '虚构私密日记, never in logs';
    const legacyProfile = { _id: coupleId, slotAOpenid: 'storage_A', slotBOpenid: 'storage_B', inviteCode: 'EXIST1',
      momoName: '虚构昵称A', momoBio: '虚构签名', statusMomo: { kind: 'busy', text: '虚构状态' },
      statusHistory: [{ who: 'momo', at: 1, text: '虚构状态历史' }], scheduleMomo: [{ start: 500, end: 530 }], termStartMomo: '2026-09-07' };
    env.tables.couple.push(legacyProfile);
    env.tables.timeline.push({ _id: 'legacy-private', coupleId, _creatorOpenid: 'storage_A', who: 'momo', visibility: 'self',
      title: secret, text: '虚构私密正文', photoUrl: image, photos: [{ url: image, x: 40, y: 50 }], _createdAt: 10 });
    env.tables.timeline.push({ _id: 'legacy-footprint', coupleId, _creatorOpenid: 'storage_A', who: 'momo', visibility: 'both', kind: 'footprint',
      title: '虚构足迹地点', place: '虚构足迹地点', footprintNoteA: { author: 'storage_A', text: '虚构A的足迹便签' },
      footprintNoteB: { author: 'storage_B', text: '虚构B的足迹便签' }, _createdAt: 9 });
    env.tables.photo.push({ _id: 'legacy-photo', coupleId, fileID: 'cloud://cloud1-d8gqi5is99e70295c/couple-photos/2026-11-22/example.jpg', caption: '虚构相册题注' });
    env.tables.album.push({ _id: 'legacy-album', coupleId, name: '虚构相册名称' });
    env.tables.milestone.push({ _id: 'legacy-day', coupleId, title: '虚构日子名称', note: '虚构日子备注', date: '2026-11-22' });
    env.tables.promise.push({ _id: 'legacy-promise', coupleId, title: '虚构约定', note: '虚构约定备注', done: true,
      agreedA: { author: 'storage_A', at: 10 }, doneNoteA: { author: 'storage_A', text: '虚构兑现留念' } });
    env.tables.course.push({ _id: 'legacy-course', coupleId, _creatorOpenid: 'storage_A', name: '课程继续按原样同步' });
    for (let i = 0; i < 160; i += 1) {
      env.tables.message.push({ _id: 'old-message-' + i, coupleId, _creatorOpenid: 'storage_B', from: 'ta', text: '虚构历史留言 ' + i, _createdAt: i });
    }
    env.setFile(image, Buffer.from('synthetic object bytes'));
    const originalObject = Buffer.from(env.files[image]);

    const received = [];
    async function request(openid, action, data = {}) {
      env.setOpenid(openid);
      return sync.main(Object.assign({ action }, data));
    }
    const normalA = makeClientFor('storage_A', env, sync.main);
    const upgraded = await normalA.store.ensureSession();
    assert.strictEqual(upgraded.coupleId, coupleId);
    assert.strictEqual(upgraded.partnerJoined, true);
    assert.strictEqual(normalA.store.shouldShowPairGate(), false);
    assert.strictEqual((await normalA.store.loadTimelineRecord('legacy-private')).title, secret);
    assert.ok((await normalA.store.getMediaUrls([image])).has(image));
    assert.strictEqual((await request('storage_B', 'loadTimelineRecord', { id: 'legacy-private' })).item, null);
    assert.strictEqual((await request('storage_B', 'getMediaUrls', { fileList: [image] })).fileList.length, 0);
    assert.strictEqual((await request('unpaired', 'fetchAll', { collection: 'timeline' })).code, 'NOT_PAIRED');
    assert.strictEqual((await request('', 'fetchAll', { collection: 'timeline', openid: 'storage_A' })).code, 'NO_OPENID');
    assert.strictEqual((await request('storage_A', 'migrateStoragePage', { collection: 'timeline' })).code, 'UNKNOWN_ACTION');

    const startLegacy = performance.now();
    const beforeMessages = await normalA.store.fetchAll('message');
    const legacyMs = performance.now() - startLegacy;
    env.changeBeforeTransactionCommit(async function (operation) {
      assert.strictEqual(operation.id, 'legacy-footprint');
      const side = await request('storage_B', 'mutateFootprint', { operation: 'note', id: operation.id,
        data: { text: '并发更新后的虚构足迹' } });
      assert.ok(side.ok);
    });
    let populated = 0;
    const collections = ['timeline', 'couple', 'album', 'photo', 'milestone', 'promise', 'message'];
    for (const collection of collections) {
      let after = '';
      do {
        const page = await sync.migrateStoragePage(collection, after);
        populated += page.migrated;
        after = page.next;
      } while (after);
      assert.strictEqual((await sync.migrateStoragePage(collection)).migrated, 0);
    }
    assert.strictEqual(populated, 167);
    assert.deepStrictEqual(env.files[image], originalObject);
    assert.strictEqual(env.tables.timeline[0].photoUrl, image);
    assert.strictEqual(env.tables.timeline[0].visibility, 'self');
    assert.strictEqual(env.tables.timeline[0]._creatorOpenid, 'storage_A');
    assert.strictEqual(env.tables.couple[0].termStartMomo, legacyProfile.termStartMomo);
    assert.deepStrictEqual(env.tables.couple[0].scheduleMomo, legacyProfile.scheduleMomo);
    assert.deepStrictEqual(env.tables.course[0].name, '课程继续按原样同步');
    assert.deepStrictEqual(env.tables.timeline[0].text.slice(0, 2), ['withme/storage/gcm1', 'synthetic-v1']);
    assert.ok(!JSON.stringify(env.tables).includes('虚构'));

    async function lossyMain(event) {
      const result = await sync.main(event);
      if (event.action === 'addItem' && !received.length) {
        received.push(result.item._id);
        throw new Error('network interrupted after committing ' + secret);
      }
      return result;
    }
    const fresh = makeClientFor('storage_A', env, lossyMain);
    assert.strictEqual((await fresh.store.ensureSession()).coupleId, coupleId);
    assert.strictEqual((await fresh.store.loadProfile()).momoBio, '虚构签名');
    assert.strictEqual((await fresh.store.fetchAll('promise'))[0].doneNotes.momo, '虚构兑现留念');
    assert.strictEqual((await fresh.store.loadTimelineRecord('legacy-footprint')).footprintNotes.ta, '并发更新后的虚构足迹');
    const startEncrypted = performance.now();
    const afterMessages = await fresh.store.fetchAll('message');
    const encryptedMs = performance.now() - startEncrypted;
    assert.deepStrictEqual(afterMessages, beforeMessages);
    console.log('  160 条留言内存模拟，旧明文 ' + legacyMs.toFixed(1) + ' ms，解密后 ' + encryptedMs.toFixed(1) + ' ms');

    await assert.rejects(fresh.store.addItem('message', { text: '虚构重试正文', at: 100 }), /网络异常/);
    const retried = await fresh.store.addItem('message', { text: '虚构重试正文', at: 101 });
    assert.strictEqual(retried._id, received[0]);
    assert.strictEqual(env.tables.message.length, 161);
    assert.ok(!JSON.stringify(env.tables).includes('虚构重试正文'));

    const raw = env.tables.timeline.find(item => item._id === 'legacy-private');
    const originalTitle = raw.title;
    raw.title = raw.text;
    const logs = [];
    const oldLog = console.error;
    console.error = (...args) => logs.push(args);
    try {
      assert.strictEqual((await request('storage_B', 'loadTimelineRecord', { id: raw._id })).item, null);
      assert.strictEqual((await request('storage_A', 'loadTimelineRecord', { id: raw._id })).code, 'STORAGE_DECRYPT_FAILED');
      assert.strictEqual((await request('storage_A', 'updateItem', { collection: 'timeline', id: raw._id, data: { title: secret } })).code, 'STORAGE_DECRYPT_FAILED');
      raw.title = originalTitle;
      keyUnavailable = true;
      assert.strictEqual((await request('storage_A', 'addItem', { collection: 'message', data: { text: secret } })).code, 'STORAGE_KEY_UNAVAILABLE');
      assert.strictEqual((await request('storage_A', 'fetchAll', { collection: 'course' })).list[0].name, '课程继续按原样同步');
      assert.strictEqual(env.tables.message.length, 161);
    } finally {
      keyUnavailable = false;
      console.error = oldLog;
    }
    assert.deepStrictEqual(logs, [['[coupleSync]', 'STORAGE_DECRYPT_FAILED'], ['[coupleSync]', 'STORAGE_DECRYPT_FAILED'], ['[coupleSync]', 'STORAGE_KEY_UNAVAILABLE']]);
    assert.ok(!JSON.stringify(logs).includes(secret));

    env.tables.couple[0].encryptionGeneration = 'legacy-device-key-required';
    await assert.rejects(sync.migrateStoragePage('timeline'), error => error.code === 'LEGACY_ENCRYPTED_SPACE');
    assert.strictEqual(env.tables.timeline.find(item => item._id === 'legacy-private').title, originalTitle);
  });

  await check('正文以加密前缀开头仍可读取和迁移，兼容旧密文并拦截损坏的密文', async function () {
    const env = createInMemoryCloudSdk();
    const sync = loadCoupleSync(env.sdk);
    const { sealPatch, openRecord } = require('../cloudfunctions/coupleSync/storage-encryption.js');
    const coupleId = 'prefix-space';
    const plain = { _id: 'prefix-note', coupleId, title: '~withme:普通标题', text: '~withme:gcm1:普通正文' };
    const old = { _id: 'old-sealed-note', coupleId, text: '旧版已加密正文' };
    const oldStored = await sealPatch('timeline', old, old);
    oldStored.text = '~withme:gcm1:' + oldStored.text.slice(1).join(':');
    env.tables.couple.push({ _id: coupleId, slotAOpenid: 'prefix-owner' });
    env.tables.timeline.push(plain, oldStored);
    env.setOpenid('prefix-owner');

    async function readPlainNote() {
      const result = await sync.main({ action: 'fetchAll', collection: 'timeline' });
      assert.ok(result.ok);
      assert.strictEqual(result.list.find(item => item._id === old._id).text, old.text);
      const note = result.list.find(item => item._id === plain._id);
      assert.strictEqual(note.title, plain.title);
      assert.strictEqual(note.text, plain.text);
    }
    await readPlainNote();
    assert.ok((await sync.main({ action: 'updateItem', collection: 'timeline', id: plain._id, data: { title: plain.title } })).ok);
    await readPlainNote();
    assert.strictEqual((await sync.migrateStoragePage('timeline')).migrated, 1);
    assert.strictEqual((await sync.migrateStoragePage('timeline')).migrated, 0);
    await readPlainNote();
    const stored = env.tables.timeline.find(item => item._id === plain._id);
    assert.ok(!JSON.stringify(stored).includes('普通'));
    await assert.rejects(openRecord('timeline', Object.assign({}, stored, { text: [stored.text[0], stored.text[1]] })),
      { code: 'STORAGE_DECRYPT_FAILED' });
  });

  await check('凭据管理按版本请求并合并取钥，错误不包含凭据正文', async function () {
    const https = require('https');
    const { EventEmitter } = require('events');
    const env = {
      TENCENTCLOUD_SECRETID: 'synthetic-role-id', TENCENTCLOUD_SECRETKEY: 'synthetic-role-secret',
      TENCENTCLOUD_SESSIONTOKEN: 'synthetic-session-token', WITHME_STORAGE_KEY_REGION: 'ap-guangzhou',
      WITHME_STORAGE_KEY_SECRET: 'synthetic-withme-credential',
    };
    const prior = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
    Object.assign(process.env, env);
    const originalRequest = https.request;
    let observed = 0;
    https.request = function (options, callback) {
      assert.strictEqual(options.hostname, 'ssm.tencentcloudapi.com');
      assert.strictEqual(options.headers['X-TC-Token'], env.TENCENTCLOUD_SESSIONTOKEN);
      assert.strictEqual(options.headers['X-TC-Region'], 'ap-guangzhou');
      assert.match(options.headers.Authorization, /^TC3-HMAC-SHA256 Credential=synthetic-role-id\/\d{4}-\d{2}-\d{2}\/ssm\/tc3_request, SignedHeaders=content-type;host;x-tc-action, Signature=[a-f0-9]{64}$/);
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.end = function (body) {
        observed += 1;
        const { SecretName, VersionId } = JSON.parse(body);
        assert.strictEqual(SecretName, env.WITHME_STORAGE_KEY_SECRET);
        const response = new EventEmitter();
        response.statusCode = 200;
        response.setEncoding = () => {};
        queueMicrotask(function () {
          callback(response);
          response.emit('data', JSON.stringify({ Response: { SecretName, VersionId,
            SecretString: VersionId === 'present' ? syntheticKey.toString('base64') : 'untrusted response body' } }));
          response.emit('end');
        });
      };
      return req;
    };
    try {
      const [one, two] = await Promise.all([requestStorageKey('present'), requestStorageKey('present')]);
      assert.deepStrictEqual(one, syntheticKey);
      assert.deepStrictEqual(two, syntheticKey);
      assert.strictEqual(observed, 1);
      for (let i = 0; i < 2; i += 1) {
        await assert.rejects(requestStorageKey('invalid'), function (error) {
          return error.code === 'STORAGE_KEY_UNAVAILABLE' && !error.message.includes('untrusted response body');
        });
      }
      assert.strictEqual(observed, 3);
    } finally {
      https.request = originalRequest;
      for (const name of Object.keys(prior)) {
        if (prior[name] === undefined) delete process.env[name];
        else process.env[name] = prior[name];
      }
    }
  });

  await check('环境变量密钥支持单密钥默认版本、多版本轮换与非法密钥拦截', async function () {
    const keyV1 = crypto.randomBytes(32);
    const keyV2 = crypto.randomBytes(32);
    const trackedKeys = [
      'WITHME_STORAGE_KEY_SECRET',
      'WITHME_STORAGE_KEY_VERSION',
      'WITHME_STORAGE_KEY',
      'WITHME_STORAGE_KEYS',
      'WITHME_STORAGE_KEY_v1',
      'WITHME_STORAGE_KEY_v2',
    ];
    const prior = Object.fromEntries(trackedKeys.map(name => [name, process.env[name]]));
    const clearEnv = () => trackedKeys.forEach(name => { delete process.env[name]; });

    try {
      clearEnv();
      assert.strictEqual(realWriteVersion(), '');
      await assert.rejects(requestStorageKey('v1'), { code: 'STORAGE_KEY_UNAVAILABLE' });

      process.env.WITHME_STORAGE_KEY = '  ' + keyV1.toString('base64') + '\n';
      assert.strictEqual(realWriteVersion(), 'v1');
      assert.deepStrictEqual(await requestStorageKey('v1'), keyV1);
      await assert.rejects(requestStorageKey('v2'), { code: 'STORAGE_KEY_UNAVAILABLE' });

      clearEnv();
      process.env.WITHME_STORAGE_KEY_VERSION = 'v2';
      process.env.WITHME_STORAGE_KEY_v1 = keyV1.toString('base64');
      process.env.WITHME_STORAGE_KEY_v2 = keyV2.toString('base64');
      assert.strictEqual(realWriteVersion(), 'v2');
      assert.deepStrictEqual(await requestStorageKey('v1'), keyV1);
      assert.deepStrictEqual(await requestStorageKey('v2'), keyV2);

      clearEnv();
      process.env.WITHME_STORAGE_KEY_VERSION = 'v2';
      process.env.WITHME_STORAGE_KEYS = JSON.stringify({
        v1: keyV1.toString('base64'),
        v2: keyV2.toString('base64'),
      });
      assert.strictEqual(realWriteVersion(), 'v2');
      assert.deepStrictEqual(await requestStorageKey('v1'), keyV1);
      assert.deepStrictEqual(await requestStorageKey('v2'), keyV2);

      clearEnv();
      const badSecret = 'not-a-valid-32-byte-base64-key!';
      process.env.WITHME_STORAGE_KEY = badSecret;
      await assert.rejects(requestStorageKey('v1'), error => error.code === 'STORAGE_KEY_UNAVAILABLE' && !error.message.includes(badSecret));

      clearEnv();
      const badJson = '{broken-json-secret';
      process.env.WITHME_STORAGE_KEYS = badJson;
      await assert.rejects(requestStorageKey('v1'), error => error.code === 'STORAGE_KEY_UNAVAILABLE' && !error.message.includes(badJson));
    } finally {
      for (const name of trackedKeys) {
        if (prior[name] === undefined) delete process.env[name];
        else process.env[name] = prior[name];
      }
    }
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
    assert.deepStrictEqual(cloudEnv.photoUrlRequests[1], [photoId]);
    assert.strictEqual(cloudEnv.tables.photo[0].fileID, photoId);

    const many = Array.from({ length: 51 }, function (_, i) { return photoDir + i + '.jpg'; });
    many.forEach((fileID, index) => cloudEnv.tables.photo.push({ _id: 'batch-photo-' + index, coupleId: couple1Id, fileID }));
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

    // A second attachment with the same file ID cannot override a private reference.
    await clientB.store.addItem('timeline', { title: '重复引用', photoUrl: tlPriv });
    assert.strictEqual((await clientB.store.getMediaUrls([tlPriv])).size, 0);
    await clientB.images.remove(tlPriv);
    assert.ok(!cloudEnv.deletedFiles.includes(tlPriv));
    const publicObject = await clientB.images.save('tmp/example.jpg', 'timeline/public-bucket.jpg');
    await clientB.store.addItem('timeline', { title: '模拟公开桶', photoUrl: publicObject });
    const noMaxAge = await clientB.images.save('tmp/no-maxage.jpg', 'timeline/no-maxage.jpg');
    await clientB.store.addItem('timeline', { title: '无maxAge返回', photoUrl: noMaxAge });
    const longMaxAge = await clientB.images.save('tmp/long-maxage.jpg', 'timeline/long-maxage.jpg');
    await clientB.store.addItem('timeline', { title: '长有效期返回', photoUrl: longMaxAge });
    const insecureHttp = await clientB.images.save('tmp/insecure-http.jpg', 'timeline/insecure-http.jpg');
    await clientB.store.addItem('timeline', { title: '非HTTPS链接', photoUrl: insecureHttp });

    const compatUrls = await clientB.store.getMediaUrls([publicObject, noMaxAge, longMaxAge]);
    assert.strictEqual(compatUrls.size, 3);
    assert.ok(compatUrls.has(publicObject) && compatUrls.has(noMaxAge) && compatUrls.has(longMaxAge));
    assert.strictEqual((await clientB.store.getMediaUrls([insecureHttp])).size, 0);
    assert.strictEqual(clientB.images.display(publicObject, new Map()), '');
    cloudEnv.setOpenid('openid_B');
    const normalizedRes = await coupleSync.main({ action: 'getMediaUrls', fileList: [noMaxAge, longMaxAge] });
    assert.strictEqual(normalizedRes.ok, true);
    assert.deepStrictEqual(normalizedRes.fileList.map(function (file) { return file.maxAge; }), [600, 600]);

    // 另一对情侣 C 不能植入另一空间的文件引用，也无法换链。
    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    await clientC.store.ensureSession();
    await assert.rejects(clientC.store.saveProfile({ momoAvatar: avatarA }, true), /头像路径无效/);
    await assert.rejects(clientC.store.addItem('timeline', { title: '异空间引用', photoUrl: tlPub }), /图片引用无效/);
    const urlsC = await clientC.store.getMediaUrls(allFiles.concat([publicObject, noMaxAge, longMaxAge, insecureHttp]));
    assert.strictEqual(urlsC.size, 0);
  });

  await check('超过 5100 条时光仍能按文件找到旧图，并检查下一页的私密引用', async function () {
    const env = createInMemoryCloudSdk();
    const sync = loadCoupleSync(env.sdk);
    const coupleId = 'large-space';
    const prefix = 'cloud://cloud1-d8gqi5is99e70295c/couples/' + coupleId + '/timeline/';
    const shared = prefix + 'old-shared.jpg';
    const repeated = prefix + 'repeated.jpg';
    env.tables.couple.push({ _id: coupleId, slotAOpenid: 'large-owner', slotBOpenid: 'large-partner' });
    env.tables.timeline.push({ _id: 'old-shared', coupleId, photos: [{ url: shared }], _createdAt: 0 });
    for (let i = 0; i < 5100; i += 1) {
      env.tables.timeline.push({ _id: 'row-' + String(i).padStart(4, '0'), coupleId, _createdAt: i + 1,
        photoUrl: i < 100 ? repeated : prefix + 'other-' + i + '.jpg' });
    }
    env.tables.timeline.push({ _id: 'zzz-private', coupleId, photos: [{ url: repeated }],
      visibility: 'self', _creatorOpenid: 'large-owner', _createdAt: -1 });
    env.setOpenid('large-partner');

    const result = await sync.main({ action: 'getMediaUrls', fileList: [shared] });
    assert.deepStrictEqual(result.fileList.map(file => file.fileID), [shared]);
    assert.deepStrictEqual(env.databaseReads.filter(read => read.name === 'timeline').map(read => read.count), [1]);

    env.databaseReads.length = 0;
    const denied = await sync.main({ action: 'getMediaUrls', fileList: [repeated] });
    assert.deepStrictEqual(denied.fileList, []);
    assert.deepStrictEqual(env.databaseReads.filter(read => read.name === 'timeline').map(read => read.count), [100, 1]);
    assert.deepStrictEqual(env.photoUrlRequests, [[shared]]);
    await sync.main({ action: 'deleteFiles', fileList: [shared, repeated] });
    assert.deepStrictEqual(env.deletedFiles, []);
  });

  await check('旧版非标准路径头像仍可换取链接，字体与跨空间路径仍被拦截', async function () {
    const env = createInMemoryCloudSdk();
    const sync = loadCoupleSync(env.sdk);
    const legacyAvatar = 'cloud://cloud1-d8gqi5is99e70295c/legacy-avatar.jpg';
    const fontSpoof = 'cloud://cloud1-d8gqi5is99e70295c/fonts/cute.woff2';
    const otherAvatar = 'cloud://cloud1-d8gqi5is99e70295c/couples/other/avatars/x.jpg';
    env.tables.couple.push({
      _id: 'legacy-space',
      slotAOpenid: 'legacy-a',
      slotBOpenid: 'legacy-b',
      momoAvatar: legacyAvatar,
      taAvatar: fontSpoof,
    });
    env.setOpenid('legacy-b');
    const res = await sync.main({ action: 'getMediaUrls', fileList: [legacyAvatar, fontSpoof, otherAvatar] });
    assert.deepStrictEqual(res.fileList.map(file => file.fileID), [legacyAvatar]);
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

  await check('defaultVisionRequest 关闭 deepseek-flash 思考模式、自动降级并处理流式与异常响应', async function () {
    const http = require('http');
    const prevKey = process.env.DEEPSEEK_API_KEY;
    const prevBase = process.env.DEEPSEEK_BASE_URL;
    const prevModel = process.env.DEEPSEEK_MODEL;
    let handler = null;
    const requests = [];

    const server = http.createServer(function (req, res) {
      const chunks = [];
      req.on('data', function (c) { chunks.push(c); });
      req.on('end', function () {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        requests.push(body);
        handler(body, res);
      });
    });

    await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
    const port = server.address().port;

    try {
      coupleSync._setVisionRequester(null);
      process.env.DEEPSEEK_API_KEY = 'local-vision-key';
      process.env.DEEPSEEK_BASE_URL = 'http://127.0.0.1:' + port;
      clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
      await clientA.store.ensureSession();

      // 1) deepseek-flash 默认禁用思考且 max_tokens >= 16384、image detail=high，同时清洗课程名末尾 @
      process.env.DEEPSEEK_MODEL = 'deepseek-flash';
      handler = function (body, res) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          choices: [{
            finish_reason: 'stop',
            message: {
              content: [{
                type: 'output_text',
                text: {
                  value: JSON.stringify({
                    courses: [
                      { name: '毛泽东思想和中国特色社会主义理论体系概论@', room: '', day: 0, start: 3, end: 4 },
                      { name: '人工智能基础', room: '', day: 6, start: 1, end: 2 },
                    ],
                  }),
                },
              }],
            },
          }],
        }));
      };
      const r1 = await clientA.store.parseScheduleImage('tmp/wakeup.png', 10);
      assert.strictEqual(r1.ok, true);
      assert.strictEqual(requests[0].max_tokens, 16384);
      assert.deepStrictEqual(requests[0].thinking, { type: 'disabled' });
      assert.strictEqual(requests[0].messages[1].content[1].image_url.detail, 'high');
      assert.strictEqual(r1.courses[0].name, '毛泽东思想和中国特色社会主义理论体系概论');
      assert.strictEqual(r1.courses[0].room, '');
      assert.strictEqual(r1.courses[1].day, 6);

      // 2) 代理拒绝 thinking 参数时自动去掉并重试，返回 SSE 流也能正确拼装
      requests.length = 0;
      handler = function (body, res) {
        if (body.thinking) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: "Unsupported parameter: 'thinking'" } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: {"choices":[{"delta":{"content":"{\\"courses\\":[{\\"name\\":\\"大学语文\\","}}]}\n\n');
        res.write('data: {"choices":[{"delta":{"content":"\\"room\\":\\"睿智楼509\\",\\"day\\":1,\\"start\\":3,\\"end\\":4}]}"}}]}\n\n');
        res.end('data: [DONE]\n\n');
      };
      const r2 = await clientA.store.parseScheduleImage('tmp/sse.png', 10);
      assert.strictEqual(requests.length, 2);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(requests[1], 'thinking'), false);
      assert.strictEqual(r2.courses.length, 1);
      assert.strictEqual(r2.courses[0].name, '大学语文');

      // 3) 第三方思考模型因 length 截断返回空 content 时自动提高 max_tokens 重试；仍截断给出明确提示
      requests.length = 0;
      process.env.DEEPSEEK_MODEL = 'gemini-2.5-flash';
      handler = function (body, res) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (body.max_tokens < 32768) {
          res.end(JSON.stringify({
            choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'thinking...' } }],
          }));
          return;
        }
        res.end(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: '{"courses":[{"name":"教育心理学","room":"睿智楼302","day":4,"start":1,"end":2}]}' } }],
        }));
      };
      const r3 = await clientA.store.parseScheduleImage('tmp/trunc.png', 10);
      assert.strictEqual(requests.length, 2);
      assert.strictEqual(requests[1].max_tokens, 32768);
      assert.strictEqual(r3.courses[0].name, '教育心理学');

      // 截断响应可能已经包含合法 JSON，仍须取得完整结果才允许预览。
      requests.length = 0;
      const firstCourse = { name: '大学英语', day: 0, start: 1, end: 2 };
      const secondCourse = { name: '高等数学', day: 1, start: 1, end: 2 };
      handler = function (body, res) {
        const complete = body.max_tokens >= 32768;
        res.end(JSON.stringify({
          choices: [{
            finish_reason: complete ? 'stop' : 'length',
            message: { content: JSON.stringify({ courses: complete ? [firstCourse, secondCourse] : [firstCourse] }) },
          }],
        }));
      };
      const retried = await clientA.store.parseScheduleImage('tmp/partial.png', 10);
      assert.strictEqual(requests.length, 2);
      assert.deepStrictEqual(retried.courses.map((course) => course.name), ['大学英语', '高等数学']);

      // 接口已经拒绝过更大的输出上限时，返回明确错误并跳过无效重试。
      requests.length = 0;
      handler = function (body, res) {
        if (body.max_tokens > 4096) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'max_tokens exceeds the limit' } }));
          return;
        }
        res.end(JSON.stringify({
          choices: [{
            finish_reason: 'length',
            message: { content: JSON.stringify({ courses: [firstCourse] }) },
          }],
        }));
      };
      await assert.rejects(
        clientA.store.parseScheduleImage('tmp/capped.png', 10),
        { code: 'PARSE_FAILED', message: /课表识别结果未完整返回/ }
      );
      assert.deepStrictEqual(requests.map((body) => body.max_tokens), [16384, 4096]);

      // 持续 length 截断不再报「返回内容为空」
      handler = function (body, res) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '   ' } }] }));
      };
      await assert.rejects(
        clientA.store.parseScheduleImage('tmp/still-trunc.png', 10),
        function (err) {
          assert.strictEqual(err.code, 'PARSE_FAILED');
          assert.ok(/思考内容过长/.test(err.message));
          return true;
        }
      );

      // 4) HTTP 200 内嵌 error 对象时直接透传真实原因
      handler = function (body, res) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'insufficient balance', type: 'quota' } }));
      };
      await assert.rejects(
        clientA.store.parseScheduleImage('tmp/quota200.png', 10),
        function (err) {
          assert.strictEqual(err.code, 'AI_QUOTA_ERROR');
          return true;
        }
      );
    } finally {
      server.close();
      coupleSync._setVisionRequester(null);
      if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = prevKey;
      if (prevBase === undefined) delete process.env.DEEPSEEK_BASE_URL;
      else process.env.DEEPSEEK_BASE_URL = prevBase;
      if (prevModel === undefined) delete process.env.DEEPSEEK_MODEL;
      else process.env.DEEPSEEK_MODEL = prevModel;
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
    const rawPromiseBeforeAgree = cloudEnv.tables.promise.find(function (x) { return x._id === promiseId; });
    assert.strictEqual(rawPromiseBeforeAgree.agreedB, null);
    const bAgreed1 = await clientB.store.mutatePromise('agree', promiseId);
    assert.strictEqual(bAgreed1.item.myAgreed, true);
    assert.strictEqual(bAgreed1.item.taAgreed, true);
    const rawPromiseAfterAgree = cloudEnv.tables.promise.find(function (x) { return x._id === promiseId; });
    assert.deepStrictEqual(rawPromiseAfterAgree.agreedB, { author: 'openid_B', at: bAgreed1.item.myAgreedAt });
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

  await check('日常记账：分类夹与账目密文落库、只读隔离、私密过滤、删分类保历史与防串台', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();

    const pubCatRes = await clientA.store.mutateLedger('createCategory', '', {
      name: '餐饮',
      icon: 'utensils',
      color: 'peach',
      private: false,
    });
    assert.strictEqual(pubCatRes.ok, true);
    const pubCatId = pubCatRes.item._id;

    const privCatRes = await clientA.store.mutateLedger('createCategory', '', {
      name: '惊喜礼物',
      icon: 'gift',
      color: 'pink',
      private: true,
    });
    const privCatId = privCatRes.item._id;

    // 校验服务端密文落库与元数据保留
    const rawCatDoc = cloudEnv.tables.ledger.find(function (d) { return d._id === pubCatId; });
    assert.strictEqual(rawCatDoc.name[0], 'withme/storage/gcm1');
    assert.strictEqual(rawCatDoc.kind, 'category');
    assert.strictEqual(rawCatDoc.private, false);

    // 通用 CRUD 禁止绕过 mutateLedger
    cloudEnv.setOpenid('openid_A');
    const badAdd = await coupleSync.main({ action: 'addItem', collection: 'ledger', data: { name: '非法' } });
    assert.strictEqual(badAdd.ok, false);
    assert.strictEqual(badAdd.code, 'INVALID_ARGS');
    const badUpd = await coupleSync.main({ action: 'updateItem', collection: 'ledger', id: pubCatId, data: { name: '非法' } });
    assert.strictEqual(badUpd.ok, false);
    assert.strictEqual(badUpd.code, 'INVALID_ARGS');
    const badRem = await coupleSync.main({ action: 'removeItem', collection: 'ledger', id: pubCatId });
    assert.strictEqual(badRem.ok, false);
    assert.strictEqual(badRem.code, 'INVALID_ARGS');

    // A 创建公开账目、私密账目、私密分类下的普通账目，以及内联新建分类的账目
    const ePub = await clientA.store.mutateLedger('createEntry', '', {
      type: 'expense',
      amountCents: 2450,
      title: '牛肉面',
      note: '加卤蛋',
      date: '2026-11-24',
      categoryId: pubCatId,
      private: false,
    });
    assert.strictEqual(ePub.item.amountCents, 2450);

    const rawEntryDoc = cloudEnv.tables.ledger.find(function (d) { return d._id === ePub.item._id; });
    assert.strictEqual(rawEntryDoc.amountCents[0], 'withme/storage/gcm1');
    assert.strictEqual(rawEntryDoc.title[0], 'withme/storage/gcm1');
    assert.strictEqual(rawEntryDoc.date, '2026-11-24');
    assert.strictEqual(rawEntryDoc.monthKey, '2026-11');

    const ePrivEntry = await clientA.store.mutateLedger('createEntry', '', {
      type: 'expense',
      amountCents: 8800,
      title: '偷买蛋糕',
      date: '2026-11-24',
      categoryId: pubCatId,
      private: true,
    });
    const eUnderPrivCat = await clientA.store.mutateLedger('createEntry', '', {
      type: 'expense',
      amountCents: 30000,
      title: '纪念礼物',
      date: '2026-11-23',
      categoryId: privCatId,
      private: false,
    });
    const eInline = await clientA.store.mutateLedger('createEntry', '', {
      type: 'expense',
      amountCents: 1800,
      title: '美式',
      date: '2026-11-24',
      newCategory: { name: '咖啡', icon: 'coffee', color: 'amber', private: false },
      private: false,
    });
    assert.ok(eInline.createdCategory && eInline.createdCategory._id);

    const aList = await clientA.store.fetchAll('ledger');
    assert.strictEqual(aList.length, 7);

    // B 视角：只能看到 A 的公开分类与非私密且不在私密分类中的账目，且不能增删改 A 的数据
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    await clientB.store.ensureSession();
    const bView = await clientB.store.fetchAll('ledger');
    assert.strictEqual(bView.some(function (x) { return x._id === pubCatId && x.who === 'ta'; }), true);
    assert.strictEqual(bView.some(function (x) { return x._id === privCatId; }), false);
    assert.strictEqual(bView.some(function (x) { return x._id === ePub.item._id && x.who === 'ta'; }), true);
    assert.strictEqual(bView.some(function (x) { return x._id === ePrivEntry.item._id; }), false);
    assert.strictEqual(bView.some(function (x) { return x._id === eUnderPrivCat.item._id; }), false);

    await assert.rejects(clientB.store.mutateLedger('updateCategory', pubCatId, { name: '篡改' }), { code: 'FORBIDDEN' });
    await assert.rejects(clientB.store.mutateLedger('deleteCategory', pubCatId), { code: 'FORBIDDEN' });
    await assert.rejects(clientB.store.mutateLedger('updateEntry', ePub.item._id, { amountCents: 1 }), { code: 'FORBIDDEN' });
    await assert.rejects(clientB.store.mutateLedger('deleteEntry', ePub.item._id), { code: 'FORBIDDEN' });
    await assert.rejects(
      clientB.store.mutateLedger('createEntry', '', { type: 'expense', amountCents: 1000, categoryId: pubCatId }),
      { code: 'FORBIDDEN' }
    );

    // B 创建自己的分类与账目，A 只读可见且不能修改
    const bCat = await clientB.store.mutateLedger('createCategory', '', { name: '交通', icon: 'bus', color: 'blue', private: false });
    const bEntry = await clientB.store.mutateLedger('createEntry', '', {
      type: 'income',
      amountCents: 50000,
      title: '报销',
      date: '2026-11-24',
      categoryId: bCat.item._id,
    });

    // 第三者情侣 C 严格隔离
    clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
    await clientC.store.ensureSession();
    assert.strictEqual((await clientC.store.fetchAll('ledger')).length, 0);
    await assert.rejects(clientC.store.mutateLedger('deleteCategory', pubCatId), { code: 'FORBIDDEN' });
    await assert.rejects(clientC.store.mutateLedger('deleteEntry', ePub.item._id), { code: 'FORBIDDEN' });

    // A 能看到 B 的公开记账（who === 'ta'）但不可改；A 删除自己「餐饮」分类后历史账目保留快照
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const aSeeB = await clientA.store.fetchAll('ledger');
    assert.strictEqual(aSeeB.some(function (x) { return x._id === bEntry.item._id && x.who === 'ta'; }), true);
    await assert.rejects(clientA.store.mutateLedger('deleteEntry', bEntry.item._id), { code: 'FORBIDDEN' });

    const delCat = await clientA.store.mutateLedger('deleteCategory', pubCatId);
    assert.strictEqual(delCat.detachedCount, 2);
    const aAfterDel = await clientA.store.fetchAll('ledger');
    const detachedPub = aAfterDel.find(function (x) { return x._id === ePub.item._id; });
    assert.ok(detachedPub);
    assert.strictEqual(detachedPub.categoryId, '');
    assert.strictEqual(detachedPub.categoryName, '餐饮');
    assert.strictEqual(detachedPub.categoryIcon, 'utensils');
    assert.strictEqual(detachedPub.amountCents, 2450);
    assert.strictEqual(detachedPub.private, false);

    const privateEntryId = eUnderPrivCat.item._id;
    cloudEnv.changeBeforeQueryUpdate(function (collection, where, patch) {
      if (collection !== 'ledger' || where._id !== privateEntryId || patch.categoryId !== '') return;
      cloudEnv.changeBeforeQueryUpdate(null);
      const stored = cloudEnv.tables.ledger.find(row => row._id === privateEntryId);
      stored._storageRevision = 'concurrent-update';
    });
    await assert.rejects(clientA.store.mutateLedger('deleteCategory', privCatId), { code: 'WRITE_CONFLICT' });
    await assert.rejects(clientA.store.mutateLedger('updateCategory', privCatId, { name: '仍在删除' }), { code: 'WRITE_CONFLICT' });
    const lateEntry = { _id: 'late-ledger-entry', coupleId: rawCatDoc.coupleId, _creatorOpenid: 'openid_A',
      kind: 'entry', who: 'momo', private: false, categoryId: privCatId, amountCents: 100 };
    cloudEnv.changeBeforeQueryUpdate(function (collection, where, patch) {
      if (collection !== 'ledger' || where._id !== privateEntryId || patch.categoryId !== '') return;
      cloudEnv.changeBeforeQueryUpdate(null);
      cloudEnv.tables.ledger.push(lateEntry);
    });
    assert.strictEqual((await clientA.store.mutateLedger('deleteCategory', privCatId)).detachedCount, 1);
    const ownedLedger = await clientA.store.fetchAll('ledger');
    const detachedPrivate = ownedLedger.find(item => item._id === privateEntryId);
    assert.strictEqual(detachedPrivate.categoryId, '');
    assert.strictEqual(detachedPrivate.categoryName, '惊喜礼物');
    assert.strictEqual(detachedPrivate.private, true);
    assert.ok(ownedLedger.some(item => item._id === lateEntry._id));
    clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
    const partnerLedger = await clientB.store.fetchAll('ledger');
    assert.ok(!partnerLedger.some(item => item._id === privateEntryId || item._id === lateEntry._id));

    // A 更新并删除单笔账目
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();
    const updEntry = await clientA.store.mutateLedger('updateEntry', ePub.item._id, {
      type: 'expense',
      amountCents: 2600,
      title: '大碗牛肉面',
      date: '2026-11-24',
      categoryId: eInline.createdCategory._id,
    });
    assert.strictEqual(updEntry.item.amountCents, 2600);
    assert.strictEqual(updEntry.item.categoryId, eInline.createdCategory._id);
    await clientA.store.mutateLedger('deleteEntry', ePub.item._id);
    const aFinal = await clientA.store.fetchAll('ledger');
    assert.strictEqual(aFinal.some(function (x) { return x._id === ePub.item._id; }), false);
  });

  await check('状态背景图片：加密落库、双方换链、留存记录、防伪造与弃用清理', async function () {
    clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
    await clientA.store.ensureSession();

    const bg1 = await clientA.images.save('tmp/st-bg1.jpg', 'status/1-bg1.jpg');
    const bg2 = await clientA.images.save('tmp/st-bg2.jpg', 'status/2-bg2.jpg');
    const orphanBg = await clientA.images.save('tmp/st-orphan.jpg', 'status/3-orphan.jpg');
    const avatarA = await clientA.images.save('tmp/st-av.jpg', 'avatars/me-st.jpg');

    const clock = Date.now;
    let now = clock() + 50000;
    Date.now = () => now++;
    try {
      await clientA.store.saveMyStatus({ kind: 'happy' }, '晴天', bg1);
      assert.strictEqual((await clientA.store.getMediaUrls([bg1])).get(bg1) !== undefined, true);

      // 伴侣 B 可在 statusTa 与 statusHistory 中看到背景图，且可签名换链
      clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
      await clientB.store.ensureSession();
      const profB1 = await clientB.store.loadProfile();
      assert.strictEqual(profB1.statusTa.bgImage, bg1);
      assert.ok(profB1.statusHistory.some((h) => h.who === 'ta' && h.bgImage === bg1));
      assert.strictEqual((await clientB.store.getMediaUrls([bg1])).get(bg1) !== undefined, true);

      // 跨情侣 C 无法签出 A 的状态背景图，也不能植入自己的状态或历史中
      clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
      await clientC.store.ensureSession();
      assert.strictEqual((await clientC.store.getMediaUrls([bg1])).size, 0);
      await assert.rejects(
        clientC.store.saveProfile({ statusMomo: { kind: 'happy', text: '偷图', icon: 'sun', at: now, bgImage: bg1 } }, true),
        /状态背景图路径无效/
      );
      await assert.rejects(
        clientC.store.saveProfile({ statusHistory: [{ who: 'momo', kind: 'happy', text: '偷图', icon: 'sun', at: now, bgImage: bg1 }] }, true),
        /状态背景图路径无效/
      );

      // 非 status/ 路径（如头像路径）也不能被植入 statusMomo / statusHistory
      clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
      await clientA.store.ensureSession();
      await assert.rejects(
        clientA.store.saveProfile({ statusMomo: { kind: 'happy', text: '越权', icon: 'sun', at: now, bgImage: avatarA } }, true),
        /状态背景图路径无效/
      );

      // 更换状态及清除状态后，旧背景图仍保留在 statusHistory 中并可继续换链、受删除保护
      await clientA.store.saveMyStatus({ kind: 'music', text: '听歌' }, '', bg2);
      const cleared = await clientA.store.saveMyStatus(null);
      assert.strictEqual(cleared.statusMomo.kind, 'idle');
      assert.ok(cleared.statusHistory.some((h) => h.bgImage === bg1));
      assert.ok(cleared.statusHistory.some((h) => h.bgImage === bg2));

      clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
      await clientB.store.ensureSession();
      assert.strictEqual((await clientB.store.getMediaUrls([bg1, bg2])).size, 2);

      // 已进入记录的 bg1 受删除保护；未保存的 orphanBg 可被清理
      clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
      await clientA.store.ensureSession();
      cloudEnv.deletedFiles.length = 0;
      await clientA.images.remove(bg1);
      await clientA.images.remove(orphanBg);
      assert.strictEqual(cloudEnv.deletedFiles.includes(bg1), false);
      assert.strictEqual(cloudEnv.deletedFiles.includes(orphanBg), true);
    } finally {
      Date.now = clock;
    }
  });

  await check('时光留声支持云端鉴权加密、胶囊隔离、足迹协同与孤儿清理', async function () {
    const clock = Date.now;
    let now = clock();
    Date.now = () => now;
    try {
      clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
      await clientA.store.ensureSession();
      const sharedVoice = await clientA.images.save('tmp/song.mp3', 'timeline/voice-shared-1.mp3');
      const selfVoice = await clientA.images.save('tmp/secret.m4a', 'timeline/voice-self-1.m4a');
      const futureVoice = await clientA.images.save('tmp/future.wav', 'timeline/voice-capsule-1.wav');
      const orphanVoice = await clientA.images.save('tmp/orphan.mp3', 'timeline/voice-orphan-1.mp3');
      const fpVoice1 = await clientA.images.save('tmp/fp1.mp3', 'timeline/footprint-voice-1.mp3');
      const fpVoice2 = await clientA.images.save('tmp/fp2.aac', 'timeline/footprint-voice-2.aac');

      // 合法留声信笺写入与存储加密校验
      const sharedRec = await clientA.store.addItem('timeline', {
        date: '2026-05-20',
        text: '听一首歌',
        voiceUrl: sharedVoice,
        voiceDuration: 128,
        voiceName: '晚安小曲',
      });
      const rawShared = cloudEnv.tables.timeline.find(r => r._id === sharedRec._id);
      assert.strictEqual(rawShared.voiceUrl, sharedVoice);
      assert.ok(Array.isArray(rawShared.voiceDuration) && rawShared.voiceDuration[0] === 'withme/storage/gcm1');
      assert.ok(Array.isArray(rawShared.voiceName) && rawShared.voiceName[0] === 'withme/storage/gcm1');

      // 非法路径与越界时长拦截
      await assert.rejects(
        clientA.store.addItem('timeline', { date: '2026-05-20', voiceUrl: 'cloud://cloud1-d8gqi5is99e70295c/couples/other/timeline/voice-x.mp3' }),
        /图片引用无效|INVALID_ARGS/
      );
      await assert.rejects(
        clientA.store.addItem('timeline', { date: '2026-05-20', voiceUrl: sharedVoice, voiceDuration: 999 }),
        /图片引用无效|INVALID_ARGS/
      );

      // 私密与未到期时光胶囊保护
      await clientA.store.addItem('timeline', {
        date: '2026-05-20',
        visibility: 'self',
        voiceUrl: selfVoice,
        voiceDuration: 22,
        voiceName: '悄悄话',
      });
      const futureAt = now + 86400 * 1000;
      await clientA.store.addItem('timeline', {
        date: '2026-05-21',
        visibility: 'both',
        visibleAt: futureAt,
        voiceUrl: futureVoice,
        voiceDuration: 45,
        voiceName: '明日留声',
      });

      // 自己可全部签出，另一半只能签出公开留声
      const aUrls = await clientA.store.getMediaUrls([sharedVoice, selfVoice, futureVoice]);
      assert.strictEqual(aUrls.size, 3);

      clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
      await clientB.store.ensureSession();
      const bUrlsBefore = await clientB.store.getMediaUrls([sharedVoice, selfVoice, futureVoice]);
      assert.strictEqual(bUrlsBefore.has(sharedVoice), true);
      assert.strictEqual(bUrlsBefore.has(selfVoice), false);
      assert.strictEqual(bUrlsBefore.has(futureVoice), false);

      // 跨情侣 C 无法访问任何语音
      clientC = makeClientFor('openid_C', cloudEnv, coupleSync.main);
      await clientC.store.ensureSession();
      assert.strictEqual((await clientC.store.getMediaUrls([sharedVoice, selfVoice, futureVoice])).size, 0);

      // 到期后胶囊音频对另一半解锁
      now = futureAt + 1000;
      clientB = makeClientFor('openid_B', cloudEnv, coupleSync.main);
      await clientB.store.ensureSession();
      const bUrlsAfter = await clientB.store.getMediaUrls([sharedVoice, selfVoice, futureVoice]);
      assert.strictEqual(bUrlsAfter.has(sharedVoice), true);
      assert.strictEqual(bUrlsAfter.has(selfVoice), false);
      assert.strictEqual(bUrlsAfter.has(futureVoice), true);

      // 已引用语音受删除保护，孤儿语音可删除
      clientA = makeClientFor('openid_A', cloudEnv, coupleSync.main);
      await clientA.store.ensureSession();
      cloudEnv.deletedFiles.length = 0;
      await clientA.images.remove(sharedVoice);
      await clientA.images.remove(orphanVoice);
      assert.strictEqual(cloudEnv.deletedFiles.includes(sharedVoice), false);
      assert.strictEqual(cloudEnv.deletedFiles.includes(orphanVoice), true);

      // 足迹携带语音创建、替换返回 retiredPhotos、删除回收
      await assert.rejects(
        clientA.store.mutateFootprint('create', '', {
          requestId: 'fpvoicebad1',
          place: '海边',
          date: '2026-05-22',
          photos: [],
          voiceUrl: 'cloud://cloud1-d8gqi5is99e70295c/couples/other/timeline/footprint-voice-1.mp3',
        }),
        /地点、日期或封面无效|INVALID_ARGS/
      );
      const fpCreated = await clientA.store.mutateFootprint('create', '', {
        requestId: 'fpvoiceok1',
        place: '海边',
        date: '2026-05-22',
        photos: [],
        voiceUrl: fpVoice1,
        voiceDuration: 36,
        voiceName: '海浪声',
      });
      assert.strictEqual(fpCreated.item.voiceUrl, fpVoice1);
      const fpUpdated = await clientA.store.mutateFootprint('details', fpCreated.item._id, {
        revision: 0,
        place: '海边',
        date: '2026-05-22',
        photos: [],
        voiceUrl: fpVoice2,
        voiceDuration: 52,
        voiceName: '合唱',
      });
      assert.ok(fpUpdated.retiredPhotos.includes(fpVoice1));
      const fpDeleted = await clientA.store.mutateFootprint('delete', fpCreated.item._id, {
        revision: fpUpdated.footprintRevision,
      });
      assert.ok(fpDeleted.retiredPhotos.includes(fpVoice2));
    } finally {
      Date.now = clock;
    }
  });

  console.log('\n通过 ' + passed + ' 项配对与防串台测试');
}

main().catch(function (err) {
  console.error(err);
  process.exitCode = 1;
});
