// Sends an email through the mailbox set in the server's settings:
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and, if the sender address is
//   not the login, SMTP_FROM.
// Without them nothing is sent and the app works as before.

import nodemailer from 'nodemailer';
import { isEmail } from './email-address.js';

let transport = null;

export function emailReady(env = process.env) {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

function mailer() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT) || 465;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });
  }
  return transport;
}

const oneLine = (value) => String(value || '').replace(/[\r\n]+/g, ' ').trim();

export async function sendEmail({ to, replyTo, fromName, subject, text, html }) {
  if (!emailReady() || !isEmail(to)) return false;
  await mailer().sendMail({
    from: { name: oneLine(fromName) || 'JustConsignIn', address: process.env.SMTP_FROM || process.env.SMTP_USER },
    to: { name: '', address: String(to).trim() },
    ...(isEmail(replyTo) ? { replyTo: String(replyTo).trim() } : {}),
    subject: oneLine(subject).slice(0, 150),
    text,
    html,
    // Tells mail programs not to answer with "I'm on vacation".
    headers: { 'Auto-Submitted': 'auto-generated' },
  });
  return true;
}
