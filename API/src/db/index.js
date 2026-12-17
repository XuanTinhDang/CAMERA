const sql = require('mssql');
const config = require('../config');

let poolPromise = null;
function getPool() {
  if (!poolPromise) {
    poolPromise = Promise.resolve()
      .then(() => new sql.ConnectionPool(config.db).connect())
      .catch((err) => {
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}

module.exports = { sql, getPool };
