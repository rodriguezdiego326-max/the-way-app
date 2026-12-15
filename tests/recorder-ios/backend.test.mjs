import {test} from 'node:test';
import assert from 'node:assert/strict';
import {owner,peer,state,isSermonAccountErasureActive} from './backend.mjs';

test('legacy synthetic account-erasure guard is exact owner scoped',()=>{
  assert.equal(isSermonAccountErasureActive(owner),false);
  assert.equal(isSermonAccountErasureActive(peer),false);
  state.erasingOwners.add(owner);
  try {
    assert.equal(isSermonAccountErasureActive(owner),true);
    assert.equal(isSermonAccountErasureActive(peer),false);
    state.user=peer;
    assert.equal(isSermonAccountErasureActive(owner),true);
    assert.equal(isSermonAccountErasureActive(peer),false);
  } finally {
    state.user=owner;
    state.erasingOwners.clear();
  }
  assert.equal(isSermonAccountErasureActive(owner),false);
});
