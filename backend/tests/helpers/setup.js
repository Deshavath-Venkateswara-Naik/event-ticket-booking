import { afterEach, beforeEach } from '@jest/globals';
import { emailsSettled } from '../../src/email/sendConfirmation.js';
import { setTransport } from '../../src/email/transport.js';

// No test ever talks to a real SMTP server.
beforeEach(() => setTransport({ sendMail: async () => {} }));
// Emails are sent in the background. Let them finish before the next test wipes
// the database.
afterEach(emailsSettled);
