import {DatabaseSync} from 'node:sqlite';
export function createDatabase(file) {
  const db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  function prepare(sql){let values=[];const q={bind(...v){values=v.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return q;},async first(){return db.prepare(sql).get(...values)||null;},async all(){return {results:db.prepare(sql).all(...values)};},runSync(){const r=db.prepare(sql).run(...values);return {meta:{changes:Number(r.changes)}};},async run(){return q.runSync();}};return q;}
  return {raw:db,prepare,async batch(statements){db.exec('BEGIN');try{const results=statements.map(statement=>statement.runSync());db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}},close(){db.close();}};
}
