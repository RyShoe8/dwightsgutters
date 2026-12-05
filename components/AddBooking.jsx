'use client';
import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import {paymentReceivedMethods} from '../lib/paymentOptions.mjs';
import BrandedSelect from './BrandedSelect';
import DatePicker from './DatePicker';
import PhoneInput from './PhoneInput';
import TimePicker from './TimePicker';
import { useAvailability } from './BookingForm';
import { ZONE } from '../lib/schedule.mjs';
import { addOnMinutes, defaultSecondDate, isPlan, minutesFor, money, priceFor, priceLabel, storyOptions } from '../lib/pricing.mjs';
// Owners and staff add a booking for a customer, such as one who called. Offers every open time
// within business hours, including times online customers can't book (see adminSchedule).
export default function AddBooking({ onSave, onCancel, team = [], actor }) {
  const [requestId,setRequestId] = useState(() => crypto.randomUUID());
  const [catalog, setCatalog] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(''); // '', 'add' or 'test'
  const [handlerEmail, setHandlerEmail] = useState(() => team.some(m => m.email === actor) ? actor : team[0]?.email || ''), [serviceId, setServiceId] = useState(''), [stories, setStories] = useState(storyOptions[0]), [addOnIds, setAddOnIds] = useState([]), [contact, setContact] = useState('Email'), [email, setEmail] = useState(''), [phone, setPhone] = useState(''), [zip, setZip] = useState('');
  const [pastBooking,setPastBooking]=useState(false),[paymentMethod,setPaymentMethod]=useState(''),[pastDate,setPastDate]=useState(''),[pastTime,setPastTime]=useState('09:00');

  const [date, setDate] = useState(''), [slot, setSlot] = useState(''), [date2, setDate2] = useState(''), [date2Chosen, setDate2Chosen] = useState(false), [slot2, setSlot2] = useState('');
  useEffect(() => { fetch('/api/catalog/').then(async response => { const data = await response.json(); if (!response.ok) throw Error(data.error); setCatalog(data); setServiceId(data.services[0]?._id || ''); }).catch(e => setError(e.message)); }, []);
  const base = catalog?.services.find(s => s._id === serviceId), plan = isPlan(base);
  const service = serviceId && `service=${encodeURIComponent(serviceId)}&stories=${encodeURIComponent(stories)}`;
  const addOnQuery = addOnIds.length ? `&addOns=${encodeURIComponent(addOnIds.join(','))}` : '';
  const [dates, datesLoading] = useAvailability(service && `/api/admin/booking-dates/?${service}${addOnQuery}`, setDate, setError);
  const [slots, slotsLoading] = useAvailability(service && date && `/api/admin/booking-slots/?${service}&date=${date}${addOnQuery}`, setSlot, setError);
  const [dates2, dates2Loading] = useAvailability(plan && date && `/api/admin/booking-dates/?${service}&visit=2&after=${date}`, setDate2, setError);
  const [slots2, slots2Loading] = useAvailability(plan && date2 && `/api/admin/booking-slots/?${service}&visit=2&date=${date2}`, setSlot2, setError);
  // A past booking takes any date and time that has already happened, in Austin time, sent as UTC ISO.
  const today = DateTime.now().setZone(ZONE).toISODate();
  const pastStart = pastDate && pastTime ? DateTime.fromISO(`${pastDate}T${pastTime}`, { zone: ZONE }) : null;
  const pastStartsAt = pastStart?.isValid && pastStart <= DateTime.now() ? pastStart.toUTC().toISO() : '';
  const startsAt = pastBooking ? pastStartsAt : slot;
  const eligibleTeam=pastBooking?undefined:slots.find(s=>s.startsAt===slot)?.staff;
  useEffect(()=>{if(eligibleTeam&&!eligibleTeam.some(m=>m.email===handlerEmail))setHandlerEmail(eligibleTeam[0]?.email||'');},[eligibleTeam,handlerEmail]);
  useEffect(() => { if (plan && date && !date2Chosen && dates2.length) setDate2(defaultSecondDate(date, dates2)); }, [plan, date, date2Chosen, dates2]);
  const addOns = (catalog?.addOns || []).filter(a => a.appliesTo.includes(serviceId)), chosen = addOns.filter(a => addOnIds.includes(a._id));
  const basePrice = base ? priceFor(base, stories) : 0;
  const firstPrice = basePrice + chosen.reduce((total, a) => total + a.priceCents, 0);
  const minutes = base ? minutesFor(base, stories) + chosen.reduce((total, a) => total + addOnMinutes(a), 0) : 0;
  const secondPrice = plan ? basePrice - Math.min(basePrice, base.secondVisitDiscountCents || 0) : 0;
  const outsideArea = zip.length === 5 && catalog && !catalog.enabledZips?.includes(zip);
  function chooseService(id) { setServiceId(id); setDate2(''); setDate2Chosen(false); setSlot2(''); setAddOnIds(ids => ids.filter(a => catalog.addOns?.find(x => x._id === a)?.appliesTo.includes(id))); }
  async function submit(event) {
    event.preventDefault();
    if (!email.trim() && !phone.trim()) { setError('Enter an email address or a phone number.'); return; }
    if (pastBooking && !pastStartsAt) { setError('Choose a date and time that has already happened.'); return; }
    if (!startsAt) { setError('Choose an arrival time.'); return; }
    // The Test button books the same appointment at $0, so its invoice is $0 and is marked paid when sent.
    const test = !pastBooking && event.nativeEvent.submitter?.value === 'test';
    setBusy(test ? 'test' : 'add'); setError('');
    try { await onSave({ ...Object.fromEntries(new FormData(event.currentTarget)), requestId, serviceId, stories, pastBooking,paymentMethod:pastBooking?new FormData(event.currentTarget).get('paymentMethod'):undefined, addOnIds: chosen.map(a => a._id), startsAt, ...(plan && !pastBooking ? { secondStartsAt: slot2 } : {}), expectedPriceCents: test ? 0 : firstPrice + secondPrice, ...(test ? { test: true } : {}), ...(handlerEmail ? { handlerEmail } : {}) }); }
    catch (e) { setError(e.message); setBusy(''); }

  }
  return <section className="add-booking" aria-label="Add a booking"><h3>Add a booking</h3><p className="fine">Any open time within business hours is available here, including short-notice times customers can’t book online. The booking is confirmed right away, and the customer gets the usual confirmation.</p>
    {!catalog ? <p role="status">{error || 'Loading services…'}</p> : <form onSubmit={submit}><fieldset disabled={Boolean(busy)}>
      <label>Service<BrandedSelect value={serviceId} onChange={e => chooseService(e.target.value)} required>{catalog.services.map(s => <option key={s._id} value={s._id}>{s.name} — {priceLabel(s, stories)}</option>)}</BrandedSelect></label>
      <label>Home height<BrandedSelect value={stories} onChange={e => setStories(e.target.value)} required>{storyOptions.map(o => <option key={o}>{o}</option>)}</BrandedSelect></label>
      {addOns.map(a => <label className="checkbox" key={a._id}><input type="checkbox" checked={addOnIds.includes(a._id)} onChange={e => setAddOnIds(ids => e.target.checked ? [...ids, a._id] : ids.filter(id => id !== a._id))}/><span>Add {a.name.toLowerCase()} — {priceLabel(a)}{plan ? ' (first cleaning)' : ''}</span></label>)}
      <p className="booking-price">{plan ? <>Cleaning 1 <strong>{money(firstPrice)}</strong> · Cleaning 2 <strong>{money(secondPrice)}</strong> · Total <strong>{money(firstPrice + secondPrice)}</strong></> : <>From <strong>{money(firstPrice)}</strong> <span>· {minutes} minutes reserved</span></>}</p>
      {!pastBooking && <>
      {plan && <h4>Cleaning 1</h4>}
      <DatePicker label={plan ? 'Cleaning 1 date · Austin time' : 'Appointment date · Austin time'} dates={dates} loading={datesLoading} value={date} onChange={setDate}/>
      <TimePicker label={plan ? 'Cleaning 1 arrival time' : 'Available arrival times'} date={date} slots={slots} loading={slotsLoading} value={slot} onChange={setSlot}/>
      {plan && <><h4>Cleaning 2</h4><p className="fine">At least 60 days after the first cleaning. We’ve suggested about 6 months.</p>{date ? <><DatePicker label="Cleaning 2 date · Austin time" dates={dates2} loading={dates2Loading} value={date2} onChange={value => { setDate2(value); setDate2Chosen(true); }}/><TimePicker label="Cleaning 2 arrival time" date={date2} slots={slots2} loading={slots2Loading} value={slot2} onChange={setSlot2}/></> : <p role="status">Choose the first cleaning date to see options.</p>}</>}</>}
      <h4>Customer</h4>
      <div className="field-grid"><label>Customer name<input name="name" required maxLength={160} autoComplete="off"/></label><label>Email address<input name="email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" maxLength={254}/></label><label>Phone number<PhoneInput name="phone" value={phone} onChange={e => setPhone(e.target.value)} autoComplete="off" maxLength={40}/></label>{<label>Preferred contact<BrandedSelect name="contact" value={contact} onChange={e => setContact(e.target.value)}><option disabled={!email.trim()}>Email</option><option disabled={!phone.trim()}>Text</option><option disabled={!phone.trim()}>Phone</option></BrandedSelect></label>}</div>
      <p className="fine">Enter an email, a phone number, or both.</p>
      <label>Street address<input name="address" required maxLength={160} autoComplete="off"/></label>
      <div className="field-grid"><label>City<input name="city" required defaultValue="Austin" maxLength={160} autoComplete="off"/></label><label>ZIP code<input name="zip" value={zip} onChange={e => setZip(e.target.value)} required pattern="[0-9]{5}" maxLength={5} inputMode="numeric" autoComplete="off"/></label><label>Gutter guards?<BrandedSelect name="guards"><option>Not sure</option><option>Yes</option><option>No</option></BrandedSelect></label></div>
      {outsideArea && <p className="fine" role="status">ZIP {zip} is outside the online service area. You can still add this booking.</p>}
      {startsAt && (eligibleTeam||team).length > 0 && <label>Handled by<BrandedSelect value={handlerEmail} onChange={e => setHandlerEmail(e.target.value)}>{(eligibleTeam||team).map(m => <option key={m.email} value={m.email}>{m.name}</option>)}</BrandedSelect></label>}
      {team.length > 0 && <p className="fine">Their name goes on the customer’s confirmation email and text.</p>}
      <label>Notes<textarea name="notes" rows={3} maxLength={2000} placeholder="Access, visible overflow, or specific concerns"/></label>
      {error && <p className="notice error" role="alert">{error}</p>}
      <button type="button" className="small-button" onClick={()=>{setPastBooking(!pastBooking);setRequestId(crypto.randomUUID());}}>{pastBooking?'Use upcoming booking instead':'Past Booking'}</button>
      {pastBooking&&<section className="notice"><h4>When was the job?</h4><div className="field-grid"><label>Date · Austin time<input type="date" value={pastDate} max={today} onChange={e => setPastDate(e.target.value)} required/></label><label>Arrival time<input type="time" value={pastTime} onChange={e => setPastTime(e.target.value)} required/></label></div>{pastStart?.isValid && !pastStartsAt && <p className="fine" role="status">That time hasn’t happened yet. Turn off Past Booking to book an upcoming visit.</p>}<h4>What was the payment method?</h4><label>Payment received by<BrandedSelect name="paymentMethod" required value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option value="">Choose payment method</option>{paymentReceivedMethods.map(method=><option key={method}>{method}</option>)}</BrandedSelect></label><p>This records a completed, paid job. Seasonal plans must be recorded as separate single visits. No schedule time is held and no upcoming-booking confirmation is sent.</p></section>}
      <div className="form-actions"><button className="small-button" value="add" disabled={pastBooking ? (!paymentMethod || plan || !pastStartsAt || Boolean(busy)) : (Boolean(busy) || !slot || (plan && !slot2))}>{busy === 'add' ? 'Adding…' : pastBooking?'Record completed booking':plan ? 'Add both cleanings' : 'Add booking'}</button><button className="small-button test-button" value="test" disabled={pastBooking || Boolean(busy) || !slot || (plan && !slot2)} title="Books this time at $0 to try the full flow. Its $0 invoice can be sent any time and is marked paid automatically.">{busy === 'test' ? 'Adding test…' : 'Test'}</button><button type="button" className="text-link" onClick={onCancel}>Cancel</button></div>
      <p className="fine">Test books this time at $0 and sends the customer the usual confirmation. You can complete it any time; the $0 invoice is marked paid as soon as it’s sent. Test bookings can be deleted afterward.</p>

    </fieldset></form>}
  </section>;
}
