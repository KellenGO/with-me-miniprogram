const fs = require('fs');
const path = require('path');

module.exports = function readWxml(file) {
  return fs.readFileSync(file, 'utf8').replace(/<include\s+src="([^"]+)"\s*\/>/g, function (_, src) {
    return readWxml(path.resolve(path.dirname(file), src));
  });
};
