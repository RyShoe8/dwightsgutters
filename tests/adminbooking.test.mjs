import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let repl, db, bookings, access;
const everyDay = Array.from({ length: 7 }, (_, index) => ({ day: index + 1, enabled: true, start: '08:00', end: '18:00' }));
const details = (startsAt, extra = {}) => ({ requestId: randomUUID(), serviceId: 'gutter-cleaning', addOnIds: [], startsAt, expectedPriceCents: 0, name: 'Called In', email: 'called-in@example.com', phone: '', contact: 'Email', address: '5 Oak St', city: 'Austin', zip: '99999', stories: 'One story', guards: 'Not sure', notes: 'Gate code is with the office', ...extra });

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = repl.getUri(); process.env.MONGODB_DB = 'adminbooking'; process.env.EMAIL_TRANSPORT = 'file'; process.env.APP_URL = 'http://localhost:3000';
  const { database, seed } = await import('../lib/db.mjs');
  await seed(); ({ db } = await database());
  bookings = await import('../lib/bookings.mjs'); access = await import('../lib/access.mjs');
  await db.collection('services').updateOne({ _id: 'gutter-cleaning' }, { $set: { active: true, priceCents: 15000 } });
  // Online booking is off, with long notice and a short window: nothing is open to customers.
  await db.collection('settings').updateOne({ _id: 'schedule' }, { $set: { enabled: false, leadHours: 720, horizonDays: 1, bufferMinutes: 0, weekly: everyDay, exceptions: [] } });
});
after(async () => { if (db) await db.dropDatabase(); if (globalThis.dwightMongo) await (await globalThis.dwightMongo).close(); await repl?.stop(); });

const openSlot = async (days = 3, serviceId = 'gutter-cleaning') => {
  const date = DateTime.now().setZone('America/Chicago').plus({ days }).toISODate();
  return (await bookings.availableSlots(serviceId, date, [], { admin: true }))[0];
};
const price = async (id = 'gutter-cleaning') => (await db.collection('services').findOne({ _id: id })).priceCents;

test('admin availability ignores the online rules that customers see', async () => {
  assert.deepEqual(await bookings.availableDates('gutter-cleaning'), []);
  const dates = await bookings.availableDates('gutter-cleaning', [], { admin: true });
  assert.ok(dates.length > 300);
  assert.ok(await openSlot());
  assert.deepEqual(await bookings.availableSlots('gutter-cleaning', dates[3]), []);
});

test('an added booking is confirmed, needs no consent and emails the customer', async () => {
  const slot = await openSlot();
  const input = details(slot.startsAt, { expectedPriceCents: await price() });
  const result = await bookings.createBooking(input, 'staff@example.com');
  assert.equal(result.status, 'confirmed');
  assert.equal(result.delivery, 'email');
  const saved = await db.collection('bookings').findOne({ _id: input.requestId });
  assert.equal(saved.addedBy, 'staff@example.com');
  assert.equal(saved.confirmedBy, 'staff@example.com');
  assert.equal(saved.consentAt, undefined);
  assert.equal(saved.notes, input.notes);
  assert.ok(await db.collection('customers').findOne({ email: input.email }));
  assert.ok(await db.collection('outbox').findOne({ _id: `${input.requestId}-confirmation-customer` }));
  assert.ok(await db.collection('audit').findOne({ action: 'booking.added', target: input.requestId, actor: 'staff@example.com' }));
});

test('an added booking cannot overlap another or fall outside business hours', async () => {
  const slot = await openSlot(4);
  const expectedPriceCents = await price();
  await bookings.createBooking(details(slot.startsAt, { expectedPriceCents }), 'staff@example.com');
  await assert.rejects(bookings.createBooking(details(slot.startsAt, { expectedPriceCents, email: 'second@example.com' }), 'staff@example.com'), error => error.status === 409);
  const night = DateTime.now().setZone('America/Chicago').plus({ days: 5 }).set({ hour: 22, minute: 0, second: 0, millisecond: 0 }).toUTC().toISO();
  await assert.rejects(bookings.createBooking(details(night, { expectedPriceCents }), 'staff@example.com'), error => error.status === 409);
});

test('a phone customer is left for staff to text', async () => {
  const slot = await openSlot(6);
  const input = details(slot.startsAt, { expectedPriceCents: await price(), contact: 'Text', phone: '5125550123' });
  const result = await bookings.createBooking(input, 'staff@example.com');
  assert.equal(result.delivery, 'text');
  assert.equal(await db.collection('outbox').findOne({ _id: `${input.requestId}-confirmation-customer` }), null);
});

