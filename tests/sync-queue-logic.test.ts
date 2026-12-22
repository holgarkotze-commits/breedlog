import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePendingSyncItems, type SyncQueueItem } from '../client/src/lib/indexeddb';

function makeItem(partial: Partial<SyncQueueItem>): SyncQueueItem {
  return {
    id: partial.id ?? 'id-' + Math.random(),
    action: partial.action ?? 'update',
    entity: partial.entity ?? 'animals',
    data: partial.data ?? { id: 1 },
    operationId: partial.operationId,
    tempId: partial.tempId,
    timestamp: partial.timestamp ?? Date.now(),
    synced: 0,
    failedAttempts: partial.failedAttempts,
  };
}

test('mergePendingSyncItems collapses duplicate updates for same record', () => {
  const existing = [
    makeItem({ id: 'u1', action: 'update', data: { id: 5, name: 'Old' }, timestamp: 100 }),
    makeItem({ id: 'u2', action: 'update', data: { id: 5, notes: 'Note' }, timestamp: 200 }),
  ];

  const result = mergePendingSyncItems(existing, {
    action: 'update',
    entity: 'animals',
    data: { id: 5, name: 'Newest' },
  });

  assert.equal(result.skipInsert, true);
  assert.ok(result.upsertExisting);
  assert.equal((result.upsertExisting!.data as any).name, 'Newest');
  assert.equal((result.upsertExisting!.data as any).notes, 'Note');
  assert.deepEqual(result.deleteIds, ['u1']);
});

test('mergePendingSyncItems deduplicates create for same tempId', () => {
  const existing = [
    makeItem({ id: 'c1', action: 'create', tempId: -123, data: { tagId: 'A-1' }, timestamp: 100 }),
  ];

  const result = mergePendingSyncItems(existing, {
    action: 'create',
    entity: 'animals',
    tempId: -123,
    data: { tagId: 'A-1' },
  });

  assert.equal(result.skipInsert, true);
  assert.deepEqual(result.deleteIds, []);
});

test('mergePendingSyncItems deduplicates create for same operationId', () => {
  const existing = [
    makeItem({ id: 'c-op-1', action: 'create', operationId: 'op-123', tempId: -999, data: { tagId: 'A-9' }, timestamp: 100 }),
  ];

  const result = mergePendingSyncItems(existing, {
    action: 'create',
    entity: 'animals',
    operationId: 'op-123',
    tempId: -1000,
    data: { tagId: 'A-9' },
  });

  assert.equal(result.skipInsert, true);
  assert.deepEqual(result.deleteIds, []);
});

test('mergePendingSyncItems makes delete supersede updates/deletes for same target', () => {
  const existing = [
    makeItem({ id: 'u1', action: 'update', data: { id: 9, name: 'x' }, timestamp: 100 }),
    makeItem({ id: 'd1', action: 'delete', data: { id: 9 }, timestamp: 120 }),
    makeItem({ id: 'u2', action: 'update', data: { id: 10, name: 'y' }, timestamp: 130 }),
  ];

  const result = mergePendingSyncItems(existing, {
    action: 'delete',
    entity: 'animals',
    data: { id: 9 },
  });

  assert.equal(result.skipInsert, false);
  assert.deepEqual(result.deleteIds.sort(), ['d1', 'u1']);
});

test('mergePendingSyncItems cancels pending create when same temp animal is deleted before sync', () => {
  const existing = [
    makeItem({ id: 'c1', action: 'create', tempId: -55, data: { id: -55, tagId: 'TEMP-55' }, timestamp: 100 }),
    makeItem({ id: 'u1', action: 'update', tempId: -55, data: { id: -55, notes: 'edited' }, timestamp: 110 }),
  ];

  const result = mergePendingSyncItems(existing, {
    action: 'delete',
    entity: 'animals',
    tempId: -55,
    data: { id: -55 },
  });

  assert.equal(result.skipInsert, true);
  assert.deepEqual(result.deleteIds.sort(), ['c1', 'u1']);
});

test('editing a pending sale keeps it ahead of the replacement queued after it', () => {
  const sale = makeItem({ data: { id: 1, status: 'sold' }, timestamp: 100 });
  const next = makeItem({ action: 'create', tempId: -2, data: { id: -2 }, timestamp: 200 });
  const merged = mergePendingSyncItems([sale, next], {
    action: 'update', entity: 'animals', data: { id: 1, notes: 'Sale confirmed' },
  });
  assert.equal(merged.upsertExisting?.timestamp, sale.timestamp);
  assert.deepEqual(merged.upsertExisting?.data, { id: 1, status: 'sold', notes: 'Sale confirmed' });
});

for (const parent of ['damId', 'sireId']) {
  test('keep the original sale when a later ' + parent + ' depends on an offline replacement', () => {
    const sale = makeItem({ id: 'sale', data: { id: 1, status: 'Sold', notes: 'original' }, timestamp: 100 });
    const next = makeItem({ action: 'create', tempId: -2, data: { id: -2 }, timestamp: 200 });
    const link = makeItem({ id: 'link', data: { id: 1, [parent]: -2 }, timestamp: 300 });
    const separate = mergePendingSyncItems([sale, next], link);
    assert.deepEqual(separate, { deleteIds: [], skipInsert: false });
    for (const patch of [{ notes: 'edited' }, { [parent]: null }]) {
      const updated = mergePendingSyncItems([sale, next, link], {
        action: 'update', entity: 'animals', data: { id: 1, ...patch },
      });
      assert.deepEqual(updated.deleteIds, []);
      assert.equal(updated.upsertExisting?.id, 'link');
      assert.deepEqual(updated.upsertExisting?.data, { id: 1, [parent]: -2, ...patch });
      assert.ok(updated.upsertExisting!.timestamp > next.timestamp);
    }
  });
}
