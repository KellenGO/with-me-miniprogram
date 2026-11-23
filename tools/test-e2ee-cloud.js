const assert = require('assert');
const crypto = require('crypto');
const { createHandler } = require('./e2ee-message/cloudfunctions/withmeE2eeTest/server.js');
const messages = require('./e2ee-message/messages.js');
const { appid } = require('./e2ee-message/project.config.json');

function makeDatabase() {
  const rows = [];
  let touched = 0;
  function where(filter) {
    const matching = () => rows.filter(row => Object.keys(filter).every(key => {
      const value = filter[key];
      return value && value.lte !== undefined ? row[key] <= value.lte : row[key] === value;
    }));
    const query = {
      limit: () => query,
      orderBy: () => query,
      get: async () => { touched += 1; return { data: structuredClone(matching()) }; },
      update: async ({ data }) => {
        touched += 1;
        const matches = matching();
        matches.forEach(row => Object.assign(row, data));
        return { stats: { updated: matches.length } };
      },
    };
    return query;
  }
  return {
    rows: rows,
    command: { lte: (value) => ({ lte: value }) },
    operations: () => touched,
    collection: (name) => {
      assert.strictEqual(name, 'withme_e2ee_test');
      return {
        where,
        add: async ({ data }) => {
          touched += 1;
          const id = data._id || 'record-' + rows.length;
          assert.ok(!rows.some(row => row._id === id));
          rows.push(structuredClone(Object.assign({}, data, { _id: id })));
          return { _id: id };
        },
      };
    },
  };
}

