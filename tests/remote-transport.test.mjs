import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRemoteTransport} from '../renderer/remote-transport.ts';

function scope(invoke,controller=new AbortController()){
  return {signal:controller.signal,viewKey:'test',client:{integration:{
    listCatalog:async()=>[{integrationId:'jev.browser.v1',available:true,permittedOperations:['state'],targetRef:'pc-workspace'}],invoke,
  }}};
}
const envelope=value=>({status:'completed',resultJson:JSON.stringify({ok:true,value})});

test('an unconfirmed browser mutation is never submitted a second time',async()=>{
  const calls=[];const transport=await createRemoteTransport(scope(async input=>{calls.push(input);throw new Error('Delivery lost after submission');}));
  await assert.rejects(transport.command('act',{fingerprint:'observed-page'}),/Delivery lost/);
  assert.equal(calls.length,1);assert.equal(calls[0].operation,'act');
});

test('retiring a scope ends result observation without stopping or restarting PC work',async()=>{
  const controller=new AbortController(),calls=[];
  const transport=await createRemoteTransport(scope(async input=>{
    calls.push(input.operation);
    if(input.operation==='auto')return envelope({requestId:JSON.parse(input.inputJson).requestId});
    controller.abort();return envelope({phase:'running'});
  },controller));
  await assert.rejects(transport.command('auto',{}));
  assert.deepEqual(calls,['auto','command.read']);
});

test('lost workspace observation exposes uncertainty instead of a success state',async()=>{
  let report;const issue=new Promise(resolve=>{report=resolve;});let received=0;
  const transport=await createRemoteTransport(scope(async()=>{throw new Error('Provider unavailable');}),report);
  const stop=transport.onState(()=>{received++;});
  assert.match(await issue,/active task may still be running/);stop();assert.equal(received,0);
});
