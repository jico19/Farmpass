export const ACCOUNT_KEY = 'farmpass-active-account';

function readAccountCookie() {
    const entry = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${ACCOUNT_KEY}=`));
    return entry ? decodeURIComponent(entry.slice(ACCOUNT_KEY.length + 1)) : null;
}

function writeAccountCookie(marker) {
    document.cookie = `${ACCOUNT_KEY}=${encodeURIComponent(JSON.stringify(marker))}; path=/; SameSite=Lax`;
}

export const accountSnapshot = () => readAccountCookie();
export const activeAccount = () => {
    try { return JSON.parse(accountSnapshot()); } catch { return null; }
};

export function accountError(message = 'Your session ended. Please sign in again.') {
    return Object.assign(new Error(message), { code: 'ERR_CANCELED', userMessage: message });
}

export async function accountTransition(action) {
    if (!navigator.locks) {
        throw accountError('Secure browser sessions require HTTPS or localhost and a browser supporting Web Locks.');
    }
    return navigator.locks.request('farmpass-account', action);
}

export function claimAccount(userId, expectedSnapshot) {
    if (accountSnapshot() !== expectedSnapshot) throw accountError();
    const current = activeAccount();
    const marker = current?.userId != null && String(current.userId) === String(userId)
        ? current
        : { userId, sessionId: crypto.randomUUID() };
    writeAccountCookie(marker);
    return marker.sessionId;
}

export function endAccount() {
    writeAccountCookie({ userId: null, sessionId: crypto.randomUUID() });
}

export function matchesAccount(state) {
    const marker = activeAccount();
    return Boolean(state?.sessionId && state?.user && marker?.userId != null &&
        marker.sessionId === state.sessionId && String(marker.userId) === String(state.user.id));
}
