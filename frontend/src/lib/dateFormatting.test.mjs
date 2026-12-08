import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, formatDateRange, parseDateValue } from './utils.js';
import { expirationLabel } from './licenseExpiry.js';

test('formatDate formats date-only ISO strings as "Month D, YYYY" without timezone shift', () => {
    assert.equal(formatDate('2026-12-03'), 'December 3, 2026');
    assert.equal(formatDate('2026-01-01'), 'January 1, 2026');
    assert.equal(formatDate('2026-06-15'), 'June 15, 2026');
});

test('formatDate formats full ISO timestamps in Asia/Manila timezone', () => {
    // 2026-12-03T16:30:00Z is 2026-12-04 12:30 AM in Asia/Manila (UTC+8)
    assert.equal(formatDate('2026-12-03T16:30:00Z'), 'December 4, 2026');
    assert.equal(
        formatDate('2026-12-03T06:30:00Z', { includeTime: true }),
        'December 3, 2026 at 2:30 PM'
    );
    assert.equal(
        formatDate('2026-12-03T06:30:45Z', { includeTime: true, showSeconds: true }),
        'December 3, 2026 at 2:30:45 PM'
    );
});

test('formatDate parses backend local AM/PM timestamps (InspectorDashboard scanned_at)', () => {
    assert.equal(
        formatDate('2026-12-03 02:30 PM', { includeTime: true }),
        'December 3, 2026 at 2:30 PM'
    );
    assert.equal(
        formatDate('2026-12-03 12:05 AM', { includeTime: true }),
        'December 3, 2026 at 12:05 AM'
    );
});

test('formatDate handles null, empty, and invalid values with fallback', () => {
    assert.equal(formatDate(null), '—');
    assert.equal(formatDate(''), '—');
    assert.equal(formatDate('not-a-date'), '—');
    assert.equal(formatDate(null, { fallback: 'No data' }), 'No data');
});

test('formatDateRange formats single-day and multi-day ranges', () => {
    assert.equal(formatDateRange('2026-12-03', '2026-12-03', ' → '), 'December 3, 2026');
    assert.equal(
        formatDateRange('2026-12-01', '2026-12-03', ' → '),
        'December 1, 2026 → December 3, 2026'
    );
    assert.equal(
        formatDateRange('2026-12-01', '2026-12-03', ' to '),
        'December 1, 2026 to December 3, 2026'
    );
    assert.equal(formatDateRange(null, null), '—');
});

test('parseDateValue handles YYYY-MM year-month strings safely', () => {
    const parsed = parseDateValue('2026-12');
    assert.ok(parsed instanceof Date);
    assert.equal(parsed.getUTCFullYear(), 2026);
    assert.equal(parsed.getUTCMonth(), 11);
});

test('expirationLabel uses long human-readable date when more than 30 days away', () => {
    const today = new Date(2026, 0, 1); // Jan 1, 2026
    assert.equal(expirationLabel('2026-12-03', today), 'Expires December 3, 2026');
});
