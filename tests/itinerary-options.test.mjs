import assert from 'node:assert/strict';
import test from 'node:test';
import { groupStopSchedule, groupTripSchedule, filterTripSchedule, isItineraryOption, stopItemCounts, joinItineraryDetails, splitItineraryDetails } from '../lib/itinerary.ts';

const item = (id, overrides = {}) => ({ id, stopId: 'a', title: id, plannedOn: '2026-11-02', plannedTime: '16:30', endsOn: '', endsTime: '', category: 'shop', status: 'planned', position: 0, ...overrides });
const stop = (items) => ({ id: 'a', tripId: 't', cityName: 'Austin', startsOn: '2026-11-02', endsOn: '2026-11-03', position: 0, items });

test('dated ideas with legacy times never occupy the itinerary or its counts', () => {
  const items = [item('outlet'), item('restaurant', { status: 'idea' }), item('store', { status: 'idea', plannedOn: '' })];
  const schedule = groupStopSchedule(stop(items));
  assert.deepEqual(schedule.days[0].items.map(i => i.id), ['outlet']);
  assert.deepEqual(new Set(schedule.undated.map(i => i.id)), new Set(['restaurant', 'store']));
  assert.deepEqual(stopItemCounts(items), { scheduled: 1, ideas: 2 });
  assert.equal(isItineraryOption(items[1]), true);
  assert.equal(items[1].plannedTime, '16:30', 'reading must not mutate legacy data');
});

test('availability filters include city-wide options throughout the stay and dated ideas only on their day', () => {
  const agenda = groupTripSchedule([stop([item('one-day', { status: 'idea' }), item('all-stay', { status: 'idea', plannedOn: '' })])]);
  assert.deepEqual(new Set(filterTripSchedule(agenda, 'all', '2026-11-02').undated.map(e => e.item.id)), new Set(['one-day', 'all-stay']));
  assert.deepEqual(filterTripSchedule(agenda, 'all', '2026-11-03').undated.map(e => e.item.id), ['all-stay']);
  assert.deepEqual(filterTripSchedule(agenda, 'all', '2026-11-04').undated, []);
  assert.deepEqual(filterTripSchedule(agenda, 'restaurant', '2026-11-02').undated, []);
});

test('promoting the same item changes membership without duplication or losing location metadata', () => {
  const saved = item('market', { status: 'idea', address: 'Some street', mapUrl: 'https://maps.google.com/' });
  const promoted = { ...saved, status: 'planned', plannedTime: '12:45' };
  const agenda = groupStopSchedule(stop([promoted]));
  assert.equal(agenda.undated.length, 0);
  assert.equal(agenda.days[0].items[0].id, saved.id);
  assert.equal(agenda.days[0].items[0].address, saved.address);
  const demoted = groupStopSchedule(stop([{ ...promoted, status: 'idea' }]));
  assert.equal(demoted.days[0].items.length, 0);
  assert.equal(demoted.undated[0].id, saved.id);
});

test('lodging check-in and check-out remain on the correct days', () => {
  const schedule = groupStopSchedule(stop([item('hotel', { category: 'lodging', status: 'booked', endsOn: '2026-11-03', endsTime: '11:00' })]));
  assert.deepEqual(schedule.days.map(d => d.items.map(i => i.id)), [['hotel'], ['hotel']]);
});

test('important alerts round-trip with notes and remain readable in existing storage/export', () => {
  const saved = joinItineraryDetails('Abastecimento obrigatório.\nÚltimo posto antes do parque.', 'Levar água.\nConferir acesso.');
  assert.match(saved, /^> \[!IMPORTANT\]/);
  assert.deepEqual(splitItineraryDetails(saved), { alert: 'Abastecimento obrigatório.\nÚltimo posto antes do parque.', details: 'Levar água.\nConferir acesso.' });
  const decoded = splitItineraryDetails(saved);
  assert.equal(joinItineraryDetails(decoded.alert, decoded.details), saved, 'editing must not duplicate the callout');
});

test('removing an alert preserves details; old plain notes remain untouched', () => {
  assert.deepEqual(splitItineraryDetails('Aviso antigo sem marcação'), { alert: '', details: 'Aviso antigo sem marcação' });
  assert.equal(joinItineraryDetails('', 'Levar água.'), 'Levar água.');
  assert.deepEqual(splitItineraryDetails(joinItineraryDetails('Obrigatório', '')), { alert: 'Obrigatório', details: '' });
  assert.deepEqual(splitItineraryDetails('Notas\n> [!IMPORTANT]\n> Não é cabeçalho'), { alert: '', details: 'Notas\n> [!IMPORTANT]\n> Não é cabeçalho' });
});

test('persistence updates the same item with its version and saves alerts while clearing an option clock', async () => {
  const { saveItineraryItem } = await import('../features/itinerary/mutations.ts');
  const updates = []; const filters = [];
  const query = { eq(key, value) { filters.push([key, value]); return query; }, select() { return query; }, async single() { return { data: { id: 'market' }, error: null }; } };
  const client = { from(table) { assert.equal(table, 'itinerary_items'); return { update(payload) { updates.push(payload); return query; } }; } };
  const details = joinItineraryDetails('Abastecimento obrigatório', 'Conferir água.');
  await saveItineraryItem(client, { stopId: 'a', category: 'transport', title: 'Posto', plannedOn: '2026-11-02', plannedTime: '16:30', endsOn: '', endsTime: '', locationName: '', address: 'Endereço preservado', mapUrl: '', locationPrecision: 'unverified', locationSource: '', externalUrl: '', details, status: 'idea', durationMinutes: null, travelMinutes: null, priority: 'high' }, 'demo-user', 'market', 'version-1');
  assert.equal(updates.length, 1);
  assert.equal(updates[0].planned_on, '2026-11-02', 'date describes availability');
  assert.equal(updates[0].planned_time, null, 'options never persist a visit clock');
  assert.equal(updates[0].status, 'idea');
  assert.equal(updates[0].address, 'Endereço preservado');
  assert.equal(splitItineraryDetails(updates[0].details).alert, 'Abastecimento obrigatório');
  assert.deepEqual(filters, [['id', 'market'], ['updated_at', 'version-1']]);
});
