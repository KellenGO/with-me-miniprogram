const { canonicalJson } = require('./codec.js');

function recordBinding(job, record) {
  return ['withme-record', job.spaceId, job.generation, record.collection, record.id,
    record.owner, record.audience, record.availableAt];
}

function recordKey(record) {
  return canonicalJson([record.collection, record.id]);
}

function sameSource(left, right) {
  return left.sourceRevision === right.sourceRevision && left.owner === right.owner &&
    left.audience === right.audience && left.availableAt === right.availableAt;
}

function validatePlan(job) {
  if (!job || !job.spaceId || !job.generation || !Array.isArray(job.records)) throw new Error('迁移清单无效');
  const seen = new Set();
  job.records.forEach(function (record) {
    const identity = recordKey(record);
    if (seen.has(identity) || !record.id || !record.collection || !record.sourceRevision || !record.owner ||
        !['shared', 'private'].includes(record.audience) || !Number.isSafeInteger(record.availableAt) || record.availableAt < 0 ||
        (record.audience === 'private' && record.availableAt !== 0) || !record.data || typeof record.data !== 'object') {
      throw new Error('迁移记录的版本或可见性无效');
    }
    seen.add(identity);
  });
}

/**
 * Stages and verifies the current member's records. The caller keeps serving
 * legacy data until every member's snapshot has passed the cutover check.
 */
async function stageMigration(job, services) {
  validatePlan(job);
  const verified = [];
  let written = 0;
  for (const record of job.records) {
    const binding = recordBinding(job, record);
    const key = await services.keyFor(record);
    const previous = await services.readStaged(record);
    const expected = canonicalJson(record.data);
    if (previous && sameSource(previous, record)) {
      const copy = services.codec.open(binding, previous.sealed, key);
      if (!copy || canonicalJson(copy.data) !== expected) throw new Error('已有密文副本与旧记录不一致');
      await services.verifyMedia(job, record, copy.media);
    } else {
      const media = await services.prepareMedia(job, record);
      const sealed = await services.codec.seal(binding, { data: record.data, media }, key);
      // Stage receives identity, revision and ciphertext only.
      await services.stage({
        collection: record.collection, id: record.id, owner: record.owner,
        sourceRevision: record.sourceRevision, audience: record.audience,
        availableAt: record.availableAt, sealed,
      });
      const stored = await services.readStaged(record);
      const copy = stored && sameSource(stored, record) ? services.codec.open(binding, stored.sealed, key) : null;
      if (!copy || canonicalJson(copy.data) !== expected) {
        throw new Error('无法验证写入后的密文副本');
      }
      await services.verifyMedia(job, record, copy.media);
      written += 1;
    }
    verified.push({ collection: record.collection, id: record.id, sourceRevision: record.sourceRevision });
  }
  return { verified, written };
}

module.exports = { stageMigration, recordBinding };
