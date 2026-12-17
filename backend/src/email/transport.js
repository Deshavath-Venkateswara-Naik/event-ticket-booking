import nodemailer from 'nodemailer';
import { config } from '../config.js';

const { host, port, user, pass } = config.smtp;

let transport = nodemailer.createTransport({
  host,
  port,
  secure: port === 465,
  auth: { user, pass },
  // The defaults wait for up to 10 minutes.
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
});

export const sendMail = (message) => transport.sendMail(message);

/** Lets tests replace SMTP. */
export function setTransport(replacement) {
  transport = replacement;
}
