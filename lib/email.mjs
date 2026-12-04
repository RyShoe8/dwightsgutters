import { formatPhone } from './phone.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { database } from './db.mjs';
import { staffPhone } from './staff.mjs';
import { hourlyParts, rateLabel, hoursLabel } from './pricing.mjs';
import { businessPhone, businessPhoneHref } from './business.mjs';
import { localTime, money } from './schedule.mjs';
export const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export function appUrl() {
  const configured = process.env.APP_URL?.trim();
  let url;
  try {
    url = new URL(configured || (process.env.NODE_ENV === 'production' ? '' : 'http://127.0.0.1:3000'));
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    if (process.env.NODE_ENV === 'production' && (url.protocol !== 'https:' || url.port)) throw new Error();
  } catch {
    throw Object.assign(new Error('APP_URL must be the full website origin (https://dwightsgutters.com in production), without a path, query, or credentials.'), { status: 503 });
  }
  return url.origin;
}
// The name customers see in their inbox. EMAIL_FROM may be a bare address or "Name <address>";
// either way the display name is always the business name.
export const SENDER_NAME = "Dwight's Gutters";
export function emailFrom(configured = process.env.EMAIL_FROM) {
  const value = String(configured || '').trim();
  const address = (value.match(/<([^<>]+)>\s*$/)?.[1] || value).trim();
  return `"${SENDER_NAME}" <${address}>`;
}
export function emailReady() { return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM) || (process.env.NODE_ENV !== 'production' && process.env.EMAIL_TRANSPORT === 'file'); }
export function frame(title, content) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"></head><body style="margin:0;background:#fff2e8;font-family:Arial,sans-serif;color:#142d4e"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:32px 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:auto;background:white;border-radius:12px;overflow:hidden"><tr><td bgcolor="#ffffff" style="padding:32px;background:#ffffff;border-bottom:4px solid #f47721"><img src="${appUrl()}/assets/email-logo.png" alt="Dwight's Gutters" width="240" style="display:block;max-width:100%;height:auto;background:#ffffff"></td></tr><tr><td style="padding:32px"><p style="color:#a6420b;font-size:11px;letter-spacing:2px;font-weight:bold">AUSTIN & SURROUNDING CITIES</p><h1 style="font-size:28px;line-height:1.2">${escapeHtml(title)}</h1>${content}</td></tr><tr><td style="padding:24px 32px;background:#142d4e;color:#fff;font-size:13px;line-height:1.8">Clean gutters. One less thing on your list.<br><a href="mailto:dwight@dwightsgutters.com" style="color:#fff">dwight@dwightsgutters.com</a> · <a href="${businessPhoneHref}" style="color:#fff">${businessPhone}</a><br>Dwight’s Gutters · Austin, Texas</td></tr></table></td></tr></table></body></html>`;
}
// The team member handling a booking, by first name as customers know them. Older bookings and
// online bookings without one use the main staff contact.
export const handlerName = (booking, staff) => booking?.handler?.name || staff?.name || 'Dwight';
const firstNameOf = name => String(name || '').trim().split(/\s+/)[0] || 'there';
// A true, friendly fact for the bottom of confirmations: 1 inch of rain on 2,000 sq ft is about 1,250 gallons.
const rainFact = 'An inch of rain on a 2,000 square foot roof is about 1,250 gallons of water. Clean gutters send all of it where it belongs, away from your foundation.';
export function bookingEmail(booking, kind = 'confirmation', admin = false, options = {}) {
  if (admin && kind === 'confirmation') return adminNotification('booking', booking, options.second?.booking, options.staff);
  const cancelled = kind === 'cancellation', changed = kind === 'rescheduled';
  const first = firstNameOf(booking.name), handler = handlerName(booking, options.staff);
  const title = cancelled ? `Your booking is cancelled, ${first}.` : changed ? `New time, same sparkling gutters, ${first}!` : `You’re on the calendar, ${first}!`;
  const second = options.second?.booking;
  const rows = [['Booking reference', booking.reference || booking._id], ['Service ordered', booking.service.name], [second ? 'First cleaning' : 'Appointment', localTime(booking.startsAt)], ['Location', `${booking.address}, ${booking.city}, TX ${booking.zip}`], ...(cancelled ? [] : [['Your gutter pro', handler]]), ['Quoted price', money(booking.service.priceCents)], ...hourlyParts(booking.service).map(p => [`${p.name} rate`, rateLabel(p)]), ...(second ? [['Second cleaning', localTime(second.startsAt)], ['Second cleaning price', `${money(second.service.priceCents)}${second.service.discountCents ? ` (you save ${money(second.service.discountCents)})` : ''}`]] : [])];
  const secondUrl = options.second?.rescheduleToken ? `${appUrl()}/book/change/#token=${options.second.rescheduleToken}` : null;
  const pending = admin && booking.status === 'pending';
  const contactUrl = `${appUrl()}/contact/`, bookUrl = `${appUrl()}/book/`;
  const phone = staffPhone(options.staff);
  const rescheduleUrl = options.rescheduleToken ? `${appUrl()}/book/change/#token=${options.rescheduleToken}` : null;
  const changeText = !cancelled && rescheduleUrl ? `Change your ${second ? 'first cleaning' : 'appointment'}: ${rescheduleUrl}\n${secondUrl ? `Change your second cleaning: ${secondUrl}\nWe’ll email you a month before your second cleaning to confirm it.\n` : ''}Online changes are available only at least 48 hours before your current appointment, and the new appointment must also be at least 48 hours away.` : '';
  // Customer copy: warm and a little playful, but the price and payment terms stay plain.
  const hello = cancelled
    ? [`Hi ${first}, this appointment is no longer reserved. We’ll miss your gutters!`, 'Whenever they’re ready for some attention again, booking takes about two minutes.']
    : changed
      ? [`Hi ${first}! Your appointment has a new time, and ${handler} has it locked in.`, `Same plan as before: ${handler} climbs the ladder, the leaves come out, and you stay comfortably on the ground.`]
      : [`Hi ${first}! Great news: your gutters just got a date with ${handler}.`, `${handler} will be the one up the ladder at your place, scooping out the leaves, twigs, and whatever the squirrels have been stashing up there, so you can stay comfortably on the ground.`];
  const terms = `This is your quote based on the service and property details provided. If any changes to the scope or price are needed, ${handler} will confirm them with you before work begins. Payment is due in full after the work is complete and you receive your invoice. No payment has been collected.`;
  const signoff = cancelled ? 'Take care,' : 'See you soon,';
  const intro = admin ? (cancelled ? 'This appointment is no longer reserved.' : terms) : null;
  const text = admin
    ? `Admin notification${pending ? ' — needs your confirmation (customer left a note)' : ''}\n${title}\nHi Dwight,\n${rows.map(([k, v]) => k + ': ' + v).join('\n')}\nHandled by: ${handler}\n${intro}\nContact: ${contactUrl}\nPhone: ${phone}`
    : `${title}\n${hello.join('\n')}\n\n${rows.map(([k, v]) => k + ': ' + v).join('\n')}\n\n${cancelled ? `Book again: ${bookUrl}` : `The fine print (it’s short, promise): ${terms}`}\n${changeText}\nQuestions? Just reply, or contact Dwight’s Gutters: ${contactUrl}\nPhone: ${phone}\n\n${signoff}\n${handler} and the Dwight’s Gutters crew${cancelled ? '' : `\n\nP.S. ${rainFact}`}`;
  const table = `<table role="presentation" width="100%" cellspacing="0" cellpadding="12" style="background:#f5f8fa;font-size:14px;border-radius:8px">${rows.map(([k, v]) => '<tr><td style="border-bottom:1px solid #dce5eb;color:#617181">' + k + '</td><td style="border-bottom:1px solid #dce5eb;font-weight:bold">' + escapeHtml(v) + '</td></tr>').join('')}</table>`;
  const changeButtons = !cancelled && rescheduleUrl ? '<p><a href="' + rescheduleUrl + '" style="display:inline-block;background:#f47721;color:#142d4e;padding:14px 20px;border-radius:5px;font-weight:bold">Change ' + (second ? 'first cleaning' : 'appointment time') + ' →</a></p>' + (secondUrl ? '<p><a href="' + secondUrl + '" style="display:inline-block;background:#142d4e;color:#fff;padding:14px 20px;border-radius:5px;font-weight:bold">Change second cleaning →</a></p><p style="font-size:13px">We’ll email you a month before your second cleaning to confirm it.</p>' : '') + '<p style="font-size:13px">Online changes close 48 hours before your appointment. Choose a new time at least 48 hours away. For changes inside that window, just reply to this email.</p>' : '';
  const html = admin
    ? frame(cancelled ? 'Booking cancelled' : changed ? 'Appointment rescheduled' : pending ? 'New booking — please confirm' : 'New booking received',
      `<p>Hi Dwight,</p><p style="line-height:1.7">${escapeHtml(intro)}</p>${table}${pending ? '<p style="background:#fff2e8;padding:12px"><strong>This booking needs your confirmation.</strong> The customer left a note:<br>' + escapeHtml(booking.notes) + '</p>' : ''}<p>Customer: ${escapeHtml(booking.name)} · ${escapeHtml(booking.email)}<br>Phone: ${escapeHtml(formatPhone(booking.phone) || 'Not provided')}<br>Handled by: ${escapeHtml(handler)}</p><a href="${appUrl()}/admin/">Open admin</a><p><a href="${contactUrl}">Contact Dwight’s Gutters →</a><br>Phone: ${escapeHtml(phone)}</p>`)
    : frame(title, `${hello.map(line => `<p style="font-size:16px;line-height:1.7">${escapeHtml(line)}</p>`).join('')}${table}${cancelled ? `<p style="margin:22px 0"><a href="${bookUrl}" style="display:inline-block;background:#f47721;color:#142d4e;padding:14px 20px;border-radius:5px;font-weight:bold;text-decoration:none">Book again →</a></p>` : `<p style="font-size:13px;line-height:1.7;color:#617181"><strong style="color:#142d4e">The fine print (it’s short, promise):</strong> ${escapeHtml(terms)}</p>`}${changeButtons}${rescheduleUrl&&!cancelled?`<p style="font-size:12px;overflow-wrap:anywhere">If the button will not open, copy this direct address into your browser:<br><code>${escapeHtml(rescheduleUrl)}</code></p>`:''}<p style="font-size:16px;line-height:1.7">${signoff}<br><strong>${escapeHtml(handler)}</strong> and the Dwight’s Gutters crew</p>${cancelled ? '' : `<p style="background:#fff2e8;padding:14px 16px;border-radius:6px;font-size:13px;line-height:1.6"><strong>P.S.</strong> ${escapeHtml(rainFact)}</p>`}<p style="font-size:13px">Questions? Just reply to this email.<br><a href="${contactUrl}">Contact Dwight’s Gutters →</a> · ${escapeHtml(phone)}</p>`);
  const subject = admin ? `${cancelled ? 'Booking cancelled' : changed ? 'Appointment rescheduled' : 'Booking confirmed'} — Dwight’s Gutters` : cancelled ? 'Your booking is cancelled — Dwight’s Gutters' : changed ? `New appointment time, ${first} — Dwight’s Gutters` : `You’re booked, ${first}! — Dwight’s Gutters`;
  return { to: admin ? 'dwight@dwightsgutters.com' : booking.email, subject, text, html };

}
export function adminNotification(type, record, second, staff) {
  const booking = type === 'booking';
  const title = booking ? (record.status === 'pending' ? 'New booking - needs your confirmation' : 'New booking received') : 'New inquiry received';
  const link = action => `${appUrl()}/admin/#${new URLSearchParams({type,id:record._id,action})}`;
  const rows = [['Reference',record.reference||record._id],['Received (Austin time)',localTime(record.createdAt)],['Customer',record.name],['Email',record.email],['Phone',formatPhone(record.phone)||'Not provided'],['Preferred contact',booking ? record.contact : record.callback ? 'Callback requested' : 'Email']];
  if (booking) rows.push(['Handled by',handlerName(record,staff)],['Status',record.test?`${record.status} (test booking, $0)`:record.status],['Service',record.service.name],['Appointment (Austin time)',localTime(record.startsAt)],['Quoted price',money(record.service.priceCents)],['Reserved service time',`${record.service.durationMinutes} minutes`],...hourlyParts(record.service).map(p=>[`${p.name} rate`,rateLabel(p)]),['Property',`${record.address}, ${record.city}, TX ${record.zip}`],['Home',record.stories],['Gutter guards',record.guards],['Customer notes',record.notes||'None'],...(second ? [['Second cleaning (Austin time)',localTime(second.startsAt)],['Second cleaning quoted price',money(second.service.priceCents)],['Combined quoted price',money(record.service.priceCents+second.service.priceCents)]] : []));
  else rows.push(['Message',record.message]);
  const text = `${title}\n${rows.map(([k,v])=>`${k}: ${v??'Not provided'}`).join('\n')}\nReply: ${link('reply')}\nView and manage: ${link('view')}\nSign in to admin if prompted.`;
  const button = (label,action) => `<a href="${escapeHtml(link(action))}" style="display:inline-block;margin:8px 8px 8px 0;padding:14px 20px;border-radius:5px;background:#f47721;color:#142d4e;font-weight:bold;text-decoration:none">${label}</a>`;
  const html = frame(title, `<p>Hi Dwight, a customer just ${booking?'booked a service':'sent you a message'}.</p>${booking&&record.status==='pending'?'<p style="background:#fff2e8;padding:16px"><strong>Please read the customer note and confirm this booking in admin.</strong></p>':''}<table role="presentation" width="100%" cellspacing="0" cellpadding="12" style="background:#f5f8fa;font-size:14px">${rows.map(([k,v])=>`<tr><td style="border-bottom:1px solid #dce5eb;vertical-align:top;color:#617181">${escapeHtml(k)}</td><td style="border-bottom:1px solid #dce5eb;white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(v??'Not provided')}</td></tr>`).join('')}</table><p>${button('Reply to customer','reply')}${button(booking?'Manage booking':'View inquiry','view')}</p><p style="font-size:13px;color:#617181">These links open this record in your admin. Sign in if prompted.</p>`);
  return {to:'dwight@dwightsgutters.com',subject:`${title} - Dwight's Gutters`,text,html};
}
export function invoiceEmail(booking) {
  const invoice = booking.invoice;
  const contactUrl = `${appUrl()}/contact/`;
  const rows = [['Invoice number', invoice.number], ['Service completed', booking.service.name], ['Appointment', localTime(booking.startsAt)], ['Property', `${booking.address}, ${booking.city}, TX ${booking.zip}`], ...(invoice.hourly ? [[`${invoice.hourly.name} time`, `${hoursLabel(invoice.hourly.hours)} at ${money(invoice.hourly.hourlyRateCents)}/hour`]] : []), ['Final total', money(invoice.totalCents)]];
  const total = money(invoice.totalCents);
  // `exact` links already carry the total; others need the customer to enter it.
  const payLabel = p => p.exact ? `Pay ${total} with ${p.type} →` : `Pay with ${p.type} → (enter ${total})`;
  const free = invoice.totalCents === 0;
  const paymentText = invoice.payments.map(p => `${p.type}:${p.instructions ? ` ${p.instructions}` : ''}${p.url ? ` — ${p.exact ? `pay ${total}` : `enter ${total}`}: ${p.url}` : ''}`).join('\n');
  const text = `Your job is complete. Thank you, ${firstNameOf(booking.name)}! ${handlerName(booking)} says thanks for having them out.\n${rows.map(([k,v]) => k + ': ' + v).join('\n')}\n${free ? 'Nothing is due. This invoice is marked paid.' : `Payment options:\n${paymentText}\nThis invoice is not a payment receipt. Please arrange payment using one of the options above.`}\nContact: ${contactUrl}\nPhone: ${formatPhone(invoice.phone)}`;
  const html = frame(`All done, ${firstNameOf(booking.name)}. Thank you!`, `<p>Hi ${escapeHtml(firstNameOf(booking.name))},</p><p style="line-height:1.7">Your gutters are officially clean, and ${escapeHtml(handlerName(booking))} says thanks for having them out. Here’s your invoice.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="12" style="background:#f5f8fa">${rows.map(([k,v]) => '<tr><td>' + k + '</td><td><strong>' + escapeHtml(v) + '</strong></td></tr>').join('')}</table>${free ? '<p><strong>Nothing is due.</strong> This invoice is marked paid.</p>' : '<h2 style="font-size:20px">Payment options</h2>' + invoice.payments.map(p => '<p><strong>' + escapeHtml(p.type) + '</strong><br>' + escapeHtml(p.instructions).replace(/\n/g, '<br>') + (p.url ? '<br><a href="' + escapeHtml(p.url) + '">' + escapeHtml(payLabel(p)) + '</a>' : '') + '</p>').join('') + '<p style="font-size:13px">This invoice is not a payment receipt. Please arrange payment using one of the options above.</p>'}<p><a href="${contactUrl}">Contact Dwight →</a><br>Phone: ${escapeHtml(formatPhone(invoice.phone))}</p>`);
  return {to:booking.email,subject: `Invoice ${invoice.number} — Dwight’s Gutters`,text,html};
}
export function loginEmail(email, token, code) {
  const url = `${appUrl()}/admin/sign-in/#token=${token}`;
  return { to: email, subject: 'Your Dwight’s Gutters admin sign-in link and code', text: `Sign in to Dwight's Gutters: ${url}\nOr enter this code on the sign-in page: ${code}\nThe link and code expire in 15 minutes. Only the latest sign-in email works; using either option invalidates both. If you did not request it, ignore this email.`, html: frame('Welcome back.', `<p style="line-height:1.7">Use the secure link below, or enter this code with your email on the sign-in page. Both expire in 15 minutes. Only your latest sign-in email works.</p><p style="padding:20px 0"><a href="${url}" style="display:inline-block;background:#f47721;color:#142d4e;padding:16px 24px;border-radius:5px;text-decoration:none;font-weight:bold">Sign in to admin →</a></p><p style="font-size:32px;font-weight:bold;letter-spacing:5px">${code}</p><p>Using the link or code signs you in once and invalidates both.</p><p style="font-size:13px;color:#617181">If you didn’t request this email, you can ignore it.</p>`) };
}
// A customer may have only a phone number. With no address there's nothing to send.
export async function queueEmail(db, message, options = {}) {
  if (!message.to) return null;
  const { session, id = randomUUID(), kind = 'booking' } = options;
  await db.collection('outbox').insertOne({ _id: id, ...message, kind, status: 'pending', attempts: 0, createdAt: new Date(), nextAttemptAt: new Date(), ...(kind === 'login' ? { expiresAt: new Date(Date.now() + 15 * 60000) } : {}) }, { session });
  return id;
}
export async function flushOutbox({ ids, limit = 10 } = {}) {
  const { db } = await database();
  const results = [];
  for (let i = 0; i < limit; i++) {
    const now = new Date();
    const message = await db.collection('outbox').findOneAndUpdate({
      ...(ids ? { _id: { $in: ids } } : {}),
      status: { $in: ['pending', 'sending'] }, nextAttemptAt: { $lte: now },
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    }, { $set: { status: 'sending', nextAttemptAt: new Date(Date.now() + 120000) }, $inc: { attempts: 1 } }, { returnDocument: 'after', sort: { createdAt: 1 } });
    if (!message) break;
    try {
      let providerId, status;
      if (process.env.NODE_ENV !== 'production' && process.env.EMAIL_TRANSPORT === 'file') {
        const folder = path.resolve('.local', 'mail');
        await mkdir(folder, { recursive: true });
        await writeFile(path.join(folder, `${message._id}.html`), message.html);
        await writeFile(path.join(folder, `${message._id}.json`), JSON.stringify({ to: message.to, subject: message.subject, text: message.text }, null, 2));
        status = 'captured';
      } else {
        if (!emailReady()) throw new Error('Email provider is not configured');
        // Resend deduplicates for 24 hours. Do not automatically retry ambiguous requests beyond that window.
        if (Date.now() - message.createdAt.getTime() > 23 * 3600000) throw new Error('Manual provider review required before resending an old message');
        const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': message._id }, body: JSON.stringify({ from: emailFrom(), to: [message.to], reply_to: 'dwight@dwightsgutters.com', subject: message.subject, html: message.html, text: message.text }), signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}`);
        providerId = (await response.json()).id;
        status = 'accepted';
      }
      await db.collection('outbox').updateOne({ _id: message._id }, { $set: { status, providerId: providerId || null, sentAt: new Date() }, $unset: { lastError: '', html: '', text: '' } });
      results.push({ id: message._id, status });
    } catch (error) {
      const status = message.attempts >= 8 || Date.now() - message.createdAt.getTime() > 23 * 3600000 ? 'failed' : 'pending';
      await db.collection('outbox').updateOne({ _id: message._id }, { $set: { status, lastError: error.message, nextAttemptAt: new Date(Date.now() + Math.min(3600000, 60000 * 2 ** message.attempts)) } });
      results.push({ id: message._id, status });
    }
  }
  return results;
}
