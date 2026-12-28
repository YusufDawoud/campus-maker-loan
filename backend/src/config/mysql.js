const mysql = require('mysql2/promise');

let pool;

async function connectMysql() {
  pool = mysql.createPool({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    timezone: 'Z',
  });
  await pool.query('SELECT 1');
}

function getMysqlPool() {
  if (!pool) throw new Error('MySQL pool has not been initialized');
  return pool;
}

async function disconnectMysql() {
  if (pool) await pool.end();
  pool = undefined;
}

module.exports = { connectMysql, disconnectMysql, getMysqlPool };
