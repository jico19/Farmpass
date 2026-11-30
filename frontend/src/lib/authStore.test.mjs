import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import axios from 'axios';
import { accountSnapshot, claimAccount, endAccount, matchesAccount } from './browserAccount.js';

test('latest login wins and logout invalidates pending logins and suspended tabs', async () => {
    const storage = () => {
        const values = new Map();
        return { getItem: (key) => values.get(key) ?? null,
            setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
    };
    globalThis.localStorage = storage();
    globalThis.sessionStorage = storage();
    const cookies = new Map();
    const documentListeners = {};
    Object.defineProperty(globalThis, 'document', { configurable: true, value: {
        get cookie() { return [...cookies].map(([key, value]) => `${key}=${value}`).join('; '); },
        set cookie(value) {
            const [pair] = value.split(';');
            const separator = pair.indexOf('=');
            cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1));
        },
        querySelectorAll: () => [],
        addEventListener: (name, action) => { documentListeners[name] = action; },
    } });
    Object.defineProperty(globalThis, 'navigator', { configurable: true,
        value: { locks: { request: async (_name, action) => action() } } });
    const listeners = {};
    globalThis.window = { addEventListener: (name, action) => { listeners[name] = action; } };
    const originalPost = axios.post;
    const originalError = console.error;
    console.error = () => {};
    const token = (id) => `header.${btoa(JSON.stringify({ id, username: `user${id}`, role: 'Farmer' }))}.signature`;
    axios.post = async (_url, credentials) => {
        if (credentials.username === 'invalid') throw new Error('Invalid credentials');
        return { data: { access: token(credentials.id), refresh: `refresh${credentials.id}` } };
    };
    let source = await readFile(new URL('../store/authStore.js', import.meta.url), 'utf8');
    for (const specifier of ['zustand', 'zustand/middleware', 'axios']) {
        source = source.replace(`from '${specifier}'`, `from '${import.meta.resolve(specifier)}'`);
    }
    source = source.replace("from '../lib/browserAccount'", `from '${new URL('./browserAccount.js', import.meta.url)}'`)
        .replace("from '../lib/connection'", `from '${new URL('./connection.js', import.meta.url)}'`)
        .replaceAll('import.meta.env.VITE_BASE_URL', "'http://test'");
    try {
        const { default: store } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
        await store.getState().login({ id: 1 });
        const first = { user: store.getState().user, sessionId: store.getState().sessionId };
        await store.getState().login({ id: 2 });
        assert.equal(store.getState().user.id, 2);
        assert.notEqual(store.getState().sessionId, first.sessionId);
        assert.equal(matchesAccount(first), false);
        await assert.rejects(store.getState().login({ username: 'invalid' }), /Invalid credentials/);
        assert.equal(store.getState().user.id, 2);
        assert.ok(sessionStorage.getItem('auth-context').includes('refresh2'));
        assert.equal(accountSnapshot().includes('refresh'), false);
        const pending = Promise.withResolvers();
        axios.post = () => pending.promise;
        const login = store.getState().login({ id: 1 });
        await store.getState().logout();
        pending.resolve({ data: { access: token(1), refresh: 'oldRefresh' } });
        await assert.rejects(login, /session ended/);
        assert.equal(store.getState().access, null);
        // A suspended tab must discard its copied tokens when it resumes.
        const sessionId = claimAccount(1, accountSnapshot());
        store.setState({ user: { id: 1 }, access: token(1), sessionId, isAuthenticated: true });
        endAccount();
        documentListeners.visibilitychange();
        assert.equal(store.getState().isAuthenticated, false);
        assert.equal(store.getState().access, null);
    } finally {
        axios.post = originalPost;
        console.error = originalError;
    }
});
