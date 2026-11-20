import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveMobileTrace } from '../renderer/mobile-export.ts';

test('native trace export preserves multi-chunk UTF-8 and waits for the actual save result', async () => {
  const chunks = [];
  const text = JSON.stringify({ goal: '独立浏览器 🚀', history: ['记录'.repeat(50000)] });
  let received = 0, saves = 0, releases = 0;
  const result = await saveMobileTrace({
    beginExport: async ({name}) => { assert.equal(name, 'jev-browser-trace.json'); return {id:'export'}; },
    appendExport: async ({id,offset,data}) => {
      assert.equal(id,'export');assert.equal(offset,received);
      const bytes=Buffer.from(data,'base64');assert.ok(bytes.length<=65536);
      chunks.push(bytes);received+=bytes.length;return {received};
    },
    saveExport: async () => { saves++;return {name:'jev-browser-trace.json',bytesWritten:received}; },
    abortExport: async () => { releases++; },
  }, text);
  assert.ok(chunks.length>1);
  assert.equal(Buffer.concat(chunks).toString('utf8'),text);
  assert.equal(result.bytesWritten,Buffer.byteLength(text));
  assert.equal(saves,1);assert.equal(releases,1);
});

test('canceled or incomplete native saves remain failures and release staging', async () => {
  let released = 0;
  const files = {
    beginExport: async () => ({id:'export'}),
    appendExport: async ({data}) => ({received:Buffer.from(data,'base64').length}),
    saveExport: async () => { throw Object.assign(new Error('Canceled'),{code:'JEV_EXPORT_CANCELED'}); },
    abortExport: async () => { released++; },
  };
  await assert.rejects(saveMobileTrace(files,'{}'),{code:'JEV_EXPORT_CANCELED'});
  await assert.rejects(saveMobileTrace({...files,saveExport:async()=>({name:'trace.json',bytesWritten:1})},'{}'),/not completely saved/);
  assert.equal(released,2);
});

test('an out-of-order native write is not retried or sent to the Save screen', async () => {
  let writes=0,saves=0,releases=0;
  await assert.rejects(saveMobileTrace({
    beginExport:async()=>({id:'export'}),
    appendExport:async()=>{writes++;return {received:0};},
    saveExport:async()=>{saves++;return {name:'trace.json',bytesWritten:2};},
    abortExport:async()=>{releases++;},
  },'{}'),/incomplete/);
  assert.equal(writes,1);assert.equal(saves,0);assert.equal(releases,1);
});
