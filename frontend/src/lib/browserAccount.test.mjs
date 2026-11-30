import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountSnapshot, accountTransition, claimAccount, endAccount, matchesAccount } from './browserAccount.js';

test('concurrent claims keep the snapshot guard, later login wins, browser close drops the marker', async () => {
    const jar = new Map();
    Object.defineProperty(globalThis, 'document', { configurable: true, value: {
        get cookie() { return [...jar].map(([key, value]) => `${key}=${value}`).join('; '); },
        set cookie(value) {
            const [pair] = value.split(';');
            const separator = pair.indexOf('=');
            jar.set(pair.slice(0, separator).trim(), pair.slice(separator + 1));
        },
    } });
    let queue = Promise.resolve();
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
        locks: { request: (_name, action) => {
            const result = queue.then(action);
            queue = result.catch(() => {});
            return result;
        } },
    } });

    const snapshot = accountSnapshot();
    const results = await Promise.allSettled([
        accountTransition(() => claimAccount(1, snapshot)),
        accountTransition(() => claimAccount(2, snapshot)),
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /session ended/);

    const a = { user: { id: 1 }, sessionId: results[0].value };
    assert.ok(matchesAccount(a));
    assert.equal(claimAccount(1, accountSnapshot()), a.sessionId);
    const b = { user: { id: 2 }, sessionId: claimAccount(2, accountSnapshot()) };
    assert.ok(matchesAccount(b));
    assert.equal(matchesAccount(a), false);

    const pending = accountSnapshot();
    endAccount();
    assert.equal(matchesAccount(b), false);
    assert.throws(() => claimAccount(1, pending), /session ended/);

    jar.clear();
    assert.equal(accountSnapshot(), null);
    const c = { user: { id: 3 }, sessionId: claimAccount(3, accountSnapshot()) };
    assert.ok(matchesAccount(c));
    assert.equal(matchesAccount(b), false);
    assert.equal(accountSnapshot().includes('access'), false);

    navigator.locks = undefined;
    await assert.rejects(accountTransition(() => {}), /HTTPS or localhost/);
});