test('the same booking request online still follows the customer rules', async () => {
  const slot = await openSlot(7);
  const input = details(slot.startsAt, { expectedPriceCents: await price() });
  await assert.rejects(bookings.createBooking(input));
  await assert.rejects(bookings.createBooking({ ...input, consent: true }), error => error.status === 409);
  assert.equal(await db.collection('bookings').findOne({ _id: input.requestId }), null);
});

test('owners and staff can add bookings', () => {
  for (const role of ['owner', 'staff']) {
    assert.doesNotThrow(() => access.authorizeRoute(role, 'admin/bookings', 'POST'));
    assert.doesNotThrow(() => access.authorizeRoute(role, 'admin/booking-dates', 'GET'));
    assert.doesNotThrow(() => access.authorizeRoute(role, 'admin/booking-slots', 'GET'));
  }
});

test('unavailable staff are excluded and forged assignment is rejected',async()=>{
 const {availableWorkers}=await import('../lib/staffAvailability.mjs');
 const date=DateTime.now().setZone('America/Chicago').plus({days:20}).toISODate();
 await db.collection('admins').insertMany([{_id:'off@example.com',name:'Off duty',enabled:true,role:'staff'},{_id:'on@example.com',name:'On duty',enabled:true,role:'staff'}]);
 const hours={enabled:true,weekly:everyDay,exceptions:[]};
 await db.collection('staffSchedules').insertMany([{_id:'off@example.com',...hours,enabled:false},{_id:'on@example.com',...hours}]);
 const ids=(await db.collection('admins').find({enabled:true}).toArray()).map(a=>a._id);
 // Members who never saved hours work business hours.
 assert.deepEqual((await bookings.availableSlots('gutter-cleaning',date,[],{admin:true}))[0].staff.map(s=>s.email).sort(),ids.filter(id=>id!=='off@example.com').sort());
 await db.collection('staffSchedules').insertMany(ids.filter(id=>!id.endsWith('@example.com')).map(id=>({_id:id,...hours,enabled:false})));
 const slots=await bookings.availableSlots('gutter-cleaning',date,[],{admin:true});
 assert.ok(slots.length);assert.deepEqual(slots[0].staff.map(s=>s.email),['on@example.com']);
 await assert.rejects(bookings.createBooking(details(slots[0].startsAt,{expectedPriceCents:await price(),assignedTo:'off@example.com'}),'staff@example.com'),/No available staff/);
 await db.collection('staffSchedules').updateOne({_id:'on@example.com'},{$set:{enabled:false}});
 assert.deepEqual(await bookings.availableSlots('gutter-cleaning',date,[],{admin:true}),[]);
 await db.collection('staffSchedules').deleteMany({});
});
test('Past Booking records completed payment atomically and releases the selected future slot',async()=>{
 const slot=await openSlot(25),input=details(slot.startsAt,{expectedPriceCents:await price(),pastBooking:true,paymentMethod:'Venmo',contact:'Phone',phone:'5125550188'});
 const result=await bookings.createBooking(input,'staff@example.com');assert.equal(result.status,'completed');
 const saved=await db.collection('bookings').findOne({_id:input.requestId});assert.equal(saved.payment.method,'Venmo');assert.equal(saved.payment.amountCents,saved.invoice.totalCents);assert.equal(saved.contact,'Phone');assert.equal(saved.rescheduleTokenHash,undefined);
 assert.equal(await db.collection('outbox').countDocuments({_id:{$in:[input.requestId+'-confirmation-admin',input.requestId+'-confirmation-customer']}}),0);
 const date=DateTime.fromISO(slot.startsAt).setZone('America/Chicago').toISODate();
 assert.ok((await bookings.availableSlots('gutter-cleaning',date,[],{admin:true})).some(s=>s.startsAt===slot.startsAt));
 await bookings.createBooking(input,'staff@example.com');assert.equal(await db.collection('bookings').countDocuments({_id:input.requestId}),1);
 // An owner can delete a past booking entered by mistake, payment and all.
 assert.deepEqual((await bookings.deleteBooking(input.requestId,'owner@example.com')).deleted,[input.requestId]);
 assert.equal(await db.collection('bookings').countDocuments({_id:input.requestId}),0);
});
test('contact preference distinguishes text and phone and survives on each booking',async()=>{
 for(const [contact,days,delivery] of [['Text',26,'text'],['Phone',27,'phone'],['Email',28,'email']]){
 const slot=await openSlot(days),input=details(slot.startsAt,{expectedPriceCents:await price(),contact,phone:'5125550177'});const result=await bookings.createBooking(input,'staff@example.com');assert.equal(result.delivery,delivery);assert.equal((await db.collection('bookings').findOne({_id:input.requestId})).contact,contact);
 }
});

