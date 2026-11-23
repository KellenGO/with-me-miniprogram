const cloud = require('wx-server-sdk');
const { createHandler } = require('./server.js');
const { sha256 } = require('./access.local.json');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = createHandler(cloud.database(), function () { return cloud.getWXContext(); }, sha256);
