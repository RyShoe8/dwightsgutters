'use client';
import BrandedSelect from './BrandedSelect';
import AcceptedPayments from './AcceptedPayments';
import PhoneInput from './PhoneInput';
import ContactForm from './ContactForm';
import DatePicker from './DatePicker';
import TimePicker from './TimePicker';
import { defaultSecondDate, minutesFor, priceFor, priceLabel, isHourly, rateLabel, storyOptions, addOnMinutes, isPlan } from '../lib/pricing.mjs';
import { useEffect, useState } from 'react';
const money = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const wholeMoney = cents => money(cents).replace(/\.00$/, '');
// Loads open dates or times for a picker and clears the selection when it's no longer offered.
export function useAvailability(url, setSelected, setError) {
  const [items, setItems] = useState([]), [loading, setLoading] = useState(false);
  useEffect(() => {
    setItems([]); if (!url) { setSelected(''); return; }
    const controller = new AbortController(); setLoading(true);
    fetch(url, { signal: controller.signal }).then(async r => { const data = await r.json(); if (!r.ok) throw Error(data.error); const list = data.dates || data.slots; setItems(list); setSelected(current => list.some(i => (i.startsAt || i) === current) ? current : ''); }).catch(e => { if (e.name !== 'AbortError') setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url, setSelected, setError]);
  return [items, loading];
}
export default function BookingForm() {
  const [zip, setZip] = useState('');
  const [catalog, setCatalog] = useState(null), [error, setError] = useState(''), [serviceId, setService] = useState(''), [date, setDate] = useState(''), [slot, setSlot] = useState(''), [date2, setDate2] = useState(''), [date2Chosen, setDate2Chosen] = useState(false), [slot2, setSlot2] = useState(''), [busy, setBusy] = useState(false), [receipt, setReceipt] = useState(null), [requestId, setRequestId] = useState(''), [addOnIds, setAddOnIds] = useState([]), [stories, setStories] = useState(storyOptions[0]), [contact, setContact] = useState('Email'), [email, setEmail] = useState(''), [phone, setPhone] = useState('');
  useEffect(() => { setRequestId(crypto.randomUUID()); const params = new URLSearchParams(location.search); const requestedZip = params.get('zip'); if (/^\d{5}$/.test(requestedZip || '')) setZip(requestedZip); fetch('/api/catalog/').then(async r => { const data = await r.json(); if (!r.ok) throw Error(data.error); setCatalog(data); const id = data.services.find(s => s.name === params.get('service'))?._id || data.services[0]?._id || ''; setService(id); setAddOnIds((data.addOns || []).filter(a => a.name === params.get('addon') && a.appliesTo.includes(id)).map(a => a._id)); }).catch(e => setError(e.message)); }, []);
  const addOnQuery = addOnIds.length ? `&addOns=${encodeURIComponent(addOnIds.join(','))}` : '';
  const service = serviceId && `service=${encodeURIComponent(serviceId)}`;
  const baseService = catalog?.services.find(s => s._id === serviceId);
  const plan = isPlan(baseService);
  const height = `&stories=${encodeURIComponent(stories)}`;
  const [dates, datesLoading] = useAvailability(service && `/api/dates/?${service}${height}${addOnQuery}`, setDate, setError);
  const [slots, slotsLoading] = useAvailability(service && date && `/api/slots/?${service}${height}&date=${date}${addOnQuery}`, setSlot, setError);
  // Seasonal upkeep's second cleaning: offered at least 60 days after the first, up to 8 months out.
  const [dates2, dates2Loading] = useAvailability(plan && date && `/api/dates/?${service}${height}&visit=2&after=${date}`, setDate2, setError);
  const [slots2, slots2Loading] = useAvailability(plan && date2 && `/api/slots/?${service}${height}&visit=2&date=${date2}`, setSlot2, setError);
  const availableAddOns = (catalog?.addOns || []).filter(a => a.appliesTo.includes(serviceId));
  const chosenAddOns = availableAddOns.filter(a => addOnIds.includes(a._id));
  const firstPrice = baseService ? priceFor(baseService, stories) + chosenAddOns.reduce((t, a) => t + a.priceCents, 0) : 0;
  const minutes = baseService ? minutesFor(baseService, stories) + chosenAddOns.reduce((t, a) => t + addOnMinutes(a), 0) : 0;
  const basePrice = baseService ? priceFor(baseService, stories) : 0;
  const discount = plan ? Math.min(basePrice, baseService.secondVisitDiscountCents || 0) : 0;
  const secondPrice = plan ? basePrice - discount : 0;
  // Suggest a date six months after the first cleaning until the customer picks their own.
  useEffect(() => { if (plan && date && !date2Chosen && dates2.length) setDate2(defaultSecondDate(date, dates2)); }, [plan, date, date2Chosen, dates2]);
  function chooseService(id) { setService(id); setDate2(''); setDate2Chosen(false); setSlot2(''); setAddOnIds(ids => ids.filter(a => catalog.addOns?.find(x => x._id === a)?.appliesTo.includes(id))); }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (!email.trim() && !phone.trim()) { setError('Enter an email address or a phone number so we can reach you.'); setBusy(false); return; }
    if (!catalog.enabledZips?.includes(data.zip)) { setError('Online booking is not available in this ZIP code. Check the service-area map or email Dwight.'); setBusy(false); return; }
    try {
      const response = await fetch('/api/bookings/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, requestId, serviceId, addOnIds: chosenAddOns.map(a => a._id), startsAt: slot, ...(plan ? { secondStartsAt: slot2 } : {}), expectedPriceCents: firstPrice + secondPrice, consent: data.consent === 'on' }) });
      const result = await response.json(); if (!response.ok) throw Error(result.error); setReceipt(result);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  if (receipt) {
    const pending = receipt.status === 'pending', byText = receipt.delivery === 'text', byPhone=receipt.delivery==='phone';
    return <section role="status"><span className="success-icon">✓</span><p className="eyebrow">{pending ? 'REQUEST RECEIVED' : 'BOOKING CONFIRMED'}</p><h2>{pending ? 'Thanks! Dwight will confirm shortly.' : 'You’re on the calendar.'}</h2>
      <p><strong>{receipt.service}</strong><br/>{receipt.second ? 'First cleaning: ' : ''}{receipt.when}<br/>Quoted Price: {money(receipt.priceCents)}</p>
      {receipt.second && <p><strong>Second cleaning:</strong> {receipt.second.when}<br/>{money(receipt.second.priceCents)}{receipt.second.discountCents ? ` (you save ${money(receipt.second.discountCents)})` : ''}<br/><span className="fine">We’ll check in a month before to confirm it.</span></p>}
      <p className="fine">Reference: {receipt.reference}</p>
      <p>{pending ? `Because you left a note, Dwight will read it and confirm your booking by ${byPhone?'phone':byText ? 'text' : 'email'}. Your time is held for you.` : byPhone ? 'Dwight will call you to confirm your details and discuss any changes.' : byText ? 'Dwight will text you a confirmation with your details and a link to change your time.' : receipt.emailStatus === 'captured' ? 'Local test: the confirmation email was captured in the development inbox. No email was sent.' : receipt.emailStatus === 'accepted' ? 'Your confirmation has been submitted for email delivery.' : 'Your booking is saved. Your confirmation email is queued for delivery.'}</p>
      <p>Dwight will confirm the final scope and price before work begins. You can change your time online up to 48 hours ahead using the link you’ll receive. For other questions, <a href="/contact/">contact Dwight</a>.</p><a className="button" href="/">Back to homepage</a></section>;
  }
  if (!catalog || !catalog.enabled) return <div role="status"><p className="eyebrow">LET’S TALK GUTTERS</p><h2>{!catalog && !error ? 'Checking availability…' : 'Scheduling opens soon.'}</h2><p>{error || (catalog ? 'Online appointments aren’t open yet. Send Dwight a cleaning request and he’ll help you plan a visit.' : 'Looking up services and appointment times.')}</p>{(catalog || error) && <ContactForm bookingRequest/>}</div>;
  return <form onSubmit={submit} aria-label="Book a cleaning"><fieldset disabled={busy}><legend className="booking-intro">Full cleaning of your home gutters from start to finish. <span>One agreed on price. Pay your invoice when the work is finished.</span></legend>
    <label>Service<BrandedSelect value={serviceId} onChange={e => chooseService(e.target.value)} required>{catalog.services.map(s => <option key={s._id} value={s._id}>{s.name} — {isPlan(s) ? `Book twice now, save ${wholeMoney(s.secondVisitDiscountCents || 0)} when you pay after your second cleaning.` : priceLabel(s, stories)}</option>)}</BrandedSelect></label>
    {plan && <p className="notice">Seasonal upkeep is two cleanings a year. Choose both dates below.</p>}
    <label>Home height<BrandedSelect name="stories" required value={stories} onChange={e => setStories(e.target.value)}>{storyOptions.map(o => <option key={o}>{o}</option>)}</BrandedSelect></label>
    {availableAddOns.map(a => <label className="checkbox" key={a._id}><input type="checkbox" checked={addOnIds.includes(a._id)} onChange={e => setAddOnIds(ids => e.target.checked ? [...ids, a._id] : ids.filter(id => id !== a._id))}/><span>Add {a.name.toLowerCase()} — {isHourly(a) ? `from ${money(a.priceCents)}. Large repairs quoted before work begins.` : priceLabel(a)}{plan ? ' (first cleaning)' : ''}</span></label>)}
    {plan ? <dl className="plan-summary" aria-label="Seasonal plan price"><div><dt>Cleaning 1<span>{minutes} minutes reserved</span></dt><dd>{money(firstPrice)}</dd></div><div><dt>Cleaning 2<span>{minutesFor(baseService, stories)} minutes reserved</span><span className="plan-save">Save {money(discount)}</span></dt><dd>{money(secondPrice)}</dd></div><div className="plan-total"><dt>Plan total<span>Both cleanings</span></dt><dd>{money(firstPrice + secondPrice)}</dd></div></dl>
      : <p className="booking-price">From <strong>{money(firstPrice)}</strong> <span>· {minutes} minutes reserved</span></p>}
    {isHourly(baseService || {}) && <p className="fine">{baseService.name} is billed by the hour: {rateLabel(baseService)}. The final total depends on the time the repair takes.</p>}
    <p className="fine">Your starting quote is based on these details. We’ll confirm any scope or price changes with you before work begins. No payment is collected when you book.</p>
    {plan && <h3>Cleaning 1</h3>}
    <DatePicker label={plan ? 'Cleaning 1 date · Austin time' : 'Appointment date · Austin time'} dates={dates} loading={datesLoading} value={date} onChange={setDate}/>
    <TimePicker label={plan ? "Cleaning 1 arrival time" : "Available arrival times"} date={date} slots={slots} loading={slotsLoading} value={slot} onChange={setSlot}/>
    {plan && <><h3>Cleaning 2</h3><p className="fine">We’ve suggested a date about 6 months after your first cleaning. Change it if you’d like, up to 8 months out. We’ll check in a month before to confirm it.</p>{date ? <><DatePicker label="Cleaning 2 date · Austin time" dates={dates2} loading={dates2Loading} value={date2} onChange={value => { setDate2(value); setDate2Chosen(true); }}/><TimePicker label="Cleaning 2 arrival time" date={date2} slots={slots2} loading={slots2Loading} value={slot2} onChange={setSlot2}/></> : <p role="status">Choose your first cleaning date to see options.</p>}</>}
    <hr className="form-divider"/><h3>Your details</h3><p className="fine">Bookings are available only in enabled ZIP codes. <a href="/service-area/" target="_blank" rel="noreferrer">Check the service-area map</a></p>
    <div className="field-grid"><label>Your name<input name="name" required autoComplete="name" maxLength={160}/></label><label>Email address<input name="email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" maxLength={254}/></label><label>Phone number<PhoneInput name="phone" value={phone} onChange={e => setPhone(e.target.value)} autoComplete="tel" maxLength={40}/></label>{<label>Preferred contact<BrandedSelect name="contact" value={contact} onChange={e => setContact(e.target.value)}><option disabled={!email.trim()}>Email</option><option disabled={!phone.trim()}>Text</option><option disabled={!phone.trim()}>Phone</option></BrandedSelect></label>}</div>
    <p className="fine">Enter an email, a phone number, or both. Choose Email, Text, or a phone call. Texts and calls are handled personally by Dwight.</p>
    <label>Street address<input name="address" required autoComplete="street-address" maxLength={160}/></label><div className="field-grid"><label>City<input name="city" required autoComplete="address-level2" defaultValue="Austin" maxLength={160}/></label><label>ZIP code<input name="zip" value={zip} onChange={e => setZip(e.target.value)} required autoComplete="postal-code" pattern="[0-9]{5}" maxLength={5} inputMode="numeric"/></label><label>Gutter guards?<BrandedSelect name="guards"><option>Not sure</option><option>Yes</option><option>No</option></BrandedSelect></label></div><p className="fine" role="status">{zip.length === 5 ? catalog.enabledZips?.includes(zip) ? `ZIP ${zip} is in our active service area.` : `Online booking is not available in ZIP ${zip}. Please email Dwight.` : ""}</p>
    <label>Anything else we should know?<textarea name="notes" rows={3} maxLength={2000} placeholder="Access, visible overflow, or specific concerns" aria-describedby="notes-help"/></label><p id="notes-help" className="fine">Leave this blank to confirm your booking instantly. If you add a note, Dwight will read it and confirm your booking himself.</p>
    <AcceptedPayments/>
    <div hidden><label>Leave this empty<input name="website" tabIndex={-1} autoComplete="off"/></label></div><label className="checkbox"><input name="consent" type="checkbox" required/><span>I authorize Dwight’s Gutters to save my details and contact me about this booking. We’ll send you a quote based on the service and property details you provide. If any changes to the scope or price are needed, we’ll confirm them with you before work begins. Payment is due in full after the work is complete. I agree to the <a href="/terms/" target="_blank" rel="noopener">Terms of Service</a> and <a href="/privacy-policy/" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>{error && <p className="notice error" role="alert">{error}</p>}<button className="button" disabled={busy || !slot || (plan && !slot2)}>{busy ? 'Reserving your time…' : plan ? 'Book both cleanings' : 'Confirm booking'}</button><p className="fine">Your appointment is reserved only after confirmation appears.</p></fieldset></form>;
}