test('a test booking is free, can be completed early, and its $0 invoice is marked paid', async () => {
  const slot = await openSlot(5);
  const input = details(slot.startsAt, { test: true, email: 'tester@example.com', notes: '' });
  const result = await bookings.createBooking(input, 'owner@example.com');
  assert.equal(result.test, true);
  assert.match(result.reference, /^Dwight-\d{1,5}$/);
  const saved = await db.collection('bookings').findOne({ _id: input.requestId });
  assert.equal(saved.test, true);
  assert.equal(saved.service.priceCents, 0);
  const confirmation = await db.collection('outbox').findOne({ _id: `${input.requestId}-confirmation-customer` });
  assert.ok(confirmation.text.includes(`Booking reference: ${result.reference}`));
  assert.ok(confirmation.text.includes('Quoted price: $0.00'));
  // The appointment is days away, but a $0 invoice can be sent now. No payment options are needed.
  const done = await bookings.updateBooking(input.requestId, 'completed', 'owner@example.com', { totalCents: 0 });
  assert.equal(done.invoice.totalCents, 0);
  assert.deepEqual(done.invoice.payments, []);
  assert.equal(done.payment.method, 'No charge');
  const closed = await db.collection('bookings').findOne({ _id: input.requestId });
  assert.equal(closed.status, 'completed');
  assert.equal(closed.payment.amountCents, 0);
  const invoice = await db.collection('outbox').findOne({ _id: `${input.requestId}-invoice-customer` });
  assert.ok(invoice.text.includes('Nothing is due'));
  assert.ok(await db.collection('outbox').findOne({ _id: `${input.requestId}-review-request` }));
  // Test bookings can be cleaned up even though they have an invoice.
  assert.deepEqual((await bookings.deleteBooking(input.requestId, 'owner@example.com')).deleted, [input.requestId]);
});

test('a booking with a price still cannot be completed before its appointment', async () => {
  const slot = await openSlot(6);
  const input = details(slot.startsAt, { expectedPriceCents: await price(), notes: '' });
  await bookings.createBooking(input, 'owner@example.com');
  await assert.rejects(bookings.updateBooking(input.requestId, 'completed', 'owner@example.com', { totalCents: 15000 }), /future/);
});

test('booking references are short, unique Dwight-N values', async () => {
  const refs = await db.collection('bookings').distinct('reference');
  assert.ok(refs.length >= 2);
  for (const ref of refs) { const n = Number(ref.replace('Dwight-', '')); assert.ok(ref.startsWith('Dwight-') && n >= 1 && n <= 10000); }
  const rows = await db.collection('bookings').find({ reference: { $exists: true } }).toArray();
  const byPlan = new Map(rows.map(b => [b.planId || b._id, b.reference]));
  assert.equal(new Set(byPlan.values()).size, byPlan.size);
});

test('bookings record who handles them, and that name goes on the email and text', async () => {
  await db.collection('admins').updateOne({ _id: 'mike@example.com' }, { $set: { name: 'Mike', role: 'staff', enabled: true } }, { upsert: true });
  const slot = await openSlot(7);
  const input = details(slot.startsAt, { expectedPriceCents: await price(), notes: '', name: 'Jo Smith', handlerEmail: 'mike@example.com' });
  await bookings.createBooking(input, 'owner@example.com');
  const saved = await db.collection('bookings').findOne({ _id: input.requestId });
  assert.deepEqual(saved.handler, { email: 'mike@example.com', name: 'Mike' });
  const mail = await db.collection('outbox').findOne({ _id: `${input.requestId}-confirmation-customer` });
  assert.ok(mail.subject.includes('Jo'));
  assert.ok(mail.text.includes('Hi Jo!'));
  assert.ok(mail.text.includes('Your gutter pro: Mike'));
  const { confirmationText } = await import('../lib/messages.mjs');
  assert.ok(confirmationText(saved, 'https://example.test').includes('This is Mike with Dwight’s Gutters'));
  await assert.rejects(bookings.assignHandler(input.requestId, 'nobody@example.com', 'owner@example.com'), /active team member/);
  await db.collection('admins').updateOne({ _id: 'sam@example.com' }, { $set: { name: 'Sam', role: 'staff', enabled: true } }, { upsert: true });
  assert.equal((await bookings.assignHandler(input.requestId, 'sam@example.com', 'owner@example.com')).handler.name, 'Sam');
  assert.equal((await db.collection('bookings').findOne({ _id: input.requestId })).handler.name, 'Sam');

});