async function main() {
  const db = makeDatabase();
  const code = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(code).digest('hex');
  const calls = [];
  const cloudFiles = new Map();
  let downloads = 0;
  const env = messages.SHARED_TEST_ENV;
  const handlerFor = (openid, app = appid) => createHandler(db, () => ({ APPID: app, OPENID: openid }), hash);

  function makeDevice(openid, files = new Map()) {
    const handler = handlerFor(openid);
    const storage = new Map();
    return messages.createClient({
      cloud: {
        init: (options) => assert.strictEqual(options.env, env),
        callFunction: async (request) => {
          assert.strictEqual(request.name, 'withmeE2eeTest');
          assert.strictEqual(request.config.env, env);
          calls.push(request.data);
          return { result: await handler(request.data) };
        },
        uploadFile: async ({ config, cloudPath, filePath }) => {
          assert.strictEqual(config.env, env);
          assert.match(cloudPath, /^withme-e2ee-test\/[0-9a-f]{32}\/[0-9a-f]{32}\.bin$/);
          const fileID = 'cloud://' + env + '.test-bucket/' + cloudPath;
          cloudFiles.set(fileID, files.get(filePath).slice(0));
          return { fileID };
        },
        downloadFile: async ({ config, fileID }) => {
          assert.strictEqual(config.env, env);
          assert.ok(cloudFiles.has(fileID));
          const tempFilePath = '/download-' + ++downloads;
          files.set(tempFilePath, cloudFiles.get(fileID).slice(0));
          return { tempFilePath };
        },
      },
      env: { USER_DATA_PATH: '/device' },
      getFileSystemManager: () => ({
        stat: ({ path, success, fail }) => files.has(path) ? success({ stats: { size: files.get(path).byteLength } }) : fail(new Error('File missing')),
        readFile: ({ filePath, success, fail }) => files.has(filePath) ? success({ data: files.get(filePath).slice(0) }) : fail(new Error('File missing')),
        writeFile: ({ filePath, data, success }) => { files.set(filePath, data.slice(0)); success(); },
        unlink: ({ filePath, success }) => { files.delete(filePath); success(); },
      }),
      getStorageSync: (name) => storage.get(name),
      setStorageSync: (name, value) => storage.set(name, value),
      arrayBufferToBase64: (buffer) => Buffer.from(buffer).toString('base64'),
      base64ToArrayBuffer: (value) => Uint8Array.from(Buffer.from(value, 'base64')).buffer,
      getRandomValues: (request) => request.success({ randomValues: Uint8Array.from(crypto.randomBytes(request.length)).buffer }),
    }, env, code);
  }

  assert.strictEqual((await handlerFor('stranger')({ action: 'getSession' })).ok, false);
  assert.strictEqual((await handlerFor('stranger', 'different-app')({ action: 'getSession', accessCode: code })).ok, false);
  assert.strictEqual(db.operations(), 0);

  const filesA = new Map();
  const filesB = new Map();
  const a = makeDevice('A', filesA);
  const b = makeDevice('B', filesB);
  const match = await a.createSpace();
  assert.match(match.coupleId, /^[0-9a-f]{32}$/);
  await assert.rejects(b.joinSpace('bad'), /匹配码无效/);
  const sessionB = await b.joinSpace(match.inviteCode);
  const sessionA = await a.getSession();
  const outsider = makeDevice('C');
  await assert.rejects(outsider.joinSpace(match.inviteCode), /测试空间已满/);
  assert.strictEqual((await outsider.getSession()).paired, false);

  await a.publishDevice(sessionA);
  await a.publishDevice(sessionA);
  await b.publishDevice(sessionB);
  const codeA = (await a.getPairing(sessionA)).code;
  const codeB = (await b.getPairing(sessionB)).code;
  const keyA = await a.confirmDevice(sessionA, codeB);
  const keyB = await b.confirmDevice(sessionB, codeA);
  assert.strictEqual(keyA, keyB);

  const body = '仅限测试 🐾';
  const saved = await a.sendMessage(sessionA, keyA, body);
  assert.strictEqual((await b.readMessages(sessionB, keyB))[0].text, body);
  const directA = handlerFor('A');
  const directC = handlerFor('C');
  const request = { accessCode: code, action: 'addItem', collection: 'message' };
  assert.strictEqual((await directA({ ...request, data: { text: body, encrypted: saved.encrypted } })).ok, false);
  assert.strictEqual((await directA({ ...request, collection: 'timeline', data: { encrypted: saved.encrypted } })).ok, false);
  assert.strictEqual((await directA({ ...request, data: { keyOffer: { version: 1, publicKey: Buffer.alloc(32).toString('base64') } } })).ok, false);
  assert.strictEqual((await directC({ ...request, action: 'fetchAll' })).ok, false);
  assert.strictEqual(db.rows.length, 2);
  assert.deepStrictEqual(db.rows[1].encrypted, saved.encrypted);

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPc0AAAAASUVORK5CYII=', 'base64');
  filesA.set('/sample.png', Uint8Array.from(png).buffer);
  const original = await a.uploadImage(sessionA, '/sample.png');
  const thumbnail = await a.uploadImage(sessionA, '/sample.png');
  assert.notStrictEqual(original.fileKey, thumbnail.fileKey);
  assert.notStrictEqual(original.fileID, thumbnail.fileID);
  assert.deepStrictEqual(Array.from(filesA.keys()), ['/sample.png']);
  cloudFiles.forEach(function (packet) { assert.strictEqual(Buffer.from(packet).includes(png), false); });

  const contents = {
    timeline: { title: '测试书信', text: '测试正文', photos: [original], journal: { layers: [{ kind: 'sticker', x: 50 }] } },
    footprint: { place: '测试地点', latitude: 12.345, longitude: 67.89, note: '测试足迹' },
    milestone: { title: '测试纪念日', date: '2026-03-04', cover: original },
    album: { name: '测试相册' },
    photo: { name: '测试相片', original, thumbnail },
    course: { name: '测试课程', room: 'A204', weeks: '1-16周' },
    schedule: { termStart: '2026-03-02', periods: [{ start: '08:00', end: '08:45' }] },
    profile: { nickname: '测试昵称', bio: '测试简介', avatar: thumbnail },
    status: { text: '测试状态', at: 1200 },
  };
  assert.strictEqual((await directC({ accessCode: code, action: 'fetchAll', collection: 'content' })).ok, false);
  for (const [type, data] of Object.entries(contents)) await a.sendContent(sessionA, type, data);
  const received = await b.readContents(sessionB);
  for (const item of received) assert.deepStrictEqual(item.data, contents[item.type]);
  assert.strictEqual(received.length, Object.keys(contents).length);
  assert.ok(received.every(item => !item.mine));

  const photo = received.find(item => item.type === 'photo').data;
  assert.deepStrictEqual(Buffer.from(await b.readImage(sessionB, photo.thumbnail)), png);
  assert.deepStrictEqual(Buffer.from(await b.readImage(sessionB, photo.thumbnail)), png);
  assert.strictEqual(downloads, 1);
  const restarted = makeDevice('B', filesB);
  await restarted.recoverKey(sessionB, keyB);
  assert.deepStrictEqual(Buffer.from(await restarted.readImage(sessionB, photo.thumbnail)), png);
  assert.strictEqual(downloads, 1);
  assert.deepStrictEqual(Buffer.from(await b.readImage(sessionB, photo.original)), png);
  assert.strictEqual(downloads, 2);
  assert.ok(Array.from(filesB.keys()).every(path => path.startsWith('/device/withme-e2ee-image-cache-')));
  filesB.forEach(function (packet) { assert.strictEqual(Buffer.from(packet).includes(png), false); });
  await assert.rejects(b.readImage(sessionB, { ...photo.original, fileID: 'cloud://other/project.png' }), /不属于测试空间/);
  const freshReader = makeDevice('B');
  await freshReader.recoverKey(sessionB, keyB);
  const tamperedPhoto = new Uint8Array(cloudFiles.get(photo.original.fileID));
  tamperedPhoto[tamperedPhoto.length - 1] ^= 0x01;
  await assert.rejects(freshReader.readImage(sessionB, photo.original), /密文校验失败/);

  const ownerNote = { text: '模拟私密日记' };
  const privateRecord = await a.sendContent(sessionA, 'timeline', ownerNote, { audience: 'self' });
  const ownerContent = (await a.readContents(sessionA)).find(row => row.id === privateRecord._id);
  assert.deepStrictEqual(ownerContent.data, ownerNote);
  assert.ok(!(await directA({ accessCode: code, action: 'addItem', collection: 'content', data: { text: ownerNote.text } })).ok);
  const fromB = () => handlerFor('B')({ accessCode: code, action: 'fetchAll', collection: 'content' });
  assert.ok(!(await fromB()).list.some(row => row._id === privateRecord._id));
  const storedPrivate = db.rows.find(row => row._id === privateRecord._id);
  storedPrivate.audience = 'both';
  assert.deepStrictEqual((await b.readContents(sessionB)).find(row => row.id === privateRecord._id), {
    id: privateRecord._id, unreadable: true,
  });
  storedPrivate.audience = 'self';

  const ownerRecovery = a.privateRecoveryCode(sessionA);
  const rebootedOwner = makeDevice('A');
  assert.notStrictEqual(ownerRecovery.slice(-44), keyA);
  await rebootedOwner.recoverKey(sessionA, keyA);
  assert.deepStrictEqual((await rebootedOwner.readContents(sessionA)).find(row => row.id === privateRecord._id), {
    id: privateRecord._id, unreadable: true,
  });
  await assert.rejects(b.recoverPrivateKey(sessionB, ownerRecovery), /无法解密此空间的私密内容/);
  await assert.rejects(rebootedOwner.recoverPrivateKey(sessionA, keyA), /请输入私密内容恢复码/);
  const wrongRecovery = ownerRecovery.slice(0, -44) + keyA;
  await assert.rejects(rebootedOwner.recoverPrivateKey(sessionA, wrongRecovery), /无法解密此空间的私密内容/);
  assert.strictEqual(rebootedOwner.privateRecoveryCode(sessionA), '');
  await rebootedOwner.recoverPrivateKey(sessionA, ownerRecovery);
  assert.deepStrictEqual(calls[calls.length - 1], { action: 'fetchAll', collection: 'content', audience: 'self', accessCode: code });
  assert.deepStrictEqual((await rebootedOwner.readContents(sessionA)).find(row => row.id === privateRecord._id).data, ownerNote);

  const actualNow = Date.now;
  try {
    let now = actualNow();
    Date.now = () => now;
    const timedContent = { text: '模拟定时信件' };
    const timed = await a.sendContent(sessionA, 'timeline', timedContent, { availableAt: now + 2000 });
    assert.ok((await a.readContents(sessionA)).some(row => row.id === timed._id));
    assert.ok(!(await fromB()).list.some(row => row._id === timed._id));
    now += 2000;
    assert.deepStrictEqual((await b.readContents(sessionB)).find(row => row.id === timed._id).data, timedContent);
  } finally {
    Date.now = actualNow;
  }

  [db.rows, calls].forEach(function (recorded) {
    const dump = JSON.stringify(recorded);
    [body, keyA, ownerRecovery.slice(-44), original.fileKey, thumbnail.fileKey, original.fileID, '测试地点', '测试简介', '测试课程', ownerNote.text, '模拟定时信件'].forEach(function (value) {
      assert.ok(!dump.includes(value));
    });
  });
  assert.ok(!JSON.stringify(db.rows).includes(code));
  console.log('✔ 设备配对、私密恢复、定时内容、九类加密记录、图片完整性和重启缓存通过');
}

main().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
